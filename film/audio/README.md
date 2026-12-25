# The sound of the film

The film has three layers of sound: the voice, the effects and the music. The computer puts them together into one file, `mix.wav`. The film uses that file.

## Where the sounds come from

All three were made with ElevenLabs.

| Layer | Made with | Files |
|---|---|---|
| Voice | the voice "Magellan - Deep Documentary Narrator", model `eleven_v4` | `eleven/voice-documentary/`, cut into one file per line in `takes/` |
| Effects | model `eleven_text_to_sound_v3` | `eleven/sfx/*.mp3`, several versions ("takes") of each sound |
| Music | model `eleven_music_v2_5`, one piece made for this film | `eleven/music/` |

Before you publish or sell the film, read the terms of your own ElevenLabs plan. They say what you may do with these sounds and if you must name ElevenLabs. This project cannot tell you that.

## Make the sound again

Do this in the project folder after you change a picture time, an effect, the music or the voice:

```
python tools/soma.py script film/audio/render-audio.js
python tools/soma.py script tests/audio.js
```

The first command makes the sound. It takes two to three minutes. The second one checks it and takes about four minutes: does every layer still fit its sources, is every effect there once and on time, is every word clear, is the loudness right? It ends with `PASS`, or it tells you what is wrong. Then make the film again, so that it gets the new sound.

The first command looks for everything it needs before it begins, and saves at the very end. If a recording is missing, or a shot file has a mistake in it (for example a sound name that does not exist), it stops and says which one. The sound you had stays as it was.

To save time, make only one part again:

| You changed | Add this to the first command |
|---|---|
| only the voice or the mixing | `--args '{"only":["mix"]}'` |
| effects or picture times | `--args '{"only":["sfx","mix"]}'` |
| the music | `--args '{"only":["music","mix"]}'` |

The file `made.json` notes what each layer was made from. If you mix after a change but forget to make the changed layer again, the command stops and shows you the right one. It compares what is in the files, not their dates, so you can copy them freely. To ask at any time if everything still fits, run `python tools/soma.py script tests/audio.js --args "only=made"`.

**Windows PowerShell:** put a `\` before every `"` inside `--args`. Example: `--args '{\"only\":[\"mix\"]}'`. In Git Bash, write it as in the table.

## Use your own voice

1. Record one line per file. The text of each line is in `eleven/narration.json`. To see all lines with their times, type `python tools/voice.py show`. It costs nothing.
2. Save the files as `takes/n01.wav` to `takes/n20.wav`. You can also replace only some lines. `.m4a` and `.mp3` work too. If there are two files for one line, the one that is not `.wav` is used.
3. Run these two commands:

```
python tools/soma.py script film/audio/render-voice.js
python tools/soma.py script film/audio/render-audio.js --args '{"only":["mix"]}'
```

The first command puts every line at its place in the film. If a line is too long, it tells you by how many seconds. Then read that line a little faster. As long as something is wrong (a line is missing, silent, too long or runs into the next one), it saves nothing and the last good voice stays.

To listen to a voice that is not finished yet, add `--args '{"draft":true}'`. The draft goes to `out/voice/draft/` and never into the film. The command shows you how to mix it.

Keep a copy of your recordings in another folder. The command `cut-takes.js` (below) writes over the files in `takes/`.

## Make the ElevenLabs voice again, or use another one

This costs ElevenLabs credits. The tool shows the plan and asks before it spends anything. You need an API key from ElevenLabs in the environment variable `ELEVENLABS_API_KEY`. Never write the key into a file of this project.

```
python tools/voice.py check
python tools/voice.py make --name warm --voice VOICE_ID
```

`check` looks at your settings. `make` creates the folder `eleven/voice-warm/`. `VOICE_ID` is the ID of the voice in ElevenLabs. Leave `--voice` out to use the same voice as now. This tool has not been tried with the real service yet, so begin with a small trial: `python tools/voice.py make --name trial --part partA --takes 1`. The trial only has the first half of the film; for the next steps you need all parts.

Then cut the new voice into lines, place them and mix:

```
python tools/soma.py script film/audio/eleven/cut-takes.js --args '{"voice":"warm"}'
python tools/soma.py script film/audio/render-voice.js
python tools/soma.py script film/audio/render-audio.js --args '{"only":["mix"]}'
```

To go back to the voice of the film, run `cut-takes.js` without `--args`, then the other two commands.

## Change an effect

- **When and how loud:** each shot file in `film/shots/` has a list `hits`. `t` is the time in seconds, `s` is the sound, `g` is how loud it is (0 to 1).
- **Which take:** the film changes between the takes, so you never hear the same one twice in a row. To stop using a take, open `eleven/sfx/build.js`, find the sound, and add `no: 'your reason'` to that take, for example `{ n: 3, no: 'too sharp' }`. Keep at least two takes of each sound.
- **A new take:** save it in `eleven/sfx/` with the next number, for example `whoosh-5.mp3`, and add `{ n: 5, why: 'my new one' }` to the list of that sound.

After a change in `build.js`, run:

```
python tools/soma.py script film/audio/eleven/sfx/build.js
python tools/soma.py script tests/bank.js
python tools/soma.py script film/audio/render-audio.js --args '{"only":["sfx","mix"]}'
```

## Change the music

Open `eleven/music.json` and look for `ride`. It is a list of pairs: time in the film (seconds) and level (dB). `[98, -0.5], [102, -0.5]` means: from 98 to 102 seconds, half a dB softer than the file. A step of 3 dB is easy to hear. Between two pairs the level moves smoothly.

You do not need to make room for the voice here. The mixer does that by itself: it turns the music down while someone speaks. This also flattens a rise that you write into `ride`. Use `front` in the same file where the music should be heard rising under the voice: `[156.8, 10]` lets it come 10 dB closer to the voice at that moment.

```
python tools/soma.py script tests/music.js
python tools/soma.py script film/audio/render-audio.js --args '{"only":["music","mix"]}'
```

## Change the mix

All settings are at the top of `engine/audio/mix.js`, under `MIX`. The most useful ones:

- `music` and `sfx`: how loud the music and the effects are, in dB.
- `underMusic` and `underSfx`, `margin`: how far they stay below the voice while someone speaks. A bigger number makes the words clearer and the music softer.
- `words`: when one note of the music or one effect would cover a soft word, it dips around that word. `least` is how many dB every word keeps over each of them. `end` does the same for the soft last sounds before a pause.
- `rate` (in `underMusic` and `underSfx`) and `calm` (in `underSfx` and `words`): how fast music and effects may come and go (dB per second), and the shortest time they may come up between two sentences (seconds).
- `mono`: how many dB a part of the music or the effects may lose on a phone with one loudspeaker.
- `voice`, `level`: how loud the voice is. The whole film always comes out at the same loudness, -14 LUFS, a common level for online video. `burst` holds back a sentence that starts much louder than the rest, `ends` lifts the soft last sounds of a phrase.

To try something without changing the film, add `"out":"out/audio/try"` to `--args`. The result goes into that folder.

## Without ElevenLabs

The project can also make its own effects and music with code. They still work:

```
python tools/soma.py script film/audio/render-audio.js --args '{"effects":"code","music":"code"}'
```

This replaces the sound of the film. To only try it, add `"out":"out/audio/code"` inside the braces.

The project never does this by itself. If a file in `eleven/` is missing, the normal command stops, names the file and leaves the good sound as it is. The voice is not made with code: it stays in `voice.wav`.

## The files here

| File | What it is |
|---|---|
| `mix.wav` | the finished sound of the film |
| `voice.wav`, `music.wav`, `sfx.wav` | the three layers before mixing |
| `voice.json` | when each word is spoken; the captions use it |
| `made.json` | what each of these files was made from. The commands write it, please do not change it |
| `levels.json` | how loud each layer is, 60 times per second, for pictures that move with the sound |
| `out/audio/report.png` (in the project folder) | a picture of the finished sound |
| `out/audio/sync.txt` (in the project folder) | every effect with its planned time and its measured time |
