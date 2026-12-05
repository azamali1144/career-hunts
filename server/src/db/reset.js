import { pool, closeDb } from './client.js';

// Drops every table (and the migration history) so "npm run db:migrate && npm run db:seed" rebuilds from scratch.
if (!process.argv.includes('--yes')) {
  console.log('This deletes ALL data in the database (jobs, applications, resumes, documents). Re-run with: npm run db:reset -- --yes');
  process.exit(1);
}
await pool.query('DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
console.log('Database emptied. Run "npm run db:migrate && npm run db:seed" to rebuild it.');
await closeDb();
