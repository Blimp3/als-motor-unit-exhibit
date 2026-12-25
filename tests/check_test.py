#!/usr/bin/env python3
"""Can the checks of a finished film be fooled? Small real films, Python standard library only.

  python tests/check_test.py               all parts
  python tests/check_test.py index big     some of them. The small film they need is made if it is not there. --keep leaves it for the next call
  python tests/check_test.py --mix x.wav   with another sound than film/audio/mix.wav. It must last 150 s

  index  the reader of the finished file: the good film passes, and films with a wrong clock, edit list, chunk or packet are refused, each with its own reason
  big    the index of a film of more than 4 GB, made by our own writer. The film is only in memory, nothing of this size is written
  play   the look at the player and the comparison of the sound: what is not seen or heard is "not checked", what is different is "wrong"
  film   the whole command: when nobody could look, the frames stay, the film is not called finished and the command ends with an error. A very short reel passes
  tools  tests/export.js finds pictures that are shifted by one or left out by the edit list, tests/sync.js a film without sound or with a moved one
"""
import json, os, shutil, struct, subprocess, sys, time, wave
from unittest import mock
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); D = 'out/check_test'; HOME = os.path.join(ROOT, D); sys.path[:0] = [os.path.join(ROOT, 'tools'), os.path.join(ROOT, 'tests')]
import soma as S
from mp4_report import find, report
frames = lambda n: f'out/frames/{D.replace("/", "-")}-{n}'      # where tools/soma.py stores the frames of the film n
FILM, FRAMES, A, Z = f'{D}/c.mp4', frames('c'), 1.5, 4.5; N = round((Z - A) * 60); ARGS = sys.argv[1:]; MIX = os.path.join(ROOT, ARGS.pop(ARGS.index('--mix') + 1) if '--mix' in ARGS else 'film/audio/mix.wav'); bad = []
def clean(n):
    """Away with everything that belongs to our film n. Only these exact names: out/frames/ also holds hours of drawing of other films, and some of their names begin like ours."""
    for d in (frames(n), frames(n).replace('out/frames/', 'out/frames/code/')): shutil.rmtree(os.path.join(ROOT, d), ignore_errors=True)
    for f in [frames(n) + '.lock'] + [f'{D}/{n}{e}' for e in ('.mp4', '.mp4.json', '.mp4.report.json', '.mp4.failed.report.json', '.unchecked.mp4')]:
        if os.path.isfile(os.path.join(ROOT, f)): os.remove(os.path.join(ROOT, f))
def check(ok, what): print(('PASS ' if ok else 'FAIL ') + what, flush=True); ok or bad.append(what); return ok
def soma(*a, code=None):
    t = time.time(); p = subprocess.run([sys.executable, *(['-c', code] if code else [os.path.join(ROOT, 'tools', 'soma.py')]), *a], cwd=ROOT, capture_output=True, text=True, encoding='utf8', errors='replace'); print(f'--- {a[0]} {a[-1]}: {time.time() - t:.0f} s, exit {p.returncode}', flush=True); return p
def film(name, *more, **k): return soma('film', '--film', 'tests/minifilm.js', '--size', '320x180', '--samples', '2', '--from', str(A), '--to', str(Z), '--segment', '.8', '--workers', '1', '--audio', f'{D}/cut.wav', *more, '--out', f'{D}/{name}.mp4', **k)
def cut(name, start, change=None, length=5):
    """Some seconds of the real mix as a file of its own. change: what happens to its samples (24 bit, two channels)."""
    with wave.open(MIX, 'rb') as r, wave.open(os.path.join(HOME, name), 'wb') as w: w.setparams(r.getparams()); r.setpos(round(start * r.getframerate())); b = r.readframes(length * r.getframerate()); w.writeframes(change(b) if change else b)
def louder(b): return b''.join(max(-0x800000, min(0x7fffff, int(int.from_bytes(b[i:i + 3], 'little', signed=True) * 1.9))).to_bytes(3, 'little', signed=True) for i in range(0, len(b), 3))
def make():
    os.makedirs(HOME, exist_ok=True); cut('cut.wav', 72); cut('other.wav', 120); cut('left.wav', 72, lambda b: b''.join(b[i:i + 3] + b'\0\0\0' for i in range(0, len(b), 6))); cut('loud.wav', 72, louder)
    if not os.path.isfile(os.path.join(ROOT, FILM)) or not os.path.isdir(os.path.join(ROOT, FRAMES)):
        p = film('c', '--keep-frames')
        if not check(p.returncode == 0, 'the small film with a cut of the real sound is made, checked and finished'): print(p.stdout[-3000:], p.stderr[-2000:]); sys.exit(1)

STBL = 'moov/trak/mdia/minf/stbl/'
def priming():
    """How many silent samples the sound encoder of this computer puts in front. The exporter measured it."""
    with open(os.path.join(ROOT, FILM + '.report.json'), encoding='utf8') as f: return json.load(f)['encode']['priming']
def broken(good):
    """[(what, bytes, a word of the reason)]. Every film here has one fault, and most of them still look right in the headers."""
    at = lambda path, k: find(good, path)[k][0]; u32 = lambda p, b=good: struct.unpack_from('>I', b, p)[0]; out = []
    def put(*changes):
        b = bytearray(good)
        for p, x in changes: b[p:p + len(x)] = x
        return bytes(b)
    def grow(k, extra):      # one more table for track k: every box around it grows, and all packets move back by as much
        b, end = bytearray(good), find(good, STBL[:-1])[k][1]
        for p in [find(good, STBL[:i])[0 if i == 4 else k][0] - 8 for i, c in enumerate(STBL) if c == '/']: b[p:p + 4] = struct.pack('>I', u32(p) + len(extra))
        for t in (0, 1):
            p = at(STBL + 'co64', t); b[p + 8:p + 8 + 8 * u32(p + 4)] = b''.join(struct.pack('>Q', x + len(extra)) for x in struct.unpack_from(f'>{u32(p + 4)}Q', good, p + 8))
        return bytes(b[:end] + extra + b[end:])
    word = lambda v: struct.pack('>I', v); place = lambda k, i: at(STBL + 'co64', k) + 8 + 8 * i; far = lambda k, i: struct.unpack_from('>Q', good, place(k, i))[0]; wide = lambda v: struct.pack('>Q', v)
    stts, elst, stsz, n = [at(STBL + 'stts', k) for k in (0, 1)], [at('moov/trak/edts/elst', k) for k in (0, 1)], [at(STBL + 'stsz', k) for k in (0, 1)], u32(at(STBL + 'stsz', 1) + 8)
    # The three of the review
    out += [('every picture lasts twice as long', put((stts[0] + 12, word(2000))), '30.000 pictures a second'), ('the edit list shows half of the picture', put((elst[0] + 8, word(u32(elst[0] + 8) // 2))), 'the picture plays from 0.000 to 1.500'), ('a chunk of the sound lies behind the end of the file', put((place(1, 2), wide(len(good) + 5000))), 'sound lies outside the media data')]
    # Clock
    ss = at(STBL + 'stss', 0); assert ss == stts[0] + 24 and u32(ss + 4) == 2      # stts and stss lie side by side: together they are large enough for a table of four lines, and stss alone for a ctts
    rows = b''.join(struct.pack('>II', *r) for r in ((57, 1000), (1, 1500), (1, 500), (N - 59, 1000)))
    out += [('one picture lasts longer and the next one shorter', put((stts[0] - 8, word(48) + b'stts' + word(0) + word(4) + rows)), 'picture 57 is not in step'), ('one picture is shown late (ctts)', put((ss - 8, word(24) + b'ctts' + word(0) + word(1) + word(1) + word(500))), 'moves its packets in time'),
            ('all of the sound comes 50 ms too early (ctts)', grow(1, struct.pack('>I4sIIIi', 24, b'ctts', 1 << 24, 1, n, -2400)), 'moves its packets in time'), ('all of the sound comes 10 ms too late (ctts)', grow(1, struct.pack('>I4sIIII', 24, b'ctts', 0, 1, n, 480)), 'moves its packets in time'), ('the sound packets last half as long', put((stts[1] + 12, word(512))), 'should be 1024'),
            ('the clock of the sound runs at 44100', put((at('moov/trak/mdia/mdhd', 1) + 12, word(44100))), 'its clock runs at 44100'), ('durations for one packet less', put((stts[1] + 8, word(n - 1))), f'durations (stts) for {n - 1}')]
    # Edit list
    out += [('the edit list skips 100 ms of the sound', put((elst[1] + 12, word(u32(elst[1] + 12) + 4800))), 'the sound plays from 0.000 to'), ('the edit list skips 5 ms of the sound, and nothing is missing at the end', put((elst[1] + 12, word(u32(elst[1] + 12) + 240))), 'samples of the sound are skipped'), ('the edit list skips the first picture', put((elst[0] + 12, word(1000))), 'first pictures are skipped'), ('the edit list plays at half speed', put((elst[0] + 16, b'\0\0\x80\0')), 'changes its speed')]
    # Would a player take the sound at all?
    e = at(STBL + 'stsd', 1) + 12; d = good.index(bytes.fromhex(S.voice(os.path.join(ROOT, FILM))['asc']), e)
    out += [('the sound calls itself xxxx', put((e, b'xxxx')), "calls itself 'xxxx'"), ('the sound track is switched off', put((at('moov/trak/tkhd', 1), word(0))), 'is switched off'), ('the settings for the sound decoder say one channel', put((d, struct.pack('>H', 0x1188))), 'settings for the sound decoder'), ('the sound is described twice', put((e - 8, word(2))), 'described 2 times')]
    # Places
    last = at(STBL + 'stsc', 1); k = u32(last + 4) - 1; k = last + 8 + 12 * k + 4; short = [(stsz[1] + 8, word(n - 1)), (stts[1] + 8, word(n - 1)), (k, word(u32(k) - 1)), (at('moov/trak/mdia/mdhd', 1) + 16, word((n - 1) * 1024))]
    out += [('the first offset of the picture is 1 byte too high', put((place(0, 0), wide(far(0, 0) + 1))), 'picture'), ('the first offset of the sound is 1 byte too low', put((place(1, 0), wide(far(1, 0) - 1))), 'inside the packet before it'), ('the last sound packet is missing, and all tables agree about it', put(*short), 'belong to no packet'), ('the list of sizes has one packet less', put((stsz[1] + 8, word(n - 1))), 'packets'),
            ('two chunks of the sound are exchanged', put((place(1, 1), wide(far(1, 2))), (place(1, 2), wide(far(1, 1)))), 'does not lie behind chunk'), ('two chunks of the picture are exchanged', put((place(0, 1), wide(far(0, 2))), (place(0, 2), wide(far(0, 1)))), 'does not lie behind chunk'), ('one chunk of the sound points to the picture', put((place(1, 1), wide(far(0, 1)))), 'sound'), ('two sizes of pictures are exchanged', put((stsz[0] + 12 + 40, good[stsz[0] + 16 + 40:stsz[0] + 20 + 40] + good[stsz[0] + 12 + 40:stsz[0] + 16 + 40])), 'is damaged')]
    return out
def part_index():
    path = os.path.join(HOME, 'altered.mp4'); quiet = priming()
    with open(os.path.join(ROOT, FILM), 'rb') as f: good = f.read()
    def says(b):
        with open(path, 'wb') as f: f.write(b)
        try: return S.judge(S.inspect(path), N, 60, 320, 180, True, quiet), report(path)['problems']
        except ValueError as e: return [str(e)], [str(e)]
        finally: os.remove(path)
    check(says(good) == ([], []), f'index: the good film passes, also in tests/mp4_report.py (its sound begins with {quiet} silent samples)')
    small = bytearray(good)      # the same film with the short form of the offsets (stco), as other programs write it
    for a, z in find(good, STBL + 'co64'): n = struct.unpack_from('>I', good, a + 4)[0]; small[a - 8:z] = struct.pack('>I4sII', 16 + 4 * n, b'stco', 0, n) + b''.join(good[a + 12 + 8 * i:a + 16 + 8 * i] for i in range(n)) + struct.pack('>I4s', 4 * n, b'free') + bytes(4 * n - 8)
    check(says(bytes(small))[0] == [], 'index: the same film with short offsets (stco) passes')
    for what, b, word in broken(good):
        w, r = says(b); hit = next((x for x in w if word in x), None); check(bool(hit), f'index: {what} is refused: {hit or w}')
        if what.startswith(('every picture', 'the edit list shows half', 'a chunk of the sound lies', 'all of the sound comes', 'the sound calls itself', 'the sound track is')): check(bool(r), f'index: tests/mp4_report.py says it too: {r[0] if r else "nothing"}')
class Hollow:
    """An open file of any size that is nothing but zeros, apart from some pieces: {place: bytes}."""
    def __init__(self, size, pieces): self.size, self.pieces, self.at = size, pieces, 0
    def __enter__(self): return self
    def __exit__(self, *a): pass
    def seek(self, at): self.at = at
    def read(self, n):
        a, z = self.at, min(self.size, self.at + n); self.at = z; b = bytearray(z - a)
        for p, x in self.pieces.items():
            if p < z and a < p + len(x): i, k = max(a, p), min(z, p + len(x)); b[i - a:k - a] = x[i - p:k - p]
        return bytes(b)
def part_big():
    name = os.path.join(HOME, 'big')
    with open(os.path.join(ROOT, FILM), 'rb') as f: b = f.read()
    a, z = find(b, 'moov/trak/mdia/minf/stbl/stsd')[0]; i = b.index(b'avcC', a); avcc = b[i + 4:i - 4 + struct.unpack_from('>I', b, i - 4)[0]].hex()
    if not check(soma('script', 'tests/check.js', '--args', f'big={D}/big avcC={avcc}').returncode == 0, 'big: the writer made the index'): return
    with open(name + '.json', encoding='utf8') as f: j = json.load(f)
    with open(name + '.head', 'rb') as f: head = f.read()
    for e in ('.head', '.json'): os.remove(name + e)
    def look(head):
        with mock.patch.object(S, 'open', lambda *a: Hollow(j['size'], {0: head, **{at: struct.pack('>IB', n - 4, 0x65 if key else 0x41) for k, at, n, key in j['places'] if k == 'v'}}), create=True), mock.patch.object(os.path, 'getsize', lambda path: j['size']): return S.inspect('big.mp4')
    x = look(head); w = S.judge(x, 600, 60, 320, 180, True, 1024); check(w == [] and x['bytes'] > 4.7e9, f'big: {x["bytes"] / 1e9:.1f} GB, the last picture lies at byte {j["places"][-1][1]}: passes {w}'); w = S.judge(x, 600, 60, 320, 180, True, 0); check(len(w) == 1 and 'should be 0' in w[0], f'big: its sound begins with 1024 silent samples. If the encoder had put none there, it is refused: {w}')
    at = head.index(b'co64') + 4; at += 8 * struct.unpack_from('>I', head, at + 4)[0]; w = S.judge(look(head[:at] + bytes(4) + head[at + 4:]), 600, 60, 320, 180, True, 1024); check(any('does not lie behind' in x for x in w), f'big: an offset that lost its upper half is refused: {w[0] if w else "nothing"}')      # as in a file with short offsets
def plan():
    out = []
    for n in sorted(f for f in os.listdir(os.path.join(ROOT, FRAMES)) if f.endswith('.frames')): a, b = map(int, n[:-7].split('-')); out.append(dict(name=n, a=a, b=b, clip=None))
    return out
def part_play():
    P = plan(); snd = S.voice(os.path.join(ROOT, FILM)); job = dict(out=FILM, dir=FRAMES, size='320x180', fps=60, qp=24, audio=f'{D}/cut.wav'); one = dict(job=job, ranges=P, cuts=[[A, Z - A]], sound=snd); q = dict(job, audio=''); C = []
    def case(name, want, words='', **k): C.append(dict(one, name=name, want=want, words=words, **k))
    case('the good film', 'passed')
    case('the player never says that it shows a picture', 'not checked', 'never showed', play='mute'); case('it says nothing and is black', 'not checked', 'never showed', play='muteAndBlack'); case('it stops talking after three pictures', 'not checked', 'never showed', play='stuck'); case('the pictures are black', 'wrong', 'not the stored one', play='black')
    case('it speaks up, but does not say which picture it shows', 'not checked', 'never showed', play='noTime'); case('every part of the picture has the right mean light and colour, but no detail', 'wrong', 'single pixels', play='flat', job=q)
    case('it shows another moment', 'wrong', 'and shows the one of', play='other', job=q); case('every picture comes one too late', 'wrong', 'shifted', job=q, ranges=[dict(P[0], a=P[0]['a'] + 1), *P[1:]])
    case('the stored frames are gone', 'not checked', 'nothing to be compared with', job=dict(job, dir=FRAMES + '-gone')); case('the film is another one', 'wrong', 'not the stored one', job=q, ranges=P[2:] + P[:2])
    case('the file has no sound', 'wrong', 'no sound', sound=None); case('the sound is silent', 'wrong', 'is silent, the mix is not', change='silent'); case('the last half second is silent', 'wrong', 'the mix', change='silentAtTheEnd'); case('0.3 s of the sound are missing', 'wrong', 'the sound from 1.20 to 1.5', change='word'); case('0.08 s of the sound are missing', 'wrong', 'the sound from 1.20 to 1.3', change='shortWord'); case('the sound ends early', 'wrong', 'the sound ends after', change='short'); case('two packets of the sound have the wrong size', 'wrong', 'the sound', change='wrongSizes')
    case('the decoder gives nothing back', 'not checked', 'no sound came out', play='deaf'); case('the sound is 20 ms late', 'wrong', 'comes 20.0 ms too late', cuts=[[A + .02, Z - A]]); case('the sound is 20 ms early', 'wrong', 'comes 20.0 ms too early', cuts=[[A - .02, Z - A]]); case('the sound of another place', 'wrong', 'not the one of the mix', job=dict(job, audio=f'{D}/other.wav')); case('one channel is missing in the mix', 'wrong', 'in the right channel is not the one of the mix', job=dict(job, audio=f'{D}/left.wav')); case('the sound has half the volume of the mix', 'wrong', 'does not have the level of the mix', job=dict(job, audio=f'{D}/loud.wav')); case('the mix is gone', 'not checked', 'nothing to be compared with', job=dict(job, audio=f'{D}/gone.wav'))
    with open(os.path.join(HOME, 'cases.json'), 'w', encoding='utf8') as f: json.dump(C, f)
    p = soma('script', 'tests/check.js', '--args', f'cases={D}/cases.json'); print(p.stdout, end=''); check(p.returncode == 0 and p.stdout.count('PASS') == len(C), f'play: {len(C)} cases'); good = YES
    for what, x, fine in (('everything seen and heard', good, True), ('no word from the browser', None, False), ('the browser died half way', dict(good, result='not finished'), False), ('the last picture was not compared', dict(good, pictures=good['pictures'][:5] + good['pictures'][6:]), False), ('the first picture was not compared', dict(good, pictures=good['pictures'][:-1]), False), ('nobody listened', dict(good, sound=None), False), ('only 1 ms of the sound was heard', dict(good, sound=dict(ok=True, seconds=.001)), False), ('all is well, but the job failed', good, False)):
        w, u = S.proven('job failed' not in what, x, N, Z - A); check((not w and not u) == fine, f'play: Python counts "{what}" as {"passed" if not w and not u else "not checked: " + "; ".join(u)}')
YES = dict(result='passed', wrong=[], blind=[], pictures=[dict(picture=i, ok=True) for i in (9, 50, 90, 130, 170, N - 1, 0)], sound=dict(ok=True, seconds=Z - A))      # what the browser says about a good film
def part_film():
    name = 'blind'; d = os.path.join(ROOT, frames(name)); near = d + 'fold'; os.makedirs(near, exist_ok=True); clean(name); check(os.path.isdir(near) and not os.path.isdir(d), 'film: cleaning up leaves the frames of a film whose name only begins like ours'); os.rmdir(near)
    # The command as it is, only its last browser job is disturbed. In the first case no browser is started at all, in the last two the real one looks and says what it found
    for what, change, word in (('no browser looked, but the job says "all is well"', 'return True', 'could not be checked'), ('the browser says "passed", but its job fails', f"k['note'](dict(playback={YES})); return False", 'did not come to its end'), ('the browser heard only 1 ms of the sound', f"k['note'](dict(playback={dict(YES, sound=dict(ok=True, seconds=.001))})); return True", '0.001 of 3.000 s of the sound'), ('the browser cannot read the stored frames', "job['dir'] += '-gone'", 'could not be checked'), ('the browser hears another sound than the mix', f"job['audio'] = '{D}/other.wav'", 'is not what was drawn')):
        code = f"import sys; sys.path.insert(0, 'tools'); import soma; real = soma.run\ndef run(job, *a, **k):\n    if job['mode'] == 'verify': {change}\n    return real(job, *a, **k)\nsoma.run = run; soma.main()"
        p = film(name, code=code); left = [f for f in os.listdir(d) if f.endswith('.frames')] if os.path.isdir(d) else []; line = next((x for x in p.stdout.splitlines() if word in x), None)
        check(p.returncode == 1 and 'finished and checked' not in p.stdout and bool(line), f'film: {what}: {line or p.stdout[-300:]}'); check(len(left) == len(plan()) and not os.path.isfile(os.path.join(HOME, name + '.mp4')) and os.path.isfile(os.path.join(HOME, name + '.unchecked.mp4')), f'film: the {len(left)} files of frames are still there, and the film is not in its place')
    p = film(name); x = json.loads(open(os.path.join(HOME, name + '.mp4.report.json'), encoding='utf8').read()) if p.returncode == 0 else {}; check(p.returncode == 0 and x['drawing']['drawn'] == 0 and x['playback']['result'] == 'passed' and not os.path.isdir(d), 'film: the next run draws nothing, looks at the film, passes, and only now the frames are deleted'); x or print(p.stdout[-1500:])
    p = soma('film', '--film', 'tests/minifilm.js', '--args', 'mode=transitions only=11 half=0.05', '--size', '320x180', '--samples', '2', '--workers', '1', '--audio', MIX, '--out', f'{D}/reel.mp4'); check(p.returncode == 0, 'film: a reel of 0.1 s with its soft edges in the sound passes'); p.returncode and print(p.stdout[-1500:])
def part_tools():
    p = soma('script', 'tests/export.js', '--args', f'out={FILM} dir={FRAMES}'); check(p.returncode == 0, 'tools: tests/export.js: the good film passes'); p = soma('script', 'tests/export.js', '--args', f'out={FILM} dir={FRAMES} shift=1'); check(p.returncode == 1 and 'shifted at' in p.stdout, 'tools: tests/export.js finds pictures that are shifted by one')
    with open(os.path.join(ROOT, FILM), 'rb') as f: b = bytearray(f.read())
    with open(os.path.join(HOME, 'moved.mp4'), 'wb') as f: f.write(next(x for what, x, _ in broken(bytes(b)) if what.startswith('all of the sound comes 10 ms too late')))
    p = soma('script', 'tests/check.js', '--args', f'sync={FILM} moved={D}/moved.mp4'); check(p.returncode == 0, 'tools: tests/sync.js is not fooled by a player without times, nor by a sound that was moved in time'); p.returncode and print(p.stdout[-600:])
    e = find(b, 'moov/trak/edts/elst')[0][0] + 8; b[e:e + 4] = struct.pack('>I', struct.unpack_from('>I', b, e)[0] // 2)
    with open(os.path.join(HOME, 'altered.mp4'), 'wb') as f: f.write(b)
    p = soma('script', 'tests/export.js', '--args', f'out={D}/altered.mp4 dir={FRAMES}'); check(p.returncode == 1 and 'the edit list shows 1.5 s of 3 s' in p.stdout, 'tools: tests/export.js finds that the edit list leaves out half of the pictures')
    film('mute', '--audio', ''); p = soma('script', 'tests/sync.js', '--args', f'file={D}/mute.mp4 from=0 mix={D}/cut.wav'); check(p.returncode == 1 and 'there is no sound in this file' in p.stdout, 'tools: tests/sync.js refuses a film without sound when it is given a mix'); p = soma('script', 'tests/sync.js', '--args', f'file={FILM} from={A} mix={D}/cut.wav'); check(p.returncode == 0, 'tools: tests/sync.js: the good film passes')
if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8', errors='replace'); want = [x for x in ARGS if x not in ('--keep', '--mix')] or ['index', 'big', 'play', 'film', 'tools']; t0 = time.time(); make()
    for k in want: globals()['part_' + k]()
    if not bad and '--keep' not in sys.argv: [clean(n) for n in ('c', 'blind', 'mute', 'reel')]; shutil.rmtree(HOME, ignore_errors=True)      # after a fault everything stays, to look at it
    print(f'{"FAIL: " + "; ".join(bad) if bad else "PASS"} check {" ".join(want)} in {time.time() - t0:.0f} s'); sys.exit(1 if bad else 0)
