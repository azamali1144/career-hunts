import { q, q1 } from '../db/client.js';
import { locationConditions } from './locations.js';
import { cachedMatch } from './match.js';
import { jobSource, jobHealth } from './jobSource.js';
import { NOT_APPLIED_STATUSES, SET_ASIDE_STATUSES } from '../db/schema.js';
import { excludedSql, notExcludedSql } from './exclusions.js';

/**
 * Read model for the job feed: jobs + company + application, flattened.
 * Filtering/sorting is done in SQL; the data set is small (hundreds of rows).
 */
const BASE = `
SELECT j.id, j.company_id AS "companyId", c.name AS company, c.careers_url AS "careersUrl", c.website,
       c.country, c.city, c.area,
       j.title, j.tech_stack AS "techStack", j.matched_resume AS "matchedResume", j.fit_score AS "fitScore",
       j.fit_reasoning AS "fitReasoning", j.location, j.work_mode AS "workMode", j.job_url AS "jobUrl",
       j.is_new AS "isNew", j.is_active AS "isActive", j.ingested_at AS "ingestedAt", j.updated_at AS "updatedAt",
       c.hr_email AS "hrEmail", c.primary_email AS "primaryEmail", c.email_verified AS "emailVerified",
       a.id AS "applicationId", COALESCE(a.status, 'Pending') AS status, COALESCE(a.email_sent, false) AS "emailSent",
       a.email_sent_at AS "emailSentAt", a.applied_at AS "appliedAt", a.follow_up_date AS "followUpDate",
       a.ats_before AS "atsBefore", a.ats_after AS "atsAfter", a.base_resume AS "baseResume",
       EXISTS (SELECT 1 FROM documents d WHERE d.application_id = a.id AND d.kind = 'resume_pdf') AS "hasResume",
       EXISTS (SELECT 1 FROM documents d WHERE d.application_id = a.id AND d.kind = 'cover_letter_pdf') AS "hasCoverLetter",
       (SELECT d.file_name FROM documents d WHERE d.application_id = a.id AND d.kind = 'own_resume') AS "ownResume",
       (SELECT d.file_name FROM documents d WHERE d.application_id = a.id AND d.kind = 'own_cover_letter') AS "ownCoverLetter",
       a.notes AS notes, a.updated_at AS "applicationUpdatedAt", a.recipient_email AS "recipientEmail",
       c.phone AS "companyPhone", c.category AS "companyCategory",
       c.address AS "companyAddress", j.job_description_raw AS "jobDescriptionRaw",
       j.ai_keywords AS "aiKeywords", j.ai_keywords_hash AS "aiKeywordsHash", j.fit_engine AS "fitEngine",
       c.website_status AS "websiteStatus", c.scrape_status AS "companyScrapeStatus", c.status_note AS "companyNote",
       (SELECT ac.message FROM activity ac WHERE ac.job_id = j.id AND ac.type = 'ingested' ORDER BY ac.id LIMIT 1) AS "ingestedVia"
FROM jobs j
JOIN companies c ON c.id = j.company_id
LEFT JOIN applications a ON a.job_id = j.id`;

const sqlList = (xs) => xs.map((x) => `'${x}'`).join(',');
const STATUS = `COALESCE(a.status,'Pending')`;
/** Not applied yet: Pending or one of your own labels (Shortlisted, Hold, Ignore, ...). */
const NOT_APPLIED = `${STATUS} IN (${sqlList(NOT_APPLIED_STATUSES)})`;
/** Ignore / Irrelevant / Expired: kept out of the feed and its counts unless you ask for them. */
const SET_ASIDE = `${STATUS} IN (${sqlList(SET_ASIDE_STATUSES)})`;
const STATUS_ORDER = ['Offer', 'Technical Test', 'Interviewing', 'Applied', 'Shortlisted', 'Pending', 'Hold', 'Ghosted', 'Rejected', 'Unable to apply', 'Skip', 'Expired', 'Irrelevant', 'Ignore'];

const FIT_ORDER = `CASE j.fit_score WHEN 'Strong' THEN 0 WHEN 'Good' THEN 1 ELSE 2 END`;
const SORTS = {
  // No is_new here: opening a job must not move it, now or after a reload.
  newest: `j.ingested_at DESC, ${FIT_ORDER}, lower(c.name)`,
  fit: `${FIT_ORDER}, CASE j.matched_resume WHEN 'Both' THEN 0 WHEN 'AI' THEN 1 ELSE 2 END, lower(c.name)`,
  company: 'lower(c.name), lower(j.title)',
  location: `c.country NULLS LAST, c.city NULLS LAST, c.area NULLS LAST, ${FIT_ORDER}, lower(c.name)`,
  status: `CASE ${STATUS} ${STATUS_ORDER.map((x, i) => `WHEN '${x}' THEN ${i}`).join(' ')} ELSE ${STATUS_ORDER.length} END, lower(c.name)`,
  followup: 'a.follow_up_date IS NULL, a.follow_up_date, lower(c.name)',
};

const OVERDUE = `a.follow_up_date IS NOT NULL AND a.follow_up_date < CURRENT_DATE AND a.status NOT IN ('Offer','Rejected',${sqlList(SET_ASIDE_STATUSES)})`;
const list = (v) => (v == null || v === '' ? [] : String(v).split(',').map((x) => x.trim()).filter(Boolean));

export async function queryJobs(query = {}) {
  const where = [];
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  if (query.includeInactive !== 'true') where.push('j.is_active');
  // Companies on your exclusion list never show up, nor do their jobs.
  where.push(notExcludedSql('c'));
  where.push(...locationConditions(query, p));
  const resume = list(query.resume).filter((x) => ['AI', 'SDE', 'Both'].includes(x));
  if (resume.length) where.push(`j.matched_resume = ANY(${p(resume)})`);
  const fit = list(query.fit).filter((x) => ['Strong', 'Good', 'Partial'].includes(x));
  if (fit.length) where.push(`j.fit_score = ANY(${p(fit)})`);
  const status = list(query.status);
  if (status.length) where.push(`${STATUS} = ANY(${p(status)})`);
  // Jobs you set aside (Skip, Unable to apply, Ignore, Irrelevant, Expired) leave the feed unless you filter for them.
  else if (query.setAside !== 'show' && query.ids == null && !query.companyId) where.push(`NOT (${SET_ASIDE})`);
  if (query.email === 'sent') where.push('COALESCE(a.email_sent,false)');
  if (query.email === 'not_sent') where.push('NOT COALESCE(a.email_sent,false)');
  const HAS_EMAIL = `COALESCE(c.hr_email, c.primary_email, a.recipient_email, '') <> ''`;
  if (query.email === 'has') where.push(HAS_EMAIL);
  if (query.email === 'none') where.push(`NOT (${HAS_EMAIL})`);
  const mode = list(query.workMode).filter((x) => ['On-site', 'Hybrid', 'Remote'].includes(x));
  if (mode.length) where.push(`j.work_mode = ANY(${p(mode)})`);
  if (query.new === 'true') where.push('j.is_new');
  if (query.newToday === 'true') where.push(`j.ingested_at >= now() - interval '1 day'`);
  if (query.interviews === 'true') where.push(`a.status IN ('Interviewing','Technical Test')`);
  if (query.applied === 'true') where.push(`NOT (${NOT_APPLIED})`);
  if (query.overdue === 'true') where.push(OVERDUE);
  if (query.companyId) where.push(`j.company_id = ${p(Number(query.companyId))}`);
  if (query.ids) {
    const ids = list(query.ids).map(Number).filter(Number.isFinite);
    if (ids.length) where.push(`j.id = ANY(${p(ids)})`);
  }
  if (query.q) {
    const like = p(`%${String(query.q).toLowerCase()}%`);
    where.push(`(lower(j.title) LIKE ${like} OR lower(c.name) LIKE ${like} OR lower(COALESCE(j.tech_stack,'')) LIKE ${like} OR lower(COALESCE(j.location,'')) LIKE ${like})`);
  }
  const rows = await q(`${BASE} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${SORTS[query.sort] || SORTS.newest}, j.id DESC`, params);
  let out = rows.map(withMatch);
  // health=issues: only jobs you probably can't apply to from their link (see jobHealth).
  if (query.health === 'issues') out = out.filter((r) => !r.health.ok);
  if (query.health === 'ok') out = out.filter((r) => r.health.ok);
  // match: best first; match_asc: lowest first. Jobs without a recognisable stack go last either way.
  // Ties keep the SQL order (newest first).
  if (query.sort === 'match' || query.sort === 'match_asc') {
    const dir = query.sort === 'match' ? -1 : 1;
    return out.map((r, i) => ({ r, i })).sort((a, b) => {
      const x = a.r.matchPercent;
      const y = b.r.matchPercent;
      if ((x == null) !== (y == null)) return x == null ? 1 : -1;
      return (x == null ? 0 : dir * (x - y)) || a.i - b.i;
    }).map((x) => x.r);
  }
  return out;
}

/** Adds the match percentage and drops the (long) description from list rows. */
function withMatch(row) {
  const { jobDescriptionRaw, aiKeywords, aiKeywordsHash, ingestedVia, companyScrapeStatus, ...rest } = row;
  const m = cachedMatch(row);
  // Any address we could write to: the company's HR or general email, or one typed in the Apply studio.
  const contactEmail = row.hrEmail || row.primaryEmail || row.recipientEmail?.split(',')[0].trim() || null;
  const contactSource = row.hrEmail ? 'hr' : row.primaryEmail ? 'company' : row.recipientEmail ? 'manual' : null;
  return { ...rest, contactEmail, contactSource, hasDescription: (jobDescriptionRaw || '').length >= 200, source: jobSource(row), health: jobHealth({ ...row, scrapeStatus: companyScrapeStatus }), matchPercent: m.percent, matchResume: m.resume, matchedSkills: m.matched, missingSkills: m.missing, keywordSource: m.keywordSource, matchBasis: m.basis };
}

export async function getJobRow(id) {
  const row = await q1(`${BASE} WHERE j.id = $1`, [id]);
  return row ? withMatch(row) : row;
}

export function kpis(query = {}) {
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  const where = ['j.is_active', notExcludedSql('c'), ...locationConditions(query, p)];
  return q1(`
    SELECT
      COUNT(*) FILTER (WHERE NOT (${SET_ASIDE}))::int AS total,
      COUNT(*) FILTER (WHERE j.ingested_at >= now() - interval '1 day' AND NOT (${SET_ASIDE}))::int AS "newToday",
      COUNT(*) FILTER (WHERE j.is_new AND NOT (${SET_ASIDE}))::int AS unseen,
      COUNT(*) FILTER (WHERE ${STATUS} = 'Pending')::int AS pending,
      COUNT(*) FILTER (WHERE NOT (${NOT_APPLIED}))::int AS applied,
      COUNT(*) FILTER (WHERE ${STATUS} IN ('Shortlisted','Hold'))::int AS "myLabels",
      COUNT(*) FILTER (WHERE ${SET_ASIDE})::int AS "setAside",
      COUNT(*) FILTER (WHERE COALESCE(a.email_sent,false))::int AS "emailsSent",
      COUNT(*) FILTER (WHERE a.status IN ('Interviewing','Technical Test'))::int AS interviews,
      COUNT(*) FILTER (WHERE a.status = 'Offer')::int AS offers,
      COUNT(*) FILTER (WHERE ${OVERDUE})::int AS overdue
    FROM jobs j JOIN companies c ON c.id = j.company_id LEFT JOIN applications a ON a.job_id = j.id
    WHERE ${where.join(' AND ')}`, params);
}

export async function queryCompanies(query = {}) {
  const where = [];
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  where.push(...locationConditions(query, p));
  // excluded=only lists the companies your exclusion list hides; otherwise they are left out.
  where.push(query.excluded === 'only' ? excludedSql('c') : notExcludedSql('c'));
  if (query.status === 'unchecked') where.push('c.scrape_status IS NULL');
  else if (query.status) where.push(`c.scrape_status = ${p(query.status)}`);
  if (query.careers === 'yes') where.push('c.careers_url IS NOT NULL');
  if (query.careers === 'no') where.push('c.careers_url IS NULL');
  if (query.it === 'true') where.push(`COALESCE(c.relevance,'IT') <> 'Non-IT'`);
  if (query.q) {
    const like = p(`%${String(query.q).toLowerCase()}%`);
    where.push(`(lower(c.name) LIKE ${like} OR lower(COALESCE(c.website,'')) LIKE ${like} OR lower(COALESCE(c.category,'')) LIKE ${like} OR lower(COALESCE(c.status_note,'')) LIKE ${like} OR lower(COALESCE(c.address,'')) LIKE ${like})`);
  }
  return q(`
    SELECT c.id, c.name, c.website, c.careers_url AS "careersUrl", c.primary_email AS "primaryEmail",
      c.email_verified AS "emailVerified", c.hr_email AS "hrEmail", c.category, c.address, c.phone,
      c.relevance, c.website_status AS "websiteStatus", c.last_scraped_at AS "lastScrapedAt",
      c.scrape_status AS "scrapeStatus", c.status_note AS "statusNote", c.http_status AS "httpStatus",
      c.ssl_ok AS "sslOk", c.ats_type AS "atsType", c.source, c.country, c.city, c.area, c.careers_checked_at AS "careersCheckedAt",
      COUNT(j.id)::int AS "jobCount", COUNT(j.id) FILTER (WHERE j.is_new)::int AS "newCount"
    FROM companies c LEFT JOIN jobs j ON j.company_id = c.id AND j.is_active
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    GROUP BY c.id
    ORDER BY ${query.sort === 'location' ? 'c.country NULLS LAST, c.city NULLS LAST, c.area NULLS LAST, ' : ''}CASE c.scrape_status WHEN 'active' THEN 0 WHEN 'error' THEN 1 WHEN 'no_roles' THEN 2 ELSE 3 END, lower(c.name)`, params);
}

/** How many active jobs (in the current location) have each kind of link/site problem. */
export async function healthSummary(query = {}) {
  const rows = await queryJobs({ ...query, health: 'issues', sort: 'newest' });
  const byIssue = {};
  for (const r of rows) for (const i of r.health.issues) byIssue[i.code] = (byIssue[i.code] || 0) + 1;
  return { total: rows.length, byIssue };
}
