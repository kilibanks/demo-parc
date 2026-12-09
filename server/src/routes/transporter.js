// The transporter's pages. Nothing here ever returns a tracking code.
import { Router } from 'express';
import { one, query, transaction } from '../db.js';
import { authenticate, limit, requireRole } from '../auth.js';
import {
  PARCEL_SELECT, addEvent, addSystemMessage, delayNotice, insertParcel, listEvents,
  presentParcel, smsPeople, smsReceiverCode, smsSenderCode,
} from '../domain.js';
import { sendSms } from '../sms.js';
import {
  date, fail, id, label, normalisePhone, normaliseTrackingCode, number, requirePhone, text, when,
} from '../util.js';

export const transporterRoutes = Router();
transporterRoutes.use(authenticate, requireRole('transporter'));

const MAX_CODE_ATTEMPTS = 5;

const presentTrip = (t) => ({
  id: t.id,
  vehicleReg: t.vehicle_reg,
  driverName: t.driver_name,
  driverPhone: t.driver_phone,
  origin: t.origin,
  destination: t.destination,
  departsAt: t.departs_at,
  eta: t.eta,
  originalEta: t.original_eta,
  status: t.status,
  delay: delayNotice(t),
  parcelCount: t.parcel_count,
});

const unread = (userParam) => `
  (SELECT count(*)::int FROM messages m
    WHERE m.parcel_id = q.id AND m.author_role IN ('sender', 'receiver')
      AND m.id > COALESCE((SELECT last_message_id FROM message_reads r
                            WHERE r.user_id = ${userParam} AND r.parcel_id = q.id), 0))`;

const parcelRows = (req, where, params, tail = '') =>
  query(
    `SELECT q.*, ${unread(`$${params.length + 2}::int`)} AS unread
       FROM (${PARCEL_SELECT} WHERE p.company_id = $1 AND ${where}) q ${tail}`,
    [req.user.company_id, ...params, req.user.id]);

// ---------- Trips ----------

transporterRoutes.get('/trips', async (req, res) => {
  const rows = await query(
    `SELECT t.*, (SELECT count(*)::int FROM parcels p WHERE p.trip_id = t.id) AS parcel_count
       FROM trips t WHERE t.company_id = $1
      ORDER BY (t.status IN ('arrived', 'cancelled')), t.departs_at DESC LIMIT 100`,
    [req.user.company_id]);
  res.json({ trips: rows.map(presentTrip) });
});

transporterRoutes.post('/trips', async (req, res) => {
  const b = req.body;
  const departsAt = date(b.departsAt, 'Departure time');
  const eta = date(b.eta, 'Expected arrival');
  if (eta <= departsAt) fail(400, 'Expected arrival must be after departure.');
  const driverPhone = b.driverPhone ? requirePhone(b.driverPhone, 'Driver phone') : null;
  const row = await one(
    `INSERT INTO trips (company_id, vehicle_reg, driver_name, driver_phone, origin, destination,
                        departs_at, eta, original_eta)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8) RETURNING *, 0 AS parcel_count`,
    [req.user.company_id, text(b.vehicleReg, 'Vehicle registration', { max: 15 }).toUpperCase(),
      text(b.driverName, 'Driver name', { max: 80 }), driverPhone,
      text(b.origin, 'From', { max: 60 }), text(b.destination, 'To', { max: 60 }), departsAt, eta]);
  res.status(201).json({ trip: presentTrip(row) });
});

/** Loads a trip belonging to this company and locks it until the transaction ends. */
async function lockTrip(tx, req) {
  const trip = await tx.one('SELECT * FROM trips WHERE id = $1 AND company_id = $2 FOR UPDATE',
    [id(req.params.id), req.user.company_id]);
  return trip || fail(404, 'Trip not found.');
}

const tripParcels = (db, tripId) =>
  db.query(`SELECT * FROM parcels WHERE trip_id = $1 AND status <> 'collected' ORDER BY id`, [tripId]);

transporterRoutes.get('/trips/:id', async (req, res) => {
  const trip = await one(
    `SELECT t.*, (SELECT count(*)::int FROM parcels p WHERE p.trip_id = t.id) AS parcel_count
       FROM trips t WHERE t.id = $1 AND t.company_id = $2`,
    [id(req.params.id), req.user.company_id]);
  if (!trip) fail(404, 'Trip not found.');
  const parcels = await parcelRows(req, 'p.trip_id = $2', [trip.id], 'ORDER BY q.id');
  res.json({ trip: presentTrip(trip), parcels: parcels.map((p) => presentParcel(p)) });
});

transporterRoutes.post('/trips/:id/parcels', async (req, res) => {
  const parcelId = id(req.body.parcelId);
  await transaction(async (tx) => {
    const trip = await lockTrip(tx, req);
    if (trip.status !== 'scheduled') fail(409, 'Parcels can only be loaded before the vehicle leaves.');
    const loaded = await tx.one(
      `UPDATE parcels SET trip_id = $1, status = 'loaded'
        WHERE id = $2 AND company_id = $3 AND status = 'received' RETURNING id`,
      [trip.id, parcelId, req.user.company_id]);
    if (!loaded) fail(409, 'Only a parcel that is received and not yet loaded can be added.');
    await addEvent(tx, parcelId,
      `Loaded on ${trip.vehicle_reg}. Expected arrival ${when(trip.eta)}.`, req.user.id);
  });
  res.json({ ok: true });
});

transporterRoutes.delete('/trips/:id/parcels/:parcelId', async (req, res) => {
  const parcelId = id(req.params.parcelId);
  await transaction(async (tx) => {
    const trip = await lockTrip(tx, req);
    if (trip.status !== 'scheduled') fail(409, 'The vehicle has already left.');
    const removed = await tx.one(
      `UPDATE parcels SET trip_id = NULL, status = 'received'
        WHERE id = $1 AND trip_id = $2 AND status = 'loaded' RETURNING id`, [parcelId, trip.id]);
    if (!removed) fail(404, 'That parcel is not on this trip.');
    await addEvent(tx, parcelId, `Removed from ${trip.vehicle_reg}.`, req.user.id);
  });
  res.json({ ok: true });
});

transporterRoutes.post('/trips/:id/depart', async (req, res) => {
  const { trip, parcels } = await transaction(async (tx) => {
    const current = await lockTrip(tx, req);
    if (current.status !== 'scheduled') fail(409, 'This trip has already left or was cancelled.');
    const updated = await tx.one(
      `UPDATE trips SET status = 'in_transit', departed_at = now() WHERE id = $1 RETURNING *`, [current.id]);
    await tx.query(`UPDATE parcels SET status = 'in_transit' WHERE trip_id = $1 AND status = 'loaded'`,
      [current.id]);
    const onBoard = await tripParcels(tx, current.id);
    for (const p of onBoard) {
      await addEvent(tx, p.id, `Left ${current.origin} on ${current.vehicle_reg}.`, req.user.id);
    }
    return { trip: updated, parcels: onBoard };
  });
  smsPeople(parcels, 'all', (labels) =>
    `Mzigo: parcel ${labels} left ${trip.origin} on ${trip.vehicle_reg}. Expected in ${trip.destination} ${when(trip.eta)}.`);
  res.json({ ok: true });
});

transporterRoutes.post('/trips/:id/delay', async (req, res) => {
  const reason = text(req.body.reason, 'Reason for the delay', { max: 200 }).replace(/\.+$/, '');
  const eta = date(req.body.eta, 'New expected arrival');
  if (eta <= new Date()) fail(400, 'The new expected arrival must be in the future.');

  const { trip, parcels } = await transaction(async (tx) => {
    const current = await lockTrip(tx, req);
    if (!['scheduled', 'in_transit'].includes(current.status)) fail(409, 'This trip is already finished.');
    if (eta <= current.departs_at) fail(400, 'Arrival must be after the departure time.');
    const updated = await tx.one(
      `UPDATE trips SET eta = $2, delay_reason = $3, overdue_notified_at = NULL WHERE id = $1 RETURNING *`,
      [current.id, eta, reason]);
    const onBoard = await tripParcels(tx, current.id);
    const note = `Delayed: ${reason}. New expected arrival ${when(eta)}.`;
    for (const p of onBoard) {
      await addEvent(tx, p.id, note, req.user.id);
      await addSystemMessage(tx, p.id, note);
    }
    return { trip: updated, parcels: onBoard };
  });
  const notified = smsPeople(parcels, 'all', (labels) =>
    `Mzigo: parcel ${labels} is delayed: ${reason}. New expected arrival in ${trip.destination} ${when(trip.eta)}. Sorry for the wait.`);
  res.json({ ok: true, notified });
});

transporterRoutes.post('/trips/:id/arrive', async (req, res) => {
  const { trip, parcels } = await transaction(async (tx) => {
    const current = await lockTrip(tx, req);
    if (current.status !== 'in_transit') fail(409, 'Only a vehicle on the road can be marked as arrived.');
    const updated = await tx.one(
      `UPDATE trips SET status = 'arrived', arrived_at = now() WHERE id = $1 RETURNING *`, [current.id]);
    await tx.query(`UPDATE parcels SET status = 'arrived' WHERE trip_id = $1 AND status = 'in_transit'`,
      [current.id]);
    const onBoard = await tripParcels(tx, current.id);
    for (const p of onBoard) {
      await addEvent(tx, p.id, `Arrived in ${current.destination}. Ready for collection.`, req.user.id);
    }
    return { trip: updated, parcels: onBoard };
  });
  smsPeople(parcels, 'receiver', (labels) =>
    `Mzigo: parcel ${labels} has arrived in ${trip.destination}. Collect it with your tracking code.`);
  smsPeople(parcels, 'sender', (labels) => `Mzigo: parcel ${labels} has arrived in ${trip.destination}.`);
  res.json({ ok: true });
});

transporterRoutes.post('/trips/:id/cancel', async (req, res) => {
  const { trip, parcels } = await transaction(async (tx) => {
    const current = await lockTrip(tx, req);
    if (current.status !== 'scheduled') fail(409, 'Only a trip that has not left can be cancelled.');
    const onBoard = await tripParcels(tx, current.id);
    await tx.query(`UPDATE trips SET status = 'cancelled' WHERE id = $1`, [current.id]);
    await tx.query(`UPDATE parcels SET trip_id = NULL, status = 'received' WHERE trip_id = $1`, [current.id]);
    for (const p of onBoard) {
      const note = `The ${current.vehicle_reg} trip was cancelled. Your parcel will go on another vehicle.`;
      await addEvent(tx, p.id, note, req.user.id);
      await addSystemMessage(tx, p.id, note);
    }
    return { trip: current, parcels: onBoard };
  });
  smsPeople(parcels, 'all', (labels) =>
    `Mzigo: the ${trip.vehicle_reg} trip was cancelled. Parcel ${labels} will go on another vehicle. We will update you.`);
  res.json({ ok: true });
});

// Bulk message to everyone with a parcel in the vehicle.
transporterRoutes.post('/trips/:id/broadcast', limit(20, 10), async (req, res) => {
  const body = text(req.body.body, 'Message', { max: 300 });
  const audience = { all: 'all', senders: 'sender', receivers: 'receiver' }[req.body.audience || 'all'];
  if (!audience) fail(400, 'Choose who should get the message.');

  const parcels = await transaction(async (tx) => {
    const trip = await lockTrip(tx, req);
    const onBoard = await tripParcels(tx, trip.id);
    if (!onBoard.length) fail(409, 'There are no parcels waiting on this vehicle.');
    for (const p of onBoard) {
      await tx.query(
        `INSERT INTO messages (parcel_id, author_user_id, author_role, author_name, audience, body)
         VALUES ($1, $2, 'transporter', $3, $4, $5)`,
        [p.id, req.user.id, req.user.company_name, audience, body]);
    }
    return onBoard;
  });
  const people = smsPeople(parcels, audience, (labels) => `${req.user.company_name} (parcel ${labels}): ${body}`);
  res.json({ ok: true, parcels: parcels.length, people });
});

// ---------- Parcels ----------

transporterRoutes.get('/parcels', async (req, res) => {
  const search = String(req.query.search ?? '').trim().slice(0, 60);
  const digits = search.replace(/^#/, '');
  const phone = normalisePhone(search);
  let where = 'true';
  const params = [];
  if (req.query.status === 'received') {
    where = `p.status = 'received'`;
  } else if (phone) {
    where = '(p.sender_phone = $2 OR p.receiver_phone = $2)';
    params.push(phone);
  } else if (/^\d{1,9}$/.test(digits)) {
    where = 'p.id = $2';
    params.push(Number(digits));
  } else if (search) {
    where = '(strpos(lower(p.sender_name), lower($2)) > 0 OR strpos(lower(p.receiver_name), lower($2)) > 0)';
    params.push(search);
  }
  const rows = await parcelRows(req, where, params,
    `ORDER BY (q.status IN ('collected', 'cancelled')), q.id DESC LIMIT 200`);
  res.json({ parcels: rows.map((p) => presentParcel(p)) });
});

async function companyParcel(req) {
  const rows = await parcelRows(req, 'p.id = $2', [id(req.params.id)]);
  return rows[0] || fail(404, 'Parcel not found.');
}

transporterRoutes.get('/parcels/:id', async (req, res) => {
  const row = await companyParcel(req);
  res.json({ parcel: presentParcel(row), events: await listEvents(row.id) });
});

// Walk-in customer: the clerk records the parcel at the counter.
transporterRoutes.post('/parcels', async (req, res) => {
  const b = req.body;
  const data = {
    companyId: req.user.company_id,
    senderName: text(b.senderName, 'Sender name', { max: 80 }),
    senderPhone: requirePhone(b.senderPhone, 'Sender phone'),
    receiverName: text(b.receiverName, 'Receiver name', { max: 80 }),
    receiverPhone: requirePhone(b.receiverPhone, 'Receiver phone'),
    description: text(b.description, 'Parcel contents', { max: 200 }),
    weightKg: number(b.weightKg, 'Weight', { max: 5000 }),
    declaredValue: number(b.declaredValue, 'Value', { max: 100_000_000, integer: true }),
    fee: number(b.fee, 'Fee', { max: 1_000_000, integer: true }),
    paid: b.paid === true,
    origin: text(b.origin, 'From', { max: 60 }),
    destination: text(b.destination, 'To', { max: 60 }),
    status: 'received',
  };
  const parcel = await transaction(async (tx) => {
    const created = await insertParcel(tx, data);
    await addEvent(tx, created.id, `Received at ${created.origin}.`, req.user.id);
    return created;
  });
  smsSenderCode(parcel);
  smsReceiverCode(parcel);
  res.status(201).json({ parcel: { id: parcel.id, label: label(parcel.id) } });
});

// Online booking handed over at the counter.
transporterRoutes.post('/parcels/:id/receive', async (req, res) => {
  const fee = number(req.body.fee, 'Fee', { max: 1_000_000, integer: true });
  const parcelId = id(req.params.id);
  const parcel = await transaction(async (tx) => {
    const row = await tx.one(
      `UPDATE parcels SET status = 'received', received_at = now(), fee = COALESCE($3, fee), paid = $4
        WHERE id = $1 AND company_id = $2 AND status = 'booked' RETURNING *`,
      [parcelId, req.user.company_id, fee, req.body.paid === true]);
    if (!row) fail(409, 'This parcel is not waiting to be received.');
    await addEvent(tx, row.id, `Received at ${row.origin}.`, req.user.id);
    return row;
  });
  smsReceiverCode(parcel);
  sendSms(parcel.sender_phone, `Mzigo: we have received parcel ${label(parcel.id)} at ${parcel.origin}.`);
  res.json({ ok: true });
});

transporterRoutes.post('/parcels/:id/paid', async (req, res) => {
  const row = await companyParcel(req);
  await transaction(async (tx) => {
    const done = await tx.one(
      `UPDATE parcels SET paid = true WHERE id = $1 AND NOT paid AND status <> 'cancelled' RETURNING id`,
      [row.id]);
    if (!done) fail(409, 'This parcel is already paid or was cancelled.');
    await addEvent(tx, row.id, 'Payment recorded.', req.user.id);
  });
  res.json({ ok: true });
});

transporterRoutes.post('/parcels/:id/cancel', async (req, res) => {
  const row = await companyParcel(req);
  const reason = text(req.body.reason, 'Reason', { max: 200 });
  await transaction(async (tx) => {
    const done = await tx.one(
      `UPDATE parcels SET status = 'cancelled'
        WHERE id = $1 AND status IN ('booked', 'received') RETURNING id`, [row.id]);
    if (!done) fail(409, 'Remove the parcel from its vehicle first. Parcels on the road cannot be cancelled.');
    await addEvent(tx, row.id, `Cancelled by the transporter: ${reason}`, req.user.id);
  });
  sendSms(row.sender_phone, `Mzigo: parcel ${label(row.id)} was cancelled: ${reason}`);
  res.json({ ok: true });
});

// Sends the code again to the sender and receiver. The clerk never sees it.
transporterRoutes.post('/parcels/:id/resend-code', limit(10, 15), async (req, res) => {
  const row = await companyParcel(req);
  if (['collected', 'cancelled'].includes(row.status)) fail(409, 'This parcel is closed.');
  smsSenderCode(row);
  if (row.status !== 'booked') smsReceiverCode(row);
  res.json({ ok: true });
});

// Hand-over: the person collecting must give the tracking code.
transporterRoutes.post('/parcels/:id/collect', async (req, res) => {
  const collectedBy = text(req.body.collectedBy, 'Name of the person collecting', { max: 80 });
  const code = normaliseTrackingCode(req.body.code) || fail(400, 'Enter the full tracking code.');
  const parcelId = id(req.params.id);

  // Wrong guesses must be saved, so errors are returned from the transaction and thrown after it commits.
  const outcome = await transaction(async (tx) => {
    const p = await tx.one('SELECT * FROM parcels WHERE id = $1 AND company_id = $2 FOR UPDATE',
      [parcelId, req.user.company_id]);
    if (!p) return { status: 404, message: 'Parcel not found.' };
    if (p.status !== 'arrived') return { status: 409, message: 'This parcel is not waiting for collection.' };
    if (p.code_locked_until && p.code_locked_until > new Date()) {
      return { status: 429, message: `Too many wrong codes. Try again after ${when(p.code_locked_until)}.` };
    }
    if (code !== p.tracking_code) {
      const attempts = p.code_attempts + 1;
      const lock = attempts >= MAX_CODE_ATTEMPTS;
      await tx.query(
        `UPDATE parcels SET code_attempts = $2,
                code_locked_until = CASE WHEN $3 THEN now() + interval '15 minutes' END WHERE id = $1`,
        [p.id, lock ? 0 : attempts, lock]);
      await addEvent(tx, p.id, 'A wrong tracking code was entered at collection.', req.user.id);
      return { status: 400, message: 'Wrong tracking code. Do not hand over the parcel.' };
    }
    await tx.query(
      `UPDATE parcels SET status = 'collected', collected_at = now(), collected_by = $2 WHERE id = $1`,
      [p.id, collectedBy]);
    await addEvent(tx, p.id, `Collected by ${collectedBy}.`, req.user.id);
    return { parcel: p };
  });
  if (!outcome.parcel) fail(outcome.status, outcome.message);
  sendSms(outcome.parcel.sender_phone,
    `Mzigo: parcel ${label(parcelId)} was collected by ${collectedBy}.`);
  res.json({ ok: true });
});

// The parcel register as a spreadsheet, replacing the paper record book.
transporterRoutes.get('/register.csv', async (req, res) => {
  const rows = await query(`${PARCEL_SELECT} WHERE p.company_id = $1 ORDER BY p.id`, [req.user.company_id]);
  const cell = (value) => {
    let s = value === null || value === undefined ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stops spreadsheet formula injection
    return `"${s.replaceAll('"', '""')}"`;
  };
  const header = ['Label', 'Recorded', 'Status', 'From', 'To', 'Sender', 'Sender phone', 'Receiver',
    'Receiver phone', 'Contents', 'Weight kg', 'Fee KES', 'Paid', 'Vehicle', 'Collected by', 'Collected at'];
  const lines = rows.map((p) => [
    label(p.id), when(p.created_at), p.status, p.origin, p.destination, p.sender_name, p.sender_phone,
    p.receiver_name, p.receiver_phone, p.description, p.weight_kg, p.fee, p.paid ? 'yes' : 'no',
    p.vehicle_reg, p.collected_by, p.collected_at ? when(p.collected_at) : '',
  ].map(cell).join(','));
  res.type('text/csv').attachment('parcel-register.csv')
    .send(`﻿${[header.map(cell).join(','), ...lines].join('\r\n')}`);
});
