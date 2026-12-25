// The part of tools/add_sound.py that needs a browser: Edge and Chrome can write AAC sound, Python cannot. Start tools/add_sound.py, not this file.
// It gets the list of pictures of the silent film (their sizes, not the pictures), encodes the sound in one piece and lays out the index of the finished film.
import * as exporter from '../engine/export/film-export.js';
import { layout, parseBoxes } from '../engine/export/mp4.js';
import { readWav } from '../engine/audio/wav.js';

const TV = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false };      // tools/add_sound.py has made sure that the stream says the same

/** encodeAudio and primingOf of the film exporter itself, so that there is only one way to make the sound. As long as film-export.js does not export them, its own text is loaded once more with an export line at the end. */
async function soundOf() {
  if (exporter.encodeAudio && exporter.primingOf) return exporter;
  const at = new URL('../engine/export/film-export.js', import.meta.url).href, q = await fetch(at); if (!q.ok) throw new Error('cannot read engine/export/film-export.js');
  const text = (await q.text()).replace(/(\bfrom\s*')(\.[^']+)'/g, (_, a, path) => `${a}${new URL(path, at).href}'`) + '\nexport { encodeAudio, primingOf };', url = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
  try { return await import(url); } catch (e) { throw new Error('engine/export/film-export.js no longer has encodeAudio and primingOf: ' + e.message); } finally { URL.revokeObjectURL(url); }
}

export default async function addSound({ job, log, save }) {
  const { dir } = job.args, { W, H, fps, avcC, pictures, audio, from } = await (await fetch(`/${dir}/pictures.json`)).json(), seconds = pictures.length / fps;
  if (!(await AudioEncoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 })).supported) throw new Error('this browser cannot write AAC sound');
  const q = await fetch('/' + audio); if (!q.ok) throw new Error('no soundtrack at ' + audio); const wav = readWav(await q.arrayBuffer()); if (wav.rate !== 48000) throw new Error(`${audio} has ${wav.rate} samples per second, the film needs 48000`);
  const { encodeAudio, primingOf } = await soundOf(), sound = await encodeAudio(wav, [[from, seconds]]); sound.priming = await primingOf(sound);
  if (Math.abs(sound.length - seconds) > .001) throw new Error(`the sound is ${sound.length} s, the picture ${seconds} s`);
  await save(`${dir}/sound.aac`, new Blob(sound.parts));
  const video = { width: W, height: H, fps, avcC: new Uint8Array(avcC), color: TV, samples: pictures.map(([size, key]) => ({ size, key })) }, { head, order } = layout({ video, audio: sound }); parseBoxes(head.subarray(0, head.length - 16));
  // What follows the index, in runs: [track, packets, bytes].
  const runs = []; for (const [k, i] of order) { const n = (k === 'v' ? video : sound).samples[i].size, l = runs[runs.length - 1]; if (l?.[0] === k) { l[1]++; l[2] += n; } else runs.push([k, 1, n]); }
  await save(`${dir}/film.head`, new Blob([head])); await save(`${dir}/order.json`, new Blob([JSON.stringify({ runs, packets: sound.samples.length, priming: sound.priming, asc: [...sound.asc] })]));
  await log(`sound: ${seconds.toFixed(3)} s from second ${from} of ${audio}, one track of ${sound.samples.length} packets, priming ${sound.priming}`);
}
