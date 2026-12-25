// Captions follow the voice, or nobody pretends that they do: what happens when film/audio/voice.json cannot be read, is cut short, lacks a line or a word, or belongs to another narration.
//   python tools/soma.py script tests/words.js                       part w of tests/export_test.py runs this and the film command too
// Answers to requests for voice.json are played by this file. Nothing is written.
export default async ({ log, load, Engine }) => {
  const net = globalThis.fetch, real = await (await net('/film/audio/voice.json')).text(), bad = [], ok = async (what, yes, more = '') => { await log(`${yes ? 'PASS' : 'FAIL'} ${what}${yes ? '' : ' ' + more}`); if (!yes) bad.push(what); };
  let asked = 0; const play = answer => { asked = 0; globalThis.fetch = (u, o) => String(u.url || u).includes('voice.json') ? Promise.resolve().then(() => answer(++asked)) : net(u, o); }, yes = () => new Response(real), no = () => new Response('', { status: 500 }), edit = f => { const j = JSON.parse(real); f(j.lines); return () => new Response(JSON.stringify(j)); };
  const { createFilm } = await load('film/film.js'), open = (o = {}) => createFilm({ w: 64, h: 36 }, { width: 640, height: 360, ...o }), told = f => f.problems.filter(p => p.includes('voice.json')).join(' '), timed = f => f.lines.filter(l => l.words).length, all = JSON.parse(real).lines.length;
  try {
    play(yes); let f = await open(); await ok('the real file: every line has its words, no complaint, one request', timed(f) === all && !told(f) && asked === 1, `${timed(f)} of ${all}, ${told(f)}, ${asked}`);
    play(n => { if (n === 1) throw new TypeError('Failed to fetch'); return n === 2 ? no() : yes(); }); f = await open(); await ok('two failed reads: the third one is used', timed(f) === all && !told(f) && asked === 3, `${timed(f)}, ${told(f)}, ${asked}`);
    play(n => n === 1 ? new Response(real.slice(0, 900)) : yes()); f = await open(); await ok('cut short once: read again', timed(f) === all && !told(f) && asked === 2, `${timed(f)}, ${told(f)}, ${asked}`);
    for (const [what, answer, word, left] of [['no answer', () => { throw new TypeError('Failed to fetch'); }, 'could not be read', 0], ['HTTP 500', no, 'HTTP 500', 0], ['cut short', () => new Response(real.slice(0, -40)), 'could not be read', 0], ['not there', () => new Response('', { status: 404 }), 'is missing', 0], ['another kind of file', () => new Response('{}'), 'could not be read', 0],
      ['a line is missing', edit(l => l.splice(4, 1)), 'n05', all - 1], ['a line without words', edit(l => { l[19].words = []; }), 'n20', all - 1], ['a word without its time', edit(l => { l[2].words[3].start = null; }), 'n03', all - 1], ['words in the wrong order', edit(l => l[6].words.reverse()), 'n07', all - 1],
      ['one word is missing', edit(l => l[19].words.splice(l[19].words.findIndex(w => w.word === 'And'), 1)), 'other words than film/timing.js for n20', all - 1], ['an empty word', edit(l => { l[19].words[0].word = ''; }), 'n20', all - 1], ['the words of another text', edit(l => { l[7].words[0].word = 'Fat'; }), 'n08', all - 1],
      ['a line 25 seconds late', edit(l => l[8].words.forEach(w => { w.start += 25; w.end += 25; })), 'other times than film/timing.js for n09', all - 1], ['times beyond the film', edit(l => l.forEach(x => x.words.forEach(w => { w.start += 206; w.end += 206; }))), 'n01', 0]]) {
      play(answer); f = await open(); await ok(`${what}: a preview goes on and says so`, told(f).includes(word) && timed(f) === left && f.lines.length === all, `${timed(f)} lines with words, "${told(f)}"`);
      play(answer); await ok(`${what}: no complaint without captions`, !told(await open({ captions: false })) && !told(await open({ overlay: false })));
    }
    // Names that are written in one way and spoken in another, and words whose times are only estimated, are fine. The second kind is told.
    const { wordTimes } = await load('film/film.js'); play(yes); await ok('nothing is estimated in the narration of the film', !(await wordTimes()).guessed.length);
    play(edit(l => { const w = l[11].words, k = w.findIndex(x => x.word === 'ALS,'), { start: a, end: b } = w[k]; w.splice(k, 1, ...['A', 'L', 'S,'].map((word, i) => ({ word, start: a + (b - a) * i / 3, end: a + (b - a) * (i + 1) / 3 }))); l[4].estimated = l[6].estimated = true; }));
    let r = await wordTimes(); await ok('A, L, S for ALS, and two lines of a new recording: used, and the two are named', !r.trouble && String(r.guessed) === 'n05,n07' && r.lines.every(l => l.words), JSON.stringify([r.trouble, r.guessed]));
    // A worker whose own read fails must stop before it stores one picture, whatever the other workers read.
    const X = await load('engine/export/film-export.js'), saved = []; let said = ''; play(no); const job = { form: X.FORM, film: 'film/film.js', captions: true, fps: 60, qp: 24, dir: 'out/none' };
    try { await X.drawFrames({ job, log: async () => {}, note: async () => {}, save: async n => { saved.push(n); throw new Error('a picture was stored: ' + n); }, load, next: async () => ({ name: 'x.frames', a: 11331, b: 11332, clip: null }), Engine, W: 320, H: 180, N: 1 }); } catch (e) { said = e.message; }
    await ok('a render worker stops before it stores a picture', !saved.length && said.includes('voice.json') && said.includes('--no-captions'), said || 'it did not stop');
  } finally { globalThis.fetch = net; } if (bad.length) throw new Error(bad.join('; ')); await log('PASS words');
};
