# Wheat vs mustard – Python version (Pydroid 3 / any Python 3)

This is the same deterministic detector as `web/crop_rules.js` (rules v0.5.0-provisional), rewritten in Python.
It has no training, no pretrained model and no network access. The only required packages are **numpy**, and **Pillow** for photos.
**opencv-python** is needed only for the live camera and for video files.

| File | What it does |
|---|---|
| `crop_rules.py` | All the rules: quality gate → measurements → crop / growth-stage scores → vote, `Stabilizer` (4 of the last 5 frames), `compare_with_declaration`. Import it into your own software. |
| `check_photos.py` | Checks one photo or a whole folder, prints a table, and saves `crop_results.csv`. Photos are prepared exactly like the mentor dashboard. |
| `live_camera.py` | Shows a live label on the camera preview, or runs on recorded footage (`clip.mp4`). Frames stay in memory and nothing is saved. |
| `test_parity.py` | Desktop only (needs Node.js). Checks that Python and JS give identical results. |

## Install in Pydroid 3 (Android)

1. Install **Pydroid 3** from the Play Store. If it offers the **Pydroid repository plugin**, install that too; it provides prebuilt numpy and OpenCV.
2. In Pydroid: menu (☰) → **Pip** → install `numpy`, then `pillow`, then `opencv-python` (OpenCV is only needed for the camera or video).
3. Copy this whole `pydroid/` folder to the phone, for example to `Download/pydroid/`. You can use USB, Google Drive or email.
   To test on photos, copy `test-images/` too, or take your own photos.
4. In Pydroid: open the folder icon → `Download/pydroid/check_photos.py` → ▶ Run.
   It asks for a path. Type a photo or a folder, for example `/storage/emulated/0/DCIM/Camera/IMG_1234.jpg` or `/storage/emulated/0/Download/test-images`.
   Pydroid needs the storage permission (Android asks the first time).
5. Live camera: open `live_camera.py` → ▶ Run. Point the bright centre box at flowers or grain heads.
   Close the window or press `q` to stop.

> **Not verified on a phone yet.** I don't have an Android device here. Two things are untested:
> - whether Pydroid's OpenCV build opens the camera through `cv2.VideoCapture(0)` (try index `1` if `0` fails);
> - how fast it runs. On a Mac a frame takes about 25–35 ms; a phone may be 5–10× slower. If the label lags, lower `FPS` at the top of `live_camera.py` to 2–3.
>
> If the camera will not open, the fallback is: take a photo with the normal camera app, then run `check_photos.py` on it.

## Run on a computer (Mac / Windows / Linux)

```bash
pip install numpy pillow opencv-python
```

```bash
python check_photos.py ../test-images
```

```bash
python check_photos.py photo.jpg
```

```bash
python live_camera.py
```

```bash
python live_camera.py clip.mp4 --no-window
```

`check_photos.py` takes an optional region after the path: `field` (default; below the dashboard's horizon), `whole` (the whole photo) or `box` (the centre 60 % square, like the live guide box).

## Use it inside your own Python software

```python
import crop_rules as cr

r = cr.analyze_photo("IMG_1234.jpg")          # 512 px → horizon → field region → 224 px → rules
print(cr.display_label(r))                    # "Likely wheat" / "Likely mustard" / "Uncertain"
print(r["reason"])                            # why, e.g. "Yellow flower clusters visible (12)"
print(r["stage"], r["scores"], r["measurements"])

# Your own frames (an RGB numpy array, already cropped to the crop and about 224 px):
r = cr.analyze_frame(rgb_array)

# Live / video: show a label only when 4 of the last 5 frames agree
stab = cr.Stabilizer()
s = stab.push(r, time_ms)                     # s["display"], s["reason"], s["stage"]

# Insurance workflow: the visual result is kept separate from the declaration.
# A mismatch means "send to independent review", not fraud.
cr.compare_with_declaration("wheat", s["label"])

# Change any threshold without editing the file:
r = cr.analyze_photo("x.jpg", user_cfg={"decision": {"accept": 0.65}})
print(cr.summary(r))                          # readable text block
```

The result dictionary has the same fields as the JS `analyzeFrame` output:
`vote`, `stage`, `usable`, `reason`, `scores`, `crops[...].stages / evidence / boxes`, `measurements`, `quality`, `ms`.
To add a crop, add an entry to `CROPS` with growth stages, using the same shape as wheat and mustard.

## How it was checked (on a Mac, 3–6 Dec 2026)

- **Same rules as the browser.** I fed identical pixel arrays to `crop_rules.py` and `web/crop_rules.js` (`python test_parity.py synthetic`, `python test_parity.py photos <folder>`).
  On v0.4 and again on v0.5, all votes, stages, scores, measurements and reason texts were identical on:
  - 76 synthetic frames;
  - 94 batch-1 photos;
  - 123 batch-2 photos.

  This held with OpenCV installed and also with the pure-Python fallback (no OpenCV, no scipy).
- **Colour profiles.** Photos with an embedded colour profile (Adobe RGB, Display P3 and others; 77 of the 217 test photos) are converted to sRGB on loading, as browsers do (`to_srgb`, using Pillow's built-in ImageCms).
  Without that step, those photos look duller in Python than in the browser, and the colour rules give different answers.
- **Photo results, v0.4 (217 Commons photos, field region; v0.5 numbers are in the main README):**

  | Version | OK | Uncertain | Wrong crop |
  |---|---|---|---|
  | Python | 105 | 92 | 20 |
  | Browser | 110 | 87 | 20 |

  The remaining differences come from shrinking: Pillow and the browser resize photos slightly differently, and the rules are sensitive to that. Bilinear is the default (`cr.RESAMPLE`); bicubic and box both gave more wrong crops.
  See the main README for what the 20 wrong photos are.
- **Video path.** I made a test clip from the cartoon frames (mustard → blank wall → wheat):
  - The label went Uncertain → **Likely wheat** after 4 of 5 frames, as designed.
  - The mustard part stayed **Uncertain**. After the clip's resize and JPEG compression, one leaf blade passed as a single grain head (wheat 0.50). That blocks the mustard vote because the rival must be below 0.40.
  - The browser version gives exactly the same result on those pixels, so the port is correct. The sensitivity is in the rules themselves, and it is a known weak point to fix with real footage.

These thresholds are still **provisional**. They come from 217 internet photos (tuned on 144, checked on 73 held out), not from field footage, and the scores are not calibrated probabilities.
