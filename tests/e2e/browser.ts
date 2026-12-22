// Shared by the browser checks: starts the page with the mock on its own ports, and a Chromium with a fake camera.
import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, type LaunchOptions } from "playwright-core";
import { createServer } from "vite";
import { startMock } from "../../mock/server.ts";

export async function startApp(port: number) {
  const mock = await startMock(port + 1);
  process.env.SIGN_SPEAK_API_KEY = mock.key;
  process.env.SIGN_SPEAK_BASE_URL = mock.baseUrl;
  delete process.env.ACCESS_CODE;
  const vite = await createServer({ logLevel: "error", server: { port, strictPort: true, hmr: false, watch: null }, cacheDir: "node_modules/.vite" });
  await vite.listen();
  return {
    mock,
    url: `http://localhost:${port}/`,
    close: async () => {
      await vite.close();
      await mock.close();
    },
  };
}

/** Any Chromium that Playwright has already downloaded, or CHROMIUM_PATH. */
export function chromiumPath(): string | undefined {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const root = join(homedir(), process.platform === "win32" ? "AppData/Local/ms-playwright" : ".cache/ms-playwright");
  if (!existsSync(root)) return undefined;
  const build = readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).sort().pop();
  const paths = ["chrome-win64/chrome.exe", "chrome-win/chrome.exe", "chrome-linux/chrome", "chrome-linux64/chrome"];
  return build && paths.map((p) => join(root, build, p)).find(existsSync);
}

export const launchOptions: LaunchOptions = {
  executablePath: chromiumPath(),
  headless: true,
  args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--mute-audio"],
};

export const launch = () => chromium.launch(launchOptions);

export function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) process.exitCode = 1;
}
