import { config } from '../config.js';
import { getSetting, setSetting } from './settingsStore.js';

/**
 * Personal details used on cover letters. Stored in the database (Settings drawer),
 * with APPLICANT_* values from .env as defaults. Never kept in the repository.
 */
const FIELDS = { address: 'profile_address', position: 'profile_position', company: 'profile_company', phone: 'profile_phone', email: 'profile_email' };

export async function getProfile() {
  const out = {};
  for (const [k, key] of Object.entries(FIELDS)) out[k] = (await getSetting(key, config.applicant[k] || '')) || '';
  return out;
}

export async function saveProfile(patch = {}) {
  for (const [k, key] of Object.entries(FIELDS)) {
    if (patch[k] != null) await setSetting(key, String(patch[k]).trim().slice(0, 200));
  }
  return getProfile();
}
