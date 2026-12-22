/**
 * Turns PDF text lines (from resumeText.extractPdfLines) into a structured resume that keeps
 * the original section order, headings and bullet grouping:
 *
 * { name, headlines: [], contact: [], sections: [
 *     { title, type: 'paragraph', paragraphs: [] }
 *     { title, type: 'skills', groups: [{ label, items: [] }] }
 *     { title, type: 'experience', entries: [{ org, dates, role, blocks: [{type:'para'|'label'|'bullets', ...}] }] }
 *     { title, type: 'list', blocks: [...] }
 * ] }
 */

const BULLET_GLYPH = /^\s*([•●▪■◦○‣∙·\-*–]|o(?=\s)|||)\s*/;
const DATE_RANGE = /((?:19|20)\d{2})\s*[–—-]\s*((?:19|20)\d{2}|present|current|now)/i;
const DEGREE = /^(master|bachelor|b\.?\s?sc?\b|m\.?\s?sc?\b|bs\b|ms\b|mcs\b|bcs\b|phd|doctor|diploma|certificat|associate degree|intermediate|matric|f\.?\s?sc|hssc|ssc)/i;
const PAGE_FOOTER = /p\s?a\s?g\s?e\s*\|?\s*\d+\s*$/i;
const KNOWN_SECTION = /summary|profile|objective|about|skill|proficienc|expertise|technolog|experience|employment|work history|education|qualification|achievement|accomplishment|competenc|certific|project|award|language|interest|reference|publication|volunteer|training|course|strength|tools|honou?r/i;

/** "M UHAMMAD A ZAM" / "S U M M A R Y" -> "MUHAMMAD AZAM" / "SUMMARY" */
export function collapseSpacedCaps(text) {
  const segs = text.trim().split(/(\s*[•|]\s*)/);
  if (segs.length > 1) return segs.map((x, i) => (i % 2 ? x : collapseOne(x))).join('').replace(/,(?=[A-Za-z])/g, ', ');
  return collapseOne(text).replace(/,(?=[A-Za-z])/g, ', ');
}

function collapseOne(text) {
  const t = text.trim();
  if (!t) return t;
  const tokens = t.split(/\s+/);
  const singles = tokens.filter((x) => x.length === 1).length;
  if (tokens.length >= 3 && singles / tokens.length > 0.45) {
    // Letter-spaced text where some runs kept 2+ letters: "IS L A M A B A D , PA K I S T A N"
    if (!/\s{2,}/.test(t)) return tokens.join('').replace(/,/g, ', ').replace(/\s+/g, ' ').trim();
    // Words are separated by double spaces in letter-spaced text; fall back to joining small runs.
    if (/\s{2,}/.test(t)) return t.split(/\s{2,}/).map((w) => w.replace(/\s+/g, '')).join(' ');
    return tokens.join('').replace(/([a-z])([A-Z])/g, '$1 $2');
  }
  // Small-caps rendering: "M UHAMMAD A ZAM" (capital split from the rest).
  return t.replace(/\b([A-Z]) ([A-Z]{2,})\b/g, '$1$2');
}

const isHeading = (l, bodySize) => {
  const t = collapseSpacedCaps(l.text).trim();
  if (t.length < 4 || t.length > 48) return false;
  if (/[@|•]|\d{3}/.test(t)) return false;
  if (DATE_RANGE.test(t)) return false;
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (letters.length < 4) return false;
  const upper = letters === letters.toUpperCase();
  return upper && (l.size >= bodySize - 0.6 || l.bold) && !/[.,;]$/.test(t);
};

const sectionType = (title) => {
  const t = title.toLowerCase();
  if (/experience|employment|work history|career/.test(t)) return 'experience';
  if (/skill|proficienc|expertise|technolog|stack/.test(t)) return 'skills';
  if (/summary|profile|objective|about/.test(t)) return 'paragraph';
  return 'list';
};

/** Group lines into paragraphs and bullet lists using bullet glyphs, indentation and sentence ends. */
const join = (a, b) => (/[A-Za-z]-$/.test(a) ? `${a}${b}` : `${a} ${b}`);

function toBlocks(lines, baseX) {
  // Centered pipe-separated lists ("A | B | C" wrapped over lines) become a single paragraph.
  if (lines.length && lines.every((l) => /\|/.test(l.text) || l.text.trim().split(/\s+/).length <= 5) && lines.some((l) => /\s\|\s/.test(l.text))) {
    return [{ type: 'para', text: lines.map((l) => l.text.trim()).join(' ').replace(/\s*\|\s*/g, ' | ').replace(/^\|\s*/, '') }];
  }
  const blocks = [];
  let cur = null;
  const flush = () => { if (cur) blocks.push(cur); cur = null; };
  for (let i = 0; i < lines.length; i += 1) {
    const l = lines[i];
    const raw = l.text.trim();
    const glyph = BULLET_GLYPH.test(raw) && !/^-?\d/.test(raw);
    const text = glyph ? raw.replace(BULLET_GLYPH, '').trim() : raw;
    const indented = l.x > baseX + 6;
    const prev = lines[i - 1];
    const prevEnded = !prev || /[.!?:]$/.test(prev.text.trim());
    if (/^(key projects|technologies|tech stack|projects)\s*:?\s*$/i.test(text) || /^[A-Z][\w\s&/,-]{1,40}:$/.test(text)) {
      flush();
      blocks.push({ type: 'label', text });
      continue;
    }
    if (/^technologies\s*:/i.test(text)) {
      flush();
      cur = { type: 'para', text, role: 'tech' };
      continue;
    }
    if (cur?.role === 'tech' && !prevEnded && !glyph) {
      cur.text = join(cur.text, text);
      continue;
    }
    if (glyph || (indented && (cur?.type !== 'bullets' || prevEnded))) {
      if (cur?.type !== 'bullets') { flush(); cur = { type: 'bullets', items: [] }; }
      if (glyph || prevEnded || !cur.items.length) cur.items.push(text);
      else cur.items[cur.items.length - 1] = join(cur.items[cur.items.length - 1], text);
      continue;
    }
    if (cur?.type === 'bullets' && !prevEnded && !DEGREE.test(text)) {
      cur.items[cur.items.length - 1] = join(cur.items[cur.items.length - 1], text);
      continue;
    }
    if (cur?.type === 'bullets' && DEGREE.test(text)) {
      cur.items.push(text);
      continue;
    }
    if (cur?.type === 'bullets' && indented) {
      cur.items[cur.items.length - 1] = join(cur.items[cur.items.length - 1], text);
      continue;
    }
    if (DEGREE.test(text)) { flush(); cur = { type: 'bullets', items: [text] }; continue; }
    if (cur?.type === 'para' && !prevEnded) cur.text = join(cur.text, text);
    else { flush(); cur = { type: 'para', text }; }
  }
  flush();
  // A one-line bullet right before "Technologies: ..." is a project title.
  const out = [];
  for (let b = 0; b < blocks.length; b += 1) {
    const blk = blocks[b];
    const next = blocks[b + 1];
    if (blk.type === 'bullets' && next?.role === 'tech') {
      const title = blk.items.pop();
      if (blk.items.length) out.push(blk);
      out.push({ type: 'label', text: title, role: 'project' });
      continue;
    }
    out.push(blk);
  }
  return out;
}

function parseSkills(lines) {
  // Two-column tables: find the value column as the most common cell x right of the label column.
  const xs = new Map();
  for (const l of lines) for (const c of (l.parts || []).slice(1)) xs.set(c.x, (xs.get(c.x) || 0) + 1);
  const [valueX, hits] = [...xs.entries()].sort((a, b) => b[1] - a[1])[0] || [null, 0];
  const twoCol = hits >= 3;

  const groups = [];
  let label = '';
  for (const l of lines) {
    const raw = l.text.trim().replace(BULLET_GLYPH, '');
    if (twoCol) {
      const left = (l.parts || []).filter((c) => c.x < valueX - 2).map((c) => c.text).join(' ').trim();
      const right = (l.parts || []).filter((c) => c.x >= valueX - 2).map((c) => c.text).join(' ').trim();
      if (!right && /:/.test(left)) {
        // "AI & Data Science: Surprise, Pandas" written in one run.
        const m = left.match(/^([^:]{2,45}):\s*(.*)$/);
        groups.push({ label: m[1].trim(), text: m[2] });
        label = '';
        continue;
      }
      if (left) {
        const continuing = groups.length && !groups[groups.length - 1].done && label && !label.endsWith(':');
        if (continuing) {
          groups[groups.length - 1].label = `${groups[groups.length - 1].label} ${left}`;
          groups[groups.length - 1].text += ` ${right}`;
          label = groups[groups.length - 1].label;
        } else {
          groups.push({ label: left, text: right });
          label = left;
        }
        if (left.endsWith(':')) groups[groups.length - 1].done = true;
      } else if (groups.length) {
        groups[groups.length - 1].text += ` ${right}`;
      }
      continue;
    }
    const m = raw.match(/^([^:]{2,45}):\s*(.*)$/);
    if (m) groups.push({ label: m[1].trim(), text: m[2] });
    else if (groups.length) groups[groups.length - 1].text += ` ${raw}`;
    else groups.push({ label: '', text: raw });
  }
  return groups.map((g) => ({
    label: g.label.replace(/\s+/g, ' ').replace(/:$/, '').trim(),
    items: g.text.replace(/\.\s*$/, '').split(/,(?![^()]*\))|\s\|\s/).map((x) => x.trim().replace(/\.$/, '').replace(/^and\s+/i, '')).filter(Boolean),
  }));
}

function parseExperience(lines, baseX) {
  const entries = [];
  let cur = null;
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    const t = l.text.trim();
    const date = t.match(DATE_RANGE);
    if (date && l.x <= baseX + 6 && t.length < 140) {
      // "Company    2022 – Present" or a date-only line under the company name.
      let org = t.replace(/\s{2,}.*$/, '').replace(DATE_RANGE, '').trim();
      let role = null;
      if (!org && cur && !cur.blocks.length && !cur.dates) {
        cur.dates = t.match(DATE_RANGE)[0];
        i += 1;
        continue;
      }
      if (!org && entries.length && i > 0) {
        // Date on its own line: the previous plain line was the org.
        const prevBlock = cur?.blocks[cur.blocks.length - 1];
        if (prevBlock?.type === 'para') { org = prevBlock.text; cur.blocks.pop(); }
      }
      const tail = t.slice(t.search(DATE_RANGE));
      cur = { org, dates: tail.trim(), role, blocks: [] };
      entries.push(cur);
      // Next non-bullet line is the role title (some resumes put the role before the date).
      const next = lines[i + 1];
      if (next && !DATE_RANGE.test(next.text) && next.text.trim().length < 70 && next.x <= baseX + 6) {
        const role2 = next.text.trim().replace(/\s{2,}((?:19|20)\d{2}.*)$/, (_, d) => { cur.dates = d.trim(); return ''; });
        cur.role = role2.trim();
        i += 2;
        continue;
      }
      i += 1;
      continue;
    }
    // Org line without dates followed by "Role   2019 – 2022" on the next line.
    const next = lines[i + 1];
    if (next && DATE_RANGE.test(next.text) && !DATE_RANGE.test(t) && l.x <= baseX + 6 && t.length < 70 && !BULLET_GLYPH.test(t)
      && !/[.]$/.test(t) && (!cur || cur.blocks.length)) {
      const nt = next.text.trim();
      const nd = nt.match(DATE_RANGE);
      const roleText = nt.slice(0, nd.index).trim();
      cur = { org: t, dates: nt.slice(nd.index).trim(), role: roleText || null, blocks: [] };
      entries.push(cur);
      i += 2;
      if (!roleText) {
        const r = lines[i];
        if (r && r.text.trim().length < 70 && r.x <= baseX + 6 && !DATE_RANGE.test(r.text)) { cur.role = r.text.trim(); i += 1; }
      }
      continue;
    }
    if (!cur) { cur = { org: '', dates: '', role: null, blocks: [] }; entries.push(cur); }
    const start = i;
    while (i < lines.length && !(DATE_RANGE.test(lines[i].text) && lines[i].x <= baseX + 6)) {
      const nx = lines[i + 1];
      if (nx && DATE_RANGE.test(nx.text) && i > start && lines[i].x <= baseX + 6 && lines[i].text.trim().length < 70 && !/[.]$/.test(lines[i].text.trim())) break;
      i += 1;
    }
    cur.blocks.push(...toBlocks(lines.slice(start, i), baseX));
    if (i === start) i += 1;
  }
  return entries.filter((e) => e.org || e.role || e.blocks.length);
}

/** Most used font family of the body text, e.g. "Inter" or "DejaVuSerif". */
function bodyFont(lines) {
  const count = new Map();
  for (const l of lines) {
    const fam = String(l.font || '').split(/[-,]/)[0];
    if (fam) count.set(fam, (count.get(fam) || 0) + l.text.length);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

/** Phrases the base resume sets in bold inside normal text ("10+ years", "LangGraph"). */
function emphasisPhrases(lines) {
  const seen = new Set();
  for (const l of lines) for (const r of l.boldRuns || []) if (r.length <= 80) seen.add(r);
  return [...seen].sort((a, b) => b.length - a.length);
}

export function parseResume(lines) {
  const clean = lines.filter((l) => !PAGE_FOOTER.test(l.text.trim()));
  const sizes = clean.map((l) => l.size).sort((a, b) => a - b);
  const bodySize = sizes[Math.floor(sizes.length / 2)] || 10;
  const xs = clean.map((l) => Math.round(l.x)).sort((a, b) => a - b);
  const baseX = xs[Math.floor(xs.length * 0.1)] || 30;

  const headingAt = clean.map((l, k) => k > 0 && isHeading(l, bodySize));
  // The first heading that names a known section ends the header; caps lines before it are headlines.
  let headerEnd = clean.findIndex((l, k) => headingAt[k] && KNOWN_SECTION.test(collapseSpacedCaps(l.text)));
  if (headerEnd === -1) headerEnd = Math.min(3, clean.length);
  const header = clean.slice(0, headerEnd);
  const nameLine = header.reduce((a, b) => (b.size > a.size ? b : a), header[0]);
  const name = collapseSpacedCaps(nameLine.text);
  const contact = [];
  const headlines = [];
  const preface = [];
  for (const l of header) {
    if (l === nameLine) continue;
    const t = collapseSpacedCaps(l.text).trim();
    const isCaps = t === t.toUpperCase() && /[A-Z]{3}/.test(t);
    if (!preface.length && /@|\+?\d[\d\s()-]{7,}|linkedin|github|\bwww\.|https?:/i.test(t)) contact.push(t);
    else if (!preface.length && isCaps && t.length < 100) {
      const prev = headlines[headlines.length - 1];
      if (prev && t.length < 30 && l.x > baseX + 60 && !/[.]$/.test(prev)) headlines[headlines.length - 1] = `${prev} ${t}`;
      else headlines.push(t);
    } else preface.push(l);
  }

  const sections = [];
  if (preface.length) {
    // Text between the header and the first section (unlabelled summary, "Core Competencies:" ...).
    const blocks = toBlocks(preface, baseX);
    let curSec = { title: 'SUMMARY', type: 'paragraph', paragraphs: [], implicit: true };
    sections.push(curSec);
    for (const b of blocks) {
      if (b.type === 'label' || (b.type === 'bullets' && b.items.length === 1 && /:$/.test(b.items[0]))) {
        const title = (b.text || b.items[0]).replace(/:$/, '');
        curSec = { title, type: 'paragraph', paragraphs: [], implicit: true };
        sections.push(curSec);
      } else if (b.type === 'para') curSec.paragraphs.push(b.text);
      else if (b.type === 'bullets') curSec.paragraphs.push(...b.items);
    }
    for (const sec of sections) {
      // A run of short pipe lists collapses into one line.
      if (sec.paragraphs.length > 1 && sec.paragraphs.every((x) => !/[.]$/.test(x) || /\|/.test(x))) {
        sec.paragraphs = [sec.paragraphs.join(' ').replace(/\s*\|\s*/g, ' | ').replace(/^\|\s*/, '')];
      }
    }
  }

  let idx = headerEnd;
  while (idx < clean.length) {
    const title = collapseSpacedCaps(clean[idx].text).trim().replace(/:$/, '');
    let end = idx + 1;
    while (end < clean.length && !headingAt[end]) end += 1;
    const body = clean.slice(idx + 1, end);
    const type = sectionType(title);
    if (type === 'experience') sections.push({ title, type, entries: parseExperience(body, baseX) });
    else if (type === 'skills') sections.push({ title, type, groups: parseSkills(body) });
    else if (type === 'paragraph') sections.push({ title, type, paragraphs: [body.map((l) => l.text.trim()).join(' ')] });
    else {
      // Centered "Core Competencies:" style blocks become a pipe-separated paragraph.
      sections.push({ title, type: 'list', blocks: toBlocks(body, baseX) });
    }
    idx = end;
  }

  return {
    name, headlines, contact, sections,
    layout: { align: nameLine.x > baseX + 80 ? 'center' : 'left', font: bodyFont(clean), pages: Math.max(1, ...lines.map((l) => l.page || 1)) },
    emphasis: emphasisPhrases(clean),
  };
}
