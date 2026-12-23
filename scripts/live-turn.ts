// Everything that needs the real API and a quiet computer, in one go: one browser at a time, at most 45 minutes, at most
// 20 credits. The count alone takes about 14. The rules for the count were fixed beforehand in runs/PLAN-2026-12-23.md.
//   node scripts/live-turn.ts                       everything
//   node scripts/live-turn.ts --only=readings,film  some of it
//   node scripts/live-turn.ts --mock --count=3      a rehearsal against the mock (GitHub: "Rehearsal")
// The judges' access code is read from SUBMISSION.md, which isn't in git. It is never printed, filmed or saved.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { mkdir, readdir, readFile } from "node:fs/promises";
import { freemem } from "node:os";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    only: { type: "string", default: "site,readings,film,me,encode" },
    count: { type: "string", default: "30" },
    minutes: { type: "string", default: "45" },
    credits: { type: "string", default: "20" },
    mock: { type: "boolean", default: false },
  },
});
const RAW = "film-raw";
const OUT = values.mock ? `${RAW}/runs` : "runs";
const only = new Set(values.only.split(","));
const deadline = Date.now() + Number(values.minutes) * 60_000;
const left = () => (deadline - Date.now()) / 60_000;
await mkdir(RAW, { recursive: true });
await mkdir(OUT, { recursive: true });

if (existsSync(".env")) process.loadEnvFile(".env");
const code = !values.mock && existsSync("SUBMISSION.md") ? (/#code=([\w-]+)/.exec(readFileSync("SUBMISSION.md", "utf8"))?.[1] ?? "") : "";
const secrets = [code, process.env.SIGN_SPEAK_API_KEY, process.env.SIGN_SPEAK_API_KEY_SITE, process.env.ACCESS_CODE].filter((s): s is string => Boolean(s && s.length > 5));
const log = (text: string) => {
  const safe = secrets.reduce((t, s) => t.replaceAll(s, "(hidden)"), text);
  console.log(safe);
  appendFileSync(`${RAW}/turn.log`, `${new Date().toISOString().slice(11, 19)} ${safe}\n`);
};

/** Credits used today by both keys together. Null if it can't be read: then the keys' own limits still hold. */
async function used(): Promise<number | null> {
  if (values.mock) return 0;
  const today = Math.floor(Date.now() / 86_400_000) * 86_400;
  const response = await fetch(`https://api.sign-speak.com/v1/usage?start_time=${today}&group_by=api_key`, { headers: { Authorization: `Bearer ${process.env.SIGN_SPEAK_API_KEY}` } }).catch(() => null);
  if (!response?.ok) return null;
  const { data } = (await response.json()) as { data: { credits?: number }[] };
  return data.reduce((sum, row) => sum + (row.credits ?? 0), 0);
}
const before = await used();
const spent = async () => {
  const now = await used();
  return now === null || before === null ? null : Number((now - before).toFixed(2));
};

/** One check in its own process, so its browser and server are gone before the next one starts. */
async function run(name: string, minutes: number, script: string, args: string[], env: Record<string, string> = {}): Promise<boolean> {
  // Other work shares this computer: start nothing while memory is short, and wait at most three minutes for it.
  for (let tries = 0; freemem() / 2 ** 30 < 1.2 && !values.mock; tries++) {
    if (tries === 18) return log(`\n## ${name}: skipped, only ${(freemem() / 2 ** 30).toFixed(1)} GB of memory is free`), false;
    await new Promise((resolve) => setTimeout(resolve, 10_000));
  }
  const cost = await spent();
  if (left() < minutes) return log(`\n## ${name}: skipped, ${left().toFixed(0)} minutes left and it may take ${minutes}`), false;
  if (cost !== null && cost >= Number(values.credits)) return log(`\n## ${name}: skipped, ${cost} credits used in this turn`), false;
  log(`\n## ${name} (${left().toFixed(0)} minutes left, ${cost ?? "unknown"} credits used, ${(freemem() / 2 ** 30).toFixed(1)} GB free)`);
  const child = spawn(process.execPath, [script, ...args, ...(values.mock ? ["--mock"] : [])], { env: { ...process.env, ACCESS_CODE: "", ...env }, stdio: ["ignore", "pipe", "pipe"] });
  for (const stream of [child.stdout, child.stderr]) {
    let rest = "";
    stream.setEncoding("utf8").on("data", (text: string) => {
      const lines = (rest + text).split("\n");
      rest = lines.pop()!;
      for (const line of lines) if (line.trim()) log(line.trimEnd());
    });
    stream.on("end", () => rest.trim() && log(rest));
  }
  const timer = setTimeout(() => child.kill(), (minutes + 1) * 60_000);
  const status = await new Promise<number | null>((resolve) => child.on("close", resolve));
  clearTimeout(timer);
  if (status !== 0) log(`     ${name} ended with ${status ?? "a timeout"}`);
  return status === 0;
}
const started = new Date().toISOString().slice(0, 19).replaceAll(":", "-");
/** The newest result of this turn. Results of earlier days don't count. */
const newest = async (part: string) => {
  const file = (await readdir(OUT)).filter((f) => f.includes(part) && f.endsWith(".json") && f >= started).sort().pop();
  return file ? { file: `${OUT}/${file}`, run: JSON.parse(await readFile(`${OUT}/${file}`, "utf8")) as Record<string, unknown> } : null;
};

const free = freemem() / 2 ** 30;
if (free < 1.5 && !values.mock) throw new Error(`Only ${free.toFixed(1)} GB of memory is free. Wait until 1.5 GB is.`);
if (spawnSync("ffmpeg", ["-version"]).status !== 0) throw new Error("ffmpeg is missing.");
log(`# Turn of ${new Date().toISOString().slice(0, 16)} UTC, ${values.minutes} minutes, at most ${values.credits} credits${values.mock ? ", REHEARSAL AGAINST THE MOCK" : ""}`);

// 1. What a judge does: the public page, the code from the form, one live meeting, at both widths.
if (only.has("site") && !values.mock) {
  if (!code) log("\n## The public page: skipped, no access code in SUBMISSION.md");
  else {
    await run("The public page with the judges' code, desktop", 3, "tests/e2e/site.ts", [], { ACCESS_CODE: code });
    await run("The public page with the judges' code, phone", 3, "tests/e2e/site.ts", ["--phone"], { ACCESS_CODE: code });
  }
}

// 2. The count. The number was decided beforehand. Whatever comes out is what the film says.
let fair = true;
if (only.has("readings")) {
  await run("The count", 17, "tests/e2e/reading.ts", ["--careful", `--count=${values.count}`, "--minutes=16", "--name=count", `--out=${OUT}`, "public/samples/posters.mp4", "public/samples/tomorrow.mp4"]);
  const count = await newest("-count");
  const first = (count?.run.result as Record<string, Record<string, number>> | undefined)?.["posters.mp4"];
  if (first) {
    const both = first["both sentences"] ?? 0;
    fair = both * 2 > (first.readings ?? 0);
    log(`     The first line: both sentences in ${both} of ${first.readings} live readings, the point in ${both + (first["only the point"] ?? 0)}. ${fair ? "The line stays." : "Half or fewer: the plan says to cut the line, so nothing is filmed with it."}`);
  }
}

// 3. The film's footage: the first of at most three takes in which both lines get across without signing again.
let take = 0;
if (only.has("film") && fair) {
  for (let n = 1; n <= 3 && !take; n++) {
    const ran = await run(`Take ${n}`, 3, "tests/e2e/live.ts", [`--out=${OUT}`, `--film=${RAW}/take-${n}`, `--publish=${RAW}/saved-run-${n}`]);
    const last = await newest("-hands-free");
    if (ran && String(last?.run.outcome).startsWith("The open day stays") && (last?.run.read as string[]).length === 2) take = n;
  }
  log(take ? `     Take ${take} is the one for the film.` : "     No take for the film.");
}

// 4. A visitor's own camera, played by the avatar.
if (only.has("me")) await run("The visitor's own camera", 4, "tests/e2e/me.ts", [`--out=${OUT}`, `--camera=${RAW}`]);

// 5. Only now, with every browser closed, turn the pictures into a film.
if (only.has("encode") && take) await run("Making the film file", 4, "tests/e2e/film.ts", [`${RAW}/take-${take}`]);

log(`\n# Done with ${left().toFixed(0)} minutes left. Credits used in this turn: ${(await spent()) ?? "unknown"}. Log: ${RAW}/turn.log`);
