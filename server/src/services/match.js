import { extractSkills, literalSpelling, skillDomain } from './keywords.js';
import { resumeTexts } from './resumes.js';

/**
 * Match percentage: the share of the job's skills (from its title, listed stack and description)
 * that the matched resume already has. For a "Both" job the better of the two resumes counts.
 * Returns { percent, resume, matched, missing, total } or { percent: null } when the posting
 * names no skills we recognise.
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
 * Tie-breaker when both resumes cover the same number of skills: what the description is about
 * (2+ AI skills -> AI, none -> SDE), else the title.
 */
export function preferredKind(job, skills) {
  if (!hasDescription(job)) return titleResume(job);
  const ai = skills.filter((s) => skillDomain(s) === 'ai').length;
  if (ai >= 2) return 'AI';
  if (ai === 0) return 'SDE';
  return titleResume(job);
}

/**
 * Best resume for a job that has a description: the one that has more of the posting's skills
 * (title + listed stack + description). Ties: see preferredKind. Null when the
 * job has no description, names no skills we know, or no resume is uploaded.
 */
export function bestByDescription(job, texts = resumeTexts()) {
  if (!hasDescription(job)) return null;
  const skills = extractSkills([job.title, job.techStack, job.jobDescriptionRaw].filter(Boolean).join('\n'));
  if (!skills.length) return null;
  const prefer = preferredKind(job, skills);
  let best = null;
  for (const kind of [prefer, prefer === 'AI' ? 'SDE' : 'AI']) {
    const have = resumeSkills(texts[kind]);
    if (!have.size) continue;
    const matched = skills.filter((s) => have.has(s));
    if (!best || matched.length > best.matched.length) best = { kind, matched, missing: skills.filter((s) => !have.has(s)), coverage: matched.length / skills.length };
  }
  return best;
}

const jobCache = new Map(); // `${id}|${updatedAt}|${resume}` -> result
const MAX_CACHE = 5000;

export function matchFor(job, texts = resumeTexts()) {
  const jd = [job.title, job.techStack, job.jobDescriptionRaw].filter(Boolean).join('\n');
  const skills = extractSkills(jd);
  if (!skills.length) return { percent: null, resume: null, matched: [], missing: [], total: 0 };
  // With a description, both resumes compete (ties go to the title's pick); without one, the
  // stored title-based choice is used.
  const prefer = preferredKind(job, skills);
  const kinds = hasDescription(job) ? [prefer, prefer === 'AI' ? 'SDE' : 'AI']
    : job.matchedResume === 'AI' ? ['AI'] : job.matchedResume === 'SDE' ? ['SDE'] : ['SDE', 'AI'];
  let best = null;
  for (const kind of kinds) {
    const have = resumeSkills(texts[kind]);
    if (!have.size) continue;
    const matched = skills.filter((s) => have.has(s));
    if (!best || matched.length > best.matched.length) best = { kind, matched };
  }
  if (!best) return { percent: null, resume: null, matched: [], missing: [], total: skills.length };
  const spell = (s) => literalSpelling(s, jd) || s;
  return {
    percent: Math.round((best.matched.length / skills.length) * 100),
    resume: best.kind,
    basis: hasDescription(job) ? 'description' : 'title',
    matched: best.matched.map(spell),
    missing: skills.filter((s) => !best.matched.includes(s)).map(spell),
    total: skills.length,
  };
}

/** Same as matchFor, remembered per job version so long lists stay fast. */
export function cachedMatch(job, texts = resumeTexts()) {
  const key = `${job.id}|${job.updatedAt}|${job.matchedResume}|${(texts.AI || '').length}|${(texts.SDE || '').length}`;
  if (!jobCache.has(key)) {
    if (jobCache.size > MAX_CACHE) jobCache.clear();
    jobCache.set(key, matchFor(job, texts));
  }
  return jobCache.get(key);
}
