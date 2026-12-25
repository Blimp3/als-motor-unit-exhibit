// Soma engine: maths. Vectors are plain [x,y,z] arrays, matrices are column-major Float32Array(16),
// quaternions are [x,y,z,w]. Everything here is pure: same input, same output, always.

export const TAU = Math.PI * 2;
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
/** Position of x inside [a,b], clamped to 0..1. */
export const span = (x, a, b) => clamp((x - a) / (b - a || 1e-9));
export const smooth = (a, b, x) => { const t = span(x, a, b); return t * t * (3 - 2 * t); };
export const smoother = (a, b, x) => { const t = span(x, a, b); return t * t * t * (t * (t * 6 - 15) + 10); };
/** Constant-rate zoom: interpolate scale in log space. */
export const logLerp = (a, b, t) => a * Math.pow(b / a, t);
/** 0→1→0 window: rises over [a,b], falls over [c,d]. */
export const gate = (x, a, b, c, d) => smooth(a, b, x) * (1 - smooth(c, d, x));

export const ease = {
  linear: t => t,
  in: t => t * t * t,
  out: t => 1 - Math.pow(1 - t, 3),
  inOut: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  sine: t => 0.5 - 0.5 * Math.cos(Math.PI * t),
  outExpo: t => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
  outBack: t => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
};
/** Closed-form damped spring 0→1. t in seconds, f = Hz, z = damping ratio (<1). */
export function spring(t, f = 1.6, z = 0.6) {
  if (t <= 0) return 0;
  const w = TAU * f, wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + (z * w / wd) * Math.sin(wd * t));
}
/** Keyframes: kf(t, [[t0,v0],[t1,v1,ease?],...]). Values may be numbers or arrays. */
export function kf(t, keys) {
  if (t <= keys[0][0]) return keys[0][1];
  const n = keys.length;
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0; while (i < n - 2 && t >= keys[i + 1][0]) i++;
  const [ta, a] = keys[i], [tb, b, e] = keys[i + 1];
  const k = (typeof e === 'function' ? e : ease[e] || ease.sine)((t - ta) / (tb - ta));
  return Array.isArray(a) ? a.map((v, j) => lerp(v, b[j], k)) : lerp(a, b, k);
}
/** Smooth keyframes: C1-continuous Catmull-Rom through all keys (no stop at each key). Good for cameras. */
export function kfSmooth(t, keys) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0][1];
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  let i = 0; while (i < n - 2 && t >= keys[i + 1][0]) i++;
  const T = k => keys[clamp(k, 0, n - 1)][0], V = k => keys[clamp(k, 0, n - 1)][1];
  const t0 = T(i), t1 = T(i + 1), h = t1 - t0, u = (t - t0) / h, u2 = u * u, u3 = u2 * u;
  const f = (p0, p1, p2, p3) => {
    const m1 = i === 0 ? 0 : (p2 - p0) / (t1 - T(i - 1)) * h, m2 = i + 2 > n - 1 ? 0 : (p3 - p1) / (T(i + 2) - t0) * h;
    return (2 * u3 - 3 * u2 + 1) * p1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * p2 + (u3 - u2) * m2;
  };
  const a = V(i - 1), b = V(i), c = V(i + 1), d = V(i + 2);
  return Array.isArray(b) ? b.map((_, j) => f(a[j], b[j], c[j], d[j])) : f(a, b, c, d);
}

// ---- random and noise -------------------------------------------------------------------------
export function rng(seed = 1) {
  let a = (seed * 2654435761) >>> 0;
  const r = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(TAU * r());
  r.pick = arr => arr[Math.floor(r() * arr.length)];
  r.dir = () => { const z = 2 * r() - 1, a = TAU * r(), s = Math.sqrt(1 - z * z); return [s * Math.cos(a), s * Math.sin(a), z]; };
  return r;
}
export const hash1 = n => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const P = (() => { const r = rng(7), p = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } return new Uint8Array([...p, ...p]); })();
const G = (h, x, y, z) => { const u = h & 8 ? y : x, v = (h & 12) === 0 ? y : (h & 13) === 12 ? x : z; return (h & 1 ? -u : u) + (h & 2 ? -v : v); };
/** Perlin gradient noise, about -1..1. */
export function noise3(x, y = 0, z = 0) {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); x -= X; y -= Y; z -= Z;
  const f = t => t * t * t * (t * (t * 6 - 15) + 10), u = f(x), v = f(y), w = f(z), a = X & 255, b = Y & 255, c = Z & 255;
  const A = P[a] + b, B = P[a + 1 & 255] + b, p = (i, j, k) => P[(P[(i + j) & 511] + c + k) & 511];
  return lerp(lerp(lerp(G(p(A, 0, 0), x, y, z), G(p(B, 0, 0), x - 1, y, z), u), lerp(G(p(A, 1, 0), x, y - 1, z), G(p(B, 1, 0), x - 1, y - 1, z), u), v),
    lerp(lerp(G(p(A, 0, 1), x, y, z - 1), G(p(B, 0, 1), x - 1, y, z - 1), u), lerp(G(p(A, 1, 1), x, y - 1, z - 1), G(p(B, 1, 1), x - 1, y - 1, z - 1), u), v), w);
}
export function fbm3(x, y, z, oct = 4) { let s = 0, a = 0.5; for (let i = 0; i < oct; i++) { s += a * noise3(x, y, z); x *= 2.03; y *= 2.01; z *= 1.99; a *= 0.5; } return s; }

// ---- vec3 ------------------------------------------------------------------------------------
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const mad = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = a => Math.hypot(a[0], a[1], a[2]);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// ---- quaternions -----------------------------------------------------------------------------
export const quat = {
  id: () => [0, 0, 0, 1],
  axis(ax, ang) { const n = norm(ax), s = Math.sin(ang / 2); return [n[0] * s, n[1] * s, n[2] * s, Math.cos(ang / 2)]; },
  euler(x, y, z) { return quat.mul(quat.axis([0, 1, 0], y), quat.mul(quat.axis([1, 0, 0], x), quat.axis([0, 0, 1], z))); },
  mul: (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]],
  rot(q, v) { const t = mul(cross(q, v), 2), c = cross(q, t); return [v[0] + q[3] * t[0] + c[0], v[1] + q[3] * t[1] + c[1], v[2] + q[3] * t[2] + c[2]]; },
  /** Shortest rotation taking direction a to direction b. */
  between(a, b) { a = norm(a); b = norm(b); const d = dot(a, b); if (d < -0.99999) { const ax = Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]); return quat.axis(ax, Math.PI); } const c = cross(a, b), q = [c[0], c[1], c[2], 1 + d], l = Math.hypot(...q); return q.map(v => v / l); },
  slerp(a, b, t) { let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]; const s = d < 0 ? -1 : 1; d *= s; let ka = 1 - t, kb = t * s; if (d < 0.9995) { const o = Math.acos(d), so = Math.sin(o); ka = Math.sin((1 - t) * o) / so; kb = Math.sin(t * o) / so * s; } const q = a.map((v, i) => v * ka + b[i] * kb), l = Math.hypot(...q); return q.map(v => v / l); },
};

// ---- mat4 ------------------------------------------------------------------------------------
export const mat4 = {
  id: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  mul(a, b, o = new Float32Array(16)) { for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; },
  /** From translation, quaternion and scale (number or [x,y,z]). */
  trs(p = [0, 0, 0], q = [0, 0, 0, 1], s = 1) {
    const [sx, sy, sz] = Array.isArray(s) ? s : [s, s, s], [x, y, z, w] = q;
    return new Float32Array([(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0, 2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, p[0], p[1], p[2], 1]);
  },
  persp(fovy, asp, n, f) { const t = 1 / Math.tan(fovy / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]); },
  ortho(l, r, b, t, n, f) { return new Float32Array([2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, -2 / (f - n), 0, -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1]); },
  look(eye, at, up = [0, 1, 0]) { const z = norm(sub(eye, at)); let x = cross(up, z); if (len(x) < 1e-5) x = cross([0, 0, 1], z); x = norm(x); const y = cross(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]); },
  inv(m) {
    const o = new Float32Array(16), a = m, b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5], b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6], b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12], b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
    const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
    o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * d; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * d; o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * d; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * d;
    o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * d; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * d; o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * d; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * d;
    o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * d; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * d; o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * d; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * d;
    o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * d; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * d; o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * d; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * d;
    return o;
  },
  point: (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]],
  dir: (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]],
  /** Clip-space project: returns [ndcX, ndcY, ndcZ, w]. */
  project(m, p) { const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15], q = mat4.point(m, p); return [q[0] / w, q[1] / w, q[2] / w, w]; },
};

// ---- curves ----------------------------------------------------------------------------------
/** Centripetal Catmull-Rom curve, re-parametrised by arc length.
 *  curve.at(u) → point, curve.tan(u) → unit tangent, curve.frame(u) → {p,t,n,b} (twist-free), curve.length */
export function curve(points, { closed = false, samples = 0 } = {}) {
  const n = points.length, N = samples || Math.max(32, n * 24), pts = [];
  const g = i => closed ? points[((i % n) + n) % n] : i < 0 ? mad(points[0], sub(points[0], points[1]), 1) : i >= n ? mad(points[n - 1], sub(points[n - 1], points[n - 2]), 1) : points[i];
  const segs = closed ? n : n - 1;
  const raw = u => {
    const x = clamp(u) * segs, i = Math.min(Math.floor(x), segs - 1), f = x - i, p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
    const k = (a, b) => Math.pow(Math.max(dist(a, b), 1e-6), 0.5), t1 = k(p0, p1), t2 = t1 + k(p1, p2), t3 = t2 + k(p2, p3), t = lerp(t1, t2, f);
    const L = (a, b, ta, tb) => mix3(a, b, (t - ta) / (tb - ta)), A = L(p0, p1, 0, t1), B = L(p1, p2, t1, t2), C = L(p2, p3, t2, t3);
    return L(L(A, B, 0, t2), L(B, C, t1, t3), t1, t2);
  };
  const acc = [0]; for (let i = 0; i <= N; i++) { pts.push(raw(i / N)); if (i) acc.push(acc[i - 1] + dist(pts[i], pts[i - 1])); }
  const length = acc[N];
  const loc = u => { const s = clamp(u) * length; let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; acc[m] <= s ? lo = m : hi = m; } return [lo, (s - acc[lo]) / (acc[hi] - acc[lo] || 1e-9)]; };
  const tans = pts.map((_, i) => norm(sub(pts[Math.min(N, i + 1)], pts[Math.max(0, i - 1)]))), nrm = [];
  { const t = tans[0]; let v = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; v = norm(sub(v, mul(t, dot(v, t)))); nrm.push(v); for (let i = 1; i <= N; i++) { v = quat.rot(quat.between(tans[i - 1], tans[i]), v); v = norm(sub(v, mul(tans[i], dot(v, tans[i])))); nrm.push(v); } }
  return {
    length, points,
    at(u) { const [i, f] = loc(u); return mix3(pts[i], pts[i + 1], f); },
    tan(u) { const [i, f] = loc(u); return norm(mix3(tans[i], tans[i + 1], f)); },
    frame(u) { const [i, f] = loc(u), t = norm(mix3(tans[i], tans[i + 1], f)); let v = mix3(nrm[i], nrm[i + 1], f); v = norm(sub(v, mul(t, dot(v, t)))); return { p: mix3(pts[i], pts[i + 1], f), t, n: v, b: cross(t, v) }; },
  };
}

// ---- colour ----------------------------------------------------------------------------------
const s2l = c => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
/** '#rrggbb' (sRGB) or [r,g,b] (already linear) → linear [r,g,b]. Optional gain for HDR. */
export function rgb(c, gain = 1) {
  if (Array.isArray(c)) return c.map(v => v * gain);
  const n = parseInt(c.slice(1), 16);
  return [s2l((n >> 16 & 255) / 255) * gain, s2l((n >> 8 & 255) / 255) * gain, s2l((n & 255) / 255) * gain];
}
export const mixHex = (a, b, t) => mix3(rgb(a), rgb(b), t);
