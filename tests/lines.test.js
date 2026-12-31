import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryStorage, jsonResponse, sseResponse, sse } from './helpers.js';

const or = await import('../public/js/accounts/openrouter.js');
const oc = await import('../public/js/accounts/opencode.js');
const L = await import('../public/js/lines.js');
const { normalize, expandAgents } = await import('../public/js/config.js');
const { messageFor, LineError } = await import('../public/js/messages.js');

const KEY = 'sk-or-v1-test-key-not-real';
const API = 'https://openrouter.ai/api/v1';
const LIVE_MODELS = [
  { id: 'anthropic/claude-opus-5-6', name: 'Anthropic: Claude Opus 5.6', pricing: { prompt: '0.000004', completion: '0.00002' } },
  { id: 'anthropic/claude-haiku-5-5', name: 'Anthropic: Claude Haiku 5.5', pricing: { prompt: '0.0000001', completion: '0.0000005' } },
  { id: 'openai/gpt-6.2-sol', name: 'OpenAI: GPT-6.2 Sol', pricing: { prompt: '0.000001', completion: '0.000004' } },
  { id: 'x-ai/grok-4.7', name: 'xAI: Grok 4.7', pricing: { prompt: '0.000002', completion: '0.00001' } },
  { id: 'acme/mystery', name: 'Acme Mystery', pricing: {} },
  { id: 'acme/free', name: 'Acme Free', pricing: { prompt: '0', completion: '0' } },
];

// Configure a connected OpenRouter account with mocked network, storage and page globals.
async function connected({ models = LIVE_MODELS, chat, keyInfo = { limit: 10, limit_remaining: 9.25, usage: 0.75 } } = {}) {
  const session = memoryStorage(), local = memoryStorage();
  globalThis.localStorage = local;
  globalThis.sessionStorage = session;
  const calls = [];
  const fetchMock = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
    if (u === API + '/key') return jsonResponse({ data: keyInfo });
    if (u === API + '/models') return jsonResponse({ data: models });
    if (u === API + '/chat/completions') {
      if (chat) return chat(init, calls);
      return sseResponse(sse([{ choices: [{ delta: { content: 'Hi' } }] }, { choices: [], usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.00005 } }, '[DONE]']));
    }
    throw new Error('unexpected URL ' + u);
  };
  session.setItem('phalanstere.openrouter.key.v1', KEY);
  or.configure({
    fetch: fetchMock, session, local, apiBase: API,
    location: { href: 'https://house.example/', origin: 'https://house.example', pathname: '/' },
    history: { replaceState() {} }, navigate() {},
  });
  L.resetStateForTests();
  const events = { change: 0, spend: 0 };
  await L.connect(() => { events.change++; }, () => { events.spend++; });
  return { session, local, calls, events, fetchMock };
}

function agentOf(raw) {
  const { config } = normalize({ agents: [raw] });
  const flat = expandAgents(config)[0];
  return { data: flat, messages: [] };
}

test('without a relay or account, route() explains what is closed and offers a way forward', async () => {
  globalThis.localStorage = memoryStorage();
  L.resetStateForTests();
  const r = L.route('anthropic');
  assert.equal(r.ok, false);
  assert.equal(r.code, 'not_connected');
  assert.equal(r.text, messageFor('not_connected').text);
  assert.equal(r.button.label, 'Connect OpenRouter');
  for (const p of ['openrouter', 'openai']) assert.equal(L.route(p).code, 'not_connected');
  const oc = L.route('opencode');
  assert.equal(oc.code, 'opencode_local_only');
  assert.match(oc.text, /local version only/);
  assert.match(oc.link, /^https:\/\/github\.com\//);
  assert.equal(L.route({ provider: 'anthropic', via: 'opencode' }).code, 'opencode_local_only');
  assert.equal(L.route('ollama').code, 'local_only');
  assert.equal(L.route('custom').code, 'local_only');
  assert.equal(L.route({ provider: 'openai', via: 'direct' }).code, 'local_only');
  await assert.rejects(() => L.ask(agentOf({ provider: 'anthropic', model: 'claude-opus-5-6' }), [{ role: 'user', content: 'hi' }]), e => e instanceof LineError && e.code === 'not_connected');
});

test('route() prefers the local relay when it is running, and the OpenCode browser path stays closed', async () => {
  globalThis.localStorage = memoryStorage();
  L.resetStateForTests();
  assert.equal(or.browserAvailable, true);
  assert.equal(oc.browserAvailable, false);
  assert.deepEqual(L.browserAccounts.map(a => a.id), ['meta', 'deepseek', 'qwen', 'llama', 'openrouter']);
  assert.deepEqual(L.localOnlyAccounts.map(a => a.id), ['opencode']);
  L.lines.relay = { app: 'phalanstere', providers: { openrouter: { ready: true }, opencode: { ready: true }, anthropic: { ready: false } } };
  assert.deepEqual(L.route('openrouter'), { ok: true, via: 'relay', provider: 'openrouter', text: 'Connected through your relay' });
  assert.equal(L.route('opencode').ok, true);
  assert.equal(L.route('opencode').via, 'relay');
  // a resident marked via opencode uses the relay's OpenCode route
  const viaOc = L.route({ provider: 'anthropic', model: 'claude-opus-5-6', via: 'opencode', name: 'A' });
  assert.equal(viaOc.ok, true);
  assert.equal(viaOc.provider, 'opencode');
  assert.equal(L.route('anthropic').ok, false);
  L.lines.relay.providers.anthropic.ready = true;
  assert.equal(L.route('anthropic').via, 'relay');
  // the page-supplied Claude path still works when present
  L.lines.relay = null;
  L.lines.sample = async () => ({ text: 'from the page' });
  assert.equal(L.route('anthropic').via, 'page');
  L.lines.sample = null;
});

test('connecting the account surfaces credit and the live model list, and maps residents only after confirmation', async () => {
  const { calls, events } = await connected();
  assert.equal(L.lines.accounts.openrouter.connected, true);
  assert.equal(L.lines.accounts.openrouter.creditLeft, 9.25);
  assert.equal(L.lines.accounts.openrouter.limit, 10);
  assert.equal(L.lines.openrouterModels.length, LIVE_MODELS.length);
  assert.ok(calls.some(c => c.url === API + '/key' && c.headers.Authorization === `Bearer ${KEY}`));
  assert.ok(calls.some(c => c.url === API + '/models'));
  assert.ok(events.change > 0);

  // a resident configured with the literal live OpenRouter id is ready at once
  const literal = agentOf({ name: 'Atlas', provider: 'openrouter', model: 'anthropic/claude-opus-5-6' });
  const rl = L.route(literal.data);
  assert.equal(rl.ok, true);
  assert.equal(rl.via, 'account');
  assert.equal(rl.account, 'openrouter');
  assert.equal(rl.model, 'anthropic/claude-opus-5-6');

  // a resident written for a direct provider is never mapped by guess
  const ada = agentOf({ name: 'Ada', provider: 'anthropic', model: 'claude-opus-5-6', role: 'Poet' });
  const before = L.route(ada.data);
  assert.equal(before.ok, false);
  assert.equal(before.code, 'model_not_mapped');
  assert.equal(before.account, 'openrouter');
  assert.match(before.text, /Confirm which live OpenRouter model Ada/);
  const m = L.openRouterMapping(ada.data);
  assert.equal(m.state, 'needs-confirm');
  assert.equal(m.candidates[0].id, 'anthropic/claude-opus-5-6', 'the closest live candidate is suggested first, not assumed');
  assert.equal(m.suggested.id, 'anthropic/claude-opus-5-6');

  // confirmation saves the chosen live model and only an id from the live list is accepted
  assert.throws(() => L.saveOpenRouterMapping(ada.data, 'anthropic/claude-made-up'), /live OpenRouter list/);
  L.saveOpenRouterMapping(ada.data, 'anthropic/claude-haiku-5-5');
  const after = L.route(ada.data);
  assert.equal(after.ok, true);
  assert.equal(after.model, 'anthropic/claude-haiku-5-5');
  assert.equal(L.openRouterMapping(ada.data).state, 'ready');
  assert.equal(L.openRouterMapping(ada.data).confirmed, true);

  // the confirmation lives in localStorage under a non-secret key and survives a new session
  const local = globalThis.localStorage;
  const saved = JSON.parse(local.getItem('phalanstere.openrouter.models.v1'));
  assert.equal(saved['anthropic|claude-opus-5-6'], 'anthropic/claude-haiku-5-5');
  assert.equal(local.getItem('phalanstere.openrouter.models.v1').includes(KEY), false);
  or.configure({ fetch: async (u) => u.endsWith('/key') ? jsonResponse({ data: {} }) : jsonResponse({ data: LIVE_MODELS }), apiBase: API, session: memoryStorage(), local, location: { href: 'https://house.example/', origin: 'https://house.example', pathname: '/' }, history: { replaceState() {} }, navigate() {} });
  const session = memoryStorage(); session.setItem('phalanstere.openrouter.key.v1', KEY);
  or.configure({ fetch: async (u) => u.endsWith('/key') ? jsonResponse({ data: {} }) : jsonResponse({ data: LIVE_MODELS }), apiBase: API, session, local, location: { href: 'https://house.example/', origin: 'https://house.example', pathname: '/' }, history: { replaceState() {} }, navigate() {} });
  L.resetStateForTests(); await L.refreshAccount('openrouter');
  assert.equal(L.route(ada.data).model, 'anthropic/claude-haiku-5-5');

  L.clearOpenRouterMapping(ada.data);
  assert.equal(L.route(ada.data).code, 'model_not_mapped');
});

test('via decides which account may answer; an openrouter resident never leaks to a closed one', async () => {
  await connected();
  const viaOc = agentOf({ name: 'Quill', provider: 'anthropic', model: 'claude-opus-5-6', via: 'opencode' });
  assert.equal(L.route(viaOc.data).code, 'opencode_local_only');
  const viaDirect = agentOf({ name: 'Ada', provider: 'openai', model: 'gpt-6.2-sol', via: 'direct' });
  assert.equal(L.route(viaDirect.data).code, 'local_only');
  const viaOpenrouter = agentOf({ name: 'Atlas', provider: 'openai', model: 'gpt-6.2-sol', via: 'openrouter' });
  assert.equal(L.route(viaOpenrouter.data).code, 'model_not_mapped');
  const openrouter = agentOf({ name: 'Orbit', provider: 'openrouter', model: 'openai/gpt-6.2-sol' });
  const r = L.route(openrouter.data);
  assert.equal(r.ok, true);
  assert.equal(r.model, 'openai/gpt-6.2-sol');
});

test('OpenCode cannot be connected from the public page and stores no key', async () => {
  globalThis.localStorage = memoryStorage();
  globalThis.sessionStorage = memoryStorage();
  L.resetStateForTests();
  await L.connectAccount('opencode', { key: 'should-not-be-stored' });
  assert.equal(L.lines.notice.code, 'local_only');
  const allLocal = JSON.stringify(globalThis.localStorage.dump ? globalThis.localStorage.dump() : {});
  assert.equal(allLocal.includes('should-not-be-stored'), false);
  assert.equal(L.lines.accounts.opencode?.connected, false);
  await assert.rejects(() => oc.connect('should-not-be-stored'), /local version only/i);
  assert.equal(L.route('opencode').code, 'opencode_local_only');
  assert.equal(oc.paidModel({ id: 'big-pickle', cost: { text: { input: { price: 1 }, output: { price: 1 } } } }), false);
});

test('ask() streams through the account, records real cost and falls back to live prices', async () => {
  const { calls, events } = await connected({
    chat: async (init, all) => {
      const body = JSON.parse(init.body);
      const n = all.filter(c => c.url === API + '/chat/completions').length;
      if (body.model === 'acme/mystery') return sseResponse(sse([{ choices: [{ delta: { content: 'Mystery' } }] }, { choices: [], usage: { prompt_tokens: 1000, completion_tokens: 50 } }, '[DONE]']));
      if (n === 1) return sseResponse(sse([{ choices: [{ delta: { content: 'A' } }] }, { choices: [{ delta: { content: 'B' } }] }, { choices: [], usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.000123 } }, '[DONE]']));
      return sseResponse(sse([{ choices: [{ delta: { content: 'Priced' } }] }, { choices: [], usage: { prompt_tokens: 1000, completion_tokens: 200 } }, '[DONE]']));
    },
  });
  const ada = agentOf({ name: 'Ada', provider: 'anthropic', model: 'claude-opus-5-6', role: 'Poet' });
  L.saveOpenRouterMapping(ada.data, 'anthropic/claude-haiku-5-5');
  const seen = [];
  const out1 = await L.ask(ada, [{ role: 'user', content: 'Write a line' }], t => seen.push(t));
  assert.equal(out1.text, 'AB');
  assert.equal(out1.model, 'anthropic/claude-haiku-5-5');
  assert.equal(out1.account, 'openrouter');
  assert.equal(out1.costMicros, 123);
  assert.deepEqual(seen, ['A', 'AB']);
  assert.equal(L.lines.calls, 1);
  assert.equal(L.lines.spendMicros, 123);
  assert.equal(L.lines.unpriced, 0);
  assert.equal(L.lines.lastUsed[ada.data.id].micros, 123);
  assert.equal(L.lines.lastUsed[ada.data.id].known, true);
  assert.equal(L.lines.lastUsed[ada.data.id].model, 'anthropic/claude-haiku-5-5');
  assert.ok(events.spend >= 1);
  const chat1 = calls.filter(c => c.url === API + '/chat/completions')[0];
  assert.equal(chat1.headers.Authorization, `Bearer ${KEY}`);
  assert.equal(chat1.body.model, 'anthropic/claude-haiku-5-5');
  assert.equal(chat1.body.stream, true);
  assert.deepEqual(chat1.body.messages, [{ role: 'system', content: 'You are Ada. Poet' }, { role: 'user', content: 'Write a line' }]);

  // no usage.cost: the live per-million prices are used with the reported token counts
  const out2 = await L.ask(ada, [{ role: 'user', content: 'Again' }, { role: 'note', content: 'ignored' }], () => {});
  assert.equal(out2.text, 'Priced');
  // haiku: $0.10 in / $0.50 out per million => 1000 * 0.1 + 200 * 0.5 = 200 micro-dollars
  assert.equal(out2.costMicros, 200);
  assert.equal(L.lines.calls, 2);
  assert.equal(L.lines.spendMicros, 323);

  // a model with no published price counts as unpriced instead of being called free
  L.saveOpenRouterMapping(ada.data, 'acme/mystery');
  const out3 = await L.ask(ada, [{ role: 'user', content: 'Who?' }], () => {});
  assert.equal(out3.text, 'Mystery');
  assert.equal(L.lines.calls, 3);
  assert.equal(L.lines.unpriced, 1);
  assert.equal(L.lines.spendMicros, 323);
  assert.equal(L.lines.lastUsed[ada.data.id].known, false);
});

test('ask() reports loading while the live list is fetched and refuses when it cannot be read', async () => {
  // connected, but no list loaded yet: ask() fetches the list first
  const { local } = await connected();
  const ada = agentOf({ name: 'Ada', provider: 'openai', model: 'gpt-6.2-sol' });
  // Simulate a fresh page: account has a key, lines has no list yet.
  const session = memoryStorage(); session.setItem('phalanstere.openrouter.key.v1', KEY);
  let failList = true;
  const fetchMock = async (u) => u.endsWith('/key') ? jsonResponse({ data: {} }) : failList ? jsonResponse({ error: { message: 'down' } }, { status: 503 }) : jsonResponse({ data: LIVE_MODELS });
  or.configure({ fetch: fetchMock, apiBase: API, session, local, location: { href: 'https://house.example/', origin: 'https://house.example', pathname: '/' }, history: { replaceState() {} }, navigate() {} });
  L.resetStateForTests();
  L.lines.accounts.openrouter = or.status();
  assert.equal(L.route(ada.data).code, 'loading');
  await assert.rejects(() => L.ask(ada, [{ role: 'user', content: 'hi' }]), /Could not read the OpenRouter model list/);
  assert.equal(L.lines.openrouterModelsError.code, 'provider_down');
  failList = false;
  await assert.rejects(() => L.ask(ada, [{ role: 'user', content: 'hi' }]), /Confirm which live OpenRouter model/);
  const mapping = L.openRouterMapping(ada.data);
  assert.equal(mapping.state, 'needs-confirm');
  assert.equal(mapping.suggested.id, 'openai/gpt-6.2-sol');
  L.saveOpenRouterMapping(ada.data, 'openai/gpt-6.2-sol');
  assert.equal(L.route(ada.data).ok, true);
});

test('models() lists live OpenRouter models and filters by provider prefix', async () => {
  await connected();
  const all = await L.models('openrouter');
  assert.equal(all.length, LIVE_MODELS.length);
  const anth = await L.models('anthropic');
  assert.deepEqual(anth, ['anthropic/claude-opus-5-6', 'anthropic/claude-haiku-5-5']);
  const xai = await L.models('xai');
  assert.deepEqual(xai, ['x-ai/grok-4.7']);
  // an unready provider keeps its small built-in suggestion list
  const ollama = await L.models('ollama');
  assert.ok(Array.isArray(ollama));
});

test('cost estimates use live prices, include output allowance, and mark local or unknown lines', async () => {
  await connected();
  const ada = agentOf({ name: 'Ada', provider: 'anthropic', model: 'claude-opus-5-6', role: 'Poet' });
  assert.equal(L.estimateCall(ada, 'Hello').known, false, 'unmapped resident has no estimate');
  L.saveOpenRouterMapping(ada.data, 'anthropic/claude-haiku-5-5');
  const est = L.estimateCall(ada, 'Hello', 400);
  const chars = 'You are Ada. Poet'.length + 'Hello'.length;
  const inp = Math.ceil(chars / 4);
  const expect = Math.round(inp * 0.1 + 400 * 0.5);
  assert.equal(est.known, true);
  assert.equal(est.local, false);
  assert.equal(est.inputTokens, inp);
  assert.equal(est.outputTokens, 400);
  assert.equal(est.micros, expect);
  // notes are not sent, so they do not add to the estimate
  const withNote = L.estimateCall(ada, [{ role: 'user', content: 'Hello' }, { role: 'note', content: 'x'.repeat(5000) }], 400);
  assert.equal(withNote.micros, expect);
  // a known but unpriced model cannot be estimated
  L.saveOpenRouterMapping(ada.data, 'acme/mystery');
  assert.equal(L.estimateCall(ada, 'Hello').known, false);
  // relay lines are free to the visitor
  L.lines.relay = { app: 'phalanstere', providers: { openai: { ready: true } } };
  const openai = agentOf({ name: 'Dot', provider: 'openai', model: 'gpt-6.2-sol' });
  const local = L.estimateCall(openai, 'Hello');
  assert.equal(local.local, true);
  assert.equal(local.known, false);
  const g = L.groupEstimate([local, local]);
  assert.equal(g.local, true);
  assert.equal(g.known, false);
  assert.equal(g.unknown, false);
  L.lines.relay = null;
  const closed = L.estimateCall(agentOf({ name: 'Dot', provider: 'openai', model: 'gpt-6.2-sol' }), 'Hello');
  assert.equal(closed.known, false);
  assert.equal(closed.local, false);
  const mixed = L.groupEstimate([{ micros: 100, known: true, local: false }, local]);
  assert.equal(mixed.micros, 100);
  assert.equal(mixed.known, false);
  assert.equal(mixed.unknown, false);
  assert.equal(L.groupEstimate([]).known, false);
  assert.equal(L.formatUSD(0), '$0.00');
  assert.equal(L.formatUSD(123), '$0.0001');
  assert.equal(L.formatUSD(14000), '$0.014');
  assert.equal(L.formatUSD(1500000), '$1.50');
});

test('disconnecting forgets the key and closes the line again', async () => {
  const { session, local } = await connected();
  const atlas = agentOf({ name: 'Atlas', provider: 'openrouter', model: 'openai/gpt-6.2-sol' });
  assert.equal(L.route(atlas.data).ok, true);
  L.disconnectAccount('openrouter');
  assert.equal(session.getItem('phalanstere.openrouter.key.v1'), null);
  assert.equal(local.getItem('phalanstere.openrouter.key.v1'), null);
  assert.equal(L.lines.accounts.openrouter.connected, false);
  assert.equal(L.lines.openrouterModels.length, 0);
  assert.equal(L.route('openrouter').code, 'not_connected');
  await assert.rejects(() => L.ask(agentOf({ name: 'Atlas', provider: 'openrouter', model: 'openai/gpt-6.2-sol' }), [{ role: 'user', content: 'hi' }]), e => e.code === 'not_connected');
});

test('remember is opt-in and only the key is stored, never in presets', async () => {
  const { session, local } = await connected();
  assert.equal(local.dump()['phalanstere.openrouter.key.v1'], undefined);
  L.setRemember('openrouter', true);
  assert.equal(local.getItem('phalanstere.openrouter.key.v1'), KEY);
  assert.equal(L.lines.accounts.openrouter.remembered, true);
  L.setRemember('openrouter', false);
  assert.equal(local.getItem('phalanstere.openrouter.key.v1'), null);
  assert.equal(session.getItem('phalanstere.openrouter.key.v1'), KEY);
  assert.equal(L.lines.accounts.openrouter.remembered, false);
});

test('connect() only asks for relay health when the page itself carries the relay header', async () => {
  const session = memoryStorage(), local = memoryStorage();
  globalThis.localStorage = local; globalThis.sessionStorage = session;
  const realFetch = globalThis.fetch;
  try {
    for (const withRelay of [false, true]) {
      L.resetStateForTests();
      or.configure({ fetch: async () => { throw new Error('no key call expected'); }, session, local, location: { href: 'https://house.example/', origin: 'https://house.example', pathname: '/' }, history: { replaceState() {} }, navigate() {} });
      const calls = [];
      globalThis.fetch = async (url, init) => {
        calls.push({ url: String(url), cache: init?.cache });
        if (String(url) === './') return { ok: true, headers: { get: n => (withRelay && n.toLowerCase() === 'x-phalanstere-relay') ? '1' : null } };
        if (String(url) === 'api/health' && withRelay) return jsonResponse({ app: 'phalanstere', providers: { openrouter: { ready: true } } });
        throw new Error('unexpected ' + url);
      };
      let changes = 0;
      await L.connect(() => { changes++; });
      assert.equal(changes, 1);
      assert.deepEqual(calls.map(c => c.url), withRelay ? ['./', 'api/health'] : ['./'], 'no /api request is made on a plain static host');
      assert.equal(calls[0].cache, 'no-store');
      if (withRelay) assert.deepEqual(L.lines.relay.providers, { openrouter: { ready: true } });
      else assert.equal(L.lines.relay, null);
    }
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('presets fall back to localStorage when no relay is running', async () => {
  const local = memoryStorage();
  globalThis.localStorage = local;
  L.resetStateForTests();
  local.setItem('phalanstere.presets.v1', JSON.stringify([{ id: 'old-house', name: 'Old House', config: { name: 'Old House' } }]));
  const before = await L.listPresets();
  assert.deepEqual(before.map(p => [p.id, p.at]), [['old-house', 'browser']]);
  assert.equal(L.presetHome(), 'in this browser');
  const msg = await L.savePreset('New House!', { name: 'New House', agents: [] });
  assert.equal(msg, 'Saved in this browser');
  const after = await L.listPresets();
  assert.deepEqual(after.map(p => p.id), ['new-house', 'old-house']);
  assert.equal(JSON.stringify(after).includes(KEY), false);
  await L.deletePreset(after.find(p => p.id === 'new-house'));
  assert.deepEqual((await L.listPresets()).map(p => p.id), ['old-house']);
});

test('rankOpenRouterCandidates prefers the provider prefix and matching words, without inventing ids', () => {
  const list = [
    { id: 'openai/gpt-6.2-sol', name: 'OpenAI GPT-6.2 Sol' },
    { id: 'openai/gpt-6.2-astra', name: 'OpenAI GPT-6.2 Astra' },
    { id: 'anthropic/claude-opus-5-6', name: 'Claude Opus 5.6' },
    { id: 'anthropic/claude-haiku-5-5', name: 'Claude Haiku 5.5' },
  ];
  const r1 = L.rankOpenRouterCandidates({ provider: 'anthropic', model: 'claude-opus-5-6' }, list);
  assert.equal(r1[0].id, 'anthropic/claude-opus-5-6');
  assert.deepEqual(r1.map(m => m.id).sort(), ['anthropic/claude-haiku-5-5', 'anthropic/claude-opus-5-6']);
  const r2 = L.rankOpenRouterCandidates({ provider: 'openai', model: 'claude-opus-5-6' }, list);
  assert.equal(r2[0].id.startsWith('openai/'), true, 'the provider prefix is still preferred');
  const r3 = L.rankOpenRouterCandidates({ provider: 'openrouter', model: 'gpt-6.2-astra' }, list);
  assert.equal(r3[0].id, 'openai/gpt-6.2-astra');
  assert.equal(r3.length, list.length);
});
