import { createRequire } from 'node:module';

/**
 * SQLite through Node's built-in `node:sqlite` (no native build step, works on any OS).
 * This is a thin adapter exposing the small part of the better-sqlite3 API that
 * drizzle-orm's better-sqlite3 driver and our own queries use.
 */

// Node 22 prints an ExperimentalWarning for node:sqlite; it is stable in newer releases.
const emitWarning = process.emitWarning;
process.emitWarning = function filtered(warning, ...rest) {
  if (String(warning?.message ?? warning).includes('SQLite is an experimental feature')) return;
  return emitWarning.call(process, warning, ...rest);
};
const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite');

const norm = (args) => args.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));

class Statement {
  constructor(stmt) {
    this.stmt = stmt;
    this.asArrays = false;
  }

  raw(toggle = true) {
    this.asArrays = toggle;
    return this;
  }

  prep() {
    this.stmt.setReturnArrays(this.asArrays);
    return this.stmt;
  }

  run(...args) {
    const r = this.prep().run(...norm(args));
    return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
  }

  get(...args) {
    return this.prep().get(...norm(args));
  }

  all(...args) {
    return this.prep().all(...norm(args));
  }

  *iterate(...args) {
    yield* this.prep().iterate(...norm(args));
  }
}

export class Database {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.depth = 0;
  }

  prepare(sql) {
    return new Statement(this.db.prepare(sql));
  }

  exec(sql) {
    this.db.exec(sql);
    return this;
  }

  pragma(source) {
    this.db.exec(`PRAGMA ${source}`);
  }

  /** better-sqlite3 style: returns a function that runs `fn` inside a transaction (nested = savepoint). */
  transaction(fn) {
    return (...args) => {
      const sp = `sp_${this.depth}`;
      this.db.exec(this.depth === 0 ? 'BEGIN' : `SAVEPOINT ${sp}`);
      this.depth += 1;
      try {
        const out = fn(...args);
        this.depth -= 1;
        this.db.exec(this.depth === 0 ? 'COMMIT' : `RELEASE ${sp}`);
        return out;
      } catch (err) {
        this.depth -= 1;
        this.db.exec(this.depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}; RELEASE ${sp}`);
        throw err;
      }
    };
  }

  close() {
    this.db.close();
  }
}
