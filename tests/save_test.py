#!/usr/bin/env python3
"""How the server saves film/tweaks.json. No browser, about ten seconds: python tests/save_test.py
Everything happens in a temporary folder with a stand-in for the project. The owner's film/tweaks.json is never touched. The page's side of saving: tests/app.js, --args "only=save,late,press,owner,lost" """
import hashlib, http.client, json, os, shutil, sys, tempfile, threading, time, unittest
from unittest import mock
sys.dont_write_bytecode = True; sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'tools')); import soma as S
sha = lambda b: hashlib.sha256(b).hexdigest()
OLD, NEW, OTHER = b'{"palette":{}}', b'{"palette":{"nerve":"#123456"}}', b'{"meta":{"note":"written by hand"}}'

class Save(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix='soma-save-test-'); self.addCleanup(shutil.rmtree, self.root, ignore_errors=True); os.makedirs(os.path.join(self.root, 'film')); self.file = os.path.join(self.root, 'film', 'tweaks.json'); self.put(OLD)
        p = mock.patch.object(S, 'ROOT', self.root); p.start(); self.addCleanup(p.stop)
        self.srv = S.Server(0, **({'kind': S.View} if hasattr(S, 'View') else {})); self.srv.handle_error = lambda *a: None; threading.Thread(target=self.srv.serve_forever, args=(.02,), daemon=True).start(); self.addCleanup(lambda: (self.srv.shutdown(), self.srv.server_close()))
    def put(self, b):
        with open(self.file, 'wb') as f: f.write(b)
    def get(self, name='film/tweaks.json'):
        try:
            with open(os.path.join(self.root, name), 'rb') as f: return f.read()
        except FileNotFoundError: return None
    def save(self, body, was=None):
        """(status, answer). Status 0: the line broke without an answer."""
        c = http.client.HTTPConnection('127.0.0.1', self.srv.server_port, timeout=30)
        try: c.request('POST', '/__save?path=film/tweaks.json' + ('' if was is None else f'&was={was}'), body); r = c.getresponse(); b = r.read(); return r.status, json.loads(b) if b else {}
        except (http.client.HTTPException, ConnectionError): return 0, {}
        finally: c.close()
    def tidy(self): self.assertEqual(os.listdir(os.path.join(self.root, 'film')), ['tweaks.json'], 'nothing half finished lies about')

    def test_a_save_and_the_version_before(self): self.assertEqual(self.save(NEW, sha(OLD)), (200, {'sha': sha(NEW)})); self.assertEqual(self.get(), NEW); self.assertEqual(self.get('out/tweaks-before-last-save.json'), OLD); self.tidy()
    def test_without_was_it_saves_as_before(self): self.assertEqual(self.save(NEW)[0], 200); self.assertEqual(self.get(), NEW)
    def test_somebody_else_was_faster(self): self.put(OTHER); [self.assertEqual(self.save(NEW, was)[0], 409, was) for was in (sha(OLD), 'none', '', 'nonsense')]; self.assertEqual(self.get(), OTHER); self.assertIsNone(self.get('out/tweaks-before-last-save.json')); self.tidy()
    def test_a_deleted_file_does_not_come_back(self): os.remove(self.file); self.assertEqual(self.save(NEW, sha(OLD))[0], 409); self.assertIsNone(self.get()); self.assertEqual(self.save(NEW, 'none')[0], 200); self.assertEqual(self.get(), NEW)
    def test_the_note_beside_a_film_names_the_edits_that_the_film_uses(self):
        text = '{"palette":{"signal":"#ff0000"},"meta":{"note":"f\u00fcr Anna"}}'; want = {'signal': '#ff0000'}
        for name, b in (('plain', text.encode()), ('with a mark at the start', b'\xef\xbb\xbf' + text.encode()), ('old encoding', text.encode('cp1252'))): self.put(b); self.assertEqual(S.edits(self.root)['parts']['palette'], want, name)
        self.put(b'{"palette":'); self.assertEqual(S.edits(self.root)['parts']['palette'], {}, 'a broken file')
    def test_nonsense_is_refused(self): self.assertEqual(self.save(b'{"palette":', sha(OLD))[0], 400); self.assertEqual(self.get(), OLD); self.tidy()

    def test_a_short_lock_is_waited_for(self):
        real, tries = os.replace, []
        def replace(a, b):
            if os.path.basename(b) == 'tweaks.json': tries.append(b)
            if len(tries) == 1: raise PermissionError(13, 'in use', b)
            return real(a, b)
        with mock.patch.object(os, 'replace', replace): self.assertEqual(self.save(NEW, sha(OLD)), (200, {'sha': sha(NEW)}))
        self.assertEqual(len(tries), 2); self.assertEqual(self.get(), NEW); self.assertEqual(self.get('out/tweaks-before-last-save.json'), OLD); self.tidy()
    @unittest.skipUnless(os.name == 'nt', 'only Windows refuses to replace an open file')
    def test_a_real_lock(self):
        f = open(self.file, 'rb'); t = threading.Timer(.7, f.close); t.start(); t0 = time.time(); self.assertEqual(self.save(NEW, sha(OLD))[0], 200); self.assertGreater(time.time() - t0, .5); self.assertEqual(self.get(), NEW); self.tidy()
    def test_what_the_other_program_wrote_during_its_lock_is_not_lost(self):
        real, tries = os.replace, []
        def replace(a, b):
            tries.append(b)
            if len(tries) == 1: self.put(OTHER); raise PermissionError(13, 'in use', b)
            return real(a, b)
        with mock.patch.object(os, 'replace', replace): self.assertEqual(self.save(NEW, sha(OLD))[0], 409)
        self.assertEqual(self.get(), OTHER); self.tidy()
    def test_a_lock_that_stays(self):
        tries = []
        def replace(a, b): tries.append(b); raise PermissionError(13, 'in use', b)
        with mock.patch.object(os, 'replace', replace), mock.patch.object(S.time, 'sleep', lambda s: None): code, said = self.save(NEW, sha(OLD))
        self.assertEqual(code, 500); self.assertIn('tweaks.json', said.get('why', '')); self.assertTrue(2 < len(tries) < 100, len(tries)); self.assertEqual(self.get(), OLD); self.tidy(); self.assertEqual(self.save(NEW, sha(OLD))[0], 200)
    def test_a_full_disk_has_an_answer_too(self):
        with mock.patch.object(os, 'fsync', side_effect=OSError(28, 'No space left on device')): code, said = self.save(NEW, sha(OLD))
        self.assertEqual(code, 500); self.assertIn('No space left', said.get('why', '')); self.assertEqual(self.get(), OLD); self.tidy()
    def test_of_many_pages_only_one_wins(self):
        got, go = [], threading.Barrier(8)
        def tab(i): go.wait(); got.append(self.save(json.dumps({'meta': {'note': str(i)}}).encode(), sha(OLD))[0])
        th = [threading.Thread(target=tab, args=(i,)) for i in range(8)]; [t.start() for t in th]; [t.join() for t in th]; self.assertEqual(sorted(got), [200] + [409] * 7); self.tidy()

if __name__ == '__main__': unittest.main()
