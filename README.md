# Soma

Soma is our own engine for medical animation. *The Message* is the first film made with it.

The film starts with a whole person who closes one hand. Then it goes down the path of that movement: brain, spinal cord,
motor neuron, axon, junction, muscle. Then it shows how ALS breaks the last link of that path, the lower motor neuron.

Everything you see is made with code in this folder: the shapes, the light, the movement and the letters. There are no 3D models, no
pictures, no fonts and no libraries to install. The voice, the music and the sound effects were made with ElevenLabs, then cut, timed
to the picture and mixed by our own code.

This project replaces two older web animations by the same author, `als-neuron-animation` and `als-motor-unit-exhibit`. On GitHub both are kept, with
their history, in the folder `archive/`.

## Medical disclaimer

This is a showcase of an animation engine. It is not medical advice, not a diagnostic tool, not treatment guidance and not a
study guide. It is schematic and not to scale. The six states in the explorer are illustrative. They are not clinical stages.
Colours are chosen for clarity.

## Open it

You need [Python](https://www.python.org/downloads/) 3.10 or newer and a current desktop browser (Edge, Chrome). There is nothing else to install.

Double-click `start.cmd`, or run:

```powershell
python tools/soma.py serve --open
```

The page has three rooms.

| Room | What you can do |
| --- | --- |
| **Film** | **Play the film** shows the finished video. **Open the engine** goes straight to the Studio. Without a video file in `media/`, the engine draws the film while you watch. |
| **Explore** | Walk from the whole body to the muscle. Turn and zoom. Move through six states. Compare with healthy. Click a structure to read about it. **Biology** holds the camera still while you move between healthy, early and late ALS, or change one value at a time. |
| **Studio** | The engine. Turn the scenes, change their light, air, materials and colours. **Save to film** keeps the changes, **Play the film live** shows the whole film with them, and **Record** makes a video of the shot you see. The finished video stays as it is until you make it again. Some parts, such as the skin of the motor neuron and the muscle fibres, have a colour of their own in their scene file. |

The same page also works on a website, without Python: put the folder on any web server that hands out files, for example GitHub Pages. Visitors can change everything in the Studio.
Their changes stay in their own browser, and they can download them. Only **Save to film** and **Record** need Soma on your computer. To see the page the way a visitor sees it, open `http://127.0.0.1:8080/?web`.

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

To use your own voice, put `n01.wav` to `n20.wav` in `film/audio/takes/` and make the sound again.

To make a new film, copy the `film` folder and write new scenes. `docs/ENGINE.md` explains how.

## Make the video

```powershell
python tools/soma.py film --out media/the-message.mp4
```

This draws every frame in hidden browsers, stores the frames, and then makes the film with its sound in one pass.
It needs about 20 GB of disk while it works and gives it back at the end; the program asks for about 30 GB free before it starts.
It keeps the computer awake while it works. If you stop it, run the same command again and it continues.
If it says that the sound was made with another voice, make the mix again (`film/audio/README.md` says how) and repeat the command.

For a single shot you need no command: open it in the Studio and press **Record**. Choose wide, upright or small, and draft or film quality.
It uses your saved edits, shows how far it is, and puts the video into `out/clips/`. An older video there is never replaced.

Useful options of the command: `--size 1280x720`, `--samples 8` for a fast draft, `--from 33 --to 57` for one part, `--qp 28` for a smaller file.

For 4K, install ffmpeg and run `python tools/soma.py film --size 3840x2160 --encoder auto --follow --out media/the-message-4k.mp4`.
The stored frames then need about 65 GB of disk and the program asks for 105 GB free; `--delete-behind` needs about 20 GB, but after a failed encode everything is drawn again.
`docs/ENGINE.md` explains this way, and `tools/render-there.py` does it on a rented computer.
On an NVIDIA card this 4K film becomes HEVC with 10 bit for each level (HEVC Main 10), so that calm skies stay smooth; `--bits 8` goes back to 8.
Macs and phones of the last years play it. Windows needs Microsoft's HEVC extension for it, as it does for HEVC with 8 bit. The 1920x1080 film in H.264 plays everywhere.

To see only the changes from one scene to the next, make the short reel. It goes to `out/preview/transitions.mp4`:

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
| `data/` | Offline Python for the biology curves. It holds computer models only, no patient data |
| `app/` | The page with the three rooms |
| `tools/soma.py` | The command line: serve, stills, contact sheets, video |
| `tests/` | Checks you can run with `python tools/soma.py script tests/<name>.js`, or `python tests/<name>.py` for the Python ones |
| `docs/` | The engine guide, the film brief, the research with sources, and in `docs/review/` the questions for a clinician |
| `media/` | The finished film. The app looks here for `the-message.mp4`, then `-1080p`, `-1080p-small` and `-phone` |
| `out/` | Working files: stored frames, clips, test pictures. You can delete it |

## Film and sound

The code on GitHub holds neither the finished film nor the sound recordings. The film files are too big for it, and the terms of ElevenLabs do
not allow its sounds to be offered as separate files.

When the film is published, you find it on the [Releases page](https://github.com/Blimp3/als-motor-unit-exhibit/releases). Put one of the MP4 files into the folder `media/` and keep its name.
Without a film the page draws it live, and a copy without recordings plays it silently.

A copy without recordings can make its own music and effects from code, without a voice, in about two minutes:

```powershell
python tools/soma.py script film/audio/render-audio.js --args "effects=code music=code voice=none"
```

This replaces `mix.wav`, `made.json` and `levels.json` in `film/audio/`. Do not run it in a folder that holds the real sound of the film.

## Sources

`film/references.js` lists every claim of the film with its sources, how far each source was read, and a question for a clinician.
`docs/review/high-risk-review.html` asks the 20 questions that matter most: open it in a browser, or print it. No clinician has reviewed the film yet.

`docs/research/claims.json` has 40 statements about ALS with their sources. `docs/research/verdicts.json` has the result of a second
check of each one. The Explore room links to the main papers under **About ALS**.

## Rights

No licence has been chosen for Soma yet, so all rights stay with the author for now. The two older projects in `archive/` keep their own licences.
The narration was generated by AI with a voice from the ElevenLabs library; no person recorded these lines. The music and the sound effects are generated too. `THIRD_PARTY_RIGHTS.md` says what belongs to others.
