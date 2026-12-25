# Film brief

**The Message.** 3 min 26 s, 1920x1080, 60 fps. One message travels from brain to hand. Then we see what happens to that message in ALS.
A showcase of the Soma engine. Not study material, not medical advice, but nothing on screen should be false.

## Look
- **Way more colour.** Saturated, luminous, tactile. Think of a premium natural-history film shot inside a body made of coloured glass, silk and fruit. Never flat, never generic neon on black. Every level of the dive has its own colour world (`WORLD` in film/palette.js) and every structure has one fixed colour role (`C`).
- **Depth in every frame**: something soft and large in the foreground, the subject in focus, rich colourful detail far behind. Real lens blur, haze that takes the backdrop's colour, soft shadows, light through thin tissue.
- **Alive**: nothing is ever still. Membranes breathe, dendrites sway, fluid drifts, molecules jostle. Slow, organic, layered motion. No robotic linear moves.
- **Detail at every scale**: when the camera gets close there must be more to see (bumps, pores, filaments, molecules). No visible polygon edges, no plain untextured balls, no obvious repetition.
- **Camera**: slow, confident, always moving, long eases, one idea per shot. The subject sits off-centre with room for labels. Bottom 16% of the frame stays calm for captions.
- **ALS part**: still colourful but the warmth drains; surfaces roughen, motion stutters or slows. Quiet and respectful. Never gore, monsters, infection or attack imagery. Say and show "people with ALS", never victims.

## Fixed meaning
gold = the electrical signal, only that · teal = our motor neuron · violet = the surviving neighbour · pink = upper motor neuron · lime = acetylcholine · blue = receptors (light up when open) · red/coral = muscle · cream pearl = myelin · indigo = nucleus · sky-blue specks = healthy TDP-43, vermilion lumps with dark cores = clumped TDP-43 · green = support cells.

## Facts to respect
- Lower motor neurons sit in the ventral (front) horn. Grey matter is the butterfly in the middle, white matter around it. Several motor axons leave by the front (ventral) root; the back (dorsal) root carries sensation and has a swelling (ganglion).
- The pulse starts at the axon's start, jumps between nodes of Ranvier (bare gaps between myelin sleeves). Conduction is fast; axonal transport is slow and separate, runs both ways on microtubules.
- Human nerve-muscle junction: a small cluster of coin-shaped contacts with a thin incoming axon, not the big mouse "pretzel". Muscle membrane under it is deeply folded; receptors sit on the fold crests.
- A motor unit's fibres are scattered among other units' fibres, not one clump. After rescue by a neighbour, fibres of the same unit do cluster.
- Myelin stays while the axon inside it fails: ALS is not a demyelinating disease. Transport slows and stalls in places; it does not stop dead everywhere.
- A fibre that lost its nerve first stays full size but silent. It shrinks later.
- Glia support neurons; in ALS they become reactive. Not villains.
- Steps overlap and vary between people. Nothing says "stage 3 of ALS".

## Using the research files

`docs/research/anatomy.json` (`bodyPlan`, `entries`, `commonErrors`) and `docs/research/look.json` arrived after the first builders started. The body plan uses our axes
(+x = the person's left, y up, z forward, metres, 1.80 m), but its arms hang 14 degrees out and `film/scenes/body/rig.js` rests at 25 degrees: turn arm data about the
shoulder before using it. `rig.js` decides joint positions. `look.json` proposes different role colours (gold neuron, aqua signal): this film keeps the colours above and in
`film/palette.js`. Take its shader recipes, not its colour roles. Check every scene against `commonErrors`.
