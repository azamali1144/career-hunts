import { and, eq, desc } from 'drizzle-orm';
import { db, one, q, q1, nowIso } from '../db/client.js';
import { applications, companies, jobs, documents, tailoringRuns, hasApplied } from '../db/schema.js';
import { config } from '../config.js';
import { getResume, getResumeFile, RESUME_LABEL } from '../services/resumes.js';
import { logActivity } from '../services/activity.js';
import { sendMail } from '../services/mailer.js';
import { parseResume } from './parseResume.js';
import { tailorResume, scoreTailoring } from './tailor.js';
import { generateCoverLetter, currentPosition } from './coverLetter.js';
import { generateEmail, lintEmail } from './email.js';
import { renderResumePdf, renderResumeDocx, renderCoverLetterPdf } from './render.js';
import { safeFilePart, titleCase, shortCompany } from './text.js';
import { httpError } from '../routes/util.js';
import { getProfile } from '../services/profile.js';
import { blockAppliedJob } from '../services/cleanup.js';
import { matchFor } from '../services/match.js';
import { jobSource, jobHealth } from '../services/jobSource.js';
import { ensureKeywords, keywordsHash } from '../services/jdKeywords.js';
import { aiEnabled, modelFor, MODEL_LABEL } from '../services/ai.js';

const AI_TITLE = /\b(ai|ml|machine learning|llm|genai|generative|nlp|data scien|deep learning|agentic|prompt)\b/i;

export async function getJob(jobId) {
  const row = await one(db.select({ job: jobs, company: companies }).from(jobs).innerJoin(companies, eq(jobs.companyId, companies.id)).where(eq(jobs.id, jobId)));
  if (!row) throw httpError(404, 'Job not found');
  const job = { ...row.job, companyName: shortCompany(row.company.name), company: row.company };
  // With Claude on, a job with a description gets its ATS keywords read once (Haiku) on first open.
  return { ...job, ...(await ensureKeywords(job)) };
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

/** Store a file in the documents table (one per application and kind). */
export async function saveDocument(applicationId, kind, fileName, data, mimeType = MIME[kind]) {
  const row = { applicationId, kind, fileName, mimeType, size: data.length, data };
  await db.insert(documents).values(row)
    .onConflictDoUpdate({ target: [documents.applicationId, documents.kind], set: { ...row, createdAt: nowIso() } });
}

export function getDocument(applicationId, kind) {
  return one(db.select().from(documents).where(and(eq(documents.applicationId, applicationId), eq(documents.kind, kind))));
}

const OWN_KIND = { resume: 'own_resume', cover_letter: 'own_cover_letter' };
const OWN_LABEL = { resume: 'resume', cover_letter: 'cover letter' };

/** File type of an uploaded resume or letter, judged by its content (the name alone can lie). */
function ownFileType(data, fileName) {
  if (data.subarray(0, 1024).includes('%PDF-')) return { ext: 'pdf', mimeType: 'application/pdf' };
  if (data.subarray(0, 4).toString('latin1') === 'PK\x03\x04' && /\.docx$/i.test(fileName)) return { ext: 'docx', mimeType: MIME.resume_docx };
  return null;
}

/** Attach your own file to this job's outreach email instead of the app's resume or cover letter. */
export async function saveOwnAttachment(jobId, part, fileName, data) {
  if (!OWN_KIND[part]) throw httpError(404, 'Unknown attachment');
  const type = ownFileType(data, fileName);
  if (!type) throw httpError(400, 'Only PDF or Word (.docx) files can be attached');
  await getJob(jobId);
  const app = await ensureApplication(jobId);
  await saveDocument(app.id, OWN_KIND[part], fileName, data, type.mimeType);
  await updateApp(app.id, {});
  await logActivity({ jobId, applicationId: app.id, type: 'attachment', message: `Attached own ${OWN_LABEL[part]} (${fileName})` });
}

/** Drop your own file, so the email carries the app's version again. */
export async function removeOwnAttachment(jobId, part) {
  if (!OWN_KIND[part]) throw httpError(404, 'Unknown attachment');
  await getJob(jobId);
  const app = await ensureApplication(jobId);
  const gone = await db.delete(documents).where(and(eq(documents.applicationId, app.id), eq(documents.kind, OWN_KIND[part]))).returning({ id: documents.id });
  if (!gone.length) return;
  await updateApp(app.id, {});
  await logActivity({ jobId, applicationId: app.id, type: 'attachment', message: `Removed own ${OWN_LABEL[part]}` });
}

/** Your own upload as an attachment, named Resume / Cover letter whatever the uploaded file was called. */
async function ownAttachment(applicationId, part) {
  const doc = await getDocument(applicationId, OWN_KIND[part]);
  if (!doc) return null;
  const ext = doc.mimeType === 'application/pdf' ? 'pdf' : 'docx';
  return { kind: part, filename: `${part === 'resume' ? 'Resume' : 'Cover letter'}.${ext}`, source: 'own', label: doc.fileName, mimeType: doc.mimeType, content: doc.data, size: doc.size };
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

/** Tailoring history for one application, newest first. */
export function tailoringHistory(applicationId) {
  return db.select().from(tailoringRuns).where(eq(tailoringRuns.applicationId, applicationId)).orderBy(desc(tailoringRuns.id)).limit(20);
}

/**
 * Tailor the resume. `accepted` / `rejected` (missing JD keywords) replace the saved decisions
 * when given; otherwise the saved ones are reused. Every run is recorded in tailoring_runs.
 */
export async function tailorForJob(jobId, { kind, summary, headline, accepted, rejected } = {}) {
  const job = await getJob(jobId);
  const app = await ensureApplication(jobId);
  const useKind = kind || app.baseResume || defaultResumeKind(job);
  const { base } = await loadBase(useKind);
  const decisions = {
    accepted: Array.isArray(accepted) ? accepted.map(String) : app.atsAccepted || [],
    rejected: Array.isArray(rejected) ? rejected.map(String) : app.atsRejected || [],
  };
  const other = await getResume(useKind === 'AI' ? 'SDE' : 'AI');
  const result = await tailorResume(base, job, decisions, { otherBase: other ? parseResume(other.parsed.lines) : null });
  const kw = result.ats.keywords;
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
    tailoredResumeJson: JSON.stringify({ resume, ats: result.ats, engine: result.engine, notes: result.notes, jobHash: keywordsHash(job), keywordSource: result.ats.after.source }),
    atsBefore: result.ats.before.score,
    atsAfter: result.ats.after.score,
    atsAccepted: kw.added,
    atsRejected: kw.rejected,
  });
  await db.insert(tailoringRuns).values({
    applicationId: app.id,
    jobId,
    baseResume: useKind,
    engine: result.engine || 'local',
    scoreBefore: result.ats.before.score,
    scoreAfter: result.ats.after.score,
    totalKeywords: result.ats.before.total,
    matched: kw.matched,
    reworded: kw.reworded,
    added: kw.added,
    rejected: kw.rejected,
    missing: kw.missing,
  });
  const extra = [kw.added.length && `+${kw.added.length} added`, kw.rejected.length && `${kw.rejected.length} rejected`].filter(Boolean).join(', ');
  await logActivity({ jobId, applicationId: app.id, type: 'resume_tailored', message: `Tailored ${useKind} resume (ATS ${result.ats.before.score}% → ${result.ats.after.score}%${extra ? `; ${extra}` : ''})`, meta: { engine: result.engine, added: kw.added, rejected: kw.rejected } });
  return {
    application: { ...updated, tailoredResumeJson: undefined },
    resume, ats: result.ats, engine: result.engine, notes: result.notes || [], engineError: result.engineError,
    history: await tailoringHistory(app.id),
    coverLetterStale: coverLetterStale(updated),
  };
}

export async function coverLetterForJob(jobId, { kind } = {}) {
  const job = await getJob(jobId);
  const app = await ensureApplication(jobId);
  const useKind = kind || app.baseResume || defaultResumeKind(job);
  const { base } = await loadBase(useKind);
  const accepted = app.atsAccepted || [];
  const res = await generateCoverLetter(base, job, applicantName(base), await getProfile(), accepted);
  const saved = await saveCoverLetter(jobId, res.text, { quiet: true, keywords: accepted });
  await logActivity({ jobId, applicationId: app.id, type: 'cover_letter', message: 'Generated cover letter', meta: { engine: res.engine } });
  return { ...saved, engine: res.engine, engineError: res.engineError };
}

const sameSet = (a = [], b = []) => JSON.stringify([...a].map((x) => x.toLowerCase()).sort()) === JSON.stringify([...b].map((x) => x.toLowerCase()).sort());

/** True when the letter was written before the current set of accepted keywords. */
export const coverLetterStale = (app) => Boolean(app.coverLetterText) && !sameSet(app.coverLetterKeywords || [], app.atsAccepted || []);

export async function saveCoverLetter(jobId, text, { quiet = false, keywords } = {}) {
  const job = await getJob(jobId);
  const app = await ensureApplication(jobId);
  const { base } = await loadBase(app.baseResume || defaultResumeKind(job));
  const name = applicantName(base);
  const pdf = await renderCoverLetterPdf({ ...(await letterHeader(base, job, name)), name, text });
  await saveDocument(app.id, 'cover_letter_pdf', `${lastName(name)}_Cover_Letter_${safeFilePart(job.companyName)}.pdf`, pdf);
  const updated = await updateApp(app.id, { coverLetterText: text, ...(keywords ? { coverLetterKeywords: keywords } : {}) });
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

/** Every published email known for the job's company: ones from this job's own posting first, HR before general. */
export async function knownEmails(job) {
  return q(`SELECT email, kind, source, source_url AS "sourceUrl", job_id AS "jobId" FROM company_emails WHERE company_id = $1
    ORDER BY (job_id = $2) DESC NULLS LAST, (kind = 'hr') DESC, (source = 'sheet') DESC, id`, [job.companyId ?? job.company.id, job.id]);
}

/** The job's own posting email (an HR address in its description) wins; then the company's HR, then general email. */
export async function recipientForJob(job, emails) {
  const own = (emails || await knownEmails(job)).find((e) => e.jobId === job.id);
  if (own) return { email: own.email, source: own.kind === 'hr' ? 'hr_email' : 'job_posting', verified: true };
  return recipientFor(job);
}

export async function emailForJob(jobId, { kind } = {}) {
  const job = await getJob(jobId);
  const app = await ensureApplication(jobId);
  const { base } = await loadBase(kind || app.baseResume || defaultResumeKind(job));
  const res = await generateEmail(base, job, applicantName(base));
  const rcpt = await recipientForJob(job);
  const updated = await updateApp(app.id, { emailSubject: res.subject, emailBody: res.body, recipientEmail: app.recipientEmail || rcpt.email });
  return { application: updated, recipient: rcpt, problems: res.problems, engine: res.engine, engineError: res.engineError };
}

const ADDRESS = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

/** "a@x.com, b@y.com; c@z.com" or an array -> unique lower-case addresses, in order. */
export function parseAddresses(value) {
  const parts = (Array.isArray(value) ? value : String(value ?? '').split(/[,;\s]+/)).map((s) => String(s).trim().toLowerCase()).filter(Boolean);
  return [...new Set(parts)];
}

/**
 * To, CC and BCC lists for an outreach email. Each address goes in one list only (To wins, then CC),
 * and every one must look like an email address.
 */
export function outreachRecipients({ to, cc, bcc }) {
  const seen = new Set();
  const take = (v) => parseAddresses(v).filter((a) => !seen.has(a) && seen.add(a));
  const out = { to: take(to), cc: take(cc), bcc: take(bcc) };
  const bad = [...out.to, ...out.cc, ...out.bcc].filter((a) => !ADDRESS.test(a));
  if (bad.length) throw httpError(400, `Not an email address: ${bad.join(', ')}`);
  return out;
}

export async function saveEmail(jobId, { subject, body, recipientEmail, recipientCc, recipientBcc }) {
  const app = await ensureApplication(jobId);
  const patch = {};
  if (subject != null) patch.emailSubject = subject;
  if (body != null) patch.emailBody = body;
  if (recipientEmail != null || recipientCc != null || recipientBcc != null) {
    const r = outreachRecipients({
      to: recipientEmail ?? app.recipientEmail,
      cc: recipientCc ?? app.recipientCc,
      bcc: recipientBcc ?? app.recipientBcc,
    });
    patch.recipientEmail = r.to.join(', ') || null;
    patch.recipientCc = r.cc.join(', ') || null;
    patch.recipientBcc = r.bcc.join(', ') || null;
  }
  return { application: await updateApp(app.id, patch), problems: body != null ? lintEmail(body) : [] };
}

/**
 * What an outreach email carries, as Resume.pdf and Cover letter.pdf (.docx for a Word upload):
 * - your own upload for this job, for either one, when there is one; otherwise
 * - resume: the resume tailored for this job when there is one, otherwise the uploaded base
 *   resume that matches the job (the same pick the ATS Resume tab starts with);
 * - cover letter: the one written for this job; with `generate`, one is written now when the
 *   job has none yet.
 */
export async function emailAttachments(jobId, { generate = false } = {}) {
  const job = await getJob(jobId);
  let app = await ensureApplication(jobId);
  const out = [];
  const pick = app.baseResume || matchFor(job).resume || defaultResumeKind(job);

  const ownResume = await ownAttachment(app.id, 'resume');
  const tailored = !ownResume && app.tailoredResumeJson ? await getDocument(app.id, 'resume_pdf') : null;
  if (ownResume) {
    out.push(ownResume);
  } else if (tailored) {
    out.push({ kind: 'resume', filename: 'Resume.pdf', source: 'tailored', resumeKind: app.baseResume, label: `Tailored ${RESUME_LABEL[app.baseResume] || 'resume'}`, content: tailored.data, size: tailored.size });
  } else {
    const kind = pick;
    const file = await getResumeFile(kind);
    if (file) out.push({ kind: 'resume', filename: 'Resume.pdf', source: 'base', resumeKind: kind, label: RESUME_LABEL[kind], content: file.data, size: file.data.length });
    else out.push({ kind: 'resume', filename: 'Resume.pdf', source: 'missing', resumeKind: kind, label: `${RESUME_LABEL[kind]} not uploaded (add it in Settings)` });
  }

  const ownLetter = await ownAttachment(app.id, 'cover_letter');
  if (ownLetter) return [...out, ownLetter];

  let letter = app.coverLetterText ? await getDocument(app.id, 'cover_letter_pdf') : null;
  let generated = false;
  if (!letter && generate) {
    await coverLetterForJob(jobId, { kind: pick });
    app = await ensureApplication(jobId);
    letter = await getDocument(app.id, 'cover_letter_pdf');
    generated = Boolean(letter);
  }
  out.push(letter
    ? { kind: 'cover_letter', filename: 'Cover letter.pdf', source: generated ? 'generated' : 'saved', label: `Cover letter for ${job.companyName}`, content: letter.data, size: letter.size, stale: coverLetterStale(app) }
    : { kind: 'cover_letter', filename: 'Cover letter.pdf', source: 'missing', label: 'Cover letter (written when you open or send)' });
  return out;
}

/** The attachment list without the file bytes, for the Outreach Email tab. */
export const describeAttachments = (list) => list.map(({ content, ...rest }) => rest);

/** Send via SMTP with the resume and a tailored cover letter attached, then mark Applied + Email Sent. */
export async function sendEmailForJob(jobId) {
  const job = await getJob(jobId);
  const app = await ensureApplication(jobId);
  const rcpt = outreachRecipients({ to: app.recipientEmail, cc: app.recipientCc, bcc: app.recipientBcc });
  if (!rcpt.to.length) throw httpError(400, 'No To address set.');
  if (!app.emailSubject || !app.emailBody) throw httpError(400, 'Generate or write the email first.');
  const files = await emailAttachments(jobId, { generate: true });
  const missing = files.filter((f) => !f.content);
  if (missing.length) throw httpError(400, `Not sent: ${missing.map((f) => f.label).join('; ')}.`);
  const attachments = files.map((f) => ({ filename: f.filename, content: f.content, contentType: f.mimeType || 'application/pdf' }));
  await sendMail({ to: rcpt.to, cc: rcpt.cc, bcc: rcpt.bcc, subject: app.emailSubject, text: app.emailBody, attachments });
  const ts = nowIso();
  const updated = await updateApp(app.id, {
    emailSent: true,
    emailSentAt: ts,
    status: hasApplied(app.status) ? app.status : 'Applied',
    appliedAt: app.appliedAt || ts,
  });
  await logActivity({ jobId, applicationId: app.id, type: 'email_sent', message: `Email sent to ${[rcpt.to.join(', '), rcpt.cc.length && `cc ${rcpt.cc.join(', ')}`, rcpt.bcc.length && `bcc ${rcpt.bcc.join(', ')}`].filter(Boolean).join('; ')} via SMTP with ${files.map((f) => `${f.filename} (${f.source})`).join(' and ')}` });
  if (!hasApplied(app.status)) await logActivity({ jobId, applicationId: app.id, type: 'status_change', message: `Status ${app.status} → Applied` });
  await db.update(jobs).set({ isNew: false }).where(eq(jobs.id, job.id));
  await blockAppliedJob(job.id);
  return { application: updated };
}

/** Everything the Apply studio needs on open. */
export async function studioState(jobId) {
  const job = await getJob(jobId);
  const app = await ensureApplication(jobId);
  let tailored = app.tailoredResumeJson ? JSON.parse(app.tailoredResumeJson) : null;
  const match = matchFor(job);
  const emails = await knownEmails(job);
  // The job's description or keywords changed since this resume was tailored (e.g. jobs:enrich
  // filled the description later): score the saved resume against the job as it is now, and
  // flag it so the drawer asks for a re-tailor.
  if (tailored && (tailored.jobHash !== keywordsHash(job) || (tailored.keywordSource || 'dictionary') !== match.keywordSource)) {
    try {
      const { base } = await loadBase(app.baseResume || defaultResumeKind(job));
      const ats = scoreTailoring(base, tailored.resume, job, { accepted: app.atsAccepted || [], rejected: app.atsRejected || [] });
      // Older saves have no jobHash: only call it stale when the scores actually differ.
      const differs = tailored.jobHash ? true
        : ats.after.total !== tailored.ats?.after?.total || ats.after.score !== tailored.ats?.after?.score || ats.before.score !== tailored.ats?.before?.score;
      if (differs) tailored = { ...tailored, ats, stale: true };
    } catch { /* base resume missing: show the saved scores */ }
  }
  return {
    job: {
      ...job,
      company: undefined,
      match,
      source: jobSource({
        ...job,
        website: job.company.website,
        careersUrl: job.company.careersUrl,
        ingestedVia: (await q1(`SELECT message FROM activity WHERE job_id = $1 AND type = 'ingested' ORDER BY id LIMIT 1`, [job.id]))?.message,
      }),
      health: jobHealth({ ...job, websiteStatus: job.company.websiteStatus, scrapeStatus: job.company.scrapeStatus, companyNote: job.company.statusNote }),
    },
    company: job.company,
    application: { ...app, tailoredResumeJson: undefined },
    tailored,
    history: await tailoringHistory(app.id),
    coverLetterStale: coverLetterStale(app),
    defaultKind: app.baseResume || match.resume || defaultResumeKind(job),
    recipient: await recipientForJob(job, emails),
    emails,
    resumes: { AI: Boolean(await getResume('AI')), SDE: Boolean(await getResume('SDE')) },
    ai: aiEnabled() ? { tailor: MODEL_LABEL[modelFor('tailor')] || modelFor('tailor'), letter: MODEL_LABEL[modelFor('cover-letter')] || modelFor('cover-letter'), email: MODEL_LABEL[modelFor('email')] || modelFor('email') } : null,
  };
}
