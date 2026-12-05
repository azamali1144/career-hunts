import { eq, inArray, or } from 'drizzle-orm';
import { db } from '../db/client.js';
import { companies, jobs, jobBlocklist } from '../db/schema.js';
import { normalizeCompanyName, titleKey, canonicalUrl, hostOf } from './normalize.js';

/**
 * Duplicate detection for incoming roles. A posting counts as one we already have when, at the
 * same company (or another row for the same company: same normalised name or same website):
 *   - its title key matches (order-insensitive title: "Sr. Node.js Developer" = "Node.js Developer - Senior"),
 *   - or its titles are near-identical (typos, an extra filler word),
 *   - or it points at the same posting URL (when the URL is a posting, not the shared careers page).
 * The same checks run against the blocklist (deleted and applied roles), so those never come back.
 */

// Hosts shared by many companies (job boards, ATS, forms): never treat them as "same company".
export const SHARED_HOSTS = /(^|\.)(workable\.com|lever\.co|greenhouse\.io|jazzhr\.com|applytojob\.com|pinpointhq\.com|bamboohr\.com|zohorecruit\.com|recruitee\.com|smartrecruiters\.com|breezy\.hr|linkedin\.com|indeed\.com|rozee\.pk|google\.com|forms\.gle|facebook\.com|azurewebsites\.net|github\.io|wixsite\.com|blogspot\.com|instagram\.com|linktr\.ee|business\.site|twitter\.com|x\.com|youtube\.com)$/i;

function levenshtein(a, b) {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i += 1) {
    const cur = [i];
    for (let j = 1; j <= n; j += 1) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}

/** True when two title keys name the same role (exact, or a typo / one extra filler word apart). */
export function sameRole(keyA, keyB) {
  if (!keyA || !keyB) return false;
  if (keyA === keyB) return true;
  const a = keyA.split(' ');
  const b = keyB.split(' ');
  const setB = new Set(b);
  const inter = a.filter((w) => setB.has(w)).length;
  const union = new Set([...a, ...b]).size;
  // Same words except one, and that word is not what makes the role different (seniority, stack, level).
  const diff = [...a.filter((w) => !setB.has(w)), ...b.filter((w) => !new Set(a).has(w))];
  const meaningful = diff.some((w) => /^(senior|junior|lead|principal|staff|head|manager|intern|associate|[0-9]+)$/.test(w) || w.length > 3);
  if (union >= 4 && inter / union >= 0.8 && !meaningful) return true;
  // Typos: whole key within 10% edit distance.
  const longest = Math.max(keyA.length, keyB.length);
  return longest >= 12 && levenshtein(keyA, keyB) / longest <= 0.1;
}

/** Specific posting URL (not the company's shared careers page or home page). */
export function postingUrl(url, company = {}) {
  const cu = canonicalUrl(url);
  if (!cu) return null;
  if (cu === canonicalUrl(company.careersUrl) || cu === canonicalUrl(company.website)) return null;
  return cu;
}

/** Ids and name keys of every company row that is the same company as this one. */
export async function sameCompanyRows(company, tx = db) {
  const nameKey = company.nameKey || normalizeCompanyName(company.name);
  const host = hostOf(company.website);
  const conds = [eq(companies.id, company.id)];
  if (nameKey) conds.push(eq(companies.nameKey, nameKey));
  const rows = await tx.select({ id: companies.id, name: companies.name, nameKey: companies.nameKey, website: companies.website }).from(companies).where(or(...conds));
  if (host && !SHARED_HOSTS.test(host)) {
    for (const c of await tx.select({ id: companies.id, name: companies.name, nameKey: companies.nameKey, website: companies.website }).from(companies)) {
      if (hostOf(c.website) === host && !rows.some((r) => r.id === c.id)) rows.push(c);
    }
  }
  return rows;
}

/**
 * Look for this posting among existing jobs and the blocklist.
 * Returns { job } (an existing row to refresh), { blocked } (a blocklist entry), or {} when new.
 */
export async function findDuplicate(company, title, url, tx = db) {
  const key = titleKey(title);
  const posting = postingUrl(url, company);
  const siblings = await sameCompanyRows(company, tx);
  const ids = siblings.map((c) => c.id);
  const keys = [...new Set(siblings.map((c) => c.nameKey || normalizeCompanyName(c.name)))];

  const candidates = await tx.select().from(jobs).where(inArray(jobs.companyId, ids));
  const pick = (list) => list.find((j) => j.companyId === company.id) || list[0];
  const exact = candidates.filter((j) => j.titleKey === key || (posting && j.canonicalUrl === posting));
  if (exact.length) return { job: pick(exact) };
  const fuzzy = candidates.filter((j) => sameRole(j.titleKey, key));
  if (fuzzy.length) return { job: pick(fuzzy) };

  const blockConds = [inArray(jobBlocklist.companyKey, keys)];
  if (posting) blockConds.push(eq(jobBlocklist.canonicalUrl, posting));
  const blocked = await tx.select().from(jobBlocklist).where(or(...blockConds));
  const hit = blocked.find((b) => (keys.includes(b.companyKey) && sameRole(b.titleKey, key)) || (posting && b.canonicalUrl === posting));
  if (hit) return { blocked: hit };
  return {};
}

/**
 * Groups of rows in the database that are the same role (for the clean-up). Each group is sorted
 * so the row to keep comes first: acted on, then oldest.
 */
export async function duplicateGroups() {
  const rows = (await db.select({ job: jobs, company: companies }).from(jobs).innerJoin(companies, eq(jobs.companyId, companies.id)))
    .map((r) => ({ ...r.job, company: r.company, companyKey: r.company.nameKey || normalizeCompanyName(r.company.name) }));
  const used = new Set();
  const groups = [];
  for (const a of rows) {
    if (used.has(a.id)) continue;
    const group = [a];
    for (const b of rows) {
      if (b.id === a.id || used.has(b.id)) continue;
      const sameCompany = a.companyId === b.companyId || a.companyKey === b.companyKey
        || (hostOf(a.company.website) && hostOf(a.company.website) === hostOf(b.company.website) && !SHARED_HOSTS.test(hostOf(a.company.website)));
      if (!sameCompany) continue;
      const pa = postingUrl(a.jobUrl, a.company);
      if (sameRole(a.titleKey, b.titleKey) || (pa && pa === postingUrl(b.jobUrl, b.company))) group.push(b);
    }
    if (group.length > 1) {
      group.forEach((j) => used.add(j.id));
      groups.push(group);
    }
  }
  return groups;
}

