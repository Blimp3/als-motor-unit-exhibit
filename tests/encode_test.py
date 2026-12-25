#!/usr/bin/env python3
"""Test of tools/encode.py. Python standard library only. tests/encode_standin.py takes the place of ffmpeg and ffprobe: it shows which bytes and words arrive, and it can go wrong on demand.
Only part i asks the real ffmpeg, if there is one (SOMA_FFMPEG says where, or the system finds it). It never downloads anything.

  python tests/encode_test.py              all parts, three to five minutes
  python tests/encode_test.py b c          only some parts

  a  the pictures that reach ffmpeg are byte for byte the ones the browser unpacks for our own encoder. The command, silent.json and the measured quality are right. Draws 3 s of the test film (one browser)
  b  --check finds every fault, blames the right file and changes nothing
  c  ffmpeg dies, the disk is full, somebody kills the command, Ctrl+C, ffmpeg stands still: never a file that looks finished, and an older film stays as it was
  d  a finished file with a fault is not taken: a picture lost, B-frames, wrong colour marks, key frames, a file without its end, a wrong picture, wrong colours, too light, one picture late
  e  the arithmetic against a slow and simple version, and the bounded queue
  f  --selftest works
  g  which encoder is taken and why, the exact words for NVENC, and the refusals
  h  --follow and --delete-behind: files that come late, half copied, in a wrong order or never; what is removed, and when nothing may be removed
  i  the real ffmpeg: --selftest with H.264, HEVC and HEVC in 10 bit, what the finished stream says about itself, the sound to the sample, and our words for NVENC against its own help
  j  --guess: the size of the whole film from a few pieces
  k  the last look in the browser at films of the real ffmpeg, H.264 and HEVC: the right one passes, one that is 7 of 255 levels lighter or darker does not (one browser)
  l  8 or 10 bit: which one is taken, the words, the measured error, a finished film of the other depth, and what happens when 10 does not work here
"""
import contextlib, hashlib, io, json, os, random, shutil, struct, subprocess, sys, time, types, zlib
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT); sys.path.insert(0, 'tools'); import encode as E
D = 'out/encode-test'; FAKE = 'tests/encode_standin.py'; W, H, N = 192, 108, 250; bad, left = [], []
def check(ok, what): print(('PASS ' if ok else 'FAIL ') + what, flush=True); ok or bad.append(what); return ok
def tool(*a, fault='', log='', can=''):
    """The command as somebody would type it, but in this process: starting Python for every case takes most of the time on a busy computer."""
    os.environ.update(SOMA_STANDIN=fault, SOMA_STANDIN_CAN=can, SOMA_STANDIN_LOG=log and os.path.abspath(log)); out, code, sys.argv[1:] = io.TextIOWrapper(io.BytesIO(), encoding='utf8'), 0, [*a, '--ffmpeg', FAKE, '--workers', '2']
    with contextlib.redirect_stdout(out):
        try: E.main()
        except SystemExit as e: code = e.code
        except Exception: import traceback; code = 'a Python error'; traceback.print_exc(file=out)
    out.flush(); return types.SimpleNamespace(returncode=code, stdout=out.buffer.getvalue().decode('utf8'), stderr='')
def digest(path):
    with open(path, 'rb') as f: return hashlib.file_digest(f, 'sha256').hexdigest()
def state(folder): return {n: (digest(os.path.join(folder, n)), os.stat(os.path.join(folder, n)).st_mtime_ns) for n in sorted(os.listdir(folder))}
def frames(name='good', w=W, h=H, n=N, **k):
    """A fresh folder of synthetic frames in files of 60."""
    d = f'{D}/{name}'; shutil.rmtree(d, ignore_errors=True); os.makedirs(d); [E.sew(f'{d}/{x:06d}-{min(n, x + 60):06d}.frames', x, min(n, x + 60), w, h, **k) for x in range(0, n, 60)]; return d
PART = ('--from', '0', '--to', str(N / 60)); OUT = f'{D}/silent.mp4'
def files(): return sorted(f for f in os.listdir(D) if f.startswith('silent'))

def part_a():
    film, log, sums = 'out/frames/out-encode-test-film', f'{D}/arrived.json', f'{D}/browser.json'; soma = lambda *a: subprocess.run([sys.executable, 'tools/soma.py', *a], env=dict(os.environ, SOMA_BROWSERS='1'), capture_output=True, text=True, encoding='utf8', errors='replace')
    p = soma('film', '--film', 'tests/minifilm.js', '--size', '640x360', '--samples', '4', '--from', '1.5', '--to', '4.5', '--part', '1/1', '--workers', '1', '--out', f'{D}/film.mp4')
    if not check(p.returncode == 0, 'a: 180 pictures of the test film were drawn' + ('' if p.returncode == 0 else p.stdout[-800:])): return
    before = state(film); p = tool('out-encode-test-film', '--from', '1.5', '--to', '4.5', '--out', OUT, '--crf', '18.5', '--extra', '-tune film', log=log)
    if not check(p.returncode == 0, 'a: tools/encode.py went through' + ('' if p.returncode == 0 else p.stdout[-800:] + p.stderr[-800:])): return
    q = soma('script', 'tests/encode_frames.js', '--args', f'dir={film} out={sums}'); check(q.returncode == 0, 'a: the browser unpacked them too' + ('' if q.returncode == 0 else q.stdout[-800:]))
    with open(log) as f: got = json.load(f)
    with open(sums) as f: own = json.load(f)
    with open(OUT[:-4] + '.json', encoding='utf8') as f: note = json.load(f)
    check([f for f, _ in own['sums']] == list(range(90, 270)) and got['sums'] == [s for _, s in own['sums']], f'a: all {got["pictures"]} pictures that reached "ffmpeg" have the SHA-256 of the ones the browser unpacks, in the same order')
    check(note['frames']['pixels'] == hashlib.sha256(b''.join(bytes.fromhex(s) for _, s in own['sums'])).hexdigest() and len(set(got['sums'])) > 100, 'a: "pixels" in silent.json is made of the same checksums, and the pictures differ from each other')
    line = ' '.join(got['argv']); marks = '-color_range tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -chroma_sample_location left'
    check(all(x in line for x in ('-f rawvideo -pixel_format nv12 -video_size 640x360 -framerate 60 ' + marks + ' -i pipe:0', '-c:v libx264 -preset slow -crf 18.5 -profile:v high -level:v 4.2', '-keyint_min 120 -sc_threshold 0 -pix_fmt yuv420p -bf 0 -g 120 ' + marks, '-tune film -movflags +faststart -f mp4')) and got['argv'][-1].endswith('silent.mp4.part'), 'a: the command says what was agreed, and writes to .part')
    check(note['sha256'] == digest(OUT) and [note[k] for k in ('pictures', 'width', 'height', 'size', 'fps', 'seconds', 'keyEvery', 'firstPicture')] == [180, 640, 360, '640x360', 60, 3, 120, 90] and note['encoder']['command'][-len(got['argv']):] == got['argv'] and 'standin' in note['encoder']['version'], 'a: silent.json is right: checksum, pictures, size, rate, command, version')
    def print_(n):
        with open(f'{film}/{n}', 'rb') as f: return hashlib.sha256('\n'.join(json.loads(f.read(struct.unpack('>I', f.read(4))[0]))['sums']).encode()).hexdigest()[:20]
    check(note['frames']['each'] == {n: print_(n) for n in before if n.endswith('.frames')} and len(note['frames']['each']) == 3 and note['frames']['settings']['samples'] == 4, 'a: the fingerprints belong to the files of frames')
    px = 640 * 360; off = [(r, E.dB(9000 * ((r['picture'] - 90) % 5), px), E.dB(500, px // 2)) for r in note['quality']['each']]; check(len(off) == 50 and all(r['luma'] == y and r['chroma'] == c for r, y, c in off) and off[0][0]['picture'] == 90 and off[-1][0]['picture'] == 269, f'a: the known error of the stand-in is measured exactly in {len(off)} pictures, the first and the last among them')
    check(state(film) == before, 'a: the stored frames are untouched'); p = tool('out-encode-test-film', '--from', '1.5', '--to', '4.5', '--measure', OUT); check(p.returncode == 0 and 'luma' in p.stdout, 'a: --measure measures a finished film'); print('   ' + p.stdout.strip().replace('\n', '\n   '))
    p = tool('out-encode-test-film', '--check'); check(p.returncode == 1 and 'pictures 0 to 89 are missing' in p.stdout and 'pictures 270 to 12359 are missing' in p.stdout, 'a: without --from and --to the whole film is expected, 12360 pictures')
    [os.remove(x) for x in (OUT, OUT[:-4] + '.json', log, sums, f'{D}/film.mp4.part-1-of-1.report.json')]; shutil.rmtree(film); shutil.rmtree('out/frames/code/out-encode-test-film', ignore_errors=True); os.remove(film + '.lock')

def part_b():
    def flip(d): p = f'{d}/000060-000120.frames'; b = bytearray(open(p, 'rb').read()); b[len(b) * 2 // 3] ^= 4; open(p, 'wb').write(b)
    def cut(d): p = f'{d}/000060-000120.frames'; os.truncate(p, os.path.getsize(p) - 700)
    def side(d, n, f): p = f'{d}/{n}.frames.json'; j = json.load(open(p)); f(j); json.dump(j, open(p, 'w'))
    def write(p, h, body): h = json.dumps(h).encode(); open(p, 'wb').write(struct.pack('>I', len(h)) + h + hashlib.sha256(h).digest() + body)
    def head(d, n, f):
        p = f'{d}/{n}.frames'; b = open(p, 'rb').read(); k = struct.unpack('>I', b[:4])[0]; h = json.loads(b[4:4 + k]); f(h); write(p, h, b[36 + k:])
    def old(d): p = f'{d}/000060-000120.frames'; b = open(p, 'rb').read(); k = struct.unpack('>I', b[:4])[0]; h = json.loads(b[4:4 + k]); h['form'] = h['form'].replace('/ 2', '/ 1'); h = json.dumps(h).encode(); open(p, 'wb').write(struct.pack('>I', len(h)) + h + b[36 + k:])      # as it was written until 23 December: no seal
    def in_head(d): p = f'{d}/000060-000120.frames'; b = bytearray(open(p, 'rb').read()); b[200] ^= 1; open(p, 'wb').write(b)
    def wrong_length(d):      # packed and with a right checksum, but one byte short
        p = f'{d}/000240-000250.frames'; z = zlib.compressobj(1, zlib.DEFLATED, -15); z = z.compress(bytes(W * H * 3 // 2 - 1)) + z.flush(); b = open(p, 'rb').read(); k = struct.unpack('>I', b[:4])[0]; h = json.loads(b[4:4 + k]); body = b[36 + k + h['bytes'][0]:]; h['bytes'][0] = len(z); h['sums'][0] = hashlib.sha256(z).hexdigest()[:32]; write(p, h, z + body)
    cases = [('a missing file', lambda d: os.remove(f'{d}/000060-000120.frames'), ['pictures 60 to 119 are missing (1.00 s to 2.00 s)'], ()), ('a missing end', lambda d: os.remove(f'{d}/000240-000250.frames'), ['pictures 240 to 249 are missing'], ()),
             ('one wrong bit', flip, ['000060-000120.frames is damaged at picture', 'checksum is wrong'], ()), ('a file that was not copied to its end', cut, ['000060-000120.frames is too short'], ()), ('an empty file', lambda d: os.truncate(f'{d}/000120-000180.frames', 0), ['000120-000180.frames is damaged at its beginning'], ()),
             ('text instead of frames', lambda d: open(f'{d}/000120-000180.frames', 'w').write('<html>sign in</html>' * 50), ['000120-000180.frames is damaged at its beginning'], ()), ('a picture of wrong length', wrong_length, ['000240-000250.frames is damaged at picture 240: it has the wrong length'], ()),
             ('a file of another size', lambda d: E.sew(f'{d}/000060-000120.frames', 60, 120, 256, 144), ['belongs to another film: 256x144', 'pictures 60 to 119 are missing'], ()), ('pictures that are there twice', lambda d: E.sew(f'{d}/000100-000130.frames', 100, 130, W, H), ['pictures 100 to 119 are there twice: in 000060-000120.frames and in 000100-000130.frames'], ()),
             ('a copy with another name', lambda d: shutil.copy(f'{d}/000060-000120.frames', f'{d}/000060-000120 (1).frames'), ['000060-000120 (1).frames has a name that does not fit'], ()), ('two graphics cards', lambda d: E.sew(f'{d}/000180-000240.frames', 180, 240, W, H, card='Tesla T4'), ['different graphics cards', '1 files from Tesla T4'], ('--accept', 'cards')),
             ('two versions of the code', lambda d: [side(d, '000000-000060', lambda j: j.update(files={'film/film.js': 'old'})), side(d, '000060-000120', lambda j: j.update(files={'film/film.js': 'new'}))], ['different versions of film/film.js'], ('--accept', 'code')), ('two settings', lambda d: side(d, '000060-000120', lambda j: j['want'].update(samples=6)), ['drawn with different settings', '"samples": 6'], ()),
             ('another form', lambda d: head(d, '000060-000120', lambda h: h.update(form='nv12 / 2')), ['has another form (nv12 / 2)'], ()), ('the old form', old, ['has another form (nv12-bt709-tv, minus the row above, deflate-raw / 1)', 'another version of the program wrote it', 'Draw it again'], ()), ('one wrong bit in the header', in_head, ['000060-000120.frames is damaged at its beginning'], ()), ('a clip of the reel', lambda d: head(d, '000060-000120', lambda h: h.update(clip={'i': 3})), ['belongs to the reel of transitions'], ()), ('a wrong order inside', lambda d: head(d, '000060-000120', lambda h: h['frames'].reverse()), ['has a gap or a wrong order inside'], ())]
    good = frames(); before = state(good); p = tool(good, '--check', *PART); check(p.returncode == 0 and 'all 250 pictures are there' in p.stdout and state(good) == before, 'b: whole frames pass, nothing is changed')
    d = f'{D}/case'
    for name, spoil, says, accept in cases:
        shutil.rmtree(d, ignore_errors=True); shutil.copytree(good, d); spoil(d); before = state(d); p = tool(d, '--check', *PART); ok = p.returncode == 1 and all(x in p.stdout for x in says) and state(d) == before; check(ok, f'b: {name}: found, nothing changed' + ('' if ok else '\n' + p.stdout + p.stderr[-500:]))
        p = tool(d, *PART, '--out', OUT); check(p.returncode == 1 and not files() and state(d) == before, f'b: {name}: not encoded, no file, frames untouched')
        if accept: p = tool(d, '--check', *PART, *accept); check(p.returncode == 0 and '[note]' in p.stdout, f'b: {name}: {" ".join(accept)} lets it pass with a note')
    shutil.rmtree(d); shutil.copytree(good, d); os.remove(f'{d}/000000-000060.frames.json'); open(f'{d}/film.aac', 'w').close(); open(f'{d}/000300-000360.frames.part', 'w').close(); p = tool(d, '--check', *PART); check(p.returncode == 0 and '1 files have no readable .frames.json' in p.stdout and '2 other files' in p.stdout, 'b: a missing .frames.json and other files are only mentioned')
    p = tool('no-such-film', '--check'); check(p.returncode == 1 and 'There is no folder' in p.stdout, 'b: an unknown film'); shutil.rmtree(d); shutil.rmtree(good)

def part_c():
    d = frames(); before = state(d); open(OUT, 'w').write('the older film'); open(OUT[:-4] + '.json', 'w').write('{"older": 1}'); old = {n: digest(f'{D}/{n}') for n in files()}; same = lambda: {n: digest(f'{D}/{n}') for n in files()} == old and state(d) == before
    for fault, says in (('die=70', 'ffmpeg ended with code 187'), ('die=3', 'ffmpeg ended with code'), ('die=249', 'ffmpeg ended with code'), ('early=70', 'ffmpeg ended with code 0'), ('full=70', 'the disk is full')): p = tool(d, *PART, '--out', OUT, fault=fault); check(p.returncode == 1 and says in p.stdout and same(), f'c: {fault}: {p.stdout.strip().splitlines()[-1 if "Its last" not in p.stdout else -4][:110]}; the older film is still there')
    E.GOODBYE = 2; t = time.time(); p = tool(d, *PART, '--out', OUT, fault='shut=70'); E.GOODBYE = 20; check(p.returncode == 1 and 'stopped at picture 7' in p.stdout and 'took no more pictures and did not end either' in p.stdout and 'I have had enough' in p.stdout and same(), f'c: ffmpeg takes nothing more but does not end: it is stopped ({time.time() - t:.0f} s)' + ('' if p.returncode == 1 else p.stdout[-900:]))
    env = dict(os.environ, SOMA_STANDIN='slow=.03'); cmd = [sys.executable, 'tools/encode.py', d, *PART, '--out', OUT, '--ffmpeg', FAKE, '--workers', '2']; p = subprocess.Popen(cmd, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); end = time.time() + 30
    while not os.path.isfile(OUT + '.part') and time.time() < end: time.sleep(.05)
    time.sleep(2.5); p.kill(); p.wait(); time.sleep(3); now = {n: digest(f'{D}/{n}') for n in files() if not n.endswith('.part')}; check(now == old and state(d) == before, f'c: the command was killed: the older film is still there, the rest is called {[n for n in files() if n.endswith(".part")]}')
    p = tool(d, *PART, '--out', f'{D}/silent2.mp4'); check(p.returncode == 0, 'c: afterwards the same frames go through'); [os.remove(f'{D}/{n}') for n in ('silent2.mp4', 'silent2.json')]; os.path.isfile(OUT + '.part') and E.remove(OUT + '.part')
    p = subprocess.run([sys.executable, '-c', f'import sys, threading, _thread; sys.path.insert(0, "tools"); import encode; sys.argv = ["encode.py", *{cmd[2:]!r}]; threading.Timer(4, _thread.interrupt_main).start(); encode.main()'], env=env, capture_output=True, text=True); check(p.returncode == 1 and 'stopped. The frames are as they were' in p.stdout and 'Traceback' not in p.stderr and same(), 'c: Ctrl+C: a clean stop' + ('' if p.returncode == 1 else p.stdout + p.stderr[-800:]))
    c = E.Child([sys.executable, '-c', 'import time; time.sleep(60)'], limit=2, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL); t = time.time()
    try:
        while True: c.p.stdin.write(bytes(1 << 20)); c.p.stdin.flush()
    except OSError: pass
    c.close(); check(time.time() - t < 10 and 'did not move for 2 s' in c.why(), 'c: a program that stands still is stopped'); [os.remove(f'{D}/{n}') for n in files()]
    p = subprocess.run([sys.executable, 'tools/encode.py', d, *PART, '--out', OUT, '--ffmpeg', 'no-ffmpeg-here'], capture_output=True, text=True); check(p.returncode == 1 and 'was not found' in p.stdout and not files(), 'c: no ffmpeg: said before the first picture'); shutil.rmtree(d)

def part_d():
    d = frames(); before = state(d)
    for fault, says in (('drop=70', '249 pictures, should be 250'), ('bframes', 'B-frames'), ('marks', 'color_range pc'), ('keys', 'key frames are not at every 120th'), ('cut', 'the file is not whole'), ('swap=249', 'picture 249 does not look like the stored one'),
                        ('uv', 'does not have the colours of the stored one'), ('grey', 'does not have the colours of the stored one'), ('light=16', '16.0 of 255 levels too light'), ('light=-3', '3.0 of 255 levels too dark'), ('late', 'the pictures are shifted'), ('twice=249', 'picture 249')):
        p = tool(d, *PART, '--out', OUT, '--pictures', '5', fault=fault); ok = p.returncode == 1 and 'the finished file is wrong: ' in p.stdout and says in p.stdout and files() == ['silent.mp4.part'] and state(d) == before; check(ok, f'd: {fault}: refused, the file keeps the name .part' + ('' if ok else f'{files()}\n{p.stdout[-900:]}'))
    p = tool(d, *PART, '--out', OUT); check(p.returncode == 0 and files() == ['silent.json', 'silent.mp4'], 'd: without a fault it is taken, and .part is gone'); [os.remove(f'{D}/{n}') for n in files()]
    for many in ('89', '130', '199'): p = tool(d, *PART, '--out', OUT, '--pictures', many); check(p.returncode == 0 and files() == ['silent.json', 'silent.mp4'], f'd: and it is taken when {many} pictures are looked at' + ('' if p.returncode == 0 else p.stdout[-600:])); [os.remove(f'{D}/{n}') for n in files()]
    shutil.rmtree(d)

def part_e():
    r = random.Random(3); ok = True
    for w, h in ((4, 2), (8, 36), (64, 34), (640, 10)):
        px = w * h; d = r.randbytes(px * 3 // 2); slow = bytearray(d)
        for a, z in ((0, px), (px, px * 3 // 2)):
            for i in range(a + w, z): slow[i] = (slow[i] + slow[i - w]) & 255      # as the browser does it, point by point
        z = zlib.compressobj(6, zlib.DEFLATED, -15); z = z.compress(d) + z.flush(); path = f'{D}/one'; open(path, 'wb').write(b'before' + z + b'behind'); pic = (path, 6, len(z), hashlib.sha256(z).hexdigest()[:32], 7); full = E.unpack(pic, w, h); ok &= full == bytes(slow) and E.fold(full, w, h) == d
        seen = r.randbytes(px * 3 // 2); u, v = seen[px:px * 5 // 4], seen[px * 5 // 4:]; err = [a - b for a, b in zip(full, seen[:px] + bytes(x for q in zip(u, v) for x in q))]; u, v = err[px::2], err[px + 1::2]; other = r.randbytes(px * 3 // 2); z = zlib.compressobj(6, zlib.DEFLATED, -15); z = z.compress(E.fold(other, w, h)) + z.flush(); open(path + '2', 'wb').write(z); two = (path + '2', 0, len(z), hashlib.sha256(z).hexdigest()[:32], 8)
        got = E.compare(pic, seen, w, h, (None, two)); far = lambda a: sum((x - y) ** 2 for x, y in zip(a[:px:7], seen[:px:7])); ok &= got[:4] == (7, sum(x * x for x in err[:px]), sum(x * x for x in err[px:]), max(map(abs, err))) and all(abs(x + sum(e) / len(e)) < 1e-9 for x, e in zip(got[4], (err[:px], u, v))) and got[5] == [far(full), None, far(other)]
        seen = [r.randrange(1024) for _ in range(px * 3 // 2)]; u, v = seen[px:px * 5 // 4], seen[px * 5 // 4:]; err = [4 * a - b for a, b in zip(full, seen[:px] + [x for q in zip(u, v) for x in q])]; u, v = err[px::2], err[px + 1::2]; far = lambda a: sum((4 * x - y) ** 2 for x, y in zip(a[:px:7], seen[:px:7])) / 16      # 10 bit against 4 times the stored level, all in levels of 8 bit
        got = E.compare(pic, struct.pack(f'<{len(seen)}H', *seen), w, h, (two, None), 10); ok &= got[:4] == (7, sum(x * x for x in err[:px]) / 16, sum(x * x for x in err[px:]) / 16, max(map(abs, err)) / 4) and all(abs(x + sum(e) / len(e) / 4) < 1e-9 for x, e in zip(got[4], (err[:px], u, v))) and got[5] == [far(full), far(other), None]
    os.remove(path); os.remove(path + '2'); check(ok, 'e: rows as whole numbers give the same bytes as point by point, and the squared error, the mean and the distance to the next picture are the same')
    ok = True
    for n, odd in ((50000, ()), (50001, ()), (49152, (20000,)), (40000, (0, 39999))):      # small distances in pairs, and pieces with points that are far off
        a = [r.randrange(200, 800) for _ in range(n)]; b = [x + r.choice((-128, -3, -1, 0, 0, 2, 127)) for x in a]; [b.__setitem__(i, 1023) or a.__setitem__(i, 0) for i in odd]; want = {}
        for x, y in zip(a, b): want[y - x] = want.get(y - x, 0) + 1
        ok &= dict(E.apart(E.array.array('H', a), E.array.array('H', b))) == want
    check(ok, 'e: distances counted in pairs are the same as point by point')
    w, h = 448, 252; px = w * h; I = [E.drawn(k, w, h) for k in (2, 3, 4)]; seen = r.randbytes(px * 3 // 2); parts = lambda d: (d[:px:7], d[px::14], d[px + 1::14]); film = (seen[:px:7], seen[px:px * 5 // 4:7], seen[px * 5 // 4::7])      # a test picture of trial(): every 7th point of each part
    for bits, d in ((8, seen), (10, struct.pack(f'<{len(seen)}H', *(v * 17 // 4 for v in seen)))):
        err = [[b * (17 if bits == 10 else 16) // 4 - a * 4 for a, b in zip(x, y)] for x, y in zip(parts(I[1]), film)]
        got = E.compare(3, d, w, h, (2, 4), bits); s = [sum(k * k for k in e) / 16 for e in err]; row = [v * (17 if bits == 10 else 16) // 4 for v in film[0]]; check(got[:4] == (3, s[0] * 7, (s[1] + s[2]) * 7, max(abs(k) for e in err for k in e) / 4) and all(abs(a - sum(e) / len(e) / 4) < 1e-9 for a, e in zip(got[4], err)) and got[5] == [sum((b - 4 * a) ** 2 for a, b in zip(i[:px:7], row)) / 16 for i in (I[1], I[0], I[2])], f'e: a test picture with {bits} bit is compared at every 7th point, with its number and its neighbours')
    # What was measured on 24 December in three scenes of the real film (960x540, real ffmpeg 9.1): luma, chroma, mean of Y, U, V, dB nearer to the own picture than to the one before and after
    def rows(*x): return dict(each=[dict(picture=i, luma=l, chroma=c, levels=[y, u, v], nearer=[b, a]) for i, (l, c, y, u, v, b, a) in enumerate(x)])
    calm = [(24.19, 33.26, .72, -.22, .22, None, .11), (24.08, 33.16, .72, .2, .2, -.26, .2), (24.3, 33.2, .5, .1, .1, -.11, .2), (24.2, 33.3, .5, .1, .1, -.1, None)]; good = [(47.2, 47.3, .1, .1, .1, 3.6, 4.6)] * 9; one = lambda *x: rows(*good, x)
    for what, q in (('the calmest scene with the coarsest quality', rows(*calm)), ('a lively scene with --qp 28 in a calm film', one(37.5, 37.6, -.03, -.17, .14, 13.8, 13.8)), ('a slow light without grain, where the encoder lags a part of a level behind (measured, x265, --qp 28)', rows(*[(55.8, 60, .1, .1, .1, -3.3, .8)] * 9)), ('a scene in which nothing moves', rows(*[(60, 60, 0, 0, 0, 0, 0)] * 9)), ('black pictures without any error', rows(*[(100, 100, 0, 0, 0, 0, 0)] * 9, (37.5, 38, .1, .1, .1, 14, 14)))): why = E.strange(q); check(why is None, f'e: {what} is right{": " + why if why else ""}')
    for what, q, says in (('exchanged colours', rows(*[(45.8, 16.6, .16, 5.32, -4.98, 3.9, 4.8)] * 5), 'colours of the stored one'), ('exchanged colours in a picture without a tint', one(45.8, 18.6, .1, .1, .1, 3.9, 4.8), 'colours of the stored one'), ('half the colour', rows(*[(42.2, 25.6, .4, -7.4, -11.5, 2.3, 3.2)] * 5), 'colours of the stored one'), ('3 levels too light', rows(*[(37.5, 45.5, 3.16, .2, .1, .97, .7)] * 5), '3.16 of 255 levels too light'), ('8 too dark', rows(*[(30, 45.5, -8, .2, .1, .1, .2)] * 5), 'levels too dark'),
                          ('a calm scene one picture late, --qp 36', rows((32.95, 36.3, .5, .1, .4, None, 1.1), *[(32.9, 36.3, .5, .1, .4, -.81, 1.1)] * 4), 'the pictures are shifted: 4 of 4 look more like the stored one before'), ('a calm scene one picture late, --qp 24', rows(*[(42.8, 44.8, .14, .25, .14, -3.2, 3.3)] * 5), 'the pictures are shifted'), ('one picture early', rows(*[(39.9, 41.2, .4, .2, .2, 3.5, -2.3)] * 5), 'one after their own'), ('one picture twice in a calm scene', one(39.3, 40.6, .4, .1, .2, -3.1, 3), 'picture 9 looks more like the stored one before'), ('one broken picture', one(27, 30, 1, 1, 1, 3, 3), 'picture 9 does not look like')):
        why = E.strange(q); check(why and says in why, f'e: {what}: {why}')
    taken = [0]; given = 0; most = 0
    def jobs():
        for i in range(300): taken[0] += 1; yield (i,)
    with E.crew(2) as pool:
        for x in E.in_order(pool, abs, jobs(), 6): assert x == given; given += 1; most = max(most, taken[0] - given)
    check(given == 300 and most < 6, f'e: results in order, never more than {most + 1} waiting'); w, h = 1920, 1080; os.makedirs(f'{D}/big', exist_ok=True); E.sew(f'{D}/big/000000-000008.frames', 0, 8, w, h); pics = E.survey(f'{D}/big', 0, 8 / 60)[0]; t = time.perf_counter(); [E.picture(p, w, h) for p in pics]; t = (time.perf_counter() - t) / 8
    print(f'   one 1920x1080 picture needs {t * 1000:.0f} ms of one core here: read, checksum, unpack, rows, checksum'); shutil.rmtree(f'{D}/big')

def part_f(): p = tool('--selftest', '--size', '640x360'); check(p.returncode == 0 and 'everything works' in p.stdout and p.stdout.count('PASS') >= 9, 'f: --selftest passes with the stand-in' + ('' if p.returncode == 0 else p.stdout[-1500:])); p = tool('--selftest', '--size', '640x360', fault='swap=5'); check(p.returncode == 1 and 'FAIL' in p.stdout, 'f: and it fails when a picture comes out wrong')

NV = ('h264_nvenc', 'hevc_nvenc')
def part_g():
    d = frames('good', n=60); log = f'{D}/arrived.json'; short = ('--from', '0', '--to', '1', '--out', OUT); both = ','.join(NV); clean = lambda: [os.remove(f'{D}/{n}') for n in files()]
    def words():
        with open(log) as f: return ' '.join(json.load(f)['argv'])
    p = tool(d, *short, can=both, log=log); check(p.returncode == 0 and 'encoder: h264_nvenc, because it is the first of h264_nvenc, libx264' in p.stdout and '-c:v h264_nvenc -preset p6 -tune hq -rc constqp -qp 24 -profile:v high -level:v 4.2 -pix_fmt yuv420p -bf 0 -g 120 ' in words(), 'g: auto up to 1920x1080: H.264 on the card, with the words that were proved on a rented one' + ('' if p.returncode == 0 else p.stdout[-900:]))
    with open(OUT[:-4] + '.json', encoding='utf8') as f: e = json.load(f)['encoder']
    check((e['name'], e['quality'], e['preset'], e['x264']) == ('h264_nvenc', 24, 'p6', None), 'g: silent.json says which encoder, quality and preset'); clean()
    p = tool(d, *short, '--encoder', 'hevc_nvenc', '--qp', '30', '--preset', 'p7', '--extra', '-tune hq', can=both, log=log); check(p.returncode == 0 and '-c:v hevc_nvenc -preset p7 -tune hq -rc constqp -qp 30 -profile:v main -tag:v hvc1 ' in words() and ' -level' not in words(), 'g: HEVC, as hvc1' + ('' if p.returncode == 0 else p.stdout[-900:])); clean()
    p = tool(d, *short, can='h264_nvenc', fault='driver'); check(p.returncode == 0 and 'encoder: not h264_nvenc: the NVIDIA driver of this computer is too old for this ffmpeg. It has version 13.0 of the encoder interface, this ffmpeg wants 13.1, so driver 610.00 or newer' in p.stdout and 'encoder: libx264' in p.stdout, 'g: a driver that is too old: said, and the processor does it'); clean()
    for fault, enc, says in (('driver', 'h264_nvenc', 'ffmpeg cannot make this film here. h264_nvenc: the NVIDIA driver of this computer is too old'), ('nocard', 'hevc_nvenc', 'this computer has no NVIDIA driver with an encoder'), ('oldwords', 'hevc_nvenc', 'this ffmpeg has no option -tune for it')):
        p = tool(d, *short, '--encoder', enc, can=both, fault=fault); check(p.returncode == 1 and says in p.stdout and not files(), f'g: --encoder {enc} with {fault}: refused before the first picture: {p.stdout.strip().splitlines()[-1][:120]}')
    p = tool(d, *short, '--encoder', 'hevc_nvenc'); check(p.returncode == 1 and 'was built without it' in p.stdout and not files(), 'g: an ffmpeg without NVENC'); p = tool(d, *short, '--encoder', 'libx264', '--preset', 'p6'); check(p.returncode == 1 and '--preset p6 does not belong to libx264' in p.stdout and not files(), 'g: a preset of another encoder')
    p = tool(d, *short, can='h264_nvenc', fault='try-keys'); check(p.returncode == 0 and 'encoder: not h264_nvenc: its test film is not as it must be: key frames are not at every 120th picture' in p.stdout and 'encoder: libx264' in p.stdout, 'g: a card that forgets the second key frame is found by the trial, before anything is drawn' + ('' if p.returncode == 0 else p.stdout[-900:])); clean()
    p = tool(d, *short, can=both, fault='try-uv'); check(p.returncode == 1 and p.stdout.count('does not have the colours of the test picture') >= 2 and not files(), 'g: and so are exchanged colours, on the card and on the processor: ' + p.stdout.strip().splitlines()[-1][:150])
    a = types.SimpleNamespace(encoder='auto', qp=None, crf=None, preset=None, extra=[]); said = []; os.environ.update(SOMA_STANDIN='', SOMA_STANDIN_CAN=both); T = E.tools(FAKE)
    enc = E.choose(T, a, 3840, 2160, 1, f'{D}/big', said.append); check(enc == 'hevc_nvenc' and E.setting(a, enc, 3840, 2160) == (28, 'p6') and not os.path.exists(f'{D}/big.try.mp4'), f'g: auto in 4K: {said[-1]}')
    line = ' '.join(E.recipe('ffmpeg', 3840, 2160, 60, 'x', 'h264_nvenc', 28, 'p5')); check('-level:v 5.2' in line and '-video_size 3840x2160' in line and '-refs 3 ' in ' '.join(E.recipe('ffmpeg', 3840, 2160, 60, 'x', 'libx264', 20, 'medium')) and '-refs 4 ' in ' '.join(E.recipe('ffmpeg', 1080, 1920, 60, 'x', 'libx264', 20, 'slow')), 'g: level 5.2 in 4K, 4.2 upright, and no more earlier pictures than the level allows')
    try: E.recipe('ffmpeg', 7680, 4320, 60, 'x', 'hevc_nvenc', 28, 'p5'); ok = False
    except E.Stop as e: ok = 'The largest is 3840x2160 at 60' in str(e)
    check(ok, 'g: a size beyond the levels is refused'); shutil.rmtree(d); os.remove(log)

def part_l():
    d = frames('good', n=60); log = f'{D}/arrived.json'; short = ('--from', '0', '--to', '1', '--out', OUT); both = ','.join(NV); clean = lambda: [os.remove(f'{D}/{n}') for n in files()]
    def words():
        with open(log) as f: return ' '.join(json.load(f)['argv'])
    a = types.SimpleNamespace(encoder='auto', qp=None, crf=None, preset=None, bits=None, extra=[]); said = []; os.environ.update(SOMA_STANDIN='', SOMA_STANDIN_CAN=both); enc = E.choose(E.tools(FAKE), a, 3840, 2160, 1, f'{D}/big', said.append)
    four = (3840, 2160); hd = (1920, 1080); D_ = lambda enc, size, bits=None: E.depth(types.SimpleNamespace(bits=bits), enc, *size); check([D_(e, s) for e in ('hevc_nvenc', 'libx265', 'h264_nvenc', 'libx264') for s in (four, hd)] == [10, 8, 10, 8, 8, 8, 8, 8] and D_('hevc_nvenc', four, 8) == 8 and D_('hevc_nvenc', hd, 10) == 10 and E.depth(types.SimpleNamespace(), 'hevc_nvenc', *four) == 10, 'l: 10 bit for HEVC above 1920x1080, else 8, and --bits has the last word')
    check(a.bits == 10 and said[-1].startswith('encoder: hevc_nvenc with 10 bit, because'), 'l: auto in 4K takes 10 bit and says so'); line = ' '.join(E.recipe('ffmpeg', *four, 60, 'x', 'hevc_nvenc', 24, 'p6', bits=10)); check('-pixel_format nv12 ' in line and '-rc constqp -qp 24 -profile:v main10 -tag:v hvc1 -pix_fmt p010le -bf 0' in line and '-profile:v main10 -tag:v hvc1' in (y := ' '.join(E.recipe('ffmpeg', *four, 60, 'x', 'libx265', 24, 'medium', bits=10))) and '-pix_fmt yuv420p10le ' in y, 'l: the words for 10 bit: NV12 goes in, Main 10 comes out')
    for enc in ('h264_nvenc', 'libx264', 'auto'): p = tool(d, *short, '--encoder', enc, '--bits', '10', can=both); check(p.returncode == 1 and 'H.264 is only made with 8 bit here' in p.stdout and '--encoder hevc_nvenc' in p.stdout and not files(), f'l: --encoder {enc} --bits 10: refused in plain words before the first picture')
    ten = ('--encoder', 'hevc_nvenc', '--bits', '10'); notes = {}; p, q = tool(d, *short, *ten, can='h264_nvenc'), tool(d, *short, *ten[:2], can='h264_nvenc'); hint = '--encoder auto takes what works'; more = ', but only if --bits 10 is left out too'; check(hint + more in p.stdout and hint in q.stdout and more not in q.stdout and not files(), 'l: no HEVC here: the advice also says what to do with --bits 10')
    def about():
        with open(OUT[:-4] + '.json', encoding='utf8') as f: return json.load(f)
    for bits in ('8', '10'): p = tool(d, *short, *ten[:3], bits, can=both, log=log); check(p.returncode == 0 and 'NOT' not in p.stdout, f'l: HEVC with {bits} bit goes through' + ('' if p.returncode == 0 else p.stdout[-900:])); notes[bits] = about(); q = tool(d, *short[:4], '--measure', OUT); check(q.returncode == 0 and f'luma {notes[bits]["quality"]["luma"]} dB' in q.stdout, f'l: and --measure sees the same in it: {q.stdout.strip().splitlines()[-1][:90]}')
    a8, a10 = notes['8'], notes['10']; check((a10['encoder']['bits'], a10['check']['profile'], a10['check']['pix_fmt'], a10['check']['bits']) == (10, 'Main 10', 'yuv420p10le', 10) and (a8['encoder']['bits'], a8['check']['profile'], a8['check']['pix_fmt']) == (8, 'Main', 'yuv420p') and a8['quality'] == a10['quality'] and a8['frames']['pixels'] == a10['frames']['pixels'], f'l: the same pictures went in, silent.json says the depth, and the known error is measured as the same {a10["quality"]["luma"]} dB in both')
    want = a10['frames']['settings']; seen = {b: E.earlier(OUT, want, 0, 60, 'hevc_nvenc', 24, 'p6', lambda *_: True, b) for b in (8, 10, None)}; check(seen[8] is None and (a10['frames']['versions'] == {} or seen[10] and seen[None]), 'l: a finished film with 10 bit does not count for one with 8')
    for older, wish, ok in ((8, 10, False), (None, 10, False), (None, 8, True), (10, 10, True), (10, 8, False), (8, None, True), (10, None, True)):
        j = about(); j['frames']['versions'] = {'film/film.js': 'x'}; j['encoder'].update(bits=older); older or j['encoder'].pop('bits'); json.dump(j, open(OUT[:-4] + '.json', 'w', encoding='utf8')); check(bool(E.earlier(OUT, want, 0, 60, 'hevc_nvenc', 24, 'p6', lambda *_: True, wish)) == ok, f'l: a finished film of {older or "an unknown number of (so 8)"} bit {"counts" if ok else "does not count"} when {wish or "any depth"} is asked for')
    clean()
    for fault, says in (('no10', 'the NVIDIA card here cannot encode with 10 bit'), ('levels', 'changes the levels of the picture on the way from 8 to 10 bit'), ('main8', 'hevc hvc1 Main 93 yuv420p, should be hevc hvc1 Main 10 yuv420p10le'), ('oldforms', 'cannot give it pictures as p010le')):
        p = tool(d, *short, *ten, can=both, fault=fault, log=log); L = [x for x in p.stdout.splitlines() if '[warn] 10 bit does not work here: ' in x]; check(p.returncode == 0 and len(L) == 1 and says in L[0] and 'The film is made with 8 bit instead' in L[0] and p.stdout.index('[warn] 10 bit') < p.stdout.index('60 pictures from') and (about()['encoder']['bits'], about()['check']['profile']) == (8, 'Main') and '-profile:v main -tag:v hvc1 -pix_fmt yuv420p ' in words(), f'l: {fault}: noticed before the first picture, one line, and the film has 8 bit' + (f': {L[0][:130]}' if L else p.stdout[-900:])); files() and clean()
    p = tool(d, *short, *ten, can=both, fault='late8'); check(p.returncode == 1 and 'should be hevc hvc1 Main 10 yuv420p10le' in p.stdout and files() == ['silent.mp4.part'], 'l: a film that comes out with 8 bit after a right trial is refused'); clean()
    for fault, says in (('swap=30', 'picture 30 does not look like the stored one'), ('uv', 'does not have the colours of the stored one'), ('grey', 'does not have the colours of the stored one'), ('light=16', '16.0 of 255 levels too light'), ('light=-3', '3.0 of 255 levels too dark'), ('late', 'the pictures are shifted'), ('twice=59', 'picture 59')):
        p = tool(d, *short, *ten, can=both, fault=fault); check(p.returncode == 1 and '10 bit does not work' not in p.stdout and says in p.stdout and files() == ['silent.mp4.part'], f'l: {fault} is found in 10 bit too' + ('' if says in p.stdout else p.stdout[-900:])); clean()
    p = tool(d, *short, *ten, can=both, fault='try-uv'); check(p.returncode == 1 and p.stdout.count('does not have the colours of the test picture') == 1 and '10 bit does not work' not in p.stdout and not files(), 'l: a card that exchanges colours fails the trial with 10 and with 8 bit, so there is no film: ' + p.stdout.strip().splitlines()[-1][:150])
    p = tool(d, *short, *ten, can=both); check(p.returncode == 0 and 'hevc_nvenc with 10 bit. 122 test pictures of' in p.stdout and 'were right, also when they were decoded again' in p.stdout, 'l: the trial decodes 10 bit again too, with a second key frame'); clean(); shutil.rmtree(d); os.remove(log)

def part_h():
    top = dict(want=dict(film='selftest', size=f'{W}x{H}', fps=60, samples=1, captions=False, form=E.FORM), first=0, end=N); name = 'encode-test-follow'; d = f'out/frames/{name}'; full = os.path.abspath(d); os.makedirs('out/frames', exist_ok=True); marks = lambda: [x for x in os.listdir('out/frames') if x.startswith(name)]; span = [(x, min(N, x + 60)) for x in range(0, N, 60)]
    def clean(): shutil.rmtree(d, ignore_errors=True); [os.remove(f'out/frames/{x}') for x in marks() if os.path.isfile(f'out/frames/{x}')]; [os.remove(f'{D}/{n}') for n in files()]; os.makedirs(d)
    def far(*more, order=span, wait=.15, fault='', end=True, can=''):
        """tools/soma.py on the other end, with pictures that are drawn while the encoder waits."""
        os.environ.update(SOMA_STANDIN=fault, SOMA_STANDIN_CAN=can, SOMA_STANDIN_LOG=os.path.abspath(f'{D}/arrived.json')); f = E.Far(full, os.path.abspath(OUT), ['--ffmpeg', FAKE, '--workers', '2', *more], tag='   '); f.tell(top)
        for a, b in order: E.sew(f'{d}/{a:06d}-{b:06d}.frames', a, b, W, H); f.ready(dict(a=a, name=f'{a:06d}-{b:06d}.frames')); time.sleep(wait)
        ok = f.finish() if end else f.stop(); return f
    want = [hashlib.sha256(E.drawn(i, W, H)).hexdigest() for i in range(N)]
    clean(); f = far(order=[span[i] for i in (2, 0, 1, 4, 3)])
    with open(f'{D}/arrived.json') as g: got = json.load(g)['sums']
    kept = E.passed(full, top['want']); check(f.ok and got == want and files() == ['silent.json', 'silent.mp4'] and len(os.listdir(d)) == 10 and len(kept) == 5, 'h: files that are finished in a wrong order go in in the right one, each picture once, and all stay'); clean()
    f = far('--delete-behind')
    with open(f'{D}/arrived.json') as g: got = json.load(g)['sums']
    look = E.places(N, 60); there = {}
    for n in os.listdir(d): h, at, _ = E.head(f'{d}/{n}'); there.update({i: E.picture((f'{d}/{n}', at + q, k, s, i), W, H)[0] for i, q, k, s in zip(h['frames'], E.run_up(h['bytes']), h['bytes'], h['sums'])})
    check(f.ok and got == want and all(n.endswith('.kept') for n in os.listdir(d)) and set(there) >= {k for i in look for k in (i - 1, i, i + 1) if 0 <= k < N} and all(there[i] == E.drawn(i, W, H) for i in there), f'h: --delete-behind: the same pictures went in, no file of frames is left, and {len(there)} pictures stay for the last checks')
    kept = E.passed(full, top['want']); check(len(kept) == 5 and all(r['seal'] and r['pictures'] for r in kept.values()) and E.passed(full, dict(top['want'], samples=2)) == {}, 'h: the list says which files are in the film, and not for other settings'); E.remove(OUT); check(E.passed(full, top['want']) == {}, 'h: and nothing any more when the film is gone'); clean()
    os.environ['SOMA_STANDIN_CAN'] = 'hevc_nvenc'; f = far('--delete-behind', '--encoder', 'hevc_nvenc', '--bits', '10', can='hevc_nvenc')
    with open(f'{D}/arrived.json') as g: got = json.load(g)['sums']
    with open(OUT[:-4] + '.json', encoding='utf8') as g: j = json.load(g)
    check(f.ok and got == want and all(n.endswith('.kept') for n in os.listdir(d)) and j['check']['profile'] == 'Main 10' and j['encoder']['bits'] == 10 and j['quality']['pictures'] == len(look), 'h: --delete-behind in 10 bit: the same pictures went in, and the kept ones are compared in 10 bit'); clean()
    f = far('--delete-behind', fault='die=130'); gone = 5 - len([n for n in os.listdir(d) if n.endswith('.frames')]); check(not f.ok and not files() and 0 < gone <= 2 and E.passed(full, top['want']) == {}, f'h: ffmpeg dies: no film, {gone} files were gone already and count as missing, nothing after the fault was removed'); clean()
    f = far(order=span[:3], end=False); check(not f.ok and not files() and len([n for n in os.listdir(d) if n.endswith('.frames')]) == 3 and E.passed(full, top['want']) == {}, 'h: the drawing stops: no film, and the frames stay'); clean()
    os.environ.update(SOMA_STANDIN='slow=.2', SOMA_STANDIN_CAN=''); f = E.Far(full, os.path.abspath(OUT), ['--ffmpeg', FAKE, '--workers', '2'], tag='   '); f.tell(top); [(E.sew(f'{d}/{a:06d}-{b:06d}.frames', a, b, W, H), f.ready(dict(a=a, name=f'{a:06d}-{b:06d}.frames'))) for a, b in span[:4]]; t = time.time()
    while not os.path.isfile(OUT + '.part') and time.time() - t < 40: time.sleep(.1)
    f.p.stdin.close(); t = time.time()      # as when somebody kills tools/soma.py: 4 of 5 files are told, and to encode them would take 48 s
    while f.ok is None and time.time() - t < 60: time.sleep(.1)
    check(f.ok is False and time.time() - t < 30 and not files() and not E.locked(full + '.taken.lock') and len(os.listdir(d)) == 8, f'h: tools/soma.py is killed: the encoder ends at once and not after the files it knows ({time.time() - t:.0f} s), nothing is left and the frames stay'); clean()
    os.environ.update(SOMA_STANDIN='', SOMA_STANDIN_CAN=''); f = E.Far(full, os.path.abspath(OUT), ['--ffmpeg', FAKE, '--workers', '2', '--delete-behind'], tag='   '); f.tell(top); [(E.sew(f'{d}/{a:06d}-{b:06d}.frames', a, b, W, H), f.ready(dict(a=a, name=f'{a:06d}-{b:06d}.frames'))) for a, b in span[:2]]; t = time.time()
    while f.taken < 1 and time.time() - t < 40: time.sleep(.1)
    check(f.taken >= 1, f'h: the drawing waits for the encoder and says nothing more, and the encoder still goes on ({time.time() - t:.0f} s)'); f.stop(); clean()
    # without tools/soma.py on the other end
    import threading
    def later(steps): t = threading.Thread(target=lambda: [(time.sleep(s), f()) for s, f in steps], daemon=True); t.start(); return t
    def half(): b = open(f'{D}/x/000060-000120.frames', 'rb').read(); shutil.copy(f'{D}/x/000060-000120.frames.json', d); open(f'{d}/000060-000120.frames', 'wb').write(b[:len(b) // 2])
    frames('x'); copy = lambda n: lambda: [shutil.copy(f'{D}/x/{n}{e}', d) for e in ('.frames', '.frames.json')]; t = later([(.5, copy('000000-000060')), (.5, half), (1, copy('000060-000120')), (0, copy('000120-000180')), (.3, copy('000240-000250')), (.3, copy('000180-000240'))])
    p = tool(name, '--follow', *PART, '--out', OUT, log=f'{D}/arrived.json'); t.join()
    with open(f'{D}/arrived.json') as g: got = json.load(g)['sums']
    check(p.returncode == 0 and got == want, 'h: --follow alone: waits for files that are copied here, and a half copied one does not count' + ('' if p.returncode == 0 else p.stdout[-900:])); clean()
    [copy(n)() for n in ('000000-000060', '000060-000120')]; j = json.load(open(f'{d}/000060-000120.frames.json')); j['files'] = {'film/film.js': 'another version'}; json.dump(j, open(f'{d}/000060-000120.frames.json', 'w')); p = tool(name, '--follow', '--wait', '2', *PART, '--out', OUT); check(p.returncode == 1 and 'nothing new came for 2 s' in p.stdout and '000060-000120.frames is made from older code or data' in p.stdout and not files(), 'h: a file from older code is not taken, and after --wait there is an end with the reason'); clean()
    lock = E.grab(full + '.lock'); copy('000000-000060')(); t = later([(4, lock.close)]); p = tool(name, '--follow', *PART, '--out', OUT); t.join(); check(p.returncode == 1 and 'the drawing stopped before the last picture' in p.stdout and not files(), 'h: --follow alone notices that the drawing has ended'); clean(); shutil.rmtree(d)
    before = state(f'{D}/x'); p = tool(f'{D}/x', '--follow', '--delete-behind', *PART, '--out', OUT); check(p.returncode == 1 and 'only removes frames that lie directly in out/frames/' in p.stdout and state(f'{D}/x') == before and not files(), 'h: --delete-behind does not touch frames anywhere else')
    p = tool(f'{D}/x', '--delete-behind', *PART); check(p.returncode == 2, 'h: --delete-behind alone is refused'); shutil.rmtree(f'{D}/x'); [os.remove(x) for x in (f'{D}/arrived.json', *(f'out/frames/{x}' for x in marks()), *(f'{D}/{x}' for x in os.listdir(D) if x.startswith('x.')))]

def part_j():
    d = f'{D}/guess'; shutil.rmtree(d, ignore_errors=True); os.makedirs(d); span = [(0, 20), (300, 320), (580, 600)]; [E.sew(f'{d}/{a:06d}-{b:06d}.frames', a, b, W, H) for a, b in span]; out = []; before = set(os.listdir('out'))
    for a, b in span:
        p = tool(d, '--from', str(a / 60), '--to', str(b / 60), '--out', OUT, '--encoder', 'libx264'); s = E.look(OUT, E.tools(FAKE))['sizes']; out.append(5 * s[0] + 595 * sum(s[1:]) / 19); [os.remove(f'{D}/{n}') for n in files()]      # 10 s of film have 5 key frames
    for enc in ('libx264', 'h264_nvenc'):
        os.environ.update(SOMA_STANDIN='', SOMA_STANDIN_CAN='h264_nvenc'); r = E.guess(d, E.tools(FAKE), types.SimpleNamespace(encoder=enc, qp=None, crf=None, preset=None, extra=[], workers=2, a=0, b=10), lambda *_: None); q = 17 if enc == 'libx264' else 24
        check([x['quality'] for x in r['sizes']] == [q - 4, q, q + 4] and (r['pieces'], r['pictures'], r['of']) == (3, 60, 600) and all(x['Mbit'] == round(sum(out) / 3 * 8 / 10 / 1e6, 1) for x in r['sizes']) and set(os.listdir('out')) == before, f'j: --guess with {enc}: {r["sizes"][1]["Mbit"]} Mbit/s from three pieces, the same as worked out by hand, and nothing is left behind')
    os.environ.update(SOMA_STANDIN_CAN='hevc_nvenc'); said = []; r = E.guess(d, E.tools(FAKE), types.SimpleNamespace(encoder='hevc_nvenc', qp=None, crf=None, preset=None, bits=10, extra=[], workers=2, a=0, b=10), said.append); check(r['bits'] == 10 and len(r['sizes']) == 3 and any('hevc_nvenc, preset p6, 10 bit' in x for x in said), 'j: --guess in 10 bit')
    os.remove(f'{d}/{span[0][0]:06d}-{span[0][1]:06d}.frames'); p = tool(d, '--guess'); check(p.returncode == 1 and 'at least three files of frames' in p.stdout, 'j: two pieces are not enough'); shutil.rmtree(d)

def part_k():
    import soma as S
    real = os.environ.get('SOMA_FFMPEG') or shutil.which('ffmpeg')
    if not real: left.append('part k was left out: there is no real ffmpeg here (SOMA_FFMPEG)'); print('---- ' + left[-1]); return
    w, h, n = 320, 180, 120; T = E.tools(real); own = E.drawn; dark = lambda f, W, H: (lambda p: bytes(18 + (v - 16) // 5 for v in p[:W * H]) + bytes(128 + (v - 128) // 6 for v in p[W * H:]))(own(f, W, H)); other = lambda name, f: (setattr(E, 'drawn', f), frames(name, w, h, n), setattr(E, 'drawn', own))      # dark, because that is where a player's curve shows
    def light(by): return lambda f, W, H: (lambda p: bytes(min(235, max(16, v + by)) for v in p[:W * H]) + p[W * H:])(dark(f, W, H))
    other('look', dark); d = f'{D}/look'; other('look-light', light(7)); other('look-dark', light(-7)); other('look-late', lambda f, W, H: own(f, W, H)); a = types.SimpleNamespace(a=0, b=n / 60, accept=[], encoder='libx265', qp=None, crf=12, preset='veryfast', extra=[], workers=2, pictures=5)
    for enc, a.bits in (('libx264', None), ('libx265', 8), ('libx265', 10)):
        a.encoder = enc; film = f'{D}/silent-look.mp4'; E.make(d, film, T, a, lambda *_: None); codec = S.inspect(film)['stream'].get('codec'); plan = [dict(a=x, b=x + 60, name=f'{x:06d}-{x + 60:06d}.frames') for x in range(0, n, 60)]
        for at, ok in (('look', True), ('look-light', False), ('look-dark', False), ('look-late', False)):
            said = {}; S.run(dict(mode='verify', out=film, size=f'{w}x{h}', fps=60, qp=24, dir=f'{D}/{at}', audio=None, **({'codec': codec} if codec else {})), timeout=60, note=said.update, feed=lambda: dict(ranges=plan, cuts=[[0, n / 60]], sound=None)); x = said.get('playback') or {}
            if x.get('noPlayer'): left.append(f'this browser has no decoder for {codec}'); break
            row = max(x.get('pictures') or [{}], key=lambda p: p.get('field', 99)); check((x.get('result') == 'passed') == ok and (ok or x.get('result') == 'wrong'), f'k: {enc}{f" with {a.bits} bit" if a.bits else ""}, {dict(look="the right film passes in this browser", **{"look-light": "7 levels too light is found", "look-dark": "7 levels too dark is found", "look-late": "other pictures are found"})[at]} (field {row.get("field")}, colour {row.get("colour")}, pixels {row.get("pixels")}{", with the curve of the player" if x.get("curve") else ""})')
        [os.remove(f'{D}/{x}') for x in files()]
    [shutil.rmtree(f'{D}/{x}') for x in ('look', 'look-light', 'look-dark', 'look-late')]

def part_i():
    import math, wave
    real = os.environ.get('SOMA_FFMPEG') or shutil.which('ffmpeg')
    if not real: left.append('part i was left out: there is no real ffmpeg here (SOMA_FFMPEG)'); print('---- ' + left[-1]); return
    T = E.tools(real); print('   ' + T['version'])
    for enc, preset, more in (('libx264', 'fast', ()), ('libx265', 'ultrafast', ()), ('libx265', 'ultrafast', ('--bits', '10'))):
        if enc not in T['encoders']: left.append(f'this ffmpeg has no {enc}'); continue
        p = subprocess.run([sys.executable, 'tools/encode.py', '--selftest', '--size', '320x180', '--workers', '2', '--encoder', enc, '--preset', preset, *more, '--ffmpeg', real], capture_output=True, text=True, encoding='utf8'); check(p.returncode == 0 and 'everything works' in p.stdout and (not more or 'without loss in 10 bit, every level' in p.stdout and 'libx265 with 10 bit' in p.stdout), f'i: --selftest with the real ffmpeg and {" ".join([enc, *more])}: {p.stdout.count("PASS")} passed' + ('' if p.returncode == 0 else p.stdout[-1500:]))
    import soma as S, add_sound as A
    for enc, w, h in (('hevc_nvenc', 3840, 2160), ('hevc_nvenc', 324, 182), ('libx265', 3840, 2160), ('libx265', 324, 182)): why = E.step(T, enc, w, h); check(why is None, f'i: from 8 to {E.deep(enc)} in {w}x{h}: every level becomes exactly 4 times itself' + (f': {why}' if why else ''))
    d = frames('deep', 320, 180, 121); a = types.SimpleNamespace(a=0, b=121 / 60, accept=[], encoder='libx265', qp=None, crf=20, preset='ultrafast', extra=[], workers=2, pictures=5)
    for a.bits, name, words in ((8, 'hvc1.1.6.L', 'HEVC Main level'), (10, 'hvc1.2.4.L', 'HEVC Main 10 level')):
        j = E.make(d, OUT, T, a, lambda *_: None); x = S.inspect(OUT); c = x['stream']; said = []; A.plain(OUT, j, said.append); check(c['bits'] == a.bits and c['codec'].startswith(name) and not S.judge(x, 121, 60, 320, 180, False) and words in said[0] and f'{a.bits} bit' in said[0], f'i: a film with {a.bits} bit calls itself {c["codec"]}, and tools/soma.py and tools/add_sound.py read the same in it')
        try: A.plain(OUT, dict(j, encoder=dict(j['encoder'], bits=18 - a.bits)), said.append); why = ''
        except A.Wrong as e: why = str(e)
        check(f'its pictures have {a.bits} bit, its description says {18 - a.bits}' in why, 'i: a description that says the other depth is found'); check(any('HEVC stream has profile' in t for t in S.judge(dict(x, stream=dict(c, bits=18 - a.bits)), 121, 60, 320, 180, False)), 'i: a stream whose profile and depth do not belong together is found'); [os.remove(f'{D}/{n}') for n in files()]
    a.pictures = 121; j = E.make(d, OUT, T, a, lambda *_: None); check(j['quality']['pictures'] == 121, 'i: the real ffmpeg also hands out more than 100 pictures for the last check'); [os.remove(f'{D}/{n}') for n in files()]
    shutil.rmtree(d)
    for enc in NV:
        if enc not in T['encoders']: left.append(f'this ffmpeg has no {enc}'); continue
        q = 24; why = E.unknown(T, enc, E.recipe(T['ffmpeg'], 3840, 2160, 60, 'x', enc, q, 'p6')); check(why is None, f'i: this ffmpeg knows all our words for {enc}' + (f': {why}' if why else '')); why = E.unknown(T, enc, E.recipe(T['ffmpeg'], 3840, 2160, 60, 'x', enc, q, 'p9')); check(why and 'does not know -preset p9' in why, 'i: and a word that it does not know is found')
        if enc == 'hevc_nvenc': why = E.unknown(T, enc, E.recipe(T['ffmpeg'], 3840, 2160, 60, 'x', enc, q, 'p6', bits=10)); check(why is None, 'i: and our words for 10 bit, main10 and p010le' + (f': {why}' if why else ''))
        why = E.trial(T, enc, types.SimpleNamespace(encoder=enc, qp=None, crf=None, preset=None, extra=[]), 640, 360, 60, f'{D}/{enc}.try.mp4'); print(f'   {enc} on this computer: {why or "works"}')
    # the sound: a click in every second must come out where it went in, also when the piece begins in the middle
    import soma as S; r = random.Random(7); rate = 48000; x = [int(6000 * math.sin(i * .05) * (.6 + .4 * math.sin(i / 9000)) + r.uniform(-900, 900)) + (15000 if i % rate < 90 else 0) for i in range(rate * 5)]; d = frames('sound', 320, 180, 121); a = types.SimpleNamespace(a=0, b=121 / 60, accept=[], encoder='libx264', qp=None, crf=None, preset='fast', extra=[], workers=2, pictures=5); E.make(d, OUT, T, a, lambda *_: None)
    for ch in (2, 1):
        with wave.open(f'{D}/mix.wav', 'wb') as w: w.setnchannels(ch); w.setsampwidth(2); w.setframerate(rate); w.writeframes(b''.join(struct.pack('<h', v) * ch for v in x))
        for start in (0, 71111):
            n = round(121 / 60 * rate); new = f'{D}/silent-with.mp4'; E.sounded(T, OUT, f'{D}/mix.wav', new, start, n, rate, ch); got = E.heard(T, new, f'{D}/mix.wav', start, n, ch); wrong = E.heard(T, new, f'{D}/mix.wav', start + 24, n, ch); facts = S.inspect(new); no = S.judge(facts, 121, 60, 320, 180, True, E.FRONT); check(not no and got['samples'] == n and got['left'] < -15 and wrong['left'] > got['left'] + 6 and E.packets(new) == E.packets(OUT), f'i: {ch} channel(s) from sample {start}: exact length and start, {-got["left"]} dB below the mix is left, pictures the same bytes. Half a millisecond off would leave {-wrong["left"]} dB' + (f': {no}' if no else ''))
    [os.remove(f'{D}/{n}') for n in [*files(), 'mix.wav']]; shutil.rmtree(d)

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8', errors='replace'); os.makedirs(D, exist_ok=True); t = time.time(); parts = sys.argv[1:] or list('abcdefghijkl')
    for x in parts: globals()['part_' + x]()
    if not os.listdir(D): os.rmdir(D)
    print(f'{len(bad)} failed' if bad else 'all passed', f'{time.time() - t:.0f} s.' + (' ' + '; '.join(left) if left else '')); sys.exit(bool(bad))
