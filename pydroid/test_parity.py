"""Parity test: does crop_rules.py give the same answers as web/crop_rules.js on identical pixels?
Needs Node.js (desktop only - not for the phone).

  python test_parity.py synthetic              # procedural frames from tests/synthetic_frames.js
  python test_parity.py photos <folder>        # photos prepared by Python (512 px -> horizon -> 224 px)
"""
import json
import os
import subprocess
import sys
import tempfile

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import crop_rules as cr  # noqa: E402

BRIDGE = os.path.join(HERE, "..", "tests", "js_bridge.js")


def node(cmd, d):
    subprocess.run(["node", BRIDGE, cmd, d], check=True)


def compare(d, label=lambda name: ""):
    frames = json.load(open(os.path.join(d, "manifest.json")))
    js = json.load(open(os.path.join(d, "js_results.json")))
    same_vote = same_all = 0
    worst = {}
    for f in frames:
        a = np.frombuffer(open(os.path.join(d, f["file"]), "rb").read(), dtype=np.uint8).reshape(f["h"], f["w"], 3)
        p, j = cr.analyze_frame(a), js[f["name"]]
        ok_vote = p["vote"] == j["vote"] and p["stage"] == j["stage"] and p["usable"] == j["usable"]
        ok_all = ok_vote and p["reason"] == j["reason"] and p["scores"] == j["scores"] and p["measurements"] == j["measurements"]
        same_vote += ok_vote
        same_all += ok_all
        if p["measurements"] and j["measurements"]:
            for k, v in j["measurements"].items():
                worst[k] = max(worst.get(k, 0), abs(p["measurements"][k] - v))
        if not ok_all:
            print(f"DIFF {f['name']}{label(f['name'])}\n   py: {p['vote']} {p['stage']} {p['scores']} {p['reason']}"
                  f"\n   js: {j['vote']} {j['stage']} {j['scores']} {j['reason']}")
            if p["measurements"] != j["measurements"] and p["measurements"] and j["measurements"]:
                print("   measurement diffs:", {k: (p["measurements"][k], v) for k, v in j["measurements"].items() if p["measurements"][k] != v})
    print(f"\n{len(frames)} frames: same vote/stage {same_vote}, identical scores+measurements+reason {same_all}")
    print("largest measurement difference:", {k: round(v, 4) for k, v in worst.items() if v})
    return same_vote == len(frames)


def export_photos(folder, d):
    from check_photos import list_images
    frames = []
    for i, p in enumerate(list_images(folder)):
        arr, _ = cr.prepare_region(cr.load_rgb(p), "field")
        name = os.path.relpath(p, folder)
        fn = f"p{i:03d}.rgb"
        open(os.path.join(d, fn), "wb").write(np.ascontiguousarray(arr[:, :, :3]).tobytes())
        frames.append({"name": name, "file": fn, "w": arr.shape[1], "h": arr.shape[0]})
    json.dump(frames, open(os.path.join(d, "manifest.json"), "w"))


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "synthetic"
    with tempfile.TemporaryDirectory() as d:
        if mode == "synthetic":
            node("export", d)
        else:
            export_photos(sys.argv[2], d)
        node("analyze", d)
        sys.exit(0 if compare(d) else 1)
