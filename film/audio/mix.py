"""The film's sound: narration, the practice meeting, the untouched sound of take 1, our own score and our own effects.
The score and the effects are made here from arithmetic: no samples, no libraries, nothing anyone else owns.
usage: python3 film/audio/mix.py   (needs voice/*.wav, film/clock.json, ffmpeg; writes mix.flac, film.srt and mix-report.txt)"""
import json, pathlib, subprocess
import numpy as np, soundfile as sf, pyloudnorm
from scipy.signal import butter, fftconvolve, sosfilt

HERE, SR = pathlib.Path(__file__).parent, 48000
C = json.loads((HERE.parent / "clock.json").read_text(encoding="utf8"))
END = C["end"]; N = int(END * SR); rng = np.random.default_rng(5)
db = lambda x: 10 ** (x / 20)
tt = lambda s: np.arange(int(s * SR)) / SR
bus = lambda: np.zeros((N, 2), np.float64)
low = lambda x, f, o=2: sosfilt(butter(o, f, "low", fs=SR, output="sos"), x, axis=0)
high = lambda x, f, o=2: sosfilt(butter(o, f, "high", fs=SR, output="sos"), x, axis=0)

def put(to, x, at, gain=1.0, pan=0.0):
    if x.ndim == 1: x = np.stack([x * np.cos((pan + 1) * np.pi / 4), x * np.sin((pan + 1) * np.pi / 4)], 1) * 2 ** .5
    i = int(at * SR); x = x[max(0, -i):]; i = max(0, i); n = min(len(x), N - i)
    if n > 0: to[i:i + n] += x[:n] * gain

def load(path, start=None, length=None):
    cut = (["-ss", str(start)] if start is not None else []) + ["-i", str(path)] + (["-t", str(length)] if length else [])
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", *cut, "-vn", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)

METER = pyloudnorm.Meter(SR)
def level(x, lufs):
    y = np.pad(x, (0, max(0, int(.5 * SR) - len(x))))
    return x * db(lufs - METER.integrated_loudness(y))

def edges(x, a=.02, b=.06):
    x = x.copy(); n, m = int(a * SR), int(b * SR); x[:n] *= np.linspace(0, 1, n); x[-m:] *= np.linspace(1, 0, m); return x

# ---- voices
voice, meeting, take = bus(), bus(), bus()
for name, s in C["say"].items(): put(voice, level(high(load(HERE / "voice" / f"{name}.wav"), 70), -16), s["at"])
for m in C["meeting"]: put(meeting, level(load(HERE / "meeting" / f"{m['id']}.mp3"), -17.5), m["at"], pan=-.35 if m["who"] == "Ben" else .35)
for k in ("take1", "take2"):                                   # one level for the whole take, so nothing inside it is changed
    s = C[k]; put(take, edges(load(HERE.parent / "hf/assets/take.mp4", s["from"], s["to"] - s["from"])), s["at"])
sounding = take[np.abs(take).max(1) > 0]
take *= db(-17 - METER.integrated_loudness(sounding))

# ---- the room and the lamp
fx = bus()
def clack(size=1.0):                                          # a stage lamp: relay click, metal ring, a low body that small speakers can still play
    t = tt(.55); x = high(rng.normal(size=len(t)), 1800) * np.exp(-t * 210) * .5
    for f, d, g in ((2140, 38, .16), (3310, 55, .1), (870, 26, .22), (196, 17, .5), (88, 11, .55)): x += g * np.sin(2 * np.pi * f * t) * np.exp(-t * d)
    return np.tanh(x * 1.6 * size)
def motor(seconds, up=1):                                     # the lamp turning on its bracket
    t = tt(seconds); e = np.sin(np.pi * t / seconds) ** 1.4; f = 92 + 46 * e
    x = sum(np.sin(2 * np.pi * np.cumsum(f * h) / SR) / h ** 1.3 for h in (1, 2, 3, 5, 8))
    air = low(high(rng.normal(size=len(t)), 350), 2600)
    return (x * .12 + air * .22) * e
put(fx, clack(), .03, db(-14), pan=-.4)                        # the film opens as the lamp strikes
last = {"u": -1, "on": 0}
for c in C["lamp"]:
    u, on, d = c.get("u", last["u"]), c.get("on", last["on"]), c["d"]
    if on > last["on"] + .4 and d > 0: put(fx, clack(), c["t"], db(-13), pan=.4 * u)
    if on < last["on"] - .4: put(fx, clack(.6), c["t"], db(-20), pan=.4 * u)
    if u != last["u"] and d > 0: put(fx, motor(d), c["t"], db(-17), pan=.2 * u); put(fx, clack(.45), c["t"] + d - .03, db(-22), pan=.4 * u)
    last = {"u": u, "on": on}

# ---- score: felt piano and a warm pad in D, 76 beats a minute, counted from the moment the lamp reaches Sam
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
def key(m, g=1.0):                                             # felt piano: soft hammer, slightly stretched partials, faster decay higher up
    t = tt(3.6); f = hz(m); x = np.zeros_like(t)
    for h in range(1, 9):
        p = f * h * (1 + .00035 * h * h)
        if p < 9000: x += np.sin(2 * np.pi * p * t + h) * np.exp(-t * (1.0 + .55 * h) * (f / 260) ** .35) / h ** 1.75
    x += low(rng.normal(size=len(t)), 900) * np.exp(-t * 85) * .35
    return x * np.minimum(1, t / .006) * np.minimum(1, (3.6 - t) / .4) * g
def pad(notes, seconds, g=1.0):
    t = tt(seconds + 1.6); x = np.zeros((len(t), 2))
    for m in notes:
        for k, det in enumerate((-.055, .0, .06)):
            f = hz(m + det); w = sum(np.sin(2 * np.pi * f * h * t + rng.uniform(0, 6)) / h ** 2 for h in range(1, 7)) * (1 + .12 * np.sin(2 * np.pi * (.17 + .05 * k) * t + m))
            x[:, 0] += w * (1 - .32 * k); x[:, 1] += w * (.36 + .32 * k)
    e = np.minimum(1, t / 1.1) * np.minimum(1, (seconds + 1.6 - t) / 1.6)
    return low(x * e[:, None], 1500) * g / len(notes)
BAR = 4 * 60 / 76; HOME = C["swing"] + .95                      # the lamp arrives on the first beat
CHORDS = [(50, 57, 62, 66, 69), (49, 57, 61, 64, 69), (47, 54, 59, 62, 66), (43, 55, 59, 62, 66)]
PLAY = [(0, 4), (1.5, 2), (2, 3), (3, 1), (3.5, 2)]
score = bus()
def section(a, b, keys=True, soft=1.0):
    k = 0; t = a
    while t < b - .6:
        c = CHORDS[k % 4]; long = min(BAR, b - t); put(score, pad(c, long, .5 * soft), t); put(score, key(c[0] - 12 if c[0] > 48 else c[0], .5 * soft), t)
        if keys:
            for beat, i in PLAY:
                if beat * 60 / 76 < long - .2: put(score, key(c[i] + 12, (.34 if beat else .42) * soft), t + beat * 60 / 76, pan=(-.25, .2, .3, -.1, .1)[i])
        t += BAR; k += 1
t = tt(C["s2"] + 2.2); drone = sum(np.sin(2 * np.pi * f * t + p) * g for f, p, g in ((73.4, 0, .5), (110.2, 1, .28), (146.6, 2, .16), (220.6, 3, .05)))
put(score, drone * np.minimum(1, t / 2.5) * np.minimum(1, (t[-1] - t) / 2.2) * .22 * (1 + .2 * np.sin(2 * np.pi * .11 * t)), 0)   # under scene 1: nearly nothing
section(HOME, C["s3"] + .4)
put(score, pad((50, 57, 62, 69), C["s4"] - C["s3"] - .6, .34), C["s3"] + .3); put(score, pad((47, 54, 62, 66), C["s8"] - C["s7"] - .4, .34), C["s7"] + .2)     # a held chord, far back
section(C["s4"] + .1, C["s5"] - .2)
section(C["s5"] + 1.4 + BAR * 0, C["s6"] - .1, soft=.85)
section(C["s6"] + .1, C["s7"] - .3)
section(C["s8"] + .05, C["say"]["n11"]["end"] + .15)
for m in (38, 50, 57, 62, 66, 69, 74): put(score, key(m, .45), C["say"]["n11"]["end"] + .25)     # the last chord rings to the end
put(score, pad((50, 57, 62, 66), 2.0, .55), C["say"]["n11"]["end"] + .2)

# ---- small effects that belong to a picture
def tick(f=1250, g=1.0): t = tt(.09); return np.sin(2 * np.pi * f * t) * np.exp(-t * 70) * g
def fall():                                                    # the word that drops out of the sentence
    t = tt(.9); f = 420 * np.exp(-t * 2.6) + 60; x = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 2.2) * .5; h = int(.62 * SR); b = clack(1.1); x = np.pad(x, (0, len(b))); x[h:h + len(b)] += b * .9; return x
cue = json.loads((HERE.parent / "cues.json").read_text(encoding="utf8")) if (HERE.parent / "cues.json").exists() else {}
for t in cue.get("tick", []): put(fx, tick(), t, db(-19))
for t in cue.get("fall", []): put(fx, fall(), t, db(-12))

room = tt(2.3); ir = np.stack([rng.normal(size=len(room)), rng.normal(size=len(room))], 1) * np.exp(-room * 3.1)[:, None]
ir = low(high(ir, 220), 5200); ir /= np.sqrt((ir ** 2).sum(0))
wet = lambda x, g: x + g * np.stack([fftconvolve(x[:, i], ir[:, i])[:N] for i in (0, 1)], 1)
score, fx = wet(score, .55), wet(fx, .3)

# ---- levels: the music gives way to every voice. Under the takes there is only a far-off held chord, so their pauses are quiet, not dead
def talk(x, hold=.28):                                         # 0..1, whether somebody is speaking
    e = np.abs(x).max(1); k = int(.02 * SR); e = e[:len(e) // k * k].reshape(-1, k).max(1) > .012
    on = np.convolve(e, np.ones(int(2 * hold / .02) + 1), "same") > 0; y = np.repeat(on.astype(float), k); y = np.pad(y, (0, N - len(y)), "edge")
    n = int(.16 * SR); return np.convolve(y, np.hanning(n) / np.hanning(n).sum(), "same")
body = score[int(HOME * SR):int((C["s3"]) * SR)]
score *= db(-20 - METER.integrated_loudness(body))
duck = db(-9.5 * np.maximum(np.maximum(talk(voice), talk(meeting)), talk(take)))
mix = voice + meeting + take + fx + score * duck[:, None]
mix *= db(-15 - METER.integrated_loudness(mix))
peak = np.abs(mix).max(1); k = int(.004 * SR); need = np.minimum(1, .84 / np.maximum(peak, 1e-9))     # look-ahead limiter at -1.5 dB
pad_n = (-len(need)) % k; blocks = np.pad(need, (0, pad_n), constant_values=1).reshape(-1, k).min(1)
blocks = np.minimum(blocks, np.minimum(np.roll(blocks, 1), np.roll(blocks, -1))); g = np.interp(np.arange(N), np.arange(len(blocks)) * k + k / 2, blocks)
mix *= g[:, None]; mix[-int(.4 * SR):] *= np.linspace(1, 0, int(.4 * SR))[:, None]
sf.write(HERE / "mix.flac", mix.astype(np.float32), SR, subtype="PCM_16")

parts = {"voice": voice, "meeting": meeting, "take": take, "score under it": score * duck[:, None], "effects": fx, "mix": mix}
rms = lambda x: 20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)
lines = [f"{END:.2f} s, {METER.integrated_loudness(mix):.1f} LUFS, peak {20 * np.log10(np.abs(mix).max()):.1f} dBFS"]
for a, b in zip(C["cuts"], C["cuts"][1:]): lines.append(f"{a:6.1f} to {b:6.1f}: " + ", ".join(f"{k} {rms(x[int(a * SR):int(b * SR)]):.0f}" for k, x in parts.items()))
(HERE / "mix-report.txt").write_text("\n".join(lines) + "\n"); print("\n".join(lines))
