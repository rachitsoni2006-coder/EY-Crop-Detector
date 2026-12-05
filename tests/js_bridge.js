#!/usr/bin/env node
/* Bridge for the Python parity test (pydroid/test_parity.py).
   node tests/js_bridge.js export  <dir>   writes the synthetic test frames as raw RGB + manifest.json
   node tests/js_bridge.js analyze <dir>   runs crop_rules.js on every frame in <dir>/manifest.json → js_results.json */
"use strict";
const fs = require("fs"), path = require("path");
const CR = require(path.join(__dirname, "..", "web", "crop_rules.js"));
const { scenes, variants } = require("./synthetic_frames.js");
const [cmd, dir] = process.argv.slice(2);
if (!cmd || !dir) { console.error("usage: js_bridge.js export|analyze <dir>"); process.exit(1); }

if (cmd === "export") {
  fs.mkdirSync(dir, { recursive: true });
  const frames = [];
  const add = (name, f) => {
    const n = f.width * f.height, rgb = Buffer.alloc(n * 3);
    for (let i = 0; i < n; i++) { rgb[3 * i] = f.data[4 * i]; rgb[3 * i + 1] = f.data[4 * i + 1]; rgb[3 * i + 2] = f.data[4 * i + 2]; }
    const file = name + ".rgb"; fs.writeFileSync(path.join(dir, file), rgb); frames.push({ name, file, w: f.width, h: f.height });
  };
  for (const [k, fn] of Object.entries(scenes)) for (const seed of [1, 2, 3, 11, 12]) add(`${k}_s${seed}`, fn(seed));
  for (const [v, fn] of Object.entries(variants)) for (const k of ["mustard", "wheatGreen", "wheatFieldView", "mustardFieldView"]) add(`${k}_${v}`, fn(scenes[k]()));
  fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(frames, null, 1));
  console.log(frames.length, "frames exported");
} else if (cmd === "analyze") {
  const frames = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8")), out = {};
  for (const f of frames) {
    const rgb = fs.readFileSync(path.join(dir, f.file)), n = f.w * f.h, data = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) { data[4 * i] = rgb[3 * i]; data[4 * i + 1] = rgb[3 * i + 1]; data[4 * i + 2] = rgb[3 * i + 2]; data[4 * i + 3] = 255; }
    const r = CR.analyzeFrame({ data, width: f.w, height: f.h });
    out[f.name] = { vote: r.vote, stage: r.stage, usable: r.usable, reason: r.reason, scores: r.scores, measurements: r.measurements,
      quality: r.quality, stages: Object.fromEntries(Object.entries(r.crops).map(([k, c]) => [k, c.stages])),
      evidence: Object.fromEntries(Object.entries(r.crops).map(([k, c]) => [k, c.evidence])) };
  }
  fs.writeFileSync(path.join(dir, "js_results.json"), JSON.stringify(out));
  console.log(frames.length, "frames analysed by crop_rules.js", CR.RULES_VERSION);
}
