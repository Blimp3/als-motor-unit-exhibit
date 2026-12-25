// The biology panel of Explore. The camera stays where it is while you slide from healthy to late ALS, or change one value at a time.
// It never touches a scene: values come from film/biology.js, and film/biology-map.js turns them into scene settings.
// New curves in data/trajectories/ appear in the list by themselves.
import { h, icon, fill, clamp } from './core.js';
import { FIELDS, HAND_MODEL, PRESETS, STATES, TRAJECTORIES, getBiologyState, loadBiology, progressionOf } from '../film/biology.js';
import { READS, bind, gain } from '../film/biology-map.js';

const WAYS = [['Healthy', PRESETS.healthy], ['Early ALS', PRESETS.early], ['Late ALS', PRESETS.late]];
/** Where a value comes from: the list in state.meta, the words beside its slider, the words in the note. */
const ORIGIN = [['byHand', 'changed by hand', 'Changed by hand: '], ['measured', 'from the curve', 'From this curve: '], ['proxy', 'illustrative choice', 'Illustrative choice, a copy of the lower motor neurons because this model has no number of its own for it: '], ['derived', 'worked out from the curve', 'Worked out from it: '], ['filled', 'illustrative choice', 'Illustrative choice, not from the curve: '], ['held', 'kept healthy', 'Kept healthy, because the curve says nothing about them: ']];

export function biologyPanel({ onchange = () => {}, onclose = () => {} } = {}) {
  let stop = 'neuron', at = 0, set = {}, curve = '', span = [0, 1], rows = []; const usable = [];
  const over = () => curve ? { trajectory: curve, months: span[0] + at * (span[1] - span[0]) } : { progression: at };
  const now = () => getBiologyState(0, { ...over(), set });
  const ways = h('div.chips', { role: 'group', 'aria-label': 'Presets' }, WAYS.map(([name, p]) => h('button', { onclick: () => { curve = ''; pick.value = ''; at = p.state / 5; set = {}; show(); } }, name)));
  const main = h('input', { type: 'range', min: 0, max: 1, step: .002, value: 0, oninput: () => { at = +main.value; show(); } }), mainName = h('label'), mainOut = h('output'), pick = h('select', { 'aria-label': 'Which curve to follow', hidden: true, onchange: () => choose(pick.value) });
  const list = h('div.fields'), note = h('small'), root = h('aside.card.bio', { hidden: true, 'aria-label': 'Biology' }, h('button.icon.close', { 'aria-label': 'Close', onclick: () => { root.hidden = true; onclose(); } }, icon('close')), h('h2', 'Biology'), ways, pick, h('div.f', mainName, main, mainOut, h('span')), h('h3', 'What this view reads'), list, note);

  function choose(id) {
    curve = id; set = {}; at = 0; if (id) { const { time: { start, step, count }, meta } = TRAJECTORIES[id], k = meta.timeUnit === 'days' ? 1 / 30.4375 : 1; span = [start * k, (start + step * (count - 1)) * k]; } show();
  }
  /** Rows for the fields this scene really uses. READS is found by running the map, so it cannot go out of date. */
  function build() {
    rows = (READS[stop] || []).map(n => {
      const f = FIELDS[n], r = h('input', { type: 'range', min: 0, max: 1, step: .01, 'aria-label': f.label, oninput: () => { set[n] = +r.value; show(); } }), out = h('output'), from = h('small.from'), back = h('button', { 'aria-label': 'Follow the curve again: ' + f.label, onclick: () => { delete set[n]; show(); } }, '\u21BA'), row = h('div.f', { title: f.meaning }, h('label', f.label, from), r, out, back);
      return { n, r, out, back, row, from };
    }); list.replaceChildren(...rows.map(r => r.row));
  }
  function show() {
    const b = now(), m = b.meta, i = m.progression * 5, name = STATES[Math.round(i)].name; main.value = at; fill(main); mainName.textContent = curve ? 'Months' : 'From healthy to late'; main.setAttribute('aria-label', mainName.textContent); main.setAttribute('aria-valuetext', curve ? Math.round(m.months) + ' months' : name); mainOut.textContent = curve ? m.months.toFixed(0) : at.toFixed(2);
    [...ways.children].forEach((e, k) => e.setAttribute('aria-pressed', !curve && !Object.keys(set).length && Math.abs(at - WAYS[k][1].state / 5) < .001));
    for (const { n, r, out, back, row, from } of rows) { from.textContent = ORIGIN.find(([k]) => m[k]?.includes(n))?.[1] || ''; r.setAttribute('aria-description', from.textContent); r.value = b[n]; fill(r); out.textContent = b[n].toFixed(2); const own = n in set; row.classList.toggle('edit', own); back.style.visibility = own ? '' : 'hidden'; }
    note.textContent = describe(m); onchange();
  }
  function describe(m) {
    const lists = ORIGIN.map(([k, , w]) => { const here = rows.filter(r => m[k]?.includes(r.n)).map(r => FIELDS[r.n].label.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase())); return here.length ? w + here.join(', ') + '.' : ''; });      // only what this view reads
    if (!curve) return [`Closest state: ${STATES[Math.round(m.progression * 5)].name}. These values are illustrative. They are not patient data and not clinical stages.`, ...lists].filter(Boolean).join(' ');
    const t = TRAJECTORIES[curve].meta, n = t.n, zero = t.kind === 'ode' ? 'Month 0 is where this model starts, not a date that anybody measured: ' : 'Month 0: '; return [t.label + '.', n ? `${n} people.` : '', t.timeZero ? zero + t.timeZero + '.' : '', t.generator?.script === HAND_MODEL ? 'It counts the motor units of a whole muscle, not damage inside one cell.' : '', ...lists, 'This is not a forecast.'].filter(Boolean).join(' ');
  }
  loadBiology().then(() => {
    for (const id in TRAJECTORIES) if (getBiologyState(0, { trajectory: id, months: 0 }).meta.source === id) usable.push(id);
    pick.append(h('option', { value: '' }, 'The six states of this film'), ...usable.map(id => h('option', { value: id }, TRAJECTORIES[id].title || TRAJECTORIES[id].meta.title || id.replace(/-/g, ' ')))); pick.hidden = !usable.length;
  });

  return {
    root, get on() { return !root.hidden; },
    open(v) { root.hidden = !v; if (v) show(); },
    look(id) { stop = id; set = {}; build(); show(); },
    from(state) { curve = ''; pick.value = ''; at = clamp(state / 5); set = {}; show(); },
    get state() { return now().meta.progression * 5; },
    get key() { return `bio ${curve} ${at} ${JSON.stringify(set)}`; },
    /** Scene settings: the action that the scene repeats, then the look of the disease. Both follow the values on the sliders and nothing else, so the same sliders always give the same picture, whatever preset or curve they came from.
     *  Contact and strength have values of their own: there it is the healthy action times `gain`, so no messenger means no release. The close-ups of the nerve cells weaken by themselves (atlas.params), here with the share of lower motor neurons left. */
    params(atlas, clock) {
      const bio = now(), own = stop === 'junction' || stop === 'body', p = { ...(atlas?.params?.(own ? 0 : progressionOf('lowerMotorNeuronHealth', bio.lowerMotorNeuronHealth) * 5, clock) || {}) }, g = own ? gain(stop, bio) : {};
      if (stop === 'body') { g.close = g.flex; const dark = atlas?.params?.(0, 0)?.muscle; if (Number.isFinite(dark)) p.muscle = dark + (p.muscle - dark) * g.flex; }      // the muscles light up as they pull, so without strength they stay as they are at rest
      for (const k in g) if (Number.isFinite(p[k])) p[k] *= g[k]; Object.assign(p, bind(stop, bio));
      if (stop === 'body' && p.dimArm >= .75) p.lower = -1;      // the arm is too quiet to show a message, as in film/scenes/body.js
      if (stop === 'junction' && p.retract > .12) { const cycle = (clock % 6) / 6; return { ...p, arrive: 0, release: 0, bind: 0, muscleFire: 0, clear: 0, unanswered: cycle }; }   // an ending that has let go cannot release anything onto the fibre
      return p;
    },
  };
}
