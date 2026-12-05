import { test } from 'node:test';
import assert from 'node:assert/strict';
import { titleKey, canonicalUrl } from '../src/services/normalize.js';
import { sameRole } from '../src/services/dedupe.js';

test('title keys ignore order, punctuation, seniority spelling and location', () => {
  const k = titleKey('Sr. Node.js Developer (Remote)');
  assert.equal(titleKey('Senior NodeJS Developer'), k);
  assert.equal(titleKey('Node.js Developer - Senior'), k);
  assert.equal(titleKey('Senior PHP Developer – Islamabad'), titleKey('Senior PHP Developer'));
});

test('canonical URLs drop scheme, www, trailing slash and tracking params', () => {
  assert.equal(canonicalUrl('https://www.Example.com/careers/123/?utm_source=x&sort=asc'), 'example.com/careers/123');
  assert.equal(canonicalUrl('http://example.com/careers/123'), 'example.com/careers/123');
  assert.equal(canonicalUrl('https://x.com/jobs?gh_jid=55&utm_medium=y'), 'x.com/jobs?gh_jid=55');
});

test('near-identical titles are the same role; different seniority or stack is not', () => {
  const same = (a, b) => sameRole(titleKey(a), titleKey(b));
  assert.ok(same('Senior Sofware Engineer', 'Senior Software Engineer'));
  assert.ok(same('Full Stack Developer (MERN)', 'MERN Full Stack Developer'));
  assert.ok(same('Solutions Architect', 'Solution Architect'));
  assert.ok(!same('Senior Software Engineer', 'Software Engineer'));
  assert.ok(!same('Senior Backend Engineer', 'Senior Frontend Engineer'));
  assert.ok(!same('AI Engineer', 'Senior AI Engineer'));
});
