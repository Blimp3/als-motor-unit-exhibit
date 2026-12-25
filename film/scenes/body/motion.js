// How the person moves: breath and weight shift, a planted walk, the right arm rising, the hand closing.
// pose(t, p) is a pure function: walk / raise / close can be mixed freely. All angles below are in degrees.
import { quat, clamp, lerp, smooth, smoother, norm, sub, add, mul, mad, dot, len, cross, noise3, TAU } from '../../../engine/math.js';
import { joint, HAND_DIR } from './rig.js';

export const GAIT = { T: 1.05, stride: 1.22, strike: 0.305, stance: 0.62, stopTime: 1.5 };   // seconds per full cycle, metres per cycle, ankle ahead of the hip at heel strike, share of the cycle on the ground, seconds to slow down
const V0 = GAIT.stride / GAIT.T, D2R = Math.PI / 180, X = [1, 0, 0], Y = [0, 1, 0], Zx = [0, 0, 1];
const rx = a => quat.axis(X, a * D2R), ry = a => quat.axis(Y, a * D2R), rz = a => quat.axis(Zx, a * D2R), ra = (v, a) => quat.axis(v, a * D2R), Q = (...q) => q.reduce((a, b) => quat.mul(a, b)), conj = q => [-q[0], -q[1], -q[2], q[3]];
const DR = [-HAND_DIR[0], HAND_DIR[1], 0], NR = [-HAND_DIR[1], HAND_DIR[0] * -1, 0];             // right arm axis (rest) and right palm normal

// ---- the walk --------------------------------------------------------------------------------
// The feet are planted: every footfall is a fixed place on the ground and the pelvis passes over it. With p.stopAt the person
// really travels (ending at the origin at that time); without it the same gait runs on the spot.
const travelAt = (t, stop) => { if (stop == null) return V0 * t; const d = GAIT.stopTime, q = clamp((t - stop + d) / d); return t < stop - d ? -V0 * d / 2 + V0 * (t - stop + d) : V0 * d * (q - q * q * q + q * q * q * q / 2) - V0 * d / 2; };
const speedAt = (t, stop) => stop == null ? 1 : 1 - smooth(stop - GAIT.stopTime, stop, t);
const HEEL = [-.050, -.088], BALL = [.118, -.070];                                              // pivots seen from the ankle: [forwards, up]
const pivot = (z, y, P, deg) => { const c = Math.cos(deg * D2R), s = Math.sin(deg * D2R), a = -P[0], b = -P[1]; return [z + P[0] + a * c + b * s, y + P[1] - a * s + b * c, deg]; };   // positive = heel up
function stance(z0, u, k) { const up = smooth(.33, .66, u) * smooth(.33, .66, u) * 60 * k, toe = -20 * k * (1 - smooth(0, .12, u)); return up > 0 ? pivot(z0, .088, BALL, up) : pivot(z0, .088, HEEL, toe); }
/** Ankle [z, y, pitch] of one foot in travel space. side: 0 right (strikes at whole cycles), .5 left. */
function footAt(t, side, stop) {
  const T = GAIT.T, last = stop == null ? Infinity : stop - .36, base = stop == null ? 0 : last - T * .5 * (side ? 0 : 1), t0 = stop == null ? side * T : base;   // the left foot takes the last step
  let k = Math.floor((t - t0) / T + 1e-9); if (stop != null) k = Math.min(k, 0); const tk = t0 + k * T, u = (t - tk) / T, plant = s => travelAt(s + GAIT.strike / V0, stop), amp = s => clamp((plant(s) - plant(s - T)) / GAIT.stride);
  if (stop != null && k === 0) return stance(plant(tk), Math.min(u, .32), amp(tk));
  if (u < GAIT.stance) return stance(plant(tk), u, amp(tk + T));
  const s = (u - GAIT.stance) / (1 - GAIT.stance), A = stance(plant(tk), GAIT.stance, amp(tk + T)), B = stance(plant(tk + T), 0, amp(tk + T)), a = amp(tk + T), e = s * s * (3 - 2 * s) * .75 + s * .25, h = smooth(0, 1, s);
  return [lerp(A[0], B[0], e), lerp(A[1], B[1], h) + (.052 * a + .012) * Math.sin(Math.PI * Math.pow(s, .8)) ** 1.3, lerp(A[2], 4, smooth(0, .55, s)) + (B[2] - 4) * smooth(.45, .95, s)];
}

/** The footfalls of a walk that ends at `stop`: [{t, x, z, side}] newest first. For ripples, sounds and camera timing. */
export const footfalls = (stop, n = 24) => Array.from({ length: n }, (_, j) => { const t = stop - .36 - j * GAIT.T / 2, side = j % 2 ? -1 : 1; return { t, x: side * .095, z: travelAt(t + GAIT.strike / V0, stop) + .03, side }; });
export const travel = travelAt;

// ---- legs: two-bone inverse kinematics --------------------------------------------------------
const legs = {}; for (const S of ['L', 'R']) { const h = joint('thigh' + S), k = joint('shin' + S), a = joint('foot' + S); legs[S] = { h, k, a, l1: len(sub(k, h)), l2: len(sub(a, k)), d1: norm(sub(k, h)), d2: norm(sub(a, k)) }; }
const PEL = joint('pelvis');
/** Bend one leg so its ankle reaches `ankle` (body space) with foot rotation qf, for a pelvis at offset `o` with rotation qp. */
function leg(S, q, o, qp, ankle, qf) {
  const L = legs[S], hip = add(add(PEL, o), quat.rot(qp, sub(L.h, PEL))), v = quat.rot(conj(qp), sub(ankle, hip)), max = L.l1 + L.l2; let d = len(v); const dir = mul(v, 1 / d), s = .985 * max; if (d > s) d = s + (max - s) * (1 - Math.exp(-(d - s) / (max - s)));
  const a = (L.l1 * L.l1 - L.l2 * L.l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, L.l1 * L.l1 - a * a)), pole = [S === 'L' ? .10 : -.10, 0, 1], b = norm(sub(pole, mul(dir, dot(pole, dir)))), knee = mad(mul(dir, a), b, h);
  const qt = quat.between(L.d1, norm(knee)), qs = quat.between(L.d2, quat.rot(conj(qt), norm(sub(mul(dir, d), knee)))); q['thigh' + S] = qt; q['shin' + S] = qs; q['foot' + S] = Q(conj(Q(qp, qt, qs)), qf);
}

// ---- hand ------------------------------------------------------------------------------------
// Everything is worked out for the right hand; the left hand is its mirror image.
const FN = ['index', 'middle', 'ring', 'little'];
const OPEN = { index: [7, 12, 6], middle: [10, 14, 8], ring: [14, 18, 9], little: [17, 20, 10] }, FIST = { index: [88, 106, 60], middle: [92, 106, 62], ring: [94, 104, 62], little: [96, 100, 58] };
const START = { little: 0, ring: .085, middle: .175, index: .265 }, SPAN = .60;                       // the fingers close one after another, little finger first
const inHand = v => norm(add(add(mul(DR, v[0]), mul(Zx, v[1])), mul(NR, v[2]))), jn = n => joint(n);
/** Rotation that takes a bone direction and its pad direction to new ones. */
const aim = (a0, p0, a1, p1) => { const q = quat.between(a0, a1), u = quat.rot(q, p0), pu = norm(sub(u, mul(a1, dot(u, a1)))), pv = norm(sub(p1, mul(a1, dot(p1, a1)))); return Q(quat.axis(a1, Math.atan2(dot(cross(pu, pv), a1), dot(pu, pv))), q); };
/** Thumb poses, written in the hand's own frame [along the hand, towards the thumb, out of the palm]: direction of each bone and of its pad. */
const thumbPose = rows => { const J = [jn('thumb1R'), jn('thumb2R'), jn('thumb3R')], rest = [norm(sub(J[1], J[0])), norm(sub(J[2], J[1])), norm(add(mul(DR, .026), mul(Zx, .008)))], pad = inHand([0, -.8, .6]), T = rows.map(([b, p], i) => aim(rest[i], pad, inHand(b), inHand(p))); return [T[0], Q(conj(T[0]), T[1]), Q(conj(T[1]), T[2])]; };
const TH_OPEN = thumbPose([[[.80, .52, .30], [.3, -.75, .60]], [[.88, .38, .28], [.2, -.8, .55]], [[.95, .24, .12], [.1, -.85, .5]]]);
const TH_OVER = thumbPose([[[.66, .36, .66], [.2, -.86, .20]], [[.80, .20, .56], [.1, -.92, -.10]], [[.86, -.12, .48], [-.1, -.9, -.3]]]);       // half way: standing in front of the palm
const TH_FIST = thumbPose([[[.70, .26, .68], [.2, -.90, -.10]], [[.74, -.12, .68], [.1, -.75, -.60]], [[.26, -.94, .20], [-.15, -.05, -1]]]);
const mirrorQ = q => [q[0], -q[1], -q[2], q[3]];
/** digits (optional): [thumb, index, middle, ring, little], each 0 open .. 1 closed, instead of one common `close`. For a hand that does not get all the way. */
function hand(q, S, close, spread, t, digits = null) {
  const sq = Math.max(0, close - 1), seed = S === 'R' ? 4 : 9, put = (n, v) => { q[n + S] = S === 'R' ? v : mirrorQ(v); };
  FN.forEach((f, i) => { const c = digits ? START[f] + SPAN * digits[i + 1] : close, k = smoother(START[f], START[f] + SPAN, c), lead = [smoother(START[f] + .06, START[f] + SPAN + .02, c), k, smoother(START[f] - .02, START[f] + SPAN - .06, c)], live = 1.6 * noise3(t * .45 + i * 7.3, i * 3.1, seed) * (1 - k);
    const sp = [5, 1, -3.5, -8][i] * spread * (1 - k) + [-3, -.5, 1.5, 3.5][i] * k;                  // fan when open, gather when closed
    for (let j = 0; j < 3; j++) { const a = lerp(OPEN[f][j], FIST[f][j], lead[j]) + live * (j ? 1.4 : 1) + sq * 14; put(f + (j + 1), j ? rz(a) : Q(ra(NR, -sp), rz(a))); } });
  const ct = digits ? digits[0] : close, o = smoother(.12, .74, ct), c = smoother(.58, 1, ct), live = ra(NR, 1.3 * noise3(t * .4, 2, seed) * (1 - c));
  for (let j = 0; j < 3; j++) put('thumb' + (j + 1), Q(live, quat.slerp(quat.slerp(TH_OPEN[j], TH_OVER[j], o), TH_FIST[j], c), j === 2 ? ra(NR, sq * 12) : [0, 0, 0, 1]));
}

// ---- the whole pose --------------------------------------------------------------------------
export const STANCE = { L: { x: .118, z: .020, out: 6 }, R: { x: -.118, z: -.070, out: 9 } };        // where the feet rest
export function pose(t, p) {
  const q = {}, stop = p.stopAt ?? null, w = clamp(p.walk ?? 0) * speedAt(t, stop), W = clamp(p.walk ?? 0), i = 1 - w, k = clamp(p.raise ?? 0), T = GAIT.T;
  const ph = stop == null ? t / T : (t - (stop - .36 - T * .5)) / T, c1 = Math.cos(TAU * ph), s1 = Math.sin(TAU * ph), c2 = Math.cos(2 * TAU * (ph - .06)), lag = Math.cos(TAU * (ph - .045));
  // breath and slow weight shift
  const br = Math.sin(TAU * t / 4.3), sway = Math.sin(t * .62) * .6 + Math.sin(t * .37 + 1.3) * .4, drift = (a, b) => noise3(t * .21 + a, b, .5);
  // pelvis
  const walkTo = stop == null ? 0 : travelAt(t, stop), P = [w * -.020 * Math.sin(TAU * (ph - .05)) + i * (.010 + .010 * sway), -.012 - w * (.007 + .014 * c2) - i * .003 * Math.abs(sway), i * -.020];
  const qp = Q(ry(w * 5 * c1 + i * (-2 + 1.2 * drift(1, 3))), rz(w * -3.2 * Math.sin(TAU * (ph - .03)) + i * (1.3 + .9 * sway)), rx(w * 2 + i * .5));
  // feet: planted steps, or the resting stance
  for (const [S, off] of [['R', 0], ['L', .5]]) {
    const st = STANCE[S], g = W > 0 ? footAt(t, off, stop) : [0, .088, 0], z0 = stop == null ? g[0] - V0 * t : g[0] - walkTo, m = stop == null ? W : W > 0 ? 1 : 0, zr = stop == null ? st.z : st.z;
    const narrow = 1 - .30 * w, f = [lerp(st.x, st.x * narrow, m), lerp(.088, g[1], m), lerp(zr, z0, m)], sgn = S === 'L' ? 1 : -1;
    leg(S, q, P, qp, f, Q(ry(sgn * (lerp(st.out, 5, w) - 5.6)), rx(m * g[2])));
  }
  // trunk: shoulders turn against the hips, the head stays level
  const cy = -11 * w * lag + i * (2.4 * drift(5, 1) + 1.5) + k * 3.5, cr = 4.2 * w * Math.sin(TAU * (ph - .03)) - i * (1.7 + 1.1 * sway), lean = w * 2.2 - i * .3;
  q.spine1 = Q(ry(cy * .30), rz(cr * .4), rx(lean * .4 - .3 * br)); q.spine2 = Q(ry(cy * .35), rz(cr * .4), rx(lean * .3 - .5 * br)); q.chest = Q(ry(cy * .35), rz(cr * .2), rx(-lean * .3 - .6 * br - k * 1.5));
  q.neck = Q(ry(-cy * .35 - w * 1.5 * c1), rz(-cr * .1), rx(w * 1.4 * c2 + .5 * br + 2)); q.head = Q(ry(-cy * .30 - w * 2 * c1 + i * 3 * drift(8, 2) - k * 6), rz(-cr * .05 + i * 1.2 * drift(3, 6) - k * 1.5), rx(-w * 1.6 * c2 + .4 * br - 3 + i * 1.6 * drift(9, 9) + k * 5));
  // p.look = [turn, lift] in degrees: the face turns (positive = towards the person's left) and comes up; the chest follows a little
  if (p.look) { const [turn, lift] = p.look; q.chest = Q(ry(turn * .10), q.chest); q.neck = Q(ry(turn * .32), q.neck, rx(-lift * .4)); q.head = Q(ry(turn * .58), q.head, rx(-lift * .6)); }
  // arms: swing opposite to the legs, forearm trailing a little
  for (const S of ['L', 'R']) {
    const m = S === 'L' ? 1 : -1, f = m * lag, fl = m * Math.cos(TAU * (ph - .10)), K = S === 'R' ? k : 0;
    q['clav' + S] = Q(ry(m * w * -2.5 * f), rz(m * (1.0 * br + (S === 'R' ? 5 * K : 0))));
    const A = Q(rx(-(w * (3 + 13.5 * f) + i * (1 + 1.2 * drift(m * 4, 7)))), rz(m * -(15.5 - .6 * br + w * 1.5)), ra(HAND_DIR.map((v, j) => j ? v : v * m), m * 8));
    const e = 12 * i + w * (18 + 11 * fl), F = rx(-e);
    if (S === 'L') { q.uarmL = A; q.farmL = F; q.handL = Q(rz(-3), rx(-4 + 2 * w * fl)); }
    else {
      const live = [drift(12, 4), drift(14, 5)], up = Q(rx(-34 - 1.2 * live[0]), rz(6 + 1.5 * live[1]), ra(DR, -16)), tw = -80 * K, ee = lerp(e, 124 + 1.5 * live[0], K);
      q.uarmR = quat.slerp(A, up, K); q.farmR = Q(rx(-ee), ra(DR, tw * .5)); q.handR = Q(ra(DR, tw * .5), rz(lerp(3, -7 + 12 * smooth(.2, 1, p.close ?? 0), K)), rx(lerp(-4 + 2 * w * fl, 3, K)));
    }
  }
  hand(q, 'L', .20 + .03 * w, .2, t); hand(q, 'R', Math.max(p.close ?? 0, .20 * (1 - k)), lerp(.2, .8, k), t, p.digits);      // a resting hand is never flat: the little finger curls most
  // place it in the world: turn about the vertical axis through the origin, then travel
  const yaw = quat.axis(Y, p.yaw ?? 0), at = quat.rot(yaw, add(add(PEL, P), [0, 0, walkTo * (W > 0 ? 1 : 0)])); q.root = sub(at, PEL); q.rootRot = Q(yaw, qp);
  return q;
}
