// OpenRouter account: sign in with OAuth PKCE (S256), keep the key in sessionStorage
// by default, and talk to openrouter.ai only. See "Accounts people can connect" in
// docs/public-spec.md.
import { LineError } from '../messages.js';
import {
  defaultSession, defaultLocal, storeGet, storeSet, storeRemove,
  randomToken, sha256Challenge, retrySeconds, providerFromPayload, readCompletion,
} from './common.js';

export const id = 'openrouter';
export const label = 'OpenRouter';
export const browserAvailable = true;

const OFFICIAL = { auth: 'https://openrouter.ai/auth', api: 'https://openrouter.ai/api/v1' };
const STORE = {
  key: 'phalanstere.openrouter.key.v1',
  pkce: 'phalanstere.openrouter.pkce.v1',
  remember: 'phalanstere.openrouter.remember.v1',
};
const PREFIX_LABEL = {
  anthropic: 'Anthropic', openai: 'OpenAI', 'x-ai': 'xAI', xai: 'xAI', google: 'Google',
  nvidia: 'NVIDIA', meta: 'Meta', 'meta-llama': 'Meta', deepseek: 'DeepSeek', mistralai: 'Mistral',
  qwen: 'Qwen', moonshotai: 'Moonshot', 'z-ai': 'Z.ai', minimax: 'MiniMax', amazon: 'Amazon',
};

function makeEnv(overrides = {}) {
  return {
    fetch: (...args) => globalThis.fetch(...args),
    session: defaultSession(),
    local: defaultLocal(),
    location: globalThis.location || { href: 'http://localhost/', origin: 'http://localhost', pathname: '/' },
    history: globalThis.history || { replaceState() {} },
    navigate: url => { if (globalThis.location?.assign) globalThis.location.assign(url); else throw new Error('No browser page to navigate.'); },
    crypto: globalThis.crypto,
    now: () => Date.now(),
    authUrl: OFFICIAL.auth,
    apiBase: OFFICIAL.api,
    ...overrides,
  };
}

let env = makeEnv();
let keyInfo = null;
let modelsList = null;
let modelsPromise = null;
let lastError = null;

// Test seam: replace fetch, storage, location, crypto and the two OpenRouter URLs.
export function configure(overrides = {}) {
  env = makeEnv(overrides);
  keyInfo = null; modelsList = null; modelsPromise = null; lastError = null;
}

function currentUrl() {
  const loc = env.location || {};
  const url = new URL(loc.href || 'http://localhost/');
  return {
    url,
    origin: loc.origin || url.origin,
    pathname: loc.pathname || url.pathname,
  };
}

function api(path) {
  return String(env.apiBase).replace(/\/+$/, '') + path;
}

function getKey() {
  return storeGet(env.session, STORE.key) || storeGet(env.local, STORE.key) || '';
}

function clearKey() {
  storeRemove(env.session, STORE.key);
  storeRemove(env.local, STORE.key);
  keyInfo = null;
}

function rememberPref() {
  return storeGet(env.local, STORE.remember) === '1';
}

export function isRemembered() {
  return rememberPref();
}

// Opt in to remembering the key across tabs/restarts. Off by default.
export function setRemember(on) {
  if (on) {
    storeSet(env.local, STORE.remember, '1');
    const key = storeGet(env.session, STORE.key) || storeGet(env.local, STORE.key);
    if (key) storeSet(env.local, STORE.key, key);
  } else {
    storeRemove(env.local, STORE.remember);
    const key = storeGet(env.local, STORE.key);
    if (key) {
      storeSet(env.session, STORE.key, key);
      storeRemove(env.local, STORE.key);
    }
  }
}

function storeKey(key) {
  storeSet(env.session, STORE.key, key);
  if (rememberPref()) storeSet(env.local, STORE.key, key);
  else storeRemove(env.local, STORE.key);
}

export function status() {
  const connected = !!getKey();
  if (!connected) { const s = { connected: false }; if (lastError) s.error = lastError; return s; }
  const s = { connected: true, remembered: rememberPref() };
  if (lastError) s.error = lastError;
  if (keyInfo) {
    s.creditLeft = keyInfo.limit_remaining ?? null;
    s.limit = keyInfo.limit ?? null;
    s.usage = keyInfo.usage ?? null;
    s.unlimited = keyInfo.limit == null;
  }
  return s;
}

async function safeJson(res) {
  try { return await res.json(); } catch { return null; }
}

function limitSource(payload) {
  return payload?.error?.metadata?.limit_source ?? payload?.metadata?.limit_source ?? null;
}

function providerLabelForModel(model) {
  const prefix = String(model || '').split('/')[0];
  return PREFIX_LABEL[prefix] || 'OpenRouter';
}

function mapError(status, payload, headers, model = '') {
  const fallback = providerFromPayload(payload, providerLabelForModel(model) || 'OpenRouter');
  if (status === 401) {
    clearKey();
    lastError = 'OpenRouter no longer accepts this connection. Connect again.';
    return new LineError('key_rejected', { account: 'OpenRouter' });
  }
  if (status === 402) {
    const source = limitSource(payload);
    if (source === 'openrouter_in_flight_budget') {
      return new LineError('slow_down', { seconds: retrySeconds(headers, env.now()) });
    }
    return new LineError('no_credit', { account: 'OpenRouter' });
  }
  if (status === 403) {
    if (limitSource(payload)) return new LineError('no_credit', { account: 'OpenRouter' });
    return new LineError('provider_down', { provider: fallback });
  }
  if (status === 413) return new LineError('too_long');
  if (status === 429) return new LineError('slow_down', { seconds: retrySeconds(headers, env.now()) });
  return new LineError('provider_down', { provider: fallback });
}

/* ---------- sign in ---------- */

export async function beginAuth() {
  const verifier = randomToken(32, env.crypto);
  const state = randomToken(16, env.crypto);
  const challenge = await sha256Challenge(verifier, env.crypto);
  storeSet(env.session, STORE.pkce, JSON.stringify({ verifier, state }));
  const { origin, pathname } = currentUrl();
  const url = new URL(env.authUrl);
  url.searchParams.set('callback_url', origin + pathname);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  url.searchParams.set('key_label', 'Agent Phalanstere');
  return url.toString();
}

// Redirects to OpenRouter. Returns the URL too, which is what tests intercept.
export async function connect() {
  const url = await beginAuth();
  env.navigate(url);
  return { redirecting: true, url };
}

// Reads ?code&state on return, clears them from the address bar, verifies state,
// and exchanges the code for a key. Safe to call on every page load.
export async function resume() {
  const { url } = currentUrl();
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error');
  if (!code && !state && !oauthError) return { resumed: false, connected: !!getKey() };

  for (const k of ['code', 'state', 'error', 'error_description']) url.searchParams.delete(k);
  env.history.replaceState(null, '', url.pathname + (url.search || '') + (url.hash || ''));

  if (oauthError) {
    lastError = 'OpenRouter sign-in was cancelled.';
    return { resumed: true, connected: !!getKey(), error: oauthError };
  }
  if (!code) return { resumed: true, connected: !!getKey() };

  const raw = storeGet(env.session, STORE.pkce);
  storeRemove(env.session, STORE.pkce);
  let saved = null;
  try { saved = raw ? JSON.parse(raw) : null; } catch { saved = null; }
  if (!saved?.verifier || !state || state !== saved.state) {
    lastError = 'OpenRouter sign-in could not be verified. Try connecting again.';
    throw new LineError('key_rejected', { account: 'OpenRouter' });
  }

  let res;
  try {
    res = await env.fetch(api('/auth/keys'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, code_verifier: saved.verifier, code_challenge_method: 'S256' }),
    });
  } catch {
    throw new LineError('provider_down', { provider: 'OpenRouter' });
  }
  if (!res.ok) {
    lastError = 'OpenRouter did not accept the sign-in. Try connecting again.';
    throw new LineError('key_rejected', { account: 'OpenRouter' });
  }
  const payload = await safeJson(res);
  if (!payload || typeof payload.key !== 'string' || !payload.key) {
    lastError = 'OpenRouter did not return a key. Try connecting again.';
    throw new LineError('key_rejected', { account: 'OpenRouter' });
  }
  storeKey(payload.key);
  lastError = null;
  try { await refreshKeyInfo(); } catch (e) { if (e?.code === 'key_rejected') throw e; /* stay connected if only the info call failed */ }
  return { resumed: true, connected: true };
}

export function disconnect() {
  clearKey();
  lastError = null;
  storeRemove(env.local, STORE.remember);
  return status();
}

// Reads GET /api/v1/key: limit_remaining, or limit === null when no cap is set.
export async function refreshKeyInfo() {
  const key = getKey();
  if (!key) { keyInfo = null; return status(); }
  let res;
  try {
    res = await env.fetch(api('/key'), { headers: { Authorization: `Bearer ${key}` } });
  } catch {
    throw new LineError('provider_down', { provider: 'OpenRouter' });
  }
  if (res.status === 401) {
    clearKey();
    lastError = 'OpenRouter no longer accepts this connection. Connect again.';
    throw new LineError('key_rejected', { account: 'OpenRouter' });
  }
  if (!res.ok) {
    const payload = await safeJson(res);
    throw mapError(res.status, payload, res.headers, '');
  }
  const payload = await safeJson(res);
  keyInfo = payload?.data || null;
  lastError = null;
  return status();
}

/* ---------- models ---------- */

function normalizeModel(m) {
  const p = Number(m?.pricing?.prompt), c = Number(m?.pricing?.completion);
  const promptPerM = Number.isFinite(p) && p >= 0 ? p * 1e6 : null;
  const completionPerM = Number.isFinite(c) && c >= 0 ? c * 1e6 : null;
  return {
    id: String(m.id),
    name: String(m.name || m.id),
    context: Number.isFinite(Number(m.context_length)) ? Number(m.context_length) : null,
    promptPerM,
    completionPerM,
    free: promptPerM === 0 && completionPerM === 0,
  };
}

// Live list from GET /api/v1/models. Never guessed.
export async function models() {
  if (modelsList) return modelsList;
  if (!modelsPromise) {
    modelsPromise = (async () => {
      let res;
      try { res = await env.fetch(api('/models'), { headers: { Accept: 'application/json' } }); }
      catch { throw new LineError('provider_down', { provider: 'OpenRouter' }); }
      if (!res.ok) {
        const payload = await safeJson(res);
        throw mapError(res.status, payload, res.headers, '');
      }
      const payload = await safeJson(res);
      const data = Array.isArray(payload?.data) ? payload.data : [];
      modelsList = data.filter(m => m && typeof m.id === 'string' && m.id).map(normalizeModel);
      return modelsList;
    })().catch(e => { modelsPromise = null; throw e; });
  }
  return modelsPromise;
}

/* ---------- sending ---------- */

export async function send({ model, system, messages, signal, onText, temperature, maxTokens }) {
  const key = getKey();
  if (!key) throw new LineError('not_connected');
  if (!model) throw new LineError('provider_down', { provider: 'OpenRouter' });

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
    usage: { include: true },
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
        'X-Title': 'Agent Phalanstere',
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new LineError('provider_down', { provider: providerLabelForModel(model) });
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
    throw new LineError('provider_down', { provider: providerLabelForModel(model) });
  }
}
