// The voice: speaks into the meeting's microphone, one line at a time.
// Everything audible goes to `output` (what the meeting hears). `monitor` also plays it here, for hearing testers.

export type FetchSpeech = (text: string) => Promise<ArrayBuffer>;

/** The two notes that end a turn, as a caption. */
export const CHIME = "(two soft notes: the turn is over)";

interface Line {
  text: string | null; // null is the "your turn" chime
  /** Lets this one line be stopped, whether it is being said or still waiting behind another. */
  key?: string;
  stopped?: boolean;
  /** Asked at the last moment, when the sound is ready: may this still be said? */
  allowed?: () => boolean;
  onStart?: () => void;
  onEnd?: (ok: boolean) => void;
  /** Runs instead of `onEnd` when the line was stopped, for whoever didn't stop it. */
  onStop?: () => void;
}

export class VoiceQueue {
  readonly context: AudioContext;
  readonly output: GainNode;
  /** Loudness of the voice right now, 0 to 1, so a Deaf user can see that the meeting is being spoken to. */
  level = 0;
  /** The line being said, or null. */
  current: string | null = null;
  onError: (message: string) => void = () => {};
  /** Runs as each line starts to sound, so it can also be shown as a caption. */
  onSay: (text: string) => void = () => {};
  /** Runs when a line was cut off while it sounded. `said` is how much of it was heard, from 0 to 1. */
  onCut: (text: string, said: number) => void = () => {};

  private readonly fetchSpeech: FetchSpeech;
  private readonly cache = new Map<string, Promise<AudioBuffer>>();
  private readonly queue: Line[] = [];
  private readonly meter: AnalyserNode;
  private readonly samples: Float32Array<ArrayBuffer>;
  private source: AudioScheduledSourceNode | null = null;
  private busy = false;
  private line: Line | null = null;

  constructor(context: AudioContext, fetchSpeech: FetchSpeech) {
    this.context = context;
    this.fetchSpeech = fetchSpeech;
    this.output = context.createGain();
    this.meter = context.createAnalyser();
    this.meter.fftSize = 512;
    this.samples = new Float32Array(this.meter.fftSize);
    this.output.connect(this.meter);
  }

  /** Fetch a line ahead of time so it can be said without a network wait. */
  prepare(text: string): Promise<boolean> {
    return this.load(text).then(
      () => true,
      () => false,
    );
  }

  say(text: string, line: Omit<Line, "text" | "stopped"> = {}): void {
    void this.prepare(text);
    this.queue.push({ ...line, text });
    void this.run();
  }

  chime(): void {
    this.queue.push({ text: null });
    void this.run();
  }

  /** Stop the lines with this key, or everything. */
  stop(key?: string): void {
    for (const line of this.line ? [this.line, ...this.queue] : this.queue) {
      if (key !== undefined && line.key !== key) continue;
      line.stopped = true;
      if (line === this.line) this.source?.stop();
    }
  }

  /** Drop recorded lines, for example when the signer picks another voice. */
  forget(): void {
    this.cache.clear();
  }

  /** Something is being said, fetched or waiting to be said. */
  get talking(): boolean {
    return this.busy;
  }

  readLevel(): number {
    this.meter.getFloatTimeDomainData(this.samples);
    this.level = rms(this.samples);
    return this.level;
  }

  private load(text: string): Promise<AudioBuffer> {
    let buffer = this.cache.get(text);
    if (!buffer) {
      buffer = this.fetchSpeech(text).then((bytes) => this.context.decodeAudioData(bytes));
      this.cache.set(text, buffer);
      buffer.catch(() => this.cache.delete(text));
    }
    return buffer;
  }

  private async run(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    for (let line = this.queue.shift(); line; line = this.queue.shift()) {
      if (line.stopped) {
        line.onStop?.();
        continue;
      }
      this.line = line;
      let ok = true;
      try {
        const buffer = line.text === null ? null : await this.load(line.text);
        if (line.allowed?.() === false) line.stopped = true;
        if (!line.stopped) {
          this.current = line.text;
          line.onStart?.();
          this.onSay(line.text ?? CHIME);
          if (!buffer) await this.playChime();
          else {
            const said = await this.play(buffer);
            if (line.stopped) this.onCut(line.text!, said);
          }
        }
      } catch (error) {
        ok = false;
        if (!line.stopped) this.onError(error instanceof Error ? error.message : String(error));
      }
      this.current = null;
      this.line = null;
      if (line.stopped) line.onStop?.();
      else line.onEnd?.(ok);
    }
    this.busy = false;
  }

  /** Resolves with how much of it was played, from 0 to 1. */
  private async play(buffer: AudioBuffer): Promise<number> {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.output);
    const from = this.context.currentTime;
    await this.finish(source, () => source.start());
    return (this.context.currentTime - from) / buffer.duration;
  }

  /** Two soft falling notes: the floor is open again. */
  private playChime(): Promise<void> {
    const at = this.context.currentTime + 0.02;
    const gain = this.context.createGain();
    const tone = this.context.createOscillator();
    tone.type = "sine";
    tone.frequency.setValueAtTime(660, at);
    tone.frequency.setValueAtTime(523, at + 0.14);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.12, at + 0.02);
    gain.gain.setValueAtTime(0.12, at + 0.24);
    gain.gain.linearRampToValueAtTime(0, at + 0.34);
    tone.connect(gain).connect(this.output);
    return this.finish(tone, () => {
      tone.start(at);
      tone.stop(at + 0.36);
    });
  }

  private finish(source: AudioScheduledSourceNode, start: () => void): Promise<void> {
    this.source = source;
    return new Promise((resolve) => {
      source.onended = () => {
        if (this.source === source) this.source = null;
        source.disconnect();
        resolve();
      };
      start();
    });
  }
}

export function rms(samples: Float32Array): number {
  let sum = 0;
  for (const v of samples) sum += v * v;
  return Math.sqrt(sum / samples.length);
}
