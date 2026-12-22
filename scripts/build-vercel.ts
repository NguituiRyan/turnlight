// Packs dist/ and the API functions as .vercel/output, for `vercel deploy --prebuilt`.
// The Sign-Speak key is not in here: it lives in the Vercel project's environment variables.

import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const out = ".vercel/output";
const save = (path: string, value: unknown) => writeFile(path, JSON.stringify(value, null, 2));
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await cp("dist", `${out}/static`, { recursive: true });
// The same small function at each address, so no rewriting is needed.
for (const name of ["status", "session", "speech", "feedback"]) {
  const fn = `${out}/functions/api/${name}.func`;
  await build({ entryPoints: ["server/vercel.ts"], outfile: `${fn}/index.mjs`, bundle: true, platform: "node", target: "node24", format: "esm" });
  await save(`${fn}/.vc-config.json`, { runtime: "nodejs24.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration: 30 });
}
await save(`${out}/config.json`, {
  version: 3,
  routes: [
    {
      src: "/(.*)",
      headers: {
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Permissions-Policy": "camera=(self), microphone=(), geolocation=()",
        "Content-Security-Policy": "frame-ancestors 'none'",
      },
      continue: true,
    },
    { src: "/assets/(.*)", headers: { "Cache-Control": "public, max-age=31536000, immutable" }, continue: true },
    { handle: "filesystem" },
    { src: "/(.*)", status: 404, dest: "/404.html" },
  ],
});
console.log(`Ready: ${out}`);
