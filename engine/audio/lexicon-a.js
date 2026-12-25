// Soma engine, voice A: from written text to phonemes.
//   tokenize(text)  -> [{ word, phones:['HH','AE1',...], weak, brk, mark }]   everything the synthesizer needs to know about the text
//   pronounce(word) -> ['HH','AE1','N','D']                                   dictionary, then suffix rules, then letter-to-sound rules
// Phonemes are ARPAbet. A vowel carries its stress: 1 main, 2 second, 0 none. To fix how a word sounds, edit LEX: nothing else has to change.

/** Hand-made dictionary. One line per word family: "word PHONES". */
const RAW = `
a AH0|an AE0 N|the DH AH0|and AE0 N D|or AO0 R|but B AH0 T|of AH0 V|to T UW0|in IH0 N|into IH1 N T UW0|on AA0 N|at AE0 T|as AE0 Z|by B AY1|for F AO0 R|from F R AH0 M|with W IH0 DH
is IH0 Z|are AA0 R|was W AH0 Z|were W ER0|be B IY0|been B IH0 N|am AE0 M|has HH AE0 Z|have HH AE0 V|had HH AE0 D|can K AE0 N|may M EY0|will W IH0 L|would W UH0 D|could K UH0 D|should SH UH0 D|do D UW1|does D AH1 Z
it IH0 T|its IH0 T S|it's IH0 T S|he HH IY0|she SH IY0|we W IY0|you Y UW0|your Y AO0 R|they DH EY0|them DH EH0 M|their DH EH0 R|his HH IH0 Z|her HH ER0|our AW0 ER0|my M AY0|me M IY0|us AH0 S|i AY1
this DH IH1 S|that DH AE0 T|these DH IY1 Z|those DH OW1 Z|there DH EH1 R|here HH IH1 R|then DH EH1 N|than DH AE0 N|when W EH0 N|where W EH0 R|while W AY0 L|what W AH1 T|who HH UW1|why W AY1|how HH AW1|which W IH0 CH|if IH0 F|so S OW0|not N AA1 T|no N OW1|yes Y EH1 S|now N AW1|just JH AH1 S T|too T UW1|very V EH1 R IY0|only OW1 N L IY0|also AO1 L S OW0|because B IH0 K AH0 Z
abandoned AH0 B AE1 N D AH0 N D|acetylcholine AH0 S IY2 T AH0 L K OW1 L IY2 N|affect AH0 F EH1 K T|affected AH0 F EH1 K T IH0 D|all AO1 L|along AH0 L AO1 NG|always AO1 L W EY2 Z|amyotrophic EY2 M AY2 AH0 T R OW1 F IH0 K|answer AE1 N S ER0|answers AE1 N S ER0 Z|apart AH0 P AA1 R T|arm AA1 R M|around AH0 R AW1 N D|axon AE1 K S AA2 N|axons AE1 K S AA2 N Z
become B IH0 K AH1 M|becomes B IH0 K AH1 M Z|body B AA1 D IY0|brain B R EY1 N|branch B R AE1 N CH|branches B R AE1 N CH IH0 Z|breathe B R IY1 DH|breath B R EH1 TH|bring B R IH1 NG|bringing B R IH1 NG IH0 NG|butterfly B AH1 T ER0 F L AY2
call K AO1 L|called K AO1 L D|calls K AO1 L Z|care K EH1 R|carry K EH1 R IY0|carries K EH1 R IY0 Z|case K EY1 S|cases K EY1 S IH0 Z|cause K AO1 Z|cell S EH1 L|cells S EH1 L Z|chain CH EY1 N|change CH EY1 N JH|chemical K EH1 M IH0 K AH0 L|chemistry K EH1 M IH0 S T R IY0|close K L OW1 Z|closes K L OW1 Z IH0 Z|clump K L AH1 M P|clumps K L AH1 M P S|come K AH1 M|comes K AH1 M Z|command K AH0 M AE1 N D|commands K AH0 M AE1 N D Z|connection K AH0 N EH1 K SH AH0 N|contact K AA1 N T AE2 K T|contacts K AA1 N T AE2 K T S|contract K AH0 N T R AE1 K T|cord K AO1 R D|cover K AH1 V ER0|cross K R AO1 S|crosses K R AO1 S IH0 Z
delivery D IH0 L IH1 V ER0 IY0|deliveries D IH0 L IH1 V ER0 IY0 Z|debate D IH0 B EY1 T|debated D IH0 B EY1 T IH0 D|disease D IH0 Z IY1 Z|down D AW1 N|electric IH0 L EH1 K T R IH0 K|end EH1 N D|ending EH1 N D IH0 NG|enough IH0 N AH1 F|every EH1 V R IY0|fall F AO1 L|falter F AO1 L T ER0|far F AA1 R|feed F IY1 D|fibre F AY1 B ER0|fibres F AY1 B ER0 Z|fiber F AY1 B ER0|fire F AY1 ER0|fires F AY1 ER0 Z|first F ER1 S T|foot F UH1 T|forty F AO1 R T IY0|front F R AH1 N T
gap G AE1 P|go G OW1|goes G OW1 Z|grey G R EY1|gray G R EY1|grow G R OW1|grows G R OW1 Z|hand HH AE1 N D|hands HH AE1 N D Z|happen HH AE1 P AH0 N|happens HH AE1 P AH0 N Z|haul HH AO1 L|hauling HH AO1 L IH0 NG|hear HH IH1 R|hears HH IH1 R Z|heart HH AA1 R T|hold HH OW1 L D|holds HH OW1 L D Z|home HH OW1 M|human HH Y UW1 M AH0 N|hungry HH AH1 NG G R IY0|inside IH2 N S AY1 D
lateral L AE1 T ER0 AH0 L|leap L IY1 P|leaps L IY1 P S|leave L IY1 V|leaves L IY1 V Z|leg L EH1 G|let L EH1 T|lets L EH1 T S|life L AY1 F|like L AY1 K|live L IH1 V|living L IH1 V IH0 NG|long L AO1 NG|look L UH1 K|looking L UH1 K IH0 NG|looks L UH1 K S|lose L UW1 Z|lost L AO1 S T|lower L OW1 ER0|make M EY1 K|matter M AE1 T ER0|message M EH1 S IH0 JH|messages M EH1 S IH0 JH IH0 Z|more M AO1 R|most M OW1 S T|motor M OW1 T ER0|motors M OW1 T ER0 Z|move M UW1 V|movement M UW1 V M AH0 N T|muscle M AH1 S AH0 L|muscles M AH1 S AH0 L Z|myelin M AY1 AH0 L IH0 N
near N IH1 R|nearby N IH2 R B AY1|nearly N IH1 R L IY0|neighbour N EY1 B ER0|neighbor N EY1 B ER0|nerve N ER1 V|nerves N ER1 V Z|neuron N UH1 R AA2 N|neurons N UH1 R AA2 N Z|never N EH1 V ER0|new N UW1|nucleus N UW1 K L IY0 AH0 S|often AO1 F AH0 N|once W AH1 N S|one W AH1 N|other AH1 DH ER0|people P IY1 P AH0 L|pace P EY1 S|person P ER1 S AH0 N|pick P IH1 K|picks P IH1 K S|place P L EY1 S|power P AW1 ER0|protein P R OW1 T IY2 N|prove P R UW1 V|proven P R UW1 V AH0 N|pull P UH1 L|pulse P AH1 L S
react R IY0 AE1 K T|release R IH0 L IY1 S|releases R IH0 L IY1 S IH0 Z|remarkable R IH0 M AA1 R K AH0 B AH0 L|researcher R IY1 S ER2 CH ER0|researchers R IY1 S ER2 CH ER0 Z|rest R EH1 S T|result R IH0 Z AH1 L T|results R IH0 Z AH1 L T S|said S EH1 D|sclerosis S K L ER0 OW1 S IH0 S|second S EH1 K AH0 N D|signal S IH1 G N AH0 L|simple S IH1 M P AH0 L|single S IH1 NG G AH0 L|slow S L OW1|slower S L OW1 ER0|slowly S L OW1 L IY0|some S AH1 M|something S AH1 M TH IH2 NG|speak S P IY1 K|spine S P AY1 N|spinal S P AY1 N AH0 L|spread S P R EH1 D|spreads S P R EH1 D Z|stall S T AO1 L|start S T AA1 R T|starts S T AA1 R T S|step S T EH1 P|still S T IH1 L|story S T AO1 R IY0|strength S T R EH1 NG K TH|supply S AH0 P L AY1|supplies S AH0 P L AY1 Z|support S AH0 P AO1 R T|surviving S ER0 V AY1 V IH0 NG|synapse S IH1 N AE2 P S
take T EY1 K|takes T EY1 K S|thin TH IH1 N|thing TH IH1 NG|thousand TH AW1 Z AH0 N D|thousands TH AW1 Z AH0 N D Z|through TH R UW1|time T AY1 M|tiny T AY1 N IY0|together T AH0 G EH1 DH ER0|track T R AE1 K|tracks T R AE1 K S|under AH1 N D ER0|underneath AH2 N D ER0 N IY1 TH|unit Y UW1 N IH0 T|up AH1 P|upper AH1 P ER0|voice V OY1 S|walk W AO1 K|whether W EH1 DH ER0|waste W EY1 S T|watch W AA1 CH|water W AO1 T ER0|way W EY1|weak W IY1 K|wire W AY1 ER0|wires W AY1 ER0 Z|without W IH0 TH AW1 T|word W ER1 D|work W ER1 K|world W ER1 L D|wrapped R AE1 P T
zero Z IH1 R OW0|two T UW1|three TH R IY1|four F AO1 R|five F AY1 V|six S IH1 K S|seven S EH1 V AH0 N|eight EY1 T|nine N AY1 N|ten T EH1 N|eleven IH0 L EH1 V AH0 N|twelve T W EH1 L V|thirteen TH ER2 T IY1 N|fourteen F AO2 R T IY1 N|fifteen F IH2 F T IY1 N|sixteen S IH2 K S T IY1 N|seventeen S EH2 V AH0 N T IY1 N|eighteen EY2 T IY1 N|nineteen N AY2 N T IY1 N|twenty T W EH1 N T IY0|thirty TH ER1 T IY0|fifty F IH1 F T IY0|sixty S IH1 K S T IY0|seventy S EH1 V AH0 N T IY0|eighty EY1 T IY0|ninety N AY1 N T IY0|hundred HH AH1 N D R AH0 D|percent P ER0 S EH1 N T|point P OY1 N T`;
export const LEX = Object.fromEntries(RAW.trim().split(/[|\n]/).map(l => { const [w, ...p] = l.trim().split(/\s+/); return [w, p]; }));

/** How single letters are read aloud: "A L S". */
export const LETTERS = Object.fromEntries('A EY1|B B IY1|C S IY1|D D IY1|E IY1|F EH1 F|G JH IY1|H EY1 CH|I AY1|J JH EY1|K K EY1|L EH1 L|M EH1 M|N EH1 N|O OW1|P P IY1|Q K Y UW1|R AA1 R|S EH1 S|T T IY1|U Y UW1|V V IY1|W D AH1 B AH0 L Y UW0|X EH1 K S|Y W AY1|Z Z IY1'.split('|').map(l => { const [w, ...p] = l.split(' '); return [w, p]; }));

/** Words that normally carry no pitch accent. */
const WEAK = new Set('a an the and or but of to in into on at as by for from with is are was were be been am has have had can may will would could should it its it\'s he she we you your they them their his her our my me us i that than when where while which if so because'.split(' '));

// ---- letter-to-sound --------------------------------------------------------------------------
// [left context, letters, right context, phones]. First match wins. Contexts are regular expressions tested against the text before and after.
const V = '[aeiouy]', C = '[bcdfghjklmnpqrstvwxz]';
const RULES = [
  ['^', 'kn', '', 'N'], ['^', 'gn', '', 'N'], ['^', 'wr', '', 'R'], ['^', 'ps', '', 'S'], ['^', 'pn', '', 'N'], ['^', 'x', '', 'Z'], ['^', 'wh', 'o', 'HH'], ['', 'wh', '', 'W'],
  ['', 'tion', '', 'SH AH0 N'], ['', 'ssion', '', 'SH AH0 N'], ['', 'sion', '', 'ZH AH0 N'], ['', 'cian', '', 'SH AH0 N'], ['', 'cial', '', 'SH AH0 L'], ['', 'tial', '', 'SH AH0 L'], ['', 'cious', '', 'SH AH0 S'], ['', 'tious', '', 'SH AH0 S'], ['', 'ture', '$', 'CH ER0'], ['', 'sure', '$', 'ZH ER0'],
  [V, 'ous', '$', 'AH0 S'], ['', 'ious', '$', 'IY0 AH0 S'], ['', 'ous', '$', 'AH0 S'], ['.', 'able', '$', 'AH0 B AH0 L'], ['.', 'ible', '$', 'AH0 B AH0 L'], ['.', 'ment', '', 'M AH0 N T'], ['.', 'ness', '$', 'N AH0 S'], ['.', 'less', '$', 'L AH0 S'], ['.', 'ful', '$', 'F AH0 L'], ['.', 'age', '$', 'IH0 JH'], ['..', 'ic', '$', 'IH0 K'], ['..', 'al', '$', 'AH0 L'], ['..', 'an', '$', 'AH0 N'], ['..', 'on', '$', 'AH0 N'], ['..', 'en', '$', 'AH0 N'], ['..', 'us', '$', 'AH0 S'], ['..', 'um', '$', 'AH0 M'], ['..', 'or', '$', 'ER0'], ['..', 'er', '$', 'ER0'], ['..', 'ar', '$', 'ER0'], ['..', 'ive', '$', 'IH0 V'], ['..', 'ine', '$', 'IY2 N'], ['..', 'ate', '$', 'EY2 T'], ['..', 'y', '$', 'IY0'],
  ['', 'tch', '', 'CH'], ['', 'sch', '', 'S K'], ['', 'ch', 'r', 'K'], ['', 'ch', '', 'CH'], ['', 'sh', '', 'SH'], ['', 'ph', '', 'F'], ['', 'th', '(er|e$|en$)', 'DH'], ['', 'th', '', 'TH'], ['', 'ng', '$', 'NG'], ['', 'ng', C, 'NG'], ['', 'nk', '', 'NG K'], ['', 'ng', '', 'NG G'], ['', 'dge', '', 'JH'], ['', 'ck', '', 'K'], ['', 'qu', '', 'K W'], ['', 'mb', '$', 'M'], ['', 'mn', '$', 'M'],
  ['', 'ought', '', 'AO1 T'], ['', 'aught', '', 'AO1 T'], ['', 'ough', '', 'AH1 F'], ['', 'eigh', '', 'EY1'], ['', 'igh', '', 'AY1'], ['', 'gh', '', ''], ['', 'eer', '', 'IH1 R'], ['', 'ear', C, 'ER1'], ['', 'ear', '', 'IH1 R'], ['', 'air', '', 'EH1 R'], ['', 'oor', '', 'AO1 R'], ['', 'our', '', 'AO1 R'], ['', 'oar', '', 'AO1 R'],
  ['', 'ar', 'r', 'AE1'], ['', 'are', '$', 'EH1 R'], ['', 'ire', '$', 'AY1 ER0'], ['', 'ore', '$', 'AO1 R'], ['', 'ere', '$', 'IH1 R'], ['', 'ure', '$', 'Y UH1 R'], ['w', 'ar', '', 'AO1 R'], ['w', 'or', '', 'ER1'], ['', 'ar', '', 'AA1 R'], ['', 'or', '', 'AO1 R'], ['', 'er', '', 'ER1'], ['', 'ir', '', 'ER1'], ['', 'ur', '', 'ER1'],
  ['', 'ee', '', 'IY1'], ['', 'ea', '(d$|lth|th$|v)', 'EH1'], ['', 'ea', '', 'IY1'], ['', 'ai', '', 'EY1'], ['', 'ay', '', 'EY1'], ['', 'au', '', 'AO1'], ['', 'aw', '', 'AO1'], ['', 'ei', '', 'IY1'], ['', 'ey', '$', 'IY0'], ['', 'eu', '', 'UW1'], ['', 'ew', '', 'UW1'], ['', 'ie', '$', 'AY1'], ['', 'ie', '', 'IY1'], ['', 'oa', '', 'OW1'], ['', 'oi', '', 'OY1'], ['', 'oy', '', 'OY1'], ['', 'oo', '[kd]', 'UH1'], ['', 'oo', '', 'UW1'], ['', 'ou', '', 'AW1'], ['', 'ow', '$', 'OW1'], ['', 'ow', '', 'AW1'], ['', 'ue', '$', 'UW1'], ['', 'ui', '', 'UW1'],
  ['', 'all', '', 'AO1 L'], ['', 'alk', '', 'AO1 K'], ['', 'a', `${C}+[eiy]`, 'EY1'], ['w', 'a', '', 'AA1'], ['..', 'a', '$', 'AH0'], ['', 'a', '', 'AE1'],
  ['^[^aeiouy]+', 'e', '$', 'IY1'], ['', 'e', '$', ''], ['', 'e', `${C}e`, 'IY1'], ['', 'e', '', 'EH1'],
  ['', 'ind', '$', 'AY1 N D'], ['', 'ild', '$', 'AY1 L D'], ['', 'i', `${C}[ey]`, 'AY1'], ['', 'i', V, 'IY0'], ['', 'i', '', 'IH1'],
  ['', 'old', '', 'OW1 L D'], ['', 'o', `${C}[ei]`, 'OW1'], ['', 'o', '$', 'OW1'], ['', 'o', '', 'AA1'], ['', 'u', `${C}[aeiou]`, 'UW1'], ['', 'u', '', 'AH1'], ['^', 'y', V, 'Y'], [C, 'y', '$', 'AY1'], ['', 'y', '', 'IH1'],
  ['', 'cc', '[eiy]', 'K S'], ['', 'cc', '', 'K'], ['', 'c', '[eiy]', 'S'], ['', 'c', '', 'K'], ['', 'gg', '', 'G'], ['', 'g', '[eiy]', 'JH'], ['', 'g', '', 'G'], ['', 'ss', '', 'S'], [V, 's', V, 'Z'], ['', 's', '', 'S'], ['', 'x', '', 'K S'], ['', 'j', '', 'JH'],
  ...'bb B,dd D,ff F,ll L,mm M,nn N,pp P,rr R,tt T,zz Z,b B,d D,f F,h HH,k K,l L,m M,n N,p P,q K,r R,t T,v V,w W,z Z'.split(',').map(r => { const [g, p] = r.split(' '); return ['', g, '', p]; }),
].map(([l, g, r, p]) => [l && new RegExp(`(?:${l})$`), g, r && new RegExp(`^(?:${r})`), p ? p.split(' ') : []]);

function letterToSound(w) {
  const out = [];
  for (let i = 0; i < w.length;) {
    const L = w.slice(0, i), hit = RULES.find(([l, g, r]) => w.startsWith(g, i) && (!l || l.test(L)) && (!r || r.test(w.slice(i + g.length))));
    if (!hit) { i++; continue; }
    out.push(...hit[3]); i += hit[1].length;
  }
  // Only one main stress: the first full vowel keeps it, later full vowels become secondary. A word with none gets one.
  let seen = false;
  for (let i = 0; i < out.length; i++) if (/1$/.test(out[i])) { if (seen) out[i] = out[i].replace('1', '2'); seen = true; }
  if (!seen) { const k = out.findIndex(p => /\d$/.test(p)); if (k >= 0) out[k] = out[k].replace(/\d/, '1'); }
  return out;
}

/** Plural/past endings follow the sound before them. */
const VOICELESS = new Set(['P', 'T', 'K', 'F', 'TH']), SIBILANT = new Set(['S', 'Z', 'SH', 'ZH', 'CH', 'JH']);
const plural = p => [...p, ...(SIBILANT.has(p.at(-1)) ? ['IH0', 'Z'] : VOICELESS.has(p.at(-1)) ? ['S'] : ['Z'])];
const past = p => [...p, ...(/^[TD]$/.test(p.at(-1)) ? ['IH0', 'D'] : VOICELESS.has(p.at(-1)) || /^(S|SH|CH)$/.test(p.at(-1)) ? ['T'] : ['D'])];

export function pronounce(word) {
  const w = word.toLowerCase(), get = k => Object.hasOwn(LEX, k) ? LEX[k] : null; let b;
  if ((b = get(w))) return [...b];
  // suffixes on known words: also tries a dropped final e and a doubled consonant
  const stem = s => get(s) || get(s + 'e') || (s.at(-1) === s.at(-2) && get(s.slice(0, -1))) || (s.endsWith('i') && get(s.slice(0, -1) + 'y'));
  if (/'s$/.test(w)) return plural(pronounce(w.slice(0, -2)));
  if (/[^s]s$/.test(w) && (b = stem(w.slice(0, -1)) || (w.endsWith('es') && stem(w.slice(0, -2))))) return plural(b);
  if (/ed$/.test(w) && (b = stem(w.slice(0, -2)))) return past(b);
  for (const [suf, ph] of [['ing', 'IH0 NG'], ['ers', 'ER0 Z'], ['er', 'ER0'], ['ly', 'L IY0'], ['ness', 'N AH0 S'], ['ment', 'M AH0 N T'], ['ful', 'F AH0 L'], ['less', 'L AH0 S']]) if (w.endsWith(suf) && (b = stem(w.slice(0, -suf.length)))) return [...b, ...ph.split(' ')];
  if (/[^s]s$/.test(w) && w.length > 3) return plural(letterToSound(w.slice(0, -1).replace(/(ch|sh|x|s)e$/, '$1')));
  if (/[^aeiou]ed$/.test(w) && w.length > 4) return past(letterToSound(/[aeiou][^aeiou]ed$/.test(w) ? w.slice(0, -1) : w.slice(0, -2)));
  return letterToSound(w.replace(/[^a-z]/g, ''));
}

// ---- text normalisation -----------------------------------------------------------------------
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = '- - twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
export function numberWords(n) {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '');
  if (n < 1000) return ONES[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' + numberWords(n % 100) : '');
  if (n < 1e6) return numberWords(Math.floor(n / 1000)) + ' thousand' + (n % 1000 ? ' ' + numberWords(n % 1000) : '');
  return String(n).split('').map(d => ONES[+d]).join(' ');
}
/** Expand figures, symbols and capitals ("TDP-43" becomes "T D P forty three"). Prosody marks stay in place. */
export function normalise(text) {
  return text.replace(/[‘’]/g, "'").replace(/[“”"()]/g, ' ').replace(/[–—]/g, ', ').replace(/\.\.\.|…/g, ',').replace(/&/g, ' and ').replace(/%/g, ' percent ')
    .replace(/\b([A-Z]{2,5})(?=\b|-)/g, (m, s) => s.split('').join(' ')).replace(/(\d),(\d{3})/g, '$1$2').replace(/(\d+)\.(\d+)/g, (m, a, b) => `${numberWords(+a)} point ${b.split('').map(d => ONES[+d]).join(' ')}`).replace(/\d+/g, m => ` ${numberWords(+m)} `)
    .replace(/([a-zA-Z])-(?=[a-zA-Z ])/g, '$1 ').replace(/\s+/g, ' ').trim();
}

/** Marks the writer may add: *word* = lean on it, _word_ = play it down, | = small phrase break without a pause. */
export function tokenize(text) {
  const toks = [], re = /([*_]?)([A-Za-z][A-Za-z']*)([*_]?)|([.,;:!?|])/g, src = normalise(text); let m;
  while ((m = re.exec(src))) {
    if (m[4]) { const t = toks.at(-1); if (t && (!t.brk || t.brk === '|')) t.brk = m[4]; continue; }
    const word = m[2], low = word.toLowerCase(), letter = /^[A-Z]$/.test(word) && word !== 'I' && !(word === 'A' && !/^\s[A-Z](\b|\s)/.test(src.slice(re.lastIndex))) ;
    toks.push({ word, phones: letter ? [...LETTERS[word]] : pronounce(word), weak: !letter && WEAK.has(low), letter, mark: m[1] || m[3] || '', brk: '' });
  }
  if (toks.length && (!toks.at(-1).brk || toks.at(-1).brk === '|')) toks.at(-1).brk = '.';
  // Words whose sound depends on the next one.
  toks.forEach((t, i) => {
    const w = t.word.toLowerCase(), n = toks[i + 1], vowelNext = n && !t.brk && /\d$/.test(n.phones[0]);
    if (t.letter) return;
    if (w === 'the') t.phones = vowelNext ? ['DH', 'IY0'] : ['DH', 'AH0'];
    if (w === 'to') t.phones = vowelNext ? ['T', 'UW0'] : ['T', 'AH0'];
    if (t.mark === '*' && t.weak) { t.weak = false; const k = t.phones.findIndex(p => /0$/.test(p)); if (k >= 0) t.phones[k] = t.phones[k].replace('0', '1'); }
    if (t.weak && t.brk && t.brk !== '|') { const k = t.phones.findIndex(p => /0$/.test(p)); if (k >= 0) t.phones[k] = t.phones[k].replace('0', '2'); }
  });
  return toks;
}
