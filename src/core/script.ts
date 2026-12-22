// The practice meeting's story. Recorded voices play the two hearing people; the sample signer has two lines.

export interface SampleLine {
  id: string;
  /** The English given to Sign-Speak's avatar. What IRIS 5 reads back may differ. */
  text: string;
  /** The same text with times in seconds, so the avatar signs at a person's pace. */
  timed?: { text: string; start: number; end: number }[];
  /** Whether the words the meeting heard still carry the point. A wrong reading must never look like a success. */
  gotAcross: (heard: string) => boolean;
  /** How the mock splits the line. The real API decides its own phrases. */
  mock: { text: string; start: number; end: number }[];
}

const CHANGE_IT = /(?<!n.t |not |no )\b(need|have|had|ought) to (change|move)|\b(must|should) (change|move)|\b(can.?t|cannot|can not) (stay|keep)/i;

// Chosen after trying sixteen wordings with the real API (runs/): it read "posters" and longer negatives wrongly.
export const sampleLines: SampleLine[] = [
  {
    id: "posters",
    text: "They arrived this morning. We don't need to change the date.",
    timed: [
      { text: "They arrived this morning.", start: 0.2, end: 1.88 },
      { text: "We don't need to change the date.", start: 2.23, end: 5.17 },
    ],
    // Signers can fix a phrase in their own words, so any way of saying it counts. A sentence that says to change the date never does.
    gotAcross: (heard) => !CHANGE_IT.test(heard) && /(don.?t|do not|no) need|\b(stays?|still|keep)\b.*(february|date)|posters? (are|is|came|arrived|have)/i.test(heard),
    mock: [
      { text: "They arrived", start: 0.3, end: 1.4 },
      { text: "this morning.", start: 1.4, end: 2.9 },
      { text: "We don't need to change the date.", start: 2.9, end: 5.7 },
    ],
  },
  {
    id: "tomorrow",
    text: "I can bring them tomorrow. Who is free to help me put them up?",
    timed: [
      { text: "I can bring them tomorrow.", start: 0.2, end: 2.3 },
      { text: "Who is free to help me put them up?", start: 2.65, end: 6.43 },
    ],
    gotAcross: (heard) => /\bhelp\b/i.test(heard),
    mock: [
      { text: "I can bring them tomorrow.", start: 0.3, end: 2.4 },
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
  { id: "ben-r2", who: "Ben", text: "I'm free. I'll help you put them up." },
  { id: "chloe-r3", who: "Chloe", text: "Thanks. Go on, we're listening." },
  { id: "chloe-r4", who: "Chloe", text: "Sorry, I didn't follow that. Could you tell us again?" },
];

export function cueText(cue: "claim-first" | "claim" | "still" | "correction", name: string): string {
  switch (cue) {
    case "claim-first":
      return `${name} is signing. You will hear an AI translation. It can make mistakes.`;
    case "claim":
      return `${name} is signing.`;
    case "still":
      return `One moment, please. ${name} hasn't finished.`;
    case "correction":
      return "Correction. Please ignore that last part.";
  }
}
