// Writes film/hf/index.html (the edit), film/cues.json (moments the sound must hit) and film/turnlight.srt from film/clock.json.
// Run: node film/hf/build.mjs [--strict]     --strict stops when a picture is missing, instead of drawing a grey box
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const H = path.dirname(fileURLToPath(import.meta.url)), F = path.join(H, ".."), STRICT = process.argv.includes("--strict");
const J = f => JSON.parse(fs.readFileSync(path.join(F, f), "utf8")), C = J("clock.json"), L = J("lines.json"), S = C.say, r = x => +x.toFixed(3);
const has = f => fs.existsSync(path.join(H, f)), measured = has("../audio/voice.json") ? J("audio/voice.json") : {};
const missing = [], need = f => { if (!has(f)) missing.push(f); return f; };

// ---- captions: every spoken word, with who says it
const NAMES = ["Ben", "Chloe", "Turnlight", "Sam, by Turnlight"], caps = [];
const spread = (parts, a, b) => { const n = parts.map(p => p.length + 6), all = n.reduce((x, y) => x + y); let t = a; return parts.map((text, i) => ({ text, a: r(t), b: r(t += (b - a) * n[i] / all) })); };
const narr = id => (measured[id]?.captions?.map(c => ({ text: c.text, a: r(S[id].at + c.at), b: r(S[id].at + c.end) })) ?? spread(L.lines[id].text.split("|").map(x => x.trim()), S[id].at, S[id].end));
const N = Object.fromEntries(Object.keys(S).map(id => [id, narr(id)]));
const BIG = new Set(["n2", "n3", "n3b", "n10", "n11"]);              // these lines are the picture itself, in large type
for (const id in N) for (const c of N[id]) caps.push({ ...c, who: "", big: BIG.has(id) });
const talk = { "ben-1": ["So, the open day. The print shop is two weeks behind,", "and we still have no posters."], "chloe-1": ["Right. Without posters nobody will know about it."],
  "ben-2": ["Then I think we move it to March.", "It's a pain, but I don't see another way."], "ben-3": ["Nobody has said anything, so that's decided.", "I'll tell everyone tonight."] };
for (const m of C.meeting) for (const c of spread(talk[m.id], m.at, m.end)) caps.push({ ...c, who: m.who });
// what is heard in take 1, at the seconds of the take
const heard = [[14.75, 16.2, "Ben", "Then I think we move it to March. …"], [16.2, 17.35, "Turnlight", "Sam is signing."], [17.35, 19.95, "Turnlight", "You will hear an AI translation. It can make mistakes."],
  [20.1, 22.4, "Chloe", "March is busy for everyone, but okay. If there's …"], [22.4, 24.45, "Turnlight", "One moment, please. Sam hasn't finished."], [24.5, 26.0, "Sam, by Turnlight", "They arrived this morning."],
  [28.7, 32.0, "Chloe", "Oh, that changes things. So we keep the February date."], [42.5, 43.6, "Sam, by Turnlight", "I can bring …"], [46.2, 48.8, "Sam, by Turnlight", "them tomorrow. Who's free to help me put them up?"], [51.55, 53.7, "Ben", "I'm free. I'll help you put them up."]];
const film = t => r(t < 40 ? C.take1.at + t - C.take1.from : C.take2.at + t - C.take2.from);
for (const [a, b, who, text] of heard) caps.push({ a: film(a), b: film(b), who, text });
caps.sort((x, y) => x.a - y.a);
for (const c of caps) c.text = c.text.replace("A.S.L.", "ASL");
for (const c of caps) if (!c.big) c.b = r(c.b + .12);
for (let i = 1; i < caps.length; i++) if (caps[i - 1].b > caps[i].a) caps[i - 1].b = caps[i].a;
const stamp = t => { const m = Math.round(t * 1000); return `${String(Math.floor(m / 36e5)).padStart(2, 0)}:${String(Math.floor(m / 6e4) % 60).padStart(2, 0)}:${String(Math.floor(m / 1000) % 60).padStart(2, 0)},${String(m % 1000).padStart(3, 0)}`; };
fs.writeFileSync(path.join(F, "turnlight.srt"), caps.map((c, i) => `${i + 1}\n${stamp(c.a)} --> ${stamp(c.b)}\n${c.who ? c.who + ": " : ""}${c.text}\n`).join("\n"));

// ---- photographs of the real panel
const shots = has("assets/cap/shots.json") ? JSON.parse(fs.readFileSync(path.join(H, "assets/cap/shots.json"), "utf8")) : {};
const state = (name, re, not) => { const s = (shots[name] ?? []).find(x => re.test(x.text) && !(not && not.test(x.text))); if (!s) missing.push(`${name}: ${re}`); return s ? `assets/cap/${s.file}` : ""; };
const pic = (id, src, label) => src && has(src) ? `<img id="${id}" class="shot" src="${src}" alt="">` : `<div id="${id}" class="shot none">${label}</div>`;
const P = { floor: state("run", /^You have the floor/), reading: state("run", /I can bring them tomorrow\.[^|\/]*Still reading/), moment: state("run", /One moment, please/), about: state("run", /I can bring\s[^|\/]*About to be said/), said: state("run", /I can bring\s[^|\/]*Said/) };
for (const k of ["ask", "fix", "said"]) need(`assets/cap/mistake-${k}.png`);
const A = C.meet === "A"; for (const f of A ? ["assets/meet/meet.mp4"] : ["assets/cap/addon-form.png", "assets/cap/addon-floor.png"]) need(f);
for (const f of ["cut/room-a.mp4", "cut/room-b.mp4", "cut/beam-a.mp4", "cut/beam-b.mp4", "cut/plate.jpg", "cut/side.jpg", "cut/take1.mp4", "cut/take2.mp4", "cut/sam.mp4", "cut/sam-b.mp4", "rest.jpg"]) need("assets/" + f);

// ---- moments shared with the sound
const T = { fall: r(N.n7[1].a + .45), heardAs: r(N.n7[2].a - .1), ask: r(N.n8[1].a), doubt: r(N.n8[2].a), fix: r(N.n8[3].a + .5), fixed: r(N.n8[4].a + .1),
  st: [N.n5[0].a + .1, N.n5[0].a + 1.5, N.n5[2].a + .1, N.n5[2].a + 1.9].map(r) };
fs.writeFileSync(path.join(F, "cues.json"), JSON.stringify({ fall: [T.fall], tick: [...T.st, T.ask, T.fix, T.fixed, N.n4[0].a + .25, N.n4[1].a + .2].map(r).sort((a, b) => a - b) }) + "\n");

// when Sam signs in the room: the first sample line twice, then the second
const SIGNS = [["sam", C.sign, 3.5], ["sam", C.sign2, 3.5], ["sam-b", C.sign3, Math.min(5.15, C.s3 + .7 - C.sign3)], ["sam-b", C.sign4, 5.15]].map(([f, a, d]) => [f, r(a), r(d)]);
const video = (id, src, at, d, extra = "", track = 1) => `<video id="${id}" class="clip" muted playsinline data-start="${r(at)}" data-duration="${r(d)}" data-track-index="${track}" src="${src}" ${extra}></video>`;
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const words = (s, cls = "") => s.split(" ").map(w => `<span class="w ${cls}">${esc(w)}</span>`).join(" ");
const icon = (id = "") => `<svg ${id && `id="${id}"`} class="icon" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#14202e"/><rect x="11" y="16" width="42" height="32" rx="7" fill="none" stroke="#ffb81c" stroke-width="7"/></svg>`;
const person = (n, i) => `<div class="pane" id="p${n}"><div class="glass"><div class="face"><div class="disc ${n}">${i}</div></div><div class="shade"></div></div><div class="name">${n}</div><div class="bars" id="b${n}">${"<i></i>".repeat(15)}</div><div class="rim"></div></div>`;
const dots = id => `<div class="dots" id="${id}">${Array.from({ length: 30 }, (_, i) => `<i class="${i < 28 ? "yes" : "no"}"></i>`).join("")}</div>`;

const body = `
<div id="room" class="layer">
 <div id="cam">
  ${video("roomA", "assets/cut/room-a.mp4", 0, C.s3 + .9, "", 0)}
  ${video("roomB", "assets/cut/room-b.mp4", C.s8 - .5, C.end - C.s8 + .5, "", 0)}
  ${person("Ben", "B")}${person("Chloe", "C")}
  <div class="pane" id="pSam"><div class="glass"><div class="face paper"><img src="assets/rest.jpg" alt="">${SIGNS.map(([f, at, d], i) => `<div class="signs" id="signs${i}">${video("sam" + i, `assets/cut/${f}.mp4`, at, d, "", i % 2 ? 4 : 1)}</div>`).join("")}</div><div class="shade"></div></div><div class="name">Sam (avatar)</div><div class="bars" id="bSam">${"<i></i>".repeat(15)}</div><div class="rim"></div></div>
 <div id="air">${video("beamA", "assets/cut/beam-a.mp4", 0, C.s3 + .9, "", 3)}${video("beamB", "assets/cut/beam-b.mp4", C.s8 - .5, C.end - C.s8 + .5, "", 3)}</div>
 </div>
 <div id="unheard"><div class="small">Signed, without a sound</div><div class="line">They arrived this morning.</div><div class="line">I have them here.</div></div>
</div>
<div id="floorfade" class="layer"></div>
<div id="rule" class="big"><div id="ruleA">${words("Meeting apps give the floor")}<div class="l2">${words("to whoever makes")} <span class="w amber">sound.</span></div></div>
 <div id="ruleB"><div class="huge">${words("Signing makes")} <span class="w">none.</span></div><svg id="flat" viewBox="0 0 900 20"><path d="M4 10H896" pathLength="100"/></svg></div>
 <div id="ruleC" class="mark"><span id="thisis">This is</span>${icon("logo")}<b id="word">Turnlight</b></div>
 <div id="ruleD" class="huge">${words("When you sign,")} <span class="amber">${words("the meeting turns to you.")}</span></div></div>

<div id="desk" class="layer"><img class="plate" id="plC" src="assets/cut/plate.jpg" alt=""><img class="plate" id="plS" src="assets/cut/side.jpg" alt=""><div id="glow"></div></div>
<div id="stage3" class="layer three">
 <div id="win">${video("t1", "assets/cut/take1.mp4", C.take1.at, C.take1.to - C.take1.from, "", 2)}${video("t2", "assets/cut/take2.mp4", C.take2.at, C.take2.to - C.take2.from + .4, "", 2)}
  <div id="compare"><div class="row"><em>Signed</em><span>They arrived this morning. <mark>I have them here.</mark></span></div><div class="row"><em>Heard</em><span>They arrived this morning.</span></div><p>One sentence was lost. The point still got across.</p></div></div>
 <div id="tag" class="tag"><b>0.3 s</b>after signing<br>was noticed</div>
</div>

<div id="how" class="layer three">
 <div class="card" id="hp">${pic("hFloor", P.floor, "panel: You have the floor")}${pic("hWait", P.reading, "panel: Still reading")}${pic("hAbout", P.about, "panel: About to be said")}${pic("hSaid", P.said, "panel: Said")}${pic("hMoment", P.moment, "panel: One moment, please")}</div>
 <div class="side" id="times"><h2>From the moment signing is noticed</h2>
  <div class="num"><b class="amber">0.3 s</b><span>The meeting hears “Sam is signing”</span></div><div class="track"><i id="bar1" class="amberbar" style="width:30px"></i></div>
  <div class="num" id="num2"><b>8.7 s</b><span>It hears the first translated phrase</span></div><div class="track"><i id="bar2" style="width:870px"></i></div><p>Take 1, 23 December</p></div>
 <div class="side" id="drafts"><h2>One phrase of take 1, slowed down</h2>
  <div class="slot"><div class="draft" id="d0"><span class="chip grey">Still reading</span><q>I can do this.</q></div><div class="draft" id="d1"><span class="chip grey">Still reading</span><q>I can bring them tomorrow.</q></div>
  <div class="draft" id="d2"><span class="chip line">About to be said</span><q>I can bring</q></div><div class="draft" id="d3"><span class="chip full">Said</span><q>I can bring</q></div></div>
  <div class="who" id="eyes"><i class="lock"></i>Only Sam sees this</div><div class="who amber" id="ears"><i class="wave"></i>Now the meeting hears it</div></div>
 <div class="side" id="wait"><h2>Chloe starts talking before the words are ready</h2><div class="say chloe" id="w1"><em>Chloe</em>March is busy for everyone, but okay. If there's …</div><div class="say light" id="w2"><em>Turnlight</em>One moment, please. Sam hasn't finished.</div></div>
 <div class="side" id="count"><h2>30 live readings of each sample line</h2>
  <div class="num"><b class="amber">28 of 30</b><span>They arrived this morning.<br>I have them here.</span></div>${dots("dotsA")}
  <div class="num"><b class="amber">28 of 30</b><span>I can bring them tomorrow.<br>Who is free to help me put them up?</span></div>${dots("dotsB")}<p>Both sentences got across. Real API, 23 December.<br>Signed by <span class="one">Sign-Speak's</span> avatar.</p></div>
</div>

<div id="wrong" class="layer three">
 <div class="card" id="wp">${["ask", "fix", "said"].map(k => pic("w" + k, `assets/cap/mistake-${k}.png`, "panel: mistake, " + k)).join("")}</div>
 <div class="side" id="turned"><h2 id="wh">Signed</h2><div class="sent">They arrived this morning.</div><div class="sent" id="s2a">${["We", "don't", "need", "to", "change", "the", "date."].map((w, i) => i === 1 ? `<span class="w hole" id="hole"><i id="slot"></i><span id="q1">${w}</span></span>` : `<span class="w" id="q${i}">${w}</span>`).join("")}</div>
  <h2 id="wh2">IRIS 5 read</h2><div class="sent" id="s2b">They arrived this morning, <span class="red">so we need to change the date.</span></div>
  <p id="wf1">The “not” was lost in 5 of 19 live readings of this sentence.</p><p id="wf2">That day the wrong sentence was spoken, so we built this check. It would have stopped 2 of the 4 wrong readings we had logged in full.</p></div>
</div>

<div id="meet" class="layer three">
 <div class="browser" id="mb"><div class="bar"><i></i><i></i><i></i><span>${A ? "Google Meet, seen from the second device" : "Stand-in meeting, drawn for this film"}</span></div><div class="view">${A ? video("mv", "assets/meet/meet.mp4", C.s6, C.s7 - C.s6, "", 2) : `<div class="tile sam"><img src="assets/rest.jpg" alt=""><span>Sam (avatar)</span></div><div class="tile ben"><div class="disc Ben">B</div><span>Ben</span></div><div class="tile chloe"><div class="disc Chloe">C</div><span>Chloe</span></div>${pic("mform", "assets/cap/addon-form.png", "add-on: start")}${pic("mpic", "assets/cap/addon-floor.png", "add-on: You have the floor")}`}</div></div>
 <div id="chain"><div class="node" id="c0">Your camera</div><div class="node lit" id="c1">${icon()}Turnlight</div><div class="node" id="c2">Your microphone</div><div class="node" id="c3">Everyone in the meeting</div><i id="pulse"></i></div>
 ${A ? "" : `<p id="mnote">Not tested in a real Google Meet yet.</p>`}
</div>

<div id="endcard"><div class="huge lim" id="e0">Reads ASL only.</div><div class="huge lim" id="e1">Makes mistakes.</div><div class="huge lim" id="e2">Not an interpreter.</div>
 <div id="e3" class="huge amber">It gets you your turn.</div>
 <div id="scrim"></div><div id="e4"><div class="mark">${icon()}<b>Turnlight</b></div><div class="try">Try it now</div><div class="url">turnlight-asl.vercel.app</div><p>Built with IRIS 5 by <span class="one">Sign-Speak.</span><br>Written with Claude Code, reviewed with OpenAI Codex.<br>No Deaf person has tested it yet.</p></div></div>

<div id="vig"></div>
<div id="labels">${[["lb1", "Practice meeting, without Turnlight. Shortened.", "Sam: Sign-Speak's avatar. Ben and Chloe: recorded voices."], ["lb3", "Practice meeting, with Turnlight. Real run of 23 December, take 1, not cut.", "Sam: Sign-Speak's avatar. Ben and Chloe: recorded voices."],
  ["lb4", "The panel only Sam sees, from the same run, played back by the page", ""], ["lb5", "Real reading of 22 December, played back by the page. Signer: Sign-Speak's avatar", ""], ["lb6", A ? "The Chrome add-on in a real Google Meet" : "The real Chrome add-on, run on our stand-in page with scripted signing", A ? "" : "The meeting around it is drawn."],
  ["lb7", "The same take, a few seconds later. The pauses are real.", "Sam: Sign-Speak's avatar. Ben and Chloe: recorded voices."]].map(([id, a, b]) => `<div class="lb" id="${id}"><b>${a}</b>${b && `<span>${b}</span>`}</div>`).join("")}</div>
<div id="caps">${caps.map((c, i) => c.big ? "" : `<div class="cap" id="cap${i}">${c.who ? `<em class="${NAMES.indexOf(c.who) > 1 ? "Light" : c.who}">${c.who}</em>` : ""}<span>${esc(c.text)}</span></div>`).join("")}</div>`;

const css = fs.readFileSync(path.join(H, "film.css"), "utf8"), js = fs.readFileSync(path.join(H, "film.js"), "utf8");
fs.writeFileSync(path.join(H, "index.html"), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Turnlight, the film</title>
<script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
<style>
${css}</style></head>
<body><div id="root" data-composition-id="main" data-start="0" data-duration="${C.end}" data-width="1920" data-height="1080" data-fps="30">${body}
</div>
<script>
const C = ${JSON.stringify(C)}, N = ${JSON.stringify(N)}, T = ${JSON.stringify(T)}, SIGNS = ${JSON.stringify(SIGNS)}, CAPS = ${JSON.stringify(caps.map(({ a, b, big }) => [a, b, big ? 1 : 0]))};
${js}</script></body></html>
`);
if (missing.length) { console.log("missing:\n  " + missing.join("\n  ")); if (STRICT) process.exit(1); }
console.log(`index.html written, ${caps.length} captions, scene 6 version ${C.meet}`);
