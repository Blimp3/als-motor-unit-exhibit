#!/usr/bin/env python3
"""The server's side of the Studio's Record button. No browser, about 20 seconds: python tests/record_test.py
One real recording of one second with everything that belongs to it, one to three minutes: python tests/record_test.py Real
Everything but Real happens in a temporary folder, and a small stand-in plays the film command: it says the same lines and starts a program of its own, as the real one starts browsers.
The page's side: python tools/soma.py script tests/app.js --args "only=record" """
import concurrent.futures, ctypes, http.client, json, os, re, shutil, subprocess, sys, threading, time, unittest
from unittest import mock
sys.dont_write_bytecode = True; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import soma_test as T
S, REAL = T.S, 'Real' in ' '.join(sys.argv[1:])
FAKE = r"""
import json, os, subprocess, sys, time
root = os.getcwd(); mode = open('mode.txt').read(); a = dict(zip(sys.argv[1::2], sys.argv[2::2])); out = a['--out']; say = lambda t: print(t, flush=True); name = out[:-4].replace('/', '-')
with open('asked.txt', 'a') as f: f.write(json.dumps([sys.argv[1:], os.environ['SOMA_TELL'], os.environ['TEMP']]) + '\n')
b = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(100)'], stdout=subprocess.DEVNULL)
with open('pids.txt', 'a') as f: f.write(f'{os.getpid()} {b.pid}\n')
os.makedirs(os.path.join(os.environ['TEMP'], 'soma-profile', 'Default')); [os.makedirs(f'out/frames/{d}{name}', exist_ok=True) for d in ('', 'code/')]; open(f'out/frames/{name}.lock', 'w').close()
if mode.startswith('say '): [say(x) for x in json.loads(mode[4:])]; b.kill(); sys.exit(1)
say('graphics card: a card'); say('60 frames in 1 files. To draw: 60 frames in 1 files (1 missing). 3 workers, 1.2 GB needed, 99.0 GB free'); say('10/60 frames, 5 ms each, about 0 min to go')
if mode == 'long': say('[1] [warn] only for the console'); say('[warn] the voice is new'); time.sleep(100)
if mode.startswith('warn '): say('[warn] ' + mode[5:])
if mode == 'half': open(f'out/frames/{name}/000000-000060.frames', 'w').close(); say('six tries in a row failed, so it is not one bad file. The reason is above. Finished frames are kept'); b.kill(); sys.exit(1)
say('60/60 frames, 5 ms each, about 0 min to go'); say('encoded 60/60'); say('boxes: ftyp moov mdat')
with open(out, 'w') as f: f.write('the clip')
say(f'{out}: finished and checked'); b.kill()
"""
def alive(pid):
    if os.name != 'nt':
        try: os.kill(pid, 0); return True
        except OSError: return False
    k = ctypes.windll.kernel32; k.OpenProcess.restype = ctypes.c_void_p; h = k.OpenProcess(0x1000, False, pid)
    if not h: return False
    c = ctypes.c_uint32(); k.GetExitCodeProcess(ctypes.c_void_p(h), ctypes.byref(c)); k.CloseHandle(ctypes.c_void_p(h)); return c.value == 259

class Pages(T.Project):
    """Tabs of the page that talk to a server."""
    CHOICE = {'shot': 'cord', 'shape': 'wide', 'quality': 'draft', 'from': 1, 'to': 2.5}
    def setUp(self):
        super().setUp(); [self.put(f'film/shots/{n}.js', b'1') for n in ('cord', 'axon')]; self.put('film/shots/note.txt', b'1'); self.put('fake.py', FAKE.encode()); self.mode('long'); self.srv = self.serve(kind=S.View); self.srv.clips.film = self.fake; self.addCleanup(self.srv.clips.close); self.me = f'http://127.0.0.1:{self.srv.server_port}'; self.tab = self.key()
    fake = property(lambda self: [sys.executable, '-I', self.path('fake.py')])
    def mode(self, t): self.put('mode.txt', t.encode())
    def do(self, do, srv=None, head=None, **o):
        srv = srv or self.srv; r = self.ask(srv, 'POST', '/__record', json.dumps(dict(o, do=do)).encode(), **({'Origin': f'http://127.0.0.1:{srv.server_port}'} if head is None else head)); return r[0], json.loads(r[1]) if r[1] else {}
    def key(self, srv=None): return self.do('key', srv)[1]['key']
    def start(self, key=None, srv=None, **o): return self.do('start', srv, key=key or self.tab, **{**self.CHOICE, **o})
    def look(self, key=None): return self.do('look', key=key or self.tab)[1]
    def until(self, test, what='it happens', s=15):
        t = time.time()
        while time.time() - t < s:
            v = test()
            if v: return v
            time.sleep(.05)
        self.fail(f'never: {what}. {self.look()}')
    def ended(self, *how): return self.until(lambda: (x := self.look())['state'] in (how or ('done', 'failed')) and x, 'the recording ends')
    def pids(self, n=1): self.until(lambda: os.path.isfile(self.path('pids.txt')) and self.get('pids.txt').count(b'\n') >= n, 'the film command starts'); return [int(x) for x in self.get('pids.txt').split()[-2:]]
    def gone(self, pids): self.until(lambda: not any(map(alive, pids)), 'no process is left')
    def asked(self): return [json.loads(x) for x in self.get('asked.txt').splitlines()] if os.path.isfile(self.path('asked.txt')) else []
    def left(self): return sorted(os.path.relpath(os.path.join(d, n), self.root).replace(os.sep, '/') for top in ('out/clips', 'out/frames') for d, k, f in os.walk(self.path(top)) for n in f + k if n not in ('code', 'recording.lock'))

class Who(Pages):
    def test_only_our_own_page_on_this_computer(self):
        for head in ({}, {'Origin': 'https://example.com'}, {'Origin': 'null'}, {'Origin': 'http://127.0.0.1:1'}, {'Origin': self.me.replace('http', 'https')}, {'Origin': f'http://example.com:{self.srv.server_port}', 'Host': f'example.com:{self.srv.server_port}'}):
            for do in ('key', 'look', 'start', 'stop'): self.assertEqual(self.do(do, head=head, key=self.tab, **self.CHOICE), (403, {}), (do, head))
        real = self.srv.finish_request; self.srv.finish_request = lambda sock, at: self.srv.RequestHandlerClass(sock, ('192.168.1.20', 5), self.srv)      # a phone, if this server ever listened to the network
        for do in ('key', 'look', 'start', 'stop'): self.assertEqual(self.do(do, key=self.tab, **self.CHOICE), (403, {}), do)
        self.srv.finish_request = real; self.assertEqual(self.ask(self.srv, 'GET', '/__record')[0], 404); self.assertEqual(self.ask(self.srv, 'POST', '/__record', b'x' * 5000, Origin=self.me)[0], 413)
        for b in (b'', b'[]', b'5', b'{"do":', b'{"do":"dance"}'): self.assertIn(self.ask(self.srv, 'POST', '/__record', b, Origin=self.me)[0], (400, 403), b)
        self.assertEqual(self.asked(), [])
    def test_no_key_or_a_wrong_one(self):
        for key in ('', 'x', self.tab + 'x', None, 5):
            for do in ('look', 'start', 'stop'): self.assertEqual(self.do(do, key=key, **self.CHOICE)[0], 403, (do, key))
        self.assertEqual(self.asked(), [])
    def test_a_second_tab_cannot_look_stop_or_open(self):
        self.assertEqual(self.start()[0], 200); pids = self.pids(); other = self.key(); self.assertNotEqual(other, self.tab)
        self.assertEqual(self.do('look', key=other), (200, {'state': 'none'})); self.assertEqual(self.do('stop', key=other), (200, {'state': 'none'})); code, said = self.start(other, shot='axon'); self.assertEqual(code, 409); self.assertIn('Another tab', said['why']); self.assertIn('If that tab is closed', said['why'], 'a way out')
        self.assertEqual(self.look()['state'], 'running'); self.assertTrue(all(map(alive, pids))); self.do('stop', key=self.tab); self.gone(pids)
        self.mode('quick'); self.assertEqual(self.start()[0], 200); x = self.ended(); self.assertEqual(x['state'], 'done'); file, get = '/' + x['file'], lambda p, **h: self.ask(self.srv, 'GET', p, **h)
        for p in (file, file + '?key=', file + '?key=' + self.tab, file + '?key=' + other, '/out/clips/', '/out/clips/recording.lock', file + '.json?' + x['link'].split('?')[1]): self.assertEqual(get(p)[0], 404, p)
        self.assertEqual(get('/' + x['link'])[:2], (200, b'the clip')); self.assertEqual(get('/' + x['link'], Range='bytes=4-7')[:2], (206, b'clip')); self.assertEqual(get('/' + x['link'], Origin='https://example.com')[0], 403); self.assertEqual(self.do('look', key=other), (200, {'state': 'none'}))

class Choices(Pages):
    def test_the_command_line(self):
        self.mode('quick'); self.assertEqual(self.start()[0], 200); self.ended(); self.assertEqual(self.start(shape='upright', quality='film', to=4, **{'from': -0.0})[0], 200); self.ended()
        a, b = self.asked(); self.assertEqual(a[0], ['--from', '1.000', '--to', '2.500', '--size', '1920x1080', '--samples', '6', '--out', 'out/clips/cord-wide-1.mp4']); self.assertEqual(b[0], ['--from', '0.000', '--to', '4.000', '--size', '1080x1920', '--samples', '24', '--out', 'out/clips/cord-upright-1.mp4'])
        self.assertEqual(a[1], '0'); self.assertRegex(os.path.basename(a[2]), r'^soma-record-'); self.assertFalse(os.path.exists(a[2]), 'its temporary folder is gone')
    def test_everything_else_is_refused(self):      # the film of this project lasts 4 s
        bad = [{'shot': x} for x in ('note', 'nothing', '../axon', 'cord.js', 'cord --fresh', 'cord & calc', '', None, 5, ['cord'], {'a': 1})] + [{'shape': x} for x in ('640x360', 'WIDE', None, ['wide'])] + [{'quality': x} for x in (24, '24', 'best', None, {})]
        bad += [{'from': x} for x in ('1', -1, -.001, None, True, [1], '1 --fresh', float('nan'), float('-inf'), 2.4, 3)] + [{'to': x} for x in ('2', 4.001, 206, 1e300, 10 ** 400, None, True, float('nan'), float('inf'), 1, 0, 1.9)]
        for o in bad: code, said = self.start(**o); self.assertEqual(code, 400, o); self.assertTrue(said['why'], o)
        self.assertEqual(self.asked(), []); self.assertFalse(os.path.exists(self.path('out/clips')))
    def test_a_new_name_every_time(self):
        self.mode('quick'); self.put('out/clips/cord-wide-7.mp4', b'mine'); self.put('out/clips/cord-wide-9.mp4.json', b'its film was deleted'); self.put('out/clips/cord-upright-20.mp4', b'mine'); names = []
        for _ in range(3): self.assertEqual(self.start()[0], 200); names.append(self.ended()['file'])
        self.assertEqual(names, [f'out/clips/cord-wide-{n}.mp4' for n in (10, 11, 12)]); self.assertEqual(self.get('out/clips/cord-wide-7.mp4'), b'mine'); self.assertEqual(self.left(), sorted(['out/clips/cord-upright-20.mp4', 'out/clips/cord-wide-7.mp4', 'out/clips/cord-wide-9.mp4.json'] + names), 'nothing else is left')

class OneAtATime(Pages):
    def test_a_second_press(self): self.assertEqual(self.start()[0], 200); self.pids(); code, said = self.start(shot='axon'); self.assertEqual(code, 409); self.assertIn('already running', said['why']); self.assertEqual(len(self.asked()), 1)
    def test_many_presses_at_the_same_moment(self):
        keys = [self.key() for _ in range(8)]
        with concurrent.futures.ThreadPoolExecutor(8) as pool: got = sorted(c for c, _ in pool.map(self.start, keys))
        self.assertEqual(got, [200] + [409] * 7); self.pids(); time.sleep(.3); self.assertEqual(len(self.asked()), 1)
    def test_two_servers_with_the_same_project(self):
        two = self.serve(kind=S.View); two.clips.film = self.fake; self.addCleanup(two.clips.close); key = self.key(two); self.assertEqual(self.start()[0], 200); pids = self.pids(); code, said = self.start(key, two); self.assertEqual(code, 409); self.assertIn('Another Soma window', said['why'])
        self.assertTrue(all(map(alive, pids))); self.do('stop', key=self.tab); self.mode('quick'); self.assertEqual(self.start(key, two)[0], 200, 'on another port it works the same'); self.until(lambda: self.do('look', two, key=key)[1]['state'] == 'done')

class Progress(Pages):
    def test_the_page_can_find_it_again(self):
        self.assertEqual(self.start()[0], 200); self.until(lambda: self.look()['done'], 'the first pictures'); x = self.look(); self.assertEqual((x['state'], x['step'], x['done'], x['all'], x['file'], x['link'], x['want']), ('running', 'draw', 10, 60, 'out/clips/cord-wide-1.mp4', '', self.CHOICE)); self.assertIsNone(x['left'], 'one number is no speed yet'); self.until(lambda: self.look()['notes'] == ['the voice is new'])
        j = self.srv.clips.job; clock = [j.first]
        with mock.patch.object(S.time, 'time', lambda: clock[0]):
            for t, n in ((2, 14), (4, 18)): clock[0] = j.first + t; self.srv.clips.hear(j, f'{n}/60 frames, 5 ms each')
            self.assertEqual(self.srv.clips.facts(j)['left'], 21, '42 pictures with 2 a second'); clock[0] += 1; self.assertEqual(self.srv.clips.facts(j)['left'], 20); clock[0] += 99; self.assertEqual(self.srv.clips.facts(j)['left'], 0)
        for line, step in (('60/60 frames, 5 ms each', 'encode'), ('encoded 20/60', 'encode'), ('boxes: ftyp', 'check')): self.srv.clips.hear(j, line); self.assertEqual(j.step, step)
    def test_the_real_command_says_the_lines_that_are_read_here(self):
        with open(T.TOOL, encoding='utf8') as f: code = f.read()
        for part in ("print(f'{total} frames in {len(plan)} files. To draw: {total - have} frames", "print(f'{self.seen}/{self.frames} frames, ", "print(f'encoded {done[0]}/{total}'", "return [f'boxes: "): self.assertIn(part, code)
        out = []; w = S.Work.__new__(S.Work); w.seen, w.frames, w.said, w.t0 = 0, 90, time.time(), time.time() - 1
        with mock.patch.object(S, 'print', lambda t, **k: out.append(t), create=True):
            with mock.patch.object(S, 'TELL', 0.0): [w.beat(30) for _ in range(3)]
            w.beat(1)
        self.assertEqual([x.split(' ')[0] for x in out], ['30/90', '60/90', '90/90'], 'every beat for the page, once a minute for a person')
    def test_a_finished_video_promises_no_kept_pictures(self):
        with open(T.TOOL, encoding='utf8') as f: warn = re.search(r"if newer: print\(f'\[warn\] (.*?)', flush", f.read())[1].replace('{a.audio}', 'film/audio/mix.wav')
        self.assertIn('Its frames are kept', warn); self.mode('warn ' + warn); self.assertEqual(self.start()[0], 200); x = self.ended(); self.assertEqual((x['state'], x['kept'], self.left()), ('done', 0, ['out/clips/cord-wide-1.mp4'])); self.assertRegex(x['notes'][0], '^film/audio/mix.wav was made again .* Record again for the new sound.$'); self.assertNotIn('kept', x['notes'][0])
    def test_why_there_is_no_film(self):
        said = lambda lines: (self.mode('say ' + json.dumps(lines)), self.assertEqual(self.start()[0], 200), self.ended())[2]
        for lines, words, never in ((['film/audio/mix.wav was made with another voice than film/audio/voice.json has now, so the captions would not match the sound. Mix again (film/audio/render-audio.js) or give another file with --audio'], ('The sound and the words', 'another voice', 'Mix again'), '--'),
                (['[fail] Error: no H.264 encoder on the graphics card', '    at checkMachine (http://127.0.0.1:5/x.js:3:4)', 'this computer or these settings cannot make the film, see above. If only the encoder of the browser is the reason: --encoder auto makes the film with ffmpeg instead, also in 4K', 'out/clips/cord-wide-1.mp4.report.json: what was measured until the stop'], ('cannot write this kind of video', 'no H.264 encoder on the graphics card'), '--'),
                (['the disk is too full: 900 frames to draw need about 9.1 GB until the film is finished, 2.0 GB are free. Nothing was drawn. Make room, or choose a smaller --size or a shorter part'], ('not enough room on the disk', '9.1 GB', 'the small shape'), '--'),
                (['[2] [fail] Error: film/tweaks.json could not be read: bad'], ('edits that the Studio has saved', 'could not be read: bad'), '[2]'), (['Traceback (most recent call last):', 'KeyError: 5'], ('ended with an error', 'KeyError: 5'), 'Traceback'), ([], ('ended with an error', 'says: nothing'), 'None')):
            x = said(lines); self.assertEqual((x['state'], x['link'], x['file'], x['kept']), ('failed', '', 'out/clips/cord-wide-1.mp4', 0), lines); [self.assertIn(w, x['why']) for w in words]; self.assertNotIn(never, x['why']); self.assertEqual(self.left(), [], 'nothing was drawn, so nothing stays')
        self.srv.clips.film = [self.path('nothing-here')]; code, x = self.start(); self.assertEqual(code, 500); self.assertIn('could not be started', x['why']); self.srv.clips.film = self.fake; self.mode('quick'); self.assertEqual(self.start()[0], 200); self.assertEqual(self.ended()['state'], 'done')

class Ends(Pages):
    def test_stop_leaves_no_process_and_no_files(self):
        self.assertEqual(self.start()[0], 200); pids = self.pids(); temp = self.asked()[0][2]; self.assertTrue(all(map(alive, pids))); code, x = self.do('stop', key=self.tab); self.assertEqual((code, x['state']), (200, 'stopped')); self.gone(pids)
        self.assertEqual(self.left(), []); self.assertFalse(os.path.exists(temp)); self.assertEqual(self.get('out/clips/recording.lock'), b''); self.assertEqual(self.do('stop', key=self.tab)[1]['state'], 'stopped', 'a second press on Stop'); self.mode('quick'); self.assertEqual(self.start()[1]['file'], 'out/clips/cord-wide-1.mp4'); self.assertEqual(self.ended()['state'], 'done')
    def test_after_a_failure_the_same_choices_go_on_and_others_clear_up(self):
        self.mode('half'); self.start(); x = self.ended(); self.assertEqual(x['state'], 'failed'); self.assertIn('six tries', x['why']); self.assertNotIn('above', x['why']); self.assertEqual((x['want'], x['kept']), (self.CHOICE, 60), 'a page that is loaded again can offer the same choices'); keep = 'out/frames/out-clips-cord-wide-1/000000-000060.frames'; self.assertIn(keep, self.left())
        self.mode('long'); self.assertEqual(self.start()[1]['file'], 'out/clips/cord-wide-1.mp4'); self.pids(2); self.assertIn(keep, self.left()); self.srv.clips.close(); self.assertIn(keep, self.left(), 'the server ended: the pictures stay')
        two = self.serve(kind=S.View); two.clips.film = self.fake; self.addCleanup(two.clips.close); self.mode('quick'); key = self.key(two); self.assertEqual(self.start(key, two, to=3)[1]['file'], 'out/clips/cord-wide-1.mp4'); self.until(lambda: self.do('look', two, key=key)[1]['state'] == 'done'); self.assertEqual(self.left(), ['out/clips/cord-wide-1.mp4'])
    def test_only_what_we_wrote_ourselves_is_cleared_up(self):
        self.put('out/frames/out-film/000000-000060.frames', b'hours of work'); self.put('out/clips/mine.mp4', b'mine'); self.put('out/frames/out-clips-mine/000000-000060.frames', b'made at the command line'); self.mode('quick')
        for file, temp in (('out/clips/mine.mp4', 'soma-record-x'), ('out/clips/cord-wide-1.mp4', os.path.basename(self.root)), ('out/film.mp4', 'soma-record-x'), ('out/clips/../../film/x-1.mp4', 'soma-record-x'), ('out/clips/cord-wide-1.mp4', '../../x'), (5, None)): self.put('out/clips/recording.lock', json.dumps(dict(file=file, temp=temp, want={})).encode()); self.assertEqual(self.start()[0], 200); self.ended()
        for b in (b'[]', b'no', b'\xff\xfe'): self.put('out/clips/recording.lock', b); self.assertEqual(self.start()[0], 200, b); self.assertEqual(self.ended()['state'], 'done')
        self.assertEqual(self.get('out/frames/out-film/000000-000060.frames'), b'hours of work'); self.assertEqual(self.get('out/clips/mine.mp4'), b'mine'); self.assertEqual(self.get('out/frames/out-clips-mine/000000-000060.frames'), b'made at the command line')
    def server(self):
        """A server of its own, as `serve` runs it, with the stand-in for the film command."""
        code = f'import sys; sys.dont_write_bytecode = True; sys.path.insert(0, {os.path.dirname(T.TOOL)!r}); import soma as S; S.ROOT = {self.root!r}; I = S.Clips.__init__; S.Clips.__init__ = lambda s: (I(s), setattr(s, "film", {self.fake!r}))[0]; sys.argv = ["soma.py", "serve", "--port", "0"]; S.main()'
        p = subprocess.Popen([sys.executable, '-c', code], stdout=subprocess.PIPE, text=True); self.addCleanup(lambda: (p.poll() is None and p.kill(), p.wait(), p.stdout.close())); port = int(p.stdout.readline().split(':')[3].split('/')[0]); return p, mock.Mock(server_port=port)
    def test_the_server_is_killed(self): p, srv = self.server(); self.assertEqual(self.start(self.key(srv), srv)[0], 200); pids = self.pids(); self.assertTrue(all(map(alive, pids))); self.addCleanup(shutil.rmtree, self.asked()[0][2], True); p.kill(); p.wait(); self.gone(pids)
    def test_the_server_is_ended_with_the_keyboard(self):
        def ctrl_c(srv): srv.clips.film = self.fake; self.assertEqual(srv.clips.asked(dict(self.CHOICE, do='start', key=srv.clips.asked(dict(do='key'))[1]['key']))[0], 200); found.extend(self.pids()); self.assertTrue(all(map(alive, found))); srv.server_close(); raise KeyboardInterrupt
        found = []
        with mock.patch.object(S.Server, 'serve_forever', ctrl_c), mock.patch.object(sys, 'argv', ['soma.py', 'serve', '--port', '0']): S.main()
        self.gone(found); self.assertFalse(os.path.exists(self.asked()[0][2]), 'its temporary folder is gone'); self.assertIn('cord-wide-1.mp4', self.get('out/clips/recording.lock').decode())

@unittest.skipUnless(REAL, 'draws with a real browser: python tests/record_test.py Real')
class Real(unittest.TestCase):
    """One second of the real film in the smallest shape, from the press to the open file. It writes into out/clips of this project and takes its own files away again."""
    def test_one_second(self):
        srv = S.Server(0, kind=S.View); threading.Thread(target=srv.serve_forever, daemon=True).start(); self.addCleanup(lambda: (srv.clips.close(), srv.shutdown(), srv.server_close())); at = f'127.0.0.1:{srv.server_port}'; seen = set(); t = time.time()
        def ask(do, **o): c = http.client.HTTPConnection(at, timeout=60); c.request('POST', '/__record', json.dumps(dict(o, do=do)), {'Origin': 'http://' + at}); r = c.getresponse(); return r.status, json.loads(r.read())
        key = ask('key')[1]['key']; code, x = ask('start', key=key, shot='cord', shape='small', quality='draft', **{'from': 38, 'to': 39}); self.assertEqual(code, 200, x)
        while x['state'] == 'running' and time.time() - t < 420: time.sleep(.5); x = ask('look', key=key)[1]; seen.add((x['step'], x['done'], x['all']))
        print(f'{x["state"]} after {x["seconds"]} s, {x["file"]}, seen on the way: {sorted(seen, key=str)}', flush=True); self.assertEqual(x['state'], 'done', x); film = x['path']; self.addCleanup(lambda: [os.remove(film + e) for e in ('', '.json', '.report.json') if os.path.isfile(film + e)])
        facts = S.inspect(film); self.assertEqual((facts['picture']['pictures'], facts['picture']['width'], facts['picture']['height']), (60, 1280, 720)); self.assertAlmostEqual(facts['sound']['playsSeconds'], 1, 2); self.assertEqual(len([n for n in seen if n[2] == 60]) > 0, True)
        c = http.client.HTTPConnection(at, timeout=20); c.request('GET', '/' + x['link']); self.assertEqual(len(c.getresponse().read()), os.path.getsize(film)); name = os.path.basename(film)[:-4]; self.assertEqual([f for f in os.listdir(os.path.join(S.ROOT, 'out', 'frames')) if name in f] + [f for f in os.listdir(os.path.join(S.ROOT, 'out', 'frames', 'code')) if name in f], [])

if __name__ == '__main__': unittest.main()
