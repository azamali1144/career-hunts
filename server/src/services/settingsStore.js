import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { settings } from '../db/schema.js';

/** Small key/value store in the settings table. */
export function getSetting(key, fallback = null) {
  return db.select().from(settings).where(eq(settings.key, key)).get()?.value ?? fallback;
}

export function setSetting(key, value) {
  db.insert(settings).values({ key, value: String(value) })
    .onConflictDoUpdate({ target: settings.key, set: { value: String(value) } }).run();
}
