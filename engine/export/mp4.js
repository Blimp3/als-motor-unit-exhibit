// Soma engine: MP4 writer. Takes encoded H.264 and AAC packets and lays out an ISO base media file with the index up front
// (so it starts playing before it has fully loaded). No B-frames, so decode order equals display order.
const te = new TextEncoder();
const u8 = (...a) => new Uint8Array(a), u16 = v => u8(v >> 8 & 255, v & 255), u32 = v => u8(v >>> 24 & 255, v >>> 16 & 255, v >>> 8 & 255, v & 255);
const cat = (...a) => { a = a.flat(Infinity); const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };
const box = (type, ...body) => { const b = cat(...body); return cat(u32(b.length + 8), te.encode(type), b); };
const full = (type, ver, flags, ...body) => box(type, u8(ver, flags >> 16 & 255, flags >> 8 & 255, flags & 255), ...body);
const words = arr => { const o = new Uint8Array(arr.length * 4), d = new DataView(o.buffer); for (let i = 0; i < arr.length; i++) d.setUint32(i * 4, arr[i]); return o; };
const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].map(u32);
const runs = d => { const r = []; for (const v of d) { const l = r[r.length - 1]; l && l[1] === v ? l[0]++ : r.push([1, v]); } return r; };
const desc = (tag, ...b) => { const c = cat(...b); return cat(u8(tag, 0x80, 0x80, 0x80, c.length), c); };

/** Colour names of WebCodecs -> the numbers of ISO/IEC 23091-2. The tag must repeat what the encoder wrote into its own stream. */
const CP = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9 }, CT = { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13 }, CM = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6 };
const colr = c => box('colr', te.encode('nclx'), u16(CP[c?.primaries] ?? 1), u16(CT[c?.transfer] ?? 1), u16(CM[c?.matrix] ?? 1), u8(c?.fullRange ? 128 : 0));

/** video: {width,height,fps,avcC,color,samples:[{size,key}]}, audio: {rate,channels,asc,samples:[{size}],priming,length} or null.
 *  Returns {head, order}: write head, then the packets in `order` ([track, index] pairs). */
export function layout({ video, audio }) {
  const V = { id: 1, scale: video.fps * 1000, dur: 1000, s: video.samples }, A = audio && { id: 2, scale: audio.rate, dur: 1024, s: audio.samples }, movie = 1000, vLen = V.s.length / video.fps, order = [], chunks = { 1: [], 2: [] };
  // Interleave in half-second chunks.
  let vi = 0, ai = 0; for (let t = 0; vi < V.s.length || (A && ai < A.s.length); t += 0.5) { const e = t + 0.5, vs = vi, as = ai; while (vi < V.s.length && vi / video.fps < e) order.push(['v', vi++]); if (vi > vs) chunks[1].push([vs, vi - vs]); if (A) { while (ai < A.s.length && ai * 1024 / audio.rate < e) order.push(['a', ai++]); if (ai > as) chunks[2].push([as, ai - as]); } }
  const build = base => {
    const off = { v: [], a: [] }; let p = base; for (const [k, i] of order) { off[k][i] = p; p += (k === 'v' ? V : A).s[i].size; }
    const trak = (T, k) => {
      const isV = k === 'v', n = T.s.length, media = n * T.dur, shown = isV ? vLen : Math.min(vLen, audio.length || vLen), ch = chunks[T.id], stsc = []; ch.forEach(([, c], i) => { if (!stsc.length || stsc[stsc.length - 1][1] !== c) stsc.push([i + 1, c]); });
      const entry = isV ? box('avc1', u8(0, 0, 0, 0, 0, 0), u16(1), new Uint8Array(16), u16(video.width), u16(video.height), u32(0x480000), u32(0x480000), u32(0), u16(1), new Uint8Array(32), u16(24), u8(255, 255), box('avcC', video.avcC), colr(video.color), box('pasp', u32(1), u32(1)))
        : box('mp4a', u8(0, 0, 0, 0, 0, 0), u16(1), new Uint8Array(8), u16(audio.channels), u16(16), u32(0), u32(audio.rate * 65536 >>> 0), full('esds', 0, 0, desc(3, u16(2), u8(0), desc(4, u8(0x40, 0x15, 0, 0, 0), u32(256000), u32(192000), desc(5, audio.asc)), desc(6, u8(2)))));
      const stbl = box('stbl', full('stsd', 0, 0, u32(1), entry), full('stts', 0, 0, u32(1), u32(n), u32(T.dur)), isV ? full('stss', 0, 0, u32(T.s.filter(s => s.key).length), words(T.s.map((s, i) => s.key ? i + 1 : 0).filter(Boolean))) : [], full('stsc', 0, 0, u32(stsc.length), stsc.map(([f, c]) => cat(u32(f), u32(c), u32(1)))), full('stsz', 0, 0, u32(0), u32(n), words(T.s.map(s => s.size))), full('co64', 0, 0, u32(ch.length), ch.map(([i]) => cat(u32(Math.floor(off[k][i] / 4294967296)), u32(off[k][i] >>> 0)))));
      return box('trak', full('tkhd', 0, 3, u32(0), u32(0), u32(T.id), u32(0), u32(Math.round(shown * movie)), new Uint8Array(8), u16(0), u16(isV ? 0 : 1), u16(isV ? 0 : 0x100), u16(0), MATRIX, u32(isV ? video.width * 65536 : 0), u32(isV ? video.height * 65536 : 0)),
        box('edts', full('elst', 0, 0, u32(1), u32(Math.round(shown * movie)), u32(isV ? 0 : audio.priming || 0), u16(1), u16(0))),
        box('mdia', full('mdhd', 0, 0, u32(0), u32(0), u32(T.scale), u32(media), u16(0x55c4), u16(0)), full('hdlr', 0, 0, u32(0), te.encode(isV ? 'vide' : 'soun'), new Uint8Array(12), te.encode(isV ? 'Soma video\0' : 'Soma audio\0')), box('minf', isV ? full('vmhd', 0, 1, new Uint8Array(8)) : full('smhd', 0, 0, u32(0)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), stbl)));
    };
    return box('moov', full('mvhd', 0, 0, u32(0), u32(0), u32(movie), u32(Math.round(vLen * movie)), u32(0x10000), u16(0x100), new Uint8Array(10), MATRIX, new Uint8Array(24), u32(A ? 3 : 2)), trak(V, 'v'), A ? trak(A, 'a') : []);
  };
  const ftyp = box('ftyp', te.encode('isom'), u32(0x200), te.encode('isomiso2avc1mp41')), size = order.reduce((s, [k, i]) => s + (k === 'v' ? V : A).s[i].size, 0), m0 = build(0), base = ftyp.length + m0.length + 16, moov = build(base);
  const mdat = cat(u32(1), te.encode('mdat'), u32(Math.floor((size + 16) / 4294967296)), u32((size + 16) >>> 0)); return { head: cat(ftyp, moov, mdat), order };
}

/** Minimal parser used by the self-check: returns the box tree as {type,size,children}. */
export function parseBoxes(b, a = 0, z = b.length) { const out = [], dv = new DataView(b.buffer, b.byteOffset), kids = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf']); while (a + 8 <= z) { let s = dv.getUint32(a), h = 8; const type = String.fromCharCode(...b.subarray(a + 4, a + 8)); if (s === 1) { s = dv.getUint32(a + 8) * 4294967296 + dv.getUint32(a + 12); h = 16; } if (s < h) throw new Error(`bad box ${type} at ${a}`); out.push({ type, start: a, size: s, children: kids.has(type) ? parseBoxes(b, a + h, a + s) : null }); a += s; } return out; }
