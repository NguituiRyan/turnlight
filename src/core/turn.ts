// The turn engine: decides when to take the floor, what to say, and when to give the floor back.
// Pure logic with the time passed in, so every rule can be tested without a camera or a clock.

import type { Segment, ServerEvent } from "./types.ts";

export type Phase = "idle" | "signing" | "finishing";
export type VoiceState = "forming" | "waiting" | "speaking" | "spoken" | "pulled" | "failed";
export type Cue = "claim-first" | "claim" | "still" | "correction";

export interface Phrase {
  key: string;
  segmentId: string;
  /** Seconds from the start of the utterance. With `locked`, this identifies a phrase even if its id changed. */
  start: number;
  text: string;
  /** What IRIS 5 wrote, when the signer replaced it. */
  original: string | null;
  locked: boolean;
  /** The meeting heard at least part of it. */
  heard: boolean;
  voice: VoiceState;
  /** When a waiting phrase will be spoken by itself. Null in "ask" mode or while the voice is held. */
  speakAt: number | null;
}

export interface Turn {
  id: number;
  startedAt: number;
  phrases: Phrase[];
}

export interface TurnOptions {
  /** flow: speak each locked phrase after a short pause. ask: wait for the signer's yes. */
  mode: "flow" | "ask";
  /** How long the signer has to pull a phrase back before it is spoken. */
  graceMs: number;
  /** Signing must last this long before the floor is taken, so a stray movement doesn't interrupt the meeting. */
  claimAfterMs: number;
  /** Quiet time after the last phrase before the floor is given back. */
  releaseAfterMs: number;
  /** Give up waiting for the final text after this long. */
  finalTimeoutMs: number;
  /** Hands-free only: end the turn when "signing" goes on this long with nothing new read, for example with the hands left in the air. */
  stallMs: number;
  /** Someone must talk over the signer for this long before the "still signing" cue. */
  overlapMs: number;
  /** Least time between two "still signing" cues. */
  stillEveryMs: number;
}

export const defaultOptions: TurnOptions = {
  mode: "flow",
  graceMs: 1200,
  claimAfterMs: 250,
  releaseAfterMs: 1800,
  finalTimeoutMs: 9000,
  stallMs: 7000,
  overlapMs: 1500,
  stillEveryMs: 12000,
};

export type Effect =
  | { do: "cue"; cue: Cue }
  | { do: "speak"; key: string; text: string }
  | { do: "say"; text: string }
  | { do: "stop" }
  | { do: "finish" }
  | { do: "release" };

const STILL_PER_TURN = 2;

export class TurnEngine {
  phase: Phase = "idle";
  turn: Turn | null = null;
  history: Turn[] = [];
  held = false;
  options: TurnOptions;
  /** The last turn was ended because nothing new was read, though the camera still saw signing. */
  stalled = false;

  private signing = false;
  private signingSince: number | null = null;
  private awaitingFinal = false;
  private quietSince = 0;
  private speaking: string | null = null;
  private others = false;
  private othersSince: number | null = null;
  private lastStill = -Infinity;
  private stillCount = 0;
  private turnCount = 0;
  private detected = false;
  private lastText = "";
  private changedAt = 0;

  constructor(options: Partial<TurnOptions> = {}) {
    this.options = { ...defaultOptions, ...options };
  }

  /** Feed one event from the Sign-Speak data channel. */
  onEvent(event: ServerEvent, now: number): Effect[] {
    switch (event.type) {
      case "sign_activity_detection.activity":
        this.detected = true;
        this.stalled = false;
        return event.state === "signing" ? this.signingStarted(now) : this.signingStopped(now);
      case "slr.started":
        return this.signingStarted(now);
      case "slr.stopped":
        return this.signingStopped(now);
      case "slr.transcript.delta":
        return this.transcript(event.item_id, event.segments, false, now);
      case "slr.transcript.done":
        return this.transcript(event.item_id, event.segments, true, now);
      default:
        return [];
    }
  }

  /** Call often (about ten times a second). Runs everything that depends on time passing. */
  tick(now: number): Effect[] {
    const out: Effect[] = [];
    if (this.phase === "idle" && this.signing && this.signingSince !== null && now - this.signingSince >= this.options.claimAfterMs) {
      out.push(...this.claim(now));
    }
    if (this.phase === "idle") return out;

    const next = this.nextToSpeak(now);
    if (next) out.push(...this.speak(next));

    if (this.others && !this.speaking) {
      this.othersSince ??= now;
      const due = now - this.othersSince >= this.options.overlapMs && now - this.lastStill >= this.options.stillEveryMs;
      if (due && this.stillCount < STILL_PER_TURN && this.pending()) {
        this.lastStill = now;
        this.stillCount += 1;
        out.push({ do: "cue", cue: "still" });
      }
    } else {
      this.othersSince = null;
    }

    if (this.phase === "signing" && this.detected && now - this.changedAt >= this.options.stallMs) {
      this.stalled = true;
      out.push(...this.signingStopped(now), { do: "finish" });
    }
    if (this.phase === "finishing") {
      if (this.awaitingFinal && now - this.quietSince >= this.options.finalTimeoutMs) this.awaitingFinal = false;
      if (!this.pending() && now - this.quietSince >= this.options.releaseAfterMs) out.push(...this.release());
    }
    return out;
  }

  /** The voice is done with a phrase. `ok` is false when nothing could be said, for example because the credit ran out. */
  spoken(key: string, now: number, ok = true): void {
    const phrase = this.find(key);
    if (phrase?.voice === "speaking") {
      phrase.voice = ok ? "spoken" : "failed";
      if (!ok) phrase.heard = false;
    }
    if (this.speaking === key) this.speaking = null;
    this.quietSince = now;
  }

  /** Whether anyone else in the meeting is talking right now. */
  setOthersTalking(talking: boolean): void {
    this.others = talking;
  }

  /** "Say it": approve this phrase and any earlier ones still waiting. Also tries again after a failure. */
  approve(key: string, now: number): void {
    for (const p of this.turn?.phrases ?? []) {
      if (p.key === key && p.voice === "failed") p.voice = "waiting";
      if (p.voice === "waiting") p.speakAt = now;
      if (p.key === key) return;
    }
  }

  /** "Don't say it". Silent if the meeting hasn't heard the phrase; a spoken correction if it has. */
  pull(key: string, now: number): Effect[] {
    const phrase = this.find(key);
    // A forming phrase can't be pulled: its text and id are still changing. Hold the voice instead.
    if (!phrase || phrase.voice === "pulled" || phrase.voice === "forming") return [];
    const wasSpeaking = phrase.voice === "speaking";
    phrase.voice = "pulled";
    phrase.speakAt = null;
    this.quietSince = now;
    if (wasSpeaking) this.speaking = null;
    if (!phrase.heard) return [];
    return [...(wasSpeaking ? [{ do: "stop" } as const] : []), { do: "cue", cue: "correction" }];
  }

  /** Replace a phrase with the signer's own words. */
  correct(key: string, text: string, now: number): Effect[] {
    const words = text.trim();
    if (!words) return [];
    const phrase = this.find(key);
    if (!phrase || phrase.voice === "forming") return [];
    const out = phrase.voice === "waiting" ? [] : this.pull(key, now);
    phrase.original ??= phrase.text;
    phrase.text = words;
    if (phrase.voice === "waiting") {
      phrase.speakAt = now;
      return [];
    }
    phrase.voice = "spoken";
    out.push({ do: "say", text: words });
    return out;
  }

  /** Hold or free the voice. While held, phrases collect but nothing is said. */
  setHeld(held: boolean, now: number): Effect[] {
    if (this.held === held) return [];
    this.held = held;
    const out: Effect[] = [];
    for (const p of this.turn?.phrases ?? []) {
      if (held && p.voice === "speaking") {
        p.voice = "waiting";
        this.speaking = null;
        out.push({ do: "stop" });
      }
      if (p.voice === "waiting") p.speakAt = held ? null : this.dueAt(now);
    }
    return out;
  }

  setMode(mode: TurnOptions["mode"], now: number): void {
    this.options.mode = mode;
    for (const p of this.turn?.phrases ?? []) if (p.voice === "waiting") p.speakAt = this.dueAt(now);
  }

  /** The connection ended: drop anything still forming and give the floor back. */
  end(): Effect[] {
    this.signing = false;
    this.signingSince = null;
    this.awaitingFinal = false;
    if (this.phase === "idle") return [];
    this.spoken(this.speaking ?? "", 0); // cut off, but the meeting heard some of it
    return [{ do: "stop" }, ...this.release()];
  }

  // ---- internals ----

  private signingStarted(now: number): Effect[] {
    if (!this.signing) {
      this.signing = true;
      this.signingSince = now;
    }
    if (this.phase === "finishing") {
      // Same turn goes on: no second announcement.
      this.phase = "signing";
      this.awaitingFinal = false;
    }
    return [];
  }

  private signingStopped(now: number): Effect[] {
    const was = this.signing;
    this.signing = false;
    this.signingSince = null;
    if (this.phase === "signing" && was) {
      this.phase = "finishing";
      this.awaitingFinal = true;
      this.quietSince = now;
    }
    return [];
  }

  private claim(now: number): Effect[] {
    this.turnCount += 1;
    this.turn = { id: this.turnCount, startedAt: now, phrases: [] };
    this.phase = "signing";
    this.stillCount = 0;
    this.othersSince = null;
    this.quietSince = now;
    this.changedAt = now;
    this.lastText = "";
    return [{ do: "cue", cue: this.turnCount === 1 ? "claim-first" : "claim" }];
  }

  private release(): Effect[] {
    if (this.turn && this.turn.phrases.length > 0) this.history.push(this.turn);
    this.turn = null;
    this.phase = "idle";
    this.speaking = null;
    return [{ do: "release" }];
  }

  private transcript(itemId: string, segments: Segment[], done: boolean, now: number): Effect[] {
    const out: Effect[] = [];
    const words = segments.filter((s) => s.text.trim() !== "");
    // Text is proof of signing, even if the activity event was missed.
    if (this.phase === "idle" && words.length > 0) {
      out.push(...this.claim(now));
      if (!this.signing) {
        this.phase = "finishing";
        this.awaitingFinal = true;
      }
    }
    if (this.phase === "idle" || !this.turn) return out;
    this.quietSince = now;
    const text = words.map((s) => s.text).join(" ");
    if (text !== this.lastText) this.changedAt = now;
    this.lastText = text;

    const prefix = `${itemId}:`;
    const others = this.turn.phrases.filter((p) => !p.key.startsWith(prefix));
    const mine = this.turn.phrases.filter((p) => p.key.startsWith(prefix));
    const next: Phrase[] = [];

    for (const s of words) {
      const locked = done || s.status === "final";
      const known = mine.find((p) => p.segmentId === s.id) ?? mine.find((p) => p.locked && p.start === s.start);
      if (known) {
        // A phrase the signer already ruled on, or that is locked, keeps its words.
        if (!known.locked) known.text = s.text;
        if (locked && !known.locked) {
          known.locked = true;
          if (known.voice === "forming") this.queue(known, now);
        }
        next.push(known);
      } else {
        const phrase: Phrase = {
          key: prefix + s.id,
          segmentId: s.id,
          start: s.start,
          text: s.text,
          original: null,
          locked,
          heard: false,
          voice: "forming",
          speakAt: null,
        };
        if (locked) this.queue(phrase, now);
        next.push(phrase);
      }
    }
    // Final phrases never change, so one that is missing from an update is kept, never said twice and never lost.
    const missing = mine.filter((p) => p.locked && !next.includes(p));
    this.turn.phrases = [...others, ...missing, ...next];

    if (done) {
      this.awaitingFinal = false;
      if (!this.signing) this.phase = "finishing";
    }
    return out;
  }

  private queue(phrase: Phrase, now: number): void {
    phrase.voice = "waiting";
    phrase.speakAt = this.dueAt(now);
  }

  private dueAt(now: number): number | null {
    return this.held || this.options.mode === "ask" ? null : now + this.options.graceMs;
  }

  /** Phrases are spoken strictly in order, one at a time. */
  private nextToSpeak(now: number): Phrase | null {
    if (this.speaking || this.held) return null;
    const first = this.turn?.phrases.find((p) => p.voice === "waiting" || p.voice === "forming");
    return first?.voice === "waiting" && first.speakAt !== null && first.speakAt <= now ? first : null;
  }

  private speak(phrase: Phrase): Effect[] {
    phrase.voice = "speaking";
    phrase.heard = true;
    phrase.speakAt = null;
    this.speaking = phrase.key;
    return [{ do: "speak", key: phrase.key, text: phrase.text }];
  }

  private pending(): boolean {
    return (
      this.signing ||
      this.awaitingFinal ||
      this.speaking !== null ||
      (this.turn?.phrases.some((p) => p.voice === "waiting" || p.voice === "speaking") ?? false)
    );
  }

  private find(key: string): Phrase | undefined {
    return this.turn?.phrases.find((p) => p.key === key) ?? this.history.flatMap((t) => t.phrases).find((p) => p.key === key);
  }
}
