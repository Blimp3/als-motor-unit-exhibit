"""Run: python data/build.py test. Invented people only; everything is written to a temporary folder and removed."""
import contextlib, copy, io, json, os, random, shutil, sys, tempfile, unittest
from math import log
from unittest import mock
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import build
from adapters import ampals, answerals, cohort, proact
from adapters.columns import COLUMNS
from adapters.table import DataError, number, rows
from lib import trajectory as T
from models import conduction, junction, motor_unit
from tests import fake

DAY = '2026-12-23'
RATES = ((6.6226176, 11.54261), (0.15208542, 1.5271569), (0.051641198, 0.026825588), (0.066236144, 0.033483695))


class Folder(unittest.TestCase):
    def setUp(self): self.dir = tempfile.mkdtemp(prefix='soma-test-')
    def tearDown(self): shutil.rmtree(self.dir, ignore_errors=True)
    def make(self, **k): return fake.write(os.path.join(self.dir, 'raw'), **k)
    def curves(self, folder, **k): made, self.lines = proact.build(folder, DAY, kind='synthetic-test', **k); return {t['meta']['cohort']['group']: t for t in made}
    def edit(self, folder, name, change):
        p = os.path.join(folder, name)
        with open(p, encoding='utf-8-sig', newline='') as f: s = f.read()
        with open(p, 'wb') as f: f.write(change(s))


class Files(Folder):
    def test_shipped_files_are_what_the_code_makes(self): self.assertEqual(build.check(), [])

    def test_no_people_in_the_shipped_files(self):
        index = T.listing(build.SHARED); self.assertTrue(index['trajectories'])
        for r in index['trajectories']:
            if r['kind'] == 'cohort': self.assertIn('written permission', T.read(os.path.join(build.SHARED, r['file']))['meta']['licenceNote'])

    def test_same_input_same_bytes(self):
        """For the people part. The model part is compared with the files on disk, made by an earlier run, in the test above."""
        raw = self.make(extra=('messy', 'old', 'deaths')); a, b = ([T.encode(t) for t in self.curves(raw).values()] for _ in range(2)); self.assertEqual(a, b); self.assertTrue(a and not any(b'\r' in x for x in a))

    def test_schema_catches_broken_files(self):
        good = motor_unit.build(DAY)[1]; self.assertEqual(T.problems(good), []); person = self.curves(self.make())['all']; self.assertEqual(T.problems(person), [])
        def broken(base, f): t = copy.deepcopy(base); f(t); return T.problems(t)
        mid = lambda t: t['series']['nmjInnervation']
        for name, base, f in (
            ('above 1', good, lambda t: mid(t)['mid'].__setitem__(3, 1.2)), ('not a number', good, lambda t: mid(t)['mid'].__setitem__(3, float('nan'))), ('text', good, lambda t: mid(t)['mid'].__setitem__(3, '0.5')),
            ('true is not 1', good, lambda t: mid(t)['mid'].__setitem__(3, True)), ('short', good, lambda t: mid(t)['mid'].pop()), ('order', good, lambda t: mid(t)['lo'].__setitem__(9, 1.0)), ('only lo', good, lambda t: mid(t).__setitem__('hi', None)),
            ('unknown field', good, lambda t: t['series'].__setitem__('hope', mid(t))), ('no meta', good, lambda t: t.pop('meta')), ('kind', good, lambda t: t['meta'].__setitem__('kind', 'real')), ('extra key', good, lambda t: t.__setitem__('patients', [])),
            ('hash', good, lambda t: t['meta']['generator'].__setitem__('paramsSha256', 'x')), ('step', good, lambda t: t['time'].__setitem__('step', 0)), ('signal length', good, lambda t: t['signals']['unitSize']['values'].pop()),
            ('model label', good, lambda t: t['meta'].__setitem__('label', 'Real people')), ('model with n', good, lambda t: t['meta'].__setitem__('n', 100)),
            ('few people', person, lambda t: t['meta']['nAtRisk'].__setitem__(0, 10)), ('exact count', person, lambda t: t['meta'].__setitem__('n', 353)), ('no count', person, lambda t: t['meta'].__setitem__('nAtRisk', None)), ('test label', person, lambda t: t['meta'].__setitem__('label', 'People with ALS')),
        ): self.assertTrue(broken(base, f), name)
        with self.assertRaises(T.Bad): list(T.check(1, {'maxItems': 3}, {}))

    def test_test_curves_can_never_be_listed(self):
        T.write(self.dir, self.curves(self.make())['all'])
        with self.assertRaises(T.Bad): T.write_index(self.dir)

    def shared(self):
        """A copy of the shipped folder that the commands take for the real one, and a fast stand-in for running the models."""
        d = os.path.join(self.dir, 'shared'); shutil.copytree(build.SHARED, d); real = build.SHARED; ids = [r['id'] for r in T.listing(real)['trajectories']]
        def copied(folder): os.makedirs(folder, exist_ok=True); [shutil.copy(os.path.join(real, i + '.json'), folder) for i in ids]; return ids
        for p in (mock.patch.object(build, 'SHARED', d), mock.patch.object(build, 'models', copied)): p.start(); self.addCleanup(p.stop)
        return d

    def test_windows_line_ends_are_fine_and_changed_numbers_are_not(self):
        d = self.shared()
        for n in os.listdir(d): self.edit(d, n, lambda s: s.replace('\n', '\r\n').encode('utf8'))
        self.assertEqual(build.check(), []); self.edit(d, 'motor-unit-slow.json', lambda s: s.replace('0.5', '0.6', 1).encode('utf8')); self.assertEqual(build.check(), ['motor-unit-slow.json is not what the code makes'])

    def test_a_broken_file_is_named_and_the_rest_still_checked(self):
        d = self.shared()
        for n, raw in (('notes.json', b'{'), ('old.json', b'\xff\xfe{}'), ('list.json', b'[]')):
            with open(os.path.join(d, n), 'wb') as f: f.write(raw)
        bad = build.check(); self.assertEqual([b.split(':')[0] for b in bad], ['list.json', 'notes.json', 'old.json']); self.assertIn('line 1 column 2', bad[1])
        with self.assertRaises(T.Bad) as e: T.write_index(d)
        for n in ('list', 'notes', 'old'): self.assertIn(n + '.json', str(e.exception))

    def test_raw_data_is_ignored(self):
        with open(os.path.join(build.HERE, '.gitignore'), encoding='utf8') as f: have = f.read().split('\n')
        for line in ('raw/', 'private/', 'tests/out/', '*.csv', '*.zip', '*.xlsx'): self.assertIn(line, have)


class Numbers(unittest.TestCase):
    def test_reading_numbers(self):
        for s, v in (('12', 12), (' 1,234 ', 1234), ('38,5', 38.5), ('-7', -7), ('\u22127', -7), ('.5', .5), ('1e2', 100)): self.assertEqual(number(s), v, s)
        for s in ('', '-', '.', 'NA', '<18', '3 or 4', 'nan', 'inf', None, '1,23,4', '1_000'): self.assertIsNone(number(s), s)

    def test_smoothing_has_no_direction(self):
        R = random.Random(1)
        for step in (-.8, 0, .5): y = [30 + step * i for i in range(12)]; self.assertTrue(all(abs(a - b) < 1e-9 for a, b in zip(cohort.smooth(y, [R.randint(20, 90) for _ in y]), y)), step)
        for _ in range(200):
            y = [R.uniform(0, 48) for _ in range(R.randint(1, 25))]; f = cohort.smooth(y, [R.uniform(.5, 9) for _ in y])
            for i, v in enumerate(f): near = y[max(0, i - 2):i + 3]; self.assertTrue(min(near) <= v <= max(near))
        self.assertGreater(cohort.smooth([0, 0, 9, 0, 0], [1, 1, 50, 1, 1])[1], cohort.smooth([0, 0, 9, 0, 0], [1] * 5)[1])                               # months with more people count more

    def test_quantiles(self): self.assertEqual([cohort.quantile([1, 2, 3, 4, 5], q) for q in (0, .25, .5, .9, 1)], [1, 2, 3, 4.6, 5])

    def test_nothing_outside_the_visits(self):
        got = cohort.monthly([(2.4, 40), (5.1, 36), (14.0, 20), (15.2, 18)], 6.0); self.assertEqual(sorted(got), [3, 4, 5, 14, 15])
        self.assertEqual(cohort.monthly([(0, 40), (12 - 1e-10, 28)], 12.0)[12], 28); self.assertEqual(cohort.monthly([(3, 40)], 6.0), {})                    # a last visit a hair before the month

    def test_a_person_may_get_better(self): self.assertEqual(cohort.monthly([(0, 30), (2, 34), (3, 33)], 6.0), {0: 30, 1: 32, 2: 34, 3: 33})

    def test_counts_are_blurred(self): self.assertEqual([cohort.down(n) for n in (0, 1, 19, 20, 27, 1234)], [0, '<20', '<20', 20, 20, 1230])


class Decline(unittest.TestCase):
    """The curve may only show a decline that the people really have."""
    def group(self, change, noise, people=600):
        R = random.Random(5); out = []
        for i in range(people): start, c = R.gauss(34, 3), change(i); out.append({'visits': [(m, start + c * m + R.gauss(0, noise)) for m in range(13)], 'died': None, 'groups': {'all'}})
        return cohort.curve(out)

    def test_stable_people_stay_level(self):
        for noise in (1, 2, 3): c = self.group(lambda i: 0, noise); self.assertLess(abs(c['curveSlope']), .05, noise); self.assertLess(abs(c['mid'][0] - 34), .6); self.assertLess(abs(c['mid'][-1] - 34), .6)

    def test_people_who_get_better_go_up(self): c = self.group(lambda i: .5, 1); self.assertAlmostEqual(c['curveSlope'], .5, delta=.05); self.assertAlmostEqual(c['slope'], .5, delta=.03)
    def test_a_mixed_group_goes_with_the_majority(self): self.assertGreater(self.group(lambda i: .5 if i % 5 < 3 else -.5, 1)['curveSlope'], .1)
    def test_people_who_decline_go_down(self): self.assertAlmostEqual(self.group(lambda i: -.8, 2)['curveSlope'], -.8, delta=.05)

    def test_the_followed_group_never_changes(self):
        """Someone who joins late, leaves early or stays away too long is not in it."""
        line = lambda months: {'visits': [(m, 40 - m) for m in months], 'died': None, 'groups': {'all'}}
        people = [line(range(13)) for _ in range(30)] + [line(range(4, 13)) for _ in range(30)] + [line(range(9)) for _ in range(30)] + [line([0, 1, 2, 11, 12, 13]) for _ in range(30)]
        c = cohort.curve(people, followed_to=12); self.assertEqual((c['used'], c['atRisk'], c['start']), (30, [30] * 13, 0)); self.assertGreater(len(set(cohort.curve(people)['atRisk'])), 1)


class People(Folder):
    def slope(self, t): m = t['series']['clinicalFunctionScore']['mid']; return (m[-1] - m[0]) * 48 / (len(m) - 1)

    def test_finds_the_slope_we_put_in(self):
        c = self.curves(self.make(people=600, extra=('messy', 'old', 'deaths')), zero='onset')
        for g, loss in fake.LOSS.items():
            self.assertAlmostEqual(c[g]['meta']['cohort']['medianSlopePerMonth'], -loss, delta=.05); self.assertAlmostEqual(self.slope(c[g]), -loss, delta=.06); t = c[g]['time']
            for i, v in enumerate(c[g]['series']['clinicalFunctionScore']['mid']): self.assertAlmostEqual(v * 48, 48 - loss * (t['start'] + i - fake.LAG), delta=.8)

    def test_first_visit_clock(self):
        c = self.curves(self.make()); self.assertEqual(c['limb']['time']['start'], 0); self.assertAlmostEqual(self.slope(c['limb']), -.8, delta=.06); self.assertIn('first visit', c['limb']['meta']['timeZero']); self.assertFalse(any('WARNING' in x for x in self.lines))

    def test_the_onset_clock_warns_when_it_flattens(self):
        """Everyone joins at a similar score: fast people early, slow people late. From the first symptom that looks like a slow disease."""
        raw = self.make(people=600, vary=.6, join=38); bad = self.curves(raw, zero='onset')['limb']['meta']; self.assertTrue(any('WARNING limb' in x and '--zero onset' in x for x in self.lines), self.lines)
        ok = self.curves(raw)['limb']['meta']; self.assertFalse(any('WARNING limb' in x for x in self.lines), self.lines); own, line = (lambda m: m['cohort']['medianSlopePerMonth']), (lambda m: m['cohort']['curveSlopePerMonth'])
        self.assertGreater(line(bad), own(bad) + .2); self.assertAlmostEqual(line(ok), own(ok), delta=proact.DISAGREE); self.assertTrue(any('Do not show this curve' in b for b in bad['biases'])); self.assertFalse(any('Do not show this curve' in b for b in ok['biases']))
        self.assertTrue(any('not the pace of any person' in b for b in bad['biases']))

    def test_following_needs_the_first_visit(self):
        with self.assertRaises(DataError) as e: self.curves(self.make(people=60), zero='onset', followed_to=12)
        self.assertIn('first visit', str(e.exception))

    def test_the_file_says_what_it_hides(self):
        for t in self.curves(self.make()).values(): b = ' '.join(t['meta']['biases']); self.assertIn('placebo and on trial drugs are pooled', b); self.assertIn('hides plateaus and improvement', b)

    def test_people_who_leave_do_not_bend_the_curve(self):
        """Fast decline leaves first. A pooled curve to the bitter end gets flatter; the fixed group and the early stop do not."""
        raw = self.make(people=800, vary=.6, leave=True); late = lambda t: (lambda m: (m[-1] - m[-5]) * 12)(t['series']['clinicalFunctionScore']['mid']); early = lambda t: (lambda m: (m[4] - m[0]) * 12)(t['series']['clinicalFunctionScore']['mid'])
        naive = self.curves(raw, zero='first-visit', keep=.03)['limb']; ours = self.curves(raw, zero='first-visit')['limb']; fixed = self.curves(raw, zero='first-visit', followed_to=12)['limb']
        self.assertGreater(late(naive), .8 * early(naive)); self.assertLess(len(ours['meta']['nAtRisk']), len(naive['meta']['nAtRisk'])); self.assertLess(late(ours), late(naive)); self.assertAlmostEqual(late(fixed), early(fixed), delta=.12)
        self.assertEqual(len(set(fixed['meta']['nAtRisk'])), 1); self.assertEqual(fixed['time']['count'], 13)

    def test_few_people_give_no_curve(self):
        self.assertEqual(self.curves(self.make(people=19)), {}); c = self.curves(self.make(people=60)); self.assertIn('all', c); self.assertNotIn('bulbar', c); self.assertTrue(any('bulbar: no curve' in x for x in self.lines))
        self.assertGreaterEqual(min(self.curves(self.make(people=60), minimum=1)['all']['meta']['nAtRisk']), 20)

    def test_scales_are_never_mixed(self):
        raw = self.make(extra=('old',)); new, old = proact.read(raw)[0], proact.read(raw, 'alsfrs')[0]; self.assertEqual((len(new), len(old)), (360, 40)); self.assertLessEqual(max(v for p in old for _, v in p['visits']), 40)

    def test_death_is_not_a_score(self):
        people, seen = proact.read(self.make(extra=('deaths',))); dead = [p for p in people if p['died'] is not None]; self.assertEqual(len(dead), 80)
        for p in dead: self.assertLessEqual(p['visits'][-1][0], p['died'] + .04); self.assertGreater(p['visits'][-1][1], 0)
        self.assertNotIn('visits dated after death (left out)', seen)

    def test_nothing_about_one_person_gets_out(self):
        raw = self.make(extra=('messy', 'old', 'deaths')); screen = io.StringIO()
        with contextlib.redirect_stdout(screen), contextlib.redirect_stderr(screen): made = self.curves(raw)
        everything = screen.getvalue() + '\n'.join(self.lines) + ''.join(T.encode(t).decode() for t in made.values()); self.assertNotIn('FAKE-', everything)
        for t in made.values(): self.assertTrue(all(n >= 20 and n % 10 == 0 for n in t['meta']['nAtRisk']))
        for line in self.lines[:-5]: n = line.rsplit(': ', 1)[1]; self.assertTrue(n == '<20' or int(n) % 10 == 0, line)

    def test_bad_input_stops_without_showing_values(self):
        def fails(change, name='PROACT_ALSFRS.csv', **k):
            raw = self.make(people=30); self.edit(raw, name, change)
            with self.assertRaises(DataError) as e: self.curves(raw, **k)
            self.assertNotIn('FAKE', str(e.exception)); return str(e.exception)
        enc = lambda s: s.encode('utf8')
        self.assertIn('ALSFRS_Delta', fails(lambda s: enc(s.replace('ALSFRS_Delta', 'When')))); self.assertIn('more than one', fails(lambda s: enc(s.replace('Q1_Speech', 'Subject ID')))); self.assertIn('empty', fails(lambda s: b''))
        self.assertIn('Onset_Delta', fails(lambda s: enc(s.replace(',-', ',')), 'PROACT_ALSHISTORY.csv')); self.assertIn('no total', fails(lambda s: enc(s.replace('ALSFRS_R_Total', 'x').replace('R_1_', 'y'))))
        raw = self.make(people=30); os.remove(os.path.join(raw, 'PROACT_ALSHISTORY.csv'))
        with self.assertRaises(DataError): self.curves(raw, zero='onset')
        self.assertTrue(self.curves(raw)); os.remove(os.path.join(raw, 'PROACT_ALSFRS.csv'))
        for d in (raw, os.path.join(self.dir, 'nowhere')):
            with self.assertRaises(DataError): self.curves(d)

    def test_other_ways_to_write_the_same_table(self):
        raw = self.make(people=80); want = self.curves(raw)['all']['series']
        for change in (lambda s: s.replace(',', ';').encode('utf-16'), lambda s: s.replace(',', '\t').replace('subject_id', 'SubjectID').replace('ALSFRS_Delta', 'alsfrs delta').encode('cp1252'), lambda s: ('\r\n' + s + '\r\n\r\n').encode('utf8')):
            raw = self.make(people=80); self.edit(raw, 'PROACT_ALSFRS.csv', change); self.assertEqual(self.curves(raw)['all']['series'], want)

    def test_column_table_is_complete(self):
        for f in COLUMNS.values():
            for ours, (names, needed, status, source) in f.items(): self.assertTrue(names and isinstance(needed, bool) and status and source.startswith('https://'), ours)


class Command(Folder):
    def call(self, *argv, shell=None):
        old = {k: os.environ.pop(k, None) for k in build.AI_SHELL}; out = io.StringIO()
        if shell: os.environ[shell] = '1'
        try:
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
                out.reconfigure = lambda **_: None
                try: code = build.main(list(argv))
                except SystemExit as e: code = e.code
        finally:
            for k, v in old.items(): os.environ.pop(k, None); os.environ.update({k: v} if v is not None else {})
        return code, out.getvalue()

    YES = ('--given-by', 'invented person, NCRI', '--given-on', '2027-01-01', '--reference', 'invented letter for this test')

    def test_an_ai_terminal_is_refused(self):
        raw = self.make(people=60)
        for k in build.AI_SHELL: self.assertIn('AI coding assistant', self.call('pro-act', '--raw', raw, '--out', os.path.join(self.dir, 'o'), '--downloaded', DAY, '--i-am-registered', shell=k)[0])
        self.assertIn('AI coding assistant', self.call('publish', 'any-curve', *self.YES, '--out', self.dir, shell=k)[0])
        self.assertFalse(os.path.exists(os.path.join(self.dir, 'o')))

    def test_only_a_registered_person(self): self.assertIn('--i-am-registered', self.call('pro-act', '--raw', self.make(people=60), '--downloaded', DAY)[0])

    def test_private_until_permission(self):
        raw, out, shared = self.make(), os.path.join(self.dir, 'o'), os.path.join(self.dir, 'shared'); code, text = self.call('pro-act', '--raw', raw, '--out', out, '--downloaded', DAY, '--i-am-registered'); self.assertEqual(code, 0, text)
        self.assertNotIn('FAKE-', text); i = 'pro-act-alsfrs-r-all-from-first-visit'; self.assertTrue(T.read(os.path.join(out, i + '.json'))['meta']['licenceNote'].startswith('PRIVATE')); keep, build.SHARED = build.SHARED, shared
        try:
            for k in range(0, 6, 2): self.assertEqual(self.call('publish', i, *self.YES[:k], *self.YES[k + 2:], '--out', out)[0], 2)                      # all three are needed
            self.assertEqual(self.call('publish', i, '--given-by', '..', *self.YES[2:], '--out', out)[0], 2)
            for answer in ('no', '', EOFError()):
                with mock.patch('builtins.input', side_effect=[answer]): self.assertEqual(self.call('publish', i, *self.YES, '--out', out)[0], 'Nothing was published.')
            self.assertFalse(os.path.exists(shared))
            with mock.patch('builtins.input', return_value='yes'): code, text = self.call('publish', i, *self.YES, '--out', out)
            self.assertEqual(code, 0, text); self.assertEqual([r['id'] for r in T.listing(shared)['trajectories']], [i])
            for word in self.YES[1::2]: self.assertIn(word, text); self.assertIn(word, T.read(os.path.join(shared, i + '.json'))['meta']['licenceNote'])
        finally: build.SHARED = keep

    def test_a_surprise_error_hides_its_text(self):
        keep = proact.read
        def boom(*_): raise ValueError('FAKE-00001 scored 12')
        proact.read = boom
        try: code, text = self.call('pro-act', '--raw', self.make(people=30), '--downloaded', DAY, '--i-am-registered')
        finally: proact.read = keep
        self.assertIn('unexpected ValueError', code); self.assertNotIn('FAKE', code + text)

    def test_the_other_sources_say_no(self):
        for m in (answerals, ampals):
            with self.assertRaises(answerals.NotReady): m.build('anything')
        self.assertEqual(self.call('answer-als')[0], 2)


class Models(unittest.TestCase):
    def test_every_number_has_a_unit_and_a_status(self):
        for m in build.MODELS:
            for k, (value, unit, _, source, status) in m.PARAMS.items():
                self.assertTrue(isinstance(unit, str), k); self.assertIn(status, ('verified', 'abstract-only', 'derived', 'assumption'), k); self.assertEqual(source is None, status == 'assumption', k)
                if source: self.assertTrue(source.startswith('https://'), k)

    def test_pulse_runs_at_a_human_like_speed(self):
        v = conduction.run(21); t = conduction.arrivals(v); self.assertTrue(all(b > a for a, b in zip(t, t[1:]))); s = conduction.speed(t, 4, 16); self.assertTrue(40 < s < 72, s)
        self.assertAlmostEqual(conduction.speed(t, 4, 10), conduction.speed(t, 10, 16), delta=.5); self.assertLess(abs(v[20][5] + 80), .1)                     # steady speed; the far node waits at rest
        half = conduction.arrivals(conduction.run(21, dt=.00125)); self.assertLess(abs(conduction.speed(half, 4, 16) / s - 1), .03)                              # a finer step changes little

    def test_the_files_hold_no_end_effects(self):
        """At the kick and at the sealed tip the model pulse is taller and faster. Those nodes are computed and left out."""
        raw = [max(r) for r in conduction.run(16)]; self.assertGreater(raw[-1] - raw[8], 5); self.assertGreater(raw[0] - raw[8], 5); whole, cut = (t['signals'] for t in conduction.build(DAY))
        for s, n in ((whole, 21), (cut, 9)):
            v, t = s['nodePotential']['values'], s['arrivalTime']['values']; self.assertEqual((len(v), len(t)), (n, n)); top = [max(r) for r in v]; self.assertLess(max(top) - min(top), .5)
            hops = [conduction.speed(t, i, i + 1) for i in range(n - 1)]; self.assertLess(max(hops) / min(hops), 1.05)
        self.assertLess(max(abs(a - b) for a, b in zip(whole['arrivalTime']['values'], cut['arrivalTime']['values'])), .002)                                   # what is left of the axon runs at the normal speed

    def test_channel_rates_match_the_published_file(self):
        """Values worked out separately from the equations in AXNODE.mod (ModelDB 3810), at -60 mV: m, h, p, s, each opening and closing, per ms."""
        for got, want in zip(conduction.rates(-60), RATES): self.assertTrue(all(abs(a / b - 1) < 1e-6 for a, b in zip(got, want)), (got, want))

    def test_contact(self):
        self.assertGreater(junction.answer_chance(1), .999); c = [junction.answer_chance(i / 50) for i in range(51)]; self.assertEqual(c, sorted(c)); self.assertEqual(c[0], 0); self.assertGreater(c[35], .95); self.assertLess(c[15], .5)
        for s in (1, .45): self.assertAlmostEqual(max(junction.one_pulse(s)[2]), 40.2 * s, places=6)
        for i in range(51): lo, hi = junction.answer_band(i / 50); self.assertTrue(lo <= c[i] <= hi)

    def test_muscle_keeps_the_facts(self):
        for k in ('kSlow', 'kMiddle', 'kFast'):
            rows = motor_unit.run(motor_unit.P[k]); f = motor_unit.fields(rows); self.assertEqual([f[n][0] for n in f], [1, 1, 1, 0, 1, 1])
            for N, I, F, vi, vf, vt in rows: self.assertTrue(N - 1e-9 <= I <= 1 and -1e-9 <= F <= 1 - I + 1e-6 and vi <= I + 1e-9 and vf <= F + 1e-9 and vt <= 1 - I - F + 1e-6)
            for n in ('lowerMotorNeuronHealth', 'nmjInnervation', 'muscleFiberVolume', 'clinicalFunctionScore'): self.assertTrue(all(a >= b - 1e-9 for a, b in zip(f[n], f[n][1:])), n)
            at = lambda n, q=.5: motor_unit.months_to(f[n], q)
            self.assertLess(at('lowerMotorNeuronHealth'), at('clinicalFunctionScore')); self.assertLess(at('clinicalFunctionScore'), at('muscleFiberVolume')); self.assertGreater(max(f['collateralReinnervation']), .25)
        P = motor_unit.P
        for k in ('kSlow', 'kMiddle', 'kFast'): f = motor_unit.fields(motor_unit.run(P[k])); lag = motor_unit.months_to(f['clinicalFunctionScore'], .5) - motor_unit.months_to(f['lowerMotorNeuronHealth'], .5); self.assertAlmostEqual(lag / (log(P['g']) / P[k]), 1, delta=.03)      # the gap is our choice, as the files say

    def test_step_is_small_enough(self):
        a = motor_unit.fields(motor_unit.run(.05)); keep, motor_unit.P['dt'] = motor_unit.P['dt'], .01
        try: b = motor_unit.fields(motor_unit.run(.05))
        finally: motor_unit.P['dt'] = keep
        self.assertLess(max(abs(x - y) for n in a for x, y in zip(a[n], b[n])), 1e-4)


if __name__ == '__main__': unittest.main()
