/* live.js – camera / clip / image capture UI for crop_rules.js.
   Capture is kept separate from classification: every source is reduced to
   the same guide-box crop and passed to CropRules.analyzeFrame().
   Frames are read into one reusable in-memory canvas and overwritten; nothing
   is saved or uploaded. */
(function () {
  "use strict";
  const CR = window.CropRules, S = CR.DEFAULT_CONFIG.analysisSize, GUIDE = 0.6;   // guide box = 60 % of the short side
  const $ = id => document.getElementById(id);
  const video = $("lv_video"), ov = $("lv_ov"), off = document.createElement("canvas");
  off.width = off.height = S;
  const octx = off.getContext("2d", { willReadFrequently: true });
  let stab = new CR.Stabilizer(), stream = null, timer = null, last = null, lastStable = null, objUrl = null, scanning = false;

  const guideBox = (w, h) => { const s = Math.round(GUIDE * Math.min(w, h)); return { x: (w - s) >> 1, y: (h - s) >> 1, w: s, h: s }; };
  function grab(src, w, h, whole) { return grabRect(src, whole ? { x: 0, y: 0, w, h } : guideBox(w, h)); }
  function grabRect(src, g) {
    const sc = S / Math.max(g.w, g.h), dw = Math.round(g.w * sc), dh = Math.round(g.h * sc);
    if (off.width !== dw || off.height !== dh) { off.width = dw; off.height = dh; }
    octx.drawImage(src, g.x, g.y, g.w, g.h, 0, 0, dw, dh);
    return { img: octx.getImageData(0, 0, dw, dh), g, sc };
  }

  /* v1.0: the guide box AND the field below the horizon of the whole frame, combined by CropRules.combineViews().
     The horizon is found on a ≤512 px copy (the dashboard's detector); the field crop comes from that copy, like photos. */
  const small = document.createElement("canvas"), sctx = small.getContext("2d", { willReadFrequently: true });
  function analyzeLive(src, w, h) {
    const { img, g, sc } = grab(src, w, h, false);
    const box = CR.analyzeFrame(img);
    let field = null;
    if (window.LL && LL.prepare && LL.detectHorizon) {
      const k = Math.min(1, 512 / Math.max(w, h)), sw = Math.round(w * k), sh = Math.round(h * k);
      if (small.width !== sw || small.height !== sh) { small.width = sw; small.height = sh; }
      sctx.drawImage(src, 0, 0, sw, sh);
      const hy = Math.max(0, Math.min(sh - 16, Math.round(LL.detectHorizon(LL.prepare(sctx.getImageData(0, 0, sw, sh).data, sw, sh)).hy)));
      field = CR.analyzeFrame(grabRect(small, { x: 0, y: hy, w: sw, h: sh - hy }).img);
    }
    const r = CR.combineViews(box, field);
    r.ms = +(box.ms + (field ? field.ms : 0)).toFixed(1);
    return { r, g, sc, box };
  }

  /* ---------------- live loop (camera or playing clip) ---------------- */
  function tick() {
    if (!video.videoWidth || video.paused || video.readyState < 2) { if (stab.expire(performance.now())) show(null, null); return; }
    const { r, g, sc, box } = analyzeLive(video, video.videoWidth, video.videoHeight);
    const st = stab.push(r, performance.now());
    last = { r: box, g, sc }; show(st, r);
  }
  function startLoop() { stopLoop(); $("lv_hint").style.display = "none"; stab.reset(); timer = setInterval(tick, 1000 / (+$("lv_fps").value || 5)); requestAnimationFrame(draw); }
  function stopLoop() { if (timer) clearInterval(timer); timer = null; }

  async function startCamera() {
    stopAll();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg("Camera API not available. Open the page from http://localhost (see README)."); return; }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      video.srcObject = stream; await video.play(); msg(""); startLoop();
    } catch (e) { msg("Could not open camera: " + e.message); }
  }
  function playClip(file) {
    stopAll(); msg(""); objUrl = URL.createObjectURL(file);
    video.srcObject = null; video.src = objUrl; video.loop = true; video.muted = true;
    video.play().then(startLoop).catch(e => msg("Cannot play this clip: " + e.message));
  }
  function stopAll() {
    stopLoop(); scanning = false;
    if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
    video.pause(); video.srcObject = null; video.removeAttribute("src"); video.load();
    if (objUrl) { URL.revokeObjectURL(objUrl); objUrl = null; }
    stab.reset(); last = null; show(null, null); clearOv(); $("lv_hint").style.display = "flex";
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) { stab.reset(); show(null, null); } });

  /* ---------------- display ---------------- */
  function msg(t) { $("lv_msg").textContent = t; }
  function show(st, r) {
    const el = $("lv_label");
    if (!st) { el.textContent = "Uncertain"; el.className = "res c-unc"; $("lv_reason").textContent = "Point the box at a flower or grain head"; $("lv_dbg").textContent = ""; lastStable = null; return; }
    lastStable = st;
    el.textContent = st.display; el.className = "res " + (st.label === "uncertain" ? "c-unc" : "c-crop");
    $("lv_reason").textContent = st.stage ? `${st.reason} (${st.stage})` : st.reason;
    const q = r.quality, f = v => v.toFixed(2);
    $("lv_dbg").textContent = `view ${r.view || "box"} · votes [${st.votes.join(", ")}] · scores ${JSON.stringify(r.scores)} · luma ${f(q.meanLuma)} clip ${f(q.clipFrac)} contrast ${f(q.contrast)} sharp ${f(q.sharpness)} plant ${f(q.plantFrac)} · ${r.ms} ms/frame`;
  }
  function clearOv() { ov.getContext("2d").clearRect(0, 0, ov.width, ov.height); }
  function draw() {
    if (!timer) return;
    const w = video.videoWidth, h = video.videoHeight;
    if (w) {
      if (ov.width !== w || ov.height !== h) { ov.width = w; ov.height = h; }
      const c = ov.getContext("2d"), g = guideBox(w, h), lw = Math.max(2, w / 300);
      c.clearRect(0, 0, w, h);
      c.fillStyle = "#0006"; c.fillRect(0, 0, w, g.y); c.fillRect(0, g.y + g.h, w, h - g.y - g.h); c.fillRect(0, g.y, g.x, g.h); c.fillRect(g.x + g.w, g.y, w - g.x - g.w, g.h);
      const lab = lastStable ? lastStable.label : "uncertain";
      c.strokeStyle = lab === "uncertain" ? "#fff" : "#7CFC00"; c.lineWidth = lw * 1.5; c.strokeRect(g.x, g.y, g.w, g.h);
      if ($("lv_show").checked && last && last.r.usable) {
        const k = 1 / last.sc, X = x => last.g.x + x * k, Y = y => last.g.y + y * k;
        c.lineWidth = lw; c.strokeStyle = "#ffeb3b";
        for (const b of last.r.crops.mustard.boxes) c.strokeRect(X(b.x0) - 2, Y(b.y0) - 2, (b.x1 - b.x0 + 1) * k + 4, (b.y1 - b.y0 + 1) * k + 4);
        c.strokeStyle = "#00e5ff";
        for (const b of last.r.crops.wheat.boxes) {
          c.save(); c.translate(X(b.cx), Y(b.cy)); c.rotate(b.angle); c.strokeRect(-b.length * k / 2, -b.width * k / 2, b.length * k, b.width * k); c.restore();
        }
      }
    }
    requestAnimationFrame(draw);
  }

  /* ---------------- recorded clip: deterministic frame-by-frame scan ---------------- */
  const seek = t => new Promise(res => { const h = () => { video.removeEventListener("seeked", h); res(); }; video.addEventListener("seeked", h); video.currentTime = t; });
  async function scanClip(file) {
    stopAll(); objUrl = URL.createObjectURL(file); video.src = objUrl; video.muted = true;
    await new Promise((res, rej) => { video.onloadeddata = res; video.onerror = () => rej(new Error("cannot decode")); }).catch(e => { msg("Cannot read clip: " + e.message); throw e; });
    if (!isFinite(video.duration)) { await seek(1e9); }          // WebM from MediaRecorder often reports Infinity until seeked to the end
    if (!isFinite(video.duration)) { msg("Clip has no readable duration – re-encode it as MP4"); return; }
    const fps = +$("lv_fps").value || 5, dt = 1 / fps, st = new CR.Stabilizer(), rows = [];
    scanning = true; msg("Scanning " + file.name + "…");
    for (let t = 0; t < video.duration && scanning; t += dt) {
      await seek(t);
      const { r } = analyzeLive(video, video.videoWidth, video.videoHeight);
      const s = st.push(r, t * 1000);
      rows.push({ file: file.name, t: t.toFixed(2), frame_vote: r.vote, shown: s.display, mustard: r.scores.mustard ?? "", wheat: r.scores.wheat ?? "", sunflower: r.scores.sunflower ?? "", usable: r.usable, reason: s.reason });
    }
    scanning = false;
    const n = k => rows.filter(x => x.shown === k).length;
    msg(`${file.name}: ${rows.length} frames at ${fps} fps → Likely wheat ${n("Likely wheat")}, Likely mustard ${n("Likely mustard")}, Uncertain ${n("Uncertain")}`);
    table(rows);
  }

  /* ---------------- still images / folder: batch check + threshold calibration ---------------- */
  // Truth comes from the path: .../wheat/<stage>/x.jpg, .../mustard/<stage>/x.jpg, or .../hard-cases/x.jpg
  function truth(path) {
    const segs = path.toLowerCase().split("/"), base = segs.pop();
    const ci = segs.findIndex(s => s === "wheat" || s === "mustard");
    if (ci >= 0) return { crop: segs[ci], stage: segs[ci + 1] || "(no stage folder)", accept: [segs[ci]] };
    if (segs.includes("hard-cases")) {      // the wrong crop is an error; Uncertain is always acceptable
      const acc = ["uncertain"]; for (const c of Object.keys(CR.CROPS)) if (base.includes(c)) acc.push(c);
      return { crop: "hard-case", stage: base.replace(/\.\w+$/, "").replace(/[_\- ]?\d+$/, ""), accept: acc };
    }
    if (/^mustard/.test(base)) return { crop: "mustard", stage: "(no stage folder)", accept: ["mustard"] };
    if (/^wheat/.test(base)) return { crop: "wheat", stage: "(no stage folder)", accept: ["wheat"] };
    return { crop: "unlabelled", stage: "", accept: ["uncertain"] };
  }
  function fieldHorizon(bmp) {   // the mentor dashboard's own horizon detector, on a ≤512 px copy
    if (!window.LL || !LL.prepare || !LL.detectHorizon) return 0;
    const sc = Math.min(1, 512 / Math.max(bmp.width, bmp.height)), w = Math.round(bmp.width * sc), h = Math.round(bmp.height * sc);
    const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.drawImage(bmp, 0, 0, w, h);
    return LL.detectHorizon(LL.prepare(g.getImageData(0, 0, w, h).data, w, h)).hy / sc;
  }
  async function scanImages(files) {
    stopAll(); const mode = $("lv_region").value, rows = [], meas = [];
    files = [...files].filter(f => /^image\//.test(f.type)).sort((a, b) => (a.webkitRelativePath || a.name).localeCompare(b.webkitRelativePath || b.name));
    let i = 0;
    for (const f of files) {
      const path = f.webkitRelativePath || f.name; msg(`Checking ${++i}/${files.length}…`);
      const bmp = await createImageBitmap(f).catch(() => null);
      if (!bmp) { rows.push({ file: path, result: "unreadable" }); continue; }
      // Same path as the dashboard: shrink to ≤512 px first, then crop and resample to 224.
      // (The rules are sensitive to the resampling path, so photos must be prepared identically.)
      const sc = Math.min(1, 512 / Math.max(bmp.width, bmp.height)), sw = Math.round(bmp.width * sc), sh = Math.round(bmp.height * sc);
      const src = document.createElement("canvas"); src.width = sw; src.height = sh; src.getContext("2d").drawImage(bmp, 0, 0, sw, sh); bmp.close();
      let img;
      let r;
      if (mode === "live") r = analyzeLive(src, sw, sh).r;
      else {
        if (mode === "field") { const hy = Math.max(0, Math.min(sh - 16, Math.round(fieldHorizon(src)))); img = grabRect(src, { x: 0, y: hy, w: sw, h: sh - hy }).img; }
        else img = grab(src, sw, sh, mode === "whole").img;
        r = CR.analyzeFrame(img);
      }
      const got = r.vote === "none" ? "uncertain" : r.vote, t = truth(path);
      const verdict = t.accept.includes(got) ? "ok" : got === "uncertain" ? "missed (uncertain)" : "WRONG CROP";
      const row = { file: path, crop: t.crop, stage: t.stage, result: got, result_stage: r.stage ? CR.stageName(r.vote, r.stage) : "", verdict,
        mustard: r.scores.mustard ?? "", wheat: r.scores.wheat ?? "", sunflower: r.scores.sunflower ?? "", usable: r.usable, reason: r.reason };
      if (r.measurements) for (const [k, v] of Object.entries(r.measurements)) row["m_" + k] = v;
      rows.push(row);
      if (r.measurements && (t.crop === "wheat" || t.crop === "mustard")) meas.push({ crop: t.crop, stage: t.stage, m: r.measurements });
    }
    const c = k => rows.filter(x => x.verdict === k).length;
    msg(`${rows.length} images (single frame each, no voting): ok ${c("ok")}, missed ${c("missed (uncertain)")}, wrong crop ${c("WRONG CROP")}`);
    table(rows); report(rows, meas);
  }

  /* Calibration report: per-stage results, and how well each measurement separates
     wheat from mustard on the labelled photos (best single threshold). */
  function bestSplit(a, b) {       // a = wheat values, b = mustard values
    const all = [...a.map(v => [v, 0]), ...b.map(v => [v, 1])].sort((x, y) => x[0] - y[0]);
    let best = { acc: 0.5, t: null, dir: "" }, aB = 0, bB = 0;
    for (let i = 0; i < all.length - 1; i++) {
      if (all[i][1] === 0) aB++; else bB++;
      if (all[i][0] === all[i + 1][0]) continue;
      const t = (all[i][0] + all[i + 1][0]) / 2, acc = 0.5 * ((a.length - aB) / a.length + bB / b.length);
      if (acc > best.acc) best = { acc, t, dir: ">" }; if (1 - acc > best.acc) best = { acc: 1 - acc, t, dir: "<" };
    }
    return best;
  }
  const q = (arr, p) => { const s = [...arr].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN; };
  function report(rows, meas) {
    const el = $("lv_report"); if (!el) return;
    const groups = {};
    for (const r of rows) { if (!r.crop) continue; const k = r.crop + " / " + (r.stage || "–"); (groups[k] = groups[k] || { n: 0, ok: 0, miss: 0, wrong: 0 }); const g = groups[k]; g.n++; if (r.verdict === "ok") g.ok++; else if (r.verdict === "WRONG CROP") g.wrong++; else g.miss++; }
    let h = `<h2 style="margin-top:10px">Results by crop and growth stage</h2><table><tr><th>Folder</th><th>Images</th><th>OK</th><th>Uncertain</th><th>Wrong crop</th></tr>${Object.entries(groups).map(([k, g]) => `<tr${g.wrong ? ' style="background:#fde8e8"' : ""}><td>${k}</td><td>${g.n}</td><td>${g.ok}</td><td>${g.miss}</td><td>${g.wrong}</td></tr>`).join("")}</table>`;
    const W = meas.filter(x => x.crop === "wheat"), M = meas.filter(x => x.crop === "mustard");
    if (W.length >= 3 && M.length >= 3) {
      const keys = Object.keys(W[0].m), f = v => (Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(3));
      const lines = keys.map(k => { const a = W.map(x => x.m[k]), b = M.map(x => x.m[k]), s = bestSplit(a, b); return { k, a, b, s }; }).sort((x, y) => y.s.acc - x.s.acc);
      h += `<h2 style="margin-top:10px">Which measurements separate wheat from mustard (${W.length} wheat, ${M.length} mustard usable photos)</h2>
       <table><tr><th>Measurement</th><th>Wheat median [p10–p90]</th><th>Mustard median [p10–p90]</th><th>Best single rule</th><th>Balanced accuracy</th></tr>
       ${lines.map(({ k, a, b, s }) => `<tr><td>${k}</td><td>${f(q(a, .5))} [${f(q(a, .1))}–${f(q(a, .9))}]</td><td>${f(q(b, .5))} [${f(q(b, .1))}–${f(q(b, .9))}]</td><td>${s.t == null ? "–" : `wheat if ${k} ${s.dir} ${f(s.t)}`}</td><td>${(100 * s.acc).toFixed(0)}%</td></tr>`).join("")}</table>
       <p class="note">These splits are fitted on the same photos they are scored on, so they are optimistic. Pick thresholds here, then check them on photos from <b>other fields</b> before changing DEFAULT_CONFIG. Download the CSV for per-stage values.</p>`;
    } else h += `<p class="small">Add at least 3 usable wheat and 3 usable mustard photos (in wheat/ and mustard/ folders) to see the threshold report.</p>`;
    el.innerHTML = h;
  }

  let lastRows = [];
  function table(rows) {
    lastRows = rows; if (!rows.length) { $("lv_table").innerHTML = ""; if ($("lv_report")) $("lv_report").innerHTML = ""; return; }
    const keys = Object.keys(rows[0]).filter(k => !k.startsWith("m_")), esc = s => String(s).replace(/[&<>]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]);
    $("lv_table").innerHTML = `<table><tr>${keys.map(k => `<th>${k}</th>`).join("")}</tr>${rows.map(r => `<tr${r.verdict === "WRONG CROP" ? ' style="background:#fde8e8"' : ""}>${keys.map(k => `<td>${esc(r[k] ?? "")}</td>`).join("")}</tr>`).join("")}</table>`;
    $("lv_csv").style.display = "inline-block";
  }
  function csv() {
    if (!lastRows.length) return; const keys = [...new Set(lastRows.flatMap(r => Object.keys(r)))], q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([[keys.join(","), ...lastRows.map(r => keys.map(k => q(r[k])).join(","))].join("\n")], { type: "text/csv" }));
    a.download = "crop_rules_results.csv"; a.click();
  }

  /* ---------------- wiring ---------------- */
  $("lv_cam").onclick = startCamera;
  $("lv_stop").onclick = () => { stopAll(); msg(""); };
  $("lv_clip").onchange = e => { const f = e.target.files[0]; if (f) playClip(f); e.target.value = ""; };
  $("lv_scan").onchange = e => { const f = e.target.files[0]; if (f) scanClip(f).catch(() => {}); e.target.value = ""; };
  $("lv_imgs").onchange = e => { scanImages(e.target.files); e.target.value = ""; };
  $("lv_dir").onchange = e => { scanImages(e.target.files); e.target.value = ""; };
  $("lv_fps").onchange = () => { if (timer) startLoop(); };
  $("lv_csv").onclick = csv;
  $("lv_ver").textContent = CR.RULES_VERSION;
  show(null, null);
  /* Guided field check (field_ui.js): one analysed frame for a chosen region. Same preparation as the live view. */
  function analyzeRegion(src, w, h, region) {
    if (region === "live") return analyzeLive(src, w, h).r;
    if (region === "box") return CR.analyzeFrame(grab(src, w, h, false).img);
    const k = Math.min(1, 512 / Math.max(w, h)), sw = Math.round(w * k), sh = Math.round(h * k);
    const c = document.createElement("canvas"); c.width = sw; c.height = sh; c.getContext("2d").drawImage(src, 0, 0, sw, sh);
    const hy = Math.max(0, Math.min(sh - 16, Math.round(fieldHorizon(c))));
    return CR.analyzeFrame(grabRect(c, { x: 0, y: hy, w: sw, h: sh - hy }).img);
  }
  const cameraReady = () => !!stream && !!video.videoWidth && !video.paused && video.readyState >= 2;
  window.LiveCrop = { analyzeRegion, cameraReady, video, startCamera, playClip, scanClip, scanImages, stopAll, get lastResult() { return last && last.r; }, get stable() { return lastStable; } };
})();
