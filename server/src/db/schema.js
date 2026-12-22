import { sql } from 'drizzle-orm';
import {
  pgTable, integer, text, boolean, date, index, uniqueIndex, customType, jsonb, doublePrecision,
} from 'drizzle-orm/pg-core';

const bytea = customType({ dataType: () => 'bytea' });

// timestamptz columns, read back as ISO strings ("2026-12-05T04:20:00.000Z") like the API always returned.
const toIso = (v) => {
  if (v == null) return v;
  if (v instanceof Date) return v.toISOString();
  const d = new Date(String(v).replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
  return Number.isNaN(d.getTime()) ? v : d.toISOString();
};
const timestamptz = customType({
  dataType: () => 'timestamp with time zone',
  fromDriver: toIso,
  toDriver: (v) => (v instanceof Date ? v.toISOString() : v),
});
const ts = (name) => timestamptz(name);
const created = (name) => ts(name).notNull().default(sql`now()`);
const id = () => integer('id').primaryKey().generatedByDefaultAsIdentity();

export const companies = pgTable('companies', {
  id: id(),
  name: text('name').notNull(),
  // Lower-cased name without legal suffixes, used to spot the same company listed twice.
  nameKey: text('name_key'),
  website: text('website'),
  careersUrl: text('careers_url'),
  primaryEmail: text('primary_email'),
  emailVerified: boolean('email_verified').notNull().default(false),
  hrEmail: text('hr_email'),
  category: text('category'),
  address: text('address'),
  phone: text('phone'),
  // Where the company sits: country > city > area (e.g. Pakistan > Islamabad > Gulberg).
  country: text('country'),
  city: text('city'),
  area: text('area'),
  relevance: text('relevance'), // IT / Non-IT / Unclear (from the sheet)
  websiteStatus: text('website_status'),
  lastScrapedAt: ts('last_scraped_at'),
  // Last time a sync looked for a careers page on the website (companies imported without one).
  careersCheckedAt: ts('careers_checked_at'),
  // Last time the email harvester read the website (npm run emails:harvest).
  emailsCheckedAt: ts('emails_checked_at'),
  scrapeStatus: text('scrape_status', { enum: ['active', 'no_roles', 'error'] }),
  statusNote: text('status_note'),
  httpStatus: integer('http_status'),
  sslOk: boolean('ssl_ok'),
  atsType: text('ats_type'),
  source: text('source').notNull().default('sheet'), // sheet | report | manual
  createdAt: created('created_at'),
  updatedAt: created('updated_at'),
}, (t) => [
  uniqueIndex('companies_name_uq').on(t.name),
  index('companies_name_key_idx').on(t.nameKey),
  index('companies_location_idx').on(t.country, t.city, t.area),
]);

export const jobs = pgTable('jobs', {
  id: id(),
  companyId: integer('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  normalizedTitle: text('normalized_title').notNull(),
  // Dedupe keys: an order-insensitive title key and the canonical posting URL.
  titleKey: text('title_key').notNull(),
  canonicalUrl: text('canonical_url'),
  techStack: text('tech_stack'),
  matchedResume: text('matched_resume', { enum: ['AI', 'SDE', 'Both'] }),
  fitScore: text('fit_score', { enum: ['Strong', 'Good', 'Partial'] }),
  fitReasoning: text('fit_reasoning'),
  location: text('location'),
  workMode: text('work_mode', { enum: ['On-site', 'Hybrid', 'Remote'] }),
  jobUrl: text('job_url'),
  jobDescriptionRaw: text('job_description_raw'),
  /** ATS keywords Claude read from the description ([{ term, required }]), and a hash of the text they came from. */
  aiKeywords: jsonb('ai_keywords').$type(),
  aiKeywordsHash: text('ai_keywords_hash'),
  /** Who judged the fit: 'claude' (with the model id) or 'local'. */
  fitEngine: text('fit_engine'),
  isNew: boolean('is_new').notNull().default(true),
  isActive: boolean('is_active').notNull().default(true),
  lastSeenAt: ts('last_seen_at'),
  ingestedAt: created('ingested_at'),
  updatedAt: created('updated_at'),
}, (t) => [
  // One row per role per company, whatever the URL.
  uniqueIndex('jobs_company_title_uq').on(t.companyId, t.titleKey),
  index('jobs_company_idx').on(t.companyId),
  index('jobs_canonical_url_idx').on(t.canonicalUrl),
]);

/**
 * Every publicly listed email found for a company (never guessed): where it was seen and what kind it is.
 * kind: hr (hr@, careers@, jobs@, recruit…, or found on a careers/job page) | general (info@, contact@, sales@…).
 * source: site (company website page) | job (job description or posting page) | sheet (imported sheet).
 */
export const companyEmails = pgTable('company_emails', {
  id: id(),
  companyId: integer('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  jobId: integer('job_id').references(() => jobs.id, { onDelete: 'set null' }),
  email: text('email').notNull(),
  kind: text('kind', { enum: ['hr', 'general'] }).notNull(),
  source: text('source').notNull(),
  sourceUrl: text('source_url'),
  foundAt: created('found_at'),
}, (t) => [uniqueIndex('company_emails_uq').on(t.companyId, t.email), index('company_emails_company_idx').on(t.companyId)]);

/**
 * Companies you never want to see. A rule matches a company by its website domain (subdomains too)
 * or by its name: "Securiti" hides "Securiti AI" and "Securiti / Veeam Office". Their jobs leave the
 * feed, counts and syncs; nothing is deleted, so removing the rule brings them back.
 */
export const companyExclusions = pgTable('company_exclusions', {
  id: id(),
  label: text('label').notNull(),
  nameKey: text('name_key'),
  domain: text('domain'),
  createdAt: created('created_at'),
}, (t) => [uniqueIndex('company_exclusions_uq').on(sql`coalesce(${t.nameKey}, '')`, sql`coalesce(${t.domain}, '')`)]);

/** The application pipeline, from not yet applied to an outcome. */
export const PIPELINE_STATUSES = ['Pending', 'Applied', 'Interviewing', 'Technical Test', 'Offer', 'Rejected', 'Ghosted'];
/** Your own triage labels for a job you haven't applied to (yet). */
export const MY_STATUSES = ['Shortlisted', 'Hold', 'Skip', 'Unable to apply', 'Ignore', 'Irrelevant', 'Expired'];
export const APP_STATUSES = [...PIPELINE_STATUSES, ...MY_STATUSES];
/** Statuses that mean you have not applied: Pending plus your own labels. */
export const NOT_APPLIED_STATUSES = ['Pending', ...MY_STATUSES];
/** Set aside: hidden from the feed unless you filter for them. */
export const SET_ASIDE_STATUSES = ['Skip', 'Unable to apply', 'Ignore', 'Irrelevant', 'Expired'];
export const hasApplied = (status) => !NOT_APPLIED_STATUSES.includes(status || 'Pending');

export const applications = pgTable('applications', {
  id: id(),
  jobId: integer('job_id').notNull().references(() => jobs.id, { onDelete: 'cascade' }),
  status: text('status', { enum: APP_STATUSES }).notNull().default('Pending'),
  emailSent: boolean('email_sent').notNull().default(false),
  emailSentAt: ts('email_sent_at'),
  /** Outreach To list; several addresses are comma-separated. */
  recipientEmail: text('recipient_email'),
  recipientCc: text('recipient_cc'),
  recipientBcc: text('recipient_bcc'),
  baseResume: text('base_resume', { enum: ['AI', 'SDE'] }),
  tailoredResumeJson: text('tailored_resume_json'),
  atsBefore: integer('ats_before'),
  atsAfter: integer('ats_after'),
  /** Missing ATS keywords you accepted (added to the tailored resume) or rejected (kept out). */
  atsAccepted: jsonb('ats_accepted').$type().notNull().default([]),
  atsRejected: jsonb('ats_rejected').$type().notNull().default([]),
  coverLetterText: text('cover_letter_text'),
  /** Accepted keywords the current cover letter was written with (to flag a stale letter). */
  coverLetterKeywords: jsonb('cover_letter_keywords').$type(),
  emailSubject: text('email_subject'),
  emailBody: text('email_body'),
  appliedAt: ts('applied_at'),
  followUpDate: date('follow_up_date', { mode: 'string' }),
  notes: text('notes'),
  createdAt: created('created_at'),
  updatedAt: created('updated_at'),
}, (t) => [uniqueIndex('applications_job_uq').on(t.jobId)]);

export const DOCUMENT_KINDS = ['resume_pdf', 'resume_docx', 'cover_letter_pdf', 'own_resume', 'own_cover_letter'];

/**
 * Files of one application, stored in the database: the generated ones (tailored resume PDF/DOCX,
 * cover letter PDF) and your own uploads (own_*), which outreach emails carry instead.
 */
export const documents = pgTable('documents', {
  id: id(),
  applicationId: integer('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: DOCUMENT_KINDS }).notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  size: integer('size').notNull(),
  data: bytea('data').notNull(),
  createdAt: created('created_at'),
}, (t) => [uniqueIndex('documents_app_kind_uq').on(t.applicationId, t.kind)]);

/**
 * One row per resume tailoring: which JD keywords already matched, which were re-spelled,
 * added (accepted by you) or rejected, what is still missing, and the ATS score before and after.
 */
export const tailoringRuns = pgTable('tailoring_runs', {
  id: id(),
  applicationId: integer('application_id').notNull().references(() => applications.id, { onDelete: 'cascade' }),
  jobId: integer('job_id').notNull().references(() => jobs.id, { onDelete: 'cascade' }),
  baseResume: text('base_resume', { enum: ['AI', 'SDE'] }).notNull(),
  engine: text('engine').notNull(),
  scoreBefore: integer('score_before').notNull(),
  scoreAfter: integer('score_after').notNull(),
  totalKeywords: integer('total_keywords').notNull(),
  matched: jsonb('matched').$type().notNull().default([]),
  reworded: jsonb('reworded').$type().notNull().default([]),
  added: jsonb('added').$type().notNull().default([]),
  rejected: jsonb('rejected').$type().notNull().default([]),
  missing: jsonb('missing').$type().notNull().default([]),
  createdAt: created('created_at'),
}, (t) => [index('tailoring_runs_app_idx').on(t.applicationId)]);

/** One row per Claude call (or batch result): tokens and estimated cost in US dollars. */
export const aiUsage = pgTable('ai_usage', {
  id: id(),
  at: created('at'),
  task: text('task').notNull(), // keywords | fit | extract-postings | extract-description | tailor | cover-letter | email
  model: text('model').notNull(),
  jobId: integer('job_id').references(() => jobs.id, { onDelete: 'set null' }),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  cacheReadTokens: integer('cache_read_tokens').notNull().default(0),
  cacheWriteTokens: integer('cache_write_tokens').notNull().default(0),
  costUsd: doublePrecision('cost_usd'),
  batch: boolean('batch').notNull().default(false),
  ok: boolean('ok').notNull().default(true),
  error: text('error'),
}, (t) => [index('ai_usage_at_idx').on(t.at)]);

export const activity = pgTable('activity', {
  id: id(),
  jobId: integer('job_id').references(() => jobs.id, { onDelete: 'cascade' }),
  applicationId: integer('application_id').references(() => applications.id, { onDelete: 'cascade' }),
  type: text('type').notNull(), // ingested | resume_tailored | cover_letter | applied | email_sent | status_change | note
  message: text('message').notNull(),
  meta: text('meta'),
  at: created('at'),
}, (t) => [index('activity_job_idx').on(t.jobId)]);

/**
 * Roles that must never be ingested again: ones you deleted, and ones you applied to
 * (kept here too, so a re-posted ad or a duplicate company row can't bring them back).
 */
export const jobBlocklist = pgTable('job_blocklist', {
  id: id(),
  companyKey: text('company_key').notNull(),
  titleKey: text('title_key').notNull(),
  canonicalUrl: text('canonical_url'),
  title: text('title').notNull(),
  company: text('company').notNull(),
  reason: text('reason', { enum: ['deleted', 'applied'] }).notNull(),
  createdAt: created('created_at'),
}, (t) => [uniqueIndex('job_blocklist_key_uq').on(t.companyKey, t.titleKey), index('job_blocklist_url_idx').on(t.canonicalUrl)]);

export const scrapeLogs = pgTable('scrape_logs', {
  id: id(),
  runAt: created('run_at'),
  finishedAt: ts('finished_at'),
  trigger: text('trigger').notNull().default('cron'), // cron | manual | cli
  companiesChecked: integer('companies_checked').notNull().default(0),
  newJobsFound: integer('new_jobs_found').notNull().default(0),
  errorsCount: integer('errors_count').notNull().default(0),
  summaryJson: text('summary_json'),
});

/** Base resumes: the uploaded PDF itself plus the extracted lines. */
export const resumes = pgTable('resumes', {
  kind: text('kind', { enum: ['AI', 'SDE'] }).primaryKey(),
  fileName: text('file_name').notNull(),
  data: bytea('data').notNull(),
  rawText: text('raw_text').notNull(),
  parsedJson: text('parsed_json').notNull(),
  uploadedAt: created('uploaded_at'),
});

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});
