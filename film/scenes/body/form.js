// The person: skin, muscles and soft skeleton hints, all modelled in code in the rest pose of rig.js and skinned to it.
//   1  anatomy fields   signed distance fields for body, head and hand (one field, meshed at three resolutions)
//   2  skinning         smooth analytic weights, so nothing tears at shoulders and hips
import { Field, meshField, smin, smax } from '../../../engine/sdf.js';
import { merge, tube, plane, instances, sphere as ball } from '../../../engine/geo.js';
import { clamp, lerp, smooth, add, sub, mul, mad, norm, cross, dot, dist, rgb, rng, mix3, noise3, len } from '../../../engine/math.js';
import { C } from '../../palette.js';
import { joint, tip, INDEX, BONES, HAND_DIR, skinPoint } from './rig.js';
import { footfalls } from './motion.js';
import { sideBySide } from '../neuron/compile.js';

// ---- 0. named sizes -----------------------------------------------------------------------------
export const CELL = { body: 0.0046, head: 0.0020, hand: 0.0016 };   // mesh resolution in metres
export const CUT = { neck: 1.522, wrist: -0.012 };                  // where the fine head and hand meshes take over (height; metres past the wrist)
const D = HAND_DIR, LAT = [-D[1], D[0], 0], Z = [0, 0, 1];   // left arm frame: along the arm, outwards, forwards
const SH = joint('uarmL'), WR = joint('handL');

// ---- 1. anatomy fields --------------------------------------------------------------------------
/** Limb or trunk with changing elliptical section. o + axis*h + X*cx + Zv*cz is the centre line; rows are [h, cx, cz, r+X, r-X, r+Z, r-Z], p = section power (2 ellipse, more = squarer). */
function loft(o, axis, X, Zv, rows, p = 2) {
  const N = 96, h0 = rows[0][0], h1 = rows[rows.length - 1][0], T = new Float32Array((N + 2) * 6), n = rows.length;
  for (let i = 0; i <= N + 1; i++) { const h = lerp(h0, h1, Math.min(i / N, 1)); let k = 0; while (k < n - 2 && h > rows[k + 1][0]) k++; const a = rows[Math.max(0, k - 1)], b = rows[k], c = rows[k + 1], d = rows[Math.min(n - 1, k + 2)], H = c[0] - b[0], u = (h - b[0]) / H, u2 = u * u, u3 = u2 * u;
    for (let j = 0; j < 6; j++) { const m1 = k ? (c[j + 1] - a[j + 1]) / (c[0] - a[0]) * H : c[j + 1] - b[j + 1], m2 = k + 2 < n ? (d[j + 1] - b[j + 1]) / (d[0] - b[0]) * H : c[j + 1] - b[j + 1]; T[i * 6 + j] = (2 * u3 - 3 * u2 + 1) * b[j + 1] + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * c[j + 1] + (u3 - u2) * m2; } }
  const [ox, oy, oz] = o, [ax, ay, az] = axis, [xx, xy, xz] = X, [zx, zy, zz] = Zv, s = N / (h1 - h0);
  return (x, y, z) => {
    const px = x - ox, py = y - oy, pz = z - oz, h = px * ax + py * ay + pz * az, hc = h < h0 ? h0 : h > h1 ? h1 : h, e = Math.abs(h - hc), q = (hc - h0) * s, i = q | 0, f = q - i, k = i * 6, L = j => T[k + j] + (T[k + j + 6] - T[k + j]) * f;
    const u = px * xx + py * xy + pz * xz - L(0), v = px * zx + py * zy + pz * zz - L(1), ru = u > 0 ? L(2) : L(3), rv = v > 0 ? L(4) : L(5), a = Math.abs(u) / ru, b = Math.abs(v) / rv; let d;
    if (p === 2) { const k0 = Math.sqrt(a * a + b * b), a1 = a / ru, b1 = b / rv, k1 = Math.sqrt(a1 * a1 + b1 * b1); d = k1 < 1e-6 ? -Math.min(ru, rv) : k0 * (k0 - 1) / k1; }
    else { const A = Math.pow(a, p), B = Math.pow(b, p), k0 = Math.pow(A + B, 1 / p); if (k0 < 1e-5) d = -Math.min(ru, rv); else { const g = Math.pow(k0, 1 - p), gu = a > 0 ? A / a / ru : 0, gv = b > 0 ? B / b / rv : 0; d = (k0 - 1) / (g * Math.sqrt(gu * gu + gv * gv)); if (d < -.5 * Math.min(ru, rv)) d = -.5 * Math.min(ru, rv); } }
    return e > 0 ? (d > 0 ? Math.sqrt(d * d + e * e) : Math.max(d, e)) : d;
  };
}
// The same primitives as engine/sdf.js, written with sqrt instead of hypot: about three times faster to mesh.
const sphere = (c, r) => (x, y, z) => { const a = x - c[0], b = y - c[1], d = z - c[2]; return Math.sqrt(a * a + b * b + d * d) - r; };
function cone(a, b, ra, rb = ra) { const [ax, ay, az] = a, bx = b[0] - ax, by = b[1] - ay, bz = b[2] - az, l2 = bx * bx + by * by + bz * bz || 1e-9, dr = rb - ra; return (x, y, z) => { const px = x - ax, py = y - ay, pz = z - az; let h = (px * bx + py * by + pz * bz) / l2; h = h < 0 ? 0 : h > 1 ? 1 : h; const u = px - bx * h, v = py - by * h, w = pz - bz * h; return Math.sqrt(u * u + v * v + w * w) - ra - dr * h; }; }
function ellipsoid(c, r, ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
  const [cx, cy, cz] = c, [[a0, a1, a2], [b0, b1, b2], [c0, c1, c2]] = ax, [ra, rb, rc] = r.map(v => 1 / v), m = Math.min(...r);
  return (x, y, z) => { const px = x - cx, py = y - cy, pz = z - cz, a = (px * a0 + py * a1 + pz * a2) * ra, b = (px * b0 + py * b1 + pz * b2) * rb, d = (px * c0 + py * c1 + pz * c2) * rc, k0 = Math.sqrt(a * a + b * b + d * d), u = a * ra, v = b * rb, w = d * rc, k1 = Math.sqrt(u * u + v * v + w * w); return k1 < 1e-9 ? -m : k0 * (k0 - 1) / k1; };
}
const pathK = (pts, r, k = 0.004) => { const s = pts.slice(1).map((p, i) => cone(pts[i], p, r[i], r[i + 1])); return (x, y, z) => { let d = s[0](x, y, z); for (let i = 1; i < s.length; i++) d = smin(d, s[i](x, y, z), k); return d; }; };
const axes = (y, z0 = Z) => { const Y = norm(y), X = norm(cross(Y, z0)); return [X, Y, cross(X, Y)]; };   // ellipsoid axes with its long side along y

/** Left hand in its own frame: d = along the hand from the wrist, f = towards the thumb, n = out of the palm. */
const toHand = p => { const q = sub(p, WR); return [dot(q, D), q[2], -dot(q, LAT)]; };
const FINGERS = ['index', 'middle', 'ring', 'little'];
const PALM = (() => {
  const N = [0, 0, 1], it = [], put = (f, k) => it.push({ f, k });
  put(loft([0, 0, 0], [1, 0, 0], [0, 1, 0], N, [
    [-0.024, 0, 0, .0230, .0225, .0140, .0140], [-.004, 0, 0, .0278, .0268, .0172, .0168], [0.012, .001, 0, .0305, .0288, .0180, .0168], [0.028, .002, .001, .0345, .0325, .0165, .0145], [0.052, .001, .002, .0385, .0390, .0145, .0125],
    [0.078, 0, .001, .0405, .0420, .0135, .0118], [0.094, -.001, 0, .0400, .0415, .0118, .0108], [0.103, -.001, 0, .0385, .0400, .0092, .0092]], 2.5), 0);
  put(ellipsoid([.036, .024, .0095], [.0170, .0370, .0150], axes([.86, .44, .10], N)), .018); put(ellipsoid([.043, -.0265, .0070], [.0145, .0380, .0135], axes([1, -.04, 0], N)), .018);      // thumb pad, little-finger pad
  put(cone([.022, .024, .004], [.054, .050, .001], .0165, .0128), .012); put(ellipsoid([.066, .040, .001], [.0150, .0270, .0062], axes([.80, .55, 0], N)), .016);                             // thumb base and its web
  for (const [f, d] of [[.030, .086], [.009, .090], [-.012, .087], [-.031, .080]]) put(ellipsoid([d, f, .0065], [.0135, .0105, .0072]), .014);                                              // pads under the knuckles
  for (const [f, d] of [[.0300, .093], [.0095, .097], [-.0115, .094], [-.0315, .086]]) { put(sphere([d, f, -.0035], .0092), .008); put(cone([d - .008, f, -.0078], [.035, f * .45, -.0098], .0030, .0016), .010); }   // knuckles and the tendons behind them
  put(ellipsoid([.004, -.019, -.0125], [.010, .008, .007]), .012); return it;                                                                                                            // wrist bump
})(), HOLLOW = ellipsoid([.060, .000, .0275], [.026, .015, .0155]);
const DIGITS = (() => {
  const R = { thumb: [.0128, .0112, .0104, .0082], index: [.0100, .0090, .0079, .0066], middle: [.0102, .0092, .0081, .0067], ring: [.0098, .0087, .0077, .0064], little: [.0088, .0077, .0068, .0056] };
  return ['thumb', ...FINGERS].map(nme => {
    const j = [1, 2, 3].map(i => toHand(joint(nme + i + 'L'))), e = toHand(tip(nme + '3L')), r = R[nme], ax = norm(sub(e, j[2])), N = nme === 'thumb' ? norm(cross(ax, cross([0, -.8, .6], ax))) : [0, 0, 1], A = [ax, norm(cross(N, ax)), N], it = [], put = (f, k) => it.push({ f, k });
    put(cone(j[0], j[1], r[0], r[1]), 0); put(cone(j[1], j[2], r[1], r[2]), .003); put(cone(j[2], mad(e, ax, -.0035), r[2], r[3]), .003);
    put(sphere(mad(j[1], N, -.0010), r[1] * 1.02), .006); put(sphere(mad(j[2], N, -.0006), r[2] * 1.01), .005);                                                                            // joints
    for (const [a, b, s] of [[j[0], j[1], .62], [j[1], j[2], .5]]) put(ellipsoid(mad(mix3(a, b, s), N, r[1] * .16), [dist(a, b) * .46, r[1] * .90, r[1] * .90], A), .008);              // soft segments on the palm side
    put(ellipsoid(mad(mad(e, ax, -.0085), N, .0018), [.0130, r[3] * 1.12, r[3] * 1.02], A), .005); return it;                                                                             // finger pulp
  });
})();
DIGITS.nails = ['thumb', ...FINGERS].map((n, i) => { const e = toHand(tip(n + '3L')), j = toHand(joint(n + '3L')), ax = norm(sub(e, j)), r = [.0092, .0074, .0076, .0072, .0063][i], pad = n === 'thumb' ? norm(cross(ax, cross([0, -.8, .6], ax))) : [0, 0, 1], up = mul(norm(sub(pad, mul(ax, dot(pad, ax)))), -1); return { ax, up, side: norm(cross(up, ax)), c: mad(mad(e, ax, -.0058), up, r * .92), w: r * .90, l: r * .98 }; });
const WEBS = [[.106, .0195], [.108, -.0015], [.103, -.0225]].map(([d, f]) => ({ f: ellipsoid([d - .004, f, -.0005], [.0085, .0052, .0050]), k: .001 }));
const palmField = (d, f, n) => { let v = 1e9; for (const it of PALM) v = smin(v, it.f(d, f, n), it.k); return smax(v, -HOLLOW(d, f, n), .016); };
/** Fold a hand-frame function into world rest space (left side; use -x for the right). */
const handAt = f => (x, y, z) => { const px = x - WR[0], py = y - WR[1]; return f(px * D[0] + py * D[1], z - WR[2], -(px * LAT[0] + py * LAT[1])); };
/** The whole hand as a Field, so the mesher only looks at the parts near each block. Fingers blend into the palm but never into each other. */
class HandField extends Field {
  constructor() { super(); this.all = { palm: PALM, webs: WEBS, digits: DIGITS, hollow: true, arm: true }; this.arm = loft(SH, D, LAT, Z, armRows); }
  _eval(A, x, y, z) {
    const px = x - WR[0], py = y - WR[1], d = px * D[0] + py * D[1], f = z - WR[2], n = -(px * LAT[0] + py * LAT[1]); let v = 1e9, w = 1e9, m = 1e9;
    for (const it of A.palm) v = smin(v, it.f(d, f, n), it.k); if (A.hollow) v = smax(v, -HOLLOW(d, f, n), .016);
    for (const it of A.webs) w = Math.min(w, it.f(d, f, n)); v = smin(v, w, .006);
    for (const g of A.digits) { let u = 1e9; for (const it of g) u = smin(u, it.f(d, f, n), it.k); m = smin(m, u, .0012); } v = smin(v, m, .0075);
    if (A.arm) v = smin(v, this.arm(x, y, z), .006);
    v = Math.max(v, Math.min(.0010 - Math.abs(f - .0195 - .0156 * (d - .093)), d - .1135));                                  // index and middle finger rest so close together that the mesh would grow them into one skin, which tears when they part
    return Math.max(v, -.022 - d);
  }
  prepare(x, y, z, R) {
    const px = x - WR[0], py = y - WR[1], d = px * D[0] + py * D[1], f = z - WR[2], n = -(px * LAT[0] + py * LAT[1]), V = its => its.map(it => it.f(d, f, n)), p = V(PALM), w = V(WEBS), g = DIGITS.map(V), a = this.arm(x, y, z), lim = Math.min(...p, ...w, ...g.flat(), a) + 2 * R + .016;
    this.active = { palm: PALM.filter((_, i) => p[i] <= lim), webs: WEBS.filter((_, i) => w[i] <= lim), digits: DIGITS.map((G, i) => G.filter((_, k) => g[i][k] <= lim)).filter(G => G.length), hollow: HOLLOW(d, f, n) < 2 * R + .02, arm: a <= lim }; return this;
  }
  at(x, y, z) { return this._eval(this.active || this.all, x, y, z); }
  full(x, y, z) { return this._eval(this.all, x, y, z); }
}

const armRows = [
  [-.022, -.004, 0, .034, .038, .040, .040], [.02, .000, 0, .046, .043, .047, .047], [.07, .001, .001, .0455, .042, .0485, .048], [.12, .000, .002, .0420, .040, .0480, .0475], [.17, 0, .002, .0395, .039, .0480, .0465], [.22, 0, .001, .0385, .0385, .0430, .0420],
  [.265, 0, 0, .0400, .0400, .0360, .0375], [.300, 0, .0005, .0410, .0405, .0345, .0355], [.335, 0, .003, .0425, .0410, .0400, .0350], [.375, 0, .005, .0415, .0395, .0415, .0340], [.42, 0, .007, .0370, .0355, .0385, .0325], [.47, 0, .009, .0300, .0290, .0340, .0300], [.515, 0, .0105, .0238, .0232, .0308, .0282], [.545, 0, .0115, .0205, .0205, .0300, .0288], [.560, 0, .012, .0192, .0192, .0292, .0284], [.580, 0, .012, .0140, .0140, .0230, .0225]];

export function bodyField() {
  const F = new Field(), one = (f, k = .02, op = 'union') => F.add(f, { k, op }), two = (f, k = .02, op = 'union') => { F.add(f, { k, op }); F.add((x, y, z) => f(-x, y, z), { k, op }); };
  const UP = [0, 1, 0], X = [1, 0, 0], sym = r => r.map(([y, cz, rx, f, b]) => [y, 0, cz, rx, rx, f, b]);
  // trunk
  one(loft([0, 0, 0], UP, X, Z, sym([[.842, .004, .050, .052, .060], [.862, .000, .104, .074, .080], [.90, -.004, .152, .088, .090], [.96, -.007, .160, .097, .088], [1.02, -.007, .152, .100, .077], [1.08, -.006, .144, .099, .072], [1.13, -.007, .139, .099, .074], [1.19, -.009, .142, .105, .082], [1.26, -.011, .150, .112, .094], [1.32, -.012, .157, .113, .101], [1.375, -.015, .159, .105, .102], [1.42, -.019, .143, .088, .094], [1.455, -.024, .108, .066, .078], [1.485, -.027, .066, .050, .062]]), 2.3), 0);
  one(loft([0, 0, 0], UP, X, Z, sym([[1.43, -.034, .056, .050, .058], [1.48, -.026, .0495, .0480, .0560], [1.52, -.018, .0445, .0465, .0535], [1.57, -.010, .0440, .0460, .0560], [1.62, .000, .0490, .0440, .0650], [1.665, .004, .0560, .0400, .0800]]), 2.1), .040);
  two(pathK([[.020, 1.590, -.044], [.028, 1.545, -.038], [.070, 1.488, -.036], [.158, 1.446, -.026]], [.016, .023, .032, .030], .03), .050); two(ellipsoid([.070, 1.438, -.052], [.080, .040, .046], axes([-.35, .94, 0])), .050); two(cone([.050, 1.455, .012], [.150, 1.440, .000], .030, .030), .045);   // trapezius, top of the back, hollow behind the collar bone filled
  two(pathK([[.018, 1.450, .043], [.075, 1.459, .043], [.125, 1.466, .021], [.176, 1.458, -.006]], [.0085, .0072, .0068, .0095], .02), .020);                                          // clavicle
  two(wire([[.012, 1.462, .034], [.028, 1.520, .020], [.0405, 1.590, -.014], [.0525, 1.640, -.030]], [.0070, .0090, .0088, .0080], 8), .026);                                                                     // sternomastoid
  one(ellipsoid([0, 1.466, .050], [.013, .016, .014]), .022, 'cut');                                                                                                                  // notch between the clavicles
  two(ellipsoid([.080, 1.382, .050], [.090, .060, .034], axes([.35, .93, -.10])), .072); two(cone([.100, 1.388, .044], [.196, 1.392, .008], .030, .027), .045);                      // pectorals and the front fold of the armpit
  two(ellipsoid([.090, 1.365, -.072], [.058, .080, .028], axes([-.22, .95, .16])), .045); two(cone([.120, 1.290, -.045], [.192, 1.385, -.034], .040, .030), .045);                   // shoulder blade and back fold
  one(pathK([[0, 1.43, -.126], [0, 1.30, -.128], [0, 1.12, -.097], [0, 1.02, -.100]], [.004, .006, .008, .005], .01), .045, 'cut');                                                   // spine furrow
  two(cone([.030, 1.28, -.084], [.036, 1.02, -.060], .020, .022), .055);                                                                                                              // erector spinae
  one(pathK([[0, 1.37, .112], [0, 1.24, .118], [0, 1.09, .108]], [.002, .005, .003], .01), .024, 'cut');                                                                              // midline
  two(ellipsoid([.077, .925, -.056], [.080, .088, .062], axes([.18, .98, 0])), .045); one(cone([0, .955, -.133], [0, .855, -.118], .005, .009), .034, 'cut');                         // glutes
  two(ellipsoid([.120, .955, -.004], [.042, .088, .060]), .070); two(sphere([.108, 1.018, .054], .0120), .055);                                                                                                                      // hip
  two(wire([[.014, 1.262, .092], [.052, 1.226, .087], [.098, 1.178, .056]], [.0020, .0026, .0020], 6), .055); two(wire([[.060, 1.235, .112], [.066, 1.12, .108], [.048, 1.00, .110]], [.0030, .0045, .0020], 6), .034, 'cut');   // rib arch, edge of the abdominals
  // arm
  two(loft(SH, D, LAT, Z, armRows), .036);
  two(ellipsoid(mad(mad(SH, D, .046), LAT, .006), [.0455, .090, .0515], axes(D)), .038);                                                                                              // deltoid
  two(ellipsoid(mad(mad(SH, D, .165), Z, .017), [.030, .072, .032], axes(D)), .022); two(ellipsoid(mad(mad(mad(SH, D, .130), Z, -.017), LAT, .006), [.031, .085, .030], axes(D)), .022);   // biceps, triceps
  two(ellipsoid(mad(mad(mad(SH, D, .345), Z, .018), LAT, .014), [.022, .062, .024], axes(D)), .022); two(ellipsoid(mad(mad(mad(SH, D, .365), Z, .002), LAT, -.016), [.024, .062, .027], axes(D)), .022);   // forearm groups
  two(sphere(mad(mad(SH, D, .300), Z, -.0265), .0125), .024); two(sphere(mad(mad(SH, D, .288), LAT, -.0315), .0110), .026);                                                           // elbow
  two(handAt(palmField), .006);                                                                                                                                                        // enough of the hand for a perfect join
  // leg
  const LX = [1, 0, 0]; two(loft([0, 0, 0], UP, LX, Z, [
    [.075, .106, -.021, .029, .029, .031, .034], [.10, .106, -.021, .0290, .0290, .0310, .0330], [.14, .106, -.020, .0300, .0295, .0310, .0320], [.19, .106, -.018, .0350, .0340, .0335, .0355], [.25, .105, -.016, .0420, .0410, .0355, .0435], [.31, .1045, -.013, .0475, .0480, .0375, .0520], [.36, .104, -.010, .0505, .0510, .0390, .0560], [.41, .1035, -.006, .0500, .0500, .0405, .0540], [.455, .103, .000, .0485, .0490, .0430, .0490],
    [.50, .103, .006, .0490, .0505, .0460, .0480], [.545, .1025, .007, .0520, .0535, .0520, .0520], [.60, .101, .006, .0580, .0585, .0610, .0560], [.67, .100, .003, .0655, .0660, .0725, .0640], [.75, .098, .000, .0720, .0750, .0815, .0735], [.82, .096, -.003, .0765, .0850, .0865, .0810], [.87, .094, -.006, .0790, .0880, .0880, .0850], [.92, .092, -.008, .0720, .0760, .0790, .0780], [.96, .092, -.008, .0480, .0500, .0500, .0520]]), .040);
  two(ellipsoid([.087, .352, -.044], [.0270, .078, .0260], axes([-.02, 1, .02])), .025); two(ellipsoid([.124, .372, -.042], [.0245, .072, .0240]), .025);                              // calf heads
  two(pathK([[.105, .245, -.050], [.106, .13, -.054], [.107, .055, -.062]], [.010, .0072, .0105], .02), .020);                                                                        // achilles
  two(ellipsoid([.103, .497, .0260], [.0300, .054, .0215]), .026);                                                                                                                     // kneecap: its ends lie inside the leg, or each would show as a dark pit in the cloth
  two(ellipsoid([.080, .568, .030], [.024, .046, .026]), .035); two(ellipsoid([.127, .596, .030], [.022, .055, .026]), .035);                                                          // vastus teardrop
  two(sphere([.0770, .087, -.016], .0105), .014); two(sphere([.1365, .077, -.026], .0100), .014);                                                                                      // ankle bones
  // foot, in a frame turned out by six degrees: a forwards, s outwards
  const AN = joint('footL'), FW = norm([.016, 0, .162]), SD = [FW[2], 0, -FW[0]], P = (a, s, y) => add(mad(mad([AN[0], 0, AN[2]], FW, a), SD, s), [0, y, 0]), fa = [SD, UP, FW];
  two(ellipsoid(P(-.030, .000, .034), [.0300, .0340, .0340], fa), .022); two(pathK([P(-.004, 0, .072), P(.040, -.004, .058), P(.085, -.007, .040), P(.125, -.006, .024)], [.029, .0275, .0235, .0165], .03), .026);
  two(ellipsoid(P(.110, -.001, .0195), [.0445, .0170, .0480], fa), .022); two(cone(P(-.01, .017, .022), P(.110, .032, .015), .021, .014), .022);
  for (const [a0, s0, a1, s1, r0, r1] of [[.140, -.0265, .190, -.0215, .0140, .0118], [.143, -.0035, .190, -.0020, .0100, .0086], [.138, .0115, .179, .0130, .0095, .0082], [.130, .0245, .166, .0260, .0090, .0078], [.119, .0360, .149, .0370, .0085, .0076]]) two(pathK([P(a0, s0, .0150), P(lerp(a0, a1, .55), lerp(s0, s1, .55), .0165), P(a1, s1, .0095)], [r0, r0 * .94, r1], .006), .0045);
  two(ellipsoid(P(.045, -.040, .004), [.018, .017, .040], fa), .022, 'cut');                                                                                                         // arch
  headForms(one, two);
  F.add((x, y, z) => .0015 - y, { k: .010, op: 'and' });                                                                                                                              // flat soles
  return F;
}

/** Smooth wire: a Catmull-Rom curve through pts with a radius per point, for rims, lips and brows. */
function wire(pts, r, n = 12) {
  const S = Array.from({ length: n + 1 }, (_, i) => { const x = i / n * (pts.length - 1), k = Math.min(pts.length - 2, x | 0), u = x - k, q = j => pts[clamp(j, 0, pts.length - 1)], a = q(k - 1), b = q(k), c = q(k + 1), d = q(k + 2); return [...[0, 1, 2].map(m => .5 * (2 * b[m] + (c[m] - a[m]) * u + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * u * u + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * u * u * u)), lerp(r[k], r[k + 1], u * u * (3 - 2 * u))]; });
  const s = S.slice(1).map((b, i) => cone(S[i], b, S[i][3], b[3])); return (x, y, z) => { let d = 1e9; for (let i = 0; i < n; i++) { const v = s[i](x, y, z); if (v < d) d = v; } return d; };
}
/** Skull and forehead as centre and half axes. Hair grows along these two. */
const SKULL = [[[0, 1.7105, -.0115], [.0740, .0880, .0950]], [[0, 1.7260, .0200], [.0600, .0560, .0650]]];
/** Head and face. The creases between the lids and between the lips are far finer than the mesh, so the skin shader draws those (LID, LIP below). */
function headForms(one, two) {
  const UP = [0, 1, 0], X = [1, 0, 0], sym = r => r.map(([y, cz, rx, front, back]) => [y, 0, cz, rx, rx, front - cz, back + cz]), W = (pts, r, bl, op, n) => two(wire(pts, r, n), bl, op);
  SKULL.forEach(([c, r], i) => one(ellipsoid(c, r), i ? .030 : .020)); two(ellipsoid([.0800, 1.7180, .0500], [.0200, .0300, .0260]), .026, 'cut');                                        // skull, forehead, the shallow plane of the temple
  // face mask: height, centre depth, half width, front, back
  one(loft([0, 0, 0], UP, X, Z, sym([[1.571, .042, .0150, .0600, -.010], [1.582, .038, .0265, .0735, .000], [1.600, .030, .0385, .0765, .020], [1.620, .021, .0480, .0795, .040], [1.645, .014, .0575, .0800, .056], [1.668, .010, .0625, .0790, .066], [1.688, .008, .0635, .0795, .068], [1.708, .006, .0615, .0835, .066], [1.735, .004, .0560, .0820, .060], [1.762, .002, .0440, .0660, .040]]), 2.2), .022);
  W([[.004, 1.5815, .0620], [.0290, 1.5915, .0440], [.0450, 1.6140, .0120], [.0535, 1.6540, -.0060]], [.0110, .0116, .0106, .0090], .030, undefined, 26);                                                // jaw line
  one(ellipsoid([0, 1.5870, .0670], [.0175, .0125, .0160]), .020); one(cone([-.010, 1.6035, .0905], [.010, 1.6035, .0905], .0030, .0030), .014, 'cut');                                   // chin, and the soft fold above it
  two(wire([[.0340, 1.6625, .0640], [.0510, 1.6680, .0450], [.0600, 1.6715, .0160]], [.0100, .0096, .0060], 12), .028); two(ellipsoid([.0330, 1.6450, .0550], [.0200, .0220, .0205]), .028);   // cheekbone with its arch to the ear, cheek
  two(ellipsoid([.0725, 1.6370, .0400], [.0160, .0180, .0230]), .019, 'cut');                                                                                                            // hollow under the cheekbone
  W([[.0070, 1.7000, .0815], [.0250, 1.7045, .0765], [.0420, 1.7020, .0610], [.0520, 1.6920, .0450]], [.0055, .0062, .0058, .0045], .017);                                                // brow, down to the outer corner of the eye
  two(ellipsoid([.0310, 1.6880, .0985], [.0205, .0105, .0190], axes([.10, 1, 0])), .015, 'cut');                                                                                        // eye sockets
  two(ellipsoid([.0322, 1.6846, .0650], [.0172, .0128, .0156]), .0050); two(wire([[.0190, 1.6735, .0725], [.0320, 1.6708, .0735], [.0450, 1.6745, .0640]], [.0030, .0036, .0030], 6), .012);   // closed lids over the eyeballs, soft lower lid
  // nose: one solid wedge that grows out of the face, with sloping sides
  one(loft([0, 0, 0], UP, X, Z, [[1.634, .066, .0060, .0150], [1.6375, .068, .0088, .0225], [1.6430, .068, .0106, .0310], [1.6500, .068, .0104, .0335], [1.6600, .068, .0088, .0292], [1.6720, .068, .0078, .0240], [1.6850, .068, .0074, .0192], [1.6980, .068, .0084, .0162], [1.708, .068, .0100, .0165]].map(([y, cz, w, f]) => [y, 0, cz, w, w, f, .020]), 2), .012);
  two(cone([.0085, 1.6900, .0700], [.0125, 1.6520, .0775], .0060, .0088), .014);                                                                                                        // sides of the nose
  one(ellipsoid([0, 1.6488, .0930], [.0098, .0086, .0104]), .009); two(ellipsoid([.0118, 1.6446, .0850], [.0056, .0066, .0098]), .0080);                                                // tip, wings
  two(ellipsoid([.0058, 1.6352, .0905], [.0034, .0034, .0055]), .0035, 'cut');                                                                                                          // nostrils
  // mouth: calm, corners a touch up
  one(ellipsoid([0, 1.6210, .0640], [.0290, .0195, .0205]), .022); one(cone([0, 1.6300, .0905], [0, 1.6350, .0920], .0022, .0018), .006, 'cut');
  W([[-.0010, 1.6256, .0838], [.0055, 1.6268, .0838], [.0130, 1.6256, .0805], [.0240, 1.6222, .0705]], [.0044, .0046, .0038, .0014], .0055);
  W([[-.0010, 1.6156, .0828], [.0090, 1.6160, .0812], [.0170, 1.6182, .0770], [.0240, 1.6214, .0700]], [.0058, .0056, .0040, .0012], .0055);
  // ear: thin plate, folded rim, hollow, lobe
  const E0 = [.0722, 1.6752, -.0140], ES = .90, ex = norm([.90, .04, -.42]), ey = norm([.08, .985, -.14]), ez = norm(cross(ex, ey)), e = (u, v, w) => add(add(mul(ez, u * ES), mul(ey, v * ES)), add(mul(ex, w), E0));
  two(ellipsoid(e(.001, .002, .0000), [.0044, .0245, .0140], [ex, ey, ez]), .010); two(wire([e(.0105, .002, .0025), e(.0130, .014, .0048), e(.0070, .0262, .0060), e(-.0060, .0262, .0070), e(-.0145, .0130, .0076), e(-.0130, -.0040, .0070), e(-.0040, -.0180, .0042), e(.0045, -.0225, .0018)], [.0022, .0025, .0027, .0028, .0027, .0026, .0030, .0036], 22), .0045);
  two(wire([e(.0050, .0150, .0042), e(-.0050, .0100, .0052), e(-.0055, -.0050, .0051), e(.0025, -.0130, .0043)], [.0018, .0024, .0024, .0020]), .0050); two(ellipsoid(e(.0035, .0000, .0055), [.0045, .0085, .0055], [ex, ey, ez]), .0035, 'cut'); two(ellipsoid(e(.0118, -.001, .0035), [.0030, .0052, .0034], [ex, ey, ez]), .004);
}

// ---- 2. skinning --------------------------------------------------------------------------------
const B = n => INDEX[n], bell = (x, a, b) => smooth(a, b, x);
/** Bone weights of a rest-pose point as [[bone, weight], ...] (four at most, always summing to one). Smooth everywhere. */
export function skinWeights(p) {
  const S = p[0] >= 0 ? 'L' : 'R', q = [Math.abs(p[0]), p[1], p[2]], W = [], r = sub(q, SH), s = dot(r, D), lat = dot(r, LAT);
  // how much of the point belongs to the arm: a wide blend over the shoulder that narrows into the armpit
  const low = smooth(.02, .13, s), edge = lerp(-.030, -.060, low), wid = lerp(.046, .010, low), arm = smooth(edge - wid, edge + wid, lat) * smooth(-.066, .046, s + .35 * lat);
  if (arm > 0) {
    if (s > .50) { const h = toHand(q), hd = smooth(-.026, .020, h[0]); if (hd > 0) { const f = fingerWeights(h, S); for (const [b, w] of f) W.push([b, w * hd]); } if (hd < 1) W.push([B('farm' + S), 1 - hd]); }
    else { const e = smooth(.300 - .034, .300 + .034, s + r[2] * .25); W.push([B('farm' + S), arm * e], [B('uarm' + S), arm * (1 - e)]); }
  }
  let rest = 1 - W.reduce((a, b) => a + b[1], 0); if (rest <= 1e-4) return top4(W);
  const leg = q[1] < 1.02 ? smooth(.100, -.055, (q[1] - .885) - (q[0] - .09) * .45 + r[2] * 0) : 0;
  if (leg > 0 && q[1] < 1.02) {
    const o = smooth(-.014, .014, p[0]), kn = smooth(.555, .455, q[1] + (q[2] - .005) * -.15), an = smooth(.115, .055, q[1] - (q[2] + .02) * .55), w = rest * leg, sides = [['L', o], ['R', 1 - o]];
    for (const [T, k] of sides) if (k > .001) W.push([B('thigh' + T), w * k * (1 - kn)], [B('shin' + T), w * k * kn * (1 - an)], [B('foot' + T), w * k * kn * an]);
    rest *= 1 - leg;
  }
  if (rest > 1e-4) {
    const y = q[1] - q[2] * .1, cl = smooth(.05, .15, q[0]) * smooth(1.36, 1.44, y) * smooth(1.60, 1.50, y) * .75, up = [['pelvis', 1.06, .06], ['spine1', 1.20, .06], ['spine2', 1.335, .06], ['chest', 1.485, .035], ['neck', 1.585, .032], ['head', 9, 1]]; let left = rest * (1 - cl), below = 1; if (cl > 0) W.push([B('clav' + S), rest * cl]);
    const yy = y + (y > 1.5 ? (q[2] + .01) * -.42 : 0); for (const [n, h, k] of up) { const a = smooth(h + k, h - k, yy), w = below * a; if (w > .001) W.push([B(n), left * w]); below *= 1 - a; }
  }
  return top4(W);
}
const top4 = W => { const m = new Map(); for (const [b, w] of W) m.set(b, (m.get(b) || 0) + w); const L = [...m].sort((a, b) => b[1] - a[1]).slice(0, 4), s = L.reduce((a, b) => a + b[1], 0); return L.map(([b, w]) => [b, w / s]); };
const FJ = Object.fromEntries(['thumb', ...FINGERS].map(n => [n, [...[1, 2, 3].map(i => toHand(joint(n + i + 'L'))), toHand(tip(n + '3L'))]]));
function fingerWeights(h, S) {
  // every digit that is close enough has a say, so the skin between two fingers follows both
  const near = []; let dm = 1e9; for (const n in FJ) { const J = FJ[n]; let bd = 1e9; for (let i = 0; i < 3; i++) { const a = J[i], b = J[i + 1], ab = sub(b, a), t = clamp(dot(sub(h, a), ab) / dot(ab, ab)); bd = Math.min(bd, dist(h, mad(a, ab, t))); } near.push([n, bd]); dm = Math.min(dm, bd); }
  let sum = 0; const got = near.map(([n, d]) => { const k = Math.max(0, 1 - (d - dm) / (n === 'thumb' || near[0][1] === dm ? .018 : lerp(.0060, .0010, smooth(.098, .110, h[0])))); sum += k * k; return [n, d, k * k]; }).filter(x => x[2] > 0), out = new Map(), put = (b, w) => w > .001 && out.set(b, (out.get(b) || 0) + w);
  for (const [n, bd, g] of got) {
    const J = FJ[n], T = n === 'thumb', u = [0, 1, 2].map(i => { const t = norm(sub(J[i + 1], J[i])), back = i ? norm(sub(J[i], J[i - 1])) : t; return dot(sub(h, J[i]), norm(add(t, back))); });
    const w = T ? [.018, .0085, .0075] : [.0105, .0065, .0055], o = T ? [.006, 0, 0] : [.004, .0005, .0005], k = u.map((v, i) => smooth(-w[i], w[i], v - o[i])), G = g / sum;
    if (T) k[0] *= smooth(.036, .012, bd); else k[0] *= smooth(-.001, .010, h[0] - J[0][0] + .006); k[1] *= k[0]; k[2] *= k[1];
    put(B('hand' + S), G * (1 - k[0])); put(B(n + '1' + S), G * (k[0] - k[1])); put(B(n + '2' + S), G * (k[1] - k[2])); put(B(n + '3' + S), G * k[2]);
  }
  return [...out];
}
export function skinMesh(g) { const n = g.pos.length / 3; g.skI = new Float32Array(n * 4); g.skW = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const w = skinWeights([g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]]); for (let k = 0; k < w.length; k++) { g.skI[i * 4 + k] = w[k][0]; g.skW[i * 4 + k] = w[k][1]; } } return g; }
const SWAP = BONES.map(b => INDEX[b.name.endsWith('L') ? b.name.slice(0, -1) + 'R' : b.name.endsWith('R') ? b.name.slice(0, -1) + 'L' : b.name]);
/** Mirror a skinned left-side geometry to the right side. */
export function mirror(g) { const o = { ...g, pos: g.pos.slice(), nrm: g.nrm.slice(), idx: g.idx.slice(), skI: g.skI.slice() }; for (let i = 0; i < o.pos.length; i += 3) { o.pos[i] *= -1; o.nrm[i] *= -1; } for (let i = 0; i < o.idx.length; i += 3) { const t = o.idx[i + 1]; o.idx[i + 1] = o.idx[i + 2]; o.idx[i + 2] = t; } for (let i = 0; i < o.skI.length; i++) o.skI[i] = SWAP[o.skI[i]]; return o; }
/** Mesh the left half of a symmetric field on a grid whose first cell column straddles x = 0: those vertices land exactly on the midline, so half and mirror image close without a seam. */
export function halfMesh(F, lo, hi, h, opt) { const g = meshField(F, [[-h / 2, lo[1], lo[2]], hi], h, opt); for (let i = 0; i < g.pos.length; i += 3) if (g.pos[i] < h * .3) { g.pos[i] = 0; g.nrm[i] = 0; } return g; }


// ---- 3. muscles ---------------------------------------------------------------------------------
// A muscle is a sheet of fibres: rows from origin to insertion, each row an arc across the muscle. Every point is dropped onto a
// constant depth under the skin, so each muscle follows the body exactly; a lens-shaped thickness gives it its belly and its edges.
const deg = Math.PI / 180, NV = 10;
const armP = (s, a) => mad(mad(mad(SH, D, s), Z, .045 * Math.cos(a * deg) + .012 * smooth(.3, .56, s)), LAT, .045 * Math.sin(a * deg));      // arm: metres from the shoulder, angle (0 front, 90 outside, 180 back, -90 inside)
const legP = (y, a) => [.100 + .062 * Math.sin(a * deg), y, -.004 - .018 * smooth(.5, .2, y) + .062 * Math.cos(a * deg)];                    // leg: height, same angles
const torP = (y, a) => [.140 * Math.sin(a * deg), y, -.010 + .105 * Math.cos(a * deg)];                                                      // trunk: height, angle from the breastbone
const hanP = (d, f, n) => mad(mad(mad(WR, D, d), Z, f), LAT, -n);                                                                           // hand: along, towards the thumb, out of the palm
const arc = (P, rows) => rows.map(([h, a, b]) => Array.from({ length: NV + 1 }, (_, i) => P(h, lerp(a, b, i / NV))));
const strip = rows => rows.map(r => Array.from({ length: NV + 1 }, (_, i) => { const x = i / NV * (r.length - 1), k = Math.min(r.length - 2, x | 0); return mix3(r[k], r[k + 1], x - k); }));
const A = (...r) => arc(armP, r), G = (...r) => arc(legP, r), K = (...r) => strip(r), T = torP, U = armP, H = hanP;
/** [name, rows, half thickness mm, tendon share at start and end, hue 0 coral .. 1 crimson, active: 0 no, 1 forearm, 2 hand] */
const MUSCLES = [
  ['deltoid front', A([-.030, -78, -14], [.020, -52, 24], [.075, -8, 54], [.138, 62, 80]), 8, [.05, .12], .25, 0], ['deltoid middle', A([-.028, -10, 150], [.020, 27, 140], [.075, 57, 118], [.142, 74, 94]), 9, [.05, .12], .10, 0], ['deltoid back', A([-.024, 154, 232], [.020, 144, 214], [.075, 121, 176], [.138, 92, 112]), 8, [.05, .12], .35, 0],
  ['biceps long head', A([.050, 2, 18], [.100, -1, 34], [.170, -3, 40], [.225, -5, 28], [.265, -14, 6], [.308, -22, -10]), 9.5, [.12, .16], .15, 0], ['biceps short head', A([.042, -54, -32], [.100, -46, -4], [.170, -50, -6], [.225, -42, -8], [.265, -30, -16], [.308, -24, -12]), 9.5, [.10, .16], .30, 0],
  ['brachialis', A([.135, 44, 62], [.190, 36, 74], [.240, 24, 66], [.290, 2, 38], [.325, -8, 8]), 7, [.05, .12], .60, 0], ['triceps lateral', A([.045, 150, 176], [.110, 112, 180], [.170, 106, 180], [.220, 120, 181], [.262, 152, 186], [.300, 170, 192]), 9, [.08, .22], .20, 0], ['triceps long', A([.030, 206, 240], [.100, 183, 262], [.170, 183, 266], [.220, 184, 250], [.262, 189, 226], [.300, 176, 200]), 9, [.08, .22], .40, 0], ['triceps medial', A([.150, 268, 288], [.215, 254, 294], [.262, 230, 282], [.294, 204, 240]), 6, [.05, .15], .70, 0],
  ['brachioradialis', A([.232, 58, 76], [.285, 36, 72], [.340, 19, 58], [.400, 9, 40], [.465, 4, 22], [.548, 2, 12]), 7, [.05, .22], .12, 1], ['wrist extensor, thumb side', A([.262, 77, 96], [.320, 61, 92], [.380, 43, 78], [.440, 25, 50], [.500, 16, 34], [.562, 14, 28]), 6.5, [.05, .26], .38, 1], ['finger extensor', A([.285, 95, 112], [.330, 94, 126], [.400, 81, 126], [.460, 66, 110], [.510, 66, 98], [.566, 72, 104]), 6.5, [.05, .30], .18, 1], ['wrist extensor, little-finger side', A([.290, 114, 130], [.340, 128, 156], [.410, 129, 158], [.470, 114, 146], [.520, 108, 134], [.555, 110, 128]), 6, [.05, .30], .48, 1], ['anconeus', A([.284, 124, 140], [.318, 152, 180], [.356, 168, 184]), 5, [.05, .05], .55, 1],      // the little-finger extensor ends level with the wrist: further on, half of its rows would sink into the wrist bump and tear open
  ['wrist flexor, little-finger side', A([.285, 230, 248], [.340, 192, 232], [.410, 180, 222], [.470, 188, 222], [.520, 200, 220], [.560, 205, 216]), 7, [.05, .16], .22, 1], ['long palmar', A([.285, 250, 262], [.340, 235, 258], [.410, 225, 252], [.460, 230, 248], [.560, 262, 270]), 5.5, [.05, .30], .05, 1], ['wrist flexor, thumb side', A([.285, 262, 276], [.340, 261, 292], [.410, 255, 292], [.460, 264, 288], [.520, 284, 298], [.560, 292, 302]), 7, [.05, .20], .32, 1], ['pronator', A([.262, 276, 290], [.310, 293, 324], [.350, 314, 344], [.395, 332, 352]), 6, [.05, .10], .55, 1], ['finger flexor', A([.390, 294, 312], [.450, 290, 322], [.510, 270, 304], [.566, 258, 288]), 6, [.05, .20], .45, 1],
  ['chest, deep part', K([T(1.452, 18), T(1.300, 20)], [T(1.446, 42), T(1.296, 46)], [T(1.430, 58), T(1.318, 64)], [U(.040, -48), U(.122, -64)]), 5.5, [.04, .10], .75, 0, .0045],
  ['chest, collar-bone part', K([T(1.470, 8), T(1.425, 4)], [T(1.474, 26), T(1.402, 22)], [T(1.458, 45), T(1.392, 43)], [U(.040, -52), U(.062, -56)], [U(.092, -16), U(.112, -28)]), 8, [.05, .16], .10, 0], ['chest, breastbone part', K([T(1.420, 3), T(1.347, 3)], [T(1.398, 23), T(1.318, 22)], [T(1.386, 43), T(1.316, 42)], [T(1.390, 58), T(1.350, 60)], [U(.078, -40), U(.106, -48)]), 9, [.06, .14], .28, 0], ['chest, lower part', K([T(1.341, 4), T(1.276, 8)], [T(1.312, 23), T(1.272, 26)], [T(1.311, 43), T(1.284, 47)], [T(1.345, 60), T(1.322, 63)], [U(.104, -52), U(.124, -60)]), 7, [.06, .14], .45, 0],
  ['abdominal sheath', K([T(1.292, 0), T(1.262, 34)], [T(1.18, 0), T(1.18, 37)], [T(1.04, 0), T(1.04, 37)], [T(.905, 0), T(.925, 16)]), 1.2, [1, 1], 0, 0, .0085],
  ...[[1.296, 1.212, 27, 27], [1.215, 1.152, 27.5, 28], [1.155, 1.090, 28, 28], [1.093, .895, 27, 9]].map(([a, b, w0, w1], i) => ['abdominal ' + (i + 1), K(...[0, .33, .67, 1].map(u => { const y = lerp(a, b, u), tilt = .007 * (1 - i / 3); return [T(y, 1.6), T(y + tilt * .3, lerp(w0, w1, u) * .55), T(y - tilt * (i < 3 ? 1 : .2), lerp(w0, w1, i === 3 ? u * u : u) * (1 + .03 * Math.sin(u * 3.14)))]; })), 7.5, [.045, i === 3 ? .14 : .045], .18 + .10 * i, 0]),
  ['oblique 1', K([T(1.286, 82), T(1.254, 90)], [T(1.232, 52), T(1.190, 60)], [T(1.192, 24), T(1.140, 24)]), 5, [.06, .20], .30, 0, .0022], ['oblique 2', K([T(1.250, 94), T(1.198, 103)], [T(1.184, 63), T(1.120, 74)], [T(1.137, 24), T(1.074, 24)]), 5, [.06, .20], .15, 0, .0022], ['oblique 3', K([T(1.192, 106), T(1.110, 120)], [T(1.112, 76), T(1.050, 90)], [T(1.070, 24), T(.990, 22)]), 5, [.06, .20], .40, 0, .0022], ['white line', K([T(1.302, 0), T(1.302, 2.4)], [T(1.18, 0), T(1.18, 2.0)], [T(1.05, 0), T(1.05, 1.5)], [T(.915, 0), T(.915, .8)]), 2.4, [1, 1], 0, 0, .0045],
  ...[0, 1, 2, 3].map(i => { const y = 1.352 - .031 * i; return ['serratus ' + (i + 1), K([T(y + .004, 102), T(y - .030, 103)], [T(y - .006, 86), T(y - .037, 88)], [T(y - .020, 68), T(y - .040, 71)]), 6.5, [.02, .03], .30 + .12 * i, 0]; }),
  ['broad back', K([T(1.330, 172), T(1.060, 172)], [T(1.338, 150), T(1.090, 148)], [T(1.336, 126), T(1.170, 119)], [T(1.348, 106), T(1.272, 103)], [U(.088, 232), U(.112, 244)]), 6.5, [.16, .12], .24, 0], ['infraspinatus', K([[.050, 1.395, -.110], [.072, 1.322, -.110]], [[.110, 1.396, -.095], [.124, 1.350, -.088]], [[.168, 1.405, -.058], [.172, 1.388, -.056]]), 6, [.06, .14], .50, 0], ['teres major', K([[.084, 1.318, -.105], [.100, 1.290, -.096]], [[.135, 1.346, -.078], [.146, 1.318, -.068]], [[.176, 1.374, -.048], [.182, 1.356, -.042]]), 6, [.06, .12], .32, 0],
  ['trapezius upper', K([[.014, 1.602, -.062], [.005, 1.500, -.090]], [[.043, 1.536, -.048], [.050, 1.472, -.088]], [[.094, 1.484, -.036], [.104, 1.452, -.074]], [[.156, 1.468, -.020], [.166, 1.450, -.046]]), 7, [.08, .10], .14, 0], ['trapezius middle', K([[.005, 1.494, -.092], [.005, 1.412, -.116]], [[.054, 1.464, -.092], [.050, 1.411, -.116]], [[.110, 1.446, -.078], [.100, 1.418, -.100]], [[.166, 1.444, -.052], [.150, 1.430, -.070]]), 6, [.14, .10], .36, 0], ['trapezius lower', K([[.005, 1.406, -.118], [.003, 1.200, -.104]], [[.048, 1.405, -.118], [.030, 1.298, -.120]], [[.092, 1.412, -.108], [.076, 1.390, -.112]]), 5, [.10, .14], .20, 0],
  ['spine column', K([T(1.205, 177), T(1.205, 158)], [T(1.110, 176), T(1.110, 153)], [T(.995, 177), T(.995, 163)]), 6, [.10, .26], .60, 0],
  ['neck side', K([[.034, 1.472, .004], [.064, 1.470, -.022]], [[.036, 1.520, -.004], [.050, 1.516, -.030]], [[.046, 1.572, -.018], [.052, 1.570, -.036]]), 5, [.06, .08], .50, 0],
  ['sternomastoid', K([[.008, 1.462, .036], [.019, 1.460, .034]], [[.025, 1.522, .034], [.041, 1.524, .018]], [[.046, 1.596, .004], [.056, 1.600, -.018]]), 5.5, [.12, .10], .25, 0], ['throat strap', K([[.003, 1.470, .034], [.010, 1.470, .034]], [[.004, 1.520, .036], [.015, 1.520, .034]], [[.004, 1.560, .044], [.014, 1.560, .040]]), 4, [.10, .10], .55, 0], ['jaw', K([[.058, 1.654, .012], [.052, 1.652, .044]], [[.054, 1.628, .010], [.047, 1.626, .034]], [[.048, 1.604, .012], [.041, 1.603, .032]]), 5, [.12, .10], .35, 0],
  ['gluteus maximus', K([[.012, 1.008, -.105], [.012, .892, -.118]], [[.075, .990, -.110], [.060, .852, -.105]], [[.142, .935, -.060], [.118, .836, -.055]]), 9, [.08, .12], .22, 0], ['gluteus medius', K([[.052, 1.045, -.078], [.140, 1.036, .036]], [[.100, 1.000, -.072], [.158, .988, .036]], [[.146, .938, -.034], [.164, .930, .012]]), 7, [.08, .14], .45, 0], ['hip tensor', K([[.128, 1.022, .052], [.148, 1.018, .032]], [[.136, .950, .060], [.162, .944, .030]], [[.156, .870, .044], [.170, .864, .018]]), 6, [.08, .20], .12, 0],
  ['rectus femoris', G([.940, 2, 22], [.840, -12, 26], [.740, -18, 24], [.640, -16, 18], [.570, -10, 12], [.526, -8, 8]), 9, [.10, .16], .15, 0], ['vastus lateralis', G([.870, 50, 84], [.780, 30, 108], [.680, 26, 112], [.600, 20, 92], [.550, 14, 62], [.520, 10, 34]), 9, [.06, .12], .35, 0], ['vastus medialis', G([.760, -30, -20], [.680, -58, -20], [.600, -82, -16], [.555, -78, -12], [.520, -42, -10]), 9, [.06, .10], .20, 0],
  ['sartorius', G([.970, 22, 36], [.880, -14, 6], [.790, -44, -26], [.690, -70, -54], [.590, -102, -84], [.500, -112, -96], [.450, -78, -66]), 5, [.05, .16], .05, 0], ['adductors', G([.870, -82, -42], [.800, -102, -47], [.720, -112, -72], [.650, -106, -88]), 8, [.08, .12], .55, 0], ['gracilis', G([.860, -114, -88], [.750, -124, -106], [.620, -126, -110], [.500, -122, -112]), 5, [.06, .22], .30, 0],
  ['biceps femoris', G([.850, 162, 188], [.760, 140, 180], [.660, 132, 177], [.570, 124, 158], [.500, 112, 136], [.460, 104, 120]), 8.5, [.06, .20], .28, 0], ['semitendinosus', G([.850, 190, 216], [.760, 182, 222], [.660, 181, 224], [.570, 200, 228], [.500, 222, 240], [.455, 250, 262]), 8, [.06, .26], .12, 0], ['semimembranosus', G([.800, 224, 244], [.700, 226, 250], [.600, 231, 250], [.530, 230, 246]), 6, [.10, .16], .60, 0],
  ['calf, inner head', G([.508, 196, 222], [.440, 184, 262], [.370, 182, 268], [.300, 186, 250], [.246, 182, 212]), 9, [.08, .10], .18, 0], ['calf, outer head', G([.508, 140, 164], [.440, 102, 178], [.370, 98, 178], [.310, 112, 176], [.262, 148, 178]), 9, [.08, .10], .32, 0], ['soleus inner', G([.360, 264, 284], [.290, 252, 284], [.220, 204, 262], [.160, 186, 222], [.120, 180, 196]), 6, [.06, .20], .55, 0], ['soleus outer', G([.340, 84, 104], [.280, 94, 122], [.220, 108, 162], [.160, 146, 176], [.120, 166, 182]), 6, [.06, .20], .50, 0], ['achilles tendon', G([.262, 168, 194], [.190, 168, 192], [.120, 169, 191], [.052, 166, 194]), 5, [1, 1], 0, 0],
  ['tibialis anterior', G([.455, 14, 40], [.390, 4, 38], [.310, 0, 32], [.230, -6, 20], [.150, -24, -4], [.090, -50, -28]), 7, [.05, .34], .15, 0], ['toe extensor', G([.440, 42, 56], [.370, 40, 62], [.290, 34, 58], [.200, 20, 44], [.100, 0, 28]), 5.5, [.05, .32], .42, 0], ['peroneus', G([.440, 60, 82], [.360, 65, 92], [.280, 61, 94], [.200, 70, 104], [.110, 100, 130]), 6, [.05, .30], .24, 0], ['kneecap tendon', G([.532, -16, 18], [.490, -14, 16], [.448, -8, 12]), 4, [1, 1], 0, 0],
  ['thumb abductor', K([H(.004, .006, .018), H(.006, .022, .014)], [H(.028, .017, .022), H(.024, .037, .010)], [H(.049, .036, .014), H(.044, .049, .005)], [H(.064, .050, .008), H(.060, .056, .003)]), 5, [.10, .16], .12, 2], ['thumb flexor', K([H(.012, -.001, .018), H(.008, .006, .018)], [H(.036, .006, .020), H(.032, .017, .022)], [H(.054, .027, .014), H(.051, .035, .014)], [H(.066, .047, .006), H(.063, .050, .007)]), 4.5, [.10, .16], .34, 2], ['thumb adductor', K([H(.042, .003, .012), H(.086, .006, .012)], [H(.048, .020, .010), H(.077, .024, .008)], [H(.060, .042, .006), H(.069, .044, .004)]), 4, [.10, .14], .55, 2],
  ['little finger abductor', K([H(.008, -.016, .016), H(.006, -.030, .006)], [H(.034, -.026, .020), H(.034, -.041, .004)], [H(.062, -.030, .016), H(.062, -.0425, .002)], [H(.086, -.034, .008), H(.086, -.041, .001)]), 5, [.10, .16], .16, 2], ['little finger flexor', K([H(.012, -.008, .018), H(.010, -.015, .017)], [H(.036, -.011, .018), H(.036, -.024, .020)], [H(.062, -.020, .014), H(.062, -.029, .015)], [H(.084, -.028, .010), H(.084, -.033, .009)]), 4, [.10, .16], .40, 2],
  ['first dorsal interosseous', K([H(.022, .018, -.013), H(.030, .036, -.004)], [H(.050, .020, -.013), H(.052, .040, -.004)], [H(.074, .026, -.011), H(.075, .0395, -.003)], [H(.094, .036, -.004), H(.094, .040, .000)]), 5, [.08, .14], .22, 2],
  ...[[.0095, .0200], [-.0105, .0000], [-.0290, -.0205]].map(([a, b], i) => ['dorsal interosseous ' + (i + 2), K([H(.030, a * .55 + .001, -.013), H(.030, b * .55 + .002, -.013)], [H(.056, a * .8, -.013), H(.056, b * .8, -.013)], [H(.084, a, -.010), H(.084, b, -.010)]), 3.2, [.10, .16], .30 + .1 * i, 2]),
  ...[.0375, .0165, -.0045, -.0245].map((f, i) => ['lumbrical ' + (i + 1), K([H(.040, f * .5 - .002, .016), H(.040, f * .5 + .003, .016)], [H(.066, f * .8 - .003, .014), H(.066, f * .8 + .003, .014)], [H(.094, f - .0015, .009), H(.094, f + .002, .008)]), 2.6, [.14, .18], .08 + .12 * i, 2]),
  ...FINGERS.flatMap((n, i) => { const f0 = [.0375, .0165, -.0045, -.0245][i] - .0065, J = ['1L', '2L', '3L'].map(k => toHand(joint(n + k))), e = toHand(tip(n + '3L')), w = [.0025, .0025, .0023, .0020][i], row = (d, f, m, k) => K([H(d, f + w * k, m), H(d, f - w * k, m)])[0], P = J.map(j => j[1]); return [
    [n + ' flexor tendon', [row(-.075, f0 * .16, .004, .30), row(-.030, f0 * .20, .009, .50), row(.030, f0 * .4, .014, .8), row(.070, P[0] * .85, .013, .9), row(J[0][0] + .004, P[0], .010, .9), row((J[0][0] + J[1][0]) / 2, (P[0] + P[1]) / 2, .009, 1), row(J[1][0], P[1], .008, .8), row((J[1][0] + J[2][0]) / 2, (P[1] + P[2]) / 2, .008, .9), row(J[2][0] + .005, P[2], .007, .30)], 1.1, [1, 1], 0, 2],
    [n + ' extensor tendon', [row(-.004, f0 * .3, -.013, .6), row(.040, P[0] * .55, -.013, .7), row(J[0][0] - .004, P[0], -.012, 1), row((J[0][0] + J[1][0]) / 2, (P[0] + P[1]) / 2, -.010, 1.25), row(J[1][0], P[1], -.010, 1), row(lerp(J[1][0], J[2][0], .45), lerp(P[1], P[2], .45), -.008, .9)], .7, [1, 1], 0, 2, .0009]]; }),      // it ends before the last joint, or it would come through the skin of a closed hand
];
/** Drop p onto the level set F = -depth. */
function sink(F, p, depth, e = .0015, n = 4) { let g = [0, 0, 1]; for (let i = 0; i < n; i++) { const v = F.at(p[0], p[1], p[2]); g = [F.at(p[0] + e, p[1], p[2]) - v, F.at(p[0], p[1] + e, p[2]) - v, F.at(p[0], p[1], p[2] + e) - v]; const l = Math.hypot(...g) || 1e-9; g = mul(g, 1 / l); const step = clamp((v + depth) * Math.min(1, e / l * 1.0), -.03, .03); p = mad(p, g, -step); } return [p, g]; }
function buildMuscle([name, rows, mm, tend, hue, act, deep = 0], F, HF, idx) {
  const NU = act === 2 ? 14 : 22, hand = act === 2, gap = (hand ? .0024 : .0050) + deep, th = mm / 1000, nr = rows.length, W = dist(rows[nr >> 1][0], rows[nr >> 1][NV]) + dist(rows[nr >> 1][NV >> 1], mix3(rows[nr >> 1][0], rows[nr >> 1][NV], .5)) * 1.4, field = hand ? HF : F;
  const strand = / (flexor|extensor) tendon$/.test(name), pinch = strand ? .78 : /abdominal \d|oblique/.test(name) ? .30 : .10, c = rows[nr >> 1][NV >> 1], R = Math.max(...rows.flat().map(p => dist(p, c))); field.prepare(c[0], c[1], c[2], R * .6 + .01);
  const cat = (x, y) => { const i = Math.min(nr - 2, x | 0), u = x - i, j = Math.min(NV - 1, y | 0), p = k => { const w = rows[clamp(k, 0, nr - 1)]; return mix3(w[j], w[j + 1], y - j); }, a = p(i - 1), b = p(i), d = p(i + 1), e = p(i + 2); return [0, 1, 2].map(k => .5 * (2 * b[k] + (d[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * d[k] - e[k]) * u * u + (3 * b[k] - a[k] - 3 * d[k] + e[k]) * u * u * u)); };
  const n = (NU + 1) * (NV + 1), top = [], bot = [], o = { pos: new Float32Array(n * 6), nrm: new Float32Array(n * 6), uv: new Float32Array(n * 4), col: new Float32Array(n * 8), idx: null }, I = [], ca = rgb(C.muscle), cb = rgb(C.muscleDeep), cc = rgb('#ff7a5c'), ct = rgb(C.tendon), wine = rgb('#7a0f5e'), rose = rgb('#ff8f86'), base = hue < .3 ? mix3(cc, ca, hue / .3) : mix3(ca, cb, (hue - .3) * 1.15), full = tend[0] >= 1;
  for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) {
    const u = i / NU, v = j / NV, ends = full ? 1 : lerp(.34, 1, smooth(tend[0] * .4, tend[0] * 1.6 + .16, u) * smooth(1 - tend[1] * .4, 1 - tend[1] * 1.6 - .14, u)), side = full && !strand ? v : .5 + (v - .5) * (1 - pinch * Math.abs(2 * u - 1) ** 7), cap = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(2 * u - 1), pinch > .2 ? 9 : 16)), .5), e = Math.pow(1 - Math.pow(Math.abs(2 * v - 1), 2.4), 1 / 2.0) * cap, b = e * ends;
    const [p, g] = sink(field, cat(u * (nr - 1), side * NV), gap + th * (1 - b * .92) - .0004 * Math.cos(v * W / .0062 * 6.2832) * e); top.push(p); bot.push(mad(p, g, -th * b * 1.55));
    const tn = full ? 1 : 1 - smooth(tend[0] * .55, tend[0] * 1.25 + .03, u + .03 * Math.sin(v * 19 + idx)) * smooth(1 - tend[1] * .55, 1 - tend[1] * 1.25 - .03, u + .03 * Math.sin(v * 17 + idx * 2)), lip = Math.min(v, 1 - v), dip = lerp(1, .42, (1 - smooth(0, .24, lip)) * (1 - tn * .6)), tint = mix3(mix3(base, wine, .55 * (1 - smooth(0, .34, lip))), rose, .34 * smooth(.25, .5, lip) * (1 - hue)), col = mul(mix3(tint, ct, tn), dip), k = i * (NV + 1) + j;
    for (const q of [k, k + n]) { o.uv[q * 2] = u + idx; o.uv[q * 2 + 1] = v * W / .0034; o.col.set([col[0], col[1], col[2], act ? (hand ? .75 + .2 * u : .15 + .55 * u) : 0], q * 4); }
  }
  for (const [L, off, s] of [[top, 0, 1], [bot, n, -1]]) for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) { const at = (a, b) => L[clamp(a, 0, NU) * (NV + 1) + clamp(b, 0, NV)], q = (off + i * (NV + 1) + j) * 3, x = cross(sub(at(i + 1, j), at(i - 1, j)), sub(at(i, j + 1), at(i, j - 1))), out = norm(sub(top[i * (NV + 1) + 5], bot[i * (NV + 1) + 5])), m = norm(x), f = dot(m, out) * s < 0 ? -1 : 1; o.pos.set(at(i, j), q); o.nrm.set(mul(m, f), q); if (i === NU >> 1 && j === 5 && s === 1) o.flip = f < 0; }
  for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) { const a = i * (NV + 1) + j, b = a + 1, d = a + NV + 1, e = d + 1; if (o.flip) { I.push(a, b, e, a, e, d); I.push(n + a, n + e, n + b, n + a, n + d, n + e); } else { I.push(a, e, b, a, d, e); I.push(n + a, n + b, n + e, n + a, n + e, n + d); } }
  o.idx = new Uint32Array(I); delete o.flip; return o;
}
/** The wasted hand (parameter thin): a second set of the small muscles and tendons of the hand. Shrinking the full muscles along their normals folds such thin sheets inside out and tears them, so every muscle
 *  is laid out again: its middle line, smoothed, with slim closed rings around it. It keeps its two ends and its depth under the skin, and it sinks with the skin into the hollow of the thumb side.
 *  [width, thickness, width at the origin, at the insertion] as shares of the healthy muscle. The little-finger side keeps nearly everything: in ALS the thumb side often thins first (split hand). */
const SLIM = { 'thumb abductor': [.62, .55, .40, .12], 'thumb flexor': [.80, .60, .36, .16], 'thumb adductor': [.74, .55, .95, .40], 'thumb opposer': [1, 1, .5, .4], 'first dorsal interosseous': [.62, .50, .34, .12], 'lumbrical 1': [.80, .80, .20, .16] }, SPARED = [.92, .84, .30, .16], WASTED = .85;
const DEEP = { 'thumb adductor': K([H(.046, .006, .004), H(.082, .008, .004)], [H(.052, .021, .003), H(.074, .025, .003)], [H(.0585, .038, .002), H(.069, .041, .002)], [H(.061, .049, .001), H(.066, .050, .001)]) };      // lies deep in the palm, on the bones: it is not laid under the skin
const REACH = { 'thumb flexor': K([H(.012, -.001, .018), H(.008, .006, .018)], [H(.036, .006, .020), H(.032, .017, .022)], [H(.055, .029, .014), H(.052, .037, .014)], [H(.0715, .0530, .004), H(.0685, .0560, .005)]) };      // slim, its end would hang in the air before the joint of the thumb: it goes all the way to the bone
const OPPOSER = ['thumb opposer', K([H(.010, .006, .009), H(.017, .020, .004)], [H(.028, .016, .010), H(.029, .037, .002)], [H(.045, .031, .006), H(.043, .046, .001)], [H(.056, .046, .003), H(.054, .052, .000)]), 3.2, [.06, .10], .10, 2];                    // broad and deep, under the other two: the hollow is lined with muscle, one does not look through it
/** Where the skin of the wasted right arm and hand has sunk to at a left-side rest point: livingOffset() below with uAtrophy = uThin = 1. */
function hollow(p) {
  const bump3 = (x, a, b, c) => smooth(a, b, x) * smooth(c, b, x), bell = (h, c, r) => Math.exp(-(((h[0] - c[0]) / r[0]) ** 2 + ((h[1] - c[1]) / r[1]) ** 2 + ((h[2] - c[2]) / r[2]) ** 2)), q = sub(p, SH), s = dot(q, D), r = [dot(q, LAT), q[2] - .012 * smooth(.30, .56, s)], R = Math.max(Math.hypot(...r), 1e-4), e = r.map(v => v / R), h = toHand(p);
  const k = -bump3(s, .268, .365, .548) * Math.min(1, R / .026) * .0122 * (.65 + .35 * e[0] * e[0]), pin = .0112 * bell(h, [.036, .027, .016], [.026, .017, .016]) + .0066 * bell(h, [.045, -.029, .012], [.032, .013, .014]), bin = .0112 * bell(h, [.058, .030, -.008], [.026, .013, .013]) + .0028 * bump3(h[0], .026, .058, .092) * (.5 - .5 * Math.cos((h[1] + .0105) * 299));
  return mad(mad(mul(LAT, e[0] * k + pin * smooth(0, .009, h[2]) - bin * smooth(0, -.009, h[2])), Z, e[1] * k - .0070 * bell(h, [.034, .046, .003], [.024, .017, .020])), D, -.0070 * bell(h, [.076, .043, .001], [.016, .015, .014]));
}
function slimMuscle([name, rows0, mm, tend, hue], HF, idx) {
  const strand = tend[0] >= 1, rows = DEEP[name] || REACH[name] || rows0, [wide, thick, w0, w1] = strand ? [.74, .85, 1, 1] : SLIM[name] || SPARED, NU = strand ? 44 : 32, NR = 20, nr = rows.length, th = mm / 1000 * .8 * thick, mid = rows[nr >> 1][NV >> 1];
  HF.prepare(mid[0], mid[1], mid[2], Math.max(...rows.flat().map(p => dist(p, mid))) * .6 + .02);
  const along = (u, f) => { const x = u * (nr - 1), i = Math.min(nr - 2, x | 0), t = x - i, [a, b, d, e] = [-1, 0, 1, 2].map(k => f(rows[clamp(i + k, 0, nr - 1)])); return a.map((_, k) => .5 * (2 * b[k] + (d[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * d[k] - e[k]) * t * t + (3 * b[k] - a[k] - 3 * d[k] + e[k]) * t * t * t)); };
  const belly = u => strand ? 1 : smooth(-.06, .40, u) * smooth(1.01, .56, u), L = [];
  for (let i = 0; i <= NU; i++) {
    const u = i / NU, t = th * lerp(.42, 1, belly(u)), p = along(u, r => r[NV >> 1]), x = along(u, r => sub(r[NV], r[0])), [skin, g] = DEEP[name] || name === OPPOSER[0] ? [p, mul(LAT, -1)] : sink(HF, p, 0), depth = skin === p ? 0 : .0026 + (/extensor/.test(name) ? .0009 : 0) + t;
    L.push({ u, rest: mad(skin, g, -depth), c: add(mad(skin, g, -depth), mul(hollow(skin), WASTED)), g, x: norm(x), w: len(x) / 2 * wide * lerp(u < .5 ? w0 : w1, 1, belly(u)), t });
  }
  for (let n = 0; n < (strand ? 6 : 4); n++) for (const key of ['c', 'g', 'x']) { const old = L.map(l => l[key]); for (let i = 1; i < NU; i++) L[i][key] = add(mul(old[i], .5), mul(add(old[i - 1], old[i + 1]), .25)); }      // no kinks: a muscle under tension runs straight
  const n = (NU + 1) * (NR + 1), o = { pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), uv: new Float32Array(n * 2), col: new Float32Array(n * 4), skI: new Float32Array(n * 4), skW: new Float32Array(n * 4), idx: new Uint32Array(NU * NR * 6) }, P = [], I = []; let side = 0;
  const ca = rgb(C.muscle), cb = rgb(C.muscleDeep), cc = rgb('#ff7a5c'), ct = mix3(rgb(C.tendon), rgb('#9a6a96'), .34), wine = rgb('#5a0c4e'), rose = rgb('#e0606a'), base = mul(mix3(ca, cb, .20 + .6 * hue), .74);      // darker and calmer than the healthy hand, still the colour of muscle
  L.forEach((l, i) => {
    const T = norm(sub(L[Math.min(NU, i + 1)].c, L[Math.max(0, i - 1)].c)), X = norm(mad(l.x, T, -dot(l.x, T))), N0 = cross(T, X), s = Math.sign(dot(N0, l.g)) || 1, N = mul(N0, s), cap = i === 0 || i === NU ? .2 : i === 1 || i === NU - 1 ? .82 : 1; side += s; l.X = X; l.N = N;
    const W = skinWeights(l.rest), tn = strand ? 1 : 1 - smooth(tend[0] * .3, tend[0] + .16, l.u) * smooth(1 - tend[1] * .5, .76 - tend[1], l.u);
    for (let j = 0; j <= NR; j++) {
      const a = j / NR * Math.PI * 2, x = Math.cos(a), y = Math.sin(a), k = i * (NR + 1) + j, lip = (1 - Math.abs(x)) / 2, dip = lerp(1, .55, (1 - smooth(0, .24, lip)) * (1 - tn * .6)) * (y < 0 ? lerp(1, .6, -y) : 1), tint = mix3(mix3(base, wine, .45 * (1 - smooth(0, .34, lip))), rose, .30 * smooth(.25, .5, lip) * (1 - hue)), q = mad(mad(l.c, X, x * l.w * cap), N, y * l.t * cap * (y < 0 ? .7 : 1));
      P.push(q); o.pos.set(q, k * 3); o.uv.set([l.u + idx, (x * .5 + .5) * l.w * 2 / .0034], k * 2); o.col.set([...mul(mix3(tint, ct, tn), dip), .75 + .2 * l.u], k * 4); W.forEach(([b, w], m) => { o.skI[k * 4 + m] = b; o.skW[k * 4 + m] = w; });
    }
  });
  L.forEach((l, i) => { for (let j = 0; j <= NR; j++) { const at = (a, b) => P[clamp(a, 0, NU) * (NR + 1) + (b + NR) % NR], m = cross(sub(at(i + 1, j), at(i - 1, j)), sub(at(i, j + 1), at(i, j - 1))), out = sub(at(i, j), l.c); o.nrm.set(norm(dot(m, out) < 0 ? mul(m, -1) : m), (i * (NR + 1) + j) * 3); } });
  for (let i = 0; i < NU; i++) for (let j = 0; j < NR; j++) { const a = i * (NR + 1) + j, b = a + 1, d = a + NR + 1, e = d + 1; if (side < 0) I.push(a, d, e, a, e, b); else I.push(a, e, d, a, b, e); }
  o.idx.set(I); return o;
}
/** All small muscles and tendons of the wasted hand (left side). */
const slimHand = HF => merge([...MUSCLES.filter(m => m[5] === 2), OPPOSER].map((m, i) => slimMuscle(m, HF, 90 + i)));

// ---- 4. skin colour -----------------------------------------------------------------------------
const TONE = { base: rgb('#c4917a'), light: rgb('#dfb79c'), flush: rgb('#c06f5c'), lip: rgb('#b9534c'), deep: rgb('#a5644c') };
const blob = (p, c, r) => { const d = (p[0] - c[0]) ** 2 / r[0] ** 2 + (p[1] - c[1]) ** 2 / r[1] ** 2 + (p[2] - c[2]) ** 2 / r[2] ** 2; return d > 6 ? 0 : Math.exp(-d); };
const HAIR = [[.095, 1.758], [.084, 1.7500], [.070, 1.7480], [.056, 1.7420], [.044, 1.7240], [.034, 1.7020], [.024, 1.6820], [.013, 1.6620], [.003, 1.6640], [-.012, 1.6900], [-.026, 1.6680], [-.045, 1.6380], [-.075, 1.6140], [-.120, 1.6060]];   // hairline: height for each depth z, forehead to nape
const hairline = z => { let i = 0; while (i < HAIR.length - 2 && z < HAIR[i + 1][0]) i++; return lerp(HAIR[i + 1][1], HAIR[i][1], smooth(HAIR[i + 1][0], HAIR[i][0], z)); };
/** The dance suit. Signed distance in metres from its edge, positive under the cloth: neckline, sleeves that end below the elbow, legs that end above the ankle. Same formula as suitEdge() in the shader. */
const SUIT = { neck: 1.474, slope: .34, collar: .070, sleeve: .352, ankle: .128, thick: .0014 };
const suitEdge = p => { const q = sub([Math.abs(p[0]), p[1], p[2]], SH), s = dot(q, D), arm = q[0] > .02 && s > .05; return Math.min(Math.max(SUIT.neck - SUIT.slope * p[2] - p[1], Math.hypot(p[0], (p[2] + .024) * .86) - SUIT.collar), arm ? SUIT.sleeve - s : 9, p[1] - SUIT.ankle); };
/** Albedo of the living skin at a left-side rest point: a warm base, paler where it is thin and stretched, rosier at joints, cheeks, lips, ears and fingertips. */
function skinTone(p, part) {
  let c = TONE.base; const to = (k, a) => { if (a > .003) c = mix3(c, k, Math.min(a, 1)); };
  if (part === 'head') {
    to(TONE.light, .55 * blob(p, [.012, 1.725, .085], [.035, .022, .04])); to(TONE.flush, .55 * blob(p, [.040, 1.650, .062], [.020, .018, .030])); to(TONE.flush, .50 * blob(p, [0, 1.648, .108], [.013, .010, .014])); to(TONE.flush, .55 * blob(p, [.080, 1.672, -.018], [.014, .034, .024])); to(TONE.flush, .25 * blob(p, [0, 1.592, .080], [.02, .012, .02]));
    to(TONE.deep, .16 * blob(p, [.031, 1.686, .076], [.017, .010, .016]));                                                                                                // lids
  } else if (part === 'hand') {
    const h = toHand(p); to(TONE.light, .55 * smooth(0, .012, h[2]) * smooth(.1, .07, h[0]) * smooth(-.012, .016, h[0]) * (1 - blob(h, [.058, 0, .012], [.03, .016, .02])));                          // pale palm
    for (const n in FJ) { const J = FJ[n], a = norm(sub(J[3], J[2])); to(TONE.flush, .62 * smooth(-.013, .001, dot(sub(h, J[3]), a)) * smooth(.014, .008, dist(h, mad(J[3], a, -.004)))); for (let i = 1; i < 3; i++) to(TONE.flush, .42 * smooth(.0125, .006, dist(h, J[i]))); if (n !== 'thumb') to(TONE.flush, .40 * blob(h, [J[0][0], J[0][1], -.010], [.012, .009, .010])); }
    to(TONE.flush, .30 * blob(h, [.036, .026, .016], [.02, .014, .014]) + .30 * blob(h, [.045, -.028, .012], [.028, .012, .014]));
  } else {
    const q = sub(p, SH), s = dot(q, D), out = dot(q, LAT); to(TONE.flush, .45 * Math.exp(-(((s - .300) / .026) ** 2)) * smooth(.004, -.026, q[2]) * smooth(-.05, -.02, out));                                                                   // elbow
    to(TONE.flush, .40 * blob(p, [.103, .500, .050], [.034, .036, .026])); to(TONE.flush, .45 * smooth(.085, .015, p[1])); to(TONE.flush, .22 * blob(p, [.075, 1.462, .045], [.07, .018, .03])); to(TONE.light, .30 * blob(p, [.06, 1.20, .09], [.09, .14, .06])); to(TONE.flush, .20 * blob(p, [.17, 1.455, -.01], [.04, .03, .05]));
  }
  return c;
}
/** 0 bare skin .. 1 hair, at a left-side head point (the ear stays free). */
const hairCover = p => { const ear = smooth(.064, .068, p[0]) * smooth(1.14, .94, Math.hypot((p[2] + .016) / .0265, (p[1] - 1.670) / .0385)); return smooth(-.0060, .0085, p[1] - hairline(p[2]) + .0040 * noise3(p[0] * 210, p[1] * 160, p[2] * 210)) * (1 - ear); };
/** Paint a left-side skin mesh. col = albedo + which mesh it is (0 body, .5 head, 1 hand). uv: head = hair cover; hand = position on the nearest nail (|u|,|v| < 1 on the nail). */
export function paintSkin(g, part) {
  const n = g.pos.length / 3; g.uv = new Float32Array(n * 2); g.col = new Float32Array(n * 4); const id = { body: 0, head: .5, hand: 1 }[part];
  const nails = part === 'hand' ? DIGITS.nails : null;
  for (let i = 0; i < n; i++) {
    const p = [g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]], c = skinTone(p, part); g.col.set([c[0], c[1], c[2], id], i * 4); if (part === 'body') { const k = SUIT.thick * smooth(-.0030, .0030, suitEdge(p)); for (let j = 0; j < 3; j++) g.pos[i * 3 + j] += g.nrm[i * 3 + j] * k; }
    if (part === 'head') {
      const k = hairCover(p);
      g.uv[i * 2] = k; for (let j = 0; j < 3; j++) g.pos[i * 3 + j] += g.nrm[i * 3 + j] * .0042 * k;
    } else if (nails) {
      let best = [3, 3], bd = 9; const h = toHand(p); for (const N of nails) { const r = sub(h, N.c), up = dot(r, N.up) / N.w, k = 1 + 2 * smooth(-.70, -1.10, up), u = dot(r, N.side) / N.w * k, v = dot(r, N.ax) / N.l * k; if (up < -1.6) continue; const d = u * u + v * v; if (d < bd) { bd = d; best = [d > 6 ? 3 : Math.min(Math.abs(u), 3), clamp(v, -3, 3)];      /* |u|, and 3 for everything far away: a triangle between two fingers must not slide across a nail */  if (d < 3.2) { const e = Math.pow(Math.abs(u) ** 3 + Math.abs(v) ** 3, 1 / 3), lift = .00036 * smooth(1.06, .66, e) - .00018 * Math.exp(-(((e - 1.16) / .24) ** 2)) * smooth(.45, -.15, v), w = add(mul(D, N.up[0]), add(mul(Z, N.up[1]), mul(LAT, -N.up[2]))); for (let j = 0; j < 3; j++) g.pos[i * 3 + j] += w[j] * lift; } } }
      g.uv.set(best, i * 2);
    }
  }
  return g;
}

// ---- 4b. hair, brows and lashes: thousands of small curved ribbons ----------------------------------
/** Middle line and half width of the eyebrow at x metres from the nose line; the shader paints the same curve under the hairs. */
const BROW = { from: .0110, len: .0400, y: x => 1.7020 + .0058 * x - .0085 * x * x * x, half: x => lerp(.0036, .0010, x) * smooth(-.02, .12, x) };
const HAIR_LOOK = { strands: 9000, top: .058, side: .026, burn: .010, nape: .011, wave: .55, part: .022, width: .00095, seg: 7, dark: rgb('#1c0a16'), warm: rgb('#5a2630') };
/** Parted on the left and swept over in loose waves, short and smooth at the sides. `head` is the painted left half; both sides are grown separately, so nothing is mirrored. */
export function buildHair(head) {
  const L = HAIR_LOOK, r = rng(17), n = head.pos.length / 3, B = { pos: [], nrm: [], uv: [], col: [], idx: [], skI: [], skW: [] }, roots = [], brow = [], lash = [];
  for (let i = 0; i < n; i++) { const p = [head.pos[i * 3], head.pos[i * 3 + 1], head.pos[i * 3 + 2]]; if (head.uv[i * 2] > .30) roots.push(i); else if (p[2] > .045) { const x = (p[0] - BROW.from) / BROW.len; if (x > 0 && x < 1 && Math.abs(p[1] - BROW.y(x)) < BROW.half(x)) brow.push(i); if (p[0] > .0165 && p[0] < .0490 && Math.abs(p[1] - 1.6778 - 11 * (p[0] - .0322) ** 2) < .0013) lash.push(i); } }
  /** One ribbon: points along it, the outward normal, width, colour. */
  const ribbon = (P, N, w, c, sk) => { const base = B.pos.length / 3, m = P.length - 1; P.forEach((p, i) => { const t = norm(sub(P[Math.min(m, i + 1)], P[Math.max(0, i - 1)])), s = norm(cross(N[i], t)), k = w * .5 * (1 - .75 * (i / m) ** 2); for (const e of [-1, 1]) { B.pos.push(...mad(p, s, e * k)); B.nrm.push(...norm(mad(N[i], s, e * .55))); B.uv.push(i / m, e * .5 + .5); B.col.push(...c); for (let j = 0; j < 4; j++) { B.skI.push(sk[j]?.[0] ?? 0); B.skW.push(sk[j]?.[1] ?? 0); } } if (i < m) { const a = base + i * 2; B.idx.push(a, a + 1, a + 3, a, a + 3, a + 2); } }); };
  const at = (i, side) => [[head.pos[i * 3] * side, head.pos[i * 3 + 1], head.pos[i * 3 + 2]], [head.nrm[i * 3] * side, head.nrm[i * 3 + 1], head.nrm[i * 3 + 2]]], flat = (v, m) => norm(mad(v, m, -dot(v, m)));
  const S = SKULL.map(([c, k]) => [c, k, k.map(v => 1 / v)]), shell = p => { let best = 9, g = null; for (const [c, , v] of S) { const a = (p[0] - c[0]) * v[0], b = (p[1] - c[1]) * v[1], d = (p[2] - c[2]) * v[2], k0 = Math.sqrt(a * a + b * b + d * d), n = [a * v[0], b * v[1], d * v[2]], k1 = Math.sqrt(dot(n, n)), e = k0 * (k0 - 1) / k1; if (e < best) { best = e; g = mul(n, 1 / k1); } } return [best, g]; };
  for (let q = 0; q < L.strands; q++) {
    const i = roots[Math.floor(r() * roots.length)], side = r() < .5 ? 1 : -1, [p0, m] = at(i, side), cover = head.uv[i * 2]; if (r() > cover * 1.2) continue; let p = add(p0, [r.range(-.001, .001), r.range(-.001, .001), r.range(-.001, .001)].map(v => v * .8));
    const [d0] = shell(p), top = smooth(1.722, 1.768, p[1]), front = smooth(.012, .070, p[2]) * smooth(1.70, 1.74, p[1]), nape = smooth(1.70, 1.62, p[1]), burn = smooth(-.004, .012, p[2]) * (1 - top), cl = [noise3(p[0] * 55, p[1] * 55, p[2] * 55), noise3(p[0] * 55 + 40, p[1] * 55, p[2] * 55 + 9)], away = p[0] > L.part + r.range(-.010, .010) ? 1 : -1;   // clumps share a direction; away = which side of the parting
    const down = [.05 * side, -1, lerp(-.75, -.10, burn)], swept = [away * lerp(.75, 1.15, front), lerp(-.10, .10, front), lerp(-.85, -.42, front)], dir = mix3(down, swept, top).map((v, k) => v + [.34 * cl[0], .10 * cl[1], .30 * cl[1]][k] * lerp(.6, 1, top) + r.range(-.07, .07));
    const len = lerp(lerp(lerp(L.side, L.burn, burn), L.nape, nape), L.top * lerp(1, 1.12, front), top) * r.range(.70, 1.10) * lerp(.55, 1, cover), rise = lerp(lerp(.0042, .0016, Math.max(nape, burn)), .0125, top) * (1 + .5 * cl[0]) * lerp(.55, 1.1, r()) + .0060 * front, phase = 5 * cl[1], P = [p], N = [m]; let d = flat(dir, m);
    for (let k = 1; k <= L.seg; k++) {                                                                                                                                        // walk along the skull at a chosen height, in a loose wave, and let the tip sink again
      const u = k / L.seg, turn = L.wave * Math.sin(u * 5.2 + phase) * lerp(.35, 1, top); let g = shell(p)[1]; d = flat(mad(d, cross(g, d), turn / L.seg * 2.2), g); d = norm(add(d, [0, -.16 * u * top, 0])); p = mad(p, d, len / L.seg); const [h, g2] = shell(p); p = mad(p, g2, lerp(d0, d0 * .8, u) + rise * Math.sin(Math.PI * Math.min(1, .12 + u * .80)) - h); P.push(p); N.push(norm(mad(g2, d, .22 * (1 - u)))); }
    P[0] = mad(P[0], m, -.0022); const tone = clamp(.35 + .5 * cl[1] + r.range(-.3, .3)), col = [...mix3(L.dark, L.warm, tone), 0]; ribbon(P, N, L.width * r.range(.8, 1.35) * lerp(.40, 1, smooth(.3, .95, cover)) * lerp(1, .55, Math.max(nape, burn)), col, skinWeights(P[0]));
  }
  const fine = (list, count, len, dir, w, rise, mess) => { for (let q = 0; q < count; q++) { const i = list[Math.floor(r() * list.length)], side = q % 2 ? 1 : -1, [p, m] = at(i, side), d = norm(dir(Math.abs(p[0]), p).map((v, k) => (k ? v : v * side) + r.range(-mess, mess))), l = len * r.range(.7, 1.1), P = [0, 1, 2, 3].map(k => mad(mad(add(p, [r.range(-.0004, .0004), 0, 0]), d, l * k / 3), k ? m : m, rise(k / 3) * l)); ribbon(P, P.map(() => m), w * r.range(.7, 1.2), [...mix3(L.dark, L.warm, r.range(.1, .7)), 1], skinWeights(p)); } };
  if (brow.length) fine(brow, 2600, .0056, x => flatDir(x), .00014, u => .10 * Math.sin(u * 3), .26); if (lash.length) fine(lash, 260, .0056, x => [(x - .0310) * 24, -.70, .60], .00019, u => .34 * u * u, .14);
  return { pos: new Float32Array(B.pos), nrm: new Float32Array(B.nrm), uv: new Float32Array(B.uv), col: new Float32Array(B.col), idx: new Uint32Array(B.idx), skI: new Float32Array(B.skI), skW: new Float32Array(B.skW) };
}
const flatDir = x => [1, lerp(.75, -.25, smooth(.012, .036, x)), -.35];      // brow hairs: up near the nose, outwards further along

/** The deep layer: the body's own surface moved inwards, so that every gap between two muscles looks into dark flesh and not through the person. It stops at the elbow: the forearm is thin enough to look through. */
function deepLayer(body) {
  const n = body.pos.length / 3, at = i => [body.pos[i * 3], body.pos[i * 3 + 1], body.pos[i * 3 + 2]], keep = Array.from({ length: n }, (_, i) => { const p = at(i); return p[1] > .085 && !(p[0] > .20 && dot(sub(p, SH), D) > .265); }), map = new Int32Array(n).fill(-1), I = []; let m = 0;
  for (let t = 0; t < body.idx.length; t += 3) if (keep[body.idx[t]] && keep[body.idx[t + 1]] && keep[body.idx[t + 2]]) for (let k = 0; k < 3; k++) { const i = body.idx[t + k]; if (map[i] < 0) map[i] = m++; I.push(map[i]); }
  const g = { pos: new Float32Array(m * 3), nrm: new Float32Array(m * 3), uv: new Float32Array(m * 2), col: new Float32Array(m * 4).fill(1), skI: new Float32Array(m * 4), skW: new Float32Array(m * 4), idx: new Uint32Array(I) };
  for (let i = 0; i < n; i++) if (map[i] >= 0) { const q = map[i], p = at(i), d = lerp(.0132, .0085, Math.max(smooth(.30, .10, p[1]), smooth(1.44, 1.52, p[1]))); for (let k = 0; k < 3; k++) { g.pos[q * 3 + k] = p[k] - body.nrm[i * 3 + k] * d; g.nrm[q * 3 + k] = body.nrm[i * 3 + k]; } for (let k = 0; k < 4; k++) { g.skI[q * 4 + k] = body.skI[i * 4 + k]; g.skW[q * 4 + k] = body.skW[i * 4 + k]; } }
  return g;
}

// ---- 5. soft hints of the skeleton --------------------------------------------------------------
function buildBones(F, HF) {
  const L = [], put = g => L.push(g), shaft = (a, b, r0, r1, m, k = .5) => put(tube([a, mix3(a, b, .5), b], u => lerp(r0, r1, smooth(.2, .8, u)) * lerp(1, m, smooth(0, .22, u) * smooth(1, .78, u)) * (1 + .10 * Math.exp(-(((u - .06) / .05) ** 2)) + .10 * Math.exp(-(((u - .94) / .05) ** 2))), { seg: 26, sides: 12, capRings: 4 }));
  // ribs: from the spine round to the front, each one falling and then rising to the breastbone on its paler cartilage
  for (let i = 0; i < 10; i++) {
    const yb = 1.432 - .0245 * i, drop = .030 + .0085 * i, front = i < 7 ? 1.405 - .0245 * i : 1.405 - .0245 * 6 - .012 * (i - 6), a1 = i < 7 ? 7 : 10 + 6 * (i - 6), pts = [];
    for (let k = 0; k <= 16; k++) { const u = k / 16, a = lerp(171, a1, u), y = lerp(yb, front, smooth(.45, 1, u)) - drop * Math.sin(Math.PI * Math.min(1, u * 1.12)) * (1 - .45 * u); const s0 = torP(y, a); F.prepare(s0[0], s0[1], s0[2], .05); pts.push(sink(F, s0, .0165 + .004 * smooth(.3, 0, u))[0]); }
    put(tube(pts, (u, v) => (.0030 + .0012 * Math.abs(Math.cos(v * 6.2832))) * (i ? 1 : .9), { seg: 48, sides: 10, capRings: 3 }));
  }
  { const pts = [1.430, 1.40, 1.35, 1.30, 1.262].map(y => { const s = [.0001, y, .095]; F.prepare(0, y, .095, .04); return sink(F, s, .0135)[0]; }).map(p => [0, p[1], p[2]]); put(transformX(tube(pts, u => lerp(.011, .0075, smooth(0, .3, u)) * lerp(1, .55, smooth(.8, 1, u)), { seg: 24, sides: 14 }), 1.5, pts)); }   // breastbone
  put(tube([[.012, 1.448, .036], [.060, 1.456, .040], [.110, 1.462, .022], [.168, 1.456, -.008]], u => .0052 + .0016 * Math.abs(u * 2 - 1), { seg: 26, sides: 12 }));                                                 // clavicle
  // arm: humerus, ulna, radius
  shaft(mad(SH, D, .004), mad(SH, D, .285), .0135, .0125, .62); const E = mad(SH, D, .300), W2 = mad(WR, D, -.006); shaft(mad(mad(E, Z, -.013), D, -.012), mad(mad(W2, Z, -.013), D, -.004), .0100, .0060, .58); shaft(mad(mad(mad(E, Z, .010), LAT, .006), D, .008), mad(W2, Z, .009), .0085, .0100, .55);
  // wrist and hand
  for (const [d, f, r] of [[.004, .012, .0072], [.005, .000, .0070], [.004, -.011, .0062], [.016, .015, .0062], [.017, .003, .0072], [.016, -.009, .0065]]) put(moved(ball(r, 14, 10), hanP(d, f, .001)));
  for (const n of FINGERS) { const J = FJ[n], b = [.024, J[0][1] * .52 + .001, -.002], w = v => hanP(v[0], v[1], v[2] - .0022), r = n === 'little' ? .85 : 1; shaft(w(b), w(mad(J[0], [1, 0, 0], -.003)), .0052 * r, .0056 * r, .58); for (let i = 0; i < 3; i++) shaft(w(mix3(J[i], J[i + 1], .07)), w(mix3(J[i], J[i + 1], i < 2 ? .93 : .82)), [.0050, .0042, .0036][i] * r, [.0042, .0036, .0026][i] * r, .60); }
  { const J = FJ.thumb, w = v => hanP(...v); for (let i = 0; i < 3; i++) shaft(w(mix3(J[i], J[i + 1], .06)), w(mix3(J[i], J[i + 1], i < 2 ? .94 : .80)), [.0066, .0056, .0048][i], [.0060, .0048, .0032][i], .60); }
  // leg: femur, tibia, fibula
  shaft([.098, .905, -.004], [.103, .520, .004], .0190, .0200, .66); shaft([.103, .478, .004], [.104, .102, -.018], .0185, .0130, .60); shaft([.126, .455, -.014], [.127, .095, -.026], .0070, .0075, .60);
  const g = merge(L); for (let i = 0; i < g.col.length; i += 4) { g.col[i] = g.col[i + 1] = g.col[i + 2] = 1; g.col[i + 3] = 0; } return g;
}
const moved = (g, o) => { for (let i = 0; i < g.pos.length; i += 3) { g.pos[i] += o[0]; g.pos[i + 1] += o[1]; g.pos[i + 2] += o[2]; } return g; };
const transformX = (g, k, pts) => { for (let i = 0; i < g.pos.length; i += 3) { g.pos[i] *= k; const y = g.pos[i + 1]; let j = 0; while (j < pts.length - 2 && y < pts[j + 1][1]) j++; const z0 = lerp(pts[j + 1][2], pts[j][2], clamp((y - pts[j + 1][1]) / (pts[j][1] - pts[j + 1][1]))); g.pos[i + 2] = z0 + (g.pos[i + 2] - z0) * .6; } return g; };

// ---- 6. materials -------------------------------------------------------------------------------
const v3 = a => `vec3(${a.map(x => x.toFixed(5)).join(',')})`;
const FRAME = `
const vec3 SH=${v3(SH)},DA=${v3(D)},LA=${v3(LAT)},WR=${v3(WR)};
/* rest position → right-hand frame [along the hand, towards the thumb, out of the palm] */
vec3 handFrame(vec3 L){vec3 q=vec3(abs(L.x),L.yz)-WR;return vec3(dot(q,DA),q.z,-dot(q,LA));}`;
/** Living shape, shared by skin, glass, muscles and bones: breath in the chest, the right forearm and hand swelling as they pull (uFlex) or growing thin (uAtrophy). */
const SHAPE = FRAME + `
float bump3(float x,float a,float b,float c){return smoothstep(a,b,x)*ramp(c,b,x);}
float bell(vec3 p,vec3 c,vec3 r){vec3 e=(p-c)/r;return exp(-dot(e,e));}
vec3 livingOffset(vec3 p){
  vec3 o=vec3(0);float ch=bump3(p.y,1.13,1.35,1.50)*ramp(.20,.12,abs(p.x));o+=vec3(p.x*.018,.0012,.0042*smoothstep(-.04,.09,p.z))*ch*uBreath;
  if(p.x<0.&&(uFlex>0.||uAtrophy>0.||uBend>0.||uThin>0.)){vec3 q=vec3(-p.x,p.yz)-SH;float s=dot(q,DA),l=dot(q,LA),on=smoothstep(-.070,-.050,l);vec3 u=vec3(0);      /* on: only the arm itself. Without it the crease of the elbow ran on over half of the belly and ended there in a hard upright edge */
    vec2 el=vec2((s-.303)/.036,(l+.002)/.028);u.z-=uBend*.030*exp(-dot(el,el))*ramp(.012,-.030,q.z);                       /* the point of the elbow when the arm is folded */
    u.z+=on*uBend*.010*exp(-pow(abs((s-.300)/.030),2.))*smoothstep(-.005,.025,q.z);
    vec2 r=vec2(l,q.z-.012*smoothstep(.30,.56,s));float R=length(r);vec2 e=r/max(R,1e-4);float f=on*bump3(s,.268,.365,.548)*min(1.,R/.026);
    float side=.65+.35*e.x*e.x;                                                    /* the bellies change more than the edges over the bone */
    float k=f*(uFlex*.0030-uAtrophy*.0122*side);u+=LA*(e.x*k);u.z+=e.y*k;
    vec3 h=handFrame(p);float palm=smoothstep(.000,.009,h.z),back=ramp(.000,-.009,h.z);                                    /* both fade to nothing at the edge of the hand, so the outline stays smooth */
    float pin=uAtrophy*(.0112*bell(h,vec3(.036,.027,.016),vec3(.026,.017,.016))+.0066*bell(h,vec3(.045,-.029,.012),vec3(.032,.013,.014)))-uFlex*(.0030*bell(h,vec3(.036,.027,.016),vec3(.024,.015,.016))+.0020*bell(h,vec3(.045,-.029,.012),vec3(.03,.012,.014)));
    float bin=uAtrophy*(.0112*bell(h,vec3(.058,.030,-.008),vec3(.026,.013,.013))+.0028*bump3(h.x,.026,.058,.092)*(.5-.5*cos((h.y+.0105)*299.)))-uFlex*.0022*bell(h,vec3(.060,.030,-.008),vec3(.022,.011,.012));      /* web of the thumb, and the grooves between the bones on the back */
    u+=LA*(pin*palm-bin*back);
    if(uThin>0.){u.z-=uThin*.0070*bell(h,vec3(.034,.046,.003),vec3(.024,.017,.020));u-=DA*uThin*.0070*bell(h,vec3(.076,.043,.001),vec3(.016,.015,.014));}           /* the ball of the thumb no longer bulges sideways, and the web between thumb and index finger sinks in */
    o+=vec3(-u.x,u.yz);}
  return o;}
void living(inout vec3 p,inout vec3 n,bool bend){vec3 o=livingOffset(p);if(bend&&p.x<0.&&(uFlex>0.||uAtrophy>0.||uBend>0.||uThin>0.)){vec3 a=normalize(abs(n.y)<.9?cross(n,vec3(0,1,0)):cross(n,vec3(1,0,0))),b=cross(n,a);const float e=.0025;vec3 A=a*e+livingOffset(p+a*e)-o,B=b*e+livingOffset(p+b*e)-o;vec3 m=cross(A,B);n=normalize(dot(m,n)<0.?-m:m);}p+=o;}`;
const SKIN_VERT = SHAPE + `void deform(inout vec3 p,inout vec3 n,VIn v){living(p,n,true);}`;
/** Head and hand are finer meshes of the same surface: each mesh stops exactly at the shared plane, so nothing overlaps even when it is glass. */
/** How far the clearing front still has to travel to reach a point: down the right arm from the fingertips, then outwards from the shoulder. */
const TRAVEL = `
const float FW=.034;                                                             /* width of the front */
float ahead(vec3 L){vec3 q=vec3(-L.x,L.yz)-SH;float s=dot(q,DA),l=length(q-DA*s),a=.8*(.745-s)+9.*max(0.,l-.062)*ramp(.42,.24,s)+4.*max(0.,l-.085),b=.596+.82*length(q);
  return min(a,b)/1.80+.060*(vnoise(L*8.)-.5)+.040*(vnoise(L*24.)-.5)-(1.-uSkin)*(1.+2.*FW)+FW;}
`;
const JOIN = `
void join(FIn f,float lap){float y=f.L.y-${CUT.neck.toFixed(4)},ax=abs(f.L.x),d=handFrame(f.L).x-(${CUT.wrist.toFixed(4)});              /* lap: solid skin overlaps a little, so no hairline can open */
  if(f.col.a<.25){if((y>lap&&ax<.12)||(d>lap&&ax>.33))discard;}else if(f.col.a<.75){if(y<=0.)discard;}else if(d<=0.)discard;}
/* how much living skin is left at this point: even everywhere, or (uSweep) clearing in a front that travels from the right hand over the body */
float keepArm(vec3 L){return mix(1.,smoothstep(.20,.34,dot(vec3(-L.x,L.yz)-SH,DA))*step(L.x,0.),uOnly);}
${TRAVEL}float skinLeft(vec3 L,out float edge){float k=smoothstep(0.,FW,ahead(L));k=mix(uSkin,k,uSweep);edge=k*(1.-k)*4.*uSweep;return k;}
#define FRONT (vec3(1.,.27,.04)*edge*edge*1.5)`;
const F4 = i => FINGERS.map(n => FJ[n][i][0].toFixed(4)).join(',');
/** The suit, drawn per pixel from the rest position so every seam stays sharp at any distance. */
const SUIT_GLSL = `
float ridge1(float x){x=1.-abs(2.*x-1.);return x*x*(1.5-.5*x);}
float line(float d,float w){return exp(-d*d/(w*w));}
float suitEdge(vec3 L){vec3 q=vec3(abs(L.x),L.yz)-SH;float s=dot(q,DA);float a=${SUIT.neck}-${SUIT.slope}*L.z-L.y,b=length(vec2(L.x,(L.z+.024)*.86))-${SUIT.collar.toFixed(4)},t=sat(.5+.5*(a-b)/.012),e=min(mix(b,a,t)+.012*t*(1.-t),L.y-${SUIT.ankle});return q.x>.02&&s>.05?min(e,${SUIT.sleeve}-s):e;}
void suit(inout Surface s,FIn f,vec3 L,float e){
  float ax=abs(L.x),near=ramp(4.2,1.2,f.z);vec3 q=vec3(ax,L.yz)-SH;float sa=dot(q,DA);bool arm=q.x>.02&&sa>.05;
  /* panels: raglan sleeves and shoulders, a front and back panel, a ribbed stripe that runs from the armpit down the outside of the leg */
  float leg=ramp(1.00,.84,L.y),an=atan(ax-.1*leg,L.z+.006+.012*leg*ramp(.5,.2,L.y));float side=min(an-1.02,2.10-an)*mix(.125,.062,leg);if(leg>.5&&ax<.1)side=-.05;
  float rag=dot(vec2(ax,L.y)-vec2(.064,1.462),normalize(vec2(.122,.094)));rag=arm?max(rag,.02):rag;side=min(side,-rag-.001);
  float axis=arm?sa:L.y,flow=sat((L.y-.1)/1.35);
  vec3 cBody=mix(vec3(.010,.250,.300),vec3(.012,.085,.300),smoothstep(.10,.62,flow));cBody=mix(cBody,vec3(.030,.040,.270),smoothstep(.60,1.,flow));
  vec3 cArm=mix(vec3(.170,.032,.330),vec3(.052,.050,.390),smoothstep(.10,.34,sa)),cSide=vec3(.006,.022,.105);
  float px=length(fwidth(L)),aw=max(.0004,px*.6),kR=smoothstep(-aw,aw,rag),kS=smoothstep(-aw,aw,side);vec3 c=mix(cBody,cArm,mix(smoothstep(-.115,.075,rag),kR,.22));c=mix(c,mix(cSide,c*.35,.35),mix(smoothstep(-.030,.020,side),kS,.45));
  float lw=max(.0011,px*.9),fine=.0011/lw,seam=max(line(rag,lw),line(side,lw)*(1.-kR))*fine,h=-seam*ramp(.0020,.0007,px);
  /* fine ribs in the stripe, a woven grain everywhere else */
  float rb=.5+.5*sin(axis*1257.);h+=rb*kS*.55*ramp(.0028,.0010,px);
  float g=vnoise(L*vec3(900.,420.,900.));h+=(g-.5)*.35*ramp(.0011,.0004,px);
  /* folds: only where cloth really gathers */
  vec3 w=L*vec3(7.,46.,7.)+vec3(0.,5.*vnoise(L*11.),0.);if(arm)w=vec3(sa*52.,q.z*9.+3.*vnoise(L*13.),dot(q,LA)*9.);
  float mk=arm?.55*line(sa-.30,.045)+.35*line(sa-.335,.02)+.12*line(sa-.10,.05):.50*line(L.y-1.085,.055)*smoothstep(.02,.09,ax)+.60*line(L.y-.500,.055)*ramp(.02,-.03,L.z)+.45*line(L.y-.165,.035);
  float f1=ridge1(vnoise(w));vec2 pit=vec2(ax-.170,L.y-1.352);float pr=length(pit);vec3 w2=pr<.16?vec3(pit/max(pr,.001)*3.4,pr*9.+L.z*5.+3.):vec3((L.y-.905)*26.+(ax-.075)*34.,ax*5.,L.z*5.);
  float mk2=pr<.16?.42*smoothstep(.010,.030,pr)*ramp(.095,.035,pr)*(1.-smoothstep(-.01,.045,q.x)*smoothstep(.02,.08,sa)):.60*line(length(vec2(ax-.075,L.y-.905)),.060)*smoothstep(.0,.05,L.z);float f2=ridge1(vnoise(w2));
  float fold=f1*mk+f2*mk2;
  /* hems: a soft raised band with two rows of stitches */
  float hem=ramp(.0135,.0125,e);h-=line(e-.0130,.0008)*.8*ramp(.0020,.0007,px);float st=line(e-.0098,.0005)+line(e-.0040,.0005);h-=st*.5*ramp(.0010,.0004,px)*smoothstep(-.2,.3,sin((arm?atan(q.z,dot(q,LA))*.042:atan(L.x,L.z)*.06)*2600.));
  s.albedo=c*(.82+.36*g)*(1.-.55*seam)*(1.-.18*hem)*(1.+.25*(fold-.25*(mk+mk2)));
  vec3 N0=s.N;s.N=bump(s.N,f.P,h,.00055);vec3 folded=bump(s.N,f.P,fold,.0052);if(mk+mk2>.01)s.N=folded;
  float nv=sat(dot(s.N,f.V)),up=.5+.5*s.N.y;vec3 sheen=mix(vec3(.02,.55,.75),vec3(.55,.22,1.),smoothstep(.2,.9,flow+.35*sin(an*1.0+L.y*3.)*.6));sheen=mix(sheen,vec3(.10,.35,.95),kS);
  s.rough=mix(.52,.60,kS)+.10*(g-.5);s.spec=.38;s.sss=.35;s.sssCol=normalize(c+.02)*1.2;s.trans=0.;s.rim=.62*mix(1.,.55,kS);s.rimPow=2.3;s.rimCol=sheen;
  float pitOcc=1.-.62*ramp(.075,.018,pr)*smoothstep(-.02,.01,rag+.03);s.albedo*=pitOcc;s.rim*=pitOcc;s.spec*=pitOcc;      /* cloth meets cloth in the armpit: no light gets in */
  s.emis+=c*sheen*pow(1.-nv,1.2)*.35*(.4+.6*up)*pitOcc;
}`;
const SKIN_SURF = FRAME + JOIN + SUIT_GLSL + `
const vec4 PIP=vec4(${F4(1)}),DIP=vec4(${F4(2)}),MCP=vec4(${F4(0)});
void surface(inout Surface s,FIn f){
  join(f,.0012);float edge,k=skinLeft(f.L,edge);s.alpha=k;if(uPass>.5)return;
  float veil=0.;if(uVeil>0.&&f.L.x<0.){vec3 h=handFrame(f.L);veil=uVeil*smoothstep(-.014,-.002,h.x)*(1.-k)*(1.-uBare*ramp(.104,.078,h.x)*ramp(.066,.050,h.y));}if(k<.002&&veil<.004)discard;
  vec3 L=f.L;float near=ramp(2.6,.5,f.z);
  float cloth=0.;Surface c_=s;float e=suitEdge(L);suit(c_,f,L,e);if(f.col.a<.25){cloth=step(-.0002,e);s.albedo*=1.-.45*exp(min(e,0.)/.006);}                 /* skin next to a hem lies in its soft shadow; the suit is worked out for both sides, because its relief needs neighbouring pixels */
  float mot=.65*vnoise(L*vec3(26.,19.,26.)+3.)+.35*vnoise(L*vec3(74.,60.,74.));s.albedo*=mix(vec3(1.10,1.07,1.04),vec3(.90,.80,.78),mot);               /* living skin is never one colour */
  float h=0.,hk=.0,smoothSkin=1.;
  if(f.col.a>.75){vec3 q=handFrame(L);float c=0.,w=0.;
    if(q.x>.100){vec4 e=vec4(q.x);float i=q.y>.0205?0.:q.y>-.0015?1.:q.y>-.0230?2.:3.;vec3 J=i<.5?vec3(MCP.x,PIP.x,DIP.x):i<1.5?vec3(MCP.y,PIP.y,DIP.y):i<2.5?vec3(MCP.z,PIP.z,DIP.z):vec3(MCP.w,PIP.w,DIP.w);
      float jj=vnoise(L*110.)*.0007-.00035;if(q.y<.047){if(q.z>-.001){c=max(line(q.x-J.y+jj,.0006),line(q.x-J.y-.0022+jj,.0005)*.6);c=max(c,line(q.x-J.z+jj,.0006));c=max(c,line(q.x-J.x-.0165+jj,.0007));c*=ramp(.046,.039,q.y);}
        else{float a=q.x-J.y;float br=.25+.75*vnoise(vec3(q.x*300.,q.y*900.,q.z*500.));w=line(a,.0042)*(.5+.5*sin(a*3600.+jj*3400.))*br;float b=q.x-J.z;w=max(w,.6*line(b,.0028)*(.5+.5*sin(b*4400.+jj*3400.))*br);}}}
    else if(q.z>0.){float jj=vnoise(L*90.)*.004-.002;vec2 p=q.xy+jj*.6;
      c=line(length((p-vec2(.0400,.0450))*vec2(1.,1.06))-.0425,.0011)*ramp(.037,.030,q.y)*smoothstep(.006,.030,q.x);                                  /* around the thumb pad */
      c=max(c,line(q.x-.0735-(q.y-.030)*(.30+q.y*3.),.0011)*smoothstep(-.027,-.004,q.y)*ramp(.036,.026,q.y)); /* across the middle */
      c=max(c,line(q.x-.0800-(q.y+.040)*(.05+(q.y+.040)*3.6),.0011)*smoothstep(-.042,-.030,q.y)*ramp(.018,.006,q.y));   /* below the fingers */
      c=max(c,.7*line(q.x+.0015+q.y*q.y*4.,.0007)*ramp(.024,.012,abs(q.y)));}
    s.albedo*=mix(vec3(1.),vec3(.80,.58,.52),c*.30);s.albedo*=mix(vec3(1.),vec3(.90,.72,.68),w*.35);h-=c*.45+w*.26;hk=.00022;
    vec2 u=f.uv;float e=pow(pow(abs(u.x),3.)+pow(abs(u.y),3.),1./3.);float nail=ramp(1.03,.95,e);
    if(nail>0.){float moon=ramp(.40,.30,length((u-vec2(0.,-1.02))*vec2(.62,1.))),tipE=smoothstep(.80,.88,u.y+u.x*u.x*.10);s.albedo=mix(s.albedo,mix(mix(vec3(.90,.42,.32),vec3(.95,.70,.60),moon*.8),vec3(.98,.84,.74),tipE),nail*.85);s.rough=mix(s.rough,.20,nail);s.spec=mix(s.spec,.9,nail);h*=1.-nail;smoothSkin=1.-nail;}
    s.albedo*=1.-.35*line(e-1.05,.06)*ramp(.75,.2,u.y);}
  else if(f.col.a>.25){float hair=f.uv.x;
    if(L.z>.03){float ax=abs(L.x);
      /* closed lids: the line where they meet, and the fold above */
      float dx=ax-.0322,in_=smoothstep(.0145,.0185,ax)*ramp(.0510,.0460,ax),ly=L.y-1.6778-11.*dx*dx,cy=L.y-1.6938+13.*dx*dx-dx*.05;
      float lid=line(ly,.0010)*in_,fold=line(cy,.0011)*smoothstep(.0150,.0200,ax)*ramp(.0500,.0440,ax);
      s.albedo=mix(s.albedo,vec3(.050,.014,.022),lid*.80);s.albedo*=1.-.38*fold*vec3(.6,1.,1.);
      /* lips */
      float ty=1.6303-.0013*line(ax,.0035)-.0068*smoothstep(.006,.0262,ax),by=1.6094+.0125*smoothstep(.004,.0262,ax),lipM=ramp(.0010,-.0010,L.y-ty)*smoothstep(-.0010,.0010,L.y-by)*ramp(.0262,.0235,ax);
      float my=L.y-1.6207-2.6*ax*ax+.0008*line(ax,.004),mouth=line(my,.0009)*ramp(.0275,.0225,ax);
      float lipT=vnoise(vec3(L.x*900.,L.y*120.,3.));s.albedo=mix(s.albedo,vec3(.500,.100,.085)*(.86+.28*lipT),lipM*.62);s.rough=mix(s.rough,.30,lipM);s.albedo=mix(s.albedo,vec3(.100,.018,.022),mouth*.85);
      h-=lid*1.0+fold*.55+mouth*.7+lipM*lipT*.10;s.rough=mix(s.rough,.7,mouth);s.spec*=1.-.8*mouth;hk=.00055;
      float bx=(ax-.0110)/.0400,brow=ramp(1.25,.25,abs(L.y-1.7020-.0058*bx+.0085*bx*bx*bx)/mix(.0040,.0014,sat(bx)))*smoothstep(-.05,.18,bx)*ramp(1.05,.70,bx);s.albedo=mix(s.albedo,vec3(.130,.040,.045),brow*.60);}
    if(hair>0.){s.albedo=mix(s.albedo,vec3(.028,.009,.015),hair*.96);s.rough=mix(s.rough,.8,hair);s.spec*=1.-hair;s.sss=mix(s.sss,.1,hair);s.rim*=1.-hair;}}
  /* pores and fine relief, only when we are close enough to see them */
  {float a=vnoise(L*1400.),b=vnoise(L*520.),k=max(hk,.00010);h+=(a*.5+b*.5)*near*smoothSkin*(.00010+.00016*veil)/k;s.rough+=(b-.5)*.12*near*smoothSkin;vec3 n=bump(s.N,f.P,h,k);if(dot(n,n)>.5)s.N=n;}
  if(cloth>.5)s=c_;if(!(dot(s.N,s.N)>.5))s.N=normalize(f.N);s.emis+=FRONT;s.rim*=.35+.65*smoothstep(-.6,.5,f.N.y+.3);
  if(veil>0.){vec3 hf=handFrame(L);float nv=sat(dot(s.N,f.V)),th=pow(nv,1.25),up=.5+.5*dot(f.N,uKeyDir),fing=smoothstep(-.012,.026,hf.x),pulse=uFlex*(.35+.65*up);
    vec3 skin=s.albedo*vec3(1.02,.66,.62),glow=mix(vec3(1.,.36,.08),mix(vec3(.42,.006,.050),vec3(.95,.10,.06),up),th);                                       /* the skin keeps its creases and nails; light from the working muscles fills it: orange where it is thin, ruby where it is thick */
    s.albedo=mix(glow*.75,skin,mix(.35,.84,fing))*mix(vec3(1.),vec3(.62,.34,.42),ramp(.62,.30,mot)*.55);s.sss=.60;s.sssCol=vec3(1.,.12,.08);s.trans=.35;s.rough=max(.40,s.rough-.04);s.spec=mix(.35,.62,smoothSkin<.5?1.:0.)+.2;s.rim=.72;s.rimPow=2.2;s.rimCol=mix(vec3(.25,.80,1.),vec3(1.,.36,.66),smoothstep(-.35,.35,f.N.x));
    s.emis+=glow*(.01+.10*pulse+.40*(.35+.65*uFlex)*pow(1.-nv,2.4))*(.45+1.1*mot);s.alpha=max(k,mix(0.,smoothstep(.10,.80,veil+.22*(mot-.5)),fing));}
}`;
/** Hair: each ribbon is shaded as a round fibre with two highlights shifted along it. */
const HAIR_SURF = FRAME + JOIN + `
float shadow(vec3 P,vec3 N);
void surface(inout Surface s,FIn f){
  float edge,k=skinLeft(f.L,edge);s.alpha=k;if(uPass>.5)return;
  vec3 a=dFdx(f.P),b=dFdy(f.P);vec2 p=dFdx(f.uv),q=dFdy(f.uv);float det=p.x*q.y-q.x*p.y;vec3 T=(a*q.y-b*p.y)*sign(det);T=dot(T,T)>1e-20?normalize(T):vec3(0,-1,0);
  float root=smoothstep(.0,.45,f.uv.x),fine=step(.5,f.col.a);s.albedo*=mix(.35,1.15,max(root,fine));s.N=normalize(f.N);float sh=fine>.5?1.:shadow(f.P,f.N);
  vec3 sum=vec3(0);vec3 D[3]=vec3[3](uKeyDir,uRimADir,uRimBDir),Q[3]=vec3[3](uKeyCol,uRimACol,uRimBCol);
  for(int i=0;i<3;i++){vec3 H=normalize(D[i]+f.V);float th=dot(T,H),s1=sqrt(max(0.,1.-pow(abs(th+.10),2.))),s2=sqrt(max(0.,1.-pow(abs(th-.14),2.))),l=smoothstep(-.35,.6,dot(s.N,D[i]));sum+=Q[i]*l*(i==0?sh:1.)*(vec3(.9,.75,.70)*pow(s1,110.)*.11+s.albedo*7.*pow(s2,26.)*.16);}
  s.emis+=sum*root*(1.-fine*.7)+FRONT*.7;
}`;
const GLASS_SURF = FRAME + JOIN + `
void surface(inout Surface s,FIn f){
  join(f,0.);float edge,k=skinLeft(f.L,edge),g=1.-k;{vec3 q=vec3(abs(f.L.x),f.L.yz)-SH;float a=(dot(q,DA)-.295)/.024;g*=1.-.9*uBend*step(f.L.x,0.)*exp(-a*a)*smoothstep(-.006,.012,q.z)*smoothstep(-.070,-.050,dot(q,LA));if(uVeil>0.&&f.L.x<0.)g*=1.-.97*uVeil*smoothstep(-.02,.05,handFrame(f.L).x);}if(g<.004)discard;      /* the folded inside of the elbow would only show as a bright scrap */
  float nv=sat(dot(f.N,f.V)),fr=pow(1.-nv,3.3),thin=pow(1.-nv,8.);
  float side=.5+.5*dot(f.N,normalize(vec3(.85,-.25,.15)));vec3 A=uGlassA,B=uGlassB,c=mix(A,B,smoothstep(.25,.80,side+.18*sin(f.P.y*5.)));   /* two coloured lights run along the outline */
  vec3 R=reflect(-f.V,f.N);float win=ramp(.10,.0,abs(R.x*.8+R.z*.3-.42)-.10)*smoothstep(.05,.35,R.y)+.6*ramp(.08,.0,abs(R.x+.72)-.05)*ramp(.75,.45,abs(R.y-.1));                /* soft boxes mirrored in the glass */
  s.albedo=vec3(.10,.12,.22);s.rough=.25;s.spec=.2;s.sss=0.;s.rim=0.;
  float fl=uFlesh*.30*(1.-.6*fr),wrap=.5+.5*dot(f.N,uKeyDir);vec3 body=mix(vec3(.55,.05,.20),vec3(1.,.48,.36),wrap*wrap)*(.25+.75*wrap);          /* a breath of warm flesh in the glass, so overlapping fingers still read as a hand */
  float a=.030+.46*fr+.34*thin+.02*win+fl;win*=.25+1.6*fr;s.emis=((c*(fr*.92+thin*1.35)+vec3(1.,.97,.95)*win*.26+c*.022)*uGlow+body*fl)/max(a,.05);s.emis+=FRONT*.8;s.alpha=clamp(a+edge*.10,0.,1.)*g*keepArm(f.L);
}`;
const MUSCLE_VERT = SHAPE + `void deform(inout vec3 p,inout vec3 n,VIn v){float a=v.col.a;if(uSlim>.5){p+=n*uFlex*.0006;return;}p+=n*(uFlex*.0011-uAtrophy*.0019)*step(.01,a);living(p,n,false);}`;      // uSlim: the muscles of the wasted hand, already laid into their hollow: see slimMuscle()
const ARM_ONLY = `const vec3 SH=${v3(SH)},DA=${v3(D)};${TRAVEL}
float open(vec3 L){return uSweep>.5?step(ahead(L),.15):1.;}
float keepArm(vec3 L){return mix(1.,smoothstep(.20,.34,dot(vec3(-L.x,L.yz)-SH,DA))*step(L.x,0.),uOnly);}
`;
const MUSCLE_SURF = ARM_ONLY + `
void surface(inout Surface s,FIn f){
  float nv=sat(dot(f.N,f.V)),fr=pow(1.-nv,1.4),show=pow(uShow,mix(1.05,.40,fr));show=mix(show,1.,.7*step(.01,f.col.a)*sat(uFlex)*step(.02,uShow));show*=keepArm(f.L)*open(f.L);{float slim=smoothstep(.0,.5,uThin);show*=uSlim>.5?slim:f.L.x<0.&&f.col.a>.7?1.-slim:1.;}
  float id=floor(f.uv.x),u=fract(f.uv.x),v=f.uv.y,red=smoothstep(.30,.62,(s.albedo.r-s.albedo.g)/max(s.albedo.r,.02)),hs=fract(id*.618),tip=mix(smoothstep(.0,uSlim>.5?.16:.055,min(u,1.-u)),1.,red);
  if(uVeil>.4&&f.L.x<0.)show*=1.-smoothstep(.40,.64,uVeil)*smoothstep(-.004,.014,dot(vec3(-f.L.x,f.L.yz)-SH,DA)-${dot(sub(WR, SH), D).toFixed(4)});      /* the muscles are gone before the skin of the fist has closed over them, so nothing pokes through */
  s.alpha=show*tip;if(uPass>.5)return;s.albedo*=mix(.45,1.,tip);        /* tendons melt into the bone instead of ending in a blunt bright cap */
                  /* red = flesh, 0 = tendon; hs = each muscle's own shade */
  float w=max(fwidth(f.uv.y),1e-4),a=vnoise(vec3(v+.25*sin(u*7.+id),u*5.,id*3.1)),b=vnoise(vec3(v*4.,u*9.,id*1.7))*ramp(.45,.12,w)+.5*smoothstep(.12,.45,w),c=vnoise(vec3(v*12.,u*16.,id))*ramp(.16,.04,w)+.5*smoothstep(.04,.16,w);
  float h=a*1.1+b*.8+c*.35,t=sat(h*.62-.10);
  s.albedo*=mix(mix(vec3(1.10,.80,.72),vec3(.80,.62,1.35),hs),vec3(1.),.45)*mix(vec3(1.),mix(vec3(.50,.34,.62),vec3(1.30,1.34,1.22),t),.30+.70*red);
  float web=smoothstep(.60,.86,a)*smoothstep(.35,.75,c)*red*ramp(.40,.10,w);s.albedo=mix(s.albedo,vec3(.95,.62,.60),web*.42);                      /* thin pearly sheets of fascia lie over the fibres */
  s.albedo*=mix(vec3(.98,.95,1.04),vec3(.86,.60,.66),red);s.N=bump(s.N,f.P,h,.00050*ramp(.70,.20,w));s.rough=mix(.40,.36,red)+.16*(b-.5);
  float act=f.col.a*uFlex,wave=.72+.28*sin(uBeat+v*.8+u*9.);vec3 hot=mix(vec3(1.,.05,.07),vec3(1.,.30,.13),a*a*1.2);s.emis+=hot*act*red*(.25+.9*b)*wave*1.05;s.albedo=mix(s.albedo,vec3(1.,.20,.16),act*.45*red);
  float ill=step(.01,f.col.a)*uAtrophy;s.albedo=mix(s.albedo,vec3(dot(s.albedo,vec3(.4,.4,.2)))*vec3(1.25,.88,.92),ill*.42*red);
  s.emis+=mix(vec3(.10,.02,.30),vec3(.42,.03,.16),smoothstep(-.6,.7,f.N.y))*pow(1.-nv,2.2)*.55*red;                                                         /* violet light creeps round the turning edges, so no belly ends flat */
  s.sss=mix(.30,.55,red);s.sssCol=mix(vec3(.95,.62,.70),s.sssCol,red);s.rim=.60;s.rimPow=2.6;s.rimCol=mix(vec3(1.,.62,.72),vec3(.62,.85,1.),smoothstep(-.3,.5,f.N.x));s.rim*=tip;s.spec=mix(.7*tip,1.05,red);
}`;
/** Dark flesh behind the muscles. It leaves before the muscles do, so nerves and brain are never hidden. */
const DEEP_SURF = ARM_ONLY + `void surface(inout Surface s,FIn f){s.alpha=smoothstep(.55,.97,uShow)*keepArm(f.L)*open(f.L);if(uPass>.5)return;float n=vnoise(f.L*vec3(90.,22.,90.)),m=vnoise(f.L*vec3(300.,60.,300.));s.albedo=mix(vec3(.16,.010,.045),vec3(.40,.030,.070),n*.7+m*.3);s.N=bump(s.N,f.P,n+.5*m,.0012);s.rough=.5;s.spec=.5;s.rim=.12;}`;
const BONE_SURF = ARM_ONLY + `void surface(inout Surface s,FIn f){float fr=pow(1.-sat(dot(f.N,f.V)),1.4);s.alpha=pow(uShow,mix(1.7,.6,fr))*keepArm(f.L)*open(f.L);if(uPass>.5)return;float n=vnoise(f.L*vec3(160.,60.,160.));s.albedo*=mix(vec3(.62,.56,.66),vec3(.80,.76,.80),n);s.N=bump(s.N,f.P,n,.0004);}`;

// ---- 7. the stage: a still sheet of water under a dawn sky ------------------------------------------
/** Sky for env.bgHook. Colour bands lie low over the horizon, so they stay in view of a long lens. Below the horizon the same sky is mirrored in a rippled lake, with the sun drawn out into a glittering path.
 *  uSun 0..1 daylight, uMist 0..1 far hills, uBokeh 0..1 soft discs of far light, uLow and uHigh the colours above the horizon colour. */
export const SKY = `
uniform float uSun,uMist,uBokeh;uniform vec3 uSunDir,uSunCol,uHorizon,uRidge,uLow,uHigh;
float ridge(float a,float k,float s){return .008+.034*fbm(vec3(a*k,s,1.7))*k*.52;}
vec3 discs(vec3 d,float sc,float seed,float t){vec2 p=vec2(atan(d.x,-d.z),d.y)*sc+vec2(t*.05,t*.03)*(seed-1.5);vec2 c=floor(p),f=fract(p)-.5;float h=hash12(c+seed*17.),k=hash12(c*1.7+seed*31.),r=.16+.20*k;vec2 o=(vec2(hash12(c+3.1),hash12(c+7.7))-.5)*(1.-2.*r);
  float l=length(f-o);vec3 q=h<.4?uHorizon:h<.7?uLow:vec3(.12,.55,1.);return q*step(.42,k)*ramp(r,r*.90,l)*(.50+.50*smoothstep(r*.45,r,l))*(.6+.4*sin(t*(.5+k)+h*40.));}
vec3 background(vec3 c,vec3 d,vec2 uv){
  float up=abs(d.y),wet=step(d.y,0.),day=smoothstep(0.,.75,uSun);vec3 sd=normalize(uSunDir);vec2 wp=d.xz/max(up,.004)*max(uEye.y,.2)+uEye.xz;float far=length(wp-uEye.xz);
  if(wet>.5){float w=vnoise(vec3(wp*vec2(.9,2.6),uTime*.35))-.5+.5*(vnoise(vec3(wp*vec2(2.6,7.),uTime*.7))-.5)*ramp(40.,8.,far);up=abs(up+w*.030*smoothstep(0.,.05,up));}
  vec3 e=normalize(vec3(d.x,up,d.z));vec3 b=bgBase(e);float a=atan(e.x,-e.z),as=atan(sd.x,-sd.z),da=a-as,s=max(dot(e,sd),0.);
  vec3 g=mix(uHorizon*1.25,uLow,smoothstep(.0,.075,up));g=mix(g,uHigh,smoothstep(.06,.215,up));g=mix(g,b,smoothstep(.17,.42,up));g*=.78+.45*exp(-da*da*1.6);b=mix(b,g,day);
  if(wet<.5){vec3 sp=vec3(floor(vec2(a,up)*190.),1.);float h=hash12(sp.xy);vec2 q=fract(vec2(a,up)*190.)-.5;b+=vec3(.75,.85,1.)*step(.978,h)*exp(-dot(q,q)*70.)*(.6+.4*sin(uTime*(1.+h*9.)+h*400.))*(1.-day)*uMist*smoothstep(.03,.16,up)*1.6;}
  vec2 q=e.xz/(e.y+.16);float n=fbm(vec3(q*vec2(.55,1.5),uTime*.012)),m=fbm(vec3(q*vec2(1.5,4.6)+n*1.5,4.+uTime*.02));                 /* high thin clouds, lit from below */
  float cl=smoothstep(.46,.74,m)*smoothstep(.05,.20,up);vec3 lit=mix(uLow,uHorizon,.35+.65*pow(s,5.))*(.55+1.0*pow(s,8.));b=mix(b,mix(b*.62,lit,smoothstep(.50,.72,m+.25*(n-.5))),cl*.72*day);b*=1.-.16*(1.-n)*day;
  float bar=fbm(vec3(a*3.2+n,up*34.+a*1.2,7.+uTime*.015)),bk=smoothstep(.50,.66,bar)*smoothstep(.012,.035,up)*ramp(.19,.09,up);           /* long bars of cloud in front of the sun */
  float core=smoothstep(.99962,.99984,s);vec3 sun=uSunCol*uSun*(core*4.4*uSun*uSun+pow(s,2600.)*1.5+pow(s,420.)*.75+pow(s,60.)*.34+pow(s,12.)*.10);
  float ang=atan(e.y-sd.y,da),ray=vnoise(vec3(cos(ang)*5.,sin(ang)*5.,uTime*.10));sun+=uSunCol*uSun*pow(s,30.)*.22*smoothstep(.25,.95,ray)*(.6+.4*uSun)*(1.-wet);
  float px=fwidth(wp.y);if(wet>.5){float gl=mix(.42,smoothstep(.46,.80,vnoise(vec3(wp*vec2(2.2,8.5),uTime*.9)))*1.35,ramp(1.,.12,px));float w=.020+.16*up;sun=uSunCol*uSun*(pow(s,40.)*.10+exp(-da*da/(w*w))*exp(-up*6.5)*gl*1.5);}
  b+=sun*(1.-.72*bk*(1.-wet));b=mix(b,uRidge*.55+uHigh*.25+uLow*.12,bk*.55*day);b+=uHorizon*uSun*bk*(1.-smoothstep(.50,.60,bar))*pow(s,18.)*1.6;
  for(int i=0;i<4;i++){float k=1.5+float(3-i)*.95,y=ridge(a+float(i)*1.7,k,float(i)*7.+2.)*(1.42-.33*float(i));float w=ramp(y+.0016,y-.0016,up);vec3 col=mix(mix(uRidge,uHigh,.25)*(1.05-.20*float(i)),uHorizon*.55,(.42-.13*float(i))*day*(.45+.55*exp(-da*da*2.)));col+=uHorizon*.22*day*ramp(y,0.,up);b=mix(b,mix(b,col,.62+.10*float(i)),w*uMist);}
  if(uBokeh>.003)b+=(discs(d,5.5,1.,uTime)*.20+discs(d,9.,2.,uTime)*.16)*uBokeh;
  return b;}`;
export const SKY0 = { uSun: 1, uMist: 1, uBokeh: 0, uSunDir: [.34, .075, -1], uSunCol: rgb('#ffcf8a'), uHorizon: rgb('#ff9a4e'), uRidge: rgb('#3a1f78'), uLow: rgb('#f2517a'), uHigh: rgb('#6a2cb4') };
const WATER_SURF = `
float shadow(vec3 P,vec3 N);
void surface(inout Surface s,FIn f){
  vec2 q=f.P.xz;float t=uT,far=length(f.P-uEye);float calm=1./(1.+far*.22);
  vec2 g=.010*vec2(cos(q.x*5.3+t*.8+1.7*sin(q.y*2.1+t*.3)),cos(q.y*6.1-t*.7+1.9*sin(q.x*1.7-t*.4)))+.008*vec2(cos(q.x*13.+q.y*7.+t*1.7),cos(q.y*15.-q.x*5.-t*1.4));g*=calm;float ring=0.;
  for(int i=0;i<8;i++){vec4 k=vec4(uStep[i*4],uStep[i*4+1],uStep[i*4+2],uStep[i*4+3]);if(k.w<=0.)continue;vec2 r=q-k.xy;float l=length(r),R=k.z*.62,w=.045+.05*k.z,x=(l-R)/w,e=exp(-x*x)*k.w*smoothstep(0.,.10,k.z)*exp(-k.z*1.35);float h=sin((l-R)*62.)*e;ring+=abs(h);g+=r/max(l,.02)*h*.20;}
  vec3 N=normalize(vec3(-g.x,1.,-g.y));float F=.03+.97*pow(1.-sat(dot(N,f.V)),3.6);vec3 R=reflect(-f.V,N);R.y=abs(R.y);
  float sun=max(dot(R,normalize(uSunDir)),0.);vec3 sky=bgBase(R);
  float sh=mix(1.,shadow(f.P,vec3(0,1,0)),ramp(26.,8.,far));
  vec3 c=uDeep*(.55+.45*sh)+sky*.10+uSunCol*(pow(sun,420.)*1.6+pow(sun,40.)*.12)*uSun*sh+uGlowCol*ring*1.1;
  float a=mix(.78,.16,F);a=mix(a,min(a+.34,.92),1.-sh);a=max(a,sat(ring*.8));a*=ramp(46.,20.,far)*uWet;
  s.albedo=vec3(0);s.spec=0.;s.sss=0.;s.rim=0.;s.emis=c;s.alpha=a;
}`;
/** Drifting points of light. Each one is drawn as large as the lens would blur it (uLens: point in focus, aperture), so far ones turn into soft discs instead of a handful of separate dots. */
const MOTE_VERT = `void deform(inout vec3 p,inout vec3 n,VIn v){vec4 d=v.dat;vec3 o=vec3(.35*sin(uT*.23*(.6+d.x)+d.y*40.),.10*sin(uT*.31+d.z*30.)+mod(d.w*3.2+uT*(.03+.05*d.x),3.2)-v.ipos.y,.35*cos(uT*.19*(.6+d.y)+d.x*37.));
  float F=length(uEye-uLens.xyz),z=length(v.ipos+o-uEye),c=uLens.w*abs(z-F)/F*.95/iPos.w,g=1.+c*c;p*=sqrt(g);vDat=vec4(d.x,d.y,smoothstep(1.,6.,g),pow(g,-.60)*smoothstep(.25,.7,z));p+=o/iPos.w;}`;
const MOTE_SURF = `void surface(inout Surface s,FIn f){float c=sat(dot(f.N,f.V)),r=1.-c*c;s.spec=0.;s.sss=0.;s.rim=0.;s.albedo=vec3(0);float tw=.55+.45*sin(uT*(1.1+f.dat.x*1.7)+f.dat.y*40.);
  s.emis=f.icol.rgb*f.icol.a*tw*uGain*f.dat.w*mix(5.,2.6,f.dat.z);s.alpha=mix(exp(-r*4.5)*ramp(1.,.7,r),ramp(1.,.55,r)*(.75+.25*r),f.dat.z);}`;

export function headMesh(F) { const H = new Field(); H.items = F.items.filter(i => i.f(0, 1.65, 0) < .12 && i.op !== 'and' || i.f(0, 1.53, 0) < .06); return halfMesh(H, [0, CUT.neck - .006, -.112], [.100, 1.806, .124], CELL.head); }

// ---- 7b. growing the shapes ------------------------------------------------------------------------
/** The heavy shapes as independent jobs. Each one returns named geometries of the left half (hair: both sides). */
const GROW = {
  body() { const F = bodyField(), G = new Field(), beyond = (x, y, z) => x < WR[0] - .10 ? -1 : (x - WR[0]) * D[0] + (y - WR[1]) * D[1] - .012; G.items = [...F.items, { f: beyond, k: 0, op: 'and' }];   // the body mesh stops just past the wrist
    const body = skinMesh(paintSkin(halfMesh(G, [0, -.004, -.15], [.46, CUT.neck + .008, .20], CELL.body), 'body')); return { body, deep: deepLayer(body) }; },
  head() { const head = skinMesh(paintSkin(headMesh(bodyField()), 'head')); return { head, hair: buildHair(head) }; },
  hand() { return { hand: skinMesh(paintSkin(meshField(new HandField(), [[.385, .70, -.056], [.545, .965, .096]], CELL.hand), 'hand')) }; },
  flesh() { const F = bodyField(), HF = new HandField(); return { muscles: skinMesh(merge(MUSCLES.map((m, i) => buildMuscle(m, F, HF, i)))), bones: skinMesh(buildBones(F, HF)), slim: slimHand(HF) }; },
};
const WORKER = 'soma-form', timed = n => { const t = performance.now(), o = GROW[n](); return [o, `${n} ${(performance.now() - t).toFixed(0)}`]; };
if (typeof WorkerGlobalScope !== 'undefined' && globalThis.name === WORKER) {                                                      // this same file, running as one of its own workers
  onmessage = e => { Object.assign(C, e.data.colours); const [o, ms] = timed(e.data.job), move = new Set(Object.values(o).flatMap(g => Object.values(g)).filter(a => a?.buffer).map(a => a.buffer)); postMessage({ o, ms }, [...move]); }; postMessage('ready');
}
/** Start all jobs. started: workers are running (or have been given up). done: all geometries, plus ms per job. Without workers the same jobs run right here. */
function grow() {
  const names = Object.keys(GROW), out = { how: 'in ' + names.length + ' workers' }, here = () => { out.how = 'on the main thread'; return names.map(timed); }, W = []; let go;
  const jobs = Promise.all(names.map(n => new Promise((ok, no) => { const w = new Worker(new URL(import.meta.url), { type: 'module', name: WORKER }); W.push(w); w.onerror = no; w.onmessageerror = no; w.onmessage = e => { if (e.data !== 'ready') return ok([e.data.o, e.data.ms]); w.live = true; w.postMessage({ job: n, colours: { ...C } }); if (W.length === names.length && W.every(v => v.live)) go(); }; })));
  out.started = new Promise(ok => { go = ok; jobs.catch(ok); }); out.done = jobs.catch(here).then(L => { W.forEach(w => w.terminate()); return Object.assign({ ms: L.map(l => l[1]) }, ...L.map(l => l[0])); }); return out;
}

// ---- 8. the assembled person ----------------------------------------------------------------------
/** Builds all meshes and returns the part of the body scene that belongs to form.js. Extra optional parameters beyond body.js:
 *  sweep 0..1   skin clears as a front travelling out from the right hand instead of evenly       bones 0..1   skeleton hints (default follows muscle)
 *  shell 0..1.5 brightness of the glass outline (default 1)                                        flesh 0..1   warm tint inside the glass (default 0)
 *  veil 0..1    right hand and forearm as warm light shining through flesh, over the muscles (default 0)
 *  bare 0..1    the palm stays clear glass under the veil, so its muscles can be seen (default 0)
 *  thin 0..1    the small muscles of the hand are wasted, those of the thumb side most, on top of atrophy: slim muscles in place of the full ones, and the ball of the thumb and the web beside it sink in (default 0)
 *  armOnly 0..1 everything but the right forearm and hand melts away (default 0)
 *  ground 0..1  still water with reflections and footfall ripples (default 0)                      motes 0..1   drifting points of light (default 0)
 *  lens         {focus, aperture} of the shot's camera, so the motes blur like everything else
 *  deep         colour of the water      stopAt  the walk ends at the origin at this second        world        env overrides for this shot, bgUniforms included */
export async function buildForm(E, root) {
  const t0 = performance.now(), shapes = grow(); await shapes.started;                                                            // the shapes grow in workers while the shaders compile here
  const live = { uSkin: 1, uSweep: 0, uBreath: 0, uFlex: 0, uAtrophy: 0, uThin: 0, uBend: 0, uOnly: 0 }, look = { uSkin: 1, uSweep: 0, uVeil: 0 };
  const M = sideBySide(E, () => ({
    skin: E.material({ name: 'skin', color: '#ffffff', vertexColor: true, skin: true, sss: .40, sssColor: '#ffa88c', trans: .20, rough: .42, spec: .55, rim: .45, rimPow: 3.4, rimColor: C.skinRim, side: 'front', vert: SKIN_VERT, surf: SKIN_SURF, uniforms: { ...live, ...look, uBare: 0 } }),
    hair: E.material({ name: 'hair', color: '#ffffff', vertexColor: true, skin: true, side: 'double', sss: .30, sssColor: '#ff7a5a', rough: .5, spec: 0, rim: .25, rimPow: 2.5, rimColor: '#ffb89a', surf: HAIR_SURF, uniforms: { ...look, uOnly: 0 } }),
    glass: E.material({ name: 'glass skin', blend: 'alpha', side: 'front', skin: true, vert: SKIN_VERT, surf: GLASS_SURF, uniforms: { ...live, ...look, uGlow: 1, uFlesh: 0, uGlassA: rgb('#5fdcff'), uGlassB: rgb('#ff8fc4') } }),
    muscle: E.material({ name: 'muscle', color: '#ffffff', vertexColor: true, skin: true, side: 'front', sss: .55, sssColor: '#ff2038', trans: .10, rough: .30, spec: .6, rim: .5, rimColor: '#ff9d90', vert: MUSCLE_VERT, surf: MUSCLE_SURF, uniforms: { ...live, uShow: 1, uBeat: 0, uVeil: 0, uSlim: 0 } }),
    bone: E.material({ name: 'bone hints', color: C.bone, skin: true, side: 'front', sss: .7, sssColor: '#ffb38c', rough: .35, spec: .6, rim: .35, rimColor: '#ffd9c8', vert: SHAPE + `void deform(inout vec3 p,inout vec3 n,VIn v){}`, surf: BONE_SURF, uniforms: { ...live, uShow: 1 } }),
    deep: E.material({ name: 'deep flesh', color: '#ffffff', skin: true, side: 'front', sss: .3, sssColor: '#ff1f4a', vert: SHAPE + `void deform(inout vec3 p,inout vec3 n,VIn v){living(p,n,false);}`, surf: DEEP_SURF, uniforms: { ...live, uShow: 1 } }),
    water: E.material({ name: 'water', blend: 'alpha', side: 'front', surf: WATER_SURF, uniforms: { uT: 0, uWet: 1, uSun: 1, uSunDir: SKY0.uSunDir, uSunCol: SKY0.uSunCol, uDeep: rgb('#2a1560'), uGlowCol: rgb('#ffb48a'), uStep: new Array(32).fill(0) } }),
    motes: E.material({ name: 'motes', blend: 'add', side: 'front', color: '#000000', vert: MOTE_VERT, surf: MOTE_SURF, uniforms: { uT: 0, uGain: 1, uLens: [0, 1, 0, 0] } }),
  })), t1 = performance.now(), geo = await shapes.done, t2 = performance.now();
  const skinGeo = merge([geo.body, geo.head, geo.hand].flatMap(g => [g, mirror(g)])), quiet = { ...geo.muscles, col: geo.muscles.col.slice() }, mR = mirror(geo.muscles); for (let i = 3; i < quiet.col.length; i += 4) quiet.col[i] = 0;                       // only the right arm answers uFlex
  const muscleGeo = merge([quiet, mR]), deepGeo = merge([geo.deep, mirror(geo.deep)]), boneGeo = merge([geo.bones, mirror(geo.bones)]);
  const skin = E.mesh(skinGeo, M.skin, { parent: root }), glass = E.mesh(skinGeo, M.glass, { parent: root, order: 5, center: [0, 1.2, 0] }), muscle = E.mesh(muscleGeo, M.muscle, { parent: root }), slim = E.mesh(mirror(geo.slim), M.muscle, { parent: root }), bones = E.mesh(boneGeo, M.bone, { parent: root }), hair = E.mesh(geo.hair, M.hair, { parent: root }), deepFlesh = E.mesh(deepGeo, M.deep, { parent: root }), nodes = [bones, deepFlesh, muscle, slim, skin, hair, glass];
  console.log(`form: shaders ${(t1 - t0).toFixed(0)} ms, then ${(t2 - t1).toFixed(0)} waiting for shapes (${shapes.how}: ${geo.ms.join(', ')}), join ${(performance.now() - t2).toFixed(0)} | tris`, [skinGeo, muscleGeo, boneGeo, geo.hair].map(g => (g.idx.length / 3000).toFixed(0) + 'k').join(' '));
  // the stage: mirror images of the person under the water, the surface itself, and drifting motes of light
  const flip = [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], wetSkin = E.mesh(skinGeo, M.skin, { shadow: false }), wetGlass = E.mesh(skinGeo, M.glass, { order: -2, center: [0, -1, 0] }), wetHair = E.mesh(geo.hair, M.hair, { shadow: false }); wetSkin.matrix = wetGlass.matrix = wetHair.matrix = flip;
  const water = E.mesh(plane(110, 110, 1, 1), M.water, { pos: [0, -.0008, 0], order: -1, shadow: false });
  const rm = rng(5), MOTES = 420, moteList = Array.from({ length: MOTES }, () => { const k = rm(); return { pos: [(rm() - .5) * 11, 0, -13 + rm() * 14.6], scale: .0018 + .0040 * k * k * k, dat: [rm(), rm(), rm(), rm()], col: [...mix3(rgb(k > .5 ? '#ffc9a0' : '#ff9ac0'), rgb('#9fdcff'), rm() < .25 ? 1 : 0), .5 + .5 * rm()] }; });
  const motes = E.mesh(ball(1, 8, 6), M.motes, { instances: instances(moteList), order: 8, shadow: false });
  const stage = [wetSkin, wetHair, wetGlass, water, motes]; nodes.push(...stage);
  const onSkin = (side, p) => { const q = side === 'R' ? [-p[0], p[1], p[2]] : p, w = skinWeights(q); return get => () => skinPoint(q, get().skin, w); };
  const spots = { forearmMuscles: onSkin('R', U(.375, 245)), thumbMuscles: onSkin('R', H(.038, .028, .016)), webMuscle: onSkin('R', H(.052, .031, -.010)), handMuscles: onSkin('R', H(.055, -.004, .014)), openHand: onSkin('R', H(.098, .004, .010)), upperArm: onSkin('R', U(.17, 20)), shoulderMuscle: onSkin('L', U(.05, 70)), chestMuscle: onSkin('L', T(1.36, 25)), thigh: onSkin('L', G([.72, 10, 10])[0][0]), ribs: onSkin('L', T(1.27, 62)), face: onSkin('L', [0, 1.665, .10]) };
  let base = null;
  return {
    nodes, anchors: get => Object.fromEntries(Object.entries(spots).map(([k, f]) => [k, f(get)])),
    update(t, p, R, scene) {
      base = base || { ...scene.env }; Object.assign(scene.env, base, p.world || {});                                 // every call starts from the scene's own light, so shots can relight freely
      const breath = Math.sin(6.28318 * t / 4.3 - .5), set = { uBreath: breath, uFlex: clamp(p.flex, 0, 1.3), uAtrophy: clamp(p.atrophy), uThin: clamp(p.thin ?? 0), uBend: clamp(p.raise), uOnly: clamp(p.armOnly ?? 0) }, k = clamp(p.skin), b = clamp(p.bones ?? p.muscle * .9);
      for (const m of [skin, hair, glass, muscle, slim, bones, deepFlesh, wetSkin, wetHair, wetGlass]) { m.bones = R.skin; m.set(set); }
      const sk = { uSkin: k, uSweep: p.sweep ?? 0 }; for (const m of [skin, hair, wetSkin, wetHair, muscle, slim, bones, deepFlesh]) m.set(sk); glass.set({ ...sk, uGlow: p.shell ?? 1, uFlesh: p.flesh ?? 0 }); wetGlass.set({ ...sk, uGlow: .7 * (p.shell ?? 1) }); const veil = clamp(p.veil ?? 0); skin.set({ uVeil: veil, uBare: clamp(p.bare ?? 0) }); glass.set({ uVeil: veil }); { const closed = veil * (1 - clamp(p.bare ?? 0)); muscle.set({ uVeil: closed, uSlim: 0 }); slim.set({ uVeil: closed, uSlim: 1 }); } hair.visible = k > .002; skin.visible = hair.visible || veil > .004; glass.visible = k < .998;
      muscle.visible = p.muscle > .003 && k < .998; deepFlesh.visible = p.muscle > .55 && k < .998; deepFlesh.set({ uShow: clamp(p.muscle) }); for (const m of [muscle, slim]) m.set({ uShow: clamp(p.muscle), uBeat: t * 9 }); slim.visible = muscle.visible && p.thin > .003; bones.visible = b > .003 && k < .998; bones.set({ uShow: b });
      const g = clamp(p.ground ?? 0), sky = { ...SKY0, ...(p.world?.bgUniforms || {}) }; water.visible = g > .003; wetSkin.visible = wetHair.visible = water.visible && hair.visible; wetGlass.visible = water.visible && glass.visible;
      if (water.visible) { const st = new Array(32).fill(0); if (p.stopAt != null) footfalls(p.stopAt).filter(f => t > f.t && t - f.t < 3.4).slice(0, 8).forEach((f, i) => st.splice(i * 4, 4, f.x, f.z, t - f.t, 1)); water.set({ uT: t, uWet: g, uSun: sky.uSun, uSunDir: sky.uSunDir, uSunCol: sky.uSunCol, uDeep: rgb(p.deep ?? '#2a1560'), uGlowCol: sky.uHorizon, uStep: st }); }
      const mo = p.motes ?? 0; motes.visible = mo > .003; motes.set({ uT: t, uGain: mo, uLens: [...(p.lens?.focus || skinPoint([0, 1.36, .1], R.skin)), p.lens?.aperture ?? .010] });
    },
  };
}

// ---- for the interactive atlas -------------------------------------------------------------------
const ATLAS_WORLD = { bgTop: '#070c3a', bgMid: '#23309c', bgBot: '#5a2a9c', bgGlow: '#7a7aff', bgGlowSize: 5, bgGlowAmt: .18, fogColor: '#23309c', keyColor: '#ffeadc', key: 2.5, keyDir: [.60, .62, .40], rimAColor: '#46e0ff', rimA: 2.0, rimBColor: '#ff5fb8', rimB: 1.3, sky: '#7f98ff', ground: '#a24dff', ambient: .42, softbox: .5, bloom: .55 };
/** state 0..5, continuous: 0 healthy, 1 cells under stress, 2 junctions unstable, 3 axons failing, 4 neighbours help, 5 neurons lost. An illustration, not clinical stages. */
export const atlas = {
  title: 'Muscles and form',
  info: [
    { anchor: 'thumbMuscles', title: 'Thumb muscles', normal: 'A small group in the ball of the thumb. They let the thumb meet the fingers to pinch, hold and turn things.', als: 'In many people with ALS this side of the hand thins earlier than the little-finger side. Doctors call that a split hand.' },
    { anchor: 'handMuscles', title: 'Small hand muscles', normal: 'Slim muscles between the bones of the palm. They spread the fingers and steady fine movements.', als: 'When their motor neurons fall silent, buttons, keys and pens become harder to manage.' },
    { anchor: 'forearmMuscles', title: 'Forearm muscles', normal: 'They share the work of a grip with the small hand muscles. Long tendons run from here through the wrist to each finger.', als: 'Muscle that no longer gets messages slowly thins. Nearby motor neurons can take over some fibres for a time.' },
    { anchor: 'shoulderMuscle', title: 'Shoulder muscle', normal: 'Wraps the joint and lifts the arm to the front, the side and the back.', als: 'Lifting an arm may become tiring. When it is affected, and on which side first, varies from person to person.' },
    { anchor: 'ribs', title: 'Breathing muscles', normal: 'Muscles between the ribs work with the diaphragm below them, day and night.', als: 'These muscles can weaken too. Care teams check breathing regularly, and support can help.' },
    { anchor: 'face', title: 'Face, tongue and throat', normal: 'Dozens of small muscles shape speech, chewing, swallowing and expression.', als: 'For some people the first changes are in speech or swallowing. The muscles that move the eyes are usually spared.' },
  ],
  /** One order to the hand every 6.4 seconds: the message arrives, the muscles light, the hand closes and opens. Later states answer more weakly. */
  params(state, t) {
    const s = clamp(state, 0, 5), u = ((t % 6.4) + 6.4) % 6.4, reach = 1 - .55 * smooth(1.4, 3, s) + .30 * smooth(3.3, 4, s) * (1 - smooth(4.1, 5, s)) - .30 * smooth(4.1, 5, s), pull = smooth(2.5, 3.3, u) * (1 - smooth(4.3, 5.8, u));
    return { world: ATLAS_WORLD, skin: 0, muscle: 1, nerve: .55, raise: 1, idle: .3 * (1 - s / 6), lower: u < 2.55 && reach > .2 ? u / 2.5 : -1, close: pull * reach, flex: pull * reach, atrophy: .9 * smooth(2.4, 5, s) - .12 * smooth(3.3, 4, s) * (1 - smooth(4.1, 5, s)), dimArm: .12 * smooth(.4, 1.4, s) + .60 * smooth(1.6, 5, s), dimOther: .45 * smooth(2.8, 5, s) };
  },
};
