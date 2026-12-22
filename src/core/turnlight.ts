// Ties the pieces together: Sign-Speak session -> turn engine -> voice in the meeting's microphone.

import { cueText } from "./script.ts";
import { SavedSession, type Recording } from "./recording.ts";
import { SignSession, type Session, type SessionHandlers, type SessionStatus } from "./session.ts";
import { TurnEngine, type Cue, type Effect, type Phase, type Phrase } from "./turn.ts";
import type { Pace, SessionGrant, Trigger, Voice } from "./types.ts";
import { CHIME, VoiceQueue } from "./voice.ts";

/** How requests reach Turnlight's server. The web page uses fetch; the add-on goes through its background worker. */
export interface Api {
  json<T>(path: string, body: unknown): Promise<T>;
  audio(path: string, body: unknown): Promise<ArrayBuffer>;
}

export interface Settings {
  name: string;
  voice: Voice;
  trigger: Trigger;
  pace: Pace;
  mode: "flow" | "ask";
  /** How long the signer has to stop a phrase before it is said, in milliseconds. */
  pause: number;
  code: string;
}

export const defaultSettings: Settings = {
  name: "Sam",
  voice: "default-female",
  trigger: "hands-free",
  pause: 1200,
  pace: "careful", // it speaks in someone's name, so the model Sign-Speak rates as more accurate comes first
  mode: "flow",
  code: "",
};

export interface TurnTiming {
  turn: number;
  /** From Sign-Speak's "signing" event to the first sound in the meeting. */
  floorMs: number | null;
  /** From the same moment to the first translated phrase being spoken. */
  firstPhraseMs: number | null;
}

export type Status = "off" | SessionStatus;

const GRACE_AT_END_MS = 60_000;
/** People read English silently at about 240 words a minute (Brysbaert 2019). The fixed part of the pause comes on top. */
const READING_MS_PER_WORD = 250;
const DISCLOSE_AGAIN_MS = 5 * 60_000;
const PICTURES_EVERY_MS = 2000;
const FEW_PICTURES = 24;

export class Turnlight {
  readonly engine = new TurnEngine();
  readonly voice: VoiceQueue;
  settings: Settings;
  status: Status = "off";
  detail = "";
  mock = false;
  /** Seconds of signing billed so far, as Sign-Speak reports it. */
  billedSeconds = 0;
  timings: TurnTiming[] = [];
  signingByHand = false;
  /** What the signer typed and the meeting heard to the end, in this session. */
  typedLines: string[] = [];
  /** Set while the voice isn't getting through. The signer can't hear that it is silent, so the panel must say it. */
  voiceProblem = "";
  /** The saved run being played, instead of a live call. */
  saved: Recording | null = null;

  private readonly api: Api;
  private readonly listeners = new Set<() => void>();
  private grant: SessionGrant | null = null;
  private session: Session | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private endsAt = Infinity;
  private signedAt: number | null = null;
  private run = 0;
  private readonly fetched = new Set<string>();
  private readonly ownLines = new Set<string>();
  /** Pictures a second that reach Sign-Speak. We ask for 30. */
  pictureRate: number | null = null;
  private pictures: { count: number; at: number } | null = null;
  private picturesDue = 0;
  private slowChecks = 0;
  private disclosedAt = 0;

  constructor(api: Api, context: AudioContext, settings: Partial<Settings> = {}) {
    this.api = api;
    this.settings = { ...defaultSettings, ...settings };
    this.voice = new VoiceQueue(context, (text) => this.fetchSpeech(text));
    this.voice.onError = (message) => {
      this.voiceProblem = `The meeting didn't hear that. ${message}`;
      this.changed();
    };
  }

  /** Takes effect at the next start. */
  configure(settings: Settings): void {
    this.settings = { ...settings };
  }

  /** Runs when anything the signer can see has changed. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The signer's state in one word, for the panel and for the add-on's button. */
  get look(): "off" | "muted" | "held" | "ask" | Phase {
    const { engine } = this;
    if (this.status !== "live") return "off";
    if (engine.muted) return "muted";
    if (engine.held || engine.dropped) return "held";
    return engine.asking ? "ask" : engine.phase;
  }

  /** Seconds until the session is paused to save credit. */
  get secondsLeft(): number {
    return Math.max(0, Math.round((this.endsAt - performance.now()) / 1000));
  }

  /** Live readings got worse in our runs when fewer pictures went out, so the signer is told. */
  get tooFewPictures(): boolean {
    return this.slowChecks >= 2;
  }

  get callId(): string | null {
    return this.session?.callId ?? null;
  }

  get mockOrigin(): string | null {
    return this.grant?.mock ? new URL(this.grant.apiBase).origin : null;
  }

  /** Opens a live call, or plays a saved run through the same steps. */
  async start(camera: MediaStreamTrack, saved: Recording | null = null): Promise<void> {
    this.stop();
    const run = ++this.run;
    this.engine.options.mode = this.settings.mode;
    this.engine.options.graceMs = this.settings.pause;
    this.engine.options.perWordMs = READING_MS_PER_WORD;
    this.saved = saved;
    this.voiceProblem = "";
    this.pictures = this.pictureRate = null;
    this.slowChecks = 0;
    this.typedLines = [];
    // A new meeting: nobody in it has heard the AI notice, and a hold from the last one is over.
    this.engine.disclosed = this.engine.held = false;
    this.setStatus("connecting");
    try {
      const { trigger, pace, code } = this.settings;
      const grant = saved ? null : await this.api.json<SessionGrant>("/api/session", { trigger, pace, code });
      if (run !== this.run) return;
      this.grant = grant;
      this.mock = saved ? saved.source === "mock" : grant!.mock;
      this.voice.forget();
      this.fetched.clear();
      // Fetch the announcements now, so taking the floor never waits for the network.
      for (const cue of ["claim-first", "claim", "still", "correction"] as const) void this.voice.prepare(this.cue(cue));
      const handlers: SessionHandlers = {
        onEvent: (event) => {
          if (run !== this.run) return;
          if (event.type === "usage.update") this.billedSeconds = event.usage.input_seconds;
          if (event.type === "error" && !event.fatal) this.detail = event.error.message;
          const signing = event.type === "slr.started" || (event.type === "sign_activity_detection.activity" && event.state === "signing");
          if (signing && this.engine.phase === "idle") this.signedAt = performance.now();
          this.apply(this.engine.onEvent(event, performance.now()));
          this.changed();
        },
        onStatus: (status, detail) => {
          if (run !== this.run) return;
          if (status === "live") this.endsAt = performance.now() + (grant?.maxMinutes ?? 10) * 60_000;
          if (status === "ended") this.finish(detail ?? "");
          else this.setStatus(status, detail);
        },
      };
      const session = saved ? new SavedSession(saved, handlers) : await SignSession.open(grant!, camera, handlers);
      if (run !== this.run) return session.close();
      this.session = session;
      this.timer = setInterval(() => this.tick(), 100);
    } catch (error) {
      if (run !== this.run) return;
      this.finish(error instanceof Error ? error.message : String(error));
      throw error;
    }
  }

  stop(reason = ""): void {
    this.run += 1;
    this.session?.close();
    if (this.status !== "off") this.finish(reason);
  }

  /** Whether anyone else is talking. Ignored while the voice speaks: people need a moment to hear it and stop. */
  setOthersTalking(talking: boolean): void {
    this.engine.setOthersTalking(talking && this.voice.current === null);
  }

  // ---- what the signer can do ----

  /** Manual mode: press when you start signing, press again when you are done. */
  toggleSigning(): void {
    if (this.status !== "live") return;
    this.signingByHand = !this.signingByHand;
    if (this.signingByHand) this.session?.startSigning();
    else this.session?.stopSigning();
    this.changed();
  }

  /** Saved runs only: the sample signer starts this line now. */
  replay(line: number, again = false): void {
    if (this.session instanceof SavedSession) this.session.play(line, again);
  }

  /** Holding also stops what the signer typed, and it does so again if the voice was on hold already. */
  hold(held: boolean): void {
    this.apply(this.engine.setHeld(held, performance.now()));
    if (held) this.voice.stop();
    this.changed();
  }

  setMode(mode: Settings["mode"]): void {
    this.settings.mode = mode;
    this.apply(this.engine.setMode(mode, performance.now()));
    this.changed();
  }

  approve(key: string): void {
    this.engine.approve(key, performance.now());
    this.changed();
  }

  pull(key: string): void {
    this.apply(this.engine.pull(key, performance.now()));
    this.changed();
  }

  /** "Fix" opened on a phrase, or closed again. The voice waits meanwhile. */
  edit(key: string | null): void {
    this.apply(this.engine.edit(key, performance.now()));
    this.changed();
  }

  askToWait(): void {
    this.apply(this.engine.askToWait(performance.now()));
    this.changed();
  }

  /** This turn was for someone in the room, not for the meeting. */
  drop(): void {
    this.engine.drop(performance.now());
    this.changed();
  }

  /** The meeting app muted or unmuted the signer. */
  setMuted(muted: boolean): void {
    this.apply(this.engine.setMuted(muted, performance.now()));
  }

  /** Words the signer typed: for a name, a number, or a sentence that was read wrong. False if they can't be said now. */
  sayTyped(text: string): boolean {
    const words = text.trim();
    if (!words || this.status !== "live" || this.engine.muted) return false;
    const { engine } = this;
    engine.typing += 1;
    this.voice.say(words, {
      onStart: () => {
        engine.typed();
        this.voiceProblem = "";
      },
      onEnd: (ok) => {
        engine.typing -= 1;
        if (ok) this.typedLines.push(words);
      },
      onStop: () => {
        engine.typing -= 1;
        // The signer didn't stop it: the meeting app did.
        if (engine.muted) this.voiceProblem = `You were muted before the meeting heard all of "${words}". Type it again.`;
      },
    });
    return true;
  }

  /** False if it can't be done now, because the voice is on hold or muted. Nothing is lost then. */
  correct(phrase: Phrase, words: string, tellSignSpeak: boolean): boolean {
    if (!this.engine.canCorrect(phrase.key)) return false;
    const effects = this.engine.correct(phrase.key, words, performance.now());
    this.apply(effects);
    this.changed();
    if (tellSignSpeak && this.grant && words.trim()) {
      void this.api
        .json("/api/feedback", { segment_id: phrase.segmentId, rating: "bad", correction: words.trim(), pass: this.grant.pass })
        .catch(() => {});
    }
    return true;
  }

  // ---- internals ----

  /** Whether this line is Turnlight speaking about the signer, and not the signer's own words. */
  isOwn(text: string): boolean {
    return text === CHIME || this.ownLines.has(text);
  }

  private cue(cue: Cue): string {
    return this.own(cueText(cue, this.name));
  }

  private get name(): string {
    return this.settings.name.trim() || "Someone";
  }

  /** Marks a line as Turnlight's own. It is said in the other voice, so nobody takes it for the signer's words. */
  private own(text: string): string {
    this.ownLines.add(text);
    return text;
  }

  private async fetchSpeech(text: string): Promise<ArrayBuffer> {
    if (this.saved) {
      const file = this.saved.speech[text];
      if (!file) throw new Error("A saved run can't say new words.");
      return (await fetch(file)).arrayBuffer();
    }
    const { voice } = this.settings;
    const other = voice === "default-male" ? "default-female" : "default-male";
    return this.api.audio("/api/speech", { text, voice: this.ownLines.has(text) ? other : voice, pass: this.grant?.pass });
  }

  private tick(): void {
    const now = performance.now();
    // People join late, so "you will hear an AI translation" is said again after a while.
    if (this.engine.phase === "idle" && now - this.disclosedAt > DISCLOSE_AGAIN_MS) this.engine.disclosed = false;
    this.apply(this.engine.tick(now));
    // Fetch each phrase during the pause before it is spoken, so the meeting doesn't wait for the network as well.
    for (const phrase of this.engine.turn?.phrases ?? []) {
      if (phrase.voice !== "waiting" || phrase.speakAt === null || this.fetched.has(phrase.text)) continue;
      this.fetched.add(phrase.text);
      void this.voice.prepare(phrase.text);
    }
    this.voice.readLevel();
    if (now >= this.picturesDue && this.session instanceof SignSession) {
      this.picturesDue = now + PICTURES_EVERY_MS;
      void this.countPictures(this.session);
    }
    // A turn may finish first, but a tab left open with an unanswered phrase must not keep a place from others.
    if (now > this.endsAt + (this.engine.phase === "idle" ? 0 : GRACE_AT_END_MS)) {
      this.stop(`Paused after ${this.grant?.maxMinutes} minutes to save credit. Start again to go on.`);
      return;
    }
    this.changed();
  }

  private async countPictures(session: SignSession): Promise<void> {
    const now = await session.picturesSent().catch(() => null);
    if (!now || session !== this.session) return;
    const before = this.pictures;
    this.pictures = now;
    if (!before || now.at <= before.at) return;
    this.pictureRate = Math.round(((now.count - before.count) * 1000) / (now.at - before.at));
    this.slowChecks = this.pictureRate < FEW_PICTURES ? this.slowChecks + 1 : 0;
  }

  private apply(effects: Effect[]): void {
    for (const effect of effects) {
      switch (effect.do) {
        case "cue":
          this.sayCue(effect.cue, effect.key);
          break;
        case "speak": {
          const stamp = effect.fix ? null : this.stamp("firstPhraseMs");
          this.voice.say(effect.text, {
            key: effect.key,
            allowed: () => this.engine.allows(effect.key),
            onStart: () => {
              this.engine.started(effect.key);
              stamp?.();
            },
            onEnd: (ok) => this.engine.spoken(effect.key, performance.now(), ok),
          });
          break;
        }
        case "take-back":
          // A saved run has only the words it was saved with.
          if (this.saved) this.sayCue("correction", effect.key);
          else
            this.voice.say(this.own(effect.text === null ? "Correction. Please ignore the sentence that was cut off." : `Correction. ${this.name} did not say: ${effect.text}`), {
              onEnd: (ok) => this.engine.corrected(effect.key, ok),
            });
          break;
        case "stop":
          this.voice.stop(effect.key ?? undefined);
          break;
        case "finish":
          this.session?.stopSigning();
          break;
        case "release":
          if (!effect.quiet) this.voice.chime();
          this.signedAt = null;
          break;
      }
    }
  }

  private sayCue(cue: Cue, phrase?: string): void {
    const claim = cue === "claim-first" || cue === "claim";
    this.voice.say(this.cue(cue), {
      key: cue, // the engine calls back "still" by this name
      onStart: claim ? this.stamp("floorMs") : undefined,
      onEnd: (ok) => {
        if (phrase) this.engine.corrected(phrase, ok);
        if (cue !== "claim-first" || !ok) return;
        this.engine.disclosed = true;
        this.disclosedAt = performance.now();
      },
    });
  }

  private stamp(field: "floorMs" | "firstPhraseMs"): () => void {
    const from = this.signedAt;
    const turn = this.engine.turn?.id ?? 0;
    return () => {
      let timing = this.timings.find((t) => t.turn === turn);
      this.voiceProblem = "";
      if (!timing) this.timings.push((timing = { turn, floorMs: null, firstPhraseMs: null }));
      if (from !== null) timing[field] ??= Math.round(performance.now() - from);
    };
  }

  private finish(detail: string): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.session = null;
    this.signingByHand = false;
    this.endsAt = Infinity;
    this.voice.stop(); // typed words and corrections too, whatever the turn engine knows of
    this.apply(this.engine.end());
    this.setStatus("off", detail);
  }

  private setStatus(status: Status, detail = ""): void {
    this.status = status;
    this.detail = detail;
    this.changed();
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}

/** Requests straight from a web page. */
export function webApi(origin = ""): Api {
  const post = async (path: string, body: unknown) => {
    const response = await fetch(origin + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (response.ok) return response;
    const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new Error(payload?.error?.message ?? `The server answered ${response.status}.`);
  };
  return {
    json: async <T>(path: string, body: unknown) => (await post(path, body)).json() as Promise<T>,
    audio: async (path, body) => (await post(path, body)).arrayBuffer(),
  };
}
