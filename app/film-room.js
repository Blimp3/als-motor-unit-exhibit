// Room 1: the film. Play shows the finished video. #film/live is the same film drawn by the engine while you watch, with the edits of the Studio in it; without a video in media/ the room does that too.
import { h, icon, engine, scenes, era, getShot, busy, paint, say, gl, over, og, Quality, Refiner, pixels, fill, clamp } from './core.js';
import { SHOTS, DURATION } from '../film/timing.js';
import { WEB } from './web.js';

/** The moment of the last picture. The final render draws 60 a second, picture k at k / 60 s, so the film goes on for one more picture after this. A player stops at the very end, where there is no picture. */
const lastOf = fps => (Math.round(DURATION * fps) - 1) / fps;

// The first of these that is there. Your own render has the first name; the others are the finished films as they were delivered, the best one first. The 4K film is not among them: many browsers cannot play it. A website has the small one, see app/web.js.
const VIDEO = WEB ? ['media/the-message-phone.mp4'] : ['media/the-message.mp4', 'media/the-message-1080p.mp4', 'media/the-message-1080p-small.mp4', 'media/the-message-phone.mp4', 'out/film.mp4'], AUDIO = ['media/the-message.m4a', 'film/audio/mix.wav'];
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, there = async list => { for (const u of list) try { const r = await fetch(u, { method: 'HEAD' }); if (r.ok) return u; } catch { /* offline or missing */ } return null; };

export function filmRoom() {
  let t = 0, playing = false, mode = 'live', film = null, filming = null, started = false, waiting = false, here = false, ticket = 0, ready = -1, captions = true, base = 0, stamp = 0, q = null, videoUrl = null, audioUrl = null, rate = 60, idle = 0, slept = false; const still = new Refiner(96);
  const video = h('video.stage', { playsInline: true, preload: 'auto', hidden: true, 'aria-label': 'The Message, finished film' }), audio = new Audio(); audio.preload = 'auto';

  const bPlay = h('button.icon', { 'aria-label': 'Play', onclick: () => toggle() }, icon('play')), bMute = h('button.icon', { 'aria-label': 'Mute', onclick: () => mute() }, icon('sound')), vol = h('input', { type: 'range', min: 0, max: 1, step: .01, value: 1, 'aria-label': 'Volume', oninput: () => { level(+vol.value); fill(vol); } });
  fill(vol); const bCap = h('button.icon', { 'aria-label': 'Captions', 'aria-pressed': 'true', onclick: () => { captions = !captions; bCap.setAttribute('aria-pressed', captions); still.reset(); } }, icon('cc')), bFull = h('button.icon', { 'aria-label': 'Full screen', onclick: () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen() }, icon('full'));
  const now = h('span.num'), line = h('span.grow'), toVideo = h('a.btn', { href: '#film', hidden: true }, 'Back to the video'), toEngine = () => h('a.btn', { href: '#studio', title: 'Turn it, change colours, light and shapes, and record' }, 'Open the engine');
  const parts = SHOTS.map(s => { const i = h('i'), e = h('span' + (s.start >= 102 && s.id !== 'return' ? '.als' : ''), i); e.style.flex = s.dur; return { s, i, e }; }), tip = h('div.tip', { hidden: true });
  const track = h('div.track', { role: 'slider', tabIndex: 0, 'aria-label': 'Position in the film', 'aria-valuemin': 0, 'aria-valuemax': DURATION }, parts.map(p => p.e), tip), player = h('div.player.bar', { hidden: true }, track, h('div.row', bPlay, bMute, vol, now, line, toVideo, toEngine(), bCap, bFull));
  const go = h('button.go', { onclick: () => begin() }, icon('play'), 'Play the film'), note = h('small'), about = loud => `How one movement travels from brain to hand, and how ALS breaks the last link. Three and a half minutes${loud ? ', with sound' : ''}.`, lead = h('p', about(true)), start = h('section.start', h('h1', 'The Message'), lead, h('div.ways', go, toEngine()), note);
  const root = h('div', video, start, player);

  const at = e => { const r = track.getBoundingClientRect(); return clamp((e.clientX - r.left) / r.width) * DURATION; };
  let drag = false; track.onpointerdown = e => { drag = true; track.setPointerCapture(e.pointerId); seek(at(e)); }; track.onpointerup = track.onpointercancel = () => drag = false;
  track.onpointermove = e => { const x = at(e), s = SHOTS.findLast(k => x >= k.start); tip.hidden = false; tip.textContent = `${s.title}  ${clock(x)}`; tip.style.left = clamp(x / DURATION, .04, .96) * 100 + '%'; if (drag) seek(x); }; track.onpointerleave = () => tip.hidden = true;

  const box = () => { const W = innerWidth, H = innerHeight, w = Math.min(W, H * 16 / 9), hh = w * 9 / 16; return { x: (W - w) / 2, y: (H - hh) / 2, w, h: hh }; };
  const place = e => { const b = box(); e.style.left = b.x + 'px'; e.style.top = b.y + 'px'; e.style.width = b.w + 'px'; e.style.height = b.h + 'px'; };
  const fps = () => mode === 'video' ? rate : 60, last = () => lastOf(fps());      // Live draws 60 a second, a finished file has its own number
  /** The finished film has two clocks. `shown`: the moment of the picture on the screen, k / rate, as the render drew it. The player's own clock stands somewhere inside that picture, or at the very end.
   *  `aim` sends the player to the middle of the picture at x, because a player that is sent to the seam between two often takes the one before. */
  const number = x => Math.floor(x * rate + .01), shown = () => Math.min(number(video.currentTime) / rate, last()), aim = x => { video.currentTime = (number(x) + .5) / rate; };
  const time = () => mode === 'video' ? shown() : playing ? base + (performance.now() - stamp) / 1000 : t;
  const level = v => { audio.volume = video.volume = v; }; const mute = () => { audio.muted = video.muted = !audio.muted; bMute.replaceChildren(icon(audio.muted ? 'mute' : 'sound')); bMute.setAttribute('aria-label', audio.muted ? 'Unmute' : 'Mute'); };
  const show = () => { bPlay.replaceChildren(icon(playing ? 'pause' : 'play')); bPlay.setAttribute('aria-label', playing ? 'Pause' : 'Play'); };

  const getFilm = () => filming ||= import('../film/film.js').then(m => m.createFilm(engine(), { width: 1280, height: 720, scenes })).then(f => { q = new Quality(); return film = f; }).catch(e => { filming = null; throw e; });
  /** Build every world from code before the first frame, one at a time so the page can report progress. False: the person left. */
  async function load() {
    if (ready === era) return true; const mine = ++ticket, then = era, wanted = () => mine === ticket, near = [...SHOTS].sort((a, b) => Math.abs(a.start - t) - Math.abs(b.start - t)); let n = 0; waiting = true;
    try { busy('Setting the scene'); await getFilm(); for (const s of near) { const k = n++ / near.length; if (!wanted()) return false; busy('Setting the scene', k); await getShot(film, s.id, { k, wanted }); } if (wanted()) ready = then; return wanted(); } finally { if (wanted()) { waiting = false; busy(); } }
  }
  /** One quiet picture behind the title. */
  async function poster() { const mine = ticket; try { await paint(); await getFilm(); if (await getShot(film, 'body', { quiet: true, wanted: () => mine === ticket })) still.reset(); } catch (e) { console.error(e); } }
  async function begin() {
    if (waiting) return; start.hidden = true; if (mode === 'live') try { sound(); if (!await load()) return; } catch (e) { console.error(e); note.textContent = e.chip ? e.message : `The film could not be built. Press play to try again. (${e.message})`; start.hidden = false; return; }
    started = true; player.hidden = false; marks(); play();
  }
  /** The picture you have stays until the other one is ready. */
  async function source(m) {
    if (m === mode || waiting) return; const was = playing; t = time(); pause(); if (m === 'live') try { sound(); if (!await load()) return; } catch (e) { console.error(e); return say('The live film could not be built: ' + e.message); }
    mode = m; marks(); if (m === 'video') aim(t); still.reset(); if (was) play();
  }
  function marks() { toVideo.hidden = mode === 'video' || !videoUrl; video.hidden = mode !== 'video'; gl.hidden = over.hidden = bCap.hidden = mode === 'video'; }
  /** The finished film: the first file that is there and as long as the film, so a test render of one part is never taken for it. Until play it shows one early picture. */
  async function finished() { for (const u of VIDEO) if (await there([u]) && await new Promise(r => { video.onloadedmetadata = () => r(Math.abs(video.duration - DURATION) < 1); video.onerror = () => r(false); video.src = u; })) { video.currentTime = 1.4; rate = await pictures(u); return u; } video.removeAttribute('src'); return null; }
  /** Pictures a second of a finished film, from the note that the render writes beside it. */
  async function pictures(u) { try { const { fps } = await (await fetch(u + '.json')).json(); return fps > 0 ? fps : 60; } catch { return 60; } }
  const sound = () => { if (audioUrl && !audio.src) audio.src = audioUrl; };
  function play() { if (t >= last() - 1e-6) t = 0; playing = true; if (mode === 'video') { video.currentTime = Math.abs(video.currentTime - t) > .1 ? t : video.currentTime; video.play().catch(() => { playing = false; show(); }); } else { base = t; stamp = performance.now(); if (audio.src) { audio.currentTime = t; audio.play().catch(() => {}); } } show(); }
  function pause() { t = time(); playing = false; video.pause(); audio.pause(); show(); wake(); }
  const toggle = () => waiting ? null : !started ? begin() : playing ? pause() : play();
  function seek(x) { t = clamp(x, 0, last()); if (mode === 'video') aim(t); else { base = t; stamp = performance.now(); if (audio.src) audio.currentTime = t; } }
  video.onended = () => { playing = false; t = last(); show(); wake(); };

  /** Show the controls. The first tap on a sleeping page only does that, so nobody presses a button they cannot see. */
  const wake = e => { if (/down$/.test(e?.type)) slept = e.type === 'pointerdown' && document.body.classList.contains('idle'); idle = performance.now(); document.body.classList.remove('idle'); };
  const swallow = e => { if (slept) { slept = false; e.preventDefault(); e.stopPropagation(); } }, WAKE = ['pointermove', 'pointerdown', 'focusin', 'keydown'];
  return {
    root, title: 'The Message',
    async enter(arg) {
      here = true; for (const n of WAKE) addEventListener(n, wake); addEventListener('click', swallow, true); wake(); place(gl); place(over); place(video); marks();
      if (!videoUrl) { const [v, a] = await Promise.all([finished(), WEB ? null : there(AUDIO)]); videoUrl = v; audioUrl = WEB ? v : a; lead.textContent = about(v || a); note.textContent = (v ? 'A showcase rendering from our own animation engine. Not medical advice.' : `Everything is built from code when you press play, so the first start takes a moment.${a ? '' : ' This copy has no sound.'} A showcase, not medical advice.`) + (v || a ? ' Narration, music and sound effects: generated with ElevenLabs.' : ''); }
      if (!here) return; const want = arg === 'live' || !videoUrl ? 'live' : 'video';
      if (waiting && want === 'video') { ticket++; waiting = false; busy(''); if (!started) start.hidden = false; }      // the person does not want to wait for the live film any more
      if (waiting) return; if (started && want !== mode) { await source(want); if (here && !waiting && mode === 'live' && want === 'live' && !playing) play(); return; }
      if (!started) mode = want; marks(); if (mode !== 'live') return; sound(); if (started) load().then(ok => { if (ok && here && arg === 'live' && !playing) play(); }).catch(e => { console.error(e); say('The film could not be built again: ' + e.message); }); // a palette change in the Studio reaches the film here
      else if (arg === 'live' && navigator.userActivation?.hasBeenActive) begin(); else poster();
    },
    leave() { here = waiting = false; ticket++; if (started) pause(); else start.hidden = false; busy(''); for (const n of WAKE) removeEventListener(n, wake); removeEventListener('click', swallow, true); document.body.classList.remove('idle'); for (const e of [gl, over]) { e.removeAttribute('style'); e.hidden = false; } og.clearRect(0, 0, over.width, over.height); },
    hold() { if (playing) pause(); },
    resize() { place(gl); place(over); place(video); still.reset(); },
    key(e) {
      if (!started && !/^[ kmf]$/.test(e.key)) return;
      const m = { ' ': toggle, k: toggle, ArrowLeft: () => seek(time() - (e.shiftKey ? 1 / fps() : 5)), ArrowRight: () => seek(time() + (e.shiftKey ? 1 / fps() : 5)), ',': () => { pause(); seek(t - 1 / fps()); }, '.': () => { pause(); seek(t + 1 / fps()); }, m: mute, c: () => bCap.hidden || bCap.click(), f: () => bFull.click(), Home: () => seek(0) }; if (m[e.key]) { m[e.key](); return true; }
      if (/^[1-9]$/.test(e.key)) { seek(SHOTS[e.key - 1].start + .01); return true; }
    },
    frame(ms) {
      if (playing && ms - idle > 2600 && !player.matches(':hover, :focus-within')) document.body.classList.add('idle');
      if (mode === 'live' && film && playing) { // the sound is the clock; nudge the picture towards it instead of jumping
        if (audio.src && !audio.paused && audio.readyState > 2) { const d = audio.currentTime - time(); if (Math.abs(d) > .12) base += d; else base += d * .05; } t = time(); if (t >= DURATION) pause(); t = Math.min(t, last());
      } else if (mode === 'video' && started) t = time();
      const x = t, b = box();
      if (mode === 'live' && film && (started || film.scenes.body)) {
        const tt = started ? x : 1.4, [ow, oh] = pixels(b.w, b.h); let drew = true;
        if (playing) { const [w, hh] = pixels(b.w, b.h, q.scale); engine().resize(w, hh); q.time(() => engine().render({ t: tt, layersAt: film.layersAt, samples: q.samples, shutter: 1 / 120, frame: Math.round(tt * 60) })); still.reset(); }
        else { const [w, hh] = pixels(b.w, b.h, Math.max(.5, Math.min(1, q.scale + .3))); drew = still.draw(`${tt.toFixed(4)} ${captions} ${w}`, w, hh, { t: tt, layersAt: film.layersAt, shutter: 1 / 120, frame: Math.round(tt * 60) }); }
        if (drew) { if (over.width !== ow || over.height !== oh) { over.width = ow; over.height = oh; } og.clearRect(0, 0, ow, oh); if (started) { film.sizeOverlay(ow, oh); const c = film.overlayAt(tt, { captions }); if (c) og.drawImage(c, 0, 0); } }
      }
      if (started) { now.textContent = `${clock(x > last() - 1e-6 ? DURATION : x)} / ${clock(DURATION)}`; const s = SHOTS.findLast(k => x >= k.start) || SHOTS[0]; line.textContent = s.title; for (const p of parts) p.i.style.width = clamp((x - p.s.start) / p.s.dur) * 100 + '%'; track.setAttribute('aria-valuenow', x.toFixed(0)); track.setAttribute('aria-valuetext', `${clock(x)}, ${s.title}`); }
    },
    debug: () => ({ t, playing, mode, ms: q?.ms, scale: q?.scale, samples: q?.samples }),
  };
}
