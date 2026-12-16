/* Tests of web/field_check.js (three-photo check, declaration, calendar).  node tests/run_field_check.js */
"use strict";
const F = require("../web/field_check.js");
let pass = 0, fail = 0;
const eq = (name, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); ok ? pass++ : fail++; console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`}`); };
const r = (vote, stage) => ({ vote, stage: stage || null, usable: true, reason: "x" }), W = r("wheat", "heads_closeup"), M = r("mustard", "flowers_closeup"), N = r("none"), B = { vote: "none", stage: null, usable: false, reason: "Blurred" };
const three = (a, b, c) => ({ wide: a, plants: b, close: c }), lab = (a, b, c) => F.fuseShots(three(a, b, c)).label;

eq("burst: 3 of 5 wheat", F.fuseBurst([W, W, W, N, B]).vote, "wheat");
eq("burst: 2 of 5 is not enough", F.fuseBurst([W, W, N, N, B]).vote, "none");
eq("burst: blurred frames count against", F.fuseBurst([W, W, B, B, B]).vote, "none");
eq("burst: one rival frame blocks", F.fuseBurst([W, W, W, W, M]).vote, "none");
eq("burst: all blurred → not usable", F.fuseBurst([B, B]).usable, false);
eq("burst: single photo", F.fuseBurst([M]).vote, "mustard");
eq("burst: empty", F.fuseBurst([]).usable, false);

eq("3 agree", lab(W, W, W), "wheat");
eq("2 agree, 1 uncertain", lab(N, M, M), "mustard");
eq("2 agree, 1 blurred", lab(B, M, M), "mustard");
eq("only 1 shows a crop", lab(N, N, M), "uncertain");
eq("2 against 1 stays uncertain", lab(W, M, M), "uncertain");
eq("rival inside a burst counts", lab(F.fuseBurst([W, M]), M, M), "uncertain");
eq("missing photo → incomplete", [F.fuseShots({ wide: W, plants: W }).complete, F.fuseShots({ wide: W, plants: W }).label], [false, "uncertain"]);

const cal = (c, s, d, sown) => F.calendar(c, s, d, sown).status;
eq("wheat, Punjab, 16 Dec", cal("wheat", "punjab", "2026-12-16"), "too_early");
eq("mustard, Punjab, 16 Dec", cal("mustard", "punjab", "2026-12-16"), "may_show");
eq("wheat, Punjab, 10 Mar", cal("wheat", "punjab", "2027-03-10"), "should_show");
eq("wheat, Karnataka, 16 Dec (early harvest state)", cal("wheat", "karnataka", "2026-12-16"), "may_show");
eq("wheat, Punjab, July", cal("wheat", "punjab", "2027-07-01"), "after_harvest");
eq("wheat, Punjab, August → next season", cal("wheat", "punjab", "2027-08-15"), "not_sown");
eq("season crosses new year", F.calendar("wheat", "punjab", "2026-12-31").from, F.calendar("wheat", "punjab", "2027-01-01").from);
eq("sowing date: early mustard flowers", cal("mustard", "haryana", "2026-12-16", "2026-10-10"), "may_show");
eq("sowing date: late mustard too early", cal("mustard", "haryana", "2026-12-16", "2026-11-25"), "too_early");
eq("sowing date after visit", cal("mustard", "haryana", "2026-12-16", "2027-01-01"), "unknown");
eq("impossible date", cal("wheat", "punjab", "2026-02-31"), "unknown");
eq("no state", cal("wheat", "", "2026-12-16"), "unknown");
for (const [id, s] of Object.entries(F.STATES)) {     // at the start of the official harvest season the crop must not be "too early"
  for (const c of ["wheat", "mustard"]) { const [m, d] = s.harvest[c][0], st = cal(c, id, `2027-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`); eq(`${id} ${c}: visible at harvest start`, ["may_show", "should_show"].includes(st), true); }
}

const A = (sh, decl, date, sown, state) => F.assess(F.fuseShots(sh), sh, decl, state === undefined ? "punjab" : state, date || "2027-03-10", sown);
eq("supports", [A(three(W, W, N), "wheat").check, A(three(W, W, N), "wheat").action], ["supports", "none"]);
eq("contradicts → review", [A(three(M, M, N), "wheat", "2027-01-10").check, A(three(M, M, N), "wheat", "2027-01-10").action], ["contradicts", "review"]);
eq("too early → revisit", A(three(N, N, N), "wheat", "2026-12-16").action, "revisit");
eq("uncertain in season → review", A(three(N, N, N), "wheat").action, "review");
eq("conflict is never a revisit", A(three(W, M, N), "wheat", "2026-12-16").action, "review");
eq("no rule for rice", [A(three(W, W, N), "rice").check, A(three(N, N, N), "rice").action], ["no_rule", "review"]);
eq("incomplete", A({ wide: W }, "wheat").check, "incomplete");
eq("wheat ears in December → review", A(three(W, W, N), "wheat", "2026-12-16").action, "review");
eq("works without a state", A(three(M, M, M), "mustard", "2026-12-16", "", "").check, "supports");
// the calendar and the declaration must never change the visual result
{ const sh = three(M, M, N), before = JSON.stringify([sh, F.fuseShots(sh)]); for (const d of ["", "wheat", "mustard", "rice"]) for (const t of ["2026-09-01", "2026-12-16", "2027-06-30"]) A(sh, d, t); eq("visual result unchanged by declaration and date", JSON.stringify([sh, F.fuseShots(sh)]), before); }
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
