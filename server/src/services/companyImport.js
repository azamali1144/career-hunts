import { db, nowIso } from '../db/client.js';
import { companies } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import { normalizeCompanyName, hostOf, isSocialJobsUrl } from './normalize.js';
import { SHARED_HOSTS } from './dedupe.js';
import { isPlaceholderName, nameFromWebsite } from './screen.js';
import { cleanLocation, cleanPlace, guessArea, guessCity, metroOf, DEFAULT_COUNTRY } from './locations.js';

const IT = /(software|\bit\b|i\.t\.|information technology|web|\bapps?\b|mobile|digital|tech|computer|data|cloud|\bai\b|artificial intelligence|internet|saas|developer|programming|cyber|network|game|e-?commerce|\bseo\b|automation|robotics|consult)/i;
const NON_IT = /(construction|builder|real estate|propert|apartment|housing|\bmall\b|shopping|solar|restaurant|cafe|food|bakery|school|college|university|academy|hospital|clinic|pharmacy|medical|dental|salon|beauty|hotel|guest house|travel|tour|\bbank\b|insurance|furniture|textile|garment|clothing|boutique|grocery|\bstore\b|\bmart\b|\bshop\b|\bcar\b|motor|petrol|logistics|courier|cargo|interior|architect|\blaw\b|legal|advocate|chartered|\bgym\b|fitness|printing|wedding|photograph|marble|steel|cement|plumb|tailor|jewel|optic|mosque|church)/i;

/** IT / Non-IT / Unclear from a free-text category (Google Maps style: "Software company"). */
export function relevanceOf(category, name = '') {
  const text = `${category || ''} ${name || ''}`;
  if (IT.test(text)) return 'IT';
  if (NON_IT.test(text)) return 'Non-IT';
  return 'Unclear';
}

/** Map a sheet's relevance label ("Non-IT (check)", "Category unclear", "Freelancer / unclear") to IT / Non-IT / Unclear. */
export function normalizeRelevance(value, category, name) {
  const v = String(value || '').trim();
  if (!v) return relevanceOf(category, name);
  if (/non[\s-]?it/i.test(v)) return 'Non-IT';
  if (/unclear|freelanc|unknown|check/i.test(v)) return 'Unclear';
  if (/^it\b/i.test(v) || /^yes$/i.test(v)) return 'IT';
  return relevanceOf(category, name);
}

/** "Islamabad (other)", "Rawalpindi (exact area unknown)" or the city's own name mean "no area". */
function cleanArea(area, city) {
  const a = cleanPlace(area);
  if (!a) return null;
  if (/\((other|exact area unknown|unknown)\)$/i.test(a) || /^(other|unknown|n\/a|-)$/i.test(a)) return null;
  if (city && a.toLowerCase() === String(city).toLowerCase()) return null;
  return a;
}

/** Hosts that identify one company (a shared ATS, social or form host does not). */
const ownHosts = (...urls) => urls.map(hostOf).filter((h) => h && !SHARED_HOSTS.test(h));
const placeOf = (c) => [c.area, c.city, c.country].filter(Boolean).join(', ') || 'no location';
const digits = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const squash = (a) => String(a || '').toLowerCase().replace(/[^a-z0-9]/g, '');
// Google Maps names like "Software House" or "Web Developer" say nothing about which business it is.
const GENERIC = /^(software|software house|software company|web|web developer|website designer|web design|it|it company|it services|digital marketing|seo|app developer|developer|freelancer|tech|technologies|solutions)$/;
const same = (a, b) => String(a || '').toLowerCase() === String(b || '').toLowerCase();
const FILL = ['website', 'careersUrl', 'primaryEmail', 'hrEmail', 'phone', 'address', 'category'];

/**
 * Where a row goes. A typed city wins over the file, then the file's City column (a satellite town
 * such as Taxila goes to its metro city, Rawalpindi), then the city named in the address. A town
 * that differs from the final city becomes one of its areas.
 */
function locate(r, defaults) {
  const city = cleanPlace(defaults.city || metroOf(r.city) || r.city || guessCity(r.address));
  let area = r.area;
  // A town outside the chosen city (Taxila in a Rawalpindi list) becomes one of its areas.
  if (r.city && city && !same(r.city, city) && (!area || same(area, r.city))) area = r.city;
  return {
    country: cleanPlace(r.country || defaults.country),
    city,
    area: cleanArea(defaults.area || area, city) || guessArea(r.address, city),
  };
}

/**
 * Add a list of companies. A company already in the database is not added again and keeps its
 * location; its blank fields are filled from the list. "Already in the database" means the same
 * website or careers-page domain anywhere, or the same name (ignoring "Pvt Ltd", "Inc"...) in the
 * same city when the websites don't contradict it. Returns a summary; with dryRun nothing is written.
 */
export async function importCompanies(rows, { country, city, area, dryRun = false, source = 'import' } = {}) {
  const defaults = cleanLocation({ country: country || DEFAULT_COUNTRY, city, area });
  const existing = await db.select().from(companies);
  const byHost = new Map();
  const byName = new Map(); // nameKey -> [company]
  const index = (c) => {
    for (const h of ownHosts(c.website, c.careersUrl)) if (!byHost.has(h)) byHost.set(h, c);
    const k = c.nameKey || normalizeCompanyName(c.name);
    if (!k) return;
    if (!byName.has(k)) byName.set(k, []);
    byName.get(k).push(c);
  };
  existing.forEach(index);
  // Keep one spelling per place: a new "Dha" or "blue area" joins the existing "DHA" / "Blue Area".
  const spelling = new Map();
  const canon = (loc) => {
    const out = {};
    let path = '';
    for (const k of ['country', 'city', 'area']) {
      if (!loc[k]) { out[k] = null; continue; }
      path += `|${loc[k].toLowerCase()}`;
      if (!spelling.has(path)) spelling.set(path, loc[k]);
      out[k] = spelling.get(path);
    }
    return out;
  };
  existing.forEach((c) => canon(c));
  const names = new Set(existing.map((c) => c.name.toLowerCase()));

  const toAdd = [];
  const toFill = new Map(); // id -> patch
  const already = [];
  const skipped = [];

  for (const r of rows) {
    const name = isPlaceholderName(r.name) ? nameFromWebsite(r.website) || r.name : r.name;
    if (!name || name.length < 2) { skipped.push({ name: r.name || '(blank)', reason: 'No company name' }); continue; }
    const key = normalizeCompanyName(name);
    const hosts = ownHosts(r.website, r.careersUrl);
    const loc = canon(locate(r, defaults));

    let match = hosts.map((h) => byHost.get(h)).find(Boolean);
    let by = 'website';
    if (!match) {
      // Same name in the same city, when the websites don't say they're different firms, and (for a
      // generic name) the phone or address agrees too.
      match = (byName.get(key) || []).find((c) => {
        const theirs = ownHosts(c.website, c.careersUrl);
        if (!same(c.city, loc.city) || (hosts.length && theirs.length && !hosts.some((h) => theirs.includes(h)))) return false;
        const samePhone = digits(r.phone).length >= 9 && digits(r.phone) === digits(c.phone);
        const sameAddress = squash(r.address).length > 8 && squash(r.address) === squash(c.address);
        return GENERIC.test(key) ? samePhone || sameAddress : true;
      });
      by = 'name';
    }
    if (match) {
      if (match.id) {
        const patch = toFill.get(match.id) || {};
        for (const k of FILL) if (r[k] && !match[k] && !patch[k]) patch[k] = r[k];
        if (Object.keys(patch).length) toFill.set(match.id, patch);
        already.push({ name, matched: match.name, place: placeOf(match), by });
      } else {
        already.push({ name, matched: match.name, place: placeOf(match), by: `${by}, listed twice in this file` });
      }
      continue;
    }

    let finalName = name;
    // Different companies can share a name (in other cities, or a chain); keep both, told apart by place.
    if (names.has(finalName.toLowerCase())) finalName = `${name} (${loc.area || loc.city || 'new'})`;
    if (names.has(finalName.toLowerCase())) finalName = `${name} (${[loc.area, loc.city].filter(Boolean).join(', ')} ${toAdd.length})`;
    names.add(finalName.toLowerCase());
    const researched = Boolean(r.websiteStatus || r.careersNote);
    const row = {
      name: finalName,
      nameKey: key,
      website: r.website || null,
      careersUrl: r.careersUrl || null,
      primaryEmail: r.primaryEmail || null,
      emailVerified: Boolean(r.emailVerified),
      hrEmail: r.hrEmail || null,
      category: r.category || null,
      address: r.address || null,
      phone: r.phone || null,
      relevance: normalizeRelevance(r.relevance, r.category, name),
      websiteStatus: r.websiteStatus || null,
      statusNote: r.careersNote || (r.careersUrl && isSocialJobsUrl(r.careersUrl) ? 'Jobs are posted on LinkedIn or social media; open the link to check' : null),
      // The list was researched by hand (it has a website status): don't hunt for a careers page right away.
      careersCheckedAt: researched && (!r.careersUrl || isSocialJobsUrl(r.careersUrl)) ? nowIso() : null,
      ...loc,
      source,
    };
    toAdd.push(row);
    index(row); // so the same company twice in one file is caught
  }

  const tally = (f) => {
    const t = {};
    for (const r of toAdd) t[f(r)] = (t[f(r)] || 0) + 1;
    return Object.entries(t).sort((a, b) => b[1] - a[1]).map(([place, count]) => ({ place, count }));
  };
  const summary = {
    rows: rows.length,
    added: toAdd.length,
    alreadyListed: already.length,
    filledBlanks: toFill.size,
    skipped: skipped.length,
    nonIt: toAdd.filter((r) => r.relevance === 'Non-IT').length,
    withWebsite: toAdd.filter((r) => r.website).length,
    withCareers: toAdd.filter((r) => r.careersUrl && !isSocialJobsUrl(r.careersUrl)).length,
    onLinkedIn: toAdd.filter((r) => r.careersUrl && isSocialJobsUrl(r.careersUrl)).length,
    byCity: tally((r) => [r.city, r.country].filter(Boolean).join(', ') || 'no location'),
    byPlace: tally(placeOf),
    samples: {
      added: toAdd.slice(0, 15).map((r) => ({ name: r.name, place: placeOf(r), website: r.website, relevance: r.relevance })),
      alreadyListed: already.slice(0, 30),
      skipped: skipped.slice(0, 10),
    },
    location: defaults,
    dryRun,
  };
  if (dryRun) return summary;

  await db.transaction(async (tx) => {
    for (let i = 0; i < toAdd.length; i += 200) await tx.insert(companies).values(toAdd.slice(i, i + 200));
    for (const [id, patch] of toFill) await tx.update(companies).set({ ...patch, updatedAt: nowIso() }).where(eq(companies.id, id));
  });
  return summary;
}
