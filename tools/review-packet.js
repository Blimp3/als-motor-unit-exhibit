// Builds docs/review/high-risk-review.html: one page with every high-risk check of the film, for a neurologist to answer. The one place that knows what a reviewer has in front of them.
// Beside it high-risk-review-text.html: the same page without pictures, small enough for a message or a text tool. Its answers can object, but never approve.
// It only reads the film. Words, times and sources come from film/timing.js, film/shots, film/timescale.js and film/references.js.
// The questions stand beside the claims in film/references.js, once. docs/review/questions.json holds only what the page needs: the moment of each picture, and our own idea for clearer words.
//
//   python tools/soma.py script tools/review-packet.js --args "part=list"                         what is on the page, which questions no longer fit, and which pictures must be drawn again. Draws nothing
//   python tools/soma.py script tools/review-packet.js --args "part=state"                        how far the medical review is: approved, blocked or open, and why. Draws nothing
//   python tools/soma.py script tools/review-packet.js --args "part=pictures only=stress"         one picture per check, several where the check is about an order. `only` takes shots or check ids. These can run side by side:
//                                                      stress | transport | withdraw | rescue,loss | return                (samples=32 for the final ones, 24 is the default)
//   python tools/soma.py script tools/review-packet.js --args "part=page"                         puts both pages together. Stops if a picture is missing or older than the film. pictures=no makes only the small page,
//                                                      pictures=yes only the normal one. film=https://... puts the address of the film on the page. force=true leaves out missing pictures: those points cannot be answered then
//   python tools/soma.py script tools/review-packet.js --args "part=accept only=n13"              after reading or rewriting a question: "it fits the words of today"
//   python tools/soma.py script tools/review-packet.js --args "part=record only=n05 code=1a2b3c4d verdict=correct"
//                                                      an answer from paper: prints the entry for REVIEWS, with the answers that are there already. `code` is the one on the paper. verdict = correct | change | wrong | cannot
//   python tools/soma.py script tools/review-packet.js --args "part=join"                         when two people have answered and a point stands twice in REVIEWS: prints REVIEWS again, with all answers to one point in one list
//   python tools/soma.py script tools/review-packet.js --args "part=palm shot=hand"               three stills of the change into the hand (or shot=return). to=thumbMuscles tries another place, in memory only
//   python tools/soma.py script tools/review-packet.js --args "part=palm-sheet"                   all six on one sheet, with a cross where the subject of the handoff sits
//
// Everything is first made in out/packet/. If the local server may not write to docs/review/, the tool says which file to copy.
// An answer covers exactly what stood on the page: question, claim, sources, words on screen, narration and pictures. The button on the page prints the entry for REVIEWS in film/references.js with all of it.
// A picture is known by its fingerprint. It stays valid until the film code behind it changes. Then the picture has to be drawn again, and only if it really looks different is the point asked again.
import { SHOTS, LINES, CUE, HANDOFF } from '../film/timing.js';
import { CHECKS, OUTSIDE, codeOf, recordOf, reviewOf, stateOf, stateLine, isApproved, isSeen, faultsOf, notesOf, narrationAt, named, dayIn, useToday } from '../film/references.js';
import { noteAt, TIMES } from '../film/timescale.js';
import { CARDS } from '../engine/overlay.js';

const HOME = 'docs/review/', WORK = 'out/packet/', HIGH = CHECKS.filter(c => c.risk === 'high');
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const get = async (path, kind = 'json') => { const r = await fetch(new URL('../' + path + '?v=' + Date.now(), import.meta.url)); return r.ok ? r[kind]() : null; };

// ---- which picture is it -------------------------------------------------------------------------------------
const hash = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', typeof b === 'string' ? new TextEncoder().encode(b) : await b.arrayBuffer()))].slice(0, 6).map(v => v.toString(16).padStart(2, '0')).join('');
const texts = new Map(), textOf = p => { if (!texts.has(p)) texts.set(p, get(p, 'text')); return texts.get(p); };
const ALWAYS = ['engine/engine.js', 'engine/overlay.js', 'film/film.js', 'film/timescale.js', 'film/tweaks.json', 'film/audio/voice.json'];
/** One short code for everything that draws these shots: the shots, their scenes, the engine, the owner's edits, and all files that these import. */
export async function versionOf(ids, read = textOf) {
  const files = new Map(), todo = [...ALWAYS, ...ids.map(id => `film/shots/${id}.js`)]; for (const id of ids) for (const n of (await import(`../film/shots/${id}.js`)).scenes) todo.push(`film/scenes/${n}.js`);
  while (todo.length) { const p = todo.pop(); if (files.has(p)) continue; const x = await read(p); files.set(p, x ?? 'missing'); if (x && p.endsWith('.js')) for (const [, q] of x.matchAll(/\b(?:from|import)\s*['"](\.[^'"]+)['"]/g)) todo.push(new URL(q, 'http://x/' + p).pathname.slice(1)); }
  return hash([...files].sort((a, b) => (a[0] < b[0] ? -1 : 1)).flat().join('\n'));
}
const versions = new Map(), version = t => { const ids = shotsAt(t).map(s => s.id), k = ids.join(); if (!versions.has(k)) versions.set(k, versionOf(ids)); return versions.get(k); };
let onPage; const stored = async id => [await get(`${WORK}pictures/${id}.json`), (onPage ??= await get(HOME + 'pictures.json') || {})[id]].filter(Boolean);
/** The note about the drawn picture for this moment, or null when there is none that was made from the film of today. */
async function drawn(p) { const now = await version(p.t); return (await stored(p.id)).find(m => m.version === now && m.t === p.t && m.voice === p.voice && JSON.stringify(m.screen) === JSON.stringify(p.screen)) || null; }
/** The JPEG itself, read once: what is printed on the page is what the fingerprint was made from. null = there is no such file, or it is another picture. */
async function jpegOf(p, m) { const b = m && await get(`${WORK}pictures/${p.id}.jpg`, 'blob'); return b && b.size && m.look.startsWith(await hash(b)) ? b : null; }

// ---- what the viewer reads and hears at one moment ---------------------------------------------------------
/** Shots on screen at t: one, or two during a transition. */
const shotsAt = t => { const k = SHOTS.findIndex(s => t < s.end), s = SHOTS[k < 0 ? SHOTS.length - 1 : k]; return t < s.start + (s.in.dur || 0) && k > 0 ? [SHOTS[k - 1], s] : [s]; };
async function screenAt(t, half = []) {
  const out = []; for (const s of shotsAt(t)) for (const l of (await import(`../film/shots/${s.id}.js`)).labels || []) if (t >= l.from && t <= l.to) { out.push(l.sub ? `${l.text}, ${l.sub}` : l.text); if (t < l.from + .95) half.push(l.text); }
  const n = noteAt(t); if (n) { out.push(n.text); if (n.alpha < .98) half.push(n.text); } for (const c of CARDS) { const u = t - CUE[c.at] - (c.delay || 0); if (u > .5 && u < c.hold - .5) out.push(...c.rows.map(r => r[0])); } return out;
}
/** The narration line at t, by the word times of the recorded voice. Its caption stays for a moment after the last word (engine/overlay.js), so the line does too. */
function voiceAt(t, said) {
  const L = LINES.map(l => { const v = said?.lines.find(v => v.id === l.id); return { ...l, a: v?.start ?? l.at, b: v?.end ?? l.by }; }), now = L.find(l => t >= l.a && t <= l.b + .6); return now ? { id: now.id, text: now.text } : { id: null, text: null };
}
const plain = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** The narration of a point, but only if the recorded voice really says it. Otherwise null, and the point cannot be approved. */
export const spoken = (texts, said) => texts.length && texts.every(x => { const id = LINES.find(l => l.text === x)?.id, v = said?.lines.find(l => l.id === id); return v && plain(v.words.map(w => w.word).join(' ')) === plain(x); }) ? texts : null;
/** One frame cannot show an order. A question with `strip` gets one small picture for each step that the claim names after its colon, in the same order, or with a name of its own: [story beat, seconds, name]. */
async function stepsOf(c, q, said, wrong) {
  const own = q.strip.length && q.strip.every(s => s[2]), names = own ? q.strip.map(s => s[2]) : c.claim.replace(/^[^:]*:|\.$/g, '').split(',').map(s => s.trim()), out = [], end = Math.max(c.to, ...LINES.filter(l => c.also?.includes(l.id)).map(l => l.by));
  for (const [k, [cue, dt]] of q.strip.entries()) { const t = +(CUE[cue] + dt).toFixed(3), half = [], screen = await screenAt(t, half); if (!(t >= c.from && t <= end && t > (out[k - 1]?.t ?? 0))) wrong.push(`Step ${k + 1} at ${t} s is out of order or outside the check.`); if (half.length) wrong.push(halfThere(half, t)); out.push({ name: names[k] || '', t, screen, voice: voiceAt(t, said) }); }
  return { out, count: names.length };
}
/** The ids in REVIEWS as they are written, also those that stand there twice. */
function reviewKeys(src) {
  const body = src.split(/^export const REVIEWS = \{/m)[1] || '', keys = []; let depth = 0, last = null, end = body.length;
  for (const { 0: x, index: at } of body.matchAll(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[\w$-]+|[{}[\]():,]/g)) {
    if (/^\/[/*]/.test(x)) continue; if (/^[{[(]$/.test(x)) depth++; else if (/^[}\])]$/.test(x)) { if (--depth < 0) { end = at; break; } } else if (x === ':' && !depth && last) keys.push(last); last = /^["'`\w$]/.test(x) ? { id: x.replace(/^["'`]|["'`]$/g, ''), at, size: x.length } : null;
  } return { body: body.slice(0, end), keys };
}
/** Ids that stand twice in REVIEWS. JavaScript keeps only the last of them without a word, and an objection would be gone. */
export const twice = src => { const K = reviewKeys(src).keys.map(k => k.id); return [...new Set(K.filter((k, i) => K.indexOf(k) !== i))]; };
/** REVIEWS with all answers to one point in one list, in the order of the file. The very same answer pasted twice counts once. */
export function joined(src) {
  const { body, keys } = reviewKeys(src), out = {}; let s = '', from = 0; for (const [i, k] of keys.entries()) { s += body.slice(from, k.at) + JSON.stringify(`${i} ${k.id}`); from = k.at + k.size; }
  for (const [k, r] of Object.entries(new Function(`return {${s + body.slice(from)}\n}`)())) { const L = out[k.replace(/^\d+ /, '')] ||= []; for (const x of [r].flat()) if (!L.some(y => JSON.stringify(y) === JSON.stringify(x))) L.push(x); } return out;
}
const halfThere = (words, t) => `"${words.join('", "')}" is only half there at ${t} s, so another moment has to be chosen.`, quotes = s => `"${String(s).replace(/\.$/, '')}"`, beat = (id, [cue, dt]) => { if (!(cue in CUE)) throw new Error(`${id}: unknown story beat ${cue}`); return +(CUE[cue] + dt).toFixed(3); };
/** Everything about one high-risk check, joined with its moment on the page. `stale` says why the question may not be asked any more. `c.seen` = what the reviewer has in front of them. `questions` = other moments, for tests. */
export async function gather({ questions } = {}) {
  const Q = questions || await get(HOME + 'questions.json'), said = await get('film/audio/voice.json'); if (!Q) throw new Error('docs/review/questions.json is missing or not readable'); const bad = [], items = [];
  const again = twice(await textOf('film/references.js') || ''); if (again.length) throw new Error(`REVIEWS in film/references.js names ${again.join(', ')} twice, so only the last answer would count. Run part=join: it puts all answers to one point into one list`);
  for (const c of HIGH) {
    const q = Q.items[c.id]; if (!q) { bad.push(`${c.id}: no moment on the page yet. Add it to docs/review/questions.json`); items.push({ c: { ...c, seen: null }, t: c.from + (c.to - c.from) / 2, screen: [], voice: {}, stale: 'No picture has been chosen for it yet.' }); continue; }
    (q.strip || [q.at]).forEach(x => beat(c.id, x)); const wrong = [], S = q.strip && await stepsOf(c, q, said, wrong), steps = S?.out, half = [], old = [], t = steps ? steps[steps.length - 1]?.t ?? c.from : beat(c.id, q.at), screen = steps ? [...new Set(steps.flatMap(s => s.screen))] : await screenAt(t, half), voice = voiceAt(t, said), narration = spoken(c.narration, said), now = { claim: c.claim, narration: c.narration, screen };
    let stale = null; if (!steps && !(t >= c.from && t <= c.to)) wrong.push(`The picture at ${t} s lies outside the check (${c.from} to ${c.to} s).`); if (half.length) wrong.push(halfThere(half, t));
    if (!q.for) stale = 'It has not been confirmed that the question fits the words.'; else { if (q.for.claim !== c.claim) old.push(quotes(q.for.claim)); if (JSON.stringify(q.for.narration) !== JSON.stringify(c.narration)) old.push(`the narration ${(q.for.narration || ['(none)']).map(quotes).join(' ')}`); const [a, b] = [q.for.screen, screen].map(x => [...x].sort().join(' | ')); if (a !== b) old.push(quotes(a || '(nothing on screen)')); if (old.length) stale = `The question was written for other words: ${old.join(' and ')}.`; }
    if (steps && (!steps.length || steps.length !== S.count)) stale = `There are ${steps.length} pictures for ${S.count} steps.`; if (!narration) stale = 'The recorded voice does not say these words.'; if (wrong.length) stale = wrong.join(' ');
    if (stale) bad.push(`${c.id}: ${stale}`); const i = { c, q, t, screen, voice, now, stale, steps };
    const pictures = {}, F = framesOf([i]); for (const p of F) pictures[p.id] = (await drawn(p))?.look || null; i.c = { ...c, seen: { screen, narration, pictures, steps: S ? S.count : 1 } }; items.push(i);
  }
  for (const id in Q.items) if (!HIGH.some(c => c.id === id)) bad.push(`${id}: has a question but is not a high-risk check any more`);
  const outside = []; for (const o of Q.outside || []) {
    const text = (await import('../' + o.module)).atlas.info.find(i => i.anchor === o.anchor)?.[o.field], stale = !text || o.for !== text; if (stale) bad.push(`${o.id}: ${text ? 'written for other words' : 'the text is gone'}`); if (!OUTSIDE.includes(o.id)) bad.push(`${o.id}: add it to OUTSIDE in film/references.js, or its answers count as a mistake`);
    outside.push({ ...o, text, stale, c: { id: o.id, of: 'text', claim: text || '', narration: [], kind: o.kind, question: o.question, doubt: o.facts.join(' '), refs: o.refs, review: reviewOf(o.id), seen: { screen: [], narration: [], pictures: {} } } });
  }
  const order = Object.keys(Q.items); items.sort((x, y) => x.t - y.t || order.indexOf(x.c.id) - order.indexOf(y.c.id)); return { Q, items, outside, bad };
}
/** What a viewer can read between a and b, apart from the captions. */
async function screenDuring(a, b) {
  const out = []; for (const s of SHOTS) if (a < s.end + 1 && b > s.start) for (const l of (await import(`../film/shots/${s.id}.js`)).labels || []) if (a < l.to && b > l.from) out.push(l.sub ? `${l.text}, ${l.sub}` : l.text);
  for (const n of TIMES) if (a < n.to && b > n.from) out.push(n.text); for (const c of CARDS) { const u = CUE[c.at] + (c.delay || 0); if (a < u + c.hold && b > u) out.push(...c.rows.map(r => r[0])); } return [...new Set(out)];
}
/** All checks with `seen`. High risk: the pictures of the page. The others have no picture of their own: they are judged in the film, so the version of the film code stands for the picture. */
export async function today({ items } = {}) {
  items ||= (await gather()).items; const out = [], said = await get('film/audio/voice.json');
  for (const c of CHECKS) out.push(items.find(i => i.c.id === c.id)?.c || { ...c, seen: { screen: await screenDuring(c.from, c.to), narration: spoken(c.narration, said), pictures: { ['film, shot ' + c.shot]: 'code ' + await versionOf([c.shot]) } } }); return useToday(out);
}
const chosen = (items, only) => { const w = [only || []].flat(); return items.filter(i => !w.length || w.includes(i.c.id) || [i.t, ...(i.steps || []).map(s => s.t)].some(t => shotsAt(t).some(s => w.includes(s.id)))); };
/** Every picture the page needs. Each belongs to a check (`c`) and is chosen by its own shot, so the steps of a strip are drawn together with their neighbours. */
const framesOf = items => items.filter(i => i.q).flatMap(i => i.steps ? i.steps.map((s, k) => ({ c: i.c, id: `${i.c.id}-${k + 1}`, small: true, t: s.t, screen: s.screen, voice: s.voice.text })) : [{ c: i.c, id: i.c.id, t: i.t, screen: i.screen, voice: i.voice.text }]);

// ---- the page ----------------------------------------------------------------------------------------------
const KIND = { human: 'From studies and reviews about people.', 'human tissue': 'Seen in tissue taken from people.', cells: 'Seen in cells and animals.', mouse: 'Seen mostly in mice.', textbook: 'Textbook knowledge.', hypothesis: 'Our reading of overviews of the research. The order in the film is a way of telling the story.', illustrative: 'A drawing choice, based on overviews of the research.' };
const READ = [['verified', 'We opened the text'], ['abstract-only', 'We read only the abstract'], ['unverified', 'We could not confirm']];
const sources = c => READ.map(([k, say]) => { const R = c.refs.filter(r => r.status === k); return R.length ? `${say}: ${R.map(r => `<a href="${esc(r.url)}">${esc(r.title)}</a>`).join('<i>; </i>')}<i>.</i>` : ''; }).filter(Boolean).join(' ') || 'No source.';
/** Where the words of a time note come from. Sentences about the staging of the note help nobody here, and "as for the note X" becomes a point on this page. */
const basis = (c, no) => (c.basis || '').replace(/As for the note "([\w-]+)"\./, (_, id) => no['time-' + id] ? `The same evidence as for point ${no['time-' + id]}.` : '').split(/(?<=\.)\s+(?=[A-Z])/).filter(s => !/\b(The note leaves|It waits until|The note comes|see the notes)\b/.test(s)).join(' ');
const ANSWERS = [['correct', 'Yes'], ['correct with change', 'Yes, after a change'], ['wrong', 'No'], ['cannot judge', 'Cannot judge']];
/** A field that grows with its text, on screen and on paper: the copy of the text behind it (data-text) gives the height. */
const field = (say, name, long = say) => `<label class="n">${say} <span class="grow"><textarea name="${name}" rows="1" aria-label="${long}"></textarea></span></label>`;
const boxes = (id, no) => `<div class="a" role="radiogroup" aria-label="Answer to point ${no}">${ANSWERS.map(([v, s]) => `<label><input type="radio" name="${id}" value="${v}"> ${s}</label>`).join('')}</div>${field('Note', id + '-note', `Note for point ${no}`)}<p class="hint screen"></p>`;
const CSS = `
:root{color-scheme:light}*{box-sizing:border-box}body{margin:0 auto;padding:16px;max-width:1000px;background:#fff;color:#15202b;font:16px/1.45 system-ui,"Segoe UI",Roboto,Arial,sans-serif;overflow-wrap:break-word}
h1{font-size:1.65em;line-height:1.2;margin:.2em 0}h2{font-size:1.2em;margin:1.6em 0 .5em}h3{font-size:1.02em;margin:0 0 .35em}p{margin:.4em 0}a{color:#0b4f8a}ul{margin:.3em 0;padding-left:1.2em}
:focus-visible{outline:3px solid #0b4f8a;outline-offset:2px}
.top{border:1px solid #b9c4cf;border-radius:8px;padding:12px 16px;background:#f5f8fa}.item{border-top:2px solid #15202b;padding:12px 0 16px;break-inside:avoid}.row{display:grid;grid-template-columns:minmax(0,47%) minmax(0,1fr);gap:16px}
.strip{display:grid;grid-template-columns:repeat(var(--n),minmax(0,1fr));gap:8px 10px;margin-bottom:10px}figure{margin:0}figcaption{font-size:.8em;line-height:1.3;margin-top:3px}img{display:block;width:100%;height:auto;border-radius:4px}.w{margin:0;padding:0;list-style:none}.w li{margin:0 0 .3em}.w em{font-style:normal;font-weight:650}.w b{display:block;font-size:.78em;color:#4b5a68;font-weight:600}
.s{font-size:.8em;color:#36434f;line-height:1.4}.q{margin-top:10px;padding:10px 12px;border:1.5px solid #15202b;border-radius:6px}.q p{margin:0 0 .5em;font-size:1.08em;font-weight:650}.old{background:#fff3cd;border-style:dashed}.old p{font-weight:500;font-size:1em}.after p{margin:0 0 .7em}.after i{font-style:normal}
.q .hint,.hint{margin:8px 0 0;font-size:.9em;font-weight:500;color:#7a3b00}.hint:empty{display:none}
.a{display:flex;flex-wrap:wrap;gap:6px 26px}.a label{display:flex;align-items:center;gap:8px;min-height:32px}input[type=radio]{appearance:none;flex:none;width:22px;height:22px;margin:0;border:2px solid #15202b;border-radius:50%;background:#fff}input[type=radio]:checked{border-width:7px}
.n{display:flex;gap:8px;align-items:baseline;margin-top:6px}.grow{flex:1;min-width:0;display:grid}.grow>textarea,.grow::after{grid-area:1/1;min-width:0;width:100%;margin:0;padding:2px 0;border:0;border-bottom:1px solid #15202b;border-radius:0;background:none;color:inherit;font:inherit;white-space:pre-wrap;overflow-wrap:anywhere}.grow>textarea{overflow:hidden;resize:none}.grow::after{content:attr(data-text) " ";visibility:hidden}
input[type=date]{flex:1;min-width:0;border:0;border-bottom:1px solid #15202b;background:none;color:inherit;font:inherit;padding:2px 0;border-radius:0}.sign{display:grid;grid-template-columns:2fr 2fr 1.3fr;gap:18px;margin-top:20px}.sign .n{margin:0}
button{font:inherit;min-height:44px;margin:0 8px 8px 0;padding:8px 14px;border:1.5px solid #15202b;border-radius:6px;background:#fff;color:inherit}#all{width:100%;height:12em;font:13px/1.4 monospace;margin-top:8px}.id{font-weight:400;font-size:.8em;color:#4b5a68}#count a{display:inline-flex;align-items:center;justify-content:center;min-width:44px;min-height:44px}[hidden],.day{display:none}
@media(max-width:640px){.row{grid-template-columns:1fr;gap:10px}.strip{grid-template-columns:repeat(2,minmax(0,1fr))}.sign{grid-template-columns:1fr}.a label{min-height:44px}.after a,.top a{display:inline-block;padding:11px 0;min-height:44px}.after{font-size:.9em}.after i{display:none}.grow>textarea,.grow::after{padding:8px 0}}
@page{size:A4;margin:11mm 12mm 14mm;@bottom-center{content:"The Message, review sheet, page " counter(page) " of " counter(pages);font:8pt system-ui,Arial,sans-serif}}
@media print{body{padding:0;max-width:none;font-size:9.6pt;line-height:1.34}a{color:inherit;text-decoration:none}.item{padding:6px 0 9px}.row{grid-template-columns:78mm 1fr;gap:5mm}.strip{grid-template-columns:repeat(var(--n),minmax(0,1fr))}.q{margin-top:6px;padding:6px 9px}.a label{min-height:0}input[type=radio]{width:13px;height:13px;border-width:1.5px;border-radius:2px}input[type=radio]:checked{border-width:6.5px}.n{margin-top:7px}.q .grow{min-height:2.9em}input[type=date]:invalid{color:transparent}::-webkit-calendar-picker-indicator{display:none}input[type=date]:valid{display:none}.day:not(:empty){display:block;flex:1;border-bottom:1px solid #15202b;padding:2px 0}.screen{display:none!important}.s{font-size:7.6pt}.sign,.top,.box{break-inside:avoid}h2{break-after:avoid}.after{break-before:page}}`;
/** Runs inside the page, on the reader's own device, and uses nothing from this file but `named`, which is handed in. Nothing is sent. Each entry carries what was judged: question, words on screen, narration, fingerprints of the pictures. */
function pageScript(named) {
  const $ = s => document.querySelector(s), all = s => [...document.querySelectorAll(s)], KEY = 'soma-review', SIGN = ['who', 'role', 'date'], small = document.body.dataset.pictures === 'no', made = document.body.dataset.made;
  const points = all('[data-rec]'), field = n => $('[name="' + n + '"]'), key = e => e.dataset.id + ' ' + e.dataset.code, note = e => field(e.dataset.id + '-note'), answer = e => e.querySelector('input:checked')?.value || '', line = s => s.replace(/\s*[\r\n]+\s*/g, ' / ').replace(/\|/g, '/').trim();
  let kept = true, collected = false;
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { kept = false; return {}; } };
  /** Answers to other versions of a point stay where they are: only a reader who presses Delete removes them. */
  const keep = () => {
    const o = read(), I = { ...o.items }; for (const e of points) if (answer(e) || note(e).value) I[key(e)] = { answer: answer(e), note: note(e).value }; else delete I[key(e)];
    try { localStorage.setItem(KEY, JSON.stringify({ sign: Object.fromEntries(SIGN.map(n => [n, field(n).value])), items: I })); kept = true; } catch { kept = false; }
  };
  const load = () => {
    const o = read(), I = o.items || {}; let n = 0; for (const e of points) { const x = I[key(e)]; if (x) n++; for (const r of e.querySelectorAll('input')) r.checked = r.value === x?.answer; note(e).value = x?.note || ''; } for (const f of SIGN) field(f).value = o.sign?.[f] || '';
    const old = Object.keys(I).length - n; $('#kept').textContent = (n ? n + (n > 1 ? ' answers' : ' answer') + ' from an earlier visit found on this device. ' : '') + (old ? old + (old > 1 ? ' answers belong' : ' answer belongs') + ' to another version of this page. Kept, but not used here. ' : '') + (kept ? 'Your answers stay in this browser, on your own device only. On a shared computer, please delete them at the end of the page.' : 'This browser does not keep your answers. They are lost when you close the page, so please copy them first.');
  };
  const write = () => {
    const v = n => line(field(n).value), o = ['High-risk review of the film The Message' + (small ? ', page without pictures: these answers can object, but a yes does not approve a point of the film' : ''), 'Name: ' + v('who'), 'Role: ' + v('role'), 'Date: ' + v('date'), ''], E = [];
    for (const e of points) {
      const r = answer(e), n = note(e).value.trim(); o.push([e.dataset.no, e.dataset.id, 'code ' + e.dataset.code, r || 'no answer', line(e.querySelector('.q p').textContent), ...(n ? ['Note: ' + line(n)] : [])].join(' | '));
      if (r || n) E.push(JSON.stringify(e.dataset.id) + ': [' + JSON.stringify({ by: v('who'), ...(v('role') ? { role: v('role') } : {}), date: v('date'), verdict: r || 'no answer', note: n, made, ...JSON.parse(e.dataset.rec) }) + '],');          // a note without a tick goes along too: it may be an objection
    }
    $('#all').value = o.join('\n') + (E.length ? '\n\nFor REVIEWS in film/references.js:\n' + E.join('\n') : '');
  };
  const day = d => (!d ? 'the date' : d > new Date(Date.now() + 504e5).toISOString().slice(0, 10) ? 'a date that is not in the future' : d < made ? 'a date since this page was made (' + made + ')' : ''), who = s => (named(s) ? '' : s ? 'your name written in full' : 'your name');
  const say = s => { $('#msg').textContent = s; }, missing = () => [who(field('who').value.trim()), day(field('date').value)].filter(Boolean).join(' and '), loose = () => points.filter(e => !answer(e) && note(e).value.trim()).map(e => e.dataset.no).join(', ');
  const remind = () => (missing() ? ' Please add ' + missing() + ': without that a “Yes” cannot count.' : '') + (loose() ? ' You wrote a note but ticked no answer at ' + loose() + '. Please tick one there too.' : '');
  const show = () => {
    for (const t of all('.grow textarea')) t.parentNode.dataset.text = t.value; const open = points.filter(e => !answer(e)), c = $('#count'); $('.day').textContent = field('date').value;          // paper gets year-month-day: each browser shows dates in its own order
    for (const e of points) { const r = answer(e), n = note(e).value.trim(); e.querySelector('.hint').textContent = !r && n ? 'You wrote a note but ticked no answer. Please tick one.' : r === 'correct' && n ? 'You ticked “Yes” and wrote a note. The “Yes” counts only after we have read the note. If something has to change first, please tick “Yes, after a change”.' : /wrong|change/.test(r) && !n ? 'Please say in the note what should change.' : ''; }
    c.textContent = points.length - open.length + ' of ' + points.length + ' questions answered.' + (open.length ? ' Still open: ' : ''); for (const e of open) { const a = document.createElement('a'); a.href = '#' + e.id; a.target = '_self'; a.textContent = e.dataset.no; a.onclick = x => { x.preventDefault(); e.scrollIntoView(); e.querySelector('input').focus({ preventScroll: true }); }; c.append(a, ' '); }
    if (collected) write();
  };
  document.addEventListener('input', e => { if (!e.target.name) return; keep(); show(); if (collected) say('You changed something. The text below is new, so please copy it again.' + remind()); });
  addEventListener('storage', e => { if (e.key === KEY || e.key === null) { load(); show(); if (collected) say('Your answers were changed in another tab. The text below is new, so please copy it again.' + remind()); } }); addEventListener('beforeprint', show);          // another tab changed or deleted the answers: take that over, never write it back
  addEventListener('beforeunload', e => { if (!kept && points.some(answer)) e.preventDefault(); });
  $('#go').onclick = () => { collected = true; show(); $('#all').hidden = $('#copy').hidden = false; $('#all').select(); say('Your answers are in the box below. Copy that text into your message to us.' + remind()); };
  $('#copy').onclick = async () => { const t = $('#all'); let ok = true; try { await navigator.clipboard.writeText(t.value); } catch { t.select(); ok = document.execCommand('copy'); } say(ok ? 'Copied. Paste the text into your message to us.' : 'Copying did not work here. The text is marked: please copy it by hand.'); };
  $('#paper').onclick = () => { show(); print(); };
  $('#clear').onclick = () => { if (!confirm('Delete all answers and notes of this review from this browser?')) return; try { localStorage.removeItem(KEY); } catch { /* nothing was kept */ } load(); collected = false; $('#all').value = ''; $('#all').hidden = $('#copy').hidden = true; show(); say('Your answers are deleted from this browser.'); };
  load(); show();
}

/** Can this point be answered on this page? Not when the question is old, and not when the picture or the narration is missing. */
const askable = (i, small) => !i.stale && (small ? !!i.c.seen?.narration : isSeen(i.c));
/** One question with its boxes. The record of what was judged goes along, so that the button can hand it over. */
const askHtml = (i, no, small) => askable(i, small) ? `<div class="q"><p>${esc(i.c.question)}</p>${boxes(i.c.id, no)}</div>` : `<div class="q old"><p>No question here for now. ${esc(i.stale || 'Its picture is missing.')} Please skip this point.</p></div>`;
const tag = (i, no, small) => `id="p-${i.c.id}" data-id="${i.c.id}" data-no="${no}"${askable(i, small) ? ` data-code="${codeOf(i.c)}" data-rec="${esc(JSON.stringify(recordOf(i.c)))}"` : ''}`, codeHtml = (i, small) => `<span class="id">${i.c.id}, code ${askable(i, small) ? codeOf(i.c) : 'none yet'}</span>`;
const imgHtml = (pics, x, id, w) => pics[id] ? `<img alt="The finished frame at ${clock(x)}" width="${w}" height="${w * 9 / 16}" src="${pics[id]}">` : '<p class="s">No picture.</p>', titleAt = x => `“${esc(shotsAt(x).pop().title)}”`;
function itemHtml(list, no, pics) {
  const [i] = list, { c, t, steps } = i, small = !pics, two = list.length > 1, sub = k => `${no}${'abcdefgh'[k]}`, abc = k => two ? sub(k) + '. ' : '', read = c.seen?.screen || [], voices = list.map((x, k) => [x.c, k]).filter(([c]) => c.of === 'voice');
  const said = (c.seen?.narration || []).map(x => { const v = voices.find(([c]) => c.claim === x); return v ? `<em>“${esc(x)}”</em> (this line is checked${two ? ': ' + sub(v[1]) : ''})` : `“${esc(x)}”`; }).join('<br>') || 'Not known.';
  const words = `<ul class="w">
${list.some(x => x.c.of === 'picture') ? `<li><b>What the picture${steps ? 's show, in this order' : ' shows'} (this is checked)</b>${list.map((x, k) => x.c.of === 'picture' ? abc(k) + esc(x.c.claim) : '').filter(Boolean).join('<br>')}</li>` : ''}<li><b>Words on screen${steps ? ', in all pictures together' : ''}</b>${read.length ? read.map(x => { const k = list.findIndex(i => i.c.of === 'time note' && i.c.claim === x); return k < 0 ? esc(x) : `<em>${esc(x)}</em> (this note is checked${two ? ': ' + sub(k) : ''})`; }).join(steps ? ' / ' : '<br>') : 'Only the caption of the narration.'}</li><li><b>Narration around this moment</b>${said}</li></ul>`;
  const when = steps?.length ? `${clock(steps[0].t)} to ${clock(t)}, ${titleAt(steps[0].t) === titleAt(t) ? `scene ${titleAt(t)}` : `scenes ${titleAt(steps[0].t)} to ${titleAt(t)}`}` : `${clock(t)}, scene ${titleAt(t)}`;
  return `<section class="item"${two ? '' : ' ' + tag(i, no, small)}><h3>${no}. ${when} ${two ? '' : codeHtml(i, small)}</h3>${steps ? `<div class="strip" style="--n:${Math.max(2, Math.min(4, steps.length))}">${steps.map((s, k) => `<figure>${small ? '' : imgHtml(pics, s.t, `${c.id}-${k + 1}`, 480)}<figcaption>${k + 1}. ${esc(s.name)}, ${clock(s.t)}</figcaption></figure>`).join('')}</div>${words}` : small ? words : `<div class="row"><div>${imgHtml(pics, t, c.id, 960)}</div><div>${words}</div></div>`}
${two ? list.map((x, k) => `<div ${tag(x, sub(k), small)}><p>${abc(k)}${codeHtml(x, small)}</p>${askHtml(x, sub(k), small)}</div>`).join('') : askHtml(i, no, small)}</section>`;
}
/** Sources, doubts and our own wording. They stand behind all questions, because they would steer the answer. */
const soFar = c => stateOf(c).why.startsWith('nobody') ? '' : ` <b>So far:</b> ${esc(stateOf(c).why)}.`, idea = w => w ? ` <b>Our own idea for other words:</b> ${esc(w)}` : '';
const afterHtml = ({ c, q, full }, no) => `<p><b>${no[c.id]}.</b> ${/not known in people/.test(c.claim) ? '' : c.refs.length ? KIND[c.kind] || esc(c.kind) : 'A drawing choice.'} ${esc(c.doubt || '')} ${esc(basis(c, no))} ${sources(c)}${idea(q?.wording)}${soFar(full || c)}</p>`;
const outsideHtml = (o, no) => `<section class="item box" ${tag(o, no, true)}><h3>${no}. ${esc(o.where)} ${codeHtml(o, true)}</h3><p><b>The text:</b> ${o.text ? `“${esc(o.text)}”` : 'This text is not there any more.'}</p>${askHtml(o, no, true)}</section>`;
/** Two questions share one picture only if it really is one: the same moment, words, narration and fingerprint. */
const sameView = (a, b) => !a.steps && !b.steps && a.t === b.t && [a, b].map(i => JSON.stringify([i.c.seen?.screen, i.c.seen?.narration, Object.values(i.c.seen?.pictures || {})])).every((x, _, L) => x === L[0]);
/** pics: the pictures by name, or null for the small page. film: the address of the film, if there is one to give. made: the day of the page. No answer to it can be older. */
export function pageHtml({ items: all, outside: texts }, pics, film = '', made = dayIn(-12)) {
  const small = !pics, items = all.filter(i => !isApproved(i.c)).map(i => small && i.c.seen ? { ...i, full: i.c, c: { ...i.c, seen: { ...i.c.seen, pictures: {} } } } : i), outside = texts.filter(o => !isApproved(o.c)), gone = [...all, ...texts].map(i => i.c).filter(isApproved), blocks = [], no = {};       // a second round is shorter: what is approved is not asked again
  for (const i of items) { const B = blocks[blocks.length - 1]; if (B && sameView(B[0], i)) B.push(i); else blocks.push([i]); }
  blocks.forEach((B, k) => B.forEach((i, j) => { no[i.c.id] = B.length > 1 ? `${k + 1}${'abcdefgh'[j]}` : `${k + 1}`; }));
  const n = blocks.length, asked = items.filter(i => askable(i, small)).length + outside.filter(o => askable(o, true)).length, minutes = Math.max(5, Math.ceil(asked * .8 / 5) * 5), noted = notesOf(gone), some = (n, s) => `${n} ${s}${n === 1 ? '' : 's'}`;
  const what = n ? `${some(items.length + outside.length, 'point')} for a neurologist` : outside.length ? 'one text for a neurologist' : 'nothing left to ask', before = noted.length ? `<h3>Approved before, with a note</h3><ul>${noted.map(([id, x]) => `<li>${id}: ${esc(x)}</li>`).join('')}</ul>` : '';
  const state = `<p>“The Message” is an illustrated film of about three and a half minutes. It follows one motor neuron, in health and in ALS. It is a showcase for general viewers. <b>It is not medical advice.</b></p>
<p><b>State of the review: ${esc(stateLine([...all, ...texts].map(i => i.c)))}</b> These are the points that could mislead most if they were wrong.${gone.length ? ` ${gone.length} approved ${gone.length > 1 ? 'points are' : 'point is'} left out here.` : ''}</p>`;
  const page = (body, script = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>The Message: ${what}${small ? ', without pictures' : ''}</title><base target="_blank"><style>${CSS}</style></head><body data-pictures="${small ? 'no' : 'yes'}" data-made="${made}">
<h1>The Message: ${what}</h1>${body}${script}</body></html>`;
  if (!n && !outside.length) return page(`<div class="top">${state}<p><b>Every point is approved, so there is nothing to answer on this page.</b> When the film changes, the points that it touches are asked again.</p></div>${before ? `<section class="s">${before}</section>` : ''}`);
  return page(`<noscript><p><b>This view cannot keep or collect answers.</b> Please open the file in a browser, or print it and write on it.</p></noscript><div class="top">${state}
${small ? '<p><b>This is the small page, without pictures.</b> Here you can object to a sentence, a label or a note. A “Yes” does not approve a point of the film here, because you do not see what the film shows. If a question is about the picture itself, please tick “Cannot judge”, or open the page with the pictures: the file high-risk-review.html.</p>\n' : ''}<p><b>How to answer:</b> please ${small ? '' : 'look at the picture, '}read the words${small ? '' : ' beside it'}, and tick one box for each question. “Yes” means: right as it is. “Yes, after a change” means: the idea is right, but something has to change first. “No” means: this misleads. “Cannot judge” is a useful answer too, we then ask somebody else. Wherever something should change, please say what in the note. We read every note before a “Yes” counts. Please answer from what you know. Our sources, our own doubts and our ideas for other words come after the last question, so that they do not steer you.</p>
<p><b>Speed and smooth motion</b> cannot be judged from still pictures. Where a point is about a change, several pictures show its steps.${film ? ` Each point gives its time in the film, which is here: <a href="${esc(film)}">${esc(film)}</a>` : ' If a point depends on them, please tick “Cannot judge”, or ask us for the film.'}</p>
<p>${asked ? `<b>Time:</b> about ${minutes} minutes for ${some(asked, 'question')}. On paper: write on the page. On a screen: tick here, then press the button at the end.` : '<b>No question can be answered here for now.</b> The pictures or the questions have to be made again first.'}</p><p class="s screen"><b>Nothing is sent.</b> <span id="kept"></span></p></div>
${n ? `<h2>${n > 1 ? 'The points of the film, in film order' : 'The point'}</h2>` : ''}${blocks.map((B, k) => itemHtml(B, k + 1, pics)).join('\n')}
${outside.length ? `<h2>One text outside the film</h2>${outside.map((o, k) => outsideHtml(o, n + 1 + k)).join('\n')}` : ''}
<section class="box"><h2>Who answered</h2><div class="sign">${field('Name', 'who')}${field('Role', 'role')}<label class="n">Date <input type="date" name="date" required><span class="day"></span></label></div><p class="s">Thank you. An answer counts only with your name written in full and the date, and only for the question, the words and the pictures that you see on this page. The code beside each point stands for exactly these. If any of them changes later, we ask again instead of using an old answer. This page was made on ${made}.</p>
<div class="screen"><p id="count"></p><p><button id="go" type="button">Collect my answers as text</button><button id="copy" type="button" hidden>Copy the text</button><button id="paper" type="button">Print or save as PDF</button><button id="clear" type="button">Delete my answers from this device</button></p><p id="msg" class="hint" role="status"></p><textarea id="all" aria-label="Your answers as text" hidden readonly></textarea><p class="s">This page sends nothing. Please send us the copied text, or a PDF or photos of the printed pages. This file itself does not change when you tick a box, so sending it back would lose your answers.</p></div></section>
<section class="after s"><h2>After your answers: sources, our doubts, other words</h2><p>Please read this after you have answered. We looked up the sources ourselves and say for each one how far we read it.</p>${blocks.flat().map(i => afterHtml(i, no)).join('\n')}${outside.map((o, k) => `<p><b>${n + 1 + k}.</b> ${KIND[o.c.kind] || ''} ${esc(o.c.doubt)} ${sources(o.c)} ${esc(o.wording)}${soFar(o.c)}</p>`).join('\n')}${before}</section>`, `<script>(${pageScript})(${named})</script>`);
}

// ---- jobs --------------------------------------------------------------------------------------------------
const CHANGE = ['hand', 'return'], EARLY_MIDDLE_LATE = [.15, .5, .9];
export default async function ({ job, log, save, Engine }) {
  const a = { part: 'list', samples: 24, quality: .86, ...job.args };
  /** docs/review/ if the server allows it, otherwise out/packet/ with a line that says what to copy. */
  const deliver = async (name, blob) => { await save(WORK + name, blob); try { await save(HOME + name, blob); } catch { await log(`copy ${WORK}${name} to ${HOME}${name} (the local server may not write there itself)`); } };
  const film = async (size, only, overlay) => { const [W, H] = size.split('x').map(Number), cv = new OffscreenCanvas(W, H), E = new Engine(cv, { width: W, height: H }), { createFilm } = await import('../film/film.js'), f = await createFilm(E, { width: W, height: H, only, overlay }); for (const s of only) await f.loadShot(s); return { cv, E, f }; };
  const draw = ({ E, f }, t) => { f.renderAt(t, { samples: a.samples, frame: Math.round(t * 60), shutter: .5 / 60 }); const e = E.gl.getError(); if (e) throw new Error('WebGL error 0x' + e.toString(16)); };

  if (a.part === 'palm') {
    const to = SHOTS.findIndex(s => s.id === a.shot), s = SHOTS[to]; if (!CHANGE.includes(a.shot)) throw new Error('shot must be hand or return'); if (a.to) HANDOFF[a.shot] = { ...HANDOFF[a.shot], to: [a.to, a.radius ?? HANDOFF[a.shot].to[1]] };      // in this browser only, the file stays as it is
    const F = await film(a.size || '1920x1080', [SHOTS[to - 1].id, s.id], false), name = `palm-${a.shot}${a.to ? '-' + a.to : ''}`, notes = [];
    for (const [i, q] of EARLY_MIDDLE_LATE.entries()) {
      const t = +(s.start + q * s.in.dur).toFixed(3); draw(F, t); const L = F.f.layersAt(t), J = HANDOFF[a.shot], B = L[1].scene, at = n => { const p = F.E.toScreen(L[1].camera, B.anchor(n)); return [+p.x.toFixed(4), +p.y.toFixed(4)]; }, out = F.E.toScreen(L[0].camera, L[0].scene.anchor(J.from[0]));
      notes.push({ t, q, subject: J.to[0], cross: at(J.to[0]), outgoing: [+out.x.toFixed(4), +out.y.toFixed(4)], palm: at('handMuscles'), thumb: at('thumbMuscles') }); const png = await F.cv.convertToBlob({ type: 'image/png' }); await (a.to ? save(`${WORK}${name}-${i + 1}.png`, png) : deliver(`${name}-${i + 1}.png`, png)); await log(`${name} ${i + 1}:`, notes[i]);
    }
    return save(`${WORK}${name}.json`, JSON.stringify(notes));
  }
  if (a.part === 'palm-sheet') {
    const w = 960, h = 540, bar = 34, cv = new OffscreenCanvas(w * 2, (h + bar) * 3), g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    for (const [x, id] of CHANGE.entries()) { const name = `palm-${id}${a.to ? '-' + a.to : ''}`, notes = await get(`${WORK}${name}.json`); if (!notes) throw new Error(`run part=palm shot=${id} first`);
      for (const [y, n] of notes.entries()) { const img = await createImageBitmap(await get(`${WORK}${name}-${y + 1}.png`, 'blob')), X = x * w, Y = y * (h + bar) + bar; g.drawImage(img, X, Y, w, h);
        const [cx, cy] = [X + n.cross[0] * w, Y + n.cross[1] * h]; for (const [c, lw] of [['#000', 3], ['#fff', 1.2]]) { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { g.moveTo(cx + dx * 5, cy + dy * 5); g.lineTo(cx + dx * 26, cy + dy * 26); } g.stroke(); }
        g.fillStyle = '#15202b'; g.font = '600 17px system-ui'; g.fillText(`Into "${id}", ${['early', 'middle', 'late'][y]}, ${n.t.toFixed(2)} s. Cross: ${n.subject}`, X + 10, Y - 11); } }
    const png = await cv.convertToBlob({ type: 'image/png' }), name = `palm-sheet${a.to ? '-' + a.to : ''}.png`; return a.to ? save(WORK + name, png) : deliver(name, png);
  }

  if (a.part === 'join') {
    const src = await get('film/references.js', 'text'), R = joined(src), n = Object.values(R).flat().length, text = `export const REVIEWS = {\n${Object.entries(R).map(([id, L]) => `  ${JSON.stringify(id)}: [\n${L.map(r => `    ${JSON.stringify(r)},\n`).join('')}  ],\n`).join('')}};\n`; await save(WORK + 'reviews.js', new Blob([text], { type: 'text/javascript' }));
    return log(`${n} answers to ${Object.keys(R).length} points${twice(src).length ? `, joined: ${twice(src).join(', ')}` : ', no point stands twice'}. Put this in place of REVIEWS in film/references.js (also in ${WORK}reviews.js):\n${text}`);
  }
  const G = a.part === 'state' || a.part === 'record' ? await gather() : null;
  if (G) {
    const L = await today(G), T = G.outside.map(o => o.c), w = [a.only || []].flat(), pick = [...L, ...T].filter(c => w.length ? w.includes(c.id) || w.includes(c.shot) : c.risk === 'high' || c.of === 'text'); if (!pick.length) throw new Error('nothing matches only=' + w);
    if (a.part === 'state') {
      const H = [...L.filter(c => c.risk === 'high'), ...T]; for (const c of pick) { const s = stateOf(c); await log(`${c.id.padEnd(18)} ${s.state.padEnd(9)} ${s.why}`); for (const f of faultsOf(c)) if (f !== s.why) await log('[warn]', `${c.id}: ${f}`); }
      for (const [id, x] of notesOf(H)) await log('approved, but with a note:', id, x); const done = H.every(c => isApproved(c) && !faultsOf(c).length); return log(`High-risk points, and the text in the app: ${stateLine(H)} ${done ? `The medical review of these points is complete.${notesOf(H).length ? ' Some of them were approved with a note: read the list above before you say so in public.' : ''}` : 'Not finished: nothing may be shown to the public as medically reviewed.'}`);
    }
    const verdict = { correct: 'correct', change: 'correct with change', wrong: 'wrong', cannot: 'cannot judge' }[a.verdict], c = pick[0]; if (!verdict || pick.length > 1) throw new Error('write only=<one point> and verdict=correct, change, wrong or cannot');
    if (!isSeen(c)) throw new Error(`${c.id}: its pictures have not been drawn from the film of today, or its narration is not known. Run part=list only=${c.id}, then part=pictures only=${c.id}`);
    if (String(a.code).padStart(8, '0') !== codeOf(c)) throw new Error(`${c.id}: the paper has code ${a.code}, today it is ${codeOf(c)}. The film, the question or a source changed since the paper was printed. Keep the note, make a new page and ask again`);
    return log(`Copy this into REVIEWS in film/references.js${c.review.length ? `, in place of the entry ${c.id} that is there,` : ''} and fill in name, role, date and note:\n${JSON.stringify(c.id)}: ${JSON.stringify([...c.review, { by: '', role: '', date: '', verdict, note: '', ...recordOf(c) }])},`);
  }
  return pages(a, { log, save, deliver, film, draw });
}
async function pages(a, { log, save, deliver, film, draw }) {
  const G = await gather(), W = [a.only || []].flat(), pick = chosen(G.items, a.only), texts = G.outside.filter(o => !W.length || W.includes(o.id) || W.includes('outside')); if (!pick.length && !texts.length && a.part !== 'pictures') throw new Error('nothing matches only=' + W);
  if (a.part === 'accept') {
    for (const i of pick) if (i.q) { G.Q.items[i.c.id].for = i.now; await log(`${i.c.id}: "${i.c.question}" now belongs to`, i.now); }
    for (const o of texts) if (o.text) { G.Q.outside.find(x => x.id === o.id).for = o.text; await log(`${o.id}: "${o.question}" now belongs to`, o.text); }
    return deliver('questions.json', JSON.stringify(G.Q, null, 2).replace(/\[\s+("[^"]*"),\s+([-\d.]+)(?:,\s+("[^"]*"))?\s+\]/g, (_, x, y, z) => `[${x}, ${y}${z ? ', ' + z : ''}]`) + '\n');
  }
  if (a.part === 'pictures') {
    const w = [a.only || []].flat(), list = framesOf(G.items).filter(p => !w.length || w.includes(p.c.id) || shotsAt(p.t).some(s => w.includes(s.id))); if (!list.length) throw new Error('nothing to draw for only=' + w);
    const size = a.size || '960x540', F = await film(size, [...new Set(list.flatMap(p => shotsAt(p.t).map(s => s.id)))], true), made = new Map(); await document.fonts?.ready;
    for (const p of list) {                                     // two questions about one moment get the very same picture
      const v = await version(p.t), k = p.t + (p.small ? ' small' : ''); if (!made.has(k)) { draw(F, p.t); let cv = F.cv; if (p.small) { cv = new OffscreenCanvas(cv.width / 2, cv.height / 2); const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(F.cv, 0, 0, cv.width, cv.height); } made.set(k, await cv.convertToBlob({ type: 'image/jpeg', quality: a.quality })); }
      const b = made.get(k); await save(`${WORK}pictures/${p.id}.jpg`, b); await save(`${WORK}pictures/${p.id}.json`, JSON.stringify({ t: p.t, look: `${await hash(b)} (${size}, ${a.samples} samples)`, version: v, screen: p.screen, voice: p.voice }));
    }
    return;
  }
  if (a.part === 'page') {
    const which = whichPages(a.pictures), film = filmLink(a.film), say = async (name, html, more) => { await deliver(name, html); await log(`${name}: ${G.items.length} points, ${G.items.filter(i => askable(i, !more)).length} with a question, ${G.outside.length} outside, ${more || 'no pictures'}, ${(html.length / 1e6).toFixed(2)} MB`); };
    if (which.includes('text')) await say('high-risk-review-text.html', pageHtml(G, null, film));
    if (which.includes('pictures')) {
      const { pics, known, missing, bytes } = await picturesOf(G.items); if (missing.length && !a.force) throw new Error(`no picture from the film of today: ${missing.join(', ')}. Run part=pictures only=${missing.join(',')} first`); if (missing.length) await log('[warn]', `these points have no picture and cannot be answered: ${missing.join(', ')}`);
      await say('high-risk-review.html', pageHtml(G, pics, film), `pictures ${(bytes / 1e6).toFixed(2)} MB`); await deliver('pictures.json', JSON.stringify(known, null, 1) + '\n');
    } for (const b of G.bad) await log('[warn]', b); return;
  }
  for (const i of pick) await log(`${i.c.id.padEnd(18)} ${i.t.toFixed(2)} s ${shotsAt(i.t).pop().id.padEnd(10)} ${i.stale ? 'NO QUESTION' : 'ok'} | screen: ${i.screen.join(' / ') || '-'} | voice: ${i.voice.id || '-'} | ${i.c.question}`);
  for (const o of texts) await log(`${o.id}: ${o.stale ? 'NO QUESTION' : 'ok'} | ${o.text} | ${o.question}`); await log(`${HIGH.length} high-risk checks, ${G.bad.length} remarks`); for (const b of G.bad) await log('-', b);
  const again = pick.filter(i => Object.values(i.c.seen?.pictures || {}).some(p => !p)).map(i => i.c.id), files = []; for (const p of framesOf(pick)) if (!again.includes(p.c.id) && !files.includes(p.c.id) && !await jpegOf(p, await drawn(p))) files.push(p.c.id);
  if (again.length) await log(`Draw again, the film changed or there is no picture yet: part=pictures only=${again.join(',')}`); else if (pick.length) await log('The page has the pictures of the film of today.'); if (files.length) await log(`For a new page these files are missing in ${WORK}pictures/: part=pictures only=${files.join(',')}`);
}
/** The pictures for the page. Picture and fingerprint come from one and the same read. A point whose picture cannot be shown loses its fingerprint and with it the question: no picture, no approval, also with force. A new check without a moment has nothing to show yet: the page says so. */
export async function picturesOf(items, load = async p => { const m = await drawn(p); return [m, await jpegOf(p, m)]; }) {
  const pics = {}, known = {}, missing = []; let bytes = 0;
  for (const p of framesOf(items)) {
    const [m, b] = await load(p); items.find(i => i.c.id === p.c.id).c.seen.pictures[p.id] = b ? m.look : null; if (!b) { if (!missing.includes(p.c.id)) missing.push(p.c.id); continue; }
    bytes += b.size; known[p.id] = m; pics[p.id] = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); });
  } return { pics, known, missing, bytes };
}
/** film= : the address of the film for the page, or ''. A comma in it was read as a list. */
export function filmLink(x = []) { const s = [x ?? []].flat().join(','); if (s && !/^https?:\/\/[^\s"<>]+$/.test(s)) throw new Error(`film= needs the full address of the film, starting with https:// (it was "${s}")`); return s; }
/** Which of the two pages: pictures=no (small), yes (normal) or both, however it is written. */
export function whichPages(x = 'both') {
  const s = String(x).trim().toLowerCase(), w = /^(no|false|0|none|without|)$/.test(s) ? ['text'] : /^(yes|true|1|with)$/.test(s) ? ['pictures'] : /^(both|null)$/.test(s) ? ['text', 'pictures'] : null; if (!w) throw new Error(`pictures= takes no, yes or both (it was "${x}")`); return w;
}
