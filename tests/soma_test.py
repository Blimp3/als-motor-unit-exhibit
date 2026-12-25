#!/usr/bin/env python3
"""Tests of tools/soma.py that need no browser and no graphics card. One to two minutes.

  python tests/soma_test.py                    everything
  python tests/soma_test.py Workers Sound      only some groups

  Viewer    what serve hands out and what it may write, and to whom
  Render    the server of a hidden browser listens only to the page that has the key
  Saving    two pages cannot replace each other's edits without a word
  Workers   whatever breaks in a worker's thread: the film goes on, or it stops soon and says why
  Sound     a wrong soundtrack is refused before the first frame, and the encoder never reads a mix that changed later
  Kept      which frames of an earlier try are used again, replaced, or never touched
  Ffmpeg    film --encoder: ffmpeg is played by tests/encode_standin.py. What is drawn, removed, kept and used again when something breaks on the way
  Header    a file of frames with one wrong bit in its header, or with the note of another file, is drawn again
  Python    a too old Python gets a clear message

Everything happens in a temporary folder with a tiny project in it. No file of this project is written, film/tweaks.json least of all.
With a real browser: python tests/export_test.py"""
import _thread, ast, collections, contextlib, hashlib, http.client, http.cookiejar, importlib.util, io, json, os, re, shutil, struct, subprocess, sys, tempfile, threading, time, types, unittest, urllib.request, wave, zlib
from unittest import mock
HOME = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); TOOL = os.path.join(HOME, 'tools', 'soma.py'); sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(TOOL)); import soma as S
sha = lambda b: hashlib.sha256(b).hexdigest()
FILES = {'index.html': 'page', 'render.html': 'job', 'app/main.js': '1', 'app/app.css': '1', 'engine/math.js': '1', 'engine/export/page.js': '1', 'film/film.js': '1', 'film/scenes/cord/a.js': '1', 'film/timing.json': '{"duration": 4}', 'film/tweaks.json': '{"palette":{}}', 'film/audio/voice.json': '{}',
         'film/audio/mix.wav': 'sound', 'film/audio/voice.wav': 'sound', 'film/audio/eleven/narration.json': '{}', 'data/trajectories/a.json': '{}', 'data/private/people.json': '{}', 'data/private/trajectories/index.json': '{}', 'data/private/trajectories/table.csv': 'x', 'media/the-message.mp4': 'film', 'media/the-message-1080p.mp4': 'film', 'media/the-message-phone.mp4.json': '{}', 'media/the-message-1080p.mp4.report.json': '{}', 'media/the-message-secret.mp4': 'film', 'media/other.mp4': 'film', 'out/film.mp4': 'film', 'out/note.txt': 'x', 'tools/soma.py': 'x', 'docs/x.md': 'x'}

class Project(unittest.TestCase):
    """A tiny project in a folder of its own."""
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix='soma-unit-test-'); self.addCleanup(shutil.rmtree, self.root, ignore_errors=True)
        for n, t in FILES.items(): self.put(n, t.encode())
        for p in (mock.patch.object(S, 'ROOT', self.root), mock.patch.object(S, 'COLD', set())): p.start(); self.addCleanup(p.stop)
        S.STOP.clear(); self.addCleanup(S.STOP.clear); self.said = io.StringIO(); c = contextlib.redirect_stdout(self.said); c.__enter__(); self.addCleanup(c.__exit__, None, None, None)
    def path(self, n): return os.path.join(self.root, *n.split('/'))
    def put(self, n, b):
        os.makedirs(os.path.dirname(self.path(n)), exist_ok=True)
        with open(self.path(n), 'wb') as f: f.write(b)
    def get(self, n):
        with open(self.path(n), 'rb') as f: return f.read()
    def serve(self, **k):
        srv = S.Server(0, **k); threading.Thread(target=srv.serve_forever, args=(.02,), daemon=True).start(); self.addCleanup(lambda: (srv.shutdown(), srv.server_close())); return srv
    def ask(self, srv, method, path, body=None, **h):
        """(status, body, headers). Headers: Origin='...', and Host or Content_Length to tell a lie. Only what is given in body is sent."""
        c = http.client.HTTPConnection('127.0.0.1', srv.server_port, timeout=10); c.putrequest(method, path, skip_host='Host' in h, skip_accept_encoding=True)
        if body is not None and 'Content_Length' not in h: c.putheader('Content-Length', str(len(body)))
        for k, v in h.items(): c.putheader(k.replace('_', '-'), v)
        c.endheaders(); body and c.send(body); r = c.getresponse(); out = r.status, r.read(), r.headers; c.close(); return out

class Viewer(Project):
    def setUp(self): super().setUp(); self.srv = self.serve(kind=S.View); self.me = f'http://127.0.0.1:{self.srv.server_port}'
    def status(self, *a, **h): return self.ask(self.srv, *a, **h)[0]
    def test_it_hands_out_what_the_page_needs_and_nothing_else(self):
        for p in ('/', '/index.html', '/?x=1', '/app/main.js', '/app/app.css', '/engine/math.js?v=3', '/film/film.js', '/film/scenes/cord/a.js', '/film/tweaks.json', '/film/audio/voice.json', '/film/audio/mix.wav', '/data/trajectories/a.json', '/media/the-message.mp4', '/media/the-message-1080p.mp4', '/media/the-message-phone.mp4.json', '/out/film.mp4'):
            for m in ('GET', 'HEAD'): self.assertEqual(self.status(m, p), 200, f'{m} {p}')
        for p in ('/render.html', '/engine/export/page.js', '/tools/soma.py', '/app/', '/film', '/out/', '/out/note.txt', '/media/other.mp4', '/media/the-message-1080p.mp4.report.json', '/media/the-message-secret.mp4', '/data/private/people.json', '/film/audio/eleven/narration.json', '/film/audio/voice.wav', '/docs/x.md', '/film/../tools/soma.py', '/film/%2e%2e/tools/soma.py', '/film/..%5ctools%5csoma.py', '/film/nothing.js'):
            for m in ('GET', 'HEAD'): self.assertEqual(self.status(m, p), 404, f'{m} {p}')
    def test_a_second_start_finds_the_first(self):
        port = self.srv.server_port; self.assertFalse(S.running(port), 'this page is not Soma'); self.put('index.html', b'<!doctype html><title>Soma \xc2\xb7 The Message</title>'); self.assertTrue(S.running(port))
        with mock.patch.object(S.webbrowser, 'open') as page, mock.patch.object(sys, 'argv', ['soma.py', 'serve', '--open', '--port', str(port)]): S.main()
        page.assert_called_once_with(f'http://127.0.0.1:{port}/'); self.assertIn('already running', self.said.getvalue()); self.put('index.html', b'something else')
        with mock.patch.object(sys, 'argv', ['soma.py', 'serve', '--port', str(port)]), self.assertRaises(SystemExit) as no: S.main()
        self.assertIn('another program', str(no.exception.code))
    def test_a_part_of_a_video(self): r = self.ask(self.srv, 'GET', '/media/the-message.mp4', Range='bytes=1-2'); self.assertEqual((r[0], r[1]), (206, b'il')); self.assertEqual(self.status('GET', '/media/other.mp4', Range='bytes=1-2'), 404)
    def test_everything_the_real_page_loads_is_on_the_list(self):
        todo, seen = ['app/main.js'], set()
        while todo:
            f = todo.pop()
            if f in seen: continue
            seen.add(f); self.assertTrue(S.View.FILES.fullmatch(f), f'the page needs {f}, but the viewing server does not hand it out')
            with open(os.path.join(HOME, *f.split('/')), encoding='utf8') as h: t = re.sub(r'^\s*(//|\*|/\*).*$', '', h.read(), flags=re.M)
            for x in re.findall(r"""(?:from|import|URL\(|load\()\s*\(?['"`](\.{1,2}/[^'"`]+)['"`]""", t):
                x = os.path.normpath(os.path.join(os.path.dirname(f), x)).replace(os.sep, '/')
                if '${' in x:
                    d = os.path.dirname(x)
                    if '${' not in d and os.path.isdir(os.path.join(HOME, d)): todo += [f'{d}/{n}' for n in os.listdir(os.path.join(HOME, d)) if n.endswith('.js')]
                elif x.endswith('.js') and os.path.isfile(os.path.join(HOME, x)): todo.append(x)
                elif x.endswith('.json'): self.assertTrue(S.View.FILES.fullmatch(x), x)
        self.assertGreater(len(seen), 40); self.assertIn('film/film.js', seen); self.assertIn('engine/overlay.js', seen)
    def test_your_own_curves_are_handed_out_when_the_film_names_their_folder(self):      # step 5 in data/README.md
        with open(os.path.join(HOME, 'film', 'biology.js'), encoding='utf8') as f: code = f.read()
        line = re.search(r'^export const FOLDERS = \[.*(?=\];$)', code, re.M)[0]; mine = '/data/private/trajectories/index.json'
        self.put('film/biology.js', code.encode()); self.assertEqual(self.status('GET', mine), 404); self.put('film/biology.js', code.replace(line, line + ", '/data/private/trajectories/'").encode()); self.assertEqual(self.status('GET', mine), 200)
        for p in ('/data/private/people.json', '/data/private/trajectories/table.csv', '/data/private/trajectories/', '/data/private/trajectories/../people.json'): self.assertEqual(self.status('GET', p), 404, p)
    def test_the_studio_can_save_and_nobody_can_write_anything_else(self):
        self.assertEqual(self.status('POST', '/__save?path=film/tweaks.json', b'{"a":1}', Origin=self.me), 200); self.assertEqual(self.get('film/tweaks.json'), b'{"a":1}'); self.assertEqual(self.get('out/tweaks-before-last-save.json'), b'{"palette":{}}')
        self.assertEqual(self.status('POST', '/__save?path=out/tweaks-before-1766572800000.json', b'{}', Origin=self.me), 200)
        for p in ('film/film.js', 'media/the-message.mp4', 'film/audio/mix.wav', 'out/film.mp4', 'tools/soma.py', '../x.json', 'C:/x.json', '', 'out/tweaks-before-1.json/../x.js'): self.assertEqual(self.status('POST', '/__save?path=' + p, b'x', Origin=self.me), 403, p)
        for p in ('/__join?path=out/x.mp4', '/__next', '/__log', '/__done', '/__note', '/__beat', '/'): self.assertEqual(self.status('POST', p, b'{}', Origin=self.me), 404, p)
        self.assertEqual(self.get('film/film.js'), b'1')
    def test_other_websites_are_refused(self):
        save = '/__save?path=film/tweaks.json'
        for o in ('https://example.com', 'null', 'http://127.0.0.1:1', self.me.replace('http', 'https')): self.assertEqual(self.status('POST', save, b'{}', Origin=o), 403, o)
        for m, p, b in (('POST', save, b'{}'), ('GET', '/film/tweaks.json', None), ('HEAD', '/', None)): self.assertEqual(self.status(m, p, b, Host=f'example.com:{self.srv.server_port}'), 403, m)
        self.assertEqual(self.status('GET', '/', Host=f'localhost:{self.srv.server_port}'), 200); self.assertEqual(self.get('film/tweaks.json'), b'{"palette":{}}')
    def test_the_size_is_looked_at_before_anything_is_read(self):
        save = '/__save?path=film/tweaks.json'; t = time.time()      # nothing of the body is ever sent: a server that wants to read it first waits for ever
        self.assertEqual(self.status('POST', save, Origin=self.me, Content_Length=str(10 ** 10)), 413); self.assertEqual(self.status('POST', save, Origin='https://example.com', Content_Length='1000'), 403)
        for n in ('-5', 'many', '1.5', '\xb2'): self.assertEqual(self.status('POST', save, Origin=self.me, Content_Length=n), 411, n)
        self.assertEqual(self.status('POST', save, Origin=self.me, Transfer_Encoding='chunked'), 411); self.assertLess(time.time() - t, 9); self.assertEqual(self.get('film/tweaks.json'), b'{"palette":{}}')

class Render(Project):
    def setUp(self): super().setUp(); self.srv = self.serve(); self.key = {'Cookie': 'a=b; soma=' + self.srv.key}
    def test_without_the_key_there_is_no_answer(self):
        other = self.serve().key; self.assertNotEqual(other, self.srv.key)
        for h in ({}, {'Cookie': 'soma=' + other}, {'Cookie': 'soma='}, {'Cookie': 'xsoma=' + self.srv.key}):
            for m, p, b in (('GET', '/render.html?job={}', None), ('GET', '/render.html?key=' + other, None), ('GET', '/film/film.js?key=' + self.srv.key, None), ('HEAD', '/film/film.js', None), ('POST', '/__next', b''), ('POST', '/__done', b'{"ok":true}'), ('POST', '/__save?path=out/x.png', b'x'), ('POST', '/__save?path=out/x.png&key=' + self.srv.key, b'x'), ('POST', '/__join?path=out/x.mp4', b'[]')):
                self.assertEqual(self.ask(self.srv, m, p, b, **h)[0], 403, f'{m} {p} {h}')
        self.assertTrue(self.srv.events.empty()); self.assertFalse(os.path.exists(self.path('out/x.png')))
    def test_the_page_that_was_opened_gets_a_cookie_and_works(self):
        s, _, h = self.ask(self.srv, 'GET', f'/render.html?key={self.srv.key}&job={{}}'); self.assertEqual(s, 200); self.assertEqual(h['Set-Cookie'], f'soma={self.srv.key}; Path=/; HttpOnly; SameSite=Strict')
        s, _, h = self.ask(self.srv, 'GET', '/tools/soma.py', **self.key); self.assertEqual((s, h['Set-Cookie']), (200, None)); self.srv.feed = lambda: {'name': 'r'}; self.assertEqual(json.loads(self.ask(self.srv, 'POST', '/__next', b'', **self.key)[1]), {'name': 'r'})
        for p, b, e in (('beat', b'3', ('beat', 3)), ('log', b'hi', ('log', 'hi')), ('note', b'{"a":1}', ('note', {'a': 1})), ('done', b'{"ok":false}', ('done', False))): self.assertEqual(self.ask(self.srv, 'POST', '/__' + p, b, **self.key)[0], 200); self.assertEqual(self.srv.events.get(timeout=2), e)
        self.assertEqual(self.ask(self.srv, 'POST', '/__save?path=out/deep/x.bin', b'abc', **self.key)[0], 200); self.assertEqual(self.ask(self.srv, 'POST', '/__join?path=media/x.mp4', b'[["out/deep/x.bin",1,2],["out/deep/x.bin",0,1]]', **self.key)[0], 200); self.assertEqual(self.get('media/x.mp4'), b'bca')
    def test_the_key_does_not_open_everything(self):
        for p, b in (('/__save?path=tools/soma.py', b'x'), ('/__save?path=film/film.js', b'x'), ('/__join?path=film/tweaks.json', b'[]'), ('/__save', b'x')): self.assertEqual(self.ask(self.srv, 'POST', p, b, **self.key)[0], 403, p)
        self.assertNotEqual(self.ask(self.srv, 'POST', '/__join?path=out/x.mp4', b'[["film/film.js",0,1]]', **self.key)[0], 200); self.assertFalse(os.path.exists(self.path('out/x.mp4')))
        self.assertEqual(self.ask(self.srv, 'POST', '/__done', b'{"ok":true}', Origin='https://example.com', **self.key)[0], 403); self.assertEqual(self.ask(self.srv, 'GET', '/film/film.js', Host='example.com', **self.key)[0], 403)
    def test_a_question_that_breaks_gets_an_answer_and_a_reason(self):
        def feed(): raise OSError('the disk is gone')
        self.srv.feed = feed; self.assertEqual(self.ask(self.srv, 'POST', '/__next', b'', **self.key)[0], 500); self.assertIn('the disk is gone', self.srv.events.get(timeout=2)[1])

class Saving(Project):
    URL = '/__save?path=film/tweaks.json'
    def setUp(self): super().setUp(); self.srv = self.serve(kind=S.View)
    def save(self, body, was=None): s, b, _ = self.ask(self.srv, 'POST', self.URL + ('' if was is None else '&was=' + was), body, Origin=f'http://127.0.0.1:{self.srv.server_port}'); return s, json.loads(b)['sha'] if s == 200 else None
    def test_a_page_that_knows_the_file_saves_again_and_again(self):
        a, b = b'{"a":1}', b'{"a":2}'; self.assertEqual(self.save(a, sha(self.get('film/tweaks.json'))), (200, sha(a))); self.assertEqual(self.save(b, sha(a)), (200, sha(b))); self.assertEqual(self.get('film/tweaks.json'), b)
    def test_a_page_that_knows_an_older_file_writes_nothing(self):
        old = sha(self.get('film/tweaks.json')); self.put('film/tweaks.json', b'{"by":"hand"}')
        for was in (old, 'none', '', 'nonsense'): self.assertEqual(self.save(b'{"a":1}', was), (409, None), was)
        self.assertEqual(self.get('film/tweaks.json'), b'{"by":"hand"}'); self.assertFalse(os.path.exists(self.path('out/tweaks-before-last-save.json')))
    def test_no_file_yet(self):
        os.remove(self.path('film/tweaks.json')); self.assertEqual(self.save(b'{}', sha(b'x')), (409, None)); self.assertFalse(os.path.exists(self.path('film/tweaks.json'))); self.assertEqual(self.save(b'{}', 'none'), (200, sha(b'{}')))
    def test_without_was_it_is_as_before(self): self.put('film/tweaks.json', b'{"by":"hand"}'); self.assertEqual(self.save(b'{"a":1}'), (200, sha(b'{"a":1}'))); self.assertEqual(self.get('out/tweaks-before-last-save.json'), b'{"by":"hand"}')
    def test_nonsense_never_replaces_the_edits(self): self.assertEqual(self.save(b'{"a":'), (400, None)); self.assertEqual(self.get('film/tweaks.json'), b'{"palette":{}}')
    def test_of_many_pages_at_the_same_moment_one_wins(self):
        was = sha(self.get('film/tweaks.json')); got = {}; go = threading.Barrier(12)
        def tab(i): go.wait(); got[i] = self.save(json.dumps(dict(tab=i)).encode(), was)[0]
        th = [threading.Thread(target=tab, args=(i,)) for i in range(12)]; [t.start() for t in th]; [t.join(30) for t in th]; won = [i for i, s in got.items() if s == 200]
        self.assertEqual(sorted(got.values()), [200] + [409] * 11); self.assertEqual(json.loads(self.get('film/tweaks.json')), dict(tab=won[0]))

class Workers(Project):
    """The browsers are played by a function that asks for files and writes them. FAULTS names the moment that goes wrong."""
    def drawing(self, workers, fault, files=7, late=False, play=None):
        """(what draw() returned, the drawing). A drawing that is not over after 40 s counts as stuck. play(feed): another way for a browser to behave."""
        os.makedirs(self.path('out/f'), exist_ok=True); plan = [dict(name=f'{i}.frames', a=i, b=i + 1, clip=None) for i in range(files)]; here = lambda r: self.path('out/f/' + r['name']); late_ones = []
        def check(r): fault('check', r); return None if os.path.isfile(here(r)) else 'missing'
        def run(job, feed=None, **k):
            if play: return play(feed)
            fault('start', None)
            def ask():      # the server answers in a thread of its own: what breaks there only cuts the line
                try: return True, feed()
                except Exception: return False, None
            while True:
                there, r = ask()
                if not there: return False
                if r is None: break
                fault('assigned', r); self.put('out/f/' + r['name'], b'x'); fault('drawn', r)
            fault('cleanup', None)
            if late: late_ones.append(threading.Timer(.3, ask)); late_ones[-1].start()
            return True
        a = types.SimpleNamespace(workers=workers, restart=3, W=64, H=36); w = S.Work(a, dict(dir='out/f'), {}, plan, check, None, None, dict(drawing=dict(minutes=0), ranges=[])); self.work, out = w, []
        with mock.patch.object(S, 'run', run), mock.patch.object(S, 'room', lambda *a: (0, 1)), mock.patch.object(threading, 'excepthook', lambda x: None):
            t = threading.Thread(target=lambda: out.append(w.draw(range(files))), daemon=True); t.start(); t.join(40); S.STOP.set(); [x.join(5) for x in late_ones]
            self.assertTrue(out, f'{workers} workers are stuck. Waiting for the files {set(w.busy)}'); t.join(5)
        if out[0]: self.assertFalse(w.busy, 'it says that all is done, but a file is still being drawn'); self.assertTrue(all(os.path.isfile(here(r)) for r in plan))
        return out[0], w
    def once(self, where, e=OSError('test: broken')):
        left, lock = [1], threading.Lock()
        def fault(at, r):
            with lock: hit = at == where and left and left.pop()
            if hit: raise e
        return fault
    def always(self, where, e=OSError('test: broken')):
        def fault(at, r):
            if at == where: raise e
        return fault
    def each(self, f):
        for n in (1, 3):
            with self.subTest(workers=n): S.STOP.clear(); shutil.rmtree(self.path('out/f'), ignore_errors=True); f(n)
    def test_no_fault(self): self.each(lambda n: self.assertTrue(self.drawing(n, lambda *a: None)[0]))
    def test_one_fault_and_the_film_is_still_drawn(self):
        for where in ('start', 'assigned', 'drawn', 'check', 'cleanup'):
            with self.subTest(where): self.each(lambda n: self.assertTrue(self.drawing(n, self.once(where))[0]))
    def test_the_same_fault_every_time_ends_with_the_reason(self):
        for where in ('start', 'assigned', 'check'):
            with self.subTest(where): self.each(lambda n: (lambda r: (self.assertFalse(r[0]), self.assertTrue(r[1].trouble), self.assertIn('test: broken', self.said.getvalue())))(self.drawing(n, self.always(where))))
    def test_no_browser_on_this_computer(self): self.each(lambda n: (lambda r: (self.assertFalse(r[0]), self.assertIn('No browser found', r[1].trouble)))(self.drawing(n, self.always('start', SystemExit('No browser found')))))
    def test_a_browser_that_is_being_updated_is_there_again_a_moment_later(self): self.each(lambda n: self.assertTrue(self.drawing(n, self.once('start', SystemExit('No browser found')))[0]))
    def test_a_fault_nobody_thought_of_stops_everybody(self):
        def take(*a): raise MemoryError('test: no memory')
        def go(n):
            with mock.patch.object(S.Work, 'browsers', take, create=True): ok, w = self.drawing(n, lambda *a: None)
            self.assertFalse(ok); self.assertIn('test: no memory', w.trouble)
        self.each(go)
    def test_a_fault_before_a_file_is_handed_out_does_not_start_browsers_for_ever(self):
        def take(*a): raise OSError('test: broken')
        def go(n):
            with mock.patch.object(S.Work, 'take', take): ok, w = self.drawing(n, lambda *a: None)
            self.assertFalse(ok); self.assertIn('test: broken', w.trouble)
        self.each(go)
    def test_a_dead_browser_cannot_touch_the_work_of_the_next_one(self):
        feeds, seen, state = [], [], lambda: (dict(self.work.busy), set(self.work.todo), dict(self.work.tries), self.work.row)
        def play(feed):
            feeds.append(feed); r = feed()
            if len(feeds) == 1: return False      # it dies with a file in its hands
            if len(feeds) == 2: before = state(); seen.append((feeds[0](), before, state()))      # and one more question of it arrives while the next browser draws
            while r: self.put('out/f/' + r['name'], b'x'); r = feed()
            return True
        self.assertTrue(self.drawing(1, lambda *a: None, play=play)[0]); answer, before, after = seen[0]; self.assertIsNone(answer); self.assertEqual(before, after); self.assertEqual(sum(self.work.tries.values()), 1, 'only the file of the dead browser counts as failed')
    def test_a_late_question_of_a_dead_browser_takes_nothing(self): self.each(lambda n: self.assertTrue(self.drawing(n, lambda *a: None, late=True)[0]))

    PAGE = "import sys, urllib.request as U, http.cookiejar as C; o = U.build_opener(U.HTTPCookieProcessor(C.CookieJar())); u = sys.argv[1]; at = u.split('/render')[0]; o.open(u).read(); o.open(at + '/__log', b'hello').read(); o.open(at + '/__done', b'{\"ok\":true}').read()"
    def test_the_real_run_cleans_up_even_if_a_step_fails(self):
        real, made, pages = subprocess.Popen, [], []; keep = tempfile.mkdtemp
        def popen(args, *a, **k):
            if args[0] == 'taskkill': raise OSError('test: no taskkill')
            p = real([sys.executable, '-c', self.PAGE, args[-1]], *a, **k); pages.append((p, args[-1])); self.addCleanup(p.wait, 20); return p
        with mock.patch.object(S.subprocess, 'Popen', popen), mock.patch.object(S, 'browser', lambda: 'x'), mock.patch.object(S.tempfile, 'mkdtemp', lambda **k: made.append(keep(**k)) or made[-1]): ok = S.run(dict(mode='frames'), timeout=60)
        self.assertTrue(ok, self.said.getvalue()); self.assertIn('hello', self.said.getvalue()); self.assertFalse(os.path.exists(made[0]), 'the profile of the browser is still there')
        with self.assertRaises(OSError): urllib.request.urlopen(pages[0][1], timeout=5).read()
    def test_the_real_run_without_a_browser_leaves_nothing_behind(self):
        made, keep, n = [], tempfile.mkdtemp, threading.active_count()
        with mock.patch.object(S, 'browser', lambda: sys.exit('No browser found')), mock.patch.object(S.tempfile, 'mkdtemp', lambda **k: made.append(keep(**k)) or made[-1]), self.assertRaises(SystemExit): S.run(dict(mode='frames'), timeout=5)
        self.assertFalse(os.path.exists(made[0])); self.assertLessEqual(threading.active_count(), n)

def chunk(k, b): return k + struct.pack('<I', len(b)) + b + b'\0' * (len(b) % 2)
def wav(sec=4., rate=48000, ch=2, bits=24, kind=1, level=1, cut=0, extra=b''):
    n = round(sec * rate) * ch * bits // 8; body = chunk(b'fmt ', struct.pack('<HHIIHH', kind, ch, rate, rate * ch * bits // 8, ch * bits // 8, bits) + extra) + chunk(b'LIST', b'odd') + chunk(b'data', bytes([level]) * n); b = b'RIFF' + struct.pack('<I', 4 + len(body)) + b'WAVE' + body; return b[:len(b) - cut]
WIDE = struct.pack('<HHI', 22, 24, 3) + struct.pack('<H', 1) + bytes(14)      # the longer header that many sound programs write
def frames_file(want, r, change=None, seal=True):
    """A file of frames as engine/export/film-export.js writes it."""
    W, H = map(int, want['size'].split('x')); c = zlib.compressobj(wbits=-15); one = c.compress(bytes(W * H * 3 // 2)) + c.flush(); n = r['b'] - r['a']
    h = dict(form=S.FORM, W=W, H=H, fps=want['fps'], clip=r['clip'], gpu='a card', frames=list(range(r['a'], r['b'])), bytes=[len(one)] * n, sums=[sha(one)[:32]] * n); h.update(change or {}); b = json.dumps(h).encode()
    return struct.pack('>I', len(b)) + b + (hashlib.sha256(b).digest() if seal else b'') + one * n

def odd_ones(want, r):
    """Whole files with a small thing wrong in the header, as (what, the file, its range): more bytes than there are, truth values as numbers, a clip in another order."""
    b = frames_file(want, r); size = json.loads(b[4:4 + int.from_bytes(b[:4], 'big')])['bytes']; first, clip = dict(r, a=0, b=2), dict(r, clip={'i': 1, 'id': 'x', 'from': r['a'], 'count': r['b'] - r['a']})
    return [('one byte more than there is', frames_file(want, r, dict(bytes=size[:-1] + [size[-1] + 1])), r), ('truth values as numbers', frames_file(want, first, dict(frames=[False, True])), first), ('a clip in another order', frames_file(want, clip, dict(clip=dict(reversed(clip['clip'].items())))), clip)]
def beside(want, b, files={}):
    """The note that tools/soma.py writes next to a file of frames b."""
    at = 4 + int.from_bytes(b[:4], 'big'); return json.dumps(dict(want=want, files=files, seal=b[at:at + 32].hex())).encode()

class Film(Project):
    """The whole film command, with a played browser."""
    def setUp(self): super().setUp(); self.put('film/audio/mix.wav', wav()); self.made(); self.jobs = []
    def made(self, **other):
        """The note of film/audio/render-audio.js: what the mix was made from. It is about the files as they are now."""
        i = lambda n: sha(self.get('film/audio/' + n))[:20]; self.put('film/audio/made.json', json.dumps(dict(mix={'files': {'mix.wav': i('mix.wav')}, 'from': {'files': {**{n: i(n) for n in ('voice.wav', 'voice.json')}, **other}}})).encode())
    def film(self, *more, drawing=None, encoding=None, clips=None, play=None):
        """Exit code, and what was said. drawing, encoding: something that happens during that step. play(card, r): what happens to a browser that has just got the file r (or, with r None, starts). True: it is dead."""
        calls = self.jobs = []; facts = getattr(self, 'facts', {}); self.heard = None; self.rates = set(); S.STOP.clear()      # every command is a new process
        def run(job, note=None, feed=None, want=None, src=None, card=None, **k):
            calls.append(job['mode']); self.rates.add(job.get('rate'))
            if job['mode'] == 'check' and clips: note(dict(clips=clips))
            if job['mode'] == 'frames' and play and play(card, None): return False
            while job['mode'] == 'frames' and (r := feed()):
                if play and play(card, r): return False
                p = f'{job["dir"]}/{r["name"]}'; b = frames_file(want, r); self.put(p, b); self.put(p + '.json', beside(want, b, {k: S.sha(S.frozen(src, k)) for k in ('film/audio/voice.json', 'film/film.js')})); note(dict(range=r['name'], ms=[1.0])); drawing and drawing()
            if job['mode'] == 'encode':
                feed(); encoding and encoding(); self.heard = sha(self.get(job['audio'])) if job['audio'] else None; note(dict(encode=dict(soundSha256=self.heard))); self.put(job['out'], b'film')
            return True
        argv = ['soma.py', 'film', '--film', 'tests/minifilm.js', '--size', '64x36', '--workers', '1', '--out', 'out/x.mp4', '--audio', 'film/audio/mix.wav', *more]
        with mock.patch.object(S, 'run', run), mock.patch.object(S, 'inspect', lambda p: facts), mock.patch.object(S, 'judge', lambda *a: []), mock.patch.object(S, 'tell', lambda f: []), mock.patch.object(S, 'proven', lambda *a: ([], [])), mock.patch.object(sys, 'argv', argv), self.assertRaises(SystemExit) as e: self.said.seek(0); self.said.truncate(0); S.main()
        return e.exception.code, self.said.getvalue()
    def note(self): return json.loads(self.get('out/x.mp4.json'))['sound']
    def drawn(self): return json.loads(self.get('out/x.mp4.report.json'))['drawing']['drawn']

class Ffmpeg(Film):
    """The film command with an encoder outside the browser. tools/encode.py runs for real, in a copy inside the tiny project, so that it can only remove files there. Only ffmpeg itself and the sound step are played."""
    ON = '--encoder', 'libx264', '--segment', '.5'
    def setUp(self):
        super().setUp(); [self.put(f'tools/{n}', open(os.path.join(HOME, 'tools', n), 'rb').read().replace(b'default=max(2, min(6,', b'default=1 or max(2, min(6,')) for n in ('encode.py', 'soma.py')]; sys.modules.pop('encode', None); spec = importlib.util.spec_from_file_location('encode', self.path('tools/encode.py')); self.E = importlib.util.module_from_spec(spec); sys.modules['encode'] = self.E; self.addCleanup(sys.modules.pop, 'encode', None); spec.loader.exec_module(self.E)
        self.trouble = []
        def sounded(tool, silent, wav, out, *a):
            if self.trouble: raise self.E.Stop(self.trouble.pop())
            shutil.copyfile(silent, out)
        for p in (mock.patch.object(self.E, 'sounded', sounded), mock.patch.object(self.E, 'heard', lambda *a: dict(samples=1, left=-30.)), mock.patch.object(self.E, 'packets', lambda p: 'the same'), mock.patch.dict(os.environ, SOMA_FFMPEG=os.path.join(HOME, 'tests', 'encode_standin.py'), SOMA_STANDIN='', SOMA_STANDIN_CAN='', SOMA_STANDIN_LOG=self.path('arrived.json'))): p.start(); self.addCleanup(p.stop)
    def big(self): return sorted(os.path.relpath(os.path.join(d, n), self.path('out')).replace(os.sep, '/') for d, _, N in os.walk(self.path('out')) for n in N if n.endswith(('.frames', '.kept', '.mp4', '.part', '.taken', '.silent.json')) and 'code' not in d and n != 'film.mp4')
    def arrived(self): return json.loads(self.get('arrived.json'))['pictures']
    def test_the_usual_way_asks_nobody_for_ffmpeg(self):
        with mock.patch.dict(os.environ, SOMA_FFMPEG='nowhere'): code, said = self.film('--to', '1')
        self.assertEqual((code, self.jobs), (0, ['check', 'frames', 'encode', 'verify']), said); self.assertNotIn('encoder', json.loads(self.get('out/x.mp4.json')))
    def test_one_command_makes_the_film(self):
        for more in ((), ('--follow',), ('--delete-behind',)):
            with self.subTest(more):
                code, said = self.film(*self.ON, *more); self.assertEqual((code, self.jobs), (0, ['check', 'frames', 'verify']), said); self.assertEqual((self.arrived(), self.big()), (240, ['x.mp4']), said); self.assertEqual(json.loads(self.get('out/x.mp4.json'))['encoder']['name'], 'libx264'); os.remove(self.path('out/x.mp4'))
    def test_8_or_10_bit(self):
        ten = ('--encoder', 'hevc_nvenc', '--segment', '.5', '--size', '192x108', '--to', '1'); bits = lambda: json.loads(self.get('out/x.mp4.json'))['encoder']['bits']
        with mock.patch.dict(os.environ, SOMA_STANDIN_CAN='hevc_nvenc'):
            code, said = self.film(*ten); self.assertEqual((code, bits()), (0, 8), said)
            self.facts = dict(stream=dict(bits=10, codec='hvc1.2.4.L93.B0'))
            for more in ((), ('--follow',), ('--delete-behind',)): code, said = self.film(*ten, '--bits', '10', *more); self.assertEqual((code, bits()), (0, 10), said)
            self.facts['stream']['bits'] = 8; code, said = self.film(*ten, '--bits', '10'); self.assertEqual(code, 1, said); self.assertIn('the pictures have 8 bit, the encoder was told 10', said)
            os.remove(self.path('arrived.json')); code, said = self.film(*ten, '--bits', '8'); self.assertEqual((code, bits(), self.arrived()), (0, 8, 60), 'finished pictures with 10 bit do not count for 8: ' + said)
            with mock.patch.dict(os.environ, SOMA_STANDIN='no10'): code, said = self.film(*ten, '--bits', '10')
            self.assertEqual((code, bits()), (0, 8), said); self.assertEqual(said.count('10 bit does not work here'), 1, said)
        for more in (('--encoder', 'libx264'), ()): code, said = self.film('--bits', '10', *more); self.assertEqual((code, 'frames' in self.jobs), (1, False), said)
    def test_keep_frames_keeps_them_and_the_finished_pictures(self): code, said = self.film(*self.ON, '--to', '1', '--keep-frames'); self.assertEqual(code, 0, said); self.assertEqual(sorted(n.rsplit('.', 1)[1] for n in self.big()), ['frames', 'frames', 'json', 'mp4', 'mp4', 'taken'], self.big())
    def test_the_encoder_dies_while_pictures_are_removed(self):
        with mock.patch.dict(os.environ, SOMA_STANDIN='die=100'): code, said = self.film(*self.ON, '--delete-behind')
        self.assertEqual(code, 1, said); self.assertIn('ffmpeg ended with code 187', said); self.assertIn('have to be drawn again', said); self.assertFalse([n for n in self.big() if n.endswith(('.mp4', '.part'))], 'nothing looks finished'); left = [n for n in self.big() if n.endswith('.frames')]; self.assertFalse('out-x/000000-000030.frames' in left)
        code, said = self.film(*self.ON, '--delete-behind'); self.assertEqual(code, 0, said); self.assertEqual((self.arrived(), self.big()), (240, ['x.mp4']), said); self.assertEqual(self.drawn(), 240 - 30 * len(left), 'only what is not there any more is drawn again')
    def test_the_encoder_dies_and_the_frames_are_kept(self):
        with mock.patch.dict(os.environ, SOMA_STANDIN='die=200'): code, said = self.film(*self.ON)
        self.assertEqual(code, 1, said); self.assertEqual(len([n for n in self.big() if n.endswith('.frames')]), 8); code, said = self.film(*self.ON); self.assertEqual((code, self.drawn(), self.arrived()), (0, 0, 240), said)
    def test_the_sound_fails_and_the_pictures_are_not_made_again(self):
        for more in (('--delete-behind',), ()):
            with self.subTest(more):
                self.trouble.append('no sound today'); code, said = self.film(*self.ON, *more); self.assertEqual(code, 1, said); self.assertIn('no sound today. The pictures are finished', said); self.assertNotIn('x.mp4', self.big()); os.remove(self.path('arrived.json'))
                code, said = self.film(*self.ON, *more); self.assertEqual((code, self.jobs), (0, ['check', 'verify']), said); self.assertIn('already encoded by an earlier run', said); self.assertFalse(os.path.exists(self.path('arrived.json')), 'ffmpeg saw the pictures again'); self.assertEqual(self.big(), ['x.mp4']); os.remove(self.path('out/x.mp4'))
    def test_finished_pictures_do_not_count_for_other_code(self):
        self.trouble.append('no sound today'); self.assertEqual(self.film(*self.ON, '--delete-behind')[0], 1); self.put('film/film.js', b'new'); code, said = self.film(*self.ON, '--delete-behind'); self.assertEqual((code, self.drawn()), (0, 240), said)
    def test_other_settings_are_encoded_again_from_the_kept_frames(self): self.trouble.append('no sound today'); self.assertEqual(self.film(*self.ON)[0], 1); code, said = self.film(*self.ON, '--qp', '30'); self.assertEqual((code, self.drawn(), self.arrived()), (0, 0, 240), said)
    def only_the_sound_is_missing(self, *on):
        """All pictures are in the silent film, and their frames are gone: it is all that is left of the drawing. Returns the files that nobody may touch now."""
        self.trouble.append('no sound today'); code, said = self.film(*(on or self.ON), '--delete-behind'); self.assertEqual(code, 1, said); left = {n: sha(self.get('out/' + n)) for n in self.big()}; self.assertIn('x.silent.mp4', left); self.assertTrue([n for n in left if n.endswith('.kept')]); os.remove(self.path('arrived.json')); return left
    def test_a_silent_film_without_its_frames_is_never_deleted_unasked(self):
        plain = '--segment', '.5'; left = self.only_the_sound_is_missing()
        for more, words in (((*self.ON, '--qp', '25'), ('quality 17 (now 25)',)), ((*self.ON, '--preset', 'fast'), ('preset slow (now fast)',)), ((*self.ON, '--samples', '3'), ('samples 24 (now 3)',)), (('--encoder', 'hevc_nvenc', *plain), ('encoder libx264 (now hevc_nvenc)',)), (('--encoder', 'auto', '--qp', '25', *plain), ('quality 17 (now 25)',)),
                            (plain, ('--encoder libx264 --qp 17 --preset slow --delete-behind',)), ((*self.ON, '--part', '1/1'), ('--delete-behind', 'another --out')), ((*plain, '--guess', '3'), ('--delete-behind', 'another --out'))):
            with self.subTest(more):
                with mock.patch.dict(os.environ, SOMA_STANDIN_CAN='hevc_nvenc'): code, said = self.film(*more)
                self.assertEqual((code, [j for j in self.jobs if j != 'check']), (1, []), said); self.assertEqual({n: sha(self.get('out/' + n)) for n in self.big()}, left, said); [self.assertIn(w, said) for w in ('out/x.silent.mp4', 'removed', *words)]; self.assertNotIn('All frames are kept', said)
        one = self.path('out/' + next(n for n in left if n.endswith('.kept'))); os.rename(one, one + '-away'); code, said = self.film(*self.ON, '--delete-behind'); os.rename(one + '-away', one); self.assertEqual((code, {n: sha(self.get('out/' + n)) for n in self.big()}), (1, left), said); self.assertIn('.kept files are missing', said)
        code, said = self.film(*self.ON, '--delete-behind'); self.assertEqual((code, self.jobs, self.drawn(), self.big()), (0, ['check', 'verify'], 0, ['x.mp4']), said)
    def test_finished_pictures_of_the_other_depth_are_never_deleted_unasked(self):
        size = '--segment', '.5', '--size', '192x108'; ten = '--encoder', 'hevc_nvenc', *size; self.facts = dict(stream=dict(bits=10, codec='hvc1.2.4.L93.B0')); bits = lambda: json.loads(self.get('out/x.mp4.json'))['encoder']['bits']
        with mock.patch.dict(os.environ, SOMA_STANDIN_CAN='hevc_nvenc'):
            left = self.only_the_sound_is_missing(*ten, '--bits', '10')
            for more, word in ((ten, 'bits 10 (now 8)'), ((*ten, '--bits', '8', '--delete-behind'), 'bits 10 (now 8)'), (size, '--encoder hevc_nvenc --qp 24 --preset p6 --bits 10 --delete-behind')):
                with self.subTest(more): code, said = self.film(*more); self.assertEqual((code, [j for j in self.jobs if j != 'check'], {n: sha(self.get('out/' + n)) for n in self.big()}), (1, [], left), said); self.assertIn(word, said)
            code, said = self.film(*ten, '--bits', '10', '--delete-behind'); self.assertEqual((code, self.jobs, self.drawn(), bits()), (0, ['check', 'verify'], 0, 10), said); os.remove(self.path('out/x.mp4')); self.facts['stream']['bits'] = 8
            with mock.patch.dict(os.environ, SOMA_STANDIN='no10'):      # 10 does not work here, so the first command got 8. The very same command again must know its own film
                self.only_the_sound_is_missing(*ten, '--bits', '10'); code, said = self.film(*ten, '--bits', '10', '--delete-behind'); self.assertEqual((code, self.jobs, self.drawn(), bits()), (0, ['check', 'verify'], 0, 8), said)
    def test_auto_takes_the_encoder_of_the_finished_pictures(self):
        on = '--encoder', 'auto', '--segment', '.5'
        with mock.patch.dict(os.environ, SOMA_STANDIN_CAN='h264_nvenc'): self.only_the_sound_is_missing(*on)
        code, said = self.film(*on, '--delete-behind'); self.assertEqual((code, self.jobs, self.drawn()), (0, ['check', 'verify'], 0), said); self.assertIn('h264_nvenc', said); self.assertEqual(json.loads(self.get('out/x.mp4.json'))['encoder']['name'], 'h264_nvenc')
    def test_fresh_begins_again_without_the_finished_pictures(self):
        for on in (self.ON, ('--segment', '.5')):
            with self.subTest(on): self.only_the_sound_is_missing(); code, said = self.film(*on, '--qp', '25', '--fresh'); self.assertEqual((code, self.drawn(), self.big()), (0, 240, ['x.mp4']), said); os.remove(self.path('out/x.mp4'))
    def test_files_that_the_encoder_removed_are_missing_for_a_part(self):
        """An encoder that did not come to its end leaves its list behind. For --part, and for the encoder of the browser, only a file that is there counts."""
        self.only_the_sound_is_missing(); os.rename(self.path('out/x.silent.json'), self.path('out/elsewhere.json')); code, said = self.film(*self.ON, '--part', '1/1'); self.assertEqual((code, len([n for n in self.big() if n.endswith('.frames')])), (0, 8), said)
    def test_the_report_names_the_quality_that_was_used(self):
        code, said = self.film(*self.ON, '--to', '1'); x = json.loads(self.get('out/x.mp4.report.json'))['settings']; self.assertEqual((code, x['encoder']['quality'], x.get('qp', 17)), (0, 17, 17), said); self.assertEqual(self.film('--to', '1')[0], 0); self.assertEqual(json.loads(self.get('out/x.mp4.report.json'))['settings']['qp'], 24)
    def test_the_same_command_again_after_the_film_is_finished(self):
        for _ in range(2): code, said = self.film(*self.ON, '--to', '1', '--delete-behind'); self.assertEqual((code, self.drawn(), self.arrived(), self.big()), (0, 60, 60, ['x.mp4']), said)      # everything is made again, as without ffmpeg, and the film from before stays until then
    def nothing_looks_finished(self, said): self.assertFalse([n for n in self.big() if n.endswith(('.mp4', '.part', '.silent.json'))], said); self.assertFalse(self.E.locked(self.path('out/frames/out-x.taken.lock')), 'the encoder is still at work'); self.assertFalse(os.path.exists(self.path('out/x.mp4')))
    def test_the_disk_is_full_or_ffmpeg_ends_too_early(self):
        for fault, more, word in (('full=100', '--delete-behind', 'the disk is full. Make room, then run the same command again'), ('full=100', '--follow', 'the disk is full. Make room, then run the same command again'), ('early=100', '--delete-behind', 'pictures'), ('early=239', '--delete-behind', '239 pictures, should be 240')):
            with self.subTest((fault, more)):
                with mock.patch.dict(os.environ, SOMA_STANDIN=fault): code, said = self.film(*self.ON, more)
                self.assertEqual(code, 1, said); self.assertIn(word, said); self.assertIn('have to be drawn again' if more == '--delete-behind' else 'kept', said); self.assertFalse(os.path.exists(self.path('out/x.mp4'))); self.assertFalse(os.path.exists(self.path('out/x.silent.mp4')), said)
                code, said = self.film(*self.ON, more); self.assertEqual((code, self.arrived(), self.big()), (0, 240, ['x.mp4']), said); os.remove(self.path('out/x.mp4'))
    def test_the_disk_fills_up_while_the_frames_are_drawn(self):
        real, n = shutil.disk_usage, [0]
        def usage(p): n[0] += 1; return types.SimpleNamespace(free=9e11 if n[0] < 5 else 5e8)
        with mock.patch.object(S.shutil, 'disk_usage', usage): code, said = self.film(*self.ON, '--delete-behind')
        self.assertEqual(code, 1, said); self.assertIn('the disk is getting full', said); self.nothing_looks_finished(said); self.assertEqual(self.film(*self.ON, '--delete-behind')[0], 0)
    def test_stopped_by_hand(self):
        n = []
        def fourth(): n.append(1); len(n) == 4 and _thread.interrupt_main()
        code, said = self.film(*self.ON, '--delete-behind', drawing=fourth); self.assertEqual(code, 1, said); self.assertIn('stopped. Frames that were not yet removed behind the encoder are kept', said); self.assertIn('Frames that --delete-behind removed have to be drawn again', said); self.nothing_looks_finished(said)
        def later():      # all is drawn, and ffmpeg is in the middle of its work
            end = time.time() + 60
            while not os.path.exists(self.path('out/x.silent.mp4.part')) and time.time() < end: time.sleep(.05)
            time.sleep(1); _thread.interrupt_main()
        t0 = time.time(); threading.Thread(target=later, daemon=True).start()
        with mock.patch.dict(os.environ, SOMA_STANDIN='slow=.2'): code, said = self.film(*self.ON)
        self.assertEqual(code, 1, said); self.assertIn('stopped. All finished frames are kept', said); self.nothing_looks_finished(said); self.assertLess(time.time() - t0, 40, 'the encoder did not hear it'); self.assertEqual(len([n for n in self.big() if n.endswith('.frames')]), 8)
        code, said = self.film(*self.ON); self.assertEqual((code, self.drawn(), self.arrived()), (0, 0, 240), said)
    def test_a_second_command_at_the_same_time(self):
        seen = []; tool = lambda *w: subprocess.run([sys.executable, *w], cwd=self.root, capture_output=True, text=True, encoding='utf8', timeout=60)
        def second():
            if seen: return
            seen.append(tool('tools/soma.py', 'film', *self.ON, '--film', 'tests/minifilm.js', '--size', '64x36', '--audio', 'film/audio/mix.wav', '--out', 'out/x.mp4', '--delete-behind')); seen.append(tool('tools/encode.py', 'out-x', '--out', 'out/y.mp4')); seen.append(tool('tools/encode.py', 'out-x', '--follow', '--out', 'out/y.mp4', '--to', '4'))
        code, said = self.film(*self.ON, '--delete-behind', drawing=second); self.assertEqual((code, self.arrived()), (0, 240), said)
        for p, word in zip(seen, ('another command is making out/x.mp4 right now', 'tools/soma.py is working on these frames right now', 'another encoder is taking these frames right now'), strict=True): self.assertEqual(p.returncode, 1, p.stdout + p.stderr); self.assertIn(word, p.stdout); self.assertNotIn('Traceback', p.stderr)
        self.assertEqual(self.big(), ['x.mp4'])
    def test_the_encoder_of_a_command_that_was_killed_is_waited_for(self):
        os.makedirs(self.path('out/frames/out-x')); lock = self.E.grab(self.path('out/frames/out-x.taken.lock')); word, seen = 'the encoder of an earlier command is still at work', []
        def later():
            end = time.time() + 60
            while word not in self.said.getvalue() and time.time() < end: time.sleep(.05)
            time.sleep(1); seen.append('frames' in self.jobs); lock.close()
        threading.Thread(target=later, daemon=True).start(); code, said = self.film(*self.ON, '--to', '1'); self.assertEqual((code, self.arrived()), (0, 60), said); self.assertIn(word, said); self.assertEqual(seen, [False], 'something was drawn meanwhile')
    def test_one_of_two_cards_is_lost_in_the_middle(self):
        """Twelve browsers on two cards. After ten files all six on card 1 lose what they have at the same moment. Then they do not start any more, or they start and lose every file."""
        for again in ('do not start', 'lose every file'):
            with self.subTest(again):
                gate, lock, n, dead = threading.Barrier(6, timeout=20), threading.Lock(), [0], threading.Event(); real, works = S.Work.settle, []
                def settle(w, *a): works.append(w); real(w, *a)
                def play(card, r):
                    if r is None: return card == '1' and dead.is_set() and again == 'do not start'
                    with lock: n[0] += 1; late = n[0] > 10
                    if card == '1' and dead.is_set(): return True
                    if card == '1' and late: gate.wait(); dead.set(); return True
                    if late and not dead.is_set() or dead.is_set() and sum(works[-1].tries.values()) < 6 and not works[-1].dead: dead.wait(20); time.sleep(.5)      # so that no file of the other card comes between the six
                    end = time.time() + 20
                    while dead.is_set() and again == 'do not start' and 'on graphics card 1' not in self.said.getvalue() and time.time() < end: time.sleep(.05)      # else card 0 is ready before anybody has given up card 1
                with mock.patch.object(S.Work, 'settle', settle), mock.patch.dict(os.environ): os.environ.pop('SOMA_BROWSERS', None); code, said = self.film('--encoder', 'libx264', '--segment', '.1', '--workers', '12', '--cards', '0,1', '--delete-behind', play=play)
                self.assertEqual((code, self.arrived(), self.big()), (0, 240, ['x.mp4']), said); self.assertGreaterEqual(said.count('missing, try'), 6, said); self.assertIn('graphics card 1', said); os.remove(self.path('out/x.mp4'))
    def test_a_browser_hangs_and_the_encoder_is_not_blamed(self):
        hung = []
        def play(card, r):
            if r and r['a'] == 60 and not hung: hung.append(1); S.Work.PATIENCE = 1; time.sleep(4); return True      # from here on: before, the encoder is still starting
        with mock.patch.object(S.Work, 'PATIENCE', 60): code, said = self.film('--encoder', 'libx264', '--segment', '.1', '--workers', '2', '--delete-behind', play=play)
        self.assertEqual((code, self.arrived()), (0, 240), said); self.assertNotIn('has not taken a file', said); self.assertEqual(hung, [1]); os.remove(self.path('out/x.mp4'))
        with mock.patch.object(S.Work, 'PATIENCE', 1), mock.patch.dict(os.environ, SOMA_STANDIN='slow=.7'): code, said = self.film('--encoder', 'libx264', '--segment', '.1', '--workers', '2', '--delete-behind')
        self.assertEqual(code, 1, said); self.assertIn('the encoder has not taken a file of frames', said); self.nothing_looks_finished(said)
    def test_the_drawing_ends_with_an_error(self):
        def broken(): p = self.path('out/frames/out-x/000090-000120.frames'); os.path.isfile(p) and os.remove(p)      # this one never succeeds
        code, said = self.film(*self.ON, '--delete-behind', drawing=broken)
        self.assertEqual(code, 1, said); self.assertIn('000090-000120.frames failed four times, and the encoder waits', said); self.assertFalse([n for n in self.big() if n.endswith(('.mp4', '.part'))], self.big())
    def test_what_does_not_work_is_said_before_the_first_picture(self):
        for more, word in ((('--follow',), 'belong to ffmpeg'), (('--delete-behind',), 'belong to ffmpeg'), (('--encoder', 'libx264', '--args', 'mode=transitions'), 'by the browser only'), (('--encoder', 'libx264', '--delete-behind', '--keep-frames'), 'Say only one'), (('--encoder', 'libx264', '--cards', 'a'), '--cards is a list'), (('--guess', '2'), 'from 3 on'), (('--encoder', 'hevc_nvenc'), 'was built without it'), (('--encoder', 'libx264', '--preset', 'p6'), 'does not belong to libx264'), (('--encoder', 'libx264', '--ffmpeg', 'nowhere'), 'was not found')):
            with self.subTest(more): code, said = self.film(*more); self.assertEqual((code, self.jobs), (1, []), said); self.assertIn(word, said)
    def test_a_browser_without_an_encoder_names_the_other_way(self):
        seen = []
        def no(job, **k): seen.append(job.get('part')); return False
        with mock.patch.object(S, 'run', no), mock.patch.object(sys, 'argv', ['soma.py', 'film', '--film', 'tests/minifilm.js', '--size', '64x36', '--out', 'out/x.mp4', '--to', '1']), self.assertRaises(SystemExit): S.main()
        self.assertIn('--encoder auto makes the film with ffmpeg instead', self.said.getvalue()); self.assertEqual(seen, [None])
    def test_every_browser_gets_its_card(self):
        a = types.SimpleNamespace(workers=5, restart=3, W=64, H=36, cards='0,2'); w = S.Work(a, dict(dir='out/f'), {}, [], None, None, None, dict(drawing=dict(minutes=0), ranges=[])); self.assertEqual([w.cards[k % len(w.cards)] for k in range(5)], ['0', '2', '0', '2', '0'])
    def test_a_browser_that_cannot_play_it_is_not_a_yes(self):
        heard = dict(ok=True, seconds=4.); x = dict(result='not checked', wrong=[], blind=['this browser has no decoder for hvc1'], pictures=[], sound=heard, noPlayer='hvc1', compared=True); ok = dict(pictures=7, each=[dict(picture=i) for i in (0, 50, 100, 150, 200, 239)])
        self.assertEqual(S.proven(True, x, 240, 4., ok), ([], []), 'ffmpeg compared the pictures, the browser heard the sound'); self.assertEqual(S.proven(True, x, 240, 4., dict(pictures=7, first=90, each=[dict(picture=90 + p['picture']) for p in ok['each']])), ([], []), 'the numbers of ffmpeg count from the beginning of the film')
        for what, y, q in (('nobody compared the pictures', x, None), ('too few were compared', x, dict(ok, pictures=2)), ('the last one was not', x, dict(ok, each=ok['each'][:-1])), ('the sound was not heard', dict(x, sound=None), ok), ('something else was not seen either', dict(x, blind=x['blind'] + ['the check broke off']), ok), ('the browser has a player but showed nothing', {k: v for k, v in x.items() if k != 'noPlayer'}, ok)):
            with self.subTest(what): self.assertTrue(S.proven(True, y, 240, 4., q)[1])
        self.assertTrue(S.proven(True, dict(x, wrong=['the sound is another one']), 240, 4., ok)[0]); y = dict(x, result='passed', blind=[], compared=False, pictures=[dict(picture=i, ok=True) for i in (0, 60, 120, 180, 239)]); self.assertTrue(S.proven(True, y, 240, 4.)[1], 'nothing to compare with is not a yes for the film command'); self.assertEqual(S.proven(True, y, 240, 4., ok), ([], []))

class Sound(Film):
    def wrong(self, b, until=4, film='film/film.js'): self.put('film/audio/mix.wav', b); self.made(); return S.sound(types.SimpleNamespace(audio='film/audio/mix.wav', film=film), until)
    def test_what_the_encoder_can_read_is_accepted(self):
        for what, b in dict(usual=wav(), sixteen=wav(bits=16), float=wav(bits=32, kind=3), mono=wav(ch=1), wide=wav(kind=0xFFFE, extra=WIDE), older_rate=wav(rate=44100), nearly=wav(3.96)).items(): self.assertIsNone(self.wrong(b), what)
        self.assertIsNone(self.wrong(wav(9), 4, 'tests/minifilm.js')); self.assertIsNone(self.wrong(wav(2), 1.5))
    def test_everything_else_is_refused_in_plain_words(self):
        for what, b, word in (('text', b'this is not sound', 'not a WAV'), ('empty', b'', 'not a WAV'), ('cut short', wav(cut=20000), 'cut short'), ('no sound in it', wav()[:48], 'without sound'), ('eight bit', wav(bits=8), 'cannot be read here'), ('whole numbers of 32 bit', wav(bits=32), 'cannot be read here'), ('packed', wav(kind=85), 'cannot be read here'), ('six channels', wav(ch=6), '6 channels'),
                              ('96 kHz', wav(rate=96000), '96000'), ('too short', wav(3.9), 'would be silent'), ('of a longer film', wav(4.2), 'do not belong together'), ('header only', wav()[:12], 'without sound'), ('no description', b'RIFF\0\0\0\0WAVE' + chunk(b'data', bytes(99)), 'does not say')):
            with self.subTest(what): self.assertIn(word, self.wrong(b) or 'accepted')
    def test_file_times_say_nothing(self):
        for n, t in (('voice.wav', 100), ('voice.json', 200), ('mix.wav', -300)): t += time.time(); os.utime(self.path('film/audio/' + n), (t, t))      # as after copying the project
        code, said = self.film('--to', '1'); self.assertEqual(code, 0, said); self.assertNotIn('[warn]', said)
    def test_a_mix_of_something_else_is_refused(self):
        for n, word in (('voice.json', 'the captions'), ('voice.wav', 'voice.wav'), ('mix.wav', 'made.json')):
            with self.subTest(n):
                old = self.get('film/audio/' + n); self.put('film/audio/' + n, wav(level=3) if n == 'mix.wav' else b'{"new":1}'); code, said = self.film('--to', '1'); self.assertEqual((code, self.jobs), (1, []), said); self.assertIn(word, said); self.assertIn('Mix again', said); self.put('film/audio/' + n, old)
        self.made(**{'music.wav': '0' * 20}); self.assertEqual(self.film('--to', '1')[0], 0, 'a part that is not on this computer proves nothing'); self.put('film/audio/music.wav', b'x'); self.assertEqual(self.film('--to', '1')[0], 1)
    def test_a_mix_nobody_knows_anything_about_is_used_with_a_warning(self):
        for note in (None, b'{"music": {}}', b'not json', b'[]', b'{"mix": {"files": {}, "from": null}}'):
            with self.subTest(note):
                self.put('film/audio/made.json', note or b''); note is None and os.remove(self.path('film/audio/made.json')); code, said = self.film('--to', '1'); self.assertEqual(code, 0, said); self.assertEqual(said.count('[warn]'), 1, said); self.assertIn('nobody can tell', said)
    def test_another_mix_is_compared_with_the_voice_of_the_captions(self):
        for n in ('mix.wav', 'made.json'): self.put('out/audio/try/' + n, self.get('film/audio/' + n))
        a = '--to', '1', '--audio', 'out/audio/try/mix.wav'; code, said = self.film(*a); self.assertEqual(code, 0, said); self.assertNotIn('[warn]', said); self.put('film/audio/voice.json', b'{"new":1}'); code, said = self.film(*a); self.assertEqual((code, self.jobs), (1, []), said); self.assertIn('the captions', said)
    def test_a_broken_mix_is_refused_before_any_browser_starts(self): self.put('film/audio/mix.wav', b'this is not sound'); code, said = self.film('--to', '1'); self.assertEqual((code, self.jobs), (1, [])); self.assertIn('not a WAV', said)
    def replaced(self, when):
        a, b = self.get('film/audio/mix.wav'), wav(level=2); left = [1]
        code, said = self.film('--to', '2', **{when: lambda: left and left.pop() and (self.put('film/audio/mix.wav', b), self.made())}); self.assertEqual(code, 0, said); self.assertEqual((self.note()['sha256'], self.heard), (sha(a), sha(a)), 'the film has the sound from the start, and its note says so'); self.assertIn('was made again', said); self.assertEqual(self.drawn(), 120)
        code, said = self.film('--to', '2'); self.assertEqual((code, self.drawn()), (0, 0), 'new sound, and no new pictures'); self.assertEqual((self.note()['sha256'], self.heard), (sha(b), sha(b))); self.assertNotIn('was made again', said); self.assertFalse([n for _, _, N in os.walk(self.path('out')) for n in N if n.endswith(('.frames', '.wav'))], 'at the end nothing big stays on the disk')
    def test_the_mix_is_replaced_while_the_film_is_drawn(self): self.replaced('drawing')
    def test_the_mix_is_replaced_while_the_film_is_encoded(self): self.replaced('encoding')
    def test_voice_and_mix_are_made_again_just_before_the_sound_is_copied(self):
        real = shutil.copyfile
        def copyfile(a, b, **k):
            if a.endswith('mix.wav'): self.put('film/audio/voice.json', b'{"new":1}'); self.put('film/audio/mix.wav', wav(level=2))
            return real(a, b, **k)
        with mock.patch.object(S.shutil, 'copyfile', copyfile): code, said = self.film('--to', '1')
        self.assertEqual((code, self.jobs), (1, []), said); self.assertIn('Mix again', said); self.made(); self.assertEqual(self.film('--to', '1')[0], 0)
    def test_the_old_mix_is_copied_and_the_new_one_arrives_a_moment_later(self):
        real, old = shutil.copyfile, self.get('film/audio/voice.json')
        for known in (True, False):      # with and without a note of what the mix was made from
            with self.subTest(known=known):
                self.put('film/audio/voice.json', old); self.put('film/audio/mix.wav', wav()); self.made(); known or os.remove(self.path('film/audio/made.json')); freeze = S.freeze
                def frozen(*a): self.put('film/audio/voice.json', b'{"new":1}'); return freeze(*a)      # the new voice is there before the code is copied, so the captions would be new
                def copyfile(a, b, **k):
                    r = real(a, b, **k)
                    if a.endswith('mix.wav'): self.put('film/audio/mix.wav', wav(level=2)); known and self.made()
                    return r
                with mock.patch.object(S, 'freeze', frozen), mock.patch.object(S.shutil, 'copyfile', copyfile): code, said = self.film('--to', '1')
                self.assertEqual((code, self.jobs), (1, []), said); self.assertEqual(self.film('--to', '1')[0], 0)
    def test_the_voice_is_made_again_while_the_film_is_drawn(self): code, said = self.film('--to', '1', drawing=lambda: self.put('film/audio/voice.json', b'{"new":1}')); self.assertEqual(code, 0, said); self.assertIn('still has the old voice, in the captions and in the sound', said)
    def test_the_note_says_what_the_sound_is(self): self.assertEqual(self.film('--to', '1')[0], 0); n = self.note(); self.assertEqual({k: n[k] for k in ('file', 'id', 'seconds', 'rate', 'channels', 'bits')}, dict(file='film/audio/mix.wav', id=sha(wav())[:20], seconds=4, rate=48000, channels=2, bits=24))
    def test_the_reel_knows_before_the_drawing_how_much_sound_it_needs(self):
        clip = {'i': 1, 'id': 'x', 'a': 'x', 'b': 'y', 'mid': 5, 'from': 270, 'count': 60}; code, said = self.film('--args', 'mode=transitions', '--out', 'out/x.mp4', clips=[clip]); self.assertEqual((code, self.jobs), (1, ['check'])); self.assertIn('would be silent', said)
    def test_the_sound_must_last_until_the_last_picture_and_not_only_until_to(self):      # 5.03 s at 24 pictures a second ends with picture 121, at 5.042 s. The encoder forgives 0.05 s
        for sec, code in ((4.99, 1), (4.995, 0)): self.put('film/audio/mix.wav', wav(sec)); self.made(); r = self.film('--to', '5.03', '--fps', '24'); self.assertEqual(r[0], code, r[1]); self.assertEqual(self.jobs == [], code == 1)
    def test_a_silent_film_and_a_part_need_no_sound(self):
        os.remove(self.path('film/audio/mix.wav')); self.assertEqual(self.film('--to', '1', '--part', '1/1')[0], 0); self.assertEqual((self.jobs, self.rates), (['check', 'frames'], {0}))
        code, said = self.film('--to', '1', '--audio', ''); self.assertEqual(code, 0, said); self.assertEqual((self.jobs, self.rates), (['check', 'encode', 'verify'], {0}), 'nothing asks for a sound encoder'); self.assertIsNone(self.note())
        code, said = self.film('--to', '1', '--audio'); self.assertEqual(code, 0, 'PowerShell drops an empty word: ' + said); self.assertNotIn('sound.wav', said); self.assertEqual(self.rates, {0})
    def test_the_browser_is_asked_for_the_sound_that_there_is(self): self.put('film/audio/mix.wav', wav(rate=44100)); self.made(); self.assertEqual(self.film('--to', '1')[0], 0); self.assertEqual(self.rates, {44100})

class Kept(Film):
    """What happens to the frames that are on the disk already."""
    def setUp(self): super().setUp(); self.dir = 'out/frames/out-x/'; self.film('--to', '3', '--keep-frames'); self.names = [f'{i:06d}-{i + 60:06d}.frames' for i in (0, 60, 120)]
    def all(self): return {n: self.get(self.dir + n) for n in os.listdir(self.path(self.dir))}
    def change(self, n, **k): p = self.dir + n + '.json'; j = json.loads(self.get(p)); j['want'].update(k); self.put(p, json.dumps(j).encode())
    def test_nothing_is_drawn_twice(self): self.assertEqual(self.film('--to', '3', '--keep-frames')[0], 0); self.assertEqual(self.drawn(), 0)
    def test_outdated_frames_stay_until_new_ones_take_their_place(self):
        self.put('film/audio/voice.json', b'{"new":1}'); self.made(); was = self.all(); self.put(self.dir + 'x.frames.part', b'x'); os.remove(self.path(self.dir + self.names[2] + '.json')); code, said = self.film('--to', '3', drawing=lambda: S.STOP.set())
        now = self.all(); self.assertEqual(code, 1); self.assertIn('1 without its .json', said); self.assertNotEqual(now[self.names[0] + '.json'], was[self.names[0] + '.json']); self.assertEqual({n: now.get(n) for n in self.names[1:]}, {n: was[n] for n in self.names[1:]}, 'after the stop the others are still there'); self.assertNotIn('x.frames.part', now)
        S.STOP.clear(); self.assertEqual(self.film('--to', '3', '--keep-frames')[0], 0); self.assertEqual(self.drawn(), 120)
    def test_frames_of_an_older_version_are_drawn_again_without_a_question(self):
        [self.change(n, form='nv12-bt709-tv, minus the row above, deflate-raw / 1') for n in self.names]; was = self.all()
        with mock.patch.object(S, 'MUCH', 0): code, said = self.film('--to', '3', '--part', '1/3')
        self.assertEqual(code, 0, said); self.assertIn('older version', said); self.assertEqual(self.drawn_of('.part-1-of-3'), 60); now = self.all(); self.assertEqual({n: b for n, b in now.items() if not n.startswith(self.names[0])}, {n: b for n, b in was.items() if not n.startswith(self.names[0])}, 'the other parts are left alone')
    def drawn_of(self, part): return json.loads(self.get(f'out/x.mp4{part}.report.json'))['drawing']['drawn']
    def test_frames_of_another_piece_are_not_deleted_without_a_line_about_it(self):
        code, said = self.film('--from', '1', '--to', '3', '--keep-frames'); self.assertEqual(code, 0, said); self.assertIn('1 files of frames from an earlier run', said); self.assertEqual(self.drawn(), 0); self.assertNotIn(self.names[0], self.all()); self.assertNotIn('earlier run', self.film('--from', '1', '--to', '3')[1])
    def test_a_folder_among_the_frames(self):
        """Somebody copied the whole folder of another computer instead of its files."""
        self.put(self.dir + 'from-the-mac/000180-000240.frames', b'x'); files = lambda: {n: self.get(self.dir + n) for n in os.listdir(self.path(self.dir)) if n != 'from-the-mac'}; was = files(); code, said = self.film('--to', '3', '--from', '1'); self.assertEqual(code, 1); self.assertIn('from-the-mac', said); self.assertIn('Nothing was deleted', said); self.assertEqual(files(), was); self.assertEqual(self.get(self.dir + 'from-the-mac/000180-000240.frames'), b'x')
    def test_many_frames_for_other_settings_are_never_deleted_without_a_word(self):
        [self.change(n, samples=99) for n in self.names]; was = self.all()
        with mock.patch.object(S, 'MUCH', 0):
            code, said = self.film('--to', '3'); self.assertEqual((code, self.all()), (1, was)); self.assertIn('--fresh', said)
            code, said = self.film('--to', '3', '--part', '1/3'); self.assertEqual((code, self.all()), (1, was)); self.assertNotIn('--fresh', said); self.assertIn('by hand', said); self.assertEqual(self.film('--to', '3', '--fresh')[0], 0)

class Header(Project):
    WANT = dict(film='film/film.js', size='64x36', fps=60, samples=2, captions=True, form=S.FORM); R = dict(name='a.frames', a=10, b=14, clip=None)
    def why(self, b, note=None, r=R): self.put('a.frames', b); self.put('a.frames.json', note or beside(self.WANT, b)); return S.fault(self.path('a.frames'), self.WANT, r, self.root, {})
    def test_the_note_of_another_file(self):
        """Two files with the same name and size, drawn with other settings on two computers: each note only counts for its own file."""
        a, b = frames_file(self.WANT, self.R), frames_file(self.WANT, self.R, dict(gpu='another card')); self.assertIsNone(self.why(a)); self.assertIsNone(self.why(b)); self.assertEqual(self.why(a, beside(self.WANT, b)), self.why(b, beside(self.WANT, a))); self.assertIn('note', self.why(a, beside(self.WANT, b)))
    def test_the_server_writes_a_note_that_fits(self):
        srv = self.serve(src=self.root, want=self.WANT); b = frames_file(self.WANT, self.R); self.assertEqual(self.ask(srv, 'POST', '/__save?path=out/frames/x/a.frames', b, Cookie='soma=' + srv.key)[0], 200); self.assertIsNone(S.fault(self.path('out/frames/x/a.frames'), self.WANT, self.R, self.root, {}))
    def test_the_right_file(self): self.assertIsNone(self.why(frames_file(self.WANT, self.R))); self.assertEqual(S.card(self.path('a.frames')), 'a card')
    def test_one_wrong_bit_anywhere(self):
        good = frames_file(self.WANT, self.R); end = 4 + struct.unpack('>I', good[:4])[0] + 32
        for i in [0, 1, 2, 3, *range(4, end - 32, 7), *range(end - 32, end, 5), end - 1, len(good) - 1]: self.assertEqual(self.why(good[:i] + bytes([good[i] ^ 1]) + good[i + 1:]), 'damaged', f'byte {i}')
        for b in (b'', good[:3], good[:50], good[:-1], good + b'x'): self.assertEqual(self.why(b), 'damaged')
    def test_a_whole_header_that_says_something_else(self):
        for c in (dict(W=65), dict(H=37), dict(W=36, H=64), dict(fps=61), dict(form='x'), dict(clip=dict(i=1)), dict(frames=[10, 11, 12, 14]), dict(frames=[10, 11, 12]), dict(bytes=[1]), dict(sums=['x'] * 4), dict(sums=[]), dict(bytes=[-1] * 4), dict(bytes=None)): self.assertIsNotNone(self.why(frames_file(self.WANT, self.R, c)), c)
    def test_what_only_the_encoder_used_to_refuse(self):
        for what, b, r in odd_ones(self.WANT, self.R): self.assertIsNotNone(self.why(b, r=r), what)

class Python(unittest.TestCase):
    def test_an_old_one_is_told_so_before_anything_starts(self):
        for a in ('serve', 'film'):
            p = subprocess.run([sys.executable, '-c', f'import sys, runpy; sys.version_info = (3, 9, 1); sys.argv = ["soma.py", "{a}"]; runpy.run_path({TOOL!r}, run_name="__main__")'], capture_output=True, text=True, timeout=60); self.assertEqual(p.returncode, 1); self.assertIn('needs Python 3.10 or newer, and this is Python 3.9', p.stderr)
    def test_an_old_one_can_read_the_file_far_enough_to_say_it(self):
        with open(TOOL, encoding='utf8') as f: ast.parse(f.read(), feature_version=(3, 7))

if __name__ == '__main__': unittest.main(warnings='ignore')
