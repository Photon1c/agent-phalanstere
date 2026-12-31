import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers.js';

const { normalize } = await import('../public/js/config.js');
const { DEFAULT_ROUTINE, Routine, normalizeRoutine, phaseForHour, isQuietHour, createResidentState, journalSummary, loadJournal, saveJournal, clearJournal, canSpend, noteSpend } = await import('../public/js/routine.js');

test('normalizeRoutine clamps and defaults', () => {
  const r = normalizeRoutine({ enabled: false, tickMs: 1, minutesPerTick: 999, quietStart: 22, quietEnd: 6, dailyBudgetMicros: 1200, maxCallsPerHour: 3, maxCallsPerDay: 9, autoMeeting: true, autoVisitor: false });
  assert.equal(r.enabled, false);
  assert.equal(r.tickMs, 5000);
  assert.equal(r.minutesPerTick, 120);
  assert.equal(r.quietStart, 22);
  assert.equal(r.quietEnd, 6);
  assert.equal(r.dailyBudgetMicros, 1200);
  assert.equal(r.maxCallsPerHour, 3);
  assert.equal(r.maxCallsPerDay, 9);
  assert.equal(r.autoMeeting, true);
  assert.equal(r.autoVisitor, false);
});

test('normalize keeps optional routine block and old configs still load', () => {
  const old = normalize({ name: 'Old', agents: [] });
  assert.equal(old.config.routine, undefined);
  const withRoutine = normalize({ name: 'R', routine: { enabled: true, tickMs: 60000, minutesPerTick: 15, dailyBudgetMicros: 5000, maxCallsPerHour: 2, maxCallsPerDay: 4, quietStart: 23, quietEnd: 7 } });
  assert.deepEqual(withRoutine.config.routine, { enabled: true, tickMs: 60000, minutesPerTick: 15, dailyBudgetMicros: 5000, maxCallsPerHour: 2, maxCallsPerDay: 4, quietStart: 23, quietEnd: 7 });
});

test('phaseForHour maps house day phases', () => {
  assert.equal(phaseForHour(0).name, 'night');
  assert.equal(phaseForHour(6).name, 'morning');
  assert.equal(phaseForHour(10).name, 'work');
  assert.equal(phaseForHour(13).name, 'midday');
  assert.equal(phaseForHour(15).name, 'work2');
  assert.equal(phaseForHour(17.5).name, 'meeting');
  assert.equal(phaseForHour(20).name, 'evening');
  assert.equal(phaseForHour(23).name, 'late');
});

test('quiet hours wrap around midnight', () => {
  const cfg = { ...DEFAULT_ROUTINE, quietStart: 23, quietEnd: 7 };
  assert.equal(isQuietHour(23, cfg), true);
  assert.equal(isQuietHour(2, cfg), true);
  assert.equal(isQuietHour(7, cfg), false);
  assert.equal(isQuietHour(12, cfg), false);
});

test('journal is capped and summarised', () => {
  // Node test shim for localStorage
  const mem = new Map();
  globalThis.localStorage = { getItem: k => mem.has(k) ? mem.get(k) : null, setItem: (k,v) => mem.set(k,String(v)), removeItem: k => mem.delete(k) };
  const id = 'test.agent.1';
  clearJournal(id);
  const entries = [];
  for (let i = 0; i < 35; i++) entries.push({ day: `2026-01-${String(i+1).padStart(2,'0')}`, text: `did thing ${i}` });
  saveJournal(id, entries);
  const loaded = loadJournal(id);
  assert.equal(loaded.length, 30);
  assert.equal(loaded[0].text, 'did thing 5');
  const summary = journalSummary({ journal: loaded }, 3);
  assert.match(summary, /did thing 32/);
  assert.match(summary, /did thing 34/);
  assert.doesNotMatch(summary, /did thing 31/);
  clearJournal(id);
  delete globalThis.localStorage;
});

test('createResidentState has bounded defaults', () => {
  const st = createResidentState({ data: { id: 'a.1', name: 'Muse', role: 'Writes drafts.' } }, 'seed');
  assert.ok(st.energy >= 0 && st.energy <= 1);
  assert.ok(st.sociability >= 0 && st.sociability <= 1);
  assert.ok(st.focus >= 0 && st.focus <= 1);
  assert.equal(st.dayCalls, 0);
  assert.deepEqual(st.lastCallTimes, []);
});


test('canSpend enforces hourly and daily caps and noteSpend records calls', () => {
  const cfg = { ...DEFAULT_ROUTINE, maxCallsPerHour: 2, maxCallsPerDay: 3 };
  const st = createResidentState({ data: { id: 'x.1', name: 'Muse' } }, 'seed');
  const now = 1000000;
  assert.equal(canSpend(st, cfg, now).ok, true);
  noteSpend(st, now); noteSpend(st, now + 1000);
  assert.equal(canSpend(st, cfg, now + 2000).ok, false); // hour cap
  assert.equal(canSpend(st, cfg, now + 3600001).ok, true); // next hour
  noteSpend(st, now + 3600001);
  assert.equal(canSpend(st, cfg, now + 7200000).ok, false); // day cap
});

test('Routine budgetRemaining enforces daily budget cap', () => {
  let spend = 75000;
  const r = new Routine({
    getHouse: () => ({ agents: [] }),
    getHour: () => 10,
    getConnected: () => true,
    getBudgetMicros: () => spend,
  });
  r.configure({ dailyBudgetMicros: 50000 });
  r.daySpendBase = 0;
  assert.equal(r.budgetRemaining(), 0);
  spend = 40000;
  assert.equal(r.budgetRemaining(), 10000);
});

test('tick with no account connected performs zero provider calls', async () => {
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (...args) => { calls.push(args[0]); throw new Error('no network allowed'); };
  const mkRoom = (id, type, label) => ({ label, slot: { id, type }, spots: [{ x: 0, y: 0, z: 0, face: 0, busy: null }], social: type !== 'studio' });
  const mkAgent = (id, name, room) => ({ data: { id, name, role: '', provider: 'openai', model: 'm' }, room, home: room, busy: 0, state: 'idle', dwell: 10, goto(r, s) { this.room = r; this.spot = s; }, doing: () => 'idle' });
  const studio = mkRoom('C0-0', 'studio', 'Studio 1'), library = mkRoom('C0-1', 'library', 'Library');
  const a = mkAgent('0.0', 'Muse', studio), b = mkAgent('0.1', 'Zordon', studio);
  const house = { agents: [a, b], rooms: new Map([['C0-0', studio], ['C0-1', library]]) };
  const r = new Routine({
    getHouse: () => house,
    getHour: () => 10,
    setHour: () => {},
    getConnected: () => false,
    getBudgetMicros: () => 0,
  });
  r.configure({ enabled: true, autoVisitor: true, autoMeeting: true });
  r.running = true;
  r.start = () => {}; // don't spin a timer
  r.reset(house);
  await r.tick();
  assert.equal(calls.length, 0);
  assert.ok(r.stateFor(a).bubble);
  assert.ok(r.stateFor(b).bubble);
  globalThis.fetch = realFetch;
});

test('normalizeRoutine accepts muteInitiated', () => {
  assert.equal(normalizeRoutine({ muteInitiated: true }).muteInitiated, true);
  assert.equal(DEFAULT_ROUTINE.muteInitiated, false);
});

test('Zordon routine targets library, meeting and conservatory by phase', async () => {
  const mkRoom = (id, type, label) => ({ label, slot: { id, type }, spots: [{ x: 0, y: 0, z: 0, face: 0, busy: null }], social: type !== 'studio' });
  const rooms = ['studio','library','meeting','conservatory','dining','kitchen','workshop','music'].map((t,i)=>mkRoom(`C0-${i}`, t, t[0].toUpperCase()+t.slice(1)));
  const home = rooms[0];
  const z = { data: { id: '9.0', name: 'Zordon', role: 'You are Zordon, a floating head in an energy tube.', provider: 'openai', model: 'm' }, room: home, home, busy: 0, state: 'idle', dwell: 10, goto(r, s) { this.room = r; this.spot = s; }, doing: () => 'idle' };
  const house = { agents: [z], rooms: new Map(rooms.map(r=>[r.slot.id, r])) };
  let h = 7;
  const r = new Routine({ getHouse: () => house, getHour: () => h, setHour: () => {}, getConnected: () => false, getBudgetMicros: () => 0 });
  r.running = true; r.reset(house);
  await r.tick(); // morning
  assert.equal(r.stateFor(z).targetType, 'library');
  h = 17.5; await r.tick(); // meeting slot
  assert.equal(r.stateFor(z).targetType, 'meeting');
  h = 20; await r.tick(); // evening
  assert.equal(r.stateFor(z).targetType, 'conservatory');
  h = 2; await r.tick(); // night
  assert.equal(r.stateFor(z).targetType, 'studio');
});
