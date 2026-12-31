// Llama account: paste a Llama API key (LLM_... or llm_...). Kept in sessionStorage by default,
// sent only to api.llama.com, never stored in house JSON or share links.
// OpenAI-compatible: POST https://api.llama.com/compat/v1/chat/completions

import { LineError } from '../messages.js';
import {
  defaultSession, defaultLocal, storeGet, storeSet, storeRemove,
} from './common.js';
import { PROVIDERS } from '../config.js';

export const id = 'llama';
export const label = 'Llama';
export const browserAvailable = true;

const STORE = {
  key: 'phalanstere.llama.key.v1',
  remember: 'phalanstere.llama.remember.v1',
};

function makeEnv(overrides = {}) {
  return {
    fetch: (...args) => globalThis.fetch(...args),
    session: defaultSession(),
    local: defaultLocal(),
    apiBase: 'https://api.llama.com/compat/v1',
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
  const msg = payload?.error?.message || payload?.detail || '';
  if (status === 401) { clearKey(); lastError = 'Llama rejected the key (' + (msg || '401') + '). Paste a fresh Llama API key.'; return new LineError('key_rejected', { account: 'Llama' }); }
  if (status === 402) return new LineError('no_credit', { account: 'Llama' });
  if (status === 413) return new LineError('too_long');
  if (status === 429) return new LineError('slow_down', { seconds: 10 });
  if (/model_not_found|does not exist/i.test(String(msg))) return new LineError('model_not_mapped', { account: 'Llama', text: String(msg) });
  return new LineError('provider_down', { provider: 'Llama' });
}

export function connectWithKey(raw) {
  const k = String(raw || '').trim();
  if (!k) { lastError = 'Paste a Llama API key.'; throw new LineError('key_rejected', { account: 'Llama' }); }
  storeKey(k);
  lastError = null;
  return status();
}

export function disconnect() {
  clearKey(); lastError = null; storeRemove(env.local, STORE.remember);
  return status();
}

export async function models() {
  const base = PROVIDERS.llama?.models || ['llama-3.3-70b-instruct', 'llama-3.1-405b-instruct'];
  return base.map(id => ({ id, name: id, context: null, promptPerM: null, completionPerM: null, free: false }));
}

export async function send({ model, system, messages, signal, onText, temperature, maxTokens }) {
  const key = getKey();
  if (!key) throw new LineError('not_connected');
  const useModel = model || PROVIDERS.llama?.model || 'llama-3.3-70b-instruct';

  const list = [];
  if (system) list.push({ role: 'system', content: String(system) });
  for (const m of messages || []) {
    if (m && (m.role === 'user' || m.role === 'assistant')) list.push({ role: m.role, content: String(m.content ?? '') });
  }

  const body = {
    model: useModel,
    messages: list,
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: Number.isFinite(maxTokens) ? maxTokens : 1024,
  };
  if (Number.isFinite(temperature)) body.temperature = temperature;

  let res;
  try {
    res = await env.fetch(String(env.apiBase).replace(/\/+$/, '') + '/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new LineError('provider_down', { provider: 'Llama' });
  }

  if (!res.ok) {
    const payload = await safeJson(res);
    throw mapError(res.status, payload);
  }

  const { readCompletion } = await import('./common.js');
  try {
    return await readCompletion(res, {
      onText,
      mapError: ({ status, payload }) => mapError(status, payload),
    });
  } catch (e) {
    if (e instanceof LineError || e?.name === 'AbortError') throw e;
    throw new LineError('provider_down', { provider: 'Llama' });
  }
}
