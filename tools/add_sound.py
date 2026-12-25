#!/usr/bin/env python3
"""Soma: put the finished sound under the silent film that tools/encode.py made on a rented computer. The pictures are copied byte for byte and never encoded again.

  python tools/add_sound.py media/silent.mp4 --check                               is the file from the rented computer whole and right? Seconds, no browser, changes nothing.
                                                                                   Do this before you give the rented computer back
  python tools/add_sound.py media/silent.mp4 --out media/the-message.mp4           add film/audio/mix.wav and check the finished film
  python tools/add_sound.py media/silent.mp4 --out media/the-message.mp4 --replace the same, and the film that already has this name is replaced once the new one has passed every check
  python tools/add_sound.py media/silent.mp4 --out media/the-message.mp4 --with ffmpeg    the sound is made by ffmpeg instead of the browser (SOMA_FFMPEG or --ffmpeg says where it is)

silent.json must lie beside silent.mp4 (or say --json). It names the number of pictures, the size, the rate, the first picture and the checksum, and all of them are compared.
How it works: Python reads the index of the silent film and every picture in it. A hidden browser encodes the sound once, as one track, with the functions of our own film exporter, and lays out the new
index with engine/export/mp4.js. Python then writes index, pictures and sound to <out>.with-sound.unchecked.mp4, reads that file again from the disk and compares every picture with the silent film. After that
come the checks of tools/soma.py: boxes, lengths, colour marks, key frames, and a hidden browser plays it. Only then the film gets its name. If anything is wrong there is no film with that name,
and an older one stays as it is. Beside the film: <film>.mp4.json says how it was made, <film>.mp4.report.json what was measured.
HEVC (H.265) always takes the way through ffmpeg: our own index writer knows H.264 only, and ffmpeg copies the pictures with -c:v copy without looking at them. The checks are the same: every encoded picture is
compared byte for byte with the silent film, the sound is decoded and compared with the mix, and tools/soma.py judges boxes, lengths, colour marks and key frames.
You need this file only for a silent film of tools/encode.py. python tools/soma.py film --encoder ... makes picture and sound with one command.
What it does not take: B-frames, sound that is already there, another size, rate or number of pictures than silent.json says, pictures that are left out or moved by an edit list, other colour marks than
BT.709 in TV range, and files in pieces ("fragmented"). It says which of these it found.
Test of all this: python tests/add_sound_test.py
"""
import argparse, hashlib, json, os, re, shutil, struct, sys, time
from fractions import Fraction
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import soma as S, encode as E
ROOT = S.ROOT; WORK = 'out/add-sound'; FORM = 'soma-silent / 1'      # the form of silent.json, the same words as in tools/encode.py
BLOCK = 1 << 22

class Wrong(Exception): """Something is not as it must be, in words for the owner."""

# ------------------------------------------------------------------------------------------------------------------- reading an MP4
def index(path):
    """Boxes, places of the data and all tracks of an ordinary MP4, however its writer laid it out: the index before or behind the data, 32 or 64 bit places, any number of pictures in a chunk."""
    size, at, top, moov, data = os.path.getsize(path), 0, [], None, []
    with open(path, 'rb') as f:
        while at < size:
            f.seek(at); h = f.read(16); head = 8
            if len(h) < 8: raise Wrong('has loose bytes at its end, so it is not whole. Copy it again')
            n, kind = struct.unpack('>I4s', h[:8])
            if n == 1 and len(h) == 16: n, head = struct.unpack('>Q', h[8:])[0], 16
            elif n == 0: n = size - at      # "until the end of the file"
            if n < head or at + n > size: raise Wrong(f'is cut off or damaged at byte {at} of {size}. Copy it again' if top else 'is not an MP4 file')
            top.append(kind.decode('latin1'))
            if kind == b'moov': f.seek(at + head); moov = f.read(n - head)
            if kind == b'mdat': data.append((at + head, at + n))
            at += n
    if 'moof' in top: raise Wrong('is stored in pieces (fragmented). It must be one ordinary MP4 with one index, as ffmpeg writes it with -movflags +faststart')
    if moov is None: raise Wrong('has no index (moov), so it was never finished. Encode or copy it again')
    try:
        m = S.boxes(moov, 0, len(moov)); a = m['mvhd'][0][0]
        if 'mvex' in m: raise Wrong('is stored in pieces (fragmented). It must be one ordinary MP4 with one index, as ffmpeg writes it with -movflags +faststart')
        T = [track(moov, *t) for t in m.get('trak', [])]
    except (ValueError, KeyError, IndexError, struct.error) as e: raise Wrong(f'has a damaged index ({type(e).__name__}: {e}). Copy it again') from None
    return dict(boxes=top, data=data, scale=struct.unpack_from('>I', moov, a + (20 if moov[a] else 12))[0], tracks=T, bytes=size)

def track(b, a, z):
    """One track: where every packet lies, how long it is shown, which are key frames, and what the edit list does to it."""
    u32 = lambda p: struct.unpack_from('>I', b, p)[0]; t = S.boxes(b, a, z); m = S.boxes(b, *t['mdia'][0]); mi = S.boxes(b, *m['minf'][0]); st = S.boxes(b, *mi['stbl'][0])
    def lines(a, z, form):      # version and flags, the number of lines, then the lines
        n, each = u32(a + 4), struct.calcsize('>' + form)
        if a + 8 + n * each > z: raise ValueError('a table is cut off')
        return list(struct.iter_unpack('>' + form, b[a + 8:a + 8 + n * each]))
    sz, end = st['stsz'][0]; same, n = u32(sz + 4), u32(sz + 8)
    if not same and sz + 12 + 4 * n > end: raise ValueError('the table of sizes is cut off')
    sizes = [same] * n if same else struct.unpack_from(f'>{n}I', b, sz + 12); chunks = [x[0] for x in (lines(*st['co64'][0], 'Q') if 'co64' in st else lines(*st['stco'][0], 'I'))]
    runs = lines(*st['stsc'][0], 'III'); places, r = [], -1
    for c, at in enumerate(chunks, 1):
        if r + 1 < len(runs) and runs[r + 1][0] == c: r += 1
        if r < 0: raise ValueError('the first chunk is not described')
        for _ in range(runs[r][1]): places.append((at, sizes[len(places)])); at += places[-1][1]      # more packets than sizes: IndexError
    steps = lines(*st['stts'][0], 'II')
    if len(places) != n or sum(c for c, _ in steps) != n: raise ValueError('its tables do not name the same number of pictures')
    hd, th = m['mdhd'][0][0], t['tkhd'][0][0]; mat = th + (52 if b[th] else 40); ed = S.boxes(b, *t['edts'][0]).get('elst') if 'edts' in t else None; dr = S.boxes(b, *mi['dinf'][0])['dref'][0] if 'dinf' in mi else None; sd = st['stsd'][0]; hl = m['hdlr'][0][0]
    return dict(kind=b[hl + 8:hl + 12].decode('latin1'), scale=u32(hd + (20 if b[hd] else 12)), steps=steps, places=places, keys=[x - 1 for x, in lines(*st['stss'][0], 'I')] if 'stss' in st else list(range(n)), moved=any(x for _, x in lines(*st['ctts'][0], 'II')) if 'ctts' in st else False,
                edits=[(d, at, rate) for d, at, rate in lines(*ed[0], 'QqI' if b[ed[0][0]] else 'IiI')] if ed else [], matrix=struct.unpack_from('>9i', b, mat), shown=[x / 65536 for x in struct.unpack_from('>2I', b, mat + 36)],
                outside=bool(dr) and any(not b[p + 3] & 1 for v in S.boxes(b, dr[0] + 8, dr[1]).values() for p, _ in v), entries=[(k, b[p:q]) for k, v in S.boxes(b, sd[0] + 8, sd[1]).items() for p, q in v])

def stream(nal):
    """What the H.264 stream says about itself (ITU-T H.264, 7.3.2.1 and annex E). tools/soma.py has its own reader for the finished film, so that one mistake cannot hide in both."""
    s = ''.join(f'{x:08b}' for x in re.sub(rb'\x00\x00\x03', b'\x00\x00', nal[1:])); at = 0
    def u(n=1):
        nonlocal at; at += n
        if at > len(s): raise ValueError('the stream header is too short')
        return int(s[at - n:at], 2)
    def ue():
        z = 0
        while not u(): z += 1
        return (1 << z) - 1 + (u(z) if z else 0)
    def se(): k = ue(); return (k + 1) // 2 if k & 1 else -(k // 2)
    r = dict(profile=u(8), limits=u(8), level=u(8)); ue(); r.update(chroma=1, bits=8)
    if r['profile'] in (100, 110, 122, 244, 44, 83, 86, 118, 128):
        r['chroma'] = ue(); r['chroma'] == 3 and u(); r['bits'] = 8 + max(ue(), ue()); u()
        if u():
            for i in range(12 if r['chroma'] == 3 else 8):
                if u():
                    last = nxt = 8
                    for _ in range(16 if i < 6 else 64):
                        if nxt: nxt = (last + se()) % 256
                        last = nxt or last
    ue(); k = ue()
    if k == 0: ue()
    elif k == 1: u(); se(); se(); [se() for _ in range(ue())]
    ue(); u(); w = (ue() + 1) * 16; h = ue() + 1; r['interlaced'] = not u(); h *= 32 if r['interlaced'] else 16
    if r['interlaced']: u()
    u()
    if u(): x0, x1, y0, y1 = ue(), ue(), ue(), ue(); w -= (1 if r['chroma'] == 3 else 2) * (x0 + x1); h -= (2 if r['chroma'] == 1 else 1) * (2 if r['interlaced'] else 1) * (y0 + y1)
    r.update(width=w, height=h, square=True, colour=None, chromaPlace=0, rate=None, reorder=0)
    if not u(): return r
    if u(): k = u(8); r['square'] = k in (0, 1) or k == 255 and u(16) == u(16)
    if u(): u()
    if u(): u(3); full = u(); r['colour'] = ([u(8), u(8), u(8)] if u() else [2, 2, 2]) + [full]
    if u(): r['chromaPlace'] = max(ue(), ue())      # 0 = on the left column
    if u(): unit, ticks = u(32), u(32); fixed = u(); r['rate'] = ticks / unit / 2 if fixed and unit else None
    hrd = 0
    for _ in 'nv':
        if u():
            hrd = 1; k = ue() + 1; u(8)
            for _ in range(k): ue(); ue(); u()
            u(20)
    if hrd: u()
    u()
    if u(): u(); ue(); ue(); ue(); ue(); r['reorder'] = ue()
    return r

def entry(t):
    """The description of the pictures in the index: size, the stream header (avcC) that is copied as it is, colour, shape of a pixel."""
    if len(t['entries']) != 1: raise Wrong(f'describes its pictures {len(t["entries"])} times. The whole film must have one description, so it must come from one encode')
    kind, b = t['entries'][0]
    if kind != 'avc1': raise Wrong(f'holds "{kind}" pictures. Only H.264 with its settings in the index (avc1) can be taken over')
    try:
        inner = S.boxes(b, 78, len(b)); at = lambda k: b[inner[k][0][0]:inner[k][0][1]]; avcC = at('avcC'); k = struct.unpack_from('>H', avcC, 6)[0]; own = stream(avcC[8:8 + k]) if avcC[5] & 31 == 1 else None; c = at('colr') if 'colr' in inner else None; p = struct.unpack('>II', at('pasp')) if 'pasp' in inner else (1, 1)
        colour = None if c is None else [*struct.unpack_from('>HHH', c, 4), c[10] >> 7 if c[:4] == b'nclx' else 0] if c[:4] in (b'nclx', b'nclc') else c[:4].decode('latin1')
    except (KeyError, ValueError, IndexError, struct.error) as e: raise Wrong(f'has a damaged description of its pictures ({type(e).__name__}: {e}). Copy it again') from None
    if not own: raise Wrong('changes its picture settings on the way (several stream headers). The film must come from one encode')
    return dict(size=struct.unpack_from('>HH', b, 24), avcC=avcC, stream=own, colour=colour, square=p[0] == p[1], other=sorted(set(inner) - {'avcC', 'colr', 'pasp', 'btrt', 'free'}))

def slice_head(b):
    """The first two numbers of a slice: the block it begins with, and its kind (0 and 3 from earlier pictures, 1 = B, 2 and 4 on its own)."""
    s = ''.join(f'{x:08b}' for x in b.replace(b'\0\0\3', b'\0\0')); out, at = [], 0
    for _ in range(2):
        z = s.find('1', at) - at; code = s[at + z:at + 2 * z + 1] if z >= 0 else ''
        if len(code) != z + 1: return None, None
        out.append(int(code, 2) - 1); at += 2 * z + 1
    return out[0], out[1] % 5

def pictures(path, places):
    """Reads every picture: its SHA-256, and from the stream itself whether it is a key frame. Stops at a picture that is damaged or that this way of storing cannot hold."""
    sums, keys = [], []
    with open(path, 'rb') as f:
        for i, (at, n) in enumerate(places):
            f.seek(at); b, k, kinds, starts = f.read(n), 0, set(), 0
            while k + 5 <= len(b):
                kind = b[k + 4] & 31; kinds.add(kind)
                if kind in (1, 5):
                    first, how = slice_head(b[k + 5:k + 25]); starts += first == 0
                    if how == 1: raise Wrong(f'has B-frames (picture {i}). Encode it again with -bf 0')
                k += 4 + struct.unpack_from('>I', b, k)[0]
            if len(b) != n or k != n or not kinds & {1, 5} or {1, 5} <= kinds: raise Wrong(f'is damaged at picture {i}. Copy it again')
            if starts != 1: raise Wrong(f'holds {starts} pictures under the number {i}, so its index does not fit')
            if kinds & {7, 8}: raise Wrong(f'repeats the stream header inside picture {i}. It belongs into the index only: ffmpeg does that by itself when it writes an .mp4, without repeat-headers')
            sums.append(hashlib.sha256(b).digest()); 5 in kinds and keys.append(i)
    return sums, keys

def sha256(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        while b := f.read(BLOCK): h.update(b)
    return h.hexdigest()

# ------------------------------------------------------------------------------------------------------------------- the silent film
def told(path):
    """silent.json: what the other computer says it made."""
    name = os.path.basename(path)
    try:
        with open(path, encoding='utf8') as f: j = json.load(f)
    except FileNotFoundError: raise Wrong(f'there is no {path}. tools/encode.py writes it beside the film: bring both files home, or say where it is with --json') from None
    except (OSError, ValueError) as e: raise Wrong(f'{name} cannot be read ({e}). Copy it again') from None
    if not isinstance(j, dict) or j.get('form') != FORM: raise Wrong(f'{name} is not a description of a silent film in the form "{FORM}". Take the file that tools/encode.py wrote')
    lost = [k for k in ('sha256', 'pictures', 'width', 'height', 'fps', 'firstPicture') if not isinstance(j.get(k), str if k == 'sha256' else int)]
    if lost or j['pictures'] < 1 or j['fps'] < 1 or j['firstPicture'] < 0: raise Wrong(f'{name} does not say everything that is needed: {", ".join(lost) or "a number is wrong"}')
    return j

def silent(path, j, say=print):
    """Everything about the silent film that must be right before its pictures are taken over. Raises Wrong with all that is not."""
    N, W, H, F = (j[k] for k in ('pictures', 'width', 'height', 'fps')); got = sha256(path)
    if got != j['sha256']: raise Wrong(f'is not the file that its description belongs to (checksum {got[:16]}..., it should be {j["sha256"][:16]}...). Copy both files again')
    x = index(path); V = [t for t in x['tracks'] if t['kind'] == 'vide']; other = [t['kind'] for t in x['tracks'] if t['kind'] != 'vide']
    if len(V) != 1 or other: raise Wrong(('already has a sound track' if 'soun' in other else f'has {len(V)} picture tracks and {len(other)} others') + '. It must hold one picture track and nothing else')
    v = V[0]; n = len(v['places'])
    if n != N: raise Wrong(f'has {n} pictures, its description says {N}')
    e = entry(v); s = e['stream']; rates = {Fraction(v['scale'], d) if d else 0 for _, d in (v['steps'][:-1] if v['steps'][-1][0] == 1 and len(v['steps']) > 1 else v['steps'])}; bad = []; no = lambda ok, t: ok or bad.append(t)      # some writers do not know how long the very last picture lasts
    no(rates == {F}, 'it shows ' + ' and '.join(f'{float(r):g}' for r in sorted(rates)) + f' pictures per second, should be {F} all the time'); no(tuple(e['size']) == (s['width'], s['height']) == tuple(v['shown']) == (W, H), f'its size is {e["size"][0]}x{e["size"][1]} (in the stream {s["width"]}x{s["height"]}, shown as {v["shown"][0]:g}x{v["shown"][1]:g}), should be {W}x{H}')
    no(not v['moved'] and not s['reorder'], 'its pictures are not stored in the order they are shown, so it has B-frames. Encode it again with -bf 0'); no(v['matrix'] == (65536, 0, 0, 0, 65536, 0, 0, 0, 1 << 30), 'its index turns or moves the picture')
    edits, want = [d for d in v['edits'] if d[0] or d[1] >= 0], Fraction(n, F); no(rates != {F} or len(edits) < 2 and all(at == 0 and rate == 65536 and abs(Fraction(d, x['scale']) - want) <= Fraction(1, x['scale']) for d, at, rate in edits), f'its edit list leaves out, moves or repeats pictures: {edits}')      # (length, first unit, speed). One edit over everything is normal
    no(s['profile'] == 100 and s['level'] <= max(42, 52 if W * H * F > 1920 * 1088 * 60 else 0) and (s['chroma'], s['bits'], s['interlaced']) == (1, 8, False), f'it is not H.264 High up to level 4.2 with 8 bit 4:2:0 whole pictures: profile {s["profile"]}, level {s["level"] / 10}, chroma form {s["chroma"]}, {s["bits"]} bit{", interlaced" if s["interlaced"] else ""}')
    no(e['avcC'][4] & 3 == 3, 'it does not use 4 bytes for the length of each part of a picture'); no(e['square'] and s['square'], 'its pixels are not square'); no(s['chromaPlace'] == 0, 'its colour samples do not lie on the left (-chroma_sample_location left)')
    no(s['colour'] == [1, 1, 1, 0], f'its stream says {s["colour"] or "nothing"} about the colours, should be [1, 1, 1, 0] = BT.709 in TV range'); no(e['colour'] in (None, [1, 1, 1, 0]), f'its colour box says {e["colour"]}, should be [1, 1, 1, 0]'); no(not e['other'], f'the description of its pictures holds more than can be taken over: {", ".join(e["other"])}'); no(not v['outside'], 'its pictures lie in another file')
    no(all(any(a <= p and p + k <= z for a, z in x['data']) for p, k in v['places']), 'its index points outside the data')
    if bad: raise Wrong('cannot be taken over: ' + '; '.join(bad))
    sums, keys = pictures(path, v['places']); gop = 2 * F; missing = [i for i in range(0, n, gop) if i not in set(keys)]
    if keys != v['keys']: raise Wrong(f'marks other key frames in its index ({len(v["keys"])}) than its pictures are ({len(keys)})')
    if missing: raise Wrong(f'has no key frame at picture {missing[0]}. There must be one every {gop} pictures (-g {gop} -keyint_min {gop} -sc_threshold 0)')
    if len(keys) > len(range(0, n, gop)): say(f'[warn] {len(keys)} key frames, more than one every {gop} pictures. It plays well, but it is not what was asked for')
    if s['rate'] not in (None, F): say(f'[warn] the stream itself says {s["rate"]:g} pictures per second. Players go by the index, which says {F}')
    say(f'{n} pictures of {W}x{H}, {F} per second, {n / F:.3f} s, {len(keys)} key frames, H.264 High {s["level"] / 10}, no B-frames, BT.709 in TV range, {x["bytes"] / 1e6:.1f} MB. Boxes: {" ".join(x["boxes"])}. Checksum and every picture are right')
    return dict(places=v['places'], sums=sums, keys=keys, avcC=e['avcC'])

def voice(j, accept):
    """The captions are drawn into the pictures and follow the voice of that time. If the frames tell which voice.json they used, it must be the one at home."""
    made = (j.get('frames') or {}).get('versions') or {}; there = made.get('film/audio/voice.json'); here = S.sha(os.path.join(ROOT, 'film', 'audio', 'voice.json'))
    if there is None or there == here: return None
    text = 'the captions in the pictures follow another voice than film/audio/voice.json at home'
    if 'voice' not in accept: raise Wrong(text + '. Bring the voice.json, voice.wav and mix.wav that belong to these pictures, or draw them again. If you know that the captions still fit, say --accept voice')
    print(f'[warn] {text}. Accepted'); return text

# ------------------------------------------------------------------------------------------------------------------- the finished film
def join(new, path, places, d, runs):
    """Index, then pictures and sound in turns, straight from disk to disk. Nothing looks at or changes a picture here."""
    with open(new, 'wb') as out, open(path, 'rb') as v, open(os.path.join(d, 'sound.aac'), 'rb') as a:
        with open(os.path.join(d, 'film.head'), 'rb') as h: out.write(h.read())
        i = 0
        for kind, n, size in runs:
            before = out.tell()
            if kind == 'a': out.write(a.read(size))
            else:
                for at, k in places[i:i + n]: v.seek(at); out.write(v.read(k))
                i += n
            if out.tell() - before != size: raise Wrong('the silent film or the sound changed while it was copied. Run the same command again')
        out.flush(); os.fsync(out.fileno())

def proof(new, old, W, H, F):
    """The finished film, read again from the disk: are the pictures the ones of the silent film, and is the rest as in every film of ours? Returns (what is wrong, what was measured)."""
    try:
        x = index(new); v, a = ([t for t in x['tracks'] if t['kind'] == k] for k in ('vide', 'soun'))
        if len(v) != 1 or len(a) != 1: return [f'it has {len(v)} picture tracks and {len(a)} sound tracks'], {}
        v, a = v[0], a[0]; e = entry(v); sums, keys = pictures(new, v['places'])
    except Wrong as w: return [f'it {w}'], {}
    n = len(old['sums']); other = [i for i, (p, q) in enumerate(zip(old['sums'], sums)) if p != q]; bad = []; no = lambda ok, t: ok or bad.append(t); long = lambda t: Fraction(t['edits'][0][0], x['scale']) if len(t['edits']) == 1 else None
    no(len(sums) == n, f'it has {len(sums)} pictures, the silent film has {n}'); no(not other, f'{len(other)} pictures are not the ones of the silent film, the first is {other[:1]}'); no(e['avcC'] == old['avcC'], 'the stream header is not the one of the silent film'); no(keys == v['keys'] == old['keys'], 'other key frames are marked than in the silent film')
    no(long(v) == long(a) is not None, f'picture and sound do not have the same length: {long(v)} s and {long(a)} s'); no(x['boxes'].index('moov') < x['boxes'].index('mdat'), 'the index does not stand before the data')
    try: facts = S.inspect(new)
    except Exception as w: return bad + [f'it cannot be read: {type(w).__name__} {w}'], {}
    bad += S.judge(facts, n, F, W, H, True); [print(t, flush=True) for t in S.tell(facts)]
    return bad, dict(facts, copied=dict(pictures=n, different=len(other), sha256=hashlib.sha256(b''.join(sums)).hexdigest(), how='sha256 over the sha256 (32 bytes) of every encoded picture, the same number for the silent and the finished film'))

def described(j):
    """What the finished film says about its making, and the seconds of the mix it shows."""
    F = j['fps']; return (j.get('frames') or {}).get('settings') or dict(size=f'{j["width"]}x{j["height"]}', fps=F), j['firstPicture'] / F, j['pictures'] / F

def plain(path, j, say=print):
    """silent() for a film that is not H.264: the same demands, asked of tools/soma.py. Its pictures are never touched here, so fewer things can go wrong."""
    N, W, H, F = (j[k] for k in ('pictures', 'width', 'height', 'fps')); got = sha256(path)
    if got != j['sha256']: raise Wrong(f'is not the file that its description belongs to (checksum {got[:16]}..., it should be {j["sha256"][:16]}...). Copy both files again')
    x = S.inspect(path); bad = S.judge(x, N, F, W, H, False); s = x.get('stream') or {}
    if s.get('reorder') or E.level('hevc', W, H, F)[0] and s.get('level', 99) > float(E.level('hevc', W, H, F)[0]): bad.append(f'level {s.get("level")}, or pictures in another order than they are shown')
    if s and s.get('bits') != (own := (j.get('encoder') or {}).get('bits', 8)): bad.append(f'its pictures have {s.get("bits")} bit, its description says {own}')      # films from before December 24 say nothing, and have 8
    if bad: raise Wrong('cannot be taken over: ' + '; '.join(bad))
    say(f'{N} pictures of {W}x{H}, {F} per second, {N / F:.3f} s, HEVC {"Main 10" if s["bits"] == 10 else "Main"} level {s["level"]:g}, {s["bits"]} bit, no B-frames, BT.709 in TV range, {os.path.getsize(path) / 1e6:.1f} MB. Checksum and every picture are right')

def through_ffmpeg(new, path, mix, j, tool):
    """The sound under the silent film with ffmpeg, and the proof. Returns (what is wrong, what was measured)."""
    _, start, length = described(j); w = S.wav(mix); a, n = round(start * w['rate']), round(length * w['rate']); E.sounded(tool, path, mix, new, a, n, w['rate'], w['channels']); near = E.heard(tool, new, mix, a, n, w['channels'])
    facts = S.inspect(new); bad = S.judge(facts, j['pictures'], j['fps'], j['width'], j['height'], True, E.FRONT); [print(t, flush=True) for t in S.tell(facts)]
    if E.packets(new) != E.packets(path): bad.append('its pictures are not the ones of the silent film')
    if near['left'] > -10: bad.append(f'its sound is not the mix: what is left when the mix is taken away is only {-near["left"]:.0f} dB softer')
    return bad, dict(facts, soundLeft=near['left'])

def plays(out, mix, j, facts, codec=None):
    """A hidden browser plays the finished film. Here are no stored pictures to compare with: tools/encode.py did that where the film was made, and since then no byte of a picture has changed."""
    _, start, length = described(j); seen = {}; W, H, F = j['width'], j['height'], j['fps']; job = dict(mode='verify', out=out, size=f'{W}x{H}', fps=F, audio=mix, dir=None, **({'codec': codec} if codec else {}))
    done = S.run(job, timeout=120, note=seen.update, feed=lambda: dict(ranges=[dict(name='', a=0, b=j['pictures'])], cuts=[[start, length]], fade=0, sound=S.voice(os.path.join(ROOT, out)))); x = seen.get('playback')
    wrong, unseen = S.proven(done, x, j['pictures'], length, dict(j.get('quality') or dict(pictures=0, each=[]), first=j['firstPicture']))
    if wrong or unseen: raise Wrong(f'the finished file {"is wrong: " + "; ".join(wrong) if wrong else "could not be seen and heard to the end: " + "; ".join(unseen)}. It is {out}')
    if x.get('noPlayer'): print(f'[warn] nobody has seen this film in a player: the browser of this computer has no decoder for {x["noPlayer"]}. Open it once on a computer that plays HEVC', flush=True)
    return x

def finish(new, dst, replace):
    """Gives the checked film its name. Without --replace never over another file, also if it appeared a moment ago."""
    for k in range(40):      # a player that has the old film open blocks the swap for a moment
        try:
            if not replace and os.path.exists(dst): raise FileExistsError(dst)
            (os.replace if replace else os.rename)(new, dst); return
        except FileExistsError: raise Wrong(f'{dst} appeared in the meantime and is not replaced. The new film is {new}') from None
        except PermissionError:
            if k == 39: raise Wrong(f'{dst} is open in another program. The new film is {new}') from None
            time.sleep(.5)

def add(path, a):
    """The way from the silent film to the finished one."""
    name = os.path.basename(path); rel = lambda p: os.path.relpath(p, ROOT).replace(os.sep, '/'); about = a.json or os.path.splitext(path)[0] + '.json'
    if not os.path.isfile(path): raise Wrong(f'there is no {path}')
    if not a.check:
        try: out, mix = rel(os.path.join(ROOT, a.out or '')), rel(os.path.join(ROOT, a.audio))
        except ValueError: raise Wrong('--out and --audio must lie in the project folder') from None      # another drive
        dst = os.path.join(ROOT, out)
        if not out.startswith(('out/', 'media/')) or not out.lower().endswith('.mp4'): raise Wrong(f'--out must be an .mp4 file in out/ or media/, for example --out media/the-message.mp4, not {a.out}')
        if os.path.exists(dst) and os.path.samefile(dst, path): raise Wrong('--out is the silent film itself. Choose another name')
        if os.path.exists(dst) and not a.replace: raise Wrong(f'{out} already exists and stays as it is. Choose another --out, or say --replace')
        if mix.startswith('..'): raise Wrong('--audio must lie in the project folder')
    j = told(about); W, H, F, start = j['width'], j['height'], j['fps'], j['firstPicture'] / j['fps']; length = j['pictures'] / F
    if not a.check:      # what is quick to see comes before the long read
        if not a.audio or (wrong := S.sound(argparse.Namespace(audio=mix, film=described(j)[0].get('film')), start + length)): raise Wrong('a silent film needs no second step: --audio must name the finished sound' if not a.audio else wrong.replace(', or say --audio "" for a silent film', ''))
    warned = voice(j, a.accept); print(f'reading {name} ...', flush=True)
    try: codec = (S.inspect(path).get('stream') or {}).get('codec')
    except Exception: codec = None      # damaged: silent() says it in words
    way = 'ffmpeg' if codec else a.way
    try: old = plain(path, j) if codec else silent(path, j)
    except Wrong as w: raise Wrong(f'{name} {w}') from None
    if a.check: print(f'{name} is whole and can be taken over. Nothing was changed'); return
    if way == 'ffmpeg': tool = E.tools(a.ffmpeg)
    need, free = os.path.getsize(path) / 1e9 * 1.02 + 1, shutil.disk_usage(ROOT).free / 1e9
    if need > free: raise Wrong(f'the disk is too full: the film needs {need:.1f} GB, {free:.1f} GB are free. Make room and run the same command again')
    key = re.sub(r'[\\/:]+', '-', os.path.splitext(out)[0]).strip('.-'); d = f'{WORK}/{key}'; full = os.path.join(ROOT, d); lock, _ = S.only_one(full + '.lock', out); new = os.path.splitext(dst)[0] + '.with-sound.unchecked.mp4'; keep = False
    if not lock: raise Wrong(f'another command is making {out} right now')
    hold = S.leash(); S.keep_awake(True)      # Ctrl+C or a closed window also ends the hidden browser
    try:
        shutil.rmtree(full, ignore_errors=True); os.makedirs(full); os.makedirs(os.path.dirname(dst), exist_ok=True)
        if way == 'ffmpeg':
            print(f'ffmpeg makes the sound and copies the {j["pictures"]} pictures as they are into {rel(new)}', flush=True); bad, facts = through_ffmpeg(new, path, os.path.join(ROOT, mix), j, tool); keep = True; plan = dict(packets=(facts.get('sound') or {}).get('packets'), priming=E.FRONT)
        else:
            isKey = set(old['keys'])
            with open(os.path.join(full, 'pictures.json'), 'w', encoding='utf8') as f: json.dump({'W': W, 'H': H, 'fps': F, 'avcC': list(old['avcC']), 'pictures': [[n, int(i in isKey)] for i, (_, n) in enumerate(old['places'])], 'audio': mix, 'from': start}, f)
            if not S.run(dict(mode='script', script='tools/add-sound.js', args=dict(dir=d)), timeout=300): raise Wrong('the sound could not be encoded, see above. Nothing was changed')
            with open(os.path.join(full, 'order.json'), encoding='utf8') as f: plan = json.load(f)
            print(f'copying {j["pictures"]} pictures and the sound into {rel(new)}', flush=True); join(new, path, old['places'], full, plan['runs']); keep = True
            bad, facts = proof(new, old, W, H, F)
        if bad: raise Wrong(f'the finished file is wrong: {"; ".join(bad)}. It is {rel(new)}' + (f', {out} stays as it was' if os.path.exists(dst) else ''))
        print(f'all {j["pictures"]} pictures are the same bytes as in {name}', flush=True)
        seen = plays(rel(new), mix, j, facts, codec); finish(new, dst, a.replace); fr = j.get('frames') or {}; note = dict(file=os.path.basename(out), **(fr.get('settings') or dict(size=f'{W}x{H}', fps=F)), mode='film', seconds=[start, start + length], sound=dict(file=mix, id=S.sha(os.path.join(ROOT, mix))), made=time.strftime('%Y-%m-%dT%H:%M:%S%z'), by='tools/add_sound.py', soundBy=way, **({'notSeenInAPlayer': seen['noPlayer']} if seen.get('noPlayer') else {}), silent=j)
        report = dict(film=out, ok=True, settings=dict(size=f'{W}x{H}', fps=F, audio=mix, silent=name, **({'accepted': warned} if warned else {})), check=facts, sound=dict(packets=plan['packets'], priming=plan['priming'], madeBy=way), playback=seen)
        for end, what in (('.json', note), ('.report.json', report)):
            with open(dst + end, 'w', encoding='utf8') as f: json.dump(what, f, indent=1)
        print(f'{out}: finished and checked, {os.path.getsize(dst) / 1e6:.1f} MB. {os.path.basename(out)}.json says how it was made', flush=True)
    finally:
        S.keep_awake(False); shutil.rmtree(full, ignore_errors=True)
        if not keep and os.path.exists(new): os.remove(new)      # half written: worth nothing. A whole file that failed a check stays to be looked at
        lock.close()

def main():
    A = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); A.add_argument('silent', help='the silent film from tools/encode.py'); A.add_argument('--out', help='the finished film, in out/ or media/'); A.add_argument('--audio', default='film/audio/mix.wav', help='the finished sound (WAV, 48000 samples per second)')
    A.add_argument('--json', help='default: the name of the silent film with .json'); A.add_argument('--check', action='store_true', help='only look at the silent film, change nothing'); A.add_argument('--replace', action='store_true', help='a film that already has the name of --out may be replaced'); A.add_argument('--with', dest='way', choices=('browser', 'ffmpeg'), default='browser', help='who makes the sound. HEVC always goes through ffmpeg'); A.add_argument('--ffmpeg', help='where ffmpeg is, if the system does not find it (or SOMA_FFMPEG)')
    A.add_argument('--accept', default='', help='"voice": go on although voice.json at home is not the one the captions were drawn from')
    a = A.parse_args(); a.accept = [x for x in re.split(r'[,\s]+', a.accept) if x]
    if set(a.accept) - {'voice'}: A.error('--accept knows voice')
    if not a.check and not a.out: A.error('say where the finished film goes, for example --out media/the-message.mp4. Or say --check to look at the silent film only')
    try: add(os.path.abspath(a.silent), a); ok = True
    except (Wrong, E.Stop) as w: print(w, flush=True); ok = False
    except KeyboardInterrupt: print('stopped. No film was changed', flush=True); ok = False
    sys.exit(0 if ok else 1)

if __name__ == '__main__': main()
