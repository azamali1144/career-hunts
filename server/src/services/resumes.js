import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { db, one } from '../db/client.js';
import { resumes } from '../db/schema.js';
import { config } from '../config.js';
import { extractPdfLines } from './resumeText.js';

export const RESUME_KINDS = { AI: 'ai.pdf', SDE: 'sde.pdf' };
/** Bump when extractPdfLines output changes so stored resumes are re-read. */
export const PARSE_VERSION = 2;
export const RESUME_LABEL = { AI: 'AI/ML resume', SDE: 'Senior SDE resume' };

// Resume texts are read on every fit check, so keep them in memory (refreshed on upload).
const textCache = { AI: '', SDE: '' };

/** Store a base resume PDF (the bytes themselves) and its extracted lines in the database. */
export async function saveResume(kind, data, fileName) {
  if (!RESUME_KINDS[kind]) throw new Error(`Unknown resume kind ${kind}`);
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const lines = await extractPdfLines(buf);
  const rawText = lines.map((l) => l.text).join('\n');
  const row = { kind, fileName: fileName || RESUME_KINDS[kind], data: buf, rawText, parsedJson: JSON.stringify({ v: PARSE_VERSION, lines }) };
  await db.insert(resumes).values(row).onConflictDoUpdate({ target: resumes.kind, set: { ...row, uploadedAt: new Date().toISOString() } });
  textCache[kind] = rawText;
  return getResume(kind);
}

export async function getResume(kind) {
  const row = await one(db.select({
    kind: resumes.kind, fileName: resumes.fileName, rawText: resumes.rawText, parsedJson: resumes.parsedJson, uploadedAt: resumes.uploadedAt,
  }).from(resumes).where(eq(resumes.kind, kind)));
  if (!row) return null;
  return { ...row, parsed: JSON.parse(row.parsedJson) };
}

export async function getResumeFile(kind) {
  return one(db.select({ fileName: resumes.fileName, data: resumes.data }).from(resumes).where(eq(resumes.kind, kind)));
}

export function listResumes() {
  return db.select({ kind: resumes.kind, fileName: resumes.fileName, uploadedAt: resumes.uploadedAt }).from(resumes);
}

/**
 * On start: re-read stored resumes whose extraction is out of date, and import ai.pdf / sde.pdf from
 * data/resumes once if the database has none yet (a convenience for first setup; the file is not
 * used afterwards).
 */
export async function syncResumes() {
  for (const [kind, file] of Object.entries(RESUME_KINDS)) {
    const row = await getResume(kind);
    if (row && row.parsed.v !== PARSE_VERSION) {
      const f = await getResumeFile(kind);
      await saveResume(kind, f.data, f.fileName);
      continue;
    }
    if (!row) {
      const p = path.join(config.resumesDir, file);
      if (fs.existsSync(p)) await saveResume(kind, fs.readFileSync(p), file);
    }
  }
  await loadResumeTexts();
}

export async function loadResumeTexts() {
  const rows = await db.select({ kind: resumes.kind, rawText: resumes.rawText }).from(resumes);
  textCache.AI = '';
  textCache.SDE = '';
  for (const r of rows) textCache[r.kind] = r.rawText;
  return textCache;
}

export function resumeTexts() {
  return { ...textCache };
}
