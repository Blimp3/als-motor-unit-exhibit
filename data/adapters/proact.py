"""PRO-ACT tables in, a few group curves out. Runs offline, on the computer of the person who registered.

Nothing about a single person leaves this file: no row, no id, no curve, no exact count, no value in an error message.
The choices below are ours unless a source is named. data/README.md explains them in plain words.
"""
import os
from adapters import cohort
from adapters.columns import COLUMNS, FILES
from adapters.table import DataError, find, number, rows, text
from lib.trajectory import MIN_CELL, ROUND_TO, SCHEMA_ID, band, rnd, sha, signal

VERSION = '2'
SCALES = {'alsfrs-r': dict(top=48, total='total_r', own=('r1', 'r2', 'r3'), name='ALSFRS-R'), 'alsfrs': dict(top=40, total='total_old', own=('q10',), name='ALSFRS (older 40-point scale)')}
SHARED = ('q1', 'q2', 'q3', 'q4', 'q5', 'q6', 'q7', 'q8', 'q9')
PACE = (0.29, 1.03)          # points lost per month before the first visit: quarter cut-offs of 1,056 people in Portugal (doi 10.1080/21678421.2024.2407412, abstract only; there up to diagnosis)
DAYS = (-365, 5500)          # a visit outside this range of days from screening is taken as a typing error
DISAGREE = 0.1               # points a month: from here on, a curve and the people in it tell two different stories (our choice)


class Tally(dict):
    """How often each problem was met. Counts of rows and people, never which ones."""
    def add(self, k, n=1): self[k] = self.get(k, 0) + n


def score(row, scale, seen):
    """One total from one row, or None. Never turns one scale into the other."""
    s = SCALES[scale]; v = {k: number(row[k]) for k in row if k[0] in 'qr' and k[1:2].isdigit()}
    v = {k: x if x is None or 0 <= x <= 4 else None for k, x in v.items()}; a, b = v.get('q5a'), v.get('q5b')
    v['q5'] = a if b is None else b if a is None or a == b else None                                        # filled in twice with two answers: unclear, so missing
    items = [v.get(k) for k in SHARED + s['own']]; own = [v.get(k) for k in s['own']]; stated = number(row.get(s['total'], ''))
    if stated is not None and not 0 <= stated <= s['top']: seen.add('rows with a total outside the scale'); stated = None
    if stated is None and all(x is None for x in own): seen.add('rows without a score on this scale'); return None
    if all(x is not None for x in items):
        if stated is not None and abs(sum(items) - stated) > .5: seen.add('rows where the total was not the sum of its items (sum used)')
        return sum(items)
    if all(x is None for x in items): return stated
    seen.add('rows with some items missing (left out)'); return None


def site_of(values):
    """limb, bulbar or other. Two answers, or both at once, is other."""
    limb = any('limb' in x for x in values); bulbar = any('bulbar' in x for x in values)
    return 'limb' if limb and not bulbar else 'bulbar' if bulbar and not limb else 'other'


def read(folder, scale='alsfrs-r', zero='first-visit'):
    """Everyone's visits on one scale and one clock. Returns (people, problems met, clock used)."""
    if not os.path.isdir(folder): raise DataError('the folder with the PRO-ACT files was not found')
    paths = {}
    for k, (names, needed) in FILES.items():
        paths[k] = find(folder, names)
        if needed and not paths[k]: raise DataError(f'{names[0]} was not found. If the download is a .zip, unpack it first')
    seen, visits, onset, diagnosis, site, dead = Tally(), {}, {}, {}, {}, {}
    have, it = rows(paths['scores'], COLUMNS['scores'])
    if SCALES[scale]['total'] not in have and not set(SCALES[scale]['own']) <= have: raise DataError(f'{os.path.basename(paths["scores"])}: no total and no items for {SCALES[scale]["name"]}')
    for r in it:
        who, day, value = text(r['person']), number(r['day']), score(r, scale, seen)
        if not who: seen.add('rows without a person'); continue
        visits.setdefault(who, [])
        if value is None: continue
        if day is None or not DAYS[0] <= day <= DAYS[1]: seen.add('rows without a usable day'); continue
        visits[who].append((day, value))
    if paths['history']:
        for r in rows(paths['history'], COLUMNS['history'])[1]:
            who = text(r['person'])
            for k, d in (('onset', onset), ('diagnosis', diagnosis)):
                n = number(r.get(k, ''))
                if n is not None: d.setdefault(who, set()).add(n)
            s = text(r.get('site', '')).lower(); yes = lambda k: text(r.get(k, '')).lower() in ('1', '1.0', 'yes', 'y', 'true', 'x')
            for x in (s, 'bulbar' if yes('site_bulbar') else '', 'limb' if yes('site_limb') else ''):
                if x: site.setdefault(who, set()).add(x)
        all_ = [x for v in onset.values() for x in v]
        if all_ and sum(x > 0 for x in all_) > len(all_) / 2: raise DataError(f'{os.path.basename(paths["history"])}: most onset days lie after screening. They should be negative; check what Onset_Delta means in this release')
    elif zero == 'onset': raise DataError(f'{FILES["history"][0][0]} was not found, so time cannot start at onset. Add the file, or choose --zero first-visit')
    if paths['deaths']:
        for r in rows(paths['deaths'], COLUMNS['deaths'])[1]:
            if text(r['died']).lower() in ('yes', 'y', '1', 'true'): dead.setdefault(text(r['person']), set()).update({number(r['day'])} - {None})
    people = []; seen['people in the score file'] = len(visits)
    for who in sorted(visits):
        v = visits[who]
        if not v: seen.add('people without a score on this scale'); continue
        start = None; o = onset.get(who, set())
        if not o: seen.add('people without an onset day')
        elif max(o) - min(o) > 31: seen.add('people with onset days that disagree by more than a month')
        elif min(o) > 0 or (diagnosis.get(who) and min(o) > max(diagnosis[who])): seen.add('people whose onset lies after screening or diagnosis')
        else: start = min(o)
        if zero == 'onset' and start is None: continue
        days = dead.get(who); end = None
        if days is not None:
            if not days: seen.add('deaths without a day')
            else:
                end = min(days)
                if len(days) > 1: seen.add('people with more than one day of death (earliest used)')
        late = sum(d > end for d, _ in v) if end is not None else 0
        if late: seen.add('visits dated after death (left out)', late); v = [x for x in v if x[0] <= end]
        if start is not None and zero == 'onset':
            early = sum(d < start for d, _ in v)
            if early: seen.add('visits dated before onset (left out)', early); v = [x for x in v if x[0] >= start]
        if not v: continue
        first = min(d for d, _ in v); base = start if zero == 'onset' else first
        clean, clash = cohort.one_per_day([((d - base) / cohort.MONTH, x) for d, x in v])
        if clash: seen.add('days with two different scores (middle used)', clash)
        groups = {'all', site_of(site.get(who, set()))}
        if start is not None and scale == 'alsfrs-r' and first - start >= cohort.MONTH:
            lost = (SCALES[scale]['top'] - clean[0][1]) / ((first - start) / cohort.MONTH); groups.add('slow' if lost < PACE[0] else 'fast' if lost > PACE[1] else 'middle')
        people.append({'visits': clean, 'died': None if end is None else (end - base) / cohort.MONTH, 'groups': groups})
    return people, seen


GROUPS = {'all': 'everyone', 'limb': 'onset in an arm or leg', 'bulbar': 'onset in speech or swallowing', 'slow': 'slow before the first visit', 'fast': 'fast before the first visit'}


def build(folder, downloaded, scale='alsfrs-r', zero='first-visit', keep=0.5, followed_to=None, minimum=MIN_CELL, kind='cohort'):
    """Returns (trajectories, lines for the screen). Both hold group results only."""
    if followed_to is not None and zero == 'onset': raise DataError('--followed-to needs the clock of the first visit. Counted from the first symptom, people still join along the way, so the group would not stay the same')
    fake = kind == 'synthetic-test'; S = SCALES[scale]; people, seen = read(folder, scale, zero); out, lines = [], [f'{k}: {cohort.down(n)}' for k, n in seen.items()]
    lines.append(f'people on this scale and this clock: {cohort.down(len(people))}')
    settings = {'scale': scale, 'zero': zero, 'keep': keep, 'followedTo': followed_to, 'minimum': max(minimum, MIN_CELL), 'maxGapMonths': 6.0, 'smoothMonths': cohort.SMOOTH, 'paceCuts': list(PACE)}
    for g, words in GROUPS.items():
        members = [p for p in people if g in p['groups']]; c = cohort.curve(members, settings['minimum'], keep, settings['maxGapMonths'], followed_to)
        if c is None: lines.append(f'{g}: no curve, too few people'); continue
        n = [cohort.down(x) for x in c['atRisk']]; used = cohort.down(c['used']); share = lambda a: [x / S['top'] for x in a]; axis = ('time', 'months', c['start'], 1, len(n))
        rate, line = (None if x is None else rnd(x, 2) for x in (c['slope'], c['curveSlope'])); apart = rate is not None and abs(c['slope'] - c['curveSlope']) > DISAGREE; clock = 'first symptom, as reported' if zero == 'onset' else 'first visit with a score'
        biases = ['People in clinical trials are younger than people with ALS in general, are chosen by strict rules, and are mostly White. In one check, trial rules shut out 59.8% of a clinic population (doi 10.1212/WNL.0000000000006855).',
                  'People on placebo and on trial drugs are pooled.',
                  'A group line hides plateaus and improvement. In PRO-ACT, 25% of 3,132 people did not decline over 6 months, and 14% of 1,343 had a stretch of 180 days in which the score rose (doi 10.1212/WNL.0000000000002251, abstract only).',
                  'People with fast disease leave or die sooner, so a pooled curve can flatten for the wrong reason (doi 10.3109/21678421.2016.1140786, abstract only). ' + ('These are the same people from start to end, but only those who stayed. People with faster disease are missing.' if followed_to is not None else f'The curve stops where fewer than {round(keep * 100)}% of the largest number seen were left.'),
                  'Death is not drawn as zero and no value is carried on after the last visit. The curve is about people who are alive and still seen.',
                  'The score adds different abilities. Equal steps are not equal losses, and it is not a percentage of strength or of neurons (doi 10.1080/21678421.2024.2322539).']
        if zero == 'onset': biases += ['People join at different months, so each month holds different people. The slope of this curve is not the pace of any person.', 'The day of onset is remembered, not measured. Those who died before they could join are missing from the start of the curve.']
        if apart: biases.append(f'This curve changes by {line} points a month, the people in it by {rate} (middle of their own slopes). The difference comes from who is seen when. Do not show this curve as change over time.')
        if g in ('slow', 'fast'): biases.append(f'Split by points lost per month between onset and first visit (below {PACE[0]} or above {PACE[1]}). ' + ('That stretch is part of this curve, so the two groups differ by design at the start.' if zero == 'onset' else 'That stretch lies before this curve starts.'))
        out.append({
            'schema': SCHEMA_ID, 'id': '-'.join((['fake'] if fake else ['pro-act']) + [scale, g, 'from', zero] + ([f'seen-{followed_to}m'] if followed_to is not None else [])),
            'title': ('Invented test people' if fake else 'PRO-ACT') + f': {S["name"]}, {words}',
            'meta': {
                'kind': kind, 'source': 'Invented numbers from data/tests/fake.py' if fake else 'PRO-ACT (Pooled Resource Open-Access ALS Clinical Trials), read by its registered user', 'sourceUrl': None if fake else 'https://ncri1.partners.org/ProACT',
                'accessed': downloaded, 'timeUnit': 'months', 'timeZero': clock, 'n': used, 'nAtRisk': n, 'biases': biases,
                'method': f'{S["name"]} total divided by {S["top"]}. One value per person per day; straight lines between each person\'s own visits, read once a month between first and last visit and never across a gap over 6 months; median and quartiles of the people seen that month; each month then smoothed by a straight-line fit over {cohort.SMOOTH} months to each side, weighted by their number. No step forces a line to fall.',
                'generator': {'script': 'data/adapters/proact.py', 'version': VERSION, 'paramsSha256': sha(settings)},
                'licenceNote': 'Invented. Free to use for tests, never for the film.' if fake else 'PRIVATE. The PRO-ACT terms do not say whether a curve like this may be published. Ask NCRI in writing first (data/README.md).',
                'label': 'SYNTHETIC TEST, not real people' if fake else 'People with ALS in clinical trials: median and middle half',
                'cohort': {'group': g, 'scale': S['name'], 'minimumCell': settings['minimum'], 'countsRoundedTo': ROUND_TO, 'peopleRead': cohort.down(seen['people in the score file']), 'peopleInGroup': cohort.down(len(members)),
                           'deathsKnown': cohort.down(c['deaths']), 'medianSlopePerMonth': rate, 'curveSlopePerMonth': line, 'largestSmoothing': round(c['smoothing'] / S['top'], 3), 'settings': settings}},
            'time': {'start': c['start'], 'step': 1, 'count': len(n)},
            'series': {'clinicalFunctionScore': band(share(c['mid']), share(c['lo']), share(c['hi']))},
            'signals': {'score': signal(f'{S["name"]} total', 'points', axis, [c['mid'], c['lo'], c['hi']], ['median', 'lower quartile', 'upper quartile'], 1),
                        'shareSeen': signal('People seen this month, as a share of the group', 'share', axis, [min(1.0, x / used) for x in n], digits=2)}})
        lines.append(f'{g}: months {c["start"]} to {c["start"] + len(n) - 1}, {used} people, {min(n)} to {max(n)} seen at one time; points a month: curve {line}, the people in it {"unknown (too few with three visits)" if rate is None else rate}')
        if apart: lines.append(f'WARNING {g}: the curve and the people in it disagree by more than {DISAGREE} points a month. Do not show it as change over time' + ('. Leave out --zero onset' if zero == 'onset' else '. Try --followed-to 12, or a higher --keep'))
        if not fake and g == 'all' and rate is not None and not -2 <= rate <= -0.3: lines.append('CHECK THE INPUT: published averages in trials are near -1.0 points a month')
    return out, lines
