// The film: assembles shots on the clock in timing.js. Pure function of time: renderAt(t) always draws the same frame.
import { SHOTS, LINES, CUE, DURATION, HANDOFF, shot as shotOf } from './timing.js';
import { clamp, ease } from '../engine/math.js';
import { TROUBLE, TWEAKS, loadTweaks, applyScene } from './tweaks.js';
import { offset, lean, handoff } from './camera.js';

const bare = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
/** What is wrong with the spoken words of one line, or ''. They must be all words of this line, one after the other, and lie where the line lies in the film. Only letters and digits count, so "A L S," is "ALS". */
function wrongWords(line, words) {
  if (!Array.isArray(words) || !words.length) return 'no word times for'; let end = 0; for (const w of words) { if (!Number.isFinite(w?.start) || !Number.isFinite(w.end) || w.start < end - .05 || w.end < w.start) return 'impossible word times for'; end = w.end; }
  const said = words.map(w => bare(w.word)).join(''); if (said !== bare(line.text) && said !== bare(line.say)) return 'other words than film/timing.js for';
  return Math.abs(words[0].start - line.at) > 1 || end > line.by + 1 ? 'other times than film/timing.js for' : '';
}
/** The narration with the times of its spoken words, written by film/audio/render-voice.js. A failed read is tried again. If words are still missing or do not fit their line, that line shares its time evenly and `trouble` says why:
 *  good enough for a preview, but such a caption can be a second away from the voice, so the export stops. guessed: lines of a new recording. Where they begin, pause and end is measured, but the words between are only estimated. */
export async function wordTimes() {
  let by = new Map(), why = '';
  for (let k = 1; k <= 3; k++) try {
    const r = await fetch(new URL('./audio/voice.json', import.meta.url), { cache: 'no-store' }); if (r.status === 404) { why = 'is missing'; break; } if (!r.ok) throw new Error('HTTP ' + r.status);
    by = new Map((await r.json()).lines.map(l => [l.id, l])); why = ''; break;
  } catch (e) { why = `could not be read (${e.message})`; if (k < 3) await new Promise(go => setTimeout(go, 150 * k)); }
  const lost = {}, lines = LINES.map(l => { const words = by.get(l.id)?.words, w = wrongWords(l, words); if (!w) return { ...l, words }; (lost[w] ||= []).push(l.id); return l; }); if (!why && Object.keys(lost).length) why = 'has ' + Object.entries(lost).map(([w, ids]) => `${w} ${ids.join(', ')}`).join('; ');
  return { lines, guessed: lines.filter(l => l.words && by.get(l.id).estimated).map(l => l.id), trouble: why && `film/audio/voice.json ${why}, so captions follow estimated times and not the voice. Try again. If it stays like this, make the file again (python tools/soma.py script film/audio/render-voice.js) or make the film without captions (--no-captions)` };
}

/** The same numbers, words and lists all the way down? */
const alike = (a, b) => { if (Object.is(a, b)) return true; if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false; const k = Object.keys(a); return k.length === Object.keys(b).length && k.every(n => n in b && alike(a[n], b[n])); };

const load = async p => import(p + (globalThis.SOMA_BUST ? '?v=' + globalThis.SOMA_BUST : ''));

/** The labels of a shot for one shape of picture. A label may carry `tall: { anchor, from, to, side, dx, dy, text, sub }`: what differs in an upright picture, where its usual point can lie outside the frame. */
export const labelsOf = (m, upright) => (m?.labels || []).map(l => upright && l.tall ? { ...l, ...l.tall } : l);
/** opts.only: list of shot ids to load (the rest show as black). opts.overlay: labels, titles and captions.
 *  opts.shots: ready shot modules by id, instead of the files in film/shots (tests, experiments).
 *  opts.scenes: a shared cache of built scenes, so the player, explorer and studio build each world once. */
export async function createFilm(E, { width, height, only = null, overlay = true, captions = true, onProgress = null, lazy = true, scenes = {}, shots: given = null } = {}) {
  await loadTweaks(); const shots = { ...given }, problems = [], { lines, trouble } = await wordTimes();
  if (TROUBLE.edits) problems.push('film/tweaks.json could not be read: ' + TROUBLE.edits); if (trouble && overlay && captions) { problems.push(trouble); console.warn(trouble); }
  // One running job per scene and per shot: two callers share it, and a build that failed is tried again on the next call.
  const jobs = {}, once = (key, make) => jobs[key] ||= make().finally(() => delete jobs[key]);
  const buildScene = n => once('scene ' + n, async () => { if (scenes[n]) return; const t0 = performance.now(), s = applyScene(await (await load(`./scenes/${n}.js`)).default(E, {})); scenes[n] = s; console.log(`scene ${n} built in ${(performance.now() - t0).toFixed(0)} ms`); });
  const loadShot = id => given?.[id] || (shots[id]?.scenes.every(n => scenes[n]) ? shots[id] : once('shot ' + id, async () => { const m = await load(`./shots/${id}.js`); for (const n of m.scenes) if (!scenes[n]) await buildScene(n); return shots[id] = m; }));
  const list = SHOTS.filter(s => !only || only.includes(s.id));
  const activeAt = t => { const i = SHOTS.findIndex(s => t < s.end), k = i < 0 ? SHOTS.length - 1 : i, s = SHOTS[k], q = s.in.dur ? clamp((t - s.start) / s.in.dur) : 1; return { cur: s, prev: k && q < 1 ? SHOTS[k - 1] : null, q }; };
  let ov = null, make = null, size = '', notes = null; if (overlay) { notes = await load('./timescale.js'); make = (await load('../engine/overlay.js')).createOverlay; ov = make({ width, height }); size = width + 'x' + height; }

  const joinOf = s => ({ melt: s.in.type === 'iris' ? .014 : .006, ...HANDOFF[s.id], ...TWEAKS.handoffs[s.id] });
  /** One shot at one instant. The scene is brought to time t first, so a camera that follows a moving anchor never reads an old position.
   *  A shot that asked for no anchor would give the same answer again, so it is asked once. `posed` notes that the scene now stands exactly as this layer wants it: whoever draws it next need not move it again (Scene.pose). */
  const asked = () => { let n = 0; for (const k in scenes) n += scenes[k].asked; return n; };
  const look = (s, t) => { const m = shots[s.id]; if (!m) return null; const u = t - s.start, before = asked(), l0 = m.layer(t, u, scenes, s), still = asked() === before; l0.scene.update(t, l0.params); const l = still ? l0 : m.layer(t, u, scenes, s), n = SHOTS[SHOTS.indexOf(s) + 1], posed = l.scene === l0.scene && alike(l.params, l0.params) ? { t, moves: l.scene.moves } : null; return { ...l, posed, camera: lean(offset(l.camera, TWEAKS.shots[s.id]?.camera), t, { mine: joinOf(s), start: s.start, next: n && joinOf(n), end: s.end }) }; };
  const spot = (l, a) => a ? { p: l.scene.anchor(a[0]), r: a[1] } : null;
  /** What is on screen at t: one shot, or two while one hands over to the next (see film/camera.js). */
  const pairAt = t => {
    const { cur, prev, q } = activeAt(t), J = joinOf(cur); let A = null, dive = null; const a = prev && look(prev, t); if (a) { A = spot(a, J.from); dive = shots[prev.id].dive?.(t, scenes) || A?.p || null; }
    const b = look(cur, t); if (!a || !b) return { cur, prev: null, q, a: null, b: b || a, dive: null }; const c = handoff(a.camera, b.camera, q, { A, B: A && spot(b, J.to), join: J, aspect: E.w / E.h }); return { cur, prev, q, a: { ...a, camera: c.a }, b: { ...b, camera: c.b }, dive };
  };

  const film = {
    duration: DURATION, shots: SHOTS, lines, scenes, problems,
    /** Load what is needed around time t (used by the exporter so a worker only builds the scenes it draws). */
    async prepare(t, ahead = 0) { for (const s of list) if (t + ahead >= s.start - 0.1 && t <= s.end + 2.5) await loadShot(s.id); },
    async prepareAll() { let n = 0; for (const s of list) { await loadShot(s.id); onProgress?.(++n / list.length, s.id); } },
    loadShot, activeAt,
    /** Draw labels and captions at another resolution (the live player follows the window). */
    sizeOverlay(w, h) { if (make && size !== w + 'x' + h) { ov = make({ width: w, height: h }); size = w + 'x' + h; } },
    /** What the camera sees at time t: engine layers for one instant. */
    layersAt(t) {
      const { cur, q, a, b, dive } = pairAt(t); if (!a) return b ? [b] : [];
      const e = ease.sine(q); if (cur.in.type !== 'iris') return [{ ...a, mask: { type: 'fade', p: e, invert: true } }, { ...b, mask: { type: 'fade', p: e } }];
      const c = dive ? E.toScreen(a.camera, dive) : { x: .5, y: .5 }, m = { type: 'iris', p: q * q * (3 - 2 * q), soft: .28, center: [clamp(c.x, .1, .9), 1 - clamp(c.y, .1, .9)], noise: .35 }; return [{ ...a, mask: { ...m, invert: true } }, { ...b, mask: m }];
    },
    camerasAt(t) { const { cur, q } = activeAt(t), m = shots[cur.id]; return m ? { shot: cur, m, l: pairAt(t).b, q } : null; },
    /** Draw the overlay (labels, titles, captions) for time t; returns the canvas or null. */
    overlayAt(t, { captions: cap = captions } = {}) {
      if (!ov) return null; const [w, h2] = size.split('x').map(Number), labels = []; let now = null;
      for (const s of SHOTS) { const m = shots[s.id]; if (!m?.labels || t < s.start || t > s.end + 1) continue; const L = labelsOf(m, h2 > w).filter(l => t >= l.from && t <= l.to + 0.5); if (!L.length) continue; now ||= pairAt(t); const l = s === now.cur ? now.b : s === now.prev ? now.a : look(s, t); l.scene.pose(t, l); for (const x of L) { const p = typeof x.anchor === 'function' ? x.anchor(l.scene, t) : Array.isArray(x.anchor) ? x.anchor : l.scene.anchor(x.anchor); labels.push({ ...x, screen: E.toScreen(l.camera, p) }); } }
      const frame = { width: w, height: h2 }, box = notes.noteBox(t, frame), cv = ov.draw(t, { labels, lines: cap ? lines : [], cue: CUE, keep: box ? [box] : [] });
      notes.drawTimescale(cv.getContext('2d'), t, frame); return cv;
    },
    renderAt(t, o = {}) { E.render({ t, layersAt: film.layersAt, overlay: 'overlay' in o ? o.overlay : film.overlayAt(t, o), ...o }); },
    /** Every sound event declared by the loaded shots. */
    hits: () => list.flatMap(s => shots[s.id]?.hits || []),
  };
  if (!lazy) await film.prepareAll(); return film;
}
export { shotOf };
