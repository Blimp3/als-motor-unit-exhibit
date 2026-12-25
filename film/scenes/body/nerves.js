// The nervous system: brain, motor pathway, spinal cord, spine and every nerve, all grown in code in the rest pose of rig.js.
//   1 LOOK     named sizes and colours           5 nerves   main nerves by hand, fine branches grown towards muscle
//   2 tools    splines, fast tubes, fast ico      6 shaders  brain, tract, cord, nerve, pearl bone, glow
//   3 brain    lobes, then folds that grow        7 signal   where the golden message is, lights, sparks, hope
//   4 cord     cord, grey butterfly, roots, spine 8 build    buildNerves(E, root) → { nodes, update, anchors }
// Sides: x > 0 is the person's LEFT. The message starts in the left motor strip, crosses low in the brainstem, and drives the right hand (x < 0).
import { ico, merge } from '../../../engine/geo.js';
import { prim, Field, meshField, smin, smax } from '../../../engine/sdf.js';
import { clamp, lerp, smooth, gate, add, sub, mul, mad, norm, cross, dot, dist, mix3, noise3, rng, rgb, mat4 } from '../../../engine/math.js';
import { WORLD, C } from '../../palette.js';
import { sideBySide } from '../neuron/compile.js';
import { joint, tip, INDEX, HAND_DIR, weights as rigWeights, skinPoint, solve } from './rig.js';
import * as FORM from './form.js';

// ---- 1. LOOK -------------------------------------------------------------------------------------
export const LOOK = {
  brainPos: [0, 1.7215, -0.004], brainScale: 0.95,        // where the brain sits in the head (metres) and its size
  foldWidth: 12.6, foldDepth: 6.6, foldRound: 2.3, dent: .85,   // brain folds: crest to crest, depth, how flat the crests are, small dents on them (millimetres)
  tractFibres: 88, tractRadius: 0.00034,                  // upper motor pathway, fibres per side
  whiteFibres: 560,                                       // other fibre bundles inside each glass hemisphere
  neighbours: 13,                                         // other lower motor neurons drawn around the story cell
  whiteRadius: 0.00042, cell: 0.00230,                    // their radius; radius of the story cell in the neck cord (much larger than life), metres
  tip: 0.00020,                                           // radius of the finest nerve twigs, metres
  minPixel: 0.00021,                                      // nerves never get thinner on screen than this times the distance
  tailUpper: 0.10, tailLower: 0.13,                       // comet tail length: part of the upper route, metres along the arm nerve
  hope: '#ffd2b8', hopeHalo: '#ff8a72',                   // "a way in": warm dawn peach, deliberately not the signal's gold
  ring: '#ff6f8c',                                        // the same five places as calm standing rings: warm rose, nowhere near gold
};
const K = 0.001 * LOOK.brainScale, B0 = LOOK.brainPos, mm = v => [B0[0] + v[0] * K, B0[1] + v[1] * K, B0[2] + v[2] * K];   // brain millimetres → body metres
const weigh = p => (FORM.skinWeights || rigWeights)(p);                                                                       // move exactly with the skin when it offers its weights

// ---- 2. tools ------------------------------------------------------------------------------------
/** Smooth path through control points (chord-length Catmull-Rom). Returns {p: points, k: control index of each point as a fraction}. */
function spline(c, step) {
  const n = c.length, h = c.slice(1).map((q, i) => Math.max(1e-6, dist(q, c[i]))), m = c.map((q, i) => i === 0 ? mul(sub(c[1], c[0]), 1 / h[0]) : i === n - 1 ? mul(sub(c[n - 1], c[n - 2]), 1 / h[n - 2]) : mul(add(mul(sub(q, c[i - 1]), h[i] / h[i - 1]), mul(sub(c[i + 1], q), h[i - 1] / h[i])), 1 / (h[i] + h[i - 1]))), p = [], k = [];
  for (let i = 0; i < n - 1; i++) { const N = Math.max(1, Math.ceil(h[i] / step)); for (let j = 0; j < N; j++) { const u = j / N, u2 = u * u, u3 = u2 * u, H = h[i], a = 2 * u3 - 3 * u2 + 1, b = (u3 - 2 * u2 + u) * H, d = 3 * u2 - 2 * u3, e = (u3 - u2) * H; p.push([0, 1, 2].map(q => a * c[i][q] + b * m[i][q] + d * c[i + 1][q] + e * m[i + 1][q])); k.push(i + u); } }
  p.push(c[n - 1].slice()); k.push(n - 1); return { p, k };
}
/** Gentle wander that depends only on place, so joined paths stay joined. */
const wander = (p, a) => [p[0] + a * (noise3(p[0] * 26, p[1] * 26, p[2] * 26) + .35 * noise3(p[0] * 80 + 5, p[1] * 80, p[2] * 80)), p[1] + a * .5 * noise3(p[0] * 26 + 31, p[1] * 26, p[2] * 26), p[2] + a * (noise3(p[0] * 26, p[1] * 26 + 47, p[2] * 26) + .35 * noise3(p[0] * 80, p[1] * 80 + 9, p[2] * 80))];
const runLength = (p, s0 = 0) => { const s = [s0]; for (let i = 1; i < p.length; i++) s.push(s[i - 1] + dist(p[i], p[i - 1])); return s; };

/** Quaternion: turn about y, then tip about x. */
const mat4Q = (y, x) => { const a = Math.sin(y / 2), b = Math.cos(y / 2), c = Math.sin(x / 2), d = Math.cos(x / 2); return [b * c, a * d, -a * c, b * d]; };
/** Collects thousands of tubes and writes them into one skinned mesh. Vertex data: uv = (position along the route, angle 0..1), col = (group + story weight, fineness, radius, seed). */
class Tubes {
  constructor() { this.list = []; }
  /** A branch whose weight is not a number is left out: its points would be nowhere, so no card can draw it (fine arm branches off a nerve without w; give M() `o.w ?? 0` to see them). */
  add(p, r, s, o) { if (p.length > 1 && !Number.isNaN(o.col?.[0])) this.list.push({ p, r, s, ...o }); }
  build(skin = true) {
    let nv = 0, ni = 0; for (const t of this.list) { t.sides ??= t.r[0] > .0016 ? 14 : t.r[0] > .0006 ? 8 : 5; nv += (t.p.length + 1) * (t.sides + 1); ni += t.p.length * t.sides * 6; }
    const g = { pos: new Float32Array(nv * 3), nrm: new Float32Array(nv * 3), uv: new Float32Array(nv * 2), col: new Float32Array(nv * 4), idx: new Uint32Array(ni) }; if (skin) { g.skI = new Float32Array(nv * 4); g.skW = new Float32Array(nv * 4); }
    let v = 0, q = 0;
    for (const t of this.list) {
      const { p, r, s, sides, col } = t, n = p.length; let N = null; const base = v;
      for (let i = 0; i <= n; i++) {
        const k = Math.min(i, n - 1), a = p[Math.max(0, k - 1)], b = p[Math.min(n - 1, k + 1)]; let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const L = Math.hypot(tx, ty, tz) || 1; tx /= L; ty /= L; tz /= L;
        if (!N) N = Math.abs(ty) < .9 ? [0, 1, 0] : [1, 0, 0]; const d = N[0] * tx + N[1] * ty + N[2] * tz; N = norm([N[0] - tx * d, N[1] - ty * d, N[2] - tz * d]);
        const bx = ty * N[2] - tz * N[1], by = tz * N[0] - tx * N[2], bz = tx * N[1] - ty * N[0], end = i === n, R = end ? r[k] * .12 : r[k], o = end ? r[k] * .9 : 0, fine = 1 - smooth(LOOK.tip * 1.2, .0011, r[k]), W = skin ? weigh(p[k]) : null;
        for (let j = 0; j <= sides; j++) {
          const w = j / sides * 6.283185307, c = Math.cos(w), e = Math.sin(w), x = N[0] * c + bx * e, y = N[1] * c + by * e, z = N[2] * c + bz * e;
          g.pos[v * 3] = p[k][0] + x * R + tx * o; g.pos[v * 3 + 1] = p[k][1] + y * R + ty * o; g.pos[v * 3 + 2] = p[k][2] + z * R + tz * o; const nt = end ? .7 : 0, nr = end ? .71 : 1; g.nrm[v * 3] = x * nr + tx * nt; g.nrm[v * 3 + 1] = y * nr + ty * nt; g.nrm[v * 3 + 2] = z * nr + tz * nt;
          g.uv[v * 2] = s[k]; g.uv[v * 2 + 1] = j / sides; g.col[v * 4] = col[0]; g.col[v * 4 + 1] = t.fine ?? fine; g.col[v * 4 + 2] = r[k]; g.col[v * 4 + 3] = col[1];
          if (W) for (let u = 0; u < W.length; u++) { g.skI[v * 4 + u] = W[u][0]; g.skW[v * 4 + u] = W[u][1]; } v++;
        }
      }
      for (let i = 0; i < n; i++) for (let j = 0; j < sides; j++) { const a = base + i * (sides + 1) + j, b = a + sides + 1; g.idx[q++] = a; g.idx[q++] = a + 1; g.idx[q++] = b + 1; g.idx[q++] = a; g.idx[q++] = b + 1; g.idx[q++] = b; }
    }
    return g;
  }
}
/** Unit icosphere refined level by level. Each level keeps the earlier points, so values can be carried up. */
function icoLevels(D) {
  const g = ico(1, 0), V = Array.from(g.pos), F = [g.idx], P = [null], N = [V.length / 3];
  for (let d = 0; d < D; d++) {
    const f = F[d], out = new Uint32Array(f.length * 4), par = [], map = new Map(), mid = (a, b) => { const k = a < b ? a * 262144 + b : b * 262144 + a; let i = map.get(k); if (i === undefined) { i = V.length / 3; const x = V[a * 3] + V[b * 3], y = V[a * 3 + 1] + V[b * 3 + 1], z = V[a * 3 + 2] + V[b * 3 + 2], l = Math.hypot(x, y, z); V.push(x / l, y / l, z / l); par.push(a, b); map.set(k, i); } return i; };
    for (let i = 0, o = 0; i < f.length; i += 3) { const a = f[i], b = f[i + 1], c = f[i + 2], x = mid(a, b), y = mid(b, c), z = mid(c, a); out[o++] = a; out[o++] = x; out[o++] = z; out[o++] = b; out[o++] = y; out[o++] = x; out[o++] = c; out[o++] = z; out[o++] = y; out[o++] = x; out[o++] = y; out[o++] = z; }
    F.push(out); P.push(par); N.push(V.length / 3);
  }
  return { V: new Float32Array(V), F, P, N };
}
/** Carry per-vertex values from level a to the finer level b by averaging parents. */
function carry(S, val, a, b) { const o = new Float32Array(S.N[b]); o.set(val.subarray(0, S.N[a])); for (let d = a + 1; d <= b; d++) { const p = S.P[d], n0 = S.N[d - 1]; for (let i = 0; i < p.length; i += 2) o[n0 + i / 2] = (o[p[i]] + o[p[i + 1]]) * .5; } return o; }
/** Every edge once, and for each triangle corner the edge opposite to it. */
function edgesOf(S, lvl) { S.E ??= []; if (S.E[lvl]) return S.E[lvl]; const f = S.F[lvl], m = new Map(), I = [], J = [], at = new Uint32Array(f.length); for (let i = 0; i < f.length; i += 3) for (let k = 0; k < 3; k++) { const a = f[i + (k + 1) % 3], b = f[i + (k + 2) % 3], q = a < b ? a * 262144 + b : b * 262144 + a; let e = m.get(q); if (e === undefined) { e = I.length; m.set(q, e); I.push(a); J.push(b); } at[i + k] = e; } return S.E[lvl] = { i2: new Uint32Array(I), j2: new Uint32Array(J), at }; }
function normalsOf(pos, idx, n) { const N = new Float32Array(n * 3); for (let i = 0; i < idx.length; i += 3) { const a = idx[i] * 3, b = idx[i + 1] * 3, c = idx[i + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; N[a] += x; N[a + 1] += y; N[a + 2] += z; N[b] += x; N[b + 1] += y; N[b + 2] += z; N[c] += x; N[c + 1] += y; N[c + 2] += z; } for (let i = 0; i < n * 3; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; } return N; }

// ---- 3. brain ------------------------------------------------------------------------------------
// All in millimetres for one hemisphere: x away from the midline, y up, z forwards. The other side is mirrored but grows its own folds.
const LOBES = [ // centre, radii, tilt about x in degrees, blend with what came before
  [[26, 13, -1], [40.5, 47.5, 80], 0, 0], [[23, 5, 46], [32, 30, 34], 0, 14], [[24, -5, -54], [33, 32, 31], 0, 14], [[43.5, -27, 7], [21, 18.5, 45], 11, 5],   // main, frontal pole, occipital, temporal
].map(([c, r, a, k]) => { const s = Math.sin(a * Math.PI / 180), e = Math.cos(a * Math.PI / 180); return { f: prim.ellipsoid(c, r, [[1, 0, 0], [0, e, s], [0, -s, e]]), k }; });
const hemi = (x, y, z) => { let d = 1e9; for (const l of LOBES) d = smin(d, l.f(x, y, z), l.k); return smax(d, 1.1 - x, 5); };
const CORE = [29, 1, -3];                                                                                   // every surface point of a hemisphere can be seen from here
const skinOut = (f, c, d, t = 125, n = 46) => { for (let i = 0; i < n; i++) { const v = f(c[0] + d[0] * t, c[1] + d[1] * t, c[2] + d[2] * t); if (v < .02) break; t -= v * .96; } return t; };
// Named grooves (sulci). The rest of the folds grow around these by themselves.
const CENTRAL = [[4, 61, -20], [15, 60, -17], [24, 57, -13], [30, 53, -17], [37, 49, -15], [43, 42, -7], [52, 33, -1], [58, 21, 5], [61, 9, 10]], PRECENTRAL = [[10, 61, -3], [20, 58, 1], [28, 55, 1], [36, 50, 0], [43, 43, 5], [50, 34, 12], [56, 22, 18], [59, 10, 22]];
const SULCI = [
  [CENTRAL, 1.15], [PRECENTRAL, .9], [[[8, 60, -34], [22, 57, -31], [36, 49, -30], [47, 39, -21], [55, 27, -13], [60, 13, -5]], .9],                                     // central, precentral, postcentral
  [[[49, -14, 40], [56, -9, 26], [61, -4, 8], [63, 3, -14], [60, 14, -32]], 1.9],                                                                                       // lateral (Sylvian) fissure
  [[[22, 56, 10], [22, 49, 34], [18, 36, 58]], .9], [[[45, 40, 16], [42, 28, 42], [32, 14, 62]], .9], [[[40, 8, 52], [50, 6, 38], [57, 10, 26]], .7],                      // superior, inferior frontal
  [[[52, -28, 36], [62, -21, 10], [64, -9, -20], [56, 9, -44]], 1.0], [[[45, -40, 26], [56, -37, 0], [57, -27, -30]], .8],                                                  // superior, inferior temporal
  [[[46, 40, -33], [35, 45, -50], [22, 38, -68]], .9], [[[4, 50, -57], [15, 42, -65], [24, 32, -70]], .9], [[[50, 10, -52], [38, 0, -72]], .7],                               // intraparietal, parieto-occipital, lateral occipital
];
/** Shape and folds of one hemisphere. The folds come from a growing pattern (short-range spreading against longer-range damping), the same maths that makes real folds evenly wide. */
function growHemisphere(S, seed) {
  const near = (n, r5) => { const R = new Float32Array(n); for (let i = 0; i < n; i++) { const d = [S.V[i * 3], S.V[i * 3 + 1], S.V[i * 3 + 2]]; R[i] = skinOut(hemi, CORE, d, r5 ? r5[i] + 3 : 125, r5 ? 9 : 46); } return R; };
  const L = 5, T = 6, D = 7, R5 = near(S.N[L]), R6 = near(S.N[T], carry(S, R5, L, T)), R7 = carry(S, R6, T, D);
  const place = (R, n) => { const P = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) P[i * 3 + k] = CORE[k] + S.V[i * 3 + k] * R[i]; return P; };
  // named grooves, dropped onto the surface
  const r = rng(seed), wob = p => seed === 1 ? p : [p[0] + r.range(-1.5, 1.5), p[1] + r.range(-1.5, 1.5), p[2] + r.range(-2.5, 2.5)], drop = p => { const d = norm(sub(p, CORE)); return mad(CORE, d, skinOut(hemi, CORE, d)); };
  const lines = SULCI.map(([c, w]) => { const p = spline(c.map(wob), 2.2).p.map(drop), k = [0, 1, 2]; return { w, p, lo: k.map(j => Math.min(...p.map(q => q[j])) - 5.5), hi: k.map(j => Math.max(...p.map(q => q[j])) + 5.5) }; }), done = new Map();
  const pins = P => { if (done.has(P)) return done.get(P); const n = P.length / 3, w = new Float32Array(n), deep = new Float32Array(n); for (let i = 0; i < n; i++) for (const l of lines) { const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; if (x < l.lo[0] || x > l.hi[0] || y < l.lo[1] || y > l.hi[1] || z < l.lo[2] || z > l.hi[2]) continue; for (const q of l.p) { const dx = x - q[0], dy = y - q[1], dz = z - q[2], d2 = dx * dx + dy * dy + dz * dz; if (d2 < 30) { const k = 1 - smooth(1.2, 3.4, Math.sqrt(d2)); if (k > w[i]) w[i] = k; const e = (l.w - 1) * (1 - smooth(1, 5.5, Math.sqrt(d2))); if (Math.abs(e) > Math.abs(deep[i])) deep[i] = e; } } } const out = [w, deep]; done.set(P, out); return out; };
  // diffusion on the real surface (cotangent weights)
  const heat = (P, lvl) => {
    const f = S.F[lvl], n = S.N[lvl], A = new Float32Array(n), { i2, j2, at } = edgesOf(S, lvl), e = i2.length, w2 = new Float32Array(e), s = new Float32Array(n);
    for (let i = 0; i < f.length; i += 3) for (let k = 0; k < 3; k++) { // weight of the edge opposite each corner
      const a = f[i + k] * 3, b = f[i + (k + 1) % 3] * 3, c = f[i + (k + 2) % 3] * 3, ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], x = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); w2[at[i + k]] += .5 * clamp((ux * vx + uy * vy + uz * vz) / x, .02, 3); if (k === 0) { A[a / 3] += x / 6; A[b / 3] += x / 6; A[c / 3] += x / 6; } } for (let k = 0; k < e; k++) { s[i2[k]] += w2[k]; s[j2[k]] += w2[k]; } let dt = 9; for (let i = 0; i < n; i++) dt = Math.min(dt, .95 * A[i] / s[i]); const inv = A.map(a => 1 / a), g = new Float32Array(n);
    return (u, time) => { const N = Math.ceil(time / dt), h = time / N; for (let k = 0; k < N; k++) { g.fill(0); for (let q = 0; q < e; q++) { const a = i2[q], b = j2[q], d = w2[q] * (u[b] - u[a]); g[a] += d; g[b] -= d; } for (let i = 0; i < n; i++) u[i] += h * inv[i] * g[i]; } };
  };
  const s1 = LOOK.foldWidth / 6.54, t1 = s1 * s1 / 2, grow = (u, lvl, P, turns) => { const H = heat(P, lvl), [w] = pins(P), n = u.length; for (let k = 0; k < turns; k++) { H(u, t1); const a = u.slice(); H(u, t1 * 3); for (let i = 0; i < n; i++) u[i] = lerp(Math.tanh(4.6 * (a[i] - u[i]) + .07), -1.15, w[i]); } return H; };
  const P5 = place(R5, S.N[L]), P6 = place(R6, S.N[T]); let u = new Float32Array(S.N[L]); for (let i = 0; i < u.length; i++) u[i] = noise3(P5[i * 3] * .16 + seed * 9, P5[i * 3 + 1] * .16, P5[i * 3 + 2] * .11) * 1.2;
  grow(u, L, P5, 26); u = carry(S, u, L, T); const H = grow(u, T, P6, 2); H(u, 1.1);
  const [, deep6] = pins(P6), h = carry(S, u, T, D), deep = carry(S, deep6, T, D), n = S.N[D], F = S.F[D];
  { const s = new Float32Array(n), c = new Float32Array(n); for (let i = 0; i < F.length; i += 3) { const a = F[i], b = F[i + 1], q = F[i + 2]; s[a] += h[b] + h[q]; s[b] += h[a] + h[q]; s[q] += h[a] + h[b]; c[a] += 2; c[b] += 2; c[q] += 2; } for (let i = 0; i < n; i++) h[i] = h[i] * .4 + .6 * s[i] / c[i]; }   // hide the coarser grid
  // push the grooves in: round crests, tight creases
  const pos = place(R7, n), N0 = normalsOf(pos, F, n), col = new Float32Array(n * 4), strip = spline(CENTRAL.slice(0, 8).map((p, i) => mix3(p, PRECENTRAL[i], .5)), 2).p.map(drop), sl = strip.length;
  for (let i = 0; i < n; i++) {
    const q = clamp(.5 + .56 * h[i]), x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], crest = 1 - Math.pow(1 - q, LOOK.foldRound) * .985, uneven = deep[i] > .05 ? 1 : lerp(.50, 1.22, smooth(-.42, .30, noise3(x * .043 + seed * 3.1, y * .043, z * .036))),   // some grooves are only shallow dips
      dent = smooth(.80, 1, 1 - Math.abs(noise3(x * .105 + 9, y * .105, z * .085 + seed) + .4 * noise3(x * .24, y * .24, z * .24)) * 1.5) * smooth(.55, .95, crest), d = -(1 - crest) * LOOK.foldDepth * (1 + deep[i]) * uneven - dent * LOOK.dent + 1.0 * noise3(x * .06, y * .06, z * .06) + .30 * noise3(x * .19, y * .19, z * .19);
    let b = 1e9, bi = 0; if (y > 0) for (let k = 0; k < sl; k++) { const e = strip[k], v = (x - e[0]) ** 2 + (y - e[1]) ** 2 + (z - e[2]) ** 2; if (v < b) { b = v; bi = k; } }
    for (let k = 0; k < 3; k++) pos[i * 3 + k] += N0[i * 3 + k] * d;
    col[i * 4] = Math.max(.02, 1 - (1 - crest) * (.35 + .65 * uneven) - dent * .24); col[i * 4 + 1] = y > 0 ? 1 - smooth(4, 8.2, Math.sqrt(b)) : 0; col[i * 4 + 2] = bi / (sl - 1); col[i * 4 + 3] = clamp(.5 + .9 * noise3(x * .028 + seed, y * .028, z * .028) + (y < -8 ? .15 : 0));
  }
  return { pos, nrm: normalsOf(pos, F, n), col, idx: F, strip, smoothR: R7 };
}
/** Blood vessels draped over one hemisphere: veins that drain up to the midline, arteries that climb out of the lateral fissure. Returns [{p: millimetres, r, vein}]. */
function brainVessels(S, H, seed) {
  const n = S.N[5], hits = new Map(), key = (a, b) => a * 64 + b, cell = d => [Math.floor((Math.atan2(d[2], d[0]) / 6.2832 + .5) * 47.99), Math.floor(clamp(d[1] * .5 + .5) * 23.99)], r = rng(seed * 17 + 3), out = [];
  for (let i = 0; i < n; i++) { const [a, b] = cell([S.V[i * 3], S.V[i * 3 + 1], S.V[i * 3 + 2]]), k = key(a, b); hits.has(k) ? hits.get(k).push(i) : hits.set(k, [i]); }
  const lay = p => { const d = norm(sub(p, CORE)), [a, b] = cell(d); let best = 0, bd = -2; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (const i of hits.get(key((a + x + 48) % 48, b + y)) || []) { const v = d[0] * S.V[i * 3] + d[1] * S.V[i * 3 + 1] + d[2] * S.V[i * 3 + 2]; if (v > bd) { bd = v; best = i; } } const R = Math.hypot(H.pos[best * 3] - CORE[0], H.pos[best * 3 + 1] - CORE[1], H.pos[best * 3 + 2] - CORE[2]); return [d, lerp(R, skinOut(hemi, CORE, d), .62)]; };   // rests on the crests and dips a little into the grooves
  const drape = (ctrl, r0, r1, vein) => { const q = spline(ctrl, 1.7).p.map(p => { const w = seed * 5; return lay([p[0] + 2.1 * noise3(p[0] * .13 + w, p[1] * .13, p[2] * .13), p[1] + 2.1 * noise3(p[0] * .13, p[1] * .13 + 9, p[2] * .13), p[2] + 3.4 * noise3(p[0] * .11, p[1] * .11, p[2] * .11 + 5 + w)]); }), rad = q.map((_, i) => { let s = 0, c = 0; for (let k = -2; k <= 2; k++) if (q[i + k]) { s += q[i + k][1]; c++; } return s / c; }), N = q.length, p = q.map(([d], i) => mad(CORE, d, rad[i] + lerp(r0, r1, i / N) * .55)); if (p.some(v => v[0] < 1)) for (const v of p) v[0] = Math.max(v[0], 1); out.push({ p, r: p.map((_, i) => lerp(r0, r1, Math.pow(i / (N - 1), .8))), vein }); return p; };
  const twigs = (p, r0, n, vein, up) => { for (let k = 0; k < n; k++) { const i = Math.floor(r.range(.22, .9) * (p.length - 1)), a = p[i], t = norm(sub(p[Math.min(p.length - 1, i + 2)], p[Math.max(0, i - 2)])), s = r() < .5 ? 1 : -1, L = r.range(9, 24), d = norm([t[0] * .8, t[1] * .8 + up * .3, t[2] * .8 + s]), b = mad(a, d, L * .5), c = add(b, mul(norm([d[0], d[1] + r.range(-.6, .6), d[2] * r.range(.3, 1.2)]), L * .6)), q = drape([a, mad(a, d, L * .2), b, c], r0 * .55, .13, vein); if (r() < .6) { const j = Math.floor(q.length * .5), e = add(q[j], [r.range(-5, 5), r.range(-7, 7), s * r.range(3, 9)]); drape([q[j], mix3(q[j], e, .5), e], r0 * .34, .11, vein); } } };
  for (let i = 0; i < 9; i++) { const z = lerp(-66, 54, (i + .5) / 9) + r.range(-4, 4), f = Math.sqrt(Math.max(.05, 1 - ((z + 1) / 80) ** 2)), e = r.range(.45, 1), full = [[3, 52 * f + 9, z], [16, 58 * f, z + r.range(-3, 6)], [33, 50 * f, z + r.range(-4, 9)], [49, 36 * f, z + r.range(-2, 12)], [58, 17 * f, z + r.range(0, 14)]], p = drape(full.slice(0, e > .8 ? 5 : e > .6 ? 4 : 3), r.range(.62, .95), .24, true); twigs(p, .75, 3, true, -1); }
  for (let i = 0; i < 8; i++) { const u = (i + .5) / 8, y0 = lerp(-12, 12, u), z0 = lerp(36, -38, u), up = i % 4 !== 3, p = drape(up ? [[60, y0, z0], [60, y0 + 11, z0 - 2], [54, y0 + 26, z0 - 5 + r.range(-6, 6)], [42, 46 - 14 * Math.abs(u - .4), z0 - 9 + r.range(-8, 8)]] : [[60, y0, z0], [62, y0 - 12, z0 - 8], [60, y0 - 24, z0 - 19]], r.range(.5, .72), .2, false); twigs(p, .58, 3, false, 1); }
  return out;
}
/** White matter as fine fibre bundles, drawn like a tractography map: fans from the whole surface into the deep core, arcs between neighbouring folds, bridges across the midline. Millimetres. */
function whiteMatter(S, H, seed) {
  const r = rng(seed * 29), out = [], n = S.N[4], at = i => [H.pos[i * 3], H.pos[i * 3 + 1], H.pos[i * 3 + 2]], deep = (p, k) => mix3(p, [22, 6, p[2] * .52 - 4], k), order = Array.from({ length: n }, (_, i) => i).sort((a, b) => S.V[a * 3 + 2] - S.V[b * 3 + 2]);
  for (let k = 0; k < LOOK.whiteFibres; k++) {
    const i = order[Math.floor(r() * n)], p = at(i), kind = r(), q = 3 * noise3(p[0] * .05, p[1] * .05, p[2] * .05), j = v => [v[0] + r.range(-1.1, 1.1), v[1] + r.range(-1.1, 1.1), v[2] + r.range(-1.4, 1.4)]; if (p[0] < 4) continue;
    if (kind < .56) out.push({ p: [deep(p, .06), j(deep(p, .30)), j(deep(p, .62)), j([20 + q * .5, 0 + .08 * p[1], -6 + p[2] * .26]), j([15, -14, -8 + p[2] * .10]), [10 + r.range(-3, 3), -30, -1 + r.range(-3, 3)]], hue: .5 + .5 * p[2] / 75, kind: 0 });                    // projection fibres
    else if (kind < .78 && p[1] > -12) out.push({ p: [deep(p, .06), j(deep(p, .34)), j([20, 23 + .10 * p[1], p[2] * .62 - 3]), j([9, 19 - (p[2] * .022) ** 2, p[2] * .55 - 4]), [-.5, 17 - (p[2] * .022) ** 2, p[2] * .52 - 4]], hue: .5 + .5 * p[2] / 75, kind: 1 });   // corpus callosum
    else { const b = at(order[Math.min(n - 1, Math.max(0, order.indexOf(i) + Math.floor(r.range(-.22, .22) * n)))]), m = mix3(p, b, .5), L = dist(p, b); if (L < 14 || b[0] < 4) continue; out.push({ p: [deep(p, .07), j(deep(p, .26)), j(deep(m, clamp(.30 + L * .005))), j(deep(b, .26)), deep(b, .07)], hue: .5 + .5 * m[2] / 75, kind: 2 }); }          // association fibres
  } return out;
}
/** Everything about one half of the brain that takes long to grow: folds, vessels on it, white matter inside it. */
const growHalf = (seed, S = icoLevels(7)) => { const H = growHemisphere(S, seed); return { ...H, vessels: brainVessels(S, H, seed), white: whiteMatter(S, H, seed) }; };
// The two halves grow in two workers (this same file, started under its own name) while the rest of the scene is built. Where workers are not available, assemble() grows them on the spot.
const HALF = 'soma-brain-half', inWorker = typeof WorkerGlobalScope !== 'undefined' && globalThis.name === HALF;
if (inWorker) { onmessage = e => { const H = growHalf(e.data), move = new Set(Object.values(H).filter(a => a?.buffer).map(a => a.buffer)); postMessage(H, [...move]); }; postMessage('ready'); }
const folded = inWorker || typeof Worker === 'undefined' ? Promise.resolve(null) : Promise.all([1, 2].map(k => new Promise((ok, no) => { const w = new Worker(new URL(import.meta.url), { type: 'module', name: HALF }); w.onerror = w.onmessageerror = e => { w.terminate(); no(e); }; w.onmessage = e => { if (e.data === 'ready') w.postMessage(k); else { w.terminate(); ok(e.data); } }; }))).catch(() => null);
/** Hemisphere data → body metres, on one side. */
function placeHemisphere(H, side) {
  const n = H.pos.length / 3, g = { pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), uv: new Float32Array(n * 2), col: H.col, idx: H.idx };
  for (let i = 0; i < n; i++) { g.pos[i * 3] = B0[0] + side * H.pos[i * 3] * K; g.pos[i * 3 + 1] = B0[1] + H.pos[i * 3 + 1] * K; g.pos[i * 3 + 2] = B0[2] + H.pos[i * 3 + 2] * K; g.nrm[i * 3] = side * H.nrm[i * 3]; g.nrm[i * 3 + 1] = H.nrm[i * 3 + 1]; g.nrm[i * 3 + 2] = H.nrm[i * 3 + 2]; g.uv[i * 2] = side; }
  if (side < 0) { g.idx = H.idx.slice(); for (let i = 0; i < g.idx.length; i += 3) { const t = g.idx[i + 1]; g.idx[i + 1] = g.idx[i + 2]; g.idx[i + 2] = t; } } return g;
}
/** Little brain: two lobes and a middle worm, covered in fine leaves that fan out from the front. */
function cerebellum(S) {
  const c = [0, -41, -49], f = (x, y, z) => { const a = Math.abs(x); return smin(prim.ellipsoid([22, -41, -48], [28, 18.5, 26])(a, y, z), prim.ellipsoid([0, -38, -49], [14, 17, 24])(a, y, z), 9); };
  const lobe = prim.ellipsoid([22, -41, -48], [28, 18.5, 26]), worm = prim.ellipsoid([0, -38, -49], [14, 17, 24]), F = (x, y, z) => smin(lobe(Math.abs(x), y, z), worm(Math.abs(x), y, z), 9), lvl = 6, n = S.N[lvl], pos = new Float32Array(n * 3), col = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const d = [S.V[i * 3], S.V[i * 3 + 1], S.V[i * 3 + 2]], t = skinOut(F, c, d, 60, 30); for (let k = 0; k < 3; k++) pos[i * 3 + k] = c[k] + d[k] * t; }
  const N0 = normalsOf(pos, S.F[lvl], n), ridge = (a) => Math.sqrt(.5 + .5 * Math.cos(a) + .003);
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2], a = Math.atan2(y + 41 + .012 * x * x * .35, -(z + 26)) + .10 * noise3(x * .06, y * .06, z * .06) + .03 * noise3(x * .2, y * .2, z * .2), big = ridge(a * 10.5 + 1.2), small = ridge(a * 52 + 2.2 * noise3(x * .05 + 4, y * .05, z * .05)), side = 1 - smooth(1.5, 5, Math.abs(Math.abs(x) - 10)), d = -(1 - big) * 2.6 - (1 - small) * 1.05 - side * 1.6;
    for (let k = 0; k < 3; k++) pos[i * 3 + k] += N0[i * 3 + k] * d; col.set([.10 + .88 * Math.min(big, .35 + .65 * small), 0, 0, .8 + .2 * noise3(x * .1, y * .1, z * .1)], i * 4);
  }
  const nrm = normalsOf(pos, S.F[lvl], n), g = { pos: new Float32Array(n * 3), nrm, uv: new Float32Array(n * 2), col, idx: S.F[lvl] }; for (let i = 0; i < n; i++) g.pos.set(mm([pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]]), i * 3); return g;
}

// ---- 4. brainstem, cord, spine -------------------------------------------------------------------
// height, centre z, half width, half depth. From the midbrain (hidden in the brain) down to the tip of the cord at the first lumbar vertebra. The cord is drawn about 1.2 times life size so it reads.
const STEM = [[1.722, -.0135, .0150, .0125], [1.706, -.0145, .0150, .0118], [1.697, -.0120, .0165, .0135], [1.688, -.0090, .0180, .0158], [1.678, -.0090, .0178, .0160], [1.669, -.0128, .0142, .0120], [1.660, -.0175, .0108, .0092], [1.648, -.0215, .0088, .0077], [1.634, -.0255, .0072, .0063], [1.605, -.0335, .0070, .0056], [1.565, -.0425, .0078, .0058], [1.520, -.0475, .0087, .0062], [1.485, -.0505, .0083, .0061], [1.450, -.0560, .0068, .0055], [1.380, -.0690, .0060, .0052], [1.300, -.0745, .0057, .0050], [1.225, -.0680, .0063, .0054], [1.180, -.0590, .0076, .0062], [1.150, -.0530, .0062, .0054], [1.132, -.0500, .0034, .0032], [1.122, -.0485, .0008, .0008]];
/** Cord centre depth, half width and half depth at height y. */
const cordAt = y => { let i = 0; while (i < STEM.length - 2 && y < STEM[i + 1][0]) i++; const a = STEM[Math.max(0, i - 1)], b = STEM[i], c = STEM[i + 1], d = STEM[Math.min(STEM.length - 1, i + 2)], h = c[0] - b[0], u = clamp((y - b[0]) / h), u2 = u * u, u3 = u2 * u; return [1, 2, 3].map(k => { const m1 = i ? (c[k] - a[k]) / (c[0] - a[0]) * h : c[k] - b[k], m2 = i + 2 < STEM.length ? (d[k] - b[k]) / (d[0] - b[0]) * h : c[k] - b[k]; return (2 * u3 - 3 * u2 + 1) * b[k] + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * c[k] + (u3 - u2) * m2; }); };
/** Sweep a closed cross-section down the cord. shape(y, angle) → [x, z, shade] relative to the centre. */
function sweep(y0, y1, rows, sides, shape) {
  const n = (rows + 1) * (sides + 1), g = { pos: new Float32Array(n * 3), uv: new Float32Array(n * 2), col: new Float32Array(n * 4), idx: new Uint32Array(rows * sides * 6), skI: new Float32Array(n * 4), skW: new Float32Array(n * 4) }; let v = 0, q = 0;
  for (let i = 0; i <= rows; i++) { const y = lerp(y0, y1, i / rows), [cz] = cordAt(y), W = weigh([0, y, cz]); for (let j = 0; j <= sides; j++) { const s = shape(y, j / sides * 6.283185307); g.pos.set([s[0], y, cz + s[1]], v * 3); g.uv.set([i / rows, j / sides], v * 2); g.col.set([s[2] ?? 1, smooth(1.632, 1.655, y), 0, 1], v * 4); W.forEach(([b, w], k) => { g.skI[v * 4 + k] = b; g.skW[v * 4 + k] = w; }); v++; } }
  for (let i = 0; i < rows; i++) for (let j = 0; j < sides; j++) { const a = i * (sides + 1) + j, b = a + sides + 1; g.idx.set([a, a + 1, b + 1, a, b + 1, b], q); q += 6; } g.nrm = normalsOf(g.pos, g.idx, n); for (let i = 0; i <= rows; i++) { const a = i * (sides + 1), b = a + sides; for (let k = 0; k < 3; k++) { const m = g.nrm[a * 3 + k] + g.nrm[b * 3 + k]; g.nrm[a * 3 + k] = g.nrm[b * 3 + k] = m / 2; } } return g;
}
function cordShape(y, a) { // front of the cord is a = 90 degrees
  const [, rx, rz] = cordAt(y), c = Math.cos(a), s = Math.sin(a), stem = smooth(1.640, 1.668, y), pons = gate(y, 1.669, 1.675, 1.692, 1.699), front = Math.exp(-(((a - Math.PI / 2) / .16) ** 2)), back = Math.exp(-(((a - Math.PI * 1.5) / .11) ** 2));
  const pyr = gate(y, 1.638, 1.650, 1.664, 1.671) * Math.exp(-(((Math.abs(a - Math.PI / 2) - .38) / .24) ** 2)), olive = gate(y, 1.650, 1.656, 1.663, 1.669) * Math.exp(-(((Math.abs(a - Math.PI / 2) - .95) / .22) ** 2)), band = pons * Math.max(0, s + .3) * .035 * Math.cos((y - 1.684) * 2600 + 2 * noise3(c * 3, y * 90, 0));
  const k = 1 - front * lerp(.24, .16, stem) - back * .10 + pyr * .10 + olive * .13 + band + .012 * noise3(c * 5, s * 5, y * 160); return [rx * c * k, rz * s * k, clamp(1 - front * .75 - back * .5 + pyr * .1 - pons * .25 * (1 - Math.cos((y - 1.684) * 2600)) * .5)];
}
// Right half of the grey butterfly in millimetres for a 13.1 x 7.0 mm section, front to back.
const BUTTERFLY = [[0, .35], [.75, .45], [1.05, 1.1], [1.3, 1.9], [2.1, 2.25], [3.1, 2.05], [3.8, 1.4], [3.9, .65], [3.2, .05], [2.45, -.4], [2.4, -1.1], [2.75, -1.9], [2.95, -2.6], [2.45, -2.6], [2, -1.8], [1.6, -.95], [.9, -.4], [0, -.35]], WING = [...BUTTERFLY, ...BUTTERFLY.slice(1, -1).reverse().map(([x, z]) => [-x, z])];
const wingShape = (y, a) => { const [, rx, rz] = cordAt(y), u = ((a / 6.283185307) * WING.length) % WING.length, i = Math.floor(u), f = u - i, p = WING[i], q = WING[(i + 1) % WING.length], thin = 1 - .45 * gate(y, 1.24, 1.30, 1.40, 1.46); return [lerp(p[0], q[0], f) / 6.55 * rx * thin, lerp(p[1], q[1], f) / 3.5 * rz * .98, 1]; };

/** One vertebra in millimetres: body in front (+z), arch around the canal at the origin, spine behind. */
function vertebra() {
  const F = new Field(), two = (f, k) => { F.add(f, { k }); F.add((x, y, z) => f(-x, y, z), { k }); }, body = (x, y, z) => { const a = Math.hypot(x / 17, (z - 27) / 13.5), w = 1 - .10 * (1 - Math.min(1, (y / 9) ** 2)); return smax((a / w - 1) * 13, Math.abs(y) - 9.2, 3); };
  F.add(body); two(prim.cone([11, 3, 19], [14.5, 2, 5], 4.6, 4.2), 4); two(prim.cone([14.5, 1, 4], [2, -3, -15], 4.4, 3.6), 5); two(prim.cone([15, 2, 5], [31, 3, -3], 4.2, 3.6), 4); two(prim.cone([15, 9, 1], [15.5, -10, 0], 4.2, 3.9), 5); F.add(prim.cone([0, -3, -15], [0, -12, -36], 4.2, 3.0), { k: 6 }); F.add((x, y, z) => Math.hypot(x / 1.15, z + 1) - 11.5, { op: 'cut', k: 3 });
  return meshField(F, [[-37, -20, -42], [37, 16, 44]], 1.75, { slack: 1.6 });
}
/** The sacrum, in millimetres around (0, 0.955, -0.066): a curved shield of five fused bones with eight windows for the nerves. */
function sacrum() {
  const F = new Field(), mid = y => -10 * Math.cos((y + 4) / 26) + 6; F.add((x, y, z) => { const w = lerp(8, 46, smooth(-58, 34, y)), a = Math.abs(x), zz = z - mid(y) - a * a * -.006, t = lerp(5, 11, smooth(-50, 30, y)) * (1 - .35 * smooth(0, 1, a / w)); return Math.max(Math.hypot(Math.max(0, a - w + t), zz) - t, y - 34 + a * .22 + zz * .3, -y - 58); });
  for (let i = 0; i < 4; i++) for (const s of [1, -1]) F.add((x, y, z) => Math.hypot(x - s * (17 - i * 2.6), y - 16 + i * 17) - 3.9 + i * .35, { op: 'cut', k: 3 }); for (let i = 0; i < 4; i++) F.add((x, y, z) => { const q = z - mid(y) + 11; return Math.hypot(x, y - 18 + i * 16, q * .8) - 4.6; }, { k: 5 });
  return meshField(F, [[-52, -62, -30], [52, 40, 24]], 1.8, { slack: 1.8 });
}
// name, height of the way out, scale of its vertebra
const LEVELS = [...[1.616, 1.600, 1.583, 1.565, 1.547, 1.529, 1.511].map((y, i) => ['C' + (i + 1), y, .60 + i * .012]), ...Array.from({ length: 12 }, (_, i) => ['T' + (i + 1), 1.489 - i * .0262 - i * i * .00008, .70 + i * .021]), ...[1.158, 1.122, 1.086, 1.050, 1.015].map((y, i) => ['L' + (i + 1), y, .98 + i * .03])];
const canalZ = y => y > 1.14 ? cordAt(y)[0] : lerp(-.0515, -.062, smooth(1.14, .95, y)) + .012 * gate(y, 1.0, 1.06, 1.08, 1.14);

// ---- 5. nerves -----------------------------------------------------------------------------------
const GROUP = { arm: 0, armL: 1, legs: 2, trunk: 3, face: 4, other: 5 };   // which part of the body a nerve serves; `other` = sensory and inner-organ nerves, which stay well in ALS
const tag = (g, w = 0) => g + .02 + .9 * clamp(w);                          // group and story weight packed into one number (weight: how strongly the message shows in this branch)

/** A tree of nerves. main() draws a nerve along control points, grow() lets fine branches find their way to target points. */
class Tree {
  constructor(tubes, seed) { this.T = tubes; this.r = rng(seed); this.B = []; this.N = []; }
  /** o: {g group, w story weight, r0, r1 radii, s0 start distance, from: parent branch, step, wobble, quiet: no growth from here} */
  main(ctrl, o) {
    let c0 = spline(ctrl, o.step || .005).p; if (o.dense) { const f = spline(ctrl, o.step / 3).p, L = runLength(f); c0 = f.filter((_, i) => L[i] < o.dense || i % 3 === 0 || i === f.length - 1); } for (let k = 0; k < (o.relax || 0); k++) c0 = c0.map((v, i) => i && i < c0.length - 1 ? [0, 1, 2].map(j => (c0[i - 1][j] + 2 * v[j] + c0[i + 1][j]) / 4) : v);
    const p = c0.map(q => o.wobble === 0 ? q : wander(q, o.wobble ?? .0030)), s = runLength(p, o.s0 ?? (o.from ? o.from.s[o.from.s.length - 1] : 0)), b = { p, s, tips: 1, kids: [], id: this.B.length, w: 0, soft: 0, ...o }; this.B.push(b); if (!o.quiet) this.nodes(b, Math.max(1, b.s.findIndex(v => v > (o.quietTo ?? -1)))); return b;
  }
  nodes(b, i0) { const p = b.p; for (let i = i0; i < p.length; i += p.length > 30 ? 2 : 1) { const t = norm(sub(p[Math.min(p.length - 1, i + 1)], p[Math.max(0, i - 1)])); this.N.push([p[i][0], p[i][1], p[i][2], t[0], t[1], t[2], b.s[i], b, i]); } }
  /** targets: rest-pose points. bias: how much a branch prefers to leave the trunk early. only: filter on parent branches. */
  grow(targets, { bias = .16, only = null, curl = .10, w = null } = {}) {
    const N0 = only ? this.N.filter(n => only(n[7])) : this.N.slice(); if (!N0.length) return; const near = p => { let m = 1e9; for (const n of N0) { const d = (n[0] - p[0]) ** 2 + (n[1] - p[1]) ** 2 + (n[2] - p[2]) ** 2; if (d < m) m = d; } return m; }, r = this.r;
    for (const [x] of targets.map(p => [p, near(p)]).sort((a, b) => a[1] - b[1])) {
      let best = null, bc = 1e9; for (const n of N0) { const dx = x[0] - n[0], dy = x[1] - n[1], dz = x[2] - n[2], d = Math.sqrt(dx * dx + dy * dy + dz * dz), c = d * (1.55 - .75 * (dx * n[3] + dy * n[4] + dz * n[5]) / (d + 1e-6)) + bias * n[6] * .3; if (c < bc) { bc = c; best = n; } }
      const a = best.slice(0, 3), L = dist(a, x); if (L < .0015) continue; const par = best[7], dir = norm(sub(x, a)), t0 = norm(add(mul(best.slice(3, 6), 1.1), add(mul(dir, .55), mul(r.dir(), .25)))), t1 = norm(add(dir, mul(r.dir(), .55))), n = Math.max(4, Math.min(26, Math.ceil(L / .0045))), p = [], q = r() * 50, amp = L * curl;
      for (let i = 0; i <= n; i++) { const u = i / n, u2 = u * u, u3 = u2 * u, e = Math.sin(Math.PI * u) * amp, h0 = 2 * u3 - 3 * u2 + 1, h1 = (u3 - 2 * u2 + u) * L * .95, h2 = 3 * u2 - 2 * u3, h3 = (u3 - u2) * L * .8; p.push([0, 1, 2].map(k => h0 * a[k] + h1 * t0[k] + h2 * x[k] + h3 * t1[k] + e * noise3(q + k * 13, u * (1.5 + L * 30), k))); }
      const b = { p, s: runLength(p, best[6]), tips: 1, kids: [], id: this.B.length, g: par.g, w: w ?? par.w * .92, soft: par.soft, grown: true, up: par, at: best[8] }; par.kids.push(b); this.B.push(b); const k = this.N.length; this.nodes(b, 1); for (let i = k; i < this.N.length; i++) N0.push(this.N[i]);
    }
  }
  /** Thickness follows how many tips a branch feeds. Then hand everything to the tube writer. */
  finish() {
    for (let i = this.B.length - 1; i >= 0; i--) for (const k of this.B[i].kids) this.B[i].tips += k.tips;
    for (const b of this.B) { const n = b.p.length, own = LOOK.tip * Math.pow(b.tips, .5) * 1.25; if (b.grown) { b.r0 = Math.min(own, b.up.rad[Math.min(b.at, b.up.rad.length - 1)] * .82); b.r1 = Math.min(b.r0, LOOK.tip); } b.rad = b.p.map((_, i) => lerp(b.r0, b.r1, Math.pow(i / (n - 1), b.grown ? .75 : 1))); if (b.swell) b.swell(b); if (b.root) b.rad = b.rad.map((v, i) => v * lerp(.16, 1, smooth(.004, b.root, b.s[i]))); this.T.add(b.p, b.rad, b.s, { col: [tag(b.g, b.w), this.r()], sides: b.sides }); }
  }
}
// arm frame: s = metres from the shoulder along the arm, m = towards the body (palm side at the wrist), z = forwards (thumb side at the wrist)
const armPoint = side => { const S = joint('uarm' + (side > 0 ? 'L' : 'R')), d = [side * HAND_DIR[0], HAND_DIR[1], 0], m = [side * HAND_DIR[1], -HAND_DIR[0], 0]; return ([s, a, z]) => [S[0] + d[0] * s + m[0] * a, S[1] + d[1] * s + m[1] * a, S[2] + z + .012 * clamp((s - .3) / .262)]; };
const WRIST = .562, ARM = [[0, .036, .038], [.1, .038, .044], [.2, .035, .041], [.28, .033, .033], [.33, .036, .036], [.4, .033, .034], [.48, .025, .029], [.55, .016, .026], [.6, .014, .032]];   // inside radii of the arm: s, m, z
const armRadius = s => { let i = 0; while (i < ARM.length - 2 && s > ARM[i + 1][0]) i++; const u = clamp((s - ARM[i][0]) / (ARM[i + 1][0] - ARM[i][0])); return [lerp(ARM[i][1], ARM[i + 1][1], u), lerp(ARM[i][2], ARM[i + 1][2], u)]; };
const FINGERS = ['index', 'middle', 'ring', 'little'];

/** Roots, plexus and every nerve of one arm. rich = extra detail for the story arm. Returns the pieces of the story route. */
function growArm(tubes, side, roots, rich) {
  const S = side > 0 ? 'L' : 'R', g = rich ? GROUP.arm : GROUP.armL, P = armPoint(side), X = p => [side * p[0], p[1], p[2]], T = new Tree(tubes, rich ? 11 : 12), M = (c, o) => T.main(c, { g, ...o, w: rich ? o.w ?? 0 : 0 }), W = (...v) => v.map(P);
  // plexus: five roots gather into three trunks and three cords. Each big nerve runs unbroken from its main root; thin tapering bridges carry the exchange between them
  const R = roots, o3 = (p, a) => add(p, X(a)), up = X([.060, 1.515, -.026]), mid = X([.063, 1.502, -.029]), low = X([.061, 1.489, -.033]), lat = X([.118, 1.457, -.004]), post = X([.120, 1.450, -.017]), med = X([.117, 1.443, -.010]), A = W([.028, .040, .004], [.05, .034, .002]), big = { wobble: .0016, s0: 0, quietTo: .13, step: .0026, sides: rich ? 20 : 14, root: .022, dense: .075 };   // root: the first centimetres grow from a thread to full width, where the rootlets join
  const bridge = (a, b, r = .0012, w = 0) => { const m = mix3(a, b, .5); M([a, m, b], { quiet: true, r0: r, r1: r, wobble: .0012, s0: dist(a, R.C7[0]), w, swell: q => { q.rad = q.rad.map((v, i) => v * (.45 + .55 * Math.sin(Math.PI * clamp(i / (q.rad.length - 1) * 1.0)))); } }); };
  const median = M([...R.C8, low, X([.075, 1.476, -.027]), X([.094, 1.461, -.020]), med, ...A, ...W([.12, .031, .006], [.2, .029, .011], [.262, .022, .021], [.30, .015, .025], [.335, .010, .020], [.38, .0085, .013], [.44, .0085, .008], [.50, .0095, .005], [.545, .0095, .0035], [WRIST + .006, .0085, .0035], [WRIST + .022, .0070, .0045])], { ...big, w: 1, r0: .0021, r1: .0019, swell: q => { const n = q.rad.length - 1; q.rad = q.rad.map((v, i) => (v + .0007 * gate(q.s[i], .10, .17, .40, .52)) * (1 - .55 * smooth(n - 9, n, i))); } });
  const ulnar = M([...R.T1, o3(low, [-.001, -.004, -.001]), X([.075, 1.472, -.029]), X([.095, 1.456, -.022]), o3(med, [0, -.004, -.003]), ...W([.022, .040, -.010], [.06, .035, -.009], [.13, .034, -.014], [.20, .033, -.022], [.262, .029, -.029], [.298, .0235, -.0315], [.33, .020, -.028], [.38, .017, -.022], [.44, .0145, -.020], [.50, .0125, -.019], [.548, .0115, -.0175], [WRIST + .014, .0105, -.0190])], { ...big, w: .85, r0: .0018, r1: .0015, swell: q => { const n = q.rad.length - 1; q.rad = q.rad.map((v, i) => (v + .0004 * gate(q.s[i], .10, .17, .40, .52)) * (1 - .5 * smooth(n - 8, n, i))); } });
  const radial = M([...R.C7, mid, X([.077, 1.488, -.024]), X([.097, 1.470, -.021]), post, ...W([.026, .032, -.014], [.06, .020, -.024], [.10, .004, -.030], [.15, -.014, -.026], [.20, -.026, -.010], [.245, -.026, .010], [.285, -.019, .021], [.31, -.017, .023])], { ...big, w: .10, r0: .0019, r1: .0018, swell: q => { q.rad = q.rad.map((v, i) => v + .0006 * gate(q.s[i], .10, .17, .30, .42)); } });
  const muscul = M([...R.C5, up, X([.076, 1.500, -.019]), X([.097, 1.480, -.009]), lat, ...W([.03, .030, .012], [.07, .014, .018], [.12, .003, .021], [.19, -.003, .025], [.26, -.012, .028])], { ...big, w: .06, r0: .0017, r1: .0011 });
  const axil = M([...R.C6, o3(up, [.001, -.005, -.002]), X([.076, 1.494, -.023]), X([.096, 1.476, -.025]), o3(post, [0, .003, -.004]), ...W([.018, .024, -.020], [.034, .002, -.030], [.045, -.022, -.024], [.052, -.034, -.004], [.056, -.030, .018])], { ...big, w: .04, r0: .0017, r1: .0008 });
  bridge(X([.080, 1.496, -.020]), X([.112, 1.455, -.018])); bridge(X([.082, 1.490, -.024]), X([.116, 1.461, -.004])); bridge(X([.082, 1.485, -.024]), X([.118, 1.459, -.006])); bridge(X([.080, 1.474, -.027]), X([.114, 1.455, -.019])); bridge(lat, mix3(med, A[0], .7), .0014, .3); bridge(X([.100, 1.474, -.008]), mix3(med, A[0], .9), .0012, .2);
  M([X([.066, 1.511, -.026]), X([.105, 1.492, -.052]), X([.140, 1.462, -.066]), X([.150, 1.425, -.066]), X([.142, 1.39, -.068])], { r0: .0011, r1: .0005, s0: .06 });
  const soft = { g: GROUP.other, soft: 1 };
  M(W([.262, -.012, .028], [.32, -.014, .031], [.40, -.008, .030], [.48, -.002, .0265], [.55, .003, .0225]), { ...soft, from: muscul, r0: .0009, r1: .0004 }); M([med, ...W([.03, .037, .0], [.12, .036, .000], [.22, .035, .004], [.30, .033, .000], [.38, .027, -.008], [.46, .020, -.012], [.53, .0145, -.012])], { ...soft, s0: .14, r0: .0010, r1: .0004 });
  // forearm: radial splits in two, median gives the anterior interosseous nerve, ulnar gives a back-of-hand branch
  const rs = M(W([.31, -.017, .023], [.35, -.017, .027], [.42, -.014, .0275], [.49, -.010, .0265], [.535, -.0115, .0235], [.57, -.0125, .0215]), { ...soft, from: radial, r0: .0012, r1: .0008 }), pin = M(W([.31, -.017, .023], [.335, -.0235, .014], [.37, -.0245, .004], [.43, -.0205, -.001], [.50, -.0150, .000], [.555, -.0115, .002]), { from: radial, w: .10, r0: .0014, r1: .0006 }), ain = M(W([.345, .009, .018], [.375, .002, .012], [.43, -.002, .009], [.49, -.001, .007], [.54, .001, .006]), { s0: median.s[Math.round(median.s.length * .68)], w: .8, r0: .0010, r1: .0005 }), dcu = M(W([.50, .0125, -.019], [.53, .004, -.0245], [.565, -.0075, -.0265], [.60, -.0085, -.027]), { ...soft, s0: ulnar.s[Math.round(ulnar.s.length * .86)], r0: .0008, r1: .0005 });
  // hand. Finger bones give the lines; two fine nerves run along each side of every finger
  const at = b => b.p[b.p.length - 1], H = (d, m, z) => P([WRIST + d, m, z]), ends = [];
  const digit = (n, half, from, w, o = {}) => { // half: -1 little-finger side, +1 thumb side
    const J = [1, 2, 3].map(i => joint(n + i + S)), E = tip(n + '3' + S), pm = sub(P([.6, .001, 0]), P([.6, 0, 0])), th = n === 'thumb', rr = n === 'little' ? .0052 : .0062, sd = p => { const a = norm(sub(E, J[0])), v = norm(cross(pm, a)); return mul(v, side * half); }, off = (p, k, m) => add(mad(p, sd(p), rr * k), mul(pm, m * 1000 * .001 * 1000 * .001)), pmv = norm(pm), o2 = (p, k, m) => add(mad(p, sd(p), rr * k), mul(pmv, m));
    const b = M([from.p[Math.max(0, from.p.length - 7)], at(from), o.via || mix3(at(from), J[0], .5), o2(J[0], th ? .8 : .9, .0050), o2(mix3(J[0], J[1], .55), .95, .0040), o2(J[1], .95, .0034), o2(mix3(J[1], J[2], .5), .85, .0036), o2(J[2], .8, .0030), o2(mix3(J[2], E, .55), .62, .0028)], { g: o.g ?? g, soft: o.soft || 0, from, w, r0: .0009, r1: .00040, wobble: .0010, step: .004 }); ends.push([b, E, pmv]); return b;
  };
  const cm = M([at(median), H(.034, .0068, .010)], { from: median, w: 1, r0: .0017, r1: .0013, wobble: 0 }), thenar = M([at(median), H(.026, .0095, .013), H(.034, .0105, .021)], { s0: median.s[median.s.length - 1], w: 1, r0: .0012, r1: .0008, wobble: .0005 });
  digit('thumb', 1, median, .7, { via: H(.034, .0095, .020) }); digit('thumb', -1, median, .7, { via: H(.040, .0070, .022) }); digit('index', 1, cm, .8); digit('index', -1, cm, .8); digit('middle', 1, cm, .8); digit('middle', -1, cm, .8); digit('ring', 1, cm, .8);
  const us = M([at(ulnar), H(.034, .0090, -.024)], { from: ulnar, w: .8, r0: .0012, r1: .0010, wobble: 0 }), ud = M([at(ulnar), H(.026, .0050, -.022), H(.040, .0025, -.010), H(.046, .0020, .006), H(.044, .0020, .020), H(.052, .0010, .030)], { from: ulnar, w: .95, r0: .0012, r1: .0006, wobble: .0006 }); digit('ring', -1, us, .75); digit('little', 1, us, .75); digit('little', -1, us, .75);
  if (rich) for (const [n, f] of [['thumb', rs], ['index', rs], ['middle', rs], ['ring', dcu], ['little', dcu]]) { const a = joint(n + '1' + S), b = joint(n + '2' + S), bk = sub(P([.6, -.0060, 0]), P([.6, 0, 0])); M([at(f), add(mix3(at(f), a, .5), bk), add(a, bk), add(mix3(a, b, .6), mul(bk, .85)), add(b, mul(bk, .8))], { ...soft, from: f, r0: .0006, r1: .00028, wobble: .0010, step: .004 }); }
  // fine branches grow into the muscles
  const r = T.r, bulk = (n, a, b, test) => { const o = []; for (let i = 0; o.length < n && i < n * 6; i++) { const s = r.range(a, b), [rm, rz] = armRadius(s), t = r() * 6.2832, k = Math.sqrt(r.range(.10, .92)), v = [s, Math.cos(t) * rm * k, Math.sin(t) * rz * k]; if (!test || test(v)) o.push(P(v)); } return o; }, motor = b => b.g === g && !b.quiet;
  const k = rich ? 1.5 : .75; T.grow(bulk(26 * k, .04, .28), { only: motor }); T.grow(bulk(80 * k, .03, .29), { only: motor, bias: .1 });
  T.grow(bulk(46 * k, .31, .50), { only: motor }); T.grow(bulk(250 * k, .30, .52), { only: motor, bias: .08 });
  const pal = n => Array.from({ length: n }, () => { const d = r.range(.012, .088), z = r.range(-.034, .034); return H(d, r.range(-.004, .0085), z); }), then = n => Array.from({ length: n }, () => { const a = r.range(0, 1), z = r.range(-.006, .010); return H(lerp(.020, .056, a), r.range(.004, .0165), lerp(.016, .036, a) + z); }), hypo = n => Array.from({ length: n }, () => H(r.range(.014, .074), r.range(.003, .0135), r.range(-.036, -.022)));
  const story = b => motor(b) && b.w > .4; T.grow([...pal(70 * k), ...then(54 * k), ...hypo(34 * k)], { only: story, bias: .06 });
  for (const [b, E, pm] of ends) T.grow(Array.from({ length: rich ? 11 : 4 }, () => mad(add(mix3(at(b), E, r.range(.1, .92)), mul(r.dir(), r.range(.0015, .0052))), pm, .0012)), { only: x => x === b || x.up === b || x.up?.up === b, bias: .03 });
  if (rich) { T.grow(bulk(60, .06, .54, v => Math.hypot(v[1] / armRadius(v[0])[0], v[2] / armRadius(v[0])[1]) > .8), { only: b => b.g === GROUP.other, bias: .06 }); }
  // The nerves along the fingers feel, they move nothing: no message runs there, and they stay well in ALS. The same holds for all that grows out of them, in the finger and in the skin of the palm: the motor
  // branches of the hand leave the median and the ulnar nerve before these begin (thenar, cm, us, ud). Marked last, parents before children, so every branch keeps its place and its shape
  const skin = new Set(ends.map(e => e[0])); for (const b of T.B) if (skin.has(b) || skin.has(b.up)) { skin.add(b); Object.assign(b, soft, { w: 0 }); }
  T.finish(); return { route: [median, thenar], median, ulnar, thenar, tree: T };
}
/** Lumbosacral plexus and leg. */
function growLeg(tubes, side, roots) {
  const g = GROUP.legs, X = p => [side * p[0], p[1], p[2]], Q = c => c.map(X), T = new Tree(tubes, side > 0 ? 21 : 22), M = (c, o) => T.main(c, { g, ...o }), q = { quiet: true, r0: .0016, r1: .0018, wobble: .001 }, soft = { g: GROUP.other, soft: 1 }, at = b => b.p[b.p.length - 1];
  const fem0 = X([.052, 1.035, -.012]), sci0 = X([.052, .955, -.052]), L = ['L1', 'L2', 'L3', 'L4', 'L5', 'S1', 'S2', 'S3'].map(n => [n, M([...roots[n], n < 'L4' && n[0] === 'L' ? mix3(roots[n][roots[n].length - 1], fem0, .5) : mix3(roots[n][roots[n].length - 1], sci0, .5), n < 'L4' && n[0] === 'L' ? fem0 : sci0], q)]);
  const s0 = .22, open = b => { b.rad = b.rad.map((v, i) => v * (.32 + .68 * smooth(0, 11, i))); }, fem = M([fem0, ...Q([[.066, .985, .022], [.080, .945, .046], [.088, .90, .056], [.090, .85, .056]])], { s0, r0: .0030, r1: .0024, swell: open }), sci = M([sci0, ...Q([[.068, .925, -.066], [.086, .885, -.066], [.096, .82, -.050], [.100, .74, -.040], [.102, .65, -.034], [.103, .57, -.030], [.103, .54, -.030]])], { s0, r0: .0046, r1: .0038, swell: open }), obt = M([fem0, ...Q([[.040, .975, .006], [.046, .925, .030], [.054, .86, .026], [.060, .76, .016], [.066, .68, .010]])], { s0, r0: .0018, r1: .0008, swell: open });
  const tib = M([at(sci), ...Q([[.103, .50, -.032], [.103, .455, -.034], [.101, .39, -.034], [.099, .31, -.030], [.095, .22, -.032], [.088, .13, -.038], [.083, .085, -.040], [.088, .045, -.018], [.098, .026, .022], [.108, .020, .070], [.114, .018, .100]])], { from: sci, r0: .0030, r1: .0010 }), per = M([at(sci), ...Q([[.114, .515, -.030], [.130, .478, -.026], [.139, .445, -.010], [.134, .415, .004]])], { from: sci, r0: .0022, r1: .0017 });
  M([at(per), ...Q([[.124, .36, .014], [.116, .27, .015], [.108, .17, .010], [.107, .10, .014], [.112, .062, .050], [.114, .036, .100], [.112, .026, .138]])], { from: per, r0: .0014, r1: .0005 }); M([at(per), ...Q([[.139, .36, .000], [.136, .26, .002], [.128, .16, .006], [.121, .10, .018], [.124, .056, .062], [.130, .034, .108]])], { from: per, r0: .0012, r1: .0005 });
  M([at(fem), ...Q([[.080, .74, .048], [.070, .62, .034], [.063, .52, .010], [.070, .43, .006], [.082, .30, .006], [.086, .18, .002], [.080, .10, .006], [.090, .058, .050]])], { from: fem, ...soft, r0: .0015, r1: .0005 }); M([sci.p[6], ...Q([[.098, .80, -.066], [.100, .68, -.056], [.102, .55, -.046], [.104, .46, -.046]])], { from: fem, ...soft, r0: .0009, r1: .0005 }); M([...Q([[.106, .43, -.048], [.112, .32, -.050], [.116, .20, -.044], [.122, .10, -.044], [.136, .050, -.010], [.142, .030, .050]])], { s0: 1, ...soft, r0: .0009, r1: .0004 });
  const r = T.r, limb = (n, a, b, cx, cz, R) => Array.from({ length: n }, () => { const y = r.range(a, b), t = r() * 6.2832, k = Math.sqrt(r.range(.08, .95)) * R(y); return X([cx(y) + Math.cos(t) * k, y, cz(y) + Math.sin(t) * k]); }), motor = b => b.g === g && !b.quiet;
  const thigh = n => limb(n, .52, .92, y => lerp(.104, .094, (y - .5) / .42), y => lerp(.004, -.002, (y - .5) / .42), y => lerp(.044, .070, clamp((y - .52) / .3))), calf = n => limb(n, .13, .47, () => .106, y => -.018 - .012 * gate(y, .2, .33, .40, .47), y => .024 + .019 * gate(y, .12, .32, .40, .5)), hip = n => limb(n, .87, 1.02, () => .10, () => -.040, () => .055);
  T.grow(thigh(34), { only: motor }); T.grow([...thigh(210), ...hip(60)], { only: motor, bias: .08 }); T.grow(calf(26), { only: motor }); T.grow(calf(190), { only: motor, bias: .08 });
  T.grow(Array.from({ length: 90 }, () => { const a = r(), u = r.range(-1, 1); return X([lerp(.104, .124, a) + u * lerp(.020, .034, a), r.range(.014, lerp(.05, .022, a)), lerp(-.02, .125, a)]); }), { only: motor, bias: .05 });
  for (let i = 0; i < 5; i++) { const x0 = .096 + i * .0145, z0 = [.150, .150, .143, .133, .121][i], z1 = [.188, .188, .177, .164, .148][i]; for (const h of [-1, 1]) { const p = [X([x0 + h * .004, .016, z0 - .02]), X([x0 + .002 + h * .005, .016, z0]), X([x0 + .005 + h * .0045, .014, z1])]; M([at(tib), ...p], { from: tib, r0: .0006, r1: .0003, wobble: .001 }); } }
  T.finish(); return { sci };
}
/** Rib nerves, belly, neck, face, scalp, vagus and phrenic nerves. */
function growTrunk(tubes, side, roots) {
  const X = p => [side * p[0], p[1], p[2]], Q = c => c.map(X), T = new Tree(tubes, side > 0 ? 31 : 32), M = (c, o) => T.main(c, o), r = T.r, soft = { g: GROUP.other, soft: 1 };
  const wall = [[1.02, .134, .090, .070], [1.10, .122, .092, .068], [1.18, .122, .096, .072], [1.26, .131, .103, .080], [1.33, .136, .104, .086], [1.40, .130, .088, .086], [1.45, .100, .062, .078]], sec = y => { let i = 0; while (i < wall.length - 2 && y > wall[i + 1][0]) i++; const u = clamp((y - wall[i][0]) / (wall[i + 1][0] - wall[i][0])); return [1, 2, 3].map(k => lerp(wall[i][k], wall[i + 1][k], u)); }, shell = (y, a, k = 1) => { const [w, f, b] = sec(y), c = Math.cos(a), s = Math.sin(a); return X([Math.max(.004, w * s) * k, y, -.010 + (c > 0 ? -b * c : -f * c) * k]); };   // a = 0 back .. PI front
  const ribs = []; for (let i = 1; i <= 12; i++) { const y0 = LEVELS[6 + i][1] - .004, drop = .035 + i * .0045, end = i < 7 ? 2.86 : i < 11 ? 2.62 : 2.1, c = roots['T' + i], p = [...c]; for (let k = 0; k < 9; k++) { const a = lerp(.42, end, k / 8); p.push(shell(y0 - drop * Math.pow(k / 8, 1.25) - .0015 * Math.sin(k), a, .965)); } ribs.push(M(p, { g: GROUP.trunk, r0: .0011, r1: .00045, wobble: .0014, w: 0, relax: 12 })); }
  T.grow(Array.from({ length: 260 }, () => shell(r.range(1.08, 1.44), r.range(.5, 2.95), r.range(.90, 1.0))), { bias: .10, curl: .06, only: b => b.g === GROUP.trunk }); for (const n of ['L1', 'L2']) M([roots[n][roots[n].length - 1], ...[.6, 1.2, 1.8, 2.4].map((a, k) => shell(LEVELS[n === 'L1' ? 19 : 20][1] - .02 - k * .022, a, .95))], { g: GROUP.trunk, r0: .0010, r1: .0004, s0: .1 }); T.grow(Array.from({ length: 80 }, () => shell(r.range(1.0, 1.12), r.range(.8, 2.9), r.range(.88, .98))), { bias: .1, only: b => b.g === GROUP.trunk });
  // vagus: brainstem to heart, lungs and gut. Phrenic: neck to diaphragm
  const vag = M(Q([[.010, 1.652, -.020], [.026, 1.640, -.012], [.033, 1.605, -.006], [.032, 1.55, .002], [.030, 1.49, .004], [.026, 1.43, .006], [.018, 1.36, .000], [.012, 1.29, .004], [.010, 1.21, .018], [.014, 1.14, .030]]), { ...soft, r0: .0011, r1: .0006 }), blob = (n, c, R) => Array.from({ length: n }, () => { const d = r.dir(), k = Math.cbrt(r()); return X([c[0] + d[0] * R[0] * k, c[1] + d[1] * R[1] * k, c[2] + d[2] * R[2] * k]); });
  T.grow([...blob(34, [.050, 1.36, .010], [.045, .06, .05]), ...blob(16, [.018, 1.33, .045], [.03, .04, .025]), ...blob(46, [.045, 1.14, .035], [.05, .07, .04])], { only: b => b === vag || b.soft, bias: .07, curl: .16 });
  const phr = M([...roots.C4, ...Q([[.040, 1.53, -.006], [.036, 1.48, .004], [.034, 1.42, .022], [.045, 1.34, .030], [.052, 1.265, .024]])], { g: GROUP.trunk, r0: .0009, r1: .0006 }); T.grow(Array.from({ length: 22 }, () => { const a = r() * 6.2832, k = Math.sqrt(r()); return X([.062 + .046 * k * Math.cos(a), 1.255 - .022 * k * k, .012 + .055 * k * Math.sin(a)]); }), { only: b => b === phr || b.up === phr || b.up?.up === phr, bias: .05 });
  // neck and scalp
  M([...roots.C2, ...Q([[.030, 1.628, -.056], [.032, 1.655, -.079], [.036, 1.70, -.0945], [.036, 1.745, -.088], [.030, 1.780, -.058]])], { ...soft, r0: .0010, r1: .0004 }); M([...roots.C3, ...Q([[.046, 1.585, -.020], [.054, 1.61, -.012], [.066, 1.635, -.022], [.0705, 1.675, -.040], [.069, 1.71, -.045]])], { ...soft, r0: .0009, r1: .0004 }); M([...roots.C1, ...Q([[.030, 1.60, .010], [.022, 1.57, .024], [.018, 1.53, .026]])], { g: GROUP.face, r0: .0008, r1: .0004 });
  // face: the motor nerve fans out from in front of the ear in five branches, a sensory one climbs the forehead
  const f0 = X([.0605, 1.640, .006]), fac = M([X([.012, 1.670, -.012]), X([.034, 1.660, -.016]), X([.053, 1.652, -.012]), f0], { g: GROUP.face, r0: .0010, r1: .0010, wobble: .001 }), fan = [[[.066, 1.672, .022], [.066, 1.705, .036], [.055, 1.733, .052]], [[.062, 1.662, .034], [.052, 1.675, .058], [.040, 1.690, .070]], [[.060, 1.650, .032], [.049, 1.650, .060], [.030, 1.647, .080]], [[.058, 1.633, .026], [.046, 1.620, .056], [.028, 1.612, .078]], [[.057, 1.622, .018], [.043, 1.600, .044], [.022, 1.592, .068]], [[.052, 1.605, .012], [.043, 1.565, .022], [.030, 1.535, .032]]].map(c => M([f0, ...Q(c)], { g: GROUP.face, from: fac, r0: .0008, r1: .00035, wobble: .0014 }));
  const mask = n => Array.from({ length: n }, () => { const y = r.range(1.588, 1.765), a = r.range(-.05, 1.35), w = lerp(.046, .068, smooth(1.58, 1.68, y)) * (1 - .35 * smooth(1.72, 1.79, y)), d = lerp(.070, .082, smooth(1.58, 1.64, y)) * (1 - .22 * smooth(1.73, 1.79, y)); return X([Math.max(.002, w * Math.sin(a)), y, .004 + d * Math.cos(a) * .97]); }); T.grow(mask(110), { only: b => b.g === GROUP.face && b.id >= fac.id, bias: .06, curl: .14 });
  const tri = M(Q([[.014, 1.682, .000], [.030, 1.688, .020], [.024, 1.704, .064], [.022, 1.722, .078], [.026, 1.752, .067], [.030, 1.776, .040]]), { ...soft, r0: .0009, r1: .0004 }); T.grow(Array.from({ length: 60 }, () => { const a = r.range(-.05, 3.1), y = r.range(1.72, 1.782), k = Math.sqrt(Math.max(.02, 1 - ((y - 1.711) / .083) ** 2)); return X([Math.max(.002, .069 * Math.sin(a) * k), y, -.006 + .081 * Math.cos(a) * k]); }), { only: b => b.soft && b !== vag && !(b.up === vag), bias: .05, curl: .16 });
  T.finish(); return { ribs };
}
/** All 31 pairs of roots: fine rootlets fan out of the cord front and back, join, pass a swelling (dorsal root ganglion) and leave between the vertebrae. Returns the last points of each root for the nerves to continue from. */
function growRoots(tubes, side) {
  const X = p => [side * p[0], p[1], p[2]], out = {}, r = rng(side > 0 ? 41 : 42), names = [...LEVELS.map(l => l[0])]; names.splice(7, 0, 'C8'); const all = [...names, 'S1', 'S2', 'S3', 'S4', 'S5', 'Co'];
  all.forEach((n, i) => {
    const low = i >= 20, seg = i < 8 ? lerp(1.620, 1.492, i / 7) : i < 20 ? lerp(1.474, 1.228, (i - 8) / 11) : lerp(1.216, 1.136, (i - 20) / 10), exit = n === 'C8' ? 1.500 : i < 7 ? LEVELS[i][1] + .003 : i < 25 ? LEVELS[i - 1][1] - .006 : [.971, .954, .937, .920, .908, .900][i - 25], [cz, rx, rz] = cordAt(seg), ez = canalZ(exit) + (i < 8 ? .011 : .008), ex = i < 8 ? .0185 : i < 20 ? .0175 : i < 25 ? .0205 : .017 - (i - 25) * .0024, face = i === 1 || i === 2 ? GROUP.other : i < 4 ? GROUP.face : i < 9 ? (side < 0 ? GROUP.arm : GROUP.armL) : i < 20 ? GROUP.trunk : GROUP.legs, story = side < 0 && n === 'C8' ? 1 : side < 0 && n === 'T1' ? .5 : 0;
    const join = X([ex * .60, lerp(seg, exit, .62), lerp(cz, ez, .55)]), gate0 = X([ex, exit, ez]), k = low ? 3 : i < 9 ? 8 : 4, h = low ? .0016 : i < 9 ? .0062 : .0070, R = low ? .00042 : i < 9 ? .00030 : .00034;
    for (let j = 0; j < k; j++) { const u = k > 1 ? j / (k - 1) - .5 : 0, y = seg + u * h * 2 + r.range(-.0006, .0006), [c2, x2, z2] = cordAt(y);
      const run = (a, b, c, col, s0, deep) => { const p = low ? spline([a, mad(a, [0, 1, 0], -.010), mix3(b, a, .35), b, c], .008).p : spline([...(deep && i < 9 ? [deep, add(mix3(deep, a, .62), X([.0009, 0, 0]))] : [a]), add(mix3(a, b, .5), [0, (a[1] - b[1]) * .22, .0006]), b, c], i < 9 ? .0011 : .0028).p; tubes.add(p.map(q => wander(q, low ? .0016 : .0007)), p.map((_, m) => R * lerp(i < 9 ? .16 : .35, 1, smooth(0, .34, m / p.length)) * (1 + .45 * m / p.length)), runLength(p, s0), { col, sides: i < 9 ? 7 : 5, fine: .25 }); };
      if (story === 1 && (j === 5 || j === 6)) r(); else if (story !== 1 || j < k / 2 - 1 || j > k / 2)      // none of its own rootlets may cross the face of the story cell
      run(X([x2 * .50, y, c2 + z2 * .84]), add(join, X([0, u * .003, .0016])), gate0, [tag(face, story), r()], .003, X([x2 * .30, y + u * .0010, c2 + z2 * .50]));   // front: motor. In the neck they are seen starting inside the glass cord, among the cells
      run(X([x2 * .62, y, c2 - z2 * .77]), add(join, X([0, u * .003, -.0034])), add(gate0, X([-.002, 0, -.0022])), [tag(GROUP.other), r()], .003); }                        // back: sensory
    const g = [add(gate0, X([-.0046, .0006, -.0030])), add(gate0, X([-.0012, .0002, -.0030])), add(gate0, X([.0030, -.0006, -.0022])), add(gate0, X([.0062, -.0014, -.0008]))], gp = spline(g, i < 9 ? .0005 : .0008).p, gr = i < 5 ? .0021 : i < 9 ? .0027 : low ? .0026 : .0021; tubes.add(gp, gp.map((_, m) => gr * Math.pow(Math.sin(Math.PI * m / (gp.length - 1)), .85) + .00015), runLength(gp, .02), { col: [tag(GROUP.other), r()], sides: i < 9 ? 18 : 12, fine: 0 });
    out[n] = [X([rx * .52, seg, cz + rz * .5]), X([ex * .55, lerp(seg, exit, .6), lerp(cz, ez, .6)]), gate0, X([ex + .012, exit - .004, ez + .002])]; if (low) out[n] = out[n].slice(2);
    if (i > 27) { const j = i - 28, p = spline([gate0, X([ex + .008, exit - .006, ez + .014]), X([ex + .020 - j * .003, exit - .016 - j * .004, ez + .038]), X([ex + .024 - j * .006, exit - .020 - j * .002, ez + .066 - j * .010])], .004).p.map(q => wander(q, .003)); tubes.add(p, p.map((_, m) => lerp(.0009, .0004, m / p.length)), runLength(p, .1), { col: [tag(GROUP.legs), r()] }); }
  }); return out;
}

/** Upper motor neurons: a fan of fibres from each motor strip, squeezed through the brainstem, most of them crossing, then down the cord. Route position (uv.x) is 0 at the cortex and 1 where the message is handed over in the neck. */
function growTract(tubes, strips) {
  const story = []; const y1 = 1.497;
  for (const side of [1, -1]) { const strip = strips[side], r = rng(side > 0 ? 51 : 52), X = p => { const q = mm(p); return [q[0] * side, q[1], q[2]]; };
    for (let i = 0; i < LOOK.tractFibres; i++) {
      const q = (i + .5 * r()) / LOOK.tractFibres, P = strip[Math.floor(q * (strip.length - 1))], a = r.range(-1, 1), b = r.range(-1, 1), hand = Math.exp(-(((q - .46) / .20) ** 2)), stay = i % 9 === 4, tell = side > 0 && !stay && hand > .35, d = norm(sub(P, CORE)), P0 = add(P, [a * 1.5, 0, b * 3.4]), out = stay ? 1 : -1;
      const c = [mad(P0, d, -1.6), mad(P0, d, -13), add(mix3(P0, [23, 14, -4], .58), [a * 2, 0, b * 3]), [21 + 3.2 * a, 1, -4 + 8 * b], [13 + 3 * a, -17, -7 + 2.4 * b], [8.5 + 4 * a, -31, 3 + 2.6 * b], [6.5 + 3.6 * a, -43, 3.5 + 2.4 * b], [3.6 + 1.4 * a, -57, -3.6 + 1.1 * b], [3.0 + 1.1 * a, -69, -8.6 + 1.1 * b], [stay ? 2.2 : .6 * a, -79, -14 + 1.8 * b], [stay ? 1.5 : -3.0 - a, -89, (stay ? -16 : -22.5) - b]].map(X), u = [0, .05, .15, .27, .37, .45, .50, .575, .63, .685, .735];
      const last = tell ? y1 : lerp(1.52, 1.16, Math.pow(r(), 1.2)), xs = stay ? .16 : .66, zs = stay ? .52 : -.10; for (let y = 1.606; y > last + .006; y -= .03) { const [cz, rx, rz] = cordAt(y); c.push([side * out * (rx * xs + a * .0009), y, cz + rz * zs + b * .0010]); u.push(.765 + (1.606 - y) / (1.606 - y1) * .235); }
      { const [cz, rx, rz] = cordAt(last); c.push([side * out * rx * .46, last - .001 + b * .003, cz + rz * .38]); u.push(tell ? 1 : .765 + (1.606 - last) / (1.606 - y1) * .235 + .01); }
      const S = spline(c, .0042), s0 = S.k.map(k => { const j = Math.min(u.length - 2, Math.floor(k)); return lerp(u[j], u[j + 1], k - j); }), p0 = S.p.map((v, j) => s0[j] < .7 ? wander(v, .0007) : v), p = [], s = [], n = p0.length;
      for (let j = 0; j < n; j++) { p.push(p0[j]); s.push(s0[j]); if (stay && j < n - 1 && Math.abs(p0[j][1] - y1) < .024) for (const f of [.25, .5, .75]) { p.push(mix3(p0[j], p0[j + 1], f)); s.push(lerp(s0[j], s0[j + 1], f)); } }      // finer where these strands bend out of the way of the story cell (TRACT_VERT)
      if (tell) story.push({ p, s, hand });
      tubes.add(p, p.map((_, j) => LOOK.tractRadius * (1.35 - .35 * smooth(0, .3, s[j]))), s, { col: [tag(side > 0 ? 0 : 1, side > 0 ? (tell ? .55 + .45 * hand : stay ? .1 : .22) : 0), r()], sides: 5, fine: .3 });
      if (hand > .1 || i % 3 === 0) { const h = X(mad(P0, d, -2.4)), e = X(mad(P0, d, -5.2)); tubes.add([X(mad(P0, d, -.8)), h, mix3(h, e, .5), e], [.0004, .0011, .0009, .0004], [0, .002, .004, .006], { col: [tag(side > 0 ? 0 : 1, side > 0 ? .3 + .7 * hand : 0), r()], sides: 7, fine: 0 }); }   // the pyramidal cell body itself
    } }
  return story.sort((a, b) => b.hand - a.hand)[0];
}

// ---- 6. shaders ----------------------------------------------------------------------------------
const SIG = () => `const vec3 AMBER=vec3(1.,.36,.05);const vec3 GOLD=vec3(${rgb(C.signal).map(v => v.toFixed(4))}),HOT=vec3(${rgb(C.signalHot).map(v => v.toFixed(4))}),SICK=vec3(${rgb(C.sick).map(v => v.toFixed(4))});
/* comet: bright head at the pulse, tail behind it. d = distance behind the head */
float comet(float d,float tail,float head){return d>0.?exp(-d/tail*2.4)*.55+exp(-d/head*1.2)*.6:exp(-d*d/(head*head*.12));}
/* noise along one line, spread like the 3-D kind (cheap to compile) */
float h1(float i){float q=fract(i*.1031);q*=q+33.33;return fract(q*(q+q));}
float n1(float x){float i=floor(x),f=fract(x);return .5+.64*(mix(h1(i),h1(floor(i+1.5)),f*f*(3.-2.*f))-.5);}
`;
const MELT = `/* even dissolve: neighbouring pixels take turns, so see-through parts look smooth instead of grainy */
void melt(inout Surface s){if(s.alpha<.999&&s.alpha*uFade<=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715)))+uStoch))discard;s.alpha=1./max(uFade,.001);}
`;
const VN4 = `/* four noises for the price of one lattice */
vec4 h43(vec3 p){vec4 q=fract(p.xyzx*vec4(.1031,.1030,.0973,.1099));q+=dot(q,q.wzxy+33.33);return fract((q.xxyz+q.yzzw)*q.zywx);}
vec4 vn4(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);vec4 r=vec4(0);for(int k=0;k<8;k++){vec3 o=vec3(k&1,(k>>1)&1,k>>2),w=mix(1.-f,f,o);r+=h43(floor(i+o+.5))*w.x*w.y*w.z;}return r;}
`;
/* a soft window in whatever stands between the camera and the message, so it is never hidden */
/* near a "way in" light the colour comes back a little. uHope = five times (place, strength) */
const HEAL = `float heal(vec3 P){float h=0.;for(int i=0;i<5;i++){vec3 d=P-vec3(uHope[i*4],uHope[i*4+1],uHope[i*4+2]);h+=uHope[i*4+3]*exp(-dot(d,d)/.0072);}return sat(h);}
`;
const WINDOW = `float window(vec3 P){vec3 a=P-uEye,b=uPulse.xyz-uEye;float la=length(a),t=dot(b,a)/la,d=length(b-a/la*t);return 1.-uPulse.w*exp(-d*d/(.021*.021))*smoothstep(-.012,.012,t-la);}
`;
/* how quiet this spot is. The story arm falls silent from the hand upwards; motor cells in the cord follow last */
const QUIET = `float quiet(int g,float s){float d=uDim[g];return g==0?smoothstep(0.,1.,d*2.-clamp(1.-s/uEnd,0.,1.)):d;}
`;
const NERVE_VERT = QUIET + `
void deform(inout vec3 p,inout vec3 n,VIn v){ int g=int(v.col.x+.001); float dim=quiet(g,v.uv.x),fine=v.col.y,R=v.col.z,w=(fract(v.col.x+.001)-.021)/.9,c=uSig.y*w*exp(-pow(abs((v.uv.x-uSig.x)/.012),2.));
  p-=n*R*clamp(dim*(.12+.55*fine),0.,.75); p+=n*min(R*1.1,.0011)*c;
  if(g>3){float k=smoothstep(1.555,1.615,p.y)*.05;p.xz-=(p.xz-vec2(0.,.004))*k;}      /* nerves of face and scalp stay well under the skin */
  p+=vec3(sin(uTime*.9+p.y*31.+v.col.w*6.),cos(uTime*.7+p.z*37.),sin(uTime*.8+p.x*33.+v.col.w*9.))*.00035*fine; }
void deformWorld(inout vec3 p,inout vec3 n,VIn v){ float d=distance(p,uEye),R=v.col.z,m=uPix*d*mix(1.,.62,v.col.y); p+=n*(max(m-R,0.)+R*.45*smoothstep(1.4,4.,d)*(1.-v.col.y)); }`;
const NERVE_SURF = () => SIG() + QUIET + HEAL + MELT + `const vec3 SH=vec3(${joint('uarmL').map(v => v.toFixed(5))}),DA=vec3(${HAND_DIR.map(v => v.toFixed(5))});
void surface(inout Surface s,FIn f){
  int g=int(f.col.x+.001); float w=max(0.,(fract(f.col.x+.001)-.021)/.9),hl=heal(f.P),dim=quiet(g,f.uv.x)*(1.-.62*hl),fine=f.col.y,R=f.col.z,sd=f.col.w,nv=sat(dot(f.N,f.V)); bool soft=g==5;
  /* the story route stands out, all other nerves step back into the blue */
  float back=uFocus*(1.-smoothstep(.12,.55,g==0?w:0.)*(1.-uHush*max(ramp(.97,.90,w),smoothstep(.007,.013,uCell.y-f.P.y)))),live=1.-dim;
  /* bundles of fibres run lengthwise under a thin silky sheath; pale cross bands show where they lie in waves */
  float wav=sin(f.uv.x*90.+sd*6.),ag=6.2832*f.uv.y,st=mix(mix(sin(ag*2.+wav*.8),sin(ag*4.+wav*.8),smoothstep(.0005,.0009,R)),sin(ag*6.+wav*.8)*.7+sin(ag*13.-wav*1.4)*.3,smoothstep(.0010,.0018,R)),band=sin(f.uv.x*820.+st*1.3+wav*2.); float near=1.-smoothstep(.35,1.3,f.z);
  s.N=bump(s.N,f.P,st*R*.15+band*R*.028,near);
  float lit=smoothstep(.05,.95,nv),patch_=.5+.5*sin(f.uv.x*23.+sd*17.);
  vec3 a=soft?mix(uSoft*.40,uSoft,.45+.35*st*near+.2*patch_):mix(uDeep,uNerve,.26+.44*lit+.20*st*near+.14*patch_); a=mix(a,soft?mix(uSoft,vec3(1),.25):uTip,fine*.45); a=mix(a,mix(a,vec3(.86,1.,.96),.42),smoothstep(.55,1.,band)*near*.45*(1.-fine));
  a=mix(a,mix(uFar,vec3(.20,.10,.86),sd*.55)*(.40+.62*lit+.14*st*near)*(1.-.35*fine),back*.88);
  vec3 ash=mix(SICK*.55,SICK*.92,.5+.5*st*near); a=mix(a,ash,smoothstep(0.,.85,dim)); s.albedo=a;
  s.rough=mix(.26,.85,dim);s.spec=mix(.75,.15,dim);s.sssCol=mix(soft?uSoft:uDeep*1.4+.05,SICK*.6,dim);s.trans*=live;
  s.emis=a*(soft?.05:.115)*(.25+1.1*nv*nv)*live*(1.-.62*back)*uGlow; s.rimCol=mix(mix(uTip,vec3(1),.25),SICK*.5,dim); s.rim*=mix(1.,.35,dim)*(1.-.45*back);
  /* far away, the finest twigs turn into a delicate haze instead of wires */ s.alpha*=mix(1.,sat(R/(uPix*f.z*.62)),.62*fine)*(1.-back*.10*fine)*(1.-back*.96*ramp(max(uFront,1e-6),max(uFront,1e-6)*.82,f.z));
  if(g>3)s.alpha*=mix(uScalp,1.,ramp(1.715,1.665,f.L.y));
  if(uOnly>0.)s.alpha*=mix(1.,smoothstep(.20,.34,dot(vec3(-f.L.x,f.L.yz)-SH,DA))*step(f.L.x,0.),uOnly);      /* only the right forearm and hand */
  /* quiet branches break up from the finest twigs inwards */
  float gap=n1(f.uv.x*170.+sd*977.),th=dim*(.10+.62*fine)-.02; s.alpha*=smoothstep(th-.06,th+.02,gap+.02);
  /* faint ambient traffic */
  float idle=uIdle*live*pow(n1(f.uv.x*34.-uTime*(1.6+sd)+sd*517.),6.)*3.*(1.-.7*back); s.emis+=mix(uTip,vec3(1),.3)*idle;
  s.emis+=vec3(1.,.55,.36)*hl*.30*a.g;
  s.emis+=mix(uTip,vec3(1),.20)*(g==4?uSpeech:0.)*live*(.45+1.45*nv);                      /* the nerves of face and throat, while speech is named */
  /* the message */
  float lag=near*step(.0007,R)*uSig.z*(.16*(n1(f.uv.y*26.+sd*9.)-.5)+.05*st); float c=uSig.y*w*live*comet(uSig.x-f.uv.x+lag,uSig.z,uSig.z*.14),core=mix(1.,sat(pow(nv,2.2)*(.62+.50*st)+.06*band),near*step(.0007,R)),q=sat(c*1.3)*mix(1.,.45+.55*nv,near); vec3 fire=mix(AMBER*mix(.85,.42,near),mix(GOLD*mix(1.75,1.35,near),HOT*mix(3.4,2.5,near),smoothstep(.55,1.15,c)),core); s.albedo=mix(s.albedo,mix(GOLD,AMBER,near*.6)*.55,q); s.emis=mix(s.emis,fire,q*.95);
  s.rimCol=mix(s.rimCol,GOLD*1.5,q);
  /* the story cell: a wet jade body, a pale nucleus with a bright kernel. It warms while the message is handed over and burns gold when it fires */
  float gr=vnoise(f.L*3800.),gr2=vnoise(f.L*1500.); vec3 grainN=bump(s.N,f.P,gr*.00006+gr2*.00012,1.);
  if(sd<-.5){ Surface arm=s; vec3 e=normalize(f.P-uEye),u=uCell-uEye; float R0=.00230,d=length(cross(e,u))/R0,d2=length(cross(e,u+vec3(-.10,.12,0.)*R0))/R0,nu=ramp(.56,.47,d),ring=nu*smoothstep(.36,.50,d),kern=ramp(.17,.11,d2),ed=pow(1.-nv,1.8),fr=uSig.y*w*smoothstep(0.,.02,uSig.x+.004)*exp(-max(uSig.x,0.)*9.),ch=uCharge*(1.-fr);
    vec3 body=mix(vec3(.004,.15,.24),vec3(.02,.62,.56),sat(.15+.45*gr2+.40*gr)); body=mix(body,mix(vec3(.10,.55,.75),vec3(.62,1.,.95),.25+.5*d),nu*.75); body=mix(body,vec3(1.),kern*.8);
    s.albedo=body; s.N=grainN; s.emis=body*(.22+.30*nv)+uTip*(ed*.85+ring*.45+kern*.8); s.rimCol=mix(uTip,vec3(1),.4); s.rim=.8; s.rough=.40; s.spec=.8; s.sssCol=uNerve;
    s.emis+=ch*(GOLD*(kern*2.2+nu*.75)+AMBER*(1.-nu)*.16); s.emis=mix(s.emis,mix(AMBER*.9,GOLD*2.2,max(ed*.8,nu))+HOT*kern*1.8,fr); s.albedo=mix(s.albedo,AMBER,fr*.7);
    float k=smoothstep(1.10,1.65,length((f.P-uCell)*vec3(1.,.74,1.))/R0);      /* where the body runs out into its arms it takes their colour, so no edge shows */
    s.albedo=mix(s.albedo,arm.albedo,k); s.emis=mix(s.emis,arm.emis,k); s.rimCol=mix(s.rimCol,arm.rimCol,k); s.rim=mix(s.rim,arm.rim,k); s.rough=mix(s.rough,arm.rough,k); s.spec=mix(s.spec,arm.spec,k); s.sssCol=mix(s.sssCol,arm.sssCol,k); }
  melt(s); }`;
const TRACT_VERT = `
void deform(inout vec3 p,inout vec3 n,VIn v){ float w=(fract(v.col.x+.001)-.021)/.9; p+=n*min(.0005,v.col.z*.9)*uSig.y*w*exp(-pow(abs((v.uv.x-uSig.x)/.018),2.)); p-=n*v.col.z*(.45*uDimU+.58*uOpen*(1.-sat(w*2.)));
  vec3 q=p-uHorn; p.x+=.0021*uOpen*(1.-smoothstep(.15,.35,w))*exp(-q.y*q.y/.000081)*smoothstep(.0002,.0012,q.x)*ramp(.0046,.0020,q.x)*smoothstep(-.0025,-.0005,q.z); }      /* the strands that run in front of the story cell part like a curtain while the cord is open */
void deformWorld(inout vec3 p,inout vec3 n,VIn v){ float d=distance(p,uEye); p+=n*max(uPix*.8*d-v.col.z,0.); }`;
const TRACT_SURF = () => SIG() + HEAL + MELT + `
void surface(inout Surface s,FIn f){ float w=max(0.,(fract(f.col.x+.001)-.021)/.9),sd=f.col.w,dim=uDimU*(1.-.62*heal(f.P)),live=1.-dim,st=sin(f.uv.x*900.+sd*40.),nv=sat(dot(f.N,f.V));
  float hue=fract(sd*7.3),cl=1.-smoothstep(.10,.32,f.z),nd=smoothstep(.955,.995,abs(sin(f.uv.x*210.+sd*50.))),hush=uHush*(1.-.62*step(f.col.y,.01)*step(.9,f.uv.x));      /* the knobs on the cell stay a soft pink, or they look like holes in it */
  vec3 a=mix(uUp*vec3(.50,.22,.72),mix(uUp,hue<.33?vec3(1.,.50,.42):hue<.66?vec3(1.,.72,.90):vec3(.74,.36,1.),.55),fract(sd*3.7)*.45+.55*nv); a*=1.+cl*(.35*nd-.26*(.5-.5*sin(f.uv.y*25.13+sd*9.)));      /* close up: silky strands, a pale waist every so often */ a*=mix(vec3(1.),vec3(.34,.20,.62),hush); a=mix(a,SICK*.75,smoothstep(0.,.9,dim)); s.albedo=a*(.92+.08*st); s.emis=a*(.10+.26*nv*nv)*live*uGlow*(.75+.25*sin(uTime*1.3+sd*30.+f.uv.x*9.)); s.trans*=live; s.rim*=(.3+.7*live)*(1.-.75*hush); s.emis+=vec3(1.,.55,.40)*heal(f.P)*.16;
  float gap=n1(f.uv.x*90.+sd*777.),th=dim*.52-.02; s.alpha*=smoothstep(th-.06,th+.02,gap+.02);
  float c=uSig.y*w*live*comet(uSig.x-f.uv.x,uSig.z,uSig.z*.22),q=sat(c*1.35); s.albedo=mix(s.albedo,GOLD,q); s.emis=mix(s.emis,mix(mix(AMBER,GOLD,.55)*2.2,HOT*mix(4.4,2.8,cl),smoothstep(.45,1.1,c))*mix(1.,.10+.90*nv*nv,cl),q); s.rimCol=mix(s.rimCol,GOLD*1.5,q); melt(s); }`;
/* everything thin that belongs to the brain alone. kind 0 fibres to the brainstem, 1 across the midline, 2 between neighbours, 3 veins, 4 arteries */
const FIBRE_VERT = `void deformWorld(inout vec3 p,inout vec3 n,VIn v){ float d=distance(p,uEye),r=v.col.z,tip=v.col.x<2.5?smoothstep(0.,.34,v.uv.x)*ramp(1.,.78,v.uv.x):1.; p+=n*(max(r*mix(.12,.80,tip),uPix*mix(.25,.62,tip)*d)-r); }`;      // white matter runs out into fine points, vessels keep their width
const FIBRE_SURF = () => WINDOW + MELT + `const vec3 SICKF=vec3(${rgb(C.sick).map(v => (v * .6).toFixed(4))});
void surface(inout Surface s,FIn f){ float k=floor(f.col.x),hue=f.col.w,nv=sat(dot(f.N,f.V)),run=f.uv.x;
  if(k<2.5){ vec3 a=k<.5?mix(vec3(.16,.26,1.),vec3(.66,.24,1.),hue):k<1.5?mix(vec3(1.,.20,.66),vec3(1.,.46,.34),hue):mix(vec3(.06,.62,1.),vec3(.20,1.,.80),hue); a=mix(a,vec3(1),.10+.10*sin(hue*70.+run*3.));
    float fl=pow(abs(.5+.5*sin(run*13.-uTime*1.5+hue*60.)),10.); s.albedo=a*.8; s.emis=a*(.07+.20*nv*nv+.55*fl*uTraffic)*(1.-.80*uDimU); s.albedo=mix(s.albedo,SICKF,uDimU*.7); s.spec=.5; s.rough=.3; s.rimCol=a; s.rim*=.8; s.trans*=.7; s.emis*=.35+.65*smoothstep(0.,.30,run); s.alpha*=uGlass*smoothstep(0.,.08,run)*ramp(1.,.95,run)*window(f.P); }
  else { bool vein=k<3.5; vec3 a=vein?mix(vec3(.07,.02,.24),vec3(.22,.07,.52),nv):mix(vec3(.46,.015,.05),vec3(.95,.10,.14),nv); s.albedo=a; s.sssCol=vec3(1.,.08,.16); s.rough=.20; s.spec=.85; s.rimCol=vein?vec3(.62,.66,1.):vec3(1.,.62,.78); s.rim*=.45; s.emis=a*.04; s.alpha*=1.-uGlass; } melt(s); }`;
/* the strip fires: gold that spreads from the hand area, brightest on the crest */
const FIRES = `float fires(FIn f,float mid,float a,float b){float along=f.col.z,wave=exp(-pow(abs((along-.46)/(.09+.42*uFlash.y)),2.));return sat(1.7*uFlash.x*f.col.y*step(.5,f.uv.x)*wave*(.20+.80*mid)*(.62+.38*sin(a*19.+uTime*7.)+.35*b));}
`;
const BRAIN_SURF = () => SIG() + WINDOW + VN4 + HEAL + FIRES + MELT + `
void surface(inout Surface s,FIn f){
  float h=f.col.x,strip=f.col.y*step(0.,uSide+2.),tint=f.col.w,nv=sat(dot(f.N,f.V)),near=1.-smoothstep(.5,1.5,f.z),hl=heal(f.P),dU=uDimU*(1.-.62*hl);
  vec3 q=f.L; vec4 A=vn4(q*74.),B=vn4(q*151.+A.x),D=vn4(q*560.+A.y*3.); float n1=B.x,n2=D.x;
  /* hair-fine vessels in the thin skin over the folds */
  float v1=abs(A.z+(n1-.5)*.16-.5),v2=abs(B.y+(n2-.5)*.14-.5),ves=((1.-smoothstep(.004,.022,v1))*.75+(1.-smoothstep(.006,.030,v2))*.5)*near*(.45+.55*B.w);
  /* cream crests, coral flanks, wine and violet in the grooves */
  float top=smoothstep(.60,.98,h),mid=smoothstep(.12,.72,h); vec3 pink=mix(uPink,uCoral,smoothstep(.25,.8,tint)),cream=mix(pink,vec3(1.,.80,.82),.60);
  vec3 lilac=vec3(.86,.34,.92); pink=mix(pink,lilac,.34*ramp(.55,.15,tint+.35*(A.y-.5)));
  /* walls of the folds see little light: how far does the surface lean away from straight outwards */
  vec3 C0=vec3(uSide*.0275*step(-1.5,uSide),1.7225,-.0068); float wall=(1.-smoothstep(.10,.72,dot(f.N,normalize(mat3(uModel)*(f.L-C0)))))*(1.-.75*top)*uFold;
  vec3 a=mix(uViolet,mix(vec3(.62,.05,.24),pink,.42),smoothstep(.02,.34,h)); a=mix(a,pink,mid); a=mix(a,cream,top*(.50+.45*(A.w-.3))); a*=.86+.28*n1; a=mix(a,uVessel,ves*mix(.35,.62,top)); a=mix(a,a*vec3(.34,.10,.42)+vec3(.030,.004,.075),wall*.80);
  /* motor strip: a deeper rose band, where the message is born */
  vec3 up=mix(uUp,SICK*.95,dU*.85); a=mix(a,up*mix(.45,1.12,mid),strip*.62*uStrip); s.albedo=a;
  s.N=bump(s.N,f.P,(n1*.00040+n2*.00013+ves*.00016)*near,.95); s.rough=mix(.95,.15+.22*n2,mid*(1.-wall)); s.spec*=mix(.02,1.45,mid*(1.-wall)); s.rim*=mix(.02,1.,smoothstep(.35,.85,h))*(1.-.9*wall); s.rimCol=mix(s.rimCol,vec3(.62,.72,1.),.5*A.w); s.ao=mix(.16,1.,smoothstep(.02,.80,h))*(1.-.60*wall); s.sss*=1.-.7*wall; s.sssCol=mix(vec3(.70,.02,.30),vec3(1.,.26,.26),mid); s.trans*=.35+.65*mid;
  s.emis=a*.035*uGlow+up*strip*mid*uStrip*.12*(1.-.8*dU)+vec3(1.,.50,.38)*hl*.10*mid;
  s.alpha*=(1.-uGlass)*mix(1.,window(f.P),.88);                      /* the glass brain is a mesh of its own, see GLASS_BRAIN() */
  if(!gl_FrontFacing){ s.albedo*=.1; s.emis*=0.; s.rim=0.; s.spec=0.; }      /* the inside of a groove never shines */
  float fl=fires(f,mid,B.z,D.z),hush=1.-.42*uFlash.x*(1.-fl); s.albedo*=hush; s.emis*=hush; s.emis=mix(s.emis,mix(mix(AMBER,GOLD,.42)*mix(1.2,1.9,mid),mix(GOLD,HOT,.5)*3.6,smoothstep(.55,1.15,fl)),fl); s.albedo=mix(s.albedo,GOLD,fl); s.sssCol=mix(s.sssCol,GOLD,fl); s.rimCol=mix(s.rimCol,GOLD*1.6,fl); melt(s); }`;
/* the same folds as clear glass: only outlines, fold lines and the motor strip stay. Two coloured lights run along it, as on the glass skin */
const GLASS_BRAIN = () => SIG() + HEAL + FIRES + `
void surface(inout Surface s,FIn f){
  float h=f.col.x,strip=f.col.y*step(0.,uSide+2.)*uStrip,nv=sat(dot(f.N,f.V)),hl=heal(f.P),dU=uDimU*(1.-.62*hl),live=1.-dU,mid=smoothstep(.12,.72,h),n=vnoise(f.L*90.);
  float ed=pow(1.-nv,2.1),line=1.-smoothstep(.06,.40,h),side=.5+.5*dot(f.N,normalize(vec3(.85,-.25,.15)));
  vec3 c=mix(mix(vec3(.10,.44,1.),vec3(.46,.22,1.),smoothstep(.15,.50,side+.2*(n-.5))),vec3(1.,.28,.66),smoothstep(.50,.88,side+.2*(n-.5))),up=mix(uUp,SICK*.8,dU*.9); c=mix(c,vec3(.12,.17,.40),dU*.80);
  float crest=smoothstep(.62,.95,h)*(1.-ed); vec3 lc=mix(vec3(1.,.36,.62),vec3(.50,.66,1.),smoothstep(.25,.80,side+.3*(n-.5))); float a=.030+.42*ed+.150*line+.035*crest+.16*strip*mid; vec3 g=(c*(.80*ed+.030)+mix(lc,vec3(.20,.26,.55),dU*.8)*(.30*line+.045*crest))*(1.-.45*dU)+up*strip*(.10+.30*mid)*(.35+.65*live)+vec3(1.,.50,.38)*hl*(.05+.20*ed);
  float fl=fires(f,mid,n,n-.5); a=mix(a,.62,fl); g=mix(g,mix(mix(AMBER,GOLD,.5)*1.5,HOT*2.6,smoothstep(.6,1.1,fl))*.62,fl);
  s.albedo=c*.10; s.rough=.22; s.spec=.9*live; s.sss=0.; s.trans=0.; s.rim=0.; a*=uGlass; s.alpha=a; s.emis=g*uGlass*uGlow/max(a,.004); }`;
const HULL_SURF = WINDOW + MELT + `void surface(inout Surface s,FIn f){ float nv=sat(dot(f.N,f.V)); s.albedo=mix(vec3(.10,.02,.22),vec3(.42,.06,.34),f.col.x); s.emis=mix(vec3(.030,.006,.085),vec3(.16,.018,.12),pow(nv,1.4))*(.7+.6*vnoise(f.L*60.)); s.spec=0.; s.ao=.8; s.emis=mix(s.emis,mix(vec3(.022,.020,.135),vec3(.085,.022,.215),nv*nv)*(.75+.5*f.col.x),uGlass); s.albedo*=1.-.94*uGlass; s.rim*=1.-uGlass; s.alpha*=window(f.P)*(1.-smoothstep(.25,.95,uGlass)); melt(s); }`;
const OPEN = `float opened(vec3 P){vec3 d=(P-uCell.xyz)*vec3(1.,.62,1.);return uCell.w*exp(-pow(dot(d,d)/.000196,2.));}
`;
const CORD_SURF = OPEN + WINDOW + VN4 + `
void surface(inout Surface s,FIn f){ float nv=sat(dot(f.N,f.V)),stem=f.col.y,near=1.-smoothstep(.4,1.2,f.z); vec4 A=vn4(vec3(f.uv.y*70.,f.L.y*95.,1.)); float st=A.x,fi=vnoise(vec3(f.uv.y*190.,f.L.y*110.,5.));
  float vl=abs(vnoise(f.L*vec3(210.,90.,210.))-.5),ves=(1.-smoothstep(.006,.03,vl))*near; s.N=bump(s.N,f.P,(st*.0002+fi*.0001)*near,1.);
  float ang=f.uv.y*6.2832,wv=.30*sin(f.L.y*210.+1.7*sin(f.L.y*83.))+.14*sin(f.L.y*530.),vb=1.-smoothstep(.05,.11,abs(ang-4.7124-wv)*smoothstep(0.,.02,1.665-f.L.y)),va=1.-smoothstep(.035,.08,abs(ang-1.5708-wv*.35)); ves=max(ves,max(vb,va)*(1.-stem)); s.N=bump(s.N,f.P,ves*.0005*near,.8);
  vec3 cord=mix(uPearl,uPearl*vec3(.80,.74,1.),st*.8),flesh=mix(uPink*.9,uCoral,.4+.4*st); s.albedo=mix(cord,flesh,stem)*(.45+.55*f.col.x); s.albedo=mix(s.albedo,vec3(.86,.08,.26),ves*.8); float solid=ves*.6; s.sssCol=mix(vec3(.62,.40,1.),vec3(1.,.25,.35),stem); s.ao=.5+.5*f.col.x;
  float ed=pow(1.-nv,1.7); s.alpha*=max(solid,min(1.,mix(uCordA,.94,ed)*mix(1.,1.18,stem)))*mix(1.,window(f.P),.6)*(1.-.90*opened(f.P)*(1.-ed*.55)); s.emis=s.albedo*.05*uGlow; }`;
const GREY_SURF = () => OPEN + SIG() + `void surface(inout Surface s,FIn f){ float n=vnoise(f.L*vec3(900.,500.,900.)),nv=sat(dot(f.N,f.V)),ed=pow(1.-nv,1.4); s.albedo=mix(uGrey*vec3(.60,.42,.70),uGrey*1.05,n*.6+.4*nv); s.N=bump(s.N,f.P,n*.00018,.7); s.emis=s.albedo*(.06+.16*ed)*uGlow; float d=distance(f.L,uHorn),r=uRelay.x*exp(-d*d/(.0058*.0058)); s.emis+=mix(uTip*1.1,GOLD*2.4,uRelay.y)*r; s.alpha*=mix(.34,.92,ed)*(1.-.80*opened(f.P)*(1.-.6*ed)); }`;
const BONE_SURF = WINDOW + `void surface(inout Surface s,FIn f){ float nv=sat(dot(normalize(f.N),f.V)),n=vnoise(f.L*230.),disc=f.col.x,ed=pow(1.-nv,1.8); s.albedo=mix(mix(uPearl,uPearl*vec3(.74,.70,1.05),n*.7),uDisc,disc); s.N=bump(s.N,f.P,n*.0006*(1.-disc),.6); s.emis=s.albedo*mix(.05,.16,disc)*(.4+.6*nv);
  s.alpha*=mix(.17+.10*n+.56*ed,.34+.4*ed,disc)*uBone*smoothstep(uClear.x,uClear.y,f.z)*window(f.P); s.rimCol=mix(s.rimCol,vec3(.78,.86,1.),.5); }`;
const GLOW_SURF = `void surface(inout Surface s,FIn f){ float nv=sat(dot(f.N,f.V)),q=1.-nv*nv,k=f.dat.y,e=mix(5.2,3.2,k),a=(exp(-q*e)-exp(-e))/(1.-exp(-e)); s.albedo=vec3(0);s.spec=0.;s.rim=0.;s.rough=1.; if(f.dat.z>.5){ float r=sqrt(q); a=exp(-pow(abs((r-.90)*13.),2.))+.10*smoothstep(.2,.9,r)*ramp(1.,.9,r); } s.emis=f.icol.rgb*(1.+2.2*exp(-q*26.)*f.dat.x); s.alpha=a*f.icol.a*(f.dat.w>0.?1.-smoothstep(.0045,.0095,f.dat.w/f.z):1.); }`;

// ---- 7 and 8. signal, lights, build --------------------------------------------------------------
/** Shader programs start first and compile side by side while the shapes are grown. */
export async function buildNerves(E, root) { const halves = await folded; return sideBySide(E, () => assemble(E, root, halves)); }
function assemble(E, root, halves) {
  const t0 = performance.now(), lap = []; let tl = t0; const mark = n => { const t = performance.now(); lap.push(`${n} ${(t - tl).toFixed(0)}`); tl = t; };
  // materials
  const u0 = { uSig: [-9, 0, .1], uGlow: 1 }, noHope = new Float32Array(20), up = rgb(C.upper), pearl = rgb('#cfe0ff'), bc = { uPink: rgb('#ff74a4'), uCoral: rgb('#ff8a7c'), uViolet: rgb('#2c0a58'), uVessel: rgb('#c4143c'), uUp: up };
  const mBrain = E.material({ name: 'brain', color: C.brain, sss: .85, sssColor: '#ff3f6a', trans: .35, rough: .3, spec: .80, rim: .40, rimPow: 2.8, rimColor: '#ffc4e6', surf: BRAIN_SURF(), uniforms: { ...bc, uGlow: 1, uFlash: [0, 0], uGlass: 0, uDimU: 0, uSide: 0, uStrip: 1, uFold: 1, uPulse: [0, 0, 0, 0], uHope: noHope } }), mGlassBrain = E.material({ name: 'brain-glass', blend: 'alpha', side: 'front', surf: GLASS_BRAIN(), uniforms: { uUp: up, uGlow: 1, uFlash: [0, 0], uGlass: 0, uDimU: 0, uSide: 0, uStrip: 1, uHope: noHope } }), mHull = E.material({ name: 'brain-inside', side: 'back', rough: 1, sss: 0, rim: 0, surf: HULL_SURF, uniforms: { uGlass: 0, uPulse: [0, 0, 0, 0] } });
  const mCord = E.material({ name: 'cord', blend: 'alpha', side: 'front', sss: .8, trans: .5, rough: .3, spec: .6, rim: .55, rimPow: 2.4, rimColor: '#bfe9ff', skin: true, surf: CORD_SURF, uniforms: { uPearl: pearl, uPink: bc.uPink, uCoral: bc.uCoral, uCordA: .26, uCell: [0, 0, 0, 0], uGlow: 1, uPulse: [0, 0, 0, 0] } }), mGrey = E.material({ name: 'grey', blend: 'alpha', side: 'front', sss: .7, sssColor: '#ff3d6a', rough: .6, rim: .3, rimColor: '#ffc0d8', skin: true, surf: GREY_SURF(), uniforms: { uGrey: rgb(C.greyMatter), uTip: rgb(C.nerveTip), uHorn: [0, 0, 0], uCell: [0, 0, 0, 0], uRelay: [0, 0], uGlow: 1 } });
  const mBone = E.material({ name: 'spine', blend: 'alpha', backfaces: false, sss: .5, sssColor: '#a9b8ff', rough: .25, spec: .7, rim: .30, rimPow: 2.2, rimColor: C.bone, skin: true, surf: BONE_SURF, uniforms: { uPearl: rgb('#f3e6ff'), uDisc: rgb('#5fb4ff'), uBone: 1, uClear: [.05, .22], uPulse: [0, 0, 0, 0] } });
  const mTract = E.material({ name: 'tract', sss: .7, sssColor: C.upperDeep, trans: .5, rough: .35, rim: .5, rimColor: '#ffd0e6', skin: true, vert: TRACT_VERT, surf: TRACT_SURF(), uniforms: { ...u0, uUp: up, uDimU: 0, uOpen: 0, uHush: 0, uHorn: [0, 0, 0], uPix: LOOK.minPixel, uHope: noHope } }), mFibre = E.material({ name: 'brain-fibres', sss: .7, sssColor: '#7a3cff', trans: .5, rough: .3, spec: .6, rim: .5, vert: FIBRE_VERT, surf: FIBRE_SURF(), uniforms: { uGlass: 0, uDimU: 0, uTraffic: .5, uPulse: [0, 0, 0, 0], uPix: LOOK.minPixel } }), mNerve = E.material({ name: 'nerve', sss: .6, sssColor: '#06a58f', trans: .5, rough: .3, spec: .6, rim: .5, rimPow: 2.4, rimColor: C.nerveTip, skin: true, vert: NERVE_VERT, surf: NERVE_SURF(), uniforms: { ...u0, uNerve: rgb('#12f2b8'), uDeep: rgb('#036a8c'), uTip: rgb(C.nerveTip), uSoft: rgb('#7f9cf5'), uFar: rgb('#2c5fc8'), uFocus: 0, uFront: 0, uCell: [0, 0, 0], uHope: noHope, uDim: new Float32Array(6), uScalp: 1, uOnly: 0, uCharge: 0, uHush: 0, uEnd: 1, uIdle: 0, uSpeech: 0, uPix: LOOK.minPixel } });
  const mGlow = E.material({ name: 'glow', blend: 'add', backfaces: false, surf: GLOW_SURF, ambient: 0 }), GN = 220, inst = { count: GN, pos: new Float32Array(GN * 4), rot: new Float32Array(GN * 4), col: new Float32Array(GN * 4), dat: new Float32Array(GN * 4), scl: new Float32Array(GN * 3).fill(1) }; for (let i = 0; i < GN; i++) inst.rot[i * 4 + 3] = 1;
  mark('start shaders');
  // geometry
  const S = icoLevels(7); mark('ico'); const [HL, HR] = halves || [1, 2].map(k => growHalf(k, S)); mark(halves ? 'folds (in 2 workers)' : 'folds'); const brainL = placeHemisphere(HL, 1), brainR = placeHemisphere(HR, -1), cereb = cerebellum(S); mark('cerebellum');
  const stem = sweep(1.720, 1.1225, 420, 40, cordShape), grey = sweep(1.628, 1.135, 200, WING.length * 2, wingShape); mark('cord');
  const V0 = vertebra(), bones = LEVELS.map(([n, y, k], i) => { const y1 = LEVELS[i + 1]?.[1] ?? y - .036, yc = (y + y1) / 2 + .004, up = LEVELS[Math.max(0, i - 1)][1], z = canalZ(yc), slope = Math.atan2(canalZ(up) - canalZ(y1), up - y1), q = [Math.sin(slope / 2), 0, 0, Math.cos(slope / 2)], neck = n[0] === 'C', s = [k * .001 * (neck ? .92 : 1), (up - y1) / 2 * .042 * (i ? 1 : 2), k * .001 * (neck ? .72 : .92)], m = mat4.trs([0, yc, z], q, s), g = { pos: new Float32Array(V0.pos.length), nrm: new Float32Array(V0.nrm.length), uv: V0.uv, col: new Float32Array(V0.pos.length / 3 * 4), idx: V0.idx, skI: new Float32Array(V0.pos.length / 3 * 4), skW: new Float32Array(V0.pos.length / 3 * 4) }, W = weigh([0, yc, z + .01]); for (let v = 0; v < V0.pos.length; v += 3) { g.pos.set(mat4.point(m, V0.pos.subarray(v, v + 3)), v); g.nrm.set(norm(mat4.dir(mat4.trs([0, 0, 0], q), [V0.nrm[v] / s[0], V0.nrm[v + 1] / s[1], V0.nrm[v + 2] / s[2]])), v); W.forEach(([b, w], u) => { g.skI[v / 3 * 4 + u] = b; g.skW[v / 3 * 4 + u] = w; }); } return g; }), D0 = ico(1, 3), discs = LEVELS.slice(1).map(([n, y, k]) => { const W = weigh([0, y, canalZ(y) + .01]), z = canalZ(y) + k * .027 * (n[0] === 'C' ? .72 : .92), n0 = D0.pos.length / 3, g = { pos: D0.pos.map((v, i) => i % 3 === 0 ? Math.sign(v) * Math.abs(v) ** .8 * k * .0168 * (n[0] === 'C' ? .92 : 1) : i % 3 === 1 ? y + .004 + v * .0036 * k : z + v * k * .0132 * (n[0] === 'C' ? .72 : .92)), nrm: D0.nrm.map((v, i) => i % 3 === 1 ? v * 2 : v), uv: D0.uv, col: new Float32Array(n0 * 4).fill(1), idx: D0.idx, skI: new Float32Array(n0 * 4), skW: new Float32Array(n0 * 4) }; for (let v = 0; v < n0; v++) W.forEach(([b, w], u) => { g.skI[v * 4 + u] = b; g.skW[v * 4 + u] = w; }); return g; }), SA = sacrum(), sacr = { pos: SA.pos.map((v, i) => v * .001 + [0, .955, -.068][i % 3]), nrm: SA.nrm, uv: SA.uv, col: new Float32Array(SA.pos.length / 3 * 4), idx: SA.idx, skI: new Float32Array(SA.pos.length / 3 * 4).fill(INDEX.pelvis), skW: new Float32Array(SA.pos.length / 3 * 4).map((_, i) => i % 4 ? 0 : 1) }, spine = merge([...bones, ...discs, sacr]); mark('spine');
  const NT = new Tubes(), TT = new Tubes(), rootsL = growRoots(NT, 1), rootsR = growRoots(NT, -1), arm = growArm(NT, -1, rootsR, true); growArm(NT, 1, rootsL, false); mark('arms'); for (const [s, r] of [[1, rootsL], [-1, rootsR]]) { growLeg(NT, s, r); growTrunk(NT, s, r); } mark('legs, trunk, face');
  const story = growTract(TT, { 1: HL.strip, [-1]: HR.strip }), horn = story.p[story.p.length - 1];
  let cell, plain, crowd; { // the story cell: body, forking dendrites, and pink endings with small knobs resting on it. Drawn far larger than life so the hand-over can be read
    const r = rng(97), g = GROUP.arm, V = LOOK.cell, c = horn, arms = [], put = (T, p, rad, o) => T.add(p, rad, p.map(() => o.s ?? 0), { col: [tag(o.g, o.w), r()], sides: o.sides || 7, fine: o.fine });
    const wavy = (a, d, L, n, amp) => { const q = r() * 40, c = [a]; for (let i = 1; i <= 4; i++) c.push(add(mad(a, d, L * i / 4), [0, 1, 2].map(k => amp * (i / 4) * noise3(q + k * 9, i * .62, k)))); const p = spline(c, L / n * .98).p; return p; };
    const F = new Field(); F.add(prim.ellipsoid(mul(c, 1000), [V * 920, V * 1280, V * 900]));                    // in millimetres
    for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283 + r.range(-.25, .25), up = r.range(-1, 1), d = norm([Math.cos(a), up * 1.25, Math.sin(a)]), L = V * r.range(2.4, 3.7), n = 40, p = wavy(mad(c, d, V * .55), d, L, n, V * 1.1), q = [0, 4, 8, 14].map(j => mul(p[j], 1000)); for (let j = 0; j < 3; j++) F.add(prim.cone(q[j], q[j + 1], V * 1000 * [.46, .35, .23][j], V * 1000 * [.35, .23, .08][j]), { k: V * 380 }); put(NT, p, p.map((_, j) => V * lerp(.34, .05, Math.pow(j / (p.length - 1), .6))), { g, w: 1, s: .001, fine: .12, sides: 14 }); arms.push(NT.list[NT.list.length - 1]);
      for (const h of [.40, .68]) { const b = p[Math.round(h * (p.length - 1))], e = norm(add(d, mul(r.dir(), .9))), k = wavy(b, e, L * r.range(.35, .55), 22, V * .5); put(NT, k, k.map((_, j) => V * lerp(h < .5 ? .13 : .085, .04, j / (k.length - 1))), { g, w: 1, s: .001, sides: 10, fine: .25 }); arms.push(NT.list[NT.list.length - 1]); } }
    { const a = arm.median.p, m = a.findIndex((_, i) => arm.median.s[i] > .017), ax = spline([mad(c, [-1, 0, .25], V * .6), add(c, [-V * 1.6, V * .20, V * .62]), mix3(add(c, [-V * 1.6, V * .20, V * .62]), a[m], .5), a[m], a[m + 6]], V * .3).p; NT.add(ax, ax.map((_, j) => V * lerp(.34, .24, smooth(0, .25, j / ax.length))), runLength(ax, .001), { col: [tag(g, 1), r()], sides: 10, fine: 0 }); F.add(prim.cone(mul(c, 1000), mul(add(c, [-V * 1.35, V * .16, V * .52]), 1000), V * 560, V * 260), { k: V * 300 }); }   // its axon joins the root
    { const o = mul(c, 1000), b = V * 3500, W = weigh(c), body = size => { const G = meshField(F, [sub(o, [b, b * 1.15, b]), add(o, [b, b * 1.15, b])], V * size, { slack: 1.6 }), n = G.pos.length / 3, cell = { pos: G.pos.map(v => v / 1000), nrm: G.nrm, uv: new Float32Array(n * 2), col: new Float32Array(n * 4), idx: G.idx, skI: new Float32Array(n * 4), skW: new Float32Array(n * 4) }; for (let v = 0; v < n; v++) { cell.uv[v * 2 + 1] = .25; cell.col.set([tag(g, 1), 0, .0030, -1], v * 4); W.forEach(([b, w], u) => { cell.skI[v * 4 + u] = b; cell.skW[v * 4 + u] = w; }); } return cell; }; cell = body(48); plain = body(95); }      // the story cell has a fine skin, its small neighbours a plain one
    // its neighbours in both front horns: the same kind of cell, smaller and turned, each with the arms of the story cell
    crowd = []; const q = rng(61), seat = [c]; for (let i = 0, n = 0; n < LOOK.neighbours && i < 400; i++) { const sd = n % 3 ? 1 : -1, y = q.range(1.466, 1.530), [cz, rx, rz] = cordAt(y), o = [sd * rx * q.range(.36, .56), y, cz + rz * q.range(.22, .46)], k = q.range(.36, .52); if (seat.some(e => dist(e, o) < V * (e === c ? 3.6 : 2.3))) continue; seat.push(o); n++;
      const yaw = q() * 6.283, tip = q.range(-.5, .5), M = mat4.trs(o, mat4Q(yaw, tip), [k, k, k]), T = p => mat4.point(M, sub(p, c)), tg = tag(sd < 0 ? GROUP.arm : GROUP.armL, .34), W = weigh(o), nv = plain.pos.length / 3, G = { ...plain, pos: new Float32Array(nv * 3), nrm: new Float32Array(nv * 3), col: new Float32Array(nv * 4), skI: new Float32Array(nv * 4), skW: new Float32Array(nv * 4) }, hue = q();
      for (let v = 0; v < nv; v++) { G.pos.set(T(plain.pos.subarray(v * 3, v * 3 + 3)), v * 3); G.nrm.set(norm(mat4.dir(M, plain.nrm.subarray(v * 3, v * 3 + 3))), v * 3); G.col.set([tg, 0, .0012, hue], v * 4); W.forEach(([b, w], u) => { G.skI[v * 4 + u] = b; G.skW[v * 4 + u] = w; }); } crowd.push(G);
      for (const a of arms) if (q() < .8) { const few = (_, i, l) => i % 2 === 0 || i === l.length - 1; NT.add(a.p.filter(few).map(T), a.r.filter(few).map(v => v * k), a.s.filter(few).map(() => 0), { col: [tg, hue], sides: 6, fine: a.fine }); } }
    const [hz, hx, hzr] = cordAt(c[1]); for (let i = 0; i < 13; i++) { const q = r.dir(), d = norm([q[0] - .35, q[1] * .8 + .35, q[2] - .55]), e = add(c, [d[0] * V * 1.05, d[1] * V * 1.45, d[2] * V * 1.05]), top = [-hx * .64 + r.range(-1, 1) * .0010, c[1] + V * r.range(5, 11), hz - hzr * .12 + r.range(-1, 1) * .0010], h = add(e, [d[0] * V * 1.1, V * r.range(1.3, 2.4), d[2] * V * 1.3]), p = spline([[top[0], top[1] + .010, top[2]], top, h, e], V * .45).p, n = p.length;   // they leave the crossed bundle at the side of the cord and rest on the cell with small knobs
      TT.add(p, p.map(() => V * .085), p.map((_, j) => lerp(.955, 1, j / (n - 1))), { col: [tag(0, .9), r()], sides: 6, fine: .2 }); const K = Array.from({ length: 15 }, (_, j) => Math.cos(Math.PI * j / 14)); TT.add(K.map(k => mad(e, d, V * (.05 + .185 * k))), K.map(k => V * .25 * Math.sqrt(Math.max(.004, 1 - k * k))), K.map(() => 1), { col: [tag(0, 1), r()], sides: 18, fine: 0 }); }
  }
  // vessels on each hemisphere and the white matter inside it, as tubes that move with the head
  const VT = new Tubes(), WT = new Tubes(); for (const [side, H, sd] of [[1, HL, 1], [-1, HR, 2]]) { const X = p => { const q = mm(p); return [q[0] * side, q[1], q[2]]; }, r = rng(sd * 7 + 1);
    for (const v of H.vessels) VT.add(v.p.map(X), v.r.map(k => k * K), v.p.map((_, i) => i / v.p.length), { col: [v.vein ? 3.5 : 4.5, r()], sides: v.r[0] > .5 ? 8 : 5, fine: 0 });
    for (const w of H.white) { const p = spline(w.p, 4.2).p, n = p.length - 1; WT.add(p.map((q, i) => X([q[0] + 1.1 * noise3(q[0] * .09, q[1] * .09, q[2] * .09), q[1] + 1.1 * noise3(q[0] * .09 + 7, q[1] * .09, q[2] * .09), q[2]])), p.map((_, i) => LOOK.whiteRadius * (.7 + .5 * Math.sin(Math.PI * i / n))), p.map((_, i) => i / n), { col: [w.kind + .5, clamp(w.hue + r.range(-.08, .08))], sides: 4, fine: 0 }); } }
  const vesselG = VT.build(false), whiteG = WT.build(false); mark('vessels, white matter');
  const nerveG = merge([NT.build(), cell, ...crowd]), tractG = TT.build(); mark('tubes');
  const at = o => ({ parent: root, ...o }), rigid = [E.mesh(brainL, mBrain, at({ uniforms: { uSide: 1 }, shadow: false })), E.mesh(brainR, mBrain, at({ uniforms: { uSide: -1 }, shadow: false })), E.mesh(cereb, mBrain, at({ uniforms: { uSide: -3, uStrip: 0, uFold: 0 } }))], vessels = E.mesh(vesselG, mFibre, at({ shadow: false })), white = E.mesh(whiteG, mFibre, at({ shadow: false })), coarse = [brainL, brainR].map(g => { const f = S.F[6].slice(); if (g === brainR) for (let i = 0; i < f.length; i += 3) { const t = f[i + 1]; f[i + 1] = f[i + 2]; f[i + 2] = t; } const n = S.N[6]; return { pos: g.pos.slice(0, n * 3), nrm: g.nrm.slice(0, n * 3), uv: g.uv.slice(0, n * 2), col: g.col.slice(0, n * 4), idx: f }; }), hull = coarse.map(g => E.mesh(g, mHull, at({ shadow: true }))), clear = [...coarse, cereb].map((g, i) => E.mesh(g, mGlassBrain, at({ order: 2, center: [0, 1.70, 0], uniforms: i < 2 ? { uSide: i ? -1 : 1 } : { uSide: -3, uStrip: 0 } })));      // coarse: a quarter of the triangles, plenty for the inside and for glass
  const mCordMesh = E.mesh(stem, mCord, at({ order: .6, center: [0, 1.5, -.045] })), mGreyMesh = E.mesh(grey, mGrey, at({ order: .4, center: [0, 1.5, -.045], uniforms: { uHorn: horn } })), tract = E.mesh(tractG, mTract, at({ shadow: false, uniforms: { uHorn: horn } })), nerve = E.mesh(nerveG, mNerve, at()), bone = E.mesh(spine, mBone, at({ order: 1, center: [0, 1.4, -.05] })), glow = E.mesh(ico(1, 3), mGlow, at({ instances: inst, order: 6 })); glow.parent = null;
  const DN = 150, dustI = { count: DN, pos: new Float32Array(DN * 4), rot: inst.rot.slice(0, DN * 4), col: new Float32Array(DN * 4), dat: new Float32Array(DN * 4), scl: new Float32Array(DN * 3).fill(1) }, dust = E.mesh(ico(1, 2), mGlow, at({ instances: dustI, order: 5 })), DR = rng(83), GRAIN = Array.from({ length: DN }, () => [DR(), DR(), DR(), DR(), DR.dir()]); dust.parent = null;
  const nodes = [...hull, ...rigid, ...clear, vessels, white, mGreyMesh, mCordMesh, tract, nerve, bone, glow, dust], skinned = [mGreyMesh, mCordMesh, tract, nerve, bone]; mark('upload');

  // routes of the message, as tables of rest points with their skin weights
  const table = (p, s) => ({ p, s, w: p.map(weigh), n: p.length }), upR = table(story.p, story.s), lowP = [], lowS = []; arm.route.forEach(b => { const j0 = lowP.length ? lowS[lowS.length - 1] : -1; b.p.forEach((q, i) => { if (b.s[i] > j0 + .0005) { lowP.push(q); lowS.push(b.s[i]); } }); }); const loR = table(lowP, lowS), END = lowS[lowS.length - 1];
  const on = (T, s, skin) => { let a = 0, b = T.n - 1; while (b - a > 1) { const m = (a + b) >> 1; T.s[m] <= s ? a = m : b = m; } const f = clamp((s - T.s[a]) / (T.s[b] - T.s[a] || 1e-9)), A = skinPoint(T.p[a], skin, T.w[a]), Q = skinPoint(T.p[b], skin, T.w[b]); return mix3(A, Q, f); };
  let R = solve({}); const upper = u => on(upR, clamp(u), R.skin), lower = u => on(loR, clamp(u) * END, R.skin), rest = (p, w = weigh(p)) => () => skinPoint(p, R.skin, w);
  // "a way in": five places. brain, cord, arm nerve, junctions in the forearm, hand muscle
  const wristP = armPoint(-1), HOPE = [mm([43, 46, -6]), [horn[0], horn[1] - .004, horn[2]], wristP([.17, .030, .008]), wristP([.375, .006, .016]), wristP([WRIST + .046, .008, .006])].map(p => rest(p)), rs = rng(71), SPARK = Array.from({ length: 150 }, (_, i) => ({ u: rs(), d: rs.dir(), k: rs(), up: i % 2 })), hopeC = rgb(LOOK.hope), haloC = rgb(LOOK.hopeHalo), ringC = rgb(LOOK.ring), gold = rgb(C.signal), hot = rgb(C.signalHot), teal = rgb(C.nerveTip);
  const STRIP = Array.from({ length: 46 }, () => { const u = clamp(.46 + (rs() - .5) * .8 * Math.sqrt(rs())), q = HL.strip[Math.floor(u * (HL.strip.length - 1))], n = norm(sub(q, CORE)); return { p: mm(add(q, [rs() * 4 - 2, 0, rs() * 6 - 3])), w: weigh(mm(q)), d: norm(add(n, mul(rs.dir(), .8))), u: rs(), k: Math.abs(u - .46) * 2 + rs() * .5 }; });      // sparks that jump off the strip when it fires
  const mouth = rest([0, 1.622, .056]), throat = rest([0, 1.545, .026]), strip = rest(mm([39, 51.5, -7])), info = `nerves ${(nerveG.idx.length / 3000).toFixed(0)}k tris in ${NT.list.length} branches, tract ${(tractG.idx.length / 3000).toFixed(0)}k, brain ${(brainL.idx.length * 2 / 3000 + cereb.idx.length / 3000).toFixed(0)}k, spine ${(spine.idx.length / 3000).toFixed(0)}k`; console.log(`nervous system: ${info}, cell ${(cell.idx.length / 3000).toFixed(1)}k. Build ms: ${lap.join(', ')}. Arm route ${END.toFixed(3)} m`);

  /** Tip the head forwards by `a` radians (neck takes a third). Works on this frame's skin matrices, which every body mesh shares. */
  const bowHead = (rig, a) => { const M = b => rig.skin.subarray(INDEX[b] * 16, INDEX[b] * 16 + 16), turn = (b, j, k) => { const m = M(b), c = mat4.point(M(j), joint(j)), ax = norm(mat4.dir(M('chest'), [1, 0, 0])), q = [...mul(ax, Math.sin(k / 2)), Math.cos(k / 2)]; m.set(mat4.mul(mat4.trs(c, q), mat4.mul(mat4.trs(mul(c, -1), [0, 0, 0, 1]), m))); }; turn('head', 'neck', a / 3); turn('neck', 'neck', a / 3); turn('head', 'head', a * 2 / 3); };
  // the story arm: the muscles and bones of form.js once more, but only their triangles in the right forearm and hand. Made when a shot first asks for them (storyArm)
  const FLESH = new Set(['muscle', 'bone hints', 'deep flesh']), twins = new Map(), shoulder = joint('uarmL');
  const armOnly = (m, scene) => { const g = m.geo, nv = g.pos.length / 3, keep = new Int32Array(nv).fill(-1), inArm = new Uint8Array(nv), idx = []; let n = 0; const from = [];
    for (let v = 0; v < nv; v++) { const x = -g.pos[v * 3], d = sub([x, g.pos[v * 3 + 1], g.pos[v * 3 + 2]], shoulder), a = dot(d, HAND_DIR); inArm[v] = x > 0 && a > .19 && Math.hypot(...mad(d, HAND_DIR, -a)) < .13 ? 1 : 0; }
    for (let i = 0; i < g.idx.length; i += 3) { const T = [g.idx[i], g.idx[i + 1], g.idx[i + 2]]; if (T.every(v => inArm[v])) for (const v of T) { if (keep[v] < 0) { keep[v] = n++; from.push(v); } idx.push(keep[v]); } }
    const part = { idx: new Uint32Array(idx) }; for (const k of ['pos', 'nrm', 'uv', 'col', 'skI', 'skW']) if (g[k]) { const w = g[k].length / nv, q = part[k] = new g[k].constructor(n * w); for (let i = 0; i < n; i++) for (let j = 0; j < w; j++) q[i * w + j] = g[k][from[i] * w + j]; }
    const t = E.mesh(part, m.mat, { parent: m.parent }); scene.add(t); twins.set(m, t); return t; };
  const api = {
    nodes,
    /** Body parameters plus optional extras: hopeSize (bigger warm lights for wide shots), bow (head tipped forwards, radians), brainGlass 0..1 (see-through brain; default follows the pulse), bone 0..1 (spine visibility), strip 0..1 (motor strip tint), glow (self-light), focus 0..1 (all nerves but the story route step back), front (metres: those that lie nearer to the camera than this fade out), open 0..1 (the cord opens around the story cell), hush 0..1 (the pink path and every teal cell and root but the story cell with its own cable step back into the dark, healthy but unlit), showLight 0..1 (the white matter clears a little between the camera and the message, so its light is seen on its way through the brain), storyArm 0 or 1 (muscles and bones show only in the right forearm and hand, while the rest of the body stays glass), mend 0..1 (all quiet parts regain a little colour together), rings 0..1 (the five "way in" places as calm standing rings that neither light nor warm the nerves, instead of glowing lights), ringKey {p: place, r: radius, a: strength} (one more ring of the same kind at any place, for a key beside words), speech 0..1 (the nerves of face and throat glow softly), armNerves 0..1 (only the nerves of the right forearm and hand stay, for close-ups; default 0), scalp 0..1 (nerves that would cross in front of the brain; default: mostly gone while the brain is glass), halo and tail (size of the light around the message and length of its tail, both small for close-ups), dust (see below), clear:[near, far] (spine fades close to the camera). */
    update(t, p, rig, scene) {
      R = rig; for (const t of twins.values()) t.visible = false;
      if (p.storyArm > .5) for (const m of [...scene.nodes]) if (FLESH.has(m.mat?.name) && ![...twins.values()].includes(m)) { if (m.visible) { const t = twins.get(m) || armOnly(m, scene); t.visible = true; t.bones = m.bones; t.set({ ...m.u, uOnly: 1 }); } m.visible = false; }      // form.js has just set its own values for this frame
      if (p.bow) bowHead(rig, p.bow); const vis = clamp(p.nerve), show = vis > .003; const alone = clamp(p.armNerves ?? 0); for (const m of nodes) { const k = m === nerve || m === glow || m === dust ? vis : vis * (1 - alone); m.visible = show && k > .003; m.fade = k; } const pts = (scene.env.points || []).filter(q => !q.fromNerves); scene.env.points = pts; if (!show) return;
      const head = mat4.mul(mat4.id(), rig.skin.subarray(INDEX.head * 16, INDEX.head * 16 + 16)); for (const m of [...rigid, ...clear, ...hull, vessels, white]) m.matrix = head; for (const m of skinned) m.bones = rig.skin;
      const mend = 1 - .55 * clamp(p.mend ?? 0), dU = clamp(p.dimUpper) * mend, ampU = gate(p.upper, -.004, .004, 1.0, 1.10) * (p.upper < -.004 ? 0 : 1) * (1 - .96 * dU * dU), ampL = gate(p.lower, -.004, .006, 1.0, 1.12), flash = p.upper > -.10 && p.upper < 1.05 ? smooth(-.10, -.01, p.upper) * Math.exp(-Math.max(0, p.upper) * 5) * (1 - dU) : 0, glowK = p.glow ?? 1;
      const glass = p.brainGlass ?? smooth(-.02, .10, p.upper) * (1 - smooth(1.0, 1.3, p.upper)) * .85, dO = i => smooth(i * .16, i * .16 + .5, clamp(p.dimOther)), dims = new Float32Array([clamp(p.dimArm), dO(0), dO(1), dO(3), dO(2), 0].map(v => v * mend));
      const relay = gate(p.upper, .93, 1.0, 1.02, 1.12) * .55 + (p.lower > -.1 && p.lower < .3 ? smooth(-.02, .01, p.lower) * Math.exp(-Math.max(0, p.lower) * 14) * 1.3 : 0), relayGold = smooth(-.02, .01, p.lower);
      const body = alone < .997; white.visible = body && glass > .02; vessels.visible = body && glass < .985; for (const m of rigid) m.visible = body && glass < .985; for (const m of clear) m.visible = body && glass > .015; for (const m of hull) { m.set({ uGlass: glass }); m.visible = body && glass < .95; } for (const m of [white, vessels]) m.set({ uGlass: glass, uDimU: dU, uTraffic: .35 + .65 * p.idle });
      const hp = clamp(p.hope), rk = clamp(p.rings ?? 0), hopeAt = i => smooth(i * .17, i * .17 + .30, hp), heal = new Float32Array(20); if (hp > 0) HOPE.forEach((f, i) => heal.set([...f(), hopeAt(i) * (1 - rk)], i * 4)); for (const m of [...rigid, ...clear, tract, nerve]) m.set({ uHope: heal });
      nerve.set({ uOnly: alone, uFocus: clamp(p.focus ?? 0), uFront: p.front ?? 0, uScalp: p.scalp ?? lerp(1, .12, glass), uCharge: p.lower < 0 ? smooth(1.0, 1.075, p.upper) : 0, uHush: smooth(.35, 1, p.hush ?? 0), uSpeech: clamp(p.speech ?? 0) }); tract.set({ uOpen: clamp(p.open ?? 0), uHush: clamp(p.hush ?? 0) }); { const c = [...skinPoint(horn, R.skin, upR.w[upR.n - 1]), clamp(p.open ?? 0)]; mCordMesh.set({ uCell: c }); mGreyMesh.set({ uCell: c }); nerve.set({ uCell: c.slice(0, 3) }); } const hs0 = p.halo ?? 1;
      for (const m of [...rigid, ...clear]) m.set({ uFlash: [flash, smooth(-.09, .05, p.upper)], uGlass: glass, uDimU: dU, uGlow: glowK, uStrip: m === rigid[2] || m === clear[2] ? 0 : p.strip ?? 1 }); 
      tract.set({ uSig: [clamp(p.upper, -1, 1.0), ampU, LOOK.tailUpper * (p.tail ?? 1)], uDimU: dU, uGlow: glowK }); nerve.set({ uSig: [clamp(p.lower, -1, 1) * END, ampL, LOOK.tailLower * (p.tail ?? 1)], uDim: dims, uEnd: END, uIdle: p.idle, uGlow: glowK }); mGreyMesh.set({ uRelay: [relay, relayGold], uGlow: glowK }); mCordMesh.set({ uGlow: glowK }); const at = ampL > .002 ? lower(p.lower) : upper(clamp(p.upper)), eye = [...at, Math.max(ampU, ampL)]; for (const m of [...rigid, ...hull, mCordMesh, bone]) m.set({ uPulse: eye }); white.set({ uPulse: [...at, eye[3] * clamp(p.showLight ?? 0)] }); bone.set({ uBone: p.bone ?? 1, uClear: p.clear || [.05, .22] });
      // lights and halos
      let n = 0; const put = (q, r, c, a, core = 1, wide = 0, ring = 0) => { if (n >= GN || a < .002) return; inst.pos.set([q[0], q[1], q[2], r], n * 4); inst.col.set([c[0], c[1], c[2], a * vis], n * 4); inst.dat.set([core, wide, ring, core > 2 ? r : 0], n * 4); n++; }, lamp = (pos, color, power, radius) => { if (power > .01) pts.push({ pos, color, power: power * vis, radius, fromNerves: true }); };
      const beat = 1 + .10 * Math.sin(t * 9.1) + .06 * Math.sin(t * 15.7);
      if (ampU > .002) { const q = upper(p.upper); put(q, .020 * beat * hs0, mix3(gold, hot, .12), .85 * ampU, 1.5); put(q, .056 * hs0, gold, .24 * ampU, 0, 1); lamp(q, C.signal, 5.5 * ampU * beat * hs0, .15 * (.35 + .65 * hs0)); }
      if (ampL > .002) { const q = lower(p.lower); put(q, .018 * beat * hs0, mix3(gold, hot, .12), .85 * ampL, 1.5); put(q, .052 * hs0, gold, .24 * ampL, 0, 1); lamp(q, C.signal, 5.0 * ampL * beat * hs0, .15 * (.35 + .65 * hs0)); }
      if (flash > .01) { const q = strip(); put(q, .030, gold, .55 * flash, .8, .3); put(q, .075, mix3(gold, [1, .3, .05], .5), .20 * flash, 0, 1); lamp(mad(q, norm(sub(q, [0, 1.70, 0])), .03), C.signal, 4.0 * flash, .12);
        for (const s of STRIP) { const age = clamp((p.upper + .10 - s.k * .06) / .24); if (age <= 0 || age >= 1) continue; const g = skinPoint(s.p, R.skin, s.w), e = mad(g, s.d, .002 + .030 * Math.sqrt(age) * (.3 + s.u)); put(e, (.0008 + .0014 * s.u) * (1 - .5 * age), mix3(gold, hot, s.u), (1 - age) * 1.4, 2.5); } }
      if (relay > .01) { const q = skinPoint(horn, R.skin, upR.w[upR.n - 1]), c = mix3(teal, gold, relayGold); put(q, .013 * (.5 + .5 * hs0), c, .16 * relay * (.5 + .5 * hs0), .3); lamp(q, c, 1.3 * relay * (.2 + .8 * hs0), .08); }
      for (const s of SPARK) { const T = s.up ? p.upper : p.lower, amp = s.up ? ampU : ampL, age = T - s.u; if (amp < .01 || age < 0 || age > .22) continue; const k = age / .22, q = mad((s.up ? upper : lower)(s.u), s.d, .004 + .020 * Math.sqrt(k) * (.4 + s.k)); put(q, (.0009 + .0011 * s.k) * (.4 + .6 * hs0), mix3(gold, hot, s.k), (1 - k) * (1 - k) * .9 * amp, 2.5); }
      if (hp > 0 && rk > 0) HOPE.forEach((f, i) => { const a = hopeAt(i) * rk, q = f(), r = (p.hopeSize ?? 1) * .034 * (1 + .30 * (1 - hopeAt(i))); put(q, r, ringC, 1.5 * a, 0, 0, 1); put(q, r * .985, ringC, 1.1 * a, 0, 0, 1); });      // standing rings: they open once and then keep still
      if (p.ringKey?.a > .002) { const { p: q, r, a } = p.ringKey; put(q, r, ringC, 1.5 * a, 0, 0, 1); put(q, r * .985, ringC, 1.1 * a, 0, 0, 1); }
      if (p.speech > 0) { put(mouth(), .062, teal, .40 * p.speech, 0, 1); put(throat(), .050, teal, .28 * p.speech, 0, 1); }
      if (hp > 0 && rk < 1) HOPE.forEach((f, i) => { const a = hopeAt(i) * (1 - rk); if (a < .002) return; const q = f(), hs = p.hopeSize ?? 1, br = hs * (1 + .10 * Math.sin(t * 1.7 + i * 1.3)), open = .6 + .4 * a + .35 * Math.sin(Math.PI * a); put(q, .020 * open * br, hopeC, 1.0 * a, 3.2); put(q, .046 * open * br, haloC, .42 * a, .4, .4); put(q, .105 * open * br, haloC, .20 * a, 0, 1);
        for (const k of [0, .5]) { const u = (t * .22 + i * .37 + k) % 1; put(q, hs * lerp(.016, .078, Math.sqrt(u)), haloC, .30 * a * smooth(0, .15, u) * (1 - u) * (1 - u), 0, 0, 1); }                                          // ripples of light
        for (let j = 0; j < 9; j++) { const S0 = SPARK[(i * 17 + j * 5) % 150], u = (t * (.10 + .08 * S0.k) + S0.u) % 1, g = mad(q, [S0.d[0], Math.abs(S0.d[1]) * .6 + .5 * u, S0.d[2]], hs * (.010 + .040 * u)); put(g, hs * .0013 * (.5 + S0.k), mix3(hopeC, hot, S0.k), .9 * a * Math.sin(Math.PI * u), 2); }      // and motes that rise from it
        lamp(q, LOOK.hope, 2.4 * a, .20); });
      inst.count = n; glow.visible = n > 0; if (n) glow.stream(inst);
      // floating dust around the subject: fixed in space, so it slides past when the camera moves. p.dust = { c: centre, r: reach, size: radius, a: strength, colors: [linear rgb, ..] }
      const D = p.dust; dust.visible = !!D && D.a > .002; if (dust.visible) { const L = D.r * 2; GRAIN.forEach(([x, y, z, k, d], i) => { let near = 1; for (let j = 0; j < 3; j++) { const v = [x, y, z][j] * L + (d[j] * .5 + (j === 1 ? .35 : 0)) * D.r * .02 * t, q = v - L * Math.floor((v - D.c[j]) / L + .5); dustI.pos[i * 4 + j] = q; near *= 1 - smooth(.70, 1, Math.abs(q - D.c[j]) / D.r); } const c = D.colors[i % D.colors.length], big = k > .93 ? 2.6 : 1; dustI.pos[i * 4 + 3] = D.size * (.45 + k) * big; dustI.col.set([c[0], c[1], c[2], D.a * near * vis * (.55 + .45 * Math.sin(t * (.5 + k) + k * 40)) / big], i * 4); dustI.dat.set([1.2, 0, 0, 0], i * 4); }); dust.stream(dustI); }
    },
    anchors: () => ({
      motorStrip: strip, tractMark: rest([.0065, 1.628, -.0215]), brainstem: rest([0, 1.655, -.012]), crossing: rest([0, 1.642, -.0165]), capsule: rest(mm([17, -9, -5])), neckCord: rest([0, 1.497, cordAt(1.497)[0]]), horn: () => skinPoint(horn, R.skin, upR.w[upR.n - 1]), plexus: rest([-.110, 1.452, -.012]), armNerve: rest(armPoint(-1)([.17, .030, .008])), forearmNerve: rest(armPoint(-1)([.43, .0085, .009])), handEnd: () => lower(1), handNerve: rest(armPoint(-1)([WRIST + .02, .0075, .004])),
      ahead: q => { const u = q?.upper ?? 0; return upper(clamp(u + lerp(.035, .010, smooth(.60, .74, u)))); },      // on the upper motor neuron, a little ahead of the light; closer once the camera comes near
      pulse: q => q && q.lower > -.02 && q.lower <= 1.2 ? lower(q.lower) : q && q.upper > -.02 ? upper(q.upper) : rest([0, 1.497, cordAt(1.497)[0]])(),
      hope1: HOPE[0], hope2: HOPE[1], hope3: HOPE[2], hope4: HOPE[3], hope5: HOPE[4],
    }),
    /** World point of the message for any position, for cameras. Valid after update(). */
    upperAt: u => upper(u), lowerAt: u => lower(u),
  };
  return api;
}

// ---- for the interactive atlas -------------------------------------------------------------------
/** state 0..5, continuous: 0 healthy, 1 cells under stress, 2 junctions unstable, 3 axons failing, 4 neighbours help, 5 neurons lost. An illustration, not clinical stages. */
export const atlas = {
  title: 'The nervous system',
  info: [
    { anchor: 'motorStrip', title: 'Motor cortex', normal: 'Many upper motor neurons start here, on a strip of folded surface. Each part of the strip looks after a part of the body.', als: 'In most people with ALS these cells are affected too. That can make movements stiff and slow.' },
    { anchor: 'crossing', title: 'The crossing', normal: 'Low in the brainstem most of these fibres swap sides, so the left brain moves the right hand. The rest run on, and many of those cross further down.', als: 'The crossing itself is not the target. The long fibres that pass through it can thin out over time.' },
    { anchor: 'neckCord', title: 'Spinal cord, neck', normal: 'Here the message passes to a second nerve cell. Lower motor neurons for the arm sit in the front of the grey matter.', als: 'Lower motor neurons can come under stress and be lost. Which part of the cord is affected first differs from person to person.' },
    { anchor: 'plexus', title: 'Arm plexus', normal: 'Five roots from the neck and upper chest mix and regroup here before they become the big nerves of the arm.', als: 'The bundle holds many kinds of fibres. The motor ones may thin, while those for touch are mostly spared.' },
    { anchor: 'forearmNerve', title: 'Median nerve', normal: 'One of three main nerves of the forearm. It carries orders to the muscles and feelings back from the fingers.', als: 'As motor fibres withdraw, the muscles they fed get fewer orders. Neighbouring fibres can grow new branches and help for a time.' },
    { anchor: 'handNerve', title: 'Nerves of the hand', normal: 'Fine branches reach the small muscles that pinch, grip and spread the fingers.', als: 'Weakness often starts in one place, such as a hand, a foot, or the voice, and then spreads.' },
  ],
  params(state, t) {
    const s = clamp(state, 0, 5), run = (t % 6.4) / 2.6, far = 1 - .75 * smooth(2, 4.6, s), hope = 0;                         // one message every 6.4 seconds
    return { world: { ...WORLD.path, aoRadius: .03, fogStart: 5, fogDensity: .05 }, skin: 0, shell: .7, nerve: 1, raise: 1, idle: .5 * (1 - s / 6), upper: run < 1.15 ? run : -1, lower: run > 1.1 && run < 2.3 && far > .3 ? run - 1.15 : -1, dimArm: .10 * smooth(.3, 1.2, s) + .22 * smooth(1.5, 2.4, s) + .38 * smooth(2.4, 3.4, s) - .16 * gate(s, 3.4, 4, 4.2, 4.8) + .26 * smooth(4.2, 5, s), dimOther: .55 * smooth(2.8, 5, s), dimUpper: .65 * smooth(2.2, 5, s), atrophy: .8 * smooth(2.6, 5, s), hope };
  },
};
