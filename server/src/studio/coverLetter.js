import { claudeJson, withFallback } from '../services/ai.js';
import { resumeToText, jobText } from './tailor.js';
import { rankJobSkills, jobEcosystems, lineRelevance, matchedFocus, focusLine } from './jdFocus.js';
import { joinList, lowerFirst, titleCase, yearsOfExperience, findBannedWords } from './text.js';

/** Best achievement bullets for this job: relevant skills first, then ones with numbers. */
export function pickAchievements(resume, job, n = 3) {
  const ranked = rankJobSkills(job);
  const ecos = jobEcosystems(ranked);
  const out = [];
  for (const s of resume.sections) {
    if (s.type !== 'experience') continue;
    for (const e of s.entries) {
      for (const b of e.blocks) {
        if (b.type !== 'bullets') continue;
        for (const text of b.items) {
          const rel = lineRelevance(text, ranked, ecos);
          const score = rel.score + (/\d+%|\d+[kKmM]\+?|\bmillions?\b/.test(text) ? 4 : 0) + (text.length < 220 ? 1 : 0);
          out.push({ org: e.org?.split(',')[0], text, hits: rel.hits, offStack: rel.offStack, score });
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

/** Current role and employer for the letter: Settings first, then the newest resume entry. */
export function currentPosition(resume, profile = {}) {
  const exp = resume.sections.find((s) => s.type === 'experience');
  const latest = exp?.entries?.[0] || {};
  return { role: profile.position || latest.role || '', company: profile.company || latest.org || '' };
}

const article = (w) => (/^[aeiou]/i.test(w || '') ? 'an' : 'a');

/** "Senior Architect - (Contractual)" -> "Senior Architect (Contractual)"; trims stray separators. */
export const cleanTitle = (t = '') => String(t).replace(/\s*[-–|]\s*\(/g, ' (').replace(/\s+/g, ' ').replace(/[\s\-–|,]+$/, '').trim();

/** One achievement as a short bullet: whole if it is brief, else cut at a clause break near 28 words. */
export function shortBullet(t, max = 28) {
  const words = String(t).replace(/\s+/g, ' ').trim().replace(/[.;,]+$/, '').split(' ');
  if (words.length <= max + 4) return `${words.join(' ')}.`;
  const head = words.slice(0, max).join(' ');
  const cut = Math.max(head.lastIndexOf(', '), head.lastIndexOf('; '), head.lastIndexOf(' and '));
  const out = cut > head.length * 0.5 ? head.slice(0, cut) : head;
  return `${out.replace(/[\s,;:-]+(and|with|for|to|of|the|a|an|by|in|on)?$/i, '')}.`;
}

/**
 * A short, precise letter (about 170-220 words) in the user's layout: greeting, one paragraph
 * tying their current role and matching skills to the job, three short achievement bullets,
 * a two-line close and the sign-off. The PDF template prints the header and sender block.
 * `accepted` = missing JD keywords you accepted for the tailored resume; the letter may name
 * them alongside the skills the resume already shows.
 */
export function coverLetterLocal(resume, job, applicantName, profile = {}, accepted = []) {
  const text = resumeToText(resume);
  const matched = matchedFocus(text, job).map((x) => x.term);
  const seen = new Set(matched.map((x) => x.toLowerCase()));
  const extra = accepted.filter((k) => !seen.has(k.toLowerCase()));
  const years = yearsOfExperience(text);
  const company = job.companyName || 'your company';
  const title = cleanTitle(job.title) || 'this role';
  const ach = pickAchievements(resume, job, 3);
  const name = applicantName || titleCase(resume.name);
  const pos = currentPosition(resume, profile);

  const now = pos.role && pos.company ? ` and currently work as ${article(pos.role)} ${pos.role} at ${pos.company}` : pos.company ? ` and currently work at ${pos.company}` : '';
  const exp = `I bring ${years ? `${years} years of ` : ''}experience delivering production software end to end${now}.`;
  const fit = matched.length
    ? ` My hands-on work with ${joinList(matched.slice(0, 4))} matches the core of what this role asks for${extra.length ? `, and I also work with ${joinList(extra.slice(0, 5))}` : ''}.`
    : extra.length ? ` I also work with ${joinList(extra.slice(0, 5))}, which this role calls for.` : '';
  const own = ' I own features from requirements and system design through deployment, and I care about clean, maintainable code and clear communication with the team.';
  const p1 = `I am writing to apply for the ${title} position at ${company}. ${exp}${fit}${own}`;
  const p2 = ach.length ? `A few results that are relevant to this role:\n${ach.map((a) => `• ${shortBullet(a.text)}`).join('\n')}` : '';
  const p3 = `I would welcome a short conversation about how I can contribute to ${company}. I am available to travel or relocate if the role requires it. Thank you for your time and consideration.`;
  return { text: ['Dear Hiring Manager,', p1, p2, p3, `Sincerely,\n${name}\nEnclosure`].filter(Boolean).join('\n\n') };
}

const CL_SCHEMA = { type: 'object', additionalProperties: false, required: ['letter'], properties: { letter: { type: 'string' } } };

export async function coverLetterClaude(resume, job, applicantName, profile = {}, accepted = []) {
  const name = applicantName || titleCase(resume.name);
  const pos = currentPosition(resume, profile);
  const resumeText = resumeToText(resume);
  const out = await claudeJson({
    task: 'cover-letter',
    jobId: job.id,
    system: [{
      type: 'text',
      text: `Write a short, precise formal cover letter body (170-220 words, never more than 240) in plain, clear English. Every sentence must be specific to this job; no filler or generic praise. The page template already prints the candidate's name, address, phone, email and the sender block, so do not include those and do not include a date.
Structure, with a blank line between parts:
1. "Dear Hiring Manager,"
2. One paragraph (60-80 words): applying for <Job title> at <Company>; years of experience; they currently work as <current role> at <current employer>; name the 3-4 job requirements their real experience covers best.
3. The line "A few results that are relevant to this role:" followed by exactly 3 lines, each starting with "• ", each one concrete achievement from the resume that matches the job, at most 25 words, keeping its real numbers.
4. A closing of two or three short sentences: the wish to discuss how they can contribute to <Company>, "I am available to travel or relocate if the role requires it.", and thanks.
5. "Sincerely," then the candidate's name, then "Enclosure", each on its own line.
Lead with what the job is about: <focus> lists the job's key skills, most important first. Name the job's main stack first in the career paragraph, and pick results that use it; never lead with, or pick results built on, a stack the job doesn't ask for (e.g. PHP or Node.js work for a Python role) while results in the main stack exist. If the posting has no description, infer the requirements from the job title.
Rules: never invent experience, employers, numbers or skills; only use the resume and the confirmed skills. Confirmed skills are skills the candidate confirmed they have although the resume doesn't list them: mention each of them once, naturally, in the career paragraph, without tying them to a specific employer, project or number. Avoid these words unless quoting the resume: delve, testament, thrilled, esteemed, synergy, leverage, passionate, cutting-edge, robust, seamless. No markdown.`,
    }],
    user: `<job>\nCompany: ${job.companyName}\nTitle: ${job.title}\n${jobText(job).slice(0, 8000)}\n</job>\n<focus>${focusLine(job)}</focus>\n<resume>\n${resumeText}\n</resume>\nCandidate name: ${name}\nCurrent role: ${pos.role || 'see resume'}\nCurrent employer: ${pos.company || 'see resume'}\nConfirmed skills: ${accepted.join(', ') || 'none'}`,
    schema: CL_SCHEMA,
    maxTokens: 6000,
  });
  const allowed = new Set(findBannedWords(resumeText));
  const banned = findBannedWords(out.letter).filter((w) => !allowed.has(w));
  if (banned.length) throw new Error(`letter used banned words: ${banned.join(', ')}`);
  return { text: out.letter.trim() };
}

export const generateCoverLetter = (resume, job, name, profile, accepted = []) => withFallback(() => coverLetterClaude(resume, job, name, profile, accepted), () => coverLetterLocal(resume, job, name, profile, accepted), 'cover-letter');
