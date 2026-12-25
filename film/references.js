// The fact-check list of the film: what each scene claims, what that rests on, and what to ask someone who treats people with ALS.
// It is a list of open questions, not a stamp of approval. Until a person fills in `review`, nothing here has been checked by a clinician.
//
//   CHECKS         every narration line, every main picture event and every time-scale note, in film order
//   validate()     list of problems (empty = complete and well-formed)
//   toMarkdown()   a review sheet to print or send.  { risk: 'high' } or { shot: 'stress' } gives a shorter one. Call today() of tools/review-packet.js first: then it knows the words and pictures of today
//
// To add or change a check: edit its entry in LIST. Every field has a name.
//   { line: 'n13', kind, risk, sources, question, doubt }                         a narration line. Words and times are read from film/timing.js
//   { picture: 'v-clumps', shot, cues, dur, kind, risk, sources, claim, question, doubt }   something the picture shows. It starts at its first story beat, or at `from`
// claim     what is to be seen, in our words. Never the words of a label: those are read from the film.
// question  one neutral thing about what the viewer sees or is told. An honest "yes" must mean: this is right as it is. Two things = two entries.
// also      narration lines that the point cannot be judged without, for example the line after it. The lines that run during the check are there by themselves.
// doubt     what we are unsure about, with numbers. It is printed after the answer, because it would steer the reviewer.
// Time-scale notes come from film/timescale.js by themselves.
//
// To record a review: copy the whole entry that the page prints for a point into REVIEWS, under the id of the check. verdict: 'correct' | 'correct with change' | 'wrong' | 'cannot judge'.
// Answered is not approved. Only "correct" approves, with a full name and a real date. "correct with change" stays open until the change is made and someone has looked again, "cannot judge" stays open for somebody else, "wrong" blocks.
// A note keeps the point open, whatever the verdict, until somebody has read it and added to its entry: answered: { by, date, note }. The program does not guess what a note means. If it asks for something, make the change and ask again. If not, the note of `answered` says so, and the "correct" counts.
// The entry keeps the exact question, the words on screen, the narration and the fingerprints of the pictures that were judged. When any of them changes, or the claim or its sources, the point is open again.
// An objection never goes away because the film changed. It is answered when the same person, with the same name and role, says "correct" to the film of today (on a later day, if the film is still the same), or when somebody adds `answered` to its entry. The note there says what was done.
// The words on screen and the pictures of today come from tools/review-packet.js, as `seen`. Without them no answer can count.
import { SHOTS, LINES, CUE, DURATION } from './timing.js';
import { TIMES, SOURCES } from './timescale.js';

export const SCENES = ['body', 'cord', 'neuron', 'axon', 'junction', 'unit'];                                    // unit = muscle. The nerves are inside body.
export const KIND_NAMES = ['human', 'human tissue', 'cells', 'mouse', 'textbook', 'hypothesis', 'illustrative'];
export const VERDICTS = ['correct', 'correct with change', 'wrong', 'cannot judge'];
export const SCENE_OF = { body: 'body', path: 'body', cord: 'cord', neuron: 'neuron', axon: 'axon', junction: 'junction', unit: 'unit', hand: 'body', stress: 'neuron', transport: 'axon', withdraw: 'junction', rescue: 'unit', loss: 'unit', return: 'body' };

// ---- sources -----------------------------------------------------------------------------------------------
// status says how far WE got: 'verified' = the text itself was opened · 'abstract-only' = only the abstract was read · 'unverified' = not confirmed.
// It does not say that a source proves the whole claim. That is what the question is for.
// Papers were found through PubMed and PubMed Central.
const V = 'verified', A = 'abstract-only';
const pmc = id => `https://pmc.ncbi.nlm.nih.gov/articles/${id}/`, pm = id => `https://pubmed.ncbi.nlm.nih.gov/${id}/`, doi = d => 'https://doi.org/' + d;
const os = page => `https://openstax.org/books/anatomy-and-physiology-2e/pages/${page}`;
const R = (title, url, status) => ({ title, url, status });
export const REFS = {
  ...SOURCES,                                                                                                    // the sources of the time-scale notes
  os10_3: R('OpenStax Anatomy & Physiology 2e, section 10.3', os('10-3-muscle-fiber-contraction-and-relaxation'), V),
  os10_4: R('OpenStax Anatomy & Physiology 2e, section 10.4', os('10-4-nervous-system-control-of-muscle-tension'), V),
  os12_5: R('OpenStax Anatomy & Physiology 2e, section 12.5', os('12-5-communication-between-neurons'), V),
  os14_3: R('OpenStax Anatomy & Physiology 2e, section 14.3', os('14-3-motor-responses'), V),
  os12_2: R('OpenStax Anatomy & Physiology 2e, section 12.2', os('12-2-nervous-tissue'), V),
  os13_2: R('OpenStax Anatomy & Physiology 2e, section 13.2', os('13-2-the-central-nervous-system'), V),
  mead2022: R('Mead 2022, review of ALS drug research, Nat Rev Drug Discov, doi 10.1038/s41573-022-00612-2', pmc('PMC9768794'), V),
  nakamura2008: R('Nakamura 2008, blinks of 11 healthy men, Nippon Ganka Gakkai Zasshi (in Japanese, English abstract)', pm('19157026'), A),
  prados2017: R('Prados 2017, MRI of the human spinal cord, NeuroImage, doi 10.1016/j.neuroimage.2017.03.010', pmc('PMC5440179'), A),
  ornung1998: R('Ornung 1998 (cat), contacts on motor neurons, Exp Brain Res, doi 10.1007/s002210050308', pm('9504847'), A),
  warita1999: R('Warita 1999 (mouse), Brain Res, doi 10.1016/s0006-8993(98)01351-1', pm('10082867'), A),
  sleigh2020: R('Sleigh 2020 (mouse), Cell Rep, doi 10.1016/j.celrep.2020.02.078', pmc('PMC7090381'), A),
  abraham2020: R('Abraham 2020, muscle ultrasound of 65 healthy people, Muscle Nerve, doi 10.1002/mus.26758', pm('31725905'), A),
  feldman2022: R('Feldman 2022, Lancet, doi 10.1016/S0140-6736(22)01272-7', pmc('PMC10089700'), V),
  masrori2020: R('Masrori & Van Damme 2020, Eur J Neurol, doi 10.1111/ene.14393', pmc('PMC7540334'), V),
  nijssen2017: R('Nijssen 2017, Acta Neuropathol, doi 10.1007/s00401-017-1708-8', pmc('PMC5427160'), V),
  slater2017: R('Slater 2017, Int J Mol Sci, doi 10.3390/ijms18102183', pmc('PMC5666864'), V),
  christoforidou2026: R('Christoforidou 2026, Biochem Soc Trans, doi 10.1042/BST20260896', pmc('PMC13329289'), V),
  coleman2022: R('Coleman 2022, Neurotherapeutics, doi 10.1007/s13311-022-01297-6', pmc('PMC9587191'), V),
  lepine2022: R('Lepine 2022, Transl Neurodegener, doi 10.1186/s40035-022-00331-z', pmc('PMC9793560'), V),
  swash2025: R('Swash & de Carvalho 2025, Brain Sci, doi 10.3390/brainsci15060601', pmc('PMC12190217'), V),
  kern2014: R('Kern & Carraro 2014 (nerve injury, not ALS), doi 10.4081/ejtm.2014.3296', pmc('PMC4749003'), V),
  klickovic2025: R('Klickovic 2025, muscle MRI in people with ALS, doi 10.1136/jnnp-2024-335571', pmc('PMC12418527'), V),
  scurfield2018: R('Scurfield & Latimer 2018 (computer model), doi 10.1371/journal.pone.0191106', pmc('PMC5766232'), V),
  neuron2014: R('Transport review 2014, Neuron, doi 10.1016/j.neuron.2014.10.019', pmc('PMC4269290'), V),
  jones2017: R('Jones 2017, Cell Rep, doi 10.1016/j.celrep.2017.11.008', pmc('PMC5723673'), A),
  neumann2006: R('Neumann 2006, Science, doi 10.1126/science.1134108', pm('17023659'), A),
  maselli1993: R('Maselli 1993, muscle samples of 10 people with ALS, doi 10.1002/mus.880161109', pm('8105377'), A),
  fischer2004: R('Fischer 2004 (mouse), Exp Neurol, doi 10.1016/j.expneurol.2003.10.004', pm('14736504'), A),
  alami2014: R('Alami 2014 (fly, mouse and human stem cell neurons), Neuron, doi 10.1016/j.neuron.2013.12.018', pmc('PMC3939050'), A),
  marinkovic2012: R('Marinkovic 2012 (mouse), PNAS, doi 10.1073/pnas.1200658109', doi('10.1073/pnas.1200658109'), A),
  boillee2006: R('Boillee 2006 (mouse), Science, doi 10.1126/science.1123511', pm('16741123'), A),
  dengler1990: R('Dengler 1990, hand muscle in people with ALS', pm('2366827'), A),
  hansen1978: R('Hansen & Ballantyne 1978, 32 people with motor neuron disease, doi 10.1136/jnnp.41.9.773', pmc('PMC493153'), A),
  kern2017: R('Kern 2017 (nerve injury, not ALS)', pm('28403681'), A),
  decarvalho2017: R('de Carvalho & Swash 2017, doi 10.1007/s12576-016-0484-x', pmc('PMC10717571'), A),
  oliveira2026: R('Oliveira Santos 2026, Neurology', doi('10.1212/WNL.0000000000218273'), A),
  ravits2009: R('Ravits & La Spada 2009, Neurology, doi 10.1212/WNL.0b013e3181b6bbbd', pmc('PMC2739608'), A),
  brettschneider2013: R('Brettschneider 2013, 76 autopsies, Ann Neurol, doi 10.1002/ana.23937', pmc('PMC3785076'), A),
  cornblath1992: R('Cornblath 1992, nerve tests in 61 people with ALS, doi 10.1002/mus.880151009', pm('1406768'), A),
  delisle1984: R('Delisle & Carpenter 1984, spinal cord of 22 people with ALS and 22 without, J Neurol Sci, doi 10.1016/0022-510x(84)90199-0', pm('6538591'), A),
  yabata2023: R('Yabata 2023, motor neurons of 22 people with ALS after death, Int J Mol Sci, doi 10.3390/ijms241512176', pmc('PMC10418808'), A),
  leigh1989: R('Leigh 1989, spinal cord tissue, Brain, doi 10.1093/brain/112.2.521', doi('10.1093/brain/112.2.521'), A),
  jokela2016: R('Jokela 2016, PLoS One, doi 10.1371/journal.pone.0151376', pmc('PMC4801364'), A),
  dioszeghy2002: R('Dioszeghy 2002, scanning EMG', doi('10.1002/mus.10150'), A),
  kellerth1979: R('Kellerth 1979 (two motor neurons of a cat), J Comp Neurol', doi('10.1002/cne.901840408'), A),
};

/** Reviews by real people, by check id. Empty on purpose: only a reviewer may fill this. Each point has a list, so that several people can answer it, and "wrong" weighs most. Name every id only once: add to its list. Example:
 *  n13: [{ by: 'Name', role: 'Role', date: '2027-01-15', verdict: 'correct', note: '', code: '1a2b3c4d', question: 'the exact question', screen: ['words on screen'], narration: ['the line'], pictures: { n13: 'fingerprint' } }], */
export const REVIEWS = {};
/** Points of the review page that are not in the film: docs/review/questions.json, `outside`. */
export const OUTSIDE = ['cord-fibres'];
/** Story beats that make no claim about biology: titles and camera moves. */
export const NO_CLAIM = ['bodyAppears', 'title', 'diveToNeck', 'turn', 'bodyBack'];

const ALS_PART = { from: SHOTS.find(s => s.id === 'stress').start, to: SHOTS.find(s => s.id === 'loss').end - .1 };

const LIST = [
  // ---- health -------------------------------------------------------------------------------------------------
  { line: 'n01', kind: 'textbook', risk: 'low', sources: ['slater2017', 'os14_3'],
    question: 'Is this sentence right for every movement of the body?',
    doubt: 'It also covers reflexes and other movements that a person does not choose to make.' },
  { line: 'n02', kind: 'textbook', risk: 'low', sources: ['feldman2022', 'os14_3'],
    question: 'Is "a chain of nerve cells that starts in the brain" a fair picture of how a hand is moved?',
    doubt: 'Other parts of the brain and signals from skin and muscles also shape a movement.' },
  { picture: 'v-hand-close', shot: 'body', cues: ['handStarts', 'handClosed'], dur: 2.6, kind: 'illustrative', risk: 'low', sources: [],
    claim: 'One hand closes into a loose fist.',
    question: 'Do the thumb and fingers of the closing hand move in a believable order?' },
  { picture: 'v-nerves', shot: 'body', cues: ['skinClears'], dur: 4.2, kind: 'textbook', risk: 'low', sources: ['os14_3'],
    claim: 'The skin turns to glass and shows brain, spinal cord and the nerves of the arm.',
    question: 'Do the cord and the arm nerves run in believable places at this size?' },
  { line: 'n03', kind: 'textbook', risk: 'medium', sources: ['feldman2022', 'os14_3'],
    question: 'Is "it excites the lower motor neuron" a fair short form of what happens in the spinal cord?',
    doubt: 'Many signals pass through cells in between, and hand movements also use other pathways.' },
  { picture: 'v-cortex', shot: 'path', cues: ['cortexFires', 'signalReachesCord'], dur: 4.6, kind: 'textbook', risk: 'low', sources: ['os14_3'],
    claim: 'A signal starts on the movement strip of the brain, crosses low in the brainstem and runs down the cord on the other side.',
    question: 'Does the signal take the right route from the brain to the cord for a movement of this hand?',
    doubt: 'Three things to look at: the start point on the brain, the level of the crossing, and the side it crosses to.' },
  { picture: 'v-lower', shot: 'path', cues: ['lowerFires', 'signalReachesHand'], dur: 3.6, kind: 'textbook', risk: 'low', sources: ['os14_3', 'boothman2026'],
    claim: 'After a short wait in the neck part of the cord a second neuron carries the signal along the arm, and the hand closes.',
    question: 'Is the hand-over drawn at a believable height in the neck for the muscles that close the hand?' },
  { line: 'n04', kind: 'human', risk: 'medium', sources: ['boothman2026', 'nakamura2008', 'masrori2020'],
    question: 'Does "about 20 milliseconds" give viewers the right idea of how fast the message gets from brain to hand?',
    doubt: 'The 20 milliseconds run from a magnetic pulse over the brain to the first electrical answer of a hand muscle. A willed movement takes '
      + 'longer. A whole blink takes about a third of a second. "That second cell is our story" is only a choice of the film.' },
  { line: 'n05', kind: 'textbook', risk: 'low', sources: ['os13_2', 'os14_3', 'feldman2022', 'prados2017'],
    question: 'Is this line right about where the lower motor neurons sit?',
    doubt: 'Lower motor neurons for speech, swallowing and the tongue sit in the brainstem. The line names only the cord.' },
  { picture: 'v-horn', shot: 'cord', cues: ['hornGlows'], dur: 4.4, kind: 'textbook', risk: 'low', sources: ['os14_3'],
    claim: 'The front horns of the butterfly light up, and a fibre from the brain contacts a large cell there.',
    question: 'Are the large cells drawn in the right part of the front horn for a hand?',
    doubt: 'Front and back of the cord should be easy to tell apart.' },
  { line: 'n06', kind: 'textbook', risk: 'medium', sources: ['ornung1998', 'kellerth1979', 'openstax12_4', 'os12_5'],
    question: 'Is "feed it through thousands of synapses" fair for a motor neuron of a person?',
    doubt: 'The only count we found, 50,000 to 140,000 contacts on one motor neuron, was calculated from cats. More than half of those contacts seem to '
      + 'calm the cell.' },
  { picture: 'v-synapses', shot: 'neuron', cues: ['synapsesStart'], dur: 4.2, kind: 'textbook', risk: 'medium', sources: ['os12_5', 'kellerth1979'],
    claim: 'Contacts all over the cell flash one after another.',
    question: 'Does this picture give viewers the right idea of how contacts act on a motor neuron?',
    doubt: 'The number is as open as in n06. The picture does not show that many contacts calm the cell.' },
  { picture: 'v-trigger', shot: 'neuron', cues: ['neuronFires'], dur: 2.6, kind: 'textbook', risk: 'medium', sources: ['openstax12_4', 'os12_5'],
    claim: 'The pulse starts at the start of the axon, just past the cone where it leaves the cell.',
    question: 'Is the label right for the place where the pulse starts?',
    doubt: 'Meant is the initial segment, the first bare stretch of the axon just past the hillock. The words on screen say it in plain language.' },
  { line: 'n07', kind: 'textbook', risk: 'low', sources: ['os12_2', 'openstax12_4'],
    question: 'Is "one long cable" a fair picture of an axon?',
    doubt: 'The pulse is renewed along the way, unlike current in a wire, and the axon also has small side branches.' },
  { picture: 'v-pulse-leaves', shot: 'neuron', cues: ['pulseLeaves'], dur: 3.2, kind: 'textbook', risk: 'low', sources: ['openstax12_4'],
    claim: 'A gold pulse runs away from the cell along the axon.',
    question: 'Is a short bright band a fair picture of the pulse?',
    doubt: 'By our own sum (2 ms at 58 m/s) the pulse covers about 10 cm of a fast axon at once.' },
  { line: 'n08', kind: 'human', risk: 'low', sources: ['alanazy2020', 'os12_2', 'openstax12_4'],
    question: 'Is "over 50 metres a second" fair for most motor fibres to the hand?',
    doubt: 'Nerve tests in healthy adults gave about 58 to 61 metres a second on average in the forearm and about 50 in the lower leg. The number may '
      + 'hold only for the fastest fibres.' },
  { picture: 'v-nodes', shot: 'axon', cues: ['axonPulse', 'axonPulse2'], dur: 5, kind: 'illustrative', risk: 'medium', sources: ['openstax12_4', 'scurfield2018'],
    claim: 'One gap lights up after another while the pulse jumps along the myelin.',
    question: 'Is one lit gap at a time a fair picture of how the pulse travels?',
    doubt: 'A leap takes far less time than the pulse itself, so in life many gaps are active at once.' },
  { line: 'n09', kind: 'cells', risk: 'medium', sources: ['neuron2014', 'devos2017', 'brimijoin1979'],
    question: 'Does this line give viewers the right idea of how fast supplies and waste travel in an axon?',
    doubt: '40 centimetres a day is a top speed, mostly from animals and cells. The line gives it only to the trip outward. Survival signals travel home too, not only waste.' },
  { picture: 'v-motors', shot: 'axon', cues: ['cutaway'], dur: 10.2, kind: 'cells', risk: 'medium', sources: ['devos2017', 'neuron2014'],
    claim: 'The axon opens. Motor proteins walk on tracks, kinesin outward and dynein inward, each with a load.',
    question: 'Is one motor per load, walking hand over hand, a fair simplification?',
    doubt: 'Loads often carry several motors of both kinds.' },
  { line: 'n10', kind: 'textbook', risk: 'low', sources: ['slater2017', 'os10_3'],
    question: 'Is this line right about how the message crosses from nerve to muscle?',
    doubt: 'It leaves out that the messenger is broken down again very quickly.' },
  { picture: 'v-ending', shot: 'junction', cues: ['pulseArrives'], dur: 3, kind: 'human tissue', risk: 'low', sources: ['slater2017', 'jones2017'],
    claim: 'A thin axon ends on the muscle fibre in a small, coin-shaped group of patches.',
    question: 'Does this look like the nerve ending of a person?',
    doubt: 'It should not look like the large pretzel shape known from mice.' },
  { picture: 'v-release', shot: 'junction', cues: ['vesiclesFuse', 'receptorsOpen'], dur: 4.6, kind: 'human tissue', risk: 'medium', sources: ['slater2017', 'os10_3'],
    claim: 'Small packets open and release acetylcholine, which crosses the gap and opens receptors on folds of the muscle membrane.',
    question: 'Does the picture show a believable number of packets for one pulse?',
    doubt: 'A human ending releases only about 20 to 30 packets per pulse.' },
  { picture: 'v-fibre-fires', shot: 'junction', cues: ['muscleFires'], dur: 2, kind: 'textbook', risk: 'low', sources: ['os10_3'],
    claim: 'The muscle fibre answers with its own pulse.',
    question: 'Is it clear that the muscle fibre makes a new pulse of its own?',
    doubt: 'It should not look as if the nerve pulse simply runs on.' },
  { line: 'n11', kind: 'textbook', risk: 'low', sources: ['os10_4', 'nijssen2017'],
    question: 'Is "they contract as one" right for a healthy motor unit?',
    doubt: 'In a healthy unit each pulse normally reaches every fibre.' },
  { picture: 'v-unit', shot: 'unit', cues: ['unitFires', 'unitContracts'], dur: 5, kind: 'textbook', risk: 'medium', sources: ['os10_4', 'dioszeghy2002'],
    claim: 'One neuron lights up its own fibres, spread among the fibres of other neurons, and they shorten together.',
    question: 'Are the fibres of one motor unit spread through the muscle in a believable way?',
    doubt: 'We draw them spread through the muscle. One review of EMG scans says fibres of a healthy unit tend to lie in small clusters.' },
  { picture: 'v-hand', shot: 'hand', cues: ['handCloses'], dur: 3.2, kind: 'illustrative', risk: 'low', sources: ['os10_4'],
    claim: 'The signal arrives in the forearm, the muscles pull and the hand closes.',
    question: 'Do the muscles that light up match the movement?' },
  // ---- ALS ----------------------------------------------------------------------------------------------------
  { line: 'n12', kind: 'human', risk: 'low', sources: ['masrori2020', 'feldman2022'],
    question: 'Is "progressively degenerate" a right description of what happens to motor neurons in ALS?',
    doubt: 'It should also be kind enough for people who live with ALS.' },
  { line: 'n13', kind: 'human tissue', risk: 'high', sources: ['feldman2022', 'christoforidou2026', 'masrori2020', 'neumann2006', 'yabata2023'],
    question: 'Does "in nearly all cases" fit everything this sentence says about TDP-43 in ALS?',
    doubt: 'Clumps of TDP-43 in affected cells are found in about 97 % of people with ALS, mostly after death. That number counts people, and it is about the clumps only: not about the loss from the nucleus, and not '
      + 'about the two together. In one study 130 of 790 motor neurons with clumps still had TDP-43 in the nucleus (Yabata 2023). ALS linked to SOD1 or FUS differs.' },
  { picture: 'v-tdp-leaves', shot: 'stress', cues: ['tdpLeaves'], from: CUE.tdpLeaves - 1, dur: 4, kind: 'human tissue', risk: 'high', sources: ['neumann2006', 'christoforidou2026', 'yabata2023'],
    claim: 'A group of specks moves into the cell around the nucleus: still inside the nucleus, on the way out, outside.',
    question: 'The pictures show TDP-43 moving out of the nucleus. Is that a fair way to show what is known about TDP-43 in ALS?',
    doubt: 'Tissue shows an emptied nucleus and clumps outside it, not the movement itself. In one study 660 of 790 motor neurons with clumps had no TDP-43 left in the nucleus, and 130 still had some (Yabata 2023).' },
  { picture: 'v-clumps', shot: 'stress', cues: ['clumps'], dur: 5, kind: 'human tissue', risk: 'high', sources: ['neumann2006', 'feldman2022'],
    claim: 'TDP-43 gathers in clumps in the cell around the nucleus.',
    question: 'Do these clumps look like the TDP-43 clumps in motor neurons of people with ALS?',
    doubt: 'Threads and round bodies are described. The picture shows one badly affected cell.' },
  { line: 'n14', kind: 'human tissue', risk: 'medium', sources: ['lepine2022', 'masrori2020', 'boillee2006', 'coleman2022'],
    question: 'Is this line fair about mitochondria and support cells in ALS?',
    doubt: 'These changes may be a cause or a result of the illness, and support cells also protect. Only the next line says that the order is '
      + 'unproven.' },
  { picture: 'v-mito', shot: 'stress', cues: ['mitoFail'], dur: 2.2, kind: 'human tissue', risk: 'medium', sources: ['lepine2022'],
    claim: 'Mitochondria swell and look disordered.',
    question: 'Is the label right for mitochondria in motor neurons of people with ALS?',
    doubt: 'Abnormal shapes are described in human cord. Much of the detail comes from cells and animals.' },
  { picture: 'v-glia', shot: 'stress', cues: ['gliaReact'], dur: 3.8, kind: 'human tissue', risk: 'medium', sources: ['lepine2022', 'boillee2006'],
    claim: 'Nearby support cells change shape and move closer.',
    question: 'Does this picture give viewers the right idea of what support cells do in ALS?',
    doubt: 'Support cells also protect. The picture should not make them look like attackers.' },
  { line: 'n15', also: ['n16'], kind: 'mouse', risk: 'high',
    sources: ['bilsland2010', 'warita1999', 'sleigh2020', 'marinkovic2012', 'alami2014', 'breuer1987', 'coleman2022'],
    question: 'In the next scene the nerve ending draws back. Do this line and that scene leave it open whether a lack of supplies is the cause?',
    doubt: 'Supplies go outward. That direction was weaker in SOD1 mice before symptoms (Warita 1999), and RNA carried by TDP-43 reached the far end less well in motor neurons grown from people with TDP-43 mutations '
      + '(Alami 2014). In nerves from people with ALS it was faster, not slower (Breuer 1987). The way back was impaired before symptoms in SOD1 mice (Bilsland 2010) and in TDP-43 mice, but hardly in FUS mice (Sleigh 2020), '
      + 'and it was slower in nerves from people with ALS (Breuer 1987). In other mice, slow transport and loss of the axon each came without the other (Marinkovic 2012). '
      + 'Whether nerve endings run short of supplies in most people with ALS is not known.' },
  { picture: 'v-stall', shot: 'transport', cues: ['stall'], dur: 3.4, kind: 'mouse', risk: 'high', sources: ['bilsland2010', 'sleigh2020', 'alami2014', 'devos2017', 'breuer1987'],
    claim: 'Motors slow down, and some loads stall and pile up.',
    question: 'Is the amount of stopped cargo in this picture fair for an axon in ALS?',
    doubt: 'The studies describe slower or thinner traffic. A pile as dense as this one is our drawing. In living mice the way back was slower before symptoms with a TDP-43 mutation, but hardly changed with a FUS mutation '
      + '(Sleigh 2020). In motor neurons grown from people with TDP-43 mutations, RNA was carried less well along the axon (Alami 2014). In nerves from people with ALS the way back was slower and the way out faster '
      + '(Breuer 1987). Slowed transport is not proven as the cause in people.' },
  { picture: 'v-swelling', shot: 'transport', cues: ['starve'], dur: 3.3, kind: 'human tissue', risk: 'high', sources: ['delisle1984', 'leigh1989'],
    claim: 'One spot of the axon swells up. It is wider than the axon and full of cargo.',
    question: 'The film shows such a swelling only in its ALS half. Is it right to show it as a change that belongs to ALS?',
    doubt: 'Large swellings were seen in the spinal cord of 13 of 22 people with ALS and of 12 of 22 people without it. Where they were present in ALS, there tended to be many more, and people with ALS who had none '
      + 'tended to have lost very many neurons. The authors write that swellings on lower motor neurons appear to be an important feature of ALS in tissue (Delisle & Carpenter 1984). Another study of spinal cord found them as common in normal tissue as in ill '
      + 'tissue (Leigh 1989). We read both only as abstracts and found no size there, so the size is our drawing.' },
  { picture: 'v-swelling-place', shot: 'transport', cues: ['starve'], dur: 3.3, kind: 'human tissue', risk: 'high', sources: ['delisle1984', 'leigh1989'],
    claim: 'The swelling sits far along the axon, in a short bare stretch between two sleeves of myelin.',
    question: 'Is it fair to show a swelling here in ALS, this far away from the cell body?',
    doubt: 'Our two sources looked at the spinal cord, close to the cells. We have none for a swelling this far along the axon.' },
  { picture: 'v-myelin', shot: 'transport', cues: ['starve'], dur: 3.3, kind: 'human', risk: 'high', sources: ['cornblath1992'],
    claim: 'The myelin stays in place around an axon that swells and thins.',
    question: 'Is the myelin drawn in the right state for this moment of ALS, while the axon itself is still there?',
    doubt: 'In nerve tests of 61 people with ALS, conduction rarely fell below 80 % of the lower limit of normal, even in nerves with a weak answer '
      + '(Cornblath 1992). We read that as myelin that is mostly intact. The study did not look at myelin itself. Myelin does break down once its axon has died.' },
  { line: 'n16', kind: 'human tissue', risk: 'medium', sources: ['bruneteau2015', 'masrori2020', 'kern2014', 'kern2017'],
    question: 'Is this line right about a muscle fibre that has just lost its nerve?',
    doubt: 'Without a nerve, strong contraction fails within weeks. That was seen after nerve injury, not in ALS. Contacts often become unreliable '
      + 'before they are lost.' },
  { picture: 'v-let-go', shot: 'withdraw', cues: ['letGo'], from: CUE.letGo - .6, dur: 5.6, kind: 'human tissue', risk: 'high', sources: ['bruneteau2015', 'nijssen2017', 'fischer2004'],
    claim: 'The nerve ending leaves the muscle: still in place, drawing back, further away with an empty groove left on the muscle.',
    question: 'The pictures show the nerve ending drawing back. Is that a fair way to show how the contact is lost in people with ALS?',
    doubt: 'Lost and rebuilt contacts are seen in people. In muscle samples of 9 people with ALS, 45 of 228 junctions (19.7 %) had no nerve ending '
      + 'left, and 104 of the other 183 (56.8 %) looked rebuilt. Four of the nine were long-term survivors (Bruneteau 2015). The way the ending '
      + 'draws back is taken mostly from animals.' },
  { picture: 'v-unanswered', shot: 'withdraw', cues: ['unanswered'], dur: 4.3, kind: 'illustrative', risk: 'medium', sources: ['maselli1993', 'bruneteau2015'],
    claim: 'A last pulse comes down the nerve and stops short. The fibre stays full-sized and does not answer.',
    question: 'Is it right that the fibre is still full-sized at this moment?' },
  { line: 'n17', kind: 'human', risk: 'medium', sources: ['nijssen2017', 'swash2025', 'dengler1990', 'hansen1978', 'yuen1997'],
    question: 'Is "for a time, strength can hold" fair?',
    doubt: 'Compensation differs between muscles and between people.' },
  { picture: 'v-sprout', shot: 'rescue', cues: ['sproutStarts', 'reconnect'], dur: 5.4, kind: 'human', risk: 'medium', sources: ['yuen1997', 'dengler1990', 'tam2003'],
    claim: 'A neighbouring neuron grows new branches to fibres that have lost their nerve.',
    question: 'Is this a fair picture of how a neighbouring neuron takes over muscle fibres?',
    doubt: 'Larger units are measured in people. The growing branches themselves were watched in rats. The branches should be short and local.' },
  { picture: 'v-rescued', shot: 'rescue', cues: ['rescueContracts'], dur: 3, kind: 'human', risk: 'medium', sources: ['dengler1990', 'hansen1978', 'jokela2016'],
    claim: 'The adopted fibres contract with their new neuron.',
    question: 'Are the groups of adopted fibres in this picture of a believable size?',
    doubt: 'After rescue, fibres of one unit lie side by side in groups. In biopsies of people with C9orf72 ALS, large groups were never seen.' },
  { line: 'n18', kind: 'human', risk: 'medium', sources: ['nijssen2017', 'lepine2022', 'swash2025', 'decarvalho2017', 'abraham2020'],
    question: 'Is this line right about what happens when more and more motor neurons are lost?',
    doubt: 'It gives no threshold. Healthy people often have small muscle twitches too, and the line does not say so.' },
  { picture: 'v-loss', shot: 'loss', cues: ['lossBegins'], dur: 3.1, kind: 'human', risk: 'medium', sources: ['dantes1991', 'sleutjes2026', 'martineau2018'],
    claim: 'Motor neurons go dark one after another, some earlier and some later.',
    question: 'Are the motor neurons lost in a believable pattern?',
    doubt: 'The loss should look patchy. One neuron can lose some branches while it grows others.' },
  { picture: 'v-atrophy', shot: 'loss', cues: ['atrophy'], dur: 4.5, kind: 'human tissue', risk: 'medium', sources: ['jokela2016', 'klickovic2025', 'lepine2022'],
    claim: 'Fibres without a nerve become thin, later than they fell silent.',
    question: 'Do these thin fibres look like fibres that have lost their nerve?',
    doubt: 'They should be small and angular, lie in small groups, and become thin later than they fell silent.' },
  { picture: 'v-twitch', shot: 'loss', cues: ['twitch'], dur: 2.4, kind: 'human', risk: 'medium', sources: ['decarvalho2017', 'oliveira2026'],
    claim: 'A muscle twitches by itself.',
    question: 'Does this scene give viewers the right idea of what muscle twitches mean?',
    doubt: 'Twitches are common and mostly harmless in healthy people. The scene could worry a viewer without need.' },
  { line: 'n19', kind: 'human', risk: 'medium', sources: ['feldman2022', 'masrori2020', 'ravits2009', 'wijesekera2009', 'he2022', 'gromicho2020'],
    question: 'Is this line fair about where ALS begins and how it goes on?',
    doubt: 'About 85 % of people start in one region, and in about 3 % breathing is the first problem. "Upper motor neurons degenerate too" could sound '
      + 'as if they were always affected last. The film does not say how long the spread takes. When ALS began in speech or swallowing, other regions followed after a median of 7 months, '
      + 'and 26 of the 96 people reported no second region (He 2022).' },
  { picture: 'v-regions', shot: 'return', cues: ['regionsDim'], dur: 4.8, kind: 'human', risk: 'medium', sources: ['feldman2022', 'ravits2009', 'brettschneider2013', 'gromicho2020'],
    claim: 'The hand goes quiet first, then other parts of the body.',
    question: 'Does this picture give viewers the right idea of how ALS moves through the body?',
    doubt: 'It is one example, not the usual path. The order of the regions is our choice.' },
  { picture: 'v-upper', shot: 'return', cues: ['upperToo'], dur: 4.2, kind: 'human', risk: 'medium', sources: ['feldman2022', 'masrori2020'],
    claim: 'The pathway from the brain dims as well.',
    question: 'Does this scene give viewers the right idea of when upper motor neurons are affected?',
    doubt: 'It appears late in the film. Its label says that they can be affected early, but viewers could still think that upper motor neurons are always affected last.' },
  { line: 'n20', kind: 'human', risk: 'high', sources: ['mead2022', 'masrori2020', 'feldman2022', 'coleman2022'],
    question: 'Does "all along this chain" fit research into protecting the neurons, at every place that is marked in the picture?',
    doubt: 'Many earlier trials failed, and in 2022 some parts of the chain were studied only in the laboratory. At the muscle, some research aims at more strength, not at protecting the neurons. The line should not sound '
      + 'like the promise of a cure.' },
  { picture: 'v-person', shot: 'return', cues: ['stillHere'], from: CUE.stillHere - 1, dur: 4.4, kind: 'illustrative', risk: 'high', sources: [],
    claim: 'The person becomes whole again: first a body of glass, then skin and a raised head.',
    question: 'Is it still clear in the second picture that the person has ALS?',
    doubt: 'The skin returns and the head comes up. A viewer could take that for recovery.' },
  { picture: 'v-still-here', shot: 'return', cues: ['stillHere'], dur: 3.4, kind: 'human', risk: 'medium', sources: ['feldman2022', 'masrori2020'],
    claim: 'The words "The person is still here" are said over a calm, upright figure.',
    question: 'Are these words right for a person with ALS whose thinking or behaviour has changed?',
    doubt: 'Thinking or behaviour changes in 35 to 50 % of people with ALS.' },
  { picture: 'v-way-in', shot: 'return', cues: ['wayIn'], dur: 6.8, kind: 'illustrative', risk: 'high', sources: ['feldman2022', 'coleman2022'],
    claim: 'Five rings of warm light come on in the body, one after another. Each has a name, and a heading at the side says what the rings mark.',
    question: 'Will viewers understand that these rings stand for places of research, not for treatments that work today?',
    doubt: 'The picture must not promise a cure. The five places are examples of where research is active.' },
  { picture: 'v-end', shot: 'return', cues: ['endCard'], dur: DURATION - CUE.endCard, kind: 'illustrative', risk: 'low', sources: [],
    claim: 'End card: an illustration, not to scale and not medical advice.',
    question: 'Is this card enough as it is?',
    doubt: 'It could also point to a patient organisation.' },
  { picture: 'v-order', shot: 'stress', cues: [], from: ALS_PART.from, dur: ALS_PART.to - ALS_PART.from,
    kind: 'hypothesis', risk: 'high', sources: ['coleman2022', 'swash2025'],
    claim: 'The order of the whole second half: title, clumps, energy, support cells, transport, lost contact, new branches, loss.',
    question: 'Do these scenes, one after the other, give viewers the right idea of what is known about the order of these steps in ALS?',
    doubt: 'The real order is not known, differs between people, and the steps overlap. Whether trouble starts in the brain, the cell or at the muscle '
      + 'is debated. The pictures alone look like a fixed order. Only the title and one line of the narration say that it is not known.' },
];

// ---- from entries to checks --------------------------------------------------------------------------------
/** The narration that belongs to a stretch of the film: every line that runs meanwhile (half a second at the edges does not count) and the lines in `also`. Where nobody speaks: the line before. */
export function narrationAt(from, to, also = []) {
  const L = LINES.filter(l => also.includes(l.id) || (l.at < to - .5 && l.by > from + .5)); return (L.length ? L : LINES.filter(l => l.by <= from + .5).slice(-1)).map(l => l.text);
}
/** The narration at this point as the reviewer gets it. `seen` knows better than the script: null there = the recorded voice says something else. */
const heard = c => (c.seen?.narration === undefined ? c.narration : c.seen.narration) || [];
/** Short code for exactly what a reviewer has in front of them at one point: the claim, what it rests on, the question, the sources, the narration, the words on screen and the pictures. Anything else, another code. */
export function codeOf(c) {
  const seen = [...heard(c), '', ...(c.seen ? [...c.seen.screen, ...byName(c.seen.pictures).flat()] : ['nothing seen'])];
  const text = [c.claim, c.kind, c.basis || '', c.question, ...(c.refs || []).map(r => `${r.title} ${r.url}`), ...seen].join('\n').replace(/\s+/g, ' ');
  let h = 0x811c9dc5; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193); return (h >>> 0).toString(16).padStart(8, '0');
}
const byName = o => Object.entries(o || {}).sort((a, b) => (a[0] < b[0] ? -1 : 1)), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const answersOf = c => [c.review || []].flat().filter(Boolean);
/** Is everything known that a reviewer has to judge today? One picture for each step, each with its fingerprint, and the narration. No picture, or one that was not drawn: no. A text of the app needs only itself. */
export function isSeen(c) {
  if (c.of === 'text') return !!c.claim; const P = Object.values(c.seen?.pictures || {}); return P.length > 0 && P.every(Boolean) && P.length === (c.seen.steps ?? P.length) && heard(c).length > 0;
}
/** What a reviewer saw at this point, in the form in which REVIEWS keeps it. */
export const recordOf = (c, answer = {}) => ({ ...answer, code: codeOf(c), question: c.question, screen: c.seen.screen, narration: heard(c), pictures: c.seen.pictures });
/** What is different today from what this answer was given for. Empty = nothing. */
export function changedSince(c, r) {
  const out = []; if (r.question !== c.question) out.push('the question'); if (!same(r.screen, c.seen?.screen)) out.push('the words on screen'); if (!same(r.narration, heard(c))) out.push('the narration'); if (!same(byName(r.pictures), byName(c.seen?.pictures))) out.push('the pictures');
  return out.length || r.code === codeOf(c) ? out : ['the claim or its sources'];
}
/** Is this the full name of a person, as far as a program can tell? Not initials, a title alone or a placeholder. It also runs inside the review page, so it uses nothing from this file. */
export function named(s) {
  const x = String(s ?? '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().concat(' ').replace(/^((dr|prof|professor|doctor|med|mr|mrs|ms|miss|herr|frau) )+/i, '').trim();
  return /\p{L}{2}/u.test(x) && !/^(\p{Lu} ?){1,3}$/u.test(x) && !/^((name|role)\b.*|tests?|tester|testing|n ?a|none|no name|nobody|somebody|someone|anon|anonym|anonymous|unknown|unbekannt|reviewer|clinician|neurologist|physician|expert|researcher|me|myself|user|guest|xx+|abc|asdf)$/i.test(x);
}
/** The calendar day so many hours from now. It is never the same day everywhere on Earth, so nobody is refused for living far away. */
export const dayIn = hours => new Date(Date.now() + hours * 36e5).toISOString().slice(0, 10);
const FIRST = '2026-12-24';                                                                                     // no page of today's kind is older. A record from a newer page brings its own day along, as `made`
/** What an answer still needs before it can count, or [] . A real day of the calendar, not in the future and not before the page was made, and the full name of a person. */
export function lacks(r, verdict = true) {
  const [, y, m, d] = (/^(20\d\d)-(\d\d)-(\d\d)$/.exec(r?.date || '') || []).map(Number), day = new Date(Date.UTC(y, m - 1, d)), made = [FIRST, r?.made || ''].sort()[1], out = [];
  if (!named(r?.by)) out.push(line(r?.by) ? `a name written in full (it says "${line(r.by)}")` : 'a name'); if (!(day.getUTCMonth() === m - 1 && day.getUTCDate() === d)) out.push('a real date, like 2027-01-15'); else if (r.date > dayIn(14)) out.push(`a real date (${r.date} is in the future)`); else if (r.date < made) out.push(`a real date (${r.date} is before the page was made)`);
  if (verdict && !verdictOf(r) && !untold(r)) out.push('a verdict'); return out;
}
const line = s => String(s ?? '').replace(/\s+/g, ' ').replace(/\|/g, '/').trim(), who = r => [r.by, r.role].map(x => line(x).toLowerCase()).join('|');
/** The verdict as VERDICTS spells it. null = something else, for example "No" from a paper sheet: it stays open until somebody has read it. The page writes 'no answer' for a note without a tick. */
const verdictOf = r => { const v = line(r?.verdict).toLowerCase(); return VERDICTS.includes(v) ? v : null; }, untold = r => line(r?.verdict).toLowerCase() === 'no answer' && !!line(r.note);
/** A note that somebody has to read. Only these few words need no reader. */
const says = r => !!line(r.note) && !/^(ok|okay|fine|good|no changes?( needed)?)[.!]?$/i.test(line(r.note));
/** Does this answer wait for somebody? A no, a demanded change, a note, or a verdict that nobody knows. */
const waits = r => says(r) || !['correct', 'cannot judge'].includes(verdictOf(r)), answered = r => !lacks(r.answered, false).length && !!line(r.answered.note);
const told = r => `${line(r.by) || 'Somebody'}${r.role ? ` (${line(r.role)})` : ''} answered "${line(r.verdict)}" on ${line(r.date) || 'an unknown day'}${r.note ? ` (${line(r.note)})` : ''}`;
/** Where a point stands: 'approved', 'blocked' or 'open', and in plain words why. Everything that is not a clear yes to exactly what is there today is open. An objection stays until somebody has answered it. */
export function stateOf(c) {
  const A = answersOf(c), last = A[A.length - 1]; if (!last) return { state: 'open', why: 'nobody has answered it yet' };
  const changed = r => changedSince(c, r).join(' and '), since = r => (c.of !== 'text' && r.pictures && !Object.keys(r.pictures).length ? 'this was said without seeing the pictures' : `${changed(r)} changed after that`), today = isSeen(c), now = r => today && !changed(r), yes = A.filter(r => now(r) && verdictOf(r) === 'correct' && (!says(r) || answered(r)) && !lacks(r).length);
  const against = A.filter(r => waits(r) && !answered(r) && !yes.some(y => who(y) === who(r) && (now(r) ? y.date > r.date : y.date >= r.date))), next = r => verdictOf(r) === 'correct with change' ? 'Make the change, then ask again' : line(r.note) ? `This note has not been read yet, so nothing is approved. Read it and add "answered" to its entry, or make the change and ask again` : `"${line(r.verdict)}" is none of the four answers. Ask what was meant`, list = L => L.map(told).join('. '), done = A.filter(answered).map(r => `. ${yes.includes(r) ? 'The note was read by ' : `Answered: ${told(r)}. `}${line(r.answered.by)} on ${line(r.answered.date)}: ${line(r.answered.note)}`).join('');
  if (!today) return { state: 'open', against, why: `${list(against.length ? against : [last])}, but the pictures or the narration of today are not known, so nobody knows whether that still fits` };
  const no = against.filter(r => now(r) && verdictOf(r) === 'wrong'), but = against.filter(now), old = against.filter(r => !now(r));
  if (no.length) return { state: 'blocked', against, why: `${list(no)}. The film has to change here${done}` };
  if (but.length) return { state: 'open', against, why: `${list(but)}. ${[...new Set(but.map(next))].join('. ')}${done}` };
  if (old.length) return { state: 'open', against, old: old[0], why: `needs a new review: ${old.map(r => `${told(r)}, but ${since(r)}`).join('. ')}. Nobody has answered this yet${yes.length ? `. Since then ${list(yes)}` : ''}${done}` };
  if (yes.length) return { state: 'approved', against, notes: A.filter(r => now(r) && line(r.note)), why: list(yes) + done };
  const cannot = A.find(r => now(r) && verdictOf(r) === 'cannot judge'), bare = A.find(r => now(r) && lacks(r).length); if (cannot) return { state: 'open', against, why: `${told(cannot)}. Ask somebody else${done}` };
  if (bare) return { state: 'open', against, why: `${told(bare)}, but this cannot count without ${lacks(bare).join(' and ')}${done}` };
  return { state: 'open', against, old: last, why: changed(last) && !answered(last) ? `needs a new review: ${told(last)}, but ${since(last)}${done}` : `needs a new review: the objection has been answered, now somebody has to look again${done}` };
}
export const isApproved = c => stateOf(c).state === 'approved';
/** Approved points where somebody wrote something all the same, whatever the verdict: [[id, note, and who has read it]]. Nobody should have to find them by chance. */
export const notesOf = list => list.flatMap(c => (stateOf(c).notes || []).map(r => [c.id, `${line(r.by)}${verdictOf(r) === 'correct' ? '' : ` ("${line(r.verdict)}")`}: ${line(r.note)}${answered(r) ? ` (read by ${line(r.answered.by)} on ${line(r.answered.date)}: ${line(r.answered.note)})` : ''}`]));
/** The state of many points in one sentence. */
export function stateLine(list) {
  const n = s => list.filter(c => stateOf(c).state === s).length;
  return `${n('approved')} of ${list.length} points approved, ${n('blocked')} blocked, ${n('open')} open.${list.some(c => answersOf(c).some(r => !lacks(r).length)) ? '' : ' No clinician has checked this film yet.'}`;
}

const sourcesOf = keys => keys.map(k => { if (!REFS[k]) throw new Error(`references.js: unknown source "${k}"`); return { ...REFS[k] }; });
export const reviewOf = id => [REVIEWS[id] || []].flat();
const shotAt = t => SHOTS.find(s => t >= s.start && t < s.end) || SHOTS[SHOTS.length - 1];

function fromEntry({ line, picture, shot, cues = [], from = CUE[cues[0]], dur, claim, kind, risk, sources, question, doubt = '', also = [] }) {
  const id = line || picture, common = { id, kind, risk, question, doubt, cues, also, refs: sourcesOf(sources), review: reviewOf(id) };
  if (picture) return { ...common, of: 'picture', shot, scene: SCENE_OF[shot], from, to: from + dur, claim, narration: narrationAt(from, from + dur, also) };
  const l = LINES.find(l => l.id === line), s = shotAt(l.at).id; return { ...common, of: 'voice', line, shot: s, scene: SCENE_OF[s], from: l.at, to: l.by, claim: l.text, narration: narrationAt(l.at, l.by, [line, ...also]) };
}

/** The time-scale notes are claims as well. */
const NOTE_KIND = {
  human: 'human', textbook: 'textbook', mouse: 'mouse', 'human tissue': 'human tissue', 'mostly animals and cells': 'cells', 'human speed, model spacing': 'illustrative',
};
const NOTE_QUESTION = {
  illness: 'The note stands over a single nerve cell. Will viewers still understand correctly what takes "months to years"?',
  clumping: 'Is it right to say that nobody knows how long TDP-43 takes to clump in a motor neuron of a person?',
  stalling: 'Is it right to say that nobody knows how long transport in an axon takes to slow down in people with ALS?',
  'letting-go': 'Is it right to say that nobody knows how long one nerve ending takes to let go of its muscle fibre in people with ALS?',
  'new-branches': 'The note stands beside a few growing branches. Will viewers still understand correctly what takes "months"?',
  loss: 'Does this note tell viewers correctly how long a muscle like this one takes to lose its motor units in ALS?',
};
const OTHER_NOTE = { disease: 'Does this note give viewers the right idea of how long this step takes in people with ALS?', signal: 'Is this the right order of size in a person?', transport: 'Is this the right order of size in a person?' };
function fromNote(n) {
  const id = 'time-' + n.id, ill = n.kind === 'disease';
  return {
    id, of: 'time note', shot: n.shot, scene: SCENE_OF[n.shot], from: n.from, to: n.to, claim: n.text, narration: narrationAt(n.from, n.to), kind: NOTE_KIND[n.species], refs: n.refs.map(r => ({ ...r })), cues: [], basis: n.why,
    risk: ill ? 'high' : n.scale !== null ? 'low' : 'medium', question: NOTE_QUESTION[n.id] || OTHER_NOTE[n.kind], review: reviewOf(id),
  };
}

/** Everything to check, in film order. */
export const CHECKS = [...LIST.map(fromEntry), ...TIMES.map(fromNote)].sort((a, b) => a.from - b.from || (a.id < b.id ? -1 : 1));

// ---- checks on the checks -----------------------------------------------------------------------------------
/** What is wrong with the answers to one point, in plain words. */
export function faultsOf(c) {
  const out = []; for (const v of [c.review || []].flat()) {
    if (lacks(v).length) out.push(`a review needs a name, a real date and a verdict. Missing: ${lacks(v).join(', ')}`); const without = v.pictures && !Object.keys(v.pictures).length && c.of !== 'text';
    if (!v.code || !v.question || !Array.isArray(v.screen) || !Array.isArray(v.narration) || !v.pictures) out.push('the review does not say what was judged. Copy the whole entry, with code, question, screen, narration and pictures'); else if (without) out.push('was answered on the page without pictures. That can object, but not approve');
    if (/wrong|with change/.test(verdictOf(v)) && !line(v.note)) out.push(`"${v.verdict}" needs a note that says what to change`); if (v.answered && !answered(v)) out.push('the answer to an objection needs a name, a real date and a note that says what was done');
  }
  const s = stateOf(c); if (s.old) out.push(s.why); return out;
}
/** A list of problems in plain words. Empty = every line, shot and story beat is covered and every entry is complete. It says nothing about whether the science is right. */
export function validate(list = CHECKS) {
  const bad = [], ids = new Set(), say = (c, m) => bad.push(`${c.id || '(no id)'}: ${m}`);
  for (const c of list) {
    if (!c.id || ids.has(c.id)) say(c, 'id is missing or used twice'); ids.add(c.id);
    const s = SHOTS.find(s => s.id === c.shot); if (!s) say(c, `unknown shot ${c.shot}`); if (!SCENES.includes(c.scene)) say(c, `unknown scene ${c.scene}`); if (s && !(c.from >= s.start && c.from < s.end)) say(c, 'does not start inside its shot');
    if (!(c.from < c.to && c.from >= 0 && c.to <= DURATION)) say(c, `bad times ${c.from} to ${c.to}`); if (!KIND_NAMES.includes(c.kind)) say(c, `unknown kind ${c.kind}`); if (!['low', 'medium', 'high'].includes(c.risk)) say(c, `unknown risk ${c.risk}`);
    if (!c.claim || c.claim.length < 8) say(c, 'claim is missing'); if (!/^[^?]+\?$/.test(c.question || '')) say(c, 'ask one question, and end with it'); if (/victim|sufferer|suffers from|battle|strikes/i.test(c.claim + c.question + c.doubt)) say(c, 'use "people with ALS" and calm words');
    if (!Array.isArray(c.refs)) { say(c, 'refs is missing'); continue; } if (!c.refs.length && c.kind !== 'illustrative') say(c, 'has no source');
    for (const r of c.refs) { let u = null; try { u = new URL(r.url); } catch { /* reported below */ } if (!u || u.protocol !== 'https:' || !u.hostname.includes('.') || /\s/.test(r.url)) say(c, `bad url ${r.url}`); if (!r.title) say(c, 'source without a title'); if (!['verified', 'abstract-only', 'unverified'].includes(r.status)) say(c, `unknown status ${r.status}`); }
    if (c.risk === 'low' && c.kind !== 'illustrative' && !c.refs.some(r => r.status === 'verified')) say(c, 'low risk needs at least one source that was opened');
    if (!c.review) say(c, 'review is missing'); for (const f of faultsOf(c)) say(c, f);
    if (c.of === 'picture' && /\blabel/i.test(c.claim || '')) say(c, 'the claim copies a label. Leave it out: the page reads the words on screen from the film');
    const film = [c.of === 'picture' ? '' : c.claim, ...heard(c), ...(c.seen?.screen || [])].join(' ').toLowerCase();
    for (const [, q] of `${c.question || ''} ${c.doubt || ''} ${c.of === 'picture' ? c.claim : ''}`.matchAll(/"([^"]+)"/g)) if (!film.includes(q.toLowerCase())) say(c, `the question quotes "${q}", which the film does not say`);
  }
  for (const l of LINES) { const c = list.find(c => c.line === l.id); if (!c) bad.push(`line ${l.id} has no check`); else if (c.claim !== l.text) bad.push(`line ${l.id}: the check has other words than the film`); }
  for (const s of SHOTS) if (!list.some(c => c.shot === s.id && c.of === 'picture')) bad.push(`shot ${s.id} has no picture check`);
  for (const k in CUE) if (!NO_CLAIM.includes(k) && !list.some(c => c.cues?.includes(k))) bad.push(`story beat ${k} has no check`);
  for (const c of list) for (const k of c.cues || []) if (!(k in CUE)) say(c, `unknown story beat ${k}`);
  for (const n of TIMES) if (!list.some(c => c.id === 'time-' + n.id)) bad.push(`time note ${n.id} has no check`);
  for (const id in REVIEWS) if (!ids.has(id) && !OUTSIDE.includes(id)) bad.push(`review for ${id}, which does not exist`);
  return bad;
}

// ---- the sheet for the reviewer ----------------------------------------------------------------------------
const clock = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, STATUS = { verified: 'text opened', 'abstract-only': 'abstract only', unverified: 'NOT confirmed' };
let TODAY = null;
/** today() in tools/review-packet.js leaves its list here, with the words and pictures of today, so that the sheet and part=state can never say two different things. */
export const useToday = list => (TODAY = list);
/** A review sheet in Markdown. Options: risk ('high'), shot ('stress'), list (your own selection). */
export function toMarkdown({ risk, shot, list = TODAY || CHECKS } = {}) {
  const L = list.filter(c => (!risk || c.risk === risk) && (!shot || c.shot === shot)), n = f => L.filter(f).length, o = [], blind = L.some(c => !c.seen && answersOf(c).length), noted = notesOf(L);
  o.push('# The Message: fact-check sheet', '', 'A 3.5 minute illustrated film about one motor neuron, in health and in ALS. It is a showcase for general viewers. It is not medical advice and not a study tool.', '',
    `**State of this sheet:** ${blind ? 'not known here. There are answers, but the words and pictures of today have not been read. Run today() of tools/review-packet.js first.' : stateLine(L)}`, '', ...(noted.length ? ['**Approved, but with a note:**', ...noted.map(([id, x]) => `- ${id}: ${x}`), ''] : []),
    'For each point, please choose one answer. *Correct* means: right as it is. *Correct with change* means: the idea is right, but something has to change first. *Wrong* means: this misleads. *Cannot judge* leaves the point open for somebody else. Please say in the note what should change. We read every note before a *Correct* counts.', '',
    'Please answer first and read the part "after your answer" later: it holds our sources and our own doubts. Sources show how far the makers got: *text opened*, *abstract only* or *NOT confirmed*. The code of a point stands for its exact words and pictures: please keep it with your answer. A point with pictures of its own is easier to answer on the page docs/review/high-risk-review.html.', '',
    `Points: ${n(c => c.risk === 'high')} high risk, ${n(c => c.risk === 'medium')} medium, ${n(c => c.risk === 'low')} low. "Risk" is the makers' guess of how easily the point could mislead.`, '', 'Reviewer (name in full): ______________________  Role: ______________________  Date: ____________', '');
  const top = L.filter(c => c.risk === 'high'); if (top.length && !risk) o.push('**Short of time? Start with these:** ' + top.map(c => c.id).join(', '), '');
  for (const s of SHOTS) {
    const Q = L.filter(c => c.shot === s.id); if (!Q.length) continue; o.push(`## ${s.title} (${clock(s.start)} to ${clock(s.end)})`, '');
    for (const c of Q) {
      const s = stateOf(c), ok = s.state === 'approved'; o.push(`### ${c.id} | ${clock(c.from)} | ${c.of} | risk: ${c.risk} | ${isSeen(c) ? 'code ' + codeOf(c) : 'no code yet, its pictures have to be drawn first'}`, '', `> ${c.claim}`, '');
      if (c.seen) o.push(`- Words on screen: ${c.seen.screen.join(' / ') || 'only the caption of the narration'}`); if (c.of !== 'voice' || heard(c).length > 1) o.push(`- Narration around this moment: ${heard(c).join(' ') || 'not known'}`); o.push(`- **Question:** ${c.question}`);
      if (answersOf(c).length) o.push(`- **${s.state[0].toUpperCase() + s.state.slice(1)}:** ${s.why}`); if (!ok) o.push(`- Verdict: ${VERDICTS.map(x => '[ ] ' + x).join('   ')}`, '- Note: ');
      o.push(`- After your answer: rests on ${c.kind}.${c.doubt ? ' ' + c.doubt : ''}${c.basis ? ' ' + c.basis : ''}`, ...(c.refs.length ? c.refs.map(r => `- Source (${STATUS[r.status]}): [${r.title}](${r.url})`) : ['- Source: none, this is a drawing choice']), '');
    }
  }
  return o.join('\n');
}
