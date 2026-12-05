import { eq } from 'drizzle-orm';
import { db, nowIso } from '../db/client.js';
import { applications, jobs, APP_STATUSES } from '../db/schema.js';
import { ensureApplication } from '../studio/service.js';
import { logActivity } from './activity.js';
import { httpError } from '../routes/util.js';

/** Applies a patch to a job's application and records timeline events. */
export function updateApplication(jobId, body) {
  const app = ensureApplication(jobId);
  const patch = {};
  const ts = nowIso();

  if (body.status != null && body.status !== app.status) {
    if (!APP_STATUSES.includes(body.status)) throw httpError(400, `Invalid status ${body.status}`);
    patch.status = body.status;
    if (body.status !== 'Pending' && !app.appliedAt) patch.appliedAt = ts;
    logActivity({ jobId, applicationId: app.id, type: body.status === 'Applied' ? 'applied' : 'status_change', message: `Status ${app.status} → ${body.status}` });
  }
  if (body.emailSent != null && Boolean(body.emailSent) !== app.emailSent) {
    patch.emailSent = Boolean(body.emailSent);
    patch.emailSentAt = body.emailSent ? ts : null;
    logActivity({ jobId, applicationId: app.id, type: 'email_sent', message: body.emailSent ? 'Marked email as sent' : 'Marked email as not sent' });
  }
  if (body.notes != null && body.notes !== app.notes) patch.notes = body.notes;
  if (body.followUpDate !== undefined && body.followUpDate !== app.followUpDate) {
    patch.followUpDate = body.followUpDate || null;
    if (body.followUpDate) logActivity({ jobId, applicationId: app.id, type: 'follow_up', message: `Follow-up set for ${body.followUpDate}` });
  }
  if (body.recipientEmail !== undefined) patch.recipientEmail = body.recipientEmail || null;

  if (Object.keys(patch).length) {
    db.update(applications).set({ ...patch, updatedAt: ts }).where(eq(applications.id, app.id)).run();
    // Acting on a job means it has been seen.
    db.update(jobs).set({ isNew: false }).where(eq(jobs.id, jobId)).run();
  }
  return db.select().from(applications).where(eq(applications.id, app.id)).get();
}
