import * as cheerio from 'cheerio';
import { httpFetch, renderWithBrowser, sleep } from '../scraper/fetcher.js';
import { htmlToText, extractJsonLd } from '../scraper/adapters/generic.js';
import { aiEnabled } from './ai.js';
import { extractDescriptionClaude } from './pageExtract.js';

/**
 * Read the full description of one job posting from its URL.
 * fetchJobDescription({ title, jobUrl }) -> { status, text?, source, url, note? }
 *   status: 'ok' | 'blocked' (bot check / rate limit: never bypassed) | 'not-found' | 'error'
 * Sources: LinkedIn guest job API, Workday / Workable / Lever / Greenhouse APIs, JSON-LD JobPosting,
 * and for plain careers pages the section that belongs to the job's title.
 */

const MIN_LEN = 200;
const MAX_LEN = 30000;
const BOT_CHECK = /<title>\s*(just a moment|attention required|security check|access denied|hcaptcha|verify you are human)|cf-chl-|challenge-platform|captcha-delivery|g-recaptcha|\/cdn-cgi\/challenge/i;

const STOP = new Set(['and', 'the', 'of', 'for', 'a', 'an', 'in', 'to', 'with', 'at', 'remote', 'hybrid', 'onsite', 'on', 'site']);
export const titleTokens = (s = '') => String(s).toLowerCase()
  .replace(/\bsr\b\.?/g, 'senior').replace(/\bjr\b\.?/g, 'junior').replace(/\bengr?\b/g, 'engineer')
  .replace(/[^a-z0-9+#.]+/g, ' ').split(' ').map((w) => w.replace(/\.$/, '')).filter((w) => w.length > 1 && !STOP.has(w));

/** Share of the job title's words found in a candidate heading or link text (0..1). */
export function titleScore(jobTitle, candidate) {
  const want = [...new Set(titleTokens(jobTitle))];
  if (!want.length) return 0;
  const have = new Set(titleTokens(candidate));
  if (!have.size) return 0;
  const hit = want.filter((w) => have.has(w)).length;
  // Penalise long blobs of text that merely contain the words somewhere.
  const extra = Math.max(0, have.size - want.length - 4) * 0.04;
  return Math.max(0, hit / want.length - extra);
}

const clean = (t = '') => t.replace(/\r/g, '').replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_LEN);
const good = (t) => Boolean(t) && t.length >= MIN_LEN;

function bodyHtml($el) {
  const $ = cheerio.load($el.html() || '');
  return $.html();
}

/* ---------------- job boards and ATS APIs ---------------- */

export function linkedinId(url = '') {
  const m = url.match(/linkedin\.com\/(?:jobs\/view|jobs-guest\/jobs\/api\/jobPosting)\/(?:[^/?#]*?-)?(\d{6,})/i) || url.match(/[?&]currentJobId=(\d{6,})/i);
  return m ? m[1] : null;
}

export function parseLinkedin(html) {
  const $ = cheerio.load(html || '');
  const markup = $('.show-more-less-html__markup').first();
  const desc = markup.length ? markup : $('.description__text').first();
  if (!desc.length) return '';
  const criteria = $('.description__job-criteria-item').map((_, li) => {
    const k = $(li).find('.description__job-criteria-subheader').text().trim();
    const v = $(li).find('.description__job-criteria-text').text().trim();
    return k && v ? `${k}: ${v}` : null;
  }).get().filter(Boolean);
  return clean([htmlToText(bodyHtml(desc)), criteria.length ? `\n${criteria.join('\n')}` : ''].join('\n'));
}

async function linkedin(job, ctx) {
  const id = linkedinId(job.jobUrl);
  if (!id) return { status: 'error', note: 'no LinkedIn job id in the URL' };
  const url = `https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/${id}`;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const res = await httpFetch(url, { headers: BROWSER_HEADERS });
    if (res.status === 429 || res.status === 999 || (res.ok && !res.text.trim())) {
      // Rate limited: back off and retry, slower each time.
      ctx.log?.(`  LinkedIn rate limit, waiting ${15 * 2 ** attempt}s`);
      await sleep(15000 * 2 ** attempt);
      continue;
    }
    if (res.status === 404 || res.status === 410) return { status: 'not-found', url, note: 'posting removed' };
    if (!res.ok) return { status: 'error', url, note: res.error || `HTTP ${res.status}` };
    const text = parseLinkedin(res.text);
    if (good(text)) return { status: 'ok', text, url };
    if (/no longer accepting applications/i.test(res.text)) return { status: 'not-found', url, note: 'closed, no description' };
    return { status: 'not-found', url, note: 'no description in the page' };
  }
  return { status: 'blocked', url, note: 'LinkedIn kept rate limiting (429)' };
}

async function indeed(job) {
  const jk = job.jobUrl.match(/[?&]jk=([a-f0-9]+)/i)?.[1];
  const url = jk ? `${new URL(job.jobUrl).origin}/viewjob?jk=${jk}` : job.jobUrl;
  const res = await httpFetch(url, { headers: BROWSER_HEADERS });
  if (res.status === 403 || res.status === 429 || BOT_CHECK.test(res.text)) return { status: 'blocked', url, note: 'Indeed bot check (not bypassed)' };
  if (res.status === 404 || res.status === 410) return { status: 'not-found', url, note: 'posting removed' };
  if (!res.ok) return { status: 'error', url, note: res.error || `HTTP ${res.status}` };
  const $ = cheerio.load(res.text);
  const text = clean(htmlToText($('#jobDescriptionText').html() || '')) || bestJsonLd(res.text, job.title);
  return good(text) ? { status: 'ok', text, url } : { status: 'not-found', url, note: 'no description in the page' };
}

/** https://<tenant>.wdN.myworkdayjobs.com/<locale>/<site>/job/<...> -> the CXS JSON API. */
export function workdayApiUrl(url) {
  const u = new URL(url);
  const tenant = u.hostname.split('.')[0];
  const parts = u.pathname.split('/').filter(Boolean);
  if (/^[a-z]{2}-[A-Z]{2}$/.test(parts[0] || '')) parts.shift();
  const site = parts.shift();
  const i = parts.indexOf('job');
  if (!site || i < 0) return null;
  return `${u.origin}/wday/cxs/${tenant}/${site}/${parts.slice(i).join('/')}`;
}

async function workday(job) {
  const api = workdayApiUrl(job.jobUrl);
  if (!api) return null;
  const res = await httpFetch(api, { as: 'json' });
  if (res.status === 404) return { status: 'not-found', url: api, note: 'posting removed' };
  const html = res.json?.jobPostingInfo?.jobDescription;
  const text = clean(htmlToText(html || ''));
  return good(text) ? { status: 'ok', text, url: api } : null;
}

async function workable(job) {
  const m = job.jobUrl.match(/apply\.workable\.com\/(?:([^/?#]+)\/)?j\/([A-Z0-9]+)/i);
  if (!m) return null;
  let account = m[1];
  if (!account) {
    // Short /j/<code> links redirect to /<account>/j/<code>/.
    const page = await httpFetch(job.jobUrl);
    account = (page.url || '').match(/apply\.workable\.com\/([^/?#]+)\/j\//i)?.[1]
      || (page.text || '').match(/apply\.workable\.com\/([a-z0-9-]+)\/j\//i)?.[1];
    const ld = bestJsonLd(page.text || '', job.title);
    if (!account && good(ld)) return { status: 'ok', text: ld, url: page.url };
  }
  if (!account) return null;
  const res = await httpFetch(`https://apply.workable.com/api/v2/accounts/${account}/jobs/${m[2]}`, { as: 'json' });
  if (res.status === 404) return { status: 'not-found', note: 'posting removed' };
  const d = res.json;
  const text = d ? clean(htmlToText([d.description, d.requirements && `<h3>Requirements</h3>${d.requirements}`, d.benefits && `<h3>Benefits</h3>${d.benefits}`].filter(Boolean).join('\n'))) : '';
  return good(text) ? { status: 'ok', text, url: res.url } : null;
}

async function lever(job) {
  const m = job.jobUrl.match(/jobs\.lever\.co\/([^/?#]+)\/([0-9a-f-]{20,})/i);
  if (!m) return null;
  const res = await httpFetch(`https://api.lever.co/v0/postings/${m[1]}/${m[2]}`, { as: 'json' });
  const d = res.json;
  if (!d) return null;
  const lists = (d.lists || []).map((l) => `<h3>${l.text}</h3><ul>${l.content}</ul>`).join('');
  const text = clean(htmlToText([d.description, lists, d.additional].filter(Boolean).join('\n')));
  return good(text) ? { status: 'ok', text, url: res.url } : null;
}

async function greenhouse(job) {
  const m = job.jobUrl.match(/greenhouse\.io\/(?:embed\/job_app\?for=)?([a-z0-9]+)\/jobs\/(\d+)/i)
    || job.jobUrl.match(/greenhouse\.io\/embed\/job_app\?for=([a-z0-9]+)&token=(\d+)/i);
  if (!m) return null;
  const res = await httpFetch(`https://boards-api.greenhouse.io/v1/boards/${m[1]}/jobs/${m[2]}`, { as: 'json' });
  const content = res.json?.content;
  if (!content) return null;
  const text = clean(htmlToText(cheerio.load(content).text()));
  return good(text) ? { status: 'ok', text, url: res.url } : null;
}

/* ---------------- plain careers pages ---------------- */

/** JSON-LD JobPosting whose title matches; a lone posting on the page is accepted as well. */
export function bestJsonLd(html, title) {
  const all = extractJsonLd(html).filter((p) => good(clean(p.description)));
  if (!all.length) return '';
  const ranked = all.map((p) => ({ p, s: titleScore(title, p.title) })).sort((a, b) => b.s - a.s);
  if (ranked[0].s >= 0.6 || all.length === 1) return clean(ranked[0].p.description);
  return '';
}

const HEADING = 'h1, h2, h3, h4, h5, h6, [class*="title"], [class*="heading"], summary, button, strong, a';
const LEVEL = (el) => {
  const m = /^h([1-6])$/i.exec(el.tagName || '');
  return m ? Number(m[1]) : 7;
};

/**
 * On a page that lists several jobs, find the element holding the job title and return the text
 * that belongs to it: its card/accordion panel, or the siblings up to the next heading of the same
 * level. Returns '' when the section cannot be isolated (the whole page is never returned for a
 * multi-job page).
 */
export function sectionForTitle(html, title) {
  const $ = cheerio.load(html || '');
  $('script, style, noscript, nav, header, footer, form, iframe, svg').remove();
  const cands = [];
  $(HEADING).each((_, el) => {
    const t = $(el).text().replace(/\s+/g, ' ').trim();
    if (!t || t.length > 140) return;
    const s = titleScore(title, t);
    if (s >= 0.6) cands.push({ el, s, level: LEVEL(el) });
  });
  if (!cands.length) return '';
  cands.sort((a, b) => b.s - a.s || a.level - b.level);
  const titleCount = (node) => $(node).find(HEADING).filter((_, h) => {
    const t = $(h).text().replace(/\s+/g, ' ').trim();
    return t.length < 140 && /\b(engineer|developer|architect|lead|manager|scientist|analyst|designer|devops|intern|specialist|consultant|executive|officer)\b/i.test(t);
  }).length;

  for (const { el } of cands.slice(0, 4)) {
    // 1) Siblings after the heading, up to the next heading of the same or higher level.
    const lvl = LEVEL(el);
    const parts = [];
    let node = $(el).next();
    while (node.length) {
      const tag = node[0].tagName || '';
      if (/^h[1-6]$/i.test(tag) && LEVEL(node[0]) <= lvl && lvl <= 6) break;
      parts.push($.html(node));
      node = node.next();
    }
    let text = clean(htmlToText(parts.join('\n')));
    if (good(text)) return clean(`${$(el).text().trim()}\n${text}`);

    // 2) The smallest ancestor (card, accordion item) with enough text and no other job title in it.
    let anc = $(el).parent();
    for (let depth = 0; depth < 6 && anc.length && anc[0].tagName !== 'body'; depth += 1) {
      if (titleCount(anc) > 2) break;
      text = clean(htmlToText(anc.html() || ''));
      if (good(text)) return text;
      anc = anc.parent();
    }
  }
  return '';
}

/** A single-job page: the main content area, without site chrome. */
export function mainContent(html) {
  const $ = cheerio.load(html || '');
  $('script, style, noscript, nav, header, footer, form, iframe, svg, aside, [class*="cookie"], [class*="menu"], [class*="sidebar"], [class*="related"]').remove();
  const sel = ['[class*="job-description"]', '[class*="job_description"]', '[class*="jobdescription"]', '[class*="job-detail"]', '[class*="job-details"]', '[class*="description"]', 'article', 'main', '.entry-content', '#content', '[role="main"]', 'body'];
  for (const s of sel) {
    const el = $(s).toArray().map((e) => ({ e, t: clean(htmlToText($(e).html() || '')) })).sort((a, b) => b.t.length - a.t.length)[0];
    if (el && good(el.t)) return el.t;
  }
  return '';
}

const slugTokens = (url) => {
  try { return titleTokens(decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || '').replace(/[-_]/g, ' ')); } catch { return []; }
};
/** True when the URL itself is a page for this one job (its slug spells the title). */
export function isJobPage(url, title) {
  const slug = slugTokens(url);
  return slug.length >= 2 && titleScore(title, slug.join(' ')) >= 0.6;
}

/** Links on a listing page that point at this job's own detail page. */
export function detailLinks(html, pageUrl, title) {
  const $ = cheerio.load(html || '');
  const out = [];
  $('a[href]').each((_, a) => {
    const href = $(a).attr('href');
    if (!href || /^(#|mailto:|tel:|javascript:)/i.test(href)) return;
    let abs;
    try { abs = new URL(href, pageUrl).toString().split('#')[0]; } catch { return; }
    if (abs === pageUrl.split('#')[0]) return;
    const label = [$(a).text(), $(a).attr('title'), $(a).closest('li, article, .card, [class*="job"], [class*="position"], tr').find('h1,h2,h3,h4,h5').first().text()].join(' ');
    const s = Math.max(titleScore(title, $(a).text()), titleScore(title, $(a).closest('li, article, .card, [class*="job"], [class*="position"], tr').find('h1,h2,h3,h4,h5').first().text()), isJobPage(abs, title) ? 0.9 : 0);
    if (s >= 0.6 && label) out.push({ url: abs, s });
  });
  const seen = new Set();
  return out.sort((a, b) => b.s - a.s).filter((x) => !seen.has(x.url) && seen.add(x.url)).slice(0, 3).map((x) => x.url);
}

/** Description from one page's HTML: JSON-LD, then the job's own section, then (job pages only) main content. */
export function descriptionFromHtml(html, url, title) {
  const ld = bestJsonLd(html, title);
  if (good(ld)) return { text: ld, how: 'json-ld' };
  const sec = sectionForTitle(html, title);
  if (good(sec)) return { text: sec, how: 'section' };
  if (isJobPage(url, title)) {
    const main = mainContent(html);
    if (good(main)) return { text: main, how: 'page' };
  }
  return null;
}

let browserBroken = false;
async function rendered(url, ctx) {
  if (!ctx.browser || browserBroken) return null;
  try {
    const page = await renderWithBrowser(url, { force: true });
    return page?.ok ? page : null;
  } catch (err) {
    browserBroken = true;
    ctx.log?.(`  (headless browser unavailable, JS-only pages are skipped: ${err.message.split('\n')[0]})`);
    return null;
  }
}

/** GET with a per-run cache: several jobs often share one careers page. */
function cachedGet(url, ctx) {
  if (!ctx.cache) return httpFetch(url, { headers: BROWSER_HEADERS });
  if (!ctx.cache.has(url)) ctx.cache.set(url, httpFetch(url, { headers: BROWSER_HEADERS }));
  return ctx.cache.get(url);
}

async function site(job, ctx) {
  const res = await cachedGet(job.jobUrl, ctx);
  if (res.status === 403 && BOT_CHECK.test(res.text)) return { status: 'blocked', url: job.jobUrl, note: 'bot check (not bypassed)' };
  if (res.status === 404 || res.status === 410) return { status: 'not-found', url: job.jobUrl, note: `HTTP ${res.status}, posting removed` };
  if (!res.ok && !res.text) return { status: 'error', url: job.jobUrl, note: res.error || `HTTP ${res.status}` };
  if (BOT_CHECK.test(res.text)) return { status: 'blocked', url: job.jobUrl, note: 'bot check (not bypassed)' };

  const pages = [{ html: res.text, url: res.url || job.jobUrl }];
  let hit = descriptionFromHtml(pages[0].html, pages[0].url, job.title);
  // Listing page: follow the link to this job's own detail page.
  if (!hit) {
    for (const link of detailLinks(pages[0].html, pages[0].url, job.title)) {
      const d = await cachedGet(link, ctx);
      if (!d.ok) continue;
      hit = descriptionFromHtml(d.text, d.url || link, job.title) || (good(mainContent(d.text)) ? { text: mainContent(d.text), how: 'page' } : null);
      if (hit) { hit.url = d.url || link; break; }
    }
  }
  // JavaScript-rendered careers apps: render once with Playwright when it is installed.
  if (!hit && htmlToText(res.text).length < 1500) {
    const r = await rendered(job.jobUrl, ctx);
    if (r) {
      hit = descriptionFromHtml(r.text, r.url, job.title);
      if (!hit) {
        const main = mainContent(r.text);
        const one = (r.text.match(/apply/gi) || []).length <= 3;
        if (good(main) && one && titleScore(job.title, main.slice(0, 400)) >= 0.5) hit = { text: main, how: 'rendered page' };
      }
    }
  }
  // Last try: Claude (Haiku) looks for this role on the page and copies its description.
  if (!hit && aiEnabled()) {
    try {
      const text = await extractDescriptionClaude(res.text, pages[0].url, job.title);
      if (text) hit = { text, how: 'read by Claude' };
    } catch (err) {
      ctx.log?.(`[claude] #${job.id ?? ''} could not read the page: ${err.message}`);
    }
  }
  if (!hit) return { status: 'not-found', url: job.jobUrl, note: 'could not find this role on the page (listing removed or page lists other roles)' };
  return { status: 'ok', text: hit.text, url: hit.url || pages[0].url, note: hit.how };
}

export const BROWSER_HEADERS = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  'accept-language': 'en-US,en;q=0.9',
};

/** Which fetcher a URL goes to; also the key for per-source rate limits. */
export function sourceOf(url = '') {
  if (/linkedin\.com\//i.test(url)) return 'linkedin';
  if (/indeed\.com\//i.test(url)) return 'indeed';
  if (/myworkdayjobs\.com\//i.test(url)) return 'workday';
  if (/apply\.workable\.com\//i.test(url)) return 'workable';
  if (/jobs\.lever\.co\//i.test(url)) return 'lever';
  if (/greenhouse\.io\//i.test(url)) return 'greenhouse';
  return 'site';
}

export async function fetchJobDescription(job, ctx = {}) {
  if (!job.jobUrl || !/^https?:\/\//i.test(job.jobUrl)) return { status: 'error', source: 'none', note: 'no job URL' };
  const source = sourceOf(job.jobUrl);
  try {
    let r;
    if (source === 'linkedin') r = await linkedin(job, ctx);
    else if (source === 'indeed') r = await indeed(job);
    else {
      const api = { workday, workable, lever, greenhouse }[source];
      r = (api && await api(job)) || await site(job, ctx);
    }
    return { source, url: job.jobUrl, ...r };
  } catch (err) {
    return { status: 'error', source, url: job.jobUrl, note: err.message };
  }
}
