// Fill in each job's full description (job_description_raw) from its posting URL.
//   npm run jobs:enrich                      -> every job whose description is empty
//   npm run jobs:enrich -- --dry             -> fetch and report, save nothing
//   npm run jobs:enrich -- --all             -> re-read every job, replacing older descriptions
//   npm run jobs:enrich -- --ids 12,247      -> only these jobs
//   npm run jobs:enrich -- --source linkedin -> only one source (linkedin, indeed, workday, workable, site)
//   npm run jobs:enrich -- --concurrency 12  -> parallel workers (default 8)
//   npm run jobs:enrich -- --rescore         -> also re-judge resume match and fit from the full text
//   npm run jobs:enrich -- --from <file.json> -> save descriptions collected elsewhere ([{id|url, text}])
// Several workers run at once, with at most two requests at a time per website and gentle pacing for
// LinkedIn. A bot check (Indeed, Cloudflare) is never bypassed: those jobs are reported and skipped.
// A report of what was filled and what was not goes to data/enrich-report.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pLimit from 'p-limit';
import { q, closeDb, nowIso } from './client.js';
import { config, ROOT } from '../config.js';
import { fetchJobDescription, sourceOf } from '../services/jobDetail.js';
import { closeBrowser, sleep } from '../scraper/fetcher.js';
import { canonicalUrl } from '../services/normalize.js';

const MIN_LEN = 200;
const PER_HOST = 2;
const PACE = { linkedin: [2500, 5000], indeed: [3000, 6000] };

function arg(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

async function loadJobs({ all, ids, source }) {
  const rows = await q(`SELECT j.id, j.title, j.job_url AS "jobUrl", j.location, j.tech_stack AS "techStack",
      j.matched_resume AS "matchedResume", j.fit_score AS "fitScore", c.name AS "companyName",
      length(coalesce(j.job_description_raw, '')) AS "descLen"
    FROM jobs j JOIN companies c ON c.id = j.company_id
    WHERE ($1::boolean OR length(trim(coalesce(j.job_description_raw, ''))) < ${MIN_LEN})
      AND ($2::int[] IS NULL OR j.id = ANY($2::int[]))
    ORDER BY j.id`, [all, ids?.length ? ids : null]);
  return rows.filter((r) => !source || sourceOf(r.jobUrl || '') === source);
}

const hostKey = (url) => {
  const s = sourceOf(url);
  if (s !== 'site') return s;
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'none'; }
};

async function rescore(job, text) {
  const { loadResumeTexts } = await import('../services/resumes.js');
  const { evaluateFit } = await import('../services/fit.js');
  rescore.ready ||= loadResumeTexts();
  await rescore.ready;
  return evaluateFit({ ...job, jobDescriptionRaw: text });
}

async function save(job, text, { dry, doRescore, report }) {
  if (dry) return;
  await q('UPDATE jobs SET job_description_raw = $1, updated_at = $2 WHERE id = $3', [text, nowIso(), job.id]);
  if (!doRescore) {
    // The description now decides which resume fits best.
    const { loadResumeTexts } = await import('../services/resumes.js');
    const { rematchResumes } = await import('../services/fit.js');
    rescore.ready ||= loadResumeTexts();
    await rescore.ready;
    // With Claude on, read the ATS keywords from the new description first (Haiku).
    const { ensureKeywords } = await import('../services/jdKeywords.js');
    await ensureKeywords({ ...job, jobDescriptionRaw: text });
    const r = await rematchResumes({ ids: [job.id] });
    for (const c of r.changed) report.rescored.push({ id: c.id, title: c.title, from: c.from, to: c.to });
    return;
  }
  const fit = await rescore(job, text);
  if (!fit.matchedResume) {
    // Never delete or hide a role here: list it so you can decide (npm run jobs:recheck removes misfits).
    report.mayNotFit.push({ id: job.id, title: job.title, company: job.companyName, reason: fit.fitReasoning });
    return;
  }
  if (fit.matchedResume !== job.matchedResume || fit.fitScore !== job.fitScore) {
    report.rescored.push({ id: job.id, title: job.title, from: `${job.matchedResume}/${job.fitScore}`, to: `${fit.matchedResume}/${fit.fitScore}` });
  }
  await q('UPDATE jobs SET matched_resume = $1, fit_score = $2, fit_reasoning = $3, fit_engine = $4, updated_at = $5 WHERE id = $6',
    [fit.matchedResume, fit.fitScore, fit.fitReasoning, fit.fitEngine || 'local', nowIso(), job.id]);
}

export async function enrichJobs({ all = false, ids, source, concurrency = 8, dry = false, doRescore = false, log = console.log } = {}) {
  const jobs = await loadJobs({ all, ids, source });
  const report = { startedAt: nowIso(), total: jobs.length, ok: [], blocked: [], notFound: [], errors: [], rescored: [], mayNotFit: [] };
  log(`${jobs.length} job(s) need a description. ${concurrency} workers, max ${PER_HOST} at a time per website${dry ? ' (dry run, nothing is saved)' : ''}.`);
  if (!jobs.length) return report;

  const limit = pLimit(concurrency);
  const hostLimits = new Map();
  const tripped = new Set(); // sources that showed a bot check: stop asking them in this run
  const ctx = { cache: new Map(), browser: true, log };
  let done = 0;

  await Promise.all(jobs.map((job) => {
    const key = hostKey(job.jobUrl || '');
    if (!hostLimits.has(key)) hostLimits.set(key, pLimit(key === 'linkedin' || key === 'indeed' ? 1 : PER_HOST));
    return hostLimits.get(key)(() => limit(async () => {
      let r;
      if (tripped.has(key)) r = { status: 'blocked', source: key, note: 'skipped: this site showed a bot check / rate limit earlier in the run' };
      else {
        if (PACE[key]) await sleep(PACE[key][0] + Math.random() * (PACE[key][1] - PACE[key][0]));
        r = await fetchJobDescription(job, ctx);
        if (r.status === 'blocked' && (key === 'indeed' || key === 'linkedin')) tripped.add(key);
      }
      const row = { id: job.id, title: job.title, company: job.companyName, url: job.jobUrl, source: r.source, note: r.note };
      if (r.status === 'ok') {
        try {
          await save(job, r.text, { dry, doRescore, report });
          report.ok.push({ ...row, chars: r.text.length });
        } catch (err) {
          report.errors.push({ ...row, note: `save failed: ${err.message}` });
        }
      } else (r.status === 'blocked' ? report.blocked : r.status === 'not-found' ? report.notFound : report.errors).push(row);
      done += 1;
      const tag = r.status === 'ok' ? `ok (${r.text.length} chars)` : `${r.status}: ${r.note || ''}`;
      log(`[${done}/${jobs.length}] #${job.id} ${job.title} (${job.companyName}) [${r.source}] ${tag}`);
    }));
  }));
  await closeBrowser().catch(() => {});
  report.finishedAt = nowIso();
  return report;
}

/** Save descriptions collected elsewhere (e.g. read in a browser): [{ id?, url?, text }] or { "<url>": "<text>" }. */
export async function applyDescriptions(file, { dry = false, doRescore = false, log = console.log } = {}) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const items = Array.isArray(raw) ? raw : Object.entries(raw).map(([url, text]) => ({ url, text }));
  const jobs = await q(`SELECT j.id, j.title, j.job_url AS "jobUrl", j.canonical_url AS "canonicalUrl", j.location, j.tech_stack AS "techStack",
      j.matched_resume AS "matchedResume", j.fit_score AS "fitScore", c.name AS "companyName"
    FROM jobs j JOIN companies c ON c.id = j.company_id`);
  const byId = new Map(jobs.map((j) => [j.id, j]));
  const byUrl = new Map();
  for (const j of jobs) for (const u of [j.jobUrl, j.canonicalUrl, canonicalUrl(j.jobUrl)]) if (u) byUrl.set(u, j);
  const report = { ok: [], unmatched: [], tooShort: [], rescored: [], mayNotFit: [] };
  for (const it of items) {
    const text = String(it.text || it.description || '').trim();
    const job = byId.get(Number(it.id)) || byUrl.get(it.url) || byUrl.get(canonicalUrl(it.url || ''));
    if (!job) { report.unmatched.push(it.id || it.url); continue; }
    if (text.length < MIN_LEN) { report.tooShort.push(job.id); continue; }
    await save(job, text.slice(0, 30000), { dry, doRescore, report });
    report.ok.push(job.id);
  }
  log(`${report.ok.length} description(s) saved${dry ? ' (dry run)' : ''}, ${report.unmatched.length} not matched to a job, ${report.tooShort.length} too short.`);
  return report;
}

const isMain = Boolean(process.argv[1]) && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry');
  const doRescore = args.includes('--rescore');
  const from = arg(args, '--from');
  const reportFile = path.join(config.dataDir, 'enrich-report.json');
  const run = async () => {
    if (from) {
      const bases = [process.env.INIT_CWD, ROOT, process.cwd()].filter(Boolean);
      const file = path.isAbsolute(from) ? from : bases.map((b) => path.resolve(b, from)).find((x) => fs.existsSync(x));
      if (!file) throw new Error(`Not found: ${from}`);
      return applyDescriptions(file, { dry, doRescore });
    }
    const ids = arg(args, '--ids')?.split(',').map(Number).filter(Boolean);
    const r = await enrichJobs({
      all: args.includes('--all'),
      ids,
      source: arg(args, '--source'),
      concurrency: Number(arg(args, '--concurrency')) || 8,
      dry,
      doRescore,
    });
    fs.writeFileSync(reportFile, JSON.stringify(r, null, 2));
    console.log(`\nDone${dry ? ' (dry run)' : ''}: ${r.ok.length} filled, ${r.notFound.length} not found on the page, ${r.blocked.length} blocked by a bot check or rate limit, ${r.errors.length} errors.`);
    if (doRescore) console.log(`Re-scored: ${r.rescored.length} changed resume/fit; ${r.mayNotFit.length} may not fit your resumes (listed in the report, nothing removed).`);
    console.log(`Report: ${reportFile}`);
    return r;
  };
  run().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => closeDb());
}
