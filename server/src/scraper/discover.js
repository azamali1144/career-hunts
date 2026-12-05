import * as cheerio from 'cheerio';
import { httpFetch } from './fetcher.js';
import { hostOf } from '../services/normalize.js';

// Links that lead to a company's openings, and the hosted job boards a company may link to.
const LINK_TEXT = /\b(careers?|jobs?|join (us|our team)|work with us|we('| a)re hiring|vacanc(y|ies)|openings?|opportunities)\b/i;
const LINK_HREF = /(career|\/jobs?\b|\/join|vacanc|hiring|opening)/i;
const ATS_HOST = /(^|\.)(apply\.workable\.com|jobs\.lever\.co|boards\.greenhouse\.io|job-boards\.greenhouse\.io|[a-z0-9-]+\.applytojob\.com|[a-z0-9-]+\.pinpointhq\.com|[a-z0-9-]+\.bamboohr\.com|[a-z0-9-]+\.zohorecruit\.com|[a-z0-9-]+\.recruitee\.com|jobs\.smartrecruiters\.com|[a-z0-9-]+\.breezy\.hr)$/i;
const SKIP = /(linkedin\.com|facebook\.com|instagram\.com|twitter\.com|x\.com|youtube\.com|rozee\.pk|indeed\.com|glassdoor\.)/i;
const COMMON_PATHS = ['/careers', '/career', '/jobs', '/careers/', '/join-us', '/about/careers'];
const LOOKS_LIKE_CAREERS = /(career|job opening|open positions|current openings|vacanc|we('| a)re hiring|join our team|apply now)/i;

function score(href, text, siteHost) {
  const host = hostOf(href);
  if (!host || SKIP.test(host)) return 0;
  if (ATS_HOST.test(host)) return 5;
  if (host !== siteHost && !host.endsWith(`.${siteHost}`)) return 0;
  let s = 0;
  if (LINK_TEXT.test(text)) s += 2;
  if (LINK_HREF.test(new URL(href).pathname)) s += 2;
  return s;
}

/**
 * Find a company's careers page from its website: a careers/jobs link on the home page
 * (a hosted job board counts), else a common path such as /careers that answers 200 and
 * reads like a careers page. Returns { url, how } or { url: null, error? }.
 */
export async function findCareersPage(website, { fetcher = httpFetch } = {}) {
  const home = await fetcher(website);
  if (!home.ok) return { url: null, error: home.error || `HTTP ${home.status}`, status: home.status };
  const base = home.url || website;
  const siteHost = hostOf(base);
  const $ = cheerio.load(home.text || '');
  let best = null;
  $('a[href]').each((_, el) => {
    const raw = $(el).attr('href');
    if (!raw || raw.startsWith('#') || /^(mailto|tel|javascript):/i.test(raw)) return;
    let href;
    try { href = new URL(raw, base).toString(); } catch { return; }
    const text = `${$(el).text()} ${$(el).attr('title') || ''} ${$(el).attr('aria-label') || ''}`.replace(/\s+/g, ' ').trim();
    const s = score(href, text, siteHost);
    // Ties go to the shorter link: /careers beats /blog/career-tips.
    if (s >= 2 && (!best || s > best.s || (s === best.s && href.length < best.href.length))) best = { s, href: href.replace(/#.*$/, '') };
  });
  if (best) return { url: best.href, how: 'link on the home page' };

  for (const p of COMMON_PATHS) {
    const url = new URL(p, base).toString();
    const res = await fetcher(url);
    if (res.ok && hostOf(res.url || url) === siteHost && LOOKS_LIKE_CAREERS.test(res.text || '')) {
      return { url: res.url || url, how: `found at ${p}` };
    }
  }
  return { url: null };
}
