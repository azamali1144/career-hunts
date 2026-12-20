/** Shared normalisation helpers used by the seed, the scraper and the API. */

export function normalizeTitle(title = '') {
  return String(title)
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9+#./ ]+/g, ' ')
    .replace(/\b(sr)\b\.?/g, 'senior')
    .replace(/\b(jr)\b\.?/g, 'junior')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeUrl(url) {
  if (!url) return null;
  let u = String(url).trim();
  if (!/^https?:\/\//i.test(u)) return null;
  try {
    const parsed = new URL(u);
    for (const p of [...parsed.searchParams.keys()]) {
      if (/^utm_|^fbclid$|^gclid$/i.test(p)) parsed.searchParams.delete(p);
    }
    parsed.hash = '';
    u = parsed.toString();
  } catch {
    return null;
  }
  return u;
}

export function normalizeCompanyName(name = '') {
  return String(name)
    .toLowerCase()
    .replace(/\|.*$/, '')
    .replace(/\((pvt|private)\)|\b(pvt|private|ltd|limited|llc|inc|co|smc|company)\b\.?/g, ' ')
    // Arabic names (Saudi lists) are kept, without vowel marks or tatweel and with one alef form,
    // so "شركة تقنيات" has a key and is not added again on the next import.
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[\u0622\u0623\u0625]/g, '\u0627')
    .replace(/[^a-z0-9\u0621-\u064A ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Newspaper-ad and job-aggregator sites: they re-post other people's ads on listing pages and
 * usually have no way to apply. A careers link here is never a company's own careers page.
 */
export const AGGREGATOR_HOSTS = ['jobz.pk', 'paperpk.com', 'pakistanjobsbank.com', 'jobsalert.pk', 'careerokay.com', 'bayrozgar.com', 'jobustad.com', 'jooble.org', 'pakpositions.com', 'jobs.com.pk', 'jang.com.pk', 'express.pk', 'dawn.com', 'pkjobs.pk', 'jobspk.xyz', 'nawaiwaqt.com.pk'];
const AGGREGATOR_RE = new RegExp(`(^|\\.)(${AGGREGATOR_HOSTS.map((h) => h.replace(/\./g, '\\.')).join('|')})$`, 'i');
export const isAggregatorHost = (host) => Boolean(host && AGGREGATOR_RE.test(host));
export const isAggregatorUrl = (url) => isAggregatorHost(hostOf(url));

/** Careers links that point at LinkedIn, Facebook, job boards, aggregators or forms: a sync can't read roles from them. */
export function isSocialJobsUrl(url) {
  const h = hostOf(url);
  return Boolean(h && (/(^|\.)(linkedin\.com|facebook\.com|fb\.com|instagram\.com|indeed\.com|rozee\.pk|glassdoor\.com|mustakbil\.com|google\.com|forms\.gle|twitter\.com|x\.com)$/i.test(h) || isAggregatorHost(h)));
}

/**
 * A link that cannot be a job posting of the company: LinkedIn/job boards/social (never scraped),
 * or a course, learning or services page (training sites and service menus list "DevOps", "PHP").
 */
export function isNonPostingUrl(url) {
  if (!url) return false;
  if (isSocialJobsUrl(url)) return true;
  try {
    return /\/(courses?|learning|services?|training)(\/|$)/i.test(new URL(url).pathname);
  } catch {
    return false;
  }
}

export function detectWorkMode(location = '') {
  const l = String(location).toLowerCase();
  if (/hybrid/.test(l)) return 'Hybrid';
  if (/remote/.test(l) && !/islamabad|lahore|karachi|on-?site/.test(l)) return 'Remote';
  if (/remote/.test(l)) return 'Hybrid';
  if (l) return 'On-site';
  return null;
}

export function isEmail(v) {
  return typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
}

// CP1252 code points 0x80-0x9F that differ from Latin-1.
const CP1252 = new Map(Object.entries({
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89,
  'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95,
  '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
}));

function decodeOnce(s) {
  const bytes = [];
  for (const ch of s) {
    const code = ch.codePointAt(0);
    if (code < 0x100) bytes.push(code);
    else if (CP1252.has(ch)) bytes.push(CP1252.get(ch));
    else return null; // a real non-Latin character: the string is not mojibake
  }
  const out = Buffer.from(bytes).toString('utf8');
  return out.includes('�') ? null : out;
}

/** Repairs UTF-8 text that was read as CP1252, possibly twice (e.g. "Ã¢â‚¬â€œ" -> "–"). */
export function fixMojibake(s) {
  if (typeof s !== 'string' || !/[ÃÂâð]/.test(s)) return s;
  let out = s;
  for (let i = 0; i < 3; i += 1) {
    const next = decodeOnce(out);
    if (!next || next === out) break;
    out = next;
  }
  return out;
}

const TITLE_FILLER = new Set(['position', 'job', 'opening', 'openings', 'vacancy', 'hiring', 'urgent', 'urgently', 'required', 'needed', 'wanted', 'for', 'the', 'a', 'an', 'of', 'and', 'in', 'at', 'with', 'to', 'role', 'new', 'pakistan', 'islamabad', 'rawalpindi', 'lahore', 'karachi', 'remote', 'hybrid', 'onsite', 'on-site', 'full-time', 'fulltime', 'full', 'time', 'permanent', 'contract']);
const TITLE_SYNONYM = {
  sr: 'senior', snr: 'senior', jr: 'junior', eng: 'engineer', engr: 'engineer', engineers: 'engineer', dev: 'developer', developers: 'developer',
  mgr: 'manager', 'nodejs': 'node', 'node.js': 'node', reactjs: 'react', 'react.js': 'react', vuejs: 'vue', 'vue.js': 'vue', nestjs: 'nest', 'nest.js': 'nest',
  'next.js': 'next', nextjs: 'next', js: 'javascript', ts: 'typescript', 'ai/ml': 'ai ml', 'fullstack': 'full stack', 'full-stack': 'full stack',
  backend: 'back end', 'back-end': 'back end', frontend: 'front end', 'front-end': 'front end', swe: 'software engineer', sde: 'software engineer',
  ml: 'machine learning', ii: '2', iii: '3', iv: '4',
};

/**
 * Order-insensitive key for a job title, so "Sr. Node.js Developer (Remote)", "Senior NodeJS Developer"
 * and "Node.js Developer - Senior" collapse to the same role.
 */
export function titleKey(title = '') {
  const words = String(title).toLowerCase()
    .replace(/[()[\]{}|,;:!?"'’`]+/g, ' ')
    .replace(/\b(node|react|vue|next|nest|express)[\s.-]?js\b/g, '$1')
    .replace(/\s[-–—/]\s/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^[.\-/]+|[.\-/]+$/g, ''))
    .filter(Boolean)
    .flatMap((w) => (TITLE_SYNONYM[w] || w).split(' '))
    .filter((w) => !TITLE_FILLER.has(w) && !/^\d+\+?$|^\d+-\d+$/.test(w) && !/^(years?|yrs?|exp(erience)?)$/.test(w));
  return [...new Set(words)].sort().join(' ') || normalizeTitle(title);
}

const KEEP_PARAM = /^(id|jid|job|jobid|job_id|gh_jid|lever-?id|posting|position|positionid|req|reqid|requisition|vacancy|p)$/i;

/**
 * Canonical form of a posting URL for duplicate checks: no scheme, no www, lower-case host,
 * no trailing slash, no tracking or sorting parameters (only ids that name the posting are kept).
 */
export function canonicalUrl(url) {
  const n = normalizeUrl(url);
  if (!n) return null;
  try {
    const u = new URL(n);
    const keep = [...u.searchParams.entries()].filter(([k]) => KEEP_PARAM.test(k)).sort(([a], [b]) => a.localeCompare(b));
    const query = keep.length ? `?${keep.map(([k, v]) => `${k.toLowerCase()}=${v}`).join('&')}` : '';
    const pathName = decodeURIComponent(u.pathname).replace(/\/+$/, '').replace(/\/index\.(html?|php|aspx?)$/i, '');
    return `${u.hostname.toLowerCase().replace(/^www\./, '')}${pathName}${query}`;
  } catch {
    return null;
  }
}
