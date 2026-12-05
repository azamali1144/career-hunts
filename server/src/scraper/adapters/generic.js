import * as cheerio from 'cheerio';

export function htmlToText(html = '') {
  if (!html) return '';
  const $ = cheerio.load(`<div id="__r">${html}</div>`);
  $('script, style, noscript').remove();
  $('br').replaceWith('\n');
  $('p, li, h1, h2, h3, h4, h5, h6, div, tr').each((_, el) => { $(el).append('\n'); });
  return $('#__r').text().replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

const ROLE_WORD = /\b(engineer|developer|architect|devops|sre|programmer|scientist|analyst|lead|manager|designer|specialist|consultant|administrator|intern|executive|officer|head|director|tester|qa|sqa|sdet|full[ -]?stack|back[ -]?end|front[ -]?end|data|ml|ai)\b/i;
const NOT_A_TITLE = /\b(apply now|read more|learn more|view (all|details|job)|open positions|careers?|join (us|our team)|privacy|cookie|blog|about us|contact|home|login|sign in|our team|services|we are hiring|life at)\b/i;

/** schema.org JobPosting (JSON-LD) found in many WordPress/ATS pages. */
export function extractJsonLd(html = '', pageUrl = '') {
  const $ = cheerio.load(html);
  const out = [];
  $('script[type="application/ld+json"]').each((_, s) => {
    let data;
    try { data = JSON.parse($(s).contents().text()); } catch { return; }
    const items = [].concat(data?.['@graph'] || data);
    for (const it of items) {
      if (!it || !/JobPosting/i.test([].concat(it['@type']).join(' '))) continue;
      const place = [].concat(it.jobLocation || [])[0]?.address || {};
      out.push({
        title: String(it.title || '').trim(),
        url: it.url || pageUrl,
        location: [place.addressLocality, place.addressCountry?.name || place.addressCountry, it.jobLocationType === 'TELECOMMUTE' ? 'Remote' : null].filter(Boolean).join(', '),
        description: htmlToText(it.description || ''),
      });
    }
  });
  return out.filter((p) => p.title);
}

/**
 * Heuristic extraction for plain careers pages: links and headings that look like job titles.
 * A link whose URL looks like a job detail page wins over a heading.
 */
export function extractGeneric(html = '', pageUrl = '') {
  const $ = cheerio.load(html);
  $('nav, header, footer, script, style, noscript, form').remove();
  const out = [];
  const seen = new Set();
  const push = (title, href, ctx) => {
    const t = title.replace(/\s+/g, ' ').trim();
    if (t.length < 4 || t.length > 90 || !ROLE_WORD.test(t) || NOT_A_TITLE.test(t)) return;
    if (t.split(' ').length > 10) return;
    let url = pageUrl;
    try { if (href) url = new URL(href, pageUrl).toString(); } catch { /* keep page url */ }
    const key = `${t.toLowerCase()}|${url}`;
    if (seen.has(key)) return;
    seen.add(key);
    const location = (ctx.match(/\b(islamabad|rawalpindi|lahore|karachi|remote|hybrid|on-?site)\b[^|\n]{0,40}/i) || [])[0]?.trim() || null;
    out.push({ title: t, url, location });
  };
  $('a[href]').each((_, a) => {
    const href = $(a).attr('href');
    if (!/job|career|position|opening|vacanc|apply|role/i.test(href)) return;
    const title = $(a).find('h1,h2,h3,h4,h5').first().text() || $(a).text();
    push(title, href, $(a).parent().text());
  });
  $('h2, h3, h4, h5').each((_, h) => {
    const link = $(h).find('a[href]').attr('href') || $(h).closest('a[href]').attr('href') || $(h).parent().find('a[href*="job"], a[href*="apply"], a[href*="career"]').attr('href');
    push($(h).text(), link, $(h).parent().text());
  });
  return out;
}
