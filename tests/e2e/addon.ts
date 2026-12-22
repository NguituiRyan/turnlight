// Loads the add-on in Chromium on a stand-in meeting page: two people on a real WebRTC call, under page rules as strict
// as Google Meet's (no inline styles or scripts, trusted types). What "the others" hear is measured at their end of the
// call. It is not Google Meet itself: that needs a signed-in browser. Takes about two minutes.
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { buildExtension } from "../../scripts/build-extension.ts";
import { check, launchOptions, startApp } from "./browser.ts";

const PORT = 5290;
const PAGE = `http://localhost:${PORT + 5}/`;

const meeting = `
const me = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
const sound = new AudioContext();
const [mine, theirs] = [new RTCPeerConnection(), new RTCPeerConnection()];
mine.onicecandidate = (e) => theirs.addIceCandidate(e.candidate);
theirs.onicecandidate = (e) => mine.addIceCandidate(e.candidate);

// Ben: a steady tone that the test turns on and off.
const ben = sound.createGain();
ben.gain.value = 0;
const tone = sound.createOscillator();
const line = sound.createMediaStreamDestination();
tone.connect(ben).connect(line);
tone.start();
theirs.addTrack(line.stream.getAudioTracks()[0], line.stream);

const ear = sound.createAnalyser();
ear.fftSize = 2048;
theirs.ontrack = (e) => { play(e); sound.createMediaStreamSource(new MediaStream([e.track])).connect(ear); };
mine.ontrack = play;
function play(e) {
  const out = document.createElement("audio");
  out.srcObject = new MediaStream([e.track]);
  out.muted = true;
  out.play();
  document.body.append(out);
}
let [mic] = me.getAudioTracks();
const sender = mine.addTrack(mic, me);
await mine.setLocalDescription(await mine.createOffer());
await theirs.setRemoteDescription(mine.localDescription);
await theirs.setLocalDescription(await theirs.createAnswer());
await mine.setRemoteDescription(theirs.localDescription);

const wave = new Float32Array(ear.fftSize);
window.heard = [];
setInterval(() => {
  ear.getFloatTimeDomainData(wave);
  heard.push([performance.now(), Math.hypot(...wave) / Math.sqrt(wave.length)]);
}, 40);
window.mute = (on) => { mic.enabled = !on; };
window.ben = (on) => { ben.gain.value = on ? 0.3 : 0; };
window.leave = () => mic.stop();
window.join = async () => {
  [mic] = (await navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks();
  await sender.replaceTrack(mic);
};
window.micLabel = mic.label;
document.title = "in the meeting";
`;

const server = createServer((req, res) => {
  if (req.url === "/meeting.js") return void res.writeHead(200, { "Content-Type": "text/javascript" }).end(meeting);
  res.writeHead(200, {
    "Content-Type": "text/html",
    "Content-Security-Policy":
      "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; media-src 'self'; require-trusted-types-for 'script'",
  });
  res.end('<!doctype html><title>joining</title><h1>Stand-in meeting</h1><script type="module" src="/meeting.js"></script>');
});
await new Promise<void>((resolve) => server.listen(PORT + 5, resolve));

const app = await startApp(PORT);
const folder = await mkdtemp(join(tmpdir(), "turnlight-"));
await buildExtension(join(folder, "addon"), `http://localhost:${PORT}`, `${PAGE}*`);
const browser = await chromium.launchPersistentContext(join(folder, "profile"), {
  ...launchOptions,
  viewport: { width: 1280, height: 800 },
  args: [...(launchOptions.args ?? []), `--disable-extensions-except=${join(folder, "addon")}`, `--load-extension=${join(folder, "addon")}`],
});

try {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !m.text().includes("404") && errors.push(m.text()));
  const inMeeting = (tab = page) => tab.waitForFunction(() => document.title === "in the meeting", null, { timeout: 15_000 });
  await page.goto(PAGE);
  await inMeeting();

  type Meeting = { heard: [number, number][]; mute(on: boolean): void; ben(on: boolean): void; leave(): void; join(): Promise<void>; micLabel: string };
  const now = () => page.evaluate(() => performance.now());
  /** The loudest moment the others heard since `from`. */
  const loudest = (from: number) =>
    page.evaluate((t) => Math.max(0, ...(window as unknown as Meeting).heard.filter(([at]) => at >= t).map(([, level]) => level)), from);
  const during = async (ms: number) => {
    const from = await now();
    await page.waitForTimeout(ms);
    return loudest(from);
  };
  const near = (level: number) => level.toFixed(4);

  await page.waitForTimeout(500);
  const before = await during(2500);
  check("off: the signer's own microphone passes through", before > 0.01, near(before));
  check("the meeting sees the microphone's own name", (await page.evaluate(() => (window as unknown as Meeting).micLabel)).includes("Fake"));

  await page.getByRole("button", { name: "Turnlight", exact: true }).click();
  await page.getByLabel("Name the meeting hears").fill("Sam");
  await page.getByText("I agree that my camera video").click({ position: { x: 5, y: 5 } });
  await page.getByRole("button", { name: "Start Turnlight" }).click();
  const panel = page.locator("#turnlight");
  await panel.getByText("Look at the camera and sign.").waitFor({ timeout: 20_000 });
  const silent = await during(2500);
  check("on: the signer's own microphone is silent", silent < 0.002, near(silent));

  const [call] = [...app.mock.calls.values()];
  check("the camera reaches the API and no sound does", Boolean(call && call.videoPackets > 10 && call.audioPackets === 0), `${call?.videoPackets} video packets, ${call?.audioPackets} audio`);

  const signedAt = await now();
  call?.play(0);
  await page.waitForFunction((t) => (window as unknown as Meeting).heard.some(([at, level]) => at > t && level > 0.02), signedAt, { timeout: 8000 });
  const first = await page.evaluate((t) => (window as unknown as Meeting).heard.find(([at, level]) => at > t && level > 0.02)![0] - t, signedAt);
  check("the others hear Turnlight as soon as signing starts", first < 1500, `${Math.round(first)} ms, scripted signing`);
  await panel.getByText("You have the floor").waitFor();

  await page.evaluate(() => (window as unknown as Meeting).mute(true));
  await panel.getByText("You are muted in Meet").waitFor({ timeout: 3000 });
  await page.waitForTimeout(300);
  const muted = await during(700);
  await page.evaluate(() => (window as unknown as Meeting).mute(false));
  check("muted: nothing gets out, and the panel says so", muted < 0.002, near(muted));

  await panel.getByText("Look at the camera and sign.").waitFor({ timeout: 30_000 });
  const phrases = await panel.locator(".phrase").evaluateAll((rows) => rows.map((r) => `${r.querySelector(".words")?.textContent}=${r.querySelector(".state")?.textContent}`));
  check("every phrase was said once", phrases.join("|") === "They arrived=Said|this morning.=Said|I have them here.=Said", phrases.join(" "));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/addon.png` });

  call?.play(1);
  await panel.getByText("You have the floor").waitFor();
  await page.evaluate(() => (window as unknown as Meeting).ben(true));
  await panel.locator(".hears", { hasText: "One moment, please. Sam hasn't finished." }).waitFor({ timeout: 10_000 });
  await page.evaluate(() => (window as unknown as Meeting).ben(false));
  check("someone talks over the signer: they are asked to wait", true);

  await panel.getByRole("button", { name: "Stop" }).click();
  await panel.getByRole("button", { name: "Start Turnlight" }).waitFor();
  await page.waitForTimeout(300);
  const after = await during(2500);
  check("stopped: the microphone stays silent until the signer chooses", after < 0.002, near(after));
  check("stopped: the call was hung up", app.mock.calls.size === 0);

  await page.reload();
  await inMeeting();
  await page.waitForTimeout(500);
  const reloaded = await during(2500);
  check("the page is loaded again: the microphone is still silent", reloaded < 0.002, near(reloaded));
  check("the page is loaded again: the panel says so", await panel.getByText("This page was loaded again").isVisible());
  await panel.getByRole("button", { name: "Use my own microphone" }).click();
  check("the signer is told that their microphone is live", await panel.getByText("Your own microphone is on in this meeting again.").isVisible());

  // The session ends without the signer. They must not be live without knowing it.
  await page.reload();
  await inMeeting();
  await page.waitForTimeout(500);
  const own = await during(2500);
  check("the page is loaded again after that choice: the microphone is on, as chosen", own > 0.01, near(own));
  await page.getByRole("button", { name: "Turnlight", exact: true }).click();

  const start = async () => {
    await panel.getByRole("button", { name: "Start Turnlight" }).click();
    await panel.getByText("Look at the camera and sign.").waitFor({ timeout: 20_000 });
  };
  await panel.getByText("Also send my own microphone").click(); // the hard case: it was in the mix
  await start();
  await page.waitForTimeout(300);
  const mixed = await during(2500);
  check("the signer's own microphone is in the mix when they asked for that", mixed > 0.01, near(mixed));
  await page.getByRole("button", { name: "Turnlight", exact: true }).click(); // the panel is closed when it happens
  const [id, running] = [...app.mock.calls][0]!;
  running.end("worker_error");
  app.mock.calls.delete(id);
  await panel.getByText("nobody hears you").waitFor({ timeout: 5000 });
  const place = await panel.getByText("nobody hears you").boundingBox();
  check("ended by itself: the message is in view, not scrolled away", (place?.y ?? -1) > 12, `${Math.round(place?.y ?? -1)}px`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/addon-stopped.png` });
  await page.waitForTimeout(300);
  const ended = await during(2500);
  check("ended by itself: the microphone stays silent, and the panel opens to say so", ended < 0.002, near(ended));
  await panel.getByRole("button", { name: "Use my own microphone" }).click();
  await page.waitForTimeout(300);
  const chosen = await during(2500);
  check("the signer chooses their own microphone: it is back", chosen > 0.01, near(chosen));

  await start();
  await page.evaluate(() => (window as unknown as Meeting).leave());
  await panel.getByText("The meeting isn't using your microphone now").waitFor({ timeout: 3000 });
  await page.evaluate(() => (window as unknown as Meeting).join());
  await panel.getByText("Look at the camera and sign.").waitFor({ timeout: 3000 });
  check("another microphone in the same meeting: Turnlight goes on", true);

  // Left in the middle of a sentence, and straight into a meeting with other people.
  [...app.mock.calls.values()][0]?.play(0);
  await panel.getByText("Being said now").waitFor({ timeout: 20_000 });
  const moved = await page.evaluate(async () => {
    const meeting = window as unknown as Meeting;
    meeting.leave();
    history.pushState(null, "", "/another-meeting");
    const at = performance.now();
    await meeting.join();
    return at;
  });
  await page.waitForTimeout(3000);
  const next = await loudest(moved + 300); // what was on the line already doesn't count
  check("the next meeting hears nothing of the last one", next < 0.002, near(next));
  check("the next meeting: the signer is told that Turnlight stopped", await panel.getByText("You left the meeting that Turnlight was started in.").isVisible());
  check("the next meeting: the button still says that the microphone is silent", await panel.locator(".open", { hasText: "Mic silent" }).isVisible());

  await start();
  const second = await browser.newPage();
  await second.goto(PAGE);
  await inMeeting(second);
  await second.getByRole("button", { name: "Turnlight", exact: true }).click();
  await second.getByRole("button", { name: "Start Turnlight" }).click();
  await second.locator("#turnlight").getByText("Look at the camera and sign.").waitFor({ timeout: 20_000 });
  await panel.getByText("You started Turnlight in another tab").waitFor({ timeout: 5000 });
  await page.waitForTimeout(300);
  const other = await during(1500);
  check("started in a second tab: the first one stops and is silent", other < 0.002 && app.mock.calls.size === 1, `${near(other)}, ${app.mock.calls.size} call`);
  await second.close();

  await start();
  await page.evaluate(() => (window as unknown as Meeting).leave());
  await panel.getByText("your camera is off too").waitFor({ timeout: 25_000 });
  await page.waitForTimeout(300);
  check("the meeting is left: the camera stops being sent", app.mock.calls.size === 0);
  check("no page errors", errors.length === 0, errors.join(" / "));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/addon-setup.png` });
} catch (error) {
  check("the run finished", false, String(error).split("\n").slice(0, 3).join(" "));
} finally {
  await browser.close();
  await app.close();
  server.close();
  await rm(folder, { recursive: true, force: true }).catch(() => {});
}
