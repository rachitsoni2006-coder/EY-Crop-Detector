/* dashboard_crop.js – adds a "Wheat vs mustard" card to the mentor's photo dashboard.
   It wraps the dashboard's render() and reuses its horizon: only the field region
   (rows below the horizon) is passed to CropRules.analyzeFrame(). The dashboard's own
   code is not modified. */
(function () {
  "use strict";
  if (typeof render !== "function" || typeof CUR === "undefined" || !window.CropRules) return;
  const CR = window.CropRules, S = CR.DEFAULT_CONFIG.analysisSize;
  const out = document.getElementById("wm_out");
  const esc = s => String(s).replace(/[&<>]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]);

  /** Field region of an ImageData (rows hy..h), resampled to S px on the longest side. */
  function fieldRegion(id, hy) {
    hy = Math.max(0, Math.min(id.height - 16, Math.round(hy || 0)));
    const src = document.createElement("canvas"); src.width = id.width; src.height = id.height;
    src.getContext("2d").putImageData(id, 0, 0);
    const fh = id.height - hy, sc = S / Math.max(id.width, fh), w = Math.round(id.width * sc), h = Math.round(fh * sc);
    const dst = document.createElement("canvas"); dst.width = w; dst.height = h;
    const g = dst.getContext("2d", { willReadFrequently: true }); g.drawImage(src, 0, hy, id.width, fh, 0, 0, w, h);
    return g.getImageData(0, 0, w, h);
  }

  function show() {
    if (!out || !CUR.id || !CUR.res) return;
    const r = CR.analyzeFrame(fieldRegion(CUR.id, CUR.res.hy));
    const label = r.vote === "none" ? "Uncertain" : CR.CROPS[r.vote].label;
    const stage = r.vote === "none" ? "" : " · " + CR.stageName(r.vote, r.stage);
    const rows = r.usable ? Object.entries(r.crops).map(([k, c]) =>
      `<tr><td>${k}</td><td>${c.score.toFixed(2)}</td><td style="text-align:left">${Object.entries(c.stages).map(([s, v]) => `${s} ${v}`).join(" · ")}</td></tr>`).join("") : "";
    const m = r.measurements, mrow = m ? Object.entries(m).map(([k, v]) => `${k} ${v}`).join(" · ") : "";
    out.innerHTML = `<div class="res ${r.vote === "none" ? "c-unc" : "c-crop"}" style="font-size:1.05rem;margin-top:6px">WHEAT vs MUSTARD: ${esc(label + stage)}</div>
      <p style="margin:2px 0 6px">${esc(r.reason)}</p>
      ${rows ? `<table><tr><th>Crop</th><th>Score</th><th style="text-align:left">Growth-stage rules (off = measured, not yet calibrated)</th></tr>${rows}</table>` : ""}
      ${mrow ? `<p class="small" style="font-family:ui-monospace,monospace;word-break:break-word">${esc(mrow)}</p>` : ""}
      <p class="small">Analysed the field region below the horizon (rows ${Math.round(CUR.res.hy)}–${CUR.id.height}). Rules v${CR.RULES_VERSION}: provisional thresholds, not a calibrated probability. Separate from the land-category result above.</p>`;
  }

  const orig = render;
  // eslint-disable-next-line no-global-assign
  render = function () { const v = orig.apply(this, arguments); try { show(); } catch (e) { console.error("crop check:", e); } return v; };
  window.DashboardCrop = { show, fieldRegion };
})();
