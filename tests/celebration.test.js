import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { lines, accounts, ask, resetStateForTests, setBasicRun } from '../public/js/lines.js';
import {
  DEFAULT_CELEBRATION, freeCelebrationPlan, estimateCelebration,
  celebrationRoom, runCelebration, shouldUseModel, simulatedCheckIn,
} from '../public/js/celebration.js';

function makeHouse() {
  const spots = Array.from({ length: 6 }, (_, i) => ({ kind: 'seat', busy: false, i }));
  const dining = { label: 'Dining room', slot: { type: 'dining' }, spots };
  const studio = { label: 'Studio L1-0', slot: { type: 'studio' }, spots: [{ kind: 'desk', busy: false }] };
  const rooms = new Map([['dining', dining], ['studio', studio]]);
  const agents = ['Zordon', 'Clio', 'DeepSeek', 'Big Pickle'].map((name, i) => ({
    data: { id: name.toLowerCase(), name, provider: 'meta', model: 'muse-spark-1.1', role: 'resident' },
    room: studio,
    busy: false,
    dwell: 0,
    messages: [],
    bubble: '',
    goto(target, spot) { this.room = target; this.spot = spot; },
  }));
  return { rooms, agents };
}

function fakeAccounts(connected = {}) {
  return {
    openrouter: { status: () => ({ connected: !!connected.openrouter }) },
    deepseek: { status: () => ({ connected: !!connected.deepseek }) },
  };
}

test('freeCelebrationPlan prefers confirmed free routes and never falls back to paid', () => {
  resetStateForTests();
  setBasicRun(false);
  // no connection -> simulation only
  let plan = freeCelebrationPlan(lines, fakeAccounts());
  assert.equal(plan.tier, 'none');
  assert.equal(plan.ok, false);
  assert.equal(shouldUseModel(plan), false);

  // local Ollama relay -> free ($0.00)
  lines.relay = { providers: { ollama: { ready: true } } };
  plan = freeCelebrationPlan(lines, fakeAccounts());
  assert.equal(plan.tier, 'free');
  assert.equal(plan.route.free, true);
  assert.equal(plan.route.provider, 'ollama');
  const est = estimateCelebration(plan, makeHouse().agents);
  assert.equal(est.micros, 0);
  assert.equal(est.known, true);

  // explicit free OpenRouter model -> free ($0.00)
  lines.relay = null;
  lines.openrouterModels = [{ id: 'meta-llama/llama-3.3-70b-instruct:free', free: true, promptPerM: 0, completionPerM: 0 }];
  plan = freeCelebrationPlan(lines, fakeAccounts({ openrouter: true }));
  assert.equal(plan.tier, 'free');
  assert.equal(plan.route.account, 'openrouter');
  assert.match(plan.route.model, /:free/);
  assert.equal(estimateCelebration(plan, makeHouse().agents).micros, 0);

  // paid OpenRouter connected but no free model -> no paid fallback
  lines.openrouterModels = [{ id: 'anthropic/claude-opus-5-6', free: false, promptPerM: 15, completionPerM: 75 }];
  plan = freeCelebrationPlan(lines, fakeAccounts({ openrouter: true }));
  assert.equal(plan.tier, 'none');
  assert.equal(plan.route, null);

  // cheap opt-in uses Basic Run only when explicitly allowed
  lines.relay = { providers: { deepseek: { ready: true } } };
  assert.equal(freeCelebrationPlan(lines, fakeAccounts(), { allowCheap: false }).tier, 'none');
  plan = freeCelebrationPlan(lines, fakeAccounts(), { allowCheap: true });
  assert.equal(plan.tier, 'cheap');
  assert.equal(plan.route.model, 'deepseek-flash');
  assert.ok(estimateCelebration(plan, makeHouse().agents).micros > 0);
  lines.relay = null;
});

test('runCelebration gathers residents in a social room and checks in at $0.00 free rates', async () => {
  resetStateForTests();
  setBasicRun(false);
  lines.relay = { providers: { ollama: { ready: true } } };
  const house = makeHouse();
  const plan = freeCelebrationPlan(lines, fakeAccounts());
  const sent = [];
  const gathered = [], checks = [], notices = [], boarded = [];
  const res = await runCelebration({
    house, plan, title: 'New Year’s House Gathering',
    send: async (agent, prompt, route) => {
      sent.push({ name: agent.data.name, prompt, route });
      return { text: `Cheers from ${agent.data.name}!` };
    },
    onGather: x => gathered.push(x),
    onCheckIn: x => checks.push(x),
    onNotice: x => notices.push(x),
    onBoard: x => boarded.push(x),
  });
  assert.equal(res.ok, true);
  assert.equal(res.tier, 'free');
  assert.equal(res.micros, 0);
  assert.equal(res.participants.length, 4);
  assert.equal(gathered.length, 1);
  assert.equal(gathered[0].room.slot.type, 'dining');
  assert.equal(checks.length, 4);
  assert.equal(notices.length, 1);
  assert.equal(boarded.length, 1);
  assert.equal(sent.length, 4);
  for (const s of sent) {
    assert.equal(s.route.free, true);
    assert.match(s.prompt, /max 25 words/);
  }
  const chosenSpots = new Set();
  for (const a of house.agents) {
    assert.equal(a.room.slot.type, 'dining', 'residents gathered in the social room');
    assert.ok(a.spot, 'each resident has a seat');
    assert.equal(chosenSpots.has(a.spot), false, 'each resident gets a distinct seat');
    chosenSpots.add(a.spot);
    assert.equal(a.attending, false, 'attending flag released after the event');
    assert.ok(a.bubble, 'each resident has a check-in bubble');
    assert.equal(a.attentionBubble, a.bubble, 'check-in shows over the resident in the 3D view');
  }
  lines.relay = null;
});

test('with no free line, runCelebration is simulation-only and makes zero model calls', async () => {
  resetStateForTests();
  setBasicRun(false);
  const house = makeHouse();
  const plan = freeCelebrationPlan(lines, fakeAccounts({ openrouter: true }));
  assert.equal(plan.tier, 'none');
  let sendCalls = 0;
  const res = await runCelebration({
    house, plan,
    send: async () => { sendCalls++; return { text: 'should not be called' }; },
  });
  assert.equal(res.ok, true);
  assert.equal(res.tier, 'none');
  assert.equal(res.micros, 0);
  assert.equal(sendCalls, 0);
  assert.equal(res.checkIns.length, 4);
  assert.ok(res.checkIns.every(c => c.via === 'simulation'));
  assert.match(simulatedCheckIn(house.agents[0], celebrationRoom(house), 'New Year’s House Gathering'), /glad|Cheers|Here's/);
});

test('ask() with explicit free route override records $0.00 (no paid fallback)', async () => {
  resetStateForTests();
  globalThis.localStorage = {
    _m: new Map(),
    getItem(k) { return this._m.get(k) ?? null; },
    setItem(k, v) { this._m.set(k, String(v)); },
    removeItem(k) { this._m.delete(k); },
  };
  lines.relay = { providers: { ollama: { ready: true } } };
  const agent = { data: { id: 'zordon', name: 'Zordon', provider: 'meta', model: 'muse-spark-1.1', role: 'chair' } };
  const plan = freeCelebrationPlan(lines, fakeAccounts());
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ text: 'Happy New Year, house.', usage: {} }), { status: 200, headers: { 'content-type': 'application/json' } });
  try {
    const out = await ask(agent, [{ role: 'user', content: 'One short check-in.' }], null, undefined, { route: plan.route });
    assert.match(out.text, /Happy New Year/);
    assert.equal(lines.spendMicros, 0, 'free route records $0.00');
    const last = lines.log[lines.log.length - 1];
    assert.equal(last.free, undefined);
    assert.equal(last.provider, 'ollama');
    assert.equal(last.model, 'llama3.2');
    assert.equal(last.micros, 0);
  } finally {
    globalThis.fetch = origFetch;
    lines.relay = null;
  }
});

test('runCelebration respects opt-in cheap Basic Run and its estimate', async () => {
  resetStateForTests();
  setBasicRun(false);
  lines.relay = { providers: { deepseek: { ready: true } } };
  const house = makeHouse();
  const plan = freeCelebrationPlan(lines, fakeAccounts(), { allowCheap: true });
  const sent = [];
  const res = await runCelebration({
    house, plan,
    send: async (agent, prompt, route) => { sent.push(route); return { text: 'Cheap cheers!' }; },
  });
  assert.equal(res.tier, 'cheap');
  assert.equal(sent.length, 4);
  assert.ok(sent.every(r => r.basicRun === true && r.model === 'deepseek-flash'));
  assert.ok(res.micros > 0 && res.micros < 5000, 'cheap estimate stays fractions of a cent');
  assert.equal(DEFAULT_CELEBRATION.allowCheap, false, 'free-only is the default');
  lines.relay = null;
});
