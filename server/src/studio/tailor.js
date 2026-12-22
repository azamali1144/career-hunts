import { extractSkills } from '../services/keywords.js';
import { jobKeywords, hasTerm, resumeHas } from '../services/jdKeywords.js';
import { claudeJson, withFallback } from '../services/ai.js';
import { sentences, joinList } from './text.js';
import { placeInExperience, placeInSkillGroups, displayTerm } from './placeKeywords.js';

/**
 * ATS tailoring. Rules that hold for both engines:
 *  - nothing is added that the base resume does not already say, except the missing JD
 *    keywords you explicitly accept in the Apply drawer;
 *  - every matched, re-worded and accepted keyword goes into the skills section and onto a
 *    "Technologies:" line under Professional Experience (see placeKeywords.js);
 *  - bullets keep their exact wording, only their order changes;
 *  - the JD's spelling of a skill is added only when the resume already has that skill
 *    under another spelling (e.g. JD "NodeJS" vs resume "Node.js").
 */

export function resumeToText(r) {
  const out = [r.name, ...(r.headlines || []), ...(r.contact || [])];
  for (const s of r.sections) {
    out.push(s.title);
    if (s.type === 'paragraph') out.push(...s.paragraphs);
    if (s.type === 'skills') for (const g of s.groups) out.push(`${g.label}: ${g.items.join(', ')}`);
    if (s.type === 'experience') {
      for (const e of s.entries) {
        out.push([e.org, e.dates, e.role].filter(Boolean).join(' '));
        for (const b of e.blocks) out.push(b.text || '', ...(b.items || []));
      }
    }
    if (s.type === 'list') for (const b of s.blocks) out.push(b.text || '', ...(b.items || []));
  }
  return out.filter(Boolean).join('\n');
}

export const jobText = (job) => [job.title, job.techStack, job.jobDescriptionRaw].filter(Boolean).join('\n');

/**
 * ATS keyword score: share of the job's ATS keywords (Claude's list when the job has one, else
 * the skill dictionary), in the posting's own spelling, that appear literally in the resume text.
 * synonymOnly = the resume has the skill under another spelling.
 */
export function atsScore(resumeText, job) {
  const { keywords, source } = jobKeywords(job);
  const resumeSkills = new Set(extractSkills(resumeText));
  const matched = [];
  const missing = [];
  const synonymOnly = [];
  for (const k of keywords) {
    if (hasTerm(resumeText, k.term)) matched.push(k.term);
    else if (k.skill && resumeSkills.has(k.skill)) synonymOnly.push(k.term);
    else missing.push(k.term);
  }
  const total = keywords.length || 1;
  return { score: Math.round((matched.length / total) * 100), total: keywords.length, matched, missing, synonymOnly, source };
}

const relevance = (text, jdSkills) => {
  const have = extractSkills(text);
  const hits = have.filter((s) => jdSkills.includes(s)).length;
  return hits * 10 + (/\d+%|\d+[kKmM]\+?|\bmillions?\b/.test(text) ? 2 : 0);
};

const lc = (x) => String(x).toLowerCase();

const stableSortBy = (arr, score) => arr.map((v, i) => ({ v, i, s: score(v) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.v);

const uniqCi = (list) => {
  const seen = new Set();
  return list.filter((x) => { const k = String(x).toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
};

/** Put keywords on the "Key skills for this role" line (a skills section is created if the resume has none). */
function addKeySkills(r, terms) {
  if (!terms.length) return;
  let sec = r.sections.find((s) => s.type === 'skills');
  if (!sec) {
    sec = { title: 'SKILLS', type: 'skills', groups: [] };
    const at = r.sections.findIndex((s) => s.type === 'paragraph');
    r.sections.splice(at + 1, 0, sec);
  }
  let g = sec.groups.find((x) => x.added);
  if (!g) { g = { label: 'Key skills for this role', items: [], added: true }; sec.groups.unshift(g); }
  g.items = uniqCi([...g.items, ...terms]);
}

/**
 * Local tailoring: reorder by relevance and align the summary to the role, using only resume
 * facts plus the keywords you accepted. `otherBase` (your other resume) helps decide which role
 * a keyword belongs to.
 */
export function tailorLocal(base, job, { accepted = [], otherBase = null } = {}) {
  const r = structuredClone(base);
  const jd = jobText(job);
  const jdSkills = extractSkills(jd);
  const resumeText = resumeToText(base);
  const have = new Set(extractSkills(resumeText));
  // Keywords the resume has (any spelling), written the way the posting spells them.
  const { keywords } = jobKeywords(job);
  const acceptedSet = new Set(accepted.map(lc));
  const acceptedKw = keywords.filter((k) => acceptedSet.has(lc(k.term)));
  const used = [...keywords.filter((k) => !acceptedSet.has(lc(k.term)) && resumeHas(k, resumeText, have)), ...acceptedKw];
  const jdTerms = uniqCi(used.map((k) => displayTerm(k.term)));

  for (const s of r.sections) {
    if (s.type === 'paragraph' && /summary|profile|objective|about/i.test(s.title) && s.paragraphs.length) {
      const sents = sentences(s.paragraphs.join(' '));
      const [first, ...rest] = sents;
      const lead = jdTerms.length
        ? `Targeting the ${job.title} role${job.companyName ? ` at ${job.companyName}` : ''}, with hands-on experience in ${joinList(jdTerms.slice(0, 6))}.`
        : null;
      s.paragraphs = [[lead, first, ...stableSortBy(rest, (t) => relevance(t, jdSkills))].filter(Boolean).join(' ')];
    }
    if (s.type === 'skills') {
      placeInSkillGroups(s.groups, acceptedKw);
      s.groups = stableSortBy(s.groups, (g) => relevance(`${g.label} ${g.items.join(', ')}`, jdSkills));
      for (const g of s.groups) g.items = stableSortBy(g.items, (it) => relevance(it, jdSkills));
    }
    if (s.type === 'experience') {
      for (const e of s.entries) {
        for (const b of e.blocks) if (b.type === 'bullets') b.items = stableSortBy(b.items, (t) => relevance(t, jdSkills));
      }
    }
    if (s.type === 'list') for (const b of s.blocks) if (b.type === 'bullets') b.items = stableSortBy(b.items, (t) => relevance(t, jdSkills));
  }
  addKeySkills(r, jdTerms);
  const { unbacked, org } = placeInExperience(r, used, otherBase);
  const notes = unbacked.length ? [`No role on your resumes mentions ${joinList(unbacked)}, so ${unbacked.length > 1 ? 'they are' : 'it is'} listed under ${org}. Reject any added keyword you didn't use there.`] : [];
  return { resume: r, notes, keyTerms: jdTerms };
}

const TAILOR_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'key_skills', 'bullet_order'],
  properties: {
    summary: { type: 'string' },
    key_skills: { type: 'array', items: { type: 'string' } },
    bullet_order: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['block', 'order'],
        properties: { block: { type: 'string' }, order: { type: 'array', items: { type: 'integer' } } },
      },
    },
  },
};

/** Claude tailoring: rewrites the summary and picks bullet order; the result is validated against the resume. */
export async function tailorClaude(base, job, { accepted = [], otherBase = null } = {}) {
  const { resume: local, notes: localNotes, keyTerms } = tailorLocal(base, job, { accepted, otherBase });
  const resumeText = resumeToText(base);
  const have = new Set([...extractSkills(resumeText), ...extractSkills(accepted.join(', '))]);
  const blocks = [];
  base.sections.forEach((s, si) => {
    if (s.type !== 'experience') return;
    s.entries.forEach((e, ei) => e.blocks.forEach((b, bi) => {
      if (b.type === 'bullets' && b.items.length > 1) blocks.push({ id: `${si}.${ei}.${bi}`, org: e.org, items: b.items });
    }));
  });
  const summarySection = base.sections.find((s) => s.type === 'paragraph' && /summary|profile|objective|about/i.test(s.title));
  const out = await claudeJson({
    task: 'tailor',
    jobId: job.id,
    system: [{
      type: 'text',
      text: `You tailor a resume to a job for ATS screening. Hard rules:
- Never invent experience, employers, metrics, tools or years. Use only facts in the resume and the confirmed skills list.
- confirmed_skills are skills the candidate confirmed they have although the resume doesn't mention them; you may name them in the summary and key_skills, but never attach them to a specific employer, project or number.
- summary: 3-4 sentences, plain English, opening with the candidate's real years of experience and the target role title; mention only skills that appear in the resume. No buzzwords (delve, leverage, synergy, passionate, thrilled, esteemed, testament).
- key_skills: up to 12 skills that BOTH the job asks for AND the resume shows; write each in the job posting's spelling.
- bullet_order: for each bullet block id, the indices of its bullets from most to least relevant to the job. Include every index exactly once.`,
    }],
    user: `<job>\nCompany: ${job.companyName || ''}\nTitle: ${job.title}\n${jobText(job).slice(0, 10000)}\n</job>\n<resume>\n${resumeText}\n</resume>\n<confirmed_skills>\n${accepted.join(', ')}\n</confirmed_skills>\n<bullet_blocks>\n${JSON.stringify(blocks)}\n</bullet_blocks>`,
    schema: TAILOR_SCHEMA,
    maxTokens: 8000,
  });

  const notes = [...localNotes];
  const r = structuredClone(local);
  // Summary: reject it if it names a skill the resume does not have.
  const invented = extractSkills(out.summary).filter((s) => !have.has(s));
  if (summarySection && !invented.length) {
    const sec = r.sections.find((s) => s.title === summarySection.title);
    sec.paragraphs = [out.summary.trim()];
  } else if (invented.length) notes.push(`Claude summary mentioned ${invented.join(', ')} (not on the resume), kept the local summary.`);
  // Key skills: keep only those backed by the resume.
  const skillsSec = r.sections.find((s) => s.type === 'skills');
  if (skillsSec) {
    const backed = out.key_skills.filter((k) => extractSkills(k).some((s) => have.has(s)));
    if (backed.length) {
      skillsSec.groups = skillsSec.groups.filter((g) => !g.added);
      skillsSec.groups.unshift({ label: 'Key skills for this role', items: backed, added: true });
    }
  }
  addKeySkills(r, keyTerms); // Claude picks the order; the rest of the job's keywords follow
  // Bullet order: apply only complete permutations.
  for (const bo of out.bullet_order) {
    const [si, ei, bi] = bo.block.split('.').map(Number);
    const src = base.sections[si]?.entries?.[ei]?.blocks?.[bi];
    const dst = r.sections[si]?.entries?.[ei]?.blocks?.[bi];
    if (!src || !dst) continue;
    const ok = bo.order.length === src.items.length && new Set(bo.order).size === src.items.length && bo.order.every((n) => n >= 0 && n < src.items.length);
    if (ok) dst.items = bo.order.map((n) => src.items[n]);
  }
  return { resume: r, notes };
}

/**
 * Keep only decisions about keywords this JD is still missing from the base resume, in the JD's
 * spelling. A keyword can't be both accepted and rejected (accepted wins).
 */
export function cleanDecisions(before, { accepted = [], rejected = [] } = {}) {
  const missing = new Map(before.missing.map((k) => [lc(k), k]));
  const acc = uniqCi(accepted.map((k) => missing.get(lc(k))).filter(Boolean));
  const accSet = new Set(acc.map(lc));
  const rej = uniqCi(rejected.map((k) => missing.get(lc(k))).filter((k) => k && !accSet.has(lc(k))));
  return { accepted: acc, rejected: rej };
}

/**
 * Tailor and score. `accepted` keywords are added to the resume, `rejected` ones are kept out
 * and listed separately; `ats.keywords` is what gets saved in tailoring_runs.
 */
export async function tailorResume(base, job, decisions = {}, { otherBase = null } = {}) {
  const before = atsScore(resumeToText(base), job);
  const { accepted, rejected } = cleanDecisions(before, decisions);
  const result = await withFallback(() => tailorClaude(base, job, { accepted, otherBase }), () => tailorLocal(base, job, { accepted, otherBase }), 'tailor');
  return { ...result, ats: scoreTailoring(base, result.resume, job, { accepted, rejected }) };
}

/**
 * ATS before (base resume) and after (tailored resume) against the job as it is now, with the
 * keyword buckets. Also used to re-score a saved tailoring after the job's description changed.
 */
export function scoreTailoring(base, tailored, job, decisions = {}) {
  const before = atsScore(resumeToText(base), job);
  const { accepted, rejected } = cleanDecisions(before, decisions);
  const after = atsScore(resumeToText(tailored), job);
  const afterMatched = new Set(after.matched.map(lc));
  const rej = new Set(rejected.map(lc));
  const keywords = {
    matched: before.matched,
    reworded: before.synonymOnly.filter((k) => afterMatched.has(lc(k))),
    added: accepted.filter((k) => afterMatched.has(lc(k))),
    rejected,
    missing: after.missing.filter((k) => !rej.has(lc(k))),
  };
  return { before, after, keywords };
}
