import { extractSkills, countSkill, literalSpelling } from '../services/keywords.js';

/**
 * What a job is really about, most important first. Outreach email and cover letter lead with
 * these so a "Senior Software Engineer - Python" email talks about Python work, not whatever
 * stack happened to score highest on the resume.
 *
 * Weighting: skills in the job title dominate, then skills the description repeats or lists
 * under requirements, then the tech stack field; "nice to have" sections count less and soft
 * practices (Agile, Testing...) least. With no real description, the title implies the stack.
 */

const PRACTICES = new Set(['Team Leadership', 'Agile', 'Testing', 'Security', 'SaaS', 'System Design', 'Database Optimization']);

/** Language ecosystems that compete with each other for "what is this job built in". */
const ECOSYSTEM = {
  Python: 'python', Django: 'python', FastAPI: 'python', Flask: 'python',
  'Node.js': 'node', NestJS: 'node', 'Express.js': 'node', Loopback: 'node',
  PHP: 'php', Laravel: 'php',
  Go: 'go', Java: 'java', 'C#': 'dotnet', 'C++': 'cpp',
};
export const ecosystemOf = (skill) => ECOSYSTEM[skill] || null;

/** Stack a title implies when the posting has no usable description. */
const TITLE_IMPLIES = [
  [/\bpython\b|\bdjango\b|\bfastapi\b|\bflask\b/i, ['Python', 'Django', 'FastAPI', 'Flask', 'REST APIs']],
  [/\bnode(\.?js)?\b|\bnest(js)?\b|\bmern\b|\bmean\b|\bexpress\b/i, ['Node.js', 'JavaScript', 'TypeScript', 'Express.js', 'NestJS', 'MongoDB']],
  [/\bphp\b|\blaravel\b/i, ['PHP', 'Laravel', 'MySQL']],
  [/front[\s-]?end|\bui\b|\breact\b|\bnext\.?js\b|\bvue\b|\bangular\b/i, ['React', 'JavaScript', 'TypeScript', 'Next.js', 'HTML5', 'CSS3']],
  [/full[\s-]?stack/i, ['React', 'Node.js', 'JavaScript', 'TypeScript', 'REST APIs']],
  [/back[\s-]?end/i, ['REST APIs', 'Microservices', 'SQL', 'PostgreSQL']],
  [/\bai\b|\bml\b|machine learning|\bllm\b|gen(erative)?\s?ai|\bnlp\b|data scien/i, ['LLM', 'Generative AI', 'Python', 'RAG', 'Machine Learning']],
  [/devops|\bsre\b|\bcloud\b|platform engineer|infrastructure/i, ['AWS', 'Docker', 'Kubernetes', 'CI/CD', 'Terraform']],
  [/data engineer/i, ['Python', 'SQL', 'ETL', 'Airflow', 'Apache Spark']],
];

const HEADING = /^[\s•*#-]*([A-Za-z][A-Za-z /&'-]{2,60}):?\s*$/;
const BONUS = /nice[\s-]to[\s-]have|preferred|bonus|good[\s-]to[\s-]have|\bplus\b|desirable|optional|would be great/i;

/** Splits a description into the part that is required and the "nice to have" part. */
function splitRequired(desc) {
  const req = [];
  const bonus = [];
  let inBonus = false;
  for (const line of String(desc).split(/\r?\n/)) {
    const h = line.trim().length <= 70 && HEADING.exec(line);
    if (h) inBonus = BONUS.test(h[1]);
    (inBonus ? bonus : req).push(line);
  }
  return { req: req.join('\n'), bonus: bonus.join('\n') };
}

/** True when the posting has a real description to read (not just a title). */
export const hasDescription = (job) => String(job.jobDescriptionRaw || '').trim().length >= 200;

/**
 * [{ skill, weight, inTitle }] for the job, highest weight first.
 */
export function rankJobSkills(job) {
  const title = String(job.title || '');
  const desc = String(job.jobDescriptionRaw || '');
  const stack = String(job.techStack || '');
  const w = new Map();
  const add = (s, n) => w.set(s, (w.get(s) || 0) + n);

  const titleSkills = extractSkills(title);
  for (const s of titleSkills) add(s, 100);

  for (const s of extractSkills(stack)) add(s, 8);

  if (hasDescription(job)) {
    const { req, bonus } = splitRequired(desc);
    const lower = desc.toLowerCase();
    for (const s of extractSkills(desc)) {
      const r = Math.min(countSkill(s, req), 4);
      const b = Math.min(countSkill(s, bonus), 2);
      add(s, 10 * r + 4 * b);
      // Earlier mentions usually are the headline requirements.
      const first = lower.indexOf(s.toLowerCase());
      if (first >= 0 && first < lower.length / 3) add(s, 3);
    }
  } else {
    let i = 0;
    for (const [re, skills] of TITLE_IMPLIES) {
      if (!re.test(title)) continue;
      skills.forEach((s, k) => add(s, Math.max(30 - k * 4 - i, 6)));
      i += 2;
    }
  }

  const titleSet = new Set(titleSkills);
  return [...w.entries()]
    .map(([skill, weight]) => ({ skill, weight: PRACTICES.has(skill) ? weight * 0.4 : weight, inTitle: titleSet.has(skill) }))
    .filter((x) => x.weight > 0)
    .sort((a, b) => b.weight - a.weight);
}

/** Ecosystems the job is built in (e.g. {'python'}), from its top-ranked skills. */
export function jobEcosystems(ranked) {
  const top = ranked.filter((x) => ecosystemOf(x.skill));
  if (!top.length) return new Set();
  const best = top[0].weight;
  // Keep ecosystems that are close to the leader; a passing mention of PHP in a Python job doesn't count.
  return new Set(top.filter((x) => x.weight >= best * 0.5).map((x) => ecosystemOf(x.skill)));
}

/**
 * Relevance of one resume line to the job: weights of the job skills it shows, minus a penalty for
 * leading with a competing stack (a PHP/Node migration in a Python job).
 */
export function lineRelevance(text, ranked, ecos = jobEcosystems(ranked)) {
  const weights = new Map(ranked.map((x) => [x.skill, x.weight]));
  const skills = extractSkills(text);
  let score = 0;
  const hits = [];
  let offStack = 0;
  for (const s of skills) {
    if (weights.has(s)) { score += weights.get(s); hits.push(s); continue; }
    const e = ecosystemOf(s);
    if (e && ecos.size && !ecos.has(e)) offStack += 1;
  }
  const best = ranked[0]?.weight || 0;
  score -= offStack * Math.max(best * 0.6, 15);
  return { score, hits, offStack };
}

/**
 * Job skills the resume also has, most important to the job first, spelled the way the posting
 * spells them. `ranked` defaults to rankJobSkills(job).
 */
export function matchedFocus(resumeText, job, ranked = rankJobSkills(job)) {
  const have = new Set(extractSkills(resumeText));
  const jd = [job.title, job.techStack, job.jobDescriptionRaw].filter(Boolean).join('\n');
  return ranked.filter((x) => have.has(x.skill)).map((x) => ({ ...x, term: literalSpelling(x.skill, jd) || x.skill }));
}

/** "Python (title), Django, AWS, ..." for prompts: the job's key skills, most important first. */
export function focusLine(job, n = 10) {
  const ranked = rankJobSkills(job).slice(0, n);
  return ranked.length ? ranked.map((x) => (x.inTitle ? `${x.skill} (in title)` : x.skill)).join(', ') : 'none found; use the job title';
}
