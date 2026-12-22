# Turnlight

**When you sign, the meeting turns to you.**

Meeting apps give the floor to whoever makes sound. If you sign, your tile stays dark and people talk over you.
Turnlight watches your camera with Sign-Speak's IRIS 5. When you start signing American Sign Language, it speaks through your
own meeting microphone: "Sam is signing." That sound makes you the active speaker. Then it voices what you signed, phrase by
phrase, and holds your turn until the last phrase is out.

Built for the [IRIS 5 Hackathon by Sign-Speak](https://www.sign-speak.com/hackathon), December 2026.

> **Where it stands (22 Dec 2026).** Everything runs end to end against a mock of the Sign-Speak API. It has not yet run against
> the real API, because the key is still to come. No real signing has been read so far, and nothing here claims otherwise.

## Two ways to use it
- **A practice meeting** in the browser. Two recorded voices are about to decide something wrong, and you know the answer. Run it
  without Turnlight, then with it. A sample signer can play your part, or you can use your own camera.
- **A Chrome add-on for Google Meet.** Meet asks the browser for a microphone and gets one Turnlight can speak through. The other
  people install nothing.

## What happens in a turn
| Moment | What Turnlight does | What it uses |
| - | - | - |
| You start signing | Says "Sam is signing" after a quarter of a second of signing, so a stray movement doesn't interrupt anyone | Sign Activity Detection, `/audio/speech` |
| You keep signing | Speaks each phrase once IRIS 5 has locked it, after a 1.2 second pause in which you can stop it | Continuous recognition |
| Your hands stop | Holds the turn while the last words are read. If someone talks over you for 1.5 seconds, it asks them to wait, at most twice a turn | `slr.transcript.done` |
| Everything is said | Plays two soft notes. The floor is open | |

**You decide what is said in your name.** You can hold the voice, stop a phrase, fix its words, or take back one the meeting already
heard; Turnlight then corrects it out loud. In "Ask me first" mode nothing is said without your yes. You see every word it says.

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

**On a public host:** a real key is only used if `ACCESS_CODE` is set too, so strangers can't spend the credit. Give that key its own credit
limit in the Sign-Speak portal: it is the hard cap on everything the code can spend. `DAILY_CREDITS` also stops new sessions for the day.

## How it is built
```
your camera ──WebRTC──> Sign-Speak (IRIS 5) ──events──> turn engine ──> voice ──> your meeting microphone
                              ^                                           │
        one-use client secret │                                           │ text
                       Turnlight's server <───────────────────────────────┘   (/audio/speech, /feedback)
```
- `src/core/turn.ts` decides when to take the floor, what to say and when to give it back. It is plain logic with no camera or clock, so
  every rule has a test.
- `src/core/session.ts` is the live call: `POST /realtime/calls`, trickled ICE, hang-up, and the `sign-speak-events` channel.
- `server/` keeps the key. The browser only gets a one-use client secret and a pass that expires.
- `src/core/panel.ts` is the signer's panel. The page and the add-on share it.
- `extension/microphone.ts` gives the meeting its microphone. `extension/content.ts` runs the rest beside it.
- `src/core/recording.ts` plays a saved run when there is no credit left. The page then says so, and gives the date of the run.
- `mock/server.ts` stands in for the API.

**Recognition settings:** `iris.5.glance` final, `iris.5.glimpse` interim at 3 a second, 30 frames a second, continuous, with Sign Activity
Detection starting and stopping it. "More careful" swaps in `iris.5.view`.

## What is real and what is not
| Part | State |
| - | - |
| Turn engine, panel, page, add-on, server | Real |
| The WebRTC call in the tests | Real, but its other end is the mock |
| Reading of signing in Test mode | **Scripted.** The mock never looks at the video |
| Turnlight's voice in Test mode | Lines recorded with Kokoro, a local voice. With a key it is Sign-Speak's `/audio/speech` |
| Ben and Chloe | Recorded with Kokoro. They stop talking once your tile has been lit for 0.6 seconds: that is scripted |
| The active-speaker light | Real rule on the real sound levels, written for the practice meeting. Real apps have their own rules |
| The sample signer | Will be Sign-Speak's own avatar, not a person. It can show the whole path working, but not how well real people are read. Until those clips exist, a card says "Placeholder signer" |
| "Watch a saved run" | Not there yet. It will play events saved from the real API. The one in `tests/fixtures/` came from the mock and says so |
| Google Meet | Not tested yet. The add-on is tested on a stand-in page with a real call between two ends |

## Tests
```
npm run contract    # once: downloads Sign-Speak's public OpenAPI and AsyncAPI files
npm test            # 46 tests: turn engine, server, and both sides against those contracts
npm run test:e2e    # five browser runs, about four minutes; needs a Chromium from Playwright, or CHROMIUM_PATH
npm run check:live  # with a real key: plays the practice meeting and saves every event in runs/
```
The browser runs check, among other things, that the signer never gets the light without Turnlight and does with it; that in "Ask me
first" the meeting hears exactly the approved phrases; that a phrase nobody heard is never shown as said; and that with the add-on on, the far end of the call hears Turnlight and
not the signer's own microphone.

## Limits
- It reads **American Sign Language only**. Other sign languages, such as Kenyan Sign Language, are different languages.
- It is **not an interpreter**. The translation is made by a machine and can be wrong.
- Sign-Speak's terms rule out medical emergencies and diagnosis, contact with police, and loan decisions. You must be 13 or over.
- Your camera video goes to Sign-Speak, whose [terms](https://www.sign-speak.com/legal/customer) let them keep it and use it to improve
  their models. Turnlight asks before sending it, and its own server keeps no video, sound or text.
- No Deaf person has tested it yet.

## Earlier work this builds on
- Mittal et al., [Jod (ASSETS '23)](https://doi.org/10.1145/3597638.3608382), on how hard it is for Deaf and hard of hearing people to get a word in on
  video calls.
- Google Research, [real-time sign language detection (2020)](https://research.google/blog/developing-real-time-automatic-sign-language-detection-for-video-conferencing/):
  an inaudible tone makes a signer the active speaker. It moves the highlight but says nothing.
- Microsoft Teams' [Sign Language Mode](https://support.microsoft.com/en-au/accessibility/teams/use-sign-language-mode-in-microsoft-teams-meetings), which
  can raise a signer to active speaker, inside Teams.

Turnlight works at the microphone, says what was signed, holds the turn through the delay, and leaves the signer in charge of the words.

## Who made it
Ryan Nguitui Kamau, Nairobi. An AI agent (Claude Code) wrote the code and the text under Ryan's direction.
Turnlight is not affiliated with Sign-Speak, Google or Microsoft. MIT licence.
