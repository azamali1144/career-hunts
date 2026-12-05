import fs from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

/**
 * Extract text lines from a PDF, keeping reading order and basic font info per line
 * (font size and bold flag), which the resume parser uses to find headings.
 */
export async function extractPdfLines(filePath) {
  const data = new Uint8Array(fs.readFileSync(filePath));
  const pdf = await getDocument({ data, useSystemFonts: true, isEvalSupported: false }).promise;
  const lines = [];
  for (let p = 1; p <= pdf.numPages; p += 1) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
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
      lines.push({
        page: p,
        y,
        x: items[0].x,
        text,
        size: Math.round(main.size * 10) / 10,
        bold: /bold|semibold|black|heavy/i.test(`${main.font} ${main.fontName}`),
        parts: parts.map((c) => ({ x: c.x, text: c.text.trim() })).filter((c) => c.text),
      });
    }
    page.cleanup();
  }
  await (pdf.destroy?.() ?? pdf.cleanup?.());
  return lines;
}

export async function extractPdfText(filePath) {
  const lines = await extractPdfLines(filePath);
  return lines.map((l) => l.text).join('\n');
}
