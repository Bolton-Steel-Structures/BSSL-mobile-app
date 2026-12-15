/* iCONSTRUCTE Site: welding wire ( 15 Dec 2026).
 * A couple of named welders (role "Wire Controller", feature "wire") book in each consignment of welding wire: photos
 * (time-stamped), the batch / serial number, supplier and product; they add the supplier's certificates when they come
 * (NSSS 7th ed. 2.3.1: consumables come with a Declaration of Performance, UKCA / CE marking and a type 3.1 inspection
 * certificate), log the humidity of the store where wire is kept (NSSS 2.3.2: stored to the manufacturer's
 * recommendations) and "activate" a consignment when it goes on the sets. The active batch is then written on every
 * line marked Welded in the workshop until the next consignment is activated, so each job can show the wire it was
 * welded with (BS EN ISO 3834-2 traceability of consumables). Only "wire" can book in, add certificates, log humidity
 * and activate; "wire-view" (supervisors, managers, QA) can open every record.
 *
 * Records: "wirelot" { batch, supplier, product, diameter, reels, orderRef, receivedAt, photos: [{ data, takenAt }],
 *                      certs: [{ kind, fileName, fileType, fileData, addedAt, addedBy }], activatedAt, activatedBy, endedAt }
 *          "wirehum" { store, rh, temp, ok, note, photo }
 * A "fab" record marked Welded carries wireLot (the wirelot id) and wireBatch.
 */
(function () {
  "use strict";
  const { $, esc, Data, can, setBar, sheet, toast, fmtDay, fmtDate, isoDate, route } = IC;
  const CERT_KINDS = ["3.1 inspection certificate", "Declaration of Performance", "Certificate of conformity", "Other"];
  const STORES = ["Wire store"];
  const HUM_DAYS = 7; // a humidity reading at least once a week (change here if the welding coordinator sets another interval)
  const canView = () => can("wire") || can("wire-view");
  const myName = () => (Data.profile || {}).name || "";
  const fmtDT = (iso) => (iso ? fmtDay(new Date(iso)) + " " + new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "");
  const asDataUrl = (f) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
  const byNewest = (k) => (a, b) => String(b[k] || "").localeCompare(String(a[k] || ""));

  async function lots() { return (await Data.list("wirelot", "team")).sort(byNewest("receivedAt")); }
  async function active() { return (await lots()).filter((l) => l.activatedAt && !l.endedAt).sort(byNewest("activatedAt"))[0] || null; }
  const hasCert = (l) => (l.certs || []).some((c) => c.kind === "3.1 inspection certificate" || c.kind === "Certificate of conformity");
  function stateOf(l) {
    if (l.activatedAt && !l.endedAt) return { cls: "ok", label: "Active since " + fmtDT(l.activatedAt) };
    if (l.endedAt) return { cls: "", label: "Used " + fmtDay(new Date(l.activatedAt)) + " to " + fmtDay(new Date(l.endedAt)) };
    return { cls: "warn", label: "In stock, not activated" };
  }

  // the stamp put on a line marked Welded: the batch active at that moment
  async function stamp() { const a = await active(); return a ? { wireLot: a.id, wireBatch: a.batch } : {}; }

  async function photoPick(multi) {
    return new Promise((res) => {
      const i = document.createElement("input"); i.type = "file"; i.accept = "image/*"; i.capture = "environment"; if (multi) i.multiple = true;
      i.onchange = async () => {
        const out = [];
        for (const f of [...i.files]) { const s = await IC.stampPhoto(f, null); out.push({ data: await asDataUrl(s.blob), takenAt: s.meta.takenAt }); }
        res(out);
      };
      i.click();
    });
  }

  // ---------------------------------------------------------------- the list
  async function viewList() {
    setBar("Welding wire", "Consignments, certificates, store humidity", true);
    if (!canView()) { $("main").innerHTML = '<div class="empty">Welding wire is kept by the named welders.</div>'; return; }
    const all = await lots(), act = all.find((l) => l.activatedAt && !l.endedAt), hum = (await Data.list("wirehum", "team")).sort(byNewest("createdAt"));
    const lastHum = hum[0], humDue = !lastHum || (Date.now() - new Date(lastHum.createdAt)) / 864e5 >= HUM_DAYS;
    const w = can("wire");
    $("main").innerHTML =
      '<div class="card"><b>Active wire</b>' + (act ? '<div class="ws-set"><span><b>Batch ' + esc(act.batch) + "</b><span class=\"small\">" + esc([act.product, act.diameter, act.supplier].filter(Boolean).join(" · ")) + "</span><span class=\"small\">" + esc(stateOf(act).label) + "</span></span></div>" +
        (hasCert(act) ? "" : '<p class="err">No 3.1 inspection certificate yet: add it when the supplier sends it.</p>') + '<a class="btn block" href="#/wire/' + encodeURIComponent(act.id) + '">Open</a>'
        : '<p class="small">No batch is active. Lines marked Welded won’t show a wire batch until one is activated.</p>') + "</div>" +
      (w ? '<div class="row"><button class="btn primary" id="wNew">Book in a consignment</button><button class="btn" id="wHum">Log store humidity</button></div>' : "") +
      '<div class="card"><div class="row-between"><b>Store humidity</b>' + (humDue ? '<span class="pill warn">Due</span>' : "") + "</div>" +
        (hum.length ? hum.slice(0, 8).map((h) => '<div class="tile-row"><span><b>' + esc(h.store) + ": " + esc(h.rh) + "% RH" + (h.temp !== "" && h.temp != null ? ", " + esc(h.temp) + " °C" : "") + '</b><span class="small">' + esc(fmtDT(h.createdAt) + " · " + (h.userName || "")) + (h.note ? " · " + esc(h.note) : "") + "</span></span>" + '<span class="pill ' + (h.ok ? "ok" : "bad") + '">' + (h.ok ? "OK" : "Not OK") + "</span></div>").join("") : '<p class="small">No readings yet.</p>') + "</div>" +
      '<div class="section-h">Consignments</div>' + (all.length ? all.map((l) => { const st = stateOf(l);
        return '<a class="tile-row" href="#/wire/' + encodeURIComponent(l.id) + '"><span><b>Batch ' + esc(l.batch) + '</b><span class="small">' + esc(["Received " + fmtDay(new Date(l.receivedAt)), l.product, l.supplier].filter(Boolean).join(" · ")) + "</span></span>" +
          '<span class="pill ' + (st.cls || "") + '">' + esc(st.cls === "ok" ? "Active" : l.endedAt ? "Used" : "In stock") + "</span>" + (hasCert(l) ? "" : '<span class="pill warn">No cert</span>') + "</a>"; }).join("") : '<div class="empty small">None booked in yet.</div>');
    if ($("wNew")) $("wNew").onclick = () => bookIn();
    if ($("wHum")) $("wHum").onclick = () => humidity();
  }

  // ---------------------------------------------------------------- book in a consignment
  async function bookIn() {
    let photos = [];
    const last = (await lots())[0] || {};
    const sh = sheet("<h3>Book in welding wire</h3>" +
      '<button class="btn primary block" id="bPh">Take photos of the consignment and labels</button><div id="bPhs" class="small"></div>' +
      '<label class="fl">Batch / serial number *<input id="bBatch" autocapitalize="characters"></label>' +
      '<label class="fl">Supplier<input id="bSup" value="' + esc(last.supplier || "") + '"></label>' +
      '<label class="fl">Product / classification<input id="bProd" value="' + esc(last.product || "") + '" placeholder="e.g. G3Si1 (BS EN ISO 14341-A G 42 4 M21 3Si1)"></label>' +
      '<label class="fl">Diameter<input id="bDia" value="' + esc(last.diameter || "1.2 mm") + '"></label>' +
      '<label class="fl">Reels / quantity<input id="bQty" inputmode="numeric"></label>' +
      '<label class="fl">Order number<input id="bPo"></label>' +
      '<p class="small">Add the 3.1 inspection certificate and Declaration of Performance on the consignment when the supplier sends them.</p>' +
      '<button class="btn primary block" id="bGo">Book in</button><button class="btn block" id="bNo">Cancel</button>');
    sh.q("#bNo").onclick = () => sh.close();
    sh.q("#bPh").onclick = async () => { photos = photos.concat(await photoPick(true)); sh.q("#bPhs").textContent = photos.length + " photo" + (photos.length === 1 ? "" : "s") + ", time-stamped " + fmtDT(photos[photos.length - 1].takenAt); };
    sh.q("#bGo").onclick = async () => {
      const batch = sh.q("#bBatch").value.trim();
      if (!batch) { toast("Enter the batch / serial number"); return; }
      if (!photos.length) { toast("Take at least one photo of the consignment"); return; }
      // read the boxes first: the question below replaces this panel
      const rec0 = { batch, supplier: sh.q("#bSup").value.trim(), product: sh.q("#bProd").value.trim(), diameter: sh.q("#bDia").value.trim(), reels: sh.q("#bQty").value.trim(), orderRef: sh.q("#bPo").value.trim(),
        receivedAt: photos[0].takenAt || new Date().toISOString(), photos, certs: [], activatedAt: "", activatedBy: "", endedAt: "" };
      if ((await lots()).some((l) => l.batch.toUpperCase() === batch.toUpperCase()) && !(await IC.ask("Batch " + batch + " is already booked in. Book it in again?", "Book in", "Cancel"))) return;
      const rec = await Data.save("wirelot", rec0);
      sh.close(); toast("Batch " + batch + " booked in"); location.hash = "#/wire/" + encodeURIComponent(rec.id);
    };
  }

  // ---------------------------------------------------------------- one consignment
  async function viewLot(id) {
    const l = (await lots()).find((x) => x.id === id);
    if (!l) { location.hash = "#/wire"; return; }
    setBar("Batch " + l.batch, "Welding wire", true);
    const st = stateOf(l), w = can("wire");
    // the jobs welded with this batch (lines marked Welded while it was active)
    const welded = (await Data.list("fab", "team")).filter((r) => r.wireLot === l.id && r.stage === "welded" && r.qty > 0);
    const jobs = {}; welded.forEach((r) => { jobs[r.wno] = (jobs[r.wno] || 0) + r.qty; });
    $("main").innerHTML = '<div class="card"><div class="row-between"><b>Batch ' + esc(l.batch) + '</b><span class="pill ' + st.cls + '">' + esc(st.cls === "ok" ? "Active" : l.endedAt ? "Used" : "In stock") + "</span></div>" +
      '<p class="small">' + esc(st.label) + "</p>" +
      '<div class="kv">' + [["Product", l.product], ["Diameter", l.diameter], ["Supplier", l.supplier], ["Reels / quantity", l.reels], ["Order number", l.orderRef], ["Received", fmtDT(l.receivedAt) + " · " + (l.userName || "")], ["Activated by", l.activatedBy]].filter((r) => r[1]).map((r) => "<div><span>" + r[0] + "</span><b>" + esc(r[1]) + "</b></div>").join("") + "</div></div>" +
      (w && !l.activatedAt ? '<button class="btn primary block" id="lAct">Activate: this batch is going on the sets now</button>' : "") +
      '<div class="card"><b>Certificates</b>' + ((l.certs || []).length ? l.certs.map((c, i) => '<div class="tile-row"><span><b>' + esc(c.kind) + '</b><span class="small">' + esc(c.fileName + " · added " + fmtDT(c.addedAt) + " by " + c.addedBy) + '</span></span><button class="btn sm" data-open="' + i + '">Open</button></div>').join("") : '<p class="err">None yet. NSSS 2.3.1: a 3.1 inspection certificate and the Declaration of Performance.</p>') +
        (w ? '<button class="btn block" id="lCert">Add a certificate</button>' : "") + "</div>" +
      '<div class="card"><b>Photos</b><div class="ph-grid">' + (l.photos || []).map((p, i) => '<img src="' + p.data + '" alt="Consignment photo ' + (i + 1) + '" data-ph="' + i + '" style="max-width:48%;margin:2px">').join("") + "</div>" + (w ? '<button class="btn block" id="lPh">Add photos</button>' : "") + "</div>" +
      '<div class="card"><b>Welded with this batch</b>' + (Object.keys(jobs).length ? Object.entries(jobs).map(([wno, n]) => '<a class="tile-row" href="#/workshop/' + encodeURIComponent(wno) + '"><span><b>' + esc(wno) + '</b><span class="small">' + n + " piece" + (n === 1 ? "" : "s") + " marked welded</span></span>›</a>").join("") : '<p class="small">Nothing marked welded with it yet.</p>') + "</div>";
    $("main").querySelectorAll("[data-open]").forEach((b) => (b.onclick = async () => { const c = l.certs[Number(b.dataset.open)]; const blob = await (await fetch(c.fileData)).blob(); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = c.fileName || "certificate"; a.target = "_blank"; document.body.appendChild(a); a.click(); a.remove(); }));
    $("main").querySelectorAll("[data-ph]").forEach((im) => (im.onclick = () => sheet('<img src="' + im.src + '" alt="" style="width:100%">')));
    if ($("lAct")) $("lAct").onclick = async () => {
      const cur = await active();
      const warn = hasCert(l) ? "" : " It has no 3.1 inspection certificate yet.";
      if (!(await IC.ask("Activate batch " + l.batch + "?" + (cur ? " Batch " + cur.batch + " stops being the active wire." : "") + warn + " Every line marked Welded from now on is recorded against it.", "Activate", "Cancel"))) return;
      const now = new Date().toISOString();
      for (const o of await lots()) if (o.activatedAt && !o.endedAt && o.id !== l.id) { o.endedAt = now; await Data.save("wirelot", o); }
      l.activatedAt = now; l.activatedBy = myName(); l.endedAt = ""; await Data.save("wirelot", l); toast("Batch " + l.batch + " is now the active wire"); viewLot(id);
    };
    if ($("lPh")) $("lPh").onclick = async () => { const p = await photoPick(true); if (!p.length) return; l.photos = (l.photos || []).concat(p); await Data.save("wirelot", l); viewLot(id); };
    if ($("lCert")) $("lCert").onclick = () => {
      const sh = sheet("<h3>Add a certificate</h3><label class=\"fl\">Type<select id=\"cKind\">" + CERT_KINDS.map((k) => "<option>" + k + "</option>").join("") + "</select></label>" +
        '<label class="fl">File (PDF or photo)<input type="file" id="cFile" accept="application/pdf,image/*"></label><button class="btn primary block" id="cGo">Add</button><button class="btn block" id="cNo">Cancel</button>');
      sh.q("#cNo").onclick = () => sh.close();
      sh.q("#cGo").onclick = async () => {
        const f = sh.q("#cFile").files[0]; if (!f) { toast("Choose the file"); return; }
        l.certs = (l.certs || []).concat([{ kind: sh.q("#cKind").value, fileName: f.name, fileType: f.type, fileData: await asDataUrl(f), addedAt: new Date().toISOString(), addedBy: myName() }]);
        await Data.save("wirelot", l); sh.close(); toast("Certificate added"); viewLot(id);
      };
    };
  }

  // ---------------------------------------------------------------- store humidity
  async function humidity() {
    let photo = null;
    const sh = sheet("<h3>Store humidity</h3>" +
      '<label class="fl">Store<input id="hStore" list="hStores" value="' + esc(STORES[0]) + '"><datalist id="hStores">' + STORES.map((s) => "<option>" + esc(s) + "</option>").join("") + "</datalist></label>" +
      '<label class="fl">Relative humidity (%) *<input id="hRh" type="number" inputmode="decimal" step="1"></label>' +
      '<label class="fl">Temperature (°C)<input id="hT" type="number" inputmode="decimal" step="0.5"></label>' +
      '<label class="fl chk"><input type="checkbox" id="hOk"> Within the wire maker’s storage conditions (dry, wire sealed or covered)</label>' +
      '<label class="fl">Note<input id="hNote"></label>' +
      '<button class="btn block" id="hPh">Photo of the hygrometer (optional)</button><div id="hPhs" class="small"></div>' +
      '<button class="btn primary block" id="hGo">Save</button><button class="btn block" id="hNo">Cancel</button>');
    sh.q("#hNo").onclick = () => sh.close();
    sh.q("#hPh").onclick = async () => { const p = await photoPick(false); if (p[0]) { photo = p[0]; sh.q("#hPhs").textContent = "Photo taken " + fmtDT(photo.takenAt); } };
    sh.q("#hGo").onclick = async () => {
      const rh = sh.q("#hRh").value;
      if (rh === "") { toast("Enter the humidity reading"); return; }
      const ok = sh.q("#hOk").checked;
      const rec = { store: sh.q("#hStore").value.trim() || STORES[0], rh: Number(rh), temp: sh.q("#hT").value === "" ? "" : Number(sh.q("#hT").value), ok, note: sh.q("#hNote").value.trim(), photo };
      if (!ok && !(await IC.ask("Save as NOT within the storage conditions? Tell your supervisor; the wire may need moving or discarding (NSSS 2.3.2).", "Save", "Back"))) return;
      await Data.save("wirehum", rec);
      sh.close(); toast("Humidity logged"); viewList();
    };
  }

  // ---------------------------------------------------------------- reminders on Home (Needs you)
  async function todos() {
    if (!can("wire")) return [];
    const out = [], all = await lots(), hum = (await Data.list("wirehum", "team")).sort(byNewest("createdAt"))[0];
    const noCert = all.filter((l) => !hasCert(l) && !l.endedAt);
    if (noCert.length) out.push({ href: noCert.length === 1 ? "#/wire/" + encodeURIComponent(noCert[0].id) : "#/wire", title: "Wire certificate to add: batch " + noCert.map((l) => l.batch).join(", "), sub: "3.1 inspection certificate from the supplier" });
    if (!hum || (Date.now() - new Date(hum.createdAt)) / 864e5 >= HUM_DAYS) out.push({ href: "#/wire", title: "Log the wire store humidity", sub: hum ? "Last " + fmtDay(new Date(hum.createdAt)) : "No reading yet" });
    if (hum && !hum.ok) out.push({ href: "#/wire", title: "Wire store not within storage conditions", sub: hum.rh + "% RH on " + fmtDay(new Date(hum.createdAt)), alert: true });
    if (all.length && !all.some((l) => l.activatedAt && !l.endedAt)) out.push({ href: "#/wire", title: "No welding wire batch is active", sub: "Activate the batch on the sets" });
    return out;
  }

  route("wire", (args) => (args[0] ? viewLot(decodeURIComponent(args[0])) : viewList()));
  IC.Wire = { stamp, active, todos, canView };
})();
