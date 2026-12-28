// The palace itself: materials, facades, roofs, grounds, and the meshes for each room.
import * as THREE from 'three';
import { Kit, makeRng, shade, W, D, H, G } from './kit.js';
import { windowsFor } from './rooms.js';
import { tree } from './furniture.js';
const PI = Math.PI, STONE = 0xf0dfbf, STONE2 = 0xfaf0d9, SLATE = 0x44598c, GOLD = 0xe0ad3f, CORAL = 0xff5a3c;

/* ---------- materials ---------- */
// Each room carries its own small lamp and corner shading in the shader, which is far
// cheaper than dozens of real point lights.
export function roomMaterial(u, ao = true) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLP; varying vec3 vLN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLP = position; vLN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLP; varying vec3 vLN; uniform vec3 uLamp; uniform vec3 uLampC; uniform float uLampI;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 lampAlb = diffuseColor.rgb;
        ${ao ? `vec3 an = abs(vLN); float dx = ${(W / 2 - .1).toFixed(2)} - abs(vLP.x), dz = vLP.z + ${(D - .12).toFixed(2)}, dt = ${(H - .24).toFixed(2)} - vLP.y;
        float ao = 1.0;
        ao *= 1.0 - .42 * exp(-max(dx, 0.) * 3.2) * step(an.x, .7);
        ao *= 1.0 - .42 * exp(-max(dz, 0.) * 3.2) * step(an.z, .7);
        ao *= 1.0 - .45 * exp(-max(vLP.y, 0.) * 4.5) * step(an.y, .7);
        ao *= 1.0 - .3 * exp(-max(dt, 0.) * 3.0) * step(an.y, .7);
        diffuseColor.rgb *= ao; lampAlb = diffuseColor.rgb;` : ''}`)
      .replace('#include <opaque_fragment>', `vec3 tl = uLamp - vLP; float d2 = dot(tl, tl); float nl = max(dot(normalize(vLN) * (gl_FrontFacing ? 1.0 : -1.0), tl / sqrt(d2)), 0.0);
        outgoingLight += lampAlb * uLampC * uLampI * (.2 + 1.25 * nl) / (1.0 + .09 * d2);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'room' + ao; return m;
}
const stone = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
export const extGlow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
const roomGlow = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, toneMapped: false });
const glass = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: .26, depthWrite: false, side: THREE.DoubleSide });
const blobTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), r = g.createRadialGradient(32, 32, 4, 32, 32, 32); r.addColorStop(0, 'rgba(28,16,10,.6)'); r.addColorStop(.6, 'rgba(28,16,10,.34)'); r.addColorStop(1, 'rgba(28,16,10,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
export const blobMat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
export const clockU = { uT: { value: 0 } };
function screenMaterial(on) {
  return new THREE.ShaderMaterial({ uniforms: { uT: clockU.uT, uOn: on }, side: THREE.DoubleSide,
    vertexShader: 'attribute vec3 color; attribute float seed; varying vec2 vUv; varying vec3 vC; varying float vS; void main(){ vUv = uv; vC = color; vS = seed; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float uT, uOn; varying vec2 vUv; varying vec3 vC; varying float vS;
      float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){ vec3 bg = mix(vec3(.008,.012,.03), vC * .16, .6), col = bg;
        float mode = mod(floor(vS), 3.), rows = 13., t = floor(uT * mix(.0, 2.4, uOn));
        if (mode < 1.8) { float y = vUv.y * rows, r = floor(y) - t, f = fract(y); float ind = floor(h(vec2(r, vS)) * 4.) * .06 + .05, len = ind + .15 + h(vec2(vS, r + 3.)) * .6;
          float w = step(ind, vUv.x) * step(vUv.x, len) * step(.28, f) * step(f, .74) * step(.12, h(vec2(floor(vUv.x * 26.), r)));
          vec3 ink = h(vec2(r, 7.)) > .72 ? vec3(1., .55, .25) : h(vec2(r, 9.)) > .6 ? vec3(.9) : vC; col = mix(bg, ink, w * .95); }
        else { float x = floor(vUv.x * 14.); float b = .15 + .7 * abs(sin(x * 1.7 + vS + uT * .5 * uOn)) * h(vec2(x, vS)); col = mix(bg, vC, step(vUv.y, b) * step(.18, fract(vUv.x * 14.))); }
        col *= mix(.55, 1.45, uOn); gl_FragColor = vec4(col, 1.);
#include <colorspace_fragment>
      }` });
}
function mesh(b, mat, extra) { const m = new THREE.Mesh(b.build(extra), mat); m.matrixAutoUpdate = true; return m; }

export function roomMeshes(k) {
  const g = new THREE.Group(), u = { uLamp: { value: new THREE.Vector3(0, 2.35, -2.5) }, uLampC: { value: new THREE.Color(0xffd9a0) }, uLampI: { value: .6 } }, on = { value: .25 };
  const s = mesh(k.solid, roomMaterial(u)); s.castShadow = s.receiveShadow = true; g.add(s);
  if (!k.glow.empty) g.add(mesh(k.glow, roomGlow));
  if (!k.blobs.empty) { const b = mesh(k.blobs, blobMat, { uv: [k.blobUv, 2] }); b.renderOrder = 1; g.add(b); }
  if (!k.scr.empty) g.add(mesh(k.scr, screenMaterial(on), { uv: [k.scrUv, 2], seed: [k.scrSeed, 1] }));
  if (!k.glass.empty) { const m = mesh(k.glass, glass); m.renderOrder = 3; g.add(m); }
  return { group: g, lampU: u, screenOn: on };
}
export function extMeshes(k, noCast) {
  const g = new THREE.Group(); if (!k.solid.empty) { const s = mesh(k.solid, stone); s.castShadow = !noCast; s.receiveShadow = true; g.add(s); }
  if (!k.glow.empty) g.add(mesh(k.glow, extGlow)); if (!k.glass.empty) { const m = mesh(k.glass, glass); m.renderOrder = 3; g.add(m); } return g;
}

/* ---------- where things stand ---------- */
export function blockFrames(d) {
  const Lc = d.centralBays * W, Lw = d.wingBays * W, f = { C: { x: 0, z: 0, ry: 0, L: Lc, n: d.centralBays } };
  if (d.wingBays) { f.L = { x: -Lc / 2, z: Lw / 2, ry: PI / 2, L: Lw, n: d.wingBays }; f.R = { x: Lc / 2, z: Lw / 2, ry: -PI / 2, L: Lw, n: d.wingBays }; }
  return f;
}
export const bayX = (block, fr, i) => block === 'L' ? fr.L / 2 - W * (i + .5) : -fr.L / 2 + W * (i + .5);
export function roomMatrix(slot, frames) { const fr = frames[slot.block]; return new THREE.Matrix4().makeRotationY(fr.ry).setPosition(fr.x, 0, fr.z).multiply(new THREE.Matrix4().makeTranslation(bayX(slot.block, fr, slot.bay), slot.floor * H, 0)); }

/* ---------- facade parts ---------- */
function facadeWindow(k, a, b, lo, hi, blind, top) { // drawn on a wall facing +z at z=0
  const x = (a + b) / 2, w = b - a, f = 0xfffaf0;
  if (blind) k.box(x, lo, .01, w, hi - lo, .02, 0xffffff, { g: 1 });
  k.box(x, lo - .1, .08, w + .3, .1, .2, STONE2).box(x, hi, .05, w + .26, .16, .12, STONE2).box(x, hi + .02, .09, .2, .22, .12, STONE2);
  for (const s of [a - .07, b + .07]) k.box(s, lo, .04, .14, hi - lo, .1, STONE2);
  if (blind) { k.box(x, lo, .03, .06, hi - lo, .04, f); for (const y of [.33, .66]) k.box(x, lo + (hi - lo) * y, .03, w, .05, .04, f); }
  if (w < 1.4) for (const s of [-1, 1]) { k.box(x + s * (w / 2 + .36), lo, .05, .42, hi - lo, .05, 0x3d6fae); for (let i = 0; i < 9; i++) k.box(x + s * (w / 2 + .36), lo + .1 + i * (hi - lo - .15) / 9, .08, .34, .05, .02, 0x5486c2); }
  if (top) k.quad([a - .15, hi + .2, .14], [b + .15, hi + .2, .14], [x, hi + .5, .14], [x, hi + .5, .14], STONE2);
}
function rustication(k, w, y0, h) { for (let i = 1; i < 7; i++) k.box(0, y0 + i * h / 7, .015, w, .035, .03, shade(STONE, -.14)); }
function endWall(k, F, x0, x1) { // an outer gable wall, +z outward, windows painted on
  for (let f = 0; f < F; f++) { const y = f * H, w = x1 - x0, cx = (x0 + x1) / 2; k.box(cx, y - .2, -.15, w, H, .3, STONE); k.box(cx, y - .24, .05, w + .1, .18, .2, STONE2);
    for (const s of [-1, 1]) k.box(cx + s * (w / 2 - .2), y - .06, .06, .4, H - .16, .14, STONE2); if (!f) k.at(cx, 0, 0, 0, () => rustication(k, w - .8, 0, H - .3));
    k.at(cx, y, 0, 0, () => { facadeWindow(k, -1.95, -.85, .85, 2.6, 1, f === F - 1); facadeWindow(k, .85, 1.95, .85, 2.6, 1, f === F - 1); }); }
  k.box((x0 + x1) / 2, F * H - .2, .1, x1 - x0 + .3, .3, .5, STONE2);
}
function dormer(k, x, y, z) { k.at(x, y, z, 0, () => { k.box(0, 0, -.6, 1.15, 1.35, 1.3, STONE2).box(0, .25, .06, .7, .85, .02, 0xffffff, { g: 1 }).box(0, .25, .08, .05, .85, .03, 0xfffaf0).box(0, .65, .08, .7, .05, .03, 0xfffaf0); k.quad([-.75, 1.35, .15], [.75, 1.35, .15], [0, 1.9, .15], [0, 1.9, .15], STONE2); k.quad([-.75, 1.35, .15], [0, 1.9, .15], [0, 1.9, -1.4], [-.75, 1.35, -1.4], SLATE).quad([0, 1.9, .15], [.75, 1.35, .15], [.75, 1.35, -1.4], [0, 1.9, -1.4], shade(SLATE, -.08)); }); }
function chimney(k, x, y, z) { k.box(x, y, z, .55, 1.5, .8, 0xc77654).box(x, y + 1.5, z, .7, .14, .95, STONE2); for (const s of [-.2, .2]) k.cyl(x, y + 1.62, z + s, .1, .35, 0xb5613c, { top: .8 }); }
function flag(k, x, y, z, c, h = 2) { k.cyl(x, y, z, .035, h, GOLD, { seg: 6 }).ball(x, y + h, z, .08, GOLD, { seg: 8 }); for (let i = 0; i < 6; i++) k.box(x + .12 + i * .2, y + h - .62 + Math.sin(i * 1.1) * .05, z + Math.sin(i * 1.1) * .06, .21, .5, .02, i < 3 ? c : shade(c, .55)); }

export function buildExterior(d, slots, rng) {
  const frames = blockFrames(d), F = d.floors, hasW = d.wingBays > 0, Lc = frames.C.L, Lw = d.wingBays * W, FH = F * H, floors = [], front = new Kit(rng);
  const typeAt = {}; slots.forEach(s => typeAt[s.id] = s.type);
  for (let f = 0; f < F; f++) {
    const k = new Kit(rng); floors.push(k);
    for (const b in frames) { const fr = frames[b]; k.at(fr.x, f * H, fr.z, fr.ry, () => {
      const L = fr.L, joinR = b === 'L' || (b === 'C' && hasW), joinL = b === 'R' || (b === 'C' && hasW), g0 = -L / 2 + (joinL ? G : 0), g1 = L / 2 - (joinR ? G : 0);
      k.box(0, -.2, G / 2, L, .19, G, STONE).box(0, -.012, G / 2, L, .012, G, f ? 0xd9c9a4 : 0xcfc3a6);       // gallery floor
      if (f) k.box((g0 + g1) / 2, -.26, G + .03, g1 - g0, .3, .1, STONE2);
      for (let i = 0; i < fr.n; i++) { const x = bayX(b, fr, i), type = typeAt[`${b}${f}-${i}`];
        // outer wall
        k.at(x, 0, -D - .3, PI, () => { const holes = windowsFor(type).map(h => [-h[1], -h[0], h[2], h[3]]); k.wall(-W / 2, W / 2, -.2, H - .2, -.15, .3, holes, STONE); if (!f) rustication(k, W, 0, H - .3); k.box(0, -.24, .06, W, .18, .2, STONE2);
          for (const h of holes) facadeWindow(k, ...h, 0, f === F - 1); if (!holes.length) for (const s of [-1, 1]) facadeWindow(k, s * 1.7 - .55, s * 1.7 + .55, .95, 2.65, 1, f === F - 1); for (const s of [-1, 1]) k.box(s * W / 2, -.06, .05, .5, H - .16, .14, STONE2); });
        // room fronts: piers that hide the partition ends
        for (const s of [-1, 1]) k.box(x + s * W / 2, 0, .02, .24, H - .2, .08, STONE2); k.box(x, H - .32, .02, W, .13, .08, STONE2);
        if (type !== 'stairs') front.at(fr.x, f * H, fr.z, fr.ry, () => front.at(x, 0, 0, 0, () => { const hs = [[-2.95, -1.35, .7, 2.6], [-.7, .7, 0, 2.6], [1.35, 2.95, .7, 2.6]]; front.wall(-W / 2, W / 2, 0, H - .2, .05, .1, hs, STONE); for (const h of [hs[0], hs[2]]) { const c = (h[0] + h[1]) / 2; front.box(c, .62, .12, 1.9, .08, .16, STONE2).box(c, 2.6, .11, 1.8, .12, .08, STONE2); for (let j = 0; j < 4; j++) front.box(h[0] + j * 1.6 / 3, .7, .05, .06, 1.9, .06, 0xfffaf0); for (let j = 0; j < 4; j++) front.box(c, .7 + j * .62, .05, 1.6, .05, .06, 0xfffaf0); front.box(c, .7, .04, 1.6, 1.9, .012, 0xbfe0f2, { t: 1 }); } for (const s of [-1, 1]) front.box(s * .72, 0, .5, .05, 2.5, .8, CORAL).box(s * .755, 1.2, .5, .01, 1.1, .6, 0xbfe0f2); front.box(0, 2.6, .11, 1.7, .14, .1, STONE2); }));
      }
      // columns and balustrade
      for (let i = 0; i <= fr.n; i++) { const x = -L / 2 + i * W; if (x < g0 - .1 || x > g1 + .1) continue; const z = G - .14; k.box(x, 0, z, .34, .16, .34, STONE2).cyl(x, .16, z, .115, H - .7, STONE2, { top: .84, seg: 14 }).box(x, H - .54, z, .32, .1, .32, STONE2).box(x, H - .44, z, .4, .18, .4, STONE2); for (const s of [-1, 1]) if (x + s * .5 > g0 - .1 && x + s * .5 < g1 + .1) k.tor(x + s * .62, H - .88, z, .55, .035, 0x3d6fae, { arc: PI / 2, rz: s > 0 ? PI / 2 : 0, seg: 8 }); }
      k.box((g0 + g1) / 2, H - .34, G - .14, g1 - g0, .14, .22, STONE2);
      if (f) { k.box((g0 + g1) / 2, .5, G - .1, g1 - g0, .06, .13, STONE2); for (let x = g0 + .2; x < g1; x += .34) k.cyl(x, .02, G - .1, .035, .48, STONE2, { seg: 6 }); }
      if (!joinL) k.at(-L / 2, 0, G / 2, -PI / 2, () => f && k.box(0, .5, 0, G, .06, .1, STONE2)); if (!joinR) k.at(L / 2, 0, G / 2, PI / 2, () => f && k.box(0, .5, 0, G, .06, .1, STONE2));
      for (let i = 0; i < fr.n; i++) { const x = bayX(b, fr, i) + W / 2 * (b === 'L' ? -1 : 1); if (x < g0 || x > g1 - .3) continue; k.cyl(x, H - .75, G * .55, .012, .5, 0x262b36, { seg: 5 }).ball(x, H - .82, G * .55, .13, 0xffffff, { g: 1, seg: 10 }); }
    }); }
  }
  /* roofs, ends, tower */
  const r = new Kit(rng);
  for (const b in frames) { const fr = frames[b]; r.at(fr.x, 0, fr.z, fr.ry, () => { const L = fr.L, joinR = b === 'L' || (b === 'C' && hasW), joinL = b === 'R' || (b === 'C' && hasW);
    r.box(0, FH - .2, -D / 2 + .05, L, .3, D + .9, STONE2).box(0, FH + .1, -D / 2 + .02, L, .12, D + .6, STONE);
    const e = b === 'C' ? 0 : .8; r.frustum(-L / 2 - .1 + (joinL ? 0 : 0), L / 2 + .1, -D - .35, .2, FH + .22, 2.3, e, .85, SLATE).frustum(-L / 2 + .1 + e, L / 2 - .1 - e, -D + .5, -.65, FH + 2.52, .8, e, 1.7, shade(SLATE, .1)); r.box(0, FH + 2.45, -.68, L - 1.8, .12, .14, GOLD).box(0, FH + 2.45, -D + .5, L - 1.8, .12, .14, GOLD);
    for (let i = 0; i < fr.n; i++) { const x = bayX(b, fr, i), c = b === 'C' && i === (fr.n - 1) / 2; if (!c) dormer(r, x, FH + .35, -.12); r.at(x, 0, -D, PI, () => { if (!c) dormer(r, 0, FH + .35, .02); }); if (i && !(b === 'C' && Math.abs(x) < W)) chimney(r, x + W / 2 * (b === 'L' ? 1 : -1), FH + 2.2, -D / 2 - .8); }
    // glazed gallery roof
    r.quad([-L / 2, FH - .22, G + .05], [L / 2, FH - .22, G + .05], [L / 2, FH + .3, .1], [-L / 2, FH + .3, .1], 0xbfe0f2, { t: 1 }); for (let i = 0; i <= fr.n * 5; i++) r.box(-L / 2 + i * W / 5, FH + .04, G / 2 + .05, .045, .05, Math.hypot(G, .52), 0x3d6fae, { c: 1, rx: .27 });
    const eR = () => r.at(L / 2 + .3, 0, 0, PI / 2, () => endWall(r, F, 0, D + .3)), eL = () => r.at(-L / 2 - .3, 0, 0, -PI / 2, () => endWall(r, F, -D - .3, 0)); if (!joinR) eR(); if (!joinL) eL(); });
  }
  if (hasW) for (const s of [-1, 1]) { // corner pavilions
    const S = D + .6, cx = s * (Lc / 2 + S / 2 - .01), cz = -S / 2 + .01; r.box(cx, -.2, cz, S - .3, FH + 1.4, S - .3, STONE);
    r.at(cx, 0, cz - S / 2, PI, () => endWall(r, F, -S / 2, S / 2)); r.at(cx + s * S / 2, 0, cz, s * PI / 2, () => endWall(r, F, -S / 2, S / 2));
    r.box(cx, FH + 1.1, cz, S + .4, .35, S + .4, STONE2).frustum(cx - S / 2 - .1, cx + S / 2 + .1, cz - S / 2 - .1, cz + S / 2 + .1, FH + 1.45, 4.6, 2.2, 2.2, SLATE).box(cx, FH + 6.02, cz, S - 4, .16, S - 4, GOLD);
    r.box(cx, FH + .1, cz + S / 2 - .15, S, 1.1, .3, STONE); dormer(r, cx, FH + 1.7, cz + S / 2 - .5); r.at(cx, 0, cz, PI, () => dormer(r, 0, FH + 1.7, S / 2 - .5)); r.at(cx, 0, cz, s * PI / 2, () => dormer(r, 0, FH + 1.7, S / 2 - .5)); flag(r, cx, FH + 6.1, cz, s > 0 ? CORAL : 0x2f56c4);
  }
  // Tower of Order: clock, belfry, dome and a dish for the outside world
  const y = FH + 2.3; r.box(0, FH + .2, -D / 2, 5.6, 5.8, D - 1, STONE).box(0, y + 3.6, -D / 2, 6.1, .3, D - .5, STONE2); for (const s of [-1, 1]) for (const z of [-.45, -D + .45]) r.box(s * 2.55, FH + .2, z, .5, 5.7, .2, STONE2);
  r.quad([-3.1, y + 3.9, -.2], [3.1, y + 3.9, -.2], [0, y + 5.3, -.2], [0, y + 5.3, -.2], STONE2).quad([3.1, y + 3.9, -D + .2], [-3.1, y + 3.9, -D + .2], [0, y + 5.3, -D + .2], [0, y + 5.3, -D + .2], STONE2).quad([-3.1, y + 3.9, -.2], [0, y + 5.3, -.2], [0, y + 5.3, -D + .2], [-3.1, y + 3.9, -D + .2], SLATE).quad([0, y + 5.3, -.2], [3.1, y + 3.9, -.2], [3.1, y + 3.9, -D + .2], [0, y + 5.3, -D + .2], SLATE);
  r.cyl(0, y + 1.85, -.45, 1.42, .16, GOLD, { c: 1, rx: PI / 2, seg: 40 }).cyl(0, y + 1.85, -.38, 1.26, .12, 0xffffff, { c: 1, rx: PI / 2, seg: 40, g: 1 }); for (let i = 0; i < 12; i++) r.box(Math.sin(i * PI / 6) * 1.05, y + 1.85 + Math.cos(i * PI / 6) * 1.05, -.31, i % 3 ? .05 : .09, i % 3 ? .16 : .26, .02, 0x16224f, { c: 1, rz: -i * PI / 6 });
  const by = y + 4.6; r.cyl(0, by, -D / 2, 1.5, .8, STONE, { seg: 24 }); for (let i = 0; i < 8; i++) { const a = i * PI / 4 + .39; r.cyl(Math.cos(a) * 1.18, by + .8, -D / 2 + Math.sin(a) * 1.18, .11, 1.9, STONE2, { seg: 10 }); } r.cyl(0, by + 1.15, -D / 2, .5, .75, GOLD, { top: .45, seg: 20 }).ball(0, by + 1.12, -D / 2, .13, 0x8a6420); r.cyl(0, by + 2.7, -D / 2, 1.5, .25, STONE2, { seg: 24 }); r.dome(0, by + 2.92, -D / 2, 1.4, SLATE); for (let i = 0; i < 8; i++) r.tor(0, by + 2.95, -D / 2, 1.39, .04, GOLD, { ry: i * PI / 8, arc: PI, seg: 24 }); r.cyl(0, by + 4.25, -D / 2, .22, .5, STONE2, { seg: 12 }).ball(0, by + 4.75, -D / 2, .25, GOLD); flag(r, 0, by + 4.9, -D / 2, CORAL, 2.2);
  r.at(4.6, FH + 2.6, -D / 2, .6, () => { r.cyl(0, 0, 0, .06, 1.1, 0x9aa3ad).cyl(0, 1.3, .1, .75, .28, STONE2, { c: 1, rx: PI / 2 + .6, top: .3, seg: 24 }).cyl(0, 1.55, .5, .02, .9, 0x9aa3ad, { c: 1, rx: PI / 2 - .5 }).ball(0, 1.78, .85, .08, CORAL); }); r.at(-4.4, FH + 2.6, -D / 2, 0, () => { r.cyl(0, 0, 0, .04, 3, 0x9aa3ad, { seg: 6 }); for (let i = 0; i < 4; i++) r.box(0, 1.7 + i * .35, 0, 1.1 - i * .2, .04, .04, 0x9aa3ad); r.ball(0, 3.05, 0, .08, CORAL, { g: 1 }); });
  // pediment sign over the ground floor stair
  r.box(0, H - .28, G + .2, 4.4, .55, .08, 0x2f56c4).box(0, H - .33, G + .14, 4.6, .65, .08, GOLD); for (let i = -4; i <= 4; i++) r.cyl(i * .46, H - .005, G + .25, i ? .07 : .13, .03, GOLD, { c: 1, rx: PI / 2, seg: 14 });
  return { floors, roof: r, front, frames, clockAt: new THREE.Vector3(0, y + 1.85, -.29) };
}

export function buildGrounds(d, rng) {
  const k = new Kit(rng), Lc = d.centralBays * W, Lw = Math.max(d.wingBays * W, 9), x1 = Lc / 2 - (d.wingBays ? G : 0), GR = 0x7fb35a, HE = 0x3f7f47, SAND = 0xf0d9ac;
  const far = Lw + 13; k.cyl(0, -.62, 6, 170, .4, GR, { seg: 64 });
  k.box(0, -.3, -D / 2 + (Lw) / 2, Lc + 2 * D + 5, .1, Lw + D + 6, SAND).box(0, -.24, far / 2 + G, 2 * x1 + .02, .06, far - 2, SAND); k.box(0, -.27, far + 22, 5, .08, 46, SAND);
  // parterres
  const cz = G + 1.6 + (Lw + 6) / 2, qx = Math.max(3.2, x1 / 2 - 1.6), qz = (Lw + 6) / 4 - 1.2;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const px = sx * (x1 / 2 + .5), pz = cz + sz * (qz + 1.5), w = qx * 1.72, h = qz * 1.9; k.box(px, -.2, pz, w, .1, h, 0x8fc267); for (const s of [-1, 1]) k.box(px + s * w / 2, -.2, pz, .32, .42, h + .32, HE).box(px, -.2, pz + s * h / 2, w, .42, .32, HE);
    const R = Math.min(w, h) * .3; k.tor(px, -.02, pz, R, .17, HE, { rx: PI / 2, seg: 28 }); k.cyl(px, -.15, pz, R * .8, .12, 0xb98f5f, { seg: 24 }); for (let i = 0; i < 34; i++) { const a = i * 2.4, q = Math.sqrt(i / 34) * R * .74; k.ball(px + Math.cos(a) * q, .06 + rng() * .1, pz + Math.sin(a) * q, .13, [CORAL, 0xffd166, 0xfff4dc, 0xe86f8f][i % 4], { seg: 6 }); }
    for (const a of [-1, 1]) for (const b of [-1, 1]) { const tx = px + a * (w / 2 - .75), tz = pz + b * (h / 2 - .75); if (h > 4) k.cyl(tx, -.12, tz, .42, 1.5, HE, { top: .05, seg: 10 }).ball(tx, 1.45, tz, .16, HE, { seg: 7 }); } }
  // fountain
  k.cyl(0, -.24, cz, 2.5, .6, STONE2, { seg: 36 }).cyl(0, .3, cz, 2.25, .08, 0x4fb3e0, { seg: 36 }).tor(0, .36, cz, 2.38, .13, STONE, { rx: PI / 2, seg: 36 }).cyl(0, .3, cz, .3, 1, STONE).cyl(0, 1.25, cz, .3, .25, STONE2, { top: 3.6, seg: 28 }).cyl(0, 1.47, cz, 1, .05, 0x4fb3e0, { seg: 28 }).cyl(0, 1.45, cz, .14, .7, STONE).cyl(0, 2.1, cz, .14, .16, STONE2, { top: 3.2, seg: 20 }).ball(0, 2.45, cz, .2, GOLD);
  // lamp posts, benches, gate
  for (const s of [-1, 1]) { for (const z of [cz - qz - 2, cz + qz + 2, far + 6, far + 16, far + 26]) { const x = s * 3.1; k.cyl(x, -.24, z, .07, 2.7, 0x24345f, { seg: 8 }).cyl(x, -.24, z, .17, .25, 0x24345f, { top: .6 }).ball(x, 2.62, z, .2, 0xffffff, { g: 1 }).cyl(x, 2.78, z, .24, .14, 0x24345f, { top: .1 }); }
    k.box(s * 3.4, -.24, far + 3, .9, 3, .9, STONE).box(s * 3.4, 2.76, far + 3, 1.15, .22, 1.15, STONE2).ball(s * 3.4, 3.3, far + 3, .36, GOLD); for (let i = 0; i < 26; i++) k.box(s * (4.1 + i * .7), -.24, far + 3, .06, 1.7, .06, 0x24345f).ball(s * (4.1 + i * .7), 1.52, far + 3, .06, GOLD, { seg: 5 }); k.box(s * 13, 1.2, far + 3, 18, .06, .06, 0x24345f).box(s * 13, 0, far + 3, 18, .06, .06, 0x24345f);
    k.at(s * 5.2, -.2, cz, s * -PI / 2, () => { for (let i = 0; i < 4; i++) k.box(0, .42, i * .11, 1.6, .04, .09, 0x9c6b3f).box(0, .55 + i * .12, -.06, 1.6, .1, .03, 0x9c6b3f); for (const q of [-1, 1]) k.box(q * .68, 0, .17, .06, .45, .42, 0x24345f); }); }
  // trees: poplars along the avenue, round crowns around the house
  const poplar = (x, z, s) => { k.cyl(x, -.3, z, .13 * s, 1.2 * s, 0x7a5636, { seg: 6 }); for (let i = 0; i < 4; i++) k.ball(x, (1.6 + i * 1.25) * s, z, (.95 - i * .16) * s, shade(HE, i * .06 - .04), { sy: 1.35, seg: 9 }); };
  const round = (x, z, s) => { k.cyl(x, -.3, z, .2 * s, 2 * s, 0x7a5636, { seg: 7 }); for (let i = 0; i < 7; i++) { const a = i * 2.4, R = i ? .9 * s : 0; k.ball(x + Math.cos(a) * R, (2.6 + (i % 3) * .55) * s, z + Math.sin(a) * R, rng.range(.9, 1.25) * s, shade(rng.pick([HE, 0x5a9e4f, 0x4b8f4a]), rng.range(-.05, .1)), { seg: 9 }); } };
  for (let i = 0; i < 5; i++) for (const s of [-1, 1]) poplar(s * 6, far + 8 + i * 6, 1.25); const X = Lc / 2 + D + 7;
  for (let i = 0; i < 46; i++) { const a = rng.range(0, PI * 2), q = rng.range(0, 34), x = Math.cos(a) * (X + 5 + q), z = Lw / 2 + Math.sin(a) * (Lw / 2 + D + 12 + q); if (z > far && Math.abs(x) < 24) continue; rng.chance(.3) ? poplar(x, z, rng.range(1, 1.5)) : round(x, z, rng.range(.9, 1.5)); }
  for (let i = 0; i < 15; i++) { const a = i / 15 * PI * 2 + rng.range(-.1, .1), R = rng.range(135, 160); k.ball(Math.cos(a) * R, -7, Math.sin(a) * R, rng.range(26, 40), shade(rng.pick([0x6fa656, 0x5b9a55, 0x8fbb62]), rng.range(-.06, .1)), { sy: .42, seg: 18 }); }
  return { kit: k, fountain: new THREE.Vector3(0, 2.4, cz) };
}
