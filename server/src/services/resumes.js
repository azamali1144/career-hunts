import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { db } from '../db/client.js';
import { resumes } from '../db/schema.js';
import { config } from '../config.js';
import { extractPdfLines } from './resumeText.js';

export const RESUME_KINDS = { AI: 'ai.pdf', SDE: 'sde.pdf' };
/** Bump when extractPdfLines output changes so stored resumes are re-read. */
export const PARSE_VERSION = 2;
export const RESUME_LABEL = { AI: 'AI/ML resume', SDE: 'Senior SDE resume' };

/** Store a base resume PDF (copied into data/resumes) and cache its extracted lines. */
export async function saveResume(kind, sourcePath, originalName) {
  if (!RESUME_KINDS[kind]) throw new Error(`Unknown resume kind ${kind}`);
  const target = path.join(config.resumesDir, RESUME_KINDS[kind]);
  if (path.resolve(sourcePath) !== path.resolve(target)) fs.copyFileSync(sourcePath, target);
  const lines = await extractPdfLines(target);
  const rawText = lines.map((l) => l.text).join('\n');
  const row = { kind, fileName: originalName || path.basename(sourcePath), filePath: target, rawText, parsedJson: JSON.stringify({ v: PARSE_VERSION, lines }) };
  db.insert(resumes).values(row).onConflictDoUpdate({ target: resumes.kind, set: { ...row, uploadedAt: new Date().toISOString() } }).run();
  return getResume(kind);
}

export function getResume(kind) {
  const row = db.select().from(resumes).where(eq(resumes.kind, kind)).get();
  if (!row) return null;
  return { ...row, parsed: JSON.parse(row.parsedJson) };
}

export function listResumes() {
  return db.select({ kind: resumes.kind, fileName: resumes.fileName, uploadedAt: resumes.uploadedAt }).from(resumes).all();
}

/** Pick up resumes dropped into data/resumes (ai.pdf / sde.pdf) that are not in the DB yet. */
export async function syncResumesFromDisk() {
  for (const [kind, file] of Object.entries(RESUME_KINDS)) {
    const p = path.join(config.resumesDir, file);
    if (!fs.existsSync(p)) continue;
    const row = getResume(kind);
    const mtime = fs.statSync(p).mtime.toISOString();
    if (!row || row.uploadedAt < mtime || row.parsed.v !== PARSE_VERSION) await saveResume(kind, p, row?.fileName || file);
  }
}

export function resumeTexts() {
  return { AI: getResume('AI')?.rawText || '', SDE: getResume('SDE')?.rawText || '' };
}
