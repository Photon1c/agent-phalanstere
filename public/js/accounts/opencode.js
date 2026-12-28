// OpenCode Console account, prepared for Phase 2b. It is NOT wired into the public
// site yet: browser access still has to pass and OpenCode has to confirm that
// visitors may use their own keys on a third-party site. Both checks are open:
//  1. On 28 Dec 2026 an OPTIONS preflight to
//     https://opencode.ai/inference/openai/v1/chat/completions from another origin
//     returned 404 with no Access-Control-Allow-* headers, so a web page cannot call it.
//  2. OpenCode's terms limit use to a person's own internal use; written permission
//     for visitors bringing their own keys has not been given.
// Until both pass, the app offers OpenCode through local/phalanstere.py only, lists
// paid models only (free chat models work only inside OpenCode), and the public page
// never handles an OpenCode key.
import { LineError } from '../messages.js';
import {
  defaultSession, defaultLocal, storeGet, storeSet, storeRemove,
  randomToken, retrySeconds, providerFromPayload, readCompletion,
} from './common.js';

export const id = 'opencode';
export const label = 'OpenCode';
export const browserAvailable = false;
export const unavailableReason = 'OpenCode is available in the local version only. Running it from a web page is not open yet.';

const OFFICIAL = {
  apiBase: 'https://opencode.ai/inference/openai/v1',
  modelsUrl: 'https://opencode.ai/inference/v1/models',
};
const STORE = {
  key: 'phalanstere.opencode.key.v1',
  remember: 'phalanstere.opencode.remember.v1',
};
const FREE_IDS = new Set(['big-pickle']);

function makeEnv(overrides = {}) {
  return {
    fetch: (...args) => globalThis.fetch(...args),
    session: defaultSession(),
    local: defaultLocal(),
    crypto: globalThis.crypto,
    now: () => Date.now(),
    apiBase: OFFICIAL.apiBase,
    modelsUrl: OFFICIAL.modelsUrl,
    ...overrides,
  };
}

let env = makeEnv();
let modelsList = null;
let modelsPromise = null;
let modelsKey = '';
let lastError = null;
const sessionId = 'ses_phalanstere_' + Math.random().toString(36).slice(2, 12);

export function configure(overrides = {}) {
  env = makeEnv(overrides);
  modelsList = null; modelsPromise = null; modelsKey = ''; lastError = null;
}

function api(path) { return String(env.apiBase).replace(/\/+$/, '') + path; }
function getKey() { return storeGet(env.session, STORE.key) || storeGet(env.local, STORE.key) || ''; }
function rememberPref() { return storeGet(env.local, STORE.remember) === '1'; }
export function isRemembered() { return rememberPref(); }

export function setRemember(on) {
  if (on) {
    storeSet(env.local, STORE.remember, '1');
    const key = storeGet(env.session, STORE.key);
    if (key) storeSet(env.local, STORE.key, key);
  } else {
    storeRemove(env.local, STORE.remember);
    const key = storeGet(env.local, STORE.key);
    if (key) { storeSet(env.session, STORE.key, key); storeRemove(env.local, STORE.key); }
  }
}

function clearKey() {
  storeRemove(env.session, STORE.key);
  storeRemove(env.local, STORE.key);
  modelsList = null; modelsPromise = null; modelsKey = '';
}

export function status() {
  if (!browserAvailable) return { connected: false, unavailable: true, error: unavailableReason };
  const connected = !!getKey();
  if (!connected) { const s = { connected: false }; if (lastError) s.error = lastError; return s; }
  const s = { connected: true, remembered: rememberPref() }; if (lastError) s.error = lastError; return s;
}

async function safeJson(res) { try { return await res.json(); } catch { return null; } }

function mapError(status, payload, headers, model = '') {
  const provider = providerFromPayload(payload, 'OpenCode');
  if (status === 401) {
    clearKey();
    lastError = 'OpenCode no longer accepts this connection. Connect again.';
    return new LineError('key_rejected', { account: 'OpenCode' });
  }
  if (status === 402) return new LineError('no_credit', { account: 'OpenCode' });
  if (status === 413) return new LineError('too_long');
  if (status === 429) return new LineError('slow_down', { seconds: retrySeconds(headers, env.now()) });
  if (status === 403) {
    const msg = String(payload?.error?.message || '').toLowerCase();
    if (msg.includes('free')) return new LineError('model_not_included', { model: model || 'That model' });
    return new LineError('provider_down', { provider });
  }
  return new LineError('provider_down', { provider: provider === 'The provider' ? 'OpenCode' : provider });
}

export function paidModel(m) {
  if (!m || typeof m !== 'object') return false;
  const id = String(m.id || '');
  if (!id || id.endsWith('-free') || FREE_IDS.has(id)) return false;
  if (m.type != null && m.type !== 'chat') return false;
  const cost = m.cost?.text || {};
  const input = Number(cost.input?.price), output = Number(cost.output?.price);
  if (Number.isFinite(input) && Number.isFinite(output) && input <= 0 && output <= 0) return false;
  return true;
}

function normalizeModel(m) {
  const cost = m.cost?.text || {};
  const input = Number(cost.input?.price), output = Number(cost.output?.price);
  return {
    id: String(m.id),
    name: String(m.name || m.id),
    promptPerM: Number.isFinite(input) && input >= 0 ? input : null,
    completionPerM: Number.isFinite(output) && output >= 0 ? output : null,
    free: false,
  };
}

// GET https://opencode.ai/inference/v1/models, paid chat models only.
export async function models() {
  const key = getKey();
  if (modelsList && modelsKey === key) return modelsList;
  if (!modelsPromise || modelsKey !== key) {
    modelsKey = key;
    modelsPromise = (async () => {
      let res;
      try {
        res = await env.fetch(env.modelsUrl, { headers: key ? { Authorization: `Bearer ${key}` } : {} });
      } catch { throw new LineError('provider_down', { provider: 'OpenCode' }); }
      if (!res.ok) {
        const payload = await safeJson(res);
        throw mapError(res.status, payload, res.headers);
      }
      const payload = await safeJson(res);
      const data = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : [];
      modelsList = data.filter(paidModel).map(normalizeModel);
      return modelsList;
    })().catch(e => { modelsPromise = null; throw e; });
  }
  return modelsPromise;
}

// Key entry. The key is checked against the models endpoint before it is kept.
export async function connect(key, { remember = false } = {}) {
  if (!browserAvailable) throw new Error(unavailableReason);
  const value = String(key || '').trim();
  if (!value) throw new Error('Enter an OpenCode API key.');
  setRemember(!!remember);
  storeSet(env.session, STORE.key, value);
  if (remember) storeSet(env.local, STORE.key, value); else storeRemove(env.local, STORE.key);
  lastError = null;
  modelsList = null; modelsPromise = null; modelsKey = '';
  try {
    await models();
  } catch (e) {
    clearKey();
    throw e;
  }
  return status();
}

export function disconnect() {
  clearKey();
  lastError = null;
  storeRemove(env.local, STORE.remember);
  return status();
}

export async function send({ model, system, messages, signal, onText, temperature, maxTokens }) {
  if (!browserAvailable) throw new Error(unavailableReason);
  const key = getKey();
  if (!key) throw new LineError('not_connected');
  if (!model) throw new LineError('provider_down', { provider: 'OpenCode' });

  const list = [];
  if (system) list.push({ role: 'system', content: String(system) });
  for (const m of messages || []) {
    if (m && (m.role === 'user' || m.role === 'assistant')) list.push({ role: m.role, content: String(m.content ?? '') });
  }
  const body = {
    model,
    messages: list,
    stream: true,
    stream_options: { include_usage: true },
    max_tokens: Number.isFinite(maxTokens) ? maxTokens : 1024,
  };
  if (Number.isFinite(temperature)) body.temperature = temperature;

  let res;
  try {
    res = await env.fetch(api('/chat/completions'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
        'x-opencode-session': sessionId,
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new LineError('provider_down', { provider: 'OpenCode' });
  }
  if (!res.ok) {
    const payload = await safeJson(res);
    throw mapError(res.status, payload, res.headers, model);
  }
  try {
    return await readCompletion(res, {
      onText,
      mapError: ({ status, payload }) => mapError(status, payload, null, model),
    });
  } catch (e) {
    if (e instanceof LineError || e?.name === 'AbortError') throw e;
    throw new LineError('provider_down', { provider: 'OpenCode' });
  }
}
