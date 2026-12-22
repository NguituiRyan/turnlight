// Records every fixed line with the local Kokoro voice: the two hearing people in the practice meeting (public/voices)
// and the mock's stand-in speech (mock/audio). Needs Python with kokoro-onnx, and ffmpeg.
//   KOKORO_PYTHON=... node scripts/make-voices.ts        only the lines that have no recording yet; --all for every line

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { slug } from "../mock/server.ts";
import { cueText, replies, sampleLines, talk } from "../src/core/script.ts";

const voices = { Ben: "am_michael", Chloe: "bf_emma" } as const;
const jobs = [
  ...[...talk, ...replies].map((l) => ({ text: l.text, voice: voices[l.who], out: `public/voices/${l.id}.mp3` })),
  ...sampleLines.flatMap((l) => l.mock).map((p) => ({ text: p.text, voice: "af_heart", out: `mock/audio/${slug(p.text)}.mp3` })),
  ...(["claim-first", "claim", "still", "correction"] as const).map((c) => {
    const text = cueText(c, "Sam");
    return { text, voice: "af_heart", out: `mock/audio/${slug(text)}.mp3` };
  }),
].filter((job) => process.argv.includes("--all") || !existsSync(job.out));
const python = String.raw`
import json, subprocess, sys
from kokoro_onnx import Kokoro
job = json.load(sys.stdin)
kokoro = Kokoro(job["model"], job["voices"])
for line in job["jobs"]:
    audio, rate = kokoro.create(line["text"], voice=line["voice"], speed=1.05, lang="en-gb" if line["voice"].startswith("b") else "en-us")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "f32le", "-ar", str(rate), "-ac", "1", "-i", "-", "-b:a", "48k", line["out"]], input=audio.astype("float32").tobytes(), check=True)
    print(line["out"], round(len(audio) / rate, 2), flush=True)
`;
const cache = join(homedir(), ".cache", "hyperframes", "tts");
const input = JSON.stringify({ model: join(cache, "models", "kokoro-v1.0.onnx"), voices: join(cache, "voices", "voices-v1.0.bin"), jobs });
const run = spawnSync(process.env.KOKORO_PYTHON ?? "python", ["-c", python], { input, stdio: ["pipe", "inherit", "inherit"] });
if (run.status !== 0) process.exit(1);

// For any other text the mock hums: a wordless placeholder that can't be mistaken for real speech output.
for (const n of [1, 2, 3, 4]) {
  const source = `sine=frequency=180:duration=${n},tremolo=f=5:d=0.8,volume=0.5`;
  spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", source, "-b:a", "48k", `mock/audio/hum-${n}.mp3`], { stdio: "inherit" });
}
spawnSync(
  "ffmpeg",
  ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=size=320x240:rate=15:duration=2", "-pix_fmt", "yuv420p", "mock/placeholder.mp4"],
  { stdio: "inherit" },
);
