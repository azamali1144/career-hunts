import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractEmails, extractEmailsFromText, cleanEmail, classifyEmail, belongsToCompany, baseDomain, pickPages, bestEmails, decodeCfEmail,
} from '../src/services/emailHarvest.js';

const cf = (email, key = 0x42) => key.toString(16).padStart(2, '0') + [...email].map((ch) => (ch.charCodeAt(0) ^ key).toString(16).padStart(2, '0')).join('');

test('finds mailto, text, Cloudflare and [at] spellings, drops junk', () => {
  const html = `<html><body>
    <a href="mailto:HR@Acme.com.pk?subject=CV">Email HR</a>
    <p>Write to info@acme.com.pk or sales (at) acme [dot] com [dot] pk</p>
    <span class="__cf_email__" data-cfemail="${cf('careers@acme.com.pk')}">[email&#160;protected]</span>
    <img src="logo@2x.png"> <p>you@example.com, 3f2a9b8c7d6e5f4a3b2c1d0e@sentry.io, name@domain.com</p>
  </body></html>`;
  const got = extractEmails(html).map((r) => r.email).sort();
  assert.deepEqual(got, ['careers@acme.com.pk', 'hr@acme.com.pk', 'info@acme.com.pk', 'sales@acme.com.pk']);
  assert.equal(decodeCfEmail(cf('a@b.co')), 'a@b.co');
});

test('cleanEmail rejects file names and placeholders', () => {
  assert.equal(cleanEmail('banner@2x.jpg'), null);
  assert.equal(cleanEmail('john.doe@example.com'), null);
  assert.equal(cleanEmail('mailto:Jobs@Acme.io'), 'jobs@acme.io');
});

test('classify hr vs general', () => {
  assert.equal(classifyEmail('hr@acme.com'), 'hr');
  assert.equal(classifyEmail('careers@acme.com'), 'hr');
  assert.equal(classifyEmail('talent.acquisition@acme.com'), 'hr');
  assert.equal(classifyEmail('info@acme.com'), 'general');
  assert.equal(classifyEmail('ali.khan@acme.com', { hiringPage: true }), 'hr');
  assert.equal(classifyEmail('info@acme.com', { hiringPage: true }), 'general');
});

test('ownership: own domain, sibling TLD, free mail, foreign only via mailto', () => {
  assert.equal(baseDomain('careers.acme.com.pk'), 'acme.com.pk');
  assert.equal(belongsToCompany('hr@acme.com', 'www.acme.com.pk', 'text'), true);
  assert.equal(belongsToCompany('acmejobs@gmail.com', 'acme.com', 'text'), true);
  assert.equal(belongsToCompany('hello@webagency.com', 'acme.com', 'text'), false);
  assert.equal(belongsToCompany('hello@webagency.com', 'acme.com', 'mailto'), true);
  assert.equal(belongsToCompany('jobs@linkedin.com', 'acme.com', 'mailto'), false);
});

test('pickPages ranks contact and careers links on the same site', () => {
  const html = '<a href="/about">About</a><a href="/contact-us">Contact</a><a href="https://other.com/contact">x</a><a href="/join">Careers</a><a href="/blog">Blog</a>';
  assert.deepEqual(pickPages(html, 'https://acme.com/'), ['https://acme.com/contact-us', 'https://acme.com/join', 'https://acme.com/about']);
});

test('job text and best pick', () => {
  assert.deepEqual(extractEmailsFromText('Send your CV to jobs@acme.pk or hr[at]acme[dot]pk.'), ['jobs@acme.pk', 'hr@acme.pk']);
  const best = bestEmails([{ email: 'x@gmail.com', kind: 'general' }, { email: 'info@acme.pk', kind: 'general' }, { email: 'hr@acme.pk', kind: 'hr' }], 'acme.pk');
  assert.deepEqual(best, { hr: 'hr@acme.pk', general: 'info@acme.pk' });
});

test('adjacent tags never glue into one address', () => {
  const got = extractEmails('<a href="/c">Contact</a><a>Careers</a><footer>info&#64;acme.pk</footer>').map((r) => r.email);
  assert.deepEqual(got, ['info@acme.pk']);
});
