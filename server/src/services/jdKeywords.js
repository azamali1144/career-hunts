import crypto from 'node:crypto';
import { extractSkills, literalSpelling, skillDomain } from './keywords.js';
import { aiEnabled, claudeJson } from './ai.js';

/**
 * ATS keywords of a job. With Claude: the skills, tools and methods the posting actually asks for,
 * read from its description (saved per job as ai_keywords). Without: the built-in skill dictionary.
 * Each keyword: { term (the posting's spelling), skill (canonical dictionary name or null), required }.
 */

const MIN_DESCRIPTION = 200;
const MAX_KEYWORDS = 30;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const jdText = (job) => [job.title, job.techStack, job.jobDescriptionRaw].filter(Boolean).join('\n');
export const keywordsHash = (job) => crypto.createHash('sha1').update(jdText(job)).digest('hex').slice(0, 16);
export const canUseClaudeKeywords = (job) => String(job?.jobDescriptionRaw || '').trim().length >= MIN_DESCRIPTION;

/** Literal, case-insensitive whole-word match ("Go" stays case-sensitive). */
export function hasTerm(text, term) {
  const t = String(term || '').trim();
  if (!t) return false;
  const flags = /^[A-Z]{2,4}$|^Go$/.test(t) ? '' : 'i';
  return new RegExp(`(?<![A-Za-z0-9])${escapeRe(t)}(?![A-Za-z0-9+#])`, flags).test(String(text || ''));
}

export const KEYWORD_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['keywords'],
  properties: {
    keywords: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['term', 'required'],
        properties: { term: { type: 'string' }, required: { type: 'boolean' } },
      },
    },
  },
};

export const KEYWORD_SYSTEM = [{
  type: 'text',
  text: `You extract the ATS keywords from a job posting: the concrete skills an applicant tracking system would search a resume for.
Include: programming languages, frameworks, libraries, databases, cloud services, tools, platforms, protocols, AI/ML techniques, architectures and named methodologies (for example "microservices", "RAG", "CI/CD", "Scrum").
Exclude: soft skills (communication, teamwork, ownership), generic words (software, development, experience, systems, solutions), degrees, years of experience, company and product names of the employer, benefits.
Write each term exactly as it is spelled in the posting, as a short noun phrase (1-4 words). No duplicates or near-duplicates; at most ${MAX_KEYWORDS}.
required = true when the posting asks for it (requirements, must-have, responsibilities); false when it is a plus/nice-to-have.`,
}];

export const keywordUser = (job) => `Job title: ${job.title}\n${job.techStack ? `Listed stack: ${job.techStack}\n` : ''}Posting:\n${String(job.jobDescriptionRaw || '').slice(0, 12000)}`;

/** Keep only terms that really appear in the posting, deduped, capped. */
export function cleanKeywords(list, job) {
  const text = jdText(job);
  const seen = new Set();
  const out = [];
  for (const k of list || []) {
    const term = String(k.term || '').trim().replace(/\s+/g, ' ');
    if (!term || term.length > 40 || !hasTerm(text, term)) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ term, required: k.required !== false });
    if (out.length >= MAX_KEYWORDS) break;
  }
  return out;
}

/** Ask Claude (Haiku) for the keywords of one job. Returns the cleaned list. */
export async function extractKeywordsClaude(job) {
  const out = await claudeJson({ task: 'keywords', jobId: job.id, system: KEYWORD_SYSTEM, user: keywordUser(job), schema: KEYWORD_SCHEMA, maxTokens: 3000 });
  return cleanKeywords(out.keywords, job);
}

/** Saved Claude keywords are current when the title/stack/description haven't changed since. */
export const hasFreshKeywords = (job) => Array.isArray(job.aiKeywords) && job.aiKeywords.length > 0 && job.aiKeywordsHash === keywordsHash(job);

/**
 * Make sure a job with a description has Claude keywords (when Claude is on). Saves them on the
 * job and returns the updated fields; returns {} when nothing was done. Never throws.
 */
export async function ensureKeywords(job, { save = true } = {}) {
  if (!aiEnabled() || !canUseClaudeKeywords(job) || hasFreshKeywords(job)) return {};
  try {
    const aiKeywords = await extractKeywordsClaude(job);
    if (!aiKeywords.length) return {};
    const patch = { aiKeywords, aiKeywordsHash: keywordsHash(job) };
    if (save && job.id) {
      const { q, nowIso } = await import('../db/client.js');
      await q('UPDATE jobs SET ai_keywords = $1, ai_keywords_hash = $2, updated_at = $3 WHERE id = $4', [JSON.stringify(aiKeywords), patch.aiKeywordsHash, nowIso(), job.id]);
    }
    return patch;
  } catch (err) {
    console.warn(`[keywords] Claude keyword extraction failed for job ${job.id ?? job.title}: ${err.message}`);
    return {};
  }
}

/**
 * The job's keywords for matching. Claude's list when present (plus any dictionary skill it
 * missed); otherwise the dictionary skills found in the title, stack and description.
 */
export function jobKeywords(job) {
  const text = jdText(job);
  const dict = extractSkills(text).map((s) => ({ term: literalSpelling(s, text) || s, skill: s, required: true }));
  if (!Array.isArray(job.aiKeywords) || !job.aiKeywords.length) return { source: 'dictionary', keywords: dict };
  const keywords = [];
  const covered = new Set();
  for (const k of job.aiKeywords) {
    const skill = extractSkills(k.term)[0] || null;
    if (skill && covered.has(skill)) continue; // "Node.js" and "NodeJS" listed twice
    if (skill) covered.add(skill);
    keywords.push({ term: k.term, skill, required: k.required !== false });
  }
  for (const d of dict) if (!covered.has(d.skill) && !keywords.some((k) => k.term.toLowerCase() === d.term.toLowerCase())) keywords.push(d);
  return { source: 'claude', keywords };
}

/** Does a resume have this keyword: the same skill under any spelling, or the exact term. */
export const resumeHas = (kw, resumeText, resumeSkillSet) => Boolean((kw.skill && resumeSkillSet.has(kw.skill)) || hasTerm(resumeText, kw.term));

export const isAiKeyword = (kw) => Boolean(kw.skill && skillDomain(kw.skill) === 'ai');
