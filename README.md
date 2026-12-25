# Soma

Soma is an engine for medical animation in the browser. It uses plain JavaScript and WebGL2.
*The Message* is a showcase rendering from this engine. It lasts 3 minutes 26 seconds. The page and the code call it "the film".

Website: [blimp3.github.io/als-motor-unit-exhibit](https://blimp3.github.io/als-motor-unit-exhibit/)

![Six moments of The Message, from the whole body down to the muscle](docs/the-message.jpg)

The film starts with a person who closes one hand. It follows the path of that movement: brain, spinal cord, motor neuron, axon,
junction, muscle. Then it shows how amyotrophic lateral sclerosis (ALS) breaks the last link of that path, the lower motor neuron.

The code in this repository makes the shapes, the light, the movement and the letters. Soma contains no 3D models, no fonts and no
libraries. ElevenLabs, an AI service, generated the narration, the music and the sound effects. The code of Soma cuts and mixes them.

## Medical disclaimer

This is a showcase of an animation engine. It is not medical advice, not a diagnostic tool, not treatment guidance and not a
study guide. It is schematic and not to scale. The six states in the Explore room are illustrative. They are not clinical stages.
The colors are chosen for clarity. No clinician has reviewed the film.

## State

| Part | State |
| --- | --- |
| Film | Complete since December 2026. It has 60 frames each second, in 1920x1080 and 3840x2160. |
| Engine | Works. The Studio changes light, air, materials and colors, and records single shots. |
| Website | Works. It does not save into the project and does not record video. |
| Medical review | TODO. The questions for a clinician are in `docs/review/`. |
| Older projects | Two older ALS animations are in [`archive/`](archive/) with their history. They get no more changes. |

## Requirements

- To use the website: a current browser with WebGL2.
- To run Soma on a computer: [Python](https://www.python.org/downloads/) 3.10 or newer and a current desktop browser (Edge, Chrome).
- To make a 4K video: [ffmpeg](https://ffmpeg.org/download.html), a free program for video. It must include `ffprobe`.

Soma needs no other installation and no build step.

## Run

1. Select **Code**, then **Download ZIP** on the GitHub page.
2. Extract the ZIP file.
3. On Windows, double-click `start.cmd`. On other systems, open a terminal in the project folder and run this command:

   ```powershell
   python tools/soma.py serve --open
   ```

   Result: the page opens at `http://127.0.0.1:8080/`.

Run all commands of this README in the project folder. If Windows does not find `python`, use `py -3` in its place.

### Film files

The repository does not contain the film files, because they are too large for it. Without a film file, the page draws the film live. The live film has no sound until you make the sound (see [Sound](#sound)).

1. Download a file from the [Releases page](https://github.com/Blimp3/als-motor-unit-exhibit/releases).
2. Put the file into the folder `media/`. Do not change its name.

| File | Picture | File size |
| --- | --- | --- |
| `the-message-phone.mp4` | 1280x720, 30 frames each second | 29 MB |
| `the-message-1080p-small.mp4` | 1920x1080, 60 frames each second | 317 MB |
| `the-message-1080p.mp4` | 1920x1080, 60 frames each second | 737 MB |
| `the-message-4k.mp4` | 3840x2160, 60 frames each second, HEVC | 1.2 GB |

The page does not use the 4K file. Open that file in a video player.

## Rooms

The page has three rooms.

| Room | Function |
| --- | --- |
| **Film** | **Play the film** shows the film file. **Open the engine** opens the Studio. |
| **Explore** | Shows six levels, from the whole body to the muscle. You can turn, zoom, move through six states and compare with healthy. A click on a marker opens the description of that structure. **Biology** holds the camera still and shows healthy, early and late ALS. There you can also change one value at a time. |
| **Studio** | Changes the light, air, materials and colors of a scene. **Save to film** keeps the changes. **Play the film live** shows the whole film with the changes. **Record** makes a video of the shot on the screen. |

When you save, the film file does not change. To put your changes into it, make the film again (see [Video](#video)).

On the website, the Studio keeps your changes in your browser. **Download my changes** replaces **Save to film**, and **Record** is off.

### Keys

| Room | Key | Function |
| --- | --- | --- |
| Film | `Space` | Play or pause |
| Film | Arrows | 5 seconds back or forward |
| Film | `,` and `.` | One frame back or forward |
| Film | `1` to `9` | One of the first nine of the 14 shots |
| Film | `C` | Captions of the live film. The film file always has captions. |
| Film | `F` and `M` | Full screen, mute |
| Explore | `0` to `5` | States |
| Explore | `C` | Compare with healthy |
| Explore | `Space` | Pause |
| Explore | Arrows, `+` and `-` | Turn, zoom. Click an empty part of the picture first. |
| Explore | `R` | Reset the view |

## Changes

| To change this | Open this |
| --- | --- |
| Colors, light, materials | The Studio. It writes `film/tweaks.json`. |
| Times, order of the shots, words of the narration | `film/timing.js` |
| The color of one role in all scenes (for example the signal) | `film/palette.js` |
| The content and the camera of a shot | `film/shots/<name>.js` |
| The shapes of a scene | `film/scenes/<name>.js` |
| Narration, music and sound effects | `film/audio/` (start with its README). `engine/audio/` mixes them. |
| The health of each part at each moment | `film/biology.js` (explained in `docs/biology-table.md`) |
| The letters | `engine/type.js` |

To make a new film, keep a copy of the folder `film`. Then change the times, scenes and shots in the folder `film` itself. The page and the tools always read that folder.
`docs/ENGINE.md` describes the parts of a scene and a shot.

## Sound

The repository does not contain the sound recordings. They are only in the film files. The terms of ElevenLabs do not allow its sounds as separate files.

This command makes music and sound effects from code, without a narration. It takes about two minutes.

CAUTION: Do not run this command in a folder that contains the real sound of the film. The command replaces `mix.wav`, `music.wav`, `sfx.wav`, `made.json` and `levels.json` in `film/audio/`.

```powershell
python tools/soma.py script film/audio/render-audio.js --args "effects=code music=code voice=none"
```

To use your own voice:

1. Put `n01.wav` to `n20.wav` into `film/audio/takes/`.
2. Run these commands:

   ```powershell
   python tools/soma.py script film/audio/render-voice.js
   python tools/soma.py script film/audio/render-audio.js --args "effects=code music=code"
   ```

`film/audio/README.md` gives more details.

## Video

**Record** and all video commands need the file `film/audio/mix.wav`. The repository does not contain this file. Make the sound first (see [Sound](#sound)).

### One shot

1. Open the Studio on your computer.
2. Select a shot in **A shot of the film**.
3. Press **Record**.
4. Select the shape: wide, upright or small.
5. Select the quality: draft or film.
6. Press **Start recording**.

Result: the video is in `out/clips/`. It contains your saved changes. Soma does not replace an older video in that folder.

### Whole film

```powershell
python tools/soma.py film --out media/the-message.mp4
```

Hidden browsers draw and store all frames. Then one encoder makes the film with its sound in one pass.
The command needs about 20 GB of disk space during the work. It starts only if about 30 GB are free. When the film has passed all checks, the command deletes the stored frames.
On Windows, the command keeps the computer awake. On other systems, switch off the sleep mode first.

- If the command stops, run it again. It continues from the stored frames.
- If the command reports the sound of another voice, make the sound again. `film/audio/README.md` explains the steps. Then run the command again.

| Option | Effect |
| --- | --- |
| `--size 1280x720` | Smaller picture |
| `--samples 8` | Draft quality, less time |
| `--from 33 --to 57` | Only this part, in seconds |
| `--qp 28` | Smaller file |

### 4K

1. Install ffmpeg.
2. Run this command:

   ```powershell
   python tools/soma.py film --size 3840x2160 --encoder auto --follow --out media/the-message-4k.mp4
   ```

The stored frames need about 65 GB of disk space. The command starts only if 105 GB are free.
With `--delete-behind`, the command needs about 20 GB. If the command then stops, the deleted frames are lost and Soma draws them again.

On an NVIDIA card, the result is HEVC Main 10. With 10 bit, calm skies stay smooth. `--bits 8` changes the film to 8 bit. Macs and phones from recent years play this file.
Windows needs the HEVC extension from Microsoft. The 1920x1080 film uses H.264 and does not need it.

`docs/ENGINE.md` gives more details. `tools/render-there.py` makes the film on a rented Linux computer with an NVIDIA card. The first lines of that file explain the steps.

### Transitions

This command shows only the changes from one scene to the next. The result is `out/preview/transitions.mp4`.

```powershell
python tools/soma.py film --args "mode=transitions"
```

## Engine

A finished frame is the average of many complete pictures. Each picture has its own moment, its own point on the lens, its own light
position and a small shift. The average gives motion blur, focus, smooth edges and soft shadows.

Each frame depends only on the time. The same second always gives the same frame. For this reason, you can go to any moment of the film.
Several hidden browsers can draw different parts at the same time.

## Layout

| Folder | Content |
| --- | --- |
| `engine/` | The engine: maths, shapes, shaders, letters, sound, video writer |
| `film/` | *The Message*: timing, colors, biology, scenes, shots, sound |
| `app/` | The page with the three rooms |
| `data/` | Python code for the biology curves. It contains computer models and no patient data. |
| `tools/` | Command line tools. `tools/soma.py` starts the page and makes pictures and videos. |
| `tests/` | Checks |
| `docs/` | Engine guide, film brief, research with sources. `docs/review/` contains the questions for a clinician. |
| `media/` | Film files. On your computer, the page uses the first file that it finds, in this order: `the-message.mp4`, `the-message-1080p.mp4`, `the-message-1080p-small.mp4`, `the-message-phone.mp4`. |
| `out/` | Working files: stored frames, test pictures and your recorded videos in `out/clips/`. Soma makes this folder. You can delete it after you move the videos that you want to keep. |
| `archive/` | The two older projects, `als-motor-unit-exhibit` and `als-neuron-animation` |
| `.github/` | The workflow that publishes the website |

## Website

GitHub Pages shows the page. The workflow publishes it after each change of the branch `main` and adds the film from the Releases page.

- To use another web server, copy `index.html`, `app/`, `data/`, `engine/`, `film/` and `media/` to it. The server needs no Python.
- On a website, the page uses only the film file `the-message-phone.mp4`.
- To see the page as a visitor sees it, open `http://127.0.0.1:8080/?web` on your computer.

## Checks

| Command | What it checks |
| --- | --- |
| `python tools/soma.py script tests/app.js` | The page with its three rooms |
| `python tools/soma.py script tests/<name>.js` | One part of the engine or the film |
| `python tests/soma_test.py` | The command line, without a browser |
| `python tests/export_test.py` | The video writer, with short real videos |
| `python tests/<name>.py` | One of the other Python checks |

## Limits

- At 3:06 and 3:17 of the film, the nerves disappear for a moment.
- Some parts have their own color in their scene file, for example the skin of the motor neuron and the muscle fibers. The Studio does not change the main color of these parts.
- The checks run in browsers with Chromium (Edge, Chrome). TODO: checks in Firefox and Safari.
- The website plays the film in 1280x720.

## Sources

- `film/references.js` lists each claim of the film with its sources. For each source, it shows one of three values: text opened, abstract only or not confirmed. It also gives a question for a clinician.
- `docs/review/high-risk-review.html` asks the 20 most important questions. Open it in a browser or print it.
- `docs/research/claims.json` contains 40 statements about ALS with their sources. `docs/research/verdicts.json` contains the result of a second check of each statement.
- **About ALS** in the Explore room links to the main papers.

## License

The code, the texts and the pictures of Soma have the [MIT License](LICENSE). You can use them, also in your own projects. Keep the license text with them.

The sound of the film is not under the MIT License. ElevenLabs generated the narration, the music and the sound effects with AI. The narrator is the
library voice "Magellan - Deep Documentary Narrator". No person recorded these lines. The terms of [ElevenLabs](https://elevenlabs.io) apply.
There is no license for this sound. Do not take it out of the film and do not use it in other work. [`THIRD_PARTY_RIGHTS.md`](THIRD_PARTY_RIGHTS.md) gives the details.

The two older projects in `archive/` keep their own licenses.
