// One conversation per parcel, shared by sender, receiver and transporter.
import { Router } from 'express';
import { one, query } from '../db.js';
import { authenticate, limit } from '../auth.js';
import { sendSms } from '../sms.js';
import { fail, id, label, text } from '../util.js';

export const messageRoutes = Router();
messageRoutes.use(authenticate);

async function access(req) {
  const parcel = await one('SELECT * FROM parcels WHERE id = $1', [id(req.params.id)]);
  const { user } = req;
  const roles = [];
  if (parcel) {
    if (user.role === 'transporter' && user.company_id === parcel.company_id) roles.push('transporter');
    if (user.role === 'customer' && user.phone === parcel.sender_phone) roles.push('sender');
    if (user.role === 'customer' && user.phone === parcel.receiver_phone) roles.push('receiver');
  }
  if (!roles.length) fail(404, 'Parcel not found.');
  return { parcel, roles };
}

messageRoutes.get('/:id/messages', async (req, res) => {
  const { parcel, roles } = await access(req);
  const rows = await query(
    `SELECT id, author_role AS "authorRole", author_name AS "authorName", audience, body,
            created_at AS "createdAt", COALESCE(author_user_id = $2, false) AS mine
       FROM messages
      WHERE parcel_id = $1 AND ($3 OR audience = 'all' OR audience = ANY($4))
      ORDER BY id`,
    [parcel.id, req.user.id, roles.includes('transporter'), roles]);
  if (rows.length) {
    await query(
      `INSERT INTO message_reads (user_id, parcel_id, last_message_id) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, parcel_id)
       DO UPDATE SET last_message_id = GREATEST(message_reads.last_message_id, EXCLUDED.last_message_id)`,
      [req.user.id, parcel.id, rows.at(-1).id]);
  }
  res.json({ messages: rows });
});

messageRoutes.post('/:id/messages', limit(60, 10), async (req, res) => {
  const { parcel, roles } = await access(req);
  const body = text(req.body.body, 'Message', { max: 500 });
  const isTransporter = roles.includes('transporter');
  // The transporter reads these messages, so a customer must not paste the tracking code into one.
  const secret = parcel.tracking_code.replaceAll('-', '').slice(2);
  if (!isTransporter && body.toUpperCase().replace(/[^A-Z0-9]/g, '').includes(secret)) {
    fail(400, 'Leave the tracking code out of messages. The transporter must only get it at collection.');
  }
  let role = roles[0];
  if (!isTransporter && roles.includes(req.body.as)) role = req.body.as;

  let audience = 'all';
  if (isTransporter && ['sender', 'receiver'].includes(req.body.audience)) audience = req.body.audience;
  // A customer can keep a message between themselves and the transporter.
  if (!isTransporter && req.body.private === true) audience = role;

  const authorName = isTransporter ? req.user.company_name : req.user.name;
  await query(
    `INSERT INTO messages (parcel_id, author_user_id, author_role, author_name, audience, body)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [parcel.id, req.user.id, role, authorName, audience, body]);

  if (isTransporter) {
    const phones = new Set();
    if (audience !== 'receiver') phones.add(parcel.sender_phone);
    // Do not text the receiver about a booking the transporter has not received yet.
    if (audience !== 'sender' && parcel.status !== 'booked') phones.add(parcel.receiver_phone);
    for (const phone of phones) sendSms(phone, `${authorName} about parcel ${label(parcel.id)}: ${body}`);
  }
  res.status(201).json({ ok: true });
});
