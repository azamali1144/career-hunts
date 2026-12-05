import { sql } from 'drizzle-orm';
import { sqliteTable, integer, text, index, uniqueIndex } from 'drizzle-orm/sqlite-core';

const now = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;

export const companies = sqliteTable('companies', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  website: text('website'),
  careersUrl: text('careers_url'),
  primaryEmail: text('primary_email'),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  hrEmail: text('hr_email'),
  category: text('category'),
  address: text('address'),
  phone: text('phone'),
  relevance: text('relevance'), // IT / Non-IT / Unclear (from the sheet)
  websiteStatus: text('website_status'),
  lastScrapedAt: text('last_scraped_at'),
  scrapeStatus: text('scrape_status', { enum: ['active', 'no_roles', 'error'] }),
  statusNote: text('status_note'),
  httpStatus: integer('http_status'),
  sslOk: integer('ssl_ok', { mode: 'boolean' }),
  atsType: text('ats_type'),
  source: text('source').notNull().default('sheet'), // sheet | report | manual
  createdAt: text('created_at').notNull().default(now),
  updatedAt: text('updated_at').notNull().default(now),
}, (t) => [uniqueIndex('companies_name_uq').on(t.name)]);

export const jobs = sqliteTable('jobs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  companyId: integer('company_id').notNull().references(() => companies.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  normalizedTitle: text('normalized_title').notNull(),
  techStack: text('tech_stack'),
  matchedResume: text('matched_resume', { enum: ['AI', 'SDE', 'Both'] }),
  fitScore: text('fit_score', { enum: ['Strong', 'Good', 'Partial'] }),
  fitReasoning: text('fit_reasoning'),
  location: text('location'),
  workMode: text('work_mode', { enum: ['On-site', 'Hybrid', 'Remote'] }),
  jobUrl: text('job_url'),
  jobDescriptionRaw: text('job_description_raw'),
  isNew: integer('is_new', { mode: 'boolean' }).notNull().default(true),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  lastSeenAt: text('last_seen_at'),
  ingestedAt: text('ingested_at').notNull().default(now),
  updatedAt: text('updated_at').notNull().default(now),
}, (t) => [
  uniqueIndex('jobs_dedupe_uq').on(t.companyId, t.normalizedTitle, t.jobUrl),
  index('jobs_company_idx').on(t.companyId),
]);

export const APP_STATUSES = ['Pending', 'Applied', 'Interviewing', 'Technical Test', 'Offer', 'Rejected', 'Ghosted'];

export const applications = sqliteTable('applications', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  jobId: integer('job_id').notNull().references(() => jobs.id, { onDelete: 'cascade' }),
  status: text('status', { enum: APP_STATUSES }).notNull().default('Pending'),
  emailSent: integer('email_sent', { mode: 'boolean' }).notNull().default(false),
  emailSentAt: text('email_sent_at'),
  recipientEmail: text('recipient_email'),
  baseResume: text('base_resume', { enum: ['AI', 'SDE'] }),
  tailoredResumePath: text('tailored_resume_path'),
  tailoredResumeDocxPath: text('tailored_resume_docx_path'),
  tailoredResumeJson: text('tailored_resume_json'),
  atsBefore: integer('ats_before'),
  atsAfter: integer('ats_after'),
  coverLetterText: text('cover_letter_text'),
  coverLetterPath: text('cover_letter_path'),
  emailSubject: text('email_subject'),
  emailBody: text('email_body'),
  appliedAt: text('applied_at'),
  followUpDate: text('follow_up_date'),
  notes: text('notes'),
  createdAt: text('created_at').notNull().default(now),
  updatedAt: text('updated_at').notNull().default(now),
}, (t) => [uniqueIndex('applications_job_uq').on(t.jobId)]);

export const activity = sqliteTable('activity', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  jobId: integer('job_id').references(() => jobs.id, { onDelete: 'cascade' }),
  applicationId: integer('application_id').references(() => applications.id, { onDelete: 'cascade' }),
  type: text('type').notNull(), // ingested | resume_tailored | cover_letter | applied | email_sent | status_change | note
  message: text('message').notNull(),
  meta: text('meta'),
  at: text('at').notNull().default(now),
}, (t) => [index('activity_job_idx').on(t.jobId)]);

export const scrapeLogs = sqliteTable('scrape_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  runAt: text('run_at').notNull().default(now),
  finishedAt: text('finished_at'),
  trigger: text('trigger').notNull().default('cron'), // cron | manual | cli
  companiesChecked: integer('companies_checked').notNull().default(0),
  newJobsFound: integer('new_jobs_found').notNull().default(0),
  errorsCount: integer('errors_count').notNull().default(0),
  summaryJson: text('summary_json'),
});

export const resumes = sqliteTable('resumes', {
  kind: text('kind', { enum: ['AI', 'SDE'] }).primaryKey(),
  fileName: text('file_name').notNull(),
  filePath: text('file_path').notNull(),
  rawText: text('raw_text').notNull(),
  parsedJson: text('parsed_json').notNull(),
  uploadedAt: text('uploaded_at').notNull().default(now),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});
