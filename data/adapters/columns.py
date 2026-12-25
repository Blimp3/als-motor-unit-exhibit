"""The one table that says which column means what. A new release of PRO-ACT with other names? Change it here, nowhere else.

The names were read in public code that reads PRO-ACT, not in the data files themselves (one repository was written for the July 2022
release, the other gives no date). Status "in public code" means exactly that. Letter case, spaces, dots and underscores do not matter.
"""
CODE_A = 'https://github.com/InsomniacGit/PRO-ACT-database-curation-for-Amyotrophic-Lateral-Sclerosis-studies'   # no licence: names only, no code taken
CODE_B = 'https://github.com/thecml/FunctionalALS'
SEEN, GUESS = 'in public code', 'our guess'

# file -> (accepted file names, needed?)
FILES = {
    'scores': (['PROACT_ALSFRS.csv', 'ALSFRS.csv'], True),
    'history': (['PROACT_ALSHISTORY.csv', 'ALSHISTORY.csv'], False),
    'deaths': (['PROACT_DEATHDATA.csv', 'DEATHDATA.csv'], False),
}
# file -> our name -> (accepted column names, needed?, status, source)
COLUMNS = {
    'scores': {
        'person': (['subject_id', 'SubjectID'], True, SEEN, CODE_A),
        'day': (['ALSFRS_Delta'], True, SEEN, CODE_A),
        'total_r': (['ALSFRS_R_Total'], False, SEEN, CODE_A),
        'total_old': (['ALSFRS_Total'], False, SEEN, CODE_A),
        'q1': (['Q1_Speech'], False, SEEN, CODE_A), 'q2': (['Q2_Salivation'], False, SEEN, CODE_A), 'q3': (['Q3_Swallowing'], False, SEEN, CODE_A),
        'q4': (['Q4_Handwriting'], False, SEEN, CODE_A), 'q5a': (['Q5a_Cutting_without_Gastrostomy'], False, SEEN, CODE_A), 'q5b': (['Q5b_Cutting_with_Gastrostomy'], False, SEEN, CODE_A),
        'q6': (['Q6_Dressing_and_Hygiene'], False, SEEN, CODE_A), 'q7': (['Q7_Turning_in_Bed'], False, SEEN, CODE_A), 'q8': (['Q8_Walking'], False, SEEN, CODE_A),
        'q9': (['Q9_Climbing_Stairs'], False, SEEN, CODE_A), 'q10': (['Q10_Respiratory'], False, SEEN, CODE_A),
        'r1': (['R_1_Dyspnea'], False, SEEN, CODE_A), 'r2': (['R_2_Orthopnea'], False, SEEN, CODE_A), 'r3': (['R_3_Respiratory_Insufficiency'], False, SEEN, CODE_A),
    },
    'history': {
        'person': (['subject_id', 'SubjectID'], True, SEEN, CODE_A),
        'onset': (['Onset_Delta'], True, SEEN, CODE_A),
        'diagnosis': (['Diagnosis_Delta'], False, SEEN, CODE_A),
        'site': (['Site_of_Onset'], False, SEEN, CODE_A),
        'site_bulbar': (['Site_of_Onset___Bulbar'], False, SEEN, CODE_B),
        'site_limb': (['Site_of_Onset___Limb'], False, SEEN, CODE_B),
    },
    'deaths': {
        'person': (['subject_id', 'SubjectID'], True, SEEN, CODE_B),
        'died': (['Subject_Died'], True, SEEN, CODE_B),
        'day': (['Death_Days'], True, SEEN, CODE_B),
    },
}
