// Soma engine: do two sounds belong together, and how far apart are they in time? Used by the last check of the film (engine/export/verify.js) and by tests/sync.js.
function fft(re, im, back) { const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let L = 2; L <= n; L *= 2) { const h = L / 2, w = (back ? 2 : -2) * Math.PI / L, c = new Float64Array(h), s = new Float64Array(h); for (let k = 0; k < h; k++) { c[k] = Math.cos(w * k); s[k] = Math.sin(w * k); } for (let i = 0; i < n; i += L) for (let k = 0; k < h; k++) { const a = i + k, b = a + h, x = re[b] * c[k] - im[b] * s[k], y = re[b] * s[k] + im[b] * c[k]; re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y; } } }
export const edge = x => { const y = new Float64Array(x.length); for (let i = 1; i < x.length; i++) y[i] = x[i] - x[i - 1]; return y; };      // the high tones carry the timing; a deep hum fits almost everywhere
export const power = x => { let s = 0; for (const v of x) s += v * v; return s / Math.max(1, x.length); };
/** Where in y does x fit best? Returns the place in samples (with fractions) and how alike they are there, 0 to 1. */
export function fit(x, y) {
  x = edge(x); y = edge(y); let N = 1; while (N < x.length + y.length) N *= 2; const a = new Float64Array(N), b = new Float64Array(N), c = new Float64Array(N), d = new Float64Array(N); a.set(x); c.set(y); fft(a, b); fft(c, d); for (let i = 0; i < N; i++) { const r = a[i] * c[i] + b[i] * d[i], q = a[i] * d[i] - b[i] * c[i]; a[i] = r; b[i] = q; } fft(a, b, true);
  const sum = new Float64Array(y.length + 1); for (let i = 0; i < y.length; i++) sum[i + 1] = sum[i] + y[i] * y[i]; const ex = power(x) * x.length, last = y.length - x.length, r = i => i < 0 || i > last ? 0 : a[i] / N / Math.sqrt(ex * (sum[i + x.length] - sum[i]) + 1e-12); let at = 0; for (let i = 1; i <= last; i++) if (r(i) > r(at)) at = i;
  const p = r(at - 1), q = r(at), s = r(at + 1), den = p - 2 * q + s; return { at: at + (den < 0 ? .5 * (p - s) / den : 0), like: q };
}
