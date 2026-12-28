"""Listens to the sound the way a viewer would: an open speech model (Whisper, small.en) writes down each word and when it is said.
  python3 film/audio/listen.py lines   puts the edges between captions in voice.json on the words themselves
  python3 film/audio/listen.py mix     compares every caption of the film with what is heard in mix.flac, and writes listen-report.txt"""
import difflib, json, pathlib, re, subprocess, sys
import numpy as np
from faster_whisper import WhisperModel
HERE = pathlib.Path(__file__).parent; M = WhisperModel("small.en", device="cpu", compute_type="int8")
NUM = {"28": "twenty eight", "30": "thirty", "5": "five", "turnlight": "turn light", "asl": "a s l", "a.s.l.": "a s l"}
def norm(s): return re.sub(r"[^a-z' ]", " ", " ".join(NUM.get(w.strip(".,?!"), w) for w in s.lower().replace("-", " ").replace("…", " ").split())).split()
def hear(path, a=0, d=None):
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-ss", str(max(0, a)), *(["-t", str(d)] if d else []), "-i", str(path), "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    out = []
    for s in M.transcribe(np.frombuffer(raw, np.float32), word_timestamps=True, vad_filter=False, condition_on_previous_text=False)[0]:
        for w in s.words:
            for k in norm(w.word): out.append((k, w.start, w.end))
    return out
def match(want, heard): return {i + k: j + k for i, j, n in difflib.SequenceMatcher(None, want, [h[0] for h in heard], autojunk=False).get_matching_blocks() for k in range(n)}

if sys.argv[1] == "lines":
    V = json.loads((HERE / "voice.json").read_text(encoding="utf8"))
    for name, v in V.items():
        heard = hear(HERE / "voice" / f"{name}.wav"); want, first = [], []
        for c in v["captions"]: first.append(len(want)); want += norm(c["text"])
        m = match(want, heard); print(f"{name}: {len(m)} of {len(want)} words; heard: {' '.join(h[0] for h in heard)}")
        for k in range(1, len(first)):
            if first[k] in m:
                t = max(0, heard[m[first[k]]][1] - .06); old = v["captions"][k]["at"]
                if abs(t - old) < 1.2: v["captions"][k]["at"] = v["captions"][k - 1]["end"] = round(t, 3)
                print(f"   '{v['captions'][k]['text'][:30]}' {old} -> {v['captions'][k]['at']}")
            else: print(f"   '{v['captions'][k]['text'][:30]}' not found, left at {v['captions'][k]['at']}")
    (HERE / "voice.json").write_text(json.dumps(V, indent=1) + "\n", encoding="utf8")
else:
    T = lambda s: sum(float(x) * k for x, k in zip(s.replace(",", ".").split(":"), (3600, 60, 1)))
    caps = [(T(a), T(b), re.sub(r"^(Ben|Chloe|Turnlight|Sam, by Turnlight): ", "", t)) for a, b, t in re.findall(r"([\d:,]+) --> ([\d:,]+)\n(.+)", (HERE.parent / "turnlight.srt").read_text(encoding="utf8"))]
    heard = hear(HERE / "mix.flac"); want, own = [], []
    for i, c in enumerate(caps):
        for w in norm(c[2]): want.append(w); own.append(i)
    m = match(want, heard); L = [f"{len(m)} of {len(want)} caption words were heard in the finished mix"]; far = 0
    for i, c in enumerate(caps):
        mine = [k for k in range(len(want)) if own[k] == i]; got = [k for k in mine if k in m]
        k = got[0] if got else 0; early = heard[m[k]][1] - c[0] if got else 9; late = heard[m[got[-1]]][2] - c[1] if got else 9; ok = bool(got) and k == mine[0]
        bad = len(got) < len(mine) * .7 or (ok and not -.25 < early < .45) or late > .35
        if bad:                                                 # the long listen skipped it or blurred its start: listen to this moment on its own
            near = hear(HERE / "mix.flac", c[0] - .4, c[1] - c[0] + .8); n = match(norm(c[2]), near)
            far += len(n) < len(mine) * .7 or not -.3 < near[0][1] - min(.4, c[0]) < .5 if near else 1
            L.append(f"{c[0]:7.2f}  on its own: {len(n)}/{len(mine)} words, from {near[0][1] - min(.4, c[0]):+.2f} s  {c[2]}" if near else f"{c[0]:7.2f}  NOT HEARD  {c[2]}"); continue
        L.append(f"{c[0]:7.2f}  first word {early:+.2f} s{'' if ok else ' (not the first)'}, last word ends {late:+.2f} s, {len(got)}/{len(mine)} words  {c[2]}")
    L.append(f"{far} captions to look at"); (HERE / "listen-report.txt").write_text("\n".join(L) + "\n", encoding="utf8"); print("\n".join(L))
