# Mustard identity checks – the mathematical model (rules v0.6.0-provisional)

**The problem:** up to v0.5, mustard was mainly recognised by *yellow blobs that are vivid and stand out*. A sunflower
passes that test, so 3 of our 5 sunflower photos were called mustard.

**The principle in v0.6:** colour can only say *"something yellow is here"*. A frame is **Likely mustard** only if it
passes **every** identity check below. If any check fails, the mustard score is capped:

$$S'_{\text{mustard}} = \min(S_{\text{mustard}},\ 0.35) \quad \text{if any check fails}$$

0.35 is below the vote line (0.60) **and** below the rival line (0.40). A frame that fails a check can neither vote
mustard nor block another crop. The app shows the reason, for example "Yellow flowers with dark centre discs (26) –
sunflower-like, not mustard".

Everything is fixed arithmetic on the pixels: no training and no model. The code is in `identityMeasure` /
`mustardGate` (`web/crop_rules.js`) and `identity_measure` / `mustard_gate` (`pydroid/crop_rules.py`). The two give
identical numbers. All thresholds are in `DEFAULT_CONFIG.identity`.

## Notation

The frame is resampled to 224 px on its long side, with $n$ pixels. For every pixel $p$:

- hue $H(p)$ in degrees, saturation $S(p)$, value $V(p)$;
- luma $Y = 0.299R + 0.587G + 0.114B$;
- excess green $\text{ExG} = (2G - R - B)/(R + G + B)$;
- Sobel gradient magnitude $|\nabla Y|$.

$V_0 = \max(0.40,\ 0.60 \cdot V_{95})$ is the exposure-relative brightness floor, where $V_{95}$ is the 95th
percentile of $V$.

| Mask | Definition | Meaning |
|---|---|---|
| $P$ | $48° \le H \le 64°,\ S \ge 0.50,\ V \ge V_0$ | lemon-yellow petals (mustard colour) |
| $B$ | $15° \le H \le 70°,\ S \ge 0.45,\ V \ge V_0$ | any yellow-to-orange flower colour |
| $R$ | $35° \le H \le 66°,\ S \ge 0.65,\ V \ge 0.45$ | strongly yellow rays (for the disc test) |
| $D$ | $Y < 0.32,\ 8° \le H \le 50°,\ S \ge 0.35$ | dark **brown** (seed disc; shadows are grey or dark green) |
| $G$ | $\text{ExG} > 0.03,\ V > 0.08,\ 65° \le H \le 170°$ | green leaves and stems |

A *component* is an 8-connected blob of a mask. For a component $C$:

- area $A_C$ and centroid $c_C$;
- equivalent radius $r_C = \sqrt{A_C/\pi}$;
- elongation $e_C = \sqrt{\lambda_1/\lambda_2}$, from the eigenvalues of the pixel covariance (PCA);
- fill $f_C = A_C / (\text{bounding-box area})$.

## Check 1 – no dark centre disc (sunflower, niger)

For each component $d$ of $D$ that is round enough to be a seed disc ($A_d \ge 4$, $e_d \le 1.8$, $f_d \ge 0.5$,
$A_d \le 0.08n$), measure how much of a circle around it is yellow. Take the 16 unit directions
$u_j = (\cos\frac{2\pi j}{16}, \sin\frac{2\pi j}{16})$:

$$\rho_d(k) = \frac{1}{16}\sum_{j=0}^{15} \mathbf{1}_R\!\left(c_d + k\, r_d\, u_j\right)$$

$d$ counts as a sunflower disc when

$$\rho_d(1.7) \ge 0.75 \quad\text{(ringed by yellow rays)} \qquad\text{and}\qquad \rho_d(3.5) \le 0.85 \quad\text{(the flower ends)}$$

The second condition matters. In a dense mustard carpet, small dark gaps are also surrounded by yellow, but the
yellow carries on. A sunflower head stops at about twice the disc radius.

**Fails if** $N_{\text{disc}} \ge 3$.

A **sunflower score** comes from the same count:

$$S_{\text{sun}} = \begin{cases} 0.62 + 0.3\,\min\!\left(1, \frac{N_{\text{disc}} - 4}{12}\right) & N_{\text{disc}} \ge 4 \\ 0.35\, N_{\text{disc}}/4 & \text{otherwise} \end{cases}$$

So a sunflower field is labelled **Likely sunflower**, not just "Uncertain".

## Check 2 – flowers are small, not one big smooth head (sunflower close-up, marigold ball, yellow objects)

Take $U$, the largest component of $B$, and its edge texture
$\tau_U = |\{p \in U : |\nabla Y| > 0.25\}| / A_U$.

**Fails if** $A_U \ge 0.15n,\ e_U \le 1.5,\ f_U \ge 0.6$ and $\tau_U < 0.18$: one large, round, smooth yellow unit.
A mustard raceme can be large in a close-up, but it is made of many petals, so $\tau_U$ is high.

## Check 3 – petal count: 4 petals, not many rays (sunflower, daisy-like weeds, niger)

If the largest yellow unit is big and roundish ($A_U \ge 0.05n$, $e_U \le 1.6$), sample the luma on a circle of
radius $\rho = 0.8\, r_U$ around its centre, at $N = 64$ angles:
$y_j = Y(c_U + \rho\, u_j)$. Then take the angular Fourier power spectrum

$$P_k = \Big|\sum_{j=0}^{63} (y_j - \bar y)\, e^{-2\pi i jk/64}\Big|^2,\qquad k = 1 \dots 32$$

and read off the dominant angular order and its share of the power:

$$k^* = \arg\max_k P_k, \qquad \pi^* = P_{k^*} \Big/ \sum_k P_k$$

$k^*$ is the number of petals or rays (light–dark alternations around the circle). Mustard's cross-shaped flower
gives $k^* = 4$; sunflower and daisy-like heads give $k^* \approx 13$–$34$.

**Fails if** $6 \le k^* \le 24$ and $\pi^* \ge 0.25$.

At 224 px this only works on close-ups where one flower is at least about 5 % of the view. Single mustard flowers are
too small to resolve, so 4 petals are not *required*; many rays are a reason to *refuse*.

## Check 4 – colour tone: lemon-yellow, not orange, not pale (marigold, safflower; fenugreek, taramira)

Orange share of the yellow flower colour:

$$O = \frac{|B \cap \{H < 45°\}|}{|B|}$$

**Fails if** $O \ge 0.60$ (when $|B| \ge 0.005n$).

The *pale* side was already covered in v0.4. The flower clusters $\mathcal{K}$ must be vivid **or** stand out:

$$\overline{S}_{\mathcal{K}} \ge 0.72 \quad\text{or}\quad \overline{Y - \operatorname{boxmean}(Y)}_{\mathcal{K}} \ge 0.10$$

Tone is never used on its own to *accept* mustard, because lighting shifts hue. It is only used to refuse.

## Check 5 – even carpet in field views (yellow weed patches, scattered pulses)

Split the view into a $4 \times 4$ grid. With $c_{ij} = |P \cap \text{cell}_{ij}| / |\text{cell}_{ij}|$, the occupancy is

$$\Omega = \frac{1}{16}\sum_{i,j} \mathbf{1}[c_{ij} \ge 0.02]$$

The "yellow flower carpet" (field view) rule now needs $\Omega \ge 0.5$: yellow must be spread over at least half of
the field. A weed patch in one corner gives $\Omega \approx 0.25$.

## Check 6 – fine flower texture, not lines or grain heads (ripe wheat, barley, straw, stubble)

This check is unchanged from v0.4 and v0.5; it is listed for completeness.

- **Close-ups** need at least 4 separate flower clusters. Each cluster must have area $\le 6\%$, $e \le 3.5$,
  $f \ge 0.25$ and width $\ge 2.5$ px.
- **Field views** need petal edge texture
  $T = |\{p \in P : |\nabla Y| > 0.15\}| / |P| \ge 0.15$ and petal saturation $\ge 0.76$.
- Separately, the wheat rules look for elongated heads with periodic spikelets (autocorrelation) and parallel
  structure (structure-tensor coherence).

## Check 7 – plant context (tarpaulins, clothes, painted objects)

Grow the yellow mask by 3 px (three 3×3 dilations) and look at the ring this adds, $\Gamma = \text{dilate}^3(B) \setminus B$:

$$g = \frac{|\Gamma \cap G|}{|\Gamma|}$$

**Fails if** $g < 0.02$ **and** $T < 0.5$: there are no leaves or stems around the yellow, and it is flat inside.
Real close-ups of flowers filling the view can have $g \approx 0$, but their petals are textured.

## Check 8 – warm light (sunset, orange-tinted photos)

Among clearly coloured pixels ($S \ge 0.30$, $V \ge 0.25$), the share that is orange or red:

$$W = \frac{|\{H \le 40°\ \text{or}\ H \ge 340°\}|}{|\{S \ge 0.30,\ V \ge 0.25\}|}$$

**Fails if** $W \ge 0.50$. Under strong warm light, lemon and orange can't be told apart, so the honest answer is
"Uncertain". This affects mustard only; wheat is golden anyway.

## Order and output

Checks are evaluated in the order 1, 2, 3, 4, 8, 7, and only when the mustard score is above 0.35. The first failure
gives the reason and the field `failedCheck` (for example `"1-disc"`). Check 5 is applied inside the field-carpet
rule, and check 6 inside the flower rules.

Every measured value is added to `measurements`, and to `crop_results.csv` as `m_<name>`:

| Measurement | Check |
|---|---|
| `discs` | 1 |
| `bigHead` | 2 |
| `rayOrder`, `rayPower` | 3 |
| `orangeShare` | 4 |
| `carpetOccupancy` | 5 |
| `greenRing` | 7 |
| `warmShare` | 8 |
| `yellowBroad` | colour share used by check 4 |

These columns let field photos re-tune the thresholds.

## Results (Python; the browser gives identical numbers on the same pixels)

| Test | v0.5 | v0.6 |
|---|---|---|
| All 217 photos (correct / Uncertain / wrong) | 112 / 84 / 21 | **114 / 85 / 18** |
| 73 held-out photos | 37 / 31 / 5 | 38 / 31 / 4 |
| Sunflower photos called mustard | 3 of 5 | **0 of 5** (3 now "Likely sunflower") |
| Synthetic sunflower fields (20 seeds) | 20 × mustard | 20 × sunflower |
| Synthetic many-ray daisies (20 seeds) | 20 × mustard | 0 × mustard |
| Synthetic tests | 36/36 | 44/44 (8 new look-alike tests) |

**What changed on real photos:**

- `sunflower_b160`, `b162` and `b164` were mustard and are now **Likely sunflower** (65, 26 and 4 discs).
- `field_b029` (green wheat field) was Uncertain and is now **wheat**. A capped mustard score no longer blocks it.
- `field_juncea_sunset_c007` (mustard at sunset) was mustard and is now Uncertain: check 4, 64 % orange. This is
  intended; in that light it can't be told from marigold.
- `plant_b068` (a mustard photo with a few flowers) was mustard and is now Uncertain: check 1 found 3 dark spots
  ringed by yellow. This is a false alarm by the disc test.

## The other direction (v0.6.1): a mustard stem is not a wheat ear

A mustard stem carries pods at regular intervals, so its luma profile repeats like a wheat ear's spikelets: the
autocorrelation peak passes the spikelet test. So the wheat rule also needs an identity condition. With $N_h$ the
number of grain heads found and $N_{\text{cl}}$ the number of mustard flower clusters in the same view:

$$S'_{\text{wheat,close-up}} = \min(S_{\text{wheat}},\ 0.35) \quad \text{if } N_h = 1 \text{ and } N_{\text{cl}} \ge 8$$

One "head" among many flowers is far more likely a stem than a lone wheat ear. On the 217 photos this turned 6
mustard photos from Uncertain to correct, with no new errors (all 217: 120 / 79 / 18; held-out: 40 / 29 / 4).

## v0.7 (11 Dec 2026): early bloom from a real field, broad leaves, flower colour

The first real field video (a mustard field in early bloom, filmed through a chain-link fence and then over the
plants) was **never called mustard by v0.6.1, and was called wheat on 6 of 50 frames**. There were three causes, and
each got a formula.

### A. Parallel index: grass or broad leaves?

With $g_x, g_y$ the Sobel gradients over the plant pixels $P$:

$$\Pi = \frac{\left|\sum_{P} (g_x^2 - g_y^2) + i\,\sum_{P} 2 g_x g_y\right|}{\sum_{P} (g_x^2 + g_y^2)}$$

This is the length of the mean doubled-angle edge vector. It is 1 when every edge points the same way and 0 when
edges point every way. Wheat blades and ears run parallel; mustard leaves (and most other broad-leaf crops) are rounded
and point every way.

| Group (all 600 test photos) | median $\Pi$ | 10–90 % |
|---|---|---|
| Mustard, all stages and the field video | 0.09 | 0.03 – 0.27 |
| Wheat (green, heading, ripe) | 0.29 – 0.39 | 0.10 – 0.66 |
| Yellow look-alikes (sunflower, marigold, …) | 0.06 – 0.15 | – |

The old "broad leaf" measure (green pixels surviving two erosions) did **not** separate them: medians 0.82 for mustard
leaves and 0.75 for wheat leaves.

### B. Broad-leaf veto on wheat heads (fence wires, stems, pods)

$$S'_{\text{wheat,close-up}} = \min(S, 0.35) \quad \text{if } \Pi < 0.18 \text{ and golden cover} < 0.30$$

Grain heads only grow in a grass canopy. In a broad-leaf canopy, the elongated, periodic shapes are stems, pods or
fence wires. Ripe golden fields are exempt, because seen from a distance their texture also points every way. Not one
correct wheat answer was lost on the 80 wheat photos.

### C. Sparse flowers (early bloom, seen from 2–5 m)

A single mustard flower in the video is only 2–4 px across, so the cluster rule (≥ 5 px blobs) and the carpet rule
(≥ 12 % yellow) never fire. Also, compressed video turns sunlit leaves yellow-green, so the old petal mask covered
leaves, not flowers. A **speck** is a component of

$$K = (38° \le H \le 62°) \wedge (S \ge 0.40) \wedge (Y - \bar Y_{7\times 7} \ge 0.04), \qquad \text{area} \le 40\ \text{px}$$

that is, a small yellow dot clearly brighter than its 7 × 7 neighbourhood. The "early bloom" stage scores
$0.62 + 0.15\cdot\text{soft}(D - 25, 50)$ only if **all** of these hold:

| Quantity | Condition | Why |
|---|---|---|
| speck density $D$ (per 10 000 px) | ≥ 25 | many flowers |
| spread (share of 4 × 4 cells with a speck) | ≥ 0.70 | a field, not a patch |
| mean speck hue | 53.5° – 58° | lemon yellow; golden / orange flowers are below 52° |
| parallel index $\Pi$ | ≤ 0.15 | broad leaves, not grass with yellow weeds |
| big yellow blobs (> 40 px) | ≤ 2 % of the view | otherwise it is a close-up or a carpet – the other rules apply |
| plant cover | ≥ 0.50 | the view is crop, not sky / fence |

### D. Check 4b: median hue of the vivid yellow

$$h_{50} = \operatorname{median}\{H : 15° \le H \le 70°,\ S \ge 0.65,\ V \ge V_{\text{petal}}\}$$

If at least 0.5 % of the view is vivid yellow and $h_{50} < 49°$, mustard is capped (check "4-tone"). Mustard is lemon
yellow (median 58°); marigold (42°), safflower (45°), sunflower (50°) and niger (51°) are golden. Only **vivid**
pixels count, so sandy soil and straw (less saturated) do not pull the hue down. The old orange-share check needed
60 % of the yellow to be below 45°, so it hardly ever fired.

### Results

| Set | v0.6.1 correct / Uncertain / wrong | v0.7 |
|---|---|---|
| Field video, 50 frames (box crops, every second) | 0 / 44 / 6 | **42 / 7 / 1** |
| Field video replayed like the live app (5 frames/s, 4-of-5 vote) | 0 % of the time mustard | **86 % mustard, 0 % wheat** (Uncertain at the fence + sky start and on leaves with no flowers) |
| Mustard photos, 240 (all types and stages) | 126 / 101 / 13 | **134 / 99 / 7** |
| Wheat photos, 80 | 30 / 46 / 4 | 30 / 46 / 4 (unchanged) |
| Yellow look-alikes and other crops, 217 | 139 / – / 78 | **163 / – / 54** |
| Held out from tuning (1/3 of the new photos + 2nd half of the video): look-alikes wrong | 22 of 55 | 17 of 55 |
| Held out: mustard + video correct | 19 of 73 | 42 of 73 |

Thresholds were tuned on two thirds of the new Commons photos and the first half of the video (28–52 s). The held-out
rows were not looked at while tuning.

## Limits – be honest about these

- **One real field video only.** The early-bloom rule was built from one video (one field, one phone, one day). Its
  thresholds have a small margin: the closest video frame has $\Pi$ = 0.147 against a limit of 0.15. More fields,
  phones and light conditions are needed.
- **Look-alikes are still the main error:** 54 of 217 are still called mustard (v0.6.1: 78). The worst are buttercup
  (lemon-yellow, 9 of 12), niger (7 of 14), sow thistle (5 of 12) and sunflower (13 of 50, mostly fields seen from afar). Buttercup has the same colour and
  flower size as mustard; colour rules alone can't separate them.
- **Mustard pods look like wheat ears to these rules.** Detected pod "heads" have the same width (6–10 px), length and
  spikelet periodicity as wheat ears. 3 of 16 green-pod photos and 1 of 4 dry-pod photos are still called wheat.
- **Leafy mustard (no flowers) is Uncertain**, not mustard. The parallel index says "broad leaves, not wheat", but
  fenugreek, pulses and weeds have broad leaves too, so the rules do not vote mustard on leaves alone.
- **Rapeseed and toria are not separable** from mustard by image (same family). They will be called mustard, which
  matches the usual "rapeseed-mustard" crop group.
- **Still wrong:** 4 green-wheat photos are still called mustard (yellow-green ears; not a yellow look-alike
  problem). Barley, oats, rye and stubble are still called wheat. Leafy mustard is still sometimes called wheat.
- Far-away sunflower fields, where discs are under about 2 px, can't be detected (`sunflower_b161`; still
  Uncertain, not mustard).
