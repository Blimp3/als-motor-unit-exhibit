// The app: three rooms sharing one canvas, one engine and one set of scenes. Address: #film, #explore/neuron, #studio/neuron
import { h, gl, over, busy } from './core.js';
import { filmRoom } from './film-room.js';
import { exploreRoom } from './explore-room.js';
import { studioRoom } from './studio-room.js';
import { WEB, recall } from './web.js';

const MAKE = { film: filmRoom, explore: exploreRoom, studio: studioRoom }, rooms = {}, main = document.getElementById('room'), links = [...document.querySelectorAll('#top nav a')]; let room = null, name = '', last = 0, lost = false, note = null;
async function go(e) {
  if (e?.newURL && e.newURL !== location.href) return; // a newer address is already on its way
  const [n, arg] = location.hash.slice(1).split('/'), next = MAKE[n] ? n : 'film'; note?.remove(); note = null;
  if (next !== name) { room?.leave(); busy(); name = next; room = rooms[name] ||= MAKE[name](); main.replaceChildren(room.root); document.title = room.title + ' · Soma'; for (const a of links) a.hash === '#' + name ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); }
  try { await room.enter(arg); room.resize?.(); } catch (e) { stop(e); }
}
/** Something broke: this room holds still and says so. The other rooms go on, and opening any room clears the message. */
function stop(e) { console.error(e); halt(e.chip ? e.message : /WebGL/i.test(e.message) ? 'Soma needs a browser with WebGL 2 and a working graphics chip. ' + e.message : 'Something went wrong: ' + e.message); }
function halt(text) { room?.hold?.(); note?.remove(); document.body.append(note = h('div.stop', { role: 'alert' }, h('p', text), h('button.btn', { onclick: () => location.reload() }, 'Reload'))); }
function tick(ms) {
  const dt = Math.min(.1, (ms - last) / 1000); last = ms; requestAnimationFrame(tick); if (note) return;
  if (lost && !(gl.hidden && over.hidden)) return halt('The graphics chip was restarted. Reload to go on.'); // the finished video needs no engine, so it may go on
  try { room?.frame(ms, dt); } catch (e) { stop(e); }
}
/** Keys that the control in focus needs for itself. */
const own = ({ key, target: t }) => t.type === 'range' ? /^(Arrow|Page|Home|End)/.test(key) : /INPUT|SELECT|TEXTAREA/.test(t.tagName) || key === ' ' && /BUTTON|SUMMARY/.test(t.tagName);
gl.addEventListener('webglcontextlost', () => { lost = true; document.body.classList.add('lost'); });
addEventListener('hashchange', go); addEventListener('resize', () => room?.resize?.());
addEventListener('keydown', e => { if (e.ctrlKey || e.metaKey || e.altKey || note || own(e)) return; if (room?.key?.(e)) e.preventDefault(); });
globalThis.soma = { get room() { return room; }, get name() { return name; } };
// The name in the corner is drawn with our own letters when they are available.
import('../engine/type.js').then(T => { const c = document.querySelector('.mark canvas'), k = 3, z = 24, w = T.measureText('Soma', { size: z, weight: 650 }).width; c.width = (w + 4) * k; c.height = 34 * k; const g = c.getContext('2d'); g.scale(k, k); g.fillStyle = '#fff6ea'; T.drawText(g, 'Soma', 2, 25, { size: z, weight: 650, color: '#fff6ea' }); document.querySelector('.mark').classList.add('drawn'); }).catch(() => {});
if (WEB) await recall(); await go(); requestAnimationFrame(tick);
