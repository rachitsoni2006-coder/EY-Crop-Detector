# Test photos for your own checking

| Folder | What is in it | Photos |
|---|---|---|
| top level, `1_…jpg` to `9_…jpg` | A quick set: 6 photos that are not mustard and 3 mustard. The expected answer is in the file name | 9 |
| `existing/batch1`, `existing/batch2` | The 217 photos the rules were tuned and checked on (copies of `test-images/` and `test-images-batch2/`) | 217 |
| `new-commons-2026-12-09/` | Every mustard type, plus 12 kinds of yellow look-alike (details below). Two thirds were used to tune v0.7 | 320 |
| `field-video-2026-12-10/` | One frame per second (28–77 s) of your real field video: the guide-box crop only. Early-bloom mustard | 50 |
| `new-commons-wheat-2026-12-12/` | Wheat of every stage and type, plus 10 kinds of wheat look-alike (details below). Two thirds were used to tune v0.8 | 159 |
| `new-commons-stages-2026-12-14/` | Fresh stage-by-stage test, never used for tuning: wheat (bread, spelt, einkorn) and mustard (rapeseed, Indian, field, red, wild) from new seedling to ripe / pods. Sources in `SOURCES.csv`; results in `VULNERABILITIES.md` §1b | 124 |
| `new-commons-fields-2026-12-23/` | Fresh field test, never used for tuning: 76 wheat and 62 mustard photos from new seedling to ripe / dry pods, many from India, Bangladesh, Pakistan and Nepal. Credits in `SOURCES.csv`, results in `baseline_results_v1.2.csv` | 138 |

The folder names give the right answer:

- `mustard/<stage>/` – the photo **is** mustard.
- `wheat/<stage>/` – the photo **is** wheat.
- `hard-cases/` – the photo is **not** mustard or wheat. "Uncertain" is a correct answer for these. If the file name
  contains a crop the app knows, that label also counts as correct: `sunflower_…` accepts "Likely sunflower",
  `wild_mustard_…` accepts "Likely mustard".

## What the new set contains

**Mustard (154 photos):**

- Fields in India, Bangladesh, Nepal and Pakistan, and other mustard fields.
- Rapeseed / *gobhi sarson* (*B. napus*) fields and close-ups.
- Indian mustard / *rai* (*B. juncea*).
- *Sarson* / *toria* (*B. rapa*), black mustard (*B. nigra*), white mustard (*Sinapis alba*), taramira (*Eruca*) and
  Ethiopian mustard (*B. carinata*).
- Leafy plants, green pods and mature dry pods.

**Not mustard (166 photos):**

- Sunflower fields and close-ups, marigold, field marigold (calendula), niger (*ramtil*) and safflower (*kusum*).
- Fenugreek (*methi*) and pigeon pea (*arhar*).
- Weeds: sow thistle, buttercup and wild radish.
- Wild mustard / charlock (a mustard-family weed, so "Likely mustard" counts as correct).

**The wheat set (`new-commons-wheat-2026-12-12/`, 159 photos):**

- Wheat (62): fields in India and elsewhere, ear close-ups (*T. aestivum*), emmer (*khapli*) and club wheat, seedlings.
  Sorted by stage into `1_green_leaves`, `2_heading_green_ears` and `3_ripe_golden`.
- Look-alikes (97): barley (*jau*), oats (*jai*), wild oat, rye, triticale, *gulli danda* (phalaris), darnel /
  ryegrass, paddy, sorghum (*jowar*) and stubble / harvested fields. "Uncertain" is the right answer.
- Photos already in `existing/` were removed, so no photo is counted twice.

All photos are freely licensed and come from Wikimedia Commons. `new-commons-2026-12-09/SOURCES.csv` (and the wheat
set's own `SOURCES.csv`) lists the author,
licence and source page of every photo. Keep that file with the photos whenever you share them.

## How to test

- **Browser (live page):** on the dashboard, open *Test on recorded footage* → *or a folder*, choose a folder, and
  download the results CSV.
- **Phone (Pydroid):** in `crop_detector_android.py`, choose option **2** and type the folder path. It writes
  `crop_results.csv` into that folder.
- **Computer:** run `python pydroid/check_photos.py verify-samples/new-commons-2026-12-09`.
  The video frames are already box crops, so add `whole`:
  `python pydroid/check_photos.py verify-samples/field-video-2026-12-10 whole`.

## Results to compare with (Python, field region; video frames: whole)

The files `baseline_results_v1.0.csv` (and the older `…v0.9.csv`, `…v0.8.csv`, `…v0.7.csv`, `…v0.6.1.csv`) have one row per photo.

| Set | v0.6.1 correct / Uncertain / wrong | v0.7 | v0.8 | v0.9 | v1.0 |
|---|---|---|---|---|---|
| `existing/` (217) | 120 / 79 / 18 | 127 / 76 / 14 | 137 / 69 / 11 | 138 / 68 / 11 | 137 / 64 / 16 |
| `new-commons-2026-12-09/` (320) | 175 / 68 / 77 | 200 / 69 / 51 | 200 / 68 / 52 | 200 / 68 / 52 | 201 / 63 / 56 |
| `field-video-2026-12-10/` (50) | 0 / 44 / 6 | **42 / 7 / 1** | 42 / 7 / 1 | 42 / 7 / 1 | 43 / 6 / 1 |
| `new-commons-wheat-2026-12-12/` (159) | – | 79 / 45 / 35 | 79 / 43 / 37 | 77 / 42 / 40 | 79 / 38 / 42 |
| `new-commons-stages-2026-12-14/` (124) | – | – | 37 / 81 / 6 | 39 / 79 / 6 | 43 / 73 / 8 (live view 55 / 57 / 12) |
| `new-commons-open-field-2026-12-16/` (32 wheat + 37 mustard) | – | – | – | – | v1.1 live view: wheat 11 / 19 / 2, mustard 23 / 13 / 1 (`baseline_results_v1.1.csv`) |

In the wheat set, v0.8 finds more wheat (14 → 17 of 62 correct, 3 → 2 wrong) and rejects more stubble, but calls more
barley, rye and oats wheat. See `WHEAT_CHECKS.md`.

v1.0 changes the field-region numbers only through the colour second look and the blur check; its main gain is in the
live view (box + field) and in fog / dim light. See the v1.0 section of the main `README.md`.

**Still weak (v0.7 and v0.8):**

- Look-alikes called mustard: buttercup 9 of 12, niger 7 of 14, sow thistle 5 of 12, sunflower 13 of 50 (mostly
  fields seen from afar), calendula 3 of 9.
- Mustard pods are sometimes called wheat (v0.8: 4 of 16 green-pod photos, 1 of 4 dry-pod photos).
- Barley, rye and oats are often called wheat (25 of 65 in v0.8): they look alike at phone resolution.
- Leafy mustard with no flowers is Uncertain.

Thresholds were tuned on two thirds of the new photos and the first half of the video. To keep later tests honest,
judge new rule changes on fresh photos or videos that were not used for tuning.
