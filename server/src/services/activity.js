import { db } from '../db/client.js';
import { activity } from '../db/schema.js';

export async function logActivity({ jobId = null, applicationId = null, type, message, meta = null }, tx = db) {
  await tx.insert(activity).values({ jobId, applicationId, type, message, meta: meta ? JSON.stringify(meta) : null });
}
