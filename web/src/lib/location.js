import { useEffect, useState } from 'react';

/** Value the API reads as "no area / city set". */
export const NONE = '__none';
const KEY = 'ch-location';

/** Selected location: {} = everywhere, or any prefix of {country, city, area}. */
export function useLocationSel() {
  const [sel, setSel] = useState(() => {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
  });
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(sel)); }, [sel]);
  return [sel, setSel];
}

export const placeName = (v, fallback) => (v === NONE || v == null ? fallback : v);

/** "Gulberg, Islamabad" / "Islamabad" / "Pakistan" / "All locations". */
export function locLabel(sel = {}) {
  if (sel.area) return `${placeName(sel.area, 'Other areas')}${sel.city ? `, ${placeName(sel.city, 'Unknown city')}` : ''}`;
  if (sel.city) return placeName(sel.city, 'Unknown city');
  if (sel.country) return placeName(sel.country, 'No country');
  return 'All locations';
}

/** Only the parts that are set, ready to merge into API params. */
export function locParams(sel = {}) {
  const out = {};
  for (const k of ['country', 'city', 'area']) if (sel[k]) out[k] = sel[k];
  return out;
}

/** Text for one row (job or company): "Gulberg · Islamabad". */
export function rowPlace(r) {
  return [r.area, r.city].filter(Boolean).join(' · ') || r.country || 'No location';
}

/** Grouping key for a list under the current selection: by city at country level, by area below. */
export function groupKey(sel, r) {
  if (sel.area) return null;
  if (sel.city) return r.area || 'Other areas';
  if (sel.country) return r.city ? `${r.city}${r.area ? ` › ${r.area}` : ''}` : 'Unknown city';
  return [r.country, r.city, r.area].filter(Boolean).join(' › ') || 'No location';
}

/** Find the node of the tree that matches the selection (for counts). */
export function findNode(tree, sel = {}) {
  if (!tree) return null;
  if (!sel.country) return tree;
  const eq = (a, b) => (b === NONE ? a == null : String(a || '').toLowerCase() === String(b).toLowerCase());
  const co = tree.countries.find((c) => eq(c.country, sel.country));
  if (!co || !sel.city) return co || null;
  const ci = co.cities.find((c) => eq(c.city, sel.city));
  if (!ci || !sel.area) return ci || null;
  return ci.areas.find((a) => eq(a.area, sel.area)) || null;
}
