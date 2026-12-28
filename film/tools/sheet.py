"""Puts single frames on sheets of ten, with their file names' times. usage: sheet.py FOLDER OUT"""
import pathlib, re, sys
from PIL import Image, ImageDraw
key = lambda p: [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", p.name)]
F = sorted((p for p in pathlib.Path(sys.argv[1]).rglob("*.png") if "sheet" not in p.name), key=key); out = pathlib.Path(sys.argv[2]); out.mkdir(exist_ok=True)
for k in range(0, len(F), 10):
    o = Image.new("RGB", (2 * 966, 5 * 546), "white")
    for i, p in enumerate(F[k:k + 10]):
        im = Image.open(p).convert("RGB").resize((960, 540), Image.LANCZOS); ImageDraw.Draw(im).text((8, 524), p.stem, fill="white"); o.paste(im, ((i % 2) * 966, (i // 2) * 546))
    o.save(out / f"look-{k // 10:02d}.jpg", quality=88)
print(len(F), "frames")
