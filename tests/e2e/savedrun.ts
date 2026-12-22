// The real saved run in public/recording, the one the page offers when the credit is gone. At phone width, with every
// call to our own server refused except /api/status, because by then nothing else may work. Takes about 45 seconds.
// Beside it, public/mistake: the real run in which IRIS 5 lost a "not". The wrong words must wait for the visitor.
import { readFile } from "node:fs/promises";
import type { Recording } from "../../src/core/recording.ts";
import { check, launch, startApp } from "./browser.ts";

const saved = JSON.parse(await readFile("public/recording/run.json", "utf8")) as Recording;
const read = saved.lines.map((line) => line.flatMap(({ event: e }) => (e.type === "slr.transcript.done" ? [e.segments.map((s) => s.text).join(" ")] : [])).join(" "));
const app = await startApp(5990);
const browser = await launch();

const WRONG = "They arrived this morning, so we need to change the date.";
const mistake = async (choice: "Fix" | "Don't say it") => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(app.url);
  await page.getByRole("button", { name: "Watch it catch a mistake" }).click();
  const panel = page.getByTestId("panel");
  await panel.getByText("Waiting for your yes").waitFor({ timeout: 45_000 });
  const row = panel.locator(".phrase", { hasText: WRONG });
  check(`mistake, ${choice}: IRIS 5's last draft is shown`, (await row.locator("q").textContent()) === "They arrived this morning, and we didn't have to.");
  await page.waitForTimeout(6000);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/mistake-${choice === "Fix" ? "fix" : "no"}.png` });
  const captions = () => page.locator("ol li strong").locator("..").allTextContents(); // not the panel's own list
  check(`mistake, ${choice}: the wrong words are not said by themselves`, !(await captions()).some((c) => c.includes(WRONG)));
  check(`mistake, ${choice}: the turn is kept meanwhile`, (await captions()).some((c) => c.includes("One moment, please. Sam hasn't finished.")));
  await row.getByRole("button", { name: choice }).click();
  if (choice === "Fix") await panel.getByRole("button", { name: "Say this instead" }).click();
  await page.getByRole("status").getByText("The open day stays in February.").waitFor({ timeout: 90_000 });
  const heard = (await page.getByTestId("told").locator("dd").allTextContents()).filter((_, i) => i % 2);
  const first = choice === "Fix" ? ["They arrived this morning. We don't need to change the date."] : ["(nothing)", "They arrived this morning, and we don't need to change the date."];
  const wanted = [...first, "I can bring them tomorrow. Who's free to help me put them up?"];
  check(`mistake, ${choice}: the meeting heard the right thing`, heard.join("|") === wanted.join("|"), heard.join(" | "));
  check(`mistake, ${choice}: no page errors`, errors.length === 0, errors.join(" / "));
  await page.context().close();
};
const mistakes = Promise.allSettled([mistake("Fix"), mistake("Don't say it")]);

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
  await page.evaluate(() => {
    const lights = ((window as unknown as { lights: string[] }).lights = [] as string[]);
    setInterval(() => {
      const light = document.querySelector<HTMLElement>('[data-active="true"]')?.dataset.person;
      if (light && light !== lights.at(-1)) lights.push(light);
    }, 40);
  });
  await page.getByRole("button", { name: "Watch a saved run" }).click();
  await page.getByText(/^Saved run from \d+ December 2026\.$/).waitFor({ timeout: 10_000 });
  check("it is marked as a real saved run", saved.source === "sign-speak");
  await page.getByRole("status").getByText("The open day stays in February.").waitFor({ timeout: 90_000 });
  const heard = (await page.getByTestId("told").locator("dd").allTextContents()).filter((_, i) => i % 2);
  check("the meeting heard what IRIS 5 read that day", heard.join("|") === read.join("|"), heard.join(" | "));
  check("the saved label stays on screen", await page.getByText(/^Saved run from/).isVisible());
  const order = await page.evaluate(() => (window as unknown as { lights: string[] }).lights);
  check("Chloe talks into the gap, is asked to wait, and the light comes back", /You Chloe You/.test(order.join(" ")), order.join(" "));
  check("nothing was asked of the server", asked.length === 0, asked.join(" "));
  check("no call was opened", app.mock.calls.size === 0);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/saved-real.png` });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("no sideways scrolling", wide <= 0, `${wide}px`);
  check("no page errors", errors.length === 0, errors.join(" / "));
} catch (error) {
  check("the run finished", false, String(error).split("\n").slice(0, 3).join(" "));
} finally {
  for (const r of await mistakes) if (r.status === "rejected") check("the mistake was played", false, String(r.reason).split("\n").slice(0, 3).join(" "));
  await browser.close();
  await app.close();
}
