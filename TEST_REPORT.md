# Test report – wheat vs mustard detector, rules v0.8.0-provisional

## v0.8 re-test (wheat of every stage + wheat look-alikes, 12 Dec 2026)

| Area | Result |
|---|---|
| Wheat photos, 142 (green leaves, heading / green ears, ripe golden; bread wheat, durum, emmer, club) | **56 correct / 82 Uncertain / 4 wrong** (v0.7: 44 / 91 / 7) |
| Wheat called mustard | 4 (v0.7: 7) |
| Stubble and harvested fields, 28 | 7 wrong (v0.7: 12) |
| Barley, rye, oats, wild oat, 65 | 25 wrong, nearly all "wheat" (v0.7: 18): these cereals look like wheat and the reason says so |
| Mustard photos, 240 | 134 / 98 / 8 (v0.7: 134 / 99 / 7) |
| Field video, 50 frames | 42 / 7 / 1, live replay mustard 86 %, wheat never (unchanged) |
| Held out from tuning (162 photos + 25 video frames) | wheat 5 of 19 correct (v0.7: 6); mustard and look-alikes unchanged |
| Synthetic tests | **58 / 58 pass** (new: stubble, dull ears among grass, upright green blades) |
| Python = JS, same pixels | identical on 140 synthetic frames, 696 photos and 50 video frames |

Details and formulas: `WHEAT_CHECKS.md`.

## v0.7 re-test (real field video + 537 photos, 11 Dec 2026)

| Area | Result |
|---|---|
| Real mustard field video (early bloom, phone, 91 s) | v0.6.1: never mustard. **v0.7: 42 / 50 frames mustard, 1 wheat** (fence + sky frame); replayed at 5 frames/s with the 4-of-5 vote: **mustard 86 % of the time, wheat 0 %** |
| Mustard photos, 240 (leafy, flowering, green pods, dry pods; *napus, juncea, rapa, nigra, alba, Eruca, carinata*) | 134 correct / 99 Uncertain / 7 wrong (v0.6.1: 126 / 101 / 13) |
| Wheat photos, 80 | 30 / 46 / 4 (unchanged) |
| Look-alikes and other crops, 217 | 54 called mustard or wheat (v0.6.1: 78) |
| Held out from tuning (107 photos + 25 video frames) | look-alikes wrong 22 → 17 of 55; mustard + video correct 19 → 42 of 73 |
| Synthetic tests | **53 / 53 pass** (new: early bloom, orange specks, broad leaves, stems among broad leaves, parallel index) |
| Python = JS, same pixels | identical on 130 synthetic frames, 537 photos and 50 video frames |
| One-file Android build | same scores as `crop_rules.py` on 90 / 90 checked; all menu options work |

Details and formulas: `MUSTARD_CHECKS.md`, section v0.7.


v0.6 adds the 8 mustard identity checks (`MUSTARD_CHECKS.md`); its re-test is in the next section. v0.5 fixed finding 1
below (flickering live labels). The rest of this report is the v0.4 run.

## v0.6 re-test (mustard identity checks, 9 Dec 2026, Python 3.14 / numpy 2.5 / Node)

| Area | Result |
|---|---|
| Synthetic tests | **44 / 44 pass** (new: sunflower field → sunflower; sunflower close-up, daisy, marigolds, sunset mustard → not mustard; corner patch is no carpet; daisy stopped by check 3, sunflower by check 1) |
| Python = JS, same pixels | identical on 105 synthetic frames and 217 photos |
| Photos, all 217 (Python): correct / Uncertain / wrong | 114 / 85 / 18 (v0.5: 112 / 84 / 21) |
| Photos, held-out 73 (Python) | 38 / 31 / 4 (v0.5: 37 / 31 / 5) |
| Sunflower photos called mustard | 0 of 5 (v0.5: 3); 3 are now "Likely sunflower" |
| One-file Android build | same vote as `crop_rules.py` on 217 / 217; all menu options work |
| **v0.6.1** (mustard stem read as a wheat head, found on the phone live test) | synthetic **45 / 45**; Python = JS on 110 synthetic frames and 217 photos; all 217: **120 / 79 / 18**; held-out 73: **40 / 29 / 4**; 6 mustard photos Uncertain → mustard, no new wrong answers |
| Browser photo run | not repeated for v0.6 (same pixels give identical results; browser decoding differs slightly) |


Run on a Mac (Python 3.14, numpy 2.5, Pillow 13, OpenCV 5.1; Node 24; Chrome-engine browser pane), 6 Dec 2026.
All photos are freely licensed Wikimedia Commons photos. (This was true on 6 Dec; see the v0.7 section for the first field video.)

## v0.5 re-test (after the flicker fix)

| Area | Result |
|---|---|
| Synthetic tests | **36 / 36 pass** (new: a shown label survives undecided frames, then clears) |
| Python = JS, same pixels | identical on 76 synthetic frames and 217 photos |
| Browser video, mustard part | **13 labelled frames, steady to the end** (v0.4: 4, flickering) |
| Browser video, wheat part | 4 labelled frames (v0.4: 1) |
| Photos, all 217 (Python): correct / Uncertain / wrong | 112 / 84 / 21 (v0.4: 105 / 92 / 20) |
| Photos, held-out 73 (Python) | 37 / 31 / 5 (v0.4: 35 / 34 / 4) |
| Photos, all 217 (browser) | 122 / 73 / 22 (v0.4: 110 / 87 / 20) |
| Console errors | none |

## Summary (v0.4 run)

| Area | Result |
|---|---|
| Synthetic rule tests (JS) | **35 / 35 pass** |
| Python port = JS, same pixels | **identical** on 76 synthetic frames + 217 photos (votes, stages, scores, measurements, reasons) |
| Photos, 217, Python | 105 correct · 92 Uncertain · **20 wrong crop** |
| Photos, 217, browser | 110 correct · 87 Uncertain · **20 wrong crop** |
| Held-out 73 photos (never used for tuning) | Python 35 · 34 · **4 wrong** · browser 36 · 32 · **5 wrong** |
| Python scripts (modes, errors, fallbacks) | all behave as intended |
| Video – Python | label appears after 4 frames, clears on a blank view, switches crop correctly |
| Video – browser | works, but **labels flicker** (finding 1) |
| Dashboard card | correct on 3 uploads; mentor's own result still shown; **no console errors** |
| Mentor's original HTML | byte-identical to the original |

## Photo results by group (all 217, Python)

| Group | Photos | Correct | Uncertain | Wrong |
|---|---|---|---|---|
| Mustard flowering | 75 | 37 | 38 | 0 |
| Mustard leafy / pods | 11 | 1 | 6 | 4 |
| Wheat ripe | 39 | 20 | 19 | 0 |
| Wheat heading (green ears) | 29 | 7 | 20 | 2 |
| Wheat green leaves | 12 | 2 | 9 | 1 |
| Look-alikes (barley, rye, oats, triticale, sunflower, stubble, paddy, wild charlock) | 51 | 38 | – | 13 |

Per-photo results: `test-images-batch2_results_python_v0.4.csv` (v0.4); `test-images_results_python_v0.5.csv` and `test-images-batch2_results_python_v0.5.csv` (v0.5).

## Findings (most important first)

1. **[Fixed in v0.5] Live labels flicker on video.** In the browser clip test, about every other mustard frame scored wheat exactly 0.50: a single long leaf or stem counted as one "grain head". A crop only wins if the other one stays below 0.40, so these frames vote nothing and "Likely mustard" kept dropping out.
   The wheat close-up also flickered, between 1 and 3 detected ears per frame, as the camera panned.
   Likely fix (not applied): a lone short head should not block the other crop; for example, cap a single-head wheat score below 0.40, or require 2 heads before wheat can block.
2. **Sunflowers → "mustard"** (3 of 5; 1 more → wheat). Colour and cluster rules cannot separate them. A brown-disc check or the season (mustard is rabi, sunflower mostly kharif/zaid) would.
3. **Barley, oats, rye, triticale and golden stubble → "wheat"** (10 photos). These rules cannot tell them from wheat.
4. **Leafy mustard → "wheat"** (4 of 8): leaf edges pass as grain heads. This is the same mechanism as finding 1.
5. **Many Uncertain answers.** About half of the mustard-flowering and wheat photos give Uncertain: distant views, pale or white-flowered varieties (taramira), green wheat before heading. This is by design (no guess without a clear cue), but it limits how useful the tool is in the field.

## Python scripts – what was checked

- `check_photos.py`:
  - one photo in all 3 regions (field / whole / box);
  - the Run button with typed input (Pydroid style);
  - a missing file, a bad region name, a corrupt JPEG inside a folder (skipped with a message, the rest still checked) and an empty folder;
  - a PNG with transparency.
- `crop_rules.py` API:
  - `analyze_photo`, `analyze_frame` (RGB and RGBA), `Stabilizer`, `compare_with_declaration` (consistent / mismatch / not supported / inconclusive), custom settings;
  - a tiny all-black frame ("Too dark").
- **Without OpenCV and scipy** (a bare Pydroid install): same answers on all 123 batch-2 photos, at 33 ms per photo on the Mac (20 ms with OpenCV).
- **Older Python:** all 4 scripts parse as Python 3.8 – 3.11.
- `live_camera.py` without OpenCV: prints the install hint and exits cleanly.
- **Colour profiles:** photos with Adobe RGB, P3 and other profiles are converted to sRGB like the browser does. 77 of 217 test photos have one.

## Not tested (needs a phone and the field)

- Pydroid 3 on Android: installing, `cv2.VideoCapture` camera access, `cv2.imshow` window, speed.
- The browser camera on a phone over https or localhost (the test browser blocks the camera).
- Real field footage: Indian rabi-season wheat and mustard, real light, wind and hand shake.
- Older numpy (1.x, which Pydroid may ship). The code uses only long-standing numpy functions, but this hasn't been run.

## How to repeat these tests

```bash
node tests/run_synthetic.js
```

```bash
cd pydroid && python test_parity.py synthetic && python test_parity.py photos ../test-images && python test_parity.py photos ../test-images-batch2
```

```bash
cd pydroid && python check_photos.py ../test-images-batch2
```
