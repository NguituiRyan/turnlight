"""Cuts the film's moving pictures before the render: the room with its lamp on the film's clock, and the pieces of take 1.
Runs on GitHub before the parts. usage: python3 film/hf/prep.py [--rough]   (--rough draws a plain room when the 3D frames don't exist yet)"""
import json, pathlib, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

H = pathlib.Path(__file__).parent; A = H / "assets"; D3 = A / "3d"; CUT = A / "cut"; CUT.mkdir(parents=True, exist_ok=True)
C = json.loads((H.parent / "clock.json").read_text(encoding="utf8")); FPS = 30
run = lambda *a: subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *map(str, a)], check=True)
SIZE = (1920, 1080)

def rough(u, on):
    small = (1440, 810); im = Image.new("RGB", small, (9, 13, 20)); x, y = 720 + 470 * u, 445 + 40 * abs(u)
    if on:
        a = Image.new("L", small, 0); d = ImageDraw.Draw(a); d.polygon([(710, 105), (730, 105), (x + 250, 640), (x - 250, 640)], fill=70); d.ellipse((x - 300, y - 250, x + 300, y + 250), fill=130)
        im.paste((255, 200, 120), mask=a.filter(ImageFilter.GaussianBlur(26)))
    return np.asarray(im.resize(SIZE), np.float32)
if (D3 / "sweep.mp4").exists():
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", str(D3 / "sweep.mp4"), "-vf", "scale=1920:1080:flags=lanczos:in_color_matrix=bt709:in_range=tv", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
    lit = np.frombuffer(raw, np.uint8).reshape(-1, SIZE[1], SIZE[0], 3); assert len(lit) == 49, len(lit)
    still = lambda k: np.asarray(Image.open(D3 / f"held-{k:03d}.png").convert("RGB").resize(SIZE, Image.LANCZOS), np.float32)
    dark = still(3); held = {-1.0: still(0), 0.0: still(1), 1.0: still(2)}
elif "--rough" in sys.argv:
    lit = np.stack([rough((k - 24) / 24, True) for k in range(49)]); dark = rough(0, False); held = {}
else: raise SystemExit("No 3D frames. Fetch the sweep and held clips first, or use --rough.")

def lamp(t):
    """Where the lamp points and how bright it is, from the cues in clock.json. The same easing as in the film's own timeline."""
    u, on = -1.0, 0.0
    for c in C["lamp"]:
        if t < c["t"]: break
        k = 1.0 if c["d"] == 0 else min(1.0, (t - c["t"]) / c["d"])
        move = 4 * k ** 3 if k < .5 else 1 - (2 - 2 * k) ** 3 / 2          # power2.inOut in GSAP
        if "u" in c: u += (c["u"] - u) * move
        if "on" in c: on += (c["on"] - on) * k
    return u, on
def frame(u, on):
    if round(u, 3) in held: im = held[round(u, 3)]
    else:
        p = (u + 1) * 24; i = min(47, int(p)); im = lit[i].astype(np.float32) * (1 - p + i) + lit[i + 1].astype(np.float32) * (p - i)
    return np.clip(dark + (im - dark) * on, 0, 255).astype(np.uint8)

GRAIN = [np.random.default_rng(k).normal(0, 1.7, (SIZE[1], SIZE[0], 1)).astype(np.float32) for k in range(6)]     # keeps the dark gradients from breaking into bands
def room(name, a, b):
    p = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", "1920x1080", "-r", str(FPS), "-i", "-", "-vf", "scale=out_color_matrix=bt709",
                          "-c:v", "libx264", "-preset", "veryfast", "-crf", "13", "-g", "15", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", str(CUT / name)], stdin=subprocess.PIPE)
    seen = last = None; data = b""
    for i in range(round((b - a) * FPS)):
        s = tuple(round(v, 4) for v in lamp(a + (i + .5) / FPS))
        if s != seen: now = frame(*s).astype(np.float32); seen = s
        if i % 2 == 0: data = np.clip(now + GRAIN[i // 2 % 6], 0, 255).astype(np.uint8).tobytes()
        elif s != last: data = np.clip(now + GRAIN[i // 2 % 6], 0, 255).astype(np.uint8).tobytes()
        last = s
        p.stdin.write(data)
    p.stdin.close(); assert p.wait() == 0; print(name, f"{b - a:.2f} s")
W, HH, LX, LY = 960, 540, 960, 114                              # the light in the air is worked out at half size; the lamp's glass is at 960, 114
yy, xx = np.mgrid[0:HH, 0:W].astype(np.float32) * 2; DX, DY = xx - LX, yy - LY; FAR, ANG = np.hypot(DX, DY), np.arctan2(DX, DY + 1e-3)
rng = np.random.default_rng(11); CLOUD = []
for size in (6, 13, 27):                                        # soft noise that wraps round, so it can drift for ever
    CLOUD.append(np.asarray(Image.fromarray(np.tile(rng.random((size, size * 2)).astype(np.float32), (3, 3))).resize((W * 3, HH * 3), Image.BICUBIC))[HH:2 * HH, W:2 * W])
ON_SAM = np.clip((xx - 667) / 14, 0, 1) * np.clip((1254 - xx) / 14, 0, 1) * np.clip((yy - 373) / 14, 0, 1) * np.clip((813 - yy) / 14, 0, 1)
def light(u, on, t, screen=True):
    """The light in the air: a cone from the lamp to the floor, seen from the side, with haze that drifts through it."""
    axis = np.arctan2(670 * u, 768); half = np.radians(26.6 - 9.6 * abs(u) ** 1.2); far = np.hypot(670 * u, 768)
    k = np.clip((1 - np.abs(ANG - axis) / half) * 1.6, 0, 1); body = k * k * (3 - 2 * k)
    haze = sum(g * np.roll(c, (int(t * v), int(t * h)), (0, 1)) for c, g, v, h in zip(CLOUD, (.5, .3, .2), (5, -8, 11), (9, 15, -12)))
    fall = np.exp(-FAR / far * 1.55) * np.clip(1.12 - FAR / far, 0, .25) * 4
    x = on * body * fall * (.45 + 1.0 * haze) * .74 + on * np.exp(-(FAR / 26) ** 2) * .9 + on * np.exp(-FAR / 90) * .22
    if screen: x = x * (1 - .8 * ON_SAM * max(0, 1 - abs(u) / .4))          # Sam's own screen outshines the beam, so the picture keeps its blacks
    return np.clip(x[..., None] * np.array([255, 205, 128], np.float32) + rng.normal(0, 1.1, (HH, W, 1)) * (x[..., None] > .01), 0, 255).astype(np.uint8)
def beam(name, a, b):
    p = subprocess.Popen(["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{HH}", "-r", str(FPS), "-i", "-", "-vf", "scale=1920:1080:flags=bicubic:out_color_matrix=bt709",
                          "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-g", "15", "-pix_fmt", "yuv420p", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", str(CUT / name)], stdin=subprocess.PIPE)
    for i in range(round((b - a) * FPS)):
        t = a + (i + .5) / FPS; im = light(*lamp(t), t); p.stdin.write(im.tobytes())
        if i == 0: Image.fromarray(im).resize(SIZE, Image.BICUBIC).save(CUT / name.replace(".mp4", ".jpg"), quality=92)     # for the thumbnail
    p.stdin.close(); assert p.wait() == 0; print(name)
room("room-a.mp4", 0, C["s3"] + 1.0); beam("beam-a.mp4", 0, C["s3"] + 1.0)
room("room-b.mp4", C["s8"] - .5, C["end"]); beam("beam-b.mp4", C["s8"] - .5, C["end"])

# the same room, out of focus, behind the page and the panels: "plate" with the lamp on the middle, "side" with it on the left
for name, u, blur, gain in (("plate", 0.0, 13, .62), ("side", -.27, 9, .8)):
    glow = np.asarray(Image.fromarray(light(u, 1.0, 4.0, u == 0)).resize(SIZE, Image.BICUBIC), np.float32); base = frame(u, 1.0).astype(np.float32)
    both = Image.fromarray((255 - (255 - base) * (255 - glow) / 255).astype(np.uint8))
    if u: both = both.crop((443, 249, 1920, 1080)).resize(SIZE, Image.LANCZOS)          # closer, so the light falls where the panel stands
    both = both.filter(ImageFilter.GaussianBlur(blur))
    shade = np.ones((1, SIZE[0], 1), np.float32) if u == 0 else np.interp(np.arange(SIZE[0]), (0, 760, 1150, 1920), (1, 1, .55, .5)).astype(np.float32)[None, :, None]     # darker where the words stand
    Image.fromarray(np.clip(np.asarray(both, np.float32) * gain * shade + np.random.default_rng(1).normal(0, 1.5, (SIZE[1], SIZE[0], 1)), 0, 255).astype(np.uint8)).save(CUT / f"{name}.jpg", quality=92)

# take 1: only the meeting itself, without the rest of the page around it. Same speed, nothing taken out.
for name in ("take1", "take2"):
    s = C[name]
    run("-ss", s["from"], "-i", A / "take.mp4", "-t", round(s["to"] - s["from"] + .5, 3), "-an", "-vf", "crop=1740:888:90:9,unsharp=5:5:0.5:5:5:0", "-c:v", "libx264", "-preset", "medium", "-crf", 12, "-g", 15, "-pix_fmt", "yuv420p", CUT / f"{name}.mp4")
# the avatar's clip on the 4:3 picture the page shows it in, at the film's 30 pictures a second
run("-i", A / "posters.mp4", "-an", "-vf", "crop=682:512,fps=30", "-c:v", "libx264", "-crf", 12, "-g", 15, "-pix_fmt", "yuv420p", CUT / "sam.mp4")
run("-i", A / "tomorrow.mp4", "-an", "-vf", "crop=682:512,fps=30", "-c:v", "libx264", "-crf", 12, "-g", 15, "-pix_fmt", "yuv420p", CUT / "sam-b.mp4")
print(*(f"{p.name} {p.stat().st_size // 1000} kB" for p in sorted(CUT.iterdir())))
