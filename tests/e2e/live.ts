// npm run check:live: the first thing to run once the real key is in .env. It plays the practice meeting with the sample
// signer in a real browser against the real API and saves every event with its time in runs/, so claims about speed and
// accuracy come from a real run. Uses credit: about a minute of connection for each mode.
//   node tests/e2e/live.ts            hands-free: does Sign Activity Detection notice the avatar?
//   node tests/e2e/live.ts --button   started and stopped by button
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { createServer } from "vite";
import { startMock } from "../../mock/server.ts";
import { configFrom, isMock } from "../../server/handlers.ts";
import { sampleLines } from "../../src/core/script.ts";
import { check, launch } from "./browser.ts";

const { values } = parseArgs({ options: { button: { type: "boolean", default: false }, mock: { type: "boolean", default: false }, out: { type: "string", default: "runs" } } });
if (existsSync(".env")) process.loadEnvFile(".env");
const mock = values.mock ? await startMock(5491) : null;
if (mock) Object.assign(process.env, { SIGN_SPEAK_API_KEY: mock.key, SIGN_SPEAK_BASE_URL: mock.baseUrl });
const config = configFrom(process.env);
if (!config) throw new Error("Put SIGN_SPEAK_API_KEY in .env first.");
if (isMock(config) && !mock) throw new Error("SIGN_SPEAK_BASE_URL points at a mock. Clear it, or pass --mock.");
if (!mock && !existsSync("public/samples/manifest.json")) throw new Error("Run `npm run samples` first: the sample signer has no clips yet.");

const vite = await createServer({ logLevel: "error", server: { port: 5490, strictPort: true, hmr: false, watch: null }, cacheDir: "node_modules/.vite" });
await vite.listen();
const browser = await launch();
interface Timed {
  at: number;
  event: Record<string, unknown> & { type: string };
}
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.addInitScript(() => {
    const events = ((window as unknown as { events: unknown[] }).events = []) as unknown[];
    const make = RTCPeerConnection.prototype.createDataChannel;
    RTCPeerConnection.prototype.createDataChannel = function (...args) {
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
  const ending = page.locator('[role="status"], [role="alert"]', { hasText: /open day stays|No signing was noticed|Sign-Speak|server|session/ });
  await ending.first().waitFor({ timeout: 100_000 });
  const outcome = (await ending.first().textContent())?.trim();
  const events = (await page.evaluate(() => (window as unknown as { events: unknown[] }).events)) as Timed[];
  const said = await page.locator("ol li strong").locator("..").allTextContents();

  const read = events.filter((e) => e.event.type === "slr.transcript.done").map((e) => String(e.event.text));
  const noticed = events.filter((e) => e.event.type === "slr.started" || e.event.state === "signing").length;
  const run = {
    source: mock ? "mock: scripted, proves nothing about the real API" : "api.sign-speak.com",
    when: new Date().toISOString(),
    mode: values.button ? "button" : "hands-free",
    signed: sampleLines.map((l) => l.text),
    read,
    outcome,
    said,
    events,
  };
  await mkdir(values.out, { recursive: true });
  const file = `${values.out}/${run.when.slice(0, 19).replaceAll(":", "-")}-${run.mode}${mock ? "-mock" : ""}.json`;
  await writeFile(file, JSON.stringify(run, null, 1));
  check("signing was noticed", noticed > 0, `${noticed} times`);
  check("both lines came back as text", read.length >= 2);
  for (const [i, line] of run.signed.entries()) console.log(`     signed: ${line}\n     read:   ${read[i] ?? "(nothing)"}`);
  console.log(`     ${outcome}\n     Saved: ${file}`);
} catch (error) {
  check("the run finished", false, String(error).split("\n")[0]);
} finally {
  await browser.close();
  await vite.close();
  await mock?.close();
}
