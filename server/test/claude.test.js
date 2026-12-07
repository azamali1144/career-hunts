import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setClientForTests, costOf, modelFor, runBatch, withFallback } from '../src/services/ai.js';
import { ensureKeywords, jobKeywords, cleanKeywords } from '../src/services/jdKeywords.js';
import { matchFor } from '../src/services/match.js';
import { atsScore } from '../src/studio/tailor.js';
import { extractPostingsClaude, extractDescriptionClaude } from '../src/services/pageExtract.js';

// recordUsage needs a database; in these unit tests it fails quietly.
process.env.DATABASE_URL ||= 'postgres://nobody@127.0.0.1:1/none';

const reply = (obj, model = 'claude-haiku-5-5') => ({
  model, stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }],
  usage: { input_tokens: 1000, output_tokens: 200 },
});

function fake(answer) {
  const calls = [];
  return {
    calls,
    beta: { messages: { create: async (params) => { calls.push(params); return reply(answer(params), params.model); } } },
  };
}

afterEach(() => setClientForTests(null));

const desc = 'We are hiring an engineer to build agentic AI systems with LangGraph and RAG pipelines in Python. You will train models with PyTorch, run evals, and deploy on Kubernetes. Experience with vector databases such as Qdrant is a plus. Strong ownership and communication.';
const texts = { AI: 'AI engineer. Python, LangGraph, RAG, Qdrant, AWS.', SDE: 'Senior engineer. Node.js, React, MongoDB, Kubernetes, Docker.' };

test('each task goes to its model; Haiku calls skip the server-side fallback', async () => {
  assert.equal(modelFor('keywords'), 'claude-haiku-5-5');
  assert.equal(modelFor('fit'), 'claude-sonnet-5-5');
  assert.equal(modelFor('email'), 'claude-sonnet-5-5');
  assert.equal(modelFor('tailor'), 'claude-opus-5-5');
  assert.equal(modelFor('cover-letter'), 'claude-opus-5-5');
  const f = fake(() => ({ keywords: [{ term: 'LangGraph', required: true }] }));
  setClientForTests(f);
  await ensureKeywords({ title: 'AI Engineer', jobDescriptionRaw: desc }, { save: false });
  assert.equal(f.calls[0].model, 'claude-haiku-5-5');
  assert.equal(f.calls[0].fallbacks, undefined);
  assert.equal(f.calls[0].output_config.format.type, 'json_schema');
});

test('Claude keywords are kept only when the posting really says them', async () => {
  setClientForTests(fake(() => ({ keywords: [
    { term: 'LangGraph', required: true }, { term: 'PyTorch', required: true }, { term: 'evals', required: true },
    { term: 'Qdrant', required: false }, { term: 'TensorFlow', required: true }, { term: 'langgraph', required: true },
  ] })));
  const kw = await ensureKeywords({ title: 'AI Engineer', jobDescriptionRaw: desc }, { save: false });
  assert.deepEqual(kw.aiKeywords.map((k) => k.term), ['LangGraph', 'PyTorch', 'evals', 'Qdrant']);
  assert.equal(kw.aiKeywords.find((k) => k.term === 'Qdrant').required, false);
  assert.ok(kw.aiKeywordsHash);
  assert.deepEqual(cleanKeywords([{ term: 'communication skills' }], { jobDescriptionRaw: desc }), []);
});

test('match % and the ATS score use Claude keywords, plus dictionary skills it missed', () => {
  const job = { title: 'AI Engineer', jobDescriptionRaw: desc, aiKeywords: [{ term: 'LangGraph', required: true }, { term: 'PyTorch', required: true }, { term: 'evals', required: true }] };
  const { source, keywords } = jobKeywords(job);
  assert.equal(source, 'claude');
  assert.ok(keywords.some((k) => k.term === 'evals'));
  assert.ok(keywords.some((k) => k.term === 'Kubernetes'), 'dictionary skill added');
  const m = matchFor(job, texts);
  assert.equal(m.resume, 'AI');
  assert.equal(m.keywordSource, 'claude');
  assert.ok(m.missing.includes('evals') && m.missing.includes('PyTorch'));
  assert.ok(m.matched.includes('LangGraph'));
  const ats = atsScore(texts.AI, job);
  assert.equal(ats.source, 'claude');
  assert.ok(ats.missing.includes('evals'));
});

test('a failing Claude call falls back to the local engine', async () => {
  setClientForTests({ beta: { messages: { create: async () => { throw new Error('overloaded'); } } } });
  const r = await withFallback(async () => { const { claudeJson } = await import('../src/services/ai.js'); return claudeJson({ task: 'email', system: [], user: 'x', schema: {} }); }, () => ({ text: 'local' }), 'email');
  assert.equal(r.engine, 'local');
  assert.equal(r.text, 'local');
  assert.match(r.engineError, /overloaded/);
});

test('careers page reading keeps only links and titles that are on the page', async () => {
  const html = '<html><body><h1>Careers</h1><ul><li><a href="/jobs/1">Senior Node.js Engineer</a> Islamabad</li><li><a href="/jobs/2">AI Engineer</a></li></ul><p>Join our team of builders working on interesting problems every day.</p></body></html>';
  setClientForTests(fake(() => ({ postings: [
    { title: 'Senior Node.js Engineer', url: 'https://acme.test/jobs/1', location: 'Islamabad' },
    { title: 'AI Engineer', url: 'https://evil.test/x', location: '' },
    { title: 'Data Scientist', url: 'https://acme.test/careers', location: '' },
  ] })));
  const out = await extractPostingsClaude(html, 'https://acme.test/careers');
  assert.deepEqual(out, [{ title: 'Senior Node.js Engineer', url: 'https://acme.test/jobs/1', location: 'Islamabad' }]);
});

test('a job description from Claude must be copied from the page, not reworded', async () => {
  const body = 'Build backend services in Node.js and NestJS for our payments platform. Design REST APIs used by millions of customers every day. Work with PostgreSQL, Redis and Kafka in production. Mentor two junior engineers and review their code carefully.';
  const html = `<html><body><nav>Home About</nav><h1>Senior Backend Engineer</h1><p>${body}</p><footer>Apply now</footer></body></html>`;
  setClientForTests(fake(() => ({ found: true, description: body.split('. ').join('.\n') })));
  assert.match(await extractDescriptionClaude(html, 'https://acme.test/job', 'Senior Backend Engineer'), /PostgreSQL, Redis and Kafka/);
  setClientForTests(fake(() => ({ found: true, description: 'An exciting chance to shape the future of payments with cutting edge tech. You will lead everything and grow fast in a great culture with amazing people around you every single day.' })));
  assert.equal(await extractDescriptionClaude(html, 'https://acme.test/job', 'Senior Backend Engineer'), null);
});

test('batch results are parsed per request; cost is half the live price', async () => {
  const results = [
    { custom_id: 'kw-1', result: { type: 'succeeded', message: reply({ keywords: [] }) } },
    { custom_id: 'kw-2', result: { type: 'errored', error: { error: { message: 'bad request' } } } },
  ];
  setClientForTests({
    messages: { batches: {
      create: async ({ requests }) => { assert.equal(requests[0].params.model, 'claude-haiku-5-5'); assert.equal(requests[0].params.fallbacks, undefined); return { id: 'b1', processing_status: 'in_progress' }; },
      retrieve: async () => ({ id: 'b1', processing_status: 'ended', request_counts: { succeeded: 1, errored: 1 } }),
      results: async () => (async function* gen() { yield* results; }()),
    } },
  });
  const out = await runBatch([
    { id: 'kw-1', task: 'keywords', system: [], user: 'a', schema: {} },
    { id: 'kw-2', task: 'keywords', system: [], user: 'b', schema: {} },
  ], { pollMs: 1 });
  assert.deepEqual(out.get('kw-1'), { ok: true, value: { keywords: [] } });
  assert.equal(out.get('kw-2').ok, false);
  const live = costOf('claude-sonnet-5-5', { input_tokens: 1e6, output_tokens: 1e6 });
  assert.equal(live, 12);
  assert.equal(costOf('claude-sonnet-5-5', { input_tokens: 1e6, output_tokens: 1e6 }, { batch: true }), 6);
});
