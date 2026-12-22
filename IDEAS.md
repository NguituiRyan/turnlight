# Three options, scored against the judging weights

Scores are my own estimate, 1 to 10.

**A. Turnlight: the meeting turns to you when you sign.** Meeting apps give the floor to whoever makes sound. When a Deaf person
signs, Turnlight speaks through their meeting microphone within moments ("Sam is signing"), so their tile lights up and people stop.
It then voices each phrase as IRIS 5 locks it, holds the turn through the translation delay, and lets the signer pull a phrase back.

**B. Sign to type.** A browser add-on that puts a camera button on every text box, with an avatar signing the English back before it is sent.

**C. Search inside signed video.** Index ASL videos and jump to the moment something was signed.

| Criterion | Weight | A | B | C |
| - | - | - | - | - |
| Impact on the Deaf community | 30% | 9 | 7 | 7 |
| Technical implementation | 25% | 8 | 8 | 7 |
| Innovation | 20% | 9 | 6 | 7 |
| Accessibility and UX | 15% | 8 | 8 | 7 |
| Demo | 10% | 9 | 7 | 6 |
| **Total** | | **8.6** | **7.2** | **6.9** |

## Why A
- **The need is documented, not guessed.** Mittal et al., [Jod, ASSETS '23](https://doi.org/10.1145/3597638.3608382), review earlier studies and
  report that Deaf and hard of hearing people find it hard to interject in video meetings, and that audio-centric platforms can't highlight a signer's tile.
- **It can't be done without this API.** It needs live detection that signing started, phrases that lock while the person is still signing,
  and speech. Those are two preview features of IRIS 5 plus `/audio/speech`.
- **The demo explains itself.** The same meeting twice: first the signer is ignored, then the meeting turns to them.
- B is useful but close to SignCaption and likely to be a common entry. C needs a library of signed video with each signer's consent, which we don't have.

## Prior art, said openly
- Google Research showed in 2020 that an inaudible tone can make a signer the active speaker
  ([blog](https://research.google/blog/developing-real-time-automatic-sign-language-detection-for-video-conferencing/)). It moved the highlight; it didn't say anything.
- Microsoft Teams' [Sign Language Mode](https://support.microsoft.com/en-au/accessibility/teams/use-sign-language-mode-in-microsoft-teams-meetings)
  can raise a signer to active speaker, in Teams only.
- New here: one add-on that works at the microphone, so the meeting app needs no change; it says what was signed; it holds the turn
  through the delay; and the signer controls what is said in their name.

## Risks
1. **No signer on hand.** Ryan doesn't have a confirmed ASL signer. The film and the judges' sample use Sign-Speak's own avatar as the camera feed, labelled as such.
   Whether Sign Activity Detection fires on an avatar is unknown until the key works. Fallback: `slr.start` / `slr.stop` by button.
2. **Wrong words in someone's name.** Hence the delay before a phrase is spoken, "ask me first" mode, and a spoken correction.
3. **Not an interpreter.** Say so in the product.
