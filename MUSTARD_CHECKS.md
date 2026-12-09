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

## Limits – be honest about these

- **Very little real look-alike data.** We have only 5 sunflower photos, and none of marigold, niger, safflower,
  fenugreek or pulses. The disc thresholds sit close to the data: the closest sunflower has 4 discs and the closest
  mustard has 3. Checks 2, 3 and 7 are proven only on synthetic frames. The field photos and a look-alike set are
  needed to confirm the thresholds; keep one third of them aside.
- **Rapeseed and toria are not separable** from mustard by image (same family). They will be called mustard, which
  matches the usual "rapeseed-mustard" crop group.
- **Still wrong:** 4 green-wheat photos are still called mustard (yellow-green ears; not a yellow look-alike
  problem). Barley, oats, rye and stubble are still called wheat. Leafy mustard is still sometimes called wheat.
- Far-away sunflower fields, where discs are under about 2 px, can't be detected (`sunflower_b161`; still
  Uncertain, not mustard).
