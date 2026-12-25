// The axon, outside and inside. See scenes/axon/*.js for the parts.
import { WORLD, C, mixWorld } from '../palette.js';
import { clamp, lerp, smooth, logLerp, rgb } from '../../engine/math.js';
import { L, R_NODE, toWorld, flare, leapX, detail } from './axon/space.js';
import { buildOutside } from './axon/outside.js';
import { buildInside } from './axon/inside.js';
import { buildMotors } from './axon/motors.js';
import { parallel } from './axon/compile.js';

/** Richer, darker air than the shared palette: the gold pulse needs something to shine against. */
const deepen = (w, k, g = k) => { const o = { ...w }; for (const n of ['bgTop', 'bgMid', 'bgBot', 'fogColor']) o[n] = rgb(w[n], k); o.bgGlow = rgb(w.bgGlow, g); return o; };
const AIR = { ...WORLD.axon, bgTop: rgb('#141a86', 0.42), bgMid: rgb('#0c58c0', 0.46), bgBot: rgb('#0fa8a8', 0.40), bgGlow: rgb('#4fe0ff', 1), bgGlowDir: [1, 0.05, -0.62], bgGlowAmt: 0.30, bgGlowSize: 9, bgClouds: 0.5, fogColor: rgb('#1c62d8', 0.32) };
const AIR_IN = { ...WORLD.axonInside, bgTop: rgb('#2a1296', 0.30), bgMid: rgb('#3a22c0', 0.32), bgBot: rgb('#0a6aa8', 0.30), bgGlow: rgb('#ff6cc0', 1), bgGlowAmt: 0.55, bgGlowSize: 30, bgGlowDir: [1, 0.02, 0.0], fogColor: rgb('#24189c', 0.20) }, AIR_ILL = deepen(WORLD.ill, 0.8, 0.8);

export const PARAMS = {
  pulse: -99,     // signal position along the axon in nodes (float). 0 = the hero node. Far outside the range = no pulse
  pulse2: -99,    // a second signal, so one can leave while the next arrives
  inside: 0,      // 0 outside .. 0.5 the wall around `at` is clear as glass and melts at the lens .. 1 we are inside and it is solid again
  flow: 0,        // transport progress. 1 unit = 1 second of healthy traffic. The shot advances it, so stalls are possible
  stall: 0,       // 0..1 more and more cargo hesitates, then queues at the jam sites
  pass: 0,        // above 0: traffic of its own for the tracks that get past a jam, counted like `flow`, and the pile leaves one lane free. 0 = every track follows `flow`
  swell: 0,       // 0..1 the axon bulges at the jam sites and its filaments tangle
  thin: 0,        // 0..1 the axon shrinks inside its sleeves and turns slate violet. Sleeves stay
  glass: 0,       // 0..1 sleeves and membrane turn to clear pearl so the inside shows
  ill: 0,         // 0..1 world mood
  open: 0,        // 0..1 a window cut into the wall and the sleeve at `at` (explorer)
  late: 0.86,     // x where the extra tracks on the camera's side begin (keeps a clear lane before it)
  look: 0,        // where the finest detail sits, measured from `at`: put it where the lens is looking
  at: 0,          // x of the action: shadows, repeating crowds and the opening follow it
};
/** Interactive explorer: a window in the wall and half-clear sleeves show both worlds at once. state 0..5 is illustrative, not a clinical stage. */
export const atlas = {
  title: 'The axon',
  camera: { eye: [-0.55, 0.42, 1.75], at: [0.22, -0.03, 0.02], fov: 34, near: 0.02, far: 60, aperture: 0.006 },
  info: [
    { anchor: 'node', title: 'Node of Ranvier', normal: 'A bare gap in the insulation, packed with channels. The pulse is renewed at each one, so it seems to leap along the fibre.', als: 'The pulse can still leap while the axon survives. It stops for good when the axon itself breaks down.', state: 5 },
    { anchor: 'myelin', title: 'Myelin sleeve', normal: 'Many thin layers of membrane wrapped around the axon by one Schwann cell. It speeds the pulse up and saves energy.', als: 'ALS is not mainly a disease of myelin. The sleeves can remain for a time while the axon inside them thins and breaks up.', state: 4 },
    { anchor: 'kinesin', title: 'Kinesin', normal: 'A motor protein with two feet. It walks along the tracks toward the muscle end, carrying supplies.', als: 'Rare changes in the kinesin gene KIF5A are linked to ALS. In lab models, outward traffic can slow too, but not in every study.', state: 3, zoom: 0.16 },
    { anchor: 'dynein', title: 'Dynein', normal: 'The motor that walks the other way. It brings worn parts and survival signals back to the cell body.', als: 'In several lab models, traffic toward the cell body slows early. Whether this is a cause or a result is still debated.', state: 3, zoom: 0.16 },
    { anchor: 'tubule', title: 'Microtubule', normal: 'A hollow track built from thousands of small tubulin beads. It is always being repaired and rebuilt.', als: 'In some lab models and rare inherited forms, the tracks are less stable. That may make deliveries less reliable.', state: 3, zoom: 0.16 },
    { anchor: 'jam', title: 'Swelling', normal: 'A healthy axon keeps a fairly even width and narrows at each node.', als: 'Cargo and tangled filaments can pile up into a rounded swelling, called a spheroid. People without ALS can have them too, though often fewer.', state: 3, zoom: 0.4 },
  ],
  params(state, t) {
    const s = clamp(state, 0, 5), gone = smooth(4, 5, s), cyc = (t % 3.4) / 3.4, ph = smooth(0.6, 3, s) * (1 - 0.35 * smooth(3, 4, s));
    return { pulse: s > 4.7 ? -99 : -3.2 + cyc * 9, inside: 0, open: 0.8, glass: 0, at: 0.28, flow: 10 + (t % 90) * lerp(0.75, 0.3, smooth(1, 4, s)), stall: Math.max(ph, gone), swell: 0.95 * smooth(1.6, 3.2, s) * (1 - 0.3 * smooth(3, 4, s) + 0.3 * gone), thin: 0.35 * smooth(2, 3.6, s) + 0.55 * gone, ill: 0.75 * smooth(0.5, 4, s) };
  },
};
export default async function (E) {
  let T = 0, P = { ...PARAMS };
  const shaders = parallel(E), B = shaders.E, outside = buildOutside(B), inner = buildInside(B), motors = buildMotors(B), inside = [...inner.nodes, ...motors.nodes], nodes = [...outside.nodes, ...inside];
  // solid meshes are drawn nearest first, so the depth test can skip what is hidden: same picture
  const FIRST = [/Out$|mitoSkin/, /mito(In|Low)|ves(In|Low)|endo(In|Low)|gran/, /tubules-hero/, /tubules-mid|neurofilaments/, /head|rope|link|tail|ring|foot|rod|side-arms|protein|docked/, /tubules-far/, /^myelin/, /^axolemma$/, /channels|microvilli/];
  for (const m of nodes) if (m.mat.blend === 'opaque') { const k = FIRST.findIndex(q => q.test(m.name)); if (k >= 0) m.order = k - FIRST.length; }
  const W = p => toWorld(p, T);
  const scene = E.scene({
    name: 'axon', nodes, params: PARAMS,
    env: { ...WORLD.axon },
    update(t, p, scene) {
      T = t; P = p; const e = scene.env, i = smooth(0.25, 0.85, p.inside);
      Object.assign(e, mixWorld(mixWorld(AIR, AIR_IN, i), AIR_ILL, 0.8 * p.ill));
      const calm = 1 - 0.8 * smooth(0.30, 0.55, p.inside) * (1 - p.glass);      // the lens slips through the node just as a pulse lands on it: dim that flash or it fills the frame
      const u = { uS: [p.swell, p.thin, p.inside, p.glass], uOpen: p.open, uMelt: smooth(0, 0.3, p.inside) * (1 - smooth(0.75, 1, p.inside)), uWall: 1, uAt: p.at, uLook: p.look || 0, uLate: p.late, uPulse: p.pulse, uPulse2: p.pulse2, uIll: p.ill, uGain: (1 - 0.55 * clamp(p.open)) * calm, uChat: lerp(0.3, 0.12, p.ill) };
      for (const m of nodes) m.set(u);
      const show = { 'myelin': p.glass < 0.45, 'myelin-far': p.glass < 0.45, 'myelin-glass': p.glass > 0.005, 'myelin-glass-back': p.glass > 0.005, 'axolemma-glass': u.uMelt > 0.005 || p.glass > 0.005, 'channels': p.glass < 0.99 && u.uMelt < 0.76, 'microvilli': p.glass < 0.5 && p.open < 0.02 && u.uMelt < 0.76 };      // skip what is fully faded
      for (const m of outside.nodes) m.visible = m.name === 'axolemma' || p.inside < 0.995 && show[m.name] !== false && !(p.inside > 0.5 && /neighbour|collagen|capillary|red-cells|motes/.test(m.name));      // from within the wall the tissue around the axon cannot be seen (measured: out/axon/seen.js)
      if (p.inside < 0.995) outside.update(p);
      const within = p.inside > 0.01 || p.glass > 0.01 || p.open > 0.01; for (const m of inside) m.visible = within;
      if (within) { inner.update(t, p); motors.update(t, p); }
      // what the lens cannot see throws no shadow either: seen from outside the walkers are tiny, and from inside the wall is all around us
      const near = detail(p) > 0.002; for (const m of motors.nodes) m.shadow = near && (p.stall > 0.6 ? /Out|Skin|gran/ : /head|ring|Out|Skin|gran/).test(m.name);      // in a jam the loads hide the feet outside.nodes[0].shadow = p.inside < 0.7 && p.glass < 0.7;
      // light: a warm key from above, the pulse as a moving lamp
      const pts = [];
      const soft = (1 - 0.62 * clamp(p.open)) * calm;                              // through an open window we stand close: the same flash would drown the picture
      for (const P1 of [p.pulse, p.pulse2]) if (P1 > -5) { const k = Math.round(P1), gx = leapX(P1), fr = P1 - Math.floor(P1); pts.push({ pos: W([gx, 0, 0]), color: C.signal, power: 1.8 * soft * Math.sin(Math.PI * fr), radius: 1.8 }); for (const q of [k - 1, k]) { const f = flare(P1, q); if (f > 0.002 && Math.abs(q * L - p.at) < 9) pts.push({ pos: W([q * L, 0.1, 0.55]), color: C.signal, power: 2.2 * soft * f, radius: 1.8 }, { pos: W([q * L, -0.2, -0.75]), color: '#ff9f1e', power: 3 * soft * f, radius: 2.4 }); } }
      const lit = Math.max(i, u.uOpen, u.uMelt, 0.8 * p.glass); if (lit > 0.02) { const far = 1 - i; pts.push({ pos: W([p.at + 0.10, 0.20, 0.16 + 0.12 * far]), color: '#ffd9b0', power: (0.9 + 1.1 * far) * lit, radius: 0.5 + 0.3 * far }, { pos: W([p.at + 0.45 - 0.6 * far, -0.05, -0.05 + 0.2 * far]), color: '#5fe6ff', power: (0.9 + 0.6 * far) * lit, radius: 0.7 }, { pos: W([p.at + 0.2, -0.22, -0.16 + 0.2 * far]), color: '#ff4fb0', power: (1.0 + 0.4 * far) * lit, radius: 0.5 }); }
      if (p.glass * p.ill > 0.02) pts.push({ pos: W([p.at - 0.05, 0.02, 0.24]), color: '#ff8a3a', power: 1.7 * p.glass * p.ill, radius: 0.55 });      // the jam glows like a lantern
      if (i > 0.02) pts.push({ pos: W([p.at + 0.85, 0.02, 0.02]), color: '#ff7ac4', power: 2.6 * i * (1 - 0.8 * p.ill), radius: 1.1 });
      e.points = pts.sort((a, b) => b.power - a.power).slice(0, 8);
      e.keyDir = [0.35, 0.80, 0.42]; e.key = lerp(1.05, 1.7, i); e.rimA = lerp(1.1, 1.0, i); e.rimB = lerp(0.55, 0.7, i); e.rimADir = [-0.6, 0.5, -0.7]; e.rimBDir = [0.8, -0.4, -0.5]; e.ambient = lerp(0.13, 0.10, i); e.softbox = lerp(0.5, 0.45, i);
      e.shadowCenter = W([p.at + lerp(1.2, 0.05, i), 0, lerp(-0.5, 0.0, i)]); e.shadowRadius = logLerp(4, 0.26, i); e.shadowSoft = 0.06; e.shadowBias = logLerp(0.01, 0.0008, i);
      e.aoRadius = logLerp(0.28, 0.014, i); e.fogDensity = logLerp(0.070, 2.5, i); e.fogStart = logLerp(3.5, 0.2, i); e.fogMax = 0.93; e.fogToBg = lerp(0.8, 0.9, i); e.exposure = 1; e.bloom = lerp(0.85, 0.6, i); e.vignette = 0.3; e.shafts = 0; e.saturation = 1.12; e.contrast = 1.12;
    },
    anchors: {
      node: () => W([0, R_NODE * 0.6, R_NODE * 0.8]), myelin: () => W([1.1, 0.35, 0.5]), schwann: () => W([-2, 0.5, 0.4]),
      kinesin: () => W(motors.anchors.kinesin), dynein: () => W(motors.anchors.dynein), cargo: () => W(motors.anchors.cargo), tubule: () => W(motors.anchors.tubule), jam: () => W([0, 0.05, 0.1]),
      earlyNode: () => W([-2 * L, 0, 0]), nextNode: () => W([L, 0, 0]),   // where the zoom from the cell arrives, and where the one to the muscle leaves: the node after the hero node, on the way out
      ahead: p => W([p.at + 1.4, 0, 0.02]),      // the far end of the tunnel, seen from inside
    },
    cams: {
      ride: () => { const k = motors.anchors.cargo; return { eye: W([k[0] - 0.09, k[1] + 0.035, k[2] + 0.235]), at: W([k[0] + 0.03, k[1] - 0.018, k[2]]), fov: 36, near: 0.004, far: 40, aperture: 0.0035, focus: W([k[0], k[1] - 0.03, k[2] + 0.02]) }; },
      feet: () => { const k = motors.anchors.kinesin; return { eye: W([k[0] - 0.022, k[1] + 0.010, k[2] + 0.055]), at: W([k[0] + 0.007, k[1] + 0.001, k[2]]), fov: 36, near: 0.004, far: 40, aperture: 0.0014, focus: W(k) }; },
      down: (t, p) => ({ eye: W([p.at - 0.30, 0.03, 0.12]), at: W([p.at + 0.4, 0.0, 0.0]), fov: 48, near: 0.004, far: 40, aperture: 0.003, focus: W([p.at, 0, 0.05]) }),
      explore: () => atlas.camera,
      wide: (t, p) => ({ eye: W([p.at - 3.4, 0.75, 2.3]), at: W([p.at + 0.6, -0.05, -0.35]), fov: 36, aperture: 0.03, focus: W([p.at - 0.3, 0, 0.4]) }),
      along: (t, p) => ({ eye: W([p.at - 4.2, 0.55, 1.35]), at: W([p.at + 2, 0, -0.35]), fov: 40, aperture: 0.03, focus: W([p.at - 1.6, 0, 0.4]) }),
      node: (t, p) => ({ eye: W([-0.75, 0.35, 1.5]), at: W([0.1, 0, 0]), fov: 34, aperture: 0.02, focus: W([0, 0, 0.3]) }),
      front: (t, p) => ({ eye: W([p.at, 0.4, 5]), at: W([p.at, 0, 0]), fov: 40, aperture: 0 }),
    },
  });
  scene.cargo = k => W(motors.cargo[k].at || [0, 0, 0]);      // world position of any cargo, for labels
  scene.cargoes = motors.cargo; scene.pile = motors.pile; Object.defineProperty(scene, 'tall', { get: () => clamp((1 - E.w / E.h) / .4375) });      // 0 in a wide picture .. 1 in an upright one, as in scenes/body.js
  await shaders.done(); return scene;
}
