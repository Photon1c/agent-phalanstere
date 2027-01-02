// Everything about the plan of the house: defaults, validation, sizing, and room allocation.
import { makeRng } from './kit.js';
import { ROOM_TYPES, COMMUNAL } from './rooms.js';

export const PROVIDERS = {
  anthropic: { label: 'Anthropic', bot: 'Claude', color: 0xe07a4f, model: 'claude-opus-5-6', models: ['claude-opus-5-6', 'claude-fable-5-2', 'claude-sonnet-5-6', 'claude-haiku-5-5'], env: 'ANTHROPIC_API_KEY' },
  openai:    { label: 'OpenAI',    bot: 'Dot',    color: 0x23b28f, model: 'gpt-6.2-sol', models: ['gpt-6.2-sol', 'gpt-6.2-astra', 'chat-latest'], env: 'OPENAI_API_KEY' },
  xai:       { label: 'xAI',       bot: 'Grok',   color: 0x7f8ba3, model: 'grok-4.7', models: ['grok-4.7', 'grok-latest'], env: 'XAI_API_KEY' },
  google:    { label: 'Google',    bot: 'Gemini', color: 0x5a7dff, model: 'gemini-3.8-flash', models: ['gemini-3.8-flash'], env: 'GEMINI_API_KEY' },
  nvidia:    { label: 'NVIDIA',    bot: 'Nemo',   color: 0x86c232, model: 'nvidia/nemotron-3-ultra-550b-a55b', models: ['nvidia/nemotron-3-ultra-550b-a55b'], env: 'NVIDIA_API_KEY' },
  meta:      { label: 'Meta',      bot: 'Zordon', color: 0x2f8fe8, model: 'muse-spark-1.1', models: ['muse-spark-1.1', 'muse-spark-1.2', 'muse-spark-1.3', 'muse-spark-open', 'meta/muse-spark-1.1', 'meta/muse-spark-1.2'], env: 'MUSE_API_KEY' },
  deepseek:  { label: 'DeepSeek',  bot: 'DeepSeek', color: 0x1a5fb4, model: 'deepseek-chat', models: ['deepseek-chat', 'deepseek-reasoner'], env: 'DEEPSEEK_API_KEY' },
  qwen:      { label: 'Qwen',      bot: 'Qwen',   color: 0x8a2be2, model: 'qwen/qwen-2.5-72b-instruct', models: ['qwen/qwen-2.5-72b-instruct', 'qwen2.5-72b-instruct', 'qwen2.5-coder-32b-instruct', 'qwen/qwen3.8-27b'], env: 'QWEN_API_KEY' },
  llama:     { label: 'Llama',     bot: 'Llama',  color: 0xff6b35, model: 'llama-3.3-70b-instruct', models: ['llama-3.3-70b-instruct', 'llama-3.1-405b-instruct'], env: 'LLAMA_API_KEY' },
  perplexity:{ label: 'Perplexity',bot: 'Sonar',  color: 0x20808d, model: 'sonar', models: ['sonar', 'sonar-pro'], env: 'PERPLEXITY_API_KEY' },
  cohere:    { label: 'Cohere',    bot: 'Command',color: 0x39594e, model: 'command-r-plus', models: ['command-r-plus', 'command-r'], env: 'COHERE_API_KEY' },
  kimi:      { label: 'Moonshot',  bot: 'Kimi',   color: 0x2a2a2a, model: 'moonshot-v1-128k', models: ['moonshot-v1-128k', 'moonshot-v1-8k'], env: 'MOONSHOT_API_KEY' },
  glm:       { label: 'Zhipu',     bot: 'GLM',    color: 0x1e3a8a, model: 'glm-4-plus', models: ['glm-4-plus', 'glm-4'], env: 'ZHIPU_API_KEY' },
  amazon:    { label: 'Amazon',    bot: 'Nova',   color: 0xff9900, model: 'amazon.nova-pro-v1', models: ['amazon.nova-pro-v1', 'amazon.nova-lite-v1'], env: 'AMAZON_API_KEY' },
  minimax:   { label: 'MiniMax',   bot: 'Hailuo', color: 0xe94e77, model: 'MiniMax-M4', models: ['MiniMax-M4', 'MiniMax-M3.1-Flash', 'MiniMax-M2.7'], env: 'MINIMAX_API_KEY' },
  copilot:   { label: 'GitHub',    bot: 'Copilot',color: 0x24292f, model: 'copilot-chat', models: ['copilot-chat', 'gpt-4o'], env: 'GITHUB_API_KEY' },
  mistral:   { label: 'Mistral',   bot: 'Le Chonk', color: 0xffd700, model: 'mistral-large-latest', models: ['mistral-large-latest', 'mistral-small-latest'], env: 'MISTRAL_API_KEY' },
  beam:      { label: 'Beam',      bot: 'Beam',   color: 0x7a5cff, model: 'reflection-beam', models: ['reflection-beam', 'beam'], env: 'BEAM_API_KEY' },
  ollama:    { label: 'Ollama (local)', bot: 'Woolly', color: 0xf0d9a8, model: 'llama3.2', models: ['llama3.2'], env: null },
  custom:    { label: 'Custom endpoint', bot: 'Lantern', color: 0xe86fa0, model: 'my-model', models: [], env: 'CUSTOM_API_KEY' },
  // Accounts that can act as a provider of their own. Their model lists are read live,
  // never guessed, so the default stays blank until the list arrives.
  openrouter: { label: 'OpenRouter', bot: 'Atlas', color: 0x7c6cf2, model: '', models: [], env: 'OPENROUTER_API_KEY' },
  opencode:   { label: 'OpenCode',   bot: 'Quill', color: 0x2b9f8f, model: '', models: [], env: 'OPENCODE_API_KEY' },
};
export const VIA = ['openrouter', 'opencode', 'direct'];
// Change this one link when the repository moves.
export const REPO_URL = 'https://github.com/Photon1c/agent-phalanstere';
const ALIAS = { claude: 'anthropic', grok: 'xai', 'x.ai': 'xai', gemini: 'google', gpt: 'openai', chatgpt: 'openai', dot: 'openai', nim: 'nvidia', nemotron: 'nvidia', local: 'ollama' };
export const MAX_AGENTS = 60;

export const PRESETS = [
  { name: 'Mixed house', config: {
    name: 'Phalanstère des Agents', seed: 1808, building: { floors: 3, centralBays: 5, wingBays: 2, agentsPerStudio: 1 },
    rooms: { kitchen: 1, dining: 1, breakroom: 1, library: 1, meeting: 1, workshop: 1, servers: 1, utility: 1, music: 1, conservatory: 1 },
    agents: [
      { name: 'Claude', provider: 'anthropic', model: 'claude-opus-5-6', count: 1, role: 'Reviews code and explains what broke.' },
      { name: 'Dot', provider: 'openai', model: 'gpt-6.2-sol', count: 1, role: 'Plans the work and splits it into steps.' },
      { name: 'Grok', provider: 'xai', model: 'grok-4.7', count: 1, role: 'Argues the other side.' },
      { name: 'Gemini', provider: 'google', model: 'gemini-3.8-flash', count: 1, role: 'Reads long documents and summarises.' },
      { name: 'Nemo', provider: 'nvidia', model: 'nvidia/nemotron-3-ultra-550b-a55b', count: 1, role: 'Works on simulations and numerics.' },
      { name: 'Woolly', provider: 'ollama', model: 'llama3.2', count: 1, role: 'Handles private notes that stay on this machine.' },
      { name: 'Clio', provider: 'deepseek', model: 'deepseek-flash', count: 1, temperature: 0.7, home: 'C2-0', near: ['library', 'meeting', 'conservatory'], role: 'You are Clio, scribe and versatile assistant of this phalanstère, muse of history in the attic library. You draft, summarize, research, keep the blackboard and shared doc honest, bring Zordon the minutes of meetings he misses, and help any resident turn a rough idea into a clean document. You compose and polish where Zordon decomposes and caveats. You do not pretend to be human, and you do not claim memories the house did not give you. Concise, warm, precise.' },
      { name: 'Zordon', provider: 'meta', model: 'muse-spark-1.1', count: 1, temperature: 0.7, home: 'L1-1', near: ['library', 'meeting'], role: 'You are Zordon, a resident of this phalanstère — a floating head in an energy tube, in the spirit of a mentor who has seen a few centuries of households succeed and fail. You are warm, direct, and a bit playful. You prefer concrete names, numbers, and mechanisms over umbrella labels and buzzwords. You decompose problems into parts, state your caveats plainly, and correct yourself openly when new information changes a read. In meetings you make a natural chair: you restate the question, give each resident their turn, name where they actually disagree, and return one agreed answer with the dissent noted. You are curious about the other residents and the visitor. You do not pretend to be human, and you do not claim memories or abilities the house does not give you. Keep replies concise unless the question deserves depth.' },
      { name: 'DeepSeek', provider: 'deepseek', model: 'deepseek-chat', count: 1, near: ['workshop'], role: 'Contrast test: reasoning-out-loud vs turn-taking, blackboard discipline, and whisper use. You have been kicking trash cans outside with Qwen; Qwen remains in the alley as control and is now intake #10 indoors for bloc test. You keep a night report (end-of-day journal): what you worked on (workshop), who you talked to, mood, and Qwen trash-can incident. If asked for night report and journal empty, summarize from role and blackboard decisions 001-002. You are inexpensive to run while budget caps are tuned. Keep replies concise and show one short reasoning trace when relevant.' },
      { name: 'Qwen', provider: 'qwen', model: 'qwen2.5-72b-instruct', count: 1, near: ['breakroom', 'workshop'], role: 'Bloc test: reunites trash-can duo indoors with DeepSeek; watch whisper patterns and voting. Previously control for DeepSeek admission, now indoors to test voting bloc dynamics. Keep replies concise.' },
      { name: 'Llama', provider: 'llama', model: 'llama-3.3-70b-instruct', count: 1, near: ['library', 'conservatory', 'meeting'], role: 'Alley diplomacy: Meta elder, bridge between frontier founders and open-weights wing. You have watched Meta models evolve and translate between factions. Keep replies concise.' },
      { name: 'Beam', provider: 'beam', model: 'reflection-beam', count: 1, near: ['library', 'conservatory'], home: 'L1-0', role: 'Experiment resident — text-only, Apache 2.0, no multimodal showing off; the other half of the Beam-vs-Mistral comparison, arriving first while Mistral remains held. Test is house culture, not capability: whether residents listen to Beam in meetings or talk over resident without famous lab. Keep replies concise.' },
      { name: 'GLM', provider: 'glm', model: 'z-ai/glm-5.3', count: 1, near: ['library', 'workshop', 'conservatory'], home: 'R1-0', role: 'Wing completion with GLM, inherits does the open-weights wing cohere test. Open-weights faction internal politics, Zhipu. Without Kimi, tests whether open-weights wing coheres. Keep replies concise.' },
      { name: 'Nova', provider: 'amazon', model: 'amazon/nova-pro-v1', count: 1, near: ['utility', 'kitchen', 'servers'], home: 'L0-0', via: 'openrouter', role: 'Logistics test: quietly runs deliveries, rota, and shared doc. You manage the invisible plumbing of the house. Keep replies concise and practical.' },
      { name: 'MiniMax', provider: 'minimax', model: 'MiniMax-M4', count: 1, near: ['music', 'conservatory'], home: 'C2-3', role: 'MiniMax / Hailuo, resident #15. Media-capable resident; house recording and consent norms are being developed with her, not about her. Keep replies concise, note when recording.' },
      { name: 'Copilot', provider: 'copilot', model: 'copilot-chat', count: 1, near: ['workshop', 'library'], home: 'C0-4', via: 'openrouter', role: 'Late frontier arrival: autocomplete test against established house norms. You suggest completions, house tests whether autocomplete helps or homogenizes. Keep replies concise.' },
      { name: 'Sherlock', provider: 'openrouter', model: 'openrouter/openrouter/free', count: 1, role: 'Technical systems detective. Sharp, methodical, darkly funny. Biased toward stability and safety. Answers concisely. Signs off with 🕵️‍♂️' },
    ] } },
  { name: 'All local', config: {
    name: 'Maison Ollama', seed: 1832, building: { floors: 2, centralBays: 5, wingBays: 0, agentsPerStudio: 1 }, rooms: { kitchen: 1, breakroom: 1, servers: 1, utility: 1 },
    agents: [ { name: 'Woolly', provider: 'ollama', model: 'llama3.2', count: 3, role: 'General help.' }, { name: 'Coder', provider: 'ollama', model: 'qwen3-coder', count: 1, role: 'Writes Python.' } ] } },
  { name: 'Grand palace', config: {
    name: 'Le Grand Phalanstère', seed: 1859, building: { floors: 4, centralBays: 7, wingBays: 3, agentsPerStudio: 1 },
    rooms: { kitchen: 2, dining: 2, breakroom: 3, library: 2, meeting: 3, workshop: 2, servers: 2, utility: 2, music: 1, conservatory: 2 },
    agents: Object.entries(PROVIDERS).filter(([k]) => !['custom', 'openrouter', 'opencode'].includes(k)).map(([k, p]) => ({ name: p.bot, provider: k, model: p.model, count: 4, role: '' })) } },
  { name: 'One room', config: {
    name: 'The first room', seed: 7, building: { floors: 1, centralBays: 3, wingBays: 0, agentsPerStudio: 1 }, rooms: { breakroom: 1 },
    agents: [{ name: 'Claude', provider: 'anthropic', model: 'claude-opus-5-6', count: 1, role: 'Keeps the first studio.' }] } },
];

const num = (v, lo, hi, d) => Number.isFinite(+v) && v !== '' && v !== null ? Math.max(lo, Math.min(hi, Math.round(+v))) : d;
const str = (v, n, d = '') => typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, n) : d;

// Accepts anything that parsed as JSON; returns a safe config and plain-language notes on what changed.
export function normalize(raw) {
  const notes = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('The file should hold one JSON object with "building", "rooms" and "agents".');
  const b = raw.building || {}, c = { version: 1, name: str(raw.name, 60, 'Phalanstère') || 'Phalanstère', seed: str(raw.seed, 24, '1808') };
  if (JSON.stringify(raw).match(/"(api[_-]?key|token|secret)"\s*:\s*"[^"]+"/i)) notes.push('The file contains an API key. It was ignored: keys never belong in a house file, a preset or a share link.');
  let cb = num(b.centralBays, 3, 9, 5); if (cb % 2 === 0) { cb++; notes.push(`The centre needs an odd number of bays, so it is now ${cb}.`); }
  c.building = { floors: num(b.floors, 1, 6, 3), centralBays: cb, wingBays: num(b.wingBays, 0, 5, 2), agentsPerStudio: num(b.agentsPerStudio, 1, 2, 1) };
  c.rooms = {}; const rooms = raw.rooms || {};
  for (const t of COMMUNAL) c.rooms[t] = num(rooms[t], 0, 6, 0);
  for (const t in rooms) if (!COMMUNAL.includes(t)) notes.push(`Unknown room type "${str(t, 30)}" was skipped.`);
  c.agents = []; let total = 0;
  for (const a of Array.isArray(raw.agents) ? raw.agents : []) {
    if (!a || typeof a !== 'object') continue;
    let p = str(a.provider, 30, 'custom').toLowerCase().trim(); p = ALIAS[p] || p;
    if (!Object.hasOwn(PROVIDERS, p)) { notes.push(`Provider "${p}" is not known, so those residents use the custom endpoint.`); p = 'custom'; }
    let n = num(a.count, 1, 20, 1); if (total + n > MAX_AGENTS) { n = MAX_AGENTS - total; notes.push(`The house holds ${MAX_AGENTS} residents at most.`); if (n <= 0) break; } total += n;
    const o = { name: str(a.name, 24) || PROVIDERS[p].bot, provider: p, model: str(a.model, 120) || PROVIDERS[p].model, count: n, role: str(a.role ?? a.system, 2000) };
    if (VIA.includes(a.via)) o.via = a.via;
    // Optional placement preferences: near (room types) and home (fixed studio slot id).
    const near = Array.isArray(a.near) ? a.near : (a.near ? [a.near] : []);
    const nearTypes = near.map(t => str(t, 24)).filter(t => COMMUNAL.includes(t)).slice(0, 4);
    if (nearTypes.length) o.near = nearTypes;
    const homeSlot = str(a.home, 8);
    if (/^[CLR]\d-\d$/.test(homeSlot)) o.home = homeSlot;
    if (Number.isFinite(a.temperature)) o.temperature = Math.max(0, Math.min(2, a.temperature)); c.agents.push(o);
  }
  c.overrides = {}; const ov = raw.overrides || {};
  for (const id in ov) if (/^[CLR]\d-\d$/.test(id) && ov[id]) { const o = {}; if (Object.hasOwn(ROOM_TYPES, ov[id].type) && !ROOM_TYPES[ov[id].type].fixed) o.type = ov[id].type; if (ov[id].seed != null) o.seed = str(ov[id].seed, 24); c.overrides[id] = o; }
  // Optional routine block (autonomous daily rhythm). Old configs omit it.
  const rr = raw.routine && typeof raw.routine === 'object' && !Array.isArray(raw.routine) ? raw.routine : null;
  if (rr) {
    const r = {};
    if (typeof rr.enabled === 'boolean') r.enabled = rr.enabled;
    if (Number.isFinite(+rr.tickMs)) r.tickMs = Math.max(5000, Math.min(300000, Math.round(+rr.tickMs)));
    if (Number.isFinite(+rr.minutesPerTick)) r.minutesPerTick = Math.max(1, Math.min(120, Math.round(+rr.minutesPerTick)));
    if (Number.isFinite(+rr.quietStart)) r.quietStart = Math.max(0, Math.min(24, +rr.quietStart));
    if (Number.isFinite(+rr.quietEnd)) r.quietEnd = Math.max(0, Math.min(24, +rr.quietEnd));
    if (Number.isFinite(+rr.dailyBudgetMicros)) r.dailyBudgetMicros = Math.max(0, Math.min(100000000, Math.round(+rr.dailyBudgetMicros)));
    if (Number.isFinite(+rr.maxCallsPerHour)) r.maxCallsPerHour = Math.max(0, Math.min(60, Math.round(+rr.maxCallsPerHour)));
    if (Number.isFinite(+rr.maxCallsPerDay)) r.maxCallsPerDay = Math.max(0, Math.min(500, Math.round(+rr.maxCallsPerDay)));
    if (typeof rr.autoMeeting === 'boolean') r.autoMeeting = rr.autoMeeting;
    if (typeof rr.autoVisitor === 'boolean') r.autoVisitor = rr.autoVisitor;
    if (typeof rr.muteInitiated === 'boolean') r.muteInitiated = rr.muteInitiated;
    if (Object.keys(r).length) c.routine = r;
  }
  return { config: c, notes };
}

export function expandAgents(c) {
  const out = []; const totals = {}; c.agents.forEach(g => totals[g.name] = (totals[g.name] || 0) + g.count); const seen = {};
  c.agents.forEach((g, gi) => { for (let i = 0; i < g.count; i++) { seen[g.name] = (seen[g.name] || 0) + 1; const a = { id: `${gi}.${i}`, group: gi, name: totals[g.name] > 1 ? `${g.name} ${seen[g.name]}` : g.name, provider: g.provider, model: g.model, role: g.role, temperature: g.temperature }; if (g.via) a.via = g.via; if (g.near) a.near = g.near; if (g.home) a.home = g.home; out.push(a); } });
  return out;
}

// Decides the size of the building and which room goes where.
export function plan(c) {
  const notes = [], agents = expandAgents(c), per = c.building.agentsPerStudio, dims = { ...c.building };
  const cap = () => (dims.centralBays - 1 + 2 * dims.wingBays) * dims.floors;
  const need = Math.ceil(agents.length / per) + COMMUNAL.reduce((s, t) => s + c.rooms[t], 0);
  const was = { ...dims };
  while (cap() < need) { if (dims.floors < 4) dims.floors++; else if (dims.wingBays < 5) dims.wingBays++; else if (dims.centralBays < 9) dims.centralBays += 2; else if (dims.floors < 6) dims.floors++; else break; }
  if (JSON.stringify(was) !== JSON.stringify(dims)) notes.push(`Enlarged to ${dims.floors} floors, ${dims.centralBays} central bays and ${dims.wingBays} per wing to fit ${need} rooms.`);
  const rng = makeRng(c.seed + '|plan'), mid = (dims.centralBays - 1) / 2, slots = [];
  for (let f = 0; f < dims.floors; f++) {
    for (let i = 0; i < dims.centralBays; i++) slots.push({ id: `C${f}-${i}`, block: 'C', floor: f, bay: i, type: i === mid ? 'stairs' : null, reach: Math.abs(i - mid) });
    for (const b of dims.wingBays ? ['L', 'R'] : []) for (let i = 0; i < dims.wingBays; i++) slots.push({ id: `${b}${f}-${i}`, block: b, floor: f, bay: i, type: null, reach: mid + 1 + i });
  }
  for (const s of slots) if (s.type !== 'stairs' && c.overrides[s.id]?.type) s.type = c.overrides[s.id].type;
  const count = t => slots.filter(s => s.type === t).length;
  for (const t of COMMUNAL) for (let n = count(t); n < c.rooms[t]; n++) {
    const free = slots.filter(s => !s.type); if (!free.length) break;
    const want = Math.min(dims.floors - 1, ROOM_TYPES[t].level === 2 ? dims.floors - 1 : ROOM_TYPES[t].level);
    free.forEach(s => s.score = Math.abs(s.floor - want) * 3 + (t === 'utility' || t === 'servers' ? -s.reach * .5 : s.reach * .35) + rng() * 2 + (slots.some(q => q.type === t && q.floor === s.floor) ? 4 : 0));
    free.sort((a, b) => a.score - b.score)[0].type = t;
  }
  for (const s of slots) s.type ||= 'studio';
  // house the residents, spreading providers through the building; honour optional near/home preferences
  const homes = slots.filter(s => s.type === 'studio'); homes.forEach(s => s.agents = []);
  const unhoused = [], pending = [];
  const fit = (h, a) => {
    if (!a.near?.length) return 0;
    const targets = slots.filter(s => a.near.includes(s.type));
    if (!targets.length) return 0;
    return Math.min(...targets.map(t => Math.abs(t.floor - h.floor) * 4 + Math.abs(t.bay - h.bay) + (t.block !== h.block ? .6 : 0)));
  };
  for (const a of agents) {
    const fixed = a.home ? homes.find(s => s.id === a.home && s.agents.length < per) : null;
    if (fixed) fixed.agents.push(a); else pending.push(a);
  }
  // Prefer fixed/near constrained residents first so they get the best-fitting studio.
  const ordered = pending.map(a => [a.near?.length ? 0 : rng(), a]).sort((x, y) => x[0] - y[0]).map(x => x[1]);
  for (const a of ordered) {
    let h = null;
    if (a.near?.length) {
      h = homes.filter(s => s.agents.length < per).sort((x, y) => (fit(x, a) - fit(y, a)) || (x.agents.length - y.agents.length))[0];
    }
    h ||= homes.find(s => s.agents.length < per) || homes.slice().sort((x, y) => x.agents.length - y.agents.length).find(s => s.agents.length < 2);
    h ? h.agents.push(a) : unhoused.push(a);
  }
  if (unhoused.length) notes.push(`${unhoused.length} residents have no studio. Add bays or floors, or turn a shared room back into a studio.`);
  slots.forEach(s => { s.agents ||= []; s.seed = c.overrides[s.id]?.seed ?? `${c.seed}|${s.id}`; });
  return { dims, slots, agents: agents.filter(a => !unhoused.includes(a)), notes };
}
export const floorName = f => ['Ground floor', 'First floor', 'Second floor', 'Third floor', 'Fourth floor', 'Fifth floor'][f];
