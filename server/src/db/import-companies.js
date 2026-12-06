// Import company lists from the terminal. Give files and/or folders (every .xlsx/.csv inside is read).
//   npm run companies:import -- [<file-or-folder>...]   (default: data/import/cities)
//   npm run companies:import -- <file-or-folder>... [--city Islamabad] [--area "Blue Area"] [--country Pakistan] [--dry]
// Without --city, each row's City column is used (the five Pakistan city sheets carry Country, City and Area).
import fs from 'node:fs';
import path from 'node:path';
import { migrate, closeDb } from './client.js';
import { parseCompanyFile } from './importers.js';
import { importCompanies } from '../services/companyImport.js';
import { config, ROOT } from '../config.js';

const args = process.argv.slice(2);
const VALUED = new Set(['--city', '--area', '--country']);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const inputs = args.filter((a, i) => !a.startsWith('--') && !VALUED.has(args[i - 1]));
// npm runs workspace scripts inside server/, so a relative path is tried from where you typed the
// command (INIT_CWD), then the repository root, then server/. No path at all means data/import/cities.
const bases = [...new Set([process.env.INIT_CWD, ROOT, process.cwd()].filter(Boolean))];
const resolve = (p) => (path.isAbsolute(p) ? [p] : bases.map((b) => path.resolve(b, p))).find((x) => fs.existsSync(x));
const wanted = inputs.length ? inputs : [path.join(config.importDir, 'cities')];
const missing = [];
const files = wanted.flatMap((p) => {
  const found = resolve(p);
  if (!found) { missing.push(p); return []; }
  if (fs.statSync(found).isDirectory()) {
    const list = fs.readdirSync(found).filter((f) => /\.(xlsx|csv)$/i.test(f) && !f.startsWith('~$')).sort().map((f) => path.join(found, f));
    if (!list.length) missing.push(`${found} (no .xlsx or .csv files inside)`);
    return list;
  }
  return [found];
});
if (missing.length) {
  for (const m of missing) console.error(`Not found: ${m}${path.isAbsolute(m) ? '' : ` (looked in ${bases.join(', ')})`}`);
}
if (!files.length) {
  console.error('Usage: npm run companies:import -- [<file.xlsx|file.csv|folder>...] [--city <City>] [--area <Area>] [--country Pakistan] [--dry]');
  console.error(`With no path it reads ${path.join(config.importDir, 'cities')}.`);
  process.exit(1);
}

try {
  await migrate();
  const dry = args.includes('--dry');
  for (const file of files) {
    const rows = await parseCompanyFile(fs.readFileSync(file), path.basename(file));
    const s = await importCompanies(rows, {
      country: opt('country'), city: opt('city'), area: opt('area'), dryRun: dry, source: `import: ${path.basename(file)}`,
    });
    console.log(`\n${dry ? '[dry run] ' : ''}${path.basename(file)}: ${s.rows} rows, ${s.added} new, ${s.alreadyListed} already listed, ${s.skipped} skipped, ${s.filledBlanks} existing filled in.`);
    for (const c of s.byCity) console.log(`  ${c.place}: ${c.count} new`);
    if (s.onLinkedIn) console.log(`  ${s.onLinkedIn} post jobs only on LinkedIn (link kept, not synced).`);
    if (s.nonIt) console.log(`  ${s.nonIt} look non-IT and are left out of syncs.`);
    for (const a of s.samples.alreadyListed.slice(0, 5)) console.log(`  already listed: ${a.name} = ${a.matched} (${a.place}, same ${a.by})`);
  }
  if (!dry) console.log('\nNext: pick a city in the app and press Sync Now (or npm run scrape) to read their careers pages.');
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await closeDb();
}
