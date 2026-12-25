// What checkMachine() asks of a browser before the first frame: a sound encoder only if there is sound, and for the sound that there is. Part j of tests/export_test.py runs this.
//   python tools/soma.py script tests/machine.js
export default async ({ log, load }) => {
  const { checkMachine } = await load('engine/export/film-export.js'), real = AudioEncoder.isConfigSupported, bad = []; let can = [], asked = [];
  AudioEncoder.isConfigSupported = async c => { asked.push(c.sampleRate); return { supported: can.includes(c.sampleRate) }; };      // a browser that can write only these kinds of AAC sound
  const film = { W: 640, H: 360, fps: 60, qp: 24 }, why = o => checkMachine({ ...film, ...o }).then(() => '', e => e.message), ok = async (what, yes, more) => { await log(`${yes ? 'PASS' : 'FAIL'} ${what}${yes ? '' : ': ' + more}`); if (!yes) bad.push(what); };
  try {
    let w = await why({ rate: 0 }); await ok('a silent film needs no sound encoder', !w && !asked.length, w); w = await why({ part: '1/2', rate: 0 }); await ok('a part needs no encoder at all', !w, w);
    w = await why({ rate: 48000 }); await ok('a film with sound stops without one', w.includes('AAC'), w); can = [48000]; w = await why({ rate: 48000 }); await ok('48000 samples a second', !w, w); w = await why({ rate: 44100 }); await ok('44100 are asked for when the mix has 44100', w.includes('44100'), w);
  } finally { AudioEncoder.isConfigSupported = real; } if (bad.length) throw new Error(bad.join('; '));
};
