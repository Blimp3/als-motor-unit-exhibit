#!/usr/bin/env python3
"""Tests of tools/render-there.py, of tools/pack.py --there and of the comparison in tools/nine.py. No browser, no graphics card, no ffmpeg, no network. Two to four minutes.

  python tests/render_there_test.py                 everything
  python tests/render_there_test.py Pack Run        only some groups

  Pack      what is in the package, and what is refused
  Run       the whole way of tools/render-there.py on a played computer: cards, installing, check, two films, stopping, going on
  Words     the words for the film command are ones that the real tools/soma.py understands; time and disk are worked out right

A tiny project in a temporary folder is packed and unpacked for real, and tools/pack.py, tools/nine.py, the pictures, their checksums and the comparison are the real ones.
Played are: nvidia-smi, apt-get, curl, gcc and Chrome (Run.sh), the browser that draws the nine pictures and the film command (PLAYED, added to tools/soma.py in the package), and the choice of the encoder.
With a real browser and a real ffmpeg: python tools/render-there.py --try"""
import _thread, argparse, collections, contextlib, hashlib, importlib.util, io, json, os, re, shutil, struct, subprocess, sys, tempfile, threading, time, types, unittest, zipfile
from unittest import mock
HOME = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.dont_write_bytecode = True
def load(path, name): spec = importlib.util.spec_from_file_location(name, path); m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m); return m
def read(path):
    with open(path, 'rb') as f: return f.read()
def write(path, b):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'wb') as f: f.write(b if isinstance(b, bytes) else b.encode())
def chunk(k, b): return k + struct.pack('<I', len(b)) + b
def wav(sec=4): b = chunk(b'fmt ', struct.pack('<HHIIHH', 1, 2, 48000, 192000, 4, 16)) + chunk(b'data', bytes([1]) * (sec * 192000)); return b'RIFF' + struct.pack('<I', 4 + len(b)) + b'WAVE' + b
R = load(os.path.join(HOME, 'tools', 'render-there.py'), 'render_there')

PLAYED = r'''
PLAN = json.loads(os.environ.get('THERE_PLAN', '{}'))      # what this played computer does wrong
def run(job, src=None, want=None, feed=None, card=None, **k):
    """The browser that draws the nine pictures."""
    import encode as E
    if str(card) in PLAN.get('dead', []): print('this browser draws in software', flush=True); return False
    once = os.path.join(ROOT, 'out', f'tired{card}')
    if str(card) in PLAN.get('tired', []):      # the first program that wants this card gets nothing from it, the next one does
        if not os.path.exists(once):
            with open(once, 'w') as f: f.write(str(os.getpid()))
        with open(once) as f:
            if f.read() == str(os.getpid()): print('the browser did not start', flush=True); return False
    time.sleep(PLAN.get('drawing', 0)); W, H = map(int, want['size'].split('x')); real = E.drawn
    def seen(f, W, H):
        b = bytearray(real(f, W, H))
        if str(card) in PLAN.get('wrong', []):
            for y in range(64, 80): b[y * W + 80:y * W + 144] = bytes([16]) * 64      # a hole in the picture
        if str(card) in PLAN.get('other', []): b[90 * W] ^= 1      # rounds differently, as another model does
        return bytes(b)
    E.drawn = seen
    try:
        while r := feed():
            p = os.path.join(ROOT, job['dir'], r['name']); E.sew(p, r['a'], r['b'], W, H, card='card ' + str(card))
            with open(p + '.json', encoding='utf8') as f: note = json.load(f)
            note.update(want=want, files={k: sha(frozen(src, k)) for k in ('film/audio/voice.json', 'film/film.js')})
            with open(p + '.json', 'w', encoding='utf8') as f: json.dump(note, f)
    finally: E.drawn = real
    return True
def main():
    """The film command: 240 pictures in 4 files, then a film."""
    A = argparse.ArgumentParser(); [A.add_argument('--' + n) for n in ('out', 'size', 'encoder', 'workers', 'ffmpeg', 'preset', 'qp', 'bits', 'cards', 'from', 'to', 'samples', 'guess', 'segment')]; [A.add_argument('--' + n, action='store_true') for n in ('follow', 'delete-behind')]
    a = vars(A.parse_args(sys.argv[2:])); name = os.path.basename(a['out'])[:-4]; plan = PLAN.get(name, {}); out = os.path.join(ROOT, 'out'); d = os.path.join(out, 'frames', 'out-' + name); os.makedirs(d, exist_ok=True)
    with open(os.path.join(out, 'calls'), 'a') as f: f.write(json.dumps(a) + '\n')
    with open(os.path.join(out, 'calls')) as f: turn = sum(json.loads(x)['out'] == a['out'] for x in f)
    files = [f'{i:06d}-{i + 60:06d}.frames' for i in range(0, 240, 60)]; todo = [n for n in files if not os.path.exists(os.path.join(d, n))]; print(f'240 frames in 4 files. To draw: {60 * len(todo)} frames in {len(todo)} files. 1 workers', flush=True)
    with open(d + '.taken', 'w') as g:
        g.write('{}\n')
        for n in files:
            if n in todo: time.sleep(plan.get('each', 0)); open(os.path.join(d, n), 'w').close()
            g.write(json.dumps(dict(name=n, pictures=60)) + '\n'); g.flush()
    if 'rest' in plan:      # the encoder has all pictures and looks at its film. When it is stopped, it removes it, as tools/encode.py does
        part = os.path.join(out, name + '.silent.mp4.part'); print('[ffmpeg] encoded 240 pictures in 1 s, 240 per second. Now the checks', flush=True)
        with open(part, 'w') as f: f.write('every picture of ' + name)
        try: time.sleep(plan['rest'])
        finally: os.remove(part)
    if 'refused' in plan:      # the last checks say no to a whole encode: those of tools/encode.py ('pictures') or those of tools/soma.py ('film')
        part = os.path.join(out, name + '.silent.mp4.part'); print('[ffmpeg] encoded 240 pictures in 1 s, 240 per second. Now the checks', flush=True)
        with open(part, 'w') as f: f.write(f'every picture, turn {turn}')
        if plan['refused'] == 'pictures': print(f'[ffmpeg] the finished file is wrong: a key frame is missing\n[ffmpeg] The file keeps the name {part}, so nobody takes it for the film\nthe encode failed, see above. All frames are kept: run the same command again, then only the encode is repeated'); sys.exit(1)
        os.replace(part, part[:-5])
        with open(os.path.join(out, name + '.unchecked.mp4'), 'w') as f: f.write(f'with sound, turn {turn}')
        print(f'the finished film is not what was drawn: picture 7. It is out/{name}.unchecked.mp4. The pictures are finished ({name}.silent.mp4): run the same command again, then only the sound and the checks run'); sys.exit(1)
    if turn <= plan.get('fails', 0): print('[warn] something is odd\nthe finished film is not what was drawn'); sys.exit(1)
    if a['guess']: print('the film will have about 7 MB'); return
    for end, text in (('.mp4.json', '{}'), ('.mp4.report.json', '{}'), ('.mp4', 'the film ' + name)):
        with open(os.path.join(out, name + end), 'w') as f: f.write(text)
if __name__ == '__main__': main()
'''
CHOICE = r'''
def tools(ffmpeg): return ffmpeg
def choose(tool, a, W, H, fps, near, say):
    if W > 1920 and os.environ.get('THERE_NO_4K'): raise Stop('hevc_nvenc: this computer has no NVIDIA driver with an encoder')
    if a.encoder == 'hevc_nvenc' and os.environ.get('THERE_NO_HEVC'): raise Stop('hevc_nvenc: No capable devices found')
    if os.environ.get('THERE_NO_NVENC') and a.encoder == 'auto': say('encoder: not h264_nvenc: no NVIDIA driver with an encoder'); return 'libx264'
    return a.encoder if a.encoder != 'auto' else 'h264_nvenc' if W <= 1920 else 'hevc_nvenc'
'''

class Tiny(unittest.TestCase):
    """A tiny project with the real tools. Made and packed once."""
    @classmethod
    def setUpClass(cls):
        cls.top = tempfile.mkdtemp(prefix='soma-there-test-'); cls.addClassCleanup(shutil.rmtree, cls.top, ignore_errors=True); cls.home = os.path.join(cls.top, 'project'); put = lambda n, b: write(os.path.join(cls.home, *n.split('/')), b)
        for n, t in {'render.html': 'job', 'engine/math.js': '1', 'engine/export/page.js': '1', 'film/film.js': 'film', 'film/references.js': 'names of authors', 'film/biology.js': '1', 'film/scenes/a.js': '1', 'film/timing.json': '{"duration": 4}', 'film/tweaks.json': '{}', 'film/audio/voice.json': '{"words": []}', 'film/audio/eleven/take.json': '{}', 'film/audio/render-audio.js': '1',
                     'film/audio/voice.wav': 'spoken', 'data/trajectories/a.json': '{}', 'out/note.txt': 'x', 'docs/x.md': 'x', 'media/film.mp4': 'x'}.items(): put(n, t)
        put('film/audio/mix.wav', wav()); num = lambda n: hashlib.sha256(read(os.path.join(cls.home, 'film', 'audio', n))).hexdigest()[:20]
        put('film/audio/made.json', json.dumps(dict(takes='private words about the recording', mix={'files': {'mix.wav': num('mix.wav')}, 'from': {'files': {n: num(n) for n in ('voice.wav', 'voice.json')}}})))
        for n in ('encode.py', 'nine.py', 'onecard.c', 'pack.py', 'probe.py', 'render-there.py', 'soma.py'): put('tools/' + n, read(os.path.join(HOME, 'tools', n)))
        def change(n, old, new): p = os.path.join(cls.home, 'tools', n); b = read(p).decode(); assert b.count(old) == 1, (n, old); write(p, b.replace(old, new))
        last = "if __name__ == '__main__': main()"; change('soma.py', last, PLAYED); change('nine.py', "SIZE, FPS, SAMPLES = '1920x1080'", "SIZE, FPS, SAMPLES = '320x176'"); b = read(os.path.join(cls.home, 'tools', 'encode.py')).decode(); at = b.rindex('\nif __name__ =='); put('tools/encode.py', b[:at] + CHOICE + b[at:])
        r = cls.tool('nine.py', 'draw', 'out/nine'); assert not r.returncode, r.stdout + r.stderr
        r = cls.tool('pack.py', '--there', '--nine', 'out/nine'); assert not r.returncode, r.stdout + r.stderr; cls.listed, cls.zip = r.stdout, os.path.join(cls.home, 'out', 'soma-there.zip')
    @classmethod
    def tool(cls, name, *words): return subprocess.run([sys.executable, '-B', 'tools/' + name, *words], cwd=cls.home, capture_output=True, text=True, encoding='utf8', timeout=60, env={k: v for k, v in os.environ.items() if k != 'THERE_PLAN'})

class Pack(Tiny):
    def changed(self, name, b):
        """The tiny project with one other file, until the test is over."""
        p = os.path.join(self.home, *name.split('/')); old = read(p) if os.path.exists(p) else None; write(p, b); self.addCleanup(lambda: os.remove(p) if old is None else write(p, old)); return p
    def refused(self, *words, more=('--nine', 'out/nine')):
        r = self.tool('pack.py', '--there', '--out', 'out/no.zip', *more, *words); self.assertEqual(r.returncode, 1, r.stdout + r.stderr); self.assertFalse(os.path.exists(os.path.join(self.home, 'out', 'no.zip'))); self.assertIn('No package was made', r.stdout); return r.stdout
    def test_what_is_in_it(self):
        with zipfile.ZipFile(self.zip) as z: names = z.namelist(); made = z.read('soma/film/audio/made.json').decode()
        nine = [f'soma/nine/{w}.frames{e}' for w in ('axon', 'body', 'cord', 'junction', 'neuron', 'path', 'person', 'transport', 'unit') for e in ('', '.json')]
        self.assertEqual(sorted(names), sorted([*nine, *('soma/' + n for n in ('render.html', 'engine/math.js', 'engine/export/page.js', 'film/film.js', 'film/scenes/a.js', 'film/timing.json', 'film/tweaks.json', 'film/audio/voice.json', 'film/audio/made.json', 'film/audio/mix.wav', 'tools/encode.py', 'tools/nine.py', 'tools/onecard.c', 'tools/render-there.py', 'tools/soma.py'))]))
        self.assertEqual(list(json.loads(made)), ['mix']); self.assertNotIn('private', made); [self.assertIn(n, self.listed) for n in names]
    def test_the_package_for_drawing_only_is_as_before(self):
        r = self.tool('pack.py', '--out', 'out/draw.zip'); self.assertEqual(r.returncode, 0, r.stderr)
        with zipfile.ZipFile(os.path.join(self.home, 'out', 'draw.zip')) as z: names = z.namelist()
        self.assertIn('soma/film/references.js', names); self.assertIn('soma/data/trajectories/a.json', names); self.assertIn('soma/tools/probe.py', names); self.assertFalse([n for n in names if n.endswith('.wav') or 'nine' in n or 'encode' in n])
    def test_pictures_of_other_code_are_refused(self): self.changed('film/film.js', 'another film'); said = self.refused(); self.assertIn('made from older code or data', said); self.assertIn('python tools/nine.py draw', said)
    def test_missing_or_damaged_pictures_are_refused(self): b = bytearray(read(p := os.path.join(self.home, 'out', 'nine', 'cord.frames'))); b[-5] ^= 1; self.changed('out/nine/cord.frames', bytes(b)); self.assertIn('cord is damaged', self.refused()); self.assertIn('axon is missing', self.refused(more=('--nine', 'out/nothing')))
    def test_secrets_and_names_are_refused(self):
        for text, word in (('key = "sk_' + 'a1' * 16 + '"', 'a key'), ('write to someone@example.org', 'a mail address'), (r'open C:\Users\Someone\film', 'a folder of a computer')):
            with self.subTest(word): self.changed('film/scenes/b.js', text); self.assertIn(f'film/scenes/b.js holds {word}', self.refused(more=()))
        self.changed('film/scenes/b.js', 'made by Berta'); self.assertIn('holds the word berta', self.refused('--forbid', 'anna, berta', more=()))
    def test_a_mix_of_another_voice_is_refused(self): self.changed('film/audio/voice.json', '{"words": [1]}'); self.assertIn('Mix again', self.refused(more=()))
    def test_without_pictures_it_warns(self): r = self.tool('pack.py', '--there', '--out', 'out/bare.zip'); self.assertEqual(r.returncode, 0, r.stdout); self.assertIn('[warn] without --nine', r.stdout)

class Run(Tiny):
    """tools/render-there.py from its first to its last line, in a folder of its own beside other files that must stay as they are."""
    def setUp(self):
        self.place = tempfile.mkdtemp(prefix='there-', dir=self.top); shutil.copy(self.zip, self.place); write(self.at('mine/letter.txt'), 'not yours'); self.asked, self.have, self.cards, self.stuck, self.gcc, self.net = [], {'google-chrome', 'ffmpeg', 'gcc'}, 1, False, (0, '', ''), (0, '', '')
    def at(self, *n): return os.path.join(self.place, *'/'.join(n).split('/'))
    def result(self, *n): return self.at('soma-there/result', *n)
    def sh(self, words, limit=60, env=None):
        self.asked.append(words)
        if words[0] == 'nvidia-smi':
            if self.cards == 0: return 127, '', 'nvidia-smi is not on this computer'
            busy = {0 if self.stuck or '--card' not in p.args else int(p.args[p.args.index('--card') + 1]) for p in self.there.kids if 'draw' in p.args and p.poll() is None}
            return 0, '\n'.join(f'{i}, {2020 if i in busy else 20}' if 'memory.used' in words[1] else f'{i}, Test Card, 580.1, 24576, GPU-{i}' for i in range(self.cards)), ''
        if words[0] == 'apt-get' and 'install' in words: self.have |= {'google-chrome' if w.endswith('.deb') else w for w in words}; return 0, '', ''
        if words[0] in ('apt-get', 'curl'): return self.net
        if words[0] == 'gcc': return self.gcc
        return 0, f'{os.path.basename(words[0])} 1.2', ''
    def go(self, *words, plan={}, linux=True, during=None, env={}):
        """One run. Returns (exit code, everything that was said). Whatever happens: nothing outside its folder has changed, the last line is ALL-DONE or a reason, and every READY is true."""
        me = self; outside = lambda: {p: read(p) for d, D, N in os.walk(self.place) if not (d == self.place and 'soma-there' in D and D.remove('soma-there')) for n in N for p in [os.path.join(d, n)]}; before = outside(); path = sys.path[:]
        class There(R.There):
            def __init__(self, a): me.there = self; super().__init__(a)
        tools = types.SimpleNamespace(which=lambda n: f'/usr/bin/{n}' if n in self.have else None, disk_usage=lambda p: types.SimpleNamespace(free=self.free), rmtree=shutil.rmtree); said = io.StringIO(); [sys.modules.pop(n, None) for n in ('encode', 'nine', 'soma')]; said.reconfigure = lambda **k: None
        during and threading.Thread(target=during, daemon=True).start()
        try:
            with mock.patch.object(R, 'There', There), mock.patch.object(R, 'sh', self.sh), mock.patch.object(R, 'shutil', tools), mock.patch.object(R, 'LINUX', linux), mock.patch.object(R, 'cores', lambda: 2), mock.patch.dict(os.environ, {'THERE_PLAN': json.dumps(plan), 'SOMA_BROWSER': '', 'SOMA_FFMPEG': '', **env}), contextlib.redirect_stdout(said): code = R.main([self.at('soma-there.zip'), '--folder', self.at('soma-there'), '--browsers', '1', *words])
        finally: sys.path[:] = path; [sys.modules.pop(n, None) for n in ('encode', 'nine', 'soma')]
        said = said.getvalue(); self.assertEqual(outside(), before, 'something outside the folder has changed'); end = said.strip().split('\n')[-1]; self.assertTrue(end == 'ALL-DONE' if not code else end.startswith('STOPPED: '), said); self.assertFalse([p for p in self.there.kids if p.poll() is None], 'something still runs'); self.assertNotIn('Traceback', said)
        for p, size, sha in self.ready(said): b = read(p); self.assertEqual((len(b), hashlib.sha256(b).hexdigest()), (int(size), sha), p)
        return code, said
    free = 9e11
    def ready(self, said): return re.findall(r'^READY (.+) (\d+) ([0-9a-f]{64})$', said, re.M)
    def films(self): return sorted(n for n in os.listdir(self.result()) if n.endswith('.mp4')) if os.path.isdir(self.result()) else []
    def calls(self): p = self.at('soma-there/soma/out/calls'); return [json.loads(x) for x in read(p).decode().splitlines()] if os.path.isfile(p) else []
    BOTH = ['the-message-1080p.mp4', 'the-message-4k.mp4']

    def test_one_card_and_everything_is_there(self):
        self.have.remove('gcc'); code, said = self.go(); self.assertEqual((code, self.films()), (0, self.BOTH), said); self.assertFalse([w for w in self.asked if w[0] in ('apt-get', 'curl', 'gcc')], 'nothing is installed or built when it is not needed'); self.assertIn('the pictures are right', said)
        a, b = self.calls(); self.assertEqual((a['size'], a['encoder'], a['preset'], a['cards'], a['workers'], a['follow'], a['delete_behind']), ('1920x1080', 'h264_nvenc', 'p6', None, '1', True, False)); self.assertEqual((b['size'], b['encoder'], b['preset']), ('3840x2160', 'hevc_nvenc', 'p6')); self.assertEqual((a['bits'], b['bits']), ('8', '10')); self.assertIn('4k: 3840x2160, 240 pictures, hevc_nvenc with 10 bit', said)
        names = [os.path.basename(x[0]) for x in self.ready(said)]; self.assertEqual(names, [f'{n}{e}' for n in ('the-message-1080p', 'the-message-4k') for e in ('.mp4', '.mp4.json', '.mp4.report.json', '.log')]); sums = dict(x.split(' *')[::-1] for x in read(self.result('SHA256SUMS')).decode().splitlines()); self.assertEqual(sums, {os.path.basename(p): s for p, _, s in self.ready(said)})
        self.assertLess(said.index('READY'), said.index('4k: begins'), 'the first film can be copied while the second one is made'); self.assertIn('ALL-DONE', read(self.result('render-there.log')).decode())
        code, said = self.go(); self.assertEqual((code, len(self.calls()), len(self.ready(said))), (0, 2, 8), said); self.assertIn('checked in an earlier run', said)      # the same command again makes nothing again
        write(self.result('the-message-1080p.mp4'), 'The film the-message-1080p'); code, said = self.go(); self.assertEqual((code, len(self.calls())), (0, 3), said); self.assertEqual(read(self.result('the-message-1080p.mp4')), b'the film the-message-1080p')
    def test_several_cards(self):
        self.cards = 4; self.have = set(); code, said = self.go(plan=dict(wrong=['1'], other=['3'], drawing=.5)); self.assertEqual(code, 0, said); a, b = self.calls(); self.assertEqual((a['cards'], a['workers'], b['cards']), ('0,2', '2', '0,2'), said); self.assertIn('ONLY 2 OF 4 CARDS', said); self.assertIn('card1: WRONG', said); self.assertIn('DIFFERENT bytes', said); self.assertIn('4 cards were at work for 4 choices', said)
        inst = next(w for w in self.asked if 'install' in w); self.assertTrue({'ffmpeg', 'gcc', 'libc6-dev', 'libegl1'} <= set(inst) and any(w.endswith('chrome.deb') for w in inst), inst); self.assertIn('installed', said); self.assertEqual(self.there.env['__EGL_VENDOR_LIBRARY_FILENAMES'], self.at('soma-there/onecard.json')); self.assertEqual(json.loads(read(self.at('soma-there/onecard.json')))['ICD']['library_path'], self.at('soma-there/onecard.so'))
        self.assertEqual(self.calls()[0]['preset'], 'p4', 'four cards were there when the preset was chosen')
    def test_the_choice_of_the_card_does_not_work(self): self.cards, self.stuck = 2, True; code, said = self.go('--films', '1080p', plan=dict(drawing=.5)); self.assertEqual((code, self.calls()[0]['cards'], self.calls()[0]['workers']), (0, '0', '1'), said); self.assertIn('only 1 of 2 cards were at work', said); self.assertIn('ONLY 1 OF 2 CARDS', said)
    def test_gcc_fails(self): self.cards, self.gcc = 2, (1, '', 'no libc here'); code, said = self.go('--films', '1080p'); self.assertEqual((code, self.calls()[0]['cards']), (0, None), said); self.assertIn('only ONE of 2 cards can draw', said); self.assertIn('no libc here', said)
    def test_a_card_that_draws_nothing_is_left_out(self): self.cards = 2; code, said = self.go('--films', '4k', plan=dict(dead=['0'], drawing=.5)); self.assertEqual((code, self.calls()[0]['cards']), (0, '1'), said); self.assertIn('card 0 did not draw the nine pictures', said)
    def test_a_wrong_picture_stops_everything_before_the_film(self):
        code, said = self.go(plan=dict(wrong=['None'])); self.assertEqual((code, self.calls(), self.films(), self.ready(said)), (3, [], [], []), said); self.assertIn('NOT draw the film like the one at home', said); self.assertEqual(len(re.findall(r'WRONG, largest difference', said)), 9)
        code, said = self.go(); self.assertEqual(code, 0, said); self.assertNotIn('checked in an earlier run', said)      # a check that failed is not remembered
    def test_start_early(self):
        code, said = self.go('--start-early', '--films', '1080p', plan={'wrong': ['None'], 'drawing': 1, 'the-message-1080p': dict(each=30)}); self.assertEqual((code, len(self.calls()), self.films(), self.ready(said)), (3, 1, [], []), said); self.assertFalse(os.path.exists(self.at('soma-there/soma/out/frames/out-the-message-1080p')), 'frames of a wrong card must not be used again')
        code, said = self.go('--start-early', '--films', '1080p', plan=dict(drawing=2)); self.assertEqual((code, self.films()), (0, self.BOTH[:1]), said); self.assertLess(said.index('1080p: begins'), said.index('the pictures are right')); self.assertLess(said.index('the pictures are right'), said.index('READY'), 'nothing is ready before the check')
    def test_the_time_is_over(self):
        code, said = self.go('--minutes', '.3', '--every', '1', plan={'the-message-4k': dict(each=100)}); self.assertEqual((code, self.films()), (4, self.BOTH[:1]), said); self.assertIn('ready to be copied: the-message-1080p.mp4', said); self.assertIn('are over, while 4k was being made', said)
        code, said = self.go(); self.assertEqual((code, self.films(), [c['out'] for c in self.calls()]), (0, self.BOTH, ['out/the-message-1080p.mp4', 'out/the-message-4k.mp4', 'out/the-message-4k.mp4']), said)
    def test_stopped_by_hand_and_on_again(self):
        def hand():
            end = time.time() + 40
            while not os.path.exists(self.at('soma-there/soma/out/frames/out-the-message-1080p/000000-000060.frames')) and time.time() < end: time.sleep(.05)
            _thread.interrupt_main()
        code, said = self.go('--films', '1080p', plan={'the-message-1080p': dict(each=1.5)}, during=hand); self.assertEqual((code, self.films()), (5, []), said); self.assertIn('no film', said); code, said = self.go('--films', '1080p'); self.assertEqual(code, 0, said); self.assertNotIn('To draw: 240', read(self.result('the-message-1080p.log')).decode().split('$ ')[-1])
    def test_a_film_that_fails_is_tried_once_more(self):
        code, said = self.go('--films', '1080p', plan={'the-message-1080p': dict(fails=1)}); self.assertEqual((code, len(self.calls())), (0, 2), said); self.assertIn('1080p: [warn] something is odd', said); self.assertIn('failed after', said)
        code, said = self.go('--films', '4k', plan={'the-message-4k': dict(fails=2)}); self.assertEqual((code, self.films()), (1, self.BOTH[:1]), said); self.assertIn('4k failed twice: ', said); self.assertIn('is not what was drawn', said)
        code, said = self.go('--films', '4k'); self.assertEqual(code, 0, said); self.assertEqual([n for n in self.BOTH if n + '\n' in read(self.result('SHA256SUMS')).decode()], self.BOTH, 'the sums of the film from before stay')
    def test_a_film_that_fails_twice_does_not_cost_the_other_one(self):
        code, said = self.go(plan={'the-message-1080p': dict(fails=2)}); self.assertEqual((code, self.films(), len(self.calls())), (6, self.BOTH[1:], 3), said); self.assertIn('Now 4k all the same', said); self.assertIn('ready to be copied: the-message-4k.mp4. Missing: 1080p\n', said); self.assertIn('STOPPED: 1080p failed twice', said)
        code, said = self.go(plan={'the-message-1080p': dict(fails=2)}); self.assertEqual((code, self.films(), len(self.calls())), (0, self.BOTH, 4), said)      # the same command again makes only what is missing
        write(self.at('soma-there/result/the-message-4k.mp4'), 'x'); os.remove(self.result(self.BOTH[0])); os.remove(self.at('soma-there/soma/out/calls')); code, said = self.go(plan={'the-message-1080p': dict(fails=2), 'the-message-4k': dict(fails=2)}); self.assertEqual((code, len(self.calls())), (1, 4), said); self.assertIn('Missing: 1080p, 4k', said)
    def when(self, there, then):
        """Does something as soon as this file is there."""
        def wait():
            end = time.time() + 60
            while not os.path.exists(self.at('soma-there/soma/out', there)) and time.time() < end: time.sleep(.05)
            then()
        return wait
    def test_the_limit_does_not_stop_the_last_checks(self):
        over = self.when('the-message-4k.silent.mp4.part', lambda: setattr(self.there, 'end_at', time.time()))
        code, said = self.go('--films', '4k', plan={'the-message-4k': dict(rest=4)}, during=over); self.assertEqual((code, self.films()), (0, self.BOTH[1:]), said); self.assertIn('minutes are over, but every picture of 4k is drawn', said); self.assertFalse(os.path.exists(self.result('the-message-4k.unchecked-silent.mp4')))
    def test_a_finished_encode_is_never_thrown_away(self):
        kept, part = self.result('the-message-4k.unchecked-silent.mp4'), 'the-message-4k.silent.mp4.part'
        with mock.patch.dict(R.AFTER, {'4k': .001}), mock.patch.object(R, 'PATIENCE', 1): code, said = self.go('--films', '4k', plan={'the-message-4k': dict(rest=100)}, during=self.when(part, lambda: setattr(self.there, 'end_at', time.time())))
        self.assertEqual((code, self.films()), (4, ['the-message-4k.unchecked-silent.mp4']), said); self.assertEqual(read(kept), b'every picture of the-message-4k'); self.assertIn('every picture, 31 bytes, but no sound', said); self.assertFalse(self.ready(said), 'nobody may take it for a finished film'); os.remove(kept); os.path.exists(p := self.at('soma-there/soma/out', part)) and os.remove(p)
        code, said = self.go('--films', '4k', plan={'the-message-4k': dict(rest=100)}, during=self.when(part, lambda: (time.sleep(.3), _thread.interrupt_main()))); self.assertEqual((code, read(kept)), (5, b'every picture of the-message-4k'), said)
        code, said = self.go('--films', '4k'); self.assertEqual((code, self.films()), (0, self.BOTH[1:]), said)      # the finished film takes its place
    def test_a_whole_encode_that_is_refused_is_kept(self):
        silent, sound, out = self.result('the-message-4k.unchecked-silent.mp4'), self.result('the-message-4k.unchecked.mp4'), self.at('soma-there/soma/out/the-message-4k'); code, said = self.go('--films', '4k,1080p', plan={'the-message-4k': dict(refused='pictures')}); self.assertEqual((code, [c['size'] for c in self.calls()]), (6, ['3840x2160', '1920x1080']), 'the same would come out again, so there is no second try, and the other film is made: ' + said); end = said.strip().split('\n')[-1]
        self.assertEqual(read(silent), b'every picture, turn 1'); self.assertFalse(os.path.exists(out + '.silent.mp4.part'), 'moved, so that nothing writes over it'); self.assertIn('[warn] the encode of 4k is kept as', said); self.assertIn('the finished file is wrong: a key frame is missing', end); self.assertIn('Good frames are kept', end); self.assertFalse([x for x in self.ready(said) if '4k' in x[0]])
        code, said = self.go('--films', '4k', plan={'the-message-4k': dict(refused='film')}); self.assertEqual((code, len(self.calls())), (1, 4), 'only the sound and the last checks are made again: ' + said); self.assertEqual(read(sound), b'with sound, turn 3'); self.assertTrue(os.path.isfile(out + '.silent.mp4'), 'the next try needs it'); self.assertIn('failed twice: ', said); self.assertIn('is not what was drawn', said)
        code, said = self.go('--films', '4k'); self.assertEqual((code, self.films()), (0, self.BOTH), said)      # the finished film takes the place of both
    def test_what_is_said_when_frames_were_removed(self):
        first = 'frames/out-the-message-4k/000000-000060.frames'; over = lambda: self.when(first, lambda: setattr(self.there, 'end_at', time.time()))
        code, said = self.go('--films', '4k', '--delete-behind', 'yes', plan={'the-message-4k': dict(each=1.5)}, during=over()); self.assertEqual(code, 4, said); self.assertIn('are REMOVED, so the same command has to draw them AGAIN', said.split('STOPPED')[1]); self.assertNotIn('Good frames are kept', said); self.assertIn('[warn] 4k: every file of frames is REMOVED', said)
        shutil.rmtree(self.at('soma-there/soma/out/frames')); code, said = self.go('--films', '4k', '--delete-behind', 'yes', plan={'the-message-4k': dict(each=1.5)}, during=self.when(first, _thread.interrupt_main)); self.assertEqual(code, 5, said); self.assertIn('are REMOVED', said.split('STOPPED')[1])
        shutil.rmtree(self.at('soma-there/soma/out/frames')); code, said = self.go('--films', '4k', plan={'the-message-4k': dict(each=1.5)}, during=over()); self.assertEqual(code, 4, said); self.assertIn('Good frames are kept', said.split('STOPPED')[1]); self.assertNotIn('REMOVED', said)
    def test_a_card_that_failed_gets_new_chances(self):
        self.cards = 2; code, said = self.go('--films', '1080p', plan=dict(tired=['1'], drawing=.5)); self.assertEqual((code, self.calls()[-1]['cards']), (0, '0,1'), said); self.assertIn('card 1 once more', said); self.assertNotIn('ONLY', said)
        os.remove(self.at('soma-there/state.json')); code, said = self.go('--films', '1080p', plan=dict(dead=['1'], drawing=.5)); self.assertEqual((code, self.calls()[-1]['cards']), (0, '0'), said); self.assertIn('ONLY 1 OF 2 CARDS', said)
        code, said = self.go('--films', '4k', plan=dict(drawing=.5)); self.assertEqual((code, self.calls()[-1]['cards']), (0, '0,1'), said); self.assertNotIn('checked in an earlier run', said); code, said = self.go('--films', '4k'); self.assertEqual(code, 0); self.assertIn('checked in an earlier run and draw as they should: 0, 1', said)
    def test_a_false_alarm_of_the_check(self):
        wrong = dict(wrong=['None']); code, said = self.go('--films', '1080p', plan=wrong); self.assertEqual(code, 3); self.assertIn('--accept-pictures goes on', said)
        code, said = self.go('--films', '1080p', '--accept-pictures', plan=wrong); self.assertEqual((code, self.films()), (0, self.BOTH[:1]), said); self.assertEqual(len(re.findall('WRONG, largest difference', said)), 9, 'every line is still said'); self.assertIn('ALL THE SAME', read(self.result('render-there.log')).decode()); self.assertTrue(json.loads(read(self.at('soma-there/state.json')))['check']['accepted'])
        code, said = self.go('--films', '1080p', '--accept-pictures', plan=wrong); self.assertEqual(code, 0, said); self.assertIn('ACCEPTED by hand', said); code, said = self.go('--films', '1080p', plan=wrong); self.assertEqual(code, 3, 'without the word it does not count: ' + said)
    def test_try_takes_hevc_on_the_card(self):
        code, said = self.go('--try'); self.assertEqual((code, [c['encoder'] for c in self.calls()], self.calls()[1]['size']), (0, ['h264_nvenc', 'hevc_nvenc'], '1280x720'), said); self.assertNotIn('does NOT make HEVC', said); os.remove(self.at('soma-there/soma/out/calls')); shutil.rmtree(self.result())
        code, said = self.go('--try', env=dict(THERE_NO_HEVC='1')); self.assertEqual((code, [c['encoder'] for c in self.calls()]), (0, ['h264_nvenc', 'h264_nvenc']), said); self.assertIn('[warn] 4k: this card does NOT make HEVC: hevc_nvenc: No capable devices found', said)
        os.remove(self.at('soma-there/soma/out/calls')); shutil.rmtree(self.result()); code, said = self.go('--try', '--encoder', '4k=libx265'); self.assertEqual((code, self.calls()[1]['encoder']), (0, 'libx265'), said)
    def test_slow_installing_is_not_silent(self):
        real, waited = self.sh, []
        def slow(words, limit=60, env=None):
            if words[0] in ('apt-get', 'dpkg'): waited.append((words[0], limit, 'installing what is missing: chrome.deb' in read(self.result('render-there.log')).decode()))
            if words[0] == 'apt-get' and self.hangs in words: return 124, '', f'apt-get gave no answer within {limit:.0f} s'
            return real(words, limit, env)
        self.sh = slow; self.have, self.hangs = {'gcc'}, 'update'; code, said = self.go(); self.assertEqual(code, 1, said); self.assertIn('Once more', said); self.assertTrue(all(x[2] for x in waited), 'it is said before the waiting begins'); self.assertLessEqual(sum(x[1] for x in waited), 200)
        self.hangs = 'install'; waited.clear(); code, said = self.go(); self.assertEqual(code, 1, said); self.assertEqual([x[0] for x in waited], ['apt-get', 'apt-get', 'dpkg', 'apt-get'], 'what was cut off is put right before the second try'); self.assertLessEqual(max(x[1] for x in waited), 150)
    def test_wishes(self):
        code, said = self.go('--films', '1080p,guess,4k', '--qp', '1080p=22,4k=30', '--encoder', '4k=libx265', '--preset', '1080p=p7', '--delete-behind', 'yes'); self.assertEqual(code, 0, said); a, g, b = self.calls(); self.assertEqual((a['qp'], a['preset'], a['encoder'], a['delete_behind']), ('22', 'p7', 'h264_nvenc', True)); self.assertEqual((g['guess'], g['qp'], g['out'], b['qp'], b['encoder'], b['preset'], b['guess']), ('24', '30', b['out'], '30', 'libx265', None, None)); self.assertEqual(self.films(), self.BOTH)
        for w in (['--films', '8k'], ['--films', '4k,4k'], ['--qp', '4k=fine'], ['--qp', '8k=3'], ['--encoder', 'magic'], ['--browsers', '0'], ['--cards', '7']):
            with self.subTest(w): self.assertEqual(self.go(*w)[0], 2)
    def test_8_or_10_bit(self):
        code, said = self.go('--films', 'guess,4k', '--bits', '4k=8'); self.assertEqual((code, [c['bits'] for c in self.calls()]), (0, ['8', '8']), said)
        code, said = self.go('--films', '4k', '--bits', '4k=8'); self.assertEqual((code, len(self.calls())), (0, 2), said); code, said = self.go('--films', '4k'); self.assertEqual((code, len(self.calls()), self.calls()[-1]['bits']), (0, 3, '10'), 'a finished film with 8 bit does not count for one with 10')
        state = json.loads(read(self.at('soma-there/state.json'))); self.assertEqual(state['films']['the-message-4k']['asked']['bits'], 10)
        code, said = self.go('--bits', '10', '--films', '1080p'); self.assertEqual((code, len(self.calls())), (1, 3), said); self.assertIn('H.264 is only made with 8 bit here', said); self.assertEqual(self.go('--bits', '4k=12')[0], 2)
    def test_the_words_of_the_real_run(self):
        words = '--films 1080p,4k --encoder 4k=hevc_nvenc --bits 4k=10 --qp 4k=26 --minutes 35 --delete-behind no'.split(); self.cards = 2; code, said = self.go(*words, plan=dict(drawing=.5)); self.assertEqual((code, self.films()), (0, self.BOTH), said); a, b = self.calls()
        self.assertEqual([(c['size'], c['encoder'], c['bits'], c['qp'], c['cards'], c['workers'], c['follow'], c['delete_behind']) for c in (a, b)], [('1920x1080', 'h264_nvenc', '8', None, '0,1', '2', True, False), ('3840x2160', 'hevc_nvenc', '10', '26', '0,1', '2', True, False)], said)
        code, said = self.go(*words); self.assertEqual((code, len(self.calls())), (0, 2), 'the same words again make nothing again: ' + said)
    def test_what_is_missing_is_said_before_the_long_run(self):
        self.cards = 0; code, said = self.go(); self.assertEqual(code, 1); self.assertIn('no NVIDIA card here that works', said); self.cards = 1
        self.have, self.net = {'ffmpeg'}, (1, '', 'no network'); code, said = self.go(); self.assertEqual(code, 1); self.assertIn('could not install what is missing', said); self.assertIn('no network', said); self.have.add('google-chrome')
        code, said = self.go(env=dict(THERE_NO_4K='1')); self.assertEqual((code, self.calls()), (1, []), said); self.assertIn('4k: hevc_nvenc: this computer has no NVIDIA driver', said)
        no = dict(THERE_NO_NVENC='1'); code, said = self.go(env=no); self.assertEqual((code, self.calls()), (1, []), said); self.assertIn('does not encode with /usr/bin/ffmpeg, the reason is above', said); self.assertIn('--encoder 1080p=libx264', said); code, said = self.go('--films', '1080p', '--encoder', '1080p=libx264', env=no); self.assertEqual((code, self.calls().pop()['encoder']), (0, 'libx264'), said); os.remove(self.at('soma-there/soma/out/calls'))
        self.free = 1.5e9; os.remove(self.at('soma-there/state.json')); code, said = self.go(); self.assertEqual((code, self.calls()), (1, []), said); self.assertIn('the disk is too small', said); self.assertNotIn('the check: ', said, 'the disk comes first, the check of the cards costs a minute')
    def test_packages_that_cannot_be_used(self):
        whole = read(self.at('soma-there.zip')); write(self.at('soma-there.zip'), whole[:len(whole) // 2]); code, said = self.go(); self.assertEqual(code, 1); self.assertIn('cannot be read', said)
        for bad in ('../evil.py', 'soma/../../evil.py', 'soma/out/x', 'C:/evil.py', 'other/x'):
            with self.subTest(bad):
                write(self.at('soma-there.zip'), whole)
                with zipfile.ZipFile(self.at('soma-there.zip'), 'a') as z: z.writestr(bad, 'x')
                code, said = self.go(); self.assertEqual(code, 1); self.assertIn('is not a package', said)
        with zipfile.ZipFile(io.BytesIO(whole)) as a, zipfile.ZipFile(self.at('soma-there.zip'), 'w') as z: [z.writestr(n, a.read(n)) for n in a.namelist() if '/nine/' not in n]
        code, said = self.go(); self.assertEqual((code, self.calls()), (3, []), said); self.assertIn('no reference pictures', said); code, said = self.go('--films', '1080p', '--without-reference'); self.assertEqual(code, 0, said); self.assertIn('compared with nothing', said)
        with zipfile.ZipFile(io.BytesIO(whole)) as a, zipfile.ZipFile(self.at('soma-there.zip'), 'w') as z: [z.writestr(n, b'new' if n == 'soma/film/film.js' else a.read(n)) for n in a.namelist() if n != 'soma/film/scenes/a.js']
        code, said = self.go(); self.assertEqual(code, 3, said); self.assertIn('do not belong to the code in this package', said); self.assertFalse(os.path.exists(self.at('soma-there/soma/film/scenes/a.js')), 'a file that is not in the new package goes away'); self.assertTrue(os.path.isfile(self.at('soma-there/result-1/the-message-1080p.mp4')), 'the film of the older code is kept, but under another name')
    def test_two_runs_at_the_same_time(self): os.makedirs(self.at('soma-there')); other = R.There(argparse.Namespace(folder=self.at('soma-there'), films='4k', qp='', encoder='', preset='', browsers=1, minutes=0, try_=False)); other.open(); code, said = self.go(); other.lock.close(); self.assertEqual(code, 1); self.assertIn('another run is at work', said)
    def test_without_linux(self): code, said = self.go('--try', '--films', '1080p', linux=False); self.assertEqual((code, self.films()), (0, ['the-message-1080p-try.mp4']), said); self.assertFalse([w for w in self.asked if w[0] != 'nvidia-smi']); self.assertEqual(self.calls()[0]['samples'], '4')

class Words(unittest.TestCase):
    def there(self, *films, **k):
        t = R.There(argparse.Namespace(**{**dict(folder='x', films=','.join(films or ('1080p', '4k')), qp='', encoder='', preset='', browsers=6, minutes=40, try_=False, name='the-message', delete_behind='auto', cards=None), **k})); t.ffmpeg, t.layered, t.cards = 'ffmpeg', True, ['0', '1']; t.preset = dict.fromkeys(t.films, 'p6'); t.encoder = {f: 'h264_nvenc' if f == '1080p' else 'hevc_nvenc' for f in t.films}; t.behind = dict.fromkeys(t.films, True); t.total = lambda: 12360; t.said = []; t.raw = t.said.append; t.begin = 0; return t
    def test_the_real_film_command_understands_them(self):
        S = load(os.path.join(HOME, 'tools', 'soma.py'), 'soma_words')
        for t in (self.there('1080p', 'guess', '4k', qp='24'), self.there('1080p', 'guess', '4k', bits='1080p=8,4k=10'), self.there('1080p', 'guess', '4k', try_=True)):
            for f in t.films:
                got = []; w = t.command(f)
                with mock.patch.object(S, 'film', lambda a: got.append(a) or True), mock.patch.object(sys, 'argv', w[2:]), self.assertRaises(SystemExit) as e: S.main()
                self.assertEqual(e.exception.code, 0); a = got[0]; self.assertEqual(a.bits, t.bits.get(f)); self.assertEqual((a.workers, a.cards, a.preset, a.encoder, bool(a.guess), a.delete_behind), (12, '0,1', 'p6', t.encoder[f], f == 'guess', f != 'guess')); self.assertEqual(a.size, 'x'.join(map(str, t.shape(f))))
    def test_is_it_on_time(self):
        t = self.there(); t.count = lambda f: (n, n - 60) if f == what else (0, 0); what = '1080p'; now = [1000.]; past = collections.deque(); t.t0 = 1000; t.end_at = 1000 + 40 * 60
        with mock.patch.object(R.time, 'time', lambda: now[0]):
            for n, sec in ((0, 20), (60, 40), (1260, 60), (2460, 80)): now[0] = 1000. + sec; t.progress('1080p', 12360, past)
            self.assertIn('build their scenes', t.said[0]); self.assertIn('1080p: 2460 of 12360 pictures drawn (19 %), 2400 in the film, 60.0 per second, 4.4 min left (2.8 to draw, 1.6 for the encoder, the last checks and the sound), then about 18 min for 4k. The limit comes in 38.7 min: ON TIME', t.said[-1])
            t.end_at = 1000 + 10 * 60; now[0] += 20; n = 3660; t.progress('1080p', 12360, past); self.assertIn('TOO LATE by ', t.said[-1]); n = 12360; t.progress('1080p', 12360, past); self.assertIn('All are drawn. The encoder goes on, then come the last checks and the sound: about 2 min after the last picture. The limit ', t.said[-1]); self.assertIn('does not stop this part', t.said[-1])
            what = '4k'; past.clear(); t.said.clear(); t.begin = 12360; n = 0; t.progress('4k', 12360, past); now[0] += 20; t.progress('4k', 12360, past); self.assertNotIn('per second', ''.join(t.said), 'old files were thrown away: that is not a speed'); now[0] += 20; n = 60; t.progress('4k', 12360, past); now[0] += 20; n = 460; t.progress('4k', 12360, past); self.assertIn('20.0 per second', t.said[-1])
            t.finished = lambda f: None; t.result = 'x'; t.rate = {'1080p': 60.}
            with self.assertRaises(R.Stop) as e: t.film('4k')
            self.assertEqual(e.exception.code, R.LATE); self.assertIn('Not begun', str(e.exception))
            n = 0; now[0] = 5000.; t.end_at = 5000 + 14 * 60      # 12 minutes to draw and 6 for the rest: with 14 it is not begun, with 19 it is
            with self.assertRaises(R.Stop) as e: t.film('4k')
            self.assertIn('4k would need about 18 minutes with the last checks and the sound', str(e.exception)); t.end_at += 5 * 60; t.once = lambda *_: 1 / 0; self.assertRaises(ZeroDivisionError, t.film, '4k')
    def test_the_last_checks_count_in_the_forecast(self):
        t = self.there('4k'); t.count = lambda f: (n, n - 20); now = [1000.]; past = collections.deque()
        with mock.patch.object(R.time, 'time', lambda: now[0]):
            for n in (0, 11700, 12060): now[0] += 20; t.end_at = now[0] + 60; t.progress('4k', 12360, past)
            self.assertIn('18.0 per second, 6.5 min left (0.3 to draw, 6.2 for the encoder, the last checks and the sound). The limit comes in 1.0 min: TOO LATE by 5.5 min', t.said[-1])
    def test_when_nothing_moves(self):
        t = self.there('4k'); t.count = lambda f: (n, 100); now = [1000.]; past = collections.deque()
        with mock.patch.object(R.time, 'time', lambda: now[0]):
            for n in (0, 0, 0, 0, 60, 120, 120, 120, 120, 120): now[0] += 20; t.progress('4k', 12360, past)
        self.assertIn('0 of 12360 pictures drawn (0 %), 100 in the film. The browsers build their scenes', t.said[1]); self.assertNotIn('NO NEW', t.said[1]); self.assertIn('NO NEW PICTURE for 60 s', t.said[3]); self.assertNotIn('NO NEW', t.said[5]); self.assertIn('120 of 12360 pictures drawn (0 %), 100 in the film. NO NEW PICTURE for 80 s', t.said[-1]); self.assertTrue(R.TOLD.search('[3] no activity for 300 s, giving up'))
    def test_stopping_a_program_on_linux(self):
        for stubborn in (False, True):
            with self.subTest(stubborn=stubborn):
                did = []; one = types.SimpleNamespace(pid=77, poll=lambda: None, send_signal=lambda s: did.append(('asked', s)))
                def wait(limit=None):
                    if limit and stubborn: raise subprocess.TimeoutExpired('x', limit)
                one.wait = wait
                with mock.patch.object(R, 'POSIX', True), mock.patch.object(R, 'signal', types.SimpleNamespace(SIGINT=2, SIGKILL=9)), mock.patch.object(R.os, 'killpg', lambda pid, s: did.append(('killed', pid, s)), create=True): self.there().halt(one)
                self.assertEqual(did, [('asked', 2)] + [('killed', 77, 9)] * stubborn)
    def test_the_disk(self):
        t = self.there(); t.home = os.path.dirname(HOME); t.frames = lambda f: 'nowhere'; t.finished = lambda f: None; t.E = types.SimpleNamespace(space=lambda n, W, H: 1)
        for free, behind in ((200, False), (86, True), (8, None)):
            with self.subTest(free), mock.patch.object(R.shutil, 'disk_usage', lambda p: types.SimpleNamespace(free=free * 1e9)):
                if behind is None: self.assertRaises(R.Stop, t.space)
                else: t.space(); self.assertEqual(t.behind, {'1080p': False, '4k': behind}, t.said)
        for free, good in ((130, True), (90, False)):      # --try says at once that the full films would not fit
            with self.subTest(f'--try {free}'), mock.patch.object(R.shutil, 'disk_usage', lambda p: types.SimpleNamespace(free=free * 1e9)):
                t.a.try_, t.a.delete_behind, t.said[:] = True, 'no', []
                if good: t.space(); self.assertEqual((t.behind, len(t.said)), ({'1080p': False, '4k': False}, 2), t.said); self.assertIn('4k: 1280x720', t.said[1])
                else:
                    with self.assertRaises(R.Stop) as e: t.space()
                    self.assertIn('too small for 4k', str(e.exception)); self.assertIn('the full films', str(e.exception))
if __name__ == '__main__': unittest.main(verbosity=1)
