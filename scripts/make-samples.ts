// npm run samples: has Sign-Speak's avatar sign the practice meeting's two lines, and saves the clips for the page.
// The page shows the clips only when they came from the real API; from the mock they are saved and labelled "none".
// Costs credit: about 15 seconds of generated video. Pass --avatar=<id> to pick another avatar.

import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { configFrom, isMock } from "../server/handlers.ts";
import type { SampleManifest } from "../src/room/sample.ts";
import { sampleLines } from "../src/core/script.ts";

interface Generation {
  id: string;
  status: "queued" | "in_progress" | "completed" | "failed" | "canceled";
  error?: { message?: string } | null;
  output?: { url: string; duration_sec?: number } | null;
}

const { values } = parseArgs({
  options: { avatar: { type: "string", default: "default-female" }, model: { type: "string", default: "slg.3.md" }, out: { type: "string", default: "public/samples" } },
});
if (existsSync(".env")) process.loadEnvFile(".env");
const config = configFrom(process.env);
if (!config) throw new Error("Put SIGN_SPEAK_API_KEY in .env first.");
const headers = { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json" };

async function ask(path: string, init: RequestInit = {}): Promise<Generation> {
  const response = await fetch(config!.baseUrl + path, { ...init, headers });
  const body = (await response.json()) as Generation & { error?: { message?: string } };
  if (!response.ok) throw new Error(`${response.status}: ${body.error?.message}`);
  return body;
}

await mkdir(values.out, { recursive: true });
const clips = await Promise.all(
  sampleLines.map(async ({ id, text }) => {
    let job = await ask("/sign/generations", { method: "POST", body: JSON.stringify({ model: values.model, input: { text }, avatar: values.avatar }) });
    while (job.status === "queued" || job.status === "in_progress") {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      job = await ask(`/sign/generations/${job.id}`);
    }
    if (job.status !== "completed" || !job.output) throw new Error(`${id}: ${job.status} ${job.error?.message ?? ""}`);
    const video = await fetch(job.output.url);
    if (!video.ok) throw new Error(`${id}: the clip couldn't be downloaded (${video.status}).`);
    const file = `${id}.mp4`;
    await writeFile(`${values.out}/${file}`, Buffer.from(await video.arrayBuffer()));
    console.log(`${id}: ${job.output.duration_sec ?? "?"} s, ${job.id}`);
    return { id, file };
  }),
);
const manifest: SampleManifest = { source: isMock(config) ? "none" : "sign-speak", avatar: values.avatar, clips };
await writeFile(`${values.out}/manifest.json`, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Source: ${manifest.source}`);
