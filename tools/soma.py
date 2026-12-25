#!/usr/bin/env python3
"""Soma command line. Python 3.10 or newer, standard library only; the work happens in a hidden Chromium-based browser (Edge, Chrome, Chromium).

  python tools/soma.py serve [--open]                 film, explorer and studio at http://127.0.0.1:8080/
  python tools/soma.py still film/scenes/neuron.js --cam wide,close --t 0,2 --params sick=0.5 --out out/x.png
  python tools/soma.py sheet --from 0 --to 30 --n 12 --out out/sheet.png
  python tools/soma.py script path/to/module.js --args "view=film only=path,cord"
  python tools/soma.py film --out out/film.mp4 [--size 1920x1080 --fps 60 --samples 24 --from A --to B --workers 3 --qp 24]
  python tools/soma.py film --args "mode=transitions"            only the changes from scene to scene: out/preview/transitions.mp4, 1280x720, 6 samples
  python tools/soma.py film --args "mode=transitions only=3,9"   some of them, by number or by the name of the shot we go into. half=1.5: seconds before and after the middle

  python tools/soma.py film --out media/x.mp4 --part 2/6         only draw the second sixth, on any computer. See "Several computers" below

How the film is made: the workers draw finished pictures and store them without loss in out/frames/<film>/, about one second in each file. Then one encoder reads all of
them in order and makes the whole film in a single pass, picture and sound. Nothing is joined. A 206 s film at 1920x1080 needs about 30 GB for that time; this is checked before
the first frame. After a stop, a crash or a change run the same command again: only missing, damaged or outdated files are drawn. More than 1 GB of frames for other settings is never deleted
without --fresh, and an outdated file stays until a new one takes its place. If only the encode failed, only the encode runs.
Captions need film/audio/voice.json with the times of all words in film/timing.js, or --no-captions. The sound is checked and copied before the first frame, and only this copy is encoded: a new mix
during the render changes nothing in this film, and the next run takes it without drawing again. The note made.json beside the mix says which voice is in it. Another voice than that of the captions
stops the render; without the note there is a warning.
When the finished file has passed every check, the stored frames are deleted (--keep-frames keeps them). The checks read where and when every packet of picture and sound is played, open the film in
a player, compare the first picture, the last one and places in between with the stored frames, and lay the decoded sound beside the mix. What could not be seen or heard counts as not checked: the frames then stay. Beside the film: <film>.mp4.json says how it was made,
<film>.mp4.report.json what was measured (.failed.report.json if a later try failed). --probe adds memory use and living WebGL objects to that report. SOMA_BROWSERS=1 lets the workers take turns on a shared computer, SOMA_TELL=5 says every 5 seconds how far it is (60).
Several computers: give every one the same code and its own --part K/N. A part is only drawn and stored, never encoded, and needs no sound. Then put all files of out/frames/<film>/, each with its .json, into the
same folder on one computer and run the same command there without --part: it checks every frame, draws what is missing, and encodes everything once. All parts should come from the same kind
of graphics card, because cards round differently; the command says so when they do not. SOMA_FLAGS holds extra words for the browser, for example --use-angle=gl-egl.
4K, or a browser without H.264 or AAC: --encoder auto gives the stored frames to ffmpeg (an outside program: --ffmpeg or the variable SOMA_FFMPEG says where it is) and makes picture and sound with it, still in one
pass and with the same checks. --follow encodes while the frames are being drawn. --delete-behind also REMOVES each file of frames when its pictures are in the encoder: a 4K film then needs a few GB instead of about 65,
but if the encode fails everything has to be drawn again. --guess 24 draws 24 short pieces spread over the film and works out how large it will be. A computer whose browser cannot play HEVC cannot show the film: ffmpeg then
compares the decoded pictures with the stored ones, and the command says that nobody has seen the film in a player. More about it: python tools/encode.py --help
Tests of all this: python tests/soma_test.py (no browser) and python tests/export_test.py
"""
import sys
if sys.version_info < (3, 10): sys.exit(f'Soma needs Python 3.10 or newer, and this is Python {sys.version_info[0]}.{sys.version_info[1]}. Nothing was started. Get a newer one from https://www.python.org/downloads/ and run the same command with it.')
import argparse, base64, collections, concurrent.futures, contextlib, hashlib, http.client, http.server, json, math, os, queue, re, secrets, shutil, struct, subprocess, tempfile, threading, time, types, urllib.parse, urllib.request, webbrowser
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
FRAMES = 'out/frames'
MUCH = 1      # GB of stored frames for other settings that are never deleted without --fresh
FORM = 'nv12-bt709-tv, minus the row above, deflate-raw / 2'   # the form of the stored frames, the same words as in engine/export/film-export.js

STOP = threading.Event()
TELL = float(os.environ.get('SOMA_TELL') or 60)      # seconds between two lines of the film command about how far it is. 0: every line, for the Record button

EDITS = threading.Lock()   # one save of film/tweaks.json at a time
def save_edits(dst, body, was=None):
    """Put the Studio's edits into film/tweaks.json. Returns (status, answer). was: SHA-256 of the file that the page believes is there, 'none': it believes there is no file, None: do not look.
    A program that holds the file open for a moment may be writing it. So every new try looks again at what is there before it replaces it."""
    try: json.loads(body)      # the owner's own edits: never replace them with something unreadable
    except ValueError: return 400, dict(why='These edits are not readable JSON.')
    part, out = dst + '.part', os.path.join(ROOT, 'out')
    with EDITS:   # look and write in one go: of two tabs that saw the same file only the first may replace it
        try:
            for k in range(20):
                try:
                    with open(part, 'wb') as f: f.write(body); f.flush(); os.fsync(f.fileno())      # first, because it takes longest: then next to nothing lies between the look and the swap
                    try:
                        with open(dst, 'rb') as f: old = f.read()
                    except FileNotFoundError: old = None
                    if was is not None and was != ('none' if old is None else hashlib.sha256(old).hexdigest()): return 409, dict(why='film/tweaks.json has changed.')
                    if old is not None:   # keep the version before
                        os.makedirs(out, exist_ok=True)
                        with open(os.path.join(out, 'tweaks-before-last-save.json'), 'wb') as f: f.write(old)
                    os.replace(part, dst); return 200, dict(sha=hashlib.sha256(body).hexdigest())
                except PermissionError:
                    if k == 19: raise
                    time.sleep(.25)
        except PermissionError as e: return 500, dict(why=f'Another program holds {os.path.basename(e.filename2 or e.filename or dst)} open, or it is write-protected.')
        except OSError as e: return 500, dict(why=f'The computer could not write the file: {e.strerror or e}.')
        finally:
            try: os.remove(part)
            except OSError: pass

def options(text):
    """JSON, or plain words that every shell leaves alone: view=film only=path,cord sick=0.5"""
    text = text.strip()
    if text.startswith('{'):
        try: return json.loads(text)
        except ValueError: sys.exit('This is not JSON: ' + text + '\nWindows PowerShell takes the quotes away. Write it without them, for example: "view=film only=path,cord"')
    out = {}
    for part in text.split():
        k, eq, v = part.partition('=')
        if not eq: sys.exit(f'Write name=value, not "{part}"')
        one = lambda x: json.loads(x) if re.fullmatch(r'-?(0|[1-9]\d*)(\.\d+)?|true|false|null', x) else x
        out[k] = [one(x) for x in v.split(',') if x] if ',' in v or k == 'only' else one(v)
    return out

def keep_awake(on):
    """Windows counts keys and mouse as activity, not processor work, so a long render would let the computer fall asleep."""
    if os.name == 'nt': import ctypes; ctypes.windll.kernel32.SetThreadExecutionState(0x80000001 if on else 0x80000000)

def leash(p=None):
    """Tie every browser we start to this process: if Python is closed or killed, Windows closes them too. Returns a handle that must stay referenced.
    p: tie only this child to us, with everything it starts. Closing the handle then ends all of them at once."""
    if os.name != 'nt': return None
    import ctypes; k = ctypes.windll.kernel32; k.CreateJobObjectW.restype = k.GetCurrentProcess.restype = ctypes.c_void_p
    k.SetInformationJobObject.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p, ctypes.c_uint32]; k.AssignProcessToJobObject.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    j = k.CreateJobObjectW(None, None); info = ctypes.create_string_buffer(144); struct.pack_into('<I', info, 16, 0x2000)   # JOBOBJECT_EXTENDED_LIMIT_INFORMATION (64 bit): LimitFlags = KILL_ON_JOB_CLOSE
    return j if j and k.SetInformationJobObject(j, 9, info, 144) and k.AssignProcessToJobObject(j, int(p._handle) if p else k.GetCurrentProcess()) else None

def browser():
    env = os.environ.get('SOMA_BROWSER')
    c = [env] if env else []
    c += [r'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe', r'C:\Program Files\Microsoft\Edge\Application\msedge.exe', r'C:\Program Files\Google\Chrome\Application\chrome.exe',
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge']
    c += [shutil.which(n) for n in ('google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge', 'chrome')]
    for p in c:
        if p and os.path.exists(p): return p
    sys.exit('No Chromium-based browser found. Set SOMA_BROWSER to its path.')

class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True; request_queue_size = 128   # a scene asks for many small files at once
    allow_reuse_address = os.name != 'nt'                 # on Windows that would let two servers share one port without a word
    def __init__(self, port=0, quiet=True, src=None, want=None, kind=None):
        """src: a frozen copy of the code to serve instead of the live files. want: the render settings, written next to each file of frames. feed: gives a worker its next range.
        kind: View for the page with the three rooms, else Jobs for one hidden browser. key: what that browser must show."""
        self.events, self.quiet, self.tag, self.src, self.want, self.used, self.feed, self.key = queue.Queue(), quiet, '', src, want, {}, None, secrets.token_urlsafe(24)
        self.clips = Clips() if kind is View else None; super().__init__(('127.0.0.1', port), kind or Jobs)

def running(port):
    """Is it our own page that answers at this port? Then a second start only has to open it."""
    try:
        with urllib.request.urlopen(f'http://127.0.0.1:{port}/', timeout=3) as r: return b'<title>Soma' in r.read(1 << 14)
    except (OSError, ValueError, http.client.HTTPException): return False

def digest(path):
    """SHA-256 of a whole file, or 'none' if there is no such file."""
    if not os.path.isfile(path): return 'none'
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''): h.update(b)
    return h.hexdigest()

class Handler(http.server.SimpleHTTPRequestHandler):
    """What both servers do: hand out files, also in pieces, and save one. View and Jobs below say which files, and who may ask. POSTS: address -> (method, most bytes)."""
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript', '.mjs': 'text/javascript', '.mp4': 'video/mp4', '.wav': 'audio/wav', '.json': 'application/json'}
    def __init__(self, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def end_headers(self): self.send_header('Cache-Control', 'no-store'); super().end_headers()
    def log_message(self, *a): pass
    def may_ask(self):
        """Only our own pages. Another website can send requests to this computer too, but then its name stands in Origin, or in Host if it made its name point here."""
        host, origin = self.headers.get('Host', ''), self.headers.get('Origin'); return host.split(':')[0] in ('127.0.0.1', 'localhost') and (not origin or origin == 'http://' + host)
    def answer(self, code, body=b''):
        self.send_response(code); body and self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(body))); self.end_headers(); self.wfile.write(body)
    def refuse(self, code):
        """No. What has already arrived of the body is thrown away unread, or Windows cuts the line before the other side sees the answer."""
        self.answer(code); self.close_connection = True; self.connection.settimeout(.5)
        with contextlib.suppress(OSError): self.command == 'POST' and self.rfile.read1(1 << 16)
    def do_HEAD(self): super().do_HEAD() if self.may_ask() else self.refuse(403)
    def do_GET(self):
        if not self.may_ask(): return self.refuse(403)
        # Video seeking needs byte ranges, which the standard handler does not support.
        r = self.headers.get('Range'); path = self.translate_path(self.path)
        if not (r and r.startswith('bytes=') and os.path.isfile(path)):
            with contextlib.suppress(ConnectionError): super().do_GET()      # the browser may break off a download
            return
        n = os.path.getsize(path); a, _, b = r[6:].split(',')[0].partition('-'); lo = int(a) if a else max(0, n - int(b)); hi = min(n - 1, int(b)) if (a and b) else n - 1
        if lo >= n: self.send_response(416); self.send_header('Content-Range', f'bytes */{n}'); self.send_header('Content-Length', '0'); return self.end_headers()
        self.send_response(206); self.send_header('Content-Type', self.guess_type(path)); self.send_header('Accept-Ranges', 'bytes'); self.send_header('Content-Range', f'bytes {lo}-{hi}/{n}'); self.send_header('Content-Length', str(hi - lo + 1)); self.end_headers(); left = hi - lo + 1
        with open(path, 'rb') as f:
            f.seek(lo)
            try:
                while left > 0:
                    c = f.read(min(left, 1 << 18))
                    if not c: break
                    self.wfile.write(c); left -= len(c)
            except (ConnectionError, BrokenPipeError): pass
    def do_POST(self):
        """Who asks, for what, and how much is coming: all of that is looked at before one byte of the body is read."""
        u = urllib.parse.urlparse(self.path); q = dict(urllib.parse.parse_qsl(u.query, keep_blank_values=True)); n = self.headers.get('Content-Length') or '0'; name, most = self.POSTS.get(u.path, ('', 0)); to = self.place(q.get('path', ''))
        if not self.may_ask() or name in ('save', 'join') and not to: return self.refuse(403)
        if not name: return self.refuse(404)
        if not n.isdecimal() or 'Transfer-Encoding' in self.headers: return self.refuse(411)      # no honest size
        if int(n) > most: return self.refuse(413)
        body = self.rfile.read(int(n))
        if len(body) != int(n): self.close_connection = True; return   # the browser died while sending
        try: getattr(self, name)(body, q, to)
        except ConnectionError: pass
        except Exception as e: self.say(f'[fail] {u.path} {to[0] if to else ""}: {type(e).__name__}: {e}'); self.answer(400 if isinstance(e, ValueError) else 500)
    def place(self, path):
        """The file a page wants to write, as (name in the project, full path), or None if it may not."""
        dst = os.path.abspath(os.path.join(ROOT, path))
        try: rel = os.path.relpath(dst, ROOT).replace(os.sep, '/')
        except ValueError: return None      # another drive
        return (rel, dst) if self.may_write(rel) else None
    def save(self, body, q, to):
        """was: the SHA-256 of the file as this page last read or wrote it, or 'none'. The owner's edits have rules of their own, see save_edits()."""
        if to[0] == 'film/tweaks.json':
            code, said = save_edits(to[1], body, q.get('was'))
            if code == 200: self.say(f'saved {to[0]} ({len(body)/1e6:.2f} MB)')
            return self.answer(code, json.dumps(said).encode())
        self.write(to, lambda f: f.write(body)); self.answer(200)
    def write(self, to, fill):
        """Everything goes into a new file first, which then takes the place of the old one. So nobody ever reads half a file."""
        rel, dst = to; os.makedirs(os.path.dirname(dst), exist_ok=True); part = dst + '.part'
        with open(part, 'wb') as f: fill(f); size = f.tell(); f.flush(); os.fsync(f.fileno())
        if dst.endswith('.frames') and self.server.src:
            with open(part, 'rb') as f: seal = header(f)[1]
            with open(dst + '.json', 'w', encoding='utf8') as f: json.dump(dict(want=self.server.want, files=dict(self.server.used), seal=seal), f)
        for k in range(20):   # a player that has the old file open blocks the swap for a moment
            try: os.replace(part, dst); break
            except PermissionError:
                if k == 19: raise
                time.sleep(.5)
        if FRAMES not in rel: self.say(f'saved {rel} ({size/1e6:.2f} MB)')

class View(Handler):
    """serve: the page with the three rooms gets the files it needs, and the Studio may save its edits. Nothing else of this folder can be read or written through this server.
    A recording from the Studio is only handed out to somebody who has its link, see Clips."""
    POSTS = {'/__save': ('save', 1 << 24), '/__record': ('record', 1 << 12)}
    FILES = re.compile(r'index\.html|app/.+|engine/(?!export/).+\.js|film/(?!audio/).+\.js(on)?|film/audio/(voice\.json|mix\.wav)|data/trajectories/.+\.json|media/the-message(-1080p|-1080p-small|-phone)?\.mp4(\.json)?|media/the-message\.m4a|out/film\.mp4')
    def translate_path(self, path):
        live = super().translate_path(path); rel = os.path.relpath(live, ROOT).replace(os.sep, '/')
        return os.path.join(ROOT, 'index.html') if rel == '.' else live if self.FILES.fullmatch(rel) or self.own_curves(rel) or self.server.clips.opens(rel, path) else ''      # '' is no file, so the answer is 404
    def own_curves(self, rel):
        """A curve in a folder that the owner has added to FOLDERS in film/biology.js, for example '/data/private/trajectories/'. Naming the folder there is the permission; without it private data stay closed."""
        folder, _, name = rel.rpartition('/')
        if not name.endswith('.json'): return False
        try:
            with open(os.path.join(ROOT, 'film', 'biology.js'), encoding='utf8') as f: line = re.search(r'^export const FOLDERS = \[(.*)\];', f.read(), re.M)
        except OSError: return False
        return bool(line) and folder in [x.strip('/') for x in re.findall(r'''['"]([^'"]+)['"]''', line[1])]
    def may_write(self, rel): return re.fullmatch(r'film/tweaks\.json|out/tweaks-before-\d+\.json', rel)      # the edits, and somebody else's edits that they replace
    def record(self, body, q, to):
        """The Record button. More careful than Save, because this starts a program: only a page of ours on this very computer, and a browser always says in Origin where a page comes from."""
        if self.client_address[0] not in ('127.0.0.1', '::1') or not self.headers.get('Origin'): return self.answer(403)
        code, said = self.server.clips.asked(json.loads(body)); self.answer(code, json.dumps(said).encode())
    def say(self, text): print(text, flush=True)

class Clips:
    """The Studio's Record button: the film command as a child of this server, one at a time. Every tab of the page gets a key, and only the tab that started a recording can look at it, stop it or get the link to its file.
    Nothing that a page sends reaches the command line: words are looked up in the lists here, numbers are checked and written again.
    out/clips/recording.lock belongs to the server that records and holds the choices. They stay in it after a failure or if the server ends, and so do the finished frames: the same choices then go on where it stopped, others sweep them away."""
    SHAPES, QUALITIES, SHORTEST = dict(wide='1920x1080', upright='1080x1920', small='1280x720'), dict(draft=6, film=24), 1
    WORDS = [(r'[Rr]un the (same )?command again', 'press Record again with the same choices'), (r', or say --audio "" for a silent film|,? (or )?give another file with --audio|, or say --fresh .*| or make the film without captions \(--no-captions\)', ''), (r'a smaller --size', 'the small shape'), (r', see above(\. If only the encoder of the browser .*)?| The reason is above\.', ''), (r'\. press', '. Press'), (r' Its frames are kept: .*', ' Record again for the new sound.')]      # the last one: here the frames of a finished film are not kept
    def __init__(self): self.lock, self.keys, self.links, self.job, self.film = threading.RLock(), collections.deque(maxlen=200), {}, None, [sys.executable, os.path.abspath(__file__), 'film']
    def shots(self): return [f[:-3] for f in os.listdir(os.path.join(ROOT, 'film', 'shots')) if re.fullmatch(r'[a-z][a-z0-9_-]*\.js', f)]
    def opens(self, rel, path): return rel in self.links and dict(urllib.parse.parse_qsl(urllib.parse.urlparse(path).query)).get('key') == self.links[rel]
    def asked(self, o):
        """(status, answer) for one question of a page: do = key, look, start or stop."""
        do, key = (str(o.get(k, '')) for k in ('do', 'key')) if isinstance(o, dict) else ('', '')
        with self.lock:
            if do == 'key': self.keys.append(secrets.token_urlsafe(24)); return 200, dict(key=self.keys[-1])
            j = self.job if self.job and self.job.key == key else None
            if key not in self.keys and not j: return 403, dict(why='This page is not known here. Reload it.')
            if do == 'start': return self.start(key, o)
            if do == 'stop' and j: self.stop(j)
            return (200, self.facts(j)) if do in ('look', 'stop') else (400, dict(why='Nobody here knows what that means.'))
    def facts(self, j):
        if not j: return dict(state='none')
        n, now = j.had + j.seen, time.time(); left = (j.beat - j.first) / (j.seen - j.start) * (j.all - n) - (now - j.beat) if j.seen > j.start and j.beat - j.first > 3 else None      # from the speed of this recording, and only after some seconds of it
        return dict(state=j.state, step=j.step, done=n, all=j.all, left=left and max(0, round(left)), seconds=round((j.end or now) - j.t0), file=j.rel, path=os.path.join(ROOT, *j.rel.split('/')), link=f'{j.rel}?key={self.links[j.rel]}' if j.rel in self.links else '', why=j.why, notes=j.notes[:3], want=j.want, kept=j.kept)
    def start(self, key, o):
        shot, shape, quality, a, b, D = str(o.get('shot')), str(o.get('shape')), str(o.get('quality')), o.get('from'), o.get('to'), duration()
        if shot not in self.shots() or shape not in self.SHAPES or quality not in self.QUALITIES: return 400, dict(why='There is no such shot, shape or quality.')
        if not (type(a) in (int, float) and type(b) in (int, float) and 0 <= a and b <= D and b - a > self.SHORTEST - .001): return 400, dict(why=f'From and to are seconds of the film, between 0 and {D:g}, and at least {self.SHORTEST} second apart.')      # also says no to NaN and to endless numbers
        if self.job and self.job.state == 'running': return 409, dict(why='A recording is already running. One at a time.' if self.job.key == key else 'Another tab of Soma is recording. One at a time: wait until it is finished, or stop it there. If that tab is closed, press Ctrl+Shift+T to bring it back, or close the window of Soma to end the recording.')
        hold, before = only_one(os.path.join(ROOT, 'out', 'clips', 'recording.lock'), '')
        if not hold: return 409, dict(why='Another Soma window is recording. One at a time: wait until it is finished, or stop it there.')
        try: old = json.loads(before); old = old if isinstance(old, dict) else {}
        except ValueError: old = {}
        want = dict(shot=shot, shape=shape, quality=quality, a=f'{a:.3f}'.lstrip('-'), b=f'{b:.3f}'); rel = str(old.get('file')); same = old.get('want') == want and not os.path.exists(os.path.join(ROOT, rel))
        self.sweep(old, frames=not same)
        if not same: there = [re.match(rf'(?:out-clips-)?{shot}-{shape}-(\d+)(?!\d)', f) for d in ('clips', 'frames') if os.path.isdir(os.path.join(ROOT, 'out', d)) for f in os.listdir(os.path.join(ROOT, 'out', d))]; rel = f'out/clips/{shot}-{shape}-{max([int(m[1]) for m in there if m], default=0) + 1}.mp4'
        temp = tempfile.mkdtemp(prefix='soma-record-'); note = dict(file=rel, want=want, temp=os.path.basename(temp)); hold.truncate(0); hold.write(json.dumps(note)); hold.flush()      # the browsers keep their profiles in temp, and whoever is stopped cannot tidy up any more
        try: p = subprocess.Popen([*self.film, '--from', want['a'], '--to', want['b'], '--size', self.SHAPES[shape], '--samples', str(self.QUALITIES[quality]), '--out', rel], cwd=ROOT, env={**os.environ, 'TEMP': temp, 'TMP': temp, 'TMPDIR': temp, 'SOMA_TELL': '0'}, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, encoding='utf-8', errors='replace', **(dict(creationflags=subprocess.CREATE_NO_WINDOW) if os.name == 'nt' else dict(start_new_session=True)))
        except OSError as e: self.sweep(note); hold.truncate(0); hold.close(); return 500, dict(why=f'The recording could not be started: {e.strerror or e}.')
        j = self.job = types.SimpleNamespace(key=key, rel=rel, note=note, hold=hold, p=p, tie=leash(p), state='running', step='start', had=0, seen=0, start=0, all=0, first=0, beat=0, t0=time.time(), end=0, why='', notes=[], want=dict(shot=shot, shape=shape, quality=quality, **{'from': a, 'to': b}), kept=0, lines=collections.deque(maxlen=40), fails=[])
        threading.Thread(target=self.follow, args=(j,), daemon=True).start(); print(f'recording {rel}', flush=True); return 200, self.facts(j)
    def follow(self, j):
        """One thread for each recording: listens to the film command until it ends."""
        with j.p.stdout as said:
            for line in said:
                with self.lock: self.hear(j, line.strip())
        code = j.p.wait()
        with self.lock:
            if j.state != 'running': return      # stopped: that is all cleared up already
            self.cut(j); ok = code == 0 and os.path.isfile(os.path.join(ROOT, j.rel)); j.end = time.time(); drawn = os.path.join(ROOT, FRAMES, self.name(j.note)); j.kept = 0 if ok or not os.path.isdir(drawn) else sum(int(m[2]) - int(m[1]) for m in (re.search(r'(\d+)-(\d+)\.frames$', f) for f in os.listdir(drawn)) if m)
            if ok: self.links[j.rel] = secrets.token_urlsafe(24)
            else: j.why = self.reason(j)
            self.sweep(j.note, frames=not j.kept)
            if not j.kept: j.hold.truncate(0)
            j.hold.close(); j.state = 'done' if ok else 'failed'; print(f'{j.rel}: ' + ('finished' if ok else 'not finished. ' + j.why), flush=True)
    def hear(self, j, line):
        """What the film command says, as numbers for the page."""
        own = not re.match(r'\[\d+\] ', line); line = re.sub(r'^\[\d+\] ', '', line); now = time.time()      # [1] stands before the lines of a worker
        plan = re.match(r'(\d+) frames in \d+ files\. To draw: (\d+) ', line); seen = re.match(r'(\d+)/\d+ frames, ', line)
        if plan: j.all = int(plan[1]); j.had = j.all - int(plan[2])
        elif seen:
            j.seen = int(seen[1]); j.beat = now; j.step = 'draw' if j.had + j.seen < j.all else 'encode'
            if not j.first: j.first, j.start = now, j.seen
        elif line.startswith('encoded '): j.step = 'encode'
        elif line.startswith('boxes: '): j.step = 'check'
        elif line.startswith('[warn] '): t = self.plain(line[7:]); own and t not in j.notes and j.notes.append(t)
        elif line.startswith('[fail] '): j.fails.append(re.sub(r'^(\w*Error: )?', '', line[7:]))
        elif line and not re.match(r'at .*(https?://|<anonymous>)|\S+\.report\.json: ', line): j.lines.append(line)
    def plain(self, text):
        for a, b in self.WORDS: text = re.sub(a, b, text)
        return text
    def reason(self, j):
        """Why there is no film: the last words of the film command, without what only helps at a command line, and before them what kind of trouble it is."""
        said = j.lines[-1] if j.lines else ''; said = '. '.join(filter(None, (j.fails[-1], said))) if j.fails and (not said or 'above' in said) else said or 'nothing'
        kind = next((t for k, t in ((r'film/tweaks\.json', 'The edits that the Studio has saved cannot be read.'), (r'[Nn]o H\.264 encoder|cannot write AAC|in software|cannot draw Soma', 'This computer cannot write this kind of video.'), (r'the disk is', 'There is not enough room on the disk.'), (r'another voice|voice\.json|audio/|no soundtrack|[Mm]ix again|the voice or the mix|captions', 'The sound and the words on the screen do not fit this film.'), (r'browser found', 'Soma found no browser to draw with.')) if re.search(k, said)), 'The recording ended with an error.')
        said = self.plain(said); return f'{kind} The film command says: {said[:900]}' + ('' if said.endswith('.') else '.')
    def cut(self, j):
        """End the film command and everything it has started, at once."""
        if j.tie: import ctypes; c = ctypes.windll.kernel32.CloseHandle; c.argtypes = [ctypes.c_void_p]; c(j.tie); j.tie = None
        elif os.name == 'nt': j.p.poll() is None and subprocess.run(['taskkill', '/F', '/T', '/PID', str(j.p.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
        else:
            with contextlib.suppress(OSError): os.killpg(j.p.pid, 9)
        with contextlib.suppress(subprocess.TimeoutExpired): j.p.wait(20)
    def stop(self, j, keep=False):
        if j.state != 'running': return
        self.cut(j); j.state, j.end = 'stopped', time.time(); self.sweep(j.note, frames=not keep)
        if not keep: j.hold.truncate(0)
        j.hold.close(); print(f'{j.rel}: stopped', flush=True)
    def close(self):
        """The server ends: so does the recording. Its finished frames stay for the next time."""
        with self.lock: self.job and self.stop(self.job, keep=True)
    def name(self, note): return 'out-clips-' + str(note.get('file'))[10:-4]      # the folder that the film command makes of --out
    def sweep(self, note, frames=True):
        """Take away what a recording leaves behind, never a finished film. frames: also what could be used again."""
        rel, temp = str(note.get('file')), str(note.get('temp')); film = os.path.join(ROOT, rel)
        if not re.fullmatch(r'out/clips/[a-z][a-z0-9_-]*-\d+\.mp4', rel) or not re.fullmatch(r'soma-record-\w+', temp): return      # not written by us
        for d in (os.path.join(tempfile.gettempdir(), temp), *([os.path.join(ROOT, FRAMES, self.name(note)), os.path.join(ROOT, FRAMES, 'code', self.name(note))] if frames else [])):
            for _ in range(20):      # Windows holds the files of a program that was just ended for a moment longer
                shutil.rmtree(d, ignore_errors=True)
                if not os.path.isdir(d): break
                time.sleep(.2)
        for f in ((os.path.join(ROOT, FRAMES, self.name(note) + '.lock'), film[:-4] + '.unchecked.mp4', *(() if os.path.isfile(film) else (film + '.report.json',))) if frames else ()):
            with contextlib.suppress(OSError): os.remove(f)

class Jobs(Handler):
    """The server of one hidden browser. It hands out the whole project and takes the finished work, so it only listens to the page that run() opened: that page has the key in its address, and a cookie
    carries it from there to everything the page loads and sends."""
    POSTS = {'/__save': ('save', 1 << 30), '/__join': ('join', 1 << 27), '/__next': ('next', 1 << 16), **dict.fromkeys(('/__beat', '/__log', '/__done', '/__note'), ('tell', 1 << 24))}
    first = False
    def may_ask(self):
        u = urllib.parse.urlparse(self.path); self.first = u.path == '/render.html' and dict(urllib.parse.parse_qsl(u.query)).get('key') == self.server.key
        return super().may_ask() and (self.first or 'soma=' + self.server.key in (self.headers.get('Cookie') or '').split('; '))
    def end_headers(self):
        if self.first: self.send_header('Set-Cookie', f'soma={self.server.key}; Path=/; HttpOnly; SameSite=Strict')
        super().end_headers()
    def translate_path(self, path):
        live = super().translate_path(path); src, draws = self.server.src, self.server.want
        if not src: return live
        rel = os.path.relpath(live, ROOT).replace(os.sep, '/')
        if not draws and not rel.endswith(('.js', '.json')): return live      # the encoder reads the sound and the stored frames
        cold = frozen(src, rel)
        if draws and self.command == 'GET': self.server.used[rel] = sha(cold)
        return cold
    def may_write(self, rel): return rel.startswith(('out/', 'film/audio/', 'media/')) or rel == 'film/tweaks.json'
    def say(self, text): self.server.events.put(('log', text))
    def tell(self, body, q, to):
        kind = self.path[3:]; self.server.events.put((kind, int(body) if kind == 'beat' else body.decode('utf8', 'replace') if kind == 'log' else json.loads(body) if kind == 'note' else json.loads(body)['ok'])); self.answer(200)
    def next(self, body, q, to): self.answer(200, json.dumps(self.server.feed() if self.server.feed else None).encode())
    def join(self, body, q, to):
        """body = [[file, first byte, bytes], ...]: put the finished film together straight from the disk."""
        def fill(f):
            for name, at, n in json.loads(body):
                piece = os.path.abspath(os.path.join(ROOT, name))
                if not piece.startswith(os.path.join(ROOT, 'out') + os.sep): raise PermissionError(name)
                with open(piece, 'rb') as g:
                    g.seek(at)
                    while n: c = g.read(min(n, 1 << 22)); n -= len(c); f.write(c); assert c, name + ' is too short'
        if to[0].startswith('film/'): return self.answer(403)
        self.write(to, fill); self.answer(200)

def shaders(job, prof, keep=False):
    """Compiled shaders of the last good run of the same scene, so stills, sheets and tests start seconds sooner. Every run still gets a new, clean browser profile:
    only this one folder is handed on. The film render never uses it. Any trouble here only means that the shaders are compiled again. SOMA_FRESH=1 turns it off."""
    if job['mode'] not in ('still', 'sheet', 'script') or os.environ.get('SOMA_FRESH'): return
    name = str(job.get('scene') or job.get('script') or 'sheet') + ''.join('-' + str(x) for x in (job.get('only') or [])) + '-' + str((job.get('args') or {}).get('scene', ''))
    home = os.path.join(tempfile.gettempdir(), 'soma-shaders', ''.join(c if c.isalnum() else '_' for c in name)[-80:]); here = os.path.join(prof, 'Default', 'GPUCache')
    if not keep:
        try:
            if os.path.isdir(home): shutil.copytree(home, here)
        except (OSError, shutil.Error): shutil.rmtree(here, ignore_errors=True)
        return
    new = f'{home}.{os.getpid()}.new'; old = f'{home}.{os.getpid()}.old'
    try:
        if not os.path.isdir(here) or sum(os.path.getsize(os.path.join(here, f)) for f in os.listdir(here)) > 64e6: return
        os.makedirs(os.path.dirname(home), exist_ok=True); shutil.copytree(here, new)
        if os.path.isdir(home): os.replace(home, old)
        os.replace(new, home)
    except (OSError, shutil.Error): pass
    finally: shutil.rmtree(new, ignore_errors=True); shutil.rmtree(old, ignore_errors=True)

def run(job, timeout=600, tag='', src=None, want=None, beat=None, note=None, feed=None, probe=None, card=None):
    """Run one job in its own hidden browser. Returns True on success. beat(n), note(facts): what the page tells us; feed(): what it asks for; probe: watches its memory; card: the graphics card for it, see tools/onecard.c."""
    srv = Server(src=src, want=want); srv.feed = feed; threading.Thread(target=srv.serve_forever, daemon=True).start(); prof = p = ok = None; name = tag.strip(' []') or job['mode']
    try:
        prof = tempfile.mkdtemp(prefix='soma-'); shaders(job, prof); url = f'http://127.0.0.1:{srv.server_port}/render.html?key={srv.key}&job=' + urllib.parse.quote(json.dumps(job))
        args = [browser(), '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--ignore-gpu-blocklist', '--force_high_performance_gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required', '--disable-gpu-watchdog', f'--user-data-dir={prof}']
        if os.name == 'nt': args.append('--use-angle=d3d11')
        elif hasattr(os, 'geteuid') and os.geteuid() == 0: args += ['--no-sandbox', '--disable-dev-shm-usage']      # as root, as on rented computers, Chromium does not start with its sandbox
        args += os.environ.get('SOMA_FLAGS', '').split()
        if job.get('probe'): args.append('--enable-precise-memory-info')   # else the browser rounds the JavaScript heap
        p = subprocess.Popen(args + [url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=None if card is None else dict(os.environ, SOMA_CARD=card)); last = time.time()
        if probe: probe.watch(name, p.pid)
        while ok is None:
            try:
                kind, v = srv.events.get(timeout=1); last = time.time()
                if kind == 'log': print(f'{tag}{v}', flush=True)
                elif kind == 'beat':
                    if beat: beat(v)
                elif kind == 'note':
                    if note: note(v)
                else: ok = v
            except queue.Empty:
                if p.poll() is not None: print(f'{tag}browser exited early'); ok = False
                elif STOP.is_set(): ok = False
                elif time.time() - last > timeout: print(f'{tag}no activity for {timeout} s, giving up'); ok = False
    finally:
        def end():
            if os.name == 'nt': subprocess.run(['taskkill', '/F', '/T', '/PID', str(p.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=60)
            else: p.terminate()
        for step in (lambda: probe and probe.forget(name), lambda: p and end(), srv.shutdown, srv.server_close, lambda: time.sleep(.2), lambda: ok and shaders(job, prof, keep=True), lambda: prof and shutil.rmtree(prof, ignore_errors=True)):
            try: step()      # each one, even if the one before it failed
            except Exception as e: print(f'{tag}[warn] while closing the browser: {type(e).__name__}: {e}', flush=True)
    return ok

def main():
    A = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); S = A.add_subparsers(dest='cmd', required=True)
    s = S.add_parser('serve'); s.add_argument('--port', type=int, default=8080); s.add_argument('--open', action='store_true', help='also open it in your browser')
    s = S.add_parser('still'); s.add_argument('scene'); s.add_argument('--cam', default='wide'); s.add_argument('--t', default='0'); s.add_argument('--params', action='append', help='name=value, or JSON; repeat for several variants'); s.add_argument('--size', default='1280x720'); s.add_argument('--samples', type=int, default=16); s.add_argument('--shutter', type=float); s.add_argument('--cols', type=int); s.add_argument('--out', default='out/still.png')
    s = S.add_parser('sheet'); s.add_argument('--from', dest='a', type=float, default=0); s.add_argument('--to', dest='b', type=float); s.add_argument('--n', type=int, default=16); s.add_argument('--at', help='comma separated times instead of a range'); s.add_argument('--cols', type=int, default=4); s.add_argument('--size', default='640x360'); s.add_argument('--samples', type=int, default=12); s.add_argument('--out', default='out/sheet.png'); s.add_argument('--film', default='film/film.js'); s.add_argument('--only', help='comma separated shot ids'); s.add_argument('--no-overlay', action='store_true')
    s = S.add_parser('script'); s.add_argument('script'); s.add_argument('--args', default='{}'); s.add_argument('--timeout', type=int, default=900)
    s = S.add_parser('film'); s.add_argument('--out', help='default out/film.mp4'); s.add_argument('--size', help='default 1920x1080'); s.add_argument('--fps', type=int, default=60); s.add_argument('--samples', type=int, help='default 24'); s.add_argument('--from', dest='a', type=float); s.add_argument('--to', dest='b', type=float); s.add_argument('--workers', type=int, default=3); s.add_argument('--qp', type=int, help='even quality everywhere: 20 = larger and finer, 28 = smaller. A new number only encodes again, if the frames were kept. Default 24 (ffmpeg: 28 above 1920x1080, 17 for libx264)'); s.add_argument('--no-captions', action='store_true'); s.add_argument('--audio', nargs='?', const='', default='film/audio/mix.wav', help='without a file: a silent film')      # Windows PowerShell drops an empty "", so the word alone must do
    s.add_argument('--part', metavar='K/N', help='only draw part K of N and store it, for several computers. No encoding')
    s.add_argument('--encoder', default='browser', choices=['browser', 'auto', 'h264_nvenc', 'hevc_nvenc', 'libx264', 'libx265'], help='browser (default), or one of ffmpeg: auto takes what works here. Needed for 4K'); s.add_argument('--preset', help='how much work ffmpeg does for each picture, see tools/encode.py'); s.add_argument('--bits', type=int, choices=[8, 10], help='with ffmpeg: 8 or 10 bit for each level. Default: 10 for HEVC above 1920x1080, else 8. H.264 always has 8'); s.add_argument('--ffmpeg', help='where ffmpeg is. Default: the variable SOMA_FFMPEG, else what the system finds')
    s.add_argument('--follow', action='store_true', help='with ffmpeg: encode while the frames are being drawn'); s.add_argument('--delete-behind', action='store_true', help='with ffmpeg: REMOVE each file of frames when its pictures are in the encoder. Saves the disk; if the encode fails, everything has to be drawn again'); s.add_argument('--guess', type=int, metavar='N', help='make no film: draw N short pieces spread over it, encode them and work out how large it will be'); s.add_argument('--cards', help='graphics cards for the browsers, for example 0,1. Needs tools/onecard.c, see tools/render-there.py')
    s.add_argument('--segment', type=float, default=1, help='seconds of film in one file of frames'); s.add_argument('--restart', type=int, default=40, help='files a browser draws before it is replaced by a fresh one'); s.add_argument('--fresh', action='store_true', help='draw everything again'); s.add_argument('--keep-frames', action='store_true', help='do not delete the stored frames at the end'); s.add_argument('--probe', action='store_true', help='measure memory and living WebGL objects'); s.add_argument('--film', default='film/film.js'); s.add_argument('--args', default='', help='"mode=transitions only=3,9 half=1"')
    a = A.parse_args()
    if a.cmd == 'serve':
        try: srv = Server(a.port, kind=View)
        except OSError:
            if running(a.port):
                print(f'Soma is already running in another window: http://127.0.0.1:{a.port}/', flush=True); a.open and webbrowser.open(f'http://127.0.0.1:{a.port}/'); return
            sys.exit(f'Port {a.port} is already in use by another program. Close it, or choose another number: python tools/soma.py serve --port {a.port + 1}')
        print(f'Soma: http://127.0.0.1:{srv.server_port}/  (Ctrl+C stops)', flush=True)
        if a.open: webbrowser.open(f'http://127.0.0.1:{srv.server_port}/')
        try: srv.serve_forever()
        except KeyboardInterrupt: pass
        finally: srv.clips.close()
        return
    if a.cmd == 'still':
        P = [options(p) for p in (a.params or ['{}'])]; cells = [dict(t=float(t), cam=c, params=p) for p in P for c in a.cam.split(',') for t in a.t.split(',')]
        ok = run(dict(mode='still', scene=a.scene, cells=cells, size=a.size, samples=a.samples, shutter=a.shutter, cols=a.cols, out=a.out))
    elif a.cmd == 'sheet':
        T = [float(x) for x in a.at.split(',')] if a.at else [a.a + ((a.b if a.b is not None else duration()) - a.a) * i / max(1, a.n - 1) for i in range(a.n)]
        ok = run(dict(mode='sheet', film=a.film, only=a.only.split(',') if a.only else None, overlay=not a.no_overlay, times=T, cols=a.cols, size=a.size, samples=a.samples, out=a.out))
    elif a.cmd == 'script': ok = run(dict(mode='script', script=a.script, args=options(a.args)), timeout=a.timeout)
    else: ok = film(a)
    sys.exit(0 if ok else 1)

def duration():
    with open(os.path.join(ROOT, 'film', 'timing.json'), encoding='utf8') as f: return json.load(f)['duration']

def sha(path):
    """Short number for one file. For the Studio's edits only the parts that reach the picture count."""
    try:
        with open(path, 'rb') as f: b = f.read()
    except OSError: return None
    if path.endswith('tweaks.json'):
        try: j = json.loads(b); b = json.dumps({k: j.get(k) or {} for k in ('palette', 'scenes', 'shots', 'handoffs')}, sort_keys=True).encode()
        except ValueError: pass
    return hashlib.sha256(b).hexdigest()[:20]

COLD, COLD_LOCK = set(), threading.Lock()
def frozen(src, rel):
    """The frozen copy of one file. What lies outside the folders that freeze() copies (a test film that imports its neighbour) is copied the first time anybody asks for it, and what is not there
    at that moment stays missing. So one render never sees two versions of a file, and the next one can tell whether it changed."""
    cold, live = os.path.join(src, rel), os.path.join(ROOT, rel)
    with COLD_LOCK:
        if cold not in COLD:
            if not os.path.isfile(cold) and os.path.isfile(live): os.makedirs(os.path.dirname(cold), exist_ok=True); shutil.copyfile(live, cold)
            COLD.add(cold)
    return cold

def freeze(dst, extra=()):
    """A copy of all code and data the picture is made of. The whole film is drawn from it, so edits during the render cannot mix in."""
    shutil.rmtree(dst, ignore_errors=True); files = ['render.html', *(f for f in extra if os.path.isfile(os.path.join(ROOT, f)))]
    for top in ('engine', 'film', os.path.join('data', 'trajectories')):
        for d, _, names in os.walk(os.path.join(ROOT, top)): files += [os.path.relpath(os.path.join(d, n), ROOT) for n in names if n.endswith(('.js', '.json'))]
    for f in files: os.makedirs(os.path.dirname(os.path.join(dst, f)), exist_ok=True); shutil.copy2(os.path.join(ROOT, f), os.path.join(dst, f))

def only_one(path, film):
    """Two commands for the same film would throw away each other's frames. The system lets go of this lock when the process ends, however it ends. Returns (lock, the film that used this folder before)."""
    os.makedirs(os.path.dirname(path), exist_ok=True); f = open(path, 'a+', encoding='utf-8', errors='replace')
    try:
        if os.name == 'nt': import msvcrt; f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        else: import fcntl; fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError: f.close(); return None, ''
    f.seek(0); before = f.read().strip(); f.truncate(0); f.write(film); f.flush(); return f, before

def header(f):
    """(header, seal) of an open file of frames: uint32 length, JSON, SHA-256 of this JSON. ValueError if one bit of it is wrong. The JSON holds the checksum of every frame, so the seal stands for the whole file."""
    b = f.read(struct.unpack('>I', f.read(4))[0]); seal = f.read(32)
    if seal != hashlib.sha256(b).digest(): raise ValueError('the header is damaged')
    return json.loads(b), seal.hex()

def fault(path, want, r, src, known):
    """Why this file of frames cannot be used, or None: is it whole, for exactly these frames, and made with today's settings from files that are still the same? Every frame is checked against its checksum.
    What is asked of the header is the same as in readFrames() of engine/export/film-export.js. Change both together, or the encoder refuses a file that is never drawn again."""
    try:
        with open(path + '.json', encoding='utf8') as f: made = json.load(f)
        with open(path, 'rb') as f:
            if made['want'] != want: return 'made by an older version' if dict(made['want'], form=FORM) == want else 'made for other settings'
            h, seal = header(f); W, H = map(int, want['size'].split('x'))
            if seal != made['seal']: return 'beside the note of another file'      # the note says with which settings and code the frames were made, so it may not be about others
            if json.dumps([h[k] for k in ('form', 'W', 'H', 'fps', 'clip', 'frames')]) != json.dumps([FORM, W, H, want['fps'], r['clip'], list(range(r['a'], r['b']))]): return 'made for other settings'      # as text, like the encoder: true is not 1 there
            for k, v in made['files'].items():
                if k not in known: known[k] = sha(frozen(src, k))
                if known[k] != v: return 'made from older code or data'
            if not len(h['bytes']) == len(h['sums']) == len(h['frames']) or not all(type(n) is int and n > 0 for n in h['bytes']) or f.tell() + sum(h['bytes']) != os.path.getsize(path) or not all(hashlib.sha256(f.read(n)).hexdigest()[:32] == s for n, s in zip(h['bytes'], h['sums'])): return 'damaged'
        return None
    except FileNotFoundError: return 'without its .json' if os.path.isfile(path) else 'missing'
    except (OSError, ValueError, KeyError, TypeError, struct.error): return 'damaged'

def card(path):
    """The graphics card that drew this file of frames, or None for files from before this was written down."""
    try:
        with open(path, 'rb') as f: return header(f)[0].get('gpu')
    except (OSError, ValueError, struct.error): return None

def edits(root=ROOT):
    """The Studio's saved edits, as the film uses them, with a short number that identifies them."""
    try:
        with open(os.path.join(root, 'film', 'tweaks.json'), encoding='utf-8-sig', errors='replace') as f: j = json.load(f)   # like a browser: a mark at the start or a letter in an old encoding does not make the edits unreadable
    except (OSError, ValueError): j = {}
    parts = {k: j.get(k) or {} for k in ('palette', 'scenes', 'shots', 'handoffs')}
    return dict(schema=j.get('schema', 'soma.tweaks/1'), id=hashlib.sha256(json.dumps(parts, sort_keys=True).encode()).hexdigest()[:12], parts=parts, meta=j.get('meta') or {})

def wav(path):
    """What is in a WAV file: dict(seconds, rate, channels, bits). ValueError with the reason if the encoder could not use all of it: the forms are the ones that engine/audio/wav.js reads."""
    with open(path, 'rb') as f:
        h, form = f.read(12), None
        if h[:4] != b'RIFF' or h[8:] != b'WAVE': raise ValueError('is not a WAV file')
        while True:
            h = f.read(8)
            if len(h) < 8: raise ValueError('is a WAV file without sound in it')
            n = struct.unpack('<I', h[4:])[0]
            if h[:4] == b'data': break
            b = f.read(n + n % 2)
            if h[:4] == b'fmt ' and len(b) >= 16: form = struct.unpack('<HHIIHH', b[:16]); form = (struct.unpack('<H', b[24:26])[0] if form[0] == 0xFFFE and len(b) >= 26 else form[0], *form[1:])      # 0xFFFE: the real kind comes later
        if not form: raise ValueError('is a WAV file that does not say what is in it')
        kind, channels, rate, _, block, bits = form
        if (kind, bits) not in ((1, 16), (1, 24), (3, 32)): raise ValueError(f'holds sound of a kind that cannot be read here (kind {kind}, {bits} bit). Save it as WAV, PCM, 24 bit')
        if channels not in (1, 2): raise ValueError(f'has {channels} channels. The film needs one or two')
        if rate not in (44100, 48000): raise ValueError(f'has {rate} samples a second. The film needs 48000')
        if block != channels * bits // 8: raise ValueError('is damaged at its beginning')
        there = os.path.getsize(path) - f.tell()
        if n > there: raise ValueError(f'is cut short: it should last {n / block / rate:.2f} s, and {there / block / rate:.2f} s of it are there')
        return dict(seconds=n // block / rate, rate=rate, channels=channels, bits=bits)

def origin(a, copy=None, src=None):
    """Was this mix made with the voice that the captions follow, and with the layers beside it? (what does not fit, what nobody can tell), one of them or both None.
    render-audio.js writes into made.json, next to the mix, the numbers of all files that went in (engine/audio/made.js). File times say nothing: a copy of the project changes them. copy: look at this copy of the mix. src: where the captions come from."""
    mix = os.path.join(ROOT, a.audio); near = lambda n: os.path.join(os.path.dirname(mix), n); again = 'Mix again (film/audio/render-audio.js) or give another file with --audio'
    try:
        with open(near('made.json'), encoding='utf8') as f: note = json.load(f)['mix']
        mine, parts = note['files'][os.path.basename(mix)], note['from']['files']; voice = parts['voice.json']
    except (OSError, ValueError, KeyError, TypeError): return None, f'there is no note (made.json) which voice is in {a.audio}, so nobody can tell whether the captions match the sound. Listen to it, or mix again (film/audio/render-audio.js)'
    if sha(copy or mix) != mine: return f'{a.audio} is not the file that made.json beside it describes, so it is unknown which voice is in it. {again}', None
    if sha(os.path.join(src or ROOT, 'film', 'audio', 'voice.json')) != voice: return f'{a.audio} was made with another voice than film/audio/voice.json has now, so the captions would not match the sound. {again}', None
    other = [n for n, was in parts.items() if n != 'voice.json' and sha(near(n)) not in (None, was)]      # what is not on this computer proves nothing
    return (f'{", ".join(other)} changed after {a.audio} was made, so the film would have the old sound. {again}' if other else None), None

def sound(a, until, copy=None, src=None):
    """A sound mix that can be read, belongs to this voice and lasts until the last picture ends (until, in seconds): what is wrong with it, or None. copy, src: as in origin()."""
    if not a.audio: return None
    mix = os.path.join(ROOT, a.audio)
    if not os.path.isfile(mix): return f'no soundtrack at {a.audio}. Make it first, or say --audio "" for a silent film'
    try: n = wav(copy or mix)['seconds']
    except (OSError, ValueError) as e: return f'{a.audio} {e if isinstance(e, ValueError) else f"cannot be read: {e}"}. Mix again (film/audio/render-audio.js), give another file with --audio, or say --audio "" for a silent film'
    if n < until - .05: return f'{a.audio} ends at {n:.2f} s, but the film needs sound until {until:.2f} s: the rest would be silent. Mix again, or say --audio "" for a silent film'
    if n > duration() + .05 and a.film == 'film/film.js': return f'{a.audio} lasts {n:.2f} s, but the film lasts {duration():.2f} s, so they do not belong together. Mix again, or give another file with --audio'
    return origin(a, copy, src)[0]

def room(frames, total, pixels, each=None, samples=24, film=None):
    """(GB needed, GB free). Stored 1080p frames of this film were measured at 1.4 to 1.7 MB of 3.1 (24 samples), up to 64% at 6 samples, because few samples leave more noise. Until our own frames tell us better we count 60% and 70%.
    The encoded picture is on the disk twice for a moment. With --qp 24 a change of scene at 1080p took 0.16 MB for each picture, so 0.2 are counted. 1 GB stays free. film: GB for the encoded picture, if ffmpeg makes it."""
    return (frames * (each or pixels * 1.5 * (.6 if samples >= 16 else .7)) + (total * pixels * .1 * 2 if film is None else film * 1e9)) / 1e9 + 1, shutil.disk_usage(ROOT).free / 1e9

class Work:
    """The drawing. Each worker is a hidden browser that asks for one file of frames after the other, because building the scenes takes much longer than starting a file.
    todo: files nobody has. busy: file -> the browser that has it, as (worker, something only this browser has). No worker ever ends, or starts its next browser, with a file still in busy: the others would wait for it for ever.
    old: file -> bytes of the outdated file on the disk that it will replace."""
    def __init__(self, a, base, want, plan, check, src, probe, report):
        self.a, self.base, self.want, self.plan, self.check, self.src, self.probe, self.report = a, base, want, plan, check, src, probe, report; self.lock, self.busy, self.old, self.tries = threading.Lock(), {}, {}, collections.Counter(); self.row = 0; self.stored, self.trouble, self.reason = [0, 0], '', ''; self.turn = threading.Semaphore(max(1, int(os.environ.get('SOMA_BROWSERS') or a.workers)))      # on a computer that is shared, workers can take turns: SOMA_BROWSERS=1
        self.film, self.far, self.reach, self.cards = None, None, 0, a.cards.split(',') if getattr(a, 'cards', None) else [None]; self.rows, self.dead = collections.Counter(), set(); self.size = lambda r: os.path.getsize(os.path.join(ROOT, base['dir'], r['name']))      # far: the encoder that works at the same time (--follow). reach: how many files the drawing may be ahead of it, 0: no limit. rows: tries in a row that failed on each card. dead: cards that only failed and are not used any more
    def take(self, last, who):
        """The file right behind the worker's last one, because that scene is already built. Else the start of a block nobody is coming to, else the middle of the longest block."""
        blocks = []
        if self.far:      # somebody waits for the files in the order of the film. Every browser then builds every scene, about 15 s for the whole film (measured)
            if not self.todo: return None
            i = min(self.todo)
        elif last + 1 in self.todo: i = last + 1
        else:
            for i in sorted(self.todo): blocks[-1].append(i) if blocks and blocks[-1][-1] == i - 1 else blocks.append([i])
            if not blocks: return None
            free = [b for b in blocks if b[0] - 1 not in self.busy]; b = max(free or blocks, key=len); i = b[0 if free else len(b) // 2]
        self.todo.discard(i); self.busy[i] = who; return i
    PATIENCE = 240
    def ahead(self):
        """Must the drawing wait for the encoder? None: yes, but it is not the encoder's fault, because it waits for a file that a browser still has. That one may hang, and run() gives it five minutes."""
        with self.lock: far = bool(self.todo) and min(self.todo) >= self.far.taken + self.reach; return None if far and min(self.todo | set(self.busy)) <= self.far.taken + 1 else far
    def settle(self, who, i):
        """Is the file that this browser was drawing really there? Only this one counts as failed if not."""
        r, size, k = self.plan[i], 0, who[0]
        try: why = self.check(r); size = 0 if why else self.size(r)
        except Exception as e: why = f'could not be checked, {type(e).__name__}: {e}'
        with self.lock:
            if self.busy.get(i) != who: return      # looked at already
            del self.busy[i]
            if STOP.is_set(): return
            c = self.cards[k % len(self.cards)]; alone = len(set(self.cards) - self.dead) == 1; most = max(6, 2 * math.ceil(self.a.workers / len(self.cards))) if self.far or len(self.cards) > 1 else 6; many = 4 if alone else most + 4      # when a card fails for a moment, all of its browsers fail at once
            if why and c in self.dead: self.todo.add(i); return
            if why: self.row += 1; self.rows[c] += 1; self.tries[i] += 1; print(f'[{k}] {r["name"]}: {why}, try {self.tries[i]} of {many}', flush=True); (self.bad.append(r['name']) if self.tries[i] >= many else self.todo.add(i))
            if why and self.far and self.tries[i] >= many: self.halt(f'{r["name"]} failed {"four" if many == 4 else many} times, and the encoder waits for exactly this file. Finished frames are kept')
            if why and alone and self.row >= most: self.halt(f'{"six" if most == 6 else most} tries in a row failed, so it is not one bad file. The reason is above. Finished frames are kept')
            if why and not alone and self.rows[c] >= most: self.dead.add(c); self.tries.clear(); self.row = 0; self.report['drawing']['cardsGivenUp'] = sorted(self.dead); print(f'[warn] graphics card {c} failed {most} times in a row, so the other cards draw the film without it', flush=True)
            if why: return
            self.far and self.far.ready(r)
            self.row = self.rows[c] = 0; self.stored[0] += r['b'] - r['a']; self.stored[1] += size; rest = self.todo | set(self.busy); left = sum(self.plan[j]['b'] - self.plan[j]['a'] for j in (sorted(rest)[:self.reach] if self.reach else rest))
            need, free = room(left, sum(x['b'] - x['a'] for x in self.plan), self.a.W * self.a.H, self.stored[1] / self.stored[0], 24, self.film); free += sum(self.old.get(j, 0) for j in rest) / 1e9
            if need > free: self.halt(f'the disk is getting full: {left} frames to go need {need:.1f} GB, {free:.1f} GB are free. Finished frames are kept. Make room and run the same command again')
    def halt(self, why):
        """Everybody stops, and the first reason is the one that is told."""
        self.trouble = self.trouble or why; STOP.set(); print(why, flush=True)
    def beat(self, n):
        self.seen += n; now = time.time()
        if now - self.said >= TELL: self.said = now; r = (now - self.t0) / self.seen; print(f'{self.seen}/{self.frames} frames, {r*1000:.0f} ms each, about {max(0, self.frames - self.seen) * r / 60:.0f} min to go', flush=True)
    def worker(self, k):
        """One thread. What browsers() cannot deal with itself stops the whole drawing, with the reason. A thread that just ended would leave the others waiting."""
        try: self.browsers(k)
        except BaseException as e: self.halt(f'worker {k} broke down, {type(e).__name__}: {e}. Finished frames are kept: run the same command again to go on')
        finally:
            with self.lock: mine = {i for i, w in self.busy.items() if w[0] == k}; [self.busy.pop(i) for i in mine]; self.todo |= mine
    def browsers(self, k):
        """One browser after the other, until nothing is left or four in a row got no work: they did not start, did not ask, or the answer broke."""
        order = sorted(self.todo); last, idle = order[min(len(order) - 1, len(order) * k // self.a.workers)] - 1 if order else -1, 0
        self.gate.wait()
        while not STOP.is_set() and idle < 4 and self.cards[k % len(self.cards)] not in self.dead:
            with self.lock:
                if not self.todo and not self.busy: return
                wait = not self.todo
            if wait: time.sleep(1); continue
            with self.turn:
                if not self.todo: continue
                got = self.browser(k, last)
            last, idle = (got[-1], 0) if got else (last, idle + 1); time.sleep(1 if idle else .05)
        if idle > 3 and len(self.cards) > 1: print(f'[warn] worker {k} ends: four browsers in a row got no work on graphics card {self.cards[k % len(self.cards)]}', flush=True)
    def browser(self, k, last):
        """One browser of worker k, until it ends. Returns the files it got. last: the file that the worker drew before. A question of this browser can arrive when it is gone already and the next one draws:
        then nothing in busy is its own any more, and over tells that it gets nothing new."""
        who, got, over = (k, object()), [], []
        def hand_in():
            with self.lock: mine = [i for i, w in self.busy.items() if w == who]
            for i in mine: self.settle(who, i)
        def feed():
            hand_in(); t = time.time()
            late = self.ahead() if self.reach else False
            while late is not False and not STOP.is_set():      # the encoder is behind, and the disk is small: wait for it
                if late is None: t = time.time()
                if time.time() - max(t, self.far.moved) > self.PATIENCE: self.halt('the encoder has not taken a file of frames for four minutes')
                time.sleep(.2); late = self.ahead()
            with self.lock:
                if over or STOP.is_set() or len(got) >= self.a.restart or self.cards[k % len(self.cards)] in self.dead: return None
                try: i = self.take(got[-1] if got else last, who)
                except Exception as e: self.reason = f'{type(e).__name__}: {e}'; raise
                if i is None: return None
                got.append(i); return self.plan[i]
        try: run(dict(self.base, mode='frames'), timeout=300, tag=f'[{k}] ', src=self.src, want=self.want, beat=self.beat, note=lambda o: self.report['ranges'].append(dict(o, worker=k)), feed=feed, probe=self.probe, card=self.cards[k % len(self.cards)])
        except (Exception, SystemExit) as e: self.reason = f'{type(e).__name__}: {e}'; print(f'[{k}] the browser could not work: {self.reason}', flush=True)      # SystemExit: no browser found, maybe it is being updated right now
        with self.lock: over.append(1)
        hand_in(); return got
    def draw(self, todo):
        self.todo, self.bad, self.gate, self.seen, self.t0, self.said = set(todo), [], threading.Event(), 0, time.time(), time.time(); self.frames = sum(self.plan[i]['b'] - self.plan[i]['a'] for i in todo)
        th = [threading.Thread(target=self.worker, args=(k,), daemon=True) for k in range(self.a.workers)]; [x.start() for x in th]; time.sleep(.1); self.gate.set()      # everybody chooses a place before the first one starts
        try:
            while any(x.is_alive() for x in th): time.sleep(.3)
        except KeyboardInterrupt: STOP.set(); self.trouble = f'stopped. {"Frames that were not yet removed behind the encoder" if self.reach else "Finished frames"} are kept: run the same command again to go on.'; print(self.trouble, flush=True); [x.join(20) for x in th]; return False
        if self.bad or self.todo or self.busy or STOP.is_set():
            if not self.trouble: self.trouble = 'these files failed, everything else is kept: ' + ', '.join(sorted(self.bad + [self.plan[i]['name'] for i in self.todo | set(self.busy)])) + (f'. The last browser could not work: {self.reason}' if self.reason else ''); print(self.trouble, flush=True)
            return False
        self.report['drawing']['minutes'] = round(self.report['drawing']['minutes'] + (time.time() - self.t0) / 60, 2); return True

def spec(a):
    """Fill in what was not said. Each mode has its own defaults. Returns the options of --args, or a text that says what is wrong."""
    o = {'mode': 'film', 'only': [], 'half': 1, **options(a.args or '{}')}; reel = o['mode'] == 'transitions'
    if o['mode'] not in ('film', 'transitions') or set(o) - {'mode', 'only', 'half'}: return f'--args knows mode=film, mode=transitions, only= and half=, not "{a.args}"'
    if not reel and o['only']: return 'only= belongs to mode=transitions. For a part of the film say --from and --to'
    if reel and (a.a is not None or a.b is not None): return '--from and --to do not go together with mode=transitions. Choose clips with only=3,9'
    a.size = a.size or ('1280x720' if reel else '1920x1080'); a.samples = a.samples or (6 if reel else 24); a.out = a.out or ('out/preview/transitions.mp4' if reel else 'out/film.mp4'); a.a = a.a or 0; a.b = duration() if a.b is None else a.b
    if min(a.samples, a.workers, a.restart, a.fps) < 1: return '--samples, --workers, --restart and --fps must be 1 or more'
    if round(a.b * a.fps) <= round(a.a * a.fps): return '--to must be later than --from'
    a.until = 0 if reel else round(a.b * a.fps) / a.fps      # where the last picture ends. The sound is needed until then, and that can be a little later than --to
    if not isinstance(o['half'], (int, float)) or o['half'] * a.fps < 1: return f'half= is a number of seconds, for example half=1.5, not {o["half"]}'
    if a.encoder == 'browser' and (a.follow or a.delete_behind or a.preset or a.ffmpeg or a.bits): return '--follow, --delete-behind, --preset, --bits and --ffmpeg belong to ffmpeg. Say --encoder auto too'
    if a.encoder != 'browser' and reel: return 'the reel of transitions is made by the browser only, without --encoder'
    if a.cards and not re.fullmatch(r'\d+(,\d+)*', a.cards): return f'--cards is a list of numbers, for example 0,1, not {a.cards}'
    if a.delete_behind and a.keep_frames: return '--delete-behind removes the frames and --keep-frames keeps them. Say only one of them'
    a.follow |= a.delete_behind
    if a.guess is not None:
        if a.guess < 3 or a.part or reel: return '--guess is a number of pieces from 3 on, and goes together neither with --part nor with mode=transitions'
        a.part, a.encoder, a.follow, a.delete_behind = f'spread/{a.guess}', 'auto' if a.encoder == 'browser' else a.encoder, False, False
    a.part = a.part or ''; p = re.fullmatch(r'(\d+)/(\d+)', a.part)
    if a.part and not a.guess and (not p or not 1 <= int(p[1]) <= int(p[2])): return f'--part is one part of all, for example 2/6, not {a.part}'
    if a.part and reel: return '--part belongs to the film, not to mode=transitions'
    if a.part and a.fresh: return '--fresh would also delete the frames of the other parts. Delete the files you do not want by hand'
    m = re.fullmatch(r'(\d+)x(\d+)', a.size); a.W, a.H = map(int, m.groups()) if m else (0, 0)
    if not a.W or not a.H or a.W % 4 or a.H % 2: return f'--size is width x height, for example 1920x1080. The width must divide by 4 and the height by 2, so not {a.size}'
    a.said = a.qp; a.qp = (24 if a.encoder in ('browser', 'libx264', 'libx265') or a.W * a.H <= 1920 * 1088 else 28) if a.qp is None else a.qp
    try: a.out = os.path.relpath(os.path.join(ROOT, a.out), ROOT).replace(os.sep, '/')      # one spelling for one file, or two commands could make it at the same time
    except ValueError: pass      # another drive
    if not a.out.startswith(('out/', 'media/')) or not a.out.lower().endswith('.mp4'): return f'--out must be an .mp4 file in out/ or media/, for example media/the-message.mp4, not {a.out}'
    return o

def film(a):
    """Draw, encode, check. The workers only store finished pictures; one encoder then makes the film of all of them in one pass."""
    o = spec(a); wrong = o if isinstance(o, str) else None if a.part else sound(a, a.until)
    if wrong: print(wrong); return False
    reel = o['mode'] == 'transitions'; name = re.sub(r'[\\/:]+', '-', os.path.splitext(a.out)[0]).strip('.-'); d = f'{FRAMES}/{name}'; full = os.path.join(ROOT, d); src = os.path.join(ROOT, FRAMES, 'code', name); lock, before = only_one(full + '.lock', a.out)
    if not lock: print(f'another command is making {a.out} right now'); return False
    if before and before != a.out and os.path.isdir(full) and any(f.endswith('.frames') for f in os.listdir(full)): lock.truncate(0); lock.write(before); print(f'{d}/ still holds the stored frames of {before}, and {a.out} would use the same folder. Choose another name for --out, or delete that folder first'); return False
    want = dict(film=a.film, size=a.size, fps=a.fps, samples=a.samples, captions=not a.no_captions, form=FORM); base = dict(want, dir=d, qp=a.qp, audio=a.audio, probe=a.probe, **({'part': a.part} if a.part else {})); report = dict(film=a.out, ok=False, settings=dict(want, qp=a.qp, mode=o['mode'], workers=a.workers, **({'part': a.part} if a.part else {})), check={}, encode={}, drawing=dict(minutes=0), ranges=[]); probe = None
    if a.probe:
        try: sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from probe import Probe; probe = Probe(every=3.0)
        except Exception as e: print(f'[warn] tools/probe.py cannot be used, memory is not measured: {e}')
    if a.fresh: shutil.rmtree(full, ignore_errors=True)
    a.far = []      # the encoder that --follow starts beside the drawing. It must not outlive us
    os.makedirs(full, exist_ok=True); freeze(src, [a.film]); hold = leash(); keep_awake(True)
    try: ok = make(a, o, d, full, src, want, base, report, probe)
    except KeyboardInterrupt: ok = False; report['trouble'] = 'stopped by hand'; print(f'stopped. {"Frames that were not removed behind the encoder" if a.delete_behind else "All finished frames"} are kept: run the same command again to go on.', flush=True)
    finally:
        [x.stop() for x in a.far if x.ok is None]; keep_awake(False)
        if probe: report['memory'] = probe.stop()
        with contextlib.suppress(OSError): os.remove(os.path.join(src, 'sound.wav'))      # every run takes the sound of today
    report['ok'] = ok; there = os.path.join(ROOT, a.out + (f'.part-{a.part.replace("/", "-of-")}' if a.part else '')); path = there + ('.failed.report.json' if not ok and os.path.isfile(there) else '.report.json'); os.makedirs(os.path.dirname(path), exist_ok=True)      # the report of a finished film stays with it
    if ok and os.path.isfile(there + '.failed.report.json'): os.remove(there + '.failed.report.json')
    with open(path, 'w', encoding='utf8') as f: f.write(re.sub(r'\[\s+([^\[\]{}]*?)\s+\]', lambda m: '[' + re.sub(r'\s*\n\s*', ' ', m[1]) + ']', json.dumps(report, indent=1)))      # a list of numbers stays on one line
    print(f'{os.path.relpath(path, ROOT).replace(os.sep, "/")}: ' + ('everything that was measured' if ok else 'what was measured until the stop'), flush=True); return ok

def make(a, o, d, full, src, want, base, report, probe):
    def stop(why): report['trouble'] = why; print(why, flush=True); return False
    def new_voice(): return sha(os.path.join(ROOT, 'film', 'audio', 'voice.json')) != sha(os.path.join(src, 'film', 'audio', 'voice.json'))
    reel, F, told = o['mode'] == 'transitions', a.fps, {}; at = lambda r: os.path.join(full, r['name'])
    mix = copy = None
    if a.audio and not a.part:      # The encoder reads this copy and never the live mix, which may be made again while we draw. A hard link would not do: some programs write into the old file.
        live, copy = os.path.join(ROOT, a.audio), os.path.join(src, 'sound.wav')
        try: shutil.copyfile(live, copy); wrong = sound(a, a.until, copy, src); mix = None if wrong else dict(file=a.audio, id=sha(copy), sha256=digest(copy), **wav(copy))
        except OSError as e: wrong = f'{a.audio} could not be copied: {e}'
        if not wrong and (new_voice() or digest(live) != mix['sha256']): wrong = 'the voice or the mix was made again just now, so captions and sound may not belong together. Nothing was drawn. Run the same command again when both are finished'
        if wrong: return stop(wrong)
        doubt = origin(a, copy, src)[1]; doubt and print(f'[warn] {doubt}', flush=True); report['sound'] = mix = dict(mix, **({'doubt': doubt} if doubt else {}))
    base = dict(base, rate=mix['rate'] if mix else 0)      # samples a second of the sound that is to be encoded. 0: nobody needs a sound encoder
    E = tool = enc = left = None; silent, tmp = (os.path.join(ROOT, os.path.splitext(a.out)[0] + x) for x in ('.silent.mp4', '.unchecked.mp4'))
    if os.path.isfile(silent) and not reel:      # The finished pictures of an earlier run, made by ffmpeg. If their frames were removed (--delete-behind), nothing else is left of the drawing, and it is never deleted unasked
        from encode import finished, forget, unlike; left = finished(silent, lambda k, v: sha(frozen(src, k)) == v)
        if a.fresh: forget(full, silent); left = None
    if left: old = left['encoder']; only = left['frames']['removed']; holds = f'{os.path.relpath(silent, ROOT).replace(os.sep, "/")} holds all {left["pictures"]} pictures of an earlier command with this --out, and their frames were removed (--delete-behind). Nothing was changed. '
    if left and only and (a.encoder == 'browser' or a.part): return stop(holds + f'This command would need the frames, so all of them would be drawn again. Say the command from before once more (--encoder {old["name"]} --qp {old["quality"]:g} --preset {old["preset"]}{" --bits " + str(old.get("bits", 8)) if old["name"] in ("hevc_nvenc", "libx265") else ""} --delete-behind): then only the sound and the last checks are left. To begin again instead, ' + ('choose another --out' if a.part else 'say --fresh'))
    if a.encoder != 'browser':      # ffmpeg makes the film. What can it do here? Before the first frame. The browser only draws then, and needs no encoder ("part")
        sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import encode as E; wish = argparse.Namespace(encoder=a.encoder, qp=a.said, crf=a.said, preset=a.preset, bits=a.bits, extra=[], workers=max(2, min(6, (os.cpu_count() or 4) // 2)), a=a.a, b=a.b); base = dict(base, part=a.part or 'ffmpeg')
        if not a.part or a.guess:
            try:
                os.makedirs(os.path.dirname(silent), exist_ok=True); tool = E.tools(a.ffmpeg)
                if left:      # the encoder of the finished pictures, so auto cannot choose another one and nothing has to be tried
                    mine = old['name'] if a.encoder == 'auto' else a.encoder; bits = E.depth(wish, mine, a.W, a.H)
                    if bits != old.get('bits', 8): may = argparse.Namespace(**dict(vars(wish), encoder=mine)); E.choose(tool, may, a.W, a.H, F, tmp, lambda t: print(t, flush=True)); bits = may.bits      # maybe they have 8 bit because 10 does not work on this computer. Then the same command gets 8 again
                    other = unlike(left, want, round(a.a * F), round(a.b * F) - round(a.a * F), mine, *E.setting(wish, mine, a.W, a.H), bits)
                    if other and only: return stop(holds + f'They were made with other settings: {other}. This command would delete them and draw everything again. To use them, say the settings from before. To begin again, say --fresh, or choose another --out')
                    if not other: enc = mine; wish.bits = bits; print(f'encoder: {enc}, as in the finished pictures of an earlier run', flush=True)
                enc = enc or E.choose(tool, wish, a.W, a.H, F, tmp, lambda t: print(t, flush=True))
            except E.Stop as e: return stop(str(e))
            wish.encoder = enc; report['settings'].pop('qp'); report['settings']['encoder'] = dict(name=enc, version=tool['version'], **dict(zip(('quality', 'preset'), E.setting(wish, enc, a.W, a.H))), bits=E.depth(wish, enc, a.W, a.H))
    if not run(dict(base, mode='check', reel=dict(half=o['half']) if reel else None), timeout=120, src=src, note=told.update, card=a.cards and a.cards.split(',')[0]): return stop('this computer or these settings cannot make the film, see above' + ('' if E or a.part else '. If only the encoder of the browser is the reason: --encoder auto makes the film with ffmpeg instead, also in 4K'))
    if reel:
        all_ = told['clips']; pick = [str(x) for x in o['only']]; C = [c for c in all_ if not pick or str(c['i']) in pick or c['id'] in pick]; lost = [x for x in pick if x not in {str(c['i']) for c in all_} | {c['id'] for c in all_}]
        if lost: return stop(f'no change called {", ".join(lost)}. There are: ' + ', '.join(f'{c["i"]} {c["id"]}' for c in all_))
        spans = [(c['from'], c['from'] + c['count'], c) for c in C]; wrong = mix and sound(a, max(z for _, z, _ in spans) / F, copy, src)
        if wrong: return stop(wrong)
    else: spans = [(round(a.a * F), round(a.b * F), None)]
    step = max(1, min(round(a.segment * F), int(250e6 // (a.W * a.H * 1.5))))      # one upload must stay far below 0.5 GB, even if a frame does not pack at all
    plan = [dict(name=(f'c{c["i"]:02d}-' if c else '') + f'{f:06d}-{min(z, f + step):06d}.frames', a=f, b=min(z, f + step), clip=c) for s, z, c in spans for f in range(s, z, step)]; total = sum(r['b'] - r['a'] for r in plan); length = total / F
    def check_all():
        known = {}      # the frozen code does not change, so each file of it is looked at once
        with concurrent.futures.ThreadPoolExecutor(4) as pool: return list(pool.map(lambda r: usable(r, known), plan))
    def in_film(): return E.passed(full, want) if enc and not a.part else {}      # frames that tools/encode.py --delete-behind has taken into the film and removed. They are not missing, but only for this encoder: the one of the browser, and --part, need the files themselves
    def usable(r, known): why = fault(at(r), want, r, src, known); return None if why == 'missing' and r['name'] in in_film() else why
    def size(r): return os.path.getsize(at(r)) if os.path.isfile(at(r)) else in_film()[r['name']]['bytes']
    def drawn_by(r): return card(at(r)) if os.path.isfile(at(r)) else in_film().get(r['name'], {}).get('gpu')
    if a.guess: mine = {int((i + .5) * len(plan) / a.guess) for i in range(a.guess)}; whole = plan; plan = [r for i, r in enumerate(plan) if i in mine]; total = sum(r['b'] - r['a'] for r in plan)      # short pieces, evenly over the film
    elif a.part: k, n = map(int, a.part.split('/')); mine = set(range(len(plan) * (k - 1) // n, len(plan) * k // n)); whole = plan; plan = [r for i, r in enumerate(plan) if i in mine]; total = sum(r['b'] - r['a'] for r in plan)      # whole seconds next to each other, so few scenes are built twice
    if not plan: return stop(f'part {a.part} is empty: there are fewer files of frames than parts')
    seen = {}; work = Work(a, base, want, plan, lambda r: usable(r, seen), src, probe, report); work.size = size; done0 = None; kept = lambda r: re.sub('frames$', 'kept', r['name'])
    if enc and not a.part:      # the pictures may already be finished: then only the sound and the last checks are left
        said = 0
        while E.locked(full + '.taken.lock'):      # the command before this one was killed, and its encoder still works on what it was told. It would write into the same file as ours. It ends by itself
            if time.time() - said > 60: said = time.time(); print('the encoder of an earlier command is still at work on this film, waiting for it to end', flush=True)
            time.sleep(.2)
        work.film = 2 * E.space(total, a.W, a.H); done0 = None if a.fresh else E.earlier(silent, want, spans[0][0], total, enc, *E.setting(wish, enc, a.W, a.H), lambda k, v: sha(frozen(src, k)) == v, E.depth(wish, enc, a.W, a.H)); looked = {spans[0][0] + i + k for i in E.places(total, F) for k in (-1, 0, 1)}
        if done0 and not all(os.path.isfile(at(r)) or os.path.isfile(os.path.join(full, kept(r))) for r in plan if looked & set(range(r['a'], r['b']))): done0 = None
        if left and only and not done0: return stop(holds + f'But it is damaged, or .kept files are missing in {d}/, which the last checks need. So it cannot be used, and all pictures would have to be drawn again. For that say --fresh')
        if done0: print(f'the {total} pictures are already encoded by an earlier run and still right, so only the sound and the checks run', flush=True)
        else: E.forget(full, silent)
        work.reach = 3 * a.workers if a.delete_behind else 0
    state = [None] * len(plan) if done0 else check_all()
    folders = [f for f in os.listdir(full) if os.path.isdir(os.path.join(full, f))]
    if folders: return stop(f'there is a folder in {d}/: {folders[0]}. Frames only count when they lie directly in {d}/. Move its files there, or move the folder away. Nothing was deleted')
    names = {r['name'] for r in (whole if a.part else plan)} | ({kept(r) for r in plan} if done0 else set()); other = [f for f in os.listdir(full) if f.endswith('.frames') and f not in names] + [r['name'] for r, why in zip(plan, state) if why == 'made for other settings']; big = sum(os.path.getsize(os.path.join(full, f)) for f in other) / 1e9
    if big > MUCH: return stop(f'{d}/ holds {big:.1f} GB of finished frames for other settings or another part of the film, and this command would delete them. Choose another --out, or ' + ('delete the ones you do not need by hand' if a.part else 'say --fresh to delete them and begin again'))      # maybe hours of drawing
    gone = [f for f in os.listdir(full) if f.endswith('.frames') and f not in names]
    if gone: print(f'{len(gone)} files of frames from an earlier run with this --out are not part of this film and are deleted now ({sum(os.path.getsize(os.path.join(full, f)) for f in gone) / 1e6:.0f} MB)', flush=True)
    for f in os.listdir(full):      # An outdated or damaged file stays until the drawing puts a new one in its place: after a stop the others are still there, and count again if the change in the code is taken back. Files of another part are not ours to judge
        if re.sub(r'\.json$', '', f) not in names: os.remove(os.path.join(full, f))
    ready = [r for r, why in zip(plan, state) if not why]; have = sum(r['b'] - r['a'] for r in ready); each = sum(map(size, ready)) / have if have and not done0 else None; work.old = {i: os.path.getsize(at(plan[i])) for i, why in enumerate(state) if why and os.path.isfile(at(plan[i]))}; need, free = room(min(total - have, work.reach * step) if work.reach else total - have, total, a.W * a.H, each, a.samples, work.film); free += sum(work.old.values()) / 1e9
    if need > free: return stop(f'the disk is too full: {total - have} frames to draw need about {need:.1f} GB until the film is finished, {free:.1f} GB are free. Nothing was drawn. Make room, or choose a smaller --size or a shorter part')
    why = collections.Counter(w for w in state if w); todo = [i for i, w in enumerate(state) if w]; report['drawing'].update(frames=total, files=len(plan), drawn=total - have, reused=have, reasons=dict(why), drawnFiles=[plan[i]['name'] for i in todo])
    print(f'{total} frames in {len(plan)} files. To draw: {total - have} frames in {len(todo)} files' + (f' ({", ".join(f"{n} {w}" for w, n in why.items())})' if why else '') + f'. {a.workers} workers, {need:.1f} GB needed, {free:.1f} GB free', flush=True)
    new = tmp; tmp = os.path.splitext(a.out)[0] + '.unchecked.mp4'; done = [0, time.time()]; heard = os.path.relpath(copy, ROOT).replace(os.sep, '/') if mix else ''      # the encoder and the last check both use the copy
    def beat(n):
        done[0] += n
        if time.time() - done[1] >= min(30, TELL): done[1] = time.time(); print(f'encoded {done[0]}/{total}', flush=True)
    order = dict(ranges=plan, cuts=[[s / F, (z - s) / F] for s, z, _ in spans], fade=.008 if reel else 0)      # what the encoder and the last check are both told: the pictures, the pieces of the mix, and the seconds of soft edge at both ends of each piece
    def begin(later=()):      # ffmpeg works in its own process, so neither can take the other one along when it breaks. It takes the files in the order of the film and waits for each one
        q, preset = E.setting(wish, enc, a.W, a.H); far = E.Far(full, silent, ['--encoder', enc, '--preset', preset, '--crf' if enc.startswith('libx') else '--qp', f'{q:g}', '--bits', str(E.depth(wish, enc, a.W, a.H)), '--ffmpeg', tool['ffmpeg'], '--ffprobe', tool['ffprobe'], *(['--delete-behind'] if a.delete_behind else [])], ended=lambda: work.far and work.halt('the encoder stopped, see above, so the drawing stops too'))
        a.far.append(far); far.tell(dict(want=want, first=spans[0][0], end=spans[0][1])); [far.ready(r) for i, r in enumerate(plan) if i not in later]; return far
    lost = '. The files of frames that were removed behind the encoder have to be drawn again: run the same command again' if a.delete_behind else '. All frames are kept: run the same command again, then only the encode is repeated'
    for turn in (1, 2):
        far = begin(todo) if enc and not a.part and not done0 and a.follow else None; work.far = far
        if far and far.ok is False: return stop('the encoder did not start, see above. Nothing was drawn')
        if todo and not work.draw(todo): work.far = None; far and far.stop(); report['trouble'] = work.trouble; return False
        work.far = None; cards = collections.Counter(filter(None, map(drawn_by, plan))); report['drawing']['cards'] = dict(cards)
        if len(cards) > 1: print('[warn] the frames come from different graphics cards, which round differently: ' + '; '.join(f'{n} files from {c}' for c, n in cards.items()) + '. Look at the places where they meet', flush=True)
        if a.part:
            P = list(map(size, plan)); report['drawing'].update(storedMB=round(sum(P) / 1e6, 1), MBeach=round(sum(P) / total / 1e6, 3))
            if a.guess:
                try: report['guess'] = E.guess(full, tool, wish); print(f'the frames of the pieces stay in {d}/, and the film with this --out uses them again. Stored frames: {sum(P) / total / 1e6:.2f} MB each, so {sum(P) / total * round((a.b - a.a) * F) / 1e9:.0f} GB for the whole film, or a few GB with --delete-behind', flush=True); return True
                except E.Stop as e: return stop(str(e))
            print(f'part {a.part}: {total} frames are in {d}/, {sum(P) / 1e9:.2f} GB. Not encoded. Bring the files of all parts together and run the command without --part', flush=True); return True
        if done0: break
        if enc:
            far = far or begin()
            if far.finish(): break
        done[0] = 0
        if not enc and run(dict(base, mode='encode', out=tmp, audio=heard), timeout=300, src=src, beat=beat, note=report.update, probe=probe, feed=lambda: order):
            if mix and report['encode'].get('soundSha256') != mix['sha256']: return stop(f'the encoder read other sound than {a.audio} was at the start. All frames are kept: run the same command again')
            break
        todo = [] if a.delete_behind else [i for i, w in enumerate(check_all()) if w]      # a file can go bad on the disk after it was drawn
        if turn == 2 or not todo: return stop('the encode failed, see above' + lost)
        print(f'{len(todo)} files of frames were damaged and are drawn again', flush=True)
    if enc:      # the pictures are finished. The sound comes under them in a second step that copies every picture as it is, so a mix that is wrong never costs the long picture pass
        try:
            film = done0 or E.earlier(silent, want, spans[0][0], total, enc, *E.setting(wish, enc, a.W, a.H), lambda k, v: sha(frozen(src, k)) == v); report['encode'] = dict(pictures=total, encoders=1, encoder=film['encoder'], quality=film['quality'], stream=film['check'], frames={k: v for k, v in film['frames'].items() if k not in ('each', 'versions')})
            if mix:
                from_, n = round(spans[0][0] / F * mix['rate']), round(length * mix['rate']); E.sounded(tool, silent, copy, new, from_, n, mix['rate'], mix['channels']); near = E.heard(tool, new, copy, from_, n, mix['channels']); report['encode'].update(priming=E.FRONT, soundSha256=digest(copy), soundLeft=near['left']); print(f'sound: AAC, {E.RATE}bit/s. What is left when the mix is taken away is {-near["left"]:.0f} dB softer than the mix', flush=True)
                if digest(copy) != mix['sha256']: return stop(f'the sound changed while it was encoded. Run the same command again: the pictures are finished')
                if near['left'] > -10: return stop(f'the sound of the film is not the mix. It is {tmp}. Run the same command again: the pictures are finished')
            else: shutil.copyfile(silent, new)
            if E.packets(new) != E.packets(silent): return stop(f'the pictures changed when the sound was added. It is {tmp}. Run the same command again: the pictures are finished')
        except (E.Stop, OSError, subprocess.SubprocessError) as e: return stop(f'{e}. The pictures are finished ({os.path.basename(silent)}): run the same command again, then only the sound and the checks run')
        order['ranges'] = [r if os.path.isfile(at(r)) else dict(r, name=kept(r)) for r in plan]; lost = f'. The pictures are finished ({os.path.basename(silent)}): run the same command again, then only the sound and the checks run'; again = '. If it fails in the same way again, say --fresh: then everything is made again'
    P = list(map(size, plan)); ms = sorted(x for r in report['ranges'] for x in r['ms']); report['drawing'].update(storedMB=round(sum(P) / 1e6, 1), MBeach=round(sum(P) / total / 1e6, 3), **({'msEach': dict(mean=round(sum(ms) / len(ms), 1), middle=ms[len(ms) // 2], slowest=ms[-1])} if ms else {}))
    try: facts = inspect(new)
    except Exception as e: return stop(f'the finished file cannot be read: {type(e).__name__} {e}. It is {tmp}')
    report['check'], bad = facts, judge(facts, total, F, a.W, a.H, bool(a.audio), report['encode'].get('priming')); [print(x, flush=True) for x in tell(facts)]
    has, told = [x.get('bits', 8) for x in (facts['stream'], film['encoder'])] if enc and 'stream' in facts else (8, 8)
    if has != told: bad.append(f'the pictures have {has} bit, the encoder was told {told}')
    if bad: return stop(f'the finished file is wrong: {"; ".join(bad)}. It is {tmp}' + (lost + again if enc else '. The frames are kept'))
    done = run(dict(base, mode='verify', out=tmp, audio=heard, **({'codec': facts['stream']['codec']} if enc and 'codec' in facts.get('stream', {}) else {})), timeout=120, src=src, note=report.update, feed=lambda: dict(order, sound=voice(new)), card=a.cards and a.cards.split(',')[0])
    wrong, unseen = proven(done, report.get('playback'), total, length if a.audio else 0, dict(report['encode']['quality'], first=spans[0][0]) if enc else None); unplayed = (report.get('playback') or {}).get('noPlayer')
    if unplayed and not wrong and not unseen: print(f'[warn] nobody has seen this film in a player: the browser of this computer has no decoder for {unplayed}. Instead ffmpeg decoded it from start to end, and {report["encode"]["quality"]["pictures"]} pictures were compared with the stored ones (at worst {report["encode"]["quality"]["worstLuma"][0]} dB). Open it once on a computer that plays HEVC', flush=True)
    if wrong: return stop(f'the finished film is not what was drawn: {"; ".join(wrong)}. It is {tmp}' + (lost + again if enc else '. The frames are kept: run the same command again, then only the encode is repeated'))
    if unseen: return stop(f'the finished film could not be checked, so it does not count as finished: {"; ".join(unseen)}. It may be fine, but nobody has seen it. It is {tmp}' + (lost + '. Close other programs that need the graphics card first' if enc else '. The frames are kept: close other programs that need the graphics card and run the same command again, then only the encode is repeated'))
    revoiced = new_voice(); newer = bool(mix) and not revoiced and sha(os.path.join(ROOT, a.audio)) != mix['id']
    if revoiced: print('[warn] the voice was made again while the film was drawn. This film still has the old voice, in the captions and in the sound. Run the command again for the new one', flush=True)
    if newer: print(f'[warn] {a.audio} was made again while the film was made. This film has the sound from the start of the command. Its frames are kept: run the same command again, then only the encode runs', flush=True)
    for k in range(40):      # a player that has the old film open blocks the swap for a moment
        try: os.replace(new, os.path.join(ROOT, a.out)); break
        except PermissionError:
            if k == 39: return stop(f'{a.out} is open in another program. The new film is {tmp}')
            time.sleep(.5)
    e = edits(src); facts['file'] = a.out; note = dict(file=os.path.basename(a.out), **want, qp=a.qp, mode=o['mode'], seconds=[a.a, a.b], edits=e, sound=mix, made=time.strftime('%Y-%m-%dT%H:%M:%S%z'))
    if enc: note.update(encoder=dict({k: report['encode']['encoder'][k] for k in ('name', 'quality', 'preset', 'bits', 'version') if k in report['encode']['encoder']}, silent=dict(pictures=total, luma=report['encode']['quality']['luma'])), **({'notSeenInAPlayer': unplayed} if unplayed else {})); del note['qp']
    if reel:
        n, note['clips'] = 0, []; del note['seconds']
        for s, z, c in spans: note['clips'].append(dict(i=c['i'], change=f'{c["a"]} -> {c["b"]}', reel=[round(n / F, 3), round((n + z - s) / F, 3)], film=[round(s / F, 3), round(z / F, 3)], middle=dict(reel=round(n / F + c['mid'] - s / F, 3), film=c['mid']))); n += z - s
        [print(f'{x["i"]:>3}  {x["change"]:<24} reel {x["reel"][0]:7.3f} to {x["reel"][1]:7.3f} s = film {x["film"][0]:7.3f} to {x["film"][1]:7.3f} s') for x in note['clips']]
    with open(os.path.join(ROOT, a.out + '.json'), 'w', encoding='utf8') as f: json.dump(note, f, indent=1)
    for f in os.listdir(full):      # film.*: the encoded parts, they are in the film now
        if f.startswith('film.') or not (a.keep_frames or newer) and f.endswith(('.frames', '.frames.json', '.kept')): os.remove(os.path.join(full, f))
    if enc and not (a.keep_frames or newer): E.forget(full, silent)      # else the silent film stays too, and a new mix needs neither drawing nor encoding
    if not os.listdir(full): os.rmdir(full)
    print(f'{a.out}: finished and checked. Studio edits {e["id"]} ({", ".join(k for k, v in e["parts"].items() if v) or "none"}). Frames ' + (f'kept in {d}/' if a.keep_frames or newer else 'deleted'), flush=True); return True

def boxes(b, a, z):
    """The boxes of an MP4 between two places: kind -> [(first byte of the content, end), ...]"""
    out = {}
    while a + 8 <= z:
        n, k = struct.unpack_from('>I4s', b, a); h = 8
        if n == 1: n, h = struct.unpack_from('>Q', b, a + 8)[0], 16
        if n < h or a + n > z: raise ValueError(f'broken box {k} at byte {a}')
        out.setdefault(k.decode('latin1'), []).append((a + h, a + n)); a += n
    return out

def sps(nal):
    """The picture settings an H.264 stream carries in itself. A player that decodes the stream believes these numbers, whatever the box around it says."""
    b = re.sub(rb'\x00\x00\x03', b'\x00\x00', nal[1:]); s = ''.join(f'{x:08b}' for x in b); at = 0
    def u(n):
        nonlocal at; at += n
        if at > len(s): raise ValueError('the stream header is too short')
        return int(s[at - n:at] or '0', 2)
    def ue():
        z = 0
        while not u(1): z += 1
        return (1 << z) - 1 + u(z)
    def se(): k = ue(); return (k + 1) // 2 if k & 1 else -(k // 2)
    r = dict(profile=u(8)); u(8); r['level'] = u(8) / 10; ue(); chroma = 1
    if r['profile'] in (100, 110, 122, 244, 44, 83, 86, 118, 128):
        chroma = ue()
        if chroma == 3: u(1)
        ue(); ue(); u(1)
        if u(1):
            for i in range(8 if chroma != 3 else 12):
                if u(1):
                    last = nxt = 8
                    for _ in range(16 if i < 6 else 64):
                        if nxt: nxt = (last + se()) % 256
                        last = nxt or last
    ue(); k = ue()
    if k == 0: ue()
    elif k == 1: u(1); se(); se(); [se() for _ in range(ue())]
    ue(); u(1); w = (ue() + 1) * 16; h = ue() + 1; f = u(1); h *= 16 * (2 - f)
    if not f: u(1)
    u(1)
    if u(1): x0, x1, y0, y1 = ue(), ue(), ue(), ue(); w -= 2 * (x0 + x1); h -= 2 * (2 - f) * (y0 + y1)
    r.update(width=w, height=h, primaries=None, transfer=None, matrix=None, fullRange=None)
    if u(1):                                                    # VUI: how the picture is to be shown
        if u(1) and u(8) == 255: u(32)
        if u(1): u(1)
        if u(1):
            u(3); r['fullRange'] = u(1)
            if u(1): r.update(primaries=u(8), transfer=u(8), matrix=u(8))
    return r

HEVC, HEVC_KEYS = {*range(10), *range(16, 22)}, {19, 20}      # the parts of a stream that hold a picture (H.265, table 7-1), and those of a key frame that nothing before it is needed for (IDR)
def hevc_stream(box):
    """The picture settings that an HEVC stream carries in itself, out of the hvcC box: the same as sps(), and codec, the name that a browser knows it by."""
    at, own = 23, []
    for _ in range(box[22]):
        kind, n = box[at] & 63, struct.unpack_from('>H', box, at + 1)[0]; at += 3
        for _ in range(n): k = struct.unpack_from('>H', box, at)[0]; own += [box[at + 2:at + 2 + k]] if kind == 33 else []; at += 2 + k
    if len(own) != 1: raise ValueError(f'the stream is described {len(own)} times')
    s = ''.join(f'{x:08b}' for x in re.sub(rb'\x00\x00\x03', b'\x00\x00', own[0][2:])); at = 0
    def u(n=1):
        nonlocal at; at += n
        if at > len(s): raise ValueError('the stream header is too short')
        return int(s[at - n:at] or '0', 2)
    def ue():
        z = 0
        while not u(): z += 1
        return (1 << z) - 1 + u(z)
    u(4); layers = u(3); u(1); u(2); tier, profile = u(1), u(5); fits, limits = u(32), u(48); level = u(8); more = [(u(), u()) for _ in range(layers)]
    if layers: u(2 * (8 - layers))
    for a, b in more: u(88 * a + 8 * b)
    ue(); chroma = ue()
    if chroma == 3: u()
    w, h = ue(), ue(); x, y = 1 + (chroma in (1, 2)), 1 + (chroma == 1)
    if u(): a, b, c, d = ue(), ue(), ue(), ue(); w -= x * (a + b); h -= y * (c + d)
    name = '.'.join(['hvc1', str(profile), f'{int(f"{fits:032b}"[::-1], 2):X}', f'{"H" if tier else "L"}{level}', *(f'{x:X}' for x in limits.to_bytes(6, 'big').rstrip(b'\0'))])      # ISO 14496-15, annex E. As a rule hvc1.1.6.L153.B0 for Main and hvc1.2.4.L153.B0 for Main 10: a browser that hears 6 takes the film for Main
    r = dict(profile=profile, level=level / 30, bits=8 + max(ue(), ue()), chroma=chroma, width=w, height=h, primaries=None, transfer=None, matrix=None, fullRange=None, codec=name); poc = ue() + 4; r['reorder'] = 0
    for _ in range(1 if not u() else layers + 1): ue(); r['reorder'] = max(r['reorder'], ue()); ue()
    for _ in range(6): ue()
    if u() and u():      # tables for the weight of fine detail
        for size in range(4):
            for _ in range(0, 6, 3 if size == 3 else 1):
                if not u(): ue(); continue
                if size > 1: ue()
                for _ in range(min(64, 1 << 4 + 2 * size)): ue()
    u(2)
    if u(): u(8); ue(); ue(); u()
    sets = []
    for i in range(ue()):      # which earlier pictures a picture looks at. Written as a list, or as the change of the list before it
        if i and u():
            step = (1 - 2 * u()) * (ue() + 1); old = sets[-1]; use = []
            for _ in range(len(old) + 1): use.append(1 if u() else u())      # used by this picture, or at least kept
            sets.append([v for v, k in zip([o + step for o in old] + [step], use) if k and v])
        else:
            n, m, way = ue(), ue(), []
            for sign, k in ((-1, n), (1, m)):
                v = 0
                for _ in range(k): v += sign * (ue() + 1); u(); way.append(v)
            sets.append(way)
    if u(): [u(poc + 1) for _ in range(ue())]
    u(2)
    if u():                                                    # VUI: how the picture is to be shown
        if u() and u(8) == 255: u(32)
        if u(): u()
        if u():
            u(3); r['fullRange'] = u()
            if u(): r.update(primaries=u(8), transfer=u(8), matrix=u(8))
    return r

def index(path):
    """The index of a finished file, written out: place, size and moment of every packet of every track, exactly as the file says it, and read without our own writer.
    faults: where the file contradicts itself or is not built like a film of ours, in words. What cannot be read at all raises ValueError."""
    size = os.path.getsize(path); at, order, moov, media, found = 0, [], None, [], {}
    def say(kind, text): found.setdefault(kind, [text, 0])[1] += 1      # the first one of a kind in full, the others are counted
    with open(path, 'rb') as f:
        while at < size:
            f.seek(at); h = f.read(16); n, kind = struct.unpack('>I4s', h[:8].ljust(8, b'\0')); k = 8
            if n == 1 and len(h) == 16: n, k = struct.unpack('>Q', h[8:])[0], 16
            if n < k or at + n > size: raise ValueError(f'broken box at byte {at}')
            order.append(kind.decode('latin1'))
            if kind == b'moov': f.seek(at + 8); moov = f.read(n - 8)
            if kind == b'mdat': media.append((at + k, at + n))
            at += n
    if moov is None or not media: raise ValueError('the file has no index (moov)' if moov is None else 'the file has no media data (mdat)')
    u32 = lambda p: struct.unpack_from('>I', moov, p)[0]; clock = lambda p: struct.unpack_from('>IQ', moov, p + 20) if moov[p] else struct.unpack_from('>II', moov, p + 12)
    def one(b, k):
        if k not in b: raise ValueError(f'the index has no {k} box')
        return b[k][0]
    def rows(b, k, form):      # a table: 4 bytes of version, the number of rows, the rows
        p, z = one(b, k); n, w = u32(p + 4), struct.calcsize(form)
        if p + 8 + n * w > z: raise ValueError(f'the {k} box is shorter than it says')
        return list(struct.iter_unpack(form, moov[p + 8:p + 8 + n * w]))
    top = boxes(moov, 0, len(moov)); movie, whole = clock(one(top, 'mvhd')[0]); tracks = []
    for t in top.get('trak', []):
        t = boxes(moov, *t); md = boxes(moov, *one(t, 'mdia')); st = boxes(moov, *one(boxes(moov, *one(md, 'minf')), 'stbl')); hl = one(md, 'hdlr')[0]; name = {b'vide': 'picture', b'soun': 'sound'}.get(moov[hl + 8:hl + 12], 'unknown')
        def no(ok, text): ok or say((name, text), text)
        scale, header = clock(one(md, 'mdhd')[0]); p, z = one(st, 'stsz'); same, n = u32(p + 4), u32(p + 8)
        if not n or not same and p + 12 + 4 * n > z: raise ValueError(f'the {name} track is empty' if not n else 'the stsz box is shorter than it says')
        sizes = [same] * n if same else list(struct.unpack_from(f'>{n}I', moov, p + 12))
        # When: how long every packet lasts (stts), and what the edit list lets through. Our packets are played in the order of the file, so a table that moves them in time (ctts) never belongs there
        no('ctts' not in st, f'the {name} has a table that moves its packets in time (ctts)'); steps = rows(st, 'stts', '>II'); last = [v for c, v in steps for _ in range(min(c, n))][:n]; last += [0] * (n - len(last)); k = sum(c for c, _ in steps); no(k == n, f'the {name} has {n} packets, but durations (stts) for {k}'); no(all(last), f'the {name} has packets that last no time')
        stored = sum(last); no(stored == header, f'the packets of the {name} last {stored / scale:.3f} s together, its header says {header / scale:.3f} s'); odd = next((i for i in range(n) if last[i] != last[0]), None); ed = boxes(moov, *one(t, 'edts')) if 'edts' in t else {}
        edits = rows(ed, 'elst', '>QqHh' if moov[one(ed, 'elst')[0]] else '>IiHh') if ed else []; wait = sum(e[0] for e in edits if e[1] < 0) / movie; real = [e for e in edits if e[1] >= 0]; no(not edits or len(real) == 1 and real[0][2:] == (1, 0) and edits[-1] is real[0], f'the edit list of the {name} cuts it into pieces or changes its speed')
        skip, plays = (real[0][1], real[0][0] / movie) if real else (0, stored / scale); tk = one(t, 'tkhd')[0]; no(moov[tk + 3] & 1, f'the {name} track is switched off'); k = (struct.unpack_from('>Q', moov, tk + 28)[0] if moov[tk] else u32(tk + 20)) / movie; no(abs(k - wait - plays) < 1.5 / movie, f'the edit list of the {name} plays {wait + plays:.3f} s, its track header says {k:.3f} s')
        # Where: the chunks (stco or co64), how many packets lie in each of them (stsc), and the sizes from above
        chunks = [c for c, in (rows(st, 'co64', '>Q') if 'co64' in st else rows(st, 'stco', '>I'))]; runs = rows(st, 'stsc', '>III'); first = [r[0] for r in runs]; places = []
        if not runs or first[0] != 1 or first != sorted(set(first)) or first[-1] > len(chunks) or not all(r[1] and r[2] == 1 for r in runs): raise ValueError(f'the table of chunks (stsc) of the {name} makes no sense')
        many = [r[1] for r, z in zip(runs, first[1:] + [len(chunks) + 1]) for _ in range(z - r[0])]; no(sum(many) == n, f'the chunks of the {name} hold {sum(many)} packets, its list of sizes has {n}')
        for q, (a, k) in enumerate(zip(chunks, many)):
            if q and a <= chunks[q - 1]: say((name, 'order'), f'chunk {q + 1} of the {name} (byte {a}) does not lie behind chunk {q} (byte {chunks[q - 1]})')
            for s in sizes[len(places):len(places) + k]: places.append((a, s)); a += s
        # What: one kind of packet, H.264 (or HEVC from ffmpeg) or AAC
        e = one(st, 'stsd')[0] + 16; k = moov[e - 4:e]; no(u32(e - 12) == 1, f'the {name} is described {u32(e - 12)} times'); no(k in dict(picture=(b'avc1', b'hvc1'), sound=(b'mp4a',)).get(name, ()), f'the {name} calls itself {k.decode("latin1")!r}, no player will find a decoder for it'); x = dict(name=name, scale=scale, header=header / scale, skip=skip, plays=plays, starts=wait, ends=wait + min(plays, (stored - skip) / scale), each=last[0], odd=odd, places=places, entry=(e, e - 8 + u32(e - 8)), keys=[k - 1 for k, in rows(st, 'stss', '>I')] if 'stss' in st else list(range(n)))
        if name == 'sound':      # what a decoder has to know: the last of three descriptors inside each other
            p = one(boxes(moov, e + 28, x['entry'][1]), 'esds')[0] + 4
            for jump in (3, 13, 0):
                p += 1; k = 0
                while moov[p] & 128: k = k << 7 | moov[p] & 127; p += 1
                k = k << 7 | moov[p]; p += 1 + jump
            c = struct.unpack_from('>H', moov, e + 16)[0]; x.update(channels=c, asc=moov[p:p + k].hex()); no(moov[p:p + 2] == struct.pack('>H', 2 << 11 | {48000: 3, 44100: 4}.get(scale, 15) << 7 | c << 3), f'the settings for the sound decoder ({x["asc"]}) are not those of AAC-LC with {c} channels and {scale} samples a second'); no(u32(e + 24) >> 16 == scale, f'the sound is made for {u32(e + 24) >> 16} samples a second, but its clock runs at {scale}')
        tracks.append(x)
    # Every byte of the media data belongs to exactly one packet
    end = media[0][0]
    if len({t['name'] for t in tracks} - {'unknown'}) != len(tracks): say('tracks', 'the file has two tracks of the same kind, or one that is neither picture nor sound')
    for a, k, name, i in sorted((a, k, t['name'], i) for t in tracks for i, (a, k) in enumerate(t['places'])):
        if not k: say((name, 'empty'), f'packet {i} of the {name} is empty')
        if not any(p <= a and a + k <= z for p, z in media): say((name, 'outside'), f'packet {i} of the {name} lies outside the media data (byte {a} to {a + k}, the media data end at {media[-1][1]})'); continue
        if a < end: say((name, 'twice'), f'packet {i} of the {name} begins at byte {a}, inside the packet before it')
        if a > end: say('hole', f'{a - end} bytes before packet {i} of the {name} belong to no packet')
        end = max(end, a + k)
    if end < media[-1][1]: say('hole', f'the last {media[-1][1] - end} bytes of the media data belong to no packet')
    return dict(bytes=size, boxes=order, seconds=whole / movie, moov=moov, tracks=tracks, faults=[t + (f' (and {k - 1} more like this)' if k > 1 else '') for t, k in found.values()])

def inspect(path):
    """What the finished file says about itself, read byte by byte and without our own writer: boxes, durations, the moment and place of every packet, colour numbers from the box and from the stream, and every picture."""
    x = index(path); moov, bad = x['moov'], list(x['faults']); out = dict(bytes=x['bytes'], boxes=x['boxes'], movieSeconds=x['seconds'], faults=bad); u32 = lambda p: struct.unpack_from('>I', moov, p)[0]
    for t in x['tracks']:
        n = len(t['places']); fact = dict(seconds=t['header'], playsSeconds=t['plays'], skips=t['skip'], packets=n, startsAt=round(t['starts'], 6), endsAt=round(t['ends'], 6), perSecond=t['scale'] / t['each'] if t['each'] else 0, firstUneven=t['odd'])
        if t['name'] != 'picture': out[t['name']] = dict(fact, rate=t['scale'], samplesEach=t['each']); continue
        e, z = t['entry']; w, h = struct.unpack_from('>HH', moov, e + 24); eb = boxes(moov, e + 78, z)
        hevc = moov[e - 4:e] == b'hvc1'; conf = 'hvcC' if hevc else 'avcC'
        if 'colr' not in eb or conf not in eb: raise ValueError(f'the picture track does not describe its colours (colr) or its stream ({conf})')
        c, av = eb['colr'][0][0], eb[conf][0][0]; box = dict(zip(('primaries', 'transfer', 'matrix'), struct.unpack_from('>HHH', moov, c + 4)), fullRange=moov[c + 10] >> 7); k = 0 if hevc else struct.unpack_from('>H', moov, av + 6)[0]; own = moov[av + 8:av + 8 + k]; kinds, real, good, hurt = collections.Counter(), [], 0, []
        with open(path, 'rb') as f:                              # every picture of the stream itself: does it start where the index says, and is it a key frame where the index says so?
            for i, (a, size) in enumerate(t['places']):
                k, types = 0, set()
                while k + 5 <= size:
                    f.seek(a + k); b = f.read(5); m = int.from_bytes(b[:4], 'big')
                    if len(b) < 5 or not m: break
                    types.add(b[4] >> 1 & 63 if hevc else b[4] & 31); k += 4 + m
                if k != size or not types & (HEVC if hevc else {1, 5}): hurt.append(i); continue
                if types & HEVC_KEYS if hevc else 5 in types: real.append(i)
                kinds.update(types); good += 1
        if hurt: bad.append(f'picture {hurt[0]} is damaged, or the index points to the wrong place' + (f' (and {len(hurt) - 1} more like this)' if len(hurt) > 1 else ''))
        out['picture'] = dict(fact, pictures=good, width=w, height=h, keyFrames=len(real), keyFramesMatchIndex=real == t['keys'], longestWithoutKeyFrame=max(b - a for a, b in zip(real, real[1:] + [n])) if real else n, settingsInsideStream=kinds[32] + kinds[33] + kinds[34] if hevc else kinds[7] + kinds[8]); out['colourBox'] = box; out['stream'] = hevc_stream(moov[av:eb[conf][0][1]]) if hevc else sps(own)
    return out

def judge(x, frames, fps, W, H, audio, priming=None):
    """Everything that is not as it must be, in words. priming: how many silent samples the sound encoder put in front, if we know it. Exactly these must be skipped."""
    v, s, c, box, want = x.get('picture'), x.get('sound'), x.get('stream'), x.get('colourBox'), dict(primaries=1, transfer=1, matrix=1, fullRange=0); bad, L = list(x['faults']), frames / fps; no = lambda ok, t: ok or bad.append(t)
    if not v: return bad + ['no picture track']
    span = lambda t, name: no(t['startsAt'] == 0 and max(abs(t['endsAt'] - L), abs(t['playsSeconds'] - L)) < .0011, f'the {name} plays from {t["startsAt"]:.3f} to {t["endsAt"]:.3f} s, should be 0.000 to {L:.3f} s')
    no([k for k in x['boxes'] if k != 'free'] == ['ftyp', 'moov', 'mdat'], f'boxes {x["boxes"]}, the index must come before the picture'); no(v['pictures'] == v['packets'] == frames, f'{v["pictures"]} pictures, should be {frames}'); no(abs(v['seconds'] - L) < 1e-6, f'the picture lasts {v["seconds"]} s, should be {L} s'); no(abs(x['movieSeconds'] - L) < .0011, f'the file says {x["movieSeconds"]} s')
    no(abs(v['perSecond'] - fps) < 1e-9, f'the file shows {v["perSecond"]:.3f} pictures a second, should be {fps}'); no(v['firstUneven'] is None, f'picture {v["firstUneven"]} is not in step with the others'); no(v['skips'] == 0, 'the first pictures are skipped'); span(v, 'picture')
    no((v['width'], v['height']) == (c['width'], c['height']) == (W, H), 'wrong picture size'); no(all(box[k] == n for k, n in want.items()), f'colour box {box}'); no(all(c[k] == n for k, n in want.items()), f'colour in the stream {c}'); no(v['keyFramesMatchIndex'] and v['longestWithoutKeyFrame'] <= 2 * fps, 'key frames are not where they should be'); no(not v['settingsInsideStream'], 'the stream changes its settings on the way')
    no('bits' not in c or (c['profile'], c['bits'], c['chroma']) in ((1, 8, 1), (2, 10, 1)), f'the HEVC stream has profile {c["profile"]} with {c.get("bits")} bit and chroma form {c.get("chroma")}. Players know Main (1) with 8 bit and Main 10 (2) with 10, both 4:2:0 (1)')
    if bool(s) != audio: bad.append('no sound' if audio else 'the file has sound, but a silent film was asked for')
    if audio and s: span(s, 'sound'); no(s['samplesEach'] == 1024, f'a sound packet lasts {s["samplesEach"]} samples, should be 1024'); no(s['firstUneven'] in (None, s['packets'] - 1), f'sound packet {s["firstUneven"]} is not in step with the others'); no(priming is None or s['skips'] == priming, f'the first {s["skips"]} samples of the sound are skipped, should be {priming}')
    return bad

def voice(path):
    """The sound of a finished file for the browser: every packet from the place that the index gives, and what a decoder has to know. None if there is no sound."""
    t = next((t for t in index(path)['tracks'] if t['name'] == 'sound'), None)
    if not t: return None
    with open(path, 'rb') as f: data = b''.join((f.seek(a), f.read(n))[1] for a, n in t['places'])
    return dict(rate=t['scale'], skip=t['skip'], channels=t['channels'], asc=t['asc'], sizes=[n for _, n in t['places']], data=base64.b64encode(data).decode())

def proven(done, x, frames, sound, decoded=None):
    """(what the browser found wrong, what it did not confirm), in words. done: its job ended well. x: what it said. sound: seconds that must be heard, 0 for a silent film.
    Only a clear yes to everything counts: the job, its own verdict, the first picture, the last one and some in between, and the sound from start to end.
    decoded: what ffmpeg measured (tools/encode.py), and first, the number of the first picture there. It counts instead of the player, but only if the browser says that it has no decoder for this codec at all, and only for the pictures."""
    if not x: return [], ['the browser ended without a word about the film']
    wrong, miss = list(x['wrong']), list(x['blind']); good = {p['picture'] for p in x['pictures'] if p['ok']}; s = x.get('sound') or {}; heard = s['seconds'] if s.get('ok') else 0
    if decoded and x.get('noPlayer') and miss == [f'this browser has no decoder for {x["noPlayer"]}'] and decoded['pictures'] >= min(5, frames): miss, good, done, x = [], {p['picture'] - decoded.get('first', 0) for p in decoded['each']}, True, dict(x, result='passed')
    if decoded is None and not x.get('compared', True): miss.append('there were no stored pictures to compare with')
    if not wrong and not miss:
        if not done or x['result'] != 'passed': miss.append('the check did not come to its end')
        if not {0, frames - 1} <= good or len(good) < min(5, frames): miss.append(f'only {len(good)} pictures were compared with the stored ones, or not the first and the last one')
        if abs(heard - sound) > .002: miss.append(f'{heard:.3f} of {sound:.3f} s of the sound were compared with the mix')
    return wrong, miss

def tell(x):
    v, s, c, b = x['picture'], x.get('sound'), x['stream'], x['colourBox']; names = ('primaries', 'transfer', 'matrix', 'fullRange')
    return [f'boxes: {" ".join(x["boxes"])}, {x["bytes"] / 1e6:.1f} MB. {v["pictures"]} pictures of {v["width"]}x{v["height"]}, {v["keyFrames"]} key frames, at most {v["longestWithoutKeyFrame"]} pictures without one',
            f'durations: file {x["movieSeconds"]:.3f} s, picture {v["seconds"]:.3f} s, ' + (f'sound {s["seconds"]:.3f} s, of it {s["playsSeconds"]:.3f} s are played after the first {s["skips"]} samples' if s else 'no sound') + f'. {v["perSecond"]:g} pictures a second from {v["startsAt"]:.3f} to {v["endsAt"]:.3f} s. ' + ('Every byte belongs to one packet' if not x['faults'] else f'{len(x["faults"])} faults in the index'),
            'colour in the box: ' + ', '.join(f'{k} {b[k]}' for k in names) + '. In the stream itself: ' + ', '.join(f'{k} {c[k]}' for k in names) + '. (1, 1, 1 and 0 = BT.709, TV range)']

if __name__ == '__main__': main()
