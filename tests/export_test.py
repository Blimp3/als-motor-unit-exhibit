#!/usr/bin/env python3
"""Test of the film export, with small real renders. Python standard library only.

  python tests/export_test.py                  all parts, one browser at a time
  python tests/export_test.py a b              only some parts. b, c, d, e, g and k compare with the frames of part a, which is made if it is not there
  python tests/export_test.py e --together     two browsers at the same time. Without it the two workers take turns

  a  the finished film, decoded again, is the stored frames: right order, no shift, and not worse where one file or worker ends. Sound fits the picture. Files of 0.8 s, so that some key frames lie at an edge and some do not
  b  a render that was killed goes on: only the missing files are drawn, and all frames are the same
  c  a damaged file of frames, and one that lies beside the note of another file, are found and drawn again
  d  an encode that failed is repeated without drawing
  e  one worker and two workers store the same bytes
  f  the reel of transitions: clips, order, sound, and every picture is the one of the film apart from the slate
  h  a film with more encoded bytes than one part on the disk: the parts are put together without a fault
  i  a small file beside the film changes: during a render nothing changes, the next run draws again
  j  what must be refused before the first frame, what a browser is asked for, and frames that must not be deleted
  k  the film drawn in two parts, as on two computers, then encoded once: byte for byte the film of one computer
  r  both readers of the stored frames, the one in Python and the one of the encoder, accept and refuse the same files
  s  the sound mix is replaced while the film is drawn: the film has the sound from the start, and the new sound needs no new pictures
  w  captions need the word times of the voice: without them no film with captions, but a preview
  g  what must be refused: a gap, a wrong order, changed settings or colours in the encoder, a finished file that was altered, a full disk
What needs no browser is tested faster by python tests/soma_test.py
"""
import filecmp, hashlib, json, os, shutil, subprocess, sys, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); D = 'out/exporter/test'; HOME = os.path.join(ROOT, D); sys.stdout.reconfigure(encoding='utf-8', errors='replace')
SOMA = [sys.executable, os.path.join(ROOT, 'tools', 'soma.py')]; BASE = ['--film', 'tests/minifilm.js', '--size', '320x180', '--samples', '2', '--qp', '10', '--from', '1.5', '--to', '6.5', '--segment', '.8', '--audio', f'{D}/mix-test.wav', '--workers', '1']; bad = []
def check(ok, what): print(('PASS ' if ok else 'FAIL ') + what, flush=True); ok or bad.append(what); return ok
def frames(n): return os.path.join(ROOT, 'out', 'frames', f'{D}/{n}'.replace('/', '-'))
def stored(n): return sorted(f for f in os.listdir(frames(n)) if f.endswith('.frames')) if os.path.isdir(frames(n)) else []
def report(n):
    with open(os.path.join(HOME, n + '.mp4.report.json'), encoding='utf8') as f: return json.load(f)
def soma(*a, together=False, quiet=True):
    env = dict(os.environ) if together else dict(os.environ, SOMA_BROWSERS='1'); t = time.time(); p = subprocess.run(SOMA + list(a), cwd=ROOT, env=env, capture_output=True, text=True, encoding='utf8', errors='replace'); print(f'--- {" ".join(a[:1])} {a[-1]}: {time.time() - t:.0f} s, exit {p.returncode}', flush=True)
    if not quiet or p.returncode: print(p.stdout[-6000:], p.stderr[-2000:], flush=True)
    return p
def film(n, *more, keep=True, **k): return soma('film', *BASE, *(['--keep-frames'] if keep else []), *more, '--out', f'{D}/{n}.mp4', **k)
def clean(n):
    for p in (frames(n), os.path.join(ROOT, 'out', 'frames', 'code', os.path.basename(frames(n)))): shutil.rmtree(p, ignore_errors=True)
    if os.path.isfile(frames(n) + '.lock'): os.remove(frames(n) + '.lock')
def same(n): return stored(n) == stored('a') and all(filecmp.cmp(os.path.join(frames(n), f), os.path.join(frames('a'), f), shallow=False) for f in stored('a'))
def beep():
    """A mix with 50 ms of tone on every whole second, when the test film flashes, and a quiet hum all the time, which shows the soft edges where two clips of the reel meet."""
    path = os.path.join(HOME, 'mix-test.wav')
    if os.path.isfile(path): return
    import math, struct, wave; r = 48000
    with wave.open(path, 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(r); w.writeframes(b''.join(struct.pack('<h', int(1300 * math.sin(i * 2 * math.pi * 200 / r) + (20000 * math.sin(i * 2 * math.pi * 1000 / r) if i < 2400 else 0))) * 2 for i in range(r)) * 206)
def played(n, change, *more):
    """The film command after a small change to tools/soma.py in memory, to play a fault that is hard to get otherwise."""
    a = ['soma.py', 'film', *BASE, '--keep-frames', *more, '--out', f'{D}/{n}.mp4']; p = subprocess.run([sys.executable, '-c', f"import sys; sys.path.insert(0, 'tools'); import soma\n{change}\nsys.argv = {a!r}; soma.main()"], cwd=ROOT, capture_output=True, text=True, encoding='utf8', errors='replace'); print(p.stdout[-1500:], p.stderr[-1500:], flush=True); return p
def part_a():
    clean('a'); p = film('a'); r = report('a') if p.returncode == 0 else {}
    if not check(p.returncode == 0 and r['ok'] and r['check']['picture']['pictures'] == 300, 'a: the film was made in one pass and its file is right'): return
    check(r['encode']['encoders'] == 1 and r['encode']['configurations'] == 1 and r['check']['picture']['settingsInsideStream'] == 0, 'a: one encoder, one set of settings in the whole stream')
    check(soma('script', 'tests/export.js', '--args', f'out={D}/a.mp4 dir=out/frames/{D.replace("/", "-")}-a beep=1', quiet=False).returncode == 0, 'a: decoded pictures = stored frames')
def part_b():
    clean('b'); p = subprocess.Popen(SOMA + ['film', *BASE, '--keep-frames', '--out', f'{D}/b.mp4'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); end = time.time() + 90
    while len(stored('b')) < 3 and p.poll() is None and time.time() < end: time.sleep(.01)
    p.kill(); p.wait(); time.sleep(2); there = [f for f in stored('b') if os.path.isfile(os.path.join(frames('b'), f + '.json'))]; print(f'killed with {len(there)} finished files of {len(stored("a"))}')
    if not check(0 < len(there) < len(stored('a')), 'b: stopped in the middle'): return
    when = {f: os.path.getmtime(os.path.join(frames('b'), f)) for f in there}; p = film('b'); r = report('b')['drawing']
    check(p.returncode == 0 and set(r['drawnFiles']) == set(stored('a')) - set(there) and all(os.path.getmtime(os.path.join(frames('b'), f)) == t for f, t in when.items()), f'b: only the {len(r["drawnFiles"])} missing files were drawn'); check(same('b'), 'b: all frames are the same as without a stop')
    check(filecmp.cmp(os.path.join(HOME, 'a.mp4'), os.path.join(HOME, 'b.mp4'), shallow=False), 'b: the finished film is the same, byte for byte')
def part_c():
    copy('c'); mixed, f = stored('c')[0], stored('c')[2]; path = os.path.join(frames('c'), f); shutil.copyfile(os.path.join(frames('c'), stored('c')[1] + '.json'), os.path.join(frames('c'), mixed + '.json'))
    with open(path, 'r+b') as h: h.seek(os.path.getsize(path) * 2 // 3); b = h.read(1)[0]; h.seek(-1, 1); h.write(bytes([b ^ 4]))        # one single bit
    p = film('c'); r = report('c')['drawing']; check(p.returncode == 0 and r['drawnFiles'] == [mixed, f] and r['reasons'] == {'beside the note of another file': 1, 'damaged': 1}, f'c: one wrong bit in {f} and the wrong note beside {mixed} were found, only these files were drawn again'); check(same('c'), 'c: it is as before')
def part_d():
    copy('d'); fails = "real = soma.run; soma.run = lambda job, **k: job['mode'] != '%s' and real(job, **k)"
    n = len(stored('d')); p = played('d', fails % 'encode'); check(p.returncode == 1 and len(stored('d')) == n and not os.path.isfile(os.path.join(HOME, 'd.mp4')), 'd: the encode failed as planned, all frames are still there')
    p = film('d', keep=False); r = report('d')['drawing']; check(p.returncode == 0 and r['drawn'] == 0 and r['reused'] == 300 and filecmp.cmp(os.path.join(HOME, 'a.mp4'), os.path.join(HOME, 'd.mp4'), shallow=False), 'd: the next run drew nothing and finished the same film'); check(not os.path.isdir(frames('d')), 'd: without --keep-frames the stored frames are gone after the film passed its checks')
    p = played('d', fails % 'check'); check(p.returncode == 1 and report('d')['ok'] and os.path.isfile(os.path.join(HOME, 'd.mp4.failed.report.json')) and filecmp.cmp(os.path.join(HOME, 'a.mp4'), os.path.join(HOME, 'd.mp4'), shallow=False), 'd: a later try that fails leaves the finished film and its report as they were')
def part_e(together):
    clean('e'); p = film('e', '--workers', '2', '--restart', '2', together=together); r = report('e'); who = {x['worker'] for x in r['ranges']}
    check(p.returncode == 0 and who == {0, 1}, f'e: two workers, {"at the same time" if together else "in turns"}: ' + ', '.join(f'{x["range"][:6]} by {x["worker"]}' for x in r['ranges'])); check(same('e'), 'e: the same bytes as with one worker')
def part_f():
    for n in ('f', 'g'): clean(n)
    p = soma('film', *BASE[:8], '--audio', f'{D}/mix-test.wav', '--keep-frames', '--workers', '1', '--args', 'mode=transitions only=3,9', '--out', f'{D}/f.mp4', quiet=False)
    if not check(p.returncode == 0, 'f: the reel was made'): return
    with open(os.path.join(HOME, 'f.mp4.json'), encoding='utf8') as h: C = json.load(h)['clips']
    check([c['i'] for c in C] == [3, 9] and C[0]['reel'] == [0, 2] and C[1]['reel'] == [2, 4] and all(abs(c['film'][1] - c['film'][0] - 2) < .002 for c in C), 'f: clips 3 and 9, two seconds each, with their film seconds')
    a = f'{C[1]["film"][0]:.6f}'; soma('film', *BASE[:8], '--from', a, '--to', str(float(a) + 1), '--audio', '', '--keep-frames', '--workers', '1', '--out', f'{D}/g.mp4'); fr = f'out/frames/{D.replace("/", "-")}'
    check(soma('script', 'tests/export.js', '--args', f'reel={fr}-f dir={fr}-g', quiet=False).returncode == 0, 'f: the pictures are the ones of the film, apart from the slate'); check(soma('script', 'tests/export.js', '--args', f'out={D}/f.mp4 dir={fr}-f beep=1', quiet=False).returncode == 0, 'f: decoded reel = stored frames')
def part_i():
    clean('i'); near, main = os.path.join(HOME, 'near.js'), os.path.join(HOME, 'nearfilm.js'); a = ('--film', f'{D}/nearfilm.js', '--restart', '1', '--audio', '')      # a film with its own small file beside it, outside the folders that are copied before a render
    def colour(c):
        with open(near, 'w') as h: h.write(f'export const C = {c};')
    with open(main, 'w') as h: h.write("import { C } from './near.js'; export async function createFilm(E) { const gl = E.gl; return { renderAt() { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(...C, 1); gl.clear(gl.COLOR_BUFFER_BIT); } }; }")
    colour('[.8, .2, .1]'); p = subprocess.Popen(SOMA + ['film', *BASE, *a, '--keep-frames', '--out', f'{D}/i.mp4'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    while not stored('i') and p.poll() is None: time.sleep(.01)
    colour('[.1, .3, .9]'); p.wait(); sums = set()
    for f in stored('i'):
        with open(os.path.join(frames('i'), f), 'rb') as h: sums |= set(json.loads(h.read(int.from_bytes(h.read(4), 'big')))['sums'])
    check(p.returncode == 0 and len(sums) == 1, f'i: a file of the film was changed while it was drawn: {len(sums)} picture in the whole film'); p = film('i', *a); r = report('i')['drawing']; check(p.returncode == 0 and r['drawn'] == 300, f'i: the next run saw the change and drew {r["drawn"]} of 300 frames again')
def part_j():
    import wave
    for n in ('j', 'j-x'): clean(n)
    with wave.open(os.path.join(HOME, 'short.wav'), 'wb') as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(48000); w.writeframes(bytes(4 * 48000))
    with open(os.path.join(HOME, 'broken.wav'), 'wb') as h: h.write(b'this is not sound')
    for a, word in ((('--out', 'film/x.mp4'), '--out must be'), (('--out', '../x.mp4'), '--out must be'), (('--size', '322x180'), '--size is'), (('--restart', '0'), '1 or more'), (('--audio', f'{D}/short.wav'), 'would be silent'), (('--audio', f'{D}/broken.wav'), 'not a WAV')):
        p = soma('film', *BASE, '--out', f'{D}/j.mp4', *a); check(p.returncode == 1 and word in p.stdout and 'graphics card' not in p.stdout and not stored('j'), f'j: {" ".join(a)} is refused before the first frame')
    d = frames('j-x'); os.makedirs(d, exist_ok=True); fake = os.path.join(d, '999999-999999.frames')
    with open(d + '.lock', 'w') as h: h.write(f'{D}/j/x.mp4')
    with open(fake, 'wb') as h: h.write(b'x' * 1000)
    p = film('j-x', '--fresh'); check(p.returncode == 1 and 'use the same folder' in p.stdout and os.path.isfile(fake), 'j: a second film whose name gives the same folder is refused, the frames of the first one stay')
    with open(d + '.lock', 'w') as h: h.write(f'{D}/j-x.mp4')
    p = played('j-x', 'soma.MUCH = 0'); check(p.returncode == 1 and '--fresh' in p.stdout and os.path.isfile(fake), 'j: more frames for other settings than MUCH are not deleted without --fresh')      # MUCH is 1 GB. Nobody has to write that much for a test
    check(soma('script', 'tests/machine.js').returncode == 0, 'j: a sound encoder is asked for only if there is sound')
    for n in ('j', 'j-x'): clean(n)
def part_k():
    clean('k'); lost = os.path.join(HOME, 'k.mp4'); os.path.isfile(lost) and os.remove(lost)
    for a, word in ((('--part', '3/2'), 'one part of all'), (('--part', '1/2', '--fresh'), 'other parts'), (('--part', '1/2', '--args', 'mode=transitions'), 'belongs to the film')):
        p = soma('film', *(BASE[:8] if '--args' in a else BASE), '--out', f'{D}/k.mp4', *a); check(p.returncode == 1 and word in p.stdout and not stored('k'), f'k: {" ".join(a)} is refused')
    p = film('k', '--part', '1/2', '--audio', f'{D}/no-such-sound.wav'); first = stored('k'); when = {f: os.path.getmtime(os.path.join(frames('k'), f)) for f in first}; check(p.returncode == 0 and first == stored('a')[:3] and not os.path.isfile(lost), f'k: part 1 of 2 drew its {len(first)} files, needed no sound and encoded nothing')
    p = film('k', '--part', '2/2', '--audio', ''); check(p.returncode == 0 and stored('k') == stored('a') and all(os.path.getmtime(os.path.join(frames('k'), f)) == t for f, t in when.items()) and not os.path.isfile(lost), 'k: part 2 of 2 drew the rest and left the files of part 1 alone'); check(same('k'), 'k: the parts are the same bytes as from one computer')
    p = film('k'); d = report('k')['drawing'] if p.returncode == 0 else {}; check(p.returncode == 0 and d['drawn'] == 0 and len(d['cards']) == 1 and filecmp.cmp(os.path.join(HOME, 'a.mp4'), lost, shallow=False), 'k: one encode over both parts gives the same film, byte for byte')
    f = os.path.join(frames('k'), stored('k')[-1])
    with open(f, 'rb') as h: n = int.from_bytes(h.read(4), 'big'); head = json.loads(h.read(n)); h.read(32); rest = h.read()
    head['gpu'] = 'another card'; b = json.dumps(head).encode()
    with open(f, 'wb') as h: h.write(len(b).to_bytes(4, 'big') + b + hashlib.sha256(b).digest() + rest)
    with open(f + '.json', encoding='utf8') as h: note = json.load(h)
    with open(f + '.json', 'w', encoding='utf8') as h: json.dump(dict(note, seal=hashlib.sha256(b).hexdigest()), h)
    p = film('k'); check(p.returncode == 0 and 'different graphics cards' in p.stdout and report('k')['drawing']['cards'].get('another card') == 1, 'k: frames from two kinds of graphics card are used, and the command says so')
def part_r():
    sys.path[:0] = [os.path.join(ROOT, 'tools'), os.path.join(ROOT, 'tests')]; import soma as S, soma_test as T; want, r = T.Header.WANT, T.Header.R; d = f'{D}/readers'; os.makedirs(os.path.join(ROOT, d), exist_ok=True); good = T.frames_file(want, r); n = 4 + int.from_bytes(good[:4], 'big'); flip = lambda i, bit=1: good[:i] + bytes([good[i] ^ bit]) + good[i + 1:]
    files = [('the right file', good), ('a digit of W', good.replace(b'"W": 64', b'"W": 65', 1)), ('a digit of fps', good.replace(b'"fps": 60', b'"fps": 61', 1)), ('the length of the header', flip(3)), ('a letter of the header', flip(n // 2)), ('the seal', flip(n + 5)), ('a picture', flip(len(good) - 9)), ('the end is missing', good[:-1]), ('something behind it', good + b'x'), ('no seal, as in older files', T.frames_file(want, r, seal=False)), ('nothing', b'')]
    files += [('a whole header with ' + json.dumps(c), T.frames_file(want, r, c)) for c in (dict(W=68), dict(H=38), dict(W=36, H=64), dict(fps=61), dict(form='x'), dict(clip=dict(i=1)), dict(frames=[10, 11, 12, 14]), dict(frames=[10, 11, 12]), dict(sums=[]), dict(sums=['x'] * 4), dict(bytes=[-1] * 4), dict(bytes=[1]))]; files = [(what, b, r) for what, b in files] + T.odd_ones(want, r); cases, py = [], []
    for i, (_, b, r) in enumerate(files):
        name = f'{i:02d}.frames'; path = os.path.join(ROOT, d, name)
        with open(path, 'wb') as h: h.write(b)
        with open(path + '.json', 'wb') as h: h.write(T.beside(want, b))
        cases.append(dict(dir=d, range=dict(r, name=name), W=64, H=36, fps=60)); py.append(S.fault(path, want, r, ROOT, {}))
    with open(os.path.join(ROOT, d, 'list.json'), 'w') as h: json.dump(cases, h)
    p = soma('script', 'tests/readers.js', '--args', f'list={d}/list.json out={d}/said.json')
    if not check(p.returncode == 0, 'r: the encoder looked at every file'): return
    with open(os.path.join(ROOT, d, 'said.json'), encoding='utf8') as h: js = json.load(h)
    if not check(len(js) == len(py) == len(files), f'r: one answer for each of the {len(files)} files'): return
    for (what, *_), a, b in zip(files, py, js): check((not a) == (not b) == (what == files[0][0]), f'r: {what}: Python says {a or "fine"}, the encoder says {(b or "fine").split(". Run")[0]}')
    shutil.rmtree(os.path.join(ROOT, d))
def part_s():
    clean('s'); mix = os.path.join(HOME, 'mix-s.wav'); a = ('--from', '1.5', '--to', '3.5', '--audio', f'{D}/mix-s.wav'); shutil.copyfile(os.path.join(HOME, 'mix-test.wav'), mix)
    with open(mix, 'rb') as h: one = h.read()
    two = one[:44] + bytes(len(one) - 44); sha = lambda b: hashlib.sha256(b).hexdigest(); os.path.isfile(os.path.join(HOME, 's.mp4')) and os.remove(os.path.join(HOME, 's.mp4'))
    p = subprocess.Popen(SOMA + ['film', *BASE, *a, '--out', f'{D}/s.mp4'], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8')
    while not stored('s') and p.poll() is None: time.sleep(.01)
    with open(mix, 'r+b') as h: h.write(two)      # into the same file, as some sound programs do it: a hard link would change with it
    said = p.communicate()[0]
    def note():
        with open(os.path.join(HOME, 's.mp4.json'), encoding='utf8') as h: return json.load(h)['sound']['sha256']
    check(p.returncode == 0 and note() == sha(one) == report('s')['encode']['soundSha256'] and 'was made again' in said and len(stored('s')) > 0, 's: a mix that was replaced during the drawing: the film has the first one and says so, the frames are kept' + ('' if p.returncode == 0 else said[-1500:]))
    check(soma('script', 'tests/export.js', '--args', f'out={D}/s.mp4 dir=out/frames/{D.replace("/", "-")}-s beep=1').returncode == 0, 's: its beeps are the ones of the first mix'); p = film('s', *a, keep=False); check(p.returncode == 0 and report('s')['drawing']['drawn'] == 0 and note() == sha(two) and not stored('s'), 's: the next run took the new mix and drew nothing'); os.remove(mix)
def part_w():
    check(soma('script', 'tests/words.js').returncode == 0, 'w: previews go on and say so, a worker stops before it stores a picture')
    for what, change in (('missing', "os.remove(p); soma.COLD.add(os.path.join(dst, 'film/audio/voice.json'))"), ('cut short', "b = open(p, 'rb').read(); open(p, 'wb').write(b[:-40])"), ('without line n05', "j = json.load(open(p, encoding='utf8')); del j['lines'][4]; json.dump(j, open(p, 'w', encoding='utf8'))"), ('without the word And in line n20', "j = json.load(open(p, encoding='utf8')); j['lines'][19]['words'] = [w for w in j['lines'][19]['words'] if w['word'] != 'And']; json.dump(j, open(p, 'w', encoding='utf8'))")):
        clean('w'); p = played('w', f"import os, json; real = soma.freeze\ndef freeze(dst, extra=()):\n real(dst, extra); p = os.path.join(dst, 'film', 'audio', 'voice.json'); {change}\nsoma.freeze = freeze", '--film', 'film/film.js', '--from', '188', '--to', '188.1', '--audio', ''); check(p.returncode == 1 and 'voice.json' in p.stdout and '--no-captions' in p.stdout and not stored('w') and p.stdout.count('[fail]') == 1, f'w: voice.json {what}: no film with captions, and one browser is enough to say so')
    clean('w'); p = soma('film', '--film', 'film/film.js', '--from', '188', '--to', '188.1', '--size', '320x180', '--samples', '1', '--workers', '1', '--no-captions', '--audio=', '--out', f'{D}/w.mp4'); check(p.returncode == 0 and 'finished and checked' in p.stdout, 'w: --no-captions makes a film' + ('' if p.returncode == 0 else p.stdout[-1500:]))
    clean('w')
def part_h():
    clean('h'); p = film('h', '--size', '1280x720', '--qp', '1'); r = report('h'); n = r['encode'].get('partsOnDisk', 0); check(p.returncode == 0 and n > 1, f'h: {r["encode"].get("pictureMB")} MB of picture went to the disk in {n} parts')
    check(soma('script', 'tests/export.js', '--args', f'out={D}/h.mp4 dir=out/frames/{D.replace("/", "-")}-h beep=1', quiet=False).returncode == 0, 'h: decoded pictures = stored frames'); clean('h')
def part_g():
    check(soma('script', 'tests/export.js', '--args', f'refuse=1 dir=out/frames/{D.replace("/", "-")}-a', quiet=False).returncode == 0, 'g: the encoder refuses all of it')
    sys.path.insert(0, os.path.join(ROOT, 'tools')); import soma as S
    with open(os.path.join(HOME, 'a.mp4'), 'rb') as h: good = h.read()
    def says(b):
        path = os.path.join(HOME, 'altered.mp4')
        with open(path, 'wb') as h: h.write(b)
        try: return S.judge(S.inspect(path), 300, 60, 320, 180, True)
        except Exception as e: return [f"{type(e).__name__}: {e}"]
        finally: os.remove(path)
    def flip(at, v): b = bytearray(good); b[at] = v; return bytes(b)
    c, z, e = good.index(b'nclx') + 4, good.index(b'stsz'), good.index(b'stss'); check(says(good) == [], 'g: the untouched file is fine')
    n = good.index(b'avcC') + 4; k = int.from_bytes(good[n + 6:n + 8], 'big'); own = good[n + 8:n + 8 + k]; bits = ''.join(f'{x:08b}' for x in own); at = bits.index('1' + f'{5:03b}' + '0' + '1' + f'{1:08b}' * 3) + 6; two = bits[:at + 7] + '0' + bits[at + 8:]; two = two[:at + 6] + '1' + two[at + 7:]; other = good.replace(own, int(two, 2).to_bytes(k, 'big'), 1)
    for what, b, word in (('another matrix in the colour box', flip(c + 5, 6), 'colour box'), ('full range in the colour box', flip(c + 6, 128), 'colour box'), ('other colour numbers in the stream itself', other, 'colour in the stream'), ('the end cut off', good[:-100], 'broken'), ('one picture less in the index', flip(z + 15, good[z + 15] - 1), ''), ('a key frame in the wrong place', flip(e + 15, 90), 'key frames')):
        w = says(b); check(bool(w) and word in w[0], f'g: {what} is noticed: {w[0] if w else "nothing"}')
    need, free = S.room(12360, 12360, 1920 * 1080); print(f'the whole film at 1920x1080 is expected to need {need:.1f} GB, free now {free:.1f} GB')
    code = "import sys, shutil, collections; sys.path.insert(0, 'tools'); import soma; U = collections.namedtuple('U', 'total used free'); shutil.disk_usage = lambda p: U(1, 1, int(9e9)); sys.argv = ['soma.py', 'film', '--audio', '', '--film', 'tests/minifilm.js', '--out', '%s/full.mp4']; soma.main()" % D
    p = subprocess.run([sys.executable, '-c', code], cwd=ROOT, capture_output=True, text=True, encoding='utf8'); said = [x for x in p.stdout.splitlines() if 'too full' in x]; check(p.returncode == 1 and bool(said) and not stored('full'), 'g: with 9 GB free the whole film is not begun: ' + (said[0] if said else p.stdout[-500:] + p.stderr[-500:])); clean('full')
def copy(n): clean(n); shutil.copytree(frames('a'), frames(n)); [os.remove(p) for p in [os.path.join(HOME, n + '.mp4')] if os.path.isfile(p)]
if __name__ == '__main__':
    want = [x for x in sys.argv[1:] if not x.startswith('-')] or list('abcdefghijkrsw'); os.makedirs(HOME, exist_ok=True); beep(); t0 = time.time()
    if set(want) & set('bcdegk') and 'a' not in want and len(stored('a')) != 7: want.insert(0, 'a')
    for k in want: globals()['part_' + k](*(['--together' in sys.argv] if k == 'e' else []))
    if not bad: [clean(n) for n in 'abcdefghijksw']      # after a fault the frames stay, to look at them
    print(f'{"FAIL: " + "; ".join(bad) if bad else "PASS"} export {" ".join(want)} in {time.time() - t0:.0f} s'); sys.exit(1 if bad else 0)
