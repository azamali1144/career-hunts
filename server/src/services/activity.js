import { db } from '../db/client.js';
import { activity } from '../db/schema.js';

export function logActivity({ jobId = null, applicationId = null, type, message, meta = null }) {
  db.insert(activity)
    .values({ jobId, applicationId, type, message, meta: meta ? JSON.stringify(meta) : null })
    .run();
}
