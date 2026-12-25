// Soma Sans: our own typeface, drawn as pen strokes in code. No font files.
//
// How it works. A letter is a skeleton: the path the centre of a round pen travels. The stroke width IS the weight, so weight is a
// continuous number. Letters are written against named heights that already allow for the pen's thickness, so a bold and a light
// letter still stand on the same baseline and reach the same x-height.
//
// How to edit a letter. Find it in GLYPHS. Units: 1000 = the type size. y goes up, 0 is the baseline. x = 0 is the centre of the
// leftmost stroke. `width` is the distance to the centre of the rightmost stroke. `left` / `right` are the white space on each side.
//   M(x,y) lift and move · L(x,y) straight line · C(...) free bezier · Z() close
//   V(x,y) quarter curve that leaves vertically and lands horizontally · H(x,y) leaves horizontally and lands vertically
//   (both take two optional tensions: .55 is a true ellipse, more is squarer) · dot(x,y) a round dot
// Heights in `m`: B baseline, X x-height, C capital, A ascender, D descender. Small letters b x c a d = the same with overshoot, for
// round shapes and points, which must poke out a little to look level.

const XH = 522, CAP = 702, ASC = 748, DESC = -206, OVER = 11, REF = 82;
export const METRICS = { em: 1000, xHeight: XH, cap: CAP, ascender: ASC, descender: DESC, line: 1.34 };
const K = 0.578;    // house curve tension: a little fuller than an ellipse

/** Records strokes. Each stroke = start point + list of segments; 2 numbers = line, 6 = cubic. */
class Pen {
  constructor() { this.strokes = []; this.dots = []; this.x = this.y = 0; }
  M(x, y) { this.strokes.push({ x, y, seg: [], closed: false }); this.x = x; this.y = y; return this; }
  _add(s) { this.strokes[this.strokes.length - 1].seg.push(s); this.x = s[s.length - 2]; this.y = s[s.length - 1]; return this; }
  L(x, y) { return this._add([x, y]); }
  C(a, b, c, d, x, y) { return this._add([a, b, c, d, x, y]); }
  V(x, y, k1 = K, k2 = k1) { return this.C(this.x, this.y + (y - this.y) * k1, x - (x - this.x) * k2, y, x, y); }
  H(x, y, k1 = K, k2 = k1) { return this.C(this.x + (x - this.x) * k1, this.y, x, y - (y - this.y) * k2, x, y); }
  Z() { this.strokes[this.strokes.length - 1].closed = true; return this; }
  /** Closed oval, started at the top and drawn anticlockwise like handwriting. */
  oval(l, r, bot, top, k = K, my = (bot + top) / 2) { const cx = (l + r) / 2; return this.M(cx, top).H(l, my, k).V(cx, bot, k).H(r, my, k).V(cx, top, k).Z(); }
  /** A filled round dot, `big` times as wide as the stroke. */
  dot(x, y, w, big = 1.32) { this.dots.push({ x, y, r: w * big / 2 }); return this; }
  /** Draw something turned half a circle inside a box of width W and height HH (6 becomes 9). */
  turned(W, HH, f) { const q = new Pen(); f(q); for (const s of q.strokes) this.strokes.push({ x: W - s.x, y: HH - s.y, closed: s.closed, seg: s.seg.map(g => g.map((v, i) => (i % 2 ? HH : W) - v)) }); return this; }
}

// Repeated parts. Sharing them is what makes the letters look like one family.
const arch = (p, m, x0, W, from = 286) => p.M(x0, from).V(x0 + W * 0.53, m.x, 0.64, 0.6).H(x0 + W, 318, 0.58, 0.56).L(x0 + W, m.B);            // n m h
const bowlR = (p, m, W, top = m.x, bot = m.b) => { const y = (top + bot) / 2; return p.M(0, y + 34).V(W * 0.5, top, 0.6, 0.57).H(W, y).V(W * 0.5, bot).H(0, y - 34, 0.57, 0.6); };   // b p
const bowlL = (p, m, W, top = m.x, bot = m.b) => { const y = (top + bot) / 2; return p.M(W, y + 34).V(W * 0.5, top, 0.6, 0.57).H(0, y).V(W * 0.5, bot).H(W, y - 34, 0.57, 0.6); };   // d q g
/** The spine of s, S and ?: leaves heading down, turns onto a straight slope of `deg` degrees through the middle, turns down again.
 *  The three numbers were tuned to give the roundest possible turn (lowest peak curvature) without a visible corner. */
const spine = (p, x1, y1, deg) => {
  const x0 = p.x, y0 = p.y, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, t = Math.tan(deg * Math.PI / 180), hx = cx - x0, turn = (y0 - cy - Math.abs(hx) * t) * 0.985, ex = x0 + hx * 0.8, bx = x0 + hx * 0.48, Y = x => cy + Math.abs(cx - x) * t;
  return p.C(x0, y0 - turn, bx, Y(bx), ex, Y(ex)).L(2 * cx - ex, 2 * cy - Y(ex)).C(2 * cx - bx, 2 * cy - Y(bx), x1, y1 + turn, x1, y1);
};

/** character: [left space, width, right space, draw(pen, metrics, strokeWidth)] */
const GLYPHS = {
  // ---- lower case ----
  a: [44, 306, 70, (p, m) => p.M(30, 408).C(54, 462, 100, m.x, 160, m.x).H(306, 336, 0.6, 0.55).L(306, m.B).M(306, 298).L(182, 298).C(66, 298, 0, 250, 0, 165).V(134, m.b, 0.58, 0.55).C(226, m.b, 306, 84, 306, 190)],
  b: [72, 398, 42, (p, m) => bowlR(p.M(0, m.A).L(0, m.B), m, 398)],
  c: [42, 356, 30, (p, m) => p.M(356, 392).C(324, 454, 270, m.x, 206, m.x).H(0, 261).V(206, m.b).C(270, m.b, 324, 68, 356, 130)],
  d: [42, 398, 72, (p, m) => bowlL(p, m, 398).M(398, m.A).L(398, m.B)],
  e: [42, 396, 38, (p, m) => p.M(8, 270).L(396, 270).C(396, 402, 316, m.x, 202, m.x).H(0, 261).V(208, m.b).C(276, m.b, 330, 60, 366, 116)],
  f: [22, 226, 6, (p, m) => p.M(236, m.a - 4).C(222, m.a + 1, 208, m.a, 198, m.a).H(72, 580, 0.58, 0.5).L(72, m.B).M(0, m.X).L(214, m.X)],
  g: [42, 398, 72, (p, m) => bowlL(p, m, 398).M(398, m.X).L(398, -10).V(208, m.d, 0.58, 0.56).C(136, m.d, 82, -146, 46, -96)],
  h: [72, 322, 66, (p, m) => arch(p.M(0, m.A).L(0, m.B), m, 0, 322)],
  i: [72, 0, 72, (p, m, w) => p.M(0, m.X).L(0, m.B).dot(0, 676, w)],
  j: [58, 0, 72, (p, m, w) => p.M(0, m.X).L(0, -46).C(0, -128, -34, m.D, -92, m.D).dot(0, 676, w)],
  k: [72, 284, 20, (p, m) => p.M(0, m.A).L(0, m.B).M(268, m.X).L(0, 206).M(102, 304).L(284, m.B)],
  l: [72, 84, 24, (p, m) => p.M(0, m.A).L(0, 136).C(0, 70, 26, m.B, 84, m.B)],
  m: [72, 588, 66, (p, m) => { arch(p.M(0, m.X).L(0, m.B), m, 0, 294); arch(p, m, 294, 294); }],
  n: [72, 322, 66, (p, m) => arch(p.M(0, m.X).L(0, m.B), m, 0, 322)],
  o: [42, 414, 42, (p, m) => p.oval(0, 414, m.b, m.x)],
  p: [72, 398, 42, (p, m) => bowlR(p.M(0, m.X).L(0, m.D), m, 398)],
  q: [42, 398, 72, (p, m) => bowlL(p, m, 398).M(398, m.X).L(398, m.D)],
  r: [72, 188, 8, (p, m) => p.M(0, m.X).L(0, m.B).M(0, 276).C(0, 404, 62, m.x, 156, m.x).C(168, m.x, 178, m.x - 1, 188, m.x - 4)],
  s: [38, 308, 36, (p, m) => spine(p.M(286, 412).C(256, 462, 212, m.x, 158, m.x).H(16, 388, 0.6, 0.56), 308, 142, 21).V(154, m.b, 0.56, 0.6).C(92, m.b, 36, 60, 0, 116)],
  t: [20, 212, 24, (p, m) => p.M(70, 636).L(70, 156).C(70, 76, 108, m.B - 6, 176, m.B - 6).C(190, m.B - 6, 202, m.B - 4, 212, m.B).M(0, m.X).L(206, m.X)],
  u: [66, 322, 72, (p, m) => p.M(0, m.X).L(0, 204).V(322 * 0.47, m.b, 0.56, 0.58).H(322, 236, 0.6, 0.64).M(322, m.X).L(322, m.B)],
  v: [14, 348, 14, (p, m) => p.M(0, m.X).L(174, m.b).L(348, m.X)],
  w: [14, 588, 14, (p, m) => p.M(0, m.X).L(150, m.b).L(294, m.X - 6).L(438, m.b).L(588, m.X)],
  x: [18, 312, 18, (p, m) => p.M(6, m.X).L(312, m.B).M(306, m.X).L(0, m.B)],
  y: [14, 348, 14, (p, m) => p.M(0, m.X).L(174, m.B + 12).M(348, m.X).L(146, -58).C(116, -134, 82, m.D, 22, m.D)],
  z: [34, 288, 34, (p, m) => p.M(4, m.X).L(280, m.X).L(0, m.B).L(288, m.B)],

  // ---- capitals ----
  A: [12, 540, 12, (p, m) => p.M(0, m.B).L(270, m.c).L(540, m.B).M(82, 232).L(458, 232)],
  B: [80, 366, 40, (p, m) => p.M(0, m.B).L(0, m.C).L(186, m.C).H(330, 516, 0.6).V(186, 376, 0.6).M(0, 376).L(198, 376).H(366, 208, 0.6).V(198, m.B, 0.6).L(0, m.B)],
  C: [46, 494, 32, (p, m) => p.M(494, 540).C(446, 622, 370, m.c, 288, m.c).H(0, 351).V(288, m.b).C(370, m.b, 446, 80, 494, 162)],
  D: [80, 488, 46, (p, m) => p.M(0, m.B).L(0, m.C).L(188, m.C).H(488, 351, 0.58).V(188, m.B, 0.58).L(0, m.B)],
  E: [80, 344, 40, (p, m) => p.M(344, m.C).L(0, m.C).L(0, m.B).L(348, m.B).M(0, 364).L(304, 364)],
  F: [80, 336, 26, (p, m) => p.M(336, m.C).L(0, m.C).L(0, m.B).M(0, 344).L(294, 344)],
  G: [46, 516, 62, (p, m) => p.M(486, 550).C(440, 626, 368, m.c, 288, m.c).H(0, 351).V(284, m.b).C(424, m.b, 516, 130, 516, 270).L(516, 330).L(318, 330)],
  H: [80, 452, 80, (p, m) => p.M(0, m.C).L(0, m.B).M(452, m.C).L(452, m.B).M(0, 364).L(452, 364)],
  I: [84, 0, 84, (p, m) => p.M(0, m.C).L(0, m.B)],
  J: [24, 268, 78, (p, m) => p.M(268, m.C).L(268, 214).C(268, 96, 210, m.b, 130, m.b).C(70, m.b, 24, 66, 0, 128)],
  K: [80, 416, 18, (p, m) => p.M(0, m.C).L(0, m.B).M(396, m.C).L(0, 262).M(144, 406).L(416, m.B)],
  L: [80, 320, 26, (p, m) => p.M(0, m.C).L(0, m.B).L(320, m.B)],
  M: [80, 588, 80, (p, m) => p.M(0, m.B).L(0, m.C).L(294, 196).L(588, m.C).L(588, m.B)],
  N: [80, 462, 80, (p, m) => p.M(0, m.B).L(0, m.C).L(462, m.B).L(462, m.C)],
  O: [46, 580, 46, (p, m) => p.oval(0, 580, m.b, m.c)],
  P: [80, 354, 30, (p, m) => p.M(0, m.B).L(0, m.C).L(178, m.C).H(354, 478, 0.6).V(178, 292, 0.6).L(0, 292)],
  Q: [46, 580, 46, (p, m) => p.oval(0, 580, m.b, m.c).M(372, 190).L(560, 8)],
  R: [80, 372, 26, (p, m) => p.M(0, m.B).L(0, m.C).L(178, m.C).H(350, 484, 0.6).V(178, 308, 0.6).L(0, 308).M(196, 308).L(372, m.B)],
  S: [44, 412, 42, (p, m) => spine(p.M(384, 560).C(346, 628, 288, m.c, 212, m.c).H(20, 524, 0.6, 0.56), 412, 184, 22).V(206, m.b, 0.56, 0.6).C(124, m.b, 46, 74, 0, 152)],
  T: [22, 480, 22, (p, m) => p.M(0, m.C).L(480, m.C).M(240, m.C).L(240, m.B)],
  U: [76, 446, 76, (p, m) => p.M(0, m.C).L(0, 256).V(223, m.b, 0.57).H(446, 256, 0.57).L(446, m.C)],
  V: [12, 516, 12, (p, m) => p.M(0, m.C).L(258, m.b).L(516, m.C)],
  W: [12, 816, 12, (p, m) => p.M(0, m.C).L(207, m.b).L(408, m.C - 10).L(609, m.b).L(816, m.C)],
  X: [18, 458, 18, (p, m) => p.M(12, m.C).L(458, m.B).M(446, m.C).L(0, m.B)],
  Y: [12, 476, 12, (p, m) => p.M(0, m.C).L(238, 306).L(476, m.C).M(238, 306).L(238, m.B)],
  Z: [40, 416, 40, (p, m) => p.M(8, m.C).L(406, m.C).L(0, m.B).L(416, m.B)],

  // ---- figures ----
  0: [46, 410, 46, (p, m) => p.oval(0, 410, m.b, m.c, 0.6)],
  1: [60, 158, 92, (p, m) => p.M(0, 540).L(158, m.C).L(158, m.B)],
  2: [44, 366, 40, (p, m) => p.M(14, 536).C(40, 622, 104, m.c, 182, m.c).H(346, 514, 0.58, 0.54).C(346, 401, 271, 322, 186, 193 + m.B).L(0, m.B).L(366, m.B)],
  3: [40, 366, 42, (p, m) => p.M(22, 572).C(58, 636, 112, m.c, 180, m.c).H(334, 524, 0.58).V(180, 376, 0.58).L(136, 376).M(180, 376).H(366, 206, 0.58).V(178, m.b, 0.58).C(98, m.b, 34, 72, 0, 146)],
  4: [30, 408, 34, (p, m) => p.M(294, m.B).L(294, m.C).L(0, 206).L(408, 206)],
  5: [48, 362, 42, (p, m) => p.M(332, m.C).L(60, m.C).L(34, 372).C(74, 410, 124, 432, 182, 432).H(362, 232, 0.57).V(174, m.b, 0.57).C(96, m.b, 34, 72, 0, 142)],
  6: [46, 390, 44, (p, m) => six(p, m)],
  7: [36, 376, 24, (p, m) => p.M(0, m.C).L(376, m.C).L(128, m.B)],
  8: [44, 384, 44, (p, m) => p.oval(32, 352, 378, m.c, 0.565).oval(0, 384, m.b, 378, 0.565)],
  9: [44, 390, 46, (p, m) => p.turned(390, CAP, q => six(q, m))],

  // ---- punctuation ----
  ' ': [0, 0, 244 - REF, p => p],
  '.': [64, 0, 64, (p, m, w) => p.dot(0, m.B + w * 0.14, w)],
  ',': [58, 24, 60, (p, m, w) => p.M(24, m.B + w * 0.18).L(0, m.B - 118)],
  ':': [68, 0, 68, (p, m, w) => p.dot(0, m.B + w * 0.14, w).dot(0, m.X - 40, w)],
  ';': [62, 24, 64, (p, m, w) => p.M(24, m.B + w * 0.18).L(0, m.B - 118).dot(22, m.X - 40, w)],
  '!': [78, 0, 78, (p, m, w) => p.M(0, m.C).L(0, 236).dot(0, m.B + w * 0.14, w)],
  '?': [36, 316, 34, (p, m, w) => spine(p.M(0, 562).C(30, 632, 86, m.c, 156, m.c).H(312, 520, 0.58), 152, 232, 44).dot(152, m.B + w * 0.14, w)],
  "'": [62, 0, 62, (p, m) => p.M(0, m.C + 8).L(0, 520)],
  '"': [62, 142, 62, (p, m) => p.M(0, m.C + 8).L(0, 520).M(142, m.C + 8).L(142, 520)],
  '\u2018': [48, 36, 40, (p, m) => p.M(0, m.A).L(36, 556)],
  '\u2019': [40, 36, 48, (p, m) => p.M(36, m.A).L(0, 556)],
  '\u201C': [48, 184, 40, (p, m) => p.M(0, m.A).L(36, 556).M(148, m.A).L(184, 556)],
  '\u201D': [40, 184, 56, (p, m) => p.M(36, m.A).L(0, 556).M(184, m.A).L(148, 556)],
  '-': [50, 196, 50, p => p.M(0, 262).L(196, 262)],
  '\u2013': [44, 380, 44, p => p.M(0, 262).L(380, 262)],
  '\u2014': [36, 740, 36, p => p.M(0, 262).L(740, 262)],
  '(': [66, 126, 24, p => p.M(126, 772).C(40, 660, 0, 520, 0, 310).C(0, 100, 40, -40, 126, -152)],
  ')': [24, 126, 66, p => p.M(0, 772).C(86, 660, 126, 520, 126, 310).C(126, 100, 86, -40, 0, -152)],
  '/': [22, 300, 22, p => p.M(300, 752).L(0, -96)],
  '&': [44, 516, 16, (p, m) => p.M(516, m.B).L(150, 452).C(112, 494, 98, 526, 98, 562).C(98, 624, 146, m.c, 214, m.c).C(282, m.c, 326, 626, 326, 566).C(326, 488, 270, 446, 184, 396).C(72, 332, 0, 284, 0, 190).C(0, 94, 76, m.b, 184, m.b).C(332, m.b, 436, 146, 462, 316)],
  '+': [50, 380, 50, p => p.M(190, 452).L(190, 72).M(0, 262).L(380, 262)],
  '=': [50, 380, 50, p => p.M(0, 342).L(380, 342).M(0, 182).L(380, 182)],
  '\u00D7': [60, 296, 60, p => p.M(0, 410).L(296, 114).M(296, 410).L(0, 114)],
  '%': [44, 640, 44, (p, m) => p.oval(0, 224, 404, m.c, 0.58).M(520, m.C).L(120, m.B).oval(416, 640, m.b, 298, 0.58)],
  '\u00B7': [84, 0, 84, (p, m, w) => p.dot(0, 268, w)],
  '\u2022': [90, 0, 90, (p, m, w) => p.dot(0, 268, w, 1.9)],
  '\u2026': [64, 408, 64, (p, m, w) => p.dot(0, m.B + w * 0.14, w).dot(204, m.B + w * 0.14, w).dot(408, m.B + w * 0.14, w)],
  '\u2192': [50, 560, 50, p => p.M(0, 262).L(560, 262).M(386, 440).L(560, 262).L(386, 84)],
  '\u00B0': [50, 170, 50, (p, m) => p.oval(0, 170, m.c - 170, m.c, 0.5523)],
};
function six(p, m) { return p.M(322, m.C - 4).C(150, 610, 0, 440, 0, 232).V(196, m.b).H(390, 230).V(200, 430).C(100, 430, 18, 366, 2, 262); }

// ---- kerning: [left letters, right letters, units]. Later rows win. -----------------------------
const KERN = [
  ['A', 'TVWY', -62], ['A', 'vwy', -30], ['A', 'CGOQU', -14], ['TVWY', 'A', -62],
  ['T', 'acdegoqsmnpruvwxyz', -72], ['VWY', 'acdegoqs', -40], ['VWY', 'mnpru', -24], ['Y', 'acdegoqs', -58], ['TVWYPF', '.,\u2026', -84],
  ['LK', 'TVWY', -56], ['L', 'vwy', -36], ['L', '\u2019\u201D\'"', -70], ['KXk', 'acdegoqCGOQ', -20], ['R', 'TVWY', -14], ['P', 'A', -58], ['F', 'Aa', -34],
  ['r', 'acdegoq', -14], ['r', '.,', -56], ['vwy', '.,', -52], ['vwy', 'acdegoqs', -8], ['acdegoqsbp', 'vwy', -8], ['f', '\u2019\u201D\'"?!', 30], ['f', 'acdegoqs', -10], ['ft', 't', -4],
  ['\u201C\u2018', 'A', -50], ['.,', '\u201D\u2019', -40], ['DO', 'AVWY', -16], ['7', '.,4', -60], ['-\u2013', 'TVWY', -44], ['TVWY', '-\u2013', -52], ['1', '1', -16],
];
const kernMap = new Map();
for (const [l, r, v] of KERN) for (const a of l) for (const b of r) kernMap.set(a + b, v);

// ---- weight and optical size -----------------------------------------------------------------------
/** Weight 100..900 (like CSS) at a given size in pixels of a 1080-line picture -> stroke width in units of 1/1000 em.
 *  Small text gets a sturdier line, large titles a finer one. */
const opt = size => Math.max(-1, Math.min(1, Math.log2(Math.max(size, 1) / 44) / 1.8));   // -1 small, 0 at 44 px, 1 large
export const strokeOf = (weight = 400, size = 44) => { const o = opt(size), w = 18 + weight * 0.16; return w * (1 - o * (o < 0 ? 0.12 : 0.16)); };
/** Extra letter spacing for a size, in em/1000: looser when small, tighter when large. */
const spaceOf = size => { const o = opt(size); return o < 0 ? -o * 13 : -o * 20; };

// ---- building letters --------------------------------------------------------------------------------
const cache = new Map();
/** The finished skeleton of one letter for a stroke width: {adv, strokes, len}. */
function glyph(ch, w) {
  w = Math.round(w * 2) / 2; const key = ch + w; let g = cache.get(key); if (g) return g;
  let def = GLYPHS[ch]; if (!def) { const base = ch.normalize('NFD')[0]; def = GLYPHS[base] || GLYPHS[ch === '\u00A0' ? ' ' : '?']; }
  const h = w / 2, m = { B: h, X: XH - h, C: CAP - h, A: ASC - h, D: DESC + h }; m.b = m.B - OVER; m.x = m.X + OVER; m.c = m.C + OVER; m.a = m.A + OVER; m.d = m.D - OVER;
  const p = new Pen(), [ls, W, rs, draw] = def, grow = 1 + (w - REF) * 0.0011, tight = (w - REF) * 0.16; draw(p, m, w);           // bold letters are a little wider and set a little closer
  const ox = ls - tight + h, fx = x => ox + x * grow; let len = 0;
  for (const s of p.strokes) { s.x = fx(s.x); let x = s.x, y = s.y; s.len = []; for (const q of s.seg) { for (let i = 0; i < q.length; i += 2) q[i] = fx(q[i]); const l = segLen(x, y, q); s.len.push(l); len += l; x = q[q.length - 2]; y = q[q.length - 1]; } }
  for (const d of p.dots) d.x = fx(d.x);
  g = { adv: ls + rs - 2 * tight + W * grow + w, strokes: p.strokes, dots: p.dots, len }; cache.set(key, g); return g;
}
const at = (x0, y0, q, t) => { const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t; return [a * x0 + b * q[0] + c * q[2] + d * q[4], a * y0 + b * q[1] + c * q[3] + d * q[5]]; };
function segLen(x, y, q) { if (q.length === 2) return Math.hypot(q[0] - x, q[1] - y); let l = 0, px = x, py = y; for (let i = 1; i <= 12; i++) { const [a, b] = at(x, y, q, i / 12); l += Math.hypot(a - px, b - py); px = a; py = b; } return l; }
/** First part of a segment, up to `d` units along it. */
function cut(x, y, q, d, total) {
  if (q.length === 2) { const t = d / total; return [x + (q[0] - x) * t, y + (q[1] - y) * t]; }
  let l = 0, px = x, py = y, t = 1; for (let i = 1; i <= 24; i++) { const [a, b] = at(x, y, q, i / 24), s = Math.hypot(a - px, b - py); if (l + s >= d) { t = (i - 1 + (d - l) / (s || 1)) / 24; break; } l += s; px = a; py = b; }
  const mix = (a, b) => a + (b - a) * t, ax = mix(x, q[0]), ay = mix(y, q[1]), bx = mix(q[0], q[2]), by = mix(q[1], q[3]), cx = mix(q[2], q[4]), cy = mix(q[3], q[5]), dx = mix(ax, bx), dy = mix(ay, by), ex = mix(bx, cx), ey = mix(by, cy);
  return [ax, ay, dx, dy, mix(dx, ex), mix(dy, ey)];
}
/** Add a letter to the canvas path at (x,y) with scale s. `upto` = units of stroke to draw (Infinity = all of it). */
function trace(c, g, x, y, s, upto = Infinity) {
  const X = v => x + v * s, Y = v => y - v * s;
  for (const k of g.strokes) {
    if (upto <= 0) return; c.moveTo(X(k.x), Y(k.y)); let px = k.x, py = k.y, whole = true;
    for (let i = 0; i < k.seg.length; i++) {
      let q = k.seg[i]; const l = k.len[i]; if (l > upto) { q = cut(px, py, q, upto, l); whole = false; }
      if (q.length === 2) c.lineTo(X(q[0]), Y(q[1])); else c.bezierCurveTo(X(q[0]), Y(q[1]), X(q[2]), Y(q[3]), X(q[4]), Y(q[5]));
      upto -= l; if (!whole) return; px = q[q.length - 2]; py = q[q.length - 1];
    }
    if (k.closed) c.closePath();
  }
}

/** Where every letter goes: {width, glyphs:[{g,x,ch}], w (stroke in em/1000), s (px per unit)}. */
function layout(str, { size = 40, weight = 400, tracking = 0, optical = size } = {}) {
  const w = strokeOf(weight, optical), s = size / 1000, sp = spaceOf(optical) + tracking, out = []; let x = 0, prev = '';
  for (const ch of str) { const g = glyph(ch, w); if (prev) x += (sp + (kernMap.get(prev + ch) || 0)) * s; out.push({ g, x, ch }); x += g.adv * s; prev = ch; }
  return { width: x, glyphs: out, w, s };
}

// ---- public ------------------------------------------------------------------------------------------
/** Size of a line of text in pixels. `xs` = left edge of every character. Options as drawText. */
export function measureText(str, o = {}) { const l = layout(str, o), z = o.size || 40; return { width: l.width, ascent: ASC / 1000 * z, descent: -DESC / 1000 * z, cap: CAP / 1000 * z, xHeight: XH / 1000 * z, stroke: l.w * l.s, xs: l.glyphs.map(q => q.x) }; }

/** Write a line of text with its baseline at y. Returns its width.
 *  size px · weight 100..900 · color · align left|center|right · tracking em/1000 · alpha · reveal 0..1 writes it on like a pen ·
 *  optical = size to use for the small/large correction (default: size) · spread = extra stroke width in px (for shadows and halos). */
export function drawText(c, str, x, y, o = {}) {
  const { color = '#fff', align = 'left', alpha = 1, reveal = 1, spread = 0 } = o, l = layout(str, o); if (alpha <= 0 || reveal <= 0 || !str) return l.width;
  const x0 = x - (align === 'center' ? l.width / 2 : align === 'right' ? l.width : 0), lw = l.w * l.s + spread;
  c.save(); c.lineCap = c.lineJoin = 'round'; c.strokeStyle = color; c.globalAlpha *= alpha; c.lineWidth = lw;
  const dots = (q, k = 1) => { for (const d of q.g.dots) { const R = (d.r * l.s + spread / 2) * k, X = x0 + q.x + d.x * l.s; c.moveTo(X + R, y - d.y * l.s); c.arc(X, y - d.y * l.s, R, 0, 7); } };
  c.fillStyle = color;
  if (reveal >= 1) { c.beginPath(); for (const q of l.glyphs) trace(c, q.g, x0 + q.x, y, l.s); c.stroke(); c.beginPath(); for (const q of l.glyphs) if (q.g.dots.length) dots(q); c.fill(); }
  else {
    // A wave of pens: each letter starts a little after the one before it, and about five are being written at once.
    const A = c.globalAlpha, n = l.glyphs.length, over = Math.min(n, 5), head = reveal * (n - 1 + over); c.beginPath();
    for (let i = 0; i < n; i++) { const q = l.glyphs[i], r = (head - i) / over; if (r >= 1) trace(c, q.g, x0 + q.x, y, l.s); }
    c.stroke();
    for (let i = 0; i < n; i++) { const q = l.glyphs[i], r = (head - i) / over; if (r <= 0 || r >= 1) continue; const e = r * r * (3 - 2 * r); c.globalAlpha = A * Math.min(1, r * 4); c.lineWidth = lw * Math.min(1, 0.45 + r * 0.9); c.beginPath(); trace(c, q.g, x0 + q.x, y, l.s, e * q.g.len); c.stroke(); }
    c.globalAlpha = A; c.beginPath(); for (let i = 0; i < n; i++) { const q = l.glyphs[i], r = Math.min(1, (head - i) / over * 2 - 1); if (q.g.dots.length && r > 0) dots(q, r * (2 - r)); } c.fill();
  }
  c.restore(); return l.width;
}

/** Break text into lines no wider than maxWidth. balance:true evens the lines out instead of filling the first. */
export function wrapText(str, maxWidth, o = {}) {
  const words = str.split(/\s+/).filter(Boolean), W = s => measureText(s, o).width;
  const fill = max => { const out = []; let cur = ''; for (const w of words) { const t = cur ? cur + ' ' + w : w; if (cur && W(t) > max) { out.push(cur); cur = w; } else cur = t; } if (cur) out.push(cur); return out; };
  let lines = fill(maxWidth); if (!o.balance || lines.length < 2) return lines;
  let lo = maxWidth / lines.length, hi = maxWidth; for (let i = 0; i < 14; i++) { const mid = (lo + hi) / 2, t = fill(mid); if (t.length <= lines.length && t.every(s => W(s) <= maxWidth)) { hi = mid; } else lo = mid; }
  return fill(hi);
}
/** Every character the face can draw. */
export const CHARS = Object.keys(GLYPHS);
/** Skeleton of a letter, for tests and tools. */
export const glyphData = (ch, w = REF) => glyph(ch, w);
