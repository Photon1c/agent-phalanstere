import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import './helpers.js';
import { memoryStorage } from './helpers.js';

// Minimal canvas stub for building.js's module-level texture (no DOM in Node).
globalThis.document = {
  createElement() {
    return {
      width: 0, height: 0,
      getContext: () => ({
        createRadialGradient: () => ({ addColorStop() {} }),
        fillRect() {}, set fillStyle(_) {},
      }),
    };
  },
};

const THREE = await import('three');
const { Agent } = await import('../public/js/agents.js');
const { Routine, DEFAULT_ROUTINE } = await import('../public/js/routine.js');
const { AttentionController, ENERGY_LEAVE_THRESHOLD, CAMERA_EASE_DUR, isPrivateStudio } = await import('../public/js/attention.js');

function makeAgent(name = 'Clio', roomType = 'library', opts = {}) {
  const studioSpot = { x: 0, y: 0, z: -1, face: 0, kind: 'desk', sit: 0, busy: null };
  const commonSpot = { x: 1, y: 0, z: -1, face: Math.PI, kind: 'read', sit: 0, busy: null };
  const home = { label: `${name}'s studio`, spots: [studioSpot], ry: 0, matrix: new THREE.Matrix4(), slot: { id: 'C2-0', type: 'studio', floor: 2, block: 'C', bay: 0 }, social: 0 };
  const common = { label: 'Library', spots: [commonSpot], ry: 0, matrix: new THREE.Matrix4().makeTranslation(4, 0, 0), slot: { id: 'C1-1', type: roomType, floor: 1, block: 'C', bay: 1 }, social: 1 };
  const world = { seed: '1808', social: [common], dims: { centralBays: 5 } };
  const agent = new Agent({ id: `${name.toLowerCase()}.0`, name, provider: 'deepseek', model: 'deepseek-flash', role: opts.role || 'Scribe.' }, 0x1a5fb4, home, world);
  if (roomType !== 'studio') {
    agent.room = common;
    agent.take(commonSpot);
    agent.snap();
  }
  return { agent, home, common };
}

test('open chat with moving resident stops movement, orients toward camera, frames within ~1s, and releases cleanly on close', () => {
  const { agent, common } = makeAgent('Clio', 'library');
  // Simulate resident walking mid-room
  agent.state = 'walk';
  agent.path = [new THREE.Vector3(6, 0, -1), new THREE.Vector3(8, 0, -1)];
  const posBefore = agent.root.position.clone();
  const priorView = { pos: { x: 0, y: 12, z: 26 }, target: { x: 0, y: 5, z: 0 } };

  const ctrl = new AttentionController({ mode: 'frame' });
  const opened = ctrl.openChat(agent, { hour: 14, routineCfg: DEFAULT_ROUTINE, state: { energy: 0.8, sociability: 0.6 }, priorView });

  assert.equal(opened.action, 'frame');
  assert.equal(opened.framed, true);
  assert.equal(opened.inset, false);
  assert.equal(opened.attending, true);
  assert.equal(opened.dur, CAMERA_EASE_DUR);
  assert.ok(opened.dur <= 1.1, 'camera eases within ~1s');

  // Resident paused in place (no snap, no teleport) and listening
  assert.equal(agent.attending, true);
  assert.equal(agent.state, 'idle');
  assert.equal(agent.path.length, 0);
  assert.equal(agent.root.position.distanceTo(posBefore), 0, 'no teleport when pausing');
  assert.equal(agent.attentionBubble, '— listening');
  assert.equal(agent.doing(), 'Listening to you');

  // Update rotates agent smoothly toward camera without walking away
  const yawBefore = agent.root.rotation.y;
  for (let i = 0; i < 30; i++) agent.update(0.05, i * 0.05);
  assert.notEqual(agent.root.rotation.y, yawBefore, 'resident turned toward visitor/camera');
  assert.equal(agent.root.position.distanceTo(posBefore), 0, 'resident stayed in place during chat');

  // Close chat releases resident and restores prior visitor camera view
  const closed = ctrl.closeChat();
  assert.equal(closed.released, true);
  assert.deepEqual(closed.restoreView, priorView);
  assert.equal(agent.attending, false);
  assert.equal(agent.root.position.distanceTo(posBefore), 0, 'no teleport on release');
  assert.equal(ctrl.active, null);
});

test('inset mode frames partner in PiP without moving main camera and closes cleanly', () => {
  const { agent } = makeAgent('Zordon', 'library', { role: 'Floating head in an energy tube.' });
  const ctrl = new AttentionController({ mode: 'inset' });
  const opened = ctrl.openChat(agent, { hour: 11, routineCfg: DEFAULT_ROUTINE, state: { energy: 0.9 } });

  assert.equal(opened.action, 'inset');
  assert.equal(opened.framed, false, 'main camera does not move in inset mode');
  assert.equal(opened.inset, true);
  assert.ok(opened.frameGoal?.pos && opened.frameGoal?.target);
  assert.equal(agent.attending, true);

  const closed = ctrl.closeChat();
  assert.equal(closed.closeInset, true);
  assert.equal(closed.restoreView, null);
  assert.equal(agent.attending, false);
});

test('draining resident energy mid-chat lets resident step away gracefully; visitor cannot pin or re-summon during cooldown', () => {
  const { agent } = makeAgent('Clio', 'library');
  const priorView = { pos: { x: 0, y: 10, z: 24 }, target: { x: 0, y: 4, z: 0 } };
  const state = { energy: 0.7, sociability: 0.6, focus: 0.5 };
  const ctrl = new AttentionController({ mode: 'frame' });
  const t0 = 1_798_850_000_000;

  ctrl.openChat(agent, { hour: 15, routineCfg: DEFAULT_ROUTINE, state, priorView, now: t0 });
  assert.equal(agent.attending, true);

  // Drain energy below leave threshold mid-chat
  state.energy = ENERGY_LEAVE_THRESHOLD - 0.1;
  const ev = ctrl.evaluateAgency({ hour: 15, routineCfg: DEFAULT_ROUTINE, state, now: t0 + 1000 });

  assert.equal(ev.left, true);
  assert.equal(ev.action, 'stepped-away');
  assert.match(ev.reason, /recharge/i);
  assert.equal(agent.attending, false);
  assert.equal(agent.attentionBubble, ev.reason);
  assert.deepEqual(ev.restoreView, priorView, 'camera releases back to prior view');
  assert.equal(ctrl.active, null);

  // Immediate re-chat attempt is refused (no pin, no instant summon-back)
  const retry = ctrl.openChat(agent, { hour: 15, routineCfg: DEFAULT_ROUTINE, state: { energy: 0.9 }, priorView, now: t0 + 3000 });
  assert.equal(retry.action, 'stepped-away');
  assert.equal(retry.framed, false);
  assert.equal(retry.attending, false);
  assert.equal(agent.attending, false);
});

test('quiet hours beginning or priority threshold event mid-chat also allows resident to step away', () => {
  const { agent } = makeAgent('DeepSeek', 'workshop');
  const ctrl = new AttentionController({ mode: 'frame' });
  const state = { energy: 0.8 };
  const t0 = 1_798_860_000_000;

  ctrl.openChat(agent, { hour: 22.5, routineCfg: DEFAULT_ROUTINE, state, now: t0 });
  assert.equal(agent.attending, true);

  const quietExit = ctrl.evaluateAgency({ hour: 23.1, routineCfg: DEFAULT_ROUTINE, state, now: t0 + 5000 });
  assert.equal(quietExit.left, true);
  assert.match(quietExit.reason, /quiet hours/i);
  assert.equal(agent.attending, false);

  // Priority event mid-chat
  const { agent: clio } = makeAgent('Clio', 'library');
  ctrl.openChat(clio, { hour: 16.9, routineCfg: DEFAULT_ROUTINE, state, now: t0 + 6000 });
  const prioExit = ctrl.evaluateAgency({ hour: 17.0, routineCfg: DEFAULT_ROUTINE, state, priorityEvent: { reason: 'meeting hour started' }, now: t0 + 7000 });
  assert.equal(prioExit.left, true);
  assert.equal(prioExit.reason, 'meeting hour started');
  assert.equal(clio.attending, false);
});

test('resident in studio during quiet hours gets no interior framing; threshold text-only path works', () => {
  const { agent } = makeAgent('Clio', 'studio');
  const ctrl = new AttentionController({ mode: 'frame' });

  assert.equal(isPrivateStudio(agent, { hour: 23.5, routineCfg: DEFAULT_ROUTINE }), true);
  const res = ctrl.openChat(agent, { hour: 23.5, routineCfg: DEFAULT_ROUTINE, state: { energy: 0.7, sociability: 0.7 } });

  assert.equal(res.action, 'threshold-text-only');
  assert.equal(res.framed, false, 'no camera move into studio');
  assert.equal(res.inset, false, 'no inset inside studio');
  assert.equal(res.interiorFramed, false);
  assert.equal(res.attending, false);
  assert.match(res.privacyNote, /quiet hours/i);
  assert.match(res.privacyNote, /threshold/i);
});

test('framing toggle off returns legacy behavior with no camera movement or forced pause', () => {
  const { agent } = makeAgent('Grok', 'breakroom');
  agent.state = 'walk';
  agent.path = [new THREE.Vector3(2, 0, -1)];
  const ctrl = new AttentionController({ mode: 'off' });

  const res = ctrl.openChat(agent, { hour: 13, routineCfg: DEFAULT_ROUTINE, state: { energy: 0.8 } });
  assert.equal(res.action, 'off');
  assert.equal(res.framed, false);
  assert.equal(res.inset, false);
  assert.equal(res.attending, false);
  assert.equal(agent.attending, false);
  assert.equal(agent.state, 'walk', 'walking-off behavior preserved when framing is off');
});

test('routine state keeps ticking during conversation while movement stays paused, and zero localStorage framing keys are written', async () => {
  const ls = memoryStorage();
  globalThis.localStorage = ls;
  const { agent, home, common } = makeAgent('Clio', 'library');
  const rooms = new Map([['C2-0', home], ['C1-1', common]]);
  const house = { agents: [agent], rooms };
  let hour = 10;
  let agencyChecked = 0;

  const routine = new Routine({
    getHouse: () => house,
    getHour: () => hour,
    setHour: h => { hour = h; },
    getConnected: () => false,
    onTick: () => { agencyChecked++; },
  });
  routine.running = true;
  const st = routine.stateFor(agent);
  const energyBefore = st.energy;

  const ctrl = new AttentionController({ mode: 'frame' });
  ctrl.openChat(agent, { hour, routineCfg: routine.cfg, state: st });
  assert.equal(agent.attending, true);

  await routine.tick();
  assert.equal(agencyChecked, 1);
  assert.notEqual(st.energy, energyBefore, 'routine state continues to tick during conversation');
  assert.equal(agent.state, 'idle', 'routine does not walk resident away while attending');

  ctrl.closeChat();

  // Hard prohibition: zero localStorage keys storing framing/view history
  const keys = Object.keys(ls);
  const forbidden = keys.filter(k => /fram|view|camera|watch|attention|pip|track/i.test(k));
  assert.deepEqual(forbidden, [], 'no localStorage keys for view/framing history');

  // Verify Clio governance note exists in seed-memory.json
  const seed = JSON.parse(fs.readFileSync(new URL('../public/seed-memory.json', import.meta.url), 'utf8'));
  const gov = seed.find(e => e.id === 'note-conversation-framing-001');
  assert.ok(gov, 'governance note filed in seed-memory.json');
  assert.match(gov.text, /attention is mutual, surveillance is not/i);
});
