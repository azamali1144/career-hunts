import { and, eq } from 'drizzle-orm';
import { db, one, nowIso } from '../db/client.js';
import { applications, companies, jobs, documents } from '../db/schema.js';
import { config } from '../config.js';
import { getResume } from '../services/resumes.js';
import { logActivity } from '../services/activity.js';
import { sendMail } from '../services/mailer.js';
import { parseResume } from './parseResume.js';
import { tailorResume } from './tailor.js';
import { generateCoverLetter, currentPosition } from './coverLetter.js';
import { generateEmail, lintEmail } from './email.js';
import { renderResumePdf, renderResumeDocx, renderCoverLetterPdf } from './render.js';
import { safeFilePart, titleCase, shortCompany } from './text.js';
import { httpError } from '../routes/util.js';
import { getProfile } from '../services/profile.js';
import { blockAppliedJob } from '../services/cleanup.js';
import { matchFor } from '../services/match.js';

const AI_TITLE = /\b(ai|ml|machine learning|llm|genai|generative|nlp|data scien|deep learning|agentic|prompt)\b/i;

export async function getJob(jobId) {
  const row = await one(db.select({ job: jobs, company: companies }).from(jobs).innerJoin(companies, eq(jobs.companyId, companies.id)).where(eq(jobs.id, jobId)));
  if (!row) throw httpError(404, 'Job not found');
  return { ...row.job, companyName: shortCompany(row.company.name), company: row.company };
}

export async function ensureApplication(jobId) {
  const existing = await one(db.select().from(applications).where(eq(applications.jobId, jobId)));
  if (existing) return existing;
  await db.insert(applications).values({ jobId }).onConflictDoNothing();
  return one(db.select().from(applications).where(eq(applications.jobId, jobId)));
}

async function updateApp(id, patch) {
  return one(db.update(applications).set({ ...patch, updatedAt: nowIso() }).where(eq(applications.id, id)).returning());
}

const MIME = { resume_pdf: 'application/pdf', cover_letter_pdf: 'application/pdf', resume_docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };

/** Store a generated file in the documents table (one per application and kind). */
export async function saveDocument(applicationId, kind, fileName, data) {
  const row = { applicationId, kind, fileName, mimeType: MIME[kind], size: data.length, data };
  await db.insert(documents).values(row)
    .onConflictDoUpdate({ target: [documents.applicationId, documents.kind], set: { ...row, createdAt: nowIso() } });
}

export function getDocument(applicationId, kind) {
  return one(db.select().from(documents).where(and(eq(documents.applicationId, applicationId), eq(documents.kind, kind))));
}

/** AI for AI matches, SDE for SDE; for "Both" pick by title, overridable by the user. */
export function defaultResumeKind(job) {
  if (job.matchedResume === 'AI') return 'AI';
  if (job.matchedResume === 'SDE') return 'SDE';
  return AI_TITLE.test(job.title) ? 'AI' : 'SDE';
}

async function loadBase(kind) {
  const r = await getResume(kind);
  if (!r) throw httpError(400, `The ${kind === 'AI' ? 'AI/ML' : 'Senior SDE'} resume has not been uploaded yet. Add it in Settings.`);
  return { base: parseResume(r.parsed.lines), raw: r };
}

const applicantName = (base) => config.applicant.name || titleCase(base.name);
const lastName = (name) => safeFilePart(name.trim().split(/\s+/).pop());

export async function tailorForJob(jobId, { kind, summary, headline } = {}) {
  const job = await getJob(jobId);
  const app = await ensureApplication(jobId);
  const useKind = kind || app.baseResume || defaultResumeKind(job);
  const { base } = await loadBase(useKind);
  const result = await tailorResume(base, job);
  const resume = result.resume;
  if (summary) {
    const sec = resume.sections.find((s) => s.type === 'paragraph');
    if (sec) sec.paragraphs = [summary];
  }
  if (headline) resume.headlines = [headline, ...resume.headlines.slice(1)];

  const name = applicantName(base);
  const stem = `${lastName(name)}_${safeFilePart(job.title)}_${safeFilePart(job.companyName)}`;
  await saveDocument(app.id, 'resume_pdf', `${stem}.pdf`, await renderResumePdf(resume));
  await saveDocument(app.id, 'resume_docx', `${stem}.docx`, await renderResumeDocx(resume));
  const updated = await updateApp(app.id, {
    baseResume: useKind,
    tailoredResumeJson: JSON.stringify({ resume, ats: result.ats, engine: result.engine, notes: result.notes }),
    atsBefore: result.ats.before.score,
    atsAfter: result.ats.after.score,
  });
  await logActivity({ jobId, applicationId: app.id, type: 'resume_tailored', message: `Tailored ${useKind} resume (ATS ${result.ats.before.score}% → ${result.ats.after.score}%)`, meta: { engine: result.engine } });
  return { application: updated, resume, ats: result.ats, engine: result.engine, notes: result.notes || [], engineError: result.engineError };
}

export async function coverLetterForJob(jobId, { kind } = {}) {
  const job = await getJob(jobId);
  const app = await ensureApplication(jobId);
  const useKind = kind || app.baseResume || defaultResumeKind(job);
  const { base } = await loadBase(useKind);
  const res = await generateCoverLetter(base, job, applicantName(base), await getProfile());
  const saved = await saveCoverLetter(jobId, res.text, { quiet: true });
  await logActivity({ jobId, applicationId: app.id, type: 'cover_letter', message: 'Generated cover letter', meta: { engine: res.engine } });
  return { ...saved, engine: res.engine, engineError: res.engineError };
}

export async function saveCoverLetter(jobId, text, { quiet = false } = {}) {
  const job = await getJob(jobId);
  const app = await ensureApplication(jobId);
  const { base } = await loadBase(app.baseResume || defaultResumeKind(job));
  const name = applicantName(base);
  const pdf = await renderCoverLetterPdf({ ...(await letterHeader(base, job, name)), name, text });
  await saveDocument(app.id, 'cover_letter_pdf', `${lastName(name)}_Cover_Letter_${safeFilePart(job.companyName)}.pdf`, pdf);
  const updated = await updateApp(app.id, { coverLetterText: text });
  if (!quiet) await logActivity({ jobId, applicationId: app.id, type: 'cover_letter', message: 'Edited cover letter' });
  return { application: updated, text };
}

const PHONE = /\(?\+?\d[\d\s()-]{7,}\d/;
const EMAIL = /[\w.+-]+@[\w-]+(\.[\w-]+)+/;

/**
 * Header lines for the cover letter page: address and contact under the name, then a blue
 * block with the applicant's name, current position and current company (and its city when
 * the company is given as "Company, City").
 */
export async function letterHeader(base, job, name) {
  const profile = await getProfile();
  const contact = (base.contact || []).join(' | ');
  const pos = currentPosition(base, profile);
  const [org, ...place] = String(pos.company || '').split(',').map((x) => x.trim());
  return {
    address: profile.address,
    phone: profile.phone || config.applicant.phone || contact.match(PHONE)?.[0]?.trim() || '',
    email: (profile.email || config.applicant.email || contact.match(EMAIL)?.[0] || '').toLowerCase(),
    recipient: [name, pos.role, org, place.join(', ')].filter(Boolean),
    highlight: [job.title, job.companyName],
  };
}

export function recipientFor(job) {
  const c = job.company;
  if (c.hrEmail) return { email: c.hrEmail, source: 'hr_email', verified: true };
  if (c.primaryEmail) return { email: c.primaryEmail, source: 'primary_email', verified: Boolean(c.emailVerified) };
  return { email: null, source: null, verified: false };
}

export async function emailForJob(jobId, { kind } = {}) {
  const job = await getJob(jobId);
  const app = await ensureApplication(jobId);
  const { base } = await loadBase(kind || app.baseResume || defaultResumeKind(job));
  const res = await generateEmail(base, job, applicantName(base));
  const rcpt = recipientFor(job);
  const updated = await updateApp(app.id, { emailSubject: res.subject, emailBody: res.body, recipientEmail: app.recipientEmail || rcpt.email });
  return { application: updated, recipient: rcpt, problems: res.problems, engine: res.engine, engineError: res.engineError };
}

export async function saveEmail(jobId, { subject, body, recipientEmail }) {
  const app = await ensureApplication(jobId);
  const patch = {};
  if (subject != null) patch.emailSubject = subject;
  if (body != null) patch.emailBody = body;
  if (recipientEmail != null) patch.recipientEmail = recipientEmail;
  return { application: await updateApp(app.id, patch), problems: body != null ? lintEmail(body) : [] };
}

/** Send via SMTP with the tailored resume and cover letter attached, then mark Applied + Email Sent. */
export async function sendEmailForJob(jobId) {
  const job = await getJob(jobId);
  const app = await ensureApplication(jobId);
  if (!app.recipientEmail) throw httpError(400, 'No recipient email set.');
  if (!app.emailSubject || !app.emailBody) throw httpError(400, 'Generate or write the email first.');
  const attachments = [];
  for (const [kind, filename] of [['resume_pdf', 'Resume.pdf'], ['cover_letter_pdf', 'Cover letter.pdf']]) {
    const d = await getDocument(app.id, kind);
    if (d) attachments.push({ filename, content: d.data, contentType: d.mimeType });
  }
  await sendMail({ to: app.recipientEmail, subject: app.emailSubject, text: app.emailBody, attachments });
  const ts = nowIso();
  const updated = await updateApp(app.id, {
    emailSent: true,
    emailSentAt: ts,
    status: app.status === 'Pending' ? 'Applied' : app.status,
    appliedAt: app.appliedAt || ts,
  });
  await logActivity({ jobId, applicationId: app.id, type: 'email_sent', message: `Email sent to ${app.recipientEmail} via SMTP (${attachments.length} attachment(s))` });
  if (app.status === 'Pending') await logActivity({ jobId, applicationId: app.id, type: 'status_change', message: 'Status Pending → Applied' });
  await db.update(jobs).set({ isNew: false }).where(eq(jobs.id, job.id));
  await blockAppliedJob(job.id);
  return { application: updated };
}

/** Everything the Apply studio needs on open. */
export async function studioState(jobId) {
  const job = await getJob(jobId);
  const app = await ensureApplication(jobId);
  const tailored = app.tailoredResumeJson ? JSON.parse(app.tailoredResumeJson) : null;
  return {
    job: { ...job, company: undefined, match: matchFor(job) },
    company: job.company,
    application: { ...app, tailoredResumeJson: undefined },
    tailored,
    defaultKind: app.baseResume || defaultResumeKind(job),
    recipient: recipientFor(job),
    resumes: { AI: Boolean(await getResume('AI')), SDE: Boolean(await getResume('SDE')) },
  };
}
