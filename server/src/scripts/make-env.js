import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';

const target = new URL('../../../.env', import.meta.url);
const example = new URL('../../../.env.example', import.meta.url);

if (existsSync(target)) {
  console.log('.env already exists, leaving it unchanged.');
} else {
  const text = readFileSync(example, 'utf8')
    .replace('JWT_SECRET=', `JWT_SECRET=${randomBytes(32).toString('hex')}`);
  writeFileSync(target, text);
  console.log('Created .env. Open it and set DATABASE_URL to match your PostgreSQL password.');
}
