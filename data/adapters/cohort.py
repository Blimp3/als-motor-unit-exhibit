"""From many people's visits to one honest curve. Knows nothing about any dataset.

A person here is {'visits': [(month, value), ...], 'died': month or None, 'groups': set}. No names, no ids.

The order of the steps matters:
  1. one value per person per day, then straight lines from visit to visit, read off once a month between the first and
     the last visit. Never before, never after, never across a gap that is too long;
  2. each month: median and quartiles over the people who were really seen then, and how many they were;
  3. keep only the stretch where enough people remain. After that the curve would describe who stayed, not how the disease goes;
  4. a light smoothing of the group line over its neighbouring months.
No step forces a line to fall. A line that may only fall turns the ordinary noise of a score into decline and wipes out real
improvement, so people who are stable or get better would be drawn as getting worse.
Death is not a score of zero and not a last value carried on. The curve speaks about people who are alive and still seen.
"""
from math import ceil, floor
from lib.trajectory import MIN_CELL, ROUND_TO

MONTH = 30.4375
SMOOTH = 2                   # months to each side that the smoothing of the group line looks at


def down(n):
    """A count that is safe to print. Zero is safe; one to nineteen is not."""
    return 0 if n == 0 else '<%d' % MIN_CELL if n < MIN_CELL else int(n // ROUND_TO * ROUND_TO)


def quantile(sorted_values, q):
    x = (len(sorted_values) - 1) * q; i = int(x); return sorted_values[i] if i + 1 >= len(sorted_values) else sorted_values[i] + (x - i) * (sorted_values[i + 1] - sorted_values[i])


def median(values): return quantile(sorted(values), .5)


def smooth(y, w, reach=SMOOTH):
    """Monthly values, each replaced by a straight-line fit through its neighbours. Near months and months with more people count more.
    It has no opinion about direction: a straight line up, down or flat comes out unchanged, and nothing leaves the range of the neighbours."""
    out = []
    for i in range(len(y)):
        near = range(max(0, i - reach), min(len(y), i + reach + 1)); k = [w[j] * (1 - abs(j - i) / (reach + 1)) for j in near]; s, x, z = sum(k), sum(a * (j - i) for a, j in zip(k, near)), sum(a * (j - i) ** 2 for a, j in zip(k, near))
        t, u = sum(a * y[j] for a, j in zip(k, near)), sum(a * (j - i) * y[j] for a, j in zip(k, near)); d = s * z - x * x; near = [y[j] for j in near]
        out.append(min(max(near), max(min(near), (z * t - x * u) / d if d > 0 else t / s)))
    return out


def one_per_day(visits):
    """Sort; several values on one day become their median. Returns the visits and on how many days the values disagreed."""
    days = {}
    for m, v in visits: days.setdefault(round(m * MONTH), []).append(v)
    return [(d / MONTH, median(v)) for d, v in sorted(days.items())], sum(max(v) - min(v) > 1e-9 for v in days.values())


def slope(visits):
    """Change per month by least squares, or None when there are fewer than 3 visits or less than 3 months."""
    if len(visits) < 3 or visits[-1][0] - visits[0][0] < 3: return None
    mx, my = sum(v[0] for v in visits) / len(visits), sum(v[1] for v in visits) / len(visits); return sum((x - mx) * (y - my) for x, y in visits) / sum((x - mx) ** 2 for x, _ in visits)


def monthly(visits, max_gap):
    """{month number: value} between this person's own first and last visit, on straight lines from visit to visit."""
    out, eps = {}, 1e-9
    for (a, p), (b, q) in zip(visits, visits[1:]):
        for m in range(ceil(a - eps), floor(b + eps) + 1):
            if b - a <= max_gap or min(abs(m - a), abs(m - b)) < eps: out[m] = p + (q - p) * min(1.0, max(0.0, (m - a) / (b - a)))      # a month with a visit always counts
    return out


def curve(people, minimum=MIN_CELL, keep=0.5, max_gap=6.0, followed_to=None):
    """One group's curve, or None when no stretch of at least three months has enough people.

    keep         stop where fewer than this share of the largest number seen is left
    followed_to  only people with a value in every month from 0 to this one, and nothing after it: the same people from start to end.
                 They are the ones who stayed. People with faster disease are missing.
    slope        median of the people's own changes per month, from their visits in the months drawn. curveSlope is the same for the curve.
                 When the two differ, the curve shows who came and went, not how people changed.
    """
    minimum = max(minimum, MIN_CELL); cells, members, all_months = {}, [], None if followed_to is None else range(followed_to + 1)
    for p in people:
        v = [(m, x) for m, x in p['visits'] if p.get('died') is None or m <= p['died'] + 1 / MONTH]; got = monthly(v, max_gap)
        if all_months is not None: got = {m: got[m] for m in all_months} if all(m in got for m in all_months) else {}
        if not got: continue
        members.append((v, p.get('died') is not None))
        for m, x in got.items(): cells.setdefault(m, []).append(x)
    if not cells: return None
    top = max(cells, key=lambda m: (len(cells[m]), -m)); need = max(minimum, keep * len(cells[top]))
    if len(cells[top]) < minimum: return None
    a = b = top
    while len(cells.get(a - 1, ())) >= need: a -= 1
    while len(cells.get(b + 1, ())) >= need: b += 1
    if b - a < 3: return None
    x = range(a, b + 1); n = [len(cells[m]) for m in x]; raw = {q: [quantile(sorted(cells[m]), q) for m in x] for q in (.25, .5, .75)}; fit = {q: smooth(raw[q], n) for q in raw}
    own = [s for s in (slope([z for z in v if a - 1 < z[0] < b + 1]) for v, _ in members) if s is not None]
    return {'start': a, 'mid': fit[.5], 'lo': [min(p, q) for p, q in zip(fit[.25], fit[.5])], 'hi': [max(p, q) for p, q in zip(fit[.75], fit[.5])], 'atRisk': n, 'used': len(members), 'deaths': sum(d for _, d in members),
            'slope': median(own) if len(own) >= minimum else None, 'curveSlope': slope(list(zip(x, fit[.5]))), 'smoothing': max(abs(p - q) for k in raw for p, q in zip(raw[k], fit[k]))}
