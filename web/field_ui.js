/* field_ui.js – page code of the guided field check. Logic is in field_check.js, frame analysis in live.js.
   Only the analysis results are kept, in memory. Photos, date and place are never stored or sent. */
(function () {
  "use strict";
  const FC = window.FieldCheck, LC = window.LiveCrop, $ = id => document.getElementById(id);
  if (!FC || !LC) return;
  const FRAMES = 5, GAP = 150;                    // one camera photo = 5 frames, 150 ms apart
  const esc = s => String(s).replace(/[&<>]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[ch]), cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  let shots = {}, now = 0, busy = false, run = 0;   // run: "Start again" cancels a capture that is still going

  for (const [id, s] of Object.entries(FC.STATES)) $("fc_state").add(new Option(s.name, id));
  { const t = new Date(), p = n => String(n).padStart(2, "0"); $("fc_date").value = `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`; }

  function steps() {
    $("fc_steps").innerHTML = FC.SHOTS.map((s, i) => {
      const r = shots[s.id], state = !r ? (i === now ? "Next" : "Not taken") : r.usable ? "Taken" : "Retake";
      return `<li><button data-i="${i}" class="${i === now ? "now " : ""}${!r ? "" : r.usable ? "done" : "redo"}"${busy ? " disabled" : ""}${i === now ? ' aria-current="step"' : ""}>${i + 1}. ${s.name}<small>${state}</small></button></li>`;
    }).join("");
    const s = FC.SHOTS[now], r = shots[s.id];
    $("fc_how").textContent = s.how;
    $("fc_take").textContent = busy ? "Hold still…" : `${r ? "Retake" : "Take"} photo ${now + 1}`;
    for (const id of ["fc_take", "fc_file"]) $(id).disabled = busy;
  }

  function result() {
    const v = FC.fuseShots(shots), decl = $("fc_decl").value, state = $("fc_state").value, date = $("fc_date").value, sown = $("fc_sown").value;
    if (!v.complete) $("fc_res").innerHTML = "";
    else {
      const a = FC.assess(v, shots, decl, state, date, sown);
      const label = v.label === "uncertain" ? "Uncertain" : "Likely " + v.label;
      let h = `<div class="res ${v.label === "uncertain" ? "c-unc" : "c-crop"}">Photos: ${label}</div><p>${esc(v.reason)}</p>`;
      if (decl) h += `<h3>Compared with the declaration</h3><p><b>${esc(a.answer)}</b></p><p>${esc(a.next)}</p>`;
      h += a.notes.map(n => `<p class="note">${esc(n)}</p>`).join("");
      h += `<details><summary>What each photo showed</summary><table><tr><th>Photo</th><th style="text-align:left">Result</th><th style="text-align:left">Reason</th></tr>${FC.SHOTS.map(s => { const r = shots[s.id]; return `<tr><td>${s.name}</td><td style="text-align:left">${!r.usable ? "Not usable" : r.vote === "none" ? "Uncertain" : cap(r.vote)}</td><td style="text-align:left">${esc(r.reason)}</td></tr>`; }).join("")}</table></details>`;
      $("fc_res").innerHTML = h;
    }
    const crops = decl ? [decl] : ["wheat", "mustard"];
    $("fc_cal").innerHTML = !state || !date ? "" : `<h3>Crop calendar (does not change the photo result)</h3>` +
      crops.map(c => `<p>${esc(cap(FC.calendar(c, state, date, decl ? sown : "").text))}</p>`).join("") +
      (sown && !decl ? "<p>Choose the declared crop to use the sowing date</p>" : "");
  }
  const refresh = () => { steps(); result(); };

  function store(i, r) {
    shots[FC.SHOTS[i].id] = r;
    if (!r.usable) { $("fc_msg").textContent = `Photo ${i + 1} cannot be used: ${r.reason}`; now = i; return; }
    $("fc_msg").textContent = "";
    const next = FC.SHOTS.findIndex(s => !shots[s.id] || !shots[s.id].usable);
    now = next < 0 ? i : next;
  }

  async function capture(i, frames) {
    const id = run; busy = true; $("fc_msg").textContent = ""; steps();
    try { const r = await frames(() => id === run); if (id === run) store(i, r); }
    catch (e) { if (id === run) $("fc_msg").textContent = "Could not read the photo: " + e.message; }
    if (id === run) { busy = false; refresh(); }
  }

  $("fc_take").onclick = () => {
    if (!LC.cameraReady()) { $("fc_msg").textContent = "Start the camera first, or choose a photo"; return; }
    const i = now, region = FC.SHOTS[i].region;
    capture(i, async alive => {
      const out = [];
      for (let k = 0; k < FRAMES && alive(); k++) {
        if (!LC.cameraReady()) throw new Error("the camera stopped");
        out.push(LC.analyzeRegion(LC.video, LC.video.videoWidth, LC.video.videoHeight, region));
        await new Promise(res => setTimeout(res, GAP));
      }
      return FC.fuseBurst(out);
    });
  };
  $("fc_file").onchange = e => {
    const f = e.target.files[0], i = now; e.target.value = ""; if (!f) return;
    capture(i, async () => {
      const bmp = await createImageBitmap(f).catch(() => { throw new Error("this file is not a supported image"); });
      // shrink to ≤512 px first, like every other photo path
      const k = Math.min(1, 512 / Math.max(bmp.width, bmp.height)), c = document.createElement("canvas");
      c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k); c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
      return FC.fuseBurst([LC.analyzeRegion(c, c.width, c.height, FC.SHOTS[i].region)]);
    });
  };
  $("fc_steps").onclick = e => { const b = e.target.closest("button"); if (b && !busy) { now = +b.dataset.i; $("fc_msg").textContent = ""; steps(); } };
  $("fc_reset").onclick = () => { run++; busy = false; shots = {}; now = 0; $("fc_msg").textContent = ""; $("fc_decl").value = ""; $("fc_sown").value = ""; refresh(); };
  for (const id of ["fc_decl", "fc_state", "fc_date", "fc_sown"]) $(id).onchange = result;
  refresh();
})();
