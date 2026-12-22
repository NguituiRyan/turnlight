# IRIS 5 Hackathon: facts

Read on Tue 22 Dec 2026 from the organiser's own pages: [hackathon](https://www.sign-speak.com/hackathon),
[Official Rules](https://www.sign-speak.com/hackathon/rules), [API docs](https://docs.sign-speak.com/),
[Terms](https://www.sign-speak.com/legal/customer).

## Dates (Nairobi = ET + 8 h)
| What | ET | Nairobi |
| - | - | - |
| API access opened | Wed 16 Dec, 08:00 | Wed 16 Dec, 16:00 |
| Registration and submissions close | Thu 31 Dec, 23:59 | **Fri 1 Jan, 07:59** |
| Our own target | | **Wed 30 Dec, 18:00** |
| Judging; the prototype must stay up and free | 1 to 5 Jan | to the morning of Wed 6 Jan |
| Possible winners emailed | on or about 5 Jan | **forms due back within 1 business day** |
| Winners announced at CES | on or about 6 Jan | |

## Can Ryan enter?
- 18 or over: yes (21). Solo is allowed. Kenya is not excluded (excluded: Brazil, Crimea, Cuba, Iran, North Korea, Russia).
- One entry per person. **An entry is final once sent; it can't be edited.** Only a broken link may be fixed later.
- Prizes: $5,000 / $1,500 / $1,000 cash, by wire or another method, within 60 days of the finished forms. The winner pays tax and
  bank fees and fills in a W-8BEN. Attending CES is not needed.
- Entrants keep ownership. Sign-Speak gets a 3-year licence to show the project's name, idea, description and screenshots
  (not source code, not faces).

## Judging
| Weight | Criterion | What they look for |
| - | - | - |
| 30% | Impact on the Deaf community | A real need of Deaf and hard of hearing people (also the first tie-break) |
| 25% | Technical implementation | It works when judges try it; the API is integrated soundly |
| 20% | Innovation and creativity | An original idea or a fresh use of sign language AI |
| 15% | Accessibility and user experience | Usable and accessible for the people it is for |
| 10% | Demonstration and presentation | The video shows it working and makes the problem clear |

## What must be sent (web form at sign-speak.com/hackathon#submit)
Name, email, team name (optional), collaborators (optional), project name, short description (a sentence or two), then:
- problem and who it is for (1,000 characters)
- which parts are new (1,000)
- working prototype: live link, test build or install steps, free through 5 Jan, must use the Sign-Speak API
- demo video: 3 minutes or less, public or unlisted, YouTube or Vimeo, no third-party copyrighted material, English or ASL
- how Sign-Speak's technology is integrated: endpoints, and where IRIS 5 fits (1,000)
- technical verification: one form of proof, for example a public repository (1,000)
- repository link (optional), API ease score 1 to 5 (required), what worked well, what to improve

## What must be built during the event
- The project is new, or is old work with new functionality built on the Sign-Speak API between 16 and 31 Dec. Judges score only the new parts.
  Ours is all new: the first commit is 22 Dec 2026.
- It must be a working prototype that makes meaningful use of the Sign-Speak API. IRIS 5 is encouraged.
- Any ASL video used needs the consent of the people in it.
- Not allowed: training a competing model on the output, probing their systems, getting round limits, sharing credentials.

## AI use
The rules have no AI clause; they ask that the project is "the entrant's own work". We say plainly that an AI agent (Claude Code) built it and wrote its text.

## Limits from the API terms that shape the idea
- Clause 5.1: not for health diagnosis, medical emergencies, lending decisions, or contact with police. So no clinic, 911 or police idea.
- Clause 7.1: Sign-Speak gets a perpetual licence to content sent through the service, including to train its models.
  Users must be told **before** their camera is sent.
- Clause 5.1 also says "personal, non-commercial" and restricts offering the service to others. Rules section 14 says the
  Hackathon rules win for the Hackathon. Anything after it needs a paid plan and a fresh read of the terms.
- Users must be 13 or over.

## The API, in the parts we use
Base `https://api.sign-speak.com/v1`, `Authorization: Bearer s8k_sk_...`. The contracts are public at `/openapi.json` and `/asyncapi.json`.
- **Live recognition:** the server mints a one-use client secret (`POST /realtime/client_secrets`); the browser posts a WebRTC offer to
  `POST /realtime/calls`; events arrive on the data channel `sign-speak-events`.
- **Continuous mode** (`Sign-Speak-Beta: slr-continuous`): phrases go tentative, finalizing, final. A final phrase never changes.
  Published median time to lock: glance 3.3 s, view 5.4 s, gaze 6.4 s. glimpse can't be the final model.
- **Sign Activity Detection** (`Sign-Speak-Beta: sign-activity-detection`): `signing` / `idle` events, filtered by gaze.
  Billed per connected minute on top of recognition.
- **Speech:** `POST /audio/speech` returns MP3. English only, two voices.
- **Avatar video:** `POST /sign/generations` (slg models), background job, MP4.
- **Feedback:** `POST /feedback` with `segment_id`, rating, correction.
- Default limits: 600 requests a minute, **2 live sessions per account**, 20 waiting. 2 judges at once is the ceiling unless it is raised.
- Credits: $100, once, on first login with the registered email. The release notes say IRIS models cost clients nothing extra in December 2026.
  Prices per second are not on the public pages; read them in the portal.
- **Language: American Sign Language.** The docs name `ase` (ASL) as the example tag, and also mention `bfi` (British) in a schema comment;
  `GET /languages` needs a key. **Kenyan Sign Language is a different language and is not listed. We never claim it.**
