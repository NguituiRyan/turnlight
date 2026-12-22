// When the API reads the signing wrongly, the practice meeting must not claim success. Once wrong: the meeting asks
// again and then follows. Twice wrong: the page says the words came out wrong. Takes about a minute.
import type { Page } from "playwright-core";
import { check, launch, startApp } from "./browser.ts";

const app = await startApp(5790);
const browser = await launch();
const WRONG = "We need to change the date.";

const panelText = (page: Page) => page.getByTestId("panel").innerText({ timeout: 1000 }).catch(() => "no panel");

const run = async (misread: number, ending: string, wanted: string[], slow = false) => {
  const page = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // A computer that can't keep up: the camera gives 8 pictures a second.
  if (slow) {
    await page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.captureStream;
      HTMLCanvasElement.prototype.captureStream = function () {
        return real.call(this, 8);
      };
    });
  }
  await page.goto(app.url);
  const before = new Set(app.mock.calls.keys());
  await page.getByRole("button", { name: "With Turnlight" }).click();
  await page.getByTestId("panel").getByText("Look at the camera and sign.").waitFor({ timeout: 15_000 });
  for (const [id, call] of app.mock.calls) if (!before.has(id)) call.misread = misread;
  if (slow) {
    const told = await page.getByTestId("panel").getByText(/^Only \d+ pictures a second/).waitFor({ timeout: 15_000 }).then(() => true, () => false);
    check("too few pictures: the signer is told", told);
  }
  return async () => {
    const from = Date.now();
    try {
      await page.getByRole("status").getByText(ending).waitFor({ timeout: 110_000 });
    } catch {
      const seen = [...(await page.locator('[role="status"], [role="alert"]').allTextContents()), ...(await page.locator("ol li").allTextContents()), await panelText(page)];
      return check(`${misread} wrong: the page says "${ending}"`, false, seen.join(" / "));
    }
    console.log(`     ${misread} wrong: ended after ${Math.round((Date.now() - from) / 1000)} s`);
    const heard = (await page.getByTestId("told").locator("dd").allTextContents()).filter((_, i) => i % 2);
    check(`${misread} wrong: the page says "${ending}"`, true);
    check(`${misread} wrong: what was heard is shown for every turn`, heard.join("|") === wanted.join("|"), heard.join(" | "));
    check(`${misread} wrong: Chloe asked again`, (await page.locator("ol li").allTextContents()).some((c) => c.includes("I didn't follow that")));
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/misread-${misread}.png` });
    check(`${misread} wrong: no page errors`, errors.length === 0, errors.join(" / "));
  };
};

try {
  // Started one after the other, so each page knows its own call. Then both play side by side.
  const once = await run(1, "The open day stays in February.", [WRONG, "They arrived this morning. I have them here.", "I can bring them tomorrow. Who is free to help me put them up?"]);
  const twice = await run(2, "The light moved, but the words came out wrong.", [WRONG, WRONG], true);
  await Promise.all([once(), twice()]);
  check("every call was hung up", app.mock.calls.size === 0);
} catch (error) {
  check("the run finished", false, String(error).split("\n").slice(0, 3).join(" "));
} finally {
  await browser.close();
  await app.close();
}
