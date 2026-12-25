# Architecture and data specification

This is the answer to the request "Architectural & Data-Modeling Specification", in the five parts it asks for. It describes what is really in the
project on 23 December 2026, in the evening, and what is still missing. The handoffs, the export and the tests were brought up to date on 24 December. The film was rendered on 25 December, before a medical review; the plan in part 5 is kept as it was written. Everything here adds to the film. Nothing replaces a finished scene.

**How finished a thing is**

| Word | Meaning |
| --- | --- |
| **tested** | It is built, and a check that anyone can run again passes |
| **built** | It is there, but nobody has tried it on the real thing |
| **open** | It is not done |

**Where the project differs from the request**

| The request says | The project has | Why |
| --- | --- | --- |
| Seven scene files | Six | The nerves live inside `body`, because the nerve tree must bend with the arm |
| `spinal_cord`, `muscle` | `cord`, `unit` | Older names. `bind('spinal_cord')`, `bind('muscle')` and `bind('nerves')` work too |
| `studio_overrides` | `film/tweaks.json` | It already existed, and the app and the final render already read it with one function |
| Handoff controller in `film/timing.js` | Data in `timing.js`, maths in `film/camera.js` | `timing.js` is only the clock |
| Match the silhouette | Match the place and size of one subject | An outline cannot be equal in two worlds. The iris covers the rest |
| Eight biology fields | Those eight and ten more | One number cannot say both "the axon fails" and "the contact lets go" |
| Curves that can only fall | Curves that may also rise | Real people have stable and better months. See part 4 |
| "not predictive clinical validation" | "Not a prediction of treatment effect." | Shorter, in plain words, same meaning |

Three things to know before you read on:

- **No clinician has reviewed the film.** 70 points wait for a person who treats people with ALS. 19 of them are marked high risk.
- **We hold no patient data.** The seven curves in the project come from computer models.
- **There is no drug simulator, and none is planned.**

---

## 1. Updated Architecture & File Map (ready to paste into docs/ENGINE.md)

This text is already in `docs/ENGINE.md`.

<!-- paste from here -->

## Architecture and file map

Five layers. Each one only looks at the layers above it in this list, so any of them can be replaced without touching the rest.

```
clock      film/timing.js         when: shots, narration, cues, handoffs
biology    film/biology.js        how well: one pure state for any moment or any progression 0..1
worlds     film/scenes/*.js       what: shapes, materials, movement. Each world has its own small space
staging    film/shots/*.js        how it is shown: parameters, camera, labels, sound hits
output     film/film.js           one frame for one time. The Film room, the Studio and the final render call it
```

Explore has no film time, so it does not call `film.js`. It takes the same scenes and drives them itself.

```
data/*.py, offline ──► data/trajectories/*.json ──┐
film/timing.js ───────────────────────────────────┴► film/biology.js ──► film/biology-map.js ──► scene parameters
film/timing.js (HANDOFF) + film/tweaks.json ───────► film/camera.js ───► cameras
scene parameters + cameras + scenes ───────────────► film/film.js ─────► screen, or tools/soma.py ──► MP4
```

| Path | What |
| --- | --- |
| **Engine: knows nothing about ALS** | |
| `engine/math.js` | vectors (plain arrays), `quat`, `mat4`, `curve()`, easing, `kf`, `kfSmooth`, `spring`, `gate`, noise, `rng`, `rgb('#hex', gain)` |
| `engine/geo.js` | `tube sphere ico lathe torus plane capsule box`, `displace paint transform merge instances computeNormals`, `Builder` |
| `engine/sdf.js` | `prim.*`, `Field` (blended shapes), `meshField(field, bounds, cell, {color})`: organic modelling |
| `engine/engine.js` | `Engine`, `Material`, `Mesh`, `Node`, `Scene`, default environment `ENV0` |
| `engine/gl.js`, `engine/shaders.js` | thin WebGL2 layer; GLSL library, lit tissue shader, post chain |
| `engine/type.js`, `engine/overlay.js` | our own letters; labels, cards and captions |
| `engine/audio/` | effects bank, filters, mixing and loudness |
| `engine/export/` | hidden-browser jobs, lossless frame files, one-pass H.264 and AAC encoding, the reel of transitions (`reel.js`), MP4 writer, the last look at the finished film (`verify.js`) |
| **Film** | |
| `film/timing.js` | the clock: `SHOTS`, `LINES`, `CUE`, `HANDOFF`, `DURATION` |
| `film/timing.json` | the length once more, for `tools/soma.py`, which does not run JavaScript. Change both together |
| `film/palette.js` | `C` one colour per role, `WORLD` one backdrop and light set per level of the dive, `mixWorld(a,b,k)` |
| `film/scenes/*.js` | six reusable worlds: `body` (with the nerves), `cord`, `neuron`, `axon`, `junction`, `unit` (the muscle). `export default async (E, opts) => E.scene({...})`, and `atlas` for Explore. Their parts lie in `film/scenes/<name>/` |
| `film/shots/*.js` | fourteen shots: what each does with a scene. Parameters, camera, labels, sound hits |
| `film/camera.js` | camera edits (`offset`), scale handoffs (`handoff`) and the zoom around a change (`lean`) |
| `film/tweaks.js`, `film/tweaks.json` | edits saved from the Studio, kept apart from every hand-written file |
| `film/film.js` | puts it together: `createFilm(E, opts)`, `layersAt(t)`, `renderAt(t)` |
| `film/audio/` | narration, effects, music and the mix |
| **Biology and facts** | |
| `film/biology.js` | `getBiologyState(t, overrides, interventionProfile)`: 18 values from 0 to 1 for any moment; `loadBiology()` reads curve files |
| `film/biology-map.js` | which scene knob follows which value: `bind`, `gain`, `arrives`, `READS` |
| `film/timescale.js` | the small notes that say how long a step takes in life, each with its source |
| `film/references.js` | every claim of the film with sources and an open question for a clinician |
| **Offline data: Python only, the film never needs it to run** | |
| `data/build.py` | the one command: `models check params test fake pro-act publish answer-als amp-als` |
| `data/models/` | three computer models and `PARAMETERS.md`, every number with unit, source and status |
| `data/adapters/` | from tables to group curves: `columns` (names), `table` (safe reading), `cohort` (statistics), `proact`; `answerals` and `ampals` hold access rules only |
| `data/lib/`, `data/schema/` | equation solver, file writer and checker; the format `soma.trajectory/1` |
| `data/trajectories/` | seven model curves and `index.json`. Made by the code: do not edit |
| `data/private/` | your own group curves. Git leaves it out. It appears when `pro-act` first runs |
| **App** | |
| `index.html`, `start.cmd` | the page; double-click `start.cmd` to serve and open it |
| `app/main.js`, `app/core.js` | three rooms on one canvas; the shared engine, scene cache, quality control and orbit camera |
| `app/film-room.js` | the finished video, or with `#film/live` the live picture, one timeline |
| `app/explore-room.js`, `app/states.js` | walk through the scenes; the words for the six states |
| `app/biology-panel.js` | the Biology panel in Explore: healthy to late ALS, single values, model curves |
| `app/studio-room.js` | every parameter, light, material and shot camera. Writes `film/tweaks.json` |
| **Tools and tests** | |
| `tools/soma.py`, `render.html` | serve, stills, sheets, tests, final render, the reel of transitions; `render.html` is the page the hidden browser opens |
| `tools/voice.py` | makes the narration again |
| `tools/probe.py` | how much memory the hidden browsers take. The film command uses it with `--probe` |
| `tools/review-packet.js` | builds the two pages in `docs/review/` from the high-risk checks of the film, one with pictures and one without |
| `tests/*.js`, `tests/voice_test.py`, `tests/export_test.py` | run with `python tools/soma.py script tests/<name>.js`, `python tests/voice_test.py` and `python tests/export_test.py` |
| `tests/order.js` | plays the film forwards, backwards and in a mixed order. Each moment must look the same every time |
| `tests/review-sheet.js` | when an answer of a clinician counts, and what the review page does with it |
| `tests/transitions.js` | measures the 13 changes of scene: zoom, light and voice. Writes `out/transitions/report.md` |
| `tests/joins.js`, `tests/joins.json` | does the subject of each handoff keep its place and size, and has it moved since the numbers in the second file were kept |
| `tests/cold_boot.py` | does a freshly started browser use all of `film/tweaks.json`. Run it with `python tests/cold_boot.py` |
| `tests/save_test.py` | how the server saves `film/tweaks.json`, with a stand-in for the file. Run it with `python tests/save_test.py` |
| `tests/export.js`, `tests/sync.js`, `tests/mp4_report.py` | a finished film: are its pictures the stored frames, do sound and picture stay together, what does the file say about its colours |
| `tests/check_test.py`, `tests/check.js` | can the checks of a finished film be fooled? Plants about 60 faults in small films and in the player. Run it with `python tests/check_test.py` |
| **Papers** | |
| `docs/ENGINE.md`, `docs/BRIEF.md` | this guide; look, meaning of colours and facts to respect |
| `docs/SPEC.md`, `docs/biology-table.md` | the data specification and checklist; fields, scenes and sources |
| `docs/research/*.json` | anatomy, claims, look and verdicts from the research |
| `docs/review/` | the high-risk questions for a clinician, as one page with pictures and one small page without. No clinician has answered them yet |
| `out/`, `media/` | test pictures, drafts and, during a render, the stored frames (`out/frames/`); the finished film |

There are six scene files, not seven: the nerves live inside `body`, because the nerve tree must bend with the arm. In this project
`cord` is the spinal cord and `unit` is the muscle with its motor units.

**Rules that keep the layers apart**

1. A scene never imports biology, a shot or a file with data. It only gets parameters.
2. `film/biology.js` never names a scene. Only `film/biology-map.js` knows both sides.
3. A hand-written file is never changed by the app. The Studio writes `film/tweaks.json` and nothing else.
4. Everything is a pure function of time. What is read from a file is read once, before the first frame.
5. A curve file always says where it comes from, how many people it rests on, if any, and what its weak points are.

<!-- paste to here -->

---

## 2. Exact JS Interface for film/biology.js

The module exists and is **tested** (`tests/biology.js`). It is a plain ES module. It uses no library, only `CUE` from `film/timing.js` and two
small functions from `engine/math.js`.

### The contract

This block is valid code. Saved as a file in the project folder it passes both modules on, and it fails to load if one name is missing.

```js
/**
 * @typedef {Object} BiologyState      A fresh plain object: all 18 fields of FIELDS, each a number from 0 to 1.
 * @property {Meta} meta               Hidden: not copied by {...state} and not written by JSON.stringify.
 *
 * @typedef {Object} Meta
 * @property {string}  source          'film' | 'states' | the id of a curve file
 * @property {string}  kind            'illustrative' | 'ode' | 'cohort' | 'synthetic-test'
 * @property {string}  label           Show this on screen beside any curve
 * @property {number}  progression     0 healthy .. 1 late: the closest place among the six states
 * @property {number}  [months]        Only with a curve: where we are on it
 * @property {boolean} [inRange]       Only with a curve: false = before its first or after its last value, so the end value is held
 * @property {string[]} [measured]     Only with a curve: fields with numbers of their own in the file
 * @property {string[]} [proxy]        ... that only repeat another curve of the file. An illustrative choice, not a result
 * @property {string[]} [derived]      ... that follow from the file's own contacts and neurons
 * @property {string[]} [filled]       ... that come from the six states. Illustrative
 * @property {string[]} [held]         ... that stay healthy, because the file says nothing about them
 * @property {string[]} [byHand]       Fields that `set` has changed. They are in none of the lists above
 * @property {string}  [missing]       A curve or preset that was asked for and does not exist
 * @property {string[]} [ignored]      Names and values that could not be used
 * @property {{id, label, kind, active: boolean, notice: string}|null} intervention
 *
 * @typedef {Object} Overrides         The first of these that is there wins. None of them: the film's own track.
 * @property {string} [trajectory]     Id of a curve file ...
 * @property {number} [months]         ... and the month on it. Without it, the months follow the story of the film
 * @property {number} [progression]    0 .. 1
 * @property {number} [state]          0 .. 5, halves too
 * @property {'healthy'|'early'|'late'} [preset]
 * @property {Object<string, number>} [set]   Single fields. Always has the last word
 *
 * @typedef {Object} InterventionProfile
 * @property {string} id
 * @property {string} label
 * @property {'hypothetical'|'published-trial'} kind
 * @property {number} [from]           Where it starts, on the curve's own axis: progression, or months with a curve. Default 0
 * @property {Object<string, number>} [rate]    Speed of change of a field from there on: 1 as before, 0 on hold
 * @property {Object<string, {time: number[], values: number[]}>} [delta]   Added to a field, time counted from `from`
 * @property {{source?: string, result?: string}} [meta]   'published-trial' needs a DOI or NCT number here, and the result in words.
 *                                     Without both it counts as 'hypothetical', and `ignored` says so
 */
export {
  getBiologyState,  // (t, overrides = {}, interventionProfile = null) → BiologyState. Pure: same input, same output, in any order
  loadBiology,      // async ({ base = FOLDERS, allowTest = false, need = [] }) → { loaded: [id], refused: [{ id, why }] }. Once, before the first frame.
                    //   A missing or broken file changes nothing. It rejects only if a curve named in `need` is not there: a render must stop then
  FIELDS,           // { name: { label, healthy: 0 | 1, polarity: 1 | -1, of, oneWay, evidence, meaning } }
  HEALTHY,          // every field at its healthy value
  FILM,             // the film's own track: { name: [[film second, value], ...] }, tied to CUE
  STORY,            // [[film second, progression], ...]
  STATES,           // six of { state, name, values }: Healthy, Cell stress, Contacts slip, Axon fails, Neighbours help, Neurons lost
  PRESETS,          // healthy = state 0, early = state 2, late = state 5
  SCHEMA,           // 'soma.trajectory/1'
  FOLDERS,          // folders with curve files. Add your private one here
  TRAJECTORIES,     // accepted files by id, exactly as read
  NOTICE,           // 'Illustrative or cohort-derived. Not a prediction of treatment effect.'
} from './film/biology.js';

export {
  bind,             // (scene, bio) → parameters for the look of the disease. Healthy gives 0 for each
  gain,             // (scene, bio) → 0..1 for timed events. Multiply the shot's own curve by it
  arrives,          // (k, bio) → true if pulse number k gets through to the muscle. Same k, same answer
  READS,            // { scene: [fields] }, found by running the map, so it cannot go out of date
  BIND, GAIN, ALIAS,
} from './film/biology-map.js';
```

This example runs as it stands:

```js
import { loadBiology, getBiologyState, NOTICE } from './film/biology.js';
import { bind, gain, arrives } from './film/biology-map.js';

await loadBiology();
const film   = getBiologyState(140);                                                  // what the film shows at 140 s
const early  = getBiologyState(0, { preset: 'early' });
const mixed  = getBiologyState(0, { progression: .4, set: { muscleFiberVolume: .7 } });
const curve  = getBiologyState(0, { trajectory: 'motor-unit-middle', months: 18 });   // curve.meta.label belongs on screen
const slower = getBiologyState(0, { progression: .8 }, {
  id: 'example', label: 'Invented example', kind: 'hypothetical', from: .4, rate: { lowerMotorNeuronHealth: .5 },
});                                                                                   // slower.meta.intervention.notice === NOTICE
const params = { ...bind('junction', film), release: .8 * gain('junction', film).release };
const through = arrives(3, film);
```

**What an intervention does.** After `from`, a field in `rate` changes at that share of its normal speed: 1 as before, 0.5 half as fast, 0 on hold. A number below 0
counts as 0, so a rate can slow a loss but never undo it. `delta` is then added on top. Only the fields you name change. Nothing else follows, and `set` still
has the last word. This is a switch for drawing a "what if", not a model of a drug.

### The fields

0 and 1 are the ends of what the film can show. They are not measured percentages, and the six states are not clinical stages.

| Field | Healthy | About | Asked for | One way |
| --- | --- | --- | --- | --- |
| `upperMotorNeuronHealth` | 1 | person | yes | yes |
| `lowerMotorNeuronHealth` | 1 | hand | yes | yes |
| `axonTransportEfficiency` | 1 | cell | yes | yes |
| `myelinIntegrity` | 1 | cell | yes | yes |
| `nmjAcetylcholineRelease` | 1 | unit | yes | no |
| `muscleFiberVolume` | 1 | unit | yes | yes |
| `neuroinflammation` | 0 | cell | yes | yes |
| `clinicalFunctionScore` | 1 | person | yes | yes |
| `nuclearTdp43` | 1 | cell | added | yes |
| `tdp43Aggregation` | 0 | cell | added | yes |
| `mitochondrialFunction` | 1 | cell | added | yes |
| `axonIntegrity` | 1 | cell | added | yes |
| `nmjInnervation` | 1 | unit | added | no |
| `collateralReinnervation` | 0 | unit | added | no |
| `conductionReliability` | 1 | unit | added | no |
| `fasciculation` | 0 | unit | added | no |
| `handStrength` | 1 | hand | added | yes |
| `otherRegionsHealth` | 1 | person | added | yes |

"One way" means: in this story the field only ever moves away from healthy. Contacts, release and signals can come back, because a neighbour can take
over a fibre. That help, and the twitching, can also grow and then fade. The sources behind each field are in `docs/biology-table.md`.

### Which fields each of the seven scenes uses

| Requested scene | File | Reads | Sets | Events it scales |
| --- | --- | --- | --- | --- |
| Body | `body` | `muscleFiberVolume` | `atrophy` | `flex` ← `handStrength` |
| Nerves | `body` | `handStrength` `otherRegionsHealth` `upperMotorNeuronHealth` | `dimArm` `dimOther` `dimUpper` | |
| Spinal cord | `cord` | `lowerMotorNeuronHealth` | `poolLoss` `ill` | `hornGlow` ← `lowerMotorNeuronHealth` |
| Neuron | `neuron` | `nuclearTdp43` `tdp43Aggregation` `mitochondrialFunction` `neuroinflammation` `lowerMotorNeuronHealth` | `tdpOut` `clump` `mitoFail` `glia` `sick` `world` | `synapse` ← `lowerMotorNeuronHealth` |
| Axon | `axon` | `axonTransportEfficiency` `axonIntegrity` `lowerMotorNeuronHealth` | `stall` `swell` `thin` `ill` | |
| Junction | `junction` | `nmjInnervation` `nmjAcetylcholineRelease` `lowerMotorNeuronHealth` | `retract` `sick` `ill` | `release` and `bind` ← `nmjAcetylcholineRelease` |
| Muscle | `unit` | `nmjInnervation` `collateralReinnervation` `lowerMotorNeuronHealth` `muscleFiberVolume` `fasciculation` | `lose` `sprout` `strain` `loss` `atrophy` `twitch` `ill` | |

Three fields have no row, each for a reason:

- `myelinIntegrity`: the sleeves stay. ALS is not mainly a disease of myelin.
- `clinicalFunctionScore`: a total score does not say which neurons are lost, so no picture may follow it. Show it as a line or a number.
- `conductionReliability`: it is meant for `arrives()`: fewer pulses get through, and they are not drawn slower. No scene, shot or room calls `arrives()` yet,
  so today this value moves nothing on screen.

**Where it is used today.** Only in Explore, and only while its Biology panel is open. The slider with the six states, which you see first in Explore, uses a table inside
each scene (`atlas.params`). The fourteen shots of the film were timed by hand and set the same knobs themselves.
That is fine for the first film. A shot can change over later, one knob at a time, without touching its scene:

```js
params: { ...choreography, ...bind('axon', getBiologyState(t)) }     // instead of  stall: kf(t, [...])
```

### The sliders in Explore

The button "Biology", or the key `b`, opens the panel (`app/biology-panel.js`). The camera stays where it is. State: **built**.
`tests/app.js`, group `origin`, moves the sliders and reads what the panel says about them.

| Control | What it does | Sends to `getBiologyState` |
| --- | --- | --- |
| Healthy, Early ALS, Late ALS | jumps to state 0, 2 or 5 | `{ progression: 0, .4 or 1 }` |
| Main slider | from healthy to late | `{ progression }` |
| List of curves | puts the main slider on the months of that curve. It offers only curves in months or days: today the three `motor-unit` files | `{ trajectory, months }` |
| One slider for each value this scene reads (`READS`) | changes that value alone | `{ set: { field: value } }` |
| ↺ beside a slider you moved | the value follows the main slider again | that field leaves `set` |

A preset, another curve or another scene clears `set`. Nothing is saved, and `film/tweaks.json` is not touched. In the junction, an ending that has let go
(`retract` above .12) releases nothing, whatever the sliders say. The muscle fibre fires and shortens only while release and binding are at least half of
the healthy value (`ENOUGH` in `film/scenes/junction.js`): a small fall changes nothing, a large one silences it. That limit is our choice, not a measurement.

With a curve, small words under each slider say where its value comes from: from the curve, worked out from the curve, illustrative choice, kept healthy, or changed by hand. The note
below says that month 0 is where the model starts, and that the curve counts the motor units of a whole muscle, not damage inside one cell.

### How long it takes in life, and who checks it

The film shows milliseconds and years at the same speed. `film/timescale.js` says so on screen. It is **tested** (`tests/timescale.js`).

| Kind | Notes | Says | Units allowed |
| --- | --- | --- | --- |
| signal | 6 | "Shown slowed down" | seconds only |
| transport | 1 | "Only a few steps shown" | days and weeks |
| disease | 7 | "shown speeded up", or "pace chosen for the film" where the time is not known | months and years, or "time not known in people" |

Three of the disease notes say "time not known in people" and "pace chosen for the film": clumping, stalling and letting go. For these the project has no time that was measured in people.

`film/references.js` holds one check for each narration line, main picture event and time note: 70 in all. Each asks one question. A reviewer answers on the
page or the sheet, and `REVIEWS` keeps the answer together with what was judged. The key is the id of the check:

```js
export const REVIEWS = {
  n13: [{ by: 'full name', role: 'role', date: '2027-01-20', verdict: 'correct with change', note: 'what to change', code: 'the code beside the point', question: 'the exact question',
          screen: ['the words on screen'], narration: ['the lines around it'], pictures: { n13: 'fingerprint of the picture' } }],   // a second reviewer = a second { } in this list
};   // verdict: 'correct' | 'correct with change' | 'wrong' | 'cannot judge'
```

Do not type this by hand: the button on the page prints whole entries, and for an answer on paper `part=record` of `tools/review-packet.js` does. When a second person has answered, paste
those entries below the first ones and run `part=join`: it prints `REVIEWS` again, with all answers to one point in one list.

**Answered is not approved.** Only "correct" approves a point, with the full name of a person and a real date: not in the future, and not before the page was made. "Correct with change" stays open until the change is made and somebody has looked again.
"Cannot judge" stays open for somebody else. "Wrong" blocks. **Every note keeps its point open until somebody has read it**, whatever the verdict beside it: the program does not guess what a note means
(only `ok`, `fine`, `good` and `no change` pass by themselves). Whoever has read it adds `answered: { by, date, note }` to that entry. If the note asks for something, make the change and ask again. If it does not, say so in `answered`, and the "correct" counts. When the question, the words on screen, the narration, a picture, the claim or a source changes later,
the point is open again, so an old "correct" never vouches for something new. An old objection stays visible after such a change. It goes away when the same person, with the same name and role, says
"correct" to the film of today (on a later day, if the film has not changed), or when somebody adds `answered: { by, date, note }` to it and a new "correct" comes in. An answer from the page without pictures can object, but not approve. `python tools/soma.py script tools/review-packet.js --args "part=state"`
lists every high-risk point as approved, blocked or open, and says why. A picture is known by its exact bytes: draw review pictures on one computer.
The points without a picture of their own (low and medium risk) open again after any change to the code of their scene. `REVIEWS` is empty today.

---

## 3. Scale-Handoff & Override Serialization Spec

### Small spaces, never one big one

Every scene has its own space of about 1 to 20 units. Nothing is stored in a shared "real size" space, so no number gets large and nothing can shake. The
graphics chip rounds at about 0.0000012 units in a 20-unit scene. That is 75 times smaller than one pixel of a 4K picture half a unit away from a 22 degree lens.
The camera maths itself runs with JavaScript's 64-bit numbers.

### What happens during a transition

Two worlds share no units, so a handoff only compares what can be measured **on the picture**. While `q` goes from 0 to 1, with `s = 6q⁵ − 15q⁴ + 10q³`:

| Matched | How | Requested as |
| --- | --- | --- |
| Lens | Both cameras use `fov = mix(fovOld, fovNew, s)`. Each moves in or out so that its framing at the focus stays the same | field of view |
| Blur | Both use one blur, as a share of the picture height: `aperture / (focus distance × tan(fov / 2))`, mixed with `s`, plus `melt × sin²(πq)` | focal depth and blur |
| Place | The subject sits at the same spot of the picture in both worlds | silhouette |
| Size | The subject grows through the change. The old camera moves at most `closer` times, the new one at most `back` times | silhouette |
| Change of picture | `fade`: cross-dissolve. `iris`: a soft hole that starts fully closed. It opens at the point that the old shot names in `dive`, or at `from` if it names none. All six iris changes have a `dive` today. Both kinds are averaged over the sub-frames | cross-fade |

At `q = 0` the old camera is exactly itself, and at `q = 1` the new one is. So this matching changes nothing outside its transition. If the subject's two sizes on
the picture differ by no more than the smaller of `closer` and `back` (1.8 times if the entry names neither), they are equal at every moment. Above that a
difference stays, and the iris or the fade has to cover it.

**The zoom around a change.** Two shots can zoom in opposite directions, and then the zoom turns round in the middle of the change. `leave` and `arrive` are there
against that. They move the shots' own cameras before the matching: the old one `leave` times closer, the new one `arrive` times closer. Below 1 means further away.
`leave` grows from 1 second before the change starts and is full 1.4 seconds after the start. `arrive` is full before the start and gone 2 seconds after it. So these two
fields do reach a little outside the transition, on purpose. The function is `lean()` in `film/camera.js`.

State: the maths of the matching is **tested** (`tests/camera.js`, `tests/film.js`), and `tests/joins.js` measures the joins of the real film. `HANDOFF` in `film/timing.js`
has an entry for eleven of the thirteen changes. Only the changes into `stress` and `loss` have none, on purpose. In all eleven the subject sits at the same place in both
worlds. In four of them, into `path`, `neuron`, `axon` and `withdraw`, it also has the same size. In the other seven a difference in size stays, and the iris or the fade
covers it. `tests/transitions.js` measures zoom, light and voice in all thirteen changes. What it finds are proposals for a person to judge, in `out/transitions/report.md`.
`tests/order.js` proves for the whole film, played forwards, backwards and in a mixed order, that no camera, label or picture depends on what was drawn before.

How large the subject is in the new world, compared with the old one, half way through the change (`tests/joins.js`, 24 December 2026; the numbers are kept in `tests/joins.json`):

| Into | `hand` | `return` | `junction` | `unit` | `rescue` | `cord` | `transport` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| New size, times the old one | 0.97 | 0.88 | 0.79 | 0.72 | 0.51 | 2.0 | 13 |

### JSON Schema for a handoff

This is the shape of `HANDOFF` in `film/timing.js`. The key is the shot we go **into**. `transition` describes the field `in` of a shot in `SHOTS`.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:soma:handoff:1",
  "title": "HANDOFF: how the change into each shot is joined",
  "type": "object",
  "propertyNames": { "$ref": "#/$defs/shotId" },
  "additionalProperties": { "$ref": "#/$defs/handoff", "dependentRequired": { "to": ["from"] } },
  "$defs": {
    "shotId": { "enum": ["body", "path", "cord", "neuron", "axon", "junction", "unit", "hand", "stress", "transport", "withdraw", "rescue", "loss", "return"] },
    "share": { "type": "number", "minimum": 0, "maximum": 1 },
    "subject": {
      "description": "[anchor of that scene, radius in that world's own units]. Without a radius only the place is matched",
      "type": "array", "minItems": 1, "maxItems": 2,
      "prefixItems": [{ "type": "string", "minLength": 1 }, { "type": "number", "exclusiveMinimum": 0 }]
    },
    "handoff": {
      "type": "object", "additionalProperties": false,
      "properties": {
        "from": { "$ref": "#/$defs/subject", "description": "The subject in the old world" },
        "to": { "$ref": "#/$defs/subject", "description": "The same subject in the new world" },
        "melt": { "type": "number", "minimum": 0, "description": "Extra blur half way, share of the picture height. Default .014 iris, .006 fade" },
        "fov": { "$ref": "#/$defs/share", "description": "How strongly the lens is matched. Default 1" },
        "blur": { "$ref": "#/$defs/share" },
        "place": { "$ref": "#/$defs/share" },
        "size": { "$ref": "#/$defs/share" },
        "closer": { "type": "number", "minimum": 1, "description": "The most the old camera may move, times. Default 2.6" },
        "back": { "type": "number", "minimum": 1, "description": "The most the new camera may move, times. Default 1.8" },
        "leave": { "type": "number", "exclusiveMinimum": 0, "description": "How many times closer the old camera is while the change runs. Below 1 = further away. Default 1" },
        "arrive": { "type": "number", "exclusiveMinimum": 0, "description": "How many times closer the new camera is while the change runs. Below 1 = further away. Default 1" }
      }
    },
    "transition": {
      "oneOf": [
        { "type": "object", "additionalProperties": false, "required": ["type"], "properties": { "type": { "const": "cut" } } },
        { "type": "object", "additionalProperties": false, "required": ["type", "dur"], "properties": { "type": { "enum": ["fade", "iris"] }, "dur": { "type": "number", "exclusiveMinimum": 0 } } }
      ]
    }
  }
}
```

Place and size are matched only when `from` and `to` are both there. In `HANDOFF`, `to` therefore needs `from`. A saved edit may hold `to` alone, because the film
lays it over the entry in `HANDOFF`. If there is no `from` in either place, that edit does nothing. `leave` and `arrive` need neither `from` nor `to`.

Example, from `docs/ENGINE.md`:

```json
{ "neuron": { "from": ["poolNeuron", 0.102], "to": ["nucleolus", 1.35], "leave": 0.77, "arrive": 1.06 } }
```

### Subjects in the film today

The values stand in `HANDOFF` in `film/timing.js`, each with a note. A subject must be visible in both pictures during the whole change. Otherwise a camera is pulled
towards something nobody sees.

| Into | Old world | New world | What the viewer sees |
| --- | --- | --- | --- |
| `path` | `brain` | `brain` | the same head, seen by two cameras |
| `cord` | `neckCord` | `canal` | the cord in the neck, then as a slice |
| `neuron` | `poolNeuron` | `nucleolus` | one cell of the pool, then that cell |
| `axon` | `gap` | `earlyNode` | the bare gap between two sleeves of the axon, then the same kind of gap up close |
| `junction` | `ahead` | `nerve` | the tracks far ahead become the nerve that comes in to the muscle |
| `unit` | `terminal` | `frontJunction` | one junction with its fibre, then the same kind of junction in the whole bundle |
| `hand` | `unitCentre` | `thumbMuscles` | a muscle bundle shrinks into the ball of the thumb |
| `transport` | `axonStart` | `jam` | the bare axon from outside, then from inside |
| `withdraw` | `jam` | `terminal` | the swelling, then the ending of the same cell. Two parts of one cell, not one object |
| `rescue` | `emptyGutter` | `rescued` | the deserted contact, close up and in its bundle |
| `return` | `unitCentre` | `webMuscle` | the bundle again, back into the muscle between thumb and index finger |

`stress` and `loss` have no entry, on purpose, so only lens and blur are matched there. A fist and a nerve cell are not the same thing, and `loss` goes on in the scene of
`rescue` with one camera. Do not use the anchor `tubule`: it keeps an old position while its cargo is hidden.

### JSON Schema for the saved edits (`film/tweaks.json`)

This file has the job of the requested `studio_overrides`. It holds only what was changed. Every part may be missing.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:soma:tweaks:2",
  "title": "film/tweaks.json: edits saved from the Studio",
  "type": "object", "additionalProperties": false,
  "properties": {
    "schema": { "const": "soma.tweaks/2" },
    "palette": {
      "description": "One colour per role. Replaces the colour in film/palette.js before any scene is built",
      "type": "object",
      "propertyNames": { "enum": ["signal", "signalHot", "nerve", "nerveDeep", "nerveTip", "neighbour", "neighbourDeep", "upper", "upperDeep", "myelin", "myelinSheen", "schwann", "ach", "vesicle", "receptor", "receptorOpen", "muscle", "muscleDeep", "muscleBand", "tendon", "capillary", "nucleus", "nucleolus", "nissl", "er", "golgi", "mito", "mitoDeep", "tubule", "kinesin", "dynein", "cargoGreen", "cargoPink", "cargoBlue", "tdp", "clump", "clumpDark", "ros", "sick", "sickDeep", "astro", "microglia", "microgliaHot", "synapseIn", "synapseInhib", "greyMatter", "whiteMatter", "bone", "disc", "dura", "blood", "skin", "skinRim", "brain", "text", "accent"] },
      "additionalProperties": { "$ref": "#/$defs/hex" }
    },
    "scenes": {
      "type": "object",
      "propertyNames": { "enum": ["body", "cord", "neuron", "axon", "junction", "unit"] },
      "additionalProperties": {
        "type": "object", "additionalProperties": false,
        "properties": {
          "env": { "description": "Light and air, by the names of ENV0 in engine/engine.js. Wins over what the scene sets itself", "type": "object", "additionalProperties": { "type": ["number", "string", "array", "object", "null"] } },
          "materials": { "description": "By the name of the material", "type": "object", "additionalProperties": { "$ref": "#/$defs/material" } },
          "params": { "description": "New defaults. A value that a shot sets itself still wins", "type": "object", "additionalProperties": { "type": "number" } }
        }
      }
    },
    "shots": {
      "type": "object",
      "propertyNames": { "$ref": "urn:soma:handoff:1#/$defs/shotId" },
      "additionalProperties": { "type": "object", "additionalProperties": false, "properties": { "camera": { "$ref": "#/$defs/camera" } } }
    },
    "handoffs": {
      "type": "object",
      "propertyNames": { "$ref": "urn:soma:handoff:1#/$defs/shotId" },
      "additionalProperties": { "$ref": "urn:soma:handoff:1#/$defs/handoff" }
    },
    "meta": { "description": "Never read by the picture", "type": "object", "properties": { "savedAt": { "type": "string", "format": "date-time" }, "note": { "type": "string" } } }
  },
  "$defs": {
    "hex": { "type": "string", "pattern": "^#[0-9a-fA-F]{6}$" },
    "colour": { "description": "Hex, or three numbers of linear light, which may be above 1", "oneOf": [{ "$ref": "#/$defs/hex" }, { "type": "array", "minItems": 3, "maxItems": 3, "items": { "type": "number", "minimum": 0 } }] },
    "material": {
      "type": "object", "additionalProperties": false,
      "properties": {
        "color": { "$ref": "#/$defs/colour" }, "sssColor": { "$ref": "#/$defs/colour" }, "rimColor": { "$ref": "#/$defs/colour" }, "emissive": { "$ref": "#/$defs/colour" },
        "rough": { "type": "number", "minimum": 0 }, "spec": { "type": "number", "minimum": 0 }, "sss": { "type": "number", "minimum": 0 }, "metal": { "type": "number", "minimum": 0 },
        "rim": { "type": "number", "minimum": 0 }, "rimPow": { "type": "number", "minimum": 0 }, "alpha": { "type": "number", "minimum": 0 }, "trans": { "type": "number", "minimum": 0 }
      }
    },
    "camera": {
      "description": "Added to the shot's own camera. yaw, pitch, roll, fov in degrees; panX, panY as shares of the picture; dolly and blur multiply",
      "type": "object", "additionalProperties": false,
      "properties": {
        "yaw": { "type": "number", "default": 0 }, "pitch": { "type": "number", "default": 0 }, "roll": { "type": "number", "default": 0 }, "fov": { "type": "number", "default": 0 },
        "panX": { "type": "number", "default": 0 }, "panY": { "type": "number", "default": 0 },
        "dolly": { "type": "number", "minimum": 0.05, "default": 1 }, "blur": { "type": "number", "minimum": 0, "default": 1 }
      }
    }
  }
}
```

**Where the schemas are stricter than the code.** The code reads what it knows and leaves the rest alone. It does not complain about a misspelled name, a negative number
or a colour name such as `red`. The schemas do, because a silent mistake is the harder one to find. Files from before `soma.tweaks/2` have no `schema` line. They
still load, and they fit the schema.

**What wins over what**

| Edit | Order, the last one wins |
| --- | --- |
| Colour | `film/palette.js`, then `palette` |
| Light | the scene, every frame, then `scenes.<name>.env` |
| Parameter | the scene's default, then `scenes.<name>.params`, then the shot |
| Material | the scene file, then `scenes.<name>.materials`. A value that a mesh gets while it moves still wins |
| Shot camera | the shot, then `shots.<id>.camera`, then `leave` and `arrive` around a change, then the handoff during a transition |
| Handoff | the defaults, then `HANDOFF`, then `handoffs.<id>` |

**The same picture everywhere.** The Film room, Explore, the Studio and the final render all read the file through `loadTweaks()`. The final render writes the exact edits, with
a short id, into `<film>.mp4.json` beside the film. The render draws from a frozen copy of the code
and stores finished frames without loss, so it can go on after a stop. Next to each file of frames it notes which code and data it was made from. If one of them changes, or a
setting, only the files that used it are drawn again. A change in `film/timing.js` or the engine reaches every file. A change in one shot reaches its own files and those the same
browser drew after it had loaded that shot. One encoder then makes the film of all frames in a single pass. The frames are deleted after the film has passed its checks,
unless `--keep-frames` is given.

**The last check of a film.** First Python reads the index of the finished file. There must be one picture track and one sound track, H.264 and AAC, both switched on, with every
packet in its place and in step, and nothing that moves packets in time. Then a browser plays the film. Between 7 and 24 pictures are compared with the stored frames, in 16 x 9
fields. The sound is compared with the mix 50 ms at a time and in each channel, because the shortest words last 60 ms. What nobody saw or heard is "not checked", never "passed".
A film only counts as finished if the browser job ended well, says "passed" itself, and has compared the first picture, the last one and the sound over the full length.

| What is compared | Largest honest difference that was measured | Limit |
| --- | --- | --- |
| Light of a field, in levels of 0 to 255 | 1 with `--qp 24`, 2 with 34, 14 with 51 | 3.8, 5.6 and 21 |
| Colour of a field | 4, 9 and 35 | 9, 16 and 74 |
| Single pixels of a field, on average. This is where lost detail shows | 5, 11 and 34 | 8, 21 and 139 |
| What is left of the sound when the mix is taken away | 13 dB below the mix | 3 dB below |
| Sound early or late | less than 0.1 ms | 5 ms |

Measured on 24 December on 312 pictures from all 13 changes of scene (640x360, 4 samples), and on all 206 s of the mix, also when it is 20 and 40 dB quieter. Noise over all
frequencies, the hardest sound for AAC, leaves 5 dB. Places below -70 dB count as silent. The first 21 ms of a film are not compared, because AAC always starts softly there.
If one spoken word were silent in one channel, this would be noticed for 353 of the 356 words. The other three are very short and lie beside much louder sound.

**Colours.** A colour changed in the Studio reaches every scene without a reload, also the muscle shapes that are built in background workers. Tints that are written as
fixed numbers in a scene file or a shader do not follow the palette.

The Studio writes `palette`, `env`, `materials`, the shot camera and `melt`. `params` and the other handoff fields are for editing by hand. To drop all edits, save `{}`.

**Saving.** A save writes the edits as they were when Save was pressed, and it counts only when the file, read again, really has them. If somebody else changed or deleted the file, the Studio asks
before it replaces it, also when only `meta.note` is different. Fields it does not know, which the schema above does not allow, stay in the file. The details are in `docs/ENGINE.md`, "Studio edits".

State: edits are **tested** (`tests/tweaks.js`, one part of `tests/film.js`, and `tests/cold_boot.py` in a freshly started browser). The two schemas were tried with a small checker of our own. They fit the real
`film/tweaks.json`, both examples in `docs/ENGINE.md`, the example in `tests/film.js` and all fourteen transitions in `film/timing.js`. They refuse 39 inputs that
are wrong in one place each. After `leave` and `arrive` were added, the handoff schema was tried again: it fits the eleven entries in `film/timing.js` and refuses 0, a
negative number and text in the two new fields. The names in the schemas are the names in the code: colours, scenes, shots, material fields, camera fields.
The Studio does not check a file against them yet (**open**, small).

---

## 4. Offline Python Pipeline Spec

Python 3, standard library only, no network. The film never runs it and never needs it. All commands go through `python data/build.py`.

### Folders

```
data/
  build.py                    the one command
  README.md                   the rules for patient data and your steps
  adapters/  columns.py       the one table of column names: change it here if a release uses others
             table.py         reads CSV safely; no value ever appears in an error message
             cohort.py        statistics: from many people's visits to one curve. Knows no dataset
             proact.py        PRO-ACT
             answerals.py     access rules and column names only. Reads nothing
             ampals.py        access rules only. Reads nothing
  models/    conduction.py  junction.py  motor_unit.py  PARAMETERS.md
  lib/       ode.py           equation solver (Runge-Kutta, fourth order)
             trajectory.py    writes, checks and lists curve files
  schema/    trajectory.schema.json
  tests/     test_pipeline.py  fake.py        invented people only
  trajectories/  *.json  index.json           what the app reads
  raw/  private/                              yours. Git leaves both out. Better: keep them outside the project
```

### Route A: equations, worked out in advance

`python data/build.py models` writes seven files and the index. `check` makes them again and compares
every byte. Only Windows line ends may differ. It checks `index.json` and `PARAMETERS.md` as well. State: **tested**.

| Model | What it solves | Files | Drives the body? |
| --- | --- | --- | --- |
| `conduction` | A pulse along a myelinated motor axon, node by node, after McIntyre, Richardson and Grill 2002. Own solver | `conduction-healthy`, `conduction-dying-back`, 1.5 ms | No, waveforms only |
| `junction` | Packets of acetylcholine, the voltage in the muscle, and the chance that the muscle answers | `junction-healthy`, `junction-failing`, 12 ms | No, waveforms only |
| `motor_unit` | One hand muscle over 72 months: units go, neighbours take over fibres, fibres thin later | `motor-unit-slow`, `-middle`, `-fast` | Yes, the hand and arm |

The motor unit model in short: `N` is the share of units that still work, `I` the share of fibres with a working nerve, `F` the silent fibres that are still full size.

```
dN/dt = -k N
dI/dt = -k I + R          R = r (1 - I) max(0, 1 - I / (g N))
dF/dt =  k I - F / d - (their part of R)
```

The other letters, all in `data/models/PARAMETERS.md`:

| Letter | Value | Status |
| --- | --- | --- |
| `k` loss of units | 0.032, 0.05 or 0.116 a month (slow, middle, fast) | the first two from abstracts only, the third derived |
| `r` speed of rescue | 2 a month | our assumption |
| `g` how large a unit can grow | 2 times | derived |
| `d` how long a silent fibre stays full size | 1 month | our assumption |

It is an illustration guided by published ranges. It is not fitted to anyone and predicts nothing. `data/models/PARAMETERS.md` marks each number as verified,
abstract only, derived or our assumption. Several important ones, such as the speed of rescue and of thinning, are assumptions.

### Route B: from PRO-ACT tables to a group curve

State: **tested on invented people, never on the real files**. The column names come from public code, not from the data. A first real run may stop and name a column
that it cannot find.

| Step | What happens | Why |
| --- | --- | --- |
| 1. Find | Score table (needed), history and death tables (used if there) | |
| 2. Read | Names are matched without regard to capitals, spaces, dots and underscores. `<18` and other text are not numbers | A guess would be an invented number |
| 3. One score per row | All items there: their sum. Some items missing: the row is left out. No items: the stated total | Missing values are never filled in |
| 4. One clock | Months since the first visit. Or since the first symptom, if you ask for it. Never both | |
| 5. One person, one voice | Several scores on one day become their middle. Straight lines join a person's own visits, read once a month. Never outside the visits, never across a gap of more than 6 months | This is how irregular visits become a regular grid |
| 6. The group | Median and quartiles of the people seen in that month | `mid`, `lo`, `hi`: the middle half of the people |
| 7. Where it stops | Below half of the largest number seen, and always below 20 people | Later the curve would show who stayed, not how the disease goes |
| 8. Light smoothing | A straight-line fit over two months to each side. The file says how far it moved the points | |
| 9. Compare | The slope of the curve against the slopes of the people in it. More than 0.1 points a month apart: a warning on screen and in the file | |
| 10. Hide | Counts go down to a multiple of 10. Nothing about one person is written or printed | |
| 11. Write | One JSON file for each group: everyone, limb, bulbar, slow, fast. Checked before it is written | |

**About "monotone-safe".** The request asks for curves that never rise. We did not do that. Such a step turns the normal noise of a score into decline and
wipes out real improvement. In PRO-ACT, 25% of 3,132 people did not decline over 6 months (doi 10.1212/WNL.0000000000002251, abstract only). What we kept is the useful half of the idea:

- The smoothing never goes above or below the neighbouring months, so it invents no bumps.
- The film's own track and the six states run through their points without overshoot.
- Fields that are filled in from the six states never turn back, even if the curve in the file wavers.

### What only you can do

The PRO-ACT agreement does not let public AI tools process the data, code assistants included. So no assistant may run this, watch it or see the files. The command stops
when it notices an assistant's terminal, but it cannot notice all of them.

1. Register, and read both agreements. Say plainly that you make a film. The named purposes are scientific investigation, teaching and planning of research. A film is not on that list.
2. Ask NCRI in writing (mghproact@mgb.org) **before you show anything**: may a group curve appear in a public film, may its small file be in a public code repository, and which
   words of thanks do they want? The terms do not answer the first two questions. Silence is not permission.
3. Download the tables as CSV into a folder outside this project. Write down the date, because PRO-ACT gives no version number.
4. In a normal terminal:

   ```
   python data/build.py pro-act --raw D:\pro-act --out D:\pro-act-curves --downloaded 2027-01-15 --i-am-registered
   ```

5. Read the warnings. Look at the curve on your own computer only. For that, leave out `--out` and add `'/data/private/trajectories/'` to `FOLDERS` in `film/biology.js`.
   The curve then lies inside this project. Do not open the project with an AI assistant while it is there. Take the line out, and move the folder away, before you go on.
6. After a written yes:

   ```
   python data/build.py publish <id> --given-by "name, NCRI" --given-on 2027-02-01 --reference "subject of the e-mail" --out D:\pro-act-curves
   ```

   `--out` names the folder from step 4. Without it the command looks in `data/private/trajectories/`. It shows the limits of the curve and copies it only after you type yes.

The full text, with links and options, is in `data/README.md`. Read it on the day you start, because terms change.

**Answer ALS and the ALS Knowledge Portal (AMP ALS)** are **open**. Both need an institution that signs for you. Their two adapter files say what is needed and read nothing.

### Output JSON Schema

The file that counts is `data/schema/trajectory.schema.json`. This is the same shape, written shorter. The seven files in the project fit it.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:soma:trajectory:1",
  "type": "object", "additionalProperties": false,
  "required": ["schema", "id", "title", "meta", "time", "series"],
  "properties": {
    "schema": { "const": "soma.trajectory/1" },
    "id": { "type": "string", "pattern": "^[a-z0-9]+(-[a-z0-9]+)*$", "maxLength": 64 },
    "title": { "type": "string", "minLength": 3, "maxLength": 120 },
    "time": {
      "type": "object", "additionalProperties": false, "required": ["start", "step", "count"],
      "properties": { "start": { "type": "number" }, "step": { "type": "number", "exclusiveMinimum": 0 }, "count": { "type": "integer", "minimum": 2, "maximum": 5000 } }
    },
    "series": {
      "description": "Biology fields, 0 to 1. Only the ones that were really measured or computed",
      "type": "object", "minProperties": 1,
      "propertyNames": { "enum": ["upperMotorNeuronHealth", "lowerMotorNeuronHealth", "axonTransportEfficiency", "myelinIntegrity", "nmjAcetylcholineRelease", "muscleFiberVolume", "neuroinflammation", "clinicalFunctionScore", "nuclearTdp43", "tdp43Aggregation", "mitochondrialFunction", "axonIntegrity", "nmjInnervation", "collateralReinnervation", "conductionReliability", "fasciculation"] },
      "additionalProperties": { "$ref": "#/$defs/band" }
    },
    "signals": { "description": "Curves in real units, each with its own axis. The full rules are in the file", "type": "object", "minProperties": 1 },
    "meta": {
      "type": "object", "additionalProperties": false,
      "required": ["kind", "source", "sourceUrl", "accessed", "timeUnit", "timeZero", "n", "nAtRisk", "biases", "method", "generator", "licenceNote", "label"],
      "properties": {
        "kind": { "enum": ["cohort", "ode", "illustrative", "synthetic-test"] },
        "source": { "type": "string", "minLength": 3 },
        "sourceUrl": { "type": ["string", "null"], "pattern": "^https://" },
        "accessed": { "type": "string", "pattern": "^20[0-9]{2}-[01][0-9]-[0-3][0-9]$" },
        "timeUnit": { "enum": ["months", "days", "ms"] },
        "timeZero": { "type": "string", "minLength": 3 },
        "n": { "type": ["integer", "null"], "minimum": 0 },
        "nAtRisk": { "description": "People seen at each point", "type": ["array", "null"], "minItems": 2, "items": { "type": "integer", "minimum": 0 } },
        "biases": { "type": "array", "minItems": 1, "items": { "type": "string", "minLength": 10 } },
        "method": { "type": "string", "minLength": 10 },
        "generator": { "type": "object", "additionalProperties": false, "required": ["script", "version", "paramsSha256"], "properties": { "script": { "type": "string" }, "version": { "type": "string" }, "paramsSha256": { "type": "string", "pattern": "^[0-9a-f]{64}$" } } },
        "licenceNote": { "type": "string", "minLength": 10 },
        "label": { "description": "The words to show beside the curve", "type": "string", "minLength": 3, "maxLength": 90 },
        "cohort": { "description": "Only for people: group, scale, smallest group, slopes, settings. The full rules are in the file", "type": "object" }
      }
    }
  },
  "$defs": {
    "values": { "type": "array", "minItems": 2, "items": { "type": "number", "minimum": 0, "maximum": 1 } },
    "band": {
      "type": "object", "additionalProperties": false, "required": ["mid", "lo", "hi"],
      "properties": { "mid": { "$ref": "#/$defs/values" }, "lo": { "oneOf": [{ "$ref": "#/$defs/values" }, { "type": "null" }] }, "hi": { "oneOf": [{ "$ref": "#/$defs/values" }, { "type": "null" }] } }
    }
  }
}
```

Rules that a schema cannot express, checked by `data/lib/trajectory.py` before a file is written:

- Every list is as long as `time.count`. `lo` and `hi` are both there or both `null`, and `lo ≤ mid ≤ hi`.
- A file about people needs `n`, `nAtRisk` and `cohort`. No point rests on fewer than 20 people, and every count is a multiple of 10.
- In every other file `n` and `nAtRisk` are `null`, and there is no `cohort`.
- The label of a computer model says that it is a model. The label of invented people says SYNTHETIC TEST, and the app refuses such a file.

**What `lo` and `hi` mean.** For people: the middle half. For a model: the range over our own choices of numbers. Never a confidence interval.

**A gap in the format.** `handStrength` and `otherRegionsHealth` were added to `film/biology.js` on the evening of 23 December 2026. The file format does not allow them yet.
So the motor unit files store the strength of the hand under the name `clinicalFunctionScore`, and `film/biology.js` reads it as strength. To close the gap:
two new lines in `data/schema/trajectory.schema.json`, the new name in `data/models/motor_unit.py` (six places, and the
sentence about it in `biases`) and in the muscle test in `data/tests/test_pipeline.py`, then `python data/build.py models`. `film/biology.js` already reads both forms.

### From a file to the picture

A file moves the hand and the arm if it holds at least one of `lowerMotorNeuronHealth`, `nmjInnervation`, `handStrength` and `muscleFiberVolume`. Every value the file does not hold is labelled `derived`, `filled` or `held` in `meta`.

**A PRO-ACT curve holds a clinical total and nothing else. So it moves no picture, on purpose:** the same total can mean weak hands in one person and trouble with
speech in another. It belongs in Explore as a line with its middle half, its label and its number of people. That small drawing is **open**, see phase 4.

---

## 5. Phased Implementation Checklist

The order is: finish the film, let a clinician read it, render it. Only then plug real data into Explore. The scenes do not change after phase 1,
because all data arrives through the biology layer.

### Phase 0. Foundation

- [x] Engine, clock, six scenes, fourteen shots, voice, music and sound
- [x] `film/biology.js` and `film/biology-map.js`, checked by `tests/biology.js`
- [x] Handoff maths and saved edits, checked by `tests/camera.js`, `tests/film.js`, `tests/tweaks.js`
- [x] Time notes and the fact-check list, checked by `tests/timescale.js`
- [x] Offline models, the format and its checker, checked by `python data/build.py check`
- [x] Biology panel in Explore: healthy, early, late, single values, model curves

### Phase 1. Finish the picture

- [ ] Close the last faults in scenes and shots. Then freeze them
- [x] Fill `HANDOFF` in `film/timing.js` (part 3): eleven changes have a subject. `stress` and `loss` have none, on purpose
- [x] Give `axon`, `junction` and `unit` an anchor that stays on the subject, then add their pairs
- [ ] Look at each transition: `python tools/soma.py film --args "mode=transitions"` puts all 13 into `out/preview/transitions.mp4`.
      For one of them as still pictures: `python tools/soma.py sheet --only cord,neuron --from 42 --to 44.5 --n 12 --out out/check/into-neuron.png`
- [ ] Look at every time note and label together in the finished picture
- [ ] Optional: let single shots take their disease values from `bind`. Not needed for this film

Done when: all tests pass, and one draft at 1280x720 with 8 samples runs from start to end without a fault.

### Phase 2. Medical review

Not done yet. The film was rendered as a showcase of the engine before this phase, and it says nowhere that it was medically reviewed. A changed line or picture needs a new render.

- [ ] Make the sheet: `python tools/soma.py script tests/timescale.js`. It writes `out/timescale/review.md`. Print that file
- [ ] Give the sheet and the draft to a clinician who treats people with ALS. If time is short, start with the 19 high-risk points
      and one text of the app: `docs/review/high-risk-review.html` asks them with pictures, in about 20 minutes. `high-risk-review-text.html` is the small page without pictures. A yes there approves no point of the film. Sources, our doubts and ideas for other words come after the last question
- [ ] Before you send that page: run `tools/review-packet.js` with `part=list`. It names the pictures that must be drawn again. Then `part=pictures`, then `part=page`
- [ ] Put each answer in `REVIEWS` in `film/references.js`, as the page prints it, with name and date. Two answers to one point go into one list. Finish this before phase 3, so the film and its checks belong together
- [ ] Change what is wrong. A changed spoken line needs a new recording, and its check needs a new review
- [ ] Ask at least one person who lives with ALS, or a family member, whether the tone is right

Done when: `part=state` says that every high-risk point is approved. An answer alone is not enough. Until then the film may not say that it was medically reviewed.

### Phase 3. Final render, 3 minutes 26 seconds

Done on 25 December 2026, on a rented computer with two graphics cards: 1920x1080 in H.264 and 3840x2160 in HEVC with 10 bit, 24 samples, 12,360 pictures each.

- [ ] Freeze everything in `engine/` and `film/`, with `film/tweaks.json` and `film/references.js`
- [ ] `python tools/soma.py film --out media/the-message.mp4` (1920x1080, 60 frames a second, 24 samples). It needs about 20 GB of disk while it works;
      the program asks for about 30 GB free before it starts
- [ ] Watch it once from start to end with sound
- [ ] Keep `media/the-message.mp4.json`, which holds the settings and the exact edits, and `media/the-message.mp4.report.json`, which holds the measurements
- [ ] The words "not medical advice" and the thanks are on the page and in the text beside the film

**The film is finished here.** Nothing below may change `film/shots/`, `film/scenes/` or `film/timing.js`.

### Phase 4. Get Explore ready for real curves, still with model curves

- [ ] Draw a small line chart in the biology panel: `mid` as a line, `lo` to `hi` as a band, the label, the number of people and the first of the biases
- [x] When a curve is chosen, say in the panel which values are measured, derived, filled, held or changed by hand
- [ ] Add `handStrength` and `otherRegionsHealth` to the file format, if part 4 still says that they are missing
- [ ] Decide what `conductionReliability` should do on screen. `arrives()` is ready and tested, but nothing calls it
- [ ] Test it with an invented file, the way `tests/biology.js` feeds its own. Never put invented people into `data/trajectories/`

Done when: a file that holds only `clinicalFunctionScore` shows its line, and the body does not move.

### Phase 5. Real group curves

- [ ] You: register, ask NCRI, download, run `pro-act` (part 4). No assistant takes part
- [ ] You: correct `data/adapters/columns.py` if the command names a missing column. Only names, never a row of data
- [ ] You: is the result plausible? The first PRO-ACT paper found a loss of 1.02 points a month on average (doi 10.1212/WNL.0000000000000951, abstract only)
- [ ] You: wait for the written answer. Then `publish`
- [ ] The new file and its line in `index.json` appear in the list of Explore by themselves
- [ ] Put the thanks on the page, word for word as NCRI asks
- [ ] Have a clinician or a statistician read the label, the biases and the words around the curve

Done when: the curve is in Explore with its number of people and its limits, and no scene file has changed since phase 1.

### Phase 6. Later, and only if it is wanted

- [ ] A control for `interventionProfile` in Explore. The function is **tested**, the control is **open**. Show the notice at all times. Use a published trial only with its number
      and its result, and never let one field change another. This is not a simulator
- [ ] Answer ALS or AMP ALS, if an institution signs
- [ ] The two schemas of part 3 as files, checked when the Studio saves

---

## What was checked for this document

All of this ran on 23 December 2026, on a copy of the project, while other parts were still being edited, except where a row says 24 December. Run it again before you rely on it.

| Check | Result |
| --- | --- |
| `tests/biology.js`, `tests/camera.js`, `tests/film.js`, `tests/tweaks.js` | pass |
| `tests/timescale.js`, the rules, the review and the sheet: 70 points, 19 of them high risk. Not whether notes and labels collide in the finished shots | pass |
| `python data/build.py check`, and all 44 tests of the data tools, in two parts | pass |
| The code blocks in part 2: every name exists, the example runs. The table of fields and the paragraph about interventions match the code | pass |
| The three schemas: 37 inputs that must fit, 86 that must not. The short curve schema and the real one agree on every curve that was tried | pass, with a small checker of our own. No full JSON Schema program was available |
| The eleven handoffs in part 3, on 24 December | measured at 60 frames a second with `tests/joins.js` and `tests/transitions.js`. Not watched at full speed yet |
| `tests/order.js`, on 24 December: 1,126 moments and 56 pictures of the whole film, forwards, backwards and in mixed order | pass, all identical |
| `tests/cold_boot.py`, part `palette`, on 24 December: 56 new colours, once in `film/tweaks.json` and once typed into the code | pass, 43 pictures are the same byte for byte |
| `tests/cold_boot.py`, part `edits`, on 24 December: light, material, camera and handoff edits, in the file and typed into the code | pass, 47 pictures are the same byte for byte |
| `tests/cold_boot.py`, parts `lines`, `jump`, `broken` and `film`, on 24 December. For `film`: two frames made with the film command | pass |
| `tests/export_test.py`, on 24 December: the export, all parts, with small test films | pass |
| The panel in Explore | read in the code, not tried |
| The commands `film` and `sheet` | tried with test films, with short parts of the film and at small sizes. The full film was rendered on 25 December at 1920x1080 and at 3840x2160 with `tools/render-there.py` |
| The command `publish`, and a real PRO-ACT file | not tried |
| The science | not checked here. `docs/biology-table.md` and `film/references.js` say how far each source was read. No clinician has seen the film |
