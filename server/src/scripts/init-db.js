import { readFileSync } from 'node:fs';
import pg from 'pg';
import { config } from '../config.js';

// 1. Create the database if it does not exist yet.
const url = new URL(config.databaseUrl);
const name = decodeURIComponent(url.pathname.slice(1));
const adminUrl = new URL(url);
adminUrl.pathname = '/postgres';

try {
  const admin = new pg.Client({ connectionString: adminUrl.toString() });
  await admin.connect();
  const found = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
  if (!found.rowCount) {
    await admin.query(`CREATE DATABASE "${name.replaceAll('"', '""')}"`);
    console.log(`Created database "${name}".`);
  }
  await admin.end();
} catch (error) {
  console.warn(`Could not check or create the database (${error.message}). Trying the tables anyway.`);
}

// 2. Create the tables.
const client = new pg.Client({ connectionString: config.databaseUrl });
await client.connect();
await client.query(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
await client.end();
console.log('Tables are ready.');
