// Keeps every event Sign-Speak sends, with its time, and how many pictures a second really went out.
import type { Page } from "playwright-core";
import type { ServerEvent } from "../../src/core/types.ts";

export interface Timed {
  at: number;
  event: ServerEvent;
}
type Kept = { events: Timed[]; pictures: number[] };

/** Call before the page opens. */
export async function keepEvents(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const kept = Object.assign(window as unknown as Kept, { events: [] as Timed[], pictures: [] as number[] });
    const make = RTCPeerConnection.prototype.createDataChannel;
    RTCPeerConnection.prototype.createDataChannel = function (...args) {
      let before = { n: 0, at: 0 };
      setInterval(async () => {
        for (const s of (await this.getStats()).values()) {
          if (s.type !== "outbound-rtp" || s.kind !== "video" || s.timestamp <= before.at) continue;
          if (before.at) kept.pictures.push(Math.round(((s.framesEncoded - before.n) * 1000) / (s.timestamp - before.at)));
          before = { n: s.framesEncoded, at: s.timestamp };
        }
      }, 2000);
      const channel = make.apply(this, args);
      channel.addEventListener("message", (m) => kept.events.push({ at: Math.round(performance.now()), event: JSON.parse(String(m.data)) }));
      return channel;
    };
  });
}

export const keptEvents = (page: Page): Promise<Kept> =>
  page.evaluate(() => {
    const { events, pictures } = window as unknown as Kept;
    return { events, pictures };
  });
