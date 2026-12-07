// Re-pick the resume for every job that has a description: the resume that has more of the
// posting's skills wins (ties go to the title's pick). Jobs without a description keep their
// title-based resume. Only changed rows are written; their fit is re-judged locally.
//   npm run jobs:rematch            -> apply
//   npm run jobs:rematch -- --dry   -> list what would change, save nothing
// The server also runs this on start, so this command is only needed to preview the changes.
import { closeDb } from './client.js';
import { loadResumeTexts } from '../services/resumes.js';
import { rematchResumes } from '../services/fit.js';

const dry = process.argv.includes('--dry');
await loadResumeTexts();
const r = await rematchResumes({ dry });
for (const c of r.changed) console.log(`#${c.id} ${c.title} (${c.company}): ${c.from} -> ${c.to}`);
console.log(`${r.checked} job(s) with a description checked, ${r.changed.length} ${dry ? 'would change' : 'changed'}.`);
await closeDb();
