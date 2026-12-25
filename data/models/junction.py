"""One nerve-muscle contact: packets of acetylcholine out, a voltage in the muscle, and the chance that the muscle answers.

Healthy human contacts release far more than they need. That spare part is the safety factor. When release falls, nothing seems to
happen at first. Then single calls start to go unanswered, more and more often. So a failing contact should be drawn as occasional
misses, not as an even dimming.

Release comes in whole packets, so the chance of a miss is a counting question: the chance that a Poisson number of packets stays under the
number needed. It is a formula, not a dice roll, so the picture stays a pure function of time.
"""
from math import ceil, exp
from lib.ode import rk4
from lib.trajectory import SCHEMA_ID, band, signal, sha

SLATER, RUFF = 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5666864/', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC2646503/'
V, A, B = 'verified', 'assumption', 'abstract-only'
PARAMS = {
    'packets': (25.0, 'packets per pulse', 'human nerve ending; the source gives 20-30', SLATER, V),
    'packetsLow': (20.0, 'packets per pulse', 'low end of the same range, for the band', SLATER, V),
    'packetsHigh': (30.0, 'packets per pulse', 'high end of the same range, for the band', SLATER, V),
    'endplatePeak': (40.2, 'mV', 'rise caused by one pulse, healthy human fibres in a dish at about 19 C', RUFF, V),
    'needed': (13.5, 'mV', 'rise needed to make the muscle fibre fire, same fibres', RUFF, V),
    'safetyLow': (2.0, 'ratio', 'human safety factor in a review, for the band', SLATER, V),
    'rest': (-85.4, 'mV', 'resting voltage, same fibres', RUFF, V),
    'releaseSpread': (0.1, 'ms', 'packets do not leave in one instant', None, A),
    'clearing': (0.2, 'ms', 'acetylcholine leaves the gap; sources say only that it is fast', None, A),
    'channelOpen': (1.0, 'ms', 'mean time a receptor stays open', None, A),
    'membrane': (2.0, 'ms', 'the muscle membrane follows with this delay', None, A),
    'storeUsed': (0.1, 'share', 'part of the ready packets that one pulse uses', None, A),
    'storeRefill': (1.0, 's', 'time to refill the ready packets', None, A),
    'trainRate': (3.0, 'pulses per s', 'the clinical test rate; 42% of 626 people with ALS lost more than 10% of the response', 'https://pubmed.ncbi.nlm.nih.gov/38775303/', B),
    'trainLength': (10, 'pulses', 'as drawn', None, A),
    'failingRelease': (0.45, 'share of healthy', 'the failing contact in the picture. Lower release in ALS is reported from biopsies of 10 people (pubmed 8105377, abstract only); this number is ours', None, A),
    'span': (12.0, 'ms', 'length of the run', None, A),
    'dt': (0.01, 'ms', 'time step', None, A),
}
P = {k: v[0] for k, v in PARAMS.items()}


def answer_chance(share, packets=None, safety=None):
    """Chance that one pulse makes the muscle fibre fire when release is `share` of healthy."""
    packets = packets or P['packets']; need = ceil(packets / (safety or P['endplatePeak'] / P['needed']) - 1e-9); mean = packets * share
    term = total = exp(-mean)
    for k in range(1, need): term *= mean / k; total += term
    return max(0.0, 1 - total)


def answer_band(share):
    """Lowest and highest chance over the published ranges of packet number and safety factor."""
    all_ = [answer_chance(share, n, s) for n in (P['packetsLow'], P['packets'], P['packetsHigh']) for s in (P['safetyLow'], P['endplatePeak'] / P['needed'])]
    return min(all_), max(all_)


def one_pulse(share, keep=0.05):
    """Acetylcholine in the gap, open receptors (both as a share of the healthy peak) and the average voltage rise in mV. Linear: half the packets, half the rise."""
    def f(t, y):
        s, c, o, v = y; return [-s / P['releaseSpread'], s / P['releaseSpread'] - c / P['clearing'], (c - o) / P['channelOpen'], (o - v) / P['membrane']]
    rows = rk4(f, [1.0, 0.0, 0.0, 0.0], 0.0, P['dt'], round(P['span'] / P['dt']), round(keep / P['dt'])); peak = [max(r[i] for r in rows) for i in range(4)]
    return [share * r[1] / peak[1] for r in rows], [share * r[2] / peak[2] for r in rows], [share * P['endplatePeak'] * r[3] / peak[3] for r in rows]


def train(share):
    """Release (share of healthy) at each pulse of a slow train. The ready store shrinks a little with each pulse and refills in between."""
    ready, out = 1.0, []
    for _ in range(P['trainLength']): out.append(share * ready); ready = 1 - (1 - ready * (1 - P['storeUsed'])) * exp(-1 / (P['trainRate'] * P['storeRefill']))
    return out


VERSION = '1'


def build(accessed):
    params = {k: v[:2] for k, v in PARAMS.items()}; out = []; sweep = [i / 50 for i in range(51)]; bands = [answer_band(x) for x in sweep]
    for id_, title, share in (('junction-healthy', 'A healthy nerve-muscle contact', 1.0), ('junction-failing', 'A contact with too little release', P['failingRelease'])):
        ach, opened, volts = one_pulse(share); n = len(ach); time = ('time', 'ms', 0, 0.05, n); lo, hi = answer_band(share); tr = train(share); count = 25; flat = lambda *x: band(*[[v] * count for v in x])
        out.append({
            'schema': SCHEMA_ID, 'id': id_, 'title': title,
            'meta': {
                'kind': 'ode', 'source': 'Own model. Packet number from Slater 2017; voltages from Ruff and Lennon 2008', 'sourceUrl': SLATER if share == 1 else RUFF, 'accessed': accessed,
                'timeUnit': 'ms', 'timeZero': 'packets start to leave the nerve ending', 'n': None, 'nAtRisk': None,
                'biases': ['Packet number and voltages come from different preparations. One packet alone was measured at 0.91 mV, less than 40.2 / 25 = 1.6 mV, so the two sources do not fit together exactly.',
                           'Only the peak voltage and the voltage needed are measured. The times that give the curve its shape are assumptions: do not print a delay or a duration from it.',
                           'The delay between the pulse and the first packet is left out. No human value was found in a source we could open.',
                           'How far release falls in a person with ALS, and how fast, is not known from this model. The failing contact is one chosen example.'],
                'method': 'Four linear steps (release, gap, open receptors, muscle voltage) by Runge-Kutta, scaled to the measured healthy peak. Chance of an answer = Poisson chance of at least the needed number of packets; the band covers 20-30 packets and a safety factor of 2 to 3. The field series are flat: they state the condition of the run.',
                'generator': {'script': 'data/models/junction.py', 'version': VERSION, 'paramsSha256': sha(params)},
                'licenceNote': 'Computed by this project. Published measurements are facts and are cited.', 'label': 'Computer model of one contact'},
            'time': {'start': 0, 'step': 0.5, 'count': count},
            'series': {'nmjAcetylcholineRelease': flat(share), 'conductionReliability': flat(answer_chance(share), lo, hi), 'nmjInnervation': flat(1.0)},
            'signals': {
                'acetylcholineInGap': signal('Acetylcholine in the gap', 'share of healthy peak', time, ach),
                'openReceptors': signal('Open receptors', 'share of healthy peak', time, opened),
                'endplateVoltage': signal('Muscle voltage under the nerve ending, with the fibre\'s own spike left out', 'mV', time, [P['rest'] + v for v in volts], digits=2),
                'firingLevel': signal('Voltage the fibre needs to fire', 'mV', time, [P['rest'] + P['needed']] * n, digits=2),
                'trainRelease': signal('Release at each pulse of a slow train', 'share of healthy', ('pulse', 'number', 1, 1, len(tr)), tr),
                'trainAnswer': signal('Chance of an answer at each pulse of a slow train', 'share', ('pulse', 'number', 1, 1, len(tr)), [answer_chance(x) for x in tr]),
                'answerByRelease': signal('Chance of an answer against release', 'share', ('release', 'share of healthy', 0, 0.02, 51), [[answer_chance(x) for x in sweep], [b[0] for b in bands], [b[1] for b in bands]], ['mid', 'lo', 'hi'])}})
    return out
