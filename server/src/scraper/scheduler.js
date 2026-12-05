import cron from 'node-cron';
import { getSetting, setSetting } from '../services/settingsStore.js';
import { config } from '../config.js';
import { runScrape } from './run.js';

let task = null;

export { getSetting, setSetting };

export const scheduleInfo = async () => ({
  cron: await getSetting('scrape_cron', config.scrape.cron),
  enabled: (await getSetting('scrape_enabled', 'true')) === 'true',
  nextRun: task?.getNextRun?.()?.toISOString?.() || null,
});

/** (Re)start the cron job from saved settings. */
export async function startScheduler() {
  if (task) {
    task.stop();
    task.destroy?.();
    task = null;
  }
  const { cron: expr, enabled } = await scheduleInfo();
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

export async function updateSchedule({ cron: expr, enabled }) {
  if (expr != null) {
    if (!cron.validate(expr)) throw Object.assign(new Error(`Invalid cron expression: ${expr}`), { status: 400 });
    await setSetting('scrape_cron', expr);
  }
  if (enabled != null) await setSetting('scrape_enabled', Boolean(enabled));
  await startScheduler();
  return scheduleInfo();
}
