// The furniture catalogue. Every piece is a function (k, options) drawn in its own frame:
// origin on the floor at the middle of its back edge, back towards -z, front towards +z.
import { shade } from './kit.js';

export const WOODS = [0x9c6b3f, 0xb98352, 0x6f4527, 0xcaa06c, 0x84552f];
const METAL = 0x9aa3ad, DARK = 0x262b36, WHITE = 0xf4f2ec, BRASS = 0xd6a645, STEEL = 0xc9ced4;
const SPINES = [0xc8452f, 0x2f5fa8, 0xe2b13c, 0x2f7d5b, 0xede4d0, 0x7a3b63, 0x1f2a48, 0xd97b52, 0x5c94b8, 0x8a8f3c];
const PI = Math.PI;

export function legs(k, w, d, h, c, t = .06, z0 = 0) {
  for (const x of [-1, 1]) for (const z of [0, 1]) k.box(x * (w / 2 - t), 0, z0 + t + z * (d - 2 * t), t, h, t, c);
}
export function books(k, x0, x1, y, z, hmax, depth = .2) { // fills a shelf with spines
  const r = k.r; let x = x0;
  while (x < x1 - .05) {
    if (r.chance(.07)) { const g = r.range(.08, .2); if (r.chance(.6) && x + g < x1) trinket(k, x + g / 2, y, z, hmax); x += g; continue; }
    const w = r.range(.028, .07), h = hmax * r.range(.62, .95); if (x + w > x1) break;
    k.box(x + w / 2, y, z, w * .93, h, depth * r.range(.8, 1), r.pick(SPINES), r.chance(.05) ? { rz: .12 } : null); x += w;
  }
}
export function trinket(k, x, y, z, hmax = .3) {
  const r = k.r, c = r.pick(SPINES), t = r.int(0, 4), s = Math.min(.09, hmax * .3);
  if (t === 0) k.ball(x, y + s * .9, z, s * .8, c).cyl(x, y, z, s * .5, s * .3, DARK);
  else if (t === 1) k.cyl(x, y, z, s * .45, s * 2, c, { top: .55 });
  else if (t === 2) k.box(x, y, z, s * 1.2, s * 1.2, s * 1.2, c, { ry: .5 });
  else if (t === 3) { k.cyl(x, y, z, s * .5, s, 0xb5613c, { top: 1.2 }); k.ball(x, y + s * 1.5, z, s * .8, 0x4b8f4a, { seg: 6 }); }
  else k.cyl(x, y, z, s * .7, .02, BRASS).tor(x, y + s, z, s * .7, .012, BRASS);
}
export function monitor(k, x, y, z, w, h, glow, ry = 0) {
  k.at(x, y, z, ry, () => {
    k.box(0, 0, 0, w * .35, .015, .16, DARK).box(0, 0, -.03, .04, .16, .03, DARK);
    k.box(0, .12, 0, w, h, .035, DARK).screen(0, .135, .02, w - .03, h - .03, glow);
  });
}
export function mug(k, x, y, z, c) { k.cyl(x, y, z, .035, .08, c).tor(x + .042, y + .042, z, .022, .007, c, { seg: 8 }); }
export function deskLamp(k, x, y, z, c, ry = 0) {
  k.at(x, y, z, ry, () => { k.cyl(0, 0, 0, .07, .02, c).box(0, .19, -.03, .015, .36, .015, METAL, { c: 1, rx: -.2 }).box(0, .42, .06, .015, .26, .015, METAL, { c: 1, rx: 1.1 }).cyl(0, .43, .17, .085, .1, c, { top: .35 }).ball(0, .43, .17, .04, 0xffe0a0, { g: 1, seg: 6 }); });
}
export function chair(k, x, z, ry, c) { // office chair, sitter faces its own -z when ry=0
  k.at(x, 0, z, ry, () => {
    k.blob(0, 0, .75, .75); for (let i = 0; i < 5; i++) k.box(Math.sin(i * 1.257) * .13, .05, Math.cos(i * 1.257) * .13, .04, .03, .27, DARK, { ry: i * 1.257 }).ball(Math.sin(i * 1.257) * .25, .03, Math.cos(i * 1.257) * .25, .03, DARK, { seg: 6 });
    k.cyl(0, .07, 0, .025, .33, METAL).soft(0, .38, 0, .46, .09, .46, c).box(0, .45, .22, .05, .22, .03, DARK).soft(0, .58, .23, .42, .46, .08, c);
  });
}
export function stool(k, x, z, c, h = .62) { k.blob(x, z, .5, .5); k.cyl(x, h - .05, z, .17, .05, c); for (let i = 0; i < 4; i++) { const a = i * PI / 2 + .78; k.cyl(x + Math.cos(a) * .12, 0, z + Math.sin(a) * .12, .014, h - .05, METAL, { seg: 6 }); } k.tor(x, h * .35, z, .13, .01, METAL, { rx: PI / 2 }); }
export function woodChair(k, x, z, ry, c) {
  k.at(x, 0, z, ry, () => { k.blob(0, 0, .55, .55); for (const a of [-1, 1]) { k.box(a * .18, 0, -.17, .035, .42, .035, c).box(a * .18, 0, .18, .035, .92, .035, c); } k.box(0, .42, 0, .42, .04, .42, shade(c, .12)); for (const y of [.58, .72, .86]) k.box(0, y, .18, .34, .05, .02, c); });
}

export function desk(k, o = {}) {
  const r = k.r, wood = o.wood || r.pick(WOODS), a = o.accent || 0x4aa3ff, w = o.w || 1.7, d = .78, T = .74;
  k.blob(0, d / 2, w + .35, d + .4);
  k.box(0, T - .05, d / 2, w, .05, d, wood);
  // drawer pedestal one side, legs the other
  const s = r.chance(.5) ? 1 : -1;
  k.box(s * (w / 2 - .24), .06, d / 2, .42, T - .11, d - .08, shade(wood, -.12));
  for (let i = 0; i < 3; i++) k.box(s * (w / 2 - .24), .1 + i * .19, d - .035, .37, .16, .02, shade(wood, .1)).box(s * (w / 2 - .24), .17 + i * .19, d - .015, .1, .015, .02, BRASS);
  for (const z of [.06, d - .06]) k.box(-s * (w / 2 - .05), 0, z, .05, T - .05, .05, DARK);
  k.box(0, T - .3, .04, w - .5, .2, .02, shade(wood, -.2));
  // screens
  const n = o.screens || r.int(1, 3);
  if (n === 1) monitor(k, 0, T, .2, .78, .42, a); else if (n === 2) { monitor(k, -.32, T, .2, .6, .36, a, .16); monitor(k, .32, T, .2, .6, .36, a, -.16); }
  else { monitor(k, 0, T, .17, .56, .34, a); monitor(k, -.55, T, .25, .5, .32, a, .42); monitor(k, .55, T, .25, .5, .32, a, -.42); }
  k.box(0, T, .5, .44, .02, .15, 0x3a4150).box(0, T + .02, .5, .41, .008, .12, shade(a, .55));
  for (let i = 0; i < 4; i++) k.box(0, T + .028, .455 + i * .028, .39, .005, .004, 0x3a4150);
  k.box(.33, T, .52, .2, .004, .2, shade(a, -.4)).ball(.33, T + .012, .52, .03, WHITE, { sy: .6, sz: 1.5, seg: 8 });
  mug(k, -.36, T, .56, r.pick(SPINES));
  deskLamp(k, -s * (w / 2 - .16), T, .18, r.pick([0xe0523a, BRASS, 0x2f5fa8, WHITE]), s * .6);
  for (let i = 0; i < r.int(1, 5); i++) k.box(s * (w / 2 - .22) + r.range(-.02, .02), T + i * .012, .52, .21, .012, .29, i % 2 ? WHITE : 0xe9e3d3, { ry: r.range(-.2, .2) });
  if (r.chance(.6)) { k.cyl(s * (w / 2 - .12), T, .16, .04, .1, r.pick(SPINES)); for (let i = 0; i < 4; i++) k.cyl(s * (w / 2 - .12) + r.range(-.02, .02), T + .05, .16 + r.range(-.02, .02), .005, .14, r.pick(SPINES), { seg: 5, rz: r.range(-.2, .2) }); }
  if (r.chance(.5)) { k.cyl(-s * .48, T, .16, .05, .07, 0xb5613c, { top: 1.2 }); for (let i = 0; i < 5; i++) k.ball(-s * .48 + r.range(-.04, .04), T + .1 + r() * .05, .16 + r.range(-.04, .04), .035, 0x5b9c55, { seg: 6 }); }
  if (r.chance(.75)) { // tower with lit fan
    k.box(-s * (w / 2 - .3), 0, .32, .2, .44, .42, DARK).tor(-s * (w / 2 - .3), .3, .535, .06, .009, a, { g: 1 }).tor(-s * (w / 2 - .3), .14, .535, .06, .009, a, { g: 1 }).box(-s * (w / 2 - .3), .4, .535, .02, .008, .006, 0x9cffb0, { g: 1 });
  }
  k.cyl(s * .1, .1, .06, .008, .5, DARK, { seg: 5 });
  chair(k, 0, 1.02, 0, o.chair || shade(a, -.35));
  k.spot('desk', 0, 1.0, PI, { sit: .42 });
}

export function bookshelf(k, o = {}) {
  const r = k.r, c = o.wood || r.pick(WOODS), w = o.w || 1.6, h = o.h || 2.3, d = .32, n = Math.round(h / .39);
  k.blob(0, d / 2, w + .25, d + .35); k.box(0, 0, .015, w, h, .03, shade(c, -.3));
  for (const x of [-1, 1]) k.box(x * (w / 2 - .02), 0, d / 2, .04, h, d, c);
  const bays = w > 1.3 ? 2 : 1; if (bays === 2) k.box(0, 0, d / 2, .03, h, d - .02, c);
  k.box(0, h, d / 2 + .01, w + .06, .05, d + .05, shade(c, .08));
  for (let i = 0; i < n; i++) {
    const y = .06 + i * (h - .06) / n, gap = (h - .06) / n - .04; k.box(0, y - .03, d / 2, w - .04, .03, d - .02, c);
    for (let b = 0; b < bays; b++) { const x0 = -w / 2 + .05 + b * (w / bays), x1 = x0 + w / bays - .1;
      if (i === 0 && r.chance(.5)) { k.box((x0 + x1) / 2, y, d / 2 + .01, x1 - x0, gap, d - .04, shade(c, .1)).ball((x0 + x1) / 2, y + gap / 2, d, .02, BRASS, { seg: 6 }); continue; }
      books(k, x0, x1, y, d * .52, gap, .22); }
  }
  for (let i = 0; i < r.int(1, 3); i++) trinket(k, r.range(-w / 2 + .15, w / 2 - .15), h + .05, d / 2, .4);
  if (!o.quiet) k.spot('shelf', 0, d + .5, PI);
}

export function workbench(k, o = {}) {
  const r = k.r, w = o.w || 2.2, d = .75, T = .86, c = o.wood || 0xc79a62, a = o.accent || 0x4aa3ff;
  k.blob(0, d / 2, w + .3, d + .4); k.box(0, T - .09, d / 2, w, .09, d, c).box(0, .24, d / 2, w - .16, .04, d - .1, shade(c, -.15));
  for (const x of [-1, 1]) for (const z of [.07, d - .07]) k.box(x * (w / 2 - .08), 0, z, .1, T - .09, .1, 0x3b5b73);
  k.box(w / 2 - .45, T - .27, d - .2, .62, .16, .34, 0xc8452f).box(w / 2 - .45, T - .2, d - .02, .16, .02, .02, STEEL);
  // under-shelf clutter
  for (let i = 0; i < 4; i++) k.box(-w / 2 + .3 + i * .42, .28, d / 2 + r.range(-.08, .08), r.range(.24, .36), r.range(.14, .3), .34, r.pick([0x8c6a45, 0x3b6ea5, 0xd6a645, 0x5a6472]));
  // vise
  k.at(-w / 2 + .2, T, d - .16, 0, () => k.box(0, 0, 0, .13, .1, .12, 0x35608c).box(0, .06, .02, .17, .06, .04, 0x35608c).box(0, .06, .13, .17, .06, .04, 0x35608c).cyl(0, .05, .14, .012, .2, STEEL, { c: 1, rx: PI / 2 }).cyl(0, .05, .24, .008, .16, STEEL, { c: 1, rz: PI / 2 }));
  // breadboard with jumpers and a lit LED
  k.box(-.25, T, .45, .3, .025, .19, WHITE); for (const z of [.375, .525]) k.box(-.25, T + .026, z, .28, .002, .006, 0xc8452f);
  for (let i = 0; i < 6; i++) k.tor(-.36 + i * .045, T + .026, .45 + r.range(-.04, .04), .025, .004, r.pick([0xe0452f, 0x2f6fd0, 0xf0c030, 0x2f9d5b]), { arc: PI, seg: 8, ry: r.range(0, 3) });
  k.box(-.2, T + .027, .47, .07, .015, .04, 0x20242c).ball(-.31, T + .06, .41, .014, 0xff5040, { g: 1, seg: 6 }).ball(-.14, T + .06, .42, .014, 0x60ff90, { g: 1, seg: 6 });
  // soldering station
  k.box(.2, T, .22, .16, .13, .18, 0x2f3b4c).box(.2, T + .08, .313, .1, .03, .004, 0xff9a3d, { g: 1 }).cyl(.36, T, .26, .04, .03, DARK).cyl(.36, T + .1, .27, .012, .2, 0x3f7fc0, { c: 1, rx: .5, seg: 6 });
  // oscilloscope or laptop
  if (r.chance(.5)) { k.box(.72, T, .24, .4, .24, .2, 0xdfe3e6).screen(.66, T + .05, .345, .23, .16, 0x59ff9c); for (let i = 0; i < 4; i++) k.cyl(.83, T + .05 + i * .045, .345, .014, .02, DARK, { c: 1, rx: PI / 2, seg: 8 }); }
  else { k.box(.72, T, .42, .36, .015, .24, 0x8a929c).box(.72, T + .12, .275, .36, .24, .012, 0x8a929c, { c: 1, rx: -.2 }).screen(.72, T + .015, .287, .33, .2, a, { rx: -.2 }); }
  // pegboard
  k.box(0, 1.2, .02, w - .1, .95, .03, o.peg || 0xe9d9b8); for (let i = 0; i < 9; i++) k.box(0, 1.27 + i * .1, .036, w - .2, .006, .001, shade(o.peg || 0xe9d9b8, -.12));
  let x = -w / 2 + .18;
  while (x < w / 2 - .2) { tool(k, x, r.range(1.55, 1.9), .06); x += r.range(.16, .25); }
  // parts bins
  for (let j = 0; j < 2; j++) for (let i = 0; i < Math.floor((w - .3) / .19); i++) k.box(-w / 2 + .22 + i * .19, 1.22 + j * .12, .1, .16, .08, .13, [0x3b6ea5, 0xc8452f, 0xd6a645, 0x2f7d5b][(i + j) % 4]);
  k.box(0, 2.18, .22, w * .6, .04, .1, METAL).box(0, 2.17, .22, w * .56, .012, .06, 0xfff0d0, { g: 1 });
  k.spot('bench', -.1, d + .42, PI);
}
export function tool(k, x, y, z) {
  const r = k.r, t = r.int(0, 5), c = r.pick([0xc8452f, 0xd6a645, 0x2f5fa8, 0x20242c]);
  if (t === 0) k.box(x, y - .14, z, .03, .26, .025, 0xa9743f).box(x, y + .1, z, .15, .05, .045, 0x4b535e);                    // hammer
  else if (t === 1) k.box(x, y - .12, z, .028, .22, .015, STEEL).tor(x, y + .13, z, .032, .012, STEEL, { arc: 4.6, rz: 2.3, seg: 10 }); // wrench
  else if (t === 2) k.cyl(x, y - .02, z, .018, .13, c, { seg: 8 }).cyl(x, y - .16, z, .006, .15, STEEL, { seg: 6 });                 // screwdriver
  else if (t === 3) { k.box(x - .018, y - .12, z, .016, .17, .02, c, { rz: -.12 }).box(x + .018, y - .12, z, .016, .17, .02, c, { rz: .12 }).box(x, y + .05, z, .03, .08, .02, STEEL); } // pliers
  else if (t === 4) k.tor(x, y, z, .075, .018, c).tor(x, y, z + .015, .058, .014, shade(c, .2));                                   // cable coil
  else k.box(x, y + .06, z, .05, .09, .03, 0xa9743f).box(x, y - .16, z, .045, .24, .006, STEEL);                                  // saw
}

export function sofa(k, o = {}) {
  const c = o.c || k.r.pick([0xc8553d, 0x2f6f8f, 0xd9a441, 0x5d4a7e, 0x47724c]), w = o.w || 2.1;
  k.blob(0, .45, w + .4, 1.2); k.box(0, .08, .43, w, .2, .8, shade(c, -.2)); for (const x of [-1, 1]) for (const z of [.1, .76]) k.cyl(x * (w / 2 - .1), 0, z, .025, .09, 0x6f4527, { seg: 6 });
  const n = w > 1.5 ? 3 : 1, cw = (w - .4) / n;
  for (let i = 0; i < n; i++) { const x = -w / 2 + .2 + cw * (i + .5); k.soft(x, .26, .48, cw * .97, .18, .66, c).soft(x, .42, .17, cw * .97, .46, .22, shade(c, .07), { rx: -.12 }); }
  for (const x of [-1, 1]) k.soft(x * (w / 2 - .1), .1, .43, .22, .5, .84, shade(c, -.06));
  if (n > 1) k.soft(-w / 2 + .42, .45, .42, .34, .34, .12, k.r.pick(SPINES), { rx: -.35, rz: .2 }).soft(w / 2 - .44, .45, .42, .32, .32, .12, k.r.pick(SPINES), { rx: -.35, rz: -.15 });
  for (let i = 0; i < n; i += n > 1 ? 2 : 1) k.spot('sofa', -w / 2 + .2 + cw * (i + .5), .55, 0, { sit: .4 });
}
export const armchair = (k, o = {}) => sofa(k, { w: .95, ...o });
export function coffeeTable(k, x, z, w = 1.1, d = .6) {
  const c = k.r.pick(WOODS); k.at(x, 0, z, 0, () => { k.blob(0, 0, w + .2, d + .25); k.box(0, .34, 0, w, .05, d, c).box(0, .14, 0, w - .14, .025, d - .12, shade(c, -.15)); legs(k, w, d, .34, shade(c, -.2), .05, -d / 2);
    mug(k, -w * .3, .39, .08, k.r.pick(SPINES)); mug(k, w * .32, .39, -.1, k.r.pick(SPINES)); for (let i = 0; i < 3; i++) k.box(0, .39 + i * .018, 0, .26, .018, .19, k.r.pick(SPINES), { ry: k.r.range(-.4, .4) }); });
}
export function rug(k, x, z, w, d, c) { k.box(x, .002, z, w, .012, d, c).box(x, .003, z, w - .16, .013, d - .16, shade(c, .35)).box(x, .004, z, w - .26, .014, d - .26, c); for (let i = -2; i <= 2; i++) k.box(x + i * w * .15, .005, z, .12, .015, .12, shade(c, .4), { ry: PI / 4 }); }
export function roundRug(k, x, z, r, c) { k.cyl(x, .002, z, r, .012, c, { seg: 32 }).cyl(x, .003, z, r * .82, .013, shade(c, .4), { seg: 32 }).cyl(x, .004, z, r * .7, .014, c, { seg: 32 }).cyl(x, .005, z, r * .3, .015, shade(c, .4), { seg: 24 }); }
export function floorLamp(k, x, z, c) { k.blob(x, z, .4, .4); k.cyl(x, 0, z, .14, .03, DARK).cyl(x, .03, z, .013, 1.45, BRASS, { seg: 6 }).cyl(x, 1.42, z, .2, .26, c || 0xf3dfb4, { top: .62, open: 1 }).cyl(x, 1.43, z, .18, .24, 0xffdfa0, { top: .6, g: 1 }); }
export function plant(k, x, z, s = 1) {
  const r = k.r, t = r.int(0, 3), pot = r.pick([0xb5613c, WHITE, 0x2f5fa8, 0xd6a645]); k.blob(x, z, .6 * s, .6 * s); k.cyl(x, 0, z, .13 * s, .28 * s, pot, { top: 1.35 }).cyl(x, .26 * s, z, .16 * s, .02, 0x4a3524);
  const y = .28 * s, L = [0x3f7f47, 0x5a9e4f, 0x2f6b46, 0x7ab35a];
  if (t === 0) for (let i = 0; i < 11; i++) { const a = i * 2.4, h = r.range(.4, .85) * s; k.box(x + Math.cos(a) * .07 * s, y + h / 2, z + Math.sin(a) * .07 * s, .05 * s, h, .012, r.pick(L), { c: 1, ry: -a, rz: r.range(-.35, .35), rx: .15 }); }
  else if (t === 1) { k.cyl(x, y, z, .025 * s, .7 * s, 0x7a5636, { seg: 6 }); for (let i = 0; i < 9; i++) k.ball(x + r.range(-.2, .2) * s, y + r.range(.6, 1.05) * s, z + r.range(-.2, .2) * s, r.range(.12, .2) * s, r.pick(L), { seg: 7 }); }
  else if (t === 2) for (let i = 0; i < 9; i++) { const a = i * 2.4, u = r.range(.25, .6) * s, R = r.range(.12, .28) * s; k.cyl(x + Math.cos(a) * R * .5, y + u / 2, z + Math.sin(a) * R * .5, .008, u * 1.08, L[2], { c: 1, rz: -Math.cos(a) * R / u, rx: Math.sin(a) * R / u, seg: 5 }).ball(x + Math.cos(a) * R, y + u, z + Math.sin(a) * R, .13 * s, r.pick(L), { sy: .25, seg: 8 }); }
  else { for (let i = 0; i < 3; i++) k.cyl(x + (i - 1) * .1 * s, y, z + (i % 2) * .06, .06 * s, r.range(.3, .7) * s, L[i], { seg: 8 }).ball(x + (i - 1) * .1 * s, y + .5 * s, z + (i % 2) * .06, .035, 0xe86f8f, { seg: 5 }); }
}
export function art(k, x, y, z, w, h) { // invented abstract prints
  const r = k.r, bg = r.pick([0xf2ead8, 0x203a72, 0xe9b44c, 0xd95f43, 0xdfe7ea]), P = SPINES;
  k.box(x, y, z, w, h, .035, r.pick([DARK, BRASS, 0x6f4527, WHITE])).box(x, y + .03, z + .004, w - .06, h - .06, .034, bg);
  const t = r.int(0, 2), cx = x, cy = y + h / 2, zz = z + .024;
  if (t === 0) for (let i = 0; i < 3; i++) k.cyl(cx + r.range(-.2, .2) * w, cy + r.range(-.2, .2) * h, zz, Math.min(w, h) * r.range(.12, .24), .004 + i * .002, r.pick(P), { c: 1, rx: PI / 2, seg: 20 });
  else if (t === 1) for (let i = 0; i < 4; i++) k.box(cx, y + h * (.18 + i * .17), zz, w * r.range(.4, .75), h * .09, .005, r.pick(P));
  else for (let i = 0; i < 5; i++) k.box(cx + r.range(-.25, .25) * w, cy + r.range(-.25, .25) * h, zz, w * r.range(.08, .3), h * r.range(.08, .3), .004 + i * .001, r.pick(P));
}
export function corkboard(k, x, y, z, w = 1, h = .7) { const r = k.r; k.box(x, y, z, w, h, .03, 0x8a5a34).box(x, y + .03, z + .004, w - .06, h - .06, .03, 0xc99a63); for (let i = 0; i < 9; i++) { const px = x + r.range(-.4, .4) * w, py = y + r.range(.18, .75) * h; k.box(px, py, z + .022 + i * .0006, .13, .12, .003, r.pick([0xfff3a8, 0xffc4b0, 0xbfe3ff, WHITE]), { rz: r.range(-.15, .15) }).ball(px, py + .11, z + .03, .01, 0xd0402f, { seg: 5 }); } }
export function clock(k, x, y, z, R = .17) { k.cyl(x, y, z, R, .04, DARK, { c: 1, rx: PI / 2, seg: 24 }).cyl(x, y, z + .012, R * .88, .03, WHITE, { c: 1, rx: PI / 2, seg: 24 }).box(x, y + R * .28, z + .03, .014, R * .56, .005, DARK, { c: 1 }).box(x + R * .2, y, z + .03, R * .42, .014, .005, DARK, { c: 1 }).ball(x, y, z + .03, .014, 0xd0402f, { seg: 6 }); }
export function radiator(k, x, z, w = 1) { for (let i = 0; i < w / .1; i++) k.soft(x - w / 2 + .05 + i * .1, .1, z + .08, .08, .55, .12, 0xf0ede4); k.cyl(x, .16, z + .08, .015, w, 0xf0ede4, { c: 1, rz: PI / 2, seg: 6 }); }
export function curtains(k, x, z, c) { for (const s of [-1, 1]) for (let i = 0; i < 4; i++) k.cyl(x + s * (.6 + i * .065), .5, z + .06 + (i % 2) * .03, .04, 2.25, i % 2 ? c : shade(c, -.1), { seg: 7 }); k.cyl(x, 2.77, z + .07, .015, 1.85, BRASS, { c: 1, rz: PI / 2, seg: 6 }).ball(x - .93, 2.77, z + .07, .03, BRASS, { seg: 6 }).ball(x + .93, 2.77, z + .07, .03, BRASS, { seg: 6 }); }
export function filing(k, c = 0x6b7f8c) { k.blob(0, .28, .65, .75); k.box(0, 0, .28, .46, 1.05, .56, c); for (let i = 0; i < 3; i++) k.box(0, .04 + i * .34, .565, .42, .3, .015, shade(c, .12)).box(0, .22 + i * .34, .58, .13, .02, .02, STEEL).box(0, .27 + i * .34, .575, .1, .04, .005, WHITE); trinket(k, .1, 1.05, .25, .4); for (let i = 0; i < 3; i++) k.box(-.08, 1.05 + i * .03, .3, .24, .03, .3, k.r.pick(SPINES), { ry: k.r.range(-.1, .1) }); }

export function chargingBed(k, o = {}) { // an alcove bed for something that sleeps by plugging in
  const a = o.accent || 0x4aa3ff, c = o.wood || k.r.pick(WOODS);
  k.blob(0, 1, 1.35, 2.3); k.box(0, .1, 1, 1.05, .22, 2, c); k.box(0, .1, .04, 1.1, .85, .08, shade(c, -.1)).box(0, .1, 1.98, 1.1, .45, .06, shade(c, -.1));
  k.soft(0, .3, 1, .98, .2, 1.86, WHITE).soft(0, .42, 1.3, 1.02, .13, 1.24, shade(a, -.1)).soft(0, .46, .34, .66, .15, .38, WHITE);
  k.box(0, .72, .09, .4, .1, .03, DARK).box(0, .75, .108, .3, .035, .004, a, { g: 1 }).tor(.44, .74, .1, .05, .01, DARK);
  k.spot('bed', .95, .95, -PI / 2);
}
export function wardrobe(k, o = {}) { const c = o.wood || k.r.pick(WOODS); k.blob(0, .3, 1.4, .85); k.box(0, .08, .28, 1.15, 2.1, .56, c).box(0, 0, .28, 1.2, .08, .58, shade(c, -.25)).box(0, 2.18, .29, 1.25, .07, .64, shade(c, .1)); for (const s of [-1, 1]) k.box(s * .28, .16, .565, .5, 1.94, .02, shade(c, .1)).box(s * .28, .26, .58, .34, .8, .012, c).box(s * .28, 1.2, .58, .34, .78, .012, c).ball(s * .06, 1.12, .6, .022, BRASS, { seg: 6 }); k.box(-.2, 2.25, .28, .5, .22, .36, 0x8c5a3a).box(-.2, 2.33, .465, .1, .03, .01, BRASS); }

/* kitchen */
export function counter(k, w, o = {}) {
  const c = o.c || 0x2f6f73, T = .9; k.blob(0, .33, w + .2, .95); k.box(0, .08, .3, w, T - .12, .58, c).box(0, 0, .27, w, .08, .5, DARK).box(0, T - .04, .315, w + .02, .04, .64, o.top || 0xefe9dc);
  const n = Math.max(1, Math.round(w / .55)), u = w / n; for (let i = 0; i < n; i++) { const x = -w / 2 + u * (i + .5); k.box(x, .14, .595, u - .04, .5, .02, shade(c, .1)).box(x, .67, .595, u - .04, .15, .02, shade(c, .1)).box(x, .6, .612, .12, .015, .015, BRASS).box(x, .74, .612, .12, .015, .015, BRASS); }
}
export function stove(k) { k.blob(0, .33, .95, .95); k.box(0, 0, .31, .78, .9, .62, STEEL).box(0, .9, .31, .78, .02, .62, DARK).box(0, .14, .625, .64, .44, .02, DARK).box(0, .24, .637, .5, .24, .004, 0xffa040, { g: 1 }).cyl(0, .64, .66, .012, .6, STEEL, { c: 1, rz: PI / 2, seg: 6 }); for (let i = 0; i < 5; i++) k.cyl(-.26 + i * .13, .76, .635, .025, .03, DARK, { c: 1, rx: PI / 2 }); for (const x of [-.18, .18]) for (const z of [.17, .45]) k.tor(x, .93, z, .09, .012, 0x555b66, { rx: PI / 2 }); k.cyl(-.18, .94, .45, .12, .15, 0xc8452f).cyl(-.18, 1.09, .45, .125, .015, 0xe2705c).ball(-.18, 1.12, .45, .018, DARK, { seg: 6 }).cyl(.18, .94, .17, .13, .05, DARK, { top: 1.1 }).box(.18, .96, .4, .03, .02, .24, DARK).cyl(.18, .94, .45, .07, .09, STEEL, { top: .8 }); k.box(0, 1.75, .25, .8, .12, .5, STEEL).box(0, 1.87, .15, .3, 1.1, .3, STEEL).box(0, 1.745, .25, .4, .01, .2, 0xffe6b0, { g: 1 }); }
export function sinkCounter(k, w, o) { counter(k, w, o); k.box(0, .87, .33, .56, .035, .38, 0x8d959e).box(0, .875, .33, .5, .034, .32, 0x5b626b).cyl(0, .9, .1, .018, .28, STEEL, { seg: 8 }).tor(0, 1.18, .17, .07, .014, STEEL, { arc: PI, ry: PI / 2, seg: 10 }).cyl(-.12, .9, .1, .02, .05, STEEL).cyl(.12, .9, .1, .02, .05, STEEL); for (let i = 0; i < 5; i++) k.cyl(w / 2 - .3 + i * .04, .99, .3, .1, .008, WHITE, { c: 1, rz: PI / 2 - .1, seg: 16 }); k.box(w / 2 - .22, .9, .3, .3, .02, .3, STEEL).cyl(-w / 2 + .12, .9, .15, .03, .14, 0x4aa36a, { top: .6 }); k.spot('sink', 0, 1.02, PI); }
export function fridge(k, c = 0xe8d9b0) { k.blob(0, .36, 1, 1); k.soft(0, .05, .36, .82, 1.95, .7, c).box(0, 1.28, .715, .76, .015, .01, shade(c, -.35)).box(-.32, 1.42, .73, .03, .3, .03, STEEL).box(-.32, .75, .73, .03, .4, .03, STEEL).box(0, 0, .36, .7, .06, .6, DARK); for (let i = 0; i < 4; i++) k.box(k.r.range(-.15, .28), k.r.range(1.4, 1.75), .716, .11, .1, .006, k.r.pick([0xfff3a8, 0xffc4b0, 0xbfe3ff]), { rz: k.r.range(-.2, .2) }); k.spot('fridge', 0, 1.1, PI); }
export function wallShelf(k, x, y, w, fill = 'jars', c) { const r = k.r; c ||= r.pick(WOODS); k.box(x, y, .13, w, .035, .26, c); for (const s of [-1, 1]) k.box(x + s * (w / 2 - .12), y - .12, .08, .025, .12, .12, BRASS); let u = x - w / 2 + .08; while (u < x + w / 2 - .06) { if (fill === 'jars') { const h = r.range(.1, .2); k.cyl(u, y + .035, .13, .05, h, r.pick([0xd9a441, 0xb5613c, 0x7a9c4f, 0xe9dcc0, 0x8c4a2f])).cyl(u, y + .035 + h, .13, .052, .02, BRASS); u += .13; } else if (fill === 'plates') { k.cyl(u, y + .12, .1, .09, .012, r.pick([WHITE, 0x8fb7d9, 0xf0c9b0]), { c: 1, rx: PI / 2 - .15, seg: 16 }); u += .2; } else { k.cyl(u, y + .035, .13, .06, .18, r.pick(SPINES)).cyl(u, y + .2, .13, .062, .02, STEEL); u += .15; } } }
export function potRack(k, x, z, w = 1.4) { k.box(x, 2.25, z - .2, w, .03, .03, DARK).box(x, 2.25, z + .2, w, .03, .03, DARK); for (const s of [-1, 1]) k.box(x + s * w / 2, 2.25, z, .03, .03, .43, DARK).cyl(x + s * (w / 2 - .05), 2.27, z, .008, .9, DARK, { seg: 5 }); for (let i = 0; i < 6; i++) { const u = x - w / 2 + .14 + i * (w - .28) / 5, s = i % 2 ? .2 : -.2, R = k.r.range(.08, .13); k.box(u, 2.02, z + s, .015, .22, .012, DARK).cyl(u, 2.0 - R, z + s, R, .06, i % 3 ? 0xc77b45 : DARK, { c: 1, rx: PI / 2 }); } }
export function island(k, x, z, w = 1.7) { const r = k.r; k.at(x, 0, z, 0, () => { k.blob(0, 0, w + .3, 1.1); k.box(0, .06, 0, w - .1, .8, .62, 0xd9d2c0).box(0, .86, 0, w, .06, .82, 0xb98352); for (let i = 0; i < 3; i++) k.box(-w / 2 + .33 + i * (w - .4) / 2.6, .14, .315, .4, .6, .015, 0xefe9dc);
  k.cyl(.35, .92, 0, .17, .07, 0x5c94b8, { top: 1.35 }); for (let i = 0; i < 6; i++) k.ball(.35 + r.range(-.12, .12), 1.03 + r() * .05, r.range(-.12, .12), .06, r.pick([0xd0402f, 0xe9a23b, 0x7fae3e]), { seg: 8 });
  k.box(-.4, .92, .05, .42, .025, .28, 0xcaa06c).soft(-.45, .945, .05, .24, .1, .12, 0xc98a45).box(-.24, .945, .08, .2, .006, .025, STEEL, { ry: .3 });
  k.spot('cook', -.2, -.72, 0); k.spot('cook', .4, .75, PI); }); }
export function coffeeBar(k) { counter(k, 1.5, { c: 0x7a3b33, top: 0xcaa06c }); k.box(-.35, .9, .28, .46, .42, .38, 0xc8452f).box(-.35, .95, .42, .34, .16, .14, DARK).box(-.35, 1.32, .28, .5, .03, .4, STEEL).cyl(-.42, .97, .44, .03, .07, WHITE).cyl(-.28, .97, .44, .03, .07, WHITE).box(-.35, 1.2, .473, .2, .05, .005, 0xffb060, { g: 1 }); for (let i = 0; i < 6; i++) mug(k, .12 + (i % 3) * .13, .9 + Math.floor(i / 3) * .085, .2, k.r.pick(SPINES)); k.cyl(.58, .9, .3, .07, .26, 0x3a2416, { t: 0 }).cyl(.58, 1.16, .3, .075, .03, BRASS); k.spot('coffee', -.2, 1.05, PI); }

/* break room */
export function vending(k, a = 0xc8452f) { const r = k.r; k.blob(0, .4, 1.15, 1.1); k.box(0, .04, .38, .95, 1.95, .74, a).box(-.12, .5, .755, .6, 1.35, .01, 0x1c2230).box(-.12, 1.83, .76, .58, .015, .012, 0xfff0d0, { g: 1 }); for (let j = 0; j < 5; j++) { k.box(-.12, .55 + j * .25, .763, .58, .012, .012, STEEL); for (let i = 0; i < 5; i++) k.box(-.34 + i * .11, .565 + j * .25, .765, .075, .15, .012, r.pick(SPINES), { g: r.chance(.25) ? 1 : 0 }); } k.box(.32, 1.2, .757, .16, .24, .01, DARK).screen(.32, 1.32, .765, .12, .07, 0x59ff9c); k.box(-.12, .2, .757, .5, .18, .01, DARK); k.spot('vending', 0, 1.25, PI); }
export function foosball(k, x, z) { k.at(x, 0, z, 0, () => { k.blob(0, 0, 1.6, 1); k.box(0, .55, 0, 1.4, .3, .8, 0x7a4a2a).box(0, .76, 0, 1.26, .1, .66, 0x3f8f52).box(0, .861, 0, .012, .002, .66, WHITE); for (const s of [-1, 1]) for (const u of [-1, 1]) k.box(s * .6, 0, u * .32, .09, .56, .09, DARK); for (let i = 0; i < 6; i++) { const u = -.5 + i * .2, c = i % 2 ? 0xd0402f : 0x2f5fa8; k.cyl(u, .92, 0, .01, 1.15, STEEL, { c: 1, rx: PI / 2, seg: 6 }).cyl(u, .92, (i % 2 ? 1 : -1) * .56, .022, .1, DARK, { c: 1, rx: PI / 2 }); for (let j = -1; j <= 1; j++) k.box(u, .81, j * .2, .03, .13, .05, c).ball(u, .96, j * .2, .026, 0xf0c9a0, { seg: 6 }); } k.spot('foosball', 0, .85, PI); k.spot('foosball', 0, -.85, 0); }); }
export function arcade(k, a) { k.blob(0, .4, .9, 1); k.box(0, 0, .35, .66, .95, .68, a).box(0, .95, .2, .66, .85, .38, a).box(0, 1.8, .3, .66, .18, .56, shade(a, -.2)).box(0, 1.83, .585, .56, .12, .008, 0xffe070, { g: 1 }).screen(0, 1.08, .4, .52, .55, 0xff70c0, { rx: -.12 }).box(0, .93, .52, .66, .05, .3, DARK, { rx: .15 }).cyl(-.15, .97, .55, .01, .09, STEEL, { seg: 5 }).ball(-.15, 1.07, .55, .028, 0xd0402f, { seg: 8 }); for (let i = 0; i < 4; i++) k.cyl(.04 + (i % 2) * .09, .96, .5 + Math.floor(i / 2) * .08, .024, .025, [0x59ff9c, 0xffe070, 0x60b0ff, 0xff7060][i], { g: 1 }); k.spot('arcade', 0, 1.05, PI); }
export function cafeTable(k, x, z, c) { k.blob(x, z, 1.1, 1.1); k.cyl(x, .7, z, .42, .035, c || WHITE, { seg: 24 }).cyl(x, .04, z, .03, .66, DARK).cyl(x, 0, z, .24, .04, DARK, { top: .6, seg: 20 }); mug(k, x - .15, .735, z + .1, k.r.pick(SPINES)); mug(k, x + .16, .735, z - .06, k.r.pick(SPINES)); k.cyl(x, .735, z, .1, .012, WHITE).ball(x, .765, z, .045, 0xc98a45, { sy: .7 }); }

/* utility */
export function utilityShelf(k, w = 1.7) { const r = k.r; k.blob(0, .22, w + .2, .7); for (const x of [-1, 1]) for (const z of [.04, .42]) k.box(x * (w / 2 - .02), 0, z, .035, 2.1, .035, METAL); for (let j = 0; j < 5; j++) { const y = .12 + j * .46; k.box(0, y, .23, w, .03, .42, shade(METAL, .15)); let x = -w / 2 + .14; while (x < w / 2 - .1 && j < 4) { const t = r.int(0, 3), c = r.pick(SPINES); if (t === 0) { k.cyl(x, y + .03, .23, .085, .18, STEEL).cyl(x, y + .07, .23, .087, .1, c).tor(x, y + .21, .23, .07, .005, STEEL, { arc: PI, seg: 10 }); x += .2; } else if (t === 1) { k.cyl(x, y + .03, .2, .04, .24, c, { top: .7 }).box(x, y + .27, .22, .03, .04, .08, WHITE); x += .12; } else if (t === 2) { k.box(x + .08, y + .03, .23, .28, r.range(.16, .3), .34, 0xb58a5a).box(x + .08, y + .1, .403, .1, .06, .004, WHITE); x += .34; } else { for (let i = 0; i < 2; i++) k.cyl(x, y + .03 + i * .12, .23, .07, .11, WHITE).cyl(x, y + .032 + i * .12, .23, .025, .112, 0x8c6a45); x += .17; } } } k.spot('stores', 0, 1.0, PI); }
export function mopBucket(k, x, z) { k.blob(x, z, .5, .5); k.cyl(x, .05, z, .15, .28, 0xe9b93c, { top: 1.2 }).cyl(x, .28, z, .165, .01, 0x9cc7dd).cyl(x + .04, .7, z - .1, .012, 1.3, 0xb98352, { c: 1, rx: -.2, seg: 6 }); for (let i = 0; i < 7; i++) k.box(x + (i - 3) * .025, .12, z + .03, .02, .2, .03, WHITE, { rz: (i - 3) * .05 }); }
export function ladder(k, x, z, ry = 0, h = 1.9) { k.at(x, 0, z, ry, () => { for (const s of [-1, 1]) k.box(s * .2, h / 2, .1, .045, h, .035, 0xe9a23b, { c: 1, rx: -.1 }).box(s * .2, h / 2, -.32, .035, h, .03, 0x9a6a30, { c: 1, rx: .12 }); for (let i = 0; i < 6; i++) k.box(0, .25 + i * .29, .2 - i * .029, .4, .03, .09, 0xe9a23b); }); }
export function boiler(k) { k.blob(0, .35, .95, .95); k.cyl(0, .12, .35, .29, 1.45, WHITE, { seg: 20 }).ball(0, 1.57, .35, .29, WHITE, { sy: .35, seg: 20 }).cyl(0, .5, .35, .295, .03, BRASS, { seg: 20 }).cyl(0, 1.3, .35, .295, .03, BRASS, { seg: 20 }); for (const x of [-.12, .12]) k.cyl(x, 1.6, .35, .028, 1.5, 0xc77b45, { seg: 8 }); for (const a of [0, 2.1, 4.2]) k.cyl(Math.sin(a) * .2, 0, .35 + Math.cos(a) * .2, .025, .14, DARK, { seg: 6 }); k.cyl(0, .95, .645, .07, .02, DARK, { c: 1, rx: PI / 2 }).cyl(0, .95, .655, .058, .01, WHITE, { c: 1, rx: PI / 2 }).box(0, .97, .663, .006, .05, .003, 0xd0402f, { c: 1, rz: -.6 }).box(0, .24, .63, .16, .1, .04, DARK).box(0, .27, .652, .08, .03, .004, 0x60a8ff, { g: 1 }); }
export function washer(k, c = WHITE) { k.blob(0, .33, .85, .9); k.box(0, 0, .32, .64, .88, .62, c).box(0, .74, .635, .6, .1, .012, 0xd8dde2).tor(0, .4, .64, .19, .025, STEEL, { seg: 24 }).cyl(0, .4, .632, .18, .02, 0x2c4c66, { c: 1, rx: PI / 2, seg: 24 }).cyl(.2, .79, .645, .03, .02, DARK, { c: 1, rx: PI / 2 }).box(-.16, .775, .643, .12, .035, .004, 0x59ff9c, { g: 1 }); k.box(0, .88, .3, .42, .22, .3, 0xd9b98a).soft(0, 1.05, .3, .36, .1, .24, k.r.pick(SPINES)); k.spot('laundry', 0, 1.0, PI); }
export function fuseBox(k, x, y) { k.box(x, y, .06, .5, .65, .12, 0x7f8b95).box(x, y + .05, .125, .42, .55, .008, 0x5f6b75); for (let j = 0; j < 5; j++) for (const s of [-1, 1]) k.box(x + s * .09, y + .1 + j * .09, .133, .12, .06, .01, DARK).box(x + s * .12, y + .11 + j * .09, .14, .03, .04, .012, k.r.chance(.8) ? 0x59ff9c : 0xff5040, { g: 1 }); for (const s of [-.15, 0, .15]) k.cyl(x + s, y + .65, .06, .018, 3.1 - y - .65, METAL, { seg: 6 }); }

/* servers */
export function rack(k, a) { const r = k.r; k.blob(0, .45, .8, 1.15); k.box(0, 0, .42, .64, 2.1, .84, 0x1d222c); for (let j = 0; j < 17; j++) { const y = .1 + j * .115, t = r(); if (t < .12) continue; k.box(0, y, .845, .56, .1, .015, t < .3 ? 0x3a4250 : 0x2c323e); const n = r.int(3, 9); for (let i = 0; i < n; i++) k.box(-.24 + i * .035, y + .04, .856, .016, .016, .006, r.pick([a, a, 0x59ff9c, 0xffb040]), { g: 1 }); if (t > .75) for (let i = 0; i < 4; i++) k.box(.06 + i * .055, y + .02, .856, .04, .06, .006, 0x11151c); if (t > .55 && t < .7) k.tor(.16, y + .02, .87, .05, .006, r.pick([0x2f6fd0, 0xf0c030, 0xe0452f]), { arc: PI, rz: PI, seg: 8 }); } }
export function cableTray(k, z, y = 2.55) { k.box(0, y, z, 6.6, .02, .4, METAL).box(0, y, z - .2, 6.6, .08, .015, METAL).box(0, y, z + .2, 6.6, .08, .015, METAL); [0x2f6fd0, 0xf0c030, 0xe0452f, 0x2f9d5b].forEach((c, i) => k.cyl(0, y + .05, z - .12 + i * .08, .022, 6.6, c, { c: 1, rz: PI / 2, seg: 6 })); }
export function acUnit(k) { k.blob(0, .35, 1.1, .95); k.box(0, 0, .32, .9, 1.8, .64, 0xdfe3e6); for (let i = 0; i < 9; i++) k.box(0, .2 + i * .08, .645, .74, .03, .012, 0x9aa3ad); k.cyl(0, 1.35, .64, .28, .02, DARK, { c: 1, rx: PI / 2, seg: 24 }); for (let i = 0; i < 5; i++) k.box(Math.sin(i * 1.257) * .13, 1.35 + Math.cos(i * 1.257) * .13, .655, .07, .24, .008, METAL, { c: 1, rz: -i * 1.257 }); k.box(.3, 1.02, .646, .16, .06, .005, 0x60d0ff, { g: 1 }); }
export function crashCart(k, x, z, ry, a) { k.at(x, 0, z, ry, () => { k.blob(0, 0, .8, .7); for (const s of [-1, 1]) for (const u of [-1, 1]) k.box(s * .27, .06, u * .19, .03, .84, .03, METAL).ball(s * .27, .04, u * .19, .04, DARK, { seg: 6 }); k.box(0, .88, 0, .62, .03, .46, 0x3a4150).box(0, .35, 0, .6, .02, .42, METAL); monitor(k, 0, .91, -.08, .46, .3, a); k.box(0, .91, .14, .4, .015, .12, DARK).box(-.1, .37, 0, .3, .12, .3, 0x2f5fa8); k.spot('console', 0, .62, PI); }); }

/* library, meeting, dining, music, garden, workshop */
export function globe(k, x, z) { k.blob(x, z, .6, .6); k.cyl(x, 0, z, .2, .04, 0x6f4527).cyl(x, .04, z, .03, .55, 0x6f4527).tor(x, .86, z, .3, .014, BRASS, { ry: .4 }).ball(x, .86, z, .27, 0x4a86b8, { seg: 20 }); for (let i = 0; i < 7; i++) { const a = i * 1.9, b = k.r.range(-.7, .8); k.ball(x + Math.cos(a) * Math.cos(b) * .2, .86 + Math.sin(b) * .2, z + Math.sin(a) * Math.cos(b) * .2, .095, 0x8fae5a, { seg: 8 }); } }
export function readingTable(k, x, z, w = 2.3) { const c = 0x6f4527; k.at(x, 0, z, 0, () => { k.blob(0, 0, w + .3, 1.3); k.box(0, .71, 0, w, .05, .95, c).box(0, .76, 0, w - .2, .004, .75, 0x2f6b46); legs(k, w, .95, .71, shade(c, -.2), .08, -.475); for (const s of [-1, 1]) { k.cyl(s * w * .24, .76, 0, .08, .02, BRASS).cyl(s * w * .24, .78, 0, .012, .3, BRASS).cyl(s * w * .24, 1.08, 0, .06, .3, 0x2f8f5b, { c: 1, rz: PI / 2, seg: 14 }).cyl(s * w * .24, 1.035, 0, .035, .26, 0xffe6a8, { c: 1, rz: PI / 2, g: 1 }); }
  for (let i = 0; i < 4; i++) { const u = k.r.range(-w * .4, w * .4), v = k.r.pick([-.28, .28]); if (k.r.chance(.5)) k.box(u - .1, .765, v, .19, .015, .26, WHITE, { rz: .06 }).box(u + .1, .765, v, .19, .015, .26, WHITE, { rz: -.06 }); else for (let j = 0; j < 3; j++) k.box(u, .765 + j * .04, v, .22, .038, .3, k.r.pick(SPINES), { ry: k.r.range(-.3, .3) }); }
  for (const s of [-1, 1]) for (const u of [-1, 1]) { woodChair(k, s * w * .24, u * .78, u > 0 ? 0 : PI, 0x84552f); k.spot('read', s * w * .24, u * .74, u > 0 ? PI : 0, { sit: .4 }); } }); }
export function whiteboard(k, x, y, w = 2, h = 1.1) { const r = k.r; k.box(x, y, .03, w, h, .05, METAL).box(x, y + .03, .035, w - .06, h - .06, .05, 0xfbfcfd); const P = [0x2f6fd0, 0xd0402f, 0x2f9d5b, DARK]; let px = x - w * .34; for (let i = 0; i < 4; i++) { const py = y + h * (i % 2 ? .3 : .6); k.box(px, py, .063, w * .14, .012, .002, P[i]).box(px, py + .16, .063, w * .14, .012, .002, P[i]).box(px - w * .07, py + .08, .063, .012, .17, .002, P[i], { c: 1 }).box(px + w * .07, py + .08, .063, .012, .17, .002, P[i], { c: 1 }); for (let j = 0; j < 2; j++) k.box(px, py + .05 + j * .05, .063, w * r.range(.05, .1), .01, .002, DARK); if (i < 3) k.box(px + w * .11, y + h * .52, .063, w * .1, .01, .002, DARK, { rz: i % 2 ? .5 : -.5 }); px += w * .22; } k.box(x, y - .02, .09, w * .5, .02, .08, METAL); P.forEach((c, i) => k.box(x - .3 + i * .15, y, .09, .1, .02, .02, c)); }
export function meetingTable(k, x, z, a) { k.at(x, 0, z, 0, () => { k.blob(0, 0, 3, 2.2); k.cyl(0, .7, 0, 1.15, .05, 0xb98352, { r2: .72, seg: 32 }).cyl(0, 0, 0, .34, .7, 0x6f4527, { top: .5 }).cyl(0, .75, 0, .09, .04, DARK).tor(0, .79, 0, .06, .01, a, { g: 1, rx: PI / 2 }); for (let i = 0; i < 6; i++) { const t = i * PI / 3 + .52, cx = Math.cos(t) * 1.45, cz = Math.sin(t) * 1.05, f = Math.atan2(-cx, -cz); chair(k, cx, cz, f + PI, i % 2 ? 0x3a4a6b : shade(a, -.3)); k.spot('meeting', cx, cz, f, { sit: .42 }); const ux = Math.cos(t) * .82, uz = Math.sin(t) * .48; if (i % 2) k.box(ux, .75, uz, .28, .012, .2, 0x8a929c, { ry: f }); else k.box(ux, .75, uz, .2, .01, .28, WHITE, { ry: f + .1 }); if (i % 3 === 0) mug(k, ux * .72, .75, uz * .8, k.r.pick(SPINES)); } }); }
export function diningTable(k, x, z, w = 4.2) { const r = k.r; k.at(x, 0, z, 0, () => { k.blob(0, 0, w + .4, 1.9); k.box(0, .72, 0, w, .06, .95, 0xa9743f).box(0, .781, 0, w - .1, .004, .36, 0xf0e6d2); for (const s of [-1, 1]) k.box(s * (w / 2 - .4), 0, 0, .1, .72, .7, 0x6f4527).box(s * (w / 2 - .4), 0, 0, .14, .07, .85, 0x6f4527); for (const s of [-1, 1]) { k.box(0, .42, s * .8, w - .3, .05, .3, 0xb98352); for (const u of [-1, 1]) k.box(u * (w / 2 - .5), 0, s * .8, .07, .42, .26, 0x6f4527); }
  const n = Math.floor(w / .75); for (let i = 0; i < n; i++) for (const s of [-1, 1]) { const u = -w / 2 + .5 + i * (w - 1) / (n - 1); k.cyl(u, .78, s * .3, .13, .012, WHITE, { seg: 18 }).cyl(u, .79, s * .3, .085, .008, 0x8fb7d9, { seg: 18 }).box(u - .17, .78, s * .3, .012, .008, .17, STEEL).box(u + .17, .78, s * .3, .012, .008, .17, STEEL).cyl(u + .16, .78, s * .13, .03, .1, 0xbcd8e6, { t: 1 }); if (i % 2 === (s > 0 ? 0 : 1)) k.spot('dine', u, s * .78, s > 0 ? PI : 0, { sit: .4 }); }
  for (let i = 0; i < 3; i++) { const u = (i - 1) * w * .28; if (i === 1) { k.cyl(u, .785, 0, .15, .1, 0x2f5fa8, { top: 1.3 }); for (let j = 0; j < 7; j++) k.ball(u + r.range(-.1, .1), .92 + r() * .05, r.range(-.1, .1), .055, r.pick([0xd0402f, 0xe9a23b, 0x7fae3e]), { seg: 8 }); } else k.cyl(u, .785, 0, .06, .03, BRASS).cyl(u, .81, 0, .018, .22, WHITE).ball(u, 1.06, 0, .022, 0xffc860, { g: 1, sy: 1.8, seg: 6 }); } }); }
export function sideboard(k, w = 1.7) { const c = 0x7a4a2a; k.blob(0, .24, w + .2, .7); k.box(0, .12, .23, w, .75, .44, c).box(0, .87, .24, w + .06, .04, .5, shade(c, .12)); for (let i = 0; i < 3; i++) k.box(-w / 3 + i * w / 3, .18, .455, w / 3 - .05, .62, .015, shade(c, .14)).ball(-w / 3 + i * w / 3 + .1, .5, .47, .018, BRASS, { seg: 6 }); for (const x of [-1, 1]) k.box(x * (w / 2 - .08), 0, .23, .07, .12, .36, DARK); for (let i = 0; i < 6; i++) k.cyl(-w * .3, .91 + i * .012, .24, .13, .01, WHITE, { seg: 16 }); k.cyl(0, .91, .24, .1, .16, 0xc77b45, { top: .7 }).ball(0, 1.09, .24, .03, BRASS, { seg: 6 }).cyl(w * .3, .91, .24, .05, .24, 0x2f5fa8, { top: .6 }); for (let i = 0; i < 6; i++) k.ball(w * .3 + k.r.range(-.09, .09), 1.24 + k.r() * .14, .24 + k.r.range(-.08, .08), .05, k.r.pick([0xe86f8f, 0xf2c14e, WHITE]), { seg: 6 }); k.spot('serve', 0, .95, PI); }
export function piano(k, x, z, ry) { k.at(x, 0, z, ry, () => { const c = 0x16181f; k.blob(0, -.4, 1.9, 2.2); k.box(0, .62, -.05, 1.5, .28, .7, c).cyl(-.12, .62, -.6, .62, .28, c, { r2: .85, seg: 24 }).box(-.45, .62, -.5, .6, .28, 1, c); k.box(-.1, 1.22, -.55, 1.2, .03, 1.3, shade(c, .08), { c: 1, rz: .55 }).box(.38, 1.05, -.5, .02, .45, .02, BRASS, { c: 1, rz: .1 }); k.box(0, .74, .36, 1.34, .05, .16, c).box(0, .79, .37, 1.26, .012, .13, WHITE); for (let i = 0; i < 24; i++) if (![2, 6, 9, 13, 16, 20, 23].includes(i)) k.box(-.6 + i * .052, .8, .345, .02, .016, .075, DARK); for (const [a, b] of [[-.62, .1], [.62, .1], [-.15, -1.15]]) k.cyl(a, 0, b, .045, .62, c, { top: 1.3 }); k.box(0, .9, .12, .5, .3, .015, c, { rx: -.25 }).box(-.1, .94, .14, .19, .25, .008, WHITE, { rx: -.25 }).box(.1, .94, .14, .19, .25, .008, WHITE, { rx: -.25 }); k.soft(0, .4, .85, .75, .1, .34, 0x7a2b2b); for (const a of [-1, 1]) for (const b of [-1, 1]) k.box(a * .3, 0, .85 + b * .12, .04, .42, .04, c); k.spot('piano', 0, .85, PI, { sit: .43 }); }); }
export function cello(k, x, z, ry) { const c = 0xa4511f; k.at(x, 0, z, ry, () => { k.blob(0, 0, .6, .5); k.cyl(0, .38, 0, .21, .11, c, { c: 1, rx: PI / 2 - .12, seg: 18 }).cyl(0, .68, -.04, .16, .1, c, { c: 1, rx: PI / 2 - .12, seg: 18 }).box(0, .54, -.02, .2, .3, .09, c, { c: 1, rx: -.12 }).box(0, 1.05, -.05, .035, .75, .04, DARK, { c: 1, rx: -.12 }).ball(0, 1.45, -.12, .04, c, { seg: 8 }).box(0, .46, .06, .09, .02, .03, 0xe9c890); for (let i = 0; i < 4; i++) k.box(-.012 + i * .008, .85, .02, .002, 1, .002, STEEL, { c: 1, rx: -.12 }); k.cyl(0, 0, .02, .006, .2, STEEL, { seg: 5 }); }); }
export function musicStand(k, x, z, ry) { k.at(x, 0, z, ry, () => { for (let i = 0; i < 3; i++) k.box(Math.sin(i * 2.1) * .12, .03, Math.cos(i * 2.1) * .12, .02, .02, .28, DARK, { ry: i * 2.1 }); k.cyl(0, .03, 0, .011, .95, DARK, { seg: 6 }).box(0, 1.08, 0, .46, .3, .015, DARK, { c: 1, rx: -.35 }).box(0, 1.09, .012, .36, .24, .006, WHITE, { c: 1, rx: -.35 }); for (let i = 0; i < 4; i++) k.box(0, 1.02 + i * .045, .002 + .02 - i * .016, .3, .008, .004, DARK, { c: 1, rx: -.35 }); }); }
export function gramophone(k) { k.blob(0, .3, .8, .8); k.box(0, 0, .28, .55, .75, .5, 0x7a4a2a).box(0, .75, .28, .48, .1, .44, 0x9c6b3f).cyl(0, .85, .28, .18, .015, DARK, { seg: 24 }).cyl(0, .866, .28, .05, .004, 0xd0402f).tor(.12, 1.0, .16, .14, .018, BRASS, { arc: 2.6, ry: .8 }).cyl(.06, 1.28, .3, .05, .42, BRASS, { c: 1, top: 5.2, rx: 1.1, open: 1, seg: 16 }); }
export function drumKit(k, x, z, ry) { k.at(x, 0, z, ry, () => { const c = 0xc8452f; k.blob(0, .2, 1.8, 1.4); k.cyl(0, .3, .15, .28, .34, c, { c: 1, rx: PI / 2, seg: 24 }).cyl(0, .3, .33, .265, .02, WHITE, { c: 1, rx: PI / 2, seg: 24 }); for (const s of [-1, 1]) k.cyl(s * .2, .66, .08, .15, .16, c, { seg: 18, rx: -.2 }).cyl(s * .2, .82, .06, .145, .012, WHITE, { seg: 18, rx: -.2 }).cyl(s * .62, 1.02 + s * .08, .15, .24, .012, BRASS, { seg: 24, rz: s * .15 }).cyl(s * .62, 0, .15, .012, 1.05 + s * .08, STEEL, { seg: 5 }); k.cyl(.55, .28, -.25, .2, .22, c, { seg: 18 }).cyl(.55, .5, -.25, .195, .012, WHITE, { seg: 18 }).cyl(-.45, .44, -.3, .17, .13, STEEL, { seg: 18 }).cyl(-.45, .57, -.3, .165, .012, WHITE, { seg: 18 }); stool(k, 0, -.6, DARK, .46); k.spot('drums', 0, -.58, 0, { sit: .42 }); }); }
export function planter(k, x, z, w, d, kind) { const r = k.r; k.at(x, 0, z, 0, () => { k.blob(0, 0, w + .25, d + .25); k.box(0, 0, 0, w, .42, d, 0x9c6b3f).box(0, .38, 0, w - .1, .05, d - .1, 0x4a3524); for (let i = 1; i < 3; i++) k.box(0, i * .14, d / 2 + .003, w, .01, .008, 0x6f4527); const n = Math.floor(w / .24); for (let i = 0; i < n; i++) for (const s of d > .5 ? [-1, 1] : [0]) { const u = -w / 2 + .16 + i * (w - .32) / Math.max(1, n - 1), v = s * d * .22; if (kind === 'veg') { if (i % 3 === 0) { k.cyl(u, .42, v, .008, .7, 0x9c6b3f, { seg: 5 }); for (let j = 0; j < 4; j++) k.ball(u + r.range(-.08, .08), .55 + j * .14, v + r.range(-.07, .07), .07, 0x4b8f4a, { seg: 6 }); for (let j = 0; j < 3; j++) k.ball(u + r.range(-.1, .1), .55 + r() * .4, v + .08, .035, 0xd0402f, { seg: 6 }); } else for (let j = 0; j < 5; j++) k.ball(u + Math.cos(j * 1.3) * .05, .46, v + Math.sin(j * 1.3) * .05, .06, r.pick([0x7ab35a, 0x5a9e4f]), { sy: .8, seg: 6 }); } else { k.cyl(u, .42, v, .007, r.range(.18, .4), 0x4b8f4a, { seg: 5 }); k.ball(u, .42 + r.range(.2, .42), v, .055, r.pick([0xe86f8f, 0xf2c14e, WHITE, 0x9a6fd0, 0xe8603c]), { sy: .7, seg: 7 }).ball(u, .47, v, .07, 0x4b8f4a, { sy: .6, seg: 6 }); } } }); }
export function tree(k, x, z, s = 1) { const r = k.r; k.blob(x, z, 1 * s, 1 * s); k.cyl(x, 0, z, .28 * s, .4 * s, 0xb5613c, { top: 1.2, seg: 16 }).cyl(x, .38 * s, z, .3 * s, .03, 0x4a3524, { seg: 16 }).cyl(x, .4 * s, z, .05 * s, 1.1 * s, 0x7a5636, { top: .7, seg: 7 }); for (let i = 0; i < 13; i++) { const a = i * 2.4, R = r.range(.1, .45) * s; k.ball(x + Math.cos(a) * R, (1.45 + r() * .7) * s, z + Math.sin(a) * R, r.range(.2, .33) * s, r.pick([0x3f7f47, 0x5a9e4f, 0x2f6b46]), { seg: 8 }); } for (let i = 0; i < 8; i++) k.ball(x + r.range(-.5, .5) * s, (1.4 + r() * .7) * s, z + r.range(.1, .5) * s, .06 * s, 0xf08a2c, { seg: 7 }); }
export function printer3d(k, x, y, z, a) { k.at(x, y, z, 0, () => { k.box(0, 0, 0, .5, .08, .46, DARK); for (const s of [-1, 1]) k.box(s * .23, .08, -.05, .035, .5, .035, METAL); k.box(0, .56, -.05, .5, .04, .06, DARK).box(0, .11, 0, .36, .015, .34, 0x4b535e).box(.03, .32, -.02, .08, .1, .07, a).box(0, .36, -.05, .46, .02, .02, STEEL).cyl(0, .125, 0, .07, .14, 0xf08a2c, { top: .5 }).tor(-.1, .7, -.05, .09, .03, 0xf08a2c).box(.17, .02, .232, .1, .04, .004, 0x60d0ff, { g: 1 }); }); }
export function drillPress(k) { k.blob(0, .3, .7, .8); k.box(0, 0, .3, .44, .08, .52, 0x35608c).cyl(0, .08, .16, .045, 1.6, STEEL).box(0, .8, .36, .34, .04, .34, 0x35608c).box(0, 1.45, .32, .26, .3, .5, 0x35608c).cyl(0, 1.2, .44, .035, .26, STEEL).cyl(0, 1.02, .44, .01, .2, STEEL, { seg: 6 }); for (let i = 0; i < 3; i++) k.cyl(.16, 1.5, .4, .009, .36, STEEL, { c: 1, rx: i * PI / 3, seg: 5 }); k.box(0, 1.6, .573, .1, .05, .005, 0x59ff9c, { g: 1 }); k.spot('drill', 0, 1.05, PI); }
export function toolChest(k, c = 0xc8452f) { k.blob(0, .25, 1, .7); k.box(0, .1, .24, .8, .95, .46, c); for (let i = 0; i < 6; i++) k.box(0, .15 + i * .15, .475, .72, .125, .012, shade(c, .12)).box(0, .25 + i * .15, .485, .66, .015, .015, STEEL); for (const s of [-1, 1]) for (const z of [.08, .4]) k.ball(s * .33, .05, z, .05, DARK, { seg: 6 }); k.box(.1, 1.05, .24, .4, .15, .2, 0x2f5fa8).cyl(.1, 1.24, .24, .012, .3, STEEL, { c: 1, rz: PI / 2, seg: 6 }).cyl(-.25, 1.05, .24, .05, .17, 0xe9b93c); }
export function materialRack(k) { const r = k.r; k.blob(0, .25, 1.3, .8); for (const x of [-.55, .55]) k.box(x, 0, .22, .05, 2.2, .4, 0x3b5b73); for (let j = 0; j < 4; j++) { const y = .35 + j * .5; k.box(0, y, .22, 1.1, .03, .38, 0x3b5b73); for (let i = 0; i < 5; i++) k.box(0, y + .03 + (i % 2) * .05, .08 + Math.floor(i / 2) * .13, r.range(1.1, 1.35), .045, .1, r.pick([0xcaa06c, 0xb98352, STEEL, 0x9c6b3f])); } }
