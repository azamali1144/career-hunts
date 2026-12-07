import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config.js';

let client = null;

/** True when Claude is configured (ANTHROPIC_API_KEY set). Everything has a local fallback. */
export const aiEnabled = () => Boolean(config.ai.apiKey) || Boolean(client?.isTestDouble);

function getClient() {
  if (!client) client = new Anthropic({ apiKey: config.ai.apiKey });
  return client;
}

/** Tests swap in a fake client ({ beta.messages.create, messages.batches.* }). Pass null to reset. */
export function setClientForTests(fake) {
  client = fake ? Object.assign(fake, { isTestDouble: true }) : null;
}

/**
 * Which model does what. `write` = resume tailoring and cover letters (quality matters most),
 * `mid` = fit judging and outreach emails, `fast` = high-volume reading (keywords, page extraction).
 */
export const TASKS = {
  keywords: { tier: 'fast', effort: 'low' },
  'extract-postings': { tier: 'fast', effort: 'low' },
  'extract-description': { tier: 'fast', effort: 'low' },
  fit: { tier: 'mid', effort: 'low' },
  email: { tier: 'mid', effort: 'low' },
  tailor: { tier: 'write', effort: 'medium' },
  'cover-letter': { tier: 'write', effort: 'medium' },
};

export const modelFor = (task) => config.ai.models[TASKS[task]?.tier || 'write'];

/** USD per million tokens: input, output, cache read, cache write (5-minute). Batch is half. */
const PRICES = {
  'claude-opus-5-5': [4, 20, 0.2, 5],
  'claude-sonnet-5-5': [2, 10, 0.1, 2.5],
  'claude-haiku-5-5': [0.1, 0.5, 0.01, 0.125],
};
export const MODEL_LABEL = { 'claude-opus-5-5': 'Opus 5.5', 'claude-sonnet-5-5': 'Sonnet 5.5', 'claude-haiku-5-5': 'Haiku 5.5' };

export function costOf(model, usage = {}, { batch = false } = {}) {
  const p = PRICES[model];
  if (!p) return null;
  const usd = ((usage.input_tokens || 0) * p[0] + (usage.output_tokens || 0) * p[1]
    + (usage.cache_read_input_tokens || 0) * p[2] + (usage.cache_creation_input_tokens || 0) * p[3]) / 1e6;
  return batch ? usd / 2 : usd;
}

/** Save one call in ai_usage. Never throws: a logging problem must not break the feature. */
export async function recordUsage({ task, model, usage = {}, jobId = null, batch = false, ok = true, error = null }) {
  try {
    const { db } = await import('../db/client.js');
    const { aiUsage } = await import('../db/schema.js');
    await db.insert(aiUsage).values({
      task,
      model,
      jobId: jobId || null,
      inputTokens: usage.input_tokens || 0,
      outputTokens: usage.output_tokens || 0,
      cacheReadTokens: usage.cache_read_input_tokens || 0,
      cacheWriteTokens: usage.cache_creation_input_tokens || 0,
      costUsd: costOf(model, usage, { batch }),
      batch,
      ok,
      error: error ? String(error).slice(0, 500) : null,
    });
  } catch (e) {
    if (!recordUsage.warned) console.warn(`[ai] could not record usage: ${e.message}`);
    recordUsage.warned = true;
  }
}

/** Request body for one task (shared by live calls and batches). */
export function buildParams({ task, system, user, schema, maxTokens = 8000, effort }) {
  return {
    model: modelFor(task),
    max_tokens: maxTokens,
    output_config: { effort: effort || TASKS[task]?.effort || 'low', format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content: user }],
  };
}

/** Parse a finished message; refusals and cut-off answers become errors (the caller falls back). */
export function parseMessage(response) {
  if (response.stop_reason === 'refusal') {
    throw new Error(`Claude declined the request${response.stop_details?.explanation ? `: ${response.stop_details.explanation}` : ''}`);
  }
  if (response.stop_reason === 'max_tokens') throw new Error('Claude response was cut off (max_tokens).');
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return JSON.parse(text);
}

/**
 * Ask Claude for a JSON object matching `schema` (structured outputs), on the model for `task`.
 * `system` can be an array of text blocks; put stable content (resumes) first so it caches.
 * Opus/Sonnet refusals are re-run server-side on a fallback model (Haiku has no fallback).
 * Every call is logged in ai_usage with its tokens and cost.
 */
export async function claudeJson({ task = 'tailor', jobId = null, ...rest }) {
  const params = buildParams({ task, ...rest });
  const fallback = !/haiku/.test(params.model);
  let response;
  try {
    response = await getClient().beta.messages.create({
      ...params,
      ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
    });
  } catch (err) {
    await recordUsage({ task, model: params.model, jobId, ok: false, error: err.message });
    throw err;
  }
  try {
    const out = parseMessage(response);
    await recordUsage({ task, model: response.model || params.model, usage: response.usage, jobId });
    return out;
  } catch (err) {
    await recordUsage({ task, model: response.model || params.model, usage: response.usage, jobId, ok: false, error: err.message });
    throw err;
  }
}

/** Wraps a Claude call so any API failure falls back to the local engine instead of failing the request. */
export async function withFallback(aiFn, localFn, label = 'ai') {
  if (!aiEnabled()) return { ...(await localFn()), engine: 'local' };
  try {
    return { ...(await aiFn()), engine: 'claude', model: modelFor(label) };
  } catch (err) {
    console.warn(`[${label}] Claude call failed, using local engine: ${err.message}`);
    return { ...(await localFn()), engine: 'local', engineError: err.message };
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Run many requests through the Message Batches API (half price; usually done within an hour).
 * requests: [{ id, task, jobId?, ...buildParams args }]. Returns Map id -> { ok, value | error }.
 */
export async function runBatch(requests, { log = () => {}, pollMs = 30_000, batchId = null } = {}) {
  const c = getClient();
  const byId = new Map(requests.map((r) => [r.id, r]));
  let batch;
  if (batchId) batch = await c.messages.batches.retrieve(batchId);
  else {
    if (!requests.length) return new Map();
    batch = await c.messages.batches.create({
      requests: requests.map((r) => ({ custom_id: r.id, params: buildParams(r) })),
    });
    log(`[batch] ${batch.id} submitted with ${requests.length} request(s). Waiting for results (re-attach later with --batch-id ${batch.id}).`);
  }
  while (batch.processing_status !== 'ended') {
    await sleep(pollMs);
    batch = await c.messages.batches.retrieve(batch.id);
    const n = batch.request_counts || {};
    log(`[batch] ${batch.id}: ${n.succeeded || 0} done, ${n.processing || 0} processing, ${n.errored || 0} errored`);
  }
  const out = new Map();
  for await (const res of await c.messages.batches.results(batch.id)) {
    const req = byId.get(res.custom_id) || {};
    const task = req.task || 'batch';
    if (res.result.type === 'succeeded') {
      const msg = res.result.message;
      try {
        out.set(res.custom_id, { ok: true, value: parseMessage(msg) });
        await recordUsage({ task, model: msg.model, usage: msg.usage, jobId: req.jobId, batch: true });
      } catch (err) {
        out.set(res.custom_id, { ok: false, error: err.message });
        await recordUsage({ task, model: msg.model, usage: msg.usage, jobId: req.jobId, batch: true, ok: false, error: err.message });
      }
    } else {
      out.set(res.custom_id, { ok: false, error: res.result.type === 'errored' ? res.result.error?.error?.message || 'errored' : res.result.type });
    }
  }
  return out;
}
