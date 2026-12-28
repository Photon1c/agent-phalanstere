import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { memoryStorage, jsonResponse } from './helpers.js';

const oc = await import('../public/js/accounts/opencode.js');
const { LineError } = await import('../public/js/messages.js');

const KEY = 'oc-test-key-not-real';
const MODELS = [
  { id: 'big-pickle', name: 'Big Pickle', type: 'chat', cost: { text: { input: { price: 1 }, output: { price: 2 } } } },
  { id: 'gpt-5-nano-free', name: 'Free chat', type: 'chat', cost: { text: { input: { price: 0 }, output: { price: 0 } } } },
  { id: 'zero-cost', name: 'Zero', type: 'chat', cost: { text: { input: { price: 0 }, output: { price: 0 } } } },
  { id: 'embed-only', name: 'Embed', type: 'embedding', cost: { text: { input: { price: 0.1 }, output: { price: 0.1 } } } },
  { id: 'paid-sonnet', name: 'Paid Sonnet', type: 'chat', cost: { text: { input: { price: 3 }, output: { price: 15 } } } },
  { id: 'paid-no-cost-field', name: 'Paid unknown cost', type: 'chat' },
  { id: 'free-in-name-only', name: 'Cheap', type: 'chat', cost: { text: { input: { price: '0' }, output: { price: '0.5' } } } },
];

test('OpenCode stays local-only until browser access and permission are confirmed', async () => {
  assert.equal(oc.id, 'opencode');
  assert.equal(oc.label, 'OpenCode');
  assert.equal(oc.browserAvailable, false);
  const st = oc.status();
  assert.equal(st.connected, false);
  assert.equal(st.unavailable, true);
  assert.match(st.error, /local version only/i);
  for (const name of ['status', 'connect', 'disconnect', 'models', 'send', 'configure']) assert.equal(typeof oc[name], 'function', name);
  const session = memoryStorage(), local = memoryStorage();
  oc.configure({ session, local, fetch: async () => { throw new Error('must not call'); } });
  await assert.rejects(() => oc.connect(KEY), /local version only/i);
  await assert.rejects(() => oc.send({ model: 'paid-sonnet', messages: [] }), /local version only/i);
  oc.disconnect();
  assert.equal(session.getItem('phalanstere.opencode.key.v1'), null);
  assert.equal(local.getItem('phalanstere.opencode.key.v1'), null);
});

test('only paid chat models are listed: free, big-pickle, non-chat and zero-cost models are excluded', () => {
  assert.deepEqual(MODELS.filter(oc.paidModel).map(m => m.id), ['paid-sonnet', 'paid-no-cost-field', 'free-in-name-only']);
  assert.equal(oc.paidModel(null), false);
  assert.equal(oc.paidModel({ id: '' }), false);
  assert.equal(oc.paidModel({ id: 'x-free' }), false);
  assert.equal(oc.paidModel({ id: 'big-pickle', type: 'chat', cost: { text: { input: { price: 5 }, output: { price: 5 } } } }), false);
});

test('the model list comes from the live endpoint and is filtered to paid models with per-million prices', async () => {
  const seen = [];
  const session = memoryStorage();
  session.setItem('phalanstere.opencode.key.v1', KEY);
  oc.configure({
    session, local: memoryStorage(),
    fetch: async (url, init) => {
      seen.push({ url, init });
      return jsonResponse({ data: MODELS });
    },
  });
  const list = await oc.models();
  assert.deepEqual(list.map(m => m.id), ['paid-sonnet', 'paid-no-cost-field', 'free-in-name-only']);
  const sonnet = list.find(m => m.id === 'paid-sonnet');
  assert.equal(sonnet.promptPerM, 3);
  assert.equal(sonnet.completionPerM, 15);
  assert.equal(sonnet.free, false);
  assert.equal(list.find(m => m.id === 'paid-no-cost-field').promptPerM, null);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, 'https://opencode.ai/inference/v1/models');
  assert.equal(seen[0].init.headers.Authorization, `Bearer ${KEY}`);
});

test('a models endpoint error is mapped through the same codes as the rest of the app', async () => {
  const session = memoryStorage();
  session.setItem('phalanstere.opencode.key.v1', KEY);
  oc.configure({ session, local: memoryStorage(), fetch: async () => jsonResponse({ error: { message: 'slow down' } }, { status: 429, headers: { 'retry-after': '9' } }) });
  await assert.rejects(() => oc.models(), e => e instanceof LineError && e.code === 'slow_down' && e.params.seconds === 9);
  oc.configure({ session, local: memoryStorage(), fetch: async () => jsonResponse({ error: { message: 'nope' } }, { status: 401 }) });
  await assert.rejects(() => oc.models(), e => e instanceof LineError && e.code === 'key_rejected');
  assert.equal(session.getItem('phalanstere.opencode.key.v1'), null, 'a rejected key is forgotten');
});
