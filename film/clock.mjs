// The film's clock. Every picture, caption and sound reads its time from film/clock.json, so a new narration moves everything together.
// Lengths come from film/audio/voice.json (measured by film/audio/voice.py). Until that exists, the estimates in lines.json stand in.
// Run: node film/clock.mjs
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const H = path.dirname(fileURLToPath(import.meta.url)), J = f => JSON.parse(fs.readFileSync(path.join(H, f), "utf8"));
const L = J("lines.json"), F = path.join(H, "audio/voice.json"), measured = fs.existsSync(F) ? J("audio/voice.json") : {};
const n9 = "n9" + L.meet, dur = id => measured[id]?.seconds ?? L.lines[id].est, r = x => +x.toFixed(3);
const say = {}, at = (id, t) => (say[id] = { at: r(t), end: r(t + dur(id)) }).end;

// 1. The practice meeting without Turnlight. Recorded voices and the avatar's own clip. One line of Chloe's is left out, and the film says "shortened".
const meeting = [["ben-1", "Ben", .5, 5.352], ["chloe-1", "Chloe", 5.98, 2.592], ["ben-2", "Ben", 8.8, 4.368], ["ben-3", "Ben", 13.4, 4.44]]
  .map(([id, who, t, d]) => ({ id, who, at: t, end: r(t + d) }));
const sign = 9.35;                                          // Sam starts signing, 3.525 s, under Ben's second line
let t = at("n1", 18.3);
// 2. The rule, and the turn
const s2 = r(t + .35); t = at("n2", s2 + .1); t = at("n3", t + .6); t = at("n3b", t + .6);
const swing = r(say.n3.at - .1);                            // the lamp leaves for Sam as the name is said
// 3. Take 1, not cut: from Ben's "Then I think we move it to March" to the end of Chloe's "So we keep the February date"
const s3 = r(t + .75), take1 = { at: s3, from: 14.7, to: 32.7 };
// 4. How it works
const s4 = r(s3 + take1.to - take1.from); t = at("n4", s4 + .55); t = at("n5", t + .55); t = at("n6", t + .5); t = at("n6b", t + .75);
// 5. The mistake
const s5 = r(t + 1.0); t = at("n7", s5 + .5); t = at("n8", t + .6);
// 6. Google Meet, in version A or B
const s6 = r(t + .8); t = at(n9, s6 + .45);
// 7. The same take goes on: Sam's question, and Ben's answer
const s7 = r(t + .9), take2 = { at: s7, from: 42.35, to: 53.75 };
// 8. The end
const s8 = r(s7 + take2.to - take2.from); t = at("n10", s8 + .5); t = at("n11", t + .45);
const end = Math.ceil((t + 3.6) * 30) / 30;

// Where the lamp points: u = -1 Ben, 0 Sam, 1 Chloe; on = how bright. Each cue is reached after "d" seconds.
const lamp = [{ t: 0, u: -1, on: 1, d: 0 }, { t: 5.72, u: 1, d: .5 }, { t: 8.5, u: -1, d: .52 },
  { t: say.n1.at - .15, on: .3, d: .5 }, { t: s2, on: 1, d: .3 }, { t: say.n2.end - 1.35, u: 1, d: .8 }, { t: say.n2.end + .1, on: .12, d: .35 },
  { t: swing, u: 0, d: .95 }, { t: swing + .1, on: 1, d: .5 }, { t: s8 - .5, u: 0, on: 1, d: 0 }].map(c => ({ ...c, t: r(c.t) }));

const sign2 = r(say.n2.at + (measured.n2?.captions[1].at ?? 2.8) - .3);      // Sam signs while the film says that signing makes no sound, and goes on as the lamp turns
const cuts = [0, s2, s3, s4, s5, s6, s7, s8, end];
fs.writeFileSync(path.join(H, "clock.json"), JSON.stringify({ measured: Object.keys(measured).length > 0, meet: L.meet, n9, end: r(end), s2, s3, s4, s5, s6, s7, s8, sign, swing, sign2, sign3: r(sign2 + 3.3), sign4: r(say.n10.end - 2.1), take1, take2, meeting, say, lamp, cuts }, null, 1) + "\n");
console.log(`${Object.keys(measured).length ? "measured" : "ESTIMATED"} narration, film ${end.toFixed(2)} s, cuts ${cuts.map(x => x.toFixed(1)).join(" ")}`);
if (end > 175) throw new Error("Over 2:55. The contest allows 3:00.");
