# Live wheat vs mustard check (deterministic, offline)

Point the camera at the crop, or upload a field photo to the dashboard, and the page shows
**Likely wheat**, **Likely mustard**, **Likely sunflower** (a named look-alike, v0.6) or **Uncertain**, plus the growth stage and the reason. It uses fixed image-processing rules only: no training, no
model files, no cloud, no API keys. Preview frames are read into one in-memory canvas,
analysed, and overwritten. Nothing is saved or uploaded.

> Status: **demo / provisional rules.** The thresholds are hand-set and checked on synthetic frames, 696 freely
> licensed web photos and **one real field video** (v0.7). v0.8 adds the wheat checks
> ([`WHEAT_CHECKS.md`](WHEAT_CHECKS.md)); v0.9 (live-camera fixes) and v1.0 (open-field fixes: live box + field
> view, fog / dim / faded-colour second look, close-up blur check) v1.1 (pod and straw checks) and v1.2 (crossing pods) are below. Known blind spots are in
> [`VULNERABILITIES.md`](VULNERABILITIES.md). More field footage is needed before anyone relies on the
> output. A rule score is not a calibrated probability.
>
> **v0.6:** yellow alone no longer makes mustard. Eight mustard identity checks (dark sunflower disc, flower size,
> petal count, colour tone, even carpet, fine texture, plant context, warm light) are described with their formulas in
> [`MUSTARD_CHECKS.md`](MUSTARD_CHECKS.md).

**Python / Pydroid 3 version:** see [`pydroid/README.md`](pydroid/README.md). Same rules, identical results on the same pixels.

## Files

| Path | What it is |
|---|---|
| `pydroid/` | Python port (`crop_rules.py`, `check_photos.py`, `live_camera.py`) for Pydroid 3 or any Python software |
| `tests/js_bridge.js` | Runs the JS rules on raw frames for the Python parity test |
| `MUSTARD_CHECKS.md` | v0.6: the mathematical model of the 8 mustard identity checks, and their results |
| `WHEAT_CHECKS.md` | v0.8: the wheat checks (stubble, green cereal canopy, upright ripe stalks, grass check on mustard clusters) as formulas, and their results |
| `VULNERABILITIES.md` | Where the detector fails: blind spots by plant part and stage, a stress test of light, angle, focus and framing, and the fixes in order of value |
| `web/crop_rules.js` | **All classification logic.** Pure functions with no DOM. Runs in the browser and in Node. |
| `web/live.js` | Capture UI only: camera, clip playback, clip scan and image batch, all feeding the same `analyzeFrame()` |
| `web/field_check.js`, `web/field_ui.js` | Guided field check: three photos, comparison with the declaration, crop calendar. Formulas, sources and limits in [`FIELD_CHECK.md`](FIELD_CHECK.md). Logic and page code are separate files. |
| `web/dashboard_crop.js` | Adds a **Wheat vs mustard** card to the dashboard's photo result. It wraps the dashboard's `render()` and reuses its horizon, so only the field region is analysed. |
| `web/index.html` | Copy of the mentor's dashboard with a *Live crop check* panel added at the top and the card slot added under *Result*. The dashboard's own code is unchanged. |
| `reference/Land Categorisation Detection Model.html` | Mentor's original file, untouched |
| `tests/synthetic_frames.js`, `tests/run_synthetic.js` | Procedural test frames and the Node test runner |
| `test-images/`, `test-videos/` | Put real footage here, sorted by crop and growth stage (naming guide in each README.txt) |

## Run it

Serve over localhost, because browsers only open the camera on `localhost` or HTTPS:

```bash
cd "/Users/rachitsoni/Desktop/Internships/EY/Crop detector"
```

```bash
python3 -m http.server 8765 --bind 127.0.0.1
```

Open **http://localhost:8765/web/index.html** in Chrome, click **Start camera** and allow access.
Hold a flower or grain head inside the white box. When the label is stable the box turns green.
Yellow boxes mark flower clusters, and cyan boxes mark grain heads.

**Field check (three photos):** next to the live view, take a wide, a plant and a close-up photo of one field. At least
two must show the same crop and none another. Then choose the declared crop, state and, if known, the sowing date. The page
says whether the photos support the declaration, do not match it, or do not show enough, and when to visit again if it is
too early. See [`FIELD_CHECK.md`](FIELD_CHECK.md). Not tested in a real field yet.

**Field photos:** use the dashboard's *Drop a field photo here* box as before. The *Result* card now
starts with **WHEAT vs MUSTARD**, followed by the growth-stage scores and every measurement.

Recorded footage uses the same rules. Open **Test on recorded footage**:
- *Play a clip live*: the real-time loop on a video file, exactly like the camera.
- *Scan a clip frame-by-frame*: deterministic seek at the chosen fps. Gives a per-frame table and CSV.
- *Check images / a folder*: single-frame result per image, no voting. *Analyse* picks the region:
  field region below the horizon (default, using the dashboard's horizon detector), the whole image,
  or the centre box. Picking the `test-images` folder reads the truth from the folders
  (`wheat/<stage>/`, `mustard/<stage>/`, `hard-cases/`). In hard cases Uncertain always counts as OK,
  and only a wrong crop is flagged. Below the table there are two reports:
  - **Results by crop and growth stage**: OK / Uncertain / wrong crop for each stage folder.
  - **Which measurements separate wheat from mustard**: the medians, the best single threshold and
    its balanced accuracy for each measurement. Use it to set `DEFAULT_CONFIG`. The CSV has every value.

## Calibrating on real photos (all varieties, all stages)

1. Sort photos into `test-images/wheat/1_green_leaves`, `2_heading_green_ears`, `3_ripe_golden` and
   `test-images/mustard/1_leafy_no_flowers`, `2_flowering`, `3_green_pods`, `4_mature_dry_pods`.
   Include any variety, plus both close-ups and field views. Use photos from as many **different fields** as possible.
2. Keep about a third of the fields aside (for example in a `holdout/` copy) and leave them out of the tuning.
3. Pick the `test-images` folder in *Check images*, read the two reports, and set the thresholds in
   `DEFAULT_CONFIG` (`crop_rules.js`). Then switch on a stage that is currently off by setting `enabled: true`.
4. Re-run on the held-out fields. Those numbers are the honest ones.

Field check tests: `node tests/run_field_check.js`. Synthetic tests (Node ≥ 18, no packages):

```bash
node tests/run_synthetic.js --sweep
```

## How the rules work

Live mode analyses the **centre guide box** (60 % of the short side) **and, since v1.0, the field below the horizon of
the whole frame**. If only one of them names a crop, that crop counts; if they name different crops, the frame is
Uncertain ("mixed or boundary view"). Dashboard photos use the field region below the horizon. Every region is
resampled to 224 px.

Each crop has **growth-stage rules**. The crop's score is its best *enabled* stage:

| Crop | Stage rule | Evidence | Status |
|---|---|---|---|
| Mustard | flowering – flower clusters | ≥ 4 separate roundish petal-yellow clusters | on |
| Mustard | flowering – yellow flower carpet | ≥ 12 % of view petal-yellow, textured, saturation ≥ 0.55 | on |
| Mustard | leafy, no flowers | broad leaves (survive erosion), low orientation coherence | **measured, off** |
| Mustard | mature pods | dark brown cover, tangled (low coherence) | **measured, off** |
| Wheat | grain heads (shape + spikelets) | elongated heads with repeated spikelet structure | on |
| Wheat | ripe – golden head texture | ≥ 45 % golden + (≥ 10 small heads per 10k px + coherence ≥ 0.4, or ≥ 6 heads + upright stalks, v0.8) | on |
| Wheat | green – upright cereal blades (v0.8) | ≥ 30 % green, parallel index ≥ 0.40, vertical index ≥ 0.60, no flowers | on |
| Wheat | heading – yellow-green ears (v0.9) | upright, parallel canopy (parallel ≥ 0.40, vertical ≥ 0.60), ≥ 30 % plant, ≥ 6 heads per 10k px, its yellow failed the petal-vividness test | on |
| Wheat | identity check W1 (v0.8) | golden ≥ 50 % with straw lying flat (vertical index ≤ 0.40) → stubble, capped | on |

The stages marked "off" are still computed and shown, but they cannot produce a label. Green
leaves and dry pods of the two crops are too easy to confuse to trust hand-set thresholds, so these
stages wait for the calibration report on real photos. Green pods (mustard) and green ears (wheat)
currently rely on the close-up shape rules. Ripe barley looks like ripe wheat, and the reason text says so.

Steps for every frame or photo:

1. **Quality gate (physics).** The frame is rejected if the mean luma is < 0.10 or > 0.90, more than 30 %
   of pixels are clipped, contrast is too low (featureless), sharpness is low (blur/motion), or
   less than 15 % of the box is plant material. Sharpness is var(Laplacian) / var(luma), so it
   does not change with exposure. A rejected frame says why (for example "Blurred – hold steady").
   v1.0: a frame counts as sharp if the whole view is sharp (≥ 0.12) **or** the mean Laplacian variance of its 4
   sharpest tiles (4 × 4 grid) divided by var(luma) is ≥ 0.15, so a close-up in front of a soft background passes.
2. **Mustard: flower clusters** (and the flower-carpet rule above). Pixels count as petal-yellow when hue is 45–68°, saturation is ≥ 0.5
   and brightness is ≥ 60 % of the frame's 95th percentile, so the threshold adapts to shade
   and sun. These are grouped into connected components (8-connected). A component counts as a flower cluster if
   it is roundish (elongation ≤ 3.5), at least 2.5 px thick and not too large. A large yellow region counts only
   if it is internally textured like petals. **Four or more clusters are required.** Yellow
   area alone is capped at 0.35, so yellow colour can neither pass on its own nor veto another crop.
   Ripe wheat, straw and yellow objects therefore cannot pass on colour alone.
3. **Wheat: grain heads.** Candidates are pixels brighter than their local mean, cleaned with a morphological
   opening that removes awns and leaf edges, then grouped into connected components. Using the
   PCA axes, a head must have length/width 2.5–14, width ≥ 4 px and length ≥ 25 px. It must also show **repeated
   spikelet structure along its main axis**: the first autocorrelation peak of the axis profile
   must be ≥ 0.25 at a lag of 0.3–1.2 × head width. One lone head must also be ≥ 40 px long.
   Two or more heads give full support. Colour is only weak support.
   Vetoes: heads among broad leaves (v0.7), and **v1.1** a frame with almost no ear texture (head density < 1.4 per
   10k px, not ripe golden) – a few long shapes there are mustard pods, stems or a flower spike, not a wheat crop.
   **v1.2** crossing strands: shapes in a view whose edges point in many directions (strand alignment < 0.55) with green
   around the yellow (green ring ≥ 0.20) are mustard pods or stems. See [`WHEAT_CHECKS.md`](WHEAT_CHECKS.md).
   **v1.1 sunflower straw check:** dark "discs" in a straw-coloured frame (golden ≥ 15 %) with almost no green
   (< 8 %) are shadows between ripe ears; sunflower plants always carry big green leaves.
4. **Per-frame vote.** A crop gets the vote if its score is ≥ 0.60 and every other crop scores < 0.40.
   If both crops are strong, or one is strong and the other is in between, the frame is "mixed / conflicting" and gets no vote.
5. **Colour second look (v1.0).** A usable frame that got no vote is analysed once more after colour correction, but
   only when it shows fog / haze (1st percentile of min(R,G,B) ≥ 0.20), dim light (99.5th percentile of max(R,G,B)
   ≤ 0.65) or dull colour (95th percentile of saturation ≤ 0.55). Correction: subtract the haze floor, stretch to the
   white point, then scale saturation so its 95th percentile reaches 0.85 (gain ≤ 1.6). The reason then ends with
   "(after correcting fog / haze)". Normal frames are never re-coloured.
6. **Leaf-stage message (v1.0).** A green view (≥ 50 % green) with no petal yellow and no vote says that young wheat and
   mustard before flowering cannot be told apart, instead of "move closer".
7. **Stabiliser.** A label is shown only when **4 of the last 5** analysed frames vote for
   it (or 3 in a row each scoring ≥ 0.85, v0.9). A fresh vote for the other crop drops the label at once. A gap of more than 1.5 s clears the history. Hiding the tab or stopping the camera clears it too.

Every number above is in `DEFAULT_CONFIG` at the top of `crop_rules.js`. Pass overrides as
`analyzeFrame(img, {mustard:{satMin:0.55}})` or `new Stabilizer({vote:{need:3}})`.

**Adding a crop or stage** (rice, saffron…) means adding one entry to the `CROPS` registry with a
list of `stages`, each `evaluate(ctx, cfg, shared, measurements) → {score, reason}`. The decision,
voting and calibration report pick it up without other changes.

## Integration API (`crop_rules.js`)

```js
const r  = CropRules.analyzeFrame({data, width, height});   // RGBA, any size (~224 px recommended)
// r = {usable, vote:'wheat'|'mustard'|'none', stage, scores, reason, measurements:{...}, quality:{...}, crops:{...}, ms, rulesVersion}
// v1.0 live camera: analyse the guide box AND the field below the horizon, then combine (see live.js analyzeLive)
const live = CropRules.combineViews(boxResult, fieldResult);   // + view: 'box' | 'field' | 'both'
const st = new CropRules.Stabilizer();
const s  = st.push(r, timestampMs);  // {label:'wheat'|'mustard'|'uncertain', display, stage, reason, votes}
CropRules.compareWithDeclaration('saffron', s.label);
// → consistent | possible_mismatch | inconclusive | not_supported  (+ action: independent_review)
```

The visual result and the farmer's declaration stay separate. `compareWithDeclaration` is a
review-routing helper. A mismatch is a reason to check the evidence, not proof of fraud, and
nothing here decides payout eligibility.

## What was tested (on this Mac, 3 Dec 2026)

### Real photos (v0.3, 94 Wikimedia Commons photos)

135 freely licensed photos were downloaded from Wikimedia Commons (`downloads/commons_raw/`). Each one was
inspected by eye. 41 were rejected (reasons in `downloads/REJECTED.csv`), and 94 were sorted into the stage
folders. Authors and licences are in `test-images/SOURCES.csv`. Thresholds were tuned on 65 photos.
**29 photos (every file whose `_cNNN` number divides by 3) were held out** and scored only once, at the end:

| | v0.2 (hand-set) | v0.3 (tuned) |
|---|---|---|
| Holdout, 29 photos | 14 right · 12 Uncertain · **6 wrong crop** | 14 right · 12 Uncertain · **3 wrong crop** |
| All 94 photos | 48 right · 17 wrong crop | 49 right · 37 Uncertain · 8 wrong crop |

v0.3 changes:
- Petal hue 45–68° → **48–64°**.
- Petal brightness floor 0.25 → **0.40**.
- Ripe-field orientation coherence 0.30 → **0.40**.

Per stage on all 94 photos (v0.3):
- **Mustard flowering:** 23/40 right, **0 wrong crop**.
- **Mustard green pods:** 2/2 right.
- **Wheat ripe:** 9/18 right, 1 wrong crop.
- **Wheat green and heading:** mostly Uncertain, as expected while those stages are off.

Remaining wrong crops:
- Ripe barley called wheat (a look-alike that colour and texture cannot separate).
- Golden stubble called wheat.
- Tilled soil, green barley, a foggy green wheat field and one ripe wheat field called mustard. False "flower clusters" are still the main weakness.

These are clean, scenic web photos and only 94 of them, so the numbers are a first check. They are
not survey accuracy. Real DCS photos from many fields are still needed.

**Photos must be prepared the same way.** Shrinking a photo straight to 224 px gives different
results from shrinking it to 512 px first (as the dashboard does). For example, ripe wheat correct went from 9 to 4.
The folder check now uses the dashboard's 512 px path. Live camera frames still go straight to 224 px, so the
live path needs its own check on real clips.

- **v0.2 (growth stages + dashboard): 35/35 synthetic checks pass.** These add a flowering-mustard
  field view, a ripe-wheat field view (also in shade) and a plain golden surface that must stay Uncertain.
  In the 20-seed sweep, both field views were 20/20 correct and the golden surface stayed Uncertain 20/20.
  The colour-only mustard false positives on the golden field dropped from 2/20 to 0/20.
  In the browser, dashboard uploads of synthetic field photos (sky + field) gave ripe wheat → Likely wheat,
  mustard carpet → Likely mustard, golden surface → Uncertain. The folder batch with the calibration
  report gave 12/12, and there were no console errors. The real photo in your screenshot could not be
  used: the dashboard's zone overlays tint it, which changes the colours.
- **v0.1, Node, synthetic frames: 31/31 checks pass.** The checks cover flowering mustard (including shade ×0.5 and
  sun ×1.25), green and ripe golden wheat heads, a ripe field with no measurable heads, young
  green plants, distant tiny heads, a flat yellow object, mixed mustard+wheat, an empty wall, blurred
  frames and underexposure. They also cover vote sequences: settle then move away, one blurred frame inside wheat, a
  mustard→wheat transition, alternating cues, stale-gap clearing, and the declaration comparison.
- **Robustness sweep on 20 unseen random seeds per scene (single frames):**
  mustard 18/20 correct; green wheat 19/20; ripe golden wheat only 10/20 (the rest Uncertain);
  young green 20/20 Uncertain; distant wheat 19/20; yellow object 20/20; mixed 20/20; ripe
  field without heads 17/20, but **2/20 called mustard** (yellow straw fragments). That last case is
  the weakest point to check on real footage.
- **Browser (Chrome engine, in-app pane):** a synthetic WebM clip (mustard → wall → wheat → blur →
  young green → ripe wheat) was scanned frame-by-frame at 5 fps. Labels appeared after 4 frames,
  cleared within 1–2 frames of the wall or blur, stayed Uncertain on young green, and the ripe-wheat
  segment stayed Uncertain (a miss, not a wrong crop). The live clip playback loop and the overlay
  were also exercised, as was the image batch check (5/5 as expected). There were no console errors. Analysis takes about 2–5 ms per
  frame at 224 px.

### Fresh test set (batch 2, 6 Dec 2026) – photos never used for tuning

Batch 2 is 172 new Commons photos. After visual review, 49 were rejected (listed in `downloads/batch2_raw/REJECTED.csv`).
The 123 kept are in `test-images-batch2/`: 48 wheat, 42 mustard and 33 look-alikes (rye, oats, triticale, barley, sunflower, stubble, paddy, wild charlock).
The rules were **not changed** after seeing these results.

**Overall**

| Run | OK | Uncertain | Wrong crop |
|---|---|---|---|
| Python (Pillow) | 60 | 35 | **28 (23 %)** |
| Browser | 61 | 35 | **27 (22 %)** |

On the identical pixels, Python and the JS gave the same answer for all 123 photos. The batch-1 photos the rules were tuned on had only 8 of 94 wrong (9 %), so **the v0.3 thresholds do not carry over to new photos well**.

**By group (browser):**

| Group | Photos | OK | Wrong |
|---|---|---|---|
| Mustard flowering | 35 | 28 | 0 |
| Mustard leafy | 6 | 0 | 1 (Python: 4, read as grain heads) |
| Wheat ripe | 21 | 11 | 2 |
| Wheat heading (green ears) | 22 | 2 | **9** |
| Wheat green | 5 | 1 | 0 |
| Look-alikes | 33 | 18 | 15 |

**What fails:**

1. **Green or yellow-green wheat ears are read as mustard flowers.** The flower-cluster rule fires on sunlit spikelets whose colour falls inside the petal hue and saturation window.
2. **Sunflowers give "mustard"**: 4 of 5. Colour and cluster rules cannot separate them. In the rabi season, the crop calendar can.
3. **Rye, oats and triticale** give mustard or wheat. Like barley, they are indistinguishable from wheat with these cues.
4. **Leafy mustard and seedlings** sometimes give "wheat": leaf edges pass as grain heads.

Full Python results for v0.3 are in `test-images-batch2_results_python_v0.3.csv`. Note that Python v0.3 did not yet convert colour profiles (see below).

### v0.4 fix (6 Dec 2026): wheat ears no longer read as mustard flowers

**Change.** Flower clusters now count only if they look like petals **as a group**: the cluster pixels must either
- have a mean saturation of at least **0.72** (`vividSat`), or
- be at least **0.10** brighter than their surroundings (`vividLift`; luma minus the local mean, window 3 % of the size).

Sunlit yellow-green wheat, barley and rye ears form clusters too, but they are duller and blend in, so these clusters now produce the reason *"Yellow-green clusters, but too dull / not standing out for flowers"*.

The "yellow flower carpet" rule now needs petal saturation of at least **0.76** (it was 0.55; ripe barley passed).

**Method.** All 217 photos (batch 1 + batch 2) were split by number:
- photos whose number is divisible by 3 are **held out** (73 photos) and were not used to pick any value;
- the thresholds were chosen by grid search on the other 144 photos, maximising (correct − 3 × wrong).

The values were taken from the middle of a flat region of good results, not from a single best point.

**Colour-profile bug found on the way.** 77 test photos carry an embedded colour profile (Adobe RGB, P3 and others). The browser converts them to sRGB; the Python port did not, so it saw those photos as duller.
Python now converts every photo to sRGB (`to_srgb`), and all tuning was redone on corrected colours. Phone cameras also embed P3 / sRGB profiles, so this matters in the field too.

**Results (same photos, v0.3 → v0.4):**

| Set | v0.3: OK / Uncertain / Wrong | v0.4: OK / Uncertain / Wrong |
|---|---|---|
| **Held out, 73 photos (Python)** | 35 / 29 / **9** | 35 / 34 / **4** |
| Held out, 73 photos (browser) | – | 36 / 32 / 5 |
| All 217 (Python) | 103 / 76 / 38 | 105 / 92 / 20 |
| All 217 (browser) | 110 / 72 / 35 | 110 / 87 / 20 |

On identical pixels, Python and JS agree on every photo; the browser figures differ slightly only because the browser shrinks photos differently.

**By group, all 217, Python:**

| Group | Photos | v0.3: OK / Wrong | v0.4: OK / Wrong |
|---|---|---|---|
| Wheat, heading (green ears) | 29 | 4 / **8** | 7 / **2** |
| Wheat, ripe | 39 | 20 / 4 | 20 / **0** |
| Look-alikes | 51 | 30 / 21 | 38 / 13 |
| Mustard, flowering | 75 | **44** / 0 | **37** / 0 |
| Mustard, green pods | 3 | 2 / 0 | 0 / 0 |

**The cost.** Seven flowering-mustard photos and both pod photos that used to be found now show **Uncertain**, mostly pale or white-flowered ones such as taramira. A miss is the safer error here: it sends the case to review instead of giving a wrong crop.

**Still wrong in v0.4 (Python, 20 photos):**
- sunflowers → mustard (3) or wheat (1);
- barley, oats, rye and stubble → wheat (10);
- leafy mustard → wheat (4; leaf edges read as grain heads);
- foggy green wheat c066 → mustard;
- 2 wheat-ear close-ups → mustard.

Sunflowers need a different cue: a brown centre disc, or simply the season, since mustard is a rabi crop. Barley, oats and rye can't be separated from wheat with these rules at all.

Results file for v0.4: `test-images-batch2_results_python_v0.4.csv`.

### v0.5 fix (6 Dec 2026): live labels no longer flicker

**Problem (found in the video test).** On mustard footage, about every other frame scored wheat at exactly 0.50: a single long leaf or stem was read as one short "grain head". Because a crop only wins if the other stays below 0.40, those frames voted nothing, and "Likely mustard" kept dropping out. The same mechanism also blocked some mustard photos.

**Changes**
1. A **lone short head** (1 head, shorter than `singleHeadMinLength`) now scores at most **0.35** (`wheat.singleHeadMaxScore`, was 0.50). That is below the 0.40 line, so it can't block the other crop. On its own it never voted wheat anyway.
2. **Hold-on rule** (`vote.keep = 3`). A label that is already showing stays while 3 of the last 5 frames vote for it and the newest frame is usable.
   - Getting a label still needs 4 of 5 votes.
   - A blurred, dark or empty frame still clears the label at once.
   - A vote for the other crop still drops it.

**Results**

| Test | v0.4 | v0.5 |
|---|---|---|
| Browser video, mustard part: labelled frames | 4 (flickering) | **13 (steady to the end)** |
| Browser video, wheat part: labelled frames | 1 | 4 |
| Python video, mustard part | 10 | 12, steady |
| Photos, all 217 (Python): OK / Uncertain / Wrong | 105 / 92 / 20 | 112 / 84 / 21 |
| Photos, held-out 73 (Python) | 35 / 34 / 4 | 37 / 31 / 5 |
| Photos, all 217 (browser) | 110 / 87 / 20 | 122 / 73 / 22 |
| Photos, held-out 73 (browser) | 36 / 32 / 5 | 39 / 27 / 7 |
| Synthetic tests | 35 / 35 | 36 / 36 (new hold-on test) |

In Python, the photos that changed are 8 mustard photos that were blocked by a stray "head":
- 7 are now correctly called mustard;
- 1 green wheat field in rows (c075) is now wrongly called mustard.

The wheat label on a moving close-up still drops after a second or two. The per-frame wheat evidence there is genuinely weak (1–2 ears detected), and the hold-on rule doesn't hide that.

Results files: `test-images-batch2_results_python_v0.5.csv` (batch 1 v0.5 results were replaced by v0.6).

### v0.6 (9 Dec 2026): sunflowers and other yellow look-alikes are no longer mustard

**Problem.** Mustard was recognised mainly by vivid yellow blobs, so 3 of 5 sunflower photos were called mustard.

**Fix.** A frame is now *Likely mustard* only if it passes 8 identity checks; any failed check caps the mustard score
at 0.35, so it can neither vote nor block another crop. Sunflower was added as a third "crop" (dark seed discs ringed
by yellow rays), so sunflower fields say **Likely sunflower**. The formulas, thresholds and limits are in
[`MUSTARD_CHECKS.md`](MUSTARD_CHECKS.md).

| Test (Python) | v0.5 | v0.6 |
|---|---|---|
| All 217 photos (correct / Uncertain / wrong) | 112 / 84 / 21 | 114 / 85 / 18 |
| 73 held-out photos | 37 / 31 / 5 | 38 / 31 / 4 |
| Sunflower photos called mustard | 3 of 5 | 0 of 5 |
| Synthetic tests | 36 / 36 | 44 / 44 |

Python and JS are identical on 105 synthetic frames and all 217 photos. One mustard photo at sunset and one with a
few flowers became Uncertain (warm light and a disc false alarm). There are only 5 real sunflower photos and no
marigold, niger, safflower or fenugreek photos, so most look-alike checks are proven only on synthetic frames.
### v0.6.1 (9 Dec 2026): a mustard stem is no longer a wheat ear

**Problem (found on the phone live test).** A long mustard stem carries pods at regular intervals, which look like
the repeating spikelets of a wheat ear. One such "head" scored wheat 0.70. With mustard also above 0.60 the frame was
"mixed", so the live label stayed Uncertain. The same thing blocked 13 mustard test photos.

**Fix.** If the wheat evidence is a **single head** and the view has **8 or more mustard flower clusters**
(`wheat.loneHeadMaxFlowers`), that head scores at most 0.35. The reason shown is "likely a mustard stem with pods,
not a wheat ear". Two or more heads among flowers still count as a mixed scene.

| Test (Python) | v0.6 | v0.6.1 |
|---|---|---|
| All 217 photos (correct / Uncertain / wrong) | 114 / 85 / 18 | **120 / 79 / 18** |
| 73 held-out photos | 38 / 31 / 4 | 40 / 29 / 4 |
| Synthetic tests | 44 / 44 | 45 / 45 |

Cost: a real mixed field with one wheat ear among many mustard flowers now shows mustard instead of Uncertain.
Results files: `test-images_results_python_v0.6.csv`, `test-images-batch2_results_python_v0.6.csv` (v0.6.1 numbers).

### v0.7 (11 Dec 2026): the real mustard field video

**Problem.** The first real field test (early-bloom mustard, filmed through a fence, then over the plants) showed
Uncertain almost all the time. The rules never voted mustard, and voted wheat on 6 of 50 frames. Causes:
1. each flower was only 2–4 px across, too small for the cluster and carpet rules;
2. fence wires and leaf stems passed the wheat-head test;
3. the rules had no working leaf-shape cue.

**Fix** (formulas in [`MUSTARD_CHECKS.md`](MUSTARD_CHECKS.md#v07-11-dec-2026-early-bloom-from-a-real-field-broad-leaves-flower-colour)):
- a **parallel index** (do the edges point one way, as in grass, or every way, as in broad leaves?);
- a **broad-leaf veto**: no wheat ears in a broad-leaf canopy;
- a new **early-bloom stage**: many tiny lemon-yellow flowers spread over broad leaves;
- check **4b**: the median hue of the vivid yellow must be lemon (≥ 49°), not golden or orange.

| Test (Python) | v0.6.1 | v0.7 |
|---|---|---|
| Field video, 50 frames: correct / Uncertain / wrong | 0 / 44 / 6 | **42 / 7 / 1** |
| Field video replayed like the live app (5 frames/s) | never mustard | **mustard 86 % of the time, wheat never** |
| Original 217 photos | 120 / 79 / 18 | **127 / 76 / 14** |
| 320 new Commons photos (154 mustard of every type, 166 look-alikes) | 175 / 68 / 77 | **200 / 69 / 51** |
| Look-alikes called mustard (of 217) | 78 | 54 |
| Synthetic tests | 45 / 45 | 53 / 53 |
| Python = JS | – | identical on 130 synthetic frames and 587 photos / video frames |

Still weak: buttercup, niger and sow thistle are often called mustard; mustard pods can look like wheat ears; leafy
mustard with no flowers is Uncertain. Results files: `test-images_results_python_v0.7.csv`,
`test-images-batch2_results_python_v0.7.csv`, `verify-samples/*/baseline_results_v0.7.csv`.

### v0.8 (12 Dec 2026): wheat of every stage, and the cereals that look like it

159 new Commons photos (62 wheat of every stage and type, 97 look-alikes: barley, oats, wild oat, rye, triticale,
*gulli danda* (phalaris), darnel, paddy, sorghum, stubble) in `verify-samples/new-commons-wheat-2026-12-12/`.
Formulas in [`WHEAT_CHECKS.md`](WHEAT_CHECKS.md):
- **W1 stubble check**: golden straw lying flat (vertical index ≤ 0.40) is a harvested field, not a crop;
- **W2 green cereal stage** (the old "green, before heading" stage, now on): upright, parallel green blades;
- **W3** a ripe field also passes with sparser heads if the stalks stand upright;
- **grass check on mustard clusters**: dull yellow clusters (saturation < 0.70) in a grass canopy are wheat ears.

| Test (Python) | v0.7 | v0.8 |
|---|---|---|
| Wheat, 142 photos: correct / Uncertain / wrong | 44 / 91 / 7 | **56 / 82 / 4** |
| Wheat called mustard | 7 | **4** |
| Stubble / harvested fields: wrong answers (of 28) | 12 | **7** |
| Barley, rye, oats, wild oat: wrong answers (of 65) | 18 | 25 |
| Mustard, 240 photos | 134 / 99 / 7 | 134 / 98 / 8 |
| Field video, 50 frames | 42 / 7 / 1 | 42 / 7 / 1 |
| Held out from tuning: wheat / mustard / look-alikes wrong | 6 of 19 / 42 of 73 / 30 of 95 | 5 of 19 / 42 of 73 / 30 of 95 |
| Synthetic tests | 53 / 53 | 58 / 58 |
| Python = JS | – | identical on 140 synthetic frames and 746 photos / video frames |

The gains come from the tuning photos; on the held-out third v0.8 is neither better nor worse. Wheat-like cereals
(barley, rye, oats) cannot be separated from wheat by these rules, and the reason text says so. Results files:
`test-images_results_python_v0.8.csv`, `test-images-batch2_results_python_v0.8.csv`,
`verify-samples/*/baseline_results_v0.8.csv`.

### v0.9 (14 Dec 2026): fixes from a live-camera test

You pointed the live page at photos on a laptop screen, and it said Uncertain on four of them.

- **Faster live answer.** A label now also shows after **3 frames in a row, each scoring ≥ 0.85**. It still shows
  after 4 of 5 frames, as before. Both live mustard photos had three confident frames and stayed "Checking… (3/4)".
  On the field video the result is unchanged (40 of 50 steps say mustard, none say wheat).
- **Yellow-green wheat ears** (heading wheat in sun) were read as "a large yellow area, too flat for flowers". The new
  wheat stage *heading – yellow-green ears* accepts an upright, parallel canopy with grain-head texture when its
  yellow is dull. The same canopy now caps the "flat yellow" mustard score at 0.35, so the two no longer block each
  other. Switch it off with `{field: {wheatHeading: {enabled: false}}}`.
- **One mustard flower head filling the live box** gets a clearer message instead of a wrong answer:
  "Only 3 yellow flower clusters – step back so several flower heads fit in the box". Accepting a single cluster was
  tested. It would turn 10 Uncertain mustard close-ups into correct answers, but it would also call 5–12 calendula,
  niger, sow thistle and marigold photos mustard. With colour alone, one flower head of these plants looks the
  same, so this was not done.

| Test (Python, field region) | v0.8 | v0.9 |
|---|---|---|
| Wheat (all sets): correct | 68 of 200 | **72** |
| Barley / oats / triticale called wheat (field + live box) | – | +9 (they cannot be separated from wheat) |
| Mustard (all sets) | 159 / 134 / 13 | 159 / 134 / 13 (unchanged) |
| Field video, 50 frames | 42 / 7 / 1 | 42 / 7 / 1 |
| Synthetic tests | 58 / 58 | 60 / 60 |
| Python = JS | identical | identical on 140 synthetic frames and all 870 photos / video frames |

Results files: `*_results_python_v0.9.csv`, `verify-samples/*/baseline_results_v0.9.csv`.

### v1.0 (16 Dec 2026): open-field fixes

The live page worked badly in open fields. The causes, measured on 949 photos (all earlier sets plus 79 new open-field
photos) in normal light and in simulated fog, dim light, faded colour, warm and cool light:

1. **The live box saw too little.** Pointed at a field from its edge, the 60 % box often held a few plants, some sky or
   a blur. The live view now also analyses **the field below the horizon of the whole frame**
   (`CropRules.combineViews`). One crop from either view counts; different crops from the two views give Uncertain.
2. **Close-ups were rejected as "Blurred"** (88 of 306 mustard and 46 of 200 wheat photos in the live box), because a
   soft background pulls down the whole-frame sharpness. A frame now also passes when its 4 sharpest tiles of a 4 × 4
   grid are sharp. Blurred frames are still rejected (Gaussian blur: 0 of 852 pass).
3. **Fog, haze, dim light and faded colours** made mustard petals fail the colour thresholds (mustard in fog: 11 %
   correct). An Uncertain frame that shows haze, dimness or faded colour is analysed once more after removing the
   haze, stretching to the white point and restoring saturation. Normal frames are never re-coloured.
4. **Green fields before flowering / heading** say why they are Uncertain: young wheat and mustard before flowering
   cannot be told apart by these rules. A distant-green-wheat rule was tested and rejected: at any threshold that
   finds young wheat, 3–5 mustard seedling / pod photos are called wheat.

| Live view (box in v0.9, box + field in v1.0) | v0.9 correct | v1.0 correct | wrong crop v0.9 → v1.0 |
|---|---|---|---|
| Real mustard field video, 50 steps through the stabiliser | 22 | **40** | 0 → 0 |
| Mustard photos, earlier sets (306) | 98 | **178** | 21 → 25 |
| Wheat photos, earlier sets (200) | 74 | **100** | 4 → 11 |
| **New open-field mustard (47)** | 18 | **31** | 1 → 1 |
| **New open-field wheat (32)** | 9 | 10 | 2 → 2 |
| Look-alikes (barley, rye, sunflower, buttercup … 314): wrongly called a crop | 99 | 137 | |

| Field region, simulated conditions | Mustard v0.9 → v1.0 | Wheat v0.9 → v1.0 | Look-alikes called a crop |
|---|---|---|---|
| Normal light | 159 → 166 | 72 → 80 | 91 → 100 |
| Fog / haze | **34 → 178** | 66 → 85 | 64 → 136 |
| Dim light | **94 → 170** | 44 → 63 | 57 → 116 |
| Faded colours | 39 → 77 | 86 → 97 | 86 → 109 |
| New open-field mustard in fog | 5 → 33 of 47 | | |

The trade-off: corrected frames in bad light bring the look-alikes back to roughly their normal-light error, because
barley, rye, buttercup and sunflower fields look like wheat or mustard to these rules in any light. Most remaining
wrong answers on real wheat and mustard are old ones: **green or dry mustard pods called wheat** (15 photos in the live
box) and **young wheat on bare sandy soil called mustard** (soil between rows passes as yellow flowers). Switch the
second look off with `{colourFix: {enabled: false}}`.

Tested and rejected: lowering the flower-carpet saturation bar (0.76 → 0.66) gains 11 mustard but calls 5 more wheat
photos mustard; a leaf-colour limit for mustard (look-alikes have deeper green leaves) loses more mustard than it saves;
a stricter bar for field-only live decisions removes 1–3 wrong answers and loses 25–30 right ones.

Checks (v1.1): synthetic tests 60 / 60; Python = JS on 140 synthetic frames and 409 photos (stages, open field,
mustard, wheat sets). v1.0: 124 stage photos and 240 fogged / dim / faded /
warm photos (47 of them decided after colour correction). Results files: `*_results_python_v1.0.csv`,
`verify-samples/*/baseline_results_v1.0.csv`. New photos: `verify-samples/new-commons-open-field-2026-12-16/` (32 wheat
field photos and 37 mustard field photos with credits, matched to their source by file hash).

### v1.1 (16 Dec 2026): fewer wrong crops

Each wrong answer on a real wheat or mustard photo was listed and grouped, and each group was given a formula and
tested on all 949 photos in 7 lighting conditions. Kept:

- **Pod check:** mustard pods and stems read as "grain heads" when there are only a few long shapes and almost no
  ear texture in the frame (head density < 1.4 per 10k px). Real wheat close-ups never fell below that (0 of 173).
- **Straw check:** ripe golden wheat was called sunflower because shadows between the ears look like dark discs.
  Sunflower needs green leaves, so discs in a straw-coloured frame without green are no longer sunflower.

| v1.0 → v1.1, wrong crop answers | v1.0 | v1.1 | correct v1.0 → v1.1 |
|---|---|---|---|
| Wheat photos (200), live view | 11 | **8** | 100 → 101 |
| Wheat photos (200), centre box | 6 | **2** | 78 → 78 |
| Mustard photos (306), field, normal / warm light | 14 / 42 | **12 / 38** | 166 / 100 → same |
| Mustard photos (306), live view | 25 | 24 | 178 → 178 |
| Real field video, 50 frames (whole) | 1 | **0** | 43 → 44 |
| Open-field wheat (32), live view | 2 | 2 | 10 → 11 |
| Look-alikes (314), field, 6 light conditions | 676 | **671** | |

Small cost: in simulated dim / cool light 1 wheat photo of 200 drops from correct to Uncertain.

Tested and rejected in v1.1: flat / dim "flower clusters" as soil (young wheat on sandy or cracked soil is called
mustard): at every threshold it loses 3–5 mustard photos for each wheat photo it fixes, so it stays a known limitation.

### v1.2 (23 Dec 2026): green mustard pods are no longer wheat ears

**Problem.** Green pods repeat along a stem like spikelets, so the grain-head rule read them as wheat ears.

**Fix.** Pods are thin strands that cross at many angles, while wheat ears and blades mostly share one direction. The new
**strand alignment** measures this (formula in [`WHEAT_CHECKS.md`](WHEAT_CHECKS.md)). Below 0.55, with green around the
yellow, the grain-head score is capped at 0.45: too low to say wheat, but still high enough to block a mustard vote in the
same view, because "not ears" is no evidence for mustard. Most of these photos become Uncertain.

| Live view, v1.1 → v1.2 | correct | called wheat (wheat photos: called mustard) |
|---|---|---|
| Mustard with pods (26 photos) | 3 → 4 | **13 → 8** |
| All mustard (393 photos and video frames) | 245 → 248 | **24 → 15** |
| Wheat (232) | 112 → 109 | 9 → 9 |
| Look-alikes (314), any wrong crop | | 137 → 133 |
| Pods in fog, dim, warm, tilted and sideways views (5 × 26) | 15 → 18 | **56 → 35** |
| Wheat in the same five views (5 × 232) | 499 → 472 | 40 → 41 |

**Fresh field photos, never used for tuning** (138 photos, `verify-samples/new-commons-fields-2026-12-23/`), live view:

| Crop and stage | Photos | Correct | Uncertain | Wrong crop |
|---|---|---|---|---|
| Wheat, newly grown | 7 | 0 | 6 | 1 |
| Wheat, half grown | 11 | 7 | 3 | 1 |
| Wheat, green ears | 26 | 17 | 7 | 2 |
| Wheat, fully grown (ripe) | 32 | 27 | 5 | 0 |
| **Wheat, all** | **76** | **51 (67 %)** | 21 | 4 |
| Mustard, newly grown | 1 | 0 | 1 | 0 |
| Mustard, half grown (leafy) | 10 | 2 | 8 | 0 |
| Mustard, full bloom | 34 | 28 | 5 | 1 |
| Mustard, green pods | 7 | 1 | 4 | 2 |
| Mustard, dry pods | 10 | 0 | 7 | 3 |
| **Mustard, all** | **62** | **31 (50 %)** | 25 | 6 |

On these photos v1.2 is **no better overall than v1.1** (10 wrong answers each): one green-pod photo is no longer wheat,
but one wheat field with green ears is now mustard, because the guide box no longer votes wheat against the field view.

**Limits.** The threshold was chosen on the older photos, and the fresh photos show a much smaller gain. **Dry brown pods are not
fixed**: all 5 dry-pod photos called wheat before still are. There are too few of them, and no measurement separated them
from ripe wheat without losing wheat. More dry-pod photos are needed. Also tested and rejected: needing blade texture for
the green cereal stage. It fixed one posed pod photo but broke the synthetic green wheat frames.

Checks: synthetic tests 62 / 62, field check 66 / 66, Python = JS on 145 synthetic frames and all 1,077 photos and video
frames, one-file Android build = `crop_rules.py` on 141 photos.

## Not verified yet

- **Survey-style photos.** v0.3 was tuned on 65 web photos and checked on 29 others. Real DCS photos are needed.
- **Every growth stage on real photos.** The three stages marked "off" have no real data behind
  them at all. The "on" stages have thresholds chosen on synthetic frames only.

- **Real crop recognition.** No real wheat or mustard images or clips were available. `test-images/` and
  `test-videos/` contain only READMEs. Every threshold needs tuning on real footage, especially
  the spikelet-period range, the yellow hue/saturation band, and the ripe-wheat false-mustard risk.
- **Live webcam.** The in-app test browser blocks cameras, so *Start camera* was not run against a
  real camera. The code path is standard `getUserMedia`. Run it yourself in Chrome as above.
- **Company integration.** No company repository was in this workspace. The camera entry point,
  the photo-in-photo and centroid plot-check interfaces, and Python/Android dependency limits are
  still unknown, as is whether the insurance flow needs one saved evidence photo alongside live mode.
- **Android / Pydroid.** Not run. Options, in order of effort:
  1. Phone Chrome. It needs HTTPS (or `localhost`) for the camera. On an Android Studio emulator, run
     `adb reverse tcp:8765 tcp:8765` and open `http://localhost:8765/web/index.html` in the
     emulator's Chrome, with the emulator camera set to *Webcam0*.
  2. A native app with CameraX `ImageAnalysis`. Convert the YUV frame to RGBA, crop the guide box and call the
     same rules, either in a WebView or by porting `crop_rules.js` (about 400 lines of plain array maths) to Kotlin.
  3. Pydroid. Live camera access and library support there are unverified. A NumPy port of the same
     rules would be straightforward, but the camera loop is the open question.
- Processing speed and camera behaviour on a **physical survey phone**.
