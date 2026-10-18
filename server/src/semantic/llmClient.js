import { AppError } from '../errors.js';

/** Providers sometimes echo credentials back in error bodies; scrub before anything is logged. */
const scrub = (text, secret) => (secret ? String(text).split(secret).join('***') : String(text));

/**
 * Minimal client for any OpenAI-compatible chat-completions endpoint: OpenAI,
 * Ollama (http://localhost:11434/v1), Groq, OpenRouter, and others. The provider
 * is chosen purely by configuration. `fetchImpl` is injectable for tests.
 */
export function createLlmClient(config, { fetchImpl = globalThis.fetch } = {}) {
  const { baseUrl, model, apiKey, timeoutMs = 60_000, maxTokens = 500, tokenParam = 'max_tokens' } = config;
  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;

  /** Sends one system + user prompt; resolves with { text, model, usage }. */
  async function complete({ system, user }) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetchImpl(endpoint, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
        body: JSON.stringify({
          model,
          temperature: 0,
          [tokenParam]: maxTokens,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
      });
    } catch (err) {
      if (err?.name === 'AbortError') throw new AppError('LLM_TIMEOUT', 504, 'The language model took too long to respond.', { cause: err });
      throw new AppError('LLM_UNAVAILABLE', 503, 'The language model is currently unavailable.', { cause: new Error(scrub(err?.message, apiKey)) });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      let detail = '';
      try { detail = scrub((await res.text()).slice(0, 300), apiKey); } catch { /* ignore */ }
      const busy = res.status === 429 || res.status >= 500;
      throw new AppError(busy ? 'LLM_UNAVAILABLE' : 'LLM_BAD_REQUEST', busy ? 503 : 502, busy ? 'The language model is busy or unavailable.' : 'The language model rejected the request.', {
        cause: new Error(`LLM HTTP ${res.status}: ${detail}`),
      });
    }

    let body;
    try { body = await res.json(); } catch (err) {
      throw new AppError('LLM_BAD_RESPONSE', 502, 'The language model returned an unreadable response.', { cause: err });
    }
    const text = body?.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) {
      throw new AppError('LLM_BAD_RESPONSE', 502, 'The language model returned an empty response.');
    }
    return { text, model: body.model ?? model, usage: body.usage ?? null };
  }

  return { complete };
}
