"""ALS Knowledge Portal (AMP ALS). NOT WORKING: this file only writes down what such an adapter would need.

29 datasets were listed. Those with clinical visits come from trials, each with its own layout: ceftriaxone (also in OMOP form),
topiramate, reldesemtiv phase 2 and 3, BIIB078. We did not open any of them, so there is no column table here to pretend with.
"""
from adapters.answerals import NotReady

PORTAL = 'https://ampals.synapse.org'
INPUT = {'what cohort.py needs': {'person': 'any id, dropped at once', 'day': 'days from a fixed start', 'total': 'ALSFRS-R 0 to 48', 'onset': 'day of onset, same clock', 'died': 'day of death or empty'}}
ACCESS = '''The ALS Knowledge Portal is not connected, and nothing was read.
Some data are open to anyone, some need registration. The controlled part needs a permanent, senior employee of an institution with its
e-mail address, a Data Use Certificate signed by the institution too, a public statement of up to 500 words, and approval by an
NIH committee. Access lasts one year. Trainees and private e-mail addresses are not accepted.
Data about single people, changed or not, may not be passed on. Papers go to a committee at least two weeks before publication. The
example plan on the access page treats groups under 20 people as small; this project uses the same limit.
See https://ampals.synapse.org/Data%20Access/Data%20Access%20Overview'''


def build(*_, **__): raise NotReady(ACCESS)
