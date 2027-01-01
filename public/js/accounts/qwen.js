// Qwen account: paste a Qwen/DashScope API key (sk-...). Kept in sessionStorage by default,
// sent only to DashScope, never stored in house JSON or share links.
// OpenAI-compatible: POST https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions

import { LineError } from '../messages.js';
import {
  defaultSession, defaultLocal, storeGet, storeSet, storeRemove,
} from './common.js';
import { PROVIDERS } from '../config.js';

export const id = 'qwen';
export const label = 'Qwen';
export const browserAvailable = true;

const STORE = {
  key: 'phalanstere.qwen.key.v1',
  remember: 'phalanstere.qwen.remember.v1',
};

function makeEnv(overrides = {}) {
  return {
    fetch: (...args) => globalThis.fetch(...args),
    session: defaultSession(),
    local: defaultLocal(),
    apiBase: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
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
  if (status === 401) { clearKey(); lastError = 'Qwen rejected the key (' + (msg || '401') + '). Paste a fresh key from DashScope (QWEN_API_KEY or DASHSCOPE_API_KEY).'; return new LineError('key_rejected', { account: 'Qwen' }); }
  if (status === 402) return new LineError('no_credit', { account: 'Qwen' });
  if (status === 413) return new LineError('too_long');
  if (status === 429) return new LineError('slow_down', { seconds: 10 });
  if (/model_not_found|does not exist/i.test(String(msg))) return new LineError('model_not_mapped', { account: 'Qwen', text: String(msg) });
  return new LineError('provider_down', { provider: 'Qwen' });
}

export function connectWithKey(raw) {
  const k = String(raw || '').trim();
  if (!k) { lastError = 'Paste a Qwen/DashScope API key.'; throw new LineError('key_rejected', { account: 'Qwen' }); }
  storeKey(k);
  lastError = null;
  return status();
}

export function disconnect() {
  clearKey(); lastError = null; storeRemove(env.local, STORE.remember);
  return status();
}

export async function models() {
  const base = PROVIDERS.qwen?.models || ['qwen2.5-72b-instruct', 'qwen2.5-coder-32b-instruct'];
  return base.map(id => ({ id, name: id, context: null, promptPerM: null, completionPerM: null, free: false }));
}

export async function send({ model, system, messages, signal, onText, temperature, maxTokens }) {
  const key = getKey();
  if (!key) throw new LineError('not_connected');
  let useModel = model || PROVIDERS.qwen?.model || 'qwen/qwen-2.5-72b-instruct';
  // DashScope direct expects bare name like qwen2.5-72b-instruct or qwen-2.5-72b-instruct, not qwen/ prefix (OpenRouter style)
  if (useModel.startsWith('qwen/')) useModel = useModel.slice(5);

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
    throw new LineError('provider_down', { provider: 'Qwen' });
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
    throw new LineError('provider_down', { provider: 'Qwen' });
  }
}
