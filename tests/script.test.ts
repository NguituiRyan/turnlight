import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sampleLines } from "../src/core/script.ts";

const [first, second] = sampleLines;

describe("what the practice meeting takes from the words it heard", () => {
  it("keeps the date only when the words say so", () => {
    for (const text of ["They arrived this morning, so we don't need to change the date.", "We do not need to change it.", "They arrived The posters are already here.", "Keep the February date."])
      expect(first!.gotAcross(text), text).toBe(true);
    for (const text of [
      "They arrived this morning, so we need to change the date.",
      "They arrived this morning. and we had to change the date.",
      "The posters arrived this morning. We need to move to an open day.",
      "The posters arrived this morning, but we should change the date.",
      "The posters are here. We can't keep the date.",
      "They arrived this morning.",
      "",
    ])
      expect(first!.gotAcross(text), text).toBe(false);
  });

  it("agrees with every reading saved from the real API", () => {
    const readings = readdirSync("runs")
      .filter((f) => f.includes("T") && f.endsWith(".json"))
      .flatMap((f) => {
        const run = JSON.parse(readFileSync(`runs/${f}`, "utf8")) as { read?: string[]; readings?: { text: string }[] };
        return run.read ?? run.readings!.map((r) => r.text);
      });
    const aboutTheDate = readings.filter((t) => /change the date|move to an open day/i.test(t));
    const wrong = aboutTheDate.filter((t) => !first!.gotAcross(t));
    expect(aboutTheDate.length).toBeGreaterThanOrEqual(16);
    expect(wrong).toHaveLength(3); // the only three with the opposite meaning
    for (const text of readings.filter((t) => /bring them/i.test(t))) expect(second!.gotAcross(text), text).toBe(true);
  });
});
