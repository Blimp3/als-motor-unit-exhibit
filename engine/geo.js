// Soma engine: procedural geometry. A geometry is {pos,nrm,uv,col,idx,(skI,skW)} of typed arrays.
// Conventions: tubes put uv.x along the length (0..1) and uv.y around the ring (0..1). col is a free vec4 per vertex.
import { TAU, add, sub, mul, mad, norm, cross, dot, len, mat4, curve as makeCurve, lerp } from './math.js';

export class Builder {
  constructor() { this.p = []; this.n = []; this.t = []; this.c = []; this.i = []; }
  get count() { return this.p.length / 3; }
  v(p, n = [0, 1, 0], u = 0, v = 0, c = [1, 1, 1, 1]) { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.t.push(u, v); this.c.push(c[0], c[1], c[2], c[3] ?? 1); return this.count - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  done() { return { pos: new Float32Array(this.p), nrm: new Float32Array(this.n), uv: new Float32Array(this.t), col: new Float32Array(this.c), idx: new Uint32Array(this.i) }; }
}

/** Tube along a curve (or array of points). radius: number or (u, angle01) => r. caps: round caps. col: (u, v) => [r,g,b,a]. */
export function tube(path, radius = 0.1, { seg = 0, sides = 16, caps = true, capRings = 5, col = null, u0 = 0, u1 = 1 } = {}) {
  const C = Array.isArray(path) ? makeCurve(path) : path, B = new Builder(), R = typeof radius === 'function' ? radius : () => radius;
  seg = seg || Math.max(8, Math.ceil(C.length * (u1 - u0) / Math.max(1e-6, R(0.5, 0)) * 0.7)); seg = Math.min(seg, 1400);
  const ring = (f, r, off, u, nt, scale) => { const base = B.count; for (let j = 0; j <= sides; j++) { const v = j / sides, a = v * TAU, d = add(mul(f.n, Math.cos(a)), mul(f.b, Math.sin(a))), rr = r(v) * scale; B.v(add(mad(f.p, f.t, off), mul(d, rr)), norm(add(mul(d, Math.sqrt(1 - nt * nt)), mul(f.t, nt))), u, v, col ? col(u, v) : undefined); } return base; };
  const rows = [];
  if (caps) { const f = C.frame(u0), r0 = R(u0, 0); for (let k = 0; k < capRings; k++) { const a = (k / capRings) * Math.PI / 2; rows.push(ring(f, v => R(u0, v), -Math.cos(a) * r0, u0, -Math.cos(a), Math.max(1e-4, Math.sin(a)))); } }
  for (let i = 0; i <= seg; i++) { const u = lerp(u0, u1, i / seg), e = 1e-3, dr = (R(Math.min(1, u + e), 0) - R(Math.max(0, u - e), 0)) / (2 * e * C.length), nt = -dr / Math.hypot(1, dr); rows.push(ring(C.frame(u), v => R(u, v), 0, u, nt, 1)); }
  if (caps) { const f = C.frame(u1), r1 = R(u1, 0); for (let k = capRings - 1; k >= 0; k--) { const a = (k / capRings) * Math.PI / 2; rows.push(ring(f, v => R(u1, v), Math.cos(a) * r1, u1, Math.cos(a), Math.max(1e-4, Math.sin(a)))); } }
  for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < sides; j++) B.quad(rows[i] + j, rows[i] + j + 1, rows[i + 1] + j + 1, rows[i + 1] + j);
  return B.done();
}

/** UV sphere. */
export function sphere(r = 1, w = 32, h = 20) {
  const B = new Builder();
  for (let i = 0; i <= h; i++) for (let j = 0; j <= w; j++) { const a = i / h * Math.PI, b = j / w * TAU, n = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]; B.v(mul(n, r), n, j / w, i / h); }
  for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) { const a = i * (w + 1) + j; B.quad(a, a + 1, a + w + 2, a + w + 1); }
  return B.done();
}
/** Icosphere: even triangles, best for displacement. */
export function ico(r = 1, detail = 3) {
  const t = (1 + Math.sqrt(5)) / 2; let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(norm);
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let d = 0; d < detail; d++) { const m = new Map(), mid = (a, b) => { const k = a < b ? a * 1e6 + b : b * 1e6 + a; if (!m.has(k)) { m.set(k, V.length); V.push(norm(add(V[a], V[b]))); } return m.get(k); }; F = F.flatMap(([a, b, c]) => { const x = mid(a, b), y = mid(b, c), z = mid(c, a); return [[a, x, z], [b, y, x], [c, z, y], [x, y, z]]; }); }
  const B = new Builder(); V.forEach(n => B.v(mul(n, r), n, 0.5 + Math.atan2(n[2], n[0]) / TAU, 0.5 - Math.asin(n[1]) / Math.PI)); F.forEach(f => B.tri(...f)); return B.done();
}
/** Surface of revolution around Y. profile: [[radius, y], ...] from bottom to top. */
export function lathe(profile, sides = 48, arc = TAU) {
  const B = new Builder(), n = profile.length;
  for (let i = 0; i < n; i++) { const a = profile[Math.max(0, i - 1)], b = profile[Math.min(n - 1, i + 1)], t = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...t) || 1; for (let j = 0; j <= sides; j++) { const th = j / sides * arc, c = Math.cos(th), s = Math.sin(th); B.v([profile[i][0] * c, profile[i][1], profile[i][0] * s], [t[1] / l * c, -t[0] / l, t[1] / l * s], j / sides, i / (n - 1)); } }
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < sides; j++) { const a = i * (sides + 1) + j; B.quad(a, a + sides + 1, a + sides + 2, a + 1); }
  return B.done();
}
export function torus(R = 1, r = 0.25, w = 48, h = 16) {
  const B = new Builder(); for (let i = 0; i <= w; i++) for (let j = 0; j <= h; j++) { const a = i / w * TAU, b = j / h * TAU, n = [Math.cos(b) * Math.cos(a), Math.sin(b), Math.cos(b) * Math.sin(a)]; B.v([Math.cos(a) * R + n[0] * r, n[1] * r, Math.sin(a) * R + n[2] * r], n, i / w, j / h); }
  for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) { const a = i * (h + 1) + j; B.quad(a, a + 1, a + h + 2, a + h + 1); } return B.done();
}
/** Flat grid in XZ, facing +Y. */
export function plane(w = 1, d = 1, nx = 1, nz = 1) {
  const B = new Builder(); for (let i = 0; i <= nz; i++) for (let j = 0; j <= nx; j++) B.v([(j / nx - 0.5) * w, 0, (i / nz - 0.5) * d], [0, 1, 0], j / nx, i / nz);
  for (let i = 0; i < nz; i++) for (let j = 0; j < nx; j++) { const a = i * (nx + 1) + j; B.quad(a, a + nx + 1, a + nx + 2, a + 1); } return B.done();
}
export const capsule = (h = 1, r = 0.25, sides = 20) => tube([[0, -h / 2, 0], [0, h / 2, 0]], r, { seg: 6, sides, capRings: 8 });
export function box(w = 1, h = 1, d = 1) {
  const B = new Builder(), f = (o, u, v) => { const n = norm(o), a = B.v(sub(sub(o, u), v), n, 0, 0); B.v(sub(add(o, u), v), n, 1, 0); B.v(add(add(o, u), v), n, 1, 1); B.v(add(sub(o, u), v), n, 0, 1); dot(cross(u, v), o) > 0 ? B.quad(a, a + 1, a + 2, a + 3) : B.quad(a + 3, a + 2, a + 1, a); };
  const X = [w / 2, 0, 0], Y = [0, h / 2, 0], Z = [0, 0, d / 2]; [[X, Y, Z], [Y, Z, X], [Z, X, Y]].forEach(([o, u, v]) => { f(o, u, v); f(mul(o, -1), u, v); }); return B.done();
}

// ---- operations ------------------------------------------------------------------------------
/** Area-weighted smooth normals (welds vertices that share a position). */
export function computeNormals(g, weld = true) {
  const { pos, idx } = g, n = new Float32Array(pos.length), key = weld ? new Map() : null, id = i => { if (!weld) return i; const k = Math.round(pos[i * 3] * 1e5) + '_' + Math.round(pos[i * 3 + 1] * 1e5) + '_' + Math.round(pos[i * 3 + 2] * 1e5); if (!key.has(k)) key.set(k, i); return key.get(k); };
  const ids = new Uint32Array(pos.length / 3); for (let i = 0; i < ids.length; i++) ids[i] = id(i);
  for (let i = 0; i < idx.length; i += 3) { const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3], e = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], f = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]], x = cross(e, f); for (const v of [idx[i], idx[i + 1], idx[i + 2]]) { const k = ids[v] * 3; n[k] += x[0]; n[k + 1] += x[1]; n[k + 2] += x[2]; } }
  for (let i = 0; i < ids.length; i++) { const k = ids[i] * 3, l = Math.hypot(n[k], n[k + 1], n[k + 2]) || 1; g.nrm[i * 3] = n[k] / l; g.nrm[i * 3 + 1] = n[k + 1] / l; g.nrm[i * 3 + 2] = n[k + 2] / l; } return g;
}
/** Move every vertex: fn(p, n, i) → new p. Normals are rebuilt. */
export function displace(g, fn, renormal = true) { for (let i = 0; i < g.pos.length; i += 3) { const p = fn([g.pos[i], g.pos[i + 1], g.pos[i + 2]], [g.nrm[i], g.nrm[i + 1], g.nrm[i + 2]], i / 3); g.pos[i] = p[0]; g.pos[i + 1] = p[1]; g.pos[i + 2] = p[2]; } return renormal ? computeNormals(g) : g; }
export function paint(g, fn) { for (let i = 0; i < g.pos.length / 3; i++) { const c = fn([g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]], [g.uv[i * 2], g.uv[i * 2 + 1]], i); g.col.set([c[0], c[1], c[2], c[3] ?? 1], i * 4); } return g; }
export function transform(g, m) {
  const it = mat4.inv(m), o = { ...g, pos: new Float32Array(g.pos), nrm: new Float32Array(g.nrm) };
  for (let i = 0; i < g.pos.length; i += 3) { const p = mat4.point(m, [g.pos[i], g.pos[i + 1], g.pos[i + 2]]), n = [g.nrm[i], g.nrm[i + 1], g.nrm[i + 2]], q = norm([it[0] * n[0] + it[1] * n[1] + it[2] * n[2], it[4] * n[0] + it[5] * n[1] + it[6] * n[2], it[8] * n[0] + it[9] * n[1] + it[10] * n[2]]); o.pos.set(p, i); o.nrm.set(q, i); }
  return o;
}
/** Join geometries into one draw call. */
export function merge(list) {
  list = list.filter(Boolean); const nv = list.reduce((s, g) => s + g.pos.length / 3, 0), ni = list.reduce((s, g) => s + g.idx.length, 0), o = { pos: new Float32Array(nv * 3), nrm: new Float32Array(nv * 3), uv: new Float32Array(nv * 2), col: new Float32Array(nv * 4), idx: new Uint32Array(ni) };
  if (list.some(g => g.skI)) { o.skI = new Float32Array(nv * 4); o.skW = new Float32Array(nv * 4); }
  let v = 0, k = 0; for (const g of list) { o.pos.set(g.pos, v * 3); o.nrm.set(g.nrm, v * 3); g.uv && o.uv.set(g.uv, v * 2); g.col ? o.col.set(g.col, v * 4) : o.col.fill(1, v * 4, (v + g.pos.length / 3) * 4); if (g.skI) { o.skI.set(g.skI, v * 4); o.skW.set(g.skW, v * 4); } for (let i = 0; i < g.idx.length; i++) o.idx[k + i] = g.idx[i] + v; v += g.pos.length / 3; k += g.idx.length; } return o;
}
/** Instance streams from a list of {pos, scale, rot, col, dat, scl}. */
export function instances(list) {
  const n = list.length, I = { count: n, pos: new Float32Array(n * 4), rot: new Float32Array(n * 4), col: new Float32Array(n * 4), dat: new Float32Array(n * 4), scl: new Float32Array(n * 3) };
  list.forEach((d, i) => { const p = d.pos || [0, 0, 0]; I.pos.set([p[0], p[1], p[2], d.scale ?? 1], i * 4); I.rot.set(d.rot || [0, 0, 0, 1], i * 4); const c = d.col || [1, 1, 1, 1]; I.col.set([c[0], c[1], c[2], c[3] ?? 1], i * 4); I.dat.set(d.dat || [0, 0, 0, 0], i * 4); I.scl.set(d.scl || [1, 1, 1], i * 3); }); return I;
}
