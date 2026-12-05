import { Database } from './sqlite.js';
import { BaseSQLiteDatabase, SQLiteSyncDialect } from 'drizzle-orm/sqlite-core';
import { BetterSQLiteSession } from 'drizzle-orm/better-sqlite3/session';
import { createTableRelationsHelpers, extractTablesRelationalConfig } from 'drizzle-orm/relations';
import { migrate as runMigrations } from 'drizzle-orm/better-sqlite3/migrator';
import { config } from '../config.js';
import * as schema from './schema.js';

export const sqlite = new Database(config.dbFile);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

// Same wiring as drizzle-orm/better-sqlite3's drizzle(), but over our node:sqlite adapter
// (the stock entry point imports the better-sqlite3 package, which needs a native build).
function createDb(client) {
  const dialect = new SQLiteSyncDialect();
  const rel = extractTablesRelationalConfig(schema, createTableRelationsHelpers);
  const relSchema = { fullSchema: schema, schema: rel.tables, tableNamesMap: rel.tableNamesMap };
  const session = new BetterSQLiteSession(client, dialect, relSchema, {});
  const database = new BaseSQLiteDatabase('sync', dialect, session, relSchema);
  database.$client = client;
  return database;
}

export const db = createDb(sqlite);

export function migrate() {
  runMigrations(db, { migrationsFolder: config.migrationsDir });
}

export const nowIso = () => new Date().toISOString();
