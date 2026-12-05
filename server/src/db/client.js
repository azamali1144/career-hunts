import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate as runMigrations } from 'drizzle-orm/node-postgres/migrator';
import { config } from '../config.js';
import * as schema from './schema.js';

// timestamptz -> ISO string ("2026-12-05T04:20:00.000Z"); date -> "YYYY-MM-DD"; COUNT/SUM bigint -> number.
const toIso = (v) => {
  const d = new Date(v.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
  return Number.isNaN(d.getTime()) ? v : d.toISOString();
};
pg.types.setTypeParser(1184, toIso); // timestamptz
pg.types.setTypeParser(1114, (v) => toIso(`${v}Z`)); // timestamp
pg.types.setTypeParser(1082, (v) => v); // date
pg.types.setTypeParser(20, (v) => Number(v)); // int8
pg.types.setTypeParser(1700, (v) => Number(v)); // numeric

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 10 });
pool.on('error', (err) => console.error('[db] idle client error:', err.message));

export const db = drizzle(pool, { schema });

/** Raw SQL helper for the read models: q(text, params) -> rows. */
export async function q(text, params = []) {
  const r = await pool.query(text, params);
  return r.rows;
}
export const q1 = async (text, params) => (await q(text, params))[0] ?? null;

/** First row of a drizzle query, or null. */
export const one = async (query) => (await query)[0] ?? null;

export async function migrate() {
  await runMigrations(db, { migrationsFolder: config.migrationsDir });
}

export async function closeDb() {
  await pool.end();
}

export const nowIso = () => new Date().toISOString();
