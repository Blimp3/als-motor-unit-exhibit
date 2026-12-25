// Soma engine: when and from where the sub-frames of one picture look. One picture is the average of n sub-frames, and each of them has its own moment within the
// shutter time, its own place on the lens, its own place inside the pixel and on the lamp, and its own turn in every dissolve. Two rules:
//  1. Each of these is spread evenly: the shutter time is cut into n equal parts and each part is used exactly once, for any n.
//  2. No two of them go up and down together. If the lens walked round while the shutter time passes, a moving, blurred point would be wide in one frame and thin in the next.
// So each one visits its n places in an order of its own. The steps below were searched for by computer; tests/engine.js measures both rules. Pure numbers: same input, same output.
const PHI = 0.6180339887498949, fr = x => x - Math.floor(x), mean = a => a.reduce((x, y) => x + y, 0) / a.length;
/** 0..n-1, each once, evenly spread at every moment of the way: the place that i*step takes among all of them. Starts in the middle. */
const order = (n, step) => { const v = Array.from({ length: n }, (_, i) => fr(0.5 + i * step)), r = []; v.map((_, i) => i).sort((a, b) => v[a] - v[b]).forEach((i, k) => { r[i] = k; }); return r; };
const STEP = { time: 0.7398, pixel: 0.1703, lamp: 0.2739, melt: 0.6661, noise: 0.5366 };
/** With 4 or 5 sub-frames (live playback) the step for the time would tie it to the lens again, so these two orders are written out. With 2 or 3 there is no way round it: so few points always lie in step with something. */
const FEW = { 4: [0, 1, 2, 3], 5: [0, 4, 3, 2, 1] };
/** Orders for things that dissolve at the same time (see Scene.turn). Any two of them fill the unit square evenly. */
const OWN = [0.4236, 0.3075, 0.6515, 0.5268, 0.7977, 0.716, 0.4451, 0.3204];
/** n points spread evenly over a disc, their middle exactly at 0, so that a blurred thing never shifts. A single point sits in the middle. */
const disc = n => { const P = Array.from({ length: n }, (_, k) => { const r = Math.sqrt((k + 0.5) / n), a = k * PHI * 2 * Math.PI; return [r * Math.cos(a), -r * Math.sin(a)]; }), m = [0, 1].map(d => mean(P.map(p => p[d]))); return P.map(p => [p[0] - m[0], p[1] - m[1]]); };
const sets = new Map(), set = n => { if (!sets.has(n)) sets.set(n, { disc: disc(n), own: OWN.map(s => order(n, s)), ...Object.fromEntries(Object.entries(STEP).map(([k, s]) => [k, order(n, s)])), ...(FEW[n] && { time: FEW[n] }) }); return sets.get(n); };

/** Sub-frame i of n in frame f. time: -0.5..0.5 of the shutter time (0 when n = 1). ax, ay: place in the pixel. lx, ly: place on the lens, which opens from its middle while a
 *  picture is refined. sx, sy: place on the lamp. st: the threshold for scenes that dissolve things in their own way (uStoch). own(q): the threshold of rhythm q. i: a number for noise in the shaders. */
export function sample(i, n, f = 0) {
  const S = set(n), k = i % n, one = n === 1, p = S.pixel[k], c = Math.cos(f * 0.7), s = Math.sin(f * 0.7), [x, y] = S.disc[k], [sx, sy] = S.disc[S.lamp[k]], shift = fr(f * 0.754877);
  return { i: S.noise[k] + f * 13, n, time: (S.time[k] + 0.5) / n - 0.5, ax: one ? 0 : ((p + 0.5) / n - 0.5) * 1.15, ay: one ? 0 : (fr(p * PHI + 0.5) - 0.5) * 1.15, lx: x * c - y * s, ly: x * s + y * c, sx, sy, st: fr(S.melt[k] * PHI + 0.5 * shift), own: q => fr((S.own[q % OWN.length][k] + 0.5) / n + shift) };
}
