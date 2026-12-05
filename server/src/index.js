import { config } from './config.js';
import { migrate } from './db/client.js';
import { seedIfEmpty } from './db/seed.js';
import { syncResumesFromDisk } from './services/resumes.js';
import { startScheduler } from './scraper/scheduler.js';
import { createApp } from './app.js';

migrate();
await seedIfEmpty().catch((e) => console.error('[seed] first-boot seed failed:', e.message));
await syncResumesFromDisk().catch((e) => console.error('[resumes] could not read resumes:', e.message));
startScheduler();

createApp().listen(config.port, () => {
  console.log(`career-hunts API on http://localhost:${config.port}`);
});
