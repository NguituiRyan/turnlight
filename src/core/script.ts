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

/** Readings that say the opposite of the point: the posters aren't here, or the date has to move. */
const OPPOSITE = /(?<!n.t |not |no )\b(need|have|had|ought) to (change|move)|\b(must|should) (change|move)|(n.t|not|never)( \w+)? (arrived?|come|came|here|have|stay|keep)\b|\b(missing|lost|delayed|cancell?ed)\b/i;
/** "I don't need help" has the word in it, and isn't a request. "I can't do it alone, can you help?" is one. */
const NO_HELP = /(\bno|\bwithout|n.t|\bnot|\bnever|\bnobody)( (really|even))?( (need|needs|want|wants|have to|has to))?( (any|your|more|to))* help\b/i;

/** "I'm free to help you" turns the request around. IRIS 5 read it that way once in 30 live readings (runs/, 23 December). */
const OFFER = /\bhelp you\b|\bI(.m| am) free to help\b/i;

// Chosen after trying nineteen wordings with the real API (runs/). It read "posters" wrongly, and it sometimes lost a
// "not", which turned the sentence around. So the first line carries its point without one.
export const sampleLines: SampleLine[] = [
  {
    id: "posters",
    text: "They arrived this morning. I have them here.",
    timed: [
      { text: "They arrived this morning.", start: 0.2, end: 1.88 },
      { text: "I have them here.", start: 2.23, end: 3.91 },
    ],
    // Signers can fix a phrase in their own words, so any way of saying it counts. The opposite never does.
    gotAcross: (heard) =>
      !OPPOSITE.test(heard) && /\b(they|posters?)\b.*\b(arrived?|came|are here)\b|\bhave (them|the posters)\b|(don.?t|do not|no) need to (change|move)|\bkeep\b.*(february|date)|posters? (are|have) (already )?(here|arrived|come|ready)\b/i.test(heard),
    mock: [
      { text: "They arrived", start: 0.3, end: 1.4 },
      { text: "this morning.", start: 1.4, end: 2.6 },
      { text: "I have them here.", start: 2.6, end: 4.2 },
    ],
  },
  {
    id: "tomorrow",
    text: "I can bring them tomorrow. Who is free to help me put them up?",
    timed: [
      { text: "I can bring them tomorrow.", start: 0.2, end: 2.3 },
      { text: "Who is free to help me put them up?", start: 2.65, end: 6.43 },
    ],
    gotAcross: (heard) => /\bhelp\b/i.test(heard) && !NO_HELP.test(heard) && !OFFER.test(heard) && !/\b(\w+sday|monday|friday|saturday|sunday|today|yesterday)s?\b/i.test(heard),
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
