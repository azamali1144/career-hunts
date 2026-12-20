import { EventEmitter } from 'node:events';
import pLimit from 'p-limit';
import { and, eq, inArray, isNotNull, notInArray, or, isNull, ne, sql } from 'drizzle-orm';
import { db, one, nowIso } from '../db/client.js';
import { companies, jobs, scrapeLogs, applications } from '../db/schema.js';
import { config } from '../config.js';
import { collectPostings } from './adapters/index.js';
import { findCareersPage } from './discover.js';
import { isSocialJobsUrl, isNonPostingUrl } from '../services/normalize.js';
import { jitter, closeBrowser } from './fetcher.js';
import { upsertJob } from '../services/jobs.js';
import { findDuplicate } from '../services/dedupe.js';
import { evaluateFit } from '../services/fit.js';
import { notExcludedSql } from '../services/exclusions.js';
import { extractSkills } from '../services/keywords.js';

export const scrapeEvents = new EventEmitter();
scrapeEvents.setMaxListeners(50);

export const scrapeState = {
  running: false,
  runId: null,
  trigger: null,
  startedAt: null,
  total: 0,
  done: 0,
  current: [],
  newJobs: 0,
  errors: 0,
  log: [],
};

function emit(event) {
  const entry = { at: nowIso(), ...event };
  if (event.type === 'company') {
    scrapeState.log.unshift(entry);
    scrapeState.log = scrapeState.log.slice(0, 400);
  }
  scrapeEvents.emit('event', { ...entry, state: publicState() });
}

export const publicState = () => ({ ...scrapeState, log: scrapeState.log.slice(0, 60) });

// A company without a careers page gets its website checked again after this many days.
const RECHECK_DAYS = 14;

/** Look for a careers page on the website of a company that has none yet. */
async function discoverCareers(company) {
  const found = await findCareersPage(company.website);
  const patch = { careersCheckedAt: nowIso(), updatedAt: nowIso() };
  if (found.url) {
    Object.assign(patch, { careersUrl: found.url, statusNote: `Careers page found on the website (${found.how})` });
  } else {
    Object.assign(patch, {
      lastScrapedAt: nowIso(),
      httpStatus: found.status ?? null,
      scrapeStatus: found.error ? 'error' : null,
      statusNote: found.error ? `Website unreachable: ${found.error}` : 'No careers page found on the website',
    });
  }
  await db.update(companies).set(patch).where(eq(companies.id, company.id));
  return found;
}

async function scrapeCompany(company) {
  if (company.careersUrl && isSocialJobsUrl(company.careersUrl)) {
    // LinkedIn and similar need a login and forbid scraping: leave the link for the user to open.
    await db.update(companies).set({ lastScrapedAt: nowIso(), scrapeStatus: null, statusNote: 'Jobs are posted on LinkedIn or social media; open the link to check', updatedAt: nowIso() }).where(eq(companies.id, company.id));
    return { companyId: company.id, name: company.name, ats: 'social', found: 0, newJobs: [], matched: 0, skipped: 0, error: null };
  }
  if (!company.careersUrl) {
    const found = await discoverCareers(company);
    if (!found.url) return { companyId: company.id, name: company.name, ats: null, found: 0, newJobs: [], matched: 0, skipped: 0, error: null, discovered: false };
    company = { ...company, careersUrl: found.url };
  }
  const result = await collectPostings(company.careersUrl);
  const summary = { companyId: company.id, name: company.name, ats: result.ats, status: result.status, found: result.postings.length, newJobs: [], matched: 0, skipped: 0, updated: 0, duplicates: 0, blocked: 0, notMatching: 0, error: result.error || null };
  const seenIds = [];

  for (const p of result.postings) {
    if (!p.title) continue;
    // Links to LinkedIn Learning, course or services pages are not jobs at this company.
    if (isNonPostingUrl(p.url)) {
      summary.skipped += 1;
      continue;
    }
    // Already have it (here or under another row for the same company), or deleted/applied before.
    const dup = await findDuplicate(company, p.title, p.url);
    if (dup.blocked) {
      summary.skipped += 1;
      summary.blocked += 1;
      continue;
    }
    if (dup.job) {
      summary.duplicates += 1;
      if (dup.job.companyId === company.id) {
        const r = await upsertJob({ companyId: company.id, title: p.title, jobUrl: p.url, location: p.location, jobDescriptionRaw: p.description }, { markNew: false, existing: dup.job, pendingOnly: true });
        if (r.updated) summary.updated += 1;
        seenIds.push(dup.job.id);
      }
      summary.matched += 1;
      continue;
    }
    const techStack = p.techStack || extractSkills(`${p.title}\n${p.description || ''}`).slice(0, 12).join(', ') || null;
    const fit = await evaluateFit({ companyName: company.name, title: p.title, location: p.location, techStack, jobDescriptionRaw: p.description });
    if (!fit.matchedResume) {
      summary.skipped += 1;
      summary.notMatching += 1;
      continue;
    }
    const { job, created } = await upsertJob({
      company,
      companyId: company.id,
      title: p.title,
      jobUrl: p.url,
      location: p.location,
      techStack,
      jobDescriptionRaw: p.description,
      matchedResume: fit.matchedResume,
      fitScore: fit.fitScore,
      fitReasoning: fit.fitReasoning,
      fitEngine: fit.fitEngine,
      aiKeywords: fit.aiKeywords,
      aiKeywordsHash: fit.aiKeywordsHash,
    }, { markNew: true, source: `scraper (${result.ats})`, existing: null });
    if (!job) continue;
    seenIds.push(job.id);
    summary.matched += 1;
    if (created) summary.newJobs.push({ id: job.id, title: job.title, fit: fit.fitScore, resume: fit.matchedResume });
  }

  // Structured ATS feeds are authoritative: roles that vanished are closed.
  if (result.reliable && !result.error) {
    // Only Pending roles are touched; anything you have acted on keeps its details.
    const acted = db.select({ id: applications.jobId }).from(applications).where(ne(applications.status, 'Pending'));
    await db.update(jobs).set({ isActive: false, updatedAt: nowIso() })
      .where(and(eq(jobs.companyId, company.id), notInArray(jobs.id, acted), seenIds.length ? notInArray(jobs.id, seenIds) : undefined));
  }

  const scrapeStatus = result.error ? 'error' : summary.matched ? 'active' : 'no_roles';
  const note = result.error
    ? `Fetch failed: ${result.error}`
    : summary.matched
      ? `${summary.matched} matching role(s) of ${summary.found} listed`
      : summary.found ? `${summary.found} role(s) listed, none matching` : 'No roles found on careers page';
  await db.update(companies).set({
    lastScrapedAt: nowIso(),
    scrapeStatus,
    statusNote: note,
    httpStatus: result.status || null,
    sslOk: result.sslOk,
    atsType: result.ats,
    updatedAt: nowIso(),
  }).where(eq(companies.id, company.id));
  return summary;
}

/** Optional country/city/area limit for a sync (case-insensitive). */
function locationWhere(location = {}) {
  const parts = ['country', 'city', 'area']
    .filter((k) => location?.[k])
    .map((k) => sql`lower(${companies[k]}) = lower(${String(location[k])})`);
  return parts.length ? and(...parts) : undefined;
}

/** Run one sync over all companies that have a careers URL (or the given ids, or one location). */
export async function runScrape({ trigger = 'manual', companyIds = null, location = null } = {}) {
  if (scrapeState.running) return { alreadyRunning: true, state: publicState() };

  // Companies with a careers page, plus (every RECHECK_DAYS) those with only a website, so freshly
  // imported lists get their careers pages found.
  const due = sql`(${companies.careersCheckedAt} IS NULL OR ${companies.careersCheckedAt} < now() - make_interval(days => ${RECHECK_DAYS}))`;
  const where = companyIds?.length
    ? inArray(companies.id, companyIds)
    : and(
      or(isNotNull(companies.careersUrl), and(isNotNull(companies.website), due)),
      or(isNull(companies.relevance), ne(companies.relevance, 'Non-IT')),
      // Companies on your exclusion list are not synced.
      sql.raw(notExcludedSql('"companies"')),
      locationWhere(location),
    );
  // Claim the run before the first await so two clicks can't start two syncs.
  scrapeState.running = true;
  let targets;
  let log;
  try {
    targets = (await db.select().from(companies).where(where))
      .filter((c) => (c.careersUrl || c.website) && (companyIds?.length || !isSocialJobsUrl(c.careersUrl)));
    log = await one(db.insert(scrapeLogs).values({ trigger }).returning());
  } catch (err) {
    scrapeState.running = false;
    throw err;
  }
  Object.assign(scrapeState, { running: true, runId: log.id, trigger, startedAt: nowIso(), total: targets.length, done: 0, current: [], newJobs: 0, errors: 0, log: [] });
  emit({ type: 'start', total: targets.length });

  const limit = pLimit(config.scrape.concurrency);
  const results = [];
  const work = targets.map((c) => limit(async () => {
    await jitter();
    scrapeState.current.push(c.name);
    emit({ type: 'progress', company: c.name });
    let s;
    try {
      s = await scrapeCompany(c);
    } catch (err) {
      s = { companyId: c.id, name: c.name, found: 0, newJobs: [], error: err.message };
      await db.update(companies).set({ lastScrapedAt: nowIso(), scrapeStatus: 'error', statusNote: `Scraper error: ${err.message}` }).where(eq(companies.id, c.id)).catch(() => {});
    }
    results.push(s);
    scrapeState.current = scrapeState.current.filter((n) => n !== c.name);
    scrapeState.done += 1;
    scrapeState.newJobs += s.newJobs.length;
    if (s.error) scrapeState.errors += 1;
    emit({ type: 'company', company: c.name, found: s.found, newJobs: s.newJobs, error: s.error, ats: s.ats });
  }));

  await Promise.all(work);
  await closeBrowser().catch(() => {});

  const summary = {
    newJobs: results.flatMap((r) => r.newJobs.map((j) => ({ ...j, company: r.name }))),
    errors: results.filter((r) => r.error).map((r) => ({ company: r.name, error: r.error })),
    perCompany: results.map(({ name, ats, found, matched, error }) => ({ name, ats, found, matched, error })),
  };
  const sum = (k) => results.reduce((n, r) => n + (r[k] || 0), 0);
  const counts = { updated: sum('updated'), duplicates: sum('duplicates'), blocked: sum('blocked'), notMatching: sum('notMatching'), listed: sum('found') };
  await db.update(scrapeLogs).set({
    finishedAt: nowIso(),
    companiesChecked: results.length,
    newJobsFound: summary.newJobs.length,
    errorsCount: summary.errors.length,
    summaryJson: JSON.stringify(summary),
  }).where(eq(scrapeLogs.id, log.id));

  scrapeState.running = false;
  scrapeState.current = [];
  emit({ type: 'done', newJobs: summary.newJobs.length, errors: summary.errors.length, checked: results.length });
  return { runId: log.id, checked: results.length, newJobs: summary.newJobs.length, errors: summary.errors.length, ...counts, errorList: summary.errors };
}
