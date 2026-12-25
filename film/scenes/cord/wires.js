// Fast builder for thousands of thin tubes in one mesh (nerve strands, vessels, neuropil). uv.x runs along, uv.y around.
import { TAU } from '../../../engine/math.js';

/** Smooth path through points (uniform Catmull-Rom), n+1 samples as a flat array. */
export function smoothPath(P, n) {
  const m = P.length - 1, o = new Float64Array((n + 1) * 3);
  for (let i = 0; i <= n; i++) {
    const x = i / n * m, k = Math.min(m - 1, Math.floor(x)), f = x - k, f2 = f * f, f3 = f2 * f, b = P[k], c = P[k + 1], a = P[k - 1] || b.map((v, j) => 2 * v - c[j]), d = P[k + 2] || c.map((v, j) => 2 * v - b[j]);
    for (let j = 0; j < 3; j++) o[i * 3 + j] = 0.5 * (2 * b[j] + (c[j] - a[j]) * f + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * f2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * f3);
  } return o;
}
export class Wires {
  constructor() { this.p = []; this.n = []; this.t = []; this.c = []; this.i = []; this.count = 0; }
  /** pts: control points. r: number or u => radius. col: [r,g,b,a] or u => colour (free data for the shader). */
  add(pts, r, { seg = 16, sides = 6, col = [1, 1, 1, 1], tip = true } = {}) {
    const Q = smoothPath(pts, seg), R = typeof r === 'function' ? r : () => r, CF = typeof col === 'function' ? col : null, base = this.count / 1; let vx = 0, vy = 0, vz = 0;
    for (let i = 0; i <= seg; i++) {
      const a = Math.max(0, i - 1) * 3, b = Math.min(seg, i + 1) * 3; let tx = Q[b] - Q[a], ty = Q[b + 1] - Q[a + 1], tz = Q[b + 2] - Q[a + 2]; const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l;
      if (!i) { if (Math.abs(ty) < 0.9) vy = 1; else vx = 1; } const d = vx * tx + vy * ty + vz * tz; vx -= tx * d; vy -= ty * d; vz -= tz * d; const k = Math.hypot(vx, vy, vz) || 1; vx /= k; vy /= k; vz /= k;
      const bx = ty * vz - tz * vy, by = tz * vx - tx * vz, bz = tx * vy - ty * vx, u = i / seg, rr = tip && (i === 0 || i === seg) ? 0 : R(u), C = CF ? CF(u) : col;
      for (let j = 0; j <= sides; j++) { const th = j / sides * TAU, cs = Math.cos(th), sn = Math.sin(th), nx = vx * cs + bx * sn, ny = vy * cs + by * sn, nz = vz * cs + bz * sn; this.p.push(Q[i * 3] + nx * rr, Q[i * 3 + 1] + ny * rr, Q[i * 3 + 2] + nz * rr); this.n.push(nx, ny, nx || ny || nz ? nz : 1); this.t.push(u, j / sides); this.c.push(C[0], C[1], C[2], C[3] ?? 1); }
    }
    const w = sides + 1; for (let i = 0; i < seg; i++) for (let j = 0; j < sides; j++) { const a = base + i * w + j; this.i.push(a, a + 1, a + w + 1, a, a + w + 1, a + w); } this.count += (seg + 1) * w; return this;
  }
  get tris() { return this.i.length / 3; }
  done() { return { pos: new Float32Array(this.p), nrm: new Float32Array(this.n), uv: new Float32Array(this.t), col: new Float32Array(this.c), idx: new Uint32Array(this.i) }; }
}
