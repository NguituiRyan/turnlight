// The page as a judge meets it: the public address, the code from the form, one full practice meeting on the real API.
// Uses about 0.4 credits of the page's own key.
//   ACCESS_CODE=... node tests/e2e/site.ts [--phone] [https://turnlight-asl.vercel.app]
// Without a code it plays the saved run instead, as a visitor without one would. That uses no credit.
import { parseArgs } from "node:util";
import { check, launch } from "./browser.ts";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { phone: { type: "boolean", default: false } } });
const site = positionals[0] ?? "https://turnlight-asl.vercel.app";
const saved = !process.env.ACCESS_CODE;
const browser = await launch();
try {
  const page = await (await browser.newContext({ viewport: values.phone ? { width: 375, height: 812 } : { width: 1280, height: 900 } })).newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()} ${new URL(r.url()).pathname}`));
  await page.goto(saved ? site : `${site}/#code=${process.env.ACCESS_CODE}`);
  await page.getByRole("button", { name: "Watch a saved run" }).waitFor({ timeout: 20_000 });
  check("no test mode", !(await page.getByText("Test mode.").isVisible()));
  check("the footer credit is there", (await page.getByRole("link", { name: /Rytrix/ }).getAttribute("href")) === "https://rytrix.co.ke");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/site-${values.phone ? "phone" : "desktop"}-start.png` });
  await page.getByRole("button", { name: saved ? "Watch a saved run" : "With Turnlight" }).click();
  const ending = page.locator('[role="status"], [role="alert"]:not(.warning)', { hasText: /open day stays|words came out wrong|No signing was noticed|Sign-Speak|server|session|code/ });
  await ending.first().waitFor({ timeout: 90_000 });
  const outcome = (await ending.first().textContent())?.trim() ?? "";
  const told = await page.getByTestId("told").locator("dd").allTextContents();
  for (const [i, text] of told.entries()) console.log(`     ${i % 2 ? "heard: " : "signed:"} ${text}`);
  // A wrong reading is the API's doing, and the page then says so. What must never happen is a run that breaks.
  check(saved ? "the saved run played to its end" : "the meeting ran to its end on the real API", /open day stays|words came out wrong/.test(outcome), outcome.split("The avatar was given")[0]);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/site-${values.phone ? "phone" : "desktop"}-end.png` });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("no sideways scrolling", wide <= 0, `${wide}px`);
  check("no page errors or failed requests", problems.length === 0, problems.join(" / "));
} catch (error) {
  check("the run finished", false, String(error).split("\n").slice(0, 3).join(" "));
} finally {
  await browser.close();
}
