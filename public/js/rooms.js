// Room recipes: a shared shell (floor, walls, windows) plus one furnishing recipe per type.
import { Kit, makeRng, shade, W, D, H } from './kit.js';
import * as F from './furniture.js';
const PI = Math.PI, BK = -D + .12, LF = -W / 2 + .1, RT = W / 2 - .1;

export const ROOM_TYPES = {
  studio:       { label: 'Studio',         plural: 'Studios',         floor: 'planks', win: 2, hint: 'Desk, shelves, workbench and a charging bed. Residents live here.' },
  kitchen:      { label: 'Kitchen',        plural: 'Kitchens',        floor: 'tiles',  win: 1, wall: 0xf3e3b8, trim: 0x2f6f73, level: 0, social: 1 },
  dining:       { label: 'Dining hall',    plural: 'Dining halls',    floor: 'herring',win: 2, wall: 0xb9473a, trim: 0x7a2b26, level: 0, social: 1 },
  breakroom:    { label: 'Break room',     plural: 'Break rooms',     floor: 'planks', win: 2, wall: 0x7fb7ae, trim: 0xf4f2ec, level: 1, social: 1.4 },
  library:      { label: 'Library',        plural: 'Libraries',       floor: 'herring',win: 1, wall: 0x2f5a49, trim: 0x6f4527, level: 1, social: 1.1 },
  meeting:      { label: 'Meeting room',   plural: 'Meeting rooms',   floor: 'carpet', win: 1, wall: 0x9db4d6, trim: 0xf4f2ec, level: 1, social: 1.2 },
  workshop:     { label: 'Workshop',       plural: 'Workshops',       floor: 'slabs',  win: 0, wall: 0xe5d3a8, trim: 0x3b5b73, level: 0, social: 1 },
  servers:      { label: 'Server room',    plural: 'Server rooms',    floor: 'grid',   win: 0, wall: 0x3a4668, trim: 0x232c47, level: 0, social: .35 },
  utility:      { label: 'Utility closet', plural: 'Utility closets', floor: 'slabs',  win: 0, wall: 0xcfd3cc, trim: 0x8b958f, level: 0, social: .3 },
  music:        { label: 'Music room',     plural: 'Music rooms',     floor: 'herring',win: 2, wall: 0x6d4a86, trim: 0xe9dcc0, level: 2, social: .8 },
  conservatory: { label: 'Conservatory',   plural: 'Conservatories',  floor: 'tiles',  win: 3, wall: 0xe8efe4, trim: 0x3f7f58, level: 2, social: 1 },
  stairs:       { label: 'Grand stair',    plural: 'Grand stairs',    floor: 'tiles',  win: 1, wall: 0xefe2c6, trim: 0xb8925a, fixed: true },
};
export const COMMUNAL = Object.keys(ROOM_TYPES).filter(t => t !== 'studio' && t !== 'stairs');
const PAPERS = [0xe7b7a3, 0xa9c5d8, 0xe8cf8d, 0xb7cba5, 0xd9b6cf, 0xe5d9c3, 0x8fb0c4, 0xdf9f7c];

// Holes shared by the inner lining and the outer facade, so windows line up.
export function windowsFor(type) {
  const n = ROOM_TYPES[type].win;
  if (n === 2) return [[-2.25, -1.15, .95, 2.65], [1.15, 2.25, .95, 2.65]];
  if (n === 1) return [[-.6, .6, 1.15, 2.7]];
  if (n === 3) return [[-2.9, -1.2, .55, 2.85], [-.85, .85, .55, 2.85], [1.2, 2.9, .55, 2.85]];
  return [];
}

function floorFinish(k, kind, r, last) {
  const w = W - .02, y = 0;
  if (kind === 'planks') { const c = r.pick([0xb98352, 0xa9743f, 0xc99a63, 0x8f6238]); for (let i = 0; i < 20; i++) { const z = -D + (i + .5) * D / 20, cut = r.range(-2, 2); for (const [a, b] of [[-w / 2, cut], [cut, w / 2]]) k.box((a + b) / 2, y - .05, z, b - a - .008, .05, D / 20 - .008, shade(c, r.range(-.13, .1))); } k.box(0, -.06, -D / 2, w, .045, D, shade(c, -.5)); }
  else if (kind === 'herring') { const a = 0xa8703c, n = 14, m = 12, sx = w / n, sz = D / m; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const h = (i + j) % 2; for (let s = 0; s < 3; s++) { const o = (s - 1) / 3; k.box(-w / 2 + (i + .5) * sx + (h ? o * sx : 0), -.05, -D + (j + .5) * sz + (h ? 0 : o * sz), h ? sx / 3 - .008 : sx - .008, .05, h ? sz - .008 : sz / 3 - .008, shade(a, (h ? -.08 : .06) + r.range(-.06, .06))); } } k.box(0, -.06, -D / 2, w, .045, D, 0x4a2f18); }
  else if (kind === 'tiles') { const p = r.pick([[0xf0ebdd, 0x2f6f73], [0xf0ebdd, 0x30415f], [0xf0ebdd, 0xb5533c], [0xe9e2cf, 0x7d8f69]]), n = 14, m = 12; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) k.box(-w / 2 + (i + .5) * w / n, -.05, -D + (j + .5) * D / m, w / n - .012, .05, D / m - .012, shade(p[(i + j) % 2], r.range(-.04, .04))); k.box(0, -.06, -D / 2, w, .045, D, 0xb9b3a4); }
  else if (kind === 'carpet') { k.box(0, -.05, -D / 2, w, .05, D, 0x33486f); for (let i = 0; i < 13; i++) for (let j = 0; j < 11; j++) k.box(-w / 2 + .3 + i * .53, -.045, -D + .3 + j * .53, .1, .047, .1, 0x5b78ad, { ry: PI / 4 }); }
  else if (kind === 'grid') { for (let i = 0; i < 11; i++) for (let j = 0; j < 9; j++) k.box(-w / 2 + (i + .5) * w / 11, -.05, -D + (j + .5) * D / 9, w / 11 - .02, .05, D / 9 - .02, shade(0x77839a, r.range(-.08, .05))); k.box(0, -.06, -D / 2, w, .045, D, 0x20283a); }
  else { for (let i = 0; i < 7; i++) for (let j = 0; j < 6; j++) k.box(-w / 2 + (i + .5) * w / 7, -.05, -D + (j + .5) * D / 6, w / 7 - .014, .05, D / 6 - .014, shade(0xa9a598, r.range(-.1, .08))); k.box(0, -.06, -D / 2, w, .045, D, 0x5b584f); }
}

function shell(k, type, r, accent, wallPick, floor) {
  const T = ROOM_TYPES[type], wall = wallPick ?? T.wall, trim = T.trim ?? 0xf4f2ec, holes = windowsFor(type), top = H - .2;
  if (type !== 'stairs' || !floor) floorFinish(k, T.floor, r);
  const h2 = holes.map(h => [h[0], h[1], h[2], h[3]]);
  k.wall(-W / 2, W / 2, 0, top, BK - .06, .12, h2, wall);
  for (const s of [-1, 1]) k.box(s * (W / 2 - .05), 0, -D / 2, .1, top, D, wall);
  if (type !== 'stairs') k.box(0, top - .04, -D / 2, W, .04, D, 0xf6f1e4);
  const wain = ['studio', 'dining', 'library', 'music', 'breakroom', 'meeting', 'stairs'].includes(type), hh = wain ? .9 : .14;
  // wainscot and skirting on three sides
  const z = BK + .012;
  k.wall(-W / 2 + .1, W / 2 - .1, 0, hh, z, .025, h2.filter(h => h[2] < hh), trim); k.wall(-W / 2 + .1, W / 2 - .1, hh, hh + .05, z + .01, .05, h2.filter(h => h[2] < hh), shade(trim, .15));
  for (const s of [-1, 1]) { k.box(s * (RT - .012), 0, -D / 2, .025, hh, D, trim).box(s * (RT - .02), hh, -D / 2, .05, .05, D, shade(trim, .15)).box(s * (RT - .02), 0, -D / 2, .05, .13, D, shade(trim, -.08)).box(s * (RT - .015), top - .14, -D / 2, .04, .1, D, shade(trim, .1)); }
  k.box(0, 0, BK + .02, W - .2, .13, .05, shade(trim, -.08)).box(0, top - .14, BK + .015, W - .2, .1, .04, shade(trim, .1));
  if (wain) { // panel mouldings and wallpaper stripes
    for (let i = 0; i < 9; i++) { const x = -W / 2 + .55 + i * .737; k.box(x, .22, BK + .028, .5, .56, .01, shade(trim, -.05)); for (const s of [-1, 1]) if (i < 8) k.box(s * (RT - .028), .22, -.5 - i * .68, .01, .56, .5, shade(trim, -.05)); }
    if (type !== 'stairs') for (let i = 0; i < 17; i++) { const zz = -.2 - i * .345; for (const s of [-1, 1]) k.box(s * (RT - .002), .95, zz, .006, top - 1.1, .1, shade(wall, .14)); const x = -W / 2 + .3 + i * .4; if (!holes.some(h => x > h[0] - .16 && x < h[1] + .16)) k.box(x, .95, BK + .002, .12, top - 1.1, .006, shade(wall, .14)); }
  }
  for (const [a, b, lo, hi] of holes) windowInside(k, a, b, lo, hi);
  // pendant lamp
  if (!['stairs', 'servers', 'utility', 'workshop'].includes(type)) { const c = shade(accent ?? 0xd6a645, -.1); k.cyl(0, top - .5, -2.7, .008, .5, 0x262b36, { seg: 5 }).cyl(0, top - .72, -2.7, .3, .22, c, { top: .3, open: 1, seg: 20 }).cyl(0, top - .72, -2.7, .28, .2, 0xffe3b0, { top: .3, open: 1, seg: 20, g: 1 }).ball(0, top - .66, -2.7, .08, 0xfff0cc, { g: 1, seg: 8 }); }
  else if (type !== 'stairs') for (const x of [-1.5, 1.5]) k.box(x, top - .12, -2.6, 1.3, .06, .16, 0xdfe3e6).box(x, top - .135, -2.6, 1.2, .02, .1, 0xf4fbff, { g: 1 });
}
function windowInside(k, a, b, lo, hi) {
  const f = 0xfaf7ee, w = b - a, x = (a + b) / 2, z = BK - .1, n = w > 1.3 ? 3 : 2, m = Math.round((hi - lo) / .55);
  k.box(x, lo - .06, BK + .03, w + .18, .05, .18, f).box(x, hi, BK + .01, w + .18, .09, .05, f); for (const s of [a - .05, b + .05]) k.box(s, lo, BK + .01, .08, hi - lo, .05, f);
  for (let i = 0; i <= n; i++) k.box(a + i * w / n, lo, z, .045, hi - lo, .05, f); for (let j = 0; j <= m; j++) k.box(x, lo + j * (hi - lo) / m - .02, z, w, .04, .05, f);
  k.box(x, lo, z - .02, w, hi - lo, .012, 0xbfe0f2, { t: 1 });
}

const R = {}; // recipes
const left = (k, z, fn) => k.at(LF, 0, z, PI / 2, fn), right = (k, z, fn) => k.at(RT, 0, z, -PI / 2, fn), back = (k, x, fn) => k.at(x, 0, BK + .04, 0, fn);

// The one everything else grew from: a private working room.
R.studio = (k, r, o) => {
  const a = o.accent, m = r.chance(.5), A = m ? right : left, B = m ? left : right, sx = m ? 1 : -1, wood = r.pick(F.WOODS), two = o.desks > 1;
  F.rug(k, 0, -2.6, 2.5, 1.9, r.pick([shade(a, -.25), 0x30415f, 0x8c3b34, 0x2f6b56]));
  A(k, -1.75, () => { F.desk(k, { accent: a, wood }); });
  B(k, two ? -4.35 : -2.1, () => F.workbench(k, { accent: a, w: two ? 1.9 : 2.3 }));
  if (two) B(k, -1.75, () => F.desk(k, { accent: a, wood }));
  back(k, 0, () => F.bookshelf(k, { wood, w: 1.75, h: r.pick([2.1, 2.45]) }));
  A(k, -4.55, () => k.at(0, 0, 0, 0, () => {
    if (r.chance(.62)) F.chargingBed(k, { accent: a, wood }); else { F.sofa(k, { w: 1.8 }); }
  }));
  if (!two) B(k, -4.75, () => r.chance(.5) ? F.wardrobe(k, { wood }) : F.filing(k));
  // art over the desk wall, corkboard, clock
  A(k, -1.75, () => { F.art(k, -.55, 1.62, .02, .5, .66); F.corkboard(k, .32, 1.62, .02, .95, .66); });
  if (r.chance(.7)) A(k, -3.6, () => F.clock(k, .28, 2.25, .03));
  F.curtains(k, -1.7, BK, shade(a, -.12)); F.curtains(k, 1.7, BK, shade(a, -.12));
  F.radiator(k, m ? -1.72 : 1.72, BK, .95);
  if (!two) { k.at(-sx * 1.55, 0, -3.95, -sx * .55 + PI * 0, () => { F.armchair(k); }); F.floorLamp(k, -sx * 2.35, -4.05); }
  F.plant(k, sx * -2.95, -.55, r.range(.9, 1.35)); F.plant(k, sx * 2.95, -.45, r.range(.7, 1.1));
  if (r.chance(.6)) k.at(sx * -.2, 0, -4.4, 0, () => { for (let i = 0; i < 4; i++) k.box(.95, i * .06, .1, .32, .055, .24, r.pick([0xc8452f, 0x2f5fa8, 0xe2b13c, 0x2f7d5b]), { ry: r.range(-.4, .4) }); });
};
R.kitchen = k => {
  back(k, -2.2, () => F.stove(k)); back(k, 0, () => F.sinkCounter(k, 3.55, {})); k.at(-3.05, 0, BK + .04, 0, () => F.counter(k, .72)); back(k, 2.85, () => F.fridge(k));
  k.box(0, .94, BK + .02, 3.5, .2, .02, 0xf6f1e4); for (let i = 0; i < 22; i++) k.box(-1.68 + i * .16, .95, BK + .032, .145, .18, .01, i % 2 ? 0x8fb7d9 : 0xf6f1e4);
  k.at(1.5, 0, BK, 0, () => { F.wallShelf(k, -.15, 1.55, 1.3, 'jars'); F.wallShelf(k, -.15, 2.05, 1.3, 'plates'); }); k.at(-1.25, 0, BK, 0, () => F.wallShelf(k, 0, 1.6, .9, 'jars'));
  F.island(k, 0, -2.7, 2); F.potRack(k, 0, -2.7, 1.8);
  left(k, -2.1, () => { F.coffeeBar(k); F.wallShelf(k, 0, 1.7, 1.4, 'plates'); }); right(k, -2.2, () => { F.counter(k, 1.6); k.box(0, .9, .3, .5, .3, .36, 0xe8d9b0).box(-.05, .95, .485, .34, .2, .008, 0x262b36).box(.19, 1.08, .485, .07, .04, .006, 0x59ff9c, { g: 1 }); F.mug(k, .5, .9, .3, 0x2f5fa8); F.wallShelf(k, 0, 1.6, 1.4, 'jars'); });
  F.stool(k, -.6, -1.75, 0xc8452f); F.stool(k, .1, -1.72, 0xc8452f); F.stool(k, .8, -1.75, 0xc8452f); F.plant(k, 3, -.5, .9); right(k, -.9, () => F.clock(k, 0, 2.2, .03, .2));
};
R.dining = k => {
  F.rug(k, 0, -2.7, 5.2, 3, 0x30415f); F.diningTable(k, 0, -2.7, 4.6); back(k, 0, () => { F.sideboard(k); F.art(k, 0, 1.6, .02, 1.3, .9); });
  F.curtains(k, -1.7, BK, 0xe2b13c); F.curtains(k, 1.7, BK, 0xe2b13c); left(k, -3, () => { F.art(k, -.9, 1.4, .02, .6, .8); F.art(k, 0, 1.4, .02, .7, .8); F.art(k, .9, 1.4, .02, .6, .8); }); right(k, -3, () => { F.clock(k, 0, 2, .03, .26); F.art(k, -1, 1.35, .02, .6, .8); F.art(k, 1, 1.35, .02, .6, .8); });
  F.plant(k, -2.95, -5.3, 1.4); F.plant(k, 2.95, -5.3, 1.4); F.plant(k, -3, -.5, 1); F.plant(k, 3, -.5, 1);
};
R.breakroom = (k, r) => {
  F.roundRug(k, -1.4, -3.4, 1.35, 0xd9a441); k.at(-1.4, 0, -5.45, 0, () => F.sofa(k, {})); k.at(-3.25, 0, -3.3, PI / 2, () => F.armchair(k)); F.coffeeTable(k, -1.4, -3.4);
  back(k, 2.85, () => F.vending(k)); right(k, -4.05, () => F.arcade(k, 0x5d4a7e)); if (r.chance(.55)) F.foosball(k, 1.35, -2.5); else { F.cafeTable(k, 1.4, -2.5, 0xe2b13c); F.stool(k, .7, -2.5, 0x2f5fa8, .5); F.stool(k, 2.1, -2.5, 0x2f5fa8, .5); k.spot('table', 1.4, -1.8, PI).spot('table', 1.4, -3.25, 0); }
  right(k, -1.3, () => { F.coffeeBar(k); F.wallShelf(k, 0, 1.7, 1.3, 'plates'); }); left(k, -1.35, () => { F.bookshelf(k, { w: 1, h: 1.15, quiet: 1 }); F.art(k, 0, 1.6, .02, .8, .7); }); left(k, -4.6, () => F.art(k, 0, 1.6, .02, .9, .7));
  F.curtains(k, -1.7, BK, 0xf0e6d2); F.curtains(k, 1.7, BK, 0xf0e6d2); F.floorLamp(k, -2.95, -5.3, 0xe86f5f); F.plant(k, .25, -5.35, 1.4); F.plant(k, -3, -.45, .8);
  for (let i = 0; i < 9; i++) k.ball(-3.1 + i * .78, 2.78 - Math.sin(i / 8 * PI * 3 % PI) * .16, -.35, .045, [0xffd070, 0xff8f70, 0x80d0ff][i % 3], { g: 1, seg: 6 }); 
};
R.library = k => {
  const w = 0x6f4527; F.rug(k, 0, -2.6, 3.8, 2.7, 0x8c3b34); back(k, -2.1, () => F.bookshelf(k, { w: 2.4, h: 2.75, wood: w })); back(k, 2.1, () => F.bookshelf(k, { w: 2.4, h: 2.75, wood: w }));
  left(k, -4.1, () => F.bookshelf(k, { w: 1.9, h: 2.75, wood: w })); left(k, -1.6, () => F.bookshelf(k, { w: 2, h: 2.75, wood: w })); right(k, -1.6, () => F.bookshelf(k, { w: 2, h: 2.75, wood: w })); right(k, -4.1, () => F.bookshelf(k, { w: 1.9, h: 2.75, wood: w }));
  F.readingTable(k, 0, -2.6); F.globe(k, .05, -5.1); F.ladder(k, -1.7, -4.85, 0, 2.3); k.at(2, 0, -4.75, -.4, () => F.armchair(k, { c: 0x8c3b34 }));
};
R.meeting = k => {
  F.meetingTable(k, 0, -2.75, 0x2f6fd0); left(k, -2.7, () => F.whiteboard(k, 0, 1, 2.6, 1.3)); k.spot('board', -2.6, -2.7, -PI / 2);
  right(k, -2.7, () => { k.box(0, 1.1, .04, 2, 1.15, .06, 0x262b36).screen(0, 1.14, .075, 1.92, 1.07, 0x60a8ff); F.sideboard(k, 1.5); }); back(k, -2, () => { F.corkboard(k, 0, 1.3, .02, 1.5, 1); F.filing(k, 0x55688c); }); back(k, 2, () => { F.art(k, 0, 1.4, .02, 1.2, .9); });
  F.curtains(k, 0, BK, 0x33486f); F.plant(k, 2.9, -5.3, 1.5); F.plant(k, -2.9, -5.3, 1.3); F.plant(k, 2.95, -.5, 1); k.at(-3, 0, -.5, 0, () => k.cyl(0, 0, 0, .14, .32, 0x3a4a6b, { top: 1.2, open: 1 }));
};
R.workshop = k => {
  back(k, -1.6, () => F.workbench(k, { w: 3 })); back(k, 1.35, () => F.workbench(k, { w: 2.2, peg: 0x9fb8c4 })); k.at(2.95, 0, BK + .04, 0, () => F.drillPress(k));
  left(k, -1.9, () => { F.materialRack(k); }); left(k, -3.7, () => F.toolChest(k)); right(k, -3.1, () => F.toolChest(k, 0x2f5fa8)); right(k, -1.5, () => { F.counter(k, 1.7, { c: 0x3b5b73, top: 0xc79a62 }); F.printer3d(k, -.42, .9, .32, 0xf08a2c); F.printer3d(k, .38, .9, .32, 0x4aa3ff); F.wallShelf(k, 0, 1.75, 1.6, 'cans'); k.spot('printer', 0, 1.05, PI); });
  k.at(0, 0, -2.4, 0, () => { k.blob(0, 0, 2.1, 1.2); k.box(0, .8, 0, 1.8, .08, .9, 0xb98352); for (const s of [-1, 1]) k.box(s * .75, 0, 0, .1, .8, .7, 0x6f4527); // a drone on the assembly table
    k.box(-.3, .97, 0, .3, .08, .2, 0x262b36).box(-.3, 1.06, 0, .12, .03, .08, 0xf08a2c); for (const a of [-1, 1]) for (const b of [-1, 1]) k.box(-.3 + a * .18, 1, b * .16, .3, .02, .025, 0x4b535e, { c: 1, ry: -a * b * .7 }).cyl(-.3 + a * .3, 1.03, b * .26, .13, .008, 0xc9ced4, { seg: 16 }).cyl(-.3 + a * .3, .9, b * .26, .02, .13, 0x4b535e, { seg: 6 });
    k.box(.45, .88, .1, .5, .02, .34, 0x3f7fc0); for (let i = 0; i < 6; i++) F.trinket(k, k.r.range(.2, .8), .88, k.r.range(-.35, .35), .25); k.spot('assembly', -.3, .85, PI).spot('assembly', .4, -.8, 0); });
  F.mopBucket(k, 3, -4.35); F.ladder(k, -3, -5.1, PI / 2);
};
R.servers = (k, r) => {
  for (let i = 0; i < 6; i++) k.at(-2.45 + i * .72, 0, -4.35, 0, () => F.rack(k, i % 2 ? 0x4aa3ff : 0x9b7bff)); back(k, 0, () => { for (let i = 0; i < 5; i++) F.fuseBox(k, -2.6 + i * 1.25, 1.2); });
  F.cableTray(k, -4); for (let i = 0; i < 6; i++) k.cyl(-2.45 + i * .72, 2.1, -4, .03, .45, r.pick([0x2f6fd0, 0xf0c030, 0xe0452f]), { seg: 6 });
  left(k, -1.6, () => F.acUnit(k)); right(k, -4.6, () => F.acUnit(k)); F.crashCart(k, 1.1, -2.1, .3, 0x59ff9c); right(k, -1.7, () => { F.desk(k, { accent: 0x59ff9c, screens: 2, wood: 0x5a6472 }); F.whiteboard(k, 0, 1.55, 1.5, .8); });
  k.at(-1.2, 0, -1.7, .2, () => { k.blob(0, 0, .9, .7); k.box(0, 0, 0, .7, .32, .45, 0xb58a5a).box(.05, .32, 0, .5, .26, .4, 0xc79a62).box(.05, .4, .202, .2, .08, .004, 0xf4f2ec); });
  k.spot('racks', -1.3, -2.65, PI).spot('racks', .2, -2.65, PI);
};
R.utility = k => {
  back(k, -2.35, () => F.boiler(k)); back(k, -.6, () => F.utilityShelf(k, 1.9)); back(k, 1.5, () => F.utilityShelf(k, 1.7)); back(k, 2.85, () => F.fuseBox(k, 0, 1.2));
  right(k, -1.7, () => { k.at(-.38, 0, 0, 0, () => F.washer(k)); k.at(.38, 0, 0, 0, () => F.washer(k, 0xe9e2cf)); F.wallShelf(k, 0, 1.6, 1.4, 'cans'); }); right(k, -3.7, () => { F.sinkCounter(k, 1.3, { c: 0x6b7f8c }); });
  left(k, -1.8, () => { F.counter(k, 1.6, { c: 0x6b7f8c, top: 0xb98352 }); k.box(-.4, .9, .3, .45, .22, .24, 0xc8452f).tor(-.4, 1.12, .3, .09, .015, 0xc9ced4, { arc: PI, seg: 10 }); for (let i = 0; i < 5; i++) F.tool(k, -.6 + i * .3, 1.75, .05); F.wallShelf(k, 0, 2.15, 1.5, 'cans'); k.spot('fix', 0, 1.05, PI); });
  F.mopBucket(k, -1.3, -3.7); F.ladder(k, -2.9, -3.8, PI / 2); k.at(1.2, 0, -2.6, .3, () => { k.blob(0, 0, .8, .8); k.cyl(0, .05, 0, .2, .42, 0xc8452f).cyl(0, .47, 0, .21, .1, 0x262b36, { top: .8 }).tor(.24, .3, .12, .16, .025, 0x262b36, { ry: .6 }); }); // vacuum
  k.cyl(0, 2.75, -5.3, .05, 6.7, 0xc77b45, { c: 1, rz: PI / 2 }).cyl(0, 2.6, -5.45, .035, 6.7, 0x8d959e, { c: 1, rz: PI / 2 }); for (const x of [-2, 0, 2]) k.cyl(x, 2.75, -5.3, .062, .06, 0xd6a645, { c: 1, rz: PI / 2 });
  for (let i = 0; i < 3; i++) k.box(-.2 + i * .1, i * .3, -2.3 - i * .02, .5 - i * .07, .3, .4, 0xb58a5a, { ry: .2 * i }); k.at(-3.35, 0, -.6, PI / 2, () => k.cyl(0, .55, .12, .075, .4, 0xd0402f).cyl(0, .95, .12, .03, .08, 0x262b36));
};
R.music = k => {
  F.roundRug(k, .9, -2.6, 1.9, 0x8c3b34); F.piano(k, 1.3, -2.5, .5); k.at(-1.9, 0, -4.4, .35, () => F.drumKit(k, 0, 0, 0)); F.cello(k, -.35, -5.2, 0); F.musicStand(k, -.9, -2.5, PI); k.spot('stand', -.9, -3.1, 0); F.musicStand(k, -1.9, -2.1, PI); k.spot('stand', -1.9, -2.7, 0);
  right(k, -4.6, () => F.gramophone(k)); left(k, -1.6, () => { F.bookshelf(k, { w: 1.5, h: 1.3, quiet: 1 }); F.art(k, -.4, 1.75, .02, .6, .7); F.art(k, .4, 1.75, .02, .6, .7); }); F.curtains(k, -1.7, BK, 0xe2b13c); F.curtains(k, 1.7, BK, 0xe2b13c); k.at(1.7, 0, BK + .06, 0, () => F.sofa(k, { w: 1.9, c: 0x2f6f8f })); F.plant(k, 3, -.5, 1.2);
  for (let i = 0; i < 3; i++) left(k, -4.6, () => k.cyl(-.55 + i * .5, 1.9, .06, .13, .06, 0xb9743a, { c: 1, rx: PI / 2 }).cyl(-.55 + i * .5, 1.7, .06, .17, .06, 0xb9743a, { c: 1, rx: PI / 2 }).cyl(-.55 + i * .5, 1.75, .092, .045, .01, 0x262b36, { c: 1, rx: PI / 2 }).box(-.55 + i * .5, 2.0, .07, .04, .6, .03, 0x4a2f18));
};
R.conservatory = k => {
  F.tree(k, -2.5, -4.9, 1.05); F.tree(k, 2.5, -4.9, 1.15); F.planter(k, 0, -5.35, 2.6, .8, 'flowers'); F.planter(k, -2.9, -2.3, .8, 2.2, 'veg'); F.planter(k, 2.9, -2.3, .8, 2.2, 'flowers');
  // fountain
  k.blob(0, -3.1, 2.2, 2.2); k.cyl(0, 0, -3.1, .85, .34, 0xe6dcc6, { seg: 28 }).cyl(0, .3, -3.1, .75, .045, 0x5fb4d4, { seg: 28 }).tor(0, .34, -3.1, .82, .06, 0xf4ecd8, { rx: PI / 2, seg: 28 }).cyl(0, .3, -3.1, .1, .55, 0xe6dcc6).cyl(0, .82, -3.1, .16, .1, 0xe6dcc6, { top: 2.3, seg: 20 }).cyl(0, .9, -3.1, .33, .03, 0x5fb4d4, { seg: 20 }).ball(0, 1.02, -3.1, .1, 0xf4ecd8);
  k.at(-1.55, 0, -1.25, PI / 5, () => { k.blob(0, .25, 1.5, .7); for (let i = 0; i < 4; i++) k.box(0, .42, .06 + i * .11, 1.3, .03, .09, 0x9c6b3f).box(0, .55 + i * .11, 0, 1.3, .09, .03, 0x9c6b3f); for (const s of [-1, 1]) k.box(s * .55, 0, .22, .05, .42, .4, 0x2f4d3d); k.spot('bench', -.3, .3, 0, { sit: .4 }).spot('bench', .3, .3, 0, { sit: .4 }); });
  F.cafeTable(k, 1.5, -1.4); F.stool(k, .85, -1.4, 0x3f7f58, .5); F.stool(k, 2.05, -1, 0x3f7f58, .5); k.spot('water', -2.05, -2.8, -PI / 2).spot('water', 2.05, -2.5, PI / 2).spot('fountain', 0, -1.95, PI);
  k.cyl(-1.2, 0, -4.2, .12, .22, 0x5c94b8).cyl(-1.02, .2, -4.2, .02, .3, 0x5c94b8, { c: 1, rz: -.9 }).tor(-1.3, .16, -4.2, .09, .012, 0x5c94b8);
  for (const x of [-2, 0, 2]) { k.cyl(x, 2.35, -3.3, .14, .16, 0xb5613c, { top: 1.25 }); for (let i = 0; i < 9; i++) k.ball(x + k.r.range(-.2, .2), 2.5 - k.r() * .35, -3.3 + k.r.range(-.2, .2), .09, k.r.pick([0x5a9e4f, 0x7ab35a, 0x3f7f47]), { seg: 6 }); for (const s of [-.12, .12]) k.cyl(x + s, 2.5, -3.3, .005, .68, 0x7a5636, { seg: 4 }); }
};
R.stairs = (k, r, o) => { // half-turn stair; the flight rises to the next floor
  const c = 0xb98352, n = 9, ex = 1.75, run = 3.5, rise = H / 2;
  if (o.floor === 0) { F.rug(k, 0, -1.6, 1.7, 2.6, 0x8c3b34); k.at(0, 0, -4.2, 0, () => { k.blob(0, 0, 1.4, .8); k.box(0, 0, 0, 1.1, .85, .45, 0x7a4a2a).box(0, .85, 0, 1.2, .05, .55, 0xcaa06c); F.deskLamp(k, -.4, .9, 0, 0x2f6b46); k.box(.2, .9, .05, .3, .03, .22, 0xf4f2ec).ball(.45, .93, .1, .045, 0xd6a645, { sy: .6 }); }); for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) k.box(-.6 + i * .24, 1.25 + j * .24, BK + .02, .22, .22, .06, 0x9c6b3f).box(-.6 + i * .24, 1.27 + j * .24, BK + .052, .18, .18, .01, r.chance(.4) ? 0xf4f2ec : 0x4a2f18); }
  else { k.box(0, -.2, -.45, W - .2, .2, .9, 0xefe2c6).box(0, 0, -.45, W - .2, .01, .9, 0xb98352); }
  if (!o.last) {
    for (let i = 0; i < n; i++) { const y = (i + 1) * rise / n, z = -.9 - (i + .5) * run / n; k.box(-ex, y - rise / n, z, 1.6, rise / n, run / n, 0xf4ecd8).box(-ex, y - .02, z, 1.64, .035, run / n + .03, c).box(-ex, y - .005, z, .9, .025, run / n + .035, 0x8c3b34);
      const y2 = rise + y, z2 = -.9 - run + (i + .5) * run / n; k.box(ex, y2 - rise / n - .06, z2, 1.6, rise / n + .06, run / n, 0xf4ecd8).box(ex, y2 - .02, z2, 1.64, .035, run / n + .03, c).box(ex, y2 - .005, z2, .9, .025, run / n + .035, 0x8c3b34);
      for (const [X, Y, Z] of [[-ex + .8, y, z], [ex - .8, y2, z2]]) k.cyl(X, Y, Z, .018, .75, 0xd6a645, { seg: 5 }); }
    const L = Math.hypot(run, rise), a = Math.atan2(rise, run); k.box(-ex + .8, rise / 2 + .85, -.9 - run / 2, .06, .06, L, 0x6f4527, { c: 1, rx: a }).box(ex - .8, rise * 1.5 + .85, -.9 - run / 2, .06, .06, L, 0x6f4527, { c: 1, rx: -a });
    k.box(0, rise - .16, -5.15, W - .2, .16, 1.45, 0xefe2c6).box(0, rise, -5.15, W - .2, .012, 1.45, c); for (let i = 0; i < 7; i++) k.cyl(-.9 + i * .3, rise, -4.42, .018, .8, 0xd6a645, { seg: 5 }); k.box(0, rise + .8, -4.42, 2, .06, .06, 0x6f4527);
  }
  if (o.last) { k.cyl(0, 2.2, -2.6, .012, 1, 0xd6a645, { seg: 5 }).tor(0, 2.15, -2.6, .55, .02, 0xd6a645, { rx: PI / 2, seg: 28 }); for (let i = 0; i < 10; i++) { const t = i * PI / 5; k.cyl(Math.cos(t) * .55, 2.16, -2.6 + Math.sin(t) * .55, .025, .1, 0xf4f2ec, { seg: 6 }).ball(Math.cos(t) * .55, 2.3, -2.6 + Math.sin(t) * .55, .04, 0xffe3a0, { g: 1, sy: 1.6, seg: 6 }).box(Math.cos(t) * .28, 2.15, -2.6 + Math.sin(t) * .28, .56, .012, .012, 0xd6a645, { c: 1, ry: -t }); } }
};

export function buildRoom({ type, seed, accent, desks, floor, last }) {
  const r = makeRng(seed + '|' + type), k = new Kit(r), a = accent ?? r.pick([0x4aa3ff, 0xf08a2c, 0x59c98c]);
  shell(k, type, r, type === 'studio' ? a : null, type === 'studio' ? r.pick(PAPERS) : undefined, floor);
  R[type](k, r, { accent: a, desks: desks || 1, floor, last });
  return k;
}
