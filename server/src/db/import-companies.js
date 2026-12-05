// Import a company list for one place from the terminal.
//   npm run companies:import -- <file.csv|file.xlsx> --city Islamabad [--area "Blue Area"] [--country Pakistan] [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { migrate, closeDb } from './client.js';
import { parseCompanyFile } from './importers.js';
import { importCompanies } from '../services/companyImport.js';

const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const VALUED = new Set(['--city', '--area', '--country']);
const file = args.find((a, i) => !a.startsWith('--') && !VALUED.has(args[i - 1]));
if (!file || !fs.existsSync(file)) {
  console.error('Usage: npm run companies:import -- <file.csv|file.xlsx> --city <City> [--area <Area>] [--country Pakistan] [--dry]');
  process.exit(1);
}

try {
  await migrate();
  const rows = await parseCompanyFile(fs.readFileSync(file), path.basename(file));
  const s = await importCompanies(rows, {
    country: opt('country'), city: opt('city'), area: opt('area'), dryRun: args.includes('--dry'), source: `import: ${path.basename(file)}`,
  });
  console.log(`${s.dryRun ? '[dry run] ' : ''}${s.rows} rows: ${s.added} new, ${s.alreadyListed} already listed, ${s.skipped} skipped, ${s.filledBlanks} existing filled in.`);
  for (const p of s.byPlace) console.log(`  ${p.place}: ${p.count}`);
  if (s.nonIt) console.log(`  ${s.nonIt} look non-IT by category and are left out of syncs.`);
  for (const a of s.samples.alreadyListed) console.log(`  already listed: ${a.name} = ${a.matched} (${a.place}, by ${a.by})`);
  if (!s.dryRun && s.added) console.log('Next: Sync Now for that city in the app (or npm run scrape) to find careers pages and roles.');
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await closeDb();
}
