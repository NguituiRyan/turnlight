# Runs against the real API

Every file here came from `api.sign-speak.com` on 22 and 23 December 2026. In all of them the signer is **Sign-Speak's own avatar**, not a person, and
the avatar's clips were made with the same company's API. So they show the whole path working. They don't show how well real people are read.
File names use UTC.

| File | What it is |
| - | - |
| `2026-12-22-wordings.json` | The wordings we tried for the sample signer, and what IRIS 5 read from each clip as a file |
| `...T08-00-33-hands-free.json` | First practice meeting. The first line was read with the **opposite meaning** |
| `...T08-13-22-hands-free-stuck.json` | The avatar's clip ended with its hands in the air. "Signing" never stopped, and neither did the turn |
| `...T08-16-11-hands-free.json` | Second wording. "Friday" was read as "Wednesday", and the first line began with "Thank you for watching!", which nobody signed |
| `...T08-24-57-hands-up-between-clips.json` | The same clips before the avatar got a resting picture. Nothing was read |
| `...T08-27-06-new-wording.json` | Third wording, both clips, three readings each, `iris.5.glance` |
| `...T08-30-31-hands-free.json` | Practice meeting with the third wording, `iris.5.glance` |
| `...T08-32-19-button.json` | The same, started and stopped by button. First reading wrong, second right |
| `...T08-35-10-hands-free.json` | The same, hands-free. First reading wrong, second right |
| `...T08-37-43-stay-in-february.json` | A line without the word "not", five readings. Garbled each time, so not used |
| `...T08-44-43-careful-model.json` | The first line, five readings with `iris.5.view`. All five right |
| `...T08-48-58-hands-free.json` | The same with `iris.5.view`, the default since then. Both lines right |
| `...T09-27-00-live-page-phone.json` | The public page at phone width, `iris.5.view`. The first line was read with the opposite meaning twice, and the page said so |
| `...T09-41-36-two-first-lines.json` | The old and a new first line in turn, `iris.5.view`, from an overloaded laptop: 11 to 23 pictures a second went out. Two of six readings kept the point, both of the new line |
| `2026-12-22-picture-rate.json` | Three clips as files at 30, 20 and 12 pictures a second, two readings each. All kept the point; at 12, one clip lost its second sentence |
| `...T10-35-13-hands-free.json` | Practice meeting with the final first line, "They arrived this morning. I have them here.", `iris.5.view`, 18 to 30 pictures a second. Both lines got across; "have" was read as "had". The page plays this one as its saved run |
| `2026-12-23T08-01-03-count.json` | **The count we planned the day before:** 30 live readings of each of the two lines, `iris.5.view`. See below |
| `2026-12-23T08-14-27-hands-free.json` | Practice meeting, the first of at most three takes for our film. Both lines got across; the first came back as "They arrived this morning." without its second sentence |
| `2026-12-23T08-15-08-own-camera.json` | "Me", the visitor's own camera, played by the avatar's clip. No real person is in it |
| `2026-12-22-speech-times.json` | How long `/audio/speech` took from Nairobi, six calls |

**The line that taught us most: "We don't need to change the date."** In 19 live readings of that clip, 12 kept the meaning, 5 said the opposite and 2 were
something else. As a file it was right every time. We picked our lines because they were read well at first, so these counts say nothing about signing in general.

**The two lines the page uses now, counted on 23 December.** The number of readings and the rules were fixed the day before, in [PLAN-2026-12-23.md](PLAN-2026-12-23.md). All 60 planned readings
were taken, no call dropped, and none was left out. The laptop sent 28 to 30 pictures a second, once 21.

| Line | Both sentences | Only the point | Lost |
| - | - | - | - |
| "They arrived this morning. I have them here." | **28 of 30** | 2 | 0 |
| "I can bring them tomorrow. Who is free to help me put them up?" | **28 of 30** | 0 | 2 |

- **Our own script was too kind once.** It gave the second line 29, and the file still says so. One of those 29 was "I can bring them tomorrow. I'm free to help you put them up." That turns
  the request around, so it is lost. The script only looked for the word "help". It now also catches an offer, and so does the practice meeting.
- The other lost one was "I can bring you, if you want me to put you in the room." It was also the reading with 21 pictures a second.
- In 18 of the 30 readings of the first line, "have" became "had". We had decided beforehand to let that pass.
- These are two short lines, picked because they read well, signed by an avatar of the same company. The numbers say nothing about how well real people are read.

The day before there were only four live readings of the first line: "They arrived this morning and I had them here." (`T10-35-13`), and from an overloaded laptop (`T09-41-36`)
"They arrived this morning.", "They arrived this morning and we were here." and "This morning I ate here."

**Would a second look have helped?** Nineteen readings in these files have every event, drafts included. In four of them the locked words had changed the meaning. The rule in
`src/core/doubt.ts` (ask the signer when a late draft of a phrase and its locked words disagree about a "not", a day or a number) stops two of those four, and one of the other fifteen. We
measured that again on 22 December after the rule began to look at each phrase by itself: the same three. The three readings that 23 December added raise no question.
`tests/turn.test.ts` replays them. The rule was written after the first sixteen, so this is not a fair test of it.
