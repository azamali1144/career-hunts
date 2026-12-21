import { rankJobSkills, matchedFocus, hasDescription, focusLine } from './jdFocus.js';
import { claudeJson, withFallback } from '../services/ai.js';
import { resumeToText, jobText } from './tailor.js';
import { pickAchievements } from './coverLetter.js';
import { joinList, lowerFirst, titleCase, wordCount, yearsOfExperience, findBannedWords, shortRole } from './text.js';

export const EMAIL_MAX_WORDS = 110;

const PRACTICE_SKILLS = new Set(['Team Leadership', 'Agile', 'Testing', 'Security', 'SaaS', 'System Design', 'Database Optimization']);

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
  const ranked = rankJobSkills(job);
  const focus = matchedFocus(text, job, ranked);
  const tech = focus.filter((x) => !PRACTICE_SKILLS.has(x.skill));
  const lead = (tech.length ? tech : focus).map((x) => x.term);
  const years = yearsOfExperience(text) || 'several';
  const name = applicantName || titleCase(resume.name);
  const company = job.companyName || 'your';
  const posted = hasDescription(job);

  // Only use an achievement that shows the job's main stack and isn't mostly about a competing one.
  const core = new Set(focus.slice(0, 3).map((x) => x.skill));
  const [top] = pickAchievements(resume, job, 5).filter((a) => a.score > 0 && a.hits.some((h) => core.has(h)));

  const role = shortRole(job.title, job.companyName);
  const subject = `Application for ${role} - ${name}`;
  const p1 = `I'm applying for the ${role} role at ${job.companyName || 'your company'}. I have ${years} years of experience building software${lead.length ? `, mostly with ${joinList(lead.slice(0, 3))}` : ''}.`;
  const more = lead.slice(3, 6);
  const p2 = [
    more.length ? `I also work with ${joinList(more)}, which ${posted ? 'I saw in your posting' : 'this role needs'}.` : null,
    top ? `At ${top.org}, I ${shortClause(top.text)}.` : lead.length ? `I have built and run production ${joinList(lead.slice(0, 2))} systems end to end.` : `I have shipped and run production systems end to end.`,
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
  1. The exact role title and years of relevant experience, naming the job's main requirements first (see <focus>).
  2. Two crisp sentences on the resume project or work that best matches the job's main requirements. Only facts from the resume.
- Lead with what the job is about. <focus> lists the job's key skills, most important first (the job title's stack comes first). If the title names a language or framework (e.g. "Python"), the email must open with the candidate's experience in it and the project you pick must use it.
- Never lead with, or pick a project built on, a stack the job doesn't ask for (e.g. a PHP or Node.js project for a Python role). If the resume has no project in the main stack, say the candidate works with it, without inventing a project.
- If the posting has no description, work out the likely requirements from the job title.
  3. Say the tailored resume and cover letter are attached, and that you are available for a quick chat.
- Subject: "Application for <Role> - <Name>". Use the short role given as Role (no team, location or company in it).`,
    }],
    user: `<job>\nCompany: ${job.companyName}\nTitle: ${job.title}\nRole: ${shortRole(job.title, job.companyName)}\n${hasDescription(job) ? jobText(job).slice(0, 6000) : '(no job description; infer the requirements from the title)'}\n</job>\n<focus>${focusLine(job)}</focus>\n<resume>\n${resumeToText(resume)}\n</resume>\nName: ${applicantName || titleCase(resume.name)}`,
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
