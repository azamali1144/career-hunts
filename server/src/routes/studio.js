import { Router } from 'express';
import multer from 'multer';
import {
  studioState, tailorForJob, coverLetterForJob, saveCoverLetter, emailForJob, saveEmail, sendEmailForJob, ensureApplication, getDocument, emailAttachments, describeAttachments, saveOwnAttachment, removeOwnAttachment,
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

const MAX_MB = 10;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_MB * 1024 * 1024 } }).single('file');
const uploadOne = (req, res, next) => upload(req, res, (err) => {
  if (err instanceof multer.MulterError) return next(httpError(400, err.code === 'LIMIT_FILE_SIZE' ? `The file is larger than ${MAX_MB} MB` : err.message));
  return next(err);
});

/** Your own resume or cover letter for this job, attached instead of the app's. DELETE goes back to the app's. */
const PARTS = { resume: 'resume', 'cover-letter': 'cover_letter' };
studioRouter.post('/:jobId/attachments/:part/own', uploadOne, async (req, res) => {
  if (!req.file) throw httpError(400, 'Attach a PDF or Word file as "file"');
  // Multipart file names arrive as latin1; read them as the UTF-8 they are.
  const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  await saveOwnAttachment(jobId(req), PARTS[req.params.part], name, req.file.buffer);
  res.json({ attachments: describeAttachments(await emailAttachments(jobId(req))) });
});
studioRouter.delete('/:jobId/attachments/:part/own', async (req, res) => {
  await removeOwnAttachment(jobId(req), PARTS[req.params.part]);
  res.json({ attachments: describeAttachments(await emailAttachments(jobId(req))) });
});

studioRouter.get('/:jobId/attachments/:name', async (req, res) => {
  const kind = { 'resume.pdf': 'resume', 'cover-letter.pdf': 'cover_letter' }[req.params.name];
  const file = kind && (await emailAttachments(jobId(req))).find((f) => f.kind === kind);
  if (!file?.content) throw httpError(404, 'Not available yet');
  res.set({ 'content-type': file.mimeType || 'application/pdf', 'content-length': String(file.content.length), 'cache-control': 'no-store', 'content-disposition': `${req.query.download ? 'attachment' : 'inline'}; filename="${file.filename}"` });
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
