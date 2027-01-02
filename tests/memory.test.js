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

test('file-to-clio inbox: provenance, cap, whisper blocked, accept/dismiss', () => {
  const seed = 'test-inbox-' + Math.random().toString(36).slice(2);
  globalThis.localStorage = {
    _m: new Map(),
    getItem(k) { return this._m.get(k) ?? null; },
    setItem(k,v) { this._m.set(k, String(v)); },
    removeItem(k) { this._m.delete(k); },
  };
  const { addInboxEntry, loadInbox, updateInboxEntry, expireInboxEntries, parseFileToClioMarker, isWhisperContext, FILE_CAP_PER_DAY } = mem;

  // marker parse
  const m = parseFileToClioMarker('Here is my answer. [FILE TO CLIO: meeting summary]');
  assert.equal(m.reason, 'meeting summary');
  assert.equal(parseFileToClioMarker('no marker'), null);

  // whisper blocked by source/context
  assert.equal(isWhisperContext('whisper', 'hi'), true);
  assert.equal(isWhisperContext('chat', 'private whisper note'), true);
  assert.equal(isWhisperContext('chat', 'normal text'), false);

  // add entry
  const r1 = addInboxEntry(seed, { author: 'Muse', text: 'Filed text', reason: 'test', source: 'chat', sourceId: 'muse', route: 'openrouter:deepseek/deepseek-chat (basic-run)', visitorNote: 'check' });
  assert.equal(r1.ok, true);
  assert.equal(r1.entry.status, 'pending');
  assert.equal(r1.entry.author, 'Muse');
  assert.match(r1.entry.route, /basic-run/);
  const inbox = loadInbox(seed);
  assert.equal(inbox.length, 1);

  // duplicate
  const rDup = addInboxEntry(seed, { author: 'Muse', text: 'Filed text', reason: 'test', source: 'chat', sourceId: 'muse', route: 'openrouter:deepseek/deepseek-chat (basic-run)' });
  assert.equal(rDup.ok, false);
  assert.equal(rDup.error, 'duplicate');

  // cap per author/day
  for (let i = 0; i < FILE_CAP_PER_DAY - 1; i++) {
    const r = addInboxEntry(seed, { author: 'Muse', text: `Filed ${i}`, reason: 't', source: 'chat', sourceId: 'muse', route: 'r' });
    assert.equal(r.ok, true);
  }
  const capped = addInboxEntry(seed, { author: 'Muse', text: 'over cap', reason: 't', source: 'chat', sourceId: 'muse', route: 'r' });
  assert.equal(capped.ok, false);
  assert.equal(capped.error, 'cap');
  // different author not capped
  const other = addInboxEntry(seed, { author: 'Clio', text: 'other author', reason: 't', source: 'chat', sourceId: 'clio', route: 'r' });
  assert.equal(other.ok, true);

  // accept/dismiss
  const accepted = updateInboxEntry(seed, inbox[0].id, { status: 'accepted', decision: 'accepted/promoted' });
  assert.equal(accepted.find(e => e.id === inbox[0].id).status, 'accepted');
  const dismissed = updateInboxEntry(seed, other.entry.id, { status: 'dismissed', decision: 'dismissed' });
  assert.equal(dismissed.find(e => e.id === other.entry.id).status, 'dismissed');

  // expiry only pending
  const oldPending = addInboxEntry(seed, { author: 'Zordon', text: 'old pending', reason: 't', source: 'chat', sourceId: 'z', route: 'r' });
  assert.equal(oldPending.ok, true);
  // force old timestamp
  const raw = loadInbox(seed).map(e => e.id === oldPending.entry.id ? { ...e, at: Date.now() - (20 * 86400000) } : e);
  // save via internal shape by reloading store through module saveInbox
  mem.saveInbox(seed, raw);
  const expired = expireInboxEntries(seed, 14, Date.now());
  assert.equal(expired.some(e => e.id === oldPending.entry.id), false);
  // accepted remains
  assert.equal(expired.some(e => e.id === inbox[0].id), true);
});
