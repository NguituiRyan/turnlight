// Runs the practice meeting in a real browser against the mock, over a real WebRTC call:
// without Turnlight the light never reaches the signer; with it, the signer is heard. Takes about 45 seconds.
import type { Page } from "playwright-core";
import { check, launch, startApp } from "./browser.ts";

const app = await startApp(5190);
const browser = await launch();
const shots = process.env.SHOTS;

async function open(width: number, height: number): Promise<{ page: Page; errors: string[] }> {
  const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && !m.text().includes("404") && errors.push(m.text()));
  await page.goto(app.url);
  await page.getByText("Test mode.").waitFor();
  return { page, errors };
}

/** Records every change of the light, the panel's title and the phrase states. */
async function record(page: Page): Promise<void> {
  await page.evaluate(() => {
    const seen = ((window as unknown as { seen: string[] }).seen = [] as string[]);
    setInterval(() => {
      const light = document.querySelector<HTMLElement>('[data-active="true"]')?.dataset.person ?? "none";
      const panel = document.querySelector('[data-testid="panel"]')?.shadowRoot;
      const title = panel?.querySelector(".status")?.textContent ?? "no panel";
      const phrases = [...(panel?.querySelectorAll(".phrase") ?? [])].map((p) => `${p.querySelector(".words")?.textContent}=${p.querySelector(".state")?.textContent}`);
      const line = JSON.stringify({ light, title, phrases });
      if (seen.at(-1) !== line) seen.push(line);
    }, 40);
  });
}
interface Moment {
  light: string;
  title: string;
  phrases: string[];
}
const moments = async (page: Page): Promise<Moment[]> =>
  (await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).map((s) => JSON.parse(s) as Moment);

const without = async () => {
  const { page, errors } = await open(1280, 900);
  await record(page);
  await page.getByRole("button", { name: "Without Turnlight" }).click();
  await page.getByText("The open day moved to March.").waitFor({ timeout: 40_000 });
  const seen = await moments(page);
  check("without: Ben and Chloe both had the light", ["Ben", "Chloe"].every((who) => seen.some((m) => m.light === who)));
  check("without: the signer never had the light", seen.every((m) => m.light !== "You"));
  check("without: no page errors", errors.length === 0, errors.join(" / "));
  await page.context().close();
};

const withIt = async (width: number, height: number, label: string) => {
  const { page, errors } = await open(width, height);
  if (shots) await page.screenshot({ path: `${shots}/page-${label}.png`, fullPage: true });
  await record(page);
  await page.getByRole("button", { name: "With Turnlight" }).click();
  await page.getByTestId("panel").getByText("You have the floor").waitFor({ timeout: 30_000 });
  await page.waitForTimeout(6500);
  if (shots) {
    await page.screenshot({ path: `${shots}/with-${label}.png` });
  }
  await page.getByText("The open day stays in February.").waitFor({ timeout: 60_000 });
  const seen = await moments(page);
  const spoken = (text: string) => seen.some((m) => m.phrases.includes(`${text}=Said`));
  check(`${label}: the light moved to the signer`, seen.some((m) => m.light === "You"));
  check(`${label}: the first turn was spoken in full`, ["Wait, please.", "The posters arrived this morning.", "We do not need to move the open day."].every(spoken));
  check(`${label}: the second turn was spoken in full`, ["I can bring them on Friday.", "Who is free to help me put them up?"].every(spoken));
  check(`${label}: the turn was held after the hands stopped`, seen.some((m) => m.title === "Still your turn"));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(`${label}: no sideways scrolling`, wide <= 0, `${wide}px`);
  check(`${label}: no page errors`, errors.length === 0, errors.join(" / "));
  console.log(`     ${await page.getByText("In this run, the meeting heard").textContent()}`);
  await page.context().close();
};

try {
  // Real time matters here, so the runs share one browser side by side instead of queueing.
  await Promise.all([without(), withIt(1280, 900, "desktop"), withIt(375, 812, "phone")]);
  const calls = [...app.mock.calls.values()];
  check("every call was hung up", calls.length === 0, `${calls.length} left open`);
} catch (error) {
  check("the run finished", false, String(error).split("\n")[0]);
} finally {
  await browser.close();
  await app.close();
}
