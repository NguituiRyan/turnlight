// Films a page while it runs: every new picture as a JPEG with its time, and the page's own sound. The sound is taken
// inside the page, so nothing else on the computer can get into the film.
//   node tests/e2e/film.ts <folder>   makes <folder>/take.mp4, 30 frames a second, never faster or slower than it was
import { spawnSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "playwright-core";

interface Tap {
  startedAt: number;
  chunks: Blob[];
  recorder?: MediaRecorder;
}
type Tapped = { tap: Tap };

/** Call before the page opens. */
export async function tapSound(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const tap = ((window as unknown as Tapped).tap = { startedAt: 0, chunks: [] } as Tap);
    let out: MediaStreamAudioDestinationNode | null = null;
    const connect = AudioNode.prototype.connect as (this: AudioNode, ...to: unknown[]) => unknown;
    AudioNode.prototype.connect = function (this: AudioNode, ...to: unknown[]) {
      if (to[0] instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        if (!out) {
          out = this.context.createMediaStreamDestination();
          const recorder = (tap.recorder = new MediaRecorder(out.stream, { mimeType: "audio/webm;codecs=opus", audioBitsPerSecond: 160_000 }));
          recorder.onstart = () => (tap.startedAt = performance.timeOrigin + performance.now());
          recorder.ondataavailable = (e) => tap.chunks.push(e.data);
          recorder.start();
        }
        connect.call(this, out);
      }
      return connect.apply(this, to);
    } as typeof AudioNode.prototype.connect;
  });
}

/** Starts filming. The function it returns stops, saves everything and says how it went. */
export async function film(page: Page, folder: string) {
  await mkdir(folder, { recursive: true });
  const devtools = await page.context().newCDPSession(page);
  const times: number[] = [];
  let saving: Promise<unknown> = Promise.resolve();
  devtools.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    devtools.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
    const file = join(folder, `${String(times.push(metadata.timestamp ?? Date.now() / 1000)).padStart(5, "0")}.jpg`);
    saving = saving.then(() => writeFile(file, data, "base64"));
  });
  await devtools.send("Page.startScreencast", { format: "jpeg", quality: 90, maxWidth: 1920, maxHeight: 1080, everyNthFrame: 1 });
  return async () => {
    await devtools.send("Page.stopScreencast");
    const end = Date.now() / 1000;
    const sound = await page.evaluate(async () => {
      const { tap } = window as unknown as Tapped;
      if (!tap.recorder) return null;
      const stopped = new Promise((resolve) => (tap.recorder!.onstop = resolve));
      tap.recorder.stop();
      await stopped;
      const reader = new FileReader();
      const read = new Promise((resolve) => (reader.onload = resolve));
      reader.readAsDataURL(new Blob(tap.chunks));
      await read;
      return { startedAt: tap.startedAt / 1000, data: String(reader.result).split(",")[1]! };
    });
    await saving;
    const first = times[0];
    if (first === undefined) throw new Error("No picture was filmed.");
    const lines = times.flatMap((t, i) => [`file '${String(i + 1).padStart(5, "0")}.jpg'`, `duration ${((times[i + 1] ?? end) - t).toFixed(4)}`]);
    await writeFile(join(folder, "pictures.txt"), ["ffconcat version 1.0", ...lines, `file '${String(times.length).padStart(5, "0")}.jpg'`, ""].join("\n"));
    if (sound) await writeFile(join(folder, "sound.webm"), sound.data, "base64");
    const about = { seconds: Number((end - first).toFixed(1)), pictures: times.length, soundStartsAt: sound ? Number((sound.startedAt - first).toFixed(3)) : null };
    await writeFile(join(folder, "take.json"), `${JSON.stringify(about, null, 1)}\n`);
    return about;
  };
}

/** The graphics chip does the work on Ryan's laptop. Elsewhere the processor does. */
export async function encode(folder: string): Promise<string> {
  const { soundStartsAt } = JSON.parse(await readFile(join(folder, "take.json"), "utf8")) as { soundStartsAt: number | null };
  const out = join(folder, "take.mp4");
  const sound = soundStartsAt === null ? [] : ["-itsoffset", String(soundStartsAt), "-i", join(folder, "sound.webm")];
  const codecs = [["h264_amf", "-quality", "quality", "-rc", "cqp", "-qp_i", "16", "-qp_p", "18"], ["libx264", "-preset", "veryfast", "-crf", "16", "-threads", "2"]];
  for (const codec of process.platform === "win32" ? codecs : codecs.slice(1)) {
    const made = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", join(folder, "pictures.txt"), ...sound, "-vf", "fps=30,scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:-1:-1:color=0xe8edf0", "-c:v", ...codec, "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", out], { stdio: ["ignore", "inherit", "inherit"] });
    if (made.status === 0) return out;
  }
  throw new Error("ffmpeg couldn't make the film.");
}

if (/film\.ts$/.test(process.argv[1] ?? "")) console.log(await encode(process.argv[2]!));
