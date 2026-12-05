import fs from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const BOLD_FONT = /bold|black|heavy/i;
const stripSubset = (name) => String(name || '').replace(/^[A-Z]{6}\+/, '');

/** Real font name (e.g. "Inter-SemiBold") of a pdf.js font id, once the page's operator list is loaded. */
function realFontName(page, id) {
  try { return stripSubset(page.commonObjs.get(id)?.name); } catch { return ''; }
}

/**
 * Extract text lines from a PDF, keeping reading order and basic font info per line
 * (font size and bold flag), which the resume parser uses to find headings.
 * Each line also carries its real font name and the bold phrases inside mixed-weight
 * lines (`boldRuns`), so tailored copies can keep the base resume's typography.
 */
export async function extractPdfLines(source) {
  const bytes = typeof source === 'string' ? fs.readFileSync(source) : source;
  const data = new Uint8Array(bytes.buffer ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes);
  const pdf = await getDocument({ data, useSystemFonts: true, isEvalSupported: false, fontExtraProperties: true }).promise;
  const lines = [];
  for (let p = 1; p <= pdf.numPages; p += 1) {
    const page = await pdf.getPage(p);
    await page.getOperatorList(); // loads the fonts so their real names can be read
    const content = await page.getTextContent();
    const fontNames = new Map();
    const fontOf = (id) => {
      if (!fontNames.has(id)) fontNames.set(id, realFontName(page, id));
      return fontNames.get(id);
    };
    const styles = content.styles || {};
    const rows = new Map();
    for (const item of content.items) {
      if (!('str' in item)) continue;
      const y = Math.round(item.transform[5]);
      const key = [...rows.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
      if (!rows.has(key)) rows.set(key, []);
      rows.get(key).push({
        x: item.transform[4],
        str: item.str,
        size: Math.abs(item.transform[0]) || item.height || 10,
        font: styles[item.fontName]?.fontFamily || item.fontName || '',
        fontName: item.fontName || '',
        realFont: fontOf(item.fontName),
        hasEOL: item.hasEOL,
        width: item.width,
      });
    }
    const ys = [...rows.keys()].sort((a, b) => b - a);
    for (const y of ys) {
      const items = rows.get(y).sort((a, b) => a.x - b.x);
      let text = '';
      let lastEnd = null;
      const parts = [];
      for (const it of items) {
        const gap = lastEnd == null ? Infinity : it.x - lastEnd;
        if (lastEnd != null && gap > 1.5 && !text.endsWith(' ') && !it.str.startsWith(' ')) {
          text += gap > 30 ? '    ' : ' ';
        }
        // Runs separated by a visible gap become separate cells (used for 2-column skill tables).
        if (!parts.length || gap > 6) parts.push({ x: Math.round(it.x), text: it.str });
        else parts[parts.length - 1].text += (gap > 1.5 && !it.str.startsWith(' ') ? ' ' : '') + it.str;
        text += it.str;
        lastEnd = it.x + (it.width || 0);
      }
      text = text.replace(/\s+$/, '');
      if (!text.trim()) continue;
      const main = items.reduce((a, b) => (b.str.trim().length > a.str.trim().length ? b : a));
      const isBold = (it) => BOLD_FONT.test(it.realFont);
      const boldRuns = [];
      if (items.some((it) => it.str.trim() && !isBold(it)) && items.some((it) => it.str.trim() && isBold(it))) {
        let run = '';
        for (const it of items) {
          if (isBold(it)) run += it.str;
          else if (it.str.trim()) { boldRuns.push(run); run = ''; } else run += it.str;
        }
        boldRuns.push(run);
      }
      lines.push({
        page: p,
        y,
        x: items[0].x,
        text,
        size: Math.round(main.size * 10) / 10,
        bold: /bold|semibold|black|heavy/i.test(`${main.font} ${main.fontName}`),
        font: main.realFont || '',
        boldRuns: boldRuns.map((r) => r.trim().replace(/^[,;:.\s]+|[,;:\s]+$/g, '')).filter((r) => r.length > 1 && /[A-Za-z0-9]/.test(r)),
        parts: parts.map((c) => ({ x: c.x, text: c.text.trim() })).filter((c) => c.text),
      });
    }
    page.cleanup();
  }
  await (pdf.destroy?.() ?? pdf.cleanup?.());
  return lines;
}

export async function extractPdfText(source) {
  const lines = await extractPdfLines(source);
  return lines.map((l) => l.text).join('\n');
}
