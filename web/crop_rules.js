/* =====================================================================
   crop_rules.js – deterministic wheat / mustard rules for live preview
   ---------------------------------------------------------------------
   No training, no model files, no network. Pure functions over an RGBA
   pixel buffer, so the same code runs in the browser (camera preview,
   recorded clips, still images) and in Node (synthetic tests).

   Every threshold below is a PROVISIONAL, hand-set starting point. It has
   only been checked on synthetic frames. Tune it on real field footage.
   A rule score is NOT a calibrated probability.

   Colour maths (HSV, ExG on chromatic coordinates) follows the mentor's
   "Land Categorisation Detection Model.html" prepare() function.
   ===================================================================== */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CropRules = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const RULES_VERSION = "1.2.0-provisional";

  /* ------------------------------------------------------------------ */
  /* Configuration (all tunable)                                         */
  /* ------------------------------------------------------------------ */
  const DEFAULT_CONFIG = {
    analysisSize: 224,            // guide-box crop is resampled to this many px (longest side)
    quality: {
      minMeanLuma: 0.10,          // darker → underexposed
      maxMeanLuma: 0.90,          // brighter → overexposed
      maxClipFrac: 0.30,          // share of pixels crushed to black or blown to white
      minContrast: 0.035,         // std of luma; below = featureless (wall, sky, lens cap)
      minSharpness: 0.12,         // var(Laplacian)/var(luma); below = blurred / moving
      minPlantFrac: 0.15,         // share of green / yellow / straw pixels in the box
      minSharpTop: 0.15           // v1.0: OR the 4 sharpest of 4 x 4 tiles are sharp (close-up in front of a soft background)
    },
    // v1.0 COLOUR SECOND LOOK: an Uncertain frame that shows fog / haze, dim light or faded colour is analysed once more after
    // removing the haze offset, stretching to the white point and restoring saturation. Normal frames are never re-coloured.
    colourFix: { enabled: true, minHaze: 0.20, maxWhite: 0.65, maxSat95: 0.55, minRange: 0.20, satTarget: 0.85, maxSatGain: 1.6 },
    // v1.0 LEAF-STAGE HINT (no vote): say why a green field without flowers or ears stays Uncertain
    leafHint: { minGreen: 0.50, maxPetal: 0.03 },
    mustard: {
      hueMin: 48, hueMax: 64,     // lemon-yellow petals (degrees). v0.3: was 45–68; narrowed on 65 Commons photos
      satMin: 0.50,               // petals are strongly saturated; straw / ripe wheat is not
      valMinAbs: 0.40,            // absolute floor on brightness. v0.3: was 0.25 (dull soil / straw passed)
      valRel: 0.60,               // …and ≥ 60 % of the 95th-percentile brightness (exposure-relative)
      minBlobArea: 5,             // px at analysisSize; smaller = noise
      maxClusterFrac: 0.06,       // a single flower cluster should not exceed 6 % of the box
      maxElongation: 3.5,         // flower clusters are roundish, not strips
      minFill: 0.25,              // area / bounding-box area
      minClusterWidth: 2.5,       // px; thinner yellow fragments are straw / leaf edges, not flowers
      bigBlobMinTexture: 0.18,    // a large yellow region counts only if it is internally textured (petals)
      minClusters: 4,             // the KEY cue: several separate flower-like clusters
      fullYellowFrac: 0.03,       // yellow share that earns full colour support
      // v0.4: the clusters TOGETHER must look like petals – vivid on average OR clearly brighter than
      // their surroundings. Sunlit yellow-green wheat / barley / rye ears also form clusters, but they are
      // duller and blend in. Tuned on 2/3 of 217 Commons photos (batch 1 + 2), checked on the other 1/3.
      vividSat: 0.72,             // mean saturation of all cluster pixels
      vividLift: 0.10,            // …or mean (luma − local mean luma) of all cluster pixels
      liftRadiusFrac: 0.03,       // local-mean window for the lift (fraction of size)
      // v0.8 GRASS CHECK: dull clusters (mean saturation < maxClusterSat) in an upright grass canopy
      // (parallelIndex >= minParallel) are sunlit wheat / barley ears, not mustard petals → capped
      grassVeto: { minParallel: 0.30, maxClusterSat: 0.70, cap: 0.35 }
    },
    wheat: {
      localRadiusFrac: 0.06,      // window for "brighter than surroundings" (fraction of size)
      localDelta: 0.015,          // how much brighter than the local mean
      minArea: 80,                // px at analysisSize
      minLength: 25,              // px (~11 % of the box); shorter heads are too far away to measure
      maxAreaFrac: 0.12,
      minElongation: 2.5,         // length / width of a grain head
      maxElongation: 14,
      minWidth: 4,                // px; thinner = leaf edge or awn, not a head
      minRectFill: 0.45,          // area / (length × width); low = branched / curved leaves
      minPeriodicity: 0.25,       // autocorrelation peak of the profile along the head axis (spikelets)
      lagPerWidth: [0.3, 1.2],    // spikelet spacing must scale with head width (period / width)
      minProfileStd: 0.012,
      minHeads: 2,                // heads with repeated structure that earn full KEY support
      singleHeadMinLength: 40,    // px (PCA length, ~18 % of the box); a LONE head must be this long to count
      loneHeadMaxFlowers: 8,      // v0.6.1: ONE head among ≥ this many mustard flower clusters is a mustard stem with
                                  // pods (pods repeat like spikelets) – it scores at most singleHeadMaxScore
      singleHeadMaxScore: 0.35,   // v0.5: a lone short head scores at most this – below decision.rivalMax, so one
                                  // stray leaf / stem read as a "head" can no longer block a clear mustard vote (was 0.5)
      // v0.7 BROAD-LEAF VETO: grain heads need a grass canopy (parallel blades). In a broad-leaf canopy
      // (parallelIndex < maxParallel) that is not a ripe golden field, "heads" are stems, pods or fence wires.
      leafVeto: { maxParallel: 0.18, maxGolden: 0.30 },
      // v1.1 SPARSE-HEAD VETO: a wheat close-up shows many ears; one or two elongated shapes in a frame with almost no
      // head texture (headDensity < minHeadDensity per 10k px) are pods, stems or a flower spike, not wheat ears. Ripe golden frames
      // (goldenCover >= leafVeto.maxGolden) are exempt, like the leaf veto.
      sparseVeto: { minHeadDensity: 1.4 },
      // v1.2 CROSSING-STRAND VETO: green mustard pods are thin strands pointing every way; wheat ears and blades mostly share
      // one direction. Elongated shapes in a view with low strandAlignment and green plants around the yellow are pods or stems.
      strandVeto: { cell: 6, minEnergy: 0.02, minCellCoherence: 0.60, maxAlignment: 0.55, minGreenRing: 0.20,
                    cap: 0.45 },   // too low to say wheat, but still above decision.rivalMax: "not ears" is no evidence FOR mustard
      // v0.8 WHEAT IDENTITY CHECK W1 (WHEAT_CHECKS.md): golden + edges mostly lying flat → cut straw (stubble)
      stubble: { minGolden: 0.50, maxVertical: 0.40 }
    },
    field: {                      // FIELD-VIEW and growth-stage cues (whole field region, not one plant)
      textureGrad: 0.15,          // gradient magnitude counted as "textured"
      goldHue: [25, 52], goldSat: [0.18, 0.65], goldValMin: 0.30,   // ripe cereal / straw gold
      brownHue: [10, 45], brownValMax: 0.30,                        // dark dry pods / stems
      tensorRadius: 3,            // structure-tensor window (orientation coherence)
      smallHead: { minArea: 8, minLength: 6, maxLength: 30, minElongation: 2.2, minWidth: 1.5, localDelta: 0.06 },
      mustardFlowerField: { minPetalCover: 0.12, minPetalTexture: 0.15, minPetalSat: 0.76 },   // v0.4: sat was 0.55 (ripe barley passed)
      // v0.7 SPARSE FLOWERS (early bloom / seen from a distance): many tiny lemon-yellow specks spread over a broad-leaf canopy
      mustardSparse: { hue: [38, 62], satMin: 0.40, liftRadius: 3, minLift: 0.04, maxSpeckArea: 40, grid: 4,
        minDensity: 25, fullDensity: 75, minSpread: 0.70, speckHue: [53.5, 58.0],
        maxParallel: 0.15, maxBigYellow: 0.02, minPlantCover: 0.50 },
      wheatRipeField: { minGoldenCover: 0.45, maxPetalCover: 0.03, minHeadDensity: 10, minCoherence: 0.40,   // v0.3: coherence was 0.30 (golden stubble passed)
        uprightMinHeads: 6, uprightMinVertical: 0.55 },   // v0.8: OR standing (upright) golden stalks with some heads
      // v0.8 GREEN CEREAL CANOPY: upright, parallel green blades (before the ears ripen)
      wheatVegetative: { enabled: true, minGreenCover: 0.30, minParallel: 0.40, minVertical: 0.60, maxPetalCover: 0.03 },
      // v0.9 YELLOW-GREEN EARS: upright, parallel canopy whose yellow is DULL (failed the petal-vividness test) and that
      // has grain-head texture → heading / ripening cereal. The same canopy caps the "flat yellow" mustard stage.
      wheatHeading: { enabled: true, minPlantCover: 0.30, minParallel: 0.40, minVertical: 0.60, minHeadDensity: 6, maxPetalCover: 0.30, mustardCap: 0.35 },
      // Stages below are MEASURED but switched off until real photos give thresholds (see calibration report).
      mustardVegetative: { enabled: false, minGreenCover: 0.5, minBroadLeaf: 0.55, maxCoherence: 0.30 },
      mustardMature: { enabled: false, minBrownCover: 0.35, maxCoherence: 0.25, maxGoldenCover: 0.35 }
    },
    // v0.6 MUSTARD IDENTITY CHECKS (see MUSTARD_CHECKS.md). Yellow alone never makes mustard: a frame is
    // "Likely mustard" only if NO check below fails; a failed check caps the mustard score at identity.cap.
    identity: {
      broadYellow: { hue: [15, 70], satMin: 0.45 },   // any yellow / orange flower colour (brightness floor = petal floor)
      disc: {                                         // check 1: dark seed disc ringed by yellow rays (sunflower, niger)
        lumaMax: 0.32, hue: [8, 50], satMin: 0.35,    // dark BROWN centre (shadow gaps are grey / dark green)
        ringHue: [35, 66], ringSat: 0.65, ringVal: 0.45,
        minArea: 4, maxAreaFrac: 0.08, maxElongation: 1.8, minFill: 0.5,
        innerRadius: 1.7, minInnerCover: 0.75,        // ≥ 75 % of a circle at 1.7 × disc radius is yellow …
        outerRadius: 3.5, maxOuterCover: 0.85,        // … but the flower ENDS: ≤ 85 % at 3.5 × (a dense carpet does not end)
        maxDiscs: 2                                   // 3 or more ringed discs → not mustard
      },
      size: { minAreaFrac: 0.15, maxElongation: 1.5, minFill: 0.6, maxTexture: 0.18 },  // check 2: one big smooth round head
      rays: { minAreaFrac: 0.05, maxElongation: 1.6, radiusFrac: 0.8, samples: 64, minOrder: 6, maxOrder: 24, minPower: 0.25 }, // check 3
      tone: { orangeHueMax: 45, maxOrangeShare: 0.60, minYellowFrac: 0.005,               // check 4 (pale petals: mustard.vividSat)
        hueSatMin: 0.65, minFlowerHue: 49, minHueFrac: 0.005 },                           // 4b (v0.7): median hue of vivid yellow
      carpet: { grid: 4, cellMin: 0.02, minOccupancy: 0.5 },                              // check 5 (field view)
      // check 6 = fine texture: mustard.minClusters / field.mustardFlowerField.minPetalTexture (unchanged)
      context: { radius: 3, minGreenRing: 0.02, texturedPetals: 0.5 },                    // check 7
      warm: { satMin: 0.30, valMin: 0.25, maxShare: 0.50 },                               // check 8: hue ≤ 40° or ≥ 340°
      cap: 0.35
    },
    // v1.1 STRAW VETO: sunflower plants carry big green leaves; "discs" in a straw-coloured frame with almost no green
    // (goldenCover >= minGolden and greenCover < maxGreen) are shadows between ripe cereal ears.
    sunflower: { minDiscs: 4, fullDiscs: 16, strawVeto: { minGolden: 0.15, maxGreen: 0.08 } },
    decision: {
      accept: 0.60,               // a crop score at or above this is a vote for that crop…
      rivalMax: 0.40              // …only if every other crop scores below this
    },
    vote: {
      window: 5,                  // last N analysed frames
      need: 4,                    // N-of-window votes required to show a crop label
      keep: 3,                    // v0.5: a label ALREADY shown stays while it has this many votes and the latest frame
                                  // is usable (hand shake / one undecided frame); a blurred or empty frame still clears it
      staleMs: 1500,              // no analysed frame for this long → clear label
      fastFrames: 3, fastScore: 0.85   // v0.9: 3 frames in a row, each scoring ≥ 0.85, also confirm
    }
  };

  function mergeConfig(base, over) {
    const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
    if (!over) return out;
    for (const k of Object.keys(over)) {
      const v = over[k];
      out[k] = v && typeof v === "object" && !Array.isArray(v) && base[k] && typeof base[k] === "object"
        ? mergeConfig(base[k], v) : v;
    }
    return out;
  }

  const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
  const soft = (x, full) => clamp01(full > 0 ? x / full : 0);

  /* ------------------------------------------------------------------ */
  /* Shared per-frame context (computed once, used by every crop rule)    */
  /* ------------------------------------------------------------------ */
  function computeContext(img) {
    const { data, width: w, height: h } = img, n = w * h;
    const H = new Float32Array(n), S = new Float32Array(n), V = new Float32Array(n);
    const Y = new Float32Array(n), exg = new Float32Array(n);
    const vh = new Uint32Array(256);
    let sumY = 0, sumY2 = 0, clip = 0;
    for (let i = 0; i < n; i++) {
      const r = data[4 * i] / 255, g = data[4 * i + 1] / 255, b = data[4 * i + 2] / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), df = mx - mn;
      V[i] = mx; S[i] = mx > 0 ? df / mx : 0;
      let hu = 0;
      if (df > 0) {
        if (mx === r) hu = 60 * (g - b) / df; else if (mx === g) hu = 60 * (b - r) / df + 120; else hu = 60 * (r - g) / df + 240;
        if (hu < 0) hu += 360;
      }
      H[i] = hu;
      const y = 0.299 * r + 0.587 * g + 0.114 * b; Y[i] = y; sumY += y; sumY2 += y * y;
      if (y < 0.03 || y > 0.97) clip++;
      const t = r + g + b + 1e-6; exg[i] = (2 * g - r - b) / t;
      vh[Math.min(255, (mx * 255) | 0)]++;
    }
    const meanY = sumY / n, varY = Math.max(0, sumY2 / n - meanY * meanY);
    let acc = 0, vP95 = 1; for (let k = 0; k < 256; k++) { acc += vh[k]; if (acc >= 0.95 * n) { vP95 = k / 255; break; } }

    // Sobel gradient magnitude and Laplacian on luma
    const mag = new Float32Array(n), GX = new Float32Array(n), GY = new Float32Array(n);
    let lapS = 0, lapS2 = 0, lapN = 0;
    // v1.0: Laplacian variance per tile of a 4 x 4 grid over the interior pixels
    const hh = Math.max(0, h - 2), ww = Math.max(0, w - 2), tS = new Float64Array(16), tS2 = new Float64Array(16), tN = new Float64Array(16);
    const tCol = new Int32Array(Math.max(1, ww)), tRow = new Int32Array(Math.max(1, hh));
    for (let g = 0; g < 4; g++) {
      for (let x = Math.floor(g * ww / 4); x < Math.floor((g + 1) * ww / 4); x++) tCol[x] = g;
      for (let y = Math.floor(g * hh / 4); y < Math.floor((g + 1) * hh / 4); y++) tRow[y] = g;
    }
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = (Y[i - w + 1] + 2 * Y[i + 1] + Y[i + w + 1]) - (Y[i - w - 1] + 2 * Y[i - 1] + Y[i + w - 1]);
      const gy = (Y[i + w - 1] + 2 * Y[i + w] + Y[i + w + 1]) - (Y[i - w - 1] + 2 * Y[i - w] + Y[i - w + 1]);
      mag[i] = Math.sqrt(gx * gx + gy * gy); GX[i] = gx; GY[i] = gy;
      const L = 4 * Y[i] - Y[i - 1] - Y[i + 1] - Y[i - w] - Y[i + w];
      lapS += L; lapS2 += L * L; lapN++;
      const t = tRow[y - 1] * 4 + tCol[x - 1]; tS[t] += L; tS2[t] += L * L; tN[t]++;
    }
    const lapVar = lapN ? lapS2 / lapN - (lapS / lapN) ** 2 : 0;
    const tv = []; for (let t = 0; t < 16; t++) tv.push(tN[t] ? tS2[t] / tN[t] - (tS[t] / tN[t]) ** 2 : 0);
    tv.sort((a, b) => b - a);
    const lapTop = lapN ? (tv[0] + tv[1] + tv[2] + tv[3]) / 4 : 0;

    // vegetation / straw / flower share (anything a crop could be made of)
    let plant = 0;
    for (let i = 0; i < n; i++) {
      const isGreen = exg[i] > 0.04 && V[i] > 0.08;
      const isYellowish = H[i] >= 20 && H[i] <= 75 && S[i] >= 0.18 && V[i] >= 0.2;
      if (isGreen || isYellowish) plant++;
    }
    return {
      w, h, n, H, S, V, Y, exg, mag, GX, GY, vP95,
      stats: {
        meanLuma: meanY, contrast: Math.sqrt(varY), clipFrac: clip / n,
        sharpness: lapVar / (varY + 1e-6), sharpTop: lapTop / (varY + 1e-6), plantFrac: plant / n
      }
    };
  }

  /* ------------------------------------------------------------------ */
  /* Generic helpers: connected components + shape measurements          */
  /* ------------------------------------------------------------------ */
  function components(mask, w, h, minArea) {
    const n = w * h, seen = new Uint8Array(n), stack = new Int32Array(n), blobs = [];
    const pix = new Int32Array(n); let pixTop = 0;
    for (let s = 0; s < n; s++) {
      if (!mask[s] || seen[s]) continue;
      let sp = 0; stack[sp++] = s; seen[s] = 1;
      const start = pixTop;
      let a = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
      while (sp) {
        const i = stack[--sp], x = i % w, y = (i / w) | 0;
        pix[pixTop++] = i; a++; sx += x; sy += y; sxx += x * x; syy += y * y; sxy += x * y;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const j = yy * w + xx; if (mask[j] && !seen[j]) { seen[j] = 1; stack[sp++] = j; }
        }
      }
      if (a < minArea) { pixTop = start; continue; }
      const mx = sx / a, my = sy / a;
      const cxx = sxx / a - mx * mx, cyy = syy / a - my * my, cxy = sxy / a - mx * my;
      const tr = (cxx + cyy) / 2, dt = Math.sqrt(((cxx - cyy) / 2) ** 2 + cxy * cxy);
      const l1 = tr + dt, l2 = Math.max(tr - dt, 1 / 12);
      const length = Math.sqrt(12 * l1), width = Math.sqrt(12 * l2);   // uniform-bar equivalent
      blobs.push({
        area: a, cx: mx, cy: my, x0, x1, y0, y1,
        fill: a / ((x1 - x0 + 1) * (y1 - y0 + 1)),
        length, width, elongation: length / width, angle: 0.5 * Math.atan2(2 * cxy, cxx - cyy),
        pix: pix.subarray(start, pixTop)
      });
    }
    return blobs;
  }

  function boxMean(src, w, h, r) {   // integral-image box filter
    const I = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += src[y * w + x]; I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row; } }
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const xa = Math.max(0, x - r), xb = Math.min(w, x + r + 1), ya = Math.max(0, y - r), yb = Math.min(h, y + r + 1);
      out[y * w + x] = (I[yb * (w + 1) + xb] - I[ya * (w + 1) + xb] - I[yb * (w + 1) + xa] + I[ya * (w + 1) + xa]) / ((xb - xa) * (yb - ya));
    }
    return out;
  }

  function morph(mask, w, h, erode) {  // 3×3 erosion or dilation
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = erode ? 1 : 0;
      for (let dy = -1; dy <= 1 && v === (erode ? 1 : 0); dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        const m = xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : mask[yy * w + xx];
        if (erode && !m) { v = 0; break; } if (!erode && m) { v = 1; break; }
      }
      out[y * w + x] = v;
    }
    return out;
  }

  /* Repeated structure along a blob's main axis: average luma across the
     blob's width, detrend, and take the strongest autocorrelation peak
     after the first zero crossing (spikelets repeat; a leaf blade is smooth). */
  function axisPeriodicity(ctx, b, mask) {
    const { Y, w, h } = ctx, ux = Math.cos(b.angle), uy = Math.sin(b.angle), vx = -uy, vy = ux;
    const half = 0.45 * b.length, offs = [-0.25 * b.width, 0, 0.25 * b.width], prof = [];
    for (let t = -half; t <= half; t += 1) {
      let s = 0, c = 0;
      for (const o of offs) {
        const x = Math.round(b.cx + t * ux + o * vx), y = Math.round(b.cy + t * uy + o * vy);
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const i = y * w + x; if (!mask[i]) continue; s += Y[i]; c++;
      }
      if (c) prof.push(s / c);
    }
    const L = prof.length; if (L < 12) return { periodicity: 0, std: 0 };
    const win = Math.max(5, Math.round(1.5 * b.width)) | 1, hw = win >> 1, d = new Float64Array(L);
    for (let i = 0; i < L; i++) { let s = 0, c = 0; for (let j = i - hw; j <= i + hw; j++) if (j >= 0 && j < L) { s += prof[j]; c++; } d[i] = prof[i] - s / c; }
    let m = 0; for (const v of d) m += v; m /= L;
    let v0 = 0; for (let i = 0; i < L; i++) { d[i] -= m; v0 += d[i] * d[i]; }
    const std = Math.sqrt(v0 / L); if (v0 <= 0) return { periodicity: 0, std };
    // fundamental period = FIRST local maximum after the first zero crossing
    // (the global maximum can be a 2× / 3× harmonic)
    const maxLag = Math.floor(L / 3), ac = new Float64Array(maxLag + 2);
    for (let k = 1; k <= maxLag + 1 && k < L; k++) { let s = 0; for (let i = 0; i + k < L; i++) s += d[i] * d[i + k]; ac[k] = (s / (L - k)) / (v0 / L); }
    let k = 1; while (k <= maxLag && ac[k] > 0) k++;          // walk to the zero crossing
    for (; k <= maxLag; k++) if (ac[k] > 0 && ac[k] >= ac[k - 1] && ac[k] >= ac[k + 1]) return { periodicity: ac[k], std, lag: k };
    return { periodicity: 0, std, lag: 0 };
  }

  /* ------------------------------------------------------------------ */
  /* Close-up cues (one plant fills the box)                             */
  /* ------------------------------------------------------------------ */
  function mustardCloseup(ctx, c, shared) {
    const { H, S, V, mag, w, h, n } = ctx;
    const vThr = Math.max(c.valMinAbs, c.valRel * ctx.vP95);
    const ym = new Uint8Array(n); let yc = 0, satSum = 0;
    for (let i = 0; i < n; i++) if (H[i] >= c.hueMin && H[i] <= c.hueMax && S[i] >= c.satMin && V[i] >= vThr) { ym[i] = 1; yc++; satSum += S[i]; }
    shared.mustardMask = ym;
    shared.mustardClusters = 0;
    const blobs = components(ym, w, h, c.minBlobArea), clusters = [];
    const lift = blobs.length ? boxMean(ctx.Y, w, h, Math.max(2, Math.round(c.liftRadiusFrac * Math.max(w, h)))) : null;
    let big = 0;
    for (const b of blobs) {
      if (b.area <= c.maxClusterFrac * n) {
        if (b.elongation <= c.maxElongation && b.fill >= c.minFill && b.width >= c.minClusterWidth) clusters.push(b);
      } else {      // large yellow region: a close-up flower head is internally textured; a painted wall is not
        let tex = 0; for (const i of b.pix) if (mag[i] > 0.25) tex++;
        if (tex / b.area >= c.bigBlobMinTexture) { clusters.push(b); big++; }
      }
    }
    // the clusters together must look like petals: vivid on average OR clearly brighter than their surroundings
    let ca = 0, cs = 0, cl = 0;
    for (const b of clusters) { ca += b.area; for (const i of b.pix) { cs += S[i]; cl += ctx.Y[i] - lift[i]; } }
    const aggSat = ca ? cs / ca : 0, aggLift = ca ? cl / ca : 0;
    const dull = clusters.length + big >= c.minClusters && !(aggSat >= c.vividSat || aggLift >= c.vividLift);
    const nCl = dull ? 0 : clusters.length + big;   // a textured close-up flower head counts double
    shared.mustardClusters = nCl;
    shared.mustardDull = dull;
    const yellowFrac = yc / n, meanSat = yc ? satSum / yc : 0;
    const key = soft(nCl, c.minClusters);
    let score = 0.55 * key + 0.2 * soft(yellowFrac, c.fullYellowFrac) + 0.25 * clamp01((meanSat - c.satMin) / 0.2);
    if (nCl < c.minClusters) score = Math.min(score, 0.35);  // yellow colour alone can neither reach "accept" nor veto another crop
    if (yc === 0) score = 0;
    return {
      score, key,
      reason: nCl >= c.minClusters ? `Yellow flower clusters visible (${nCl})`
        : dull ? "Yellow-green clusters, but too dull / not standing out for flowers (wheat or barley ears?)"
        : yc && nCl ? `Only ${nCl} yellow flower cluster${nCl === 1 ? "" : "s"} – step back so several flower heads fit in the box`
        : yc ? "Some yellow, but not enough separate flower clusters" : "",
      evidence: { clusters: nCl, yellowFrac: +yellowFrac.toFixed(4), meanSat: +meanSat.toFixed(3), clusterSat: +aggSat.toFixed(3), clusterLift: +aggLift.toFixed(3) },
      boxes: (dull ? [] : clusters).map(b => ({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 }))
    };
  }

  function wheatCloseup(ctx, c, shared) {
    const { Y, H, S, V, w, h, n } = ctx, ym = shared.mustardMask || new Uint8Array(n);
    const r = Math.max(3, Math.round(c.localRadiusFrac * Math.max(w, h)));
    const lm = boxMean(Y, w, h, r);
    let cand = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const colourOk = (H[i] >= 20 && H[i] <= 140 && S[i] >= 0.08 && V[i] >= 0.15) && !ym[i];
      if (colourOk && Y[i] - lm[i] >= c.localDelta) cand[i] = 1;
    }
    cand = morph(morph(cand, w, h, true), w, h, false);       // opening removes awns / thin leaf edges
    const blobs = components(cand, w, h, c.minArea), heads = [], elong = [];
    let hueS = 0, hueC = 0;
    for (const b of blobs) {
      if (b.area > c.maxAreaFrac * n) continue;
      if (b.elongation < c.minElongation || b.elongation > c.maxElongation || b.width < c.minWidth || b.length < c.minLength) continue;
      if (b.area / (b.length * b.width) < c.minRectFill) continue;
      elong.push(b);
      const p = axisPeriodicity(ctx, b, cand);
      b.periodicity = p.periodicity;
      const rel = p.lag / b.width; b.relLag = rel;
      if (p.periodicity >= c.minPeriodicity && p.std >= c.minProfileStd && rel >= c.lagPerWidth[0] && rel <= c.lagPerWidth[1]) {
        heads.push(b); for (const i of b.pix) { hueS += H[i]; hueC++; }
      }
    }
    const key = soft(heads.length, c.minHeads);
    const hueMean = hueC ? hueS / hueC : 0, colour = hueC && hueMean >= 25 && hueMean <= 120 ? 1 : 0;
    let score = 0.6 * key + 0.25 * soft(elong.length, 3) + 0.15 * colour;
    if (heads.length < 1) score = Math.min(score, 0.45);    // shape without repeated structure is not enough
    if (heads.length === 1 && heads[0].length < c.singleHeadMinLength) score = Math.min(score, c.singleHeadMaxScore);   // one small candidate is too weak
    const stem = heads.length === 1 && (shared.mustardClusters || 0) >= c.loneHeadMaxFlowers;   // v0.6.1
    if (stem) score = Math.min(score, c.singleHeadMaxScore);
    return {
      score, key,
      reason: stem ? "One elongated shape among many mustard flowers – likely a mustard stem with pods, not a wheat ear" : heads.length ? `Elongated grain head${heads.length > 1 ? "s" : ""} visible (${heads.length})`
        : elong.length ? "Elongated shapes, but no repeated grain structure" : "",
      evidence: { heads: heads.length, elongated: elong.length, headHue: +hueMean.toFixed(1) },
      boxes: (stem ? [] : heads).map(b => ({ cx: b.cx, cy: b.cy, angle: b.angle, length: b.length, width: b.width, periodicity: +b.periodicity.toFixed(3), lagPerWidth: +b.relLag.toFixed(2) }))
    };
  }
  /* ------------------------------------------------------------------ */
  /* Field-view and growth-stage measurements (computed once per frame). */
  /* Every value is reported, so labelled photos can set the thresholds. */
  /* ------------------------------------------------------------------ */
  function measure(ctx, cfg, shared) {
    const { H, S, V, exg, mag, GX, GY, Y, w, h, n } = ctx, mc = cfg.mustard, f = cfg.field;
    const vThr = Math.max(mc.valMinAbs, mc.valRel * ctx.vP95);
    const green = new Uint8Array(n), plant = new Uint8Array(n);
    let pc = 0, psat = 0, ptex = 0, gold = 0, brown = 0, gc = 0, pl = 0;
    for (let i = 0; i < n; i++) {
      let isP = false;
      if (H[i] >= mc.hueMin && H[i] <= mc.hueMax && S[i] >= mc.satMin && V[i] >= vThr) { isP = true; pc++; psat += S[i]; if (mag[i] > f.textureGrad) ptex++; }
      else if (H[i] >= f.goldHue[0] && H[i] <= f.goldHue[1] && S[i] >= f.goldSat[0] && S[i] <= f.goldSat[1] && V[i] >= f.goldValMin) { isP = true; gold++; }
      else if (H[i] >= f.brownHue[0] && H[i] <= f.brownHue[1] && S[i] >= 0.12 && V[i] >= 0.08 && V[i] < f.brownValMax) { isP = true; brown++; }
      if (exg[i] > 0.05 && V[i] > 0.08 && H[i] >= 65 && H[i] <= 170) { green[i] = 1; gc++; isP = true; }   // ExG alone also fires on straw-yellow
      if (isP) { plant[i] = 1; pl++; }
    }
    // broad leaves survive two 3×3 erosions; grass-like wheat blades do not
    const er = morph(morph(green, w, h, true), w, h, true); let gk = 0; for (let i = 0; i < n; i++) gk += er[i];
    // local orientation coherence (structure tensor) over plant pixels, energy-weighted
    const r = f.tensorRadius, gxx = new Float32Array(n), gyy = new Float32Array(n), gxy = new Float32Array(n);
    for (let i = 0; i < n; i++) { gxx[i] = GX[i] * GX[i]; gyy[i] = GY[i] * GY[i]; gxy[i] = GX[i] * GY[i]; }
    const Jxx = boxMean(gxx, w, h, r), Jyy = boxMean(gyy, w, h, r), Jxy = boxMean(gxy, w, h, r);
    let cs = 0, es = 0, vx = 0, mg = 0;
    for (let i = 0; i < n; i++) {
      if (!plant[i]) continue;
      const e = Jxx[i] + Jyy[i]; if (e <= 1e-6) continue;
      cs += Math.sqrt((Jxx[i] - Jyy[i]) ** 2 + 4 * Jxy[i] * Jxy[i]); es += e; vx += Jxx[i]; mg += mag[i];
    }
    // density of small bright elongated blobs (grain heads seen from a distance)
    const sh = f.smallHead, lr = Math.max(3, Math.round(cfg.wheat.localRadiusFrac * Math.max(w, h))), lm = boxMean(Y, w, h, lr);
    const ym = shared.mustardMask, cand = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (plant[i] && !(ym && ym[i]) && Y[i] - lm[i] >= sh.localDelta) cand[i] = 1;
    let heads = 0;
    for (const b of components(cand, w, h, sh.minArea))
      if (b.length >= sh.minLength && b.length <= sh.maxLength && b.elongation >= sh.minElongation && b.width >= sh.minWidth) heads++;
    // v0.7 parallel index: how much of the edge energy shares ONE direction (doubled-angle resultant).
    // Grass blades and grain heads run parallel (wheat ~0.3), broad leaves point every way (mustard ~0.09).
    let sxx = 0, syy = 0, sxy = 0;
    for (let i = 0; i < n; i++) if (plant[i]) { sxx += GX[i] * GX[i]; syy += GY[i] * GY[i]; sxy += GX[i] * GY[i]; }
    const et = sxx + syy, par = et > 1e-9 ? Math.hypot(sxx - syy, 2 * sxy) / et : 0;
    // v1.2 strand alignment: in each small cell with one clear edge direction take that direction (doubled angle);
    // the length of the mean direction is 1 when all strands are parallel and near 0 when they cross at every angle.
    const sv = cfg.wheat.strandVeto, cc = sv.cell; let ax = 0, ay = 0, nd = 0;
    for (let y0 = 0; y0 + cc <= h; y0 += cc) for (let x0 = 0; x0 + cc <= w; x0 += cc) {
      let cxx = 0, cyy = 0, cxy = 0;
      for (let y = y0; y < y0 + cc; y++) for (let i = y * w + x0, e = i + cc; i < e; i++) { cxx += GX[i] * GX[i]; cyy += GY[i] * GY[i]; cxy += GX[i] * GY[i]; }
      const ce = cxx + cyy, cd = cxx - cyy, c2 = 2 * cxy, cl = Math.sqrt(cd * cd + c2 * c2);
      if (ce >= sv.minEnergy * cc * cc && cl > sv.minCellCoherence * ce) { ax += cd / cl; ay += c2 / cl; nd++; }
    }
    const align = nd ? Math.hypot(ax, ay) / nd : 1;
    // v0.7 specks: tiny yellow dots brighter than their 7×7 surroundings (single mustard flowers far away)
    const sp = f.mustardSparse, slm = boxMean(Y, w, h, sp.liftRadius), spm = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (H[i] >= sp.hue[0] && H[i] <= sp.hue[1] && S[i] >= sp.satMin && Y[i] - slm[i] >= sp.minLift) spm[i] = 1;
    let nSmall = 0, sArea = 0, sHueSum = 0, bigY = 0; const cells = new Set();
    for (const b of components(spm, w, h, 1)) {
      if (b.area > sp.maxSpeckArea) { bigY += b.area; continue; }
      nSmall++; sArea += b.area;
      let hs = 0; for (const i of b.pix) hs += H[i]; sHueSum += hs;
      cells.add(Math.min(sp.grid - 1, Math.floor(b.cy * sp.grid / h)) * sp.grid + Math.min(sp.grid - 1, Math.floor(b.cx * sp.grid / w)));
    }
    const r4 = x => +x.toFixed(4);
    return {
      parallelIndex: r4(par), strandAlignment: r4(align), speckDensity: +(nSmall / (n / 10000)).toFixed(2),
      speckSpread: r4(cells.size / (sp.grid * sp.grid)), speckHue: +(sArea ? sHueSum / sArea : 0).toFixed(2), bigYellow: r4(bigY / n),
      petalCover: r4(pc / n), petalSat: r4(pc ? psat / pc : 0), petalTexture: r4(pc ? ptex / pc : 0),
      goldenCover: r4(gold / n), brownCover: r4(brown / n), greenCover: r4(gc / n), plantCover: r4(pl / n),
      broadLeaf: r4(gc ? gk / gc : 0), coherence: r4(es ? cs / es : 0), verticalIndex: r4(es ? vx / es : 0),
      headDensity: +(heads / (n / 10000)).toFixed(2), meanGradient: r4(pl ? mg / pl : 0),
      ...identityMeasure(ctx, cfg, shared)
    };
  }

  /* ------------------------------------------------------------------ */
  /* v0.6 Mustard identity measurements (the 8 checks, MUSTARD_CHECKS.md) */
  /* ------------------------------------------------------------------ */
  const ANG16 = Array.from({ length: 16 }, (_, k) => [Math.cos(2 * Math.PI * k / 16), Math.sin(2 * Math.PI * k / 16)]);
  function ringCover(mask, w, h, b, k) {     // share of 16 points on a circle of k × equivalent radius that are in mask
    const r = Math.sqrt(b.area / Math.PI); let hit = 0, tot = 0;
    for (const [c, s] of ANG16) {
      const x = Math.round(b.cx + k * r * c), y = Math.round(b.cy + k * r * s);
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      tot++; hit += mask[y * w + x];
    }
    return tot >= 12 ? hit / tot : -1;
  }
  /* Angular Fourier spectrum of luma on a circle around a flower centre:
     P_k = |Σ_j (Y_j − mean) e^(−2πi jk/N)|², order = argmax_k P_k, power = P_order / Σ_k P_k */
  function angularOrder(ctx, cx, cy, rad, N) {
    const { Y, w, h } = ctx, v = [];
    for (let j = 0; j < N; j++) {
      const a = 2 * Math.PI * j / N, x = Math.round(cx + rad * Math.cos(a)), y = Math.round(cy + rad * Math.sin(a));
      if (x < 0 || y < 0 || x >= w || y >= h) return { order: 0, power: 0 };
      v.push(Y[y * w + x]);
    }
    let m = 0; for (const x of v) m += x; m /= N;
    let best = 0, bestK = 0, tot = 0;
    for (let k = 1; k <= N / 2; k++) {
      let re = 0, im = 0;
      for (let j = 0; j < N; j++) { const a = 2 * Math.PI * j * k / N; re += (v[j] - m) * Math.cos(a); im -= (v[j] - m) * Math.sin(a); }
      const p = re * re + im * im; tot += p; if (p > best) { best = p; bestK = k; }
    }
    return { order: tot > 0 ? bestK : 0, power: tot > 0 ? best / tot : 0 };
  }
  function identityMeasure(ctx, cfg, shared) {
    const { H, S, V, Y, exg, mag, w, h, n } = ctx, I = cfg.identity, mc = cfg.mustard;
    const vThr = Math.max(mc.valMinAbs, mc.valRel * ctx.vP95);
    const broad = new Uint8Array(n), ring = new Uint8Array(n), dark = new Uint8Array(n);
    const by = I.broadYellow, d = I.disc;
    let nb = 0, nOr = 0, nSat = 0, nWarm = 0;
    for (let i = 0; i < n; i++) {
      if (H[i] >= by.hue[0] && H[i] <= by.hue[1] && S[i] >= by.satMin && V[i] >= vThr) { broad[i] = 1; nb++; if (H[i] < I.tone.orangeHueMax) nOr++; }
      if (H[i] >= d.ringHue[0] && H[i] <= d.ringHue[1] && S[i] >= d.ringSat && V[i] >= d.ringVal) ring[i] = 1;
      if (Y[i] < d.lumaMax && H[i] >= d.hue[0] && H[i] <= d.hue[1] && S[i] >= d.satMin) dark[i] = 1;
      if (S[i] >= I.warm.satMin && V[i] >= I.warm.valMin) { nSat++; if (H[i] <= 40 || H[i] >= 340) nWarm++; }
    }
    // 1 dark discs ringed by yellow rays, and the flower must end
    const discBoxes = [];
    for (const b of components(dark, w, h, d.minArea)) {
      if (b.elongation > d.maxElongation || b.fill < d.minFill || b.area > d.maxAreaFrac * n) continue;
      if (ringCover(ring, w, h, b, d.innerRadius) < d.minInnerCover) continue;
      const out = ringCover(ring, w, h, b, d.outerRadius);
      if (out < 0 || out > d.maxOuterCover) continue;
      discBoxes.push({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 });
    }
    shared.discBoxes = discBoxes;
    // 2 + 3 the largest yellow unit: one big smooth round head? many radial rays?
    let big = null; for (const b of components(broad, w, h, 5)) if (!big || b.area > big.area) big = b;
    let sizeFrac = 0, order = 0, power = 0;
    if (big) {
      const sz = I.size;
      let tex = 0; for (const i of big.pix) if (mag[i] > 0.25) tex++;
      if (big.area >= sz.minAreaFrac * n && big.elongation <= sz.maxElongation && big.fill >= sz.minFill && tex / big.area < sz.maxTexture) sizeFrac = big.area / n;
      const ry = I.rays;
      if (big.area >= ry.minAreaFrac * n && big.elongation <= ry.maxElongation) {
        const a = angularOrder(ctx, big.cx, big.cy, ry.radiusFrac * Math.sqrt(big.area / Math.PI), ry.samples); order = a.order; power = a.power;
      }
    }
    // 5 carpet evenness: share of grid cells with petal cover ≥ cellMin
    const pm = shared.mustardMask, G = I.carpet.grid; let occ = 0;
    for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++) {
      const ya = Math.floor(gy * h / G), yb = Math.floor((gy + 1) * h / G), xa = Math.floor(gx * w / G), xb = Math.floor((gx + 1) * w / G);
      let c = 0; for (let y = ya; y < yb; y++) for (let x = xa; x < xb; x++) c += pm[y * w + x];
      if (c >= I.carpet.cellMin * (yb - ya) * (xb - xa)) occ++;
    }
    // 4b median hue of the VIVID yellow only (sandy soil and straw are less saturated): mustard lemon ~58, golden/orange flowers < 49
    const tn = I.tone, hv = [];
    for (let i = 0; i < n; i++) if (H[i] >= by.hue[0] && H[i] <= by.hue[1] && S[i] >= tn.hueSatMin && V[i] >= vThr) hv.push(H[i]);
    const vh = Float64Array.from(hv).sort(), k = vh.length;
    const fHue = k === 0 ? 0 : k % 2 ? vh[k >> 1] : (vh[k / 2 - 1] + vh[k / 2]) / 2;
    // 7 plant context: green share of a 'radius'-px ring around the yellow
    let dil = broad; for (let k = 0; k < I.context.radius; k++) dil = morph(dil, w, h, false);
    let rn = 0, rg = 0;
    for (let i = 0; i < n; i++) if (dil[i] && !broad[i]) { rn++; if (exg[i] > 0.03 && V[i] > 0.08 && H[i] >= 65 && H[i] <= 170) rg++; }
    const r4 = x => +x.toFixed(4);
    return {
      yellowBroad: r4(nb / n), discs: discBoxes.length, bigHead: r4(sizeFrac), rayOrder: order, rayPower: r4(power),
      orangeShare: r4(nb ? nOr / nb : 0), flowerHue: +fHue.toFixed(2), vividYellow: r4(k / n), carpetOccupancy: r4(occ / (G * G)), greenRing: r4(rn ? rg / rn : 0), warmShare: r4(nSat ? nWarm / nSat : 0)
    };
  }
  /* Returns the FIRST failed identity check, or null when mustard passes all of them. */
  function mustardGate(m, cfg) {
    const I = cfg.identity;
    if (m.discs > I.disc.maxDiscs) return { check: "1-disc", reason: `Yellow flowers with dark centre discs (${m.discs}) – sunflower-like, not mustard` };
    if (m.bigHead > 0) return { check: "2-size", reason: "One large smooth yellow head – not small mustard flowers" };
    if (m.rayOrder >= I.rays.minOrder && m.rayOrder <= I.rays.maxOrder && m.rayPower >= I.rays.minPower)
      return { check: "3-petals", reason: `One large flower with ~${m.rayOrder} rays – daisy / sunflower-like, mustard has 4 petals` };
    if (m.yellowBroad >= I.tone.minYellowFrac && m.orangeShare >= I.tone.maxOrangeShare)
      return { check: "4-tone", reason: `Flowers are orange-yellow (${pct(m.orangeShare)} orange) – marigold / safflower-like, mustard is lemon-yellow` };
    if (m.vividYellow >= I.tone.minHueFrac && m.flowerHue < I.tone.minFlowerHue)
      return { check: "4-tone", reason: `Flowers are golden / orange (hue ${m.flowerHue.toFixed(0)}°) – marigold / sunflower / niger-like, mustard is lemon-yellow (~58°)` };
    if (m.warmShare >= I.warm.maxShare) return { check: "8-light", reason: "Warm / orange light over the whole view – colours unreliable" };
    if (m.greenRing < I.context.minGreenRing && m.petalTexture < I.context.texturedPetals)
      return { check: "7-context", reason: "Yellow with no leaves or stems around it – an object, not flowers" };
    return null;
  }
  /* v0.8: the first failed WHEAT identity check, or null. */
  function uprightCereal(m, cfg) {
    const c = cfg.field.wheatHeading;
    return m.parallelIndex >= c.minParallel && m.verticalIndex >= c.minVertical;
  }

  function wheatGate(m, cfg) {
    const st = cfg.wheat.stubble;
    if (m.goldenCover >= st.minGolden && m.verticalIndex <= st.maxVertical)
      return { check: "W1-stubble", reason: `Golden straw lying flat or in cut rows (vertical index ${m.verticalIndex.toFixed(2)}) – looks harvested (stubble), not a standing crop` };
    return null;
  }

  /* ------------------------------------------------------------------ */
  /* Crop registry: each crop has growth-stage rules. A crop's score is  */
  /* its best ENABLED stage. Add rice / saffron with the same shape:     */
  /*   stage.evaluate(ctx, cfg, shared, m) → {score, reason, evidence?, boxes?} */
  /* ------------------------------------------------------------------ */
  const pct = x => (100 * x).toFixed(0) + "%";
  const CROPS = {
    mustard: {
      label: "Likely mustard",
      gate: mustardGate,       // v0.6: every identity check must pass
      stages: [
        { id: "flowers_closeup", name: "flowering – flower clusters", evaluate(ctx, cfg, sh, m) {
            const r = mustardCloseup(ctx, cfg.mustard, sh), g = cfg.mustard.grassVeto;
            if (r.score > g.cap && m.parallelIndex >= g.minParallel && r.evidence.clusterSat < g.maxClusterSat)
              Object.assign(r, { score: g.cap, boxes: [],
                reason: `Dull yellow-green clusters in an upright grass canopy (parallel index ${m.parallelIndex.toFixed(2)}) – sunlit wheat / barley ears, not mustard petals` });
            return r;
          } },
        { id: "flowers_field", name: "flowering – yellow flower carpet", evaluate(ctx, cfg, sh, m) {
            const c = cfg.field.mustardFlowerField;
            if (m.petalCover < c.minPetalCover) return { score: 0.4 * soft(m.petalCover, c.minPetalCover), reason: "" };
            const ok = m.petalTexture >= c.minPetalTexture && m.petalSat >= c.minPetalSat;
            const even = m.carpetOccupancy >= cfg.identity.carpet.minOccupancy;   // check 5: an even carpet, not scattered patches
            if (!ok && uprightCereal(m, cfg))   // v0.9: flat yellow in an upright, parallel canopy = cereal ears
              return { score: cfg.field.wheatHeading.mustardCap,
                reason: `Flat yellow-green in an upright grass canopy (parallel index ${m.parallelIndex.toFixed(2)}) – cereal ears, not mustard flowers` };
            return { score: ok && even ? 0.62 + 0.3 * soft(m.petalCover - c.minPetalCover, 0.2) : 0.45,
              reason: !ok ? "Large yellow area, but too flat / pale for flowers"
                : !even ? "Yellow patches, but not an even flower carpet (weeds / scattered flowers?)"
                : `Yellow flower carpet over ${pct(m.petalCover)} of the view` };
          } },
        { id: "flowers_sparse", name: "early bloom – small flowers over leaves", evaluate(ctx, cfg, sh, m) {
            const c = cfg.field.mustardSparse, fails = [];
            if (!(m.speckDensity >= c.minDensity)) fails.push("few");
            if (!(m.speckSpread >= c.minSpread)) fails.push("patchy");
            if (!(m.speckHue >= c.speckHue[0] && m.speckHue <= c.speckHue[1])) fails.push("colour");
            if (!(m.parallelIndex <= c.maxParallel)) fails.push("grass");
            if (!(m.bigYellow <= c.maxBigYellow)) fails.push("big");
            if (!(m.plantCover >= c.minPlantCover)) fails.push("plants");
            if (!fails.length) return { score: 0.62 + 0.15 * soft(m.speckDensity - c.minDensity, c.fullDensity - c.minDensity),
              reason: `Many small lemon-yellow flowers spread over broad leaves (early bloom, ${m.speckDensity.toFixed(0)} per 10k px)` };
            if (fails.length === 1 && fails[0] === "colour" && m.speckDensity >= c.minDensity)
              return { score: 0.4, reason: "Small yellow flowers among leaves, but the colour is not mustard's lemon-yellow" };
            return { score: fails.includes("grass") ? 0 : 0.3 * soft(m.speckDensity, c.minDensity), reason: "" };
          } },
        { id: "vegetative", name: "leafy, no flowers", cfgKey: "mustardVegetative", evaluate(ctx, cfg, sh, m) {
            const c = cfg.field.mustardVegetative;
            const ok = m.greenCover >= c.minGreenCover && m.broadLeaf >= c.minBroadLeaf && m.coherence <= c.maxCoherence;
            return { score: ok ? 0.62 : 0, reason: ok ? "Broad, irregular leaves (mustard-like)" : "" };
          } },
        { id: "mature", name: "mature pods", cfgKey: "mustardMature", evaluate(ctx, cfg, sh, m) {
            const c = cfg.field.mustardMature;
            const ok = m.brownCover >= c.minBrownCover && m.coherence <= c.maxCoherence && m.goldenCover <= c.maxGoldenCover;
            return { score: ok ? 0.62 : 0, reason: ok ? "Dark, tangled pod-bearing branches" : "" };
          } }
      ]
    },
    wheat: {
      label: "Likely wheat",
      gate: wheatGate,         // v0.8: stubble check
      stages: [
        { id: "heads_closeup", name: "grain heads (shape + spikelets)", evaluate(ctx, cfg, sh, m) {
            const r = wheatCloseup(ctx, cfg.wheat, sh), v = cfg.wheat.leafVeto;
            if (r.score > cfg.wheat.singleHeadMaxScore && m.parallelIndex < v.maxParallel && m.goldenCover < v.maxGolden)
              Object.assign(r, { score: cfg.wheat.singleHeadMaxScore, boxes: [],
                reason: `Elongated shapes, but among broad leaves (parallel index ${m.parallelIndex.toFixed(2)}) – stems, pods or wires, not wheat ears` });
            else if (r.score > cfg.wheat.singleHeadMaxScore && m.headDensity < cfg.wheat.sparseVeto.minHeadDensity && m.goldenCover < v.maxGolden)
              Object.assign(r, { score: cfg.wheat.singleHeadMaxScore, boxes: [],
                reason: "Only a few long shapes and almost no ear texture – pods, stems or a flower spike, not a wheat crop" });
            else if (r.score > cfg.wheat.singleHeadMaxScore && m.strandAlignment < cfg.wheat.strandVeto.maxAlignment && m.greenRing >= cfg.wheat.strandVeto.minGreenRing)
              Object.assign(r, { score: Math.min(r.score, cfg.wheat.strandVeto.cap), boxes: [],
                reason: `Thin strands crossing in many directions (alignment ${m.strandAlignment.toFixed(2)}) – mustard pods or stems, not wheat ears` });
            return r;
          } },
        { id: "ripe_field", name: "ripe – golden head texture", evaluate(ctx, cfg, sh, m) {
            const c = cfg.field.wheatRipeField;
            if (m.goldenCover < c.minGoldenCover || m.petalCover > c.maxPetalCover) return { score: 0.3 * soft(m.goldenCover, c.minGoldenCover), reason: "" };
            const good = (m.headDensity >= c.minHeadDensity && m.coherence >= c.minCoherence)
              || (m.headDensity >= c.uprightMinHeads && m.verticalIndex >= c.uprightMinVertical);
            return { score: good ? 0.62 + 0.2 * soft(m.headDensity - c.minHeadDensity, 15) : 0.45,
              reason: good ? `Golden field with dense grain-head texture (${pct(m.goldenCover)} golden; barley looks alike)`
                : "Golden field, but grain-head texture not clear – move closer" };
          } },
        { id: "vegetative", name: "green – upright cereal blades", cfgKey: "wheatVegetative", evaluate(ctx, cfg, sh, m) {
            const c = cfg.field.wheatVegetative;
            const ok = m.greenCover >= c.minGreenCover && m.parallelIndex >= c.minParallel
              && m.verticalIndex >= c.minVertical && m.petalCover < c.maxPetalCover;
            return { score: ok ? 0.62 : 0,
              reason: ok ? `Upright, parallel green blades (parallel index ${m.parallelIndex.toFixed(2)}) – green wheat-like cereal; barley / oats look alike` : "" };
          } },
        { id: "heading", name: "heading – yellow-green ears", cfgKey: "wheatHeading", evaluate(ctx, cfg, sh, m) {
            const c = cfg.field.wheatHeading;
            const ok = uprightCereal(m, cfg) && m.greenCover + m.petalCover >= c.minPlantCover
              && m.headDensity >= c.minHeadDensity && m.petalCover <= c.maxPetalCover
              && (!!sh.mustardDull || m.petalCover < cfg.field.wheatVegetative.maxPetalCover);
            return { score: ok ? 0.62 : 0,
              reason: ok ? `Upright, parallel canopy with dull yellow-green grain heads (parallel index ${m.parallelIndex.toFixed(2)}) – heading wheat-like cereal; barley / oats look alike` : "" };
          } }
      ]
    },
    sunflower: {               // v0.6: named look-alike, so a sunflower field says so instead of "mustard"
      label: "Likely sunflower",
      stages: [
        { id: "heads_discs", name: "flower heads – dark centre discs", evaluate(ctx, cfg, sh, m) {
            const c = cfg.sunflower, d = m.discs, sv = c.strawVeto;
            if (d >= c.minDiscs && m.goldenCover >= sv.minGolden && m.greenCover < sv.maxGreen)
              return { score: 0.35, reason: "Dark spots in a ripe straw-coloured field with no green leaves – shadows between ears, not sunflowers" };
            return d >= c.minDiscs
              ? { score: 0.62 + 0.3 * soft(d - c.minDiscs, c.fullDiscs - c.minDiscs), reason: `Large yellow flowers with dark centre discs (${d})`, boxes: sh.discBoxes }
              : { score: 0.35 * soft(d, c.minDiscs), reason: "" };
          } }
      ]
    }
  };

  function stageName(crop, id) { const st = CROPS[crop] && CROPS[crop].stages.find(x => x.id === id); return st ? st.name : null; }

  function evaluateCrop(name, ctx, cfg, shared, m) {
    const crop = CROPS[name]; let best = null; const stages = {};
    for (const st of crop.stages) {
      const enabled = !st.cfgKey || (cfg.field[st.cfgKey] && cfg.field[st.cfgKey].enabled);
      const r = st.evaluate(ctx, cfg, shared, m);
      stages[st.id] = enabled ? +r.score.toFixed(3) : "off (" + r.score.toFixed(2) + ")";
      if (enabled && (!best || r.score > best.score)) best = Object.assign({ stage: st.id, stageName: st.name }, r);
    }
    best.stages = stages; best.evidence = best.evidence || {}; best.boxes = best.boxes || [];
    if (crop.gate && best.score > cfg.identity.cap) {       // identity check failed → cap (cannot vote, cannot block a rival)
      const g = crop.gate(m, cfg);
      if (g) { best.score = cfg.identity.cap; best.reason = g.reason; best.failedCheck = g.check; best.boxes = []; }
    }
    return best;
  }

  /* ------------------------------------------------------------------ */
  /* One frame → one vote                                                */
  /* ------------------------------------------------------------------ */
  /** v1.0: a green field with no flowers or ears cannot be confirmed; say so instead of "move closer". */
  function leafHint(m, cfg) {
    const c = cfg.leafHint;
    if (m.greenCover < c.minGreen || m.petalCover >= c.maxPetal) return null;
    return "Green crop with no flowers or ears yet – young wheat and mustard before flowering cannot be told apart reliably; " +
      "point down at a few plants from about 1 m, or check again once the crop flowers / forms ears";
  }

  /** Haze floor (1st percentile of min(R,G,B)), white point (99.5th percentile of max(R,G,B)) and the 95th percentile of
      saturation over pixels brighter than 0.2; all from 256-bin histograms, in 0..1. */
  function colourStats(img) {
    const d = img.data, n = img.width * img.height, hMn = new Float64Array(256), hMx = new Float64Array(256), hS = new Float64Array(256);
    let lit = 0;
    for (let i = 0; i < n; i++) {
      const r = d[4 * i], g = d[4 * i + 1], b = d[4 * i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      hMn[mn]++; hMx[mx]++;
      if (mx > 51) { hS[Math.floor((mx - mn) / mx * 255)]++; lit++; }
    }
    const pct = (hist, q, tot) => { if (!tot) return 0; let a = 0; for (let k = 0; k < 256; k++) { a += hist[k]; if (a >= q * tot) return k / 255; } return 1; };
    return { haze: pct(hMn, 0.01, n), white: pct(hMx, 0.995, n), sat95: pct(hS, 0.95, lit) };
  }

  /** v1.0: null for a normal frame; for a hazy / dim / faded one, a re-coloured copy and what was wrong. */
  function colourFix(img, cfg) {
    const c = cfg.colourFix, st = colourStats(img);
    const why = st.haze >= c.minHaze ? "fog / haze" : st.white <= c.maxWhite ? "dim light" : st.sat95 <= c.maxSat95 ? "dull colours" : null;
    if (!c.enabled || why === null || st.white - st.haze < c.minRange) return null;
    const n = img.width * img.height, d = img.data, x = new Float64Array(3 * n), span = st.white - st.haze;
    const tmp = { data: new Uint8ClampedArray(4 * n), width: img.width, height: img.height };
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
      const v = clamp01((d[4 * i + k] / 255 - st.haze) / span);
      x[3 * i + k] = v; tmp.data[4 * i + k] = Math.floor(v * 255 + 0.5);
    }
    const s2 = colourStats(tmp).sat95;
    const f = s2 > 0 ? Math.min(c.maxSatGain, Math.max(1, c.satTarget / s2)) : 1;
    const out = { data: new Uint8ClampedArray(4 * n), width: img.width, height: img.height };
    for (let i = 0; i < n; i++) {
      const g = (x[3 * i] + x[3 * i + 1] + x[3 * i + 2]) / 3;
      for (let k = 0; k < 3; k++) { const v = f > 1 ? g + (x[3 * i + k] - g) * f : x[3 * i + k]; out.data[4 * i + k] = Math.floor(clamp01(v) * 255 + 0.5); }
      out.data[4 * i + 3] = 255;
    }
    return { img: out, why };
  }

  /** img: ImageData of the crop (resampled to analysisSize already).
      v1.0: an Uncertain frame with fog / dim light / dull colours gets one second look after colour correction. */
  function analyzeFrame(img, userCfg) {
    const cfg = mergeConfig(DEFAULT_CONFIG, userCfg);
    const t0 = (typeof performance !== "undefined" ? performance : Date).now();
    let r = analyzeOnce(img, cfg);
    if (r.usable && r.vote === "none") {
      const fx = colourFix(img, cfg);
      if (fx) {
        const r2 = analyzeOnce(fx.img, cfg);
        if (r2.vote !== "none") { r2.reason += " (after correcting " + fx.why + ")"; r2.colourFixed = fx.why; r2.quality = r.quality; r = r2; }
      }
    }
    r.ms = +(((typeof performance !== "undefined" ? performance : Date).now()) - t0).toFixed(1);
    return r;
  }

  /** v1.0 live camera: the guide box (what the user points at) and the field below the horizon of the whole frame.
      One crop -> that crop; two different crops -> Uncertain (mixed); only the box decides when the field is unusable. */
  function combineViews(box, field) {
    if (!field || !field.usable) return Object.assign({}, box, { view: "box" });
    const bv = box.vote, fv = field.vote;
    if (bv !== "none" && fv !== "none" && bv !== fv)
      return Object.assign({}, box, { vote: "none", stage: null, view: "both",
        reason: `Box looks like ${bv}, the wider field like ${fv} – mixed or boundary view, point at one crop` });
    if (bv !== "none" || fv === "none") return Object.assign({}, box, { view: "box" });
    return Object.assign({}, field, { view: "field", reason: "Whole field view: " + field.reason });
  }

  function analyzeOnce(img, cfg) {
    const ctx = computeContext(img), q = cfg.quality, s = ctx.stats;
    const out = { rulesVersion: RULES_VERSION, size: [ctx.w, ctx.h], quality: s, usable: true, vote: "none", stage: null, scores: {}, crops: {}, measurements: null, reason: "" };
    const fail = msg => { out.usable = false; out.reason = msg; };
    if (s.meanLuma < q.minMeanLuma) fail("Too dark – move to better light");
    else if (s.meanLuma > q.maxMeanLuma || s.clipFrac > q.maxClipFrac) fail("Too bright / glare – shade the lens or change angle");
    else if (s.contrast < q.minContrast) fail("Nothing to measure – point at the crop");
    else if (s.sharpness < q.minSharpness && s.sharpTop < q.minSharpTop) fail("Blurred – hold steady and let the camera focus");
    else if (s.plantFrac < q.minPlantFrac) fail("Little plant material in the box – point at the crop");
    if (out.usable) {
      const shared = {};
      mustardCloseup(ctx, cfg.mustard, shared);      // builds the petal mask that later steps exclude
      const m = out.measurements = measure(ctx, cfg, shared);
      for (const name of Object.keys(CROPS)) {
        const r = evaluateCrop(name, ctx, cfg, shared, m);
        out.crops[name] = r; out.scores[name] = +r.score.toFixed(3);
      }
      const names = Object.keys(out.scores).sort((a, b) => out.scores[b] - out.scores[a]);
      const top = names[0], acc = cfg.decision.accept;
      const strong = names.filter(k => out.scores[k] >= acc);
      if (strong.length > 1) out.reason = "Both " + strong.map(k => CROPS[k].label.replace("Likely ", "")).join(" and ") + " cues – mixed or unclear scene";
      else if (strong.length === 1 && names.slice(1).every(k => out.scores[k] < cfg.decision.rivalMax)) { out.vote = top; out.stage = out.crops[top].stage; out.reason = out.crops[top].reason; }
      else if (strong.length === 1) out.reason = "Conflicting cues – " + out.crops[top].reason.toLowerCase();
      else {
        const hint = names.map(k => out.crops[k].reason).filter(Boolean)[0];
        out.reason = leafHint(m, cfg) || ("Move closer and point at a flower or grain head" + (hint ? " (" + hint.toLowerCase() + ")" : ""));
      }
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* Rolling vote across frames                                          */
  /* ------------------------------------------------------------------ */
  class Stabilizer {
    constructor(userCfg) { this.cfg = mergeConfig(DEFAULT_CONFIG, userCfg).vote; this.reset(); }
    reset() { this.hist = []; this.lastT = null; this.current = "uncertain"; }
    push(frame, tMs) {
      const c = this.cfg;
      if (this.lastT != null && tMs - this.lastT > c.staleMs) this.hist = [];   // gap → evidence is stale
      this.lastT = tMs;
      this.hist.push({ vote: frame.vote, reason: frame.reason, stage: frame.stage, usable: frame.usable !== false,
        score: frame.vote !== "none" ? ((frame.scores || {})[frame.vote] || 0) : 0 });
      if (this.hist.length > c.window) this.hist.shift();
      const counts = {}; for (const h of this.hist) counts[h.vote] = (counts[h.vote] || 0) + 1;
      let label = "uncertain";
      for (const k of Object.keys(counts)) if (k !== "none" && counts[k] >= c.need) label = k;
      const fast = c.fastFrames ? this.hist.slice(-c.fastFrames) : [];   // v0.9: a run of very confident frames
      if (label === "uncertain" && fast.length === c.fastFrames && fast[0].vote !== "none"
          && fast.every(h => h.vote === fast[0].vote && h.score >= c.fastScore)) label = fast[0].vote;
      if (label === "uncertain" && this.current !== "uncertain" && frame.usable !== false && (counts[this.current] || 0) >= (c.keep || c.need)) label = this.current;
      const lv = frame.vote;   // a fresh vote for a DIFFERENT crop drops the old label at once
      if (label !== "uncertain" && lv !== "none" && lv !== label) label = "uncertain";
      this.current = label;
      const latest = this.hist[this.hist.length - 1];
      let reason, stage = null;
      if (label !== "uncertain") { const hit = [...this.hist].reverse().find(h => h.vote === label); reason = hit.reason; stage = stageName(label, hit.stage); }
      else if (latest.vote !== "none") reason = "Checking… " + latest.reason.toLowerCase() + ` (${counts[latest.vote]}/${c.need} frames)`;
      else reason = latest.reason;
      return { label, display: label === "uncertain" ? "Uncertain" : CROPS[label].label, stage, reason, votes: this.hist.map(h => h.vote) };
    }
    /** Call when no frame was analysed (camera stopped / tab hidden). */
    expire(tMs) { if (this.lastT != null && tMs - this.lastT > this.cfg.staleMs) { this.reset(); return true; } return false; }
  }

  /* ------------------------------------------------------------------ */
  /* Declaration comparison (insurance workflow helper).                 */
  /* A mismatch is a reason to review the evidence, not proof of fraud.  */
  /* ------------------------------------------------------------------ */
  function compareWithDeclaration(declaredCrop, stableLabel) {
    const d = String(declaredCrop || "").trim().toLowerCase();
    if (!stableLabel || stableLabel === "uncertain") return { status: "inconclusive", action: "independent_review" };
    if (!(d in CROPS)) return { status: "not_supported", action: "independent_review", note: "No visual rule for declared crop '" + d + "'" };
    return d === stableLabel ? { status: "consistent", action: "none" } : { status: "possible_mismatch", action: "independent_review" };
  }

  return { RULES_VERSION, DEFAULT_CONFIG, CROPS, mergeConfig, computeContext, analyzeFrame, combineViews, Stabilizer, compareWithDeclaration, stageName, _internal: { colourStats, colourFix, components, boxMean, morph, axisPeriodicity, measure } };
});
