import { and, eq } from 'drizzle-orm';
import { db, one, nowIso } from '../db/client.js';
import { jobs } from '../db/schema.js';
import { normalizeTitle, normalizeUrl, canonicalUrl, titleKey, detectWorkMode } from './normalize.js';
import { logActivity } from './activity.js';

/**
 * Find an existing job at this company: same title key (order-insensitive title), or the same
 * canonical posting URL when the URL points at one posting.
 */
export async function findExistingJob(companyId, title, jobUrl, tx = db) {
  const byTitle = await one(tx.select().from(jobs).where(and(eq(jobs.companyId, companyId), eq(jobs.titleKey, titleKey(title)))));
  if (byTitle) return byTitle;
  const url = canonicalUrl(jobUrl);
  if (!url) return null;
  return one(tx.select().from(jobs).where(and(eq(jobs.companyId, companyId), eq(jobs.canonicalUrl, url), eq(jobs.normalizedTitle, normalizeTitle(title)))));
}

/** Insert a job if it is new, otherwise refresh last_seen_at. Returns { job, created }. */
export async function upsertJob(input, { markNew = true, source = 'scraper', existing, tx = db } = {}) {
  const found = existing === undefined ? await findExistingJob(input.companyId, input.title, input.jobUrl, tx) : existing;
  const ts = nowIso();
  if (found) {
    const patch = { lastSeenAt: ts, isActive: true };
    for (const [k, v] of Object.entries({ techStack: input.techStack, location: input.location, jobDescriptionRaw: input.jobDescriptionRaw })) {
      if (v && !found[k]) patch[k] = v;
    }
    await tx.update(jobs).set({ ...patch, updatedAt: ts }).where(eq(jobs.id, found.id));
    return { job: { ...found, ...patch }, created: false };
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
    return { job: await findExistingJob(input.companyId, input.title, input.jobUrl, tx), created: false };
  }
  await logActivity({ jobId: row.id, type: 'ingested', message: `Ingested from ${source}` }, tx);
  return { job: row, created: true };
}
