// The signer's controls, at phone width: a button to start and stop, "Ask me first", Don't say it, Fix and Take back.
// The check that matters: the meeting hears what the signer approved, and nothing else. Takes about 45 seconds.
// Beside it, a desktop run where phrases go out by themselves: Fix, Escape, typed words and "Not for the meeting".
import { check, launch, startApp } from "./browser.ts";

const app = await startApp(5390);
const browser = await launch();

const byThemselves = async () => {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(app.url);
  await page.getByText("More settings").click();
  await page.getByText("3 seconds more", { exact: true }).click();
  await page.getByRole("button", { name: "With Turnlight" }).click();
  const panel = page.getByTestId("panel");
  const row = (text: string) => panel.locator(".phrase", { hasText: text });
  const heard = async () =>
    (await page.locator("ol li strong").locator("..").allTextContents())
      .filter((c) => /^(Sam|Turnlight)/.test(c))
      .map((c) => c.replace(/^(Sam, by Turnlight|Turnlight): /, ""))
      .filter((c) => !c.startsWith("One moment") && !c.startsWith("(two soft notes"));
  const announced = "Sam is signing. You will hear an AI translation. It can make mistakes.";

  await row("They arrived").getByRole("button", { name: "Fix" }).click({ timeout: 40_000 });
  const box = panel.getByLabel("What you meant");
  await box.fill("They came to me.");
  await row("I have them here.").waitFor({ timeout: 15_000 });
  check("fixing: new phrases still appear, and the typing is kept", (await box.inputValue()) === "They came to me.");
  await page.waitForTimeout(5500);
  check("fixing: nothing is said meanwhile", (await heard()).join("|") === announced, (await heard()).join(" | "));
  await box.fill("  ");
  await panel.getByRole("button", { name: "Say this instead" }).click();
  await page.waitForTimeout(300);
  check("fixing: an empty box doesn't let the first words go", await box.isVisible());
  await box.fill("They came to me.");
  await panel.getByRole("button", { name: "Say this instead" }).click();
  await row("They came to me.").getByText("Said, corrected").waitFor({ timeout: 10_000 });

  await panel.getByRole("button", { name: "Hold the voice" }).dblclick(); // the second click is a slip
  await panel.getByText("Voice on hold").waitFor({ timeout: 2000 });
  await page.waitForTimeout(5500);
  check("Hold, clicked twice: nothing more is said", (await heard()).join("|") === [announced, "They came to me."].join("|"), (await heard()).join(" | "));
  const typing = panel.getByLabel("Type words for the voice to say");
  const long = "I can bring the posters tomorrow, and I need somebody who can help me put them up in the hall.";
  await typing.fill(long);
  await page.keyboard.press("Enter");
  await panel.locator(".hears", { hasText: long }).waitFor({ timeout: 10_000 });
  await page.keyboard.press("Escape");
  await panel.getByRole("button", { name: "Let it speak" }).click({ timeout: 500 }); // a hand on its way to the button
  await panel.getByText("Nothing right now").waitFor({ timeout: 700 });
  check("Escape stops typed words too, though the voice was on hold already", await panel.getByText("Voice on hold").isVisible());
  await panel.getByRole("button", { name: "Not for the meeting" }).click();
  await row("I have them here.").getByText("Not said").waitFor({ timeout: 3000 });
  await typing.fill("The posters are here.");
  await page.keyboard.press("Enter");
  await page.locator("ol li", { hasText: "The posters are here." }).first().waitFor({ timeout: 10_000 });
  await page.getByText("Oh, that changes things.").waitFor({ timeout: 30_000 });
  const [cut] = (await heard()).splice(2, 1);
  const wanted = [announced, "They came to me.", cut, "The posters are here."];
  check("the meeting heard the fix and the typed words, and nothing that was dropped", (await heard()).join("|") === wanted.join("|"), (await heard()).join(" | "));
  check("the caption of what Escape cut off ends where the voice did", Boolean(cut?.endsWith(" \u2026") && long.startsWith(cut.slice(0, -2))), cut);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/by-themselves.png` });
  check("by themselves: no page errors", errors.length === 0, errors.join(" / "));
  await page.getByRole("button", { name: "Stop the meeting" }).click();
  await page.context().close();
};

const askFirst = async () => {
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

  await row("They arrived").getByText("Waiting for you").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(2000);
  check("ask first: nothing is said without a yes", !(await captions()).some((c) => c.includes("They arrived")));
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/ask-phone.png` });
  await row("They arrived").getByRole("button", { name: "Say it", exact: true }).click();
  await row("They arrived").getByText("Said", { exact: true }).waitFor({ timeout: 8000 });

  await row("this morning.").getByRole("button", { name: "Don't say it" }).click({ timeout: 15_000 });
  await row("this morning.").getByText("Not said").waitFor();

  await row("I have them").getByRole("button", { name: "Fix" }).click({ timeout: 15_000 });
  await panel.getByLabel("What you meant").fill("The posters are already here.");
  await panel.getByText("Also send this fix to Sign-Speak").click();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/fix-phone.png` });
  await panel.getByRole("button", { name: "Say this instead" }).click();
  await row("The posters are already here.").getByText("Said, corrected").waitFor({ timeout: 10_000 });
  check("fix: the correction went to Sign-Speak's feedback endpoint", feedback.join() === "200", feedback.join());

  await row("I can bring them tomorrow.").getByRole("button", { name: "Say it", exact: true }).click({ timeout: 40_000 });
  await row("I can bring them tomorrow.").getByRole("button", { name: "Take back" }).click({ timeout: 15_000 });
  await row("Who is free").getByRole("button", { name: "Say it", exact: true }).click({ timeout: 15_000 });
  await page.getByText("The open day stays in February.").waitFor({ timeout: 40_000 });

  const said = (await captions()).filter((c) => /^(Sam|Turnlight)/.test(c)).map((c) => c.replace(/^(Sam, by Turnlight|Turnlight): /, ""));
  const lines = said.filter((s) => !s.startsWith("One moment") && !s.startsWith("(two soft notes"));
  // Taken back while it sounded, so its caption ends where the voice did.
  const takenBack = lines[4] ?? "";
  check("the caption of what was taken back claims no more than was heard", takenBack.endsWith(" \u2026") && "I can bring them tomorrow.".startsWith(takenBack.slice(0, -2)), takenBack);
  const wanted = [
    "Sam is signing. You will hear an AI translation. It can make mistakes.",
    "They arrived",
    "The posters are already here.",
    "Sam is signing.",
    takenBack,
    "Correction. Please ignore that last part.",
    "Who is free to help me put them up?",
  ];
  check("the end of each turn is captioned too", said.filter((s) => s.startsWith("(two soft notes")).length === 2);
  check("the meeting heard exactly what the signer approved", lines.join("|") === wanted.join("|"), lines.join(" | "));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("no sideways scrolling", wide <= 0, `${wide}px`);
  check("no page errors", errors.length === 0, errors.join(" / "));
};

try {
  await Promise.all([askFirst(), byThemselves()]);
  check("every call was hung up", app.mock.calls.size === 0);
} catch (error) {
  check("the run finished", false, String(error).split("\n").slice(0, 3).join(" "));
} finally {
  await browser.close();
  await app.close();
}
