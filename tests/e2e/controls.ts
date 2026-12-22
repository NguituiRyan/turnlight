// The signer's controls, at phone width: a button to start and stop, "Ask me first", Don't say it, Fix and Take back.
// The check that matters: the meeting hears what the signer approved, and nothing else. Takes about 45 seconds.
import { check, launch, startApp } from "./browser.ts";

const app = await startApp(5390);
const browser = await launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
  const errors: string[] = [];
  const feedback: number[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => r.url().endsWith("/api/feedback") && feedback.push(r.status()));
  await page.goto(app.url);
  await page.getByText("Ask me first", { exact: true }).click();
  await page.getByText("More settings").click();
  await page.getByText("With a button", { exact: true }).click();
  await page.getByRole("button", { name: "With Turnlight" }).click();

  const panel = page.getByTestId("panel");
  const row = (text: string) => panel.locator(".phrase", { hasText: text });
  const captions = () => page.locator("ol li strong").locator("..").allTextContents();
  await panel.getByRole("button", { name: "I'm done signing" }).waitFor({ timeout: 40_000 });
  await panel.getByText("You have the floor").waitFor({ timeout: 2000 });
  check("with a button: signing starts and the floor is taken", true);

  await row("Wait, please.").getByText("Waiting for you").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(2000);
  check("ask first: nothing is said without a yes", !(await captions()).some((c) => c.includes("Wait, please.")));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ask-phone.png` });
  await row("Wait, please.").getByRole("button", { name: "Say it", exact: true }).click();
  await row("Wait, please.").getByText("Said", { exact: true }).waitFor({ timeout: 8000 });

  await row("The posters arrived").getByRole("button", { name: "Don't say it" }).click({ timeout: 15_000 });
  await row("The posters arrived").getByText("Not said").waitFor();

  await row("We do not need").getByRole("button", { name: "Fix" }).click({ timeout: 15_000 });
  await panel.getByLabel("What you meant").fill("The posters are already here.");
  await panel.getByText("Also send this fix to Sign-Speak").click();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fix-phone.png` });
  await panel.getByRole("button", { name: "Say this instead" }).click();
  await row("The posters are already here.").getByText("Said, corrected").waitFor({ timeout: 10_000 });
  check("fix: the correction went to Sign-Speak's feedback endpoint", feedback.join() === "200", feedback.join());

  await row("I can bring them on Friday.").getByRole("button", { name: "Say it", exact: true }).click({ timeout: 40_000 });
  await row("I can bring them on Friday.").getByRole("button", { name: "Take back" }).click({ timeout: 15_000 });
  await row("Who is free").getByRole("button", { name: "Say it", exact: true }).click({ timeout: 15_000 });
  await page.getByText("The open day stays in February.").waitFor({ timeout: 40_000 });

  const said = (await captions()).filter((c) => c.startsWith("Sam")).map((c) => c.replace("Sam, by Turnlight: ", ""));
  const wanted = [
    "Sam is signing. You will hear an AI translation. It can make mistakes.",
    "Wait, please.",
    "The posters are already here.",
    "Sam is signing.",
    "I can bring them on Friday.",
    "Correction. Please ignore that last part.",
    "Who is free to help me put them up?",
  ];
  const lines = said.filter((s) => !s.startsWith("One moment"));
  check("the meeting heard exactly what the signer approved", lines.join("|") === wanted.join("|"), lines.join(" | "));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("no sideways scrolling", wide <= 0, `${wide}px`);
  check("no page errors", errors.length === 0, errors.join(" / "));
  check("the call was hung up", app.mock.calls.size === 0);
} catch (error) {
  check("the run finished", false, String(error).split("\n").slice(0, 3).join(" "));
} finally {
  await browser.close();
  await app.close();
}
