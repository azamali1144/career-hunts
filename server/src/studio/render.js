import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import PDFDocument from 'pdfkit';
import {
  Document, Packer, Paragraph, TextRun, AlignmentType, BorderStyle, TabStopType,
} from 'docx';

const require = createRequire(import.meta.url);
const fontDir = path.join(path.dirname(require.resolve('@fontsource/inter/package.json')), 'files');
const FONTS = {
  regular: path.join(fontDir, 'inter-latin-400-normal.woff'),
  medium: path.join(fontDir, 'inter-latin-500-normal.woff'),
  semibold: path.join(fontDir, 'inter-latin-600-normal.woff'),
  bold: path.join(fontDir, 'inter-latin-700-normal.woff'),
  italic: path.join(fontDir, 'inter-latin-400-italic.woff'),
};

const INK = '#111111';
const MUTED = '#444444';
const RULE = '#9a9a9a';

function newPdf(file, title) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 40, bottom: 42, left: 46, right: 46 }, info: { Title: title, Producer: 'career-hunts' } });
  for (const [k, f] of Object.entries(FONTS)) doc.registerFont(k, f);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const stream = fs.createWriteStream(file);
  doc.pipe(stream);
  const done = new Promise((resolve, reject) => { stream.on('finish', resolve); stream.on('error', reject); });
  return { doc, done };
}

/**
 * Single-column, ATS-parsable PDF that follows the base resume's structure:
 * same header order, same section order and headings, same bullet grouping.
 */
export async function renderResumePdf(resume, file) {
  const { doc, done } = newPdf(file, `${resume.name} - Resume`);
  const W = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const L = doc.page.margins.left;
  const align = resume.layout?.align === 'center' ? 'center' : 'left';

  doc.font('bold').fontSize(20).fillColor(INK).text(resume.name, { align, characterSpacing: 0.5 });
  for (const h of resume.headlines || []) doc.moveDown(0.15).font('semibold').fontSize(10.5).fillColor(INK).text(h, { align });
  for (const c of resume.contact || []) doc.moveDown(0.15).font('regular').fontSize(9).fillColor(MUTED).text(c, { align });

  const heading = (title) => {
    doc.moveDown(0.7);
    if (doc.y > doc.page.height - 90) doc.addPage();
    doc.font('bold').fontSize(10.5).fillColor(INK).text(title.toUpperCase(), L, doc.y, { characterSpacing: 0.6 });
    const y = doc.y + 1.5;
    doc.moveTo(L, y).lineTo(L + W, y).lineWidth(0.6).strokeColor(RULE).stroke();
    doc.y = y + 4;
  };
  const body = (t, opts = {}) => doc.font(opts.font || 'regular').fontSize(opts.size || 9.4).fillColor(opts.color || INK)
    .text(t, opts.x ?? L, doc.y, { width: opts.width ?? W, align: opts.align || 'left', lineGap: 1.4 });
  const bullets = (items, indent = 10) => {
    for (const it of items) {
      const y = doc.y;
      doc.font('regular').fontSize(9.4).fillColor(INK).text('•', L + indent - 8, y, { lineBreak: false });
      body(it, { x: L + indent, width: W - indent });
      doc.moveDown(0.15);
    }
  };

  for (const s of resume.sections) {
    heading(s.title);
    if (s.type === 'paragraph') for (const p of s.paragraphs) { body(p); doc.moveDown(0.2); }
    if (s.type === 'skills') {
      for (const g of s.groups) {
        const y = doc.y;
        if (g.label) {
          doc.font('semibold').fontSize(9.4).fillColor(INK).text(`${g.label}: `, L, y, { continued: true, width: W, lineGap: 1.4 });
          doc.font('regular').text(g.items.join(', '));
        } else body(g.items.join(', '));
        doc.moveDown(0.15);
      }
    }
    if (s.type === 'experience') {
      for (const e of s.entries) {
        doc.moveDown(0.35);
        if (doc.y > doc.page.height - 100) doc.addPage();
        const y = doc.y;
        doc.font('bold').fontSize(10).fillColor(INK).text(e.org || '', L, y, { width: W - 120 });
        const afterOrg = doc.y;
        if (e.dates) doc.font('medium').fontSize(9.2).fillColor(MUTED).text(e.dates, L + W - 120, y, { width: 120, align: 'right' });
        doc.y = Math.max(afterOrg, doc.y);
        if (e.role) doc.font('semibold').fontSize(9.6).fillColor(INK).text(e.role, L, doc.y, { width: W });
        doc.moveDown(0.2);
        for (const b of e.blocks) {
          if (b.type === 'para') {
            if (b.role === 'tech') {
              const [lab, ...rest] = b.text.split(':');
              doc.font('semibold').fontSize(9).fillColor(MUTED).text(`${lab}:`, L + 10, doc.y, { continued: true, width: W - 10, lineGap: 1.2 });
              doc.font('italic').text(rest.join(':'));
            } else body(b.text);
            doc.moveDown(0.2);
          } else if (b.type === 'label') {
            doc.moveDown(0.1);
            doc.font(b.role === 'project' ? 'semibold' : 'bold').fontSize(9.6).fillColor(INK).text(b.text, L + (b.role === 'project' ? 4 : 0), doc.y, { width: W });
            doc.moveDown(0.1);
          } else bullets(b.items, b.role === 'project' ? 22 : 12);
        }
      }
    }
    if (s.type === 'list') {
      for (const b of s.blocks) {
        if (b.type === 'bullets') bullets(b.items);
        else if (b.type === 'label') body(b.text, { font: 'semibold' });
        else body(b.text);
        doc.moveDown(0.15);
      }
    }
  }
  doc.end();
  await done;
  return file;
}

/** DOCX version with the same structure (Word-friendly for portals that want .docx). */
export async function renderResumeDocx(resume, file) {
  const center = resume.layout?.align === 'center' ? AlignmentType.CENTER : AlignmentType.LEFT;
  const P = (children, opts = {}) => new Paragraph({ children, spacing: { after: 60 }, ...opts });
  const T = (text, o = {}) => new TextRun({ text, font: 'Inter', size: o.size || 19, bold: o.bold, italics: o.italics, color: o.color });
  const out = [
    P([T(resume.name, { bold: true, size: 40 })], { alignment: center }),
    ...(resume.headlines || []).map((h) => P([T(h, { bold: true, size: 21 })], { alignment: center })),
    ...(resume.contact || []).map((c) => P([T(c, { size: 18, color: '444444' })], { alignment: center })),
  ];
  const heading = (t) => out.push(new Paragraph({
    children: [T(t.toUpperCase(), { bold: true, size: 21 })],
    spacing: { before: 220, after: 80 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '9A9A9A', space: 2 } },
  }));
  const bullet = (t, level = 0) => out.push(new Paragraph({ children: [T(t)], bullet: { level }, spacing: { after: 40 } }));
  for (const s of resume.sections) {
    heading(s.title);
    if (s.type === 'paragraph') s.paragraphs.forEach((p) => out.push(P([T(p)])));
    if (s.type === 'skills') s.groups.forEach((g) => out.push(P([T(g.label ? `${g.label}: ` : '', { bold: true }), T(g.items.join(', '))])));
    if (s.type === 'experience') {
      for (const e of s.entries) {
        out.push(new Paragraph({
          children: [T(e.org || '', { bold: true, size: 20 }), T(`\t${e.dates || ''}`, { color: '444444' })],
          tabStops: [{ type: TabStopType.RIGHT, position: 10000 }],
          spacing: { before: 120, after: 20 },
        }));
        if (e.role) out.push(P([T(e.role, { bold: true })]));
        for (const b of e.blocks) {
          if (b.type === 'bullets') b.items.forEach((it) => bullet(it));
          else if (b.type === 'label') out.push(P([T(b.text, { bold: true })]));
          else if (b.role === 'tech') out.push(P([T(b.text, { italics: true, color: '444444' })]));
          else out.push(P([T(b.text)]));
        }
      }
    }
    if (s.type === 'list') {
      for (const b of s.blocks) {
        if (b.type === 'bullets') b.items.forEach((it) => bullet(it));
        else out.push(P([T(b.text, { bold: b.type === 'label' })]));
      }
    }
  }
  const doc = new Document({ creator: 'career-hunts', title: `${resume.name} - Resume`, sections: [{ properties: { page: { margin: { top: 700, bottom: 700, left: 800, right: 800 } } }, children: out }] });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, await Packer.toBuffer(doc));
  return file;
}

/** Cover letter PDF: sender block from the resume header, date, body paragraphs. */
export async function renderCoverLetterPdf({ name, contact = [], text }, file) {
  const { doc, done } = newPdf(file, `${name} - Cover Letter`);
  const W = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  doc.font('bold').fontSize(16).fillColor(INK).text(name);
  for (const c of contact) doc.font('regular').fontSize(9).fillColor(MUTED).text(c);
  doc.moveDown(1).font('regular').fontSize(9.5).fillColor(MUTED)
    .text(new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }));
  doc.moveDown(1);
  for (const para of String(text).split(/\n\s*\n/)) {
    doc.font('regular').fontSize(10.5).fillColor(INK).text(para.trim(), { width: W, lineGap: 2.5, align: 'left' });
    doc.moveDown(0.8);
  }
  doc.end();
  await done;
  return file;
}
