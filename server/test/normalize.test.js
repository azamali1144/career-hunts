import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTitle, normalizeUrl, detectWorkMode, normalizeCompanyName, fixMojibake } from '../src/services/normalize.js';

test('normalizeTitle folds abbreviations and noise', () => {
  assert.equal(normalizeTitle('Sr. Software Engineer (Remote)'), 'senior software engineer');
  assert.equal(normalizeTitle('Senior  Software-Engineer'), 'senior software engineer');
});

test('normalizeUrl strips tracking params and rejects non-http', () => {
  assert.equal(normalizeUrl('https://a.com/jobs?utm_source=x&id=2#top'), 'https://a.com/jobs?id=2');
  assert.equal(normalizeUrl('None found on site'), null);
});

test('detectWorkMode', () => {
  assert.equal(detectWorkMode('Islamabad, Hybrid'), 'Hybrid');
  assert.equal(detectWorkMode('Remote'), 'Remote');
  assert.equal(detectWorkMode('Islamabad, On-site'), 'On-site');
});

test('normalizeCompanyName drops legal suffixes', () => {
  assert.equal(normalizeCompanyName('Emumba Private Limited'), 'emumba');
  assert.equal(normalizeCompanyName('AWK Technologies (Pvt) Ltd.'), 'awk technologies');
});

test('fixMojibake', () => {
  assert.equal(fixMojibake('Sybrid Ã¢â‚¬â€œ AI'), 'Sybrid – AI');
});

test('normalizeCompanyName keeps Arabic names so they dedupe on re-import', () => {
  assert.equal(normalizeCompanyName('شركة تقنيات - TAQNIYAT'), 'شركة تقنيات taqniyat');
  assert.equal(normalizeCompanyName('مؤسسة جسر لتقنية المعلومات'), normalizeCompanyName('مؤسسة جسر لتقنيـة المعلومات'));
  assert.equal(normalizeCompanyName('إدراك'), normalizeCompanyName('ادراك'));
  assert.ok(normalizeCompanyName('برمجيات اليمامة').length > 0);
});
