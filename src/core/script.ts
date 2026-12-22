// The practice meeting's story. Recorded voices play the two hearing people; the sample signer has two lines.

export interface SampleLine {
  id: string;
  /** The English given to Sign-Speak's avatar. What IRIS 5 reads back may differ. */
  text: string;
  /** How the mock splits the line. The real API decides its own phrases. */
  mock: { text: string; start: number; end: number }[];
}

export const sampleLines: SampleLine[] = [
  {
    id: "posters",
    text: "Wait, please. The posters arrived this morning. We do not need to move the open day.",
    mock: [
      { text: "Wait, please.", start: 0.3, end: 1.4 },
      { text: "The posters arrived this morning.", start: 1.4, end: 3.8 },
      { text: "We do not need to move the open day.", start: 3.8, end: 6.6 },
    ],
  },
  {
    id: "friday",
    text: "I can bring them on Friday. Who is free to help me put them up?",
    mock: [
      { text: "I can bring them on Friday.", start: 0.3, end: 2.4 },
      { text: "Who is free to help me put them up?", start: 2.4, end: 5.0 },
    ],
  },
];

export interface MeetingLine {
  id: string;
  who: "Ben" | "Chloe";
  text: string;
}

/** What Ben and Chloe say if nobody stops them. */
export const talk: MeetingLine[] = [
  { id: "ben-1", who: "Ben", text: "So, the open day. The print shop is two weeks behind, and we still have no posters." },
  { id: "chloe-1", who: "Chloe", text: "Right. Without posters nobody will know about it." },
  { id: "ben-2", who: "Ben", text: "Then I think we move it to March. It's a pain, but I don't see another way." },
  { id: "chloe-2", who: "Chloe", text: "March is busy for everyone, but okay. If there's nothing else, let's move it." },
  { id: "ben-3", who: "Ben", text: "Nobody has said anything, so that's decided. I'll tell everyone tonight." },
];

/** What they say after the signer's turns. */
export const replies: MeetingLine[] = [
  { id: "chloe-r1", who: "Chloe", text: "Oh, that changes things. So we keep the February date." },
  { id: "ben-r2", who: "Ben", text: "I'm free on Friday. I'll help you put them up." },
  { id: "chloe-r3", who: "Chloe", text: "Thanks. Go on, we're listening." },
];

export function cueText(cue: "claim-first" | "claim" | "still" | "correction", name: string): string {
  switch (cue) {
    case "claim-first":
      return `${name} is signing. You will hear an A I translation. It can make mistakes.`;
    case "claim":
      return `${name} is signing.`;
    case "still":
      return `One moment, please. ${name} hasn't finished.`;
    case "correction":
      return "Correction. Please ignore that last part.";
  }
}
