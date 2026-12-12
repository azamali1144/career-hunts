// Collect publicly listed company and HR emails (free sources only, never guessed) into company_emails.
//   npm run emails:harvest                      -> every company with a website not checked in the last 30 days
//   npm run emails:harvest -- --dry             -> crawl and report, save nothing
//   npm run emails:harvest -- --all             -> re-check every company, however recent
//   npm run emails:harvest -- --ids 12,247      -> only these companies
//   npm run emails:harvest -- --limit 50        -> first N companies (a trial run)
//   npm run emails:harvest -- --concurrency 16  -> parallel workers (default 16)
//   npm run emails:harvest -- --no-browser      -> plain HTTP only (no headless Chromium fallback)
//   npm run emails:harvest -- --retry-empty     -> re-read sites checked before that gave no email (timeouts etc.)
//   npm run emails:harvest -- --jobs-only       -> only read emails out of saved job descriptions
// Sources: (1) emails already on the company row from the imported sheets, (2) the company's own website
// (home, contact, about, careers/jobs, team, privacy pages and the saved careers page), (3) saved job
// descriptions. Every saved address appears on the page or text it came from; its URL is kept.
// A bot check is never bypassed. Report: data/emails-report.json.
import fs from 'node:fs';
import path from 'node:path';
import pLimit from 'p-limit';
import { q, closeDb, nowIso } from './client.js';
import { config } from '../config.js';
import { httpFetch } from '../scraper/fetcher.js';
import { hostOf, isSocialJobsUrl, isEmail } from '../services/normalize.js';
import {
  extractEmails, extractEmailsFromText, cleanEmail, belongsToCompany, classifyEmail, isHiringUrl, pickPages,
  bestEmails, isPlatformEmail, baseDomain,
} from '../services/emailHarvest.js';

const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const DRY = args.includes('--dry');
const ALL = args.includes('--all');
const JOBS_ONLY = args.includes('--jobs-only');
const RETRY_EMPTY = args.includes('--retry-empty');
const USE_BROWSER = !args.includes('--no-browser');
const CONCURRENCY = Number(arg('--concurrency') || 16);
const LIMIT = Number(arg('--limit') || 0);
const IDS = arg('--ids')?.split(',').map(Number).filter(Boolean);
const RECHECK_DAYS = Number(arg('--days') || 30);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const BOT_CHECK = /just a moment|attention required|cf-browser-verification|captcha|access denied|checking your browser/i;

const report = { startedAt: nowIso(), companies: 0, withEmail: 0, newEmails: 0, hrEmails: 0, fromSheet: 0, fromJobs: 0, failed: [], botCheck: [], samples: [] };

async function save(companyId, rows, { site } = {}) {
  const fresh = [];
  for (const r of rows) {
    if (DRY) { fresh.push(r); continue; }
    const res = await q(`INSERT INTO company_emails (company_id, job_id, email, kind, source, source_url)
      VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (company_id, email) DO UPDATE
      SET kind = CASE WHEN company_emails.kind = 'general' AND EXCLUDED.kind = 'hr' THEN 'hr' ELSE company_emails.kind END
      RETURNING (xmax = 0) AS inserted`, [companyId, r.jobId || null, r.email, r.kind, r.source, r.sourceUrl || null]);
    if (res[0]?.inserted) fresh.push(r);
  }
  if (!DRY && rows.length) {
    const all = await q('SELECT email, kind, source_url AS "sourceUrl" FROM company_emails WHERE company_id = $1', [companyId]);
    const best = bestEmails(all, site || '');
    // Fill only empty fields: an address someone typed in or imported stays.
    await q(`UPDATE companies SET hr_email = COALESCE(NULLIF(hr_email, ''), $2), primary_email = COALESCE(NULLIF(primary_email, ''), $3),
      updated_at = $4 WHERE id = $1`, [companyId, best.hr, best.general, nowIso()]);
  }
  return fresh;
}

/** 1. Addresses already on company rows (from the city sheets) get a company_emails row too. */
async function backfillSheet() {
  const rows = await q(`SELECT id, website, hr_email AS "hr", primary_email AS "primary" FROM companies
    WHERE coalesce(hr_email, '') <> '' OR coalesce(primary_email, '') <> ''`);
  for (const c of rows) {
    const list = [];
    for (const [field, kind] of [['hr', 'hr'], ['primary', 'general']]) {
      for (const raw of String(c[field] || '').split(/[,;\s]+/)) {
        const e = cleanEmail(raw);
        if (e && isEmail(e)) list.push({ email: e, kind: field === 'hr' ? 'hr' : classifyEmail(e), source: 'sheet', sourceUrl: c.website || null });
      }
    }
    report.fromSheet += (await save(c.id, list, { site: hostOf(c.website) })).length;
  }
}

/** 3. Emails written in saved job descriptions. */
async function harvestJobs() {
  const rows = await q(`SELECT j.id, j.company_id AS "companyId", j.job_url AS "jobUrl", j.job_description_raw AS "text", c.website
    FROM jobs j JOIN companies c ON c.id = j.company_id WHERE j.job_description_raw ~ '@|\\[at\\]|\\(at\\)'`);
  for (const j of rows) {
    const list = extractEmailsFromText(j.text).filter((e) => !isPlatformEmail(e))
      .map((e) => ({ email: e, kind: classifyEmail(e, { hiringPage: true }), source: 'job', sourceUrl: j.jobUrl, jobId: j.id }));
    const fresh = await save(j.companyId, list, { site: hostOf(j.website) });
    report.fromJobs += fresh.length;
    if (fresh.length) report.samples.push({ jobId: j.id, emails: fresh.map((r) => r.email) });
  }
}

// ---- 2. Company websites ------------------------------------------------------------------------

let browserP = null;
const browserLimit = pLimit(4);
async function render(url) {
  if (!USE_BROWSER) return null;
  return browserLimit(async () => {
    try {
      browserP ||= import('playwright').then((pw) => pw.chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) }));
      const browser = await browserP;
      const ctx = await browser.newContext({ userAgent: UA, ignoreHTTPSErrors: true });
      const page = await ctx.newPage();
      await page.route('**/*', (r) => (['image', 'media', 'font'].includes(r.request().resourceType()) ? r.abort() : r.continue()));
      try {
        const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
        await page.waitForTimeout(2500);
        return { ok: true, status: res?.status() || 200, url: page.url(), text: await page.content() };
      } finally { await ctx.close(); }
    } catch (err) {
      return { ok: false, status: 0, url, text: '', error: err.message.split('\n')[0] };
    }
  });
}

const get = (url) => httpFetch(url, { timeoutMs: 15000, headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9' } });
const thin = (r) => !r.ok || (r.text || '').length < 1500 || BOT_CHECK.test((r.text || '').slice(0, 4000));

function startUrls(website) {
  let w = String(website || '').trim();
  if (!w) return [];
  if (!/^https?:\/\//i.test(w)) w = `https://${w}`;
  try {
    const u = new URL(w);
    const port = u.port ? `:${u.port}` : '';
    const bare = u.hostname.replace(/^www\./, '');
    const alt = bare === u.hostname ? `www.${bare}` : bare;
    const other = u.protocol === 'https:' ? 'http:' : 'https:';
    return [...new Set([`${u.protocol}//${u.host}/`, `${u.protocol}//${alt}${port}/`, `${other}//${u.host}/`])];
  } catch { return []; }
}

async function crawl(c) {
  let home = null;
  for (const u of startUrls(c.website)) {
    const r = await get(u);
    if (r.ok && !thin(r)) { home = r; break; }
    if (!home && r.ok) home = r;
  }
  let viaBrowser = false;
  if (!home || thin(home)) {
    const r = await render(startUrls(c.website)[0]);
    if (r?.ok && (r.text || '').length > (home?.text || '').length * 1.5 + 500) { home = r; viaBrowser = true; }
  }
  if (!home?.ok) return { error: home?.error || `HTTP ${home?.status ?? 'no response'}` };
  if (BOT_CHECK.test(home.text.slice(0, 4000)) && home.text.length < 20000) return { botCheck: true };

  const site = hostOf(home.url) || hostOf(c.website);
  const pages = [{ url: home.url, html: home.text }];
  const queue = pickPages(home.text, home.url);
  const careers = c.careersUrl && !isSocialJobsUrl(c.careersUrl) ? c.careersUrl : null;
  if (careers && !queue.includes(careers)) queue.unshift(careers);
  if (!queue.some((u) => /contact/i.test(u))) queue.push(new URL('/contact', home.url).toString(), new URL('/contact-us', home.url).toString());
  if (!queue.some((u) => isHiringUrl(u))) queue.push(new URL('/careers', home.url).toString());
  for (const u of queue.slice(0, 9)) {
    let r = viaBrowser ? await render(u) : await get(u);
    if (r && !viaBrowser && r.ok && (r.text || '').length < 800 && /contact|career/i.test(u)) {
      const b = await render(u);
      if (b?.ok) r = b;
    }
    if (r?.ok && r.text) pages.push({ url: r.url || u, html: r.text });
  }

  const byEmail = new Map();
  for (const p of pages) {
    const hiring = isHiringUrl(p.url) || (careers && p.url === careers);
    const pageHost = hostOf(p.url);
    // A careers page on an ATS host (another domain) counts as the company's own page.
    const ownHost = baseDomain(pageHost) === baseDomain(site) ? site : pageHost;
    for (const { email, how } of extractEmails(p.html)) {
      if (!belongsToCompany(email, ownHost, how) && !belongsToCompany(email, site, how)) continue;
      const kind = classifyEmail(email, { hiringPage: hiring });
      const prev = byEmail.get(email);
      if (!prev || (prev.kind === 'general' && kind === 'hr')) byEmail.set(email, { email, kind, source: 'site', sourceUrl: p.url });
    }
  }
  // Sites that list dozens of addresses are usually directories or templates: keep the 8 best.
  const list = [...byEmail.values()].sort((a, b) => (a.kind === 'hr' ? -1 : 0) - (b.kind === 'hr' ? -1 : 0)).slice(0, 8);
  return { list, site, pages: pages.length };
}

async function harvestSites() {
  const rows = await q(`SELECT id, name, website, careers_url AS "careersUrl" FROM companies
    WHERE coalesce(website, '') <> ''
      AND (NOT $4::boolean OR (emails_checked_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM company_emails e WHERE e.company_id = companies.id)))
      AND ($1::boolean OR $4::boolean OR emails_checked_at IS NULL OR emails_checked_at < now() - ($2 || ' days')::interval)
      AND ($3::int[] IS NULL OR id = ANY($3::int[]))
    ORDER BY id`, [ALL || Boolean(IDS?.length), String(RECHECK_DAYS), IDS?.length ? IDS : null, RETRY_EMPTY]);
  const todo = rows.filter((c) => !isSocialJobsUrl(c.website)).slice(0, LIMIT || undefined);
  console.log(`[emails] ${todo.length} company websites to read with ${CONCURRENCY} workers${USE_BROWSER ? ' (+ headless fallback)' : ''}${DRY ? ' (dry run)' : ''}`);
  const limit = pLimit(CONCURRENCY);
  let done = 0;
  const t0 = Date.now();
  await Promise.all(todo.map((c) => limit(async () => {
    let res;
    try { res = await crawl(c); } catch (err) { res = { error: err.message }; }
    report.companies += 1;
    if (res.error) report.failed.push({ id: c.id, name: c.name, website: c.website, error: res.error.slice(0, 160) });
    else if (res.botCheck) report.botCheck.push({ id: c.id, name: c.name, website: c.website });
    else {
      const fresh = await save(c.id, res.list, { site: res.site });
      if (res.list.length) report.withEmail += 1;
      report.newEmails += fresh.length;
      report.hrEmails += res.list.filter((r) => r.kind === 'hr').length;
      if (fresh.length && report.samples.length < 400) report.samples.push({ id: c.id, name: c.name, emails: fresh.map((r) => `${r.email} (${r.kind}) <- ${r.sourceUrl}`) });
    }
    if (!DRY) await q('UPDATE companies SET emails_checked_at = $2 WHERE id = $1', [c.id, nowIso()]);
    done += 1;
    if (done % 50 === 0 || done === todo.length) {
      const rate = done / ((Date.now() - t0) / 60000);
      console.log(`[emails] ${done}/${todo.length}  with email ${report.withEmail}  new ${report.newEmails}  hr ${report.hrEmails}  failed ${report.failed.length}  bot ${report.botCheck.length}  (${rate.toFixed(0)}/min)`);
      writeReport();
    }
  })));
}

function writeReport() {
  fs.writeFileSync(path.join(config.dataDir, 'emails-report.json'), JSON.stringify({ ...report, updatedAt: nowIso() }, null, 2));
}

try {
  if (!JOBS_ONLY && !IDS?.length) await backfillSheet();
  await harvestJobs();
  console.log(`[emails] sheet rows ${report.fromSheet}, from job descriptions ${report.fromJobs}`);
  if (!JOBS_ONLY) await harvestSites();
  writeReport();
  if (!DRY) {
    const [t] = await q(`SELECT count(*)::int AS companies,
      count(*) FILTER (WHERE coalesce(hr_email, '') <> '')::int AS hr,
      count(*) FILTER (WHERE coalesce(hr_email, '') <> '' OR coalesce(primary_email, '') <> '')::int AS any
      FROM companies`);
    console.log(`[emails] done. Companies ${t.companies}: any email ${t.any}, HR email ${t.hr}. Report: data/emails-report.json`);
  }
} finally {
  if (browserP) await browserP.then((b) => b.close()).catch(() => {});
  await closeDb();
}
