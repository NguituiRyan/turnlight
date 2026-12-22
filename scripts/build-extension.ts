// Builds the Chrome add-on into extension/dist and packs it as public/turnlight-addon.zip, so the page can offer it.
// The add-on talks to one Turnlight server: TURNLIGHT_ORIGIN, or the public one.

import { copyFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { build, type Plugin } from "esbuild";
import { manifest } from "../extension/manifest.ts";

export const PUBLIC_ORIGIN = "https://turnlight-asl.vercel.app";

/** The panel's stylesheet is imported as text with Vite's `?inline`; esbuild needs to be told what that means. */
const inlineCss: Plugin = {
  name: "inline-css",
  setup(b) {
    b.onResolve({ filter: /\.css\?inline$/ }, ({ path, importer }) => ({
      path: resolve(dirname(importer), path.replace("?inline", "")),
      namespace: "inline-css",
    }));
    b.onLoad({ filter: /.*/, namespace: "inline-css" }, async ({ path }) => ({ contents: await readFile(path, "utf8"), loader: "text" }));
  },
};

export async function buildExtension(out: string, origin: string, pages?: string): Promise<void> {
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  await build({
    entryPoints: ["background", "content", "microphone"].map((name) => `extension/${name}.ts`),
    outdir: out,
    bundle: true,
    format: "iife",
    target: "chrome116",
    legalComments: "none",
    define: { TURNLIGHT_ORIGIN: JSON.stringify(origin) },
    plugins: [inlineCss],
  });
  await writeFile(join(out, "manifest.json"), `${JSON.stringify(manifest(origin, pages), null, 2)}\n`);
  await copyFile("extension/icon.png", join(out, "icon.png"));
}

/** A plain zip file: one folder, deflated entries. */
async function zip(folder: string, name: string): Promise<Buffer> {
  const files: Buffer[] = [];
  const index: Buffer[] = [];
  let offset = 0;
  for (const file of (await readdir(folder)).sort()) {
    const data = await readFile(join(folder, file));
    const packed = deflateRawSync(data);
    const path = Buffer.from(`${name}/${file}`);
    const about = Buffer.alloc(26);
    about.writeUInt16LE(20, 0); // version needed
    about.writeUInt16LE(8, 4); // deflate
    about.writeUInt16LE(0x5c21, 8); // 1 Jan 2026, so the same files always give the same zip
    about.writeUInt32LE(crc32(data), 10);
    about.writeUInt32LE(packed.length, 14);
    about.writeUInt32LE(data.length, 18);
    about.writeUInt16LE(path.length, 22);
    files.push(Buffer.from("PK\x03\x04", "latin1"), about, path, packed);
    const where = Buffer.alloc(14);
    where.writeUInt32LE(offset, 10);
    index.push(Buffer.from("PK\x01\x02\x14\x00", "latin1"), about, where, path);
    offset += 4 + about.length + path.length + packed.length;
  }
  const count = files.length / 4;
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, directory, end]);
}

if (import.meta.main) {
  const origin = (process.env.TURNLIGHT_ORIGIN || PUBLIC_ORIGIN).replace(/\/+$/, "");
  await buildExtension("extension/dist", origin);
  await writeFile("public/turnlight-addon.zip", await zip("extension/dist", "turnlight-addon"));
  console.log(`Add-on for ${origin}: extension/dist and public/turnlight-addon.zip`);
}
