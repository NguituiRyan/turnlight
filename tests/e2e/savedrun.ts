// The real saved run in public/recording, the one the page offers when the credit is gone. At phone width, with every
// call to our own server refused except /api/status, because by then nothing else may work. Takes about 45 seconds.
import { readFile } from "node:fs/promises";
import type { Recording } from "../../src/core/recording.ts";
import { check, launch, startApp } from "./browser.ts";

const saved = JSON.parse(await readFile("public/recording/run.json", "utf8")) as Recording;
const read = saved.lines.map((line) => line.flatMap(({ event: e }) => (e.type === "slr.transcript.done" ? [e.segments.map((s) => s.text).join(" ")] : [])).join(" "));
const app = await startApp(5990);
const browser = await launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
  const errors: string[] = [];
  const asked: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/api/status") return route.continue();
    asked.push(path);
    return route.fulfill({ status: 503, json: { error: { code: "refused", message: "refused by the test" } } });
  });
  await page.goto(app.url);
  await page.getByRole("button", { name: "Watch a saved run" }).waitFor({ timeout: 10_000 });
  check("it is offered before anything is started", true);
  await page.getByRole("button", { name: "With Turnlight" }).click(); // a live start fails first
  await page.getByRole("alert").getByText("refused by the test").waitFor({ timeout: 10_000 });
  asked.length = 0;
  await page.getByRole("button", { name: "Watch a saved run" }).click();
  await page.getByText(/^Saved run from \d+ December 2026\.$/).waitFor({ timeout: 10_000 });
  check("it is marked as a real saved run", saved.source === "sign-speak");
  await page.getByRole("status").getByText("The open day stays in February.").waitFor({ timeout: 90_000 });
  const heard = (await page.getByTestId("told").locator("dd").allTextContents()).filter((_, i) => i % 2);
  check("the meeting heard what IRIS 5 read that day", heard.join("|") === read.join("|"), heard.join(" | "));
  check("the saved label stays on screen", await page.getByText(/^Saved run from/).isVisible());
  check("nothing was asked of the server", asked.length === 0, asked.join(" "));
  check("no call was opened", app.mock.calls.size === 0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/saved-real.png` });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("no sideways scrolling", wide <= 0, `${wide}px`);
  check("no page errors", errors.length === 0, errors.join(" / "));
} catch (error) {
  check("the run finished", false, String(error).split("\n").slice(0, 3).join(" "));
} finally {
  await browser.close();
  await app.close();
}
