# Biology data

Curves for the biology layer (`film/biology.js`), and the offline tools that make them. Python 3 only, nothing to install, no network.

**There is no patient data here.** The seven curves in `trajectories/` come from computer models. They are illustrations. They are not a
prognosis, not a stage, and not about any person. The tool for real group curves is ready, but it has only been tested on invented people,
because nobody has given it real files yet.

## Commands

```
python data/build.py models      make the model curves and the index again
python data/build.py check       are the files exactly what the code makes, and do they follow the schema?
python data/build.py params      every model number with unit, source and status
python data/build.py test        all tests, about a minute, invented people only
python data/build.py fake        invented test curves in data/tests/out (kind synthetic-test, never listed)
python data/build.py pro-act     group curves from your own PRO-ACT download (steps below)
python data/build.py publish     move one private curve to the shared folder, after written permission
python data/build.py answer-als  what Answer ALS would need (amp-als: the ALS Knowledge Portal)
```

## What is in `trajectories/`

| Id | Time | Shows |
| --- | --- | --- |
| `motor-unit-slow`, `-middle`, `-fast` | 72 months | One hand muscle: units are lost, neighbours take over fibres, strength falls later than unit number, silent fibres get thin last. In the fast curve strength starts to fall within the first months, because our rescue speed cannot keep up |
| `conduction-healthy`, `conduction-dying-back` | 1.5 ms | Voltage at each node while a pulse runs along the axon; and the same when the axon ends at node 12. The second file stops at node 8: near the sealed tip the model pulse gets faster and taller, which is a model effect and must not be drawn |
| `junction-healthy`, `junction-failing` | 12 ms | One contact: acetylcholine, open receptors, muscle voltage, and the chance that the muscle answers |

The month files can drive the whole body: `getBiologyState(t, { trajectory: 'motor-unit-middle', months: 18 })`. The millisecond files are
for waveforms: read them from `TRAJECTORIES[id].signals`. Their field series are flat, because the disease does not move within milliseconds.

Next to published numbers:

| | Model | Published | Status |
| --- | --- | --- | --- |
| Pulse speed | about 54 m/s | 58 m/s (range 50-72) in human arm nerves | verified, doi 10.17712/nsj.2020.1.20190067 |
| Spare release at a contact | 3 times what is needed (put in, not found) | about 3 in one human study, about 2 in a review | verified, PMC2646503 and PMC5666864 |
| Months from half of the units lost to half of the strength lost | slow 21.7, middle 13.8, fast 5.9 | average gap 13.1, 95% confidence interval 7.0 to 20.8; a second method gave 11.5 (8.2 to 15.2). 45 people with ALS and 11 with progressive muscular atrophy, unit number at the start assumed | verified, doi 10.1016/j.cnp.2026.06.012 |
| Strength left when half of the units are gone | slow 89%, middle 87%, fast 81% | full cover up to that point | abstract only, doi 10.1136/jnnp.41.9.773 |

The gap in months is **not a test of the model**. It is about ln(g) / k: our limit for rescue and our loss rate decide it. With g = 1.5 the middle curve
gives 8 months, with g = 3 it gives 22. The study also measured fine motor function in people, not the strength of one muscle. The table shows that the
choices fit together, no more.

What is weak: most loss rates were read in abstracts only. The times for thinning, regrowth, rescue and the shape of the muscle voltage are
our assumptions. `models/PARAMETERS.md` marks each number. The axon was compared by hand with the published source files: shape, constants, channel
equations and temperature factors are the same. The solver is our own, and we kick the start of the axon where the source kicks its middle.

## Real group curves from PRO-ACT: your steps

Only you can do this. **Do not let an AI assistant do it, watch it or see the files.** PRO-ACT users agree not to let public AI tools, code
assistants included, process the data. The command stops when it notices an assistant's terminal, but it cannot notice all of them.

1. **Register** at https://ncri1.partners.org/ProACT/Account/Register. Read both agreements: the terms, and the AI and machine learning one.
   The named purposes are scientific investigation, teaching and planning of research. The database's own page "How to Use PRO-ACT" adds that the
   trial data were donated "for research purposes only". A film is not on that list. Say plainly what you make, and ask whether that is fine.
2. **Ask NCRI in writing** (mghproact@mgb.org) before you show anything:
   - May I show a group curve (median and middle half, never fewer than 20 people) in a public film?
   - May the small file with that curve be in a public code repository?
   - Which words of thanks do you want on screen?

   The terms do not answer the first two questions. Silence is not permission.
3. **Download** the ALSFRS, ALS history and death tables as CSV. Write down the date: PRO-ACT gives no version number. Unpack them in a folder
   **outside this project**, on a disk that is not synced to a cloud. `data/raw/` works too and git ignores it, but an assistant or a local web server that
   opens this project can read it.
4. **Run it yourself**, in a normal terminal:

   ```
   python data/build.py pro-act --raw D:\pro-act --out D:\pro-act-curves --downloaded 2027-01-15 --i-am-registered
   ```

   You get up to five curves: everyone, limb onset, bulbar onset, slow, fast. Useful options:

   | Option | Meaning |
   | --- | --- |
   | `--followed-to 12` | Same people from start to end, but only those who stayed. People with faster disease are missing. Works only with the first-visit clock |
   | `--zero onset` | Start the clock at the first symptom instead of the first visit. People join at different months, so each month holds different people. The slope of that curve is not the pace of any person. Not for a picture of change over time |
   | `--scale alsfrs` | The older 40-point scale, as its own curve. The two scales are never mixed or converted |
   | `--minimum 50` | More people per point. Never fewer than 20 |

   **Read the WARNING lines.** For each group you see how fast the curve changes and how fast the people in it change. If the two differ by more than 0.1
   points a month, the curve shows who came and went, not how the disease goes. The same warning is written into the file. Try `--followed-to 12`.

   If it says that a column was not found, the release uses other names. Change them in `adapters/columns.py`. Our names come from public
   code, not from the data files.
5. **Look at it** without publishing. Leave out `--out`, so the curves go to `data/private/`, and add `'/data/private/trajectories/'` to `FOLDERS` in `film/biology.js`.
   Explore then shows them on your own computer. They lie inside this project now, so do not open it with an AI assistant. Take the line out and move the folder away before you go on.
6. **After a written yes**, again in a normal terminal, not an assistant's:

   ```
   python data/build.py publish <id> --given-by "name, NCRI" --given-on 2027-02-01 --reference "subject of the e-mail" --out D:\pro-act-curves
   ```

   It shows the three entries and the limits of the curve, and asks you before it copies anything. The entries go into the public file.
7. **Give thanks** word for word as the citation page asks: https://ncri1.partners.org/ProACT/Document/DisplayLatest/6. Check it again on the
   day you publish, because the terms can change. A manuscript also goes to NCRI first, for a review of three working days.

## What may be shared

| | Share? |
| --- | --- |
| Everything in this folder as it is now | Yes. Models and invented people only |
| PRO-ACT tables, single rows, ids, one person's curve | Never |
| Group curves from PRO-ACT, and what the command prints | Not yet. Keep them private until NCRI says yes in writing |
| Your PRO-ACT login | Never |
| ALSFRS-R questions, answers, or a calculator for it | No. The scale is copyrighted and electronic use needs a licence (Mapi Research Trust). We name the scale and use totals only |

`data/.gitignore` keeps tables, archives, `raw/` and `private/` out of git. `git add -f` gets past it, so it is a help, not a guarantee.
`data/.gitattributes` (`*.json text eol=lf`) keeps git on Windows from changing the line ends of the curves. `check` ignores that difference anyway.

## How a group curve is made

1. **One score.** If all items are there, their sum counts, even when the stated total differs. If only some items are there, the row is left
   out. If there are no items, the stated total counts. `<18` and other text are not numbers.
2. **One clock.** Months since the first visit, or, if you ask for it, since the first symptom. Never both in one curve. People without a usable onset
   day are left out of the onset curves and counted.
3. **One person, one voice.** Several scores on one day become their middle. Straight lines join each person's own visits, up or down. They are
   read once a month, never before the first or after the last visit, and never across a gap of more than six months.
4. **The group.** Median and quartiles of the people seen in that month, with their number. Then a light smoothing over two months to each side. The
   file says how much this moved the points (`largestSmoothing`). **Nothing forces a line to fall.** Such a step turns the normal noise of a score into
   decline and wipes out improvement, and improvement is real: in PRO-ACT, 25% of 3,132 people did not decline over 6 months, and 14% of 1,343 had
   180 days in which the score rose (doi 10.1212/WNL.0000000000002251, abstract only). A group line still hides these stretches. Say so.
5. **Where it stops.** Where fewer than half of the largest number seen are left, and always below 20 people. In pooled trials the people
   with fast disease leave first, so a longer curve gets flatter for the wrong reason (doi 10.3109/21678421.2016.1140786, abstract only). The same paper
   found that the pace counted from the first symptom was lower than the pace that followed. That is why the first visit is our normal clock.
6. **Death** is not a zero and not a last value carried on. The curve speaks about people who are alive and still seen.
7. **Small groups.** No number about fewer than 20 people. All counts go down to a multiple of 10, so nobody can be found by subtraction.
   Nothing about one person is ever printed, not even in an error.

Limb and bulbar come from the recorded place of onset; both or unclear is neither. Slow and fast are below 0.29 and above 1.03 points lost per
month before the first visit (quarter cut-offs of 1,056 people in Portugal, abstract only, there measured up to diagnosis).

**Is the result plausible?** The first PRO-ACT paper found a loss of 1.02 points a month on average (doi 10.1212/WNL.0000000000000951, abstract only).
A population register in Italy was slower: 0.60 in the first year after diagnosis and 0.34 in the second, 402 people (doi 10.1007/s10072-015-2343-6,
abstract only). The command warns when the median is far off.

**Who is in it?** People in trials, not everyone with ALS, and people on placebo and on trial drugs together. Compared with the US registry they are
younger (median 57 against 61 years when they joined). 95.3% were White where that was recorded, and it was not known for 31.9% (doi 10.1007/s40615-024-02047-4,
verified in the full text). Say "people with ALS in clinical trials" on screen, and show the number of people.

## Other sources

**Answer ALS** and the **ALS Knowledge Portal** are not connected. Both need an institution that signs for you, so they are not a first step for
one maker. `adapters/answerals.py` and `adapters/ampals.py` hold the access rules and, for Answer ALS, the column names from its public
dictionary. They read nothing.

## Files

| Path | What |
| --- | --- |
| `build.py` | The one command |
| `adapters/columns.py` | The one table of column names |
| `adapters/table.py`, `cohort.py`, `proact.py` | Reading tables safely; the statistics; PRO-ACT itself |
| `models/` | The three models and `PARAMETERS.md` |
| `lib/` | The file format with its checker, and the equation solver |
| `schema/trajectory.schema.json` | The format, `soma.trajectory/1` |
| `trajectories/` | The curves and `index.json`. Made by the code: do not edit |
| `tests/` | The tests and the invented people |

In a file, `series` holds biology fields from 0 to 1, with `mid` and, if known, `lo` and `hi`. For models the band is the range over our choices
of numbers. For groups it is the middle half of the people, and it includes the ordinary noise of the score. It is never a confidence interval. `signals` holds curves in real units, each
with its own axis.
