import fs from 'node:fs';
import { Router } from 'express';
import {
  studioState, tailorForJob, coverLetterForJob, saveCoverLetter, emailForJob, saveEmail, sendEmailForJob, ensureApplication,
} from '../studio/service.js';
import { toInt, httpError } from './util.js';

export const studioRouter = Router();

const jobId = (req) => {
  const id = toInt(req.params.jobId);
  if (!id) throw httpError(400, 'Invalid job id');
  return id;
};

studioRouter.get('/:jobId', (req, res) => res.json(studioState(jobId(req))));

studioRouter.post('/:jobId/resume', async (req, res) => {
  const { kind, summary, headline } = req.body || {};
  res.json(await tailorForJob(jobId(req), { kind, summary, headline }));
});

studioRouter.post('/:jobId/cover-letter', async (req, res) => res.json(await coverLetterForJob(jobId(req), req.body || {})));
studioRouter.put('/:jobId/cover-letter', async (req, res) => {
  if (typeof req.body?.text !== 'string') throw httpError(400, 'text is required');
  res.json(await saveCoverLetter(jobId(req), req.body.text));
});

studioRouter.post('/:jobId/email', async (req, res) => res.json(await emailForJob(jobId(req), req.body || {})));
studioRouter.put('/:jobId/email', (req, res) => res.json(saveEmail(jobId(req), req.body || {})));
studioRouter.post('/:jobId/email/send', async (req, res) => res.json(await sendEmailForJob(jobId(req))));

/** Downloads: resume.pdf | resume.docx | cover-letter.pdf, always saved as Resume.pdf / Resume.docx / Cover letter.pdf */
const FILES = {
  'resume.pdf': ['tailoredResumePath', 'Resume.pdf'],
  'resume.docx': ['tailoredResumeDocxPath', 'Resume.docx'],
  'cover-letter.pdf': ['coverLetterPath', 'Cover letter.pdf'],
};
studioRouter.get('/:jobId/files/:name', (req, res) => {
  const [field, downloadName] = FILES[req.params.name] || [];
  if (!field) throw httpError(404, 'Unknown file');
  const app = ensureApplication(jobId(req));
  const file = app[field];
  if (!file || !fs.existsSync(file)) throw httpError(404, 'Not generated yet');
  res.download(file, downloadName, { headers: { 'cache-control': 'no-store' }, dotfiles: 'allow' });
});
