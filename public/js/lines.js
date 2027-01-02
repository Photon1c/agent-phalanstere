// How the house talks to models, and where presets are kept.
//  1. The local relay (local/phalanstere.py): every provider, keys from the environment.
//  2. Connected browser accounts (OpenRouter first): the visitor's own key and credit.
//  3. On claude.ai: Claude residents can answer through the page itself.
//  4. Neither: residents still live here, but say plainly that no line is open.
//
// `main.js` talks to models only through route(provider) and ask(agent, history, onText, signal).
import { PROVIDERS, REPO_URL } from './config.js';
import { LineError, messageFor } from './messages.js';
import * as openrouter from './accounts/openrouter.js';
import * as opencode from './accounts/opencode.js';
import * as meta from './accounts/meta.js';
import * as deepseek from './accounts/deepseek.js';
import * as qwen from './accounts/qwen.js';
import * as llama from './accounts/llama.js';

export const accounts = { openrouter, opencode, meta, deepseek, qwen, llama };
// Order matters: OpenRouter first, OpenCode second, direct keys third (Phase 2b).
export const browserAccounts = [meta, deepseek, qwen, llama, openrouter, opencode].filter(a => a.browserAvailable); // direct provider keys first
export const localOnlyAccounts = [opencode].filter(a => !a.browserAvailable);
export { meta };

export const lines = {
  relay: null, sample: null, db: null, downloads: null, models: {},
  accounts: {}, openrouterModels: [], openrouterModelsError: null,
  spendMicros: 0, calls: 0, unpriced: 0, notice: null, lastUsed: {},
  log: [], // recent resident call records for cost dashboard/terminal
  builderLog: [], // manual/imported OpenCode builder usage (separate from residents)
  builderDetail: null, // per-message drill-down from local relay (read-only aggregates)
  builderPolicy: null, // free/cheap-only model policy for OpenCode builder usage
  basicRun: false, // non-destructive override: force all residents onto cheapest/free models
  costFlags: {}, // threshold/approval flags (local only)
};
const KEY = 'phalanstere.presets.v1';
const MAP_KEY = 'phalanstere.openrouter.models.v1';
let onChangeFn = null, onSpendFn = null;
let mapMem = {};
let opencodeModelsCache = [];

function readMap() {
  try {
    if (globalThis.localStorage) {
      const parsed = JSON.parse(globalThis.localStorage.getItem(MAP_KEY) || '{}');
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch { /* private mode */ }
  return mapMem;
}
function writeMap(map) {
  mapMem = map;
  try { if (globalThis.localStorage) globalThis.localStorage.setItem(MAP_KEY, JSON.stringify(map)); } catch { /* fall back to memory */ }
}

function snapshotAccounts() {
  lines.accounts = {};
  for (const acc of [openrouter, opencode]) lines.accounts[acc.id] = acc.status();
}
function notify() {
  snapshotAccounts();
  onChangeFn?.();
}
function notifySpend() { onSpendFn?.(); }

// Test seam: forget cached state between tests.
export function resetStateForTests() {
  lines.relay = null; lines.sample = null; lines.models = {}; lines.accounts = {};
  lines.openrouterModels = []; lines.openrouterModelsError = null; lines.notice = null;
  lines.spendMicros = 0; lines.calls = 0; lines.unpriced = 0; lines.lastUsed = {};
  mapMem = {}; opencodeModelsCache = []; onChangeFn = null; onSpendFn = null;
}

export async function connect(onChange, onSpend) {
  if (onChange) onChangeFn = onChange;
  if (onSpend) onSpendFn = onSpend;
  // A static host answers ./ normally, so no 404 appears in the console. Only the
  // local relay signs its responses; when this header is present, ask it for providers.
  try {
    const probe = await fetch('./', { cache: 'no-store' });
    if (probe.ok && probe.headers.get('x-phalanstere-relay') === '1') {
      const r = await fetch('api/health', { cache: 'no-store' });
      if (r.ok && (r.headers.get('content-type') || '').includes('json')) {
        const j = await r.json();
        if (j.app === 'phalanstere') lines.relay = j;
      }
    }
  } catch { /* no relay on this address */ }

  // Finish an OpenRouter sign-in return before painting the Accounts panel.
  lines.notice = null;
  if (openrouter.status().connected || /[?&](code|error)=/.test(globalThis.location?.search || '')) {
    try {
      const res = await openrouter.resume();
      if (res?.resumed && !res.connected && res.error) lines.notice = { code: 'key_rejected', text: 'OpenRouter sign-in was cancelled.', button: messageFor('not_connected').button };
    } catch (e) {
      lines.notice = messageFor(e);
    }
  }
  await refreshOpenRouter(false);
  snapshotAccounts();
  onChangeFn?.();
  if (globalThis.self?.claude?.use) for (const n of ['sample', 'db', 'downloads']) globalThis.self.claude.use(n).then(v => { lines[n] = v; onChangeFn?.(n); }).catch(() => {});
}

async function refreshOpenRouter(doNotify = true) {
  if (doNotify) lines.notice = null;
  if (!openrouter.status().connected) {
    lines.openrouterModels = []; lines.openrouterModelsError = null;
    if (doNotify) notify();
    return;
  }
  try { await openrouter.refreshKeyInfo(); }
  catch (e) { lines.notice = messageFor(e); }
  if (openrouter.status().connected) {
    try {
      lines.openrouterModels = await openrouter.models();
      lines.openrouterModelsError = null;
    } catch (e) {
      lines.openrouterModelsError = e;
      lines.notice = lines.notice || messageFor(e);
    }
  } else {
    lines.openrouterModels = []; lines.openrouterModelsError = null;
  }
  if (doNotify) notify();
}

export async function connectAccount(id, arg) {
  const acc = accounts[id];
  if (!acc) return;
  lines.notice = null;
  if (id === 'openrouter') {
    try { await openrouter.connect(); }
    catch (e) { lines.notice = messageFor(e); notify(); }
    return;
  }
  if (!acc.browserAvailable) {
    lines.notice = { code: 'local_only', text: acc.unavailableReason || `${acc.label} is available in the local version only.`, button: null };
    notify();
    return;
  }
  try {
    if (id === 'meta' || id === 'deepseek' || id === 'qwen' || id === 'llama') {
      const raw = typeof arg === 'string' ? arg : (arg?.key || '');
      acc.connectWithKey(raw);
    } else {
      await acc.connect(arg?.key, arg);
      await acc.models?.().catch(() => {});
    }
    lines.models = {};
  } catch (e) {
    lines.notice = messageFor(e);
  }
  notify();
}

export async function refreshAccount(id) {
  if (id === 'openrouter') return refreshOpenRouter(true);
  notify();
}

export function disconnectAccount(id) {
  const acc = accounts[id];
  if (!acc) return;
  try { acc.disconnect(); } catch { /* ignore */ }
  lines.notice = null;
  lines.models = {};
  if (id === 'openrouter') { lines.openrouterModels = []; lines.openrouterModelsError = null; }
  if (id === 'opencode') opencodeModelsCache = [];
  notify();
}

export function setRemember(id, on) {
  accounts[id]?.setRemember?.(!!on);
  notify();
}

/* ---------- routing ---------- */

const OR_PREFIX = { anthropic: 'anthropic', openai: 'openai', xai: 'x-ai', google: 'google', nvidia: 'nvidia', meta: 'meta', deepseek: 'deepseek', qwen: 'qwen', llama: 'meta-llama', perplexity: 'perplexity', cohere: 'cohere', kimi: 'moonshot', glm: 'z-ai', amazon: 'amazon', minimax: 'minimax', copilot: 'github', mistral: 'mistralai',
  beam: 'beam' };
const mapKey = d => `${d.provider}|${d.model || ''}`;

function tokensOf(text) {
  return String(text || '').toLowerCase().split(/[^a-z0-9.]+/).filter(t => t && !['latest', 'chat', 'preview'].includes(t));
}

export function rankOpenRouterCandidates(d, list) {
  const prefix = OR_PREFIX[d.provider] || null;
  const pool = prefix ? list.filter(m => m.id.startsWith(prefix + '/')) : [];
  const use = pool.length ? pool : list;
  const wanted = String(d.model || '').toLowerCase();
  const tokens = tokensOf(wanted).filter(t => t !== prefix && t !== d.provider);
  const score = m => {
    const id = m.id.toLowerCase(), name = m.name.toLowerCase();
    const base = id.split('/').slice(1).join('/') || id;
    let s = 0;
    if (wanted && (id === wanted || base === wanted)) s += 1000;
    if (wanted && (base.startsWith(wanted) || wanted.startsWith(base))) s += 120;
    for (const t of tokens) {
      if (id.includes(t)) s += 12;
      if (name.includes(t)) s += 5;
    }
    return s;
  };
  return use.map(m => ({ m, s: score(m) }))
    .sort((a, b) => b.s - a.s || a.m.id.localeCompare(b.m.id))
    .map(x => x.m);
}

// Sync view of how a resident maps to an OpenRouter model, using the cached live list.
export function openRouterMapping(d) {
  if (!openrouter.status().connected) return { state: 'disconnected' };
  const list = lines.openrouterModels;
  if (!list.length) {
    if (lines.openrouterModelsError) return { state: 'error', error: lines.openrouterModelsError.message || 'The model list could not be read.' };
    return { state: 'loading' };
  }
  const byId = new Map(list.map(m => [m.id, m]));
  const confirmed = readMap()[mapKey(d)];
  if (confirmed && byId.has(confirmed)) return { state: 'ready', model: confirmed, record: byId.get(confirmed), confirmed: true };
  const model = String(d.model || '');
  if (model && byId.has(model)) return { state: 'ready', model, record: byId.get(model), exact: true };
  const candidates = rankOpenRouterCandidates(d, list);
  return { state: 'needs-confirm', candidates, suggested: candidates[0] || null, key: mapKey(d) };
}

export function saveOpenRouterMapping(d, modelId) {
  if (!lines.openrouterModels.some(m => m.id === modelId)) throw new Error('Choose a model from the live OpenRouter list.');
  const map = { ...readMap(), [mapKey(d)]: modelId };
  writeMap(map);
  lines.models = {};
  return modelId;
}

export function clearOpenRouterMapping(d) {
  const map = { ...readMap() };
  delete map[mapKey(d)];
  writeMap(map);
  lines.models = {};
}

function relayReady(provider) {
  return !!lines.relay?.providers?.[provider]?.ready;
}

// In the local relay, a resident with via "opencode" uses the relay's OpenCode route.
function relayProviderFor(d) {
  return d.via === 'opencode' && relayReady('opencode') ? 'opencode' : d.provider;
}

function notConnected(provider) {
  if (provider === 'meta') {
    const m = messageFor('meta_not_connected');
    return { ok: false, code: 'meta_not_connected', text: m.text, button: m.button, provider: 'Meta' };
  }
  if (provider === 'deepseek') {
    const m = messageFor('deepseek_not_connected');
    return { ok: false, code: 'deepseek_not_connected', text: m.text, button: m.button, provider: 'DeepSeek' };
  }
  if (provider === 'qwen') {
    const m = messageFor('qwen_not_connected');
    return { ok: false, code: 'qwen_not_connected', text: m.text, button: m.button, provider: 'Qwen' };
  }
  if (provider === 'llama') {
    const m = messageFor('llama_not_connected');
    return { ok: false, code: 'llama_not_connected', text: m.text, button: m.button, provider: 'Llama' };
  }
  const m = messageFor('not_connected');
  return { ok: false, code: 'not_connected', text: m.text, button: m.button };
}

export const BASIC_RUN_ROUTE = { provider: 'deepseek', model: 'deepseek-flash', fallbackProvider: 'ollama', fallbackModel: 'llama3.2' };

export function getBasicRun() { return !!lines.basicRun; }
export function setBasicRun(on) {
  lines.basicRun = !!on;
  try { localStorage.setItem('phalanstere.basicRun', lines.basicRun ? '1' : '0'); } catch {}
  notifySpend();
  return lines.basicRun;
}
try { lines.basicRun = localStorage.getItem('phalanstere.basicRun') === '1'; } catch {}

export function route(p) {
  const d = typeof p === 'string' ? { provider: p } : (p || {});
  const provider = d.provider;
  if (lines.basicRun) {
    // Basic Run overrides every resident (including Muse/Clio and Zordon) onto cheapest/free routes.
    // No silent fallback to Meta Muse or any premier tier.
    if (lines.relay?.providers?.[BASIC_RUN_ROUTE.provider]?.ready) {
      return { ok: true, via: 'relay', provider: BASIC_RUN_ROUTE.provider, model: BASIC_RUN_ROUTE.model, basicRun: true, text: `Basic Run — ${BASIC_RUN_ROUTE.provider}/${BASIC_RUN_ROUTE.model} (cheapest)` };
    }
    if (accounts.deepseek?.status?.()?.connected) {
      return { ok: true, via: 'account', account: 'deepseek', model: BASIC_RUN_ROUTE.model, basicRun: true, text: `Basic Run — DeepSeek ${BASIC_RUN_ROUTE.model} (browser account)` };
    }
    if (lines.relay?.providers?.[BASIC_RUN_ROUTE.fallbackProvider]?.ready) {
      return { ok: true, via: 'relay', provider: BASIC_RUN_ROUTE.fallbackProvider, model: BASIC_RUN_ROUTE.fallbackModel, basicRun: true, text: `Basic Run — local ${BASIC_RUN_ROUTE.fallbackProvider}/${BASIC_RUN_ROUTE.fallbackModel} (free)` };
    }
    return { ok: false, code: 'basic_run_unavailable', text: 'Basic Run needs the local relay with DeepSeek or Ollama, or a connected DeepSeek browser account. No paid frontier fallback.' };
  }
  if (relayReady(relayProviderFor(d))) return { ok: true, via: 'relay', provider: relayProviderFor(d), text: 'Connected through your relay' };
  if (provider === 'anthropic' && lines.sample) return { ok: true, via: 'page', text: 'Answers through this page, using your Claude account' };

  // OpenCode is local-only while browser access and permission are unconfirmed.
  if ((provider === 'opencode' || d.via === 'opencode') && !opencode.browserAvailable) {
    return {
      ok: false, code: 'opencode_local_only',
      text: 'OpenCode is available in the local version only. Run local/phalanstere.py from the repository to use your OpenCode key.',
      link: REPO_URL,
    };
  }
  if (provider === 'ollama' || provider === 'beam') {
    return {
      ok: false, code: 'local_only',
      text: 'Ollama works only through the local relay. Start it from the repository to use models on your computer.',
      link: REPO_URL,
    };
  }
  if (provider === 'custom' || d.via === 'direct') {
    return {
      ok: false, code: 'local_only',
      text: 'Custom endpoints and direct provider keys work only through the local relay. Start it from the repository.',
      link: REPO_URL,
    };
  }

  for (const acc of browserAccounts) {
    if (d.via && d.via !== acc.id) continue;
    const st = acc.status();
    if (!st.connected) continue;
    if (acc.id === 'openrouter') {
      const m = openRouterMapping(d);
      if (m.state === 'ready') return { ok: true, via: 'account', account: 'openrouter', model: m.model, text: `Connected through your OpenRouter account (${m.model})` };
      if (m.state === 'loading') return { ok: false, code: 'loading', pending: true, account: 'openrouter', text: 'Reading the OpenRouter model list…' };
      if (m.state === 'error') return { ok: false, code: 'model_list_failed', account: 'openrouter', text: `Could not read the OpenRouter model list: ${m.error}` };
      return { ok: false, code: 'model_not_mapped', account: 'openrouter', text: `OpenRouter is connected. Confirm which live OpenRouter model ${d.name || 'this resident'} should use below.` };
    }
    if (acc.id === 'meta') {
      // Direct Meta provider — only for provider meta (or muse-* models)
      if (provider !== 'meta' && !String(d.model || '').toLowerCase().includes('muse-')) {
        // not a Meta resident, skip this account
      } else {
        if (!d.model) {
          const def = PROVIDERS.meta?.model;
          if (def) return { ok: true, via: 'account', account: 'meta', model: def, text: `Connected through your Meta account (${def})` };
        }
        return { ok: true, via: 'account', account: 'meta', model: d.model || PROVIDERS.meta?.model || 'muse-spark-1.1', text: `Connected through your Meta account (${d.model || PROVIDERS.meta?.model || 'muse-spark-1.1'})` };
      }
    }
    if (acc.id === 'deepseek') {
      if (provider !== 'deepseek' && !String(d.model || '').toLowerCase().includes('deepseek')) {
        // not DeepSeek
      } else {
        if (!d.model) {
          const def = PROVIDERS.deepseek?.model;
          if (def) return { ok: true, via: 'account', account: 'deepseek', model: def, text: `Connected through your DeepSeek account (${def})` };
        }
        return { ok: true, via: 'account', account: 'deepseek', model: d.model || PROVIDERS.deepseek?.model || 'deepseek-chat', text: `Connected through your DeepSeek account (${d.model || PROVIDERS.deepseek?.model || 'deepseek-chat'})` };
      }
    }
    if (acc.id === 'qwen') {
      if (provider !== 'qwen' && !String(d.model || '').toLowerCase().includes('qwen')) {
        // not Qwen
      } else {
        if (!d.model) {
          const def = PROVIDERS.qwen?.model;
          if (def) return { ok: true, via: 'account', account: 'qwen', model: def, text: `Connected through your Qwen account (${def})` };
        }
        return { ok: true, via: 'account', account: 'qwen', model: d.model || PROVIDERS.qwen?.model || 'qwen2.5-72b-instruct', text: `Connected through your Qwen account (${d.model || PROVIDERS.qwen?.model || 'qwen2.5-72b-instruct'})` };
      }
    }
    if (acc.id === 'llama') {
      if (provider !== 'llama' && !String(d.model || '').toLowerCase().includes('llama')) {
        // not Llama
      } else {
        if (!d.model) {
          const def = PROVIDERS.llama?.model;
          if (def) return { ok: true, via: 'account', account: 'llama', model: def, text: `Connected through your Llama account (${def})` };
        }
        return { ok: true, via: 'account', account: 'llama', model: d.model || PROVIDERS.llama?.model || 'llama-3.3-70b-instruct', text: `Connected through your Llama account (${d.model || PROVIDERS.llama?.model || 'llama-3.3-70b-instruct'})` };
      }
    }
    if (acc.id === 'opencode') {
      if (!d.model) return { ok: false, code: 'model_not_mapped', account: 'opencode', text: 'Choose an OpenCode paid model for this resident.' };
      return { ok: true, via: 'account', account: 'opencode', model: d.model, text: `Connected through your OpenCode account (${d.model})` };
    }
  }
  return notConnected(provider);
}

async function ensureOpenRouterModels() {
  if (lines.openrouterModels.length) return lines.openrouterModels;
  try {
    lines.openrouterModels = await openrouter.models();
    lines.openrouterModelsError = null;
    notify();
    return lines.openrouterModels;
  } catch (e) {
    lines.openrouterModelsError = e;
    lines.notice = lines.notice || messageFor(e);
    notify();
    throw e;
  }
}

export async function models(p) {
  if (lines.relay?.providers?.[p]?.ready) {
    if (!lines.models[p]) lines.models[p] = fetch('api/models?provider=' + p).then(r => r.json()).then(j => j.models?.length ? j.models : PROVIDERS[p].models).catch(() => PROVIDERS[p].models);
    return lines.models[p];
  }
  if (openrouter.status().connected) {
    try {
      const list = lines.openrouterModels.length ? lines.openrouterModels : await ensureOpenRouterModels();
      if (p === 'openrouter') return list.map(m => m.id);
      const prefix = OR_PREFIX[p];
      if (prefix) {
        const ids = list.filter(m => m.id.startsWith(prefix + '/')).map(m => m.id);
        if (ids.length) return ids;
      }
    } catch { /* fall back to the static list */ }
  }
  if (p === 'meta') {
    if (meta.status().connected) { try { const list = await meta.models(); return list.map(m => m.id); } catch { /* fall through */ } }
    return PROVIDERS[p]?.models || [];
  }
  if (p === 'deepseek') {
    if (deepseek.status().connected) { try { const list = await deepseek.models(); return list.map(m => m.id); } catch { /* fall through */ } }
    return PROVIDERS[p]?.models || [];
  }
  if (p === 'qwen') {
    if (qwen.status().connected) { try { const list = await qwen.models(); return list.map(m => m.id); } catch { /* fall through */ } }
    return PROVIDERS[p]?.models || [];
  }
  if (p === 'llama') {
    if (llama.status().connected) { try { const list = await llama.models(); return list.map(m => m.id); } catch { /* fall through */ } }
    return PROVIDERS[p]?.models || [];
  }
  if (p === 'opencode' && opencode.browserAvailable && opencode.status().connected) {
    try { const list = await opencode.models(); opencodeModelsCache = list; return list.map(m => m.id); } catch { /* fall through */ }
  }
  return PROVIDERS[p]?.models || [];
}

/* ---------- asking ---------- */

function estimateTokens(text) { return Math.max(1, Math.ceil(String(text || '').length / 4)); }

const MUSE_RATES = { // USD per 1M tokens, estimate per docs/cost-control.md
  'muse-spark-1.1': { promptPerM: 1.25, cachedPromptPerM: 0.15, completionPerM: 4.25, label: 'Muse Spark estimate' },
};

export function isExplicitFreeRoute(model, provider = '') {
  const m = String(model || '').toLowerCase().trim();
  const p = String(provider || '').toLowerCase().trim();
  return p === 'ollama' || m.startsWith('ollama/') || m.includes('big-pickle') || m.includes(':free') || /(?:^|[-_/])free$/.test(m);
}

function pricingFor(account, model, provider = '') {
  if (isExplicitFreeRoute(model, provider)) {
    return { promptPerM: 0, cachedPromptPerM: 0, completionPerM: 0, estimated: false, free: true, label: 'Free route' };
  }
  let rec = null;
  if (account === 'openrouter') rec = lines.openrouterModels.find(m => m.id === model) || null;
  if (account === 'opencode') rec = opencodeModelsCache.find(m => m.id === model) || null;
  if ((!rec || rec.promptPerM == null || rec.completionPerM == null) && (account === 'meta' || String(model||'').startsWith('muse-'))) {
    const muse = MUSE_RATES[model] || MUSE_RATES['muse-spark-1.1'];
    return { promptPerM: muse.promptPerM, cachedPromptPerM: muse.cachedPromptPerM, completionPerM: muse.completionPerM, estimated: true, label: muse.label };
  }
  if (lines.basicRun || String(model||'').toLowerCase().includes('deepseek') || String(model||'').toLowerCase().includes('muse-spark-1.1') === false && String(model||'').toLowerCase().includes('flash')) {
    return { promptPerM: 0.28, cachedPromptPerM: 0.028, completionPerM: 1.10, estimated: true, label: 'DeepSeek cheap estimate' };
  }
  if (!rec || rec.promptPerM == null || rec.completionPerM == null) return null;
  return { promptPerM: rec.promptPerM, completionPerM: rec.completionPerM, cachedPromptPerM: rec.cachedPromptPerM ?? 0, estimated: false };
}

function recordUsage(agent, r, out, messages, system) {
  let micros = 0, known = false;
  let inputTokens = Number.isFinite(out.inputTokens) ? out.inputTokens : null;
  let outputTokens = Number.isFinite(out.outputTokens) ? out.outputTokens : null;
  let reasoningTokens = Number.isFinite(out.reasoningTokens) ? out.reasoningTokens : null;
  let cachedInputTokens = Number.isFinite(out.cachedInputTokens) ? out.cachedInputTokens : (Number.isFinite(out.inputTokensDetails?.cached_tokens) ? out.inputTokensDetails.cached_tokens : null);
  let estimated = false;
  const routedProvider = r.basicRun ? r.provider : (r.provider || agent.data.provider);
  const routedModel = r.model || agent.data.model;
  if (Number.isFinite(out.costUsd)) {
    micros = Math.round(out.costUsd * 1e6); known = true;
  } else {
    const price = r.free
      ? { promptPerM: 0, cachedPromptPerM: 0, completionPerM: 0, estimated: false, free: true, label: 'Free celebration route' }
      : pricingFor(r.account, routedModel, routedProvider);
    if (price) {
      const chars = (system?.length || 0) + (messages || []).reduce((s, m) => s + String(m.content || '').length, 0);
      const inp = inputTokens ?? estimateTokens(' '.repeat(chars));
      const outp = outputTokens ?? estimateTokens(out.text || '');
      const cached = Math.max(0, Math.min(inp, cachedInputTokens ?? 0));
      if (inputTokens == null) inputTokens = inp;
      if (outputTokens == null) outputTokens = outp;
      if (cachedInputTokens == null && out.cachedInputTokens == null) cachedInputTokens = cached;
      const billableInp = Math.max(0, inp - cached);
      micros = Math.round(billableInp * price.promptPerM + cached * (price.cachedPromptPerM ?? price.promptPerM) + outp * price.completionPerM);
      known = true;
      estimated = !!price.estimated;
    }
  }
  const rec = { at: Date.now(), agentId: agent.data.id, name: agent.data.name || agent.data.id, provider: routedProvider, model: routedModel, via: r.via, account: r.account, basicRun: !!r.basicRun, micros, known, estimated, inputTokens, outputTokens, reasoningTokens, cachedInputTokens };
  lines.calls++;
  lines.spendMicros += micros;
  if (!known) lines.unpriced = (lines.unpriced || 0) + 1;
  lines.lastUsed[agent.data.id] = rec;
  lines.log = (lines.log || []).concat([rec]).slice(-200);
  try { console.info('[phalanstere cost]', rec.name, rec.model, known ? ('$' + (micros/1e6).toFixed(6)) : 'n/a', 'in=', inputTokens, 'cached=', cachedInputTokens, 'out=', outputTokens, estimated ? '(estimate)' : ''); } catch {}
  saveCostState();
  notifySpend();
  return known ? micros : 0;
}

export function costSummary(agents = []) {
  const log = lines.log || [];
  const bLog = lines.builderLog || [];
  const now = Date.now();
  const dayAgo = now - 24*3600*1000;
  const monthAgo = now - 30*24*3600*1000;
  const sum = (arr) => arr.reduce((s,r)=>s + (r.known ? (r.micros||0) : 0), 0);
  const byAgent = agents.map(a => {
    const mine = log.filter(r => r.agentId === a.data.id);
    const last = lines.lastUsed[a.data.id];
    return { id: a.data.id, name: a.data.name, provider: a.data.provider, model: a.data.model,
      calls: mine.length, micros: sum(mine), dayMicros: sum(mine.filter(r=>r.at>=dayAgo)), monthMicros: sum(mine.filter(r=>r.at>=monthAgo)),
      inputTokens: mine.reduce((s,r)=>s+(r.inputTokens||0),0), outputTokens: mine.reduce((s,r)=>s+(r.outputTokens||0),0), cachedInputTokens: mine.reduce((s,r)=>s+(r.cachedInputTokens||0),0),
      last };
  }).filter(x => x.calls > 0 || x.last);
  const byProvider = {};
  for (const r of log) {
    const k = r.provider || 'unknown';
    byProvider[k] = byProvider[k] || { provider: k, calls: 0, micros: 0, known: true, dayMicros: 0, monthMicros: 0 };
    byProvider[k].calls += 1;
    if (r.known) { byProvider[k].micros += r.micros; if (r.at>=dayAgo) byProvider[k].dayMicros += r.micros; if (r.at>=monthAgo) byProvider[k].monthMicros += r.micros; }
    else byProvider[k].known = false;
  }
  const builder = {
    calls: bLog.length,
    micros: sum(bLog),
    dayMicros: sum(bLog.filter(r=>r.at>=dayAgo)),
    monthMicros: sum(bLog.filter(r=>r.at>=monthAgo)),
    inputTokens: bLog.reduce((s,r)=>s+(r.inputTokens||0),0),
    outputTokens: bLog.reduce((s,r)=>s+(r.outputTokens||0),0),
    cachedInputTokens: bLog.reduce((s,r)=>s+(r.cachedInputTokens||0),0),
    log: bLog.slice().reverse(),
  };
  return { calls: lines.calls || 0, micros: lines.spendMicros || 0, unpriced: lines.unpriced || 0, dayMicros: sum(log.filter(r=>r.at>=dayAgo)), monthMicros: sum(log.filter(r=>r.at>=monthAgo)), byAgent, byProvider: Object.values(byProvider), log: log.slice().reverse(), builder };
}

// Builder model-tier policy: invite OpenCode only through free/cheap models.
// Residents (Clio/Zordon) are governed by separate ledgers and are NOT affected.
export const DEFAULT_BUILDER_POLICY = {
  allow: [
    'opencode/big-pickle', 'opencode/deepseek-v4.1-flash-free', 'big-pickle', 'deepseek-v4.1-flash-free',
    'deepseek-chat', 'deepseek-flash', 'ollama/', 'qwen/qwen-2.5-72b-instruct',
    'z-ai/', 'minimax/minimax-m4', 'minimax/m4',
  ],
  block: [
    'meta/muse-spark-1.1', 'muse-spark-1.1', 'anthropic/', 'openai/gpt-', 'google/gemini-',
    'xai/grok-', 'perplexity/', 'cohere/', 'mistral/', 'deepseek-reasoner',
  ],
  maxCallUsd: 0.05,    // manual/imported single builder entry ceiling
  maxSessionUsd: 2.00, // full OpenCode session ceiling from the relay
  enforce: true,
  // Builder rows timestamped before this date predate the policy:
  // grandfathered (visible/audited, never a violation). docs/cost-panel-response.md
  policyEffectiveDate: '2027-01-01',
};
const COST_STORE = 'phalanstere.costLedger.v1';
function hasLocalStorage() { try { return typeof localStorage !== 'undefined' && !!localStorage; } catch { return false; } }
function loadCostState() {
  if (!hasLocalStorage()) return;
  try {
    const raw = JSON.parse(localStorage.getItem(COST_STORE) || 'null');
    if (!raw || typeof raw !== 'object') return;
    if (Array.isArray(raw.log)) lines.log = raw.log.slice(-200);
    if (Array.isArray(raw.builderLog)) lines.builderLog = raw.builderLog.slice(-200);
    if (raw.costFlags && typeof raw.costFlags === 'object') lines.costFlags = raw.costFlags;
    if (raw.builderPolicy && typeof raw.builderPolicy === 'object') lines.builderPolicy = raw.builderPolicy;
    lines.spendMicros = (lines.log||[]).reduce((s,r)=>s+(r.known? (r.micros||0):0),0);
    lines.calls = (lines.log||[]).length;
    lines.unpriced = (lines.log||[]).filter(r=>!r.known).length;
    lines.lastUsed = {};
    for (const r of (lines.log||[])) if (r.agentId) lines.lastUsed[r.agentId] = r;
  } catch { /* ignore */ }
}
function saveCostState() {
  if (!hasLocalStorage()) return;
  try {
    localStorage.setItem(COST_STORE, JSON.stringify({
      v: 1,
      log: (lines.log||[]).slice(-200),
      builderLog: (lines.builderLog||[]).slice(-200),
      costFlags: lines.costFlags || {},
      builderPolicy: lines.builderPolicy || null,
    }));
  } catch { /* ignore */ }
}
loadCostState();

export async function syncBuilderDetailFromRelay(days = 2, top = 10) {
  if (!lines.relay) return { available: false };
  try {
    const res = await fetch(`api/builder-usage/detail?days=${encodeURIComponent(days)}&top=${encodeURIComponent(top)}`);
    const j = await res.json().catch(() => null);
    if (!res.ok || !j || !j.available) return { available: false, error: j?.error || 'Detail unavailable' };
    lines.builderDetail = j;
    return j;
  } catch (e) { return { available: false, error: e?.message || 'Detail unavailable' }; }
}

export async function syncBuilderUsageFromRelay(limit = 60) {
  if (!lines.relay) return { available: false, added: 0, entries: [] };
  try {
    const res = await fetch(`api/builder-usage?limit=${encodeURIComponent(limit)}`);
    const j = await res.json().catch(() => null);
    if (!res.ok || !j || !Array.isArray(j.entries)) return { available: false, added: 0, entries: [] };
    const seen = new Set((lines.builderLog || []).map(r => r.id).filter(Boolean));
    (lines.costFlags ||= {}).builderBlockedSessions ||= [];
    const blockedIds = new Set(lines.costFlags.builderBlockedSessions);
    let added = 0, blocked = 0;
    for (const e of j.entries) {
      if (!e || !e.id || seen.has(e.id) || blockedIds.has(e.id)) continue;
      const costUsd = Number.isFinite(+e.costUsd) ? +e.costUsd : null;
      const rec = {
        id: e.id,
        task: e.task,
        model: e.model,
        provider: e.provider || '',
        fromRelay: true,
        inputTokens: e.inputTokens,
        cachedInputTokens: e.cachedInputTokens,
        outputTokens: e.outputTokens,
        reasoningTokens: e.reasoningTokens,
        micros: costUsd != null ? Math.round(costUsd * 1e6) : null,
        estimated: false,
        at: e.at,
        note: e.provider ? `opencode/${e.provider}` : '',
      };
      if (!canRecordBuilderUsage(currentCostCaps(), rec)) {
        blocked++;
        lines.costFlags.builderBlockedSessions = [...blockedIds, e.id].slice(-200);
        blockedIds.add(e.id);
        continue;
      }
      recordBuilderUsage({ ...rec, quiet: true });
      seen.add(e.id);
      added++;
    }
    if (added) notifySpend();
    return { available: true, added, blocked, entries: (lines.builderLog || []).length };
  } catch { return { available: false, added: 0, entries: [] }; }
}

function currentCostCaps() {
  try {
    const raw = JSON.parse(localStorage.getItem('phalanstere.costCaps') || '{}');
    return {
      residentDailyUsd: Number(raw.residentDailyUsd ?? 1.00),
      residentMonthlyUsd: Number(raw.residentMonthlyUsd ?? 5.00),
      builderDailyUsd: Number(raw.builderDailyUsd ?? 2.00),
      builderMonthlyUsd: Number(raw.builderMonthlyUsd ?? 10.00),
    };
  } catch { return { builderDailyUsd: 2, builderMonthlyUsd: 10 }; }
}

export function recordBuilderUsage(entry = {}) {
  const now = Date.now();
  const inputTokens = Number.isFinite(+entry.inputTokens) ? +entry.inputTokens : null;
  const outputTokens = Number.isFinite(+entry.outputTokens) ? +entry.outputTokens : null;
  const cachedInputTokens = Number.isFinite(+entry.cachedInputTokens) ? +entry.cachedInputTokens : 0;
  let micros = Number.isFinite(+entry.micros) ? Math.round(+entry.micros) : null;
  let known = micros != null;
  let estimated = !!entry.estimated;
  if (micros == null && (inputTokens != null || outputTokens != null)) {
    // fallback generic estimate only if explicit rates absent; keep transparent
    const inp = inputTokens || 0, out = outputTokens || 0, cached = Math.min(inp, cachedInputTokens || 0);
    const rateIn = Number.isFinite(+entry.rateInPerM) ? +entry.rateInPerM : 1.25;
    const rateCached = Number.isFinite(+entry.rateCachedPerM) ? +entry.rateCachedPerM : 0.15;
    const rateOut = Number.isFinite(+entry.rateOutPerM) ? +entry.rateOutPerM : 4.25;
    micros = Math.round(Math.max(0, inp-cached)*rateIn + cached*rateCached + Math.max(0,out)*rateOut);
    known = true; estimated = true;
  }
  const rec = {
    id: entry.id ? String(entry.id).slice(0, 120) : null,
    at: Number.isFinite(+entry.at) ? +entry.at : now,
    kind: 'builder',
    source: 'opencode',
    task: String(entry.task || entry.handoff || 'OpenCode task').slice(0, 120),
    model: String(entry.model || '').slice(0, 120),
    provider: String(entry.provider || (String(entry.note || '').match(/opencode\/([a-z0-9_-]+)/i)?.[1] || '')).slice(0, 60),
    fromRelay: !!entry.fromRelay,
    tier: '', violations: [],
    inputTokens, cachedInputTokens, outputTokens,
    reasoningTokens: Number.isFinite(+entry.reasoningTokens) ? +entry.reasoningTokens : null,
    micros: micros ?? 0, known: !!known, estimated: !!estimated,
    note: String(entry.note || '').slice(0, 200),
  };
  const check = builderPolicyCheck(rec);
  rec.tier = check.tier;
  rec.violations = check.reasons;
  rec.prePolicy = !!check.prePolicy;
  rec.grandfathered = !!check.grandfathered;
  rec.approved = entry.approved !== undefined ? !!entry.approved : (check.tier === 'premier' ? !!builderTierApprovalState().approved : false);
  lines.builderLog = (lines.builderLog || []).concat([rec]).slice(-200);
  saveCostState();
  if (!entry.quiet) notifySpend();
  return rec;
}

export function clearBuilderApproval() { (lines.costFlags ||= {}).builderHardCapApprovedAt = null; saveCostState(); notifySpend(); }
export function approveBuilderHardCap() { (lines.costFlags ||= {}).builderHardCapApprovedAt = Date.now(); saveCostState(); notifySpend(); }
export function builderHardCapState(caps) {
  const b = costSummary([]).builder;
  const dayCap = Math.max(0, Number(caps?.builderDailyUsd)||0) * 1e6;
  const monthCap = Math.max(0, Number(caps?.builderMonthlyUsd)||0) * 1e6;
  const over = (dayCap>0 && b.dayMicros >= dayCap) || (monthCap>0 && b.monthMicros >= monthCap);
  const approved = !!lines.costFlags?.builderHardCapApprovedAt;
  return { over, approved, paused: over && !approved, builder: b, dayCap, monthCap };
}

export function ingestBuilderUsagePayload(payload = {}) {
  // Accepts either {entries:[...]} or a single entry object.
  const entries = Array.isArray(payload.entries) ? payload.entries : [payload];
  const caps = payload.caps;
  const out = [];
  for (const e of entries) {
    if (!e || typeof e !== 'object') continue;
    if (!canRecordBuilderUsage(caps, e)) {
      out.push({ ok:false, error: builderHardCapState(caps).paused ? 'builder_hard_cap_paused' : 'builder_model_tier_blocked', reasons: builderPolicyCheck(e).reasons });
      break;
    }
    out.push({ ok:true, rec: recordBuilderUsage(e) });
  }
  return out;
}

export function getBuilderPolicy() {
  return { ...DEFAULT_BUILDER_POLICY, ...(lines.builderPolicy || {}),
    policyEffectiveDate: /^\d{4}-\d{2}-\d{2}$/.test(String(lines.builderPolicy?.policyEffectiveDate || '')) ? lines.builderPolicy.policyEffectiveDate : DEFAULT_BUILDER_POLICY.policyEffectiveDate,
    allow: Array.isArray(lines.builderPolicy?.allow) ? lines.builderPolicy.allow : DEFAULT_BUILDER_POLICY.allow,
    block: Array.isArray(lines.builderPolicy?.block) ? lines.builderPolicy.block : DEFAULT_BUILDER_POLICY.block };
}
export function setBuilderPolicy(patch = {}) {
  const cur = getBuilderPolicy();
  const next = {
    allow: Array.isArray(patch.allow) ? patch.allow : cur.allow,
    block: Array.isArray(patch.block) ? patch.block : cur.block,
    maxCallUsd: Number.isFinite(+patch.maxCallUsd) ? Math.max(0, +patch.maxCallUsd) : cur.maxCallUsd,
    maxSessionUsd: Number.isFinite(+patch.maxSessionUsd) ? Math.max(0, +patch.maxSessionUsd) : cur.maxSessionUsd,
    enforce: patch.enforce === undefined ? cur.enforce : !!patch.enforce,
    policyEffectiveDate: /^\d{4}-\d{2}-\d{2}$/.test(String(patch.policyEffectiveDate || '')) ? patch.policyEffectiveDate : cur.policyEffectiveDate,
  };
  lines.builderPolicy = next;
  saveCostState();
  return next;
}
export function builderModelTier(model, provider = '', policy = getBuilderPolicy()) {
  const key = `${provider || ''}/${model || ''}`.toLowerCase();
  const name = String(model || '').toLowerCase();
  const match = list => (list || []).some(x => {
    const needle = String(x || '').toLowerCase().trim();
    return needle && (key.includes(needle) || name.includes(needle));
  });
  if (match(policy.block)) return 'premier';
  if (match(policy.allow)) return 'cheap';
  return 'unlisted';
}
export function builderPolicyEffectiveMs(policy = getBuilderPolicy()) {
  const ms = Date.parse(`${String(policy?.policyEffectiveDate || DEFAULT_BUILDER_POLICY.policyEffectiveDate)}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : Date.parse(`${DEFAULT_BUILDER_POLICY.policyEffectiveDate}T00:00:00Z`);
}
export function isBuilderPrePolicy(entry = {}, policy = getBuilderPolicy()) {
  const at = Number(entry?.at);
  return Number.isFinite(at) && at < builderPolicyEffectiveMs(policy);
}
export function builderPolicyCheck(entry = {}, policy = getBuilderPolicy()) {
  const model = entry.model || '';
  const provider = entry.provider || (String(entry.note || '').match(/opencode\/([a-z0-9_-]+)/i)?.[1] || '');
  const tier = builderModelTier(model, provider, policy);
  const usd = Math.max(0, (Number(entry.micros) || 0)) / 1e6;
  const ceiling = entry.fromRelay ? policy.maxSessionUsd : policy.maxCallUsd;
  const reasons = [];
  if (tier === 'premier') reasons.push('premier_model');
  if (tier === 'unlisted') reasons.push('unlisted_model');
  if (ceiling > 0 && usd > ceiling) reasons.push('over_cost_ceiling');
  const prePolicy = isBuilderPrePolicy(entry, policy);
  if (prePolicy) reasons.length = 0; // grandfathered: audited/capitalized, never a violation or a block
  return { tier, usd, ceiling, reasons, violation: reasons.length > 0, prePolicy, grandfathered: prePolicy };
}
export function builderTierApprovalState() {
  return { approved: !!lines.costFlags?.builderTierApprovedAt };
}
export function approveBuilderTier() { (lines.costFlags ||= {}).builderTierApprovedAt = Date.now(); (lines.costFlags ||= {}).builderBlockedSessions = []; saveCostState(); notifySpend(); }
export function clearBuilderTierApproval() { (lines.costFlags ||= {}).builderTierApprovedAt = null; saveCostState(); notifySpend(); }
export function canRecordBuilderUsage(caps, entry = null) {
  const st = builderHardCapState(caps);
  if (st.paused) return false;
  const policy = getBuilderPolicy();
  if (entry && policy.enforce && builderPolicyCheck(entry, policy).violation && !builderTierApprovalState().approved) return false;
  return true;
}

export async function ask(agent, history, onText, signal, opts = {}) {
  const d = agent.data;
  const system = `You are ${d.name}.${d.role ? ' ' + d.role : ''}`;
  const messages = history.filter(m => m.role !== 'note').map(({ role, content }) => ({ role, content: String(content) }));
  // An explicit route override (e.g. a free-tier celebration route) is used as-is;
  // there is never a silent fallback to a paid provider.
  let r = opts?.route && opts.route.ok ? opts.route : route(d);
  if (!opts?.route && !r.ok && (r.code === 'loading' || r.code === 'model_list_failed')) {
    try { await ensureOpenRouterModels(); } catch { /* handled by route below */ }
    r = route(d);
  }
  if (!r.ok) {
    if (r.button) throw new LineError(r.code, {});
    throw new Error(r.text);
  }
  if (r.via === 'page') {
    const m = messages.map(x => ({ ...x })); while (m.length && m[0].role !== 'user') m.shift(); m[0].content = `${system}\n\n${m[0].content}`;
    const out = await lines.sample(m, { model: d.model, modelTier: 'default', cache: false, signal, onText: x => onText?.(x.text) }); return { text: out.text, model: out.modelApplied === false ? 'Claude (page default)' : d.model };
  }
  if (r.via === 'relay') {
    const res = await fetch('api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal, body: JSON.stringify({ provider: r.provider || d.provider, model: r.model || d.model, system, messages, temperature: d.temperature }) });
    const j = await res.json().catch(() => ({ error: `The relay answered with status ${res.status}.` })); if (!res.ok || j.error) throw new Error(j.error || `Status ${res.status}`);
    const u = j.usage || {};
    recordUsage(agent, r, { text: j.text, inputTokens: u.prompt_tokens, outputTokens: u.completion_tokens, reasoningTokens: u.reasoning_tokens ?? u.completion_tokens_details?.reasoning_tokens ?? null, cachedInputTokens: u.cached_tokens, costUsd: j.costUsd }, messages, system);
    return j;
  }
  const acc = accounts[r.account];
  if (!acc) throw new Error('That account is not available.');
  let out;
  try {
    out = await acc.send({
      model: r.model, system, messages, signal, temperature: d.temperature,
      onText: onText ? t => onText(t) : undefined,
    });
  } catch (e) {
    // A rejected key is forgotten by the account; repaint everything that showed it as connected.
    if (e?.code === 'key_rejected') notify();
    throw e;
  }
  const costMicros = recordUsage(agent, r, out, messages, system);
  return { text: out.text, model: r.model, inputTokens: out.inputTokens ?? null, outputTokens: out.outputTokens ?? null, costMicros, account: r.account };
}

/* ---------- cost estimates (F5) ---------- */

export function formatUSD(micros) {
  const usd = Math.max(0, Number(micros) || 0) / 1e6;
  if (usd === 0) return '$0.00';
  if (usd < 0.01) return '$' + usd.toFixed(4);
  if (usd < 1) return '$' + usd.toFixed(3);
  return '$' + usd.toFixed(2);
}

// Estimated cost of one call. historyOrText is an array of messages or a string.
export function estimateCall(agentOrData, historyOrText, outputTokens = 400) {
  const d = agentOrData?.data || agentOrData || {};
  if (lines.basicRun) {
    // Basic Run: DeepSeek cheap estimate; no frontier fallback
    const inp = estimateTokens(' '.repeat((d.name || '').length + 10));
    const micros = Math.round(inp * 0.28); // DeepSeek deepseek-flash ~$0.28/M prompt
    return { micros, known: true, local: true, inputTokens: inp, outputTokens: 0 };
  }
  const r = route(d);
  if (!r.ok) return { micros: 0, known: false, local: false };
  if (r.via === 'relay' || r.via === 'page') return { micros: 0, known: false, local: true };
  const system = `You are ${d.name || ''}.${d.role ? ' ' + d.role : ''}`;
  let chars = system.length;
  if (Array.isArray(historyOrText)) for (const m of historyOrText) { if (m && m.role !== 'note') chars += String(m.content || '').length; }
  else chars += String(historyOrText || '').length;
  const price = pricingFor(r.account, r.model);
  if (!price) return { micros: 0, known: false, local: false };
  const inputTokens = estimateTokens(' '.repeat(chars));
  const micros = Math.round(inputTokens * price.promptPerM + outputTokens * price.completionPerM);
  return { micros, known: true, local: false, inputTokens, outputTokens };
}

export function groupEstimate(parts) {
  const micros = parts.reduce((s, p) => s + (p.known ? p.micros : 0), 0);
  const known = parts.length > 0 && parts.every(p => p.known);
  const local = parts.some(p => p.local);
  const unknown = parts.some(p => !p.known && !p.local);
  return { micros, known, local, unknown };
}

/* ---------- presets ---------- */

const local = {
  all() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } },
  put(l) { try { localStorage.setItem(KEY, JSON.stringify(l)); return true; } catch { return false; } },
};
const slug = n => n.trim().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'house';
export const presetHome = () => lines.relay ? 'in the presets folder beside local/phalanstere.py' : lines.db ? 'with this page' : 'in this browser';
export async function listPresets() {
  let far = []; if (lines.relay) far = (await (await fetch('api/presets')).json()).presets; else if (lines.db) far = (await lines.db.collection('presets').get()).docs.map(s => ({ id: s.id, name: s.data().name, config: s.data().config, at: 'page' }));
  const seen = new Set(far.map(p => p.id)); return [...far, ...local.all().filter(p => !seen.has(p.id)).map(p => ({ ...p, at: 'browser' }))].sort((a, b) => a.name.localeCompare(b.name));
}
export async function savePreset(name, config) {
  const p = { id: slug(name), name: name.trim().slice(0, 60), config: JSON.parse(JSON.stringify(config)) };
  try { if (lines.relay) { const r = await fetch('api/presets/' + p.id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) }); if (!r.ok) throw 0; return 'Saved ' + presetHome(); } if (lines.db) { await lines.db.doc('presets/' + p.id).set({ name: p.name, config: p.config }); return 'Saved with this page'; } } catch { /* fall back to the browser */ }
  if (!local.put([...local.all().filter(q => q.id !== p.id), p])) throw new Error('This browser blocked saving. Use Copy or Download instead.'); return 'Saved in this browser';
}
export async function deletePreset(p) { if (p.at === 'browser') return local.put(local.all().filter(q => q.id !== p.id)); if (lines.relay) { const r = await fetch('api/presets/' + p.id, { method: 'DELETE' }); if (!r.ok) throw new Error('The relay could not delete it.'); } else await lines.db.doc('presets/' + p.id).delete(); }
export async function download(name, text) {
  if (lines.downloads) return lines.downloads.save({ filename: name, data: new Blob([text], { type: 'application/json' }) });
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
