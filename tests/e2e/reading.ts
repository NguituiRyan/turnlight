// How reliably does the real API read a clip in a live, hands-free call? One run says little, so this plays each clip
// several times and saves every reading in runs/. Uses credit: about 12 seconds for each reading.
//   node tests/e2e/reading.ts --rounds=3 public/samples/posters.mp4 public/samples/tomorrow.mp4
//   --careful uses iris.5.view; --name=... names the file
import { mkdir, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { createServer } from "vite";
import { configFrom, isMock } from "../../server/handlers.ts";
import { check, launch } from "./browser.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { rounds: { type: "string", default: "3" }, careful: { type: "boolean", default: false }, name: { type: "string", default: "readings" } } });
process.loadEnvFile(".env");
const config = configFrom({ ...process.env, TURNLIGHT_LOCAL: "1" });
if (!config || isMock(config)) throw new Error("This needs the real key in .env.");
const pace = values.careful ? "careful" : "faster";

const vite = await createServer({ logLevel: "error", server: { port: 5890, strictPort: true, hmr: false, watch: null, fs: { strict: false } }, cacheDir: "node_modules/.vite" });
await vite.listen();
const browser = await launch();
interface Reading {
  clip: string;
  noticedMs: number | null;
  finalMs: number | null;
  text: string;
  /** What our side really sent while the clip played. A slow computer sends fewer pictures. */
  video: string;
}

const listen = async (clips: string[]): Promise<Reading[]> => {
  const page = await (await browser.newContext()).newPage();
  // The clips come from Vite's own file server, which answers the range requests a video player makes.
  const manifest = { source: "sign-speak", rest: "rest.jpg", clips: clips.map((file, i) => ({ id: `c${i}`, file: `../@fs/${resolve(file).replaceAll("\\", "/")}` })) };
  await page.route("**/samples/manifest.json", (route) => route.fulfill({ json: manifest }));
  page.on("console", (m) => m.text().startsWith("reading:") && console.log(m.text()));
  await page.goto("http://localhost:5890/404.html");
  const readings = await page.evaluate(
    async ({ pace, code, count, rounds }) => {
      const load = (path: string) => import(/* @vite-ignore */ path);
      const { SignSession } = await load("/src/core/session.ts");
      const { SampleCamera } = await load("/src/room/sample.ts");
      const camera = new SampleCamera();
      await camera.load();
      const response = await fetch("/api/session", { method: "POST", body: JSON.stringify({ trigger: "hands-free", pace, code }) });
      if (!response.ok) throw new Error(await response.text());
      let hear: (event: { type: string; state?: string; text?: string }) => void = () => {};
      const began = performance.now();
      const log = (text: string) => console.log(`reading: ${((performance.now() - began) / 1000).toFixed(1)} s ${text}`);
      let live: () => void;
      const ready = new Promise<void>((resolve) => (live = resolve));
      const session = await SignSession.open(await response.json(), camera.stream.getVideoTracks()[0], {
        onEvent: (event: { type: string }) => hear(event),
        onStatus: (status: string, detail?: string) => {
          log(`${status} ${detail ?? ""}`);
          if (status === "live") live();
        },
      });
      const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      if ((await Promise.race([ready, pause(25_000).then(() => "late")])) === "late") {
        session.close();
        throw new Error("The call never went live. Is another one still open?");
      }
      await pause(2000);
      const out: { clip: number; noticedMs: number | null; finalMs: number | null; text: string; video: string }[] = [];
      const sending = async () => {
        for (const s of (await (session as unknown as { pc: RTCPeerConnection }).pc.getStats()).values()) {
          if (s.type === "outbound-rtp" && s.kind === "video") return { frames: s.framesEncoded as number, at: s.timestamp as number, size: `${s.frameWidth}x${s.frameHeight}`, limit: s.qualityLimitationReason as string };
        }
        return { frames: 0, at: 0, size: "?", limit: "?" };
      };
      try {
        // Always hang up in good time: a call cut off from outside keeps its place in the queue for a while.
        for (let i = 0; i < rounds * count && performance.now() - began < 70_000; i++) {
          const one = { clip: i % count, noticedMs: null as number | null, finalMs: null as number | null, text: "", video: "" };
          const from = performance.now();
          const read = new Promise<void>((resolve) => {
            hear = (event) => {
              if (event.type === "sign_activity_detection.activity" && event.state === "signing") one.noticedMs ??= Math.round(performance.now() - from);
              if (event.type !== "slr.transcript.done") return;
              one.finalMs = Math.round(performance.now() - from);
              one.text = event.text ?? "";
              resolve();
            };
          });
          const first = await sending();
          await camera.play(`c${one.clip}`);
          const last = await sending();
          one.video = `${Math.round(((last.frames - first.frames) * 1000) / (last.at - first.at))} fps, ${last.size}, limited by ${last.limit}`;
          await Promise.race([read, pause(8000)]);
          out.push(one);
          log(`${one.noticedMs} ms noticed, ${one.finalMs} ms final, ${one.video}: ${one.text}`);
          await pause(1200);
        }
      } finally {
        session.close();
        camera.close();
      }
      return out;
    },
    { pace, code: process.env.ACCESS_CODE ?? "", count: clips.length, rounds: Number(values.rounds) },
  );
  await page.context().close();
  return readings.map((r) => ({ ...r, clip: basename(clips[r.clip]!) }));
};

try {
  const readings = await listen(positionals);
  for (const clip of new Set(readings.map((r) => r.clip))) {
    console.log(clip);
    for (const r of readings.filter((x) => x.clip === clip)) console.log(`   noticed ${r.noticedMs} ms, final ${r.finalMs} ms: ${r.text || "(nothing)"}`);
  }
  await mkdir("runs", { recursive: true });
  const when = new Date().toISOString();
  const file = `runs/${when.slice(0, 19).replaceAll(":", "-")}-${values.name}.json`;
  await writeFile(file, `${JSON.stringify({ source: "api.sign-speak.com", when, model: pace === "faster" ? "iris.5.glance" : "iris.5.view", trigger: "hands-free", signer: "Sign-Speak's avatar", readings }, null, 1)}\n`);
  console.log(`Saved: ${file}`);
  check("every clip was read", readings.every((r) => r.text));
} catch (error) {
  check("the readings finished", false, String(error).split("\n")[0]);
} finally {
  await browser.close();
  await vite.close();
}
