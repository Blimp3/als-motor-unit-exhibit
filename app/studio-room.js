// Room 3: studio. Every parameter, light and material of every scene, live. Saved edits go to film/tweaks.json and reach the film too.
import { h, engine, getScene, getShot, outdate, scenes, Quality, Refiner, Orbit, pixels, fill, say, busy, paint, gl, calm } from './core.js';
import { TWEAKS, PARTS, FILE, FIELDS, PALETTE0, applyScene, applyPalette } from '../film/tweaks.js';
import { NEUTRAL } from '../film/camera.js';
import { SHOTS } from '../film/timing.js';
import { createFilm } from '../film/film.js';
import { C } from '../film/palette.js';
import { rgb } from '../engine/math.js';
import { recorder } from './record.js';
import { WEB, SOURCE, published, use, keep } from './web.js';

const SCENES = { body: 'Whole body', cord: 'Spinal cord', neuron: 'Motor neuron', axon: 'Axon', junction: 'Junction', unit: 'Motor unit' };
const COLOURS = { bgTop: 'Air, top', bgMid: 'Air, middle', bgBot: 'Air, bottom', bgGlow: 'Far glow', fogColor: 'Mist', keyColor: 'Main light', rimAColor: 'Edge light 1', rimBColor: 'Edge light 2', sky: 'From above', ground: 'From below', aoTint: 'Deep shadow' };
const LIGHT = { key: ['Main light', 6], rimA: ['Edge light 1', 6], rimB: ['Edge light 2', 6], ambient: ['Soft light', 2], softbox: ['Reflections', 3], shadow: ['Shadow', 1], ao: ['Contact shade', 1], fogDensity: ['Mist', .4], bgGlowAmt: ['Far glow', 2], shafts: ['Light beams', 3], exposure: ['Brightness', 3], bloom: ['Glow', 2], saturation: ['Colour', 1.8], contrast: ['Contrast', 1.6], vignette: ['Dark corners', 1], chroma: ['Lens fringe', 1.5], grain: ['Film grain', .08] };
/** Camera moves on top of a shot's own camera: [word, from, to]. Neutral values are in film/camera.js. */
const CAM = { yaw: ['Turn', -40, 40], pitch: ['Raise', -30, 30], dolly: ['Closer', .6, 1.8], panX: ['Left, right', -.3, .3], panY: ['Up, down', -.3, .3], fov: ['Lens', -15, 20], roll: ['Tilt', -12, 12], blur: ['Blur behind', 0, 3] };
const MAT = { rough: 1, spec: 2, sss: 1, trans: 1, rim: 2, rimPow: 8, metal: 1, alpha: 1 }, MATC = ['color', 'sssColor', 'rimColor', 'emissive'], WORD = { rough: 'Rough', spec: 'Shine', sss: 'Soft light', trans: 'See-through glow', rim: 'Edge glow', rimPow: 'Edge width', metal: 'Metal', alpha: 'Solid' };
const hex = c => typeof c === 'string' ? c.slice(0, 7) : '#' + [...c].slice(0, 3).map(v => Math.round(255 * Math.min(1, Math.max(0, v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055))).toString(16).padStart(2, '0')).join('');
/** What a scene decides by itself, so that a slider that seems to do nothing is explained. */
const HINT = { junction: ' The muscle fibre only answers (muscleFire) when release and bind are both high enough.' };
/** A sensible slider range from a parameter's name and default. A scene can say better with `ranges: {name:[min,max]}`. */
const span = (k, v, s) => s.ranges?.[k] || (/yaw|turn|angle/i.test(k) ? [-3.142, 3.142] : v < 0 ? [-.2, 1.2] : /flow|phase|time/i.test(k) ? [0, 20] : /^pulse$/i.test(k) ? [-1, 12] : [0, Math.max(1, v * 2)]);

/** A copy of all edits without what says nothing: empty groups, and camera moves at their neutral value. */
function tidy(edits) {
  const c = structuredClone(edits), weed = box => { for (const k in box) if (box[k] && typeof box[k] === 'object' && !Array.isArray(box[k]) && !Object.keys(box[k]).length) delete box[k]; };
  for (const s of Object.values(c.scenes ||= {})) { weed(s?.materials); weed(s); } for (const s of Object.values(c.shots ||= {})) { for (const k in s?.camera) if (s.camera[k] === NEUTRAL[k]) delete s.camera[k]; weed(s); }
  for (const p of PARTS) weed(c[p] ||= {}); return c;
}

/** A question on the Save button cannot be answered in its first moments, in ms. A press that comes sooner only starts the wait again. */
const READ = 800;

// Roles of film/palette.js that no scene draws with, so a field for them would do nothing. tests/cold_boot.py, part lines, names them.
const UNUSED = new Set(['accent', 'cargoBlue', 'cargoGreen', 'cargoPink', 'clumpDark', 'disc', 'microgliaHot', 'skin', 'text']);

export function studioRoom() {
  let cut = null, cutT = 0, film = null; // the shot being edited (null = free camera), its time in the film, and the film itself
  let name = 'neuron', scene = null, params = {}, sweep = {}, clock = 2, speed = calm.matches ? 0 : 1, q = null, ticket = 0, version = 0, posing = false, tempo = [], open = {}; const still = new Refiner(96);
  const pad = h('div.stage', { style: 'background:none;inset:0 372px 0 0;touch-action:none;cursor:grab', tabIndex: 0, role: 'application', 'aria-label': 'Three-dimensional view. Drag or use arrow keys to turn.' }), orbit = new Orbit(pad), desk = h('aside.desk'), root = h('div', pad, desk), sel = h('select', { 'aria-label': 'Scene', onchange: () => location.hash = 'studio/' + sel.value }, Object.entries(SCENES).map(([k, v]) => h('option', { value: k }, v)));
  const T = () => TWEAKS.scenes[name] ||= {}, touch = () => { version++; still.reset(); }, apply = () => { applyScene(scene); touch(); }, sign = (o = TWEAKS) => { const c = tidy(o); return JSON.stringify(PARTS.map(k => c[k])); }, dirty = () => { save.disabled = sign() === saved; if (WEB) remember(); rec.draw(); };
  // ---- Saving. A press of Save keeps a copy of what is on the screen, that copy is written, and then the file is read again. Only what is really in the file counts as saved. ----
  // saved: the picture edits that are in film/tweaks.json. null: this page cannot tell, or somebody else's edits are there. While they differ from the screen, Save can be pressed.
  // known: texts of the file that this page read when it opened or wrote itself. Any other text is somebody else's work, a note too, and is only replaced after a question. asked: the text that the question on the screen is about.
  let saved = null, asked, askedAt = 0, waiting = null, line = Promise.resolve(); const known = new Set(), save = h('button.btn.main', { disabled: true, onclick: store }, WEB ? 'Download my changes' : 'Save to film'), warn = h('p.note.bad', { role: 'alert', hidden: true }), rec = recorder({ desk, cut: () => cut, unsaved: () => !save.disabled, save: () => save.click() });
  // ---- On a website (app/web.js) there is no file to write to. Every change is remembered in this browser at once, the button above hands out the file, and one more goes back to the film as it came. ----
  let held, safe = true; const words = h('p.note'), fresh = h('button.btn', { onclick: () => confirm('Remove all your changes?') && restore() }, 'Back to the original film'), give = body => h('a', { href: URL.createObjectURL(new Blob([body], { type: 'application/json' })), download: 'tweaks.json' }).click();
  /** Only a real change is written, so a second tab that is merely opened does not wipe what the first one remembers. */
  function remember() {
    const now = sign(), none = fresh.disabled = save.disabled; if (now !== held) { if (held !== undefined) safe = keep(none ? null : tidy(TWEAKS)); held = now; }
    words.textContent = none ? 'Change what you like: it stays in this browser and nobody else sees it.' : `Your changes ${safe ? 'stay in this browser' : 'are gone when you close this page, because this browser remembers nothing'}. Explore and "Play the film live" show them too. For your own copy of Soma, put the downloaded tweaks.json into its film folder.`;
  }
  function restore() { const old = JSON.stringify(TWEAKS.palette); use(published); for (const s of Object.values(scenes)) applyScene(s); if (JSON.stringify(TWEAKS.palette) !== old) repaint(); else { build(true); touch(); } }
  /** One thing after the other: a look at the file never meets a save that is on its way. */
  const inLine = work => { line = line.then(work).catch(e => console.error(e)); };
  /** A press of Save. If one is still on its way, the newest press waits for it. over: the question that this press answers with yes. */
  function store() {
    if (asked !== undefined && performance.now() - askedAt < READ) { askedAt = performance.now(); return; }   // the second half of a double click, or a key held down: nobody has read the question yet
    const edits = tidy(TWEAKS); edits.meta = { ...edits.meta, savedAt: new Date().toISOString() }; if (WEB) { give(JSON.stringify(edits, null, 1)); return say('Downloaded as tweaks.json'); } waiting = { sign: sign(), body: JSON.stringify(edits, null, 1), over: asked };
    inLine(() => { const job = waiting; waiting = null; return job && write(job); });
  }
  /** What is in the file now. text: null if there is no file. bytes: the same as it lies on the disk. mine: this page knows that text. was: its SHA-256, the way the server counts it, empty where the browser has none.
   *  Up to four tries in a second, because a busy server turns a request away, and a file that another program holds for a moment looks like a missing one. */
  async function readFile(tries = 4) {
    try {
      const r = await fetch('film/tweaks.json', { cache: 'no-store', signal: AbortSignal.timeout(10000) }); if (!r.ok && (r.status !== 404 || tries > 1 && !known.has(null))) throw new Error('The server answered ' + r.status + '.');
      const bytes = r.ok ? await r.arrayBuffer() : null, text = bytes && new TextDecoder().decode(bytes), mine = known.has(text); saved = mine ? sign(text === null ? {} : JSON.parse(text)) : null; dirty();
      return { text, bytes, mine, was: !bytes ? 'none' : crypto.subtle ? [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('') : '' };
    } catch (e) { if (tries > 1) { await new Promise(go => setTimeout(go, 300)); return readFile(tries - 1); } saved = null; dirty(); throw new Error(`film/tweaks.json could not be read. (${e.message})`); }
  }
  /** no: why nothing was written, else empty. lost: that is only a guess, because there was no answer. was: the file we believe is there. If it is another one by now, the server writes nothing and answers 409. An older server ignores `was`. */
  async function post(path, body, was) {
    try { const r = await fetch('__save?path=' + path + (was ? '&was=' + was : ''), { method: 'POST', body, signal: AbortSignal.timeout(20000) }); return { no: r.ok || r.status === 409 ? '' : (await r.json().catch(() => ({}))).why || `The server answered ${r.status}.` }; }
    catch { return { no: 'The server does not answer.', lost: true }; }
  }
  /** Look, write, look again. At most two tries, then the edits are downloaded. A lost answer, a wrong one and an older server need no rules of their own, because the file decides. */
  async function write(job) {
    let said = null, blind = false, why = ''; const slow = setTimeout(() => say('Still saving'), 1500);
    try {
      for (let k = 0; ; k++) {
        const file = await readFile(); blind = false; if (saved === job.sign) return done(file.text);
        if (!file.mine && file.text !== job.over) { if (!waiting) ask(file.text); return; }
        if (k === 2 || said?.no && !said.lost) { why = said.no || 'The file did not change.'; break; }
        if (!file.mine && file.text !== null) { const kept = await post(`out/tweaks-before-${Date.now()}.json`, file.bytes); if (kept.no) throw new Error('The old file could not be kept in the out folder. ' + kept.no); }
        known.add(job.body); blind = true; said = await post('film/tweaks.json', job.body, file.was);
      }
    } catch (e) { why = e.message; } finally { clearTimeout(slow); }
    if (!waiting) failed(job, why, blind);                                            // a newer press has all of these edits too, so it goes on in their place
  }
  const show = text => { warn.textContent = text; warn.hidden = !text; }, strange = text => {
    if (text === null) return 'film/tweaks.json is gone. It was there when this page opened.'; try { JSON.parse(text); } catch (e) { return `film/tweaks.json could not be read, so its edits are not used. (${e.message})`; }
    return known.has(undefined) ? 'This page could not read all of film/tweaks.json when it opened, and a save would lose the rest. Reload the page to try again.' : 'film/tweaks.json is not the file this page read when it opened. Reload the page to use its edits.';
  };
  function done(text) { known.clear(); known.add(text); asked = undefined; save.textContent = 'Save to film'; show(''); say(save.disabled ? 'Saved. "Play the film live" shows it.' : 'Saved as it was when you pressed Save. Later edits are not saved yet.'); }
  function ask(text) { asked = text; askedAt = performance.now(); save.textContent = 'Save anyway'; save.before(warn); show(strange(text) + ' Your edits are not saved yet. Save anyway ' + (text === null ? 'makes the file again.' : 'replaces the file and keeps the old one in the out folder.')); }
  /** blind: the edits were sent, but after that nobody could look. Save stays available in any case, until the page knows more. */
  function failed(job, why, blind) {
    give(job.body); saved = null; dirty(); say(blind ? 'Perhaps not saved' : 'Not saved to the film'); save.before(warn);
    show(`${blind ? 'It is not certain that this was saved.' : 'Not saved to the film.'} ${why} Your edits, as they were when you pressed Save, were downloaded as tweaks.json.${sign() === job.sign ? '' : ' What you changed after that is not in it.'} Put that file in the film folder, or press the button to try again.`);
  }
  /** When the Studio opens: is the file still the one this page knows? */
  async function notice() { let why = ''; try { const file = await readFile(); if (!file.mine) why = strange(file.text); } catch (e) { why = e.message; } if (asked === undefined) show(why); }
  const row = (label, v, [lo, hi], on, { edited = () => false, reset = null, sweeps = null } = {}) => {
    const out = h('output', fmt(v)), r = h('input', { type: 'range', min: lo, max: hi, step: (hi - lo) / 400, value: v, 'aria-label': label, oninput: () => { on(+r.value); set(+r.value); wave?.setAttribute('aria-pressed', false); } }), set = x => { out.textContent = fmt(x); r.value = x; fill(r); e.classList.toggle('edit', edited()); };
    const wave = sweeps && h('button', { title: 'Sweep back and forth', 'aria-label': 'Sweep ' + label, 'aria-pressed': String(sweeps.on()), onclick: () => wave.setAttribute('aria-pressed', sweeps.flip()) }, '~'), back = reset && h('button', { title: 'Back to the original', 'aria-label': 'Reset ' + label, onclick: () => { wave?.setAttribute('aria-pressed', false); set(reset()); } }, '↺');
    const e = h('div.f' + (wave && back ? '.two' : ''), h('label', { title: label }, label), r, out, wave, back, !wave && !back ? h('span') : null); set(v); e.set = set; return e;
  };
  const fmt = v => Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2), colour = (label, v, on, edited, reset) => { const i = h('input', { type: 'color', value: hex(v), 'aria-label': label }), e = h('label', { title: label + (reset ? '. Double-click to reset' : '') }, i, label); const mark = () => e.classList.toggle('edit', edited()); i.oninput = () => { on(i.value, false); mark(); }; i.onchange = () => { on(i.value, true); mark(); }; e.ondblclick = () => { i.value = hex(reset()); mark(); }; mark(); return e; };
  const fold = (title, first, ...kids) => h('details', { open: open[title] ?? first }, h('summary', title), h('div', kids));
  const pace = v => { speed = v; for (const [x, b] of tempo) b.setAttribute('aria-pressed', x === v); };
  let rows = {};
  /** Show one shot exactly as the film draws it, at a chosen moment, with its camera open for small changes. */
  async function choose(id) {
    cut = null; if (!id) { area(); build(); return touch(); } const mine = ++ticket, s = SHOTS.find(x => x.id === id); busy('Loading the shot', .4); await paint();
    try { film ||= await createFilm(engine(), { overlay: false, scenes }); const m = await shots(s, () => mine === ticket); if (!m) return; if (m.scenes[0] !== name || scene !== scenes[name]) { await room.enter(m.scenes[0], true); if (!scene) return; history.replaceState(null, '', '#studio/' + name); } }
    catch (e) { console.error(e); say('This shot is not ready yet'); return scene && build(); } finally { busy(); } cut = s; cutT = s.start + s.dur / 2; area(); build(); touch();
  }
  /** A shot and the one before it, which is still on screen while they change over. Null: the person has gone on to something else. */
  async function shots(s, wanted) { let m = null; for (const x of SHOTS.slice(Math.max(0, SHOTS.indexOf(s) - 1), SHOTS.indexOf(s) + 1)) if (!(m = await getShot(film, x.id, { wanted }))) return null; return wanted() ? m : null; }
  function shotFold() {
    const pickShot = h('select', { 'aria-label': 'Shot of the film', onchange: () => choose(pickShot.value) }, h('option', { value: '' }, 'Free camera'), SHOTS.map(s => h('option', { value: s.id }, s.title))); pickShot.value = cut?.id || ''; if (!cut) return fold('A shot of the film', false, pickShot, h('p.note', 'Choose a shot to see it as the film draws it and to adjust its camera.'));
    const E = () => ((TWEAKS.shots[cut.id] ||= {}).camera ||= {}), has = k => { const c = TWEAKS.shots[cut.id]?.camera; return !!c && k in c && c[k] !== NEUTRAL[k]; }, J = () => TWEAKS.handoffs[cut.id] ||= {}, own = cut.in.type === 'iris' ? .014 : .006;
    return fold('A shot of the film', true, pickShot, rows._time = row('Moment', cutT, [cut.start, cut.end - .02], x => { cutT = x; pace(0); touch(); }), Object.entries(CAM).map(([k, [w, lo, hi]]) => row(w, E()[k] ?? NEUTRAL[k], [lo, hi], x => { E()[k] = x; touch(); dirty(); }, { edited: () => has(k), reset: () => { delete E()[k]; touch(); dirty(); return NEUTRAL[k]; } })),
      cut.in.dur ? row('Soft change %', (J().melt ?? own) * 100, [0, 4], x => { J().melt = x / 100; touch(); dirty(); }, { edited: () => 'melt' in (TWEAKS.handoffs[cut.id] || {}), reset: () => { delete J().melt; touch(); dirty(); return own * 100; } }) : null, h('p.note', 'Soft change is how much the surroundings melt while this shot takes over from the one before. Move Moment to the start to see it.'));
  }
  /** same: the controls are made again for the same view, so folds, scroll and focus stay where they are. */
  function build(same = false) {
    const spot = [...desk.querySelectorAll('summary,input,select,button')].indexOf(document.activeElement), top = desk.scrollTop; open = same ? Object.fromEntries([...desk.querySelectorAll('details')].map(d => [d.firstChild.textContent, d.open])) : {}; if (!same && asked !== undefined) { asked = undefined; save.textContent = 'Save to film'; inLine(notice); }
    const P = scene._plain, mats = [...new Map([...P.mats.keys()].map(m => [m.name, m])).values()]; rows = {};
    const setEnv = (k, v) => { (T().env ||= {})[k] = v; apply(); dirty(); }, unEnv = k => { if (T().env) delete T().env[k]; apply(); dirty(); scene.update(clock, params); return scene.env[k]; }, isEnv = k => !!T().env && k in T().env;
    const setMat = (m, f, v) => { ((T().materials ||= {})[m.name] ||= {})[f] = v; apply(); dirty(); }, unMat = (m, f) => { if (T().materials?.[m.name]) delete T().materials[m.name][f]; apply(); dirty(); const [u, i] = FIELDS[f]; return i === undefined ? m.base[u] : m.base[u][i]; }, isMat = (m, f) => !!T().materials?.[m.name] && f in T().materials[m.name], val = (m, f) => { const [u, i] = FIELDS[f]; return i === undefined ? m.base[u] : m.base[u][i]; };
    scene.update(clock, params);
    desk.replaceChildren(...[h('div', { style: 'padding:8px 0 12px' }, sel, warn), cut ? null : h('div.chips', { style: 'padding-bottom:12px' }, Object.keys(scene.cams).map(c => h('button', { onclick: () => look(c) }, c))),
      h('div.chips', { style: 'padding-bottom:12px' }, (tempo = [['Play', 1], ['Slow', .25], ['Hold', 0]].map(([w, v]) => [v, h('button', { 'aria-pressed': speed === v, onclick: () => pace(v) }, w)])).map(x => x[1])),
      shotFold(),
      fold('Light and air', true, h('div.colours', Object.entries(COLOURS).map(([k, w]) => colour(w, scene.env[k], v => setEnv(k, v), () => isEnv(k), () => unEnv(k)))), Object.entries(LIGHT).map(([k, [w, hi]]) => typeof scene.env[k] !== 'number' ? null : row(w, scene.env[k], [0, hi], v => setEnv(k, v), { edited: () => isEnv(k), reset: () => unEnv(k) }))),
      cut ? null : fold('What happens', false, Object.entries(scene.params).map(([k, v]) => typeof v !== 'number' ? null : rows[k] = row(k, params[k] ?? v, span(k, v, scene), x => { params[k] = x; delete sweep[k]; touch(); }, { sweeps: { on: () => k in sweep, flip: () => { if (sweep[k]) { delete sweep[k]; return false; } sweep[k] = span(k, v, scene); return true; } }, reset: () => { params[k] = v; delete sweep[k]; touch(); return v; } })), h('p.note', 'These drive the story. A shot sets them over time in film/shots.' + (HINT[name] || ''))),
      fold('Materials', false, mats.map(m => fold(m.name, false, h('div.colours', MATC.map(f => colour({ color: 'Colour', sssColor: 'Inner glow', rimColor: 'Edge', emissive: 'Light' }[f], val(m, f), v => setMat(m, f, v), () => isMat(m, f), () => unMat(m, f)))), Object.entries(MAT).map(([f, hi]) => row(WORD[f], val(m, f), [0, hi], v => setMat(m, f, v), { edited: () => isMat(m, f), reset: () => unMat(m, f) }))))),
      fold('Palette of the film', false, h('div.colours', Object.keys(PALETTE0).filter(k => !UNUSED.has(k)).map(k => colour(k, C[k], (v, done) => { TWEAKS.palette[k] = v; if (done) repaint(); }, () => k in TWEAKS.palette, () => { delete TWEAKS.palette[k]; repaint(); return PALETTE0[k]; }))), h('p.note', 'One colour per role, used in every scene. Changing one rebuilds the scene you see; the others rebuild when you open them. Some parts, such as the skin of the motor neuron and the muscle fibres, have a colour of their own in film/scenes, so a colour here or under Materials does not reach them.')),
      h('div.do', WEB && words, save, WEB && fresh, rec.button, rec.panel, h('button.btn', { onclick: () => { delete TWEAKS.scenes[name]; if (cut) { delete TWEAKS.shots[cut.id]; delete TWEAKS.handoffs[cut.id]; } apply(); dirty(); build(true); } }, cut ? 'Undo scene and shot edits' : 'Undo scene edits'), h('a.btn', { href: '#film/live', title: 'The whole film with your changes, drawn while you watch. The finished video stays as it is.' }, 'Play the film live'), h('button.btn', { onclick: picture }, 'Save picture'), h('button.btn', { onclick: () => navigator.clipboard.writeText(JSON.stringify(Object.fromEntries(Object.entries(params).map(([k, v]) => [k, +v.toFixed(3)])))).then(() => say('Copied')) }, 'Copy parameters')),
      fold('Render the film', false, WEB && h('p.note', 'This needs Soma on your own computer. ', SOURCE && h('a', { href: SOURCE, target: '_blank', rel: 'noopener' }, 'Get it here')), h('p.note', 'The finished video keeps its look until the film is drawn again. This draws every frame at full quality and adds the sound. Run it in the project folder:'), h('pre', 'python tools/soma.py film --out media/the-message.mp4'), h('p.note', 'The words and the times of the film are in film/timing.js.'))].filter(Boolean));
    if (same) { desk.scrollTop = top; if (spot >= 0) desk.querySelectorAll('summary,input,select,button')[spot]?.focus({ preventScroll: true }); } dirty();
  }
  async function repaint() {
    applyPalette(); outdate(); dirty(); const wanted = (mine => () => mine === ticket)(ticket);
    try { const s = await getScene(name, { wanted }); if (!s || !wanted()) return; scene = s; if (cut && !await shots(cut, wanted)) return; build(true); touch(); } catch (e) { console.error(e); say('The new colour could not be shown: ' + e.message); }
  }
  function look(c) { const v = scene.cams[c]; orbit.from(typeof v === 'function' ? v(clock, scene.live) : v, false); }
  /** At most as many pixels as a 4K picture, whatever the shape of the window. The view holds still while it is drawn. */
  async function picture() {
    if (posing) return; posing = true; const mine = ticket, E = engine(), r = pad.getBoundingClientRect(), k = Math.min(3840 / r.width, Math.sqrt(3840 * 2160 / (r.width * r.height))), what = shot();
    try {
      busy('Drawing a sharp picture'); await paint(); E.resize(Math.round(r.width * k), Math.round(r.height * k)); for (let n = 0; n < 64; n += 8) { if (mine !== ticket) return; E.render({ ...what, samples: 8, keep: n, of: 64 }); busy('Drawing a sharp picture', (n + 8) / 64); await paint(); }
      if (mine !== ticket) return; E.render({ ...what, samples: 1, keep: 64, of: 65 }); const b = await new Promise(f => gl.toBlob(f, 'image/png')); if (b) h('a', { href: URL.createObjectURL(b), download: `soma-${name}.png` }).click();
    } finally { posing = false; busy(); touch(); }
  }
  const shot = () => cut ? { t: cutT, layersAt: film.layersAt, frame: Math.round(cutT * 60) } : ({ t: clock, layersAt: () => [{ scene, params, camera: orbit.camera() }], frame: Math.round(clock * 60) });
  const area = () => { const m = innerWidth <= 820, w = m ? innerWidth : innerWidth - 372, hh = m ? innerHeight * .54 : innerHeight; const fw = cut ? Math.min(w, hh * 16 / 9) : w, fh = cut ? fw * 9 / 16 : hh; for (const e of [pad, gl]) { e.style.width = fw + 'px'; e.style.height = fh + 'px'; e.style.left = (w - fw) / 2 + 'px'; e.style.top = (hh - fh) / 2 + 'px'; } pad.style.right = pad.style.bottom = 'auto'; orbit.aspect = fw / fh; return [fw, fh]; };
  const room = {
    root, title: 'Studio',
    async enter(arg, keep = false) { const mine = ++ticket; if (!keep) cut = null; name = SCENES[arg] ? arg : name; sel.value = name; area(); desk.replaceChildren(h('div', { style: 'padding:8px 0 12px' }, sel)); scene = null; let s; try { s = await getScene(name, { wanted: () => mine === ticket }); } catch (e) { console.error(e); if (mine === ticket) desk.append(h('p.note', 'This scene could not be built: ' + e.message), h('div.do', h('button.btn', { onclick: () => room.enter(name) }, 'Try again'))); return; } if (mine !== ticket) return; if (!known.size) { known.add(FILE.text); saved = sign(WEB ? published : TWEAKS); } WEB || inLine(notice); rec.look(); q ||= new Quality(); params = { ...s.params }; sweep = {}; s.update(clock, params); const c = s.cams.wide || Object.values(s.cams)[0]; orbit.from(typeof c === 'function' ? c(clock, s.live) : c); scene = s; if (!keep) build(); touch(); },
    leave() { ticket++; scene = null; gl.removeAttribute('style'); }, resize() { area(); still.reset(); }, key(e) { if (e.key === ' ') { pace(speed ? 0 : 1); return true; } if (e.target === pad || e.target === document.body) return orbit.key(e); },
    frame(ms, dt) {
      if (!scene || posing) return; clock += dt * speed; if (cut && speed) { cutT += dt * speed; if (cutT > cut.end - .02) cutT = cut.start; rows._time?.set(cutT); } for (const k in sweep) { const [a, b] = sweep[k], u = .5 - .5 * Math.cos(ms / 1000 * .9); params[k] = a + (b - a) * u; rows[k]?.set(params[k]); } orbit.step(dt); const [w, hh] = area(), E = engine();
      if (speed || (orbit.moving && !cut) || Object.keys(sweep).length) { E.resize(...pixels(w, hh, q.scale)); q.time(() => E.render({ ...shot(), samples: q.samples, shutter: speed / 120 })); still.reset(); } else still.draw(`${version} ${cut ? cut.id + cutT : clock}`, ...pixels(w, hh), shot());
    },
    debug: () => ({ name, cut: cut?.id, cutT, ms: q?.ms, scale: q?.scale, samples: q?.samples }),
  };
  return room;
}
