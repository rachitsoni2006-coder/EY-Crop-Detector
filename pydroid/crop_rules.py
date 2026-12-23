"""crop_rules.py - wheat vs mustard, deterministic rules (Python port of web/crop_rules.js).

Same rules, thresholds, rounding and reason strings as the browser version (RULES_VERSION below).
No training, no pretrained model, no network. Needs numpy; Pillow only for loading photos.
Optional speed-ups (used automatically if installed): opencv-python or scipy for connected components.

Use from your own Python code:
    import crop_rules as cr
    r = cr.analyze_photo("photo.jpg")            # same path as the photo dashboard (field below horizon)
    print(cr.display_label(r), r["reason"])
    r = cr.analyze_frame(rgb_uint8_array)        # any H x W x 3 RGB array, already cropped to the crop
"""
import copy
import math
import time
from decimal import Decimal, ROUND_HALF_UP

import numpy as np

RULES_VERSION = "1.2.0-provisional"

# --------------------------------------------------------------------------
# Configuration (all tunable) - identical to DEFAULT_CONFIG in crop_rules.js
# --------------------------------------------------------------------------
DEFAULT_CONFIG = {
    "analysisSize": 224,          # crop is resampled to this many px (longest side)
    "quality": {
        "minMeanLuma": 0.10, "maxMeanLuma": 0.90, "maxClipFrac": 0.30,
        "minContrast": 0.035, "minSharpness": 0.12, "minPlantFrac": 0.15,
        "minSharpTop": 0.15,      # v1.0: OR the sharpest quarter of the view is sharp (close-up in front of a soft background)
    },
    # v1.0 COLOUR SECOND LOOK: an Uncertain frame that shows fog / haze, dim light or faded colour is analysed once more after
    # removing the haze offset, stretching to the white point and restoring saturation. Normal frames are never re-coloured.
    "colourFix": {"enabled": True, "minHaze": 0.20, "maxWhite": 0.65, "maxSat95": 0.55, "minRange": 0.20,
                  "satTarget": 0.85, "maxSatGain": 1.6},
    "mustard": {
        "hueMin": 48, "hueMax": 64, "satMin": 0.50, "valMinAbs": 0.40, "valRel": 0.60,
        "minBlobArea": 5, "maxClusterFrac": 0.06, "maxElongation": 3.5, "minFill": 0.25,
        "minClusterWidth": 2.5, "bigBlobMinTexture": 0.18, "minClusters": 4, "fullYellowFrac": 0.03,
        "vividSat": 0.72, "vividLift": 0.10, "liftRadiusFrac": 0.03,   # v0.4: clusters must be vivid OR stand out
        "grassVeto": {"minParallel": 0.30, "maxClusterSat": 0.70, "cap": 0.35},   # v0.8: dull clusters among grass = ears
    },
    "wheat": {
        "localRadiusFrac": 0.06, "localDelta": 0.015, "minArea": 80, "minLength": 25,
        "maxAreaFrac": 0.12, "minElongation": 2.5, "maxElongation": 14, "minWidth": 4,
        "minRectFill": 0.45, "minPeriodicity": 0.25, "lagPerWidth": [0.3, 1.2],
        "minProfileStd": 0.012, "minHeads": 2, "singleHeadMinLength": 40,
        "loneHeadMaxFlowers": 8,      # v0.6.1: ONE head among >= 8 mustard flower clusters is a mustard stem with pods
        "singleHeadMaxScore": 0.35,   # v0.5: a lone short head can no longer block the other crop (was 0.5)
        # v0.7 BROAD-LEAF VETO: grain heads need a grass canopy (parallel blades). In a broad-leaf canopy
        # (parallelIndex < maxParallel) that is not a ripe golden field, "heads" are stems, pods or fence wires.
        "leafVeto": {"maxParallel": 0.18, "maxGolden": 0.30},
        # v1.1 SPARSE-HEAD VETO: a wheat close-up shows many ears; one or two elongated shapes in a frame with almost no
        # head texture (headDensity < minHeadDensity per 10k px) are pods, stems or a flower spike, not wheat ears. Ripe golden frames
        # (goldenCover >= leafVeto.maxGolden) are exempt, like the leaf veto.
        "sparseVeto": {"minHeadDensity": 1.4},
        # v1.2 CROSSING-STRAND VETO: green mustard pods are thin strands pointing every way; wheat ears and blades mostly share
        # one direction. Elongated shapes in a view with low strandAlignment and green plants around the yellow are pods or stems.
        "strandVeto": {"cell": 6, "minEnergy": 0.02, "minCellCoherence": 0.60, "maxAlignment": 0.55, "minGreenRing": 0.20,
                       "cap": 0.45},   # too low to say wheat, but still above decision.rivalMax: "not ears" is no evidence FOR mustard
        # v0.8 WHEAT IDENTITY CHECKS (WHEAT_CHECKS.md)
        "stubble": {"minGolden": 0.50, "maxVertical": 0.40},   # golden + edges mostly lying flat -> cut straw
    },
    "field": {
        "textureGrad": 0.15,
        "goldHue": [25, 52], "goldSat": [0.18, 0.65], "goldValMin": 0.30,
        "brownHue": [10, 45], "brownValMax": 0.30,
        "tensorRadius": 3,
        "smallHead": {"minArea": 8, "minLength": 6, "maxLength": 30, "minElongation": 2.2, "minWidth": 1.5, "localDelta": 0.06},
        "mustardFlowerField": {"minPetalCover": 0.12, "minPetalTexture": 0.15, "minPetalSat": 0.76},
        # v0.7 SPARSE FLOWERS (early bloom / seen from a distance): many tiny lemon-yellow specks spread over a broad-leaf canopy
        "mustardSparse": {"hue": [38, 62], "satMin": 0.40, "liftRadius": 3, "minLift": 0.04, "maxSpeckArea": 40, "grid": 4,
                          "minDensity": 25, "fullDensity": 75, "minSpread": 0.70, "speckHue": [53.5, 58.0],
                          "maxParallel": 0.15, "maxBigYellow": 0.02, "minPlantCover": 0.50},
        "wheatRipeField": {"minGoldenCover": 0.45, "maxPetalCover": 0.03, "minHeadDensity": 10, "minCoherence": 0.40,
                           "uprightMinHeads": 6, "uprightMinVertical": 0.55},   # v0.8: OR standing (upright) golden stalks with some heads
        # measured but switched off until real photos give thresholds
        # v0.8 GREEN CEREAL CANOPY: upright, parallel green blades (before the ears ripen)
        "wheatVegetative": {"enabled": True, "minGreenCover": 0.30, "minParallel": 0.40, "minVertical": 0.60, "maxPetalCover": 0.03},
        # v0.9 YELLOW-GREEN EARS: upright, parallel canopy whose yellow is DULL (failed the petal-vividness test) and that
        # has grain-head texture -> heading / ripening cereal. The same canopy caps the "flat yellow" mustard stage.
        "wheatHeading": {"enabled": True, "minPlantCover": 0.30, "minParallel": 0.40, "minVertical": 0.60, "minHeadDensity": 6, "maxPetalCover": 0.30,
                         "mustardCap": 0.35},
        "mustardVegetative": {"enabled": False, "minGreenCover": 0.5, "minBroadLeaf": 0.55, "maxCoherence": 0.30},
        "mustardMature": {"enabled": False, "minBrownCover": 0.35, "maxCoherence": 0.25, "maxGoldenCover": 0.35},
    },
    # v0.6 MUSTARD IDENTITY CHECKS (MUSTARD_CHECKS.md): a failed check caps the mustard score at identity.cap
    "identity": {
        "broadYellow": {"hue": [15, 70], "satMin": 0.45},
        "disc": {"lumaMax": 0.32, "hue": [8, 50], "satMin": 0.35,                 # 1: dark brown seed disc …
                 "ringHue": [35, 66], "ringSat": 0.65, "ringVal": 0.45,         # … ringed by yellow rays
                 "minArea": 4, "maxAreaFrac": 0.08, "maxElongation": 1.8, "minFill": 0.5,
                 "innerRadius": 1.7, "minInnerCover": 0.75, "outerRadius": 3.5, "maxOuterCover": 0.85, "maxDiscs": 2},
        "size": {"minAreaFrac": 0.15, "maxElongation": 1.5, "minFill": 0.6, "maxTexture": 0.18},          # 2
        "rays": {"minAreaFrac": 0.05, "maxElongation": 1.6, "radiusFrac": 0.8, "samples": 64,
                 "minOrder": 6, "maxOrder": 24, "minPower": 0.25},                                      # 3
        "tone": {"orangeHueMax": 45, "maxOrangeShare": 0.60, "minYellowFrac": 0.005,
                 "hueSatMin": 0.65, "minFlowerHue": 49, "minHueFrac": 0.005},   # 4b (v0.7): median hue of vivid yellow                   # 4
        "carpet": {"grid": 4, "cellMin": 0.02, "minOccupancy": 0.5},                                    # 5
        "context": {"radius": 3, "minGreenRing": 0.02, "texturedPetals": 0.5},                          # 7
        "warm": {"satMin": 0.30, "valMin": 0.25, "maxShare": 0.50},                                     # 8
        "cap": 0.35,
    },
    # v1.1 STRAW VETO: sunflower plants carry big green leaves; "discs" in a straw-coloured frame with almost no green
    # (goldenCover >= minGolden and greenCover < maxGreen) are shadows between ripe cereal ears.
    "sunflower": {"minDiscs": 4, "fullDiscs": 16, "strawVeto": {"minGolden": 0.15, "maxGreen": 0.08}},
    # v1.0 LEAF-STAGE HINTS (no vote): say WHY a green field without flowers or ears stays Uncertain
    "leafHint": {"minGreen": 0.50, "maxPetal": 0.03},
    "decision": {"accept": 0.60, "rivalMax": 0.40},
    "vote": {"window": 5, "need": 4, "keep": 3, "staleMs": 1500,   # keep (v0.5): a shown label survives one missed frame
             "fastFrames": 3, "fastScore": 0.85},                  # v0.9: 3 frames in a row, each scoring >= 0.85, also confirm
}


def merge_config(base, over=None):
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        out[k] = merge_config(base[k], v) if isinstance(v, dict) and isinstance(base.get(k), dict) else v
    return out


# --------------------------------------------------------------------------
# Small helpers that reproduce JavaScript number behaviour exactly
# --------------------------------------------------------------------------
def clamp01(x):
    return 0.0 if x < 0 else 1.0 if x > 1 else x


def soft(x, full):
    return clamp01(x / full if full > 0 else 0.0)


def js_round(x):
    """Math.round: halves go up."""
    return int(math.floor(x + 0.5))


def js_fixed(x, d):
    """Number(x.toFixed(d)): exact decimal value, ties away from zero."""
    return float(Decimal(float(x)).quantize(Decimal(1).scaleb(-d), rounding=ROUND_HALF_UP))


def js_fixed_str(x, d):
    return str(Decimal(float(x)).quantize(Decimal(1).scaleb(-d), rounding=ROUND_HALF_UP))


def f32(a):
    """Store as float32 (like Float32Array), keep computing in float64."""
    return np.asarray(a, dtype=np.float64).astype(np.float32).astype(np.float64)


# --------------------------------------------------------------------------
# Shared per-frame context
# --------------------------------------------------------------------------
def compute_context(img):
    a = np.asarray(img)
    if a.ndim != 3 or a.shape[2] < 3:
        raise ValueError("expected an H x W x 3 (RGB) or H x W x 4 (RGBA) uint8 array")
    h, w = a.shape[:2]
    n = w * h
    r = a[:, :, 0].astype(np.float64) / 255
    g = a[:, :, 1].astype(np.float64) / 255
    b = a[:, :, 2].astype(np.float64) / 255
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    df = mx - mn
    V = mx
    S = np.where(mx > 0, df / np.where(mx > 0, mx, 1), 0.0)
    sdf = np.where(df > 0, df, 1)
    hu = np.where(mx == r, 60 * (g - b) / sdf,
                  np.where(mx == g, 60 * (b - r) / sdf + 120, 60 * (r - g) / sdf + 240))
    hu = np.where(df > 0, hu, 0.0)
    hu = np.where(hu < 0, hu + 360, hu)
    y = 0.299 * r + 0.587 * g + 0.114 * b
    clip = int(np.count_nonzero((y < 0.03) | (y > 0.97)))
    exg = (2 * g - r - b) / (r + g + b + 1e-6)
    vh = np.bincount(np.minimum(255, np.floor(mx * 255).astype(np.int64)).ravel(), minlength=256)
    meanY = float(y.sum()) / n
    varY = max(0.0, float((y * y).sum()) / n - meanY * meanY)
    acc = np.cumsum(vh)
    hit = np.nonzero(acc >= 0.95 * n)[0]
    vP95 = hit[0] / 255 if len(hit) else 1.0

    H, S, V, Y, EXG = f32(hu), f32(S), f32(V), f32(y), f32(exg)

    # Sobel gradient and Laplacian on luma (interior pixels only)
    mag = np.zeros((h, w)); GX = np.zeros((h, w)); GY = np.zeros((h, w))
    lapVar = lapTop = 0.0
    if h > 2 and w > 2:
        c = Y[1:-1, 1:-1]
        tl, t_, tr = Y[:-2, :-2], Y[:-2, 1:-1], Y[:-2, 2:]
        l_, r_ = Y[1:-1, :-2], Y[1:-1, 2:]
        bl, b_, br = Y[2:, :-2], Y[2:, 1:-1], Y[2:, 2:]
        gx = (tr + 2 * r_ + br) - (tl + 2 * l_ + bl)
        gy = (bl + 2 * b_ + br) - (tl + 2 * t_ + tr)
        mag[1:-1, 1:-1] = np.sqrt(gx * gx + gy * gy)
        GX[1:-1, 1:-1] = gx; GY[1:-1, 1:-1] = gy
        L = 4 * c - l_ - r_ - t_ - b_
        lapN = L.size
        lapVar = float((L * L).sum()) / lapN - (float(L.sum()) / lapN) ** 2
        # v1.0: Laplacian variance in a 4 x 4 grid of tiles; the mean of the 4 sharpest tiles
        hh, ww, tv = h - 2, w - 2, []
        for gy in range(4):
            for gx in range(4):
                t = L[gy * hh // 4:(gy + 1) * hh // 4, gx * ww // 4:(gx + 1) * ww // 4]
                tn = t.size
                tv.append(float((t * t).sum()) / tn - (float(t.sum()) / tn) ** 2 if tn else 0.0)
        tv.sort(reverse=True)
        lapTop = (tv[0] + tv[1] + tv[2] + tv[3]) / 4
    mag, GX, GY = f32(mag), f32(GX), f32(GY)

    green = (EXG > 0.04) & (V > 0.08)
    yellowish = (H >= 20) & (H <= 75) & (S >= 0.18) & (V >= 0.2)
    plant = int(np.count_nonzero(green | yellowish))
    return {
        "w": w, "h": h, "n": n, "H": H, "S": S, "V": V, "Y": Y, "exg": EXG,
        "mag": mag, "GX": GX, "GY": GY, "vP95": vP95,
        "stats": {"meanLuma": meanY, "contrast": math.sqrt(varY), "clipFrac": clip / n,
                  "sharpness": lapVar / (varY + 1e-6),
                  "sharpTop": lapTop / (varY + 1e-6), "plantFrac": plant / n},
    }


# --------------------------------------------------------------------------
# Connected components (8-connected) + PCA shape of each blob
# --------------------------------------------------------------------------
def _label(mask):
    m = mask.astype(np.uint8)
    try:
        import cv2
        k, lab = cv2.connectedComponents(m, connectivity=8)
        return lab.astype(np.int64), k - 1
    except Exception:
        pass
    try:
        from scipy import ndimage
        lab, k = ndimage.label(m, structure=np.ones((3, 3), dtype=int))
        return lab.astype(np.int64), int(k)
    except Exception:
        pass
    # pure-Python fallback (slower, no extra packages)
    h, w = m.shape
    lab = np.zeros((h, w), dtype=np.int64)
    flat, out = m.ravel(), lab.ravel()
    k = 0
    for s in np.flatnonzero(flat):
        if out[s]:
            continue
        k += 1
        out[s] = k
        stack = [int(s)]
        while stack:
            i = stack.pop()
            y, x = divmod(i, w)
            for yy in (y - 1, y, y + 1):
                if yy < 0 or yy >= h:
                    continue
                base = yy * w
                for xx in (x - 1, x, x + 1):
                    if 0 <= xx < w:
                        j = base + xx
                        if flat[j] and not out[j]:
                            out[j] = k
                            stack.append(j)
    return lab, k


def components(mask, min_area):
    """Blobs of a boolean mask. Returns (blobs, labels); blob['id'] indexes labels."""
    lab, k = _label(mask)
    if k == 0:
        return [], lab
    h, w = mask.shape
    L = lab.ravel()
    sel = L > 0
    ids = L[sel]
    yy, xx = np.divmod(np.flatnonzero(sel), w)
    xx = xx.astype(np.float64); yy = yy.astype(np.float64)
    cnt = lambda wt=None: np.bincount(ids, weights=wt, minlength=k + 1)
    a, sx, sy = cnt(), cnt(xx), cnt(yy)
    sxx, syy, sxy = cnt(xx * xx), cnt(yy * yy), cnt(xx * yy)
    x0 = np.full(k + 1, w); x1 = np.full(k + 1, -1); y0 = np.full(k + 1, h); y1 = np.full(k + 1, -1)
    xi, yi = xx.astype(np.int64), yy.astype(np.int64)
    np.minimum.at(x0, ids, xi); np.maximum.at(x1, ids, xi)
    np.minimum.at(y0, ids, yi); np.maximum.at(y1, ids, yi)
    blobs = []
    for i in range(1, k + 1):
        ar = int(a[i])
        if ar < min_area:
            continue
        mx, my = sx[i] / ar, sy[i] / ar
        cxx, cyy, cxy = sxx[i] / ar - mx * mx, syy[i] / ar - my * my, sxy[i] / ar - mx * my
        tr = (cxx + cyy) / 2
        dt = math.sqrt(((cxx - cyy) / 2) ** 2 + cxy * cxy)
        l1, l2 = tr + dt, max(tr - dt, 1 / 12)
        length, width = math.sqrt(12 * l1), math.sqrt(12 * l2)
        blobs.append({
            "id": i, "area": ar, "cx": mx, "cy": my,
            "x0": int(x0[i]), "x1": int(x1[i]), "y0": int(y0[i]), "y1": int(y1[i]),
            "fill": ar / ((x1[i] - x0[i] + 1) * (y1[i] - y0[i] + 1)),
            "length": length, "width": width, "elongation": length / width,
            "angle": 0.5 * math.atan2(2 * cxy, cxx - cyy),
        })
    return blobs, lab


def box_mean(src, r):
    """Integral-image box filter, window clipped at the border."""
    h, w = src.shape
    I = np.zeros((h + 1, w + 1))
    I[1:, 1:] = np.cumsum(np.cumsum(src, axis=1), axis=0)
    xs, ys = np.arange(w), np.arange(h)
    xa, xb = np.maximum(0, xs - r), np.minimum(w, xs + r + 1)
    ya, yb = np.maximum(0, ys - r), np.minimum(h, ys + r + 1)
    s = I[yb][:, xb] - I[ya][:, xb] - I[yb][:, xa] + I[ya][:, xa]
    return f32(s / np.outer(yb - ya, xb - xa))


def morph(mask, erode):
    """3x3 erosion or dilation; outside the image counts as 0."""
    h, w = mask.shape
    p = np.zeros((h + 2, w + 2), dtype=bool)
    p[1:-1, 1:-1] = mask
    out = np.ones((h, w), dtype=bool) if erode else np.zeros((h, w), dtype=bool)
    for dy in range(3):
        for dx in range(3):
            win = p[dy:dy + h, dx:dx + w]
            out = (out & win) if erode else (out | win)
    return out


def axis_periodicity(ctx, b, mask):
    """Spikelet repetition along a blob's main axis (autocorrelation of the luma profile)."""
    Y, w, h = ctx["Y"], ctx["w"], ctx["h"]
    ux, uy = math.cos(b["angle"]), math.sin(b["angle"])
    vx, vy = -uy, ux
    half = 0.45 * b["length"]
    offs = (-0.25 * b["width"], 0.0, 0.25 * b["width"])
    prof = []
    t = -half
    while t <= half:
        s, c = 0.0, 0
        for o in offs:
            x = js_round(b["cx"] + t * ux + o * vx)
            y = js_round(b["cy"] + t * uy + o * vy)
            if x < 0 or y < 0 or x >= w or y >= h or not mask[y, x]:
                continue
            s += Y[y, x]; c += 1
        if c:
            prof.append(s / c)
        t += 1
    L = len(prof)
    if L < 12:
        return 0.0, 0.0, 0
    win = max(5, js_round(1.5 * b["width"])) | 1
    hw = win >> 1
    p = np.array(prof)
    d = np.empty(L)
    for i in range(L):
        lo, hi = max(0, i - hw), min(L, i + hw + 1)
        d[i] = p[i] - p[lo:hi].sum() / (hi - lo)
    d -= d.sum() / L
    v0 = float((d * d).sum())
    std = math.sqrt(v0 / L)
    if v0 <= 0:
        return 0.0, std, 0
    max_lag = L // 3
    ac = np.zeros(max_lag + 2)
    for k in range(1, min(max_lag + 1, L - 1) + 1):
        ac[k] = (float(np.dot(d[:L - k], d[k:])) / (L - k)) / (v0 / L)
    k = 1
    while k <= max_lag and ac[k] > 0:
        k += 1
    while k <= max_lag:
        if ac[k] > 0 and ac[k] >= ac[k - 1] and ac[k] >= ac[k + 1]:
            return float(ac[k]), std, k
        k += 1
    return 0.0, std, 0


# --------------------------------------------------------------------------
# Close-up cues (one plant fills the view)
# --------------------------------------------------------------------------
def _petal_mask(ctx, mc):
    vthr = max(mc["valMinAbs"], mc["valRel"] * ctx["vP95"])
    H, S, V = ctx["H"], ctx["S"], ctx["V"]
    return (H >= mc["hueMin"]) & (H <= mc["hueMax"]) & (S >= mc["satMin"]) & (V >= vthr)


def mustard_closeup(ctx, c, shared):
    n = ctx["n"]
    ym = _petal_mask(ctx, c)
    shared["mustardMask"] = ym
    shared["mustardClusters"] = 0
    yc = int(ym.sum())
    sat_sum = float(ctx["S"][ym].sum())
    blobs, lab = components(ym, c["minBlobArea"])
    tex = np.bincount(lab.ravel(), weights=(ctx["mag"] > 0.25).ravel().astype(np.float64)) if blobs else None
    if blobs:   # per-cluster colour: petals are vivid and brighter than the leaves around them
        L = lab.ravel()
        csat = np.bincount(L, weights=ctx["S"].ravel())
        lr = max(2, js_round(c["liftRadiusFrac"] * max(ctx["w"], ctx["h"])))
        clift = np.bincount(L, weights=(ctx["Y"] - box_mean(ctx["Y"], lr)).ravel())
    clusters, big = [], 0
    for b in blobs:
        if b["area"] <= c["maxClusterFrac"] * n:
            if (b["elongation"] <= c["maxElongation"] and b["fill"] >= c["minFill"] and b["width"] >= c["minClusterWidth"]
                    ):
                clusters.append(b)
        elif tex[b["id"]] / b["area"] >= c["bigBlobMinTexture"]:
            clusters.append(b); big += 1
    # the clusters together must look like petals: vivid on average OR clearly brighter than their surroundings
    # (sunlit yellow-green wheat / barley ears form clusters too, but they are duller and blend in)
    ca = sum(b["area"] for b in clusters)
    agg_sat = sum(csat[b["id"]] for b in clusters) / ca if ca else 0.0
    agg_lift = sum(clift[b["id"]] for b in clusters) / ca if ca else 0.0
    vivid = agg_sat >= c["vividSat"] or agg_lift >= c["vividLift"]
    dull = len(clusters) + big >= c["minClusters"] and not vivid
    ncl = 0 if dull else len(clusters) + big
    shared["mustardClusters"] = ncl
    shared["mustardDull"] = dull
    yellow_frac, mean_sat = yc / n, (sat_sum / yc if yc else 0.0)
    key = soft(ncl, c["minClusters"])
    score = 0.55 * key + 0.2 * soft(yellow_frac, c["fullYellowFrac"]) + 0.25 * clamp01((mean_sat - c["satMin"]) / 0.2)
    if ncl < c["minClusters"]:
        score = min(score, 0.35)
    if yc == 0:
        score = 0.0
    return {
        "score": score, "key": key,
        "reason": f"Yellow flower clusters visible ({ncl})" if ncl >= c["minClusters"]
        else "Yellow-green clusters, but too dull / not standing out for flowers (wheat or barley ears?)" if dull
        else (f"Only {ncl} yellow flower cluster{'' if ncl == 1 else 's'} – step back so several flower heads fit in the box" if yc and ncl
              else "Some yellow, but not enough separate flower clusters" if yc else ""),
        "evidence": {"clusters": ncl, "yellowFrac": js_fixed(yellow_frac, 4), "meanSat": js_fixed(mean_sat, 3),
                     "clusterSat": js_fixed(agg_sat, 3), "clusterLift": js_fixed(agg_lift, 3)},
        "boxes": [{"x0": b["x0"], "y0": b["y0"], "x1": b["x1"], "y1": b["y1"]} for b in ([] if dull else clusters)],
    }


def wheat_closeup(ctx, c, shared):
    Y, H, S, V, w, h, n = ctx["Y"], ctx["H"], ctx["S"], ctx["V"], ctx["w"], ctx["h"], ctx["n"]
    ym = shared.get("mustardMask")
    if ym is None:
        ym = np.zeros((h, w), dtype=bool)
    r = max(3, js_round(c["localRadiusFrac"] * max(w, h)))
    lm = box_mean(Y, r)
    colour_ok = (H >= 20) & (H <= 140) & (S >= 0.08) & (V >= 0.15) & ~ym
    cand = colour_ok & ((Y - lm) >= c["localDelta"])
    cand = morph(morph(cand, True), False)          # opening removes awns / thin leaf edges
    blobs, lab = components(cand, c["minArea"])
    heads, elong = [], []
    hue_sums = np.bincount(lab.ravel(), weights=H.ravel()) if blobs else None
    hue_s, hue_c = 0.0, 0
    for b in blobs:
        if b["area"] > c["maxAreaFrac"] * n:
            continue
        if (b["elongation"] < c["minElongation"] or b["elongation"] > c["maxElongation"]
                or b["width"] < c["minWidth"] or b["length"] < c["minLength"]):
            continue
        if b["area"] / (b["length"] * b["width"]) < c["minRectFill"]:
            continue
        elong.append(b)
        per, std, lag = axis_periodicity(ctx, b, cand)
        b["periodicity"], b["relLag"] = per, lag / b["width"]
        if (per >= c["minPeriodicity"] and std >= c["minProfileStd"]
                and c["lagPerWidth"][0] <= b["relLag"] <= c["lagPerWidth"][1]):
            heads.append(b)
            hue_s += hue_sums[b["id"]]; hue_c += b["area"]
    key = soft(len(heads), c["minHeads"])
    hue_mean = hue_s / hue_c if hue_c else 0.0
    colour = 1 if hue_c and 25 <= hue_mean <= 120 else 0
    score = 0.6 * key + 0.25 * soft(len(elong), 3) + 0.15 * colour
    if len(heads) < 1:
        score = min(score, 0.45)
    if len(heads) == 1 and heads[0]["length"] < c["singleHeadMinLength"]:
        score = min(score, c["singleHeadMaxScore"])
    stem = len(heads) == 1 and shared.get("mustardClusters", 0) >= c["loneHeadMaxFlowers"]   # v0.6.1: mustard stem with pods
    if stem:
        score = min(score, c["singleHeadMaxScore"])
    return {
        "score": score, "key": key,
        "reason": "One elongated shape among many mustard flowers – likely a mustard stem with pods, not a wheat ear" if stem else (f"Elongated grain head{'s' if len(heads) > 1 else ''} visible ({len(heads)})" if heads
                   else "Elongated shapes, but no repeated grain structure" if elong else ""),
        "evidence": {"heads": len(heads), "elongated": len(elong), "headHue": js_fixed(hue_mean, 1)},
        "boxes": [{"cx": b["cx"], "cy": b["cy"], "angle": b["angle"], "length": b["length"], "width": b["width"],
                   "periodicity": js_fixed(b["periodicity"], 3), "lagPerWidth": js_fixed(b["relLag"], 2)} for b in ([] if stem else heads)],
    }


# --------------------------------------------------------------------------
# Field-view and growth-stage measurements
# --------------------------------------------------------------------------
def measure(ctx, cfg, shared):
    H, S, V, EXG, mag, GX, GY, Y = (ctx[k] for k in ("H", "S", "V", "exg", "mag", "GX", "GY", "Y"))
    w, h, n = ctx["w"], ctx["h"], ctx["n"]
    mc, f = cfg["mustard"], cfg["field"]
    petal = _petal_mask(ctx, mc)
    gold = ~petal & (H >= f["goldHue"][0]) & (H <= f["goldHue"][1]) & (S >= f["goldSat"][0]) & (S <= f["goldSat"][1]) & (V >= f["goldValMin"])
    brown = ~petal & ~gold & (H >= f["brownHue"][0]) & (H <= f["brownHue"][1]) & (S >= 0.12) & (V >= 0.08) & (V < f["brownValMax"])
    green = (EXG > 0.05) & (V > 0.08) & (H >= 65) & (H <= 170)   # ExG alone also fires on straw-yellow
    plant = petal | gold | brown | green
    pc, gc, pl = int(petal.sum()), int(green.sum()), int(plant.sum())
    psat = float(S[petal].sum())
    ptex = int((petal & (mag > f["textureGrad"])).sum())
    # broad leaves survive two 3x3 erosions; grass-like wheat blades do not
    gk = int(morph(morph(green, True), True).sum())
    # structure-tensor coherence over plant pixels, energy-weighted
    r = f["tensorRadius"]
    Jxx, Jyy, Jxy = box_mean(f32(GX * GX), r), box_mean(f32(GY * GY), r), box_mean(f32(GX * GY), r)
    e = Jxx + Jyy
    sel = plant & (e > 1e-6)
    cs = float(np.sqrt((Jxx[sel] - Jyy[sel]) ** 2 + 4 * Jxy[sel] * Jxy[sel]).sum())
    es, vx, mg = float(e[sel].sum()), float(Jxx[sel].sum()), float(mag[sel].sum())
    # density of small bright elongated blobs (grain heads seen from a distance)
    sh = f["smallHead"]
    lr = max(3, js_round(cfg["wheat"]["localRadiusFrac"] * max(w, h)))
    lm = box_mean(Y, lr)
    ym = shared.get("mustardMask")
    cand = plant & ((Y - lm) >= sh["localDelta"])
    if ym is not None:
        cand &= ~ym
    heads = 0
    for b in components(cand, sh["minArea"])[0]:
        if (sh["minLength"] <= b["length"] <= sh["maxLength"] and b["elongation"] >= sh["minElongation"]
                and b["width"] >= sh["minWidth"]):
            heads += 1
    # v0.7 parallel index: how much of the edge energy shares ONE direction (doubled-angle resultant).
    # Grass blades and grain heads run parallel (wheat ~0.3), broad leaves point every way (mustard ~0.09).
    gxx, gyy, gxy = (GX * GX)[plant], (GY * GY)[plant], (GX * GY)[plant]
    et = float(gxx.sum()) + float(gyy.sum())
    par = math.hypot(float(gxx.sum()) - float(gyy.sum()), 2 * float(gxy.sum())) / et if et > 1e-9 else 0.0
    # v1.2 strand alignment: in each small cell with one clear edge direction take that direction (doubled angle);
    # the length of the mean direction is 1 when all strands are parallel and near 0 when they cross at every angle.
    st = cfg["wheat"]["strandVeto"]
    cc, ny, nx = st["cell"], h // st["cell"], w // st["cell"]
    cell = lambda a: a[:ny * cc, :nx * cc].reshape(ny, cc, nx, cc).sum(axis=(1, 3))
    cxx, cyy, cxy = cell(GX * GX), cell(GY * GY), cell(GX * GY)
    ce, cd, c2 = cxx + cyy, cxx - cyy, 2 * cxy
    cl = np.sqrt(cd * cd + c2 * c2)
    dirs = (ce >= st["minEnergy"] * cc * cc) & (cl > st["minCellCoherence"] * ce)
    nd = int(dirs.sum())
    align = math.hypot(float((cd[dirs] / cl[dirs]).sum()), float((c2[dirs] / cl[dirs]).sum())) / nd if nd else 1.0
    # v0.7 specks: tiny yellow dots brighter than their 7x7 surroundings (single mustard flowers far away)
    sp = f["mustardSparse"]
    lift = Y - box_mean(Y, sp["liftRadius"])
    spm = (H >= sp["hue"][0]) & (H <= sp["hue"][1]) & (S >= sp["satMin"]) & (lift >= sp["minLift"])
    sblobs, slab = components(spm, 1)
    small = [b for b in sblobs if b["area"] <= sp["maxSpeckArea"]]
    big_y = sum(b["area"] for b in sblobs if b["area"] > sp["maxSpeckArea"])
    s_area = sum(b["area"] for b in small)
    s_hue = 0.0
    cells = set()
    if small:
        hs = np.bincount(slab.ravel(), weights=H.ravel())
        s_hue = sum(hs[b["id"]] for b in small) / s_area
        G = sp["grid"]
        cells = {(min(G - 1, int(b["cy"] * G / h)), min(G - 1, int(b["cx"] * G / w))) for b in small}
    r4 = lambda x: js_fixed(x, 4)
    return {
        "parallelIndex": r4(par), "strandAlignment": r4(align), "speckDensity": js_fixed(len(small) / (n / 10000), 2),
        "speckSpread": r4(len(cells) / (sp["grid"] * sp["grid"])), "speckHue": js_fixed(s_hue, 2), "bigYellow": r4(big_y / n),
        "petalCover": r4(pc / n), "petalSat": r4(psat / pc if pc else 0), "petalTexture": r4(ptex / pc if pc else 0),
        "goldenCover": r4(int(gold.sum()) / n), "brownCover": r4(int(brown.sum()) / n), "greenCover": r4(gc / n),
        "plantCover": r4(pl / n), "broadLeaf": r4(gk / gc if gc else 0), "coherence": r4(cs / es if es else 0),
        "verticalIndex": r4(vx / es if es else 0), "headDensity": js_fixed(heads / (n / 10000), 2),
        "meanGradient": r4(mg / pl if pl else 0),
        **identity_measure(ctx, cfg, shared),
    }


# --------------------------------------------------------------------------
# v0.6 Mustard identity measurements (the 8 checks, MUSTARD_CHECKS.md)
# --------------------------------------------------------------------------
_ANG16 = [(math.cos(2 * math.pi * k / 16), math.sin(2 * math.pi * k / 16)) for k in range(16)]


def _ring_cover(mask, b, k):
    """Share of 16 points on a circle of k x equivalent radius that fall in mask (-1 if < 12 inside the image)."""
    h, w = mask.shape
    r = math.sqrt(b["area"] / math.pi)
    hit = tot = 0
    for c, s_ in _ANG16:
        x, y = js_round(b["cx"] + k * r * c), js_round(b["cy"] + k * r * s_)
        if x < 0 or y < 0 or x >= w or y >= h:
            continue
        tot += 1
        hit += int(mask[y, x])
    return hit / tot if tot >= 12 else -1


def _angular_order(ctx, cx, cy, rad, N):
    """Angular Fourier spectrum of luma on a circle: order = argmax_k P_k, power = P_order / sum_k P_k."""
    Y, w, h = ctx["Y"], ctx["w"], ctx["h"]
    v = []
    for j in range(N):
        a = 2 * math.pi * j / N
        x, y = js_round(cx + rad * math.cos(a)), js_round(cy + rad * math.sin(a))
        if x < 0 or y < 0 or x >= w or y >= h:
            return 0, 0.0
        v.append(float(Y[y, x]))
    m = 0.0
    for x in v:
        m += x
    m /= N
    best, best_k, tot = 0.0, 0, 0.0
    for k in range(1, N // 2 + 1):
        re = im = 0.0
        for j in range(N):
            a = 2 * math.pi * j * k / N
            re += (v[j] - m) * math.cos(a)
            im -= (v[j] - m) * math.sin(a)
        p = re * re + im * im
        tot += p
        if p > best:
            best, best_k = p, k
    return (best_k, best / tot) if tot > 0 else (0, 0.0)


def identity_measure(ctx, cfg, shared):
    H, S, V, Y, EXG, mag = (ctx[k] for k in ("H", "S", "V", "Y", "exg", "mag"))
    n = ctx["n"]
    I, mc = cfg["identity"], cfg["mustard"]
    vthr = max(mc["valMinAbs"], mc["valRel"] * ctx["vP95"])
    by, d = I["broadYellow"], I["disc"]
    broad = (H >= by["hue"][0]) & (H <= by["hue"][1]) & (S >= by["satMin"]) & (V >= vthr)
    ring = (H >= d["ringHue"][0]) & (H <= d["ringHue"][1]) & (S >= d["ringSat"]) & (V >= d["ringVal"])
    dark = (Y < d["lumaMax"]) & (H >= d["hue"][0]) & (H <= d["hue"][1]) & (S >= d["satMin"])
    nb = int(broad.sum())
    n_or = int((broad & (H < I["tone"]["orangeHueMax"])).sum())
    # 4b median hue of the VIVID yellow only (sandy soil and straw are less saturated): mustard lemon ~58, golden/orange flowers < 49
    tn = I["tone"]
    vh = np.sort(H[(H >= by["hue"][0]) & (H <= by["hue"][1]) & (S >= tn["hueSatMin"]) & (V >= vthr)].astype(np.float64))
    k = len(vh)
    f_hue = 0.0 if k == 0 else float(vh[k // 2]) if k % 2 else (float(vh[k // 2 - 1]) + float(vh[k // 2])) / 2
    sat = (S >= I["warm"]["satMin"]) & (V >= I["warm"]["valMin"])
    n_sat, n_warm = int(sat.sum()), int((sat & ((H <= 40) | (H >= 340))).sum())
    # 1 dark discs ringed by yellow rays, and the flower must end
    disc_boxes = []
    for b in components(dark, d["minArea"])[0]:
        if b["elongation"] > d["maxElongation"] or b["fill"] < d["minFill"] or b["area"] > d["maxAreaFrac"] * n:
            continue
        if _ring_cover(ring, b, d["innerRadius"]) < d["minInnerCover"]:
            continue
        out = _ring_cover(ring, b, d["outerRadius"])
        if out < 0 or out > d["maxOuterCover"]:
            continue
        disc_boxes.append({"x0": b["x0"], "y0": b["y0"], "x1": b["x1"], "y1": b["y1"]})
    shared["discBoxes"] = disc_boxes
    # 2 + 3 the largest yellow unit: one big smooth round head? many radial rays?
    blobs, lab = components(broad, 5)
    big = None
    for b in blobs:
        if big is None or b["area"] > big["area"]:
            big = b
    size_frac, order, power = 0.0, 0, 0.0
    if big is not None:
        sz, ry = I["size"], I["rays"]
        tex = int(((lab == big["id"]) & (mag > 0.25)).sum())
        if (big["area"] >= sz["minAreaFrac"] * n and big["elongation"] <= sz["maxElongation"] and big["fill"] >= sz["minFill"]
                and tex / big["area"] < sz["maxTexture"]):
            size_frac = big["area"] / n
        if big["area"] >= ry["minAreaFrac"] * n and big["elongation"] <= ry["maxElongation"]:
            order, power = _angular_order(ctx, big["cx"], big["cy"], ry["radiusFrac"] * math.sqrt(big["area"] / math.pi), ry["samples"])
    # 5 carpet evenness: share of grid cells with petal cover >= cellMin
    pm, G, h, w = shared["mustardMask"], I["carpet"]["grid"], ctx["h"], ctx["w"]
    occ = 0
    for gy in range(G):
        for gx in range(G):
            ya, yb, xa, xb = gy * h // G, (gy + 1) * h // G, gx * w // G, (gx + 1) * w // G
            if int(pm[ya:yb, xa:xb].sum()) >= I["carpet"]["cellMin"] * (yb - ya) * (xb - xa):
                occ += 1
    # 7 plant context: green share of a 'radius'-px ring around the yellow
    dil = broad
    for _ in range(I["context"]["radius"]):
        dil = morph(dil, False)
    rmask = dil & ~broad
    rn = int(rmask.sum())
    rg = int((rmask & (EXG > 0.03) & (V > 0.08) & (H >= 65) & (H <= 170)).sum())
    r4 = lambda x: js_fixed(x, 4)
    return {
        "yellowBroad": r4(nb / n), "discs": len(disc_boxes), "bigHead": r4(size_frac), "rayOrder": order, "rayPower": r4(power),
        "orangeShare": r4(n_or / nb if nb else 0), "flowerHue": js_fixed(f_hue, 2), "vividYellow": r4(k / n), "carpetOccupancy": r4(occ / (G * G)), "greenRing": r4(rg / rn if rn else 0),
        "warmShare": r4(n_warm / n_sat if n_sat else 0),
    }


def mustard_gate(m, cfg):
    """The FIRST failed identity check, or None when mustard passes all of them."""
    I = cfg["identity"]
    if m["discs"] > I["disc"]["maxDiscs"]:
        return {"check": "1-disc", "reason": f"Yellow flowers with dark centre discs ({m['discs']}) – sunflower-like, not mustard"}
    if m["bigHead"] > 0:
        return {"check": "2-size", "reason": "One large smooth yellow head – not small mustard flowers"}
    ry = I["rays"]
    if ry["minOrder"] <= m["rayOrder"] <= ry["maxOrder"] and m["rayPower"] >= ry["minPower"]:
        return {"check": "3-petals", "reason": f"One large flower with ~{m['rayOrder']} rays – daisy / sunflower-like, mustard has 4 petals"}
    if m["yellowBroad"] >= I["tone"]["minYellowFrac"] and m["orangeShare"] >= I["tone"]["maxOrangeShare"]:
        return {"check": "4-tone", "reason": f"Flowers are orange-yellow ({_pct(m['orangeShare'])} orange) – marigold / safflower-like, mustard is lemon-yellow"}
    if m["vividYellow"] >= I["tone"]["minHueFrac"] and m["flowerHue"] < I["tone"]["minFlowerHue"]:
        return {"check": "4-tone", "reason": f"Flowers are golden / orange (hue {js_fixed_str(m['flowerHue'], 0)}°) – marigold / sunflower / niger-like, mustard is lemon-yellow (~58°)"}
    if m["warmShare"] >= I["warm"]["maxShare"]:
        return {"check": "8-light", "reason": "Warm / orange light over the whole view – colours unreliable"}
    if m["greenRing"] < I["context"]["minGreenRing"] and m["petalTexture"] < I["context"]["texturedPetals"]:
        return {"check": "7-context", "reason": "Yellow with no leaves or stems around it – an object, not flowers"}
    return None


# --------------------------------------------------------------------------
# Crop registry: each crop has growth-stage rules; a crop's score is its best ENABLED stage.
# To add a crop (rice, saffron ...) add an entry with the same shape.
# --------------------------------------------------------------------------
def _pct(x):
    return js_fixed_str(100 * x, 0) + "%"


def _mustard_flower_field(ctx, cfg, sh, m):
    c = cfg["field"]["mustardFlowerField"]
    if m["petalCover"] < c["minPetalCover"]:
        return {"score": 0.4 * soft(m["petalCover"], c["minPetalCover"]), "reason": ""}
    ok = m["petalTexture"] >= c["minPetalTexture"] and m["petalSat"] >= c["minPetalSat"]
    even = m["carpetOccupancy"] >= cfg["identity"]["carpet"]["minOccupancy"]   # check 5: even carpet, not scattered patches
    if not ok and _upright_cereal(m, cfg):          # v0.9: flat yellow in an upright, parallel canopy = cereal ears
        wh = cfg["field"]["wheatHeading"]
        return {"score": wh["mustardCap"], "reason": f"Flat yellow-green in an upright grass canopy (parallel index {js_fixed_str(m['parallelIndex'], 2)}) – cereal ears, not mustard flowers"}
    return {"score": 0.62 + 0.3 * soft(m["petalCover"] - c["minPetalCover"], 0.2) if ok and even else 0.45,
            "reason": "Large yellow area, but too flat / pale for flowers" if not ok
            else "Yellow patches, but not an even flower carpet (weeds / scattered flowers?)" if not even
            else f"Yellow flower carpet over {_pct(m['petalCover'])} of the view"}


def _mustard_sparse(ctx, cfg, sh, m):
    c = cfg["field"]["mustardSparse"]
    fails = [why for ok, why in (
        (m["speckDensity"] >= c["minDensity"], "few"),
        (m["speckSpread"] >= c["minSpread"], "patchy"),
        (c["speckHue"][0] <= m["speckHue"] <= c["speckHue"][1], "colour"),
        (m["parallelIndex"] <= c["maxParallel"], "grass"),
        (m["bigYellow"] <= c["maxBigYellow"], "big"),
        (m["plantCover"] >= c["minPlantCover"], "plants")) if not ok]
    if not fails:
        return {"score": 0.62 + 0.15 * soft(m["speckDensity"] - c["minDensity"], c["fullDensity"] - c["minDensity"]),
                "reason": f"Many small lemon-yellow flowers spread over broad leaves (early bloom, {js_fixed_str(m['speckDensity'], 0)} per 10k px)"}
    if fails == ["colour"] and m["speckDensity"] >= c["minDensity"]:
        return {"score": 0.4, "reason": "Small yellow flowers among leaves, but the colour is not mustard's lemon-yellow"}
    return {"score": 0.3 * soft(m["speckDensity"], c["minDensity"]) if "grass" not in fails else 0.0, "reason": ""}


def _mustard_clusters(ctx, cfg, sh, m):
    r = mustard_closeup(ctx, cfg["mustard"], sh)
    g = cfg["mustard"]["grassVeto"]
    if r["score"] > g["cap"] and m["parallelIndex"] >= g["minParallel"] and r["evidence"]["clusterSat"] < g["maxClusterSat"]:
        r.update(score=g["cap"], boxes=[],
                 reason=f"Dull yellow-green clusters in an upright grass canopy (parallel index {js_fixed_str(m['parallelIndex'], 2)}) – sunlit wheat / barley ears, not mustard petals")
    return r


def _wheat_heads(ctx, cfg, sh, m):
    r = wheat_closeup(ctx, cfg["wheat"], sh)
    v = cfg["wheat"]["leafVeto"]
    if r["score"] > cfg["wheat"]["singleHeadMaxScore"] and m["parallelIndex"] < v["maxParallel"] and m["goldenCover"] < v["maxGolden"]:
        r.update(score=cfg["wheat"]["singleHeadMaxScore"], boxes=[],
                 reason=f"Elongated shapes, but among broad leaves (parallel index {js_fixed_str(m['parallelIndex'], 2)}) – stems, pods or wires, not wheat ears")
    elif (r["score"] > cfg["wheat"]["singleHeadMaxScore"] and m["headDensity"] < cfg["wheat"]["sparseVeto"]["minHeadDensity"]
          and m["goldenCover"] < v["maxGolden"]):
        r.update(score=cfg["wheat"]["singleHeadMaxScore"], boxes=[],
                 reason="Only a few long shapes and almost no ear texture – pods, stems or a flower spike, not a wheat crop")
    elif (r["score"] > cfg["wheat"]["singleHeadMaxScore"] and m["strandAlignment"] < cfg["wheat"]["strandVeto"]["maxAlignment"]
          and m["greenRing"] >= cfg["wheat"]["strandVeto"]["minGreenRing"]):
        r.update(score=min(r["score"], cfg["wheat"]["strandVeto"]["cap"]), boxes=[],
                 reason=f"Thin strands crossing in many directions (alignment {js_fixed_str(m['strandAlignment'], 2)}) – mustard pods or stems, not wheat ears")
    return r


def _mustard_vegetative(ctx, cfg, sh, m):
    c = cfg["field"]["mustardVegetative"]
    ok = m["greenCover"] >= c["minGreenCover"] and m["broadLeaf"] >= c["minBroadLeaf"] and m["coherence"] <= c["maxCoherence"]
    return {"score": 0.62 if ok else 0.0, "reason": "Broad, irregular leaves (mustard-like)" if ok else ""}


def _mustard_mature(ctx, cfg, sh, m):
    c = cfg["field"]["mustardMature"]
    ok = m["brownCover"] >= c["minBrownCover"] and m["coherence"] <= c["maxCoherence"] and m["goldenCover"] <= c["maxGoldenCover"]
    return {"score": 0.62 if ok else 0.0, "reason": "Dark, tangled pod-bearing branches" if ok else ""}


def _wheat_ripe_field(ctx, cfg, sh, m):
    c = cfg["field"]["wheatRipeField"]
    if m["goldenCover"] < c["minGoldenCover"] or m["petalCover"] > c["maxPetalCover"]:
        return {"score": 0.3 * soft(m["goldenCover"], c["minGoldenCover"]), "reason": ""}
    good = ((m["headDensity"] >= c["minHeadDensity"] and m["coherence"] >= c["minCoherence"])
            or (m["headDensity"] >= c["uprightMinHeads"] and m["verticalIndex"] >= c["uprightMinVertical"]))
    return {"score": 0.62 + 0.2 * soft(m["headDensity"] - c["minHeadDensity"], 15) if good else 0.45,
            "reason": f"Golden field with dense grain-head texture ({_pct(m['goldenCover'])} golden; barley looks alike)" if good
            else "Golden field, but grain-head texture not clear – move closer"}


def _wheat_vegetative(ctx, cfg, sh, m):
    c = cfg["field"]["wheatVegetative"]
    ok = (m["greenCover"] >= c["minGreenCover"] and m["parallelIndex"] >= c["minParallel"]
          and m["verticalIndex"] >= c["minVertical"] and m["petalCover"] < c["maxPetalCover"])
    return {"score": 0.62 if ok else 0.0,
            "reason": f"Upright, parallel green blades (parallel index {js_fixed_str(m['parallelIndex'], 2)}) – green wheat-like cereal; barley / oats look alike" if ok else ""}


def _upright_cereal(m, cfg):
    c = cfg["field"]["wheatHeading"]
    return m["parallelIndex"] >= c["minParallel"] and m["verticalIndex"] >= c["minVertical"]


def _wheat_heading(ctx, cfg, sh, m):
    c = cfg["field"]["wheatHeading"]
    ok = (_upright_cereal(m, cfg) and m["greenCover"] + m["petalCover"] >= c["minPlantCover"]
          and m["headDensity"] >= c["minHeadDensity"] and m["petalCover"] <= c["maxPetalCover"]
          and (sh.get("mustardDull", False) or m["petalCover"] < cfg["field"]["wheatVegetative"]["maxPetalCover"]))
    return {"score": 0.62 if ok else 0.0,
            "reason": f"Upright, parallel canopy with dull yellow-green grain heads (parallel index {js_fixed_str(m['parallelIndex'], 2)}) – heading wheat-like cereal; barley / oats look alike" if ok else ""}


def wheat_gate(m, cfg):
    """v0.8: the first failed wheat identity check, or None."""
    st = cfg["wheat"]["stubble"]
    if m["goldenCover"] >= st["minGolden"] and m["verticalIndex"] <= st["maxVertical"]:
        return {"check": "W1-stubble", "reason": f"Golden straw lying flat or in cut rows (vertical index {js_fixed_str(m['verticalIndex'], 2)}) – looks harvested (stubble), not a standing crop"}
    return None


def _sunflower_heads(ctx, cfg, sh, m):
    c, d = cfg["sunflower"], m["discs"]
    sv = c["strawVeto"]
    if d >= c["minDiscs"] and m["goldenCover"] >= sv["minGolden"] and m["greenCover"] < sv["maxGreen"]:
        return {"score": 0.35, "reason": "Dark spots in a ripe straw-coloured field with no green leaves – shadows between ears, not sunflowers"}
    if d >= c["minDiscs"]:
        return {"score": 0.62 + 0.3 * soft(d - c["minDiscs"], c["fullDiscs"] - c["minDiscs"]),
                "reason": f"Large yellow flowers with dark centre discs ({d})", "boxes": sh["discBoxes"]}
    return {"score": 0.35 * soft(d, c["minDiscs"]), "reason": ""}


CROPS = {
    "mustard": {"label": "Likely mustard", "gate": mustard_gate, "stages": [
        {"id": "flowers_closeup", "name": "flowering – flower clusters", "evaluate": _mustard_clusters},
        {"id": "flowers_field", "name": "flowering – yellow flower carpet", "evaluate": _mustard_flower_field},
        {"id": "flowers_sparse", "name": "early bloom – small flowers over leaves", "evaluate": _mustard_sparse},
        {"id": "vegetative", "name": "leafy, no flowers", "cfgKey": "mustardVegetative", "evaluate": _mustard_vegetative},
        {"id": "mature", "name": "mature pods", "cfgKey": "mustardMature", "evaluate": _mustard_mature},
    ]},
    "wheat": {"label": "Likely wheat", "gate": wheat_gate, "stages": [
        {"id": "heads_closeup", "name": "grain heads (shape + spikelets)", "evaluate": _wheat_heads},
        {"id": "ripe_field", "name": "ripe – golden head texture", "evaluate": _wheat_ripe_field},
        {"id": "vegetative", "name": "green – upright cereal blades", "cfgKey": "wheatVegetative", "evaluate": _wheat_vegetative},
        {"id": "heading", "name": "heading – yellow-green ears", "cfgKey": "wheatHeading", "evaluate": _wheat_heading},
    ]},
    "sunflower": {"label": "Likely sunflower", "stages": [      # v0.6: named look-alike
        {"id": "heads_discs", "name": "flower heads – dark centre discs", "evaluate": _sunflower_heads},
    ]},
}


def stage_name(crop, sid):
    for st in CROPS.get(crop, {}).get("stages", []):
        if st["id"] == sid:
            return st["name"]
    return None


def evaluate_crop(name, ctx, cfg, shared, m):
    best, stages = None, {}
    for st in CROPS[name]["stages"]:
        key = st.get("cfgKey")
        enabled = not key or bool(cfg["field"].get(key, {}).get("enabled"))
        r = st["evaluate"](ctx, cfg, shared, m)
        stages[st["id"]] = js_fixed(r["score"], 3) if enabled else "off (" + js_fixed_str(r["score"], 2) + ")"
        if enabled and (best is None or r["score"] > best["score"]):
            best = dict(r, stage=st["id"], stageName=st["name"])
    best["stages"] = stages
    best.setdefault("evidence", {})
    best.setdefault("boxes", [])
    gate = CROPS[name].get("gate")
    if gate and best["score"] > cfg["identity"]["cap"]:     # identity check failed -> cap (cannot vote, cannot block a rival)
        g = gate(m, cfg)
        if g:
            best.update(score=cfg["identity"]["cap"], reason=g["reason"], failedCheck=g["check"], boxes=[])
    return best


# --------------------------------------------------------------------------
# One frame -> one vote
# --------------------------------------------------------------------------
def leaf_hint(m, cfg):
    """v1.0: a green field with no flowers or ears cannot be confirmed; say so instead of 'move closer'."""
    c = cfg["leafHint"]
    if m["greenCover"] < c["minGreen"] or m["petalCover"] >= c["maxPetal"]:
        return None
    return ("Green crop with no flowers or ears yet – young wheat and mustard before flowering cannot be told apart reliably; "
            "point down at a few plants from about 1 m, or check again once the crop flowers / forms ears")


def colour_stats(a):
    """Haze floor (1st percentile of min(R,G,B)), white point (99.5th percentile of max(R,G,B)) and the 95th percentile
    of saturation over pixels brighter than 0.2; all from 256-bin histograms, in 0..1."""
    a = np.asarray(a)[:, :, :3].astype(np.int64)
    mn, mx = a.min(axis=2).ravel(), a.max(axis=2).ravel()
    n = mn.size

    def pct(hist, q, tot):
        return int(np.nonzero(np.cumsum(hist) >= q * tot)[0][0]) / 255 if tot else 0.0
    lit = mx > 51
    sb = np.floor((mx[lit] - mn[lit]) / mx[lit] * 255).astype(np.int64)
    return {"haze": pct(np.bincount(mn, minlength=256), 0.01, n), "white": pct(np.bincount(mx, minlength=256), 0.995, n),
            "sat95": pct(np.bincount(sb, minlength=256), 0.95, int(lit.sum()))}


def colour_fix(img, cfg):
    """v1.0: None for a normal frame; for a hazy / dim / faded one, the re-coloured uint8 copy and what was wrong."""
    c = cfg["colourFix"]
    st = colour_stats(img)
    why = "fog / haze" if st["haze"] >= c["minHaze"] else "dim light" if st["white"] <= c["maxWhite"] else "dull colours" if st["sat95"] <= c["maxSat95"] else None
    if not c["enabled"] or why is None or st["white"] - st["haze"] < c["minRange"]:
        return None, None
    x = (np.asarray(img)[:, :, :3].astype(np.float64) / 255 - st["haze"]) / (st["white"] - st["haze"])
    x = np.clip(x, 0, 1)
    s2 = colour_stats(np.floor(x * 255 + 0.5).astype(np.uint8))["sat95"]
    f = min(c["maxSatGain"], max(1.0, c["satTarget"] / s2)) if s2 > 0 else 1.0
    if f > 1.0:
        g = (x[:, :, 0] + x[:, :, 1] + x[:, :, 2])[:, :, None] / 3
        x = g + (x - g) * f
    return np.floor(np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8), why


def analyze_frame(img, user_cfg=None):
    """img: H x W x 3 (or x 4) uint8 RGB array of the crop (resampled to analysisSize already).
    v1.0: an Uncertain frame with fog / dim light / dull colours gets one second look after colour correction."""
    cfg = merge_config(DEFAULT_CONFIG, user_cfg)
    t0 = time.perf_counter()
    r = _analyze_once(img, cfg)
    if r["usable"] and r["vote"] == "none":
        fixed, why = colour_fix(img, cfg)
        if fixed is not None:
            r2 = _analyze_once(fixed, cfg)
            if r2["vote"] != "none":
                r2["reason"] += f" (after correcting {why})"
                r2["colourFixed"] = why
                r2["quality"] = r["quality"]
                r = r2
    r["ms"] = round((time.perf_counter() - t0) * 1000, 1)
    return r


def _analyze_once(img, cfg):
    ctx = compute_context(img)
    q, s = cfg["quality"], ctx["stats"]
    out = {"rulesVersion": RULES_VERSION, "size": [ctx["w"], ctx["h"]], "quality": s, "usable": True, "vote": "none",
           "stage": None, "scores": {}, "crops": {}, "measurements": None, "reason": ""}

    def fail(msg):
        out["usable"] = False
        out["reason"] = msg
    if s["meanLuma"] < q["minMeanLuma"]:
        fail("Too dark – move to better light")
    elif s["meanLuma"] > q["maxMeanLuma"] or s["clipFrac"] > q["maxClipFrac"]:
        fail("Too bright / glare – shade the lens or change angle")
    elif s["contrast"] < q["minContrast"]:
        fail("Nothing to measure – point at the crop")
    elif s["sharpness"] < q["minSharpness"] and s["sharpTop"] < q["minSharpTop"]:
        fail("Blurred – hold steady and let the camera focus")
    elif s["plantFrac"] < q["minPlantFrac"]:
        fail("Little plant material in the box – point at the crop")
    if out["usable"]:
        shared = {}
        mustard_closeup(ctx, cfg["mustard"], shared)      # builds the petal mask later steps exclude
        m = out["measurements"] = measure(ctx, cfg, shared)
        for name in CROPS:
            r = evaluate_crop(name, ctx, cfg, shared, m)
            out["crops"][name] = r
            out["scores"][name] = js_fixed(r["score"], 3)
        names = sorted(out["scores"], key=lambda k: -out["scores"][k])   # stable, like Array.sort
        top, acc = names[0], cfg["decision"]["accept"]
        strong = [k for k in names if out["scores"][k] >= acc]
        if len(strong) > 1:
            out["reason"] = "Both " + " and ".join(CROPS[k]["label"].replace("Likely ", "") for k in strong) + " cues – mixed or unclear scene"
        elif len(strong) == 1 and all(out["scores"][k] < cfg["decision"]["rivalMax"] for k in names[1:]):
            out["vote"], out["stage"], out["reason"] = top, out["crops"][top]["stage"], out["crops"][top]["reason"]
        elif len(strong) == 1:
            out["reason"] = "Conflicting cues – " + out["crops"][top]["reason"].lower()
        else:
            hints = [out["crops"][k]["reason"] for k in names if out["crops"][k]["reason"]]
            out["reason"] = leaf_hint(m, cfg) or ("Move closer and point at a flower or grain head" + (" (" + hints[0].lower() + ")" if hints else ""))
    return out


def combine_views(box, field):
    """v1.0 live camera: the guide box (what the user points at) and the field below the horizon of the whole frame.
    One crop -> that crop; two different crops -> Uncertain (mixed); only the box decides when the field is unusable."""
    if field is None or not field["usable"]:
        return dict(box, view="box")
    bv, fv = box["vote"], field["vote"]
    if bv != "none" and fv != "none" and bv != fv:
        out = dict(box, vote="none", stage=None, view="both")
        out["reason"] = f"Box looks like {bv}, the wider field like {fv} – mixed or boundary view, point at one crop"
        return out
    if bv != "none" or fv == "none":
        return dict(box, view="box")
    out = dict(field, view="field")
    out["reason"] = "Whole field view: " + field["reason"]
    return out


def display_label(result_or_vote):
    v = result_or_vote["vote"] if isinstance(result_or_vote, dict) else result_or_vote
    return CROPS[v]["label"] if v in CROPS else "Uncertain"


# --------------------------------------------------------------------------
# Rolling vote across frames (live camera / video)
# --------------------------------------------------------------------------
class Stabilizer:
    def __init__(self, user_cfg=None):
        self.cfg = merge_config(DEFAULT_CONFIG, user_cfg)["vote"]
        self.reset()

    def reset(self):
        self.hist, self.last_t, self.current = [], None, "uncertain"

    def push(self, frame, t_ms):
        c = self.cfg
        if self.last_t is not None and t_ms - self.last_t > c["staleMs"]:
            self.hist = []                                  # gap -> evidence is stale
        self.last_t = t_ms
        self.hist.append({"vote": frame["vote"], "reason": frame["reason"], "stage": frame["stage"],
                          "score": frame.get("scores", {}).get(frame["vote"], 0.0) if frame["vote"] != "none" else 0.0})
        if len(self.hist) > c["window"]:
            self.hist.pop(0)
        counts = {}
        for h in self.hist:
            counts[h["vote"]] = counts.get(h["vote"], 0) + 1
        label = "uncertain"
        for k, v in counts.items():
            if k != "none" and v >= c["need"]:
                label = k
        fast = self.hist[-c["fastFrames"]:] if c.get("fastFrames") else []   # v0.9: a run of very confident frames
        if (label == "uncertain" and len(fast) == c.get("fastFrames") and fast[0]["vote"] != "none"
                and all(h["vote"] == fast[0]["vote"] and h["score"] >= c["fastScore"] for h in fast)):
            label = fast[0]["vote"]
        usable = frame.get("usable", True) is not False
        if label == "uncertain" and self.current != "uncertain" and usable and counts.get(self.current, 0) >= c.get("keep", c["need"]):
            label = self.current
        lv = frame["vote"]                                  # a fresh vote for a DIFFERENT crop drops the label
        if label != "uncertain" and lv != "none" and lv != label:
            label = "uncertain"
        self.current = label
        latest, stage = self.hist[-1], None
        if label != "uncertain":
            hit = next(h for h in reversed(self.hist) if h["vote"] == label)
            reason, stage = hit["reason"], stage_name(label, hit["stage"])
        elif latest["vote"] != "none":
            reason = "Checking… " + latest["reason"].lower() + f" ({counts[latest['vote']]}/{c['need']} frames)"
        else:
            reason = latest["reason"]
        return {"label": label, "display": "Uncertain" if label == "uncertain" else CROPS[label]["label"],
                "stage": stage, "reason": reason, "votes": [h["vote"] for h in self.hist]}

    def expire(self, t_ms):
        """Call when no frame was analysed (camera stopped)."""
        if self.last_t is not None and t_ms - self.last_t > self.cfg["staleMs"]:
            self.reset()
            return True
        return False


def compare_with_declaration(declared_crop, stable_label):
    """Insurance helper. A mismatch is a reason to review the evidence, not proof of fraud."""
    d = str(declared_crop or "").strip().lower()
    if not stable_label or stable_label == "uncertain":
        return {"status": "inconclusive", "action": "independent_review"}
    if d not in CROPS:
        return {"status": "not_supported", "action": "independent_review", "note": f"No visual rule for declared crop '{d}'"}
    return {"status": "consistent", "action": "none"} if d == stable_label else {"status": "possible_mismatch", "action": "independent_review"}


# --------------------------------------------------------------------------
# Photos: same preparation as the mentor dashboard (shrink to <=512 px, cut at
# the dashboard's horizon, resample the field region to 224 px)
# --------------------------------------------------------------------------
def detect_horizon(rgb):
    """Port of the dashboard's prepare() sky mask + detectHorizon(). Returns the first field row."""
    a = np.asarray(rgb)
    h, w = a.shape[:2]
    r, g, b = (f32(a[:, :, i].astype(np.float64) / 255) for i in range(3))
    mx = np.maximum(np.maximum(r, g), b)
    mn = np.minimum(np.minimum(r, g), b)
    S = f32(np.where(mx > 0, (mx - mn) / np.where(mx > 0, mx, 1), 0))
    lim = int(0.55 * h)
    rows = np.arange(h)[:, None] < lim
    sky = rows & ((((b > r + .03) & (b >= g - .02) & (mx > .45) & (S < .6))) | ((mx > .85) & (S < .12)))
    ys = 0
    while ys < h * 0.6 and sky[ys].sum() / w > 0.5:
        ys += 1
    rv = f32(mx.sum(axis=1) / w)
    sm = np.empty(h)
    for y in range(h):
        lo, hi = max(0, y - 4), min(h, y + 5)
        sm[y] = rv[lo:hi].sum() / (hi - lo)
    sm = f32(sm)
    hy, best = ys, 0.0
    if ys > h * 0.03:
        for y in range(ys + 4, int(math.floor(h * 0.65))):
            d = abs(sm[min(h - 1, y + 4)] - sm[y - 4])
            if d > best:
                best, hy = d, y
        hy = hy + 3 if best > 0.04 else ys
    return hy


RESAMPLE = "bilinear"   # Pillow filter used for shrinking: bilinear | bicubic | box | lanczos


def _resize(im, size):
    from PIL import Image
    filt = {"bilinear": Image.BILINEAR, "bicubic": Image.BICUBIC, "box": Image.BOX, "lanczos": Image.LANCZOS}[RESAMPLE]
    return im.resize(size, filt)


def to_srgb(im):
    """Convert a photo with an embedded colour profile (Adobe RGB, Display P3 ...) to sRGB, as browsers do.
    Without this, the same photo looks duller here than in the browser and the colour thresholds shift."""
    icc = im.info.get("icc_profile")
    if icc:
        try:
            import io
            from PIL import ImageCms
            src = ImageCms.ImageCmsProfile(io.BytesIO(icc))
            return ImageCms.profileToProfile(im.convert("RGB") if im.mode not in ("RGB",) else im, src,
                                             ImageCms.createProfile("sRGB"), outputMode="RGB")
        except Exception:
            pass     # no colour-management support or a broken profile: fall back to the raw values
    return im.convert("RGB")


def load_rgb(path_or_image, max_side=512):
    """Open a photo (EXIF rotation applied) and shrink it to <= max_side px, like the dashboard."""
    from PIL import Image, ImageOps
    im = path_or_image if hasattr(path_or_image, "size") else Image.open(path_or_image)
    im = ImageOps.exif_transpose(im)
    im = to_srgb(im)
    W, H = im.size
    sc = min(1.0, max_side / max(W, H))
    if sc < 1:
        im = _resize(im, (js_round(W * sc), js_round(H * sc)))
    return im


def guide_box(w, h, frac=0.6):
    s = js_round(frac * min(w, h))
    return (w - s) >> 1, (h - s) >> 1, s, s


def prepare_region(im, region="field", size=None):
    """PIL image (<=512 px) -> analysis array. region: field (below horizon) | whole | box (centre 60 %)."""
    size = size or DEFAULT_CONFIG["analysisSize"]
    w, h = im.size
    if region == "field":
        hy = max(0, min(h - 16, js_round(detect_horizon(np.asarray(im)))))
        x, y, gw, gh = 0, hy, w, h - hy
    elif region == "box":
        x, y, gw, gh = guide_box(w, h)
    else:
        x, y, gw, gh = 0, 0, w, h
    sc = size / max(gw, gh)
    crop = im.crop((x, y, x + gw, y + gh))
    return np.asarray(_resize(crop, (js_round(gw * sc), js_round(gh * sc)))), (x, y, gw, gh)


def analyze_live(path_or_image, user_cfg=None):
    """A camera frame (or photo) analysed the way the live page does: guide box + field below the horizon, combined."""
    im = load_rgb(path_or_image)
    size = merge_config(DEFAULT_CONFIG, user_cfg)["analysisSize"]
    box = analyze_frame(prepare_region(im, "box", size)[0], user_cfg)
    field = analyze_frame(prepare_region(im, "field", size)[0], user_cfg)
    return combine_views(box, field)


def analyze_photo(path_or_image, region="field", user_cfg=None):
    """Photo file (or PIL image) -> result dict, prepared exactly like the dashboard card."""
    im = load_rgb(path_or_image)
    arr, rect = prepare_region(im, region, merge_config(DEFAULT_CONFIG, user_cfg)["analysisSize"])
    r = analyze_frame(arr, user_cfg)
    r["region"] = {"mode": region, "x": rect[0], "y": rect[1], "w": rect[2], "h": rect[3], "image": list(im.size)}
    return r


def summary(r):
    """One readable block of text for a result."""
    lines = [f"{display_label(r)}" + (f" · {stage_name(r['vote'], r['stage'])}" if r["vote"] != "none" else ""),
             f"  reason : {r['reason']}"]
    if r["usable"]:
        for k, c in r["crops"].items():
            st = " · ".join(f"{s} {v}" for s, v in c["stages"].items())
            lines.append(f"  {k:8s}: {r['scores'][k]:.3f}  ({st})")
        lines.append("  measured: " + " · ".join(f"{k} {v}" for k, v in r["measurements"].items()))
    q = r["quality"]
    lines.append("  quality : " + " ".join(f"{k} {v:.3f}" for k, v in q.items()) + f"  ({r['ms']} ms)")
    return "\n".join(lines)


if __name__ == "__main__":
    import sys
    if len(sys.argv) < 2:
        print("usage: python crop_rules.py photo.jpg [field|whole|box]   (or run check_photos.py)")
    else:
        print(summary(analyze_photo(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "field")))
