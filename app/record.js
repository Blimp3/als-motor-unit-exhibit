// The Studio's Record button: a real video of the shot that is open. The page only asks. The server draws (class Clips in tools/soma.py), and it answers only the tab that started a recording.
import { h, say, clamp } from './core.js';
import { SHOTS, DURATION } from '../film/timing.js';
import { WEB } from './web.js';

const SHAPES = { wide: 'Wide, 1920 x 1080', upright: 'Upright, 1080 x 1920', small: 'Small, 1280 x 720' }, QUALITIES = { film: 'Film quality, 24 sub-pictures each', draft: 'Draft, 6 sub-pictures: faster, grainier' }, LEAST = 1, ME = 'soma-tab';
/** Start and Stop move what is under the mouse. In the first moments after that, in ms, nobody means Stop, Save or Undo: it is the second half of a double click, or a key held down. */
const READ = 800;
const time = s => s < 90 ? `${Math.round(s)} s` : `${Math.round(s / 60)} min`, coarse = s => time(s < 90 ? Math.max(5, Math.ceil(s / 5) * 5) : s);

/** desk: where the buttons are. cut(): the shot that is open, or null. unsaved(): are there edits that a recording would not have? save(): press Save. */
export function recorder({ desk, cut, unsaved, save }) {
  let key = '', can = null, x = null, open = false, sent = false, deaf = false, moved = -READ, timer = 0, last = null, old = null; try { key = sessionStorage.getItem(ME) || ''; } catch { /* then a reload does not find the recording again */ }
  const choice = (label, o, on) => h('select', { 'aria-label': label, onchange: on }, Object.entries(o).map(([k, w]) => h('option', { value: k }, w))), number = label => h('input', { type: 'number', min: 0, max: DURATION, step: .1, 'aria-label': label, onchange: e => { e.target.value = clamp(+e.target.value || 0, 0, DURATION); other(); } });
  const other = () => { no.hidden = true; draw(); }, hush = () => { moved = performance.now(); };
  const button = h('button.btn', { 'aria-expanded': 'false', hidden: true, onclick: () => { open = !open; other(); if (open) part.focus(); } }, 'Record'), hint = h('p.note', { id: 'rec-hint' });
  const part = choice('Part to record', { shot: 'This shot', span: 'From and to, in seconds' }, other), from = number('From, in seconds'), to = number('To, in seconds'), span = h('div.span', h('span', 'From'), from, h('span', 'to'), to), shape = choice('Shape', SHAPES, other), quality = choice('Quality', QUALITIES, other);
  const much = h('p.note'), stale = h('p.note', 'A recording uses the edits that are saved. The picture on the screen has some that are not.'), lost = h('p.note.bad'), first = h('button.btn', { onclick: () => { save(); hush(); } }, 'Save first'), go = h('button.btn.main', { onclick: start }), no = h('p.note.bad', { role: 'alert', hidden: true }), form = h('div.set', part, span, shape, quality, much, stale, lost, h('div.pair', first, go), no);
  const step = h('p', { role: 'status' }), count = h('p.note.num'), bar = h('progress', { 'aria-label': 'Pictures drawn' }), halt = h('button.btn', { onclick: stop }, 'Stop'), run = h('div.set', step, bar, count, h('p.note', 'You can go on working. Later edits are not in this video.'), h('div.pair', halt));
  const word = h('p', { role: 'status' }), link = h('a', { target: '_blank', rel: 'noopener' }, 'Open the video'), path = h('pre'), extra = h('p.note'), end = h('div.set', word, link, path, extra), panel = h('div.rec', { hidden: true }, hint, form, run, end);
  desk.addEventListener('click', e => { if (panel.parentElement?.contains(e.target) && performance.now() - moved < READ) { e.detail || hush(); e.preventDefault(); e.stopPropagation(); } }, true);   // detail 0: a key. Held down it clicks all the time
  const piece = () => { const s = cut(); return part.value === 'shot' ? { shot: s.id, from: s.start, to: s.end } : { shot: [...SHOTS].reverse().find(s => s.start <= +from.value).id, from: +from.value, to: +to.value }; }, put = (e, text) => { if (e.textContent !== text) e.textContent = text; };

  /** A recording has failed: its choices are in the form again, also after a reload or when another shot was opened meanwhile. A page without an open shot keeps from and to for the first one that is opened. */
  const recall = w => { const s = SHOTS.find(s => s.id === w.shot); shape.value = w.shape; quality.value = w.quality; part.value = s?.start === w.from && s.end === w.to ? 'shot' : 'span'; if (part.value === 'span') { from.value = w.from; to.value = w.to; if (cut()) last = cut(); else old = w; } };
  /** Pictures that a failed recording has left and that a start with the choices of now would delete. */
  const others = p => { const w = x?.state === 'failed' && x.kept && x.want; return w && !(p.shot === w.shot && ['from', 'to'].every(k => p[k].toFixed(3) === w[k].toFixed(3)) && shape.value === w.shape && quality.value === w.quality) ? w : null; };

  /** One question to the server. Without a key, or with one that a restarted server does not know, this tab gets a new one first. */
  async function ask(o, again = true) {
    const send = q => fetch('__record', { method: 'POST', body: JSON.stringify(q), signal: AbortSignal.timeout(60000) });
    if (!key) { const r = await send({ do: 'key' }); if (!r.ok) throw new Error('This server cannot record.'); key = (await r.json()).key; try { sessionStorage.setItem(ME, key); } catch { /* see above */ } }
    const r = await send({ ...o, key }); if (r.status === 403 && again) { key = ''; return ask(o, false); } return { ok: r.ok, ...await r.json().catch(() => ({ why: `The server answered ${r.status}.` })) };
  }
  /** What is there: when the Studio opens, and every second while a recording runs. A busy server can turn a request away, so ask again before giving up. */
  async function look(tries = 3) {
    if (WEB) { can = false; return draw(); } clearTimeout(timer); const was = x?.state;
    try {
      const r = await ask({ do: 'look' }); if (!r.state) throw new Error(r.why); can = true; deaf = false; if (r.state !== 'none') take(r);
      else if (was === 'running') take({ state: 'failed', why: 'The server was started again, and that ended the recording. The pictures that were finished are kept: press Record again with the same choices to go on.', want: x.want, kept: x.done > 0 });
    } catch { if (was === 'running') deaf = true; else if (tries < 2) can = false; if (deaf || tries > 1) timer = setTimeout(look, deaf ? 3000 : 400, deaf ? 3 : tries - 1); }
    draw();
  }
  function take(r) { const was = x?.state; x = r; if (sent) hush(); if (r.state === 'failed' && was !== 'failed' && r.want) recall(r.want); if (r.state === 'running') { clearTimeout(timer); timer = setTimeout(look, 1000); } else if (was === 'running') say(r.state === 'done' ? 'The video is ready' : r.state === 'stopped' ? 'Stopped' : 'The recording ended without a video'); }
  async function start() {
    if (sent) return; const p = piece(); no.hidden = true; if (!(p.to - p.from >= LEAST - .001)) { no.hidden = false; put(no, `"To" must be at least ${LEAST} second later than "From".`); return from.focus(); }
    sent = true; hush(); draw(); try { const r = await ask({ do: 'start', ...p, shape: shape.value, quality: quality.value }); if (r.ok) { open = false; take(r); } else { no.hidden = false; put(no, r.why); } } catch { no.hidden = false; put(no, 'The server does not answer. If you closed its window, open Soma again.'); } finally { sent = false; draw(); }
  }
  async function stop() {
    if (sent) return; sent = true; hush(); draw(); try { const r = await ask({ do: 'stop' }); if (r.state !== 'none') take(r); } catch { deaf = true; } finally { sent = false; draw(); }
  }
  function draw() {
    const s = cut(), on = x?.state === 'running', held = panel.contains(document.activeElement) ? document.activeElement : null; if (s && s !== last) { last = s; no.hidden = true; from.value = old?.from ?? s.start; to.value = old?.to ?? s.end; old = null; }
    button.hidden = !can; button.disabled = on || !s; put(button, on ? 'Recording' : 'Record'); if (!s) open = false; button.setAttribute('aria-expanded', open && !on); s || on ? button.removeAttribute('aria-describedby') : button.setAttribute('aria-describedby', hint.id);
    hint.hidden = on || can === null || can && !!s; put(hint, WEB ? 'Making a video needs Soma on your own computer. Pictures can be saved here.' : can === false ? 'Recording needs the server of Soma. Open the page with start.cmd, or with python tools/soma.py serve.' : 'To record, choose a shot above, under "A shot of the film". This is a free view of one scene, and it has no time in the film.');
    form.hidden = !open || on; if (!form.hidden) { const p = piece(), n = Math.round(p.to * 60) - Math.round(p.from * 60), late = unsaved(); put(part.options[0], `This shot: ${s.title}, ${+(s.end - s.start).toFixed(1)} s`); span.hidden = part.value === 'shot'; put(much, n > 0 ? `${+(n / 60).toFixed(1)} s, ${n} pictures, with the sound of the film. The file goes to the folder out/clips.` : '"To" must be later than "From".'); stale.hidden = first.hidden = !late; first.disabled = sent; const w = others(p), of = (o, k) => o[k].split(',')[0].toLowerCase(); lost.hidden = !w; if (w) put(lost, `These are other choices than last time (${w.from} to ${w.to} s, ${of(SHAPES, w.shape)}, ${of(QUALITIES, w.quality)}). A start deletes the ${x.kept > 1 ? x.kept + ' ' : ''}finished pictures of that recording.`); go.classList.toggle('main', !late); put(go, late ? `${sent ? 'Starting' : 'Record'} without the unsaved edits` : sent ? 'Starting' : 'Start recording'); }
    run.hidden = !on; if (on) { put(step, deaf ? 'The server does not answer. If its window was closed, the recording has ended.' : { start: 'Getting the scenes ready', draw: 'Drawing the pictures', encode: 'Putting the video together', check: 'Checking the finished video' }[x.step]); put(count, deaf ? '' : (x.done ? `Picture ${x.done} of ${x.all}` : `Started ${time(x.seconds)} ago`) + (x.step === 'draw' && x.left !== null ? `, about ${coarse(x.left)} left for the drawing` : '')); x.done ? (bar.max = x.all, bar.value = x.done) : bar.removeAttribute('value'); put(halt, sent ? 'Stopping' : 'Stop'); }
    end.hidden = !x || on; if (x && !on) { const ok = x.state === 'done'; word.className = ok ? '' : x.state === 'failed' ? 'note bad' : 'note'; put(word, ok ? `The video is ready. It took ${time(x.seconds)}.` : x.state === 'stopped' ? 'Stopped. Nothing of it was kept.' : x.why); link.hidden = path.hidden = !ok; if (ok) { link.href = x.link; put(path, x.path); } put(extra, ok ? x.notes.join(' ') : ''); extra.hidden = !extra.textContent; }
    panel.hidden = hint.hidden && form.hidden && run.hidden && end.hidden; if (held && !held.getClientRects().length) (on ? halt : !form.hidden ? go : x?.state === 'done' ? link : button).focus({ preventScroll: true });
  }
  return { button, panel, draw, look };
}
