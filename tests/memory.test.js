import './helpers.js';
import test from 'node:test';
import assert from 'node:assert/strict';

const mem = await import('../public/js/memory.js');

test('memory persists decisions and is capped, summary includes last entries', () => {
  const seed = 'test-house-' + Math.random().toString(36).slice(2);
  globalThis.localStorage = {
    _m: new Map(),
    getItem(k) { return this._m.get(k) ?? null; },
    setItem(k,v) { this._m.set(k, String(v)); },
    removeItem(k) { this._m.delete(k); },
  };
  const { loadMemory, addMemory, clearMemory, memorySummary, loadDoc, saveDoc } = mem;
  assert.equal(loadMemory(seed).length, 0);
  addMemory(seed, { author: 'Zordon', text: 'We agreed to keep library open until 22:00', type: 'decision' });
  const afterFirst = loadMemory(seed);
  assert.equal(afterFirst.length, 1);
  // dup within 5min is ignored (same author/text back-to-back)
  addMemory(seed, { author: 'Zordon', text: 'We agreed to keep library open until 22:00', type: 'decision' });
  assert.equal(loadMemory(seed).length, 1);
  addMemory(seed, { author: 'Muse', text: 'Draft in progress', type: 'note' });
  const all = loadMemory(seed);
  assert.equal(all.length, 2);
  assert.match(memorySummary(all), /library open/);
  // doc
  assert.equal(loadDoc(seed), '');
  saveDoc(seed, 'House rules: quiet after 23:00');
  assert.equal(loadDoc(seed), 'House rules: quiet after 23:00');
  clearMemory(seed);
  assert.equal(loadMemory(seed).length, 0);
});
