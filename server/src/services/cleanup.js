import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { db, nowIso, sqlite } from '../db/client.js';
import { companies, jobs } from '../db/schema.js';
import { config } from '../config.js';
import { getSetting, setSetting } from './settingsStore.js';
import { resumeTexts } from './resumes.js';
import { normalizeTitle } from './normalize.js';
import { screenJob, isPlaceholderName, nameFromWebsite } from './screen.js';

/**
 * Removing jobs from the feed. A deleted job is remembered (company + normalised title) so the
 * next sync does not add it back. Jobs you have already acted on (applied, emailed, moved past
 * Pending) are never removed by the re-check.
 */
const DISMISSED_KEY = 'dismissed_jobs';
const key = (companyId, title) => `${companyId}|${normalizeTitle(title)}`;

function dismissedSet() {
  try { return new Set(JSON.parse(getSetting(DISMISSED_KEY, '[]'))); } catch { return new Set(); }
}

export function isDismissed(companyId, title) {
  return dismissedSet().has(key(companyId, title));
}

function rememberDismissed(rows) {
  const set = dismissedSet();
  for (const r of rows) set.add(key(r.companyId, r.title));
  setSetting(DISMISSED_KEY, JSON.stringify([...set].slice(-5000)));
}

function removeJobs(rows) {
  if (!rows.length) return 0;
  rememberDismissed(rows);
  const del = sqlite.prepare('DELETE FROM jobs WHERE id = ?');
  sqlite.transaction(() => { for (const r of rows) del.run(r.id); })();
  for (const r of rows) fs.rmSync(path.join(config.generatedDir, String(r.id)), { recursive: true, force: true });
  return rows.length;
}

/** Delete one job from the feed (and its application, files and timeline). */
export function deleteJob(id) {
  const row = db.select().from(jobs).where(eq(jobs.id, id)).get();
  if (!row) return { deleted: 0 };
  return { deleted: removeJobs([row]) };
}

export function deleteJobs(ids) {
  const rows = ids.map((id) => db.select().from(jobs).where(eq(jobs.id, id)).get()).filter(Boolean);
  return { deleted: removeJobs(rows) };
}

/** Jobs that have been acted on are kept even if they fail the screen. */
function touchedJobIds() {
  return new Set(sqlite.prepare(`SELECT job_id FROM applications
    WHERE status <> 'Pending' OR email_sent = 1 OR applied_at IS NOT NULL`).all().map((r) => r.job_id));
}

/** Rename companies whose sheet name is a page title ("Home") after their website. */
export function fixPlaceholderCompanyNames() {
  const fixed = [];
  for (const c of db.select({ id: companies.id, name: companies.name, website: companies.website }).from(companies).all()) {
    if (!isPlaceholderName(c.name)) continue;
    const name = nameFromWebsite(c.website);
    if (!name) continue;
    db.update(companies).set({ name, updatedAt: nowIso() }).where(eq(companies.id, c.id)).run();
    fixed.push({ from: c.name, to: name });
  }
  return fixed;
}

/**
 * Re-run the screening rules over every job in the database. With dryRun, only report what
 * would be removed.
 */
export function recheckJobs({ dryRun = false } = {}) {
  const texts = resumeTexts();
  const keep = touchedJobIds();
  const rows = db.select({ id: jobs.id, companyId: jobs.companyId, title: jobs.title, techStack: jobs.techStack, jobDescriptionRaw: jobs.jobDescriptionRaw, companyName: companies.name })
    .from(jobs).innerJoin(companies, eq(jobs.companyId, companies.id)).all();
  const remove = [];
  const kept = [];
  for (const r of rows) {
    const s = screenJob(r, texts);
    if (s.ok) continue;
    const item = { id: r.id, companyId: r.companyId, title: r.title, company: r.companyName, reason: s.reason };
    if (keep.has(r.id)) kept.push(item); else remove.push(item);
  }
  const renamed = dryRun ? [] : fixPlaceholderCompanyNames();
  const removed = dryRun ? 0 : removeJobs(remove);
  return { checked: rows.length, toRemove: remove, keptBecauseActedOn: kept, removed, renamedCompanies: renamed, dryRun };
}
