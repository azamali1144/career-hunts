import { eq } from 'drizzle-orm';
import { db, one, nowIso } from '../db/client.js';
import { applications, jobs, APP_STATUSES, hasApplied } from '../db/schema.js';
import { ensureApplication } from '../studio/service.js';
import { logActivity } from './activity.js';
import { httpError } from '../routes/util.js';
import { blockAppliedJob } from './cleanup.js';

/** Applies a patch to a job's application and records timeline events. */
export async function updateApplication(jobId, body) {
  const app = await ensureApplication(jobId);
  const patch = {};
  const ts = nowIso();
  const events = [];

  if (body.status != null && body.status !== app.status) {
    if (!APP_STATUSES.includes(body.status)) throw httpError(400, `Invalid status ${body.status}`);
    patch.status = body.status;
    // Your own labels (Hold, Ignore, ...) are not an application, so they don't set an applied date.
    if (hasApplied(body.status) && !app.appliedAt) patch.appliedAt = ts;
    events.push({ type: body.status === 'Applied' ? 'applied' : 'status_change', message: `Status ${app.status} → ${body.status}` });
  }
  if (body.emailSent != null && Boolean(body.emailSent) !== app.emailSent) {
    patch.emailSent = Boolean(body.emailSent);
    patch.emailSentAt = body.emailSent ? ts : null;
    events.push({ type: 'email_sent', message: body.emailSent ? 'Marked email as sent' : 'Marked email as not sent' });
  }
  if (body.notes != null && body.notes !== app.notes) patch.notes = body.notes;
  if (body.followUpDate !== undefined && (body.followUpDate || null) !== app.followUpDate) {
    patch.followUpDate = body.followUpDate || null;
    if (body.followUpDate) events.push({ type: 'follow_up', message: `Follow-up set for ${body.followUpDate}` });
  }
  if (body.recipientEmail !== undefined) patch.recipientEmail = body.recipientEmail || null;

  if (Object.keys(patch).length) {
    await db.update(applications).set({ ...patch, updatedAt: ts }).where(eq(applications.id, app.id));
    // Acting on a job means it has been seen.
    await db.update(jobs).set({ isNew: false }).where(eq(jobs.id, jobId));
  }
  for (const e of events) await logActivity({ jobId, applicationId: app.id, ...e });
  // Once acted on, the role can never be ingested again as a new job.
  if ((patch.status && patch.status !== 'Pending') || patch.emailSent) await blockAppliedJob(jobId);
  return one(db.select().from(applications).where(eq(applications.id, app.id)));
}
