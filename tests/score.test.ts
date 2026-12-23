import { expect, it } from "vitest";
import { sampleLines } from "../src/core/script.ts";
import { score } from "./e2e/score.ts";

it("scores a reading of a sample line the way runs/PLAN-2026-12-23.md says", () => {
  for (const line of sampleLines) expect(score(line.id, line.text)).toBe("both sentences");
  // The four live readings we had before the plan was written.
  expect(score("posters", "They arrived this morning and I had them here.")).toBe("both sentences");
  expect(score("posters", "They arrived this morning.")).toBe("only the point");
  expect(score("posters", "They arrived this morning and we were here.")).toBe("only the point");
  expect(score("posters", "This morning I ate here.")).toBe("lost");
  // The opposite, a wrong day, and nothing at all.
  expect(score("posters", "They arrived this morning. I don't have them here.")).toBe("lost");
  expect(score("posters", "")).toBe("lost");
  expect(score("tomorrow", "Who is free to help me put them up?")).toBe("only the point");
  expect(score("tomorrow", "I can bring them on Friday. Who is free to help me?")).toBe("lost");
  // Found in the count itself: it was scored as right there, and turns the request around.
  expect(score("tomorrow", "I can bring them tomorrow. I'm free to help you put them up.")).toBe("lost");
});
