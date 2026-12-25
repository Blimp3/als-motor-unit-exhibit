// Soma engine: headless job runner. tools/soma.py opens render.html?job=... in a hidden browser; this file does the work
// and posts files back. Jobs: still, sheet, script, and for the film: check, frames, encode, verify.
import { Engine } from '../engine.js';
import { createGL } from '../gl.js';
import * as M from '../math.js';

const job = JSON.parse(new URLSearchParams(location.search).get('job') || '{}');
const post = (path, body) => fetch(path, { method: 'POST', body });
const log = (...a) => post('/__log', a.map(x => typeof x === 'string' ? x : x?.stack || JSON.stringify(x)).join(' '));
for (const k of ['log', 'warn', 'error', 'info']) { const o = console[k].bind(console); console[k] = (...a) => { o(...a); log(k === 'log' ? '' : `[${k}]`, ...a); }; }
addEventListener('error', e => fail(e.error || e.message)); addEventListener('unhandledrejection', e => fail(e.reason));
let ended = false; const finish = ok => { if (!ended) { ended = true; post('/__done', JSON.stringify({ ok })); } };
const fail = async e => { await log('[fail]', e?.stack || String(e)); finish(false); };
export const save = async (name, blob) => { const r = await post('/__save?path=' + encodeURIComponent(name), blob); if (!r.ok) throw new Error('save failed: ' + name); };

/** Facts for Python: a small object, not a line of text. */
const note = o => post('/__note', JSON.stringify(o));
/** A worker asks for its next piece of work. null = nothing left, or time for a fresh browser. */
const next = async () => (await post('/__next')).json();
/** --probe counts the WebGL things that were made and not deleted yet. Only the calls that make and delete them are wrapped, once and before the first context, so no picture changes. */
const living = {}; if (job.probe) for (const [k, many] of [['Texture', 'textures'], ['Framebuffer', 'framebuffers'], ['Buffer', 'buffers'], ['Program', 'programs'], ['Renderbuffer', 'renderbuffers'], ['VertexArray', 'vertexArrays']]) {
  const P = WebGL2RenderingContext.prototype, all = new WeakSet(), make = P['create' + k], drop = P['delete' + k]; living[many] = 0; P['create' + k] = function () { const o = make.call(this); if (o) { all.add(o); living[many]++; } return o; }; P['delete' + k] = function (o) { if (o && all.delete(o)) living[many]--; return drop.call(this, o); };
}
const mark = o => note(job.probe ? { ...o, objects: { ...living }, heapMB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) } : o);

const [W, H] = (job.size || '1280x720').split('x').map(Number), N = job.samples || 16;
const load = async path => import(new URL('../../' + path, import.meta.url).href + '?v=' + Date.now());
const glErr = E => { const e = E.gl.getError(); if (e) throw new Error('WebGL error 0x' + e.toString(16)); };

async function sceneSource(E) {
  const saved = /^\/?film\/scenes\//.test(job.scene) ? await import('../../film/tweaks.js') : null; await saved?.loadTweaks();      // a still shows the saved colours and lights too, like the film
  const mod = await load(job.scene), t0 = performance.now(), sc = await mod.default(E, job.opts || {}); saved?.applyScene(sc); await log(`built ${sc.name} in ${(performance.now() - t0).toFixed(0)} ms, ${sc.nodes.length} nodes`);
  const cam = c => { const v = typeof c === 'string' ? sc.cams[c] : c; if (!v) throw new Error(`no camera "${c}". Known: ${Object.keys(sc.cams).join(', ')}`); return v; };
  return { sc, layers: (cname, params) => t => { const c = cam(cname); sc.update(t, params); return [{ scene: sc, params, camera: typeof c === 'function' ? c(t, sc.live) : c }]; } };
}
const jobs = {
  /** One or many stills of a scene: cells = [{t, cam, params, label}] laid out in a grid. */
  async still() {
    const cv = new OffscreenCanvas(W, H), E = new Engine(cv, { width: W, height: H }), src = await sceneSource(E), cells = job.cells, cols = job.cols || Math.ceil(Math.sqrt(cells.length)), rows = Math.ceil(cells.length / cols), out = new OffscreenCanvas(W * cols, H * rows), g = out.getContext('2d'); let ms = 0;
    for (let i = 0; i < cells.length; i++) { const c = cells[i], a = performance.now(); E.render({ t: c.t, samples: N, shutter: job.shutter ?? 1 / 120, frame: Math.round(c.t * 60), layersAt: src.layers(c.cam, c.params) }); glErr(E); g.drawImage(cv, (i % cols) * W, Math.floor(i / cols) * H); ms += performance.now() - a; if (cells.length > 1) { g.font = '600 15px system-ui'; g.fillStyle = '#000a'; const L = c.label || `${c.cam} t=${c.t}${c.params ? ' ' + JSON.stringify(c.params) : ''}`; g.fillRect((i % cols) * W, Math.floor(i / cols) * H, g.measureText(L).width + 14, 22); g.fillStyle = '#fff'; g.fillText(L, (i % cols) * W + 7, Math.floor(i / cols) * H + 16); } }
    await log(`${E.stats.draws} draws, ${(E.stats.tris / 1e6).toFixed(2)}M triangles per frame, ${(ms / cells.length).toFixed(0)} ms per still at ${N} samples`); await save(job.out, await out.convertToBlob({ type: 'image/png' }));
  },
  /** Contact sheet of the film. times = [seconds]. */
  async sheet() {
    const cv = new OffscreenCanvas(W, H), E = new Engine(cv, { width: W, height: H }), mod = (globalThis.SOMA_BUST = Date.now(), await load(job.film || 'film/film.js')), film = await mod.createFilm(E, { width: W, height: H, only: job.only || null, overlay: job.overlay !== false }), T = job.times, cols = job.cols || 4, out = new OffscreenCanvas(W * cols, H * Math.ceil(T.length / cols)), g = out.getContext('2d');
    for (let i = 0; i < T.length; i++) { await film.prepare?.(T[i]); film.renderAt(T[i], { samples: N, frame: Math.round(T[i] * 60), shutter: 0.5 / 60 }); glErr(E); g.drawImage(cv, (i % cols) * W, Math.floor(i / cols) * H); if (T.length > 1) { g.font = '600 13px system-ui'; g.fillStyle = '#000a'; g.fillRect((i % cols) * W, Math.floor(i / cols) * H, 58, 19); g.fillStyle = '#fff'; g.fillText(T[i].toFixed(2) + 's', (i % cols) * W + 6, Math.floor(i / cols) * H + 14); } }
    await save(job.out, await out.convertToBlob({ type: 'image/png' }));
  },
  /** Run any module's default export with {job, log, save, load, Engine}. For audio renders and tests. */
  async script() { const mod = await load(job.script); await mod.default({ job, log, save, load, Engine, M }); },
  /** Draw film frames and store them without loss, one range after the other. */
  async frames() { const m = await load('engine/export/film-export.js'); await m.drawFrames({ job, log, note: mark, save, load, next, Engine, W, H, N }); },
  /** Read all stored frames in order and make the film of them, in one pass. */
  async encode() { const m = await load('engine/export/film-export.js'); await m.encodeFilm({ job, log, note, save, next, W, H }); },
  /** Can this machine make the film? Asked once, before the first frame. For the reel it also says which film frames the clips are, because Python runs no JavaScript. */
  async check() { const m = await load('engine/export/film-export.js'), gl = new OffscreenCanvas(W, H).getContext('webgl2', { powerPreference: 'high-performance' }), { name } = await m.checkMachine({ gl, W, H, fps: job.fps, qp: job.qp, part: job.part, rate: job.rate }); await log('graphics card:', name);
    const words = job.captions ? await (await load(job.film)).wordTimes?.() : null; if (words?.trouble) throw new Error(words.trouble);      // each worker looks again, but nobody should wait for the first one to say it
    if (words?.guessed.length) await log(`[warn] the times of single words are only estimated for ${words.guessed.join(', ')}: a new recording. Watch these captions once with the sound before you make the final film`);
    if (job.reel) { const { clips } = await load('engine/export/reel.js'), { SHOTS } = await load('film/timing.js'); await note({ clips: clips(SHOTS, { half: job.reel.half, fps: job.fps }) }); } },
  /** Look at the finished film and listen to it. Only 'passed' is a yes; Python reads the note and decides. */
  async verify() { const m = await load('engine/export/verify.js'); if ((await m.verifyFilm({ job, log, note, next })).result !== 'passed') finish(false); },
};
try { if (!jobs[job.mode]) throw new Error('unknown job mode ' + job.mode); if (job.mode === 'check') createGL(new OffscreenCanvas(2, 2)); /* a graphics chip that cannot add up float pictures is refused here, before the first frame */ await jobs[job.mode](); finish(true); } catch (e) { fail(e); }
