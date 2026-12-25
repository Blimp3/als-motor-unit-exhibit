// Pictures and checks for the typeface and the overlay. Writes PNGs to out/type/.
//   python tools/soma.py script tests/type.js --args "view=specimen"
// Views: specimen words text weights reveal edges (typeface) · cards captions labels frame breaks check film read (overlay). No view = all of them.
// "read" checks that everybody can read the film, wide and upright: every label is whole, inside the picture, on no other text and with its ring in sight for at least 1.5 s
// without a break, and there are never four texts at once. It also tells, without failing, which names have many words for their time ("quick") and which race through the picture ("in a hurry"). Run it after moving a camera, a label or a note. It builds the real scenes, so it takes a minute or two. In parts:
//   python tools/soma.py script tests/type.js --args "view=read only=neuron,axon"          size=1080x1920: one shape only · all=1: list every label, not only the bad ones
//   Four parts that build each world once: only=body,path,hand,return · cord,neuron,stress · axon,transport,junction,withdraw · unit,rescue,loss
// "film" walks the same way, but only tells what looks odd (names that swap places, move fast or have no room). It never fails.
// "breaks" lists the captions with their line breaks and checks them: no line ends in the middle of a sentence that began inside it, with a small word, or after the first word or two of a sentence if there is a better place.
import { rng } from '../engine/math.js';

/** Seconds a label must be complete on screen. */
const READ = 1.5;
/** A name that moves further than this in one of 30 pictures a second (in 1/1080 of the short side) is hard to read, though it is complete: more than one picture width a second. */
const FAST = 40;
const paint = (w, h) => { const c = new OffscreenCanvas(w, h); return [c, c.getContext('2d', { willReadFrequently: true })]; };   // software canvas: far better antialiasing than the GPU one
/** A loud, photo-like background: the worst case for legibility. */
function wild(g, W, H, seed = 1) {
  const r = rng(seed), col = ['#ff7a3d', '#ffd166', '#17c3b2', '#5b6cff', '#ff4f8b', '#fff3d6', '#2b1055', '#9be564', '#0b132b', '#ff9ecb']; const k = Math.min(W, H) / 1080;
  const bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, col[seed % 10]); bg.addColorStop(.5, col[(seed + 4) % 10]); bg.addColorStop(1, col[(seed + 7) % 10]); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) { const x = r() * W, y = r() * H, R = (60 + r() * 260) * k, a = g.createRadialGradient(x - R * .3, y - R * .3, 0, x, y, R), c = r.pick(col); a.addColorStop(0, '#fffa'); a.addColorStop(.25, c + 'dd'); a.addColorStop(1, c + '00'); g.fillStyle = a; g.fillRect(x - R, y - R, 2 * R, 2 * R); }
}

const VIEWS = {
  /** Every letter, large, on its metric lines, with the skeleton shown. args.chars to choose, args.weight, args.size. */
  async specimen({ T, args, png }) {
    const S = args.size || 220, chars = [...(args.chars || T.CHARS.filter(c => c !== ' ').join(''))], cols = args.cols || 10, cw = S * 1.0, ch = S * 1.3, [c, g] = paint(cw * cols, ch * Math.ceil(chars.length / cols)); g.fillStyle = '#10162b'; g.fillRect(0, 0, c.width, c.height);
    chars.forEach((q, i) => {
      const x = (i % cols) * cw, y = Math.floor(i / cols) * ch + S * .95, w = T.measureText(q, { size: S, weight: args.weight || 400, optical: 44 }).width, x0 = x + (cw - w) / 2;
      g.lineWidth = 1; for (const [v, a] of [[0, .5], [T.METRICS.xHeight, .28], [T.METRICS.cap, .28], [T.METRICS.ascender, .12], [T.METRICS.descender, .12]]) { g.strokeStyle = `rgba(120,200,255,${a})`; g.beginPath(); g.moveTo(x + 4, y - v * S / 1000); g.lineTo(x + cw - 4, y - v * S / 1000); g.stroke(); }
      g.strokeStyle = 'rgba(255,120,160,.35)'; g.beginPath(); g.moveTo(x0, y - S * .7); g.lineTo(x0, y); g.moveTo(x0 + w, y - S * .7); g.lineTo(x0 + w, y); g.stroke();
      T.drawText(g, q, x0, y, { size: S, weight: args.weight || 400, optical: 44, color: '#fff' });
    });
    await png(c, args.out || 'specimen');
  },
  /** Test words that expose spacing and kerning. */
  async words({ T, args, png }) {
    const L = args.lines || ['The Message', 'When the message breaks', 'Made with Soma', 'Hamburgefontsiv', 'nnonoonn HHOHOOHH', 'minimum millimetre illness', 'AVATAR Type Wave You LTY', 'TDP-43 ALS 2,358,069.71', 'Upper motor neuron', 'Lower motor neuron', 'acetylcholine · axon', 'gyrosphaks & jazz quivex'], S = args.size || 110, [c, g] = paint(1500, S * 1.45 * L.length + 40); g.fillStyle = '#f4efe6'; g.fillRect(0, 0, c.width, c.height);
    L.forEach((s, i) => T.drawText(g, s, 40, S * 1.45 * (i + .75) + 20, { size: S, weight: args.weight || 400, color: '#161a2e' })); await png(c, args.out || 'words');
  },
  /** Running text at caption and label sizes. */
  async text({ T, args, png }) {
    const { LINES } = await import('../film/timing.js'), [c, g] = paint(1500, 1500); g.fillStyle = '#131a33'; g.fillRect(0, 0, 750, 1500); g.fillStyle = '#f4efe6'; g.fillRect(750, 0, 750, 1500);
    for (const [x, col] of [[30, '#fff'], [780, '#1a1f36']]) { let y = 50; for (const [z, w] of [[14, 500], [18, 500], [22, 450], [26, 500], [32, 500], [38, 500], [48, 400]]) { const t = LINES[(z >> 1) % 20].text + ' ' + LINES[(z >> 1) % 20 + 0 === 12 ? 1 : 12].text; for (const s of T.wrapText(t, 690, { size: z, weight: w })) { T.drawText(g, s, x, y, { size: z, weight: w, color: col }); y += z * 1.36; } y += z * .9; } }
    await png(c, args.out || 'text');
  },
  async weights({ T, args, png }) {
    const [c, g] = paint(1500, 1160); wild(g, 1500, 1160, 3); g.fillStyle = '#0b1026cc'; g.fillRect(0, 0, 1500, 1160);
    [100, 200, 300, 400, 500, 600, 700, 800].forEach((w, i) => { T.drawText(g, 'Soma Sans  Rags & 2358', 40, 130 + i * 135, { size: 112, weight: w }); T.drawText(g, String(w), 1420, 130 + i * 135, { size: 24, weight: 500, align: 'right', color: '#ffd166' }); }); await png(c, args.out || 'weights');
  },
  /** Pixel-level look at antialiasing: GPU canvas (top) against software canvas (bottom), 8x. */
  async edges({ T, png, log }) {
    // Same letters four ways: GPU or software canvas, with the path given in pixels or in 1/16 pixels (finer stroke outlines in Chromium).
    const [c, g] = paint(1600, 1240); g.imageSmoothingEnabled = false;
    [[0, 1], [0, 16], [1, 1], [1, 16]].forEach(([soft, k], i) => { const a = new OffscreenCanvas(200, 155), h = a.getContext('2d', { willReadFrequently: !!soft }); h.fillStyle = '#10162b'; h.fillRect(0, 0, 200, 155); h.scale(k, k); T.drawText(h, 'S2b', 6 / k, 120 / k, { size: 130 / k, weight: 400, optical: 44 }); g.drawImage(a, (i % 2) * 800, (i >> 1) * 620, 796, 616); });
    await png(c, 'edges');
  },
  async reveal({ T, args, png }) {
    const R = [0.03, 0.12, 0.25, 0.4, 0.55, 0.7, 0.85, 0.97, 1], [c, g] = paint(1500, 160 * R.length); g.fillStyle = '#1b1440'; g.fillRect(0, 0, c.width, c.height);
    R.forEach((r, i) => T.drawText(g, 'The Message breaks', 40, 118 + i * 160, { size: 130, weight: 300, reveal: r })); await png(c, args.out || 'reveal');
  },

  // ---- overlay ----------------------------------------------------------------------------------------
  /** Title and end cards at chosen times. args.size, args.at. */
  async cards({ O, args, png }) { await sheet(O, png, args, args.at || [3.3, 3.9, 4.8, 6.75, 103.0, 103.8, 105.9, 108, 197.8, 198.8, 200, 205], 'cards', () => []); },
  /** Captions over a loud background. */
  async captions({ O, args, png }) { await sheet(O, png, args, args.at || [2.45, 3.4, 8, 12, 19, 25, 36, 45, 77, 105, 112, 187], 'captions', () => []); },
  /** Seven labels on moving points, with awkward cases: same height, both sides, at the frame edge, near the captions. */
  async labels({ O, args, png }) { await sheet(O, png, args, args.at || [20.1, 20.3, 20.5, 20.8, 21.3, 22.4, 23.2, 24, 26, 28.1, 28.25, 28.4], 'labels', demo); },
  /** One frame at full size. args.t, args.size. */
  async frame({ O, args, png }) { await sheet(O, png, { cols: 1, ...args }, [args.t ?? 22.5], args.out || 'frame', args.demo === false ? () => [] : demo); },
  /** Through the real renderer: overlay on a lit 3-D scene, to check how the engine blends it. */
  async engine({ O, args, png, Engine }) {
    const { LINES, CUE } = await import('../film/timing.js'), W = 1280, H = 720, cv = new OffscreenCanvas(W, H), E = new Engine(cv, { width: W, height: H }), sc = await (await import('./look.js')).default(E), ov = O.createOverlay({ width: W, height: H }), [c, g] = paint(W, H * 2);
    [args.t ?? 24.6, 5].forEach((t, i) => { E.render({ t, samples: 4, overlay: ov.draw(t, { labels: i ? [] : demo(t), lines: LINES, cue: CUE }), layersAt: () => [{ scene: sc, camera: { eye: [3, 1, 9], at: [0, 0, 0], fov: 38, aperture: .1 } }] }); g.drawImage(cv, 0, i * H); }); await png(c, 'engine');
  },
  /** Caption chunks as text with the real word times, and rules for every place where a line ends. */
  async breaks({ O, T, log }) {
    const lines = await spoken(), end = s => /[.?!]$/.test(s), pause = s => /[.?!,:;]$/.test(s), small = s => /^(an?|the|of|to|in|on|at|by|for|from|with|through|and|or|but|so|that|it|its|their|is|are|\d+)$/i.test(s); let bad = 0; const fail = async m => { bad++; await log('FAIL ' + m); };
    const owns = s => /^(an?|the|this|that|these|its|his|her|their|our|your|my|one|every|no)$/i.test(s), leads = s => /^(and|or|but|so|from|to|in|on|at|by|for|with|through|over|under|into|between|around|along|where|when|which|that|than|because|while|is|are)$/i.test(s);     // a word after which a name is still to come, a word that begins a new part of the sentence
    for (const size of ['1920x1080', '1080x1920']) {
      const [W, H] = size.split('x').map(Number), ov = O.createOverlay({ width: W, height: H }), C = O.STYLE.caption, wide = s => T.measureText(s, { size: H > W ? C.tallSize : C.size, weight: C.weight }).width; await log('--- ' + size);
      for (const l of lines) {
        const w = l.text.split(/\s+/), say = (a, b) => w.slice(a, b).join(' '), all = ov.chunks(l); let n = 0;
        /** What is wrong with a line of the words a to b - 1: [reason, never allowed?], or null. "it" may end a line if a new part of the sentence follows: "feed it / through". */
        const flaw = (a, b) => { const q = w[b - 1]; let s = b - 1; while (s && !end(w[s - 1])) s--; if (b === w.length || end(q)) return null; if (s > a) return ['breaks off a sentence that began inside the line', true]; if (small(q) && !(/^it$/i.test(q) && leads(w[b]))) return ['ends with a small word', true]; if (pause(q)) return null;
          return b - s <= 2 ? ['leaves the first words of a sentence behind', false] : owns(w[b - 2]) && !leads(w[b]) ? ['may cut a name in two', false] : null; };
        for (const [i, c] of all.entries()) {
          const up = Math.min(c.b + .8, all[i + 1] ? all[i + 1].a - .12 : Infinity) - (c.a - .12), A = n, B = A + c.lines.join(' ').split(' ').length; await log(`${l.id} ${c.a.toFixed(1)}-${c.b.toFixed(1)}  ${c.lines.join('  /  ')}`); if (up < 1) await fail(`${size} ${l.id}: "${say(A, B)}" is up for only ${up.toFixed(2)} s`);
          for (const s of c.lines) {
            const a = n; n += s.split(' ').length; if (say(a, n) !== s) await fail(`${size} ${l.id}: "${s}" is not what the narrator says here`); if (wide(s) > ov.captionWidth) await fail(`${size} ${l.id}: "${s}" is too wide`); const f = flaw(a, n); if (!f) continue;
            let better = null; for (let q = A + 1; q < B && !better; q++) if (wide(say(A, q)) <= ov.captionWidth && wide(say(q, B)) <= ov.captionWidth && !flaw(A, q)) better = q;      // a flaw that is only not nice may stay if these words cannot be cut better
            if (f[1] || n === B || better) await fail(`${size} ${l.id}: "${s}" ${f[0]}${better && n < B ? `, better "${say(A, better)} / ${say(better, B)}"` : ''}`);
          }
        }
        if (n !== w.length) await fail(`${size} ${l.id}: ${n} of ${w.length} words are shown`);
      }
    }
    if (bad) throw new Error(`${bad} captions break badly`); await log('PASS breaks');
  },
  /** Numbers: overlaps, safe area, jumps, determinism, speed. */
  async check({ O, log }) {
    const { LINES, CUE } = await import('../film/timing.js'); let bad = 0; const fail = async s => { if (bad++ < 12) await log('FAIL ' + s); };
    for (const size of ['1920x1080', '960x540', '1080x1920']) {
      const [W, H] = size.split('x').map(Number), ov = O.createOverlay({ width: W, height: H }), k = Math.min(W, H) / 1080, hit = (a, b) => Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0); let n = 0, jump = 0, where = '', gap = 1e9;
      for (const [t0, lab] of [[20, demo], [3, t => shift(demo, t, 17)], [102.6, t => shift(demo, t, -82.6)]]) {
        let last = {}; for (let f = 0; f <= 9 * 60; f++) {
          const t = t0 + f / 60, d = ov.debug(t, { labels: lab(t), lines: LINES, cue: CUE }), vis = d.labels.filter(a => a.u > O.LABEL.name[0] + 0.04 && a.v < O.LABEL.leave && a.dip > 0.02), S = d.safe, at = `${size} t=${t.toFixed(2)}`; n++;
          for (const a of vis) {
            if (a.x0 < S.x0 - .5 || a.x1 > S.x1 + .5 || a.y0 < S.y0 - .5 || a.y1 > S.y1 + .5) await fail(`${at} "${a.text}" outside safe area`); if (a.y1 > d.captionTop) await fail(`${at} "${a.text}" over captions`); for (const c of d.cards) if (c.pres > .98 && hit(a, c)) await fail(`${at} "${a.text}" over a card`);
            for (const b of vis) if (a !== b) { if (hit(a, b)) await fail(`${at} "${a.text}" over "${b.text}"`); if (Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0)) gap = Math.min(gap, Math.max(a.y0 - b.y1, b.y0 - a.y1) / k); }
          }
          const now = {}; for (const a of d.labels) { now[a.text] = a; const p = last[a.text]; if (p && a.dip > .05 && p.dip > .05) { const q = Math.hypot(a.x0 - p.x0, a.y0 - p.y0) / k; if (q > jump) { jump = q; where = `${a.text} t=${t.toFixed(2)}`; } } } last = now;
        }
      }
      const px = t => ov.draw(t, { labels: demo(t), lines: LINES, cue: CUE }).getContext('2d').getImageData(0, 0, W, H).data.slice(), a = px(22.5); px(198); px(4); const b = px(22.5); if (a.some((v, i) => v !== b[i])) await fail(size + ' not deterministic');
      let slow = 0, q = 0; const T0 = performance.now(); for (let t = 0; t < 206; t += 1.7) { const s = performance.now(); ov.draw(t, { labels: t > 20 && t < 29 ? demo(t) : [], lines: LINES, cue: CUE }).getContext('2d').getImageData(0, 0, 1, 1); slow = Math.max(slow, performance.now() - s); q++; }
      await log(`${size}: ${n} layouts checked, smallest gap between labels ${gap.toFixed(1)} px, largest step in one frame ${jump.toFixed(1)} px (${where}), draw ${((performance.now() - T0) / q).toFixed(1)} ms average, ${slow.toFixed(1)} ms worst`);
    }
    // Printed words against spoken words: "ALS," is said as three letters, "TDP-43" as five words.
    const say = (s, a, d) => s.split(' ').map((word, i) => ({ word, start: a + i * d, end: a + i * d + d * .9 })), W12 = O.timeWords({ ...LINES.find(l => l.id === 'n12'), words: say(LINES.find(l => l.id === 'n12').say, 100, 1) }), W13 = O.timeWords({ ...LINES.find(l => l.id === 'n13'), words: say(LINES.find(l => l.id === 'n13').say, 100, 1) });
    // Every shown word must cover exactly the spoken words it stands for, whatever the script says: ALS is spoken as 3 words, TDP-43 as 5.
    const off = W => { let j = 100; return W.filter(w => { const n = /^ALS/.test(w.text) ? 3 : /^TDP-43/.test(w.text) ? 5 : 1, bad = Math.abs(w.a - j) > .01 || Math.abs(w.b - (j + n - .1)) > .01; j += n; return bad; }); }; if (!W12.length || !W13.length || off(W12).length || off(W13).length) await fail('word matching ' + JSON.stringify([off(W12), off(W13)]));
    await log(bad ? `${bad} problems` : 'all overlay checks passed');
  },
  /** Time to read, from the pictures as the film draws them. args.only = [shot ids], args.size, args.all. */
  async read(o) { const bad = await walk(o); for (const b of bad) await o.log('FAIL ' + b); if (bad.length) throw new Error(`${bad.length} texts cannot be read in time`); await o.log('PASS read' + (o.args.only ? ' for ' + o.args.only.join(', ') : '')); },
  /** The same walk, but it tells what looks odd instead of judging. */
  async film(o) { await walk({ ...o, odd: true }); },
};

/** The narration with the times at which each word is really spoken. */
async function spoken() { const { LINES } = await import('../film/timing.js'), by = new Map((await (await fetch(new URL('../film/audio/voice.json', import.meta.url))).json()).lines.map(l => [l.id, l])); return LINES.map(l => ({ ...l, words: by.get(l.id)?.words })); }

/** The labels of the film as the film itself places them: its own cameras, with the edits of the Studio, the zoom around a change of scene and the labels of that shape of picture. tests/timescale.js uses it too.
 *  Builds only what `only` needs. labels(upright) = the labels of these shots. at(t, upright) = every label in the picture at t, also of the shot before or after during a change, each with its shot and its point on screen. failed = {shot id: why it could not be loaded}. */
export async function realLabels(E, only = null) {
  const { createFilm, labelsOf } = await import('../film/film.js'), { SHOTS } = await import('../film/timing.js'), film = await createFilm(E, { width: 64, height: 36, overlay: false }), mods = {}, failed = {}, list = SHOTS.filter(s => !only || only.includes(s.id));
  for (const s of list) try {
    const m = mods[s.id] = await film.loadShot(s.id), i = SHOTS.indexOf(s), L = [false, true].flatMap(up => labelsOf(m, up)), near = [i && L.some(l => l.from < s.start + s.in.dur) && SHOTS[i - 1], L.some(l => l.to + .5 >= s.end) && SHOTS[i + 1]]; for (const n of near) if (n) mods[n.id] = await film.loadShot(n.id);      // two worlds share the picture during a change
  } catch (e) { failed[s.id] = e.message; }
  const set = (id, up) => labelsOf(mods[id], up).map(l => ({ ...l, shot: id }));
  return { list, failed, labels: up => list.flatMap(s => mods[s.id] && !failed[s.id] ? set(s.id, up) : []), at(t, up) {
    E.resize(up ? 36 : 64, up ? 64 : 36); const { cur, prev } = film.activeAt(t), Y = film.layersAt(t), out = [];
    for (const [s, l] of Y.length > 1 ? [[prev, Y[0]], [cur, Y[1]]] : [[cur, Y[0]]]) { if (!l || !mods[s.id]) continue; const L = set(s.id, up).filter(x => t >= x.from && t <= x.to + .5); if (!L.length) continue; l.scene.update(t, l.params); for (const x of L) out.push({ ...x, screen: E.toScreen(l.camera, typeof x.anchor === 'function' ? x.anchor(l.scene, t) : Array.isArray(x.anchor) ? x.anchor : l.scene.anchor(x.anchor)) }); } return out;
  } };
}

/** Follow every label picture by picture (30 a second), wide and upright. Returns what cannot be read, as sentences. */
async function walk({ O, args, log, Engine, odd = false }) {
  const FPS = 30, { CUE } = await import('../film/timing.js'), { noteBox } = await import('../film/timescale.js'), lines = await spoken(), film = await realLabels(new Engine(new OffscreenCanvas(64, 36), { width: 64, height: 36 }), args.only), bad = Object.entries(film.failed).map(([id, why]) => `${id}: could not be loaded (${why})`);
  for (const id of args.only || []) if (!film.list.some(s => s.id === id)) bad.push(`${id}: no such shot`); const T0 = performance.now(); let frames = 0;
  const over = (a, b) => Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0);
  for (const size of [args.size || ['1920x1080', '1080x1920']].flat()) {
    const [W, H] = size.split('x').map(Number), up = H > W, k = Math.min(W, H) / 1080, ov = O.createOverlay({ width: W, height: H }), crowd = [], recs = film.labels(up).map(l => ({ l, run: 0, best: 0, slow: 0, calm: 0, a: null, why: new Map(), odd: new Map() })), tell = (r, what, t, where = 'why') => { const q = r[where].get(what) || { n: 0, t }; q.n++; r[where].set(what, q); };
    const alive = new Set(); for (const { l } of recs) for (let f = Math.ceil(l.from * FPS); f <= (l.to + .5) * FPS; f++) alive.add(f); let last = {}, run = null;
    for (const f of [...alive].sort((a, b) => a - b)) {
      const t = f / FPS, L = film.at(t, up), note = noteBox(t, { width: W, height: H }), d = ov.debug(t, { labels: L, lines, cue: CUE, keep: note ? [note] : [] }), now = {}; frames++;
      // every other text on screen, as [what it is, its box]
      const texts = [...(note?.alpha > .1 ? [['the time note', note]] : []), ...d.cards.filter(c => c.ink > .1).map(c => ['a title card', c]), ...(d.caption > .1 ? d.captionLines.map(c => ['the caption', c]) : [])], names = d.labels.filter(a => a.ink > .1);
      for (const r of recs) {
        const { l } = r, due = t >= l.from + O.labelReady(l) - 1e-6 && t <= l.to + 1e-6; if (t < l.from || t > l.to + .5) continue; const a = d.labels.find(a => a.text === l.text && a.from === l.from), R = O.STYLE.label.ring * k, ring = a && { x0: a.ax - R, x1: a.ax + R, y0: a.ay - R, y1: a.ay + R }, others = [...texts, ...names.filter(b => b !== a).map(b => [`"${b.text}"`, b])];
        const why = !a ? (L.some(x => x.text === l.text && x.from === l.from) ? 'its point is outside the picture' : 'its shot is not in the picture') : a.x0 < 0 || a.x1 > W || a.y0 < 0 || a.y1 > H ? 'it leaves the picture' : a.dip < .995 ? 'it fades while two names swap places' : due && a.ink < .995 ? 'its point is at the edge of the picture' : (others.find(([, b]) => over(a, b)) || [])[0]?.replace(/^/, 'it lies on ') || others.filter(([, b]) => over(ring, b)).map(([n]) => `its ring is under ${n}`)[0] || (over(ring, a) ? 'it lies on its own point' : null);
        const key = l.text + l.from, p = last[key], fast = a && p && a.ink > .1 && Math.hypot(a.x0 - p.x0, a.y0 - p.y0) / k > FAST;
        if (due && why) tell(r, why, t); if (!why && a.ink >= .995) { if (r.f !== f - 1) r.run = r.slow = 0; r.f = f; r.run++; r.slow = fast ? 0 : r.slow + 1; r.calm = Math.max(r.calm, r.slow); if (r.run > r.best) { r.best = r.run; r.a = t - (r.run - 1) / FPS; } }
        if (a) { now[key] = a; if (a.over > .5) tell(r, 'no room beside its point, stands above it', t, 'odd'); if (fast) tell(r, 'moves very fast', t, 'odd'); }
      }
      last = now; const four = texts.length && ['the time note', 'a title card', 'the caption'].every(n => texts.some(q => q[0] === n)) && names.length > 0; if (four && !run) crowd.push(run = { a: t, b: t, who: names.map(a => a.text).join(', ') }); else if (four) run.b = t; else run = null;
    }
    const say = m => [...m].map(([w, q]) => `${w} for ${(q.n / FPS).toFixed(2)} s from ${q.t.toFixed(2)}`).join('; '), sec = r => r.best / FPS; recs.sort((a, b) => a.best - b.best); await log(`--- ${size}: ${recs.length} labels`);
    for (const r of recs) {
      const { l } = r, id = `"${l.text}" (${l.shot}, ${l.from.toFixed(2)} to ${l.to.toFixed(2)} s)`, words = `${l.text} ${l.sub || ''}`.trim().split(/\s+/).length, tail = r.why.size ? ': ' + say(r.why) : ''; if (odd) { if (r.odd.size || r.why.size) await log(`  ${id}: ${say(new Map([...r.why, ...r.odd]))}`); continue; }
      if (sec(r) < READ - 1e-6) bad.push(`${size} ${id} can be read for ${sec(r).toFixed(2)} s, needs ${READ}${tail || ': it is not complete for longer'}`); else if (args.all) await log(`  ok ${sec(r).toFixed(2)} s from ${r.a.toFixed(2)}  ${id}${tail}`); else if (r.why.size) await log(`  short of its plan: ${id} can be read for ${sec(r).toFixed(2)} s${tail}`);
      if (sec(r) >= READ && r.calm / FPS < READ - 1e-6) await log(`  in a hurry: ${id} is complete for ${sec(r).toFixed(2)} s, but only for ${(r.calm / FPS).toFixed(2)} s of that it moves slower than one picture width a second`);
      if (sec(r) >= READ && words / sec(r) > 3.2) await log(`  quick: ${id} has ${words} words in ${sec(r).toFixed(2)} s`);
    }
    for (const c of crowd) bad.push(`${size} four texts at once from ${c.a.toFixed(1)} to ${c.b.toFixed(1)} s: caption, card, time note and "${c.who}"`);
  }
  await log(`${frames} pictures measured in ${((performance.now() - T0) / 1000).toFixed(0)} s`); if (!frames && !bad.length && !film.list.some(s => film.failed[s.id])) await log('these shots have no labels'); return bad;
}

/** Labels on points that drift like a slow camera move. Two of them cross in height. */
function demo(t) {
  const w = (a, f) => a * Math.sin(t * f), P = [
    { text: 'Front horn', sub: 'where the lower motor neurons live', side: 'right', from: 20, to: 28, x: .46 + w(.02, .5), y: .40 + w(.03, .7) }, { text: 'Lower motor neuron', side: 'right', from: 21, to: 28, x: .45 + w(.02, .4), y: .43 - w(.05, .6) },
    { text: 'Grey matter', side: 'left', from: 20.4, to: 28, x: .40, y: .52 }, { text: 'Dorsal root', sub: 'signals coming in', side: 'left', from: 22, to: 27.5, x: .43 + w(.03, .5), y: .50 },
    { text: 'Neuromuscular junction', side: 'right', from: 22.5, to: 28, x: .90, y: .74 }, { text: 'Myelin', side: 'left', from: 23, to: 28, x: .06, y: .10 }, { text: 'Axon', sub: 'one fibre, up to a metre long', side: 'right', from: 23.4, to: 28, x: .62, y: .86 - .02 * (t - 23) }];
  return P.filter(p => t >= p.from && t <= p.to + .5).map(({ x, y, ...l }) => ({ ...l, screen: { x, y, z: 5, visible: true } }));
}
const shift = (f, t, d) => f(t + d).map(l => ({ ...l, from: l.from - d, to: l.to - d }));
async function sheet(O, png, args, T, name, labels) {
  const { CUE } = await import('../film/timing.js'), LINES = await spoken(), [W, H] = (args.size || '960x540').split('x').map(Number), ov = O.createOverlay({ width: W, height: H }), cols = args.cols || (H > W ? 6 : 3), z = cols === 1 ? 1 : args.zoom || (H > W ? 1 / 3 : 640 / W);
  const w = Math.round(W * z), h = Math.round(H * z), [c, g] = paint(w * cols, h * Math.ceil(T.length / cols)), [f, q] = paint(W, H); g.imageSmoothingQuality = 'high';
  for (let i = 0; i < T.length; i++) { if (args.bg) { q.fillStyle = args.bg; q.fillRect(0, 0, W, H); } else wild(q, W, H, args.seed || 1 + i % 9); q.drawImage(ov.draw(T[i], { labels: labels(T[i]), lines: LINES, cue: CUE }), 0, 0); g.drawImage(f, (i % cols) * w, Math.floor(i / cols) * h, w, h); }
  await png(c, args.out || name + (args.size ? '-' + args.size : ''));
}

export default async function ({ job, log, save, Engine }) {
  const v = '?v=' + Date.now(), T = await import('../engine/type.js'), O = await import('../engine/overlay.js' + v), args = job.args || {};
  const png = async (c, name) => save(`out/type/${name}.png`, await c.convertToBlob({ type: 'image/png' }));
  for (const name of args.view ? String(args.view).split(',') : Object.keys(VIEWS)) await VIEWS[name]({ T, O, args, png, log, Engine });
}
