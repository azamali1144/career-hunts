import * as cheerio from 'cheerio';
import { htmlToText } from '../scraper/adapters/generic.js';
import { aiEnabled, claudeJson } from './ai.js';

/**
 * Claude (Haiku) reads careers pages and job pages that the built-in parsers could not.
 * Everything it returns is checked against the page itself: posting links must be links on the
 * page, titles must appear on the page, and a description must be text copied from the page.
 */

const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Absolute links on the page with their text (at most `max`). */
export function pageLinks(html, pageUrl, max = 200) {
  const $ = cheerio.load(html || '');
  const out = new Map();
  $('a[href]').each((_, a) => {
    if (out.size >= max) return;
    const href = $(a).attr('href');
    if (!href || /^(#|mailto:|tel:|javascript:)/i.test(href)) return;
    let url;
    try { url = new URL(href, pageUrl).toString(); } catch { return; }
    const text = $(a).text().replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!out.has(url)) out.set(url, text);
  });
  return [...out].map(([url, text]) => ({ url, text }));
}

const POSTINGS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['postings'],
  properties: {
    postings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'url', 'location'],
        properties: { title: { type: 'string' }, url: { type: 'string' }, location: { type: 'string' } },
      },
    },
  },
};

/** Open roles listed on a careers page: [{ title, url, location }]. [] when none or Claude is off. */
export async function extractPostingsClaude(html, pageUrl) {
  if (!aiEnabled()) return [];
  const text = htmlToText(html).slice(0, 15000);
  if (text.length < 80) return [];
  const links = pageLinks(html, pageUrl);
  const out = await claudeJson({
    task: 'extract-postings',
    system: [{ type: 'text', text: `You read a company's careers page and list the open job postings on it.
Only list real, currently open roles that the page itself shows. Do not invent roles; if the page lists none (or only says "send your CV"), return an empty list.
title: the role title as written on the page. url: the link to that role from the links list, or the page URL itself if the role has no own link. location: as written, or "" if not shown.` }],
    user: `Page URL: ${pageUrl}\n<page_text>\n${text}\n</page_text>\n<links>\n${links.map((l) => `${l.text || '(no text)'} -> ${l.url}`).join('\n')}\n</links>`,
    schema: POSTINGS_SCHEMA,
    maxTokens: 4000,
  });
  const allowed = new Set([pageUrl, ...links.map((l) => l.url)]);
  const page = norm(text);
  const seen = new Set();
  return (out.postings || []).filter((p) => {
    const title = String(p.title || '').trim();
    const key = `${title.toLowerCase()}|${p.url}`;
    if (!title || title.length > 140 || seen.has(key) || !allowed.has(p.url) || !page.includes(norm(title))) return false;
    seen.add(key);
    return true;
  }).map((p) => ({ title: p.title.trim(), url: p.url, location: p.location || undefined }));
}

const DESCRIPTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['found', 'description'],
  properties: { found: { type: 'boolean' }, description: { type: 'string' } },
};

/** Share of the description's lines that appear word for word on the page. */
export function copiedShare(description, pageText) {
  const page = norm(pageText);
  const lines = String(description).split(/\n+|(?<=[.!?])\s+/).map(norm).filter((l) => l.length >= 12);
  if (!lines.length) return 0;
  return lines.filter((l) => page.includes(l.replace(/^[-•*·]\s*/, ''))).length / lines.length;
}

/**
 * The description of one role from a job page (or a page listing several roles). Returns the
 * text, or null when the role isn't on the page, Claude is off, or the answer isn't copied from
 * the page.
 */
export async function extractDescriptionClaude(html, pageUrl, title) {
  if (!aiEnabled()) return null;
  const text = htmlToText(html).slice(0, 20000);
  if (text.length < 200) return null;
  const out = await claudeJson({
    task: 'extract-description',
    system: [{ type: 'text', text: `You find one job posting on a web page and copy its description.
If the page has the posting for the given role, set found = true and copy its full description exactly as written on the page (responsibilities, requirements, nice-to-haves, about the role), one paragraph or bullet per line. Copy, do not summarise or reword. Leave out navigation, cookie banners, other roles and the application form.
If the page does not contain this role's posting, set found = false and description = "".` }],
    user: `Role: ${title}\nPage URL: ${pageUrl}\n<page_text>\n${text}\n</page_text>`,
    schema: DESCRIPTION_SCHEMA,
    maxTokens: 6000,
  });
  const d = String(out.description || '').trim();
  if (!out.found || d.length < 200) return null;
  return copiedShare(d, text) >= 0.8 ? d : null;
}
