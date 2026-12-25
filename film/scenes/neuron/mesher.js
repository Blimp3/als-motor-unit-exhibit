// Neuron scene: meshing tools. `skin` wraps one seamless membrane around a branching skeleton (sparse surface nets, so its cost follows
// the surface area, not the box around it). `tubes` makes many thin fibres in one draw call.
//
// Every vertex carries what the shaders need to animate it:
//   uv   = (s: path distance from the cell body, r: local radius)
//   skI  = (tree id, path code, path depth, kind)      kind 0 body, 1 dendrite, 2 axon
//   skW  = (body: 1 on the cell body .. 0 on branches, u: 0..1 along its own branch, seed, free)
//   col  = (x, y: which side of its branch, as a point on a circle; how much that can be trusted 0..1 (0 at forks and on the body), seed)
import { noise3, norm, sub, cross, mad, dot, dist, quat, clamp, rng } from '../../../engine/math.js';
import { smin } from '../../../engine/sdf.js';

const B = 8, KEY = (x, y, z) => (x + 1024) * 4194304 + (y + 1024) * 2048 + (z + 1024);

/** chains: [{pts, r:[..], s:[..], tree, code, depth, kind, seed}] · blobs: [{f, c, R, k}] (the cell body) · h: cell size ·
 *  relief(x,y,z, r): extra distance offset · web: how far branches melt into each other, in local radii. */
export function skin({ chains, blobs = [], h, relief = null, web = 1.3, kMax = 0.62 }) {
  const seg = [], FR = chains.map(c => frames(c.pts)); // flat list of tapered capsules, and a twist-free frame for every branch point
  chains.forEach((c, ci) => { for (let i = 1; i < c.pts.length; i++) { const a = c.pts[i - 1], b = c.pts[i], d = sub(b, a), l2 = dot(d, d), dr = c.r[i] - c.r[i - 1], q = dr * dr; seg.push({ l2, sk: q > l2 * 0.0025 && q < l2 * 0.9 ? dr / Math.sqrt(l2 * (l2 - q)) : 0, ci, i, ax: a[0], ay: a[1], az: a[2], bx: d[0], by: d[1], bz: d[2], il: 1 / (dot(d, d) || 1e-9), ra: c.r[i - 1], rb: c.r[i] - c.r[i - 1] }); } });
  const kOf = r => Math.min(kMax, web * r), blocks = new Map(), W = B * h, half = W * 0.8661, pad = h * 1.5;
  const mark = (lo, hi, test, put) => { const a = lo.map(v => Math.floor(v / W)), b = hi.map(v => Math.floor(v / W)); for (let z = a[2]; z <= b[2]; z++) for (let y = a[1]; y <= b[1]; y++) for (let x = a[0]; x <= b[0]; x++) { if (!test((x + 0.5) * W, (y + 0.5) * W, (z + 0.5) * W)) continue; const k = KEY(x, y, z); let q = blocks.get(k); if (!q) blocks.set(k, q = { x, y, z, s: [], b: false }); put(q); } };
  const segD = (g, x, y, z) => { const px = x - g.ax, py = y - g.ay, pz = z - g.az; let t = (px * g.bx + py * g.by + pz * g.bz) * g.il; if (g.sk) t += g.sk * Math.sqrt(Math.max(0, px * px + py * py + pz * pz - t * t * g.l2));   // true round cone: without it a steep flare shows a ring at every joint
    t = t < 0 ? 0 : t > 1 ? 1 : t; const qx = px - g.bx * t, qy = py - g.by * t, qz = pz - g.bz * t; return Math.sqrt(qx * qx + qy * qy + qz * qz) - g.ra - g.rb * t; };
  seg.forEach((g, gi) => { const r = Math.max(g.ra, g.ra + g.rb), e = r + kOf(r) + pad; mark([g.ax + Math.min(0, g.bx) - e, g.ay + Math.min(0, g.by) - e, g.az + Math.min(0, g.bz) - e], [g.ax + Math.max(0, g.bx) + e, g.ay + Math.max(0, g.by) + e, g.az + Math.max(0, g.bz) + e], (x, y, z) => segD(g, x, y, z) < kOf(r) + half + pad, q => q.s.push(gi)); });
  for (const b of blobs) mark(b.c.map(v => v - b.R - kMax - 0.12), b.c.map(v => v + b.R + kMax + 0.12), (x, y, z) => Math.hypot(x - b.c[0], y - b.c[1], z - b.c[2]) < b.R + kMax + 0.12 + half,   // as far as any branch melts into it, or a crease shows
    q => { q.b = true; });
  const body = (x, y, z) => { let d = 1e9; for (const b of blobs) d = smin(d, b.f(x, y, z), b.k); return d; };
  // distance at a point using only this block's shapes; also remembers the nearest branch for the attributes
  let nSeg = -1; const F = (q, x, y, z, exact) => {
    let d = q.b ? body(x, y, z) : 1e9, best = 1e9; nSeg = -1; const L = q.s;
    for (let i = 0; i < L.length;) { const ci = seg[L[i]].ci; let m = 1e9, mg = -1; while (i < L.length && seg[L[i]].ci === ci) { const v = segD(seg[L[i]], x, y, z); if (v < m) { m = v; mg = L[i]; } i++; } const g = seg[mg]; if (m < best) { best = m; nSeg = mg; } d = smin(d, m, kOf(g.ra + g.rb * 0.5)); }
    if (relief && (exact || Math.abs(d) < h * 4)) d += relief(x, y, z, nSeg < 0 ? 1 : Math.min(1, seg[nSeg].ra)); return d;
  };
  const P = [], owner = [], S1 = B + 1, S2 = S1 * S1, C = [0, 1, S1, S1 + 1, S2, S2 + 1, S2 + S1, S2 + S1 + 1], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], list = [...blocks.values()], sure = new Uint32Array(S2 * S1); let stamp = 1;
  for (const q of list) {
    const D = new Float32Array(S2 * S1), x0 = q.x * W, y0 = q.y * W, z0 = q.z * W, c = F(q, x0 + W / 2, y0 + W / 2, z0 + W / 2, false); if (Math.abs(c) > half + pad + 0.06) { q.v = null; continue; }
    // sample only the eighths of the block that the surface can touch
    let neg = 0; D.fill(NaN); for (let e = 0; e < 8; e++) { const a = (e & 1) * 4, b = (e >> 1 & 1) * 4, c = (e >> 2) * 4, m = F(q, x0 + (a + 2) * h, y0 + (b + 2) * h, z0 + (c + 2) * h, false), far = Math.abs(m) > h * 3.7 + 0.075; for (let k = c; k <= c + 4; k++) for (let j = b; j <= b + 4; j++) for (let i = a, o = k * S2 + j * S1 + a; i <= a + 4; i++, o++) { if (far) { if (D[o] !== D[o]) D[o] = m; } else if (D[o] !== D[o] || sure[o] !== stamp) { D[o] = F(q, x0 + i * h, y0 + j * h, z0 + k * h, false); sure[o] = stamp; } } } stamp++;
    for (let o = 0; o < D.length; o++) if (D[o] < 0) neg++;
    if (!neg || neg === D.length) { q.v = null; continue; } q.D = D; q.v = new Int32Array(B * B * B).fill(-1);
    for (let k = 0; k < B; k++) for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) {
      const o = k * S2 + j * S1 + i; let m = 0; for (let v = 0; v < 8; v++) if (D[o + C[v]] < 0) m |= 1 << v; if (m === 0 || m === 255) continue; let px = 0, py = 0, pz = 0, n = 0;
      for (const [a, b] of E) { if (((m >> a) & 1) === ((m >> b) & 1)) continue; const da = D[o + C[a]], t = da / (da - D[o + C[b]]); px += (a & 1) + ((b & 1) - (a & 1)) * t; py += (a >> 1 & 1) + ((b >> 1 & 1) - (a >> 1 & 1)) * t; pz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; n++; }
      q.v[(k * B + j) * B + i] = P.length / 3; P.push(x0 + (i + px / n) * h, y0 + (j + py / n) * h, z0 + (k + pz / n) * h); owner.push(q);
    }
  }
  const I = [], vid = (q, i, j, k) => { let b = q; if (i < 0 || j < 0 || k < 0) { b = blocks.get(KEY(q.x - (i < 0), q.y - (j < 0), q.z - (k < 0))); i &= 7; j &= 7; k &= 7; } return b?.v ? b.v[(k * B + j) * B + i] : -1; }, AX = [[1, [0, 1, 0], [0, 0, 1]], [S1, [0, 0, 1], [1, 0, 0]], [S2, [1, 0, 0], [0, 1, 0]]];
  for (const q of list) if (q.v) for (let k = 0; k < B; k++) for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) { const o = k * S2 + j * S1 + i, s0 = q.D[o] < 0; for (const [d, u, v] of AX) { if (s0 === q.D[o + d] < 0) continue; const a = vid(q, i, j, k), b = vid(q, i - u[0], j - u[1], k - u[2]), c = vid(q, i - u[0] - v[0], j - u[1] - v[1], k - u[2] - v[2]), e = vid(q, i - v[0], j - v[1], k - v[2]); if (a < 0 || b < 0 || c < 0 || e < 0) continue; s0 ? I.push(a, b, c, a, c, e) : I.push(a, c, b, a, e, c); } }
  const n = P.length / 3, g = { pos: new Float32Array(P), nrm: new Float32Array(n * 3), uv: new Float32Array(n * 2), col: new Float32Array(n * 4).fill(1), skI: new Float32Array(n * 4), skW: new Float32Array(n * 4), idx: new Uint32Array(I) }, e = h * 0.55;
  for (let i = 0; i < n; i++) {
    const q = owner[i], x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], f0 = F(q, x + e, y - e, z - e, true), f1 = F(q, x - e, y - e, z + e, true), f2 = F(q, x - e, y + e, z - e, true), f3 = F(q, x + e, y + e, z + e, true), a = f0 - f1 - f2 + f3, b = -f0 - f1 + f2 + f3, c = -f0 + f1 - f2 + f3, l = Math.hypot(a, b, c) || 1; g.nrm.set([a / l, b / l, c / l], i * 3);
    F(q, x, y, z, false); const bd = q.b ? body(x, y, z) : 9, w = blobs.length ? 1 - clamp(bd / 0.55) : 0; let s = 0, r = 1, id = [0, 0, 0, 0], sk = [w, 0, 0, 0], side = [0, 0, 0, 0];
    if (nSeg >= 0) { const sg = seg[nSeg], ch = chains[sg.ci]; let t = ((x - sg.ax) * sg.bx + (y - sg.ay) * sg.by + (z - sg.az) * sg.bz) * sg.il; if (sg.sk) t += sg.sk * Math.sqrt(Math.max(0, (x - sg.ax) ** 2 + (y - sg.ay) ** 2 + (z - sg.az) ** 2 - t * t * sg.l2)); t = clamp(t); s = ch.s[sg.i - 1] + (ch.s[sg.i] - ch.s[sg.i - 1]) * t; r = sg.ra + sg.rb * t; id = [ch.tree, ch.code, ch.depth, ch.kind]; sk[1] = (sg.i - 1 + t) / (ch.pts.length - 1); sk[2] = ch.seed;
      const A = FR[sg.ci][sg.i - 1], Z = FR[sg.ci][sg.i], o = [x - sg.ax - sg.bx * t, y - sg.ay - sg.by * t, z - sg.az - sg.bz * t], nx = dot(o, A.n) * (1 - t) + dot(o, Z.n) * t, ny = dot(o, A.b) * (1 - t) + dot(o, Z.b) * t, nl = Math.hypot(nx, ny) || 1; side = [nx / nl, ny / nl, (1 - w) * trust(sk[1], ch), ch.seed]; if (bd < segD(sg, x, y, z) - 0.02 && bd < 0.05) { s = 0; if (ch.kind !== 2) id[3] = 0; } }
    g.uv.set([s, r], i * 2); g.skI.set(id, i * 4); g.skW.set(sk, i * 4); g.col.set(side, i * 4);
  }
  return g;
}

/** Twist-free frames {t, n, b} along a path. */
export function frames(p) { const n = p.length, o = []; let t0 = norm(sub(p[1], p[0])), N = norm(cross(t0, Math.abs(t0[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])); for (let i = 0; i < n; i++) { const t = norm(sub(p[Math.min(n - 1, i + 1)], p[Math.max(0, i - 1)])); N = quat.rot(quat.between(t0, t), N); N = norm(mad(N, t, -dot(N, t))); t0 = t; o.push({ t, n: N, b: cross(t, N) }); } return o; }
/** The side pattern fades out near both ends of a branch, where two branches meet. */
const trust = (u, ch) => { const L = Math.max(0.4, ch.s[ch.s.length - 1] - ch.s[0]), a = clamp(u * L / 0.35), b = ch.kind === 2 || ch.tip ? 1 : clamp((1 - u) * L / 0.35); return a * a * (3 - 2 * a) * b * b * (3 - 2 * b); };

/** Thin branches as smooth tubes with the same vertex data as skin(), so one material draws both. list: chains as for skin(), `sub` = extra points between two. */
export function limbs(list, sides = 8, sub_ = 2) {
  const G = []; for (const c of list) {
    // smooth the path and radius
    const m = c.pts.length, P = [], RR = [], S = [], cr = (a, b, d, e, t) => { const t2 = t * t, t3 = t2 * t; return 0.5 * (2 * b + (d - a) * t + (2 * a - 5 * b + 4 * d - e) * t2 + (3 * b - a - 3 * d + e) * t3); }, at = i => clamp(i, 0, m - 1);
    for (let i = 0; i < m - 1; i++) for (let k = 0; k < sub_; k++) { const t = k / sub_, a = c.pts[at(i - 1)], b = c.pts[i], d = c.pts[i + 1], e = c.pts[at(i + 2)]; P.push([0, 1, 2].map(q => cr(a[q], b[q], d[q], e[q], t))); RR.push(c.r[i] + (c.r[i + 1] - c.r[i]) * t); S.push(c.s[i] + (c.s[i + 1] - c.s[i]) * t); }
    P.push(c.pts[m - 1]); RR.push(c.r[m - 1]); S.push(c.s[m - 1]); G.push({ c, P, RR, S, F: frames(P) });
  }
  const nv = G.reduce((a, g) => a + (g.P.length + 1) * (sides + 1), 0), ni = G.reduce((a, g) => a + g.P.length * sides * 6, 0), g = { pos: new Float32Array(nv * 3), nrm: new Float32Array(nv * 3), uv: new Float32Array(nv * 2), col: new Float32Array(nv * 4), skI: new Float32Array(nv * 4), skW: new Float32Array(nv * 4), idx: new Uint32Array(ni) }; let v = 0, q = 0;
  for (const { c, P, RR, S, F } of G) {
    const base = v, n = P.length; for (let i = 0; i <= n; i++) { const j = Math.min(i, n - 1), end = i === n, r = end ? 0 : RR[j], p = end ? mad(P[j], F[j].t, RR[j]) : P[j], u = (c.u0 || 0) + (1 - (c.u0 || 0)) * j / (n - 1), w = trust(u, c); for (let k = 0; k <= sides; k++, v++) { const a = k / sides * 6.283185307, x = Math.cos(a), y = Math.sin(a), d = [0, 1, 2].map(m => F[j].n[m] * x + F[j].b[m] * y); g.pos.set([p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r], v * 3); g.nrm.set(end ? F[j].t : d, v * 3); g.uv.set([S[j], RR[j]], v * 2); g.col.set([x, y, w, c.seed], v * 4); g.skI.set([c.tree, c.code, c.depth, c.kind], v * 4); g.skW.set([0, u, c.seed, 0], v * 4); } }
    for (let i = 0; i < n; i++) for (let k = 0; k < sides; k++) { const a = base + i * (sides + 1) + k; g.idx.set([a, a + 1, a + sides + 2, a, a + sides + 2, a + sides + 1], q); q += 6; }
  }
  return g;
}
/** Split branches by thickness: {thick, thin}. A thin part starts two points early, inside the thick one, so no gap can show. */
export function byThickness(chains, limit) {
  const thick = [], thin = []; for (const c of chains) { const m = c.pts.length; let k = c.r.findIndex(r => r < limit); if (k < 0 || k > m - 3) { thick.push(c); continue; } if (k < 3) { thin.push(c); continue; } const a = k - 2, cut = (o, i, j) => ({ ...o, pts: o.pts.slice(i, j), r: o.r.slice(i, j), s: o.s.slice(i, j) }); thick.push({ ...cut(c, 0, k + 1), tip: true }); thin.push({ ...cut(c, a, m), u0: a / (m - 1) }); } return { thick, thin };
}

/** Many thin fibres as one mesh. list: [{pts, r: number|(u)=>r, col:[r,g,b,a], id:[4], w:[4]}]. uv = (distance along, 0..1 along). smoothPts: points already smooth. */
export function tubes(list, sides = 6) {
  let nv = 0, ni = 0; for (const t of list) { nv += t.pts.length * (sides + 1); ni += (t.pts.length - 1) * sides * 6; }
  const g = { pos: new Float32Array(nv * 3), nrm: new Float32Array(nv * 3), uv: new Float32Array(nv * 2), col: new Float32Array(nv * 4).fill(1), skI: new Float32Array(nv * 4), skW: new Float32Array(nv * 4), idx: new Uint32Array(ni) }; let v = 0, q = 0;
  const cs = Array.from({ length: sides + 1 }, (_, j) => [Math.cos(j / sides * 6.283185307), Math.sin(j / sides * 6.283185307)]);
  for (const t of list) {
    const p = t.pts, n = p.length; let L = 0, tan = norm(sub(p[1], p[0])), N = norm(cross(tan, Math.abs(tan[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])); const base = v;
    for (let i = 0; i < n; i++) {
      const T = norm(sub(p[Math.min(n - 1, i + 1)], p[Math.max(0, i - 1)])); N = quat.rot(quat.between(tan, T), N); N = norm(mad(N, T, -dot(N, T))); tan = T; const Bn = cross(T, N), u = i / (n - 1), r = typeof t.r === 'function' ? t.r(u) : t.r; if (i) L += dist(p[i], p[i - 1]);
      for (let j = 0; j <= sides; j++, v++) { const [c, s] = cs[j], d = [N[0] * c + Bn[0] * s, N[1] * c + Bn[1] * s, N[2] * c + Bn[2] * s]; g.pos[v * 3] = p[i][0] + d[0] * r; g.pos[v * 3 + 1] = p[i][1] + d[1] * r; g.pos[v * 3 + 2] = p[i][2] + d[2] * r; g.nrm.set(d, v * 3); g.uv[v * 2] = L; g.uv[v * 2 + 1] = u; if (t.col) g.col.set(t.col, v * 4); if (t.id) g.skI.set(t.id, v * 4); if (t.w) g.skW.set(t.w, v * 4); }
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < sides; j++) { const a = base + i * (sides + 1) + j; g.idx[q++] = a; g.idx[q++] = a + 1; g.idx[q++] = a + sides + 2; g.idx[q++] = a; g.idx[q++] = a + sides + 2; g.idx[q++] = a + sides + 1; }
  }
  return g;
}

/** Round the corners of a path (n passes). */
export function rounded(q, n = 2) { for (let j = 0; j < n; j++) { const o = [q[0]]; for (let k = 0; k < q.length - 1; k++) { const a = q[k], b = q[k + 1]; o.push(a.map((v, i) => v * 0.75 + b[i] * 0.25), a.map((v, i) => v * 0.25 + b[i] * 0.75)); } o.push(q[q.length - 1]); q = o; } return q; }

/** Two meshes with the same attributes become one. */
export function join(a, b) { const nv = a.pos.length / 3, o = {}; for (const k in a) { const x = o[k] = new a[k].constructor(a[k].length + b[k].length); x.set(a[k]); if (k === 'idx') for (let i = 0; i < b.idx.length; i++) x[a.idx.length + i] = b.idx[i] + nv; else x.set(b[k], a[k].length); } return o; }

/** Random points on a mesh, evenly spread: [{p, n, uv, id, w}]. keep(p, n, uv, id, w) filters, gap = smallest distance between picks. */
export function scatter(g, count, { seed = 1, gap = 0.05, keep = null, tries = 8 } = {}) {
  const r = rng(seed), out = [], cell = new Map(), nv = g.pos.length / 3, K = p => p.map(v => Math.floor(v / gap)); let left = count * tries;
  while (out.length < count && left-- > 0) {
    const i = Math.floor(r() * nv), p = [g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]], n = [g.nrm[i * 3], g.nrm[i * 3 + 1], g.nrm[i * 3 + 2]], uv = [g.uv[i * 2], g.uv[i * 2 + 1]], id = [...g.skI.subarray(i * 4, i * 4 + 4)], w = [...g.skW.subarray(i * 4, i * 4 + 4)]; if (keep && !keep(p, n, uv, id, w, r)) continue;
    const [a, b, c] = K(p); let ok = true; for (let x = -1; x <= 1 && ok; x++) for (let y = -1; y <= 1 && ok; y++) for (let z = -1; z <= 1 && ok; z++) for (const o of cell.get(KEY(a + x, b + y, c + z)) || []) if (dist(o, p) < gap) { ok = false; break; } if (!ok) continue;
    const k = KEY(a, b, c); cell.has(k) ? cell.get(k).push(p) : cell.set(k, [p]); out.push({ p, n, uv, id, w });
  }
  return out;
}

/** A smooth wandering path: starts at p, heads along d, `n` steps of `step`, curl = how much it wanders, pull(p) → extra steering. */
export function wander(p, d, n, step, { curl = 0.25, freq = 0.8, seed = 0, pull = null } = {}) {
  const out = [p]; d = norm(d);
  for (let i = 0; i < n; i++) { const [x, y, z] = p; let v = [noise3(x * freq + seed * 7.1, y * freq, z * freq), noise3(x * freq, y * freq + seed * 3.7 + 40, z * freq), noise3(x * freq + 80, y * freq, z * freq + seed * 5.3)]; d = norm(mad(d, v, curl)); if (pull) d = norm(mad(d, pull(p, i / n), 1)); p = mad(p, d, step); out.push(p); }
  return out;
}
