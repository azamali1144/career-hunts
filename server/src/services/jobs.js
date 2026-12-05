import { and, eq, isNull } from 'drizzle-orm';
import { db, nowIso } from '../db/client.js';
import { jobs } from '../db/schema.js';
import { normalizeTitle, normalizeUrl, detectWorkMode } from './normalize.js';
import { logActivity } from './activity.js';

/**
 * Find an existing job by the composite dedupe key (company_id + normalised title + job_url).
 * A posting whose URL changed but whose title matches an existing URL-less row is treated as the same job.
 */
export function findExistingJob(companyId, title, jobUrl) {
  const normalizedTitle = normalizeTitle(title);
  const url = normalizeUrl(jobUrl);
  const byKey = db.select().from(jobs)
    .where(and(eq(jobs.companyId, companyId), eq(jobs.normalizedTitle, normalizedTitle),
      url ? eq(jobs.jobUrl, url) : isNull(jobs.jobUrl)))
    .get();
  if (byKey) return byKey;
  // Same title at a shared careers URL (many companies list all jobs on one page).
  return db.select().from(jobs)
    .where(and(eq(jobs.companyId, companyId), eq(jobs.normalizedTitle, normalizedTitle)))
    .get() || null;
}

/** Insert a job if it is new, otherwise refresh last_seen_at. Returns { job, created }. */
export function upsertJob(input, { markNew = true, source = 'scraper' } = {}) {
  const existing = findExistingJob(input.companyId, input.title, input.jobUrl);
  const ts = nowIso();
  if (existing) {
    const patch = { lastSeenAt: ts, isActive: true };
    for (const [k, v] of Object.entries({
      techStack: input.techStack,
      location: input.location,
      jobDescriptionRaw: input.jobDescriptionRaw,
    })) {
      if (v && !existing[k]) patch[k] = v;
    }
    db.update(jobs).set({ ...patch, updatedAt: ts }).where(eq(jobs.id, existing.id)).run();
    return { job: { ...existing, ...patch }, created: false };
  }
  const row = db.insert(jobs).values({
    companyId: input.companyId,
    title: input.title.trim(),
    normalizedTitle: normalizeTitle(input.title),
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
  }).returning().get();
  logActivity({ jobId: row.id, type: 'ingested', message: `Ingested from ${source}` });
  return { job: row, created: true };
}
