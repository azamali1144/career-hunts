import { extractSkills, skillDomain } from './keywords.js';
import { claudeJson, withFallback, aiEnabled } from './ai.js';
import { resumeTexts, RESUME_LABEL } from './resumes.js';
import { screenJob } from './screen.js';
import { bestByDescription, hasDescription } from './match.js';
import { ensureKeywords } from './jdKeywords.js';

const TECH_TITLE = /\b(engineer|developer|architect|devops|sre|full[ -]?stack|back[ -]?end|front[ -]?end|programmer|software|data|ai|ml|machine learning|llm|cto|head of engineering|technical lead|tech lead|team lead|platform|cloud|solutions?)\b/i;
const NON_TECH = /\b(sales|recruit(er|ment)|talent acquisition|hr\b|human resources|marketing|seo|ppc|content writer|accountant|finance|admin(istrative)? (officer|assistant)|receptionist|call cent(er|re)|customer support|bpo|graphic designer|ui\/ux|ux|designer|video editor|business development|bdm|coordinator|office boy|driver)\b/i;
const QA_ONLY = /\b(qa|sqa|quality assurance|tester|sdet|test engineer)\b/i;
const JUNIOR = /\b(junior|jr\.?|intern(ship)?|trainee|fresh(er)?|graduate|entry[- ]level|associate)\b/i;
const AI_TITLE = /\b(ai|ml|machine learning|llm|genai|generative|nlp|data scien(ce|tist)|deep learning|computer vision|agentic|prompt)\b/i;

/** Local, deterministic fit engine (no API). Never claims a skill the resume does not list. */
export function evaluateFitLocal(job, texts = resumeTexts()) {
  const title = job.title || '';
  const jd = [title, job.techStack, job.jobDescriptionRaw].filter(Boolean).join('\n');
  const caveats = [];
  const screen = screenJob(job, texts);
  if (!screen.ok) return { matchedResume: null, fitScore: null, fitReasoning: screen.reason };

  if (NON_TECH.test(title) && !TECH_TITLE.test(title.replace(NON_TECH, ''))) {
    return { matchedResume: null, fitScore: null, fitReasoning: 'Not an engineering role.' };
  }
  if (QA_ONLY.test(title) && !/\bdeveloper\b/i.test(title)) {
    return { matchedResume: null, fitScore: null, fitReasoning: 'QA/test role; neither resume targets QA.' };
  }
  if (JUNIOR.test(title)) {
    return { matchedResume: null, fitScore: null, fitReasoning: 'Junior/intern level; both resumes are 10+ years senior.' };
  }
  if (!TECH_TITLE.test(title) && !extractSkills(jd).length) {
    return { matchedResume: null, fitScore: null, fitReasoning: 'Could not identify an engineering role from the posting.' };
  }

  const jdSkills = extractSkills(jd);
  const score = {};
  for (const kind of ['AI', 'SDE']) {
    const have = new Set(extractSkills(texts[kind] || ''));
    const matched = jdSkills.filter((s) => have.has(s));
    score[kind] = { matched, missing: jdSkills.filter((s) => !have.has(s)), coverage: jdSkills.length ? matched.length / jdSkills.length : 0, hasResume: Boolean(texts[kind]) };
  }
  const aiSkillCount = jdSkills.filter((s) => skillDomain(s) === 'ai').length;
  const aiRole = AI_TITLE.test(title) || aiSkillCount >= 2;
  const sdeSkillCount = jdSkills.filter((s) => skillDomain(s) !== 'ai').length;

  // With a description, the resume that has more of its skills wins (ties: the title's pick).
  // Without one, the title and listed stack decide, as before.
  const byDesc = bestByDescription(job, texts);
  let matchedResume;
  if (byDesc) matchedResume = byDesc.kind;
  else if (aiRole && sdeSkillCount >= 3 && score.SDE.coverage >= 0.5) matchedResume = 'Both';
  else if (aiRole) matchedResume = 'AI';
  else if (score.AI.coverage > score.SDE.coverage + 0.25 && score.AI.hasResume) matchedResume = 'AI';
  else matchedResume = 'SDE';

  const best = matchedResume === 'Both'
    ? (score.AI.coverage >= score.SDE.coverage ? score.AI : score.SDE)
    : score[matchedResume];

  const senior = /\b(senior|sr\.?|lead|principal|staff|architect|head|manager|cto)\b/i.test(title);
  let fitScore;
  if (!jdSkills.length) {
    fitScore = senior ? 'Good' : 'Partial';
    caveats.push('stack not specified in the posting');
  } else if (best.coverage >= 0.6 && senior) fitScore = 'Strong';
  else if (best.coverage >= 0.6 || (best.coverage >= 0.4 && senior)) fitScore = 'Good';
  else fitScore = 'Partial';

  const loc = String(job.location || '');
  if (loc && !/pakistan|islamabad|rawalpindi|lahore|karachi|remote/i.test(loc)) caveats.push(`location ${loc}`);
  const yrs = jd.match(/(\d{1,2})\s*\+?\s*(?:-\s*\d{1,2}\s*)?(?:years|yrs)/i);
  if (yrs && Number(yrs[1]) > 12) caveats.push(`asks for ${yrs[1]}+ years`);
  if (/pkr\s*\d{1,2}k|\b(10|15|20)k\s*(pkr|rs)/i.test(jd)) caveats.push('low listed pay');
  if (best.missing.length) caveats.push(`gaps: ${best.missing.slice(0, 4).join(', ')}`);
  if (!best.hasResume) caveats.push('resume not uploaded yet, score is title-based');

  const label = matchedResume === 'Both' ? 'both resumes' : `the ${RESUME_LABEL[matchedResume]}`;
  const why = best.matched.length
    ? `Matches ${label} on ${best.matched.slice(0, 6).join(', ')}${best.matched.length > 6 ? ` (+${best.matched.length - 6} more)` : ''}.`
    : `Engineering role routed to ${label}.`;
  return {
    matchedResume,
    fitScore,
    fitReasoning: caveats.length ? `${why} Caveats: ${caveats.join('; ')}.` : why,
  };
}

const FIT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['matched_resume', 'fit_score', 'fit_reasoning'],
  properties: {
    matched_resume: { type: 'string', enum: ['AI', 'SDE', 'Both', 'None'] },
    fit_score: { type: 'string', enum: ['Strong', 'Good', 'Partial', 'None'] },
    fit_reasoning: { type: 'string' },
  },
};

/** System prompt (resumes first so they are cached) and user text for the fit judgment. */
export function fitPrompt(job, texts = resumeTexts()) {
  const system = [
    {
      type: 'text',
      text: `You screen job postings for one candidate who has two resumes.
AI resume (for AI/ML, LLM, agentic and data roles):
<ai_resume>
${texts.AI || '(not provided)'}
</ai_resume>
SDE resume (for senior backend/full-stack/cloud roles):
<sde_resume>
${texts.SDE || '(not provided)'}
</sde_resume>`,
      cache_control: { type: 'ephemeral' },
    },
    {
      type: 'text',
      text: `Decide whether the role suits the candidate and which resume fits: "AI", "SDE", "Both" (AI role that also needs the SDE stack) or "None" (non-engineering, junior/intern, QA/testing, IT/admin/support, project or product management, or no real overlap).
Answer "None" when the role is built on a language or platform that neither resume lists (for example Java, C#/.NET, Ruby on Rails, C/C++, Rust, Kotlin, Swift/iOS, Android, Flutter, Salesforce, SAP, Microsoft Dynamics), even if it is senior.
When the message names a "Resume to use", judge the fit against that resume (answer it as matched_resume) unless the answer is "None".
fit_score: "Strong" (senior level and most of the stack is on the resume), "Good" (solid overlap, some gaps), "Partial" (relevant but notable gaps), "None" when matched_resume is "None".
fit_reasoning: one or two plain sentences, under 45 words: the overlapping skills, then caveats (pay band, location, seniority, stack gaps). Only cite skills that actually appear in the resume.`,
    },
  ];
  const byDesc = bestByDescription(job, texts);
  const user = `Company: ${job.companyName || ''}
Title: ${job.title}
Location: ${job.location || 'n/a'}
Stack: ${job.techStack || 'n/a'}
${byDesc ? `Resume to use: ${byDesc.kind} (it has more of the posting's keywords)\n` : ''}Description:
${(job.jobDescriptionRaw || '').slice(0, 12000) || 'n/a'}`;
  return { system, user, schema: FIT_SCHEMA, maxTokens: 4000 };
}

/**
 * Turn Claude's answer into the stored fit. A job with a description always keeps the resume
 * that has more of its keywords (the user's rule), whatever Claude picked.
 */
export function resolveFit(job, out, texts = resumeTexts()) {
  if (out.matched_resume === 'None') return { matchedResume: null, fitScore: null, fitReasoning: out.fit_reasoning };
  const byDesc = hasDescription(job) ? bestByDescription(job, texts) : null;
  return {
    matchedResume: byDesc ? byDesc.kind : out.matched_resume,
    fitScore: out.fit_score === 'None' ? 'Partial' : out.fit_score,
    fitReasoning: out.fit_reasoning,
  };
}

export async function evaluateFitClaude(job, texts = resumeTexts()) {
  const out = await claudeJson({ task: 'fit', jobId: job.id, ...fitPrompt(job, texts) });
  return resolveFit(job, out, texts);
}

export const fitEngineLabel = (fit) => (fit.engine === 'claude' ? `claude:${fit.model}` : 'local');

/**
 * Judge a job: screen, then Claude (Sonnet) or the local engine. With Claude on and a description,
 * the ATS keywords are read first (Haiku) so the resume choice and match % use them; they are
 * returned as aiKeywords/aiKeywordsHash for the caller to store (saved directly when job.id is set).
 */
export async function evaluateFit(job) {
  const texts = resumeTexts();
  const screen = screenJob(job, texts);
  if (!screen.ok) return { matchedResume: null, fitScore: null, fitReasoning: screen.reason, fitEngine: 'local' };
  const kw = await ensureKeywords(job, { save: Boolean(job.id) });
  const withKw = { ...job, ...kw };
  const fit = await withFallback(() => evaluateFitClaude(withKw, texts), () => evaluateFitLocal(withKw, texts), 'fit');
  return { ...fit, ...kw, fitEngine: fitEngineLabel(fit) };
}

/**
 * Re-pick the resume for every job that has a description (the one matching more of its skills).
 * Only rows whose resume changes are touched; their fit and reasoning are re-judged locally.
 * Jobs without a description keep their title-based resume. Idempotent.
 */
export async function rematchResumes({ dry = false, ids = null, log = () => {} } = {}) {
  const { q, nowIso } = await import('../db/client.js');
  const texts = resumeTexts();
  const out = { checked: 0, changed: [] };
  if (!texts.AI && !texts.SDE) return out;
  const rows = await q(`SELECT j.id, j.title, j.location, j.tech_stack AS "techStack", j.job_description_raw AS "jobDescriptionRaw",
      j.ai_keywords AS "aiKeywords", j.ai_keywords_hash AS "aiKeywordsHash",
      j.matched_resume AS "matchedResume", j.fit_score AS "fitScore", c.name AS "companyName"
    FROM jobs j JOIN companies c ON c.id = j.company_id
    WHERE length(trim(coalesce(j.job_description_raw, ''))) >= 200 AND ($1::int[] IS NULL OR j.id = ANY($1::int[]))`, [ids?.length ? ids : null]);
  for (const job of rows) {
    out.checked += 1;
    const best = bestByDescription(job, texts);
    if (!best || best.kind === job.matchedResume) continue;
    // Claude (when on) re-judges the fit for the new resume; otherwise the local engine.
    const fit = aiEnabled() && !dry ? await evaluateFit(job) : { ...evaluateFitLocal(job, texts), fitEngine: 'local' };
    if (!fit.matchedResume) continue; // never hide a role here
    out.changed.push({ id: job.id, title: job.title, company: job.companyName, from: `${job.matchedResume || '-'}/${job.fitScore || '-'}`, to: `${fit.matchedResume}/${fit.fitScore}` });
    if (!dry) {
      await q('UPDATE jobs SET matched_resume = $1, fit_score = $2, fit_reasoning = $3, fit_engine = $4, updated_at = $5 WHERE id = $6',
        [fit.matchedResume, fit.fitScore, fit.fitReasoning, fit.fitEngine || 'local', nowIso(), job.id]);
    }
  }
  if (out.changed.length) log(`[match] ${dry ? 'would re-pick' : 're-picked'} the resume for ${out.changed.length} of ${out.checked} job(s) with a description`);
  return out;
}
