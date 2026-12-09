import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { randomInt, randomUUID } from 'node:crypto';
import { one, query, transaction } from '../db.js';
import { authenticate, findUser, limit, publicUser, signToken } from '../auth.js';
import { sendSms } from '../sms.js';
import { fail, hashCode, requirePhone, text } from '../util.js';

export const authRoutes = Router();

authRoutes.post('/register', limit(10, 15), async (req, res) => {
  const name = text(req.body.name, 'Name', { max: 80 });
  const phone = requirePhone(req.body.phone);
  const password = String(req.body.password ?? '');
  if (password.length < 8 || password.length > 72) fail(400, 'Password must be 8 to 72 characters.');
  if (await findUser('u.phone = $1', [phone])) fail(409, 'This phone number already has an account. Log in instead.');

  const recent = await one(
    `SELECT count(*)::int AS n FROM pending_registrations
      WHERE phone = $1 AND created_at > now() - interval '10 minutes'`, [phone]);
  if (recent.n >= 3) fail(429, 'Several codes were already sent to this number. Wait 10 minutes.');

  const registrationId = randomUUID();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  await query(
    `INSERT INTO pending_registrations (id, name, phone, password_hash, code_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5, now() + interval '10 minutes')`,
    [registrationId, name, phone, await bcrypt.hash(password, 10), hashCode(code)]);
  sendSms(phone, `Mzigo: your verification code is ${code}. It expires in 10 minutes.`);
  res.status(201).json({ registrationId, phone });
});

authRoutes.post('/verify', limit(20, 15), async (req, res) => {
  const registrationId = String(req.body.registrationId ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(registrationId)) fail(400, 'Start the sign-up again.');

  // Count the attempt first, so wrong guesses are recorded even though the request fails.
  const pending = await one(
    `UPDATE pending_registrations SET attempts = attempts + 1
      WHERE id = $1 AND expires_at > now() AND attempts < 5 RETURNING *`, [registrationId]);
  if (!pending) fail(400, 'This code has expired or was tried too many times. Start the sign-up again.');
  if (hashCode(String(req.body.code ?? '').trim()) !== pending.code_hash) fail(400, 'That code is not correct.');

  const userId = await transaction(async (tx) => {
    const user = await tx.one(
      `INSERT INTO users (name, phone, password_hash, role) VALUES ($1, $2, $3, 'customer')
       ON CONFLICT (phone) DO NOTHING RETURNING id`,
      [pending.name, pending.phone, pending.password_hash]);
    if (!user) fail(409, 'This phone number already has an account. Log in instead.');
    await tx.query('DELETE FROM pending_registrations WHERE phone = $1', [pending.phone]);
    return user.id;
  });
  const user = await findUser('u.id = $1', [userId]);
  res.status(201).json({ token: signToken(user), user: publicUser(user) });
});

// Compared against when the phone is unknown, so both failures take about the same time.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

authRoutes.post('/login', limit(15, 15), async (req, res) => {
  const phone = requirePhone(req.body.phone);
  const user = await findUser('u.phone = $1', [phone]);
  const ok = await bcrypt.compare(String(req.body.password ?? ''), user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok) fail(401, 'Wrong phone number or password.');
  res.json({ token: signToken(user), user: publicUser(user) });
});

authRoutes.get('/me', authenticate, (req, res) => res.json({ user: publicUser(req.user) }));
