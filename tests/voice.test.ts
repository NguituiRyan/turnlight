import { describe, expect, it } from "vitest";
import { VoiceQueue } from "../src/core/voice.ts";

/** Just enough of the browser's sound engine: every line sounds until it is stopped. */
const silentContext = () => {
  const node = () => ({ connect: (to: unknown) => to, disconnect() {}, gain: {} });
  return {
    createGain: node,
    createAnalyser: node,
    createBufferSource: () => {
      const source = { ...node(), buffer: null, onended: () => {}, start() {}, stop: () => source.onended() };
      return source;
    },
    decodeAudioData: () => Promise.resolve({}),
  } as unknown as AudioContext;
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("the last check before a sound", () => {
  it("doesn't say a line that is no longer wanted when its sound arrives", async () => {
    const arrived = Promise.withResolvers<ArrayBuffer>();
    const said: string[] = [];
    const voice = new VoiceQueue(silentContext(), () => arrived.promise);
    voice.onSay = (text) => said.push(text);
    let wanted = true;
    voice.say("We should cancel.", { allowed: () => wanted, onEnd: () => said.push("ended") });
    voice.say("Nothing else.");
    await settle();
    wanted = false; // the signer changed their mind while the sound was on its way
    arrived.resolve(new ArrayBuffer(8));
    await settle();
    expect(said).toEqual(["Nothing else."]);
  });

  it("stops one line by its name and goes on with the next", async () => {
    const said: string[] = [];
    const voice = new VoiceQueue(silentContext(), () => Promise.resolve(new ArrayBuffer(8)));
    voice.onSay = (text) => said.push(text);
    voice.onCut = (text) => said.push(`cut: ${text}`);
    voice.say("One.", { key: "1" });
    voice.say("Two.", { key: "2", onStop: () => said.push("never said: Two.") });
    voice.say("Three.", { key: "3" });
    await settle();
    voice.stop("2"); // still waiting
    voice.stop("1"); // being said
    await settle();
    expect([said, voice.current]).toEqual([["One.", "cut: One.", "never said: Two.", "Three."], "Three."]);
    voice.stop();
    await settle();
    expect([voice.current, voice.talking]).toEqual([null, false]);
  });
});
