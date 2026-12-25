// The biology behind the picture: one plain object of values from 0 to 1 for any moment.
//   getBiologyState(t)                                   what the film shows at t seconds
//   getBiologyState(t, { state: 3 })                     one of the six states (halves are fine: 2.5)
//   getBiologyState(t, { progression: .4 })              the same scale as 0..1
//   getBiologyState(t, { trajectory: 'id', months: 12 }) a data or model curve from a file (see FOLDERS)
//   getBiologyState(t, { state: 3, set: { muscleFiberVolume: .7 } })   `set` always has the last word
// film/biology-map.js turns the result into scene parameters.
//
// The values are ILLUSTRATIVE. 0 and 1 are the ends of what the film can show, not measured percentages, and the states are not clinical stages.
// Pure: after loadBiology() has finished, the same input always gives the same output, in any order.
//
// To edit: FILM is the film's own track (times come from CUE in timing.js), TABLE is the six states. Nothing else needs to change.
import { CUE } from './timing.js';
import { clamp, lerp } from '../engine/math.js';

// ---- what each value means ---------------------------------------------------------------------
/** healthy: value without disease. polarity: 1 = higher is healthier, -1 = lower is healthier. oneWay: in this story it only ever moves away from healthy.
 *  of: what it describes. A file about one hand says nothing about a field `of` the person. evidence: where such changes are usually seen (sources and how far each was checked: docs/biology-table.md). */
const F = (label, healthy, of, oneWay, evidence, meaning) => Object.freeze({ label, healthy, polarity: healthy ? 1 : -1, of, oneWay, evidence, meaning });
export const FIELDS = Object.freeze({
  upperMotorNeuronHealth:  F('Upper motor neurons',      1, 'person', true,  'people',            'Neurons that run from the brain down to the cord: how many are left and how well they work.'),
  lowerMotorNeuronHealth:  F('Lower motor neurons',      1, 'hand',   true,  'people',            'Neurons in the cord that drive this hand: how many are left and how well they work.'),
  nuclearTdp43:            F('TDP-43 in the nucleus',    1, 'cell',   true,  'tissue',            'How much of the protein is still in the nucleus, where it belongs.'),
  tdp43Aggregation:        F('TDP-43 clumps',            0, 'cell',   true,  'tissue',            'How far it has clumped in the cell around the nucleus.'),
  mitochondrialFunction:   F('Mitochondria',             1, 'cell',   true,  'tissue and animals', 'How well the cell\'s power suppliers work.'),
  neuroinflammation:       F('Support cells reacting',   0, 'cell',   true,  'tissue and animals', 'How strongly nearby astrocytes and microglia react. They also protect.'),
  axonTransportEfficiency: F('Transport in the axon',    1, 'cell',   true,  'animals',           'How well supplies move along the axon. Slow and separate from the pulse. It never stops everywhere.'),
  axonIntegrity:           F('Axon',                     1, 'cell',   true,  'people and animals', 'How whole the far part of this neuron\'s axon is.'),
  myelinIntegrity:         F('Myelin',                   1, 'cell',   true,  'people',            'The sleeves around the axon. They stay: ALS is not mainly a disease of myelin.'),
  nmjAcetylcholineRelease: F('Acetylcholine release',    1, 'unit',   false, 'people',            'How much messenger each signal releases onto the fibres we follow. A healthy junction has a reserve, so a small fall goes unnoticed.'),
  nmjInnervation:          F('Fibres with a nerve',      1, 'unit',   false, 'people and animals', 'Share of the fibres we follow that have a working contact, with their own nerve or with a neighbour.'),
  collateralReinnervation: F('Fibres held by a neighbour', 0, 'unit', false, 'people and animals', 'Share of the same fibres that a surviving neighbour has taken over. Never more than the share of fibres with a nerve.'),
  conductionReliability:   F('Signals that arrive',      1, 'unit',   false, 'people',            'Chance that a pulse gets through to the fibres we follow. Never more than the share that has a contact. Fewer pulses arrive. They are not drawn slower.'),
  muscleFiberVolume:       F('Muscle fibre size',        1, 'unit',   true,  'people',            'Thickness of the fibres. A fibre without a nerve is silent at once, but thins only later.'),
  fasciculation:           F('Twitching',                0, 'unit',   false, 'people',            'Small twitches that start by themselves. They are also common in healthy people.'),
  handStrength:            F('Hand strength',            1, 'hand',   true,  'people',            'How strongly this hand can still pull. It can hold while motor neurons are already being lost.'),
  otherRegionsHealth:      F('Other regions',            1, 'person', true,  'people',            'Lower motor neurons in the rest of the body. Often one place is affected first, then others.'),
  clinicalFunctionScore:   F('Everyday function',        1, 'person', true,  'people',            'What the whole person can do: illustrative in the film, a clinical total divided by its maximum in a file about people. No picture follows it, because a total does not say which neurons are lost.'),
});
const NAMES = Object.keys(FIELDS);
export const HEALTHY = Object.freeze(Object.fromEntries(NAMES.map(n => [n, FIELDS[n].healthy])));

// ---- the film: [film second, value], held before the first key and after the last ----------------
const { turn, tdpLeaves, clumps, mitoFail, gliaReact, stall, starve, letGo, unanswered, sproutStarts, reconnect, rescueContracts, lossBegins, atrophy, twitch, bodyBack, regionsDim, upperToo } = CUE, growing = (sproutStarts + reconnect) / 2, allLanded = rescueContracts + .4;      // new twigs on their way, and the moment the last one is connected
export const FILM = {
  upperMotorNeuronHealth:  [[turn, 1], [bodyBack, .90], [upperToo - .5, .86], [upperToo + 3, .50]],
  lowerMotorNeuronHealth:  [[turn, 1], [turn + 3.6, .84], [mitoFail, .74], [stall, .66], [sproutStarts, .56], [lossBegins, .54], [twitch, .25], [regionsDim + 4, .20]],
  nuclearTdp43:            [[tdpLeaves - .35, 1], [tdpLeaves + 4.6, .10]],
  tdp43Aggregation:        [[clumps - .1, 0], [clumps + 5.2, 1]],
  mitochondrialFunction:   [[mitoFail - .15, 1], [gliaReact + .8, .30]],
  neuroinflammation:       [[gliaReact - .7, 0], [gliaReact + 3.4, 1]],
  axonTransportEfficiency: [[turn, 1], [stall - .2, .92], [stall + 2, .35]],
  axonIntegrity:           [[turn, 1], [stall + .7, .96], [starve, .62], [starve + 2.9, .25]],
  myelinIntegrity:         [[starve, 1], [twitch, .96]],
  nmjAcetylcholineRelease: [[turn, 1], [stall, .90], [letGo, .62], [letGo + 3, .15], [unanswered + 1.4, .05], [sproutStarts, .05], [reconnect, .12], [allLanded, .80], [lossBegins, .80], [twitch, .25]],
  nmjInnervation:          [[letGo - .35, 1], [letGo + .7, .93], [letGo + 2.6, .64], [unanswered - .4, .35], [unanswered + 1.4, .30], [sproutStarts, .30], [growing, .335], [reconnect, .37], [allLanded, .90], [lossBegins, .90], [twitch, .28]],
  collateralReinnervation: [[sproutStarts, 0], [growing, .035], [reconnect, .07], [allLanded, .60], [lossBegins, .60], [twitch, .14]],            // a fibre counts once a twig has touched down, so almost none before `reconnect`
  conductionReliability:   [[turn, 1], [stall, .95], [letGo, .72], [unanswered, .15], [unanswered + 1.4, .10], [sproutStarts, .10], [reconnect, .16], [allLanded, .85], [lossBegins, .85], [twitch, .28]],
  muscleFiberVolume:       [[lossBegins + .6, 1], [atrophy, .88], [twitch + 2, .55]],
  fasciculation:           [[letGo, 0], [unanswered, .15], [lossBegins, .25], [twitch, .90], [bodyBack, .45], [upperToo, .30]],
  handStrength:            [[stall, 1], [unanswered, .97], [lossBegins, .92], [twitch, .45], [regionsDim, .30]],
  otherRegionsHealth:      [[regionsDim + 2, 1], [upperToo + 3.2, .40]],
  clinicalFunctionScore:   [[stall, 1], [unanswered, .97], [lossBegins, .94], [twitch, .72], [regionsDim, .66], [upperToo, .45]],
};
/** Where the story stands on the 0..1 scale of the six states. For labels, and for an intervention's `from`. (The film shows the axon failing before the
 *  contacts slip. In people the order varies.) */
export const STORY = [[turn, 0], [gliaReact + 3.4, .2], [starve + 2.9, .4], [unanswered + 1.4, .6], [rescueContracts, .8], [twitch, 1]];

// ---- the six states: illustrative, not clinical stages ----------------------------------------------
const STATE_NAMES = ['Healthy', 'Cell stress', 'Contacts slip', 'Axon fails', 'Neighbours help', 'Neurons lost'];
const TABLE = {
  //                       healthy  stress  slip   axon   help   lost
  upperMotorNeuronHealth:  [1,      .96,    .91,   .84,   .75,   .50],
  lowerMotorNeuronHealth:  [1,      .90,    .82,   .70,   .56,   .25],
  nuclearTdp43:            [1,      .35,    .25,   .18,   .14,   .10],
  tdp43Aggregation:        [0,      .60,    .75,   .85,   .92,   1],
  mitochondrialFunction:   [1,      .60,    .50,   .42,   .36,   .30],
  neuroinflammation:       [0,      .45,    .60,   .72,   .82,   .95],
  axonTransportEfficiency: [1,      .85,    .68,   .42,   .38,   .35],
  axonIntegrity:           [1,      .98,    .88,   .45,   .38,   .25],
  myelinIntegrity:         [1,      1,      .99,   .98,   .97,   .95],
  nmjAcetylcholineRelease: [1,      .92,    .70,   .48,   .75,   .25],
  nmjInnervation:          [1,      .97,    .74,   .48,   .82,   .28],
  collateralReinnervation: [0,      0,      .01,   .04,   .58,   .14],
  conductionReliability:   [1,      .97,    .73,   .46,   .80,   .27],
  muscleFiberVolume:       [1,      1,      .99,   .96,   .92,   .55],
  fasciculation:           [0,      .15,    .35,   .50,   .60,   .40],
  handStrength:            [1,      .99,    .97,   .95,   .92,   .30],
  otherRegionsHealth:      [1,      1,      1,     .99,   .96,   .50],
  clinicalFunctionScore:   [1,      .995,   .97,   .94,   .90,   .45],
};
export const STATES = Object.freeze(STATE_NAMES.map((name, state) => Object.freeze({ state, name, values: Object.freeze(Object.fromEntries(NAMES.map(n => [n, TABLE[n][state]]))) })));
/** Shortcuts. Each is an `overrides` object of its own. */
export const PRESETS = Object.freeze({ healthy: Object.freeze({ state: 0 }), early: Object.freeze({ state: 2 }), late: Object.freeze({ state: 5 }) });

// ---- small helpers -----------------------------------------------------------------------------------
/** A smooth line through keys that never overshoots them (monotone cubic, Fritsch and Butland). If an edit in timing.js puts two keys out of order, the later one waits. */
function line(keys) {
  const n = keys.length, Y = keys.map(k => k[1]), M = Array(n).fill(0); let last = -Infinity; const X = keys.map(k => last = Math.max(k[0], last + .05));
  for (let i = 1; i < n - 1; i++) { const a = X[i] - X[i - 1], b = X[i + 1] - X[i], p = (Y[i] - Y[i - 1]) / a, q = (Y[i + 1] - Y[i]) / b; if (p * q > 0) M[i] = 3 * (a + b) / ((2 * b + a) / p + (b + 2 * a) / q); }
  return x => {
    if (x <= X[0]) return Y[0]; if (x >= X[n - 1]) return Y[n - 1]; let i = 0; while (x >= X[i + 1]) i++;
    const h = X[i + 1] - X[i], u = (x - X[i]) / h, v = 1 - u; return clamp(Y[i] * (1 + 2 * u) * v * v + Y[i + 1] * (1 + 2 * v) * u * u + h * u * v * (M[i] * v - M[i + 1] * u));
  };
}
/** Straight lines between samples, held at both ends. */
function sample(X, Y, x) { const n = X.length; if (!(x > X[0])) return Y[0]; if (x >= X[n - 1]) return Y[n - 1]; let i = 0; while (x >= X[i + 1]) i++; return lerp(Y[i], Y[i + 1], (x - X[i]) / (X[i + 1] - X[i])); }
/** First x in [a, b] where a rising function reaches y. */
function reach(f, y, a, b) { if (f(a) >= y) return a; for (let i = 0; i < 50; i++) { const m = (a + b) / 2; if (f(m) >= y) b = m; else a = m; } return b; }

const all = lines => x => { const o = {}; for (const n of NAMES) o[n] = lines[n](x); return o; };
const lines = make => Object.fromEntries(NAMES.map(n => [n, line(make(n))]));
const story = line(STORY), filmAt = all(lines(n => FILM[n])), stateLines = lines(n => TABLE[n].map((v, i) => [i / 5, v])), stateAt = all(stateLines);
/** The other way round: where on the road of the six states, 0..1, one field first gets to this value. Only for fields that never turn back (`oneWay`). */
export const progressionOf = (n, value) => { const k = FIELDS[n].polarity; return reach(x => -k * stateLines[n](x), -k * value, 0, 1); };

// ---- curves from files: read once, before the first frame ---------------------------------------------
export const SCHEMA = 'soma.trajectory/1';
/** The folders loadBiology() reads. THE place to add your own: with '/data/private/trajectories/' in this list the app offers your private curves too, on your own computer. */
export const FOLDERS = [new URL('../data/trajectories/', import.meta.url).href];
/** Every file that was accepted, by id, exactly as read (so a caller can show meta.label or draw `signals`). Filled by loadBiology. */
export const TRAJECTORIES = {};
const CURVES = {}, ORIGIN = {}, KINDS = ['cohort', 'ode', 'illustrative', 'synthetic-test'], MONTHS = { months: 1, days: 1 / 30.4375 }, has = Object.hasOwn;

const asked = new Map(); let queue = Promise.resolve();
/** Reads index.json and its files from every folder in FOLDERS, or from `base` (a folder or a list of them). Each folder is read once, in the order asked for, and adds to what is there.
 *  Returns { loaded: [ids], refused: [{ id, why }] }. No folder, no files or a broken file: the film goes on with the built-in curves. Files of kind "synthetic-test" are refused unless
 *  allowTest is true. It rejects in one case only: `need` lists ids this picture cannot do without, and one of them is not there. A render that names a curve must pass it, so that it
 *  stops instead of drawing something else. */
export async function loadBiology(options) {
  const { base = FOLDERS, allowTest = false, need = [] } = options || {};
  const all = await Promise.all([base].flat().map(b => { const key = `${allowTest} ${b}`; if (!asked.has(key)) asked.set(key, queue = queue.then(() => readFolder(b, allowTest))); return asked.get(key); }));
  const report = { loaded: all.flatMap(r => r.loaded), refused: all.flatMap(r => r.refused) }, gone = [need].flat().filter(id => !has(TRAJECTORIES, id));
  if (gone.length) throw new Error('needed curves are not there: ' + gone.map(id => `${id} (${(report.refused.find(r => r.id === id) || report.refused.find(r => r.id === 'index.json'))?.why || 'not in index.json'})`).join(', '));
  return report;
}
/** One folder. Never rejects: what goes wrong is in `refused`. One file at a time, because a busy local server turns some requests away. */
async function readFolder(base, allowTest) {
  const loaded = [], refused = [];
  try {
    const folder = new URL(String(base).replace(/\/?$/, '/'), globalThis.location?.href), read = async file => JSON.parse(await text(new URL(file, folder)) ?? 'null');
    const index = await read('index.json'), list = index === null ? [] : Array.isArray(index) ? index : index.trajectories; if (!Array.isArray(list)) throw new Error('trajectories is not a list');
    for (const e of list) {
      const id = e?.id; let why = '';
      try {
        if (!/^[\w.-]+\.json$/.test(e?.file)) throw new Error('file must be a plain name in the same folder'); const from = new URL(e.file, folder).href;
        if (has(ORIGIN, id) && ORIGIN[id] === from) { loaded.push(id); continue; }
        const j = await read(e.file); why = j ? problem(j, id, allowTest) : 'no such file'; if (!why) { CURVES[id] = curve(j); TRAJECTORIES[id] = j; ORIGIN[id] = from; loaded.push(id); }
      } catch (x) { why = x.message; }
      if (why) refused.push({ id: id ?? '(no id)', why });
    }
  } catch (x) { refused.push({ id: 'index.json', why: x.message }); }
  return { loaded, refused };
}
/** The text of a file, or null if there is none. A connection that is refused or breaks half way, and a server error, are tried again. Otherwise two render workers could see
 *  different curves for one frame. */
async function text(url, tries = 6) {
  for (let k = 1; ; k++) {
    let why, again = true; try { const r = await fetch(url, { cache: 'no-store' }); if (r.status === 404) return null; if (r.ok) return await r.text(); why = new Error(`HTTP ${r.status}`); again = r.status >= 500; } catch (x) { why = x; }
    if (!again || k === tries) throw why; await new Promise(go => setTimeout(go, 40 * 2 ** k));
  }
}
/** Why a file cannot be used, or an empty text. The full check is data/lib/trajectory.py. This one keeps out whatever would show a wrong picture. */
function problem(j, id, allowTest) {
  if (j.schema !== SCHEMA) return `schema is not ${SCHEMA}`; if (typeof id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) return 'id must be small letters, digits and single hyphens'; if (j.id !== id) return 'id differs from index.json'; if (has(TRAJECTORIES, id)) return 'id is used twice';
  if (!KINDS.includes(j.meta?.kind)) return 'unknown kind'; if (j.meta.kind === 'synthetic-test' && !allowTest) return 'test data is never shown'; const unit = j.meta.timeUnit; if (unit !== 'ms' && !(typeof unit === 'string' && has(MONTHS, unit))) return 'timeUnit must be months, days or ms';
  const { start, step, count } = j.time || {}; if (!Number.isFinite(start) || !(Number.isFinite(step) && step > 0) || !(Number.isInteger(count) && count > 1)) return 'time needs start, step and count';
  if (!j.series || typeof j.series !== 'object') return 'series is missing'; const known = NAMES.filter(n => has(j.series, n)); if (unit !== 'ms' && !known.length) return 'no field that film/biology.js knows';
  for (const n of known) { const m = j.series[n]?.mid; if (!Array.isArray(m) || m.length !== count || !m.some(Number.isFinite) || !m.every(v => v === null || (Number.isFinite(v) && v >= 0 && v <= 1))) return `${n}: mid needs ${count} values from 0 to 1`; }
  return '';
}

/** data/models/motor_unit.py stores the strength of its one hand under the name of everyday function (its `biases` say so). It is read as what it is. Once the script writes handStrength, this does nothing. */
export const HAND_MODEL = 'data/models/motor_unit.py';
/** What a file must hold before the other values can be placed beside it, best first. A clinical total is not in the list: it does not say which neurons are lost. */
const GUIDES = ['lowerMotorNeuronHealth', 'nmjInnervation', 'handStrength', 'muscleFiberVolume'];
/** Without better knowledge these are as good as the contacts are: a fibre without a nerve gets no messenger, no signal and gives no force. (If the contacts are a guess too, strength keeps its own line.) */
const FOLLOW = ['nmjAcetylcholineRelease', 'conductionReliability', 'handStrength'];
/** The six states tell one story after the other: the axon fails, then the neighbours help. Along a curve from a file both go on all the time, so contacts are filled in without that dip. */
const fillLines = lines(n => TABLE[n].map((v, i) => [i / 5, v]).filter((_, i) => n !== 'nmjInnervation' || (i !== 2 && i !== 3))), fillAt = all(fillLines);

/** A file as a function of months. The names in meta say where each value comes from:
 *  measured  in the file
 *  proxy     in the file too, but only as a copy of another curve in it (PROXY). An illustrative choice, not a result about this field
 *  derived   from the file's own contacts and neurons
 *  filled    from the six states, at the point where the file's best guide has the same value. Illustrative
 *  held      healthy, because the file says nothing about it: the rest of the person beside a file about one hand, and everything beside a clinical total
 *  A value that the caller put into `set` is in none of these: it is named in byHand (see getBiologyState) */
const PROXY = { axonIntegrity: 'lowerMotorNeuronHealth' };      // the motor unit model cannot tell a lost axon from a lost cell body, so its files give both the same numbers (their `biases` say so)
function curve(j) {
  const unit = MONTHS[j.meta.timeUnit]; if (!unit) return null; const { start, step, count } = j.time, X = Array.from({ length: count }, (_, i) => (start + i * step) * unit), S = { ...j.series }, own = {};
  if (j.meta.generator?.script === HAND_MODEL && S.clinicalFunctionScore && !S.handStrength) { S.handStrength = S.clinicalFunctionScore; delete S.clinicalFunctionScore; }
  for (const n of NAMES) if (S[n]) { const m = S[n].mid; let last = m.find(Number.isFinite); own[n] = m.map(v => last = Number.isFinite(v) ? v : last); }      // a gap keeps the last known value
  const guide = GUIDES.find(n => own[n]), contacts = !!own.nmjInnervation, neurons = !!own.lowerMotorNeuronHealth, rest = NAMES.filter(n => !own[n]); let far = 0;
  const fill = X.map((_, i) => far = guide ? Math.max(far, reach(p => -fillLines[guide](p), -own[guide][i], 0, 1)) : 0), place = m => sample(X, fill, m);                                      // it never turns back, even if the guide wavers
  const proxy = Object.keys(PROXY).filter(n => own[n] && own[PROXY[n]]?.every((v, i) => v === own[n][i])), held = rest.filter(n => !guide || FIELDS[n].of === 'person'), derived = contacts ? rest.filter(n => FOLLOW.includes(n) || (neurons && n === 'collateralReinnervation')) : [], filled = rest.filter(n => !held.includes(n) && !derived.includes(n));
  const at = m => {
    const f = fillAt(place(m)), o = {}; for (const n of NAMES) o[n] = own[n] ? sample(X, own[n], m) : held.includes(n) ? HEALTHY[n] : f[n]; if (!guide) return o;
    if (!contacts) o.nmjInnervation = Math.max(o.nmjInnervation, own.collateralReinnervation ? o.collateralReinnervation : 0); if (!own.collateralReinnervation) o.collateralReinnervation = contacts && neurons ? Math.max(0, o.nmjInnervation - o.lowerMotorNeuronHealth) : Math.min(o.collateralReinnervation, o.nmjInnervation);
    for (const n of FOLLOW) if (!own[n] && (contacts || n !== 'handStrength')) o[n] = o.nmjInnervation; return o;
  };
  return { first: X[0], last: X[count - 1], place, at, where: Object.freeze({ measured: Object.freeze(Object.keys(own).filter(n => !proxy.includes(n))), proxy: Object.freeze(proxy), derived: Object.freeze(derived), filled: Object.freeze(filled), held: Object.freeze(held) }) };
}

// ---- the one function everything reads ----------------------------------------------------------------
export const NOTICE = 'Illustrative or cohort-derived. Not a prediction of treatment effect.';
const LABEL = 'Illustrative, not patient data', OVERRIDES = ['trajectory', 'months', 'progression', 'state', 'preset', 'set'];

/** Which curve to follow. now: position on that curve's own axis (progression, or months for a file). at(now) gives the values there. First match wins. */
function source(t, o) {
  const c = o.trajectory != null && has(CURVES, o.trajectory) ? CURVES[o.trajectory] : null, lost = o.trajectory != null && !c ? o.trajectory : o.preset != null && !has(PRESETS, o.preset) ? o.preset : null, missing = lost !== null ? { missing: lost } : {};
  if (c) { const m = Number.isFinite(o.months) ? o.months : lerp(c.first, c.last, story(t)), f = TRAJECTORIES[o.trajectory].meta; return { now: m, at: c.at, values: c.at(m), meta: { source: o.trajectory, kind: f.kind, label: f.label || f.kind, progression: c.place(m), months: m, inRange: m >= c.first && m <= c.last, ...c.where } }; }
  const p = Number.isFinite(o.progression) ? clamp(o.progression) : Number.isFinite(o.state) ? clamp(o.state, 0, 5) / 5 : has(PRESETS, o.preset ?? '') ? PRESETS[o.preset].state / 5 : null;
  if (p !== null) return { now: p, at: stateAt, values: stateAt(p), meta: { source: 'states', kind: 'illustrative', label: LABEL, progression: p, ...missing } };
  const s = story(t); return { now: s, at: p => filmAt(reach(story, p, STORY[0][0], STORY.at(-1)[0])), values: filmAt(t), meta: { source: 'film', kind: 'illustrative', label: LABEL, progression: s, ...missing } };
}

/** A trial is only called one if it can be looked up and says what it found: meta.source holds a DOI or an NCT number, meta.result the result in words. This checks the form. Whether it is true, a person has to read. */
const isTrial = m => /(^|[^\w.])(10\.\d{4,9}\/\S*\w|NCT\d{8}(?!\d))/.test(String(m?.source ?? '')) && typeof m.result === 'string' && m.result.trim() !== '';
const finite = L => Array.isArray(L) && L.length > 0 && [...L].every(Number.isFinite), known = n => has(FIELDS, n);
/** The usable parts of an intervention. Whatever is incomplete, not a number or not a field is left out and named in `ignored`. */
function effect(iv, ignored) {
  const no = what => ignored.push('intervention.' + what), rate = {}, delta = {}, trial = iv.kind === 'published-trial' && isTrial(iv.meta);
  let from = iv.from ?? 0; if (!Number.isFinite(from)) { no('from'); from = Infinity; } if (iv.kind === 'published-trial' && !trial) no('kind');
  for (const n of Object.keys(iv.rate || {})) if (known(n) && Number.isFinite(iv.rate[n])) rate[n] = Math.max(0, iv.rate[n]); else no('rate.' + n);
  for (const n of Object.keys(iv.delta || {})) { const d = iv.delta[n]; if (known(n) && finite(d?.time) && finite(d.values) && d.time.length === d.values.length && d.time.every((x, i) => i === 0 || x > d.time[i - 1])) delta[n] = d; else no('delta.' + n); }
  return { from, rate, delta, kind: trial ? 'published-trial' : 'hypothetical' };
}

/** t: film seconds. overrides: { trajectory, months } | { progression } | { state } | { preset }, plus { set: { field: value } }. Without any of them: the film's own track.
 *  interventionProfile: { id, label, kind: 'published-trial' | 'hypothetical', from, rate: { field: speed of change after `from`, 1 = as before, 0 = on hold }, delta: { field: { time, values } }, meta }.
 *  `from` and delta.time use the curve's own axis: progression 0..1, or months with a trajectory. Only the fields it names change. This is not a simulator.
 *  Returns a fresh object with every field in 0..1, and a hidden property `meta` (not copied by {...state} or JSON). meta.missing names a trajectory or
 *  preset that does not exist. meta.ignored lists what could not be used: unknown names, and values that are not numbers. meta.byHand names the values that came from `set`. */
export function getBiologyState(t, overrides = {}, interventionProfile = null) {
  const o = overrides || {}, set = o.set || {}, s = source(Number.isFinite(t) ? t : 0, o), iv = interventionProfile, out = {};
  const ignored = [...Object.keys(o).filter(k => !OVERRIDES.includes(k) || (['months', 'progression', 'state'].includes(k) && o[k] != null && !Number.isFinite(o[k]))), ...Object.keys(set).filter(n => !known(n) || (set[n] != null && !Number.isFinite(set[n]))).map(n => 'set.' + n)];
  const e = iv ? effect(iv, ignored) : null, active = !!e && s.now > e.from, before = active ? s.at(e.from) : null;
  for (const n of NAMES) {
    let v = s.values[n];
    if (active && n in e.rate) v += (e.rate[n] - 1) * (v - before[n]);
    if (active && n in e.delta) v += sample(e.delta[n].time, e.delta[n].values, s.now - e.from);
    out[n] = clamp(Number.isFinite(set[n]) ? set[n] : v);
  }
  const meta = { ...s.meta, intervention: iv ? { id: iv.id, label: iv.label, kind: e.kind, active, notice: NOTICE } : null };
  const byHand = NAMES.filter(n => Number.isFinite(set[n])); if (byHand.length) { meta.byHand = byHand; for (const k of ['measured', 'proxy', 'derived', 'filled', 'held']) if (meta[k]) meta[k] = meta[k].filter(n => !byHand.includes(n)); }
  if (ignored.length) meta.ignored = ignored; return Object.defineProperty(out, 'meta', { value: meta });
}
