"""A pulse running along a myelinated motor axon, node by node (milliseconds).

The model is a double cable: the axon inside, and the thin wet layer between axon and myelin around it. Only the nodes are active.
Shape, membranes and channel constants are those of the published mammalian motor axon model of McIntyre, Richardson and Grill (2002),
10 um fibre. The solver is our own: channel gates step exponentially, voltages step with backward Euler on a chain of 2 x 2 blocks.

What it is for: the true order and overlap of the nodes, and one plain fact. When the far part of an axon is gone, the pulse runs at its
normal speed through what is left and then has nowhere to go. Speed is not the thing that fails. The signal just does not arrive.

Both ends of a computed axon are special. The kick makes the first nodes jump, and at the sealed tip the pulse gets faster and taller,
because the current cannot flow on. So we compute `leadNodes` more at the start and `tailNodes` more at the end than we hand out. The nodes
in the files all behave like nodes in the middle of a long axon. How a pulse behaves at the tip of a dying axon in a person is not known here.
"""
from math import exp, pi
from lib.trajectory import SCHEMA_ID, band, signal, sha

SRC = 'https://github.com/ModelDBRepository/3810'
PAPER = 'https://doi.org/10.1152/jn.00353.2001'
V, A = 'verified', 'assumption'
# name: (value, unit, what it is, source, status). "verified" = we opened the source and read this value.
PARAMS = {
    'fibreDiameter': (10.0, 'um', 'outside width, myelin included', SRC, V),
    'axonDiameter': (6.9, 'um', 'axon width between the nodes', SRC, V),
    'nodeDiameter': (3.3, 'um', 'axon width at the node and right beside it', SRC, V),
    'nodeSpacing': (1150.0, 'um', 'node to node', SRC, V),
    'nodeLength': (1.0, 'um', 'bare gap', SRC, V),
    'paranodeLength': (3.0, 'um', 'where the myelin is anchored', SRC, V),
    'juxtaparanodeLength': (46.0, 'um', 'next stretch under the myelin', SRC, V),
    'lamellae': (120, 'count', 'myelin wraps', SRC, V),
    'gapParanode': (0.002, 'um', 'wet layer under the myelin at the anchor', SRC, V),
    'gapInternode': (0.004, 'um', 'wet layer under the rest of the myelin', SRC, V),
    'resistivity': (70.0, 'ohm cm', 'axon fluid and wet layer', SRC, V),
    'membraneCapacitance': (2.0, 'uF/cm2', 'axon membrane', SRC, V),
    'myelinCapacitance': (0.1, 'uF/cm2', 'one myelin membrane, two per wrap', SRC, V),
    'myelinConductance': (0.001, 'S/cm2', 'one myelin membrane, two per wrap', SRC, V),
    'leakParanode': (0.001, 'S/cm2', 'axon membrane at the anchor', SRC, V),
    'leakInternode': (0.0001, 'S/cm2', 'axon membrane under the rest of the myelin', SRC, V),
    'restingPotential': (-80.0, 'mV', 'also the leak reversal under the myelin', SRC, V),
    'gNaFast': (3.0, 'S/cm2', 'fast sodium channels at the node', SRC, V),
    'gNaPersistent': (0.01, 'S/cm2', 'persistent sodium channels at the node', SRC, V),
    'gKSlow': (0.08, 'S/cm2', 'slow potassium channels at the node', SRC, V),
    'gLeakNode': (0.007, 'S/cm2', 'leak at the node', SRC, V),
    'eNa': (50.0, 'mV', 'sodium reversal', SRC, V),
    'eK': (-90.0, 'mV', 'potassium reversal', SRC, V),
    'eLeakNode': (-90.0, 'mV', 'leak reversal at the node', SRC, V),
    'temperature': (37.0, 'C', '', SRC, V),
    'mAlpha': ([1.86, 21.4, 10.3], '1/ms/mV, mV, mV', 'fast sodium opens', SRC, V),
    'mBeta': ([0.086, 25.7, 9.16], '1/ms/mV, mV, mV', 'fast sodium closes', SRC, V),
    'hAlpha': ([0.062, 114.0, 11.0], '1/ms/mV, mV, mV', 'fast sodium recovers', SRC, V),
    'hBeta': ([2.3, 31.8, 13.4], '1/ms, mV, mV', 'fast sodium switches off', SRC, V),
    'pAlpha': ([0.01, 27.0, 10.2], '1/ms/mV, mV, mV', 'persistent sodium opens', SRC, V),
    'pBeta': ([0.00025, 34.0, 10.0], '1/ms/mV, mV, mV', 'persistent sodium closes', SRC, V),
    'sAlpha': ([0.3, 53.0, 5.0], '1/ms, mV, mV', 'potassium opens (shift of 80 mV already added)', SRC, V),
    'sBeta': ([0.03, 90.0, 1.0], '1/ms, mV, mV', 'potassium closes (shift of 80 mV already added)', SRC, V),
    'q10': ([2.2, 2.9, 3.0], 'per 10 C', 'm and p from 20 C, h from 20 C, s from 36 C', SRC, V),
    'stimulus': ([2.0, 0.1], 'nA, ms', 'size and length of the kick', SRC, V),
    'stimulusPlace': (0, 'computed node', 'where the kick goes, at once. The source kicks node 10 of 21, after 1 ms', None, A),
    'nodes': (21, 'count', 'nodes in the healthy file, about 23 mm of axon', SRC, V),
    'leadNodes': (3, 'count', 'computed before the first node in the file: the kick distorts them', None, A),
    'tailNodes': (4, 'count', 'computed after the last node in the file: the sealed tip distorts them', None, A),
    'lastNodeAfterDyingBack': (12, 'node', 'where the broken axon ends, in the numbers of the file; chosen for the picture', None, A),
    'dt': (0.0025, 'ms', 'time step; half the step of the source file', None, A),
    'span': (1.5, 'ms', 'length of the run', None, A),
}
P = {k: v[0] for k, v in PARAMS.items()}


def chain(nodes):
    """Compartments from node 0 to the last node: node, anchor, next stretch, six pieces of internode, next stretch, anchor, node ..."""
    d, area = P['fibreDiameter'], lambda dia, L: pi * dia * L * 1e-8                                       # um2 -> cm2
    inter = (P['nodeSpacing'] - P['nodeLength'] - 2 * P['paranodeLength'] - 2 * P['juxtaparanodeLength']) / 6
    kinds = {'node': (P['nodeLength'], P['nodeDiameter'], P['gapParanode'], None), 'para': (P['paranodeLength'], P['nodeDiameter'], P['gapParanode'], P['leakParanode']),
             'juxta': (P['juxtaparanodeLength'], P['axonDiameter'], P['gapInternode'], P['leakInternode']), 'inter': (inter, P['axonDiameter'], P['gapInternode'], P['leakInternode'])}
    names = []
    for n in range(nodes): names += ['node'] + (['para', 'juxta'] + ['inter'] * 6 + ['juxta', 'para'] if n < nodes - 1 else [])
    out = []
    for k in names:
        L, dia, gap, leak = kinds[k]; r = dia / 2; a = area(dia, L); wrap = area(d, L) / (2 * P['lamellae'])
        c = dict(node=k == 'node', C=P['membraneCapacitance'] * a * 1e3, a=a * 1e6,                        # nF; conductance per cm2 -> uS
                 Rin=P['resistivity'] * L * 1e-4 / (pi * r * r * 1e-8) * 1e-6, Rout=P['resistivity'] * L * 1e-4 / (pi * ((r + gap) ** 2 - r * r) * 1e-8) * 1e-6)   # Mohm
        c['g'] = 0 if k == 'node' else leak * c['a']
        c['Cx'], c['Gx'] = (0.0, 1e6) if k == 'node' else (P['myelinCapacitance'] * wrap * 1e3, P['myelinConductance'] * wrap * 1e6)   # the node touches the outside directly
        out.append(c)
    for a, b in zip(out, out[1:]): a['Gin'], a['Gout'] = 2 / (a['Rin'] + b['Rin']), 2 / (a['Rout'] + b['Rout'])
    return out


def _slope(k, v, sign=1):
    """k0 (v + k1) / (1 - exp(-(v + k1) / k2)), or its mirror. Safe where the bottom is zero."""
    x = sign * (v + k[1]) / k[2]; return k[0] * k[2] * (1 + x / 2 if abs(x) < 1e-6 else x / (1 - exp(-x)))


Q = P['q10'][0] ** ((P['temperature'] - 20) / 10), P['q10'][1] ** ((P['temperature'] - 20) / 10), P['q10'][2] ** ((P['temperature'] - 36) / 10)


def rates(v):
    """(open, close) for m, h, p, s at voltage v, per ms."""
    b, sa, sb = P['hBeta'], P['sAlpha'], P['sBeta']
    return ((Q[0] * _slope(P['mAlpha'], v), Q[0] * _slope(P['mBeta'], v, -1)), (Q[1] * _slope(P['hAlpha'], v, -1), Q[1] * b[0] / (1 + exp(-(v + b[1]) / b[2]))),
            (Q[0] * _slope(P['pAlpha'], v), Q[0] * _slope(P['pBeta'], v, -1)), (Q[2] * sa[0] / (1 + exp(-(v + sa[1]) / sa[2])), Q[2] * sb[0] / (1 + exp(-(v + sb[1]) / sb[2]))))


def run(nodes, dt=None, span=None, keep=0.01):
    """Voltages at every node: [node][sample], one sample each `keep` ms, the first at time 0."""
    dt, span = dt or P['dt'], span or P['span']; cs = chain(nodes); n = len(cs); every = round(keep / dt)
    vm, vp = [P['restingPotential']] * n, [0.0] * n; idx = [i for i, c in enumerate(cs) if c['node']]
    gate = {i: [a / (a + b) for a, b in rates(vm[i])] for i in idx}; out = [[vm[i]] for i in idx]
    Gin = [c.get('Gin', 0.0) for c in cs]; Gout = [c.get('Gout', 0.0) for c in cs]
    C, Cx = [c['C'] / dt for c in cs], [c['Cx'] / dt for c in cs]
    base1 = [(Gin[i - 1] if i else 0) + Gin[i] for i in range(n)]; base2 = [(Gout[i - 1] if i else 0) + Gout[i] + Cx[i] + cs[i]['Gx'] for i in range(n)]
    place = idx[P['stimulusPlace']]; a1, a2 = [0.0] * n, [0.0] * n; m12, r1, r2 = [0.0] * n, [0.0] * n, [0.0] * n
    for step in range(1, round(span / dt) + 1):
        for i in idx:
            g = gate[i]
            for j, (a, b) in enumerate(rates(vm[i])): inf = a / (a + b); g[j] = inf + (g[j] - inf) * exp(-dt * (a + b))
        kick = P['stimulus'][0] if (step - 0.5) * dt < P['stimulus'][1] else 0.0; j = 0
        for i in range(n):                                                                                # forward sweep over 2 x 2 blocks
            c = cs[i]
            if c['node']:
                m, h, p, s = gate[i]; na, k, l = (P['gNaFast'] * m ** 3 * h + P['gNaPersistent'] * p ** 3) * c['a'], P['gKSlow'] * s * c['a'], P['gLeakNode'] * c['a']
                g, drive = na + k + l, na * P['eNa'] + k * P['eK'] + l * P['eLeakNode'] + (kick if i == place else 0.0)
            else: g = c['g']; drive = g * P['restingPotential']
            al = C[i] + g; f = C[i] * vm[i] + drive; d11, d12, d22, e1, e2 = al + base1[i], -al, al + base2[i], f, -f + Cx[i] * vp[i]
            if i:
                gi, go = Gin[i - 1], Gout[i - 1]                                                          # add O * inverse(previous block) * (O, right side)
                d11 -= gi * gi * a1[i - 1]; d12 -= gi * go * m12[i - 1]; d22 -= go * go * a2[i - 1]; e1 += gi * r1[i - 1]; e2 += go * r2[i - 1]
            det = d11 * d22 - d12 * d12; a1[i], a2[i], m12[i] = d22 / det, d11 / det, -d12 / det
            r1[i], r2[i] = a1[i] * e1 + m12[i] * e2, m12[i] * e1 + a2[i] * e2
        x1 = x2 = 0.0
        for i in range(n - 1, -1, -1):
            u1, u2 = (Gin[i] * x1, Gout[i] * x2) if i < n - 1 else (0.0, 0.0)
            x1, x2 = r1[i] + a1[i] * u1 + m12[i] * u2, r2[i] + m12[i] * u1 + a2[i] * u2
            vm[i], vp[i] = x1 - x2, x2
        if step % every == 0:
            for o, i in zip(out, idx): o.append(vm[i])
    return out


def drawn(end):
    """An axon that ends at node `end`, without the nodes that the kick and the sealed tip distort: rows for node 0 and on."""
    return run(P['leadNodes'] + end + 1)[P['leadNodes']:-P['tailNodes']]


def arrivals(v, keep=0.01, level=-20.0):
    """When each node passes `level` on the way up, in ms (straight line between samples). None = it never fires."""
    out = []
    for row in v:
        k = next((i for i in range(1, len(row)) if row[i - 1] < level <= row[i]), None); out.append(None if k is None else (k - 1 + (level - row[k - 1]) / (row[k] - row[k - 1])) * keep)
    return out


def speed(times, a, b):
    """Metres per second between two nodes."""
    return (b - a) * P['nodeSpacing'] / 1000 / (times[b] - times[a])


VERSION = '2'


def build(accessed):
    params = {k: v[:2] for k, v in PARAMS.items()}; whole, end = P['nodes'], P['lastNodeAfterDyingBack']; out = []
    for id_, title, v, arrives in (('conduction-healthy', 'A pulse along a healthy axon', drawn(whole + P['tailNodes'] - 1), True), ('conduction-dying-back', 'A pulse along an axon whose far end is gone', drawn(end), False)):
        t = arrivals(v); n = len(v); share = 1.0 if arrives else (end + 1) / whole; count = len(v[0]); flat = lambda x: band([x] * count)
        out.append({
            'schema': SCHEMA_ID, 'id': id_, 'title': title,
            'meta': {
                'kind': 'ode', 'source': 'Own solver with the published constants of the McIntyre, Richardson and Grill (2002) mammalian motor axon, 10 um fibre', 'sourceUrl': SRC, 'accessed': accessed,
                'timeUnit': 'ms', 'timeZero': f'the kick, {P["leadNodes"]} nodes before node 0', 'n': None, 'nAtRisk': None,
                'biases': ['A model of a mammalian fibre in general. Node spacing in human motor axons was not found in a source we could open.',
                           f'This model runs at {speed(t, 0, n - 1):.0f} m/s. Human arm nerves were measured at about 58 m/s (doi 10.17712/nsj.2020.1.20190067). Do not print the model speed as a human value.',
                           'Shape, constants and equations were compared by hand with the published source files and are the same. The solver is our own, and we kick the start of the axon, not its middle.',
                           'The nodes next to the kick and next to the far tip are left out, because the model distorts them. ' + ('The axon goes on after the last node in this file.' if arrives else f'This axon ends at node {end}; the file stops at node {n - 1}. In the model the pulse gets faster and taller in the last nodes, because the tip is sealed. That is a model effect, not known biology: do not draw it.')]
                          + ([] if arrives else ['The break is placed by hand. It shows what a missing far end does. It does not show when or why an axon is lost in ALS.']),
                'method': 'Double cable, 11 compartments per node, active nodes only. Gates by exponential Euler, voltages by backward Euler. The field series are flat because nothing about the disease moves within milliseconds; they state the condition of the run.',
                'generator': {'script': 'data/models/conduction.py', 'version': VERSION, 'paramsSha256': sha(params)},
                'licenceNote': 'Computed by this project. Published constants are facts and are cited; no code was copied. Paper: ' + PAPER,
                'label': 'Computer model of a mammalian axon'},
            'time': {'start': 0, 'step': 0.01, 'count': count},
            'series': {'conductionReliability': flat(1.0 if arrives else 0.0), 'axonIntegrity': flat(share), 'myelinIntegrity': flat(1.0)},
            'signals': {
                'nodePotential': signal('Voltage across the membrane at each node', 'mV', ('time', 'ms', 0, 0.01, count), v, [f'node {i}' for i in range(n)], 1),
                'arrivalTime': signal('When the pulse reaches each node', 'ms', ('node', 'number', 0, 1, n), t)}})
    return out
