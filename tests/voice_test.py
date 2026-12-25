"""Tests of tools/voice.py:   python tests/voice_test.py
Everything runs against a small fake ElevenLabs on this computer (127.0.0.1) with a made-up key. Connections to any other computer are blocked, so nothing is sent out and nothing costs credits.
What this cannot show: that the real service answers the way its documentation says. voice.py has never been run against it from here.
Writes only below out/voicegen/test/."""
import base64, contextlib, copy, http.server, io, json, os, shutil, socket, sys, threading, unittest, urllib.error
from unittest import mock
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import voice
OUT = os.path.join(ROOT, 'out', 'voicegen', 'test')
SECRET = 'sk_test_0123456789abcdef_not_a_real_key'
VOICE = 'CJlEMfhTiz6ruIfdcWB8'

SMALL = {
    'model': 'eleven_v4', 'voice': {'name': 'Test', 'id': VOICE}, 'takes': 2,
    'lines': [{'id': 'n01', 'at': 1, 'by': 5, 'text': 'Watch one hand close. It looks simple.'}, {'id': 'n02', 'at': 6, 'by': 12, 'text': "Dynein motors bring the cell's waste home."},
              {'id': 'n03', 'at': 13, 'by': 18, 'text': 'In ALS, motor neurons degenerate.'}, {'id': 'n04', 'at': 19, 'by': 26, 'text': 'The protein TDP-43 leaves: at over 50 metres, by: 9.'}],
    'parts': [{'id': 'partA', 'lines': ['n01', 'n02'], 'prompt': "[calm, slow] Watch one hand close. [pause] It looks simple.\n\n[long pause]\n\n/ˈdaɪniːn/ motors bring the cell's waste home."},
              {'id': 'partB', 'lines': ['n03', 'n04'], 'prompt': '[quietly] In A L S, motor neurons degenerate.\n\n[long pause]\n\nThe protein T D P forty three leaves: at over 50 metres, by: 9.'}],
}
def timing_js(r, say=True):
    q = lambda s: "'" + s.replace("'", "\\'") + "'"; row = lambda l: f"  {{ id: {q(l['id'])}, at: {l['at']},   by: {l['by']},  text: {q(l['text'])}" + (f", say: {q(l['text'].replace('ALS', 'A L S'))}" if say and 'ALS' in l['text'] else '') + ' },'
    return 'export const DURATION = 206;\n/** at: by: text */\nexport const LINES = [\n' + '\n'.join(row(l) for l in r['lines']) + '\n];\nexport const CUE = { at: 3 };\n'

def answer(text, step=0.06, pause=1.0, tags=True, edit=None):
    """What the documentation describes: sound in base64 and the time of every character."""
    C, S, E, t, i = [], [], [], 0.2, 0
    while i < len(text):
        if text[i] == '[':
            j = text.index(']', i) + 1; d = pause if 'pause' in text[i:j] else 0
            if tags:
                for c in text[i:j]: C.append(c); S.append(round(t, 3)); t += d / (j - i); E.append(round(t, 3))
            else: t += d
            i = j; continue
        C.append(text[i]); S.append(round(t, 3)); t += step; E.append(round(t, 3)); i += 1
    if edit: C, S, E = edit(C, S, E)
    sound = b'\xff\xfb\x90\x00' + bytes(int((t + 0.5) * 16000))
    return {'audio_base64': base64.b64encode(sound).decode(), 'alignment': {'characters': C, 'character_start_times_seconds': S, 'character_end_times_seconds': E}, 'normalized_alignment': None}

class Fake(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self): self.server.seen.append(('GET', self.path, dict(self.headers), None)); self.send_error(404)
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers['Content-Length']))); n = len(self.server.seen); self.server.seen.append(('POST', self.path, dict(self.headers), body)); r = self.server.reply(n, body)
        if r is None: self.connection.shutdown(socket.SHUT_RDWR); return
        code, data, head = (*r, {})[:3]; raw = data if isinstance(data, bytes) else json.dumps(data).encode()
        self.send_response(code); [self.send_header(k, v) for k, v in head.items()]; self.send_header('Content-Length', str(len(raw))); self.end_headers(); self.wfile.write(raw)
def text_of(body): return body['text'] if 'text' in body else body['inputs'][0]['text']
def error(code, name, message='From the server.', kind='x'): return lambda n, b: (code, {'detail': {'type': kind, 'code': name, 'message': message, 'status': name, 'request_id': 'r'}})

class Base(unittest.TestCase):
    def setUp(self):
        self.srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Fake); self.srv.seen = []; self.srv.reply = lambda n, b: (200, answer(text_of(b)), {'character-cost': str(len(text_of(b))), 'request-id': f'req{n}'})
        threading.Thread(target=self.srv.serve_forever, args=(0.02,), daemon=True).start(); self.dir = os.path.join(OUT, self.id().split('.')[-1][5:21]); shutil.rmtree(self.dir, ignore_errors=True); os.makedirs(self.dir); self.slept = []
        for k, v in dict(SERVER=f'http://127.0.0.1:{self.srv.server_port}', HOME=self.dir, RECIPE=os.path.join(self.dir, 'narration.json'), TIMING=os.path.join(self.dir, 'timing.js')).items(): p = mock.patch.object(voice, k, v); p.start(); self.addCleanup(p.stop)
        for p in (mock.patch.dict(os.environ, {voice.KEY: SECRET}), mock.patch.object(voice.time, 'sleep', self.slept.append)): p.start(); self.addCleanup(p.stop)
        self.outside, connect = [], socket.create_connection   # whatever is broken in voice.py, these tests can only reach this computer
        def local(address, *a, **k):
            if address[0] != '127.0.0.1': self.outside.append(address[0]); raise ConnectionRefusedError('tests stay on this computer')
            return connect(address, *a, **k)
        p = mock.patch.object(socket, 'create_connection', local); p.start(); self.addCleanup(p.stop); p = mock.patch.dict(os.environ, {'no_proxy': '*'}); p.start(); self.addCleanup(p.stop)
        self.addCleanup(lambda: (self.srv.shutdown(), self.srv.server_close())); self.recipe(SMALL)
    def recipe(self, r, timing=None):
        self.r = r
        with open(voice.RECIPE, 'w', encoding='utf-8') as f: json.dump(r, f, ensure_ascii=False)
        with open(voice.TIMING, 'w', encoding='utf-8') as f: f.write(timing or timing_js(r))
    def run_it(self, *argv, typed=None):
        """Runs a command; returns (exit code, everything printed). The key must never show up anywhere."""
        def ask(q):
            if typed is None: raise EOFError
            print(q, end=''); return typed
        o = io.StringIO()
        with contextlib.redirect_stdout(o), contextlib.redirect_stderr(o), mock.patch('builtins.input', ask): code = voice.main(list(argv))
        t = o.getvalue(); self.assertNotIn(SECRET, t); self.assertNotIn('Traceback', t)
        for d, _, names in os.walk(self.dir):
            for n in names:
                with open(os.path.join(d, n), 'rb') as f: self.assertNotIn(SECRET.encode(), f.read(), n)
                self.assertFalse(n.endswith('.part'), n)
        for _, path, _, body in self.srv.seen: self.assertNotIn(SECRET, path); self.assertNotIn(SECRET, json.dumps(body))
        return code, t
    def make(self, *argv): return self.run_it('make', '--name', 'x', '--yes', *argv)
    def load(self, name):
        with open(os.path.join(self.dir, 'voice-x', name), encoding='utf-8') as f: return json.load(f)
    def made(self): return sorted(os.listdir(os.path.join(self.dir, 'voice-x'))) if os.path.isdir(os.path.join(self.dir, 'voice-x')) else None

class Recipe(Base):
    def broken(self, change, expect, timing=None, api='speech'):
        r = copy.deepcopy(SMALL); change(r); self.recipe(r, timing); code, t = self.run_it('check', '--api', api); self.assertEqual(code, 1, t); self.assertIn(expect, t)
        self.assertEqual(self.run_it('make', '--yes', '--api', api)[0], 1); self.assertEqual(self.srv.seen, [])   # a broken recipe never costs anything
    def test_good(self): code, t = self.run_it('check'); self.assertEqual(code, 0, t); self.assertIn('sound', t)
    def test_show(self): code, t = self.run_it('show'); self.assertEqual(code, 0); [self.assertIn(x, t) for x in (VOICE, 'eleven_v4', 'Watch one hand close', '1.75')]   # n01: 7 words in 4 s
    def test_timing_reader(self):
        L, d = voice.read_timing(); self.assertEqual(d, 206); self.assertEqual([(l['id'], l['at'], l['by'], l['text']) for l in L], [(l['id'], l['at'], l['by'], l['text']) for l in SMALL['lines']]); self.assertIn('A L S', L[2]['say'])
    def test_wrong_word(self): self.broken(lambda r: r['parts'][0].update(prompt=r['parts'][0]['prompt'].replace('hand', 'foot')), 'the script says "hand", the prompt says "foot close. It"')
    def test_missing_word(self): self.broken(lambda r: r['parts'][0].update(prompt=r['parts'][0]['prompt'].replace('waste ', '')), 'the script says "waste"')
    def test_extra_word(self): self.broken(lambda r: r['parts'][1].update(prompt=r['parts'][1]['prompt'] + ' And more.'), 'goes on with "And more."')
    def test_missing_line(self): self.broken(lambda r: r['parts'][1].update(prompt='In A L S, motor neurons degenerate.'), 'nothing more')
    def test_wrong_letters(self): self.broken(lambda r: r['parts'][1].update(prompt=r['parts'][1]['prompt'].replace('T D P', 'T P D')), 'the script says "TDP-43"')
    def test_too_fast(self): self.broken(lambda r: r['lines'][0].update(by=3), 'too fast')
    def test_overlap(self): self.broken(lambda r: r['lines'][0].update(by=7), 'n02 starts at 6')
    def test_backwards(self): self.broken(lambda r: r['lines'][0].update(by=0.5), 'before it starts')
    def test_film_end(self): self.broken(lambda r: r['lines'][3].update(by=207), 'the film ends at 206')
    def test_part_gap(self): self.broken(lambda r: r['parts'].pop(), 'do not contain every line')
    def test_timing_time(self): self.broken(lambda r: None, 'by is 11.5 in timing.js and 12 in narration.json', timing_js(SMALL).replace('by: 12', 'by: 11.5'))
    def test_timing_text(self): self.broken(lambda r: None, 'the texts differ', timing_js(SMALL).replace('simple', 'easy'))
    def test_timing_say(self): self.broken(lambda r: None, '`say` in timing.js', timing_js(SMALL).replace('In A L S', 'In A S L'))
    def test_timing_layout(self): self.broken(lambda r: None, 'Cannot read LINES', 'export const LINES = make();')
    def test_too_long_for_dialogue(self):
        def long(r): r['lines'][0].update(text='word ' * 480 + 'end.', at=1, by=500); r['parts'][0]['prompt'] = r['lines'][0]['text'] + ' ' + SMALL['parts'][0]['prompt'].split('\n\n')[-1]
        self.broken(long, 'more than the 2000', api='dialogue')
    def test_project_files(self):
        """The real narration.json and the real timing.js agree today."""
        r = voice.read_recipe(os.path.join(ROOT, 'film', 'audio', 'eleven', 'narration.json')); self.assertEqual(voice.check(r, *voice.read_timing(os.path.join(ROOT, 'film', 'timing.js')))[0], [])

class Make(Base):
    def test_request_and_files(self):
        code, t = self.make(); self.assertEqual(code, 0, t); self.assertEqual(len(self.srv.seen), 4)
        for (m, path, head, body), p in zip(self.srv.seen, [SMALL['parts'][0]] * 2 + [SMALL['parts'][1]] * 2):
            self.assertEqual((m, path), ('POST', f'/v1/text-to-speech/{VOICE}/with-timestamps?output_format=mp3_44100_128')); self.assertEqual(body, {'text': p['prompt'], 'model_id': 'eleven_v4'}); self.assertEqual({k.lower(): v for k, v in head.items()}['xi-api-key'], SECRET)
        self.assertEqual(self.made(), sorted([f'part{p}-{k}{e}' for p in 'AB' for k in (1, 2) for e in ('.mp3', '.json', '.alignment.json')] + ['words.json']))
        with open(os.path.join(self.dir, 'voice-x', 'partA-1.mp3'), 'rb') as f: self.assertEqual(f.read(), base64.b64decode(answer(SMALL['parts'][0]['prompt'])['audio_base64']))
        k = self.load('partA-1.json'); self.assertEqual((k['request_id'], k['source'], k['prompt']), ('req0', {'provider': 'ElevenLabs', 'voice': 'Test', 'id': VOICE, 'model': 'eleven_v4'}, SMALL['parts'][0]['prompt'])); self.assertEqual(self.load('words.json')['source'], k['source']); self.assertEqual(self.load('words.json')['lines']['n01'], k['lines']['n01']); self.assertEqual(self.load('partA-2.json')['lines']['n02']['take'], 'partA-2'); self.assertEqual([w['text'] for w in k['words']][:4], ['Watch', 'one', 'hand', 'close.'])
        self.assertEqual(self.load('partA-1.alignment.json')['alignment'], answer(SMALL['parts'][0]['prompt'])['alignment']); self.assertIn(f'{2 * sum(len(p["prompt"]) for p in SMALL["parts"]):,} characters', t); self.assertIn('cut-takes.js', t); self.assertIn('render-voice.js', t)
    def times(self, prompt, word, nth=0):
        """The true time of a word in the fake answer, worked out separately from voice.py."""
        a = answer(prompt)['alignment']; i = -1
        for _ in range(nth + 1): i = prompt.index(word, i + 1)
        return a['character_start_times_seconds'][i], a['character_end_times_seconds'][i + len(word) - 1]
    def test_words_json(self):
        self.make('--takes', '1'); W = self.load('words.json'); self.assertEqual(sorted(W['lines']), ['n01', 'n02', 'n03', 'n04']); A, B = (p['prompt'] for p in SMALL['parts'])
        for l in SMALL['lines']: w = W['lines'][l['id']]; self.assertEqual(' '.join(x[0] for x in w['words']), l['text']); self.assertEqual((w['from'], w['to']), (w['words'][0][1], w['words'][-1][2]))
        got = {x[0]: tuple(x[1:]) for l in W['lines'].values() for x in l['words']}
        for shown, said, p in (('close.', 'close', A), ('It', 'It', A), ('Dynein', '/ˈdaɪniːn/', A), ("cell's", "cell's", A), ('ALS,', 'A L S', B), ('TDP-43', 'T D P forty three', B), ('metres,', 'metres', B)):
            s, e = self.times(p, said); s, e = (s + .06, e - .06) if said[0] == '/' else (s, e); self.assertAlmostEqual(got[shown][0], s, 2, shown); self.assertAlmostEqual(got[shown][1], e, 2, shown)
    def test_same_format_as_the_films_words_json(self):
        self.make(); new = self.load('words.json')
        with open(os.path.join(ROOT, 'film', 'audio', 'eleven', 'voice-documentary', 'words.json'), encoding='utf-8') as f: old = json.load(f)
        for d in (new, old):
            self.assertEqual(sorted(d), ['lines', 'note', 'source']); self.assertEqual(sorted(d['source']), ['id', 'model', 'provider', 'voice'])
            for l in d['lines'].values(): self.assertEqual(sorted(l), ['from', 'take', 'to', 'words']); self.assertIsInstance(l['take'], str); self.assertTrue(all(isinstance(w, str) and s <= e for w, s, e in l['words']))
    def test_real_recipe(self):
        with open(os.path.join(ROOT, 'film', 'audio', 'eleven', 'narration.json'), encoding='utf-8') as f: self.recipe(json.load(f))
        code, t = self.make('--takes', '1'); self.assertEqual(code, 0, t); W = self.load('words.json')['lines']; self.assertEqual({i: ' '.join(w[0] for w in l['words']) for i, l in W.items()}, {l['id']: l['text'] for l in self.r['lines']})
    def test_answers_that_differ(self):
        """Tags left out of the times, phonetic signs without slashes: every word is still found."""
        for name, a in (('no tags', dict(tags=False)), ('no slashes', dict(edit=lambda C, S, E: map(list, zip(*[x for x in zip(C, S, E) if x[0] != '/']))))):
            with self.subTest(name): shutil.rmtree(os.path.join(self.dir, 'voice-x'), ignore_errors=True); self.srv.reply = lambda n, b: (200, answer(text_of(b), **a)); code, t = self.make('--takes', '1'); self.assertEqual(code, 0, t); self.assertEqual(len(self.load('words.json')['lines']), 4, t)
    def test_one_word_lost(self):
        def edit(C, S, E): i = ''.join(C).find('waste'); return (C, S, E) if i < 0 else (C[:i] + list('xxxxx') + C[i + 5:], S, E)
        self.srv.reply = lambda n, b: (200, answer(text_of(b), edit=edit)); code, t = self.make('--takes', '1'); self.assertEqual(code, 0); self.assertIn('n02: no time for waste', t); self.assertEqual(sorted(self.load('words.json')['lines']), ['n01', 'n03', 'n04'])
    def test_no_word_times(self):
        self.srv.reply = lambda n, b: (200, {**answer(text_of(b)), 'alignment': None}); code, t = self.make('--takes', '1'); self.assertEqual(code, 0); self.assertIn('without usable word times', t); self.assertNotIn('words.json', self.made()); self.assertIn('partA-1.mp3', self.made()); self.assertNotIn('cut-takes.js', t)
    def test_take_choice(self):
        self.srv.reply = lambda n, b: (200, answer(text_of(b), step=0.2 if n == 0 else 0.06)); code, t = self.make(); self.assertEqual({i: l['take'] for i, l in self.load('words.json')['lines'].items()}, {'n01': 'partA-2', 'n02': 'partA-2', 'n03': 'partB-1', 'n04': 'partB-1'}); self.assertIn('!', t)
    def test_lines_too_close(self): self.srv.reply = lambda n, b: (200, answer(text_of(b), pause=0.05)); self.assertIn('listen to that cut', self.make('--takes', '1')[1])
    def test_dialogue(self): code, t = self.make('--api', 'dialogue', '--part', 'partB', '--takes', '1'); self.assertEqual(code, 0, t); _, path, _, body = self.srv.seen[0]; self.assertEqual(path, '/v1/text-to-dialogue/with-timestamps?output_format=mp3_44100_128'); self.assertEqual(body, {'inputs': [{'text': SMALL['parts'][1]['prompt'], 'voice_id': VOICE}], 'model_id': 'eleven_v4'}); self.assertEqual(sorted(self.load('words.json')['lines']), ['n03', 'n04'])
    def test_other_voice(self): self.make('--voice', 'lo1O1Dz1Tu4FWVEPaxuT', '--takes', '1'); self.assertIn('/lo1O1Dz1Tu4FWVEPaxuT/', self.srv.seen[0][1]); self.assertEqual(self.load('words.json')['source']['voice'], 'lo1O1Dz1Tu4FWVEPaxuT')
    def test_never_overwrites(self): self.make('--takes', '1'); n = len(self.srv.seen); before = self.load('words.json'); code, t = self.make('--takes', '1'); self.assertEqual((code, len(self.srv.seen)), (1, n)); self.assertIn('exists already', t); self.assertEqual(self.load('words.json'), before)
    def test_asks_first(self):
        for typed in ('no', '', 'y', None):
            code, t = self.run_it('make', '--name', 'x', typed=typed); self.assertEqual(code, 1); self.assertIn('characters in all', t); self.assertIn('nothing was charged', t)
        self.assertEqual((self.srv.seen, self.made()), ([], None)); self.assertEqual(self.run_it('make', '--name', 'x', '--takes', '1', typed='yes')[0], 0); self.assertEqual(len(self.srv.seen), 2)
    def test_bad_options(self):
        for a, x in ((['--part', 'partC'], 'partA, partB'), (['--takes', '9'], '1 to 5'), (['--voice', SECRET], 'not a voice ID'), (['--voice', '../../v1/user'], 'not a voice ID'), (['--name', '../x'], '--name')): code, t = self.run_it('make', '--yes', *a); self.assertEqual(code, 1); self.assertIn(x, t)
        self.assertEqual(self.srv.seen, [])

class Errors(Base):
    def fails(self, *expect, calls=1): code, t = self.make(); self.assertEqual(code, 1, t); [self.assertIn(x, t) for x in expect]; self.assertEqual(len(self.srv.seen), calls); self.assertIsNone(self.made()); return t   # no empty folder stays behind
    def test_no_key(self):
        for v in ('', '   '):
            with mock.patch.dict(os.environ, {voice.KEY: v}): self.fails('There is no ElevenLabs key', 'Nothing was sent', calls=0)
    def test_broken_key(self):
        with mock.patch.dict(os.environ, {voice.KEY: 'sk_abc\nX-Evil: 1'}): self.assertNotIn('sk_abc', self.fails('Copy it again', calls=0))
    def test_wrong_key(self): self.srv.reply = error(401, 'invalid_api_key', f'Invalid key {SECRET}'); self.assertIn('***', self.fails('does not know this key', 'HTTP 401'))
    def test_permission(self): self.srv.reply = error(403, 'insufficient_permissions'); self.fails('may not make speech')
    def test_no_credit(self): self.srv.reply = error(402, 'insufficient_credits', 'You have 12 credits.'); self.fails('not enough credit', 'You have 12 credits.')
    def test_unknown_voice(self): self.srv.reply = error(404, 'voice_not_found'); self.fails('does not know this voice')
    def test_unknown_model(self): self.srv.reply = error(404, 'model_not_found'); self.fails('does not know this model', '--api dialogue')
    def test_unsupported_model(self): self.srv.reply = error(400, 'unsupported_model'); self.fails('--api dialogue')
    def test_validation(self): self.srv.reply = lambda n, b: (422, {'detail': [{'loc': ['body', 'text'], 'msg': 'too odd', 'type': 't'}]}); self.fails('did not accept', 'body.text: too odd')
    def test_unknown_401(self): self.srv.reply = lambda n, b: (401, {'detail': 'Something else.'}); self.fails('key or the account', 'Something else.')
    def test_error_without_json(self): self.srv.reply = lambda n, b: (500, b'<html>oops</html>'); self.fails('problem of its own', 'HTTP 500')
    def test_says_when_it_may_have_cost(self):
        for c in (408, 500, 502, 503, 504, 524):   # the service may have done the work before it failed; also with a code that voice.py knows
            for r in ((c, b'<html>oops</html>'), error(c, 'voice_not_found')(0, None)): self.srv.seen.clear(); self.srv.reply = lambda n, b: r; self.fails(f'HTTP {c}', voice.UNSURE, calls=1)
        for c in (400, 401, 403, 404, 422): self.srv.seen.clear(); self.srv.reply = error(c, 'x'); self.assertNotIn('charged', self.fails(f'HTTP {c}', calls=1))   # refused: nothing was made
    def test_busy_then_fine(self): ok = self.srv.reply; self.srv.reply = lambda n, b: error(429, 'rate_limit_exceeded')(n, b) if n < 2 else ok(n, b); code, t = self.make('--takes', '1'); self.assertEqual(code, 0, t); self.assertEqual(self.slept, [3, 8]); self.assertEqual(len(self.srv.seen), 4)
    def test_busy_for_good(self): self.srv.reply = error(429, 'system_busy'); self.fails('is busy', calls=4)
    def test_only_busy_is_repeated(self): self.srv.reply = error(503, 'service_unavailable'); self.fails('problem of its own', calls=1); self.assertEqual(self.slept, [])
    def test_dropped(self): self.srv.reply = lambda n, b: None; self.fails('may still have been carried out')
    def test_odd_answer(self):
        for a in (b'not json', {'hello': 1}, {'audio_base64': '%%%'}, []): self.srv.seen.clear(); self.srv.reply = lambda n, b: (200, a); self.fails('not in the form')
    def test_redirect_is_not_followed(self):
        other = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Fake); other.seen = []; other.reply = self.srv.reply; threading.Thread(target=other.serve_forever, args=(0.02,), daemon=True).start(); self.addCleanup(lambda: (other.shutdown(), other.server_close()))
        for c in (301, 302, 303, 307, 308): self.srv.seen.clear(); self.srv.reply = lambda n, b: (c, b'', {'Location': f'http://127.0.0.1:{other.server_port}/x'}); self.fails(f'HTTP {c}')
        self.assertEqual(other.seen, [])
    def test_nothing_listening(self):
        with socket.socket() as s: s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
        with mock.patch.object(voice, 'SERVER', f'http://127.0.0.1:{port}'): self.fails('cannot be reached', calls=0)
    def test_no_network(self):
        for e, x in ((urllib.error.URLError(socket.gaierror(11001, 'getaddrinfo failed')), 'Is this computer online?'), (TimeoutError(), 'may still have been carried out'), (urllib.error.URLError(voice.ssl.SSLCertVerificationError('bad')), 'certificate')):
            with mock.patch.object(voice.urllib.request.OpenerDirector, 'open', side_effect=e): self.fails(x, calls=0)
    def test_only_encrypted(self):
        with mock.patch.object(voice, 'SERVER', 'http://plain.invalid'): self.fails('only sent over an encrypted connection', calls=0)
        self.assertEqual(self.outside, [])
    def test_no_way_out(self):
        """The lock in setUp works: a request to any other computer is stopped before a name is looked up."""
        with mock.patch.object(voice, 'SERVER', 'https://elsewhere.invalid'): self.fails('cannot be reached', calls=0)
        self.assertEqual(self.outside, ['elsewhere.invalid'])
    def test_half_way(self):
        ok = self.srv.reply; self.srv.reply = lambda n, b: ok(n, b) if n < 3 else error(402, 'insufficient_credits')(n, b); code, t = self.make(); self.assertEqual(code, 1); self.assertIn('not enough credit', t); self.assertIn('partA-1.mp3, partA-2.mp3, partB-1.mp3', t); self.assertEqual(sorted(self.load('words.json')['lines']), ['n01', 'n02', 'n03', 'n04'])
    def test_cannot_write(self):
        with mock.patch.object(voice, 'write', side_effect=OSError(28, 'No space left on device')): self.fails('No space left', 'Nothing was sent', calls=0)
    def test_disk_full_later(self):
        real, n = voice.write, []
        def full(path, data):
            n.append(path)
            if len(n) > 1: raise OSError(28, 'No space left on device')
            real(path, data)
        with mock.patch.object(voice, 'write', full): self.fails('could not be saved', 'history of your ElevenLabs account', calls=1)
    def test_stopped_by_hand(self):
        with mock.patch.object(voice, 'generate', side_effect=KeyboardInterrupt): self.fails('Stopped by you', calls=0)

if __name__ == '__main__': unittest.main(verbosity=1)
