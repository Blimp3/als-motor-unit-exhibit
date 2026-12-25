"""One hand muscle over years: neurons go, neighbours take over their fibres, and only later the muscle gets thin (months).

  N   share of motor units still working              dN/dt = -k N
  I   share of fibres with a working nerve             dI/dt = -k I + R
  R   rescue by neighbours                             R = r (1 - I) max(0, 1 - I / (g N))      a neighbour can carry at most g times its own fibres
  F   silent fibres, still full size                   dF/dt = k I - F / d - (their part of R)
  the rest are silent and thinning, towards the size a, with time constant s
  volumes: each group carries its own summed fibre size. A rescued fibre brings its present size along and grows back with time constant b.

It shows the two delays that the film is about: strength falls later than the number of units, and a fibre without a nerve first stays full
size. It is our own illustration, guided by published ranges. It is not fitted to anyone and it does not predict anything.

How long strength holds follows from our choices. Units and strength pass one half about ln(g) / k months apart, so g and k set that delay.
The rescue speed r, an assumption, sets how early strength starts to fall. In the fast curve rescue cannot keep up and it falls almost at once.
"""
from math import log
from lib.ode import rk4
from lib.trajectory import SCHEMA_ID, band, signal, sha

V, A, B, D = 'verified', 'assumption', 'abstract-only', 'derived'
HANSEN, SLEUTJES = 'https://pmc.ncbi.nlm.nih.gov/articles/PMC493153/', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13351403/'
PARAMS = {
    'kSlow': (0.032, '1/month', 'loss of units; motor unit index fell 3.2% per month in 51 people with ALS', 'https://pubmed.ncbi.nlm.nih.gov/25935892/', B),
    'kMiddle': (0.05, '1/month', 'loss of units; index fell 5.0% per month in still strong muscles of 49 people with ALS', 'https://pubmed.ncbi.nlm.nih.gov/28043769/', B),
    'kFast': (0.116, '1/month', 'loss of units; ln 2 / 6, from units halving in 6 months early on, 123 people with ALS', 'https://pubmed.ncbi.nlm.nih.gov/1870632/', D),
    'g': (2.0, 'times', 'largest unit after rescue; full cover was reported for up to half of the neurons lost, 32 people', HANSEN, D),
    'gLow': (1.5, 'times', 'for the band', None, A),
    'gHigh': (3.0, 'times', 'for the band; rats reach about 5 (pubmed 20519315, abstract only)', None, A),
    'r': (2.0, '1/month', 'speed of rescue; in rats most is done within about a month (pubmed 14556287, abstract only). No human time was found', None, A),
    'rLow': (1.0, '1/month', 'for the band', None, A),
    'd': (1.0, 'month', 'how long a silent fibre stays full size', None, A),
    's': (6.0, 'months', 'speed of thinning; no human curve was found', None, A),
    'a': (0.25, 'share', 'size a silent fibre thins to; people keep such fibres for years (pubmed 28403681, abstract only), this size is ours', None, A),
    'b': (3.0, 'months', 'a rescued fibre grows back', None, A),
    'unitsInMuscle': (100, 'units', 'about 100 in a human hand muscle', 'https://pubmed.ncbi.nlm.nih.gov/8248295/', B),
    'span': (72.0, 'months', 'length of the run', None, A),
    'dt': (0.02, 'months', 'time step', None, A),
}
P = {k: v[0] for k, v in PARAMS.items()}
STEP = 0.5


def run(k, g=None, r=None):
    """Rows of [N, I, F, volume with nerve, volume silent and full, volume silent and thinning], one each half month."""
    g, r = g or P['g'], r or P['r']; d, s, a, b = P['d'], P['s'], P['a'], P['b']
    def f(_, y):
        N, I, F, vi, vf, vt = y; silent = max(1e-12, 1 - I); T = max(0.0, silent - F); R = r * silent * max(0.0, 1 - I / max(1e-12, g * N)); part = R / silent
        return [-k * N, -k * I + R, k * I - F / d - part * F, -k * vi + part * (vf + vt) + (I - vi) / b, k * vi - vf / d - part * vf, vf / d - part * vt - (vt - a * T) / s]
    return rk4(f, [1.0, 1.0, 0.0, 1.0, 0.0, 0.0], 0.0, P['dt'], round(P['span'] / P['dt']), round(STEP / P['dt']))


def fields(rows):
    """The model's own numbers as biology fields. Strength = fibres that have a nerve, by size; it stands in for what this hand can do."""
    N = [y[0] for y in rows]; I = [y[1] for y in rows]
    return {'lowerMotorNeuronHealth': N, 'axonIntegrity': N, 'nmjInnervation': I, 'collateralReinnervation': [max(0.0, i - n) for i, n in zip(I, N)],
            'muscleFiberVolume': [y[3] + y[4] + y[5] for y in rows], 'clinicalFunctionScore': [y[3] for y in rows]}


def months_to(values, level):
    """First time a falling curve passes `level`, or None."""
    k = next((i for i in range(1, len(values)) if values[i] <= level), None)
    return None if k is None else (k - 1 + (values[k - 1] - level) / (values[k - 1] - values[k])) * STEP


VERSION = '1'


def build(accessed):
    params = {k: v[:2] for k, v in PARAMS.items()}; out = []
    for id_, title, key in (('motor-unit-slow', 'A hand muscle, slow loss', 'kSlow'), ('motor-unit-middle', 'A hand muscle, middle loss', 'kMiddle'), ('motor-unit-fast', 'A hand muscle, fast loss', 'kFast')):
        k = P[key]; rows = run(k); mid = fields(rows); many = [fields(run(k, g, r)) for g in (P['gLow'], P['g'], P['gHigh']) for r in (P['rLow'], P['r'])]
        series = {n: band(mid[n], [min(m[n][i] for m in many) for i in range(len(rows))], [max(m[n][i] for m in many) for i in range(len(rows))]) for n in mid}
        for n in ('lowerMotorNeuronHealth', 'axonIntegrity'): series[n] = band(mid[n])                    # one curve only: the band changes rescue, not loss
        half, late, first = months_to(mid['lowerMotorNeuronHealth'], .5), months_to(mid['clinicalFunctionScore'], .5), months_to(mid['clinicalFunctionScore'], .9)
        i = int(half / STEP); left = mid['clinicalFunctionScore'][i] + (half / STEP - i) * (mid['clinicalFunctionScore'][i + 1] - mid['clinicalFunctionScore'][i]); axis = ('time', 'months', 0, STEP, len(rows))
        out.append({
            'schema': SCHEMA_ID, 'id': id_, 'title': title,
            'meta': {
                'kind': 'ode', 'source': 'Own illustrative model; loss rates and limits guided by published studies of people with ALS', 'sourceUrl': PARAMS[key][3], 'accessed': accessed,
                'timeUnit': 'months', 'timeZero': 'the first unit is lost; this is before anyone notices weakness', 'n': None, 'nAtRisk': None,
                'biases': ['Not fitted to people and not tested against strength measurements. Do not read a date, a stage or an outlook from it.',
                           'Most guiding numbers were read in abstracts only. The times for thinning and regrowth are assumptions: no human curve was found.',
                           'Loss runs at one steady rate and hits units at random. In people it starts in one place, changes speed, and tends to take large fast units first.',
                           'A unit counts as lost when its axon or its cell body fails. The model cannot tell these apart, so both fields carry the same curve.',
                           'The function field is the strength of one hand. It is not a clinical score, and it is not about the whole person.',
                           f'Half of the units are gone at {half:.1f} months and half of the strength at {late:.1f}, {late - half:.1f} months later. This gap is set by our choice of the limit g and the loss rate k (about ln(g) / k), so it cannot test the model.',
                           'For comparison: fine motor function was on average 13.1 months behind unit number (95% confidence interval 7.0 to 20.8) in 45 people with ALS and 11 with progressive muscular atrophy. The number of units at the start was assumed there, not measured. A second way to calculate it gave 11.5 months (8.2 to 15.2) (doi 10.1016/j.cnp.2026.06.012).',
                           f'Strength is down to 90% after {first:.1f} months, and to {100 * left:.0f}% when half of the units are gone. ' + ('It starts to fall within the first months, because rescue cannot keep up with this loss. ' if first < 6 else '') + 'The study behind the limit g reports full cover for the loss of up to half of the units (doi 10.1136/jnnp.41.9.773, abstract only). We stay below that because of the rescue speed r, which is an assumption.'],
                'method': 'Six equations by Runge-Kutta. The band is the lowest and highest of 6 runs over the rescue limits (1.5, 2 and 3 times) and speeds (1 and 2 per month). It is not a confidence interval and it does not cover the difference between people.',
                'generator': {'script': 'data/models/motor_unit.py', 'version': VERSION, 'paramsSha256': sha(params)},
                'licenceNote': 'Computed by this project. Published measurements are facts and are cited.', 'label': 'Computer model of one hand muscle, not a person'},
            'time': {'start': 0, 'step': STEP, 'count': len(rows)}, 'series': series,
            'signals': {
                'workingUnits': signal('Working motor units in the muscle', 'units', axis, [P['unitsInMuscle'] * y[0] for y in rows], digits=1),
                'unitSize': signal('Fibres per surviving neuron', 'times normal', axis, [y[1] / y[0] for y in rows]),
                'silentFibres': signal('Fibres without a nerve', 'share', axis, [1 - y[1] for y in rows]),
                'silentFibreSize': signal('Average size of a fibre without a nerve', 'share of normal', axis, [1.0 if 1 - y[1] < 1e-9 else (y[4] + y[5]) / (1 - y[1]) for y in rows])}})
    return out
