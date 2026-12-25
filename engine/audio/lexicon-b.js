// Soma voice B: words to phonemes. Hand-made pronunciation dictionary (ARPAbet, stress digits on vowels: 1 main, 2 second, 0 weak),
// number and letter reading, and letter-to-sound rules for anything the dictionary does not know.
// To fix how a word sounds, edit its line in WORDS. American accent.

const WORDS = `
a AH0 | abandoned AH0 B AE1 N D AH0 N D | acetylcholine AH0 S IY2 T AH0 L K OW1 L IY2 N | affected AH0 F EH1 K T IH0 D | all AO1 L | along AH0 L AO1 NG
amyotrophic EY2 M AY2 AH0 T R OW1 F IH0 K | an AE0 N | and AE0 N D | answers AE1 N S ER0 Z | apart AH0 P AA1 R T | are AA0 R | around ER0 AW1 N D | as AE0 Z | at AE0 T
axon AE1 K S AA2 N | becomes B IH0 K AH1 M Z | brain B R EY1 N | branches B R AE1 N CH IH0 Z | bringing B R IH1 NG IH0 NG | but B AH0 T | butterfly B AH1 T ER0 F L AY2
call K AO1 L | called K AO1 L D | calls K AO1 L Z | can K AE0 N | carries K EH1 R IY0 Z | cases K EY1 S IH0 Z | cause K AO1 Z | cell S EH1 L | cells S EH1 L Z | chain CH EY1 N
chemistry K EH1 M IH0 S T R IY0 | close K L OW1 Z | closes K L OW1 Z IH0 Z | clumps K L AH1 M P S | comes K AH1 M Z | commands K AH0 M AE1 N D Z | connection K AH0 N EH1 K SH AH0 N
contacts K AA1 N T AE2 K T S | contract K AH0 N T R AE1 K T | cord K AO1 R D | cover K AH1 V ER0 | crosses K R AO1 S IH0 Z | deliveries D IH0 L IH1 V ER0 IY0 Z | down D AW1 N
end EH1 N D | ending EH1 N D IH0 NG | enough IH0 N AH1 F | every EH1 V R IY0 | falter F AO1 L T ER0 | far F AA1 R | feed F IY1 D | fibre F AY1 B ER0 | fibres F AY1 B ER0 Z | fires F AY1 ER0 Z
first F ER1 S T | foot F UH1 T | for F AO0 R | forty F AO1 R T IY0 | from F R AH0 M | front F R AH1 N T | gap G AE1 P | go G OW1 | grey G R EY1 | grows G R OW1 Z | hand HH AE1 N D
happens HH AE1 P AH0 N Z | has HH AE0 Z | hauling HH AO1 L IH0 NG | hears HH IH1 R Z | here HH IH1 R | holds HH OW1 L D Z | home HH OW1 M | hungry HH AH1 NG G R IY0 | in IH0 N
inside IH2 N S AY1 D | is IH0 Z | it IH0 T | its IH0 T S | just JH AH1 S T | lateral L AE1 T ER0 AH0 L | leaps L IY1 P S | leaves L IY1 V Z | lets L EH1 T S | live L IH1 V | living L IH1 V IH0 NG
long L AO1 NG | looking L UH1 K IH0 NG | looks L UH1 K S | lost L AO1 S T | lower L OW1 ER0 | make M EY1 K | matter M AE1 T ER0 | may M EY1 | message M EH1 S IH0 JH | more M AO1 R
motor M OW1 T ER0 | motors M OW1 T ER0 Z | move M UW1 V | muscle M AH1 S AH0 L | myelin M AY1 AH0 L IH0 N | nearby N IH2 R B AY1 | nearly N IH1 R L IY0 | neighbour N EY1 B ER0
nerve N ER1 V | neuron N UH1 R AA2 N | neurons N UH1 R AA2 N Z | never N EH1 V ER0 | new N UW1 | no N OW1 | now N AW1 | nucleus N UW1 K L IY0 AH0 S | of AH0 V | often AO1 F AH0 N
once W AH1 N S | one W AH1 N | or AO0 R | pace P EY1 S | person P ER1 S AH0 N | picks P IH1 K S | place P L EY1 S | power P AW1 ER0 | protein P R OW1 T IY2 N | proven P R UW1 V AH0 N
pull P UH1 L | pulse P AH1 L S | react R IY0 AE1 K T | releases R IH0 L IY1 S IH0 Z | remarkable R IH0 M AA1 R K AH0 B AH0 L | researchers R IY1 S ER2 CH ER0 Z | rest R EH1 S T
sclerosis S K L ER0 OW1 S IH0 S | second S EH1 K AH0 N D | simple S IH1 M P AH0 L | single S IH1 NG G AH0 L | slow S L OW1 | slower S L OW1 ER0 | slowly S L OW1 L IY0 | so S OW1
something S AH1 M TH IH0 NG | speak S P IY1 K | spinal S P AY1 N AH0 L | spreads S P R EH1 D Z | stall S T AO1 L | starts S T AA1 R T S | step S T EH1 P | still S T IH1 L | story S T AO1 R IY0
strength S T R EH1 NG K TH | supplies S AH0 P L AY1 Z | support S AH0 P AO1 R T | surviving S ER0 V AY1 V IH0 NG | takes T EY1 K S | than DH AE0 N | that DH AE0 T | the DH AH0 | them DH EH0 M
then DH EH1 N | there DH EH1 R | they DH EY0 | thin TH IH1 N | this DH IH1 S | thousands TH AW1 Z AH0 N D Z | three TH R IY1 | through TH R UW1 | tiny T AY1 N IY0 | to T AH0
together T AH0 G EH1 DH ER0 | too T UW1 | tracks T R AE1 K S | underneath AH2 N D ER0 N IY1 TH | unit Y UW1 N IH0 T | up AH1 P | upper AH1 P ER0 | voice V OY1 S | walk W AO1 K | waste W EY1 S T
watch W AA1 CH | way W EY1 | weak W IY1 K | when W EH1 N | where W EH1 R | while W AY1 L | wires W AY1 ER0 Z | whether W EH1 DH ER0 | result R IH0 Z AH1 L T | results R IH0 Z AH1 L T S | debated D IH0 B EY1 T IH0 D | without W IH0 TH AW1 T | wrapped R AE1 P T | you Y UW0

fiber F AY1 B ER0 | fibers F AY1 B ER0 Z | gray G R EY1 | neighbor N EY1 B ER0 | als EY2 EH2 L EH1 S | tdp T IY2 D IY2 P IY1 | soma S OW1 M AH0 | engine EH1 N JH AH0 N | animation AE2 N AH0 M EY1 SH AH0 N
muscles M AH1 S AH0 L Z | nerves N ER1 V Z | brains B R EY1 N Z | body B AA1 D IY0 | bodies B AA1 D IY0 Z | synapse S IH1 N AE2 P S | dendrite D EH1 N D R AY2 T | dendrites D EH1 N D R AY2 T S | axons AE1 K S AA2 N Z
disease D IH0 Z IY1 Z | medical M EH1 D IH0 K AH0 L | people P IY1 P AH0 L | patient P EY1 SH AH0 N T | patients P EY1 SH AH0 N T S | science S AY1 AH0 N S | signal S IH1 G N AH0 L | signals S IH1 G N AH0 L Z
i AY1 | he HH IY0 | she SH IY0 | we W IY0 | me M IY0 | him HH IH0 M | her HH ER0 | his HH IH0 Z | our AW0 ER0 | your Y AO0 R | their DH EH0 R | us AH0 S | my M AY0 | who HH UW1 | what W AH1 T | why W AY1
how HH AW1 | which W IH1 CH | with W IH0 DH | was W AH0 Z | were W ER0 | be B IY0 | been B IH0 N | being B IY1 IH0 NG | am AE0 M | do D UW1 | does D AH1 Z | did D IH1 D | done D AH1 N | have HH AE0 V
had HH AE0 D | will W IH0 L | would W UH0 D | could K UH0 D | should SH UH0 D | may M EY1 | might M AY1 T | must M AH1 S T | not N AA1 T | if IH0 F | on AA0 N | off AO1 F | by B AY0 | into IH1 N T UW0
over OW1 V ER0 | under AH1 N D ER0 | about AH0 B AW1 T | after AE1 F T ER0 | before B IH0 F AO1 R | between B IH0 T W IY1 N | because B IH0 K AO1 Z | some S AH0 M | any EH1 N IY0 | many M EH1 N IY0
other AH1 DH ER0 | others AH1 DH ER0 Z | another AH0 N AH1 DH ER0 | only OW1 N L IY0 | also AO1 L S OW0 | even IY1 V AH0 N | very V EH1 R IY0 | much M AH1 CH | most M OW1 S T | such S AH1 CH
these DH IY1 Z | those DH OW1 Z | life L AY1 F | lives L IH1 V Z | time T AY1 M | world W ER1 L D | work W ER1 K | water W AO1 T ER0 | great G R EY1 T | says S EH1 Z | said S EH1 D | give G IH1 V
gives G IH1 V Z | come K AH1 M | become B IH0 K AH1 M | love L AH1 V | move M UW1 V | moves M UW1 V Z | heart HH AA1 R T | blood B L AH1 D | eye AY1 | eyes AY1 Z | breath B R EH1 TH | breathe B R IY1 DH
head HH EH1 D | hands HH AE1 N D Z | finger F IH1 NG G ER0 | fingers F IH1 NG G ER0 Z | thumb TH AH1 M | tongue T AH1 NG | throat TH R OW1 T | lungs L AH1 NG Z | human HH Y UW1 M AH0 N | whole HH OW1 L
energy EH1 N ER0 JH IY0 | chemical K EH1 M IH0 K AH0 L | electric IH0 L EH1 K T R IH0 K | receptor R IH0 S EH1 P T ER0 | receptors R IH0 S EH1 P T ER0 Z | calcium K AE1 L S IY0 AH0 M | mitochondria M AY2 T AH0 K AA1 N D R IY0 AH0
unknown AH0 N N OW1 N | unclear AH0 N K L IH1 R | known N OW1 N | know N OW1 | cure K Y UH1 R | cured K Y UH1 R D | reason R IY1 Z AH0 N | reasons R IY1 Z AH0 N Z | question K W EH1 S CH AH0 N | answer AE1 N S ER0 | effect IH0 F EH1 K T | research R IY1 S ER0 CH | study S T AH1 D IY0
today T AH0 D EY1 | again AH0 G EH1 N | against AH0 G EH1 N S T | always AO1 L W EY2 Z | nothing N AH1 TH IH0 NG | everything EH1 V R IY0 TH IH2 NG | talk T AO1 K | light L AY1 T | right R AY1 T | night N AY1 T

zero Z IH1 R OW0 | two T UW1 | four F AO1 R | five F AY1 V | six S IH1 K S | seven S EH1 V AH0 N | eight EY1 T | nine N AY1 N | ten T EH1 N | eleven IH0 L EH1 V AH0 N | twelve T W EH1 L V
thirteen TH ER2 T IY1 N | fourteen F AO2 R T IY1 N | fifteen F IH2 F T IY1 N | sixteen S IH2 K S T IY1 N | seventeen S EH2 V AH0 N T IY1 N | eighteen EY2 T IY1 N | nineteen N AY2 N T IY1 N
twenty T W EH1 N T IY0 | thirty TH ER1 T IY0 | fifty F IH1 F T IY0 | sixty S IH1 K S T IY0 | seventy S EH1 V AH0 N T IY0 | eighty EY1 T IY0 | ninety N AY1 N T IY0
hundred HH AH1 N D R AH0 D | thousand TH AW1 Z AH0 N D | million M IH1 L Y AH0 N | billion B IH1 L Y AH0 N | percent P ER0 S EH1 N T | point P OY1 N T`;

const LETTERS = `A EY1|B B IY1|C S IY1|D D IY1|E IY1|F EH1 F|G JH IY1|H EY1 CH|I AY1|J JH EY1|K K EY1|L EH1 L|M EH1 M|N EH1 N|O OW1|P P IY1|Q K Y UW1|R AA1 R|S EH1 S|T T IY1|U Y UW1|V V IY1|W D AH1 B AH0 L Y UW0|X EH1 K S|Y W AY1|Z Z IY1`;

export const LEX = new Map(WORDS.split(/[|\n]/).map(s => s.trim()).filter(Boolean).map(s => { const [w, ...p] = s.split(/\s+/); return [w, p]; }));
const LETTER = new Map(LETTERS.split('|').map(s => { const [w, ...p] = s.split(' '); return [w, p]; }));

/** Words that carry grammar, not news: no pitch accent, shorter, weaker. */
export const FUNCTION = new Set('a an and are as at but can for from has in is it its of or than that the them they to you he she we me him her his our your their us my with was were be been am have had will would could should if on by into some may when where so whether'.split(' '));

/** Two-word names stressed on the first word, so the second loses its accent. */
export const COMPOUND = new Set(['motor neuron', 'motor neurons', 'nerve ending', 'motor unit', 'support cells', 'power supplies']);

// ---------- numbers ----------
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' '), TENS = '_ _ twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
export function numberWords(n) {
  if (n < 20) return [ONES[n]];
  if (n < 100) return [TENS[n / 10 | 0], ...(n % 10 ? [ONES[n % 10]] : [])];
  if (n < 1000) return [ONES[n / 100 | 0], 'hundred', ...(n % 100 ? numberWords(n % 100) : [])];
  for (const [v, w] of [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']]) if (n >= v) return [...numberWords(Math.floor(n / v)), w, ...(n % v ? numberWords(n % v) : [])];
}

/** Text to [{word, brk, letter}]. brk is the punctuation after the word: '' , : . ? !   letter = read it as a letter name. */
export function tokenize(text) {
  const out = [], push = w => out.push({ word: w, brk: '' });
  const t = text.replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, ', ').replace(/%/g, ' percent ').replace(/&/g, ' and ').replace(/(\d),(\d{3})/g, '$1$2').replace(/([A-Za-z])-(?=[\dA-Za-z])/g, '$1 ');
  for (const m of t.matchAll(/\d+(?:\.\d+)?|[A-Za-z][A-Za-z']*|[,;:.?!]/g)) {
    const s = m[0];
    if (/^[,;:.?!]$/.test(s)) { if (out.length) out[out.length - 1].brk = s === ';' ? ',' : s; }
    else if (/^\d/.test(s)) { const [a, b] = s.split('.'); numberWords(+a).forEach(push); if (b) { push('point'); [...b].forEach(d => push(ONES[+d])); } }
    else if (/^[A-Z]{2,5}$/.test(s) && !/^(IN|IT|IS|THE|AND|OF|TO|NO|SO|GO|UP|ALL|ONE|NOT|BUT)$/.test(s)) [...s].forEach(c => { push(c); out[out.length - 1].letter = true; });   // acronym: spell it
    else push(s);
  }
  out.forEach((w, i) => { const one = x => x && /^[A-Z]$/.test(x.word); if (one(w) && (one(out[i - 1]) || one(out[i + 1]))) w.letter = true; });   // "A L S": a run of single capitals
  return out;
}

// ---------- letter to sound ----------
// Each rule: left context | letters | right context | phonemes. First match wins, so long letter groups come first.
// In contexts V = a vowel letter, C = a consonant letter, E = e, i or y, $ = word edge (^ = word start when letters follow it).
const RULES = `
$|kn||N;$|gn||N;$|wr||R;$|ps||S;$|x||Z;|tion||SH AH N;|ssion||SH AH N;|sion||ZH AH N;|cian||SH AH N;|ture|$|CH ER;|sure|$|ZH ER;|ous|$|AH S;|igh||AY;|eigh||EY;|augh||AO;|ough|t|AO;|ough||OW
|tch||CH;|dge||JH;|sch||S K;|chr||K R;|ch||CH;|sh||SH;|ph||F;|th|er|DH;|th||TH;$|wh|o|HH;|wh||W;|gh|$|;|gh||G;|ck||K;|ng|$|NG;|ng|C|NG G;|ng|er|NG G;|nk||NG K;|qu||K W;|sc|E|S
C|ble|$|B AH L;V|ble|$|B AH L;|able|$|AH B AH L;|ible|$|AH B AH L;C|le|$|AH L;C|les|$|AH L Z;t|ed|$|IH D;d|ed|$|IH D;p|ed|$|T;k|ed|$|T;s|ed|$|T;h|ed|$|T;x|ed|$|T;f|ed|$|T;|ed|$|D;v|es|$|Z;s|es|$|IH Z;x|es|$|IH Z;z|es|$|IH Z;ch|es|$|IH Z;sh|es|$|IH Z;g|es|$|IH Z;c|es|$|IH Z
|ing|$|IH NG;|ness|$|N AH S;|ment|$|M AH N T;|ful|$|F AH L;|age|$|IH JH;|ate|$|EY T;|ive|$|IH V;|ism|$|IH Z AH M;|ity|$|IH T IY;|ly|$|L IY
|eau||OW;|oor||AO R;|our||AO R;|ear|C|ER;|ear||IH R;|eer||IH R;|air||EH R;|are|$|EH R;|oar||AO R;|ore||AO R;|ire|$|AY ER;|ure|$|Y UH R;|ar|r|AE;|ar||AA R;|or||AO R;|er||ER;|ir||ER;|ur||ER;|yr||ER
|ee||IY;|ea|d$|EH;|ea||IY;|ai||EY;|ay||EY;|oa||OW;|oo|k|UH;|oo||UW;|ou||AW;|ow|$|OW;|ow||AW;|oi||OY;|oy||OY;|au||AO;|aw||AO;|ew||UW;|eu||UW;|ei||IY;|ey|$|IY;|ie|$|AY;|ie||IY;|ue|$|UW;|ui||UW;|al|k|AO L;|all||AO L
|a|Ce$|EY;|e|Ce$|IY;|i|Ce$|AY;|o|Ce$|OW;|u|Ce$|UW;|y|Ce$|AY;|a|Ces$|EY;|i|Ces$|AY;|o|Ces$|OW;|a|$|AH;|e|$|;|i|$|IY;|o|$|OW;|u|$|UW;^C|y|$|AY;^CC|y|$|AY;^CCC|y|$|AY;C|y|$|IY;|y|$|AY
C|al|$|AH L;C|on|$|AH N;C|en|$|AH N;C|an|$|AH N;$|y|V|Y;|y|C|IH;|a|CV|EY;|i|CV|IH;|o|CV|OW;|u|CV|Y UW;|a||AE;|e||EH;|i||IH;|o||AA;|u||AH
|bb||B;|cc|E|K S;|cc||K;|dd||D;|ff||F;|gg||G;|ll||L;|mm||M;|nn||N;|pp||P;|rr||R;|ss||S;|tt||T;|zz||Z;|b||B;|c|E|S;|c||K;|d||D;|f||F;|g|E|JH;|g||G;|h||HH;|j||JH;|k||K;|l||L;|m||M;|n||N;|p||P;|r||R
V|s|V|Z;V|s|$|Z;b|s|$|Z;d|s|$|Z;g|s|$|Z;l|s|$|Z;m|s|$|Z;n|s|$|Z;r|s|$|Z;v|s|$|Z;|s||S;|t||T;|v||V;|w||W;|x||K S;|y||IY;|z||Z;|'||`
  .split(/[;\n]/).filter(Boolean).map(r => {
    const [l, g, rt, p] = r.split('|'), cx = s => s.replace(/V/g, '[aeiouy]').replace(/C/g, '[bcdfghjklmnpqrstvwxz]').replace(/E/g, '[eiy]');
    return { l: l && new RegExp(cx(l).replace('$', '^') + '$'), g, r: rt && new RegExp('^' + cx(rt)), p: p ? p.split(' ') : [] };
  });
const isV = p => /^[AEIOU]/.test(p);

/** Guess a pronunciation from spelling, then place stress: first syllable, or the one before -tion / -ity / -ic endings. */
export function letterToSound(word) {
  const w = word.toLowerCase(); let i = 0; const ph = [];
  while (i < w.length) { const L = w.slice(0, i), hit = RULES.find(r => w.startsWith(r.g, i) && (!r.l || r.l.test(L)) && (!r.r || r.r.test(w.slice(i + r.g.length)))); if (!hit) { i++; continue; } ph.push(...hit.p); i += hit.g.length; }
  const v = ph.map((p, k) => (isV(p) ? k : -1)).filter(k => k >= 0); if (!v.length) return ph;
  let s = 0; if (/(tion|sion|ity|ic|ical|cian|ial|ious)s?$/.test(w)) s = Math.max(0, v.length - (/(ity|ical)s?$/.test(w) ? 3 : 2)); else if (v.length > 1 && /^(a|be|de|re|con|com|ex|en|in|un|dis|pro)/.test(w) && v.length === 2 && !/(er|y|le|ing)$/.test(w)) s = 1;
  return ph.map((p, k) => { const n = v.indexOf(k); if (n < 0) return p; if (n === s) return p + '1'; return (Math.abs(n - s) === 1 && /^(AE|EH|AA|AH|IH)$/.test(p) ? (p === 'IH' ? 'IH' : 'AH') : p) + '0'; });
}

/** One word to ARPAbet phonemes. letter = read a single character as its letter name. */
export function pronounce(word, letter = false) {
  if (word.length === 1 && (letter || !/^[aiAI]$/.test(word))) return LETTER.get(word.toUpperCase()) || [];
  const w = word.toLowerCase(); let p = LEX.get(w); if (p) return p;
  // plural, possessive and past tense of known words
  const base = w.replace(/'s$/, '').replace(/s$/, ''), b = LEX.get(base), voiced = x => !/^(P|T|K|F|TH|S|SH|CH)$/.test(x);
  if (b && base !== w) { const e = b[b.length - 1]; return [...b, ...(/^(S|Z|SH|ZH|CH|JH)$/.test(e) ? ['IH0', 'Z'] : [voiced(e) ? 'Z' : 'S'])]; }
  const d = LEX.get(w.replace(/ed$/, '')) || LEX.get(w.replace(/d$/, '')); if (d && /ed$/.test(w)) { const e = d[d.length - 1]; return [...d, ...(/^[TD]$/.test(e) ? ['IH0', 'D'] : [voiced(e) ? 'D' : 'T'])]; }
  const g = /ing$/.test(w) && (LEX.get(w.slice(0, -3)) || LEX.get(w.slice(0, -3) + 'e')); if (g) return [...g, 'IH0', 'NG'];
  return letterToSound(w);
}
