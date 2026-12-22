// A saved run: every event the API sent while the sample signer signed, with its time, and the sound of every line spoken.
// It stands in when there is no credit left, so a visitor still sees what the real API read. `npm run check:live` makes it.

import type { Session, SessionHandlers } from "./session.ts";
import type { ServerEvent } from "./types.ts";

export interface Recording {
  /** Only "sign-speak" may be shown as a real run. */
  source: "sign-speak" | "mock";
  /** When it was recorded, as an ISO date. */
  when: string;
  /** The name that was spoken in this run. */
  name: string;
  /** For each sample line: the events, in milliseconds from the moment the signer started it. */
  lines: { at: number; event: ServerEvent }[][];
  /** The sound file for each spoken text. */
  speech: Record<string, string>;
}

export class SavedSession implements Session {
  readonly callId = null;
  private readonly recording: Recording;
  private readonly handlers: SessionHandlers;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(recording: Recording, handlers: SessionHandlers) {
    this.recording = recording;
    this.handlers = handlers;
    this.later(0, () => handlers.onStatus("live"));
  }

  play(line: number): void {
    for (const { at, event } of this.recording.lines[line] ?? []) this.later(at, () => this.handlers.onEvent(event));
  }

  startSigning(): void {}
  stopSigning(): void {}

  close(): void {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }

  private later(ms: number, run: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      run();
    }, ms);
    this.timers.add(timer);
  }
}
