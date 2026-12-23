import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { disagree, partOf } from "../src/core/doubt.ts";
import { TurnEngine, type Effect, type TurnOptions } from "../src/core/turn.ts";
import type { Segment, SegmentStatus, ServerEvent } from "../src/core/types.ts";

const seg = (id: string, text: string, start: number, status?: SegmentStatus): Segment => ({ id, text, start, end: start + 1, ...(status ? { status } : {}) });
const delta = (segments: Segment[], item = "item_1"): ServerEvent => ({ event_id: "e", type: "slr.transcript.delta", item_id: item, text: "", segments });
const done = (segments: Segment[], item = "item_1"): ServerEvent => ({ event_id: "e", type: "slr.transcript.done", item_id: item, text: "", segments });
const activity = (state: "signing" | "idle"): ServerEvent => ({ event_id: "e", type: "sign_activity_detection.activity", state });

/** Runs the engine on a fake clock. Each spoken line takes one second. */
class Rig {
  now = 0;
  log: string[] = [];
  engine: TurnEngine;
  private endsAt: { key: string; at: number } | null = null;
  constructor(options: Partial<TurnOptions> = {}) {
    this.engine = new TurnEngine(options);
  }
  take(effects: Effect[]): void {
    for (const e of effects) {
      if (e.do === "cue") this.log.push(`cue:${e.cue}`);
      else if (e.do === "speak" || e.do === "take-back") this.log.push(`${e.do}:${e.text}`);
      else if (e.do === "release") this.log.push(e.quiet ? "release quietly" : "release");
      else if (e.do !== "stop" || this.stops(e.key)) this.log.push(e.do); // a stop only matters if something sounds
      if (e.do === "cue" && e.cue === "claim-first") this.engine.disclosed = true;
      if (e.do === "speak") {
        this.endsAt = { key: e.key, at: this.now + 1000 };
        this.engine.started(e.key);
      }
      if (e.do === "stop" && this.stops(e.key)) this.endsAt = null;
    }
  }
  private stops(key: string | null): boolean {
    return this.endsAt !== null && (key === null || key === this.endsAt.key);
  }
  send(event: ServerEvent): void {
    this.take(this.engine.onEvent(event, this.now));
  }
  wait(ms: number): void {
    for (let t = 0; t < ms; t += 100) {
      this.now += 100;
      if (this.endsAt && this.now >= this.endsAt.at) {
        this.engine.spoken(this.endsAt.key, this.now);
        this.endsAt = null;
      }
      this.take(this.engine.tick(this.now));
    }
  }
  key(text: string): string {
    const all = [...(this.engine.turn?.phrases ?? []), ...this.engine.history.flatMap((t) => t.phrases)];
    return all.find((p) => p.text === text)!.key;
  }
}

describe("time to read a phrase before it is said", () => {
  it("grows with the length of the phrase", () => {
    const r = new Rig({ graceMs: 1200, perWordMs: 250 });
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "Yes.", 0, "final")]));
    r.wait(1400);
    expect(r.log.at(-1)).toBe("cue:claim-first");
    r.wait(200);
    expect(r.log.at(-1)).toBe("speak:Yes.");
    r.wait(3000);
    r.send(delta([seg("a", "Yes.", 0, "final"), seg("b", "They arrived this morning and I had them here.", 1, "final")]));
    r.wait(3300);
    expect(r.log.at(-1)).toBe("speak:Yes.");
    r.wait(300);
    expect(r.log.at(-1)).toBe("speak:They arrived this morning and I had them here.");
  });
});

describe("hands left in the air", () => {
  it("ends the turn when nothing new is read, and starts again on new signing", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "All done.", 0, "final")]));
    for (let i = 0; i < 40; i++) {
      r.wait(300);
      if (!r.log.includes("finish")) r.send(delta([seg("a", "All done.", 0, "final")]));
    }
    expect(r.log.filter((l) => l === "finish")).toHaveLength(1);
    expect(r.engine.stalled).toBe(true);
    r.send(done([seg("a", "All done.", 0, "final")]));
    r.wait(4000);
    expect(r.log.filter((l) => l.startsWith("speak:"))).toEqual(["speak:All done."]);
    expect(r.engine.phase).toBe("idle");
    r.send(activity("idle"));
    r.send(activity("signing"));
    r.wait(500);
    expect([r.engine.phase, r.engine.stalled]).toEqual(["signing", false]);
  });
  it("ends the turn that got stuck in a real run", () => {
    const run = JSON.parse(readFileSync("runs/2026-12-22T08-13-22-hands-free-stuck.json", "utf8")) as { events: { at: number; event: ServerEvent }[] };
    const from = run.events[0]!.at;
    const r = new Rig();
    let last = 0;
    for (const { at, event } of run.events) {
      r.wait(at - from - r.now);
      if (r.log.includes("finish")) break; // from here on the API would have been told to stop
      r.send(event);
      last = r.now;
    }
    expect((run.events.at(-1)!.at - from) / 1000).toBeGreaterThan(75); // it went on until the test gave up
    expect(last / 1000).toBeLessThan(28);
    r.wait(12_000);
    expect(r.engine.phase).toBe("idle");
    expect(r.log.filter((l) => l.startsWith("speak:"))).toHaveLength(1);
    expect(r.log.at(-1)).toBe("release");
  });
  it("does not cut in while text is still changing, or when the signer uses the button", () => {
    const r = new Rig();
    r.send(activity("signing"));
    for (let i = 0; i < 10; i++) {
      r.wait(2000);
      r.send(delta([seg("a", `Part ${i}`, 0, "tentative")]));
    }
    expect(r.log).not.toContain("finish");
    const manual = new Rig();
    manual.send({ type: "slr.started", event_id: "e", client_event_id: null });
    manual.wait(20_000);
    expect(manual.log).not.toContain("finish");
  });
});

describe("when the voice fails", () => {
  const halfFailed = () => {
    const engine = new TurnEngine();
    engine.onEvent(activity("signing"), 0);
    engine.tick(500);
    engine.onEvent(delta([seg("a", "Do not", 0, "final"), seg("b", "share my address.", 1, "final")]), 600);
    expect(engine.tick(2000)).toEqual([{ do: "speak", key: "item_1:a", text: "Do not" }]);
    engine.spoken("item_1:a", 2500, false);
    return engine;
  };

  it("never shows a phrase as said when nothing was heard, and never says the rest without it", () => {
    const engine = halfFailed();
    const first = engine.turn!.phrases[0]!;
    expect([first.voice, first.heard]).toEqual(["failed", false]);
    expect(engine.asking).toBe(first);
    expect(engine.tick(5000)).toEqual([]); // "share my address" would be another sentence
    engine.approve("item_1:a", 5100);
    expect(engine.tick(5200)).toEqual([{ do: "speak", key: "item_1:a", text: "Do not" }]);
    engine.started("item_1:a");
    engine.spoken("item_1:a", 6000);
    expect(engine.tick(6100)).toEqual([{ do: "speak", key: "item_1:b", text: "share my address." }]);
  });

  it("gives a fresh moment to stop the rest when the part before it is dropped", () => {
    const engine = halfFailed();
    expect(engine.pull("item_1:a", 5000)).toEqual([]);
    expect(engine.tick(6100)).toEqual([]);
    expect(engine.tick(6300)).toEqual([{ do: "speak", key: "item_1:b", text: "share my address." }]);
  });
});

describe("taking the floor", () => {
  it("announces the signer a quarter of a second after signing starts, before any text exists", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(200);
    expect(r.log).toEqual([]);
    r.wait(100);
    expect(r.log).toEqual(["cue:claim-first"]);
  });

  it("ignores a movement shorter than the claim time", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(100);
    r.send(activity("idle"));
    r.wait(5000);
    expect(r.log).toEqual([]);
  });

  it("takes the floor on text alone if the activity event never came", () => {
    const r = new Rig();
    r.send(delta([seg("a", "Hello", 0, "tentative")]));
    expect(r.log).toEqual(["cue:claim-first"]);
    r.send(done([seg("a", "Hello", 0)]));
    r.wait(6000);
    expect(r.log).toEqual(["cue:claim-first", "speak:Hello", "release"]);
  });

  it("uses the short announcement after the first turn", () => {
    const r = new Rig();
    for (const item of ["item_1", "item_2"]) {
      r.send(activity("signing"));
      r.wait(1000);
      r.send(activity("idle"));
      r.send(done([seg(item, "Hi", 0)], item));
      r.wait(6000);
    }
    expect(r.log).toEqual(["cue:claim-first", "speak:Hi", "release", "cue:claim", "speak:Hi", "release"]);
  });
});

describe("speaking phrases", () => {
  it("never speaks a phrase that can still change", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "The poster", 0, "tentative")]));
    r.wait(3000);
    r.send(delta([seg("b", "The posters arrived", 0, "finalizing")]));
    r.wait(3000);
    expect(r.log).toEqual(["cue:claim-first"]);
    r.send(delta([seg("b", "The posters arrived", 0, "final")]));
    r.wait(1500);
    expect(r.log.at(-1)).toBe("speak:The posters arrived");
  });

  it("speaks each phrase once, in order, one at a time, while signing goes on", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "One", 0, "final"), seg("b", "Two", 1, "final"), seg("x", "Thr", 2, "tentative")]));
    r.wait(1300);
    expect(r.log).toEqual(["cue:claim-first", "speak:One"]);
    r.send(delta([seg("a", "One", 0, "final"), seg("b", "Two", 1, "final"), seg("c", "Three", 2, "final")]));
    r.wait(4000);
    r.send(activity("idle"));
    r.send(done([seg("a", "One", 0), seg("b", "Two", 1), seg("c", "Three", 2)]));
    r.wait(5000);
    expect(r.log).toEqual(["cue:claim-first", "speak:One", "speak:Two", "speak:Three", "release"]);
  });

  it("doesn't repeat a locked phrase if the final result gives it a new id", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "One", 0, "final")]));
    r.wait(3000);
    r.send(activity("idle"));
    r.send(done([seg("z", "One", 0)]));
    r.wait(5000);
    expect(r.log.filter((l) => l === "speak:One")).toHaveLength(1);
  });

  it("waits for approval in ask mode, and a yes counts for one phrase only", () => {
    const r = new Rig({ mode: "ask" });
    r.send(activity("signing"));
    r.wait(500);
    r.send(activity("idle"));
    r.send(done([seg("a", "One", 0), seg("b", "Two", 1), seg("c", "Three", 2)]));
    r.wait(20000);
    expect(r.log.filter((l) => l.startsWith("speak") || l === "release")).toEqual([]);
    r.engine.approve(r.key("Two"), r.now);
    r.wait(4000);
    expect(r.log.filter((l) => l.startsWith("speak"))).toEqual([]); // "One" comes first, and has no yes yet
    r.engine.approve(r.key("One"), r.now);
    r.wait(4000);
    expect(r.log.filter((l) => l.startsWith("speak"))).toEqual(["speak:One", "speak:Two"]);
  });

  it("says nothing while the voice is held, then carries on", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.take(r.engine.setHeld(true, r.now));
    r.send(delta([seg("a", "One", 0, "final")]));
    r.wait(5000);
    expect(r.log).toEqual(["cue:claim-first"]);
    r.take(r.engine.setHeld(false, r.now));
    r.wait(1300);
    expect(r.log.slice(1)).toEqual(["cue:claim", "speak:One"]); // the meeting may have moved on, so the floor is taken again
  });
});

describe("silence that the signer asked for", () => {
  it("doesn't even tell the meeting about a turn that began on hold, and lets go of it without a sound", () => {
    const r = new Rig();
    r.take(r.engine.setHeld(true, r.now));
    r.send(activity("signing"));
    r.wait(1000);
    r.engine.setOthersTalking(true);
    r.wait(5000);
    r.send(activity("idle"));
    r.send(done([seg("a", "Just for you.", 0)]));
    r.wait(5000);
    expect(r.log).toEqual([]);
    r.engine.drop(r.now);
    r.wait(3000);
    expect(r.log).toEqual(["release quietly"]);
    r.take(r.engine.setHeld(false, r.now));
    r.send(delta([seg("b", "And this.", 2, "final")])); // late words of the same signing
    r.wait(3000);
    expect(r.log).toEqual(["release quietly"]);
  });

  it("speaks again on the next signing after something that wasn't for the meeting", () => {
    const r = new Rig();
    r.take(r.engine.setHeld(true, r.now));
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "Just for you.", 0, "tentative")]));
    r.engine.drop(r.now);
    r.send(activity("idle"));
    r.take(r.engine.setHeld(false, r.now));
    r.send(activity("signing"));
    r.wait(500);
    r.send(done([seg("a", "Just for you.", 0)]));
    r.send(delta([seg("c", "For all of you.", 0, "final")], "item_2"));
    r.wait(3000);
    expect(r.log).toEqual(["release quietly", "cue:claim-first", "speak:For all of you."]);
  });

  it("asks others to wait by itself only when it may speak by itself", () => {
    const r = new Rig({ mode: "ask" });
    r.send(activity("signing"));
    r.engine.setOthersTalking(true);
    r.wait(10_000 - 4000);
    expect(r.log).toEqual(["cue:claim-first"]);
    r.take(r.engine.askToWait(r.now));
    expect(r.log.at(-1)).toBe("cue:still");
  });

  it("keeps everything while the meeting app has the signer muted", () => {
    const r = new Rig();
    r.take(r.engine.setMuted(true, r.now));
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "One", 0, "final")]));
    r.wait(4000);
    expect(r.log).toEqual([]);
    expect(r.engine.turn!.phrases[0]!.voice).toBe("waiting");
    r.take(r.engine.setMuted(false, r.now));
    r.wait(1500);
    expect(r.log).toEqual(["cue:claim-first", "speak:One"]);
  });

  it("says nothing more while the signer is fixing a phrase, and gives a fresh moment after a cancel", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "One", 0, "final")]));
    r.wait(800);
    r.engine.edit(r.key("One"), r.now);
    r.send(delta([seg("a", "One", 0, "final"), seg("b", "Two", 1, "final")]));
    r.wait(5000);
    expect(r.log).toEqual(["cue:claim-first"]);
    r.engine.edit(null, r.now);
    r.wait(1000);
    expect(r.log).toEqual(["cue:claim-first"]);
    r.wait(400);
    expect(r.log.at(-1)).toBe("speak:One");
  });
});

describe("when the draft and the locked words disagree", () => {
  it("asks the signer first, and shows both readings", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "We don't need to change the date", 0, "tentative")]));
    r.send(activity("idle"));
    r.send(done([seg("b", "So we need to change the date.", 0)]));
    r.wait(20_000);
    expect(r.log).toEqual(["cue:claim-first"]);
    expect(r.engine.turn!.phrases[0]!.doubt).toBe("We don't need to change the date");
    r.engine.approve(r.key("So we need to change the date."), r.now);
    r.wait(200);
    expect(r.log.at(-1)).toBe("speak:So we need to change the date.");
  });

  // The counts in runs/README.md come from here.
  it("would have asked three times in the sixteen real readings we have in full, and two of those were wrong", () => {
    const asked: string[] = [];
    let readings = 0;
    for (const file of readdirSync("runs").filter((f) => /T.*json$/.test(f))) {
      const { events } = JSON.parse(readFileSync(`runs/${file}`, "utf8")) as { events?: { event: ServerEvent }[] };
      const drafts = new Map<string, string>();
      for (const { event: e } of events ?? []) {
        if (e.type !== "slr.transcript.delta" && e.type !== "slr.transcript.done") continue;
        const text = e.segments.map((s) => s.text).join(" ");
        if (e.type === "slr.transcript.done") {
          readings += 1;
          if (disagree(drafts.get(e.item_id) ?? "", text)) asked.push(text);
        }
        drafts.set(e.item_id, text);
      }
    }
    expect(readings).toBe(19);
    expect(asked).toEqual([
      "I can bring them on Friday. Who is free to help me put them up?", // right: the draft was wrong
      "I can bring them on Wednesday. Who's free to help me put them up?", // Friday was signed
      "They arrived this morning, so we need to change the date.", // the opposite was signed
    ]);
  });

  it.each([
    ["I will come on Tuesday", "I will come on Thursday.", true],
    ["We need 14 posters", "We need 40 posters.", true],
    ["They have not arrived", "They have arrived.", true],
    ["We need to", "We need to say no to March.", false], // the draft hadn't got that far
    ["They arrived this", "They arrived this morning.", false],
    ["", "I can't come.", false],
    ["I can bring them", "I can bring them tomorrow.", false],
    ["Do not pay Sam. Pay Lee.", "Pay Sam. Do not pay Lee.", true],
    ["Pay Sam 5 and Lee 50.", "Pay Sam 50 and Lee 5.", true],
    ["Sam comes Monday, Lee comes Friday.", "Sam comes Friday, Lee comes Monday.", true],
    ["Send 50 boxes.", "Send boxes.", true],
    ["Send fifteen boxes.", "Send fifty boxes.", true],
    ["Send fifty boxes.", "Send 50 boxes.", false],
    ["We need two posters on Friday", "We need 2 posters on Friday.", false],
    ["We don't have to change it", "So we don't need to change it.", false],
  ])("%s / %s", (draft, final, expected) => {
    expect(disagree(draft, final)).toBe(expected);
  });
});

describe("checking phrase by phrase", () => {
  it("remembers the draft of an utterance while another one is read", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "We do not agree", 0, "tentative")], "item_1"));
    r.send(delta([seg("b", "Next point", 0, "tentative")], "item_2"));
    r.send(done([seg("c", "We agree.", 0)], "item_1"));
    r.wait(5000);
    expect(r.engine.turn!.phrases.map((p) => p.doubt)).toContain("We do not agree");
    expect(r.log).toEqual(["cue:claim-first"]);
  });

  it("lines a draft up with the phrases it became", () => {
    const phrases = ["They arrived this morning.", "We don't need to change the date."];
    const draft = "They arrived this morning, and we didn't have to change it";
    expect(partOf(draft, phrases, 0)).toBe("They arrived this morning, and"); // "and" fits on both sides, so both get it
    expect(partOf(draft, phrases, 1)).toBe("and we didn't have to change it");
    expect(partOf("They arrived", phrases, 1)).toBe("");
  });

  it("never gives a lost \"not\" at the edge of two phrases only to the wrong one", () => {
    const phrases = ["I will.", "You can."];
    const asks = (draft: string) => phrases.map((p, i) => disagree(partOf(draft, phrases, i), p));
    expect(asks("I will not. You can.")).toEqual([true, false]);
    expect(asks("I will not you can")).toEqual([true, true]);
  });

  it("asks about the phrase that lost its \"not\", not the one before it", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "They arrived this morning. We don't need to change it", 0, "tentative")]));
    r.send(delta([seg("b", "They arrived this morning.", 0, "final"), seg("c", "We need to change it", 2, "tentative")]));
    r.send(done([seg("b", "They arrived this morning.", 0), seg("c", "We need to change it.", 2)]));
    expect(r.engine.turn!.phrases.map((p) => p.doubt)).toEqual([null, "We don't need to change it"]);
    r.wait(5000);
    expect(r.log).toEqual(["cue:claim-first", "speak:They arrived this morning."]);
  });

  it("notices a lost \"not\" beside another one", () => {
    expect(disagree("No problem. We don't need to change it.", "No problem. We need to change it.")).toBe(true);
  });
});

describe("what the signer stopped stays stopped", () => {
  /** A phrase was handed to the voice, but its sound isn't there yet. */
  const dispatched = () => {
    const engine = new TurnEngine();
    engine.onEvent(activity("signing"), 0);
    engine.tick(500);
    engine.onEvent(delta([seg("a", "We should cancel.", 0, "final")]), 600);
    const effects = engine.tick(2000);
    expect(effects).toEqual([{ do: "speak", key: "item_1:a", text: "We should cancel." }]);
    return engine;
  };

  it("opening Fix calls back a phrase that hasn't sounded yet", () => {
    const engine = dispatched();
    expect(engine.edit("item_1:a", 2100)).toEqual([{ do: "stop", key: "item_1:a" }]);
    expect(engine.turn!.phrases[0]!.voice).toBe("waiting");
    expect(engine.tick(6000)).toEqual([]);
    engine.correct("item_1:a", "We should wait.", 6100);
    expect(engine.tick(6200)).toEqual([{ do: "speak", key: "item_1:a", text: "We should wait." }]);
  });

  it("opening Fix lets a phrase that is sounding finish", () => {
    const engine = dispatched();
    engine.started("item_1:a");
    expect(engine.edit("item_1:a", 2100)).toEqual([]);
  });

  it("words of a dropped signing that come late are ignored when nothing was signed since", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.take(r.engine.setHeld(true, r.now));
    r.wait(500);
    r.engine.drop(r.now); // nothing was read yet
    r.send(activity("idle"));
    r.wait(12_000);
    r.take(r.engine.setHeld(false, r.now));
    r.send(done([seg("a", "Not now, dear.", 0)], "late"));
    r.wait(5000);
    expect([r.engine.phase, r.log]).toEqual(["idle", ["release quietly"]]);
  });

  it("words that may belong to a dropped signing need a yes when signing went on", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.take(r.engine.setHeld(true, r.now));
    r.wait(500);
    r.engine.drop(r.now);
    r.send(activity("idle"));
    r.wait(300);
    r.send(activity("signing"));
    r.take(r.engine.setHeld(false, r.now));
    r.wait(500);
    r.send(done([seg("a", "Not now, dear.", 0)], "late"));
    r.send(delta([seg("b", "I agree.", 0, "final")], "next"));
    r.wait(5000);
    expect(r.engine.turn!.phrases.map((p) => [p.text, p.doubt])).toEqual([["Not now, dear.", ""], ["I agree.", ""]]);
    r.take(r.engine.pull(r.key("Not now, dear."), r.now));
    r.engine.approve(r.key("I agree."), r.now);
    r.wait(300);
    expect(r.log.filter((l) => l.startsWith("speak"))).toEqual(["speak:I agree."]);
  });

  it("the same, when the newer words come first", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.take(r.engine.setHeld(true, r.now));
    r.wait(500);
    r.engine.drop(r.now);
    r.send(activity("idle"));
    r.wait(300);
    r.send(activity("signing"));
    r.take(r.engine.setHeld(false, r.now));
    r.wait(500);
    r.send(delta([seg("b", "I agree.", 0, "final")], "next"));
    r.engine.approve(r.key("I agree."), r.now);
    r.send(done([seg("a", "Not now, dear.", 0)], "late"));
    r.wait(5000);
    expect(r.log.filter((l) => l.startsWith("speak"))).toEqual(["speak:I agree."]);
  });

  it("words of a dropped signing are still caught after a whole turn has gone by", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.take(r.engine.setHeld(true, r.now));
    r.wait(500);
    r.engine.drop(r.now); // nothing was read yet
    r.send(activity("idle"));
    r.wait(300);
    r.send(activity("signing"));
    r.take(r.engine.setHeld(false, r.now));
    r.wait(500);
    r.send(activity("idle"));
    r.send(done([seg("b", "I agree.", 0)], "next"));
    r.engine.approve(r.key("I agree."), r.now);
    r.wait(8000);
    expect(r.engine.phase).toBe("idle");
    r.send(done([seg("a", "Not now, dear.", 0)], "late"));
    r.wait(5000);
    expect(r.log.filter((l) => l.startsWith("speak"))).toEqual(["speak:I agree."]);
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("c", "He is ill.", 0, "final")], "later still"));
    r.wait(5000);
    expect(r.engine.turn!.phrases.map((p) => p.doubt)).toEqual([""]); // it can't be told apart, so it waits for a yes
    r.take(r.engine.pull(r.key("He is ill."), r.now));
    r.wait(60_000);
    r.send(delta([seg("d", "Fine.", 0, "final")], "a minute later"));
    r.wait(1500);
    expect(r.log.at(-1)).toBe("speak:Fine.");
  });

  it("\"Ask me first\" calls back what hasn't sounded yet, and lets the rest finish", () => {
    const engine = dispatched();
    expect(engine.allows("item_1:a")).toBe(true);
    expect(engine.setMode("ask", 2100)).toEqual([{ do: "stop", key: "still" }, { do: "stop", key: "item_1:a" }]);
    expect([engine.allows("item_1:a"), engine.asking?.text, engine.tick(6000)]).toEqual([false, "We should cancel.", []]);
    engine.approve("item_1:a", 6100);
    expect(engine.tick(6200)).toHaveLength(1);
    engine.started("item_1:a");
    engine.setMode("flow", 6300);
    expect(engine.setMode("ask", 6400)).toEqual([{ do: "stop", key: "still" }]);
  });

  it("changing an earlier phrase while a sentence sounds doesn't make its unheard end quotable", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(activity("idle"));
    r.send(done([seg("a", "Hello.", 0)]));
    r.wait(8000);
    r.send(activity("signing"));
    r.wait(500);
    const secret = "I agree, but don't tell Ben.";
    r.send(delta([seg("a", secret, 0, "final")], "item_2"));
    r.wait(1400); // it is being said
    // "Change" on the earlier phrase: the new words only wait behind it
    expect(r.engine.correct("item_1:a", "Good morning.", r.now).at(-1)).toMatchObject({ do: "speak", text: "Good morning." });
    r.take(r.engine.setHeld(true, r.now));
    r.engine.drop(r.now);
    r.engine.typed();
    r.take(r.engine.setHeld(false, r.now));
    expect(r.engine.pull(r.key(secret), r.now)).toEqual([{ do: "take-back", key: "item_2:a", text: null }]);
  });

  it("words of a signing that hadn't been read are caught, though the one before it had been", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(1000);
    r.send(activity("idle"));
    r.wait(300);
    r.send(activity("signing")); // goes on, and nothing of this is read yet
    r.send(done([seg("a", "I will ask.", 0)], "item_1"));
    r.take(r.engine.setHeld(true, r.now));
    r.engine.drop(r.now);
    r.send(activity("idle"));
    r.wait(200);
    r.send(activity("signing"));
    r.take(r.engine.setHeld(false, r.now));
    r.wait(500);
    r.send(done([seg("a", "Not now, dear.", 0)], "item_2"));
    r.wait(5000);
    expect(r.log.filter((l) => l.startsWith("speak"))).toEqual([]);
    expect(r.engine.asking?.text).toBe("Not now, dear.");
  });

  it("a drop counts for every utterance of the turn, not only the newest", () => {
    const r = new Rig();
    r.take(r.engine.setHeld(true, r.now));
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "Don't tell", 0, "tentative")], "item_1"));
    r.send(delta([seg("a", "Ben is", 0, "tentative")], "item_2"));
    r.engine.drop(r.now);
    r.send(activity("idle"));
    r.wait(5000);
    r.take(r.engine.setHeld(false, r.now));
    r.send(done([seg("b", "Don't tell them.", 0)], "item_1"));
    r.wait(5000);
    expect(r.log).toEqual(["release quietly"]);
  });

  it("a correction names the phrase when something else is on its way to the meeting", () => {
    const engine = dispatched();
    engine.started("item_1:a");
    engine.spoken("item_1:a", 3000);
    engine.onEvent(delta([seg("a", "We should cancel.", 0, "final"), seg("b", "Bring the contract.", 1, "final")]), 3100);
    expect(engine.tick(4400)).toEqual([{ do: "speak", key: "item_1:b", text: "Bring the contract." }]); // still being fetched
    expect(engine.pull("item_1:a", 4500)).toEqual([{ do: "take-back", key: "item_1:a", text: "We should cancel." }]);
    engine.started("item_1:b");
    engine.spoken("item_1:b", 6000);
    engine.typing = 1; // typed words wait behind it
    expect(engine.pull("item_1:b", 6100)).toEqual([{ do: "take-back", key: "item_1:b", text: "Bring the contract." }]);
  });

  it("late words of an utterance keep their place, so nothing gets past a phrase that waits for the signer", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "They have not", 0, "tentative")], "item_1"));
    r.send(delta([seg("b", "Go ahead.", 0, "final")], "item_2"));
    r.send(done([seg("c", "They have arrived.", 0)], "item_1"));
    r.wait(5000);
    expect(r.engine.turn!.phrases.map((p) => p.text)).toEqual(["They have arrived.", "Go ahead."]);
    expect([r.engine.asking?.text, r.log]).toEqual(["They have arrived.", ["cue:claim-first"]]);
  });

  describe("words that IRIS 5 finishes after the signer was asked about them", () => {
    const asked = () => {
      const r = new Rig();
      r.send(activity("signing"));
      r.wait(500);
      r.send(delta([seg("a", "Sell the car", 0, "tentative")], "item_1"));
      r.send(delta([seg("b", "Then", 0, "tentative")], "item_2"));
      r.wait(4000);
      expect(r.engine.asking?.text).toBe("Sell the car");
      return r;
    };
    const finish = (r: Rig) => {
      r.send(done([seg("z", "Sell the car now.", 0.2)], "item_1"));
      r.wait(5000);
    };

    it("asks about the finished words instead", () => {
      const r = asked();
      finish(r);
      expect(r.engine.turn!.phrases.map((p) => p.text)).toEqual(["Sell the car now.", "Then"]);
      expect(r.log).toEqual(["cue:claim-first"]);
    });

    it("doesn't say them after a no", () => {
      const r = asked();
      r.take(r.engine.pull(r.key("Sell the car"), r.now));
      finish(r);
      expect(r.log).toEqual(["cue:claim-first"]);
    });

    it("doesn't say them after the signer put other words in their place", () => {
      const r = asked();
      r.engine.edit(r.key("Sell the car"), r.now);
      finish(r);
      r.take(r.engine.correct("item_1:a", "Keep the car.", r.now));
      r.send(done([seg("b", "Then", 0)], "item_2"));
      r.wait(8000);
      expect(r.log.filter((l) => l.startsWith("speak"))).toEqual(["speak:Keep the car."]);
    });
  });

  it("\"Ask them to wait\", pressed twice, is said once", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.take(r.engine.askToWait(r.now));
    r.take(r.engine.askToWait(r.now + 300));
    expect(r.log).toEqual(["cue:claim-first", "cue:still"]);
  });

  it("the correction of a sentence that was cut off never repeats it", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "I like it, but don't tell Ben.", 0, "final")]));
    r.wait(1400); // it is being said
    r.take(r.engine.setHeld(true, r.now));
    r.take(r.engine.pull(r.key("I like it, but don't tell Ben."), r.now));
    r.engine.typed(); // so "that last part" would now mean something else
    expect(r.engine.setHeld(false, r.now).at(-1)).toEqual({ do: "take-back", key: "item_1:a", text: null });
  });

  it("fixing a sentence that was cut off tells the meeting so", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "We should cancel the open day.", 0, "final")]));
    r.wait(1400);
    r.take(r.engine.setHeld(true, r.now));
    expect(r.engine.canCorrect("item_1:a")).toBe(false); // the correction couldn't be heard
    r.take(r.engine.setHeld(false, r.now));
    r.take(r.engine.correct("item_1:a", "We should keep it.", r.now));
    expect(r.log.slice(-2)).toEqual(["cue:correction", "speak:We should keep it."]);
  });

  it("a dropped signing doesn't block the same saved run the next time", () => {
    const r = new Rig();
    const play = () => {
      r.send(activity("signing"));
      r.wait(500);
      r.send(delta([seg("a", "One.", 0, "final")]));
    };
    play();
    r.engine.drop(r.now);
    r.take(r.engine.end());
    r.engine.history = [];
    play();
    r.wait(1500);
    expect(r.log.at(-1)).toBe("speak:One.");
  });

  it("a phrase cut off by hold and then dropped isn't shown as taken back, and can be", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "We should cancel.", 0, "final")]));
    r.wait(1400); // it is being said
    r.take(r.engine.setHeld(true, r.now));
    r.engine.drop(r.now);
    const phrase = r.engine.turn!.phrases[0]!;
    expect([phrase.voice, phrase.heard, phrase.correction]).toEqual(["pulled", true, null]);
    r.take(r.engine.pull(phrase.key, r.now)); // still on hold, so the correction waits
    expect([phrase.correction, r.log.includes("cue:correction")]).toEqual(["waiting", false]);
    r.take(r.engine.setHeld(false, r.now));
    expect([phrase.correction, r.log.at(-1)]).toEqual(["saying", "cue:correction"]);
  });

  it("on hold, words the meeting heard can't be replaced, and nothing is lost", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "One.", 0, "final")]));
    r.wait(2600);
    r.take(r.engine.setHeld(true, r.now));
    expect(r.engine.canCorrect(r.key("One."))).toBe(false);
    expect(r.engine.correct(r.key("One."), "Won.", r.now)).toEqual([]);
    expect(r.engine.turn!.phrases[0]!.text).toBe("One.");
  });

  it("the end of a session stops everything, between turns too", () => {
    expect(new TurnEngine().end()).toEqual([{ do: "stop", key: null }]);
  });

  it("a phrase cut off by the end of a session isn't shown as said", () => {
    const engine = dispatched();
    engine.started("item_1:a");
    engine.end();
    const [phrase] = engine.history[0]!.phrases;
    expect([phrase!.voice, phrase!.heard, phrase!.cut]).toEqual(["failed", true, true]);
  });
});

describe("nothing gets stuck, and nothing is shown that isn't so", () => {
  it("puts an utterance that was never finished to the signer, and goes on after it", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "The posters are", 0, "tentative")], "item_1"));
    r.send(delta([seg("b", "I can bring them.", 0, "final")], "item_2"));
    r.wait(5000);
    expect(r.engine.turn!.phrases.map((p) => [p.text, p.voice, p.doubt])).toEqual([["The posters are", "waiting", ""], ["I can bring them.", "waiting", null]]);
    r.take(r.engine.pull(r.key("The posters are"), r.now));
    r.wait(1300);
    expect(r.log.at(-1)).toBe("speak:I can bring them.");
  });

  it("shows phrases as not said when the connection drops", () => {
    const r = new Rig({ mode: "ask" });
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "One.", 0, "final"), seg("b", "Two", 1, "tentative")]));
    r.take(r.engine.end());
    expect(r.engine.history[0]!.phrases.map((p) => [p.voice, p.heard])).toEqual([["pulled", false], ["pulled", false]]);
  });

  it("says when a correction wasn't heard, and can say it again", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "One.", 0, "final")]));
    r.wait(2500);
    const key = r.key("One.");
    r.take(r.engine.pull(key, r.now));
    expect(r.engine.turn!.phrases[0]!.correction).toBe("saying");
    r.take(r.engine.setHeld(true, r.now)); // everything stops, the correction too
    expect(r.engine.turn!.phrases[0]!.correction).toBe("failed");
    r.take(r.engine.setHeld(false, r.now));
    r.take(r.engine.pull(key, r.now));
    r.engine.corrected(key, true);
    expect([r.log.at(-1), r.engine.turn!.phrases[0]!.correction]).toEqual(["cue:correction", "said"]);
    r.take(r.engine.pull(key, r.now));
    expect(r.log.filter((l) => l === "cue:correction")).toHaveLength(2);
  });

  it("stops the fix of an earlier phrase on hold, and offers it again", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(activity("idle"));
    r.send(done([seg("a", "One.", 0)]));
    r.wait(8000);
    expect(r.engine.phase).toBe("idle");
    r.take(r.engine.correct(r.key("One."), "Won.", r.now));
    r.take(r.engine.setHeld(true, r.now));
    expect([r.log.at(-1), r.engine.history[0]!.phrases[0]!.voice]).toEqual(["stop", "failed"]);
  });
});

describe("holding and releasing the floor", () => {
  it("keeps the floor through the translation delay after the hands stop", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(1000);
    r.send(activity("idle"));
    r.wait(4000);
    expect(r.engine.phase).toBe("finishing");
    r.send(done([seg("a", "Late words", 0)]));
    r.wait(6000);
    expect(r.log).toEqual(["cue:claim-first", "speak:Late words", "release"]);
  });

  it("treats a pause as the same turn, with no second announcement", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(1000);
    r.send(activity("idle"));
    r.wait(800);
    r.send(activity("signing"));
    r.wait(1000);
    r.send(activity("idle"));
    r.send(done([seg("a", "One", 0)]));
    r.wait(6000);
    expect(r.log).toEqual(["cue:claim-first", "speak:One", "release"]);
  });

  it("gives the floor back if the final text never comes", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(1000);
    r.send(activity("idle"));
    r.wait(9500);
    expect(r.log).toEqual(["cue:claim-first", "release"]);
  });

  it("speaks up at most twice when someone talks over the signer", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.engine.setOthersTalking(true);
    r.wait(1000);
    expect(r.log).toEqual(["cue:claim-first"]);
    r.wait(60000);
    expect(r.log.filter((l) => l === "cue:still")).toHaveLength(2);
  });

  it("goes quiet and lets go when the connection ends mid-turn", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.take(r.engine.end());
    r.wait(3000);
    expect(r.log).toEqual(["cue:claim-first", "release"]);
  });
});

describe("taking words back", () => {
  const spokenOne = () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "One", 0, "final")]));
    return r;
  };

  it("drops a phrase silently before it is spoken", () => {
    const r = spokenOne();
    r.wait(500);
    r.take(r.engine.pull(r.key("One"), r.now));
    r.wait(3000);
    expect(r.log).toEqual(["cue:claim-first"]);
  });

  it("stops mid-phrase and says so", () => {
    const r = spokenOne();
    r.wait(1300);
    r.take(r.engine.pull(r.key("One"), r.now));
    expect(r.log).toEqual(["cue:claim-first", "speak:One", "stop", "cue:correction"]);
  });

  it("replaces a phrase the meeting already heard, even after the turn", () => {
    const r = spokenOne();
    r.send(activity("idle"));
    r.send(done([seg("a", "One", 0)]));
    r.wait(8000);
    expect(r.engine.phase).toBe("idle");
    r.take(r.engine.correct(r.key("One"), "  Won  ", r.now));
    expect(r.log.slice(-2)).toEqual(["cue:correction", "speak:Won"]);
    const phrase = r.engine.history[0]!.phrases[0]!;
    expect([phrase.original, phrase.text, phrase.segmentId]).toEqual(["One", "Won", "a"]);
  });

  it("takes a phrase back without a word if it hadn't begun to sound", () => {
    const r = spokenOne();
    while (!r.log.includes("speak:One")) r.wait(100);
    r.engine.turn!.phrases[0]!.heard = false; // still being fetched
    r.take(r.engine.pull(r.key("One"), r.now));
    expect(r.log.slice(-2)).toEqual(["speak:One", "stop"]);
  });

  it("names the phrase when it isn't the last thing the meeting heard", () => {
    const r = spokenOne();
    r.send(delta([seg("a", "One", 0, "final"), seg("b", "Two", 1, "final")]));
    r.wait(5000);
    r.take(r.engine.pull(r.key("One"), r.now));
    expect(r.log.at(-1)).toBe("take-back:One");
  });

  it("doesn't say locked words again when the final text comes after the turn was given up", () => {
    const r = spokenOne();
    r.send(activity("idle"));
    r.wait(12_000);
    expect(r.engine.phase).toBe("idle");
    r.send(done([seg("a", "One", 0), seg("b", "Two", 1)]));
    r.wait(5000);
    expect(r.log.filter((l) => l.startsWith("speak"))).toEqual(["speak:One", "speak:Two"]);
  });

  it("speaks the signer's own words when they edit in time, and later updates don't undo it", () => {
    const r = spokenOne();
    r.take(r.engine.correct(r.key("One"), "Won", r.now));
    r.send(delta([seg("a", "One", 0, "final"), seg("b", "Two", 1, "tentative")]));
    r.wait(1000);
    expect(r.log).toEqual(["cue:claim-first", "speak:Won"]);
  });

  it("won't pull or edit a phrase that is still forming", () => {
    const r = new Rig();
    r.send(activity("signing"));
    r.wait(500);
    r.send(delta([seg("a", "On", 0, "tentative")]));
    expect(r.engine.pull(r.key("On"), r.now)).toEqual([]);
    expect(r.engine.correct(r.key("On"), "Off", r.now)).toEqual([]);
    expect(r.engine.turn!.phrases[0]!.text).toBe("On");
  });
});
