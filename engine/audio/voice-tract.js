// Soma voice B: a physical vocal tract that reads text aloud. Nothing is sampled: air pressure waves travel through a simulated throat,
// mouth and nose, driven by simulated vocal folds, and hiss is made where the simulated tongue leaves a narrow gap.
//
//   text -> phonemes (lexicon-b.js) -> durations and melody -> gestures of tongue, lips, velum, vocal folds -> tube shapes -> sound
//
// The tube is a row of short sections (Kelly-Lochbaum model). A section passes a wave on in one time step; where the area changes, part
// of the wave bounces back. Those echoes are the formants, so vowels come from shapes, not from filters.
import { rng, clamp, lerp } from '../math.js';
import { tokenize, pronounce, FUNCTION, COMPOUND } from './lexicon-b.js';

// ================================================================ geometry ================================================================
export const FS = 48000;                          // output rate
const OS = 2, FI = FS * OS, C = 35200;            // simulation runs OS times faster; C = speed of sound in warm moist air, cm/s
const DX = C / FI, LEN = 16.9, N = Math.round(LEN / DX);   // section length (3.7 mm), tract length glottis to lips (cm), section count
const FR = 1000, HOP = FI / FR;                   // articulators move at 1000 frames per second
const X = Float64Array.from({ length: N }, (_, i) => (i + 0.5) * DX), LIPX = N * DX - 1.0;   // section centres in cm; the lips are the last 1 cm
const VELUM_X = 8.4, IV = Math.round(VELUM_X / DX);   // where the nose joins
const NOSE = [[0, 0.5], [0.8, 0.9], [1.8, 2.2], [3.2, 4.2], [4.6, 4.6], [6.2, 3.4], [8, 2.8], [9.6, 1.7], [10.6, 1.1], [11.4, 0.9]];   // cm from the port, area in cm2 (both sides)
const NN = Math.round(11.4 / DX), noseArea = x => { let i = 0; while (i < NOSE.length - 2 && x > NOSE[i + 1][0]) i++; const [a, b] = [NOSE[i], NOSE[i + 1]]; return lerp(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0]))); };

/**
 * Tube shape from a few articulator settings, as log areas per section.
 * c,a,w = where the tongue body narrows the tube (cm from the vocal folds), how narrow (cm2), over what half-length (cm)
 * r = throat area behind it, f = mouth area in front of it, lip = lip opening (cm2), c2,a2,w2 = optional second narrowing (tongue tip of L and R)
 */
export function shapeVec(s) {
  const v = new Float64Array(N), lr = Math.log(s.r), lf = Math.log(s.f), la = Math.log(s.a), ll = Math.log(s.lip);
  for (let i = 0; i < N; i++) {
    const x = X[i]; let y = lr + (lf - lr) / (1 + Math.exp(-(x - s.c) / 0.9)); y += (la - y) * Math.exp(-(((x - s.c) / s.w) ** 2));
    if (s.a2) y += (Math.log(s.a2) - y) * Math.exp(-(((x - s.c2) / s.w2) ** 2));
    const g = clamp((x - 1.7) / 1.1); y = lerp(Math.log(x < 0.7 ? 0.45 : 0.36), y, g * g * (3 - 2 * g));   // larynx tube: always narrow
    if (x > LIPX) y = ll; else if (x > LIPX - DX) y = 0.5 * (y + ll);
    v[i] = y;
  }
  return v;
}

// ================================================================ simulator ===============================================================
const PHYS = { visc: 0.0011, bulk: 0.0006, wallM: 2.0, wallR: 1400, wallOut: 0.25, rgClosed: 0.975, rgOpen: 0.72, noseLoss: 5 };
/** Lip or nostril opening: how a tube end of area A reflects (radiation resistance beside radiation mass, bilinear transform). */
function endCoef(A, out) { const R = 1.4411, L = 8 * Math.sqrt(A / Math.PI) / (3 * Math.PI * C), K = 2 * FI * L, a0 = R + K * (R + 1); out[0] = (-R + K * (R - 1)) / a0; out[1] = (-R - K * (R - 1)) / a0; out[2] = (R - K * (R + 1)) / a0; }

/**
 * Run the tube. g holds one value per frame (1 kHz) in typed arrays:
 *   area[f*N+i] cm2 · velum cm2 · f0 Hz · rd glottal shape (0.6 pressed .. 2.5 breathy) · av voice strength · ag glottal gap cm2 ·
 *   asp breath noise · fric hiss strength · fx its section · ffc, fq centre (Hz) and sharpness of its band
 * Returns samples at 48 kHz. impulse = one click instead of a voice, for measuring formants.
 */
export function simulate(g, nF, { seed = 1, impulse = false, jitter = 0.006, shimmer = 0.03, phys = {} } = {}) {
  const P = { ...PHYS, ...phys }, n = nF * HOP, out = new Float32Array(n + 256), rnd = rng(seed + 77);
  const R = new Float64Array(N + 1), L = new Float64Array(N + 1), W = new Float64Array(N + 1), k = new Float64Array(N + 1), dk = new Float64Array(N + 1), loss = new Float64Array(N + 1), wg = new Float64Array(N + 1), iz = new Float64Array(N + 1);
  const nR = new Float64Array(NN + 1), nL = new Float64Array(NN + 1), nk = new Float64Array(NN + 1), nA = Float64Array.from({ length: NN }, (_, i) => noseArea((i + 0.5) * DX)), nEnd = new Float64Array(3), lEnd = new Float64Array(3);
  for (let i = 1; i < NN; i++) nk[i] = (nA[i - 1] - nA[i]) / (nA[i - 1] + nA[i]); endCoef(nA[NN - 1], nEnd); const nLoss = 1 - P.noseLoss * (P.visc / 0.9 + P.bulk);
  const wr = 1 - P.wallR / P.wallM / FI, wc = 41 * DX * 2 * 1.35 * Math.sqrt(Math.PI) / P.wallM / FI;
  let zi = 0, zo = 0, nzi = 0, nzo = 0, ph = 0, jit = 1, shim = 1, s1 = 0, s2 = 0, ah = 0, al = 0, A = g.area, noseOn = 0, nIn = 0, s32 = (seed * 2654435761 >>> 0) || 1, aL = 0, aLd = 0;
  const white = () => { s32 ^= s32 << 13; s32 ^= s32 >>> 17; s32 ^= s32 << 5; const a = s32; s32 ^= s32 << 13; s32 ^= s32 >>> 17; s32 ^= s32 << 5; return (a + s32) * 2.3283064e-10; };   // seeded, roughly triangular
  const setK = f => { for (let i = 1; i < N; i++) { const a = A[f * N + i - 1], b = A[f * N + i]; k[i] = (a - b) / (a + b); } }; setK(0);
  for (let f = 0; f < nF; f++) {
    const f1 = Math.min(nF - 1, f + 1), o = f * N, o1 = f1 * N;
    for (let i = 0; i < N; i++) { const q = Math.sqrt(A[o + i]); loss[i] = 1 - P.bulk - P.visc / Math.max(0.12, q * 0.564); wg[i] = wc * q; }
    for (let i = 1; i < N; i++) { const a = A[o1 + i - 1], b = A[o1 + i]; dk[i] = ((a - b) / (a + b) - k[i]) / HOP; iz[i] = 1 / (A[o + i - 1] + A[o + i]); }
    endCoef(A[o + N - 1], lEnd); aL = A[o + N - 1]; aLd = (A[o1 + N - 1] - aL) / HOP;
    const v0 = g.velum[f], dv = (g.velum[f1] - v0) / HOP, a0 = A[o], ag = g.ag[f], fx = clamp(Math.round(g.fx[f]), 1, N - 1), A1 = A[o + fx - 1], A2 = A[o + fx], up = A2 / (A1 + A2), dn = 1 - up;
    const tg = Math.tan(Math.PI * g.ffc[f] / FI), tk = 1 / g.fq[f], ta = 1 / (1 + tg * (tg + tk)), rgo = clamp(P.rgOpen - 1.6 * Math.max(0, ag - 0.05), 0.15, 0.95);
    if (v0 > 0.002 || dv > 0) noseOn = 60; else if (noseOn) noseOn--;
    for (let q = 0; q < HOP; q++) {
      const t = q / HOP, at = f * HOP + q;
      // --- vocal folds
      let src = 0, flow = 0;
      if (impulse) src = at === 8 ? 1 : 0;
      else {
        ph += (g.f0[f] + (g.f0[f1] - g.f0[f]) * t) * jit / FI; if (ph >= 1) { ph -= 1; jit = 1 + jitter * (rnd() + rnd() - 1); shim = 1 + shimmer * 2 * (rnd() + rnd() - 1); }
        const av = g.av[f] + (g.av[f1] - g.av[f]) * t; if (av > 1e-4) { glottis(ph, g.rd[f]); src = av * shim * G[0]; flow = G[1] * Math.min(1, av * 1.5); }
      }
      const rg = P.rgClosed + (rgo - P.rgClosed) * Math.max(flow, clamp((ag - 0.05) * 8)), asp = g.asp[f] + (g.asp[f1] - g.asp[f]) * t;
      if (asp > 1e-6) { const w = white(); al += 0.42 * (w - al); ah += 0.06 * (al - ah); src += asp * (0.35 + 0.65 * (g.av[f] > 0.05 ? flow * 1.6 : 1)) * (al - ah); }
      // --- hiss at the narrowest gap: a pressure source, so it pushes both ways
      let pn = 0; const fr = g.fric[f] + (g.fric[f1] - g.fric[f]) * t; if (fr > 1e-6) { const b = ta * (s1 + tg * (white() - s2)), l = s2 + tg * b; s1 = 2 * b - s1; s2 = 2 * l - s2; pn = fr * tk * b * (g.av[f] > 0.1 ? 0.3 + 1.4 * flow : 1); }
      // --- throat and mouth: scatter at every joint. k = area step, W = air taken by the yielding walls
      const l0 = L[0], v = noseOn ? v0 + dv * q : 0, va = R[IV - 1], vb = L[IV], vw = W[IV]; let a = R[0], wall = 0; R[0] = (rg * l0 + (src + 1e-14) * (1 + rg) * 0.5 / a0) * loss[0];   // 1e-14 keeps silent waves out of the slow denormal range
      for (let i = 1; i < N; i++) {
        const b = L[i], ki = k[i] + dk[i], w = W[i], p = a + b + ki * (a - b) - w * iz[i], w1 = w * wr + wg[i] * p;
        k[i] = ki; W[i] = w1; wall += w1; L[i - 1] = (p - a) * loss[i - 1]; a = R[i]; R[i] = (p - b) * loss[i];
      }
      if (noseOn) { const s = A[o + IV - 1] + A[o + IV], p = va + vb + k[IV] * (va - vb) - vw * iz[IV], pj = (p * s + 2 * v * nL[0]) / (s + v); L[IV - 1] += (pj - p) * loss[IV - 1]; R[IV] += (pj - p) * loss[IV]; nIn = pj - nL[0]; }   // three-way joint
      if (pn !== 0) { L[fx - 1] -= pn * up * loss[fx - 1]; R[fx] += pn * dn * loss[fx]; }
      // --- lips
      const zr = lEnd[0] * a + lEnd[1] * zi - lEnd[2] * zo; zi = a; zo = zr; let y = (a - zr) * (aL + aLd * q); L[N - 1] = zr * loss[N - 1];
      // --- nose
      if (noseOn) {
        const a00 = Math.max(v, 1e-4), a01 = nA[1]; nk[1] = (a00 - a01) / (a00 + a01); let c = nR[0]; nR[0] = nIn * nLoss;
        for (let i = 1; i < NN; i++) { const b = nL[i], p = c + b + nk[i] * (c - b); nL[i - 1] = (p - c) * nLoss; c = nR[i]; nR[i] = (p - b) * nLoss; }
        const nr = nEnd[0] * c + nEnd[1] * nzi - nEnd[2] * nzo; nzi = c; nzo = nr; y += (c - nr) * nA[NN - 1]; nL[NN - 1] = nr * nLoss;
      }
      out[at] = y + P.wallOut * wall;
    }
  }
  return decimate(out, n);
}

/** Half-band low-pass, then keep every second sample. */
const FIR = (() => { const M = 47, h = new Float64Array(M); let s = 0; for (let i = 0; i < M; i++) { const x = i - (M - 1) / 2, w = 0.42 - 0.5 * Math.cos(2 * Math.PI * (i + 1) / (M + 1)) + 0.08 * Math.cos(4 * Math.PI * (i + 1) / (M + 1)); h[i] = (x === 0 ? 0.47 : Math.sin(Math.PI * 0.47 * x) / (Math.PI * x)) * w; s += h[i]; } return h.map(v => v / s); })();
function decimate(x, n) { const m = Math.floor(n / OS), y = new Float32Array(m), H = (FIR.length - 1) / 2; for (let j = 0; j < m; j++) { let s = 0; for (let i = 0; i < FIR.length; i++) s += FIR[i] * (x[j * OS + i - H] || 0); y[j] = s; } return y; }

// ================================================================ vocal folds =============================================================
// Liljencrants-Fant pulse: air flow swells, then snaps shut. One number, Rd, moves it from firm (0.6) to breathy (2.5). Tabulated once.
const RD0 = 0.5, RD1 = 2.9, NRD = 25, NPH = 1024, G = new Float64Array(2), LF = (() => {
  const d = new Float32Array(NRD * (NPH + 1)), u = new Float32Array(NRD * (NPH + 1));
  for (let j = 0; j < NRD; j++) {
    const Rd = lerp(RD0, RD1, j / (NRD - 1)), Ra = (-1 + 4.8 * Rd) / 100, Rk = (22.4 + 11.8 * Rd) / 100, Rg = (Rk / 4) * (0.5 + 1.2 * Rk) / (0.11 * Rd - Ra * (0.5 + 1.2 * Rk)), Tp = 1 / (2 * Rg), Te = Math.min(0.96, Tp * (1 + Rk)), Ta = Math.min(Ra, 0.9 * (1 - Te)), w = Math.PI / Tp;
    let e = 1 / Ta; for (let i = 0; i < 60; i++) e = (1 - Math.exp(-e * (1 - Te))) / Ta;
    const ret = -((1 - Math.exp(-e * (1 - Te))) / e - (1 - Te) * Math.exp(-e * (1 - Te))) / (e * Ta), sum = a => { const E0 = -1 / (Math.exp(a * Te) * Math.sin(w * Te)); return E0 * (Math.exp(a * Te) * (a * Math.sin(w * Te) - w * Math.cos(w * Te)) + w) / (a * a + w * w) + ret; };
    let lo = -60, hi = 120; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; (sum(m) > 0) ? (lo = m) : (hi = m); }
    const a = (lo + hi) / 2, E0 = -1 / (Math.exp(a * Te) * Math.sin(w * Te)); let acc = 0, mx = 1e-9;
    for (let i = 0; i <= NPH; i++) { const t = i / NPH, v = t < Te ? E0 * Math.exp(a * t) * Math.sin(w * t) : -(Math.exp(-e * (t - Te)) - Math.exp(-e * (1 - Te))) / (e * Ta); d[j * (NPH + 1) + i] = v; acc += v / NPH; u[j * (NPH + 1) + i] = Math.max(0, acc); mx = Math.max(mx, acc); }
    for (let i = 0; i <= NPH; i++) u[j * (NPH + 1) + i] /= mx;
  }
  return { d, u };
})();
/** Flow change and flow of the pulse at phase ph (0..1), written to G. */
function glottis(ph, rd) { const r = clamp((rd - RD0) / (RD1 - RD0)) * (NRD - 1.001), j = r | 0, m = r - j, p = ph * NPH, i = p | 0, t = p - i, a = j * (NPH + 1) + i, b = a + NPH + 1, q = (T) => (T[a] + (T[a + 1] - T[a]) * t) * (1 - m) + (T[b] + (T[b + 1] - T[b]) * t) * m; G[0] = q(LF.d); G[1] = q(LF.u); }

/** Hold one shape and click: the impulse response of the tube, for formant measurements. */
export function clickResponse(vec, { velum = 0, ms = 60, phys = {} } = {}) {
  const nF = ms, z = v => new Float64Array(nF).fill(v), area = new Float64Array(nF * N); for (let f = 0; f < nF; f++) for (let i = 0; i < N; i++) area[f * N + i] = Math.exp(vec[i]);
  return simulate({ area, velum: z(velum), f0: z(100), rd: z(1), av: z(0), ag: z(0), asp: z(0), fric: z(0), fx: z(1), ffc: z(3000), fq: z(1) }, nF, { impulse: true, phys });
}

// ================================================================ articulation ============================================================
// Settings found by out/voice-b/tools/tune.js so that the tube resonates at published formants (adult male American vowels).
const SHAPE = {
  IY: { c: 11.91, a: 0.358, w: 1.76, r: 7.997, f: 0.71, lip: 1.988 },
  IH: { c: 11.62, a: 0.768, w: 2.37, r: 4.842, f: 2.296, lip: 1.156 },
  EY: { c: 11.9, a: 0.851, w: 2.3, r: 3.608, f: 2.398, lip: 1.823 },
  EH: { c: 11.43, a: 1.268, w: 2.29, r: 2.797, f: 3.511, lip: 1.925 },
  AE: { c: 4.64, a: 1.395, w: 2.02, r: 1.428, f: 6.577, lip: 3.693 },
  AA: { c: 5.59, a: 0.245, w: 1.73, r: 1.093, f: 7.708, lip: 3.911 },
  AO: { c: 5.55, a: 0.152, w: 2.08, r: 2.385, f: 6.142, lip: 1.091 },
  AH: { c: 5.75, a: 0.587, w: 2.09, r: 2.232, f: 6.75, lip: 1.692 },
  AX: { c: 8.42, a: 3.198, w: 2.48, r: 1.378, f: 5.97, lip: 0.599 },
  UH: { c: 8.8, a: 0.472, w: 2.14, r: 4.811, f: 3.935, lip: 0.803 },
  UW: { c: 9.82, a: 0.211, w: 2.85, r: 6.353, f: 4.568, lip: 0.257 },
  UWF: { c: 9.86, a: 0.39, w: 2.28, r: 6.837, f: 1.905, lip: 0.384 },
  OW: { c: 6, a: 0.468, w: 1.6, r: 3.887, f: 7.953, lip: 1.262 },
  OWE: { c: 8.7, a: 0.393, w: 1.78, r: 4.291, f: 4.896, lip: 0.314 },
  AY: { c: 5.5, a: 0.332, w: 1.86, r: 1.396, f: 7.402, lip: 3.129 },
  AYE: { c: 12.62, a: 0.662, w: 2, r: 4.873, f: 2.157, lip: 1.107 },
  EYE: { c: 11.26, a: 0.278, w: 2.41, r: 6.187, f: 1.777, lip: 1.364 },
  AW: { c: 5.26, a: 0.438, w: 2.23, r: 1.547, f: 6.09, lip: 2.287 },
  AWE: { c: 8.62, a: 0.281, w: 2.13, r: 4.298, f: 3.832, lip: 0.622 },
  OY: { c: 5.83, a: 0.172, w: 1.6, r: 2.376, f: 5.895, lip: 0.741 },
  ER: { c: 5.47, a: 0.978, w: 2.09, r: 2.773, f: 5.671, lip: 0.631, c2: 11.99, a2: 0.367, w2: 1.31 },
  R: { c: 5.37, a: 1.017, w: 1.8, r: 2.604, f: 8.249, lip: 0.288, c2: 12.9, a2: 0.191, w2: 0.91 },
  W: { c: 8.94, a: 0.229, w: 1.76, r: 5.359, f: 4.658, lip: 0.135 },
  Y: { c: 11.93, a: 0.169, w: 1.96, r: 6.605, f: 1.127, lip: 1.764 },
  L: { c: 6.46, a: 0.716, w: 1.76, r: 4.584, f: 7.387, lip: 1.968, c2: 13.28, a2: 0.129, w2: 1.54 },
  LX: { c: 6.68, a: 0.168, w: 1.6, r: 2.312, f: 8.653, lip: 1.36, c2: 13.73, a2: 0.463, w2: 1.24 },
  ALV: { c: 11.39, a: 1.345, w: 2.4, r: 6.021, f: 2.691, lip: 0.79 },
  DEN: { c: 11.16, a: 1.385, w: 2.12, r: 5.608, f: 3.898, lip: 0.577 },
  PAL: { c: 11.83, a: 0.73, w: 2.35, r: 6.63, f: 1.812, lip: 0.579 },
};
const VEC = Object.fromEntries(Object.entries(SHAPE).map(([k, s]) => [k, shapeVec(s)]));

// Vowels: shapes they pass through, natural and shortest length (ms).
const VOWEL = {
  IY: [['IY'], 155, 60], IH: [['IH'], 130, 45], EY: [['EY', 'EYE'], 185, 80], EH: [['EH'], 145, 65], AE: [['AE'], 205, 80], AA: [['AA'], 215, 90], AO: [['AO'], 215, 90], AH: [['AH'], 140, 60], UH: [['UH'], 145, 60], UW: [['UW'], 175, 65],
  OW: [['OW', 'OWE'], 195, 80], AY: [['AY', 'AYE'], 225, 110], AW: [['AW', 'AWE'], 230, 110], OY: [['OY', 'AYE'], 250, 120], ER: [['ER'], 175, 75], AX: [['AX'], 85, 38], IX: [['IH'], 90, 38], AXR: [['ER'], 120, 60], YU: [['UWF', 'UW'], 175, 70],
};
// Consonants. k = kind · dur/min ms · shape + wb = what the tongue body wants and how strongly (0 = keep doing the vowel) · wl = same for the lips
// gesture: x place cm from the folds, w half-width cm, a gap in cm2 (0 = closed), on/off closing and opening time ms
// hiss: dx how far in front of the gap it arises (cm), fc centre (Hz) and q sharpness of its band, g its strength
const CONS = {
  P: { k: 'stop', dur: 80, min: 55, x: 16.5, w: 0.7, a: 0, on: 38, off: 24, dx: 0.3, fc: 1200, q: 0.5, g: 2.64, vot: 52 },
  B: { k: 'stop', v: 1, dur: 75, min: 50, x: 16.5, w: 0.7, a: 0, on: 38, off: 22, dx: 0.3, fc: 1000, q: 0.5, g: 1.0, vot: 7 },
  T: { k: 'stop', dur: 68, min: 45, shape: 'ALV', wb: 0.62, x: 15.45, w: 0.65, a: 0, on: 34, off: 26, dx: 0.7, fc: 4800, q: 1.0, g: 7.04, vot: 62 },
  D: { k: 'stop', v: 1, dur: 62, min: 40, shape: 'ALV', wb: 0.62, x: 15.3, w: 0.65, a: 0, on: 34, off: 24, dx: 0.7, fc: 4500, q: 0.9, g: 2.6, vot: 11 },
  K: { k: 'stop', dur: 72, min: 50, x: 'velar', w: 1.25, a: 0, on: 44, off: 40, dx: 0.7, fc: 2600, q: 0.6, g: 7.04, vot: 68 },
  G: { k: 'stop', v: 1, dur: 66, min: 44, x: 'velar', w: 1.25, a: 0, on: 44, off: 38, dx: 0.7, fc: 2400, q: 0.6, g: 2.0, vot: 18 },
  DX: { k: 'flap', v: 1, dur: 26, min: 22, shape: 'ALV', wb: 0.4, x: 15.3, w: 0.6, a: 0.02, on: 20, off: 20, dx: 0.7, fc: 4000, q: 0.8, g: 0.1 },
  M: { k: 'nasal', v: 1, dur: 72, min: 50, x: 16.5, w: 0.7, a: 0, on: 34, off: 24 }, N: { k: 'nasal', v: 1, dur: 64, min: 42, shape: 'ALV', wb: 0.6, x: 15.3, w: 0.65, a: 0, on: 32, off: 26 }, NG: { k: 'nasal', v: 1, dur: 85, min: 55, x: 'velar', w: 1.25, a: 0, on: 44, off: 36 },
  F: { k: 'fric', dur: 98, min: 65, x: 16.4, w: 0.6, a: 0.09, on: 40, off: 32, dx: 0.4, fc: 6500, q: 0.45, g: 14.4 }, V: { k: 'fric', v: 1, dur: 62, min: 40, x: 16.4, w: 0.6, a: 0.13, on: 34, off: 28, dx: 0.4, fc: 6000, q: 0.45, g: 2.42 },
  TH: { k: 'fric', dur: 92, min: 62, shape: 'DEN', wb: 0.5, x: 15.8, w: 0.55, a: 0.1, on: 36, off: 30, dx: 0.6, fc: 6500, q: 0.5, g: 2.38 }, DH: { k: 'fric', v: 1, dur: 48, min: 32, shape: 'DEN', wb: 0.5, x: 15.8, w: 0.55, a: 0.1, on: 28, off: 24, dx: 0.6, fc: 5500, q: 0.5, g: 1.0 },
  S: { k: 'fric', dur: 106, min: 68, shape: 'ALV', wb: 0.62, wl: 0.35, x: 15.45, w: 0.6, a: 0.09, on: 36, off: 30, dx: 0.75, fc: 6600, q: 1.6, g: 24 }, Z: { k: 'fric', v: 1, dur: 78, min: 48, shape: 'ALV', wb: 0.62, wl: 0.35, x: 15.45, w: 0.6, a: 0.1, on: 34, off: 28, dx: 0.75, fc: 6600, q: 1.6, g: 10.8 },
  SH: { k: 'fric', dur: 108, min: 72, shape: 'PAL', wb: 0.8, wl: 0.75, x: 13.7, w: 1.0, a: 0.12, on: 42, off: 36, dx: 1.6, fc: 3000, q: 1.3, g: 23.8 }, ZH: { k: 'fric', v: 1, dur: 72, min: 48, shape: 'PAL', wb: 0.8, wl: 0.75, x: 13.7, w: 1.0, a: 0.13, on: 38, off: 32, dx: 1.6, fc: 3000, q: 1.3, g: 11.7 },
  HH: { k: 'h', dur: 66, min: 40 },
  W: { k: 'glide', v: 1, dur: 72, min: 50, shape: 'W', wb: 1, wl: 1 }, Y: { k: 'glide', v: 1, dur: 66, min: 42, shape: 'Y', wb: 1, wl: 0.5 }, R: { k: 'glide', v: 1, dur: 72, min: 46, shape: 'R', wb: 1, wl: 0.9 }, RX: { k: 'glide', v: 1, dur: 82, min: 50, shape: 'ER', wb: 1, wl: 0.8 },
  L: { k: 'glide', v: 1, dur: 68, min: 44, shape: 'L', wb: 1, wl: 0.3 }, LX: { k: 'glide', v: 1, dur: 84, min: 54, shape: 'LX', wb: 1, wl: 0.4 },
};
const isVow = p => p in VOWEL, kind = s => (s ? (isVow(s.p) ? 'vowel' : CONS[s.p].k) : null), voiced = s => !!s && (isVow(s.p) || !!CONS[s.p].v), stopLike = s => kind(s) === 'stop';

export const TABLES = { CONS, VOWEL, SHAPE, VEC, shapeVec };   // open for the tuning bench

/** How the narrator speaks. Pass any of these in opts. */
export const VOICE = {
  f0: 90,             // floor of the melody in Hz
  melody: 1,          // 0 = monotone, 1 = natural, 1.3 = lively
  rate: 1,            // speaking pace: above 1 is slower
  rd: 0.9,            // vocal fold firmness: 0.8 firm and bright, 1.6 soft and airy
  breath: 1,          // air mixed into the voice
  hiss: 1,            // level of S, SH, F, T bursts
  inhale: 0.5,        // quiet breaths in the long pauses
};

// ================================================================ text to phones ==========================================================
const ONSET = new Set('P L|P R|B L|B R|T R|D R|K L|K R|G L|G R|F L|F R|TH R|S P|S T|S K|S L|S M|S N|S W|SH R|T W|K W|D W|K Y|M Y|N Y|P Y|B Y|F Y|V Y|HH Y|S P R|S T R|S K R|S P L|S K W'.split('|'));
const HALF = new Set('this that these those just now there here then so too one every no more all down up may still through around without along'.split(' '));   // lighter accents
// Where a long clause may take a tiny break, and how much it wants to.
const SPLIT = { and: 2, than: 2, where: 2, but: 2, from: 1.4, through: 1.4, into: 1.2, for: 1, at: 1, in: 0.9, to: 0.7, calls: 2.2, leaves: 1.9, leaps: 2, becomes: 2, releases: 2, answers: 1.6, are: 1, is: 1.5, grows: 1.8, picks: 1.8, feed: 1.6, never: 1, comes: 1.6, can: 1.4, happens: 1 };

/** Words with phones, stress, accents and breaks. brk: '' none, '-' tiny break, ',' ':' '.' real pauses. */
function plan(text) {
  const words = tokenize(text).map(t => { const lw = t.word.toLowerCase(); return { word: t.word, lw, brk: t.brk, ph: pronounce(t.word, t.letter).slice(), acc: t.letter ? 0.75 : FUNCTION.has(lw) ? 0 : HALF.has(lw) ? 0.6 : 1 }; }).filter(w => w.ph.length); if (!words.length) return words;
  if (!/[.?!:,]/.test(words[words.length - 1].brk)) words[words.length - 1].brk = '.';
  // tiny breaks: halve any stretch of more than 6 words at its best joint
  const halve = (a, b) => { if (b - a < 7) return; let best = 0, at = -1; for (let i = a + 2; i <= b - 2; i++) { const s = (SPLIT[words[i].lw] || 0) - 1.6 * Math.abs((i - a) / (b - a) - 0.5) - (FUNCTION.has(words[i - 1].lw) ? 1.5 : 0); if (s > best) { best = s; at = i; } } if (at > 0) { words[at - 1].brk = '-'; halve(a, at); halve(at, b); } };
  let a = 0; words.forEach((w, i) => { if (w.brk) { halve(a, i + 1); a = i + 1; } });
  words.forEach((w, i) => {
    const nx = words[i + 1], pv = words[i - 1], n0 = nx && !(w.brk && w.brk !== '-') ? nx.ph[0] : null, P0 = pv && !pv.brk ? pv.ph[pv.ph.length - 1] : null;
    if (pv && !pv.brk && (COMPOUND.has(pv.lw + ' ' + w.lw) || (pv.lw === 'no' && w.lw === 'one'))) w.acc = 0.15;
    if (w.lw === 'the' && n0 && /^[AEIOU]/.test(n0)) w.ph = ['DH', 'IY0']; if (w.lw === 'to' && n0 && /^[AEIOU]/.test(n0)) w.ph = ['T', 'UW0'];
    if (w.lw === 'and' && n0 && !/^[AEIOU]|^HH/.test(n0)) w.ph = ['AE0', 'N'];   // "and the" loses its D
    if (w.brk && w.brk !== '-' && !w.acc) w.acc = 0.5;   // a grammar word before a pause is spoken out: "a way in."
  });
  return words;
}

/** Flat phone list with syllable facts and American allophones. */
function phones(words) {
  const S = [];
  words.forEach((w, wi) => {
    const ph = w.ph.map(p => ({ p: p.replace(/\d/, ''), str: /\d/.test(p) ? +p.slice(-1) : 0 })), nuc = ph.map((s, i) => (isVow(s.p) ? i : -1)).filter(i => i >= 0); let syl = 0;
    ph.forEach((s, i) => { s.w = wi; s.wi = i === 0; s.wf = i === ph.length - 1; s.i = i; });
    nuc.forEach((v, j) => { let o = v; const lo = j ? nuc[j - 1] + 1 : 0; while (o > lo && (o - 1 === v - 1 ? ph[o - 1].p !== 'NG' : ONSET.has(ph.slice(o - 1, v).map(s => s.p).join(' ')) || j === 0)) o--; for (let i = o; i < (j + 1 < nuc.length ? ph.length : ph.length); i++) { ph[i].syl = j; ph[i].on = i < v; ph[i].nuc = v; } });
    ph.forEach(s => { const v = ph[s.nuc]; s.st = v ? v.str : 0; s.nsyl = nuc.length; s.acc = v && v.str === 1 ? w.acc : 0; });
    ph.forEach((s, i) => {
      const a = ph[i - 1], b = ph[i + 1];
      if (s.p === 'AH' && !s.str) s.p = 'AX'; if (s.p === 'IH' && !s.str && nuc.length > 1) s.p = 'IX'; if (s.p === 'ER' && !s.str) s.p = 'AXR';
      if (s.p === 'L' && !s.on) s.p = 'LX'; if (s.p === 'R' && !s.on && a && isVow(a.p)) s.p = 'RX';
      if (s.p === 'UW' && a && /^(T|D|N|S|Y|TH|R|L)$/.test(a.p)) s.p = 'YU';
      if ((s.p === 'T' || s.p === 'D') && a && b && (isVow(a.p) || a.p === 'R' || a.p === 'RX') && isVow(b.p) && !b.str && nuc.length > 1 && !(w.lw === 'protein')) s.p = 'DX';
      if (s.p === 'CH' || s.p === 'JH') { s.aff = 1; }
    });
    for (const s of ph) { if (s.aff) { const c = s.p === 'CH'; S.push({ ...s, p: c ? 'T' : 'D', pal: 1, wf: false }, { ...s, p: c ? 'SH' : 'ZH', aff: 2, wi: false }); } else S.push(s); }
    S[S.length - 1].brk = w.brk;
  });
  // the same consonant twice across a word joint becomes one long one
  for (let i = S.length - 1; i > 0; i--) if (S[i].p === S[i - 1].p && !isVow(S[i].p) && !S[i - 1].brk) { S[i].long = 1; S[i].wfPrev = 1; S.splice(i - 1, 1); }
  return S;
}

// ================================================================ timing ==================================================================
const PAUSE = { '-': 0, ',': 0.2, ':': 0.34, '.': 0.46, '?': 0.46, '!': 0.46 };
/** Segment lengths after Klatt: natural length squeezed towards a minimum by position, stress and neighbours. Fills t0, rel, t1 (seconds). */
function timing(S, words, rate) {
  let t = 0.05; const n = S.length;
  for (let i = 0; i < n; i++) {
    const s = S[i], a = S[i - 1], b = S[i + 1], w = words[s.w], v = isVow(s.p), D = v ? VOWEL[s.p] : CONS[s.p]; let inh = v ? D[1] : D.dur, min = v ? D[2] : D.min, k = 1, add = 0;
    // position: how close are we to a break?
    let brk = '', j = i; while (j < n && S[j].w === s.w) { if (S[j].brk !== undefined) brk = S[j].brk; j++; } const lastSyl = s.syl === s.nsyl - 1, fin = lastSyl && brk ? (brk === '-' ? 0.5 : 1) : 0; s.fin = fin; s.brkw = brk;
    const pre = a && !a.brk || a?.brk === '-' ? a : null, nxt = s.brk && s.brk !== '-' ? null : b;
    if (v) {
      k *= fin ? 1 + 0.32 * fin : 0.86; if (!lastSyl) k *= 0.88; if (s.nsyl > 2) k *= 0.88;
      if (!s.str) { k *= 0.72; min *= 0.7; } else if (s.str === 2) k *= 0.86; if (s.str === 1) k *= 1 + 0.16 * w.acc; if (FUNCTION.has(w.lw) && !fin) k *= 0.82;
      const c = nxt && !isVow(nxt.p) && (nxt.w === s.w || !nxt.on) ? nxt : null; if (c) { const vl = !voiced(c), kd = kind(c), q = vl ? (kd === 'stop' ? 0.72 : 0.8) : kd === 'fric' ? 1.25 : kd === 'stop' ? 1.14 : kd === 'nasal' ? 0.94 : 1; k *= fin ? q : 1 + (q - 1) * 0.55; }
      if (nxt && isVow(nxt.p)) k *= 1.08; if (c && /^(LX|RX)$/.test(c.p)) k *= 0.86;
    } else {
      if (fin && !s.on) k *= 1 + 0.35 * fin; if (!s.wi) k *= 0.88; if (!s.st) k *= 0.82; if (s.on && s.st === 1 && s.wi) k *= 1.1;
      const ca = pre && !isVow(pre.p), cb = nxt && !isVow(nxt.p); if (ca && cb) k *= 0.62; else if (ca || cb) k *= 0.78; if (s.long) k *= 1.45; if (s.aff === 2) k *= 0.85; if (s.pal) k *= 0.75;
    }
    let d = (inh - min) * k + min; if (k < 1 && !v) d = Math.max(min * 0.72, inh * k); if (!v || k >= 1) d = Math.max(d, min * 0.72);
    d *= v ? rate : 1 + (rate - 1) * 0.55; s.t0 = t;
    if (kind(s) === 'stop') {   // closure, then release: how much air follows depends on where it stands
      let r; const nk = kind(nxt), strong = s.on && (s.st === 1 || s.wi), afterS = pre && pre.p === 'S' && s.on && pre.w === s.w; s.asp = 0;
      if (s.pal) { r = 3; s.asp = D.v ? 0 : 0.6; } else if (D.v) r = !nxt ? 26 : nk === 'stop' || nk === 'nasal' || (nk === 'fric' && !s.on) ? 0 : D.vot;
      else if (!nxt) { r = 58; s.asp = 0.6; } else if (nk === 'stop' || nk === 'nasal' || (nk === 'fric' && nxt.p !== 'HH')) { r = nk === 'fric' ? 4 : 0; s.asp = 0.3; } else if (afterS) { r = D.vot * 0.3; s.asp = 0.15; } else if (strong) { r = D.vot * (nk === 'glide' ? 1.15 : 1); s.asp = 1; } else if (s.on) { r = D.vot * 0.6; s.asp = 0.6; } else { r = D.vot * (nk === 'glide' ? 0.55 : 0.45); s.asp = 0.4; }
      if (!nxt || r === 0) d *= 1.0; add = r / 1000 * (0.6 + 0.4 * rate); s.rel = t + d / 1000; if (r === 0) s.held = 1;
    }
    t += d / 1000 + add; s.t1 = t;
    if (s.brk) { const p = PAUSE[s.brk] * (0.5 + 0.5 * rate) * (i === n - 1 ? 0.35 : 1); s.gap = p; t += p; }
  }
  return t + 0.12;
}

// ================================================================ melody ==================================================================
/** Fujisaki model: a slow phrase swell plus a hump per accented syllable, added in log pitch. Smooth by construction, like real muscles. */
function melody(S, words, nF, V, seed) {
  const f = new Float64Array(nF), cmd = [], acc = [], r = rng(seed + 5), m = V.melody, al = 2.1, be = 17; let start = true, level = 1, count = 0;
  for (let i = 0; i < S.length; i++) {
    const s = S[i]; if (start) { cmd.push([s.t0 - 0.13, start === '-' ? 0.12 : start === ',' ? 0.26 : 0.42]); if (start !== '-') { level = 1; count = 0; } start = false; }
    if (isVow(s.p) && s.str === 1 && words[s.w].acc > 0) {
      let more = false; for (let j = s.w + 1; j < words.length && !(words[j - 1].brk && words[j - 1].brk !== '-'); j++) if (words[j].acc > 0.3) more = true;
      const nuclear = !more, w = words[s.w], A = w.acc * level * (nuclear ? 0.34 : count === 0 ? 0.3 : 0.21) * (0.92 + 0.16 * r()), end = s.t1 + (nuclear ? -0.02 : 0.015);
      acc.push([s.t0 - (nuclear ? 0.05 : 0.03), Math.max(s.t0 + 0.09, Math.min(end, s.t0 + 0.2)), A]); level *= 0.93; count++;
    }
    if (s.brk) { if (s.brk === ',' || s.brk === ':') acc.push([s.t1 - 0.13, s.t1 + 0.1, s.brk === ',' ? 0.2 : 0.1]); else if (s.brk === '?') acc.push([s.t1 - 0.2, s.t1 + 0.1, 0.45]); else if (s.brk === '-') acc.push([s.t1 - 0.1, s.t1 + 0.04, 0.07]); else cmd.push([s.t1 - 0.42, -0.2]); start = s.brk; }
  }
  const Gp = t => (t > 0 ? al * al * t * Math.exp(-al * t) : 0), Ga = t => (t > 0 ? Math.min(0.95, 1 - (1 + be * t) * Math.exp(-be * t)) : 0);
  for (let i = 0; i < nF; i++) { const t = i / FR; let y = 0; for (const [a, A] of cmd) y += A * Gp(t - a); for (const [a, b, A] of acc) if (t > a && t < b + 0.6) y += A * (Ga(t - a) - Ga(t - b)); f[i] = V.f0 * Math.exp(y * m) * (1 + 0.006 * Math.sin(t * 13.1 + 1) + 0.005 * Math.sin(t * 29.7)); }
  return f;
}

// ================================================================ gestures ================================================================
const key = (K, t) => { let i = 0; while (i < K.length - 2 && t >= K[i + 1].t) i++; return i; };
/** Turn timed phones into per-frame control tracks for simulate(). */
function score(S, words, total, V, seed) {
  const nF = Math.ceil(total * FR), z = () => new Float64Array(nF), g = { area: new Float32Array(nF * N), velum: z(), f0: melody(S, words, nF, V, seed), rd: z(), av: z(), ag: z(), asp: z(), fric: z(), fx: z(), ffc: z(), fq: z() };
  // --- tongue body and lips: vowels and glides set the path, other consonants bend it
  const strong = [], weak = [], velar = [];
  S.forEach((s, i) => {
    const d = s.t1 - s.t0, v = VOWEL[s.p], c = CONS[s.p];
    if (v) { const q = v[0].map(n => VEC[n]), lax = s.p === 'AX' ? 0.6 : s.p === 'IX' ? 0.8 : 1, on = Math.min(0.045, d * 0.33), off = Math.min(0.045, d * 0.3);
      if (q.length === 2) { const reach = clamp(d / 0.17, 0.5, 1), e = q[0].map((x, j) => lerp(x, q[1][j], reach)); strong.push({ t: s.t0 + on, v: q[0] }, { t: s.t0 + Math.max(on + 0.004, d * 0.36), v: q[0].map((x, j) => lerp(x, e[j], 0.08)) }, { t: s.t1 - Math.min(0.03, d * 0.18), v: e }); }
      else if (lax < 1) weak.push({ t: s.t0 + d * 0.5, v: q[0], wb: lax, wl: lax }); else strong.push({ t: s.t0 + on, v: q[0] }, { t: s.t1 - off, v: q[0] }); }
    else if (c.k === 'glide') { const hold = /X$/.test(s.p) ? 0.5 : 0.35, m = /X$/.test(s.p) ? 0.62 : 0.45; strong.push({ t: s.t0 + d * (m - hold * 0.4), v: VEC[c.shape] }, { t: s.t0 + d * (m + hold * 0.4), v: VEC[c.shape] }); }
    else if (c.shape) { const e = s.rel ?? s.t1; weak.push({ t: lerp(s.t0, e, 0.3), v: VEC[c.shape], wb: c.wb, wl: c.wl || 0 }, { t: lerp(s.t0, e, 0.85), v: VEC[c.shape], wb: c.wb, wl: c.wl || 0 }); }
  });
  if (!strong.length) strong.push({ t: 0, v: VEC.AX }); const at = (K, t, out) => { const i = key(K, t), a = K[i], b = K[i + 1]; if (!b || t <= a.t) { out.set(a.v); return; } let u = clamp((t - a.t) / Math.max(1e-4, b.t - a.t)); u = u * u * (3 - 2 * u); for (let j = 0; j < N; j++) out[j] = a.v[j] + (b.v[j] - a.v[j]) * u; };
  const body = strong.concat(weak.map(k => { const v = new Float64Array(N); at(strong, k.t, v); for (let j = 0; j < N; j++) { const w = X[j] > LIPX - DX ? k.wl : k.wb; v[j] += (k.v[j] - v[j]) * w; } return { t: k.t, v }; })).sort((a, b) => a.t - b.t);
  // --- closures and narrow gaps
  const G = [], vk = [[0, 0]], ramp = (K, t0, t1, v, a, b) => K.push([t0 - a, null], [t0, v], [t1, v], [t1 + b, null]);
  S.forEach((s, i) => {
    const c = CONS[s.p]; if (!c || !c.x) return; const nx = S[i + 1], pv = S[i - 1]; let x = c.x; if (s.pal) x = 14.4;
    if (x === 'velar') { const nb = [nx, pv].find(q => q && isVow(q.p)) || nx || pv, front = { IY: 1, IH: .85, IX: .8, EY: .85, EH: .6, AE: .55, YU: .5, ER: .35, AXR: .35, AX: .35, AY: .1, AW: .2, AH: .15, AA: 0, AO: 0, OW: 0, UW: 0, UH: .1, OY: 0 }[nb?.p] ?? (nx?.p === 'Y' ? 1 : 0.3); x = lerp(9.7, 11.9, front); }
    const stop = c.k === 'stop', end = stop ? s.rel : s.t1, nextOpen = stop && s.held && nx ? nx.t0 + 0.012 : end;
    G.push({ x, w: s.pal ? 0.9 : c.w, d: Math.sqrt(c.a), t0: s.t0, t1: nextOpen, on: (c.on - (pv && !isVow(pv.p) ? 8 : 0)) / 1000, off: c.off / 1000, c: s.pal ? CONS.SH : c, s });
  });
  // --- velum: opens before a nasal while the vowel still sounds, must be shut for a burst or hiss
  const vel = z(); S.forEach((s, i) => { if (kind(s) !== 'nasal') return; const pv = S[i - 1], nx = S[i + 1], lead = pv && !pv.brk && (isVow(pv.p) || kind(pv) === 'glide') ? 0.055 : 0.012, lag = nx && !s.brk && (isVow(nx.p) || kind(nx) === 'glide') ? 0.045 : 0.012, open = 0.42; for (let f = Math.max(0, Math.floor((s.t0 - lead) * FR)); f < Math.min(nF, (s.t1 + lag) * FR); f++) { const t = f / FR, a = clamp((t - s.t0 + lead) / (lead + 0.012)), b = clamp((s.t1 + lag - t) / (lag + 0.012)); vel[f] = Math.max(vel[f], open * Math.min(a, b)); } }); g.velum = vel;
  // --- vocal folds: strength and gap, as straight lines between points
  const av = [[0, 0]], ag = [[0, 0.1]], rd = [[0, V.rd + 0.5]], hush = [[0, 0]], quiet = z();   // hush: no air noise in the pauses
  S.forEach((s, i) => {
    const w = words[s.w], c = CONS[s.p], k = kind(s), pv = S[i - 1], pvo = pv && !(pv.brk && pv.brk !== '-') && voiced(pv), nx = s.brk && s.brk !== '-' ? null : S[i + 1], first = !pv || (pv.brk && pv.brk !== '-'), amp = isVow(s.p) ? (s.str === 1 ? 0.92 + 0.12 * w.acc : s.str === 2 ? 0.86 : 0.74) : k === 'nasal' ? 0.52 : c.k === 'glide' ? 0.68 : 0.7, d = s.t1 - s.t0, last = !nx;
    const soft = s.fin >= 1 ? 0.85 : 1, A = amp * soft;
    if (isVow(s.p) || k === 'glide' || k === 'nasal' || k === 'flap') {
      const attack = first ? 0.022 : 0.012, wake = pv && !voiced(pv) ? 0.018 : attack; av.push([s.t0 + (first || (pv && !voiced(pv)) ? 0 : 0.001), first ? 0.15 : pv && voiced(pv) ? av[av.length - 1][1] : 0.25], [s.t0 + Math.min(d * 0.5, wake + 0.012), A]); if (first) ag.push([s.t0 - 0.02, 0.04]); ag.push([s.t0 + 0.012, 0.045]);
      if (isVow(s.p) && s.wi && s.str && pv && !pv.brk && isVow(pv.p)) { av.push([s.t0 + 0.0005, 0.45 * A], [s.t0 + 0.028, A]); }   // a light catch between two vowels
      if (last) { av.push([s.t1 - Math.min(0.09, d * 0.45), A * 0.8], [s.t1 - 0.012, 0.12], [s.t1 + 0.03, 0]); ag.push([s.t1 - Math.min(0.08, d * 0.4), 0.06], [s.t1 + 0.03, 0.16]); } else { av.push([s.t1 - 0.004, A]); ag.push([s.t1 - 0.008, 0.045]); }
      rd.push([s.t0 + d * 0.5, V.rd + (s.str === 1 ? -0.1 * w.acc : 0.12) + 0.3 * s.fin * (s.brkw === '.' ? 1 : 0.6)]); if (last) rd.push([s.t1, V.rd + 1]);
    } else if (k === 'stop') {
      if (c.v) { const e = s.rel; av.push([s.t0 + 0.004, 0.62], [Math.max(s.t0 + 0.006, e - 0.004), 0.42]); ag.push([s.t0 + 0.01, 0.05], [e, 0.055]); if (last) { av.push([e + 0.012, 0.25], [s.t1, 0]); ag.push([s.t1, 0.14]); } }
      else { const e = s.rel, pk = 0.05 + 0.26 * s.asp; av.push([s.t0 + 0.001, pvo ? 0.5 : 0], [s.t0 + 0.016, 0]); ag.push([s.t0, 0.05], [Math.max(s.t0 + 0.005, lerp(s.t0, e, 0.5)), Math.max(0.09, pk * 0.8)], [e + 0.004, pk]); if (!s.held) { av.push([Math.max(e, s.t1 - 0.004), 0]); if (s.asp >= 0.5) ag.push([lerp(e, s.t1, 0.6), pk * 0.8]); ag.push([s.t1 + 0.004, last ? 0.12 : 0.06]); } }
    } else if (k === 'fric') {
      if (c.v) { const e = last ? 0.2 : 0.34; av.push([s.t0 + 0.012, 0.36], [s.t1 - 0.012, e]); ag.push([s.t0 + 0.01, 0.075], [s.t1 - 0.01, last ? 0.14 : 0.075]); if (last) { av.push([s.t1 + 0.015, 0]); } }
      else { av.push([s.t0 - 0.004, pvo ? 0.6 : 0], [s.t0 + 0.016, 0], [s.t1 - 0.003, 0]); ag.push([s.t0 - 0.02, pvo ? 0.05 : 0.12], [s.t0 + Math.min(0.03, d * 0.4), 0.26], [s.t1 - Math.min(0.022, d * 0.3), 0.24], [s.t1 + 0.012, last ? 0.12 : 0.05]); }
    } else if (k === 'h') { const inter = pv && !pv.brk && voiced(pv); av.push([s.t0, inter ? 0.5 : 0], [s.t0 + d * 0.5, inter ? 0.3 : 0.02], [s.t1 - 0.006, inter ? 0.4 : 0.1]); ag.push([s.t0, inter ? 0.08 : 0.15], [s.t0 + d * 0.45, 0.21], [s.t1 + 0.01, 0.05]); }
    if (first) hush.push([s.t0 - 0.03, 0], [s.t0 - 0.005, 1]); if (s.gap) { const e = s.t1 + s.gap; av.push([s.t1 + 0.035, 0], [e - 0.002, 0]); ag.push([s.t1 + 0.05, 0.14], [Math.max(s.t1 + 0.06, e - 0.03), 0.1]); hush.push([s.t1, 1], [s.t1 + 0.06, 0]); }
  });
  const line = (K, out) => { K.sort((a, b) => a[0] - b[0]); let i = 0; for (let f = 0; f < nF; f++) { const t = f / FR; while (i < K.length - 2 && t >= K[i + 1][0]) i++; const a = K[i], b = K[i + 1] || a; out[f] = t >= b[0] ? b[1] : a[1] + (b[1] - a[1]) * clamp((t - a[0]) / Math.max(1e-5, b[0] - a[0])); } };
  line(av, g.av); line(ag, g.ag); line(rd, g.rd); line(hush, quiet);
  // --- every millisecond: shape the tube, then let the air decide how loud the hiss and the voice are
  const v = new Float64Array(N); let Pc = 0, gi = 0;
  for (let f = 0; f < nF; f++) {
    const t = f / FR, o = f * N; at(body, t, v); for (let j = 0; j < N; j++) v[j] = Math.exp(v[j] * 0.5);   // diameter-like: root of area
    let act = null, best = 9; while (gi < G.length && G[gi].t1 + G[gi].off < t - 0.2) gi++;
    for (let q = gi; q < G.length && G[q].t0 - G[q].on < t; q++) {
      const G0 = G[q]; if (t > G0.t1 + G0.off) continue; const u = t < G0.t0 ? (t - G0.t0 + G0.on) / G0.on : t > G0.t1 ? 1 - (t - G0.t1) / G0.off : 1, am = t < G0.t0 ? 1 - Math.pow(1 - u, 1.4) : u; let mn = 9;
      const j0 = Math.max(0, Math.floor((G0.x - 2.4 * G0.w) / DX)), j1 = Math.min(N - 1, Math.ceil((G0.x + 2.4 * G0.w) / DX)); for (let j = j0; j <= j1; j++) { const b = am * Math.min(1, 1.3 * Math.exp(-(((X[j] - G0.x) / G0.w) ** 2))); v[j] += (Math.min(v[j], G0.d) - v[j]) * b; if (v[j] < mn) mn = v[j]; } if (mn < best) { best = mn; act = G0; }
    }
    let Ac = 9, ix = N - 1; for (let j = 0; j < N; j++) { const a = Math.max(4e-4, v[j] * v[j]); g.area[o + j] = a; if (j > IV + 1 && a < Ac) { Ac = a; ix = j; } }
    const A0 = g.ag[f], leak = Ac + vel[f] * 1.2, goal = A0 * A0 / (A0 * A0 + leak * leak); Pc += (goal - Pc) * (1 - Math.exp(-(A0 + Math.min(1, leak)) / 0.0011 / FR)); const Pg = Math.max(0, 1 - Pc), c = act && act.c.g ? act.c : { dx: 0.7, fc: 3000, q: 0.6, g: 1 };
    g.fric[f] = 0.5 * quiet[f] * V.hiss * c.g * Math.pow(Pc, 1.5) * Math.sqrt(Math.min(Ac, 0.4)) * (Ac < 6e-4 ? 0 : 1); g.fx[f] = Math.min(N - 1, ix + Math.max(1, Math.round(c.dx / DX))); g.ffc[f] = c.fc; g.fq[f] = c.q;
    g.asp[f] = 0.26 * quiet[f] * V.breath * Math.pow(Pg, 1.5) * Math.pow(Math.max(0, A0 - 0.02), 0.75) * (g.av[f] > 0.4 ? 0.6 : 1); g.av[f] *= Math.pow(Pg, 0.8);
  }
  return { g, nF, G };
}

// ================================================================ the narrator ============================================================
/**
 * Speak one line.
 * opts: maxDur (s; the pace adapts so the line fits), seed, and anything in VOICE.
 * Returns { samples: Float32Array mono 48 kHz, peak 0.8, words: [{word, start, end}], phones: [{p, start, end}], f0: Float64Array at 1 kHz }.
 */
export function synthLine(text, opts = {}) {
  const V = { ...VOICE, ...opts }, seed = opts.seed ?? 1, words = plan(text), S = phones(words); if (!S.length) return { samples: new Float32Array(FS / 10), words: [], phones: [], f0: new Float64Array(100) };
  let rate = V.rate, total = timing(S, words, rate); if (opts.maxDur && total > opts.maxDur) { let lo = 0.6, hi = rate; for (let i = 0; i < 24; i++) { rate = (lo + hi) / 2; (timing(S, words, rate) > opts.maxDur ? (hi = rate) : (lo = rate)); } rate = lo; total = timing(S, words, rate); }
  const { g, nF } = score(S, words, total, V, seed), x = simulate(g, nF, { seed }), y = finish(x);
  return { samples: y, rate, f0: g.f0, score: opts.debug ? g : undefined, words: words.map((w, i) => { const q = S.filter(s => s.w === i); return { word: w.word, start: q[0]?.t0 ?? 0, end: q[q.length - 1]?.t1 ?? 0 }; }), phones: S.map(s => ({ p: s.p, start: s.t0, end: s.t1, rel: s.rel, stress: s.str })) };
}
/** Remove rumble, set the peak to 0.8, fade the ends. */
function finish(x) {
  const y = new Float32Array(x.length), a = Math.exp(-2 * Math.PI * 55 / FS); let l = 0, h = 0, m = 1e-9; for (let i = 0; i < x.length; i++) { h = a * (h + x[i] - l); l = x[i]; y[i] = h; }
  for (let i = 0; i < y.length; i++) m = Math.max(m, Math.abs(y[i])); const k = 0.8 / m, F = 240; for (let i = 0; i < y.length; i++) y[i] *= k * Math.min(1, i / F, (y.length - 1 - i) / F); return y;
}
