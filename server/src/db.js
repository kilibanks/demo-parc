import pg from 'pg';
import { config } from './config.js';

export const pool = new pg.Pool({ connectionString: config.databaseUrl });

export async function query(text, params) {
  const result = await pool.query(text, params);
  return result.rows;
}

export async function one(text, params) {
  return (await query(text, params))[0] || null;
}

/** Runs `work` inside a transaction. `work` receives { query, one }. */
export async function transaction(work) {
  const client = await pool.connect();
  const tx = {
    query: async (text, params) => (await client.query(text, params)).rows,
    one: async (text, params) => (await client.query(text, params)).rows[0] || null,
  };
  try {
    await client.query('BEGIN');
    const result = await work(tx);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
