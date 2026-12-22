/* iCONSTRUCTE Site: workshop inspections and certificates ( 15 Dec 2026).
 * Things with a certificate to renew or a regular check, each with a reminder before it's due:
 *   PAT test (portable electrical equipment), roller shutter PUWER inspection, burning gear (oxy-fuel: weekly check and
 *   yearly inspection), fire extinguishers (monthly look and yearly service, BS 5306-3), saw check and cutting fluid pH.
 * The intervals below are starting points: change them on each item (Edit) to what the inspector or maker says.
 * equip-review (supervisors, managers, directors) add items and certificates; equip-check (and equip-review) do the checks.
 *
 * Records: "inspitem"  { type, ref, location, certMonths, checkEvery (week | month | ""), phMin, phMax, status }
 *          "inspcert"  { item, done, due, by, certNo, result (Pass | Fail), fileName, fileType, fileData }
 *          "inspcheck" { item, date, answers { question: Yes | No }, ph, ok, note, photo }
 */
(function () {
  "use strict";
  const { $, esc, Data, can, setBar, sheet, toast, fmtDay, fmtDate, isoDate, parseDate, route } = IC;
  const TYPES = {
    "PAT test": { cert: 12, check: "", certLabel: "PAT test", help: "Portable electrical equipment, tested by a competent person. Add one item for all the tools, or one per tool." },
    "Roller shutter (PUWER)": { cert: 12, check: "", certLabel: "PUWER inspection", help: "Powered roller shutter door, inspected by a competent person." },
    "Burning gear": { cert: 12, check: "week", certLabel: "Inspection of hoses, regulators and flashback arrestors",
      list: ["Hoses undamaged: no cuts, burns or cracks; correct colours", "Flashback arrestors fitted on both lines and in date", "Regulators and gauges undamaged and readable",
        "Cylinders upright, chained and valves shut when not in use", "Leak test done on the connections", "Torch, nozzles and spark lighter clean and working"] },
    "Fire extinguisher": { cert: 12, check: "month", certLabel: "Annual service (BS 5306-3)",
      list: ["In its place, visible and not blocked", "Safety pin and seal intact", "Pressure gauge in the green (if it has one)", "No damage, rust or leaks; hose and horn sound", "Service label in date"] },
    "Saw and cutting fluid": { cert: 0, check: "week", ph: [8.5, 9.5],
      list: ["Blade sharp, tension right, no cracked or missing teeth", "Guards and emergency stop working", "Coolant flowing; tank topped up", "Coolant clean: no bad smell, oil film or sludge"] },
    Other: { cert: 12, check: "", certLabel: "Certificate" }
  };
  const SOON = 30; // days before a certificate is due that the reminder starts
  const review = () => can("equip-review"), doer = () => can("equip-check") || can("equip-review");
  const daysTo = (iso) => (iso ? Math.round((parseDate(iso) - new Date(new Date().toDateString())) / 864e5) : null);
  const asDataUrl = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
  const addMonths = (iso, m) => { const d = parseDate(iso); d.setMonth(d.getMonth() + Number(m || 0)); return isoDate(d); };
  const monday = () => { const x = new Date(); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return isoDate(x); };
  const monthStart = () => { const x = new Date(); return isoDate(new Date(x.getFullYear(), x.getMonth(), 1)); };
  const def = (it) => TYPES[it.type] || TYPES.Other;
  const certMonths = (it) => (it.certMonths != null && it.certMonths !== "" ? Number(it.certMonths) : def(it).cert);
  const checkEvery = (it) => (it.checkEvery != null ? it.checkEvery : def(it).check);
  const phRange = (it) => (def(it).ph ? [it.phMin != null ? Number(it.phMin) : def(it).ph[0], it.phMax != null ? Number(it.phMax) : def(it).ph[1]] : null);

  async function load() {
    const items = (await Data.list("inspitem", "team")).filter((x) => x.status !== "Out of use").sort((a, b) => (a.type + a.ref).localeCompare(b.type + b.ref, undefined, { numeric: true }));
    const certs = await Data.list("inspcert", "team"), checks = await Data.list("inspcheck", "team");
    return items.map((it) => {
      const c = certs.filter((x) => x.item === it.id).sort((a, b) => (b.done || "").localeCompare(a.done || "")), k = checks.filter((x) => x.item === it.id).sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || ""));
      const last = c[0], dt = last ? daysTo(last.due) : null, every = checkEvery(it);
      const certSt = !certMonths(it) ? null : !last ? { cls: "bad", label: "No certificate recorded", due: true } : last.result === "Fail" ? { cls: "bad", label: "Failed " + fmtDate(last.done), due: true }
        : dt < 0 ? { cls: "bad", label: "Out of date since " + fmtDate(last.due), due: true } : dt <= SOON ? { cls: "warn", label: "Due " + fmtDate(last.due), due: true } : { cls: "ok", label: "In date to " + fmtDate(last.due), due: false };
      const from = every === "week" ? monday() : every === "month" ? monthStart() : null;
      const checkSt = !every ? null : !k[0] || k[0].date < from ? { cls: "warn", label: (every === "week" ? "Weekly" : "Monthly") + " check due" + (k[0] ? " (last " + fmtDate(k[0].date) + ")" : ""), due: true }
        : !k[0].ok ? { cls: "bad", label: "Last check found a problem (" + fmtDate(k[0].date) + ")", due: false, bad: true } : { cls: "ok", label: "Checked " + fmtDate(k[0].date), due: false };
      return { it, certs: c, checks: k, certSt, checkSt };
    });
  }

  async function viewList() {
    setBar("Inspections and certificates", "Renewals and regular checks", true);
    const rows = await load();
    $("main").innerHTML = (review() ? '<button class="btn block" id="iAdd">Add an item</button>' : "") +
      (rows.length ? Object.keys(TYPES).filter((t) => rows.some((r) => (TYPES[r.it.type] ? r.it.type : "Other") === t)).map((t) => '<div class="section-h">' + esc(t) + "</div>" +
        rows.filter((r) => (TYPES[r.it.type] ? r.it.type : "Other") === t).map((r) => '<a class="tile-row" href="#/inspect/' + encodeURIComponent(r.it.id) + '"><span><b>' + esc(r.it.ref) + '</b><span class="small">' + esc([r.it.location].filter(Boolean).join("")) + "</span>" +
          (r.certSt ? '<span class="small ' + r.certSt.cls + '">' + esc(r.certSt.label) + "</span>" : "") + (r.checkSt ? '<span class="small ' + r.checkSt.cls + '">' + esc(r.checkSt.label) + "</span>" : "") + "</span>" +
          ((r.certSt && r.certSt.cls !== "ok") || (r.checkSt && r.checkSt.cls !== "ok") ? '<span class="pill ' + ((r.certSt && r.certSt.cls === "bad") || (r.checkSt && r.checkSt.cls === "bad") ? "bad\">Overdue" : "warn\">Due") + '</span>' : '<span class="pill ok">OK</span>') + "</a>").join("")).join("")
        : '<div class="empty">Nothing listed yet.' + (review() ? " Add the PAT test, roller shutter, burning gear, extinguishers and saw." : "") + "</div>");
    if ($("iAdd")) $("iAdd").onclick = () => itemSheet(null);
  }

  async function viewItem(id) {
    const r = (await load()).find((x) => x.it.id === id);
    if (!r) { location.hash = "#/inspect"; return; }
    const it = r.it, d = def(it);
    setBar(it.ref, it.type, true);
    $("main").innerHTML = '<div class="card"><b>' + esc(it.ref) + '</b><p class="small">' + esc([it.type, it.location].filter(Boolean).join(" · ")) + "</p>" + (d.help ? '<p class="small">' + esc(d.help) + "</p>" : "") +
        (r.certSt ? '<p class="' + r.certSt.cls + '">' + esc((d.certLabel || "Certificate") + ": " + r.certSt.label) + " (every " + certMonths(it) + " months)</p>" : "") +
        (r.checkSt ? '<p class="' + r.checkSt.cls + '">' + esc(r.checkSt.label) + "</p>" : "") + "</div>" +
      (r.checkSt && doer() ? '<button class="btn primary block" id="iCheck">Do the ' + (checkEvery(it) === "week" ? "weekly" : "monthly") + " check</button>" : "") +
      (r.certSt && review() ? '<button class="btn block" id="iCert">Add a certificate</button>' : "") + (review() ? '<button class="btn block" id="iEdit">Edit</button>' : "") +
      (r.certs.length ? '<div class="section-h">Certificates</div>' + r.certs.map((c, i) => '<div class="tile-row"><span><b>' + esc(fmtDate(c.done) + " · " + (c.result || "")) + '</b><span class="small">' + esc(["Due " + fmtDate(c.due), c.by, c.certNo ? "No. " + c.certNo : ""].filter(Boolean).join(" · ")) + "</span></span>" + (c.fileData ? '<button class="btn sm" data-open="' + i + '">Open</button>' : "") + "</div>").join("") : "") +
      (r.checks.length ? '<div class="section-h">Checks</div>' + r.checks.slice(0, 20).map((k) => '<div class="tile-row"><span><b>' + esc(fmtDate(k.date) + " · " + (k.userName || "")) + '</b><span class="small">' + esc([k.ph != null && k.ph !== "" ? "pH " + k.ph : "", Object.entries(k.answers || {}).filter(([, v]) => v === "No").map(([q]) => "No: " + q).join("; "), k.note].filter(Boolean).join(" · ")) + '</span></span><span class="pill ' + (k.ok ? "ok" : "bad") + '">' + (k.ok ? "OK" : "Problem") + "</span></div>").join("") : "");
    $("main").querySelectorAll("[data-open]").forEach((b) => (b.onclick = async () => { const c = r.certs[Number(b.dataset.open)]; const blob = await (await fetch(c.fileData)).blob(); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = c.fileName || "certificate"; a.target = "_blank"; document.body.appendChild(a); a.click(); a.remove(); }));
    if ($("iCheck")) $("iCheck").onclick = () => checkSheet(it);
    if ($("iCert")) $("iCert").onclick = () => certSheet(it);
    if ($("iEdit")) $("iEdit").onclick = () => itemSheet(it);
  }

  function itemSheet(it) {
    const cur = it || { type: "PAT test", ref: "", location: "" };
    const sh = sheet("<h3>" + (it ? esc(it.ref) : "Add an item") + "</h3>" +
      '<label class="fl">Type<select id="tType">' + Object.keys(TYPES).map((t) => "<option" + (t === cur.type ? " selected" : "") + ">" + esc(t) + "</option>").join("") + "</select></label>" +
      '<label class="fl">Name / number (as marked on it)<input id="tRef" value="' + esc(cur.ref) + '" placeholder="e.g. Ext 3 (CO2) / Shutter 1 / Big Bandsaw"></label>' +
      '<label class="fl">Where<input id="tLoc" value="' + esc(cur.location || "") + '"></label>' +
      '<label class="fl">Certificate every (months, 0 = none)<input id="tM" type="number" inputmode="numeric" value="' + esc(it ? certMonths(it) : TYPES[cur.type].cert) + '"></label>' +
      '<label class="fl">Regular check<select id="tC">' + [["", "None"], ["week", "Weekly"], ["month", "Monthly"]].map(([v, l]) => '<option value="' + v + '"' + ((it ? checkEvery(it) : TYPES[cur.type].check) === v ? " selected" : "") + ">" + l + "</option>").join("") + "</select></label>" +
      '<div id="tPh"></div>' +
      '<label class="fl">Status<select id="tSt">' + ["In use", "Out of use"].map((x) => "<option" + (x === (cur.status || "In use") ? " selected" : "") + ">" + x + "</option>").join("") + "</select></label>" +
      '<button class="btn primary block" id="tGo">Save</button><button class="btn block" id="tNo">Cancel</button>');
    const ph = () => { const t = TYPES[sh.q("#tType").value]; sh.q("#tPh").innerHTML = t.ph ? '<label class="fl">Cutting fluid pH: lowest<input id="tPl" type="number" step="0.1" value="' + esc(cur.phMin != null ? cur.phMin : t.ph[0]) + '"></label><label class="fl">highest<input id="tPu" type="number" step="0.1" value="' + esc(cur.phMax != null ? cur.phMax : t.ph[1]) + '"></label><p class="small">Use the range on the fluid maker’s data sheet.</p>' : ""; };
    sh.q("#tType").onchange = () => { const t = TYPES[sh.q("#tType").value]; sh.q("#tM").value = t.cert; sh.q("#tC").value = t.check; ph(); }; ph();
    sh.q("#tNo").onclick = () => sh.close();
    sh.q("#tGo").onclick = async () => {
      const ref = sh.q("#tRef").value.trim(); if (!ref) { toast("Give it a name or number"); return; }
      const rec = Object.assign({}, cur, { type: sh.q("#tType").value, ref, location: sh.q("#tLoc").value.trim(), certMonths: Number(sh.q("#tM").value || 0), checkEvery: sh.q("#tC").value, status: sh.q("#tSt").value });
      if (sh.q("#tPl")) { rec.phMin = Number(sh.q("#tPl").value); rec.phMax = Number(sh.q("#tPu").value); }
      const saved = await Data.save("inspitem", rec); sh.close(); toast("Saved"); location.hash = "#/inspect/" + encodeURIComponent(saved.id);
      if (it) viewItem(saved.id);
    };
  }

  function certSheet(it) {
    const today = isoDate(new Date());
    const sh = sheet("<h3>" + esc(def(it).certLabel || "Certificate") + "</h3>" +
      '<label class="fl">Date done<input id="cD" type="date" value="' + today + '"></label>' +
      '<label class="fl">Next due<input id="cDue" type="date" value="' + addMonths(today, certMonths(it)) + '"></label>' +
      '<label class="fl">Result<select id="cR"><option>Pass</option><option>Fail</option></select></label>' +
      '<label class="fl">Done by (company or person)<input id="cBy"></label><label class="fl">Certificate number<input id="cNo2"></label>' +
      '<label class="fl">Certificate (PDF or photo)<input type="file" id="cF" accept="application/pdf,image/*"></label>' +
      '<button class="btn primary block" id="cGo">Save</button><button class="btn block" id="cNo">Cancel</button>');
    sh.q("#cD").onchange = () => { sh.q("#cDue").value = addMonths(sh.q("#cD").value, certMonths(it)); };
    sh.q("#cNo").onclick = () => sh.close();
    sh.q("#cGo").onclick = async () => {
      const f = sh.q("#cF").files[0];
      if (!sh.q("#cD").value || !sh.q("#cDue").value) { toast("Enter the dates"); return; }
      await Data.save("inspcert", { item: it.id, done: sh.q("#cD").value, due: sh.q("#cDue").value, result: sh.q("#cR").value, by: sh.q("#cBy").value.trim(), certNo: sh.q("#cNo2").value.trim(),
        fileName: f ? f.name : "", fileType: f ? f.type : "", fileData: f ? await asDataUrl(f) : "" });
      sh.close(); toast("Certificate saved"); viewItem(it.id);
    };
  }

  function checkSheet(it) {
    const d = def(it), pr = phRange(it), qs = d.list || [];
    const sh = sheet("<h3>" + esc(it.ref) + ": check</h3>" +
      qs.map((q, i) => '<div class="fl"><span>' + esc(q) + '</span><div class="seg"><button type="button" data-q="' + i + '" data-v="Yes">Yes</button><button type="button" data-q="' + i + '" data-v="No">No</button></div></div>').join("") +
      (pr ? '<label class="fl">Cutting fluid pH *<input id="kPh" type="number" inputmode="decimal" step="0.1"></label><p class="small">Should be ' + pr[0] + "–" + pr[1] + " (the fluid maker’s range). Outside it: adjust or change the fluid.</p>" : "") +
      '<label class="fl">Note / action taken<input id="kNote"></label>' +
      '<button class="btn primary block" id="kGo">Submit</button><button class="btn block" id="kNo">Cancel</button>');
    const ans = {};
    sh.q("#kNo").onclick = () => sh.close();
    sh.el.querySelectorAll("[data-q]").forEach((b) => (b.onclick = () => { ans[qs[b.dataset.q]] = b.dataset.v; sh.el.querySelectorAll('[data-q="' + b.dataset.q + '"]').forEach((x) => x.classList.toggle("on", x === b)); }));
    sh.q("#kGo").onclick = async () => {
      if (qs.some((q) => !ans[q])) { toast("Answer every check"); return; }
      const ph = pr ? sh.q("#kPh").value : "";
      if (pr && ph === "") { toast("Enter the pH reading"); return; }
      const phOk = !pr || (Number(ph) >= pr[0] && Number(ph) <= pr[1]), ok = phOk && !Object.values(ans).includes("No");
      const rec = { item: it.id, date: isoDate(new Date()), answers: ans, ph: ph === "" ? "" : Number(ph), ok, note: sh.q("#kNote").value.trim() };
      if (!ok && !(await IC.ask("Something failed" + (phOk ? "" : " (pH " + ph + " is outside " + pr[0] + "–" + pr[1] + ")") + ". Submit it? Your supervisor is told; don’t use it until it’s put right.", "Submit", "Back"))) return;
      await Data.save("inspcheck", rec);
      sh.close(); toast(ok ? "Check done" : "Check saved with a problem"); viewItem(it.id);
    };
  }

  async function todos() {
    if (!doer()) return [];
    const rows = await load(), out = [];
    if (review()) {
      const due = rows.filter((r) => r.certSt && r.certSt.due);
      if (due.length) out.push({ href: "#/inspect", title: due.length + " certificate" + (due.length > 1 ? "s" : "") + " to renew", sub: due.map((r) => r.it.ref + ": " + r.certSt.label).join(", "), alert: due.some((r) => r.certSt.cls === "bad") });
      const bad = rows.filter((r) => r.checkSt && r.checkSt.bad);
      if (bad.length) out.push({ href: "#/inspect", title: "Check found a problem: " + bad.map((r) => r.it.ref).join(", "), sub: "Inspections and certificates", alert: true });
    }
    const chk = rows.filter((r) => r.checkSt && r.checkSt.due);
    if (chk.length) out.push({ href: "#/inspect", title: chk.length + " check" + (chk.length > 1 ? "s" : "") + " due", sub: chk.map((r) => r.it.ref).join(", ") });
    return out;
  }

  route("inspect", (args) => (args[0] ? viewItem(decodeURIComponent(args[0])) : viewList()));
  IC.Inspect = { todos, TYPES };
})();
