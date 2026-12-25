# From biology to picture

`film/biology.js` gives one plain object of values from 0 to 1 for any moment. `film/biology-map.js` turns it into scene parameters ("knobs").

**These values are illustrative.** 0 and 1 are the ends of what the film can show. They are not measured percentages, and the six states are not clinical stages.
In the film, `clinicalFunctionScore` is an illustration, not an ALSFRS-R score. The sources below support what changes and in which direction. They do not supply the numbers in the code: those were chosen by hand.

```js
import { loadBiology, getBiologyState } from './film/biology.js';
import { bind, gain } from './film/biology-map.js';
await loadBiology();                                             // once, before the first frame. Without files it changes nothing
const bio = getBiologyState(t);                                  // or getBiologyState(t, { state: 3 })
scene.update(t, { ...choreography, ...bind('axon', bio) });
```

## What each scene reads, and what the viewer sees

`tests/biology.js` checks this table against the code.

| Scene | Fields it reads | Knobs it sets | What the viewer sees |
| --- | --- | --- | --- |
| `body` | `handStrength` `otherRegionsHealth` `upperMotorNeuronHealth` `muscleFiberVolume` | `dimArm` `dimOther` `dimUpper` `atrophy` | The motor nerves of the right arm go quiet once the hand has lost more than a tenth of its strength. The skin nerves of the fingers stay, with every branch that grows out of them, because feeling is usually spared. The motor branches of the hand leave the median and the ulnar nerve before these begin. Until then the loss shows only in the close-ups. Other regions follow when their own neurons are lost. The upper neurons dim. The hand and forearm thin, gently and late. |
| `cord` | `lowerMotorNeuronHealth` | `poolLoss` `ill` | Teal motor neurons in the front horn turn grey and fade one by one. The light cools, but the map of the cord stays readable. |
| `neuron` | `nuclearTdp43` `tdp43Aggregation` `mitochondrialFunction` `neuroinflammation` `lowerMotorNeuronHealth` | `tdpOut` `clump` `mitoFail` `glia` `sick` `world` | TDP-43 specks leave the nucleus and gather into clumps. Mitochondria swell and dim. Support cells turn amber and lean in. The cell loses colour and spines, and the light cools. |
| `axon` | `axonTransportEfficiency` `axonIntegrity` `lowerMotorNeuronHealth` | `stall` `swell` `thin` `ill` | Cargo hesitates and queues. The axon bulges first and thins later, inside sleeves that stay. |
| `junction` | `nmjInnervation` `nmjAcetylcholineRelease` `lowerMotorNeuronHealth` | `retract` `sick` `ill` | The nerve ending pales, lets go and draws back. If a neighbour takes over, contact returns. |
| `unit` | `nmjInnervation` `collateralReinnervation` `lowerMotorNeuronHealth` `muscleFiberVolume` `fasciculation` | `lose` `sprout` `strain` `loss` `atrophy` `twitch` `ill` | The first neuron lets go of its fibres, still full size. The violet neighbour branches out and takes them in, under growing load. The number of new twigs that land follows the share of lost fibres that a neighbour holds. Then more neurons go than the rest can cover: branches fail one by one, the load stays, and the fibres thin and twitch. |

Two fields are read by no scene, on purpose. `myelinIntegrity`: the sleeves have no knob because they stay. `clinicalFunctionScore`: a total does not say which neurons are
lost, so no picture may follow it. Draw it as a line or a number. Speed has no knob either. In ALS fewer pulses arrive, so use `arrives(k, bio)` to decide whether pulse
number `k` gets through (it follows `conductionReliability`), and leave its speed alone.

Requested names also work: `nerves` means body, `spinal_cord` means cord, `muscle` means unit.

### Timed events: multiply, do not replace

A release or a glow is an event with its own curve in the shot. `gain(scene, bio)` says how strongly it may play: `release: curve * gain('junction', bio).release`.

| Scene | Event | Follows |
| --- | --- | --- |
| body | `flex` | `handStrength` |
| cord | `hornGlow` | `lowerMotorNeuronHealth`, never below 0.55 |
| neuron | `synapse` | `lowerMotorNeuronHealth`, never below 0.25 |
| junction | `release`, `bind` | `nmjAcetylcholineRelease` |

The muscle fibre answers fully or not at all: `muscleFire` keeps its value but shows only while `release` and `bind` are both at least half of the healthy value (`ENOUGH` in `film/scenes/junction.js`).
A healthy junction has two to three times what it needs, so a small fall changes nothing. Half is our choice within that, not a measured limit.

**In Explore the values on the sliders decide alone** (`params` in `app/biology-panel.js`), so the same values give the same picture from any preset or curve. Junction and body play their
healthy action times `gain`: no release on the slider means no release in the scene, and the fibre stays still. In the body `handStrength` says how far the hand closes and how much its muscles light up.
Only the junction reads `nmjAcetylcholineRelease`. Body and muscle follow strength and contacts, so a file that lowers the release alone does not still them. Cord, neuron, axon and muscle play the action of the one of the six states that has the
same `lowerMotorNeuronHealth` (`progressionOf` in `film/biology.js`).

Pulse positions (`fire`, `pulse`, `arrive`, `unanswered`, `muscleFire`, `upper`, `lower`), cameras, walking and see-through skin always belong to the shot. So does a
slow reveal: the ending of the film brings the dimming in step by step although the values are already low. Multiply the knob by the reveal.

## What each field means and rests on

"Opened" means the source text was read during research. "Abstract" means only the abstract was read. Check the paper before printing a number from it.

| Field | Healthy | Rests on | Checked |
| --- | --- | --- | --- |
| `upperMotorNeuronHealth` | 1 | People. Upper neurons are affected too, and the balance varies: [Masrori 2020](https://pmc.ncbi.nlm.nih.gov/articles/PMC7540334/) | opened |
| `lowerMotorNeuronHealth` | 1 | People. The number of motor units halved about a year before fine hand function did (56 people, exploratory model): [Sleutjes 2026](https://pmc.ncbi.nlm.nih.gov/articles/PMC13351403/) | opened |
| `nuclearTdp43` | 1 | Tissue after death. About 97 percent of people with ALS have TDP-43 clumped outside the nucleus in some of their nerve cells: [Feldman 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC10089700/) | opened |
| `tdp43Aggregation` | 0 | The same source. How long clumping takes in a living motor neuron is not known, so never show a clock beside it. Not unique to ALS | opened |
| `mitochondrialFunction` | 1 | Tissue, and much from cells and animals: [Lépine 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9793560/). Cause or result is open | opened |
| `neuroinflammation` | 0 | Tissue: Lépine 2022. Mice: [Boillée 2006](https://doi.org/10.1126/science.1123511). Support cells also protect | opened / abstract |
| `axonTransportEfficiency` | 1 | Mice: [Bilsland 2010](https://pmc.ncbi.nlm.nih.gov/articles/PMC2996651/). Another mouse study argues against it as the cause: [Marinkovic 2012](https://pmc.ncbi.nlm.nih.gov/articles/PMC3306689/). Its role in most people is unknown: [Coleman 2022](https://pmc.ncbi.nlm.nih.gov/articles/PMC9587191/) | abstract / abstract / opened |
| `axonIntegrity` | 1 | Failure from the far end is clear in animals and less well shown in people: Coleman 2022 | opened |
| `myelinIntegrity` | 1 | People. Nerve speed rarely fell below 80 percent of the lower normal limit (61 people): [Cornblath 1992](https://pubmed.ncbi.nlm.nih.gov/1406768/) | abstract |
| `nmjAcetylcholineRelease` | 1 | People. Fewer packets per signal in muscle samples from 10 people: [Maselli 1993](https://pubmed.ncbi.nlm.nih.gov/8105377/). A healthy junction has about two to three times what it needs: [Slater 2017](https://pmc.ncbi.nlm.nih.gov/articles/PMC5666864/), [Ruff 2008](https://pmc.ncbi.nlm.nih.gov/articles/PMC2646503/) | abstract / opened |
| `nmjInnervation` | 1 | People, 9 of them, 4 long-term survivors, so not a typical group: [Bruneteau 2015](https://pmc.ncbi.nlm.nih.gov/articles/PMC4402082/). Mice, and one human autopsy: [Fischer 2004](https://doi.org/10.1016/j.expneurol.2003.10.004) | opened / abstract |
| `collateralReinnervation` | 0 | People. Neighbours can make up for the loss of up to half of the neurons, then less and less: [Hansen 1978](https://pmc.ncbi.nlm.nih.gov/articles/PMC493153/) | abstract |
| `conductionReliability` | 1 | People. Repeated signals fade in a share of muscles: [Frontiers 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11747797/), [Zhang 2024](https://pubmed.ncbi.nlm.nih.gov/38775303/) | opened / abstract |
| `muscleFiberVolume` | 1 | People with ALS lost muscle area and hand muscle volume within a year (17 followed): [Klickovic 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12418527/). No human curve of fibre size against time without a nerve was found, so the delay on screen is our choice | opened / unverified |
| `fasciculation` | 0 | People: [de Carvalho 2017](https://doi.org/10.1007/s12576-016-0484-x). Twitches are common and often harmless in healthy people | abstract |
| `handStrength` | 1 | People. Weakness can stay hidden until a large share of the neurons is gone; there is no sharp threshold: [Swash 2025](https://pmc.ncbi.nlm.nih.gov/articles/PMC12190217/), Sleutjes 2026 | opened |
| `otherRegionsHealth` | 1 | People. The disease often begins in one region and then spreads to others: Feldman 2022. The numbers and the timing on screen are our choice | opened |
| `clinicalFunctionScore` | 1 | In the film: illustrative, it follows the hand and later the other regions. In a file about people: a clinical total divided by its maximum, as that file's own notes say | our choice |

## Editing

- **The film:** `FILM` in `film/biology.js`. Each row is `[second, value]`, tied to `CUE` in `film/timing.js`, so it moves with the clock.
- **The states:** `TABLE` in the same file, one column per state. In between, a smooth line that never overshoots.
- **How strongly a scene reacts:** the numbers in `BIND`. `lost(value, .4)` is at its strongest once 40 percent is lost.
- Then run `python tools/soma.py script tests/biology.js`. It fails if a fact below stops being true.

Facts the test holds on to: healthy until `CUE.turn`, myelin stays, a fibre without a nerve is full size first and thins later, strength holds while neurons are already being lost,
a neighbour never holds more fibres than are held in total, no more signals arrive than fibres have a contact, twigs and load do not shrink back while neurons are being lost, and what is
marked `oneWay` never recovers by itself.

## Curves from files, and interventions

`loadBiology()` reads every folder in `FOLDERS` (in `film/biology.js`) once. That list is the one place to add a folder of your own, such as `/data/private/trajectories/`.
A broken or missing file never stops the film: you get the built-in curve, and `state.meta.missing` says so. **A picture that names a curve should not do that.** Load with
`loadBiology({ need: ['motor-unit-middle'] })`: it stops with the reason if the curve is not there. Test data is refused unless a test asks for it with `allowTest`. Files in
milliseconds hold waveforms: draw them from `TRAJECTORIES[id].signals`, they cannot drive the body.

A file usually holds only a few fields. `state.meta` says where each value comes from, and `state.meta.kind` and `state.meta.label` say what kind of curve it is: show the label on screen.

| List in `state.meta` | Where the value comes from |
| --- | --- |
| `measured` | The file itself |
| `proxy` | The file too, but only as a copy of another curve in it. **An illustrative choice, not a result.** Today this is `axonIntegrity` in the three motor unit files: that model cannot tell a lost axon from a lost cell body, so both have the numbers of `lowerMotorNeuronHealth`. A file with axon numbers of its own is `measured` |
| `derived` | The file's own contacts: signals that arrive, messenger release and strength cannot be better than the share of fibres with a nerve |
| `filled` | The six states, at the point where the file's neuron count (or else contacts, strength, muscle) has the same value. Illustrative |
| `held` | Healthy, because the file says nothing about it |

**A file about one hand moves the hand and the arm only.** Upper motor neurons, other regions and everyday function are held. **A file with only a clinical total moves no picture.**
The motor unit files store their strength under the name `clinicalFunctionScore`. It is read as `handStrength`.

An intervention profile only changes the speed of the fields it names. Nothing else reacts, because this is not a simulator. Every result carries the notice "Illustrative or
cohort-derived. Not a prediction of treatment effect." A profile counts as `published-trial` only if `meta.source` holds a DOI or an NCT number and `meta.result` says what was found.
Only the form is checked: open the source before you use the label. Whatever cannot be used (a typo, text instead of a number, half a curve) changes nothing and is named in `state.meta.ignored`.
