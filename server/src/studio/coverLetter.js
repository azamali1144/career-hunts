import { extractSkills, literalSpelling, techFirst } from '../services/keywords.js';
import { claudeJson, withFallback } from '../services/ai.js';
import { resumeToText, jobText } from './tailor.js';
import { joinList, lowerFirst, titleCase, yearsOfExperience, findBannedWords } from './text.js';

/** Best achievement bullets for this job: relevant skills first, then ones with numbers. */
export function pickAchievements(resume, job, n = 3) {
  const jdSkills = extractSkills(jobText(job));
  const out = [];
  for (const s of resume.sections) {
    if (s.type !== 'experience') continue;
    for (const e of s.entries) {
      for (const b of e.blocks) {
        if (b.type !== 'bullets') continue;
        for (const text of b.items) {
          const hits = extractSkills(text).filter((k) => jdSkills.includes(k));
          const score = hits.length * 10 + (/\d+%|\d+[kKmM]\+?|\bmillions?\b/.test(text) ? 4 : 0) + (text.length < 220 ? 1 : 0);
          out.push({ org: e.org?.split(',')[0], text, hits, score });
        }
      }
    }
  }
  out.sort((a, b) => b.score - a.score);
  const seenOrg = new Map();
  const picked = [];
  for (const a of out) {
    if ((seenOrg.get(a.org) || 0) >= 2) continue;
    seenOrg.set(a.org, (seenOrg.get(a.org) || 0) + 1);
    picked.push(a);
    if (picked.length === n) break;
  }
  return picked;
}

export function coverLetterLocal(resume, job, applicantName) {
  const text = resumeToText(resume);
  const jd = jobText(job);
  const have = new Set(extractSkills(text));
  const matched = techFirst(extractSkills(jd).filter((s) => have.has(s))).map((s) => literalSpelling(s, jd) || s);
  const years = yearsOfExperience(text);
  const headline = resume.headlines?.[0] ? titleCase(resume.headlines[0]).replace(/\bAi\b/g, 'AI').replace(/\bMl\b/g, 'ML') : 'software engineer';
  const company = job.companyName || 'your team';
  const ach = pickAchievements(resume, job, 3);
  const name = applicantName || titleCase(resume.name);

  const p1 = `I am applying for the ${job.title} role at ${company}. I am a ${headline.toLowerCase().replace(/\bai\b/g, 'AI').replace(/\bml\b/g, 'ML')}${years ? ` with ${years} years of experience` : ''}${matched.length ? `, and most of my recent work has been with ${joinList(matched.slice(0, 4))}` : ''}.`;
  const lines = ach.map((a) => `At ${a.org || 'a previous role'}, I ${lowerFirst(a.text)}.`);
  const p2 = lines.length ? `A few things I have done that match what you need:\n\n${lines.join('\n')}` : '';
  const p3 = matched.length
    ? `Your posting asks for ${joinList(matched.slice(0, 6))}. I use these in production today, so I can start contributing quickly without a long ramp-up.`
    : `I am comfortable picking up new stacks quickly and I care about shipping reliable software.`;
  const p4 = `My tailored resume is attached. I would be glad to talk about how I can help ${company}. Thank you for your time.`;
  return { text: [`Dear Hiring Team at ${company},`, p1, p2, p3, p4, `Sincerely,\n${name}`].filter(Boolean).join('\n\n') };
}

const CL_SCHEMA = { type: 'object', additionalProperties: false, required: ['letter'], properties: { letter: { type: 'string' } } };

export async function coverLetterClaude(resume, job, applicantName) {
  const out = await claudeJson({
    system: [{
      type: 'text',
      text: `Write a concise, high-impact cover letter (220-300 words) in plain, clear English.
- Greeting "Dear Hiring Team at <Company>," and sign off "Sincerely," then the candidate's name.
- Connect 2-3 concrete achievements from the resume (keep their real numbers) directly to the job's tech stack.
- Never invent experience, employers, numbers or skills. Only use the resume.
- Banned words: delve, testament, thrilled, esteemed, synergy, leverage, passionate, cutting-edge, robust, seamless.
- Separate paragraphs with a blank line. No markdown.`,
    }],
    user: `<job>\nCompany: ${job.companyName}\nTitle: ${job.title}\n${jobText(job).slice(0, 8000)}\n</job>\n<resume>\n${resumeToText(resume)}\n</resume>\nCandidate name: ${applicantName || titleCase(resume.name)}`,
    schema: CL_SCHEMA,
    maxTokens: 6000,
    effort: 'medium',
  });
  const banned = findBannedWords(out.letter);
  if (banned.length) throw new Error(`letter used banned words: ${banned.join(', ')}`);
  return { text: out.letter.trim() };
}

export const generateCoverLetter = (resume, job, name) => withFallback(() => coverLetterClaude(resume, job, name), () => coverLetterLocal(resume, job, name), 'cover-letter');
