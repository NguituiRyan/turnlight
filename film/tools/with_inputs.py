"""film/hf.render.json plus the film's length and cuts from the clock, and what was typed in when the run was started."""
import json, os, pathlib
c = json.loads(pathlib.Path("film/hf.render.json").read_text()); k = json.loads(pathlib.Path("film/clock.json").read_text())
c["duration"] = k["end"]
edges = [round(e * 30) / 30 for e in k["cuts"]]; want = [k["end"] * i / c["parts"] for i in range(1, c["parts"])]      # part edges on hard cuts, as even as they come
c["cuts"] = [0] + sorted({min(edges[1:-1], key=lambda e: abs(e - w)) for w in want}) + [k["end"]]
if os.environ.get("ONLY"): c["only"] = [int(x) for x in os.environ["ONLY"].split(",")]; c["reuse"] = int(os.environ["REUSE"])
pathlib.Path("/tmp/render.json").write_text(json.dumps(c)); print(c["cuts"])
