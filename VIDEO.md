# Video plan

**Length:** about 2:20, never over 3:00. 1920 x 1080, 30 frames a second. **Record it only once the real API works.** Every reading on screen comes from
the real API, in one take per scene, with no speeding up.

**Narrator:** local Kokoro, voice `af_heart`. **Inside the meeting:** Ben and Chloe are recorded Kokoro voices (`am_michael`, `bf_emma`), and Turnlight's voice
is Sign-Speak's own `/audio/speech`. No music. **Captions:** burned in for every spoken word, with the speaker's name, because the people
this is for must be able to follow the film without sound. Also upload them as a caption file.

**Labels that stay on screen:** "Sample signer: Sign-Speak's avatar" whenever the avatar signs, "Ben and Chloe: recorded voices" in scenes 1 and 3, and
"Stand-in meeting page" in scene 6 unless it was filmed in Google Meet.

| # | Time | Picture | Narration (`af_heart`) |
| - | - | - | - |
| 1 | 0:00 to 0:22 | Straight into the practice meeting, "Without Turnlight". Ben and Chloe decide to move the open day. The signer signs. The light stays on Ben and Chloe | None for the first 14 seconds: the meeting plays. Then: "Sam just gave them the answer, in American Sign Language. The meeting never noticed." |
| 2 | 0:22 to 0:38 | Freeze on the dark tile. Only the frame around Ben glows. The page title appears: "When you sign, the meeting turns to you." | "Meeting apps give the floor to whoever makes sound. Signing makes none. This is Turnlight. When you sign, the meeting turns to you." |
| 3 | 0:38 to 1:14 | The same meeting, "With Turnlight", tiles and panel side by side. Signing starts, "Sam is signing", the light jumps to Sam, Ben stops. The phrases are spoken one by one. Chloe: "So we keep the February date." | None. The meeting plays in full, with captions. |
| 4 | 1:14 to 1:42 | The same run, slower on the panel: "You have the floor", a phrase going from "Still reading" to "About to be said" to "Said", then "Still your turn" | "The first sound comes before any words are read. IRIS 5 notices that signing has started, and that is enough to take the floor. Then it locks each phrase while Sam is still signing. Turnlight only speaks a phrase that can no longer change. When Sam's hands stop, it holds the turn until the last words are out." |
| 5 | 1:42 to 2:02 | "Ask me first". A finger presses Say it, then Don't say it. Then Fix: new words, "Say this instead" | "It speaks in your name, so you stay in charge. Stop a phrase. Fix it. Take it back. Or let nothing out without your yes." |
| 6 | 2:02 to 2:18 | The add-on in a real Google Meet: two windows, the far side's tile lights up | "The Chrome add-on does the same in Google Meet. It works at your microphone, so nobody else installs a thing." |
| 7 | 2:18 to 2:28 | The page. The limits in plain text: "Reads ASL only. Makes mistakes. Not an interpreter." Then the address and "Built with IRIS 5 by Sign-Speak. Made with an AI agent, Claude Code." | "It reads A.S.L. only, it makes mistakes, and it does not replace an interpreter. It gets you your turn. Try it now." |

## If the real API behaves differently
- **It doesn't notice the avatar:** film scenes 3 and 4 with the "With a button" setting, and change scene 4's second sentence to "Sam presses one button to start."
- **It misreads a phrase:** keep it. Use that take for scene 5, where the signer fixes it. A film with no mistakes would not be believed.
- **A real signer agrees to be filmed:** they replace the avatar in scenes 1, 3 and 4, with written consent, and their name or "ASL signer" on screen as they prefer.
- **Google Meet isn't tested:** film the stand-in page, label it, and say "is built for Google Meet" in place of "does the same in Google Meet".

## Checks before upload
- [ ] Every number on screen or in the narration is from a file in `runs/`
- [ ] No frame shows "Test mode" or "Placeholder signer"
- [ ] No key, email address or access code is visible
- [ ] It makes sense with the sound off
- [ ] YouTube, unlisted or public, plays while signed out
