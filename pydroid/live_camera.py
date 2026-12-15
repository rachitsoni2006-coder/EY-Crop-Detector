"""live_camera.py - live wheat / mustard label on the camera preview (or on recorded footage).

  python live_camera.py                 # camera 0, window with guide box and label (press q to quit)
  python live_camera.py 1               # another camera index
  python live_camera.py clip.mp4        # recorded footage, same rules, frame by frame
  python live_camera.py clip.mp4 --no-window   # footage, text only (prints each frame + a summary)

No shutter: frames are read into memory, analysed and overwritten. Nothing is saved or uploaded.
Needs opencv-python (in Pydroid 3: Pip -> opencv-python) and numpy.

Only the centre guide box (60 % of the short side) is analysed - fill it with flowers / grain heads.
A label is shown only after 4 of the last 5 analysed frames agree; otherwise "Uncertain".
"""
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import crop_rules as cr  # noqa: E402

FPS = 5            # analysed frames per second (3-8 is sensible on a phone)
SHOW_BOXES = True  # draw detected flower clusters (yellow) and grain heads (cyan)


def analyse_box(cv2, frame_bgr):
    """v1.0: guide box AND the field below the horizon of the whole frame, combined like the web page.
    Returns (combined result for the vote, guide-box result for drawing, guide box, scale)."""
    h, w = frame_bgr.shape[:2]
    x, y, gw, gh = cr.guide_box(w, h)
    size = cr.DEFAULT_CONFIG["analysisSize"]
    sc = size / max(gw, gh)
    crop = frame_bgr[y:y + gh, x:x + gw]
    small = cv2.resize(crop, (cr.js_round(gw * sc), cr.js_round(gh * sc)), interpolation=cv2.INTER_AREA)
    box = cr.analyze_frame(cv2.cvtColor(small, cv2.COLOR_BGR2RGB))
    k = min(1.0, 512 / max(w, h))                       # horizon on a <= 512 px copy, like the dashboard
    sw, sh = cr.js_round(w * k), cr.js_round(h * k)
    rgb = cv2.cvtColor(cv2.resize(frame_bgr, (sw, sh), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB)
    hy = max(0, min(sh - 16, cr.js_round(cr.detect_horizon(rgb))))
    fh = sh - hy
    fs = size / max(sw, fh)
    field = cr.analyze_frame(cv2.resize(rgb[hy:], (cr.js_round(sw * fs), cr.js_round(fh * fs)), interpolation=cv2.INTER_AREA))
    return cr.combine_views(box, field), box, (x, y, gw, gh), sc


def draw(cv2, img, stable, last, box, sc):
    import numpy as np
    h, w = img.shape[:2]
    x, y, gw, gh = box
    dim = img.copy()
    dim[:] = (dim * 0.45).astype(img.dtype)
    dim[y:y + gh, x:x + gw] = img[y:y + gh, x:x + gw]
    img[:] = dim
    lab = stable["label"] if stable else "uncertain"
    lw = max(2, w // 300)
    cv2.rectangle(img, (x, y), (x + gw, y + gh), (255, 255, 255) if lab == "uncertain" else (0, 252, 124), lw * 2)
    if SHOW_BOXES and last and last["usable"]:
        k = 1 / sc
        for b in last["crops"]["mustard"]["boxes"]:
            cv2.rectangle(img, (int(x + b["x0"] * k) - 2, int(y + b["y0"] * k) - 2),
                          (int(x + (b["x1"] + 1) * k) + 2, int(y + (b["y1"] + 1) * k) + 2), (59, 235, 255), lw)
        for b in last["crops"]["wheat"]["boxes"]:
            rect = ((x + b["cx"] * k, y + b["cy"] * k), (b["length"] * k, b["width"] * k), np.degrees(b["angle"]))
            cv2.polylines(img, [cv2.boxPoints(rect).astype(np.int32)], True, (255, 229, 0), lw)
    text = stable["display"] if stable else "Uncertain"
    if stable and stable["stage"]:
        text += " - " + stable["stage"]
    fs = max(0.6, w / 900)
    cv2.rectangle(img, (0, 0), (w, int(70 * fs)), (0, 0, 0), -1)
    cv2.putText(img, text, (10, int(32 * fs)), cv2.FONT_HERSHEY_SIMPLEX, fs, (255, 255, 255), max(1, int(2 * fs)), cv2.LINE_AA)
    reason = (stable["reason"] if stable else "Point the box at a flower or grain head")
    reason = reason.encode("ascii", "replace").decode()[:90]     # OpenCV fonts are ASCII only
    cv2.putText(img, reason, (10, int(60 * fs)), cv2.FONT_HERSHEY_SIMPLEX, fs * 0.55, (200, 200, 200), 1, cv2.LINE_AA)


def run_camera(cv2, index):
    cap = cv2.VideoCapture(index)
    if not cap.isOpened():
        print("Could not open camera", index, "- check the app's camera permission, or try index 1.")
        return
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 1280)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 720)
    stab, last, stable, box, sc, next_t = cr.Stabilizer(), None, None, (0, 0, 1, 1), 1.0, 0.0
    print("Camera running. Press q in the window to quit.")
    try:
        while True:
            ok, frame = cap.read()
            now = time.monotonic()
            if not ok:
                if stab.expire(now * 1000):
                    stable = None
                continue
            if now >= next_t:                         # analyse at FPS, show every frame
                next_t = now + 1.0 / FPS
                both, last, box, sc = analyse_box(cv2, frame)
                stable = stab.push(both, now * 1000)
            else:
                box = cr.guide_box(frame.shape[1], frame.shape[0])
            draw(cv2, frame, stable, last, box, sc)
            cv2.imshow("Wheat vs mustard (q = quit)", frame)
            if (cv2.waitKey(1) & 0xFF) in (ord("q"), 27):
                break
    finally:
        cap.release()                                 # frames lived only in memory
        cv2.destroyAllWindows()


def run_clip(cv2, path, window):
    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        print("Cannot read", path)
        return
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    step = max(1, int(round(fps / FPS)))
    stab, i, counts, rows = cr.Stabilizer(), 0, {}, []
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        if i % step == 0:
            t_ms = i / fps * 1000
            r, rbox, box, sc = analyse_box(cv2, frame)
            s = stab.push(r, t_ms)
            counts[s["display"]] = counts.get(s["display"], 0) + 1
            rows.append((t_ms / 1000, r["vote"], s["display"], s["reason"]))
            print(f"t={t_ms / 1000:6.2f}s frame={r['vote']:8s} shown={s['display']:15s} {s['reason']}")
            if window:
                draw(cv2, frame, s, rbox, box, sc)
                cv2.imshow("Wheat vs mustard - clip (q = quit)", frame)
                if (cv2.waitKey(1) & 0xFF) in (ord("q"), 27):
                    break
        i += 1
    cap.release()
    if window:
        cv2.destroyAllWindows()
    print(f"\n{os.path.basename(path)}: {len(rows)} frames at {FPS} fps -> " + ", ".join(f"{k} {v}" for k, v in counts.items()))


if __name__ == "__main__":
    try:
        import cv2
    except ImportError:
        print("This script needs OpenCV. In Pydroid 3: menu -> Pip -> install opencv-python.\n"
              "Without it you can still check photos with check_photos.py.")
        sys.exit(1)
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    src = args[0] if args else "0"
    if src.isdigit():
        run_camera(cv2, int(src))
    else:
        run_clip(cv2, src, "--no-window" not in sys.argv)
