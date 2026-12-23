# Where the detector fails – vulnerability report (rules v0.8.0-provisional, 14 Dec 2026)

This report has two parts:

- **How v0.8 scores each part and stage** of wheat and mustard, on 382 labelled photos and video frames.
- **A stress test.** Every photo v0.8 gets right (56 wheat, 176 mustard) is altered the way field conditions alter
  it (light, angle, focus, compression, framing) and checked again. In a perfect system nothing would change.

No rule was tuned on these tests. "Uncertain" is the safe failure. "Wrong" is the dangerous one.

## 1. Which parts of the plant we cannot detect

| Crop | Part / stage | Correct | What happens instead | Root cause |
|---|---|---|---|---|
| Wheat | **seedlings, young leaves** (1–2 months) | **3 of 30 (10 %)** | Uncertain | Young leaves spread out, so they are not parallel (18 photos: parallel index < 0.40). No ears yet. **Blind spot.** |
| Wheat | green leaves → stems (tillering, booting) | partly | Uncertain | the green-cereal stage needs upright blades (vertical index ≥ 0.60) |
| Wheat | green ears (heading) | 25 of 47 (53 %) | Uncertain; 2 called mustard | large or overlapping ears merge into one blob; ears against the sky are cut off by the horizon step |
| Wheat | ripe golden field | 28 of 65 (43 %) | Uncertain | the golden colour band (hue 25–52°, saturation 0.18–0.65) misses deep-gold evening wheat (saturation > 0.65, 8 photos), pale straw (saturation < 0.18) and orange-lit wheat (hue < 25°) |
| Wheat | wheat vs barley / rye / oats / triticale | – | called wheat 25 of 65 | same shape and colour at phone resolution; **cannot be separated** by these rules |
| Mustard | **leaves only** (rosette, before flowering) | **2 of 18 (11 %)** | Uncertain; 2 called wheat | no leaf rule is switched on. **Blind spot.** |
| Mustard | buds / first flowers | partly | Uncertain | too few open yellow flowers |
| Mustard | full bloom | 172 of 252 (68 %) | Uncertain | the main stage; misses are flowers too few, too sparse or blurred |
| Mustard | **green pods** | **2 of 16 (13 %)** | Uncertain; **4 called wheat** | pods along a stem repeat like wheat spikelets. **Blind spot, and a wrong-answer risk.** |
| Mustard | **dry pods (mature, before harvest)** | **0 of 4** | Uncertain; 1 called wheat | brown tangled stems; the dry-pod rule is switched off |

So the detector really works only for **flowering mustard** and **wheat with visible ears**. Before flowering or
heading, and after mustard's flowers fall, it mostly says Uncertain.

### 1b. Fresh stage-by-stage test (124 new photos, never seen by the rules)

`verify-samples/new-commons-stages-2026-12-14/`: new Wikimedia Commons photos, checked by eye, with no duplicates of
earlier sets. They are sorted by stage and type. v0.8 was run unchanged on the field region and on the live guide box.
Per-photo results are in `baseline_results_v0.8.csv`.

| Crop | Stage | Types | Photos | Correct (field) | Uncertain | Wrong | Correct (live box) |
|---|---|---|---|---|---|---|---|
| Wheat | 1 new seedling | bread wheat | 4 | 0 | 4 | 0 | 2 |
| Wheat | 2 half grown (tillering) | bread wheat | 17 | 1 | 15 | **1 → mustard** | 2 |
| Wheat | 3 before full (green ears) | bread 9, spelt 3, einkorn 4 | 16 | 4 | 12 | 0 | 6 |
| Wheat | 4 fully grown (ripe) | bread 9, spelt 7, einkorn 5 | 21 | 7 | 14 | 0 | 7 (**2 → sunflower**) |
| **Wheat** | **all** | | **58** | **12 (21 %)** | 45 | 1 | 17 (29 %) |
| Mustard | 1 new seedling | rapeseed 11, red mustard 1 | 12 | 3 | 7 | **2 → wheat** | 2 (1 → wheat) |
| Mustard | 2 half grown (leafy) | rapeseed | 3 | 0 | 3 | 0 | 0 (**1 → wheat**) |
| Mustard | 3 before full (buds) | rapeseed | 6 | 2 | 4 | 0 | 0 |
| Mustard | 4 fully grown (bloom) | rapeseed 25, Indian mustard 3, field mustard 2, mustard 3, wild 2, single plants 4 | 39 | 19 | 19 | **1 → sunflower** | 19 (1 → sunflower) |
| Mustard | 5 pods (green and dry) | rapeseed 4, Indian mustard 1, field mustard 1 | 6 | 1 | 3 | **2 → wheat** | 0 (**2 → wheat**) |
| **Mustard** | **all** | | **66** | **25 (38 %)** | 36 | 5 | 21 (32 %) |

Durum wheat: the Commons search returned pasta, flour and machinery only, so durum is **not tested**.

**Discrepancies found (new; not visible in the earlier sets):**

1. **Bare soil and dry straw count as "golden wheat" or as "orange flowers".** Mustard seedlings on pale soil or among
   straw were called wheat twice. Wheat seedlings on brown soil got "flowers are orange-yellow – marigold". The golden
   and petal colour masks do not exclude soil.
2. **Dry mustard pods are called wheat** (2 of 6 pod photos in the field region, 2 more in the live box). A golden,
   textured mass of pods passes the ripe-wheat test. This is the most serious wrong answer for the insurance check.
3. **Green wheat seen from a distance is not recognised.** 15 of 17 tillering fields and 8 of 9 bread-wheat green-ear
   fields are Uncertain ("elongated shapes, but no repeated grain structure"). The green-cereal rule needs blades that
   are visible as separate parallel lines. On a distant, even green field they blur into one smooth carpet.
4. **One yellow-green hazy wheat field was called mustard** (tillering, bread-15): the pale yellow-green haze passed
   the early-bloom flower test.
5. **Rapeseed in warm or low sun is rejected** as "golden / orange flowers – marigold / sunflower" (3 photos). One
   backlit sunset field was called sunflower: dark gaps between backlit flowers look like sunflower discs.
6. **Dense bloom carpets read as "too flat / pale for flowers"** (Indian mustard 2 of 3, buds 3 of 6). When flowers
   fill the frame there is no green between clusters, so the cluster test fails.
7. **Ripe wheat close-ups in the live box were called sunflower** (2): dark gaps between ears look like centre discs.
8. **Single plants and weedy roadside mustard** (6 photos) stay Uncertain: too few flower clusters.
9. **Ripe wheat in cut rows or bent by wind** fails the stubble check (2), as found before.

## 2. Stress test – field conditions (share of correct photos that stay correct)

| Condition | Wheat stays right | Mustard stays right | What breaks |
|---|---|---|---|
| Mirror image (control) | 96 % | 100 % | 2 wheat photos sit exactly on a threshold |
| Bright sun ×1.3 | 88 % | 89 % | fine |
| Zoom in (centre 50 %) | 89 % | **58 %** | close-up mustard is rejected as **"Blurred"** (soft background) |
| WhatsApp-like JPEG | 82 % | 87 % | mostly fine |
| Cool / overcast light | 77 % | **50 %** | fixed petal-yellow hue band |
| Tilted phone 20° | 70 % | 79 % | |
| Shade ×0.6 | 66 % | 73 % | |
| Vivid phone colours | 64 % | 86 % | 4 mustard photos called sunflower; others blocked by the tone or disc check |
| **Phone held sideways (90°)** | **50 %** | 90 % | upright stalks look "lying flat", so the **stubble check fires** on standing wheat (11 photos) |
| **Warm evening light** | **50 %** | **38 %** | the flower-tone check (4) blocks mustard; **9 mustard photos called sunflower, 5 called wheat** |
| **Dark (×0.4, dusk)** | 36 % | **3 %** | petal yellow goes below the brightness and saturation limits |
| **Low contrast / haze, fog** | 75 % | **15 %** | petals lose saturation |
| **Faded colours** (old phone, dust on the lens) | 86 % | **19 %** | petal saturation thresholds are absolute (≥ 0.50, ≥ 0.72) |
| **Out of focus** | 25 % | 22 % | rejected as "Blurred" (safe: the app says why) |
| **Low resolution / digital zoom** | 20 % | 14 % | rejected as "Blurred" (safe) |

Wrong answers stayed rare: at most 14 of 176 mustard photos (warm light: 9 sunflower, 5 wheat), and 1 wheat photo
called mustard under warm light or vivid colours. Mustard → wheat also happened 2–3 times under dusk, faded colours,
a tilted phone or zoom. The main
damage is that **mustard turns into Uncertain under poor light**: dusk, fog, haze, overcast sky or a faded camera.
In January fields in north India, fog is common in the morning.

## 3. Situations

| Situation | Result | Risk |
|---|---|---|
| **Live guide box** (centre 60 %) instead of the field region, on photos the field region gets right | wheat 45 of 56; **mustard 67 of 134**, 2 wheat, 2 sunflower | 38 close-ups rejected as "Blurred": the box holds flowers in front of a soft background |
| **Mixed view** (wheat photo with mustard pasted into part of it) | mustard 10 % of view: 14 of 40 wheat, 4 mustard, 22 Uncertain; mustard 50 %: 19 mustard, 3 wheat, 18 Uncertain | **There is no "mixed" answer.** A boundary photo (mustard border rows in wheat, intercropping) can be called one crop |
| Sky / horizon | close-ups of ears against the sky lose the ears at the horizon cut | Uncertain |

## 4. What this means for the survey and insurance check

1. **Timing.** Reliable only for mustard in **flower** (about Dec–Jan in north India) and wheat **with ears** (about
   Feb–Apr). A visit in Nov–Dec (seedlings, leaves) or after mustard's flowers fall will mostly give Uncertain.
2. **Light.** Photos at dawn or dusk, in fog or under thick cloud lose most mustard detections. The quality gate
   checks brightness and blur but **not colour cast**.
3. **Phone orientation.** The stubble check and the green-cereal stage assume the picture is upright. In live mode
   (Pydroid / OpenCV) a sideways camera frame turns standing wheat into "stubble". Photos with correct EXIF
   rotation are fine.
4. **Close-ups in the live box** are often rejected as "Blurred" because of the soft background.
5. **Wrong-answer risks** (rare, but these are the ones that matter): mustard pods → wheat; mustard in warm light
   → sunflower; barley, rye or oats → wheat; a mixed field → one crop.
6. Not a picture problem, but worth stating: the app cannot tell **whose** field is in the photo. That needs GPS,
   a time stamp and the plot boundary from the survey system.

## 5. Fixes in order of value (proposed; not done)

Done in v0.9 (14 Dec, after a live-camera test): faster live confirmation (3 confident frames in a row), a wheat
stage for dull yellow-green ears in an upright canopy, and a "step back" message when the live box holds only 1–3
flower clusters. See the v0.9 section of `README.md`.

Done in v1.0 (16 Dec, open-field fixes): #1 and #2 as a colour second look on hazy / dim / faded frames, #4 (sharpest
tiles), and the live view now also analyses the field below the horizon. A green field without flowers or ears now
says it cannot be confirmed (#6 is still open: no leaf-stage rule is safe enough). See the v1.0 section of
`README.md`. Still open: #3, #5, #6, #7, #8 (young wheat on sandy soil is still called mustard, 2 of 32 new
open-field wheat photos), #9 (pods → wheat, 15 photos in the live box), #10.

v1.1 (16 Dec): pods with almost no ear texture are no longer wheat (part of #9; green pods in a dense pod canopy are
still called wheat), and ripe golden wheat is no longer called sunflower when the frame has no green. Wheat wrong
answers in the live view 11 → 8 of 200. Soil between young wheat rows read as mustard flowers was tested again with
cluster texture and brightness: not separable without losing more mustard (#8 stays open).

v1.2 (23 Dec): green pods that cross at many angles are no longer wheat. Pod photos called wheat in the live view 13 → 8 of
26, at a cost of 3 correct wheat photos of 232. #9 stays open for **dry** pods (all 5 still called wheat).

| # | Fix | Expected effect |
|---|---|---|
| 1 | Colour normalisation before the rules (grey-world white balance, saturation scaled to the frame's 95th percentile) | recovers mustard in overcast, warm, faded and hazy light |
| 2 | Quality gate for colour cast and fog: say "light too warm / foggy – retake in daylight" instead of a silent Uncertain | turns silent misses into retake instructions |
| 3 | Make the stubble and green-cereal checks independent of orientation (use the dominant direction relative to the horizon line, or skip them when the frame is sideways) | removes the sideways-wheat → stubble error |
| 4 | Sharpness gate measured on the in-focus part only (top 50 % of local sharpness) | stops close-ups being called "Blurred" |
| 5 | A "mixed" answer when each half of the view votes for a different crop | stops border photos picking one crop |
| 6 | Leaf-stage rules (mustard rosette; wheat seedlings) and a pod rule, from field photos at those stages | covers the blind spots in section 1 |
| 7 | Widen the golden band for ripe wheat (saturation up to 0.80, hue from 20°), guarded by the stubble check | more ripe wheat in evening light |
| 8 | Soil mask: drop low-saturation brown pixels (and flat, untextured patches) from the golden and petal masks (§1b, discrepancy 1) | stops seedlings on soil being called wheat or marigold |
| 9 | Dry-pod veto on ripe wheat: thin, curved, criss-crossing strands with no ear-shaped blobs cap wheat (§1b, discrepancy 2) | stops dry mustard being called wheat |
| 10 | Sunflower disc check needs a round dark disc ringed by petals, not any dark gap (§1b, discrepancies 5 and 7) | stops backlit rapeseed and wheat ears being called sunflower |

Raw numbers: the stress-test results come from `stress.py` and `stress2.py` (working scripts, not in the
repository). They can be re-run on any later rule version.
