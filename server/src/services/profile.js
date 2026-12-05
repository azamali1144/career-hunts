import { config } from '../config.js';
import { getSetting, setSetting } from '../scraper/scheduler.js';

/**
 * Personal details used on cover letters. Stored in the local database (Settings drawer),
 * with APPLICANT_* values from .env as defaults. Never kept in the repository.
 */
const FIELDS = { address: 'profile_address', position: 'profile_position', company: 'profile_company', phone: 'profile_phone', email: 'profile_email' };

export function getProfile() {
  const out = {};
  for (const [k, key] of Object.entries(FIELDS)) out[k] = getSetting(key, config.applicant[k] || '') || '';
  return out;
}

export function saveProfile(patch = {}) {
  for (const [k, key] of Object.entries(FIELDS)) {
    if (patch[k] != null) setSetting(key, String(patch[k]).trim().slice(0, 200));
  }
  return getProfile();
}
