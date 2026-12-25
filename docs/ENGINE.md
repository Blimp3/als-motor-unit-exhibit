# Soma engine guide

Soma is our own WebGL2 engine for medical animation. No libraries. Plain ES modules, no build step.

**The main idea.** A finished frame is the average of N full sub-frames. Each sub-frame has its own instant inside the shutter, its own
point on the lens, sub-pixel offset, light position and dissolve threshold. So motion blur, depth of field, antialiasing, soft shadows
and cross-fades are all real, and all come from the same loop.

`engine/samples.js` spreads these five evenly for any number of sub-frames, and in orders that do not follow each other: if the lens
walked round in step with the shutter, a moving, blurred point would be wide in one frame and thin in the next. The shutter time is cut
into N equal parts and each is used once, evenly around `t`; a single sub-frame looks exactly at `t`. The final colours (exposure, bloom,
tint and the rest of `POST`) are those of `t` itself. `tests/engine.js` measures all this.

**The one rule.** Everything is a pure function of time. `update(t, params)` must give the same picture for the same input, in any
order, with no memory of earlier calls. No `Math.random`, no `Date`, no counters. Use `rng(seed)`, `hash1`, `noise3`. The renderer jumps
around in time and calls `update` many times per frame, so keep it cheap (aim below 2 ms) and stream instance data only when it changes.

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
| `engine/samples.js` | when and from where each sub-frame looks: shutter, lens, pixel, light, dissolves |
| `engine/gl.js`, `engine/shaders.js` | thin WebGL2 layer; GLSL library, lit tissue shader, post chain |
| `engine/check.js` | checking mode for shaders, used only by tests: notes every calculation without a defined result, on any graphics card |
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
| `app/record.js` | the Record button of the Studio: choices, progress, Stop, the link to the finished video |
| `app/web.js` | the same page on a plain website: no Save and no Record, changes stay in the visitor's browser |
| **Tools and tests** | |
| `tools/soma.py`, `render.html` | serve, stills, sheets, tests, final render, the reel of transitions; `render.html` is the page the hidden browser opens |
| `tools/encode.py`, `tools/add_sound.py`, `tools/add-sound.js` | the film with ffmpeg: one silent film out of the stored frames; the sound under a silent film |
| `tools/render-there.py`, `tools/pack.py`, `tools/nine.py`, `tools/onecard.c` | the films on a rented Linux computer: the one command there, the package for it, nine pictures that show whether its cards draw right, one card for each browser |
| `tools/voice.py` | makes the narration again |
| `tools/probe.py` | how much memory the hidden browsers take. The film command uses it with `--probe` |
| `tools/review-packet.js` | builds the two pages in `docs/review/` from the high-risk checks of the film, one with pictures and one without |
| `tests/*.js`, `tests/voice_test.py`, `tests/export_test.py`, `tests/soma_test.py` | run with `python tools/soma.py script tests/<name>.js`, `python tests/voice_test.py`, `python tests/export_test.py` and `python tests/soma_test.py` (the last one needs no browser) |
| `tests/order.js` | plays the film forwards, backwards and in a mixed order. Each moment must look the same every time, with its lettering, and light beams must not use another scene's shadows |
| `tests/engine.js` | what the engine promises, on tiny pictures: even and independent sub-frames, dissolves, unsuitable graphics chips, programs given back |
| `tests/cards.js` | will other graphics cards draw the same? Finds every shader calculation without a defined result, in the whole film and in the Explore room |
| `tests/review-sheet.js` | when an answer of a clinician counts, and what the review page does with it: tabs, keyboard, phone, paper. `view=saved` compares the saved pages with the film of today |
| `tests/transitions.js` | measures the 13 changes of scene: zoom, light and voice. Writes `out/transitions/report.md` |
| `tests/joins.js`, `tests/joins.json` | does the subject of each handoff keep its place and size, and has it moved since the numbers in the second file were kept |
| `tests/cold_boot.py` | does a freshly started browser use all of `film/tweaks.json`. Run it with `python tests/cold_boot.py` |
| `tests/save_test.py` | how the server saves `film/tweaks.json`, with a stand-in for the file. Run it with `python tests/save_test.py` |
| `tests/record_test.py` | who may record from the Studio, with which choices, one at a time, and that Stop and the end of the server leave no process. A stand-in plays the film command. Run it with `python tests/record_test.py`; `python tests/record_test.py Real` makes one real second |
| `tests/export.js`, `tests/sync.js`, `tests/mp4_report.py` | a finished film: are its pictures the stored frames, do sound and picture stay together, what does the file say about its colours |
| `tests/check_test.py`, `tests/check.js` | can the checks of a finished film be fooled? Plants about 60 faults in small films and in the player. Run it with `python tests/check_test.py` |
| `tests/encode_test.py`, `tests/add_sound_test.py`, `tests/render_there_test.py` | the way with ffmpeg. `tests/encode_standin.py` takes the place of ffmpeg and goes wrong on demand; with `SOMA_FFMPEG` the real one is asked too. Run them with `python tests/<name>.py`, or some parts: `python tests/encode_test.py c h` |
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

## Scene

```js
export default async function (E) {
  const skin = E.material({ name:'soma', color:'#ff8a5b', sss:.8, sssColor:'#ff3d6e', trans:.5, rough:.4, rim:.5, rimColor:'#ffd9a8', surf:`...` });
  const body = E.mesh(geo, skin, { pos:[0,0,0], rot:quat, scale:1, parent:group });
  return E.scene({
    name:'neuron', nodes:[body, ...], env:{ ...overrides of ENV0... },
    params:{ fire:0, sick:0 },                       // defaults; shots and the explorer drive these
    update(t, p, scene) { body.rot = ...; body.set({ uFire:p.fire }); scene.env.exposure = ...; },   // set every value you ever change, every call
    anchors:{ soma:[0,0,0], tip:p => [...] },        // named world points for labels, picking and dives
    cams:{ wide:{ eye, at, fov, aperture, focus }, close:(t, p) => ({...}) },
  });
}
```
`E.group({pos,rot,scale,parent})` makes a transform node. `mesh.matrix = mat4` overrides pos/rot/scale. `mesh.visible`, `mesh.fade` (0..1, true
cross-fade for opaque materials), `mesh.order` (transparent draw order), `mesh.center` (sort point), `mesh.shadow`.

**Camera**: `{eye, at, up, fov (vertical degrees), focus (distance or world point), aperture (lens radius in world units), roll, near, far}`.
Default near .05, far 200. Aperture guide: subject distance x 0.01 to 0.03.

## Material fields

`color rough spec metal` · `sss` 0..1 soft wrap light with `sssColor` bleeding into the shadow side · `trans` light through thin parts ·
`rim rimPow rimColor` fresnel edge glow · `emissive` (linear or hex; use `rgb('#hex', gain)` for HDR; bloom starts near 1.1) · `alpha` ·
`blend:'opaque'|'alpha'|'add'` · `side:'front'|'back'|'double'` · `backfaces:false` (skip the inner pass of a double-sided shell) · `ao` 0..1 ·
`vertexColor` / `instanceColor` multiply those streams into the colour · `skin` bone skinning (`mesh.bones` = Float32Array of 52 mat4) · `uniforms:{uX:1, uV:[..]}` (numbers → float, arrays of 2-4 → vecN, longer → float[n]) set per mesh with `mesh.set({uX})`.
`mesh.set` also takes `color emissive rimColor sssColor`.

**Hooks (GLSL ES 3.00)**
```glsl
void deform(inout vec3 p, inout vec3 n, VIn v)      // vert: local space, before skinning and instancing. v.pos v.uv v.col v.icol v.dat v.ipos, uTime
void deformWorld(inout vec3 p, inout vec3 n, VIn v) // vert: world space, optional, needs deform-style material.vert too
void surface(inout Surface s, FIn f)                // surf: f.P world, f.N, f.V to eye, f.L local rest position, f.uv f.col f.icol f.dat f.z
```
`Surface`: `albedo rough spec metal N sss sssCol trans emis rim rimPow rimCol alpha ao`. Helpers in both: `vnoise fbm(0..1) worley(x=d1,y=d2,z=id) hash11 hash12 hash13 hash33 rot2 sat`; fragment only:
`bump(N, P, height, strength)` tilts the normal by any height value. An opaque material with `s.alpha` below 1 dissolves by dither, which the sub-frame average turns
into true transparency (order-independent!), so it is the best way to make see-through solids when samples are 16 or more. `blend:'alpha'` is smoother for big clean shells.
Each material dissolves in a rhythm of its own, so two half gone things show both: half of the front one, a quarter of the rear one, a quarter of
what lies behind. `dissolve:'name'` on a material or mesh lets several share one rhythm; they then go as if they were one thing. `dissolve:'!name'`
takes exactly the places that the others leave free: one thing turns into another without a hole (give them alphas that add up to 1). Set it when the thing is made, not in `update`.

**What only some cards forgive.** Call `bump`, `dFdx`, `fwidth` (and `texture` with mipmaps) before an `if`, never inside one: `vec3 k = bump(...); if (near) s.N = k;`. `discard` in a surface is safe, the engine
carries it out at the end. `smoothstep` needs its smaller limit first; `ramp(a, b, x)` may also run downwards. `pow` needs a base of 0 or more: `pow(abs(x), 2.)`. `tests/cards.js` finds what was forgotten.

**Instancing**: `E.mesh(geo, mat, {instances: instances([{pos, scale, rot, col, dat, scl}])})`. Animate thousands of things in the vertex hook from `v.dat` seeds and
`uTime`-independent uniforms you pass in (for example `uniforms:{uT:0}`), or call `mesh.stream({count,pos,...})` with prebuilt typed arrays for small crowds.

**Conventions**: `tube` uv.x runs along the length 0..1 and uv.y around it. Keep each scene about 1 to 20 units in size and tune `env` to that.

## Environment (`env`)

Backdrop `bgTop bgMid bgBot bgGlow bgGlowDir bgGlowSize bgGlowAmt bgClouds bgCloudScale bgHook` (GLSL `vec3 background(vec3 c, vec3 dir, vec2 uv)`, with `bgUniforms`) ·
fog `fogColor fogDensity fogStart fogMax fogToBg` (1 = melts into the backdrop) · lights `keyDir keyColor key`, `rimA* rimB*`, `sky ground ambient softbox`, `points:[{pos,color,power,radius}]` (up to 8) ·
shadow `shadow shadowSoft shadowBias shadowCenter shadowRadius` (fit the radius tightly to the subject) · `ao aoRadius aoTint` · light shafts `shafts shaftRange shaftNoise shaftAniso`
(they are cut by the same shadows, also when `shadow` is 0) ·
grade `exposure bloom bloomThreshold saturation contrast tint lift vignette chroma grain flash`. All of it may change over time inside `update`.

### A scene in Explore

A scene file may also export `atlas`. Explore then shows it as a stop of its own:

```js
export const atlas = {
  title: 'The lower motor neuron',
  camera: { eye:[..], at:[..], fov:40 },         // where a visit starts. Without it: scene.cams.explore, then .wide
  info: [{ anchor:'soma', title:'Cell body', normal:'What it does.', als:'What changes in ALS, with its limits.' }],
  params(state, t) { return { ... }; },          // state 0..5 = the six states, halves too. t = seconds on Explore's own clock, any value
};
```

## Shot

```js
export const scenes = ['cord'];
export function layer(t, u, S, shot) { return { scene:S.cord, params:{...}, camera:{...} }; }  // t film seconds, u = t - shot.start. Must stay valid 2 s past the end and 0.1 s before the start
export const dive = (t, S) => S.cord.anchor('poolNeuron');   // world point the next iris opens from
export const labels = [{ text:'Front horn', sub:'optional small line', anchor:'horn', from:37, to:41.5, side:'left'|'right' }];
export const hits = [{ t:38, s:'shimmer', g:.6, pan:0 }];
```
Sounds: `whoosh impact sparkle pulse(electric zip) node(tiny tick) synapse(pluck) step(walker tick) fuse(soft pop) bind(glass) contract(low stretch) clump(dull thud) stall(grinding down)
release(soft tear) grow(rising shimmer) fade(falling tone) twitch heartbeat title swell drop`. `g` 0..1, optional `dur` seconds, `pitch` ratio.

## From one scale to the next

Every scene has its own space of about 1 to 20 units. Nothing is ever stored in one shared "real size" space, so no coordinate gets large and
nothing can shake: at 20 units the rounding of the graphics chip is about 75 times smaller than one 4K pixel.

Two spaces that share no units can still be joined, because a handoff only compares things measured **on the picture**. During a transition
(`q` from 0 to 1) `film/camera.js` gives both cameras the same

| Matched | How |
| --- | --- |
| field of view | one shared lens. Each camera moves in or out so its framing at the focus stays the same |
| blur | one shared blur, as a share of the picture height. It rises a little half way (`melt`), so the surroundings soften while the subject stays sharp |
| place | the subject sits at the same spot of the picture in both worlds |
| size | the subject grows through the change instead of jumping. A camera moves at most `closer` or `back` times; the iris covers what is left |

At `q = 0` the old camera is exactly itself, at `q = 1` the new one is, so this matching never changes anything outside its transition.

Two fields reach a little further, on purpose. `leave` and `arrive` bend the zoom of the two shots around the change, so that both worlds move the same way.
`leave` moves the old camera. It grows from 1 second before the change starts. `arrive` moves the new one. It is gone 2 seconds after the start.

```js
// film/timing.js
export const HANDOFF = { neuron: { from: ['poolNeuron', .102], to: ['nucleolus', 1.35], leave: .77, arrive: 1.06 } };   // key: the shot we go INTO
```

| Field | Default | Meaning |
| --- | --- | --- |
| `from`, `to` | none | `[anchor, radius in that world's units]`: the same thing in the old and in the new world. Without them only lens and blur are matched |
| `melt` | .014 iris, .006 fade | extra softness half way, share of the picture height |
| `fov` `blur` `place` `size` | 1 | how strongly each is matched, 0 to 1 |
| `closer`, `back` | 2.6, 1.8 | the most a camera may move in or out |
| `leave`, `arrive` | 1 | how many times closer the old and the new camera are while the change runs. Below 1 = further away. They keep the zoom from turning round |

The kind and length of a transition stay in `SHOTS` (`in: { type: 'cut' \| 'fade' \| 'iris', dur }`). An iris starts fully closed.

Eleven of the thirteen changes have an entry in `HANDOFF`. Only the changes into `stress` and `loss` have none, on purpose. `docs/SPEC.md`, part 3, lists all subjects.

`film.js` brings a scene to time `t` before it asks a shot for its camera. A camera that follows a moving anchor therefore never reads the
position of an earlier picture, and several render workers always agree. A shot that reads no anchor is asked only once per moment, and a scene
that already stands at this moment with the same parameters is not updated again. `tests/camera.js` and `tests/film.js` check this with invented cameras and toy
worlds. `tests/joins.js` measures the joins of the real film.

## Biology

One pure function describes the body at any moment. It knows nothing about shapes, and no scene knows where the numbers come from.

```js
import { getBiologyState, loadBiology } from './film/biology.js';
import { bind, gain } from './film/biology-map.js';
await loadBiology();                                         // once, before the first frame: reads data/trajectories/
await loadBiology({ need: ['motor-unit-middle'] });          // for a render that depends on one curve: stops with the reason if it is not there
const bio = getBiologyState(t);                              // what the film shows at t
getBiologyState(t, { state: 2.5 });                          // between two of the six states
getBiologyState(t, { progression: .4, set: { muscleFiberVolume: .7 } });      // `set` always has the last word
getBiologyState(t, { trajectory: 'motor-unit-middle', months: 18 });          // a curve from a file
scene.update(t, { ...choreography, ...bind('axon', bio) });  // disease look from biology, movement from the shot
```

- The values are illustrative: 0 and 1 are the ends of what the film can show, not measured percentages.
- Timed events are multiplied, never replaced: `release: curve * gain('junction', bio).release`.
- `state.meta` says which values come from the file (`measured`), only repeat another curve of it (`proxy`), follow from it (`derived`) or were filled in (`filled`, `held`), which ones `set` has changed (`byHand`, and then in none
  of the other lists), and names any override it had to ignore.
- The third argument, `interventionProfile`, only slows the fields it names. Nothing else reacts, because this is not a simulator. Its result
  always carries the notice "Illustrative or cohort-derived. Not a prediction of treatment effect."
- The full table of fields, scenes and sources is in `docs/biology-table.md`. The Python side and the rules for patient data are in `data/README.md`.
- The film's shots were timed by hand and set their own disease values. Explore uses `bind`. A shot can change over at any time, one knob at a time.

**In Explore:** press Biology (key `b`). The camera stays, and the panel moves the scene between Healthy, Early ALS and Late ALS, along a curve from
a file, or one value at a time. A new file in `data/trajectories/` with its line in `index.json` appears in the list by itself. No scene changes.

## How long it takes in life

A film shows milliseconds and years at the same speed. `film/timescale.js` says so on screen, in three kinds: signal (milliseconds), transport (days to
weeks) and disease (months to years). `film/film.js` draws the note right after the labels, and labels keep out of its way.
Where nobody has measured a time in people, the note says "time not known in people" and "pace chosen for the film", never "speeded up". Every note names what it times.

`film/references.js` holds one check for every narration line, main picture event and note:

```js
{ id:'n13', of:'voice', shot:'stress', scene:'neuron', from:110.6, to:119.4, claim:'(read from timing.js)', kind:'human tissue', risk:'high',
  narration:['(the lines around it, read from timing.js)'], refs:[{ title, url, status:'verified'|'abstract-only'|'unverified' }], question:'One thing a clinician should judge', doubt:'what we are unsure about, printed after the answer', review:[] }
```
`status` says how far we read the source, not that it proves the claim. `review` stays empty until a person fills it in. Only the verdict "correct" approves a point, with the full name of a person and a real date, and only for the question, words on screen, narration and pictures that person saw: change one of them and `stateOf()` says "open" again. Every note keeps its point open until somebody has read it and added `answered: { by, date, note }` to the entry. An objection stays until somebody answers it in the same way, or the same person says "correct" to the film of today (on a later day, if the film has not changed). Several answers to one point are a list. `today()` in `tools/review-packet.js` adds what a viewer sees today, `toMarkdown()` prints a sheet to send.
**No clinician has reviewed the film.**

```
python tools/soma.py script tools/review-packet.js --args "part=list"                     # which questions and pictures are older than the film?
python tools/soma.py script tools/review-packet.js --args "part=accept only=n13"          # after reading the question again: it fits the words of today
python tools/soma.py script tools/review-packet.js --args "part=pictures only=stress"     # draws its pictures. A shot, or the id of a point
python tools/soma.py script tools/review-packet.js --args "part=page"                     # both pages. pictures=no makes only the small one, film=https://... adds a link to the film
python tools/soma.py script tools/review-packet.js --args "part=state"                    # which points are approved, blocked or open, and why
python tools/soma.py script tools/review-packet.js --args "part=join"                     # two people have answered: prints REVIEWS with all answers to one point in one list
```
The questions stand in `film/references.js`. `docs/review/questions.json` holds the moment of each picture and the words that the question was written for. The tool
writes to `out/packet/` where the server may not write to `docs/review/`, and says which files to copy. An answer from the page without pictures can object, but not approve.

## Studio edits

The Studio never writes to a scene, a shot or the palette. It writes one file, `film/tweaks.json`. The app and the final render read it with the
same function, `loadTweaks()` in `film/tweaks.js`, so both always show the same picture.

```json
{
  "schema": "soma.tweaks/2",
  "palette":  { "signal": "#ffcc00" },
  "scenes":   { "neuron": { "env": { "exposure": 1.1 }, "materials": { "soma": { "rough": 0.3 } }, "params": { "glia": 0.2 } } },
  "shots":    { "cord": { "camera": { "yaw": 4, "pitch": 0, "dolly": 1.1, "panX": 0, "panY": 0, "fov": 0, "roll": 0, "blur": 1 } } },
  "handoffs": { "neuron": { "melt": 0.02 } },
  "meta":     { "savedAt": "2026-12-23T19:40:00.000Z", "note": "" }
}
```

Every part is optional and holds only what was changed. `yaw`, `pitch`, `roll` and `fov` are degrees added to the shot's own camera, `dolly` and
`blur` multiply (1 = no change), `panX` and `panY` are shares of the picture. A field with its neutral value does nothing. To make an edit permanent,
copy the value into the scene or shot file and delete it from `tweaks.json`. To drop all edits, save `{}`.

A colour changed in the Studio reaches every scene without a reload. The scene you see is built again at once, the others when you open them. This also
holds for the muscle shapes, which are built in background workers. `E.release(oldScene, livingScenes)` then gives back the shader programs that no scene uses any more. Many tints are fixed numbers in the scene files and shaders and do not follow the palette.
The page reads `film/tweaks.json` when it opens, and again before and after it saves. The final render reads it each time it starts.

**Saving.** A press of Save writes what is on the screen at that moment. Later edits stay unsaved until the next press. After writing, the page reads the file again, and only what is
really in it counts as saved. If the file is another one than this page knows, or was deleted, nothing is written and the button asks "Save anyway". This holds for every
difference, also a note in `meta`, and for a file that the page could only read in part, because it is not UTF-8 or a group such as `meta` is only text. The replaced file is kept
as `out/tweaks-before-<number>.json`. Fields that the Studio does not know stay in the file. If a save fails, the page says why, downloads the edits of the last press and keeps
them marked as unsaved.

The page sends `POST /__save?path=film/tweaks.json&was=<SHA-256 of the file that the page has just looked at, or none>`. The server answers 200 with `{"sha": "..."}`, 409 if the file
has changed since, or 500 with `{"why": "..."}`. After 409 and 500 nothing is written. If another program holds the file open, the server tries again for about five seconds and looks each time at what
is there. Without `was` it saves without that look. The version before the last save is in `out/tweaks-before-last-save.json`. `python tests/save_test.py` checks the server, `tests/app.js` the page.

**On a website.** The page also runs from a plain web server that only hands out files, for example GitHub Pages, in any sub-folder. `tools/soma.py` answers only at `127.0.0.1` and `localhost`, so at every other address `app/web.js`
says `WEB`, and the page asks for no `__save` and no `__record`. The Studio then remembers each change in the browser (`localStorage`, one entry for each folder), Save becomes "Download my changes" and gives a `tweaks.json`
for the `film` folder, and "Back to the original film" drops everything. `http://127.0.0.1:8080/?web` shows the page like that at home; `film/tweaks.json` is only read. Check: `python tools/soma.py script tests/app.js --args "only=web"`.
The Film room looks there for one file, `media/the-message-phone.mp4`, and for `media/the-message-phone.mp4.json` with its pictures a second. The live film takes its sound from that file too, so no separate sound file has to be on the website. Without the file the engine draws the film, silently.

**Recording.** The Record button makes a video of the open shot, or of a part of the film, with the edits that are **saved**. `serve` runs the film command for it as a child (`Clips` in `tools/soma.py`), one at a time, and the file gets a new
name every time: `out/clips/<shot>-<shape>-<number>.mp4`. Only a page of ours on the same computer can ask (`POST /__record`), every tab has a key of its own, and only the tab that started a recording can see it, stop it or open its file; a reload keeps the key.
The page sends words from fixed lists and two numbers, never a part of a command. Stop ends the film command with its browsers and keeps nothing. After a failure, or if the server ends, the finished frames stay: the same choices go on with them, other choices delete them. The form then has the choices of
the failed recording again, also after a reload, and before a start with others it says what would be deleted. For 0.8 seconds after a press on Start, Stop or Save first the buttons below the folds do nothing: they move, and the second half of a double click would hit Save or Undo.
A tab that is closed cannot stop its recording any more: bring it back with Ctrl+Shift+T, or close the server.

`python tests/cold_boot.py` checks that no edit gets lost on the way. It takes about 11 minutes. Its parts can run one by one, for example
`python tests/cold_boot.py palette`. The others are `edits`, `lines`, `jump`, `broken`, `film` and `plant`.

The final render writes `<film>.mp4.json` next to the film with the settings, the exact edits it used and a short id for them. It first makes a copy of all code and
draws the whole film from that copy, so nobody can change the picture half way.

The workers store finished frames without loss in `out/frames/<film>/`, about one second in each file, and note next to each file what it was made from. Then one
encoder reads all frames in order and makes the whole film in a single pass, so nothing is joined. Run the command again after a stop, and only missing, damaged or
outdated files are drawn. If only the encode failed, only the encode runs. When the film has passed its checks the frames are deleted; `--keep-frames` keeps them, for
example for a draft you want to change. As long as the frames are there, new music or effects redraw nothing. A new voice does, because the captions follow it.
Each file of frames has checksums for its header and for every frame, and the note beside it (`.frames.json`) names the file it is about. So a changed or half written file, and
a file beside the note of another one, are drawn again. Frames stored before 24 December 2026 lack one of these and are drawn again once. An outdated file stays until a new one takes
its place. If something breaks in a worker, its file goes back to the others, or the render stops and says why.

The full film needs about 20 GB of disk while it works; the program asks for about 30 GB free before it starts. It stops before the first frame if the sound mix was
made with another voice than the captions, the graphics card is not used or cannot add up float pictures (the engine tries this out on two pixels each time it starts), the disk is too full or `film/tweaks.json` cannot be read. More than 1 GB of stored frames for other settings is
never deleted without `--fresh`.

Captions need the word times in `film/audio/voice.json`. Every line of `film/timing.js` must be there with all its words, at its place in the film. If the file is missing or cut short, or a
line does not fit, a render with captions stops before the first frame and names the line. In a new recording the times between two pauses are estimated: the render names these lines and goes on.
When words are missing, sheets and the page go on with estimated times; `film.problems` and the browser console say it.

The sound must be a WAV file with 16 or 24 bit PCM or 32 bit float, one or two channels, 44.1 or 48 kHz. It must last until the end of the last picture and may not be longer than the
film. `film/audio/render-audio.js` writes `made.json` beside the mix, with the SHA-256 of the voice and of every other part that went in. If one of them is different now, the render stops: mix again.
Without this note nobody can tell, so the render warns and goes on. All this is checked before the first frame. Then the render takes its own copy, and only that copy is encoded. `<film>.mp4.json` holds its SHA-256. If you mix again while
the film is made, the film keeps the sound from the start, the command says so and leaves the frames, and the next run only encodes. If the voice is made again meanwhile,
captions and sound of this film still belong together, but both are the old ones: run the command again.

At the end it checks the finished file, in two steps. Python reads the index: order of the boxes, colour numbers in the box and in the stream itself, and for every single
packet of picture and sound its place and its moment. Every byte belongs to one packet, there are 60 pictures a second from 0 to the end, and sound over the full length. Then
a browser opens the film. The first picture, the last one and 5 to 22 places in between must really be shown and are compared with the stored frames of the same places. The
sound is decoded to its end and compared with the mix, 50 ms at a time and in both channels, and once more as a whole for its level; 5 ms early or late is too much. A picture that nobody saw or a sound that nobody
heard is "not checked", never "passed": the film then stays `<film>.unchecked.mp4`, the frames stay, and the command ends with an error. The next run only encodes and checks.
The results are in `<film>.mp4.report.json`; `--probe` adds memory use and living WebGL objects. If a later try fails, its report is `<film>.mp4.failed.report.json`,
and the report of the finished film stays.

**The last check, in numbers.** 206 s of film at 320x180 with the real mix took 14 to 28 s, and 26 to 50 s with the start of the browser (three runs on a busy computer; a full film
at 1920x1080 was not timed). The pictures are compared in 16 x 9 fields: light, colour, and the mean difference of single pixels, which shows lost detail. With `--qp 24` the limits are
4, 9 and 8 of 255 levels, and they grow with `--qp`. Good films reached about 1, 4 and 5. The sound is compared in pieces of 50 ms in each channel. What is left when the mix is taken away
must be 3 dB below the mix in every piece, and 10 dB below it over the whole length; the real mix stays 13 dB below or better. Holes in the sound that are shorter than a word are found
only some of the time, and lost detail is hard to see at a coarse `--qp` (34 or more) or in nearly black pictures.

**4K, and computers whose browser cannot encode.** The browser makes H.264 up to 1920x1080 and stays the default. With `--encoder auto` ffmpeg encodes instead: HEVC or H.264 on an NVIDIA card, else H.264 on
the processor. It is a program of its own that is only called, never part of Soma. If the system does not find it, `--ffmpeg <path>` or the variable `SOMA_FFMPEG` says where it is; `ffprobe` must lie beside it.

```
python tools/soma.py film --size 3840x2160 --encoder auto --follow --out media/the-message-4k.mp4
```

It is still one encode over all pictures in their order. `tools/encode.py` unpacks and checks every stored frame, gives the pictures to one ffmpeg, and decodes the result again from start to end. Then ffmpeg adds
the sound and copies the pictures unchanged. The new index, every encoded picture and the sound are checked, and only then the film gets its name. If the sound or a check fails, the finished pictures are used again.
- `--follow` encodes while the frames are being drawn, instead of afterwards.
- `--delete-behind` also removes each file of frames as soon as its pictures are in the encoder. A 4K film then needs a few GB for frames instead of about 65. If the encode fails, the removed frames have to be drawn again.
  Once all pictures are encoded, they are in `<film>.silent.mp4`, and only the same command goes on from there. Any other command with this `--out` stops and says so, instead of deleting them; `--fresh` begins again.
- `--guess 24` makes no film. It draws 24 short pieces and says how large the whole film will be. The film with the same `--out` uses them again.
- `--cards 0,1` shares the browsers among several graphics cards of a Linux computer; `tools/onecard.c` must be built first. A card on which every browser fails is given up, and the others draw on.
- `--qp` is the quality, as above: 24 up to 1920x1080, 28 above. For the processor (`libx264`, `libx265`) it is their own scale, 17. `--preset` says how much work goes into each picture.
- `--bits 8` or `10` says how finely the encoder counts the levels. HEVC above 1920x1080 gets 10 (HEVC Main 10), everything else 8, and H.264 always 8. The stored pictures have 8 bit all the same: each level goes in as
  exactly 4 times itself. At quality 24 the fine grain in a calm sky is lost with both. With 8 bit faint steps stay behind, with 10 bit a smooth sky (measured with libx265). A player that rounds 10 bit to 8 without
  dither shows steps again. If the card or ffmpeg cannot do 10 bit, the test before the first frame finds it, says so in one line and takes 8.
  A finished silent film of the other depth does not count, so its pictures are encoded again; if its frames were removed (`--delete-behind`), the command stops and says so instead. Macs and phones of the last years play Main 10; Windows needs the HEVC extension, as for 8 bit; the 1080p film in H.264 plays everywhere.

Before anything is drawn, the encoder makes a few test pictures of the same size, and they are decoded and compared; an NVIDIA encoder gets two seconds of them, so that its second key frame is tried too. At the end up to
50 pictures of the film (with `--delete-behind` up to 24) are compared with the stored ones. A film is refused if one of them is more than 2 of 255 levels too light, dark or coloured on average, has less than 26 dB in
colour or 22 in light, or is clearly nearer to the picture before or after its own (asked only where the error is more than one level). With `--qp 40` or coarser this last question can refuse a right film, if a smooth picture without grain slowly gets lighter; up to 36 it did not. Right films stayed within 1.2 levels, 30 dB and 0.3 dB, even with `--qp 51`. A single wrong picture between these places is not seen.

A second command for the same film waits or stops, and never writes into the first one. A browser without a decoder for HEVC cannot show the film. Then ffmpeg's pictures are compared with the stored ones, and the command
says that nobody has seen the film in a player. Edge on Windows shows HEVC too dark in the shadows (level 21 of 255 as 13), although the file is right; H.264 is shown as stored. The last check knows this.
On a rented computer `tools/render-there.py` does everything with one command; its first lines say how. `tools/add_sound.py` puts sound under a silent film of `tools/encode.py`. On 25 December 2026 both films (1920x1080 and 4K) took about 21 minutes of rental on two RTX PRO 6000, with setting up and copying home.

`--args "mode=transitions"` makes a reel instead: only the changes between scenes, from 1 second before to 1 second after the middle of each one. A small slate names the
change. The reel goes to `out/preview/transitions.mp4`, at 1280x720 with 6 samples.

`serve` hands out only what the page needs and writes only `film/tweaks.json`, its backups and the recordings of the Studio. The hidden browser of a render has a server of its own, with a new random key
for each start; without the key it answers nothing. Both refuse requests from other websites. To save edits, a page sends
`POST /__save?path=film/tweaks.json&was=<SHA-256 of the file as the page knows it, or none>`. If the file has changed since then the answer is 409 and nothing is written.
Otherwise the answer is `{"sha": "<SHA-256 of the new file>"}`. Without `was` the file is always replaced. If the page needs a new kind of file, add it to `View.FILES` in `tools/soma.py`.
Curves in a folder of your own, such as `data/private/trajectories/`, are handed out only while that folder stands in `FOLDERS` in `film/biology.js`.

## Commands

```
python tools/soma.py still film/scenes/neuron.js --cam wide,close --t 0,2.5 --params sick=0 --params sick=1 --size 960x540 --samples 16 --out out/<you>/x.png
python tools/soma.py sheet --only cord --from 33 --to 44 --n 12 --size 640x360 --out out/<you>/sheet.png
python tools/soma.py script tests/thing.js --args view=film       # any module: export default async ({job, log, save, load, Engine}) => {}
python tools/soma.py script tests/order.js --args "only=cord,neuron"          # plays forwards, backwards and mixed: does any frame depend on what was drawn before? Run it after every change to a scene
python tools/soma.py script tests/cards.js --args "only=cord,neuron"          # shader calculations that another graphics card may answer differently (black patches). Run it after every change to a shader
python tools/soma.py script tests/engine.js                           # run it after a change to engine/. One part: --args "only=samples" (blur, dissolve, chip, programs)
python tools/soma.py script tests/review-sheet.js                     # the review page and the rules for an approval. Run it after a change to film/references.js or tools/review-packet.js
python tools/soma.py script tests/transitions.js --args "part=1"      # measures the changes between scenes. Run part=1 to part=4, then merge=1 writes out/transitions/report.md
python tools/soma.py script tests/joins.js                            # do both worlds meet at the same place and size? Run it after a change to a camera or to HANDOFF
python tools/soma.py film --from 33 --to 38 --size 1280x720 --samples 8 --out out/<you>/clip.mp4
python tools/soma.py film --args "mode=transitions only=3,9"          # only the changes between scenes, with a slate; without only= all 13
python tools/soma.py film --size 3840x2160 --encoder auto --guess 24 --out media/the-message-4k.mp4      # how large will the 4K film be?
```
The first run of a scene compiles its shaders. Later runs reuse them and start faster; `SOMA_FRESH=1` turns that off. The film render always starts fresh.
Every command prints console output and shader errors with source lines. Write only under `out/<your name>/`. It needs no install.
