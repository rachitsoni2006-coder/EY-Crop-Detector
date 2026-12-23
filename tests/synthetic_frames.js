/* Procedural test frames. These verify that the code runs and changes state
   correctly. They are cartoons of crops, NOT evidence of real-world accuracy. */
"use strict";

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

class Frame {
  constructor(w = 224, h = 224) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); }
  set(x, y, r, g, b) {
    x |= 0; y |= 0; if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = 4 * (y * this.width + x); this.data[i] = r; this.data[i + 1] = g; this.data[i + 2] = b; this.data[i + 3] = 255;
  }
  fill(fn) { for (let y = 0; y < this.height; y++) for (let x = 0; x < this.width; x++) { const [r, g, b] = fn(x, y); this.set(x, y, r, g, b); } return this; }
  disc(cx, cy, rad, col) { for (let y = -rad; y <= rad; y++) for (let x = -rad; x <= rad; x++) if (x * x + y * y <= rad * rad) this.set(cx + x, cy + y, ...col); }
  line(x0, y0, x1, y1, wdt, col) {
    const L = Math.hypot(x1 - x0, y1 - y0), steps = Math.ceil(L * 2);
    for (let s = 0; s <= steps; s++) { const t = s / steps, x = x0 + t * (x1 - x0), y = y0 + t * (y1 - y0); for (let k = 0; k < wdt; k++) for (let j = 0; j < wdt; j++) this.set(x + k - wdt / 2, y + j - wdt / 2, ...col); }
  }
  // grain head: oriented filled ellipse with spikelet banding along the axis, plus awns
  head(cx, cy, ang, len, wid, col, R) {
    const ux = Math.cos(ang), uy = Math.sin(ang), period = Math.max(3, wid * 0.7);
    for (let t = -len / 2; t <= len / 2; t += 0.5) for (let s = -wid / 2; s <= wid / 2; s += 0.5) {
      if ((2 * t / len) ** 2 + (2 * s / wid) ** 2 > 1) continue;
      const m = 1 + 0.22 * Math.sin(2 * Math.PI * t / period) - 0.1 * Math.abs(2 * s / wid);
      this.set(cx + t * ux - s * uy, cy + t * uy + s * ux, col[0] * m, col[1] * m, col[2] * m);
    }
    for (let k = 0; k < 8; k++) {  // awns
      const t = -len / 2 + (k / 7) * len, side = k % 2 ? 1 : -1, ax = cx + t * ux, ay = cy + t * uy;
      const a2 = ang + side * 0.35 + (R() - 0.5) * 0.1;
      this.line(ax, ay, ax + Math.cos(a2) * len * 0.6, ay + Math.sin(a2) * len * 0.6, 1, col.map(c => c * 0.95));
    }
  }
  map(fn) { const f = new Frame(this.width, this.height); f.data.set(this.data); for (let i = 0; i < f.data.length; i += 4) { const [r, g, b] = fn(f.data[i], f.data[i + 1], f.data[i + 2]); f.data[i] = r; f.data[i + 1] = g; f.data[i + 2] = b; } return f; }
  blur(r) {
    const { width: w, height: h } = this, f = new Frame(w, h), d = this.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = [0, 0, 0]; let c = 0;
      for (let j = -r; j <= r; j++) for (let k = -r; k <= r; k++) { const xx = Math.min(w - 1, Math.max(0, x + k)), yy = Math.min(h - 1, Math.max(0, y + j)), i = 4 * (yy * w + xx); s[0] += d[i]; s[1] += d[i + 1]; s[2] += d[i + 2]; c++; }
      f.set(x, y, s[0] / c, s[1] / c, s[2] / c);
    }
    return f;
  }
}

function foliage(seed, base = [55, 95, 40], leaf = [95, 150, 60]) {
  const R = rng(seed), f = new Frame().fill(() => { const n = (R() - 0.5) * 30; return [base[0] + n, base[1] + n, base[2] + n * 0.5]; });
  for (let i = 0; i < 40; i++) { // long thin leaf blades
    const x = R() * 224, y = R() * 224, a = -Math.PI / 2 + (R() - 0.5) * 1.2, L = 40 + R() * 80;
    f.line(x, y, x + Math.cos(a) * L, y + Math.sin(a) * L, 2, leaf.map(c => c * (0.8 + 0.4 * R())));
  }
  return f;
}

const scenes = {
  mustard(seed = 1) {             // v0.8: flower clusters over broad leaves (real mustard is a broad-leaf plant)
    const R = rng(seed + 100), f = scenes.broadLeaves(seed);
    for (let c = 0; c < 12; c++) {
      const cx = 15 + R() * 194, cy = 15 + R() * 194;
      for (let p = 0; p < 6; p++) f.disc(cx + (R() - 0.5) * 14, cy + (R() - 0.5) * 14, 2 + (R() * 2 | 0), [245, 215 + R() * 15, 25 + R() * 20]);
    }
    return f;
  },
  wheatGreen(seed = 2) {
    const R = rng(seed + 200), f = foliage(seed);
    for (let k = 0; k < 5; k++) f.head(30 + R() * 164, 30 + R() * 164, -Math.PI / 2 + (R() - 0.5) * 0.8, 50 + R() * 15, 10 + R() * 3, [150, 195, 95], R);
    return f;
  },
  wheatRipe(seed = 3) {
    const R = rng(seed + 300), f = foliage(seed, [120, 100, 55], [175, 150, 90]);
    for (let k = 0; k < 5; k++) f.head(30 + R() * 164, 30 + R() * 164, -Math.PI / 2 + (R() - 0.5) * 0.8, 50 + R() * 15, 10 + R() * 3, [215, 185, 115], R);
    return f;
  },
  ripeFieldFar(seed = 4) {   // golden, yellow-ish everywhere, heads too small to measure
    const R = rng(seed + 400), f = foliage(seed, [170, 140, 75], [200, 170, 100]);
    for (let k = 0; k < 120; k++) f.line(R() * 224, R() * 224, R() * 224, R() * 224, 1, [210, 180, 110]);
    return f;
  },
  youngGreen(seed = 5) { return foliage(seed); },
  distantWheat(seed = 6) {
    const R = rng(seed + 600), f = foliage(seed);
    for (let k = 0; k < 60; k++) f.head(R() * 224, R() * 224, -Math.PI / 2, 8, 2.5, [150, 195, 95], R);
    return f;
  },
  emptyWall(seed = 7) { const R = rng(seed); return new Frame().fill(() => { const n = (R() - 0.5) * 6; return [128 + n, 126 + n, 122 + n]; }); },
  yellowObject(seed = 8) {   // flat yellow board filling half the box (not flowers)
    const f = foliage(seed); for (let y = 30; y < 200; y++) for (let x = 40; x < 190; x++) f.set(x, y, 240, 210, 30); return f;
  },
  // ---- field views (whole field, no single plant fills the box) ----
  mustardFieldView(seed = 10) {   // flowering mustard carpet: dense small yellow specks with green gaps
    const R = rng(seed + 1000), f = foliage(seed);
    for (let k = 0; k < 1600; k++) f.disc(R() * 224, R() * 224, 1 + (R() < 0.3 ? 1 : 0), [240, 212 + R() * 20, 30 + R() * 25]);
    return f;
  },
  wheatFieldView(seed = 11) {     // ripe wheat seen across the field: many small upright golden heads
    const R = rng(seed + 1100), f = foliage(seed, [140, 112, 58], [165, 135, 75]);
    for (let k = 0; k < 900; k++) {
      const x = R() * 224, y = R() * 224, L = 7 + R() * 7, a = -Math.PI / 2 + (R() - 0.5) * 0.4;
      f.line(x, y, x + Math.cos(a) * L, y + Math.sin(a) * L, 2 + (R() < 0.4 ? 1 : 0), [225, 192 + R() * 15, 120]);
    }
    return f;
  },
  goldenSurface(seed = 12) {      // straw-coloured surface with no head structure (bare stubble mat / sand)
    const R = rng(seed + 1200);
    return new Frame().fill(() => { const n = (R() - 0.5) * 40; return [190 + n, 160 + n, 95 + n * 0.6]; });
  },
  // ---- v0.6 yellow look-alikes (must NOT be called mustard) ----
  sunflowerField(seed = 13) {     // big heads: yellow rays around a dark brown seed disc
    const R = rng(seed + 1300), f = foliage(seed, [45, 85, 35], [70, 125, 50]);
    for (let k = 0; k < 14; k++) {
      const cx = 14 + R() * 196, cy = 14 + R() * 196, r = 9 + R() * 4;
      f.disc(cx, cy, Math.round(r), [245, 196 + R() * 15, 20]);
      f.disc(cx, cy, Math.round(r * 0.45), [85, 50, 20]);
    }
    return f;
  },
  sunflowerCloseup(seed = 14) {   // one head fills the view
    const f = foliage(seed, [45, 85, 35], [70, 125, 50]);
    for (let k = 0; k < 24; k++) { const a = 2 * Math.PI * k / 24; f.line(112, 112, 112 + 95 * Math.cos(a), 112 + 95 * Math.sin(a), 9, [245, 200, 25]); }
    f.disc(112, 112, 42, [80, 48, 18]);
    return f;
  },
  daisyFlower(seed = 15) {        // many narrow rays, yellow centre (sow thistle / dandelion-like)
    const f = foliage(seed);
    for (let k = 0; k < 16; k++) { const a = 2 * Math.PI * k / 16; f.line(112, 112, 112 + 90 * Math.cos(a), 112 + 90 * Math.sin(a), 8, [248, 222, 40]); }
    f.disc(112, 112, 22, [235, 205, 35]);
    return f;
  },
  marigold(seed = 16) {           // orange-yellow pompoms (v0.8: on broad dicot leaves, like the real plant)
    const R = rng(seed + 1600), f = scenes.broadLeaves(seed);
    for (let k = 0; k < 10; k++) {
      const cx = 20 + R() * 184, cy = 20 + R() * 184;
      for (let p = 0; p < 40; p++) f.disc(cx + (R() - 0.5) * 18, cy + (R() - 0.5) * 18, 2, [245, 135 + R() * 30, 15]);
    }
    return f;
  },
  patchyYellow(seed = 17) {       // field view: yellow only in one corner (weed patch), rest green
    const R = rng(seed + 1700), f = foliage(seed);
    for (let k = 0; k < 2600; k++) f.disc(R() * 112, R() * 112, 1 + (R() < 0.3 ? 1 : 0), [240, 212 + R() * 20, 30 + R() * 25]);
    return f;
  },
  mustardWithStem(seed = 18) {    // v0.6.1: mustard flowers + ONE long periodic stem (pods repeat like spikelets)
    const R = rng(seed + 1800), f = scenes.mustard(1);
    f.head(60, 120, -Math.PI / 2 + 0.1, 85, 12, [150, 195, 95], R);
    return f;
  },
  // ---- v0.7 early bloom and broad-leaf canopy ----
  broadLeaves(seed = 19) {        // broad rounded leaves pointing every way (mustard / most dicots), no flowers
    const R = rng(seed + 1900), f = new Frame().fill(() => { const n = (R() - 0.5) * 20; return [50 + n, 85 + n, 35 + n * 0.5]; });
    for (let k = 0; k < 70; k++) {
      const cx = R() * 224, cy = R() * 224, a = R() * Math.PI, L = 14 + R() * 12, W = L * (0.55 + 0.3 * R()), sh = 0.75 + 0.5 * R();
      const ux = Math.cos(a), uy = Math.sin(a);
      for (let t = -L; t <= L; t += 0.5) for (let s2 = -W; s2 <= W; s2 += 0.5)
        if ((t / L) ** 2 + (s2 / W) ** 2 <= 1) f.set(cx + t * ux - s2 * uy, cy + t * uy + s2 * ux, 80 * sh, 135 * sh, 55 * sh);
    }
    return f;
  },
  sparseMustard(seed = 20) {      // v0.7: early bloom seen from 2-5 m – single tiny lemon flowers over broad leaves
    const R = rng(seed + 2000), f = scenes.broadLeaves(seed);
    for (let k = 0; k < 450; k++) f.disc(R() * 224, R() * 224, R() < 0.5 ? 1 : 0, [238, 222, 45]);
    return f;
  },
  sparseOrange(seed = 21) {       // same layout, golden-orange specks (marigold / safflower / niger from afar)
    const R = rng(seed + 2100), f = scenes.broadLeaves(seed);
    for (let k = 0; k < 450; k++) f.disc(R() * 224, R() * 224, R() < 0.5 ? 1 : 0, [240, 160, 30]);
    return f;
  },
  broadLeafStems(seed = 22) {     // v0.7: periodic stems / pods / wires in a broad-leaf canopy are not wheat ears
    const R = rng(seed + 2200), f = scenes.broadLeaves(seed);
    for (let k = 0; k < 2; k++) f.head(30 + R() * 164, 30 + R() * 164, -Math.PI / 2 + (R() - 0.5) * 0.8, 55, 11, [150, 195, 95], R);
    return f;
  },
  crossingPods(seed = 26) {       // v1.2: green mustard pod branches – strands pointing every way, some with bumps like spikelets
    const R = rng(seed + 2500), f = new Frame().fill(() => { const n = (R() - 0.5) * 16; return [48 + n, 84 + n, 32 + n * 0.5]; });
    for (let k = 0; k < 45; k++) {
      const x = R() * 224, y = R() * 224, L = 12 + R() * 14, a = -Math.PI / 2 + (R() - 0.5) * 2.4;
      f.line(x, y, x + Math.cos(a) * L, y + Math.sin(a) * L, 2, [150 + R() * 20, 155 + R() * 20, 60]);
    }
    for (let k = 0; k < 6; k++) f.head(40 + (k % 3) * 72, 60 + (k > 2 ? 104 : 0), -Math.PI / 2 + (k - 2.5) * 0.35, 55, 11, [165, 205, 95], R);
    return f;
  },
  // ---- v0.8 wheat identity ----
  stubbleField(seed = 23) {       // harvested field: golden straw lying flat / cut rows running across the view
    const R = rng(seed + 2300), f = new Frame().fill(() => { const n = (R() - 0.5) * 30; return [175 + n, 145 + n, 80 + n * 0.6]; });
    for (let k = 0; k < 900; k++) {
      const x = R() * 224, y = R() * 224, L = 7 + R() * 9, a = (R() - 0.5) * 0.5;
      f.line(x, y, x + Math.cos(a) * L, y + Math.sin(a) * L, 2, [225, 195 + R() * 15, 125]);
    }
    return f;
  },
  dullEars(seed = 24) {           // sunlit yellow-green ears among upright grass blades (NOT mustard petals)
    const R = rng(seed + 2400), f = foliage(seed);
    for (let c = 0; c < 12; c++) {
      const cx = 15 + R() * 194, cy = 15 + R() * 194;
      for (let p = 0; p < 6; p++) f.disc(cx + (R() - 0.5) * 14, cy + (R() - 0.5) * 14, 2 + (R() * 2 | 0), [215, 222, 105]);
    }
    return f;
  },

  mixed(seed = 9) {               // mustard flowers AND wheat ears in a grass canopy (intercropped edge)
    const Rm = rng(seed + 100), R = rng(seed + 900), f = foliage(seed);
    for (let c = 0; c < 12; c++) {
      const cx = 15 + Rm() * 194, cy = 15 + Rm() * 194;
      for (let p = 0; p < 6; p++) f.disc(cx + (Rm() - 0.5) * 14, cy + (Rm() - 0.5) * 14, 2 + (Rm() * 2 | 0), [245, 215 + Rm() * 15, 25 + Rm() * 20]);
    }
    for (let k = 0; k < 4; k++) f.head(30 + R() * 164, 30 + R() * 164, -Math.PI / 2 + (R() - 0.5) * 0.6, 55, 11, [150, 195, 95], R);
    return f;
  }
};

const variants = {
  blurred: f => f.blur(4),
  shade: f => f.map((r, g, b) => [r * 0.5, g * 0.5, b * 0.5]),
  sun: f => f.map((r, g, b) => [r * 1.25 + 10, g * 1.25 + 10, b * 1.25 + 10]),
  dark: f => f.map((r, g, b) => [r * 0.08, g * 0.08, b * 0.08]),
  sunset: f => f.map((r, g, b) => [Math.min(255, r * 1.05), g * 0.72, b * 0.45])     // warm evening light
};

module.exports = { Frame, scenes, variants };
