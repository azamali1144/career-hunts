import path from 'node:path';
import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';
import {
  Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle, TabStopType, ShadingType,
} from 'docx';

const require = createRequire(import.meta.url);
const pkgDir = (name) => path.dirname(require.resolve(`${name}/package.json`));
const inter = (w, s = 'normal') => path.join(pkgDir('@fontsource/inter'), 'files', `inter-latin-${w}-${s}.woff`);
const sans3 = (w, s = 'normal') => path.join(pkgDir('@fontsource/source-sans-3'), 'files', `source-sans-3-latin-${w}-${s}.woff`);
const dejavu = (f) => path.join(pkgDir('dejavu-fonts-ttf'), 'ttf', `${f}.ttf`);

/**
 * Two resume looks, picked from the base resume's own typography:
 * - modern: left-aligned sans (Inter) with bold keywords, thick rule under the header
 * - classic: centered serif with navy small caps and shaded section bars
 */
const STYLES = {
  modern: {
    pageSize: 'A4',
    margins: { top: 30, bottom: 34, left: 30, right: 40 },
    fonts: { regular: inter(400), medium: inter(500), semibold: inter(600), bold: inter(700), italic: inter(400, 'italic'), bolditalic: inter(700, 'italic') },
    docxFont: 'Inter',
    ink: '#111111',
    muted: '#333333',
  },
  classic: {
    pageSize: 'LETTER',
    margins: { top: 36, bottom: 36, left: 36, right: 36 },
    fonts: { regular: dejavu('DejaVuSerif'), bold: dejavu('DejaVuSerif-Bold'), italic: dejavu('DejaVuSerif-Italic'), bolditalic: dejavu('DejaVuSerif-BoldItalic') },
    docxFont: 'DejaVu Serif',
    ink: '#000000',
    navy: '#1F3864',
    blue: '#2F5496',
    shade: '#F2F2F2',
    muted: '#7F7F7F',
  },
};

export function resumeStyle(resume) {
  const font = resume.layout?.font || '';
  if (/serif|times|cambria|georgia|garamond|book/i.test(font) && !/sans/i.test(font)) return 'classic';
  if (!font && resume.layout?.align === 'center') return 'classic';
  return 'modern';
}

/** A pdfkit document whose output is collected in memory; `done` resolves to the PDF bytes. */
function newPdf(title, style, scale = 1) {
  const doc = new PDFDocument({ autoFirstPage: false, info: { Title: title, Producer: 'career-hunts' } });
  for (const [k, f] of Object.entries(style.fonts)) doc.registerFont(k, f);
  if (scale !== 1) {
    const setSize = doc.fontSize.bind(doc);
    doc.fontSize = (n) => setSize(n * scale);
  }
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => { doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject); });
  return { doc, done };
}

const isWordChar = (c) => /[A-Za-z0-9]/.test(c || '');

/** Split text into plain and emphasised runs. Phrases match whole words, longest first. */
export function emphasisRuns(text, phrases = []) {
  const marks = new Array(text.length).fill(false);
  for (const p of [...phrases].sort((a, b) => b.length - a.length)) {
    if (!p || p.length < 2) continue;
    let from = 0;
    for (;;) {
      const at = text.indexOf(p, from);
      if (at === -1) break;
      from = at + p.length;
      if (isWordChar(p[0]) && isWordChar(text[at - 1])) continue;
      if (isWordChar(p[p.length - 1]) && isWordChar(text[at + p.length])) continue;
      if (marks.slice(at, at + p.length).some(Boolean)) continue;
      for (let k = at; k < at + p.length; k += 1) marks[k] = true;
    }
  }
  const runs = [];
  for (let k = 0; k < text.length; k += 1) {
    const last = runs[runs.length - 1];
    if (last && last.em === marks[k]) last.t += text[k];
    else runs.push({ t: text[k], em: marks[k] });
  }
  return runs;
}

/** Phrases worth carrying over: skip single lowercase words ("backend") that would bold every mention. */
const usablePhrases = (resume) => (resume.emphasis || []).filter((p) => /[A-Z0-9%+]/.test(p) || /\s/.test(p));

/** Write runs of text with pdfkit's continued mode. Each run: { t, font, color, underline }. */
function writeRuns(doc, runs, x, y, opts) {
  // pdfkit drops whitespace at the start of a continued run, so move it onto the previous run.
  const list = [];
  for (const r of runs) {
    if (!r.t) continue;
    const lead = r.t.match(/^\s+/)?.[0] || '';
    if (lead && list.length) list[list.length - 1].t += lead;
    const t = list.length ? r.t.slice(lead.length) : r.t;
    if (t) list.push({ ...r, t });
  }
  if (!list.length) return;
  list.forEach((r, k) => {
    doc.font(r.font).fillColor(r.color);
    const o = { ...opts, continued: k < list.length - 1, underline: Boolean(r.underline) };
    if (k === 0) doc.text(r.t, x, y, o);
    else doc.text(r.t, o);
  });
}

/** Small caps drawn by hand: first letter of each word full size, other letters uppercase and smaller. */
function smallCaps(doc, text, { y, size, font, color, x, width, align = 'center', spacing = 0, ratio = 0.8 }) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  const pieces = (w) => {
    const out = [];
    [...w].forEach((ch, k) => {
      const small = /[a-z]/i.test(ch) && k > 0 && /[A-Za-z]/.test(w[k - 1]);
      const t = small ? ch.toUpperCase() : ch.toUpperCase();
      const s = small ? size * ratio : size;
      const last = out[out.length - 1];
      if (last && last.s === s) last.t += t; else out.push({ t, s });
    });
    return out;
  };
  doc.font(font);
  const widthOf = (ps) => ps.reduce((a, p) => a + doc.fontSize(p.s).widthOfString(p.t, { characterSpacing: spacing }), 0);
  const space = doc.fontSize(size).widthOfString(' ', { characterSpacing: spacing });
  const lines = [];
  let cur = [];
  let curW = 0;
  for (const w of words) {
    const ps = pieces(w);
    const ww = widthOf(ps);
    if (cur.length && curW + space + ww > width) { lines.push({ items: cur, w: curW }); cur = []; curW = 0; }
    curW += (cur.length ? space : 0) + ww;
    cur.push({ ps, ww });
  }
  if (cur.length) lines.push({ items: cur, w: curW });
  const ascent = (s) => (doc._font.ascender / 1000) * s;
  const lineH = size * 1.3;
  lines.forEach((ln, i) => {
    let cx = align === 'center' ? x + (width - ln.w) / 2 : x;
    const top = y + i * lineH;
    ln.items.forEach((it, k) => {
      if (k) cx += space;
      for (const p of it.ps) {
        doc.font(font).fontSize(p.s).fillColor(color)
          .text(p.t, cx, top + ascent(size) - ascent(p.s), { lineBreak: false, characterSpacing: spacing });
        cx += doc.widthOfString(p.t, { characterSpacing: spacing });
      }
    });
  });
  return y + lines.length * lineH;
}

function startPages(doc, style, { laterTop } = {}) {
  const first = { size: style.pageSize, margins: { ...style.margins } };
  doc.addPage(first);
  // Pages added when text overflows reuse these options, so later pages can get room for a running header.
  first.margins = { ...style.margins, top: laterTop ?? style.margins.top };
  return () => doc.continueOnNewPage();
}

const ensureSpace = (doc, need, newPage) => { if (doc.y + need > doc.page.maxY()) newPage(); };

/* ------------------------------------------------------------------ modern */

async function renderModern(resume, scale = 1) {
  const st = STYLES.modern;
  const { doc, done } = newPdf(`${resume.name} - Resume`, st, scale);
  const newPage = startPages(doc, st);
  let pages = 1;
  doc.on('pageAdded', () => { pages += 1; });
  const L = st.margins.left;
  const W = doc.page.width - L - st.margins.right;
  const phrases = usablePhrases(resume);
  const SIZE = 10;
  const GAP = 1.9 * scale;

  const rich = (text, { x = L, width = W, size = SIZE, boldLabel = false, font = 'regular', color = st.ink, align = 'left', plain = false } = {}) => {
    const use = plain ? [] : phrases;
    let runs = emphasisRuns(text, use).map((r) => ({ t: r.t, font: r.em ? 'bold' : font, color }));
    const m = boldLabel && text.match(/^([^:]{2,45}:)(\s.*)$/s);
    if (m) runs = [{ t: m[1], font: 'bold', color }, ...emphasisRuns(m[2], use).map((r) => ({ t: r.t, font: r.em ? 'bold' : font, color }))];
    doc.fontSize(size);
    writeRuns(doc, runs, x, doc.y, { width, lineGap: GAP, align });
  };
  const bullets = (items, { indent = 18, size = SIZE, boldLabel = false, plain = false } = {}) => {
    for (const it of items) {
      ensureSpace(doc, 14, newPage);
      const y = doc.y;
      doc.font('bold').fontSize(size).fillColor(st.ink).text('•', L + indent - 10, y, { lineBreak: false });
      doc.y = y;
      rich(it, { x: L + indent, width: W - indent, size, boldLabel, plain });
      doc.moveDown(0.12);
    }
  };
  const heading = (title) => {
    doc.moveDown(0.55);
    ensureSpace(doc, 60, newPage);
    doc.font('bold').fontSize(12).fillColor(st.ink).text(title.toUpperCase(), L, doc.y, { width: W });
    const y = doc.y + 1;
    doc.moveTo(L, y).lineTo(L + W, y).lineWidth(0.8).strokeColor('#222222').stroke();
    doc.y = y + 4;
  };

  doc.font('bold').fontSize(25).fillColor(st.ink).text(resume.name.toUpperCase(), L + 4, doc.y, { width: W });
  for (const h of resume.headlines || []) doc.font('bold').fontSize(16).fillColor(st.ink).text(h.toUpperCase(), L, doc.y + 2, { width: W });
  doc.moveDown(0.25);
  for (const c of resume.contact || []) doc.font('regular').fontSize(10.5).fillColor(st.ink).text(c.toUpperCase(), L + 4, doc.y, { width: W, characterSpacing: 0.2 });
  const ry = doc.y + 8;
  doc.moveTo(L, ry).lineTo(L + W, ry).lineWidth(2.2).strokeColor('#111111').stroke();
  doc.y = ry;

  for (const s of resume.sections) {
    heading(s.title);
    if (s.type === 'paragraph') for (const p of s.paragraphs) { rich(p); doc.moveDown(0.25); }
    if (s.type === 'skills') bullets(s.groups.map((g) => (g.label ? `${g.label}: ${g.items.join(', ')}` : g.items.join(', '))), { boldLabel: true, indent: 20, plain: true });
    if (s.type === 'experience') {
      s.entries.forEach((e, i) => {
        if (i) doc.moveDown(0.45);
        ensureSpace(doc, 70, newPage);
        const y = doc.y;
        doc.font('bold').fontSize(10.2).fillColor(st.ink).text(e.org || '', L + 2, y, { width: W - 130 });
        const afterOrg = doc.y;
        if (e.dates) doc.font('bold').fontSize(10.2).fillColor(st.ink).text(e.dates, L + W - 130, y, { width: 130, align: 'right' });
        doc.y = Math.max(afterOrg, doc.y);
        if (e.role) doc.font('semibold').fontSize(10.2).fillColor(st.ink).text(e.role, L + 2, doc.y, { width: W });
        doc.moveDown(0.2);
        for (const b of e.blocks) {
          if (b.type === 'bullets') bullets(b.items, { indent: 30, size: 9.4 });
          else if (b.type === 'label') { doc.font('semibold').fontSize(9.8).fillColor(st.ink).text(b.text, L + 2, doc.y, { width: W }); doc.moveDown(0.1); }
          else if (b.role === 'tech') {
            const [lab, ...rest] = b.text.split(':');
            doc.fontSize(9.2);
            writeRuns(doc, [{ t: `${lab}:`, font: 'semibold', color: st.muted }, { t: rest.join(':'), font: 'italic', color: st.muted }], L + 20, doc.y, { width: W - 20, lineGap: GAP });
            doc.moveDown(0.15);
          } else { rich(b.text, { x: L + 2, width: W - 2 }); doc.moveDown(0.2); }
        }
      });
    }
    if (s.type === 'list') {
      const education = /educat/i.test(s.title);
      for (const b of s.blocks) {
        if (b.type === 'bullets' && education) {
          for (const it of b.items) {
            const m = it.match(/^(.+?\))[,\s]+(.+)$/) || it.match(/^(.+?),\s+(.+)$/);
            doc.moveDown(0.2);
            doc.font('bolditalic').fontSize(10.2).fillColor(st.ink).text(m ? `${m[1]},` : it, L + 4, doc.y, { width: W });
            if (m) doc.font('regular').fontSize(10.2).text(m[2], L + 2, doc.y, { width: W });
          }
        } else if (b.type === 'bullets') bullets(b.items, { boldLabel: true, size: 10.2, plain: true });
        else if (b.type === 'label') { doc.font('bolditalic').fontSize(10.2).fillColor(st.ink).text(b.text, L + 4, doc.y, { width: W }); }
        else rich(b.text, { size: 10.2, plain: true });
        doc.moveDown(0.1);
      }
    }
  }
  doc.end();
  return { data: await done, pages };
}

/* ----------------------------------------------------------------- classic */

async function renderClassic(resume, scale = 1) {
  const st = STYLES.classic;
  const { doc, done } = newPdf(`${resume.name} - Resume`, st, scale);
  const L = st.margins.left;
  let W = 0;
  const SIZE = 9.4;
  const GAP = 1.6 * scale;
  const phrases = usablePhrases(resume);
  const displayName = resume.name.toUpperCase();

  const newPage = startPages(doc, st, { laterTop: 56 });
  W = doc.page.width - L - st.margins.right;
  let pageNo = 1;
  doc.on('pageAdded', () => {
    pageNo += 1;
    const top = 30;
    doc.font('bold').fontSize(13).fillColor(st.ink).text(displayName, L, top, { lineBreak: false });
    const label = 'P a g e';
    doc.font('regular').fontSize(10.5);
    const numW = doc.font('bold').widthOfString(` | ${pageNo}`);
    const labW = doc.font('regular').widthOfString(label);
    const right = L + W;
    doc.font('regular').fillColor(st.muted).text(label, right - numW - labW, top + 2, { lineBreak: false });
    doc.font('bold').fillColor(st.ink).text(` | ${pageNo}`, right - numW, top + 2, { lineBreak: false });
    doc.moveTo(L, top + 17).lineTo(right, top + 17).lineWidth(1.2).strokeColor(st.navy).stroke();
    doc.x = L;
    doc.y = top + 26;
  });

  const rich = (text, { x = L, width = W, size = SIZE, align = 'justify', font = 'regular', color = st.ink, emColor = st.ink } = {}) => {
    const runs = emphasisRuns(text, phrases).map((r) => ({ t: r.t, font: r.em ? 'bold' : font, color: r.em ? emColor : color }));
    doc.fontSize(size);
    writeRuns(doc, runs, x, doc.y, { width, lineGap: GAP, align });
  };
  const bar = (title) => {
    doc.moveDown(0.35);
    ensureSpace(doc, 70, newPage);
    const y = doc.y;
    const h = 18;
    doc.rect(L, y, W, h).fill(st.shade);
    doc.moveTo(L, y).lineTo(L + W, y).lineWidth(0.6).strokeColor(st.navy).stroke();
    doc.moveTo(L, y + h).lineTo(L + W, y + h).lineWidth(1.5).strokeColor(st.navy).stroke();
    smallCaps(doc, title, { x: L, width: W, y: y + 3.5, size: 11.5, font: 'bold', color: st.navy });
    doc.x = L;
    doc.y = y + h + 6;
  };

  // Header
  let y = smallCaps(doc, resume.name, { x: L, width: W, y: doc.y, size: 22, font: 'bold', color: st.navy, spacing: 1.2 });
  doc.moveTo(L + 30, y - 1).lineTo(L + W - 30, y - 1).lineWidth(0.8).strokeColor(st.navy).stroke();
  y += 2;
  for (const c of resume.contact || []) {
    if (/linkedin|github|https?:|www\./i.test(c)) {
      doc.font('bold').fontSize(9.6).fillColor(st.ink).text(c, L, y, { width: W, align: 'center' });
      y = doc.y;
    } else y = smallCaps(doc, c, { x: L, width: W, y, size: 10, font: 'bold', color: st.ink, spacing: 0.8, ratio: 0.72 });
  }
  const heads = resume.headlines || [];
  if (heads.length) {
    const top = y + 6;
    // Measure by drawing in place: draw the shade first using an estimated height, then the text.
    const est = heads.reduce((a, h, k) => {
      const size = k === 0 ? 13 : 10.8;
      doc.font('bold').fontSize(size);
      const lines = Math.ceil(doc.widthOfString(h, { characterSpacing: 0.3 }) * 0.9 / (W - 20)) || 1;
      return a + lines * size * 1.3;
    }, 8);
    doc.rect(L, top, W, est).fill(st.shade);
    doc.moveTo(L, top).lineTo(L + W, top).lineWidth(0.6).strokeColor(st.navy).stroke();
    let hy = top + 4;
    heads.forEach((h, k) => { hy = smallCaps(doc, h, { x: L + 10, width: W - 20, y: hy, size: k === 0 ? 13 : 10.8, font: 'bold', color: st.navy }); });
    doc.moveTo(L, top + est).lineTo(L + W, top + est).lineWidth(1.5).strokeColor(st.navy).stroke();
    y = top + est;
  }
  doc.x = L;
  doc.y = y + 7;

  resume.sections.forEach((s, si) => {
    if (s.type === 'paragraph' && s.implicit) {
      if (si > 0) {
        doc.moveDown(0.3);
        doc.font('bold').fontSize(SIZE + 0.4).fillColor(st.blue).text(`${s.title}:`, L, doc.y, { width: W, align: 'center' });
        for (const p of s.paragraphs) rich(p, { align: 'center' });
      } else for (const p of s.paragraphs) rich(p);
      doc.moveDown(0.2);
      return;
    }
    bar(s.title);
    if (s.type === 'paragraph') for (const p of s.paragraphs) { rich(p); doc.moveDown(0.25); }
    if (s.type === 'skills') {
      const labW = 160;
      for (const g of s.groups) {
        ensureSpace(doc, 26, newPage);
        const ty = doc.y;
        doc.font('regular').fontSize(SIZE).fillColor(st.blue).text(g.label ? `${g.label}:` : '', L + 6, ty, { width: labW - 12, lineGap: GAP });
        const afterLabel = doc.y;
        doc.font('regular').fontSize(SIZE).fillColor(st.ink).text(g.items.join(', ') + (/[.]$/.test(g.items.at(-1) || '') ? '' : '.'), L + labW, ty, { width: W - labW, lineGap: GAP, align: 'justify' });
        doc.y = Math.max(afterLabel, doc.y);
      }
      doc.moveDown(0.1);
    }
    if (s.type === 'experience') {
      s.entries.forEach((e, i) => {
        if (i) doc.moveDown(0.5);
        ensureSpace(doc, 80, newPage);
        const ty = doc.y;
        doc.font('bold').fontSize(9.8).fillColor(st.ink).text(e.org || '', L, ty, { width: W - 130 });
        const afterOrg = doc.y;
        if (e.dates) doc.font('bold').fontSize(9.8).fillColor(st.ink).text(e.dates, L + W - 130, ty, { width: 130, align: 'right' });
        doc.y = Math.max(afterOrg, doc.y);
        if (e.role) doc.font('bold').fontSize(9.6).fillColor(st.blue).text(e.role, L, doc.y, { width: W });
        doc.moveDown(0.1);
        for (const b of e.blocks) {
          if (b.type === 'para' && b.role === 'tech') {
            const [lab, ...rest] = b.text.split(':');
            doc.fontSize(SIZE);
            writeRuns(doc, [{ t: `${lab}:`, font: 'italic', color: st.blue }, { t: rest.join(':'), font: 'italic', color: st.ink }], L + 28, doc.y, { width: W - 28, lineGap: GAP, align: 'left' });
            doc.moveDown(0.1);
          } else if (b.type === 'para') { rich(b.text); doc.moveDown(0.1); }
          else if (b.type === 'label' && b.role === 'project') {
            doc.moveDown(0.25);
            ensureSpace(doc, 50, newPage);
            const py = doc.y;
            doc.rect(L + 10, py + 3.2, 3.6, 3.6).fill(st.blue);
            doc.font('regular').fontSize(SIZE).fillColor(st.blue).text(b.text, L + 28, py, { width: W - 28 });
          } else if (b.type === 'label') {
            doc.font('regular').fontSize(SIZE).fillColor(st.ink).text(b.text, L, doc.y, { width: W, underline: true });
          } else {
            for (const it of b.items) {
              ensureSpace(doc, 14, newPage);
              const by = doc.y;
              doc.font('regular').fontSize(SIZE - 0.6).fillColor(st.ink).text('o', L + 42, by, { lineBreak: false });
              doc.y = by;
              rich(it, { x: L + 62, width: W - 62 });
            }
          }
        }
      });
    }
    if (s.type === 'list') {
      const education = /educat/i.test(s.title);
      for (const b of s.blocks) {
        const items = b.type === 'bullets' ? b.items : [b.text];
        for (const it of items) {
          if (education) {
            const m = it.match(/^(.+),\s+([^,]+(?:,\s*[^,]+)?)$/);
            const head = phrases.find((p) => it.startsWith(p)) || (m ? m[1] : it);
            const rest = it.slice(head.length);
            // pdfkit can't center a line of mixed fonts (the runs overlap), so place it by hand.
            doc.fontSize(SIZE);
            const headW = doc.font('bold').widthOfString(head);
            const lineW = headW + doc.font('regular').widthOfString(rest);
            if (lineW <= W - 20) {
              const ey = doc.y;
              const ex = L + (W - lineW) / 2;
              doc.font('bold').fillColor(st.blue).text(head, ex, ey, { lineBreak: false });
              doc.font('regular').fillColor(st.ink).text(rest, ex + headW, ey, { width: W, lineGap: GAP });
            } else {
              doc.font('bold').fillColor(st.blue).text(head, L + 10, doc.y, { width: W - 20, lineGap: GAP, align: 'center' });
              doc.font('regular').fillColor(st.ink).text(rest.replace(/^[,\s]+/, ''), L + 10, doc.y, { width: W - 20, lineGap: GAP, align: 'center' });
            }
          } else rich(it, { align: 'center', x: L + 6, width: W - 12, emColor: st.blue });
          doc.moveDown(0.25);
        }
      }
    }
  });
  doc.end();
  return { data: await done, pages: pageNo };
}

/** Tailored resume PDF (bytes) in the same look as the base resume it came from. */
export async function renderResumePdf(resume) {
  return (await fitResume(resume)).data;
}

/**
 * Draw the resume, shrinking type a step at a time when the added keyword lines push it past
 * the base resume's page count. If even the smallest step is too long, full size is kept.
 */
async function fitResume(resume) {
  const draw = resumeStyle(resume) === 'classic' ? renderClassic : renderModern;
  const full = { ...(await draw(resume)), scale: 1 };
  const limit = resume.layout?.pages;
  if (!limit || full.pages <= limit) return full;
  for (const scale of [0.98, 0.96, 0.94, 0.92, 0.9]) {
    const out = await draw(resume, scale);
    if (out.pages <= limit) return { ...out, scale };
  }
  return full;
}

/** DOCX version with the same structure and the base resume's fonts and colours. */
export async function renderResumeDocx(resume) {
  const styleName = resumeStyle(resume);
  const st = STYLES[styleName];
  const { scale } = await fitResume(resume); // same type size as the PDF
  const classic = styleName === 'classic';
  const hex = (c) => (c || '#000000').replace('#', '');
  const align = classic ? AlignmentType.CENTER : AlignmentType.LEFT;
  const phrases = usablePhrases(resume);
  const T = (text, o = {}) => new TextRun({ text, font: st.docxFont, size: Math.round((o.size || (classic ? 19 : 20)) * scale), bold: o.bold, italics: o.italics, color: hex(o.color || st.ink), smallCaps: o.smallCaps, underline: o.underline ? {} : undefined, allCaps: o.allCaps });
  const richRuns = (text, o = {}) => emphasisRuns(text, phrases).map((r) => T(r.t, { ...o, bold: o.bold || r.em, color: r.em && o.emColor ? o.emColor : o.color }));
  const P = (children, opts = {}) => new Paragraph({ children, spacing: { after: 60 }, ...opts });
  const navyLine = (size = 8) => ({ style: BorderStyle.SINGLE, size, color: hex(st.navy || '#222222'), space: 2 });

  const out = [
    P([T(classic ? titleCaseName(resume.name) : resume.name.toUpperCase(), { bold: true, size: classic ? 44 : 50, color: classic ? st.navy : st.ink, smallCaps: classic })], { alignment: align }),
    ...(resume.contact || []).map((c) => P([T(classic && !/linkedin|https?:/i.test(c) ? titleCaseName(c) : c, { size: classic ? 19 : 21, bold: classic, smallCaps: classic && !/linkedin|https?:/i.test(c) })], { alignment: align, spacing: { after: 20 } })),
    ...(resume.headlines || []).map((h, k) => P([T(classic ? titleCaseName(h) : h.toUpperCase(), { bold: true, size: k === 0 ? (classic ? 26 : 32) : 22, color: classic ? st.navy : st.ink, smallCaps: classic })], {
      alignment: align,
      shading: classic ? { type: ShadingType.CLEAR, fill: hex(st.shade), color: 'auto' } : undefined,
    })),
  ];
  if (!classic) out.push(new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: '111111', space: 1 } } }));
  const heading = (t) => out.push(classic
    ? new Paragraph({ children: [T(titleCaseName(t), { bold: true, size: 23, color: st.navy, smallCaps: true })], alignment: AlignmentType.CENTER, spacing: { before: 200, after: 100 }, shading: { type: ShadingType.CLEAR, fill: hex(st.shade), color: 'auto' }, border: { top: navyLine(6), bottom: navyLine(12) } })
    : new Paragraph({ children: [T(t.toUpperCase(), { bold: true, size: 24 })], spacing: { before: 220, after: 80 }, border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '222222', space: 2 } } }));
  const bullet = (t, level = 0, o = {}) => out.push(new Paragraph({ children: o.label ? labelRuns(t) : richRuns(t), bullet: { level }, spacing: { after: 40 }, alignment: classic ? AlignmentType.JUSTIFIED : AlignmentType.LEFT }));
  const labelRuns = (t) => {
    const m = t.match(/^([^:]{2,45}:)(\s.*)$/s);
    return m ? [T(m[1], { bold: true }), ...richRuns(m[2])] : richRuns(t);
  };
  resume.sections.forEach((s, si) => {
    if (classic && s.type === 'paragraph' && s.implicit) {
      if (si > 0) out.push(P([T(`${s.title}:`, { bold: true, color: st.blue })], { alignment: AlignmentType.CENTER }));
      s.paragraphs.forEach((p) => out.push(P(richRuns(p), { alignment: si > 0 ? AlignmentType.CENTER : AlignmentType.JUSTIFIED })));
      return;
    }
    heading(s.title);
    if (s.type === 'paragraph') s.paragraphs.forEach((p) => out.push(P(richRuns(p), { alignment: classic ? AlignmentType.JUSTIFIED : AlignmentType.LEFT })));
    if (s.type === 'skills') {
      if (classic) s.groups.forEach((g) => out.push(P([T(g.label ? `${g.label}:  ` : '', { color: st.blue }), T(g.items.join(', '))])));
      else s.groups.forEach((g) => bullet(g.label ? `${g.label}: ${g.items.join(', ')}` : g.items.join(', '), 0, { label: true }));
    }
    if (s.type === 'experience') {
      for (const e of s.entries) {
        out.push(new Paragraph({
          children: [T(e.org || '', { bold: true }), T(`\t${e.dates || ''}`, { bold: true })],
          tabStops: [{ type: TabStopType.RIGHT, position: classic ? 10800 : 10900 }],
          spacing: { before: 140, after: 20 },
        }));
        if (e.role) out.push(P([T(e.role, { bold: true, color: classic ? st.blue : st.ink })]));
        for (const b of e.blocks) {
          if (b.type === 'bullets') b.items.forEach((it) => bullet(it, classic ? 1 : 0));
          else if (b.type === 'label' && b.role === 'project') out.push(P([T(`▪ ${b.text}`, { color: classic ? st.blue : st.ink, bold: !classic })], { indent: { left: 200 } }));
          else if (b.type === 'label') out.push(P([T(b.text, { underline: classic, bold: !classic })]));
          else if (b.role === 'tech') {
            const [lab, ...rest] = b.text.split(':');
            out.push(P([T(`${lab}:`, { italics: true, color: classic ? st.blue : st.muted }), T(rest.join(':'), { italics: true })], { indent: { left: 400 } }));
          } else out.push(P(richRuns(b.text), { alignment: classic ? AlignmentType.JUSTIFIED : AlignmentType.LEFT }));
        }
      }
    }
    if (s.type === 'list') {
      for (const b of s.blocks) {
        const items = b.type === 'bullets' ? b.items : [b.text];
        if (classic) items.forEach((it) => out.push(P(richRuns(it, { emColor: st.blue }), { alignment: AlignmentType.CENTER })));
        else if (b.type === 'bullets' && !/educat/i.test(s.title)) items.forEach((it) => bullet(it, 0, { label: true }));
        else items.forEach((it) => out.push(P(richRuns(it))));
      }
    }
  });
  const m = classic ? 720 : 600;
  const doc = new Document({ creator: 'career-hunts', title: `${resume.name} - Resume`, sections: [{ properties: { page: { margin: { top: m, bottom: m, left: m, right: m } } }, children: out }] });
  return Packer.toBuffer(doc);
}

function titleCaseName(s) {
  return String(s).toLowerCase().replace(/(^|[\s(/&•-])([a-z])/g, (_m, a, b) => a + b.toUpperCase());
}

/* ------------------------------------------------------------ cover letter */

const LETTER = {
  pageSize: 'A4',
  margins: { top: 34, bottom: 36, left: 40, right: 40 },
  fonts: { regular: sans3(400), semibold: sans3(600), bold: sans3(700), italic: sans3(400, 'italic') },
  ink: '#111111',
  accent: '#0070C0',
};

/**
 * Cover letter PDF: centered name, address and contact line, a rule, the recipient block in
 * blue, then the letter. No date. Lines starting with "•" or "-" become bullets, and the
 * job title and company name are set in blue wherever they appear.
 */
export async function renderCoverLetterPdf(letter) {
  // Shrink type and spacing a step at a time until the letter fits on one page.
  const steps = [[10.5, 2.4, 0.8], [10.2, 2, 0.7], [9.9, 1.6, 0.6], [9.6, 1.2, 0.5]];
  let out;
  for (const [size, gap, para] of steps) {
    out = await drawCoverLetter(letter, { SIZE: size, GAP: gap, PARA: para });
    if (out.pages === 1) break;
  }
  return out.data;
}

async function drawCoverLetter({ name, address, phone, email, recipient = [], highlight = [], text }, { SIZE, GAP, PARA }) {
  const st = LETTER;
  const { doc, done } = newPdf(`${name} - Cover Letter`, st);
  let pages = 1;
  const newPage = startPages(doc, st);
  doc.on('pageAdded', () => { pages += 1; });
  const L = st.margins.left;
  const W = doc.page.width - L - st.margins.right;
  const marks = highlight.filter((h) => h && h.length > 1).sort((a, b) => b.length - a.length);

  smallCaps(doc, name, { x: L, width: W, y: doc.y + 8, size: 20, font: 'bold', color: st.ink, ratio: 0.78 });
  doc.x = L;
  doc.y += 0;
  let y = doc.y + 30;
  doc.y = y;
  for (const line of [address, [phone, email].filter(Boolean).join(' | ')].filter(Boolean)) {
    doc.font('regular').fontSize(SIZE).fillColor(st.ink).text(line, L, doc.y + 3, { width: W, align: 'center' });
  }
  y = doc.y + 8;
  doc.moveTo(L, y).lineTo(L + W, y).lineWidth(0.9).strokeColor('#111111').stroke();
  doc.y = y + 16;

  for (const r of recipient.filter(Boolean)) doc.font('regular').fontSize(SIZE).fillColor(st.accent).text(r, L, doc.y, { width: W, lineGap: GAP });
  if (recipient.length) doc.moveDown(PARA + 0.2);

  const runsFor = (t) => emphasisRuns(t, marks).map((r) => ({ t: r.t, font: 'regular', color: r.em ? st.accent : st.ink }));
  const paras = String(text).replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  for (const para of paras) {
    const lines = para.split('\n');
    const bulletLines = lines.filter((l) => /^\s*([•●▪*-])\s+/.test(l));
    if (bulletLines.length) {
      for (const l of lines) {
        ensureSpace(doc, 16, newPage);
        const m = l.match(/^\s*([•●▪*-])\s+(.*)$/);
        if (!m) { doc.fontSize(SIZE); writeRuns(doc, runsFor(l.trim()), L, doc.y, { width: W, lineGap: GAP, align: 'justify' }); continue; }
        const by = doc.y;
        doc.circle(L + 30, by + SIZE * 0.62, 2.4).fill(st.ink);
        doc.y = by;
        doc.fontSize(SIZE);
        writeRuns(doc, runsFor(m[2]), L + 54, by, { width: W - 54, lineGap: GAP, align: 'justify' });
        doc.moveDown(0.15);
      }
    } else if (lines.length > 1 && lines.every((l) => l.trim().length < 60)) {
      // Sign-off block ("Sincerely," / name / Enclosure): keep the line breaks.
      ensureSpace(doc, lines.length * 16, newPage);
      for (const l of lines) doc.font('regular').fontSize(SIZE).fillColor(st.ink).text(l.trim(), L, doc.y, { width: W, lineGap: GAP });
    } else {
      ensureSpace(doc, 30, newPage);
      doc.fontSize(SIZE);
      writeRuns(doc, runsFor(lines.join(' ').trim()), L, doc.y, { width: W, lineGap: GAP, align: 'justify' });
    }
    doc.moveDown(PARA);
  }
  doc.end();
  return { data: await done, pages };
}
