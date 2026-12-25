#!/usr/bin/env python3
"""Make the finished films on a rented Linux computer with one or more NVIDIA cards. Python 3.10 or newer, standard library only.

AT HOME, in the project folder, when the film is frozen:
  python tools/nine.py draw out/nine                   nine reference pictures, drawn by the card at home
  python tools/pack.py --there --nine out/nine         out/soma-there.zip
  Copy two files into an empty folder of the rented computer: out/soma-there.zip and tools/render-there.py

THERE, in that folder. Write cd on a line of its own: "cd x && ... &" leaves the shell where it was, and tail looks in the wrong folder:
  python3 -u render-there.py --try                                              first: everything once, small, with HEVC on the card. The check of the cards counts for the full run too
  setsid nohup python3 -u render-there.py > run.log 2>&1 < /dev/null &          goes on when the connection breaks
  tail -n 4 run.log                                                             how far is it, and is it on time?
  grep READY run.log                                                            what can be copied home already

It makes a folder soma-there/ beside itself and never writes, moves or deletes anything outside it (only apt-get installs what is missing: Chrome, ffmpeg, and gcc if there are several cards).
  soma-there/soma/      the code of the package, and the stored frames while they are needed
  soma-there/result/    the finished films, each with its .json, its report and its log; SHA256SUMS; nine/ with the pictures of the check, for people

What it does, in this order:
 1. Unpack, look whether the reference pictures belong to this code, install what is missing, count the cards. With several cards it builds tools/onecard.c, so that every browser draws on a card of its own.
 2. A short test of the encoder in the size of each film, and of the disk. With --try the 4K film too is made with hevc_nvenc, as the full one will be. If the card cannot do that, a [warn] says so and the small film takes what works.
 3. The check of the cards: every card draws the same nine pictures (one for each world of the film). nvidia-smi must show as many busy cards as there should be, the cards must give the same bytes, and the pictures must
    look like those from home (tools/nine.py says what counts as different). A card that fails is tried once more, and if it does not draw like the others it is left out of this run. The next run checks it again.
    If the pictures are wrong, no film is made: exit code 3. Is it a false alarm? Look at result/nine/nine-worlds.jpg. If a person finds the pictures right, the same command with --accept-pictures goes on.
    --start-early begins with the first film while this check still runs. If the check then finds anything wrong, the film is stopped and its frames are deleted.
 4. The films, one after the other: first 1920x1080 in H.264 for every player, then 3840x2160 in HEVC. Each one is drawn by all cards together and encoded once, at the same time, by tools/soma.py film.
    A film that fails is tried once more: the film command uses again what is still good. As soon as a film has passed every check, it lies in result/ and a line says READY <path> <bytes> <sha256>.
    If it fails twice, the next film is made all the same, and at the end the exit code is 6.
    A whole encode that the last checks refuse is kept as result/<film>.unchecked-silent.mp4, or with sound as result/<film>.unchecked.mp4. If its form or its pictures are wrong, it is not made again by itself: the same would come out.
Progress comes every 20 seconds. --minutes is the limit for the whole run (default 40): then it stops cleanly and says what is ready. A film that cannot be finished in the time that is left is not begun.
Both reckon with the drawing and with what comes after the last picture: the rest of the encoder, the last checks and the sound, about 6 minutes for the 4K film (not measured yet). This last part is NOT stopped by the limit,
because a stop would throw the finished encode away. It may go on for half as long again (4K: 9 minutes). If it still has not ended then, or if it is stopped by hand, the encode is kept as result/<film>.unchecked-silent.mp4.
After a stop, run the same command again: finished films, the check and good frames are used again.

The last line is ALL-DONE, or STOPPED: and the reason. Exit code: 0 all done, 1 trouble, 2 a word that it does not know, 3 the card draws wrong pictures, 4 the time is up, 5 stopped by hand, 6 a film failed twice and the others are ready. A line before the last one says what is ready and what is missing.

  --accept-pictures      a person has looked at nine-worlds.jpg: go on although the check says that the pictures are wrong. It still compares and says everything, and the log and state.json say that they were accepted
  --films 4k             only this film. guess: no film, but how large the 4K film will be, from 24 short pieces; the 4K film uses their frames again. For example --films 1080p,guess,4k
  --qp 1080p=24,4k=28    quality of each film (smaller = finer and larger). In the same way --encoder and --preset. One value alone is for all films
  --bits 4k=8            the 4K film with 8 bit instead of 10 (HEVC Main 10). The short test at the start finds out whether the card can do 10; if not, a line says so and the film gets 8. H.264 always has 8
  --try                  the whole way with small, short films of two seconds. Their names end with -try"""
import argparse, collections, copy, glob, hashlib, json, math, os, re, shutil, signal, subprocess, sys, threading, time, traceback, zipfile
if sys.version_info < (3, 10): sys.exit(f'Python 3.10 or newer is needed, and this is {sys.version.split()[0]}')
HERE, POSIX, LINUX = os.path.dirname(os.path.abspath(__file__)), os.name == 'posix', sys.platform.startswith('linux')      # LINUX: programs are installed, and Chrome is told how to reach the card
FILMS = {'1080p': '1920x1080', 'guess': '3840x2160', '4k': '3840x2160'}; SMALL = {'1080p': '640x360', 'guess': '1280x720', '4k': '1280x720'}
SLOWER = 3.5        # so many times longer takes a picture in 4K than in 1080p (measured on two RTX PRO 6000: 9.1 and 32 pictures per second for each card)
CHROME = 'https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb'; LIBS = ['libegl1', 'libgl1', 'libglx0', 'libgles2', 'libvulkan1', 'fonts-liberation']
AFTER, PATIENCE = {'1080p': .008, 'guess': .005, '4k': .03}, 120      # from the last drawn picture to READY, in seconds for each picture of the film: the rest of the encoder, one decoding of the whole film, the sound, the last look. 1.6, 1 and 6 minutes; a guess made before the first real run 3 to 9 for 4K
TROUBLE, CHECK, LATE, HAND, PART = 1, 3, 4, 5, 6
TOLD = re.compile(r'\[warn\]|\[fail\]|^encoder:|^quality [\d.]+:|try \d of 4|^\[ffmpeg\] (encoder:|quality of|stopped|encoded \d+ pictures in)|already encoded|are drawn again|disk is|no activity for')      # lines of the film's log that a person wants to see at once
REFUSED = re.compile(r'the finished file is wrong|does not look like the stored one')      # tools/encode.py or tools/soma.py about a whole encode. Making it again gives the same

class Stop(Exception):
    """The reason in plain words, and the exit code."""
    def __init__(self, why, code=TROUBLE): super().__init__(why); self.code = code
class Failed(Stop):
    """Only this film could not be made. The others still can."""

def sh(words, limit=60, env=None):
    """Every outside program that only gives an answer goes through here. (exit code, output, errors); 127: there is no such program."""
    try: r = subprocess.run(words, stdin=subprocess.DEVNULL, capture_output=True, text=True, errors='replace', timeout=limit, env=env); return r.returncode, r.stdout.strip(), r.stderr.strip()
    except FileNotFoundError: return 127, '', f'{words[0]} is not on this computer'
    except subprocess.TimeoutExpired: return 124, '', f'{words[0]} gave no answer within {limit:.0f} s'
    except OSError as e: return 126, '', f'{words[0]}: {e}'

def digest(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        while b := f.read(1 << 22): h.update(b)
    return h.hexdigest()

def put(path, b):
    """A file is there as a whole or not at all."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + '.part', 'wb') as f: f.write(b if isinstance(b, bytes) else b.encode())
    os.replace(path + '.part', path)

def each(text, films, what, allowed=None):
    """'24' for all films, or '1080p=24,4k=28'. Returns film -> value."""
    if not text: return {}
    if '=' not in text: out = dict.fromkeys(films, text)
    else:
        pairs = [p.partition('=') for p in text.split(',')]; out = {k.strip(): v.strip() for k, _, v in pairs}
        if set(out) - set(FILMS): raise Stop(f'{what} knows the films {", ".join(FILMS)}, not {", ".join(sorted(set(out) - set(FILMS)))}', 2)
        if '4k' in out: out.setdefault('guess', out['4k'])
    for v in out.values():
        if not re.fullmatch(allowed or r'\w+', v): raise Stop(f'{what} does not know "{v}"', 2)
    return out

class There:
    seen, since, refused = None, 0, ''      # the last count and when it was new; why the last checks refused a whole encode
    def __init__(self, a):
        self.a, self.t0 = a, time.time(); self.end_at = self.t0 + a.minutes * 60 if a.minutes else math.inf; self.home = os.path.abspath(a.folder); self.root, self.result = (os.path.join(self.home, x) for x in ('soma', 'result')); self.kids, self.broken, self.thread, self.lock, self.ready_, self.rate = [], None, None, None, [], {}; self.log = None; self.now, self.behind, self.made = None, {}, []
        self.films = [f.strip().lower() for f in a.films.split(',') if f.strip()]; wrong = [f for f in self.films if f not in FILMS]
        if wrong or not self.films or len(set(self.films)) != len(self.films): raise Stop(f'--films is a list of {", ".join(FILMS)}, not {a.films}', 2)
        self.qp, self.encoder, self.preset = each(a.qp, self.films, '--qp', r'\d+'), each(a.encoder, self.films, '--encoder', 'auto|h264_nvenc|hevc_nvenc|libx264|libx265'), each(a.preset, self.films, '--preset'); self.bits = {f: int(v) for f, v in each(getattr(a, 'bits', ''), self.films, '--bits', '8|10').items()}
        self.asked = {f: dict(size=(SMALL if a.try_ else FILMS)[f], encoder=self.encoder.get(f, 'auto'), qp=self.qp.get(f), preset=self.preset.get(f), **({'bits': 10} if self.bits.get(f, 10 if f != '1080p' and not a.try_ else 8) == 10 else {})) for f in self.films}      # a 4K film of an earlier package has 8 bit and says nothing about it: it does not count for one with 10
        if a.browsers < 1 or a.minutes < 0: raise Stop('--browsers is 1 or more, --minutes is 0 (no limit) or more', 2)

    # ------------------------------------------------------------------------------------------------ words, time and programs
    def raw(self, line):
        print(line, flush=True)
        if self.log: self.log.write(line + '\n'); self.log.flush()
    def say(self, text): self.raw(f'[{time.time() - self.t0:5.0f} s] {text}')
    def left(self): return self.end_at - time.time()
    def out_of_time(self, doing): return Stop(f'the {self.a.minutes:g} minutes of --minutes are over, while {doing}. {self.kept()}', LATE)
    def kept(self):
        """What the same command can use again after a stop. With --delete-behind that is not much, and nobody may believe otherwise."""
        f = self.now
        if f and f != 'guess' and os.path.isfile(os.path.join(self.root, 'out', self.name(f) + '.silent.json')): return f'All pictures of {f} are encoded and kept, so the same command only makes the sound and the last checks'
        if f and self.behind.get(f): return f'The frames of {f} that were already in the encoder are REMOVED, so the same command has to draw them AGAIN. Only what was drawn after them is kept'
        return 'Good frames are kept, so the same command goes on from here'
    def short(self, limit): return max(1, min(limit, self.left()))      # nobody waits longer than the whole run may last

    def start(self, words, log, env=None):
        """A program that works for longer. Everything it says goes into the log."""
        f = open(log, 'ab'); f.write(f'\n$ {" ".join(words)}\n'.encode()); f.flush()
        try: p = subprocess.Popen(words, cwd=self.root, stdin=subprocess.DEVNULL, stdout=f, stderr=subprocess.STDOUT, env=env or self.env, start_new_session=POSIX)
        finally: f.close()
        self.kids.append(p); return p
    def halt(self, p):
        """First politely: the film command then closes its browsers and the encoder. After 40 s for good."""
        if p.poll() is not None: return
        if POSIX:
            p.send_signal(signal.SIGINT)
            try: p.wait(40); return
            except subprocess.TimeoutExpired: os.killpg(p.pid, signal.SIGKILL)
        else: p.kill()      # Windows closes everything that the film command had started, see leash() in tools/soma.py
        p.wait()
    def wait(self, kids, doing, limit=None, tick=lambda: None, go_on=lambda: False, save=lambda: None):
        """Until all of them have ended. They are stopped when the time is up (unless go_on() says that this would destroy more than it saves), when the check of the cards says no, or by hand. save(): before anything is stopped."""
        end = time.time() + limit if limit else math.inf
        try:
            while any(p.poll() is None for p in kids):
                if self.broken and threading.current_thread() is not self.thread: raise self.broken
                if self.left() <= 0 and not go_on(): raise self.out_of_time(doing)
                if time.time() > end: return False
                tick(); time.sleep(.3)
            return True
        finally:
            try: save()
            finally: [self.halt(p) for p in kids]

    # ------------------------------------------------------------------------------------------------ the folder and the code
    def open(self):
        """One run at a time in this folder. The system lets go of the lock when this program ends, however it ends."""
        os.makedirs(self.home, exist_ok=True); f = open(os.path.join(self.home, 'lock'), 'a+')
        try:
            if POSIX: import fcntl; fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            else: import msvcrt; f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError: f.close(); raise Stop(f'another run is at work in {self.home}. Look at its log, or give this one another --folder') from None
        self.lock = f
        try:
            with open(os.path.join(self.home, 'state.json'), encoding='utf8') as f: self.state = json.load(f)
        except (OSError, ValueError): self.state = {}
    def remember(self, **k): self.state.update(k); put(os.path.join(self.home, 'state.json'), json.dumps(self.state, indent=1))
    def unpack(self):
        """The code of the package, byte for byte. Files of an earlier package that are not in this one go away, stored frames stay: the film command knows which of them still fit."""
        if not os.path.isfile(self.a.package): raise Stop(f'there is no package {self.a.package}. Make it at home: python tools/pack.py --there --nine out/nine')
        try:
            with zipfile.ZipFile(self.a.package) as z:
                names = [i.filename for i in z.infolist() if not i.is_dir()]; bad = [n for n in names if not n.startswith('soma/') or '\\' in n or ':' in n or '..' in n.split('/') or n.startswith('soma/out/')]
                if bad or 'soma/tools/soma.py' not in names: raise Stop(f'{self.a.package} is not a package of tools/pack.py --there' + (f': {bad[0]}' if bad else ''))
                own = digest(self.a.package); old = self.state.get('names', []) if self.state.get('package') != own else []; fresh = 0
                for n in names:
                    path, b = os.path.join(self.home, *n.split('/')), z.read(n)
                    try:
                        with open(path, 'rb') as f: same = f.read() == b
                    except OSError: same = False
                    if not same: put(path, b); fresh += 1
        except (zipfile.BadZipFile, EOFError, OSError) as e: raise Stop(f'{self.a.package} cannot be read, maybe it was not copied to its end: {e}') from None
        for n in set(old) - set(names):
            if n.startswith('soma/') and '..' not in n.split('/') and os.path.isfile(p := os.path.join(self.home, *n.split('/'))): os.remove(p)
        if self.state.get('package') not in (None, own) and os.path.isdir(self.result):      # films of other code must not look like films of this one
            k = next(k for k in range(1, 9999) if not os.path.exists(f'{self.result}-{k}')); os.rename(self.result, f'{self.result}-{k}'); print(f'the package has changed. What the package before it made is now in {self.result}-{k}', flush=True)
        if self.state.get('package') != own: self.state = {}
        os.makedirs(self.result, exist_ok=True); self.log = open(os.path.join(self.result, 'render-there.log'), 'a', encoding='utf8'); self.remember(package=own, names=names); self.say(f'package {own[:12]}: {len(names)} files, {fresh} of them new here. Everything happens in {self.home}')
        sys.dont_write_bytecode = True; sys.path.insert(0, os.path.join(self.root, 'tools')); import encode, nine, soma; self.E, self.N, self.S = encode, nine, soma
        if os.path.dirname(os.path.abspath(soma.__file__)) != os.path.join(self.root, 'tools'): raise Stop(f'Python took another soma.py: {soma.__file__}')
        self.reference = os.path.join(self.root, 'nine') if any(n.startswith('soma/nine/') for n in names) else None; wrong = self.reference and nine.faults(self.reference)
        if wrong: raise Stop(f'the reference pictures do not belong to the code in this package: {", ".join(wrong)}. Draw them again at home and pack again', CHECK)
        if not self.reference and not self.a.without_reference: raise Stop('the package has no reference pictures from home, so nobody could tell whether this card draws the film as it should. Pack again with --nine, or say --without-reference: then only the cards here are compared with each other', CHECK)

    # ------------------------------------------------------------------------------------------------ the computer
    def machine(self):
        c, text, err = sh(['nvidia-smi', '--query-gpu=index,name,driver_version,memory.total,uuid', '--format=csv,noheader,nounits']); rows = [x.split(', ') for x in text.splitlines() if x.count(', ') == 4]
        if c or not rows: raise Stop(f'there is no NVIDIA card here that works: {err or text or "nvidia-smi lists none"}')
        self.cards = [str(i) for i in range(len(rows))]; self.uuids = sorted(r[4] for r in rows)
        if self.a.cards:
            pick = self.a.cards.split(',')
            if not all(k in self.cards for k in pick) or len(set(pick)) != len(pick): raise Stop(f'--cards is a list of numbers from 0 to {len(rows) - 1}, not {self.a.cards}', 2)
            self.cards = pick
        self.say(f'{len(rows)} x {rows[0][1]}, driver {rows[0][2]}, {int(rows[0][3]) / 1024:.0f} GB each. {cores():.0f} processor cores. {shutil.disk_usage(self.home).free / 1e9:.0f} GB of disk free')
    def programs(self):
        """Only what is missing is installed."""
        self.env = dict(os.environ); own = lambda: next(filter(None, map(shutil.which, ('google-chrome-stable', 'google-chrome', 'chromium', 'chromium-browser'))), None); chrome = os.environ.get('SOMA_BROWSER') or own(); ffmpeg = self.a.ffmpeg or os.environ.get('SOMA_FFMPEG') or shutil.which('ffmpeg'); need = []
        if not LINUX: self.ffmpeg = ffmpeg; return
        if not chrome: need += [os.path.join(self.home, 'chrome.deb'), *LIBS]
        if not ffmpeg: need.append('ffmpeg')
        if (len(self.cards) > 1 or self.a.cards) and not shutil.which('gcc'): need += ['gcc', 'libc6-dev']
        if need:
            t = time.time(); env = dict(os.environ, DEBIAN_FRONTEND='noninteractive'); steps = [['apt-get', '-o', 'DPkg::Lock::Timeout=60', 'update', '-qq'], *([['curl', '-fsSL', '--retry', '3', '-o', need[0], CHROME]] if not chrome else []), ['apt-get', '-o', 'DPkg::Lock::Timeout=60', 'install', '-y', '-qq', '--no-install-recommends', *need]]
            what = ', '.join(os.path.basename(x) for x in need); self.say(f'installing what is missing: {what}. All of it took 18 s on the last rented computer')
            for w in steps:
                for turn in (1, 2):      # a network can hiccup once
                    c, _, err = sh(w, self.short(150 if 'install' in w else 90), env)
                    if not c: break
                    if self.left() <= 1: raise self.out_of_time('programs were being installed')
                    if turn == 2: raise Stop(f'{w[0]} could not install what is missing ({what}): {err[-400:]}')
                    self.say(f'[warn] {w[0]} did not work after {time.time() - t:.0f} s: {err[-200:]}. Once more')
                    if 'install' in w: sh(['dpkg', '--configure', '-a'], self.short(60), env)      # a try that was cut off can leave half installed programs
            self.say(f'installed {what} in {time.time() - t:.0f} s'); chrome = chrome or own(); ffmpeg = ffmpeg or shutil.which('ffmpeg')
        if not chrome or not ffmpeg: raise Stop(f'{"Chrome" if not chrome else "ffmpeg"} was installed, but it cannot be found')
        self.ffmpeg = ffmpeg; self.env.update(SOMA_BROWSER=chrome, SOMA_FFMPEG=ffmpeg); self.env.setdefault('SOMA_FLAGS', '--use-angle=gl-egl --ignore-gpu-blocklist'); self.say(f'{sh([chrome, "--version"])[1] or chrome}. {(sh([ffmpeg, "-version"])[1] or ffmpeg).splitlines()[0][:60]}')
    def layer(self):
        """One browser, one card: tools/onecard.c stands in front of NVIDIA's driver and shows each browser only the card SOMA_CARD. With one card nothing of this is needed."""
        self.layered = False
        if not LINUX: self.cards = self.cards[:1]; return
        note = lambda lib: json.dumps(dict(file_format_version='1.0.0', ICD=dict(library_path=lib)))
        if len(self.cards) > 1 or self.a.cards:
            lib = os.path.join(self.home, 'onecard.so'); c, _, err = sh(['gcc', '-shared', '-fPIC', '-O2', '-o', lib, os.path.join(self.root, 'tools', 'onecard.c'), '-ldl'], self.short(60))
            if not c: put(os.path.join(self.home, 'onecard.json'), note(lib)); self.env['__EGL_VENDOR_LIBRARY_FILENAMES'] = os.path.join(self.home, 'onecard.json'); self.layered = True; return
            self.say(f'[warn] tools/onecard.c could not be built ({err[-300:]}), so only ONE of {len(self.cards)} cards can draw. Everything takes longer'); self.cards = self.cards[:1]
        egl = next((x for d in ('/usr/lib/x86_64-linux-gnu', '/usr/lib64', '/usr/lib') for x in sorted(glob.glob(d + '/libEGL_nvidia.so.0'))), None)
        if egl and not glob.glob('/usr/share/glvnd/egl_vendor.d/*nvidia*') and '__EGL_VENDOR_LIBRARY_FILENAMES' not in self.env: put(os.path.join(self.home, 'egl.json'), note(egl)); self.env['__EGL_VENDOR_LIBRARY_FILENAMES'] = os.path.join(self.home, 'egl.json')      # some containers have the driver, but nothing that names it

    # ------------------------------------------------------------------------------------------------ before the long run
    def shape(self, film): return tuple(map(int, (SMALL if self.a.try_ else FILMS)[film].split('x')))
    def total(self): return 120 if self.a.try_ else round(self.S.duration() * 60)
    def workers(self): return self.a.browsers * len(self.cards)
    def hevc(self, tool):
        """--try: the small 4K film goes the way of the full one, HEVC on the card (with 10 bit, if this film command knows --bits). Else the full film would be the first to try it, after everything is drawn."""
        for f in self.films:
            if f == '1080p' or f in self.encoder: continue
            W, H = self.shape(f); bits = getattr(self, 'bits', {}); wish = argparse.Namespace(encoder='hevc_nvenc', qp=None, crf=None, preset=None, extra=[], bits=bits.get(f, 10))
            try: self.encoder[f] = self.E.choose(tool, wish, W, H, 60, os.path.join(self.home, 'test'), lambda t: t.startswith('[warn]') and self.say(f'{f}: {t}')); bits[f] = wish.bits
            except self.E.Stop as e: self.say(f'[warn] {f}: this card does NOT make HEVC: {e}. The small film takes another encoder. The full {f} film would not be HEVC on this computer either')
    def encoders(self):
        """Can this computer encode each film? With the very same test as the film command makes, but for all films, before the first one is drawn."""
        E = self.E
        try: tool = E.tools(self.ffmpeg)
        except E.Stop as e: raise Stop(str(e)) from None
        if self.a.try_: self.hevc(tool)
        for f in self.films:
            W, H = self.shape(f); q = int(self.qp[f]) if f in self.qp else None; wish = argparse.Namespace(encoder=self.encoder.get(f, 'auto'), qp=q, crf=q, preset=self.preset.get(f), bits=self.bits.get(f), extra=[])
            try: enc = E.choose(tool, wish, W, H, 60, os.path.join(self.home, 'test'), lambda t: self.say(f'{f}: {t}')); self.bits[f] = E.depth(wish, enc, W, H)
            except E.Stop as e: raise Stop(f'{f}: {e}') from None
            if LINUX and not enc.endswith('_nvenc') and wish.encoder == 'auto': raise Stop(f'{f}: the graphics card does not encode with {self.ffmpeg}, the reason is above. Rent another computer, give another --ffmpeg, or say --encoder {f}={enc}: then the processor does it, which can be much slower than the drawing')
            self.encoder[f] = enc
            if enc.endswith('_nvenc'): self.preset.setdefault(f, 'p6' if len(self.cards) < 3 else 'p4')      # measured in 4K: hevc p7 35 per second, p4 76. Two cards draw 18, four 36
    def space(self, films=None):
        """How much disk each film needs. If all frames do not fit, --delete-behind removes them as soon as they are in the film. --try also looks whether the full films would fit: else that would only be seen after the small ones."""
        if self.a.try_:
            full = copy.copy(self); full.a = argparse.Namespace(**{**vars(self.a), 'try_': False}); full.say = lambda text: None
            try: full.space()
            except Stop as e: raise Stop(f'{e}. That is for the full films: with the same words they would stop here too') from None
        self.behind, done, free, size = {}, 0, shutil.disk_usage(self.home).free / 1e9, .6 * 1.5 / 1e9      # frames were 42 to 45 % of the raw picture. The film command also reckons with 60
        for f in films or self.films:
            if self.finished(f): self.behind[f] = False; continue
            W, H = self.shape(f); n = self.total(); step = min(60, int(250e6 // (W * H * 1.5))); film = 2 * self.E.space(n, W, H) + 1; there = sum(os.path.getsize(x) for x in glob.glob(glob.escape(self.frames(f)) + '/*.frames')) / 1e9; have = free - done + there
            keep, slim = n * W * H * size + film, min(n, 3 * self.workers() * step) * W * H * size + film; self.behind[f] = f != 'guess' and (self.a.delete_behind == 'yes' or self.a.delete_behind == 'auto' and keep * 1.05 > have); need = slim if self.behind[f] else 24 / 206 * keep if f == 'guess' else keep
            if need > have: raise Stop(f'the disk is too small for {f}: {need:.0f} GB are needed{"" if self.behind[f] else " (or less with --delete-behind auto)"}, {have:.0f} GB are free')
            self.say(f'{f}: {W}x{H}, {n} pictures, {self.encoder[f]} with {self.bits.get(f, 8)} bit, at most {need:.0f} GB of disk' + ('. ' + ('The frames do not all fit, so each' if self.a.delete_behind == 'auto' else 'Each') + ' file of frames is REMOVED when its pictures are in the encoder: if the encode fails, they are drawn again' if self.behind[f] else '')); done += film / 2      # the film command removes the frames of a film that is finished

    # ------------------------------------------------------------------------------------------------ the check of the cards
    def memory(self): return {x.split(', ')[0]: float(x.split(', ')[1]) for x in sh(['nvidia-smi', '--query-gpu=index,memory.used', '--format=csv,noheader,nounits'], 20)[1].splitlines() if re.fullmatch(r'\d+, [\d.]+', x)}
    def nine(self, picks, only=(), again=False):
        """These cards draw at the same time. Returns (those that did it, the cards whose memory filled meanwhile, as nvidia-smi counts them)."""
        before, most = self.memory(), {}; look = [0]
        def tick():
            if time.time() - look[0] > 1: look[0] = time.time(); [most.__setitem__(k, max(v, most.get(k, 0))) for k, v in self.memory().items()]
        kids = {k: self.start([sys.executable, '-u', 'tools/nine.py', 'draw', f'out/nine/card{k}', '--browsers', '1' if only else str(min(3, self.a.browsers)), *(['--card', k] if self.layered else []), *(['--only', ','.join(only)] if only else [])], os.path.join(self.result, f'nine-card{k}.log')) for k in picks}
        if not self.wait(list(kids.values()), 'the cards drew the nine pictures', limit := 600 if not LINUX else 120 if again else 240, tick): self.say(f'[warn] a card needed more than {limit / 60:.0f} minutes for nine pictures')
        good = [k for k, p in kids.items() if p.returncode == 0]
        for k in set(picks) - set(good): self.say(f'[warn] card {k} did not draw the nine pictures: {last(os.path.join(self.result, f"nine-card{k}.log"))}')
        return good, {k for k, v in most.items() if v - before.get(k, 0) > 100}      # MiB. Four browsers took 2800
    def check(self):
        """Returns the cards that may draw the film."""
        key = hashlib.sha256(json.dumps([self.uuids, self.cards, self.layered, self.env.get('SOMA_FLAGS'), sh([self.env['SOMA_BROWSER'], '--version'])[1] if LINUX else '']).encode()).hexdigest(); old = self.state.get('check') or {}
        if old.get('key') == key and len(old['cards']) == len(self.cards) and (self.a.accept_pictures or not old.get('accepted')):      # a card that was left out gets a new chance in every run
            self.say(('[warn] the cards were checked in an earlier run. The check said WRONG, and the pictures were ACCEPTED by hand: ' if old.get('accepted') else 'the cards were checked in an earlier run and draw as they should: ') + ', '.join(old['cards'])); return old['cards']
        t = time.time(); picks, early = self.cards, self.a.start_early; self.say(f'the check: {len(picks)} card{"s" if len(picks) > 1 else ""}, nine pictures each'); good, busy = self.nine(picks)
        if tired := [k for k in picks if k not in good]: self.say(f'card {", ".join(tired)} once more: a film with fewer cards costs much more than this'); g, b = self.nine(tired, again=True); good, busy = [k for k in picks if k in good or k in g], busy | b
        if not good: raise Stop('no card could draw the nine pictures: ' + last(os.path.join(self.result, f'nine-card{picks[0]}.log')) + ('. If it says that the browser draws in software, the computer was rented without NVIDIA_DRIVER_CAPABILITIES=all' if LINUX else ''), CHECK)
        if len(good) > 1:
            if len(busy) >= len(good): self.say(f'nvidia-smi: {len(busy)} cards were at work for {len(good)} choices, so every browser has its own card')
            elif early: raise Stop(f'only {len(busy)} of {len(good)} cards were at work. Run again without --start-early: then the cards are tried one by one', CHECK)
            else:
                self.say(f'[warn] only {len(busy)} of {len(good)} cards were at work. Now one by one'); mine = {}
                for k in good: [mine.setdefault(c, k) for c in sorted(self.nine([k], ['body'])[1])[:1]]
                again = sorted(set(mine.values()), key=good.index); good = again or good[:1]
                if len(good) < 2: self.say('[warn] the choice of the card does not work here, so one card draws')
                self.nine(good)      # the single tries wrote into the same folders
        note = os.path.join(self.result, 'nine.json'); os.path.exists(note) and os.remove(note); log = os.path.join(self.result, 'nine-compare.log'); at = os.path.getsize(log) if os.path.isfile(log) else 0
        p = self.start([sys.executable, '-u', 'tools/nine.py', 'compare', *(f'out/nine/card{k}' for k in good), *(['--reference', 'nine'] if self.reference else []), '--look', os.path.join(self.result, 'nine'), '--note', note, '--ffmpeg', self.ffmpeg, '--workers', str(int(max(1, min(9, cores() / 2))))], log); self.wait([p], 'the nine pictures were compared', 180)
        with open(log, encoding='utf8', errors='replace') as f: f.seek(at); [self.say(x.rstrip()) for x in f if x.strip() and not x.startswith('$')]
        try:
            with open(note, encoding='utf8') as f: r = json.load(f)
        except (OSError, ValueError): raise Stop('the nine pictures could not be compared: ' + last(log), CHECK) from None
        fine = [g for g in r['alike'] if r['right'][g[0]] is not False]; self.say(f'drawn by {r["drawn"][0]}' + (f', compared with {r["home"]}' if r['home'] else '') + f'. The pictures are in {os.path.join(self.result, "nine")}, all on one page in nine-worlds.jpg. {time.time() - t:.0f} s')
        accepted = not fine and self.a.accept_pictures
        if accepted: fine = r['alike']; self.say('[warn] the check says that the pictures are WRONG, see the lines above. --accept-pictures: a person has looked at nine-worlds.jpg and finds them right, so the films are made ALL THE SAME')
        if not fine: raise Stop('this computer does NOT draw the film like the one at home, see the lines above and nine-worlds.jpg. No film was made. If a person looks at nine-worlds.jpg and finds the pictures right, the same command with --accept-pictures goes on', CHECK)
        cards = [good[i] for i in fine[0]]
        if len(cards) < len(picks):
            if early: raise Stop(f'only the cards {", ".join(cards)} of {", ".join(picks)} draw as they should. Run again without --start-early: then the film is drawn by these alone', CHECK)
            self.say(f'[warn] ONLY {len(cards)} OF {len(picks)} CARDS draw the film: {", ".join(cards)}. It takes {len(picks) / len(cards):.1f} times as long')
        self.remember(check=dict(key=key, cards=cards, at=time.strftime('%Y-%m-%dT%H:%M:%S%z'), **({'accepted': '--accept-pictures'} if accepted else {}))); return cards
    def beside(self):
        """--start-early: the check runs in a thread of its own. Whatever goes wrong there stops the film."""
        def go():
            try: self.check()
            except Stop as e: self.broken = e
            except BaseException as e: self.broken = Stop(f'the check of the cards broke down, {type(e).__name__}: {e}', CHECK)
        self.thread = threading.Thread(target=go, daemon=True); self.thread.start()
    def checked(self, film):
        """Before a film counts as finished, the check that runs beside it must have said yes."""
        while self.thread and self.thread.is_alive():
            if self.left() <= 0: raise self.out_of_time('the cards were checked')
            time.sleep(.2)
        if self.broken: raise self.broken

    # ------------------------------------------------------------------------------------------------ the films
    def name(self, film): return f'{self.a.name}-{"4k" if film == "guess" else film}{"-try" if self.a.try_ else ""}'
    def frames(self, film): return os.path.join(self.root, 'out', 'frames', f'out-{self.name(film)}')
    def command(self, film):
        c = [sys.executable, '-u', 'tools/soma.py', 'film', '--out', f'out/{self.name(film)}.mp4', '--size', 'x'.join(map(str, self.shape(film))), '--encoder', self.encoder[film], '--workers', str(self.workers()), '--ffmpeg', self.ffmpeg]
        if film in self.preset: c += ['--preset', self.preset[film]]
        if film in self.qp: c += ['--qp', self.qp[film]]
        if film in self.bits: c += ['--bits', str(self.bits[film])]
        if self.layered: c += ['--cards', ','.join(self.cards)]
        if self.a.try_: c += ['--from', '8', '--to', '10', '--samples', '4']
        return c + (['--guess', '24' if not self.a.try_ else '3', *(['--segment', '.2'] if self.a.try_ else [])] if film == 'guess' else ['--delete-behind'] if self.behind[film] else ['--follow'])
    def count(self, film):
        """(pictures that are drawn, pictures that are in the encoder). From the names of the files and from the encoder's list, so removed files count too."""
        folder = self.frames(film); drawn, taken = {}, {}
        for f in os.listdir(folder) if os.path.isdir(folder) else []:
            if m := re.fullmatch(r'(\d+)-(\d+)\.frames', f): drawn[f] = int(m[2]) - int(m[1])
        try:
            with open(folder + '.taken', encoding='utf8') as f: rows = f.read().split('\n')[1:-1]
            taken = {r['name']: r['pictures'] for r in map(json.loads, rows) if 'name' in r}
        except (OSError, ValueError, KeyError): pass
        return sum({**drawn, **taken}.values()), sum(taken.values())
    def later(self, film):
        """Seconds that the films after this one will need until they are READY, or None if nobody can know. From the speed of this run."""
        rest = self.films[self.films.index(film) + 1:]; now = self.rate.get(film) or self.rate.get('1080p')
        if self.a.try_ or rest and not now: return None
        big = lambda f: f != '1080p'; draw = lambda f: 24 / 206 * self.total() if f == 'guess' else max(0, self.total() - self.count(f)[0]); return sum(draw(f) / now * (SLOWER if big(f) and not big(film) else 1 / SLOWER if big(film) and not big(f) else 1) + self.after(f) for f in rest)
    def after(self, film): return AFTER[film] * self.total()
    def progress(self, film, total, past):
        """One line that says everything: how far, how fast, how long still, and whether that is on time."""
        drawn, taken = self.count(film); now = time.time()
        if self.seen != (film, drawn, taken): self.seen, self.since = (film, drawn, taken), now
        still = f'. NO NEW PICTURE for {now - self.since:.0f} s' if now - self.since > 45 else ''
        if past and drawn < past[-1][1] or drawn < self.begin: past.clear(); self.begin = drawn      # the film command has thrown away files that were too old
        past.append((now, drawn))
        while len(past) > 2 and past[1][0] < now - 60: past.popleft()
        if not total: return self.say(f'{film}: it starts')
        came = [x for x in past if x[1] > self.begin]; base = came[0] if came and past[0][1] == self.begin else past[0]; speed = (drawn - base[1]) / (now - base[0]) if base[0] < now else 0      # the last minute, without the time in which the scenes were built
        text = f'{film}: {drawn} of {total} pictures drawn ({100 * drawn // total} %)' + (f', {taken} in the film' if film != 'guess' else '')
        if drawn >= total: return self.say(text + '. All are drawn. ' + ('Now the test encodes' if film == 'guess' else 'The encoder goes on, then come the last checks and the sound' if taken < total else 'Now the last checks and the sound') + f': about {self.after(film) / 60:.0f} min after the last picture' + ('' if film == 'guess' or self.left() == math.inf else f'. The limit {"comes in" if self.left() > 0 else "is over since"} {abs(self.left()) / 60:.1f} min, but it does not stop this part'))
        if not speed: return self.say(text + (still or '. The next line knows the speed' if came else '. The browsers build their scenes' + still))
        self.rate[film] = speed; draw, after = (total - drawn) / speed, self.after(film); need = draw + after; later = self.later(film); rest = self.left(); text += f', {speed:.1f} per second, {need / 60:.1f} min left ({draw / 60:.1f} to draw, {after / 60:.1f} for the encoder, the last checks and the sound)' + (f', then about {later / 60:.0f} min for {" and ".join(self.films[self.films.index(film) + 1:])}' if later else '')
        self.say(text + ('' if rest == math.inf else f'. The limit comes in {rest / 60:.1f} min: ' + ('ON TIME' if need + (later or 0) < rest else f'TOO LATE by {(need + (later or 0) - rest) / 60:.1f} min')))
    def once(self, film, log):
        """One try. True if the film command says that the film is finished and checked."""
        at, total, past, look = os.path.getsize(log) if os.path.isfile(log) else 0, [0], collections.deque(), [time.time() - self.a.every + 5]; whole, told, old = [False], [False], [False]; part, safe = os.path.join(self.root, 'out', self.name(film) + '.silent.mp4.part'), self.safe(film); self.refused, sound = '', [False]
        def hear():
            nonlocal at
            with open(log, 'rb') as f: f.seek(at); b = f.read()
            b = b[:b.rfind(b'\n') + 1]; at += len(b)
            for x in b.decode('utf8', 'replace').splitlines():
                if m := re.match(r'(\d+) frames in \d+ files\. To draw: (\d+)', x): total[0] = int(m[1]); old[0] = int(m[2]) > total[0] - self.count(film)[0]      # old: files lie there that have to be drawn again, so counting files says nothing
                if re.match(r'\[ffmpeg\] encoded \d+ pictures in|the \d+ pictures are already encoded', x): whole[0] = True
                if REFUSED.search(x): self.refused = re.sub(r'^\[ffmpeg\] ', '', x)[:300]
                if f'It is out/{self.name(film)}.unchecked.mp4' in x: sound[0] = True
                if TOLD.search(x): self.say(f'{film}: {x[:400]}')
        def tick():
            hear()
            if time.time() - look[0] >= self.a.every: look[0] = time.time(); self.progress(film, total[0], past)
        def go_on():
            """The time is up. When every picture is drawn, a stop would destroy the most expensive thing that there is: the encoder removes its file when it is stopped before its checks are through."""
            hear()
            if film == 'guess' or not whole[0] and (not total[0] or old[0] or self.count(film)[0] < total[0]): return False
            most = max(PATIENCE, 1.5 * self.after(film))
            if not told[0]: told[0] = True; self.say(f'[warn] the {self.a.minutes:g} minutes are over, but every picture of {film} is drawn. The encoder, the last checks and the sound go on, for {most / 60:.0f} more minutes at most: a stop now would throw the encode away')
            return self.left() > -most
        def save():
            """Whatever stops us: an encode that has all its pictures stays, under a name that nobody takes for the finished film."""
            hear()
            if p.poll() is not None or not whole[0] or self.broken or not os.path.isfile(part): return
            try: os.path.exists(safe) and os.remove(safe); os.link(part, safe); self.say(f'[warn] the encode of {film} is kept as {safe}: every picture, {os.path.getsize(safe)} bytes, but no sound, and the last checks are missing')
            except OSError as e: self.say(f'[warn] the encode of {film} could not be kept: {e}')
        def left():
            """The film command itself said no, although all pictures are encoded. What it leaves is taken away from there, because the next try would write over it. Only the silent film stays too: the next try goes on from it."""
            out = os.path.join(self.root, 'out', self.name(film))
            for f, to, take in [(out + '.unchecked.mp4', self.safe(film, ''), os.replace)] * sound[0] + [(out + '.silent.mp4', safe, os.link), (part, safe, os.replace)]:
                if not os.path.isfile(f): continue
                try: os.path.exists(to) and os.remove(to); take(f, to); return self.say(f'[warn] the encode of {film} is kept as {to}: every picture, {os.path.getsize(to)} bytes, {"with" if f.endswith(".unchecked.mp4") else "no"} sound, but the last checks did not pass')
                except OSError as e: self.say(f'[warn] the encode of {film} could not be kept: {e}')
        self.begin = self.count(film)[0]; p = self.start(self.command(film), log); self.wait([p], f'{film} was being made', None, tick, go_on, save); hear(); p.returncode and whole[0] and film != 'guess' and left(); return p.returncode == 0
    def safe(self, film, kind='-silent'): return os.path.join(self.result, f'{self.name(film)}.unchecked{kind}.mp4')
    def finished(self, film):
        """The files of this film, if an earlier run made it with the same wishes and they are still whole."""
        old = (self.state.get('films') or {}).get(self.name(film)) if film != 'guess' else None
        return old['files'] if old and old['asked'] == self.asked[film] and all(os.path.isfile(p := os.path.join(self.result, f)) and os.path.getsize(p) == n and digest(p) == s for f, n, s in old['files']) else None
    def film(self, film):
        name = self.name(film); log = os.path.join(self.result, name + ('-guess' if film == 'guess' else '') + '.log'); old = self.finished(film)
        if old: self.say(f'{film}: finished in an earlier run'); [self.ready(*x) for x in old]; return
        rest = self.films[self.films.index(film):]; expected = next((self.later(f) for f in self.films[:self.films.index(film)][-1:]), None)
        if expected and expected > self.left(): raise Stop(f'{" and ".join(rest)} would need about {expected / 60:.0f} minutes with the last checks and the sound (worked out from the speed of the film before), and only {max(0, self.left()) / 60:.0f} are left of --minutes. Not begun', LATE)
        self.say(f'{film}: begins. {self.workers()} browser{"s" if self.workers() > 1 else ""} on {len(self.cards)} card{"s" if len(self.cards) > 1 else ""}'); t = time.time(); self.now = film
        if self.behind.get(film): self.say(f'[warn] {film}: every file of frames is REMOVED as soon as it is in the encoder. If this film is stopped or fails before all of it is encoded, those pictures have to be drawn AGAIN')
        if not self.once(film, log):
            if self.refused: raise Failed(f'{film} was refused by its last checks: {self.refused}. Not made again by itself, because the same would come out. {self.kept()}. Everything it said is in {log}')
            self.say(f'[warn] {film} failed after {time.time() - t:.0f} s: {last(log)}. Once more, with everything that is still good')
            if not self.once(film, log): raise Failed(f'{film} failed twice: {self.refused or last(log)}. Everything it said is in {log}')
        self.checked(film); self.say(f'{film}: finished in {(time.time() - t) / 60:.1f} min')
        if film == 'guess': return self.ready(os.path.basename(log), os.path.getsize(log), digest(log))
        files = []; made = os.path.join(self.root, 'out', name + '.mp4')
        for end in ('.json', '.report.json', ''):      # the film last: when it is there, all of it is there
            f = made + end
            if not os.path.isfile(f): raise Failed(f'the film command says that {film} is finished, but {f} is missing')
            to = os.path.join(self.result, os.path.basename(f)); s = digest(f); os.replace(f, to); files.append([os.path.basename(f), os.path.getsize(to), s])
        files = files[2:] + files[:2] + [[os.path.basename(log), os.path.getsize(log), digest(log)]]; self.remember(films={**(self.state.get('films') or {}), name: dict(files=files, asked=self.asked[film])}); [self.ready(*x) for x in files]; [os.remove(x) for x in (self.safe(film), self.safe(film, '')) if os.path.exists(x)]
    def ready(self, name, size, sha):
        self.ready_.append((name, size, sha)); every = {n: s for f in (self.state.get('films') or {}).values() for n, _, s in f['files']}; every.update({n: s for n, _, s in self.ready_}); put(os.path.join(self.result, 'SHA256SUMS'), ''.join(f'{s} *{n}\n' for n, s in every.items() if os.path.isfile(os.path.join(self.result, n)))); self.raw(f'READY {os.path.join(self.result, name)} {size} {sha}')

    def work(self):
        self.open(); self.unpack(); self.machine(); self.programs(); self.layer(); self.encoders(); self.space(); lost = {}
        if self.a.start_early: self.beside()
        else: self.cards = self.check()
        for i, f in enumerate(self.films):
            try:
                try: self.film(f); self.made.append(f)
                except Failed as e:      # the computer costs the same whether it works or not, so on with the next film
                    self.checked(f); lost[f] = str(e); rest = self.films[i + 1:]
                    if rest: self.say(f'[warn] {e}. Now {" and ".join(rest)} all the same'); self.space(rest)      # its frames still lie on the disk
            except Stop:
                if self.broken and self.broken.code == CHECK: [self.away(x) for x in (*lost, f)]
                raise
        self.checked(self.films[-1])
        if lost: raise Stop('. '.join(lost.values()), PART if self.made else TROUBLE)
    def away(self, film):
        """The cards draw wrong pictures: nothing that they made for this film may stay, or the next run would use it."""
        shutil.rmtree(self.frames(film), ignore_errors=True); out = os.path.join(self.root, 'out', self.name(film))
        for x in [self.frames(film) + '.taken', *(out + e for e in ('.silent.mp4', '.silent.json', '.unchecked.mp4', '.mp4', '.mp4.json', '.mp4.report.json'))]:
            if os.path.isfile(x): os.remove(x)
    def close(self):
        self.end_at = 0      # a check that still runs in its thread ends too
        for p in self.kids: self.halt(p)
        self.thread and self.thread.join(60); self.lock and self.lock.close()

def cores():
    """The processor cores that this computer really gives us. A rented container sees all cores of the machine, but may only use some."""
    n = len(os.sched_getaffinity(0)) if hasattr(os, 'sched_getaffinity') else os.cpu_count() or 2
    try:
        with open('/sys/fs/cgroup/cpu.max') as f: a, b = f.read().split(); return n if a == 'max' else min(n, max(1, int(a) / int(b)))
    except (OSError, ValueError): return n

def last(log):
    """The last lines of a log that say something."""
    try:
        with open(log, encoding='utf8', errors='replace') as f: L = [x.strip() for x in f if x.strip() and not x.startswith('$')]
    except OSError: return 'it said nothing'
    L = [x if len(x) < 300 else x[:300] + ' ...' for x in L if not re.match(r'\S+\.report\.json: ', x)]; return ' / '.join(L[-2:]) or 'it said nothing'

def main(words=None):
    A = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); A.add_argument('package', nargs='?', default=os.path.join(HERE, 'soma-there.zip'), help='default: soma-there.zip beside this file'); A.add_argument('--folder', default=os.path.join(HERE, 'soma-there'), help='default: soma-there/ beside this file')
    A.add_argument('--films', default='1080p,4k'); A.add_argument('--minutes', type=float, default=40, help='limit for the whole run, default 40. 0: no limit'); A.add_argument('--qp', default=''); A.add_argument('--encoder', default=''); A.add_argument('--preset', default='', help='for NVENC p1 (fast) to p7 (best). Default p6, with three or more cards p4'); A.add_argument('--bits', default='', help='8 or 10, for example 4k=8. Default: 10 for HEVC in 4K, else 8')
    A.add_argument('--browsers', type=int, default=6, help='for each card, default 6 (measured: more do not help)'); A.add_argument('--cards', help='only these, for example 0,1. Default: all'); A.add_argument('--delete-behind', choices=['auto', 'yes', 'no'], default='auto', help='remove frames that are in the encoder. auto: only if the disk is too small for all of them')
    A.add_argument('--start-early', action='store_true', help='begin the first film while the cards are still being checked'); A.add_argument('--without-reference', action='store_true', help='go on although the package holds no pictures from home'); A.add_argument('--accept-pictures', action='store_true', help='go on although the check says that the pictures are wrong: a person has looked at nine-worlds.jpg'); A.add_argument('--ffmpeg'); A.add_argument('--name', default='the-message'); A.add_argument('--every', type=float, default=20, help='seconds between two lines of progress'); A.add_argument('--try', dest='try_', action='store_true', help='small, short films')
    a = A.parse_args(words); sys.stdout.reconfigure(encoding='utf-8', errors='replace', line_buffering=True); there, code, end = None, 0, 'ALL-DONE'
    if threading.current_thread() is threading.main_thread():      # said here even for Ctrl+C: a program started with nohup ... & would else ignore it, and the film command with it
        for s in ('SIGINT', 'SIGTERM', 'SIGHUP'):
            if hasattr(signal, s) and not (s == 'SIGHUP' and signal.getsignal(signal.SIGHUP) == signal.SIG_IGN): signal.signal(getattr(signal, s), signal.default_int_handler)      # nohup means: a broken connection does not matter
    if not re.fullmatch(r'[\w-]+', a.name): A.error('--name is one word')
    try: there = There(a); there.work()
    except Stop as e: code, end = e.code, str(e)
    except KeyboardInterrupt: code, end = HAND, 'stopped by hand. ' + (there.kept() if there else 'Nothing was begun')
    except Exception as e: code, end = TROUBLE, f'this script broke down, {type(e).__name__}: {e}'; traceback.print_exc()
    say = there.raw if there else print
    if there:
        try: there.close()
        except KeyboardInterrupt: pass
        if code: say('finished and ready to be copied: ' + (', '.join(n for n, _, _ in there.ready_ if n.endswith('.mp4')) or 'no film') + '. Missing: ' + (', '.join(f for f in there.films if f not in there.made) or 'nothing'))
    say(end if not code else 'STOPPED: ' + re.sub(r'\s*\n\s*', ' / ', end)); there and there.log and there.log.close(); return code

if __name__ == '__main__': sys.exit(main())
