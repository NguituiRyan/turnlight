# Turnlight

**When you sign, the meeting turns to you.**

Meeting apps give the floor to whoever makes sound. If you sign, your tile stays dark and people talk over you.
Turnlight watches your camera with Sign-Speak's IRIS 5. Soon after you start signing American Sign Language, it speaks through your
own meeting microphone: "Sam is signing." That sound makes you the active speaker. Then it voices what you signed, phrase by
phrase. If someone talks into the wait, it asks them to let you finish.

Built for the [IRIS 5 Hackathon by Sign-Speak](https://www.sign-speak.com/hackathon), December 2026.

> **Where it stands (22 Dec 2026).** The practice meeting runs from start to finish on the real Sign-Speak API, hands-free. The signer
> in it is Sign-Speak's own avatar, so this shows the path working, not how well real people are read. No person's signing has been tested yet,
> and the add-on has not been in a real Google Meet. The runs are in [`runs/`](runs/README.md), including ones that went wrong.

## Two ways to use it
- **A practice meeting** in the browser. Two recorded voices are about to decide something wrong, and you know the answer. Run it
  without Turnlight, then with it. A sample signer can play your part, or you can use your own camera. Two saved runs need no code: one that went well,
  and one in which IRIS 5 lost a "not" and you decide what the meeting hears.
- **A Chrome add-on for Google Meet.** Meet asks the browser for a microphone and gets one Turnlight can speak through. The other
  people install nothing.

## What happens in a turn
| Moment | What Turnlight does | What it uses |
| - | - | - |
| You start signing | Says "Sam is signing" after a quarter of a second of signing, so a stray movement doesn't interrupt anyone. If words are read before that, it says so at once | Sign Activity Detection, `/audio/speech` |
| The words are ready | Speaks each phrase once IRIS 5 has locked it, after a pause in which you can read it and stop it: 1.2 seconds plus a quarter of a second a word, or 2.8 seconds more. With the careful model that is often just after your hands stop: in the two good practice meetings with `iris.5.view`, 3 of 4 turns got no locked phrase before the end | Continuous recognition |
| Your hands stop | Holds the turn while the last words are read. If someone talks over you for 1.5 seconds, it asks them to wait, at most twice a turn. In "Ask me first" it doesn't do that by itself: there is a button. On hold it stays quiet | `slr.transcript.done` |
| Everything is said | Plays two soft notes. The floor is open | |

**You decide what is said in your name.**
- **Hold the voice**, with a button or the Escape key: whatever is being said stops, and nothing you sign is said, not even that you are signing. "Not for the meeting" then drops what you signed. If none of it had been read yet, words that might belong to it are only said with your yes, for a minute.
- **Stop or fix a phrase** before it is said. While you fix one, none of your other words go out. If the voice fails on a phrase, the rest waits for you: "share my address" without its "do not" is another sentence.
- **Take back** a phrase the meeting already heard. Turnlight corrects it out loud, and names it if it wasn't the last thing said. If you cut it off, the rest of it is never read out. On hold, the correction waits.
- **Ask me first**: none of your words are said without your yes, given for each phrase. The meeting is only told that you are signing. Switched on in the middle of a turn, it also calls back whatever hasn't sounded yet.
- **Read two ways:** if a late draft of a phrase and its locked words disagree about a "not", a day or a number, or about where in the sentence it stands, you see both and are asked, in every mode. Words that are wrong in every draft can't be caught this way. Only "Ask me first" stops those.
- **Type** a name, a number or a whole sentence, and the same voice says it.

**Your own microphone** is silent from the moment you press Start in the add-on, unless you tick "Also send my own microphone". When Turnlight stops, because you pressed Stop or by itself (after ten minutes to
save credit, when the connection or the credit goes, or when you leave the meeting), it is silent until you choose, even if you load the page again. The panel opens to tell you.

The panel shows every word it says. Turnlight's own announcements are said in the other of Sign-Speak's two voices, so nobody takes them for yours.

## What the real API showed us
- **It notices signing fast.** In 60 live readings on 23 December, signing was noticed 0.8 to 2.7 seconds after the clip started; the slowest in any run took 2.9. When clips followed each other with the avatar's hands still up, four of five were not noticed at all. In the saved run the meeting heard
  "Sam is signing" 0.3 seconds after that. The first translated phrase came after 8.7 seconds, and after 11.0 in the other good run with this model. The 8.7 were: 6.2 until the avatar's hands were down, 0.3 for the final text, and 2.2 for
  the pause and the voice. Since then the pause has grown with the length of the phrase, because 1.2 seconds is too short to read nine words. So longer phrases now come later: in three runs on 23 December the first one was spoken after 8.7, 9.7 and 11.2 seconds.
- **It can lose a "not", and then the sentence says the opposite.** The avatar signed "We don't need to change the date" in 19 live readings. In 5 of them IRIS 5
  read "we need to" or "we had to", and 2 more came out as something else. It happened with both models, `iris.5.glance` and the more careful `iris.5.view`. View is
  still the default, because Sign-Speak's own benchmark rates it higher; our counts are too small to compare them. The sample signer now says something that doesn't hang
  on a "not".
- **The sample signer's two lines get across most of the time.** We [fixed the count beforehand](runs/PLAN-2026-12-23.md): 30 live readings of each line. "They arrived this morning. I have them here." kept both
  sentences in 28 of 30, though 18 of the 30 said "had" for "have". "I can bring them tomorrow. Who is free to help me put them up?" kept both in 28 of 30. One of the two it lost said "I'm free to help you",
  which turns the request around. These are short lines that we picked because they read well, signed by an avatar. They don't tell how well people are read.
- **A second look catches some of that.** IRIS 5's own confidence doesn't: it was 0.997 on a sentence that had turned around. But its last draft often said something
  else. In the 19 readings we have with every event, asking the signer when draft and final disagree about a "not", a day or a number would have stopped 2 of the 4 whose meaning
  changed, and 1 that was right. We chose the rule after seeing the first 16 of them, so expect less from it elsewhere.
- **Live video from a busy computer reads worse.** The same clips, sent as files, said that the posters had come in all 18 readings (two dropped the second sentence). Live, from a laptop at its limit, they often didn't, while
  only 11 to 23 pictures a second went out instead of 30. The count above came from the same laptop a day later, with 28 to 30 pictures a second in all but one reading. We haven't proved the cause. Turnlight now counts its own pictures and warns the signer when too few go out.
- **So the practice meeting listens too.** It only changes its plan if the words it heard really say so. If they don't, it asks again, and the page
  shows what was signed next to what was heard.
- **Hands left in the air never stop "signing".** One run got stuck that way. After 7 seconds with nothing new, Turnlight now asks for the final words and ends the turn once they are said. It tells the
  signer. The stuck run is one of the tests.

## Run it
You need Node 22.18 or newer.

```
npm install
npm run dev
```

Open http://localhost:5180. Without a key, `npm run dev` starts the mock, and the page says **Test mode**.
With a key: copy `.env.example` to `.env`, fill in `SIGN_SPEAK_API_KEY`, and run it again.

**The add-on:** `npm run build:extension`, then load `extension/dist` at chrome://extensions with Developer mode on.
`TURNLIGHT_ORIGIN=http://localhost:5180` in the environment points it at your own copy.

**On a server:** a real key is only used if `ACCESS_CODE` is set too, so strangers can't spend the credit. Only `npm run dev` on your own computer works without one. Give that key its own credit
limit in the Sign-Speak portal: it is the hard cap on everything the code can spend. `DAILY_CREDITS` also stops new sessions for the day, as long as Sign-Speak's usage count can be read.

## How it is built
```
your camera ──WebRTC──> Sign-Speak (IRIS 5) ──events──> turn engine ──> voice ──> your meeting microphone
                              ^                                           │
        one-use client secret │                                           │ text
                       Turnlight's server <───────────────────────────────┘   (/audio/speech, /feedback)
```
- `src/core/turn.ts` decides when to take the floor, what to say and when to give it back. It is plain logic with no camera or clock, so
  its rules can be tested one by one (`tests/turn.test.ts`).
- `src/core/session.ts` is the live call: `POST /realtime/calls`, trickled ICE, hang-up, and the `sign-speak-events` channel.
- `server/` keeps the key. The browser only gets a one-use client secret and a pass that expires.
- `src/core/panel.ts` is the signer's panel. The page and the add-on share it.
- `extension/microphone.ts` gives the meeting its microphone. `extension/content.ts` runs the rest beside it.
- `src/core/recording.ts` plays a saved run when there is no credit left. The page then says so, and gives the date of the run.
- `mock/server.ts` stands in for the API.

**Recognition settings:** `iris.5.view` final, `iris.5.glimpse` interim at 3 a second, 30 frames a second, continuous, with Sign Activity
Detection starting and stopping it. "Faster" swaps in `iris.5.glance`.

## What is real and what is not
| Part | State |
| - | - |
| Turn engine, panel, page, add-on, server | Real |
| The WebRTC call in the tests | Real, but its other end is the mock |
| Reading of signing in Test mode | **Scripted.** The mock never looks at the video |
| Turnlight's voice in Test mode | Lines recorded with Kokoro, a local voice. With a key it is Sign-Speak's `/audio/speech` |
| Ben and Chloe | Recorded with Kokoro. Scripted: they stop once your tile has been lit for 0.6 seconds, and Chloe goes on talking once while your words are being read. The page says so |
| The active-speaker light | Real rule on the real sound levels, written for the practice meeting. The light stays on the last speaker. Real apps have their own rules |
| The sample signer | Sign-Speak's own avatar, not a person. Its two clips were made with `/sign/generations`, from lines we chose after trying nineteen wordings. With a key, IRIS 5 reads them live |
| "Watch a saved run" | Real events and Sign-Speak's voice, saved from the real API on 22 December 2026. Turnlight's own announcements were recorded again later that day, in the other voice. The one in `tests/fixtures/` came from the mock and says so |
| "Watch it catch a mistake" | Real events of another run that day ([`runs/2026-12-22T08-32-19-button.json`](runs/2026-12-22T08-32-19-button.json)). In that run the wrong sentence was spoken. The check that now stops it was written afterwards |
| Google Meet | Not tested yet. The add-on is tested on a stand-in page with a real call between two ends |

## Tests
GitHub runs all of these against our mock on [every push to main](https://github.com/NguituiRyan/turnlight/actions/workflows/tests.yml), except the live one.
```
npm run contract    # once: downloads Sign-Speak's public OpenAPI and AsyncAPI files
npm test            # 116 tests: turn engine, voice, server, and both sides against those contracts
npm run test:e2e    # seven browser runs, about ten minutes; needs a Chromium from Playwright, or CHROMIUM_PATH
npm run check:live  # with a real key: plays the practice meeting and saves every event in runs/
```
The browser runs check, among other things, that the signer never gets the light without Turnlight and does with it; that in "Ask me
first" the meeting hears exactly the approved phrases; that Fix, Escape and "Not for the meeting" really keep the voice silent; that a phrase nobody heard is never shown as said; that readings which say the opposite, or name the wrong
day, don't count as the right answer; that the microphone stays silent when a session ends by itself or the page is loaded again; that the next meeting hears nothing of the last one; that the signer is told when too few pictures go out; and that with the add-on on, the far end of the call hears Turnlight and not the signer's own microphone.
`node tests/e2e/reading.ts` plays a clip to the real API several times, to see how steady the readings are. `node tests/e2e/site.ts` plays the meeting on the public page.

## Limits
- It reads **American Sign Language only**. Other sign languages, such as Kenyan Sign Language, are different languages.
- It is **not an interpreter**. The translation is made by a machine and can be wrong, even saying the opposite.
- Sign-Speak's terms rule out medical emergencies and diagnosis, contact with police, and loan decisions. You must be 13 or over.
- Your camera video goes to Sign-Speak, whose [terms](https://www.sign-speak.com/legal/customer) let them keep it and use it to improve
  their models. Turnlight asks before sending it, and its own server keeps no video, sound or text.
- **One device at a time.** Starting it in a second tab stops the first. But a second computer speaks on its own, and Hold on one doesn't hold the other.
- No Deaf person has tested it yet. That is the first thing to do next, and it may change how the turn is announced.
- An announcement interrupts. People who tried Jod (below) found its notifications useful, but wanted fewer interruptions. So Turnlight announces a turn once, speaks up by itself at
  most twice, and is silent on Hold. If you end a hold in the middle of a turn, it announces you again. The long notice, that this is an AI translation, comes with the first turn, and again with the next one after five minutes, for people who join late.

## Earlier work this builds on
- Mittal et al., [Jod (ASSETS '23)](https://doi.org/10.1145/3597638.3608382), on how hard it is for Deaf and hard of hearing people to get a word in on
  video calls.
- Google Research, [real-time sign language detection (2020)](https://research.google/blog/developing-real-time-automatic-sign-language-detection-for-video-conferencing/):
  an inaudible tone makes a signer the active speaker. It moves the highlight but says nothing.
- Microsoft Teams' [Sign Language Mode](https://support.microsoft.com/en-au/accessibility/teams/use-sign-language-mode-in-microsoft-teams-meetings), which
  can raise a signer to active speaker, inside Teams.
- [SignSync](https://devpost.com/software/sign-sync), a hackathon project that reads signs from a webcam and sends a synthesized voice to a virtual microphone.
- [HearAI](https://devpost.com/software/hearai-1w3u0j), a hackathon project: a Chrome add-on that reads the ASL alphabet from the camera and speaks the words through the computer's
  speakers, for use beside a video call.
- [Zip Speech](https://chromewebstore.google.com/detail/zip-speech/abmneamgapjekkemjihkhokdgpdeejff), an add-on that puts typed speech into Google Meet's microphone.

So a voice in the microphone is not new, and neither is moving the highlight. What we haven't found elsewhere is the turn itself: announcing the signer before any words exist,
holding the floor through the delay, and correcting out loud what was read wrongly.

## Who made it
Ryan Nguitui Kamau, Nairobi. An AI agent (Claude Code) wrote the code and the text under Ryan's direction. A second one (OpenAI Codex) reviewed the code.
Turnlight is not affiliated with Sign-Speak, Google or Microsoft. MIT licence.
