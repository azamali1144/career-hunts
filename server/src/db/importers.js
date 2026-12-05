import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { isEmail, normalizeUrl, fixMojibake } from '../services/normalize.js';

/**
 * Read the two arrays embedded in Gulberg_Matching_Jobs.html:
 *   const R=[...]  -> matching jobs  {c,title,stack,m,fit,loc,job,careers,hr,pe,pev,note}
 *   const N=[...]  -> companies with no matching role {i,c,careers,why}
 */
export function parseMatchingJobsHtml(file) {
  const html = fs.readFileSync(file, 'utf8');
  const grab = (name) => {
    const m = html.match(new RegExp(`const\\s+${name}\\s*=\\s*(\\[[\\s\\S]*?\\]);`));
    if (!m) throw new Error(`Could not find "const ${name}=[...]" in ${path.basename(file)}`);
    return JSON.parse(m[1]);
  };
  return { jobs: grab('R'), noMatch: grab('N') };
}

const cellText = (v) => {
  if (v == null) return null;
  if (typeof v === 'object') {
    if (v.text) return fixMojibake(String(v.text).trim()) || null;
    if (v.hyperlink) return String(v.hyperlink).trim() || null;
    if (v.richText) return v.richText.map((r) => r.text).join('').trim() || null;
    if (v.result != null) return String(v.result).trim() || null;
  }
  const s = fixMojibake(String(v).trim());
  return s || null;
};

/** Read the company sheet (first worksheet). Header names are matched loosely. */
export async function parseCompaniesXlsx(file) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const ws = wb.worksheets[0];
  const header = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, col) => {
    header[col] = String(cellText(cell.value) || '').toLowerCase();
  });
  const col = (...needles) => header.findIndex((h) => h && needles.some((n) => h.includes(n)));
  const idx = {
    name: col('business name', 'company'),
    category: col('category'),
    address: col('address'),
    phone: col('phone'),
    website: header.findIndex((h) => h === 'website'),
    websiteFixed: col('website (checked', 'checked/fixed'),
    websiteStatus: col('website status'),
    email: header.findIndex((h) => h === 'primary email'),
    emailCheck: col('primary email check'),
    careers: col('careers'),
    hr: col('hiring', 'hr email'),
    relevance: col('relevance'),
    notes: col('notes'),
  };
  const rows = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const get = (i) => (i > 0 ? cellText(row.getCell(i).value) : null);
    const name = get(idx.name);
    if (!name) return;
    const careersRaw = get(idx.careers);
    const emailCheck = get(idx.emailCheck) || '';
    const primary = get(idx.email);
    const hr = get(idx.hr);
    rows.push({
      name,
      category: get(idx.category),
      address: get(idx.address),
      phone: get(idx.phone),
      website: normalizeUrl(get(idx.websiteFixed)) || normalizeUrl(get(idx.website)),
      websiteStatus: get(idx.websiteStatus),
      primaryEmail: isEmail(primary) ? primary.trim() : null,
      emailVerified: /verified|shown on/i.test(emailCheck) && !/unverified|not shown/i.test(emailCheck),
      hrEmail: isEmail(hr) ? hr.trim() : null,
      careersUrl: normalizeUrl(careersRaw),
      careersNote: careersRaw && !normalizeUrl(careersRaw) ? careersRaw : null,
      relevance: get(idx.relevance),
      notes: get(idx.notes),
    });
  });
  return rows;
}

/** Locate the import files in data/import (exact spec names first, then any match). */
export function findImportFiles(dir) {
  const files = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
  const pick = (exact, re) => {
    const hit = files.find((f) => f === exact) || files.find((f) => re.test(f));
    return hit ? path.join(dir, hit) : null;
  };
  return {
    html: pick('Gulberg_Matching_Jobs.html', /\.html?$/i),
    xlsx: pick('Gulberg_Companies_With_Careers_page.xlsx', /\.xlsx$/i),
  };
}
