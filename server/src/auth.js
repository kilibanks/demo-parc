import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { one } from './db.js';
import { fail } from './util.js';

export const signToken = (user) => jwt.sign({ sub: String(user.id) }, config.jwtSecret, { expiresIn: '12h' });

export const publicUser = (u) => ({
  id: u.id, name: u.name, phone: u.phone, role: u.role, company: u.company_name ?? null,
});

export const findUser = (where, params) =>
  one(`SELECT u.*, c.name AS company_name FROM users u
       LEFT JOIN companies c ON c.id = u.company_id WHERE ${where}`, params);

export async function authenticate(req, _res, next) {
  const token = req.get('authorization')?.replace(/^Bearer /, '');
  let payload;
  try {
    payload = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    fail(401, 'Please log in again.');
  }
  req.user = await findUser('u.id = $1', [Number(payload.sub)]);
  if (!req.user) fail(401, 'Please log in again.');
  next();
}

export const requireRole = (role) => (req, _res, next) => {
  if (req.user.role !== role) fail(403, 'Your account cannot do this.');
  next();
};

export const limit = (max, minutes) =>
  rateLimit({
    windowMs: minutes * 60 * 1000,
    limit: max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: () => config.isTest,
    message: { error: 'Too many attempts. Wait a few minutes and try again.' },
  });
