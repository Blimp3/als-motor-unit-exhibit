// Shared by all rooms: tiny DOM helper, the one engine, scene cache, quality control, orbit camera.
import { Engine } from '../engine/engine.js';
import { loadTweaks, applyScene } from '../film/tweaks.js';
import { clamp, sub, add, mul, norm, cross, len, lerp } from '../engine/math.js';

/** h('button.btn', {onclick, 'aria-label':..}, children...) */
export function h(spec, props, ...kids) {
  if (props && (props.nodeType || typeof props !== 'object' || Array.isArray(props))) { kids.unshift(props); props = null; }
  const [tag, ...cls] = spec.split('.'), e = document.createElement(tag || 'div'); if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props || {})) if (v !== undefined && v !== null) k.startsWith('on') || k in e && !k.startsWith('aria') ? (e[k] = v) : e.setAttribute(k, v);
  e.append(...kids.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false)); return e;
}
export const ICON = {
  play: 'M7 4.5v15l13-7.5z', pause: 'M6 4.5h4.4v15H6zm7.6 0H18v15h-4.4z', sound: 'M3 9v6h4l5 4.5v-15L7 9zm12.2-1.8v2.2a3.6 3.6 0 0 1 0 5.2v2.2a5.6 5.6 0 0 0 0-9.6zM15.2 3v2.1a7.6 7.6 0 0 1 0 13.8V21a9.6 9.6 0 0 0 0-18z', mute: 'M3 9v6h4l5 4.5v-15L7 9zm18.5.9-1.4-1.4-2.4 2.4-2.4-2.4-1.4 1.4 2.4 2.4-2.4 2.4 1.4 1.4 2.4-2.4 2.4 2.4 1.4-1.4-2.4-2.4z',
  cc: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zm6.5 5.2V9.4c0-.8-.6-1.4-1.4-1.4H7.400c-.8 0-1.400.6-1.400 1.400v5.200c0 .8.6 1.400 1.400 1.400h1.700c.8 0 1.400-.6 1.400-1.400v-.8H9v.700H7.500v-5H9v.7zm7.500 0V9.400c0-.8-.6-1.400-1.400-1.400h-1.700c-.8 0-1.400.6-1.400 1.400v5.200c0 .8.600 1.400 1.400 1.400h1.700c.8 0 1.400-.6 1.400-1.400v-.8h-1.500v.700H15v-5h1.500v.7z',
  full: 'M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z', close: 'M6.400 5 5 6.400 10.600 12 5 17.600 6.400 19l5.600-5.600L17.600 19l1.400-1.400-5.600-5.600L19 6.400 17.600 5 12 10.600z',
};
export const icon = n => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', ICON[n]); s.append(p); return s; };
export const say = text => { document.querySelector('.said')?.remove(); const e = h('div.said', { role: 'status' }, text); document.body.append(e); setTimeout(() => e.remove(), 2600); };
export const paint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
export const calm = matchMedia('(prefers-reduced-motion: reduce)');
export const fill = r => r.style.setProperty('--v', (r.value - r.min) / (r.max - r.min) * 100 + '%');

export const gl = document.getElementById('gl'), over = document.getElementById('over'), og = over.getContext('2d');
let E = null;
export const engine = () => E ||= new Engine(gl, { width: 960, height: 540 });

// ---- scenes: built once, from code, then shared by every room ---------------------------------------
export const scenes = {}, atlases = {}; const made = {}, making = {};
/** Goes up when the palette changes. A world from before that moment stays usable, and is built again the next time a room asks for it. */
export let era = 0;
export const outdate = () => { era++; };
const BUILD = { body: 'Shaping the body', cord: 'Laying down the spinal cord', neuron: 'Growing the neuron', axon: 'Wrapping the axon', junction: 'Building the junction', unit: 'Weaving the muscle' };
const bar = document.getElementById('busy'), word = n => BUILD[n] || 'Building ' + n, fresh = n => !!scenes[n] && (made[n] ?? 0) === era; let line = Promise.resolve();
export const busy = (text, k = 0) => { bar.hidden = !text; if (text) { bar.querySelector('b').textContent = text; bar.querySelector('s').style.width = k * 100 + '%'; } };
/** A busy local server can turn a file away, so ask again before giving up. */
async function bring(url, again = 2) { try { return await import(url); } catch (e) { if (!again || !/fetch|load|import/i.test(e.message)) throw e; await new Promise(r => setTimeout(r, 400)); return bring(url, again - 1); } }
async function build(job) {
  const { name, want } = job, on = () => want.some(w => w()); try {
    if (!on()) return; if (job.k !== undefined) busy(word(name), job.k); await paint(); await loadTweaks(); if (!on()) return; const m = await bring(`../film/scenes/${name}.js${era ? '?v=' + era : ''}`); if (!on()) return;
    const now = era, old = scenes[name]; scenes[name] = applyScene(await m.default(engine(), {})); made[name] = now; atlases[name] = m.atlas || null; if (old) { for (const n of old.nodes) n.vao?.dispose?.(); engine().release(old, Object.values(scenes)); }
  } finally { delete making[name]; busy(); }
}
/** One world. Worlds are built one after another, and whoever asks for one that is on its way waits for the same build.
 *  wanted: asked again just before the work starts, so a stop somebody only passed is not built (the answer is null). quiet: no progress bar. */
export async function getScene(name, { k = .5, wanted = () => true, quiet = false } = {}) {
  if (!fresh(name)) { const job = making[name] ||= { name, want: [] }; job.want.push(wanted); if (!quiet) { job.k = k; busy(word(name), k); } await (job.done ||= line = line.catch(() => {}).then(() => build(job))); if (!wanted()) return null; if (!fresh(name)) return getScene(name, { k, wanted, quiet }); }
  if (!(name in atlases)) atlases[name] = (await bring(`../film/scenes/${name}.js`)).atlas || null; return scenes[name];
}
/** One shot of the film with its worlds, from the same store as every room. Null: nobody wants it any more. */
export async function getShot(film, id, o) { const m = await bring(`../film/shots/${id}.js`); for (const n of m.scenes) if (!await getScene(n, o)) return null; await film.loadShot(id); return m; }

// ---- quality: as many sub-frames and pixels as this computer can draw in time -------------------------
const LADDER = [[.35, 1], [.45, 1], [.5, 2], [.6, 2], [.7, 2], [.8, 2], [.8, 3], [1, 3], [1, 4], [1, 6], [1, 8]], load = i => LADDER[i][0] ** 2 * LADDER[i][1];
export class Quality {
  constructor() { this.i = 3; this.ms = 0; this.wait = 0; const g = engine().gl; this.gl = g; this.ext = g.getExtension('EXT_disjoint_timer_query_webgl2'); this.q = []; }
  get scale() { return LADDER[this.i][0]; } get samples() { return LADDER[this.i][1]; }
  /** Run draw() and learn what it cost on the graphics chip (or on the main thread, whichever is slower). */
  time(draw) {
    const g = this.gl, x = this.ext, t0 = performance.now(); let q = null; if (x && this.q.length < 4) { q = g.createQuery(); g.beginQuery(x.TIME_ELAPSED_EXT, q); } draw(); if (q) { g.endQuery(x.TIME_ELAPSED_EXT); this.q.push([q, this.i]); }
    const cpu = performance.now() - t0; while (this.q.length && g.getQueryParameter(this.q[0][0], g.QUERY_RESULT_AVAILABLE)) { const [r, i] = this.q.shift(); if (!g.getParameter(x.GPU_DISJOINT_EXT) && i === this.i) this.learn(g.getQueryParameter(r, g.QUERY_RESULT) / 1e6); g.deleteQuery(r); } if (!x || cpu > 12) this.learn(cpu);
  }
  learn(ms) { this.ms = this.ms ? lerp(this.ms, ms, .15) : ms; if (this.wait-- > 0) return; const n = Math.min(LADDER.length - 1, this.i + 1); if (this.ms > 13.5 && this.i > 0) this.step(-1); else if (n !== this.i && this.ms * load(n) / load(this.i) < 10.5) this.step(1); }
  step(d) { this.ms *= load(this.i + d) / load(this.i); this.i += d; this.wait = d > 0 ? 40 : 12; }
}
/** Pixel size of the drawing for a box on screen. */
export const pixels = (w, h2, scale = 1) => { const d = Math.min(devicePixelRatio || 1, 2), k = Math.min(1, Math.sqrt(3840 * 2160 / (w * h2 * d * d))) * d * scale; return [Math.max(64, Math.round(w * k)), Math.max(64, Math.round(h2 * k))]; };

/** One still view that sharpens while nothing changes: call draw() every frame with a key that names what is shown. */
export class Refiner {
  constructor(max = 64) { this.max = max; this.key = ''; this.n = 0; }
  /** Returns true when it drew something. */
  draw(key, w, h2, o) { const e = engine(); if (key !== this.key) { this.key = key; this.n = 0; } if (this.n >= this.max) return false; e.resize(w, h2); const s = Math.min(2, this.max - this.n); e.render({ ...o, samples: s, keep: this.n, of: this.max }); this.n += s; return true; }
  reset() { this.key = ''; }
}

// ---- orbit camera --------------------------------------------------------------------------------------
export class Orbit {
  constructor(el, { onclick } = {}) {
    this.g = { yaw: 0, pitch: 0, dist: 5, at: [0, 0, 0] }; this.c = structuredClone(this.g); this.home = null; const pts = new Map(); let moved = 0, pinch = 0;
    el.addEventListener('pointerdown', e => { if (e.target !== el) return; el.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; pinch = 0; });
    el.addEventListener('pointermove', e => {
      const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) this.zoom(pinch / d); pinch = d; this.pan(dx / 2, dy / 2); } else if (e.buttons & 2 || e.shiftKey) this.pan(dx, dy); else { this.g.yaw -= dx * .0055; this.g.pitch = clamp(this.g.pitch + dy * .0055, -1.45, 1.45); }
    });
    const up = e => { if (pts.delete(e.pointerId) && moved < 5 && e.type === 'pointerup') onclick?.(e); }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(clamp(e.deltaY, -80, 80) * .0022)); }, { passive: false });
  }
  zoom(k) { this.g.dist = clamp(this.g.dist * k, this.min, this.max); }
  pan(dx, dy) { const { yaw, pitch, dist } = this.g, r = [Math.cos(yaw), 0, -Math.sin(yaw)], f = [-Math.cos(pitch) * Math.sin(yaw), -Math.sin(pitch), -Math.cos(pitch) * Math.cos(yaw)], u = cross(r, f), k = dist * .0011; this.g.at = add(this.g.at, add(mul(r, -dx * k), mul(u, dy * k))); }
  /** Start from a scene camera. jump: no easing. */
  from(cam, jump = true) { const d = sub(cam.eye, cam.at), L = len(d); this.base = cam; this.g = { yaw: Math.atan2(d[0], d[2]), pitch: Math.asin(clamp(d[1] / L, -1, 1)), dist: L, at: [...cam.at] }; this.home = structuredClone(this.g); this.min = L * .08; this.max = L * 2.2; if (jump) this.c = structuredClone(this.g); }
  focus(p, k = .42) { this.g.at = [...p]; this.g.dist = clamp(Math.min(this.g.dist, this.home.dist * k), this.min, this.max); }
  reset() { if (this.home) this.g = structuredClone(this.home); }
  key(e) { const s = .12, m = { ArrowLeft: () => this.g.yaw -= s, ArrowRight: () => this.g.yaw += s, ArrowUp: () => this.g.pitch = clamp(this.g.pitch + s, -1.45, 1.45), ArrowDown: () => this.g.pitch = clamp(this.g.pitch - s, -1.45, 1.45), '+': () => this.zoom(.85), '=': () => this.zoom(.85), '-': () => this.zoom(1.18), 0: () => this.reset(), r: () => this.reset() }[e.key]; m?.(); return !!m; }
  /** Move smoothly towards the goal and return the camera. Returns moving = false when settled. */
  step(dt) { const k = calm.matches ? 1 : 1 - Math.exp(-dt * 9), c = this.c, g = this.g; let d = 0; for (const n of ['yaw', 'pitch', 'dist']) { d += Math.abs(g[n] - c[n]) / (n === 'dist' ? g.dist : 1); c[n] = lerp(c[n], g[n], k); } c.at = c.at.map((v, i) => { d += Math.abs(g.at[i] - v) / g.dist; return lerp(v, g.at[i], k); }); this.moving = d > 5e-4; if (!this.moving) this.c = structuredClone(g); return this.camera(); }
  camera() { const c = this.c, cp = Math.cos(c.pitch), b = this.base || {}, D = c.dist * Math.max(1, 1.55 / (this.aspect || 1.78)) /* narrow windows step back so nothing is cut off */, eye = add(c.at, mul([cp * Math.sin(c.yaw), Math.sin(c.pitch), cp * Math.cos(c.yaw)], D)), k = c.dist / (this.home?.dist || c.dist); return { ...b, eye, at: c.at, up: [0, 1, 0], roll: 0, focus: D, aperture: (b.aperture || 0) * k, near: b.near ? Math.min(b.near, c.dist * .05) : Math.max(.001, c.dist * .01) }; }
}
export { clamp, lerp, norm };
