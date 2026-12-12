/** Small text helpers shared by the Apply studio generators. */

/** Split on sentence ends only (keeps "Node.js", "e.g." and "10.5" intact). */
export const sentences = (text = '') => String(text).split(/(?<=[.!?])\s+(?=[A-Z("'])/).map((s) => s.trim()).filter(Boolean);

export const wordCount = (text = '') => (String(text).trim().match(/\S+/g) || []).length;

export function titleCase(s = '') {
  return String(s).toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase());
}

export function joinList(items) {
  const a = items.filter(Boolean);
  if (a.length <= 1) return a.join('');
  return `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
}

/** "Built X for Y." -> "built X for Y" (to continue a sentence like "At Acme I ..."). */
export function lowerFirst(s = '') {
  const t = String(s).trim().replace(/\.$/, '');
  if (/^[A-Z]{2}/.test(t)) return t; // keep acronyms
  return t.charAt(0).toLowerCase() + t.slice(1);
}

export function safeFilePart(s = '') {
  return String(s).normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '_').replace(/_+/g, '_').slice(0, 60);
}

/** Years of experience claimed in the resume ("10+ years"), or null. */
export function yearsOfExperience(text = '') {
  const m = String(text).match(/(\d{1,2}\+?)\s*(?:\+\s*)?years?/i);
  return m ? m[1] : null;
}

// Words the outreach email must not use (spec: no corporate or robotic phrasing).
export const BANNED_WORDS = [
  'delve', 'testament', 'thrilled', 'esteemed', 'synergy', 'synergies', 'leverage', 'leveraging', 'leveraged',
  'passionate', 'excited to', 'cutting-edge', 'dynamic', 'spearhead', 'utilize', 'utilizing', 'robust',
  'seamless', 'seamlessly', 'game-changer', 'rockstar', 'ninja', 'tapestry', 'embark', 'elevate', 'unlock',
  'I hope this email finds you well', 'look no further',
];

export function findBannedWords(text = '') {
  const t = String(text).toLowerCase();
  return BANNED_WORDS.filter((w) => new RegExp(`(?<![a-z])${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`).test(t));
}

/** "Emumba Private Limited" -> "Emumba", "AlphaBOLD Pakistan Pvt Ltd - Islamabad" -> "AlphaBOLD Pakistan". */
export function shortCompany(name = '') {
  let n = String(name).split(/\s[|–—-]\s(?![^(]*\))/)[0];
  n = n.replace(/\((?:pvt|private|smc)[^)]*\)/gi, ' ')
    .replace(/\b(?:private|pvt\.?|limited|ltd\.?|llc|inc\.?|smc|\(?smc-?\s?pvt\)?)(?=\s|$|\.)/gi, ' ')
    .replace(/[,.\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return n || String(name).trim();
}

const ROLE_WORD = /\b(engineer|developer|programmer|architect|scientist|lead|manager|analyst|designer|consultant|specialist|administrator|intern|head|director|officer|expert|devops|sre)\b/i;
const PLACE_TAIL = /\b(remote|hybrid|on-?site|onsite|full[- ]?time|part[- ]?time|contract|islamabad|rawalpindi|lahore|karachi|faisalabad|peshawar|multan|pakistan|riyadh|jeddah|dammam|khobar|al khobar|dhahran|ksa|saudi arabia|dubai|uae|bengaluru|bangalore|hyderabad|pune|india|london|usa|us)\b/gi;

/**
 * A short role title for a subject line or a sentence: "Senior Software Engineer, Test Product Engineering
 * Bengaluru Securiti AI" -> "Senior Software Engineer". Drops brackets, locations, the company name and anything
 * after a separator, keeping the part that names the role.
 */
export function shortRole(title = '', companyName = '') {
  let t = String(title).replace(/\s*[([][^)\]]*[)\]]\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const parts = t.split(/\s+[|–—@-]\s+|\s+at\s+|,\s*|\s*\/\s*(?=[A-Z][a-z]+\s)/).map((p) => p.trim()).filter(Boolean);
  t = parts.find((p) => ROLE_WORD.test(p)) || parts[0] || t;
  const company = shortCompany(companyName || '').split(/\s*\/\s*/)[0];
  if (company.length > 2) t = t.replace(new RegExp(`\\b${company.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b.*$`, 'i'), '');
  t = t.replace(PLACE_TAIL, ' ').replace(/\s+/g, ' ').replace(/[\s,.:;-]+$/, '').trim();
  if (t.split(' ').length > 7) t = t.split(' ').slice(0, 7).join(' ');
  return t || String(title).trim();
}
