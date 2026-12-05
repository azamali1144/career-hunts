import { sqlite } from '../db/client.js';

/**
 * Read model for the job feed: jobs + company + application, flattened.
 * Filtering/sorting is done in SQL; the data set is small (hundreds of rows).
 */
const BASE = `
SELECT j.id, j.company_id AS companyId, c.name AS company, c.careers_url AS careersUrl, c.website,
       j.title, j.tech_stack AS techStack, j.matched_resume AS matchedResume, j.fit_score AS fitScore,
       j.fit_reasoning AS fitReasoning, j.location, j.work_mode AS workMode, j.job_url AS jobUrl,
       j.is_new AS isNew, j.is_active AS isActive, j.ingested_at AS ingestedAt, j.updated_at AS updatedAt,
       c.hr_email AS hrEmail, c.primary_email AS primaryEmail, c.email_verified AS emailVerified,
       a.id AS applicationId, COALESCE(a.status, 'Pending') AS status, COALESCE(a.email_sent, 0) AS emailSent,
       a.email_sent_at AS emailSentAt, a.applied_at AS appliedAt, a.follow_up_date AS followUpDate,
       a.ats_before AS atsBefore, a.ats_after AS atsAfter, a.base_resume AS baseResume,
       a.tailored_resume_path IS NOT NULL AS hasResume, a.cover_letter_path IS NOT NULL AS hasCoverLetter,
       a.notes AS notes, a.updated_at AS applicationUpdatedAt
FROM jobs j
JOIN companies c ON c.id = j.company_id
LEFT JOIN applications a ON a.job_id = j.id`;

const SORTS = {
  newest: `j.is_new DESC, j.ingested_at DESC, CASE j.fit_score WHEN 'Strong' THEN 0 WHEN 'Good' THEN 1 ELSE 2 END, c.name COLLATE NOCASE`,
  fit: `CASE j.fit_score WHEN 'Strong' THEN 0 WHEN 'Good' THEN 1 ELSE 2 END, CASE j.matched_resume WHEN 'Both' THEN 0 WHEN 'AI' THEN 1 ELSE 2 END, c.name COLLATE NOCASE`,
  company: `c.name COLLATE NOCASE, j.title COLLATE NOCASE`,
  status: `CASE COALESCE(a.status,'Pending') WHEN 'Offer' THEN 0 WHEN 'Technical Test' THEN 1 WHEN 'Interviewing' THEN 2 WHEN 'Applied' THEN 3 WHEN 'Pending' THEN 4 WHEN 'Ghosted' THEN 5 ELSE 6 END, c.name COLLATE NOCASE`,
  followup: `a.follow_up_date IS NULL, a.follow_up_date, c.name COLLATE NOCASE`,
};

const list = (v) => (v == null || v === '' ? [] : String(v).split(',').map((x) => x.trim()).filter(Boolean));
const bool = (r) => ({ ...r, isNew: !!r.isNew, isActive: !!r.isActive, emailSent: !!r.emailSent, emailVerified: !!r.emailVerified, hasResume: !!r.hasResume, hasCoverLetter: !!r.hasCoverLetter });

export function queryJobs(q = {}) {
  const where = [];
  const params = {};
  if (q.includeInactive !== 'true') where.push('j.is_active = 1');
  const resume = list(q.resume).filter((x) => ['AI', 'SDE', 'Both'].includes(x));
  if (resume.length) where.push(`j.matched_resume IN (${resume.map((r) => `'${r}'`).join(',')})`);
  const fit = list(q.fit).filter((x) => ['Strong', 'Good', 'Partial'].includes(x));
  if (fit.length) where.push(`j.fit_score IN (${fit.map((r) => `'${r}'`).join(',')})`);
  const status = list(q.status);
  if (status.length) {
    status.forEach((s, i) => { params[`st${i}`] = s; });
    where.push(`COALESCE(a.status,'Pending') IN (${status.map((_, i) => `@st${i}`).join(',')})`);
  }
  if (q.email === 'sent') where.push('COALESCE(a.email_sent,0) = 1');
  if (q.email === 'not_sent') where.push('COALESCE(a.email_sent,0) = 0');
  const mode = list(q.workMode).filter((x) => ['On-site', 'Hybrid', 'Remote'].includes(x));
  if (mode.length) where.push(`j.work_mode IN (${mode.map((r) => `'${r}'`).join(',')})`);
  if (q.new === 'true') where.push('j.is_new = 1');
  if (q.newToday === 'true') where.push(`j.ingested_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')`);
  if (q.interviews === 'true') where.push(`a.status IN ('Interviewing','Technical Test')`);
  if (q.applied === 'true') where.push(`COALESCE(a.status,'Pending') NOT IN ('Pending')`);
  if (q.overdue === 'true') where.push(`a.follow_up_date IS NOT NULL AND a.follow_up_date < date('now','localtime') AND a.status NOT IN ('Offer','Rejected')`);
  if (q.companyId) { params.companyId = Number(q.companyId); where.push('j.company_id = @companyId'); }
  if (q.ids) {
    const ids = list(q.ids).map(Number).filter(Number.isFinite);
    if (ids.length) where.push(`j.id IN (${ids.join(',')})`);
  }
  if (q.q) {
    params.q = `%${String(q.q).toLowerCase()}%`;
    where.push('(lower(j.title) LIKE @q OR lower(c.name) LIKE @q OR lower(COALESCE(j.tech_stack,\'\')) LIKE @q OR lower(COALESCE(j.location,\'\')) LIKE @q)');
  }
  const sql = `${BASE} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${SORTS[q.sort] || SORTS.newest}`;
  return sqlite.prepare(sql).all(params).map(bool);
}

export function getJobRow(id) {
  const r = sqlite.prepare(`${BASE} WHERE j.id = ?`).get(id);
  return r ? bool(r) : null;
}

export function kpis() {
  return sqlite.prepare(`
    SELECT
      COUNT(*) AS total,
      COALESCE(SUM(j.ingested_at >= strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')), 0) AS newToday,
      COALESCE(SUM(j.is_new), 0) AS unseen,
      COALESCE(SUM(COALESCE(a.status,'Pending') = 'Pending'), 0) AS pending,
      COALESCE(SUM(COALESCE(a.status,'Pending') <> 'Pending'), 0) AS applied,
      COALESCE(SUM(COALESCE(a.email_sent,0)), 0) AS emailsSent,
      COALESCE(SUM(a.status IN ('Interviewing','Technical Test')), 0) AS interviews,
      COALESCE(SUM(a.status = 'Offer'), 0) AS offers,
      COALESCE(SUM(a.follow_up_date IS NOT NULL AND a.follow_up_date < date('now','localtime') AND a.status NOT IN ('Offer','Rejected')), 0) AS overdue
    FROM jobs j LEFT JOIN applications a ON a.job_id = j.id
    WHERE j.is_active = 1`).get();
}

export function queryCompanies(q = {}) {
  const where = [];
  const params = {};
  if (q.status === 'unchecked') where.push('c.scrape_status IS NULL');
  else if (q.status) { params.status = q.status; where.push('c.scrape_status = @status'); }
  if (q.careers === 'yes') where.push('c.careers_url IS NOT NULL');
  if (q.careers === 'no') where.push('c.careers_url IS NULL');
  if (q.it === 'true') where.push(`COALESCE(c.relevance,'IT') <> 'Non-IT'`);
  if (q.q) {
    params.q = `%${String(q.q).toLowerCase()}%`;
    where.push(`(lower(c.name) LIKE @q OR lower(COALESCE(c.website,'')) LIKE @q OR lower(COALESCE(c.category,'')) LIKE @q OR lower(COALESCE(c.status_note,'')) LIKE @q)`);
  }
  return sqlite.prepare(`
    SELECT c.*, COUNT(j.id) AS jobCount, SUM(j.is_new) AS newCount
    FROM companies c LEFT JOIN jobs j ON j.company_id = c.id AND j.is_active = 1
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    GROUP BY c.id
    ORDER BY CASE c.scrape_status WHEN 'active' THEN 0 WHEN 'error' THEN 1 WHEN 'no_roles' THEN 2 ELSE 3 END, c.name COLLATE NOCASE`).all(params)
    .map((r) => ({
      id: r.id, name: r.name, website: r.website, careersUrl: r.careers_url, primaryEmail: r.primary_email,
      emailVerified: !!r.email_verified, hrEmail: r.hr_email, category: r.category, address: r.address, phone: r.phone,
      relevance: r.relevance, websiteStatus: r.website_status, lastScrapedAt: r.last_scraped_at, scrapeStatus: r.scrape_status,
      statusNote: r.status_note, httpStatus: r.http_status, sslOk: r.ssl_ok == null ? null : !!r.ssl_ok, atsType: r.ats_type,
      source: r.source, jobCount: r.jobCount, newCount: r.newCount || 0,
    }));
}
