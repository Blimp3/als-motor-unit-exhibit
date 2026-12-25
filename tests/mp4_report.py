#!/usr/bin/env python3
"""What does a finished film file say about itself? Reads the index and the H.264 header of an MP4. Plain Python, needs no browser.

  python tests/mp4_report.py out/film.mp4            prints JSON; ends with 1 if something is wrong
  python tests/mp4_report.py --test out/film.mp4     changes the colour labels in small copies under out/probes/ and checks that the report complains

  from mp4_report import report; r = report('out/film.mp4'); r['problems']      # [] = all good

The colour labels stand in TWO places: the colr box of the container and the VUI part of the H.264 stream. Which of them a player reads differs from player to
player, so both must say the same. Wanted: BT.709 primaries, BT.709 transfer, BT.709 matrix, TV range = 1/1/1 and full range 0."""
import json, os, re, struct, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools')); from soma import index      # place, size and moment of every packet: the exporter's own check reads them, so both say the same
KIDS = {'moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf'}
PRIM = {1: 'BT.709', 2: 'not said', 5: 'BT.601 (PAL)', 6: 'BT.601 (NTSC)', 7: 'SMPTE 240M', 9: 'BT.2020', 11: 'DCI-P3', 12: 'Display P3'}
TRAN = {1: 'BT.709', 2: 'not said', 4: 'gamma 2.2', 5: 'gamma 2.8', 6: 'BT.601', 8: 'linear', 13: 'sRGB', 14: 'BT.2020 10 bit', 15: 'BT.2020 12 bit', 16: 'PQ (HDR)', 18: 'HLG (HDR)'}
MATR = {0: 'RGB', 1: 'BT.709', 2: 'not said', 5: 'BT.601 (PAL)', 6: 'BT.601 (NTSC)', 7: 'SMPTE 240M', 9: 'BT.2020'}
PROFILE = {66: 'Baseline', 77: 'Main', 88: 'Extended', 100: 'High', 110: 'High 10', 122: 'High 4:2:2', 244: 'High 4:4:4'}
WANT = (1, 1, 1, 0)
# Why 1 and not 13, checked against packer() in engine/export/film-export.js:
WHY = ('1 is the label ordinary HD video carries, and players show such values on a normal screen as they are; the exporter only applies the BT.709 matrix and the range 16..235, so the file holds the screen values '
       'of the engine (made with the sRGB curve) and they come out as in the app. 13 would name that curve more exactly, but it is rare in video files: some programs ignore it and others convert, so the look would differ '
       'from player to player, while with 1 only a colour managed player such as QuickTime on a Mac may show dark and middle tones a little lighter.')

def boxes(b, a=0, z=None):
    """[(type, first byte of the content, end)] of one level"""
    z = len(b) if z is None else z; out = []
    while a + 8 <= z:
        n, k = struct.unpack('>I4s', b[a:a + 8]); h = 8
        if n == 1: n = struct.unpack('>Q', b[a + 8:a + 16])[0]; h = 16
        if n == 0: n = z - a
        if n < h or a + n > z: raise ValueError(f'broken box {k!r} at byte {a}')
        out.append((k.decode('latin1'), a + h, a + n)); a += n
    return out

def find(b, path, a=0, z=None):
    """The boxes at the end of a path such as mdia/minf/stbl"""
    here = [(a, len(b) if z is None else z)]
    for name in path.split('/'): here = [(x, y) for p, q in here for k, x, y in boxes(b, p, q) if k == name]
    return here

class Bits:
    def __init__(self, nal): self.s = ''.join(f'{x:08b}' for x in re.sub(rb'\x00\x00\x03', b'\x00\x00', nal)); self.at = 0
    def u(self, n=1):
        if self.at + n > len(self.s): raise ValueError('the H.264 header is too short')
        self.at += n; return int(self.s[self.at - n:self.at] or '0', 2)
    def ue(self):
        z = 0
        while not self.u(): z += 1
        return (1 << z) - 1 + self.u(z)
    def se(self): k = self.ue(); return (k + 1) // 2 if k & 1 else -(k // 2)

def sps(nal):
    """The parts of an H.264 sequence header (ITU-T H.264, 7.3.2.1.1 and annex E) that a player needs."""
    b = Bits(nal[1:]); p = b.u(8); b.u(8); r = dict(profile=PROFILE.get(p, str(p)), level=b.u(8) / 10); b.ue(); chroma = 1; depth = 8
    if p in (100, 110, 122, 244, 44, 83, 86, 118, 128):
        chroma = b.ue()
        if chroma == 3: b.u()
        depth = 8 + b.ue(); b.ue(); b.u()
        if b.u():
            for i in range(12 if chroma == 3 else 8):
                if b.u():
                    last = nxt = 8
                    for _ in range(16 if i < 6 else 64):
                        if nxt: nxt = (last + b.se()) % 256
                        last = nxt or last
    b.ue(); k = b.ue()
    if k == 0: b.ue()
    elif k == 1: b.u(); b.se(); b.se(); [b.se() for _ in range(b.ue())]
    refs = b.ue(); b.u(); w = (b.ue() + 1) * 16; h = b.ue() + 1; frame = b.u(); h *= 16 * (2 - frame)
    if not frame: b.u()
    b.u(); sx, sy = (1 if chroma == 3 else 2), (2 if chroma == 1 else 1) * (2 - frame)
    if b.u(): x0, x1, y0, y1 = b.ue(), b.ue(), b.ue(), b.ue(); w -= sx * (x0 + x1); h -= sy * (y0 + y1)
    r.update(size=[w, h], bits=depth, chroma={0: '4:0:0', 1: '4:2:0', 2: '4:2:2', 3: '4:4:4'}[chroma], interlaced=not frame, referencePictures=refs, colour=None, pixelAspect=None, reordered=None)
    if not b.u(): return r
    if b.u():
        i = b.u(8); r['pixelAspect'] = [b.u(16), b.u(16)] if i == 255 else [1, 1] if i == 1 else None if i == 0 else f'table entry {i}'
    if b.u(): b.u()
    if b.u():                                   # video_signal_type_present_flag
        b.u(3); full = b.u(); r['colour'] = ([b.u(8), b.u(8), b.u(8)] if b.u() else [2, 2, 2]) + [full]
    if b.u(): b.ue(); b.ue()
    if b.u(): b.u(32); b.u(32); b.u()
    hrd = [False, False]
    for i in (0, 1):
        hrd[i] = bool(b.u())
        if hrd[i]:
            n = b.ue() + 1; b.u(8)
            for _ in range(n): b.ue(); b.ue(); b.u()
            b.u(20)
    if any(hrd): b.u()
    b.u()
    if b.u(): b.u(); b.ue(); b.ue(); b.ue(); b.ue(); r['reordered'] = b.ue()       # pictures whose showing order differs from their order in the file
    return r

def words(c):
    """The four colour numbers as a sentence part"""
    if not c: return 'nothing'
    return f'{PRIM.get(c[0], c[0])} primaries, {TRAN.get(c[1], c[1])} transfer, {MATR.get(c[2], c[2])} matrix, {"full (PC)" if c[3] else "TV"} range ({c[0]}/{c[1]}/{c[2]}, flag {c[3]})'

def pulse(rate):
    """Does the bit rate rise and fall at regular places? Each second is measured against its neighbours, then compared with itself some seconds later: 1 = repeats perfectly, 0 = no rule."""
    n = len(rate)
    if n < 8: return dict(everySeconds=None, strength=None, words='too short to say (needs 8 seconds or more)')
    d = []
    for i, v in enumerate(rate): near = rate[max(0, i - 3):i + 4]; m = sum(near) / len(near); d.append(v / m - 1 if m else 0)
    e = sum(x * x for x in d) / n; best = (0, None)
    if e < 1e-6: return dict(everySeconds=None, strength=0, words='the bit rate is flat')
    for lag in range(2, min(12, n // 4) + 1):
        c = sum(d[i] * d[i + lag] for i in range(n - lag)) / (n - lag) / e
        if c > best[0] + .05: best = (c, lag)
    swing = (sum(abs(x) for x in d) / n) * 100; yes = best[0] > max(.5, 2.5 / n ** .5) and swing > 5      # chance alone reaches about 2 / sqrt(n), so a short clip needs a clearer pulse
    return dict(everySeconds=best[1] if yes else None, strength=round(best[0], 2), swingPercent=round(swing, 1), words=f'a pulse every {best[1]} s: neighbouring seconds differ by about {swing:.0f}%' if yes else f'no regular pulse (neighbouring seconds differ by about {swing:.0f}%, without a rule)')

def track(b, a, z):
    """One track: times in seconds, and size, place and key flag of every sample"""
    one = lambda path: next(iter(find(b, path, a, z)), None); u32 = lambda at: struct.unpack('>I', b[at:at + 4])[0]
    h = one('mdia/hdlr')[0]; m = one('mdia/mdhd')[0]; v1 = b[m]; scale, media = struct.unpack('>IQ', b[m + 20:m + 32]) if v1 else struct.unpack('>II', b[m + 12:m + 20])
    t = dict(kind=b[h + 8:h + 12].decode('latin1'), scale=scale, seconds=media / scale); st = 'mdia/minf/stbl/'
    s = one(st + 'stts')[0]; t['steps'] = [struct.unpack('>II', b[s + 8 + 8 * i:s + 16 + 8 * i]) for i in range(u32(s + 4))]
    s = one(st + 'stsz')[0]; k = u32(s + 8); t['sizes'] = [u32(s + 4)] * k if u32(s + 4) else list(struct.unpack(f'>{k}I', b[s + 12:s + 12 + 4 * k]))
    s = one(st + 'stss'); t['keys'] = [x - 1 for x in struct.unpack(f'>{u32(s[0] + 4)}I', b[s[0] + 8:s[0] + 8 + 4 * u32(s[0] + 4)])] if s else list(range(k))
    s = one(st + 'co64') or one(st + 'stco'); wide = bool(one(st + 'co64')); k = u32(s[0] + 4); t['chunks'] = list(struct.unpack(f'>{k}{"Q" if wide else "I"}', b[s[0] + 8:s[0] + 8 + (8 if wide else 4) * k]))
    t['ctts'] = bool(one(st + 'ctts')); s = one('edts/elst'); t['edits'] = []
    if s:
        for i in range(u32(s[0] + 4)): t['edits'].append(struct.unpack('>Qq', b[s[0] + 8 + 20 * i:s[0] + 24 + 20 * i]) if b[s[0]] else struct.unpack('>Ii', b[s[0] + 8 + 12 * i:s[0] + 16 + 12 * i]))
    s = one(st + 'stsd')[0]; name, x, y = boxes(b, s + 8)[0] if b[s + 4:s + 8] == b'\0\0\0\1' else ('?', 0, 0); t['entry'] = (name, x, y); return t

def report(path):
    """Everything about one film file as a dictionary. r['problems'] is empty when all is as it should be."""
    size = os.path.getsize(path); order, moov, ftyp, bad = [], None, b'', []
    with open(path, 'rb') as f:                 # the film may be larger than the RAM, so only the index is read
        at = 0
        while at < size:
            f.seek(at); h = f.read(16)
            if len(h) < 8: bad.append(f'{len(h)} loose bytes at the end'); break
            n, k = struct.unpack('>I4s', h[:8]); n = struct.unpack('>Q', h[8:16])[0] if n == 1 else n or size - at; order.append(k.decode('latin1'))
            if n < 8 or at + n > size: bad.append(f'the box {order[-1]} at byte {at} is cut off: the file is not complete'); break
            if k in (b'moov', b'ftyp'):
                f.seek(at); body = f.read(n)
                if k == b'moov': moov = body
                else: ftyp = body
            at += n
        if moov is None: return dict(file=path, bytes=size, boxes=order, problems=bad + ['no index (moov) in this file'])
        x = find(moov, 'moov/mvhd')[0][0]; scale, dur = struct.unpack('>IQ', moov[x + 20:x + 32]) if moov[x] else struct.unpack('>II', moov[x + 12:x + 20]); film = dur / scale
        T = [track(moov, a, z) for a, z in find(moov, 'moov/trak')]; V = next((t for t in T if t['kind'] == 'vide'), None); A = next((t for t in T if t['kind'] == 'soun'), None)
        if not V: return dict(file=path, bytes=size, boxes=order, problems=bad + ['no picture in this file'])
        f.seek(V['chunks'][0]); first = f.read(min(V['sizes'][0], 1 << 16))
    r = dict(file=os.path.relpath(path, ROOT).replace(os.sep, '/') if os.path.splitdrive(os.path.abspath(path))[0] == os.path.splitdrive(ROOT)[0] else path, bytes=size, brand=ftyp[8:12].decode('latin1'), brands=[ftyp[i:i + 4].decode('latin1') for i in range(16, len(ftyp), 4)], boxes=order)
    if order[:2] != ['ftyp', 'moov']: bad.append('the index does not come first: the film only starts after it has loaded completely')
    # Times. "shown" is what the edit list lets through, so the start silence of the sound does not count.
    shown = lambda t: sum(e[0] for e in t['edits'] if e[1] >= 0) / scale if t['edits'] else t['seconds']
    skip = lambda t: next((e[1] for e in t['edits'] if e[1] >= 0), 0) / t['scale']; late = lambda t: sum(e[0] for e in t['edits'] if e[1] < 0) / scale
    r['seconds'] = dict(film=round(film, 4), picture=round(shown(V), 4), sound=round(shown(A), 4) if A else None, soundMinusPicture=round(shown(A) - shown(V), 4) if A else None,
                        pictureStored=round(V['seconds'], 4), soundStored=round(A['seconds'], 4) if A else None, soundStartsAt=round(late(A) - skip(A), 4) if A else None)
    if A and abs(shown(A) - shown(V)) > .05: bad.append(f'picture and sound have different lengths: {shown(V):.3f} s and {shown(A):.3f} s')
    if A and A['seconds'] - skip(A) < shown(A) - .03: bad.append(f'the sound ends {shown(A) - A["seconds"] + skip(A):.3f} s before the picture')
    if abs(film - max(shown(t) for t in T)) > .05: bad.append('the film length does not fit its tracks')
    if not bad:
        try: bad += index(path)['faults']
        except ValueError as e: bad.append(str(e))
    # Pictures
    n = len(V['sizes']); step = V['steps'][0][1]; fps = V['scale'] / step; even = len(V['steps']) == 1; when, t = [], 0
    for c, d in V['steps']:
        for _ in range(c): when.append(t / V['scale']); t += d
    ks = V['keys'] + [n]; gaps = [b - a for a, b in zip(ks, ks[1:])]; key = [V['sizes'][i] for i in V['keys']]; rest = [s for i, s in enumerate(V['sizes']) if i not in set(V['keys'])]
    r['pictures'] = dict(count=n, keyPictures=len(V['keys']), largestKeyGapSeconds=round(max(gaps) / fps, 3), framesPerSecond=round(fps, 4), evenSteps=even, keyPictureSizeRatio=round((sum(key) / len(key)) / (sum(rest) / len(rest)), 2) if rest and sum(rest) else None)
    if V['keys'][:1] != [0]: bad.append('the first picture is not a key picture')
    if not even: bad.append('the pictures do not all have the same length')
    if max(gaps) / fps > 4: bad.append(f'{max(gaps) / fps:.1f} s without a key picture: jumping in the player gets slow')
    secs = [0] * max(1, int(when[-1]) + 1); have = [0] * len(secs)
    for w, s in zip(when, V['sizes']): secs[int(w)] += s * 8; have[int(w)] += 1
    rate = [round(b * fps / max(1, c) / 1e6, 2) for b, c in zip(secs, have)]; whole = [x for x, c in zip(rate, have) if c > fps / 2] or rate      # a short last second is scaled up to a full one
    r['bitRate'] = dict(meanMbit=round(sum(V['sizes']) * 8 / (n / fps) / 1e6, 2), highestMbit=max(whole), lowestMbit=min(whole), perSecondMbit=rate, pulse=pulse(whole))
    if A: r['sound'] = dict(codec=A['entry'][0], rate=A['scale'], packets=len(A['sizes']), kbit=round(sum(A['sizes']) * 8 / A['seconds'] / 1000), startSilenceSkippedSamples=next((e[1] for e in A['edits'] if e[1] >= 0), 0))
    # The picture's own header, and the same facts as the container tells them
    name, x, y = V['entry']; W, H = struct.unpack('>HH', moov[x + 24:x + 28]); inner = {k: (a, z) for k, a, z in boxes(moov, x + 78, y)}; nals = []
    if name not in ('avc1', 'avc3') or 'avcC' not in inner: return dict(r, codec=name, problems=bad + [f'this tool only reads H.264, not {name}'])
    a, z = inner['avcC']; k = moov[a + 5] & 31; q = a + 6
    for _ in range(k): n1 = struct.unpack('>H', moov[q:q + 2])[0]; nals.append(moov[q + 2:q + 2 + n1]); q += 2 + n1
    s = sps(nals[0]); r['codec'] = f'{name}.{moov[a + 1:a + 4].hex()}'; r['h264'] = {k: s[k] for k in ('profile', 'level', 'bits', 'chroma', 'interlaced', 'referencePictures', 'reordered')}; r['size'] = [W, H]
    if s['size'] != [W, H]: bad.append(f'the container says {W}x{H}, the picture is {s["size"][0]}x{s["size"][1]}')
    if (s['bits'], s['chroma']) != (8, '4:2:0') or s['interlaced']: bad.append('not 8 bit 4:2:0 progressive: phones and televisions may not play it')
    if moov[a + 1:a + 4] != nals[0][1:4]: bad.append('codec name and picture header do not agree')
    if V['ctts'] or s['reordered']: r['h264']['note'] = 'pictures are stored in another order than they are shown'
    L = (moov[a + 4] & 3) + 1; q = 0; own = []
    while q + L < len(first): n1 = int.from_bytes(first[q:q + L], 'big'); own.append(first[q + L:q + L + n1]); q += L + n1
    twin = next((x for x in own if x and x[0] & 31 == 7), None)
    if twin and twin != nals[0]: bad.append('a second, different picture header lies inside the stream'); s['colour'] = sps(twin)['colour']
    pasp = struct.unpack('>II', moov[inner['pasp'][0]:inner['pasp'][0] + 8]) if 'pasp' in inner else None; r['pixelAspect'] = dict(container=list(pasp) if pasp else None, stream=s['pixelAspect'])
    if any(p and p[0] != p[1] for p in (pasp, s['pixelAspect']) if not isinstance(p, str)) or isinstance(s['pixelAspect'], str): bad.append('the pixels are not square: some players will stretch the picture')
    # Colour
    box = None
    if 'colr' in inner:
        a, z = inner['colr']; kind = moov[a:a + 4].decode('latin1')
        if kind in ('nclx', 'nclc'): box = list(struct.unpack('>HHH', moov[a + 4:a + 10])) + [moov[a + 10] >> 7 if kind == 'nclx' else 0]
        else: bad.append(f'the colr box holds {kind}, not the plain colour numbers')
    own = s['colour']; same = bool(box and own and box == own); good = same and tuple(box) == WANT
    r['colour'] = dict(container=box, stream=own, order='primaries, transfer, matrix, full range flag', containerWords=words(box), streamWords=words(own), sameEverywhere=same, asWanted=good)
    if good: say = 'QuickTime, VLC, Chrome and phones are all told the same: BT.709 colours in TV range. It does not matter whether a player reads the container or the stream.'
    elif same: say = f'All players are told the same thing, but not what the film is made in: {words(box)}. Wanted: {words(WANT)}.'
    elif not box and not own: say = 'No player is told anything about the colours. Each one guesses, often from the picture size.'
    elif not box or not own: say = f'Only the {"stream" if own else "container"} says something ({words(own or box)}). A player that looks in the other place has to guess.'
    else: say = f'Players are told two different things. Those that trust the stream see {words(own)}: Edge does (measured for the matrix), and so does Chrome, which has the same engine; VLC and many television and phone chips as far as known. Those that trust the container see {words(box)}: QuickTime and other Apple players as far as known. The film will not look the same everywhere.'
    r['colour']['words'] = say; r['colour']['whyTransferIs1'] = WHY
    if not good: bad.append('colour: ' + say)
    r['problems'] = bad; return r

def test(path):
    """Copies with a wrong label must be found out, and the film itself must be clean."""
    out = os.path.join(ROOT, 'out', 'probes'); os.makedirs(out, exist_ok=True); fails = []
    with open(path, 'rb') as f: b = f.read()
    if len(b) > 100e6: sys.exit('take a short test film: the test makes copies of it')
    i = b.index(b'colrnclx') + 8; j = b.index(b'avcC') + 10; n = struct.unpack('>H', b[j:j + 2])[0]; j += 2; nal = b[j:j + n]
    def bits(shift, value, count):              # change bits inside the H.264 header. The size stays the same, so all places in the file stay right
        raw = int.from_bytes(nal, 'big'); at = len(nal) * 8 - shift - count; raw = raw & ~(((1 << count) - 1) << at) | value << at; return b[:j] + raw.to_bytes(n, 'big') + b[j + n:]
    # where do the 24 colour bits stand? Change one place after another until the reader sees exactly the wanted change
    place = next((k for k in range(40, len(nal) * 8 - 24) if int.from_bytes(nal, 'big') >> (len(nal) * 8 - k - 24) & 0xffffff == 0x010101 and (sps(bits(k + 8, 13, 8)[j:j + n])['colour'] or [0, 0])[1] == 13), None)
    cases = {'as it is': (b, None), 'container says sRGB transfer (13)': (b[:i + 2] + b'\0\x0d' + b[i + 4:], 'two different'), 'container says BT.601 matrix (6)': (b[:i + 4] + b'\0\6' + b[i + 6:], 'two different'), 'container says full range': (b[:i + 6] + b'\x80' + b[i + 7:], 'two different'),
             'no colr box': (b[:i - 8] + b'free' + b[i - 4:], 'Only the stream'), 'the last 1000 bytes are missing': (b[:-1000], 'cut off')}
    if place: cases['stream says sRGB transfer (13)'] = (bits(place + 8, 13, 8), 'two different'); cases['both say sRGB transfer (13)'] = ((lambda c: c[:i + 2] + b'\0\x0d' + c[i + 4:])(bits(place + 8, 13, 8)), 'not what the film is made in'); cases['stream says full range'] = (bits(place - 2, 1, 1), 'two different')
    else: fails.append('no colour numbers found in the stream of this film')
    for k, (name, (data, must)) in enumerate(cases.items()):
        p = os.path.join(out, f'label-{k}.mp4')
        with open(p, 'wb') as f: f.write(data)
        r = report(p); got = r['problems']; ok = not got if must is None else any(must in x for x in got); c = r.get('colour') or {}
        print('PASS' if ok else 'FAIL', f'{name}: container {c.get("container")}, stream {c.get("stream")} -> {got[0] if got else "no complaint"}'); ok or fails.append(name)
        if k and k != 1: os.remove(p)           # one good and one wrong copy stay for other tests
    print('FAIL ' + ', '.join(fails) if fails else 'PASS mp4_report'); return not fails

if __name__ == '__main__':
    a = sys.argv[1:]; sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    if not a: sys.exit(__doc__)
    if a[0] == '--test': sys.exit(0 if test(a[1] if len(a) > 1 else os.path.join(ROOT, 'out', 'lead', 'path-test.mp4')) else 1)
    r = report(a[0]); print(json.dumps(r, indent=1, ensure_ascii=False)); sys.exit(1 if r['problems'] else 0)
