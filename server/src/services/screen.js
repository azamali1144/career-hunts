import { extractSkills } from './keywords.js';

/**
 * Hard screening rules applied before any fit scoring (local or Claude), on every sync
 * and by the "Re-check feed" clean-up. A role must be a real engineering job title, must not
 * be built on a language or platform that neither resume covers, and must overlap the resumes.
 */

// Languages and platforms that appear on neither resume. Matched in the title, and in the
// description when no on-stack language is mentioned there.
const OFF_STACK = [
  ['Java', /\bjava\b(?![\s-]*script)|\bj2ee\b|\bspring[ -]?boot\b/i],
  ['C# / .NET', /(^|[^\w])c#|\.net\b|\bdot[ -]?net\b|\basp\.?net\b|\bblazor\b/i],
  ['Ruby on Rails', /\bruby\b|\brails\b|\bror\b/i],
  ['C/C++', /\bc\+\+|\bcpp\b|\bc\/c\+\+|\bembedded c\b/i],
  ['Rust', /\brust\b/i],
  ['Kotlin', /\bkotlin\b/i],
  ['Swift / iOS', /\bswift\b|\bios\b|\bobjective[ -]?c\b/i],
  ['Android', /\bandroid\b/i],
  ['Flutter / Dart', /\bflutter\b|\bdart\b/i],
  ['Scala', /\bscala\b/i],
  ['Elixir / Erlang', /\belixir\b|\berlang\b/i],
  ['Perl', /\bperl\b/i],
  ['COBOL / Delphi', /\bcobol\b|\bdelphi\b|\bmainframe\b/i],
  ['SAP', /\bsap\b|\babap\b/i],
  ['Salesforce', /\bsalesforce (developer|engineer|admin|consultant)|\bapex developer\b/i],
  ['Microsoft Dynamics', /\bdynamics\s*(365|crm|ax|nav)?\b|\bd365\b/i],
  ['SharePoint / Power Platform', /\bsharepoint\b|\bpower (apps|automate|platform)\b/i],
  ['ServiceNow', /\bservicenow\b/i],
  ['Odoo / ERPNext', /\bodoo\b|\berpnext\b/i],
  ['Unity / Unreal / games', /\bunity\b|\bunreal\b|\bgame (developer|designer|programmer)\b/i],
  ['Embedded / firmware', /\bembedded\b|\bfirmware\b|\bfpga\b|\bvhdl\b|\bverilog\b/i],
  ['Blockchain', /\bblockchain\b|\bsolidity\b|\bweb3\b/i],
  ['WordPress', /\bwordpress\b/i],
  ['Power BI / Tableau', /\bpower ?bi\b|\btableau\b/i],
];

// Languages the resumes do cover; if the description names one, off-stack mentions there are
// treated as "nice to have" instead of the main stack.
const ON_STACK_LANG = /\b(node\.?js|nodejs|nest\.?js|express(\.js)?|javascript|typescript|php|laravel|python|flask|fastapi|django|react(\.js)?|vue(\.js)?|angular|mern|mean|golang|langchain|langgraph|llm)\b/i;

// A real job title names a role.
const ROLE_NOUN = /\b(engineer(ing)?|developer|modeler|architect|programmer|devops|sre|scientist|cto|chief technology|head of (engineering|technology|ai|data|development)|tech(nical)? lead|team lead|lead|full[ -]?stack|back[ -]?end|front[ -]?end|consultant)\b/i;

const NON_ENGINEERING = /\b(sales|recruit(er|ment)|talent acquisition|hr\b|human resources|marketing|seo|ppc|content|copywriter|accountant|finance|admin(istrator|istrative)?|receptionist|call cent(er|re)|customer (support|success|service)|support (engineer|specialist|executive)|help ?desk|bpo|graphic|ui\/ux|ux\b|designer|video editor|business (development|analyst)|bdm|coordinator|office boy|driver|data entry|data enrichment|specialist|technician|network (engineer|administrator)|system administrator|it officer|it manager|project manager|product (manager|owner)|scrum master|account manager|operations)\b/i;

const QA = /\b(qa|sqa|quality assurance|quality engineer|tester|testing|sdet|test (engineer|manager|lead|analyst|automation)|automation test)\b/i;

const JUNIOR = /\b(junior|jr\.?|intern(ship)?|trainee|fresh(er)?|graduate|entry[- ]level|associate)\b/i;

/** Title-shaped text: short, not a sentence or a blog/marketing headline. */
function looksLikeTitle(title) {
  const t = title.trim();
  const words = t.split(/\s+/).length;
  if (t.length > 80 || words > 10) return false;
  if (/[.!?]$/.test(t)) return false;
  if (/^(from|how|why|what|our|join|we|meet|building|explore|discover|learn)\b/i.test(t)) return false;
  return true;
}

export function offStackIn(text = '') {
  return OFF_STACK.filter(([, re]) => re.test(text)).map(([name]) => name);
}

/**
 * Returns { ok: true } or { ok: false, reason }.
 * `texts` holds the two resume texts ({ AI, SDE }) used for the overlap check.
 */
export function screenJob(job, texts = {}) {
  const title = String(job.title || '').trim();
  const jd = [job.techStack, job.jobDescriptionRaw].filter(Boolean).join('\n');
  if (!title) return { ok: false, reason: 'No title.' };
  if (!looksLikeTitle(title)) return { ok: false, reason: 'Not a job title (looks like a page heading or article).' };
  if (QA.test(title) && !/\bdeveloper\b/i.test(title)) return { ok: false, reason: 'QA/testing role; neither resume targets QA.' };
  if (JUNIOR.test(title)) return { ok: false, reason: 'Junior/intern level; both resumes are 10+ years senior.' };
  if (NON_ENGINEERING.test(title) && !/\b(engineer|developer|architect|programmer)\b/i.test(title.replace(NON_ENGINEERING, ''))) {
    return { ok: false, reason: 'Not a software engineering role.' };
  }
  if (!ROLE_NOUN.test(title)) return { ok: false, reason: 'Title does not name an engineering role.' };

  const offTitle = offStackIn(title);
  if (offTitle.length) return { ok: false, reason: `Off-stack: ${offTitle.join(', ')} is not on either resume.` };
  if (jd) {
    const offJd = offStackIn(jd);
    if (offJd.length && !ON_STACK_LANG.test(`${title}\n${jd}`)) return { ok: false, reason: `Off-stack: the posting is built on ${offJd.join(', ')}.` };
  }

  // Overlap with the resumes: when the posting lists a stack, at least a third of it (and two
  // skills) must be on one of the resumes.
  const jdSkills = extractSkills(`${title}\n${jd}`);
  if (jdSkills.length >= 3 && (texts.AI || texts.SDE)) {
    let best = 0;
    for (const kind of ['AI', 'SDE']) {
      if (!texts[kind]) continue;
      const have = new Set(extractSkills(texts[kind]));
      const n = jdSkills.filter((s) => have.has(s)).length;
      best = Math.max(best, n / jdSkills.length);
      if (n >= 2 && n / jdSkills.length >= 1 / 3) return { ok: true };
    }
    return { ok: false, reason: `Little overlap with your resumes (${Math.round(best * 100)}% of the listed stack).` };
  }
  return { ok: true };
}

/** Company names in the source sheet that are really page titles ("Home", "Welcome"). */
export function isPlaceholderName(name = '') {
  return /^(home|homepage|home page|welcome|index|untitled|about us|contact us|careers?)$/i.test(String(name).trim());
}

export function nameFromWebsite(url = '') {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    const base = host.split('.')[0];
    return base.charAt(0).toUpperCase() + base.slice(1);
  } catch {
    return '';
  }
}
