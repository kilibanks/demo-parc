import { config } from './config.js';
import { query, one } from './db.js';

async function viaAfricasTalking(phone, body) {
  const { username, apiKey, senderId } = config.sms;
  const host = username === 'sandbox' ? 'api.sandbox.africastalking.com' : 'api.africastalking.com';
  const form = new URLSearchParams({ username, to: phone, message: body });
  if (senderId) form.set('from', senderId);

  const response = await fetch(`https://${host}/version1/messaging`, {
    method: 'POST',
    headers: { apiKey, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
    signal: AbortSignal.timeout(15000),
  });
  const reply = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${reply.slice(0, 200)}`);
  const recipient = JSON.parse(reply)?.SMSMessageData?.Recipients?.[0];
  // 100 Processed, 101 Sent, 102 Queued
  if (!recipient || ![100, 101, 102].includes(recipient.statusCode)) {
    throw new Error(recipient?.status || reply.slice(0, 200));
  }
}

async function deliver(phone, body) {
  const row = await one('INSERT INTO sms_log (phone, body) VALUES ($1, $2) RETURNING id', [phone, body]);
  let status = 'console';
  let error = null;
  try {
    if (config.sms.provider === 'africastalking') {
      await viaAfricasTalking(phone, body);
      status = 'sent';
    } else if (!config.isTest) {
      console.log(`\n[SMS to ${phone}]\n${body}\n`);
    }
  } catch (e) {
    status = 'failed';
    error = e.message;
    console.error(`SMS to ${phone} failed: ${e.message}`);
  }
  await query('UPDATE sms_log SET status = $2, error = $3 WHERE id = $1', [row.id, status, error]);
}

const inFlight = new Set();

/** Sends in the background so a slow SMS gateway never blocks the person using the app. */
export function sendSms(phone, body) {
  const job = deliver(phone, body)
    .catch((error) => console.error('SMS error:', error.message))
    .finally(() => inFlight.delete(job));
  inFlight.add(job);
}

export const smsIdle = () => Promise.all([...inFlight]);
