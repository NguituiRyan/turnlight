// How a live reading of the sample lines is scored. Written down before the count it is for: runs/PLAN-2026-12-23.md.
import { sampleLines } from "../../src/core/script.ts";

export type Score = "both sentences" | "only the point" | "lost";

/** What each line must still say, on top of the check that the practice meeting uses itself. */
const EVERYTHING: Record<string, RegExp[]> = {
  posters: [/\b(arrived?|came)\b/i, /\bmorning\b/i, /\b(have|had|got|brought) (them|the posters|posters)\b.*\bhere\b/i],
  tomorrow: [/\b(bring|take) (them|the posters|posters)\b.*\btomorrow\b/i, /\bhelp\b/i],
};

export function score(line: string, text: string): Score {
  const sample = sampleLines.find((l) => l.id === line);
  const parts = EVERYTHING[line];
  if (!sample || !parts) throw new Error(`No sample line is called ${line}.`);
  if (!sample.gotAcross(text)) return "lost";
  return parts.every((part) => part.test(text)) ? "both sentences" : "only the point";
}
