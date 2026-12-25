"""Answer ALS (Neuromine portal). NOT WORKING: this file only writes down what such an adapter would need.

The form and column names come from the public clinical data dictionary, which we opened. No data file was seen.
"""
DICTIONARY = 'https://stdataportalprod.blob.core.windows.net/wp-media/Clinical_Dictionary_v2_2023.csv'
INPUT = {
    'ALSFRS_R': {'person': 'Participant_ID', 'day': 'alsfrsdt', 'total': 'alsfrst', 'items': 'alsfrs1 to alsfrs9 (5a or 5b), alsfrsr1 to alsfrsr3'},
    'AALSHXFX': {'person': 'Participant_ID', 'onset': 'onsetdt', 'bulbar': 'hxblb', 'limb': 'hxli'},
    'Vital_Capacity': {'person': 'Participant_ID', 'day': 'svcdt', 'values': 'fvcl1-3, fvcp1-3, svcl1-3'},
    'Mortality': {'person': 'Participant_ID', 'day': 'dieddt'},
}
ACCESS = '''Answer ALS is not connected, and nothing was read.
You need: an account at https://dataportal.answerals.org, a data use agreement signed by a business official of your
organisation (the text cannot be changed), and approval by the Data Access Committee. That takes days to months.
The 2025 agreement we read allows only the approved research request, no commercial use without consent and no passing on
of the data; it asks for encryption, two-step sign-in and a log of who used the data, and for drafts 30 days before they are sent in. It does not say whether
group curves may be published. Read the current agreement: we did not open the 2026 version.
Then write read() here so that it returns people the way adapters/proact.py does, and use adapters/cohort.py for the rest.'''


class NotReady(Exception):
    pass


def build(*_, **__): raise NotReady(ACCESS)
