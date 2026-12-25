// The soundtrack: an original piece written for this film, note by note, locked to the cues in ../timing.js.
//
// THE MESSAGE is a five-note motif that climbs:  D  A  B  E  F#
// · Healthy half: it is relayed. Each station of the pathway repeats what it received and adds one note, so the fifth note is always awaited.
//   It arrives only when the hand closes (CUE.handCloses), in D major, with everyone playing.
// · CUE.turn: D major becomes B flat over D. The motif loses its notes one by one, stalls, is cut off, and calls without an answer.
// · CUE.sproutStarts: the piano can still give two notes; a cello supplies the missing ones. Whole again (CUE.rescueContracts), but over a restless bass.
// · Loss: almost nothing. CUE.stillHere: the major third returns, the motif is rebuilt one step at a time, and its last note is CUE.endCard.
//
// How to edit: BARLINES pins beats to cues (music follows if a cue moves), CHORDS is the harmony, compose() places the notes.
import { SHOTS, LINES, CUE as C, DURATION, shot } from '../timing.js';
import { clamp, lerp, rng, smooth } from '../../engine/math.js';
import { SR, stereo, midi, mixInto, db, like, gain, filter, biquad, lowpass, highpass, reverbFx, chorusFx, delayFx, gainTrace, applyGain, saturate, width, wander, curveAt, shape } from '../../engine/audio/dsp.js';
import { INSTRUMENTS } from '../../engine/audio/instruments.js';

// ---- time ------------------------------------------------------------------------------------
/** [beat, seconds]. Between pins the tempo bends smoothly (rubato), about 52 to 68 beats a minute. */
export const BARLINES = [
  [0, C.bodyAppears], [8, C.handStarts], [10, C.handClosed], [16, shot('path').start], [18, C.cortexFires], [24, C.lowerFires], [27, C.signalReachesHand], [30, C.diveToNeck],
  [34, shot('cord').start], [39, C.hornGlows], [44, shot('neuron').start], [48, C.synapsesStart], [53, C.neuronFires], [55, C.pulseLeaves], [61, C.axonPulse], [64, C.axonPulse2], [67, C.cutaway],
  [81, C.pulseArrives], [84, C.vesiclesFuse], [87, C.receptorsOpen], [89, C.muscleFires], [95, C.unitFires], [102, C.handCloses], [106, C.turn], [114, C.tdpLeaves], [117, C.clumps], [122, C.mitoFail],
  [130, C.stall], [133, C.starve], [138, C.letGo], [143, C.unanswered], [150, C.sproutStarts], [156, C.rescueContracts], [161, C.lossBegins], [164, C.atrophy], [170, C.bodyBack], [182, C.stillHere],
  [186, C.wayIn], [193, C.endCard], [201, DURATION],
];
/** Beat → seconds: monotone cubic through the pins, so the tempo never jumps. */
export const T = (() => {
  const P = BARLINES, n = P.length, s = P.slice(1).map((p, i) => (p[1] - P[i][1]) / (p[0] - P[i][0])), m = P.map((_, i) => i === 0 ? s[0] : i === n - 1 ? s[n - 2] : 2 * s[i - 1] * s[i] / (s[i - 1] + s[i]));
  return b => { let i = 0; while (i < n - 2 && b >= P[i + 1][0]) i++; const h = P[i + 1][0] - P[i][0], u = (b - P[i][0]) / h, u2 = u * u, u3 = u2 * u; if (u > 1) return P[n - 1][1] + (b - P[n - 1][0]) * s[n - 2]; if (u < 0) return P[0][1] + (b - P[0][0]) * s[0]; return (2 * u3 - 3 * u2 + 1) * P[i][1] + (u3 - 2 * u2 + u) * h * m[i] + (3 * u2 - 2 * u3) * P[i + 1][1] + (u3 - u2) * h * m[i + 1]; };
})();
/** 1 while nobody speaks, 0 under a line of narration, with half-second ramps. The players lean back when it is 0. */
export const room = t => { let v = 1; for (const l of LINES) v = Math.min(v, 1 - smooth(l.at - 0.6, l.at, t) * (1 - smooth(l.by - 0.1, l.by + 0.5, t))); return v; };

// ---- harmony ---------------------------------------------------------------------------------
/** [beat, name, bass, warm middle voices (pad), upper voices (strings, choir), level 0..1, brightness 0..1] */
export const CHORDS = [
  [0, 'Dadd9', 'D2', 'A2 F#3 E4', 'A4', .5, .22], [4, 'G/D', 'D2', 'B2 G3 D4', 'B4', .52, .26], [8, 'Bm7', 'B1', 'A2 F#3 D4', 'A4', .58, .3], [10, 'Gmaj9', 'G1', 'B2 F#3 D4', 'A4', .72, .42], [13, 'Asus4', 'A1', 'A2 E3 D4', 'B4', .58, .3],
  [16, 'D/F#', 'F#2', 'D3 A3 E4', 'F#4', .5, .28], [18, 'Gmaj7', 'G1', 'D3 B3 F#4', 'B4', .56, .32], [21, 'Asus4', 'A1', 'E3 A3 D4', 'E4', .56, .32], [24, 'Bm7', 'B1', 'F#3 A3 D4', 'F#4', .62, .36], [27, 'Gadd9', 'G1', 'D3 A3 B3', 'D4 A4', .68, .4], [30, 'Em9', 'E2', 'B2 G3 F#4', 'D5', .6, .32], [32, 'A7sus4', 'A1', 'G3 D4 E4', 'B4', .56, .28],
  [34, 'Bm9', 'B1', 'D3 A3 C#4', 'F#4', .56, .2], [36.5, 'D/A', 'A1', 'D3 A3 E4', 'F#4', .54, .22], [39, 'Gmaj7#11', 'G1', 'D3 B3 C#4', 'F#4 B4 C#5', .7, .4], [42, 'A/C#', 'C#2', 'E3 B3 E4', 'A4', .6, .34],
  [44, 'Dadd9', 'D2', 'A2 F#3 E4', 'A4', .55, .26], [48, 'Em/D', 'D2', 'B2 G3 E4', 'G4 B4', .55, .28], [50, 'F#m/D', 'D2', 'F#3 C#4 A4', 'A4 C#5', .6, .34], [51.5, 'G/D', 'D2', 'D3 B3 G4', 'B4 D5', .66, .42], [52.3, 'A/D', 'D2', 'E3 C#4 A4', 'C#5 E5', .72, .5],
  [53, 'Gadd9', 'G1', 'D3 A3 B3', 'D4 A4 D5', .85, .5], [55, 'A/C#', 'C#2', 'E3 A3 E4', 'A4', .66, .38], [57, 'Bm7', 'B1', 'F#3 A3 D4', 'F#4', .58, .3], [59, 'A7sus4', 'A1', 'G3 D4 E4', 'E4', .56, .28],
  [61, 'D', 'D2', 'A2 F#3 E4', 'A4', .58, .3], [64, 'Gmaj7', 'G1', 'D3 B3 F#4', 'B4', .58, .3], [67, 'Em7', 'E2', 'B2 G3 D4', 'B4', .46, .2], [70, 'F#m7', 'F#2', 'C#3 A3 E4', 'C#5', .48, .22], [73, 'Gmaj7', 'G2', 'D3 B3 F#4', 'D5', .52, .26], [76, 'Asus2', 'A2', 'E3 B3 E4', 'E5', .56, .3],
  [81, 'Bm11', 'B1', 'F#2 D3 A3 E4', 'F#4', .58, .18], [84, 'Em9', 'E2', 'B2 G3 F#4', 'D5', .55, .24], [87, 'A7sus4', 'A1', 'E3 G3 D4', 'B4', .58, .3], [88, 'A', 'A1', 'E3 A3 C#4', 'E4', .6, .36], [89, 'Gadd9', 'G1', 'D3 A3 B3', 'D4 G4', .7, .42],
  [91, 'A/G', 'G1', 'E3 A3 C#4', 'E4 A4', .6, .34], [93, 'D/F#', 'F#1', 'D3 A3 F#4', 'D4 A4', .62, .36], [95, 'Bm7', 'B1', 'F#3 A3 D4', 'F#4 A4', .68, .4], [97, 'Gadd9', 'G1', 'D3 B3 D4', 'D4 G4', .72, .44], [99, 'Em9', 'E2', 'B2 G3 F#4', 'D4 B4', .76, .48], [100.5, 'A7sus4', 'A1', 'E3 G3 D4', 'D4 A4', .85, .58],
  [102, 'D', 'D2', 'A2 D3 F#3 A3', 'D4 F#4 A4', 1, .62], [104.2, 'Dadd9', 'D2', 'A2 F#3 E4', 'A4', .5, .26],
  [106, 'Bbmaj7/D', 'D2', 'Bb2 F3 A3', '', .56, .12], [110, 'Gm9/D', 'D2', 'Bb2 G3 A3', '', .5, .12], [114, 'Ebmaj7', 'Eb2', 'Bb2 G3 D4', '', .5, .14], [117, 'Gm6/D', 'D2', 'Bb2 E3 G3', '', .5, .1], [119.5, 'Dm', 'D2', 'A2 F3', '', .42, .1], [122, 'Bbmaj7#11', 'Bb1', 'F3 A3 E4', '', .44, .12], [124.5, 'Gm7', 'G1', 'D3 Bb3 F4', '', .46, .14],
  [127, 'Am7', 'A1', 'E3 G3 C4', '', .42, .12], [130, 'Em7b5', 'G1', 'Bb2 E3 D4', '', .38, .08], [133, 'Bbsus2', 'Bb1', 'F3 C4', '', .26, .05], [136, 'Asus4', 'A1', 'E3 D4', '', .26, .05], [138, 'none', '', '', '', 0, 0],
  [147.4, 'Bbmaj9', 'Bb1', 'F3 A3 C4', 'D4', .44, .2], [150, 'Fadd9/A', 'A1', 'F3 C4 G4', 'C4', .54, .28], [152, 'C/E', 'E2', 'C3 G3 D4', 'E4', .6, .32], [154.5, 'A7sus4', 'A1', 'E3 G3 D4', 'E4', .66, .38], [156, 'Daug/F#', 'F#1', 'D3 Bb3 F#4', 'D4', .78, .46], [157.1, 'D/F#', 'F#1', 'D3 A3 F#4', 'A4', .74, .42], [158.5, 'Gm6', 'G1', 'D3 Bb3 E4', 'D4', .5, .24],
  [161, 'Dm(add9)', 'D2', 'A2 F3 E4', '', .3, .1], [164, 'Dm', 'D2', 'A2 F3', '', .2, .05], [166.4, 'none', '', '', '', 0, 0],
  [170, 'Dsus2', 'D2', 'A2 E3 A3', '', .34, .14], [172.5, 'Bbadd9/D', 'D2', 'Bb2 F3 C4', '', .42, .18], [175, 'Fmaj7', 'F2', 'C3 A3 E4', '', .42, .18], [177.5, 'Gm6', 'G1', 'D3 Bb3 E4', '', .44, .18], [180, 'A7sus4', 'A1', 'E3 G3 D4', '', .46, .22], [181, 'A7', 'A1', 'E3 G3 C#4', '', .48, .24],
  [182, 'D', 'D2', 'A2 F#3 D4', 'F#4', .56, .28], [184, 'A/C#', 'C#2', 'A2 E3 E4', 'A4', .54, .28], [186, 'Bm7', 'B1', 'F#3 A3 D4', 'F#4', .6, .32], [188, 'Gmaj9', 'G1', 'D3 B3 F#4', 'D4 A4', .66, .36], [190, 'Em9', 'E2', 'B2 G3 F#4', 'D4 B4', .68, .4], [191.5, 'A7sus4', 'A1', 'E3 G3 D4', 'D4 A4', .74, .46],
  [193, 'D', 'D2', 'A2 D3 F#3 A3', 'D4 F#4 A4', .8, .46], [196, 'G/D', 'D2', 'B2 G3 D4', 'F#4 B4', .5, .3], [198, 'D', 'D2', 'A2 F#3 D4', 'A4', .4, .2], [201.5, 'none', '', '', '', 0, 0],
].map(([b, name, low, mid, up, level, tone]) => ({ b, t: T(b), name, bass: low, mid: mid.split(' ').filter(Boolean), up: up.split(' ').filter(Boolean), level, tone }));
/** The chord sounding at t seconds. Effects use this to stay in tune with the music. */
export const chordAt = t => { let c = CHORDS[0]; for (const x of CHORDS) if (x.t <= t + 0.03 && x.mid.length) c = x; return c; };
/** The chord tone nearest to a pitch (MIDI number). */
export const tuneTo = (t, m) => { const pcs = chordAt(t).mid.concat(chordAt(t).bass).filter(Boolean).map(x => midi(x) % 12); let best = m, d = 99; for (let k = Math.round(m) - 6; k <= m + 6; k++) if (pcs.includes(k % 12) && Math.abs(k - m) < d) { d = Math.abs(k - m); best = k; } return best; };

/** Fader ride of the harmony bed: [seconds, dB]. This is where the music breathes. */
export const BED = [[0, -5], [C.title, -1.5], [C.handClosed, 0], [14, -3], [C.lowerFires, -1.5], [C.diveToNeck, -1], [shot('cord').start, -4], [C.hornGlows - 0.5, -4], [C.hornGlows + 0.4, 0], [42.5, -4], [C.synapsesStart, -4], [C.neuronFires, 0], [C.pulseLeaves, -2], [shot('axon').start, -5], [C.axonPulse2, -4],
  [C.cutaway + 1, -7], [73, -5], [shot('junction').start, -2], [C.pulseArrives, -7], [C.vesiclesFuse, -6], [C.receptorsOpen, -2.5], [C.muscleFires, 0], [89, -3.5], [C.unitFires, -2], [C.handCloses, 0], [100.6, -1], [C.turn, -1.5], [107, -4], [C.tdpLeaves, -4], [C.clumps, -2.5], [C.mitoFail, -6], [126, -4],
  [C.stall, -5], [C.starve, -8], [C.letGo, -9], [148, -4], [C.sproutStarts, -3], [C.rescueContracts, 0], [C.lossBegins, -3], [C.atrophy, -6], [C.bodyBack, -5], [C.upperToo, -3], [C.stillHere, -1], [C.wayIn, -1.5], [C.endCard, -1], [201, -4]];
/** Beat ranges where the sustained bass rests, because something else holds the floor or the point is that nothing does. */
export const NO_BASS = [[0, 4], [34, 39], [67, 87], [119.5, 122], [133, 138], [164, 177.5]];

// ---- the notes -------------------------------------------------------------------------------
const MOTIF = ['D4', 'A4', 'B4', 'E5', 'F#5'], oct = (n, k) => midi(n) + 12 * k;

/** Every note of the piece: [{ inst, t, dur, m, vel, pan, cue?, ... }]. Notes with `cue` land exactly on it; the rest breathe by a few milliseconds. */
export function compose() {
  const ev = [], r = rng(20);
  /** Place a note at a beat (on) or at a second (at). */
  const at = (inst, t, dur, m, vel, o = {}) => ev.push({ inst, t, dur, m, vel, pan: 0, seed: ev.length + 1, ...o });
  const on = (inst, b, beats, m, vel, o = {}) => at(inst, T(b), T(b + beats) - T(b), m, vel, o);
  const cue = (name, d = 0) => C[name] + d;
  /** Rolled chord, first note on time. */
  const roll = (inst, t, notes, vel, { gap = 0.045, dur = 4, ...o } = {}) => notes.split(' ').forEach((m, i) => at(inst, t + i * gap, dur, m, vel * (1 - 0.04 * i), { pan: -0.3 + 0.6 * i / Math.max(1, notes.split(' ').length - 1), ...(i ? { ...o, cue: undefined } : o) }));
  /** The motif: how many notes, when each starts, on one instrument. The last start time is the arrival. */
  const motif = (inst, times, vel, { octave = 0, hold = 3, ...o } = {}) => times.forEach((t, i) => { const last = i === times.length - 1; at(inst, t, last ? hold : Math.max(0.5, times[i + 1] - t + 0.4), oct(MOTIF[i], octave), vel * (last ? 1 : 0.8 + 0.05 * i), last ? o : { ...o, cue: undefined }); });

  // -- Harmony bed: pad and bass follow CHORDS, riding the BED curve. Notes shared by neighbouring chords are held, not struck again. --
  CHORDS.forEach((c, i) => {
    if (!CHORDS[i + 1] || !c.mid.length) return;
    const cut = x => Math.abs(x.t - C.letGo) < 0.5; // where the nerve lets go, everything stops short
    c.mid.forEach((m, k) => {
      if (CHORDS[i - 1]?.mid.includes(m)) return; let j = i; while (CHORDS[j + 1].mid.includes(m)) j++;
      const nx = CHORDS[j + 1], t0 = Math.max(0, c.t - 0.12), held = CHORDS.slice(i, j + 1), rub = nx.mid.concat(nx.bass || []).some(x => Math.abs(midi(x) - midi(m)) === 1); // a semitone away in the next chord: leave early, so they never smear
      const keys = f => held.flatMap((h, q) => q ? [[h.t - t0 - 0.2, f(held[q - 1])], [h.t - t0 + 0.5, f(h)]] : [[0, f(h)]]), lv = keys(h => h.level), tn = keys(h => h.tone);
      at('pad', t0, nx.t - t0 + (rub || !nx.mid.length ? 0 : 0.3), m, 0.5 * (midi(m) > 61 ? 0.72 : 1), { level: t => curveAt(lv, t) * db(curveAt(BED, t0 + t)), tone: t => curveAt(tn, t), attack: Math.min(1.1, 0.35 + (nx.t - c.t) * 0.2), release: cut(nx) ? 0.45 : !nx.mid.length ? 3 : rub ? 0.5 : 1.4, pan: (k - 1) * 0.25, soft: 1 });
    });
    if (NO_BASS.some(([a, b]) => c.b >= a && c.b < b)) return; const nx = CHORDS[i + 1];
    at('bass', c.t, nx.t - c.t + 0.05, c.bass, 0.68 * Math.pow(c.level, 0.8) * db(0.6 * curveAt(BED, c.t)), { attack: 0.1, release: cut(nx) ? 0.3 : !nx.mid.length ? 2.5 : 0.35, tone: 0.2 + 0.4 * c.tone, soft: 1 });
  });
  /** Upper voices of the chords between two beats, on a sustained instrument. */
  const upper = (inst, b0, b1, vel, o = {}) => CHORDS.forEach((c, i) => { if (c.b < b0 - 0.01 || c.b >= b1 - 0.01) return; const e = Math.min(T(b1), CHORDS[i + 1].t); c.up.forEach((m, k) => at(inst, c.t - 0.06, e - c.t + 0.25, m, vel * (0.6 + 0.6 * c.level), { attack: Math.min(0.9, (e - c.t) * 0.45), release: 1.1, pan: (k & 1 ? 0.35 : -0.35) * (c.up.length > 1 ? 1 : 0.3), ...o })); });

  // -- 1 · BODY (0 to 16.5 s). A person, a hand. Four notes of the motif, left hanging. --
  at('glassPad', 0.05, 5.5, 'A5', 0.12, { attack: 2.4 }); at('breath', 0.0, 2.6, 60, 0.2, { dir: 'out', from: 500, to: 900 });
  roll('glass', cue('bodyAppears'), 'D6 A6', 0.2, { gap: 0.24, cue: 'bodyAppears', long: 1.2 });
  roll('felt', cue('title'), 'D3 A3 E4 F#4', 0.34, { gap: 0.06, cue: 'title' });
  motif('felt', [T(5.7), T(6.4)], 0.3, { hold: 3 });
  motif('felt', [T(8), T(8.7), T(9.2), T(10)], 0.42, { cue: 'handClosed', hold: 5 }); roll('harp', cue('handClosed'), 'G2 D3 B3 F#4', 0.3, { gap: 0.05 });
  upper('strings', 8, 16, 0.22, { attack: 1.2, tone: 0.2 });
  roll('glass', cue('skinClears'), 'F#6 D6 A5', 0.17, { gap: 0.3, cue: 'skinClears', soft: 0.7 }); at('glassPad', 12.0, 4.5, 'F#6', 0.09, { attack: 1.8 });
  [[13, 'A3'], [14, 'E4'], [15, 'B3']].forEach(([b, m], i) => on('felt', b, 3, m, 0.24, { pan: 0.1 * i }));

  // -- 2 · PATH (16.5 to 33 s). The relay: brain, cord, lower neuron, hand. Each adds one note. --
  motif('glass', [cue('cortexFires')], 0.42, { octave: 1, cue: 'cortexFires', soft: 0.35, pan: -0.2 }); at('glass', cue('cortexFires', 0.62), 3, 'D6', 0.14, { pan: 0.4 });
  motif('harp', [cue('signalReachesCord', -0.42), cue('signalReachesCord')], 0.42, { cue: 'signalReachesCord', pan: 0.15 });
  motif('cello', [cue('lowerFires', -0.62), cue('lowerFires', -0.3), cue('lowerFires')], 0.36, { octave: -1, cue: 'lowerFires', hold: 2.1, attack: 0.07, pan: -0.15, lead: 1 });
  motif('felt', [cue('signalReachesHand', -0.95), cue('signalReachesHand', -0.62), cue('signalReachesHand', -0.31), cue('signalReachesHand')], 0.44, { cue: 'signalReachesHand', hold: 5, pan: 0.05 });
  for (let b = 18.5; b < 30; b += 1) on('pizz', b, 1, chordAt(T(b)).bass.replace(/\d/, '2'), 0.2, { pan: -0.1 }); // the wire hums along
  upper('strings', 24, 34, 0.24, { tone: 0.28 }); roll('harp', cue('diveToNeck'), 'E3 B3 F#4 B4 D5', 0.26, { gap: 0.09 });
  at('glassPad', T(30), 3.6, 'D6', 0.1, { attack: 1.4 });

  // -- 3 · CORD (33 to 42.5 s). Low, hushed, a little sacred. The horn lights up on a lydian chord. --
  at('drum', shot('cord').start + 0.1, 2, 0, 0.26, { f: 49 });
  upper('choir', 34, 39, 0.17, { hum: true, open: 0.05, attack: 1.4 }); upper('choir', 39, 44, 0.3, { open: 0.28, attack: 0.7, release: 1.8 });
  roll('harp', cue('hornGlows'), 'G2 D3 B3 C#4 F#4 B4', 0.42, { gap: 0.07, cue: 'hornGlows' }); roll('glass', cue('hornGlows', 0.5), 'C#6 F#6', 0.18, { gap: 0.3 }); at('glassPad', cue('hornGlows', -0.4), 5, 'F#6', 0.12, { attack: 1.2 });
  motif('felt', [T(43.7), T(44.3), T(44.9)], 0.32, { hold: 3 });

  // -- 4 · NEURON (42.5 to 57 s). Contacts add up over a held D until the cell fires. --
  { let b = 48, k = 0; while (b < 52.9) { const u = (b - 48) / 5, st = lerp(0.5, 0.25, clamp(u * 1.5 - 0.3)); on('felt', b, 0.4, k % 2 ? 'D3' : 'D2', 0.16 + 0.2 * u * u, { pan: k % 2 ? 0.2 : -0.2, noise: 1.4 }); b += st; k++; } }
  upper('strings', 48, 53, 0.27, { tone: 0.4, attack: 0.5, level: t => 0.72 + 0.28 * Math.sin(t * 2 * Math.PI * 6.2) }); at('strings', T(48), T(53) - T(48), 'D3', 0.3, { attack: 3.6, release: 0.5, tone: 0.5 });
  at('drum', cue('neuronFires'), 2, 0, 0.62, { f: 49, cue: 'neuronFires' }); roll('felt', cue('neuronFires'), 'G2 D3 A3 B3 D4 A4', 0.46, { gap: 0.03, dur: 5, cue: 'neuronFires' }); roll('harp', cue('neuronFires', 0.12), 'G3 B3 D4 A4 B4 D5 A5', 0.36, { gap: 0.065 });
  upper('choir', 53, 57, 0.3, { open: 0.5, attack: 0.25, release: 1.8 }); upper('strings', 53, 61, 0.28, { attack: 0.35, tone: 0.42 });
  motif('felt', [cue('pulseLeaves', -0.62), cue('pulseLeaves', -0.31), cue('pulseLeaves')], 0.44, { cue: 'pulseLeaves', hold: 4 });
  motif('glass', [T(57.2), T(57.7), T(58.2)], 0.2, { octave: 1 });

  // -- 5 · AXON (57 to 75 s). The pulse leaps up through three instruments, gap to gap; then the slow walkers. --
  for (const [b0, name] of [[61, 'axonPulse'], [64, 'axonPulse2']]) for (let k = 0; k < 12; k++) { const inst = ['felt', 'harp', 'glass'][Math.floor(k / 4)]; on(inst, b0 + k * 0.24, 1.6, oct(MOTIF[k % 4], Math.floor(k / 4) - 1), [0.36, 0.34, 0.2][Math.floor(k / 4)] * (k % 4 ? 0.86 : 1), { pan: -0.7 + 1.4 * k / 11, cue: k ? undefined : name, soft: 0.6 }); }
  for (let b = 59; b < 67; b += 1) on('pizz', b, 1, chordAt(T(b)).bass.replace('1', '2'), 0.3, {});
  { // Walkers: wooden feet left and right, a kalimba carrying the motif out, plucked bass bringing it home backwards.
    const out = [0, 1, 2, 1], swing = 0.03;
    for (let b = 67, k = 0; b < 80.6; b += 0.5, k++) {
      const c = chordAt(T(b)), v = b > 78 ? 1 - (b - 78) / 3.4 : 1, arp = [c.mid[0], c.mid[1], c.mid[2], c.mid[1]];
      on('wood', b + (k & 1) * swing, 0.1, 0, (k & 1 ? 0.2 : 0.3) * v, { pitch: k & 1 ? 1.12 : 0.94, pan: k & 1 ? 0.45 : -0.45 }); on('kalimba', b + (k & 1) * swing, 1, arp[out[k % 4]], (k % 4 ? 0.26 : 0.34) * v, { pan: 0.25 });
      if (k % 2 === 0) on('pizz', b, 1, k % 4 ? oct(c.bass, 0) + 7 : c.bass, 0.32 * v, { pan: -0.12 });
      if (k % 4 === 2) on('brush', b, 0.3, 0, 0.26 * v, { pan: 0.3 });
    }
    motif('kalimba', [T(68), T(68.5), T(69), T(69.5)], 0.32, { pan: 0.35 }); [['E5', 73.5], ['B4', 74], ['A4', 74.5], ['D4', 75]].forEach(([m, b]) => on('harp', b, 2, m, 0.26, { pan: -0.4 }));
  }
  upper('strings', 70, 81, 0.2, { tone: 0.25, attack: 1.1 });

  // -- 6 · JUNCTION (75 to 87.5 s). Hush; glass drops cross the gap; the muscle answers from below. --
  motif('felt', [cue('pulseArrives', -0.66), cue('pulseArrives', -0.33), cue('pulseArrives')], 0.4, { cue: 'pulseArrives', hold: 4 }); at('drum', cue('pulseArrives'), 2, 0, 0.3, { f: 47 });
  roll('glass', cue('vesiclesFuse'), 'B5 F#6 D6 A6', 0.2, { gap: 0.19, cue: 'vesiclesFuse', soft: 0.4 }); at('glassPad', cue('vesiclesFuse', -0.8), 5.6, 'B5', 0.13, { attack: 1.8 }); at('glassPad', cue('vesiclesFuse', 0.4), 4.4, 'F#6', 0.09, { attack: 1.6 });
  roll('harp', cue('receptorsOpen'), 'A2 E3 A3 E4 B4 E5', 0.36, { gap: 0.075, cue: 'receptorsOpen' });
  motif('cello', [cue('muscleFires', -0.85), cue('muscleFires', -0.56), cue('muscleFires', -0.28), cue('muscleFires')], 0.4, { octave: -1, cue: 'muscleFires', hold: 2.2, attack: 0.07, lead: 1 });
  at('drum', cue('muscleFires'), 2, 0, 0.5, { f: 49 }); upper('strings', 89, 95, 0.3, { attack: 0.5, tone: 0.38 }); at('strings', cue('muscleFires'), 2, 'G2', 0.4, { attack: 0.35, tone: 0.4 });

  // -- 7 · UNIT and HAND (87.5 to 102 s). The motif in long notes, and at last its fifth note. --
  for (let b = 91, k = 0; b < 102; b += 0.5, k++) { const c = chordAt(T(b)), u = (b - 91) / 11, n = [c.mid[0], c.mid[1], c.mid[2], c.up[c.up.length - 1], c.mid[2], c.mid[1]]; on('harp', b, 2, n[k % 6], 0.24 + 0.14 * u, { pan: 0.3 * Math.sin(k) }); if (b >= 95) on('felt', b + 0.25, 0.9, n[(k + 3) % 6], 0.2 + 0.16 * u, { pedal: false, pan: -0.3 * Math.sin(k) }); }
  for (let b = 95; b < 101.6; b += 1) on('drum', b, 1, 0, 0.16 + 0.03 * (b - 95), { f: 52 });
  { const S = [95, 97, 99, 100.5, 102]; S.forEach((b, i) => { const last = i === 4, d = last ? 2.5 : S[i + 1] - b, v = 0.29 + 0.045 * i + (last ? 0.09 : 0), o = { cue: last ? 'handCloses' : i ? undefined : 'unitFires', attack: last ? 0.09 : 0.3, release: last ? 1.5 : 0.5, lead: 1 }; on('strings', b, d, MOTIF[i], v, { ...o, tone: 0.4 + 0.07 * i, pan: -0.2 }); on('cello', b, d, oct(MOTIF[i], -1), v * 0.85, { ...o, pan: 0.2, from: i ? oct(MOTIF[i - 1], -1) : null, attack: last ? 0.06 : 0.12 }); on('choir', b, d, MOTIF[i], v * 0.55, { ...o, open: 0.3 + 0.17 * i, attack: last ? 0.16 : 0.5, release: last ? 1.6 : 0.8 }); if (i > 2) on('strings', b, d, oct(MOTIF[i], 1), v * 0.3, { ...o, tone: 0.3 }); }); }
  at('drum', cue('unitContracts'), 2, 0, 0.36, { f: 50 }); [[101, 0.24], [101.33, 0.3], [101.66, 0.4]].forEach(([b, v]) => on('drum', b, 1, 0, v, { f: 55, pan: 0.15 }));
  at('drum', cue('handCloses'), 3, 0, 0.95, { f: 49, long: 1.4, cue: 'handCloses' }); at('bass', cue('handCloses'), 3.2, 'D1', 0.5, { release: 1.6, soft: 1 }); roll('felt', cue('handCloses'), 'D2 A2 D3 A3 D4 F#4 A4 F#5', 0.55, { gap: 0.012, dur: 5, cue: 'handCloses' }); roll('harp', cue('handCloses', 0.05), 'D3 A3 D4 F#4 A4 D5 F#5 A5', 0.44, { gap: 0.055 });
  upper('strings', 102, 104.2, 0.3, { attack: 0.12, release: 1.7, tone: 0.48 }); upper('choir', 102, 104.2, 0.28, { open: 0.85, attack: 0.18, release: 1.8 });
  [-0.5, -0.17, 0.16, 0.5, 0.9].forEach((d, i) => on('glass', 103 + d, 3, oct(MOTIF[i], 1), 0.24 + 0.02 * i, { pan: -0.4 + 0.2 * i, soft: 0.35 }));

  // -- 8 · STRESS (102 to 126.5 s). One semitone lower, and the light is different. Notes begin to go missing. --
  at('drum', cue('turn'), 3, 0, 0.42, { f: 41, long: 1.6, cue: 'turn' }); at('felt', cue('turn'), 6, 'D2', 0.4, { cue: 'turn' }); at('cello', cue('turn', 0.05), 4.6, 'F3', 0.22, { attack: 0.9, release: 1.5, press: 0.2, vib: 10 });
  [['D4', 106.6], ['A4', 107.4], ['Bb4', 108.2], ['E4', 109.6]].forEach(([m, b], i) => on('felt', b, i === 1 ? 0.8 : 3, m, 0.32 - 0.02 * i, { pan: 0.1, pedal: i !== 1 })); // five notes became four, and the last one falls
  [['D4', 112.05], ['A4', 112.5], ['Bb4', 113.0]].forEach(([m, b], i) => on('felt', b, i === 1 ? 0.5 : 3, m, 0.32, { pan: 0.1, pedal: i !== 1 }));                          // three
  [['D6', 0], ['Bb5', 0.55], ['G5', 1.2], ['D5', 2.0]].forEach(([m, d], i) => at('glass', cue('tdpLeaves', d), 3, m, 0.2 - 0.02 * i, { cue: i ? undefined : 'tdpLeaves', soft: 0.7, pan: -0.3 + 0.2 * i }));
  at('drum', cue('clumps'), 2, 0, 0.32, { f: 38, cue: 'clumps' }); roll('felt', cue('clumps'), 'Bb1 E2 G2', 0.3, { gap: 0.02, dur: 2, pedal: false }); at('strings', cue('clumps', -0.6), 2.9, 'E3', 0.24, { attack: 1.6, tone: 0.15, vib: 4 });
  [['D4', 119.9], ['A4', 120.6]].forEach(([m, b]) => on('felt', b, 3, m, 0.27, { pan: 0.1 }));                                             // two
  at('strings', cue('mitoFail', -0.3), 2.8, 'E4', 0.26, { attack: 0.6, release: 0.7, tone: 0.3, vib: 6, level: t => (1 - 0.2 * t) * (0.62 + 0.38 * Math.tanh(4 * wander(t, 2.6, 4))) }); // power falters
  at('kalimba', cue('mitoFail'), 1, 'A3', 0.26, { cue: 'mitoFail' }); [0.34, 0.75, 1.3, 2.1].forEach((d, i) => at('kalimba', cue('mitoFail', d), 1, 'A3', 0.2 - 0.035 * i, { pan: 0.2 }));
  [['D5', 'G4'], ['F5', 'Bb4']].forEach(([a, b], i) => { at('strings', cue('gliaReact', i * 1.6), 2.6, a, 0.13, { attack: 0.8, release: 1.2, tone: 0.2, vib: 0, press: 0.9, level: t => 0.7 + 0.3 * Math.sin(t * 2 * Math.PI * 7.3), pan: 0.5 - i }); at('strings', cue('gliaReact', i * 1.6), 2.6, b, 0.14, { attack: 0.8, release: 1.2, tone: 0.2, vib: 0, pan: i - 0.5 }); });

  // -- 9 · TRANSPORT (126.5 to 136.5 s). The walkers come back in the minor, tire, and stop at the stall. --
  { let t = cue('stall'), step = 0.98, k = 0; const steps = []; while (t > shot('transport').start - 0.4) { steps.push(t); t -= step; step = Math.max(0.44, step * 0.78); } // built backwards from the stall
    const line = ['A3', 'E3', 'C4', 'E3']; steps.reverse().forEach((s, i) => { const v = 1 - 0.45 * i / steps.length, last = i === steps.length - 1; at('wood', s, 0.1, 0, 0.3 * v, { pitch: (i & 1 ? 1.1 : 0.92) * (1 - 0.02 * i), pan: i & 1 ? 0.45 : -0.45, cue: last ? 'stall' : undefined }); at('kalimba', s, 1, last ? 'Bb3' : line[i % 4], 0.3 * v, { pan: 0.25, cue: last ? 'stall' : undefined }); if (i % 2 === 0) at('pizz', s, 1, i % 4 ? 'E2' : 'A2', 0.3 * v, { pan: -0.1 }); });
    [1.25, 3.0].forEach((d, i) => at('wood', cue('stall', d), 0.1, 0, 0.14 - 0.05 * i, { pitch: 0.8, pan: -0.45 })); }
  at('glassPad', cue('starve', -0.5), 5.6, 'A5', 0.13, { attack: 1.8, release: 0.6 }); at('strings', cue('starve'), 5.2, 'A4', 0.13, { attack: 1.6, release: 0.5, vib: 0, tone: 0.1, press: 0.8, level: t => 1 - t / 8 });

  // -- 10 · WITHDRAW (136.5 to 148.5 s). Three, then two and cut. A call into an empty hall. --
  [['D4', -2.75], ['A4', -2.2], ['B4', -1.6]].forEach(([m, d]) => at('felt', cue('letGo', d), 2, m, 0.3));
  at('felt', cue('letGo', -0.62), 0.75, 'D4', 0.34); at('felt', cue('letGo'), 0.16, 'A4', 0.36, { pedal: false, cue: 'letGo', dry: 1 });
  at('breath', cue('letGo', 0.3), 3.4, 60, 0.14, { from: 900, to: 380 }); at('pulse', cue('letGo', 3.3), 1, 0, 0.26, { second: 0.5 });
  at('felt', cue('unanswered'), 2, 'D5', 0.6, { cue: 'unanswered', far: 1, lead: 1 }); at('felt', cue('unanswered', 0.68), 2, 'A5', 0.56, { far: 1, lead: 1 }); at('felt', cue('unanswered', 3.5), 2, 'D5', 0.4, { far: 1, lead: 1 });

  // -- 11 · RESCUE (148.5 to 160.5 s). A neighbour, the cello, brings the missing notes. --
  at('cello', T(147.5), T(149.8) - T(147.5), 'D3', 0.32, { attack: 0.9, release: 0.6, lead: 1 }); at('cello', T(149.8), T(152) - T(149.8), 'F3', 0.3, { from: 'D3', release: 0.4, lead: 1 });
  on('felt', 150, 2, 'D4', 0.4, { cue: 'sproutStarts' }); on('felt', 151, 2, 'A4', 0.38);
  on('cello', 152, 1.35, 'B3', 0.42, { from: 'F3', attack: 0.16, lead: 1 }); on('cello', 153.35, 2.65, 'E4', 0.46, { from: 'B3', lead: 1, tone: 0.55 });
  for (let b = 150, k = 0; b < 160; b += 0.5, k++) { const c = chordAt(T(b)), n = [c.mid[0], c.mid[1], c.mid[2], c.up[0]], v = b < 156 ? 0.2 + 0.02 * (b - 150) : 0.32 - 0.05 * (b - 156); on('harp', b, 2, n[k % 4], v, { pan: 0.35 * Math.sin(k * 1.3) }); }
  [[154.8, 'D4'], [155.1, 'A4'], [155.4, 'B4'], [155.7, 'E5']].forEach(([b, m]) => on('felt', b, 2, m, 0.32)); roll('glass', cue('reconnect'), 'E6 A6', 0.17, { gap: 0.2, cue: 'reconnect' });
  on('cello', 156, 3.2, 'F#4', 0.6, { from: 'E4', attack: 0.07, press: 0.85, tone: 0.7, vib: 24, release: 1, cue: 'rescueContracts', lead: 1 }); on('strings', 156, 2.6, 'F#5', 0.3, { attack: 0.14, press: 0.9, tone: 0.55, vib: 8, release: 1.2, lead: 1 });
  on('strings', 156, 1.0, 'Bb3', 0.32, { attack: 0.12, press: 0.8, tone: 0.45, release: 0.25 }); on('strings', 157.1, 1.6, 'A3', 0.3, { attack: 0.3, tone: 0.4 }); // the strain, and its release
  at('drum', cue('rescueContracts'), 2, 0, 0.5, { f: 46, cue: 'rescueContracts' }); roll('felt', cue('rescueContracts'), 'F#2 D3 D4 F#4', 0.46, { gap: 0.02, dur: 4 }); upper('strings', 152, 158.5, 0.26, { tone: 0.35, press: 0.5 });
  on('cello', 159.2, 1.2, 'E4', 0.34, { from: 'F#4', attack: 0.3, lead: 1 }); on('cello', 160.4, 2.2, 'D4', 0.26, { from: 'E4', attack: 0.2, release: 1.6, vib: 8, lead: 1 });

  // -- 12 · LOSS (160.5 to 172.5 s). One note, a lower note, a flicker, air. --
  at('felt', cue('lossBegins'), 4, 'D4', 0.3, { cue: 'lossBegins' }); at('felt', cue('atrophy'), 4, 'A3', 0.24, { cue: 'atrophy' }); [0, 0.13, 0.31].forEach((d, i) => at('pizz', cue('twitch', d), 0.3, 'D3', 0.18 - 0.05 * i, { cue: i ? undefined : 'twitch' }));

  // -- 13 · RETURN (172.5 to 206 s). Breath, a heartbeat, the major third; the chain rebuilt step by step. --
  at('breath', cue('bodyBack', -2.3), 2.3, 60, 0.26, { dir: 'in', from: 450, to: 1100 }); at('breath', cue('bodyBack', 0.15), 3.2, 60, 0.22, { from: 1000, to: 500 });
  for (let b = 170; b < 193; b += 2) on('pulse', b, 1, 0, b < 182 ? 0.3 : 0.34, { cue: b === 170 ? 'bodyBack' : undefined });
  [[170.5, 'A3', .26], [171.5, 'E4', .24], [172.5, 'F4', .28], [174, 'E4', .24], [175, 'A4', .28], [176.4, 'E4', .22], [177.5, 'D4', .28], [178.5, 'Bb3', .24], [180, 'D4', .26], [181, 'C#4', .28]].forEach(([b, m, v]) => on('felt', b, 1.7, m, v * 1.15, { pan: 0.08, pedal: false }));
  on('strings', 177.4, 2.6, 'G3', 0.2, { attack: 1.1, tone: 0.2 }); on('strings', 180, 2.1, 'A3', 0.22, { attack: 1, tone: 0.25 });
  roll('felt', cue('stillHere'), 'D3 A3 F#4', 0.34, { gap: 0.05, cue: 'stillHere' }); upper('choir', 182, 193, 0.2, { open: 0.15, attack: 1.2 }); upper('strings', 182, 193, 0.24, { tone: 0.3, attack: 1 });
  { const S = [182, 186, 188.4, 190.6, 193], who = [['cello'], ['harp', 'felt'], ['strings'], ['glass', 'strings'], ['strings', 'cello']]; S.forEach((b, i) => { const d = i < 4 ? S[i + 1] - b : 4.6; for (const w of who[i]) on(w, b, d, w === 'cello' ? oct(MOTIF[i], -1) : w === 'glass' ? oct(MOTIF[i], 1) : MOTIF[i], { cello: 0.38, harp: 0.42, felt: 0.36, strings: i === 4 ? 0.27 : 0.34, glass: 0.24 }[w], { cue: ['stillHere', 'wayIn', , , 'endCard'][i], attack: w === 'cello' || w === 'strings' ? (i === 4 ? 0.1 : i ? 0.4 : 0.2) : undefined, release: i === 4 ? 2.4 : 0.7, tone: 0.42, lead: 1 }); }); }
  for (let b = 186, k = 0; b < 193; b += 0.5, k++) { const c = chordAt(T(b)); on('harp', b, 2, [c.mid[0], c.mid[1], c.mid[2], c.mid[1]][k % 4], 0.2 + 0.012 * k, { pan: 0.3 * Math.sin(k * 1.7) }); }
  [[192, 0.2], [192.5, 0.26]].forEach(([b, v]) => on('drum', b, 1, 0, v, { f: 55 }));
  at('drum', cue('endCard'), 3, 0, 0.62, { f: 49, long: 1.5, cue: 'endCard' }); at('bass', cue('endCard'), 3.4, 'D1', 0.4, { release: 2, soft: 1 }); roll('felt', cue('endCard'), 'D2 A2 D3 A3 D4 F#4 A4', 0.42, { gap: 0.022, dur: 6, cue: 'endCard' }); roll('harp', cue('endCard', 0.08), 'D3 A3 D4 F#4 A4 D5 F#5', 0.36, { gap: 0.08 });
  upper('strings', 193, 198, 0.21, { attack: 0.2, release: 2.2, tone: 0.36 }); upper('choir', 193, 198, 0.21, { open: 0.6, attack: 0.3, release: 2.6 });
  [195, 195.55, 196.1, 196.75, 197.6].forEach((b, i) => { on('felt', b, 5, MOTIF[i], 0.34, { pan: 0.05 }); on('glass', b + 0.02, 3, oct(MOTIF[i], 1), 0.13, { pan: -0.4 + 0.2 * i }); }); // the whole message once more, quietly
  roll('felt', T(199), 'D2 D3 D5', 0.28, { gap: 0.03, dur: 3 });
  return ev.sort((a, b) => a.t - b.t);
}

// ---- performance and mix ---------------------------------------------------------------------
/** Per instrument: dry level (dB), hall and room send, bus. */
export const DESK = {
  felt: [-3, .34, .10, 'keys'], harp: [-3.5, .36, .10, 'keys'], kalimba: [-6, .16, .3, 'keys'], glass: [-3, .6, 0, 'keys'], pizz: [-5, .10, .22, 'low'], wood: [-9, .10, .35, 'keys'], drum: [-4, .22, .1, 'low'], pulse: [-3, .06, .1, 'low'], brush: [-8, .2, .3, 'keys'],
  pad: [-8, .26, 0, 'pads'], strings: [-5, .42, .06, 'bows'], cello: [-3, .38, .08, 'bows'], choir: [-6, .6, 0, 'bows'], glassPad: [-7, .7, 0, 'bows'], bass: [-5.5, .03, 0, 'low'], breath: [-7, .3, .2, 'bows'],
};
/** Play the score. Returns { music, stems?, events }. */
export async function renderMusic({ log = () => {}, stems = false } = {}) {
  const events = compose(), t0 = performance.now(), bus = { keys: stereo(DURATION), low: stereo(DURATION), pads: stereo(DURATION), bows: stereo(DURATION) }, hall = stereo(DURATION), small = stereo(DURATION), r = rng(77), cost = {};
  for (const e of events) {
    const { inst, t, m, pan, cue, soft, lead, far, dry, ...o } = e, [lv, sh, sr, b] = DESK[inst], a = performance.now();
    for (const k in o) if (o[k] === undefined) delete o[k];
    // Under the narration the players lean back: melody and high voices most, solo lines less, the low bed not at all.
    const lean = soft ? 1 : lerp(lead ? 0.86 : 0.74, 1, room(t + Math.min(0.5, o.dur / 2))), human = cue ? 0 : (r() - 0.5) * 0.014, vel = clamp(o.vel * lean * (1 + (r() - 0.5) * 0.08), 0, 1);
    const clip = INSTRUMENTS[inst]({ ...o, m: inst === 'drum' || inst === 'pulse' ? undefined : m, vel }); if (far) lowpass(clip, 1900);
    const g = db(lv), when = Math.max(0, t + human); mixInto(bus[b], clip, when, g * (far ? 0.4 : 1), pan); mixInto(hall, clip, when, g * (dry ? 0.05 : far ? 1.5 : sh), pan * 0.6); if (sr) mixInto(small, clip, when, g * sr, pan);
    cost[inst] = (cost[inst] || 0) + performance.now() - a;
  }
  await log(`score: ${events.length} notes played in ${((performance.now() - t0) / 1000).toFixed(1)} s (${Object.entries(cost).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => k + ' ' + (v / 1000).toFixed(1)).join(', ')})`);
  // Bus polish: pads get slow width and leave the lowest octave to the bass; bows lose a little nose; keys a little boxiness.
  { const w = chorusFx(bus.pads); mixInto(bus.pads, w, 0, 0.5); filter(bus.pads, [biquad('highpass', 95, 0.6), biquad('peak', 320, 0.8, -2.5), biquad('highshelf', 5000, 0.7, -3)]); }
  filter(bus.bows, [biquad('highpass', 110, 0.6), biquad('peak', 1100, 0.9, -1.5), biquad('peak', 2700, 1.0, -2)]); filter(bus.keys, [biquad('highpass', 60, 0.6), biquad('peak', 380, 0.9, -1.5), biquad('highshelf', 6500, 0.7, 1.5)]); filter(bus.low, biquad('highpass', 30, 0.7));
  mixInto(hall, delayFx(bus.keys, { time: 0.56, feedback: 0.34, damp: 1800 }), 0, 0.1);
  const H = filter(reverbFx(hall, { t60: 4.4, lo: 1.05, hi: 0.34, damp: 3000, pre: 0.028 }), [biquad('peak', 300, 0.8, -2), biquad('peak', 2300, 0.8, -1.5)]), S = reverbFx(small, { t60: 0.9, size: 0.45, pre: 0.006, hi: 0.5, damp: 4200, seed: 9 });
  const music = stereo(DURATION); for (const k in bus) mixInto(music, bus[k]); mixInto(music, H, 0, 1.15); mixInto(music, S, 0, 0.9);
  width(music, 1.05, 130); filter(music, [biquad('highpass', 24, 0.7), biquad('highshelf', 5200, 0.6, 2.5)]); applyGain(music, gainTrace(music, { threshold: -27, ratio: 1.8, knee: 14, attack: 0.04, release: 0.6, window: 0.05 })); gain(music, db(3.2)); saturate(music, 0.6);
  shape(music, t => smooth(0, 0.25, t) * (1 - smooth(DURATION - 1.6, DURATION - 0.05, t)));
  await log(`score: mixed at ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  return { music, events, stems: stems ? { ...bus, hall: H, room: S } : null };
}
