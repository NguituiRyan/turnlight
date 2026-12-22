# Submission form: IRIS 5 Hackathon

Form: https://www.sign-speak.com/hackathon#submit. Closes **Fri 1 Jan 2027, 07:59 Nairobi**; our target is **Wed 30 Dec, 18:00**.
**An entry is final once sent.** Fields take up to 1,000 characters.

`[GAP: ...]` marks what can only be filled from the real API. Nothing marked GAP may be sent as it is.

## 1. Entrant
| Field | Answer |
| - | - |
| Name | Ryan Nguitui Kamau |
| Email | Ryan's own (the coordinator has it; it stays out of this repo) |
| Team name | leave empty |
| Collaborators | none |

## 2. Project name
<!-- field:name -->
Turnlight
<!-- end -->

## 3. Short description
<!-- field:short -->
When you sign in a video meeting, Turnlight speaks through your microphone, so the meeting turns to you. It announces you as soon as you start signing, voices each phrase once IRIS 5 has locked it, and holds your turn until your last word is out.
<!-- end -->

## 4. The problem, and who it is for
<!-- field:problem -->
Video meetings give the floor to whoever makes sound. A Deaf person who signs makes none, so their tile stays dark, nobody notices they have started, and the talk moves on. Translated text alone doesn't fix this: it arrives seconds later, when the talk may have moved on.

This is documented. Mittal et al. (Jod, ASSETS '23, doi.org/10.1145/3597638.3608382) review earlier studies and report that Deaf and hard of hearing people find it hard to interject in video meetings, and that platforms built around audio can't highlight a signer's tile.

Turnlight is for Deaf and hard of hearing people who sign ASL and meet hearing colleagues, classmates or family online without an interpreter in the call. It does not replace an interpreter, and it says so to the user and to the meeting.

It works at the microphone, so the other people install nothing. The signer sees every word before or as it is spoken and can hold it, stop it, fix it or take it back.
<!-- end -->

## 5. Which parts are new
<!-- field:new -->
All of it. The first commit is from 22 December 2026, inside the event.

What is new as an idea: earlier work can move the highlight to a signer. Google Research did it in 2020 with an inaudible tone, and Microsoft Teams has a Sign Language Mode. Turnlight takes the turn out loud. It says who is signing, speaks what was signed, and defends the turn through the translation delay.

What we built:
- a turn engine that decides when to take the floor, what may be said, and when to give the floor back
- controls for the signer: hold, stop, fix, take back, or approve every phrase first
- a Chrome add-on for Google Meet that gives the meeting a microphone Turnlight can speak through
- a practice meeting in the browser, so you can see the difference without a second person
- a mock of the Sign-Speak API, checked against your published contracts

An AI agent (Claude Code) wrote the code and text under my direction.
<!-- end -->

## 6. Working prototype
<!-- field:prototype -->
https://turnlight.rytrix.co.ke/#code=[GAP: access code]

Free, no account, nothing to install. The link carries the access code.
1. Press "Without Turnlight" and watch where the light goes.
2. Press "With Turnlight". Sign-Speak's avatar signs as your camera picture, and IRIS 5 reads it live.
3. Under "Who signs?", choose "Me" to sign yourself. Your camera is asked for first.

Sound helps, but captions show everything that is said.

In a real meeting: "Use it in a real meeting" on the same page has the Chrome add-on for Google Meet and four install steps. The access code goes in its setup panel: [GAP: access code].

Two people can be live at once (the API's default limit). A third waits in line and sees their place.
<!-- end -->

## 7. Demo video
[GAP: YouTube link, 3 minutes or less. Record only once the real API works. Plan: `VIDEO.md`.]

## 8. How Sign-Speak's technology is used
<!-- field:integration -->
IRIS 5 runs live over WebRTC. The product depends on two of its preview features.

- POST /realtime/client_secrets: our server mints a one-use secret; the key stays there.
- /realtime/calls (POST, PATCH, DELETE): the live call. Only the signer's camera is sent.
- Sign Activity Detection: the "signing" event is what takes the floor, before any words exist. "Idle" starts the wait for the last words.
- Continuous recognition: iris.5.glance as the final model, iris.5.glimpse for interim text at 3 a second. Tentative phrases are shown to the signer. Only final phrases are spoken, because they can't change.
- POST /audio/speech: the voice in the meeting, including "Sam is signing".
- POST /feedback: when the signer fixes a phrase, they can choose to send the correction with its segment id.
- POST /sign/generations: the avatar that plays the sample signer.

Without live detection and locked phrases there would be nothing to say until the signer had finished, and by then the turn is gone.
<!-- end -->

## 9. Technical verification
<!-- field:verification -->
Public repository: https://github.com/NguituiRyan/turnlight

- server/signspeak.ts makes every server call to the API. src/core/session.ts is the live WebRTC call.
- runs/ holds saved runs against the real API: every event with its time, what was signed and what was read. [GAP: name the run files]
- In the saved run, the meeting heard the announcement [GAP] seconds after signing was noticed, and the first translated phrase after [GAP] seconds.
- tests/contract.test.ts checks what we send, and our mock, against your published OpenAPI and AsyncAPI files.
- 39 unit and contract tests, plus four browser runs over real WebRTC calls. One loads the add-on and measures what the far end of a call hears.
<!-- end -->

## 10. Repository link (optional)
https://github.com/NguituiRyan/turnlight

## 11. How easy was the API to use? (1 to 5, required)
[GAP: score after working with the real API]

## 12. What worked well
<!-- field:good -->
- The OpenAPI and AsyncAPI files are public. We built and tested a full mock before we had a key.
- Continuous mode's promise is simple: a final phrase never changes. That is exactly what you need to speak for someone.
- Sign Activity Detection with autotrigger removes the button, which matters when your hands are busy.
- The docs publish median times for each model, so we could choose between speed and care early.
[GAP: confirm each line, and add what we saw with the real API]
<!-- end -->

## 13. What to improve
<!-- field:improve -->
- A test key, or an official mock server, would let people build before they have an account.
- In continuous mode a segment's id changes while its text does. An id that stays with the phrase would make "take this one back" easier to build.
[GAP: confirm each line, and add what we saw with the real API]
<!-- end -->

## Before it is sent
- [ ] No GAP left, and every number is from a file in `runs/`
- [ ] The link opens and runs in a private window, at desktop and phone width
- [ ] The add-on was tried in a real Google Meet, or the text says it wasn't
- [ ] The video plays while signed out, is 3 minutes or less, and shows the real API
- [ ] The prototype stays up and in credit until the morning of Wed 6 January (Nairobi)
