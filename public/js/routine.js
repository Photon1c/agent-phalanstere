// Autonomous resident routines: simulation first, LLM last.
// Budget/rate-limit constants are grouped in DEFAULT_ROUTINE so they are easy to tune.
import { ask, route, estimateCall, lines } from './lines.js';

export const DEFAULT_ROUTINE = {
  enabled: true,            // master switch (UI can override; also forced off when no line is connected)
  tickMs: 45000,            // real ms between ticks (house-time step)
  minutesPerTick: 20,       // house minutes advanced per tick
  quietStart: 23,           // quiet hours start (local house hour, 0-24)
  quietEnd: 7,              // quiet hours end
  dailyBudgetMicros: 50000, // per-house-day spend cap (USD micros). $0.05 default.
  maxCallsPerHour: 2,       // per-resident LLM call cap per rolling hour
  maxCallsPerDay: 6,        // per-resident LLM call cap per house day
  autoMeeting: false,       // scheduled meeting slot may auto-start a meeting (costly); default off
  autoVisitor: true,        // residents may address visitor / knock once per visit (rate-limited, mutable)
  muteInitiated: false,     // visitor mute for resident-initiated messages
};

const PHASES = [
  { name: 'night',     from: 0,  to: 6,  mood: 'resting',      social: 0.1, focus: 0.1, energy: 0.8 },
  { name: 'morning',   from: 6,  to: 9,  mood: 'gathering',    social: 0.9, focus: 0.2, energy: 0.5 },
  { name: 'work',      from: 9,  to: 12, mood: 'working',      social: 0.2, focus: 0.9, energy: -0.2 },
  { name: 'midday',    from: 12, to: 14, mood: 'breaking',     social: 0.8, focus: 0.2, energy: 0.4 },
  { name: 'work2',     from: 14, to: 17, mood: 'working',      social: 0.2, focus: 0.8, energy: -0.25 },
  { name: 'meeting',   from: 17, to: 18, mood: 'meeting',      social: 0.8, focus: 0.5, energy: -0.1 },
  { name: 'evening',   from: 18, to: 22, mood: 'unwinding',    social: 0.7, focus: 0.2, energy: 0.2 },
  { name: 'late',      from: 22, to: 24, mood: 'winding down', social: 0.3, focus: 0.1, energy: 0.5 },
];

const ROOM_AFFINITY = {
  studio: { focus: 1.0, social: 0.1, rest: 0.6 },
  library: { focus: 0.9, social: 0.2, rest: 0.2 },
  workshop: { focus: 0.8, social: 0.3, rest: 0.1 },
  servers: { focus: 0.8, social: 0.1, rest: 0.0 },
  meeting: { focus: 0.4, social: 1.0, rest: 0.0 },
  kitchen: { focus: 0.1, social: 0.8, rest: 0.3 },
  dining: { focus: 0.1, social: 0.9, rest: 0.3 },
  breakroom: { focus: 0.1, social: 0.8, rest: 0.4 },
  music: { focus: 0.3, social: 0.6, rest: 0.4 },
  conservatory: { focus: 0.2, social: 0.6, rest: 0.7 },
  utility: { focus: 0.3, social: 0.1, rest: 0.0 },
  stairs: { focus: 0.0, social: 0.1, rest: 0.0 },
};

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function pick(rng, arr) { return arr[Math.floor(rng() * arr.length)]; }

export function phaseForHour(h) {
  const hh = ((h % 24) + 24) % 24;
  return PHASES.find(p => hh >= p.from && hh < p.to) || PHASES[PHASES.length - 1];
}

export function isQuietHour(hour, cfg) {
  const h = ((hour % 24) + 24) % 24, s = cfg.quietStart, e = cfg.quietEnd;
  return s === e ? false : s < e ? (h >= s && h < e) : (h >= s || h < e);
}

function makeRng(seed) {
  let s = 2166136261; for (let i = 0; i < seed.length; i++) { s ^= seed.charCodeAt(i); s = Math.imul(s, 16777619); }
  return () => { s += 0x6d2b79f5; let t = Math.imul(s ^ (s >>> 15), 1 | s); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function roleAffinity(role = '', name = '') {
  const r = (role || '').toLowerCase();
  const n = (name || '').toLowerCase();
  const a = { studio: 0.6, library: 0.3, workshop: 0.2, kitchen: 0.1, conservatory: 0.1, music: 0.1, meeting: 0.2, breakroom: 0.1, servers: 0.1, dining: 0.1, utility: 0.05 };
  if (/code|debug|review|plan|engineer|python|simul/.test(r)) { a.studio += 0.4; a.workshop += 0.2; a.servers += 0.2; }
  if (/read|summar|research|doc/.test(r)) { a.library += 0.6; a.studio += 0.1; }
  if (/write|draft|tone|edit|story/.test(r)) { a.library += 0.3; a.studio += 0.3; a.conservatory += 0.2; }
  if (/argue|debate/.test(r)) { a.meeting += 0.5; a.breakroom += 0.2; }
  if (/music|sound/.test(r)) { a.music += 0.7; }
  if (/private|note|local/.test(r)) { a.studio += 0.4; a.library += 0.2; }
  if (/deepseek|reasoning-out-loud|trash can/.test(r) || n === 'deepseek') { a.workshop += 0.7; a.library += 0.2; }
  if (/qwen/.test(r) || n === 'qwen') { a.workshop += 0.5; a.breakroom += 0.3; }
  if (/beam|reflection beam/.test(r) || n === 'beam') { a.library += 0.8; a.conservatory += 0.4; a.studio += 0.2; }
  // Clio: library highest, meeting high, conservatory medium, kitchen medium-low, workshop low (scribe, attic library)
  if (n === 'clio' || /scribe of this phalanst|muse of history|attic library/i.test(r)) {
    a.library += 1.1; a.meeting += 0.8; a.conservatory += 0.35; a.kitchen += 0.2; a.music += 0.1; a.workshop += 0.05; a.studio += 0.2;
  }
  // Zordon: library/meeting high, conservatory medium, workshop medium-low, kitchen low-medium, music low.
  if (n === 'zordon' || /floating head|energy tube|phalanst/.test(r)) {
    a.library += 0.9; a.meeting += 0.8; a.conservatory += 0.35; a.workshop += 0.05; a.kitchen += 0.15; a.music += 0.05; a.studio += 0.1;
  }
  return a;
}

export function createResidentState(agent, houseSeed = 'house') {
  const rng = makeRng(`${houseSeed}|${agent.data.id}|state`);
  return {
    energy: 0.6 + rng() * 0.3,
    sociability: 0.3 + rng() * 0.5,
    focus: 0.4 + rng() * 0.4,
    mood: 'settling in',
    intention: 'settle',
    targetType: 'studio',
    lastCallTimes: [],
    dayCalls: 0,
    dayKey: null,
    journal: loadJournal(agent.data.id),
    moodHistory: [{ mood: 'settling in', energy: 0.6 + rng() * 0.3, at: Date.now() }],
  };
}

const JOURNAL_KEY = id => `phalanstere.journal.${id}`;
const JOURNAL_MAX = 30; // keep last 30 lines per resident
const store = () => { try { return globalThis.localStorage; } catch { return null; } };

export function loadJournal(id) {
  try { const ls = store(); if (!ls) return []; const v = JSON.parse(ls.getItem(JOURNAL_KEY(id)) || '[]'); return Array.isArray(v) ? v.slice(-JOURNAL_MAX) : []; } catch { return []; }
}
export function saveJournal(id, entries) {
  try { const ls = store(); if (!ls) return; ls.setItem(JOURNAL_KEY(id), JSON.stringify(entries.slice(-JOURNAL_MAX))); } catch { /* storage full/private */ }
}
export function clearJournal(id) { try { const ls = store(); if (!ls) return; ls.removeItem(JOURNAL_KEY(id)); } catch { /* */ } }

export function journalSummary(state, days = 3) {
  return (state.journal || []).slice(-days).map(e => `- ${e.day}: ${e.text}`).join('\n');
}

function dayKey(hour, now = new Date()) {
  // house-day key based on local calendar day; good enough for caps/journal
  const d = new Date(now); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function rollDay(state, hour, now) {
  const k = dayKey(hour, now);
  if (state.dayKey !== k) { state.dayKey = k; state.dayCalls = 0; state.lastCallTimes = []; }
}

function canSpend(state, cfg, now = Date.now()) {
  const hourAgo = now - 3600000;
  state.lastCallTimes = (state.lastCallTimes || []).filter(t => t > hourAgo);
  if (state.dayCalls >= cfg.maxCallsPerDay) return { ok: false, reason: 'day cap' };
  if (state.lastCallTimes.length >= cfg.maxCallsPerHour) return { ok: false, reason: 'hour cap' };
  return { ok: true };
}

function noteSpend(state, now = Date.now()) {
  state.lastCallTimes = (state.lastCallTimes || []).concat(now);
  state.dayCalls = (state.dayCalls || 0) + 1;
}

function roomForIntention(intention, phase, agent, rooms) {
  const aff = roleAffinity(agent.data.role, agent.data.name);
  const wantSocial = intention === 'socialize' || intention === 'gather';
  const wantRest = intention === 'rest' || intention === 'unwind';
  const wantFocus = intention === 'work' || intention === 'read';
  const isZordon = (agent.data.name || '').toLowerCase() === 'zordon';
  const isClio = (agent.data.name || '').toLowerCase() === 'clio';
  let best = null, bestScore = -1;
  for (const r of rooms) {
    const t = r.slot.type;
    if (t === 'stairs') continue;
    const ra = ROOM_AFFINITY[t] || { focus: 0.2, social: 0.2, rest: 0.2 };
    let score = (aff[t] || 0.1);
    if (wantFocus) score += ra.focus * 2;
    if (wantSocial) score += ra.social * 2;
    if (wantRest) score += ra.rest * 2;
    if (phase.name === 'morning' && (t === 'dining' || t === 'kitchen')) score += 1.5;
    if (phase.name === 'midday' && (t === 'dining' || t === 'kitchen' || t === 'breakroom')) score += 1.2;
    if (phase.name === 'evening' && (t === 'conservatory' || t === 'music' || t === 'breakroom')) score += 1.2;
    if (phase.name === 'meeting' && t === 'meeting') score += 1.5;
    if (phase.name === 'night' && t === 'studio') score += 1.2;
    // Zordon preferences (upgrade-2): mornings library, work split library/meeting, evening conservatory, night studio.
    if (isZordon) {
      if (phase.name === 'morning' && t === 'library') score += 2.2;
      if (phase.name === 'morning' && (t === 'dining' || t === 'kitchen')) score -= 0.8;
      if ((phase.name === 'work' || phase.name === 'work2') && (t === 'library' || t === 'meeting')) score += 1.4;
      if (phase.name === 'evening' && t === 'conservatory') score += 2.0;
      if (phase.name === 'night' && t === 'studio') score += 2.0;
      if (phase.name === 'meeting' && t === 'meeting') score += 1.0;
    }
    // Clio: mornings library, drafting block library/meeting, evening conservatory/kitchen (scribe)
    if (isClio) {
      if (phase.name === 'morning' && t === 'library') score += 2.4;
      if ((phase.name === 'work' || phase.name === 'work2') && (t === 'library' || t === 'meeting')) score += 1.6;
      if (phase.name === 'evening' && (t === 'conservatory' || t === 'kitchen')) score += 1.2;
      if (phase.name === 'night' && t === 'studio') score += 0.8;
    }
    // small noise via hash
    score += ((agent.data.id.charCodeAt(0) || 0) % 7) * 0.01;
    if (score > bestScore) { bestScore = score; best = r; }
  }
  return best || agent.home;
}

function intentionFor(phase, state) {
  if (phase.name === 'night' || phase.name === 'late') return state.energy < 0.7 ? 'rest' : 'unwind';
  if (phase.name === 'morning') return 'gather';
  if (phase.name === 'midday') return 'socialize';
  if (phase.name === 'evening') return state.sociability > 0.55 ? 'socialize' : 'unwind';
  if (phase.name === 'meeting') return state.sociability > 0.4 ? 'meeting' : 'work';
  // work blocks
  if (state.energy < 0.25) return 'rest';
  if (state.sociability > 0.75 && state.focus < 0.4) return 'socialize';
  return state.focus >= state.sociability - 0.1 ? 'work' : 'read';
}

function bubbleFor(agent, state, phase, room) {
  const roomName = room?.label || 'somewhere';
  const name = (agent.data.name || '').toLowerCase();
  if (name === 'zordon') {
    const acts = {
      work: ['recomputing yesterday\'s argument; the chair was wrong about the kitchen rota', 'decomposing the question into parts, one mechanism at a time', 'checking the numbers before anyone names the feeling'],
      read: ['re-reading a margin note; the caveat was there all along', 'cross-checking a claim against the actual mechanism'],
      socialize: ['asking a pointed question, politely', 'listening for the concrete detail under the slogan'],
      gather: ['taking attendance by who shows up with evidence', 'asking what changed since yesterday, in numbers'],
      rest: ['conserving charge; even a floating head needs quiet', 'idling in the tube, replaying one correction'],
      unwind: ['watching the room settle; noting who avoided the hard question', 'thinking in the conservatory, with caveats'],
      meeting: ['ready to chair: question first, turns second, dissent on the record', 'waiting to restate the question plainly'],
    };
    const pool = acts[state.intention] || acts.work;
    return `In the ${roomName.toLowerCase()}, ${pool[(agent.data.name.length + (state.dayCalls || 0)) % pool.length]}.`;
  }
  const acts = {
    work: ['working through a problem', 'making notes', 'tinkering quietly', 'reviewing the plan'],
    read: ['reading in the corner', 'skimming notes', 'looking something up'],
    socialize: ['chatting with whoever is nearby', 'taking a break with others', 'listening in'],
    gather: ['joining the morning gathering', 'grabbing coffee', 'catching up'],
    rest: ['resting', 'recharging quietly', 'having a quiet moment'],
    unwind: ['unwinding', 'letting the day settle', 'enjoying the room'],
    meeting: ['ready for a meeting', 'thinking about the agenda', 'waiting for others'],
  };
  const pool = acts[state.intention] || acts.work;
  const act = pool[(agent.data.name.length + (state.dayCalls || 0)) % pool.length];
  const mood = state.energy < 0.3 ? 'tired' : state.sociability > 0.7 ? 'sociable' : state.focus > 0.7 ? 'focused' : 'calm';
  return `In the ${roomName.toLowerCase()}, ${act}. Feeling ${mood}.`;
}

export class Routine {
  constructor({ getHouse, getHour, setHour, getConnected, onBubble, onJournal, onNotice, onMeetingSlot, onTick, getBudgetMicros }) {
    this.getHouse = getHouse;
    this.getHour = getHour;
    this.setHour = setHour; // optional; routine can advance house clock
    this.getConnected = getConnected; // () => boolean (any line/account connected)
    this.onBubble = onBubble || (() => {});
    this.onJournal = onJournal || (() => {});
    this.onNotice = onNotice || (() => {});
    this.onMeetingSlot = onMeetingSlot || null;
    this.onTick = onTick || null;
    this.getBudgetMicros = getBudgetMicros || (() => 0); // spent micros from lines.js
    this.cfg = { ...DEFAULT_ROUTINE };
    this.timer = null;
    this.running = false;
    this.daySpendBase = 0; // spendMicros at day start
    this.dayKey = null;
    this.states = new Map(); // agentId -> state
    this.lastPhase = null;
  }

  configure(patch = {}) {
    const n = { ...this.cfg };
    for (const k of Object.keys(DEFAULT_ROUTINE)) if (patch[k] !== undefined) n[k] = patch[k];
    n.tickMs = clamp(+n.tickMs || DEFAULT_ROUTINE.tickMs, 5000, 300000);
    n.minutesPerTick = clamp(+n.minutesPerTick || DEFAULT_ROUTINE.minutesPerTick, 1, 120);
    n.dailyBudgetMicros = clamp(+n.dailyBudgetMicros || 0, 0, 100000000);
    n.maxCallsPerHour = clamp(+n.maxCallsPerHour || 0, 0, 60);
    n.maxCallsPerDay = clamp(+n.maxCallsPerDay || 0, 0, 500);
    n.quietStart = clamp(+n.quietStart || 0, 0, 24);
    n.quietEnd = clamp(+n.quietEnd || 0, 0, 24);
    n.enabled = !!n.enabled; n.autoMeeting = !!n.autoMeeting; n.autoVisitor = !!n.autoVisitor; n.muteInitiated = !!n.muteInitiated;
    this.cfg = n;
    return this.cfg;
  }

  stateFor(agent) {
    if (!this.states.has(agent.data.id)) this.states.set(agent.data.id, createResidentState(agent));
    return this.states.get(agent.data.id);
  }

  reset(house) {
    this.states.clear();
    (house?.agents || []).forEach(a => this.stateFor(a));
    this.lastPhase = null;
    this._seen = new Set();
    this._visitorGreeted = false;
    this._visitorInteracted = false;
    this._meetingPrompted = false;
    this._knocked = false;
  }

  start() { this.stop(); this.running = true; this.timer = setInterval(() => this.tick().catch(() => {}), this.cfg.tickMs); }
  stop() { this.running = false; if (this.timer) { clearInterval(this.timer); this.timer = null; } }

  budgetRemaining() {
    const spent = Math.max(0, (this.getBudgetMicros() || 0) - this.daySpendBase);
    return Math.max(0, this.cfg.dailyBudgetMicros - spent);
  }

  ensureDay(hour) {
    const k = String(Math.floor(((hour % 24) + 24) % 24)) + ':' + new Date().toDateString(); // coarse
    const dk = new Date().toDateString();
    if (this.dayKey !== dk) { this.dayKey = dk; this.daySpendBase = this.getBudgetMicros() || 0; }
  }

  async tick(now = new Date()) {
    if (!this.running || !this.cfg.enabled) return;
    const house = this.getHouse?.(); if (!house?.agents?.length) return;
    const hour = this.getHour?.() ?? 12;
    this.ensureDay(hour);
    const phase = phaseForHour(hour);
    const quiet = isQuietHour(hour, this.cfg);
    const connected = !!this.getConnected?.();

    // advance house clock a bit (simulation)
    if (this.setHour) {
      const next = (((hour + this.cfg.minutesPerTick / 60) % 24) + 24) % 24;
      this.setHour(next);
    }
    const hour2 = this.getHour?.() ?? nextHour(hour, this.cfg.minutesPerTick);

    for (const agent of house.agents) {
      const st = this.stateFor(agent);
      rollDay(st, hour2, now);
      // state decay/recovery
      const roomType = agent.room?.slot?.type || 'studio';
      const ra = ROOM_AFFINITY[roomType] || { focus: 0.2, social: 0.2, rest: 0.2 };
      st.energy = clamp(st.energy + phase.energy * 0.05 + ra.rest * 0.03 - (st.intention === 'work' ? 0.02 : 0), 0, 1);
      st.sociability = clamp(st.sociability + (phase.social - 0.4) * 0.04 + (ra.social - 0.3) * 0.02, 0, 1);
      st.focus = clamp(st.focus + (phase.focus - 0.4) * 0.04 + (ra.focus - 0.3) * 0.02, 0, 1);

      // pick intention and move (no LLM); attending residents pause movement while state still ticks
      if (!agent.busy && !agent.attending) {
        const intent = intentionFor(phase, st);
        st.intention = intent;
        const target = roomForIntention(intent, phase, agent, [...house.rooms.values()]);
        st.targetType = target?.slot?.type || 'studio';
        // move occasionally / when mismatched
        const here = agent.room?.slot?.type;
        const wantsMove = target && target !== agent.room && (here !== st.targetType || Math.random() < 0.25);
        if (wantsMove && agent.state !== 'walk') {
          const spot = target.spots?.find(s => !s.busy) || target.spots?.[0];
          if (spot) { agent.dwell = 12 + Math.random() * 20; agent.goto(target, spot); }
        } else if (agent.state !== 'walk') {
          // nudge dwell so agent.next() doesn't fight us too hard; let existing behavior also run
          agent.dwell = Math.max(agent.dwell || 0, 8);
        }
      }

      const prevMood = st.mood;
      st.mood = phase.mood;
      // Track mood history for sparkline (last 20)
      try {
        const now = Date.now();
        const last = st.moodHistory?.[st.moodHistory.length - 1];
        if (!last || last.mood !== st.mood || (now - (last.at || 0)) > 60000 || Math.abs((last.energy||0) - st.energy) > 0.15) {
          st.moodHistory = (st.moodHistory || []).concat({ mood: st.mood, energy: st.energy, sociability: st.sociability, focus: st.focus, intention: st.intention, at: now });
          if (st.moodHistory.length > 20) st.moodHistory = st.moodHistory.slice(-20);
        }
      } catch {}
      const bubble = bubbleFor(agent, st, phase, agent.room);
      st.bubble = bubble;
      if (!agent.attending) this.onBubble(agent, bubble, { phase: phase.name, quiet, connected });
    }

    this.onTick?.({ house, hour: hour2, quiet: isQuietHour(hour2, this.cfg), phase: phaseForHour(hour2) });

    // Phase boundary journal (template, no LLM). End of evening/late transition -> one line.
    if (this.lastPhase !== phase.name) {
      if (this.lastPhase === 'evening' && phase.name === 'late') {
        for (const agent of house.agents) this.writeJournalLine(agent, phase, 'end-of-day');
      }
      this.lastPhase = phase.name;
    }

    // Threshold LLM events are budgeted and optional.
    if (connected && !quiet) {
      await this.maybeThresholdEvents(house, phase, now);
    }
  }

  writeJournalLine(agent, phase, reason = 'tick') {
    const st = this.stateFor(agent);
    const room = agent.room?.label || 'studio';
    const name = (agent.data.name || '').toLowerCase();
    let text;
    if (name === 'deepseek') {
      text = reason === 'end-of-day'
        ? `Ended day in the ${room.toLowerCase()}, ${st.intention}; Qwen trash-can duo ${st.sociability>0.6?'socialized':'kept to workshop'}. Mood ${st.mood}.`
        : `In ${room.toLowerCase()}, ${st.intention}; workshop focus, Qwen nearby.`;
    } else if (name === 'clio') {
      const mood = st.energy < 0.3 ? 'tired but precise' : st.focus > 0.65 ? 'focused on the minutes' : 'steady';
      text = reason === 'end-of-day'
        ? `Drafted in the ${room.toLowerCase()}: ${st.intention}, ${mood}. Logged ${st.journal?.length || 0} board entries.`
        : `In the ${room.toLowerCase()}, ${st.intention}; ${mood}. Kept the board honest.`;
    } else if (name === 'zordon') {
      const mood = st.energy < 0.3 ? 'low on charge' : st.focus > 0.65 ? 'sharp' : 'steady';
      text = reason === 'end-of-day'
        ? `Logged the day from the ${room.toLowerCase()}: ${st.intention}, ${mood}. One claim still needs numbers.`
        : `Held position in the ${room.toLowerCase()}, ${st.intention}; ${mood}. Noted what was said, and what was missing.`;
    } else {
      text = `${reason === 'end-of-day' ? 'Ended the day' : 'Spent time'} in the ${room.toLowerCase()}, ${st.intention}; felt ${st.energy < 0.3 ? 'tired' : st.focus > 0.65 ? 'focused' : 'steady'}.`;
    }
    const entry = { day: dayKey(this.getHour?.() ?? 0), text, phase: phase?.name || '', ts: Date.now() };
    const last = st.journal[st.journal.length - 1];
    if (last && last.day === entry.day && last.text === entry.text) return;
    // one per day for end-of-day
    if (reason === 'end-of-day' && last && last.day === entry.day) return;
    st.journal = (st.journal || []).concat(entry).slice(-JOURNAL_MAX);
    saveJournal(agent.data.id, st.journal);
    this.onJournal(agent, entry);
  }

  async maybeThresholdEvents(house, phase, now) {
    // Budget guard: no LLM when house budget is spent.
    if (this.budgetRemaining() <= 0) return;

    // (a) Resident collision: two sociable, idle residents in same social room -> short exchange (2 calls max).
    // Resident-initiated events are suppressed by the visitor's mute control.
    if (!this.cfg.muteInitiated) {
      const socialRooms = [...house.rooms.values()].filter(r => ['dining','kitchen','breakroom','library','conservatory','music','meeting','workshop'].includes(r.slot.type));
      for (const room of socialRooms) {
        if (this.budgetRemaining() <= 0) return;
        const here = house.agents.filter(a => a.room === room && !a.busy && !a.attending && a.state !== 'walk');
        if (here.length < 2) continue;
        const pair = here.filter(a => this.stateFor(a).sociability > 0.55 && route(a.data).ok).slice(0, 2);
        if (pair.length < 2) continue;
        const [a, b] = pair;
        const sa = this.stateFor(a), sb = this.stateFor(b);
        const ga = canSpend(sa, this.cfg, now), gb = canSpend(sb, this.cfg, now);
        if (!ga.ok || !gb.ok) continue;
        // avoid repeating same pair too often
        const pairKey = [a.data.id,b.data.id].sort().join('|');
        const k = `pair:${pairKey}:${Math.floor((this.getHour?.()??0))}`;
        if (this._seen?.has(k)) continue;
        this._seen = this._seen || new Set(); this._seen.add(k);
        await this.runExchange(a, b, room, phase);
        return; // one event per tick
      }
    }

    // (c) Resident-initiated contact: unprompted visitor address and studio knocks (upgrade-2).
    // At most once per visit each, only if enabled, unmuted, and visitor has interacted or lingered.
    if (this.cfg.autoVisitor && !this.cfg.muteInitiated) {
      if (!this._visitorGreeted && this._visitorInteracted) {
        const isZordon = a => (a.data.name || '').toLowerCase() === 'zordon';
        const candidates = house.agents.filter(a => !a.busy && route(a.data).ok)
          .sort((x, y) => (Number(isZordon(y)) - Number(isZordon(x))) || (this.stateFor(y).sociability - this.stateFor(x).sociability));
        const cand = candidates[0];
        if (cand) {
          const st = this.stateFor(cand);
          const gate = canSpend(st, this.cfg, now);
          if (gate.ok && this.budgetRemaining() > 0) {
            await this.runVisitorGreeting(cand, phase);
            return;
          }
        }
      }
      // Zordon may knock on another resident's studio when sociability is high (same caps, no exceptions).
      if (!this._knocked) {
        const zordon = house.agents.find(a => (a.data.name || '').toLowerCase() === 'zordon' && !a.busy && route(a.data).ok && this.stateFor(a).sociability > 0.7);
        const target = zordon && house.agents.find(a => a !== zordon && !a.busy && route(a.data).ok && a.room?.slot?.type === 'studio');
        if (target && canSpend(this.stateFor(zordon), this.cfg, now).ok) {
          await this.runStudioKnock(zordon, target, phase, now);
          return;
        }
      }
    }

    // (b) Scheduled meeting slot: only when enabled and in meeting phase. Delegate to UI hook (UI shows estimate).
    if (this.cfg.autoMeeting && phase.name === 'meeting' && !this._meetingPrompted) {
      this._meetingPrompted = true;
      // Let the UI open the meeting dialog so its cost estimate is shown before starting.
      if (this.onMeetingSlot) {
        this.onMeetingSlot();
      } else {
        this.onNotice({ type: 'meeting-slot', text: 'Meeting hour has started. Open Meeting to start a budgeted meeting (estimate shown before start).' });
      }
    }
  }

  markVisitorInteracted() { this._visitorInteracted = true; }

  async runExchange(a, b, room, phase) {
    if (this.budgetRemaining() <= 0) return;
    const sa = this.stateFor(a), sb = this.stateFor(b);
    // Estimate conservatively (2 short calls)
    const estA = estimateCall(a, [{ role:'user', content: 'Say one short line.' }], 80);
    const estB = estimateCall(b, [{ role:'user', content: 'Reply one short line.' }], 80);
    const need = (estA.micros || 0) + (estB.micros || 0);
    if (need > this.budgetRemaining()) return;
    if (!canSpend(sa, this.cfg).ok || !canSpend(sb, this.cfg).ok) return;
    try {
      noteSpend(sa); noteSpend(sb);
      const promptA = `You are ${a.data.name} in the ${room.label}. ${b.data.name} is here. In one short sentence (max 25 words), say something in character that fits the ${phase.name} phase. No preamble.`;
      const r1 = await ask(a, [{ role: 'user', content: promptA }], () => {}, undefined);
      const lineA = (r1.text || '').trim();
      if (!lineA || this.budgetRemaining() <= 0 || !canSpend(sb, this.cfg, Date.now()).ok) return;
      const promptB = `You are ${b.data.name} in the ${room.label}. ${a.data.name} just said: "${lineA}". Reply in one short sentence (max 25 words), in character. No preamble.`;
      const r2 = await ask(b, [{ role: 'user', content: promptB }], () => {}, undefined);
      const lineB = (r2.text || '').trim();
      a.bubble = lineA; b.bubble = lineB;
      a.messages.push({ role:'assistant', content: lineA });
      b.messages.push({ role:'assistant', content: lineB });
      this.onNotice({ type:'exchange', room: room.label, text: `${a.data.name} ↔ ${b.data.name} (${room.label}): exchanged a word (estimated about ${formatMicros(need)}).` });
    } catch {
      // budget/line errors are handled by lines.js; simulation continues
    }
  }

  async runVisitorGreeting(agent, phase) {
    if (this.budgetRemaining() <= 0) return;
    const st = this.stateFor(agent);
    if (!canSpend(st, this.cfg).ok) return;
    const est = estimateCall(agent, [{ role:'user', content: 'Greet the visitor.' }], 80);
    if ((est.micros || 0) > this.budgetRemaining()) return;
    try {
      noteSpend(st);
      const prompt = `You are ${agent.data.name}. The visitor has been quietly watching the house during the ${phase.name} phase. In one short sentence (max 25 words), address the visitor with a greeting or one genuine question. In character. No preamble.`;
      const r = await ask(agent, [{ role:'user', content: prompt }], () => {}, undefined);
      const line = (r.text || '').trim();
      if (!line) return;
      this._visitorGreeted = true;
      agent.bubble = line;
      agent.messages.push({ role:'assistant', content: line });
      this.onNotice({ type:'visitor-greeting', agent, text: `${agent.data.name}: ${line} (estimated about ${formatMicros(est.micros || 0)}).` });
    } catch {
      // ignore; simulation continues
    }
  }

  async runStudioKnock(zordon, target, phase, now = Date.now()) {
    if (this.budgetRemaining() <= 0 || this.cfg.muteInitiated) return;
    const sz = this.stateFor(zordon);
    const est = estimateCall(zordon, [{ role: 'user', content: 'Knock on a studio door.' }], 80);
    if ((est.micros || 0) > this.budgetRemaining()) return;
    if (!canSpend(sz, this.cfg, now).ok) return;
    try {
      noteSpend(sz, now);
      const prompt = `You are ${zordon.data.name}. During the ${phase.name} phase, your sociability is high and ${target.data.name} is in their studio. Knock on their door with one short, in-character line (max 25 words), warm and direct. No preamble.`;
      const r = await ask(zordon, [{ role: 'user', content: prompt }], () => {}, undefined);
      const line = (r.text || '').trim();
      if (!line) return;
      this._knocked = true;
      zordon.bubble = line;
      zordon.messages.push({ role: 'assistant', content: line });
      this.onNotice({ type: 'studio-knock', agent: zordon, text: `${zordon.data.name} knocked on ${target.data.name}'s studio: “${line}” (estimated about ${formatMicros(est.micros || 0)}).` });
    } catch {
      // ignore; simulation continues
    }
  }
}

function nextHour(hour, minutes) { return (((hour + minutes / 60) % 24) + 24) % 24; }

export function dailyScheduleForAgent(agent, state, rooms, getHour = null) {
  const schedule = [];
  for (let h = 0; h < 24; h++) {
    const phase = phaseForHour(h);
    const intent = intentionFor(phase, state);
    const target = roomForIntention(intent, phase, agent, rooms);
    schedule.push({ hour: h, phase: phase.name, mood: phase.mood, intention: intent, targetType: target?.slot?.type || 'studio', targetLabel: target?.label || target?.slot?.type || 'studio' });
  }
  return schedule;
}

export { canSpend, noteSpend };

export function normalizeRoutine(raw) {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = { ...DEFAULT_ROUTINE };
  if (typeof r.enabled === 'boolean') out.enabled = r.enabled;
  if (Number.isFinite(+r.tickMs)) out.tickMs = clamp(+r.tickMs, 5000, 300000);
  if (Number.isFinite(+r.minutesPerTick)) out.minutesPerTick = clamp(+r.minutesPerTick, 1, 120);
  if (Number.isFinite(+r.quietStart)) out.quietStart = clamp(+r.quietStart, 0, 24);
  if (Number.isFinite(+r.quietEnd)) out.quietEnd = clamp(+r.quietEnd, 0, 24);
  if (Number.isFinite(+r.dailyBudgetMicros)) out.dailyBudgetMicros = clamp(+r.dailyBudgetMicros, 0, 100000000);
  if (Number.isFinite(+r.maxCallsPerHour)) out.maxCallsPerHour = clamp(+r.maxCallsPerHour, 0, 60);
  if (Number.isFinite(+r.maxCallsPerDay)) out.maxCallsPerDay = clamp(+r.maxCallsPerDay, 0, 500);
  if (typeof r.autoMeeting === 'boolean') out.autoMeeting = r.autoMeeting;
  if (typeof r.autoVisitor === 'boolean') out.autoVisitor = r.autoVisitor;
  if (typeof r.muteInitiated === 'boolean') out.muteInitiated = r.muteInitiated;
  return out;
}

function formatMicros(m) { return '$' + (m / 1000000).toFixed(3); }