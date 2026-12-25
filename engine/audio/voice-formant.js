// Soma engine, voice A: a talking formant synthesizer in the Klatt tradition. Pure code: no samples, no libraries.
//
//   synthLine(text, opts) -> { samples, words:[{word,start,end}], phones:[{p,start,end,word}], rate, f0 }
//
// The chain, top to bottom in this file:
//   1 PHONES       what each sound is: formant targets, natural length, noise colour, where it pulls its neighbours
//   2 allophones   how sounds change in company: flapped T, dark L, puffs of breath after P T K, swallowed stops
//   3 durations    Klatt's rules: stress, position, phrase-final lengthening, clusters, voiced or voiceless neighbours
//   4 melody       falling baseline, pitch accents on content words, final falls, rises at commas
//   5 tracks       every control value over time, one value per millisecond
//   6 synthesis    LF glottal pulses and breath through a cascade of 24 resonances, hiss and bursts through their own filters
import { tokenize } from './lexicon-a.js';
import { rng, clamp, lerp } from '../math.js';

const SR = 48000, HOP = 48, FPS = SR / HOP;                       // one control frame = 1 ms

/** Voice settings. Pass any of these in opts to change the narrator. */
export const VOICE = {
  f0: 102,            // resting pitch in Hz
  range: 1,           // melody size: 0 = monotone, 1 = natural, 1.4 = storyteller
  rate: 1.1,          // length factor: above 1 = slower
  minRate: 0.74,      // the fastest it may go to fit maxDur
  tract: 1,           // formant scale: 1 = adult man, 1.15 = adult woman
  rd: 1.05,           // glottal pulse shape: 0.7 pressed, 1 clear, 1.6 soft, 2.4 breathy
  breath: 1,          // breath noise in the voice
  crisp: 1,           // level of consonant noise
  pause: 1,           // pause length factor
  seed: 7,
};

// ---- 1. PHONES --------------------------------------------------------------------------------
// Vowels: len = [natural, shortest] in ms, t = [[position 0..1, F1, F2, F3], ...], b = bandwidths of F1 F2 F3.
const vow = (len, t, b = [70, 90, 140]) => ({ kind: 'open', vowel: true, len, t, b });
export const PH = {
  IY: vow([155, 60], [[0, 330, 2100, 2820], [.45, 285, 2280, 2960], [1, 290, 2260, 2940]], [55, 100, 180]),
  IH: vow([135, 45], [[0, 400, 1870, 2560], [.6, 430, 1780, 2560], [1, 450, 1690, 2560]], [60, 95, 140]),
  EY: vow([190, 80], [[0, 490, 1780, 2520], [.25, 470, 1850, 2540], [.85, 340, 2140, 2700], [1, 330, 2160, 2710]], [65, 95, 150]),
  EH: vow([150, 65], [[0, 540, 1720, 2510], [.5, 570, 1680, 2510], [1, 590, 1600, 2510]], [70, 90, 140]),
  AE: vow([220, 80], [[0, 620, 1740, 2450], [.4, 670, 1690, 2440], [1, 680, 1560, 2440]], [80, 100, 150]),
  AEN: vow([220, 85], [[0, 540, 1900, 2560], [.4, 580, 1840, 2520], [1, 660, 1580, 2470]], [85, 110, 160]),          // before M and N
  AA: vow([230, 95], [[0, 720, 1170, 2520], [1, 710, 1190, 2520]], [85, 85, 140]),
  AO: vow([230, 95], [[0, 600, 930, 2480], [.6, 620, 960, 2480], [1, 620, 1010, 2480]], [80, 85, 130]),
  AH: vow([140, 60], [[0, 620, 1210, 2520], [1, 610, 1240, 2520]], [75, 90, 140]),
  OW: vow([210, 80], [[0, 540, 1080, 2400], [.3, 520, 1020, 2380], [.9, 390, 860, 2320], [1, 380, 850, 2320]], [70, 80, 130]),
  UH: vow([155, 60], [[0, 450, 1120, 2350], [1, 470, 1180, 2380]], [65, 85, 130]),
  UW: vow([200, 70], [[0, 340, 1220, 2250], [.6, 310, 1000, 2230], [1, 310, 960, 2230]], [60, 85, 130]),
  ER: vow([190, 80], [[0, 470, 1330, 1640], [.4, 460, 1320, 1600], [1, 450, 1340, 1620]], [65, 90, 110]),
  AY: vow([245, 120], [[0, 700, 1180, 2520], [.35, 710, 1260, 2500], [.88, 420, 1950, 2580], [1, 400, 1990, 2600]], [80, 95, 150]),
  AW: vow([255, 110], [[0, 690, 1380, 2480], [.35, 710, 1270, 2450], [.9, 440, 900, 2350], [1, 430, 880, 2350]], [80, 90, 140]),
  OY: vow([270, 130], [[0, 520, 860, 2400], [.35, 530, 930, 2400], [.88, 400, 1880, 2520], [1, 390, 1930, 2560]], [75, 95, 140]),
  AX: { ...vow([95, 45], [[0, 500, 1400, 2480], [1, 500, 1400, 2480]], [75, 100, 150]), loose: .5 },
  IX: { ...vow([90, 42], [[0, 410, 1760, 2560], [1, 410, 1760, 2560]], [65, 100, 150]), loose: .3 },
  AXR: { ...vow([130, 60], [[0, 460, 1330, 1680], [.4, 450, 1320, 1620], [1, 450, 1340, 1640]], [70, 90, 110]) },
  // glides and liquids: `tr` = how far (ms) the glide reaches into the neighbour, `av` = loudness
  EL: { kind: 'open', vowel: true, syl: true, len: [170, 85], t: [[0, 480, 880, 2600], [1, 450, 800, 2620]], b: [75, 110, 180], tr: 55 },
  W: { kind: 'open', len: [78, 50], t: [[0, 300, 640, 2180], [1, 300, 640, 2180]], b: [60, 90, 150], tr: 75, av: .72 },
  Y: { kind: 'open', len: [75, 40], t: [[0, 270, 2260, 3020], [1, 270, 2260, 3020]], b: [55, 120, 220], tr: 80, av: .7 },
  R: { kind: 'open', len: [80, 40], t: [[0, 320, 1090, 1420], [1, 320, 1090, 1420]], b: [65, 100, 120], tr: 80, av: .75 },
  RC: { kind: 'open', len: [95, 50], t: [[0, 470, 1270, 1640], [1, 450, 1300, 1620]], b: [70, 95, 120], tr: 100, av: .85 },   // after a vowel: "far"
  L: { kind: 'open', len: [75, 45], t: [[0, 340, 1120, 2750], [1, 340, 1120, 2750]], b: [70, 130, 220], tr: 45, av: .7 },
  LD: { kind: 'open', len: [90, 50], t: [[0, 470, 830, 2620], [1, 450, 790, 2640]], b: [75, 110, 200], tr: 95, av: .8 },       // after a vowel: "call"
  // nasals: the notch each one cuts into the spectrum is set in render()
  M: { kind: 'closed', nasal: true, len: [72, 55], place: 'lab', av: .62 },
  N: { kind: 'closed', nasal: true, len: [64, 45], place: 'alv', av: .62 },
  NG: { kind: 'closed', nasal: true, len: [90, 60], place: 'vel', av: .6 },
  // hiss: db = level against a stressed vowel, hp = nothing below this, band = [[centre, width, weight], ...]
  F: { kind: 'closed', fric: true, len: [95, 70], place: 'dent', db: -20, hp: 900, band: [[1500, 1400, .5], [4200, 3000, .6], [8200, 5000, 1]] },
  V: { kind: 'closed', fric: true, voiced: true, len: [58, 42], place: 'dent', db: -27, hp: 900, band: [[1500, 1400, .5], [4200, 3000, .6], [8200, 5000, 1]], av: .38, lp: 1600 },
  TH: { kind: 'closed', fric: true, len: [90, 62], place: 'inter', db: -21, hp: 1300, band: [[1700, 1200, .4], [5600, 3000, .8], [8800, 4500, 1]] },
  DH: { kind: 'closed', fric: true, voiced: true, len: [48, 32], place: 'inter', db: -30, hp: 1300, band: [[1700, 1200, .5], [5600, 3000, .8], [8800, 4500, 1]], av: .38, lp: 1500 },
  S: { kind: 'closed', fric: true, len: [105, 65], place: 'sib', db: -10, hp: 3700, band: [[4700, 900, .55], [6100, 1300, 1], [8000, 2200, .7], [10800, 4000, .3]] },
  Z: { kind: 'closed', fric: true, voiced: true, len: [76, 45], place: 'sib', db: -15, hp: 3700, band: [[4700, 900, .55], [6100, 1300, 1], [8000, 2200, .7], [10800, 4000, .3]], av: .42, lp: 1100 },
  SH: { kind: 'closed', fric: true, len: [105, 75], place: 'pal', db: -8, hp: 1900, band: [[2650, 500, 1], [3700, 800, .75], [5200, 1800, .4], [7500, 3000, .16]] },
  ZH: { kind: 'closed', fric: true, voiced: true, len: [70, 45], place: 'pal', db: -14, hp: 1900, band: [[2650, 500, 1], [3700, 800, .7], [5200, 1800, .35]], av: .42, lp: 1100 },
  HH: { kind: 'closed', h: true, len: [70, 35], place: 'glot' },
  // stops: len = silence before the release. burst: db, ms, bands. vot = puff of breath (ms) [strong position, weak position, after S]
  P: { kind: 'closed', stop: true, len: [88, 55], place: 'lab', vot: [52, 26, 12], burst: { db: -15, ms: 9, hp: 250, band: [[700, 900, 1], [1900, 1600, .6], [4500, 4000, .35]] } },
  T: { kind: 'closed', stop: true, len: [74, 45], place: 'alv', vot: [64, 32, 16], burst: { db: -7, ms: 20, hp: 2200, band: [[3900, 1300, 1], [5600, 2000, .8], [8000, 3500, .5]] } },
  K: { kind: 'closed', stop: true, len: [78, 48], place: 'vel', vot: [68, 36, 20], burst: { db: -8, ms: 24, hp: 700, band: [['F2', 420, 1], [4300, 1500, .28]] } },
  B: { kind: 'closed', stop: true, voiced: true, len: [84, 50], place: 'lab', vot: [8, 5, 5], burst: { db: -19, ms: 7, hp: 250, band: [[600, 800, 1], [1700, 1500, .5]] } },
  D: { kind: 'closed', stop: true, voiced: true, len: [72, 42], place: 'alv', vot: [14, 9, 9], burst: { db: -13, ms: 11, hp: 2000, band: [[3700, 1300, 1], [5200, 2200, .6]] } },
  G: { kind: 'closed', stop: true, voiced: true, len: [76, 45], place: 'vel', vot: [22, 14, 14], burst: { db: -13, ms: 17, hp: 700, band: [['F2', 380, 1], [4200, 1500, .2]] } },
  CH: { kind: 'closed', stop: true, affr: 'SH', len: [58, 40], fr: [92, 62], place: 'pal' },
  JH: { kind: 'closed', stop: true, voiced: true, affr: 'ZH', len: [54, 36], fr: [58, 40], place: 'pal' },
  DX: { kind: 'closed', flap: true, voiced: true, len: [24, 20], place: 'alv', av: .4 },
  _: { kind: 'pause', len: [0, 0] },
};
// Where each place of articulation pulls F2 and F3 of its neighbour: value at the edge = slope x target + offset (locus equations).
// f1 = first formant at the edge, tr = [glide out of the consonant, glide into it] in ms.
export const LOCUS = {
  lab: { f2: [.78, 210], f3: [.68, 700], f1: 330, tr: [50, 55] },
  alv: { f2: [.42, 1030], f3: [.42, 1560], f1: 320, tr: [65, 65] },
  vel: { f2: null, f3: null, f1: 330, tr: [70, 75] },             // depends on the vowel, see locus()
  dent: { f2: [.72, 330], f3: [.6, 920], f1: 330, tr: [50, 55] },
  inter: { f2: [.5, 730], f3: [.5, 1280], f1: 320, tr: [50, 55] },
  sib: { f2: [.45, 900], f3: [.4, 1540], f1: 340, tr: [55, 60] },
  pal: { f2: [.35, 1230], f3: [.3, 1830], f1: 320, tr: [70, 70] },
  glot: { f2: [1, 0], f3: [1, 0], f1: null, tr: [1, 1] },
};
/** Balance of the noise parts. hh = H, asp = puff after P T K, breath = air in vowels, cut = where breath noise starts to fall off (Hz). */
export const AIR = { hh: .6, asp: .5, breath: .035, cut: 1900, air: .12 };
const NEUTRAL = [480, 1450, 2500];
function locus(place, [f1, f2, f3]) {
  const L = LOCUS[place], F1 = L.f1 == null ? f1 : lerp(L.f1, f1, .12);
  if (place !== 'vel') return [F1, L.f2[0] * f2 + L.f2[1], L.f3[0] * f3 + L.f3[1]];
  const k = clamp((f2 - 1350) / 350);                             // front K ("key") and back K ("call") are different sounds
  const b2 = Math.max(1.05 * f2 + 160, 900), a2 = .4 * f2 + 1400, F2 = lerp(b2, a2, k);
  return [F1, F2, Math.max(F2 + 280, lerp(.35 * f3 + 1380, .4 * f3 + 1560, k))];
}

// ---- 2. allophones ----------------------------------------------------------------------------
const PAUSE = { ',': .2, ';': .28, ':': .32, '.': .46, '?': .46, '!': .46 };
const ONSETS = new Set('P R,P L,B R,B L,T R,D R,K R,K L,G R,G L,F R,F L,TH R,SH R,S L,S P,S T,S K,S M,S N,S W,T W,K W,D W,P Y,B Y,K Y,F Y,M Y,V Y,HH Y,S P R,S T R,S K R,S P L,S K W,S K L'.split(','));
const isV = s => !!s && !!PH[s.p]?.vowel;

/** Words → flat list of sounds { p, st, w, wi, wf, syl, on } with pauses. st = stress, on = belongs to the start of its syllable. */
function toPhones(toks) {
  const out = [{ p: '_', gap: .03 }];
  toks.forEach((t, w) => {
    const ph = t.phones.map(s => ({ p: s.replace(/\d$/, ''), st: /\d$/.test(s) ? +s.at(-1) : -1 })), n = ph.length, vi = ph.flatMap((q, i) => q.st >= 0 ? [i] : []);
    // syllables: each consonant run between vowels gives as much as it can to the next syllable
    ph.forEach((q, i) => { q.w = w; q.wi = i === 0; q.wf = i === n - 1; q.nsyl = vi.length; });
    vi.forEach((v, k) => {
      const prev = k ? vi[k - 1] : -1; let s = prev + 1;
      if (k) while (s < v && v - s > 1 && !ONSETS.has(ph.slice(s, v).map(q => q.p).join(' '))) s++;
      if (k && v - s === 1 && ph[s].p === 'NG') s++;
      for (let i = prev + 1; i < s; i++) ph[i].syl = k - 1;
      for (let i = s; i <= v; i++) { ph[i].syl = k; ph[i].on = i < v; }
      ph[v].strong = ph[v].st > 0;
    });
    const last = vi.at(-1) ?? 0; for (let i = last + 1; i < n; i++) ph[i].syl = Math.max(0, vi.length - 1);
    ph.forEach(q => { q.sst = Math.max(0, ph[vi[q.syl]]?.st ?? 0); q.lastSyl = q.syl === vi.length - 1; });
    out.push(...ph);
    if (t.brk && t.brk !== '|') out.push({ p: '_', gap: PAUSE[t.brk], brk: t.brk });
    else if (t.brk === '|') out.at(-1).minor = true;
  });
  out.at(-1).gap = .16;
  const s = out;
  for (let i = 0; i < s.length; i++) {
    const a = s[i], b = s[i + 1], z = s[i - 1];
    if (a.p === 'AH' && a.st === 0) a.p = 'AX'; if (a.p === 'IH' && a.st === 0 && a.nsyl > 1) a.p = 'IX'; if (a.p === 'ER' && a.st === 0) a.p = 'AXR';
    if (a.p === 'AE' && /^(M|N)$/.test(b?.p)) a.p = 'AEN';
    if (a.p === 'R' && isV(z) && !a.on) a.p = 'RC';
    if (a.p === 'L' && !a.on) a.p = 'LD';
    if (a.p === 'AX' && b?.p === 'L' && z && !isV(z) && !(s[i + 2] && s[i + 2].st >= 0 && s[i + 2].w === a.w)) { a.p = 'EL'; a.wf = b.wf; s.splice(i + 1, 1); }
  }
  for (let i = 1; i < s.length - 1; i++) {
    const a = s[i], b = s[i + 1], z = s[i - 1];
    // T and D between vowels, before a weak one, become a quick tap: "motor", "matter"
    if ((a.p === 'T' || a.p === 'D') && (isV(z) || z.p === 'RC') && isV(b) && b.st === 0 && !a.wi && a.p === 'T') a.p = 'DX';
    // the same sound twice in a row is said once, longer
    if (a.p === b.p && a.p !== '_' && !isV(a) && a.w !== b.w) { b.long = 1.35; b.dbl = true; s.splice(i, 1); i--; continue; }
    if (a.p === 'LD' && b.p === 'L') { b.long = 1.2; }
    // a vowel that starts a phrase, or a stressed one after another vowel, begins with a small catch in the throat
    if (isV(a) && a.wi && (z.p === '_' || (isV(z) && a.st > 0))) a.glott = true;
  }
  return s;
}

// ---- 3. durations -----------------------------------------------------------------------------
function durations(s, toks, rate, V) {
  const nextPause = []; { let k = 0, m = 0; for (let i = s.length - 1; i >= 0; i--) { if (s[i].p === '_') { k = 1; m = 0; } else if (s[i].minor) m = 1; nextPause[i] = k ? 1 : m ? .5 : 0; if (s[i].st >= 0 && s[i].p !== '_') { k = 0; m = 0; } } }
  s.forEach((a, i) => {
    if (a.p === '_') { a.dur = i === 0 || i === s.length - 1 ? a.gap : a.gap * V.pause * lerp(1, rate, .8); return; }
    const P = PH[a.p], b = s[i + 1], z = s[i - 1], v = isV(a), fin = nextPause[i], weak = toks[a.w].weak; let [inh, min] = P.len, k = 1;
    const cons = q => q && q.p !== '_' && !isV(q);
    if (v) {
      k *= fin === 1 ? 1.3 : fin ? 1 : .68;                                        // phrase-final syllables are long
      if (!a.lastSyl) k *= .88;
      if (a.nsyl > 1) k *= a.nsyl > 2 ? .8 : .86;
      if (a.st === 0) { min *= .6; k *= P.loose || a.p === 'AXR' ? .9 : .7; } else if (a.st === 2) k *= .85;
      if (weak && !fin) k *= .82;
      let q = b; if (q && /^(RC|LD|M|N|NG)$/.test(q.p) && !q.on && cons(s[i + 2]) && !s[i + 2].on && s[i + 2].w === a.w) q = s[i + 2];   // "hold": the D counts, not the L
      const Q = q && PH[q.p]; let c = 1; if (q && !q.on && q.w === a.w) c = Q.stop && !Q.voiced ? .7 : Q.fric && !Q.voiced ? .85 : Q.fric ? 1.4 : Q.stop ? 1.2 : Q.nasal ? .9 : 1;
      k *= fin === 1 ? c : .65 + .35 * c;
      if (isV(b)) k *= 1.1; if (isV(z)) k *= .85;
    } else {
      if (fin && !a.on) k *= fin === 1 ? (P.stop ? 1.05 : 1.35) : 1.1;
      if (!a.wi) k *= .88; else if (a.sst > 0 && !weak) k *= 1.08;
      if (a.sst === 0) { min *= .75; k *= .8; }
      if (cons(b) && cons(z)) k *= .62; else if (cons(b)) k *= .8; else if (cons(z)) k *= .8;
      if (weak) k *= .9;
    }
    k *= a.long || 1; if (toks[a.w].mark === '*' && a.sst > 0) k *= 1.18;
    k *= rate; a.dur = Math.max(min * .85, (inh - min) * k + min * Math.min(1.15, Math.sqrt(k + .25))) / 1000;
    if (P.affr) a.fr = lerp(P.fr[1], P.fr[0], clamp(k * .75)) / 1000 * lerp(1, rate, .5);
  });
  // Breath after P T K is spoken inside the next sound, so that sound gets extra time.
  s.forEach((a, i) => {
    const P = PH[a.p], b = s[i + 1], z = s[i - 1]; if (!P.vot || !b) return;
    const open = PH[b.p].kind === 'open', afterS = z && z.p === 'S' && z.w === a.w && a.on, strong = a.on && a.sst > 0;
    a.vot = 0; if (!open) return;
    a.vot = P.vot[afterS ? 2 : strong ? 0 : 1] / 1000; if (!P.voiced && !isV(b)) a.vot += .014;
    a.vot *= lerp(1, rate, .5); b.dur += a.vot * .72; a.vot = Math.min(a.vot, b.dur * (isV(b) ? .55 : .95));
  });
  let t = 0; for (const a of s) { a.t = t; t += a.dur + (a.fr || 0); a.end = t; } return t;
}

// ---- 4. melody --------------------------------------------------------------------------------
/** Pitch in semitones against V.f0, as [time, value] points joined by a smooth curve. */
function melody(s, toks, V, r) {
  const pts = [], sents = []; let cur = [];
  for (let i = 1; i < s.length; i++) { cur.push(i); if (s[i].p === '_' && /[.?!]/.test(s[i].brk || '.')) { sents.push(cur); cur = []; } }
  const seen = new Map();
  for (const S of sents) {
    const t0 = s[S[0]].t, t1 = s[S.at(-1)].t, base = t => lerp(2.6, -1.6, clamp((t - t0) / Math.max(2.2, t1 - t0)));
    const phr = []; let c = []; for (const i of S) { if (s[i].p === '_') { if (c.length) phr.push({ ix: c, brk: s[i].brk || '.' }); c = []; } else c.push(i); }
    phr.forEach((P, pi) => {
      const a0 = s[P.ix[0]].t, a1 = s[P.ix.at(-1)].end, final = pi === phr.length - 1, reset = pi ? 1.1 : 0, B = t => base(t) + reset * (1 - clamp((t - a0) / 1.2));
      const acc = P.ix.filter(i => isV(s[i]) && s[i].st === 1 && !toks[s[i].w].weak && toks[s[i].w].mark !== '_');
      if (!acc.length) { const v = P.ix.filter(i => isV(s[i])); if (v.length) acc.push(v.at(-1)); }
      pts.push([a0, B(a0) + (pi ? 0 : .3)]);
      let down = 1;
      acc.forEach((i, k) => {
        const a = s[i], nuc = k === acc.length - 1, nx = acc[k + 1], W = toks[a.w], key = W.word.toLowerCase(), tv = a.t + (s[i - 1].vot || 0), dv = a.end - tv;
        let lv = nuc ? 1 : k === 0 ? 1.02 : (k % 2 ? .62 : .85); if (seen.has(key)) lv *= .6; seen.set(key, 1);
        if (W.mark === '*') lv = Math.max(lv, 1) * 1.3;
        const A = 5.4 * lv * down * (1 + .1 * r.gauss()), pk = tv + dv * (nuc && final ? .3 : nuc ? .42 : .68), rise = clamp(.15, .06, .5);
        const prevT = pts.at(-1)[0], lowT = pk - rise; if (lowT > prevT + .05) pts.push([lowT, B(lowT) + (k ? .25 : 0)]);
        pts.push([Math.max(pk, pts.at(-1)[0] + .05), B(pk) + A]); down *= .93;
        if (!nuc) { const gap = s[nx].t - a.end; if (gap > .16) pts.push([a.end + .09, B(a.end) + A * .22]); return; }
        // what follows the last accent of the phrase
        const e = Math.max(a1, pk + .12), room = e - pk;
        if (final) { pts.push([pk + Math.min(.2, room * .62), B(e) - .8]); pts.push([e, -5.2]); }
        else if (P.brk === ':') { pts.push([pk + Math.min(.2, room * .6), B(e) - .6]); pts.push([e, B(e) - 2]); }
        else { pts.push([pk + room * .55, B(e) - .5]); pts.push([e, B(e) + 2.3]); }                       // comma: dip, then a small rise: more to come
      });
    });
  }
  return pts;
}
/** Smooth curve through points without overshoot (monotone cubic). */
function pchip(pts, n) {
  const p = []; for (const q of pts) if (!p.length || q[0] > p.at(-1)[0] + 1e-3) p.push(q); const m = p.length, d = [], h = [], g = [];
  for (let i = 0; i < m - 1; i++) { h[i] = p[i + 1][0] - p[i][0]; g[i] = (p[i + 1][1] - p[i][1]) / h[i]; }
  for (let i = 0; i < m; i++) d[i] = i === 0 || i === m - 1 || g[i - 1] * g[i] <= 0 ? 0 : 2 * g[i - 1] * g[i] / (g[i - 1] + g[i]);
  const o = new Float64Array(n); let i = 0;
  for (let k = 0; k < n; k++) {
    const t = k / FPS; while (i < m - 2 && t > p[i + 1][0]) i++;
    if (t <= p[0][0]) { o[k] = p[0][1]; continue; } if (t >= p[m - 1][0]) { o[k] = p[m - 1][1]; continue; }
    const x = (t - p[i][0]) / h[i], x2 = x * x, x3 = x2 * x;
    o[k] = (2 * x3 - 3 * x2 + 1) * p[i][1] + (x3 - 2 * x2 + x) * h[i] * d[i] + (3 * x2 - 2 * x3) * p[i + 1][1] + (x3 - x2) * h[i] * d[i + 1];
  }
  return o;
}

// ---- 5. tracks --------------------------------------------------------------------------------
/** A control value that glides to new settings: set(time, value, glide seconds). */
class Track {
  constructor(v) { this.k = [[-1, v, .001]]; }
  set(t, v, d = .015) { this.k.push([t, v, Math.max(d, .001)]); }
  bake(n) {
    const k = this.k.map((e, i) => [...e, i]).sort((a, b) => a[0] - b[0] || a[3] - b[3]), o = new Float64Array(n); let j = 0, from = k[0][1], cur = from, e = k[0];
    for (let i = 0; i < n; i++) { const t = i / FPS; while (j < k.length - 1 && k[j + 1][0] <= t) { from = cur; e = k[++j]; } const x = clamp((t - e[0]) / e[2]); cur = lerp(from, e[1], x * x * (3 - 2 * x)); o[i] = cur; } return o;
  }
}
function smoothTrack(a, ms) {
  // two passes of a running mean: close to a Gaussian
  const n = a.length, w = Math.max(1, Math.round(ms)), o = new Float64Array(n);
  for (let pass = 0; pass < 2; pass++) { let s = 0, c = 0; for (let i = -w; i < n; i++) { if (i + w < n) { s += a[i + w]; c++; } if (i - w - 1 >= 0) { s -= a[i - w - 1]; c--; } if (i >= 0) o[i] = s / c; } a.set(o); } return a;
}

const at = (T, x) => { let i = 0; while (i < T.length - 2 && x > T[i + 1][0]) i++; const a = T[i], b = T[i + 1], u = clamp((x - a[0]) / (b[0] - a[0] || 1)), k = u * u * (3 - 2 * u); return [lerp(a[1], b[1], k), lerp(a[2], b[2], k), lerp(a[3], b[3], k)]; };

function buildTracks(s, toks, V, r, total) {
  const n = Math.ceil(total * FPS) + 2, F = [0, 1, 2].map(() => new Float64Array(n)), kind = i => PH[s[i]?.p]?.kind;
  // Targets. Weak vowels lean toward whatever stands beside them.
  s.forEach((a, i) => {
    const P = PH[a.p]; if (P.kind !== 'open') return; a.T = P.t.map(x => [...x]);
    if (P.loose) { const side = q => { const Q = q && PH[q.p]; return !Q || q.p === '_' || Q.h ? null : Q.kind === 'open' ? (q === s[i - 1] ? Q.t.at(-1) : Q.t[0]).slice(1) : locus(Q.place, NEUTRAL); }, L = [side(s[i - 1]), side(s[i + 1])].filter(Boolean); if (L.length) for (const T of a.T) for (const j of [1, 2]) T[j + 1] = lerp(T[j + 1], L.reduce((x, y) => x + y[j], 0) / L.length, P.loose); }
    const nx = s[i + 1];
    if (P.vowel && nx && (nx.p === 'RC' || nx.p === 'LD' || nx.p === 'EL')) { const T = a.T; const k = nx.p === 'RC' ? .22 : .2; for (const q of T) { q[2] = lerp(q[2], nx.p === 'RC' ? 1300 : 850, k * (.4 + .6 * q[0])); if (nx.p === 'RC') q[3] = lerp(q[3], 1700, .3 + .3 * q[0]); } if (a.p === 'AO' && nx.p === 'RC') for (const q of T) { q[1] = 500; q[2] = lerp(q[2], 820, .7); } if (a.p === 'IH' && nx.p === 'RC') for (const q of T) { q[1] = 340; q[2] += 260 * (1 - q[0]); } }
    if (a.st === 0 && !P.loose && P.vowel && a.dur < .09) for (const q of a.T) { q[1] = lerp(q[1], NEUTRAL[0], .18); q[2] = lerp(q[2], NEUTRAL[1], .12); }
  });
  // Value of F1..F3 at every border between two sounds.
  const edge = [];
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i], b = s[i + 1], ka = kind(i), kb = kind(i + 1), ea = a.T?.at(-1).slice(1), eb = b.T?.[0].slice(1); let L;
    if (ka === 'open' && kb === 'open') { const w = PH[a.p].vowel === PH[b.p].vowel ? .5 : PH[a.p].vowel ? .55 : .45; L = ea.map((v, j) => lerp(v, eb[j], w)); }
    else if (ka === 'open' && kb === 'closed') L = locus(PH[b.p].place, ea); else if (ka === 'closed' && kb === 'open') L = locus(PH[a.p].place, eb);
    else if (ka === 'closed' && kb === 'closed') { const x = locus(PH[a.p].place, NEUTRAL), y = locus(PH[b.p].place, NEUTRAL); L = x.map((v, j) => (v + y[j]) / 2); }
    else L = ea || eb || (ka === 'closed' ? locus(PH[a.p].place, NEUTRAL) : kb === 'closed' ? locus(PH[b.p].place, NEUTRAL) : NEUTRAL);
    edge.push(L);
  }
  // H takes the shape of the vowel after it.
  s.forEach((a, i) => { if (a.p === 'HH') { edge[i] = s[i + 1].T ? s[i + 1].T[0].slice(1) : NEUTRAL; if (kind(i - 1) === 'pause') edge[i - 1] = edge[i]; else if (kind(i - 1) === 'open') edge[i - 1] = edge[i].map((v, j) => lerp(v, s[i - 1].T.at(-1)[j + 1], .5)); } });
  s.forEach((a, i) => {
    const i0 = Math.round(a.t * FPS), i1 = Math.min(n, Math.round(a.end * FPS)), L = edge[i - 1] || edge[i], R = edge[i] || edge[i - 1], d = a.end - a.t; let tl = 0, tr = 0;
    if (a.T) {
      const P = PH[a.p], side = (q, k) => { const Q = PH[q?.p]; if (!Q || Q.kind === 'pause') return 0; if (Q.kind === 'closed') return LOCUS[Q.place].tr[k] / 1000; return P.vowel && Q.vowel ? .06 : P.vowel ? Q.tr / 1000 : Q.vowel ? Math.min(d * .6, (P.tr || 50) / 1000) : d * .5; };
      tl = Math.min(side(s[i - 1], 0) * lerp(1, V.k, .5), d * .75); tr = Math.min(side(s[i + 1], 1) * lerp(1, V.k, .5), d * .75);
    }
    for (let f = Math.max(0, i0); f < i1; f++) {
      const t = f / FPS - a.t, x = clamp(t / d);
      if (!a.T) { for (let j = 0; j < 3; j++) F[j][f] = lerp(L[j], R[j], a.p === '_' ? x * x * (3 - 2 * x) : x); continue; }
      const T = at(a.T, x), T0 = a.T[0], T1 = a.T.at(-1), wl = tl ? Math.max(0, 1 - t / tl) ** 2 : 0, wr = tr ? Math.max(0, 1 - (d - t) / tr) ** 2 : 0;
      for (let j = 0; j < 3; j++) F[j][f] = T[j] + (L[j] - T0[j + 1]) * wl + (R[j] - T1[j + 1]) * wr;
    }
  });
  for (let f = Math.round(s.at(-1).end * FPS); f < n; f++) for (let j = 0; j < 3; j++) F[j][f] = F[j][f - 1] ?? NEUTRAL[j];
  smoothTrack(F[0], 4); smoothTrack(F[1], 6); smoothTrack(F[2], 6);

  // Loudness of voice, breath, nose and so on. Times are set event by event.
  const av = new Track(0), ah = new Track(0), nas = new Track(0), nz = [], lp = new Track(16000), rd = new Track(V.rd + .5), open = new Track(0), b1 = new Track(70), b2 = new Track(90), b3 = new Track(140), semi = new Track(0), creak = new Track(0), noise = [];
  s.forEach((a, i) => {
    const P = PH[a.p], z = s[i - 1], b = s[i + 1], t = a.t, e = a.end, d = e - t, Z = z && PH[z.p], N = b && PH[b.p], T = a.w != null && toks[a.w];
    const breathyEdge = q => q && (PH[q.p].fric || PH[q.p].stop || PH[q.p].h) && !PH[q.p].voiced;
    if (P.kind === 'pause') { av.set(t + .001, 0, .05); ah.set(t + .001, 0, .06); return; }
    if (P.kind === 'open') {
      const on = t + (z?.vot || 0), loud = (P.av || 1) * (P.vowel ? (a.st === 1 && !T.weak ? 1 : a.st === 2 ? .9 : a.st === 1 ? .92 : .8) : a.sst > 0 ? 1 : .9), start = z.p === '_' ? (a.glott ? .022 : .045) : breathyEdge(z) ? .022 : .02;
      av.set(on - (Z.voiced || Z.nasal ? .004 : 0), loud, start); lp.set(on - .004, 16000, .012); b1.set(t, P.b[0], .03); b2.set(t, P.b[1], .03); b3.set(t, P.b[2], .03);
      rd.set(on - .001, V.rd + (breathyEdge(z) ? .75 : .1), .004); rd.set(on + .006, V.rd - (a.st === 1 && !T.weak ? .08 : -.12), .05);
      if (breathyEdge(b)) rd.set(e - .045, V.rd + .8, .05);
      ah.set(on, AIR.breath * V.breath, .02); open.set(on - .004, 0, .02);
      if (a.glott && z.p === '_') { semi.set(t - .01, -3.5, .001); semi.set(t + .012, 0, .05); creak.set(t, .7, .002); creak.set(t + .03, 0, .02); }
      else if (a.glott) { av.set(t - .025, .35, .02); creak.set(t - .03, .8, .015); semi.set(t - .03, -2.5, .02); av.set(t + .005, loud, .03); semi.set(t + .012, 0, .04); creak.set(t + .02, 0, .02); }
      if (b.p === '_') {                                               // the voice relaxes into the pause
        const f = Math.min(.16, d * .55), last = /[.?!:]/.test(b.brk || '.'); av.set(e - f, loud * .55, f * .7); av.set(e - f * .28, 0, f * .6); rd.set(e - f, V.rd + .9, f); ah.set(e - f, .1 * V.breath, f * .6); ah.set(e, 0, .07); if (last) creak.set(e - f, .35, f);
      }
    } else if (P.nasal) {
      av.set(t - .004, P.av * (a.sst > 0 ? 1 : .92), .014); if (breathyEdge(z)) av.set(t, P.av, .02); lp.set(t - .004, 16000, .01); nas.set(t - .006, 1, .014); nas.set(e - .006, 0, .012); for (let f = Math.max(0, Math.round((t - .01) * FPS)); f <= (e + .02) * FPS && f < n; f++) nz[f] = a.p; rd.set(t, V.rd + .15, .03); ah.set(t, .02, .02); open.set(t, 0, .01);
      if (b.p === '_') { av.set(e - .07, 0, .085); }
    } else if (P.h) {
      const vd = z.p !== '_' && !breathyEdge(z); av.set(t - .01, vd ? .16 : 0, .03); ah.set(t - .012, AIR.hh, .035); ah.set(e - .012, .1, .035); open.set(t - .012, 1, .03); rd.set(t - .01, 2.2, .03);
    } else if (P.flap) {
      av.set(t - .008, P.av, .012); lp.set(t - .008, 1400, .012); av.set(e - .006, .85, .012);
    } else if (P.fric) {
      if (P.voiced) { const dv = b.p === '_' || breathyEdge(b); av.set(t - .01, P.av, .024); lp.set(t - .008, P.lp, .02); rd.set(t, V.rd + .5, .03); ah.set(t, .02, .02); if (dv) av.set(t + d * .4, 0, d * .5); }
      else { av.set(t - .014, 0, .028); ah.set(t - .02, .2 * (P.db > -15 ? .5 : 1), .02); ah.set(t + .02, 0, .02); ah.set(e - .012, .16, .014); open.set(t - .015, .6, .02); }
      hiss(a.p, t - (Z.stop ? -.001 : .012), e + .006, a, i);
    } else if (P.stop) {
      if (P.voiced) { if (Z.kind !== 'pause') { av.set(t - .005, .5, .012); lp.set(t - .006, 260, .012); if (d > .05) av.set(t + d * .5, .3, d * .5); } else av.set(t, 0, .01); } else { av.set(t - .006, 0, .014); ah.set(t - .015, .1, .01); ah.set(t + .008, 0, .01); }
      const rel = e - (a.fr || 0);
      if (P.affr) { av.set(rel - .004, P.voiced ? .3 : 0, .01); lp.set(rel, 1100, .01); burst('T', rel, a, i, P.voiced ? -9 : -5); hiss(P.affr, rel + .002, e + .008, a, i, .012); if (P.voiced && (b.p === '_' || breathyEdge(b))) av.set(rel, 0, .02); }
      else if (N.kind === 'open') {
        burst(a.p, rel, a, i, 0);
        if (!P.voiced) { ah.set(rel + .001, AIR.asp * (a.vot > .03 ? 1 : .6), .006); ah.set(rel + a.vot * .55, AIR.asp * .68, a.vot * .5); open.set(rel - .02, 1, .015); av.set(rel, 0, .001); } else { av.set(rel - .012, 0, .008); ah.set(rel, .12, .003); }
      } else if (b.p === '_') { burst(a.p, rel, a, i, -5); ah.set(rel + .002, P.voiced ? .1 : .3, .004); ah.set(rel + .012, 0, P.voiced ? .04 : .075); open.set(rel - .02, 1, .015); av.set(rel - .02, 0, .015); }
      else if (N.fric || N.h) { av.set(rel - .015, P.voiced ? .1 : 0, .015); burst(a.p, rel, a, i, N.db > -16 ? -7 : -4); if (N.h) av.set(rel, 0, .01); }
      else if (N.place !== P.place) { burst(a.p, rel - .004, a, i, -9); av.set(rel - .01, P.voiced ? .2 : 0, .01); }
    }
    // vowels beside M N NG leak a little through the nose
    if (P.vowel) { if (N?.nasal) { nas.set(e - Math.min(.07, d * .5), .3, Math.min(.06, d * .45)); } if (Z?.nasal) { nas.set(t + .008, .22, .006); nas.set(t + .02, N?.nasal && d < .12 ? .2 : 0, .05); } }
  });
  function shape(band, i, scale) { return band.map(([c, w, g]) => { if (c !== 'F2') return [c * scale, w, g, 0]; const q = s[i + 1]?.T ? s[i + 1].T[0] : null, f2 = q ? locus('vel', q.slice(1))[1] : edge[i][1], to = q ? lerp(f2, q[2], .3) : f2; return [f2 * 1.02, w, g, to - f2]; }); }
  function hiss(p, t0, t1, a, i, atk) {
    const P = PH[p], q = s[i + 1], z = s[i - 1], round = x => x && /^(W|R|RC|UW|OW|AO|UH|OY|ER|AXR)$/.test(x.p), k = (round(q) ? .93 : 1) * (round(z) ? .98 : 1) * (p === 'S' && q?.p === 'T' && s[i + 2]?.p === 'R' ? .88 : 1), d = t1 - t0;
    noise.push({ t0, t1, atk: atk || Math.min(.035, d * .38), rel: Math.min(.03, d * .3), db: P.db + (a.sst > 0 ? .5 : -1.5) + (q?.p === '_' ? -2 : 0), hp: P.hp * k, band: shape(P.band, i, k), am: P.voiced ? .6 : 0 });
  }
  function burst(p, t0, a, i, db) {
    const B = PH[p].burst, q = s[i + 1]; if (!B) return; const r2 = q && (q.p === 'R' || q.p === 'AXR' || q.p === 'ER') && p !== 'K' && p !== 'G' && p !== 'P' && p !== 'B', k = r2 ? .74 : q && /^(W|UW|OW|AO)$/.test(q.p) ? .9 : 1;
    noise.push({ t0, t1: t0 + B.ms * 3.2 / 1000, atk: .0008, dec: B.ms * (r2 ? 1.7 : 1) / 1000, db: B.db + db + (a.sst > 0 && a.on ? 0 : -2.5), hp: B.hp * k, band: shape(B.band, i, k), am: 0 });
  }
  // Pitch: melody + small effects of consonants + slow human drift.
  const f0 = pchip(melody(s, toks, V, r), n); smoothTrack(f0, 14);
  s.forEach((a, i) => { const P = PH[a.p], z = s[i - 1]; if (P.kind !== 'open' || !z) return; const Z = PH[z.p], on = a.t + (z.vot || 0); if ((Z.stop || Z.fric) && z.p !== '_') { semi.set(on - .012, Z.voiced ? -.7 : .6, .008); semi.set(on + .01, 0, .07); } });
  const sm = semi.bake(n), drift = [0, 1, 2].map(k => ({ w: 6.283 * (.9 + 1.35 * k + .4 * r()), p: 6.283 * r(), a: [.22, .14, .08][k] }));
  for (let i = 0; i < n; i++) { const t = i / FPS; let x = f0[i] * V.range + sm[i]; for (const q of drift) x += q.a * Math.sin(q.w * t + q.p); f0[i] = V.f0 * 2 ** (x / 12); }
  const B = x => x.bake(n);
  return { n, F, f0, av: B(av), ah: B(ah), nas: B(nas), nz, lp: B(lp), rd: B(rd), open: B(open), b1: B(b1), b2: B(b2), b3: B(b3), creak: B(creak), noise };
}

// ---- 6. synthesis -----------------------------------------------------------------------------
/** LF model of one glottal pulse with period 1 and closing strength 1, for a given Rd. Returns its flow U(t), so a sample is an exact difference of U. */
const LF = new Map();
function lfPulse(Rd) {
  const key = Math.round(clamp(Rd, .35, 2.6) * 50); if (LF.has(key)) return LF.get(key); const R = key / 50;
  const ra = Math.max(.004, (-1 + 4.8 * R) / 100), rk = (22.4 + 11.8 * R) / 100, rg = rk / (4 * (.11 * R / (.5 + 1.2 * rk) - ra)), tp = 1 / (2 * rg), te = Math.min(tp * (1 + rk), .97), ta = Math.min(ra, (1 - te) * .8), w = Math.PI / tp;
  let eps = 1 / ta; for (let i = 0; i < 60; i++) eps = (1 - Math.exp(-eps * (1 - te))) / ta;
  const q = Math.exp(-eps * (1 - te)), ret = -((1 - q) / eps - (1 - te) * q) / (eps * ta), sn = Math.sin(w * te), cs = Math.cos(w * te);
  const area = a => { const E0 = -1 / sn; return E0 * ((a * sn - w * cs) + w * Math.exp(-a * te)) / (a * a + w * w) + ret; };   // open phase + return phase must cancel
  let lo = -60, hi = 120; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; area(m) > 0 ? lo = m : hi = m; } const a = (lo + hi) / 2, E0 = -1 / (Math.exp(a * te) * sn), k = E0 / (a * a + w * w), Ute = k * (Math.exp(a * te) * (a * sn - w * cs) + w), U = t => t < te ? k * (Math.exp(a * t) * (a * Math.sin(w * t) - w * Math.cos(w * t)) + w) : Ute - ((1 - Math.exp(-eps * (t - te))) / eps - (t - te) * q) / (eps * ta);
  const o = { U, te, tp, max: U(tp) }; LF.set(key, o); return o;
}
const VREF = .63;                                                     // rms of a stressed vowel at av = 1, measured; the noise levels in dB hang on it

function render(tr, V, r) {
  const N = (tr.n - 1) * HOP, out = new Float32Array(N), BL = 12, T = 1 / SR, PI = Math.PI, sc = V.tract;
  // cascade: 1..5 F1..F5, 6..24 the fixed upper resonances that keep the top of the spectrum natural
  const NR = 25, A = new Float64Array(NR), Bc = new Float64Array(NR), C = new Float64Array(NR), dB = new Float64Array(6), dC = new Float64Array(6), y1 = new Float64Array(NR), y2 = new Float64Array(NR);
  const pole = (i, f, b) => { const e = Math.exp(-PI * b * T); C[i] = -e * e; Bc[i] = 2 * e * Math.cos(2 * PI * Math.min(f, 23900) * T); A[i] = 1 - Bc[i] - C[i]; };
  // Moving formants glide to their new coefficients sample by sample: stepping them, even finely, makes audible clicks. (Any mix of two stable resonators is stable.)
  const glide = (i, f, b) => { const e = Math.exp(-PI * b * T), c = -e * e, q = 2 * e * Math.cos(2 * PI * f * T); dB[i] = (q - Bc[i]) / BL; dC[i] = (c - C[i]) / BL; };
  for (let i = 1; i < 6; i++) pole(i, [500, 1500, 2500, 3400, 4300][i - 1], 120);
  for (let i = 6; i < NR; i++) pole(i, (5400 + (i - 6) * 1010 + 60 * Math.sin(i * 2.3)) * sc, 260 + (i - 6) * 130);
  // The nose: two notches, each a zero with its own pole, mixed in by how open the soft palate is. (A zero that slides around clicks, so these stay put and fade.)
  const notch = (fp, bp, fz, bz) => { const c = (f, b) => { const e = Math.exp(-PI * b * T), C = -e * e, B = 2 * e * Math.cos(2 * PI * f * T); return [1 - B - C, B, C]; }, P = c(fp, bp), Z = c(fz, bz), k = P[0] / Z[0]; return { a: k, b: -Z[1] * k, c: -Z[2] * k, B: P[1], C: P[2], x1: 0, x2: 0, y1: 0, y2: 0 }; };
  const run = (q, x) => { const y = q.a * x + q.b * q.x1 + q.c * q.x2 + q.B * q.y1 + q.C * q.y2; q.x2 = q.x1; q.x1 = x; q.y2 = q.y1; q.y1 = y; return y; };
  const nose = notch(290 * sc, 90, 430 * sc, 100), place = { M: notch(1000 * sc, 160, 780 * sc, 160), N: notch(1000 * sc, 160, 1650 * sc, 200), NG: notch(1050 * sc, 180, 3100 * sc, 300) };
  let ph = 1, P = lfPulse(1), Up = 0, dt = 100 * T, l1 = 0, l2 = 0, n1 = 0, nk = 1 - Math.exp(-2 * PI * AIR.cut * T), nGain = 1.15, shim = 1, jit = 0, flip = 1, gl = 0; const glot = new Float32Array(N);
  for (let s0 = 0; s0 < N; s0 += BL) {
    const x = s0 / HOP, i = Math.floor(x), u = x - i, g = a => a[i] + (a[i + 1] - a[i]) * u;
    const av = g(tr.av), ah = g(tr.ah), nas = g(tr.nas), op = g(tr.open), lpf = g(tr.lp), voiced = av > .001, full = clamp((nas - .35) / .65);
    let f1 = g(tr.F[0]) * sc, f2 = g(tr.F[1]) * sc, f3 = g(tr.F[2]) * sc;
    const b1 = g(tr.b1) + 220 * op + 90 * Math.min(nas, .5) + 45 * gl, b2 = g(tr.b2) + 70 * op + 60 * nas, b3 = g(tr.b3) + 90 * op + 60 * nas;
    f1 = lerp(f1 + 45 * op + 18 * gl, 270, full);
    glide(1, f1, lerp(b1, 75, full)); glide(2, f2, lerp(b2, 160, full)); glide(3, f3, lerp(b3, 220, full));
    glide(4, Math.max(f3 + 420, (3420 + .06 * (f2 - 1400)) * sc), 210 + 80 * op); glide(5, 4280 * sc, 260 + 80 * op);
    const which = place[tr.nz[i]] || place.N, half = Math.min(1, nas * 1.8) * (1 - full);
    const lw = 1 - Math.exp(-2 * PI * lpf * T), av1 = av * 1;
    for (let k = s0; k < s0 + BL && k < N; k++) {
      let e = 0;
      // glottal pulse
      if (voiced) {
        let q = ph + dt;
        if (q >= 1) {
          e -= Up; const f0 = g(tr.f0), cr = g(tr.creak); jit = .35 * jit + (.0045 + .03 * cr) * r.gauss(); flip = -flip; shim = 1 + .025 * r.gauss() + flip * .12 * cr; dt = f0 * (1 + jit + flip * .025 * cr) * T; q = clamp(q - 1, 0, dt); Up = 0; P = lfPulse(g(tr.rd) + .5 * cr);
        }
        const U = P.U(q); e += U - Up; Up = U; ph = q; e = e / dt * av1 * shim; gl = U / P.max;
      } else { ph = 1; Up = 0; gl = 0; dt = g(tr.f0) * T; }
      glot[k] = voiced ? gl : .5;
      l1 += lw * (e - l1); l2 += lw * (l1 - l2); e = lpf > 15000 ? e : l2;
      // breath: noise that falls off above AIR.cut, pulsing with the opening of the glottis
      if (ah > .0005) { const w = r.gauss(); n1 += nk * (w - n1); e += (n1 * nGain + w * AIR.air) * ah * (voiced ? .25 + 1.1 * gl : 1); }
      // nose
      let y = e; const q1 = run(nose, y); y += (q1 - y) * half; const m0 = run(place.M, y), m1 = run(place.N, y), m2 = run(place.NG, y); if (full > 0) y += ((which === place.M ? m0 : which === place.NG ? m2 : m1) - y) * full;
      // mouth
      for (let j = 1; j < 6; j++) { Bc[j] += dB[j]; C[j] += dC[j]; const v = (1 - Bc[j] - C[j]) * y + Bc[j] * y1[j] + C[j] * y2[j]; y2[j] = y1[j]; y1[j] = y = v; }
      for (let j = 6; j < NR; j++) { y = A[j] * y + Bc[j] * y1[j] + C[j] * y2[j]; y2[j] = y1[j]; y1[j] = y; }
      out[k] = y;
    }
  }
  for (const q of tr.noise) addNoise(out, q, glot, V, r);
  // gentle low cut
  let hx = 0, hy = 0; const hc = Math.exp(-2 * PI * 55 * T); for (let i = 0; i < N; i++) { const v = out[i]; hy = hc * (hy + v - hx); hx = v; out[i] = hy; }
  return out;
}
/** One piece of hiss: white noise → high-pass → parallel bands, set to an exact rms, then shaped in time. */
function addNoise(out, q, glot, V, r) {
  const i0 = Math.max(0, Math.round(q.t0 * SR)), n = Math.min(out.length - i0, Math.round((q.t1 - q.t0) * SR)), pre = 1200, y = new Float64Array(n + pre), T = 1 / SR; if (n <= 0) return;
  const w = new Float64Array(n + pre); for (let i = 0; i < w.length; i++) w[i] = r.gauss();
  // 4th order high-pass = two biquads
  for (const Q of [.54, 1.31]) { const o = 2 * Math.PI * q.hp * V.tract * T, a = Math.sin(o) / (2 * Q), c = Math.cos(o), a0 = 1 + a, b0 = (1 + c) / 2 / a0, b1 = -(1 + c) / a0, a1 = -2 * c / a0, a2 = (1 - a) / a0; let x1 = 0, x2 = 0, y1 = 0, y2 = 0; for (let i = 0; i < w.length; i++) { const x = w[i], v = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x; y2 = y1; y1 = v; w[i] = v; } }
  for (const [c, bw, g, slide] of q.band) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, B = 0, C = 0, k = 0;
    for (let i = 0; i < w.length; i++) { if ((i & 63) === 0) { const f = (c + slide * clamp((i - pre) / n)) * V.tract, e = Math.exp(-Math.PI * bw * T); C = -e * e; B = 2 * e * Math.cos(2 * Math.PI * Math.min(f, 23000) * T); k = (1 - e * e) / 2 * g * Math.sqrt(1000 / bw); } const v = k * (w[i] - x2) + B * y1 + C * y2; x2 = x1; x1 = w[i]; y2 = y1; y1 = v; y[i] += v; }
  }
  let s = 0; for (let i = 300; i < y.length; i++) s += y[i] * y[i]; const g = VREF * V.crisp * 10 ** (q.db / 20) / Math.sqrt(s / (y.length - 300) + 1e-12);
  for (let i = 0; i < n; i++) { const t = i / SR, left = (n - i) / SR; let e = q.dec ? Math.min(1, t / q.atk) * Math.exp(-t / q.dec) * 1.5 * Math.min(1, left / .003) : Math.sin(Math.PI / 2 * Math.min(1, t / q.atk)) ** 2 * Math.sin(Math.PI / 2 * Math.min(1, left / q.rel)) ** 2; if (q.am) e *= 1 - q.am + q.am * 1.6 * glot[i0 + i]; out[i0 + i] += y[pre + i] * g * e; }
}

/** Even loudness from line to line: set the rms of the spoken parts, then round off the few peaks above 0.8. */
function level(x, target = .155, peak = .8) {
  let s = 0, c = 0; const W = 960; for (let i = 0; i + W <= x.length; i += W) { let e = 0; for (let k = i; k < i + W; k++) e += x[k] * x[k]; e /= W; if (e > 2e-4) { s += e; c++; } }
  const g = target / Math.sqrt(s / Math.max(1, c)), knee = peak * .7;
  for (let i = 0; i < x.length; i++) { let v = x[i] * g; const a = Math.abs(v); if (a > knee) v = Math.sign(v) * (knee + (peak - knee) * Math.tanh((a - knee) / (peak - knee))); x[i] = v; } return g;
}

/** Text in, voice out. See the top of the file. */
export function synthLine(text, opts = {}) {
  const V = { ...VOICE, ...opts }, toks = tokenize(text), r = rng(V.seed), plan = rate => { const s = toPhones(toks); return { s, total: durations(s, toks, rate, V) }; };
  let rate = V.rate, p = plan(rate);
  if (V.maxDur && p.total > V.maxDur) { let lo = V.minRate, hi = rate; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; plan(m).total > V.maxDur ? hi = m : lo = m; } rate = lo; p = plan(rate); }
  V.k = rate; const { s, total } = p, tr = buildTracks(s, toks, V, r, total), samples = render(tr, V, r), gain = level(samples);
  const words = toks.map((t, w) => { const q = s.filter(a => a.w === w); return { word: t.word, start: q[0].t, end: q.at(-1).end }; });
  return { samples, words, phones: s.map(a => ({ p: a.p, start: a.t, end: a.end, word: a.w ?? -1, stress: a.st ?? -1, vot: a.vot || 0 })), rate, gain, duration: total, tracks: opts.debug ? tr : undefined };
}
