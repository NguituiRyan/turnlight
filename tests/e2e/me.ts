// "Me" on the real API: the camera path a visitor who signs would use. The browser's camera is a film of Sign-Speak's
// avatar: resting, signing the first sample line once, resting again. No real person is in it. Uses about 0.2 credits.
//   node tests/e2e/me.ts [--mock] [--out=runs]
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { startMock } from "../../mock/server.ts";
import { configFrom, isMock } from "../../server/handlers.ts";
import { check, launchOptions } from "./browser.ts";
import { keepEvents, keptEvents } from "./events.ts";

const { values } = parseArgs({ options: { mock: { type: "boolean", default: false }, out: { type: "string", default: "runs" }, camera: { type: "string", default: "film-raw" } } });
if (existsSync(".env")) process.loadEnvFile(".env");
const mock = values.mock ? await startMock(5991) : null;
if (mock) Object.assign(process.env, { SIGN_SPEAK_API_KEY: mock.key, SIGN_SPEAK_BASE_URL: mock.baseUrl });
const config = configFrom({ ...process.env, TURNLIGHT_LOCAL: "1" });
if (!config || isMock(config) !== values.mock) throw new Error("This needs the real key in .env, or --mock.");

const RESTS = 14; // seconds before the signing, so the call is live and Ben and Chloe are talking
await mkdir(values.camera, { recursive: true });
const camera = resolve(join(values.camera, "camera.mjpeg"));
const rest = (seconds: number) => ["-loop", "1", "-framerate", "30", "-t", String(seconds), "-i", "public/samples/rest.jpg"];
const fit = "scale=640:480:force_original_aspect_ratio=increase,crop=640:480,fps=30,setsar=1";
const made = spawnSync("ffmpeg", ["-y", "-loglevel", "error", ...rest(RESTS), "-i", "public/samples/posters.mp4", ...rest(50), "-filter_complex", `[0:v]${fit}[a];[1:v]${fit}[b];[2:v]${fit}[c];[a][b][c]concat=n=3:v=1[v]`, "-map", "[v]", "-c:v", "mjpeg", "-q:v", "3", "-pix_fmt", "yuvj420p", "-threads", "2", camera], { stdio: ["ignore", "inherit", "inherit"] });
if (made.status !== 0) throw new Error("ffmpeg couldn't make the camera film.");

const vite = await createServer({ logLevel: "error", server: { port: 5990, strictPort: true, hmr: false, watch: null }, cacheDir: "node_modules/.vite" });
await vite.listen();
const browser = await chromium.launch({ ...launchOptions, args: [...launchOptions.args!, `--use-file-for-fake-video-capture=${camera}`] });
try {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  await keepEvents(page);
  await page.goto(`http://localhost:5990/${process.env.ACCESS_CODE ? `#code=${process.env.ACCESS_CODE}` : ""}`);
  await page.getByText("Me", { exact: true }).click();
  await page.getByRole("button", { name: "Agree and start with Turnlight" }).click();
  const panel = page.getByTestId("panel");
  await panel.getByText("Look at the camera and sign.").waitFor({ timeout: 30_000 });
  if (mock) setTimeout(() => [...mock.calls.values()][0]?.play(0), (RESTS - 4) * 1000);
  const lit = await page.locator('[data-person="You"][data-active="true"]').waitFor({ timeout: 40_000 }).then(() => true, () => false);
  check("the light moved to the visitor's own camera", lit);
  const answered = await page.getByText("Thanks. Go on, we're listening.").waitFor({ timeout: 40_000 }).then(() => true, () => false);
  check("the turn ended by itself and the meeting answered", answered);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/me.png` });
  const { events, pictures } = await keptEvents(page);
  const read = events.flatMap(({ event: e }) => (e.type === "slr.transcript.done" ? [e.text] : []));
  const said = await page.locator("ol li strong").locator("..").allTextContents();
  const alert = await page.getByRole("alert").allTextContents();
  const when = new Date().toISOString();
  const run = { source: mock ? "mock: scripted, proves nothing about the real API" : "api.sign-speak.com", when, mode: "own camera, hands-free", model: "iris.5.view", signer: "Sign-Speak's avatar, played to the browser as its camera", signed: ["They arrived this morning. I have them here."], read, said, alert, picturesPerSecond: pictures, events };
  await mkdir(values.out, { recursive: true });
  const file = `${values.out}/${when.slice(0, 19).replaceAll(":", "-")}-own-camera${mock ? "-mock" : ""}.json`;
  await writeFile(file, `${JSON.stringify(run, null, 1)}\n`);
  check("the camera's signing came back as text", read.length > 0, read.join(" | "));
  console.log(`     pictures a second, every 2 s: ${pictures.join(" ")}\n     Saved: ${file}`);
} catch (error) {
  check("the run finished", false, String(error).split("\n")[0]);
} finally {
  await browser.close();
  await vite.close();
  await mock?.close();
}
