// Every frame must stand alone: several workers draw different parts of the film at once, and each starts at another second. This test plays the real film forwards,
// then backwards, then in a mixed order, and compares cameras, parameters, iris, label points and pictures. A difference means that something remembers an earlier moment.
//   python tools/soma.py script tests/order.js                        the whole film (about 2 minutes)
//   python tools/soma.py script tests/order.js --args "only=cord,neuron"      some shots, so parts can run side by side
import { sphere } from '../engine/geo.js';
export default async ({ log, job, Engine }) => {
  const W = 320, H = 180, only = job.args?.only ? [].concat(job.args.only) : null, cv = new OffscreenCanvas(W, H), E = new Engine(cv, { width: W, height: H, shadowSize: 1024 }), { createFilm } = await import('../film/film.js');
  const need = only && [...only]; if (need) { const { SHOTS } = await import('../film/timing.js'); for (const id of only) { const k = SHOTS.findIndex(s => s.id === id); if (k > 0) need.push(SHOTS[k - 1].id); } }   // a change needs the shot before it too
  const film = await createFilm(E, { width: W, height: H, overlay: false, only: need, lazy: false }), shots = film.shots.filter(s => !only || only.includes(s.id)), bad = [];
  const flat = (o, at = '', out = {}) => { if (typeof o === 'number' || typeof o === 'boolean') out[at] = +o; else if (o && typeof o === 'object' && !ArrayBuffer.isView(o)) for (const k in o) if (k !== 'scene') flat(o[k], at ? at + '.' + k : k, out); return out; };
  /** Everything about one instant that is not a pixel. */
  const facts = t => {
    const L = film.layersAt(t), out = {}; L.forEach((l, i) => flat({ camera: l.camera, params: l.params, mask: l.mask }, i ? 'new' : L.length > 1 ? 'old' : 'shot', out));
    const { m, l } = film.camerasAt(t); l.scene.update(t, l.params); for (const x of m.labels || []) if (t >= x.from && t <= x.to + .5) { const p = typeof x.anchor === 'function' ? x.anchor(l.scene, t) : Array.isArray(x.anchor) ? x.anchor : l.scene.anchor(x.anchor), s = E.toScreen(l.camera, p); out[`label "${x.text}".x`] = s.x; out[`label "${x.text}".y`] = s.y; } return out;
  };
  const hash = async () => { const d = new Uint8Array(W * H * 4); E.gl.readPixels(0, 0, W, H, E.gl.RGBA, E.gl.UNSIGNED_BYTE, d); return d; }, draw = t => { film.renderAt(t, { samples: 2, frame: Math.round(t * 60), shutter: 1 / 120 }); return hash(); };
  const mix = n => { const a = Array.from({ length: n }, (_, i) => i); for (let i = n - 1; i > 0; i--) { const j = (i * 7919 + 13) % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const back = n => Array.from({ length: n }, (_, i) => n - 1 - i);
  const T = []; for (const s of shots) { for (let t = s.start; t < s.end - .01; t += .2) T.push(+t.toFixed(3)); const m = film.camerasAt(s.start + .01).m; for (const x of m.labels || []) for (const q of [x.from, x.to]) if (q >= s.start && q < s.end) T.push(q); } T.sort((a, b) => a - b);
  const one = T.map(facts), worst = {}; for (const i of [...back(T.length), ...mix(T.length)]) { const two = facts(T[i]); for (const k of new Set([...Object.keys(one[i]), ...Object.keys(two)])) { const a = one[i][k], b = two[k], d = Object.is(a, b) || a === b ? 0 : Math.abs((a ?? 1e9) - (b ?? 1e9)); if (!(d <= 1e-9)) { const id = film.activeAt(T[i]).cur.id + ' ' + k, w = worst[id] ||= { n: 0, d: 0, t: T[i], a, b }; w.n++; if (!(d <= w.d)) Object.assign(w, { d, t: T[i], a, b }); } } }
  for (const [k, w] of Object.entries(worst)) bad.push(`${k}: ${w.n} moments, most at ${w.t} s: ${w.a?.toFixed?.(4)} or ${w.b?.toFixed?.(4)}`); await log(`${T.length} moments compared: ${Object.keys(worst).length} values depend on the order`);
  const P = shots.flatMap(s => { const d = s.end - s.start; return [s.start + Math.min(.45 * (s.in.dur || 0), d * .4), s.start + d * .37, s.start + d * .71, s.end - .3].map(t => +t.toFixed(3)); }), A = []; for (const t of P) A.push(await draw(t));
  let same = 0; for (const i of [...back(P.length), ...mix(P.length)]) { const B = await draw(P[i]); let n = 0, m = 0; for (let k = 0; k < B.length; k++) { const d = Math.abs(B[k] - A[i][k]); if (d) { n++; m = Math.max(m, d); } } if (n) bad.push(`picture at ${P[i]} s (${film.activeAt(P[i]).cur.id}): ${(n / B.length * 100).toFixed(2)}% of the values differ, most ${m} of 255`); else same++; }
  await log(`${same / 2} of ${P.length} pictures are identical forwards, backwards and in a mixed order`);
  { // light beams without shadows: they still read the shadow map, so it has to be their own and not the one of the scene that was drawn before
    const ball = (r, pos) => { const m = E.mesh(sphere(r, 24), E.material({ name: 'ball' })); m.pos = pos; return m; }, beams = { shadow: 0, shafts: 1.5, shaftRange: 12, shaftNoise: 0, bgClouds: 0, grain: 0 }, camera = { eye: [0, 0, 7], at: [0, 0, 0], fov: 40 };
    const small = E.scene({ name: 'small', nodes: [ball(.6, [0, 1, 0])], env: beams }), big = E.scene({ name: 'big', nodes: [ball(2.4, [0, 0, 0])], env: { ...beams, shadow: .8 } }), show = async scene => { E.render({ t: 1, samples: 2, layersAt: () => [{ scene, params: {}, camera }] }); return hash(); };
    const a = await show(small); await show(big); const b = await show(small); let n = 0; for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) n++; if (n) bad.push(`light beams with shadow 0: ${(n / a.length * 100).toFixed(1)}% of the values come from the scene drawn before`); else await log('light beams with shadow 0 do not read the shadow map of another scene');
  }
  { // lettering: the canvas for labels, titles and captions is used again for every picture, so nothing set for one of them may last until the next
    const g = new OffscreenCanvas(640, 360).getContext('2d', { willReadFrequently: true }), over = await createFilm(E, { width: 640, height: 360, scenes: film.scenes, only: need, lazy: false }), Q = shots.flatMap(s => [...(film.camerasAt(s.start + .01).m.labels || []).flatMap(x => [x.from + .06, x.from + .3, x.to]), s.start + 2.1, s.end - 1.3]).filter(t => shots.some(s => t >= s.start && t < s.end));
    const ink = t => { g.clearRect(0, 0, 640, 360); g.drawImage(over.overlayAt(t), 0, 0); return g.getImageData(0, 0, 640, 360).data; }, A = Q.map(ink), off = new Set(); for (const i of [...back(Q.length), ...mix(Q.length)]) if (ink(Q[i]).some((v, k) => v !== A[i][k])) off.add(Q[i].toFixed(2));
    if (off.size) bad.push(`lettering depends on what was written before, at ${[...off].slice(0, 12).join(', ')} s`); else await log(`the lettering at ${Q.length} moments does not depend on what was written before`);
  }
  for (const m of bad.slice(0, 60)) await log('FAIL ' + m); if (E.gl.getError()) throw new Error('gl error'); if (bad.length) throw new Error(`${bad.length} things depend on what was drawn before`); await log('PASS order');
};
