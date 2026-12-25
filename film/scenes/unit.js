// The motor unit: a bundle of muscle fibres and the nerves that own them. One neuron, all its scattered fibres.
// The film uses it three times: a healthy unit firing, a neighbour rescuing abandoned fibres, and too many neurons lost.
//
// Everything is driven from the fibre table (unit/table.js). state() below turns the parameters into one small record per fibre
// and one per axon; fibres.js and nerves.js only draw what those records say.
import { clamp, lerp, smooth, smoother, span, kf, noise3, hash1, mix3, mad, rgb } from '../../engine/math.js';
import { C, WORLD, mixWorld } from '../palette.js';
import { FIBRES, PULL, BUNDLE, X_CUT, tableTexture, onFibre, axis, radius, rescued, unitOf } from './unit/table.js';
import { buildFibres } from './unit/fibres.js';
import { buildNerves } from './unit/nerves.js';
import { buildTissue } from './unit/tissue.js';
import { compileTogether } from './unit/warm.js';

export const PARAMS = {
  pulseA: 0, pulseB: 0,            // the gold message: 0 = above the frame, 0.6 = reaches the junctions, 1 = has run out along the fibres
  contractA: 0, contractB: 0,      // pull of our unit and of the neighbour's
  lose: 0,                         // our branches withdraw, one after another
  sprout: 0,                       // the neighbour grows new twigs; they touch down one by one from TOUCH onwards
  strain: 0,                       // the neighbour has too much to carry
  loss: 0,                         // its branches fail too, and those of other axons
  atrophy: 0,                      // fibres without a nerve grow thin
  twitch: 0,                       // brief random flickers of a whole unit
  solo: 0,                         // 1 = only the neighbour's unit twitches, a little slower, so that one can follow it with the eye
  pulseC: 0, contractC: 0,         // the same message and pull for the third axon and its fibres
  showA: 0, showB: 0,              // point out our unit, the neighbour's: its colour runs down the nerve (to 0.35), along its fibres and out to their cut ends (1); the rest steps back
  accent: 1,                       // how strongly
  team: 0,                         // 1 = the pull on the tendon adds up: one unit alone moves it a little, several together move it far. 0 = any unit pulls it all the way
  ill: 0,                          // mood of the world
};
export const TOUCH = 0.60, TOUCH_STEP = 0.045;   // value of `sprout` at which the first new twig lands, and from one landing to the next
const SURVIVE_B = 3, SURVIVE_C = 2;   // contacts of the neighbour and of the other axon that outlast loss = 1
const TEAM = { A: 0.55, B: 0.50, C: 0.30 };                             // share of the full pull that each unit brings when `team` is 1
const BACK = { bgTop: '#120746', bgMid: '#38107a', bgBot: '#6e1668', fogColor: '#38107a', bgGlow: '#ff7a5e' };          // backdrop of the healthy world

/** How well the camera sees a fibre. The neighbour's contacts that outlast the loss are the ones in plain sight. */
const vis = f => Math.cos(f.phi - 0.9) + (f.R > BUNDLE * 0.74 ? 1 : 0);
/** Windows [from, to] of a 0..1 loss parameter for every branch: leaves first, cluster by cluster, then the branches that carried them. */
function lossPlan(X, survive) {
  const keep = [...X.order].sort((a, b) => (vis(b.leaf) - vis(a.leaf)) * (X.unit === 'C' ? -1 : 1)).slice(0, survive), gone = X.order.filter(e => !keep.includes(e)), W = new Map(), k0 = new Map(gone.map((e, k) => [e, k]));
  const walk = e => { if (W.has(e)) return W.get(e); let w;
    if (e.sprout !== undefined) w = [0.10 + 0.09 * e.sprout, 0.24 + 0.09 * e.sprout];
    else if (e.leaf) w = k0.has(e) ? [0.02 + 0.70 * k0.get(e) / gone.length, 0.20 + 0.70 * k0.get(e) / gone.length] : null;
    else { const K = e.kids.map(i => walk(X.edges[i])); w = K.some(k => !k) ? null : [Math.max(...K.map(k => k[1])) - 0.03, Math.max(...K.map(k => k[1])) + 0.07]; }
    W.set(e, w); return w; };
  X.edges.forEach(walk); return W;
}
/** How much of a branch is left (length), 99 = whole. */
const left = (e, w, v) => { if (!w || v <= w[0]) return 99; const u = span(v, w[0], w[1]), full = e.len + (e.leaf ? 0.36 : 0.05), end = e.parent < 0 ? e.len * 0.42 : -0.05; return lerp(full, end, u * u * (3 - 2 * u)); };

// ---- signals the shots and the atlas share ------------------------------------------------------------
/** One message (for pulseA / pulseB): runs down the nerve, reaches every junction at 0.6, spreads along the fibres. u = seconds since it enters the picture. */
export const message = u => (u <= -0.3 || u >= 2.0 ? 0 : kf(u, [[-0.3, 0.30], [0.62, 0.60, 'linear'], [2.0, 1, 'sine']]));
/** One pull (for contractA / contractB): quick, a little eager, then a soft release. u = seconds since it starts. */
export const tug = u => { const up = smoother(0, 0.42, u), over = 0.07 * Math.sin(clamp((u - 0.30) / 0.45) * Math.PI); return (up + over) * (1 - smoother(0.72, 1.55, u)); };
/** Irregular little discharges of group g between two times, never a rhythm: [time, strength]. */
export function twitches(from, to, g = TWITCHER) { const L = []; for (let k = Math.floor(from / SLOT) - 1; k * SLOT < to; k++) { const at = (k + 0.55 * hash1(k * 9.1 + g)) * SLOT; if (hash1(k * 3.7 + g * 17.3) >= 0.48 && at >= from && at < to) L.push([at, 0.5 + 0.5 * hash1(k + g * 5)]); } return L; }
const TWITCHER = 18, SLOT = 0.55;                    // at most one discharge in each slot of this many seconds
/** With `solo` the neighbour's unit twitches to both rhythms, its own and the one of the other axons: the same list for the picture and for the sound. */
export const soloTwitches = (from, to) => [...twitches(from, to), ...twitches(from + LATER, to + LATER, OTHER).map(([t, k]) => [t - LATER, k])].sort((a, b) => a[0] - b[0]);
const OTHER = 2, LATER = 3.1;                        // the group of the other axons, and how far it is shifted against ours
/** The twitch of group g at time t: [strength 0..1, seconds since the last one]. fall: how fast it is over. */
function flicker(t, g, fall = 7) { let s = 0, age = 9; for (const [at, k] of twitches(t - 1.2, t, g)) { const u = t - at; s = Math.max(s, k * smooth(0, 0.05, u) * Math.exp(-Math.max(0, u - 0.05) * fall)); age = Math.min(age, u); } return [s, age]; }

// ---- interactive atlas ----------------------------------------------------------------------------------
export const atlas = {
  title: 'Motor unit',
  info: [
    { anchor: 'tealTrunk', title: 'One motor axon', normal: 'A single motor neuron sends one axon to the muscle. There it branches and reaches many fibres, scattered among those of its neighbours.', als: 'In ALS the axon can fail from its far end. Its branches fall away while the pale myelin sleeves may remain for a time.' },
    { anchor: 'tealJunction', title: 'Contact on a fibre', normal: 'Each fibre has one small contact near its middle. One pulse of the neuron reaches all of its contacts almost at once.', als: 'Contacts can be lost early. At first the fibre is still full-sized and able to pull, but it no longer hears the message.' },
    { anchor: 'violetTrunk', title: 'A neighbouring axon', normal: 'Several neurons share one muscle, each with its own set of fibres. Together they let force rise smoothly.', als: 'A surviving neighbour can grow new twigs to abandoned fibres. Strength can hold for a while, but this help has a limit.' },
    { anchor: 'tealFibre', title: 'Muscle fibre', normal: 'One long cell packed with fine striped threads. When its nerve fires, the stripes draw together and the fibre shortens.', als: 'Without a nerve it falls silent, and over time it grows thin and angular.' },
    { anchor: 'cutFace', title: 'Fibres in cross-section', normal: 'Healthy fibres fit together like rounded paving stones, each filled with hundreds or thousands of threads.', als: 'Lost and rescued fibres change this mosaic: small angular ones appear between full-sized ones, and the gaps fill with connective tissue.' },
    { anchor: 'tendon', title: 'Tendon', normal: 'The fibres end in tough pearly cords that carry their pull to the bone.', als: 'The tendon itself is not the problem. It simply receives less pull as units are lost.' },
  ],
  /** state 0 healthy, 1 cell stress, 2 contacts slip, 3 axon fails, 4 a neighbour helps, 5 neurons lost. A picture, not a measurement. Pulses loop so it stays alive. */
  params(state, t) {
    const k = clamp(state, 0, 5), at = keys => kf(k, keys.map(q => [q[0], q[1], 'linear'])), T = 5.2, u = ((t % T) + T) % T, late = u - T / 2;
    return { pulseA: message(u - 0.4), contractA: tug(u - 1.15), pulseB: message(late - 0.4), contractB: (1 - 0.35 * smooth(4, 5, k)) * tug(late - 1.15),
      lose: at([[1.2, 0], [2, 0.38], [3, 0.86], [3.4, 1]]), sprout: at([[3.3, 0], [4, 1]]), strain: at([[4, 0.15], [4.5, 1]]) * smooth(3.4, 4, k), loss: at([[4.1, 0], [5, 1]]), atrophy: at([[4.4, 0], [5, 1]]), twitch: 0.7 * smooth(4.3, 5, k), ill: at([[0, 0], [1, 0.25], [2, 0.5], [3, 0.82], [4, 0.62], [5, 1]]) };
  },
};

export default async function (E) {
  const uTab = tableTexture(E.gl), { fibres, nerves, tissue } = await compileTogether(E, () => ({ fibres: buildFibres(E, uTab), nerves: buildNerves(E), tissue: buildTissue(E) })), AX = nerves.axons;
  const plan = { A: lossPlan(AX.A, 0), B: lossPlan(AX.B, SURVIVE_B), C: lossPlan(AX.C, SURVIVE_C) }, leafOf = new Map(), sproutOf = new Map();
  for (const u of 'ABC') for (const e of AX[u].edges) if (e.leaf) (e.sprout === undefined ? leafOf : sproutOf).set(e.leaf.i, e);
  const S = FIBRES.map(() => ({ teal: 0, violet: 0, silent: 0, thin: 0, pull: 0, front: 0, light: 0 })), G = { A: {}, B: {}, C: {} }, land = rescued.map(f => onFibre(f, f.jx, f.ja, 0.3).p);

  // when each sprout sets out and when it lands, as values of `sprout`
  const go = k => 0.02 + 0.035 * ((k * 3) % 7), touch = k => TOUCH + TOUCH_STEP * k;
  const grown = (e, v) => { const u = span(v, go(e.sprout), touch(e.sprout)), s = Math.sin(u * Math.PI); return e.len * clamp(u + 0.022 * s * Math.sin(u * 23 + e.sprout * 2)) + 0.36 * smooth(touch(e.sprout), touch(e.sprout) + 0.05, v) + (v > touch(e.sprout) + 0.05 ? 60 : 0) - (u <= 0 ? 0.05 : 0); };

  function state(t, p) {
    const fall = 7 - 3 * p.solo, f1 = flicker(t, TWITCHER, fall), f2 = flicker(t + LATER, OTHER, fall), one = p.solo > 0.5, own = one && f2[0] > f1[0] ? f2 : f1, tw = [p.twitch * own[0], one ? 0 : p.twitch * f2[0]], age = [own[1], f2[1]], pull = { A: p.contractA, B: Math.max(p.contractB, tw[0]), C: Math.max(p.contractC, tw[1] * 0.8) };
    const lit = { A: smooth(0, 0.35, p.showA), B: smooth(0, 0.35, p.showB), C: 0 }, away = u => p.accent * (1 - lit[u]) * Math.max(lit.A, lit.B);
    const flick = p.strain * (0.30 + 0.45 * Math.max(0, noise3(t * 3.1, 7)) + 0.20 * Math.max(0, noise3(t * 7.3, 3)));
    const PA = { A: p.pulseA, B: p.pulseB, C: p.pulseC }, F = q => clamp((q - 0.57) / 0.40) * 11.5, L = q => smooth(0.565, 0.60, q) * (1 - smooth(0.90, 1, q));
    for (const u of 'ABC') {
      const g = G[u], q = PA[u], v = u === 'A' ? p.lose : p.loss, sp = u === 'B';
      g.front = q / 0.6; g.amp = smooth(0, 0.04, q) * (1 - smooth(0.80, 1, q)) * (sp ? 1 - 0.35 * p.strain : 1); g.hit = smooth(0.575, 0.605, q) * (1 - smooth(0.64, 0.86, q)) + (sp ? tw[0] : u === 'C' ? tw[1] : 0) * 0.5;
      g.sick = u === 'A' ? 0.75 * smooth(0, 0.35, p.lose) : clamp((sp ? 0.30 * p.strain : 0) + (sp ? 0.45 : 0.6) * smooth(0, 0.6, p.loss)); g.glow = u === 'A' ? 1 - p.lose : (sp ? 1.15 : 0.5) * (1 - flick) * (1 - 0.55 * p.loss); g.show = [u === 'A' ? clamp(p.showA / 0.35) : u === 'B' ? clamp(p.showB / 0.35) : 0, p.accent, away(u)];
      g.keep = e => { const w = plan[u].get(e); if (e.sprout !== undefined) { const a = grown(e, p.sprout), b = left(e, w, v); return b < 50 ? Math.min(a, b) : a > 50 ? 99 : a; } return left(e, w, v); };
    }
    const held = (e, u, v) => { const w = plan[u].get(e); return w ? 1 - smooth(w[0] - 0.01, w[0] + 0.05, v) : 1; };          // 1 = still connected
    FIBRES.forEach((f, i) => {
      const s = S[i], e = leafOf.get(i), sp = sproutOf.get(i); let on = 1; s.teal = s.violet = 0;
      if (f.unit === 'A') { s.teal = held(e, 'A', p.lose); on = s.teal; if (sp) { s.violet = smooth(touch(f.sprout), touch(f.sprout) + 0.16, p.sprout) * held(sp, 'B', p.loss); on = Math.max(on, s.violet); } }
      else if (f.unit === 'B') on = s.violet = held(e, 'B', p.loss); else if (f.unit === 'C') on = held(e, 'C', p.loss); else on = 1 - smooth(0.1, 0.6, p.loss - 0.5 * f.seed) * (f.seed > 0.25 ? 1 : 0);
      s.silent = 1 - on; s.thin = s.silent * smooth(0, 1, p.atrophy * (0.82 + 0.3 * hash1(i + 5)) ) ;
      const byB = f.unit === 'B' || (sp && s.violet > 0), P = f.unit === 'A' && !byB ? pull.A * s.teal : byB ? Math.max(pull.B * s.violet, pull.A * s.teal) : f.unit === 'C' ? pull.C * on : 0; s.pull = P;
      const q = byB && s.teal < 0.5 ? p.pulseB : f.unit === 'A' ? p.pulseA : f.unit === 'B' ? p.pulseB : f.unit === 'C' ? p.pulseC : 0, tl = (byB ? tw[0] : f.unit === 'C' ? tw[1] : 0); s.front = tl > 0.02 && q <= 0 ? 0.3 + (26 - 9 * p.solo) * age[byB ? 0 : 1] : F(q); s.light = (L(q) * (byB ? 1 - 0.3 * p.strain : 1) + (q <= 0 ? tl * 0.95 : 0)) * on;
    });
    const best = Math.max(...S.map(s => s.pull)); if (!p.team) return best * PULL;
    const each = { A: 0, B: 0, C: 0 }; S.forEach((s, i) => { const u = FIBRES[i].unit; if (u) each[u] = Math.max(each[u], s.pull); });          // what each unit adds to the pull on the tendon
    return PULL * lerp(best, Object.keys(TEAM).reduce((q, u) => q + TEAM[u] * each[u], 0), p.team);
  }
  /** Lift of a contact when its fibre swells or shrinks, so nerves stay on the skin. */
  const liftOf = pull => f => { const s = S[f.i], d = 1 / 3.1, sq = s.pull > 0.001 ? clamp(s.pull * 4) * (d * pull / Math.tanh((f.xT - f.jx) / 3.1) + 0.20 * s.pull) : 0, r0 = radius(f, f.jx, f.ja), r1 = radius(f, f.jx, f.ja, s.thin) / Math.sqrt(Math.max(0.5, 1 - sq)); return r1 - r0; };

  /** The thickest branch below a trunk: it stays in the picture when the trunk itself is above the frame. */
  const mainBranch = u => { const L = AX[u].edges; return L[0].kids.map(i => L[i]).reduce((a, b) => (b.n > a.n ? b : a)); }, sideBranch = AX.B.edges[0].kids.map(i => AX.B.edges[i]).sort((a, b) => b.n - a.n)[1], lowerBranch = mainBranch('A').kids.map(i => AX.A.edges[i]).reduce((a, b) => (b.n > a.n ? b : a));          // the neighbour's second limb comes down on the camera side

  const scene = E.scene({
    name: 'unit', nodes: [...fibres.nodes, ...nerves.nodes, ...tissue.nodes], params: PARAMS, env: { ...WORLD.muscle },
    update(t, p, scene) {
      const pull = state(t, p), lift = liftOf(pull); for (const u of 'ABC') G[u].lift = lift;
      fibres.update(S, pull, p.ill, t, [span(p.showA, 0.30, 1), span(p.showB, 0.30, 1), p.accent]); nerves.update(G, t, rescued.map((f, k) => bloomOf(k, p))); tissue.update(t, p.ill, 1 - 0.35 * p.ill); light(scene.env, t, p);
    },
    anchors: {
      unitCentre: () => [0, bow0, 0], tealTrunk: () => AX.A.edges[0].cv.at(0.93), violetTrunk: () => AX.B.edges[0].cv.at(0.95), tealAxon: () => mainBranch('A').cv.at(0.30), 
      tealNerve: () => (tall() ? forkOf(53).cv.at(0.88) : mainBranch('A').cv.at(0.72)), violetNerve: () => (tall() ? skinOf(violetShow, 0.08) : sideBranch.cv.at(0.9)),          // where a label names the nerve: on its thickest limb, but vertical video cuts that off, so there nearer to the fibre
      lostAxon: () => lowerBranch.cv.at(0.30), violetAxon: () => sideBranch.cv.at(0.9), tealJunction: () => skinOf(tealShow, 0.08), violetJunction: () => skinOf(violetShow, 0.08), frontJunction: () => skinOf(FIBRES[53], 0.08),   // 53: the teal junction nearest to the lens when the shot opens (measured: out/unit/near.js)
      sproutTip: () => nerves.tips[LEAD], rescued: () => skinOf(rescued[LEAD], 0.05), rescuedFibre: () => skinAt(rescued[LEAD], -1.6), thinFibre: () => skinAt(tealShow, -3.2), tealFibre: () => skinAt(tealShow, -4.4), tendon: () => [11, axis(FIBRES[0], 11)[1], 0.6], cutFace: () => [X_CUT, 0.4, 1.5],
      tealEnd: () => endOf(tealShow), violetEnd: () => endOf(violetShow), violetFibre: () => skinAt(violetShow, -4.4), twitchFibre: () => skinAt(violetShow, -3.7), 
      // The same names on vertical video, which shows only the middle third: another place of the same kind that stays in the frame.
      orphanFibre: () => (tall() ? skinAt(FIBRES[48], -4.4) : skinAt(FIBRES[53], -4.3)), neighbourUnit: () => (tall() ? skinAt(FIBRES[48], -3.4) : sideBranch.cv.at(0.9)), newBranch: () => (tall() ? onSprout(5, 0.4) : nerves.tips[FREE]), lostNerve: () => (tall() ? AX.A.edges.find(e => e.leaf?.i === 53).cv.at(0.42) : forkOf(56).cv.at(0.85)),          // violetShow outlasts the loss and keeps its nerve: this one twitches. Fibre 53 lies just below it, with an empty contact in plain sight
    },
    cams: {
      wide: { eye: [-17.0, 6.0, 12.3], at: [-1.1, -0.6, 0.2], fov: 34, aperture: 0.12, focus: [-4.2, 1.4, 2.2] },
      face: { eye: [-14, 2.6, 6.5], at: [-6.5, 0.2, 0.6], fov: 32, aperture: 0.05 },
      junction: { eye: [-4.5, 6.0, 6.6], at: [-1.4, 2.4, 2.2], fov: 32, aperture: 0.05 },
      nerves: { eye: [-6, 7.5, 13], at: [0.3, 2.2, 1.6], fov: 34, aperture: 0.09 },
      sprout: { eye: [-2.5, 6.0, 9.0], at: [0.4, 2.2, 2.6], fov: 34, aperture: 0.06 },
      tendon: { eye: [2, 4.5, 12], at: [8.5, 0, 0], fov: 34, aperture: 0.08 },
    },
  });
  const tall = () => E.h > E.w, forkOf = i => AX.A.edges[AX.A.edges.find(e => e.leaf?.i === i).parent];                    // the branch that forks just before it reaches fibre i
  const bow0 = 0.3, best = L => L.reduce((m, f) => (vis(f) > vis(m) ? f : m)), tealShow = best(unitOf('A')), violetShow = best(unitOf('B')), LEAD = rescued.reduce((m, f, k) => (vis(f) > vis(rescued[m]) ? k : m), 0), FREE = rescued.findIndex(f => f.i === 53);          // FREE: the twig that grows alone, on the left of the picture
  const onSprout = (k, most) => { const e = AX.B.sprouts[k]; return e.cv.at(clamp(G.B.keep(e) / e.len, 0, most)); };          // a point on a new twig: rides on its tip, but no further along than `most` (0..1)
  const skinOf = (f, l) => { const s = S[f.i]; return onFibre(f, f.jx, f.ja, l, s.thin).p; }, skinAt = (f, x) => onFibre(f, x, 0.95, 0.02, S[f.i].thin).p, endOf = f => axis(f, f.xC - 0.05);

  function light(e, t, p) {
    Object.assign(e, mixWorld(WORLD.muscle, WORLD.ill, p.ill));
    for (const k in BACK) e[k] = mix3(rgb(BACK[k]), rgb(WORLD.ill[k]), smooth(0, 1, p.ill));     // a cooler backdrop than the shared world: here the muscle itself is the warm thing
    Object.assign(e, { shadowRadius: 10.5, shadowCenter: [1.0, 0.8, 0], shadowBias: 0.02, aoRadius: 0.42, keyDir: [-0.44, 0.84, -0.16], key: lerp(3.3, 2.5, p.ill), ambient: lerp(0.11, 0.18, p.ill), softbox: 0.95, fogStart: 21, fogDensity: 0.055, rimADir: [0.35, 0.50, -0.80], rimAColor: mix3(rgb('#ffc2d6'), rgb('#b9b4f5'), p.ill), rimA: 2.4, rimBDir: [-0.80, -0.35, 0.50], rimBColor: mix3(rgb('#ff6f8f'), rgb('#8f7be0'), p.ill), rimB: lerp(0.70, 0.60, p.ill), bgGlowDir: [0.80, 0.02, -0.60], bgGlowSize: 9, shafts: 0.10, shaftRange: 34, shaftNoise: 0.35 });
    e.bgGlowAmt *= 1 - 0.75 * p.loss; e.exposure = 1 - 0.10 * p.loss * p.ill;
    const P = [];
    for (const [u, q] of [['A', p.pulseA], ['B', p.pulseB], ['C', p.pulseC]]) { const X = AX[u].edges[0], fr = q / 0.6, v = smooth(0, 0.04, q) * (1 - smooth(0.58, 0.72, q)) * (u === 'A' ? 1 - smooth(0.6, 0.95, p.lose) : 1); if (v > 0.01) P.push({ pos: mad(X.cv.at(clamp(fr / X.d1)), [0, 0, 1], 0.4), color: C.signal, power: 5 * v, radius: 3.2 }); }
    rescued.forEach((f, k) => { const b = bloomOf(k, p); if (b > 0.01) P.push({ pos: land[k], color: '#ffb27a', power: 5 * b, radius: 2.4 }); });
    e.points = P.sort((a, b) => b.power - a.power).slice(0, 8);
  }
  const bloomOf = (k, p) => { const u = p.sprout - touch(k); return u <= 0 ? 0 : smooth(0, 0.02, u) * Math.exp(-u * 8) * (1 - smooth(0.90, 1, p.sprout)); };
  return scene;
}
