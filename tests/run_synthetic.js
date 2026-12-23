#!/usr/bin/env node
/* Runs the deterministic rules on synthetic frames and frame sequences.
   Usage: node tests/run_synthetic.js [--verbose]   (no dependencies) */
"use strict";
const path = require("path");
const CR = require(path.join(__dirname, "..", "web", "crop_rules.js"));
const { scenes, variants } = require("./synthetic_frames.js");
const verbose = process.argv.includes("--verbose");

let pass = 0, fail = 0;
function check(name, got, want, extra) {
  const ok = Array.isArray(want) ? want.includes(got) : got === want;
  ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(34)} got=${String(got).padEnd(10)} want=${want}${verbose || !ok ? "  " + extra : ""}`);
}
const summary = r => `stage=${r.stage} usable=${r.usable} scores=${JSON.stringify(r.scores)} reason="${r.reason}" q=${JSON.stringify(Object.fromEntries(Object.entries(r.quality).map(([k, v]) => [k, +v.toFixed(3)])))} ` +
  Object.entries(r.crops).map(([k, c]) => k + ":" + JSON.stringify(c.evidence)).join(" ") + ` ms=${r.ms}`;

console.log(`crop_rules ${CR.RULES_VERSION}\n-- single frames (vote) --`);
const frameCases = [
  ["flowering mustard", scenes.mustard(1), "mustard"],
  ["flowering mustard (seed 11)", scenes.mustard(11), "mustard"],
  ["mustard in shade (x0.5)", variants.shade(scenes.mustard(1)), "mustard"],
  ["mustard in sun (x1.25)", variants.sun(scenes.mustard(1)), "mustard"],
  ["green wheat heads", scenes.wheatGreen(2), "wheat"],
  ["green wheat heads (seed 12)", scenes.wheatGreen(12), "wheat"],
  ["ripe golden wheat heads", scenes.wheatRipe(3), "wheat"],
  ["wheat in shade (x0.5)", variants.shade(scenes.wheatGreen(2)), "wheat"],
  ["ripe field, no measurable heads", scenes.ripeFieldFar(4), "none"],
  ["upright green blades (green cereal, v0.8)", scenes.youngGreen(5), "wheat"],
  ["distant wheat (tiny heads)", scenes.distantWheat(6), "wheat"],
  ["flat yellow object", scenes.yellowObject(8), "none"],
  ["mixed mustard + wheat", scenes.mixed(9), "none"],
  ["FIELD VIEW: flowering mustard carpet", scenes.mustardFieldView(10), "mustard"],
  ["FIELD VIEW: ripe wheat field", scenes.wheatFieldView(11), "wheat"],
  ["FIELD VIEW: ripe wheat field (shade)", variants.shade(scenes.wheatFieldView(11)), "wheat"],
  ["FIELD VIEW: plain golden surface", scenes.goldenSurface(12), "none"],
  ["empty wall", scenes.emptyWall(7), "none"],
  ["blurred mustard", variants.blurred(scenes.mustard(1)), "none"],
  ["blurred wheat", variants.blurred(scenes.wheatGreen(2)), "none"],
  ["underexposed mustard", variants.dark(scenes.mustard(1)), "none"],
  // v0.6 yellow look-alikes: never mustard
  ["mustard + one stem read as a head", scenes.mustardWithStem(18), "mustard"],
  ["LOOK-ALIKE: sunflower field", scenes.sunflowerField(13), "sunflower"],
  ["LOOK-ALIKE: sunflower close-up", scenes.sunflowerCloseup(14), ["none", "sunflower"]],
  ["LOOK-ALIKE: many-ray daisy flower", scenes.daisyFlower(15), "none"],
  ["LOOK-ALIKE: orange marigolds", scenes.marigold(16), "none"],
  ["LOOK-ALIKE: mustard in sunset light", variants.sunset(scenes.mustardFieldView(10)), "none"],
  // v0.7 early bloom + broad-leaf veto
  ["EARLY BLOOM: tiny flowers over leaves", scenes.sparseMustard(20), "mustard"],
  ["EARLY BLOOM: same, in shade (x0.5)", variants.shade(scenes.sparseMustard(20)), ["mustard", "none"]],
  ["broad leaves, no flowers", scenes.broadLeaves(19), "none"],
  ["LOOK-ALIKE: orange specks over leaves", scenes.sparseOrange(21), "none"],
  ["stems / pods among broad leaves", scenes.broadLeafStems(22), "none"],
  ["crossing green mustard pods", scenes.crossingPods(26), "none"],
  // v0.8 wheat
  ["STUBBLE: golden straw lying flat", scenes.stubbleField(23), "none"],
  ["dull yellow-green ears among grass", scenes.dullEars(24), ["none", "wheat"]]
];
for (const [name, f, want] of frameCases) { const r = CR.analyzeFrame(f); check(name, r.vote, want, summary(r)); }

// v0.6 check 5: a dense yellow patch in ONE corner is not an even field carpet (close-up clusters may still count)
{ const r = CR.analyzeFrame(scenes.patchyYellow(17)); check("check 5: corner patch is no carpet", r.crops.mustard.stages.flowers_field < 0.6, true, JSON.stringify(r.crops.mustard.stages) + " occupancy=" + r.measurements.carpetOccupancy); }
// v0.6: each look-alike is stopped by the intended check, not by luck
for (const [name, f, want] of [["daisy → check 3 (petals)", scenes.daisyFlower(15), "3-petals"], ["sunflower field → check 1 (disc)", scenes.sunflowerField(13), "1-disc"]]) {
  const r = CR.analyzeFrame(f); check(name, r.crops.mustard.failedCheck, want, summary(r));
}

// v0.7: the right rule does the work
{ const r = CR.analyzeFrame(scenes.sparseMustard(20)); check("early bloom → flowers_sparse ≥ 0.6", r.crops.mustard.stages.flowers_sparse >= 0.6, true, summary(r) + " m=" + JSON.stringify(r.measurements)); }
{ const r = CR.analyzeFrame(scenes.broadLeafStems(22)); check("stems → broad-leaf veto", /among broad leaves/.test(r.crops.wheat.reason), true, summary(r) + " par=" + r.measurements.parallelIndex); }
{ const r = CR.analyzeFrame(scenes.crossingPods(26)); check("crossing pods → strand veto", /crossing in many directions/.test(r.crops.wheat.reason), true, summary(r) + " align=" + r.measurements.strandAlignment); }
{ const r = CR.analyzeFrame(scenes.stubbleField(23)); check("stubble → check W1", r.crops.wheat.failedCheck, "W1-stubble", summary(r) + " vi=" + r.measurements.verticalIndex); }
{ const r = CR.analyzeFrame(scenes.dullEars(24)); check("dull clusters among grass → grass check", /grass canopy/.test(r.crops.mustard.reason) && r.scores.mustard <= 0.35, true, summary(r) + " par=" + r.measurements.parallelIndex); }
{ const r = CR.analyzeFrame(scenes.youngGreen(5)); check("upright green blades → green cereal stage", r.stage, "vegetative", summary(r)); }
{ const a = CR.analyzeFrame(scenes.wheatGreen(2)).measurements.parallelIndex, b = CR.analyzeFrame(scenes.broadLeaves(19)).measurements.parallelIndex;
  check("parallel index: grass > broad leaves", a > b, true, `wheat=${a} leaves=${b}`); }

// unusable frames must say so (not just vote none)
for (const [name, f] of [["empty wall", scenes.emptyWall(7)], ["blurred mustard", variants.blurred(scenes.mustard(1))], ["underexposed", variants.dark(scenes.mustard(1))]]) {
  const r = CR.analyzeFrame(f); check("unusable: " + name, r.usable, false, summary(r));
}

console.log("-- sequences (rolling 4-of-5 vote; v0.9: or 3 confident frames in a row) --");
function runSeq(name, frames, wants, dtMs = 200, userCfg) {
  const st = new CR.Stabilizer(userCfg); let t = 0; const got = [];
  for (const f of frames) { got.push(st.push(CR.analyzeFrame(f), (t += dtMs)).label); }
  const ok = wants.every((w, i) => w === "*" || w === got[i]); ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}\n      got : ${got.join(" ")}\n      want: ${wants.join(" ")}`);
  return st;
}
// v1.1: W is a ripe-ear frame (score 1.00); the drawn green ears now score 0.62 (sparse-head veto), too low for the fast path
const M = scenes.mustard(1), W = scenes.wheatRipe(3), E = scenes.emptyWall(7), B = variants.blurred(scenes.mustard(1)), Y = scenes.broadLeaves(19);
const U = "uncertain";
// the synthetic crops score >= 0.85, so 3 frames in a row confirm (v0.9 fast path)
runSeq("mustard settles, then camera moves away", [M, M, M, M, M, E, E, E], [U, U, "mustard", "mustard", "mustard", "mustard", U, U]);
runSeq("one blurred frame does not drop wheat", [W, W, W, W, B, W, W], [U, U, "wheat", "wheat", "wheat", "wheat", "wheat"]);
runSeq("transition mustard → wheat passes through uncertain", [M, M, M, M, W, W, W, W], [U, U, "mustard", "mustard", U, U, "wheat", "wheat"]);
runSeq("shown label survives undecided frames (hold 3 of 5), then clears", [W, W, W, W, Y, Y, W, Y, Y], [U, U, "wheat", "wheat", "wheat", "wheat", "wheat", U, U]);
// without confident frames the old 4-of-5 rule still applies
const SLOW = { vote: { fastScore: 1.01 } };
runSeq("not confident enough: still needs 4 of 5", [M, M, M, M, M, E, E, E], [U, U, U, "mustard", "mustard", "mustard", U, U], 200, SLOW);
runSeq("not confident enough: transition passes through uncertain", [M, M, M, M, W, W, W, W], [U, U, U, "mustard", U, U, U, "wheat"], 200, SLOW);
runSeq("broad leaves without flowers never labelled", [Y, Y, Y, Y, Y, Y], [U, U, U, U, U, U]);
runSeq("alternating cues stay uncertain", [M, W, M, W, M, W, M], [U, U, U, U, U, U, U]);
// stale evidence: a 2 s gap clears the history
{
  const st = new CR.Stabilizer(); let t = 0;
  for (let i = 0; i < 5; i++) st.push(CR.analyzeFrame(M), (t += 200));
  const after = st.push(CR.analyzeFrame(M), t + 2000).label;
  const ok = after === U; ok ? pass++ : fail++;
  console.log(`${ok ? "PASS" : "FAIL"}  stale gap (2 s) clears label      got=${after}`);
  const expired = st.expire(t + 5000); expired ? pass++ : fail++;
  console.log(`${expired ? "PASS" : "FAIL"}  expire() after camera stops`);
}

console.log("-- declaration comparison --");
const cmp = (d, l, want) => { const s = CR.compareWithDeclaration(d, l).status; check(`declared ${d} / seen ${l}`, s, want, ""); };
cmp("wheat", "wheat", "consistent"); cmp("mustard", "wheat", "possible_mismatch"); cmp("saffron", "wheat", "not_supported"); cmp("wheat", "uncertain", "inconclusive");

if (process.argv.includes("--sweep")) {   // robustness report over unseen random seeds (informational, not pass/fail)
  console.log("-- sweep: 20 unseen seeds per scene (single-frame votes) --");
  const exp = { sunflowerField: "sunflower", marigold: "none", patchyYellow: "none", mustardFieldView: "mustard", wheatFieldView: "wheat", goldenSurface: "none", mustard: "mustard", wheatGreen: "wheat", wheatRipe: "wheat", ripeFieldFar: "none", youngGreen: "none", distantWheat: "none", yellowObject: "none", mixed: "none", emptyWall: "none" };
  for (const [k, w] of Object.entries(exp)) { const t = {}; for (let s = 20; s < 40; s++) { const v = CR.analyzeFrame(scenes[k](s)).vote; t[v] = (t[v] || 0) + 1; } console.log(`  ${k.padEnd(14)} want ${w.padEnd(8)} ${JSON.stringify(t)}`); }
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
