// Shot "loss", 160.5 to 172.5 s (plus the long fade to the body). More neurons go than the rest can cover. Light leaves fibre by fibre,
// the silent ones slowly thin, a few lonely twitches flicker, and we draw back into deep violet. Nothing dramatic: it just gets quiet.
// The camera is the second half of the move that starts in rescue.js.
import { shot, CUE } from '../timing.js';
import { kf, gate } from '../../engine/math.js';
import { soloTwitches } from '../scenes/unit.js';
import { C } from '../palette.js';
import { view } from './rescue.js';
export const scenes = ['unit'];
const T0 = shot('loss').start, GO = CUE.lossBegins, THIN = CUE.atrophy, FLICK = CUE.twitch, GONE = '#d6c8ff';                  // the lilac of the notes on disease time: gold is kept for the signal

export function layer(t, u, S) {
  const v = view(t); return { scene: S.unit, camera: v.camera,
    params: { ...v.params, loss: kf(t, [[GO, 0], [THIN + 1.2, 0.80, 'linear'], [FLICK + 1.5, 1, 'sine']]), atrophy: kf(t, [[THIN - 0.4, 0], [THIN + 2.2, 0.62, 'sine'], [172.0, 1, 'sine']]), solo: 1, twitch: gate(t, FLICK - 0.15, FLICK, 170.8, 171.6) } };
}
export const dive = (t, S) => S.unit.anchor('unitCentre');

export const labels = [
  { text: 'Lost neurons', anchor: 'lostNerve', from: 162.4, to: 164.7, side: 'right', dx: 160, dy: 80, color: GONE, tall: { side: 'left', dx: 130, dy: 74 } },
  { text: 'Muscle without its nerve', anchor: 'orphanFibre', from: 165.0, to: 167.4, side: 'right', dx: 300, dy: 120, color: GONE },                  // gone before "Motor units twitch" (167.96)
  { text: 'Twitching on its own', sub: 'still has its nerve', anchor: 'twitchFibre', from: 168.0, to: 171.0, side: 'right', dx: 380, dy: 110, color: C.neighbour },
];
export const hits = [
  { t: T0 + 0.1, s: 'fade', g: 0.3, dur: 2.5 },
  { t: GO, s: 'release', g: 0.4, pan: 0.2 }, { t: GO + 1.0, s: 'release', g: 0.26, pan: -0.2, pitch: 0.92 }, { t: GO + 1.9, s: 'release', g: 0.24, pan: 0.35, pitch: 0.86 }, { t: GO + 2.7, s: 'release', g: 0.2, pan: -0.35, pitch: 0.8 },
  { t: GO + 0.4, s: 'fade', g: 0.4, dur: 3.2 }, { t: THIN, s: 'drop', g: 0.3, dur: 2.5 },
  ...soloTwitches(FLICK - 0.1, 171.2).map(([t, g], i) => ({ t, s: 'twitch', g: 0.30 * g, pan: [-0.15, 0.2, -0.3][i % 3], pitch: [1, 1.1, 0.9][i % 3] })),          // exactly when the picture flickers
  { t: 170.8, s: 'fade', g: 0.35, dur: 2.5 },
];
