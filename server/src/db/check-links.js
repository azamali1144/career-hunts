// Check which jobs you probably can't apply to, and look up the websites of their companies.
//   npm run jobs:check-links            -> DNS-check company websites of active jobs, then print a summary
//   npm run jobs:check-links -- --no-dns -> summary only, from what is already known
// A website whose name doesn't resolve is saved as "Down (DNS: not found)" on the company, so the
// feed's "Can't apply" filter picks it up. Nothing is deleted: use the filter, select all, Delete.
import dns from 'node:dns/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pLimit from 'p-limit';
import { q, closeDb } from './client.js';
import { hostOf } from '../services/normalize.js';
import { healthSummary, queryJobs } from '../services/queries.js';
import { HEALTH_LABEL } from '../services/jobSource.js';

/** True when this machine can resolve well-known names (no internet or DNS = no verdicts). */
async function dnsWorks() {
  for (const h of ['cloudflare.com', 'google.com', 'microsoft.com']) {
    try { await dns.lookup(h); return true; } catch { /* try the next one */ }
  }
  return false;
}

export async function checkCompanySites({ log = console.log } = {}) {
  if (!(await dnsWorks())) {
    log('Skipped the website check: this computer cannot resolve well-known sites (no internet or DNS).');
    return { checked: 0, down: [], back: [], skipped: true };
  }
  const rows = await q(`SELECT DISTINCT c.id, c.name, c.website, c.website_status AS "websiteStatus"
    FROM companies c JOIN jobs j ON j.company_id = c.id AND j.is_active WHERE c.website IS NOT NULL`);
  const limit = pLimit(16);
  const failed = [];
  const ok = [];
  await Promise.all(rows.map((c) => limit(async () => {
    const host = hostOf(c.website);
    if (!host) return;
    try {
      await dns.lookup(host);
      ok.push(c);
    } catch (err) {
      if (['ENOTFOUND', 'ENODATA', 'ESERVFAIL'].includes(err.code)) failed.push({ ...c, host }); // else: network trouble, no verdict
    }
  })));
  // Behind a proxy or filtered DNS most names fail to resolve: don't mark half the list as down.
  if (failed.length > 5 && failed.length > rows.length / 2) {
    log(`Skipped saving: ${failed.length} of ${rows.length} websites didn't resolve, which looks like a DNS/proxy problem on this computer rather than dead sites.`);
    return { checked: rows.length, down: [], back: [], skipped: true };
  }
  const down = [];
  const back = [];
  for (const c of failed) {
    await q(`UPDATE companies SET website_status = 'Down (DNS: not found)', updated_at = now() WHERE id = $1`, [c.id]);
    down.push(`${c.name} (${c.host})`);
  }
  for (const c of ok) {
    if (!/^Down \(DNS/.test(c.websiteStatus || '')) continue;
    await q(`UPDATE companies SET website_status = 'Responds, not checked yet', updated_at = now() WHERE id = $1`, [c.id]);
    back.push(c.name);
  }
  log(`Checked ${rows.length} company website(s): ${down.length} don't resolve${back.length ? `, ${back.length} are back` : ''}.`);
  for (const d of down) log(`  down: ${d}`);
  return { checked: rows.length, down, back };
}

const isMain = Boolean(process.argv[1]) && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) {
  try {
    if (!process.argv.includes('--no-dns')) await checkCompanySites();
    const s = await healthSummary();
    console.log(`\n${s.total} active job(s) you probably can't apply to from their link:`);
    for (const [k, n] of Object.entries(s.byIssue)) console.log(`  ${HEALTH_LABEL[k] || k}: ${n}`);
    const rows = await queryJobs({ health: 'issues', sort: 'company' });
    const byCompany = new Map();
    for (const r of rows) byCompany.set(r.company, (byCompany.get(r.company) || 0) + 1);
    console.log('\nBy company (top 20):');
    for (const [name, n] of [...byCompany].sort((a, b) => b[1] - a[1]).slice(0, 20)) console.log(`  ${n}  ${name}`);
    console.log('\nIn the app: Job Feed -> "Can\'t apply" button, tick the header box, Delete. Deleted roles are never ingested again.');
  } finally {
    await closeDb();
  }
}
