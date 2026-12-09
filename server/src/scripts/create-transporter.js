// Usage: npm run create-transporter -- "Company name" "Staff name" 0712345678 "password"
import bcrypt from 'bcryptjs';
import { pool, one, transaction } from '../db.js';
import { normalisePhone } from '../util.js';

const [company, name, rawPhone, password] = process.argv.slice(2);
const phone = normalisePhone(rawPhone);

if (!company || !name || !phone || !password || password.length < 8) {
  console.error('Usage: npm run create-transporter -- "Company name" "Staff name" 0712345678 "password (8+ characters)"');
  process.exitCode = 1;
} else if (await one('SELECT 1 FROM users WHERE phone = $1', [phone])) {
  console.error(`${phone} already has an account. Use a different number for staff.`);
  process.exitCode = 1;
} else {
  const hash = await bcrypt.hash(password, 10);
  await transaction(async (tx) => {
    const c = await tx.one(
      `INSERT INTO companies (name) VALUES ($1)
       ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [company.trim()]);
    await tx.query(
      `INSERT INTO users (name, phone, password_hash, role, company_id) VALUES ($1, $2, $3, 'transporter', $4)`,
      [name.trim(), phone, hash, c.id]);
  });
  console.log(`Transporter account created for ${name} (${phone}) at ${company}.`);
}
await pool.end();
