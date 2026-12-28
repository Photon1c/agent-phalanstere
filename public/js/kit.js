// Kit: a tiny modelling language. Everything is merged into a few vertex-coloured
// batches per room, so a furnished room costs about five draw calls.
import * as THREE from 'three';

export const W = 7, D = 6, H = 3.4, G = 1.9;   // bay width, room depth, storey height, gallery depth

export function makeRng(seed) {
  let a = 0; const s = String(seed);
  for (let i = 0; i < s.length; i++) a = Math.imul(a ^ s.charCodeAt(i), 2654435761) + 0x9e37 | 0;
  const r = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  r(); r();
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.int = (lo, hi) => Math.floor(r.range(lo, hi + 1));
  r.pick = arr => arr[Math.floor(r() * arr.length)];
  r.chance = p => r() < p;
  return r;
}

const prims = {};
function prim(key, make) { return prims[key] ||= make(); }
const unitBox = () => prim('box', () => new THREE.BoxGeometry(1, 1, 1));
const cyl = (seg, top, open) => prim(`c${seg}|${top}|${open ? 1 : 0}`, () => new THREE.CylinderGeometry(top, 1, 1, seg, 1, !!open));
const ball = seg => prim('s' + seg, () => new THREE.SphereGeometry(1, seg, Math.max(5, seg >> 1)));

const colCache = new Map(), tmpC = new THREE.Color();
function rgb(hex) {
  let c = colCache.get(hex);
  if (!c) { tmpC.set(hex); c = [tmpC.r, tmpC.g, tmpC.b]; colCache.set(hex, c); }
  return c;
}
export function shade(hex, k) { // k<0 darker, k>0 lighter
  const c = new THREE.Color(hex); c.lerp(new THREE.Color(k < 0 ? 0 : 0xffffff), Math.abs(k)); return c.getHex();
}

const v = new THREE.Vector3(), n3 = new THREE.Matrix3(), local = new THREE.Matrix4(), full = new THREE.Matrix4();
const q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s3 = new THREE.Vector3();

class Batch {
  constructor() { this.pos = []; this.nor = []; this.col = []; }
  geo(g, m, hex) {
    const P = g.attributes.position.array, N = g.attributes.normal.array, I = g.index ? g.index.array : null, c = rgb(hex);
    n3.getNormalMatrix(m);
    const count = I ? I.length : P.length / 3;
    for (let i = 0; i < count; i++) {
      const j = (I ? I[i] : i) * 3;
      v.set(P[j], P[j + 1], P[j + 2]).applyMatrix4(m); this.pos.push(v.x, v.y, v.z);
      v.set(N[j], N[j + 1], N[j + 2]).applyMatrix3(n3).normalize(); this.nor.push(v.x, v.y, v.z);
      this.col.push(c[0], c[1], c[2]);
    }
  }
  get empty() { return !this.pos.length; }
  build(extra) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (extra) for (const k in extra) g.setAttribute(k, new THREE.Float32BufferAttribute(extra[k][0], extra[k][1]));
    return g;
  }
}

export class Kit {
  constructor(rng) {
    this.r = rng; this.m = new THREE.Matrix4(); this.stack = [];
    this.solid = new Batch(); this.glow = new Batch(); this.glass = new Batch(); this.blobs = new Batch(); this.scr = new Batch();
    this.blobUv = []; this.scrUv = []; this.scrSeed = []; this.spots = []; this.lamps = [];
  }
  // Run fn in a frame moved to (x,y,z) and turned ry. Furniture: back at z=0, faces +z.
  at(x, y, z, ry, fn) {
    this.stack.push(this.m.clone());
    this.m.multiply(local.makeRotationY(ry || 0).setPosition(x, y, z)); fn(this); this.m = this.stack.pop(); return this;
  }
  _put(g, x, y, z, sx, sy, sz, c, o) {
    o = o || {};
    q.setFromEuler(e.set(o.rx || 0, o.ry || 0, o.rz || 0)); local.compose(p.set(x, y, z), q, s3.set(sx, sy, sz));
    full.multiplyMatrices(this.m, local);
    (o.g ? this.glow : o.t ? this.glass : this.solid).geo(g, full, c);
  }
  box(x, y, z, w, h, d, c, o) { this._put(unitBox(), x, y + (o && o.c ? 0 : h / 2), z, w, h, d, c, o); return this; }          // y is the underside
  cyl(x, y, z, r, h, c, o) { o = o || {}; this._put(cyl(o.seg || 12, o.top ?? 1, o.open), x, y + (o.c ? 0 : h / 2), z, r, h, o.r2 || r, c, o); return this; }
  ball(x, y, z, r, c, o) { o = o || {}; this._put(ball(o.seg || 10), x, y, z, r * (o.sx || 1), r * (o.sy || 1), r * (o.sz || 1), c, o); return this; }
  dome(x, y, z, r, c) { this._put(prim('dome', () => new THREE.SphereGeometry(1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2)), x, y, z, r, r, r, c); return this; }
  tor(x, y, z, r, t, c, o) { o = o || {}; const g = prim(`t${(t / r).toFixed(2)}|${o.arc || 0}|${o.seg || 20}`, () => new THREE.TorusGeometry(1, t / r, 6, o.seg || 20, o.arc || Math.PI * 2)); this._put(g, x, y, z, r, r, r, c, o); return this; }
  soft(x, y, z, w, h, d, c, o) { // cushion: a box with bevelled edges
    const b = Math.min(w, h, d) * .22, g = prim(`f${w.toFixed(2)}|${h.toFixed(2)}|${d.toFixed(2)}`, () => {
      const sh = new THREE.Shape(), a = w / 2 - b, k = h / 2 - b, r = Math.min(a, k) * .35;
      sh.moveTo(-a + r, -k); sh.lineTo(a - r, -k); sh.quadraticCurveTo(a, -k, a, -k + r); sh.lineTo(a, k - r); sh.quadraticCurveTo(a, k, a - r, k);
      sh.lineTo(-a + r, k); sh.quadraticCurveTo(-a, k, -a, k - r); sh.lineTo(-a, -k + r); sh.quadraticCurveTo(-a, -k, -a + r, -k);
      const g = new THREE.ExtrudeGeometry(sh, { depth: d - 2 * b, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 3 }); g.translate(0, 0, -(d / 2 - b)); return g;
    });
    this._put(g, x, y + h / 2, z, 1, 1, 1, c, o); return this;
  }
  quad(a, b, c, d, hex, o) { // counter-clockwise from the visible side
    const B = (o && o.g) ? this.glow : (o && o.t) ? this.glass : this.solid, k = rgb(hex);
    const P = [a, b, c, d].map(u => new THREE.Vector3(...u).applyMatrix4(this.m));
    const N = P[1].clone().sub(P[0]).cross(P[2].clone().sub(P[0])).normalize();
    for (const i of [0, 1, 2, 0, 2, 3]) { B.pos.push(P[i].x, P[i].y, P[i].z); B.nor.push(N.x, N.y, N.z); B.col.push(...k); }
    return this;
  }
  blob(x, z, w, d) { // soft contact shadow on the floor
    const P = [[x - w / 2, .012, z + d / 2], [x + w / 2, .012, z + d / 2], [x + w / 2, .012, z - d / 2], [x - w / 2, .012, z - d / 2]].map(u => new THREE.Vector3(...u).applyMatrix4(this.m));
    const U = [[0, 0], [1, 0], [1, 1], [0, 1]];
    for (const i of [0, 1, 2, 0, 2, 3]) { this.blobs.pos.push(P[i].x, P[i].y, P[i].z); this.blobs.nor.push(0, 1, 0); this.blobs.col.push(0, 0, 0); this.blobUv.push(...U[i]); }
    return this;
  }
  screen(x, y, z, w, h, c, o) { // glowing display facing +z (before rotation)
    o = o || {}; q.setFromEuler(e.set(o.rx || 0, o.ry || 0, 0)); local.compose(p.set(x, y + h / 2, z), q, s3.set(1, 1, 1)); full.multiplyMatrices(this.m, local);
    const P = [[-w / 2, -h / 2, 0], [w / 2, -h / 2, 0], [w / 2, h / 2, 0], [-w / 2, h / 2, 0]].map(u => new THREE.Vector3(...u).applyMatrix4(full));
    const U = [[0, 0], [1, 0], [1, 1], [0, 1]], k = rgb(c), seed = o.seed ?? Math.floor(this.r() * 900);
    for (const i of [0, 1, 2, 0, 2, 3]) { this.scr.pos.push(P[i].x, P[i].y, P[i].z); this.scr.nor.push(0, 0, 1); this.scr.col.push(...k); this.scrUv.push(...U[i]); this.scrSeed.push(seed); }
    return this;
  }
  // A place a resident can use. Position and facing are stored in room space.
  spot(kind, x, z, face, o) {
    const a = new THREE.Vector3(x, (o && o.y) || 0, z).applyMatrix4(this.m), b = new THREE.Vector3(x + Math.sin(face), (o && o.y) || 0, z + Math.cos(face)).applyMatrix4(this.m);
    this.spots.push({ kind, x: a.x, y: a.y, z: a.z, face: Math.atan2(b.x - a.x, b.z - a.z), sit: (o && o.sit) || 0, busy: null }); return this;
  }
  // A wall in the xy plane with rectangular holes [x0,x1,y0,y1].
  wall(x0, x1, y0, y1, z, th, holes, c, o) {
    const hs = [...holes].sort((a, b) => a[0] - b[0]); let x = x0;
    const put = (a, b, c0, c1) => { if (b - a > .002 && c1 - c0 > .002) this.box((a + b) / 2, c0, z, b - a, c1 - c0, th, c, o); };
    for (const [a, b, lo, hi] of hs) { put(x, a, y0, y1); put(a, b, y0, lo); put(a, b, hi, y1); x = b; }
    put(x, x1, y0, y1); return this;
  }
  frustum(x0, x1, z0, z1, y, h, ix, iz, c, top) { // hipped roof section
    const a = [x0, y, z1], b = [x1, y, z1], d = [x1, y, z0], f = [x0, y, z0], A = [x0 + ix, y + h, z1 - iz], B = [x1 - ix, y + h, z1 - iz], C = [x1 - ix, y + h, z0 + iz], F = [x0 + ix, y + h, z0 + iz];
    this.quad(a, b, B, A, c).quad(b, d, C, B, shade(c, -.06)).quad(d, f, F, C, c).quad(f, a, A, F, shade(c, -.06)).quad(A, B, C, F, top ?? shade(c, .1)); return this;
  }
}
