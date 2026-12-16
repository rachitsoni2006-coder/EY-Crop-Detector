/* field_check.js – logic of the guided field check. Pure functions, no DOM; runs in the browser and in Node.

   Three separate pieces of evidence, never mixed:
     1. VISUAL    fuseBurst() + fuseShots(): what three photos of one field show. Takes no declaration, date or place.
     2. DECLARED  assess(): compares the finished visual result with the farmer's declaration.
     3. CALENDAR  calendar(): what the crop should look like on this date in this state. It can add a note or ask for
                  a later visit. It never changes the visual result.
   Formulas and sources: FIELD_CHECK.md */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./crop_rules.js"));
  else root.FieldCheck = factory(root.CropRules);
})(typeof self !== "undefined" ? self : this, function (CR) {
  "use strict";

  const SHOTS = [
    { id: "wide", name: "Wide field", region: "field", how: "Stand at the field edge. Keep the horizon in the top third of the picture." },
    { id: "plants", name: "Plants", region: "live", how: "Hold the phone at knee to waist height, 1–2 m from the plants." },
    { id: "close", name: "Close-up", region: "box", how: "Fill the white box with one ear, flower or pod stem. If there is none, use a leaf." }
  ];

  /* ---------------- 1. visual evidence ---------------- */
  const NEED_SHOTS = 2;       // crops must agree in at least 2 of the 3 shots, and no shot may show another crop

  /** Several camera frames of ONE shot → one result. A crop needs more than half of all frames and no rival crop. */
  function fuseBurst(frames) {
    if (!frames.length) return { vote: "none", stage: null, usable: false, reason: "No frame captured" };
    const usable = frames.filter(f => f.usable), crops = [...new Set(usable.filter(f => f.vote !== "none").map(f => f.vote))];
    if (!usable.length) return { vote: "none", stage: null, usable: false, reason: frames[frames.length - 1].reason };
    if (crops.length > 1) return { vote: "none", stage: null, usable: true, conflict: crops, reason: `Frames disagree (${crops.join(" / ")})` };
    const hits = usable.filter(f => f.vote !== "none");
    if (2 * hits.length > frames.length) { const b = hits[hits.length - 1]; return { vote: b.vote, stage: b.stage, usable: true, reason: b.reason }; }
    const none = usable.find(f => f.vote === "none");
    return { vote: "none", stage: null, usable: true, reason: none ? none.reason : "Too few clear frames – hold steady" };
  }

  /** shots = {wide, plants, close}: results of fuseBurst() or analyzeFrame(). → {label, agree, complete, reason} */
  function fuseShots(shots) {
    const got = SHOTS.filter(s => shots[s.id]), missing = SHOTS.filter(s => !shots[s.id]);
    const out = (label, agree, reason, extra) => Object.assign({ label, agree, complete: !missing.length, reason }, extra);
    if (missing.length) return out("uncertain", 0, "Still needed: " + missing.map(s => s.name.toLowerCase()).join(", "));
    const bad = got.filter(s => !shots[s.id].usable), seen = new Set();
    for (const s of got) { const r = shots[s.id]; if (r.vote !== "none") seen.add(r.vote); (r.conflict || []).forEach(c => seen.add(c)); }
    const crops = [...seen];
    if (crops.length > 1) return out("uncertain", 0, `The photos show different crops (${crops.join(" and ")}) – mixed field, border or wrong detection`, { conflict: crops });
    const hits = got.filter(s => shots[s.id].vote !== "none");
    if (hits.length >= NEED_SHOTS) return out(crops[0], hits.length, `${hits.length} of 3 photos show ${crops[0]}, none shows another crop`);
    if (bad.length) return out("uncertain", hits.length, "Retake: " + bad.map(s => `${s.name.toLowerCase()} (${shots[s.id].reason})`).join(", "));
    return out("uncertain", hits.length, hits.length ? `Only 1 of 3 photos shows ${crops[0]} – not enough` : "No photo shows flowers or ears clearly enough");
  }

  /* ---------------- 3. crop calendar ---------------- */
  // Day numbers are UTC days, so time zones and clock changes cannot shift a date.
  const DAY = 86400000;
  const toDay = iso => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso || ""); if (!m) return null; const t = Date.UTC(+m[1], m[2] - 1, +m[3]), d = new Date(t); return d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3] ? t / DAY : null; };
  const iso = d => new Date(Math.round(d) * DAY).toISOString().slice(0, 10);
  const nice = d => { const x = new Date(Math.round(d) * DAY); return x.getUTCDate() + " " + "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ")[x.getUTCMonth()] + " " + x.getUTCFullYear(); };

  // Wheat, days after sowing [late-sown mean, timely-sown mean], national trials 2000–23 (Mohan et al., J. Cereal Research 17(2), Table 1)
  const WHEAT = { NWPZ: { show: [82.7, 97.2], ripe: [122, 144] }, NEPZ: { show: [67.8, 80.1], ripe: [107, 123] },
                  CZ: { show: [62.7, 68.0], ripe: [107, 118] }, PZ: { show: [56.5, 61.0], ripe: [98.2, 106] } };
  // Indian mustard, days after sowing [earliest, latest variety], 12 varieties (Jat et al., Indian J. Agric. Sci. 92(3), 2022)
  const MUSTARD = { show: [46, 60], ripe: [89, 129] };
  const ORGAN = { wheat: "ears", mustard: "flowers" };
  // Sowing windows [month, day]. typical = recommended, all = full range.
  const SOW = { wheat: { typical: [[11, 1], [11, 15]], all: [[11, 1], [12, 15]] }, mustard: { typical: [[10, 10], [10, 25]], all: [[9, 15], [11, 30]] } };

  // zone = wheat zone; wheat / mustard = harvest season [month, day] from the Ministry of Agriculture (Appendix II)
  const S = (name, zone, wheat, mustard) => ({ name, zone, harvest: { wheat, mustard } });
  const FM = [[2, 1], [3, 31]];
  const STATES = {
    punjab: S("Punjab", "NWPZ", [[4, 1], [5, 31]], [[3, 1], [4, 30]]),
    haryana: S("Haryana", "NWPZ", [[4, 11], [4, 30]], FM),
    up_west: S("Uttar Pradesh – west", "NWPZ", [[4, 1], [4, 20]], FM),
    up_east: S("Uttar Pradesh – east", "NEPZ", [[4, 1], [4, 20]], FM),
    up_jhansi: S("Uttar Pradesh – Jhansi division", "CZ", [[4, 1], [4, 20]], FM),
    rajasthan: S("Rajasthan (except Kota, Udaipur)", "NWPZ", [[3, 1], [4, 30]], FM),
    rajasthan_s: S("Rajasthan – Kota, Udaipur", "CZ", [[3, 1], [4, 30]], FM),
    mp: S("Madhya Pradesh", "CZ", [[2, 11], [3, 31]], FM),
    gujarat: S("Gujarat", "CZ", [[2, 1], [3, 31]], FM),
    bihar: S("Bihar", "NEPZ", [[3, 11], [4, 30]], FM),
    west_bengal: S("West Bengal", "NEPZ", [[3, 1], [4, 30]], FM),
    odisha: S("Odisha", "NEPZ", [[3, 1], [4, 30]], FM),
    assam: S("Assam", "NEPZ", [[3, 1], [4, 30]], FM),
    maharashtra: S("Maharashtra", "PZ", [[2, 1], [3, 31]], FM),
    karnataka: S("Karnataka", "PZ", [[1, 1], [2, 28]], [[2, 1], [2, 28]])
  };
  const SLACK = 10;           // days of tolerance: varieties, weather and field differences

  /** What `crop` should look like on `date`. sown (optional, yyyy-mm-dd) replaces the state's sowing window.
      → {status, text, from, by, harvest}; status: unknown | not_sown | too_early | may_show | should_show | after_harvest */
  function calendar(crop, stateId, date, sown) {
    const st = STATES[stateId], d = toDay(date), organ = ORGAN[crop];
    if (!organ || !st || d === null) return { status: "unknown", text: !organ ? "No calendar for this crop" : "Choose the state and date to use the crop calendar" };
    const p = crop === "wheat" ? WHEAT[st.zone] : MUSTARD, x = new Date(d * DAY);
    const s = sown ? toDay(sown) : null;
    if (sown && s === null) return { status: "unknown", text: "Sowing date is not valid" };
    if (s !== null && s > d) return { status: "unknown", text: "Sowing date is after the visit date" };
    if (s !== null && d - s > 240) return { status: "unknown", text: "Sowing date is more than 8 months before the visit – check it" };
    // rabi season year: August onwards belongs to the coming harvest
    const y = x.getUTCMonth() >= 7 ? x.getUTCFullYear() : x.getUTCFullYear() - 1;
    const on = ([m, day]) => Date.UTC(m >= 8 ? y : y + 1, m - 1, day) / DAY;
    const H = st.harvest[crop].map(on), T = SOW[crop].typical.map(on), A = SOW[crop].all.map(on);
    // a state that harvests early must also sow early: widen the window so its harvest start is possible
    const s0 = s !== null ? s : Math.min(A[0], Math.round(H[0] - p.ripe[1])), s1 = s !== null ? s : A[1];
    const from = Math.round(s0 + p.show[0]), by = Math.round(s1 + p.show[1]);              // all fields
    const tf = s !== null ? from : Math.round(T[0] + p.show[0]), tb = s !== null ? by : Math.round(T[1] + p.show[1]);   // typical fields
    const end = s !== null ? Math.round(s + p.ripe[1]) + 2 * SLACK : H[1] + SLACK;
    const r = { from: iso(tf), by: iso(tb), harvest: H.map(iso), zone: st.zone };
    const when = `${organ} usually appear between ${nice(tf)} and ${nice(tb)}`;
    if (d > end) return Object.assign(r, { status: "after_harvest", text: `${crop} is normally harvested by now` });
    if (d < s0) return Object.assign(r, { status: "not_sown", text: `${crop} is normally not sown yet; ${when}` });
    if (d < from - SLACK) return Object.assign(r, { status: "too_early", text: `Too early to see ${organ} on ${crop}; ${when}` });
    if (d < (s !== null ? by + SLACK : tb)) return Object.assign(r, { status: "may_show", text: `${crop} may or may not show ${organ} yet; ${when}` });
    return Object.assign(r, { status: "should_show", text: `${crop} should normally show ${organ}${crop === "mustard" ? " or pods" : ""} by now; ${when}` });
  }

  /* ---------------- 2. declaration check + next step ---------------- */
  // growth stages that need flowers / ears, to notice a detection that does not fit the date
  const SHOWS_ORGAN = { wheat: ["heads_closeup", "ripe_field", "heading"], mustard: ["flowers_closeup", "flowers_field", "flowers_sparse", "mature"] };

  /** visual = fuseShots() result, shots = same input. → {check, answer, action, next, notes}
      check: not_declared | incomplete | supports | contradicts | not_enough | no_rule;  action: none | revisit | review | finish */
  function assess(visual, shots, declared, stateId, date, sown) {
    const d = String(declared || "").trim().toLowerCase(), notes = [];
    if (!visual.complete) return { check: "incomplete", answer: "Take all three photos first", action: "finish", next: visual.reason, notes };
    const seen = visual.label !== "uncertain" ? visual.label : null;
    if (seen && ORGAN[seen]) {
      // the farmer's sowing date belongs to the declared crop only
      const c = calendar(seen, stateId, date, d === seen ? sown : ""), organ = SHOTS.some(s => shots[s.id] && shots[s.id].vote === seen && (SHOWS_ORGAN[seen] || []).includes(shots[s.id].stage));
      if (organ && ["not_sown", "too_early", "after_harvest"].includes(c.status)) notes.push(`Unusual for the date: the photos show ${seen} ${ORGAN[seen]}, but ${c.text.charAt(0).toLowerCase() + c.text.slice(1)}`);
    }
    if (seen === "wheat") notes.push("Barley, rye and oats look like wheat to these rules");
    const cal = d ? calendar(d, stateId, date, sown) : null, out = (check, answer, action, next) => ({ check, answer, action, next, notes, calendar: cal });
    if (!d) return out("not_declared", "No declared crop chosen", "none", "Choose the declared crop to compare");
    const cmp = CR.compareWithDeclaration(d, visual.label).status;
    if (!(d in ORGAN)) return out("no_rule", `These rules cannot check ${d}`, "review", "Send to a person for review");
    if (cmp === "consistent") return notes.some(n => n.startsWith("Unusual"))
      ? out("supports", `Photos support ${d}, but not the date`, "review", "Send to a person for review")
      : out("supports", `Photos support ${d}`, "none", "No further check needed from the photos");
    if (cmp === "possible_mismatch") return out("contradicts", `Photos do not match ${d}: they look like ${visual.label}`, "review", "Send to a person for review. A mismatch is not proof of fraud: the field may be mixed, or the rules may be wrong");
    if (cal && cal.status === "too_early" && !visual.conflict) return out("not_enough", "Photos do not show enough", "revisit", `Visit again when ${ORGAN[d]} are out, usually ${nice(toDay(cal.from))} to ${nice(toDay(cal.by))}`);
    return out("not_enough", "Photos do not show enough", "review", "Retake the photos if possible, otherwise send to a person for review");
  }

  return { SHOTS, STATES, SOW, WHEAT, MUSTARD, fuseBurst, fuseShots, calendar, assess };
});
