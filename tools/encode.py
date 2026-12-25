#!/usr/bin/env python3
"""Soma: one silent film out of the stored frames, made by ffmpeg. Python standard library only; ffmpeg is an outside program that is only called.
For what the encoder of the browser cannot do: 4K, and computers whose browser has no H.264 and no AAC. tools/soma.py film --encoder auto does all of it with one command; this file is its picture pass,
and works alone too. The sound comes in a second step without encoding a picture again (tools/add_sound.py), so a mix that is missing or wrong never costs the long picture pass.

  python tools/encode.py --selftest --size 3840x2160                      does everything work on this computer, in this size? Needs no film
  python tools/encode.py media-the-message --check                        read every stored frame of out/frames/media-the-message/ and change nothing
  python tools/encode.py media-the-message --out media/silent.mp4         check, encode, check again, measure: media/silent.mp4 and media/silent.json
  python tools/encode.py media-the-message --from 60 --to 64 --encoder libx264 --crf 19 --out out/try-19.mp4       a short piece, to choose the quality
  python tools/encode.py media-the-message --from 60 --to 64 --measure out/own.mp4               how near is any film made of these frames, for example one of our own encoder?
  python tools/encode.py media-the-message --follow --out media/silent.mp4                       begin while the frames are still being drawn or copied here
  python tools/encode.py media-4k --guess --qp 28                         how large will the whole film be? From the pieces that tools/soma.py film --out media/4k.mp4 --size 3840x2160 --guess 24 has drawn

ENCODERS. --encoder auto tries what this computer can really do, with a few test pictures in the size of the film that it decodes again and compares, and says what it takes and why.
  h264_nvenc   NVIDIA card, H.264 High, plays everywhere            fixed quality --qp (default 24 up to 1920x1080, as in the browser; 28 above)
  hevc_nvenc   NVIDIA card, HEVC, smaller files in 4K               fixed quality --qp. Key frames get 0.8 of it: that is how ffmpeg does it, and how it was measured
  libx264      the processor, H.264 High, slower                    fixed quality --crf (default 17)
auto takes hevc_nvenc, else h264_nvenc, else libx264 above 1920x1080, and h264_nvenc, else libx264 up to it. Always: 4:2:0 as stored, BT.709 in TV range, a key frame every two seconds, no B-frames,
level 4.2 (1080p60) or 5.2 (4K60) for H.264, 4.1 or 5.1 for HEVC, the index in front. HEVC is written as hvc1, because a Mac does not play hev1. Where ffmpeg is: --ffmpeg, or the variable SOMA_FFMPEG.
--bits 8 or 10: how finely the encoder counts. The stored pictures always have 8 bit. HEVC above 1920x1080 is made with 10 (Main 10), because with 8 calm skies got steps; everything else with 8.
Each level goes in as exactly 4 times itself, without dither. The test at the start proves that, and if 10 bit does not work on this computer, the film is made with 8 bit and one line says so. H.264 always has 8.

How it works: helper processes read one stored picture each, compare its checksum, unpack it and undo the row step. The pictures go into ONE ffmpeg process in their order, so it is one encode over
all pictures and nothing is joined. Only a few pictures are in memory at any time. ffmpeg writes to <out>.part. The file gets its real name after it has passed every check: the number of
pictures, size, rate, colour marks, a key frame every two seconds, no B-frames, and some pictures decoded again and compared with the stored ones: noise (PSNR: more is better, 100 = the same), light, colour, and
whether they are not nearer to the picture before or after their own.
After any stop, crash or full disk there is no file that looks finished.
<out>.json says what was made: pictures, size, fps, sha256 of the film, the ffmpeg command and version, and fingerprints of the frames that went in.

--follow waits for the next file in the order of the film and never skips or repeats a picture. A file counts when it is whole, checked, and made with the same settings and the code of today. It ends without a film when
the drawing stops, or when nothing new comes for --wait seconds. Which files went in is written down in out/frames/<film>.taken.
--delete-behind (off unless you say it) REMOVES each file of frames after its pictures are in the encoder, so a 4K film needs a few GB of disk instead of about 65. Only files of frames directly in out/frames/<film>/ are
ever removed. IF THE ENCODE FAILS LATER THESE PICTURES ARE GONE and have to be drawn again. A few pictures stay in .kept files for the last checks. Without --delete-behind stored frames are only read, never changed or deleted.
Test of all this: python tests/encode_test.py
"""
import _thread, argparse, array, collections, concurrent.futures, contextlib, functools, hashlib, json, math, multiprocessing, os, random, re, shlex, shutil, signal, struct, subprocess, sys, tempfile, threading, time, zlib
from operator import sub
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FORM = 'nv12-bt709-tv, minus the row above, deflate-raw / 2'      # the same words as in tools/soma.py and engine/export/film-export.js. unpack() below undoes exactly this form
LEVELS = dict(h264=[(1920 * 1088, 60, '4.2', 34816, 62.5), (3840 * 2176, 30, '5.1', 184320, 300), (3840 * 2176, 60, '5.2', 184320, 300)],      # pixels, fps, level, blocks a player keeps in memory, Mbit/s of High profile (H.264, table A-1)
              hevc=[(1920 * 1088, 60, '4.1', 0, 20), (3840 * 2176, 30, '5.0', 0, 25), (3840 * 2176, 60, '5.1', 0, 40)])      # Main tier (H.265, tables A.8 and A.9)
KIND = dict(h264_nvenc='h264', hevc_nvenc='hevc', libx264='h264', libx265='hevc'); PEAK = 1920 * 1088      # more pixels than this: 4K
PRESETS = dict(ultrafast=1, superfast=1, veryfast=1, faster=2, fast=2, medium=3, slow=5, slower=8, veryslow=16)      # and how many earlier pictures x264 looks at. NVENC has p1 (fast) to p7 (best)
MARKS = dict(color_range='tv', color_space='bt709', color_transfer='bt709', color_primaries='bt709', chroma_location='left')      # as ffprobe calls them
TAKEN, KEPT = 'soma-taken / 1', '.kept'
GOODBYE = 20      # seconds that ffmpeg gets to end when it takes no more pictures

class Stop(Exception):
    """The reason, in words for the person who started the command."""

# ---------------------------------------------------------------------------------------------------------------- the stored frames
def head(path):
    """(header, where the packed pictures begin, size of the file). The header stands first: 4 bytes length, JSON, SHA-256 of this JSON. The JSON holds the checksum of every picture, so this seal stands for the whole file."""
    with open(path, 'rb') as f:
        size = os.fstat(f.fileno()).st_size; n = struct.unpack('>I', f.read(4))[0]
        if not 0 < n <= min(size - 4, 1 << 24): raise ValueError('no header')
        b = f.read(n); h = json.loads(b)
        if isinstance(h, dict) and h.get('form') == FORM and f.read(32) != hashlib.sha256(b).digest(): raise ValueError('its seal is wrong')      # files of the old form have no seal: fault() says so
        return h, 4 + n + 32, size
def finger(h): return hashlib.sha256('\n'.join(h['sums']).encode()).hexdigest()[:20]      # a short number for the pictures of one file

def fault(name, h, at, size):
    """What is wrong with one file, seen from its header alone, or None."""
    whole = lambda x: type(x) is int and x >= 0
    if not isinstance(h, dict) or 'form' not in h: return 'is not a file of frames'
    if h['form'] != FORM: return f'has another form ({str(h["form"])[:60]}), so another version of the program wrote it. This one only knows "{FORM}". Draw it again with tools/soma.py film'
    if h.get('clip') is not None: return 'belongs to the reel of transitions, not to a film'
    fr, by, su = h.get('frames'), h.get('bytes'), h.get('sums')
    if not all(isinstance(x, list) and x for x in (fr, by, su)) or not len(fr) == len(by) == len(su) or not all(map(whole, fr + by)) or not all(isinstance(s, str) and len(s) == 32 for s in su): return 'is damaged at its beginning'
    if not all(whole(h.get(k)) and h[k] for k in ('W', 'H', 'fps')) or h['W'] % 4 or h['H'] % 2: return 'is damaged at its beginning'
    if fr != list(range(fr[0], fr[0] + len(fr))): return 'has a gap or a wrong order inside'
    if not (m := re.fullmatch(r'(\d+)-(\d+)\.frames', name)) or (int(m[1]), int(m[2])) != (fr[0], fr[-1] + 1): return f'has a name that does not fit: it holds pictures {fr[0]} to {fr[-1]}'
    if at + sum(by) != size: return f'is {"too short, maybe it was not copied to its end" if size < at + sum(by) else "too long"}'
    return None

def some(names, n=4): names = list(names); return ', '.join(names[:n]) + (f' and {len(names) - n} more' if len(names) > n else '')

def survey(folder, a=None, b=None, accept=()):
    """Look at the beginning of every file. a, b: seconds; without them the whole film as film/timing.json says. Returns (pictures in order, facts, problems, notes). A picture is (file, place, bytes, checksum, number)."""
    if not os.path.isdir(folder):
        home = os.path.join(ROOT, 'out', 'frames'); there = sorted(d for d in os.listdir(home) if os.path.isdir(os.path.join(home, d)) and d != 'code') if os.path.isdir(home) else []
        raise Stop(f'There is no folder {folder}. ' + (f'In out/frames/ there are: {", ".join(there)}' if there else 'out/frames/ holds no film. Draw it first with tools/soma.py film ... --keep-frames, or --part 1/1'))
    names = sorted(os.listdir(folder)); bad, notes, good = [], [], {}
    for n in names:
        if not n.endswith('.frames'): continue
        try: h, at, size = head(os.path.join(folder, n)); why = fault(n, h, at, size)
        except (OSError, ValueError, struct.error) as e: why = f'cannot be read ({e.strerror})' if isinstance(e, OSError) else 'is damaged at its beginning'
        if why: bad.append(f'{n} {why}')
        else: good[n] = (h, at)
    odd = [n for n in names if not n.endswith(('.frames', '.frames.json'))]
    if odd: notes.append(f'{len(odd)} other files lie in the folder and are not used: {some(odd)}')
    lost = [n for n in names if n.endswith('.frames.json') and n[:-5] not in names]
    if lost: notes.append(f'{len(lost)} .frames.json files have no .frames file beside them: {some(lost)}')
    if not good: raise Stop('\n'.join(bad + [f'No usable file of frames in {folder}']))
    kinds = collections.Counter((h['W'], h['H'], h['fps']) for h, _ in good.values()); W, H, fps = kind = kinds.most_common(1)[0][0]
    for n in [n for n, (h, _) in good.items() if (h['W'], h['H'], h['fps']) != kind]: h, _ = good.pop(n); bad.append(f'{n} belongs to another film: {h["W"]}x{h["H"]} at {h["fps"]} fps, most files are {W}x{H} at {fps}')

    said = a is not None or b is not None
    if b is None:
        try:
            with open(os.path.join(ROOT, 'film', 'timing.json'), encoding='utf8') as f: b = json.load(f)['duration']
        except (OSError, ValueError, KeyError): raise Stop('film/timing.json does not say how long the film is. Say it with --from and --to, in seconds') from None
    first, end = round((a or 0) * fps), round(b * fps)
    if not 0 <= first < end: raise Stop('--to must be later than --from')
    order = sorted((h['frames'][0], h['frames'][-1] + 1, n) for n, (h, _) in good.items()); used, at, who = [], first, None; clock = lambda f: f'{f / fps:.2f} s'
    gap = lambda x, z: bad.append(f'pictures {x} to {z - 1} are missing ({clock(x)} to {clock(z)})')
    for x, z, n in order:
        if z <= first or x >= end: continue
        used.append(n)
        if x > at: gap(at, x)
        if who and x < at: bad.append(f'pictures {x} to {min(at, z) - 1} are there twice: in {who} and in {n}')
        if z > at: at, who = z, n
    if at < end: gap(at, end); said or notes.append(f'the whole film is {b} s long. For a part of it say --from and --to')
    outside = [n for x, z, n in order if z <= first or x >= end]
    if outside: (notes if said else bad).append(f'{len(outside)} files hold pictures outside {clock(first)} to {clock(end)}: {some(outside)}')
    pics = [(os.path.join(folder, n), p, k, s, f) for n in used for h, at in [good[n]] for p, k, s, f in zip([at + q for q in run_up(h['bytes'])], h['bytes'], h['sums'], h['frames']) if first <= f < end]

    cards = collections.defaultdict(list)
    for n in used: cards[good[n][0].get('gpu') or 'not written down'].append(n)
    if len(cards) > 1: (notes if 'cards' in accept else bad).append('the frames come from different graphics cards, which round differently, so the picture could jump where they meet: ' + '; '.join(f'{len(v)} files from {c} (first {v[0]})' for c, v in cards.items()) + ('' if 'cards' in accept else '. Draw the smaller group again, or say --accept cards'))
    wants, code, alone = collections.defaultdict(list), collections.defaultdict(lambda: collections.defaultdict(list)), []
    for n in used:
        try:
            with open(os.path.join(folder, n + '.json'), encoding='utf8') as f: made = json.load(f)
            wants[json.dumps(made['want'], sort_keys=True)].append(n); [code[k][v].append(n) for k, v in made['files'].items()]
        except (OSError, ValueError, KeyError, TypeError, AttributeError): alone.append(n)
    if alone: notes.append(f'{len(alone)} files have no readable .frames.json beside them, so nobody can tell from which code and settings they were drawn: {some(alone)}')
    if len(wants) > 1: bad.append('the frames were drawn with different settings: ' + '; '.join(f'{len(v)} files with {k} (first {v[0]})' for k, v in wants.items()))
    mixed = {k: v for k, v in code.items() if len(v) > 1}
    if mixed: (notes if 'code' in accept else bad).append('the frames were drawn from different versions of ' + some(mixed) + ': ' + ' / '.join(f'{len(x)} files (first {x[0]})' for x in next(iter(mixed.values())).values()) + ('' if 'code' in accept else '. Run the drawing command again, it draws the outdated ones. Or say --accept code'))
    prints = {n: finger(good[n][0]) for n in used}; versions = {k: next(iter(v)) for k, v in code.items() if len(v) == 1}
    if (new := changed(versions)): notes.append(f'since the frames were drawn, {len(new)} files of the code changed: {some(new)}. Fine if you meant to encode the frames as they are')
    return pics, dict(W=W, H=H, fps=fps, first=first, files=len(used), bytes=sum(p[2] for p in pics), cards={c: len(v) for c, v in cards.items()}, want=json.loads(next(iter(wants))) if len(wants) == 1 else None,
                      code=hashlib.sha256(json.dumps(versions, sort_keys=True).encode()).hexdigest()[:20] if versions else None, versions=versions, prints=prints, all=hashlib.sha256('\n'.join(p[3] for p in pics).encode()).hexdigest(), pictures=len(pics)), bad, notes

def amount(n): return f'{n / 1e9:.2f} GB' if n >= 1e9 else f'{n / 1e6:.1f} MB'
def run_up(sizes):
    at = 0
    for n in sizes: yield at; at += n

def changed(versions):
    """Files of the code that are not what the frames were drawn from any more. tools/soma.py knows how it writes them down; if it cannot be asked, nothing is said."""
    try: sys.dont_write_bytecode = True; sys.path.insert(0, os.path.join(ROOT, 'tools')); from soma import sha; return [k for k, v in sorted(versions.items()) if sha(os.path.join(ROOT, k)) != v]
    except Exception: return []

@functools.lru_cache(4)
def masks(W): return int.from_bytes(b'\x7f' * W, 'little'), int.from_bytes(b'\x80' * W, 'little')

def packed(f, pic):
    """The packed bytes of one picture, after its checksum was right."""
    _, at, n, want, _ = pic; f.seek(at); b = f.read(n)
    if len(b) != n or hashlib.sha256(b).hexdigest()[:32] != want: raise ValueError('its checksum is wrong')
    return b

def inflate(b, size):
    z = zlib.decompressobj(-15); d = z.decompress(b, size + 1)
    if len(d) != size or not z.eof or z.unused_data: raise ValueError('it has the wrong length')
    return d

def unpack(pic, W, H):
    """One stored picture as NV12 bytes. In the luma part and in the chroma part every row was stored minus the row above, mod 256. A whole row is one big whole number here: adding the lower seven bits
    of every byte cannot run over into the next byte, and the top bit is put right with xor. So 1920 bytes are added at once, and the result is exact."""
    try:
        with open(pic[0], 'rb') as f: d = inflate(packed(f, pic), W * H * 3 // 2)
    except (OSError, ValueError, zlib.error) as e: raise Stop(f'{os.path.basename(pic[0])} is damaged at picture {pic[4]}: {e}. Draw this file again, then run this command again') from None
    low, top = masks(W); out = []; d = memoryview(d)
    for a, z in ((0, W * H), (W * H, W * H * 3 // 2)):
        row = int.from_bytes(d[a:a + W], 'little'); out.append(d[a:a + W])      # the first row is stored as it is
        for i in range(a + W, z, W): x = int.from_bytes(d[i:i + W], 'little'); row = ((x & low) + (row & low)) ^ ((x ^ row) & top); out.append(row.to_bytes(W, 'little'))
    return b''.join(out)

def fold(d, W, H):
    """The way back, only for the pictures of --selftest: every row minus the row above."""
    low, top = masks(W); out = []
    for a, z in ((0, W * H), (W * H, W * H * 3 // 2)):
        up = 0
        for i in range(a, z, W): x = int.from_bytes(d[i:i + W], 'little'); out.append((((x | top) - (up & low)) ^ (~(x ^ up) & top)).to_bytes(W, 'little')); up = x
    return b''.join(out)

def every(pics, W, H, say=print):
    """Read and unpack every picture once. Returns what is damaged. Reading, checksums and unpacking run outside Python's lock, so threads are enough here."""
    files = collections.defaultdict(list); [files[p[0]].append(p) for p in pics]; done, t0, last = 0, time.time(), time.time(); bad = []
    def one(group):
        wrong = []
        try:
            with open(group[0][0], 'rb') as f:
                for p in group:
                    try: inflate(packed(f, p), W * H * 3 // 2)
                    except (ValueError, zlib.error) as e: wrong.append((p[4], str(e)))
        except OSError as e: wrong.append((group[0][4], f'it cannot be read ({e.strerror})'))
        return group, wrong
    with concurrent.futures.ThreadPoolExecutor(os.cpu_count() or 4) as pool:
        for group, wrong in pool.map(one, files.values()):
            done += len(group)
            if wrong: bad.append(f'{os.path.basename(group[0][0])} is damaged at picture {wrong[0][0]}: {wrong[0][1]}' + (f' (and at {len(wrong) - 1} more)' if len(wrong) > 1 else ''))
            if time.time() - last > 20: last = time.time(); say(f'read {done}/{len(pics)}, {done / (last - t0):.0f} per second')
    return bad

# ---------------------------------------------------------------------------------------------------------------- helper processes and ffmpeg
def deaf():
    signal.signal(signal.SIGINT, signal.SIG_IGN)      # Ctrl+C is for the main process, it stops the helpers itself
    threading.Thread(target=lambda: (multiprocessing.parent_process().join(), os._exit(1)), daemon=True).start()      # and if somebody kills the main process, a helper would wait for its next picture for ever
def picture(pic, W, H): d = unpack(pic, W, H); return d, hashlib.sha256(d).digest()

def four(d):
    """4 times every level, as numbers of 16 bit: so a picture with 8 bit looks in 10 bit."""
    t = bytearray(2 * len(d)); t[::2], t[1::2] = d.translate(LOW), d.translate(HIGH); return array.array('H', bytes(t))
LOW, HIGH = bytes(v * 4 & 255 for v in range(256)), bytes(v * 4 >> 8 for v in range(256))
def apart(a, b):
    """{b - a: how often} for two rows of 16 bit numbers below 32768, exact. A piece of each row is one big whole number, and one subtraction does all its points. Every place gets 32896 more, so none borrows from the next, and where no
    distance in a piece is beyond -128 to 127, its upper byte is 128 everywhere: then the lower bytes are counted two at a time. That is as fast in 10 bit as point by point in 8 bit."""
    n, far = len(a), collections.Counter(); two, one = collections.Counter(), collections.Counter(); a, b = (memoryview(x).cast('B') for x in (a, b))
    for i in range(0, n, 16384):
        m = min(16384, n - i); d = (int.from_bytes(b[2 * i:2 * (i + m)], 'little') + int.from_bytes(b'\x80\x80' * m, 'little') - int.from_bytes(a[2 * i:2 * (i + m)], 'little')).to_bytes(2 * m, 'little')
        if m % 2 == 0 and d[1::2].count(128) == m: two.update(array.array('H', d[::2]))
        else: one.update(array.array('H', d))
    for v, k in two.items(): far[(v & 255) - 128] += k; far[(v >> 8) - 128] += k
    for v, k in one.items(): far[v - 32896] += k
    return far

def compare(pic, seen, W, H, near=(), bits=8):
    """One decoded picture (yuv420p, with 10 bit yuv420p10le) against the stored one (NV12): (number, squared error of luma, of chroma, largest error of a point, how many levels Y, U and V are too high on average,
    squared error of every 7th point of luma against the stored picture itself and against the ones in near: before and after it, None where there is none).
    All is counted in quarters of a level, the steps of 10 bit, and given back in levels of 8 bit. So the numbers of both kinds mean the same, and the limits in strange() hold for both."""
    whole = lambda p: drawn(p % ROUND, W, H) if isinstance(p, int) else unpack(p, W, H); each = 7 if isinstance(pic, int) else 1      # a number: a test picture of trial(). There every 7th point is enough
    own, px = whole(pic), W * H; out, mean, most = [], [], 0; seen = array.array('H', seen) if bits == 10 else seen; film = lambda a, z, k: seen[a:z:k] if bits == 10 else four(seen[a:z:k])
    for a, b in ((own[:px:each], film(0, px, each)), (own[px::2 * each], film(px, px * 5 // 4, each)), (own[px + 1::2 * each], film(px * 5 // 4, px * 3 // 2, each))):
        c = apart(four(a), b); out.append(sum(k * k * n for k, n in c.items()) / 16 * each); mean.append(sum(k * n for k, n in c.items()) / 4 / len(a)); most = max(most, max(map(abs, c)) / 4)
    few = film(0, px, 7); side = [sum(k * k * n for k, n in apart(four((own if p is pic else whole(p))[:px:7]), few).items()) / 16 if p is not None else None for p in (pic, *near)]
    return pic if isinstance(pic, int) else pic[4], out[0], out[1] + out[2], most, mean, side

@contextlib.contextmanager
def crew(n):
    """Helper processes. They are started fresh ("spawn"), never as copies of this process: a copy would also hold ffmpeg's input open, and ffmpeg would wait for its end for ever."""
    pool = concurrent.futures.ProcessPoolExecutor(n, mp_context=multiprocessing.get_context('spawn'), initializer=deaf)
    try: yield pool
    except concurrent.futures.process.BrokenProcessPool: raise Stop('a helper process ended without a word, maybe because the memory is full. Try fewer: --workers 2') from None
    finally: pool.shutdown(wait=True, cancel_futures=True)

def in_order(pool, work, jobs, ahead):
    """The results in the order of the jobs. Never more than `ahead` of them exist at the same time. A job that is None means: nothing more is there yet. Then everything that is ready goes out first."""
    line = collections.deque()
    try:
        for j in jobs:
            if j is None:
                while line: yield line.popleft().result()
                yield None; continue
            line.append(pool.submit(work, *j))
            if len(line) >= ahead: yield line.popleft().result()
        while line: yield line.popleft().result()
    finally: [x.cancel() for x in line]

def program(path): return [sys.executable, path] if path.endswith('.py') else [path]      # .py: the stand-in of tests/encode_test.py

class Child:
    """An ffmpeg process. Its messages are collected while it runs, so it never waits for a reader. If nothing moves for ten minutes it is stopped."""
    def __init__(self, cmd, limit=600, **pipes):
        try: self.p = subprocess.Popen(cmd, stderr=subprocess.PIPE, start_new_session=os.name != 'nt', **pipes)
        except OSError as e: raise Stop(f'{cmd[0]} cannot be started: {e.strerror}') from None
        self.said, self.moved, self.stuck, self.limit = collections.deque(maxlen=400), time.monotonic(), False, limit
        self.ear = threading.Thread(target=self.listen, daemon=True); self.ear.start(); threading.Thread(target=self.watch, daemon=True).start()
    def listen(self):
        for line in self.p.stderr: self.said.append(line.decode('utf8', 'replace').rstrip())
    def watch(self):
        while self.p.poll() is None:
            if time.monotonic() - self.moved > self.limit: self.stuck = True; self.p.kill()
            time.sleep(.5)
    def step(self): self.moved = time.monotonic()
    def end(self):
        self.step(); code = self.p.wait(); self.ear.join(10); return code
    def close(self):
        if self.p.poll() is None: self.p.kill()
        self.p.wait(); self.ear.join(10)
        for s in (self.p.stdin, self.p.stdout, self.p.stderr):
            with contextlib.suppress(OSError): s and s.close()
    def why(self):
        code, text = self.p.returncode, '\n'.join(self.said)
        if self.stuck: return f'ffmpeg did not move for {self.limit} s and was stopped'
        if re.search('No space left|File too large|Disk quota', text): return 'the disk is full. Make room, then run the same command again'
        return (f'ffmpeg was killed (signal {-code}), maybe because the memory is full' if code and code < 0 else f'ffmpeg ended with code {code}') + ('. Its last words:\n  ' + '\n  '.join(list(self.said)[-8:]) if self.said else '')

def tools(ffmpeg=None, ffprobe=None):
    """Find both programs and ask the first one what it can do. Before the first picture, not after the last."""
    ffmpeg = ffmpeg or os.environ.get('SOMA_FFMPEG') or 'ffmpeg'
    if os.path.isdir(ffmpeg): ffmpeg = os.path.join(ffmpeg, 'ffmpeg.exe' if os.name == 'nt' else 'ffmpeg')
    ff = shutil.which(ffmpeg) or (os.path.isfile(ffmpeg) and ffmpeg)
    if not ff: raise Stop(f'{ffmpeg} was not found. ffmpeg is a free program that does not belong to Soma. Say where it is with --ffmpeg or with the variable SOMA_FFMPEG. On a rented Linux computer: apt-get install -y ffmpeg')
    beside = os.path.join(os.path.dirname(ff), re.sub('ffmpeg', 'ffprobe', os.path.basename(ff))); fp = (shutil.which(ffprobe) or os.path.isfile(ffprobe) and ffprobe) if ffprobe else beside if os.path.isfile(beside) else shutil.which('ffprobe')
    if not fp: raise Stop('ffprobe was not found. It belongs to ffmpeg and checks the finished file. Say where it is with --ffprobe')
    v = ask(ff, '-version'); w = ask(fp, '-version')
    if v.returncode or w.returncode or not v.stdout.startswith('ffmpeg version'): raise Stop(f'{ff} or {fp} does not work: {(v.stderr + w.stderr)[-400:]}')
    has = [e for e in KIND if re.search(rf'^\s*V\S*\s+{e}\s', ask(ff, '-encoders').stdout, re.M)]
    if not has: raise Stop(f'{ff} was built without any encoder that can make this film ({", ".join(KIND)})')
    m = re.match(r'ffmpeg version n?(\d+)\.(\d+)', v.stdout); return dict(ffmpeg=ff, ffprobe=fp, version=v.stdout.splitlines()[0], encoders=has, old=bool(m) and (int(m[1]), int(m[2])) < (5, 1))
def ask(p, *w):
    try: return subprocess.run([*program(p), '-hide_banner', *w], stdin=subprocess.DEVNULL, capture_output=True, text=True, encoding='utf8', errors='replace', timeout=60)
    except (OSError, subprocess.SubprocessError) as e: raise Stop(f'{p} does not work: {e}') from None

def level(kind, W, H, fps):
    for px, f, name, blocks, mbit in LEVELS[kind]:
        if W * H <= px and fps <= f: return name, blocks, mbit
    raise Stop(f'no {"H.264" if kind == "h264" else "HEVC"} level for {W}x{H} at {fps} fps. The largest is 3840x2160 at 60')

def setting(a, enc, W, H):
    """(quality, preset) for this encoder: what was said, or the usual one."""
    card, big = enc.endswith('_nvenc'), W * H > PEAK; q = a.qp if card else a.crf
    if q is None: q = (28 if big else 24) if card else 17
    mine = [f'p{i}' for i in range(1, 8)] if card else list(PRESETS); preset = a.preset or ('p6' if card else 'medium' if big else 'slow')
    if preset not in mine:
        if a.encoder == enc: raise Stop(f'--preset {preset} does not belong to {enc}. It knows {", ".join(mine)}')
        preset = 'p6' if card else 'medium' if big else 'slow'
    return q, preset

def depth(a, enc, W, H):
    """8 or 10 bit for this encoder: what was said, or 10 for HEVC above 1920x1080 and 8 for everything else."""
    said = getattr(a, 'bits', None)
    if said == 10 and KIND[enc] == 'h264': raise Stop('H.264 is only made with 8 bit here, because hardly any player knows more. For 10 bit say --encoder hevc_nvenc (or libx265), or leave out --bits 10')
    return said or (10 if KIND[enc] == 'hevc' and W * H > PEAK else 8)

def recipe(ff, W, H, fps, out, enc, q, preset, extra=(), lossless=False, bits=8):
    """The whole ffmpeg command. The colour marks stand on both sides: before -i they say what comes in, behind it what is written into the film. The words for NVENC are the same in
    ffmpeg 6.1.1 (libavcodec/nvenc_h264.c and nvenc_hevc.c) and in 9.1 (its own help), and they were proved with 6.1.1 on rented cards. The profile is always said, because 6.1 would make H.264 "main" without it.
    10 bit: NVENC wants p010le (both versions list it), x265 yuv420p10le. The pictures come in with 8 bit all the same, and ffmpeg makes 4 times the level out of each: step() proves it."""
    marks = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-chroma_sample_location', 'left']; name, blocks, _ = level(KIND[enc], W, H, fps); gop = str(2 * fps); main = 'main10' if bits == 10 else 'main'
    if enc == 'libx264':
        refs = max(1, min(PRESETS[preset], blocks // (math.ceil(W / 16) * math.ceil(H / 16))))      # "slow" wants 5 earlier pictures, but at 1920x1080 level 4.2 allows 4
        how = ['-preset', preset, *(['-qp', '0'] if lossless else ['-crf', f'{q:g}', '-profile:v', 'high', '-level:v', name, '-refs', str(refs)]), '-keyint_min', gop, '-sc_threshold', '0']
    elif enc == 'libx265': how = ['-preset', preset, '-crf', f'{q:g}', '-profile:v', main, '-tag:v', 'hvc1', '-x265-params', f'keyint={gop}:min-keyint={gop}:scenecut=0:open-gop=0:bframes=0' + (':lossless=1' if lossless else '')]
    else: how = ['-preset', preset, '-tune', 'hq', '-rc', 'constqp', '-qp', f'{q:g}', *(['-profile:v', 'high', '-level:v', name] if enc == 'h264_nvenc' else ['-profile:v', main, '-tag:v', 'hvc1'])]      # HEVC: the card finds the level itself. It says 5.1 for 4K60 (measured), and judge() looks
    return [*program(ff), '-hide_banner', '-nostdin', '-nostats', '-loglevel', 'info', '-y', '-f', 'rawvideo', '-pixel_format', 'nv12', '-video_size', f'{W}x{H}', '-framerate', str(fps), *marks, '-i', 'pipe:0',
            '-map', '0:v:0', '-an', '-c:v', enc, *how, '-pix_fmt', deep(enc) if bits == 10 else 'yuv420p', '-bf', '0', '-g', gop, *marks, *extra, '-movflags', '+faststart', '-f', 'mp4', out]

def deep(enc): return 'p010le' if enc.endswith('_nvenc') else 'yuv420p10le'      # how each encoder takes 10 bit

def step(tool, enc, W, H):
    """Does this ffmpeg make exactly 4 times the level out of every level when it goes from 8 to 10 bit? One picture in the size of the film goes through the same words as in recipe() and comes back without an encoder. It has
    all 256 levels, in light and in colour, at every place of a row. None: yes. Else the reason."""
    ramp = bytes(range(256)) * (W // 256 + 2); d = b''.join(ramp[(k := y * 7 % 256):k + W] for y in range(H * 3 // 2)); px, form = W * H, deep(enc); cmd = recipe(tool['ffmpeg'], W, H, 60, 'pipe:1', enc, 20, 'p6', bits=10); i = cmd.index('-i') + 2; m = cmd.index('-color_range', i)
    r = subprocess.run([*cmd[:i], '-map', '0:v:0', '-pix_fmt', form, *cmd[m:m + 10], '-f', 'rawvideo', 'pipe:1'], input=d, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=120); want = bytearray(px * 3)
    if form == 'p010le': want[1::2] = d      # the 10 bit stand at the top of 16
    else: want = four(d[:px] + d[px::2] + d[px + 1::2]).tobytes()
    if r.returncode: return plain(r.stderr.decode('utf8', 'replace'))
    if r.stdout != want: return 'this ffmpeg changes the levels of the picture on the way from 8 to 10 bit'

def unknown(tool, enc, cmd):
    """What this ffmpeg does not know of our words for this encoder, or None. Only the encoder's own ones: -g, -bf, -pix_fmt are ffmpeg's own and as old as it is."""
    known, last, form = {}, None, cmd[cmd.index('-pix_fmt') + 1]
    for line in ask(tool['ffmpeg'], '-h', f'encoder={enc}').stdout.splitlines():
        if (m := re.match(r'\s+Supported pixel formats: (.+)', line)) and form not in m[1].split(): return f'this ffmpeg cannot give it pictures as {form}'
        if m := re.match(r'  -(\S+)\s', line): last = known.setdefault(m[1], set())
        elif last is not None and (m := re.match(r'     (\S+)\s.*E\.', line)): last.add(m[1])
    words = cmd[cmd.index('-c:v') + 2:]; mine = dict(zip(words[::2], words[1::2]))
    for k in ('-preset', '-tune', '-rc', '-qp', '-crf', '-profile:v', '-level:v', '-x265-params'):
        if k not in mine: continue
        values = known.get(k[1:].split(':')[0])
        if values is None: return f'this ffmpeg has no option {k} for it, so it is too old or built in another way'
        if values and mine[k] not in values and not re.fullmatch(r'[\d.]+', mine[k]): return f'this ffmpeg does not know {k} {mine[k]} for it, only {some(sorted(values), 12)}'

def plain(text):
    """The reason why an encoder did not start, for people. NVIDIA's and ffmpeg's own words are in lines that all look the same."""
    if m := re.search(r'Required: ([\d.]+) Found: ([\d.]+)', text): n = re.search(r'driver for nvenc is ([\d.]+)', text); return f'the NVIDIA driver of this computer is too old for this ffmpeg. It has version {m[2]} of the encoder interface, this ffmpeg wants {m[1]}' + (f', so driver {n[1]} or newer' if n else '')
    if re.search(r'Cannot load (nvcuda|libcuda|nvEncodeAPI|libnvidia-encode)', text): return 'this computer has no NVIDIA driver with an encoder (on a rented computer: NVIDIA_DRIVER_CAPABILITIES=all)'
    if re.search(r'10 bit encode not supported', text): return 'the NVIDIA card here cannot encode with 10 bit'
    if re.search(r'No capable devices found|No NVENC capable|unsupported device|CUDA_ERROR_NO_DEVICE|no CUDA-capable', text): return 'no NVIDIA card here can encode this kind of film in this size'
    if re.search(r'out of memory|incompatible client key|too many|OpenEncodeSessionEx failed', text): return 'the NVIDIA card gives no encoder now: too many are at work, or its memory is full'
    lines = [x for x in text.splitlines() if re.search('error|invalid|unrecognized|not found|unable|fail|not support', x, re.I)] or text.splitlines(); return 'it did not start: ' + re.sub(r'\[[^\]]* @ \w+\] ?', '', ' / '.join(lines[:3]))[:300]

def trial(tool, enc, a, W, H, fps, part, bits=None):
    """Can this computer really do it, with this many bits? Test pictures in the size of the film go through the very same command and the very same checks, and some of them are decoded again and compared. A graphics card gets so many that its second
    key frame is among them: what goes wrong there would else show only when the whole film is drawn. None: yes. Else the reason."""
    if enc not in tool['encoders']: return 'this ffmpeg was built without it'
    try: bits = bits or depth(a, enc, W, H); q, preset = setting(a, enc, W, H); cmd = recipe(tool['ffmpeg'], W, H, fps, part, enc, q, preset, a.extra, bits=bits)
    except Stop as e: return str(e)
    if why := unknown(tool, enc, cmd): return why
    n, ff = tested(enc, fps), None
    try:
        if bits == 10 and (why := step(tool, enc, W, H)): return why
        ff = Child(cmd, 120, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL)
        with contextlib.suppress(OSError):      # it has ended already: its words say why
            ready = [drawn(f, W, H) for f in range(min(n, ROUND))]
            for f in range(n): ff.p.stdin.write(ready[f % ROUND]); ff.step()
            ff.p.stdin.close()
        code = ff.end()
        if ff.stuck: return 'it did not finish its test pictures: nothing moved for two minutes'
        if code or not os.path.isfile(part): return plain('\n'.join(ff.said))
        if bad := judge(look(part, tool), n, W, H, fps, enc, bits): return 'its test film is not as it must be: ' + '; '.join(bad)
        with concurrent.futures.ThreadPoolExecutor(1) as pool: why = strange(quality(part, tool, range(n), n, W, H, pool, 1, sorted({n // 2, n - 2, n - 1}), bits))
        return why and 'its test film is not as it must be: ' + why.replace('the stored one', 'the test picture')
    except subprocess.TimeoutExpired: return 'one picture did not get from 8 to 10 bit within two minutes'
    except (OSError, Stop) as e: return str(e)
    finally: ff and ff.close(); remove(part)
ROUND = 8      # the test pictures of trial() come again after so many: in 4K drawing one takes as long as encoding several
def tested(enc, fps): return 2 * fps + 2 if enc.endswith('_nvenc') else 3      # how many test pictures

def choose(tool, a, W, H, fps, near, say=print):
    """The encoder: the one that was asked for, or with auto the first that works here. Says which, and why not the ones before it. a.bits then says with how many bits it really works here."""
    order = [a.encoder] if a.encoder != 'auto' else ['hevc_nvenc', 'h264_nvenc', 'libx264'] if W * H > PEAK else ['h264_nvenc', 'libx264']; no = []
    for enc in order:
        why = trial(tool, enc, a, W, H, fps, near + '.try.mp4'); bits = 8 if KIND[enc] == 'h264' else depth(a, enc, W, H)
        if why and bits == 10 and trial(tool, enc, a, W, H, fps, near + '.try.mp4', 8) is None: say(f'[warn] 10 bit does not work here: {why}. The film is made with 8 bit instead, so calm skies may show faint steps'); why, bits = None, 8
        if why is None: a.bits = bits; say(f'encoder: {enc}' + (f' with {bits} bit' if KIND[enc] == 'hevc' else '') + (f', because it is the first of {", ".join(order)} that works here' if a.encoder == 'auto' else '') + f'. {tested(enc, fps)} test pictures of {W}x{H} were right, also when they were decoded again'); return enc
        no.append(f'{enc}: {why}'); a.encoder == 'auto' and say(f'encoder: not {no[-1]}')
    raise Stop('ffmpeg cannot make this film here. ' + '. '.join(no) + ('' if a.encoder == 'auto' else '. --encoder auto takes what works' + (', but only if --bits 10 is left out too' if getattr(a, 'bits', None) == 10 else '')))

def encode(pics, facts, cmd, part, pool, workers, kill_at=None, say=print, fed=None):
    """All pictures into one ffmpeg process. Returns what is known about the run. After any trouble the unfinished file is gone. pics may still grow while we work (--follow): None means "nothing new yet". fed(n): n pictures are in.
    A 4K picture is 12.4 MB, so there are never more than workers + 4 of them in memory. kill_at is for --selftest."""
    W, H, n = facts['W'], facts['H'], facts['pictures']; raw, t0, last, i = hashlib.sha256(), time.time(), time.time(), 0; ok = False; ff = Child(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL); enc = cmd[cmd.index('-c:v') + 1]
    def broken():      # the pipe is broken: ffmpeg is gone, or at least it takes no more pictures
        try: ff.p.wait(GOODBYE); why = ff.why()
        except subprocess.TimeoutExpired: ff.p.kill(); ff.p.wait(); why = 'ffmpeg took no more pictures and did not end either, so it was stopped' + ('. Its last words:\n  ' + '\n  '.join(list(ff.said)[-8:]) if ff.said else '')
        ff.ear.join(10); return Stop(f'stopped at picture {i} of {n}: {why}')
    try:
        with contextlib.closing(in_order(pool, picture, (p and (p, W, H) for p in pics), workers + 4)) as ready:
            for got in ready:
                if got is None:      # ffmpeg waits with us, that is no reason to stop it
                    ff.step()
                    if ff.p.poll() is not None: raise broken()
                    continue
                data, own = got
                if i == kill_at: ff.p.kill()
                try: ff.p.stdin.write(data); ff.p.stdin.flush()
                except OSError: raise broken() from None
                raw.update(own); ff.step(); i += 1; now = time.time(); fed and fed(i)
                if now - last > 20: last = now; r = i / (now - t0); say(f'encoded {i}/{n}, {r:.1f} per second, about {(n - i) / r / 60:.1f} min to go')
        if i != n: raise Stop(f'only {i} of {n} pictures came')
        try: ff.p.stdin.close()
        except OSError: pass
        if ff.end(): raise Stop(ff.why())
        if not os.path.isfile(part): raise Stop('ffmpeg ended without an error, but there is no file')
        ok = True; return dict(seconds=round(time.time() - t0, 1), perSecond=round(n / max(.001, time.time() - t0), 1), raw=raw.hexdigest(), said=[re.sub(r'^\[\w+ @ \w+\] ', '', x) for x in ff.said if enc in x or 'x265 [' in x][-20:])
    finally:
        ff.close()
        if not ok: remove(part)

def remove(path):
    """Only for files that this command has just made itself."""
    for _ in range(20):
        try: os.remove(path); return
        except FileNotFoundError: return
        except PermissionError: time.sleep(.25)      # Windows: something still looks at it

# ---------------------------------------------------------------------------------------------------------------- the finished file
def look(path, tool):
    """What ffprobe says about the file, and the order of its boxes, read here."""
    def ask(*w):
        try: r = subprocess.run([*program(tool['ffprobe']), '-v', 'error', '-of', 'json', *w, path], stdin=subprocess.DEVNULL, capture_output=True, timeout=900)
        except subprocess.SubprocessError as e: raise Stop(f'ffprobe gave no answer: {e}') from None
        if r.returncode or r.stderr.strip(): raise Stop(f'ffprobe finds a fault in the file: {r.stderr.decode("utf8", "replace").strip()[-500:] or r.returncode}')
        return json.loads(r.stdout)
    streams = ask('-show_streams')['streams']; v = next((s for s in streams if s.get('codec_type') == 'video'), None)
    if not v: raise Stop('there is no picture in the file')
    P = ask('-select_streams', 'v:0', '-show_entries', 'packet=pts,dts,size,flags')['packets']; size, at, boxes, sei = os.path.getsize(path), 0, [], None
    with open(path, 'rb') as f:
        while at + 8 <= size:
            f.seek(at); b = f.read(16); n, kind = struct.unpack('>I4s', b[:8]); n = struct.unpack('>Q', b[8:])[0] if n == 1 and len(b) == 16 else n or size - at; boxes.append(kind.decode('latin1')); at += n
            if n < 8: break
            if kind == b'mdat' and not sei: f.seek(at - n); m = re.search(rb'x264 - core [ -~]+', f.read(min(n, 1 << 20))); sei = m[0].decode() if m else None      # x264 writes its settings into the first picture
    pts, S = [p.get('pts') for p in P], [int(p.get('size', 0)) for p in P]; num, den = map(int, (v.get('avg_frame_rate') or '0/1').split('/')); fps = num / den if den else 0; sec = max(1, round(fps)); run = most = sum(S[:sec])
    for i in range(sec, len(S)): run += S[i] - S[i - sec]; most = max(most, run)
    return dict(sizes=S, streams=len(streams), pictures=len(P), codec=v.get('codec_name'), tag=v.get('codec_tag_string'), profile=v.get('profile'), level=v.get('level'), pix_fmt=v.get('pix_fmt'), bits=10 if v.get('pix_fmt') == 'yuv420p10le' else 8, width=v.get('width'), height=v.get('height'), rates=[v.get('r_frame_rate'), v.get('avg_frame_rate')], bFrames=v.get('has_b_frames'),
                marks={k: v.get(k) for k in MARKS}, keys=[i for i, p in enumerate(P) if 'K' in p.get('flags', '')], even=pts == [i * (pts[1] - pts[0]) for i in range(len(pts))] if len(pts) > 1 and None not in pts else pts == [0], shownAsDecoded=all(p.get('pts') == p.get('dts') for p in P),
                boxes=boxes, whole=at == size, bytes=size, MBeach=round(sum(S) / max(1, len(S)) / 1e6, 4), Mbit=round(sum(S) * 8 * fps / max(1, len(S)) / 1e6, 1), worstSecondMbit=round(most * 8 / 1e6, 1), x264=sei)

def judge(x, n, W, H, fps, enc='libx264', bits=8):
    """Everything about the finished file that is not as the next step expects it."""
    bad = []; no = lambda ok, t: ok or bad.append(t); kind = KIND[enc]; name = level(kind, W, H, fps)[0]; own = round(float(name) * (30 if kind == 'hevc' else 10)); like = dict(h264=('h264', 'avc1', 'High', 'yuv420p'), hevc=('hevc', 'hvc1', 'Main 10', 'yuv420p10le') if bits == 10 else ('hevc', 'hvc1', 'Main', 'yuv420p'))[kind]
    no(x['streams'] == 1, f'{x["streams"]} tracks, should be the picture alone'); no(x['pictures'] == n, f'{x["pictures"]} pictures, should be {n}'); no((x['width'], x['height']) == (W, H), f'{x["width"]}x{x["height"]}, should be {W}x{H}')
    no((x['codec'], x['tag'], x['profile'], x['pix_fmt']) == like and (x['level'] == own if enc != 'hevc_nvenc' and enc != 'libx265' else 0 < x['level'] <= own), f'{x["codec"]} {x["tag"]} {x["profile"]} {x["level"]} {x["pix_fmt"]}, should be {" ".join(like)} level {name}')
    no(x['rates'] == [f'{fps}/1'] * 2 and x['even'], f'the pictures do not come evenly {fps} times a second ({x["rates"]})'); no(not x['bFrames'] and x['shownAsDecoded'], 'there are B-frames, or the pictures are not stored in the order they are shown')
    no(x['marks'] == MARKS, 'wrong colour marks: ' + ', '.join(f'{k} {v}' for k, v in x['marks'].items() if v != MARKS[k])); no(x['keys'] == list(range(0, n, 2 * fps)), f'key frames are not at every {2 * fps}th picture: {x["keys"][:6]}')
    no(x['whole'] and 'moov' in x['boxes'] and 'mdat' in x['boxes'] and x['boxes'].index('moov') < x['boxes'].index('mdat'), f'the file is not whole, or its index does not come first ({" ".join(x["boxes"])})')
    if x['x264']: no(' bframes=0 ' in x['x264'] + ' ' and f' keyint={2 * fps} ' in x['x264'] + ' ', 'x264 says it worked with other settings: ' + x['x264'][-300:])
    return bad

def dB(square, points): return round(min(100., 10 * math.log10(65025 * points / square)), 2) if square else 100.

def decoded(path, tool, picks, n, W, H, bits=8):
    """Decode the whole file with ffmpeg and hand out some of its pictures as yuv420p bytes (with 10 bit yuv420p10le, two bytes for each point), in order. The last one only comes if no picture before it was lost."""
    few = len(picks) <= 90; size = W * H * 3 // 2 * (1 + (bits == 10)); pass_ = ['-vsync', '0'] if tool['old'] else ['-fps_mode', 'passthrough']; choose = ['-vf', "select='" + '+'.join(f'eq(n,{i})' for i in picks) + "'"] if few else []      # ffmpeg 8 and 9 refuse a filter with more than 100 of these words
    ff = Child([*program(tool['ffmpeg']), '-hide_banner', '-nostdin', '-loglevel', 'error', '-i', path, '-map', '0:v:0', *choose, *pass_, '-f', 'rawvideo', '-pix_fmt', 'yuv420p10le' if bits == 10 else 'yuv420p', 'pipe:1'], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE); want = set(picks)
    try:
        for i in picks if few else range(n):
            b = ff.p.stdout.read(size); ff.step()
            if len(b) != size: ff.end(); raise Stop(f'the film cannot be decoded up to picture {i}: {ff.why()}')
            if i in want: yield b
        extra = ff.p.stdout.read(1)
        if ff.end() or ff.said or extra: raise Stop(f'decoding the film again went wrong: {"there are more pictures than planned" if extra else ff.why()}')
    finally: ff.close()

def spread(n, many): return sorted({0, n - 1, *(int((i + .5) * n / many) for i in range(many))}) if many < n else list(range(n))
def quality(path, tool, pics, n, W, H, pool, workers, picks, bits=8):
    """Some pictures of the film (picks: their places in it, first and last always among them), decoded again, against the stored ones and against their neighbours. pics: place -> stored picture.
    levels: how much too high Y, U and V are on average. nearer: how many dB the picture is nearer to its own stored one than to the one before and the one after it."""
    px = W * H; near = lambda i: tuple(pics[k] if 0 <= k < n else None for k in (i - 1, i + 1)); less = lambda own, x: None if x is None else round(dB(own, px / 7) - dB(x, px / 7), 2)
    with contextlib.closing(decoded(path, tool, picks, n, W, H, bits)) as film, contextlib.closing(in_order(pool, compare, ((pics[i], b, W, H, near(i), bits) for i, b in zip(picks, film, strict=True)), workers + 2)) as ready: rows = list(ready)
    each = [dict(picture=r[0], luma=dB(r[1], px), chroma=dB(r[2], px // 2), largestError=r[3], levels=[round(x, 2) for x in r[4]], nearer=[less(r[5][0], x) for x in r[5][1:]]) for r in rows]; low = lambda k: min(each, key=lambda r: r[k])
    return dict(pictures=len(rows), luma=dB(sum(r[1] for r in rows), px * len(rows)), chroma=dB(sum(r[2] for r in rows), px // 2 * len(rows)), worstLuma=[low('luma')['luma'], low('luma')['picture']], worstChroma=[low('chroma')['chroma'], low('chroma')['picture']], each=each)

def strange(q):
    """Why these cannot be the stored pictures, or None. The limits lie far away from every right film that was measured: three scenes of the real film, --qp 24 to 51, H.264 and HEVC. There no picture was more than 1.2 levels
    too light or dark on average, colour had 30 dB or more, and none was nearer to a neighbour than to its own one by more than 0.26 dB (in 2,460 pictures of all scenes with --qp 24 and 28: none at all). Exchanged, missing or half colours had 26 dB or less; a film that is one picture late is nearer to
    the neighbour in most places, by 1 dB in calm scenes and by 17 in lively ones."""
    E = q['each']; at = lambda r: f'picture {r["picture"]}'; middle = sorted(r['luma'] for r in E)[len(E) // 2]
    told = [(word, r, r['nearer'][k]) for k, word in enumerate(('before', 'after')) for r in E if r['luma'] < 48 and r['nearer'][k] is not None and abs(r['nearer'][k]) > .3]      # Where nothing moves, nobody can tell. From 48 dB on the error is less than one level: a right encoder may lag that much behind a slow light
    for word in ('before', 'after'):
        all_, off = [x for x in told if x[0] == word], [r for w, r, x in told if w == word and x < 0]
        if len(all_) > 2 and len(off) > len(all_) / 2: return f'the pictures are shifted: {len(off)} of {len(all_)} look more like the stored one {word} their own, first {at(off[0])}'
    for r in E:
        if r['luma'] < max(22, min(45, middle) - 15): return f'{at(r)} does not look like the stored one (luma {r["luma"]} dB, most others {middle}): wrong order, wrong colours or far too little quality'
        if r['chroma'] < 26 or max(map(abs, r['levels'][1:])) > 2: return f'{at(r)} does not have the colours of the stored one (chroma {r["chroma"]} dB, on average {r["levels"][1]:+} and {r["levels"][2]:+} levels off)'
        if abs(r['levels'][0]) > 2: return f'{at(r)} is {abs(r["levels"][0])} of 255 levels too {"light" if r["levels"][0] > 0 else "dark"} on average'
    for word, r, x in told:
        if x < -1.5: return f'{at(r)} looks more like the stored one {word} its own: a picture is missing or there twice'

def tell(x, q, fps, limit=None):
    when = lambda r: f'worst {r[0]} dB at picture {r[1]}, {r[1] / fps:.2f} s'
    out = [f'{x["pictures"]} pictures of {x["width"]}x{x["height"]}, {x["codec"]} {x["profile"]} {x["level"]}, {len(x["keys"])} key frames, {x["bytes"] / 1e6:.1f} MB: {x["MBeach"]} MB each, {x["Mbit"]} Mbit/s, at most {x["worstSecondMbit"]} in one second',
           f'quality of {q["pictures"]} pictures (PSNR, more is better): luma {q["luma"]} dB ({when(q["worstLuma"])}), chroma {q["chroma"]} dB ({when(q["worstChroma"])})']
    if limit and x['worstSecondMbit'] > limit: out.append(f'[warn] one second needs {x["worstSecondMbit"]} Mbit/s, the level of this film promises players at most {limit}. Computers and YouTube do not mind, an old television might stutter. A higher --qp or --crf makes it smaller')
    return out

# ---------------------------------------------------------------------------------------------------------------- --follow: encode while the pictures are still being drawn
def places(n, fps):
    """The pictures that the last check looks at: the same ones as in look() of engine/export/verify.js. Change both together, or --delete-behind keeps the wrong ones."""
    k = min(22, max(5, math.ceil(n / fps / 10))); return sorted({0, n - 1, *(i for i in (math.floor((j + .37) / k * n) for j in range(k)) if 0 < i < n - 1)})

def locked(path):
    """Does another process hold this lock file of tools/soma.py or of ours?"""
    if not os.path.isfile(path): return False
    try: f = grab(path)
    except OSError: return True
    f.close(); return False
def grab(path):
    f = open(path, 'a+')
    try:
        if os.name == 'nt': import msvcrt; f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else: import fcntl; fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError: f.close(); raise
    return f

def passed(folder, want=None):
    """The files of frames that an encoder has taken, as its list says: name -> facts. tools/soma.py counts them as there, so what --delete-behind has removed is not drawn a second time.
    Empty if the encoder stopped without a film. Then the pictures that it removed are gone and have to be drawn again."""
    try:
        with open(folder + '.taken', encoding='utf8') as f: rows = f.read().split('\n')
        rows = [json.loads(x) for x in rows[:-1]]      # what comes after the last line end is still being written
        if not rows or rows[0].get('form') != TAKEN or want is not None and rows[0]['want'] != want: return {}
        end = rows[-1].get('film')
        if end is None and not locked(folder + '.taken.lock'): return {}
        if end is not None and not (os.path.isfile(end['file']) and os.path.getsize(end['file']) == end['bytes']): return {}
        return {r['name']: r for r in rows if 'name' in r}
    except (OSError, ValueError, KeyError, TypeError, AttributeError): return {}

def own_input():
    """Our input for us alone. Every process that we start would else get it too, and on Windows it then stands still at its start for as long as a thread of ours waits for the next line (seen: helpers and drawing waited for each other for ever)."""
    fd, none = os.dup(0), os.open(os.devnull, os.O_RDONLY); os.dup2(none, 0); os.close(none); return os.fdopen(fd, encoding='utf8')
def told(stream):
    """tools/soma.py film --follow says on our input which files are finished and checked. Returns (its first line, where): where(first picture) is the name of the file, or None if it is not there yet."""
    top = json.loads(stream.readline() or '{}'); ready, state = {}, dict(open=True); over = Stop('the drawing stopped before the last picture, so there is no film')
    if 'want' not in top: raise over
    def ear():
        with contextlib.suppress(ValueError, OSError):
            for line in stream:
                j = json.loads(line)
                if 'stop' in j: _thread.interrupt_main(signal.SIGTERM); break      # as if somebody had pressed Ctrl+C here
                ready[j['a']] = j['name']
        state['open'] = False
    threading.Thread(target=ear, daemon=True).start()
    def all_there():
        at = top['first']
        while at in ready: at = int(re.split('[-.]', ready[at])[1])
        return at >= top['end']
    def where(at):
        gone = not state['open']      # first this, then the list: the last word may have come just now
        if gone and not all_there(): raise over      # at once, not after the files that are already there: maybe tools/soma.py was killed and is started again
        if at in ready: return ready[at]
    return top, where

def watched(folder, wait):
    """Without tools/soma.py on the other end: look into the folder. A file counts when tools/soma.py itself would use it: whole, every checksum right, made with the same settings and with the code of today."""
    sys.path.insert(0, os.path.join(ROOT, 'tools')); import soma as S; seen, state, name = {}, dict(drawn=False, why='', want=None, since=time.monotonic()), os.path.basename(folder); cold = os.path.join(ROOT, 'out', 'frames', 'code', name)
    def where(at, any_=False):
        busy = locked(folder + '.lock'); state['drawn'] |= busy; known = {}; src = cold if busy and os.path.isdir(cold) else ROOT      # while a film is drawn, its frozen copy of the code is what counts
        for n in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
            m = re.fullmatch(r'(\d+)-(\d+)\.frames', n)
            if not m or not any_ and int(m[1]) != at: continue
            path = os.path.join(folder, n)
            try: stamp = [(s.st_mtime_ns, s.st_size) for s in map(os.stat, (path, path + '.json'))]
            except OSError: state['why'] = f'{n} is without its .json'; continue
            if seen.get(n) == stamp + [busy]: continue
            try:
                with open(path + '.json', encoding='utf8') as f: want = json.load(f)['want']
            except (OSError, ValueError, KeyError): continue
            why = S.fault(path, state['want'] or want, dict(a=int(m[1]), b=int(m[2]), clip=None), src, known)
            if why: seen[n] = stamp + [busy]; state['why'] = f'{n} is {why}'; continue
            state.update(want=state['want'] or want, why='', since=time.monotonic()); return n
        if state['drawn'] and not busy: raise Stop('the drawing stopped before the last picture, so there is no film' + (f' ({state["why"]})' if state['why'] else ''))
        if time.monotonic() - state['since'] > wait: raise Stop(f'nothing new came for {wait:g} s, so there is no film' + (f'. The last thing seen: {state["why"]}' if state['why'] else '') + '. --wait says how long to wait')
    return where, state

class Row:
    """The pictures in their order, while the files arrive. It keeps the books: what went in, with fingerprints, in the note beside the film and in out/frames/<film>.taken; and with delete it removes what is safely in the encoder."""
    def __init__(self, folder, top, where, delete, out, say=print):
        W, H = map(int, top['want']['size'].split('x')); self.folder, self.where, self.delete, self.say, self.first, self.end = folder, where, delete, say, top['first'], top['end']; n = self.end - self.first; fps = top['want']['fps']
        if delete and (os.path.dirname(os.path.abspath(folder)) != os.path.join(ROOT, 'out', 'frames') or not os.path.basename(folder)): raise Stop('--delete-behind only removes frames that lie directly in out/frames/<film>/')
        self.keep = {self.first + k for i in places(n, fps) for k in (i - 1, i, i + 1) if 0 <= k < n} if delete else set(); self.line, self.store, self.sums = collections.deque(), {}, hashlib.sha256(); self.names = 0
        self.facts = dict(W=W, H=H, fps=fps, first=self.first, files=0, bytes=0, cards={}, want=top['want'], code=None, versions={}, prints={}, all=None, pictures=n)
        for k in range(20):
            try: self.lock = grab(folder + '.taken.lock'); break
            except OSError:      # tools/soma.py may be looking at it for a moment
                if k == 19: raise Stop('another encoder is taking these frames right now') from None
                time.sleep(.1)
        self.list = open(folder + '.taken', 'w', encoding='utf8'); self.write(dict(form=TAKEN, want=top['want'], first=self.first, end=self.end, out=out, removes=delete))
    def write(self, row): self.list.write(json.dumps(row) + '\n'); self.list.flush(); os.fsync(self.list.fileno())
    def pics(self):
        """Hands out picture after picture. None: the next file is not there yet."""
        at = self.first
        while at < self.end:
            n = self.where(at)
            if n is None: yield None; time.sleep(.1); continue
            path = os.path.join(self.folder, n)
            try:
                h, off, size = head(path); why = fault(n, h, off, size)
                with open(path + '.json', encoding='utf8') as f: made = json.load(f)
            except (OSError, ValueError, struct.error) as e: why = f'cannot be read ({e})'
            if not why and (h['frames'][0], h['W'], h['H'], h['fps']) != (at, *(self.facts[k] for k in ('W', 'H', 'fps'))): why = f'does not begin at picture {at}, or has another size'
            if why: raise Stop(f'{n} {why}')
            for k, v in (made.get('files') or {}).items():
                if self.facts['versions'].setdefault(k, v) != v: raise Stop(f'{n} was drawn from another version of {k} than the files before it')
            mine = [(path, p, k, x, f) for p, k, x, f in zip([off + q for q in run_up(h['bytes'])], h['bytes'], h['sums'], h['frames']) if f < self.end]; F = self.facts; card = h.get('gpu') or 'not written down'
            if card not in F['cards'] and F['cards']: self.say(f'[warn] {n} was drawn by another graphics card ({card}) than the files before it. Cards round differently: look at picture {at}')
            F['files'] += 1; F['bytes'] += sum(p[2] for p in mine); F['cards'][card] = F['cards'].get(card, 0) + 1; F['prints'][n] = finger(h); [self.sums.update((('\n' if p[4] != self.first else '') + p[3]).encode()) for p in mine]
            if not self.delete: self.store.update((p[4] - self.first, p) for p in mine)
            self.line.append((n, mine[-1][4] - self.first + 1, h, off, size, made)); yield from mine; at = mine[-1][4] + 1
        F['all'] = self.sums.hexdigest(); F['code'] = hashlib.sha256(json.dumps(F['versions'], sort_keys=True).encode()).hexdigest()[:20]
    def fed(self, n):
        """n pictures were handed over. A file is in when one more picture than it holds was: the pipe holds less than one picture, so ffmpeg has really read the last one of this file."""
        while self.line and self.line[0][1] < n: self.gone(*self.line.popleft())
    def gone(self, name, _, h, off, size, made):
        path = os.path.join(self.folder, name); mine = [(i, f) for i, f in enumerate(h['frames']) if f in self.keep]
        if mine:      # for the last checks: the same file with only a few pictures in it
            at = [off + q for q in run_up(h['bytes'])]
            with open(path, 'rb') as g: packs = [(g.seek(at[i]), g.read(h['bytes'][i]))[1] for i, _ in mine]
            few = dict(h, frames=[f for _, f in mine], bytes=[h['bytes'][i] for i, _ in mine], sums=[h['sums'][i] for i, _ in mine]); kept = path[:-len('.frames')] + KEPT; bind(kept, few, packs); _, off2, _ = head(kept)
            self.store.update((f - self.first, (kept, off2 + q, k, x, f)) for q, k, x, f in zip(run_up(few['bytes']), few['bytes'], few['sums'], few['frames']))
        self.write(dict(name=name, bytes=size, pictures=len(h['frames']), gpu=h.get('gpu'), seal=made.get('seal'), prints=finger(h)))      # written down first: if we stop between the two, nobody takes the file for a missing one
        if self.delete and re.fullmatch(r'\d+-\d+\.frames', name): [remove(path + end) for end in ('', '.json')]
        self.names += 1; self.say(f'@in {self.names}')
    def done(self, film): [self.gone(*x) for x in self.line]; self.line.clear(); self.write(dict(film=dict(file=os.path.abspath(film), bytes=os.path.getsize(film)))); self.close()
    def close(self): self.list.close(); self.lock.close()

class Far:
    """The other end of --follow: tools/soma.py film starts this file with it, says which frames are finished, and hears how it goes."""
    def __init__(self, folder, out, words, tag='[ffmpeg] ', ended=None):
        self.taken, self.moved, self.ok, self.ended, self.asked = 0, time.time(), None, ended, False
        self.p = subprocess.Popen([sys.executable, '-u', os.path.abspath(__file__), folder, '--told', '--out', out, *words], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding='utf8', errors='replace', cwd=ROOT); self.tag = tag
        self.ear = threading.Thread(target=self.listen, daemon=True); self.ear.start()
    def listen(self):
        for line in self.p.stdout:
            self.moved = time.time()
            if m := re.fullmatch(r'@in (\d+)\s*', line): self.taken = int(m[1])
            else: print(self.tag + line.rstrip(), flush=True)
        self.ok = self.p.wait() == 0
        if not self.ok and not self.asked and self.ended: self.ended()
    def tell(self, x):
        with contextlib.suppress(OSError, ValueError): self.p.stdin.write(json.dumps(x) + '\n'); self.p.stdin.flush()      # it is gone: listen() says so
    def ready(self, r): self.tell(dict(a=r['a'], name=r['name']))
    def finish(self):
        """Everything is told. Wait for the film. True if it is there. No join() here: on Windows it does not let Ctrl+C through, and with a time limit Python then takes the thread for ended."""
        while self.ok is None: time.sleep(.1)
        return self.ok
    def stop(self):
        """No film: it hears that, cleans up and goes. If it does not, it is ended."""
        self.asked = True; self.tell(dict(stop=True))
        with contextlib.suppress(OSError, ValueError): self.p.stdin.close()
        end = time.time() + 30
        while self.ok is None and time.time() < end + 10:
            if time.time() > end: self.p.kill()
            time.sleep(.05)

# ---------------------------------------------------------------------------------------------------------------- the sound
RATE, FRONT = '256k', 1024      # AAC of ffmpeg, and the silent samples that it puts in front (skipped by the edit list, as with every AAC film)
def sounded(tool, silent, wav, out, start, length, rate, channels=2):
    """The sound under the finished pictures: one AAC track from start to end, the pictures copied byte for byte (-c:v copy), whatever their codec. Exactly `length` samples from sample `start` of the mix. Without noise filling and
    without intensity stereo, so that the decoded sound is really the mix, point by point, and can be compared with it."""
    cut = f'atrim=start_sample={start}:end_sample={start + length},asetpts=N,apad=whole_len={length}' + (',pan=stereo|c0=c0|c1=c0' if channels == 1 else '')
    r = subprocess.run([*program(tool['ffmpeg']), '-hide_banner', '-nostdin', '-nostats', '-loglevel', 'warning', '-y', '-i', silent, '-i', wav, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-af', cut, '-c:a', 'aac', '-b:a', RATE, '-aac_pns', '0', '-aac_is', '0', '-ar', str(rate), '-movflags', '+faststart', '-f', 'mp4', out], stdin=subprocess.DEVNULL, capture_output=True, timeout=1800)
    if r.returncode or not os.path.isfile(out): remove(out); raise Stop('ffmpeg could not put the sound under the film: ' + r.stderr.decode('utf8', 'replace')[-500:])

def packets(path):
    """SHA-256 of every encoded picture of a film, in order: two films with the same list have the same pictures, byte for byte."""
    sys.path.insert(0, os.path.join(ROOT, 'tools')); from soma import index; t = next(t for t in index(path)['tracks'] if t['name'] == 'picture')
    with open(path, 'rb') as f: return [hashlib.sha256((f.seek(at), f.read(n))[1]).digest() for at, n in t['places']]

def heard(tool, film, wav, start, length, channels=2):
    """How near is the sound of the film to the mix? dB of what is left when the mix is taken away, against the mix itself. ffmpeg decodes, so this also works where no browser can."""
    def pcm(path, cut):
        r = subprocess.run([*program(tool['ffmpeg']), '-nostdin', '-loglevel', 'error', '-i', path, '-map', '0:a:0', *cut, '-ac', '2', '-f', 's16le', 'pipe:1'], stdin=subprocess.DEVNULL, capture_output=True, timeout=1800)
        if r.returncode: raise Stop('the sound cannot be decoded: ' + r.stderr.decode('utf8', 'replace')[-300:])
        a = array.array('h'); a.frombytes(r.stdout[:len(r.stdout) // 4 * 4]); return a
    own = pcm(film, []); mix = pcm(wav, ['-af', f'atrim=start_sample={start}:end_sample={start + length},asetpts=N,apad=whole_len={length}' + (',pan=stereo|c0=c0|c1=c0' if channels == 1 else '')]); n = len(mix)
    if len(own) < n: raise Stop(f'the sound of the film ends too early: {len(own) // 2} of {n // 2} samples')
    power = sum(x * x for x in mix); left = sum((x - y) ** 2 for x, y in zip(own, mix)); return dict(samples=n // 2, left=round(10 * math.log10((left + 1) / (power + 1)), 1))

# ---------------------------------------------------------------------------------------------------------------- the commands
def hold(folder):
    """tools/soma.py locks <folder>.lock while it draws or cleans up. Take the same lock, so the frames cannot vanish while we read. Nothing is written into it."""
    if not os.path.isfile(folder + '.lock'): return None
    try: return grab(folder + '.lock')
    except OSError: raise Stop('tools/soma.py is working on these frames right now. Wait until it has finished, or say --follow') from None

def space(n, W, H): return n * W * H * (.056 if W * H > PEAK else .1) / 1e9      # GB that a film may need at most. 4K: the busiest second that was measured (222 Mbit/s with --qp 24) takes .056 bytes for each point. 1080p: a change of scene took .077

def earlier(silent, want, first, n, enc, q, preset, same, bits=None):
    """The silent film of an earlier run, if it is whole and exactly the one that is asked for now: then only the steps after it have to run again. same(file, number): is this file of the code still the one that drew it?
    bits: a film with another depth does not count. None: any depth counts, because the encoder may have found out later than its caller that this computer cannot do 10."""
    try:
        with open(os.path.splitext(silent)[0] + '.json', encoding='utf8') as f: j = json.load(f)
        e, fr = j['encoder'], j['frames']
        if (j['form'], j['pictures'], j['firstPicture'], e['name'], e['quality'], e['preset'], fr['settings']) != ('soma-silent / 1', n, first, enc, q, preset, want) or bits and e.get('bits', 8) != bits or not fr['versions'] or not all(same(k, v) for k, v in fr['versions'].items()): return None
        with open(silent, 'rb') as f: return j if os.path.getsize(silent) == j['bytes'] and digest(f) == j['sha256'] else None
    except (OSError, ValueError, KeyError, TypeError): return None
def finished(silent, same):
    """What stands beside the silent film of an earlier run, if the film is there and was drawn from the code of today. With frames.removed it is all that is left of the drawing (--delete-behind), so no command may delete it unasked."""
    try:
        with open(os.path.splitext(silent)[0] + '.json', encoding='utf8') as f: j = json.load(f)
        return j if j['form'] == 'soma-silent / 1' and os.path.getsize(silent) == j['bytes'] and j['frames']['versions'] and all(same(k, v) for k, v in j['frames']['versions'].items()) else None
    except (OSError, ValueError, KeyError, TypeError, AttributeError): return None
def unlike(j, want, first, n, enc, q, preset, bits=8):
    """In which settings that silent film differs from what is asked for now. '' if in none."""
    was, now = ({**w, 'first picture': f, 'pictures': k, 'encoder': e, 'quality': x, 'preset': p, 'bits': b} for w, f, k, e, x, p, b in ((j['frames']['settings'], j['firstPicture'], j['pictures'], *(j['encoder'][k] for k in ('name', 'quality', 'preset')), j['encoder'].get('bits', 8)), (want, first, n, enc, q, preset, bits)))
    word = lambda v: f'{v:g}' if isinstance(v, float) else v; return ', '.join(f'{k} {word(was.get(k))} (now {word(now.get(k))})' for k in {**was, **now} if was.get(k) != now.get(k))
def forget(folder, silent): [remove(x) for x in (silent, os.path.splitext(silent)[0] + '.json', folder + '.taken', folder + '.taken.lock')]

def begin(folder, a, say=print):
    """--follow: the first line from tools/soma.py, or the first file that appears in the folder. Returns (settings, first and last picture, where the files are found)."""
    if a.told: return told(own_input())
    where, state = watched(folder, a.wait); say(f'waiting for the frames in {folder}')
    while where(0, True) is None: time.sleep(.3)
    fps = state['want']['fps']
    if a.b is None:
        with open(os.path.join(ROOT, 'film', 'timing.json'), encoding='utf8') as f: a.b = json.load(f)['duration']
    return dict(want=state['want'], first=round((a.a or 0) * fps), end=round(a.b * fps)), where

def make(folder, out, tool, a, say=print, prefix=(), kill_at=None):
    """The way from the stored frames to <out>.mp4 and <out>.json. Returns the content of the JSON file."""
    if not out.lower().endswith('.mp4'): raise Stop(f'--out must end with .mp4, not {out}')
    if os.path.dirname(os.path.abspath(out)) == os.path.abspath(folder): raise Stop('--out may not lie in the folder of the frames')
    follow = getattr(a, 'follow', False); lock = row = None; part, about = out + '.part', os.path.splitext(out)[0] + '.json'
    if follow: top, where = begin(folder, a, say); W, H = map(int, top['want']['size'].split('x')); fps, n = top['want']['fps'], top['end'] - top['first']
    else:
        lock = hold(folder); pics, facts, bad, notes = survey(folder, a.a, a.b, a.accept); [say(f'[note] {x}') for x in notes]
        if bad: raise Stop('\n'.join(['These frames cannot be encoded as they are. Nothing was changed.', *(f'  {x}' for x in bad)]))
        W, H, fps, n = facts['W'], facts['H'], facts['fps'], len(pics)
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    need, free = space(n, W, H) + .5, shutil.disk_usage(os.path.dirname(os.path.abspath(out))).free / 1e9
    if need > free: raise Stop(f'the disk is too full: the film may need {need:.1f} GB, {free:.1f} GB are free')
    enc = choose(tool, a, W, H, fps, out, say); bits = depth(a, enc, W, H); q, preset = setting(a, enc, W, H); name, _, mbit = level(KIND[enc], W, H, fps); cmd = [*prefix, *recipe(tool['ffmpeg'], W, H, fps, part, enc, q, preset, a.extra, bits=bits)]
    try:
        if follow: row = Row(folder, top, where, a.delete_behind, out, say if a.told else lambda t: t.startswith('@') or say(t)); facts, pics = row.facts, row.pics(); say(f'{n} pictures, {W}x{H}, {fps} fps, {n / fps:.2f} s, as they come' + (f'. Files of frames are REMOVED from {folder} when their pictures are in the encoder' if a.delete_behind else ''))
        else: say(f'{n} pictures from {facts["files"]} files, {W}x{H}, {fps} fps, {n / fps:.2f} s, stored {amount(facts["bytes"])}, drawn by {", ".join(facts["cards"])}')
        say(f'{tool["version"]}\n{shlex.join(cmd)}')
        with crew(a.workers) as pool:
            try: ran = encode(pics, facts, cmd, part, pool, a.workers, kill_at, say, row and row.fed)
            except Stop as e: raise Stop(f'{e}' + (f'\n{row.names} files of frames were already removed (--delete-behind). They have to be drawn again' if row and row.delete and row.names else '')) from None
            say(f'encoded {n} pictures in {ran["seconds"]} s, {ran["perSecond"]} per second. Now the checks')
            try:
                x = look(part, tool); bad = judge(x, n, W, H, fps, enc, bits)
                if bad: raise Stop(f'the finished file is wrong: {"; ".join(bad)}')
                if row and row.delete: [row.gone(*z) for z in row.line]; row.line.clear()
                have = row.store if row else pics; quality_ = quality(part, tool, have, n, W, H, pool, a.workers, places(n, fps) if row and row.delete else spread(n, a.pictures), bits); [say(t) for t in tell(x, quality_, fps, mbit)]
                if why := strange(quality_): raise Stop(f'the finished file is wrong: {why}')      # tools/render-there.py knows these words: another try would only make the same again
            except Stop as e: raise Stop(f'{e}\nThe file keeps the name {part}, so nobody takes it for the film') from None
            except KeyboardInterrupt: remove(part); raise
        with open(part, 'r+b') as f: sum_ = hashlib.file_digest(f, 'sha256').hexdigest() if sys.version_info >= (3, 11) else digest(f); os.fsync(f.fileno())
        note = dict(form='soma-silent / 1', file=os.path.basename(out), sha256=sum_, bytes=x['bytes'], pictures=n, width=W, height=H, size=f'{W}x{H}', fps=fps, seconds=round(n / fps, 6), firstPicture=facts['first'], codec=x['codec'], tag=x['tag'], keyEvery=2 * fps, bFrames=0,
                    encoder=dict(name=enc, quality=q, preset=preset, bits=bits, version=tool['version'], command=cmd, commandLine=shlex.join(cmd), x264=x['x264'], said=ran['said'], seconds=ran['seconds']),
                    frames=dict(form=FORM, folder=os.path.basename(os.path.normpath(folder)), files=facts['files'], bytes=facts['bytes'], cards=facts['cards'], settings=facts['want'], code=facts['code'], versions=facts['versions'], fingerprint=facts['all'], pixels=ran['raw'], removed=bool(row and row.delete), each=facts['prints'],
                                how='each: sha256 over the checksums ("sums") in the header of that file, one per line, first 20 digits. fingerprint: the same over all pictures that went in, all digits. pixels: sha256 over the sha256 (32 bytes) of every NV12 picture'),
                    check={k: v for k, v in x.items() if k not in ('keys', 'x264', 'sizes')} | dict(keyFrames=len(x['keys'])), quality=quality_, made=time.strftime('%Y-%m-%dT%H:%M:%S%z'))
        with open(about + '.part', 'w', encoding='utf8') as f: json.dump(note, f, indent=1); f.flush(); os.fsync(f.fileno())
        remove(about); os.replace(part, out); os.replace(about + '.part', about)      # the description comes last: where it stands, the film beside it is finished
        if row: row.done(out)
    finally:
        if row: row.close()
        if lock: lock.close()
    say(f'{out}: finished and checked. {os.path.basename(about)} says how it was made'); return note
def digest(f):
    h = hashlib.sha256(); f.seek(0)
    while b := f.read(1 << 22): h.update(b)
    return h.hexdigest()

def guess(folder, tool, a, say=print):
    """How large will the whole film be? Every file of frames in the folder is one short piece, encoded with the real settings. The first picture of a piece is a key frame, the others are not, and the film has one key frame
    every two seconds: so both kinds are counted for themselves and put together as in the film."""
    names = sorted(n for n in os.listdir(folder) if n.endswith('.frames')) if os.path.isdir(folder) else []; F = {}
    for n in names:
        h, at, size = head(os.path.join(folder, n)); why = fault(n, h, at, size)
        if why: raise Stop(f'{n} {why}')
        if len(h['frames']) > 1: F[n] = (h, at)
    if len(F) < 3 or len({(h['W'], h['H'], h['fps']) for h, _ in F.values()}) != 1: raise Stop(f'there must be at least three files of frames of one size in {folder}. Draw them first: python tools/soma.py film --out ... --size ... --encoder auto --guess 24')
    h = next(iter(F.values()))[0]; W, H, fps = h['W'], h['H'], h['fps']; b = a.b
    if b is None:
        with open(os.path.join(ROOT, 'film', 'timing.json'), encoding='utf8') as f: b = json.load(f)['duration']
    n = round(b * fps) - round((a.a or 0) * fps); home = os.path.join(ROOT, 'out'); part = os.path.join(home, f'guess-{os.getpid()}.mp4'); enc = choose(tool, a, W, H, fps, part, say); bits = depth(a, enc, W, H); q, preset = setting(a, enc, W, H); keys = math.ceil(n / (2 * fps)); used = sum(len(h['frames']) for h, _ in F.values()); out = []
    say(f'{len(F)} pieces, {used} pictures, {used / n * 100:.1f} % of {n}. {enc}, preset {preset}, {bits} bit')
    def one(name, v):
        h, at = F[name]; mine = f'{part[:-4]}-{name}.mp4'; pics = [(os.path.join(folder, name), at + p, k, x, f) for p, k, x, f in zip(run_up(h['bytes']), h['bytes'], h['sums'], h['frames'])]; encode(pics, dict(W=W, H=H, pictures=len(pics)), recipe(tool['ffmpeg'], W, H, fps, mine, enc, v, preset, a.extra, bits=bits), mine, pool, a.workers, say=lambda *_: None)
        try: s = look(mine, tool)['sizes']; return s[0], sum(s[1:]) / (len(s) - 1)
        finally: remove(mine)
    with crew(a.workers) as pool, concurrent.futures.ThreadPoolExecutor(4 if enc.endswith('_nvenc') else 1) as side:      # a graphics card needs longer to start its encoder than for 20 pictures, so four at a time
        for v in (q - 4, q, q + 4):
            t = time.time(); K, O = zip(*side.map(lambda n: one(n, v), F)); top = max((k + o * (fps - 1)) * 8 / 1e6 for k, o in zip(K, O))
            each = [keys * k + (n - keys) * o for k, o in zip(K, O)]; mid = sum(each) / len(each); off = 2 * math.sqrt(sum((x - mid) ** 2 for x in each) / (len(each) - 1) / len(each)); out.append(dict(quality=v, GB=round(mid / 1e9, 2), low=round(max(min(each), mid - off) / 1e9, 2), high=round((mid + off) / 1e9, 2), Mbit=round(mid * 8 / (n / fps) / 1e6, 1), busiestMbit=round(top)))
            r = out[-1]; say(f'quality {v}: the whole film about {r["GB"]} GB (probably between {r["low"]} and {r["high"]}), {r["Mbit"]} Mbit/s, busiest piece {r["busiestMbit"]} Mbit/s. Worked out from the pieces, {time.time() - t:.0f} s')
    return dict(encoder=enc, preset=preset, bits=bits, pieces=len(F), pictures=used, of=n, sizes=out)

def dry(folder, a, say=print):
    """Read everything, change nothing."""
    pics, facts, bad, notes = survey(folder, a.a, a.b, a.accept); W, H, fps = facts['W'], facts['H'], facts['fps']
    say(f'{len(pics)} pictures in {facts["files"]} files, {W}x{H}, {fps} fps, {amount(facts["bytes"])}, drawn by ' + ', '.join(f'{c} ({n} files)' for c, n in facts['cards'].items())); [say(f'[note] {x}') for x in notes]
    t = time.time(); bad += every(pics, W, H, say); say(f'read and unpacked every picture in {time.time() - t:.0f} s'); [say(f'[wrong] {x}') for x in bad]
    say(f'{len(bad)} problems. Nothing was changed' if bad else f'all {len(pics)} pictures are there, in order and undamaged. Fingerprint {facts["all"][:20]}'); return not bad

# ---------------------------------------------------------------------------------------------------------------- --selftest
@functools.lru_cache(1)
def cloth(W):
    """A long strip of soft waves with a little noise. Every row of every test picture is a piece of it, so a picture is made in a moment."""
    r = random.Random(5); return bytes(int(118 + 60 * math.sin(i / 97) + 25 * math.sin(i / 1013) + r.uniform(-4, 4)) for i in range(W * 12 + 20000))

def drawn(f, W, H):
    """Test picture number f: something that moves, and the number itself as 12 light or dark fields."""
    c, px = cloth(W), W * H; rows = [c[(k := (y * 7 + f * 6) % (W * 11)):k + W] for y in range(H)]; s = W // 16
    bits = b''.join(bytes([205 if f >> b & 1 else 45]) * s for b in range(12))
    for y in range(s): rows[y] = bits + rows[y][len(bits):]
    uv = bytearray(b''.join(c[(k := (y * 11 + f * 4 + 5000) % (W * 11)):k + W] for y in range(H // 2))); uv[1::2] = uv[1::2].translate(OTHER); return b''.join(rows) + uv
OTHER = bytes(255 - v for v in range(256))      # V is the opposite of U, so that nobody can exchange them unseen

def number(y, W, bits=8): s = W // 16; y = memoryview(y).cast('H') if bits == 10 else y; return sum((sum(y[(s // 2) * W + b * s + s // 4:(s // 2) * W + b * s + s // 4 + s // 2]) > (500 if bits == 10 else 125) * (s // 2)) << b for b in range(12))

def bind(path, h, packs):
    """Write a file of frames: header, its seal, the packed pictures. Returns the seal. The file appears under its name only when it is whole."""
    b = json.dumps(h, separators=(',', ':')).encode()
    with open(path + '.part', 'wb') as g:
        g.write(struct.pack('>I', len(b)) + b + hashlib.sha256(b).digest())
        for p in packs: g.write(p)
    os.replace(path + '.part', path); return hashlib.sha256(b).hexdigest()

def sew(path, a, b, W, H, card='selftest, no graphics card'):
    """A file of frames as engine/export/film-export.js writes it, with test pictures."""
    P = []
    for f in range(a, b): z = zlib.compressobj(1, zlib.DEFLATED, -15); P.append(z.compress(fold(drawn(f, W, H), W, H)) + z.flush())
    own = bind(path, dict(form=FORM, W=W, H=H, fps=60, clip=None, gpu=card, frames=list(range(a, b)), bytes=[len(p) for p in P], sums=[hashlib.sha256(p).hexdigest()[:32] for p in P]), P)
    with open(path + '.json.part', 'w', encoding='utf8') as g: json.dump(dict(want=dict(film='selftest', size=f'{W}x{H}', fps=60, samples=1, captions=False, form=FORM), files={}, seal=own), g)
    os.replace(path + '.json.part', path + '.json')

def selftest(tool, a, say=print):
    """The whole way with pictures of its own. Everything happens in a new folder in out/, which is deleted at the end."""
    m = re.fullmatch(r'(\d+)x(\d+)', a.size); W, H = map(int, m.groups()) if m else (0, 0); N, wrong, t0 = 250, [], time.time()
    if W < 192 or W % 4 or H % 2 or H < W // 8: raise Stop('--size is width x height, for example 1920x1080')
    def check(ok, what): say(('PASS ' if ok else 'FAIL ') + what); ok or wrong.append(what); return ok
    os.makedirs(os.path.join(ROOT, 'out'), exist_ok=True); home = tempfile.mkdtemp(prefix='encode-selftest-', dir=os.path.join(ROOT, 'out')); fr, out = os.path.join(home, 'frames'), os.path.join(home, 'silent.mp4'); os.mkdir(fr); quiet = lambda *_: None
    a = argparse.Namespace(**{**vars(a), 'a': 0, 'b': N / 60, 'accept': [], 'pictures': 24, 'follow': False, 'told': False, 'delete_behind': False})
    def refused(f): e = attempt(f); return str(e) if isinstance(e, Stop) else None
    try:
        say(f'{tool["version"]}\n{W}x{H}, {N} test pictures, {a.workers} helper processes')
        with crew(os.cpu_count() or 4) as pool: list(in_order(pool, sew, ((os.path.join(fr, f'{x:06d}-{min(N, x + 60):06d}.frames'), x, min(N, x + 60), W, H) for x in range(0, N, 60)), 99))
        check(dry(fr, a, quiet), f'the stored test pictures are whole and in order ({time.time() - t0:.0f} s)')
        one = os.path.join(fr, '000060-000120.frames')
        with open(one, 'r+b') as g: g.seek(-1000, 2); b = g.read(1); g.seek(-1000, 2); g.write(bytes([b[0] ^ 4]))
        check(not dry(fr, a, quiet), '--check finds one wrong bit'); why = refused(lambda: make(fr, out, tool, a, quiet)); check(bool(why) and 'checksum' in why and not leftovers(home), f'encoding stops there and leaves nothing behind: {str(why)[:120]}')
        with open(one, 'r+b') as g: g.seek(-1000, 2); g.write(b)

        t = time.time(); note = attempt(lambda: make(fr, out, tool, a, say)); good = isinstance(note, dict)
        if check(good, f'one encode, all checks passed ({time.time() - t:.0f} s)' if good else f'the encode: {note}'):
            bits = note['encoder']['bits']; nums = attempt(lambda: [number(b, W, bits) for b in decoded(out, tool, range(N), N, W, H, bits)]); check(nums == list(range(N)), f'every decoded picture carries its own number, 0 to {N - 1}' + (f': {nums}' if isinstance(nums, Stop) else ''))
            check(note['quality']['luma'] > 30, f'quality: luma {note["quality"]["luma"]} dB, chroma {note["quality"]["chroma"]} dB'); a.encoder = note['encoder']['name']; a.encoder != 'libx264' or check(bool(note['encoder']['x264']), f'x264 wrote its settings into the film: {str(note["encoder"]["x264"])[:60]}')
            os.remove(out); os.remove(out[:-4] + '.json')
        # Without loss: are the bytes that come out exactly the bytes that went in? Then neither the way in nor the way out touches a colour.
        pics, facts, _, _ = survey(fr, 0, 40 / 60); part = os.path.join(home, 'exact.mp4')
        def exact(enc='libx264', bits=8):
            with crew(a.workers) as pool: encode(pics, facts, recipe(tool['ffmpeg'], W, H, 60, part, enc, 0, 'ultrafast', lossless=True, bits=bits), part, pool, a.workers, say=quiet); return quality(part, tool, pics, len(pics), W, H, pool, a.workers, spread(len(pics), 999), bits)
        if 'libx264' in tool['encoders']: q = attempt(exact); check(isinstance(q, dict) and q['worstLuma'][0] == q['worstChroma'][0] == 100, 'without loss, 40 pictures come back byte for byte' if isinstance(q, dict) else f'without loss: {q}'); remove(part)
        if good and note['encoder']['bits'] == 10 and 'libx265' in tool['encoders']: q = attempt(lambda: exact('libx265', 10)); check(isinstance(q, dict) and q['worstLuma'][0] == q['worstChroma'][0] == 100, 'without loss in 10 bit, every level of 40 pictures comes back as exactly 4 times itself' if isinstance(q, dict) else f'without loss in 10 bit: {q}'); remove(part)
        why = refused(lambda: make(fr, out, tool, a, quiet, kill_at=100)); check(bool(why) and not leftovers(home), f'ffmpeg killed in the middle: a clean stop, nothing left behind: {str(why)[:100]}')
        if os.name != 'nt' and not tool['ffmpeg'].endswith('.py'):      # the system refuses to let the file grow beyond 200 kB: for ffmpeg the same as a full disk
            why = refused(lambda: make(fr, out, tool, a, quiet, prefix=['sh', '-c', 'trap "" XFSZ; ulimit -f 400; exec "$0" "$@"'])); check(bool(why) and not leftovers(home), f'no room to write: a clean stop, nothing left behind: {str(why)[:100]}')
    finally: shutil.rmtree(home, ignore_errors=True)
    say(f'{"everything works on this computer" if not wrong else str(len(wrong)) + " things are wrong"}, {time.time() - t0:.0f} s'); return not wrong

def attempt(f):
    try: return f()
    except Stop as e: return e
def leftovers(home): return [x for x in os.listdir(home) if x != 'frames']

def main():
    A = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); A.add_argument('film', nargs='?', help='the folder in out/frames/, or a path to it')
    A.add_argument('--check', action='store_true', help='read everything, change nothing'); A.add_argument('--selftest', action='store_true', help='try the whole way with small pictures of its own'); A.add_argument('--measure', metavar='FILE', help='only measure this film against the stored frames'); A.add_argument('--guess', action='store_true', help='how large will the whole film be? Encodes every file of frames in the folder as a sample, with three qualities')
    A.add_argument('--out', default='out/silent.mp4'); A.add_argument('--encoder', default='auto', choices=['auto', *KIND], help='default auto: the first that works here. See above'); A.add_argument('--qp', type=int, help='quality for NVENC: 20 = finer and larger, 32 = smaller. Default 24, above 1920x1080 28'); A.add_argument('--crf', type=float, help='quality for libx264: 14 = finer and larger, 20 = smaller. Default 17')
    A.add_argument('--preset', help='how much work for each picture. NVENC: p1 (fast) to p7 (best), default p6. libx264: ultrafast to veryslow, default slow, above 1920x1080 medium'); A.add_argument('--extra', default='', help='more words for ffmpeg, for example "-tune grain", or "-gpu 1" for the second NVIDIA card'); A.add_argument('--bits', type=int, choices=[8, 10], help='8 or 10 bit for each level. Default: 10 for HEVC above 1920x1080, else 8. H.264 always has 8. If this computer cannot do 10, it says so and takes 8')
    A.add_argument('--follow', action='store_true', help='begin now and wait for the frames that are still being drawn'); A.add_argument('--wait', type=float, default=600, help='--follow ends without a film when nothing new came for this many seconds. Default 600'); A.add_argument('--delete-behind', action='store_true', help='with --follow: REMOVE each file of frames when its pictures are in the encoder. If the encode fails later, these pictures are gone and have to be drawn again'); A.add_argument('--told', action='store_true', help=argparse.SUPPRESS)      # tools/soma.py is on the other end of our input
    A.add_argument('--from', dest='a', type=float, help='seconds, for a short piece'); A.add_argument('--to', dest='b', type=float); A.add_argument('--ffmpeg', help='the program, or its folder. Default: the variable SOMA_FFMPEG, else what the system finds'); A.add_argument('--ffprobe', help='default: beside ffmpeg'); A.add_argument('--pictures', type=int, default=48, help='how many pictures are decoded and compared')
    A.add_argument('--workers', type=int, default=max(2, min(6, (os.cpu_count() or 4) // 2)), help='helper processes that unpack'); A.add_argument('--accept', default='', help='"cards" and/or "code": go on although frames come from different graphics cards or versions of the code'); A.add_argument('--size', default='1920x1080', help='only for --selftest')
    a = A.parse_args(); sys.stdout.reconfigure(encoding='utf-8', errors='replace', line_buffering=True); a.accept = [x for x in re.split(r'[,\s]+', a.accept) if x]; a.extra = shlex.split(a.extra); a.follow = a.follow or a.told
    if set(a.accept) - {'cards', 'code'}: A.error('--accept knows cards and code')
    if a.qp is not None and not 1 <= a.qp <= 51 or a.crf is not None and not 1 <= a.crf <= 51 or min(a.pictures, a.workers) < 1: A.error('--qp and --crf go from 1 to 51, --pictures and --workers are 1 or more')
    if not a.selftest and not a.film: A.error('which film? Say the name of its folder in out/frames/, for example media-the-message')
    if a.delete_behind and not a.follow: A.error('--delete-behind belongs to --follow')
    if hasattr(signal, 'SIGTERM'): signal.signal(signal.SIGTERM, signal.default_int_handler)      # a polite "stop" from the system cleans up like Ctrl+C
    folder = a.film and os.path.normpath(os.path.join(ROOT, a.film) if re.search(r'[\\/]', a.film) else os.path.join(ROOT, 'out', 'frames', a.film)); out = os.path.join(ROOT, a.out)
    try:
        if a.selftest: ok = selftest(tools(a.ffmpeg, a.ffprobe), a)
        elif a.check: ok = dry(folder, a)
        elif a.guess: guess(folder, tools(a.ffmpeg, a.ffprobe), a); ok = True
        elif a.measure:
            tool, film = tools(a.ffmpeg, a.ffprobe), os.path.join(ROOT, a.measure); pics, facts, bad, notes = survey(folder, a.a, a.b, a.accept); x = look(film, tool) if os.path.isfile(film) else None
            if bad or not x: raise Stop('\n'.join(bad) or f'there is no {a.measure}')
            if x['pictures'] != len(pics) or (x['width'], x['height']) != (facts['W'], facts['H']): raise Stop(f'{a.measure} has {x["pictures"]} pictures of {x["width"]}x{x["height"]}, the frames are {len(pics)} of {facts["W"]}x{facts["H"]}. Say the same --from and --to as for the film')
            with crew(a.workers) as pool: [print(t) for t in tell(x, quality(film, tool, pics, len(pics), facts['W'], facts['H'], pool, a.workers, spread(len(pics), a.pictures), x['bits']), facts['fps'])]
            ok = True
        else: make(folder, out, tools(a.ffmpeg, a.ffprobe), a); ok = True
    except Stop as e: print(e); ok = False
    except KeyboardInterrupt: print('stopped. ' + ('There is no unfinished film. Frames that --delete-behind removed have to be drawn again' if a.delete_behind else 'The frames are as they were, and there is no unfinished film')); ok = False
    sys.exit(0 if ok else 1)

if __name__ == '__main__': main()
