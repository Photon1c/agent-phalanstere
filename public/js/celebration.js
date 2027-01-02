// House celebrations: residents gather, check in with each other, and toast the house.
// Simulation first, LLM last — free-tier routes only, no silent paid fallback.
// Whispers and private journals are never read or included.
import { lines, accounts, BASIC_RUN_ROUTE, isExplicitFreeRoute } from './lines.js';

export const CELEBRATION_ROOM_TYPES = ['dining', 'kitchen', 'breakroom', 'music', 'conservatory', 'meeting'];
export const DEFAULT_CELEBRATION = {
  title: 'New Year’s House Gathering',
  occasion: 'new-year',
  maxParticipants: 8,
  allowCheap: false, // free routes only unless the visitor explicitly opts in
};
export const OCCASIONS = {
  'new-year': 'New Year’s House Gathering',
  milestone: 'House Milestone Celebration',
  dinner: 'House Dinner & Check-in',
  'just-because': 'Just Because Gathering',
};

// Resolve a house-wide celebration line. Never falls back to a paid frontier tier.
// Tier "free" means $0.00; tier "cheap" is Basic Run/DeepSeek flash only when opted in;
// tier "none" means no LLM calls at all (residents still gather in simulation).
export function freeCelebrationPlan(state = lines, accountState = accounts, opts = {}) {
  const allowCheap = !!opts.allowCheap;
  const relay = state?.relay;

  // 1) Confirmed free local Ollama relay.
  if (relay?.providers?.ollama?.ready) {
    return {
      ok: true, tier: 'free', free: true, allowCheap,
      route: { ok: true, via: 'relay', provider: 'ollama', model: 'llama3.2', free: true, celebration: true, text: 'Free — local Ollama relay' },
      label: 'Free · local Ollama relay ($0.00)',
    };
  }

  // 2) Explicit free model from the cached live OpenRouter list.
  const models = state?.openrouterModels || [];
  const freeModel = models.find(m => m && (m.free === true || isExplicitFreeRoute(m.id, 'openrouter')));
  if (freeModel && accountState?.openrouter?.status?.()?.connected) {
    return {
      ok: true, tier: 'free', free: true, allowCheap,
      route: { ok: true, via: 'account', account: 'openrouter', model: freeModel.id, free: true, celebration: true, text: `Free — OpenRouter ${freeModel.id}` },
      label: `Free · OpenRouter ${freeModel.id} ($0.00)`,
    };
  }

  // 3) Opt-in cheap Basic Run (fractions of a cent, never frontier).
  if (allowCheap) {
    if (relay?.providers?.[BASIC_RUN_ROUTE.provider]?.ready) {
      return {
        ok: true, tier: 'cheap', free: false, allowCheap,
        route: { ok: true, via: 'relay', provider: BASIC_RUN_ROUTE.provider, model: BASIC_RUN_ROUTE.model, basicRun: true, celebration: true, text: `Basic Run — ${BASIC_RUN_ROUTE.provider}/${BASIC_RUN_ROUTE.model} (cheapest)` },
        label: `Cheap · Basic Run ${BASIC_RUN_ROUTE.provider}/${BASIC_RUN_ROUTE.model} (estimated, no free line)`,
      };
    }
    if (accountState?.deepseek?.status?.()?.connected) {
      return {
        ok: true, tier: 'cheap', free: false, allowCheap,
        route: { ok: true, via: 'account', account: 'deepseek', model: BASIC_RUN_ROUTE.model, basicRun: true, celebration: true, text: `Basic Run — DeepSeek ${BASIC_RUN_ROUTE.model} (cheapest)` },
        label: `Cheap · Basic Run DeepSeek ${BASIC_RUN_ROUTE.model} (estimated, no free line)`,
      };
    }
  }

  return {
    ok: false, tier: 'none', free: true, allowCheap, route: null,
    label: 'Simulation only ($0.00) — no free line connected; no model calls will be made',
    reason: allowCheap ? 'No free or Basic Run line connected.' : 'No free line connected. Enable “Allow cheap Basic Run” to use a fraction-of-a-cent model.',
  };
}

export function estimateCelebration(plan, participants = []) {
  const calls = plan?.ok ? Math.min(participants.length, DEFAULT_CELEBRATION.maxParticipants) : 0;
  if (!calls) return { micros: 0, known: true, local: true, calls: 0, tier: 'none', label: '$0.00 — free (simulation only)' };
  if (plan.free) return { micros: 0, known: true, local: true, calls, tier: 'free', label: '$0.00 — free route' };
  // Cheap opt-in: same DeepSeek flash estimate as Basic Run's pricingFor
  // ($0.28/M prompt, $1.10/M completion); a short check-in is ~200 chars + 40 output tokens.
  const inputTokens = Math.max(1, Math.ceil(200 / 4));
  const outputTokens = 40;
  const perCall = Math.round(inputTokens * 0.28 + outputTokens * 1.10);
  const micros = perCall * calls;
  return { micros, known: true, local: false, calls, tier: 'cheap', label: `about $${(micros / 1e6).toFixed(4)} (cheap Basic Run)` };
}

export function celebrationRoom(house) {
  const rooms = [...(house?.rooms?.values() || [])];
  for (const type of CELEBRATION_ROOM_TYPES) {
    const r = rooms.find(x => x.slot?.type === type && x.spots?.length);
    if (r) return r;
  }
  return rooms.find(x => x.spots?.length) || null;
}

export function celebrationPrompt({ title, agent, room, peers = [] }) {
  const others = peers.filter(n => n && n !== agent.data.name).slice(0, 6);
  return `You are ${agent.data.name} at the house celebration “${title}” in the ${room?.label || 'shared room'}. ` +
    `Residents gathered: ${others.length ? others.join(', ') : 'the house'}. ` +
    `In one short sentence (max 25 words), check in warmly with the others — one hope or gratitude for the house, or a toast. ` +
    `In character. No preamble, no stage directions, no mentioning any bill or model.`;
}

// Free, deterministic check-in when no model line is available (simulation first).
export function simulatedCheckIn(agent, room, title, index = 0, peers = []) {
  const name = agent?.data?.name || 'Resident';
  const other = peers.filter(n => n && n !== name)[index % Math.max(1, peers.filter(n => n && n !== name).length)] || 'everyone';
  const linesByIndex = [
    `Happy ${title.toLowerCase().includes('new year') ? 'New Year' : 'gathering'}, ${other} — glad to be in the ${room?.label || 'room'} with you.`,
    `Checking in from the ${room?.label || 'house'}: here's to keeping the doors open and the lights warm, ${other}.`,
    `Cheers, ${other}. Same house, another turn around the sun — still glad we're roommates.`,
    `Good to see everyone together. Here's to quiet rooms, honest ledgers, and ${other}'s company.`,
  ];
  return linesByIndex[index % linesByIndex.length];
}

export function shouldUseModel(plan) {
  return !!(plan?.ok && (plan.free || plan.allowCheap) && plan.route);
}

// Gather residents in one social room, exchange check-ins, and toast the house.
// `send(agent, prompt, route)` is injected for tests (defaults to ask with the route override).
export async function runCelebration({
  house,
  plan = freeCelebrationPlan(),
  title = DEFAULT_CELEBRATION.title,
  room = null,
  routine = null,
  send = null,
  onGather = () => {},
  onCheckIn = () => {},
  onNotice = () => {},
  onBoard = () => {},
  maxParticipants = DEFAULT_CELEBRATION.maxParticipants,
  gatherDelayMs = 0,
  now = Date.now(),
} = {}) {
  const venue = room || celebrationRoom(house);
  if (!venue) return { ok: false, reason: 'no room', checkIns: [], micros: 0, tier: plan?.tier || 'none' };
  const all = (house?.agents || []).slice();
  const names = all.map(a => a.data?.name).filter(Boolean);
  const participants = all.filter(a => !a.busy).slice(0, Math.max(1, maxParticipants));
  if (!participants.length) return { ok: false, reason: 'no available residents', checkIns: [], micros: 0, tier: plan?.tier || 'none', room: venue };

  // Gather: move everyone to the social room (never into a whisper/private channel).
  const spots = venue.spots || [];
  const taken = new Set();
  participants.forEach((a, i) => {
    const spot = spots.find(s => !s.busy && !taken.has(s)) || spots[i % Math.max(1, spots.length)];
    if (spot) {
      taken.add(spot);
      a.dwell = 25;
      a.goto?.(venue, spot);
      a.attending = true;
    }
  });
  onGather({ room: venue, participants, title });
  if (gatherDelayMs > 0) await new Promise(r => setTimeout(r, gatherDelayMs));

  const useModel = shouldUseModel(plan);
  const checks = [];
  let failedModel = false;
  for (let i = 0; i < participants.length; i++) {
    const a = participants[i];
    const st = routine?.stateFor?.(a);
    if (st && routine.cfg) {
      // Budget/rate caps still apply to model calls; free simulation check-ins don't spend calls.
      const gate = routine.canSpend ? routine.canSpend(st, routine.cfg, now) : { ok: true };
      if (useModel && !gate.ok) { failedModel = true; continue; }
      if (useModel) routine.noteSpend?.(st, now);
    }
    let text = '';
    let via = 'simulation';
    if (useModel && send) {
      try {
        const res = await send(a, celebrationPrompt({ title, agent: a, room: venue, peers: names }), plan.route);
        text = String(res?.text || '').trim().slice(0, 240);
        if (text) via = plan.tier;
      } catch { failedModel = true; }
    }
    if (!text) text = simulatedCheckIn(a, venue, title, i, names);
    a.bubble = text;
    a.attentionBubble = text;
    a.messages?.push({ role: 'assistant', content: text });
    checks.push({ name: a.data?.name || 'resident', text, via });
    onCheckIn({ agent: a, text, via, room: venue, title });
  }
  participants.forEach(a => { a.attending = false; a.dwell = Math.max(a.dwell || 0, 20); });
  const est = estimateCelebration({ ...plan, ok: useModel }, participants);
  const toastLine = `🎉 ${title}: ${participants.length} residents gathered in the ${venue.label} and checked in with each other (${est.label}).`;
  const result = {
    ok: true,
    title,
    room: venue,
    participants: participants.map(a => a.data?.name),
    checkIns: checks,
    tier: useModel ? plan.tier : 'none',
    micros: useModel ? est.micros : 0,
    label: useModel ? est.label : '$0.00 — free (simulation only)',
    simulationFallback: failedModel,
    toast: toastLine,
  };
  onNotice(result);
  onBoard(result);
  return result;
}
