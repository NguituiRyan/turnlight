// How reliably does the real API read a clip in a live, hands-free call? One run says little, so this plays each clip
// many times and saves every reading in runs/. The rules for the count of 23 December are in runs/PLAN-2026-12-23.md.
// Uses about 10 seconds and, with iris.5.view, 0.23 credits for each reading.
//   node tests/e2e/reading.ts --careful --count=30 public/samples/posters.mp4 public/samples/tomorrow.mp4
//   --careful uses iris.5.view; --name=... names the file; --minutes=... starts no new call after that; --mock rehearses it
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { createServer } from "vite";
import { startMock } from "../../mock/server.ts";
import { configFrom, isMock } from "../../server/handlers.ts";
import { sampleLines } from "../../src/core/script.ts";
import { check, launch } from "./browser.ts";
import { score, type Score } from "./score.ts";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    count: { type: "string", default: "3" },
    minutes: { type: "string", default: "20" },
    careful: { type: "boolean", default: false },
    mock: { type: "boolean", default: false },
    name: { type: "string", default: "readings" },
    out: { type: "string", default: "runs" },
  },
});
if (existsSync(".env")) process.loadEnvFile(".env");
const mock = values.mock ? await startMock(5891) : null;
if (mock) Object.assign(process.env, { SIGN_SPEAK_API_KEY: mock.key, SIGN_SPEAK_BASE_URL: mock.baseUrl });
const config = configFrom({ ...process.env, TURNLIGHT_LOCAL: "1" });
if (!config || isMock(config) !== values.mock) throw new Error("This needs the real key in .env, or --mock.");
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
  score?: Score;
}

/** One call: plays the clips in turn, from `from` to `until`, for as long as a call may take. */
async function listen(clips: string[], from: number, until: number): Promise<{ readings: Reading[]; dropped: boolean }> {
  const page = await (await browser.newContext()).newPage();
  try {
    // The clips come from Vite's own file server, which answers the range requests a video player makes.
    const manifest = { source: "sign-speak", rest: "rest.jpg", clips: clips.map((file, i) => ({ id: `c${i}`, file: `../@fs/${resolve(file).replaceAll("\\", "/")}` })) };
    await page.route("**/samples/manifest.json", (route) => route.fulfill({ json: manifest }));
    page.on("console", (m) => m.text().startsWith("reading:") && console.log(`     ${m.text()}`));
    await page.goto("http://localhost:5890/404.html");
    const { out, dropped } = await page.evaluate(
      async ({ pace, code, count, from, until }) => {
        const load = (path: string) => import(/* @vite-ignore */ path);
        const { SignSession } = await load("/src/core/session.ts");
        const { SampleCamera } = await load("/src/room/sample.ts");
        const camera = new SampleCamera();
        await camera.load();
        const response = await fetch("/api/session", { method: "POST", body: JSON.stringify({ trigger: "hands-free", pace, code }) });
        if (!response.ok) throw new Error(await response.text());
        const grant = await response.json();
        let hear: (event: { type: string; state?: string; text?: string }) => void = () => {};
        const began = performance.now();
        const log = (text: string) => console.log(`reading: ${((performance.now() - began) / 1000).toFixed(1)} s ${text}`);
        let live: () => void;
        const ready = new Promise<void>((resolve) => (live = resolve));
        let ended = false;
        const session = await SignSession.open(grant, camera.stream.getVideoTracks()[0], {
          onEvent: (event: { type: string }) => hear(event),
          onStatus: (status: string, detail?: string) => {
            log(`${status} ${detail ?? ""}`);
            if (status === "live") live();
            if (status === "ended") ended = true;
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
          for (let i = from; i < until && performance.now() - began < 70_000; i++) {
            const one = { clip: i % count, noticedMs: null as number | null, finalMs: null as number | null, text: "", video: "" };
            const start = performance.now();
            const read = new Promise<void>((resolve) => {
              hear = (event) => {
                if (event.type === "sign_activity_detection.activity" && event.state === "signing") one.noticedMs ??= Math.round(performance.now() - start);
                if (event.type !== "slr.transcript.done") return;
                one.finalMs = Math.round(performance.now() - start);
                one.text = event.text ?? "";
                resolve();
              };
            });
            const first = await sending();
            if (grant.mock) await fetch(`${new URL(grant.apiBase).origin}/__mock/play`, { method: "POST", body: JSON.stringify({ call_id: session.callId, line: one.clip }) });
            await camera.play(`c${one.clip}`);
            const last = await sending();
            one.video = `${Math.round(((last.frames - first.frames) * 1000) / (last.at - first.at))} fps, ${last.size}, limited by ${last.limit}`;
            await Promise.race([read, pause(8000)]);
            if (ended && !one.text) return { out, dropped: true }; // not a reading: the call was gone
            out.push(one);
            log(`${one.noticedMs} ms noticed, ${one.finalMs} ms final, ${one.video}: ${one.text || "(nothing)"}`);
            await pause(1200);
          }
        } finally {
          session.close();
          camera.close();
        }
        return { out, dropped: false };
      },
      { pace, code: process.env.ACCESS_CODE ?? "", count: clips.length, from, until },
    );
    const readings = out.map((r) => {
      const clip = basename(clips[r.clip]!);
      const line = clip.replace(/\.\w+$/, "");
      return { ...r, clip, ...(sampleLines.some((l) => l.id === line) ? { score: score(line, r.text) } : {}) };
    });
    return { readings, dropped };
  } finally {
    await page.context().close();
  }
}

const began = Date.now();
const when = new Date().toISOString();
const planned = Number(values.count);
const wanted = planned * positionals.length;
const readings: Reading[] = [];
let droppedCalls = 0;
const file = `${values.out}/${when.slice(0, 19).replaceAll(":", "-")}-${values.name}${mock ? "-mock" : ""}.json`;
const of = (clip: string) => readings.filter((r) => r.clip === clip);
const scores = (clip: string) => {
  const count = (s: Score) => of(clip).filter((r) => r.score === s).length;
  return { readings: of(clip).length, "both sentences": count("both sentences"), "only the point": count("only the point"), lost: count("lost") };
};
try {
  await mkdir(values.out, { recursive: true });
  while (readings.length < wanted && droppedCalls < 5 && Date.now() - began < Number(values.minutes) * 60_000) {
    const call = await listen(positionals, readings.length, wanted).catch((error: unknown) => {
      console.log(`     ${String(error).split("\n")[0]}`);
      return { readings: [], dropped: true };
    });
    readings.push(...call.readings);
    if (call.dropped) {
      droppedCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
    // Saved after every call, so nothing that was read can get lost or be left out.
    const clips = [...new Set(readings.map((r) => r.clip))];
    const result = Object.fromEntries(clips.filter((c) => of(c).some((r) => r.score)).map((c) => [c, scores(c)]));
    const source = mock ? "mock: scripted, proves nothing about the real API" : "api.sign-speak.com";
    await writeFile(file, `${JSON.stringify({ source, when, model: pace === "faster" ? "iris.5.glance" : "iris.5.view", trigger: "hands-free", signer: "Sign-Speak's avatar", plannedForEach: planned, droppedCalls, result, readings }, null, 1)}\n`);
  }
  for (const clip of new Set(readings.map((r) => r.clip))) {
    console.log(`${clip}: ${JSON.stringify(scores(clip))}`);
    for (const r of of(clip)) console.log(`   ${r.score ?? "not scored"}, noticed ${r.noticedMs} ms, final ${r.finalMs} ms: ${r.text || "(nothing)"}`);
  }
  console.log(`     Saved: ${file}`);
  check("every planned reading was taken", readings.length === wanted, `${readings.length} of ${wanted}, ${droppedCalls} calls dropped`);
} catch (error) {
  check("the readings finished", false, String(error).split("\n")[0]);
} finally {
  await browser.close();
  await vite.close();
  await mock?.close();
}
