import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config.js';

let client = null;

/** True when Claude is configured (ANTHROPIC_API_KEY set). Everything has a local fallback. */
export const aiEnabled = () => Boolean(config.ai.apiKey);

function getClient() {
  if (!client) client = new Anthropic({ apiKey: config.ai.apiKey });
  return client;
}

/**
 * Ask Claude for a JSON object matching `schema` (structured outputs).
 * `system` can be an array of text blocks; put stable content (resumes) first so it caches.
 * Refused requests are re-run server-side on a fallback model (fallbacks: "default").
 */
export async function claudeJson({ system, user, schema, maxTokens = 8000, effort = 'low' }) {
  const response = await getClient().beta.messages.create({
    model: config.ai.model,
    max_tokens: maxTokens,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort, format: { type: 'json_schema', schema } },
    system,
    messages: [{ role: 'user', content: user }],
  });
  if (response.stop_reason === 'refusal') {
    throw new Error(`Claude declined the request${response.stop_details?.explanation ? `: ${response.stop_details.explanation}` : ''}`);
  }
  if (response.stop_reason === 'max_tokens') throw new Error('Claude response was cut off (max_tokens).');
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  return JSON.parse(text);
}

/** Wraps a Claude call so any API failure falls back to the local engine instead of failing the request. */
export async function withFallback(aiFn, localFn, label = 'ai') {
  if (!aiEnabled()) return { ...(await localFn()), engine: 'local' };
  try {
    return { ...(await aiFn()), engine: 'claude' };
  } catch (err) {
    console.warn(`[${label}] Claude call failed, using local engine: ${err.message}`);
    return { ...(await localFn()), engine: 'local', engineError: err.message };
  }
}
