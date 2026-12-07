import { Router } from 'express';
import { config } from '../config.js';
import { scheduleInfo } from '../scraper/scheduler.js';
import { listResumes } from '../services/resumes.js';
import { smtpEnabled } from '../services/mailer.js';
import { aiEnabled, TASKS, modelFor, MODEL_LABEL } from '../services/ai.js';
import { q } from '../db/client.js';
import { getProfile, saveProfile } from '../services/profile.js';

export const settingsRouter = Router();

settingsRouter.get('/', async (_req, res) => res.json({
  schedule: await scheduleInfo(),
  ai: {
    enabled: aiEnabled(),
    model: config.ai.model,
    tasks: Object.keys(TASKS).map((task) => ({ task, model: modelFor(task), label: MODEL_LABEL[modelFor(task)] || modelFor(task) })),
  },
  smtp: { enabled: smtpEnabled(), from: smtpEnabled() ? config.smtp.from : null },
  resumes: await listResumes(),
  headless: config.scrape.headless,
  concurrency: config.scrape.concurrency,
  profile: await getProfile(),
}));

settingsRouter.put('/profile', async (req, res) => res.json(await saveProfile(req.body || {})));

/** Claude spend from ai_usage: today, this month (server time), and this month per task and model. */
settingsRouter.get('/ai-usage', async (_req, res) => {
  const sum = (where) => q(`SELECT COUNT(*)::int AS calls, COALESCE(SUM(cost_usd), 0)::float AS usd,
      COALESCE(SUM(input_tokens + cache_read_tokens + cache_write_tokens), 0)::bigint AS "inputTokens",
      COALESCE(SUM(output_tokens), 0)::bigint AS "outputTokens", COUNT(*) FILTER (WHERE NOT ok)::int AS failed
    FROM ai_usage WHERE ${where}`).then((r) => r[0]);
  const [today, month, byTask, recent] = await Promise.all([
    sum(`at >= date_trunc('day', now())`),
    sum(`at >= date_trunc('month', now())`),
    q(`SELECT task, model, COUNT(*)::int AS calls, COALESCE(SUM(cost_usd), 0)::float AS usd, COUNT(*) FILTER (WHERE batch)::int AS batched
       FROM ai_usage WHERE at >= date_trunc('month', now()) GROUP BY task, model ORDER BY usd DESC`),
    q(`SELECT u.at, u.task, u.model, u.cost_usd AS usd, u.ok, u.error, u.batch, j.title
       FROM ai_usage u LEFT JOIN jobs j ON j.id = u.job_id ORDER BY u.id DESC LIMIT 15`),
  ]);
  res.json({ today, month, byTask: byTask.map((r) => ({ ...r, label: MODEL_LABEL[r.model] || r.model })), recent });
});
