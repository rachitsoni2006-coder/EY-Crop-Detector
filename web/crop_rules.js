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

  const RULES_VERSION = "0.5.0-provisional";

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
      minPlantFrac: 0.15          // share of green / yellow / straw pixels in the box
    },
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
      liftRadiusFrac: 0.03        // local-mean window for the lift (fraction of size)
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
      singleHeadMaxScore: 0.35    // v0.5: a lone short head scores at most this – below decision.rivalMax, so one
                                  // stray leaf / stem read as a "head" can no longer block a clear mustard vote (was 0.5)
    },
    field: {                      // FIELD-VIEW and growth-stage cues (whole field region, not one plant)
      textureGrad: 0.15,          // gradient magnitude counted as "textured"
      goldHue: [25, 52], goldSat: [0.18, 0.65], goldValMin: 0.30,   // ripe cereal / straw gold
      brownHue: [10, 45], brownValMax: 0.30,                        // dark dry pods / stems
      tensorRadius: 3,            // structure-tensor window (orientation coherence)
      smallHead: { minArea: 8, minLength: 6, maxLength: 30, minElongation: 2.2, minWidth: 1.5, localDelta: 0.06 },
      mustardFlowerField: { minPetalCover: 0.12, minPetalTexture: 0.15, minPetalSat: 0.76 },   // v0.4: sat was 0.55 (ripe barley passed)
      wheatRipeField: { minGoldenCover: 0.45, maxPetalCover: 0.03, minHeadDensity: 10, minCoherence: 0.40 },   // v0.3: coherence was 0.30 (golden stubble passed)
      // Stages below are MEASURED but switched off until real photos give thresholds (see calibration report).
      wheatVegetative: { enabled: false, minGreenCover: 0.5, maxBroadLeaf: 0.35, minCoherence: 0.35 },
      mustardVegetative: { enabled: false, minGreenCover: 0.5, minBroadLeaf: 0.55, maxCoherence: 0.30 },
      mustardMature: { enabled: false, minBrownCover: 0.35, maxCoherence: 0.25, maxGoldenCover: 0.35 }
    },
    decision: {
      accept: 0.60,               // a crop score at or above this is a vote for that crop…
      rivalMax: 0.40              // …only if every other crop scores below this
    },
    vote: {
      window: 5,                  // last N analysed frames
      need: 4,                    // N-of-window votes required to show a crop label
      keep: 3,                    // v0.5: a label ALREADY shown stays while it has this many votes and the latest frame
                                  // is usable (hand shake / one undecided frame); a blurred or empty frame still clears it
      staleMs: 1500               // no analysed frame for this long → clear label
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
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = (Y[i - w + 1] + 2 * Y[i + 1] + Y[i + w + 1]) - (Y[i - w - 1] + 2 * Y[i - 1] + Y[i + w - 1]);
      const gy = (Y[i + w - 1] + 2 * Y[i + w] + Y[i + w + 1]) - (Y[i - w - 1] + 2 * Y[i - w] + Y[i - w + 1]);
      mag[i] = Math.sqrt(gx * gx + gy * gy); GX[i] = gx; GY[i] = gy;
      const L = 4 * Y[i] - Y[i - 1] - Y[i + 1] - Y[i - w] - Y[i + w];
      lapS += L; lapS2 += L * L; lapN++;
    }
    const lapVar = lapN ? lapS2 / lapN - (lapS / lapN) ** 2 : 0;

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
        sharpness: lapVar / (varY + 1e-6), plantFrac: plant / n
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
    const yellowFrac = yc / n, meanSat = yc ? satSum / yc : 0;
    const key = soft(nCl, c.minClusters);
    let score = 0.55 * key + 0.2 * soft(yellowFrac, c.fullYellowFrac) + 0.25 * clamp01((meanSat - c.satMin) / 0.2);
    if (nCl < c.minClusters) score = Math.min(score, 0.35);  // yellow colour alone can neither reach "accept" nor veto another crop
    if (yc === 0) score = 0;
    return {
      score, key,
      reason: nCl >= c.minClusters ? `Yellow flower clusters visible (${nCl})`
        : dull ? "Yellow-green clusters, but too dull / not standing out for flowers (wheat or barley ears?)"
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
    return {
      score, key,
      reason: heads.length ? `Elongated grain head${heads.length > 1 ? "s" : ""} visible (${heads.length})`
        : elong.length ? "Elongated shapes, but no repeated grain structure" : "",
      evidence: { heads: heads.length, elongated: elong.length, headHue: +hueMean.toFixed(1) },
      boxes: heads.map(b => ({ cx: b.cx, cy: b.cy, angle: b.angle, length: b.length, width: b.width, periodicity: +b.periodicity.toFixed(3), lagPerWidth: +b.relLag.toFixed(2) }))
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
    const r4 = x => +x.toFixed(4);
    return {
      petalCover: r4(pc / n), petalSat: r4(pc ? psat / pc : 0), petalTexture: r4(pc ? ptex / pc : 0),
      goldenCover: r4(gold / n), brownCover: r4(brown / n), greenCover: r4(gc / n), plantCover: r4(pl / n),
      broadLeaf: r4(gc ? gk / gc : 0), coherence: r4(es ? cs / es : 0), verticalIndex: r4(es ? vx / es : 0),
      headDensity: +(heads / (n / 10000)).toFixed(2), meanGradient: r4(pl ? mg / pl : 0)
    };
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
      stages: [
        { id: "flowers_closeup", name: "flowering – flower clusters", evaluate: (ctx, cfg, sh) => mustardCloseup(ctx, cfg.mustard, sh) },
        { id: "flowers_field", name: "flowering – yellow flower carpet", evaluate(ctx, cfg, sh, m) {
            const c = cfg.field.mustardFlowerField;
            if (m.petalCover < c.minPetalCover) return { score: 0.4 * soft(m.petalCover, c.minPetalCover), reason: "" };
            const ok = m.petalTexture >= c.minPetalTexture && m.petalSat >= c.minPetalSat;
            return { score: ok ? 0.62 + 0.3 * soft(m.petalCover - c.minPetalCover, 0.2) : 0.45,
              reason: ok ? `Yellow flower carpet over ${pct(m.petalCover)} of the view` : "Large yellow area, but too flat / pale for flowers" };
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
      stages: [
        { id: "heads_closeup", name: "grain heads (shape + spikelets)", evaluate: (ctx, cfg, sh) => wheatCloseup(ctx, cfg.wheat, sh) },
        { id: "ripe_field", name: "ripe – golden head texture", evaluate(ctx, cfg, sh, m) {
            const c = cfg.field.wheatRipeField;
            if (m.goldenCover < c.minGoldenCover || m.petalCover > c.maxPetalCover) return { score: 0.3 * soft(m.goldenCover, c.minGoldenCover), reason: "" };
            const dens = m.headDensity >= c.minHeadDensity, coh = m.coherence >= c.minCoherence;
            return { score: dens && coh ? 0.62 + 0.2 * soft(m.headDensity - c.minHeadDensity, 15) : 0.45,
              reason: dens && coh ? `Golden field with dense grain-head texture (${pct(m.goldenCover)} golden; barley looks alike)`
                : "Golden field, but grain-head texture not clear – move closer" };
          } },
        { id: "vegetative", name: "green, before heading", cfgKey: "wheatVegetative", evaluate(ctx, cfg, sh, m) {
            const c = cfg.field.wheatVegetative;
            const ok = m.greenCover >= c.minGreenCover && m.broadLeaf <= c.maxBroadLeaf && m.coherence >= c.minCoherence;
            return { score: ok ? 0.62 : 0, reason: ok ? "Narrow, parallel grass-like blades (wheat-like)" : "" };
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
    return best;
  }

  /* ------------------------------------------------------------------ */
  /* One frame → one vote                                                */
  /* ------------------------------------------------------------------ */
  function analyzeFrame(img, userCfg) {
    const cfg = mergeConfig(DEFAULT_CONFIG, userCfg);
    const t0 = (typeof performance !== "undefined" ? performance : Date).now();
    const ctx = computeContext(img), q = cfg.quality, s = ctx.stats;
    const out = { rulesVersion: RULES_VERSION, size: [ctx.w, ctx.h], quality: s, usable: true, vote: "none", stage: null, scores: {}, crops: {}, measurements: null, reason: "" };
    const fail = msg => { out.usable = false; out.reason = msg; };
    if (s.meanLuma < q.minMeanLuma) fail("Too dark – move to better light");
    else if (s.meanLuma > q.maxMeanLuma || s.clipFrac > q.maxClipFrac) fail("Too bright / glare – shade the lens or change angle");
    else if (s.contrast < q.minContrast) fail("Nothing to measure – point at the crop");
    else if (s.sharpness < q.minSharpness) fail("Blurred – hold steady and let the camera focus");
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
        out.reason = "Move closer and point at a flower or grain head" + (hint ? " (" + hint.toLowerCase() + ")" : "");
      }
    }
    out.ms = +(((typeof performance !== "undefined" ? performance : Date).now()) - t0).toFixed(1);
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
      this.hist.push({ vote: frame.vote, reason: frame.reason, stage: frame.stage, usable: frame.usable !== false });
      if (this.hist.length > c.window) this.hist.shift();
      const counts = {}; for (const h of this.hist) counts[h.vote] = (counts[h.vote] || 0) + 1;
      let label = "uncertain";
      for (const k of Object.keys(counts)) if (k !== "none" && counts[k] >= c.need) label = k;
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

  return { RULES_VERSION, DEFAULT_CONFIG, CROPS, mergeConfig, computeContext, analyzeFrame, Stabilizer, compareWithDeclaration, stageName, _internal: { components, boxMean, morph, axisPeriodicity, measure } };
});
