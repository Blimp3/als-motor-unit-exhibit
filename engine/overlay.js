// Soma engine: everything written on top of the picture. Labels with leader lines, title cards, captions.
// Drawn with our own typeface (engine/type.js) on a transparent canvas. A pure function of time: the same t gives the same picture.
//
// All sizes below are "design pixels": the short side of the frame is always 1080 of them, so 960x540, 1920x1080, 4K and vertical
// 1080x1920 share one design. Change the look in STYLE, the wording and timing of the cards in CARDS.
import { clamp, smooth, span, ease, lerp } from './math.js';
import { drawText, measureText, wrapText } from './type.js';

const WHITE = '#ffffff', WARM = '#ffd166', DARK = [5, 8, 22];
export const STYLE = {
  // Sizes are chosen for a phone: held sideways the picture is 693 pixels wide, so 28 design pixels are 10 of its pixels. Nothing in the film is smaller than that.
  tallText: 1.05,
  safe: { wide: { x: 96, top: 56, bottom: 56 }, tall: { x: 64, top: 134, bottom: 250, note: 140 } },     // title-safe margins; `tall` leaves room for phone buttons. note = room for the time note above a card in the upper left
  caption: { size: 48, tallSize: 50, weight: 500, line: 1.26, maxWidth: 1180, bottom: 48, ahead: 0.79, spoken: 0.9, shade: 0.42 },   // ahead / spoken = brightness of words before and after the current one. Two lines reach up to 16 % of a wide picture
  label: { size: 42, weight: 600, subSize: 32, subWeight: 500, line: 1.14, subGap: 41, subLine: 1.24, maxWidth: 540, shade: 0.34, dx: 104, dy: -62, shelf: 34, gap: 14, ring: 10, room: 20, bias: 14, lift: 26, tallLift: 104 },     // lift = how far a name without room beside its point sits above it; higher in vertical, where that is the usual case: the thing it names must stay in sight
};
/** How a label comes and goes, in seconds after `from` ([start, end]) and after `to` (leave). The line draws itself, then the whole name is there at once: nobody has to read half a word. */
export const LABEL = { ring: [0, 0.22], line: [0.04, 0.28], name: [0.24, 0.42], sub: [0.29, 0.47], leave: 0.28 };
/** Seconds after `from` until everything a label says is on screen. */
export const labelReady = l => (l.sub ? LABEL.sub : LABEL.name)[1];

/** Title cards. `at` = cue name, `hold` = seconds on screen (Infinity = to the end). `place`: 'low' = lower left, 'high' = upper left.
 *  rows: [text, size, weight, gap to the previous baseline, start delay, writing time, alpha]. Titles are written like with a pen, smaller rows fade in whole. `rule` = the short warm line above. */
export const CARDS = [
  { at: 'title', hold: 3.95, place: 'low', rule: true, shade: 0.3, rows: [['The Message', 150, 315, 0, 0.1, 1.5, 1], ['One motor neuron, in health and in ALS', 44, 480, 84, 1.0, 0.7, 0.96]] },
  // The second row speaks for the whole ALS part. The card is gone before the time note "illness" (film/timescale.js) comes in the other corner, on "progressively degenerate", and before the first label of the cell.
  { at: 'turn', hold: 5.4, place: 'high', rule: true, shade: 0.36, rows: [['When the message breaks', 78, 360, 0, 0.1, 1.25, 1], ['One way to tell it: the real order is not known', 44, 540, 74, 1.0, 0.5, 1], ['Illustration, not to scale', 32, 500, 54, 1.7, 0.5, 0.88]] },
  { at: 'endCard', hold: Infinity, place: 'low', rule: true, shade: 0.4, rows: [['Made with Soma', 124, 320, 0, 0.2, 1.5, 1], ['Drawn by our own engine.', 40, 480, 76, 1.2, 0.7, 0.96], ['Voice, music and sound: ElevenLabs', 40, 480, 52, 1.5, 0.7, 0.96], ['An illustration, not to scale and not medical advice.', 32, 500, 62, 2.2, 0.7, 0.88]] },
];

export function createOverlay({ width: W, height: H }) {
  // A software canvas (willReadFrequently) has much finer antialiasing than the GPU one, and does not depend on the graphics card.
  const cv = new OffscreenCanvas(W, H), g = cv.getContext('2d', { willReadFrequently: true });
  const k = Math.min(W, H) / 1080, vw = W / k, vh = H / k, tall = H > W, C = STYLE.caption;
  const B = { ...STYLE.label }; if (tall) for (const q of ['size', 'subSize', 'subGap', 'maxWidth', 'dy', 'shelf', 'ring']) B[q] *= STYLE.tallText;      // vertical video is watched on phones: small text a little larger
  const m = tall ? STYLE.safe.tall : STYLE.safe.wide, safe = { l: m.x, r: vw - m.x, t: m.top, b: vh - m.bottom };
  const cap = { size: tall ? C.tallSize : C.size, max: Math.min(C.maxWidth, safe.r - safe.l) }; cap.step = cap.size * C.line; cap.base = (tall ? safe.b : vh - C.bottom) - cap.size * 0.36; cap.top = cap.base - cap.step - cap.size * 0.98;   // captions own everything below cap.top
  const rgba = a => `rgba(${DARK},${clamp(a)})`, FAR = 4 * W;

  // ---- soft darkness behind text ----------------------------------------------------------------
  /** Draw only the blurred shadow of whatever `paint` draws. `blur` in design pixels. */
  const shadow = (blur, alpha, paint) => { if (alpha <= 0.004) return; g.save(); g.shadowColor = rgba(alpha); g.shadowBlur = blur * k; g.shadowOffsetX = FAR; g.translate(-FAR / k, 0); paint(); g.restore(); };
  const pill = (x, y, w, h, r = h / 2) => { g.beginPath(); g.roundRect(x, y, w, h, Math.min(r, h / 2)); g.fill(); };
  /** Text with a tight soft halo, so it reads on white as well as on black. */
  const text = (s, x, y, o, halo = 0.74) => { const a = o.alpha ?? 1; if (a <= 0) return; shadow(o.size * 0.3 + 5, halo * a, () => drawText(g, s, x, y, { ...o, color: '#000', alpha: 1, spread: o.size * 0.06 + 2 })); drawText(g, s, x, y, o); };

  // ---- title cards --------------------------------------------------------------------------------
  /** Cards on screen at t, with their boxes. `pres` starts early and ends late, so labels glide out of the way before a card is written and back after it. */
  function cardsAt(t, cue) {
    const out = []; if (!cue) return out;
    for (const c of CARDS) {
      if (cue[c.at] === undefined) continue; const u = t - cue[c.at] - (c.delay || 0); if (u < -0.8 || u > c.hold + 0.8) continue;
      const fade = c.hold === Infinity ? 1 : 1 - smooth(c.hold - 0.6, c.hold - 0.03, u); let y = 0; const rows = [];
      for (const [s, size0, weight, gap0, delay, dur, alpha] of c.rows) { const z = tall && size0 < 60 ? STYLE.tallText : 1, size = size0 * z, gap = gap0 * z; for (const part of wrapText(s, safe.r - safe.l, { size, weight, balance: true })) { y += !rows.length ? 0 : rows[rows.length - 1].from === s ? size * 1.2 : gap; rows.push({ s: part, from: s, size, weight, y, r: span(u, delay, delay + dur), alpha }); } }
      const x = safe.l + 6, top = -rows[0].size * 0.76 - (c.rule ? 44 : 0), y0 = c.place === 'low' ? cap.top - 84 - (c.rows.length > 1 ? y : 0) + (c.hold === Infinity ? 84 : 0) : safe.t + (tall ? m.note : 0) - top, w = Math.max(...rows.map(r => measureText(r.s, r).width));
      out.push({ ...c, rows, x, y0, u, fade, box: { x0: x, x1: x + w, y0: y0 + top, y1: y0 + y + rows[rows.length - 1].size * 0.26 }, pres: smooth(-0.8, 0.1, u) * (c.hold === Infinity ? 1 : 1 - smooth(c.hold, c.hold + 0.8, u)) });
    }
    return out;
  }
  function drawCard(c) {
    const e = c.fade * smooth(0, 0.7, c.u), b = c.box; g.fillStyle = '#000'; shadow(110, c.shade * e, () => pill(b.x0 - 50, b.y0 - 10, b.x1 - b.x0 + 100, b.y1 - b.y0 + 20, 60));
    if (c.rule) { const r = ease.inOut(span(c.u, 0, 0.8)), line = () => { g.beginPath(); g.moveTo(c.x + 3, b.y0 + 4); g.lineTo(c.x + 3 + 68 * r, b.y0 + 4); g.stroke(); }; g.lineCap = 'round'; g.lineWidth = 5; if (r > 0) { g.strokeStyle = '#000'; shadow(12, 0.5 * c.fade, line); g.globalAlpha = c.fade; g.strokeStyle = WARM; line(); g.globalAlpha = 1; } }
    for (const r of c.rows) if (r.r > 0) { const pen = r.size >= 60; text(r.s, c.x, c.y0 + r.y, { size: r.size, weight: r.weight, reveal: pen ? r.r : 1, alpha: r.alpha * c.fade * (pen ? 1 : ease.sine(r.r)), color: WHITE }, pen ? 0.5 : 0.7); }
  }

  // ---- labels ----------------------------------------------------------------------------------------
  const sizes = new Map();
  const measure = l => { const key = l.text + '|' + (l.sub || ''); let q = sizes.get(key); if (q) return q; const max = Math.min(B.maxWidth, (safe.r - safe.l) * 0.6), o = { size: B.size, weight: B.weight }, so = { size: B.subSize, weight: B.subWeight }, name = wrapText(l.text, max, { ...o, balance: true }), sub = l.sub ? wrapText(l.sub, max, { ...so, balance: true }) : [];
    const w = Math.max(...name.map(s => measureText(s, o).width), ...sub.map(s => measureText(s, so).width)); q = { name, sub, w, up: B.size * 0.62, dn: B.size * 0.262 + (name.length - 1) * B.size * B.line + (sub.length ? B.subGap + (sub.length - 1) * B.subSize * B.subLine + B.subSize * 0.26 : B.size * 0.24) }; sizes.set(key, q); return q; };
  /** Place every label. Continuous in all inputs, so nothing jumps: a new label pushes the others aside while only its ring is showing. */
  const kept = boxes => boxes.map(b => ({ place: 'top', pres: b.pres ?? b.alpha ?? 1, box: { x0: b.x0 / k, x1: b.x1 / k, y0: b.y0 / k, y1: b.y1 / k } }));
  function place(t, labels, cards, floor) {
    const L = [];
    labels.forEach((l, i) => {
      const p = l.screen; if (!p || !p.visible) return; const u = t - l.from, v = t - l.to; if (u < 0 || v > 0.5) return; const edge = smooth(-0.012, 0.012, Math.min(p.x, 1 - p.x, p.y, 1 - p.y)); if (edge <= 0) return;
      const q = measure(l), dir = l.side === 'left' ? -1 : 1, ax = p.x * vw, ay = p.y * vh, reach = (l.dx ?? B.dx) + B.shelf + B.gap; let X = ax + dir * reach; X = dir > 0 ? clamp(X, safe.l, safe.r - q.w) : clamp(X, safe.l + q.w, safe.r);
      const x0 = dir > 0 ? X : X - q.w, x1 = x0 + q.w, pres = smooth(0, LABEL.name[0] + 0.04, u) * (1 - smooth(0.3, 0.5, v)) * edge; let y = ay + (l.dy ?? B.dy);
      const lift = tall ? B.tallLift : B.lift, over = smooth(-lift, 0, Math.min(x1, ax + B.ring) - Math.max(x0, ax - B.ring)); y = lerp(y, Math.min(y, ay - q.dn - B.ring - lift), over);     // pushed back over its own point at the frame edge: sit above it
      let lo = safe.t + q.up, hi = floor - q.dn; for (const c of cards) { const w = smooth(-30, 0, Math.min(x1, c.box.x1) - Math.max(x0, c.box.x0)) * c.pres; if (w > 0) { if (c.place === 'low') hi = lerp(hi, Math.min(hi, c.box.y0 - q.dn - 18), w); else lo = lerp(lo, Math.max(lo, c.box.y1 + q.up + 18), w); } }
      L.push({ l, i, q, over, dir, ax, ay, X, x0, x1, u, v, edge, pres, nat: y, y: clamp(y, lo, Math.max(lo, hi)), lo, hi: Math.max(lo, hi), dip: 1 });
    });
    // Stacking order: by height, but the one written first in the shot file keeps the upper place until the other is clearly above it.
    L.forEach(a => { a.key = a.nat + (a.l.order ?? a.i) * B.bias; }); L.sort((a, b) => a.key - b.key || a.i - b.i);
    const sep = (a, b) => { const o = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0); return lerp(-120, a.q.dn + b.q.up + B.room, smooth(-30, 0, o) * a.pres * b.pres); };     // -120 = no push at all
    const pairs = []; for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { const s = sep(L[i], L[j]); if (s > -120) { pairs.push([L[i], L[j], s]); if (s > 0) { const d = smooth(0, 5, L[j].key - L[i].key); L[i].dip = Math.min(L[i].dip, d); L[j].dip = Math.min(L[j].dip, d); } } }   // two points crossing on screen: the names dip out and swap
    for (let n = 0; n < 40; n++) for (const [a, b, s] of pairs) { const e = a.y + s - b.y; if (e > 0) { a.y = Math.max(a.lo, a.y - e / 2); b.y = Math.min(b.hi, b.y + e / 2); } }
    for (const [a, b, s] of pairs) b.y = Math.max(b.y, a.y + s); for (const [a, b, s] of [...pairs].reverse()) { b.y = Math.min(b.y, b.hi); a.y = Math.min(a.y, b.y - s); }
    return L;
  }
  /** How much of the two lines of a label is there, 0..1 each: coming, leaving, at the edge of the picture, and while two names swap places. */
  const inkOf = a => { const on = a.edge * a.dip * (1 - smooth(0, LABEL.leave, a.v)); return { name: on * smooth(...LABEL.name, a.u), sub: on * smooth(...LABEL.sub, a.u) }; };
  function drawLabel(a) {
    const { l, q, u, v, dir, ax, ay, X, y, over, x0, x1 } = a, on = a.edge * a.dip, ring = (1 + 0.35 * Math.sin(Math.PI * span(u, 0.08, 0.5)) * (1 - span(u, 0.08, 0.5))) * ease.out(span(u, ...LABEL.ring)) * (1 - smooth(0.22, 0.5, v)), lead = ease.inOut(span(u, ...LABEL.line)) * (1 - smooth(0.06, 0.4, v)), col = l.color || WARM;
    // Leader: from the edge of the ring, slanting to a short flat shelf beside the name.
    // A name pushed back over its own point gets a plain line into its underside instead.
    const ex = lerp(X - dir * (B.gap + B.shelf), clamp(ax, x0 + 10, x1 - 10), over), ey = lerp(y, y + (y < ay ? q.dn + 7 : -q.up - 7), over), shelf = B.shelf * (1 - over), R = B.ring * ring, d = Math.hypot(ex - ax, ey - ay) || 1, sx = ax + (ex - ax) / d * (R + 3), sy = ay + (ey - ay) / d * (R + 3), l1 = Math.max(0, d - R - 3), go = lead * (l1 + shelf);
    if (lead > 0.001 && d > R + 4) {
      const line = () => { g.beginPath(); g.moveTo(sx, sy); const f = Math.min(1, go / (l1 || 1)); g.lineTo(lerp(sx, ex, f), lerp(sy, ey, f)); if (go > l1 && shelf > 0.5) g.lineTo(ex + dir * (go - l1), ey); g.stroke(); }; g.lineCap = g.lineJoin = 'round';
      g.strokeStyle = '#000'; g.lineWidth = 4.6; shadow(9, 0.7 * on, line); g.globalAlpha = on; g.strokeStyle = 'rgba(255,255,255,.94)'; g.lineWidth = 2.8; line();
    }
    if (R > 0.2) {
      const circle = () => { g.beginPath(); g.arc(ax, ay, R, 0, 7); g.stroke(); }; g.strokeStyle = '#000'; g.lineWidth = 7; shadow(9, 0.8 * on, circle); shadow(2.2, 0.65 * on, circle); /* the second one is a thin soft edge: a ring in the colour of its thing stays visible on a phone */ g.globalAlpha = on; g.strokeStyle = col; g.lineWidth = 3.8; circle();
      const w = span(u, 0.12, 0.95); if (w > 0 && w < 1) { g.globalAlpha = on * 0.6 * (1 - w) * (1 - w); g.lineWidth = 2.2; g.beginPath(); g.arc(ax, ay, B.ring + 24 * ease.out(w), 0, 7); g.stroke(); }     // one quiet ripple when it lands
    }
    g.globalAlpha = 1; const ink = inkOf(a), align = dir > 0 ? 'left' : 'right'; g.fillStyle = '#000'; shadow(44, B.shade * ink.name, () => pill(x0 - 16, y - q.up - 6, x1 - x0 + 32, q.up + q.dn + 12, 34)); let by = y + B.size * 0.262;
    q.name.forEach(s => { text(s, X, by, { size: B.size, weight: B.weight, align, alpha: ink.name }); by += B.size * B.line; });
    by += B.subGap - B.size * B.line; q.sub.forEach(s => { text(s, X, by, { size: B.subSize, weight: B.subWeight, align, alpha: 0.94 * ink.sub }); by += B.subSize * B.subLine; });
  }

  // ---- captions ---------------------------------------------------------------------------------------
  const plans = new Map();
  const planOf = l => { const w = l.words, key = `${l.id}|${l.at}|${l.by}|${l.text}|${w?.length || 0}|${w?.[0]?.start}|${w?.[w.length - 1]?.end}`; let p = plans.get(key); if (!p) plans.set(key, p = planCaption(l, s => measureText(s, { size: cap.size, weight: C.weight }).width, cap.max)); return p; };
  /** The caption on screen at t and how much of it is there: [chunk, 0..1], or null. Every chunk stays up until just before the next one, but not longer than 0.8 s after its last word. */
  function captionAt(t, lines) {
    let cur = null, next = null; for (const l of lines) { if (t < l.at - 1 || t > (l.words?.length ? Math.max(l.by, l.words[l.words.length - 1].end) : l.by) + 2) continue; for (const c of planOf(l)) if (c.a - 0.12 <= t) { if (!cur || c.a > cur.a) cur = c; } else if (!next || c.a < next.a) next = c; }
    if (!cur) return null; const end = Math.min(cur.b + 0.8, next ? next.a - 0.12 : Infinity), a = smooth(cur.a - 0.12, cur.a + 0.05, t) * (1 - smooth(end - 0.13, end - 0.005, t)); return a > 0 ? [cur, a] : null;
  }
  function drawCaptions(t, lines) {
    const now = captionAt(t, lines); if (!now) return; const [cur, a] = now;
    const o = { size: cap.size, weight: C.weight }, rise = (1 - ease.out(span(t, cur.a - 0.12, cur.a + 0.2))) * 5, n = cur.lines.length, y = i => cap.base - (n - 1 - i) * cap.step + rise;
    g.fillStyle = '#000'; shadow(46, C.shade * a, () => cur.lines.forEach((l, i) => pill(vw / 2 - l.w / 2 - 26, y(i) - cap.size * 0.98, l.w + 52, cap.size * 1.42)));
    cur.lines.forEach((l, i) => {
      const x = vw / 2 - l.w / 2; shadow(cap.size * 0.3 + 5, 0.7 * a, () => drawText(g, l.text, x, y(i), { ...o, color: '#000', spread: 4 }));
      for (const w of l.words) { const up = smooth(w.a - 0.07, w.a + 0.06, t), dn = smooth(w.b, w.b + 0.22, t); drawText(g, w.text, x + w.x, y(i), { ...o, alpha: a * lerp(lerp(C.ahead, 1, up), C.spoken, dn) }); }
    });
  }

  // ---- one frame -----------------------------------------------------------------------------------------
  return {
    /** labels: [{text, sub?, side?, from, to, screen:{x,y,visible}, dx?, dy?, order?, color?}] · lines: narration, each may carry words:[{word,start,end}] · cue: CUE from the clock. */
    /** keep: boxes in frame pixels {x0,y0,x1,y1,pres} near the top that labels must stay below, for lettering drawn by someone else. pres = how much room it wants, 0..1 (without it: alpha). */
    draw(t, { labels = [], lines = [], cue = null, keep = [] } = {}) {
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.lineCap = g.lineJoin = 'round'; /* the canvas still has what the last picture set */ g.clearRect(0, 0, W, H); g.setTransform(k, 0, 0, k, 0, 0);
      const cards = cardsAt(t, cue), L = place(t, labels, [...cards, ...kept(keep)], lines.length ? cap.top - 8 : safe.b);
      for (const a of L) drawLabel(a); for (const c of cards) if (c.u > 0 && c.fade > 0) drawCard(c); if (lines.length) drawCaptions(t, lines);
      return cv;
    },
    /** Boxes in frame pixels, for tests: {caption, captionLines:[box], labels:[{text,from,x0,y0,x1,y1,ax,ay,pres,ink}], cards:[..], captionTop, safe}. caption and ink: 0..1, 1 = every word is fully there. ax, ay = the point with the ring. */
    debug(t, { labels = [], lines = [], cue = null, keep = [] } = {}) { const cards = cardsAt(t, cue), px = b => ({ ...b, x0: b.x0 * k, x1: b.x1 * k, y0: b.y0 * k, y1: b.y1 * k }), now = captionAt(t, lines), rows = now?.[0].lines || []; return { caption: now?.[1] || 0, captionLines: rows.map((l, i) => { const y = cap.base - (rows.length - 1 - i) * cap.step; return px({ x0: (vw - l.w) / 2, x1: (vw + l.w) / 2, y0: y - cap.size * 0.76, y1: y + cap.size * 0.26 }); }), labels: place(t, labels, [...cards, ...kept(keep)], lines.length ? cap.top - 8 : safe.b).map(a => px({ text: a.l.text, from: a.l.from, x0: a.x0, x1: a.x1, y0: a.y - a.q.up, y1: a.y + a.q.dn, ax: a.ax * k, ay: a.ay * k, pres: a.pres, ink: a.l.sub ? Math.min(...Object.values(inkOf(a))) : inkOf(a).name, dip: a.dip, over: a.over, u: a.u, v: a.v })), cards: cards.map(c => px({ ...c.box, pres: c.pres, ink: c.u > 0 ? c.fade : 0 })), captionTop: cap.top * k, safe: { x0: safe.l * k, x1: safe.r * k, y0: safe.t * k, y1: safe.b * k } }; },
    /** The caption chunks of a line, for tests: [{a, b, lines:[text]}]. */
    chunks: l => planOf(l).map(c => ({ a: c.a, b: c.b, lines: c.lines.map(x => x.text), w: c.lines.map(x => x.w) })), captionWidth: cap.max,
  };
}

// ---- caption planning (pure text work, no drawing) ------------------------------------------------------------
/** Small words that should not end a line, words that make a good start for a new one, words that announce a name, and words that can also end a phrase ("feed it / through"). */
const CLINGS = new Set('a an the of to in on at by for from with through over under into between around along about and or but so this that these its his her their our your my one every no not is are was can may just more new it they we you when where which than then as'.split(' '));
const OPENS = new Set('and or but so from to in on at by for with through over under into between around along where when which that than then because while'.split(' '));
const NAMES = new Set('a an the this that these its his her their our your my one every no'.split(' ')), PRONOUN = new Set('it they we you'.split(' '));
const bare = s => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Time each printed word: from spoken words when we have them, otherwise by length with pauses at punctuation. */
export function timeWords(line) {
  const toks = line.text.split(/\s+/).filter(Boolean), sp = (line.words || []).filter(w => bare(w.word || '')), out = toks.map(text => ({ text, a: null, b: null }));
  const share = (i0, i1, a, b) => { const w = []; for (let i = i0; i < i1; i++) { const s = toks[i]; let v = 1.6; for (const ch of s) v += /[A-Z]/.test(ch) && s.length > 1 && /[A-Z0-9-]{2}/.test(s) ? 2.4 : /\d/.test(ch) ? 4 : /[a-z]/i.test(ch) ? 1 : 0; w.push([v, /[.?!]$/.test(s) ? 5.5 : /[,:;]$/.test(s) ? 3 : 0]); } if (w.length) w[w.length - 1][1] = 0; const sum = w.reduce((q, x) => q + x[0] + x[1], 0) || 1; let x = a; for (let i = i0; i < i1; i++) { const [v, p] = w[i - i0]; out[i].a = x; x += v / sum * (b - a); out[i].b = x; x += p / sum * (b - a); } };
  if (!sp.length) { share(0, toks.length, line.at, Math.max(line.at + 0.5, line.by - 0.35)); return out; }
  // Match printed to spoken words in order (longest common subsequence); "ALS" printed but "A", "L", "S" spoken shares the time between its matched neighbours.
  const A = toks.map(bare), D = sp.map(w => bare(w.word)), n = A.length, k = D.length, T = Array.from({ length: n + 1 }, () => new Uint16Array(k + 1)); for (let i = n - 1; i >= 0; i--) for (let j = k - 1; j >= 0; j--) T[i][j] = A[i] === D[j] ? T[i + 1][j + 1] + 1 : Math.max(T[i + 1][j], T[i][j + 1]);
  const pairs = []; for (let i = 0, j = 0; i < n && j < k;) if (A[i] === D[j]) pairs.push([i++, j++]); else if (T[i + 1][j] >= T[i][j + 1]) i++; else j++;
  let pi = 0, pj = 0; for (const [i, j] of [...pairs, [n, k]]) { if (i > pi) { const a = pj < j ? sp[pj].start : pj ? sp[pj - 1].end : line.at, b = pj < j ? sp[j - 1].end : j < k ? sp[j].start : Math.max(a + 0.3, line.by); share(pi, i, a, Math.max(b, a)); } if (i < n) { out[i].a = sp[j].start; out[i].b = sp[j].end; } pi = i + 1; pj = j + 1; }
  return out;
}

/** Split a line of narration into chunks of one or two caption lines, breaking where a reader would breathe. */
export function planCaption(line, widthOf, max) {
  const w = timeWords(line), n = w.length, str = (i, j) => w.slice(i, j).map(x => x.text).join(' '), memo = new Map(), wid = (i, j) => { const key = i * 1000 + j; let v = memo.get(key); if (v === undefined) memo.set(key, v = widthOf(str(i, j))); return v; };
  const ends = i => i >= n || /[.?!]["\u201D]?$/.test(w[i - 1].text), first = Array(n + 1).fill(0); for (let i = 1; i <= n; i++) first[i] = i > 1 && ends(i - 1) ? i - 1 : first[i - 1];     // first[i] = where the sentence of word i-1 begins
  /** How bad is a break after word i-1? 0 = end of a sentence. */
  const brk = i => {
    if (ends(i)) return 0; const s = w[i - 1].text, last = bare(s), opens = OPENS.has(bare(w[i].text)); if (/[:;]$/.test(s)) return 0.2; if (/,$/.test(s)) return 0.4;
    if ((CLINGS.has(last) && !(opens && PRONOUN.has(last))) || /^\d+$/.test(last)) return 5;                       // "of / the", "about 20 / milliseconds"
    if (i - first[i] <= 2) return opens ? 3 : 4;                                                               // one or two words of a sentence stay behind: "One neuron / and its"
    return opens ? 1.1 : NAMES.has(bare(w[i - 2].text)) ? 4 : 2.4;                                               // one word after "its" a name is often not finished: "its muscle / fibres"
  };
  /** The line from word i to c-1 ends in the middle of a sentence that began inside it: "Here is one. Other neurons feed / it through". */
  const torn = (i, c) => brk(c) > 0 && first[c] > i;
  const fit = (i, j) => { if (wid(i, j) <= max) return { cost: 0, cut: 0 }; let best = null; for (let c = i + 1; c < j; c++) { const a = wid(i, c), b = wid(c, j); if (a > max || b > max) continue; const cost = 0.12 + brk(c) * 0.42 + Math.abs(a - b) / max * 1.5 + (a > b ? 0.05 : 0) + (torn(i, c) ? 2.5 : 0); if (!best || cost < best.cost) best = { cost, cut: c }; } return best; };
  const F = Array(n + 1).fill(null); F[n] = { cost: 0 };
  for (let i = n - 1; i >= 0; i--) for (let j = i + 1; j <= n; j++) {
    if (!F[j]) continue; const f = fit(i, j); if (!f) continue; const dur = w[j - 1].b - w[i].a, L = str(i, j).length; let inner = 0; for (let c = i + 1; c < j; c++) if (brk(c) === 0) inner++;
    const cost = F[j].cost + 0.55 + f.cost + brk(j) * 1.3 + Math.max(0, 1.3 - dur) * 2 + (L < 16 && n > 4 ? 0.9 : 0) + (inner && brk(j) > 0 ? inner * 2 : inner * 0.12) + Math.max(0, dur - 5) * 0.3 + (inner && ((f.cut && brk(f.cut) > 0) || (i && brk(i) > 0)) ? 1 : 0); if (!F[i] || cost < F[i].cost) F[i] = { cost, j, cut: f.cut };
  }
  const out = []; for (let i = 0; i < n;) {
    const f = F[i] || { j: n, cut: 0 }, rows = f.cut ? [[i, f.cut], [f.cut, f.j]] : [[i, f.j]];
    out.push({ a: w[i].a, b: w[f.j - 1].b, lines: rows.map(([p, q]) => ({ text: str(p, q), w: wid(p, q), words: w.slice(p, q).map((x, c) => ({ text: x.text, a: x.a, b: x.b, x: c ? widthOf(str(p, p + c) + ' ' + x.text) - widthOf(x.text) : 0 })) })) }); i = f.j;
  }
  return out;
}
