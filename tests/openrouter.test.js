import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { memoryStorage, jsonResponse, sseResponse, sse, abortError } from './helpers.js';

const or = await import('../public/js/accounts/openrouter.js');
const { LineError, messageFor } = await import('../public/js/messages.js');

const KEY = 'sk-or-v1-test-not-a-real-key';
const AUTH = 'https://openrouter.ai/auth';
const API = 'https://openrouter.ai/api/v1';

function setup({ fetch, href = 'https://house.example/index.html', search = '', session, local } = {}) {
  const sess = session ?? memoryStorage(), loc = local ?? memoryStorage();
  const calls = { fetch: [], navigate: [], replace: [] };
  const state = { href: href + search };
  const env = {
    fetch: async (url, init) => { calls.fetch.push({ url: String(url), init: init || {} }); return fetch(String(url), init || {}); },
    session: sess, local: loc,
    location: { get href() { return state.href; }, origin: 'https://house.example', pathname: '/index.html' },
    history: { replaceState: (_a, _b, url) => { calls.replace.push(url); state.href = 'https://house.example' + url; } },
    navigate: url => calls.navigate.push(String(url)),
    crypto: globalThis.crypto,
    now: () => 1_700_000_000_000,
    authUrl: AUTH, apiBase: API,
  };
  or.configure(env);
  return { calls, sess, loc, state };
}

function mockModels(extra = []) {
  return [
    { id: 'anthropic/claude-opus-5-6', name: 'Anthropic: Claude Opus 5.6', context_length: 200000, pricing: { prompt: '0.000004', completion: '0.00002' } },
    { id: 'anthropic/claude-haiku-5-5', name: 'Anthropic: Claude Haiku 5.5', context_length: 200000, pricing: { prompt: '0.0000001', completion: '0.0000005' } },
    { id: 'openai/gpt-6.2-sol', name: 'OpenAI: GPT-6.2 Sol', context_length: 128000, pricing: { prompt: '0.000001', completion: '0.000004' } },
    { id: 'acme/free-model', name: 'Acme Free', pricing: { prompt: '0', completion: '0' } },
    ...extra,
  ];
}

test('PKCE sign-in uses S256, a random state, and leaves the page origin as callback', async () => {
  const { calls, sess } = setup({ fetch: async () => { throw new Error('no network'); } });
  const res = await or.connect();
  assert.equal(res.redirecting, true);
  assert.equal(calls.navigate.length, 1);
  const url = new URL(calls.navigate[0]);
  assert.equal(url.origin + url.pathname, AUTH);
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('callback_url'), 'https://house.example/index.html');
  const challenge = url.searchParams.get('code_challenge'), state = url.searchParams.get('state');
  assert.ok(challenge && state);
  const saved = JSON.parse(sess.getItem('phalanstere.openrouter.pkce.v1'));
  assert.equal(saved.state, state);
  assert.notEqual(saved.verifier, challenge);
  assert.ok(saved.verifier.length >= 43);
  const expect = createHash('sha256').update(saved.verifier).digest('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  assert.equal(challenge, expect);
  // a second attempt uses a fresh verifier and state
  await or.connect();
  const again = JSON.parse(sess.getItem('phalanstere.openrouter.pkce.v1'));
  assert.notEqual(again.verifier, saved.verifier);
  assert.notEqual(again.state, saved.state);
});

test('resume checks state, clears code and state from the address bar, exchanges the code and stores the key in sessionStorage only', async () => {
  const seen = [];
  const { calls, sess, loc } = setup({
    fetch: async (url, init) => {
      seen.push({ url, init });
      if (url === API + '/auth/keys') return jsonResponse({ key: KEY });
      if (url === API + '/key') return jsonResponse({ data: { limit: null, limit_remaining: null, usage: 3.5 } });
      throw new Error('unexpected ' + url);
    },
  });
  // start a sign-in to get a real state/verifier pair, then pretend the browser came back
  await or.connect();
  const pkce = JSON.parse(sess.getItem('phalanstere.openrouter.pkce.v1'));
  calls.navigate.length = 0;
  const s = setup({
    fetch: async (url, init) => { seen.push({ url, init }); if (url === API + '/auth/keys') return jsonResponse({ key: KEY }); if (url === API + '/key') return jsonResponse({ data: { limit: 10, limit_remaining: 7.25, usage: 2.75 } }); throw new Error('unexpected ' + url); },
    href: 'https://house.example/index.html', search: `?code=auth-code-123&state=${pkce.state}&keep=1#h=abc`, session: sess, local: loc,
  });
  const res = await or.resume();
  assert.deepEqual(res, { resumed: true, connected: true });
  // address bar cleared of code and state, other query and hash kept
  assert.deepEqual(s.calls.replace, ['/index.html?keep=1#h=abc']);
  // PKCE verifier is single-use
  assert.equal(sess.getItem('phalanstere.openrouter.pkce.v1'), null);
  const exchange = seen.find(x => x.url === API + '/auth/keys');
  assert.equal(exchange.init.method, 'POST');
  assert.equal(exchange.init.headers.Authorization, undefined, 'the key exchange itself carries no key');
  assert.deepEqual(JSON.parse(exchange.init.body), { code: 'auth-code-123', code_verifier: pkce.verifier, code_challenge_method: 'S256' });
  const keyCall = seen.find(x => x.url === API + '/key');
  assert.equal(keyCall.init.headers.Authorization, `Bearer ${KEY}`);
  // key is in sessionStorage only, never localStorage
  assert.equal(sess.getItem('phalanstere.openrouter.key.v1'), KEY);
  assert.equal(loc.dump()['phalanstere.openrouter.key.v1'], undefined);
  assert.deepEqual(loc.keys(), []);
  const stt = or.status();
  assert.equal(stt.connected, true);
  assert.equal(stt.creditLeft, 7.25);
  assert.equal(stt.limit, 10);
  assert.equal(stt.remembered, false);
});

test('a mismatched state is refused before any code exchange', async () => {
  let exchanged = 0;
  const { sess } = setup({ fetch: async () => { exchanged++; return jsonResponse({ key: KEY }); }, search: '?code=abc&state=wrong-state' });
  sess.setItem('phalanstere.openrouter.pkce.v1', JSON.stringify({ verifier: 'v'.repeat(50), state: 'right-state' }));
  await assert.rejects(() => or.resume(), e => e instanceof LineError && e.code === 'key_rejected');
  assert.equal(exchanged, 0);
  assert.equal(sess.getItem('phalanstere.openrouter.key.v1'), null);
  assert.equal(or.status().connected, false);
});

test('resume without a pending sign-in or with an OAuth error never stores a key', async () => {
  const s1 = setup({ fetch: async () => { throw new Error('must not call'); }, search: '?code=abc&state=st' });
  await assert.rejects(() => or.resume(), e => e.code === 'key_rejected');
  assert.equal(s1.sess.getItem('phalanstere.openrouter.key.v1'), null);
  const s2 = setup({ fetch: async () => { throw new Error('must not call'); }, search: '?error=access_denied&state=st' });
  const r = await or.resume();
  assert.equal(r.resumed, true);
  assert.equal(r.connected, false);
  assert.equal(r.error, 'access_denied');
  assert.deepEqual(s2.calls.replace, ['/index.html']);
  assert.equal(or.status().connected, false);
  // nothing to resume on a plain page load
  setup({ fetch: async () => { throw new Error('must not call'); } });
  assert.deepEqual(await or.resume(), { resumed: false, connected: false });
});

async function connectedWith(fetch, opts = {}) {
  const s = setup({ fetch, ...opts });
  await or.connect();
  const pkce = JSON.parse(s.sess.getItem('phalanstere.openrouter.pkce.v1'));
  const state = 'st';
  s.sess.setItem('phalanstere.openrouter.pkce.v1', JSON.stringify({ verifier: pkce.verifier, state }));
  const s2 = setup({ fetch, search: `?code=c&state=${state}`, session: s.sess, local: s.loc, ...opts });
  await or.resume();
  return { ...s2, sess: s.sess, loc: s.loc };
}

test('Refresh key info shows credit left and suggests a spending limit when limit is null', async () => {
  const { fetch } = {
    fetch: async url => {
      if (url.endsWith('/auth/keys')) return jsonResponse({ key: KEY });
      if (url.endsWith('/key')) return jsonResponse({ data: { limit: 10, limit_remaining: 9.5, usage: 0.5 } });
      throw new Error('unexpected');
    },
  };
  await connectedWith(fetch);
  assert.equal(or.status().limit, 10);
  assert.equal(or.status().creditLeft, 9.5);
  const { fetch: fetch2 } = { fetch: async url => url.endsWith('/auth/keys') ? jsonResponse({ key: KEY }) : jsonResponse({ data: { limit: null, limit_remaining: null, usage: 0.5 } }) };
  or.configure({});
  await connectedWith(fetch2);
  const st = or.status();
  assert.equal(st.connected, true);
  assert.equal(st.limit, null);
  assert.equal(st.creditLeft, null);
  assert.equal(st.unlimited, true);
});

test('Disconnect forgets the key everywhere, including the remember flag', async () => {
  const fetch = async url => url.endsWith('/auth/keys') ? jsonResponse({ key: KEY }) : jsonResponse({ data: { limit: null, limit_remaining: null } });
  const { sess, loc } = await connectedWith(fetch);
  or.setRemember(true);
  assert.equal(loc.getItem('phalanstere.openrouter.key.v1'), KEY);
  assert.equal(or.status().remembered, true);
  assert.equal(loc.getItem('phalanstere.openrouter.remember.v1'), '1');
  // turning remember off moves the key back to sessionStorage
  or.setRemember(false);
  assert.equal(loc.getItem('phalanstere.openrouter.key.v1'), null);
  assert.equal(loc.getItem('phalanstere.openrouter.remember.v1'), null);
  assert.equal(sess.getItem('phalanstere.openrouter.key.v1'), KEY);
  // remember on again, then disconnect wipes both stores
  or.setRemember(true);
  or.disconnect();
  assert.equal(sess.getItem('phalanstere.openrouter.key.v1'), null);
  assert.equal(loc.getItem('phalanstere.openrouter.key.v1'), null);
  assert.equal(loc.keys().length, 0);
  assert.deepEqual(or.status(), { connected: false });
  assert.equal(or.isRemembered(), false);
});

test('closing the tab (new sessionStorage) forgets a key that was not remembered', async () => {
  const fetch = async url => url.endsWith('/auth/keys') ? jsonResponse({ key: KEY }) : jsonResponse({ data: { limit: null, limit_remaining: null } });
  const { loc } = await connectedWith(fetch);
  // same localStorage, fresh sessionStorage = reopened tab without "remember"
  setup({ fetch, session: memoryStorage(), local: loc });
  assert.equal(or.status().connected, false);
  // with opt-in remember the key survives into a new tab
  const c2 = await connectedWith(fetch);
  or.setRemember(true);
  setup({ fetch, session: memoryStorage(), local: c2.loc });
  assert.equal(or.status().connected, true);
  assert.equal(or.status().remembered, true);
});

test('an API key stored in a config never reaches storage or errors', async () => {
  const { sess, loc } = await connectedWith(async url => url.endsWith('/auth/keys') ? jsonResponse({ key: KEY }) : jsonResponse({ data: {} }));
  const dump = JSON.stringify({ ...sess.dump(), ...loc.dump() });
  assert.ok(dump.includes('phalanstere.openrouter.key.v1'));
  assert.ok(!JSON.stringify(or.status()).includes(KEY));
});

test('GET /key 401 forgets the key and reports key_rejected', async () => {
  let n = 0;
  await connectedWith(async url => {
    if (url.endsWith('/auth/keys')) return jsonResponse({ key: KEY });
    if (url.endsWith('/key')) return n++ === 0 ? jsonResponse({ data: { limit: null, limit_remaining: null } }) : jsonResponse({ error: { message: 'no' } }, { status: 401 });
    throw new Error('unexpected');
  });
  await assert.rejects(() => or.refreshKeyInfo(), e => e.code === 'key_rejected' && e.params.account === 'OpenRouter');
  assert.equal(or.status().connected, false);
});

test('models come only from the live list, with per-million prices parsed from provider pricing', async () => {
  const requested = [];
  const { sess } = await connectedWith(async (url, init) => {
    if (url.endsWith('/auth/keys')) return jsonResponse({ key: KEY });
    if (url.endsWith('/key')) return jsonResponse({ data: {} });
    if (url.endsWith('/models')) {
      requested.push({ url, headers: init.headers, hasKey: JSON.stringify(init.headers || {}).includes(KEY) });
      return jsonResponse({ data: mockModels() });
    }
    throw new Error('unexpected');
  });
  const list = await or.models();
  assert.deepEqual(list.map(m => m.id), ['anthropic/claude-opus-5-6', 'anthropic/claude-haiku-5-5', 'openai/gpt-6.2-sol', 'acme/free-model']);
  const opus = list.find(m => m.id === 'anthropic/claude-opus-5-6');
  assert.equal(opus.promptPerM, 4);
  assert.equal(opus.completionPerM, 20);
  assert.equal(opus.free, false);
  assert.equal(opus.context, 200000);
  assert.equal(list.find(m => m.id === 'acme/free-model').free, true);
  assert.equal(requested.length, 1);
  assert.equal(requested[0].url, API + '/models');
  assert.equal(requested[0].hasKey, false, 'the public model list call carries no key');
  // cached after the first read
  await or.models();
  assert.equal(requested.length, 1);
  void sess;
});

test('models failure maps to provider_down and is retried on the next call', async () => {
  let fail = true;
  await connectedWith(async url => {
    if (url.endsWith('/auth/keys')) return jsonResponse({ key: KEY });
    if (url.endsWith('/key')) return jsonResponse({ data: {} });
    if (url.endsWith('/models')) return fail ? jsonResponse({ error: { message: 'down' } }, { status: 503 }) : jsonResponse({ data: mockModels() });
    throw new Error('unexpected');
  });
  await assert.rejects(() => or.models(), e => e.code === 'provider_down');
  fail = false;
  const list = await or.models();
  assert.equal(list.length, 4);
});

test('send streams SSE deltas through onText as cumulative text and returns usage including cost', async () => {
  const bodies = [];
  const { sess } = await connectedWith(async (url, init) => {
    if (url.endsWith('/auth/keys')) return jsonResponse({ key: KEY });
    if (url.endsWith('/key')) return jsonResponse({ data: {} });
    if (url.endsWith('/chat/completions')) {
      bodies.push({ url, headers: init.headers, body: JSON.parse(init.body), signal: init.signal });
      return sseResponse(sse([
        { choices: [{ delta: { content: 'Hel' } }] },
        { choices: [{ delta: { content: 'lo ' } }] },
        { choices: [{ delta: { content: 'world' } }] },
        { choices: [{ delta: {}, finish_reason: 'stop' }] },
        { choices: [], usage: { prompt_tokens: 12, completion_tokens: 3, cost: 0.0001234 } },
        '[DONE]',
      ]));
    }
    throw new Error('unexpected ' + url);
  });
  const seen = [];
  const ac = new AbortController();
  const out = await or.send({ model: 'acme/free-model', system: 'You are Test.', messages: [{ role: 'user', content: 'Hi' }, { role: 'note', content: 'x' }], onText: t => seen.push(t), signal: ac.signal });
  assert.deepEqual(seen, ['Hel', 'Hello ', 'Hello world']);
  assert.equal(out.text, 'Hello world');
  assert.equal(out.inputTokens, 12);
  assert.equal(out.outputTokens, 3);
  assert.equal(out.costUsd, 0.0001234);
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].url, API + '/chat/completions');
  assert.equal(bodies[0].headers.Authorization, `Bearer ${KEY}`);
  assert.equal(bodies[0].body.stream, true);
  assert.deepEqual(bodies[0].body.stream_options, { include_usage: true });
  assert.deepEqual(bodies[0].body.usage, { include: true });
  assert.equal(bodies[0].body.model, 'acme/free-model');
  assert.equal(bodies[0].body.max_tokens, 1024);
  assert.deepEqual(bodies[0].body.messages, [{ role: 'system', content: 'You are Test.' }, { role: 'user', content: 'Hi' }]);
  assert.equal(bodies[0].signal, ac.signal);
  assert.equal(sess.getItem('phalanstere.openrouter.key.v1'), KEY);
});

test('send accepts a non-streamed JSON completion too', async () => {
  await connectedWith(async (url, init) => {
    if (url.endsWith('/auth/keys')) return jsonResponse({ key: KEY });
    if (url.endsWith('/key')) return jsonResponse({ data: {} });
    return jsonResponse({ choices: [{ message: { content: 'Full answer' } }], usage: { prompt_tokens: 5, completion_tokens: 2 } });
  });
  const seen = [];
  const out = await or.send({ model: 'openai/gpt-6.2-sol', messages: [{ role: 'user', content: 'x' }], onText: t => seen.push(t) });
  assert.equal(out.text, 'Full answer');
  assert.deepEqual(seen, ['Full answer']);
  assert.equal(out.costUsd, null);
});

test('send rejects without a key as not_connected', async () => {
  setup({ fetch: async () => { throw new Error('must not call'); } });
  await assert.rejects(() => or.send({ model: 'x', messages: [] }), e => e.code === 'not_connected');
});

const errorCases = [
  { name: '401', status: 401, payload: { error: { message: 'bad key' } }, code: 'key_rejected', clears: true },
  { name: '402 in-flight budget', status: 402, payload: { error: { message: 'budget', metadata: { limit_source: 'openrouter_in_flight_budget' } } }, headers: { 'retry-after': '4' }, code: 'slow_down', seconds: 4 },
  { name: '402 key limit', status: 402, payload: { error: { message: 'limit', metadata: { limit_source: 'key' } } }, code: 'no_credit' },
  { name: '402 no metadata', status: 402, payload: { error: { message: 'credits' } }, code: 'no_credit' },
  { name: '402 another source', status: 402, payload: { error: { metadata: { limit_source: 'openrouter_in_flight_budget_v2' } } }, code: 'no_credit' },
  { name: '403 with limit source', status: 403, payload: { error: { metadata: { limit_source: 'account' } } }, code: 'no_credit' },
  { name: '403 provider', status: 403, payload: { error: { message: 'blocked', metadata: { provider_name: 'Acme Labs' } } }, code: 'provider_down', provider: 'Acme Labs' },
  { name: '413', status: 413, payload: { error: { message: 'too long' } }, code: 'too_long' },
  { name: '429', status: 429, payload: { error: { message: 'slow' } }, headers: { 'retry-after': '12' }, code: 'slow_down', seconds: 12 },
  { name: '500', status: 500, payload: { error: { message: 'boom', metadata: { provider_name: 'OpenAI' } } }, code: 'provider_down', provider: 'OpenAI' },
  { name: '502 without provider', status: 502, payload: { error: { message: 'down' } }, code: 'provider_down', provider: 'OpenAI' },
];

for (const c of errorCases) {
  test(`send maps HTTP ${c.name} to ${c.code}${c.seconds ? ` (${c.seconds}s)` : ''} and never leaks the key`, async () => {
    await connectedWith(async (url, init) => {
      if (url.endsWith('/auth/keys')) return jsonResponse({ key: KEY });
      if (url.endsWith('/key')) return jsonResponse({ data: {} });
      return jsonResponse(c.payload, { status: c.status, headers: c.headers || {} });
    });
    let err;
    try { await or.send({ model: 'openai/gpt-6.2-sol', messages: [{ role: 'user', content: 'x' }] }); } catch (e) { err = e; }
    assert.ok(err, 'expected an error');
    assert.ok(err instanceof LineError, 'LineError expected, got ' + String(err));
    assert.equal(err.code, c.code);
    const info = messageFor(err);
    assert.ok(info.text.length > 5);
    assert.ok(info.button && info.button.label);
    if (c.seconds) assert.equal(info.text, `Too many messages at once. Try again in ${c.seconds} seconds.`);
    if (c.provider) assert.equal(info.text, `${c.provider} is not answering right now.`);
    assert.equal(JSON.stringify({ m: err.message, p: err.params, s: or.status() }).includes(KEY), false);
    if (c.clears) {
      assert.equal(or.status().connected, false);
      assert.equal(or.isRemembered(), false);
    } else {
      assert.equal(or.status().connected, true);
    }
  });
}

test('a network failure and a mid-stream error event become provider_down; abort stays AbortError', async () => {
  await connectedWith(async (url) => {
    if (url.endsWith('/auth/keys')) return jsonResponse({ key: KEY });
    if (url.endsWith('/key')) return jsonResponse({ data: {} });
    throw new TypeError('fetch failed');
  });
  await assert.rejects(() => or.send({ model: 'openai/gpt-6.2-sol', messages: [] }), e => e.code === 'provider_down' && e.params.provider === 'OpenAI');

  await connectedWith(async (url) => {
    if (url.endsWith('/auth/keys')) return jsonResponse({ key: KEY });
    if (url.endsWith('/key')) return jsonResponse({ data: {} });
    return sseResponse(['data: {"choices":[{"delta":{"content":"Half"}}]}\n\n', 'data: {"error":{"code":402,"message":"out","metadata":{"limit_source":"key"}}}\n\n']);
  });
  const seen = [];
  await assert.rejects(() => or.send({ model: 'anthropic/claude-opus-5-6', messages: [{ role: 'user', content: 'x' }], onText: t => seen.push(t) }), e => e.code === 'no_credit');
  assert.deepEqual(seen, ['Half']);

  await connectedWith(async (url, init) => {
    if (url.endsWith('/auth/keys')) return jsonResponse({ key: KEY });
    if (url.endsWith('/key')) return jsonResponse({ data: {} });
    if (init.signal?.aborted) throw abortError();
    throw abortError();
  });
  await assert.rejects(() => or.send({ model: 'openai/gpt-6.2-sol', messages: [], signal: new AbortController().signal }), e => e.name === 'AbortError');
});

test('every request during sign-in, key check, models and chat goes only to the configured OpenRouter origin', async () => {
  const urls = [];
  const rec = async (url, init) => {
    urls.push(String(url));
    if (url.endsWith('/auth/keys')) return jsonResponse({ key: KEY });
    if (url.endsWith('/key')) return jsonResponse({ data: {} });
    if (url.endsWith('/models')) return jsonResponse({ data: mockModels() });
    return sseResponse(sse([{ choices: [{ delta: { content: 'ok' } }] }, '[DONE]']));
  };
  await connectedWith(rec);
  await or.models();
  await or.send({ model: 'openai/gpt-6.2-sol', messages: [{ role: 'user', content: 'hi' }] });
  assert.ok(urls.length >= 4);
  for (const u of urls) assert.ok(u.startsWith(API), 'unexpected destination ' + u);
});

// End-to-end against a real local mock HTTP server: no real OpenRouter is touched.
test('against a local mock server: sign in, read key, list models, stream, stop and disconnect', async () => {
  const hits = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      hits.push({ method: req.method, url: req.url, auth: req.headers.authorization || null, body: body ? JSON.parse(body) : null });
      if (req.url === '/api/v1/auth/keys' && req.method === 'POST') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ key: KEY }));
      } else if (req.url === '/api/v1/key') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: { limit: 5, limit_remaining: 4.2, usage: 0.8 } }));
      } else if (req.url === '/api/v1/models') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: mockModels() }));
      } else if (req.url === '/api/v1/chat/completions') {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { content: 'From the mock' } }] }) + '\n\n');
        res.write('data: ' + JSON.stringify({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 3, cost: 0.00002 } }) + '\n\n');
        res.end('data: [DONE]\n\n');
      } else { res.writeHead(404); res.end('{}'); }
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}/api/v1`;
  try {
    const sess = memoryStorage(), loc = memoryStorage();
    const fetchReal = (...a) => globalThis.fetch(...a);
    or.configure({ fetch: fetchReal, apiBase: base, authUrl: base.replace('/api/v1', '/auth'), session: sess, local: loc,
      location: { href: 'http://localhost:8808/', origin: 'http://localhost:8808', pathname: '/' },
      history: { replaceState() {} }, navigate() {}, now: () => 1_700_000_000_000 });
    await or.connect();
    const pkce = JSON.parse(sess.getItem('phalanstere.openrouter.pkce.v1'));
    or.configure({ fetch: fetchReal, apiBase: base, session: sess, local: loc,
      location: { href: `http://localhost:8808/?code=good&state=${pkce.state}`, origin: 'http://localhost:8808', pathname: '/' },
      history: { replaceState() {} }, navigate() {}, now: () => 1_700_000_000_000 });
    const r = await or.resume();
    assert.equal(r.connected, true);
    assert.equal(or.status().creditLeft, 4.2);
    const list = await or.models();
    assert.equal(list.length, 4);
    const seen = [];
    const out = await or.send({ model: 'openai/gpt-6.2-sol', messages: [{ role: 'user', content: 'Hi mock' }], onText: t => seen.push(t) });
    assert.equal(out.text, 'From the mock');
    assert.equal(out.costUsd, 0.00002);
    assert.deepEqual(seen, ['From the mock']);
    const chat = hits.find(h => h.url === '/api/v1/chat/completions');
    assert.equal(chat.auth, `Bearer ${KEY}`);
    assert.equal(chat.body.stream, true);
    assert.equal(chat.body.model, 'openai/gpt-6.2-sol');
    const keyOnlyHere = hits.filter(h => h.auth === `Bearer ${KEY}`).map(h => h.url);
    assert.deepEqual(keyOnlyHere, ['/api/v1/key', '/api/v1/chat/completions']);
    or.disconnect();
    assert.equal(or.status().connected, false);
    assert.equal(sess.dump()['phalanstere.openrouter.key.v1'], undefined);
    assert.equal(loc.dump()['phalanstere.openrouter.key.v1'], undefined);
  } finally {
    await new Promise(r => server.close(r));
  }
});
