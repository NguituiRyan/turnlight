# How this film is made
Everything takes its time from `film/clock.json`. A new narration moves every picture, caption and sound with it.

| File | What it does |
| - | - |
| `lines.json` | The narration, and which version of scene 6 is used (`"meet": "A"` real Google Meet, `"B"` stand-in) |
| `clock.mjs` | Works out when everything happens. Uses the measured voice (`audio/voice.json`) once it exists |
| `audio/voice.py`, `audio/mix.py` | Narration with the open Kokoro voice; the mix. Music and effects are computed there: no samples, no tracks |
| `blender/stage.py` | The 3D stage: one lamp that turns from Ben over Sam to Chloe |
| `capture/` | Sharp pictures of the real page and add-on, and the saved events of take 1 that the page plays back |
| `hf/build.mjs`, `film.css`, `film.js` | The edit. `hf/check.mjs` tests it without a browser |

## What is real in it
- **Scenes 3 and 7** are one real run of 23 December against the Sign-Speak API, not cut or sped up inside each scene. Its log is in `runs/` on `main`.
- **Sam is Sign-Speak's avatar**, not a person. **Ben and Chloe** are recorded voices. Every scene says so.
- **Scene 1** is staged with the same clips. **Scene 4** plays back the panel of take 1; the drafts are real and slowed down.
- **Scene 5** is a real wrong reading of 22 December, played back. The check it shows was built after it.
- **Scene 6, version B:** the add-on is real, its meeting is our stand-in and the signing is scripted. The scene says so.

## Steps, all started by hand
`gh workflow run film.yml --ref film -f step=...`, one at a time. Never more than 5 jobs at once. Before each: is another film rendering? `film/tools/hours.sh` for the hours so far.

| # | Step | Expected runner-hours |
| - | - | - |
| 1 | `sound`, then commit `film/audio/voice.json`, `film/clock.json` and `film/cues.json` | 0.07, perhaps twice |
| 2 | `capture` | 0.13, perhaps twice |
| 3 | `blender`, `scenes=check`: four small stills | 0.10, perhaps twice |
| 4 | `blender`, `scenes="sweep held"` | 1.2 |
| 5 | Put the run numbers in `hf.render.json`, then `render` | 0.55 a round, three rounds |
| | **Expected** | **3.5** |
| | With a second 3D pass | 4.7 |

We stop and think at 5. The limit is 10, retries included.

**Used: 2.37 runner-hours in 17 runs** (28 December 2026), the finished film included.

## The finished film
126.77 s, 1920x1080, 30 frames a second. Made by run 52254331119 (parts 3 and 4) with parts 0 to 2 from run 52252004253.
Checked on the final file: sound 0 ms from the mix, -15.1 LUFS, no clipping; 330 of 336 caption words heard again by a speech recogniser; no jump where two parts meet; nothing stands still for half a second in scenes 6 and 7. Nobody has listened to it with their ears yet.

`hf.render.json` takes its big files from earlier runs:
`"assets": [{"run": SOUND, "artifact": "sound", "to": "film"}, {"run": CAPTURE, "artifact": "captures", "to": "film/hf/assets/cap"}, {"run": BLENDER, "artifact": "clip-sweep", "to": "film/hf/assets/3d"}, {"run": BLENDER, "artifact": "clip-held", "to": "film/hf/assets/3d"}]`

For version A, put the recording of the second device at `film/hf/assets/meet/meet.mp4`, with no names, addresses or meeting codes in the picture, set `"meet": "A"`, and run `sound` and `render` again.
