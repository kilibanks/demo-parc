// End-to-end tests against a real PostgreSQL database.
// They use a separate "<name>_test" database, which is wiped on every run.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });
const url = new URL(process.env.DATABASE_URL);
url.pathname = `${url.pathname.replace(/_test$/, '')}_test`;
Object.assign(process.env, { DATABASE_URL: url.toString(), NODE_ENV: 'test', SMS_PROVIDER: 'console' });

const serverDir = fileURLToPath(new URL('..', import.meta.url));
execFileSync(process.execPath, ['src/scripts/init-db.js'], { cwd: serverDir, stdio: 'ignore' });

const { createApp } = await import('../src/app.js');
const { pool, query, one } = await import('../src/db.js');
const { smsIdle } = await import('../src/sms.js');
const { notifyOverdueTrips } = await import('../src/jobs.js');

let server;
let base;
const tokens = {};
const state = {};

async function api(method, path, { as, body, expect = 200 } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(as && { Authorization: `Bearer ${tokens[as]}` }),
    },
    body: body && JSON.stringify(body),
  });
  const raw = await response.text();
  const data = response.headers.get('content-type')?.includes('json') ? JSON.parse(raw) : raw;
  assert.equal(response.status, expect, `${method} ${path} → ${response.status} ${raw.slice(0, 300)}`);
  return { data, raw };
}

const sms = async (phone) => {
  await smsIdle();
  return (await query('SELECT body FROM sms_log WHERE phone = $1 ORDER BY id', [phone])).map((r) => r.body);
};
const clearSms = async () => { await smsIdle(); await query('DELETE FROM sms_log'); };
const inHours = (h) => new Date(Date.now() + h * 3_600_000).toISOString();

async function signUp(key, name, phone) {
  const { data } = await api('POST', '/auth/register', {
    body: { name, phone, password: 'password-123' }, expect: 201,
  });
  const code = (await sms(data.phone)).at(-1).match(/\d{6}/)[0];
  const verified = await api('POST', '/auth/verify', {
    body: { registrationId: data.registrationId, code }, expect: 201,
  });
  tokens[key] = verified.data.token;
}

async function makeTransporter(key, company, phone) {
  execFileSync(process.execPath,
    ['src/scripts/create-transporter.js', company, `${company} Clerk`, phone, 'password-123'],
    { cwd: serverDir, stdio: 'ignore' });
  tokens[key] = (await api('POST', '/auth/login', { body: { phone, password: 'password-123' } })).data.token;
}

before(async () => {
  await query(`TRUNCATE companies, users, pending_registrations, trips, parcels, parcel_events,
               messages, message_reads, sms_log RESTART IDENTITY CASCADE`);
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
  await makeTransporter('clerk', 'Alpha Sacco', '0711000001');
  await makeTransporter('rival', 'Beta Sacco', '0711000002');
  await signUp('sender', 'Asha', '0722000001');
  await signUp('stranger', 'Zed', '0722000009');
});

after(async () => {
  await smsIdle();
  server.close();
  await pool.end();
});

test('sign-up needs the SMS code, and wrong codes run out', async () => {
  const { data } = await api('POST', '/auth/register', {
    body: { name: 'Eve', phone: '0722000005', password: 'password-123' }, expect: 201,
  });
  const real = (await sms('+254722000005')).at(-1).match(/\d{6}/)[0];
  const wrong = real === '000000' ? '111111' : '000000';
  for (let i = 0; i < 5; i += 1) {
    await api('POST', '/auth/verify', { body: { registrationId: data.registrationId, code: wrong }, expect: 400 });
  }
  await api('POST', '/auth/verify', { body: { registrationId: data.registrationId, code: real }, expect: 400 });
  await api('POST', '/auth/login', { body: { phone: '0722000005', password: 'password-123' }, expect: 401 });
});

test('sender books online and only sender and receiver ever get the code', async () => {
  await clearSms();
  const companies = (await api('GET', '/public/companies')).data.companies;
  const alpha = companies.find((c) => c.name === 'Alpha Sacco');
  const { data } = await api('POST', '/my/parcels', {
    as: 'sender', expect: 201,
    body: {
      companyId: alpha.id, receiverName: 'Brian', receiverPhone: '0733000001',
      description: 'Books', origin: 'Nairobi', destination: 'Nakuru',
    },
  });
  state.booked = data.parcel;
  assert.match(state.booked.trackingCode, /^MZ-[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  assert.equal((await sms('+254733000001')).length, 0, 'receiver is not texted before hand-over');

  await api('POST', `/transport/parcels/${state.booked.id}/receive`, { as: 'clerk', body: { fee: 300, paid: true } });
  assert.ok((await sms('+254733000001')).some((m) => m.includes(state.booked.trackingCode)));
  await signUp('receiver', 'Brian', '0733000001');
  const mine = (await api('GET', '/my/parcels?as=receiver', { as: 'receiver' })).data.parcels;
  assert.equal(mine[0].trackingCode, state.booked.trackingCode);
});

test('walk-in parcels are recorded without revealing the code to the transporter', async () => {
  const created = await api('POST', '/transport/parcels', {
    as: 'clerk', expect: 201,
    body: {
      senderName: 'Asha', senderPhone: '0722000001', receiverName: 'Carol', receiverPhone: '0744000001',
      description: '=HYPERLINK("x")', origin: 'Nairobi', destination: 'Nakuru', fee: 200,
    },
  });
  state.walkIn = created.data.parcel;
  const code = (await one('SELECT tracking_code FROM parcels WHERE id = $1', [state.walkIn.id])).tracking_code;
  state.walkInCode = code;
  for (const path of ['/transport/parcels', `/transport/parcels/${state.walkIn.id}`, '/transport/register.csv']) {
    const { raw } = await api('GET', path, { as: 'clerk' });
    assert.ok(!raw.includes(code) && !raw.includes(state.booked.trackingCode), `${path} leaked a code`);
    assert.ok(!raw.includes('trackingCode'));
  }
  assert.ok(!created.raw.includes(code));
  const csv = (await api('GET', '/transport/register.csv', { as: 'clerk' })).raw;
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`), 'formulas are neutralised');
});

test('other people cannot see or change a parcel', async () => {
  const p = state.booked.id;
  await api('GET', `/my/parcels/${p}`, { as: 'stranger', expect: 404 });
  await api('GET', `/parcels/${p}/messages`, { as: 'stranger', expect: 404 });
  await api('GET', `/parcels/${p}/messages`, { as: 'rival', expect: 404 });
  await api('GET', `/transport/parcels/${p}`, { as: 'rival', expect: 404 });
  await api('POST', `/transport/parcels/${p}/cancel`, { as: 'rival', body: { reason: 'x' }, expect: 404 });
  await api('GET', '/transport/trips', { as: 'sender', expect: 403 });
  await api('GET', '/my/parcels', { as: 'clerk', expect: 403 });
  await api('GET', '/my/parcels', { expect: 401 });
});

test('trip: load, depart, arrive time shown to sender and receiver', async () => {
  const { data } = await api('POST', '/transport/trips', {
    as: 'clerk', expect: 201,
    body: {
      vehicleReg: 'kda 123a', driverName: 'Dan', origin: 'Nairobi', destination: 'Nakuru',
      departsAt: inHours(1), eta: inHours(4),
    },
  });
  state.trip = data.trip;
  await api('POST', `/transport/trips/${state.trip.id}/parcels`, { as: 'rival', body: { parcelId: state.booked.id }, expect: 404 });
  for (const parcelId of [state.booked.id, state.walkIn.id]) {
    await api('POST', `/transport/trips/${state.trip.id}/parcels`, { as: 'clerk', body: { parcelId } });
  }
  await api('POST', `/transport/trips/${state.trip.id}/parcels`, { as: 'clerk', body: { parcelId: state.walkIn.id }, expect: 409 });
  await api('POST', `/transport/trips/${state.trip.id}/arrive`, { as: 'clerk', expect: 409 });
  await clearSms();
  await api('POST', `/transport/trips/${state.trip.id}/depart`, { as: 'clerk' });
  assert.equal((await sms('+254722000001')).length, 1, 'one text even with two parcels');
  const seen = (await api('GET', `/my/parcels/${state.booked.id}`, { as: 'receiver' })).data.parcel;
  assert.equal(seen.status, 'in_transit');
  assert.equal(seen.trip.eta, state.trip.eta);
  assert.equal(seen.delay, null);
});

test('bulk message reaches everyone on board once, respecting the audience', async () => {
  await clearSms();
  const all = await api('POST', `/transport/trips/${state.trip.id}/broadcast`, {
    as: 'clerk', body: { body: 'Stopping at Naivasha for 20 minutes', audience: 'all' },
  });
  assert.deepEqual([all.data.parcels, all.data.people], [2, 3]);
  const onlySenders = await api('POST', `/transport/trips/${state.trip.id}/broadcast`, {
    as: 'clerk', body: { body: 'Senders only note', audience: 'senders' },
  });
  assert.equal(onlySenders.data.people, 1);
  assert.equal((await sms('+254733000001')).length, 1);
  const forReceiver = (await api('GET', `/parcels/${state.booked.id}/messages`, { as: 'receiver' })).data.messages;
  assert.ok(forReceiver.some((m) => m.body.includes('Naivasha')));
  assert.ok(!forReceiver.some((m) => m.body === 'Senders only note'));
});

test('participants can talk, privately or together', async () => {
  const p = state.booked.id;
  await api('POST', `/parcels/${p}/messages`, { as: 'receiver', body: { body: 'I will come at 5' }, expect: 201 });
  const typed = state.booked.trackingCode.slice(3).toLowerCase().replace('-', ' ');
  await api('POST', `/parcels/${p}/messages`, { as: 'receiver', body: { body: `my code is ${typed}` }, expect: 400 });
  await api('POST', `/parcels/${p}/messages`, { as: 'receiver', body: { body: 'secret to clerk', private: true }, expect: 201 });
  const list = (await api('GET', '/transport/parcels', { as: 'clerk' })).data.parcels;
  assert.equal(list.find((x) => x.id === p).unread, 2);
  const bySender = (await api('GET', `/parcels/${p}/messages`, { as: 'sender' })).data.messages.map((m) => m.body);
  assert.ok(bySender.includes('I will come at 5') && !bySender.includes('secret to clerk'));
  const byClerk = (await api('GET', `/parcels/${p}/messages`, { as: 'clerk' })).data.messages.map((m) => m.body);
  assert.ok(byClerk.includes('secret to clerk'));
  const after = (await api('GET', '/transport/parcels', { as: 'clerk' })).data.parcels;
  assert.equal(after.find((x) => x.id === p).unread, 0);
});

test('reported delay: new time, message on the page, and a text', async () => {
  await clearSms();
  await api('POST', `/transport/trips/${state.trip.id}/delay`, {
    as: 'clerk', body: { reason: 'Past', eta: inHours(-1) }, expect: 400,
  });
  const eta = inHours(6);
  await api('POST', `/transport/trips/${state.trip.id}/delay`, { as: 'clerk', body: { reason: 'Traffic at Kinungi', eta } });
  const p = (await api('GET', `/my/parcels/${state.booked.id}`, { as: 'sender' })).data.parcel;
  assert.equal(p.delay.kind, 'reported');
  assert.match(p.delay.message, /Traffic at Kinungi/);
  assert.equal(p.trip.eta, eta);
  assert.ok((await sms('+254733000001')).some((m) => m.includes('delayed')));
});

test('unreported delay is detected and announced once', async () => {
  await query(`UPDATE trips SET departs_at = now() - interval '5 hours', eta = now() - interval '1 minute'
               WHERE id = $1`, [state.trip.id]);
  await clearSms();
  assert.equal(await notifyOverdueTrips(), 1);
  assert.equal(await notifyOverdueTrips(), 0);
  assert.equal((await sms('+254744000001')).length, 1);
  const p = (await api('GET', `/my/parcels/${state.booked.id}`, { as: 'receiver' })).data.parcel;
  assert.equal(p.delay.kind, 'overdue');
});

test('public tracking by code shows progress but no names or phones', async () => {
  const { raw, data } = await api('POST', '/public/track', { body: { code: state.walkInCode.toLowerCase() } });
  assert.equal(data.parcel.status, 'in_transit');
  assert.ok(!/Asha|Carol|2547/.test(raw));
  await api('POST', '/public/track', { body: { code: 'MZ-2222-2222' }, expect: 404 });
});

test('collection needs the right code, and guessing locks the parcel', async () => {
  const collect = (parcelId, code, expect) =>
    api('POST', `/transport/parcels/${parcelId}/collect`, { as: 'clerk', body: { code, collectedBy: 'Brian' }, expect });
  await collect(state.booked.id, state.booked.trackingCode, 409); // still on the road
  await api('POST', `/transport/trips/${state.trip.id}/arrive`, { as: 'clerk' });
  assert.equal((await api('GET', `/my/parcels/${state.booked.id}`, { as: 'sender' })).data.parcel.delay, null);

  await collect(state.booked.id, state.walkInCode, 400); // another parcel's code
  await collect(state.booked.id, state.booked.trackingCode, 200);
  await collect(state.booked.id, state.booked.trackingCode, 409);

  for (let i = 0; i < 5; i += 1) await collect(state.walkIn.id, 'MZ-2222-2222', 400);
  await collect(state.walkIn.id, state.walkInCode, 429);
  await query('UPDATE parcels SET code_locked_until = now() - interval \'1 second\' WHERE id = $1', [state.walkIn.id]);
  await collect(state.walkIn.id, state.walkInCode, 200);
});

test('cancelled trip returns parcels to the office; bad input is rejected', async () => {
  const created = await api('POST', '/transport/parcels', {
    as: 'clerk', expect: 201,
    body: {
      senderName: 'Asha', senderPhone: '0722000001', receiverName: 'Carol', receiverPhone: '0744000001',
      description: 'Shoes', origin: 'Nairobi', destination: 'Thika',
    },
  });
  const trip = (await api('POST', '/transport/trips', {
    as: 'clerk', expect: 201,
    body: { vehicleReg: 'KDB 1', driverName: 'D', origin: 'Nairobi', destination: 'Thika', departsAt: inHours(1), eta: inHours(2) },
  })).data.trip;
  await api('POST', `/transport/trips/${trip.id}/parcels`, { as: 'clerk', body: { parcelId: created.data.parcel.id } });
  await api('POST', `/transport/trips/${trip.id}/cancel`, { as: 'clerk' });
  const p = (await api('GET', `/transport/parcels/${created.data.parcel.id}`, { as: 'clerk' })).data.parcel;
  assert.deepEqual([p.status, p.trip], ['received', null]);

  await api('POST', '/transport/parcels', { as: 'clerk', body: { senderName: 'x', senderPhone: '123' }, expect: 400 });
  await api('GET', '/transport/parcels/abc', { as: 'clerk', expect: 404 });
  await api('GET', `/transport/parcels?search=${encodeURIComponent("' OR 1=1 --")}`, { as: 'clerk' });
});
