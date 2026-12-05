import { Router } from 'express';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { scrapeLogs } from '../db/schema.js';
import { runScrape, scrapeEvents, publicState } from '../scraper/run.js';
import { scheduleInfo, updateSchedule } from '../scraper/scheduler.js';
import { toInt } from './util.js';

export const scrapeRouter = Router();

/** Start a sync. Returns immediately; follow progress on /api/scrape/stream. */
scrapeRouter.post('/run', (req, res) => {
  if (publicState().running) return res.status(409).json({ error: 'A sync is already running', state: publicState() });
  const companyIds = Array.isArray(req.body?.companyIds) ? req.body.companyIds.map(Number) : null;
  runScrape({ trigger: 'manual', companyIds }).catch((e) => console.error('[scrape] failed', e));
  res.status(202).json({ started: true, state: publicState() });
});

scrapeRouter.get('/status', (_req, res) => res.json({ state: publicState(), schedule: scheduleInfo() }));

/** Server-sent events with live progress. */
scrapeRouter.get('/stream', (req, res) => {
  res.set({ 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
  res.flushHeaders();
  const send = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
  send({ type: 'hello', state: publicState() });
  scrapeEvents.on('event', send);
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);
  req.on('close', () => {
    clearInterval(ping);
    scrapeEvents.off('event', send);
  });
});

scrapeRouter.get('/logs', (req, res) => {
  const limit = Math.min(toInt(req.query.limit) || 20, 100);
  const rows = db.select().from(scrapeLogs).orderBy(desc(scrapeLogs.id)).limit(limit).all();
  res.json(rows.map((r) => ({ ...r, summary: r.summaryJson ? JSON.parse(r.summaryJson) : null, summaryJson: undefined })));
});

scrapeRouter.get('/logs/:id', (req, res) => {
  const row = db.select().from(scrapeLogs).where(eq(scrapeLogs.id, toInt(req.params.id))).get();
  if (!row) return res.status(404).json({ error: 'Not found' });
  res.json({ ...row, summary: row.summaryJson ? JSON.parse(row.summaryJson) : null });
});

scrapeRouter.get('/schedule', (_req, res) => res.json(scheduleInfo()));
scrapeRouter.put('/schedule', (req, res) => res.json(updateSchedule(req.body || {})));
