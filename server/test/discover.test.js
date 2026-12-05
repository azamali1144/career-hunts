import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findCareersPage } from '../src/scraper/discover.js';

const site = (pages) => async (url) => {
  const body = pages[url];
  return body == null ? { ok: false, status: 404, url, text: '' } : { ok: true, status: 200, url, text: body };
};

test('finds a careers link on the home page, preferring the shortest one', async () => {
  const r = await findCareersPage('https://acme.example/', {
    fetcher: site({ 'https://acme.example/': '<a href="/blog/career-tips">Career tips</a><a href="/careers">Careers</a><a href="https://linkedin.com/company/acme/jobs">Jobs</a>' }),
  });
  assert.equal(r.url, 'https://acme.example/careers');
});

test('a hosted job board link counts', async () => {
  const r = await findCareersPage('https://acme.example/', {
    fetcher: site({ 'https://acme.example/': '<a href="https://apply.workable.com/acme/">Open roles</a>' }),
  });
  assert.equal(r.url, 'https://apply.workable.com/acme/');
});

test('falls back to /careers when it reads like a careers page', async () => {
  const r = await findCareersPage('https://acme.example/', {
    fetcher: site({ 'https://acme.example/': '<a href="/about">About</a>', 'https://acme.example/careers': '<h1>Current openings</h1>' }),
  });
  assert.equal(r.url, 'https://acme.example/careers');
});

test('no careers page, or an unreachable site', async () => {
  assert.equal((await findCareersPage('https://acme.example/', { fetcher: site({ 'https://acme.example/': '<p>Hello</p>' }) })).url, null);
  const down = await findCareersPage('https://down.example/', { fetcher: async (url) => ({ ok: false, status: 0, url, text: '', error: 'timeout' }) });
  assert.equal(down.url, null);
  assert.equal(down.error, 'timeout');
});
