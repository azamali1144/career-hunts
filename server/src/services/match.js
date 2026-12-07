import { extractSkills } from './keywords.js';
import { resumeTexts } from './resumes.js';
import { jobKeywords, resumeHas, isAiKeyword } from './jdKeywords.js';

/**
 * Match percentage: the share of the job's ATS keywords (Claude's list when the job has one,
 * else the skill dictionary over its title, stack and description) that the chosen resume has.
 * Returns { percent, resume, basis, keywordSource, matched, missing, total } or
 * { percent: null } when the posting names no skills we recognise.
 */
const resumeSkillCache = new Map(); // resume text -> Set(skills)
const resumeSkills = (text) => {
  if (!text) return new Set();
  if (!resumeSkillCache.has(text)) {
    if (resumeSkillCache.size > 8) resumeSkillCache.clear();
    resumeSkillCache.set(text, new Set(extractSkills(text)));
  }
  return resumeSkillCache.get(text);
};

/** A description shorter than this is treated as missing (same limit as jobs:enrich). */
export const MIN_DESCRIPTION = 200;
export const hasDescription = (job) => String(job?.jobDescriptionRaw || '').trim().length >= MIN_DESCRIPTION;

const AI_TITLE = /\b(ai|ml|machine learning|llm|genai|generative|nlp|data scien(ce|tist)|deep learning|computer vision|agentic|prompt)\b/i;
/** Resume suggested by the job title alone (used when there is no description, and to break ties). */
export const titleResume = (job) => (AI_TITLE.test(job?.title || '') ? 'AI' : 'SDE');

/**
 * Tie-breaker when both resumes cover the same number of keywords: what the description is about
 * (2+ AI keywords -> AI, none -> SDE), else the title.
 */
export function preferredKind(job, keywords) {
  if (!hasDescription(job)) return titleResume(job);
  const ai = keywords.filter(isAiKeyword).length;
  if (ai >= 2) return 'AI';
  if (ai === 0) return 'SDE';
  return titleResume(job);
}

function score(kind, keywords, texts) {
  const text = texts[kind];
  if (!text) return null;
  const set = resumeSkills(text);
  const matched = keywords.filter((k) => resumeHas(k, text, set));
  return { kind, matched, missing: keywords.filter((k) => !matched.includes(k)), coverage: keywords.length ? matched.length / keywords.length : 0 };
}

function pick(kinds, keywords, texts) {
  let best = null;
  for (const kind of kinds) {
    const s = score(kind, keywords, texts);
    if (s && (!best || s.matched.length > best.matched.length)) best = s;
  }
  return best;
}

const other = (k) => (k === 'AI' ? 'SDE' : 'AI');

/**
 * Best resume for a job that has a description: the one that has more of its keywords.
 * Ties: see preferredKind. Null when the job has no description, names no keywords we know,
 * or no resume is uploaded.
 */
export function bestByDescription(job, texts = resumeTexts()) {
  if (!hasDescription(job)) return null;
  const { keywords } = jobKeywords(job);
  if (!keywords.length) return null;
  const prefer = preferredKind(job, keywords);
  return pick([prefer, other(prefer)], keywords, texts);
}

const jobCache = new Map(); // `${id}|${updatedAt}|${resume}` -> result
const MAX_CACHE = 5000;

export function matchFor(job, texts = resumeTexts()) {
  const { keywords, source } = jobKeywords(job);
  if (!keywords.length) return { percent: null, resume: null, matched: [], missing: [], total: 0, keywordSource: source };
  // With a description, both resumes compete (ties: preferredKind); without one, the stored
  // title-based choice is used.
  const prefer = preferredKind(job, keywords);
  const kinds = hasDescription(job) ? [prefer, other(prefer)]
    : job.matchedResume === 'AI' ? ['AI'] : job.matchedResume === 'SDE' ? ['SDE'] : ['SDE', 'AI'];
  const best = pick(kinds, keywords, texts);
  if (!best) return { percent: null, resume: null, matched: [], missing: [], total: keywords.length, keywordSource: source };
  return {
    percent: Math.round(best.coverage * 100),
    resume: best.kind,
    basis: hasDescription(job) ? 'description' : 'title',
    keywordSource: source,
    matched: best.matched.map((k) => k.term),
    missing: best.missing.map((k) => k.term),
    total: keywords.length,
  };
}

/** Same as matchFor, remembered per job version so long lists stay fast. */
export function cachedMatch(job, texts = resumeTexts()) {
  const key = `${job.id}|${job.updatedAt}|${job.matchedResume}|${job.aiKeywordsHash || ''}|${(texts.AI || '').length}|${(texts.SDE || '').length}`;
  if (!jobCache.has(key)) {
    if (jobCache.size > MAX_CACHE) jobCache.clear();
    jobCache.set(key, matchFor(job, texts));
  }
  return jobCache.get(key);
}
