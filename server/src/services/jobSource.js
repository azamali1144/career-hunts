import { hostOf } from './normalize.js';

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
  // The company's own website or the careers page we have on file (some use a separate portal).
  const own = [job.website, job.careersUrl].map((u) => hostOf(u || '')).filter(Boolean);
  if (own.some((h) => h === host || baseDomain(h) === baseDomain(host))) return { label: 'Company careers page', kind: 'company', host, ...how };
  return { label: baseDomain(host), kind: 'site', host, ...how };
}
