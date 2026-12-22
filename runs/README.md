# Runs against the real API

Every file here came from `api.sign-speak.com` on 22 December 2026. In all of them the signer is **Sign-Speak's own avatar**, not a person, and
the avatar's clips were made with the same company's API. So they show the whole path working. They don't show how well real people are read.
File names use UTC.

| File | What it is |
| - | - |
| `2026-12-22-wordings.json` | The wordings we tried for the sample signer, and what IRIS 5 read from each clip as a file |
| `...T08-00-33-hands-free.json` | First practice meeting. The first line was read with the **opposite meaning** |
| `...T08-13-22-hands-free-stuck.json` | The avatar's clip ended with its hands in the air. "Signing" never stopped, and neither did the turn |
| `...T08-16-11-hands-free.json` | Second wording. "Friday" was read as "Wednesday" |
| `...T08-24-57-hands-up-between-clips.json` | The same clips before the avatar got a resting picture. Nothing was read |
| `...T08-27-06-new-wording.json` | The two final clips, three readings each, `iris.5.glance` |
| `...T08-30-31-hands-free.json` | Practice meeting with the final clips, `iris.5.glance` |
| `...T08-32-19-button.json` | The same, started and stopped by button. First reading wrong, second right |
| `...T08-35-10-hands-free.json` | The same, hands-free. First reading wrong, second right |
| `...T08-37-43-stay-in-february.json` | A line without the word "not", five readings. Garbled each time, so not used |
| `...T08-44-43-careful-model.json` | The first line, five readings with `iris.5.view`. All five right |
| `...T08-48-58-hands-free.json` | Practice meeting with `iris.5.view`, now the default. The page plays this one as its saved run |
| `...T09-27-00-live-page-phone.json` | The public page at phone width, `iris.5.view`. The first line was read with the opposite meaning twice, and the page said so |
| `2026-12-22-speech-times.json` | How long `/audio/speech` took from Nairobi, six calls |

**The line that taught us most: "We don't need to change the date."** In 16 live readings of the final clip the "not" was lost in 4: 2 of 8 with
`iris.5.glance`, 2 of 8 with `iris.5.view`. We picked these lines because they were read well at first, so these counts say nothing about signing in general.
