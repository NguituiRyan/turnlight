import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sampleLines } from "../src/core/script.ts";

const [first, second] = sampleLines;

describe("what the practice meeting takes from the words it heard", () => {
  it("keeps the date when the words say the posters are there", () => {
    for (const text of [
      first!.text,
      "They arrived this morning, and I have them here.",
      "They came this morning.",
      "They arrived The posters are already here.", // fixed by the signer
      "We don't need to change the date.",
      "Keep the February date.",
    ])
      expect(first!.gotAcross(text), text).toBe(true);
  });

  it("never does when they say the opposite, or nothing useful", () => {
    for (const text of [
      "They arrived this morning, so we need to change the date.",
      "When they arrived in the morning, we had to change the date.",
      "The posters arrived this morning, but we should change the date.",
      "They have not arrived. I don't have them here.",
      "They didn't come this morning.",
      "The posters are not here.",
      "The posters are missing.",
      "We don't need posters.",
      "We can't keep the date.",
      "He arrived this morning.",
      "Thank you for watching!",
      "",
    ])
      expect(first!.gotAcross(text), text).toBe(false);
  });

  it("takes the second line as a request for help, and nothing else", () => {
    for (const text of [second!.text, "I'll bring them tomorrow. Can anybody help me?", "I can't put them up alone, can you help tomorrow?"]) expect(second!.gotAcross(text), text).toBe(true);
    for (const text of ["I don't need help tomorrow.", "I do not want any help.", "We can do it without your help.", "No help, please.", "Nobody has to help.", "I can bring them tomorrow.", "I can bring them tomorrow. I'm free to help you put them up."]) expect(second!.gotAcross(text), text).toBe(false);
  });

  it("is right about every reading saved from the real API", () => {
    const readings = readdirSync("runs")
      .filter((f) => f.includes("T") && f.endsWith(".json"))
      .flatMap((f) => {
        const run = JSON.parse(readFileSync(`runs/${f}`, "utf8")) as { read?: string[]; readings?: { text: string }[] };
        return run.read ?? run.readings!.map((r) => r.text);
      });
    const aboutTheDate = readings.filter((t) => /change the date|move to an open day/i.test(t));
    expect(aboutTheDate.length).toBeGreaterThan(15);
    for (const text of aboutTheDate) expect(first!.gotAcross(text), text).toBe(/(don.?t|not) need/i.test(text));
    // The first wordings signed "Friday". The line says "tomorrow" now, so a reading that names any other day is wrong. So is an offer to help.
    for (const text of readings.filter((t) => /bring them/i.test(t))) expect(second!.gotAcross(text), text).toBe(!/friday|wednesday|help you/i.test(text));
  });
});
