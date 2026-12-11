// Pages for senders and receivers. Access is decided by the verified phone number.
import { Router } from 'express';
import { one, query, transaction } from '../db.js';
import { authenticate, limit, requireRole } from '../auth.js';
import {
  PARCEL_SELECT, addEvent, insertParcel, listEvents, presentParcel, smsSenderCode,
} from '../domain.js';
import { fail, id, number, requirePhone, text } from '../util.js';
import { sendSms } from '../sms.js';

export const customerRoutes = Router();
customerRoutes.use(authenticate, requireRole('customer'));

// Messages on parcel q that this person can see and has not opened ($1 = phone, $2 = user id).
const UNREAD = `
  (SELECT count(*)::int FROM messages m
    WHERE m.parcel_id = q.id
      AND m.author_user_id IS DISTINCT FROM $2::int
      AND (m.audience = 'all'
           OR (m.audience = 'sender'   AND q.sender_phone   = $1::text)
           OR (m.audience = 'receiver' AND q.receiver_phone = $1::text))
      AND m.id > COALESCE((SELECT last_message_id FROM message_reads r
                            WHERE r.user_id = $2::int AND r.parcel_id = q.id), 0))`;

customerRoutes.get('/parcels', async (req, res) => {
  const column = req.query.as === 'receiver' ? 'p.receiver_phone' : 'p.sender_phone';
  const rows = await query(
    `SELECT q.*, ${UNREAD} AS unread
       FROM (${PARCEL_SELECT} WHERE ${column} = $1) q
      ORDER BY (q.status IN ('collected', 'cancelled')), q.created_at DESC
      LIMIT 100`,
    [req.user.phone, req.user.id]);
  res.json({ parcels: rows.map((r) => presentParcel(r, { withCode: true })) });
});

async function ownParcel(req) {
  const row = await one(
    `${PARCEL_SELECT} WHERE p.id = $1 AND (p.sender_phone = $2 OR p.receiver_phone = $2)`,
    [id(req.params.id), req.user.phone]);
  // Same answer for "does not exist" and "not yours", so nobody can probe for parcels.
  return row || fail(404, 'Parcel not found.');
}

customerRoutes.get('/parcels/:id', async (req, res) => {
  const row = await ownParcel(req);
  res.json({ parcel: presentParcel(row, { withCode: true }), events: await listEvents(row.id) });
});

customerRoutes.post('/parcels', limit(20, 60), async (req, res) => {
  const b = req.body;
  const data = {
    companyId: id(b.companyId || fail(400, 'Choose a transporter.')),
    senderName: req.user.name,
    senderPhone: req.user.phone,
    receiverName: text(b.receiverName, 'Receiver name', { max: 80 }),
    receiverPhone: requirePhone(b.receiverPhone, 'Receiver phone'),
    description: text(b.description, 'Parcel contents', { max: 200 }),
    weightKg: number(b.weightKg, 'Weight', { max: 5000 }),
    declaredValue: number(b.declaredValue, 'Value', { max: 100_000_000, integer: true }),
    origin: text(b.origin, 'From', { max: 60 }),
    destination: text(b.destination, 'To', { max: 60 }),
    status: 'booked',
  };
  const parcel = await transaction(async (tx) => {
    if (!(await tx.one('SELECT 1 FROM companies WHERE id = $1', [data.companyId]))) {
      fail(400, 'Choose a transporter.');
    }
    const created = await insertParcel(tx, data);
    await addEvent(tx, created.id, 'Booked online. Take it to the transporter’s office.', req.user.id);
    return created;
  });
  smsSenderCode(parcel); // The receiver gets the code once the parcel is physically received.
  const row = await one(`${PARCEL_SELECT} WHERE p.id = $1`, [parcel.id]);
  res.status(201).json({ parcel: presentParcel(row, { withCode: true }) });
});

customerRoutes.post('/parcels/:id/confirm', async (req, res) => {
  const row = await ownParcel(req);
  if (row.receiver_phone !== req.user.phone) fail(403, 'Only the receiver can confirm delivery.');
  await transaction(async (tx) => {
    const done = await tx.one(
      `UPDATE parcels SET status = 'collected', collected_at = now(), collected_by = $2
       WHERE id = $1 AND status = 'arrived' RETURNING id`,
      [row.id, req.user.name]);
    if (!done) fail(409, 'This parcel is not waiting for delivery confirmation.');
    await addEvent(tx, row.id, `Confirmed received by ${req.user.name}.`, req.user.id);
  });
  sendSms(row.sender_phone, `Mzigo: parcel ${row.label || ''} was confirmed received.`);
  res.json({ ok: true });
});

customerRoutes.post('/parcels/:id/cancel', async (req, res) => {
  const row = await ownParcel(req);
  if (row.sender_phone !== req.user.phone) fail(403, 'Only the sender can cancel a booking.');
  await transaction(async (tx) => {
    const done = await tx.one(
      `UPDATE parcels SET status = 'cancelled' WHERE id = $1 AND status = 'booked' RETURNING id`, [row.id]);
    if (!done) fail(409, 'The transporter already has this parcel. Message them to cancel it.');
    await addEvent(tx, row.id, 'Booking cancelled by the sender.', req.user.id);
  });
  res.json({ ok: true });
});
