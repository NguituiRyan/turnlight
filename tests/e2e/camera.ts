// "Me": the visitor's own camera (a fake one here) at phone width, and the 404 page. The mock is told when signing
// happens, as if the camera had shown it. Takes about a minute.
import { check, launch, startApp } from "./browser.ts";

const app = await startApp(5590);
const browser = await launch();
try {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await context.addInitScript(() => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (wanted) => {
      const stream = await real(wanted);
      Object.assign(window, { wanted, camera: stream });
      return stream;
    };
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(app.url);
  await page.getByText("Me", { exact: true }).click();
  check("the visitor is told where the video goes before it is sent", await page.getByText("Your camera video goes to Sign-Speak to be read.").isVisible());
  await page.getByRole("button", { name: "Agree and start with Turnlight" }).click();
  const panel = page.getByTestId("panel");
  await panel.getByText("Look at the camera and sign.").waitFor({ timeout: 15_000 });
  check("no microphone is asked for", await page.evaluate(() => !("audio" in (window as unknown as { wanted: object }).wanted)));
  const [call] = [...app.mock.calls.values()];
  await page.waitForTimeout(1500);
  check("the camera picture reaches the API", (call?.videoPackets ?? 0) > 5, `${call?.videoPackets} packets`);
  call?.play(0);
  await page.locator('[data-person="You"][data-active="true"]').waitFor({ timeout: 8000 });
  await page.getByText("Thanks. Go on, we're listening.").waitFor({ timeout: 25_000 });
  check("the light moved to the visitor, and the meeting answered", true);
  await page.getByRole("button", { name: "Stop the meeting" }).click();
  await page.waitForTimeout(500);
  const off = await page.evaluate(() => (window as unknown as { camera: MediaStream }).camera.getTracks().every((t) => t.readyState === "ended"));
  check("stop: the camera is off and the call hung up", off && app.mock.calls.size === 0);

  await page.getByRole("button", { name: "Agree and start with Turnlight" }).click();
  await panel.getByText("Look at the camera and sign.").waitFor({ timeout: 15_000 });
  app.mock.calls.values().next().value?.end("expired");
  await page.waitForTimeout(700);
  const ended = await page.evaluate(() => (window as unknown as { camera: MediaStream }).camera.getTracks().every((t) => t.readyState === "ended"));
  check("the session ends by itself: the camera is off too", ended);
  app.mock.calls.clear();
  await page.getByRole("alert").waitFor({ timeout: 40_000 }); // the talk goes on to its end first

  // Sign-Speak takes the call, and then it fails on this side.
  await page.route("**/v1/realtime/calls", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    await route.fulfill({ response: await route.fetch(), body: "not an answer" });
  });
  await page.getByRole("button", { name: "Agree and start with Turnlight" }).click();
  await page.getByRole("alert").waitFor({ state: "detached" });
  await page.getByRole("alert").waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  check("a call that fails after it was taken is hung up", app.mock.calls.size === 0, `${app.mock.calls.size} left open`);

  await page.goto(`${app.url}404.html`);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("404 page: fits a phone and carries the credit", wide <= 0 && (await page.getByRole("link", { name: "Built by Rytrix" }).isVisible()));
  check("no page errors", errors.length === 0, errors.join(" / "));
} catch (error) {
  check("the run finished", false, String(error).split("\n").slice(0, 3).join(" "));
} finally {
  await browser.close();
  await app.close();
}
