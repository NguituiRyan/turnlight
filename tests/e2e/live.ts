// npm run check:live: the first thing to run once the real key is in .env. It plays the practice meeting with the sample
// signer in a real browser against the real API and saves every event with its time in runs/, so claims about speed and
// accuracy come from a real run. Uses credit: about a minute of connection for each mode.
//   node tests/e2e/live.ts            hands-free: does Sign Activity Detection notice the avatar?
//   node tests/e2e/live.ts --button   started and stopped by button
//   --publish=public/recording        also saves the run for the page to play when there is no credit left
import { existsSync } from "node:fs";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createServer } from "vite";
import { startMock } from "../../mock/server.ts";
import { configFrom, isMock } from "../../server/handlers.ts";
import type { Recording } from "../../src/core/recording.ts";
import { sampleLines } from "../../src/core/script.ts";
import type { ServerEvent } from "../../src/core/types.ts";
import { check, launch } from "./browser.ts";

const { values } = parseArgs({ options: { button: { type: "boolean", default: false }, mock: { type: "boolean", default: false }, out: { type: "string", default: "runs" }, publish: { type: "string" } } });
if (existsSync(".env")) process.loadEnvFile(".env");
const mock = values.mock ? await startMock(5491) : null;
if (mock) Object.assign(process.env, { SIGN_SPEAK_API_KEY: mock.key, SIGN_SPEAK_BASE_URL: mock.baseUrl });
const config = configFrom({ ...process.env, TURNLIGHT_LOCAL: "1" });
if (!config) throw new Error("Put SIGN_SPEAK_API_KEY in .env first.");
if (isMock(config) && !mock) throw new Error("SIGN_SPEAK_BASE_URL points at a mock. Clear it, or pass --mock.");
if (!mock && !existsSync("public/samples/manifest.json")) throw new Error("Run `npm run samples` first: the sample signer has no clips yet.");

const vite = await createServer({ logLevel: "error", server: { port: 5490, strictPort: true, hmr: false, watch: null }, cacheDir: "node_modules/.vite" });
await vite.listen();
const browser = await launch();
interface Timed {
  at: number;
  event: ServerEvent;
}
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const spoken = new Map<string, Promise<Buffer>>();
  let pace = "";
  page.on("request", (r) => {
    if (r.url().endsWith("/api/session")) pace = (r.postDataJSON() as { pace: string }).pace;
  });
  page.on("response", (r) => {
    if (r.url().endsWith("/api/speech") && r.ok()) spoken.set((r.request().postDataJSON() as { text: string }).text, r.body());
  });
  await page.addInitScript(() => {
    const events = ((window as unknown as { events: unknown[] }).events = []) as unknown[];
    const make = RTCPeerConnection.prototype.createDataChannel;
    const pictures = ((window as unknown as { pictures: number[] }).pictures = []) as number[];
    RTCPeerConnection.prototype.createDataChannel = function (...args) {
      let before = { n: 0, at: 0 };
      setInterval(async () => {
        for (const s of (await this.getStats()).values()) {
          if (s.type !== "outbound-rtp" || s.kind !== "video" || s.timestamp <= before.at) continue;
          if (before.at) pictures.push(Math.round(((s.framesEncoded - before.n) * 1000) / (s.timestamp - before.at)));
          before = { n: s.framesEncoded, at: s.timestamp };
        }
      }, 2000);
      const channel = make.apply(this, args);
      channel.addEventListener("message", (m) => events.push({ at: Math.round(performance.now()), event: JSON.parse(String(m.data)) }));
      return channel;
    };
  });
  await page.goto(`http://localhost:5490/${process.env.ACCESS_CODE ? `#code=${process.env.ACCESS_CODE}` : ""}`);
  if (values.button) {
    await page.getByText("More settings").click();
    await page.getByText("With a button", { exact: true }).click();
  }
  await page.getByRole("button", { name: "With Turnlight" }).click();
  const ending = page.locator('[role="status"], [role="alert"]:not(.warning)', { hasText: /open day stays|words came out wrong|No signing was noticed|Sign-Speak|server|session/ });
  // Whatever happens, save what was seen: a run that got stuck is the one worth reading.
  const ended = await ending.first().waitFor({ timeout: 85_000 }).then(() => true, () => false);
  const outcome = ended ? (await ending.first().textContent())?.trim() : "The run didn't end in time.";
  check("the run finished", ended);
  const events = (await page.evaluate(() => (window as unknown as { events: unknown[] }).events)) as Timed[];
  const told = await page.getByTestId("told").locator("dd").allTextContents();
  const said = await page.locator("ol li strong").locator("..").allTextContents();

  const read = events.flatMap(({ event: e }) => (e.type === "slr.transcript.done" ? [e.text] : []));
  const noticed = events.filter(({ event: e }) => e.type === "slr.started" || (e.type === "sign_activity_detection.activity" && e.state === "signing")).length;
  const run = {
    source: mock ? "mock: scripted, proves nothing about the real API" : "api.sign-speak.com",
    when: new Date().toISOString(),
    mode: values.button ? "button" : "hands-free",
    model: pace === "faster" ? "iris.5.glance" : "iris.5.view",
    signed: sampleLines.map((l) => l.text), // a line is signed again if the meeting didn't follow it
    timings: await page.getByText("In this run, the meeting heard").textContent({ timeout: 500 }).catch(() => null),
    phrases: await page.evaluate(() => [...document.querySelectorAll('[data-testid="panel"]')].flatMap((p) => [...(p.shadowRoot ?? p).querySelectorAll(".phrase")].map((e) => e.textContent))),
    title: await page.getByTestId("panel").textContent({ timeout: 500 }).catch(() => null),
    read,
    outcome,
    told,
    picturesPerSecond: await page.evaluate(() => (window as unknown as { pictures: number[] }).pictures),
    said,
    events,
  };
  await mkdir(values.out, { recursive: true });
  const file = `${values.out}/${run.when.slice(0, 19).replaceAll(":", "-")}-${run.mode}${mock ? "-mock" : ""}.json`;
  await writeFile(file, JSON.stringify(run, null, 1));
  if (values.publish && !outcome?.startsWith("The open day stays")) console.log("     Not published: the answer didn't get across in this run.");
  else if (values.publish && read.length === 2) {
    const starts = await page.evaluate(() => [0, 1].map((i) => performance.getEntriesByName(`signing-${i}`)[0]?.startTime ?? 0));
    const recording: Recording = {
      source: mock ? "mock" : "sign-speak",
      when: run.when,
      name: "Sam",
      lines: starts.map((from, i) => events.filter(({ at }) => at >= from && at < (starts[i + 1] ?? Infinity)).map(({ at, event }) => ({ at: Math.round(at - from), event }))),
      speech: {},
    };
    await mkdir(values.publish, { recursive: true });
    for (const old of await readdir(values.publish)) if (/^\d+\.mp3$/.test(old)) await rm(`${values.publish}/${old}`); // from an earlier run
    for (const [i, [text, sound]] of [...spoken].entries()) {
      recording.speech[text] = `/recording/${i + 1}.mp3`;
      await writeFile(`${values.publish}/${i + 1}.mp3`, await sound);
    }
    await writeFile(`${values.publish}/run.json`, JSON.stringify(recording, null, 1));
    console.log(`     Published: ${values.publish}`);
  }
  check("signing was noticed", noticed > 0, `${noticed} times`);
  check("both lines came back as text", read.length >= 2);
  console.log(`     pictures a second, every 2 s: ${run.picturesPerSecond.join(" ")}`);
  for (const [i, text] of told.entries()) console.log(`     ${i % 2 ? "heard: " : "signed:"} ${text}`);
  console.log(`     ${outcome?.split("The avatar was given")[0]}\n     Saved: ${file}`);
} catch (error) {
  check("the run finished", false, String(error).split("\n")[0]);
} finally {
  await browser.close();
  await vite.close();
  await mock?.close();
}
