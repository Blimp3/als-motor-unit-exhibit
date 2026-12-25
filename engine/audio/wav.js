// Soma engine: WAV in and out (PCM 16/24, float 32).
export function readWav(buf) {
  const d = new DataView(buf), tag = o => String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3)); if (tag(0) !== 'RIFF') throw new Error('not a WAV file'); let p = 12, f = null, at = 0, size = 0;
  while (p + 8 <= d.byteLength) { const id = tag(p), n = d.getUint32(p + 4, true); if (id === 'fmt ') f = { fmt: d.getUint16(p + 8, true), ch: d.getUint16(p + 10, true), rate: d.getUint32(p + 12, true), bits: d.getUint16(p + 22, true) }; if (id === 'data') { at = p + 8; size = Math.min(n, d.byteLength - at); break; } p += 8 + n + (n & 1); }
  const B = f.bits / 8, n = Math.floor(size / B / f.ch), channels = Array.from({ length: f.ch }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < f.ch; c++) { const o = at + (i * f.ch + c) * B; channels[c][i] = f.bits === 32 ? d.getFloat32(o, true) : f.bits === 24 ? ((d.getInt8(o + 2) << 16) | d.getUint16(o, true)) / 8388608 : d.getInt16(o, true) / 32768; }
  return { rate: f.rate, channels };
}
/** channels: array of Float32Array. Writes 24-bit PCM. */
export function writeWav(channels, rate = 48000) {
  const ch = channels.length, n = channels[0].length, size = n * ch * 3, b = new ArrayBuffer(44 + size), d = new DataView(b), s = (o, t) => [...t].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); d.setUint32(4, 36 + size, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, ch, true); d.setUint32(24, rate, true); d.setUint32(28, rate * ch * 3, true); d.setUint16(32, ch * 3, true); d.setUint16(34, 24, true); s(36, 'data'); d.setUint32(40, size, true);
  let o = 44; for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { const v = Math.round(Math.max(-1, Math.min(1, channels[c][i])) * 8388607); d.setUint8(o, v & 255); d.setUint8(o + 1, v >> 8 & 255); d.setUint8(o + 2, v >> 16 & 255); o += 3; } return new Blob([b], { type: 'audio/wav' });
}
