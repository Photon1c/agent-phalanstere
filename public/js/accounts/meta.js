// Meta account: paste a Meta API key (Muse). Kept in sessionStorage by default,
// sent only to api.meta.ai, never stored in house JSON or share links.
// Uses the Responses API: POST https://api.meta.ai/v1/responses
// See docs/muse-example-api.py for the canonical curl.

import { LineError } from '../messages.js';
import {
  defaultSession, defaultLocal, storeGet, storeSet, storeRemove,
  normalizeUsage,
} from './common.js';
import { PROVIDERS } from '../config.js';

export const id = 'meta';
export const label = 'Meta';
export const browserAvailable = true;

const STORE = {
  key: 'phalanstere.meta.key.v1',
  remember: 'phalanstere.meta.remember.v1',
};

function makeEnv(overrides = {}) {
  return {
    fetch: (...args) => globalThis.fetch(...args),
    session: defaultSession(),
    local: defaultLocal(),
    apiBase: 'https://api.meta.ai/v1',
    now: () => Date.now(),
    ...overrides,
  };
}

let env = makeEnv();
let lastError = null;

export function configure(overrides = {}) {
  env = makeEnv(overrides);
  lastError = null;
}

function getKey() {
  return storeGet(env.session, STORE.key) || storeGet(env.local, STORE.key) || '';
}

function clearKey() {
  storeRemove(env.session, STORE.key);
  storeRemove(env.local, STORE.key);
}

function rememberPref() {
  return storeGet(env.local, STORE.remember) === '1';
}

export function isRemembered() { return rememberPref(); }

export function setRemember(on) {
  if (on) {
    storeSet(env.local, STORE.remember, '1');
    const k = storeGet(env.session, STORE.key) || storeGet(env.local, STORE.key);
    if (k) storeSet(env.local, STORE.key, k);
  } else {
    storeRemove(env.local, STORE.remember);
    const k = storeGet(env.local, STORE.key);
    if (k) { storeSet(env.session, STORE.key, k); storeRemove(env.local, STORE.key); }
  }
}

function storeKey(k) {
  storeSet(env.session, STORE.key, k);
  if (rememberPref()) storeSet(env.local, STORE.key, k);
  else storeRemove(env.local, STORE.key);
}

export function status() {
  const connected = !!getKey();
  const s = { connected, remembered: rememberPref() };
  if (lastError) s.error = lastError;
  return s;
}

async function safeJson(res) { try { return await res.json(); } catch { return null; } }

function mapError(status, payload) {
  const msg = payload?.error?.message || payload?.detail || payload?.error || '';
  if (status === 401) { clearKey(); lastError = 'Meta rejected the key (' + (msg || '401') + '). Paste MODEL_API_KEY / MUSE_API_KEY from api.meta.ai. As fallback, OpenRouter → meta/muse-spark-1.1 works.'; return new LineError('key_rejected', { account: 'Meta' }); }
  if (status === 402) return new LineError('no_credit', { account: 'Meta' });
  if (status === 413) return new LineError('too_long');
  if (status === 429) return new LineError('slow_down', { seconds: 10 });
  if (/model_not_found|does not exist/i.test(String(msg))) return new LineError('model_not_mapped', { account: 'Meta', text: String(msg) });
  return new LineError('provider_down', { provider: 'Meta' });
}

export function connectWithKey(raw) {
  const k = String(raw || '').trim();
  if (!k) { lastError = 'Paste a Meta API key.'; throw new LineError('key_rejected', { account: 'Meta' }); }
  storeKey(k);
  lastError = null;
  return status();
}

export function disconnect() {
  clearKey(); lastError = null; storeRemove(env.local, STORE.remember);
  return status();
}

export async function models() {
  const base = PROVIDERS.meta?.models || [];
  return base.map(id => ({ id, name: id, context: null, promptPerM: null, completionPerM: null, free: false }));
}

// Read Meta Responses API non-streaming response into { text, usage }
function parseResponsesPayload(payload) {
  let text = '';
  for (const item of payload?.output || []) {
    if (item?.type === 'message' && item?.role === 'assistant') {
      for (const c of item?.content || []) {
        if (c?.type === 'output_text' && typeof c?.text === 'string') text += c.text;
      }
    }
  }
  // Some responses put reasoning then message; fallback: collect any output_text anywhere
  if (!text) {
    for (const item of payload?.output || []) {
      for (const c of item?.content || []) if (c?.text) text += c.text;
    }
  }
  const usage = payload?.usage || {};
  return {
    text,
    inputTokens: typeof usage.input_tokens === 'number' ? usage.input_tokens : null,
    outputTokens: typeof usage.output_tokens === 'number' ? usage.output_tokens : null,
    costUsd: null,
  };
}

export async function send({ model, system, messages, signal, onText, temperature }) {
  const key = getKey();
  if (!key) throw new LineError('not_connected');
  const useModel = model || PROVIDERS.meta?.model || 'muse-spark-1.1';

  // Build Responses API input: [{role, content:[{type:input_text|output_text, text}]}]
  // System goes into instructions field (per your example).
  const input = [];
  for (const m of messages || []) {
    if (!m || !m.content) continue;
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    const ct = m.content != null ? String(m.content) : '';
    if (!ct) continue;
    // Use the content types from docs/muse-example-api.py:
    // user -> input_text, assistant -> output_text
    if (role === 'assistant') {
      input.push({ role, content: [{ type: 'output_text', text: ct }] });
    } else {
      input.push({ role, content: [{ type: 'input_text', text: ct }] });
    }
  }

  const body = {
    model: useModel,
    input,
    stream: false,
    // instructions holds the system prompt (Zordon's role)
    ...(system ? { instructions: String(system) } : {}),
    ...(Number.isFinite(temperature) ? { temperature } : {}),
  };

  let res, payload;
  try {
    res = await env.fetch(String(env.apiBase).replace(/\/+$/, '') + '/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new LineError('provider_down', { provider: 'Meta' });
  }

  if (!res.ok) {
    payload = await safeJson(res);
    throw mapError(res.status, payload);
  }

  payload = await safeJson(res);
  if (!payload) throw new LineError('provider_down', { provider: 'Meta' });

  // The Responses API is not streaming for this path, so onText gets the final text once
  if (payload.error) throw mapError(payload.error.code || 502, payload);

  const out = parseResponsesPayload(payload);
  if (!out.text && payload.status !== 'completed') {
    throw new LineError('provider_down', { provider: 'Meta' });
  }
  onText?.(out.text);
  return {
    text: out.text,
    inputTokens: out.inputTokens,
    outputTokens: out.outputTokens,
    costUsd: null,
  };
}
