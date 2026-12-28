"""Narration: open Kokoro-82M, voice af_heart, run on the machine itself (no voice service). One wav a line, plus voice.json with the
measured length of every line and of each caption in it.   usage: python3 film/audio/voice.py MODEL.onnx VOICES.bin"""
import json, pathlib, sys
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro

HERE = pathlib.Path(__file__).parent
L = json.loads((HERE.parent / "lines.json").read_text(encoding="utf8"))
(HERE / "voice").mkdir(exist_ok=True)
K, out = Kokoro(sys.argv[1], sys.argv[2]), {}

def quiet(a, sr, around, reach=0.4):
    """The quietest 60 ms near a moment: where one caption ends and the next begins."""
    n, half = int(.06 * sr), int(reach * sr)
    lo, hi = max(n, int(around * sr) - half), min(len(a) - n, int(around * sr) + half)
    at = min(range(lo, hi, n // 6), key=lambda i: float(np.sqrt(np.mean(a[i - n // 2:i + n // 2] ** 2))))
    return at / sr

for name, line in L["lines"].items():
    parts = [p.strip() for p in line["text"].split("|")]
    said = line.get("say") or " ".join(parts)
    a, sr = K.create(said, voice=L["voice"], speed=L["speed"], lang="en-us")
    a = np.asarray(a, np.float32)
    loud = np.where(np.abs(a) > .008)[0]
    a = a[max(0, loud[0] - int(.02 * sr)):loud[-1] + int(.12 * sr)]
    n = int(.03 * sr); a[-n:] *= np.linspace(1, 0, n)
    sf.write(HERE / "voice" / f"{name}.wav", a, sr)
    size = [len(K.tokenizer.phonemize(p.replace("IRIS 5", "Iris five").replace("A.S.L.", "A S L"), "en-us")) + 3 for p in parts]
    whole, edges = len(a) / sr, [0.0]
    for k in range(1, len(parts)):
        edges.append(max(edges[-1] + .3, quiet(a, sr, whole * sum(size[:k]) / sum(size))))
    edges.append(whole)
    out[name] = {"seconds": round(whole, 3), "captions": [{"text": p, "at": round(x, 3), "end": round(y, 3)} for p, x, y in zip(parts, edges, edges[1:])]}
    print(name, out[name]["seconds"], [c["at"] for c in out[name]["captions"]])
(HERE / "voice.json").write_text(json.dumps(out, indent=1) + "\n", encoding="utf8")
