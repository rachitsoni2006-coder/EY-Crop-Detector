"""check_photos.py - run the wheat / mustard rules on one photo or a whole folder.

  python check_photos.py                       # asks for a path (handy in Pydroid: just press Run)
  python check_photos.py photo.jpg
  python check_photos.py test-images/ [field|whole|box|live]

Each photo is prepared like the mentor dashboard: shrunk to <= 512 px, cut at the dashboard's
horizon, field region resampled to 224 px (region "field", the default). "whole" uses the whole
photo, "box" the centre 60 % square, "live" the box and field region combined (like the v1.0 live camera).

For a folder, the expected answer is read from the path, like the browser checker:
  .../wheat/<stage>/x.jpg   .../mustard/<stage>/x.jpg   .../hard-cases/x.jpg (Uncertain is always ok)
Results are written to crop_results.csv next to the folder. Photos are only read, never changed.
"""
import csv
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import crop_rules as cr  # noqa: E402

EXT = (".jpg", ".jpeg", ".png", ".webp", ".bmp")


def list_images(folder):
    out = []
    for root, dirs, files in os.walk(folder):
        dirs.sort()
        out += [os.path.join(root, f) for f in sorted(files) if f.lower().endswith(EXT) and not f.startswith(".")]
    return sorted(out, key=lambda p: os.path.relpath(p, folder))


def truth(path):
    segs = path.lower().replace("\\", "/").split("/")
    base = segs.pop()
    for i, s in enumerate(segs):
        if s in ("wheat", "mustard"):
            return {"crop": s, "stage": segs[i + 1] if i + 1 < len(segs) else "(no stage folder)", "accept": [s]}
    if "hard-cases" in segs:
        acc = ["uncertain"] + [c for c in cr.CROPS if c in base]   # e.g. sunflower_01.jpg also accepts "Likely sunflower"
        import re
        return {"crop": "hard-case", "stage": re.sub(r"[_\- ]?\d+$", "", re.sub(r"\.\w+$", "", base)), "accept": acc}
    for c in ("mustard", "wheat"):
        if base.startswith(c):
            return {"crop": c, "stage": "(no stage folder)", "accept": [c]}
    return {"crop": "unlabelled", "stage": "", "accept": ["uncertain"]}


def check_folder(folder, region="field", csv_path=None):
    files = list_images(folder)
    if not files:
        print("No photos found in", folder)
        return []
    rows = []
    for i, p in enumerate(files, 1):
        rel = os.path.relpath(p, folder)
        try:
            r = cr.analyze_live(p) if region == "live" else cr.analyze_photo(p, region)
        except Exception as e:                      # unreadable / corrupt file
            rows.append({"file": rel, "result": "unreadable", "verdict": "", "reason": str(e)})
            print(f"[{i}/{len(files)}] {rel}: unreadable ({e})")
            continue
        got = "uncertain" if r["vote"] == "none" else r["vote"]
        t = truth(os.path.join(os.path.basename(os.path.abspath(folder)), rel))
        labelled = t["crop"] != "unlabelled"
        verdict = ("ok" if got in t["accept"] else "missed (uncertain)" if got == "uncertain" else "WRONG CROP") if labelled else ""
        row = {"file": rel, "crop": t["crop"], "stage": t["stage"], "result": got,
               "result_stage": cr.stage_name(r["vote"], r["stage"]) or "", "verdict": verdict,
               "mustard": r["scores"].get("mustard", ""), "wheat": r["scores"].get("wheat", ""),
               "sunflower": r["scores"].get("sunflower", ""), "failed_check": (r["crops"].get("mustard") or {}).get("failedCheck", ""),
               "usable": r["usable"], "reason": r["reason"]}
        for k, v in (r["measurements"] or {}).items():
            row["m_" + k] = v
        rows.append(row)
        print(f"[{i}/{len(files)}] {cr.display_label(r):15s} {verdict:18s} {rel}  – {r['reason']}")
    if any(r.get("verdict") for r in rows):
        n = lambda v: sum(1 for r in rows if r.get("verdict") == v)
        print(f"\n{len(rows)} photos: ok {n('ok')}, missed (uncertain) {n('missed (uncertain)')}, wrong crop {n('WRONG CROP')}")
        stages = {}
        for r in rows:
            if r.get("verdict"):
                s = stages.setdefault(f"{r['crop']}/{r['stage']}", [0, 0, 0])
                s[0] += 1; s[1] += r["verdict"] == "ok"; s[2] += r["verdict"] == "WRONG CROP"
        print(f"\n{'group':40s} photos  ok  wrong")
        for k in sorted(stages):
            print(f"{k:40s} {stages[k][0]:6d} {stages[k][1]:3d} {stages[k][2]:6d}")
    csv_path = csv_path or os.path.join(os.path.dirname(os.path.abspath(folder)) if os.path.isdir(folder) else ".", "crop_results.csv")
    keys = []
    for r in rows:
        keys += [k for k in r if k not in keys]
    try:
        with open(csv_path, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=keys)
            w.writeheader(); w.writerows(rows)
        print("\nSaved", csv_path)
    except OSError as e:
        print("\n(could not write CSV:", e, ")")
    return rows


def main(argv):
    if len(argv) < 2:
        path = input("Photo or folder path: ").strip().strip('"').strip("'")
        region = input("Region [field / whole / box / live] (Enter = field): ").strip() or "field"
    else:
        path, region = argv[1], (argv[2] if len(argv) > 2 else "field")
    if region not in ("field", "whole", "box", "live"):
        print("region must be field, whole, box or live"); return
    if os.path.isdir(path):
        check_folder(path, region)
    elif os.path.isfile(path):
        print(cr.summary(cr.analyze_live(path) if region == "live" else cr.analyze_photo(path, region)))
    else:
        print("Not found:", path)


if __name__ == "__main__":
    main(sys.argv)
