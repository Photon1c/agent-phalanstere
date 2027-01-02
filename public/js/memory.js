// Shared house memory: a blackboard that sticks after reload.
// Addresses Zordon's #1 (memory that sticks), #4 (shared resources), and gives
// governance for who adds the next resident.
//
// Persisted in localStorage per-house-seed, capped, with meeting decisions auto-logged.
// Included in Zordon/others' system context as last N entries.

const KEY = seed => `phalanstere.memory.${seed || 'house'}`;
const DOC_KEY = seed => `phalanstere.doc.${seed || 'house'}`;
const INBOX_KEY = seed => `phalanstere.inbox.${seed || 'house'}`;
const MAX = 100;
const INBOX_MAX = 200;
export const FILE_TO_CLIO_RE = /\[FILE TO CLIO\s*:\s*([^\]]{0,240})\]/i;
export const FILE_CAP_PER_DAY = 3;
export const FILE_INBOX_EXPIRE_DAYS = 14;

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

function dayKey(at = Date.now()) {
  return new Date(at).toISOString().slice(0, 10);
}

export function loadInbox(seed) {
  const arr = loadRaw(INBOX_KEY(seed), []);
  return Array.isArray(arr) ? arr.slice(-INBOX_MAX) : [];
}

export function saveInbox(seed, entries) {
  saveRaw(INBOX_KEY(seed), (entries || []).slice(-INBOX_MAX));
}

export function inboxFiledCountForDay(entries, author, day = dayKey()) {
  const who = String(author || '');
  return (entries || []).filter(e => e && e.author === who && e.day === day && e.status !== 'dismissed').length;
}

export function canFileToClio(entries, author, day = dayKey(), cap = FILE_CAP_PER_DAY) {
  return inboxFiledCountForDay(entries, author, day) < cap;
}

export function addInboxEntry(seed, entry) {
  // entry: { author, text, reason, source, sourceId, route, createdAt, status }
  const all = loadInbox(seed);
  const now = Date.now();
  const e = {
    id: `${now}-${Math.random().toString(36).slice(2, 6)}`,
    type: 'filed',
    status: entry.status || 'pending', // pending | accepted | dismissed
    author: String(entry.author || 'unknown').slice(0, 40),
    text: String(entry.text || '').slice(0, 4000),
    reason: String(entry.reason || '').slice(0, 240),
    source: String(entry.source || 'chat').slice(0, 40), // chat | meeting | journal | visitor
    sourceId: String(entry.sourceId || '').slice(0, 120),
    route: String(entry.route || '').slice(0, 120),
    visitorNote: String(entry.visitorNote || '').slice(0, 500),
    decision: String(entry.decision || '').slice(0, 500),
    at: now,
    day: entry.day || dayKey(now),
  };
  if (!e.text) return { ok: false, error: 'empty', entries: all };
  if (!canFileToClio(all, e.author, e.day)) return { ok: false, error: 'cap', entries: all };
  // dedup same author/text/source within 5min
  const last = [...all].reverse().find(x => x && x.author === e.author && x.text === e.text && x.source === e.source);
  if (last && (now - (last.at || 0)) < 300000) return { ok: false, error: 'duplicate', entries: all };
  const next = [...all, e].slice(-INBOX_MAX);
  saveInbox(seed, next);
  return { ok: true, entry: e, entries: next };
}

export function updateInboxEntry(seed, id, patch = {}) {
  const all = loadInbox(seed);
  const next = all.map(e => {
    if (!e || e.id !== id) return e;
    const out = { ...e };
    if (patch.status) out.status = String(patch.status).slice(0, 20);
    if (Object.prototype.hasOwnProperty.call(patch, 'visitorNote')) out.visitorNote = String(patch.visitorNote || '').slice(0, 500);
    if (Object.prototype.hasOwnProperty.call(patch, 'decision')) out.decision = String(patch.decision || '').slice(0, 500);
    if (Object.prototype.hasOwnProperty.call(patch, 'resolvedAt')) out.resolvedAt = patch.resolvedAt;
    return out;
  });
  saveInbox(seed, next);
  return next;
}

export function removeInboxEntry(seed, id) {
  const next = loadInbox(seed).filter(e => e && e.id !== id);
  saveInbox(seed, next);
  return next;
}

export function expireInboxEntries(seed, maxAgeDays = FILE_INBOX_EXPIRE_DAYS, now = Date.now()) {
  const maxAgeMs = Math.max(1, maxAgeDays) * 86400000;
  const all = loadInbox(seed);
  const next = all.filter(e => {
    if (!e) return false;
    if (e.status !== 'pending') return true; // keep resolved for audit unless removed
    return (now - (e.at || 0)) < maxAgeMs;
  });
  if (next.length !== all.length) saveInbox(seed, next);
  return next;
}

export function parseFileToClioMarker(text) {
  const s = String(text || '');
  const m = s.match(FILE_TO_CLIO_RE);
  if (!m) return null;
  return { reason: String(m[1] || '').trim().slice(0, 240), raw: m[0] };
}

export function stripFileToClioMarker(text) {
  return String(text || '').replace(FILE_TO_CLIO_RE, '').trim();
}

export function isWhisperContext(source, text) {
  if (source === 'whisper') return true;
  const s = String(text || '');
  return /\bwhisper\b/i.test(s) && /\bprivate\b/i.test(s);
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
