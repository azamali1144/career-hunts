import { q, q1 } from '../db/client.js';
import { hostOf, normalizeUrl, normalizeCompanyName } from './normalize.js';
import { SHARED_HOSTS } from './dedupe.js';

/**
 * Company exclusion list. A rule hides every company whose website is on its domain (or a
 * subdomain), or whose name starts with its name as whole words, so "Securiti" covers
 * "Securiti AI" and "Securiti / Veeam Office" but "Pearl" does not cover "10Pearls".
 * Hidden companies' jobs leave the feed, the counts, the place cards and syncs. Nothing is
 * deleted: removing the rule brings them back.
 */

const hostSql = (a) => `lower(regexp_replace(regexp_replace(COALESCE(${a}.website, ''), '^[a-z]+://(www\\.)?', '', 'i'), '[/:?#].*$', ''))`;
const nameSql = (a) => `COALESCE(NULLIF(${a}.name_key, ''), lower(${a}.name))`;

/** SQL that matches rule `x` against company `a`. */
const ruleMatches = (a, x = 'x') => `(
  (${x}.domain IS NOT NULL AND (${hostSql(a)} = ${x}.domain OR ${hostSql(a)} LIKE '%.' || ${x}.domain))
  OR (${x}.name_key IS NOT NULL AND (${nameSql(a)} = ${x}.name_key OR ${nameSql(a)} LIKE ${x}.name_key || ' %'))
)`;

/** SQL condition: company `a` (default alias c) is on the exclusion list. */
export const excludedSql = (a = 'c') => `EXISTS (SELECT 1 FROM company_exclusions x WHERE ${ruleMatches(a)})`;
export const notExcludedSql = (a = 'c') => `NOT ${excludedSql(a)}`;

const DOMAIN_LIKE = /^(https?:\/\/)?(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?(\/\S*)?$/i;

/** One typed line -> a rule: a website/domain, or a company name. Null when there is nothing to match. */
export function parseEntry(line) {
  const s = String(line || '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (DOMAIN_LIKE.test(s)) {
    const domain = hostOf(normalizeUrl(/^https?:\/\//i.test(s) ? s : `https://${s}`));
    if (domain) return { label: domain, nameKey: null, domain };
  }
  const nameKey = normalizeCompanyName(s);
  return nameKey ? { label: s, nameKey, domain: null } : null;
}

/** A pasted list: one company per line (commas and semicolons also split). */
export const parseEntries = (text) => String(text || '').split(/[\n;,]+/).map(parseEntry).filter(Boolean);

/** The rule for a company row: its name, plus its own website's domain unless that host is shared (LinkedIn, Wix, ...). */
export function ruleForCompany(c) {
  const host = hostOf(c.website);
  const domain = host && !SHARED_HOSTS.test(host) ? host : null;
  const nameKey = normalizeCompanyName(c.name) || null;
  return { label: c.name, nameKey, domain };
}

async function insertRule(r) {
  const row = await q1(`
    INSERT INTO company_exclusions (label, name_key, domain) VALUES ($1, $2, $3)
    ON CONFLICT (coalesce(name_key, ''), coalesce(domain, '')) DO NOTHING
    RETURNING id`, [r.label, r.nameKey, r.domain]);
  return row?.id ?? null;
}

/** Add rules from typed text and/or company ids. Returns the ids added and the lines skipped as duplicates. */
export async function addExclusions({ text, companyIds = [] } = {}) {
  const rules = parseEntries(text);
  const ids = companyIds.map(Number).filter(Number.isFinite);
  if (ids.length) {
    const rows = await q('SELECT id, name, website FROM companies WHERE id = ANY($1)', [ids]);
    rules.push(...rows.map(ruleForCompany));
  }
  const added = [];
  let duplicates = 0;
  for (const r of rules) {
    const id = await insertRule(r);
    if (id) added.push(id); else duplicates += 1;
  }
  return { added: added.length, duplicates, ids: added };
}

export const removeExclusion = async (id) => (await q('DELETE FROM company_exclusions WHERE id = $1 RETURNING id', [id])).length > 0;
export const clearExclusions = async () => (await q('DELETE FROM company_exclusions RETURNING id')).length;

/** Every rule with what it hides: companies (a few names) and their active jobs. */
export function listExclusions() {
  return q(`
    SELECT x.id, x.label, x.name_key AS "nameKey", x.domain, x.created_at AS "createdAt",
      COUNT(DISTINCT c.id)::int AS companies,
      COUNT(DISTINCT j.id)::int AS jobs,
      (array_agg(DISTINCT c.name ORDER BY c.name) FILTER (WHERE c.id IS NOT NULL))[1:6] AS names
    FROM company_exclusions x
    LEFT JOIN companies c ON ${ruleMatches('c')}
    LEFT JOIN jobs j ON j.company_id = c.id AND j.is_active
    GROUP BY x.id
    ORDER BY x.created_at DESC, x.id DESC`);
}

/** Ids of every hidden company (used to skip them in syncs). */
export const excludedCompanyIds = async () => (await q(`SELECT c.id FROM companies c WHERE ${excludedSql('c')}`)).map((r) => r.id);
