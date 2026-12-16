import { and, eq } from 'drizzle-orm';
import { db, one, nowIso } from '../db/client.js';
import { jobs, companies, applications } from '../db/schema.js';
import { findDuplicate } from './dedupe.js';
import { normalizeTitle, normalizeUrl, canonicalUrl, titleKey, detectWorkMode } from './normalize.js';
import { logActivity } from './activity.js';

/** Existing row for this role at this company (or another row for the same company), if any. */
export async function findExistingJob(company, title, jobUrl, tx = db) {
  return (await findDuplicate(company, title, jobUrl, tx)).job || null;
}

async function companyOf(input, tx) {
  return input.company || one(tx.select().from(companies).where(eq(companies.id, input.companyId)));
}

/**
 * Insert a job if it is new, otherwise refresh last_seen_at on the row we already have.
 * Returns { job, created } or { blocked } when the role was deleted or applied to before.
 */
export async function upsertJob(input, { markNew = true, source = 'scraper', existing, tx = db, pendingOnly = false } = {}) {
  let found = existing;
  if (found === undefined) {
    const dup = await findDuplicate(await companyOf(input, tx), input.title, input.jobUrl, tx);
    if (dup.blocked) return { job: null, created: false, blocked: dup.blocked };
    found = dup.job || null;
  }
  const ts = nowIso();
  if (found) {
    const patch = { lastSeenAt: ts, isActive: true };
    const fresh = { techStack: input.techStack, location: input.location, jobDescriptionRaw: input.jobDescriptionRaw };
    if (pendingOnly) {
      // Sync rule: refresh a role's details only while it is still Pending (no application, or status Pending).
      const app = await one(tx.select({ status: applications.status }).from(applications).where(eq(applications.jobId, found.id)));
      if ((app?.status || 'Pending') !== 'Pending') {
        await tx.update(jobs).set({ lastSeenAt: ts }).where(eq(jobs.id, found.id));
        return { job: found, created: false, updated: false };
      }
      for (const [k, v] of Object.entries(fresh)) if (v && v !== found[k]) patch[k] = v;
    } else {
      for (const [k, v] of Object.entries(fresh)) if (v && !found[k]) patch[k] = v;
    }
    const updated = Object.keys(patch).some((k) => !['lastSeenAt', 'isActive'].includes(k));
    await tx.update(jobs).set({ ...patch, updatedAt: ts }).where(eq(jobs.id, found.id));
    return { job: { ...found, ...patch }, created: false, updated };
  }
  const [row] = await tx.insert(jobs).values({
    companyId: input.companyId,
    title: input.title.trim(),
    normalizedTitle: normalizeTitle(input.title),
    titleKey: titleKey(input.title),
    canonicalUrl: canonicalUrl(input.jobUrl),
    techStack: input.techStack || null,
    matchedResume: input.matchedResume || null,
    fitScore: input.fitScore || null,
    fitReasoning: input.fitReasoning || null,
    fitEngine: input.fitEngine || null,
    aiKeywords: input.aiKeywords || null,
    aiKeywordsHash: input.aiKeywordsHash || null,
    location: input.location || null,
    workMode: input.workMode || detectWorkMode(input.location),
    jobUrl: normalizeUrl(input.jobUrl),
    jobDescriptionRaw: input.jobDescriptionRaw || null,
    isNew: markNew,
    lastSeenAt: ts,
    ingestedAt: input.ingestedAt || ts,
    updatedAt: ts,
  }).onConflictDoNothing().returning();
  if (!row) {
    // Lost a race with a concurrent insert of the same role: treat as existing.
    return { job: await one(tx.select().from(jobs).where(and(eq(jobs.companyId, input.companyId), eq(jobs.titleKey, titleKey(input.title))))), created: false };
  }
  await logActivity({ jobId: row.id, type: 'ingested', message: `Ingested from ${source}` }, tx);
  return { job: row, created: true };
}
