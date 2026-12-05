import { migrate } from '../db/client.js';
import { runScrape, scrapeEvents } from './run.js';

migrate();
scrapeEvents.on('event', (e) => {
  if (e.type === 'company') {
    const tag = e.error ? `ERROR ${e.error}` : `${e.found} listed, ${e.newJobs.length} new`;
    console.log(`[${e.state.done}/${e.state.total}] ${e.company} (${e.ats || '-'}): ${tag}`);
    for (const j of e.newJobs) console.log(`    NEW  ${j.title}  [${j.resume}/${j.fit}]`);
  }
});
const ids = process.argv.slice(2).map(Number).filter(Boolean);
const res = await runScrape({ trigger: 'cli', companyIds: ids.length ? ids : null });
console.log(res);
process.exit(0);
