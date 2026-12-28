// A dry run of the edit without a browser: every element it moves exists, every time is a real second of the film, ids are unique, nobody's caption overlaps.
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const H = path.dirname(fileURLToPath(import.meta.url)), html = fs.readFileSync(path.join(H, "index.html"), "utf8"), bad = [];
const ids = [...html.split("<script>")[0].matchAll(/ id="([^"]+)"/g)].map(m => m[1]), have = new Set(ids);
ids.filter((x, i) => ids.indexOf(x) !== i).forEach(x => bad.push("id twice: " + x));
const el = () => ({ style: {}, children: [], querySelector: el });
const doc = { getElementById: id => (have.has(id) ? el() : null), querySelectorAll: () => [] };
const code = html.split("<script>").pop().split("</script>")[0], end = +html.match(/data-duration="([\d.]+)" data-width/)[1]; let n = 0;
const target = t => { for (const s of [t].flat()) if (typeof s === "string") { const id = s.match(/^#([\w-]+)/); if (id && !have.has(id[1])) bad.push("no element " + s); } else if (!s) bad.push("empty target"); };
const at = (t, v, what) => { n++; const d = (v?.duration ?? 0); if (!Number.isFinite(t) || !Number.isFinite(d) || t < 0 || t + d > end + 1.2) bad.push(`${what}: ${t} + ${d}`); };
const tl = { to: (e, v, t) => { target(e); at(t, v, "to " + e); }, set: (e, v, t) => { target(e); at(t, v, "set " + e); }, fromTo: (e, a, v, t) => { target(e); at(t, v, "fromTo " + e); } };
new Function("document", "gsap", "window", code)(doc, { timeline: () => tl, set: target }, {});
const caps = [...fs.readFileSync(path.join(H, "../turnlight.srt"), "utf8").matchAll(/(\d+):(\d+):(\d+),(\d+) --> (\d+):(\d+):(\d+),(\d+)\n(.+)/g)].map(m => ({ a: m[1] * 3600 + m[2] * 60 + +m[3] + m[4] / 1e3, b: m[5] * 3600 + m[6] * 60 + +m[7] + m[8] / 1e3, t: m[9].replace(/^(Ben|Chloe|Turnlight|Sam, by Turnlight): /, "") }));
caps.forEach((c, i) => { if (caps[i + 1] && c.b > caps[i + 1].a + .001) bad.push("captions overlap: " + c.t); if (c.b - c.a < .5) bad.push(`short caption ${(c.b - c.a).toFixed(2)} s: ${c.t}`); if (c.t.length / (c.b - c.a) > 26) bad.push(`fast caption ${(c.t.length / (c.b - c.a)).toFixed(0)}/s: ${c.t}`); });
console.log(`${n} moves, ${have.size} elements, ${caps.length} captions`, bad.length ? "\n  " + bad.join("\n  ") : "all fine"); process.exit(bad.length ? 1 : 0);
