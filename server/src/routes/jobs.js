import { Router } from 'express';
import { eq, inArray, desc } from 'drizzle-orm';
import { db, nowIso } from '../db/client.js';
import { jobs, activity, APP_STATUSES } from '../db/schema.js';
import { queryJobs, getJobRow, kpis } from '../services/queries.js';
import { updateApplication } from '../services/applications.js';
import { toInt, httpError } from './util.js';
import { deleteJob, deleteJobs, recheckJobs } from '../services/cleanup.js';

export const jobsRouter = Router();

jobsRouter.get('/', (req, res) => res.json(queryJobs(req.query)));
jobsRouter.get('/kpis', (_req, res) => res.json(kpis()));

const CSV_COLS = ['company', 'title', 'matchedResume', 'fitScore', 'status', 'emailSent', 'emailSentAt', 'appliedAt', 'followUpDate', 'location', 'workMode', 'techStack', 'jobUrl', 'careersUrl', 'hrEmail', 'primaryEmail', 'fitReasoning', 'ingestedAt'];
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
jobsRouter.get('/export.csv', (req, res) => {
  const rows = queryJobs(req.query);
  const body = [CSV_COLS.join(','), ...rows.map((r) => CSV_COLS.map((c) => csvCell(r[c])).join(','))].join('\n');
  res.set({ 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="career-hunts-jobs-${new Date().toISOString().slice(0, 10)}.csv"` });
  res.send(`﻿${body}`);
});

jobsRouter.post('/seen-all', (_req, res) => {
  const r = db.update(jobs).set({ isNew: false }).where(eq(jobs.isNew, true)).run();
  res.json({ updated: r.changes });
});

/** Bulk actions on selected rows: seen | applied | status */
jobsRouter.post('/bulk', (req, res) => {
  const ids = (req.body?.ids || []).map(Number).filter(Number.isFinite);
  const { action, status } = req.body || {};
  if (!ids.length) throw httpError(400, 'No ids');
  if (action === 'delete') return res.json(deleteJobs(ids));
  if (action === 'seen') {
    db.update(jobs).set({ isNew: false }).where(inArray(jobs.id, ids)).run();
  } else if (action === 'applied' || action === 'status') {
    const next = action === 'applied' ? 'Applied' : status;
    if (!APP_STATUSES.includes(next)) throw httpError(400, 'Invalid status');
    for (const id of ids) updateApplication(id, { status: next });
  } else throw httpError(400, 'Unknown action');
  res.json({ updated: ids.length });
});

/** Re-run the screening rules over the feed. ?dryRun=1 only lists what would be removed. */
jobsRouter.post('/recheck', (req, res) => res.json(recheckJobs({ dryRun: /^(1|true)$/.test(String(req.query.dryRun || req.body?.dryRun || '')) })));

jobsRouter.delete('/:id', (req, res) => {
  const r = deleteJob(toInt(req.params.id));
  if (!r.deleted) throw httpError(404, 'Job not found');
  res.json(r);
});

jobsRouter.get('/:id', (req, res) => {
  const row = getJobRow(toInt(req.params.id));
  if (!row) throw httpError(404, 'Job not found');
  const full = db.select().from(jobs).where(eq(jobs.id, row.id)).get();
  const timeline = db.select().from(activity).where(eq(activity.jobId, row.id)).orderBy(desc(activity.at), desc(activity.id)).all();
  res.json({ ...row, jobDescriptionRaw: full.jobDescriptionRaw, timeline });
});

jobsRouter.patch('/:id/seen', (req, res) => {
  const id = toInt(req.params.id);
  db.update(jobs).set({ isNew: req.body?.isNew === true }).where(eq(jobs.id, id)).run();
  res.json(getJobRow(id));
});

/** Inline row edits: status, emailSent, notes, followUpDate, recipientEmail. */
jobsRouter.patch('/:id/application', (req, res) => {
  const id = toInt(req.params.id);
  if (!getJobRow(id)) throw httpError(404, 'Job not found');
  updateApplication(id, req.body || {});
  res.json(getJobRow(id));
});

/** Manually add a job (e.g. found on LinkedIn). */
jobsRouter.post('/', async (req, res) => {
  const { companyId, title, jobUrl, location, techStack, description } = req.body || {};
  if (!companyId || !title) throw httpError(400, 'companyId and title are required');
  const { upsertJob } = await import('../services/jobs.js');
  const { evaluateFit } = await import('../services/fit.js');
  const fit = await evaluateFit({ title, location, techStack, jobDescriptionRaw: description });
  const { job, created } = upsertJob({
    companyId: Number(companyId), title, jobUrl, location, techStack, jobDescriptionRaw: description,
    matchedResume: fit.matchedResume || 'SDE', fitScore: fit.fitScore || 'Partial', fitReasoning: fit.fitReasoning,
  }, { markNew: true, source: 'manual entry' });
  db.update(jobs).set({ updatedAt: nowIso() }).where(eq(jobs.id, job.id)).run();
  res.status(created ? 201 : 200).json(getJobRow(job.id));
});
