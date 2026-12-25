// Camera maths shared by the film, the Studio and the final render. Two jobs:
//   offset(camera, o)   small hand-made changes saved from the Studio (film/tweaks.json, "shots")
//   handoff(...)        join two worlds of different scale without a visible seam
// Every scene has its own small space (about 1 to 20 units), so no number ever gets big enough to shake. Because the two
// spaces share no units, a handoff only ever compares things measured on the PICTURE: lens angle, blur as a share of the
// picture height, where the subject sits, and how much of the picture it fills. Everything here is pure.
import { sub, add, mul, mad, dot, cross, norm, dist, lerp, clamp, smooth } from '../engine/math.js';

const RAD = Math.PI / 180, half = c => Math.tan((c.fov ?? 35) * RAD / 2);
/** View basis of a camera, roll included: right, up, forward. */
export function basis(c) {
  const f = norm(sub(c.at, c.eye)); let r = norm(cross(f, c.up || [0, 1, 0])), u = cross(r, f);
  if (c.roll) { const k = Math.cos(c.roll), s = Math.sin(c.roll); u = add(mul(u, k), mul(r, s)); r = norm(cross(f, u)); } return { r, u, f };
}
/** The point in focus, as a world point (the engine also accepts a distance, or nothing for `at`). */
const focusPoint = (c, b) => Array.isArray(c.focus) ? c.focus : mad(c.eye, b.f, c.focus ?? dist(c.eye, c.at));
const depthOf = (c, b, p) => Math.max(c.near ?? .05, dot(sub(p, c.eye), b.f));
/** Blur of the far distance as a share of the picture height. Has no units, so it means the same in every world. */
export const blurOf = c => { const b = basis(c); return (c.aperture ?? 0) / (depthOf(c, b, focusPoint(c, b)) * half(c)); };
/** Where a point sits: x, y from -1 to 1 (y up), and size: the share of half the picture height that radius r covers. */
export function seen(c, p, r = 0, aspect = 16 / 9) { const b = basis(c), d = sub(p, c.eye), z = depthOf(c, b, p), k = half(c) * z; return { x: dot(d, b.r) / (k * aspect), y: dot(d, b.u) / k, size: r / k, z }; }
const slide = (c, v) => ({ ...c, eye: add(c.eye, v), at: add(c.at, v) });

/** Neutral values of a camera edit. Anything equal to these does nothing at all. */
export const NEUTRAL = { yaw: 0, pitch: 0, dolly: 1, panX: 0, panY: 0, fov: 0, roll: 0, blur: 1 };
/** Turn around the point of interest (degrees), move closer (dolly 1.2 = 20% bigger), pan (share of the picture), lens (degrees), roll (degrees), blur (times). */
export function offset(c, o) {
  if (!o || !Object.keys(NEUTRAL).some(k => o[k] !== undefined && o[k] !== NEUTRAL[k])) return c; const v = { ...NEUTRAL, ...o }, up = norm(c.up || [0, 1, 0]), b0 = basis(c), F = focusPoint(c, b0); let d = sub(c.eye, c.at);
  const turn = (p, ax, a) => { const s = Math.sin(a), k = Math.cos(a); return add(add(mul(p, k), mul(cross(ax, p), s)), mul(ax, dot(ax, p) * (1 - k))); };
  if (v.yaw) d = turn(d, up, v.yaw * RAD); if (v.pitch) { const el = Math.asin(clamp(dot(norm(d), up), -1, 1)), a = clamp(el + v.pitch * RAD, -1.5, 1.5) - el; d = turn(d, norm(cross(d, up)), a); }
  let n = { ...c, eye: add(c.at, mul(d, 1 / Math.max(.05, v.dolly))), focus: F, fov: clamp((c.fov ?? 35) + v.fov, 5, 110), roll: (c.roll || 0) + v.roll * RAD, aperture: (c.aperture ?? 0) * v.blur };
  if (v.panX || v.panY) { const b = basis(n), k = half(n) * dist(n.eye, n.at); n = slide(n, add(mul(b.r, -v.panX * 2 * k * 16 / 9), mul(b.u, -v.panY * 2 * k))); } return n;
}

/**
 * Bends a shot's own zoom near a cut, so that both worlds move the same way there and the zoom never turns round in between.
 * `leave` (outgoing shot) and `arrive` (incoming shot) are written in HANDOFF: how many times closer that camera is while the change
 * runs, below 1 = further away. The share grows and fades smoothly on a logarithmic scale, so the added zoom is even; away from the cut it is nothing.
 * mine: how the change INTO this shot is joined, start: when. next, end: the same for the change that follows it.
 */
export function lean(c, t, { mine, start, next, end }) {
  const k = (mine?.arrive ?? 1) ** (1 - smooth(start - .2, start + 2, t)) * (next?.leave ?? 1) ** smooth(end - 1, end + 1.4, t); return k === 1 ? c : offset(c, { dolly: k });
}

/** How a transition is joined. `HANDOFF` in timing.js fills this in per shot; tweaks.json can override it. */
/* closer / back: the most a camera may move in or out (times) to match sizes; a bigger jump in scale is left to the iris. */
export const JOIN = { fov: 1, blur: 1, melt: .010, place: 1, size: 1, closer: 2.6, back: 1.8 };
const s5 = x => x * x * x * (x * (x * 6 - 15) + 10);
/**
 * One camera pair for one instant of a transition. q runs 0 to 1. a, b: the two shots' own cameras.
 * A, B (optional): the same thing seen in both worlds, { p: world point, r: radius }, for example a cell in the cord and that cell up close.
 * At q = 0 the outgoing camera is untouched and at q = 1 the incoming one is, so nothing outside the transition changes.
 */
export function handoff(a, b, q, { A = null, B = null, join = {}, aspect = 16 / 9 } = {}) {
  const J = { ...JOIN, ...join }, s = s5(clamp(q)), sh = Math.sin(Math.PI * clamp(q)) ** 2, fa = a.fov ?? 35, fb = b.fov ?? 35, fov = lerp(fa, fb, s), blur = lerp(blurOf(a), blurOf(b), s) + J.melt * sh; let sa = null, sb = null;
  if (A && B) { sa = seen(a, A.p, A.r, aspect); sb = seen(b, B.p, B.r, aspect); }
  const one = (c, own, T, mine, other, limit) => { // own: 1 = leave this camera alone, 0 = fully shared
    const w = 1 - own, ba = basis(c), F = focusPoint(c, ba), h0 = half(c), to = lerp(c.fov ?? 35, fov, J.fov), h1 = Math.tan(to * RAD / 2); let n = { ...c, fov: to, focus: F };
    if (h1 !== h0) n = slide(n, mul(ba.f, depthOf(c, ba, F) * (1 - h0 / h1)));                         // new lens, same framing at the focus
    if (T && other) {
      if (J.size && T.r && other.size) { const want = mine.size * clamp(other.size / mine.size, 1 / limit, limit) ** (w * J.size), k = seen(n, T.p, T.r, aspect).size / want; n = slide(n, mul(sub(T.p, n.eye), 1 - k)); }   // move along the line of sight: size changes, place does not
      { const m = seen(n, T.p, 0, aspect), bn = basis(n), k = half(n) * m.z, dx = lerp(mine.x, other.x, w * J.place) - m.x, dy = lerp(mine.y, other.y, w * J.place) - m.y; n = slide(n, add(mul(bn.r, -dx * k * aspect), mul(bn.u, -dy * k))); }
    }
    const own0 = blurOf(c), bl = lerp(own0, blur, J.blur), bf = basis(n); n.aperture = bl * depthOf(n, bf, F) * half(n); return n;
  };
  // Both cameras head for the same shared picture: as s goes 0 to 1 it changes from "a's own" to "b's own".
  return { a: one(a, 1 - s, A, sa, sb, J.closer), b: one(b, s, B, sb, sa, J.back) };
}
