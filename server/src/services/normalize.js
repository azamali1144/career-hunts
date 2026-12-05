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
    .replace(/[^a-z0-9 ]+/g, ' ')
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
