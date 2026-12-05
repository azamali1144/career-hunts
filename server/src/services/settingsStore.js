import { eq } from 'drizzle-orm';
import { db, one } from '../db/client.js';
import { settings } from '../db/schema.js';

/** Small key/value store in the settings table. */
export async function getSetting(key, fallback = null) {
  return (await one(db.select().from(settings).where(eq(settings.key, key))))?.value ?? fallback;
}

export async function setSetting(key, value) {
  await db.insert(settings).values({ key, value: String(value) })
    .onConflictDoUpdate({ target: settings.key, set: { value: String(value) } });
}
