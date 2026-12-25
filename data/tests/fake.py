"""Invented people, with a decline we chose ourselves, so that the pipeline can be checked against a known answer.

Every id starts with FAKE. The tables are messy on purpose, in the ways the real ones are reported to be. Nothing here comes from, or
looks like, any real person: the numbers are a straight line plus noise from a fixed seed.
"""
import os, random

LOSS = {'limb': 0.80, 'bulbar': 1.20}          # true points lost per month
LAG = 4.0                                      # months at full score after onset
MONTH = 30.4375
HEAD = ['subject_id', 'Q1_Speech', 'Q2_Salivation', 'Q3_Swallowing', 'Q4_Handwriting', 'Q5a_Cutting_without_Gastrostomy', 'Q5b_Cutting_with_Gastrostomy', 'Q6_Dressing_and_Hygiene', 'Q7_Turning_in_Bed',
        'Q8_Walking', 'Q9_Climbing_Stairs', 'Q10_Respiratory', 'R_1_Dyspnea', 'R_2_Orthopnea', 'R_3_Respiratory_Insufficiency', 'ALSFRS_Delta', 'ALSFRS_Total', 'ALSFRS_R_Total']


def spread(total, n, top=4):
    """n whole item scores that add up to the total."""
    total = max(0, min(n * top, round(total))); return [total // n + (i < total % n) for i in range(n)]


def write(folder, people=400, seed=7, vary=0.0, leave=False, join=None, extra=()):
    """vary: spread of the true loss between people. leave: people who decline faster stop coming sooner. join: everyone's first visit comes when
    the score is near this value, so fast people join early and slow people late. extra: 'messy', 'old', 'deaths'."""
    R = random.Random(seed); os.makedirs(folder, exist_ok=True); scores, history, deaths = [HEAD], [['subject_id', 'Site_of_Onset', 'Onset_Delta', 'Diagnosis_Delta', 'Symptom']], [['subject_id', 'Subject_Died', 'Death_Days']]
    for i in range(people):
        who, site = f'FAKE-{i:05d}', 'bulbar' if i % 4 == 0 else 'limb'; loss = LOSS[site] * max(.15, 1 + vary * R.uniform(-1, 1)); onset = -round((R.uniform(6, 18) if join is None else LAG + (48 - R.gauss(join, 1)) / loss) * MONTH)
        history.append([who, 'Onset: Limb' if site == 'limb' and i % 3 else site.title(), onset, onset + 90, ''])
        months = 18 if not leave else max(4, min(18, 14 / loss)); day, died = 0, None
        if 'deaths' in extra and i % 5 == 0: died = round(R.uniform(6, 14) * MONTH); deaths.append([who, 'Yes', died])
        elif 'deaths' in extra: deaths.append([who, 'No', ''])
        while day <= months * MONTH and (died is None or day <= died):
            true = 48 - loss * max(0, (day - onset) / MONTH - LAG); total = max(0, min(48, true + R.gauss(0, 1)))
            it = spread(total, 12); old = 'old' in extra and i % 10 == 1; q, r = it[:9], it[9:]
            scores.append([who, *q[:4], q[4], '', *q[5:], 4 if old else '', *(['', '', ''] if old else r), day, sum(q) + 4 if old else '', '' if old else sum(it)])
            day += round(R.uniform(.7, 1.6) * MONTH)
    if 'messy' in extra:
        a = [r for r in scores[1:] if r[0].endswith('7')]
        scores += [list(a[0]), list(a[1])]                                                                # the same row again
        for r, (col, v) in zip(a[2:], [(17, '99'), (17, '-3'), (15, ''), (15, '<18'), (15, '99999'), (1, ''), (17, '5'), (8, 'see note'), (6, '1')] * 3): r2 = list(r); r2[col] = v; scores.append(r2)
        scores += [['', *[''] * 17], [a[5][0]], ['FAKE-99999', *[''] * 17]]                                # an empty row, a short row, a person without a score
        history += [[history[5][0], 'Limb and Bulbar', '', '', 'x'], [history[6][0], '', history[6][2] + 200, '', ''], ['FAKE-00008', 'Bulbar', 40, '', '']]
    for name, table in (('PROACT_ALSFRS.csv', scores), ('PROACT_ALSHISTORY.csv', history), ('PROACT_DEATHDATA.csv', deaths)):
        with open(os.path.join(folder, name), 'w', encoding='utf-8-sig', newline='') as f: f.write('\r\n'.join(','.join(map(str, r)) for r in table) + '\r\n')
    return folder
