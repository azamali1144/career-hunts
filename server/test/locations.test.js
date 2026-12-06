import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanPlace, guessArea, guessCity, locationConditions, NO_AREA } from '../src/services/locations.js';

test('cleanPlace tidies case and spaces but keeps mixed case', () => {
  assert.equal(cleanPlace('  BLUE   AREA '), 'Blue Area');
  assert.equal(cleanPlace('i-8'), 'I-8');
  assert.equal(cleanPlace('DHA Phase 2'), 'DHA Phase 2');
  assert.equal(cleanPlace('DHA PHASE 2'), 'DHA Phase 2');
  assert.equal(cleanPlace('gulshan-e-iqbal'), 'Gulshan-e-Iqbal');
  assert.equal(cleanPlace('NSTP / NUST (H-12)'), 'NSTP / NUST (H-12)');
  assert.equal(cleanPlace(''), null);
});

test('guessCity and guessArea read a street address', () => {
  assert.equal(guessCity('Office 3, Gulberg Greens, Islamabad, Pakistan'), 'Islamabad');
  assert.equal(guessArea('Office 3, Gulberg Greens, Islamabad'), 'Gulberg');
  assert.equal(guessArea('Plot 12, I-8/4 Markaz, Islamabad'), 'I-8');
  assert.equal(guessArea('Jinnah Avenue, Blue Area', 'Islamabad'), 'Blue Area');
  assert.equal(guessArea('Block B-2, Street 5, Islamabad'), null);
  assert.equal(guessArea('45 Main Blvd, Gulberg III, Lahore'), 'Gulberg');
  assert.equal(guessArea('Shahrah-e-Faisal, Karachi'), 'Shahrah-e-Faisal');
});

test('locationConditions builds case-insensitive filters', () => {
  const params = [];
  const p = (v) => { params.push(v); return `$${params.length}`; };
  const w = locationConditions({ country: 'Pakistan', city: 'islamabad', area: NO_AREA }, p);
  assert.deepEqual(w, ['lower(c.country) = lower($1)', 'lower(c.city) = lower($2)', 'c.area IS NULL']);
  assert.deepEqual(params, ['Pakistan', 'islamabad']);
});
