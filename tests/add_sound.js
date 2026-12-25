// Does the film with the added sound play, are its decoded pictures the ones of the silent film, and does the sound begin and end where it should? Part of tests/add_sound_test.py, or alone:
//   python tools/soma.py script tests/add_sound.js --args "silent=out/x/silent.mp4 film=out/x/done.mp4 audio=film/audio/mix.wav from=0 fps=60"
import { readWav } from '../engine/audio/wav.js';
const until = (v, e, ms = 30000) => new Promise((r, j) => { v.addEventListener(e, r, { once: true }); setTimeout(() => j(new Error('waited too long for ' + e)), ms); });
const open = async src => { const v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.src = '/' + src; const bad = new Promise((_, j) => v.addEventListener('error', () => j(new Error(`${src}: ${v.error?.message}`)), { once: true })); await Promise.race([until(v, 'loadeddata'), bad]); return v; };
/** Jumps into the middle of picture i and waits until exactly that picture is on the screen. */
async function show(v, i, fps) { const got = new Promise((r, j) => { const see = (_, m) => Math.abs(m.mediaTime * fps - i) < .1 ? r() : v.requestVideoFrameCallback(see); v.requestVideoFrameCallback(see); setTimeout(() => j(new Error(`${v.src}: picture ${i} never came`)), 15000); }); v.currentTime = (i + .5) / fps; await got; }

export default async function ({ job, log }) {
  const { silent, film, audio, from = 0, fps = 60 } = job.args, bad = [], A = await open(silent), B = await open(film), W = B.videoWidth, H = B.videoHeight, n = Math.round(B.duration * fps);
  if (A.videoWidth !== W || A.videoHeight !== H || Math.abs(A.duration - B.duration) > .002) throw new Error(`other size or length: ${A.videoWidth}x${A.videoHeight} ${A.duration} s, ${W}x${H} ${B.duration} s`);
  // 1. Every picture (of a long film: 300 of them), all pixels.
  const g = [0, 1].map(() => new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true })), step = Math.max(1, n / 300); let seen = 0, other = 0, last = null, still = 0, at = -1;
  for (let k = 0; k < n; k += step) { const i = Math.floor(k); if (i === at) continue; at = i; await Promise.all([show(A, i, fps), show(B, i, fps)]); const [p, q] = [A, B].map((v, c) => { g[c].drawImage(v, 0, 0); return new Uint32Array(g[c].getImageData(0, 0, W, H).data.buffer); }); if (p.some((x, j) => x !== q[j])) { if (!other++) await log(`picture ${i} looks different`); } if (last && !q.some((x, j) => x !== last[j])) still++; last = q; seen++; }
  await log(`${seen} of ${n} pictures decoded in both films, ${other} differ in any pixel (${still} are the same as the one before)`); if (other) bad.push(`${other} pictures differ`); if (still > seen / 2) bad.push('the pictures hardly change, so this proves nothing');
  // 2. Plays from the beginning to its end by itself.
  B.currentTime = 0; await until(B, 'seeked'); const long = Math.min(5, B.duration), t0 = performance.now(), end = B.duration <= 5 ? until(B, 'ended', 20000) : new Promise(r => setTimeout(r, 5000)); await B.play(); await end; const took = (performance.now() - t0) / 1000; await log(`played to ${B.currentTime.toFixed(2)} s in ${took.toFixed(2)} s, ${B.getVideoPlaybackQuality().totalVideoFrames} pictures shown or skipped since it was opened`); if (B.currentTime < long * .9) bad.push('it stops on the way'); B.pause();
  // 3. The sound: at three places the shift against the mix that fits best, and how much is left over there.
  const mix = readWav(await (await fetch('/' + audio)).arrayBuffer()), snd = await new OfflineAudioContext(2, 48000, 48000).decodeAudioData(await (await fetch('/' + film)).arrayBuffer()), first = Math.round(from * mix.rate), N = Math.round(n / fps * 48000);
  await log(`sound: ${snd.numberOfChannels} channels, ${snd.length} samples decoded, the film needs ${N}`); if (snd.numberOfChannels !== 2 || snd.length < N) bad.push('the sound is too short'); if (snd.length - N > 2048 + 1024) bad.push('the sound is too long');
  const win = Math.min(24000, Math.floor(N / 4)); for (const [name, s] of [['begin', 1024 /* the first packet of the browser's encoder is always soft, measured: likeness .69 there, .9987 behind it. A film that begins with a sudden sound needs --with ffmpeg */], ['middle', Math.floor(N / 2)], ['end', N - win]]) for (const c of [0, 1]) {
    const x = snd.getChannelData(c), y = mix.channels[c] ?? mix.channels[0], R = 2600; let best = -2, lag = 0; const fit = d => { let xy = 0, xx = 0, yy = 0; for (let i = 0; i < win; i += 1) { const u = x[s + i + d] ?? 0, w = y[first + s + i]; xy += u * w; xx += u * u; yy += w * w; } return xy / Math.sqrt(xx * yy + 1e-20); };
    for (let d = -R; d <= R; d += 1) { if (s + d < 0 && -d > win / 2) continue; const f = fit(d); if (f > best) { best = f; lag = d; } } await log(`${name}, ${c ? 'right' : 'left'}: ${lag} samples late (${(lag / 48).toFixed(2)} ms), likeness ${best.toFixed(4)}`); if (Math.abs(lag) > 48 || best < .95) bad.push(`the sound at the ${name} does not fit the mix`);
  }
  if (bad.length) throw new Error(bad.join('; ')); await log('PASS plays, same pictures, sound in place');
}
