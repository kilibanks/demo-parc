import { randomInt, createHmac } from 'node:crypto';
import { config } from './config.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const fail = (status, message) => {
  throw new HttpError(status, message);
};

/** Accepts 07.., 01.., 2547.., +2547.. and returns +2547XXXXXXXX. */
export function normalisePhone(input) {
  const digits = String(input ?? '').replace(/[\s()-]/g, '');
  const match = digits.match(/^(?:\+?254|0)([17]\d{8})$/);
  return match ? `+254${match[1]}` : null;
}

export function requirePhone(input, label = 'Phone number') {
  return normalisePhone(input) || fail(400, `${label} must be a Kenyan mobile number, such as 0712345678.`);
}

export function text(value, label, { max = 120, min = 1, optional = false } = {}) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean) {
    if (optional) return null;
    fail(400, `${label} is required.`);
  }
  if (clean.length < min) fail(400, `${label} must be at least ${min} characters.`);
  if (clean.length > max) fail(400, `${label} must be ${max} characters or fewer.`);
  return clean;
}

export function number(value, label, { max, integer = false } = {}) {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > max) fail(400, `${label} must be a number from 0 to ${max}.`);
  if (integer && !Number.isInteger(n)) fail(400, `${label} must be a whole number.`);
  return n;
}

export function date(value, label) {
  const d = new Date(value);
  if (!value || Number.isNaN(d.getTime())) fail(400, `${label} is required.`);
  return d;
}

export function id(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) fail(404, 'Not found.');
  return n;
}

// No 0/O, 1/I/L, so the code is easy to read out over the phone.
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function newTrackingCode() {
  const pick = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
  return `MZ-${pick()}-${pick()}`;
}

export function normaliseTrackingCode(input) {
  let s = String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length === 10 && s.startsWith('MZ')) s = s.slice(2);
  return s.length === 8 ? `MZ-${s.slice(0, 4)}-${s.slice(4)}` : null;
}

export const hashCode = (value) => createHmac('sha256', config.jwtSecret).update(value).digest('hex');

export const label = (parcelId) => `#${String(parcelId).padStart(5, '0')}`;

export const when = (value) =>
  new Intl.DateTimeFormat('en-KE', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    hour12: false, timeZone: 'Africa/Nairobi',
  }).format(new Date(value));
