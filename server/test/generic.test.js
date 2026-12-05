import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractGeneric, extractJsonLd } from '../src/scraper/adapters/generic.js';

test('extractGeneric finds job links and headings, skips nav noise', () => {
  const html = `<nav><a href="/careers">Careers</a></nav>
  <div class="job"><h3>Senior Backend Engineer</h3><span>Islamabad, Hybrid</span><a href="/jobs/senior-backend">Apply now</a></div>
  <a href="/jobs/ai-engineer">AI Engineer</a>
  <h3>Our Values</h3>`;
  const r = extractGeneric(html, 'https://x.com/careers');
  assert.deepEqual(r.map((p) => p.title).sort(), ['AI Engineer', 'Senior Backend Engineer']);
  assert.equal(r.find((p) => p.title === 'AI Engineer').url, 'https://x.com/jobs/ai-engineer');
});

test('extractJsonLd reads JobPosting', () => {
  const html = `<script type="application/ld+json">{"@context":"https://schema.org","@type":"JobPosting","title":"Staff Data Engineer","url":"https://x.com/j/1","jobLocation":{"address":{"addressLocality":"Islamabad"}},"description":"<p>Spark, Kafka</p>"}</script>`;
  const [p] = extractJsonLd(html, 'https://x.com');
  assert.equal(p.title, 'Staff Data Engineer');
  assert.match(p.description, /Spark/);
});
