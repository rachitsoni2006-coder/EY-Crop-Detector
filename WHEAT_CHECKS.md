# Wheat checks – the mathematical model (rules v0.8.0-provisional, 12 Dec 2026)

v0.8 does for wheat what v0.6 and v0.7 did for mustard. We collected wheat photos of every stage and the cereals and
weeds that look like wheat. We found why each one failed, wrote each fix as a formula, tuned it on two thirds of the
photos and checked it on the other third. All rules stay deterministic: no training, no models, no network.

Notation is the same as in [`MUSTARD_CHECKS.md`](MUSTARD_CHECKS.md). The frame is resampled to 224 px; H is hue in
degrees, S is saturation and V is value. GX and GY are the Sobel gradients, P is the plant mask, Π is the parallel
index (v0.7) and `clusterSat` is the mean saturation of the yellow flower clusters.

## What was wrong (v0.7 on 142 wheat photos and 97 new look-alikes)

| Problem | Example | Cause |
|---|---|---|
| Wheat called **mustard** (7 photos) | sunlit green-yellow ears in close-up | the ears form yellow "flower clusters", but they are dull and sit in a grass canopy |
| **Stubble** called wheat (12 of 28) | harvested fields, straw bales | golden colour and straw texture pass the ripe-field rule |
| Green wheat with ears **Uncertain** | upright green stems and ears | no stage for a green cereal canopy; the ear-shape rule misses large or overlapping ears |
| Ripe wheat **Uncertain** | golden field, heads a bit sparse | needed ≥ 10 heads per 10k px **and** coherence ≥ 0.40 |

## The vertical index

The plant pixels P already give the vertical index (a v0.3 measurement):

```
VI = Σ_P Jxx / Σ_P (Jxx + Jyy),   Jxx = boxMean₃(GX²),  Jyy = boxMean₃(GY²)
```

GX² is large on **vertical** edges, so VI near 1 means upright stalks and blades. VI near 0 means things lying flat
or rows running across the view. It is the same as `(1 + V) / 2`, where V = (ΣGX² − ΣGY²) / (ΣGX² + ΣGY²) is the
vertical dominance. All three v0.8 cues below use only VI, Π and existing colour shares. No new measurement was
needed.

| Group (golden cover ≥ 0.40) | VI 10 % | median | 90 % |
|---|---|---|---|
| Ripe wheat (54) | 0.38 | 0.54 | 0.69 |
| Stubble, straw, harvested (23) | 0.26 | 0.38 | 0.58 |

## W1. Stubble check (wheat identity check)

```
goldenCover ≥ 0.50  and  VI ≤ 0.40   →   wheat score capped at 0.35   (failedCheck "W1-stubble")
```

Reason shown: *"Golden straw lying flat or in cut rows (vertical index 0.37) – looks harvested (stubble), not a
standing crop"*. A standing wheat crop has upright stalks; cut straw lies flat or in rows across the view. This check
runs like the mustard identity checks: a failed check caps the score, so it cannot vote or block another crop.

## W2. Green cereal canopy (the wheat "vegetative" stage, now on)

```
greenCover ≥ 0.30  and  Π ≥ 0.40  and  VI ≥ 0.60  and  petalCover < 0.03   →   wheat 0.62
```

Upright (VI), parallel (Π) green blades and stems, with no flowers, mean a cereal before it ripens. Mustard never
passes: its parallel index is about 0.09, and leafy mustard tops out at 0.18. Young seedlings mostly fail too, because
their leaves spread out (median VI 0.46). In practice this stage fires from booting to green ears. Reason shown:
*"Upright, parallel green blades – green wheat-like cereal; barley / oats look alike"*.

## W3. Upright golden stalks (ripe field, second way in)

```
ripe field passes if  (headDensity ≥ 10 and coherence ≥ 0.40)          (v0.3)
                  or  (headDensity ≥ 6  and VI ≥ 0.55)                  (v0.8)
```

W3 is the mirror of W1. A golden field with some heads **and** upright stalks is a standing ripe crop, even if the
heads are sparse or the orientation is mixed.

## M-G. Grass check on mustard flower clusters

```
mustard flower-cluster stage capped at 0.35  if  Π ≥ 0.30  and  clusterSat < 0.70
```

Mustard petals are vivid (cluster saturation mostly ≥ 0.72) and grow among broad leaves (Π ≈ 0.09). Sunlit wheat or
barley ears are duller and stand in a grass canopy. On all 587 earlier photos and video frames this cap never removed
a correct mustard answer.

## Rejected ideas (measured, not used)

| Idea | Why not |
|---|---|
| Ear periodicity on each side of the ear separately (spikelets alternate left/right) | +8 wheat, but +18 wrong look-alikes |
| Same, requiring both sides to repeat at the same spacing | no gain |
| Analyse the whole photo instead of cutting at the horizon (ears against sky) | mustard lost 16 photos |
| Colour segmentation of ears against a plain background | more look-alikes than wheat gained |
| Hue of the yellow clusters to tell wheat ears from petals | overlaps completely with mustard (57–66°) |

## Results (Python; the browser gives identical results on the same pixels)

Correct / Uncertain / wrong. For look-alikes, "correct" means Uncertain (or the look-alike's own label).

| Set | v0.7 | v0.8 |
|---|---|---|
| Wheat, all 142 photos | 44 / 91 / 7 | **56 / 82 / 4** |
| – green leaves (30) | 3 / 25 / 2 | 3 / 25 / 2 |
| – heading, green ears (47) | 16 / 26 / 5 | **25 / 20 / 2** |
| – ripe golden (65) | 25 / 40 / 0 | **28 / 37 / 0** |
| Wheat called mustard | 7 | **4** |
| Stubble / harvested fields (28) | 16 / 0 / 12 | **21 / 0 / 7** |
| Barley (21) | 14 / 0 / 7 | 12 / 0 / 9 |
| Rye (24) | 16 / 0 / 8 | 14 / 0 / 10 |
| Oats (14), wild oat (6) | 17 / 0 / 3 | 14 / 0 / 6 |
| Triticale, phalaris, darnel, paddy, sorghum (unchanged) | | |
| Mustard, 240 photos | 134 / 99 / 7 | 134 / 98 / 8 (one green-pod photo now reads as wheat) |
| Field video, 50 frames | 42 / 7 / 1 | 42 / 7 / 1; live replay still mustard 86 %, wheat never |
| All look-alikes (314) | 86 wrong | 88 wrong |

**Held out from tuning** (one third of the Commons photos plus the second half of the video: 162 photos and 25 video frames): wheat 6 → 5 correct of
19, mustard unchanged (42 / 28 / 3 of 73), look-alikes unchanged (30 wrong of 95). So the gains above come from the
tuning photos. On the held-out third, v0.8 is no better and no worse. This is the honest number to quote. The
held-out wheat set is small (19 photos), and real field footage of wheat is what will decide.

## v1.2 (23 Dec 2026): crossing strands are pods, not ears

Split the view into 6 × 6 px cells. For each cell sum the gradient products `Jxx, Jyy, Jxy` and let
`d = (Jxx − Jyy, 2·Jxy)`. Keep cells with `Jxx + Jyy ≥ 0.02 · 36` (some edge) and `|d| > 0.60 · (Jxx + Jyy)` (one clear
direction). Then

`strand alignment = | mean of d / |d| |`   (1 = all strands parallel, near 0 = they cross at every angle)

If alignment < 0.55 and the green ring (green share around the yellow) ≥ 0.20, the grain-head score is capped at 0.45.
Results are in the v1.2 section of `README.md`.

## Limits – be honest about these

- **Wheat, barley, rye, triticale and oats look alike** in green and ripe fields. These rules cannot separate them
  from colour and texture at phone resolution, so "Likely wheat" means "a wheat-like cereal" and the reason says
  so. For the wheat vs mustard survey this is the right side of the line. If barley or oats are declared, send the
  case to review.
- **Young wheat** (seedlings, tillering) is mostly Uncertain: leaves spread out and the canopy is sparse.
- **Ear close-ups** of 3–5 large ears against the sky or a plain background are often Uncertain. Ears that overlap
  merge into one blob, and the horizon cut can remove the sky part of the photo.
- Mustard green pods can still look like wheat ears when they all hang in one direction (v1.2 catches crossing pods).
  Dry brown pods are still often called ripe wheat.
- No real wheat field video yet. A short phone clip of a green wheat field (January–February) is the most useful next
  test.
