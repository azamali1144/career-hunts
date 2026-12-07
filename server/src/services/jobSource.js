import { hostOf, isAggregatorHost, isSocialJobsUrl } from './normalize.js';

/**
 * Where a job came from, for display: the site of its posting link (LinkedIn, Indeed, an ATS
 * board or the company's own careers page) and how it entered the app (career sync, an imported
 * list, added by hand). Computed from data every job already has, so old rows get it too.
 */
const BOARDS = [
  [/(^|\.)linkedin\.com$/, 'LinkedIn', 'board'],
  [/(^|\.)indeed\.com$/, 'Indeed', 'board'],
  [/(^|\.)rozee\.pk$/, 'Rozee.pk', 'board'],
  [/(^|\.)glassdoor\.[a-z.]+$/, 'Glassdoor', 'board'],
  [/(^|\.)mustakbil\.com$/, 'Mustakbil', 'board'],
  [/(^|\.)bayt\.com$/, 'Bayt', 'board'],
  [/(^|\.)wellfound\.com$|(^|\.)angel\.co$/, 'Wellfound', 'board'],
  [/(^|\.)facebook\.com$|(^|\.)fb\.com$/, 'Facebook', 'board'],
  [/(^|\.)myworkdayjobs\.com$/, 'Workday', 'ats'],
  [/(^|\.)workable\.com$/, 'Workable', 'ats'],
  [/(^|\.)lever\.co$/, 'Lever', 'ats'],
  [/(^|\.)greenhouse\.io$/, 'Greenhouse', 'ats'],
  [/(^|\.)pinpointhq\.com$/, 'Pinpoint', 'ats'],
  [/(^|\.)applytojob\.com$/, 'JazzHR', 'ats'],
  [/(^|\.)bamboohr\.com$/, 'BambooHR', 'ats'],
  [/(^|\.)zohorecruit\.[a-z.]+$/, 'Zoho Recruit', 'ats'],
  [/(^|\.)smartrecruiters\.com$/, 'SmartRecruiters', 'ats'],
  [/(^|\.)recruitee\.com$/, 'Recruitee', 'ats'],
  [/(^|\.)breezy\.hr$/, 'Breezy HR', 'ats'],
  [/(^|\.)ashbyhq\.com$/, 'Ashby', 'ats'],
  [/(^|\.)teamtailor\.com$/, 'Teamtailor', 'ats'],
  [/(^|\.)peoplesage\.com$/, 'PeopleSage', 'ats'],
  [/(^|\.)forms\.gle$|docs\.google\.com$/, 'Google Form', 'form'],
];

const baseDomain = (h) => (h || '').split('.').slice(-2).join('.');

/** How it was added, from the first "ingested" activity message. */
export function ingestMethod(message = '') {
  const m = String(message || '');
  if (/manual entry/i.test(m)) return { method: 'manual', methodLabel: 'Added by you' };
  const sync = m.match(/scraper \(([^)]*)\)/i);
  if (sync) return { method: 'sync', methodLabel: sync[1] === 'claude' ? 'Career sync (read by Claude)' : 'Career sync' };
  const file = m.match(/Ingested from (.+)$/i);
  if (file && file[1] !== 'report' && file[1] !== 'scraper') return { method: 'import', methodLabel: `Imported from ${file[1]}` };
  if (/report/i.test(m)) return { method: 'import', methodLabel: 'Imported job list' };
  return { method: null, methodLabel: null };
}

/** { label, kind: board|ats|company|site|none, host, method, methodLabel } */
export function jobSource(job) {
  const host = hostOf(job.jobUrl || '');
  const how = ingestMethod(job.ingestedVia);
  if (!host) return { label: how.method === 'manual' ? 'Added by you' : 'No posting link', kind: 'none', host: null, ...how };
  for (const [re, label, kind] of BOARDS) if (re.test(host)) return { label, kind, host, ...how };
  if (isAggregatorHost(host)) return { label: aggregatorName(host), kind: 'aggregator', host, ...how };
  // The company's own website, or the careers page on file when that isn't a job board
  // (some companies use a separate portal).
  const own = [job.website, isSocialJobsUrl(job.careersUrl || '') ? null : job.careersUrl].map((u) => hostOf(u || '')).filter(Boolean);
  if (own.some((h) => h === host || baseDomain(h) === baseDomain(host))) return { label: 'Company careers page', kind: 'company', host, ...how };
  return { label: baseDomain(host), kind: 'site', host, ...how };
}

const NAMES = { 'jobz.pk': 'Jobz.pk', 'paperpk.com': 'PaperPK', 'jooble.org': 'Jooble', 'jang.com.pk': 'Jang', 'dawn.com': 'Dawn', 'express.pk': 'Express' };
function aggregatorName(host) {
  const key = Object.keys(NAMES).find((k) => host === k || host.endsWith(`.${k}`));
  return key ? NAMES[key] : baseDomain(host);
}

// Search results and category pages on job boards: a list of ads, not one posting.
const LISTING_PATH = [
  [/(^|\.)linkedin\.com$/, /^\/jobs\/(search|collections)|^\/jobs\/?$|^\/company\/[^/]+\/jobs/],
  [/(^|\.)indeed\.com$/, /^\/(jobs|q-)/],
  [/(^|\.)rozee\.pk$/, /^\/job\/jsearch|^\/(top-jobs|jobs-in)/],
  [/(^|\.)glassdoor\.[a-z.]+$/, /^\/Job\//],
];

const DOWN = /^(down|dead|wrong)\b/i;

/**
 * Reasons you probably can't apply to a job from its link (never used to delete anything):
 *  - aggregator: the link is a newspaper-ad / aggregator page (e.g. Jobz.pk), not the company's posting
 *  - listing: the link is a search or category page on a job board, not one posting
 *  - site-down: the company's website is marked down, dead or wrong (sheet or jobs:check-links) and
 *    the link doesn't point somewhere else that works
 *  - no-link: there is no posting link at all
 * Returns { ok, issues: [{ code, label }] }.
 */
export function jobHealth(job) {
  const issues = [];
  const host = hostOf(job.jobUrl || '');
  if (!host) issues.push({ code: 'no-link', label: 'No posting link' });
  else if (isAggregatorHost(host)) issues.push({ code: 'aggregator', label: `Link is a ${aggregatorName(host)} ad listing, not the company's posting` });
  else {
    let path = '/';
    try { path = new URL(job.jobUrl).pathname; } catch { /* keep "/" */ }
    if (LISTING_PATH.some(([h, p]) => h.test(host) && p.test(path))) issues.push({ code: 'listing', label: 'Link is a search or category page, not one posting' });
  }
  // A dead company site only matters when the job's link has nowhere else to go: no link, an
  // aggregator ad, or a page on that same dead site. A posting on LinkedIn or an ATS still works.
  const siteHost = hostOf(job.website || '');
  const onOwnSite = host && siteHost && baseDomain(host) === baseDomain(siteHost);
  if (DOWN.test(job.websiteStatus || '') && (!host || isAggregatorHost(host) || onOwnSite)) {
    issues.push({ code: 'site-down', label: `Company website: ${job.websiteStatus}` });
  }
  return { ok: issues.length === 0, issues };
}

export const HEALTH_LABEL = { aggregator: 'Aggregator ad', listing: 'Listing page', 'site-down': 'Company site down', 'no-link': 'No posting link' };
