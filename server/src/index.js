import { config } from './config.js';
import { migrate } from './db/client.js';
import { seedIfEmpty } from './db/seed.js';
import { syncResumes } from './services/resumes.js';
import { startScheduler } from './scraper/scheduler.js';
import { createApp } from './app.js';

try {
  await migrate();
} catch (e) {
  console.error(`[db] Could not connect to PostgreSQL (${e.message}).\n     Check DATABASE_URL in .env and that the database server is running. See README > Database.`);
  process.exit(1);
}
await seedIfEmpty().catch((e) => console.error('[seed] first-boot seed failed:', e.message));
await syncResumes().catch((e) => console.error('[resumes] could not read resumes:', e.message));
// Jobs with a description use the resume that matches it best (also fixes older rows). Runs in the background.
import('./services/fit.js').then(({ rematchResumes }) => rematchResumes({ log: console.log }))
  .catch((e) => console.error('[match] could not re-pick resumes:', e.message));
await startScheduler();

createApp().listen(config.port, config.host, () => {
  console.log(`career-hunts on http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`);
  if (config.host !== '127.0.0.1' && !config.appPassword) {
    console.warn('[security] Listening beyond localhost without APP_PASSWORD. Anyone who can reach this port can read your data.');
  }
});
