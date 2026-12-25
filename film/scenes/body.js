// The whole person: skin, muscles and skeleton hints (body/form.js), nervous system (body/nerves.js), movement (body/motion.js).
import { WORLD } from '../palette.js';
import { solve, skinPoint, joint } from './body/rig.js';
import { pose } from './body/motion.js';
import { buildForm, atlas as formAtlas } from './body/form.js';
import { buildNerves, atlas as nerveAtlas } from './body/nerves.js';
import { smooth, clamp } from '../../engine/math.js';

export const PARAMS = {
  walk: 0,        // 0 standing .. 1 full walking gait (in place; the backdrop and camera sell the travel)
  raise: 0,       // right forearm lifts, palm towards the viewer
  close: 0,       // right hand closes: 0 open and relaxed .. 1 closed fist. Values slightly above 1 squeeze
  yaw: 0,         // whole body turn, radians
  skin: 1,        // 1 solid living skin .. 0 clear glass shell (never fully invisible: a thin fresnel outline stays)
  muscle: 0,      // visibility of the coloured muscles under the skin
  nerve: 0,       // visibility of brain, cord and nerves
  upper: -1,      // signal position along brain → neck cord, 0..1 (outside 0..1 = no pulse)
  lower: -1,      // signal position along neck cord → right hand muscles, 0..1
  idle: 0,        // faint ambient sparkle of activity in all nerves
  flex: 0,        // forearm and hand muscles lit and bulging as they pull
  atrophy: 0,     // thinning of right hand and forearm (gentle, respectful)
  dimArm: 0, dimOther: 0, dimUpper: 0,   // how far each part of the motor pathways has gone quiet: right arm, other regions, upper neurons
  hope: 0,        // warm points of light along the pathway at brain, cord, axon, junction, muscle ("a way in")
  // Optional, off when left out: digits [thumb, index, middle, ring, little] each 0 open .. 1 closed instead of `close`; look [turn, lift] of the face in degrees; thin 0..1 wasted
  // muscles of the thumb side; bare 0..1 the palm stays clear under the veil; armNerves 0..1 only the nerves of the right forearm and hand; rings 0..1 `hope` as standing rings that mend nothing
};
export default async function (E) {
  const root = E.group({ name: 'root' }), form = await buildForm(E, root), nerves = await buildNerves(E, root); let R = solve({});
  const scene = E.scene({
    name: 'body', nodes: [...form.nodes, ...nerves.nodes], params: PARAMS,
    env: { ...WORLD.body, shadowRadius: 1.4, shadowCenter: [0, 0.95, 0], aoRadius: 0.05, fogDensity: 0.05, fogStart: 5, shadowBias: 0.004 },
    update(t, p, scene) { R = solve(pose(t, p)); scene.rig = R; form.update(t, p, R, scene); nerves.update(t, p, R, scene); },
    anchors: {
      brain: () => skinPoint([0, 1.70, 0.0], R.skin), neck: () => skinPoint([0, 1.50, -0.045], R.skin), chest: () => skinPoint([0, 1.36, 0.1], R.skin), shoulderR: () => skinPoint(joint('uarmR'), R.skin), elbowR: () => skinPoint(joint('farmR'), R.skin), wristR: () => skinPoint(joint('handR'), R.skin), handR: () => skinPoint(joint('middle1R'), R.skin),
      ...(form.anchors?.(() => R) || {}), ...(nerves.anchors?.(() => R) || {}),
    },
    cams: {
      wide: { eye: [0.3, 1.05, 5.2], at: [0, 0.93, 0], fov: 24, aperture: 0.02 }, side: { eye: [5, 1.1, 0.6], at: [0, 0.93, 0], fov: 24 }, back: { eye: [-0.8, 1.2, -5], at: [0, 0.93, 0], fov: 24 },
      torso: { eye: [0.5, 1.45, 2.2], at: [0, 1.3, 0], fov: 28, aperture: 0.012 }, head: { eye: [0.45, 1.68, 1.1], at: [0, 1.64, 0], fov: 26, aperture: 0.008 },
      hand: () => { const h = skinPoint(joint('middle1R'), R.skin); return { eye: [h[0] + 0.12, h[1] + 0.05, h[2] + 0.75], at: h, fov: 26, aperture: 0.006 }; },
    },
  });
  return Object.defineProperty(scene, 'tall', { get: () => clamp((1 - E.w / E.h) / .4375) });      // 0 in a wide picture .. 1 in an upright one (9:16): shots may move their camera for it
}

/** Explore: nerves and muscles together, with the best points of both parts. state 0..5: an illustration, not clinical stages. */
const point = (a, ...names) => names.map(n => a.info.find(i => i.anchor === n)).filter(Boolean);
export const atlas = {
  title: 'The whole body',
  camera: { eye: [0.35, 1.0, 4.75], at: [0, 0.95, 0], fov: 24, aperture: 0.01 },
  info: [...point(nerveAtlas, 'motorStrip', 'crossing', 'neckCord', 'forearmNerve'), ...point(formAtlas, 'handMuscles', 'forearmMuscles', 'shoulderMuscle', 'ribs', 'face')],
  /** One order every 6.4 seconds: brain to neck, neck to hand, then the hand answers. */
  params(state, t) {
    const u = ((t % 6.4) + 6.4) % 6.4, N = nerveAtlas.params(state, t), F = formAtlas.params(state, t), arrives = N.dimArm < .75;
    return { ...F, ...N, shell: .7, muscle: .3 + .3 * F.flex, close: F.close, flex: F.flex, atrophy: Math.max(F.atrophy, N.atrophy), dimArm: Math.max(F.dimArm, N.dimArm), dimOther: Math.max(F.dimOther, N.dimOther), upper: u < 1.3 ? u / 1.2 : -1, lower: arrives && u > 1.2 && u < 2.6 ? smooth(1.2, 2.6, u) : -1 };
  },
};
