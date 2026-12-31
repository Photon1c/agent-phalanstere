import test from 'node:test';
import assert from 'node:assert/strict';
import './helpers.js';

const { normalize } = await import('../public/js/config.js');
const { DEFAULT_ROUTINE, normalizeRoutine, phaseForHour, isQuietHour, createResidentState, journalSummary, loadJournal, saveJournal, clearJournal } = await import('../public/js/routine.js');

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
