// Re-check existing jobs with Claude through the Message Batches API (half price).
//   npm run jobs:rescore -- --claude               -> keywords (Haiku) for jobs with a description,
//                                                     then fit + resume (Sonnet) for every job
//   npm run jobs:rescore -- --claude --dry         -> how many requests and a rough cost, no calls
//   npm run jobs:rescore -- --claude --ids 12,247  -> only these jobs
//   npm run jobs:rescore -- --claude --all         -> also re-read keywords that are already current
//   npm run jobs:rescore -- --claude --keywords-only | --fit-only
//   npm run jobs:rescore -- --claude --phase fit --batch-id msgbatch_...  -> collect a batch submitted earlier
// Batches usually finish within an hour (24 h at most); the command waits and prints progress.
// A job Claude thinks doesn't fit is never deleted, only listed in data/rescore-report.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { q, closeDb, nowIso } from './client.js';
import { config } from '../config.js';
import { aiEnabled, runBatch, modelFor, MODEL_LABEL } from '../services/ai.js';
import { loadResumeTexts, resumeTexts } from '../services/resumes.js';
import { KEYWORD_SYSTEM, KEYWORD_SCHEMA, keywordUser, cleanKeywords, keywordsHash, hasFreshKeywords, canUseClaudeKeywords } from '../services/jdKeywords.js';
import { fitPrompt, resolveFit } from '../services/fit.js';
import { screenJob } from '../services/screen.js';

const loadJobs = (ids) => q(`SELECT j.id, j.title, j.location, j.tech_stack AS "techStack", j.job_description_raw AS "jobDescriptionRaw",
    j.ai_keywords AS "aiKeywords", j.ai_keywords_hash AS "aiKeywordsHash", j.matched_resume AS "matchedResume",
    j.fit_score AS "fitScore", c.name AS "companyName"
  FROM jobs j JOIN companies c ON c.id = j.company_id
  WHERE j.is_active AND ($1::int[] IS NULL OR j.id = ANY($1::int[])) ORDER BY j.id`, [ids?.length ? ids : null]);

// Rough per-request tokens for --dry (batch price = half).
const EST = { keywords: [3500, 900], fit: [5500, 700] };
const PRICE = { 'claude-opus-5-5': [4, 20], 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.13, 0.65] };
const estimate = (task, n) => {
  const p = PRICE[modelFor(task)] || [0, 0];
  return (n * (EST[task][0] * p[0] + EST[task][1] * p[1])) / 1e6 / 2;
};

export async function rescoreWithClaude({ ids, all = false, dry = false, phases = ['keywords', 'fit'], batchId = null, log = console.log } = {}) {
  if (!aiEnabled()) throw new Error('ANTHROPIC_API_KEY is not set, so there is nothing to run with Claude.');
  await loadResumeTexts();
  const texts = resumeTexts();
  const report = { startedAt: nowIso(), keywords: { requested: 0, saved: 0, failed: [] }, fit: { requested: 0, changed: [], unchanged: 0, mayNotFit: [], failed: [], skipped: [] } };

  if (phases.includes('keywords')) {
    const todo = (await loadJobs(ids)).filter((j) => canUseClaudeKeywords(j) && (all || !hasFreshKeywords(j)));
    report.keywords.requested = todo.length;
    log(`Keywords (${MODEL_LABEL[modelFor('keywords')] || modelFor('keywords')}): ${todo.length} job(s) with a description${dry ? `, about $${estimate('keywords', todo.length).toFixed(2)}` : ''}.`);
    if (!dry && (todo.length || batchId)) {
      const results = await runBatch(todo.map((j) => ({
        id: `kw-${j.id}`, task: 'keywords', jobId: j.id, system: KEYWORD_SYSTEM, user: keywordUser(j), schema: KEYWORD_SCHEMA, maxTokens: 3000,
      })), { log, batchId: phases.length === 1 ? batchId : null });
      const byId = new Map(todo.map((j) => [`kw-${j.id}`, j]));
      for (const [cid, r] of results) {
        if (!cid.startsWith('kw-')) continue;
        const job = byId.get(cid) || (await loadJobs([Number(cid.slice(3))]))[0];
        if (!job) continue;
        const list = r.ok ? cleanKeywords(r.value.keywords, job) : [];
        if (!list.length) { report.keywords.failed.push({ id: job.id, title: job.title, error: r.error || 'no keywords' }); continue; }
        await q('UPDATE jobs SET ai_keywords = $1, ai_keywords_hash = $2, updated_at = $3 WHERE id = $4', [JSON.stringify(list), keywordsHash(job), nowIso(), job.id]);
        report.keywords.saved += 1;
      }
      log(`Keywords saved for ${report.keywords.saved} job(s); ${report.keywords.failed.length} failed.`);
    }
  }

  if (phases.includes('fit')) {
    const jobs = await loadJobs(ids);
    const todo = [];
    for (const j of jobs) {
      const s = screenJob(j, texts);
      if (s.ok) todo.push(j);
      else report.fit.skipped.push({ id: j.id, title: j.title, reason: s.reason });
    }
    report.fit.requested = todo.length;
    log(`Fit and resume (${MODEL_LABEL[modelFor('fit')] || modelFor('fit')}): ${todo.length} job(s)${dry ? `, about $${estimate('fit', todo.length).toFixed(2)}` : ''}.`);
    if (!dry && (todo.length || batchId)) {
      const results = await runBatch(todo.map((j) => ({ id: `fit-${j.id}`, task: 'fit', jobId: j.id, ...fitPrompt(j, texts) })), { log, batchId });
      const byId = new Map(todo.map((j) => [`fit-${j.id}`, j]));
      const engine = `claude:${modelFor('fit')}`;
      for (const [cid, r] of results) {
        if (!cid.startsWith('fit-')) continue;
        const job = byId.get(cid) || (await loadJobs([Number(cid.slice(4))]))[0];
        if (!job) continue;
        if (!r.ok) { report.fit.failed.push({ id: job.id, title: job.title, error: r.error }); continue; }
        const fit = resolveFit(job, r.value, texts);
        if (!fit.matchedResume) {
          report.fit.mayNotFit.push({ id: job.id, title: job.title, company: job.companyName, reason: fit.fitReasoning });
          continue;
        }
        if (fit.matchedResume !== job.matchedResume || fit.fitScore !== job.fitScore) {
          report.fit.changed.push({ id: job.id, title: job.title, from: `${job.matchedResume || '-'}/${job.fitScore || '-'}`, to: `${fit.matchedResume}/${fit.fitScore}` });
        } else report.fit.unchanged += 1;
        await q('UPDATE jobs SET matched_resume = $1, fit_score = $2, fit_reasoning = $3, fit_engine = $4, updated_at = $5 WHERE id = $6',
          [fit.matchedResume, fit.fitScore, fit.fitReasoning, engine, nowIso(), job.id]);
      }
      log(`Fit: ${report.fit.changed.length} changed, ${report.fit.unchanged} unchanged, ${report.fit.mayNotFit.length} may not fit (kept, see report), ${report.fit.failed.length} failed.`);
    }
  }
  if (!dry) {
    const [cost] = await q(`SELECT COALESCE(SUM(cost_usd), 0)::float AS usd FROM ai_usage WHERE batch AND at >= $1`, [report.startedAt]);
    report.costUsd = cost.usd;
    log(`Cost of this run: about $${cost.usd.toFixed(2)}.`);
  }
  report.finishedAt = nowIso();
  return report;
}

const isMain = Boolean(process.argv[1]) && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) {
  const args = process.argv.slice(2);
  const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  if (!args.includes('--claude')) {
    console.log('Usage: npm run jobs:rescore -- --claude [--dry] [--ids 1,2] [--all] [--keywords-only | --fit-only] [--phase keywords|fit --batch-id <id>]');
    process.exit(1);
  }
  const phase = arg('--phase');
  const phases = phase ? [phase] : args.includes('--keywords-only') ? ['keywords'] : args.includes('--fit-only') ? ['fit'] : ['keywords', 'fit'];
  try {
    const r = await rescoreWithClaude({
      ids: arg('--ids')?.split(',').map(Number).filter(Boolean),
      all: args.includes('--all'),
      dry: args.includes('--dry'),
      phases,
      batchId: arg('--batch-id') || null,
    });
    if (!args.includes('--dry')) {
      const file = path.join(config.dataDir, 'rescore-report.json');
      fs.mkdirSync(config.dataDir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(r, null, 2));
      console.log(`Report: ${file}`);
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    await closeDb();
  }
}
