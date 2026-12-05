// Mirrors server/src/studio/email.js so the composer can warn while typing.
const BANNED = ['delve', 'testament', 'thrilled', 'esteemed', 'synergy', 'synergies', 'leverage', 'leveraging', 'leveraged', 'passionate', 'excited to', 'cutting-edge', 'dynamic', 'spearhead', 'utilize', 'utilizing', 'robust', 'seamless', 'seamlessly', 'game-changer', 'rockstar', 'ninja', 'tapestry', 'embark', 'elevate', 'unlock', 'i hope this email finds you well', 'look no further'];
export const EMAIL_MAX_WORDS = 110;

export function lintEmail(body = '') {
  const core = body.replace(/^(hi|hello|dear)[^\n]*\n/i, '').replace(/\n(thanks|thank you|regards|best)[\s\S]*$/i, '');
  const words = (core.trim().match(/\S+/g) || []).length;
  const lower = body.toLowerCase();
  const banned = BANNED.filter((w) => new RegExp(`(?<![a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z])`).test(lower));
  const paras = body.split(/\n\s*\n/).filter((p) => p.trim() && !/^(hi|hello|dear)\b/i.test(p.trim()) && !/^(thanks|thank you|regards|best)\b/i.test(p.trim())).length;
  return { words, banned, paras, ok: words <= EMAIL_MAX_WORDS && !banned.length && paras <= 3 };
}
