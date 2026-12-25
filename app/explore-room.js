// Room 2: explore. Walk the path from body to muscle, slide through six states, compare with healthy, click structures.
import { h, icon, engine, getScene, atlases, gl, over, og, Quality, Refiner, Orbit, pixels, fill, clamp, calm } from './core.js';
import { STATES, STOPS, ABOUT } from './states.js';
import { biologyPanel } from './biology-panel.js';

export function exploreRoom() {
  let stop = STOPS[2], scene = null, atlas = null, state = 0, goal = 0, compare = false, labels = true, speed = calm.matches ? 0 : 1, clock = 2, picked = null, spots = [], q = null, ticket = 0, settled = 0, seen = null, aside = false, failed = false; const still = new Refiner(64);
  const pad = h('div.stage', { style: 'background:none;inset:0;touch-action:none;cursor:grab', tabIndex: 0, role: 'application', 'aria-label': 'Three-dimensional view. Drag or use the arrow keys to turn, plus and minus to zoom, R to reset.' }), orbit = new Orbit(pad, { onclick: () => pick(null) });
  const rail = h('div.rail', { role: 'group', 'aria-label': 'Where to look' }, STOPS.map(s => h('button', { onclick: () => s === stop && !scene ? open(s.id) : location.hash = 'explore/' + s.id }, s.name)));
  const bCmp = h('button.btn', { 'aria-pressed': 'false', onclick: () => setCompare(!compare) }, 'Compare with healthy'), bLab = h('button.btn', { 'aria-pressed': 'true', onclick: () => { labels = !labels; bLab.setAttribute('aria-pressed', labels); layer.classList.toggle('quiet', !labels); for (const s of spots) s.w = 0; } }, 'Labels');
  const bSpeed = h('button.btn', { onclick: () => setSpeed({ 1: .3, .3: 0, 0: 1 }[speed]) }), bHome = h('button.btn', { onclick: () => { orbit.reset(); pick(null); } }, 'Reset view'), bBio = h('button.btn', { 'aria-pressed': 'false', onclick: () => setBio(!bio.on) }, 'Biology'), bAbout = h('button.btn', { 'aria-haspopup': 'dialog', onclick: () => setAbout(true) }, 'About ALS'), tools = h('div.tools', bCmp, bBio, bLab, bSpeed, bHome, bAbout);
  const layer = h('div.spots'), card = h('aside.card', { hidden: true, 'aria-live': 'polite' }), hTop = h('div.half', { hidden: true }, 'Healthy'), hBot = h('div.half', { hidden: true });
  const title = h('h2'), text = h('p'), read = h('dl.read'), range = h('input', { type: 'range', min: 0, max: 5, step: .01, value: 0, 'aria-label': 'State, from healthy to neuron loss', oninput: () => { aside = false; goal = state = +range.value; words(); }, onchange: () => { setState(Math.round(goal)); }, onkeydown: e => { const d = { ArrowRight: 1, ArrowUp: 1, PageUp: 1, ArrowLeft: -1, ArrowDown: -1, PageDown: -1 }[e.key]; if (d) { e.preventDefault(); setState(Math.round(goal) + d); } } }), names = STATES.map((s, i) => h('button', { onclick: () => setState(i) }, s.name));
  const states = h('section.states', { 'aria-label': 'Illustrative states' }, h('div', title, text), read, h('div.scale', range, h('div.names', names)));
  const about = h('section.about', { hidden: true, role: 'dialog', 'aria-label': 'About ALS' }, h('div', h('button.icon.close', { 'aria-label': 'Close', onclick: () => setAbout(false) }, icon('close')), h('h2', 'About ALS, briefly'), h('p.lead', 'This is a showcase of an animation engine, not medical advice and not a study guide. These notes cover what the pictures leave out. If ALS touches your life, a neurologist or a national ALS or MND association can help far better than any animation.'),
    h('dl', ABOUT.map(a => h('div', h('dt', a.q), h('dd', a.a, a.src.length ? h('cite', 'Source: ', a.src.flatMap(([n, u], i) => [i ? ', ' : '', h('a', { href: u, target: '_blank', rel: 'noopener' }, n)])) : null))))));
  const bio = biologyPanel({ onchange: () => still.reset(), onclose: () => setBio(false) });
  const root = h('div', pad, layer, hTop, hBot, rail, tools, card, bio.root, states, about);

  function words() { const i = Math.round(goal), s = STATES[i]; if (title.textContent !== s.title) { title.textContent = s.title; text.textContent = s.text; read.replaceChildren(...[['Contact', s.link], ['Signal', s.signal], ['Motor unit', s.unit]].flatMap(([a, b]) => [h('dt', a), h('dd', b)])); names.forEach((n, k) => k === i ? n.setAttribute('aria-current', 'true') : n.removeAttribute('aria-current')); range.setAttribute('aria-valuetext', s.name); hBot.textContent = s.name; } fill(range); }
  function setState(i) { aside = false; goal = clamp(i, 0, 5); range.value = goal; words(); }
  function setAbout(v) { about.hidden = !v; for (const e of root.children) if (e !== about) e.inert = v; (v ? about.querySelector('.close') : bAbout).focus(); }
  /** The biology panel takes over from the six states, starting where they are, or with its own values if a marker only put it aside. The camera does not move. */
  function setBio(v) { if (v) { pick(null); if (!aside) bio.from(goal); } aside = false; bio.open(v); bBio.setAttribute('aria-pressed', v); states.classList.toggle('away', v); hBot.textContent = v ? 'Your settings' : STATES[Math.round(goal)].name; settled = 0; still.reset(); }
  /** Draw the view again although nothing moves: the single picture through `still`, the two halves of Compare through `settled`. */
  function again() { settled = 0; still.reset(); }
  function setSpeed(v) { speed = v; bSpeed.textContent = { 1: 'Normal speed', .3: 'Slow motion', 0: 'Paused' }[v]; }
  function setCompare(v) { compare = v; bCmp.setAttribute('aria-pressed', v); states.classList.toggle('solid', v); hTop.hidden = hBot.hidden = gl.hidden = !v; gl.hidden = v; if (v && goal === 0) setState(stop.at); og.clearRect(0, 0, over.width, over.height); again(); }
  function pick(i) {
    if (i === null) { const back = card.contains(document.activeElement) && spots[picked]?.b; picked = null; card.hidden = true; for (const s of spots) s.b.setAttribute('aria-pressed', false); if (back) back.focus(); return; }
    picked = i; spots.forEach((s, k) => s.b.setAttribute('aria-pressed', k === i)); if (bio.on) { setBio(false); aside = true; } const s = spots[i].i, p = scene.anchor(s.anchor), show = s.state ?? stop.at;
    const see = h('button.more', { onclick: () => { const kept = aside; setState(Math.round(goal) === show ? 0 : show); aside = kept; pick(i); card.querySelector('.more').focus(); } }, Math.round(goal) === show ? 'Show it healthy' : 'Show this change'); card.replaceChildren(h('button.icon.close', { 'aria-label': 'Close', onclick: () => pick(null) }, icon('close')), h('h2', s.title), h('h3', 'Normally'), h('p', s.normal), h('h3.als', 'In ALS'), h('p', s.als), see); card.hidden = false; orbit.focus(p, s.zoom ?? .5);
  }
  async function open(id) {
    stop = STOPS.find(s => s.id === id) || STOPS[2]; [...rail.children].forEach((b, i) => STOPS[i] === stop ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')); const mine = ++ticket; bio.look(stop.id); layer.replaceChildren(); spots = []; card.hidden = true; picked = null; scene = null; aside = false;
    const tab = rail.querySelector('[aria-current]'); rail.scrollTo({ left: tab.offsetLeft - (rail.clientWidth - tab.offsetWidth) / 2, behavior: calm.matches ? 'auto' : 'smooth' });
    try {
      const sc = await getScene(stop.id, { wanted: () => mine === ticket }); if (mine !== ticket) return; if (failed) { failed = false; title.textContent = ''; words(); } q ||= new Quality(); atlas = atlases[stop.id]; sc.update(clock, params(0)); const c = atlas?.camera || sc.cams.explore || sc.cams.wide || Object.values(sc.cams)[0]; orbit.from(typeof c === 'function' ? c(clock, sc.live) : c); if (calm.matches) orbit.c = structuredClone(orbit.g); scene = sc;
    } catch (e) { console.error(e); if (mine !== ticket) return; if (bio.on) setBio(false); failed = true; text.textContent = e.chip ? e.message : `This part could not be built. Click its name to try again. (${e.message})`; return; }
    spots = (atlas?.info || []).map((i, k) => { const b = h('button.spot', { 'aria-pressed': 'false', onclick: () => pick(picked === k ? null : k) }, h('span', i.title)); layer.append(b); return { i, b }; }); again();
  }
  const params = s => s === 'bio' ? bio.params(atlas, clock) : atlas?.params ? atlas.params(s, clock) : {};

  /** Put each marker on its structure, and drop a label that would sit on another one. */
  function mark(cam, top, height) {
    const used = []; for (const s of spots) {
      let p; try { p = engine().toScreen(cam, scene.anchor(s.i.anchor)); } catch { s.b.hidden = true; continue; } const ok = p.visible && p.x > .01 && p.x < .99 && p.y > .02 && p.y < .98; s.b.hidden = !ok; if (!ok) continue;
      const x = p.x * innerWidth, y = top + p.y * height, left = p.x > .62, w = s.w ||= s.b.offsetWidth; s.b.classList.toggle('left', left); s.b.style.transform = `translate(${(left ? x - w + 9 : x).toFixed(1)}px,${y.toFixed(1)}px)`; const r = left ? [x - w, x, y] : [x, x + w, y], hit = used.some(u => Math.abs(u[2] - r[2]) < 20 && r[0] < u[1] && r[1] > u[0]); s.b.firstChild.style.opacity = hit && !s.b.matches(':hover,:focus-visible,[aria-pressed=true]') ? 0 : 1; if (!hit) used.push(r);
    }
  }
  setSpeed(speed); words();
  return {
    root, title: 'Explore',
    enter(arg) { open(arg || stop.id); setCompare(compare); }, leave() { ticket++; scene = null; gl.hidden = false; og.clearRect(0, 0, over.width, over.height); },
    resize() { again(); for (const s of spots) s.w = 0; },
    key(e) { if (!about.hidden) { if (e.key === 'Escape') { setAbout(false); return true; } return; } if (e.key === 'Escape' && picked !== null) { pick(null); return true; } if (e.key === 'Escape' && bio.on) { setBio(false); return true; } if (e.key === 'b') { setBio(!bio.on); return true; } if (e.key === 'r') { bHome.click(); return true; } if (/^[0-5]$/.test(e.key)) { if (bio.on) bio.from(+e.key); else setState(+e.key); return true; } if (e.key === ' ') { setSpeed(speed ? 0 : 1); return true; } if (e.key === 'c') { setCompare(!compare); return true; } if (e.target === pad || e.target === document.body) return orbit.key(e); },
    frame(ms, dt) {
      if (!scene || !about.hidden) return; clock += dt * speed; orbit.aspect = innerWidth / innerHeight * (compare ? 2.4 : 1); const d = goal - state; state = Math.abs(d) < .004 || calm.matches ? goal : state + d * (1 - Math.exp(-dt * 2.6)); const cam = orbit.step(dt), W = innerWidth, H = innerHeight, half = Math.ceil((H - (compare ? states.offsetHeight : 0)) / 2), E = engine(), live = speed > 0 || orbit.moving || state !== goal; settled = live ? 0 : settled + 1;
      const now = bio.on ? 'bio' : state, name = bio.on ? bio.key : state; if (name !== seen) { seen = name; settled = 0; }
      const shot = (s, o) => ({ t: clock, layersAt: t => [{ scene, params: params(s), camera: cam }], shutter: speed ? 1 / 120 : 0, frame: Math.round(clock * 60), ...o });
      if (!compare) { if (live) { E.resize(...pixels(W, H, q.scale)); q.time(() => E.render(shot(now, { samples: q.samples }))); still.reset(); } else still.draw(`${name} ${clock}`, ...pixels(W, H), shot(now)); mark(cam, 0, H); }
      else { // same camera, same instant, same signal: healthy above, the chosen state below
        const n = live ? Math.max(1, q.samples >> 1) : settled === 2 ? 40 : settled < 2 ? 2 : 0; if (n) { const [w, hh] = pixels(W, half, live ? q.scale : 1); E.resize(w, hh); const [ow, oh] = pixels(W, H); if (over.width !== ow || over.height !== oh) { over.width = ow; over.height = oh; } og.imageSmoothingQuality = 'high'; q.time(() => E.render(shot(0, { samples: n }))); const m = oh * half / H; og.drawImage(gl, 0, 0, ow, m); E.render(shot(now, { samples: n })); og.drawImage(gl, 0, m, ow, m); og.fillStyle = '#fff6ea'; og.fillRect(0, m - 1, ow, 2); } mark(cam, half, half); hTop.style.top = half - 40 + 'px'; hBot.style.top = half + 10 + 'px';
      }
    },
    debug: () => ({ stop: stop.id, state, compare, ms: q?.ms, scale: q?.scale, samples: q?.samples, spots: spots.length, biology: bio.on ? bio.key : null }),
  };
}
