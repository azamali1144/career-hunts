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

/**
 * Turn a table (header row + data rows of cell text) into company rows. Header names are matched
 * loosely, so the Gulberg sheet, Google Maps exports and hand-made lists all work.
 */
export function mapCompanyRows(headerRow, dataRows) {
  const header = headerRow.map((h) => String(h || '').trim().toLowerCase());
  // Needles are tried in order, so an exact "business name" beats a looser "company …" column.
  const col = (...needles) => {
    for (const n of needles) {
      const i = header.findIndex((h) => (n instanceof RegExp ? n.test(h) : h === n));
      if (i >= 0) return i;
    }
    for (const n of needles) {
      if (n instanceof RegExp) continue;
      const i = header.findIndex((h) => h && h.includes(n));
      if (i >= 0) return i;
    }
    return -1;
  };
  const idx = {
    name: col('business name', 'company name', 'company', 'name', 'title'),
    category: col('category', 'type', 'industry'),
    address: col('address', 'full address', 'street'),
    phone: col('phone', 'phone number', 'contact number'),
    website: col('website', 'web site', 'site', 'url', 'domain'),
    websiteFixed: col('website (checked/fixed)', 'website (checked', 'checked/fixed'),
    websiteStatus: col('website status'),
    email: col('primary email', 'email', 'e-mail'),
    emailCheck: col('primary email check', 'email check'),
    careers: col('careers page', 'careers', 'career page', 'jobs page'),
    hr: col('hiring manager email', 'hr email', 'hiring'),
    relevance: col('relevance'),
    notes: col('notes'),
    country: col('country'),
    city: col('city'),
    area: col('area', 'region', 'sector', 'locality', 'neighbourhood', 'neighborhood'),
  };
  const rows = [];
  for (const row of dataRows) {
    const get = (i) => {
      if (i < 0) return null;
      const v = row[i];
      return v == null || String(v).trim() === '' ? null : String(v).trim();
    };
    const name = get(idx.name);
    if (!name) continue;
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
      country: get(idx.country),
      city: get(idx.city),
      area: get(idx.area),
    });
  }
  return rows;
}

async function readXlsxTable(source) {
  const wb = new ExcelJS.Workbook();
  if (Buffer.isBuffer(source)) await wb.xlsx.load(source);
  else await wb.xlsx.readFile(source);
  const ws = wb.worksheets[0];
  if (!ws) return { header: [], data: [] };
  const header = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, c) => { header[c - 1] = cellText(cell.value) || ''; });
  const data = [];
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const out = [];
    row.eachCell({ includeEmpty: true }, (cell, c) => { out[c - 1] = cellText(cell.value); });
    data.push(out);
  });
  return { header, data };
}

/** Read the company sheet (first worksheet). Header names are matched loosely. */
export async function parseCompaniesXlsx(file) {
  const { header, data } = await readXlsxTable(file);
  return mapCompanyRows(header, data);
}

/** Minimal RFC 4180 CSV reader (quoted fields, doubled quotes, CRLF, a BOM, ; or tab separators). */
export function parseCsv(text) {
  const src = String(text).replace(/^﻿/, '');
  const firstLine = src.split(/\r?\n/, 1)[0] || '';
  const count = (ch) => firstLine.split(ch).length;
  const sep = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0];
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i += 1; } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === sep) { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows.map((r) => r.map((x) => fixMojibake(x.trim())));
}

/** Company rows from an uploaded .csv or .xlsx (by extension, else by content). */
export async function parseCompanyFile(buffer, fileName = '') {
  const isXlsx = /\.xlsx$/i.test(fileName) || (buffer[0] === 0x50 && buffer[1] === 0x4b);
  if (isXlsx) {
    const { header, data } = await readXlsxTable(buffer);
    return mapCompanyRows(header, data);
  }
  if (!/\.(csv|tsv|txt)$/i.test(fileName) && fileName) throw new Error('Upload a .csv or .xlsx file');
  const [header = [], ...data] = parseCsv(buffer.toString('utf8'));
  return mapCompanyRows(header, data);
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
