// The edit. Everything is a function of the film's own time, so any second can be drawn on its own.
const $ = (s) => document.getElementById(s), all = (s) => [...document.querySelectorAll(s)], tl = gsap.timeline({ paused: true });
const S = C.say, IN = "power3.out", MOVE = "power3.inOut";
const show = (el, a, b, fade = 0) => { gsap.set(el, { autoAlpha: a > 0 ? 0 : 1 }); if (a > 0) tl.to(el, { autoAlpha: 1, duration: fade || .001 }, a); if (b < C.end) tl.to(el, { autoAlpha: 0, duration: fade || .001 }, b - (fade || .001)); };
const from = (el, t, v, d = .6, ease = IN, more = {}) => { const to = {}; for (const k in v) to[k] = /scale|opacity/.test(k) ? 1 : 0; tl.fromTo(el, v, { ...to, duration: d, ease, ...more }, t); };
const take = (t) => (t < 40 ? C.take1.at + t - C.take1.from : C.take2.at + t - C.take2.from);

// ---- one light in the room: the same cues and easing as film/hf/prep.py
const move = (k) => (k < .5 ? 4 * k ** 3 : 1 - (2 - 2 * k) ** 3 / 2);
const lamp = (t) => { let u = -1, on = 0; for (const c of C.lamp) { if (t < c.t) break; const k = c.d ? Math.min(1, (t - c.t) / c.d) : 1; if ("u" in c) u += (c.u - u) * move(k); if ("on" in c) on += (c.on - on) * k; } return [u, on]; };
const speaking = (who, t) => C.meeting.some((m) => m.who === who && t > m.at && t < m.end);
const PANES = [["Ben", -1], ["Sam", 0], ["Chloe", 1]].map(([who, u]) => ({ who, u, shade: $("p" + who).querySelector(".shade"), rim: $("p" + who).querySelector(".rim"), bars: [...$("b" + who).children] }));
const paint = (t) => {
  const [u, on] = lamp(t), hers = t > C.swing - .1, hum = t > S.n2.at && t < S.n2.end;                // before Turnlight the lamp only ever passes over Sam
  for (const p of PANES) {
    const lit = on * Math.max(0, 1 - Math.abs(u - p.u) / .5) ** .7, talks = speaking(p.who, t) || (hum && p.who !== "Sam" && lit > .8);
    const gets = p.who !== "Sam" || hers; p.shade.style.opacity = (p.who === "Sam" ? .76 : .72) * (1 - (gets ? lit : .16 * lit)) + .02; p.rim.style.opacity = gets ? lit : 0;
    p.bars.forEach((b, i) => { const v = talks ? .22 + .78 * Math.abs(Math.sin(t * 9.7 + i * 1.9) * Math.sin(t * 4.3 + i * .7)) : .1; b.style.transform = `scaleY(${v.toFixed(3)})`; b.style.opacity = talks ? 1 : .35; });
  }
};
let now = 0; const clock = { get t() { return now; }, set t(v) { now = v; paint(v); } };
tl.fromTo(clock, { t: 0 }, { t: C.end, duration: C.end, ease: "none" }, 0); paint(0);

// ---- 1. without
show("#room", 0, C.s3 + .55, 0); tl.set("#room", { autoAlpha: 1 }, C.s8 - .47);
tl.fromTo("#room", { autoAlpha: 1 }, { autoAlpha: 0, duration: .5, immediateRender: false }, C.s3 - .05);
show("#floorfade", 0, C.s3); tl.set("#floorfade", { autoAlpha: 1 }, C.s8 - .45);
const cam = $("cam");
tl.fromTo(cam, { scale: 1.1 }, { scale: 1.02, duration: 8.2, ease: "power2.out" }, 0);
tl.to(cam, { scale: 1.07, duration: S.n1.at - 8.4, ease: "sine.inOut" }, 8.3);
tl.to(cam, { scale: 1.2, duration: 1.5, ease: MOVE }, S.n1.at - .3);
tl.to(cam, { scale: 1.03, duration: 1.1, ease: MOVE }, C.s2 - .35);
tl.to(cam, { scale: 1.0, duration: C.swing - C.s2 - .9, ease: "sine.inOut" }, C.s2 + .8);
tl.to(cam, { scale: 1.1, duration: C.s3 - C.swing + .4, ease: "power2.out" }, C.swing);
tl.set(cam, { scale: 1.0 }, C.s8 - .5); tl.to(cam, { scale: 1.055, duration: S.n11.at - C.s8 + .1, ease: "sine.inOut" }, C.s8 - .48);
tl.to(cam, { scale: 1.3, x: -284, duration: 1.3, ease: MOVE }, S.n11.at - .36); tl.to(cam, { scale: 1.335, x: -306, duration: C.end - S.n11.at - .96, ease: "sine.out" }, S.n11.at + .95);
tl.to(["#pBen", "#pChloe", "#bSam"], { opacity: 0, duration: .5 }, S.n11.at - .36);
SIGNS.forEach(([, at, d], i) => { const id = "#signs" + i; gsap.set(id, { opacity: 0 }); tl.to(id, { opacity: 1, duration: .2 }, at); tl.to(id, { opacity: 0, duration: .2 }, at + d - .22); });
tl.to(["#pBen .name", "#pChloe .name"], { opacity: 0, duration: .3 }, S.n1.at - .25); tl.to(["#pBen .name", "#pChloe .name"], { opacity: 1, duration: .3 }, C.s2 + .3);   // the close-up would cut them in half
// what Sam signed: hardly visible while it happens, then the only thing left in the light
gsap.set("#unheard", { opacity: 0 }); tl.to("#unheard", { opacity: .42, duration: .4 }, C.sign + .2);
tl.to("#unheard", { opacity: .16, duration: 1.2 }, C.sign + 4.4); tl.to("#unheard", { opacity: 1, duration: .5 }, S.n1.at + .1);
tl.fromTo("#unheard", { scale: 1, y: -10 }, { scale: 1.16, y: -66, duration: 1.3, ease: IN, immediateRender: false }, S.n1.at + .1); tl.to("#unheard", { opacity: 0, duration: .3 }, C.s2 - .25);

// ---- 2. the rule
show("#ruleA", N.n2[0].a, N.n2[1].a - .05); from("#ruleA .w", N.n2[0].a, { y: 44, opacity: 0 }, .5, IN, { stagger: .11 });
show("#ruleB", N.n2[1].a - .05, N.n2[1].b + .32, .06); from("#ruleB .w", N.n2[1].a, { y: 40, opacity: 0 }, .45, IN, { stagger: .16 });
tl.fromTo("#flat path", { strokeDashoffset: 100 }, { strokeDashoffset: 0, duration: 1.1, ease: "none" }, N.n2[1].a + .3);
show("#ruleC", N.n3[0].a - .02, N.n3b[0].a - .06, .05); from("#thisis", N.n3[0].a, { x: -30, opacity: 0 }, .35); from("#logo", N.n3[0].a + .22, { scale: .3, opacity: 0 }, .5, "back.out(1.6)");
tl.fromTo("#word", { clipPath: "inset(-20% 100% -20% 0%)" }, { clipPath: "inset(-20% -4% -20% 0%)", duration: .6, ease: "power2.out" }, N.n3[0].a + .32);
show("#ruleD", N.n3b[0].a - .05, C.s3 + .1, .1); from("#ruleD .w", N.n3b[0].a, { y: 44, opacity: 0 }, .5, IN, { stagger: .12 });

// ---- 3 and 7. the real take in its window; the glow behind it goes to whoever has the floor
show("#desk", C.s3 - .05, C.s8 + .05, .5);
show("#plS", C.s4 - .2, C.s7 - .1, .5);
for (const [id, a, b] of [["#plC", C.s3 - .1, C.s4 + .3], ["#plS", C.s4 - .2, C.s7]]) tl.fromTo(id, { scale: 1.03 }, { scale: 1.11, duration: b - a, ease: "none", transformOrigin: id === "#plS" ? "17% 60%" : "50% 40%" }, a);
show("#stage3", C.s3 - .1, C.s4 + .2, .2); tl.to("#stage3", { autoAlpha: 1, duration: .25 }, C.s7 - .05); tl.to("#stage3", { autoAlpha: 0, duration: .12 }, C.s8 + .2);
tl.fromTo("#win", { rotationX: 26, y: 190, scale: .86, transformOrigin: "50% 100%" }, { rotationX: 0, y: 0, scale: 1, duration: .95, ease: "power3.out" }, C.s3 - .1);
tl.fromTo("#win", { rotationY: 0 }, { rotationY: -1.6, duration: 9, ease: "sine.inOut" }, C.s3 + .85); tl.to("#win", { rotationY: 1.2, duration: 8, ease: "sine.inOut" }, C.s3 + 9.85);
tl.to("#win", { rotationX: 14, y: -60, scale: .94, duration: .45, ease: "power2.in" }, C.s4 - .28);
tl.fromTo("#win", { rotationX: 0, rotationY: 1.2, y: 120, scale: .92 }, { rotationX: 0, rotationY: -1.2, y: 0, scale: 1, duration: .8, ease: IN, immediateRender: false }, C.s7 - .1);
tl.fromTo("#win", { scale: 1, rotationY: -1.2 }, { scale: 1.02, rotationY: .8, duration: C.s8 - .44 - (C.s7 + .72), ease: "sine.inOut", immediateRender: false }, C.s7 + .72);      // the real pauses stay, but the camera never stops
// the page closes round Sam's picture, and that picture lands on Sam's screen in the room
tl.fromTo("#win", { clipPath: "inset(0px 0px 0px 0px round 20px)" }, { clipPath: "inset(15px 849px 279px 18px round 2px)", x: 385.8, y: 206.6, scale: .9273, rotationY: 0, duration: .62, ease: MOVE, immediateRender: false }, C.s8 - .42);
const SPOT = { Ben: [1026, 223], Chloe: [1026, 473], Sam: [545, 348], none: [960, 480] };
const glow = (who, t, d = .3) => tl.to("#glow", { x: SPOT[who][0], y: SPOT[who][1], duration: d, ease: MOVE }, t);
gsap.set("#glow", { x: SPOT.Ben[0], y: SPOT.Ben[1] });
for (const [t, who] of [[16.2, "Sam"], [20.6, "Chloe"], [22.55, "Sam"], [28.8, "Chloe"]]) glow(who, take(t));
tl.set("#glow", { x: SPOT.Sam[0], y: SPOT.Sam[1], opacity: 1 }, C.s7 - .1); glow("Ben", take(51.65));
tl.to("#glow", { x: 446, y: 560, opacity: .55, duration: .6, ease: MOVE }, C.s4 - .2); tl.to("#glow", { x: 1550, y: 350, opacity: .8, duration: .9, ease: MOVE }, C.s6 - .2);
show("#tag", take(16.35), take(20.0), .15); from("#tag", take(16.35), { scale: .7 }, .4, "back.out(1.7)");
show("#compare", take(26.15), take(32.35), .2); from("#compare", take(26.15), { y: 60 }, .5); from("#compare p", take(27.3), { opacity: 0, x: -24 }, .4);

// ---- 4. how it works
show("#how", C.s4 - .05, C.s5, .14);
tl.fromTo("#hp", { rotationY: 34, x: -170, opacity: 0 }, { rotationY: 7, x: 0, opacity: 1, duration: .9, ease: IN }, C.s4 - .02); tl.to("#hp", { rotationY: 2, duration: C.s5 - C.s4 - 1.6, ease: "sine.inOut" }, C.s4 + .95);
const deck = (list) => list.forEach(([id, t], i) => { gsap.set(id, { opacity: i ? 0 : 1 }); if (i) tl.to(id, { opacity: 1, duration: .16 }, t); });
deck([["#hFloor", 0], ["#hWait", T.st[1]], ["#hAbout", T.st[2]], ["#hSaid", T.st[3]], ["#hMoment", N.n6[1].a]]);
show("#times", C.s4 + .3, S.n5.at - .1, .25); from("#times h2", C.s4 + .35, { y: 24, opacity: 0 }); from("#times .num:first-of-type", N.n4[1].a, { y: 36, opacity: 0 }); from("#num2", N.n4[2].a, { y: 36, opacity: 0 });
tl.fromTo("#bar1", { scaleX: 0, transformOrigin: "0 50%" }, { scaleX: 1, duration: .3, ease: "none" }, N.n4[1].a + .35); tl.fromTo("#bar2", { scaleX: 0, transformOrigin: "0 50%" }, { scaleX: 1, duration: 1.7, ease: "none" }, N.n4[2].a + .25);
show("#drafts", S.n5.at - .08, S.n6.at - .08, .2);
["#d0", "#d1", "#d2", "#d3"].forEach((id, i) => { show(id, T.st[i] - .1, i < 3 ? T.st[i + 1] - .1 : S.n6.at, .1); from(id + " q", T.st[i] - .08, { y: 22 }, .35); });
show("#eyes", N.n5[1].a, T.st[3], .15); show("#ears", T.st[3], S.n6.at, .15); from("#eyes", N.n5[1].a, { x: -26 }, .4); from("#ears", T.st[3], { scale: .9 }, .4, "back.out(2)");
show("#wait", S.n6.at - .05, S.n6b.at - .1, .2); from("#w1", N.n6[0].a + .3, { x: 90, opacity: 0 }, .5); from("#w2", N.n6[1].a, { x: -90, opacity: 0 }, .5); tl.to("#w1", { opacity: .38, scale: .97, duration: .4 }, N.n6[1].a + .15);
show("#count", S.n6b.at - .1, C.s5 + .1, .2); from("#count h2", S.n6b.at, { y: 24, opacity: 0 }, .5);
from("#count .num:nth-of-type(1)", N.n6b[0].a + .3, { y: 30, opacity: 0 }, .5); from("#dotsA i", N.n6b[0].a + .4, { scale: 0 }, .3, "back.out(2)", { stagger: .035 });
from("#count .num:nth-of-type(3)", N.n6b[1].a + .2, { y: 30, opacity: 0 }, .5); from("#dotsB i", N.n6b[1].a + .3, { scale: 0 }, .3, "back.out(2)", { stagger: .035 }); from("#count p", N.n6b[2].a, { opacity: 0 }, .5);

// ---- 5. the word that fell out
show("#wrong", C.s5 - .05, C.s6 + .1, .2);
tl.fromTo("#wp", { rotationY: 34, x: -170, opacity: 0 }, { rotationY: 6, x: 0, opacity: 1, duration: .9, ease: IN }, C.s5); tl.to("#wp", { rotationY: 1, duration: C.s6 - C.s5 - 1.6, ease: "sine.inOut" }, C.s5 + .95);
deck([["#wask", 0], ["#wfix", T.fix], ["#wsaid", T.fixed]]);
tl.fromTo("#wp", { scale: 1 }, { scale: 1.045, duration: .5, ease: MOVE, immediateRender: false }, T.ask);
from("#wh", C.s5 + .2, { opacity: 0 }, .4); from("#turned .sent:nth-of-type(1)", C.s5 + .25, { y: 34, opacity: 0 }, .5); from("#s2a .w", C.s5 + .5, { y: 34, opacity: 0 }, .45, IN, { stagger: .05 });
tl.to("#q1", { y: 330, rotation: 38, opacity: 0, duration: .8, ease: "power2.in" }, T.fall); gsap.set("#slot", { opacity: 0 }); tl.to("#slot", { opacity: 1, duration: .3 }, T.fall + .15);        // its place stays open, so nobody reads the wrong sentence as the signed one
tl.fromTo("#q1", { y: -80, rotation: 0, opacity: 0 }, { y: 0, rotation: 0, opacity: 1, duration: .5, ease: "back.out(1.8)", immediateRender: false }, T.fix + .25); tl.to("#slot", { opacity: 0, duration: .25 }, T.fix + .5); tl.to("#s2b", { opacity: .38, duration: .4 }, T.fix + .3);
from("#wh2", T.heardAs, { opacity: 0 }, .4); from("#s2b", T.heardAs, { y: 40, opacity: 0 }, .55); from("#wf1", T.heardAs + .9, { opacity: 0 }, .5); from("#wf2", T.ask + .2, { opacity: 0 }, .5);

// ---- 6. Google Meet
show("#meet", C.s6 - .05, C.s7 + .1, .2); tl.fromTo("#mb", { rotationY: -24, x: 150, opacity: 0 }, { rotationY: 5, x: 0, opacity: 1, duration: .9, ease: IN }, C.s6);
tl.fromTo("#mb", { rotationY: 5, scale: 1 }, { rotationY: .5, scale: 1.015, duration: C.s7 - C.s6 - .85, ease: "sine.inOut", immediateRender: false }, C.s6 + .92);
const M = N[C.n9]; ["#c0", "#c1", "#c2", "#c3"].forEach((id, i) => from(id, C.s6 + .35 + i * .16, { x: 70, opacity: 0 }, .5));
gsap.set("#pulse", { opacity: 0 }); [0, 174, 348].forEach((y, i) => { const t = M[1].a + i * .55; tl.fromTo("#pulse", { y, opacity: 1, scaleY: 0, transformOrigin: "50% 0" }, { scaleY: 1, duration: .4, ease: "power2.inOut", immediateRender: false }, t); });
if ($("mnote")) { from("#mnote", M[0].a + .8, { opacity: 0 }, .5); gsap.set("#mpic", { opacity: 0 }); tl.to("#mpic", { opacity: 1, duration: .2 }, M[1].a - .1); tl.to("#mform", { opacity: 0, duration: .2 }, M[1].a - .1);
  tl.fromTo(".tile.sam", { boxShadow: "0 0 0 0px #ffb81c" }, { boxShadow: "0 0 0 6px #ffb81c", duration: .3 }, M[1].a + 1.65); }

// ---- 8. the end
show("#endcard", C.s8 - .1, C.end + 1);
["#e0", "#e1", "#e2", "#e3"].forEach((id, i) => { const c = N.n10[i], next = N.n10[i + 1]; show(id, c.a - .04, next ? next.a - .04 : S.n11.at - .05, .08); from(id, c.a, { y: 46, scale: .96 }, .45); });
show("#scrim", S.n11.at - .3, C.end + 1, .6); show("#e4", S.n11.at - .05, C.end + 1, .2); from("#e4 .mark", S.n11.at + .05, { x: 90, opacity: 0 }, .7); from("#e4 .try", S.n11.at + .2, { x: 90, opacity: 0 }, .7); from("#e4 .url", S.n11.at + .3, { x: 90, opacity: 0 }, .7); from("#e4 p", S.n11.at + .45, { opacity: 0 }, .5);

// ---- labels and captions
for (const [id, a, b] of [["#lb1", .5, C.s2 - .1], ["#lb3", C.s3 + .5, C.s4 - .15], ["#lb4", C.s4 + .2, C.s5 - .1], ["#lb5", C.s5 + .15, C.s6 - .1], ["#lb6", C.s6 + .15, C.s7 - .1], ["#lb7", C.s7 + .2, C.s8 - .2]]) show(id, a, b, .2);
CAPS.forEach(([a, b, big], i) => { if (!big) show("#cap" + i, a, b, .07); });
window.__timelines = window.__timelines || {}; window.__timelines["main"] = tl;
