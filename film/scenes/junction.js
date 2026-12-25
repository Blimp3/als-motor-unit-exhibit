// The neuromuscular junction: where the nerve ending meets the muscle fibre.
import { clamp, lerp, smooth, add, ease, rgb } from '../../engine/math.js';
import { C, WORLD, mixWorld } from '../palette.js';
import { buildFibre } from './junction/fibre.js';
import { buildTerminal } from './junction/terminal.js';
import { buildInside, releaseSites } from './junction/inside.js';
import { buildCleft } from './junction/cleft.js';
import { buildScenery } from './junction/scenery.js';
import { R, CUT, BRANCHES, REACH, ROOT, bend } from './junction/layout.js';

/** All 0..1 unless noted. */
export const PARAMS = {
  arrive: 0,        // the gold pulse runs down the last myelin, through the twigs and into every contact
  release: 0,       // docked vesicles open into the cleft, acetylcholine spreads
  bind: 0,          // receptors catch it, twist open and light up, nearest first
  muscleFire: 0,    // the muscle's own gold wave: folds first, then along the fibre and down the T-tubules. Drawn only if release and bind are both ENOUGH
  clear: 0,         // acetylcholine is broken down, receptors close, the glow in the ending fades
  retract: 0,       // the contacts let go and pull back, receptors dim and spread
  unanswered: 0,    // a weak flicker reaches the withdrawn tip, sputters and dies
  ghost: 0.5,       // strength of the outline that shows where the ending used to be
  cut: 0,           // opens the near half of the hero contact and the muscle below it
  sick: 0, ill: 0,  // colour drains from the nerve; from the whole world
  range: 32,        // distance from lens to subject, in units: sets haze, contact shading and close-up light
};
const HERO = BRANCHES[1], HERO_END = HERO.D0 + HERO.len;

/** The share of a healthy release, and of receptors that answer, that still makes the fibre fire. A healthy human junction has two to three times what it needs (Slater 2017; Ruff and Lennon 2008,
 *  both in data/models/junction.py), so half is still enough and a small fall changes nothing. Below that the fibre stays silent: it answers fully or not at all. An illustration, not a measured limit. */
export const ENOUGH = 0.5;
export const answer = p => p.release >= ENOUGH && p.bind >= ENOUGH ? p.muscleFire : 0;

export default async function (E) {
  const fibre = buildFibre(E), term = buildTerminal(E), sites = releaseSites(), inside = buildInside(E, sites), cleft = buildCleft(E, sites), scenery = buildScenery(E, fibre.muscle);
  const muscle = E.group(); for (const n of [...fibre.nodes, ...term.nodes, ...inside.nodes, ...cleft.nodes]) if (n.parent) n.parent.parent = muscle; else n.parent = muscle;   // everything that sits on the fibre moves with it
  const near = (x, w) => cleft.receptors.reduce((a, q) => (Math.hypot(q.x - x, q.w - w) < Math.hypot(a.x - x, a.w - w) ? q : a)), star = sites.fusing.reduce((a, s) => (Math.hypot(s.x - 0.1, s.w - 0.02) < Math.hypot(a.x - 0.1, a.w - 0.02) ? s : a)), tipOf = p => term.tip(p?.retract || 0);
  // one molecule of the vesicle on the cut plane, near the lens with nothing in front of it: a label can name acetylcholine and stay on it until a receptor catches it (bind above 0.3)
  const drop = cleft.molecules.filter(m => m.scale > 1 && !(m.rot[3] && m.col[3] < 0.4)).reduce((a, m) => { const d = o => Math.hypot(o.col[0] - 0.109, o.col[1] + 0.413, o.col[2] - 0.126); return d(m) < d(a) ? m : a; });
  const onFibre = (x, h, w) => { const q = bend(x, h, w); return p => { const s = squeeze(p); return [q[0] * s[0], (q[1] + R) * s[1] - R, q[2] * s[1]]; }; };   // a point of the muscle's surface that moves with its shortening
  return E.scene({
    name: 'junction', nodes: [...fibre.nodes, ...term.nodes, ...inside.nodes, ...cleft.nodes, ...scenery.nodes], params: PARAMS, env: { ...WORLD.junction },
    update(t, p, scene) {
      p.clock = t; p.fires = answer(p);                                                      // what is drawn, here and at the anchors: no messenger, no wave, no shortening. muscleFire itself stays as it was given
      p.pale = clamp(p.sick + 0.35 * p.ill); p.pulse = pulseOf(t, p, term);
      { const s = squeeze(p); muscle.scale = s; muscle.pos = [0, R * (s[1] - 1), 0]; }
      fibre.update(t, p); term.update(t, p); inside.update(t, p, term); cleft.update(t, p); scenery.update(t, p); light(scene.env, p, t, tipOf(p));
    },
    anchors: {
      terminal: p => add(tipOf(p), [0, 0.75, 0]), vesicle: bend(star.x, -0.21 + 2 * 0.056, star.w), cleft: bend(0, -0.38, 0.1), messenger: bend(0.03, -0.295, 0.1), molecule: p => cleft.wayOf(drop, p.clock || 0, p), receptor: add(near(0.14, -0.16).pos, [0, 0.05, 0]), fold: bend(0.02, -1.0, 0.27), fibre: onFibre(8.5, 0.02, 4.8), fibreHere: onFibre(3, 0.02, 3.6), fibreFront: onFibre(0.1, 0.02, 4.2), farFibre: bend(-13, 0, 5), restingFibre: bend(3.4, 0.02, 0.6),
      schwannCap: bend(-1.1, 1.55, -2.7), emptyGutter: bend(0, -0.5, 0.35), retractedTip: p => tipOf(p), nerve: ROOT.at(0.985), heminode: bend(6.3, 5.6, -9.6), nucleus: bend(-2.6, 0.35, 2.6),
    },
    cams: {
      wide: { eye: [-9, 13, 27], at: [0.5, -0.4, -1.5], fov: 36, aperture: 0.25 },
      top: { eye: [0, 30, 6], at: [0, 0, 0], fov: 40 },
      hero: { eye: [-2, 4.5, 6], at: [0, -0.4, 0], fov: 34, aperture: 0.03 },
      cleft: { eye: [0.05, -0.36, 0.62], at: [-0.12, -0.42, -0.6], fov: 44, aperture: 0.004, focus: [-0.05, -0.42, 0.0], near: 0.01 },
      pores: { eye: [-0.12, -0.47, 0.42], at: [0.12, -0.2, -0.12], fov: 42, aperture: 0.004, focus: [0.05, -0.24, 0.02], near: 0.01 },
      crests: { eye: [-0.2, -0.27, 0.5], at: [0.08, -0.56, 0.0], fov: 40, aperture: 0.004, near: 0.01 },
      front: { eye: [-0.3, -0.1, 2.9], at: [0, -0.42, 0], fov: 30, aperture: 0.012, near: 0.02 },
      section: { eye: [-1.0, 0.9, 6.0], at: [0, -0.2, 0], fov: 34, aperture: 0.03 },
      gone: { eye: [-5.5, 4.6, 8.5], at: [0.3, 0.2, -1.4], fov: 36, aperture: 0.05 },
    },
  });
}

/** The answer: behind its own wave the fibre shortens and thickens a little. Scale along and across the fibre. */
const SHORTEN = 0.065;
function squeeze(p) { const f = p?.fires || 0, k = p?.cut > 0 ? 0 : smooth(0.235, 0.37, f) * (1 - smooth(0.62, 0.95, f)); return [1 - SHORTEN * k, 1 + 0.4 * SHORTEN * k, 1 + 0.4 * SHORTEN * k]; }

/** Gold light in the nerve: [front position, trail length, strength, resting glow]. Distances run from the end of the last myelin. */
function pulseOf(t, p, term) {
  if (p.unanswered > 0) {                                                       // weak, stuttering, and it never gets past the withdrawn tip
    const u = p.unanswered, tip = HERO.D0 + HERO.len * term.shape(HERO, p.retract).k, sputter = 0.55 + 0.45 * Math.sin(t * 23) * Math.sin(t * 9.1 + 1), die = 1 - smooth(0.52, 0.95, u);
    return [lerp(-15, tip - 0.5, ease.out(clamp(u / 0.5))), 1.8, lerp(0.70, 0.34, smooth(0.2, 0.5, u)) * smooth(0, 0.06, u) * die * lerp(1, sputter, smooth(0.3, 0.55, u)), 0];
  }
  const a = p.arrive; return [lerp(-17, REACH + 5, a), 3.4, 1.15 * smooth(0, 0.05, a) * (1 - smooth(0.82, 1, a)), 0.13 * smooth(0.62, 0.95, a) * (1 - p.clear)];
}

/** Backdrop colours: [seen from afar, seen from inside the gap]. */
const BACK = { bgTop: ['#1c0650', '#020c30'], bgMid: ['#54129a', '#06205e'], bgBot: ['#c22a86', '#1c0a52'], bgGlow: ['#ff8fb8', '#1fb8e8'], fogColor: ['#6a1aa8', '#0a2c86'] };
/** Light, haze and contact shading, fitted to the distance between lens and subject (range): 32 = the whole landscape, 0.6 = inside the cleft. */
function light(e, p, t, tip) {
  const z = clamp(Math.log(32 / p.range) / Math.log(32 / 0.7)), L = (a, b) => a * Math.pow(b / a, z), M = (a, b) => lerp(a, b, z), V = (a, b) => a.map((v, i) => lerp(v, b[i], z)), near = smooth(0.45, 1, z);
  Object.assign(e, mixWorld(WORLD.junction, WORLD.ill, p.ill));
  e.shadowRadius = L(24, 1.9); e.shadowCenter = V([0, -4, 0], [0, -0.3, -0.2]); e.shadowBias = L(0.03, 0.004); e.shadowSoft = M(0.05, 0.10); e.shadow = M(0.85, 0.7); e.aoRadius = L(0.9, 0.055); e.ao = 1;
  e.fogStart = p.range * M(1.35, 1.15); e.fogDensity = M(0.55, 0.50) / p.range; e.fogMax = 0.94; e.fogToBg = M(0.8, 0.35);
  // Wide: a low warm sun from behind the ending rakes over the fibre and shines through the contacts. Close: soft light from above the cut.
  e.keyDir = V([-0.62, 0.50, -0.60], [-0.5, 0.45, 0.75]); e.key = M(3.1, 1.15); e.rimADir = V([0.85, 0.40, -0.35], [0.7, 0.35, -0.75]); e.rimA = M(1.0, 1.1); e.rimBDir = V([0.35, 0.15, 0.9], [-0.6, -0.45, -0.6]); e.rimB = M(0.30, 0.55); e.ambient = M(0.14, 0.09); e.softbox = M(0.7, 0.35); e.saturation = 1.14; e.contrast = M(1.06, 1.14); e.bloom = M(0.5, 0.42);
  // Backdrop: deep violet with one warm window low on the left; inside the gap it turns into blue water with light at the far end.
  e.bgGlowDir = V([-0.55, 0.02, -1], [0.12, 0.0, -1]); e.bgGlowSize = M(7, 3.2); e.bgGlowAmt = lerp(M(0.55, 0.8), 0.45, p.ill); e.bgClouds = 0.5; e.vignette = 0.5;
  for (const k in BACK) { const [a, b] = BACK[k].map(h => rgb(h)), c = rgb(WORLD.ill[k]); e[k] = a.map((v, i) => lerp(lerp(v, b[i], near), c[i], p.ill)); }
  e.shafts = 0.16 * (1 - near); e.shaftRange = p.range * 1.9; e.shaftNoise = 4 / p.range; e.shaftAniso = 0.5;
  // The ill world is dusk: the sun is low and dim, the edges are picked out by cool light from behind, and one ember glows at the horizon.
  if (p.ill > 0) { const k = p.ill; e.key *= lerp(1, 0.62, k); e.rimA *= lerp(1, 1.5, k); e.ambient *= lerp(1, 0.8, k); e.bgGlow = e.bgGlow.map((v, i) => lerp(v, rgb('#ff6a3a')[i], k)); e.bgGlowAmt = lerp(e.bgGlowAmt, 0.6, k); e.vignette = lerp(0.5, 0.75, k); e.saturation = lerp(1.14, 1.02, k); e.contrast = lerp(e.contrast, 1.12, k); }
  // the message lights up what it passes: the hero contact, or the withdrawn tip when nothing answers
  const gap = p.pulse[0] - (HERO_END - 1.4), spark = p.unanswered > 0 ? p.pulse[2] * clamp(1 + (p.pulse[0] - (HERO.D0 + 1.5)) * 0.25) * 0.9 : p.pulse[2] * Math.exp(-gap * gap * 0.12), wave = p.fires > 0 ? smooth(0, 0.08, p.fires) * (1 - smooth(0.14, 0.30, p.fires)) : 0;
  e.points = [{ pos: p.unanswered > 0 ? add(tip, [0, 0.9, 0.9]) : [0, 1.9, 1.4], color: '#ffb830', power: (2.2 * spark + 1.2 * wave) * (1 - near), radius: 5 }, { pos: [-1, 8, 4], color: '#ffd2b0', power: 1.3 * (1 - near), radius: 20 }, { pos: [-0.8, -0.40, -0.25], color: '#2f7cff', power: 0.7 * near, radius: 1.3 }, { pos: [0.5, -0.42, -1.25], color: '#35c8ff', power: 1.5 * near, radius: 1.6 }, { pos: [0.4, 0.3, 1.7], color: '#fff0dc', power: 0.40 * near, radius: 3 }];
}

/** Interactive explorer. state 0..5 is illustrative, not a clinical stage. */
export const atlas = {
  title: 'Neuromuscular junction',
  info: [
    { anchor: 'terminal', title: 'Nerve ending', normal: 'The motor axon ends in a small cluster of coin-shaped contacts. Each is packed with vesicles full of acetylcholine.', als: 'These contacts can weaken and let go early. In mice this can happen while the cell body still looks alive.' },
    { anchor: 'cleft', title: 'Synaptic cleft', normal: 'A gap of about fifty to a hundred nanometres. Acetylcholine crosses it in well under a thousandth of a second, then an enzyme in the fine net breaks it down.', als: 'As the nerve ending withdraws, the gap is no longer bridged and messages stop getting across.' },
    { anchor: 'receptor', title: 'Acetylcholine receptors', normal: 'Five-part channels crowded on the crests of the folds. When two molecules bind, the pore opens and the muscle responds.', als: 'Without a nerve ending above them, the clusters lose density and spread out.' },
    { anchor: 'farFibre', title: 'Muscle fibre', normal: 'One long cell. A pulse at the junction spreads over its whole surface and makes it contract.', als: 'At first the fibre can still contract, but without a nerve it falls silent and slowly thins, unless a nearby motor neuron takes it over.' },
    { anchor: 'schwannCap', title: 'Terminal Schwann cell', normal: 'A thin helper cell that covers the ending and helps maintain it.', als: 'It can stay behind after the nerve leaves, and may help guide new branches to the empty site.' },
  ],
  /** Healthy: a pulse, a release and an answer every few seconds. Later states release less, then let go. */
  params(state, t) {
    const k = clamp(state, 0, 5), gone = k < 1 ? 0 : k < 3 ? 0.45 * smooth(1.2, 3, k) : k < 4 ? lerp(0.45, 0, smooth(3, 4, k)) : smooth(4, 5, k), sick = k < 3 ? 0.75 * smooth(0, 3, k) : k < 4 ? lerp(0.75, 0.1, smooth(3, 4, k)) : smooth(4, 5, k), ok = gone < 0.12, T = 6, u = ((t % T) + T) % T;
    const weak = 1 - 0.6 * sick, base = { retract: gone, sick, ill: 0.8 * sick, ghost: 0.5, range: 24 };
    return ok ? { ...base, arrive: clamp(u / 1.7), release: weak * smooth(1.4, 2.8, u), bind: weak * smooth(1.8, 2.9, u), muscleFire: clamp((u - 2.9) / 2.2), clear: smooth(3.6, 5.6, u) } : { ...base, unanswered: clamp(u / 4) };
  },
};
