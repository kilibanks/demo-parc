// Demo accounts and parcels, for trying the system out. Never run this on a live system.
import bcrypt from 'bcryptjs';
import { pool, one, transaction } from '../db.js';
import { addEvent, insertParcel } from '../domain.js';
import { when } from '../util.js';

if (process.env.NODE_ENV === 'production') throw new Error('Refusing to add demo data in production.');
if (await one('SELECT 1 FROM users LIMIT 1')) {
  console.log('The database already has accounts, so no demo data was added.');
  await pool.end();
  process.exit(0);
}

const password = 'demo-pass-123';
const hash = await bcrypt.hash(password, 10);
const hours = (h) => new Date(Date.now() + h * 3_600_000);
const codes = [];

await transaction(async (tx) => {
  const company = await tx.one(`INSERT INTO companies (name) VALUES ('Demo Shuttle Sacco') RETURNING id`);
  const addUser = (name, phone, role, companyId = null) =>
    tx.query('INSERT INTO users (name, phone, password_hash, role, company_id) VALUES ($1,$2,$3,$4,$5)',
      [name, phone, hash, role, companyId]);
  await addUser('Demo Clerk', '+254700000001', 'transporter', company.id);
  await addUser('Demo Sender', '+254700000002', 'customer');
  await addUser('Demo Receiver', '+254700000003', 'customer');

  const addTrip = (reg, destination, departs, eta, status) =>
    tx.one(
      `INSERT INTO trips (company_id, vehicle_reg, driver_name, origin, destination, departs_at, eta,
                          original_eta, status, departed_at)
       VALUES ($1,$2,'Demo Driver','Nairobi',$3,$4,$5,$5,$6::text,
               CASE WHEN $6::text = 'in_transit' THEN $4::timestamptz END) RETURNING *`,
      [company.id, reg, destination, departs, eta, status]);
  const onRoad = await addTrip('KDA 123A', 'Nakuru', hours(-1), hours(2), 'in_transit');
  await addTrip('KDB 456B', 'Eldoret', hours(3), hours(9), 'scheduled');

  const addParcel = async (description, destination, trip) => {
    const p = await insertParcel(tx, {
      companyId: company.id, senderName: 'Demo Sender', senderPhone: '+254700000002',
      receiverName: 'Demo Receiver', receiverPhone: '+254700000003', description,
      weightKg: 2.5, declaredValue: 1500, fee: 300, paid: true,
      origin: 'Nairobi', destination, status: 'received',
    });
    await addEvent(tx, p.id, 'Received at Nairobi.');
    if (trip) {
      await tx.query(`UPDATE parcels SET trip_id = $2, status = 'in_transit' WHERE id = $1`, [p.id, trip.id]);
      await addEvent(tx, p.id, `Left Nairobi on ${trip.vehicle_reg}. Expected arrival ${when(trip.eta)}.`);
    }
    codes.push(p.tracking_code);
  };
  await addParcel('Box of textbooks', 'Nakuru', onRoad);
  await addParcel('Phone charger and documents', 'Nakuru', onRoad);
  await addParcel('Bag of clothes', 'Eldoret', null);
});

console.log(`
Demo data added. All demo accounts use the password: ${password}
  Transporter  0700000001
  Sender       0700000002
  Receiver     0700000003
Tracking codes to try: ${codes.join(', ')}
`);
await pool.end();
