// The time-scale notes (film/timescale.js) and the fact-check sheet (film/references.js). Writes to out/timescale/.
//   python tools/soma.py script tests/timescale.js                                    rules, sheet and pictures (a few seconds)
//   python tools/soma.py script tests/timescale.js --args "view=labels only=path"   do the notes stay clear of the real labels and of the points they name, wide and upright? Builds the real scenes: about a minute for all.
//   In the film the overlay is told to keep labels out of the note's box (film/film.js); "keep":false shows what would happen without that
// Views: notes refs review look labels. No view = the first four. `review` = answered is not approved, and an answer counts only for what was judged (film/references.js, tools/review-packet.js)
// A shot named in "only" must load, or the run ends with FAIL. Without "only", notes that could not be checked are named in the last line.
import { rng } from '../engine/math.js';

/** Seconds a note may cover the point a label stands for. Longer, and the name points at nothing. */
const HIDDEN = .2;
/** Seconds a title card and a note may be on screen together while one leaves and the other comes. With the caption below they would be three texts at once. */
const BESIDE = .2;
const SIZES = ['1920x1080', '960x540', '1080x1920'], paint = (w, h) => { const c = new OffscreenCanvas(w, h); return [c, c.getContext('2d', { willReadFrequently: true })]; };
const hit = (a, b, pad = 0) => Math.min(a.x1, b.x1) + pad > Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) + pad > Math.max(a.y0, b.y0);
/** The longest time a duration can mean, in thousandths of a second. The notes on signal time must stay in this order. */
const atMost = s => { const n = +(/about (\d+) thousandths/.exec(s) || [])[1]; return n || ({ 'far less than a thousandth of a second': .1, 'less than a thousandth of a second': 1, 'about a tenth of a second': 100 })[s]; };
/** What the label view really looked at. shots = {id: why it was not loaded, or null}, frames = {note id: frames checked}. */
function coverage({ notes, only = null, shots, frames }) {
  const fail = [], unchecked = [];
  for (const id of only || []) if (!notes.some(n => n.shot === id)) fail.push(`${id}: no such shot, or it has no note`); else if (shots[id] !== null) fail.push(`${id}: was asked for but not checked (${shots[id] || 'never tried'})`);
  for (const n of notes) if ((!only || only.includes(n.shot)) && !frames[n.id]) unchecked.push(n.id);
  if (!fail.length && !Object.values(frames).some(Boolean)) fail.push('not a single frame was checked'); return { fail, unchecked };
}
/** A loud, colourful picture: the worst case for reading. */
function wild(g, W, H, seed = 1) {
  const r = rng(seed), col = ['#ff7a3d', '#ffd166', '#17c3b2', '#5b6cff', '#ff4f8b', '#fff3d6', '#2b1055', '#9be564', '#0b132b', '#ff9ecb'], k = Math.min(W, H) / 1080, bg = g.createLinearGradient(0, 0, W, H); bg.addColorStop(0, col[seed % 10]); bg.addColorStop(.5, col[(seed + 4) % 10]); bg.addColorStop(1, col[(seed + 7) % 10]); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 60; i++) { const x = r() * W, y = r() * H, R = (60 + r() * 260) * k, a = g.createRadialGradient(x - R * .3, y - R * .3, 0, x, y, R), c = r.pick(col); a.addColorStop(0, '#fffa'); a.addColorStop(.25, c + 'dd'); a.addColorStop(1, c + '00'); g.fillStyle = a; g.fillRect(x - R, y - R, 2 * R, 2 * R); }
}

const VIEWS = {
  /** The rules that keep the three clocks apart, and the drawing itself. */
  async notes({ S, F, O, fail, log }) {
    const { TIMES, KINDS, noteAt, noteBox, drawTimescale } = S, { SHOTS, CUE, DURATION, LINES } = F, ids = new Set(); let seconds = 0;
    TIMES.forEach((n, i) => {
      const K = KINDS[n.kind], s = SHOTS.find(s => s.id === n.shot), p = TIMES[i - 1]; if (!K) return fail(`${n.id}: unknown kind`); if (ids.has(n.id)) fail(`${n.id}: used twice`); ids.add(n.id); seconds += n.to - n.from;
      if (!s || n.from < s.start || n.to > s.end) fail(`${n.id}: ${n.from}-${n.to} is not inside shot ${n.shot}`); if (n.to - n.from < 3) fail(`${n.id}: too short to read`); if (p && n.from < p.to + (p.kind === n.kind ? .3 : .5)) fail(`${n.id} comes too soon after ${p.id}`);
      if (!K.units.test(n.real)) fail(`${n.id}: "${n.real}" does not use the units of ${n.kind}`); if (K.never.test(n.real)) fail(`${n.id}: "${n.real}" uses the units of another clock`); if (n.text !== `${n.scope}, ${/not known/.test(n.real) ? K.unknown : K.shown}: ${n.real}.` || !/^[A-Z]/.test(n.scope)) fail(`${n.id}: wording is not the fixed one`);
      if (/\d+ (left|to go|remain)|countdown|surviv|die|death/i.test(n.text)) fail(`${n.id}: reads like a countdown`); if (!(n.scale === null || (n.scale > 0 && n.scale < 1e9))) fail(`${n.id}: scale`); if (n.scale !== null && (n.ref.status !== 'verified' || n.species !== 'human')) fail(`${n.id}: a scale needs a verified human value`);
      if (!n.species || !n.why || !n.ref?.title || !/^https:\/\/\S+$/.test(n.ref.url) || !['verified', 'abstract-only', 'unverified'].includes(n.ref.status)) fail(`${n.id}: source is incomplete`); if (/never|speeded/i.test(K.shown) && n.kind !== 'disease') fail(`${n.id}: closing words`);
    });
    // every source of a note is complete, and the first one is the one behind the words on screen
    for (const n of TIMES) { if (n.refs?.[0] !== n.ref) fail(`${n.id}: refs must start with ref`); for (const r of n.refs || []) if (!r?.title || !/^https:\/\/\S+$/.test(r.url) || !['verified', 'abstract-only', 'unverified'].includes(r.status)) fail(`${n.id}: a source is incomplete`); }
    // signal times keep their real order: the gap is quicker than the pulse, the pulse quicker than the whole way
    const byId = Object.fromEntries(TIMES.map(n => [n.id, n])), order = ['one-leap', 'crossing', 'one-pulse', 'brain-to-hand', 'twitch'].map(id => [id, atMost(byId[id]?.real)]); order.forEach(([id, v], i) => { if (!(v > 0)) fail(`${id}: "${byId[id]?.real}" is not in the list of known durations`); if (i && !(v > order[i - 1][1])) fail(`${id} reads as no slower than ${order[i - 1][0]}`); });
    // the time ALS takes is never given as one plain number of months: it varies, or nobody knows. The rescue is the only exception
    for (const n of TIMES) if (n.kind === 'disease' && n.id !== 'new-branches' && !['months to years, varies by person', 'time not known in people'].includes(n.real)) fail(`${n.id}: "${n.scope}: ${n.real}" does not say that it varies or is not known`);
    // every note names what it times, and an unknown duration may not be called speeded up
    for (const n of TIMES) { if (/^(this|these|the) (step|changes?|rescue)$/i.test(n.scope)) fail(`${n.id}: "${n.scope}" does not say what is timed`); if (/not known/.test(n.real) && (!n.shown || /speed|slow/.test(n.shown))) fail(`${n.id}: nobody knows how long this takes, so "${n.shown}" claims too much`); }
    // words on screen may not be narrower than the sums behind them, and a fitted curve may not be told as something seen
    for (const n of TIMES) if (n.kind === 'transport') { const d = Math.max(...[...n.why.matchAll(/(\d+) days/g)].map(m => +m[1])); if (d > 14 && !/\bto weeks\b/.test(n.real)) fail(`${n.id}: says "${n.real}", but its own sum goes up to ${d} days`); }
    for (const n of TIMES) if (/\b13\b.*months/.test(n.why) && !(/models?/.test(n.why) && /assumed/.test(n.why))) fail(`${n.id}: gives a modelled time as if it had been observed`);
    // the bookkeeping of the label view: a shot that did not load never counts as checked
    { const notes = [{ id: 'a', shot: 'x' }, { id: 'b', shot: 'y' }], c = o => coverage({ notes, ...o }), say = (o, bad, un) => { const r = c(o); if (!!r.fail.length !== bad || r.unchecked.join() !== un) fail(`coverage(${JSON.stringify(o)}) says ${JSON.stringify(r)}`); };
      say({ shots: { x: null, y: null }, frames: { a: 9, b: 9 } }, false, ''); say({ shots: { x: null, y: 'broken' }, frames: { a: 9 } }, false, 'b'); say({ only: ['x', 'y'], shots: { x: null, y: 'broken' }, frames: { a: 9 } }, true, 'b'); say({ only: ['x'], shots: { x: null }, frames: { a: 9 } }, false, ''); say({ only: ['z'], shots: {}, frames: {} }, true, ''); say({ shots: { x: 'broken', y: 'broken' }, frames: {} }, true, 'a,b'); }
    for (const id of S.SKIP_TALL) { const i = TIMES.findIndex(n => n.id === id); if (i < 1 || !TIMES.slice(0, i).some(n => n.kind === TIMES[i].kind && n.real === TIMES[i].real)) fail(`${id}: may only be left out of vertical video if an earlier note gives the same time`); }
    for (const f of ['shown', 'color']) if (new Set(Object.values(KINDS).map(k => (f === 'color' ? k.color() : k[f]))).size !== 3) fail(`two clocks share the same ${f}`);
    // a beat that runs on one clock never carries a note of the other
    const on = { signal: ['cortexFires', 'signalReachesCord', 'lowerFires', 'signalReachesHand', 'neuronFires', 'pulseLeaves', 'axonPulse', 'axonPulse2', 'pulseArrives', 'vesiclesFuse', 'receptorsOpen', 'muscleFires', 'unitFires', 'unitContracts', 'handCloses', 'unanswered', 'rescueContracts', 'twitch'], disease: ['tdpLeaves', 'clumps', 'mitoFail', 'gliaReact', 'stall', 'starve', 'letGo', 'sproutStarts', 'reconnect', 'lossBegins', 'atrophy', 'regionsDim', 'upperToo'] };
    for (const k in on) for (const c of on[k]) { const n = noteAt(CUE[c]); if (n && n.kind !== k) fail(`${c} runs on ${k} time but carries a ${n.kind} note`); }
    for (let f = 0; f <= DURATION * 60; f++) { const t = f / 60, n = noteAt(t), a = TIMES.filter(n => t >= n.from && t < n.to).length; if (a > 1) { fail(`two notes at ${t}`); break; } if (n && !(n.alpha >= 0 && n.alpha <= 1)) fail(`alpha at ${t}`); if (!!n !== !!a) fail(`noteAt at ${t}`); }
    for (const n of TIMES) if (noteAt(n.from).alpha > 1e-9 || noteAt(n.to - 1e-6).alpha > 1e-3 || noteAt((n.from + n.to) / 2).alpha < 1) fail(`${n.id}: does not fade in and out`);
    for (const size of SIZES) {
      const [W, H] = size.split('x').map(Number), o = { width: W, height: H }, ov = O.createOverlay(o), [c, g] = paint(W, H), shot = t => { g.clearRect(0, 0, W, H); drawTimescale(g, t, o); return g.getImageData(0, 0, W, H).data; }; let ms = 0, near = 1e9; const both = {};
      for (const n of TIMES) for (let t = n.from; t < n.to; t += .1) { const b = noteBox(t, o), skip = H > W && S.SKIP_TALL.includes(n.id); if (!b !== skip) { fail(`${size} ${n.id}: ${skip ? 'should be left out' : 'is missing'}`); break; } if (!b) break; const d = ov.debug(t, { lines: LINES, cue: CUE }); if (b.x0 < d.safe.x0 - .5 || b.x1 > d.safe.x1 + .5 || b.y0 < d.safe.y0 - .5 || b.y1 > d.captionTop) { fail(`${size} ${n.id}: outside the safe area`); break; } const q = d.cards.find(q => q.pres > .02 && hit(b, q, 12)); if (q) { fail(`${size} ${n.id}: over a title card at ${t.toFixed(1)}`); break; } for (const q of d.cards) { if (q.y0 < b.y1) near = Math.min(near, b.x0 - q.x1); if (q.ink > .1 && b.alpha > .1) (both[n.id] ||= []).push(t); } }
      for (const id in both) { const T = both[id]; if (T.length * .1 > BESIDE + .01) fail(`${size} ${id}: stands beside a title card for ${(T.length * .1).toFixed(1)} s from t=${T[0].toFixed(1)}, at most ${BESIDE} s is allowed. Move the note (film/timescale.js) or shorten the card (CARDS in engine/overlay.js)`); }
      // the ink must stay inside the box (plus its soft shade), the same t must give the same pixels, and the canvas state must come back
      const n = TIMES[0], t = (n.from + n.to) / 2, a = shot(t).slice(), b = noteBox(t, o), k = Math.min(W, H) / 1080; let out = 0; for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (a[(y * W + x) * 4 + 3] > 200 && (x < b.x0 - 3 * k || x > b.x1 + 3 * k || y < b.y0 - 4 * k || y > b.y1 + 4 * k)) out++; if (out) fail(`${size}: ${out} solid pixels outside the box`);
      shot(TIMES[7].from + 2); shot(3); const e = shot(t); if (a.some((v, i) => v !== e[i])) fail(`${size}: not the same picture twice`); if (shot(3).some(v => v)) fail(`${size}: draws when there is no note`);
      g.setTransform(2, 0, 0, 2, 5, 7); g.globalAlpha = .5; drawTimescale(g, t, o); if (g.getTransform().a !== 2 || g.getTransform().e !== 5 || g.globalAlpha !== .5 || g.shadowBlur !== 0) fail(`${size}: canvas state is not put back`); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1;
      const s = performance.now(); for (const n of TIMES) shot(n.from + 1.5); ms = (performance.now() - s) / TIMES.length; await log(`${size}: box ${Math.round(b.x0)},${Math.round(b.y0)} to ${Math.round(b.x1)},${Math.round(b.y1)}, nearest title card ${near > 1e8 ? 'none' : Math.round(near) + ' px away'}, ${ms.toFixed(1)} ms with readback`);
    }
    await log(`${TIMES.length} notes, ${seconds.toFixed(1)} s of ${DURATION} s: ${Object.keys(KINDS).map(k => `${TIMES.filter(n => n.kind === k).length} ${k}`).join(', ')}`);
  },

  /** The fact-check sheet: complete, well-formed, and the checker really finds mistakes. Saves the sheet for the reviewer. */
  async refs({ S, R, F, fail, log, save }) {
    const { CHECKS, REFS, validate, toMarkdown, SCENES, codeOf, stateLine } = R, bad = validate(), n = f => CHECKS.filter(f).length; bad.forEach(fail);
    for (const l of F.LINES) if (n(c => c.line === l.id) !== 1) fail(`line ${l.id} is checked ${n(c => c.line === l.id)} times`); for (const s of F.SHOTS) if (!n(c => c.shot === s.id)) fail(`shot ${s.id} is not covered`); for (const s of SCENES) if (!n(c => c.scene === s)) fail(`scene ${s} is not covered`);
    const urls = new Map(); for (const [k, r] of Object.entries(REFS)) { if (!/^https:\/\/(pmc\.ncbi\.nlm\.nih\.gov\/articles\/PMC\d+\/|pubmed\.ncbi\.nlm\.nih\.gov\/\d+\/|doi\.org\/10\.\d{4,}\/\S+|openstax\.org\/books\/\S+)$/.test(r.url)) fail(`${k}: odd address ${r.url}`); if (urls.has(r.url)) fail(`${k} and ${urls.get(r.url)} are the same source`); urls.set(r.url, k); }
    const used = new Set(CHECKS.flatMap(c => c.refs.map(r => r.url))); for (const [u, k] of urls) if (!used.has(u)) fail(`source ${k} is never used`);
    if (new Set(CHECKS.map(codeOf)).size !== CHECKS.length) fail('two checks share a code');
    // break one thing at a time: each must be reported
    const c0 = CHECKS.find(c => c.line === 'n13'), swap = o => CHECKS.map(c => (c === c0 ? { ...c, ...o } : c)), broken = { 'a missing line': CHECKS.filter(c => c !== c0), 'other words than the film': swap({ claim: 'Something else entirely.' }), 'a bad url': swap({ refs: [{ title: 'x', url: 'htp:/nowhere', status: 'verified' }] }), 'an unknown status': swap({ refs: [{ ...c0.refs[0], status: 'sure' }] }), 'no source': swap({ refs: [] }), 'an unknown kind': swap({ kind: 'magic' }), 'half a review': swap({ review: { by: 'x', date: null, verdict: null, note: null } }), 'two questions in one': swap({ question: 'Is this right? Is it kind?' }), 'facts after the question': swap({ question: 'Is this right? It was seen in 97 %.' }), 'a shot without a check': CHECKS.filter(c => c.shot !== 'cord'), 'a forgotten beat': CHECKS.filter(c => !c.cues.includes('twitch')), 'a double id': [...CHECKS, c0], 'a low risk without an opened source': swap({ risk: 'low', refs: [{ ...REFS.neumann2006 }] }) };
    for (const k in broken) if (!validate(broken[k]).length) fail(`validate() does not notice ${k}`);
    const told = (c, re) => validate(CHECKS.map(q => (q === c0 ? c : q))).some(m => m.startsWith('n13:') && re.test(m));
    if (!told({ ...c0, question: 'Is "never hears the call" fair?' }, /does not say/)) fail('a question may quote words that left the film');
    const list = await (await import('../tools/review-packet.js')).today(), md = toMarkdown({ list }), hi = toMarkdown({ list, risk: 'high' }); for (const c of CHECKS) if (!md.includes(`### ${c.id} |`)) fail(`${c.id} is not on the sheet`); if (/undefined|NaN|\[object/.test(md)) fail('the sheet has holes'); if (!(hi.length < md.length) || /risk: (low|medium)/.test(hi)) fail('the short sheet is wrong');
    await save('out/timescale/review.md', new Blob([md], { type: 'text/markdown' }));
    const st = k => Object.values(REFS).filter(r => r.status === k).length, by = (key, v) => `${n(c => c[key] === v)} ${v}`; await log(`${CHECKS.length} checks: ${['voice', 'picture', 'time note'].map(v => by('of', v)).join(', ')}; risk ${['high', 'medium', 'low'].map(v => by('risk', v)).join(', ')}`); await log(`${R.KIND_NAMES.map(v => by('kind', v)).join(', ')}`); await log(`${Object.keys(REFS).length} sources: ${st('verified')} verified, ${st('abstract-only')} abstract-only, ${st('unverified')} unverified; ${Object.keys(broken).length + 1} planted mistakes, ${bad.length ? 'but the list itself has problems' : 'all found'}`); 
    // two studies that were once quoted with the wrong base or the wrong name: each number with what it was counted in, beside its own source
    const C = id => CHECKS.find(c => c.id === id), before = (c, cite, from = 0) => (c.doubt || '').slice(from, (c.doubt || '').indexOf(cite) + 1 || 0);
    for (const [id, cite, key, nums] of [['v-swelling', '(Delisle & Carpenter 1984)', '10.1016/0022-510x(84)90199-0', ['13 of 22', '12 of 22']], ['v-let-go', '(Bruneteau 2015)', '10.1002/acn3.179', ['45 of 228', '104 of the other 183']]]) {
      const c = C(id); if (!c.refs.some(r => r.title.includes(key))) fail(`${id}: the source ${key} is missing`); for (const x of nums) if (!before(c, cite).includes(x)) fail(`${id}: "${x}" does not stand before ${cite}`); }
    if (/of 22/.test(before(C('v-swelling'), '(Leigh 1989)', C('v-swelling').doubt?.indexOf('(Delisle')))) fail('v-swelling gives the numbers of Delisle & Carpenter to Leigh');
    for (const [f, k] of [['claims', 'hedge'], ['verdicts', 'why']]) { const d = await (await fetch(new URL(`../docs/research/${f}.json`, import.meta.url))).json(), x = Object.values(d).filter(Array.isArray).flat().find(v => v?.id === 'C20')?.[k] || ''; for (const y of ['45 of 228', '104 of the other 183']) if (!x.includes(y)) fail(`docs/research/${f}.json, C20: "${y}" is missing, so the percentages have no base`); }
    await log(`medical review, high risk: ${stateLine(list.filter(c => c.risk === 'high'))}`);
  },

  /** Answered is not approved. Every answer here is invented for the test, is never saved, and says so in its name. */
  async review({ R, fail, log }) {
    const { CHECKS, REVIEWS, VERDICTS, validate, toMarkdown, codeOf, recordOf, stateOf, stateLine } = R, P = await import('../tools/review-packet.js'), HIGH = CHECKS.filter(c => c.risk === 'high');
    if (Object.keys(REVIEWS).length) await log(`note: REVIEWS holds answers for ${Object.keys(REVIEWS).join(', ')}`);
    const seen = c => ({ ...c, review: [], seen: { screen: ['TDP-43 clumps'], pictures: { [c.id]: 'aaaaaaaaaaaa (960x540, 24 samples)' } } }), answer = (c, verdict, o = {}) => ({ ...c, review: { by: 'Test, not a real reviewer', date: new Date().toISOString().slice(0, 10), verdict, note: /change|wrong/.test(verdict) ? 'invented' : '', ...recordOf(c), ...o } });
    const is = (c, want, what) => { const s = stateOf(c); if (s.state !== want) fail(`${what}: ${s.state} (${s.why}), it should be ${want}`); return s; }, all = v => HIGH.map(c => answer(seen(c), v)), line = L => stateLine(L).split('.')[0], N = HIGH.length;
    // 1. only "correct" approves
    is(seen(HIGH[0]), 'open', 'no answer'); for (const [v, want] of [['correct', 'approved'], ['correct with change', 'open'], ['cannot judge', 'open'], ['wrong', 'blocked']]) { is(answer(seen(HIGH[0]), v), want, `answer "${v}"`); const got = line(all(v)); if (got !== `${want === 'approved' ? N : 0} of ${N} points approved, ${want === 'blocked' ? N : 0} blocked, ${want === 'open' ? N : 0} open`) fail(`all points "${v}": ${got}`); }
    // 2. it counts only for exactly what was judged
    const c0 = seen(CHECKS.find(c => c.id === 'n13')), ok = answer(c0, 'correct'), later = {
      'the question': { question: 'Is this another question?' }, 'the words on screen': { seen: { ...c0.seen, screen: ['TDP-43 outside the nucleus'] } }, 'the pictures': { seen: { ...c0.seen, pictures: { n13: 'bbbbbbbbbbbb (960x540, 24 samples)' } } },
      'the claim or its sources': { claim: 'A completely different sentence about TDP-43.' }, 'the claim or its sources ': { refs: c0.refs.slice(1) }, ' the claim or its sources': { kind: 'mouse' } };
    for (const v of VERDICTS) for (const k in later) { const c = { ...answer(c0, v), ...later[k] }, s = is(c, 'open', `"${v}" after a change of ${k.trim()}`); if (!s.why.includes(k.trim() + ' changed')) fail(`does not say that ${k.trim()} changed: ${s.why}`); if (!validate([c]).some(m => /n13: needs a new review/.test(m))) fail(`validate() is silent after a change of ${k.trim()}`);
      const md = toMarkdown({ list: [c] }); if (!md.includes('0 of 1 points approved') || !md.includes('needs a new review') || !md.includes('[ ] correct') || md.includes('**Approved:**')) fail(`the sheet still vouches for the point after a change of ${k.trim()}`); }
    is({ ...ok, seen: undefined }, 'open', 'the words and pictures of today are unknown'); is({ ...ok, seen: { ...c0.seen, pictures: { n13: null } } }, 'open', 'a picture of today has not been drawn'); if (codeOf({ ...c0, from: 1, to: 2, risk: 'low', doubt: 'x' }) !== codeOf(c0)) fail('moving a check in time changes its code');
    // 3. the record says what was judged, a change needs a note, and "wrong" weighs most
    const said = (c, re) => validate([c]).some(m => re.test(m)); if (validate([ok]).some(m => m.startsWith('n13:'))) fail('a complete review of today is not accepted: ' + validate([ok]).filter(m => m.startsWith('n13:')));
    for (const k of ['code', 'question', 'screen', 'pictures']) { const c = answer(c0, 'correct', { [k]: undefined }); if (!said(c, /does not say what was judged/)) fail(`a review without ${k} is accepted`); is(c, 'open', `a review without ${k}`); } if (!said(answer(c0, 'correct with change', { note: '' }), /needs a note/)) fail('a change without a note is accepted');
    const two = (a, b) => ({ ...c0, review: [answer(c0, a).review, answer(c0, b).review] }); is(two('wrong', 'correct'), 'blocked', 'one says wrong, one says correct'); is(two('correct with change', 'correct'), 'open', 'one asks for a change, one says correct'); is(two('cannot judge', 'correct'), 'approved', 'one cannot judge, one says correct');
    is({ ...later['the pictures'], ...{ ...c0, ...later['the pictures'], review: [answer(c0, 'correct with change').review, answer({ ...c0, ...later['the pictures'] }, 'correct').review] } }, 'approved', 'the change was made and looked at again');
    // 4. the page asks the very question that the record keeps, asks first and explains later, and its button hands over an entry that counts
    const { gather, pageHtml, versionOf } = P, G = await gather(); for (const m of G.bad) await log('[note] page:', m); for (const i of G.items) if (i.c.seen) for (const k in i.c.seen.pictures) i.c.seen.pictures[k] = 'aaaaaaaaaaaa (960x540, 24 samples)';
    if (G.items.length !== N) fail(`${G.items.length} points for the page, ${N} are high risk`); if (Object.values(G.Q.items).some(q => q.question)) fail('questions.json holds a second question: it belongs in film/references.js only');
    const f = document.createElement('iframe'); document.body.append(f); await new Promise(done => { f.onload = done; f.srcdoc = pageHtml(G, {}); }); const D = f.contentDocument, asked = G.items.filter(i => !i.stale), before = D.body.innerHTML.split('<h2>After your answers')[0];
    for (const i of G.items) { const box = D.querySelector(`[data-id="${i.c.id}"]`), p = box?.querySelector('.q p')?.textContent; if (!box || (!i.stale && p !== i.c.question)) fail(`${i.c.id}: the page asks "${p}"`); if (before.includes(i.q?.wording && i.q.wording.replace(/&/g, '&amp;')) || (i.c.doubt && before.includes(i.c.doubt.slice(0, 40)))) fail(`${i.c.id}: our own view stands before the answer`); }
    const nos = [...D.querySelectorAll('.after p > b:first-child')].map(b => b.textContent), want = [...D.querySelectorAll('[data-no]')].map(x => x.dataset.no + '.'); if (nos.join() !== want.join()) fail(`the evidence at the end is not in the order of the questions: ${nos.join(' ')}`);
    for (const i of asked) D.querySelector(`[name="${i.c.id}"][value="correct"]`).checked = true; D.querySelector('[name=who]').value = 'Test, not a real reviewer'; D.querySelector('[name=date]').value = new Date().toISOString().slice(0, 10); D.getElementById('go').click();
    const entries = new Function(`return {${D.getElementById('all').value.split('REVIEWS in film/references.js:')[1]}}`)(); f.remove(); if (asked.length && Object.keys(entries).length !== asked.length) fail(`the button hands over ${Object.keys(entries).length} entries for ${asked.length} answers`);
    for (const i of asked) { is({ ...i.c, review: entries[i.c.id] }, 'approved', `${i.c.id}, entry from the page`); is({ ...i.c, question: i.c.question.replace('?', ' today?'), review: entries[i.c.id] }, 'open', `${i.c.id}, asked differently later`); }
    // 5. a picture stays known only while the film code behind it is the same
    const read = change => async p => { const r = await fetch(new URL('../' + p, import.meta.url)), x = r.ok ? await r.text() : null; return p === change ? x + ' ' : x; }, v0 = await versionOf(['stress'], read()); if (v0 !== await versionOf(['stress'], read())) fail('the version of the same film code is not the same twice');
    for (const p of ['film/shots/stress.js', 'film/scenes/neuron.js', 'film/scenes/neuron/layout.js', 'engine/engine.js', 'engine/shaders.js', 'film/palette.js', 'film/tweaks.json']) if (v0 === await versionOf(['stress'], read(p))) fail(`a change in ${p} leaves the pictures of "stress" valid`); if (v0 !== await versionOf(['stress'], read('film/scenes/unit.js'))) fail('a change in the muscle scene touches the pictures of "stress"');
    await log(`review: ${N} high-risk points, ${asked.length} asked on the page, ${Object.keys(later).length * VERDICTS.length} later changes open a point again. ${stateLine(HIGH)}`);
  },

  /** Every note on a loud background, with title cards and captions, at three sizes. args.at, args.size. */
  async look({ S, F, O, args, png }) {
    for (const size of args.size ? [args.size] : SIZES) {
      const [W, H] = size.split('x').map(Number), ov = O.createOverlay({ width: W, height: H }), T = args.at || S.TIMES.map(n => n.from + Math.min(2.6, (n.to - n.from) * .5)), tall = H > W, cols = args.cols || (tall ? 5 : 3), z = args.zoom || (tall ? .34 : 640 / W), w = Math.round(W * z), h = Math.round(H * z), [c, g] = paint(w * cols, h * Math.ceil(T.length / cols)), [f, q] = paint(W, H); g.imageSmoothingQuality = 'high';
      T.forEach((t, i) => { wild(q, W, H, args.seed || 1 + i % 9); const o = ov.draw(t, { lines: F.LINES, cue: F.CUE }); S.drawTimescale(o.getContext('2d'), t, { width: W, height: H }); q.drawImage(o, 0, 0); g.drawImage(f, (i % cols) * w, Math.floor(i / cols) * h, w, h); });
      await png(c, args.out || 'look-' + size);
    }
    // the three marks and one note of each kind at full size, on light, dark and busy
    if (!args.at) { const pick = ['signal', 'transport', 'disease'].map(k => S.TIMES.find(n => n.kind === k)), [c, g] = paint(1860, 660), [f, q] = paint(1920, 1080); pick.forEach((n, i) => ['#fff4e2', '#0b132b', null].forEach((bg, j) => { if (bg) { q.fillStyle = bg; q.fillRect(0, 0, 1920, 1080); } else wild(q, 1920, 1080, 3 + i); S.drawTimescale(q, n.from + 2.5, { width: 1920, height: 1080 }); g.drawImage(f, 1250, 10, 620, 220, j * 620, i * 220, 620, 220); })); await png(c, 'marks'); }
  },

  /** The real labels on the real cameras, wide and upright: does a note touch one, or hide the point it names? args.only = [shot ids], args.size = one shape only. */
  async labels({ S, F, O, args, log, fail, left, Engine }) {
    const { realLabels } = await import('./type.js'), FPS = 30, real = await realLabels(new Engine(new OffscreenCanvas(64, 36), { width: 64, height: 36 }), [...new Set(S.TIMES.map(n => n.shot))].filter(id => !args.only || args.only.includes(id))), shots = Object.fromEntries(real.list.map(s => [s.id, real.failed[s.id] || null]));
    for (const id in real.failed) await log(`${id}: could not load (${real.failed[id]})`);
    for (const size of [args.size || ['1920x1080', '1080x1920']].flat()) {
      const [W, H] = size.split('x').map(Number), o = { width: W, height: H }, up = H > W, k = Math.min(W, H) / 1080, R = O.STYLE.label.ring * k, ov = O.createOverlay(o), seen = new Map(), frames = {}, notes = S.TIMES.filter(n => !(up && S.SKIP_TALL.includes(n.id)));
      const only = args.only?.filter(id => notes.some(n => n.shot === id) || !S.TIMES.some(n => n.shot === id)); if (only && !only.length) { for (const id of args.only) if (shots[id]) fail(`${size} ${id}: could not load (${shots[id]})`); await log(`${size}: ${args.only.join(', ')} has no note in this shape`); continue; }      // its only note is left out of upright video
      for (const n of notes) for (let f = Math.ceil(n.from * FPS); shots[n.shot] === null && f / FPS < n.to; f++) {
        const t = f / FPS, b = S.noteBox(t, o), d = ov.debug(t, { labels: real.at(t, up), lines: F.LINES, cue: F.CUE, keep: args.keep === false ? [] : [b] }); frames[n.id] = (frames[n.id] || 0) + 1;
        for (const a of d.labels) {
          const key = `${n.id} / "${a.text}"`, q = seen.get(key) || { touch: 0, under: 0, t: null, u: null, gap: 1e9, y0: 1e9, y1: 0, x0: 1e9, x1: 0 }; for (const e of ['x0', 'y0']) q[e] = Math.min(q[e], a[e]); for (const e of ['x1', 'y1']) q[e] = Math.max(q[e], a[e]); q.gap = Math.min(q.gap, Math.max(a.y0 - b.y1, b.x0 - a.x1)); seen.set(key, q);
          if (!(a.pres > .1 && b.alpha > .1)) continue; if (hit(a, b, 8)) { q.touch++; q.t ??= t; } if (hit({ x0: a.ax - R, x1: a.ax + R, y0: a.ay - R, y1: a.ay + R }, b)) { q.under++; q.u ??= t; }      // the ring around the point, not only its middle
        }
      }
      const c = coverage({ notes, only, shots, frames }), sec = n => (n / FPS).toFixed(2); c.fail.forEach(m => fail(`${size} ${m}`)); left.push(...c.unchecked.map(id => `${id} (${size})`));
      if (args.keep !== false) for (const [key, q] of seen) { if (q.touch) fail(`${size} ${key}: the note touches this label for ${sec(q.touch)} s from t=${q.t.toFixed(2)}`); if (q.under / FPS > HIDDEN) fail(`${size} ${key}: the note covers the point of this label for ${sec(q.under)} s from t=${q.u.toFixed(2)}, at most ${HIDDEN} s is allowed`); }
      await log(`${size}: ${Object.values(frames).reduce((a, b) => a + b, 0)} pictures of ${Object.keys(frames).length} notes checked`); for (const [key, q] of seen) await log(`  ${q.touch ? `TOUCH ${sec(q.touch)} s from t=${q.t.toFixed(2)}` : 'clear'}  ${key}  ${q.under ? `THE NOTE COVERS ITS POINT for ${sec(q.under)} s from t=${q.u.toFixed(2)} ` : ''}(nearest ${Math.round(q.gap)} px, label stays within ${['x0', 'y0', 'x1', 'y1'].map(e => Math.round(q[e])).join(' ')})`);
    }
  },
};

export default async function ({ job, log, save, Engine }) {
  const v = '?v=' + Date.now(), args = job.args || {}, S = await import('../film/timescale.js' + v), F = await import('../film/timing.js'), O = await import('../engine/overlay.js'), R = await import('../film/references.js'), bad = [], left = [], fail = m => { bad.push(m); };
  const png = async (c, name) => save(`out/timescale/${name}.png`, await c.convertToBlob({ type: 'image/png' }));
  for (const name of args.view ? String(args.view).split(',') : ['notes', 'refs', 'review', 'look']) await VIEWS[name]({ S, F, O, R, args, png, save, log, fail, left, Engine });
  for (const m of bad.slice(0, 40)) await log('FAIL ' + m); if (bad.length) throw new Error(`${bad.length} problems`); await log('PASS timescale' + (left.length ? `, but NOT CHECKED: ${left.join(', ')}` : ''));
}
