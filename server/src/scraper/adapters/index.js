import * as cheerio from 'cheerio';
import { httpFetch, renderWithBrowser } from '../fetcher.js';
import { extractGeneric, extractJsonLd, htmlToText } from './generic.js';
import { aiEnabled } from '../../services/ai.js';
import { extractPostingsClaude } from '../../services/pageExtract.js';

/** Throw on a failed request so an outage is never mistaken for "no open roles". */
function must(res, what) {
  if (!res.ok) throw new Error(`${what}: ${res.error || `HTTP ${res.status}`}`);
  return res;
}

/**
 * Each adapter: { name, match(url, html) -> boolean, list(url, html) -> Promise<Posting[]> }
 * Posting: { title, url, location?, description?, techStack? }
 * `reliable: true` means the adapter reads a structured API, so a job that disappears from it
 * can be marked inactive.
 */

const workable = {
  name: 'workable',
  reliable: true,
  match: (url, html) => /apply\.workable\.com\/[^/?#]+/i.test(url) || /apply\.workable\.com\/[a-z0-9-]+/i.test(html || ''),
  async list(url, html) {
    const account = (url.match(/apply\.workable\.com\/([^/?#]+)/i) || (html || '').match(/apply\.workable\.com\/([a-z0-9-]+)/i))?.[1];
    if (!account || account === 'api') return [];
    const results = [];
    let token = null;
    for (let page = 0; page < 10; page += 1) {
      const res = await httpFetch(`https://apply.workable.com/api/v3/accounts/${account}/jobs`, { method: 'POST', body: { query: '', location: [], department: [], worktype: [], remote: [], ...(token ? { token } : {}) }, as: 'json' });
      must(res, 'Workable API');
      results.push(...(res.json?.results || []));
      token = res.json?.nextPage;
      if (!token) break;
    }
    const out = [];
    for (const j of results) {
      const loc = [j.location?.city, j.location?.country].filter(Boolean).join(', ');
      const posting = {
        title: j.title,
        url: `https://apply.workable.com/${account}/j/${j.shortcode}/`,
        location: [loc, j.remote || j.workplace === 'remote' ? 'Remote' : null, j.workplace === 'hybrid' ? 'Hybrid' : null, j.workplace === 'on_site' ? 'On-site' : null].filter(Boolean).join(', '),
      };
      const d = await httpFetch(`https://apply.workable.com/api/v2/accounts/${account}/jobs/${j.shortcode}`, { as: 'json' });
      if (d.json) posting.description = htmlToText([d.json.description, d.json.requirements, d.json.benefits].filter(Boolean).join('\n'));
      out.push(posting);
    }
    return out;
  },
};

const pinpoint = {
  name: 'pinpoint',
  reliable: true,
  match: (url) => /\.pinpointhq\.com/i.test(url),
  async list(url) {
    const origin = new URL(url).origin;
    const res = must(await httpFetch(`${origin}/postings.json`, { as: 'json' }), 'Pinpoint API');
    return (res.json?.data || []).map((j) => ({
      title: j.title,
      url: j.url || `${origin}/postings/${j.id}`,
      location: [j.location?.name, j.workplace_type_text || j.workplace_type].filter(Boolean).join(', '),
      description: htmlToText([j.description, j.key_responsibilities, j.skills_knowledge_expertise].filter(Boolean).join('\n')),
    }));
  },
};

const greenhouse = {
  name: 'greenhouse',
  reliable: true,
  match: (url, html) => /greenhouse\.io/i.test(url) || /boards\.greenhouse\.io\/(embed\/job_board\?for=)?[a-z0-9]+/i.test(html || ''),
  async list(url, html) {
    const token = (url.match(/greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9]+)/i) || (html || '').match(/boards\.greenhouse\.io\/(?:embed\/job_board\?for=)?([a-z0-9]+)/i))?.[1];
    if (!token) return [];
    const res = must(await httpFetch(`https://boards-api.greenhouse.io/v1/boards/${token}/jobs?content=true`, { as: 'json' }), 'Greenhouse API');
    return (res.json?.jobs || []).map((j) => ({ title: j.title, url: j.absolute_url, location: j.location?.name, description: htmlToText(cheerio.load(j.content || '').text()) }));
  },
};

const lever = {
  name: 'lever',
  reliable: true,
  match: (url, html) => /jobs\.lever\.co\//i.test(url) || /jobs\.lever\.co\/[a-z0-9-]+/i.test(html || ''),
  async list(url, html) {
    const token = (url.match(/jobs\.lever\.co\/([^/?#]+)/i) || (html || '').match(/jobs\.lever\.co\/([a-z0-9-]+)/i))?.[1];
    if (!token) return [];
    const res = must(await httpFetch(`https://api.lever.co/v0/postings/${token}?mode=json`, { as: 'json' }), 'Lever API');
    return (Array.isArray(res.json) ? res.json : []).map((j) => ({ title: j.text, url: j.hostedUrl, location: [j.categories?.location, j.workplaceType].filter(Boolean).join(', '), description: j.descriptionPlain }));
  },
};

/** JazzHR (*.applytojob.com): job list is server-rendered HTML. */
const applytojob = {
  name: 'applytojob',
  reliable: true,
  match: (url) => /\.applytojob\.com/i.test(url),
  async list(url) {
    const origin = new URL(url).origin;
    const res = must(await httpFetch(`${origin}/apply`), 'JazzHR page');
    const $ = cheerio.load(res.text || '');
    const seen = new Set();
    const out = [];
    $('a[href*="/apply/"]').each((_, a) => {
      const href = new URL($(a).attr('href'), origin).toString();
      const title = $(a).text().trim();
      if (!title || seen.has(href) || !/\/apply\/[A-Za-z0-9]{6,}\//.test(href)) return;
      seen.add(href);
      const row = $(a).closest('li, tr, .list-group-item');
      out.push({ title, url: href, location: row.find('.list-group-item-text, .location, li').first().text().replace(/\s+/g, ' ').trim() || null });
    });
    for (const p of out) {
      const d = await httpFetch(p.url);
      const $d = cheerio.load(d.text || '');
      p.description = htmlToText($d('#job-description, .job-description, [class*="description"]').first().html() || '');
    }
    return out;
  },
};

/** Frappe/ERPNext job portals expose /api/resource/Job Opening. */
const frappe = {
  name: 'frappe',
  reliable: true,
  match: (url, html) => /frappe\.|erpnext/i.test(url) || /frappe\.(boot|csrf_token|ready)|\/assets\/frappe\//i.test(html || ''),
  async list(url) {
    const origin = new URL(url).origin;
    const fields = encodeURIComponent(JSON.stringify(['name', 'job_title', 'route', 'location', 'description', 'status']));
    const filters = encodeURIComponent(JSON.stringify([['status', '=', 'Open']]));
    const res = await httpFetch(`${origin}/api/resource/Job%20Opening?fields=${fields}&filters=${filters}&limit_page_length=100`, { as: 'json' });
    must(res, 'Frappe API');
    return (res.json?.data || []).map((j) => ({
      title: String(j.job_title || j.name).trim(),
      url: j.route ? `${origin}/${j.route.replace(/^\//, '').split('/').map(encodeURIComponent).join('/')}` : `${origin}/jobs/${encodeURIComponent(j.name)}`,
      location: j.location,
      description: htmlToText(j.description || ''),
    }));
  },
};

/** SAP SuccessFactors and other SPA portals need a rendered DOM. */
const rendered = {
  name: 'rendered',
  reliable: false,
  match: (url, html) => /successfactors|jobs\.sap\.com|peoplesage|zohorecruit|bamboohr/i.test(url) || (html && htmlToText(html).length < 400 && /<script/i.test(html)),
  async list(url) {
    const page = await renderWithBrowser(url);
    if (!page?.ok) return [];
    return [...extractJsonLd(page.text, page.url), ...extractGeneric(page.text, page.url)];
  },
};

export const ADAPTERS = [workable, pinpoint, greenhouse, lever, applytojob, frappe];

/**
 * Fetch a careers page and return { postings, ats, reliable, status, sslOk, error }.
 */
export async function collectPostings(careersUrl) {
  const page = await httpFetch(careersUrl);
  const base = { status: page.status, sslOk: page.sslOk, finalUrl: page.url };
  if (!page.ok && !ADAPTERS.some((a) => a.match(careersUrl, ''))) {
    return { ...base, postings: [], ats: null, reliable: false, error: page.error || `HTTP ${page.status}` };
  }
  for (const a of ADAPTERS) {
    if (a.match(page.url || careersUrl, page.text)) {
      try {
        const postings = await a.list(page.url || careersUrl, page.text);
        if (postings.length || a.reliable) return { ...base, postings, ats: a.name, reliable: a.reliable };
      } catch (err) {
        return { ...base, postings: [], ats: a.name, reliable: false, error: err.message };
      }
    }
  }
  let postings = [...extractJsonLd(page.text, page.url), ...extractGeneric(page.text, page.url)];
  let ats = 'html';
  if (!postings.length && rendered.match(page.url, page.text)) {
    postings = await rendered.list(page.url);
    ats = 'rendered';
  }
  // Nothing the parsers recognise: let Claude (Haiku) read the page, when it is configured.
  if (!postings.length && page.ok && aiEnabled()) {
    try {
      postings = await extractPostingsClaude(page.text, page.url || careersUrl);
      if (postings.length) ats = 'claude';
    } catch (err) {
      console.warn(`[scrape] Claude could not read ${careersUrl}: ${err.message}`);
    }
  }
  const seen = new Set();
  postings = postings.filter((p) => {
    const k = `${p.title.toLowerCase()}|${p.url}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { ...base, postings, ats, reliable: false };
}
