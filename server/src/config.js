import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, '..', '..');

// Load ../.env here (values already in the environment win), so `npm run dev` can watch only src/.
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  const before = { ...process.env };
  process.loadEnvFile(envFile);
  Object.assign(process.env, before);
}

const dataDir = path.resolve(ROOT, process.env.DATA_DIR || 'data');

export const config = {
  port: Number(process.env.PORT || 4000),
  host: process.env.HOST || '127.0.0.1',
  appPassword: process.env.APP_PASSWORD || '',
  dataDir,
  // PostgreSQL holds everything: companies, jobs, applications, base resumes and generated files.
  databaseUrl: process.env.DATABASE_URL || 'postgres://career:career@localhost:5432/career_hunts',
  // One-time inputs only: the seed files and, for the migration, the old SQLite file and resumes.
  importDir: path.join(dataDir, 'import'),
  resumesDir: path.join(dataDir, 'resumes'),
  legacySqliteFile: path.join(dataDir, 'jobs_tracker.db'),
  webDist: path.join(ROOT, 'web', 'dist'),
  migrationsDir: path.resolve(here, '..', 'drizzle'),
  scrape: {
    cron: process.env.SCRAPE_CRON || '0 */12 * * *',
    concurrency: Number(process.env.SCRAPE_CONCURRENCY || 3),
    timeoutMs: Number(process.env.SCRAPE_TIMEOUT_MS || 20000),
    headless: /^(1|true|yes)$/i.test(process.env.SCRAPE_HEADLESS || ''),
  },
  ai: {
    apiKey: process.env.ANTHROPIC_API_KEY || '',
    model: process.env.ANTHROPIC_MODEL || 'claude-opus-5-5',
    // Per-task models: write = tailoring + cover letters, mid = fit + emails, fast = keywords + page reading.
    models: {
      write: process.env.ANTHROPIC_MODEL || 'claude-opus-5-5',
      mid: process.env.ANTHROPIC_MODEL_MID || 'claude-sonnet-5-5',
      fast: process.env.ANTHROPIC_MODEL_FAST || 'claude-haiku-5-5',
    },
  },
  applicant: {
    name: process.env.APPLICANT_NAME || '',
    email: process.env.APPLICANT_EMAIL || '',
    phone: process.env.APPLICANT_PHONE || '',
    linkedin: process.env.APPLICANT_LINKEDIN || '',
    address: process.env.APPLICANT_ADDRESS || '',
    company: process.env.APPLICANT_COMPANY || '',
    position: process.env.APPLICANT_POSITION || '',
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 465),
    secure: !/^(0|false|no)$/i.test(process.env.SMTP_SECURE || 'true'),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || process.env.SMTP_USER || '',
  },
};

for (const dir of [config.dataDir, config.importDir]) {
  fs.mkdirSync(dir, { recursive: true });
}
