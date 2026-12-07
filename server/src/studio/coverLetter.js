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

/** Current role and employer for the letter: Settings first, then the newest resume entry. */
export function currentPosition(resume, profile = {}) {
  const exp = resume.sections.find((s) => s.type === 'experience');
  const latest = exp?.entries?.[0] || {};
  return { role: profile.position || latest.role || '', company: profile.company || latest.org || '' };
}

const possessive = (n) => (/s$/i.test(n) ? `${n}'` : `${n}'s`);
const article = (w) => (/^[aeiou]/i.test(w || '') ? 'an' : 'a');
const asBullet = (t) => t.replace(/\s+/g, ' ').trim().replace(/[.;,]?$/, '.');

/**
 * `accepted` = missing JD keywords you accepted for the tailored resume; the letter may name
 * them alongside the skills the resume already shows.
 */
export function coverLetterLocal(resume, job, applicantName, profile = {}, accepted = []) {
  const text = resumeToText(resume);
  const jd = jobText(job);
  const have = new Set(extractSkills(text));
  const matched = techFirst(extractSkills(jd).filter((s) => have.has(s))).map((s) => literalSpelling(s, jd) || s);
  const seen = new Set(matched.map((x) => x.toLowerCase()));
  const extra = accepted.filter((k) => !seen.has(k.toLowerCase()));
  const years = yearsOfExperience(text);
  const company = job.companyName || 'your company';
  const title = job.title || 'this role';
  const ach = pickAchievements(resume, job, 3);
  const name = applicantName || titleCase(resume.name);
  const pos = currentPosition(resume, profile);

  const p1 = `In my search for a new challenge where I can apply my ${years ? `${years} years of ` : ''}experience across the full software development life cycle, including requirement analysis, design, development, and maintenance, I was pleased to find ${possessive(company)} opening for ${article(title)} ${title}. Eager to learn more about this opportunity, I have enclosed my CV for your review.`;
  const now = pos.role && pos.company ? `I currently work as ${article(pos.role)} ${pos.role} at ${pos.company}` : pos.company ? `I currently work at ${pos.company}` : 'Throughout my career I have built and shipped production software';
  const stack = (matched.length ? ` My hands-on experience with ${joinList(matched.slice(0, 5))} lines up directly with the core requirements of this role.` : '')
    + (extra.length ? ` I also work with ${joinList(extra.slice(0, 8))}, which this role calls for.` : '');
  const p2 = `As my career profile illustrates, I am well prepared to meet and exceed your expectations. ${now}, where I own features end to end, from requirements and system design through development, deployment, and maintenance.${stack} This work has taught me to deliver under tight deadlines with close attention to detail, accuracy, and clear communication across teams. If given the opportunity, I will bring the same commitment to ${company} and help accelerate the achievement of your immediate and long-range goals.`;
  const p3 = ach.length ? `Further, I would bring the following strengths to your team:\n${ach.map((a) => `• ${asBullet(a.text)}`).join('\n')}` : '';
  const p4 = `In me, you will gain a diligent, goal-oriented professional with the agility, dedication, and focus required to succeed as ${article(title)} ${title}. I would welcome the opportunity to meet in person and discuss this opening in detail. I am also available to travel and relocate if the role requires it.`;
  const p5 = 'Thank you for your consideration. I look forward to hearing from you.';
  return { text: ['Dear Hiring Manager,', p1, p2, p3, p4, p5, `Sincerely,\n${name}\nEnclosure`].filter(Boolean).join('\n\n') };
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
      text: `Write a formal cover letter body (300-380 words) in plain, clear English. The page template already prints the candidate's name, address, phone, email and the recipient block, so do not include those and do not include a date.
Structure, with a blank line between parts:
1. "Dear Hiring Manager,"
2. Opening: the search for a new challenge, years of experience across the software development life cycle, and that they were pleased to find <Company>'s opening for <Job title>; CV enclosed for review.
3. Career paragraph: they currently work as <current role> at <current employer>; connect their real experience to the job's main requirements.
4. The line "Further, I would bring the following strengths to your team:" followed by exactly 3 lines, each starting with "• ", each a concrete achievement from the resume (keep its real numbers) that matches the job.
5. Closing paragraph: what the team gains, the wish to meet and discuss the opening, and "I am also available to travel and relocate if the role requires it."
6. "Thank you for your consideration. I look forward to hearing from you."
7. "Sincerely," then the candidate's name, then "Enclosure", each on its own line.
Rules: never invent experience, employers, numbers or skills; only use the resume and the confirmed skills. Confirmed skills are skills the candidate confirmed they have although the resume doesn't list them: mention each of them once, naturally, in the career paragraph, without tying them to a specific employer, project or number. Avoid these words unless quoting the resume: delve, testament, thrilled, esteemed, synergy, leverage, passionate, cutting-edge, robust, seamless. No markdown.`,
    }],
    user: `<job>\nCompany: ${job.companyName}\nTitle: ${job.title}\n${jobText(job).slice(0, 8000)}\n</job>\n<resume>\n${resumeText}\n</resume>\nCandidate name: ${name}\nCurrent role: ${pos.role || 'see resume'}\nCurrent employer: ${pos.company || 'see resume'}\nConfirmed skills: ${accepted.join(', ') || 'none'}`,
    schema: CL_SCHEMA,
    maxTokens: 6000,
  });
  const allowed = new Set(findBannedWords(resumeText));
  const banned = findBannedWords(out.letter).filter((w) => !allowed.has(w));
  if (banned.length) throw new Error(`letter used banned words: ${banned.join(', ')}`);
  return { text: out.letter.trim() };
}

export const generateCoverLetter = (resume, job, name, profile, accepted = []) => withFallback(() => coverLetterClaude(resume, job, name, profile, accepted), () => coverLetterLocal(resume, job, name, profile, accepted), 'cover-letter');
