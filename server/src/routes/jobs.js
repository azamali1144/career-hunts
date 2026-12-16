import { Router } from 'express';
import { eq, inArray, desc } from 'drizzle-orm';
import { db, one, nowIso, q1 } from '../db/client.js';
import { jobs, activity, companies, APP_STATUSES, hasApplied } from '../db/schema.js';
import { queryJobs, getJobRow, kpis, healthSummary } from '../services/queries.js';
import { updateApplication } from '../services/applications.js';
import { toInt, httpError } from './util.js';
import { deleteJob, deleteJobs, recheckJobs } from '../services/cleanup.js';

export const jobsRouter = Router();

jobsRouter.get('/', async (req, res) => res.json(await queryJobs(req.query)));
jobsRouter.get('/kpis', async (req, res) => res.json(await kpis(req.query)));
jobsRouter.get('/health-summary', async (req, res) => res.json(await healthSummary(req.query)));

const CSV_COLS = ['company', 'title', 'matchedResume', 'fitScore', 'status', 'emailSent', 'emailSentAt', 'appliedAt', 'followUpDate', 'location', 'workMode', 'techStack', 'jobUrl', 'careersUrl', 'hrEmail', 'primaryEmail', 'fitReasoning', 'ingestedAt'];
const csvCell = (v) => {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
jobsRouter.get('/export.csv', async (req, res) => {
  const rows = await queryJobs(req.query);
  const body = [CSV_COLS.join(','), ...rows.map((r) => CSV_COLS.map((c) => csvCell(r[c])).join(','))].join('\n');
  res.set({ 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="career-hunts-jobs-${new Date().toISOString().slice(0, 10)}.csv"` });
  res.send(`﻿${body}`);
});

jobsRouter.post('/seen-all', async (_req, res) => {
  const r = await db.update(jobs).set({ isNew: false }).where(eq(jobs.isNew, true));
  res.json({ updated: r.rowCount });
});

/** Bulk actions on selected rows: seen | applied | status */
jobsRouter.post('/bulk', async (req, res) => {
  const ids = (req.body?.ids || []).map(Number).filter(Number.isFinite);
  const { action, status } = req.body || {};
  if (!ids.length) throw httpError(400, 'No ids');
  if (action === 'delete') return res.json(await deleteJobs(ids));
  if (action === 'seen') {
    await db.update(jobs).set({ isNew: false }).where(inArray(jobs.id, ids));
  } else if (action === 'applied' || action === 'status') {
    const next = action === 'applied' ? 'Applied' : status;
    if (!APP_STATUSES.includes(next)) throw httpError(400, 'Invalid status');
    for (const id of ids) {
      // "Mark applied" moves only jobs you haven't applied to yet; it never pulls one back from Interviewing etc.
      if (action === 'applied') {
        const cur = await q1('SELECT status FROM applications WHERE job_id = $1', [id]);
        if (hasApplied(cur?.status)) continue;
      }
      await updateApplication(id, { status: next });
    }
  } else throw httpError(400, 'Unknown action');
  res.json({ updated: ids.length });
});

/** Re-run the screening rules over the feed. ?dryRun=1 only lists what would be removed. */
jobsRouter.post('/recheck', async (req, res) => res.json(await recheckJobs({ dryRun: /^(1|true)$/.test(String(req.query.dryRun || req.body?.dryRun || '')) })));

jobsRouter.delete('/:id', async (req, res) => {
  const r = await deleteJob(toInt(req.params.id));
  if (!r.deleted) throw httpError(404, 'Job not found');
  res.json(r);
});

jobsRouter.get('/:id', async (req, res) => {
  const row = await getJobRow(toInt(req.params.id));
  if (!row) throw httpError(404, 'Job not found');
  const full = await one(db.select({ jobDescriptionRaw: jobs.jobDescriptionRaw }).from(jobs).where(eq(jobs.id, row.id)));
  const timeline = await db.select().from(activity).where(eq(activity.jobId, row.id)).orderBy(desc(activity.at), desc(activity.id));
  res.json({ ...row, jobDescriptionRaw: full.jobDescriptionRaw, timeline });
});

jobsRouter.patch('/:id/seen', async (req, res) => {
  const id = toInt(req.params.id);
  await db.update(jobs).set({ isNew: req.body?.isNew === true }).where(eq(jobs.id, id));
  res.json(await getJobRow(id));
});

/** Inline row edits: status, emailSent, notes, followUpDate, recipientEmail. */
jobsRouter.patch('/:id/application', async (req, res) => {
  const id = toInt(req.params.id);
  if (!(await getJobRow(id))) throw httpError(404, 'Job not found');
  await updateApplication(id, req.body || {});
  res.json(await getJobRow(id));
});

/** Manually add a job (e.g. found on LinkedIn). */
jobsRouter.post('/', async (req, res) => {
  const { companyId, title, jobUrl, location, techStack, description } = req.body || {};
  if (!companyId || !title) throw httpError(400, 'companyId and title are required');
  const { upsertJob } = await import('../services/jobs.js');
  const { evaluateFit } = await import('../services/fit.js');
  const fit = await evaluateFit({ title, location, techStack, jobDescriptionRaw: description, companyName: (await one(db.select({ name: companies.name }).from(companies).where(eq(companies.id, Number(companyId)))))?.name });
  const { job, created, blocked } = await upsertJob({
    companyId: Number(companyId), title, jobUrl, location, techStack, jobDescriptionRaw: description,
    matchedResume: fit.matchedResume || 'SDE', fitScore: fit.fitScore || 'Partial', fitReasoning: fit.fitReasoning,
    fitEngine: fit.fitEngine, aiKeywords: fit.aiKeywords, aiKeywordsHash: fit.aiKeywordsHash,
  }, { markNew: true, source: 'manual entry' });
  if (blocked) throw httpError(409, `You ${blocked.reason === 'applied' ? 'already applied to' : 'deleted'} "${blocked.title}" at ${blocked.company}.`);
  await db.update(jobs).set({ updatedAt: nowIso() }).where(eq(jobs.id, job.id));
  res.status(created ? 201 : 200).json(await getJobRow(job.id));
});
