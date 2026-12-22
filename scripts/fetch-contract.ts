// npm run contract: saves Sign-Speak's published API contracts in .contract/, for tests/contract.test.ts.
// They are public and need no key. They are theirs, so they are not kept in this repository.

import { mkdir, writeFile } from "node:fs/promises";
import { OFFICIAL_BASE } from "../server/signspeak.ts";

await mkdir(".contract", { recursive: true });
for (const name of ["openapi.json", "asyncapi.json"]) {
  const response = await fetch(`${OFFICIAL_BASE}/${name}`, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`${name}: ${response.status}`);
  const text = await response.text();
  const { info } = JSON.parse(text) as { info: { version: string } };
  await writeFile(`.contract/${name}`, text);
  console.log(`.contract/${name}, version ${info.version}`);
}
