import { recheckJobs } from '../services/cleanup.js';
import { loadResumeTexts } from '../services/resumes.js';
import { closeDb } from './client.js';

// npm run jobs:recheck            -> remove roles that don't fit the resumes
// npm run jobs:recheck -- --dry   -> only list them
const dryRun = process.argv.includes('--dry') || process.argv.includes('--dry-run');
await loadResumeTexts();
const r = await recheckJobs({ dryRun });
for (const j of r.toRemove) console.log(`${dryRun ? 'would remove' : 'removed'}  #${j.id}  ${j.title}  (${j.company})  ${j.reason}`);
for (const j of r.keptBecauseActedOn) console.log(`kept (already acted on)  #${j.id}  ${j.title}  (${j.company})  ${j.reason}`);
for (const c of r.renamedCompanies) console.log(`renamed company "${c.from}" -> "${c.to}"`);
console.log(`${r.checked} roles checked, ${dryRun ? `${r.toRemove.length} would be removed` : `${r.removed} removed`}.`);
await closeDb();
