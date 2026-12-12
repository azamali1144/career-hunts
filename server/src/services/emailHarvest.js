import * as cheerio from 'cheerio';
import { hostOf } from './normalize.js';

/**
 * Finds publicly listed email addresses on pages: mailto links, plain text, Cloudflare-protected
 * addresses and "name [at] domain [dot] com" spellings. Nothing is ever guessed or pattern-built:
 * every address returned appears on the page it came from.
 */

const EMAIL_RE = /[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?)*\.[a-z]{2,24}/gi;
const OBFUSCATED_RE = /([a-z0-9][a-z0-9._%+-]{0,63})\s*[[({]\s*at\s*[\])}]\s*([a-z0-9-]+(?:\s*(?:[[({]\s*dot\s*[\])}]|\.)\s*[a-z0-9-]+)+)/gi;

const FILE_TLD = /\.(png|jpe?g|gif|svg|webp|avif|ico|bmp|tiff?|js|mjs|css|map|json|xml|php|html?|aspx?|woff2?|ttf|eot|mp4|webm|pdf|zip)$/i;
const JUNK_DOMAINS = /(^|\.)(example\.(com|org|net)|tecnologia\.com|allpremiumtools\.com|domain\.com|yourdomain\.com|yoursite\.com|mysite\.com|company\.com|email\.com|test\.com|sentry\.io|sentry-next\.wixpress\.com|wixpress\.com|wix\.com|godaddy\.com|squarespace\.com|w3\.org|schema\.org|sentry\.wixpress\.com|ingest\.sentry\.io|placeholder\.com|website\.com|site\.com|mail\.com|address\.com|xyz\.com|abc\.com|gravatar\.com|cloudflare\.com|wordpress\.(com|org)|elementor\.com|bootstrapmade\.com|templatemonster\.com|themeforest\.net|envato\.com|shopify\.com|hubspot\.com|mailchimp\.com|jquery\.com|github\.com|npmjs\.com|google\.com|apple\.com|facebook\.com|linkedin\.com|twitter\.com|x\.com|instagram\.com)$/i;
const JUNK_LOCAL = /^(you|your|yourname|your\.name|name|first\.?last|firstname\.?lastname|user|username|email|e-mail|mail|someone|somebody|john\.?doe|jane\.?doe|johndoe|janedoe|test|example|sample|demo|abc|xyz|noreply|no-reply|donotreply|do-not-reply|nobody|null|undefined|wordpress|webmaster|postmaster|hostmaster|abuse)$/i;
const FREE_MAIL = /(^|\.)(gmail\.com|googlemail\.com|yahoo\.(com|co\.uk|com\.pk)|ymail\.com|hotmail\.com|outlook\.com|live\.com|msn\.com|icloud\.com|aol\.com|proton(mail)?\.(me|com)|zoho\.com|yandex\.com|gmx\.com)$/i;
/** Job boards and platforms: an address there is the platform's, not the company's. */
const PLATFORM_DOMAINS = /(^|\.)(linkedin\.com|indeed\.com|rozee\.pk|bayt\.com|glassdoor\.com|mustakbil\.com|jobz\.pk|workable\.com|greenhouse\.io|lever\.co|bamboohr\.com|zohorecruit\.com|recruitee\.com|smartrecruiters\.com|myworkdayjobs\.com|breezy\.hr|teamtailor\.com|naukrigulf\.com|gulftalent\.com)$/i;

export const HR_LOCAL = /(^|[._-])(hr|hrd|hrm|hrbp|career|careers|job|jobs|recruit|recruits|recruiter|recruiters|recruitment|recruiting|talent|talents|talentacquisition|ta|hiring|hire|people|peopleops|cv|cvs|resume|resumes|apply|applications?|join|joinus|join-us|joinourteam|workwithus|work|internship|internships|vacancy|vacancies|humanresources?|human\.resources?|staffing|employment)([._-]|\d*$)/i;
const GENERAL_LOCAL = /^(info|contact|contactus|hello|hi|sales|support|help|helpdesk|admin|office|marketing|business|bd|enquiry|enquiries|inquiry|inquiries|billing|accounts?|finance|service|services|customer|customercare|care|team|general|media|press|pr|partners?|partnership|feedback|query|queries|ask)\d*$/i;

const ENTITIES = { amp: '&', nbsp: ' ', commat: '@', period: '.', lt: '<', gt: '>', quot: '"', apos: "'" };
/** Page text with every tag turned into a space, so "Contact</a>info@x.com" never glues into one address. */
export function pageText(html = '') {
  return String(html)
    .replace(/<(script|style|noscript|svg)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ');
}

/** Lower-case and strip mailto/query noise; null when it is not a usable public address. */
export function cleanEmail(raw) {
  let e = String(raw || '').trim().toLowerCase();
  try { e = decodeURIComponent(e); } catch { /* keep as is */ }
  e = e.replace(/^mailto:/, '').split('?')[0].replace(/^[^a-z0-9]+/, '').replace(/[^a-z0-9]+$/, '');
  const m = e.match(/^([a-z0-9][a-z0-9._%+-]{0,63})@([a-z0-9.-]+\.[a-z]{2,24})$/);
  if (!m) return null;
  const [, local, domain] = m;
  if (FILE_TLD.test(e) || /\.\./.test(e) || domain.includes('..')) return null;
  if (/@\d+x\./.test(e) || /^\d+x$/.test(local)) return null; // image@2x.png leftovers
  if (/^[0-9a-f]{16,}$/.test(local)) return null; // sentry-style hashes
  if (JUNK_DOMAINS.test(domain) || JUNK_LOCAL.test(local)) return null;
  if (/^\d+$/.test(local) && local.length > 6) return null; // phone numbers glued to @
  return e;
}

/** Cloudflare email protection: hex string -> address. */
export function decodeCfEmail(hex) {
  try {
    const key = parseInt(hex.slice(0, 2), 16);
    let out = '';
    for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
    return out;
  } catch { return ''; }
}

/** Every address on a page: [{ email, how }] where how is mailto | text | cloudflare | obfuscated. */
export function extractEmails(html = '') {
  const found = new Map();
  const add = (raw, how) => {
    const e = cleanEmail(raw);
    if (e && (!found.has(e) || how === 'mailto')) found.set(e, how);
  };
  const $ = cheerio.load(html || '');
  $('a[href^="mailto:" i]').each((_, a) => {
    for (const part of String($(a).attr('href')).replace(/^mailto:/i, '').split('?')[0].split(/[,;]/)) add(part, 'mailto');
  });
  $('[data-cfemail]').each((_, el) => add(decodeCfEmail($(el).attr('data-cfemail') || ''), 'cloudflare'));
  $('a[href*="email-protection#"]').each((_, a) => add(decodeCfEmail(String($(a).attr('href')).split('#')[1] || ''), 'cloudflare'));
  const text = pageText(html);
  for (const m of text.matchAll(EMAIL_RE)) add(m[0], 'text');
  for (const m of text.matchAll(OBFUSCATED_RE)) add(`${m[1]}@${m[2].replace(/\s*[[({]\s*dot\s*[\])}]\s*|\s*\.\s*/gi, '.')}`, 'obfuscated');
  // Addresses in attributes (content="", value="") that are not links, e.g. JSON-LD "email": "...".
  $('script[type="application/ld+json"]').each((_, s) => {
    for (const m of ($(s).html() || '').matchAll(EMAIL_RE)) add(m[0], 'text');
  });
  return [...found].map(([email, how]) => ({ email, how }));
}

/** Plain text (a job description): every address in it. */
export function extractEmailsFromText(text = '') {
  const out = new Set();
  for (const m of String(text).matchAll(EMAIL_RE)) { const e = cleanEmail(m[0]); if (e) out.add(e); }
  for (const m of String(text).matchAll(OBFUSCATED_RE)) {
    const e = cleanEmail(`${m[1]}@${m[2].replace(/\s*[[({]\s*dot\s*[\])}]\s*|\s*\.\s*/gi, '.')}`);
    if (e) out.add(e);
  }
  return [...out];
}

const SECOND_LEVEL = /^(com|co|net|org|gov|edu|ac|biz|gob|ltd|plc|sch|info)$/;
/** Registrable domain: "careers.acme.com.pk" -> "acme.com.pk". */
export function baseDomain(host) {
  const parts = String(host || '').toLowerCase().replace(/^www\./, '').split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const n = parts.length;
  if (parts[n - 1].length === 2 && SECOND_LEVEL.test(parts[n - 2])) return parts.slice(-3).join('.');
  return parts.slice(-2).join('.');
}

export const emailDomain = (e) => String(e).split('@')[1] || '';
export const isFreeMail = (e) => FREE_MAIL.test(emailDomain(e));
export const isPlatformEmail = (e) => PLATFORM_DOMAINS.test(emailDomain(e));

/** hr when the address or the page it sits on is about hiring; general otherwise. */
export function classifyEmail(email, { hiringPage = false } = {}) {
  const local = email.split('@')[0];
  if (HR_LOCAL.test(local)) return 'hr';
  if (hiringPage && !GENERAL_LOCAL.test(local)) return 'hr';
  return 'general';
}

/**
 * Should an address found on the company's own site be kept? Its own domain (or a sibling with the
 * same name), a free-mail address, or another domain written as a mailto link (not a template or platform).
 */
export function belongsToCompany(email, siteHost, how) {
  const dom = emailDomain(email);
  if (isPlatformEmail(email)) return false;
  const site = baseDomain(siteHost);
  if (baseDomain(dom) === site) return true;
  const label = (d) => baseDomain(d).split('.')[0];
  if (label(dom) && label(dom) === label(site)) return true; // acme.com vs acme.com.pk
  if (isFreeMail(email)) return true;
  return how === 'mailto';
}

const HIRING_PATH = /(career|careers|jobs?|join|hiring|vacanc|opening|work-with|workwithus|recruit|talent|internship)/i;
const CONTACT_PATH = /(contact|about|team|company|support|privacy|imprint|impressum|legal|reach|get-in-touch|location|office)/i;
export const isHiringUrl = (url) => HIRING_PATH.test(String(url).replace(/^https?:\/\/[^/]+/, ''));

/** Same-site links worth reading for emails, best first. */
export function pickPages(html, pageUrl, max = 7) {
  const $ = cheerio.load(html || '');
  const site = baseDomain(hostOf(pageUrl));
  const scored = new Map();
  $('a[href]').each((_, a) => {
    const href = $(a).attr('href');
    if (!href || /^(#|mailto:|tel:|javascript:)/i.test(href)) return;
    let u;
    try { u = new URL(href, pageUrl); } catch { return; }
    if (!/^https?:$/.test(u.protocol) || baseDomain(u.hostname) !== site) return;
    if (/\.(pdf|jpe?g|png|zip|docx?)$/i.test(u.pathname)) return;
    u.hash = '';
    const key = u.toString();
    if (key.replace(/\/$/, '') === String(pageUrl).replace(/\/$/, '')) return;
    const label = `${u.pathname} ${$(a).text()}`.toLowerCase();
    let score = 0;
    if (/contact|get in touch|reach us/.test(label)) score = 10;
    else if (HIRING_PATH.test(label)) score = 9;
    else if (/about|team|company|who we are/.test(label)) score = 6;
    else if (CONTACT_PATH.test(label)) score = 3;
    if (score && (!scored.has(key) || scored.get(key) < score)) scored.set(key, score);
  });
  return [...scored].sort((a, b) => b[1] - a[1]).slice(0, max).map(([u]) => u);
}

/** Picks the best HR and general address from a list of { email, kind, sourceUrl }. */
export function bestEmails(list, siteHost) {
  const own = (e) => baseDomain(emailDomain(e)) === baseDomain(siteHost);
  const rank = (r) => (own(r.email) ? 0 : isFreeMail(r.email) ? 1 : 2)
    + (/^(hr|careers?|jobs|recruit)/.test(r.email) ? -0.5 : 0)
    + (/^(info|contact|hello)/.test(r.email) ? -0.3 : 0);
  const pick = (kind) => list.filter((r) => r.kind === kind).sort((a, b) => rank(a) - rank(b))[0]?.email || null;
  return { hr: pick('hr'), general: pick('general') };
}
