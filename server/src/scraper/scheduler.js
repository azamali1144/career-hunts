import cron from 'node-cron';
import { getSetting, setSetting } from '../services/settingsStore.js';
import { config } from '../config.js';
import { runScrape } from './run.js';

let task = null;

export { getSetting, setSetting };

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
