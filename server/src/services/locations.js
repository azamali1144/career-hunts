import { q } from '../db/client.js';

/** Location the bundled Gulberg import files belong to. */
export const SEED_LOCATION = { country: 'Pakistan', city: 'Islamabad', area: 'Gulberg' };
export const DEFAULT_COUNTRY = 'Pakistan';
/** Query value that selects companies with no area set. */
export const NO_AREA = '__none';

/** Trim and collapse spaces; "BLUE AREA" / "blue area" -> "Blue Area". Mixed case is kept as typed. */
export function cleanPlace(v) {
  if (v == null) return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (s === s.toLowerCase() || s === s.toUpperCase()) {
    return s.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (_m, a, b) => a + b.toUpperCase());
  }
  return s;
}

export function cleanLocation({ country, city, area } = {}) {
  return { country: cleanPlace(country), city: cleanPlace(city), area: cleanPlace(area) };
}

/**
 * Well-known business areas per city, used to guess the area from a street address.
 * Names are tried in order, so the more specific one goes first ("North Nazimabad" before "Nazimabad").
 */
const AREAS = {
  Islamabad: ['Blue Area', 'Gulberg Greens', 'Gulberg Residencia', 'Gulberg', 'DHA', 'Bahria Town', 'Park Road', 'Chak Shahzad', 'Bani Gala', 'PWD', 'Soan Gardens', 'Ghauri Town', 'Korang Town', 'Media Town', 'Margalla Town', 'Faisal Town', 'CBR Town', 'Jinnah Garden', 'Top City', 'Mumtaz City', 'Pakistan Town', 'Naval Anchorage', 'National Science and Technology Park', 'NSTP', 'Software Technology Park', 'Kahuta Road', 'Lehtrar Road', 'Expressway', 'Zone V', 'Zone IV', 'Zone II'],
  Rawalpindi: ['Saddar', 'Satellite Town', 'Bahria Town', 'DHA', 'Chaklala Scheme', 'Chaklala', 'Westridge', 'Peshawar Road', 'Murree Road', 'Commercial Market', 'Askari', 'Gulraiz', 'Adiala Road', 'Airport Housing Society', 'Lalazar', 'Tench Bhatta', 'Shamsabad', 'Cantt', 'Gulistan Colony', 'PWD', 'Bahria Enclave', 'Rawat'],
  Lahore: ['Arfa Software Technology Park', 'Arfa Tower', 'Gulberg', 'DHA', 'Johar Town', 'Model Town', 'Garden Town', 'Faisal Town', 'Township', 'Bahria Town', 'Cantt', 'Wapda Town', 'Valencia', 'Allama Iqbal Town', 'Iqbal Town', 'Shadman', 'Mall Road', 'Thokar Niaz Baig', 'Gulshan-e-Ravi', 'Cavalry Ground', 'Raiwind Road', 'Ferozepur Road', 'Canal Road', 'Askari', 'Sabzazar', 'Muslim Town', 'Barkat Market', 'MM Alam Road', 'Main Boulevard'],
  Karachi: ['Clifton', 'DHA', 'Defence', 'PECHS', 'Shahrah-e-Faisal', 'Gulshan-e-Iqbal', 'Gulistan-e-Jauhar', 'North Nazimabad', 'Nazimabad', 'Saddar', 'I.I. Chundrigar Road', 'Korangi', 'SITE', 'Tariq Road', 'Bahadurabad', 'Nursery', 'Karsaz', 'Federal B Area', 'FB Area', 'Gulberg', 'Bahria Town', 'Malir', 'Shahrah-e-Quaideen', 'Civil Lines'],
  Faisalabad: ['D Ground', 'Peoples Colony', 'Madina Town', 'Susan Road', 'Kohinoor City', 'Jaranwala Road', 'Canal Road', 'Satiana Road', 'Civil Lines', 'Gulberg', 'Samanabad', 'Jinnah Colony', 'Millat Road', 'Sargodha Road', 'Faisalabad Industrial Estate'],
};
export const KNOWN_CITIES = ['Islamabad', 'Rawalpindi', 'Lahore', 'Karachi', 'Faisalabad', 'Peshawar', 'Multan', 'Quetta', 'Sialkot', 'Gujranwala', 'Hyderabad', 'Abbottabad', 'Bahawalpur', 'Sargodha', 'Mardan', 'Wah Cantt', 'Taxila', 'Gujrat', 'Sahiwal', 'Sukkur'];

// Spellings that name the same area. "Gulberg Greens" is the Gulberg the first company list came from.
const AREA_ALIAS = {
  'Islamabad|Gulberg Greens': 'Gulberg', 'Islamabad|Gulberg Residencia': 'Gulberg', 'Islamabad|National Science and Technology Park': 'NSTP',
  'Lahore|Arfa Tower': 'Arfa Software Technology Park', Defence: 'DHA', 'FB Area': 'Federal B Area', 'Chaklala': 'Chaklala Scheme',
};
const SECTORS = { B: [17, 18], C: [13, 16], D: [12, 18], E: [7, 18], F: [5, 17], G: [5, 16], H: [8, 16], I: [8, 18] };

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[\s-]+/g, '[\\s-]*');

/** Guess the city named in an address ("…, Lahore, Pakistan" -> "Lahore"). */
export function guessCity(address = '') {
  const a = String(address || '');
  for (const c of KNOWN_CITIES) if (new RegExp(`\\b${esc(c)}\\b`, 'i').test(a)) return c;
  return null;
}

/** Guess the area inside a city from a street address. Islamabad sectors come out as "F-7", "I-8"… */
export function guessArea(address = '', city = null) {
  const a = String(address || '');
  if (!a) return null;
  const c = city ? KNOWN_CITIES.find((x) => x.toLowerCase() === String(city).toLowerCase()) || city : guessCity(a);
  for (const n of AREAS[c] || []) if (new RegExp(`\\b${esc(n)}\\b`, 'i').test(a)) return AREA_ALIAS[`${c}|${n}`] || AREA_ALIAS[n] || n;
  if (c === 'Islamabad') {
    // Islamabad sectors: "F-7 Markaz", "I-8/4", "G 11", "E-11/2". Only real sector numbers count,
    // so a building block like "B-2" is not read as a sector.
    for (const m of a.matchAll(/\b([B-I])[\s-]?(\d{1,2})(?:\s*\/\s*\d)?\b/gi)) {
      const [lo, hi] = SECTORS[m[1].toUpperCase()] || [];
      const n = Number(m[2]);
      if (lo && n >= lo && n <= hi) return `${m[1].toUpperCase()}-${n}`;
    }
  }
  return null;
}

/**
 * SQL conditions for a country/city/area filter on companies (alias `c`).
 * `p` pushes a parameter and returns its placeholder.
 */
export function locationConditions(query = {}, p, alias = 'c') {
  const where = [];
  const eqi = (col, v) => where.push(`lower(${alias}.${col}) = lower(${p(String(v))})`);
  if (query.country === NO_AREA) where.push(`${alias}.country IS NULL`);
  else if (query.country) eqi('country', query.country);
  if (query.city === NO_AREA) where.push(`${alias}.city IS NULL`);
  else if (query.city) eqi('city', query.city);
  if (query.area === NO_AREA) where.push(`${alias}.area IS NULL`);
  else if (query.area) eqi('area', query.area);
  return where;
}

/**
 * Country > city > area tree with company and role counts at every level.
 * Blank parts come back as null so the UI can show "Other areas".
 */
export async function locationTree() {
  const rows = await q(`
    SELECT c.country, c.city, c.area,
      COUNT(DISTINCT c.id)::int AS companies,
      COUNT(DISTINCT c.id) FILTER (WHERE c.careers_url IS NOT NULL)::int AS "withCareers",
      COUNT(DISTINCT c.id) FILTER (WHERE c.careers_url IS NOT NULL AND c.last_scraped_at IS NULL)::int AS unsynced,
      COUNT(j.id)::int AS jobs,
      COUNT(j.id) FILTER (WHERE j.is_new)::int AS "newJobs"
    FROM companies c LEFT JOIN jobs j ON j.company_id = c.id AND j.is_active
    GROUP BY c.country, c.city, c.area`);
  const keys = ['companies', 'withCareers', 'unsynced', 'jobs', 'newJobs'];
  const blank = () => Object.fromEntries(keys.map((k) => [k, 0]));
  const add = (node, r) => { for (const k of keys) node[k] += r[k]; };
  const total = blank();
  const countries = new Map();
  for (const r of rows) {
    add(total, r);
    const ck = r.country || null;
    if (!countries.has(ck)) countries.set(ck, { country: ck, ...blank(), cities: new Map() });
    const co = countries.get(ck);
    add(co, r);
    const tk = r.city || null;
    if (!co.cities.has(tk)) co.cities.set(tk, { city: tk, ...blank(), areas: [] });
    const ci = co.cities.get(tk);
    add(ci, r);
    ci.areas.push({ area: r.area || null, ...Object.fromEntries(keys.map((k) => [k, r[k]])) });
  }
  // Biggest first, blanks last.
  const order = (name) => (a, b) => (a[name] == null) - (b[name] == null) || b.companies - a.companies || String(a[name]).localeCompare(String(b[name]));
  return {
    ...total,
    countries: [...countries.values()].sort(order('country')).map((co) => ({
      ...co,
      cities: [...co.cities.values()].sort(order('city')).map((ci) => ({ ...ci, areas: ci.areas.sort(order('area')) })),
    })),
  };
}
