// The browser half of tests/cold_boot.py. Python starts a new hidden browser for every job, serves it one frozen copy of the code, and compares what comes back.
// The film is started here exactly as a render worker starts it (engine/export/film-export.js): new engine, film/film.js, createFilm, prepare, renderAt.
// args.do: one or more of frames stills survey dump joints reads live said wrong, done in that order in one browser. args.only: shots. Results go to args.out + '.json', pictures as plain RGBA bytes to '.bin'.

/** Our own table of where a material field ends up in the shader. On purpose not read from film/tweaks.js: a field that is missing there must be noticed here. */
const PLACE = { color: ['uColor'], sssColor: ['uSssCol'], rimColor: ['uRimCol'], emissive: ['uEmis'], rough: ['uMat', 0], spec: ['uMat', 1], sss: ['uMat', 2], metal: ['uMat', 3], rim: ['uMat2', 0], rimPow: ['uMat2', 1], alpha: ['uMat2', 2], trans: ['uMat2', 3] };
const JOINS = ['from', 'to', 'melt', 'fov', 'blur', 'place', 'size', 'closer', 'back'], EDGE = { iris: .014, fade: .006 };
const plain = v => ArrayBuffer.isView(v) ? Array.from(v) : v, table = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, plain(v) ?? null]));
/** Every number of a camera, so that two cameras can be compared without forgetting one. */
const flat = (o, at = '', out = {}) => { if (typeof o === 'number') out[at] = o; else if (o && typeof o === 'object') for (const k in o) flat(o[k], at ? at + '.' + k : k, out); return out; };
const gap = (x, y) => { const a = flat(x), b = flat(y); let d = 0; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const e = Math.abs((a[k] ?? 1e9) - (b[k] ?? 1e9)); d = Number.isFinite(e) ? Math.max(d, e) : 1e9; } return d; };

/** Notes every read of a palette colour: the role, the colour it got, and the line that asked. `top` = asked while the file itself was loading, so it can happen only once in a page. */
function watch(C) {
  const seen = new Map(); Error.stackTraceLimit = 40;
  for (const role of Object.keys(C)) { let v = C[role]; Object.defineProperty(C, role, { enumerable: true, configurable: true, set(x) { v = x; }, get() {
    const L = new Error().stack.split('\n').slice(2).filter(l => /\/film\//.test(l)).map(l => { const m = /^\s*at (?:async )?(?:(.*?) \()?https?:\/\/[^/]+\/(.*?\.js)(?:\?[^:]*)?:(\d+):\d+\)?/.exec(l); return m && { fn: m[1] || '', at: m[2] + ':' + m[3] }; }).filter(Boolean);
    if (L.length && !/^film\/tweaks\.js/.test(L[0].at)) { const own = L.find(x => !/^v3$/.test(x.fn)) || L[0], top = !L[L.length - 1].fn, k = role + v + own.at + top; if (!seen.has(k)) seen.set(k, { role, got: v, at: own.at, top }); } return v; } }); }
  return seen;
}

export default async ({ job, save, load, Engine }) => {
  const a = job.args, out = {}, said = out.said = []; for (const k of ['warn', 'error']) { const o = console[k]; console[k] = (...x) => { said.push(x.map(v => v?.message || String(v)).join(' ')); o(...x); }; }
  const [W, H] = (a.size || '320x180').split('x').map(Number), read = async p => { const r = await fetch(p, { cache: 'no-store' }); return r.ok ? r.json() : null; }, only = a.only ? [].concat(a.only) : null, mine = s => !only || only.includes(s.id);
  let E, film, first = null, seen = null, pics = []; const pal = () => import('../film/palette.js');
  /** A change needs the shot before it too. */
  const start = async () => { if (film) return; const { SHOTS } = await import('../film/timing.js'), need = only && SHOTS.filter((s, i) => mine(s) || SHOTS[i + 1] && mine(SHOTS[i + 1])).map(s => s.id); E = new Engine(new OffscreenCanvas(W, H), { width: W, height: H, shadowSize: 1024 }); film = await (await load('film/film.js')).createFilm(E, { width: W, height: H, only: need }); out.problems = film.problems; };
  const full = async () => { await start(); await film.prepareAll(); first ||= Object.fromEntries(Object.entries(film.scenes).map(([k, s]) => [k, { ...s.params }])); };
  const grab = () => { const b = new Uint8Array(W * H * 4); E.gl.readPixels(0, 0, W, H, E.gl.RGBA, E.gl.UNSIGNED_BYTE, b); const e = E.gl.getError(); if (e || E.gl.isContextLost()) throw new Error('WebGL error 0x' + e.toString(16)); return b; };
  const how = t => ({ samples: a.samples || 2, frame: Math.round(t * 60), shutter: .5 / 60 });
  /** Two moments inside a shot, clear of its change, and one in the middle of the change into it. */
  const moments = s => { const d = s.in.dur || 0, L = s.end - s.start - d; return [s.start + d + L * .3, s.start + d + L * .8, ...(d ? [s.start + d * .5] : [])].map(t => +t.toFixed(3)); };
  /** Per material name: the values of the material itself, and the fields that a mesh sets for itself. Those win in the shader, so an edit of the material cannot show there. */
  const mats = s => { const o = {}, add = (L, x) => { if (!L.some(y => JSON.stringify(y) === JSON.stringify(x))) L.push(x); }; for (const n of s.nodes) if (n.mat) { const v = {}, L = o[n.mat.name] ||= { base: [], own: {} }; for (const f in PLACE) { const [u, i] = PLACE[f], x = plain(n.mat.base[u]); v[f] = i === undefined ? x : x[i]; if (n.u[u] !== undefined) { const y = plain(n.u[u]); add(L.own[f] ||= [], i === undefined ? y : y[i]); } } add(L.base, v); } return o; };
  const jobs = {
    /** Film frames in the order asked for, or every moment of every shot. The first one is the first picture this browser ever draws. last: play all, keep only the last. */
    async frames() { await start(); const T = a.times || film.shots.filter(mine).flatMap(moments); for (let i = 0; i < T.length; i++) { await film.prepare(T[i]); film.renderAt(T[i], how(T[i])); if (!a.last || i === T.length - 1) pics.push([T[i], grab()]); if (i % 8 === 7) console.log(`${i + 1} pictures`); } },   // the line is a sign of life for a slow computer
    /** One picture of every scene from its own wide camera, with nothing but its own default parameters. */
    async stills() { await full(); for (const k of Object.keys(film.scenes).sort()) { const s = film.scenes[k], c = s.cams.wide; E.render({ ...how(2), t: 2, layersAt: t => { s.update(t, {}); return [{ scene: s, params: {}, camera: typeof c === 'function' ? c(t, s.live) : c }]; } }); pics.push([k, grab()]); } },
    /** Everything that can be edited, with the value it has without edits. */
    async survey() {
      const { C } = await pal(), { HANDOFF } = await import('../film/timing.js'), { NEUTRAL } = await import('../film/camera.js'); await full(); Object.assign(out, { roles: { ...C }, neutral: NEUTRAL, handoff: HANDOFF, fields: Object.keys(PLACE), joins: JOINS, scenes: {} });
      out.shots = film.shots.map(s => ({ id: s.id, start: s.start, end: s.end, type: s.in.type, dur: s.in.dur || 0, moments: moments(s) })); for (const s of film.shots) out.shots.find(x => x.id === s.id).scenes = (await film.loadShot(s.id)).scenes;
      for (const [k, s] of Object.entries(film.scenes)) { s.update(2, {}); out.scenes[k] = { name: s.name, env: table(s.env), params: { ...s.params }, materials: mats(s), anchors: Object.keys(s.anchors) }; }
    },
    /** What is really in memory after a cold start: parameters straight after the build, then light and materials of every layer at every moment. */
    async dump() { await full(); out.params = first; out.moments = []; for (const s of film.shots.filter(mine)) for (const t of moments(s)) for (const l of film.layersAt(t)) { l.scene.update(t, l.params); out.moments.push({ shot: s.id, t, scene: l.scene.name, env: table(l.scene.env), live: table(l.scene.live), own: Object.keys(l.params || {}), materials: mats(l.scene) }); } },
    /** Cameras. Expected: the shot's own camera, then offset() with the values of the file, then lean() and handoff() with the values of the file on top of film/timing.js. */
    async joints() {
      const { offset, lean, handoff } = await import('../film/camera.js'), { HANDOFF } = await import('../film/timing.js'); await full(); const file = await read('/film/tweaks.json'), mod = {}, S = film.shots; for (const s of S) if (mine(s) || S[S.indexOf(s) + 1] && mine(S[S.indexOf(s) + 1])) mod[s.id] = await film.loadShot(s.id);
      const own = (s, t, e) => { const go = () => mod[s.id].layer(t, t - s.start, film.scenes, s), l0 = go(); l0.scene.update(t, l0.params); const l = go(); const n = S[S.indexOf(s) + 1], j = q => q && { ...HANDOFF[q.id], ...e.handoffs?.[q.id] }; return { scene: l.scene, camera: lean(offset(l.camera, e.shots?.[s.id]?.camera), t, { mine: j(s), start: s.start, next: j(n), end: s.end }) }; }, spot = (l, x) => x ? { p: l.scene.anchor(x[0]), r: x[1] } : null;
      const want = (s, t, e) => { const k = S.indexOf(s), q = s.in.dur ? (t - s.start) / s.in.dur : 1; if (!k || q >= 1) return [own(s, t, e).camera]; const J = { melt: EDGE[s.in.type] ?? .006, ...HANDOFF[s.id], ...e.handoffs?.[s.id] }, p = own(S[k - 1], t, e), A = spot(p, J.from), n = own(s, t, e), c = handoff(p.camera, n.camera, q, { A, B: A && spot(n, J.to), join: J, aspect: W / H }); return [c.a, c.b]; };
      const less = (part, id, f) => { const c = structuredClone(file), o = part === 'shots' ? c.shots[id].camera : c.handoffs[id]; delete o[f]; return c; };   // the same file without one value: shows what that value does
      const both = (s, T, part, edits) => [null, ...Object.keys(edits || {})].map(f => { let off = 0, effect = 0; for (const t of T) { const e = want(s, t, file); if (!f) off = Math.max(off, gap(film.layersAt(t).map(l => l.camera), e)); else effect = Math.max(effect, gap(e, want(s, t, less(part, s.id, f)))); } return { id: s.id, f, off, effect }; });
      out.shotRows = []; out.joinRows = []; for (const s of S.filter(mine)) { const [m1, m2, mid] = moments(s); out.shotRows.push(...both(s, [m1, m2], 'shots', file.shots?.[s.id]?.camera)); if (mid) out.joinRows.push(...both(s, [.2, .5, .8].map(q => s.start + q * s.in.dur), 'handoffs', file.handoffs?.[s.id])); }
    },
    /** Which line reads which role, and what it got. */
    async reads() { const { C } = await pal(); await full(); for (const s of film.shots.filter(mine)) for (const t of moments(s)) { for (const l of film.layersAt(t)) l.scene.update(t, l.params); film.overlayAt(t); } out.final = { ...C }; out.reads = [...seen.values()]; },
    /** What the Studio does with a new palette colour while the page stays open (app/core.js): new colours, then each scene file is loaded again and built again. */
    async live() {
      const tw = await import('../film/tweaks.js'); await full(); seen.clear(); Object.assign(tw.TWEAKS.palette, await read('/live.json')); tw.applyPalette();
      for (const k of Object.keys(film.scenes)) film.scenes[k] = tw.applyScene(await (await import(`../film/scenes/${k}.js?v=1`)).default(E, {})); for (const t of a.times) { film.renderAt(t, how(t)); pics.push([t, grab()]); } out.again = [...seen.values()];
    },
    /** Only start the film and see what it says about its edits. */
    async said() { await start(); if (a.build) { await full(); for (const s of film.shots.filter(mine)) { film.layersAt(s.start + .5); film.layersAt(s.end - .5); } } out.used = (await import('../film/tweaks.js')).TWEAKS; },
    /** Values that make no sense, tried on a small stand-in scene: is anything said, does it stop, or does the picture get a number that is none? */
    async wrong() {
      const tw = await import('../film/tweaks.js'); await start(); out.wrong = []; for (const [f, v] of a.values) { const m = E.material({ name: 'm' }), s = E.scene({ name: 'stand-in', nodes: [{ mat: m, u: {} }] }), n = said.length; tw.TWEAKS.scenes['stand-in'] = { materials: { m: { [f]: v } } }; let stop = null; try { tw.applyScene(s); } catch (e) { stop = e.message; } const [u, i] = PLACE[f] || [], x = i === undefined ? m.base[u] : m.base[u][i]; out.wrong.push({ f, v, stop, said: said.slice(n), got: String(x) }); }
    },
  };
  const T0 = performance.now(), list = String(a.do).split(' '); if (list.some(k => k === 'reads' || k === 'live')) seen = watch((await pal()).C);   // before any film file is loaded
  try { for (const k of list) await jobs[k](); } catch (e) { out.error = e.message; out.stack = e.stack; } out.ms = Math.round(performance.now() - T0);
  if (pics.length) { out.pics = pics.map(p => p[0]); await save(a.out + '.bin', new Blob(pics.map(p => p[1]))); } await save(a.out + '.json', new Blob([JSON.stringify(out)]));
};
