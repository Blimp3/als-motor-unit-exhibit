// Scene "neuron": the lower motor neuron, the main character of the film. Parts live in film/scenes/neuron/:
//   layout.js    sizes, dendrite tree, axon path (start here to reshape the cell)      mesher.js   one skin around a skeleton, fibres, scattering
//   membrane.js  the skin and its light      contacts.js  synapses, spines, incoming axons      inside.js    nucleus, ER, golgi, mitochondria, filaments
//   proteins.js  TDP-43 specks and clumps    around.js    support cells, capillary, myelin, far neurons, motes      glsl.js  shared shader pieces
import { WORLD, mixWorld, C } from '../palette.js';
import { clamp, lerp, smooth, mad, add, sub, dot, quat, rgb, mix3 } from '../../engine/math.js';
import { sphere } from '../../engine/geo.js';
import { buildMembrane, membraneMaterial } from './neuron/membrane.js';
import { buildContacts } from './neuron/contacts.js';
import { buildInside, SPOT } from './neuron/inside.js';
import { buildProteins } from './neuron/proteins.js';
import { buildAround, PLACE } from './neuron/around.js';
import { DIM, WIN, sway, axonAt, axonS, groupAt } from './neuron/layout.js';
import { sideBySide } from './neuron/compile.js';
import { AIR } from './neuron/glsl.js';

/** Every knob of the scene. Shots, the explorer and the still command set these. */
export const PARAMS = {
  synapse: 0.25,   // 0..1 how many sparks run in along the dendrites
  charge: 0,       // 0..1 the cell body fills with gold light
  fire: -1,        // 0..1 place of the pulse from the hillock out along the axon; outside = none
  open: 0,         // 0..1 the membrane clears in front of the nucleus
  tdpOut: 0,       // 0..1 TDP-43 leaves the nucleus
  clump: 0,        // 0..1 it gathers into threads and clumps
  group: 0,        // 0..1 one group of TDP-43 stands out, large and clear, beside one wide pore; 0 = not drawn
  groupOut: 0,     // 0..1 this group leaves the nucleus through that pore, one after another
  knot: 0,         // 0..1 it comes together outside, turns colour and makes the first knot of the main clump
  calm: 0,         // 0..1 everything around it steps back: darker and deeper in colour, so one thing can be followed
  mitoFail: 0,     // 0..1 mitochondria swell and dim
  glia: 0,         // 0..1 support cells turn amber and lean in
  sick: 0,         // 0..1 the cell loses colour, spines and thickness
  world: 0,        // 0..1 air and light turn from WORLD.neuron to WORLD.ill
  inside: 0,       // 0..1 light and haze for a camera inside the cell
  ride: 0,         // 0..1 the air turns from rose to deep blue as the camera follows the axon
  reach: 17,       // distance camera → subject: haze starts just behind it
};
/** Axon range covered by fire 0..1, in scene x. */
export const FIRE = [1.15, 20];
export const fireX = f => lerp(FIRE[0], FIRE[1], f);

/** Light on top of the palette worlds. */
const LIGHT = {
  fogDensity: 0.085, fogMax: 0.96, fogToBg: 0.9, key: 3.2, keyDir: [-0.5, 0.78, 0.34], rimA: 3.0, rimADir: [-0.62, 0.35, -0.75], rimB: 1.5, rimBDir: [0.85, -0.3, -0.5], ambient: 0.17, softbox: 0.75,
  aoRadius: 0.32, bloom: 0.55, shadowSoft: 0.11, contrast: 1.1, vignette: 0.5, grain: 0.01,
  // folds of coloured haze, then the shared air (glsl.js), dark edges
  bgHook: AIR + `vec3 background(vec3 c,vec3 d,vec2 uv){float g=max(dot(d,normalize(uBgGlowDir)),0.);vec3 q=d*vec3(4.,7.,4.)+vec3(uTime*.008,0.,3.);float n=fbm(q),m=fbm(q*2.1+n*2.+5.);vec3 deep=mix(uBgTop,uBgMid,.3)*vec3(.7,.7,1.05);c=mix(deep*.7,c,sat(.18+.75*pow(g,5.)+.7*(n-.42)));c+=uBgGlow*vec3(1.,.66,.80)*(.17*pow(g,10.)+.09*pow(g,3.)*smoothstep(.45,.8,m));return air(c,d);}`,
};

const WARM = rgb('#ffa0b4'), ROSE = rgb('#d8486e', 0.5), COLD = rgb('#6f8fe0', 0.62), RIDE = rgb('#1d5aa8', 0.55);   // the pocket of light behind the healthy cell

export default async E => sideBySide(E, () => build(E));

function build(E) {
  // the skin's shader is the largest, so it starts first; the order below keeps the compiler busy while shapes are built
  const skin = membraneMaterial(E), A = buildAround(E), T = buildProteins(E), M = buildMembrane(), membrane = E.mesh(M.geo, skin), K = buildContacts(E, M), I = buildInside(E, M.dendrites);
  // the ten mitochondria nearest to the window glow through the closed skin
  const lit = I.mlist.map(m => ({ m, k: dot(sub(m.pos, DIM.nucleus.c), WIN) })).sort((a, b) => b.k - a.k).slice(0, 10).flatMap(({ m }) => { const d = quat.rot(m.rot, [0.3 * m.scale, 0, 0]); return [...sub(m.pos, d), ...add(m.pos, d)]; }); membrane.set({ uMt: new Float32Array(lit) });
  // soft balls of light: one in the cell body, one that rides with the pulse
  const glowMat = E.material({ name: 'glow', blend: 'add', side: 'front', color: '#000000', rough: 1, spec: 0, sss: 0, rim: 0, uniforms: { uGlow: [1, 0.6, 0.1], uPow: 0 }, surf: `void surface(inout Surface s,FIn f){float nv=sat(dot(f.N,f.V));s.N=f.V;s.emis=uGlow*uPow*(.50*pow(nv,9.)+.35*pow(nv,4.)+.15*pow(nv,2.))*smoothstep(.2,2.,f.z);}` });
  const ball = sphere(1, 32, 20), halo = E.mesh(ball, glowMat, { order: 5 }), heart = E.mesh(ball, glowMat, { order: 4, pos: [0.1, 0, 0], scale: 1.9 });
  const living = [membrane, ...K.nodes, A.M.myelin], all = [...new Set([...living, ...I.nodes, ...T.nodes, ...A.nodes])], inner = [...I.nodes, ...T.nodes], hill = axonAt(1.55), gold = [1, 0.62, 0.10];

  let now = 0;                                                                 // the time last drawn: anchors that sway need it
  const scene = E.scene({
    name: 'neuron', nodes: [...all, heart, halo], params: PARAMS, env: { ...WORLD.neuron, ...LIGHT },
    update(t, p, S) {
      now = t; const on = p.fire >= 0 && p.fire <= 1, x = fireX(clamp(p.fire)), edge = on ? smooth(0, 0.02, p.fire) * (1 - smooth(0.97, 1, p.fire)) : 0, flash = on ? smooth(0, 0.012, p.fire) * (1 - smooth(0.03, 0.2, p.fire)) : 0, at = sway(axonAt(x), t), e = S.env;
      const U = { uSyn: p.synapse, uCharge: p.charge, uFire: on ? axonS(x) : -99, uFlash: flash * 1.1, uOpen: p.open, uIn: p.inside, uSick: p.sick, uGlia: p.glia, uFail: p.mitoFail, uOut: p.tdpOut, uClump: p.clump, uGold: p.charge, uGroup: p.group || 0, uAway: p.groupOut || 0, uKnot: p.knot || 0, uCalm: p.calm || 0 };
      for (const m of all) m.set(U);
      const shut = p.open < 0.002 && p.inside < 0.002; for (const m of inner) m.visible = !shut || !!globalThis.NEURON_ALL;   // a closed skin hides the organelles and shows their glow itself: a third less to draw
      T.group.visible = I.M.gate.visible = p.group > 0.002 && (!shut || !!globalThis.NEURON_ALL);
      A.M.flow(t * (1 - 0.35 * p.sick));
      halo.pos = at; halo.scale = 1.1 + 0.55 * flash; halo.set({ uGlow: gold, uPow: edge * 0.22 + flash * 0.26 }); halo.visible = edge > 0; heart.set({ uGlow: gold, uPow: p.charge * 0.07 }); heart.visible = p.charge > 0.01;
      // world, haze and light
      Object.assign(e, mixWorld(WORLD.neuron, WORLD.ill, p.world)); const near = 1 - p.inside, dim = (n, a, b) => { const k = lerp(a, b, p.world); e[n] = e[n].map((v, i) => v * k * (i === 1 ? 0.9 : 1)); }; dim('bgTop', 0.7, 0.8); dim('bgMid', 0.5, 0.75); dim('bgBot', 0.42, 0.7); dim('fogColor', 0.5, 0.75); e.bgGlow = mix3(WARM, COLD, p.world); e.bgBot = mix3(ROSE, e.bgBot, p.world); e.fogColor = mix3(e.fogColor, RIDE, 0.85 * p.ride * (1 - p.world)); e.rimBColor = mix3(rgb(e.rimBColor), rgb('#5fd8ff'), 0.7 * p.ride * (1 - p.world));    // darker than the palette, so the cell is the brightest thing
      e.fogStart = lerp(p.reach + 0.6, 2.6, p.inside); e.fogDensity = lerp(lerp(0.15, LIGHT.fogDensity, smooth(5, 14, p.reach)), 0.05, p.inside) * (1 + 0.25 * p.world); e.bgGlowAmt = lerp(0.27, 0.34, p.world); e.bgGlowSize = 6; e.bgGlowDir = [lerp(-0.42, -0.3, p.world), 0.1, -1];
      e.key = lerp(LIGHT.key, 2.7, p.world) * lerp(1, 0.8, p.inside); e.rimA = lerp(LIGHT.rimA, 2.4, p.world); e.rimB = lerp(LIGHT.rimB, 1.7, p.world); e.ambient = lerp(LIGHT.ambient, 0.3, p.world); e.shadowCenter = p.inside > 0.5 ? [0, 0, 0] : [0.8, 0, 0]; e.shadowRadius = lerp(8.5, 2.4, smooth(0.2, 1, p.inside)); e.shafts = 0.16 * near; e.shadowBias = lerp(0.034, 0.012, smooth(0.2, 1, p.inside)); e.aoRadius = lerp(0.3, 0.14, p.inside); e.exposure = lerp(1.06, 1.12, p.world); e.saturation = 1.1;
      if (p.calm > 0) { const k = 1 - 0.30 * p.calm; e.key *= k; e.rimA *= k; e.rimB *= k; e.ambient *= 1 - 0.2 * p.calm; }                 // the light goes with the group
      e.points = [
        { pos: [0.15, 0.05, 0.1], color: '#ff9a1e', power: p.charge * 3.2, radius: 3.0 }, { pos: at, color: '#ffb52e', power: edge * 5 + flash * 9, radius: 2.6 }, { pos: hill, color: '#ffb52e', power: flash * 6, radius: 2.4 },
        { pos: mad(DIM.nucleus.c, WIN, 1.35), color: p.world > 0.5 ? '#cfe0ff' : '#ffe9d8', power: 1.1 + 1.2 * p.open + 0.9 * p.inside, radius: 1.9 }, { pos: DIM.nucleolus.c, color: C.nucleolus, power: 0.9 * (1 - 0.5 * p.tdpOut), radius: 0.8 },
        { pos: mad(DIM.clump, [0.5, -0.3, 0.8], 0.36), color: '#ff7a4a', power: 1.3 * p.clump * Math.max(0.12, p.open, p.inside), radius: 1.0 }, { pos: [1.35, 0.35, 0.15], color: '#58d6ff', power: 1.3 * Math.max(p.open, p.inside) * (1 - 0.6 * (p.calm || 0)), radius: 1.5 },
      ];
      if (p.group > 0) e.points.push({ pos: mad(groupAt(p), WIN, 0.24), color: mix3(rgb('#8fdcff'), rgb('#ff8a5a'), smooth(0.4, 0.9, p.knot)), power: 0.5 * p.group * Math.max(p.open, p.inside), radius: 0.55 });
    },
    anchors: {
      soma: [0.1, 0.25, 0.9], nucleus: add(DIM.nucleus.c, [-0.28, 0.42, 0.36]), nucleolus: DIM.nucleolus.c, dendrite: [-3.0, 0.9, 0.3], synapse: K.near([0.95, 0.95, 0.45]), synapseMid: K.near([0.1, 0.9, 0.7]), hillock: [1.62, -0.2, 0.3], axonStart: [6.2, -0.35, 0.2], axon: [5, -0.4, 0.2],
      clumpMain: DIM.clump, tdpGroup: p => groupAt(p || {}), mito: SPOT.mito, astrocyte: PLACE.astro[0].p, microglia: PLACE.micro[0].p, pulse: p => axonAt(fireX(clamp(p.fire))),
      gap: () => sway(axonAt(11.87), now),                                         // the bare gap between two sleeves: the zoom into the axon goes through it
      trigger: () => { const p = sway(axonAt(2.62), now); return [p[0], p[1], p[2] + 0.13]; },   // the start of the narrow axon, just past the cone: the place that the film marks (film/shots/neuron.js)
    },
    cams: {
      wide: { eye: [-2, 2, 17], at: [0.6, 0, 0], fov: 34, aperture: 0.16, focus: 16.6 }, close: { eye: [1.5, 1.2, 5.6], at: [0.2, 0, 0], fov: 34, aperture: 0.06, focus: 4.8 },
      inside: { eye: [0.62, 0.32, 2.35], at: [0.22, -0.06, 0.1], fov: 36, aperture: 0.03, focus: 1.75 }, clump: { eye: [1.0, 0.05, 1.75], at: [0.42, -0.36, 0.5], fov: 34, aperture: 0.02, focus: DIM.clump }, mito: { eye: [1.05, 0.42, 1.5], at: [0.98, 0.18, 0.3], fov: 34, aperture: 0.015, focus: SPOT.mito },
      axon: { eye: [2.2, 0.8, 3.4], at: [5.2, -0.4, 0], fov: 38, aperture: 0.05, focus: 3.6 }, glia: { eye: [4.6, -0.6, 7], at: [2.2, -0.9, 0], fov: 36, aperture: 0.08 },
    },
  });
  return Object.defineProperty(scene, 'tall', { get: () => clamp((1 - E.w / E.h) / .4375) });      // 0 in a wide picture .. 1 in an upright one, as in scenes/body.js
}

/** The explorer. state 0..5: 0 healthy, 1 cell stress, 2 junctions unstable, 3 axon failing, 4 rescue by a neighbour, 5 neuron loss. Illustrative, not clinical stages. */
const LOOP = 7;   // seconds between two messages
export const atlas = {
  title: 'The lower motor neuron',
  info: [
    { anchor: 'soma', title: 'Cell body', normal: 'Gathers thousands of incoming signals and decides when to fire. It also makes most of what the long axon needs.', als: 'The cell body may shrink and lose some of its contacts. Why this happens is still being studied.' },
    { anchor: 'nucleus', title: 'Nucleus and TDP-43', normal: 'Holds the genes. The protein TDP-43 works mostly here, helping to process RNA messages, and shuttles in and out.', als: 'In nearly all cases, TDP-43 is missing from the nucleus of some affected cells. Some inherited forms, such as those linked to SOD1, usually do not show this.' },
    { anchor: 'clumpMain', title: 'TDP-43 clumps', normal: 'A healthy cell keeps its proteins folded, or recycles them. No clumps are expected here.', als: 'TDP-43 can gather into threads and round clumps in the cell around the nucleus. Whether the clumps themselves do the harm is still debated.' },
    { anchor: 'mito', title: 'Mitochondria', normal: 'Turn fuel into the energy the cell runs on. Their inner folds do most of that work.', als: 'They can look abnormal, for example swollen or crowded together. This may be a cause of trouble, a result of it, or both.' },
    { anchor: 'trigger', title: 'Trigger zone', normal: 'Where the axon begins. If enough signals arrive together, the pulse starts here.', als: 'Motor neurons grown from the cells of people with ALS were too easy to excite at first, then fell quiet. What happens in the body is still debated.' },
    { anchor: 'astrocyte', title: 'Support cells', normal: 'Astrocytes and microglia feed, protect and tidy up around the neuron.', als: 'They react and change shape. They can help and may also add stress. In mouse studies they influenced how fast the disease moved.' },
  ],
  params(state, t) {
    const k = clamp(state / 5), on = (a, b) => smooth(a, b, state), u = ((t % LOOP) + LOOP) % LOOP, weak = 1 - on(3.6, 5), f = (u - 3) / 2.6;
    return {
      synapse: (0.25 + 0.6 * smooth(0, 1.6, u) * (1 - smooth(3, 4, u))) * (1 - 0.55 * k), charge: 0.85 * smooth(0.8, 3, u) * (1 - smooth(3.05, 4.4, u)) * weak, fire: f > 0 && f < 1 && weak > 0.25 ? f : -1,
      open: 0.8, tdpOut: on(0.15, 1.6), clump: on(0.7, 2.6), mitoFail: on(1, 3.4), glia: on(0.8, 3.6), sick: 0.95 * on(0.3, 5), world: 0.9 * on(0.2, 3), inside: 0, reach: 17,
    };
  },
};
