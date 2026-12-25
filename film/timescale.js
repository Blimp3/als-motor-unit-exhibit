// Time-scale notes: small notes in the upper right that say how long something takes in real life.
// The film shows three very different clocks: a nerve signal (thousandths of a second), supplies on the move (days) and ALS (months to years).
// They must never be mixed up. So each clock has its own colour, its own units, its own words for how it is shown and its own drawn mark:
//   signal     gold     seconds only       "shown slowed down"         a sharp spike
//   transport  blue     days               "only a few steps shown"    a parcel on a long track
//   disease    lilac    months and years   "shown speeded up"          a calendar page. Where nobody knows how long a step takes, we may not say "speeded up": then it reads "pace chosen for the film"
// Two lines, short enough to read at a glance on a phone: what is timed and how it is shown, then how long it takes in life.
// One note at a time. No countdowns, no running numbers, nothing that could be read as a forecast for one person.
//
// Everything is a pure function of time. To move a note change `from` / `to`, to change its words change `scope` / `real`.
// tests/timescale.js checks the rules above. film/references.js turns every note into an item on the fact-check sheet.
import { CUE } from './timing.js';
import { C } from './palette.js';
import { clamp, smooth, span, ease } from '../engine/math.js';
import { drawText, measureText } from '../engine/type.js';
import { STYLE } from '../engine/overlay.js';

/** What the three clocks look and sound like. `units` / `never` = words that must / must not appear in the duration (checked by the test). */
export const KINDS = {
  signal: { shown: 'shown slowed down', color: () => C.signal, units: /\bseconds?\b/, never: /day|week|month|year/ },
  transport: { shown: 'only a few steps shown', color: () => C.tubule, units: /\bdays?\b/, never: /second|month|year/ },
  disease: { shown: 'shown speeded up', unknown: 'pace chosen for the film', color: () => '#d6c8ff', units: /\bmonths?\b|\byears?\b|not known/, never: /second|day|week/ },
};

/** Sources used by the notes. status: 'verified' = the text was opened · 'abstract-only' · 'unverified'. film/references.js adds the rest. */
export const SOURCES = {
  boothman2026: { title: 'Boothman 2026, brain to hand muscle in 173 healthy adults, doi 10.1016/j.cnp.2026.11.001', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13814611/', status: 'verified' },
  openstax12_4: { title: 'OpenStax Anatomy & Physiology 2e, section 12.4', url: 'https://openstax.org/books/anatomy-and-physiology-2e/pages/12-4-the-action-potential', status: 'verified' },
  alanazy2020: { title: 'Alanazy 2020, nerve conduction in healthy adults, doi 10.17712/nsj.2020.1.20190067', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8015621/', status: 'verified' },
  devos2017: { title: 'De Vos & Hafezparast 2017, Neurobiol Dis, doi 10.1016/j.nbd.2017.02.004', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5536153/', status: 'verified' },
  thomas1990: { title: 'Thomas 1990, J Neurophysiol, doi 10.1152/jn.1990.64.4.1339', url: 'https://pubmed.ncbi.nlm.nih.gov/2258751/', status: 'abstract-only' },
  sleutjes2026: { title: 'Sleutjes 2026, motor units and hand function in 45 people with ALS and 11 with PMA, doi 10.1016/j.cnp.2026.06.012', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13351403/', status: 'verified' },
  pattle2023: { title: 'Pattle 2023, doi 10.1002/cjp2.297', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC9732680/', status: 'verified' },
  bilsland2010: { title: 'Bilsland 2010, PNAS, doi 10.1073/pnas.1006869107', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2996651/', status: 'abstract-only' },
  dantes1991: { title: 'Dantes & McComas 1991, Muscle Nerve, doi 10.1002/mus.880140506', url: 'https://pubmed.ncbi.nlm.nih.gov/1870632/', status: 'abstract-only' },
  yuen1997: { title: 'Yuen & Olney 1997, 10 people with ALS over 6 months, Neurology, doi 10.1212/wnl.49.2.573', url: 'https://pubmed.ncbi.nlm.nih.gov/9270599/', status: 'abstract-only' },
  rogozhin2008: { title: 'Rogozhin 2008 (mouse), J Physiol, doi 10.1113/jphysiol.2008.153569', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2538785/', status: 'verified' },
  smith1984: { title: 'Smith & Rosenheimer 1984 (rat), Exp Neurol', url: 'https://doi.org/10.1016/S0014-4886(84)90104-3', status: 'abstract-only' },
  brimijoin1979: { title: 'Brimijoin & Dyck 1979, human sural nerve in a dish, Exp Neurol', url: 'https://doi.org/10.1016/0014-4886(79)90195-X', status: 'unverified' },      // PubMed has no abstract
  breuer1987: { title: 'Breuer 1987, motor nerve from people with ALS, Neurology, doi 10.1212/wnl.37.5.738', url: 'https://pubmed.ncbi.nlm.nih.gov/2437494/', status: 'abstract-only' },
  bruneteau2015: { title: 'Bruneteau 2015, muscle samples of 9 people with ALS, doi 10.1002/acn3.179', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4402082/', status: 'verified' },
  wijesekera2009: { title: 'Wijesekera 2009, natural history of slower arm and leg forms of ALS, doi 10.1212/01.wnl.0000345041.83406.a2', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2821838/', status: 'verified' },
  he2022: { title: 'He 2022, 96 people whose ALS began in speech or swallowing, Neurol Sci, doi 10.1007/s10072-021-05556-w', url: 'https://pubmed.ncbi.nlm.nih.gov/34383162/', status: 'abstract-only' },
  gromicho2020: { title: 'Gromicho 2020, spread from region to region in 889 people with ALS, Ann Clin Transl Neurol, doi 10.1002/acn3.51098', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC7359118/', status: 'verified' },
  tam2003: { title: 'Tam & Gordon 2003 (rat), J Neurobiol, doi 10.1002/neu.10276', url: 'https://pubmed.ncbi.nlm.nih.gov/14556287/', status: 'abstract-only' },
  martineau2018: { title: 'Martineau 2018 (mouse), eLife, doi 10.7554/eLife.41973', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC6234026/', status: 'abstract-only' },
};

const RUN = CUE.signalReachesHand - CUE.cortexFires;                      // film seconds the message needs from brain to hand
/** `keys` = names in SOURCES. The first one carries the words on screen (`ref`), all of them go on the fact-check sheet (`refs`). */
const note = (id, shot, kind, from, to, scope, real, species, keys, why, scale = null) => {
  const K = KINDS[kind], shown = /not known/.test(real) ? K.unknown : K.shown, refs = [keys].flat().map(k => SOURCES[k]);
  return { id, shot, kind, from, to, scope, real, shown, text: `${scope}, ${shown}: ${real}.`, scale, species, ref: refs[0], refs, why };
};

/** The notes, in film order. `scale` = real seconds per film second, only where a measured human time covers exactly what we show; otherwise null.
 *  `why` = where the words come from and what is weak about them. It is not shown on screen. */
export const TIMES = [
  note('brain-to-hand', 'path', 'signal', CUE.lowerFires + .1, CUE.signalReachesHand + .95, 'Brain to hand', 'about 20 thousandths of a second', 'human', 'boothman2026',
    'Medians from 19.9 to 20.95 ms for three hand muscles, left and right, measured with a magnetic pulse over the brain. The scale is an average over the whole run: the film also waits a beat in the neck. The note comes when the second cell fires, stands until the light is in the hand and its muscles have lit up, and is gone before the first finger bends: the time measured is that of the message, not of the movement.', .020 / RUN),
  note('one-pulse', 'neuron', 'signal', CUE.neuronFires + .1, CUE.pulseLeaves + 2.6, 'One pulse', 'about 2 thousandths of a second', 'textbook', 'openstax12_4',
    'The textbook gives about 2 ms for a typical nerve cell. No measured value for a human motor neuron at body temperature was found.'),
  note('one-leap', 'axon', 'signal', CUE.axonPulse + .3, CUE.cutaway - .7, 'One leap', 'far less than a thousandth of a second', 'human speed, model spacing', 'alanazy2020',
    'Our own sum: 57.8 m/s covers about 58 mm in a thousandth of a second, and gaps lie about 1 mm apart (1.15 mm in a mammalian model), so a leap takes some 20 to 30 millionths of a second. In life many gaps are active at once.'),
  note('cargo-trip', 'axon', 'transport', CUE.cutaway + .35, CUE.cutaway + 9.5, 'The whole trip', 'days to weeks', 'mostly animals and cells', ['devos2017', 'brimijoin1979'],
    'Our own sum for fast transport, 50 to 400 mm a day over an assumed 0.7 m: 2 to 14 days. Human nerve in a dish: 1.8 mm an hour on average, about 16 days; '
    + 'only a part of the load was moving, at an estimated 7.2 mm an hour, about 4 days. Slow transport takes far longer. '
    + 'A single step is faster in life than on screen, so this note never says "speeded up". It stays as long as cargo is the subject: from the way in until the sleeve closes again, before the next gold pulse.'),
  note('crossing', 'junction', 'signal', CUE.vesiclesFuse - .3, CUE.muscleFires + .1, 'Crossing the gap', 'less than a thousandth of a second', 'mouse', ['rogozhin2008', 'smith1984'],
    'From the pulse in the nerve ending to the first answer of the muscle: 0.32 ms in mice (at room temperature) and 0.28 to 0.40 ms in rats. No direct value for the human gap was found. '
    + 'The time from wrist to hand muscle in people (2.6 to 3.0 ms) is not used here: it includes 7 cm of nerve.'),
  note('twitch', 'unit', 'signal', CUE.unitFires, CUE.unitFires + 3.1, 'One twitch', 'about a tenth of a second', 'human', 'thomas1990',
    'Thumb motor units: 35 to 80 ms to the peak, then 25 to 108 ms to half relaxed.'),
  note('illness', 'stress', 'disease', CUE.turn + 5.3, CUE.turn + 9.2, 'Loss of motor units', 'months to years, varies by person', 'human', ['sleutjes2026', 'dantes1991'],
    'Estimated from models in 45 people with ALS and 11 with PMA (a closely related illness): half of the motor units of a thumb muscle after about 13 to 21 months from the first symptoms, '
    + 'half of fine hand function after about 26 to 32. The starting values were assumed, and nobody was followed for more than 15 months. '
    + 'An older study of 123 people found that units halved about every six months in the first year and were lost more slowly later. The spread between people is wide.'),
  note('clumping', 'stress', 'disease', CUE.clumps + .5, CUE.clumps + 4.5, 'Clumping', 'time not known in people', 'human tissue', 'pattle2023',
    'No measurement was found of how long TDP-43 takes to clump in a living human motor neuron. The nearest human evidence is clumps in other tissue, for example skin or gut, a median of 12 months before the first symptoms. That comes from a handful of samples, with a range from 0 to 144 months.'),
  note('stalling', 'transport', 'disease', CUE.stall + .9, CUE.starve + .9, 'Stalling', 'time not known in people', 'mouse', ['bilsland2010', 'breuer1987'],
    'Slower transport before symptoms was seen in SOD1 mice. In motor nerve from people with ALS one study found slower traffic back to the cell but faster traffic outward. '
    + 'When or whether transport slows in most people with ALS is not known. The note comes when the label "Some cargo stalls" goes, so that nobody has to read the same thing twice at once.'),
  note('letting-go', 'withdraw', 'disease', CUE.letGo + .8, CUE.letGo + 4.1, 'Letting go', 'time not known in people', 'human tissue', ['bruneteau2015', 'martineau2018'],
    'The picture shows one contact. Muscle samples from 9 people with ALS show lost and rebuilt contacts, but a sample is a single moment and cannot say how long letting go takes. '
    + 'No such measurement in people was found. In living mice the branches of one neuron were lost one by one, starting weeks before its axon was gone. '
    + 'How fast whole motor units are lost is another question: see the notes "illness" and "loss".'),
  note('last-call', 'withdraw', 'signal', CUE.unanswered - .7, CUE.unanswered + 3.2, 'One pulse', 'about 2 thousandths of a second', 'textbook', 'openstax12_4',
    'Same words as when the cell first fired: here the picture changes from disease time back to signal time.'),
  note('new-branches', 'rescue', 'disease', CUE.sproutStarts + .2, CUE.reconnect - .2, 'Taking over the fibres', 'months', 'human', ['yuen1997', 'tam2003'],
    'The words time a whole muscle, not the one branch in the picture: in a hand muscle, more fibres per motor unit were measured at 3 and 6 months. In rats the neighbours took over silent fibres in the course of about a month. How fast one branch grows in people was not found.'),
  note('loss', 'loss', 'disease', CUE.lossBegins, CUE.lossBegins + 5.2, 'Loss of motor units', 'months to years, varies by person', 'human', 'sleutjes2026',
    'As for the note "illness". The note leaves before the muscle twitch, which runs on signal time.'),
];
/** Notes left out of vertical video, by id. None at the moment. "Then it spreads" has no note in either shape: the picture has moved on to the upper motor neurons there, a gold pulse on signal time is still running, and the note 'loss' has just said "months to years, varies by person". */
export const SKIP_TALL = [];

const FADE = .45;
/** The note on screen at film time t, with `alpha` 0..1 and `u` = seconds since it began. null when there is none. Pure. */
export function noteAt(t) {
  const n = TIMES.find(n => t >= n.from && t < n.to); if (!n) return null;
  return { ...n, u: t - n.from, alpha: smooth(n.from, n.from + FADE, t) * (1 - smooth(n.to - FADE, n.to, t)) };
}

// ---- drawing ------------------------------------------------------------------------------------------------
// Sizes in design pixels, as in engine/overlay.js: the short side of the frame is always 1080 of them.
export const LOOK = { scope: 34, scopeWeight: 660, shownWeight: 520, real: 39, realWeight: 600, mark: 74, gap: 20, line: 49, shade: .5 };
const plans = new Map();
/** Where things go for one frame size. The mark stands in the corner, at the same place for every note, so a change of clock is seen at once. The words end beside it. */
function planOf(W, H) {
  const key = W + 'x' + H; if (plans.has(key)) return plans.get(key);
  const k = Math.min(W, H) / 1080, tall = H > W, z = tall ? STYLE.tallText : 1, m = tall ? STYLE.safe.tall : STYLE.safe.wide, L = Object.fromEntries(['scope', 'real', 'mark', 'gap', 'line'].map(q => [q, LOOK[q] * z]));
  const w = (s, size, weight) => measureText(s, { size, weight }).width, shown = n => ', ' + n.shown, sw = n => w(shown(n), L.scope, LOOK.shownWeight), width = n => Math.max(w(n.scope, L.scope, LOOK.scopeWeight) + sw(n), w(n.real, L.real, LOOK.realWeight));
  const r = W / k - m.x, y = m.top + L.scope * .76, p = { k, L, y, r, tx: r - L.mark - L.gap, shown, sw, width, top: m.top, bottom: y + L.line + L.real * .27 }; plans.set(key, p); return p;
}
const noteFor = (t, W, H) => { const n = noteAt(t); return n && !(H > W && SKIP_TALL.includes(n.id)) ? n : null; };
const ROOM = .5;
/** Box of the note at t in frame pixels {x0,y0,x1,y1,alpha,pres}, or null. For tests, and for anything that wants to stay out of its way.
 *  `alpha` = how much of the note is there. `pres` = how much room it wants: a label moves aside in the half second before the note comes, and back in the half second after it has gone. */
export function noteBox(t, { width: W, height: H }) {
  let n = noteFor(t, W, H), pres = 1; if (!n) { pres = 0; for (const m of TIMES) { if (H > W && SKIP_TALL.includes(m.id)) continue; const q = t < m.from ? smooth(m.from - ROOM, m.from, t) : 1 - smooth(m.to, m.to + ROOM, t); if (q > pres) { pres = q; n = { ...m, alpha: 0 }; } } } if (!n) return null;
  const p = planOf(W, H); return { x0: (p.tx - p.width(n)) * p.k, x1: p.r * p.k, y0: p.top * p.k, y1: p.bottom * p.k, alpha: n.alpha, pres };
}

/** The three marks, each inside a square of side 1 with its corner at (0,0). They differ in outline, so they work without colour. `r` 0..1 draws them on. */
const MARKS = {
  /** A single sharp spike on a flat line. */
  signal(g, r) {
    const P = [[.02, .66], [.30, .66], [.38, .56], [.47, .06], [.58, .92], [.66, .66], [.98, .66]], n = P.length - 1, f = r * n; g.beginPath(); g.moveTo(...P[0]);
    for (let i = 0; i < n && f > i; i++) { const q = Math.min(1, f - i); g.lineTo(P[i][0] + (P[i + 1][0] - P[i][0]) * q, P[i][1] + (P[i + 1][1] - P[i][1]) * q); } g.stroke();
  },
  /** A parcel riding on a track: a post where the trip starts, an arrow where it goes. The parcel creeps along. */
  transport(g, r, u) {
    const y = .86, x = .24 + .016 * Math.min(u, 9), s = smooth(.35, 1, r), e = .03 + .94 * r; g.beginPath(); g.moveTo(.03, y - .13); g.lineTo(.03, y + .11); g.moveTo(.03, y); g.lineTo(e, y); if (r > .8) { const q = (r - .8) * 5; g.moveTo(.97 - .13 * q, y - .12 * q); g.lineTo(.97, y); g.lineTo(.97 - .13 * q, y + .12 * q); } g.stroke(); if (s <= 0) return;
    const h = .46 * s; g.beginPath(); g.roundRect(x, y - .11 - h, .46, h, .09 * s); g.moveTo(x + .23, y - .11 - h); g.lineTo(x + .23, y - .11 - h * .52); g.stroke();
  },
  /** A calendar page. The days are all the same: it says "months", it does not count. */
  disease(g, r) {
    const a = smooth(0, .6, r), b = smooth(.4, 1, r); g.save(); g.translate(.5, .5); g.scale(.86 + .14 * a, .86 + .14 * a); g.translate(-.5, -.5); g.beginPath(); g.roundRect(.09, .15, .82, .78, .13); g.moveTo(.09, .40); g.lineTo(.91, .40); g.moveTo(.31, .05); g.lineTo(.31, .23); g.moveTo(.69, .05); g.lineTo(.69, .23); g.stroke();
    for (let i = 0; i < 6; i++) { const q = clamp(b * 6 - i); if (q <= 0) continue; g.beginPath(); g.arc(.30 + .20 * (i % 3), i < 3 ? .565 : .755, .05 * q, 0, 7); g.fill(); } g.restore();
  },
};

/** Draw the note for film time t on top of whatever is on `ctx`. width / height = size of the whole frame in pixels.
 *  Sets its own transform and puts the canvas state back, so it can be called right after the overlay on the same context. */
export function drawTimescale(ctx, t, { width: W, height: H }) {
  const n = noteFor(t, W, H); if (!n || n.alpha <= .002) return false;
  const { k, L, y, r, tx, shown, sw, width, top, bottom } = planOf(W, H), g = ctx, a = n.alpha, FAR = 4 * W, col = KINDS[n.kind].color(), x0 = tx - width(n), mid = (top + bottom - L.mark) / 2;
  g.save(); g.setTransform(k, 0, 0, k, 0, 0); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; g.filter = 'none'; g.lineCap = g.lineJoin = 'round'; g.translate(0, (1 - ease.out(span(n.u, 0, .6))) * -6);
  /** Only the blurred shadow of what `paint` draws: the same trick and the same dark tone as engine/overlay.js. */
  const shadow = (blur, alpha, paint) => { g.save(); g.shadowColor = `rgba(5,8,22,${clamp(alpha)})`; g.shadowBlur = blur * k; g.shadowOffsetX = FAR; g.translate(-FAR / k, 0); paint(); g.restore(); };
  const text = (s, X, Y, size, weight, o = {}) => { const q = { size, weight, align: 'right', ...o }, v = o.alpha ?? 1; shadow(size * .3 + 5, .78 * a * v, () => drawText(g, s, X, Y, { ...q, color: '#000', alpha: 1, spread: size * .06 + 2 })); drawText(g, s, X, Y, { ...q, alpha: a * v }); };
  const mark = (lw, c) => { g.save(); g.translate(r - L.mark, mid); g.scale(L.mark, L.mark); g.lineWidth = lw / LOOK.mark; g.strokeStyle = g.fillStyle = c; MARKS[n.kind](g, ease.inOut(span(n.u, .05, .95)), n.u); g.restore(); };
  g.fillStyle = '#000'; shadow(64, LOOK.shade * a, () => { g.beginPath(); g.roundRect(x0 - 26, top - 14, r - x0 + 52, bottom - top + 28, 40); g.fill(); });
  shadow(10, .85 * a, () => mark(8.5, '#000')); g.globalAlpha = a; mark(4.2, col); g.globalAlpha = 1;
  text(n.scope, tx - sw(n), y, L.scope, LOOK.scopeWeight, { color: col }); text(shown(n), tx, y, L.scope, LOOK.shownWeight, { alpha: .96 });
  text(n.real, tx, y + L.line, L.real, LOOK.realWeight);
  g.restore(); return true;
}
