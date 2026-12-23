# Field check: three photos, declaration and crop calendar

Added on the page next to the live view. It does not change the crop rules (the simulated numbers below were measured with v1.1). It asks for better evidence
and says when there is not enough. Logic: `web/field_check.js`. Page code: `web/field_ui.js`.

Three kinds of evidence are kept apart. The visual result is finished first and never sees the declaration, date or
state. A test checks this.

## 1. Three photos of one field

| Photo | Analysed region |
|---|---|
| Wide field | field below the horizon |
| Plants, from 1–2 m | centre box + field (as in the live view) |
| Close-up | centre box |

- A camera photo is 5 frames, 150 ms apart. Crop c counts if `frames(c) > 5 / 2` and no frame shows another crop.
- Field result = crop c if `photos(c) >= 2` of 3 and no photo shows another crop. Otherwise Uncertain.
- An unusable photo (dark, blurred, glare) asks for a retake.

**Simulated effect.** We have no sets of three photos from the same field. Instead, photos of the same crop and stage
but from different fields were combined at random (200 draws per photo):

| | Correct | Uncertain | Wrong crop |
|---|---|---|---|
| Mustard, one live photo | 59 % | 34 % | 7.1 % |
| Mustard, three photos | 53 % | 44 % | **3.3 %** |
| Wheat, one live photo | 48 % | 47 % | 4.3 % |
| Wheat, three photos | 37 % | 63 % | **0.4 %** |
| Look-alikes, one live photo | | | 44 % |
| Look-alikes, three photos | | | **30 %** |

Fewer wrong answers, paid for with more Uncertain. Real gains will probably be smaller, because three photos of one
field tend to share the same error. This must be measured in real fields.

## 2. Comparison with the declaration

| Photos | Answer | Next step |
|---|---|---|
| Same crop | Photos support the declaration | none (review if it does not fit the date) |
| Another crop | Photos do not match | review by a person; not proof of fraud |
| Uncertain, and too early for flowers / ears | Not enough | visit again in the dates given |
| Uncertain otherwise | Not enough | retake, or review by a person |
| Declared crop has no rule (rice, saffron) | Cannot check | review by a person |

"Supports wheat" also carries a note that barley, rye and oats look like wheat to these rules.

## 3. Crop calendar

`visible date = sowing date + days to flowers / ears`. A farmer's sowing date replaces the sowing window below.

| | Sowing window (usual) | Flowers / ears, days after sowing | Maturity, days |
|---|---|---|---|
| Wheat, north-west plains | 1 Nov – 15 Dec (1–15 Nov) | 82.7 – 97.2 | 122 – 144 |
| Wheat, north-east plains | same | 67.8 – 80.1 | 107 – 123 |
| Wheat, central | same | 62.7 – 68.0 | 107 – 118 |
| Wheat, peninsula | same | 56.5 – 61.0 | 98.2 – 106 |
| Mustard, all states | 15 Sep – 30 Nov (10–25 Oct) | 46 – 60 | 89 – 129 |

For wheat the two numbers are the late-sown and timely-sown averages. "Too early" needs the date to be more than 10 days
before the earliest possible flowers / ears. If a state's official harvest starts earlier than this allows, the sowing
window is widened to `harvest start − days to maturity`.

Sources, read in the original:
- Wheat days, sowing windows: Mohan et al., *Journal of Cereal Research* 17(2), 117–123, Table 1 (national trials 2000–23):
  https://epubs.icar.org.in/index.php/JWR/article/view/141444
- Mustard days: Jat et al., *Indian Journal of Agricultural Sciences* 92(3), 339–343, 2022 (12 varieties, sown in the third
  week of October): https://epubs.icar.org.in/index.php/IJAgS/article/download/122682/46648/332859
- Mustard sowing: Choudhary et al., *Indian Farming* 74(09), 2024 (ICAR-DRMR):
  https://epubs.icar.org.in/index.php/IndFarm/article/download/153852/56578/436261
- Harvest months by state: Ministry of Agriculture, Appendix II:
  https://desagri.gov.in/wp-content/uploads/2021/04/Appendix2.pdf

**Limits.** Dates are per state, not per district. The wheat zone of each state (and the split of Uttar Pradesh and
Rajasthan) comes from a search summary of the Vikaspedia wheat page and was not checked in the original. Mustard days come
from one region and are used for all states; toria, yellow sarson and gobhi sarson differ. Hill states are left out. An
agronomist should check the table before real use.

Tests: `node tests/run_field_check.js`
