import { eq, inArray } from 'drizzle-orm';
import { db, one, q, nowIso } from '../db/client.js';
import { companies, jobs, jobBlocklist } from '../db/schema.js';
import { resumeTexts } from './resumes.js';
import { normalizeCompanyName, titleKey, canonicalUrl } from './normalize.js';
import { screenJob, isPlaceholderName, nameFromWebsite } from './screen.js';
import { duplicateGroups } from './dedupe.js';

/**
 * Removing jobs from the feed. A deleted job goes on the blocklist (company + title key, and the
 * posting URL) so no later sync or seed adds it back. Jobs you have already acted on (applied,
 * emailed, moved past Pending) are never removed by the re-check.
 */
const companyKeyOf = (c) => c.nameKey || normalizeCompanyName(c.name);

export async function blockJob(row, reason, tx = db) {
  await tx.insert(jobBlocklist).values({
    companyKey: companyKeyOf(row.company),
    titleKey: row.titleKey || titleKey(row.title),
    canonicalUrl: row.canonicalUrl || canonicalUrl(row.jobUrl),
    title: row.title,
    company: row.company.name,
    reason,
  }).onConflictDoNothing();
}

/** Put a job you applied to (or emailed) on the blocklist, so it is never ingested again. */
export async function blockAppliedJob(jobId) {
  const [row] = await jobsWithCompany([jobId]);
  if (row) await blockJob(row, 'applied');
}

async function jobsWithCompany(ids) {
  if (!ids.length) return [];
  return (await db.select({ job: jobs, company: companies }).from(jobs)
    .innerJoin(companies, eq(jobs.companyId, companies.id)).where(inArray(jobs.id, ids)))
    .map((r) => ({ ...r.job, company: r.company }));
}

async function removeJobs(rows, { block = true } = {}) {
  if (!rows.length) return 0;
  await db.transaction(async (tx) => {
    if (block) for (const r of rows) await blockJob(r, 'deleted', tx);
    // Applications, documents and the timeline go with the job (ON DELETE CASCADE).
    await tx.delete(jobs).where(inArray(jobs.id, rows.map((r) => r.id)));
  });
  return rows.length;
}

/** Delete one job from the feed (and its application, files and timeline). */
export async function deleteJob(id) {
  return { deleted: await removeJobs(await jobsWithCompany([id])) };
}

export async function deleteJobs(ids) {
  return { deleted: await removeJobs(await jobsWithCompany(ids)) };
}

/** Jobs that have been acted on are kept even if they fail the screen. */
async function touchedJobIds() {
  const rows = await q(`SELECT job_id FROM applications WHERE status <> 'Pending' OR email_sent OR applied_at IS NOT NULL`);
  return new Set(rows.map((r) => r.job_id));
}

/** Rename companies whose sheet name is a page title ("Home") after their website. */
export async function fixPlaceholderCompanyNames() {
  const fixed = [];
  for (const c of await db.select({ id: companies.id, name: companies.name, website: companies.website }).from(companies)) {
    if (!isPlaceholderName(c.name)) continue;
    const name = nameFromWebsite(c.website);
    if (!name) continue;
    await db.update(companies).set({ name, nameKey: normalizeCompanyName(name), updatedAt: nowIso() }).where(eq(companies.id, c.id));
    fixed.push({ from: c.name, to: name });
  }
  return fixed;
}

/**
 * Re-run the screening rules over every job in the database. With dryRun, only report what
 * would be removed.
 */
export async function recheckJobs({ dryRun = false } = {}) {
  const texts = resumeTexts();
  const keep = await touchedJobIds();
  const rows = (await db.select({ job: jobs, company: companies }).from(jobs).innerJoin(companies, eq(jobs.companyId, companies.id)))
    .map((r) => ({ ...r.job, company: r.company }));
  const remove = [];
  const kept = [];
  for (const r of rows) {
    const s = screenJob(r, texts);
    if (s.ok) continue;
    const item = { id: r.id, title: r.title, company: r.company.name, reason: s.reason };
    if (keep.has(r.id)) kept.push(item); else remove.push({ ...item, row: r });
  }

  // Duplicates of the same role: keep the one you acted on (else the oldest), remove the rest.
  const failing = new Set(remove.map((x) => x.id));
  const dupes = [];
  for (const group of await duplicateGroups()) {
    group.sort((a, b) => Number(keep.has(b.id)) - Number(keep.has(a.id)) || a.id - b.id);
    const [first, ...rest] = group;
    for (const r of rest) {
      if (keep.has(r.id) || failing.has(r.id)) continue;
      dupes.push({ id: r.id, title: r.title, company: r.company.name, reason: `Duplicate of #${first.id} "${first.title}" (${first.company.name}).`, row: r });
    }
  }

  const renamed = dryRun ? [] : await fixPlaceholderCompanyNames();
  let removed = 0;
  if (!dryRun) {
    removed += await removeJobs(remove.map((x) => x.row));
    removed += await removeJobs(dupes.map((x) => x.row), { block: false });
  }
  const strip = ({ row, ...x }) => x;
  return { checked: rows.length, toRemove: [...remove, ...dupes].map(strip), duplicates: dupes.length, keptBecauseActedOn: kept, removed, renamedCompanies: renamed, dryRun };
}
