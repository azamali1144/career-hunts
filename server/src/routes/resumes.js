import { Router } from 'express';
import multer from 'multer';
import { listResumes, saveResume, getResume } from '../services/resumes.js';
import { parseResume } from '../studio/parseResume.js';
import { httpError } from './util.js';

// Kept in memory and written straight to the database.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

export const resumesRouter = Router();

resumesRouter.get('/', async (_req, res) => res.json(await listResumes()));

/** Parsed structure, for previewing what the tailoring engine sees. */
resumesRouter.get('/:kind', async (req, res) => {
  const r = await getResume(req.params.kind);
  if (!r) throw httpError(404, 'Not uploaded');
  res.json({ kind: r.kind, fileName: r.fileName, uploadedAt: r.uploadedAt, parsed: parseResume(r.parsed.lines) });
});

resumesRouter.post('/:kind', upload.single('file'), async (req, res) => {
  const { kind } = req.params;
  if (!['AI', 'SDE'].includes(kind)) throw httpError(400, 'kind must be AI or SDE');
  if (!req.file) throw httpError(400, 'Attach a PDF as "file"');
  if (!/pdf/i.test(req.file.mimetype) && !/\.pdf$/i.test(req.file.originalname)) throw httpError(400, 'Only PDF resumes are supported');
  const saved = await saveResume(kind, req.file.buffer, req.file.originalname);
  const { rematchResumes } = await import('../services/fit.js');
  const rematch = await rematchResumes({ log: console.log });
  res.json({ kind, fileName: saved.fileName, uploadedAt: saved.uploadedAt, rematched: rematch.changed.length });
});
