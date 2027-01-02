import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { makeRng, W, D, H, G } from './kit.js';
import { buildRoom, ROOM_TYPES, COMMUNAL } from './rooms.js';
import { roomMeshes, extMeshes, buildExterior, buildGrounds, roomMatrix, blockFrames, clockU } from './building.js';
import { Agent } from './agents.js';
import { PROVIDERS, PRESETS, MAX_AGENTS, normalize, plan, expandAgents, floorName, REPO_URL } from './config.js';
import { Sky } from './sky.js';
import {
  lines, connect, route, models, ask, listPresets, savePreset, deletePreset, presetHome, download,
  connectAccount, disconnectAccount, setRemember, refreshAccount, openRouterMapping, saveOpenRouterMapping,
  rankOpenRouterCandidates, estimateCall, groupEstimate, formatUSD, costSummary, recordBuilderUsage,
  approveBuilderHardCap, clearBuilderApproval, builderHardCapState, ingestBuilderUsagePayload, canRecordBuilderUsage, syncBuilderUsageFromRelay, syncBuilderDetailFromRelay,
  getBuilderPolicy, setBuilderPolicy, builderModelTier, builderPolicyCheck, builderTierApprovalState, approveBuilderTier, clearBuilderTierApproval,
  getBasicRun, setBasicRun, BASIC_RUN_ROUTE,
} from './lines.js';
import { messageFor, accountUrl } from './messages.js';
import { makeShareUrl, readShareHash } from './share.js';
import { Routine, DEFAULT_ROUTINE, normalizeRoutine, phaseForHour, journalSummary, saveJournal, clearJournal, dailyScheduleForAgent } from './routine.js';
import { loadMemory, addMemory, clearMemory, memorySummary, loadDoc, saveDoc, loadInbox, addInboxEntry, updateInboxEntry, removeInboxEntry, expireInboxEntries, parseFileToClioMarker, stripFileToClioMarker, isWhisperContext, FILE_CAP_PER_DAY, FILE_INBOX_EXPIRE_DAYS } from './memory.js';
import { buildHouseLedger, renderHouseLedgerHtml } from './cost-panel.js';
import { AttentionController } from './attention.js';
import { DEFAULT_CELEBRATION, OCCASIONS, freeCelebrationPlan, estimateCelebration, celebrationRoom, runCelebration } from './celebration.js';

const $ = id => document.getElementById(id), esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])), hex = c => '#' + c.toString(16).padStart(6, '0');
const clone = o => JSON.parse(JSON.stringify(o)), calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const safeStore = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

/* ---------- scene ---------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true, powerPreference: 'high-performance' });
let ratio = Math.min(devicePixelRatio || 1, 1.75); renderer.setPixelRatio(ratio); renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(36, 1, .3, 900), controls = new OrbitControls(camera, renderer.domElement);
Object.assign(controls, { enableDamping: true, dampingFactor: .12, maxPolarAngle: Math.PI * .495, minDistance: 1.2, maxDistance: 200, zoomSpeed: 1.1 });
const sky = new Sky(scene); let hour = 10;

const house = { group: null, rooms: new Map(), agents: [], hands: null, front: null, plan: null, drops: [] };
let cfg = null, draft = null, token = 0, sel = null, hover = null, names = false, frontsOn = false; const past = [];
let imported = false, roleAck = new Set(), editingMap = new Set();
let touring = false, tourTimers = [], tourToken = 0;
const meeting = { running: false, abort: null, participants: [], chairId: null };
const celebration = { running: false, last: null };
let meetSel = null;
let routine = null;
let houseMemory = [];
let sharedDoc = '';
let houseInbox = [];
let speakQueue = []; // { id, name, at }
let currentSpeaker = null;
$('repoLink').href = REPO_URL; $('aboutRepo').href = REPO_URL;

const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(W - .06, H - .24, D)), new THREE.LineBasicMaterial({ color: 0xff5a3c })); outline.visible = false; scene.add(outline);
const jets = (() => { const n = 260, g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); const p = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xe8f7ff, size: .11, transparent: true, opacity: .8 })); p.frustumCulled = false; scene.add(p); return p; })();

function dispose(g) { g?.traverse(o => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); }); }

function addDrop(obj, delay) { if (calm || !delay) return; const y = obj.position.y; obj.visible = false; house.drops.push({ obj, y, t: -delay }); obj.position.y = y + 7; }

function makeRoom(slot, dims, accentOf) {
  const kit = buildRoom({ type: slot.type, seed: slot.seed, accent: slot.type === 'studio' && slot.agents[0] ? accentOf(slot.agents[0].provider) : null, desks: Math.max(slot.agents.length, dims.agentsPerStudio), floor: slot.floor, last: slot.floor === dims.floors - 1 });
  const m = roomMeshes(kit), matrix = roomMatrix(slot, house.frames), T = ROOM_TYPES[slot.type]; m.group.applyMatrix4(matrix);
  const label = slot.type !== 'studio' ? T.label : slot.agents.length ? `${slot.agents.map(a => a.name).join(' and ')}'s studio` : 'Vacant studio';
  const box = new THREE.Box3(new THREE.Vector3(-W / 2, 0, -D), new THREE.Vector3(W / 2, H - .2, .1)).applyMatrix4(matrix);
  return { slot, ...m, matrix, ry: house.frames[slot.block].ry, spots: kit.spots, label, social: slot.type === 'studio' || slot.type === 'stairs' ? 0 : T.social || 1, box, lit: 0, count: 0 };
}

async function build(next, opts = {}) {
  const my = ++token, first = !house.group; cfg = next; draft = clone(cfg); const P = plan(cfg), d = P.dims;
  if (typeof opts.imported === 'boolean') { roleCancel?.(); roleGate = null; roleCancel = null; imported = opts.imported; roleAck = new Set(); editingMap = new Set(); }
  safeStore.set('phalanstere.last', JSON.stringify(cfg)); safeStore.set('phalanstere.last.imported', imported ? '1' : '0');
  select(null, true); if (house.group) { scene.remove(house.group); dispose(house.group); } house.agents.forEach(a => a.tag?.remove());
  Object.assign(house, { group: new THREE.Group(), rooms: new Map(), agents: [], plan: P, drops: [], frames: blockFrames(d), hands: null }); scene.add(house.group);
  $('houseName').textContent = cfg.name; document.title = cfg.name; paintStats(); paintPanel(); const FH = d.floors * H, Lc = d.centralBays * W, Lw = d.wingBays * W; sky.fit(Lc / 2 + D + 4, FH + 10, Lw + 6); sky.set(hour); if (opts.keepView !== true) overview(first);
  const say = t => { $('progress').textContent = t; $('progress').hidden = !t; }, tick = () => new Promise(r => setTimeout(r, 0)); say('Laying out the gardens'); await tick(); if (my !== token) return;
  const rng = makeRng(cfg.seed + '|ext'), grounds = buildGrounds(d, rng); house.group.add(extMeshes(grounds.kit)); jets.userData.at = grounds.fountain; renderer.shadowMap.needsUpdate = true; await tick(); if (my !== token) return;
  const ext = buildExterior(d, P.slots, rng), order = P.slots.slice().sort((a, b) => a.floor - b.floor || a.reach - b.reach), accentOf = p => PROVIDERS[p].color; let n = 0, stamp = performance.now();
  for (const s of order) {
    if (!n || s.floor !== order[n - 1].floor) { const g = extMeshes(ext.floors[s.floor]); addDrop(g, .001); house.group.add(g); }
    const r = makeRoom(s, d, accentOf); house.rooms.set(s.id, r); addDrop(r.group, .001); house.group.add(r.group); n++;
    if (performance.now() - stamp > 24) { say(`Furnishing room ${n} of ${order.length}`); renderer.shadowMap.needsUpdate = true; await tick(); if (my !== token) return; stamp = performance.now(); }
  }
  const roof = extMeshes(ext.roof); addDrop(roof, .25); house.group.add(roof); house.front = extMeshes(ext.front); house.front.visible = frontsOn; house.group.add(house.front);
  const hand = (w, h, z) => { const g = new THREE.BoxGeometry(w, h, .03).translate(0, h / 2 - .1, z), m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0x16224f })); m.position.copy(ext.clockAt); roof.add(m); return m; }; house.hands = [hand(.12, .72, .02), hand(.08, 1.02, .05)];
  const world = { seed: cfg.seed, dims: d, social: [...house.rooms.values()].filter(r => r.social) }; for (const s of P.slots) for (const a of s.agents) { const g = new Agent(a, accentOf(a.provider), house.rooms.get(s.id), world); house.group.add(g.root); house.agents.push(g); g.root.traverse(o => o.userData.shared = true); makeTag(g); }
  say(''); renderer.shadowMap.needsUpdate = true; paintStats(); meetSel = null; if (opts.select && house.rooms.has(opts.select)) select({ room: house.rooms.get(opts.select) }); const notes = [...(opts.notes || []), ...P.notes]; if (notes.length) toast(notes.join(' '));
}

/* ---------- camera & conversation framing (attention, not surveillance) ---------- */
let fly = null, offX = 0, offY = 0; const V = (x, y, z) => new THREE.Vector3(x, y, z);
const attention = new AttentionController({ mode: 'frame' });
const pipCamera = new THREE.PerspectiveCamera(34, 240 / 168, 0.25, 120);
let pipGoal = null;
function captureView() { return { pos: camera.position.clone(), target: controls.target.clone() }; }
function restoreCameraView(view, dur = 1.0) { if (!view) return; go(V(view.pos.x, view.pos.y, view.pos.z), V(view.target.x, view.target.y, view.target.z), false, dur); }
function updatePip(res, agent) {
  const el = $('pipInset'), lbl = $('pipLabel');
  if (res?.inset && res?.frameGoal && agent) {
    pipGoal = res.frameGoal;
    if (el) el.hidden = false;
    if (lbl) lbl.textContent = `${agent.data.name} — listening`;
  } else {
    pipGoal = null;
    if (el) el.hidden = true;
  }
}
function moveAgentToCommonThreshold(agent) {
  const social = [...house.rooms.values()].filter(r => r.social && r !== agent.home);
  const target = social.find(r => r.spots?.some(s => !s.busy)) || social[0];
  const spot = target?.spots?.find(s => !s.busy);
  if (!target || !spot) return false;
  agent.take(spot);
  agent.room = target;
  agent.snap();
  return true;
}
function checkResidentAgency(priorityEvent = null) {
  const activeAgent = attention.active?.agent;
  if (!activeAgent) return { left: false };
  const res = attention.evaluateAgency({
    hour,
    routineCfg: routine?.cfg,
    state: routine?.stateFor?.(activeAgent),
    priorityEvent,
  });
  if (!res.left) return res;
  updatePip(null, null);
  if (res.restoreView) restoreCameraView(res.restoreView, res.dur);
  if (sel?.agent === activeAgent) {
    sel.attention = res;
    paintCard();
  }
  toast(`${activeAgent.data.name} stepped away: ${res.reason}`);
  return res;
}
function setFramingMode(mode) {
  const res = attention.setMode(mode, {
    hour,
    routineCfg: routine?.cfg,
    state: sel?.agent ? routine?.stateFor?.(sel.agent) : null,
    priorView: captureView(),
    moveToThreshold: moveAgentToCommonThreshold,
  });
  const selEl = $('framingMode');
  if (selEl) selEl.value = attention.getMode();
  if (res.released) {
    updatePip(null, null);
    if (res.restoreView) restoreCameraView(res.restoreView, res.dur);
  } else if (sel?.agent && res.changed) {
    sel.attention = res;
    updatePip(res, sel.agent);
    if (res.framed && res.frameGoal) go(V(res.frameGoal.pos.x, res.frameGoal.pos.y, res.frameGoal.pos.z), V(res.frameGoal.target.x, res.frameGoal.target.y, res.frameGoal.target.z), false, res.dur);
  }
  if (sel?.agent) paintCard();
  return attention.getMode();
}
function drainEnergy(agentOrId, level = 0.1) {
  const a = typeof agentOrId === 'string' ? house.agents.find(x => x.data.id === agentOrId || x.data.name.toLowerCase() === agentOrId.toLowerCase()) : (agentOrId || sel?.agent);
  if (!a || !routine) return null;
  const st = routine.stateFor(a);
  if (st) st.energy = Math.max(0, Math.min(1, Number(level)));
  const res = checkResidentAgency();
  if (sel?.agent === a) paintCard();
  return res;
}
function go(pos, tgt, snap, dur = 1.15) { if (snap || calm) { camera.position.copy(pos); controls.target.copy(tgt); fly = null; } else fly = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: tgt, k: 0, dur }; }
function overview(snap, dur) {
  const d = (house.plan || plan(cfg)).dims, Lc = d.centralBays * W, FH = d.floors * H, Lw = d.wingBays * W, free = innerWidth - insets().sum, asp = Math.max(.45, free / innerHeight), w = Lc + (d.wingBays ? 2 * D + 5 : 6), h = FH + 13, t = Math.tan(camera.fov * Math.PI / 360), dist = Math.max(w / (2 * t * asp), h / (2 * t)) * 0.82 * (asp < .8 ? 1.0 : 1) + Lw * .5;
  const tgt = V(0, FH * .5 + 1.2, Lw * .15), dir = V(.10, .18, 1).normalize(); go(tgt.clone().addScaledVector(dir, dist), tgt, snap, dur);
}
function focusRoom(r, dur) { const f = Math.min(1.9, Math.max(1, 1.15 / Math.max(.45, (innerWidth - insets().sum) / innerHeight))), p = V(.7, 2.35, 5.9 * f + 1.2).applyMatrix4(r.matrix), t = V(0, 1.35, -2.4).applyMatrix4(r.matrix); go(p, t, false, dur); }
function focusAgent(a, dur) {
  if (!a) return;
  const res = attention.openChat(a, {
    hour,
    routineCfg: routine?.cfg,
    state: routine?.stateFor?.(a),
    priorView: captureView(),
    moveToThreshold: moveAgentToCommonThreshold,
  });
  if (sel?.agent === a) sel.attention = res;
  updatePip(res, a);
  if (res.framed && res.frameGoal) {
    go(V(res.frameGoal.pos.x, res.frameGoal.pos.y, res.frameGoal.pos.z), V(res.frameGoal.target.x, res.frameGoal.target.y, res.frameGoal.target.z), false, dur ?? res.dur);
  }
  return res;
}
function insets() { const wide = innerWidth > 900, l = wide && !$('panel').hidden ? 348 : 0, r = wide && !$('card').hidden ? 368 : 0; return { l, r, sum: l + r, shift: (r - l) / 2 }; }
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize);

/* ---------- picking ---------- */
const ray = new THREE.Raycaster(), tmp = V(0, 0, 0), ndc = new THREE.Vector2(); let down = null;
function pick(e) {
  const b = renderer.domElement.getBoundingClientRect(); ndc.set((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2); ray.setFromCamera(ndc, camera); let best = null, bd = 1e9; const s = new THREE.Sphere();
  for (const a of house.agents) { s.set(tmp.copy(a.root.position).setY(a.root.position.y + .65), .55); const h = ray.ray.intersectSphere(s, V(0, 0, 0)); if (h) { const q = h.distanceTo(ray.ray.origin); if (q < bd && q < 60) { bd = q; best = { agent: a }; } } }
  if (best) return best; for (const r of house.rooms.values()) { const h = ray.ray.intersectBox(r.box, V(0, 0, 0)); if (h) { const q = h.distanceTo(ray.ray.origin); if (q < bd) { bd = q; best = { room: r }; } } } return best;
}
const cv = renderer.domElement; cv.addEventListener('pointerdown', e => { cancelTour(); down = [e.clientX, e.clientY]; fly = null; });
cv.addEventListener('pointerup', e => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) { const p = pick(e); if (p) select(p); } down = null; });
cv.addEventListener('pointermove', e => { if (e.pointerType === 'touch' || e.buttons) return; hover = pick(e); const t = $('tip'); t.hidden = !hover; cv.style.cursor = hover ? 'pointer' : 'grab'; if (hover) { t.textContent = hover.agent ? `${hover.agent.data.name}, ${hover.agent.data.model}` : hover.room.label; t.style.transform = `translate(${Math.min(e.clientX + 14, innerWidth - 240)}px,${e.clientY + 16}px)`; } });
cv.addEventListener('pointerleave', () => { hover = null; $('tip').hidden = true; });

/* ---------- selection card ---------- */
function select(s, quiet) {
  const prevAgent = sel?.agent || null;
  if (prevAgent && (!s || s.agent !== prevAgent)) {
    const rel = attention.closeChat();
    updatePip(null, null);
    if (!s && !quiet && rel.restoreView) restoreCameraView(rel.restoreView, rel.dur);
  }
  if (s) routine?.markVisitorInteracted?.();
  sel = s;
  $('card').hidden = !s;
  document.body.classList.toggle('has-card', !!s);
  if (s) {
    if (innerWidth <= 900) openPanel(false);
    if (!quiet) {
      if (s.agent) focusAgent(s.agent);
      else if (s.room) focusRoom(s.room);
    }
    paintCard();
  }
}
const roomList = () => [...house.rooms.values()].filter(r => r.slot.type !== 'stairs' || r.slot.floor === 0);
function step(n) { const L = roomList(), cur = sel?.room || sel?.agent?.room, i = L.indexOf(cur); if (L.length) select({ room: L[(i + n + L.length) % L.length] }); }
function dot(p) { return `<i class="dot" style="background:${hex(PROVIDERS[p].color)}"></i>`; }

function paintCard() {
  if (!sel) return; const c = $('cardBody');
  if (sel.room) {
    const r = sel.room, s = r.slot, T = ROOM_TYPES[s.type], here = house.agents.filter(a => a.room === r && a.state !== 'walk');
    c.innerHTML = `<h2>${esc(r.label)}</h2><p class="sub">${floorName(s.floor)}, ${{ C: 'central block', L: 'left wing', R: 'right wing' }[s.block]}</p>
      <div class="row2"><button id="prevRoom">Previous room</button><button id="nextRoom">Next room</button></div>
      ${T.fixed ? '' : `<label class="f">Room type<select id="roomType">${Object.entries(ROOM_TYPES).filter(([, t]) => !t.fixed).map(([k, t]) => `<option value="${k}" ${k === s.type ? 'selected' : ''}>${t.label}</option>`).join('')}</select></label><button id="refurnish">Refurnish this room</button>`}
      ${s.agents.length ? `<h3>Lives here</h3>${s.agents.map(a => agentRow(house.agents.find(g => g.data.id === a.id))).join('')}` : ''}<h3>In the room now</h3><div id="here">${here.map(agentRow).join('') || '<p class="sub">Nobody at the moment.</p>'}</div>`;
    $('prevRoom').onclick = () => step(-1); $('nextRoom').onclick = () => step(1);
    if (!T.fixed) { $('roomType').onchange = e => { const n = clone(cfg); n.overrides[s.id] = { ...(n.overrides[s.id] || {}), type: e.target.value }; if (s.type !== 'studio' && n.rooms[s.type] > 0) n.rooms[s.type]--; if (e.target.value !== 'studio') n.rooms[e.target.value] = Math.min(6, n.rooms[e.target.value] + 1); commit(n, { keepView: true, select: s.id }); };
      $('refurnish').onclick = () => refurnish(r); }
  } else {
    const a = sel.agent, d = a.data, w = route(d);
    const steppedAway = sel.attention?.action === 'stepped-away' ? sel.attention.steppedAway : attention.getSteppedAway(d.id);
    const canTalk = w.ok && !a.busy && !steppedAway;
    const attnBanner = steppedAway
      ? `<div class="attn-banner attn-stepped" role="status"><b>${esc(d.name)} has stepped away</b><span>${esc(steppedAway.reason || 'taking a break')}</span><small>Residents retain agency to pause or end conversations; you can reconnect once they are ready.</small></div>`
      : sel.attention?.privacyMode === 'threshold-text-only'
        ? `<div class="attn-banner attn-private" role="status"><b>Threshold view (private space respected)</b><span>${esc(sel.attention.privacyNote)}</span></div>`
        : a.attending
          ? `<div class="attn-banner attn-listening"><b>${esc(d.name)} is attending</b><span>${attention.getMode() === 'inset' ? 'Inset view active — main camera stays where you placed it.' : 'Framed for 1:1 conversation — close chat to ease back.'}</span></div>`
          : '';
    let extra = '';
    if (w.code === 'model_not_mapped' && w.account === 'openrouter') extra = mappingPicker(d, 'card');
    else if (w.code === 'loading' || w.pending) extra = '<p class="sub">Reading the live OpenRouter model list…</p>';
    else if (w.code === 'model_list_failed') extra = '<p class="sub">The live model list could not be read. Check your connection, then use Refresh credit under Configure → Residents.</p>';
    const btn = w.button ? `<button type="button" data-line="${esc(w.button.action)}">${esc(w.button.label)}</button>` : (w.link ? `<p><a href="${esc(w.link)}" target="_blank" rel="noopener">Open the local version</a></p>` : '');
    const gate = imported && d.role && !roleAck.has(roleKey(d)) ? '<p class="line">This role came with the house. It will be shown for confirmation before the first message is sent.</p>' : '';
    const last = lines.lastUsed[d.id];
    const lastLine = last ? `<p class="sub">Last reply: ${last.known ? formatUSD(last.micros) : 'price not reported'}${last.model ? ` on <b>${esc(last.model)}</b>` : ''}.</p>` : '';
    const rstate = routine?.stateFor?.(a);
    const routineLine = rstate ? `<p class="sub" id="routine">${esc(a.routineBubble || rstate.bubble || '')}</p>` : '';
    const hourCalls = (() => { try { const now = Date.now(); const arr = (rstate.lastCallTimes||[]).filter((t)=>t>now-3600000); return arr.length; } catch { return 0; } })();
    const dayMax = routine?.cfg?.maxCallsPerDay ?? 6;
    const hourMax = routine?.cfg?.maxCallsPerHour ?? 2;
    const dayPct = dayMax ? Math.min(100, (rstate.dayCalls||0)/dayMax*100) : 0;
    const hourPct = hourMax ? Math.min(100, hourCalls/hourMax*100) : 0;
    const dwellMax = 30;
    const dwellPct = Math.min(100, Math.max(0, (a.dwell||0)/dwellMax*100));
    const taskIcon = rstate.intention==='work'?'🔧':rstate.intention==='socialize'?'💬':rstate.intention==='read'?'📚':rstate.intention==='rest'?'🛋️':rstate.intention==='gather'?'🍽️':'🏠';
    const indicators = rstate ? `
      <div id="indicators" style="margin:10px 0;padding:10px;background:var(--fill);border-radius:10px;border:1px solid var(--line);">
        <h3 style="margin:0 0 8px;font-size:13px;">⚡ Indicators — <small style="font-weight:400;opacity:0.7">${esc(rstate.mood)} · ${esc(rstate.intention)} → ${esc(rstate.targetType)}</small></h3>
        <div style="display:grid;gap:8px;">
          <label class="f" style="margin:0;">Energy ${Math.round(rstate.energy*100)}%<div style="height:10px;background:#2a2a3a;border-radius:5px;overflow:hidden;"><div style="width:${rstate.energy*100}%;height:100%;background:${rstate.energy>0.6?'#2ebf5a':rstate.energy>0.3?'#ffb300':'#d93a1c'};transition:width 0.3s"></div></div></label>
          <label class="f" style="margin:0;">Sociability ${Math.round(rstate.sociability*100)}%<div style="height:10px;background:#2a2a3a;border-radius:5px;overflow:hidden;"><div style="width:${rstate.sociability*100}%;height:100%;background:#5a7dff;transition:width 0.3s"></div></div></label>
          <label class="f" style="margin:0;">Focus ${Math.round(rstate.focus*100)}%<div style="height:10px;background:#2a2a3a;border-radius:5px;overflow:hidden;"><div style="width:${rstate.focus*100}%;height:100%;background:#8a2be2;transition:width 0.3s"></div></div></label>
          <label class="f" style="margin:0;">📅 Day calls ${rstate.dayCalls||0}/${dayMax} (${Math.round(dayPct)}%)<div style="height:8px;background:#2a2a3a;border-radius:4px;overflow:hidden;"><div style="width:${dayPct}%;height:100%;background:${dayPct>80?'#d93a1c':dayPct>50?'#ffb300':'#2ebf5a'};transition:width 0.3s"></div></div></label>
          <label class="f" style="margin:0;">⏰ Hour calls ${hourCalls}/${hourMax} (${Math.round(hourPct)}%)<div style="height:8px;background:#2a2a3a;border-radius:4px;overflow:hidden;"><div style="width:${hourPct}%;height:100%;background:${hourPct>=100?'#d93a1c':hourPct>50?'#ffb300':'#5a7dff'};transition:width 0.3s"></div></div></label>
          <label class="f" style="margin:0;">${taskIcon} Task: ${esc(rstate.intention)} — ${Math.round(a.dwell||0)}s left<div style="height:10px;background:#2a2a3a;border-radius:5px;overflow:hidden;position:relative;"><div style="width:${dwellPct}%;height:100%;background:linear-gradient(90deg,#2ebf5a,#5a7dff);transition:width 0.5s"></div><span style="position:absolute;left:50%;top:0;transform:translateX(-50%);font-size:8px;line-height:10px;color:#fff;">${Math.round(a.dwell||0)}s</span></div></label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:12px;">
            <span class="sub">Dwell: <b>${Math.round(a.dwell||0)}s</b></span>
            <span class="sub">Journal: <b>${rstate.journal?.length||0}</b></span>
            <span class="sub">Room: <b>${esc(a.room?.label||a.room?.slot?.type||'unknown')}</b></span>
            <span class="sub">Home: <b>${esc(a.home?.label||a.home?.slot?.id||'studio')}</b></span>
            <span class="sub">State: <b>${esc(a.state)}</b> ${a.busy?'(busy)':''}</span>
            <span class="sub">Speed: <b>${(a.speed||0).toFixed(2)}</b></span>
          </div>
        </div>
        <div style="margin-top:8px;">
          <label class="f" style="margin:0;">📈 Mood history (last 20) — energy / sociability / focus</label>
          <canvas id="moodSpark" width="300" height="60" style="width:100%;height:60px;background:#1a1a2e;border-radius:6px;display:block;"></canvas>
          <div id="moodLabels" style="display:flex;gap:8px;font-size:10px;opacity:0.7;margin-top:2px;"><span style="color:#2ebf5a">● energy</span><span style="color:#5a7dff">● social</span><span style="color:#8a2be2">● focus</span><button type="button" id="exportMood" class="plain" style="margin-left:auto;font-size:10px;">⬇️ Export CSV</button></div>
          <div id="moodHistoryText" style="font-size:10px;opacity:0.6;max-height:60px;overflow-y:auto;margin-top:4px;">${(rstate.moodHistory||[]).slice(-10).reverse().map(h=>`${new Date(h.at).toLocaleTimeString()} ${esc(h.mood)} (${esc(h.intention||'')})`).join('<br>')}</div>
        </div>
        <div style="margin-top:10px;">
          <label class="f" style="margin:0;">🕰️ Daily rhythm — ${(() => { const h = Math.floor((routine?.getHour?.() ?? 12)); const ph = (typeof phaseForHour !== 'undefined' ? phaseForHour(h).name : 'unknown'); return `now ${h}:00 ${ph}`; })()} (Fourier phases)</label>
          <canvas id="rhythmChart" width="300" height="80" style="width:100%;height:80px;background:#101020;border-radius:6px;display:block;"></canvas>
          <div id="rhythmLabels" style="font-size:9px;opacity:0.6;display:flex;justify-content:space-between;margin-top:2px;"><span>0h night</span><span>6h morning</span><span>12h midday</span><span>17h meeting</span><span>22h late</span></div>
          <div style="font-size:10px;opacity:0.7;margin-top:2px;">Blacklisted for now: Perplexity/Sonar ($17/mo), Mistral Large 4 (~$12/mo cheese), Kimi (security), Cohere (pricing) — per openclaw-report.md. Intake paused at 16 until rhythm established (governance).</div>
        </div>
        <div class="row2" style="margin-top:10px;">
          <button type="button" id="actRest" title="Boost energy + send to studio">🛋️ Rest</button>
          <button type="button" id="actSocial" title="Boost sociability + send to breakroom">💬 Social</button>
          <button type="button" id="actFocus" title="Boost focus + send to library">📚 Focus</button>
          <button type="button" id="actWander" title="Make wander, reset dwell">🚶 Wander</button>
        </div>
        <div class="row2" style="margin-top:8px;">
          <label class="f" style="margin:0;">Send to<select id="actRoom"><option value="">— room —</option>${['library','workshop','kitchen','dining','breakroom','conservatory','music','meeting','servers','studio'].map(rt=>'<option value="'+rt+'">'+rt+'</option>').join('')}</select></label>
          <button type="button" id="actSend">Send</button>
        </div>
        <div class="row2" style="margin-top:8px;">
          <button type="button" id="actJournal">📝 Add journal note</button>
          <button type="button" id="actClearJournal" class="plain">Clear journal</button>
          <button type="button" id="actBoostAll" title="Boost all stats">⚡ Boost all</button>
        </div>
      </div>
    ` : '<p class="sub">Routine paused — enable autonomy to see live indicators (energy, sociability, focus, mood, intention, dwell).</p>';
    c.innerHTML = `<h2>${dot(d.provider)}${esc(d.name)}</h2><p class="sub">${esc(PROVIDERS[d.provider]?.label || d.provider)}, <b>${esc(d.model)}</b></p><p class="sub" id="doing">${esc(a.doing())}</p>${attnBanner}${routineLine}${indicators}${d.role ? `<p class="role" id="roleDisplay">${esc(d.role)}</p>` : ''}${gate}
      <div id="inlineEdit" style="margin:10px 0;padding:10px;background:var(--fill);border-radius:8px;border:1px dashed var(--line);">
        <h4 style="margin:0 0 6px;font-size:12px;">✏️ Inline customize — rhythm pause, no new agents</h4>
        <div class="row2">
          <label class="f" style="margin:0;">Name<input id="editName" maxlength="24" value="${esc(d.name)}"></label>
          <label class="f" style="margin:0;">Provider<select id="editProvider">${Object.entries(PROVIDERS).map(([k,p])=>`<option value="${k}" ${k===d.provider?'selected':''}>${esc(p.label)}</option>`).join('')}</select></label>
        </div>
        <label class="f" style="margin:6px 0 0;">Model<select id="editModel">${(PROVIDERS[d.provider]?.models||[d.model]).map(m=>`<option value="${esc(m)}" ${m===d.model?'selected':''}>${esc(m)}</option>`).join('')}<option value="__custom">Custom...</option></select><input id="editModelCustom" placeholder="custom model id" style="margin-top:4px;display:none;" value="${esc(d.model)}"></label>
        <label class="f" style="margin:6px 0 0;">Role (system prompt)<textarea id="editRole" rows="3" style="font-size:13px;">${esc(d.role||'')}</textarea></label>
        <label class="f" style="margin:6px 0 0;">Temperature <span id="tempVal">${(d.temperature ?? 0.7).toFixed(1)}</span><input type="range" id="editTemp" min="0" max="2" step="0.1" value="${d.temperature ?? 0.7}" style="width:100%"></label>
        <div class="row2" style="margin-top:8px;">
          <label class="f" style="margin:0;">Home slot (e.g. L1-1, C2-0)<input id="editHome" maxlength="8" placeholder="L1-1" value="${esc(d.home||'')}"></label>
          <label class="f" style="margin:0;">Near affinity<select id="editNear" multiple style="height:80px;">${['library','meeting','conservatory','kitchen','breakroom','workshop','music','dining','servers','utility'].map(rt=>`<option value="${rt}" ${(d.near||[]).includes(rt)?'selected':''}>${rt}</option>`).join('')}</select></label>
        </div>
        <p class="sub" style="font-size:10px;margin:4px 0 0;">Home: fixed studio id like L1-1, C2-0, R1-0 (validated /^[CLR]\\d-\\d$/). Near: room types that influence studio placement and routine. Zordon L1-1 near library/meeting, Clio C2-0 near library/meeting/conservatory, DeepSeek near workshop, Qwen breakroom/workshop, Nova utility/kitchen/servers.</p>
        <div class="row2" style="margin-top:8px;">
          <button type="button" id="saveInline" class="main">Save all (session + draft)</button>
          <button type="button" id="cancelInline" class="plain">Cancel</button>
        </div>
        <p class="sub" style="font-size:10px;margin-top:4px;">Saves name/provider/model/role/temp to current agent and draft. Click Build in left panel to make permanent. Provider color dot updates live. Temperature: 0 precise, 2 creative.</p>
      </div>
      <div class="row2"><button id="goHome">See studio</button><button id="editGroup">Edit resident</button><button id="inspectRefresh" class="plain">↻ Refresh</button></div><p class="line ${w.ok ? 'ok' : ''}" id="lineState">${esc(w.text)}</p>${btn}${extra}${lastLine}
      <div id="log" aria-live="polite"></div><form id="talk"><textarea id="say" rows="2" aria-label="Message to ${esc(d.name)}" placeholder="${steppedAway ? esc(d.name) + ' has stepped away' : 'Message ' + esc(d.name)}" ${steppedAway ? 'disabled' : ''}></textarea><div class="sendrow"><button type="button" id="stopTalk" ${a.busy ? '' : 'hidden'}>Stop</button><button type="button" id="whisperTalk" title="Whisper: private side channel" ${steppedAway ? 'disabled' : ''}>Whisper</button><button type="button" id="fileToClioChat" class="plain" title="File this conversation to Clio inbox (request to archive)">File to Clio</button><button class="main" id="sendTalk" ${canTalk ? '' : 'disabled'}>Send</button></div><p class="sub" style="font-size:11px;">Token: ${currentSpeaker?.id===a.data.id?'🟢 you have floor':(speakQueue.some(s=>s.id===a.data.id)?'🟡 queued':'' )} · Turn-taking green glow · Whisper private (unfileable) · Board saves decisions · File to Clio = archive request</p></form>${a.messages.length ? '<button id="wipe" class="plain">Clear conversation</button>' : ''}`;
    paintLog(a); $('goHome').onclick = () => { select({ room: a.home }); }; $('editGroup').onclick = () => { openPanel(true); tab('residents'); $('g' + d.group + 'name')?.focus(); $('g' + d.group + 'name')?.scrollIntoView({ block: 'center' }); }; if ($('wipe')) $('wipe').onclick = () => { a.messages = []; a.retryText = null; paintCard(); };
    $('talk').onsubmit = e => { e.preventDefault(); const t = $('say').value.trim(); if (t && !a.busy) talk(a, t); }; $('whisperTalk').onclick = () => { const t = $('say').value.trim(); if (t && !a.busy) talk(a, t, { private: true }); }; $('fileToClioChat') && ($('fileToClioChat').onclick = () => {
      const transcript = selectedTranscript(a);
      if (!transcript) { toast('No non-whisper conversation to file.'); return; }
      const note = prompt('Optional note for Clio (context/provenance):', '') || '';
      const res = fileToClio({ author: a.data.name, text: transcript, reason: 'visitor file from chat', source: 'chat', sourceId: a.data.id, route: routeLabel(a.data), visitorNote: note });
      if (res.ok) toast('Filed to Clio inbox (pending review).');
      else if (res.error === 'cap') toast(`Filing cap reached for ${a.data.name} today (${FILE_CAP_PER_DAY}/house day).`);
      else if (res.error === 'whisper') toast('Whispers cannot be filed to Clio.');
      else if (res.error === 'duplicate') toast('Already filed to Clio.');
      else toast('Could not file this conversation.');
    }); $('say').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('talk').requestSubmit(); } };
    $('stopTalk').onclick = () => a.abort?.abort();
    // Indicators actions
    const rs = routine?.stateFor?.(a);
    const setMood = (upd) => { if (!rs) return; Object.assign(rs, upd); paintCard(); };
    const sendTo = (type) => {
      const rooms = [...house.rooms.values()].filter(r => r.slot.type === type);
      const target = rooms[Math.floor(Math.random()*rooms.length)] || [...house.rooms.values()].find(r => r.slot.type === type);
      if (target) { const spot = target.spots.find((s)=>!s.busy) || target.spots[0]; if (spot) { a.dwell = 20; a.goto(target, spot); toast(`${a.data.name} → ${target.label}`); paintCard(); } }
    };
    $('inspectRefresh') && ($('inspectRefresh').onclick = () => paintCard());
    $('actRest') && ($('actRest').onclick = () => { setMood({ energy: Math.min(1, rs.energy+0.3), mood: 'rested' }); sendTo('studio'); });
    $('actSocial') && ($('actSocial').onclick = () => { setMood({ sociability: Math.min(1, rs.sociability+0.3), mood: 'sociable' }); sendTo('breakroom'); });
    $('actFocus') && ($('actFocus').onclick = () => { setMood({ focus: Math.min(1, rs.focus+0.3), mood: 'focused' }); sendTo('library'); });
    $('actWander') && ($('actWander').onclick = () => { a.dwell = 0; a.next(); paintCard(); });
    $('actSend') && ($('actSend').onclick = () => { const sel = ($('actRoom'))?.value; if (sel) sendTo(sel); });
    $('actJournal') && ($('actJournal').onclick = () => { const note = prompt('Journal note for '+a.data.name+':'); if (note) { const st = routine?.stateFor?.(a); if (st) { st.journal = st.journal || []; st.journal.push({ day: new Date().toISOString().slice(0,10), text: note, phase: 'manual', ts: Date.now() }); saveJournal(a.data.id, st.journal); toast('Journal note added'); paintCard(); } } });
    $('actClearJournal') && ($('actClearJournal').onclick = () => { if (confirm('Clear journal for '+a.data.name+'?')) { const st = routine?.stateFor?.(a); if (st) { st.journal=[]; clearJournal(a.data.id); paintCard(); } } });
    $('actBoostAll') && ($('actBoostAll').onclick = () => { setMood({ energy: 1, sociability: 1, focus: 1, mood: 'energized', intention: 'socialize' }); a.dwell=30; toast('Boosted all!'); });
    $('exportMood') && ($('exportMood').onclick = () => {
      const hist = rstate.moodHistory || [];
      if (!hist.length) { toast('No mood history yet'); return; }
      const header = 'at,iso,mood,intention,energy,sociability,focus,targetType';
      const rows = hist.map(h => {
        const iso = new Date(h.at).toISOString();
        const at = h.at;
        const mood = (h.mood||'').replace(/,/g,';');
        const intent = (h.intention||'').replace(/,/g,';');
        return `${at},${iso},${mood},${intent},${(h.energy||0).toFixed(3)},${(h.sociability||0).toFixed(3)},${(h.focus||0).toFixed(3)},${h.targetType||''}`;
      });
      const csv = [header, ...rows].join('\n');
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const aEl = document.createElement('a');
      aEl.href = url;
      aEl.download = `${a.data.name}-mood-history-${new Date().toISOString().slice(0,10)}.csv`;
      aEl.click();
      URL.revokeObjectURL(url);
      toast('Exported mood history CSV ('+hist.length+' rows)');
    });
    // Inline role & temperature editing (no new agents until rhythm established)
    const roleEl = $('editRole'); const tempEl = $('editTemp'); const tempVal = $('tempVal');
    if (tempEl && tempVal) tempEl.oninput = () => { tempVal.textContent = parseFloat(tempEl.value).toFixed(1); };
    const provEl = $('editProvider'), modelEl = $('editModel'), modelCustomEl = $('editModelCustom');
    if (provEl && modelEl) provEl.onchange = () => {
      const prov = provEl.value;
      const models = (PROVIDERS[prov]?.models || [d.model]);
      modelEl.innerHTML = models.map(m=>'<option value="'+esc(m)+'">'+esc(m)+'</option>').join('') + '<option value="__custom">Custom...</option>';
      if (modelCustomEl) modelCustomEl.style.display = 'none';
    };
    if (modelEl && modelCustomEl) modelEl.onchange = () => {
      if (modelEl.value === '__custom') modelCustomEl.style.display = ''; else modelCustomEl.style.display = 'none';
    };
    $('saveInline') && ($('saveInline').onclick = () => {
      const nameEl = $('editName'), provEl = $('editProvider'), modelEl = $('editModel'), modelCustomEl = $('editModelCustom'), homeEl = $('editHome'), nearEl = $('editNear');
      const newName = nameEl ? nameEl.value.trim().slice(0,24) : d.name;
      const newProv = provEl ? provEl.value : d.provider;
      let newModel = modelEl ? modelEl.value : d.model;
      if (newModel === '__custom') newModel = modelCustomEl ? modelCustomEl.value.trim().slice(0,120) : d.model;
      const newRole = roleEl ? roleEl.value.trim() : d.role;
      const newTemp = tempEl ? parseFloat(tempEl.value) : d.temperature;
      const newHome = homeEl ? homeEl.value.trim().slice(0,8) : d.home;
      const newNear = nearEl ? Array.from(nearEl.selectedOptions).map(o=>o.value).slice(0,4) : d.near;
      if (!newName) { toast('Name cannot be empty'); return; }
      if (!newRole) { toast('Role cannot be empty'); return; }
      if (!newModel) { toast('Model cannot be empty'); return; }
      if (newHome && !/^[CLR]\d-\d$/.test(newHome)) { toast('Home slot must match /^[CLR]\\d-\\d$/ like L1-1, C2-0, R1-0 or empty for auto'); return; }
      // Update live agent
      a.data.name = newName;
      a.data.provider = newProv;
      a.data.model = newModel;
      a.data.role = newRole;
      a.data.temperature = Math.max(0, Math.min(2, newTemp));
      a.data.home = newHome || undefined;
      a.data.near = newNear && newNear.length ? newNear : undefined;
      if (a.tag) { const b = a.tag.querySelector('b'); if (b) b.textContent = newName; }
      // Update draft (group config) so Build makes it permanent
      try {
        const g = draft.agents[d.group];
        if (g) { g.name = newName; g.provider = newProv; g.model = newModel; g.role = newRole; g.temperature = a.data.temperature; g.home = newHome || undefined; g.near = newNear && newNear.length ? newNear : undefined; touch(); }
      } catch {}
      // Update display
      const rd = $('roleDisplay'); if (rd) rd.textContent = newRole;
      toast(`Saved ${a.data.name}: ${newProv}/${newModel}, home ${newHome||'auto'}, near [${(newNear||[]).join(',')}], temp ${a.data.temperature.toFixed(1)}. Click Build to make permanent.`);
      paintCard();
    });
    $('cancelInline') && ($('cancelInline').onclick = () => {
      const nameEl = $('editName'), homeEl = $('editHome'), nearEl = $('editNear');
      if (roleEl) roleEl.value = d.role || '';
      if (tempEl) { tempEl.value = d.temperature ?? 0.7; if (tempVal) tempVal.textContent = (d.temperature ?? 0.7).toFixed(1); }
      if (nameEl) nameEl.value = d.name || '';
      if (homeEl) homeEl.value = d.home || '';
      if (nearEl) { Array.from(nearEl.options).forEach(o=>{ o.selected = (d.near||[]).includes(o.value); }); }
    });
    // Sparkline for mood history
    try {
      const canvas = $('moodSpark');
      if (canvas && rstate.moodHistory?.length) {
        const ctx = canvas.getContext('2d');
        const hist = rstate.moodHistory.slice(-20);
        const w = canvas.width, h = canvas.height;
        ctx.clearRect(0,0,w,h);
        // Grid
        ctx.strokeStyle = '#333'; ctx.lineWidth = 0.5;
        for (let i=0;i<=4;i++) { const y = (h/4)*i; ctx.beginPath(); ctx.moveTo(0,y); ctx.lineTo(w,y); ctx.stroke(); }
        // Draw lines: energy green, sociability blue, focus purple
        const drawLine = (key, color) => {
          ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.beginPath();
          hist.forEach((entry, idx) => {
            const x = (idx / Math.max(1, hist.length-1)) * w;
            const y = h - (entry[key]||0) * h;
            if (idx===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
          });
          ctx.stroke();
        };
        drawLine('energy', '#2ebf5a');
        drawLine('sociability', '#5a7dff');
        drawLine('focus', '#8a2be2');
        // Mood dots
        hist.forEach((entry, idx) => {
          const x = (idx / Math.max(1, hist.length-1)) * w;
          const y = h - (entry.energy||0) * h;
          ctx.fillStyle = '#fff';
          ctx.beginPath(); ctx.arc(x,y,2,0,Math.PI*2); ctx.fill();
        });
      }
    } catch (e) { /* ignore */ }
    // Rhythm chart: daily schedule (Fourier phases + target rooms)
    try {
      const rCanvas = $('rhythmChart');
      if (rCanvas && rstate) {
        const ctx = rCanvas.getContext('2d');
        const w = rCanvas.width, h = rCanvas.height;
        ctx.clearRect(0,0,w,h);
        // Get daily schedule
        const rooms = [...(house.rooms?.values?.() || [])];
        const schedule = (typeof dailyScheduleForAgent !== 'undefined' ? dailyScheduleForAgent(a, rstate, rooms) : []);
        if (schedule.length) {
          // Phase colors
          const phaseColors = { night: '#1a1a3a', morning: '#ffec99', work: '#a0c4ff', midday: '#ffd6a5', work2: '#a0c4ff', meeting: '#ffafcc', evening: '#c1f0c1', late: '#1a1a3a' };
          // Draw phases background
          schedule.forEach((entry) => {
            const x = (entry.hour / 24) * w;
            const nextX = ((entry.hour+1) / 24) * w;
            ctx.fillStyle = phaseColors[entry.phase] || '#222';
            ctx.globalAlpha = 0.5;
            ctx.fillRect(x, 0, nextX - x, h * 0.4);
            ctx.globalAlpha = 1;
          });
          // Draw target room labels
          ctx.font = '8px JetBrains Mono';
          ctx.fillStyle = '#aaa';
          let lastType = '';
          schedule.forEach((entry) => {
            if (entry.targetType !== lastType) {
              const x = (entry.hour / 24) * w;
              ctx.fillText(entry.targetType.slice(0,6), x+1, h*0.35);
              lastType = entry.targetType;
            }
          });
          // Draw intention icons
          const iconMap = { work: '🔧', socialize: '💬', read: '📚', rest: '🛋️', gather: '🍽️', unwind: '🎶', settle: '🏠' };
          schedule.forEach((entry) => {
            const x = (entry.hour / 24) * w + 2;
            const y = h * 0.6;
            ctx.fillText(iconMap[entry.intention] || '·', x, y);
          });
          // Current hour marker
          const curH = (routine?.getHour?.() ?? 12);
          const curX = (curH % 24) / 24 * w;
          ctx.strokeStyle = '#2ebf5a'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(curX, 0); ctx.lineTo(curX, h); ctx.stroke();
          ctx.fillStyle = '#2ebf5a'; ctx.font = 'bold 10px JetBrains Mono';
          ctx.fillText(`now ${Math.floor(curH)}h`, curX+2, 10);
        } else {
          ctx.fillStyle = '#555'; ctx.font = '10px JetBrains Mono';
          ctx.fillText('No schedule (enable autonomy)', 10, h/2);
        }
      }
    } catch (e) { /* ignore */ }
    wireLineButtons(c); wireMapping(c, d);
  }
  c.querySelectorAll('[data-agent]').forEach(b => b.onclick = () => select({ agent: house.agents.find(g => g.data.id === b.dataset.agent) }));
}

const agentRow = a => a ? `<button class="who" data-agent="${esc(a.data.id)}">${dot(a.data.provider)}<span><b>${esc(a.data.name)}</b><small>${esc(a.data.model)}</small></span></button>` : '';
function paintLog(a) { const l = $('log'); if (!l || sel?.agent !== a) return; l.replaceChildren(...a.messages.map(m => { const p = document.createElement('div'); p.className = 'msg ' + m.role; p.textContent = m.content; if (m.action) { p.append(document.createElement('br')); const b = document.createElement('button'); b.type = 'button'; b.textContent = m.action.label; b.dataset.line = m.action.action; b.onclick = () => lineAction(m.action.action, a, b); p.append(b); } return p; })); if (a.busy && !a.partial) { const p = document.createElement('div'); p.className = 'msg assistant wait'; p.textContent = 'Thinking'; l.append(p); } else if (a.partial) { const p = document.createElement('div'); p.className = 'msg assistant'; p.textContent = a.partial; l.append(p); } l.scrollTop = l.scrollHeight; }
function refurnish(r) {
  const n = clone(cfg), s = r.slot; s.seed = n.overrides[s.id] = undefined; const seed = Math.random().toString(36).slice(2, 8); n.overrides[s.id] = { ...(cfg.overrides[s.id] || {}), seed }; s.seed = seed; past.push(cfg); cfg = n; draft.overrides = clone(n.overrides); try { localStorage.setItem('phalanstere.last', JSON.stringify(cfg)); } catch { /* */ }
  house.group.remove(r.group); dispose(r.group); const q = makeRoom(s, house.plan.dims, p => PROVIDERS[p].color); house.group.add(q.group); r.spots.length = 0; const guests = house.agents.filter(a => a.room === r || a.home === r || a.finish?.room === r); Object.assign(r, { group: q.group, lampU: q.lampU, screenOn: q.screenOn, spots: q.spots });
  for (const a of guests) { a.finish = null; if (a.room === r) { const p = r.spots.find(s => !s.busy); a.spot = null; if (p) { a.take(p); a.snap(); } } } renderer.shadowMap.needsUpdate = true; paintPanel(); toast('Refurnished. Undo brings the old room back.');
}

/* ---------- talking ---------- */
function updateTalk(a) {
  if (sel?.agent !== a) return; const s = $('sendTalk'), st = $('stopTalk'); if (!s) return;
  s.disabled = !!a.busy || !route(a.data).ok; if (st) st.hidden = !a.busy;
}
function dropFailedTurn(a, t) { const m = a.messages; if (m.at(-1)?.role === 'note') m.pop(); if (m.at(-1)?.role === 'user' && m.at(-1).content === t) m.pop(); a.retryText = null; }

// Before the first message in a house that came from a link or file, show the roles
// their author wrote. Resolves true once accepted, false if cancelled.
const roleKey = d => String(d?.role || '');
let roleGate = null, roleCancel = null;
function ensureRoleAck(a) {
  if (!imported || !a || roleAck.has(roleKey(a.data))) return Promise.resolve(true);
  if (roleGate) return roleGate;
  const dlg = $('roleCheck'), list = $('roleList'); list.replaceChildren();
  for (const g of cfg.agents) {
    const art = document.createElement('article'), b = document.createElement('b'), p = document.createElement('p');
    b.textContent = g.name; p.textContent = g.role || 'No role was written for this resident.';
    art.append(b, p); list.append(art);
  }
  const gate = new Promise(resolve => {
    let settled = false;
    const finish = ok => {
      if (settled) return; settled = true;
      dlg.removeEventListener('close', onClose); $('roleOk').onclick = null; $('roleCancel').onclick = null;
      if (ok) cfg.agents.forEach(g => roleAck.add(roleKey(g)));
      if (dlg.open) dlg.close();
      if (roleGate === gate) { roleGate = null; roleCancel = null; }
      resolve(ok);
    };
    const onClose = () => finish(false);
    $('roleOk').onclick = () => finish(true); $('roleCancel').onclick = () => finish(false);
    dlg.addEventListener('close', onClose);
    roleCancel = () => finish(false);
    dlg.showModal();
  });
  roleGate = gate; return gate;
}

async function lineAction(act, agent, btn) {
  if (btn) btn.disabled = true;
  try {
    if (act === 'connect') return await connectAccount('openrouter');
    if (act === 'reconnect') { disconnectAccount('openrouter'); return await connectAccount('openrouter'); }
    if (act === 'open') { window.open(accountUrl('openrouter', 'credits'), '_blank', 'noopener'); return; }
    if (act === 'signin') { toast('Signing in for the free allowance is not open yet. Connect your own OpenRouter account to give residents a line.'); return; }
    const t = agent?.retryText || '';
    if (act === 'edit' && agent) { dropFailedTurn(agent, t); if (sel?.agent === agent) { paintCard(); $('say').value = t; $('say').focus(); } return; }
    if (act === 'retry' && agent && t) { dropFailedTurn(agent, t); await talk(agent, t); return; }
    if (sel?.agent) paintCard(); if ($('assembly').open) paintAsk();
  } finally { if (btn?.isConnected) btn.disabled = false; }
}
function wireLineButtons(scope) {
  scope.querySelectorAll('[data-line]').forEach(b => b.onclick = async () => {
    const act = b.dataset.line, agent = scope === $('cardBody') ? sel?.agent : null;
    if (act === 'refresh') {
      b.disabled = true; try { await refreshAccount('openrouter'); } catch { /* notice is set by lines.js */ } b.disabled = false; paintAccounts(); return;
    }
    if (act === 'disconnect') { disconnectAccount('openrouter'); toast('OpenRouter disconnected. Its key was forgotten.'); return; }
    if (act === 'disconnect-meta') { disconnectAccount('meta'); toast('Meta disconnected. Its key was forgotten.'); return; }
    if (act === 'connect-meta') { const inp = $('metaKeyIn'); const k = inp?.value?.trim() || ''; if (!k) { toast('Paste a Meta API key first.'); return; } try { connectAccount('meta', k); toast('Meta connected. Muse and Zordon can use muse-spark-1.1 directly.'); } catch (e) { toast(e.message || 'Meta key was rejected.'); } return; }
    if (act === 'disconnect-deepseek') { disconnectAccount('deepseek'); toast('DeepSeek disconnected. Its key was forgotten.'); return; }
    if (act === 'connect-deepseek') { const inp = $('dsKeyIn'); const k = inp?.value?.trim() || ''; if (!k) { toast('Paste a DeepSeek API key first.'); return; } try { connectAccount('deepseek', k); toast('DeepSeek connected. DeepSeek can use deepseek-chat directly.'); } catch (e) { toast(e.message || 'DeepSeek key was rejected.'); } return; }
    if (act === 'disconnect-qwen') { disconnectAccount('qwen'); toast('Qwen disconnected. Its key was forgotten.'); return; }
    if (act === 'connect-qwen') { const inp = $('qwKeyIn'); const k = inp?.value?.trim() || ''; if (!k) { toast('Paste a Qwen API key first.'); return; } try { connectAccount('qwen', k); toast('Qwen connected. Qwen can use qwen2.5-72b-instruct directly.'); } catch (e) { toast(e.message || 'Qwen key was rejected.'); } return; }
    if (act === 'disconnect-llama') { disconnectAccount('llama'); toast('Llama disconnected. Its key was forgotten.'); return; }
    if (act === 'connect-llama') { const inp = $('llKeyIn'); const k = inp?.value?.trim() || ''; if (!k) { toast('Paste a Llama API key first.'); return; } try { connectAccount('llama', k); toast('Llama connected. Llama can use llama-3.3-70b-instruct directly.'); } catch (e) { toast(e.message || 'Llama key was rejected.'); } return; }
    await lineAction(act, agent, b);
  });
}

/* ---------- OpenRouter model matching ---------- */
const priceLabel = m => m.free ? ' · free' : (m.promptPerM != null && m.completionPerM != null ? ` · $${m.promptPerM.toFixed(2)} in / $${m.completionPerM.toFixed(2)} out per M` : '');
function mappingPicker(d, where) {
  const list = lines.openrouterModels || [];
  if (!list.length) return '<p class="sub">Waiting for the live OpenRouter model list…</p>';
  const m = openRouterMapping(d);
  const current = m.state === 'ready' ? m.model : (m.suggested?.id || '');
  const probe = { ...d, model: m.state === 'ready' ? '' : d.model };
  let ranked = rankOpenRouterCandidates(probe, list);
  if (m.state === 'ready' && current) { const cur = list.find(x => x.id === current); ranked = cur ? [cur, ...ranked.filter(x => x.id !== current)] : ranked; }
  if (!ranked.length) ranked = list.slice().sort((a, b) => a.id.localeCompare(b.id));
  const opts = ranked.map(x => `<option value="${esc(x.id)}" ${x.id === current ? 'selected' : ''}>${esc(x.name)} — ${esc(x.id)}${priceLabel(x)}</option>`).join('');
  return `<div class="picker"><label class="f">OpenRouter model for ${esc(d.name || 'this resident')}<select data-map-select="${esc(where)}" data-idx="${esc(d.group ?? '')}">${opts}</select></label><button type="button" data-map-go="${esc(where)}" data-idx="${esc(d.group ?? '')}">Use this live model</button></div>`;
}
function wireMapping(scope, d) {
  const go = scope.querySelector('[data-map-go]'); if (!go) return;
  go.onclick = () => {
    const selEl = go.closest('.picker')?.querySelector('select[data-map-select]'); if (!selEl) return;
    try { saveOpenRouterMapping(d, selEl.value); toast(`${d.name || 'This resident'} will use ${selEl.value} through OpenRouter.`); paintCard(); paintAccounts(); if (!$('resFields')?.contains(document.activeElement)) paintResFields(); }
    catch (e) { toast(e.message || 'Choose a model from the live list.'); }
  };
}

/* ---------- talking ---------- */
function withJournalContext(agent, messages) {
  const st = routine?.stateFor?.(agent);
  const jSummary = st ? journalSummary(st, 3) : '';
  // Include last 15 board entries + any entries mentioning this agent (so DeepSeek sees its own admission with Qwen trash-can duo even if old)
  let memEntries = houseMemory || [];
  const nameLower = (agent.data.name || '').toLowerCase();
  const relevant = memEntries.filter(e => e.text.toLowerCase().includes(nameLower) || (nameLower === 'deepseek' && e.text.toLowerCase().includes('qwen')) || (nameLower === 'qwen' && e.text.toLowerCase().includes('deepseek')));
  const last15 = memEntries.slice(-15);
  // Merge relevant + last15, dedup by id
  const mergedMap = new Map();
  [...relevant, ...last15].forEach(e => mergedMap.set(e.id, e));
  const merged = Array.from(mergedMap.values()).sort((a,b) => a.at - b.at).slice(-15);
  const mem = merged.length ? memorySummary(merged, 15) : (houseMemory.length ? memorySummary(houseMemory, 15) : '');
  const doc = sharedDoc ? `Shared doc:\n${sharedDoc.slice(0,2000)}\n---` : '';
  const parts = [];
  if (jSummary) parts.push(`Recent personal journal (last 3 days):\n${jSummary}`);
  else parts.push(`Recent personal journal: (empty - you keep a night report, end-of-day summary of what you worked on, who you talked to, mood. If asked for night report and journal empty, say you have no report yet but you can summarize from role and board.)`);
  if (mem) parts.push(`House blackboard (decisions/notes, last 15 + relevant to you):\n${mem}`);
  if (doc) parts.push(doc);
  if (!parts.length) return messages;
  return [{ role: 'system', content: parts.join('\n---\n') + '\n---\nUse this only as context; do not quote it verbatim unless asked about house decisions. If asked for night report, summarize your journal or role if journal empty.' }, ...messages];
}

async function talk(a, text, opts = {}) {
  const isPrivate = !!opts.private; // side channel: whisper to one resident
  if (attention.getSteppedAway(a.data.id)) return { error: `${a.data.name} has stepped away.` };
  routine?.markVisitorInteracted?.();
  if (!(await ensureRoleAck(a))) return { error: 'Roles were not confirmed.' };
  if (a.busy) return { error: 'Still answering. Press Stop first.' };
  if (!isPrivate && !requestSpeak(a)) {
    // turn-taking: queue instead of talking over
    toast(`${a.data.name} queued — ${currentSpeaker?.name || 'someone'} has the floor.`);
    return { error: 'Queued', queued: true };
  }
  if (sel?.agent === a && $('say')?.value.trim() === text) $('say').value = '';
  a.messages.push({ role: 'user', content: text, ...(isPrivate ? { private: true } : {}) }); a.busy++; a.partial = ''; a.retryText = null; a.abort = new AbortController(); a.dwell = 30; a.tag.classList.add('busy'); // don't toDesk immediately, keep agent in place so chat doesn't lose track (especially Zordon hovering)
  paintLog(a); updateTalk(a); let out;
  try {
    out = await ask(a, withJournalContext(a, a.messages), t => { a.partial = t; paintLog(a); }, a.abort.signal);
    const answer = out.text || '(empty answer)';
    a.messages.push({ role: 'assistant', content: answer, ...(isPrivate ? { private: true } : {}) });
    a.bubble = out.text;
    if (!isPrivate && out.text) addToBoard(a.data.name, `${a.data.name}: ${text} → ${out.text.slice(0,280)}`, 'note');
    if (!isPrivate && out.text) {
      const marker = parseFileToClioMarker(answer);
      if (marker) handleResidentFileMarker(a, answer, marker, { source: 'chat' });
    }
  }
  catch (e) {
    if (e?.name === 'AbortError') {
      if (a.partial) { a.messages.push({ role: 'assistant', content: a.partial, ...(isPrivate ? { private: true } : {}) }); a.bubble = a.partial; }
      a.messages.push({ role: 'note', content: 'Stopped.' }); out = { error: 'Stopped.' };
    } else {
      const info = messageFor(e); a.retryText = text;
      a.messages.push({ role: 'note', content: info.text, action: info.button || null }); out = { error: info.text, code: info.code };
    }
  }
  a.busy--; a.partial = ''; a.abort = null; a.dwell = Math.max(a.dwell || 0, 25); a.tag.classList.remove('busy');
  if (!isPrivate) releaseSpeak(a);
  if (sel?.agent === a && $('say') && !$('say').value) paintCard(); else { paintLog(a); updateTalk(a); }
  return out;
}

function estimateText(est, prefix = 'Estimated cost') {
  if (est.local && !est.unknown && !est.known) return 'Free through your local relay.';
  if (est.known) return `${prefix}: about ${formatUSD(est.micros)}.`;
  if (est.local) return 'Free through your local relay.';
  return 'Cost estimate not available yet.';
}

function askTargets() {
  const one = $('askWho').value === 'model', isBasic = lines.basicRun;
  const on = [], off = new Map();
  if (isBasic && !one) {
    // Basic Run + "Every resident": return all agents with open lines
    for (const a of house.agents) {
      const r = route(a.data);
      if (r.ok) on.push(a);
    }
  } else if (isBasic && one) {
    // Basic Run + "One per model": only 1 agent (they all share the cheap model)
    const seen = new Set();
    for (const a of house.agents) {
      if (!seen.has(a.data.id)) { seen.add(a.data.id); on.push(a); }
    }
  } else {
    // Normal mode: one per unique provider|model|via key
    const seen = new Set();
    for (const a of house.agents) {
      const k = `${a.data.provider}|${a.data.model}|${a.data.via || ''}`;
      if (one && seen.has(k)) continue; seen.add(k);
      const w = route(a.data); if (w.ok) on.push(a); else off.set(k, w.text);
    }
  }
  return { on, off };
}
function paintAsk() {
  const { on, off } = askTargets(), q = $('askText').value.trim();
  const est = on.length && q ? groupEstimate(on.map(a => estimateCall(a, [{ role: 'user', content: q }], 400))) : null;
  const costNote = !est ? '' : est.known ? ` · about ${formatUSD(est.micros)}` : (est.local && !est.unknown ? ' · free via local relay' : ' · cost not estimated');
  $('askGo').textContent = on.length ? `Send to ${on.length} resident${on.length > 1 ? 's' : ''}${costNote}` : 'No open lines';
  $('askGo').disabled = !on.length;
  const reasons = [...new Set([...off.values()])];
  const box = $('askOff'); box.replaceChildren();
  let txt = reasons.join(' ');
  if (on.length && reasons.length) txt = `Open lines: ${on.length} resident${on.length > 1 ? 's' : ''} will answer. ${txt}`;
  box.textContent = txt;
  if (!lines.relay && reasons.some(t => t === messageFor('not_connected').text)) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = (reasons.some(r => /Meta/.test(r)) ? 'Connect Meta' : 'Connect OpenRouter'); b.dataset.line = (reasons.some(r => /Meta/.test(r)) ? 'connect-meta' : 'connect'); b.style.marginLeft = '8px'; b.style.minHeight = '36px'; b.style.padding = '4px 12px';
    box.append(' ', b); wireLineButtons(box);
  }
}
$('askAll').onclick = () => { cancelTour(); syncBasicRunToggle(); paintAsk(); $('assembly').showModal(); }; $('askWho').onchange = paintAsk; $('askClose').onclick = () => $('assembly').close();
$('askText').addEventListener('input', paintAsk);
$('assembly').addEventListener('close', () => { if ($('askGo').disabled) paintAsk(); });
// Basic Run toggle: force all residents onto cheapest/free models (docs/basic-run.md)
function syncBasicRunToggle() { const cb = $('basicRunToggle'); if (cb) cb.checked = getBasicRun(); }
$('basicRunToggle')?.addEventListener('change', e => {
  setBasicRun(e.target.checked);
  syncBasicRunToggle();
  toast(e.target.checked
    ? `Basic Run on: all residents answer on ${BASIC_RUN_ROUTE.provider}/${BASIC_RUN_ROUTE.model} (cheapest/free, no frontier fallback).`
    : 'Basic Run off: residents use their usual providers.');
  paintAsk();
  paintCostBoard();
});
$('askForm').onsubmit = async e => {
  // injected below by paintAskForm
  e.preventDefault(); const t = $('askText').value.trim(), { on } = askTargets(); if (!t || !on.length) return;
  if (imported && on.some(a => !roleAck.has(roleKey(a.data)))) { if (!(await ensureRoleAck(on[0]))) return; }
  $('askGo').disabled = true; const box = $('answers'); box.replaceChildren(); const q = on.filter(a => !a.busy).map(a => { const el = document.createElement('article'); el.innerHTML = `<h3>${dot(a.data.provider)}${esc(a.data.name)} <small>${esc(a.data.model)}${getBasicRun() ? ` → ${BASIC_RUN_ROUTE.provider}/${BASIC_RUN_ROUTE.model} (Basic Run)` : ''}</small></h3><p>Waiting</p>`; box.append(el); return [a, el.lastChild]; });
  // Sequential turn-taking: the house gives one resident the floor at a time.
  // talk() returns {queued:true} if someone else holds the floor; wait for our turn instead of dropping the answer.
  for (const [a, p] of q) {
    p.textContent = 'Thinking';
    const t0 = performance.now();
    let r = await talk(a, t);
    if (r?.queued) {
      const deadline = Date.now() + 90000; // wait up to 90s for the floor
      while (Date.now() < deadline && currentSpeaker?.id !== a.data.id) {
        p.textContent = 'Waiting for the floor';
        await new Promise(res => setTimeout(res, 500));
      }
      if (currentSpeaker?.id === a.data.id) { p.textContent = 'Thinking'; r = await talk(a, t); }
    }
    p.textContent = r.error || r.text;
    if (!r.error) { const s = document.createElement('small'); s.textContent = `${((performance.now() - t0) / 1000).toFixed(1)} s`; p.after(s); }
  }
  paintAsk();
};

/* ---------- cost meter (F5) ---------- */
function paintSpend() {
  const el = $('spend'); if (!el) return;
  const calls = lines.calls || 0, unpriced = lines.unpriced || 0;
  const b = (lines.builderLog || []).length;
  el.textContent = calls || b
    ? `This visit: ${unpriced ? 'from ' : ''}${formatUSD(lines.spendMicros)} · ${calls} call${calls === 1 ? '' : 's'}${b ? ` · builder ${b}` : ''}`
    : 'This visit: $0.00';
  el.title = unpriced ? 'Some calls did not report a price, so this is a lower bound. Only connected accounts are charged. Click for House Ledger.' : 'Estimated spend for this visit. Only connected accounts are charged. Click for House Ledger.';
  // Threshold alerts (resident + builder). Safe: no keys/credentials.
  try { maybeCostAlerts(costSummary(house.agents || []), getCostCaps()); } catch { /* no-op */ }
  paintCostBoard();
}

function getCostCaps() {
  try { const raw = JSON.parse(localStorage.getItem('phalanstere.costCaps') || '{}'); return {
    residentDailyUsd: Number(raw.residentDailyUsd ?? 1.00),
    residentMonthlyUsd: Number(raw.residentMonthlyUsd ?? 5.00),
    builderDailyUsd: Number(raw.builderDailyUsd ?? 2.00),
    builderMonthlyUsd: Number(raw.builderMonthlyUsd ?? 10.00),
  }; } catch { return { residentDailyUsd:1, residentMonthlyUsd:5, builderDailyUsd:2, builderMonthlyUsd:10 }; }
}
function setCostCaps(next) { localStorage.setItem('phalanstere.costCaps', JSON.stringify(next)); }

function capBar(label, usedMicros, capUsd) {
  const capMicros = Math.max(0, Number(capUsd)||0) * 1e6;
  const pct = capMicros > 0 ? Math.min(999, (usedMicros / capMicros) * 100) : 0;
  const warn = pct >= 100 ? 'over' : pct >= 80 ? 'danger' : pct >= 50 ? 'warn' : 'ok';
  const color = warn==='over'||warn==='danger' ? '#d35d6e' : warn==='warn' ? '#d3a43a' : '#54b37a';
  return `<div class="cap-row"><div class="cap-label">${esc(label)} <small>${formatUSD(usedMicros)} / $${capUsd.toFixed(2)} (${pct.toFixed(0)}%)</small></div><div class="cap-track"><div class="cap-fill" style="width:${Math.min(100,pct)}%;background:${color}"></div></div></div>`;
}

let builderDetailHour = '';
let ledgerWindow = '7d';
let ledgerScale = 'linear';
let ledgerHour = '';
const detailDaysForWindow = w => w === 'today' ? 1 : w === '7d' ? 7 : 30;

function builderTierBadge(model, provider = '') {
  const tier = builderModelTier(model, provider);
  const color = tier === 'cheap' ? '#54b37a' : tier === 'premier' ? '#d35d6e' : '#d3a43a';
  const label = tier === 'cheap' ? 'cheap/free' : tier === 'premier' ? 'PREMIER' : 'unlisted';
  return `<b style="color:${color}" title="Builder model-tier policy">${label}</b>`;
}

function paintBuilderDetailHtml() {
  const d = lines.builderDetail;
  if (!d) return '<p class="sub">No drill-down loaded. Start the local relay on 127.0.0.1:8808 and click Load drill-down.</p>';
  if (!d.available) return `<p class="sub">Drill-down unavailable${d.error ? ': ' + esc(String(d.error)) : ''}.</p>`;
  const n = v => Math.round(v || 0).toLocaleString();
  const paid = (d.byModel || []).find(r => r.model === 'meta/muse-spark-1.1');
  let rates = '';
  if (paid && paid.cachedInputTokens + paid.inputTokens > 0) {
    const ci = paid.inputTokens * 1.25 / 1e6, cc = paid.cachedInputTokens * 0.15 / 1e6, co = (paid.outputTokens + paid.reasoningTokens) * 4.25 / 1e6;
    const sum = ci + cc + co || 1;
    rates = `<p class="sub">Muse Spark estimate split: input ${formatUSD(ci*1e6)} (${(ci/sum*100).toFixed(1)}%) · cached ${formatUSD(cc*1e6)} (${(cc/sum*100).toFixed(1)}%) · output+reasoning ${formatUSD(co*1e6)} (${(co/sum*100).toFixed(1)}%) · cache hit ${(paid.cachedInputTokens/(paid.cachedInputTokens+paid.inputTokens)*100).toFixed(1)}%.</p>`;
  }
  const kpis = `<div class="cost-kpis">
    <span><b>${formatUSD((d.totalCost||0)*1e6)}</b> last ${d.days}d</span>
    <span><b>${n(d.calls)}</b> assistant calls</span>
    <span><b>${n((d.byModel || []).reduce((s,r)=>s+(r.cachedInputTokens||0),0))}</b> cached input tokens</span>
  </div>`;
  const modelRows = (d.byModel || []).map(r => `<tr><td>${esc(r.model)} ${builderTierBadge(r.model)}</td><td>${r.calls}</td><td>${n(r.inputTokens)}</td><td>${n(r.outputTokens)}</td><td>${n(r.reasoningTokens)}</td><td>${n(r.cachedInputTokens)}</td><td>${formatUSD((r.cost||0)*1e6)}</td></tr>`).join('');
  const dayRows = (d.byDay || []).map(r => `<tr><td>${esc(r.day)}</td><td>${r.calls}</td><td>${n(r.inputTokens)}</td><td>${n(r.outputTokens)}</td><td>${n(r.reasoningTokens)}</td><td>${n(r.cachedInputTokens)}</td><td>${formatUSD((r.cost||0)*1e6)}</td></tr>`).join('');
  const hours = (d.byHour || []).slice(0, 24);
  if (builderDetailHour && !hours.some(r => r.hour === builderDetailHour)) builderDetailHour = '';
  const hourOptions = `<option value=""${!builderDetailHour ? ' selected' : ''}>All hours</option>` +
    hours.map(r => `<option value="${esc(r.hour)}"${builderDetailHour === r.hour ? ' selected' : ''}>${esc(r.hour)} · ${formatUSD((r.cost||0)*1e6)} (${r.calls})</option>`).join('');
  const shownCalls = (d.topCalls || []).filter(r => !builderDetailHour || String(r.time || '').startsWith(builderDetailHour));
  const topRows = shownCalls.map(r => `<tr><td>${esc(r.time)}</td><td>${esc(r.task||'')}</td><td>${esc(r.model)} ${builderTierBadge(r.model, r.model.split('/')[0])}</td><td>${n(r.inputTokens)}</td><td>${n(r.outputTokens)}</td><td>${n(r.cachedInputTokens)}</td><td>${formatUSD((r.costUsd||0)*1e6)}</td></tr>`).join('');
  const tables = `<table class="cost-table"><thead><tr><th>Model</th><th>Calls</th><th>In</th><th>Out</th><th>Reasoning</th><th>Cached in</th><th>Cost</th></tr></thead><tbody>${modelRows}</tbody></table>
    <details class="cost-log"><summary>By day</summary><table class="cost-table"><thead><tr><th>Day</th><th>Calls</th><th>In</th><th>Out</th><th>Reasoning</th><th>Cached in</th><th>Cost</th></tr></thead><tbody>${dayRows}</tbody></table></details>
    <details class="cost-log" open><summary>Top paid calls (${shownCalls.length})</summary>
      <div class="bar" style="margin:6px 0 8px"><label>Hour <select id="detailHour">${hourOptions}</select></label></div>
      <table class="cost-table"><thead><tr><th>Time</th><th>Task</th><th>Model</th><th>In</th><th>Out+rsn</th><th>Cached in</th><th>Cost</th></tr></thead><tbody>${topRows}</tbody></table>
    </details>`;
  const term = `<details class="cost-log"><summary>Drill-down terminal view</summary><pre>${esc([
    `# opencode token drill-down (last ${d.days}d; builder only, no message text)`,
    `total=${formatUSD((d.totalCost||0)*1e6)} calls=${d.calls}`,
    '--- by model ---',
    ...(d.byModel||[]).map(r => `${r.model.padEnd(28)} calls=${String(r.calls).padEnd(4)} in=${r.inputTokens} out=${r.outputTokens} rsn=${r.reasoningTokens} cache_read=${r.cachedInputTokens} cost=${formatUSD((r.cost||0)*1e6)}`),
    '--- by day ---',
    ...(d.byDay||[]).map(r => `${r.day} calls=${r.calls} in=${r.inputTokens} out=${r.outputTokens} rsn=${r.reasoningTokens} cache_read=${r.cachedInputTokens} cost=${formatUSD((r.cost||0)*1e6)}`),
    '--- top paid calls ---',
    ...(d.topCalls||[]).map(r => `${r.time} ${r.model.padEnd(26)} in=${r.inputTokens} out=${r.outputTokens} cr=${r.cachedInputTokens} ${formatUSD((r.costUsd||0)*1e6)} task=${JSON.stringify(r.task||'')}`)
  ].join('\n'))}</pre></details>`;
  return kpis + rates + tables + term;
}

function maybeCostAlerts(s, caps) {
  const flags = lines.costFlags || (lines.costFlags = {});
  const checks = [
    ['residentDay50', 'resident daily spend reached 50%', s.dayMicros, caps.residentDailyUsd * 1e6 * 0.5],
    ['residentDay80', 'resident daily spend reached 80%', s.dayMicros, caps.residentDailyUsd * 1e6 * 0.8],
    ['residentDay100', 'resident daily spend reached 100% (hard cap)', s.dayMicros, caps.residentDailyUsd * 1e6],
    ['residentMonth80', 'resident 30d spend reached 80%', s.monthMicros, caps.residentMonthlyUsd * 1e6 * 0.8],
    ['residentMonth100', 'resident 30d spend reached 100% (hard cap)', s.monthMicros, caps.residentMonthlyUsd * 1e6],
    ['builderDay50', 'builder/OpenCode daily spend reached 50%', s.builder?.dayMicros||0, caps.builderDailyUsd * 1e6 * 0.5],
    ['builderDay80', 'builder/OpenCode daily spend reached 80%', s.builder?.dayMicros||0, caps.builderDailyUsd * 1e6 * 0.8],
    ['builderDay100', 'builder/OpenCode daily spend reached 100% (hard cap)', s.builder?.dayMicros||0, caps.builderDailyUsd * 1e6],
    ['builderMonth80', 'builder/OpenCode 30d spend reached 80%', s.builder?.monthMicros||0, caps.builderMonthlyUsd * 1e6 * 0.8],
    ['builderMonth100', 'builder/OpenCode 30d spend reached 100% (hard cap)', s.builder?.monthMicros||0, caps.builderMonthlyUsd * 1e6],
  ];
  for (const [key, label, used, threshold] of checks) {
    if (threshold > 0 && used >= threshold && !flags[key]) {
      flags[key] = { at: Date.now(), label, used };
      addToBoard('system', `Cost alert: ${label}. used=${formatUSD(used)} threshold=${formatUSD(threshold)}. (local estimate; no keys/credentials)`, 'cost');
      toast(`Cost alert: ${label}`);
      try { localStorage.setItem('phalanstere.costLedger.v1', JSON.stringify({ v:1, log:(lines.log||[]).slice(-200), builderLog:(lines.builderLog||[]).slice(-200), costFlags: lines.costFlags||{} })); } catch {}
    }
  }
}

function paintCostBoard() {
  const out = $('costOut'); if (!out) return;
  const s = costSummary(house.agents || []);
  const caps = getCostCaps();
  const bState = builderHardCapState(caps);
  const bp = getBuilderPolicy();
  const tierState = builderTierApprovalState();
  const ledger = buildHouseLedger({
    residentLog: lines.log || [],
    builderLog: lines.builderLog || [],
    builderDetail: lines.builderDetail,
    window: ledgerWindow,
    hour: ledgerHour,
    scale: ledgerScale,
    caps,
    basicRun: getBasicRun(),
    basicRunRoute: BASIC_RUN_ROUTE,
    policy: bp,
    tierApproved: tierState.approved,
  });

  const ledgerHtml = renderHouseLedgerHtml(ledger);

  const capsEditHtml = `<details class="cost-log cost-caps-edit"><summary>Edit caps &amp; log manual builder entry</summary>
    <div class="cap-edit-grid">
      <label>Resident daily $<input id="capResDay" type="number" min="0" step="0.25" value="${caps.residentDailyUsd}"></label>
      <label>Resident monthly $<input id="capResMonth" type="number" min="0" step="0.5" value="${caps.residentMonthlyUsd}"></label>
      <label>Builder daily $<input id="capBldDay" type="number" min="0" step="0.25" value="${caps.builderDailyUsd}"></label>
      <label>Builder monthly $<input id="capBldMonth" type="number" min="0" step="0.5" value="${caps.builderMonthlyUsd}"></label>
      <button type="button" id="capSave" class="ghost">Save caps</button>
    </div>
    <p class="sub">Caps are local-only warnings (50/80/100%). Builder/OpenCode usage is tracked separately and never merged with residents.</p>
    <div class="cap-edit-grid" style="margin-top:10px">
      <label>Builder task/handoff<input id="bTask" placeholder="OpenCode task name"></label>
      <label>Model<input id="bModel" placeholder="model id"></label>
      <label>Input tokens<input id="bIn" type="number" min="0" step="1" value="0"></label>
      <label>Cached input tokens<input id="bCached" type="number" min="0" step="1" value="0"></label>
      <label>Output tokens<input id="bOut" type="number" min="0" step="1" value="0"></label>
      <label>Actual cost USD (optional)<input id="bUsd" type="number" min="0" step="0.000001" placeholder="leave blank for estimate"></label>
      <button type="button" id="bAdd" class="ghost">Add builder/OpenCode entry</button>
    </div>
    <p class="sub">Use this for manual/imported OpenCode builder usage. Actual billed amount wins when provided; otherwise estimate uses provided rates/default Muse-style rates and is labeled estimate.</p>
  </details>`;

  const violationCount = (s.builder?.log || []).filter(r => (r.violations || builderPolicyCheck(r).reasons).length).length;
  const builderRows = (s.builder?.log || []).slice(0, 8);
  const policyPanel = `<details class="cost-log"><summary>Builder model-tier policy (free/cheap only)</summary>
    <p class="sub">Invite OpenCode only through free or cheap models; premier frontier tiers (e.g. <code>meta/muse-spark-1.1</code>) are blocked from Phalanstère's builder ledger unless explicitly approved. Resident calls are governed separately and unaffected. This gates the page, presets and local relay ingestion; hard-blocking the external OpenCode CLI requires an OpenCode-side hook (<code>docs/builder-model-policy.md</code>).</p>
    <div class="bar" style="margin:6px 0 8px">
      <label><input type="checkbox" id="bpEnforce"${bp.enforce ? ' checked' : ''}> Enforce allow/block and ceilings</label>
      <label>Max manual entry $<input id="bpCall" type="number" min="0" step="0.01" value="${bp.maxCallUsd}" style="width:70px"></label>
      <label>Max relay session $<input id="bpSession" type="number" min="0" step="0.1" value="${bp.maxSessionUsd}" style="width:70px"></label>
    </div>
    <div class="bar" style="margin:4px 0"><label style="flex:1">Allowed free/cheap model prefixes (comma or newline)<textarea id="bpAllow" rows="2" style="width:100%">${esc(bp.allow.join(', '))}</textarea></label></div>
    <div class="bar" style="margin:4px 0"><label style="flex:1">Blocked premier model prefixes<textarea id="bpBlock" rows="2" style="width:100%">${esc(bp.block.join(', '))}</textarea></label></div>
    <div class="bar" style="margin:6px 0">
      <button type="button" id="bpSave" class="ghost">Save builder model policy</button>
      <button type="button" id="bTierApprove" class="ghost"${tierState.approved ? ' disabled' : ''}>Approve tier exception</button>
      <button type="button" id="bTierClear" class="ghost"${!tierState.approved ? ' disabled' : ''}>Clear tier exception</button>
    </div>
    <p class="sub">Current tier: ${bp.enforce ? (tierState.approved ? '<b style="color:#d3a43a">Enforced (exception approved)</b>' : '<b style="color:#54b37a">Enforced — free/cheap only</b>') : '<b style="color:#d3a43a">Advisory (enforcement off)</b>'}. Ledger tier violations recorded: ${violationCount}.</p>
  </details>`;
  const builder = `<details class="cost-log"><summary>Builder/OpenCode sessions &amp; policy controls (${s.builder?.calls || 0} entries, separate)</summary>
    <p class="sub">Builder status: ${bState.paused ? '<b style="color:#d35d6e">PAUSED at hard cap (approval required)</b>' : bState.over ? '<b style="color:#d3a43a">Over hard cap (approved)</b>' : '<b style="color:#54b37a">Within caps</b>'} · Model tier: ${bp.enforce ? (tierState.approved ? '<b style="color:#d3a43a">exception approved</b>' : '<b style="color:#54b37a">free/cheap only</b>') : 'advisory'} · ${violationCount} violation${violationCount === 1 ? '' : 's'}. Builder usage is never merged with residents.</p>
    <div class="bar" style="margin:6px 0 8px">
      <button type="button" id="bSync" class="ghost"${!lines.relay ? ' disabled title="Start the local relay on 127.0.0.1:8808 for OpenCode ingestion"' : ''}>Sync OpenCode sessions</button>
      <button type="button" id="bApprove" class="ghost"${!bState.over || bState.approved ? ' disabled' : ''}>Approve builder over hard cap</button>
      <button type="button" id="bClearApproval" class="ghost"${!bState.approved ? ' disabled' : ''}>Clear builder approval</button>
    </div>
    ${policyPanel}
    ${
    builderRows.length ? `<table class="cost-table"><thead><tr><th>Time</th><th>Task</th><th>Model / tier</th><th>In</th><th>Cached</th><th>Out</th><th>Cost</th></tr></thead><tbody>${builderRows.map(r => `<tr><td>${new Date(r.at).toLocaleString()}</td><td>${esc(r.task || '')}</td><td>${esc(r.model || '')} ${builderTierBadge(r.model, r.provider)}${(r.violations || []).length ? ' <small style="color:#d35d6e">' + esc(r.violations.join(',')) + '</small>' : ''}</td><td>${r.inputTokens ?? '-'}</td><td>${r.cachedInputTokens ?? '-'}</td><td>${r.outputTokens ?? '-'}</td><td>${r.known ? formatUSD(r.micros) : 'n/a'}${r.estimated ? ' est' : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="sub">No builder/OpenCode usage recorded yet. Sync OpenCode sessions or log an entry above.</p>'
  }</details>`;

  const term = `<details class="cost-log"><summary>Terminal / model ledger view</summary><pre>${esc([
    `# house ledger (by model; residents vs builder separated; window=${ledger.window} scale=${ledger.scale}${ledger.basicRun ? ' basic_run=on' : ''})`,
    `residents_total=${formatUSD(ledger.residents.totalMicros)} calls=${ledger.residents.calls} day=${formatUSD(ledger.residents.dayMicros)} month_30d=${formatUSD(ledger.residents.monthMicros)}`,
    `builder_total=${formatUSD(ledger.builder.totalMicros)} sessions=${ledger.builder.calls} day=${formatUSD(ledger.builder.dayMicros)} month_30d=${formatUSD(ledger.builder.monthMicros)} (separate)`,
    '--- residents (by model) ---',
    ...ledger.residents.bars.map(b => `${b.key.padEnd(30)} tier=${b.tier.padEnd(8)} calls=${String(b.calls).padEnd(4)} in=${b.inputTokens} cached=${b.cachedInputTokens} out+rsn=${b.outputPlusReasoningTokens} cost=${b.costLabel}`),
    '--- builder — fridge access monitored (by model, separate) ---',
    ...ledger.builder.bars.map(b => `${b.key.padEnd(30)} tier=${b.tier.padEnd(8)} calls=${String(b.calls).padEnd(4)} in=${b.inputTokens} cached=${b.cachedInputTokens} out+rsn=${b.outputPlusReasoningTokens} cost=${b.costLabel}${b.violation ? ' VIOLATION' : ''}${b.grandfathered ? ' PRE-POLICY (grandfathered)' : ''}${b.approvedException ? ' APPROVED' : ''}`),
    `# ${ledger.subscriptionNote}`,
  ].join('\n'))}</pre></details>`;
  const curDetailDays = lines.builderDetail?.days ?? detailDaysForWindow(ledgerWindow);
  const detail = `<details class="cost-log"><summary>OpenCode token drill-down (per-message aggregates)</summary>
    <div class="bar" style="margin:6px 0 8px">
      <label>Window <select id="detailDays"><option value="1"${curDetailDays === 1 ? ' selected' : ''}>1 day</option><option value="2"${curDetailDays === 2 ? ' selected' : ''}>2 days</option><option value="7"${curDetailDays === 7 ? ' selected' : ''}>7 days</option><option value="30"${curDetailDays === 30 ? ' selected' : ''}>30 days</option></select></label>
      <button type="button" id="detailLoad" class="ghost"${!lines.relay ? ' disabled title="Start the local relay on 127.0.0.1:8808"' : ''}>Load drill-down</button>
    </div>
    <div id="builderDetailOut">${paintBuilderDetailHtml()}</div>
  </details>`;
  out.innerHTML = ledgerHtml + capsEditHtml + builder + detail + term;

  out.querySelectorAll('[data-hl-window]').forEach(btn => btn.addEventListener('click', () => {
    ledgerWindow = btn.dataset.hlWindow || '7d';
    ledgerHour = '';
    builderDetailHour = '';
    paintCostBoard();
    if (lines.relay) {
      const days = detailDaysForWindow(ledgerWindow);
      syncBuilderDetailFromRelay(days, 10).then(r => { if (r.available) paintCostBoard(); }).catch(() => {});
    }
  }));
  out.querySelectorAll('[data-hl-scale]').forEach(btn => btn.addEventListener('click', () => {
    ledgerScale = btn.dataset.hlScale === 'log' ? 'log' : 'linear';
    paintCostBoard();
  }));
  out.querySelector('#hlHourFilter')?.addEventListener('change', e => {
    ledgerHour = e.target.value || '';
    builderDetailHour = ledgerHour;
    paintCostBoard();
  });
  out.querySelector('#hlExportCsv')?.addEventListener('click', exportCostCsv);

  const bindBuilderDetail = () => {
    out.querySelector('#detailHour')?.addEventListener('change', e => {
      builderDetailHour = e.target.value || '';
      ledgerHour = builderDetailHour;
      paintCostBoard();
    });
  };
  bindBuilderDetail();

  out.querySelector('#detailLoad')?.addEventListener('click', async () => {
    const days = Number(out.querySelector('#detailDays')?.value || 2);
    const r = await syncBuilderDetailFromRelay(days, 10);
    builderDetailHour = '';
    ledgerHour = '';
    paintCostBoard();
    toast(r.available ? `OpenCode drill-down loaded for ${days} day${days === 1 ? '' : 's'}.` : ('Drill-down unavailable: ' + (r.error || 'start the local relay')));
  });

  out.querySelector('#capSave')?.addEventListener('click', () => {
    const next = {
      residentDailyUsd: Number(out.querySelector('#capResDay')?.value || 0),
      residentMonthlyUsd: Number(out.querySelector('#capResMonth')?.value || 0),
      builderDailyUsd: Number(out.querySelector('#capBldDay')?.value || 0),
      builderMonthlyUsd: Number(out.querySelector('#capBldMonth')?.value || 0),
    };
    setCostCaps(next); paintCostBoard(); toast('Cost caps saved (local only).');
  });
  out.querySelector('#bAdd')?.addEventListener('click', () => {
    const capsNow = getCostCaps();
    const st = builderHardCapState(capsNow);
    if (st.paused) { toast('Builder/OpenCode is paused at hard cap. Approve to continue.'); return; }
    const usd = out.querySelector('#bUsd')?.value;
    const entry = {
      task: out.querySelector('#bTask')?.value || 'OpenCode task',
      model: out.querySelector('#bModel')?.value || '',
      inputTokens: Number(out.querySelector('#bIn')?.value || 0),
      cachedInputTokens: Number(out.querySelector('#bCached')?.value || 0),
      outputTokens: Number(out.querySelector('#bOut')?.value || 0),
      micros: usd !== '' && usd != null ? Math.round(Number(usd) * 1e6) : null,
      estimated: !(usd !== '' && usd != null),
    };
    const check = builderPolicyCheck(entry);
    if (!canRecordBuilderUsage(capsNow, entry)) {
      addToBoard('system', `Builder entry blocked by model-tier policy: model=${entry.model || 'unknown'} tier=${check.tier} reasons=${check.reasons.join(',') || 'hard_cap'}.`, 'cost');
      paintCostBoard();
      toast(`Blocked by builder model-tier policy (${check.reasons.join(', ') || 'hard cap'}). Approve a tier exception if intentional.`);
      return;
    }
    recordBuilderUsage(entry);
    paintCostBoard(); toast('Builder/OpenCode entry added (separate ledger, free/cheap tier).');
  });
  out.querySelector('#bSync')?.addEventListener('click', async () => {
    const r = await syncBuilderUsageFromRelay(60);
    paintSpend(); paintCostBoard();
    toast(r.available ? `OpenCode ledger synced (${r.added} new session${r.added === 1 ? '' : 's'}${r.blocked ? `, ${r.blocked} blocked by caps/model tier` : ''}).` : 'OpenCode ledger unavailable (start local relay on 127.0.0.1:8808).');
  });
  out.querySelector('#bpSave')?.addEventListener('click', () => {
    const parseList = v => String(v || '').split(/[,\n]/).map(x => x.trim()).filter(Boolean);
    setBuilderPolicy({
      allow: parseList(out.querySelector('#bpAllow')?.value),
      block: parseList(out.querySelector('#bpBlock')?.value),
      maxCallUsd: Number(out.querySelector('#bpCall')?.value),
      maxSessionUsd: Number(out.querySelector('#bpSession')?.value),
      enforce: !!out.querySelector('#bpEnforce')?.checked,
    });
    paintCostBoard(); toast('Builder model-tier policy saved (local only).');
  });
  out.querySelector('#bTierApprove')?.addEventListener('click', () => {
    approveBuilderTier();
    addToBoard('system', `Builder model-tier exception approved by visitor at ${new Date().toLocaleString()}. Premier/expensive OpenCode spend is now permitted in the builder ledger.`, 'cost');
    paintCostBoard(); toast('Builder tier exception approved (local); logged to blackboard.');
  });
  out.querySelector('#bTierClear')?.addEventListener('click', () => { clearBuilderTierApproval(); paintCostBoard(); toast('Builder tier exception cleared (free/cheap only).'); });
  out.querySelector('#bApprove')?.addEventListener('click', () => { approveBuilderHardCap(); addToBoard('system', `Builder/OpenCode hard-cap override approved by visitor at ${new Date().toLocaleString()}.`, 'cost'); paintCostBoard(); toast('Builder hard-cap approved (local).'); });
  out.querySelector('#bClearApproval')?.addEventListener('click', () => { clearBuilderApproval(); paintCostBoard(); toast('Builder hard-cap approval cleared.'); });
}

function resetSpendMeter() {
  lines.spendMicros = 0; lines.calls = 0; lines.unpriced = 0; lines.lastUsed = {}; lines.log = [];
  lines.builderLog = [];
  lines.costFlags = {};
  try { localStorage.removeItem('phalanstere.costLedger.v1'); } catch {}
  paintSpend();
  toast('Cost meter reset for this visit.');
}

function exportCostCsv() {
  const rows = [['kind','time','name_or_task','provider_source','model','account','via','known','estimated','micros','usd_est','input_tokens','cached_input_tokens','output_tokens','builder_tier','policy_violations','note']];
  for (const r of (lines.log || [])) {
    rows.push(['resident', new Date(r.at).toISOString(), r.name||'', r.provider||'', r.model||'', r.account||'', r.via||'', r.known?'1':'0', r.estimated?'1':'0', String(r.micros||0), ((r.micros||0)/1e6).toFixed(6), r.inputTokens ?? '', r.cachedInputTokens ?? '', r.outputTokens ?? '', '', '', '']);
  }
  for (const r of (lines.builderLog || [])) {
    rows.push(['builder_opencode', new Date(r.at).toISOString(), r.task||'', r.source||'opencode', r.model||'', '', '', r.known?'1':'0', r.estimated?'1':'0', String(r.micros||0), ((r.micros||0)/1e6).toFixed(6), r.inputTokens ?? '', r.cachedInputTokens ?? '', r.outputTokens ?? '', r.tier || builderModelTier(r.model, r.provider), [(r.violations||[]).join('|'), r.grandfathered ? 'pre_policy' : ''].filter(Boolean).join('|'), r.note||'']);
  }
  const blob = new Blob([rows.map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(',')).join('\n')], {type:'text/csv'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `phalanstere-cost-ledger-${new Date().toISOString().slice(0,10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function toggleCostBoard() {
  const d = $('costBoard'); if (!d) return;
  if (d.open) d.close(); else {
    paintCostBoard();
    d.showModal();
    if (lines.relay && !lines.builderDetail?.available) {
      syncBuilderUsageFromRelay(60).then(r => { if (r.added) { paintSpend(); paintCostBoard(); } }).catch(() => {});
      syncBuilderDetailFromRelay(detailDaysForWindow(ledgerWindow), 10).then(r => { if (r.available) paintCostBoard(); }).catch(() => {});
    }
  }
}

/* ---------- meeting room (F6) ---------- */
const meetingRoom = () => [...house.rooms.values()].filter(r => r.slot.type === 'meeting').sort((a, b) => a.slot.floor - b.slot.floor || a.slot.reach - b.slot.reach)[0] || null;
function defaultMeetingPick(open) {
  // Basic Run: all residents share the same model key, so pick by route ok instead
  const pick = [], seen = new Set();
  for (const a of open) { const r = route(a.data); if (r.ok && !seen.has(a.data.id)) { seen.add(a.data.id); pick.push(a); } if (pick.length === 4) break; }
  for (const a of open) if (pick.length < 4 && !pick.includes(a) && route(a.data).ok) pick.push(a);
  return pick.slice(0, 3); // default 3, but user can add 4th
}
function meetingEstimate(agents, q) {
  const parts = [];
  for (const a of agents) { parts.push(estimateCall(a, `Meeting question: ${q}`, 300)); parts.push(estimateCall(a, `Meeting question: ${q} ` + 'x'.repeat(1400), 250)); }
  if (agents.length) parts.push(estimateCall(agents[0], `Meeting question: ${q} ` + 'x'.repeat(2600), 300));
  return groupEstimate(parts);
}
function openMeeting() {
  if (!meeting.running) { meetSel = null; $('meetOut').replaceChildren(); }
  // show cost estimate before opening
  const q = $('askText')?.value || 'What is the shared house rule for the kitchen?';
  const est = meetingEstimate(house.agents, q);
  const estLine = est.known
    ? `${est.local ? 'Free ' : ''}through ${est.local ? 'local relay' : 'model'}: about ${formatUSD(est.micros)}`
    : 'cost not estimated';
  $('meetOut').innerHTML = `<p>Estimated cost per round (${house.agents.length} residents answering): ${estLine}</p>` + ($('meeting').open ? '' : '<p>Select residents to speak, then open the meeting.</p>');
  paintMeet();
  if (!$('meeting').open) $('meeting').showModal();
}
function paintMeet() {
  const who = $('meetWho'); if (!who) return;
  const room = meetingRoom();
  const open = meeting.running ? meeting.participants.slice() : house.agents.filter(a => route(a.data).ok && !a.busy);
  if (!meeting.running) {
    if (!meetSel) meetSel = new Set(defaultMeetingPick(open).map(a => a.data.id));
    const ids = new Set(open.map(a => a.data.id)); meetSel = new Set([...meetSel].filter(id => ids.has(id)));
  } else meetSel = new Set(meeting.participants.map(a => a.data.id));
  who.innerHTML = open.length ? open.map(a => {
    const on = meetSel.has(a.data.id), full = !on && meetSel.size >= 4, dis = full || meeting.running;
    return `<label><input type="checkbox" value="${esc(a.data.id)}" ${on ? 'checked' : ''} ${dis ? 'disabled' : ''}><span>${dot(a.data.provider)}<b>${esc(a.data.name)}</b> <small>${esc(a.data.model)}${a.busy && !meeting.running ? ' · busy' : ''}</small></span></label>`;
  }).join('') : '<p class="sub">No resident has an open line yet. Connect Meta (for Muse/Zordon) or OpenRouter (for the rest), or start the local relay.</p>';
  if (!meeting.running) who.querySelectorAll('input').forEach(cb => cb.onchange = () => { if (cb.checked) meetSel.add(cb.value); else meetSel.delete(cb.value); paintMeet(); });
  const chosen = open.filter(a => meetSel.has(a.data.id)), q = $('meetText').value.trim();
  const est = (chosen.length >= 3 && chosen.length <= 4) ? meetingEstimate(chosen, q || 'question') : null;
  const bits = [];
  if (!room) bits.push('This house has no meeting room. Add one under Shared rooms and build the house first.');
  else if (chosen.length < 3 || chosen.length > 4) bits.push(open.length < 3 ? 'Three residents with an open line are needed for a meeting.' : (chosen.length > 4 ? `Choose up to four residents (${chosen.length} chosen).` : `Choose three or four residents (${chosen.length} chosen).`));
  const chairWrap = $('meetChairWrap'), chairSel = $('meetChair');
  if (chairWrap && chairSel) {
    // Default to Zordon when included, unless the visitor chooses another chair (upgrade-2).
    const z = chosen.find(a => (a.data.name || '').toLowerCase() === 'zordon');
    const defaultChair = z || chosen[0] || null;
    if (meeting.chairId && !chosen.some(a => a.data.id === meeting.chairId)) meeting.chairId = null;
    const chair = chosen.find(a => a.data.id === meeting.chairId) || defaultChair;
    chairWrap.hidden = !chosen.length || meeting.running;
    chairSel.innerHTML = chosen.map(a => `<option value="${esc(a.data.id)}" ${chair === a ? 'selected' : ''}>${esc(a.data.name)}${a === z ? ' (default chair)' : ''}</option>`).join('');
    if (!meeting.running) chairSel.onchange = () => { meeting.chairId = chairSel.value; };
  }
  if (est) bits.push(estimateText(est, `Estimated cost for ${chosen.length * 2 + 1} calls`));
  $('meetEst').textContent = bits.join(' ');
  const ready = !!room && !!q && chosen.length >= 3 && chosen.length <= 4 && !meeting.running;
  $('meetGo').disabled = !ready;
  $('meetGo').textContent = ready && est?.known ? `Start meeting · about ${formatUSD(est.micros)}` : 'Start meeting';
  $('meetStop').hidden = !meeting.running; $('meetStop').disabled = false;
  $('meetClose').disabled = meeting.running; $('meetText').disabled = meeting.running;
  const fileBtn = $('meetFile'); if (fileBtn) { fileBtn.disabled = meeting.running || !String($('meetOut')?.textContent || '').trim(); }
}
async function startMeeting() {
  if (meeting.running) return;
  const q = $('meetText').value.trim(), room = meetingRoom();
  const chosen = house.agents.filter(a => meetSel?.has(a.data.id)).slice(0, 3);
  if (!q || !room || chosen.length !== 3) return;
  for (const a of chosen) if (!(await ensureRoleAck(a))) return;
  meeting.running = true; meeting.abort = new AbortController(); meeting.participants = chosen;
  const signal = meeting.abort.signal, out = $('meetOut'); out.replaceChildren(); paintMeet();
  const spots = room.spots.filter(s => s.kind === 'meeting'), used = new Set();
  for (const a of chosen) { const sp = spots.find(s => !used.has(s) && (!s.busy || s.busy === a)); if (sp) { used.add(sp); a.goto(room, sp); } }
  focusRoom(room);
  const add = cls => { const el = document.createElement('article'); if (cls) el.className = cls; out.append(el); return el; };
  const addText = (title, text) => { const el = add(); const h = document.createElement('h3'); h.textContent = title; const p = document.createElement('p'); p.textContent = text; el.append(h, p); out.append(el); return el; };
  const addAnswer = (a, sub) => { const el = add(); const h = document.createElement('h3'); h.innerHTML = `${dot(a.data.provider)}${esc(a.data.name)} <small>${esc(sub)}</small>`; const p = document.createElement('p'); p.textContent = 'Waiting…'; el.append(h, p); out.append(el); return el; };
  const call = async (a, prompt, el) => {
    if (signal.aborted) return { ok: false, aborted: true, text: '' };
    const p = el.querySelector('p'); a.busy++; a.tag.classList.add('busy'); let text = '';
    try {
      const msgs = withJournalContext(a, [{ role: 'user', content: prompt }]);
      const res = await ask(a, msgs, t => { text = t; p.textContent = t; }, signal);
      text = res.text || text; p.textContent = text || '(empty answer)'; return { ok: true, text };
    } catch (e) {
      if (e?.name === 'AbortError') { if (text) p.textContent = text; return { ok: false, aborted: true, text }; }
      return { ok: false, error: messageFor(e).text, text };
    } finally { a.busy = Math.max(0, a.busy - 1); a.tag.classList.remove('busy'); }
  };
  const stopWith = msg => {
    addText('Meeting stopped', msg);
    meeting.running = false; meeting.abort = null; chosen.forEach(a => a.toDesk());
    paintMeet(); if (sel?.agent && !$('say')?.value) paintCard();
  };
  const names = chosen.map(a => a.data.name), qline = `Meeting question: ${q}`;
  try {
    const r1 = chosen.map(a => addAnswer(a, 'first answer'));
    const first = await Promise.all(chosen.map((a, i) => call(a, `${qline}\n\nGive your own answer in under 120 words. You are one of three residents (${names.join(', ')}) answering before you hear the others.`, r1[i])));
    const fail1 = first.find(f => !f.ok); if (fail1) return stopWith(fail1.aborted ? 'Stopped.' : (fail1.error || 'A participant could not answer.'));
    const t1 = chosen.map((a, i) => `${a.data.name}: ${first[i].text}`).join('\n\n');
    const r2 = chosen.map(a => addAnswer(a, 'reply to the others'));
    const second = await Promise.all(chosen.map((a, i) => call(a, `${qline}\n\nFirst answers:\n${t1}\n\nYou are ${a.data.name}. Reply to the other two residents: say what you agree with, what you dispute, and what the group should conclude. Under 100 words.`, r2[i])));
    const fail2 = second.find(f => !f.ok); if (fail2) return stopWith(fail2.aborted ? 'Stopped.' : (fail2.error || 'A participant could not reply.'));
    const t2 = chosen.map((a, i) => `${a.data.name}: ${second[i].text}`).join('\n\n');
    // Chair: visitor's choice, otherwise Zordon by default when present (upgrade-2).
    const chosenId = $('meetChair')?.value || meeting.chairId;
    const selectedIdx = chosenId ? chosen.findIndex(a => a.data.id === chosenId) : -1;
    const defaultIdx = chosen.findIndex(a => (a.data.name || '').toLowerCase() === 'zordon');
    const chairIndex = selectedIdx >= 0 ? selectedIdx : Math.max(0, defaultIdx);
    const chair = chosen[chairIndex], fel = add('final'); fel.innerHTML = `<h3>${dot(chair.data.provider)}${esc(chair.data.name)} <small>chair · agreed answer</small></h3>`; const fp = document.createElement('p'); fp.textContent = 'Writing the summary…'; fel.append(fp);
    const sum = await call(chair, `${qline}\n\nFirst answers:\n${t1}\n\nReplies:\n${t2}\n\nYou are ${chair.data.name}, chairing this meeting. Restate the question, give each resident their turn in brief, name where they actually disagree, and return one agreed answer for the visitor in under 180 words. Note the dissent explicitly if it matters.`, fel);
    if (!sum.ok) return stopWith(sum.aborted ? 'Stopped before a summary was written.' : (sum.error || 'The summary could not be written.'));
    for (const a of chosen) a.messages.push({ role: 'note', content: `Meeting on “${q}”:\n${sum.text}` });
    addToBoard(chair.data.name, `Meeting: ${q} → ${sum.text.slice(0, 400)}`, 'meeting');
    meeting.last = { question: q, chair: chair.data.name, transcript: $('meetOut')?.innerText || $('meetOut')?.textContent || '', at: Date.now() };
    toast('The meeting ended with one agreed answer (saved to Memory board).');
    meeting.running = false; meeting.abort = null; chosen.forEach(a => { a.dwell = 20; a.toDesk(); });
    paintMeet(); if (sel?.agent && !$('say')?.value) paintCard();
  } catch (e) { stopWith(messageFor(e).text); }
}

/* ---------- guided tour (F2) and picture (F3) ---------- */
const TOUR_VISITED = 'phalanstere.tour.v1';
function tourRooms() {
  const byType = t => [...house.rooms.values()].filter(r => r.slot.type === t).sort((a, b) => a.slot.floor - b.slot.floor || a.slot.reach - b.slot.reach);
  return { studio: house.agents[0]?.home || byType('studio')[0], shared: byType('library')[0] || byType('kitchen')[0] || byType('breakroom')[0] || byType('meeting')[0], meeting: byType('meeting')[0] };
}
function cancelTour() {
  if (!touring) return;
  touring = false; tourToken++; tourTimers.forEach(clearTimeout); tourTimers = []; $('tour').hidden = true;
}
function startTour() {
  if (!house.group || !cfg) return;
  cancelTour(); const token = ++tourToken, { studio, shared, meeting: mroom } = tourRooms();
  touring = true; tourTimers = []; $('tour').hidden = false; safeStore.set(TOUR_VISITED, '1');
  const show = text => { if (touring && token === tourToken) $('tourText').textContent = text; };
  const at = (ms, fn) => tourTimers.push(setTimeout(() => { if (touring && token === tourToken) fn(); }, ms));
  if (!calm) overview(false, 5);
  show('Welcome to the phalanstère: a house for AI residents, built from one JSON file.');
  if (studio) at(6000, () => { focusRoom(studio, 4); show('Each resident lives in a studio, with a desk, a bed and a lamp that lights when someone is home.'); });
  if (shared) at(12000, () => { focusRoom(shared, 4); show(`${shared.label}: shared rooms bring everyone together. Kitchens, libraries, workshops and meeting rooms are all furnished.`); });
  at(18000, () => { const a = house.agents.find(x => route(x.data).ok) || house.agents.find(x => x.data.role) || house.agents[0]; if (a) select({ agent: a }); show('Click a resident to read its role and talk. Exploring is free; replies need a connected account, and the key stays in your browser.'); });
  if (mroom) at(24000, () => { select({ room: mroom }); show('The meeting room: call three residents to the table and they debate a question, then return one agreed answer.'); });
  at(29500, () => { cancelTour(); select(null); overview(false, 2.5); toast('The tour is over. Explore wherever you like.'); });
}
function maybeTour() {
  if (calm) { safeStore.set(TOUR_VISITED, '1'); return; }
  if (safeStore.get(TOUR_VISITED) === '1') return;
  if (/[?&]code=/.test(location.search)) return;
  startTour();
}
function exportPicture() {
  cancelTour();
  try {
    renderer.render(scene, camera);
    renderer.domElement.toBlob(blob => {
      if (!blob) { toast('The picture could not be made in this browser.'); return; }
      const slug = (cfg?.name || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'phalanstere';
      const a = document.createElement('a'), url = URL.createObjectURL(blob);
      a.href = url; a.download = slug + '.png'; document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      toast('Picture saved as a PNG.');
    }, 'image/png');
  } catch { toast('This browser could not make a PNG of the view.'); }
}

/* ---------- name tags ---------- */
function makeTag(a) { const t = document.createElement('div'); t.className = 'tag'; t.hidden = true; t.innerHTML = `${dot(a.data.provider)}<b></b><span class="bubble" hidden></span>`; t.querySelector('b').textContent = a.data.name; $('tags').append(t); a.tag = t; }
function placeTags() { const w = innerWidth, h = innerHeight, near = camera.position.distanceTo(controls.target); for (const a of house.agents) { const show = a.root.visible && (names || a.busy || a.attending || sel?.agent === a || (sel?.room && a.room === sel.room && near < 14)); if (show) { tmp.copy(a.root.position); tmp.y += 1.45; tmp.project(camera); } const on = !!show && tmp.z < 1 && Math.abs(tmp.x) < 1.1; if (a.tag.hidden === on) a.tag.hidden = !on; if (on) { a.tag.style.transform = `translate(${((tmp.x + 1) / 2 * w).toFixed(1)}px,${((1 - tmp.y) / 2 * h).toFixed(1)}px) translate(-50%,-100%)`; const bEl = a.tag.querySelector('.bubble'); if (bEl) { const bTxt = a.attentionBubble || ''; bEl.hidden = !bTxt; if (bEl.textContent !== bTxt) bEl.textContent = bTxt; } } } }

/* ---------- configuration panel ---------- */
function openPanel(v) { $('panel').hidden = !v; $('open').setAttribute('aria-expanded', v); if (v && innerWidth <= 900) { sel = null; $('card').hidden = true; } }
function tab(t) { for (const n of ['building', 'residents', 'memory', 'file']) { const tb=$('t-'+n), pb=$('p-'+n); if(!tb||!pb) continue; tb.setAttribute('aria-selected', n === t); pb.hidden = n !== t; } if (t === 'file') { $('json').value = JSON.stringify(draft, null, 2); paintPresets(); } if (t === 'memory') { paintMemory(); } }
for (const n of ['building', 'residents', 'memory', 'file']) $('t-' + n).onclick = () => tab(n);
$('open').onclick = () => { cancelTour(); openPanel($('panel').hidden); }; $('closePanel').onclick = () => openPanel(false); $('closeCard').onclick = () => { cancelTour(); const hadFramed = !!(attention.active?.mode === 'frame' && attention.active?.priorView); select(null); if (!hadFramed && attention.getMode() !== 'off') overview(); }; $('home').onclick = () => { cancelTour(); select(null, true); overview(); };
const stepper = (id, label, v, lo, hi, st = 1) => `<div class="step"><span id="${id}l">${label}</span><button data-s="${id}" data-d="${-st}" aria-label="Fewer: ${label}" ${v <= lo ? 'disabled' : ''}>−</button><output id="${id}">${v}</output><button data-s="${id}" data-d="${st}" aria-label="More: ${label}" ${v >= hi ? 'disabled' : ''}>+</button></div>`;
const B = { floors: ['Floors', 1, 6], centralBays: ['Central bays', 3, 9, 2], wingBays: ['Bays per wing', 0, 5], agentsPerStudio: ['Residents per studio', 1, 2] };
function touch() { $('build').disabled = JSON.stringify(draft) === JSON.stringify(cfg); $('undo').disabled = !past.length; const p = plan(draft), n = p.agents.length; $('forecast').textContent = `${p.slots.length} rooms on ${p.dims.floors} floor${p.dims.floors > 1 ? 's' : ''}, ${n} resident${n === 1 ? '' : 's'}`; }
function paintPanel() {
  $('p-building').innerHTML = `<label class="f">Name<input id="cName" maxlength="60" value="${esc(draft.name)}"></label><div class="seed"><label class="f">Seed<input id="cSeed" maxlength="24" value="${esc(draft.seed)}"></label><button id="roll">New seed</button></div><h3>Structure</h3>${Object.entries(B).map(([k, b]) => stepper('b-' + k, b[0], draft.building[k], b[1], b[2], b[3])).join('')}<h3>Shared rooms</h3>${COMMUNAL.map(t => stepper('r-' + t, ROOM_TYPES[t].plural, draft.rooms[t], 0, 6)).join('')}${Object.keys(draft.overrides).length ? `<button id="clearOv" class="plain">Clear ${Object.keys(draft.overrides).length} hand-made room changes</button>` : ''}`;
  $('cName').oninput = e => { draft.name = e.target.value || 'Phalanstère'; touch(); }; $('cSeed').oninput = e => { draft.seed = e.target.value || '1'; touch(); }; $('roll').onclick = () => { draft.seed = String(Math.floor(Math.random() * 9000) + 1000); $('cSeed').value = draft.seed; touch(); }; if ($('clearOv')) $('clearOv').onclick = () => { draft.overrides = {}; paintPanel(); };
  paintResidents(); touch();
}
function creditLine(st) {
  if (!('limit' in st)) return 'Spending limit not read yet. Use Refresh credit to check it.';
  if (st.creditLeft != null) {
    const left = Number(st.creditLeft), lim = st.limit != null ? Number(st.limit) : null;
    return `Credit left: $${left.toFixed(left < 1 ? 4 : 2)}${lim != null ? ` of $${lim.toFixed(2)}` : ''}.`;
  }
  return 'No spending limit is set on this connection. Set one in your OpenRouter account so a runaway loop cannot spend more than you intend.';
}
function paintResidents() {
  const box = $('p-residents');
  if (!$('accounts')) box.innerHTML = '<div id="accounts"></div><div id="resFields"></div>';
  paintAccounts(); paintResFields();
}
function paintAccounts() {
  const box = $('accounts'); if (!box) return;
  const parts = [];
  parts.push(`<p class="note">${lines.relay ? 'Your local relay is running. Replies use the keys on your computer.' : 'Exploring the house is free. Replies need a connected account, or the local relay on your own computer.'}</p>`);
  if (lines.notice) parts.push(`<p class="line err" role="alert">${esc(lines.notice.text)}</p>`);
  const or = lines.accounts.openrouter || { connected: false };
  if (or.connected) {
    parts.push(`<section class="acct" aria-label="OpenRouter account"><h3>OpenRouter <span class="pill on">Connected</span></h3><p>${esc(creditLine(or))}</p><p class="sub">${or.remembered ? 'Remembered on this device until you disconnect.' : 'Kept in this browser tab only. Closing the tab forgets the key.'}</p><label class="chk"><input type="checkbox" id="orRemember" ${or.remembered ? 'checked' : ''}>Remember on this device</label><div class="row"><button type="button" data-line="refresh">Refresh credit</button><button type="button" data-line="disconnect">Disconnect</button><a href="${accountUrl('openrouter')}" target="_blank" rel="noopener">Open OpenRouter</a></div></section>`);
  } else {
    parts.push(`<section class="acct" aria-label="OpenRouter account"><h3>OpenRouter <span class="pill">Not connected</span></h3><p class="sub">Sign in at openrouter.ai and pay only for what your residents use. The key stays in this browser.</p><button type="button" class="main" data-line="connect">Connect OpenRouter</button></section>`);
  }
  const metaAcc = lines.accounts.meta || { connected: false };
  if (metaAcc.connected) {
    parts.push(`<section class="acct" aria-label="Meta account"><h3>Meta <span class="pill on">Connected</span></h3><p class="sub">${metaAcc.remembered ? 'Remembered on this device until you disconnect.' : 'Kept in this browser tab only.'} Runs Muse / Zordon as meta/muse-spark-1.1 directly on Meta.</p><label class="chk"><input type="checkbox" id="metaRemember" ${metaAcc.remembered ? 'checked' : ''}> Remember on this device</label><div class="bar"><button type="button" data-line="disconnect-meta">Disconnect Meta</button></div></section>`);
  } else {
    parts.push(`<section class="acct" aria-label="Meta account"><h3>Meta <span class="pill">Not connected</span></h3><p class="sub">Paste your Meta API key (Muse) to run Muse & Zordon directly on Meta instead of via OpenRouter. The key stays in this browser, never in a house file.</p><div class="row2"><label class="f">Meta API key<input type="password" id="metaKeyIn" placeholder="LLM_..."></label><button type="button" class="main" data-line="connect-meta">Connect Meta</button></div></section>`);
  }

  const dsAcc = lines.accounts.deepseek || { connected: false };
  if (dsAcc.connected) {
    parts.push(`<section class="acct" aria-label="DeepSeek account"><h3>DeepSeek <span class="pill on">Connected</span></h3><p class="sub">${dsAcc.remembered ? 'Remembered on this device until you disconnect.' : 'Kept in this browser tab only.'} Runs DeepSeek as deepseek-chat / deepseek-reasoner directly.</p><label class="chk"><input type="checkbox" id="dsRemember" ${dsAcc.remembered ? 'checked' : ''}> Remember on this device</label><div class="bar"><button type="button" data-line="disconnect-deepseek">Disconnect DeepSeek</button></div></section>`);
  } else {
    parts.push(`<section class="acct" aria-label="DeepSeek account"><h3>DeepSeek <span class="pill">Not connected</span></h3><p class="sub">Paste your DeepSeek API key to run DeepSeek directly (reasoning-out-loud test). The key stays in this browser, never in a house file. Or use OpenRouter.</p><div class="row2"><label class="f">DeepSeek API key<input type="password" id="dsKeyIn" placeholder="sk-..."></label><button type="button" class="main" data-line="connect-deepseek">Connect DeepSeek</button></div></section>`);
  }


  const qwAcc = lines.accounts.qwen || { connected: false };
  if (qwAcc.connected) {
    parts.push(`<section class="acct" aria-label="Qwen account"><h3>Qwen <span class="pill on">Connected</span></h3><p class="sub">${qwAcc.remembered ? 'Remembered on this device until you disconnect.' : 'Kept in this browser tab only.'} Runs Qwen as qwen2.5-72b-instruct directly.</p><label class="chk"><input type="checkbox" id="qwRemember" ${qwAcc.remembered ? 'checked' : ''}> Remember on this device</label><div class="bar"><button type="button" data-line="disconnect-qwen">Disconnect Qwen</button></div></section>`);
  } else {
    parts.push(`<section class="acct" aria-label="Qwen account"><h3>Qwen <span class="pill">Not connected</span></h3><p class="sub">Paste your Qwen/DashScope API key to run Qwen directly (trash-can duo bloc test). The key stays in this browser, never in a house file. Or use OpenRouter.</p><div class="row2"><label class="f">Qwen API key<input type="password" id="qwKeyIn" placeholder="sk-..."></label><button type="button" class="main" data-line="connect-qwen">Connect Qwen</button></div></section>`);
  }
  const llAcc = lines.accounts.llama || { connected: false };
  if (llAcc.connected) {
    parts.push(`<section class="acct" aria-label="Llama account"><h3>Llama <span class="pill on">Connected</span></h3><p class="sub">${llAcc.remembered ? 'Remembered on this device until you disconnect.' : 'Kept in this browser tab only.'} Meta elder, bridge between founders and open-weights wing.</p><label class="chk"><input type="checkbox" id="llRemember" ${llAcc.remembered ? 'checked' : ''}> Remember on this device</label><div class="bar"><button type="button" data-line="disconnect-llama">Disconnect Llama</button></div></section>`);
  } else {
    parts.push(`<section class="acct" aria-label="Llama account"><h3>Llama <span class="pill">Not connected</span></h3><p class="sub">Paste your Llama API key to run Llama directly (alley diplomacy). Key stays in browser, or use OpenRouter meta-llama.</p><div class="row2"><label class="f">Llama API key<input type="password" id="llKeyIn" placeholder="LLM_..."></label><button type="button" class="main" data-line="connect-llama">Connect Llama</button></div></section>`);
  }
  const ocRelay = lines.relay?.providers?.opencode?.ready;
  parts.push(`<section class="acct" aria-label="OpenCode account"><h3>OpenCode <span class="pill">Local version only</span></h3><p class="sub">${ocRelay ? 'Your local relay has an OpenCode key and lists its paid models.' : 'OpenCode is available in the local version only: run local/phalanstere.py with OPENCODE_API_KEY. Free OpenCode models are never listed.'} <a href="${REPO_URL}" target="_blank" rel="noopener">Local version</a></p></section>`);
  if (or.connected && draft?.agents?.length) {
    const rows = draft.agents.map((g, i) => {
      if ((g.via && g.via !== 'openrouter') || ['ollama', 'custom', 'opencode'].includes(g.provider)) return '';
      const d = { ...g, group: i }, m = openRouterMapping(d);
      if (m.state === 'loading') return `<div class="maprow"><b>${esc(g.name)}</b><small>Reading the live OpenRouter model list…</small></div>`;
      if (m.state === 'error') return `<div class="maprow"><b>${esc(g.name)}</b><small>${esc(m.error || 'The live model list could not be read.')}</small></div>`;
      if (m.state === 'ready' && !editingMap.has(i)) return `<div class="maprow"><b>${esc(g.name)} <small>${esc(m.model)}</small></b><small>${m.exact ? 'Matches the live OpenRouter list.' : 'Confirmed by you.'}</small><button type="button" data-map-edit="${i}">Change model</button></div>`;
      return `<div class="maprow"><b>${esc(g.name)} <small>wanted: ${esc(g.model || 'any')}</small></b>${mappingPicker(d, 'panel-' + i)}</div>`;
    }).join('');
    if (rows) parts.push(`<h3>OpenRouter models for residents</h3><p class="sub">Nothing is guessed. Pick a model from OpenRouter's live list, then confirm it. Changes apply to the next reply.</p>${rows}`);
  }
  box.innerHTML = parts.join('');
  wireLineButtons(box);
  const rem = $('orRemember'); if (rem) rem.onchange = () => { setRemember('openrouter', rem.checked); paintAccounts(); };
  const mrem = $('metaRemember'); if (mrem) mrem.onchange = () => { setRemember('meta', mrem.checked); paintAccounts(); };
  const dsrem = $('dsRemember'); if (dsrem) dsrem.onchange = () => { setRemember('deepseek', dsrem.checked); paintAccounts(); };
  const qwrem = $('qwRemember'); if (qwrem) qwrem.onchange = () => { setRemember('qwen', qwrem.checked); paintAccounts(); };
  const llrem = $('llRemember'); if (llrem) llrem.onchange = () => { setRemember('llama', llrem.checked); paintAccounts(); };
  box.querySelectorAll('[data-map-edit]').forEach(b => b.onclick = () => { editingMap.add(+b.dataset.mapEdit); paintAccounts(); });
  box.querySelectorAll('[data-map-go]').forEach(go => go.onclick = () => {
    const i = +go.dataset.idx, g = draft.agents[i]; if (!g) return;
    const selEl = go.closest('.picker')?.querySelector('select[data-map-select]'); if (!selEl) return;
    try { saveOpenRouterMapping({ ...g, group: i }, selEl.value); editingMap.delete(i); toast(`${g.name} will use ${selEl.value} through OpenRouter.`); paintAccounts(); if (sel?.agent && !$('say')?.value) paintCard(); }
    catch (e) { toast(e.message || 'Choose a model from the live list.'); }
  });
}
function paintResFields() {
  const box = $('resFields'); if (!box) return;
  const govHint = `<p class="sub">Governance: adding a roommate? Log a decision in Memory tab first (see docs/governance.md).</p>`;
  box.innerHTML = govHint + `${draft.agents.map((g, i) => `<fieldset><legend>${dot(g.provider)}${esc(g.name)}</legend><div class="row2"><label class="f">Name<input id="g${i}name" data-g="${i}" data-k="name" maxlength="24" value="${esc(g.name)}"></label><label class="f">Provider<select id="g${i}prov" data-g="${i}" data-k="provider">${Object.entries(PROVIDERS).map(([k, p]) => `<option value="${k}" ${k === g.provider ? 'selected' : ''}>${p.label}</option>`).join('')}</select></label></div><label class="f">Model<input id="g${i}model" data-g="${i}" data-k="model" list="m-${g.provider}" value="${esc(g.model)}" autocapitalize="off" spellcheck="false"></label>${g.provider === 'openrouter' ? '<p class="note">Pick a model from the live list after connecting OpenRouter, or let it match a suggested model and confirm it under Accounts above.</p>' : g.provider === 'opencode' ? '<p class="note">OpenCode works through the local relay with OPENCODE_API_KEY. Paid models only.</p>' : ''}<label class="f">Role<textarea id="g${i}role" data-g="${i}" data-k="role" rows="2">${esc(g.role)}</textarea></label>${stepper('g-' + i, 'How many', g.count, 1, 20)}<button class="plain" data-rm="${i}">Remove ${esc(g.name)}</button></fieldset>`).join('')}<button id="addG">Add a resident</button>${Object.keys(PROVIDERS).map(p => `<datalist id="m-${p}"></datalist>`).join('')}`;
  for (const p in PROVIDERS) if (draft.agents.some(g => g.provider === p)) Promise.resolve(models(p)).then(l => { const d = $('m-' + p); if (d) d.replaceChildren(...l.map(m => { const o = document.createElement('option'); o.value = m; return o; })); });
  box.querySelectorAll('[data-g]').forEach(el => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => { const g = draft.agents[el.dataset.g], k = el.dataset.k; if (k === 'provider') { const old = PROVIDERS[g.provider]; g.provider = el.value; g.model = PROVIDERS[el.value].model; if (g.name === old.bot) g.name = PROVIDERS[el.value].bot; paintResidents(); touch(); } else g[k] = el.value || (k === 'name' ? PROVIDERS[g.provider].bot : k === 'model' ? PROVIDERS[g.provider].model : ''); touch(); }));
  box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { draft.agents.splice(+b.dataset.rm, 1); paintResidents(); touch(); });
  $('addG').disabled = draft.agents.reduce((s, g) => s + g.count, 0) >= MAX_AGENTS; $('addG').onclick = () => { const used = new Set(draft.agents.map(g => g.provider)), p = Object.keys(PROVIDERS).find(k => !used.has(k)) || 'anthropic'; draft.agents.push({ name: PROVIDERS[p].bot, provider: p, model: PROVIDERS[p].model, count: 1, role: '' }); paintResidents(); touch(); $('g' + (draft.agents.length - 1) + 'name').focus(); };
}
$('panel').addEventListener('click', e => { const b = e.target.closest('[data-s]'); if (!b) return; const id = b.dataset.s, [kind, key] = [id[0], id.slice(2)], obj = kind === 'b' ? draft.building : kind === 'r' ? draft.rooms : draft.agents[key], k = kind === 'g' ? 'count' : key, [lo, hi] = kind === 'b' ? [B[key][1], B[key][2]] : kind === 'r' ? [0, 6] : [1, 20]; let v = Math.max(lo, Math.min(hi, obj[k] + +b.dataset.d)); if (kind === 'g' && v > obj[k] && draft.agents.reduce((s, g) => s + g.count, 0) >= MAX_AGENTS) { toast(`The house holds ${MAX_AGENTS} residents at most.`); v = obj[k]; } obj[k] = v; $(id).textContent = v; const [m, p] = $(id).parentNode.querySelectorAll('button'); m.disabled = v <= lo; p.disabled = v >= hi; touch(); });
async function commit(raw, opts = {}) { const { config, notes } = normalize(raw); if (cfg) past.push(cfg); if (past.length > 30) past.shift(); const r = await build(config, { ...opts, notes: [...(opts.notes || []), ...notes] }); syncRoutine(); return r; }
$('build').onclick = () => { commit(draft); if (innerWidth <= 900) openPanel(false); }; $('undo').onclick = () => { if (past.length) build(past.pop()); };

/* file and presets */
async function readFile(f) { if (!f) return; try { if (f.size > 1e6) throw new Error('That file is over 1 MB, which is too large for a house plan.'); let raw; try { raw = JSON.parse(await f.text()); } catch (e) { throw new Error(`${f.name} is not valid JSON. ${e.message}`); } $('fileErr').textContent = ''; await commit(raw, { imported: true, notes: [`Built from ${f.name}.`] }); tab('file'); } catch (e) { openPanel(true); tab('file'); $('fileErr').textContent = e.message; } }
$('file').onchange = e => { readFile(e.target.files[0]); e.target.value = ''; }; addEventListener('dragover', e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); document.body.classList.add('drag'); } }); addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); }); addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drag'); readFile(e.dataTransfer.files[0]); });
$('applyJson').onclick = () => { let raw; try { raw = JSON.parse($('json').value); } catch (e) { $('fileErr').textContent = 'This is not valid JSON. ' + e.message; return; } try { commit(raw, { imported: true }).then(() => tab('file')); $('fileErr').textContent = ''; } catch (e) { $('fileErr').textContent = e.message; } };
$('copyJson').onclick = () => navigator.clipboard.writeText($('json').value).then(() => toast('Copied.'), () => { $('json').select(); toast('Copying was blocked. The text is selected, so press Ctrl+C.'); }); $('saveJson').onclick = () => download('phalanstere-config.json', $('json').value).catch(() => toast('The download did not go through. Use Copy instead.'));
$('shareLink').onclick = async () => {
  try {
    const url = await makeShareUrl(normalize(cfg).config);
    try { await navigator.clipboard.writeText(url); toast('Share link copied. It opens this house in another browser.'); }
    catch { window.prompt('Copy this share link:', url); }
  } catch (e) { toast(e.message || 'The share link could not be made.'); }
};
async function paintPresets() {
  let saved = []; try { saved = await listPresets(); } catch { toast('Saved presets could not be read.'); } const box = $('presets'); box.replaceChildren(); $('presetWhere').textContent = `New presets are saved ${presetHome()}.`;
  const row = (p, own) => { const r = document.createElement('div'); r.className = 'preset'; const b = document.createElement('button'); b.textContent = p.name; const a = expandAgents(normalize(p.config).config).length, s = document.createElement('small'); s.textContent = `${a} resident${a === 1 ? '' : 's'}`; b.append(s); b.onclick = () => { $('fileErr').textContent = ''; return commit(p.config, { imported: false }).then(() => tab('file')); }; r.append(b); if (own) { const x = document.createElement('button'); x.textContent = 'Delete'; x.className = 'plain'; x.onclick = async () => { if (x.dataset.sure) { try { await deletePreset(p); } catch (e) { toast(e.message || 'It could not be deleted.'); } paintPresets(); } else { x.dataset.sure = 1; x.textContent = 'Really delete?'; } }; r.append(x); } box.append(r); };
  for (const p of saved) try { row(p, true); } catch { /* unreadable preset */ } PRESETS.forEach(p => row(p));
}
$('savePreset').onsubmit = async e => { e.preventDefault(); const n = $('presetName').value.trim(); if (!n) return; try { toast(await savePreset(n, normalize(draft).config)); $('presetName').value = ''; paintPresets(); } catch (x) { toast(x.message); } };
const _mf = $('memoryForm'); if (_mf) _mf.onsubmit = e => { e.preventDefault(); const txt = $('memoryText').value.trim(); const type = $('memoryType').value || 'note'; if (!txt) return; addToBoard('visitor', txt, type); $('memoryText').value = ''; toast('Added to blackboard.'); };
const _mc = $('memoryClear'); if (_mc) _mc.onclick = () => { if (!confirm('Clear the whole blackboard?')) return; houseMemory = clearMemory(cfg?.seed || 'house'); paintMemory(); toast('Blackboard cleared.'); };
const _ds = $('docSave'); if (_ds) _ds.onclick = () => { const el = $('sharedDoc'); const txt = el.value; sharedDoc = saveDoc(cfg?.seed || 'house', txt); paintMemory(); toast('Shared doc saved.'); };
const _dc = $('docClear'); if (_dc) _dc.onclick = () => { if (!confirm('Clear shared doc?')) return; sharedDoc = saveDoc(cfg?.seed || 'house', ''); const sd=$('sharedDoc'); if (sd) sd.value=''; paintMemory(); toast('Doc cleared.'); };

/* ---------- bottom bar ---------- */
let midnightInvited = false;
function setHour(h) {
  const prev = hour;
  hour = h; $('hour').value = h; const m = Math.round((h % 1) * 60); $('hourText').textContent = `${String(Math.floor(h) % 24).padStart(2, '0')}:${String(m).padStart(2, '0')}`; sky.set(h); renderer.shadowMap.needsUpdate = true; checkResidentAgency();
  // Midnight on the house clock (or New Year's Day on the visitor's calendar): invite, never auto-spend.
  const isNewYear = new Date().getMonth() === 0 && new Date().getDate() === 1;
  if (!midnightInvited && (isNewYear || (prev >= 23 && h < 1))) {
    midnightInvited = true;
    toast('🎉 Midnight at the phalanstère — click 🎉 Celebrate for a free house check-in.');
  }
}
$('hour').oninput = e => setHour(+e.target.value); $('fronts').onclick = () => { frontsOn = !frontsOn; $('fronts').setAttribute('aria-pressed', frontsOn); if (house.front) house.front.visible = frontsOn; renderer.shadowMap.needsUpdate = true; }; $('names').onclick = () => { names = !names; $('names').setAttribute('aria-pressed', names); };
$('framingMode')?.addEventListener('change', e => { const m = setFramingMode(e.target.value); toast(`Conversation framing: ${m === 'frame' ? 'Frame (1:1 chat eases to partner)' : m === 'inset' ? 'Inset (picture-in-picture, main camera stays put)' : 'Off (no camera framing)'}`); });
$('tourBtn').onclick = () => { cancelTour(); select(null); startTour(); }; $('picture').onclick = exportPicture;

  $('spend').onclick = toggleCostBoard;
  $('costClose')?.addEventListener('click', () => $('costBoard').close());
  $('costReset')?.addEventListener('click', resetSpendMeter);
  $('costExport')?.addEventListener('click', exportCostCsv);
$('autonomy').onclick = toggleAutonomy;
$('muteInitiated').onclick = toggleMuteInitiated;
$('tourSkip').onclick = () => { cancelTour(); select(null); overview(false, .8); };
$('meet').onclick = () => { cancelTour(); openMeeting(); };

function currentCelebrationPlan() {
  return freeCelebrationPlan(lines, undefined, { allowCheap: !!$('celCheap')?.checked });
}
function paintCelebration() {
  const plan = currentCelebrationPlan(), venue = celebrationRoom(house);
  const people = Math.min(house.agents.length, DEFAULT_CELEBRATION.maxParticipants);
  const est = estimateCelebration(plan, house.agents);
  const title = $('celTitle')?.value.trim() || DEFAULT_CELEBRATION.title;
  if ($('celRibbon')) $('celRibbon').textContent = `🎉 ${title.toUpperCase()}`;
  if ($('celPlan')) $('celPlan').textContent = `Line: ${plan.label}${plan.reason ? ` — ${plan.reason}` : ''}`;
  if ($('celEst')) $('celEst').textContent = `${people} resident${people === 1 ? '' : 's'} will gather in the ${venue?.label || 'shared room'} · ${est.label}`;
  if ($('celGo')) $('celGo').disabled = celebration.running || !venue || !people;
}
function openCelebration() { cancelTour(); paintCelebration(); $('celebration').showModal(); }
async function startCelebration() {
  if (celebration.running) return;
  const title = $('celTitle')?.value.trim() || DEFAULT_CELEBRATION.title;
  const plan = currentCelebrationPlan();
  const est = estimateCelebration(plan, house.agents);
  if (plan.tier === 'cheap' && est.micros > 0) {
    if (!confirm(`No free line is connected. This celebration will use the opt-in cheap Basic Run route (${est.label}). Continue?`)) return;
  }
  const out = $('celOut'); if (out) out.textContent = `Gathering the house for “${title}”…`;
  celebration.running = true; paintCelebration();
  try {
    const result = await runCelebration({
      house, plan, title, room: celebrationRoom(house), routine, gatherDelayMs: 1200,
      send: (a, prompt, routeOverride) => ask(a, [{ role: 'user', content: prompt }], null, undefined, { route: routeOverride }),
      onGather: ({ room, participants }) => {
        focusRoom?.(room);
        if (out) out.innerHTML = `<p class="sub">${participants.length} residents gathered in the ${esc(room?.label || 'shared room')}.</p>`;
      },
      onCheckIn: ({ agent, text, via }) => {
        if (!out) return;
        const row = document.createElement('div'); row.className = 'checkin';
        row.innerHTML = `<b>${esc(agent.data.name)}</b> <small>${esc(via)}</small><p>${esc(text)}</p>`;
        out.append(row);
      },
      onNotice: r => toast(r.toast),
      onBoard: r => addToBoard('House celebration', `🎉 ${r.title}: ${r.participants.join(', ')} gathered in the ${r.room.label}. ${r.checkIns.map(c => `${c.name}: ${c.text}`).join(' | ').slice(0, 900)} (${r.label}; whispers excluded)`, 'note'),
    });
    celebration.last = result;
    if (out) { const p = document.createElement('p'); p.className = 'sub'; p.textContent = result.label; out.append(p); }
  } catch (e) {
    if (out) out.textContent = `The celebration could not run: ${messageFor(e).text || e.message || 'unknown error'}`;
  }
  celebration.running = false; paintCelebration(); paintMemory(); if (sel?.agent) paintCard();
}
$('celebrate').onclick = openCelebration;
$('celClose').onclick = () => { if (!celebration.running) $('celebration').close(); };
$('celebration').addEventListener('cancel', e => { if (celebration.running) e.preventDefault(); });
$('celGo').onclick = startCelebration;
$('celCheap').addEventListener('change', paintCelebration);
$('celOccasion')?.addEventListener('change', e => { const t = $('celTitle'); if (t) t.value = OCCASIONS[e.target.value] || DEFAULT_CELEBRATION.title; paintCelebration(); });
$('celTitle')?.addEventListener('input', paintCelebration);
$('celFile') && ($('celFile').onclick = () => {
  const text = String($('celOut')?.innerText || $('celOut')?.textContent || '').trim();
  if (!text) { toast('No celebration check-ins to file yet.'); return; }
  const note = prompt('Optional note for Clio (celebration context):', '') || '';
  const plan = currentCelebrationPlan();
  const res = fileToClio({ author: 'Visitor', text, reason: 'celebration check-ins', source: 'celebration', sourceId: $('celTitle')?.value || DEFAULT_CELEBRATION.title, route: plan.label, visitorNote: note });
  if (res.ok) toast('Celebration filed to Clio inbox (pending review).');
  else if (res.error === 'cap') toast(`Filing cap reached for Visitor today (${FILE_CAP_PER_DAY}/house day).`);
  else toast('Could not file this celebration.');
});
$('meetForm').onsubmit = e => { e.preventDefault(); startMeeting(); };
$('meetText').addEventListener('input', paintMeet);
$('meetStop').onclick = () => meeting.abort?.abort();
$('meetClose').onclick = () => { if (!meeting.running) $('meeting').close(); };
$('meeting').addEventListener('cancel', e => { if (meeting.running) e.preventDefault(); });
$('meetFile') && ($('meetFile').onclick = () => {
  const transcript = String($('meetOut')?.innerText || $('meetOut')?.textContent || '').trim();
  if (!transcript) { toast('No meeting transcript to file yet.'); return; }
  const note = prompt('Optional note for Clio (meeting context):', '') || '';
  const chair = meeting.last?.chair || 'chair';
  const q = meeting.last?.question || $('meetText')?.value?.trim() || 'meeting';
  const res = fileToClio({ author: 'Visitor', text: `Meeting: ${q}\nChair: ${chair}\n\n${transcript}`, reason: 'visitor file from meeting', source: 'meeting', sourceId: q.slice(0,80), route: `meeting:chair=${chair}`, visitorNote: note });
  if (res.ok) toast('Meeting filed to Clio inbox (pending review).');
  else if (res.error === 'cap') toast(`Filing cap reached for Visitor today (${FILE_CAP_PER_DAY}/house day).`);
  else if (res.error === 'duplicate') toast('Already filed to Clio.');
  else toast('Could not file this meeting.');
});
$('aboutBtn').onclick = () => $('about').showModal(); $('aboutClose').onclick = () => $('about').close();
let toastT; function toast(t) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => $('toast').hidden = true, 3500 + t.length * 45); }
function routeLabel(data) {
  const r = route(data || {});
  if (!r.ok) return 'no line';
  if (r.via === 'relay') return `relay:${data?.provider || 'provider'}/${data?.model || ''}${lines.basicRun ? ' (basic-run forced)' : ''}`;
  if (r.via === 'account') {
    const prov = r.account || data?.provider || 'account';
    const base = (lines.basicRun && prov === 'openrouter') ? (lines.basicRunModel ? `basic-run:${lines.basicRunModel}` : 'basic-run') : (data?.model || '');
    return `${prov}:${base}${lines.basicRun ? ' (basic-run)' : ''}`;
  }
  return `${r.via || 'route'}:${data?.model || ''}`;
}

function conversationTranscript(agent) {
  const msgs = (agent?.messages || []).filter(m => m && (m.role === 'user' || m.role === 'assistant') && !m.private);
  return msgs.map(m => `${m.role === 'user' ? 'Visitor' : (agent?.data?.name || 'Resident')}: ${String(m.content || '').trim()}`).join('\n\n').trim();
}

function selectedTranscript(agent) {
  // Phase 1: no turn-selection UI; default to full non-whisper transcript.
  return conversationTranscript(agent);
}

function fileToClio({ author, text, reason = '', source = 'chat', sourceId = '', route: routeStr = '', visitorNote = '' }) {
  if (!text || !String(text).trim()) return { ok: false, error: 'empty' };
  if (isWhisperContext(source, text)) return { ok: false, error: 'whisper' };
  const res = addInboxEntry(cfg?.seed || 'house', { author, text, reason, source, sourceId, route: routeStr, visitorNote });
  if (res.ok) { houseInbox = res.entries; paintMemory(); }
  return res;
}

function handleResidentFileMarker(agent, answer, marker, { source = 'chat' } = {}) {
  // Resident may file only their own words. Marker is attached to own message only.
  const own = String(answer || '').trim();
  if (!own) return { ok: false, error: 'empty' };
  if (isWhisperContext(source, own)) { toast('Whispers cannot be filed to Clio.'); return { ok: false, error: 'whisper' }; }
  const routeStr = routeLabel(agent?.data || {});
  const res = fileToClio({
    author: agent?.data?.name || 'resident',
    text: own,
    reason: marker.reason || 'resident marker',
    source,
    sourceId: agent?.data?.id || '',
    route: routeStr,
  });
  if (res.ok) toast(`Filed to Clio inbox (${FILE_CAP_PER_DAY}/day cap).`);
  else if (res.error === 'cap') toast(`Filing cap reached for ${agent?.data?.name || 'resident'} today (${FILE_CAP_PER_DAY}/house day).`);
  else if (res.error === 'whisper') toast('Whispers cannot be filed to Clio.');
  else if (res.error === 'duplicate') toast('Already filed to Clio.');
  return res;
}

function acceptFiledItem(id) {
  const item = (houseInbox || []).find(e => e && e.id === id);
  if (!item) return;
  const provenance = `Filed by ${item.author} (${item.source}${item.route ? `, ${item.route}` : ''})`;
  addToBoard('Clio inbox', `${provenance}: ${item.text}`, item.source === 'meeting' ? 'meeting' : 'note');
  houseInbox = updateInboxEntry(cfg?.seed || 'house', id, { status: 'accepted', resolvedAt: Date.now(), decision: 'accepted/promoted to board' });
  paintMemory();
  toast('Filed item accepted and promoted to the board.');
}

function dismissFiledItem(id) {
  // Spec: dismiss removes; original conversation is never altered.
  houseInbox = removeInboxEntry(cfg?.seed || 'house', id);
  paintMemory();
  toast('Filed item dismissed (removed from inbox).');
}

function paintMemory() {
  const box = $('memoryList'); if (!box) return;
  const list = houseMemory.slice(-30).reverse();
  box.innerHTML = list.length ? list.map(e => {
    const d = new Date(e.at).toLocaleString([], { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' });
    const kind = e.type === 'decision' ? '📌 decision' : e.type === 'meeting' ? '🤝 meeting' : '📝 note';
    return `<div class="maprow"><b>${esc(kind)} · ${esc(e.author)} <small>${esc(d)}</small></b><p>${esc(e.text)}</p></div>`;
  }).join('') : '<p class="sub">Empty board. Add a decision like “We agreed to keep library open until 22:00”.</p>';
  const docEl = $('sharedDoc'); if (docEl && docEl.value !== sharedDoc && document.activeElement !== docEl) docEl.value = sharedDoc;
  const qEl = $('speakQueue');
  if (qEl) {
    const cur = currentSpeaker ? `${currentSpeaker.name} has the floor` : 'No one has the floor';
    const q = speakQueue.length ? `Queue: ${speakQueue.map(s=>esc(s.name)).join(' → ')}` : 'Queue empty';
    qEl.innerHTML = `<p class="sub">${esc(cur)}. ${esc(q)}</p><p class="sub">Tip: whisper (side channel) sends only to one resident; meeting decisions auto-save to board. Whispers cannot be filed to Clio.</p>`;
  }
  const inboxEl = $('fileInbox');
  if (inboxEl) {
    const pending = (houseInbox || []).filter(e => e && e.status === 'pending').slice().reverse();
    const recent = (houseInbox || []).filter(e => e && e.status !== 'pending').slice(-10).reverse();
    const render = (e) => {
      const d = new Date(e.at || Date.now()).toLocaleString([], { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' });
      const routeStr = e.route ? ` · route: ${esc(e.route)}` : '';
      const reason = e.reason ? ` · reason: ${esc(e.reason)}` : '';
      const note = e.visitorNote ? `<p class="sub">Visitor note: ${esc(e.visitorNote)}</p>` : '';
      const actions = e.status === 'pending'
        ? `<div class="row2"><button type="button" class="main" data-inbox-accept="${esc(e.id)}">Accept → board</button><button type="button" class="plain" data-inbox-dismiss="${esc(e.id)}">Dismiss</button></div>`
        : `<p class="sub">Status: ${esc(e.status)}${e.decision ? ` · ${esc(e.decision)}` : ''}</p>`;
      return `<div class="maprow" data-inbox-id="${esc(e.id)}"><b>🗂️ filed · ${esc(e.author)} <small>${esc(d)}</small></b><p class="sub">source: ${esc(e.source || 'chat')}${routeStr}${reason}</p><p>${esc(e.text)}</p>${note}${actions}</div>`;
    };
    inboxEl.innerHTML = `
      <p class="sub">Filed inbox (${pending.length} pending). Filing is a request to archive; Clio/visitor edits. Nothing auto-promotes. Pending items expire after ${FILE_INBOX_EXPIRE_DAYS} house days.</p>
      ${pending.length ? pending.map(render).join('') : '<p class="sub">No pending filed items.</p>'}
      ${recent.length ? `<details><summary class="sub">Recent reviewed (${recent.length})</summary>${recent.map(render).join('')}</details>` : ''}
    `;
    inboxEl.querySelectorAll('[data-inbox-accept]').forEach(btn => btn.onclick = () => acceptFiledItem(btn.getAttribute('data-inbox-accept')));
    inboxEl.querySelectorAll('[data-inbox-dismiss]').forEach(btn => btn.onclick = () => dismissFiledItem(btn.getAttribute('data-inbox-dismiss')));
  }
}

function addToBoard(author, text, type='note') {
  if (!text.trim()) return;
  houseMemory = addMemory(cfg?.seed || 'house', { author, text: text.trim(), type });
  paintMemory();
}

function requestSpeak(agent) {
  if (currentSpeaker && currentSpeaker.id === agent.data.id) return true;
  if (currentSpeaker) {
    if (!speakQueue.some(s=>s.id===agent.data.id)) speakQueue.push({ id: agent.data.id, name: agent.data.name, at: Date.now() });
    paintMemory();
    return false;
  }
  currentSpeaker = { id: agent.data.id, name: agent.data.name, at: Date.now() };
  agent.tag?.classList.add('speaking');
  paintMemory();
  return true;
}

function releaseSpeak(agent) {
  agent.tag?.classList.remove('speaking');
  if (currentSpeaker && currentSpeaker.id === agent.data.id) {
    const next = speakQueue.shift() || null;
    currentSpeaker = next;
    if (next) {
      const nxtAgent = house.agents.find(a=>a.data.id===next.id);
      nxtAgent?.tag?.classList.add('speaking');
      toast(`${next.name} now has the floor.`);
    }
  } else {
    speakQueue = speakQueue.filter(s=>s.id !== agent.data.id);
  }
  paintMemory();
}

function paintStats() { const P = house.plan; const phase = routine ? phaseForHour(hour).name : null; const auto = routine?.cfg?.enabled ? ` · routine ${phase || 'on'}` : ' · routine off'; $('stats').textContent = `${P.agents.length} resident${P.agents.length === 1 ? '' : 's'} in ${P.slots.length} rooms${auto}`; }

function routineConnected() {
  return !!(lines.relay || Object.values(lines.accounts || {}).some(a => a?.connected));
}
function syncRoutine() {
  if (!routine) {
    routine = new Routine({
      getHouse: () => house,
      getHour: () => hour,
      setHour: h => { /* do not fight manual slider; only advance when autonomy is on */ if (routine?.cfg?.enabled) setHour(h); },
      getConnected: routineConnected,
      getBudgetMicros: () => lines.spendMicros || 0,
      onBubble: (agent, text) => { agent.routineBubble = text; if (sel?.agent === agent) paintCard(); },
      onJournal: () => { /* persisted in routine.js */ },
      onNotice: n => { if (n?.text) toast(n.text); },
      onTick: () => checkResidentAgency(),
      onMeetingSlot: () => { checkResidentAgency({ reason: 'meeting hour has started — heading to the meeting room' }); if (!$('meeting').open) openMeeting(); toast('Meeting hour has started. The cost estimate is shown before you start.'); },
    });
  }
  const rcfg = normalizeRoutine(cfg?.routine || {});
  // Default autonomy ON only when a line/account is connected; otherwise pure simulation allowed but LLM events disabled by connect check.
  const saved = safeStore.get('phalanstere.autonomy');
  if (saved === '0') rcfg.enabled = false;
  if (saved === '1') rcfg.enabled = true;
  const muted = safeStore.get('phalanstere.muteInitiated');
  if (muted !== null) rcfg.muteInitiated = muted === '1';
  // if no connection, keep simulation on but LLM events will never fire (connected check). Respect explicit enabled flag.
  // Zordon reflection #1 & #4: load shared memory and doc that persist across reloads
  houseMemory = loadMemory(cfg.seed || 'house');
  sharedDoc = loadDoc(cfg.seed || 'house');
  houseInbox = expireInboxEntries(cfg.seed || 'house');
  // Seed blackboard with decision 001 if empty (governance: decision before resident)
  if (!houseMemory.length) {
    fetch('./seed-memory.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(seed => {
      if (Array.isArray(seed) && seed.length && !loadMemory(cfg.seed || 'house').length) {
        for (const e of seed) addMemory(cfg.seed || 'house', e);
        houseMemory = loadMemory(cfg.seed || 'house');
        paintMemory();
      }
    }).catch(()=>{});
    fetch('./seed-doc.txt', { cache: 'no-store' }).then(r => r.ok ? r.text() : null).then(txt => {
      if (txt && !loadDoc(cfg.seed || 'house')) {
        sharedDoc = saveDoc(cfg.seed || 'house', txt);
        paintMemory();
      }
    }).catch(()=>{});
  }
  paintMemory();
  routine.configure(rcfg);
  routine.reset(house);
  if (routine.cfg.enabled) routine.start(); else routine.stop();
  paintAutonomy();
  paintStats();
}
function toggleMuteInitiated() {
  if (!routine) return;
  const muted = !routine.cfg.muteInitiated;
  routine.configure({ muteInitiated: muted });
  safeStore.set('phalanstere.muteInitiated', muted ? '1' : '0');
  paintAutonomy();
  toast(muted ? 'Resident-initiated messages muted.' : 'Resident-initiated messages unmuted (within budget and quiet hours).');
}
function paintAutonomy() {
  const b = $('autonomy');
  if (!b) return;
  const on = !!routine?.cfg?.enabled;
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
  b.textContent = on ? 'Autonomy: on' : 'Autonomy: off';
  b.title = on ? 'Residents follow a daily routine (simulation). LLM events only when connected and within budget.' : 'Routine paused; residents idle unless you chat.';
  const m = $('muteInitiated');
  if (m) { m.setAttribute('aria-pressed', routine?.cfg?.muteInitiated ? 'true' : 'false'); m.textContent = routine?.cfg?.muteInitiated ? 'Pings: muted' : 'Mute pings'; }
}
function toggleAutonomy() {
  if (!routine) return;
  const on = !routine.cfg.enabled;
  routine.configure({ enabled: on });
  safeStore.set('phalanstere.autonomy', on ? '1' : '0');
  if (on) routine.start(); else routine.stop();
  paintAutonomy(); paintStats();
  toast(on ? 'Autonomy on: residents follow a daily rhythm.' : 'Autonomy off: routine paused.');
}

addEventListener('keydown', e => { if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || document.querySelector('dialog[open]')) return; if (e.key === 'Escape') { cancelTour(); const hadFramed = !!(attention.active?.mode === 'frame' && attention.active?.priorView); select(null); if (!hadFramed && attention.getMode() !== 'off') overview(); } else if (touring) return; else if (sel && e.key === 'ArrowRight') step(1); else if (sel && e.key === 'ArrowLeft') step(-1); });

/* ---------- frame ---------- */
const clk = new THREE.Clock(); let time = 0, slow = 0, frames = 0, last = 0;
function frame(dt) {
  time += dt; clockU.uT.value = calm ? 0 : time;
  if (house.drops.length) { for (const q of house.drops) { q.t += dt; if (q.t < 0) continue; q.obj.visible = true; const k = Math.min(1, q.t / .55), e = 1 - Math.pow(1 - k, 3); q.obj.position.y = q.y + 7 * (1 - e); q.done = k >= 1; } house.drops = house.drops.filter(q => !q.done); renderer.shadowMap.needsUpdate = true; }
  if (fly) { fly.k = Math.min(1, fly.k + dt / (fly.dur || 1.15)); const k = fly.k, e = k * k * k * (k * (6 * k - 15) + 10); camera.position.lerpVectors(fly.p0, fly.p1, e); controls.target.lerpVectors(fly.t0, fly.t1, e); if (k >= 1) fly = null; }
  controls.update(); if (camera.position.y < .5) camera.position.y = .5; const want = insets().shift; const wantY = innerWidth <= 900 && !$('card').hidden ? innerHeight * .25 : 0, ek = calm ? 1 : Math.min(1, dt * 6); offX += (want - offX) * ek; offY += (wantY - offY) * ek; Math.abs(offX) + offY > .5 ? camera.setViewOffset(innerWidth, innerHeight, offX, offY, innerWidth, innerHeight) : camera.view && camera.clearViewOffset();
  for (const r of house.rooms.values()) r.count = 0; for (const a of house.agents) { a.update(calm && !a.busy ? 0 : dt, time); if (a.state !== 'walk' || a.path.length < 4) a.room.count++; }
  for (const r of house.rooms.values()) { const on = r.count ? 1 : 0, goal = .42 + sky.night * (on || r.slot.type === 'stairs' ? 1.15 : .02); r.lit += (goal - r.lit) * Math.min(1, dt * 3); r.lampU.uLampI.value = r.lit * 2.1; const busy = r.slot.agents.length && house.agents.some(a => a.room === r && a.home === r && a.spot?.kind === 'desk' && a.state !== 'walk'), g = busy || (r.slot.type !== 'studio' && on) ? 1 : .22; r.screenOn.value += (g - r.screenOn.value) * Math.min(1, dt * 4); }
  for (const a of house.agents) a.u.uLampI.value = .55 + sky.night * .5;
  const o = hover?.room || (sel?.room && camera.position.distanceTo(controls.target) > 14 ? sel.room : null); outline.visible = !!o; if (o) { outline.matrixAutoUpdate = false; outline.matrix.copy(o.matrix).multiply(new THREE.Matrix4().makeTranslation(0, H / 2 - .1, -D / 2)); }
  if (house.hands) { const n = new Date(); house.hands[0].rotation.z = -((n.getHours() % 12) + n.getMinutes() / 60) * Math.PI / 6; house.hands[1].rotation.z = -(n.getMinutes() + n.getSeconds() / 60) * Math.PI / 30; }
  const J = jets.userData.at; if (J) { const p = jets.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const u = (time * .7 + i * .618) % 1, a = i * 2.4, v = .55 + (i % 5) * .13; p.setXYZ(i, J.x + Math.cos(a) * v * u * 1.7, J.y + u * 3.1 - u * u * 5.1, J.z + Math.sin(a) * v * u * 1.7); } p.needsUpdate = true; }
  placeTags(); renderer.render(scene, camera);
  const pipEl = $('pipInset');
  if (pipGoal && pipEl && !pipEl.hidden && attention.active?.mode === 'inset') {
    const r = pipEl.getBoundingClientRect();
    if (r.width > 10 && r.height > 10) {
      pipCamera.aspect = r.width / r.height;
      pipCamera.position.set(pipGoal.pos.x, pipGoal.pos.y, pipGoal.pos.z);
      pipCamera.lookAt(pipGoal.target.x, pipGoal.target.y, pipGoal.target.z);
      pipCamera.updateProjectionMatrix();
      const x = Math.round(r.left), y = Math.round(innerHeight - r.bottom), w = Math.round(r.width), h = Math.round(r.height);
      renderer.setScissorTest(true);
      renderer.setScissor(x, y, w, h);
      renderer.setViewport(x, y, w, h);
      renderer.clearDepth();
      renderer.render(scene, pipCamera);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, innerWidth, innerHeight);
    }
  }
}
function loop() { requestAnimationFrame(loop); const dt = Math.min(.1, clk.getDelta()); if (self.__still) return; frame(dt); if (++frames > 40 && !house.drops.length) { slow = slow * .95 + dt * .05; if (slow > .036 && ratio > .7 && time - last > 4) { ratio = Math.max(.7, ratio * .8); renderer.setPixelRatio(ratio); resize(); last = time; } } if (sel?.agent && $('doing') && frames % 20 === 0) { $('doing').textContent = sel.agent.doing(); const rb=$('routine'); if (rb) { const st=routine?.stateFor?.(sel.agent); rb.textContent = sel.agent.routineBubble || st?.bubble || ''; } } if (sel?.room && $('here') && frames % 60 === 0) { const L = house.agents.filter(a => a.room === sel.room && a.state !== 'walk'), k = L.map(a => a.data.id).join(); if ($('here').dataset.k !== k) { $('here').dataset.k = k; $('here').innerHTML = L.map(agentRow).join('') || '<p class="sub">Nobody at the moment.</p>'; $('here').querySelectorAll('[data-agent]').forEach(b => b.onclick = () => select({ agent: house.agents.find(g => g.data.id === b.dataset.agent) })); } } }

function onAccountChange() {
  paintSpend(); paintAccounts();
  if (sel?.agent) { const a = sel.agent; if (!a.busy && !$('say')?.value) paintCard(); else updateTalk(a); }
  if ($('assembly').open) paintAsk();
  if ($('meeting').open) paintMeet();
  if ($('celebration').open) paintCelebration();
  if (!$('p-file').hidden) paintPresets();
  if (!$('p-residents').hidden && !$('resFields')?.contains(document.activeElement)) paintResFields();
}
async function openSharedHouse(hash) {
  let raw; try { raw = await readShareHash(hash); } catch (e) { toast(e.message || 'That share link could not be opened.'); return; }
  let n; try { n = normalize(raw); } catch (e) { toast('That share link does not hold a valid house.'); return; }
  cancelTour(); await commit(n.config, { imported: true, notes: ['Opened from a shared link.'] });
}
addEventListener('hashchange', () => { if (location.hash.startsWith('#h=')) openSharedHouse(location.hash); });

async function start(saved) {
  resize(); const dark = document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme:dark)').matches); setHour(dark ? 21 : 10);
  let raw = null, wasImported = false, fromShare = false;
  if (location.hash.startsWith('#h=')) {
    try { raw = await readShareHash(location.hash); wasImported = true; fromShare = true; }
    catch (e) { toast(e.message || 'That share link could not be opened.'); }
  }
  if (!raw) fromShare = false;
  if (!raw && saved?.cfg) { raw = saved.cfg; wasImported = !!saved.imported; }
  if (!raw) try { raw = JSON.parse(localStorage.getItem('phalanstere.last')); wasImported = localStorage.getItem('phalanstere.last.imported') === '1'; } catch { /* */ }
  // Normalize founder counts for non-shared configs (e.g., localStorage saves)
  if (!fromShare && raw && raw.agents) {
    const founders = new Set(['Claude', 'Dot', 'Grok', 'Gemini', 'Woolly']);
    for (const agent of raw.agents) {
      if (founders.has(agent.name) && agent.count > 1) {
        agent.count = 1;
      }
    }
  }
  openPanel(innerWidth > 1100); tab('building');
  let n; try { n = normalize(raw || PRESETS[0].config); } catch { n = normalize(PRESETS[0].config); wasImported = false; fromShare = false; }
  await build(n.config, { imported: wasImported, notes: fromShare ? ['Opened from a shared link.'] : [] });
  syncRoutine();
  if (saved?.draft) { draft = normalize(saved.draft).config; paintPanel(); }
  self.claude?.hot?.snapshot?.(() => ({ cfg, draft }));
  connect(onAccountChange, paintSpend).then(() => {
    // Once relay handshake completes, ingest recent OpenCode sessions & 7-day per-model drill-down.
    if (lines.relay) {
      syncBuilderUsageFromRelay(60).then(r => { if (r.added) { paintSpend(); paintCostBoard(); } }).catch(() => {});
      syncBuilderDetailFromRelay(detailDaysForWindow(ledgerWindow), 10).then(r => { if (r.available) paintCostBoard(); }).catch(() => {});
    }
  });
  if (!fromShare) maybeTour();
  loop();
}
self.__ph = { house, frame, select, setHour, overview, renderer, camera, controls, focusRoom, commit, lines, startTour, exportPicture, openMeeting, startMeeting, openCelebration, startCelebration, paintAsk, attention, setFramingMode, drainEnergy, triggerPriorityEvent: reason => checkResidentAgency({ reason }), get cfg() { return cfg; }, get touring() { return touring; }, get imported() { return imported; } };
self.claude?.hot?.ready ? self.claude.hot.ready(start) : start(self.claude?.hot?.data ?? {});
