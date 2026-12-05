import cron from 'node-cron';
import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { settings } from '../db/schema.js';
import { config } from '../config.js';
import { runScrape } from './run.js';

let task = null;

export function getSetting(key, fallback = null) {
  return db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? fallback;
}

export function setSetting(key, value) {
  db.insert(settings).values({ key, value: String(value) })
    .onConflictDoUpdate({ target: settings.key, set: { value: String(value) } }).run();
}

export const scheduleInfo = () => ({
  cron: getSetting('scrape_cron', config.scrape.cron),
  enabled: getSetting('scrape_enabled', 'true') === 'true',
  nextRun: task?.getNextRun?.()?.toISOString?.() || null,
});

/** (Re)start the cron job from saved settings. */
export function startScheduler() {
  if (task) {
    task.stop();
    task.destroy?.();
    task = null;
  }
  const { cron: expr, enabled } = scheduleInfo();
  if (!enabled) {
    console.log('[scheduler] automatic sync is disabled');
    return;
  }
  if (!cron.validate(expr)) {
    console.warn(`[scheduler] invalid cron "${expr}", automatic sync not scheduled`);
    return;
  }
  task = cron.schedule(expr, () => {
    runScrape({ trigger: 'cron' }).catch((e) => console.error('[scheduler] run failed', e));
  }, { noOverlap: true, name: 'career-sync' });
  console.log(`[scheduler] career sync scheduled: "${expr}"`);
}

export function updateSchedule({ cron: expr, enabled }) {
  if (expr != null) {
    if (!cron.validate(expr)) throw Object.assign(new Error(`Invalid cron expression: ${expr}`), { status: 400 });
    setSetting('scrape_cron', expr);
  }
  if (enabled != null) setSetting('scrape_enabled', Boolean(enabled));
  startScheduler();
  return scheduleInfo();
}
