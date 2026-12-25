// Neuron scene: where everything is. All sizes in scene units; 1 unit is about 20 micrometres, the cell body is about 3 units long.
// Change numbers here to reshape the cell. Everything else (membrane, synapses, organelles, cameras) follows.
import { rng, norm, mad, mul, add, sub, cross, dot, len, dist, quat, lerp, clamp, noise3, curve } from '../../../engine/math.js';
import { prim } from '../../../engine/sdf.js';

export const DIM = {
  body: [1.52, 1.16, 1.1],            // radii of the cell body
  nucleus: { c: [-0.16, 0.06, 0.08], r: 0.62 }, nucleolus: { c: [-0.04, 0.14, 0.27], r: 0.17 },
  window: [0.2, 0.12, 0.97], windowCos: [0.62, 0.9],      // direction the membrane opens towards, and cosines of the soft edge (outer, inner)
  axonLength: 60, hillockAt: 1.15, aisEnd: 6.4, myelinStart: 7.1, myelinLen: 4.6, nodeGap: 0.34, myelinR: 0.36,
  clump: [0.56, -0.44, 0.62],          // the main clump, in the cytoplasm between nucleus and window
};
export const WIN = norm(DIM.window);

/** The cell body: a few melted ellipsoids, so the outline is never a plain ball. */
export const bodyBlobs = [
  { c: [0, 0, 0], r: DIM.body, k: 0.4 }, { c: [-0.55, 0.22, 0.05], r: [0.98, 0.98, 0.92], k: 0.4 }, { c: [0.55, -0.2, 0.0], r: [0.92, 0.82, 0.86], k: 0.4 }, { c: [0.05, 0.42, -0.25], r: [0.95, 0.82, 0.8], k: 0.4 },
].map(b => ({ c: b.c, R: Math.max(...b.r), k: b.k, f: prim.ellipsoid(b.c, b.r) }));
export const bodyDist = p => Math.min(...bodyBlobs.map(b => b.f(...p)));

/** The axon: leaves at +x, dips a little, then runs level. */
export const axonCurve = curve([[0.55, -0.1, 0], [1.3, -0.2, 0.02], [2.4, -0.36, 0.06], [4.2, -0.46, 0.16], [6.4, -0.36, 0.2], [9, -0.22, 0.08], [12, -0.3, -0.12], [15.5, -0.5, -0.1], [19, -0.55, 0.1], [24, -0.3, 0.2], [29, -0.5, -0.1], [36, -0.4, -0.4], [46, -0.7, 0.3], [DIM.axonLength, -0.2, -0.6]]);
/** Point on the axon at x (its s value is measured the same way in the mesh). */
export const axonAt = x => axonCurve.at(clamp((x - 0.55) / (DIM.axonLength - 0.55)));
export const axonS = x => clamp((x - 0.55) / (DIM.axonLength - 0.55)) * axonCurve.length;

/** Main dendrites: direction, radius of the stem, reach (scales all branch lengths). Composition is judged from the front (+z). */
const MAIN = [
  { d: [-1.0, 0.34, 0.1], r: 0.42, k: 1.2 }, { d: [-0.6, 0.82, -0.12], r: 0.34, k: 1.1 }, { d: [0.06, 1.0, -0.3], r: 0.29, k: 1.0 }, { d: [0.7, 0.74, 0.05], r: 0.34, k: 1.08 }, { d: [0.5, 0.25, -0.95], r: 0.27, k: 0.95 },
  { d: [-0.94, -0.34, -0.22], r: 0.34, k: 1.1 }, { d: [-0.46, -0.88, 0.12], r: 0.36, k: 1.05 }, { d: [0.44, -0.88, -0.22], r: 0.3, k: 1.0 }, { d: [-0.5, 0.02, -1.0], r: 0.26, k: 0.95 }, { d: [-0.72, -0.5, 0.66], r: 0.25, k: 0.9 },
];
const STEP = 0.2, TIP = 0.0105, FLARE = 1.9;   // point spacing, thinnest twig, how wide a stem opens where it leaves the body
export const THIN = 0.075;                     // branches thinner than this are drawn as smooth tubes, thicker ones belong to the one blended skin

/** Grow the dendrite tree. Binary branching: path bit k of `code` says which side was taken at fork k, so a spark can follow one path from tip to body. */
export function growDendrites(seed = 8) {
  const out = [], R = rng(seed);
  // steer away from the camera's way in (the window) and from the axon's corridor
  const steer = p => { let v = [0, 0, 0]; const L = len(p); if (L > 1.7) { const c = dot(p, WIN) / L; if (c > 0.36) { const a = mad(p, WIN, -dot(p, WIN)); v = mad(v, norm(a), (c - 0.36) * 1.5); } } if (p[0] > 1.2) { const y = p[1] + 0.35, z = p[2], q = Math.hypot(y, z); if (q < 2.1) v = mad(v, [0, y / (q || 1), (z - 0.4) / (q || 1)], (2.1 - q) * 0.35); } if (L > 8) v = mad(v, mul(p, -1 / L), (L - 8) * 0.1); return v; };
  const grow = (tree, p, d, r0, s0, depth, code, k) => {
    const L = k * [1.45, 1.3, 1.45, 1.55, 1.5, 1.3][depth] * R.range(0.78, 1.22) + (depth ? 0 : 1.0), n = Math.max(5, Math.round(L / STEP)), last = depth >= 5 || r0 < 0.03, r1 = last ? TIP : r0 * (depth ? 0.8 : 0.72), sd = R() * 90, wild = 0.2 + 0.05 * depth;
    const pts = [p], r = [r0 * (depth ? 1 : FLARE)], s = [s0]; let q = p, dir = d;
    for (let i = 1; i <= n; i++) {
      const u = i / n, f = 0.85 + 0.12 * depth, w = [noise3(q[0] * f + sd, q[1] * f, q[2] * f), noise3(q[0] * f, q[1] * f + sd, q[2] * f + 31), noise3(q[0] * f + 57, q[1] * f, q[2] * f + sd)];
      dir = norm(add(mad(mad(dir, w, wild), norm(q), 0.05), mul(steer(q), 0.5))); q = mad(q, dir, L / n); pts.push(q);
      const base = depth ? lerp(r0, r1, u) : lerp(r0 * FLARE, r1, 1 - Math.pow(1 - u, 2.7)); r.push(Math.max(TIP, base * (1 + (0.09 + 0.04 * depth) * noise3(sd + i * 0.6, depth, 3)))); s.push(s0 + L * u);
    }
    out.push({ pts, r, s, tree, code, depth, kind: 1, seed: R(), tip: last });
    if (last) return;
    const ax0 = norm(cross(dir, R.dir())), axis = norm(mad([0, 0, 1], ax0, 0.95)), ratio = R.range(0.5, 1), c = Math.pow(1 + Math.pow(ratio, 1.5), -2 / 3), sp = R.range(0.5, 0.86), g = [c, c * ratio];
    [0, 1].forEach(side => { const a = (side ? 1 : -1) * sp * (side ? 1.15 : 0.55), dd = quat.rot(quat.axis(axis, a), dir); if (depth >= 3 && R() < 0.2 && side) return; grow(tree, mad(q, dir, -0.02), dd, Math.max(TIP * 1.6, r1 * g[side] * 1.06), s0 + L, depth + 1, code + side * (1 << depth), k * R.range(0.85, 1.12)); });
  };
  MAIN.forEach((m, i) => { const d = norm(m.d); grow(i, mul(d, 0.5), d, m.r, 0, 0, 0, m.k); });
  // path distance 0 should sit at the surface of the body, not at its centre
  out.forEach(c => { c.s = c.s.map(v => v - 0.85); });
  return out;
}
/** Axon hillock and axon as one more branch of the same membrane. */
const JOIN = (DIM.myelinStart + 0.4 - 0.55) / (DIM.axonLength - 0.55);
export const axonRest = () => ({ from: (JOIN - 0.002) * axonCurve.length, pts: Array.from({ length: 260 }, (_, i) => axonCurve.at(lerp(JOIN - 0.002, 1, i / 259))), r: 0.168, id: [30, 0, 0, 2], w: [0, 0, 0.5, 0] });
export function axonChain() {   // the skin covers the axon up to the first sleeve, a plain tube does the rest (axonRest)
  const n = 60, pts = [], r = [], s = []; for (let i = 0; i <= n; i++) { const u = i / n * JOIN, p = axonCurve.at(u), x = p[0]; pts.push(p); s.push(u * axonCurve.length); const cone = lerp(0.80, 0.142, 1 - Math.pow(1 - clamp((x - 0.55) / 2.9), 2.7)); r.push(cone + 0.026 * smoothstep(3.6, 6.8, x) + 0.007 * smoothstep(2.4, 3.6, x) * noise3(x * 1.1, 2, 5)); }
  return { pts, r, s, tree: 30, code: 0, depth: 0, kind: 2, seed: 0.5 };
}

/** The slow drift of the whole tree. The same formula runs in the shaders (glsl.js), so labels stay glued to what they name. */
export function sway(p, t) {
  const d = len(p), a = 0.15 * smoothstep(1.3, 7.5, d), [x, y, z] = p;
  const b = 0.012 * Math.sin(t * 1.05 + x * 1.3) * Math.exp(-Math.max(0, d - 1.4) * 1.2) / (d || 1);
  return [x + a * (Math.sin(y * 0.55 + t * 0.52 + z * 0.3) + 0.5 * Math.sin(z * 0.9 - t * 0.71)) + x * b, y + a * (Math.sin(x * 0.5 + t * 0.44 + 1.3) + 0.5 * Math.sin(z * 0.8 + t * 0.63)) + y * b, z + a * (Math.sin(y * 0.6 - t * 0.39 + 2.1) + 0.5 * Math.sin(x * 0.7 + t * 0.57)) + z * b];
}
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Random free spots in the cytoplasm: inside the body, outside the nucleus. */
export function cytoSpots(count, { seed = 3, gap = 0.12, wall = 0.13, clear = 0.09, keep = null } = {}) {
  const r = rng(seed), out = [], N = DIM.nucleus; let tries = count * 60;
  while (out.length < count && tries-- > 0) { const p = [r.range(-1.6, 1.75), r.range(-1.25, 1.25), r.range(-1.15, 1.15)]; if (bodyDist(p) > -wall || dist(p, N.c) < N.r + clear || out.some(q => dist(q, p) < gap) || (keep && !keep(p, r))) continue; out.push(p); }
  return out;
}
/** One group of TDP-43 that the camera can follow: from `home` in the nucleus, one after another through a single wide pore at `gate`, to the place where the
 *  main clump starts. The same path runs in the shader (proteins.js), so a label stays on the group. Rest positions; everything is measured from the middle of the nucleus. */
const GATE = norm(sub(DIM.clump, DIM.nucleus.c));
export const GROUP = { count: 15, size: 0.027, gateDir: GATE, gate: mul(GATE, DIM.nucleus.r), pore: 0.056, home: [0.05, -0.23, 0.35], meet: add(mul(GATE, DIM.nucleus.r + 0.25), [0.01, 0.035, 0.02]), push: mul(GATE, 0.42), late: 0.52, lateKnot: 0.55 };
const step01 = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); }, hermite = (a, b, ma, mb, u) => { const v = u * u, w = v * u; return a.map((q, i) => q * (2 * w - 3 * v + 1) + ma[i] * (w - 2 * v + u) + b[i] * (3 * v - 2 * w) + mb[i] * (w - v)); };
/** The members: h = place in the group at home, m = place in the loose cloud outside, s = direction of the seat in the first knot, o = order 0..1 (nearest to the pore first). */
export const MEMBERS = (() => {
  const R = rng(41), out = []; let tries = 4000; while (out.length < GROUP.count && tries-- > 0) { const h = mul(R.dir(), 0.125 * Math.cbrt(R())); if (out.some(q => dist(q.h, h) < 0.054)) continue; out.push({ h, r: R(), k: R.range(0.86, 1.16) }); }
  out.sort((a, b) => dot(b.h, norm(sub(GROUP.gate, GROUP.home))) - dot(a.h, norm(sub(GROUP.gate, GROUP.home))));
  return out.map((q, i) => { const n = out.length, y = 1 - 2 * (i + 0.5) / n, a = i * 2.399963, c = Math.sqrt(1 - y * y); return { ...q, o: i / (n - 1), m: mul(q.h, 0.8), s: i ? [c * Math.cos(a), y, c * Math.sin(a)] : [0, 0, 0] }; });
})();
/** Where member q is (measured from the middle of the nucleus). out, knot 0..1 as in PARAMS; clump 0..1 = growth of the main clump, which carries the first knot on its skin. */
export function memberAt(q, out, knot, clump) {
  const a = clamp(out * (1 + GROUP.late) - q.o * GROUP.late), b = step01(q.o * GROUP.lateKnot, q.o * GROUP.lateKnot + 1 - GROUP.lateKnot, knot), home = add(GROUP.home, q.h), meet = add(GROUP.meet, q.m), site = sub(DIM.clump, DIM.nucleus.c), zero = [0, 0, 0];
  const w = a < 0.5 ? hermite(home, GROUP.gate, zero, GROUP.push, a * 2) : hermite(GROUP.gate, meet, GROUP.push, zero, a * 2 - 1), seat = add(site, mul(q.s, lerp(0.058, 0.205, step01(0, 0.5, clump)))); return w.map((v, i) => lerp(v, seat[i], b));
}
/** Middle of the group, in scene units: for labels, light and focus. */
export const groupAt = p => mul(MEMBERS.reduce((a, q) => add(a, memberAt(q, p.groupOut || 0, p.knot || 0, p.clump || 0)), [0, 0, 0]), 1 / MEMBERS.length).map((v, i) => v + DIM.nucleus.c[i]);
export { sub, dist, len };
