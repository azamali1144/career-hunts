import { extractSkills, literalSpelling } from './keywords.js';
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

const jobCache = new Map(); // `${id}|${updatedAt}|${resume}` -> result
const MAX_CACHE = 5000;

export function matchFor(job, texts = resumeTexts()) {
  const jd = [job.title, job.techStack, job.jobDescriptionRaw].filter(Boolean).join('\n');
  const skills = extractSkills(jd);
  if (!skills.length) return { percent: null, resume: null, matched: [], missing: [], total: 0 };
  const kinds = job.matchedResume === 'AI' ? ['AI'] : job.matchedResume === 'SDE' ? ['SDE'] : ['SDE', 'AI'];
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
