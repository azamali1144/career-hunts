import { extractSkills } from '../services/keywords.js';
import { hasTerm } from '../services/jdKeywords.js';

/**
 * Puts the job's keywords inside the resume sections recruiters and ATS parsers weigh most:
 * a "Technologies:" line under each role, and the matching group of the skills section.
 * Bullets and paragraphs are never touched.
 */

const splitItems = (text) => text.split(/,(?![^()]*\))/).map((x) => x.trim()).filter(Boolean);
const orgKey = (org) => String(org || '').split(',')[0].toLowerCase().replace(/[^a-z0-9]/g, '');
const isTech = (b) => b.type === 'para' && b.role === 'tech';
const blockText = (b) => [b.text, ...(b.items || [])].filter(Boolean).join('\n');
const experienceEntries = (r) => r.sections.filter((s) => s.type === 'experience').flatMap((s) => s.entries);

/** "testing" -> "Testing"; anything with its own capitals ("scikit-LLM", "CI/CD") stays as the posting has it. */
export const displayTerm = (t) => (t === t.toLowerCase() ? t.charAt(0).toUpperCase() + t.slice(1) : t);

/** A job-title word ("Data Scientist") is not a technology; list the skill it stands for. */
const techTerm = (kw) => (kw.skill && /(scientist|engineer|developer|lead)$/i.test(kw.term) ? kw.skill : displayTerm(kw.term));

/** Same name apart from dots, spaces and case ("Node.js" / "NodeJS"), not just a related product ("EKS" / "Kubernetes"). */
const sameName = (a, b) => a.toLowerCase().replace(/[^a-z0-9+#]/g, '') === b.toLowerCase().replace(/[^a-z0-9+#]/g, '');

/** Text that counts as evidence of a skill; A/B testing says nothing about software testing. */
const evidence = (blocks) => blocks.map(blockText).join('\n').replace(/A\/B testing/gi, '');

const shows = (text, skills, kw) => (kw.skill && skills.includes(kw.skill)) || hasTerm(text, kw.term);

/** One entry split at its project titles, so a keyword lands on the project that used it. */
function segments(entry) {
  const out = [[]];
  for (const b of entry.blocks) {
    if (b.type === 'label' && b.role === 'project') out.push([]);
    out[out.length - 1].push(b);
  }
  return out.filter((s) => s.length).map((blocks) => {
    const text = evidence(blocks);
    return { tech: blocks.find(isTech), text, skills: extractSkills(text) };
  });
}

/** Write keywords on a "Technologies: a, b, c." line; another spelling of the same name is replaced. */
function addToTech(block, kws) {
  const at = block.text.indexOf(':') + 1;
  const dot = /\.\s*$/.test(block.text) ? '.' : '';
  const items = splitItems(block.text.slice(at).replace(/\.\s*$/, ''));
  for (const kw of kws) {
    const term = techTerm(kw);
    if (items.some((it) => hasTerm(it, term))) continue;
    const same = items.findIndex((it) => sameName(it.replace(/^and\s+/i, ''), term));
    if (same >= 0) items[same] = term;
    else {
      if (items.length) items[items.length - 1] = items[items.length - 1].replace(/^and\s+/i, '');
      items.push(term);
    }
  }
  block.text = `${block.text.slice(0, at)} ${items.join(', ')}${dot}`;
}

function addToEntry(entry, kws, segment) {
  if (!kws.length) return;
  let tech = segment?.tech || entry.blocks.find(isTech);
  if (!tech) {
    tech = { type: 'para', role: 'tech', text: 'Technologies:' };
    entry.blocks.push(tech); // last, so the positions of the other blocks don't move
  }
  addToTech(tech, kws);
}

/**
 * Put every keyword under Professional Experience: on each role (or project) that already shows
 * the skill; else on the role where the other base resume shows it; else on the current role.
 * Returns the keywords that had no role to back them, and the role they went to.
 */
export function placeInExperience(resume, keywords, otherBase = null) {
  const entries = experienceEntries(resume);
  if (!entries.length || !keywords.length) return { unbacked: [], org: '' };
  const current = entries.find((e) => /present|current|now/i.test(e.dates || '')) || entries[0];
  const others = otherBase ? experienceEntries(otherBase).map((e) => {
    const text = evidence(e.blocks);
    return { org: orgKey(e.org), text, skills: extractSkills(text) };
  }) : [];
  const segs = entries.flatMap((entry) => segments(entry).map((s) => ({ ...s, entry, add: [] })));
  const extra = new Map(entries.map((e) => [e, []]));
  const unbacked = [];
  for (const kw of keywords) {
    const own = segs.filter((s) => shows(s.text, s.skills, kw));
    if (own.length) { for (const s of own) s.add.push(kw); continue; }
    const backed = entries.filter((e) => orgKey(e.org) && others.some((o) => o.org === orgKey(e.org) && shows(o.text, o.skills, kw)));
    if (backed.length) { for (const e of backed) extra.get(e).push(kw); continue; }
    extra.get(current).push(kw);
    unbacked.push(techTerm(kw));
  }
  for (const s of segs) {
    // A role without a Technologies line gets one only if its bullets don't already say every keyword.
    if (!s.entry.blocks.some(isTech) && !extra.get(s.entry).length && s.add.every((kw) => hasTerm(s.text, techTerm(kw)))) continue;
    addToEntry(s.entry, s.add, s);
  }
  for (const [e, kws] of extra) addToEntry(e, kws);
  return { unbacked, org: current.org || current.role || 'your current role' };
}

/** Skill families and the group labels they belong under, best label first. */
const FAMILIES = [
  [['LLM', 'Generative AI', 'Agentic AI', 'RAG', 'LangChain', 'LangGraph', 'CrewAI', 'Prompt Engineering', 'Vector Databases', 'Pinecone', 'Qdrant', 'OpenAI', 'MCP', 'Azure AI', 'LLM Evaluation', 'Chatbots'], [/agentic|\bLLMs?\b|generative/i, /\bAI\b/]],
  [['Machine Learning', 'Deep Learning', 'NLP', 'Computer Vision', 'Predictive Analytics', 'Recommendation Engines', 'Data Science', 'PyTorch', 'TensorFlow', 'Scikit-learn', 'Pandas', 'NumPy', 'Fraud Detection'], [/data science|machine learning|\bML\b/i, /\bAI\b/]],
  [['Airflow', 'Apache Spark', 'ETL', 'Kafka', 'RabbitMQ', 'BullMQ'], [/big data|messaging/i, /data science|tools/i]],
  [['JavaScript', 'TypeScript', 'Python', 'Go', 'PHP', 'Java', 'C#', 'C++', 'SQL', 'Bash'], [/language/i, /back-?end/i]],
  [['Node.js', 'NestJS', 'Express.js', 'Flask', 'FastAPI', 'Django', 'Laravel', 'Loopback', 'Microservices', 'REST APIs', 'GraphQL', 'Socket.io', 'Distributed Systems', 'System Design'], [/back-?end/i, /framework/i]],
  [['React', 'Next.js', 'Vue.js', 'Angular', 'Svelte', 'Redux', 'Tailwind CSS', 'Material UI', 'HTML5', 'CSS3', 'React Native', 'PWA'], [/front-?end|\bUI\b/i, /web/i]],
  [['PostgreSQL', 'MySQL', 'MongoDB', 'DynamoDB', 'Cassandra', 'SQL Server', 'Oracle', 'Redis', 'Elasticsearch', 'Data Modeling', 'Database Optimization'], [/database/i]],
  [['AWS', 'AWS Lambda', 'GCP', 'Azure', 'Docker', 'Kubernetes', 'CI/CD', 'Jenkins', 'Terraform', 'Infrastructure as Code', 'DevOps', 'Linux', 'Nginx', 'Serverless'], [/cloud|devops/i]],
];

/** Add accepted keywords to the skills group they belong to. Ones with no clear group stay on the key skills line. */
export function placeInSkillGroups(groups, keywords) {
  for (const kw of keywords) {
    const labels = FAMILIES.find(([skills]) => skills.includes(kw.skill))?.[1] || [];
    const g = labels.map((re) => groups.find((x) => !x.added && re.test(x.label))).find(Boolean);
    if (!g || g.items.some((it) => hasTerm(it, kw.term))) continue;
    const etc = g.items.findIndex((it) => /\betc\.?$/i.test(it));
    g.items.splice(etc >= 0 ? etc : g.items.length, 0, displayTerm(kw.term));
  }
}
