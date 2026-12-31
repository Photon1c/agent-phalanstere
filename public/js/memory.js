// Shared house memory: a blackboard that sticks after reload.
// Addresses Zordon's #1 (memory that sticks), #4 (shared resources), and gives
// governance for who adds the next resident.
//
// Persisted in localStorage per-house-seed, capped, with meeting decisions auto-logged.
// Included in Zordon/others' system context as last N entries.

const KEY = seed => `phalanstere.memory.${seed || 'house'}`;
const DOC_KEY = seed => `phalanstere.doc.${seed || 'house'}`;
const MAX = 100;

function store() {
  try { return globalThis.localStorage; } catch { return null; }
}

function loadRaw(key, fallback) {
  try {
    const ls = store();
    if (!ls) return fallback;
    const v = ls.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch { return fallback; }
}

function saveRaw(key, val) {
  try { store()?.setItem(key, JSON.stringify(val)); } catch { /* full */ }
}

export function loadMemory(seed) {
  const arr = loadRaw(KEY(seed), []);
  return Array.isArray(arr) ? arr.slice(-MAX) : [];
}

export function saveMemory(seed, entries) {
  saveRaw(KEY(seed), entries.slice(-MAX));
}

export function addMemory(seed, entry) {
  // entry: { type: 'decision'|'note'|'meeting', author, text, at }
  const all = loadMemory(seed);
  const now = Date.now();
  const e = {
    id: `${now}-${Math.random().toString(36).slice(2,6)}`,
    type: entry.type || 'note',
    author: String(entry.author || 'house').slice(0, 40),
    text: String(entry.text || '').slice(0, 2000),
    at: now,
    day: entry.day || new Date().toISOString().slice(0,10),
  };
  if (!e.text) return all;
  // dedup: don't store identical text from same author within 5min
  const last = all[all.length - 1];
  if (last && last.author === e.author && last.text === e.text && (now - last.at) < 300000) return all;
  const next = [...all, e].slice(-MAX);
  saveMemory(seed, next);
  return next;
}

export function clearMemory(seed) {
  try { store()?.removeItem(KEY(seed)); } catch {}
  return [];
}

export function memorySummary(entries, n = 8) {
  return (entries || []).slice(-n).map(e => {
    const t = new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const who = e.author ? `${e.author}: ` : '';
    const kind = e.type === 'decision' ? '[decision] ' : e.type === 'meeting' ? '[meeting] ' : '';
    return `- ${e.day || ''} ${t} ${kind}${who}${e.text}`;
  }).join('\n');
}

// Shared doc (single text file) - Zordon's #4 tools
export function loadDoc(seed) {
  return loadRaw(DOC_KEY(seed), '');
}

export function saveDoc(seed, text) {
  saveRaw(DOC_KEY(seed), String(text).slice(0, 20000));
  return String(text).slice(0, 20000);
}
