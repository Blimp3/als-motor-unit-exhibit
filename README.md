# Soma

Soma is our own engine for medical animation, written in plain JavaScript and WebGL2. *The Message* is a showcase rendering made with it,
three and a half minutes long. This project calls it "the film".

**The engine in the browser: [blimp3.github.io/als-motor-unit-exhibit](https://blimp3.github.io/als-motor-unit-exhibit/)**

![Six moments of The Message, from the whole body down to the muscle](docs/the-message.jpg)

The film starts with a whole person who closes one hand. Then it goes down the path of that movement: brain, spinal cord,
motor neuron, axon, junction, muscle. Then it shows how ALS breaks the last link of that path, the lower motor neuron.

Everything you see is made with code in this folder: the shapes, the light, the movement and the letters. There are no 3D models, no
fonts and no libraries to install. The voice, the music and the sound effects were generated with ElevenLabs, then cut, timed
to the picture and mixed by our own code.

> **Not medical advice.** This is a showcase of an animation engine. It is not a diagnostic tool, not treatment guidance and not a study guide.
> It is schematic and not to scale. The six states in the explorer are illustrative, not clinical stages. Colours are chosen for clarity.
> No clinician has reviewed the film yet.

## Where things stand

| Part | Status |
| --- | --- |
| The film | Finished in December 2026, in Full HD and 4K, with narration, music and sound effects |
| The engine | Works. You can change light, air, materials and colours in the Studio, and make your own videos on your computer |
| The website | The same page, without installing anything. It cannot save into the project or make videos |
| Medical review | Not done yet. The questions for a clinician are ready in `docs/review/` |
| Known flaw | At 3:06 and 3:17 of the film the nerves vanish for a moment |
| Older projects | Two earlier ALS animations are kept in [`archive/`](archive/), with their history. Nobody maintains them any more |

## Open it

**On the website** there is nothing to install. You need a current browser. What you change in the Studio stays in your own browser, and you can download it.

**On your computer** you can also save your changes into the project and make videos. Download this repository, then get
[Python](https://www.python.org/downloads/) 3.10 or newer and a current desktop browser (Edge, Chrome). Double-click `start.cmd`, or run:

```powershell
python tools/soma.py serve --open
```

The code does not hold the finished film, because the files are too big for it. Download one from the [Releases page](https://github.com/Blimp3/als-motor-unit-exhibit/releases), put it into the folder
`media/` and keep its name. Without it, the page draws the film live and without sound. The page does not play the 4K file. Open that file in a video player.

The page has three rooms.

| Room | What you can do |
| --- | --- |
| **Film** | **Play the film** shows the finished video. **Open the engine** goes straight to the Studio. |
| **Explore** | Walk from the whole body to the muscle. Turn and zoom. Move through six states. Compare with healthy. Click a structure to read about it. **Biology** holds the camera still while you move between healthy, early and late ALS, or change one value at a time. |
| **Studio** | The engine. Turn the scenes, change their light, air, materials and colours. **Save to film** keeps the changes, **Play the film live** shows the whole film with them, and **Record** makes a video of the shot you see. The finished video stays as it is until you make it again. Some parts, such as the skin of the motor neuron and the muscle fibres, have a colour of their own in their scene file. |

On the website, **Save to film** becomes **Download my changes**, and **Record** is off.

Keys. Film: `Space` play, arrows 5 seconds, `,` and `.` one frame, `1` to `9` chapters, `C` captions (live only, the finished video always has them), `F` full screen, `M` mute.
Explore: `0` to `5` states, `C` compare, `Space` pause, arrows turn, `+` and `-` zoom, `R` resets the view.

## Change the film

| You want to change | Open |
| --- | --- |
| Colours, light, materials | The Studio room. It writes `film/tweaks.json`. |
| When things happen, chapter order, the words of the narration | `film/timing.js` |
| The colour of one role everywhere (for example the signal) | `film/palette.js` |
| What a shot shows and how the camera moves | `film/shots/<name>.js` |
| The shapes of a scene | `film/scenes/<name>.js` |
| The voice, music and effects | `film/audio/` (start with its README), mixed by `engine/audio/` |
| How healthy or ill each part looks at each moment | `film/biology.js` (what it means: `docs/biology-table.md`) |
| The letters | `engine/type.js` |

To make a new film, copy the `film` folder and write new scenes. `docs/ENGINE.md` explains how.

## The sound

The sound recordings are not in the code, because the terms of ElevenLabs do not allow its sounds to be offered as separate files. They are only inside the finished film.

A copy without recordings can make its own music and effects from code, without a voice, in about two minutes:

```powershell
python tools/soma.py script film/audio/render-audio.js --args "effects=code music=code voice=none"
```

This replaces `mix.wav`, `made.json` and `levels.json` in `film/audio/`. Do not run it in a folder that holds the real sound of the film.
To use your own voice, put `n01.wav` to `n20.wav` in `film/audio/takes/` and make the sound again.

## Make a video

**One shot.** Open it in the Studio on your computer and press **Record**. Choose wide, upright or small, and draft or film quality.
It uses your saved edits, shows how far it is, and puts the video into `out/clips/`. An older video there is never replaced.

**The whole film.** Make the sound first, then run:

```powershell
python tools/soma.py film --out media/the-message.mp4
```

This draws every frame in hidden browsers, stores the frames, and then makes the film with its sound in one pass.
It needs about 20 GB of disk while it works and gives it back at the end. The program asks for about 30 GB free before it starts.
It keeps the computer awake while it works. If you stop it, run the same command again and it continues.
If it says that the sound was made with another voice, make the mix again (`film/audio/README.md` says how) and repeat the command.

Useful options: `--size 1280x720`, `--samples 8` for a fast draft, `--from 33 --to 57` for one part, `--qp 28` for a smaller file.

**In 4K.** Install ffmpeg and run `python tools/soma.py film --size 3840x2160 --encoder auto --follow --out media/the-message-4k.mp4`.
The stored frames then need about 65 GB of disk and the program asks for 105 GB free. With `--delete-behind` it needs about 20 GB, but after a failed encode everything is drawn again.
`docs/ENGINE.md` explains this way, and `tools/render-there.py` does it on a rented computer.
On an NVIDIA card this 4K film becomes HEVC Main 10, so that calm skies stay smooth. `--bits 8` goes back to 8 bit.
Macs and phones of the last years play it. Windows needs Microsoft's HEVC extension for it. The 1920x1080 film in H.264 plays everywhere.

**Only the changes from one scene to the next.** This short reel goes to `out/preview/transitions.mp4`:

```powershell
python tools/soma.py film --args "mode=transitions"
```

## How the engine works

A finished frame is the average of many complete pictures. Each one has its own moment, its own point on the lens, its own light
position and a tiny shift. The average gives real motion blur, real focus, smooth edges and soft shadows from one idea.

Everything depends only on the time. The same second always gives the same picture, so you can jump anywhere in the film, and
several workers can draw different parts at once.

## Files

| Folder | What is in it |
| --- | --- |
| `engine/` | The engine: maths, shapes, shaders, letters, sound, video writer |
| `film/` | *The Message*: timing, colours, biology, scenes, shots, sound |
| `app/` | The page with the three rooms |
| `data/` | Offline Python for the biology curves. It holds computer models only, no patient data |
| `tools/soma.py` | The command line: serve, stills, contact sheets, video |
| `tests/` | Checks you can run with `python tools/soma.py script tests/<name>.js`, or `python tests/<name>.py` for the Python ones |
| `docs/` | The engine guide, the film brief, the research with sources, and in `docs/review/` the questions for a clinician |
| `media/` | The place for the finished film. The page looks here for `the-message.mp4`, then `-1080p`, `-1080p-small` and `-phone` |
| `out/` | Working files: stored frames, clips, test pictures. It appears when you work, and you can delete it |
| `archive/` | The two older projects, `als-motor-unit-exhibit` and `als-neuron-animation` |
| `.github/` | Puts the page on the website after every change of the main branch, and adds the film from the Releases page |

To put the page on another website, copy the folder to any web server that hands out files. It needs no Python there.
To see it at home the way a visitor sees it, open `http://127.0.0.1:8080/?web`.

## Sources

`film/references.js` lists every claim of the film with its sources, how far each source was read, and a question for a clinician.
`docs/review/high-risk-review.html` asks the 20 questions that matter most: open it in a browser, or print it.

`docs/research/claims.json` has 40 statements about ALS with their sources. `docs/research/verdicts.json` has the result of a second
check of each one. The Explore room links to the main papers under **About ALS**.

## Licence and credits

Soma is under the [MIT licence](LICENSE): use the code, the texts and the pictures as you like, also in your own projects, and keep the licence text with them.
The two older projects in `archive/` keep their own licences.

**The sound is not under the MIT licence.** The narration, the music and the sound effects were generated by AI with [ElevenLabs](https://elevenlabs.io). The narrator is the library voice
"Magellan - Deep Documentary Narrator". No person recorded these lines. `THIRD_PARTY_RIGHTS.md` says what that means for you.
