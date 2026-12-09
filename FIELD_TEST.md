# Field test – Tuesday

Goal: the first real test on Indian rabi-season wheat and mustard, with a phone, in real light.
Collect photos and short videos that can be labelled afterwards, and note what the live label did.

## Before you go

- [ ] Phone charged, plus a power bank. Free space for about 300 photos and 20 short videos.
- [ ] Ask the farmer's permission before photographing their field. Avoid faces; nothing here needs people in the shot.
- [ ] Optional live test: Pydroid 3 with numpy, pillow and opencv-python installed, and the `pydroid/` folder copied to the phone (see `pydroid/README.md`). Try `live_camera.py` once at home first.
- [ ] Note your phone model (camera colour and processing differ between phones).

## What to shoot (aim for at least 10 of each)

For every crop, take both a **close-up** (the subject fills the middle of the screen) and a **field view** (standing, looking across the field).

| Folder | What | Tips |
|---|---|---|
| `wheat/1_green_leaves` | green wheat before ears appear | close and wide |
| `wheat/2_heading_green_ears` | green ears | close-up: 2–5 ears filling the frame |
| `wheat/3_ripe_golden` | golden ripe wheat | close-up of ears + wide view |
| `mustard/1_leafy_no_flowers` | leafy mustard | close and wide |
| `mustard/2_flowering` | flowering mustard | flower clusters close + yellow field wide |
| `mustard/3_green_pods` | pods after flowering | close-up of pod branches |
| `hard-cases/` | barley, other yellow flowers, weeds, stubble, bare soil, sunflower | put the crop name in the file name, e.g. `barley_1.jpg` |

**Conditions:** take some of each crop in bright sun, some in shade or cloud, and early morning if possible.

**Bad shots on purpose (5–10):** blurred, pointing at the sky, a wall, standing too far away. The tool should say Uncertain or give a quality message.

**Videos (10–20 s each):** walk slowly or pan along the crop, for each crop and stage you can find. Also take one video that goes from wheat to mustard, if the fields are next to each other.

Don't edit or filter the photos. Keep the originals; don't send them through WhatsApp, which compresses them.

## Live label notes (if you run the live camera)

| # | Crop / stage (truth) | Close or wide | Light | Label shown | Steady or flickering? | Reason text shown |
|---|---|---|---|---|---|---|
| 1 | | | | | | |
| 2 | | | | | | |
| 3 | | | | | | |
| 4 | | | | | | |
| 5 | | | | | | |
| 6 | | | | | | |

Things to watch, from the desk tests:
- **Yellow look-alikes (v0.6):** if you pass sunflower, marigold, yellow weeds or any other yellow crop, take 5–10 photos of each and put them in `hard-cases/` with the plant in the file name (e.g. `sunflower_01.jpg`, `marigold_01.jpg`). These test the new mustard identity checks (`MUSTARD_CHECKS.md`); we have almost no real photos of them yet.
- Does "Likely mustard" flicker on and off? On test video it did before v0.5 (single leaves read as wheat heads); it should now be steady.
- Does wheat stay labelled while the camera moves?
- Is a sunflower or barley field ever given a crop label?

## Afterwards

1. Copy the photos into `field-test-<date>/` with the folders above.
2. Run:

```bash
cd pydroid && python check_photos.py ../field-test-<date>
```

3. Run the videos one by one:

```bash
cd pydroid && python live_camera.py ../field-test-<date>/videos/<clip>.mp4 --no-window
```

4. The results go into `crop_results.csv`. These photos are the first real evidence. Keep one third aside before using any of them to retune thresholds.
