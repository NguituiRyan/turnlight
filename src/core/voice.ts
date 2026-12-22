// The voice: speaks into the meeting's microphone, one line at a time.
// Everything audible goes to `output` (what the meeting hears). `monitor` also plays it here, for hearing testers.

export type FetchSpeech = (text: string) => Promise<ArrayBuffer>;

interface Line {
  text: string | null; // null is the "your turn" chime
  onStart?: () => void;
  onEnd?: (ok: boolean) => void;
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

  private readonly fetchSpeech: FetchSpeech;
  private readonly cache = new Map<string, Promise<AudioBuffer>>();
  private readonly queue: Line[] = [];
  private readonly meter: AnalyserNode;
  private readonly samples: Float32Array<ArrayBuffer>;
  private source: AudioScheduledSourceNode | null = null;
  private busy = false;
  private generation = 0;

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

  say(text: string, onEnd?: (ok: boolean) => void, onStart?: () => void): void {
    void this.prepare(text);
    this.queue.push({ text, onStart, onEnd });
    void this.run();
  }

  chime(): void {
    this.queue.push({ text: null });
    void this.run();
  }

  /** Stop the line being said now. Lines behind it still play. */
  stop(): void {
    this.generation += 1;
    this.source?.stop();
  }

  clear(): void {
    this.queue.length = 0;
    this.stop();
  }

  /** Drop recorded lines, for example when the signer picks another voice. */
  forget(): void {
    this.cache.clear();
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
      const generation = this.generation;
      let ok = false;
      try {
        if (line.text === null) {
          await this.playChime();
          ok = true;
        } else {
          const buffer = await this.load(line.text);
          if (generation === this.generation) {
            this.current = line.text;
            line.onStart?.();
            this.onSay(line.text);
            await this.play(buffer);
            ok = generation === this.generation;
          }
        }
      } catch (error) {
        this.onError(error instanceof Error ? error.message : String(error));
      }
      this.current = null;
      line.onEnd?.(ok);
    }
    this.busy = false;
  }

  private play(buffer: AudioBuffer): Promise<void> {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.output);
    return this.finish(source, () => source.start());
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
