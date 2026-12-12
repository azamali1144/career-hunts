import { extractSkills, literalSpelling, techFirst } from '../services/keywords.js';
import { claudeJson, withFallback } from '../services/ai.js';
import { resumeToText, jobText } from './tailor.js';
import { pickAchievements } from './coverLetter.js';
import { joinList, lowerFirst, titleCase, wordCount, yearsOfExperience, findBannedWords, shortRole } from './text.js';

export const EMAIL_MAX_WORDS = 110;

/** Checks the spec's tone rules. Returns a list of problems (empty = ok). */
export function lintEmail(body) {
  const problems = [];
  const words = wordCount(body.replace(/^(hi|hello|dear)[^\n]*\n/i, '').replace(/\n(thanks|thank you|regards|best)[\s\S]*$/i, ''));
  if (words > EMAIL_MAX_WORDS) problems.push(`${words} words (limit ${EMAIL_MAX_WORDS})`);
  const banned = findBannedWords(body);
  if (banned.length) problems.push(`banned words: ${banned.join(', ')}`);
  const paras = body.split(/\n\s*\n/).filter((p) => !/^(hi|hello|dear)\b/i.test(p.trim()) && !/^(thanks|thank you|regards|best)\b/i.test(p.trim()));
  if (paras.length > 3) problems.push(`${paras.length} paragraphs (limit 3)`);
  return problems;
}

/** Shortens an achievement bullet to a short clause for the email. */
function shortClause(text, maxWords = 18) {
  let t = lowerFirst(text).replace(/\s*\([^)]*\)/g, '');
  t = t.split(/,\s(?:ensuring|resulting|improving|enhancing|leading|reducing|increasing|boosting|while|supporting|automating|utilizing)/)[0];
  const w = t.split(/\s+/);
  return w.length > maxWords ? `${w.slice(0, maxWords).join(' ')}` : t;
}

export function emailLocal(resume, job, applicantName) {
  const text = resumeToText(resume);
  const jd = jobText(job);
  const have = new Set(extractSkills(text));
  const matched = techFirst(extractSkills(jd).filter((s) => have.has(s))).map((s) => literalSpelling(s, jd) || s);
  const years = yearsOfExperience(text) || 'several';
  const name = applicantName || titleCase(resume.name);
  const [top] = pickAchievements(resume, job, 1);
  const company = job.companyName || 'your';

  const role = shortRole(job.title, job.companyName);
  const subject = `Application for ${role} - ${name}`;
  const p1 = `I'm applying for the ${role} role at ${job.companyName || 'your company'}. I have ${years} years of experience building software${matched.length ? `, mostly with ${joinList(matched.slice(0, 3))}` : ''}.`;
  const p2 = [
    matched.length > 3 ? `I also work with ${joinList(matched.slice(3, 6))}, which I saw in your posting.` : `I have shipped and run production systems end to end.`,
    top ? `At ${top.org}, I ${shortClause(top.text)}.` : null,
  ].filter(Boolean).join(' ');
  const p3 = `My resume and cover letter are attached. I'm happy to have a quick chat whenever it suits you.`;
  const body = [`Hi ${company === 'your' ? 'there' : `${company} team`},`, p1, p2, p3, `Thanks,\n${name}`].join('\n\n');
  return { subject, body };
}

const EMAIL_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['subject', 'body'],
  properties: { subject: { type: 'string' }, body: { type: 'string' } },
};

export async function emailClaude(resume, job, applicantName) {
  const out = await claudeJson({
    task: 'email',
    jobId: job.id,
    system: [{
      type: 'text',
      text: `Write a short job application email.
Rules:
- Very simple, clear, everyday English. Sound like a real person. No corporate buzzwords.
- Never use: delve, testament, thrilled, esteemed, synergy, leverage, passionate, excited, cutting-edge, robust, seamless, "I hope this email finds you well".
- Under ${EMAIL_MAX_WORDS - 10} words in the body (excluding greeting and sign-off). Exactly 3 short paragraphs between "Hi <Company> team," and "Thanks,\\n<Name>".
  1. The exact role title and years of relevant experience.
  2. Two crisp sentences on the most relevant stack or project match. Only facts from the resume.
  3. Say the tailored resume and cover letter are attached, and that you are available for a quick chat.
- Subject: "Application for <Role> - <Name>". Use the short role given as Role (no team, location or company in it).`,
    }],
    user: `<job>\nCompany: ${job.companyName}\nTitle: ${job.title}\nRole: ${shortRole(job.title, job.companyName)}\n${jobText(job).slice(0, 6000)}\n</job>\n<resume>\n${resumeToText(resume)}\n</resume>\nName: ${applicantName || titleCase(resume.name)}`,
    schema: EMAIL_SCHEMA,
    maxTokens: 3000,
  });
  out.subject = `Application for ${shortRole(job.title, job.companyName)} - ${applicantName || titleCase(resume.name)}`;
  const problems = lintEmail(out.body);
  if (problems.length) throw new Error(`email failed tone check: ${problems.join('; ')}`);
  return out;
}

export async function generateEmail(resume, job, name) {
  const res = await withFallback(() => emailClaude(resume, job, name), () => emailLocal(resume, job, name), 'email');
  return { ...res, problems: lintEmail(res.body) };
}
