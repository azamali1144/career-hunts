// One command for a finished city hunt: imports every company sheet (.xlsx/.csv) in the given
// folders first, then every <City>_Matching_Jobs.json (or .html when there is no .json) in them.
//   npm run import:all -- <folder>... [--dry]      (default: data/import/cities and data/import/jobs)
// Re-running is safe: companies already listed only get blank fields filled, and roles that are
// already saved, deleted or applied to are never added again.
import fs from 'node:fs';
import path from 'node:path';
import { migrate, closeDb } from './client.js';
import { parseCompanyFile } from './importers.js';
import { importCompanies } from '../services/companyImport.js';
import { importJobLists } from './import-jobs.js';
import { config, ROOT } from '../config.js';

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const inputs = args.filter((a) => !a.startsWith('--'));
const bases = [...new Set([process.env.INIT_CWD, ROOT, process.cwd()].filter(Boolean))];
const find = (p) => (path.isAbsolute(p) ? [p] : bases.map((b) => path.resolve(b, p))).find((x) => fs.existsSync(x));
const wanted = inputs.length ? inputs : [path.join(config.importDir, 'cities'), path.join(config.importDir, 'jobs')];

const sheets = [];
const lists = [];
for (const p of wanted) {
  const f = find(p);
  if (!f) { console.error(`Not found: ${p} (looked in ${bases.join(', ')})`); continue; }
  const names = fs.statSync(f).isDirectory() ? fs.readdirSync(f).sort().map((x) => path.join(f, x)) : [f];
  for (const n of names) {
    const b = path.basename(n);
    if (b.startsWith('~$')) continue;
    if (/\.(xlsx|csv)$/i.test(b)) sheets.push(n);
    else if (/_Matching_Jobs\.json$/i.test(b)) lists.push(n);
    else if (/_Matching_Jobs\.html?$/i.test(b) && !names.includes(n.replace(/\.html?$/i, '.json'))) lists.push(n);
  }
}
if (!sheets.length && !lists.length) {
  console.error('Nothing to import. Usage: npm run import:all -- <folder>... [--dry]');
  process.exit(1);
}

try {
  await migrate();
  console.log(`${sheets.length} company sheet(s), ${lists.length} job list(s)${dry ? ' (dry run, nothing is saved)' : ''}`);
  for (const file of sheets) {
    const rows = await parseCompanyFile(fs.readFileSync(file), path.basename(file));
    const s = await importCompanies(rows, { dryRun: dry, source: `import: ${path.basename(file)}` });
    console.log(`${path.basename(file)}: ${s.rows} rows, ${s.added} new, ${s.alreadyListed} already listed, ${s.skipped} skipped, ${s.filledBlanks} existing filled in.`);
    for (const c of s.byCity) console.log(`  ${c.place}: ${c.count} new`);
    if (s.nonIt) console.log(`  ${s.nonIt} look non-IT and are left out of syncs.`);
  }
  if (lists.length) {
    const t = await importJobLists(lists, { dry, log: (m) => { if (!/^ {2}skip /.test(m)) console.log(m); } });
    console.log(`Jobs${dry ? ' (dry run)' : ''}: ${t.jobsInserted} new roles, ${t.jobsExisting} already known, ${t.blocked} blocked, ${t.screenedOut} screened out, ${t.companiesCreated} new companies, ${t.noMatch} companies marked no roles`);
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await closeDb();
}
