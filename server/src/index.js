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

createApp().listen(config.port, config.host, () => {
  console.log(`career-hunts on http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`);
  if (config.host !== '127.0.0.1' && !config.appPassword) {
    console.warn('[security] Listening beyond localhost without APP_PASSWORD. Anyone who can reach this port can read your data.');
  }
});
