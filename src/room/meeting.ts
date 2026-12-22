// The practice meeting: two recorded voices, and the same rule real meeting apps use to pick who is on screen:
// whoever makes sound. The rule runs on the actual audio, so the signer's tile lights up only if their microphone does.

import { replies, talk, type MeetingLine } from "../core/script.ts";
import { rms } from "../core/voice.ts";

export type Person = "You" | "Ben" | "Chloe";
export interface Caption {
  who: Person | "Turnlight";
  text: string;
  /** Signed, not said: nobody who isn't looking at that tile knows about it. */
  signed?: boolean;
}

const LOUD = 0.012;
const HOLD_MS = 700;
/** How long the signer must be the active speaker before Ben and Chloe stop. Scripted, like the rest of what they do. */
const NOTICE_MS = 600;

export class PracticeMeeting {
  active: Person | null = null;
  captions: Caption[] = [];
  playing = false;
  onChange: () => void = () => {};

  private readonly context: AudioContext;
  private readonly people: Record<Person, { analyser: AnalyserNode; heardAt: number }>;
  private readonly samples = new Float32Array(512);
  private readonly clips = new Map<string, Promise<AudioBuffer>>();
  private source: AudioBufferSourceNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private activeSince = 0;
  private next = 0;
  private run = 0;

  /** `you` is the signer's microphone, exactly as the meeting would get it. */
  constructor(context: AudioContext, you: AudioNode) {
    this.context = context;
    const analyser = () => Object.assign(context.createAnalyser(), { fftSize: 512 });
    this.people = {
      You: { analyser: analyser(), heardAt: -Infinity },
      Ben: { analyser: analyser(), heardAt: -Infinity },
      Chloe: { analyser: analyser(), heardAt: -Infinity },
    };
    you.connect(this.people.You.analyser);
    for (const p of Object.values(this.people)) p.analyser.connect(context.destination);
  }

  load(): Promise<unknown> {
    return Promise.all([...talk, ...replies].map((line) => this.clip(line.id)));
  }

  /** Whether Ben or Chloe is talking right now. */
  get othersTalking(): boolean {
    return performance.now() - Math.max(this.people.Ben.heardAt, this.people.Chloe.heardAt) < 250;
  }

  /** Ben and Chloe talk until they reach the end, or until they notice the signer. Resolves to whether they noticed. */
  async discuss(onLine?: (line: MeetingLine) => void): Promise<"finished" | "noticed" | "stopped"> {
    const run = this.begin();
    for (const [i, line] of talk.entries()) {
      onLine?.(line);
      this.next = i + 1;
      await this.speak(line, () => run === this.run && !this.noticed());
      if (run !== this.run) return "stopped";
      if (this.noticed()) return "noticed";
      await wait(350);
      if (run !== this.run) return "stopped";
      if (this.noticed()) return "noticed";
    }
    return "finished";
  }

  /** Someone goes on talking while the signer's words are still being read. Stops once the light has come back to the signer. */
  async cutIn(): Promise<void> {
    const line = talk[Math.min(this.next, talk.length - 1)]!;
    const run = this.begin();
    const from = performance.now();
    const back = () => this.active === "You" && this.activeSince > from && performance.now() - this.activeSince > NOTICE_MS;
    await this.speak(line, () => run === this.run && !back());
  }

  async reply(index: number): Promise<void> {
    const line = replies[index];
    if (!line) return;
    const run = this.begin();
    await this.speak(line, () => run === this.run);
  }

  hear(caption: Caption): void {
    this.captions = [...this.captions, caption].slice(-30);
    this.onChange();
  }

  /** The last line with this text was cut off, so its caption must not claim that all of it was said. */
  cutOff(text: string, said: number): void {
    const caption = this.captions.findLast((c) => c.text === text && !c.signed);
    if (!caption || said >= 0.95) return;
    const words = text.split(" ");
    const cut = { ...caption, text: `${words.slice(0, Math.max(1, Math.round(said * words.length))).join(" ")} \u2026` };
    this.captions = this.captions.map((c) => (c === caption ? cut : c));
    this.onChange();
  }

  stop(): void {
    this.run += 1;
    this.playing = false;
    this.source?.stop();
    this.onChange();
  }

  reset(): void {
    this.stop();
    this.captions = [];
    this.active = null;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.onChange();
  }

  private begin(): number {
    this.playing = true;
    this.timer ??= setInterval(() => this.listen(), 50);
    return ++this.run;
  }

  private noticed(): boolean {
    return this.active === "You" && performance.now() - this.activeSince > NOTICE_MS;
  }

  /** Active speaker: the loudest person above the noise floor. The light stays on them until someone else makes sound, as in speaker view. */
  private listen(): void {
    const now = performance.now();
    let loudest: Person | null = null;
    let best = LOUD;
    for (const [name, p] of Object.entries(this.people) as [Person, (typeof this.people)[Person]][]) {
      p.analyser.getFloatTimeDomainData(this.samples);
      const level = rms(this.samples);
      if (level > LOUD) p.heardAt = now;
      // The signer's announcement wins a tie, as a new voice does when others trail off.
      const weight = name === "You" ? level * 1.5 : level;
      if (weight > best) {
        best = weight;
        loudest = name;
      }
    }
    let next = this.active;
    if (loudest && loudest !== this.active && (!this.active || now - this.people[this.active].heardAt > HOLD_MS || loudest === "You")) next = loudest;
    if (next !== this.active) {
      this.active = next;
      this.activeSince = now;
      this.onChange();
    }
  }

  private clip(id: string): Promise<AudioBuffer> {
    let clip = this.clips.get(id);
    if (!clip) {
      clip = fetch(`/voices/${id}.mp3`)
        .then((r) => r.arrayBuffer())
        .then((bytes) => this.context.decodeAudioData(bytes));
      this.clips.set(id, clip);
    }
    return clip;
  }

  private async speak(line: MeetingLine, goOn: () => boolean): Promise<void> {
    const buffer = await this.clip(line.id);
    if (!goOn()) return;
    this.hear({ who: line.who, text: line.text });
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.people[line.who].analyser);
    this.source = source;
    const watch = setInterval(() => {
      if (!goOn()) source.stop();
    }, 60);
    const from = this.context.currentTime;
    await new Promise<void>((resolve) => {
      source.onended = () => resolve();
      source.start();
    });
    clearInterval(watch);
    this.cutOff(line.text, (this.context.currentTime - from) / buffer.duration);
    source.disconnect();
  }
}

export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
