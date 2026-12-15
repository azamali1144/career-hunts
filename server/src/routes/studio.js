import { Router } from 'express';
import {
  studioState, tailorForJob, coverLetterForJob, saveCoverLetter, emailForJob, saveEmail, sendEmailForJob, ensureApplication, getDocument, emailAttachments, describeAttachments,
} from '../studio/service.js';
import { toInt, httpError } from './util.js';

export const studioRouter = Router();

const jobId = (req) => {
  const id = toInt(req.params.jobId);
  if (!id) throw httpError(400, 'Invalid job id');
  return id;
};

studioRouter.get('/:jobId', async (req, res) => res.json(await studioState(jobId(req))));

studioRouter.post('/:jobId/resume', async (req, res) => {
  const { kind, summary, headline, accepted, rejected } = req.body || {};
  for (const [k, v] of [['accepted', accepted], ['rejected', rejected]]) {
    if (v != null && (!Array.isArray(v) || v.some((x) => typeof x !== 'string'))) throw httpError(400, `${k} must be a list of keywords`);
  }
  res.json(await tailorForJob(jobId(req), { kind, summary, headline, accepted, rejected }));
});

studioRouter.post('/:jobId/cover-letter', async (req, res) => res.json(await coverLetterForJob(jobId(req), req.body || {})));
studioRouter.put('/:jobId/cover-letter', async (req, res) => {
  if (typeof req.body?.text !== 'string') throw httpError(400, 'text is required');
  res.json(await saveCoverLetter(jobId(req), req.body.text));
});

studioRouter.post('/:jobId/email', async (req, res) => res.json(await emailForJob(jobId(req), req.body || {})));
studioRouter.put('/:jobId/email', async (req, res) => res.json(await saveEmail(jobId(req), req.body || {})));
studioRouter.post('/:jobId/email/send', async (req, res) => res.json(await sendEmailForJob(jobId(req))));

/** The files an outreach email carries. POST also writes the cover letter when the job has none yet. */
studioRouter.get('/:jobId/attachments', async (req, res) => res.json({ attachments: describeAttachments(await emailAttachments(jobId(req))) }));
studioRouter.post('/:jobId/attachments', async (req, res) => res.json({ attachments: describeAttachments(await emailAttachments(jobId(req), { generate: true })) }));
studioRouter.get('/:jobId/attachments/:name', async (req, res) => {
  const kind = { 'resume.pdf': 'resume', 'cover-letter.pdf': 'cover_letter' }[req.params.name];
  const file = kind && (await emailAttachments(jobId(req))).find((f) => f.kind === kind);
  if (!file?.content) throw httpError(404, 'Not available yet');
  res.set({ 'content-type': 'application/pdf', 'content-length': String(file.content.length), 'cache-control': 'no-store', 'content-disposition': `${req.query.download ? 'attachment' : 'inline'}; filename="${file.filename}"` });
  res.end(file.content);
});

/** Downloads: resume.pdf | resume.docx | cover-letter.pdf, always saved as Resume.pdf / Resume.docx / Cover letter.pdf */
const FILES = {
  'resume.pdf': ['resume_pdf', 'Resume.pdf'],
  'resume.docx': ['resume_docx', 'Resume.docx'],
  'cover-letter.pdf': ['cover_letter_pdf', 'Cover letter.pdf'],
};
studioRouter.get('/:jobId/files/:name', async (req, res) => {
  const [kind, downloadName] = FILES[req.params.name] || [];
  if (!kind) throw httpError(404, 'Unknown file');
  const app = await ensureApplication(jobId(req));
  const doc = await getDocument(app.id, kind);
  if (!doc) throw httpError(404, 'Not generated yet');
  res.attachment(downloadName);
  res.set({ 'content-type': doc.mimeType, 'content-length': String(doc.size), 'cache-control': 'no-store' });
  res.end(doc.data);
});
