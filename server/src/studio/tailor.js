import { extractSkills, literalSpelling } from '../services/keywords.js';
import { claudeJson, withFallback } from '../services/ai.js';
import { sentences, joinList } from './text.js';

/**
 * ATS tailoring. Rules that hold for both engines:
 *  - nothing is added that the base resume does not already say;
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
 * ATS keyword score: share of the JD's skill keywords (in the JD's own spelling) that appear
 * literally in the resume text.
 */
export function atsScore(resumeText, job) {
  const jd = jobText(job);
  const keywords = extractSkills(jd).map((k) => ({ skill: k, term: literalSpelling(k, jd) || k }));
  const lower = resumeText.toLowerCase();
  const resumeSkills = new Set(extractSkills(resumeText));
  const matched = [];
  const missing = [];
  const synonymOnly = [];
  for (const k of keywords) {
    const literal = new RegExp(`(?<![A-Za-z0-9])${k.term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`).test(lower);
    if (literal) matched.push(k.term);
    else if (resumeSkills.has(k.skill)) synonymOnly.push(k.term);
    else missing.push(k.term);
  }
  const total = keywords.length || 1;
  return { score: Math.round((matched.length / total) * 100), total: keywords.length, matched, missing, synonymOnly };
}

const relevance = (text, jdSkills) => {
  const have = extractSkills(text);
  const hits = have.filter((s) => jdSkills.includes(s)).length;
  return hits * 10 + (/\d+%|\d+[kKmM]\+?|\bmillions?\b/.test(text) ? 2 : 0);
};

const stableSortBy = (arr, score) => arr.map((v, i) => ({ v, i, s: score(v) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.v);

/** Local tailoring: reorder by relevance and align the summary to the role, using only resume facts. */
export function tailorLocal(base, job) {
  const r = structuredClone(base);
  const jd = jobText(job);
  const jdSkills = extractSkills(jd);
  const resumeText = resumeToText(base);
  const have = new Set(extractSkills(resumeText));
  const matchedSkills = jdSkills.filter((s) => have.has(s));
  const jdTerms = matchedSkills.map((s) => literalSpelling(s, jd) || s);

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
      s.groups = stableSortBy(s.groups, (g) => relevance(`${g.label} ${g.items.join(', ')}`, jdSkills));
      for (const g of s.groups) g.items = stableSortBy(g.items, (it) => relevance(it, jdSkills));
      if (jdTerms.length) s.groups.unshift({ label: 'Key skills for this role', items: jdTerms, added: true });
    }
    if (s.type === 'experience') {
      for (const e of s.entries) {
        for (const b of e.blocks) if (b.type === 'bullets') b.items = stableSortBy(b.items, (t) => relevance(t, jdSkills));
      }
    }
    if (s.type === 'list') for (const b of s.blocks) if (b.type === 'bullets') b.items = stableSortBy(b.items, (t) => relevance(t, jdSkills));
  }
  return { resume: r, notes: [] };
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
export async function tailorClaude(base, job) {
  const local = tailorLocal(base, job).resume;
  const resumeText = resumeToText(base);
  const have = new Set(extractSkills(resumeText));
  const blocks = [];
  base.sections.forEach((s, si) => {
    if (s.type !== 'experience') return;
    s.entries.forEach((e, ei) => e.blocks.forEach((b, bi) => {
      if (b.type === 'bullets' && b.items.length > 1) blocks.push({ id: `${si}.${ei}.${bi}`, org: e.org, items: b.items });
    }));
  });
  const summarySection = base.sections.find((s) => s.type === 'paragraph' && /summary|profile|objective|about/i.test(s.title));
  const out = await claudeJson({
    system: [{
      type: 'text',
      text: `You tailor a resume to a job for ATS screening. Hard rules:
- Never invent experience, employers, metrics, tools or years. Use only facts in the resume.
- summary: 3-4 sentences, plain English, opening with the candidate's real years of experience and the target role title; mention only skills that appear in the resume. No buzzwords (delve, leverage, synergy, passionate, thrilled, esteemed, testament).
- key_skills: up to 12 skills that BOTH the job asks for AND the resume shows; write each in the job posting's spelling.
- bullet_order: for each bullet block id, the indices of its bullets from most to least relevant to the job. Include every index exactly once.`,
    }],
    user: `<job>\nCompany: ${job.companyName || ''}\nTitle: ${job.title}\n${jobText(job).slice(0, 10000)}\n</job>\n<resume>\n${resumeText}\n</resume>\n<bullet_blocks>\n${JSON.stringify(blocks)}\n</bullet_blocks>`,
    schema: TAILOR_SCHEMA,
    maxTokens: 8000,
    effort: 'medium',
  });

  const notes = [];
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

export async function tailorResume(base, job) {
  const result = await withFallback(() => tailorClaude(base, job), () => tailorLocal(base, job), 'tailor');
  const before = atsScore(resumeToText(base), job);
  const after = atsScore(resumeToText(result.resume), job);
  return { ...result, ats: { before, after } };
}
