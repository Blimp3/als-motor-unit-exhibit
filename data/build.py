#!/usr/bin/env python3
"""Biology data for the film. Python standard library only, always offline.

  python data/build.py models                 make the model curves and the index again (data/trajectories)
  python data/build.py check                  are the files on disk exactly what the code makes? do all follow the schema?
  python data/build.py params                 print every model number with unit, source and status
  python data/build.py test                   run the tests (invented people only)
  python data/build.py fake                   write invented test curves to data/tests/out, never listed
  python data/build.py pro-act --raw FOLDER --downloaded 2027-01-15 --i-am-registered
                                              group curves from your own PRO-ACT download, into data/private. Read data/README.md first
  python data/build.py publish ID --given-by "name, NCRI" --given-on 2027-02-01 --reference "e-mail subject or letter number"
                                              copy one private curve to data/trajectories, after written permission. Asks before it does
  python data/build.py answer-als | amp-als   what these sources would need
"""
import argparse, os, shutil, sys, tempfile, traceback
sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from adapters import ampals, answerals, proact
from adapters.table import DataError
from lib import trajectory as T
from models import conduction, junction, motor_unit

ACCESSED = '2026-12-23'                       # the day the sources of the models were read. Fixed, so that the output never changes by itself
MODELS = (conduction, junction, motor_unit)
SHARED, PRIVATE, OUT = (os.path.join(HERE, *p) for p in (('trajectories',), ('private', 'trajectories'), ('tests', 'out')))
AI_SHELL = ('CLAUDECODE', 'GEMINI_CLI', 'CURSOR_AGENT', 'CODEX_SANDBOX')     # set by some coding assistants. Not a complete list


def models(folder):
    """Write all model curves and the index. Returns the ids."""
    ids = [t['id'] for m in MODELS for t in m.build(ACCESSED) if T.write(folder, t)]; T.write_index(folder); return ids


def table():
    """Every model number as a Markdown table."""
    out = ['# Model numbers', '', 'Made by `python data/build.py models`. Do not edit: change the table in the model file.', '',
           '**verified** = we opened the source and read the number. **abstract-only** = read in the abstract. **derived** = worked out from an abstract-only number, as described. **assumption** = our choice, no source.', '']
    for m in MODELS:
        out += [f'## {m.__name__.split(".")[-1]}', '', '| Name | Value | Unit | What | Source | Status |', '| --- | --- | --- | --- | --- | --- |']
        out += [f'| {k} | {", ".join(map(str, v[0])) if isinstance(v[0], list) else v[0]} | {v[1]} | {v[2]} | {v[3] or "none"} | {v[4]} |' for k, v in m.PARAMS.items()] + ['']
    return '\n'.join(out)


def content(path):
    """The bytes of a file. Windows line ends count as normal ones: git may change them on checkout, and the numbers stay the same."""
    if not os.path.isfile(path): return None
    with open(path, 'rb') as f: return f.read().replace(b'\r\n', b'\n')


def check():
    """Problems found: files that differ from what the code makes, and files that break the contract."""
    bad = []; tmp = tempfile.mkdtemp(prefix='soma-data-')
    try:
        ids = models(tmp)
        for i in ids:
            if content(os.path.join(tmp, i + '.json')) != content(os.path.join(SHARED, i + '.json')): bad.append(f'{i}.json is not what the code makes')
        rows, broken = T.scan(SHARED); bad += broken
        if not broken and T.encode(T.as_index(rows)) != content(os.path.join(SHARED, 'index.json')): bad.append('index.json does not match the folder')
        if content(os.path.join(HERE, 'models', 'PARAMETERS.md')) != table().encode('utf8'): bad.append('models/PARAMETERS.md is old')
    finally: shutil.rmtree(tmp, ignore_errors=True)
    return bad


def person_only():
    """For every command that opens PRO-ACT data or a curve made from it."""
    if any(os.environ.get(k) for k in AI_SHELL): sys.exit('Stopped. This terminal belongs to an AI coding assistant. PRO-ACT users agree not to let public AI tools touch the data.\nOpen a normal terminal yourself and run the same command there. Nothing was read.')


def pro_act(a):
    person_only()
    if not a.i_am_registered: sys.exit('Add --i-am-registered if you are the person who registered with PRO-ACT and accepted both agreements. Nothing was read.')
    try:
        made, lines = proact.build(a.raw, a.downloaded, a.scale, a.zero, a.keep, a.followed_to, a.minimum)
        for t in made: T.write(a.out, t)
        if made: T.write_index(a.out)
    except (DataError, T.Bad) as e: sys.exit(f'Stopped: {e}')
    except Exception as e:                     # an unplanned error could quote a value from the data, so only say where it happened
        f = traceback.extract_tb(e.__traceback__)[-1]; sys.exit(f'Stopped by an unexpected {type(e).__name__} in {os.path.basename(f.filename)}, line {f.lineno}. The details are hidden because they could hold data.')
    print('\n'.join(lines + [f'{len(made)} private curves in {a.out}. Do not share them yet: see data/README.md.'])); return 0


def publish(a):
    person_only(); src = os.path.join(a.out, a.id + '.json')
    if not os.path.isfile(src): sys.exit('No private curve has this id. Run pro-act first.')
    try: t = T.read(src); wrong = T.problems(t)
    except T.Bad as e: sys.exit(f'Stopped: {e}')
    if wrong: sys.exit(f'Stopped: {a.id}.json is not a valid curve: {wrong[0]}. Run pro-act again.')
    if t['meta']['kind'] != 'cohort': sys.exit('Only cohort curves can be published.')
    broken = T.scan(SHARED)[1]
    if broken: sys.exit('Stopped. First repair or remove these files in data/trajectories:\n' + '\n'.join(broken))
    print('\n'.join(['You are about to make this curve public:', f'  curve       {a.id}', f'  given by    {a.given_by}', f'  given on    {a.given_on}', f'  reference   {a.reference}', 'What the file says about its limits:'] + [f'  - {b}' for b in t['meta']['biases']]))
    try: answer = input('Do you have this permission in writing, for this curve? Type yes: ')
    except EOFError: answer = ''
    if answer.strip().lower() != 'yes': sys.exit('Nothing was published.')
    t['meta']['licenceNote'] = f'Group results only, published with written permission. Given by: {a.given_by}. Date: {a.given_on}. Reference: {a.reference}'; T.write(SHARED, t); T.write_index(SHARED)
    print(f'{a.id} is now in data/trajectories. Add the thanks that PRO-ACT asks for, word for word from its citation page.'); return 0


def fake(folder):
    """Invented people through the real pipeline. Kind synthetic-test, and no index in that folder."""
    from tests import fake as F
    tmp = tempfile.mkdtemp(prefix='soma-fake-')
    try: made, _ = proact.build(F.write(tmp, extra=('messy', 'old', 'deaths')), ACCESSED, kind='synthetic-test')
    finally: shutil.rmtree(tmp, ignore_errors=True)
    return [T.write(folder, t) for t in made]


def month_count(s):
    if not s.isdecimal() or not 3 <= int(s) <= 120: raise argparse.ArgumentTypeError('a whole number of months, 3 to 120')
    return int(s)


def words(s):
    if sum(c.isalnum() for c in s) < 3: raise argparse.ArgumentTypeError('fill this in: it goes into the public file')
    return ' '.join(s.split())


def date(s):
    import datetime
    try: datetime.date.fromisoformat(s)
    except ValueError: raise argparse.ArgumentTypeError('write the date as 2027-01-15') from None
    return s


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); sub = p.add_subparsers(dest='cmd', required=True)
    for c in ('models', 'check', 'params', 'test', 'fake', 'answer-als', 'amp-als'): sub.add_parser(c)
    q = sub.add_parser('pro-act'); q.add_argument('--raw', default=os.path.join(HERE, 'raw'), help='folder with the CSV files; best outside this project'); q.add_argument('--out', default=PRIVATE, help='where the private curves go; best outside this project too'); q.add_argument('--downloaded', required=True, type=date, help='day of the download')
    q.add_argument('--scale', choices=list(proact.SCALES), default='alsfrs-r'); q.add_argument('--zero', choices=['first-visit', 'onset'], default='first-visit', help='where month 0 is. onset mixes people who joined at different months'); q.add_argument('--i-am-registered', action='store_true')
    q.add_argument('--followed-to', type=month_count, help='the same people from start to end: only those still seen at this month. Needs the first-visit clock'); q.add_argument('--minimum', type=int, default=T.MIN_CELL, help='people per point, never below 20')
    q.add_argument('--keep', type=lambda s: min(1.0, max(.1, float(s))), default=.5, help='stop where fewer than this share of the largest number seen is left')
    q = sub.add_parser('publish'); q.add_argument('id'); q.add_argument('--given-by', required=True, type=words, help='who said yes'); q.add_argument('--given-on', required=True, type=date, help='day of the permission'); q.add_argument('--reference', required=True, type=words, help='the e-mail or letter'); q.add_argument('--out', default=PRIVATE, help='where the private curves are')
    a = p.parse_args(argv); sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    if a.cmd == 'models':
        try: ids = models(SHARED)
        except T.Bad as e: sys.exit(f'Stopped, the index was not written. These files do not belong in data/trajectories:\n{e}')
        with open(os.path.join(HERE, 'models', 'PARAMETERS.md'), 'w', encoding='utf8', newline='\n') as f: f.write(table())
        print(f'{len(ids)} model curves in data/trajectories: {", ".join(ids)}'); return 0
    if a.cmd == 'check': bad = check(); print('\n'.join(bad) or 'All files are what the code makes, and all follow the schema.'); return 1 if bad else 0
    if a.cmd == 'params': print(table()); return 0
    if a.cmd == 'fake': print('\n'.join(os.path.relpath(x, os.path.dirname(HERE)).replace(os.sep, '/') for x in fake(OUT))); return 0
    if a.cmd == 'pro-act': return pro_act(a)
    if a.cmd == 'publish': return publish(a)
    if a.cmd in ('answer-als', 'amp-als'):
        try: (answerals if a.cmd == 'answer-als' else ampals).build()
        except answerals.NotReady as e: print(e); return 2
    if a.cmd == 'test':
        import unittest
        return 0 if unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.discover(os.path.join(HERE, 'tests'), 'test_*.py', HERE)).wasSuccessful() else 1


if __name__ == '__main__': sys.exit(main())
