/**
 * One-time move from the old SQLite file (data/jobs_tracker.db) into PostgreSQL.
 * Copies companies, jobs, applications (statuses, notes, follow-ups, email state), the timeline,
 * sync logs, settings, base resumes and every generated resume/cover-letter file it can still find.
 *
 *   npm run db:import-sqlite                    # PostgreSQL must be empty
 *   npm run db:import-sqlite -- --replace       # empty PostgreSQL first, then import
 *   npm run db:import-sqlite -- path/to/file.db
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pool, migrate, closeDb } from './client.js';
import { config } from '../config.js';
import { normalizeCompanyName, normalizeTitle, titleKey, canonicalUrl } from '../services/normalize.js';

const require = createRequire(import.meta.url);
const emit = process.emitWarning;
process.emitWarning = (w, ...rest) => (String(w).includes('SQLite') ? undefined : emit.call(process, w, ...rest));
const { DatabaseSync } = require('node:sqlite');

const args = process.argv.slice(2);
const replace = args.includes('--replace');
const file = path.resolve(args.find((a) => !a.startsWith('--')) || config.legacySqliteFile);
if (!fs.existsSync(file)) {
  console.error(`No SQLite file at ${file}. Nothing to import.`);
  process.exit(1);
}

const lite = new DatabaseSync(file, { readOnly: true });
const all = (sql) => { try { return lite.prepare(sql).all(); } catch { return []; } };
const bool = (v) => v === 1 || v === true || v === '1';
const readFile = (p) => {
  if (!p) return null;
  for (const candidate of [p, path.join(config.dataDir, 'generated', ...String(p).split(/[\\/]/).slice(-2))]) {
    try { if (fs.existsSync(candidate)) return fs.readFileSync(candidate); } catch { /* ignore */ }
  }
  return null;
};

await migrate();
const client = await pool.connect();
const stats = { companies: 0, jobs: 0, duplicateJobsMerged: 0, applications: 0, documents: 0, activity: 0, scrapeLogs: 0, resumes: 0, settings: 0, blocklist: 0 };
try {
  const { rows: [{ n }] } = await client.query('SELECT (SELECT COUNT(*) FROM companies) + (SELECT COUNT(*) FROM jobs) AS n');
  if (Number(n) > 0 && !replace) {
    console.error('PostgreSQL already has data. Re-run with --replace to empty it first and import the SQLite file.');
    process.exit(1);
  }
  await client.query('BEGIN');
  if (replace) await client.query('TRUNCATE companies, jobs, applications, documents, activity, job_blocklist, scrape_logs, resumes, settings RESTART IDENTITY CASCADE');

  const companies = all('SELECT * FROM companies');
  for (const c of companies) {
    await client.query(`INSERT INTO companies (id, name, name_key, website, careers_url, primary_email, email_verified, hr_email, category, address, phone,
      relevance, website_status, last_scraped_at, scrape_status, status_note, http_status, ssl_ok, ats_type, source, created_at, updated_at, country, city, area, careers_checked_at)
      OVERRIDING SYSTEM VALUE VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,COALESCE($21::timestamptz, now()),COALESCE($22::timestamptz, now()),
      'Pakistan','Islamabad','Gulberg', CASE WHEN $5::text IS NULL THEN now() END)`, // the SQLite version only ever held the Gulberg list
    [c.id, c.name, normalizeCompanyName(c.name), c.website, c.careers_url, c.primary_email, bool(c.email_verified), c.hr_email, c.category, c.address, c.phone,
      c.relevance, c.website_status, c.last_scraped_at, c.scrape_status, c.status_note, c.http_status, c.ssl_ok == null ? null : bool(c.ssl_ok), c.ats_type, c.source || 'sheet', c.created_at, c.updated_at]);
    stats.companies += 1;
  }

  // Jobs: the old database could hold the same role twice; keep the first and remap the rest.
  const jobIdMap = new Map();
  const byKey = new Map();
  for (const j of all('SELECT * FROM jobs ORDER BY id')) {
    const key = `${j.company_id}|${titleKey(j.title)}`;
    if (byKey.has(key)) { jobIdMap.set(j.id, byKey.get(key)); stats.duplicateJobsMerged += 1; continue; }
    await client.query(`INSERT INTO jobs (id, company_id, title, normalized_title, title_key, canonical_url, tech_stack, matched_resume, fit_score, fit_reasoning,
      location, work_mode, job_url, job_description_raw, is_new, is_active, last_seen_at, ingested_at, updated_at)
      OVERRIDING SYSTEM VALUE VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,COALESCE($18::timestamptz, now()),COALESCE($19::timestamptz, now()))`,
    [j.id, j.company_id, j.title, j.normalized_title || normalizeTitle(j.title), titleKey(j.title), canonicalUrl(j.job_url), j.tech_stack, j.matched_resume, j.fit_score,
      j.fit_reasoning, j.location, j.work_mode, j.job_url, j.job_description_raw, bool(j.is_new), j.is_active == null ? true : bool(j.is_active), j.last_seen_at, j.ingested_at, j.updated_at]);
    byKey.set(key, j.id);
    jobIdMap.set(j.id, j.id);
    stats.jobs += 1;
  }

  const appIdMap = new Map();
  const appByJob = new Set();
  for (const a of all('SELECT * FROM applications ORDER BY id')) {
    const jobId = jobIdMap.get(a.job_id);
    if (!jobId || appByJob.has(jobId)) continue;
    appByJob.add(jobId);
    await client.query(`INSERT INTO applications (id, job_id, status, email_sent, email_sent_at, recipient_email, base_resume, tailored_resume_json, ats_before, ats_after,
      cover_letter_text, email_subject, email_body, applied_at, follow_up_date, notes, created_at, updated_at)
      OVERRIDING SYSTEM VALUE VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,COALESCE($17::timestamptz, now()),COALESCE($18::timestamptz, now()))`,
    [a.id, jobId, a.status || 'Pending', bool(a.email_sent), a.email_sent_at, a.recipient_email, a.base_resume, a.tailored_resume_json, a.ats_before, a.ats_after,
      a.cover_letter_text, a.email_subject, a.email_body, a.applied_at, a.follow_up_date || null, a.notes, a.created_at, a.updated_at]);
    appIdMap.set(a.id, a.id);
    stats.applications += 1;
    for (const [col, kind, mime] of [
      ['tailored_resume_path', 'resume_pdf', 'application/pdf'],
      ['tailored_resume_docx_path', 'resume_docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      ['cover_letter_path', 'cover_letter_pdf', 'application/pdf'],
    ]) {
      const data = readFile(a[col]);
      if (!data) continue;
      await client.query('INSERT INTO documents (application_id, kind, file_name, mime_type, size, data) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
        [a.id, kind, path.basename(String(a[col]).replace(/\\/g, '/')), mime, data.length, data]);
      stats.documents += 1;
    }
  }

  for (const e of all('SELECT * FROM activity ORDER BY id')) {
    const jobId = e.job_id == null ? null : jobIdMap.get(e.job_id);
    if (e.job_id != null && !jobId) continue;
    const appId = e.application_id == null ? null : appIdMap.get(e.application_id) ?? null;
    await client.query('INSERT INTO activity (job_id, application_id, type, message, meta, at) VALUES ($1,$2,$3,$4,$5,COALESCE($6::timestamptz, now()))',
      [jobId, appId, e.type, e.message, e.meta, e.at]);
    stats.activity += 1;
  }

  for (const l of all('SELECT * FROM scrape_logs ORDER BY id')) {
    await client.query(`INSERT INTO scrape_logs (run_at, finished_at, trigger, companies_checked, new_jobs_found, errors_count, summary_json)
      VALUES (COALESCE($1::timestamptz, now()),$2,$3,$4,$5,$6,$7)`, [l.run_at, l.finished_at, l.trigger || 'cron', l.companies_checked || 0, l.new_jobs_found || 0, l.errors_count || 0, l.summary_json]);
    stats.scrapeLogs += 1;
  }

  const companyById = new Map(companies.map((c) => [c.id, c]));
  for (const s of all('SELECT * FROM settings')) {
    if (s.key === 'dismissed_jobs') {
      // Old "deleted jobs" list ("companyId|normalized title") becomes blocklist rows.
      let keys = [];
      try { keys = JSON.parse(s.value); } catch { /* ignore */ }
      for (const k of keys) {
        const [cid, ...rest] = String(k).split('|');
        const c = companyById.get(Number(cid));
        if (!c) continue;
        const t = rest.join('|');
        const r = await client.query(`INSERT INTO job_blocklist (company_key, title_key, title, company, reason) VALUES ($1,$2,$3,$4,'deleted') ON CONFLICT DO NOTHING`,
          [normalizeCompanyName(c.name), titleKey(t), t, c.name]);
        stats.blocklist += r.rowCount;
      }
      continue;
    }
    await client.query('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [s.key, s.value]);
    stats.settings += 1;
  }

  for (const r of all('SELECT * FROM resumes')) {
    const data = readFile(r.file_path) || readFile(path.join(config.resumesDir, r.kind === 'AI' ? 'ai.pdf' : 'sde.pdf'));
    if (!data) { console.warn(`  base resume ${r.kind}: PDF not found at ${r.file_path}, upload it again in Settings`); continue; }
    await client.query(`INSERT INTO resumes (kind, file_name, data, raw_text, parsed_json, uploaded_at) VALUES ($1,$2,$3,$4,$5,COALESCE($6::timestamptz, now()))
      ON CONFLICT (kind) DO UPDATE SET file_name = EXCLUDED.file_name, data = EXCLUDED.data, raw_text = EXCLUDED.raw_text, parsed_json = EXCLUDED.parsed_json`,
    [r.kind, r.file_name, data, r.raw_text, r.parsed_json, r.uploaded_at]);
    stats.resumes += 1;
  }

  // Blocklist every role already applied to, so it can never come back as a "new" job.
  const applied = await client.query(`INSERT INTO job_blocklist (company_key, title_key, canonical_url, title, company, reason)
    SELECT c.name_key, j.title_key, j.canonical_url, j.title, c.name, 'applied'
    FROM applications a JOIN jobs j ON j.id = a.job_id JOIN companies c ON c.id = j.company_id
    WHERE a.status <> 'Pending' OR a.email_sent OR a.applied_at IS NOT NULL
    ON CONFLICT DO NOTHING`);
  stats.blocklist += applied.rowCount;

  for (const t of ['companies', 'jobs', 'applications', 'documents', 'activity', 'scrape_logs', 'job_blocklist']) {
    await client.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), GREATEST((SELECT COALESCE(MAX(id), 0) FROM ${t}), 1), (SELECT COUNT(*) > 0 FROM ${t}))`);
  }
  await client.query('COMMIT');
  console.log(`Imported from ${file}:`, stats);
  console.log('The SQLite file is no longer used. Keep it as a backup or delete it.');
} catch (err) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('Import failed, nothing was changed:', err.message);
  process.exitCode = 1;
} finally {
  client.release();
  lite.close();
  await closeDb();
}
