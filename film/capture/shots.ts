// Sharp pictures of the real page for the film's close-ups, three times normal size. Copied into tests/e2e/ of the main branch and run there.
// The saved run it plays is the film's own take 1: the same events from the Sign-Speak API, replayed by the page's "Watch a saved run".
// Nothing here asks the API for anything.   node tests/e2e/filmshots.ts <folder with run.json> <out>
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { check, launch } from "./browser.ts";

const [run, out] = process.argv.slice(2) as [string, string];
const SITE = "https://turnlight-asl.vercel.app/";
await mkdir(out, { recursive: true });
const browser = await launch();
const log: Record<string, { t: number; file: string; text: string }[]> = {};

async function open(): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 3 })).newPage();
  await page.route("**/api/**", (route) => (route.request().url().endsWith("/api/status") ? route.continue() : route.abort())); // no live session, whatever happens
  await page.route("**/recording/*", async (route) => {
    const file = new URL(route.request().url()).pathname.split("/").pop()!;
    await route.fulfill({ body: await readFile(join(run, file)), contentType: file.endsWith(".json") ? "application/json" : "audio/mpeg" });
  });
  await page.goto(SITE);
  await page.evaluate(() => document.fonts.ready);
  if (await page.getByText(/Test mode|Placeholder/).count()) throw new Error("The page is in test mode.");
  return page;
}

/** A picture of the panel each time its words change. */
function watch(page: Page, name: string) {
  const seen: { t: number; file: string; text: string }[] = (log[name] = []);
  const panel = page.getByTestId("panel");
  const from = Date.now();
  let going = true;
  let last = "";
  const loop = (async () => {
    while (going) {
      const text = await panel.evaluate((el) => {
        const all = (q: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(q)].map((e) => e.innerText.trim()).join(" / ");
        return [all(".status"), all(".hears"), all(".phrase"), all(".doubt")].join(" | ");
      }).catch(() => last);
      if (text !== last) {
        last = text;
        const file = `${name}-${String(seen.length).padStart(2, "0")}.png`;
        const t = (Date.now() - from) / 1000;
        await panel.screenshot({ path: join(out, file) }).then(() => seen.push({ t, file, text }), () => {});
      }
      await page.waitForTimeout(40);
    }
  })();
  return async () => { going = false; await loop; };
}

try {
  const top = await open();
  await top.screenshot({ path: join(out, "page.png") });
  await top.close();

  const saved = await open();
  await saved.getByRole("button", { name: "Watch a saved run" }).click();
  const done = watch(saved, "run");
  await saved.getByRole("status").getByText("The open day stays in February.").waitFor({ timeout: 90_000 });
  await done();
  check("the panel of take 1 was photographed", log.run!.length > 6, `${log.run!.length} pictures`);

  const wrong = await open();
  await wrong.getByRole("button", { name: "Watch it catch a mistake" }).click();
  const over = watch(wrong, "mistake");
  const panel = wrong.getByTestId("panel");
  await panel.getByText("Waiting for your yes").waitFor({ timeout: 45_000 });
  await wrong.waitForTimeout(4500);
  await panel.screenshot({ path: join(out, "mistake-ask.png") });
  const row = panel.locator(".phrase", { hasText: "so we need to change the date" });
  await row.getByRole("button", { name: "Fix" }).click();
  await wrong.waitForTimeout(500);
  await panel.screenshot({ path: join(out, "mistake-fix.png") });
  await panel.getByRole("button", { name: "Say this instead" }).click();
  await panel.locator(".phrase", { hasText: "We don't need to change the date." }).getByText("Said").waitFor({ timeout: 30_000 });
  await panel.screenshot({ path: join(out, "mistake-said.png") });
  await over();
  check("the mistake was photographed", log.mistake!.length > 3, `${log.mistake!.length} pictures`);
} finally {
  await writeFile(join(out, "shots.json"), JSON.stringify(log, null, 1) + "\n");
  await browser.close();
}
