// The turn engine: decides when to take the floor, what to say, and when to give the floor back.
// Pure logic with the time passed in, so every rule can be tested without a camera or a clock.

import { disagree, partOf } from "./doubt.ts";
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
  /** It was stopped while it sounded, and hasn't been said in full since. The rest of it is nobody's business. */
  cut: boolean;
  voice: VoiceState;
  /** When a waiting phrase will be spoken by itself. Null in "ask" mode, while the voice is held, or when it is in doubt. */
  speakAt: number | null;
  /** A late draft, when it disagreed with the locked words about a "not", a day or a number. "" if it was never finished, or may belong to something dropped. Then the signer decides. */
  doubt: string | null;
  /** The spoken correction, once the signer took back something the meeting had heard. "waiting": the voice is on hold or muted. */
  correction: "waiting" | "saying" | "said" | "failed" | null;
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
  /** Added to that pause for every word, so a long phrase can be read before it is said. */
  perWordMs: number;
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
  perWordMs: 0,
  claimAfterMs: 250,
  releaseAfterMs: 1800,
  finalTimeoutMs: 9000,
  stallMs: 7000,
  overlapMs: 1500,
  stillEveryMs: 12000,
};

export type Effect =
  | { do: "cue"; cue: Cue; key?: string }
  /** `fix`: the signer's own words, in place of something the meeting already heard. */
  | { do: "speak"; key: string; text: string; fix?: true }
  /** Stop one phrase, or everything (null). */
  | { do: "stop"; key: string | null }
  | { do: "finish" }
  /** Tell the meeting that something it heard earlier was wrong. No text: it was cut off, and must not be repeated in full. */
  | { do: "take-back"; key: string; text: string | null }
  /** `quiet`: the meeting was never told about this turn, so it isn't told about the end either. */
  | { do: "release"; quiet: boolean };

const STILL_PER_TURN = 2;
/** How many earlier drafts the locked words are compared with. */
const DRAFTS = 3;
/** A phrase whose utterance went quiet without being finished is put to the signer after this long. */
const UNFINISHED_MS = 3000;

export class TurnEngine {
  phase: Phase = "idle";
  turn: Turn | null = null;
  history: Turn[] = [];
  held = false;
  /** The meeting app has muted the signer, so nothing would be heard. */
  muted = false;
  /** The phrase the signer is fixing. Nothing more is said until they are done. */
  editing: string | null = null;
  options: TurnOptions;
  /** The last turn was ended because nothing new was read, though the camera still saw signing. */
  stalled = false;

  private signing = false;
  private signingSince: number | null = null;
  private awaitingFinal = false;
  private quietSince = 0;
  private speaking: string | null = null;
  /** The phrase the meeting is hearing. One that was only handed to the voice can still be stopped without a trace. */
  private sounding: string | null = null;
  private others = false;
  private othersSince: number | null = null;
  private lastStill = -Infinity;
  private stillCount = 0;
  private turnCount = 0;
  /** The meeting has heard the long announcement, which says that this is an AI translation. */
  disclosed = false;
  /** The voice was on hold when this turn began, or was put on hold since. The meeting may think nobody has the floor. */
  private unannounced = false;
  /** The signer said this turn isn't for the meeting. */
  private dropped = false;
  private readonly droppedItems = new Set<string>();
  /** Signing has begun and nothing of it was read yet. */
  private unread = false;
  /** Signing was dropped before anything of it was read. Its words may still come, and nothing says which signing they belong to. */
  private lost = false;
  private readonly unsure = new Set<string>();
  private readonly seen = new Set<string>();
  private lastItem = "";
  private itemSince = 0;
  private drafts: string[] = [];
  private lastSaid = "";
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

    // Signing went on in a new utterance and the old one was never finished. It must not block what comes after it.
    if (now - this.itemSince > UNFINISHED_MS) {
      for (const p of this.turn?.phrases ?? []) {
        if (p.voice !== "forming" || p.key.startsWith(`${this.lastItem}:`)) continue;
        p.locked = true; // the signer rules on these words, so they no longer change
        this.queue(p, now, "");
      }
    }

    const next = this.nextToSpeak(now);
    if (next) out.push(...this.speak(next));

    // By itself only while Turnlight may speak by itself. On hold or in "ask" mode the signer has a button for it.
    if (this.others && !this.speaking && !this.quiet && this.options.mode === "flow") {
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

  /** The phrase can now be heard. Until then it can still be stopped without a word. */
  started(key: string): void {
    const phrase = this.find(key);
    if (phrase) phrase.heard = true;
    this.sounding = key;
    this.lastSaid = key;
  }

  /** The voice is done with a phrase. `ok` is false when nothing could be said, for example because the credit ran out. */
  spoken(key: string, now: number, ok = true): void {
    const phrase = this.find(key);
    if (phrase?.voice === "speaking") {
      phrase.voice = ok ? "spoken" : "failed";
      if (ok) phrase.cut = false;
      else phrase.heard = phrase.cut; // nothing sounded now, but part of it may have before
    }
    if (this.speaking === key) this.speaking = null;
    this.sounding = null;
    this.quietSince = now;
  }

  /** Whether anyone else in the meeting is talking right now. */
  setOthersTalking(talking: boolean): void {
    this.others = talking;
  }

  /** "Say it": approve this phrase, and only this one. It still waits for the ones before it. Also tries again after a failure. */
  approve(key: string, now: number): void {
    const phrase = this.turn?.phrases.find((p) => p.key === key);
    if (phrase?.voice === "failed") phrase.voice = "waiting";
    if (phrase?.voice !== "waiting") return;
    phrase.speakAt = now;
    phrase.doubt = null;
  }

  /** "Ask them to wait": the signer's own choice, so it works on hold and in "ask" mode too. */
  askToWait(now: number): Effect[] {
    if (this.phase === "idle" || this.muted) return [];
    this.lastStill = now;
    this.unannounced = false;
    return [{ do: "cue", cue: "still" }];
  }

  /** "Not for the meeting": nothing from this turn is said, not even what is still being read. */
  drop(now: number): void {
    if (this.phase === "idle") return;
    this.dropped = true;
    this.droppedItems.add(this.lastItem);
    this.lost = this.unread;
    this.quietSince = now;
    for (const p of this.turn?.phrases ?? []) if (p.voice === "waiting") this.discard(p);
  }

  /** The signer typed something and it was said, so "that last part" now means something else. */
  typed(): void {
    this.lastSaid = "";
  }

  /** "Don't say it". Silent if the meeting hasn't heard the phrase; a spoken correction if it has, once the voice is free. */
  pull(key: string, now: number): Effect[] {
    const phrase = this.find(key);
    // A forming phrase can't be pulled: its text and id are still changing. Hold the voice instead.
    if (!phrase || phrase.voice === "forming") return [];
    // Already pulled: only a correction the meeting hasn't heard is left to do.
    if (phrase.voice === "pulled" && !(phrase.heard && (phrase.correction === null || phrase.correction === "failed"))) return [];
    const wasSpeaking = phrase.voice === "speaking";
    phrase.voice = "pulled";
    phrase.speakAt = null;
    this.quietSince = now;
    if (wasSpeaking) {
      phrase.cut ||= this.sounding === key;
      this.speaking = this.sounding = null;
    }
    const stop: Effect[] = wasSpeaking ? [{ do: "stop", key }] : [];
    if (!phrase.heard) return stop;
    if (this.quiet) {
      phrase.correction = "waiting";
      return stop;
    }
    return [...stop, this.takeBack(phrase)];
  }

  private takeBack(phrase: Phrase): Effect {
    phrase.correction = "saying";
    // "That last part" is only clear for the last thing said. Anything earlier is named.
    return phrase.key === this.lastSaid ? { do: "cue", cue: "correction", key: phrase.key } : { do: "take-back", key: phrase.key, text: phrase.cut ? null : phrase.text };
  }

  /** The spoken correction is over, or it couldn't be said. */
  corrected(key: string, ok: boolean): void {
    const phrase = this.find(key);
    if (phrase) phrase.correction = ok ? "said" : "failed";
  }

  /** Whether these words can be replaced now. What the meeting heard is corrected out loud, and that can't be done on hold. */
  canCorrect(key: string): boolean {
    const phrase = this.find(key);
    return Boolean(phrase && phrase.voice !== "forming" && (!this.quiet || (phrase.voice === "waiting" && !phrase.heard)));
  }

  /** Replace a phrase with the signer's own words. */
  correct(key: string, text: string, now: number): Effect[] {
    const words = text.trim();
    if (!words) return [];
    const phrase = this.find(key);
    if (!phrase || !this.canCorrect(key)) return [];
    this.edit(null, now);
    // Unheard words change without a sound. The same words again after a cut are no correction.
    const silent = !phrase.heard && phrase.voice === "waiting";
    const again = phrase.voice === "failed" && words === phrase.text;
    const out = silent || again ? [] : this.pull(key, now);
    phrase.original ??= phrase.text;
    phrase.text = words;
    phrase.doubt = null;
    if (phrase.voice === "waiting") {
      phrase.speakAt = now;
      return [];
    }
    phrase.voice = "speaking";
    phrase.heard = phrase.cut = false; // the new words haven't been
    this.sounding = null;
    this.speaking = phrase.key;
    out.push({ do: "speak", key: phrase.key, text: words, fix: true });
    return out;
  }

  /** "Fix" was opened (a key) or closed (null). */
  edit(key: string | null, now: number): Effect[] {
    if (this.editing === key) return [];
    this.editing = key;
    if (key) {
      // A phrase that was handed to the voice but hasn't sounded yet comes back.
      const next = this.turn?.phrases.find((p) => p.voice === "speaking" && p.key === this.speaking && p.key !== this.sounding);
      if (!next) return [];
      next.voice = "waiting";
      next.speakAt = now;
      this.speaking = null;
      return [{ do: "stop", key: next.key }];
    }
    // Back to where things were, with a fresh moment to stop each phrase.
    for (const p of this.turn?.phrases ?? []) {
      if (p.voice === "waiting" && p.speakAt !== null) p.speakAt = Math.max(p.speakAt, now + this.readingTime(p));
    }
    return [];
  }

  /** Hold or free the voice. While held, phrases collect but nothing is said. */
  setHeld(held: boolean, now: number): Effect[] {
    const was = this.quiet;
    this.held = held;
    return this.quiet === was ? [] : this.quietChanged(now);
  }

  setMuted(muted: boolean, now: number): Effect[] {
    const was = this.quiet;
    this.muted = muted;
    return this.quiet === was ? [] : this.quietChanged(now);
  }

  /** On hold, or muted in the meeting app: nothing is said. */
  get quiet(): boolean {
    return this.held || this.muted;
  }

  private quietChanged(now: number): Effect[] {
    const out: Effect[] = [];
    if (this.quiet) {
      // Everything stops, whatever it is. What was cut off is shown as not said, with a way to say it again.
      if (this.phase !== "idle") this.unannounced = true;
      out.push({ do: "stop", key: null });
      this.cutOff();
      for (const p of this.phrases()) if (p.correction === "saying") p.correction = "failed";
      const past = this.turn?.phrases.some((p) => p.key === this.speaking) ? undefined : this.find(this.speaking ?? "");
      if (past) past.voice = "failed";
      if (past) this.speaking = null;
    }
    if (!this.quiet && this.unannounced && !this.dropped && this.phase !== "idle") out.push(...this.announce());
    if (!this.quiet) for (const p of this.phrases()) if (p.correction === "waiting") out.push(this.takeBack(p));
    for (const p of this.turn?.phrases ?? []) {
      if (this.quiet && p.voice === "speaking") {
        p.voice = "waiting";
        this.speaking = null;
      }
      if (p.voice === "waiting") p.speakAt = this.dueAt(p, now);
    }
    return out;
  }

  setMode(mode: TurnOptions["mode"], now: number): void {
    this.options.mode = mode;
    for (const p of this.turn?.phrases ?? []) if (p.voice === "waiting") p.speakAt = this.dueAt(p, now);
  }

  /** The connection ended: drop anything still forming and give the floor back. */
  end(): Effect[] {
    this.signing = false;
    this.signingSince = null;
    this.awaitingFinal = this.unread = this.lost = false;
    this.editing = null;
    this.cutOff();
    this.spoken(this.speaking ?? "", 0, false);
    for (const p of this.phrases()) if (p.correction === "saying" || p.correction === "waiting") p.correction = "failed";
    const out: Effect[] = [{ do: "stop", key: null }, ...(this.phase === "idle" ? [] : this.release())];
    // The next session may use the same ids, a saved run always does.
    for (const ids of [this.droppedItems, this.unsure, this.seen]) ids.clear();
    this.lastItem = this.lastSaid = "";
    this.drafts = [];
    return out;
  }

  /** What is sounding stops now, so the meeting has only heard a part of it. */
  private cutOff(): void {
    const phrase = this.find(this.sounding ?? "");
    if (phrase?.voice === "speaking") phrase.cut = true;
    this.sounding = null;
  }

  // ---- internals ----

  private signingStarted(now: number): Effect[] {
    // What follows a dropped turn is a new turn, and the meeting may hear it.
    const over = this.phase === "finishing" && this.dropped ? this.release() : [];
    if (!this.signing) {
      this.signing = this.unread = true;
      this.signingSince = now;
    }
    if (this.phase === "finishing") {
      // Same turn goes on: no second announcement.
      this.phase = "signing";
      this.awaitingFinal = false;
    }
    return over;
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
    this.dropped = false;
    this.unannounced = true;
    return this.quiet ? [] : this.announce();
  }

  private announce(): Effect[] {
    this.unannounced = false;
    return [{ do: "cue", cue: this.disclosed ? "claim" : "claim-first" }];
  }

  private release(): Effect[] {
    for (const p of this.turn?.phrases ?? []) if (p.voice === "waiting" || p.voice === "forming") this.discard(p);
    if (this.turn && this.turn.phrases.length > 0) this.history.push(this.turn);
    const quiet = this.unannounced;
    if (!this.dropped) this.lost = false; // a whole turn has passed since
    this.unannounced = this.dropped = false;
    this.turn = null;
    this.phase = "idle";
    this.speaking = this.sounding = null;
    return [{ do: "release", quiet }];
  }

  private transcript(itemId: string, segments: Segment[], done: boolean, now: number): Effect[] {
    if (!this.seen.has(itemId)) {
      this.seen.add(itemId);
      this.unread = false;
      if (this.lost && !this.dropped) {
        // The words of the dropped signing, or of what came after it? If nothing came after it, they are the dropped ones.
        // Otherwise nothing tells them apart, so everything in this turn needs a yes.
        (this.phase === "idle" && !this.signing ? this.droppedItems : this.unsure).add(itemId);
      }
      if (this.dropped) this.lost = false;
    }
    if (this.droppedItems.has(itemId) && !this.dropped) return []; // the rest of something that wasn't for the meeting
    const out: Effect[] = [];
    // If the final text comes after the turn was given up, only what wasn't said yet is new.
    const past = this.history.flatMap((t) => t.phrases).filter((p) => p.locked && p.key.startsWith(`${itemId}:`));
    const words = segments.filter((s) => s.text.trim() !== "" && !past.some((p) => p.segmentId === s.id || p.start === s.start));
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
    if (itemId !== this.lastItem) {
      this.drafts = [];
      this.itemSince = now;
    }
    const drafts = this.drafts;
    const texts = words.map((s) => s.text);
    /** An earlier draft of these words that said something else, newest first. */
    const doubtAbout = (s: Segment) =>
      drafts.map((draft) => partOf(draft, texts, words.indexOf(s))).find((draft) => disagree(draft, s.text)) ?? (this.unsure.has(itemId) ? "" : null);
    if (text !== this.lastText) this.changedAt = now;
    this.lastText = text;
    this.lastItem = itemId;
    if (this.dropped) this.droppedItems.add(itemId);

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
          if (known.voice === "forming") this.queue(known, now, doubtAbout(s));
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
          cut: false,
          voice: "forming",
          speakAt: null,
          doubt: null,
          correction: null,
        };
        if (locked) this.queue(phrase, now, doubtAbout(s));
        next.push(phrase);
      }
    }
    this.drafts = [text, ...drafts].slice(0, DRAFTS);
    // Final phrases never change, so one that is missing from an update is kept, never said twice and never lost.
    const missing = mine.filter((p) => p.locked && !next.includes(p));
    this.turn.phrases = [...others, ...missing, ...next];

    if (done) {
      this.awaitingFinal = false;
      if (!this.signing) this.phase = "finishing";
    }
    return out;
  }

  private queue(phrase: Phrase, now: number, doubt: string | null): void {
    if (this.dropped) return this.discard(phrase);
    phrase.voice = "waiting";
    phrase.doubt = doubt;
    phrase.speakAt = this.dueAt(phrase, now);
  }

  private discard(phrase: Phrase): void {
    phrase.voice = "pulled";
    phrase.speakAt = null;
  }

  private dueAt(phrase: Phrase, now: number): number | null {
    return this.quiet || phrase.doubt !== null || this.options.mode === "ask" ? null : now + this.readingTime(phrase);
  }

  private readingTime(phrase: Phrase): number {
    return this.options.graceMs + this.options.perWordMs * phrase.text.trim().split(/\s+/).length;
  }

  /** Phrases are spoken strictly in order, one at a time. */
  private nextToSpeak(now: number): Phrase | null {
    if (this.speaking || this.quiet || this.editing) return null;
    const first = this.turn?.phrases.find((p) => p.voice === "waiting" || p.voice === "forming");
    return first?.voice === "waiting" && first.speakAt !== null && first.speakAt <= now ? first : null;
  }

  private speak(phrase: Phrase): Effect[] {
    phrase.voice = "speaking";
    phrase.speakAt = null;
    this.sounding = null;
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

  private phrases(): Phrase[] {
    return [...this.history.flatMap((t) => t.phrases), ...(this.turn?.phrases ?? [])];
  }

  private find(key: string): Phrase | undefined {
    return this.turn?.phrases.find((p) => p.key === key) ?? this.phrases().find((p) => p.key === key);
  }
}
