// Residents: one original body per provider, plus walking, sitting and working.
import * as THREE from 'three';
import { Kit, makeRng, shade, W, H, G } from './kit.js';
import { roomMaterial, blobMat, bayX } from './building.js';
const PI = Math.PI, DARK = 0x1b2233, WHITE = 0xf8f5ee;

const bodies = {
  anthropic(k, c) { k.soft(0, 0, 0, .56, .64, .42, c).soft(0, .3, .17, .44, .27, .1, 0xfff1dc).box(0, .1, .215, .3, .09, .02, shade(c, -.2)).cyl(0, .62, 0, .05, .09, shade(c, -.25)).cyl(0, .7, 0, .16, .035, shade(c, -.25), { seg: 16 }); k.box(-.3, .05, -.02, .05, .3, .26, 0x7a4a2a).box(-.33, .1, -.02, .01, .18, .2, 0xd6a645); return { eye: .43, ez: .225, gap: .1, ink: DARK, hip: .22 }; },
  openai(k, c) { k.ball(0, .36, 0, .35, WHITE, { seg: 22 }).tor(0, .36, 0, .352, .022, c, { rx: PI / 2, seg: 28 }).ball(0, .41, .08, .29, DARK, { seg: 18, sy: .62 }).ball(0, .75, 0, .05, c, { g: 1 }).cyl(0, .68, 0, .012, .08, c); return { eye: .42, ez: .372, gap: .1, ink: 0x7dffdb, hip: .16 }; },
  xai(k, c) { k.box(0, 0, 0, .42, .9, .34, 0x4a5469).box(0, .02, 0, .46, .1, .38, 0x2a3040).quad([-.21, .9, .17], [.21, .9, .17], [.21, 1.08, -.17], [-.21, 1.08, -.17], 0x66718a).quad([-.21, .9, .17], [-.21, 1.08, -.17], [-.21, .9, -.17], [-.21, .9, -.17], 0x4a5469).quad([.21, .9, .17], [.21, .9, -.17], [.21, 1.08, -.17], [.21, 1.08, -.17], 0x4a5469).quad([.21, .9, -.17], [-.21, .9, -.17], [-.21, 1.08, -.17], [.21, 1.08, -.17], 0x4a5469).box(0, .6, .172, .34, .13, .01, 0x0b0d12).box(0, .3, .172, .2, .015, .01, c, { g: 1 }).box(0, .24, .172, .12, .015, .01, c, { g: 1 }); return { eye: .665, ez: .182, gap: .085, ink: 0xffffff, hip: .16, wide: 1 }; },
  google(k, c) { for (const [s, h, q] of [[-1, .62, c], [1, .5, 0x9a7bff]]) { k.cyl(s * .16, .1, 0, .155, h - .18, q, { seg: 18 }).ball(s * .16, h - .08, 0, .155, shade(q, .12), { seg: 18 }).ball(s * .16, .1, 0, .155, q, { seg: 18 }); k.ball(s * .16, h - .1, .06, .115, WHITE, { seg: 14 }); } k.box(0, .3, 0, .12, .07, .1, shade(c, .3)); return { eyes: [[-.16, .53], [.16, .41]], ez: .175, ink: DARK, hip: .16, twin: 1 }; },
  nvidia(k, c) { k.box(0, .02, 0, .5, .5, .4, 0x2c3330).box(0, .02, .19, .44, .44, .04, c); for (let i = 0; i < 7; i++) k.box(-.21 + i * .07, .52, 0, .03, .2, .38, 0xc9ced4); k.cyl(0, .27, -.215, .18, .03, 0x11141b, { c: 1, rx: PI / 2, seg: 20 }); for (let i = 0; i < 5; i++) k.box(Math.sin(i * 1.257) * .08, .27 + Math.cos(i * 1.257) * .08, -.235, .05, .15, .01, 0x8d959e, { c: 1, rz: -i * 1.257 }); k.soft(0, .17, .2, .36, .24, .06, 0x15191a); return { eye: .29, ez: .24, gap: .09, ink: 0xc8ff6a, hip: .18 }; },
  ollama(k, c) { const r = makeRng('wool'); k.ball(0, .36, 0, .27, c, { seg: 14 }); for (let i = 0; i < 46; i++) { const y = 1 - (i + .5) / 23, R = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.4; const X = Math.cos(a) * R, Z = Math.sin(a) * R; if (Z > .72 && y > -.3 && y < .55) continue; k.ball(X * .27, .36 + y * .29, Z * .25, r.range(.075, .1), shade(c, r.range(-.08, .22)), { seg: 7 }); } k.ball(0, .4, .15, .18, 0x6b4a35, { seg: 16, sy: .85 }).tor(0, .13, 0, .24, .04, 0xc8452f, { rx: PI / 2, seg: 20 }).box(.1, .02, .22, .08, .16, .03, 0xc8452f); return { eye: .43, ez: .325, gap: .075, ink: WHITE, hip: .13 }; },
  custom(k, c) { k.cyl(0, 0, 0, .28, .58, c, { top: .6, seg: 8 }).cyl(0, .58, 0, .2, .05, 0xd6a645, { seg: 8 }).cyl(0, .63, 0, .1, .12, 0xd6a645, { top: .3, seg: 8 }).tor(0, .8, 0, .06, .015, 0xd6a645).cyl(0, .22, .02, .235, .22, 0xffe2a0, { g: 1, top: .86, seg: 8 }); return { eye: .33, ez: .25, gap: .08, ink: DARK, hip: .13 }; },
};
const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, side: THREE.DoubleSide });
const protos = {};
function proto(provider, color) {
  if (protos[provider]) return protos[provider];
  const mk = fn => { const k = new Kit(makeRng(provider)); const m = fn(k); return { s: k.solid.build(), g: k.glow.empty ? null : k.glow.build(), m }; };
  // Account providers (OpenRouter, OpenCode) borrow the generic lantern body.
  const body = mk(k => (bodies[provider] || bodies.custom)(k, color)), limb = xai => mk(k => { k.cyl(0, -.2, 0, .035, .2, DARK, { seg: 8 }).soft(0, -.24, .03, .13, .08, .2, shade(color, -.35)); }), arm = mk(k => { k.cyl(0, -.2, 0, .03, .2, DARK, { seg: 8 }).ball(0, -.23, 0, .055, shade(color, .15), { seg: 10 }); });
  const m = body.m, eyes = mk(k => { const E = m.eyes || [[-m.gap, m.eye], [m.gap, m.eye]]; if (m.twin) for (const [x, y] of E) for (const s of [-1, 1]) k.ball(x + s * .042, 0 + y - E[1][1], 0, .024, m.ink, { g: 1, seg: 8, sy: 1.35 }); else for (const [x] of E) m.wide ? k.box(x, -.022, 0, .12, .045, .01, m.ink, { g: 1 }) : k.ball(x, 0, 0, .036, m.ink, { g: 1, seg: 10, sy: 1.35 }); });
  return protos[provider] = { body, leg: limb(), arm, eyes, m };
}

export class Agent {
  constructor(data, color, home, world) {
    this.data = data; this.color = color; this.home = home; this.world = world; this.rng = makeRng(world.seed + data.id); this.root = new THREE.Group(); this.root.userData.agent = this;
    this.variant = ((data.name || '').toLowerCase() === 'zordon' || /floating head|energy tube/i.test(data.role || '')) ? 'zordon' : 'default';
    const P = proto(data.provider, color), u = this.u = { uLamp: { value: new THREE.Vector3(0, 2.4, 1.4) }, uLampC: { value: new THREE.Color(0xffe2b8) }, uLampI: { value: .5 } }, mat = roomMaterial(u, false);
    const M = (g, m) => { const q = new THREE.Mesh(g, m); q.castShadow = m !== glowMat; return q; };
    this.body = new THREE.Group(); this.body.position.y = .24; const b = M(P.body.s, mat); b.receiveShadow = true; this.body.add(b); if (P.body.g) this.body.add(M(P.body.g, glowMat));
    this.eyes = M(P.eyes.g, glowMat); this.eyes.position.set(0, P.m.eyes ? P.m.eyes[1][1] : P.m.eye, P.m.ez); this.body.add(this.eyes);
    this.legs = [-1, 1].map(s => { const g = new THREE.Group(); g.position.set(s * .11, .26, 0); g.add(M(P.leg.s, mat)); this.root.add(g); return g; });
    this.arms = [-1, 1].map(s => { const g = new THREE.Group(); g.position.set(s * (P.m.hip + .13), .34, .02); g.rotation.z = s * .22; g.add(M(P.arm.s, mat)); this.body.add(g); return g; });
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(.8, .8).rotateX(-PI / 2), blobMat); sh.position.y = .02; sh.renderOrder = 2; this.root.add(sh); this.shadow = sh; this.root.add(this.body); this.root.scale.setScalar(1.12);
    if (this.variant === 'zordon') this.addZordonTube();
    this.path = []; this.room = home; this.state = 'idle'; this.dwell = this.rng.range(1, 14); this.phase = this.rng.range(0, 9); this.lane = this.rng.range(-.28, .28); this.speed = this.rng.range(1.25, 1.75); this.messages = []; this.busy = 0;
    this.attending = false; this.attendYaw = null; this.attentionBubble = '';
    this.spot = null; const d = home.spots.find(s => s.kind === 'desk' && !s.busy) || home.spots.find(s => !s.busy); this.take(d); this.snap();
  }
  take(s) { if (this.spot) this.spot.busy = null; this.spot = s; if (s) s.busy = this; }
  snap() { const s = this.spot, p = this.local(this.room, s.x, s.y, s.z); this.root.position.copy(p); this.root.rotation.y = s.face + this.room.ry; this.state = 'idle'; this.path = []; }
  local(room, x, y, z) { return new THREE.Vector3(x, y, z).applyMatrix4(room.matrix); }
  leave(room, s) { // waypoints from a spot out to the gallery, keeping to the side aisles
    const ax = (s.x < 0 ? -1 : 1) * 2.2, out = []; if (s.z < -1.3) out.push([ax, s.z], [ax, -.5]); out.push([0, -.4], [0, .95 + this.lane]); return out.map(([x, z]) => this.local(room, x, 0, z));
  }
  goto(room, spot) {
    const p = []; const from = this.room, d = this.world.dims, X = d.centralBays * W / 2 - .95, z0 = .95 + this.lane;
    if (this.state === 'walk') { this.finish = { room, spot }; return; }
    if (from === room) { const a = this.spot || spot, s1 = a.x < 0 ? -2.2 : 2.2, s2 = spot.x < 0 ? -2.2 : 2.2; p.push([s1, a.z]); if (s1 !== s2) p.push([s1, -.5], [s2, -.5]); p.push([s2, spot.z]); p.splice(0, p.length, ...p.map(([x, z]) => this.local(room, x, 0, z))); }
    else {
      p.push(...this.leave(from, this.spot || { x: 0, z: 0 })); let side = from.slot.block, y = from.slot.floor * H; const F2 = room.slot.floor;
      const toCentre = b => { if (b !== 'C') p.push(new THREE.Vector3((b === 'L' ? -1 : 1) * X, y, z0)); };
      if (from.slot.floor !== F2) { toCentre(side); side = 'C'; let f = from.slot.floor; const up = F2 > f; while (f !== F2) { const b = (up ? f : f - 1) * H, S = [[-1.75, 0, z0], [-1.75, 0, -.9], [-1.75, H / 2, -4.4], [-1.75, H / 2, -5.1], [1.75, H / 2, -5.1], [1.75, H / 2, -4.4], [1.75, H, -.9], [1.75, H, z0]]; (up ? S : S.reverse()).forEach(q => p.push(new THREE.Vector3(q[0], q[1] + b, q[2]))); f += up ? 1 : -1; } y = F2 * H; }
      const b2 = room.slot.block; if (side !== b2) { toCentre(side); if (b2 !== 'C') p.push(new THREE.Vector3((b2 === 'L' ? -1 : 1) * X, y, z0)); }
      p.push(...this.leave(room, spot).reverse());
    }
    p.push(this.local(room, spot.x, spot.y, spot.z)); this.take(spot); this.room = room; this.path = p; this.state = 'walk';
  }
  toDesk() { const s = this.home.spots.find(s => s.kind === 'desk' && (!s.busy || s.busy === this)); if (!s) return; if (this.state === 'walk') { if (this.room === this.home && this.spot === s) return; this.finish = { room: this.home, spot: s }; } else if (this.spot !== s) this.goto(this.home, s); }
  addZordonTube() {
    // Fallback-safe visual: deep-blue glowing tube/column + hover accent (no scene-graph fork).
    const g = new THREE.Group();
    const tubeMat = new THREE.MeshPhysicalMaterial({ color: 0x7fd7ff, transparent: true, opacity: 0.18, roughness: 0.1, metalness: 0.0, transmission: 0.0 });
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(.34, .38, 1.55, 20, 1, true), tubeMat);
    tube.position.y = 0.92; g.add(tube);
    const ringMat = new THREE.MeshStandardMaterial({ color: 0x1b6ea8, emissive: 0x2ecbff, emissiveIntensity: 0.8, roughness: 0.3, metalness: 0.6 });
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(.36, .025, 10, 28), ringMat); ring1.rotation.x = Math.PI/2; ring1.position.y = 0.18; g.add(ring1);
    const ring2 = ring1.clone(); ring2.position.y = 1.65; g.add(ring2);
    const pillar = new THREE.Mesh(new THREE.CylinderGeometry(.08, .12, 1.2, 12), new THREE.MeshStandardMaterial({ color: 0x163a5a, emissive: 0x1a8cff, emissiveIntensity: 0.35, roughness: 0.4, metalness: 0.5 }));
    pillar.position.y = 0.75; g.add(pillar);
    // circuit trace / eyepiece accent
    const trace = new THREE.Mesh(new THREE.BoxGeometry(.42, .03, .02), new THREE.MeshBasicMaterial({ color: 0x5fe2ff }));
    trace.position.set(0, 1.02, .22); g.add(trace);
    const eye = new THREE.Mesh(new THREE.BoxGeometry(.22, .07, .02), new THREE.MeshBasicMaterial({ color: 0x9ff6ff }));
    eye.position.set(0, 0.96, .23); g.add(eye);
    g.userData.zordon = true;
    this.zordonFx = g;
    this.root.add(g);
    // hover cue: lift body slightly and hide legs visually by tucking
    this.body.position.y = 0.62;
    this.legs.forEach(l => { l.scale.set(.001,.001,.001); l.visible = false; });
    this.arms.forEach(a => { a.rotation.z *= 0.5; a.position.y = 0.42; });
  }
  addClioVariant() {
    // Ink-blue/indigo palette, scroll/tablet prop, laurel/quill motif, distinct from Zordon's electric-blue tube
    const g = new THREE.Group();
    // Scroll / tablet: rolled parchment + ink-blue cover
    const scrollMat = new THREE.MeshStandardMaterial({ color: 0xf5f1e8, roughness: 0.8, metalness: 0.0 });
    const coverMat = new THREE.MeshStandardMaterial({ color: 0x1a237e, roughness: 0.6, metalness: 0.2 });
    const inkMat = new THREE.MeshBasicMaterial({ color: 0x1e2761 });
    // Main tablet/body accent
    const tablet = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.38, 0.02), coverMat);
    tablet.position.set(0.18, 0.45, 0.12);
    tablet.rotation.set(0.1, -0.2, 0.05);
    g.add(tablet);
    // Scroll roll
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.32, 10), scrollMat);
    roll.rotation.z = Math.PI / 2;
    roll.position.set(0.18, 0.52, 0.14);
    g.add(roll);
    // Quill motif - small feather
    const quill = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.16, 0.01), new THREE.MeshBasicMaterial({ color: 0xd7c7a5 }));
    quill.position.set(0.22, 0.48, 0.16);
    quill.rotation.set(0.2, 0, 0.4);
    g.add(quill);
    // Laurel accent - tiny green-ish circlet on shoulder (subtle)
    const laurel = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.015, 6, 12), new THREE.MeshStandardMaterial({ color: 0x4a6741, roughness: 0.7 }));
    laurel.position.set(0, 0.78, 0);
    laurel.rotation.x = Math.PI / 2;
    laurel.rotation.y = 0.2;
    g.add(laurel);
    g.userData.clio = true;
    this.clioFx = g;
    this.root.add(g);
    // Ink-blue palette shift: slightly darker body tint is handled via material, but we also add subtle ink-blue glow
    this.body.children.forEach((c,i) => {
      if (c.material && c.material.color) {
        // Shift toward indigo if not already
        try { c.material.color.offsetHSL(0.05, 0.1, -0.05); } catch {}
      }
    });
    // Unhurried pace: slower than default
    this.speed = this.rng.range(0.95, 1.35);
  }


  pauseForChat(lookAtPos, bubble = '— listening') {
    // Stop routine movement at current position (no snap, no teleport) and orient toward visitor/camera.
    this.path = [];
    this.finish = null;
    this.state = 'idle';
    this.attending = true;
    const pos = this.root.position;
    if (lookAtPos) {
      const dx = lookAtPos.x - pos.x, dz = lookAtPos.z - pos.z;
      if (Math.hypot(dx, dz) > 1e-4) this.attendYaw = Math.atan2(dx, dz);
    }
    this.attentionBubble = bubble || '';
  }
  releaseFromChat(reasonBubble = '') {
    this.attending = false;
    this.attendYaw = null;
    if (reasonBubble) {
      this.attentionBubble = reasonBubble;
      this.routineBubble = reasonBubble;
    } else {
      this.attentionBubble = '';
    }
    // Resume routine from current position without snapping or teleporting.
    this.dwell = Math.min(this.dwell || 8, 6);
  }
  next() {
    if (this.attending) return;
    const r = this.rng, own = this.home.spots.filter(s => !s.busy), W_ = { desk: 6, bench: 2.2, shelf: 1.4, sofa: 1, bed: .5 };
    if (r.chance(.5) || !this.world.social.length) { const list = own.filter(s => s !== this.spot); if (!list.length) return; let t = r() * list.reduce((s, q) => s + (W_[q.kind] || .5), 0); for (const s of list) if ((t -= W_[s.kind] || .5) <= 0) { this.dwell = r.range(s.kind === 'desk' ? 22 : 9, s.kind === 'desk' ? 55 : 24); return this.goto(this.home, s); } }
    else { const L = this.world.social; let t = r() * L.reduce((s, q) => s + q.social, 0); for (const m of L) if ((t -= m.social) <= 0) { const f = m.spots.filter(s => !s.busy); if (f.length) { this.dwell = r.range(12, 34); this.goto(m, r.pick(f)); } return; } }
  }
  update(dt, t) {
    const pos = this.root.position, glide = this.variant === 'zordon'; let bob = 0, swing = 0, sit = 0, type = 0;
    if (this.attending) {
      // Mutual attention: stay in place, face visitor/camera, idle animation only.
      this.want = this.attendYaw != null ? this.attendYaw : (this.spot.face + this.room.ry);
      sit = 0;
      bob = glide ? .18 + Math.sin(t * 2.2 + this.phase) * .07 : Math.sin(t * 1.7 + this.phase) * .014;
      type = 0;
    } else if (this.state === 'walk') {
      let left = dt * this.speed * (glide ? 1.18 : 1) * (this.busy ? 1.9 : 1);
      while (left > 0 && this.path.length) { const q = this.path[0], dx = q.x - pos.x, dy = q.y - pos.y, dz = q.z - pos.z, L = Math.hypot(dx, dy, dz); if (Math.hypot(dx, dz) > .02) this.want = Math.atan2(dx, dz); if (L <= left) { pos.copy(q); this.path.shift(); left -= L; } else { pos.x += dx / L * left; pos.y += dy / L * left; pos.z += dz / L * left; left = 0; } }
      if (glide) bob = .18 + Math.sin(t * 2.2 + this.phase) * .07;
      else { swing = Math.sin(t * 9 + this.phase) * .65; bob = Math.abs(Math.sin(t * 9 + this.phase)) * .045; }
      if (!this.path.length) { this.state = 'idle'; if (this.finish) { const f = this.finish; this.finish = null; if (this.spot !== f.spot) this.goto(f.room, f.spot); } }
    } else {
      this.want = this.spot.face + this.room.ry; sit = this.spot.sit;
      bob = glide ? .18 + Math.sin(t * 2.2 + this.phase) * .07 : Math.sin(t * 1.7 + this.phase) * .012;
      type = ['desk', 'bench', 'console', 'cook', 'printer', 'assembly', 'arcade', 'piano', 'drums', 'foosball'].includes(this.spot.kind) ? 1 : 0;
      if (!this.busy && (this.dwell -= dt) <= 0) { this.dwell = this.rng.range(8, 20); this.next(); }
    }
    let da = (this.want - this.root.rotation.y) % (2 * PI); if (da > PI) da -= 2 * PI; if (da < -PI) da += 2 * PI; this.root.rotation.y += da * Math.min(1, dt * (glide ? 5 : 9));
    this.sitY = (this.sitY || 0) + ((glide ? 0 : sit) - (this.sitY || 0)) * Math.min(1, dt * 7); const k = this.sitY > .1 ? 1 : 0;
    this.body.position.y = (glide ? .62 : .24) + bob + this.sitY * .82 - k * .06;
    if (this.zordonFx) this.zordonFx.position.y = bob;
    if (this.clioFx) this.clioFx.position.y = bob * 0.5;
    this.legs.forEach((l, i) => { l.position.y = .26 + this.sitY * .82; l.position.z = k * .1; l.rotation.x = k ? -1.25 : (i ? swing : -swing); });
    this.arms.forEach((a, i) => { a.rotation.x = glide ? Math.sin(t * 1.1 + i) * .05 : (this.state === 'walk' ? (i ? -swing : swing) : type ? -1.25 + Math.sin(t * (this.busy ? 19 : 11) + i * 2 + this.phase) * .13 : Math.sin(t * 1.3 + i) * .06); });
    this.shadow.visible = this.sitY < .1; const bl = (t + this.phase) % 4.3; this.eyes.scale.y = bl < .12 ? .12 : 1; this.body.rotation.z = this.busy ? Math.sin(t * 4 + this.phase) * .03 : 0;
  }
  doing() {
    if (this.attending) return this.busy ? 'Thinking about your message' : 'Listening to you';
    if (this.busy) return this.state === 'walk' ? 'Hurrying back to the desk' : 'Thinking about your message';
    const where = this.room === this.home ? 'the studio' : `the ${this.room.label.toLowerCase()}`; if (this.state === 'walk') return this.room === this.home ? 'Walking home' : `Walking to ${where}`;
    return { desk: 'Working at the desk', bench: 'Tinkering at the workbench', shelf: 'Browsing the bookshelf', sofa: 'Resting on the sofa', bed: 'Standing by the charging bed', cook: 'Cooking in the kitchen', coffee: 'Making coffee', sink: 'Washing up', fridge: 'Looking in the fridge', dine: 'At the dining table', serve: 'By the sideboard', vending: 'Choosing a snack', foosball: 'Playing table football', arcade: 'At the arcade cabinet', table: 'Having a coffee', read: 'Reading in the library', meeting: 'In a meeting', board: 'At the whiteboard', printer: 'Watching the 3D printer', assembly: 'Assembling a drone', drill: 'At the drill press', racks: 'Checking the racks', console: 'At the server console', piano: 'Playing the piano', drums: 'Playing the drums', stand: 'Rehearsing', water: 'Watering the planters', fountain: 'By the fountain', laundry: 'Doing laundry', stores: 'Fetching supplies', fix: 'Fixing something' }[this.spot.kind] || `In ${where}`;
  }
}
