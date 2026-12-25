// Soma engine: organic modelling. Describe a shape as a signed distance field, then mesh it with surface nets.
// Primitives are scalar functions of (x,y,z) so nothing allocates in the inner loop.

export const smin = (a, b, k) => { if (k <= 0) return Math.min(a, b); const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * h * k / 6; };
export const smax = (a, b, k) => -smin(-a, -b, k);

export const prim = {
  sphere: (c, r) => (x, y, z) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r,
  /** Tapered capsule from a (radius ra) to b (radius rb). */
  cone(a, b, ra, rb = ra) {
    const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], l2 = bx * bx + by * by + bz * bz || 1e-9;
    return (x, y, z) => { const px = x - a[0], py = y - a[1], pz = z - a[2]; let h = (px * bx + py * by + pz * bz) / l2; h = h < 0 ? 0 : h > 1 ? 1 : h; return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (ra + (rb - ra) * h); };
  },
  /** Ellipsoid with radii r, optional 3x3 rotation given as local axes [X,Y,Z] (unit vectors). */
  ellipsoid(c, r, axes = null) {
    const [X, Y, Z] = axes || [[1, 0, 0], [0, 1, 0], [0, 0, 1]], m = Math.min(...r);
    return (x, y, z) => { const px = x - c[0], py = y - c[1], pz = z - c[2], a = (px * X[0] + py * X[1] + pz * X[2]) / r[0], b = (px * Y[0] + py * Y[1] + pz * Y[2]) / r[1], d = (px * Z[0] + py * Z[1] + pz * Z[2]) / r[2], k0 = Math.hypot(a, b, d), k1 = Math.hypot(a / r[0], b / r[1], d / r[2]); return k1 < 1e-9 ? -m : k0 * (k0 - 1) / k1; };
  },
  box: (c, h, rad = 0) => (x, y, z) => { const a = Math.abs(x - c[0]) - h[0] + rad, b = Math.abs(y - c[1]) - h[1] + rad, d = Math.abs(z - c[2]) - h[2] + rad; return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(d, 0)) + Math.min(Math.max(a, b, d), 0) - rad; },
  torus: (c, R, r) => (x, y, z) => Math.hypot(Math.hypot(x - c[0], z - c[2]) - R, y - c[1]) - r,
  /** Chain of tapered capsules through points with radii (number or per-point array). */
  path(pts, r) { const R = i => Array.isArray(r) ? r[i] : r, s = pts.slice(1).map((p, i) => prim.cone(pts[i], p, R(i), R(i + 1))); return (x, y, z) => { let d = 1e9; for (const f of s) d = Math.min(d, f(x, y, z)); return d; }; },
};

/** A blended set of primitives. add(f,{k,op}) with op 'union' | 'cut' | 'and'. Evaluates only the primitives near each block. */
export class Field {
  constructor() { this.items = []; this.active = null; this.warp = null; }
  add(f, { k = 0.02, op = 'union' } = {}) { this.items.push({ f, k, op }); return this; }
  /** Displacement added after blending: fn(x,y,z) → distance offset. Keep amplitude small. */
  displace(fn, amp = 0) { this.warp = fn; this.warpAmp = amp; return this; }
  _eval(list, x, y, z) { let d = 1e9; for (let i = 0; i < list.length; i++) { const it = list[i], v = it.f(x, y, z); d = it.op === 'union' ? smin(d, v, it.k) : it.op === 'cut' ? smax(d, -v, it.k) : smax(d, v, it.k); } return this.warp ? d + this.warp(x, y, z) : d; }
  prepare(x, y, z, R) { let m = 1e9; const v = this.items.map(it => { const d = it.f(x, y, z); if (it.op === 'union') m = Math.min(m, d); return d; }); this.active = this.items.filter((it, i) => it.op === 'union' ? v[i] <= m + 2 * R + it.k * 1.5 : it.op === 'and' ? true : v[i] < R * 1.8 + it.k * 1.5); return this; }
  at(x, y, z) { return this._eval(this.active || this.items, x, y, z); }
  full(x, y, z) { return this._eval(this.items, x, y, z); }
}

/** Mesh a field (Field or plain function) inside bounds [[x0,y0,z0],[x1,y1,z1]] with cell size h.
 *  color: (x,y,z,nx,ny,nz) → [r,g,b,a]. slack: raise above 1 if the field is not a true distance (it overestimates). */
export function meshField(field, bounds, h, { color = null, slack = 1.25, uv = null } = {}) {
  const F = field instanceof Field ? field : null, fn = F ? (x, y, z) => F.at(x, y, z) : field, [lo, hi] = bounds, B = 8;
  const N = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / h / B) * B), [nx, ny, nz] = N, sx = nx + 1, sxy = sx * (ny + 1), total = sxy * (nz + 1);
  if (total > 2.2e8) throw new Error(`meshField: grid too large (${nx}x${ny}x${nz})`);
  const D = new Float32Array(total).fill(1e3), R = B * h * 0.8661, blocks = [];
  for (let bz = 0; bz < nz; bz += B) for (let by = 0; by < ny; by += B) for (let bx = 0; bx < nx; bx += B) {
    const cx = lo[0] + (bx + B / 2) * h, cy = lo[1] + (by + B / 2) * h, cz = lo[2] + (bz + B / 2) * h, d = F ? F.full(cx, cy, cz) : fn(cx, cy, cz), near = Math.abs(d) < R * slack + (F?.warpAmp || 0);
    if (!near) { if (d < 0) for (let k = 0; k <= B; k++) for (let j = 0; j <= B; j++) { const o = (bz + k) * sxy + (by + j) * sx + bx; for (let i = 0; i <= B; i++) if (D[o + i] === 1e3) D[o + i] = -1e3; } continue; }
    F?.prepare(cx, cy, cz, R); blocks.push(bx, by, bz);
    for (let k = 0; k <= B; k++) for (let j = 0; j <= B; j++) { const o = (bz + k) * sxy + (by + j) * sx + bx, y = lo[1] + (by + j) * h, z = lo[2] + (bz + k) * h; for (let i = 0; i <= B; i++) D[o + i] = fn(lo[0] + (bx + i) * h, y, z); }
  }
  const vid = new Int32Array(total).fill(-1), P = [], C = [0, 1, sx, sx + 1, sxy, sxy + 1, sxy + sx, sxy + sx + 1], E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], off = c => [c & 1, c >> 1 & 1, c >> 2 & 1], cells = [];
  for (let b = 0; b < blocks.length; b += 3) for (let k = 0; k < B; k++) for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) {
    const x = blocks[b] + i, y = blocks[b + 1] + j, z = blocks[b + 2] + k, o = z * sxy + y * sx + x; let m = 0; for (let c = 0; c < 8; c++) if (D[o + C[c]] < 0) m |= 1 << c; if (m === 0 || m === 255) continue;
    let px = 0, py = 0, pz = 0, n = 0; for (const [a, c] of E) { if (((m >> a) & 1) === ((m >> c) & 1)) continue; const da = D[o + C[a]], dc = D[o + C[c]], t = da / (da - dc), A = off(a), Q = off(c); px += A[0] + (Q[0] - A[0]) * t; py += A[1] + (Q[1] - A[1]) * t; pz += A[2] + (Q[2] - A[2]) * t; n++; }
    vid[o] = P.length / 3; P.push(lo[0] + (x + px / n) * h, lo[1] + (y + py / n) * h, lo[2] + (z + pz / n) * h); cells.push(x, y, z);
  }
  const I = [], ax = [[1, sx, sxy], [sx, sxy, 1], [sxy, 1, sx]];
  for (let q = 0; q < cells.length; q += 3) { const o = cells[q + 2] * sxy + cells[q + 1] * sx + cells[q]; for (let a = 0; a < 3; a++) { const [d, u, v] = ax[a], s0 = D[o] < 0, s1 = D[o + d] < 0; if (s0 === s1) continue; const c1 = o - u - v; if (c1 < 0) continue; const A = vid[o], Bq = vid[o - u], Cq = vid[c1], Dq = vid[o - v]; if (A < 0 || Bq < 0 || Cq < 0 || Dq < 0) continue; s0 ? I.push(A, Bq, Cq, A, Cq, Dq) : I.push(A, Cq, Bq, A, Dq, Cq); } }
  const nv = P.length / 3, nrm = new Float32Array(nv * 3), col = new Float32Array(nv * 4).fill(1), uvs = new Float32Array(nv * 2), e = h * 0.6, G = F ? (x, y, z) => F.full(x, y, z) : fn;
  const cellBlock = new Map();
  for (let i = 0; i < nv; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2]; let g = G;
    if (F) { const k = (cells[i * 3] >> 3) + '_' + (cells[i * 3 + 1] >> 3) + '_' + (cells[i * 3 + 2] >> 3); if (!cellBlock.has(k)) { F.prepare(lo[0] + ((cells[i * 3] >> 3) * B + B / 2) * h, lo[1] + ((cells[i * 3 + 1] >> 3) * B + B / 2) * h, lo[2] + ((cells[i * 3 + 2] >> 3) * B + B / 2) * h, R + 2 * h); cellBlock.set(k, F.active); } const act = cellBlock.get(k); g = (a, b, c) => F._eval(act, a, b, c); }
    const a = g(x + e, y, z) - g(x - e, y, z), b = g(x, y + e, z) - g(x, y - e, z), c = g(x, y, z + e) - g(x, y, z - e), l = Math.hypot(a, b, c) || 1; nrm[i * 3] = a / l; nrm[i * 3 + 1] = b / l; nrm[i * 3 + 2] = c / l;
    if (color) { const q = color(x, y, z, a / l, b / l, c / l); col[i * 4] = q[0]; col[i * 4 + 1] = q[1]; col[i * 4 + 2] = q[2]; col[i * 4 + 3] = q[3] ?? 1; } if (uv) { const q = uv(x, y, z); uvs[i * 2] = q[0]; uvs[i * 2 + 1] = q[1]; }
  }
  if (F) F.active = null;
  return { pos: new Float32Array(P), nrm, uv: uvs, col, idx: new Uint32Array(I) };
}
