// Plan of the cord in the XZ plane. Pure 2D distance functions, shared by every part so all pieces fit together.
// Axes: +Y towards the head, +Z front (ventral), -X the person's right. 1 unit is about 2 mm. The cut face is at y = 0.
import { noise3, rng, smooth, lerp } from '../../../engine/math.js';
import { smin, smax } from '../../../engine/sdf.js';

export const AX = 3.25, BZ = 2.0;                  // half width and half depth of the cervical enlargement: a wide, flat oval
export const FISSURE = 0.50;                       // z where the front median fissure ends (just in front of the grey commissure)
export const LCST = [2.22, -0.66], ACST = [0.30, 1.30];   // lateral and front corticospinal tract centres, for +X; mirror for -X
export const SULCUS_V = 1.30, SULCUS_D = 1.42;     // |x| where the front and back rootlets meet the surface
export const WATER = -1.42;                        // level of the fluid around the cord
export const HERO = [-1.50, 0.050, 0.52], HERO_R = 0.105;   // the neuron we dive into: hand's pool, person's right. Centre and body radius
/** Motor axons cross the front white matter in five thin bundles, for +X: [start at the horn, end on the rim]. */
export const BUNDLES = [[[.74, 1.34], .98], [[.98, 1.40], 1.15], [[1.24, 1.40], 1.32], [[1.50, 1.28], 1.49], [[1.76, 1.02], 1.68]];

export const CANAL = [0, 0.05, 0.088, 0.060];     // central canal: x, z, half width, half depth
export const LEVELS = 7, STEP = 0.66;              // rootlets per root and their spacing down the cord

/** 2D tapered capsule. */
const cap = (x, z, ax, az, bx, bz, ra, rb) => { const dx = bx - ax, dz = bz - az, px = x - ax, pz = z - az, l = dx * dx + dz * dz || 1e-9; let h = (px * dx + pz * dz) / l; h = h < 0 ? 0 : h > 1 ? 1 : h; return Math.hypot(px - dx * h, pz - dz * h) - ra - (rb - ra) * h; };
const ell = (x, z, cx, cz, a, b) => { const u = (x - cx) / a, v = (z - cz) / b, k0 = Math.hypot(u, v), k1 = Math.hypot(u / a, v / b); return k1 < 1e-9 ? -Math.min(a, b) : k0 * (k0 - 1) / k1; };

/** Exact distances; `cord2` and `grey2` below are fast table look-ups of these. */
export function cord2x(x, z) {
  const ax = Math.abs(x); let d = ell(x, z, 0, 0, AX, BZ) + 0.035 * noise3(x * 0.8, z * 0.8, 3.1);
  const w = x + 0.05 * Math.sin(z * 3.1) * (z > 0 ? 1 : 0);                                    // the fissure is not ruler-straight
  d = smax(d, -cap(w, z, 0, BZ + 0.4, 0, FISSURE + 0.05, 0.13, 0.034), 0.20);                  // front median fissure
  d = smax(d, -cap(x, z, 0, -BZ - 0.4, 0, -BZ + 0.06, 0.10, 0.03), 0.18);                      // back median sulcus: only a shallow groove
  d = smax(d, -(Math.hypot(ax - SULCUS_D, z + BZ * Math.sqrt(1 - (SULCUS_D / AX) ** 2)) - 0.08), 0.18);
  d = smax(d, -(Math.hypot(ax - SULCUS_V, z - BZ * Math.sqrt(1 - (SULCUS_V / AX) ** 2)) - 0.05), 0.18);
  return smax(d, -(Math.hypot(ax - 0.62, z + BZ * 0.98) - 0.04), 0.14);                         // back intermediate sulcus
}
function grey2x(x, z) {
  const q = 0.050 * noise3(x * 1.7, z * 1.7, 9.4) + 0.022 * noise3(x * 5.2, z * 5.2, 2.7), ax = Math.abs(x + 0.03 * noise3(x, z, 6));
  let d = ell(ax, z, 1.14, 0.78, 0.74, 0.56);                                                   // broad front horn
  d = smin(d, ell(ax, z, 1.58, 0.42, 0.45, 0.40), 0.35);                                        // its outer-back bulge: where the hand's pool lives
  d = smin(d, cap(ax, z, 0.82, 0.25, 0.86, -0.25, 0.42, 0.33), 0.30);                           // intermediate zone
  d = smin(d, cap(ax, z, 0.90, -0.30, 1.20, -0.98, 0.27, 0.155), 0.24);                         // slim back horn
  d = smin(d, cap(ax, z, 1.20, -0.98, 1.31, -1.36, 0.19, 0.12), 0.12);                          // its rounded cap
  d = smin(d, cap(ax, z, 0, 0.05, 0.75, 0.05, 0.14, 0.24), 0.26);                               // commissure around the central canal
  return d + q;
}
/** Bilinear table of a 2D function: built once, then cheap enough to call a million times. */
export function table(fn, x0, x1, z0, z1, h) { const nx = Math.ceil((x1 - x0) / h) + 1, nz = Math.ceil((z1 - z0) / h) + 1, T = new Float32Array(nx * nz); for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) T[j * nx + i] = fn(x0 + i * h, z0 + j * h); return (x, z) => { let u = (x - x0) / h, v = (z - z0) / h; u = u < 0 ? 0 : u > nx - 1.001 ? nx - 1.001 : u; v = v < 0 ? 0 : v > nz - 1.001 ? nz - 1.001 : v; const i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * nx + i; return (T[o] * (1 - a) + T[o + 1] * a) * (1 - b) + (T[o + nx] * (1 - a) + T[o + nx + 1] * a) * b; }; }
/** Signed distance to the outline of the cord (negative inside). */
export const cord2 = table(cord2x, -3.5, 3.5, -2.4, 2.4, 0.02);
/** Signed distance to the grey-matter butterfly (negative inside). */
export const grey2 = table(grey2x, -2.3, 2.3, -1.8, 1.7, 0.0125);
/** 0..1: how much a point belongs to the front horn. */
export const frontness = z => smooth(0.02, 0.44, z);

/** Points of motor bundle k (0..4) on side s (-1 = the person's right), from the horn to the rim. */
export function bundle(k, s) { const [[ax, az], ex] = BUNDLES[k], e = onSurface(s * ex, BZ * Math.sqrt(1 - (ex / AX) ** 2)), m = t => [lerp(s * ax, e.x, t) + .035 * Math.sin(t * 5 + k * 2 + s) * (1 - smooth(.25, .95, t)), lerp(az, e.z, t)]; return { pts: [m(0), m(.35), m(.7), [e.x, e.z]], e }; }
const LINES = [-1, 1].flatMap(s => BUNDLES.map((_, k) => bundle(k, s).pts));
/** 0..1: soft furrow under the motor bundles. */
export const furrow = table((x, z) => { if (z < .7) return 0; let d = 9; for (const p of LINES) for (let i = 0; i < 3; i++) d = Math.min(d, cap(x, z, ...p[i], ...p[i + 1], 0, 0)); return Math.exp(-((d / .062) ** 2)) * smooth(.02, .12, grey2x(x, z)); }, -2.3, 2.3, .6, 2.1, .02);

/** Closed outline as evenly spaced points {x,z,nx,nz,s}: walks along the zero line of cord2. */
export function outline(ds = 0.016) {
  const g = (x, z) => { const e = 1e-3, a = cord2x(x + e, z) - cord2x(x - e, z), b = cord2x(x, z + e) - cord2x(x, z - e), l = Math.hypot(a, b) || 1; return [a / l, b / l, l / (2 * e)]; };
  const snap = p => { for (let i = 0; i < 4; i++) { const n = g(...p), d = cord2x(...p) / Math.max(0.3, n[2]); p = [p[0] - n[0] * d, p[1] - n[1] * d]; } return p; };
  let p = snap([AX, 0.01]); const P = [], start = p;
  for (let i = 0; i < 6000; i++) { const n = g(...p); P.push({ x: p[0], z: p[1], nx: n[0], nz: n[1], s: i * ds }); const m = [p[0] - n[1] * ds * 0.5, p[1] + n[0] * ds * 0.5], q = g(...m); p = snap([p[0] - q[1] * ds, p[1] + q[0] * ds]); if (i > 50 && Math.hypot(p[0] - start[0], p[1] - start[1]) < ds * 0.75) break; }
  P.length_ = P.length * ds; return P;
}
/** Point on the outline with its outward normal, nearest to the direction from the centre through (x,z). */
export function onSurface(x, z, off = 0) {
  let lo = 0.55, hi = 1.6; const l = Math.hypot(x / AX, z / BZ), u = x / l, v = z / l; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; cord2x(u * m, v * m) < 0 ? lo = m : hi = m; }
  const px = u * lo, pz = v * lo, e = 0.01, a = cord2x(px + e, pz) - cord2x(px - e, pz), b = cord2x(px, pz + e) - cord2x(px, pz - e), k = Math.hypot(a, b) || 1; return { x: px + a / k * off, z: pz + b / k * off, nx: a / k, nz: b / k };
}

/** How motor bundle k leaves the cord: it bends over the rim, hugs the flank and lets go. Shared by the thin axons and the root filament that gathers them. */
export function exitPath(k, s) { const { e } = bundle(k, s), at = (o, y, dx = 0) => [e.x + e.nx * o + s * dx, y, e.z + e.nz * o]; return [at(-.085, -.018), at(.000, -.040), at(.036, -.095, .012), at(.070, -.185, .050), at(.120, -.29, .125)]; }
/** Where nerve filaments leave (kind 0, front) or enter (kind 1, back) the flank below the cut: five per rootlet, in one loose row. */
export const ENTRIES = [-1, 1].flatMap(s => [0, 1].flatMap(kind => Array.from({ length: LEVELS }, (_, k) => k).filter(k => kind || k).flatMap(k => [0, 1, 2, 3, 4].map(j => {
  const w = kind ? SULCUS_D + .012 * Math.sin(j * 5 + k) : SULCUS_V + [0, .12, -.08, .15, .02, .10, -.05][k] + .075 * Math.sin(j * 2.4 + k * 1.7), z = (kind ? -1 : 1) * BZ * Math.sqrt(1 - (w / AX) ** 2), p = onSurface(s * w, z);
  return { ...p, y: -.10 - k * STEP - (kind ? .22 : 0) + (.5 - j / 4) * .50, s, kind, k, j };
}))));

const LONG = 0.30, WIDE = 1.75;                    // bundle shape: smaller LONG = longer wedges that point at the centre, larger WIDE = narrower
/** Bundles of white matter: slim wedges between fine septa that run from the surface towards the butterfly, like a cut silk cable. */
export function fascicles(seed = 11, count = 900, gap = 0.118) {
  const r = rng(seed), S = [], H = 0.42, NX = 36, key = (x, z) => Math.floor((x + 4) / H) + NX * Math.floor((z + 4) / H), bins = new Map(), near = new Map(); let guard = 0;
  const around = (x, z, B = bins) => { const k = key(x, z), L = []; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const b = B.get(k + i + NX * j); if (b) L.push(...b); } return L; }, dist = (q, x, z) => { const dx = x - q.x, dz = z - q.z; return Math.hypot((dx * q.ux + dz * q.uz) * LONG, (-dx * q.uz + dz * q.ux) * WIDE); };
  while (S.length < count && guard++ < 16000) {
    const x = r.range(-AX, AX), z = r.range(-BZ, BZ); if (cord2(x, z) > -0.03 || grey2(x, z) < 0.03) continue; if (around(x, z).some(i => dist(S[i], x, z) < gap * (.85 + .4 * S[i].h))) continue;
    const e = 0.03, gx = cord2(x + e, z) - cord2(x - e, z), gz = cord2(x, z + e) - cord2(x, z - e), l = Math.hypot(gx, gz) || 1, k = key(x, z); (bins.get(k) || bins.set(k, []).get(k)).push(S.length); S.push({ x, z, ux: gx / l, uz: gz / l, k: r(), h: r() });
  }
  /** → [distance to the nearest septum, bundle index, strength of that septum: most are faint, a few are deep] */
  return { sites: S, at(x, z) { const k = key(x, z); let L = near.get(k); if (!L) near.set(k, L = around(x, z)); let a = 9, b = 9, id = 0, jd = 0; for (const i of L) { const d = dist(S[i], x, z); if (d < a) { b = a; jd = id; a = d; id = i; } else if (d < b) { b = d; jd = i; } } const q = Math.abs(Math.sin((id + 1) * (jd + 1) * 12.9898) * 43758.5453) % 1; const calm = smooth(.95, 1.35, z) * smooth(1.05, .75, Math.abs(x)); return [(b - a) * 0.5, id, (0.22 + 0.78 * q * q) * (1 - .72 * calm)]; } };      // calm: the crowded corner beside the front fissure
}
/** 0..1: how much a point belongs to the pink motor tracts from the brain (side column, front column). */
export const inTract = (x, z) => { const a = Math.abs(x), l = 1 - smooth(0.24, 0.52, Math.hypot((a - LCST[0]) * 0.95, (z - LCST[1]) * 1.2)), v = 1 - smooth(0.08, 0.22, Math.hypot(a - ACST[0], (z - ACST[1]) * 0.45)); return Math.max(l, v * .8); };

/** Shader helpers shared by the parts. deep: light fades below the fluid. wet: tints what lies under the fluid. cold: the ill look. */
export const GLSL = `
const float WATER=${WATER.toFixed(2)};
/* Relief from noise by real taps, not screen derivatives, so it stays smooth up close. S = noise scale per axis, k = height in world units. */
vec3 relief(vec3 N,vec3 P,vec3 S,float k){float m=max(S.x,max(S.y,S.z)),px=(length(dFdx(P))+length(dFdy(P)))*m;k*=1.-smoothstep(.35,1.3,px);if(k<1e-5)return N;vec3 T=normalize(cross(N,abs(N.y)<.9?vec3(0,1,0):vec3(1,0,0))),B=cross(N,T);float e=.25/m,h=vnoise(P*S);return normalize(N-k/e*((vnoise((P+T*e)*S)-h)*T+(vnoise((P+B*e)*S)-h)*B));}
/* 1 above the fluid, falling to 0 far below it */
float deep(float y){return smoothstep(-6.5,WATER,y);}
/* what the fluid does to a colour below its surface */
vec3 wet(vec3 c,float y){float d=max(WATER-y,0.);return mix(c,mix(vec3(.62,.10,.42),vec3(.10,.14,.62),1.-exp(-d*.55))*(.30+dot(c,vec3(.33))),1.-exp(-d*.70));}
vec3 cold(vec3 c,vec3 tint,float k){return mix(c,vec3(dot(c,vec3(.3,.5,.2)))*tint,k);}
`;
/** The horns light up as a wave that starts in the hand's pool. Needs the uniforms uGlow (how far the wave has come) and uDim (how strong the light is). */
export const WAVE = `float glowAt(vec3 P){float d=length(vec2(abs(P.x)-1.62,P.z-.34))/1.75;return uDim*smoothstep(d,d+.34,uGlow*1.34);}`;
