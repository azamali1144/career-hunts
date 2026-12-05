import { db, nowIso } from '../db/client.js';
import { companies } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import { normalizeCompanyName, hostOf } from './normalize.js';
import { SHARED_HOSTS } from './dedupe.js';
import { isPlaceholderName, nameFromWebsite } from './screen.js';
import { cleanLocation, guessArea, guessCity, DEFAULT_COUNTRY } from './locations.js';

const IT = /(software|\bit\b|i\.t\.|information technology|web|\bapps?\b|mobile|digital|tech|computer|data|cloud|\bai\b|artificial intelligence|internet|saas|developer|programming|cyber|network|game|e-?commerce|\bseo\b|automation|robotics|consult)/i;
const NON_IT = /(construction|builder|real estate|propert|apartment|housing|\bmall\b|shopping|solar|restaurant|cafe|food|bakery|school|college|university|academy|hospital|clinic|pharmacy|medical|dental|salon|beauty|hotel|guest house|travel|tour|\bbank\b|insurance|furniture|textile|garment|clothing|boutique|grocery|\bstore\b|\bmart\b|\bshop\b|\bcar\b|motor|petrol|logistics|courier|cargo|interior|architect|\blaw\b|legal|advocate|chartered|\bgym\b|fitness|printing|wedding|photograph|marble|steel|cement|plumb|tailor|jewel|optic|mosque|church)/i;

/** IT / Non-IT / Unclear from a free-text category (Google Maps style: "Software company"). */
export function relevanceOf(category, name = '') {
  const text = `${category || ''} ${name || ''}`;
  if (IT.test(text)) return 'IT';
  if (NON_IT.test(text)) return 'Non-IT';
  return 'Unclear';
}

/** Hosts that identify one company (a shared ATS, social or form host does not). */
const ownHosts = (...urls) => urls.map(hostOf).filter((h) => h && !SHARED_HOSTS.test(h));
const placeOf = (c) => [c.area, c.city, c.country].filter(Boolean).join(', ') || 'no location';
const FILL = ['website', 'careersUrl', 'primaryEmail', 'hrEmail', 'phone', 'address', 'category'];

/**
 * Add a list of companies for one place. Each row's own Country/City/Area columns win; otherwise
 * the given location is used, and a missing city or area is read from the address when possible.
 * A company already in the database (same website host, or same name ignoring "Pvt Ltd") is not added
 * again and keeps its location; its blank fields are filled from the list.
 *
 * Returns a summary; with dryRun nothing is written.
 */
export async function importCompanies(rows, { country, city, area, dryRun = false, source = 'import' } = {}) {
  const defaults = cleanLocation({ country: country || DEFAULT_COUNTRY, city, area });
  const existing = await db.select().from(companies);
  const byHost = new Map();
  const byName = new Map();
  const index = (c) => {
    for (const h of ownHosts(c.website, c.careersUrl)) if (!byHost.has(h)) byHost.set(h, c);
    const k = c.nameKey || normalizeCompanyName(c.name);
    if (k && !byName.has(k)) byName.set(k, c);
  };
  existing.forEach(index);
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
    const match = hosts.map((h) => byHost.get(h)).find(Boolean) || byName.get(key);
    if (match) {
      if (match.id) {
        const patch = toFill.get(match.id) || {};
        for (const k of FILL) if (r[k] && !match[k] && !patch[k]) patch[k] = r[k];
        if (Object.keys(patch).length) toFill.set(match.id, patch);
        already.push({ name, matched: match.name, place: placeOf(match), by: hosts.some((h) => byHost.get(h) === match) ? 'website' : 'name' });
      } else {
        already.push({ name, matched: match.name, place: placeOf(match), by: 'listed twice in this file' });
      }
      continue;
    }
    const rowCity = r.city || defaults.city || guessCity(r.address);
    const loc = cleanLocation({
      country: r.country || defaults.country,
      city: rowCity,
      area: r.area || defaults.area || guessArea(r.address, rowCity),
    });
    let finalName = name;
    // Two different companies can share a name; keep both, told apart by their area.
    if (names.has(finalName.toLowerCase())) finalName = `${name} (${loc.area || loc.city || 'new'})`;
    names.add(finalName.toLowerCase());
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
      relevance: r.relevance || relevanceOf(r.category, name),
      websiteStatus: r.websiteStatus || null,
      statusNote: r.careersNote || null,
      ...loc,
      source,
    };
    toAdd.push(row);
    index(row); // so the same company twice in one file is caught
  }

  const byPlace = {};
  for (const r of toAdd) {
    const k = placeOf(r);
    byPlace[k] = (byPlace[k] || 0) + 1;
  }
  const summary = {
    rows: rows.length,
    added: toAdd.length,
    alreadyListed: already.length,
    filledBlanks: toFill.size,
    skipped: skipped.length,
    nonIt: toAdd.filter((r) => r.relevance === 'Non-IT').length,
    withWebsite: toAdd.filter((r) => r.website).length,
    withCareers: toAdd.filter((r) => r.careersUrl).length,
    byPlace: Object.entries(byPlace).sort((a, b) => b[1] - a[1]).map(([place, count]) => ({ place, count })),
    samples: {
      added: toAdd.slice(0, 15).map((r) => ({ name: r.name, place: placeOf(r), website: r.website, relevance: r.relevance })),
      alreadyListed: already.slice(0, 15),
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
