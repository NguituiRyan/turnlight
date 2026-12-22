// What a visitor gets when the credit runs out: in the middle of a call, and before one starts. The page must say so,
// never claim a phrase was heard when it wasn't, and offer the saved run. At phone width. Takes about a minute.
import { readFile } from "node:fs/promises";
import type { Page } from "playwright-core";
import { check, launch, startApp } from "./browser.ts";

const app = await startApp(5690);
const browser = await launch();
const creditGone = Promise.withResolvers<void>();
const GONE = "Turnlight has used up its Sign-Speak credit for now.";

async function open() {
  const page = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // A recording made from the mock (npm run check:live -- --mock --publish=...), marked as such.
  await page.route("**/recording/*", async (route) => {
    const file = new URL(route.request().url()).pathname.split("/").pop()!;
    await route.fulfill({ body: await readFile(`tests/fixtures/recording/${file}`), contentType: file.endsWith("json") ? "application/json" : "audio/mpeg" });
  });
  await page.goto(app.url);
  return { page, errors, panel: page.getByTestId("panel") };
}

/** The whole message must be on the screen, not above it. */
const inView = (page: Page) =>
  page.getByRole("alert").evaluate((el) => {
    const box = el.getBoundingClientRect();
    return box.top >= 0 && box.bottom <= window.innerHeight;
  });

const during = async () => {
  const { page, errors, panel } = await open();
  await page.getByRole("button", { name: "With Turnlight" }).click();
  await panel.getByText("Look at the camera and sign.").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(800); // the announcements are fetched at the start
  app.mock.creditGone = true;
  creditGone.resolve();
  const row = panel.locator(".phrase", { hasText: "Wait, please." });
  await row.getByText("Couldn't be said").waitFor({ timeout: 40_000 });
  check("during a call: a phrase nobody heard is not shown as said", await row.getByRole("button", { name: "Try again" }).isVisible());
  check("during a call: the panel says the meeting didn't hear it", await panel.getByText("The meeting didn't hear that.").isVisible());
  [...app.mock.calls.values()][0]?.runOut();
  await page.getByRole("alert").getByText(GONE).waitFor({ timeout: 5000 });
  await page.waitForTimeout(1500);
  check("during a call: no success is claimed", !(await page.getByText("The open day stays in February.").isVisible()));
  check("during a call: the saved run is offered", await page.getByRole("button", { name: "Watch a saved run" }).isVisible());
  check("during a call: the message is on the screen", await inView(page));
  check("during a call: no page errors", errors.length === 0, errors.join(" / "));
};

const beforeStart = async () => {
  await creditGone.promise;
  const { page, errors } = await open();
  await page.getByRole("button", { name: "With Turnlight" }).click();
  await page.getByRole("alert").getByText(GONE).waitFor({ timeout: 10_000 });
  check("before a call: the message is on the screen", await inView(page));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/nocredit-phone.png` });
  await page.getByRole("button", { name: "Watch a saved run" }).click();
  await page.getByText("Scripted test recording.").waitFor();
  await page.getByText("The open day stays in February.").waitFor({ timeout: 70_000 });
  const said = (await page.locator("ol li strong").locator("..").allTextContents()).filter((c) => c.startsWith("Sam")).map((c) => c.replace("Sam, by Turnlight: ", ""));
  const wanted = ["Wait, please.", "The posters arrived this morning.", "We do not need to move the open day.", "I can bring them on Friday.", "Who is free to help me put them up?"];
  check("saved run: every phrase is spoken, in order", said.filter((s) => wanted.includes(s)).join("|") === wanted.join("|"), said.join(" | "));
  check("saved run: its source stays on screen", await page.getByText("Scripted test recording.").isVisible());
  check("saved run: no live timings are claimed", !(await page.getByText("In this run, the meeting heard").isVisible()));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("saved run: no sideways scrolling", wide <= 0, `${wide}px`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/saved-phone.png`, fullPage: true });
  check("saved run: no page errors", errors.length === 0, errors.join(" / "));
};

try {
  await Promise.all([during(), beforeStart()]);
} catch (error) {
  check("the run finished", false, String(error).split("\n").slice(0, 3).join(" "));
} finally {
  await browser.close();
  await app.close();
}
