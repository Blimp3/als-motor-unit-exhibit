#!/usr/bin/env python3
"""Test of tools/add_sound.py with a small film of our own exporter. Python standard library only. The files "like ffmpeg" are written below by hand, after the way its MP4 writer lays out a file, so that every fault can be put in. Only part g asks a real ffmpeg, if there is one (SOMA_FFMPEG).

  python tests/add_sound_test.py              all parts, about four minutes, one browser at a time
  python tests/add_sound_test.py b c          only some. b and c need no browser once the small film is there

  a  silent film + sound = byte for byte the film our own exporter makes in one go
  b  the same pictures in other layouts (index first or last, 32 and 64 bit places, any chunks, edit lists, text boxes) are read the same way
  c  what must be refused, one fault after the other
  d  a film laid out like one from ffmpeg goes the whole way: Edge plays it, every decoded picture is the one of the silent film, the sound begins and ends with the mix
  e  files: an existing film stays, the description is needed, the mix must last to the end, nothing half finished is left
  f  a film of 206 s, 12,360 pictures (about 150 MB for a moment)
  g  with the real ffmpeg: a silent film from tools/encode.py, as H.264 with the sound of the browser and with the one of ffmpeg, and as HEVC. All three sound the same
"""
import argparse, filecmp, hashlib, json, math, os, random, re, shutil, struct, subprocess, sys, time, wave
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); D = 'out/add-sound-test'; HOME = os.path.join(ROOT, D); sys.path.insert(0, os.path.join(ROOT, 'tools')); import add_sound as A, soma as S
at = lambda n: os.path.join(HOME, n); bad = []; MIX = f'{D}/mix-test.wav'
def check(ok, what): print(('PASS ' if ok else 'FAIL ') + what, flush=True); ok or bad.append(what); return ok
def run(*a, quiet=True):
    t = time.time(); p = subprocess.run([sys.executable, *a], cwd=ROOT, capture_output=True, text=True, encoding='utf8', errors='replace'); print(f'--- {" ".join(a)[:110]}: {time.time() - t:.0f} s, exit {p.returncode}', flush=True)
    if not quiet or p.returncode not in (0, 1): print(p.stdout[-5000:], p.stderr[-3000:], flush=True)
    return p
def add(silent, *a, out='done.mp4', audio=MIX, **k): return run('tools/add_sound.py', f'{D}/{silent}', '--out', f'{D}/{out}', '--audio', audio, *a, **k)

def material():
    """A test film of 4 s from second 1.5 on, once with sound and once silent, both from our own exporter. The mix: a beep on every whole second over a hum and moving noise, other noise left and right."""
    os.makedirs(HOME, exist_ok=True)
    if not os.path.isfile(at('mix-test.wav')):
        R, r, b, low = random.Random(7), 48000, bytearray(), [0, 0]
        for i in range(r * 6):
            for c in (0, 1): low[c] += .25 * (R.uniform(-1, 1) - low[c]); b += struct.pack('<h', int(1300 * math.sin(i * 2 * math.pi * 200 / r) + (16000 * math.sin(i * 2 * math.pi * 1000 / r) if i % r < 2400 else 0) + 3000 * low[c] * (.5 + .5 * math.sin(i / r * 1.7 + c))))
        with wave.open(at('mix-test.wav'), 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(r); w.writeframes(bytes(b))
    for name, sound in (('full.mp4', MIX), ('silent.mp4', '')):
        if os.path.isfile(at(name)): continue
        p = run('tools/soma.py', 'film', '--film', 'tests/minifilm.js', '--size', '640x360', '--samples', '4', '--from', '1.5', '--to', '5.5', '--workers', '1', '--keep-frames', '--audio', sound, '--out', f'{D}/film.mp4')
        if p.returncode: sys.exit('the small film for the test could not be made:\n' + p.stdout[-3000:])
        os.replace(at('film.mp4'), at(name))
    tell('silent.mp4')

def tell(name, **more):
    """The description that tools/encode.py would write beside this film."""
    j = dict(form=A.FORM, file=name, sha256=A.sha256(at(name)), pictures=240, width=640, height=360, size='640x360', fps=60, firstPicture=90, encoder=dict(version='none, this is a test'), frames=dict(settings=dict(film='tests/minifilm.js', size='640x360', fps=60, samples=4, captions=True, form=S.FORM)))
    j.update(more); j = {k: v for k, v in j.items() if v is not None}
    with open(at(os.path.splitext(name)[0] + '.json'), 'w', encoding='utf8') as f: json.dump(j, f)
    return j

# ------------------------------------------------------------------------------------------------------------------- an MP4 as ffmpeg lays it out
u32 = lambda *v: struct.pack(f'>{len(v)}I', *v); u16 = lambda *v: struct.pack(f'>{len(v)}H', *v)
def box(kind, *body): b = b''.join(body); return u32(len(b) + 8) + kind.encode('latin1') + b
def full(kind, ver, flags, *body): return box(kind, bytes([ver]) + flags.to_bytes(3, 'big'), *body)
MATRIX = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 1 << 30)
def like_ffmpeg(pics, avcC, keys, W=640, H=360, F=60, chunk=1 << 20, wide=False, last=False, big=False, edits=((0, 1),), edit64=False, colr=b'nclx\0\1\0\1\0\1\0', pasp=(1, 1), scale=None, steps=None, ctts=None, udta=True, kind='avc1', entries=1, extra=b'', shown=None, matrix=MATRIX, sound=False, mvex=False, same=False, stss=None, off=0, dref=1, pad=0):
    """The boxes in ffmpeg's order: ftyp, moov (mvhd, trak, udta), free, mdat. Pictures follow each other without a gap; a new chunk begins when one would pass 1 MiB, or after the given numbers of pictures.
    All else are the variants and faults of parts b and c."""
    n = len(pics); scale = scale or F * 256; steps = steps or [(n, scale // F)]; cuts, size = [0], 0
    for i, p in enumerate(pics):
        if i and (size + len(p) > chunk if isinstance(chunk, int) else i - cuts[-1] >= chunk[(len(cuts) - 1) % len(chunk)]): cuts.append(i); size = 0
        size += len(p)
    counts = [b - a for a, b in zip(cuts, cuts[1:] + [n])]; stsc = [(i + 1, c) for i, c in enumerate(counts) if not i or counts[i - 1] != c]; data = b''.join(pics) + bytes(pad); long = -(-n * 1000 // F); ftyp = box('ftyp', b'isom', u32(512), b'isomiso2avc1mp41'); words = lambda v: struct.pack(f'>{len(v)}I', *v)
    def moov(base):
        where, p = [], base
        for a, c in zip(cuts, counts): where.append(p + off); p += sum(map(len, pics[a:a + c]))
        one = box(kind, bytes(6), u16(1), bytes(16), u16(W, H), u32(0x480000, 0x480000, 0), u16(1), b'\x16Lavc60.31.102 libx264'.ljust(32, b'\0'), u16(24, 65535), box('avcC', avcC), box('colr', colr) if colr else b'', box('pasp', u32(*pasp)) if pasp else b'', extra, box('btrt', u32(0, 4678000, 4678000)))
        stbl = box('stbl', full('stsd', 0, 0, u32(entries), one * entries), full('stts', 0, 0, u32(len(steps)), *(u32(*s) for s in steps)), full('stss', 0, 0, u32(len(stss or keys)), words([k + 1 for k in stss or keys])), full('ctts', 0, 0, u32(len(ctts)), *(u32(*c) for c in ctts)) if ctts else b'',
                   full('stsc', 0, 0, u32(len(stsc)), *(u32(f, c, 1) for f, c in stsc)), full('stsz', 0, 0, u32(len(pics[0]), n)) if same else full('stsz', 0, 0, u32(0, n), words([len(p) for p in pics])), full('co64', 0, 0, u32(len(where)), struct.pack(f'>{len(where)}Q', *where)) if wide else full('stco', 0, 0, u32(len(where)), words(where)))
        w, h = shown or (W, H); E = [(round(long * part), start) for start, part in edits]; elst = full('elst', 1, 0, u32(len(E)), *(struct.pack('>QqI', d, a, 65536) for d, a in E)) if edit64 else full('elst', 0, 0, u32(len(E)), *(struct.pack('>IiI', d, a, 65536) for d, a in E))
        trak = box('trak', full('tkhd', 0, 3, u32(0, 0, 1, 0, long), bytes(8), u16(0, 0, 0, 0), matrix, u32(w * 65536, h * 65536)), box('edts', elst) if edits else b'', box('mdia', full('mdhd', 0, 0, u32(0, 0, scale, sum(c * d for c, d in steps)), u16(0x55c4, 0)), full('hdlr', 0, 0, u32(0), b'vide', bytes(12), b'VideoHandler\0'), box('minf', full('vmhd', 0, 1, bytes(8)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, dref))), stbl)))
        text = box('udta', full('meta', 0, 0, full('hdlr', 0, 0, u32(0), b'mdirappl', bytes(9)), box('ilst', box('\xa9too', box('data', u32(1, 0), b'Lavf60.16.100')))))
        return box('moov', full('mvhd', 0, 0, u32(0, 0, 1000, long, 65536), u16(256), bytes(10), MATRIX, bytes(24), u32(2)), trak, trak.replace(b'vide', b'soun') if sound else b'', box('mvex', full('trex', 0, 0, u32(1, 1, 0, 0, 0))) if mvex else b'', text if udta else b'')
    mdat = u32(1) + b'mdat' + struct.pack('>Q', len(data) + 16) if big else box('free') + u32(len(data) + 8) + b'mdat'      # above 4 GB ffmpeg turns the 8 free bytes into the long form
    if last: return ftyp + mdat + data + moov(len(ftyp) + len(mdat))
    k = len(ftyp) + len(moov(0)) + len(mdat); return ftyp + moov(k) + mdat + data

def source():
    """Pictures, stream header and key frames of the silent film."""
    x = A.index(at('silent.mp4')); v = x['tracks'][0]
    with open(at('silent.mp4'), 'rb') as f: pics = [(f.seek(p), f.read(n))[1] for p, n in v['places']]
    return pics, A.entry(v)['avcC'], v['keys']
def nal(b): return u32(len(b)) + b
SEI = nal(b'\x06\x05\x40' + bytes(range(16)) + b'x264 - core 164 - H.264/MPEG-4 AVC codec - test'.ljust(48, b' ') + b'\x80')      # x264 writes such a text into the first picture
def bent(avcC, want):
    """The same stream header with one single bit changed, so that the reader sees what `want` describes and nothing else changes."""
    k = struct.unpack_from('>H', avcC, 6)[0]; good = A.stream(avcC[8:8 + k])
    for i in range(k * 8):
        b = bytearray(avcC); b[8 + i // 8] ^= 128 >> i % 8
        try: s = A.stream(bytes(b[8:8 + k]))
        except (ValueError, IndexError): continue
        other = {x: s[x] for x in s if s[x] != good[x]}
        if want(other): return bytes(b)
    raise LookupError('no such bit')

def looks(name, data=None, **more):
    """What silent() finds, or the text of its refusal."""
    if data is not None:
        with open(at(name), 'wb') as f: f.write(data)
    j = tell(name, **more); lines = []
    try: return A.silent(at(name), j, lines.append), lines
    except A.Wrong as w: return str(w), lines
    finally: os.remove(at(name)); os.remove(at(os.path.splitext(name)[0] + '.json'))

# ------------------------------------------------------------------------------------------------------------------- the parts
def part_a():
    p = add('silent.mp4', '--replace', quiet=False); check(p.returncode == 0 and filecmp.cmp(at('done.mp4'), at('full.mp4'), shallow=False), 'a: silent film + sound = the film our exporter makes in one go, byte for byte')
    with open(at('done.mp4.json'), encoding='utf8') as f: j = json.load(f)
    check(j['seconds'] == [1.5, 5.5] and j['silent']['sha256'] == A.sha256(at('silent.mp4')) and j['sound']['file'] == MIX, 'a: the description names the silent film, the sound and the seconds'); check(run('tests/mp4_report.py', f'{D}/done.mp4').returncode == 0, 'a: tests/mp4_report.py finds nothing wrong')

def part_b():
    pics, avcC, keys = source(); want = [hashlib.sha256(p).digest() for p in pics]; two = [SEI + pics[0], *pics[1:]]; most = max(map(len, pics)) + 5; level = [p + nal(b'\x0c' + b'\xff' * (most - len(p) - 5)) if most > len(p) + 5 else p + nal(b'\x0c') for p in pics]; N = len(pics)
    for what, P, o in (('as ffmpeg writes it: moov, free, mdat, chunks up to 1 MiB, one edit, stco, udta', pics, {}), ('with the text of x264 in the first picture', two, {}), ('64 bit places', pics, dict(wide=True)), ('chunks of 7, 7, 3 and 1 pictures', pics, dict(chunk=[7, 7, 3, 1])), ('one picture in each chunk', pics, dict(chunk=[1])), ('all in one chunk', pics, dict(chunk=1 << 40)), ('the long form of mdat', pics, dict(big=True, wide=True)),
                       ('the index at the end', pics, dict(last=True)), ('no edit list', pics, dict(edits=())), ('a long edit list entry', pics, dict(edit64=True)), ('no colour box, no pixel shape', pics, dict(colr=None, pasp=None)), ('the colour box of QuickTime', pics, dict(colr=b'nclc\0\1\0\1\0\1')), ('another time scale', pics, dict(scale=90000)), ('a last picture without a length', pics, dict(steps=[(N - 1, 256), (1, 0)])), ('a table of zero shifts', pics, dict(ctts=[(N, 0)])), ('all pictures equally large', level, dict(same=True))):
        r, _ = looks('b.mp4', like_ffmpeg(P, avcC, keys, **o)); check(isinstance(r, dict) and r['sums'] == [hashlib.sha256(p).digest() for p in P] and r['keys'] == keys and r['avcC'] == avcC, f'b: {what}' + ('' if isinstance(r, dict) else f': {r}'))
    r, _ = looks('b.mp4', open(at('silent.mp4'), 'rb').read()); check(r['sums'] == want, 'b: our own layout')

def part_c():
    pics, avcC, keys = source(); N = len(pics); L = lambda P=pics, a=avcC, k=keys, **o: like_ffmpeg(P, a, k, **o); good = L(); inner = u32(len(avcC) - 8)[2:] ; k = struct.unpack_from('>H', avcC, 6)[0]
    late = bytearray(pics[7]); late[5] = 0b10100000 | late[5] & 15; twice = [*pics[:50], pics[50] + pics[51], *pics[52:]]; hurt = [*pics[:9], pics[9][:-3], *pics[10:]]; header = [pics[0], nal(avcC[8:8 + k]) + pics[1], *pics[2:]]; short = bytearray(avcC); short[4] = 0xfd; colour = lambda i: lambda o: list(o) == ['colour'] and o['colour'] and o['colour'][i] != [1, 1, 1, 0][i] and sum(x != y for x, y in zip(o['colour'], [1, 1, 1, 0])) == 1
    for what, data, more, word in (('nothing wrong', good, {}, None), ('one bit changed on the way', None, {}, 'checksum'), ('the end is missing', good[:-1000], {}, 'cut off'), ('not a film', b'{"this": "is text"}   ', {}, 'not an MP4'), ('no index', good[:32], {}, 'no index'), ('a picture more in the description', good, dict(pictures=N + 1), f'has {N} pictures'), ('another size', good, dict(width=1920, height=1080), 'size'), ('another rate', good, dict(fps=30), 'per second'), ('25 pictures per second', L(F=25), {}, '25 pictures per second'), ('uneven pictures', L(steps=[(100, 256), (1, 512), (N - 101, 256)]), {}, 'per second'),
                                   ('shifted pictures (ctts)', L(ctts=[(1, 512), (1, 1280), (N - 2, 0)]), {}, 'B-frames'), ('a B-frame in the stream', L([*pics[:7], bytes(late), *pics[8:]]), {}, 'B-frames (picture 7)'), ('a wrong key frame in the index', L(stss=[0, 121]), {}, 'other key frames'), ('no index of key frames for the second one', L(k=[0]), {}, 'other key frames'),
                                   ('an edit list that skips the beginning', L(edits=((512, 1),)), {}, 'edit list'), ('an empty edit first', L(edits=((-1, .1), (0, 1))), {}, 'edit list'), ('an edit list that cuts the end', L(edits=((0, .9),)), {}, 'edit list'), ('two edits', L(edits=((0, .5), (15360, .5))), {}, 'edit list'), ('a turned picture', L(matrix=u32(0, 65536, 0, 0xffff0000, 0, 0, 0, 0, 1 << 30)), {}, 'turns'), ('shown in another size', L(shown=(480, 360)), {}, 'size'), ('pixels that are not square', L(pasp=(4, 3)), {}, 'square'),
                                   ('a colour box with another matrix', L(colr=b'nclx\0\1\0\1\0\6\0'), {}, 'colour box'), ('a colour box with full range', L(colr=b'nclx\0\1\0\1\0\1\x80'), {}, 'colour box'), ('a colour profile', L(colr=b'prof' + bytes(40)), {}, 'colour box'), ('another matrix in the stream', L(a=bent(avcC, colour(2))), {}, 'its stream says'), ('full range in the stream', L(a=bent(avcC, colour(3))), {}, 'its stream says'), ('no colours in the stream', L(a=bent(avcC, lambda o: 'colour' in o and o['colour'] in (None, [2, 2, 2, 0]) and not set(o) & {'width', 'height', 'profile'})), {}, 'its stream says'), ('another profile', L(a=avcC[:9] + b'\x6e' + avcC[10:]), {}, 'High'), ('level 5.1', L(a=avcC[:11] + b'\x33' + avcC[12:]), {}, 'level 5.1'),
                                   ('HEVC', L(kind='hvc1'), {}, 'hvc1'), ('settings in the stream (avc3)', L(kind='avc3'), {}, 'avc3'), ('two descriptions, as after joining parts', L(entries=2), {}, '2 times'), ('two bytes for each length', L(a=bytes(short)), {}, '4 bytes'), ('an unknown box in the description', L(extra=box('clap', bytes(32))), {}, 'clap'), ('pictures in another file', L(dref=0), {}, 'another file'), ('a sound track', L(sound=True), {}, 'sound track'), ('a film in pieces', L(mvex=True), {}, 'fragmented'), ('places outside the data', L(off=1 << 20), {}, 'outside'), ('places two bytes off', L(off=2, pad=8), {}, 'damaged at picture 0'),
                                   ('two pictures under one number', L(twice, steps=[(N - 1, 256)]), dict(pictures=N - 1), '2 pictures under the number 50'), ('a damaged picture', L(hurt), {}, 'damaged at picture 9'), ('the stream header again inside', L(header), {}, 'repeats the stream header'), ('no key frame after two seconds', L(pics[:120] + pics[1:120] + pics[1:2], k=[0]), {}, 'no key frame at picture 120'), ('our finished film', open(at('full.mp4'), 'rb').read(), {}, 'sound track')):
        if data is None: b = bytearray(good); b[-5000] ^= 1; data = bytes(b); more = dict(sha256=hashlib.sha256(good).hexdigest())
        r, _ = looks('c.mp4', data, **more); ok = isinstance(r, dict) if word is None else isinstance(r, str) and word in r; check(ok, f'c: {what}: ' + ('accepted' if isinstance(r, dict) else r))
    r, said = looks('c.mp4', L(pics[:120] + pics[:60] + pics[:60], k=[0, 120, 180])); check(isinstance(r, dict) and any('[warn] 3 key frames' in x for x in said), 'c: one key frame more than asked for is told, not refused')
    # The finished film, altered after it was written.
    with open(at('full.mp4'), 'rb') as f: done = f.read()
    x = A.index(at('full.mp4')); v = next(t for t in x['tracks'] if t['kind'] == 'vide'); old, _ = looks('c.mp4', good); tail = u32(4000, 0, 65536); q = done.rindex(b'elst') + 12
    def says(b):
        with open(at('c.mp4'), 'wb') as f: f.write(b)
        try: return A.proof(at('c.mp4'), old, 640, 360, 60)[0]
        finally: os.remove(at('c.mp4'))
    def flip(p, b=done): b = bytearray(b); b[p] ^= 1; return bytes(b)
    p, n = v['places'][100]; check(says(done) == [], 'c: the untouched finished film is proven'); a = done.index(b'mdat') - 4; free = done[:a].index(b'moov')
    for what, b, word in (('one bit in picture 100', flip(p + n - 9), '1 pictures are not the ones'), ('sound shorter than the picture', done[:q] + u32(3900) + done[q + 4:], 'same length'), ('the end cut off', done[:-10], 'cut off'), ('the colour box says another matrix', flip(done.index(b'nclx') + 9), 'colour box'), ('the stream header altered', done.replace(avcC, bent(avcC, colour(3))), 'stream header')):
        w = says(b); check(bool(w) and any(word in t for t in w), f'c: finished film, {what}: {"; ".join(w) or "not noticed"}')

def part_d():
    pics, avcC, keys = source(); data = like_ffmpeg([SEI + pics[0], *pics[1:]], avcC, keys)
    with open(at('ff.mp4'), 'wb') as f: f.write(data)
    tell('ff.mp4'); p = add('ff.mp4', '--replace', out='ff-done.mp4', quiet=False)
    if not check(p.returncode == 0, 'd: a film laid out like one from ffmpeg goes the whole way'): return
    check(run('tests/mp4_report.py', f'{D}/ff-done.mp4').returncode == 0, 'd: tests/mp4_report.py finds nothing wrong'); check(run('tools/soma.py', 'script', 'tests/add_sound.js', '--args', f'silent={D}/ff.mp4 film={D}/ff-done.mp4 audio={MIX} from=1.5', quiet=False).returncode == 0, 'd: Edge plays it, same decoded pictures, sound in place')
    if os.path.isdir(os.path.join(ROOT, 'out', 'frames', 'out-add-sound-test-film')): check(run('tools/soma.py', 'script', 'tests/export.js', '--args', f'out={D}/ff-done.mp4 dir=out/frames/out-add-sound-test-film beep=1', quiet=False).returncode == 0, 'd: decoded pictures = stored frames, and the beeps come with the flashes')

def part_e():
    old = b'an older film'; dst = at('old.mp4'); left = lambda: sorted(x for x in os.listdir(HOME) if 'unchecked' in x); kept = lambda: open(dst, 'rb').read() == old
    with open(dst, 'wb') as f: f.write(old)
    for r, sec, name in ((48000, 5, 'short.wav'), (44100, 6, 'slow.wav')):
        with wave.open(at(name), 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(r); w.writeframes(bytes(4 * r * sec))
    tell('silent.mp4'); real = open(at('silent.json'), encoding='utf8').read(); lost = at('lonely.mp4'); shutil.copyfile(at('silent.mp4'), lost)
    for what, a, k, word in (('an existing film', (), dict(out='old.mp4'), 'already exists'), ('the silent film as its own result', ('--replace',), dict(out='silent.mp4'), 'the silent film itself'), ('a place outside out/ and media/', (), dict(out='../../film/x.mp4'), 'must be an .mp4 file in'), ('no mix', (), dict(audio=f'{D}/none.wav'), 'no soundtrack'), ('a mix that ends too early', (), dict(audio=f'{D}/short.wav'), 'needs sound until 5.50'), ('no --audio', (), dict(audio=''), 'must name the finished sound')):
        p = add('silent.mp4', *a, **{'out': 'new.mp4', **k}); check(p.returncode == 1 and word in p.stdout and '--audio ""' not in p.stdout and not os.path.exists(at('new.mp4')) and not left(), f'e: {what} is refused: {p.stdout.strip().splitlines()[-1] if p.stdout.strip() else p.stderr[-300:]}')
    p = add('lonely.mp4', out='new.mp4'); check(p.returncode == 1 and 'there is no' in p.stdout and 'lonely.json' in p.stdout, 'e: a silent film without its description is refused')
    for what, text, word in (('a description that is not JSON', '{"form": ', 'cannot be read'), ('a description of another form', '{"form": "x"}', 'in the form'), ('a description without the checksum', re.sub(r'"sha256": "\w+", ', '', real), 'sha256'), ('captions of another voice', real[:-2] + ', "versions": {"film/audio/voice.json": "0123"}}}', 'another voice')):
        with open(at('lonely.json'), 'w', encoding='utf8') as f: f.write(text)
        p = run('tools/add_sound.py', f'{D}/lonely.mp4', '--check'); check(p.returncode == 1 and word in p.stdout, f'e: {what} is refused: {p.stdout.strip()}')
    p = run('tools/add_sound.py', f'{D}/lonely.mp4', '--check', '--accept', 'voice'); check(p.returncode == 0 and '[warn]' in p.stdout, 'e: --accept voice goes on and says so')
    p = add('silent.mp4', '--replace', out='old.mp4', audio=f'{D}/slow.wav'); check(p.returncode == 1 and '44100' in p.stdout and kept() and not left() and os.listdir(os.path.join(ROOT, A.WORK)) == [x for x in os.listdir(os.path.join(ROOT, A.WORK)) if x.endswith('.lock')], 'e: a mix with 44100 samples per second is refused, the older film is still there and nothing is left over')
    p = add('silent.mp4', '--replace', out='old.mp4'); check(p.returncode == 0 and filecmp.cmp(dst, at('full.mp4'), shallow=False) and not left(), 'e: --replace replaces the older film with the checked one')
    for n in ('short.wav', 'slow.wav', 'lonely.mp4', 'lonely.json', 'old.mp4', 'old.mp4.json', 'old.mp4.report.json'): os.path.exists(at(n)) and os.remove(at(n))

def part_f():
    pics, avcC, keys = source(); n = 12360; P = [pics[i % 240] for i in range(n)]
    with open(at('long.mp4'), 'wb') as f: f.write(like_ffmpeg(P, avcC, [i for i in range(n) if i % 240 in keys]))
    del P; tell('long.mp4', pictures=n, firstPicture=0)
    with wave.open(at('mix-test.wav'), 'rb') as r, wave.open(at('long.wav'), 'wb') as w: b = r.readframes(48000 * 6); w.setnchannels(2); w.setsampwidth(2); w.setframerate(48000); [w.writeframes(b) for _ in range(35)]
    t = time.time(); p = add('long.mp4', '--replace', out='long-done.mp4', audio=f'{D}/long.wav', quiet=False); check(p.returncode == 0 and 'all 12360 pictures are the same bytes' in p.stdout, f'f: 206 s with 12,360 pictures in {time.time() - t:.0f} s')
    if p.returncode == 0: check(run('tests/mp4_report.py', f'{D}/long-done.mp4').returncode == 0, 'f: tests/mp4_report.py finds nothing wrong'); check(run('tools/soma.py', 'script', 'tests/add_sound.js', '--args', f'silent={D}/long.mp4 film={D}/long-done.mp4 audio={D}/long.wav from=0', quiet=False).returncode == 0, 'f: Edge plays it, sound in place from the beginning to the end')
    for x in ('long.mp4', 'long.json', 'long.wav', 'long-done.mp4', 'long-done.mp4.json', 'long-done.mp4.report.json'): os.path.exists(at(x)) and os.remove(at(x))

def part_g():
    import encode as E
    if not (os.environ.get('SOMA_FFMPEG') or shutil.which('ffmpeg')): print('---- part g was left out: there is no real ffmpeg here (SOMA_FFMPEG)'); return
    folder = 'out-add-sound-test-film'
    if not os.path.isdir(os.path.join(ROOT, 'out', 'frames', folder)): print('---- part g needs the frames of the small film. Delete ' + D + ' and start again'); return
    left = {}
    for enc, way, out in (('libx264', 'browser', 'x-browser.mp4'), ('libx264', 'ffmpeg', 'x-ffmpeg.mp4'), ('libx265', 'browser', 'x-hevc.mp4')):
        if not os.path.isfile(at(enc + '.mp4')):
            p = run('tools/encode.py', folder, '--from', '1.5', '--to', '5.5', '--encoder', enc, '--preset', 'fast', '--workers', '2', '--out', f'{D}/{enc}.mp4')
            if not check(p.returncode == 0, f'g: a silent film with {enc}' + ('' if p.returncode == 0 else p.stdout[-900:])): continue
        check(run('tools/add_sound.py', f'{D}/{enc}.mp4', '--check').returncode == 0, f'g: {enc}: --check'); p = add(enc + '.mp4', '--replace', '--with', way, out=out)
        if not check(p.returncode == 0 and ('ffmpeg makes the sound' in p.stdout) == (enc == 'libx265' or way == 'ffmpeg'), f'g: {enc} with the sound from {"ffmpeg" if enc == "libx265" else way}: finished' + ('' if p.returncode == 0 else p.stdout[-1500:])): continue
        with open(at(out + '.report.json'), encoding='utf8') as f: seen = json.load(f)['playback']
        T = E.tools(None); left[out] = E.heard(T, at(out), at('mix-test.wav'), 72000, 192000)['left']; check(E.packets(at(out)) == E.packets(at(enc + '.mp4')) and seen['sound']['ok'], f'g: {out}: same pictures. In the browser what is left of the sound is {-seen["sound"]["whole"]} dB softer than the mix, decoded by ffmpeg {-left[out]} dB, {"seen in the player" if seen["pictures"] else "not seen in a player"}')
    b = bytearray(open(at('libx265.mp4'), 'rb').read()); b[-900] ^= 1; open(at('libx265-bad.mp4'), 'wb').write(b); shutil.copyfile(at('libx265.json'), at('libx265-bad.json')); p = run('tools/add_sound.py', f'{D}/libx265-bad.mp4', '--check'); check(p.returncode == 1 and 'checksum' in p.stdout, 'g: one wrong bit in an HEVC film is found')
    [os.remove(at(n)) for n in os.listdir(HOME) if n.startswith(('libx26', 'x-'))]

if __name__ == '__main__':
    parts = sys.argv[1:] or list('abcdefg'); material(); [globals()['part_' + p]() for p in parts]; print(f'{len(bad)} FAILED: ' + '; '.join(bad) if bad else 'ALL PASS ' + ' '.join(parts)); sys.exit(1 if bad else 0)
