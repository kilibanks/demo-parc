// Rules shared by the customer, transporter and public routes.
import { query } from './db.js';
import { sendSms } from './sms.js';
import { label, newTrackingCode, when } from './util.js';

const DEPARTURE_GRACE_MS = 15 * 60 * 1000;

/** The delay message a client should see for a trip, or null when it is on time. */
export function delayNotice(trip, now = new Date()) {
  if (!trip || !trip.status || ['arrived', 'cancelled'].includes(trip.status)) return null;
  if (now > trip.eta) {
    return {
      kind: 'overdue',
      message: `Running late. Arrival was expected ${when(trip.eta)} and the transporter has not confirmed it yet.`,
    };
  }
  if (trip.delay_reason) {
    return { kind: 'reported', message: `Delayed: ${trip.delay_reason}. New expected arrival ${when(trip.eta)}.` };
  }
  if (trip.status === 'scheduled' && now - trip.departs_at > DEPARTURE_GRACE_MS) {
    return { kind: 'departure', message: `The vehicle was due to leave ${when(trip.departs_at)} and has not left yet.` };
  }
  return null;
}

/** Parcel rows joined with their company and trip. Add a WHERE clause after it. */
export const PARCEL_SELECT = `
  SELECT p.*, p.weight_kg::float AS weight_kg, c.name AS company_name,
         t.status AS trip_status, t.vehicle_reg, t.driver_name, t.driver_phone,
         t.departs_at, t.eta, t.original_eta, t.delay_reason, t.departed_at, t.arrived_at
    FROM parcels p
    JOIN companies c ON c.id = p.company_id
    LEFT JOIN trips t ON t.id = p.trip_id`;

/**
 * Shapes a parcel row for the browser. The tracking code is included ONLY when
 * `withCode` is set, which only the sender and receiver routes do.
 */
export function presentParcel(row, { withCode = false } = {}) {
  const trip = row.trip_id
    ? {
        id: row.trip_id,
        status: row.trip_status,
        vehicleReg: row.vehicle_reg,
        driverName: row.driver_name,
        driverPhone: row.driver_phone,
        departsAt: row.departs_at,
        eta: row.eta,
        originalEta: row.original_eta,
        departedAt: row.departed_at,
        arrivedAt: row.arrived_at,
      }
    : null;
  return {
    id: row.id,
    label: label(row.id),
    ...(withCode && { trackingCode: row.tracking_code }),
    company: row.company_name,
    senderName: row.sender_name,
    senderPhone: row.sender_phone,
    receiverName: row.receiver_name,
    receiverPhone: row.receiver_phone,
    description: row.description,
    weightKg: row.weight_kg,
    declaredValue: row.declared_value,
    fee: row.fee,
    paid: row.paid,
    origin: row.origin,
    destination: row.destination,
    status: row.status,
    createdAt: row.created_at,
    collectedAt: row.collected_at,
    collectedBy: row.collected_by,
    trip,
    delay: trip
      ? delayNotice({
          status: row.trip_status, eta: row.eta, departs_at: row.departs_at, delay_reason: row.delay_reason,
        })
      : null,
    unread: row.unread ?? 0,
  };
}

export const addEvent = (db, parcelId, description, userId = null) =>
  db.query('INSERT INTO parcel_events (parcel_id, description, actor_user_id) VALUES ($1, $2, $3)',
    [parcelId, description, userId]);

export const addSystemMessage = (db, parcelId, body) =>
  db.query(
    `INSERT INTO messages (parcel_id, author_role, author_name, body) VALUES ($1, 'system', 'Mzigo', $2)`,
    [parcelId, body]);

export const listEvents = (parcelId) =>
  query('SELECT id, description, created_at AS "createdAt" FROM parcel_events WHERE parcel_id = $1 ORDER BY id',
    [parcelId]);

export async function insertParcel(db, data) {
  // A clash between two random codes is extremely unlikely; retry if it ever happens.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const row = await db.one(
      `INSERT INTO parcels (tracking_code, company_id, sender_name, sender_phone, receiver_name,
          receiver_phone, description, weight_kg, declared_value, fee, paid, origin, destination,
          status, received_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::text,
          CASE WHEN $14::text = 'received' THEN now() END)
       ON CONFLICT (tracking_code) DO NOTHING
       RETURNING *`,
      [newTrackingCode(), data.companyId, data.senderName, data.senderPhone, data.receiverName,
        data.receiverPhone, data.description, data.weightKg, data.declaredValue, data.fee ?? null,
        data.paid ?? false, data.origin, data.destination, data.status]);
    if (row) return row;
  }
  throw new Error('Could not generate a unique tracking code.');
}

export function smsSenderCode(p) {
  sendSms(p.sender_phone,
    `Mzigo: parcel to ${p.receiver_name} (${p.origin} to ${p.destination}). Tracking code ${p.tracking_code}. Share it only with the receiver.`);
}

export function smsReceiverCode(p) {
  sendSms(p.receiver_phone,
    `Mzigo: ${p.sender_name} is sending you a parcel (${p.origin} to ${p.destination}). Tracking code ${p.tracking_code}. Give it to the clerk ONLY when collecting.`);
}

/**
 * Sends one SMS to each distinct phone number, even when that person has several parcels.
 * `makeBody` receives the parcel labels for that phone.
 */
export function smsPeople(parcels, audience, makeBody) {
  const phones = new Map();
  for (const p of parcels) {
    const targets = [];
    if (audience !== 'receiver') targets.push(p.sender_phone);
    if (audience !== 'sender') targets.push(p.receiver_phone);
    for (const phone of targets) {
      if (!phones.has(phone)) phones.set(phone, new Set());
      phones.get(phone).add(label(p.id));
    }
  }
  for (const [phone, labels] of phones) sendSms(phone, makeBody([...labels].join(', ')));
  return phones.size;
}
