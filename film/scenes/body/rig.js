// The skeleton both halves of the body scene share (skin and muscles, and the nervous system).
// Units: metres, total height 1.80. y up, x to the person's LEFT, z forward. Rest pose: standing, arms held about 25 degrees out,
// palms facing the thighs, thumbs forward. The story hand is the person's RIGHT hand (x < 0, screen left when they face the camera).
import { quat, mat4, sub, dot, mad, dist, mix3, len } from '../../../engine/math.js';

const A = 25 * Math.PI / 180, dir = [Math.sin(A), -Math.cos(A), 0], along = (p, d, k = dir) => mad(p, k, d);
const shoulder = [0.187, 1.432, -0.012], elbow = along(shoulder, 0.30), wrist = mad(along(elbow, 0.262), [0, 0, 1], 0.012), palm = (d, z) => mad(mad(wrist, dir, d), [0, 0, 1], z);
// Bones: name, parent, head (rest position), tail, radius (soft influence radius used for skin weights).
const B = []; const bone = (name, parent, head, tail, r) => B.push({ name, parent, head, tail, r });
bone('pelvis', null, [0, 0.965, 0], [0, 1.06, -0.005], 0.15); bone('spine1', 'pelvis', [0, 1.06, -0.005], [0, 1.20, -0.01], 0.14); bone('spine2', 'spine1', [0, 1.20, -0.01], [0, 1.34, -0.015], 0.15);
bone('chest', 'spine2', [0, 1.34, -0.015], [0, 1.475, -0.02], 0.16); bone('neck', 'chest', [0, 1.475, -0.02], [0, 1.575, 0.0], 0.065); bone('head', 'neck', [0, 1.575, 0.0], [0, 1.79, 0.015], 0.10);
const finger = (S, n, z0, z1, d0, L, r) => { let p = palm(d0, z0), par = 'hand' + S; const sp = (z1 - z0) / 0.09; L.forEach((l, i) => { const q = mad(mad(p, dir, l), [0, 0, 1], l * sp * 0.4); bone(n + (i + 1) + S, par, p, q, r * (1 - i * 0.12)); par = n + (i + 1) + S; p = q; }); };
for (const S of ['L', 'R']) {
  bone('clav' + S, 'chest', [0.022, 1.455, 0.02], shoulder, 0.06); bone('uarm' + S, 'clav' + S, shoulder, elbow, 0.055); bone('farm' + S, 'uarm' + S, elbow, wrist, 0.042); bone('hand' + S, 'farm' + S, wrist, palm(0.095, 0.004), 0.038);
  { const t0 = palm(0.022, 0.026), t1 = mad(mad(t0, dir, 0.034), [0, 0, 1], 0.026), t2 = mad(mad(t1, dir, 0.030), [0, 0, 1], 0.014), t3 = mad(mad(t2, dir, 0.026), [0, 0, 1], 0.008); bone('thumb1' + S, 'hand' + S, t0, t1, 0.017); bone('thumb2' + S, 'thumb1' + S, t1, t2, 0.013); bone('thumb3' + S, 'thumb2' + S, t2, t3, 0.012); }
  finger(S, 'index', 0.030, 0.036, 0.093, [0.043, 0.025, 0.021], 0.0115); finger(S, 'middle', 0.009, 0.010, 0.097, [0.047, 0.029, 0.022], 0.0118); finger(S, 'ring', -0.012, -0.015, 0.093, [0.043, 0.027, 0.022], 0.0112); finger(S, 'little', -0.032, -0.039, 0.085, [0.034, 0.020, 0.019], 0.0098);
}
for (const S of ['L', 'R']) { bone('thigh' + S, 'pelvis', [0.092, 0.925, 0.0], [0.103, 0.500, 0.008], 0.085); bone('shin' + S, 'thigh' + S, [0.103, 0.500, 0.008], [0.106, 0.088, -0.022], 0.055); bone('foot' + S, 'shin' + S, [0.106, 0.088, -0.022], [0.122, 0.022, 0.140], 0.042); }
for (const b of B) if (b.name.endsWith('R')) { b.head = [-b.head[0], b.head[1], b.head[2]]; b.tail = [-b.tail[0], b.tail[1], b.tail[2]]; }
export const BONES = B, INDEX = Object.fromEntries(B.map((b, i) => [b.name, i])); B.forEach(b => { b.p = b.parent ? INDEX[b.parent] : -1; b.kids = B.map((c, i) => c.parent === b.name ? i : -1).filter(i => i >= 0); });
export const joint = name => B[INDEX[name]].head, tip = name => B[INDEX[name]].tail;

/** Skin weights for a rest-pose point: up to 4 [boneIndex, weight]. Only the nearest bone and its direct relatives share, so an arm never drags a thigh. `chain` limits the search, e.g. ['uarmR','farmR','handR']. */
const segd = (p, a, b) => { const ab = sub(b, a), h = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1e-9))); return dist(p, mad(a, ab, h)); };
export function weights(p, chain = null) {
  const set = chain ? chain.map(n => INDEX[n]) : B.map((_, i) => i), d = i => segd(p, B[i].head, B[i].tail) / B[i].r; let best = set[0], bd = 1e9; for (const i of set) { const v = d(i); if (v < bd) { bd = v; best = i; } }
  const fam = [best, B[best].p, ...B[best].kids].filter(i => i >= 0 && set.includes(i)), w = fam.map(i => [i, Math.pow(Math.max(d(i), 0.05), -5)]).sort((a, b) => b[1] - a[1]).slice(0, 4), s = w.reduce((a, b) => a + b[1], 0); return w.map(([i, v]) => [i, v / s]);
}
/** Add skI/skW streams to a geometry built in rest pose. */
export function skinGeometry(g, chain = null) { const n = g.pos.length / 3; g.skI = new Float32Array(n * 4); g.skW = new Float32Array(n * 4); for (let i = 0; i < n; i++) weights([g.pos[i * 3], g.pos[i * 3 + 1], g.pos[i * 3 + 2]], chain).forEach(([b, w], k) => { g.skI[i * 4 + k] = b; g.skW[i * 4 + k] = w; }); return g; }

/** Forward kinematics. pose = { root:[x,y,z], rootRot:quat, boneName:quat, ... }: rotations are in MODEL axes about each joint, applied parent first (all rest frames are axis aligned).
 *  Returns {skin: Float32Array(52*16) for mesh.bones, world: [mat4 per bone]}. */
export function solve(pose = {}) {
  const world = [], skin = new Float32Array(52 * 16); B.forEach((b, i) => { const q = pose[b.name] || [0, 0, 0, 1]; let m; if (b.p < 0) m = mat4.trs([b.head[0] + (pose.root?.[0] || 0), b.head[1] + (pose.root?.[1] || 0), b.head[2] + (pose.root?.[2] || 0)], pose.rootRot ? quat.mul(pose.rootRot, q) : q); else m = mat4.mul(world[b.p], mat4.trs(sub(b.head, B[b.p].head), q)); world.push(m); skin.set(mat4.mul(m, mat4.trs([-b.head[0], -b.head[1], -b.head[2]])), i * 16); });
  for (let i = B.length; i < 52; i++) skin.set(mat4.id(), i * 16); return { skin, world };
}
/** Move a rest-pose point (or direction) with the skin on the CPU, for anchors, cameras and lights. */
export function skinPoint(p, skin, w = weights(p)) { let o = [0, 0, 0]; for (const [i, k] of w) o = mad(o, mat4.point(skin.subarray(i * 16, i * 16 + 16), p), k); return o; }
export const lerpPose = (a, b, k) => { const o = {}; for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) o[n] = n === 'root' ? mix3(a.root || [0, 0, 0], b.root || [0, 0, 0], k) : quat.slerp(a[n] || [0, 0, 0, 1], b[n] || [0, 0, 0, 1], k); return o; };
export const armLength = len(sub(wrist, shoulder)), HAND_DIR = dir;
