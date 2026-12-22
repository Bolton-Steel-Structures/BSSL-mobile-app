/* iCONSTRUCTE Site: deliveries on our own van (25 Nov 2026: "we will only have 2 or 3 internal van drivers; when
 * BSSL transport is selected, I need a signable delivery note sent to the web app for the driver. He also needs to be
 * able to take photos and return the signed copy back to iCONSTRUCTE").
 *
 * In: iCONSTRUCTE puts every delivery note on "Our van" with a driver, not yet complete, in the site manifest's
 *     "deliveries" list (DriverDeliveries.cs), with its load list, route key and the note's PDF in the library's _deliveries folder.
 *     The driver sees the ones with their name or email on them; "deliver-all" (managers) sees every driver's.
 * Out: files go to the Site Returns library under the job's "05 - Delivery Notes" folder, named by the note's file key
 *     (the note number with "/" as "-"); iCONSTRUCTE files them and acts on them as it does:
 *       "<key> dispatched.json"   loaded and leaving: the note is marked dispatched
 *       "<key> photo N.jpg"       photos of the load as delivered
 *       "<key> signed.pdf"        the signed copy: note details, load list, receipt check, customer and driver signatures, photos
 *       "<key> receipt.json"      { noteNo, driver, receivedBy, at, condition, detail, photos, location }
 *     With both the signed copy and the receipt filed, the note is marked complete with the signed copy as its proof
 *     of delivery (QFC05: delivery note signed by the client and returned to the office).
 * The phone keeps its own state per note (LS "deliv.<id>") so the screen is right before the office has caught up.
 */
(function () {
  "use strict";
  const { $, esc, Data, can, setBar, sheet, toast, fmtDate, fmtDay, isoDate, parseDate, route, shrinkImage, signaturePad, locate, LS, S } = IC;
  const me = () => String((Data.profile || {}).email || "").toLowerCase();
  const myName = () => String((Data.profile || {}).name || "").trim().toLowerCase();
  const CONDITIONS = ["Complete and undamaged", "Shortage or damage"];
  const today = () => isoDate(new Date());

  const all = () => (S.manifest && S.manifest.deliveries) || [];
  const keyOf = (d) => d.fileKey || String(d.noteNo || "").replace(/[\\/:*?"<>|]/g, "-");
  const mine = () => all().filter((d) => can("deliver-all") || (d.driverEmail && d.driverEmail.toLowerCase() === me()) || (d.driver && d.driver.trim().toLowerCase() === myName()));
  const local = (d) => LS.get("deliv." + d.id, {}) || {};
  const setLocal = (d, patch) => LS.set("deliv." + d.id, Object.assign(local(d), patch));
  // where the note stands: the phone's own record first (it is ahead of the office until the files are filed)
  function state(d) {
    const l = local(d);
    if (l.deliveredAt || d.status === "Delivered" || d.status === "Complete") return { key: "done", label: "Delivered" + (l.deliveredAt ? " " + fmtDay(l.deliveredAt) : ""), cls: "ok" };
    if (l.leftAt || d.status === "Dispatched") return { key: "out", label: "On the road", cls: "warn" };
    return { key: "load", label: d.held ? "Held: " + d.held : "To load", cls: d.held ? "bad" : "" };
  }
  const when = (d) => (d.date ? fmtDay(d.date) : "Date TBC") + (d.slot ? " · " + d.slot : "");
  const legTxt = (d) => (d.legs > 1 ? "Drop " + d.leg + " of " + d.legs : "");
  const fold = (d) => d.folder + "/05 - Delivery Notes/";
  const mapUrl = (a) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(a);

  function card(d) {
    const st = state(d);
    return '<a class="tile-row" href="#/delivery/' + d.id + '"><span class="ti">' + (IC.ICON ? IC.ICON.jobs : "") + "</span><span><b>" + esc(d.noteNo + " · " + (d.to || "")) + "</b>" +
      '<span class="small">' + esc([when(d), d.jobNumber + (d.project ? " " + d.project : ""), legTxt(d), d.pieces ? d.pieces + " pcs" + (d.kg ? ", " + Math.round(d.kg) + " kg" : "") : "", can("deliver-all") ? d.driver : ""].filter(Boolean).join(" · ")) + "</span>" +
      '</span><span class="pill ' + st.cls + '">' + esc(st.label) + "</span>›</a>";
  }

  function viewList() {
    setBar("Deliveries", can("deliver-all") ? "Every driver's notes" : "My delivery notes");
    const list = mine().slice().sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999") || (a.slot || "").localeCompare(b.slot || "") || a.leg - b.leg);
    const t = today(), open = list.filter((d) => state(d).key !== "done");
    const groups = [["Today", open.filter((d) => d.date === t)], ["Not delivered from before", open.filter((d) => d.date && d.date < t)], ["Coming up", open.filter((d) => !d.date || d.date > t)], ["Delivered", list.filter((d) => state(d).key === "done")]];
    $("main").innerHTML = (list.length ? groups.filter((g) => g[1].length).map(([h, l]) => '<div class="section-h">' + h + "</div>" + l.map(card).join("")).join("")
      : '<div class="empty">No deliveries for you.<br><br>When the office raises a delivery note on our van with you as the driver, it shows here.</div>') +
      '<p class="small">Notes come from iCONSTRUCTE (Goods Out). Signed copies and photos go back to the job\'s 05 - Delivery Notes folder and complete the note.</p>';
  }

  function viewOne(args) {
    const d = all().find((x) => String(x.id) === String(args[0]));
    if (!d || !mine().includes(d)) { location.hash = "#/deliveries"; return; }
    const st = state(d), l = local(d);
    setBar(d.noteNo, d.jobNumber + (d.project ? " · " + d.project : ""), true);
    const row = (k, v) => (v ? '<div class="dl-kv"><span>' + esc(k) + "</span><b>" + v + "</b></div>" : "");
    const items = (d.items || []).map((i) => "<tr><td>" + esc(i.mark) + "</td><td>" + esc(i.section) + '</td><td class="num">' + i.qty + '</td><td class="num">' + (i.length ? Math.round(i.length) : "") + '</td><td class="num">' + (i.kg ? Math.round(i.kg) : "") + "</td></tr>").join("");
    $("main").innerHTML =
      '<div class="card"><div class="pill ' + st.cls + '">' + esc(st.label) + "</div>" +
      (d.held ? '<p class="dl-held">The office has this drop held: ' + esc(d.held) + ". Check before loading.</p>" : "") +
      row("When", esc(when(d))) + row("Drop", esc(legTxt(d))) + row("From", esc(d.from)) + row("To", esc(d.to) + (d.toType ? ' <span class="small">(' + esc(d.toType) + ")</span>" : "")) +
      row("Address", d.address ? '<a href="' + mapUrl(d.address) + '" target="_blank" rel="noopener">' + esc(d.address) + "</a>" : "") +
      row("Contact", esc(d.contact || "") + (d.phone ? ' · <a href="tel:' + esc(d.phone.replace(/[^\d+]/g, "")) + '">' + esc(d.phone) + "</a>" : "")) +
      row("Order ref", esc(d.orderRef)) + row("Vehicle", esc(d.vehicle)) + (can("deliver-all") ? row("Driver", esc(d.driver)) : "") +
      row("Load", esc((d.pieces ? d.pieces + " pieces" : "") + (d.kg ? ", " + Math.round(d.kg) + " kg" : ""))) + (d.description ? '<p class="small">' + esc(d.description) + "</p>" : "") + "</div>" +
      (items ? '<div class="section-h">Load list</div><div class="dl-tbl"><table class="tbl"><thead><tr><th>Mark</th><th>Section</th><th class="num">Qty</th><th class="num">Length</th><th class="num">kg</th></tr></thead><tbody>' + items + "</tbody></table></div>" : "") +
      '<div class="dl-btns">' +
      (d.pdf ? '<button class="btn block" id="dPdf">Open the delivery note</button>' : "") +
      (st.key === "load" ? '<button class="btn primary block" id="dLeave">Loaded and leaving</button>' : "") +
      (st.key !== "done" ? '<button class="btn primary block" id="dSign">Deliver: photos and signature</button>' : "") +
      (l.signedBlob ? '<button class="btn block" id="dSigned">Open the signed copy</button>' : "") + "</div>" +
      (l.leftAt ? '<p class="small">Left ' + esc(fmtDay(l.leftAt) + " " + new Date(l.leftAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })) + "</p>" : "") +
      (l.deliveredAt ? '<p class="small">Signed for by ' + esc(l.receivedBy || "") + " · " + esc(l.condition || "") + (l.photos ? " · " + l.photos + " photo" + (l.photos > 1 ? "s" : "") : "") + ". Sent to the office" + (navigator.onLine ? "" : " when there's signal") + ".</p>" : "");
    const on = (id, fn) => { const b = $(id.replace(/^#/, "")) || document.getElementById(id); if (b) b.onclick = fn; };
    on("dPdf", () => (location.hash = "#/view/_deliveries/" + encodeURIComponent(d.pdf)));
    on("dLeave", () => leave(d));
    on("dSign", () => deliver(d));
    on("dSigned", async () => { const u = await Data.blobUrl(l.signedBlob); if (u) window.open(u, "_blank"); });
  }

  async function leave(d) {
    const sh = sheet("<h3>Loaded and leaving</h3><p>" + esc(d.noteNo) + " to " + esc(d.to) + ".</p><p class=\"small\">Tells the office the load has left; the note shows as dispatched in iCONSTRUCTE.</p>" +
      '<button class="btn primary block" data-ok>Leaving now</button><button class="btn block" data-x>Cancel</button>');
    const p = $("sheet");
    p.querySelector("[data-x]").onclick = () => sh.close();
    p.querySelector("[data-ok]").onclick = async () => {
      const at = new Date().toISOString();
      await Data.queueUpload(fold(d) + keyOf(d) + " dispatched.json", new Blob([JSON.stringify({ noteNo: d.noteNo, driver: (Data.profile || {}).name || "", at }, null, 1)], { type: "application/json" }), { kind: "delivery-dispatched", noteNo: d.noteNo, jobNumber: d.jobNumber });
      setLocal(d, { leftAt: at }); sh.close(); toast("Marked as left"); viewOne([d.id]);
    };
  }

  // The delivery: photos of the load as dropped, the receipt check, who received it, customer and driver signatures.
  function deliver(d) {
    const sh = sheet("<h3>Deliver " + esc(d.noteNo) + "</h3>" +
      '<div class="ff"><div class="ff-l">Photos of the load as delivered <span class="req-star">*</span></div><div class="thumbs" id="dvTh"></div><label class="btn"><input type="file" id="dvPh" accept="image/*" capture="environment" multiple hidden>Take photo</label></div>' +
      '<div class="ff"><div class="ff-l">Received</div><div class="seg" id="dvCond">' + CONDITIONS.map((c, i) => '<button type="button" data-c="' + esc(c) + '" class="' + (i ? "" : "on") + '">' + esc(c) + "</button>").join("") + "</div></div>" +
      '<div class="ff" id="dvDetW" hidden><div class="ff-l">What is short or damaged? <span class="req-star">*</span></div><textarea class="input" id="dvDet" rows="3"></textarea></div>' +
      '<div class="ff"><div class="ff-l">Received by (name) <span class="req-star">*</span></div><input class="input" id="dvBy" value="' + esc(d.contact || "") + '" autocomplete="off"></div>' +
      '<div id="dvSigC"></div><div id="dvSigD"></div>' +
      '<p class="small">The signed copy, photos and receipt go to the job\'s 05 - Delivery Notes folder and complete the note in iCONSTRUCTE.</p>' +
      '<button class="btn primary block" data-ok>Signed: send to the office</button><button class="btn block" data-x>Cancel</button>');
    const p = $("sheet"), photos = [];
    const sigC = signaturePad("Customer signature *"), sigD = signaturePad("Driver signature *");
    p.querySelector("#dvSigC").appendChild(sigC.el); p.querySelector("#dvSigD").appendChild(sigD.el);
    let cond = CONDITIONS[0];
    p.querySelectorAll("#dvCond button").forEach((b) => (b.onclick = () => { cond = b.dataset.c; p.querySelectorAll("#dvCond button").forEach((x) => x.classList.toggle("on", x === b)); p.querySelector("#dvDetW").hidden = cond === CONDITIONS[0]; }));
    p.querySelector("#dvPh").onchange = async (e) => {
      for (const f of e.target.files) { const b = await shrinkImage(f, 1600, 0.72); photos.push(b); const im = document.createElement("img"); im.src = URL.createObjectURL(b); p.querySelector("#dvTh").appendChild(im); }
      e.target.value = "";
    };
    p.querySelector("[data-x]").onclick = () => sh.close();
    p.querySelector("[data-ok]").onclick = async (ev) => {
      // read everything before the sheet closes
      const by = p.querySelector("#dvBy").value.trim(), detail = cond === CONDITIONS[0] ? "" : p.querySelector("#dvDet").value.trim();
      if (!photos.length) { toast("Take at least one photo of the load"); return; }
      if (cond !== CONDITIONS[0] && !detail) { toast("Say what is short or damaged"); return; }
      if (!by) { toast("Who received it?"); return; }
      if (sigC.isEmpty() || sigD.isEmpty()) { toast("Both signatures are needed"); return; }
      ev.target.disabled = true; ev.target.textContent = "Making the signed copy…";
      const custSig = await sigC.toBlob(), drvSig = await sigD.toBlob(), at = new Date().toISOString();
      const loc = await locate(6000);
      const rec = { noteNo: d.noteNo, driver: (Data.profile || {}).name || d.driver, receivedBy: by, at, condition: cond, detail, photos: photos.length, location: loc && !loc.error ? loc : null };
      try {
        const pdf = await signedPdf(d, rec, custSig, drvSig, photos), base = fold(d) + keyOf(d), meta = { kind: "delivery-signed", noteNo: d.noteNo, jobNumber: d.jobNumber };
        for (let i = 0; i < photos.length; i++) await Data.queueUpload(base + " photo " + (i + 1) + ".jpg", photos[i], meta);
        await Data.queueUpload(base + " signed.pdf", pdf, meta);
        await Data.queueUpload(base + " receipt.json", new Blob([JSON.stringify(rec, null, 1)], { type: "application/json" }), meta);
        const signedBlob = await Data.putBlob(pdf, { name: keyOf(d) + " signed.pdf" });
        setLocal(d, { deliveredAt: at, receivedBy: by, condition: cond + (detail ? ": " + detail : ""), photos: photos.length, signedBlob, leftAt: local(d).leftAt || at });
        sh.close(); toast(navigator.onLine ? "Signed copy sent to the office" : "Saved: it sends when there's signal"); viewOne([d.id]);
      } catch (e) { console.error(e); ev.target.disabled = false; ev.target.textContent = "Signed: send to the office"; toast("Couldn't make the signed copy: " + e.message); }
    };
  }

  const toData = (blob) => new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
  const imgSize = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res({ w: i.width, h: i.height }); i.onerror = () => res({ w: 4, h: 3 }); i.src = src; });

  // The signed copy, laid out like iCONSTRUCTE's delivery note, with the receipt and signatures, then the photos.
  async function signedPdf(d, rec, custSig, drvSig, photos) {
    const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: "mm", format: "a4" });
    const W = 210, M = 14, R = W - M, BOTTOM = 280;
    let y = M;
    const text = (s, x, size, style, opts) => { doc.setFont("helvetica", style || "normal"); doc.setFontSize(size); doc.setTextColor(33, 33, 33); doc.text(String(s == null ? "" : s), x, y, opts || {}); };
    const need = (h) => { if (y + h > BOTTOM) { doc.addPage(); y = M; } };
    try {
      const r = await fetch("icons/bss-logo.jpg");
      if (r.ok) { const src = await toData(await r.blob()), sz = await imgSize(src), h = 14, w = Math.min(70, (sz.w * h) / sz.h); doc.addImage(src, "JPEG", M, y, w, h); }
    } catch (e) { /* no logo */ }
    y += 6; text("DELIVERY NOTE", R, 16, "bold", { align: "right" }); y += 6; text(d.noteNo, R, 12, "bold", { align: "right" }); y += 5;
    text("Signed proof of delivery", R, 9, "normal", { align: "right" }); y += 10;
    const kv = (k, v, x, w) => { doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); doc.text(k, x, y); doc.setFont("helvetica", "normal"); const ls = doc.splitTextToSize(String(v || "—"), w - 28); doc.text(ls, x + 28, y); return ls.length; };
    const pairs = [["Job", d.jobNumber + (d.project ? " " + d.project : "")], ["Delivery date", (d.date ? fmtDate(d.date) : "TBC") + (d.slot ? " " + d.slot : "")], ["From", d.from], ["To", d.to],
      ["Address", d.address], ["Contact", [d.contact, d.phone].filter(Boolean).join(" · ")], ["Order ref", d.orderRef], ["Vehicle", d.vehicle], ["Driver", rec.driver], ["Drop", d.legs > 1 ? d.leg + " of " + d.legs : "Single drop"]];
    for (let i = 0; i < pairs.length; i += 2) { const n = Math.max(kv(pairs[i][0], pairs[i][1], M, 91), pairs[i + 1] ? kv(pairs[i + 1][0], pairs[i + 1][1], M + 91, 91) : 1); y += 4.2 * n + 1.2; }
    if (d.description) { y += 1; doc.setFontSize(8.5); const ls = doc.splitTextToSize(d.description, R - M); doc.text(ls, M, y); y += 4 * ls.length; }
    // load list
    y += 3; doc.setFillColor(235, 235, 235); doc.rect(M, y - 4, R - M, 6, "F");
    const cols = [[M + 1, "Mark"], [M + 30, "Section"], [M + 110, "Qty"], [M + 125, "Length mm"], [M + 150, "kg"], [M + 162, "Finish"]];
    cols.forEach(([x, h]) => text(h, x, 8.5, "bold")); y += 6;
    for (const i of d.items || []) {
      need(6); doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
      [[M + 1, i.mark], [M + 30, i.section], [M + 110, i.qty], [M + 125, i.length ? Math.round(i.length) : ""], [M + 150, i.kg ? Math.round(i.kg) : ""], [M + 162, i.finish]].forEach(([x, v]) => doc.text(String(v == null ? "" : v).slice(0, x === M + 30 ? 44 : 18), x, y));
      y += 5;
    }
    need(8); doc.setDrawColor(0); doc.line(M, y - 3, R, y - 3);
    text("Total: " + (d.pieces || (d.items || []).reduce((a, i) => a + (Number(i.qty) || 0), 0)) + " pieces" + (d.kg ? ", " + Math.round(d.kg) + " kg" : ""), M + 1, 9, "bold"); y += 9;
    // receipt and signatures
    need(70);
    text("Received", M, 10, "bold"); y += 5;
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5);
    const cl = doc.splitTextToSize(rec.condition + (rec.detail ? ": " + rec.detail : ""), R - M); doc.text(cl, M, y); y += 5 * cl.length + 2;
    const sigBox = async (label, name, blob, x) => {
      doc.setDrawColor(0); doc.setLineWidth(0.25); doc.rect(x, y, 86, 30);
      const src = await toData(blob); doc.addImage(src, "PNG", x + 2, y + 2, 82, 22);
      doc.setFont("helvetica", "bold"); doc.setFontSize(8.5); doc.text(label, x, y + 35); doc.setFont("helvetica", "normal"); doc.text(name, x, y + 39.5);
    };
    await sigBox("Received by (customer)", rec.receivedBy, custSig, M); await sigBox("Delivered by (BSS driver)", rec.driver, drvSig, M + 96);
    y += 46;
    const t = new Date(rec.at);
    text("Signed " + t.toLocaleDateString("en-GB") + " " + t.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) + (rec.location ? " · location " + rec.location.lat.toFixed(5) + ", " + rec.location.lng.toFixed(5) + " (±" + rec.location.accuracy + " m)" : "") + " · " + photos.length + " photo" + (photos.length === 1 ? "" : "s") + " attached", M, 8, "normal");
    y += 5; text("Bolton Steel Structures Ltd · signed in the iCONSTRUCTE Site app", M, 7.5, "normal");
    // photos, two to a page
    for (let i = 0; i < photos.length; i++) {
      if (i % 2 === 0) { doc.addPage(); y = M; text(d.noteNo + " · photos of the load as delivered", M, 10, "bold"); y += 4; }
      const src = await toData(photos[i]), sz = await imgSize(src), maxW = R - M, maxH = 125, k = Math.min(maxW / sz.w, maxH / sz.h), w = sz.w * k, h = sz.h * k;
      doc.addImage(src, "JPEG", M + (maxW - w) / 2, y, w, h); y += h + 3; text("Photo " + (i + 1), M, 8, "normal"); y += 4;
    }
    return doc.output("blob");
  }

  // ---------------------------------------------------------------- the day's run (25 Nov: "a tile on his dashboard
  // for his daily workload and route"; no day total weight: "doesn't give us anything tangible").
  // Driver runs (25 Nov): the office orders the driver's day in iCONSTRUCTE (Goods Out > Internal deliveries) and
  // adds stops with no delivery note: collections from suppliers, drops to suppliers or site, other jobs. The manifest's
  // "runs" carries each day in that order; a day the office hasn't set out falls back to the notes in time-slot order.
  // A stop with no note is ticked off here with photos (the supplier's paperwork on a collection): "<RUN-id> photo N.jpg"
  // and "<RUN-id> done.json" { stopId, driver, at, receivedBy, note, photos } go to the stop's returnTo folder.
  function slotRank(sl) {
    const t = /(\d{1,2})[:.](\d{2})/.exec(sl || "");
    if (t) return Number(t[1]) * 60 + Number(t[2]);
    if (/^\s*am/i.test(sl || "")) return 8 * 60;
    if (/^\s*pm/i.test(sl || "")) return 13 * 60;
    return 24 * 60;
  }
  const KIND = { "Collection from supplier": "Collect", "Drop to supplier": "Drop to supplier", "Drop to site": "Drop to site", Other: "Other" };
  const runsAll = () => (S.manifest && S.manifest.runs) || [];
  const isMineRun = (r) => can("deliver-all") || (r.driverEmail && r.driverEmail.toLowerCase() === me()) || (r.driver && r.driver.trim().toLowerCase() === myName());
  const sLocal = (st) => LS.get("runstop." + st.id, {}) || {};
  const stopDone = (st) => !!(st.done || sLocal(st).doneAt);
  // the day as items: { d } for a delivery note, { st } for a stop with no note; in the office's order
  function runOf(date, driver) {
    const runs = runsAll().filter((r) => r.date === date && isMineRun(r) && (!driver || r.driver === driver));
    const notes = mine().filter((d) => (d.date || "") === date && (!driver || d.driver === driver));
    const items = [], used = new Set();
    for (const r of runs) for (const st of r.stops || []) {
      if (st.kind === "note") {
        const d = notes.find((x) => String(x.id) === String(st.noteId));
        if (d) { used.add(d.id); items.push({ d, driver: r.driver }); }
        else items.push({ st: Object.assign({ doneNote: true }, st), driver: r.driver }); // completed in the office: shown as done
      } else items.push({ st, driver: r.driver });
    }
    // notes the office hasn't put in order yet: time slot, a route's legs together
    const rest = notes.filter((d) => !used.has(d.id)), first = {};
    rest.forEach((d) => { const k = d.routeKey || "n" + d.id; first[k] = Math.min(first[k] ?? 1e9, slotRank(d.slot)); });
    rest.sort((a, b) => { const ka = a.routeKey || "n" + a.id, kb = b.routeKey || "n" + b.id; return first[ka] - first[kb] || ka.localeCompare(kb) || a.leg - b.leg; })
      .forEach((d) => items.push({ d, driver: d.driver }));
    return items;
  }
  const itemDone = (it) => (it.d ? state(it.d).key === "done" : it.st.doneNote ? true : stopDone(it.st));
  function summary(run) {
    const open = run.filter((it) => !itemDone(it)), notes = run.filter((it) => it.d);
    return { stops: run.length, open: open.length, done: run.length - open.length, drops: notes.length, other: run.length - notes.length, first: run[0] ? (run[0].d ? run[0].d.slot : run[0].st.slot) : "" };
  }
  function routeUrl(items) {
    const a = items.map((it) => (it.d ? it.d.address || it.d.to : it.st.address || it.st.place)).filter(Boolean);
    if (!a.length) return "";
    return "https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=" + encodeURIComponent(a[a.length - 1]) + (a.length > 1 ? "&waypoints=" + encodeURIComponent(a.slice(0, -1).join("|")) : "");
  }
  function viewRun(args) {
    const t = today(), tomorrow = isoDate(new Date(Date.now() + 864e5)), date = args[0] && /^\d{4}-\d{2}-\d{2}$/.test(args[0]) ? args[0] : t;
    const drivers = can("deliver-all") ? [...new Set(mine().map((d) => d.driver).concat(runsAll().map((r) => r.driver)).filter(Boolean))].sort() : [];
    const driver = can("deliver-all") ? decodeURIComponent(args[1] || "") : "";
    const run = runOf(date, driver), sm = summary(run), open = run.filter((it) => !itemDone(it));
    setBar(date === t ? "Today's run" : "Run · " + fmtDay(date), driver || (can("deliver-all") ? "Every driver" : (Data.profile || {}).name || ""), true);
    const dates = [...new Set([t, tomorrow].concat(mine().map((d) => d.date), runsAll().filter(isMineRun).map((r) => r.date)).filter((v) => v && v >= t))].sort();
    const late = mine().filter((d) => d.date && d.date < t && state(d).key !== "done");
    const chip = (v, label) => '<button type="button" data-d="' + v + '" class="' + (v === date ? "on" : "") + '">' + esc(label) + "</button>";
    const dayLabel = (v) => (v === t ? "Today" : v === tomorrow ? "Tomorrow" : fmtDay(v));
    const who = (it) => (drivers.length && !driver ? it.driver : "");
    const noteCard = (d, i, it) => {
      const st = state(d);
      return '<a class="run-stop ' + st.key + '" href="#/delivery/' + d.id + '"><span class="run-n">' + (i + 1) + '</span><span class="run-b"><b>' + esc((d.slot ? d.slot + " · " : "") + d.to) + "</b>" +
        '<span class="small"><span class="run-k">Delivery</span> ' + esc([d.noteNo, legTxt(d), d.pieces ? d.pieces + " pcs" : "", who(it)].filter(Boolean).join(" · ")) + "</span>" +
        '<span class="small">' + esc([d.address, d.contact && d.phone ? d.contact + " " + d.phone : d.contact || d.phone].filter(Boolean).join(" · ")) + "</span>" +
        (d.held ? '<span class="dl-held small">Held: ' + esc(d.held) + "</span>" : "") + '</span><span class="pill ' + st.cls + '">' + esc(st.label) + "</span></a>";
    };
    const stopCard = (s, i, it) => {
      const done = s.doneNote || stopDone(s), kind = s.kind === "note" ? "Delivery" : KIND[s.kind] || s.kind;
      const inner = '<span class="run-n">' + (i + 1) + '</span><span class="run-b"><b>' + esc((s.slot ? s.slot + " · " : "") + (s.place || s.address)) + "</b>" +
        '<span class="small"><span class="run-k' + (s.kind === "Collection from supplier" ? " col" : "") + '">' + esc(kind) + "</span> " + esc([s.noteNo, s.jobNumber, s.orderRef ? "order " + s.orderRef : "", who(it)].filter(Boolean).join(" · ")) + "</span>" +
        (s.what ? '<span class="small">' + esc(s.what.split("\n")[0]) + "</span>" : "") +
        '<span class="small">' + esc([s.address, s.contact && s.phone ? s.contact + " " + s.phone : s.contact || s.phone].filter(Boolean).join(" · ")) + "</span>" +
        '</span><span class="pill ' + (done ? "ok" : "") + '">' + (done ? "Done" : s.kind === "Collection from supplier" ? "To collect" : "To do") + "</span>";
      return s.doneNote ? '<div class="run-stop done">' + inner + "</div>" : '<a class="run-stop ' + (done ? "done" : "") + '" href="#/stop/' + s.id + '">' + inner + "</a>";
    };
    const loadOrder = open.filter((it) => it.d && state(it.d).key === "load").slice().reverse();
    $("main").innerHTML =
      (late.length && date === t ? '<a class="todo alert-row" href="#/deliveries"><span><b>' + late.length + " from before not signed for</b><span class=\"small\">" + esc(late.map((d) => d.noteNo).join(", ")) + "</span></span>›</a>" : "") +
      '<div class="seg run-days">' + dates.slice(0, 6).map((v) => chip(v, dayLabel(v))).join("") + "</div>" +
      (drivers.length > 1 ? '<div class="seg run-days"><button type="button" data-v="" class="' + (!driver ? "on" : "") + '">All</button>' + drivers.map((n) => '<button type="button" data-v="' + esc(n) + '" class="' + (n === driver ? "on" : "") + '">' + esc(n.split(" ")[0]) + "</button>").join("") + "</div>" : "") +
      (run.length ? '<div class="run-sum"><div><b>' + sm.stops + "</b><span>stop" + (sm.stops > 1 ? "s" : "") + "</span></div><div><b>" + sm.drops + "</b><span>deliver" + (sm.drops === 1 ? "y" : "ies") + "</span></div><div><b>" + sm.done + "/" + sm.stops + "</b><span>done</span></div></div>" +
        (open.length ? '<a class="btn primary block" target="_blank" rel="noopener" href="' + esc(routeUrl(open)) + '">Route in Maps: ' + open.length + " stop" + (open.length > 1 ? "s" : "") + " to go</a>" : '<p class="small">Everything on this day is done.</p>') +
        '<div class="section-h">In order</div>' + run.map((it, i) => (it.d ? noteCard(it.d, i, it) : stopCard(it.st, i, it))).join("") +
        (loadOrder.length ? '<details class="run-load"><summary>Loading list (load the last drop first)</summary>' + loadOrder.map((it) => { const d = it.d; return "<div class=\"section-h\">" + esc(d.noteNo + " · " + d.to) + "</div>" + ((d.items || []).length ? '<table class="tbl">' + d.items.map((x) => "<tr><td>" + esc(x.mark) + "</td><td>" + esc(x.section) + '</td><td class="num">' + x.qty + "</td></tr>").join("") + "</table>" : '<p class="small">' + esc(d.description || "") + "</p>"); }).join("") + "</details>" : "")
        : '<div class="empty">Nothing ' + (date === t ? "today" : "on " + esc(fmtDay(date))) + ".</div>") +
      '<a class="btn block" href="#/deliveries">All my delivery notes</a>';
    document.querySelectorAll(".run-days button[data-d]").forEach((b) => (b.onclick = () => (location.hash = "#/run/" + b.dataset.d + (driver ? "/" + encodeURIComponent(driver) : ""))));
    document.querySelectorAll(".run-days button[data-v]").forEach((b) => (b.onclick = () => (location.hash = "#/run/" + date + (b.dataset.v ? "/" + encodeURIComponent(b.dataset.v) : ""))));
  }

  // a stop with no delivery note
  function findStop(id) { for (const r of runsAll()) for (const st of r.stops || []) if (st.kind !== "note" && String(st.id) === String(id)) return { st, r }; return null; }
  function viewStop(args) {
    const f = findStop(args[0]);
    if (!f || !isMineRun(f.r)) { location.hash = "#/run"; return; }
    const s = f.st, l = sLocal(s), done = stopDone(s), collect = s.kind === "Collection from supplier";
    setBar(KIND[s.kind] || s.kind, (s.place || "") + (s.jobNumber ? " · " + s.jobNumber : ""), true);
    const row = (k, v) => (v ? '<div class="dl-kv"><span>' + esc(k) + "</span><b>" + v + "</b></div>" : "");
    $("main").innerHTML = '<div class="card"><div class="pill ' + (done ? "ok" : "") + '">' + (done ? "Done" + (l.doneAt ? " " + new Date(l.doneAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "") : collect ? "To collect" : "To do") + "</div>" +
      row("When", esc(fmtDay(f.r.date) + (s.slot ? " · " + s.slot : ""))) + row(collect ? "Supplier" : "Place", esc(s.place)) +
      row("Address", s.address ? '<a href="' + mapUrl(s.address) + '" target="_blank" rel="noopener">' + esc(s.address) + "</a>" : "") +
      row("Contact", [esc(s.contact || ""), s.phone ? '<a href="tel:' + esc(s.phone.replace(/[^\d+]/g, "")) + '">' + esc(s.phone) + "</a>" : ""].filter(Boolean).join(" · ")) +
      row("Job", esc(s.jobNumber)) + row("Our order", esc(s.orderRef)) + (s.what ? '<p>' + esc(s.what).replace(/\n/g, "<br>") + "</p>" : "") + "</div>" +
      (done ? '<p class="small">' + esc([l.receivedBy ? "With " + l.receivedBy : "", l.note || "", l.photos ? l.photos + " photo" + (l.photos > 1 ? "s" : "") : ""].filter(Boolean).join(" · ")) + (l.doneAt ? ". Sent to the office" + (navigator.onLine ? "" : " when there's signal") + "." : "") + "</p>"
        : '<div class="dl-btns"><button class="btn primary block" id="sDone">' + (collect ? "Collected: photos" : "Done: photos") + "</button></div>");
    const b = document.getElementById("sDone"); if (b) b.onclick = () => stopDoneSheet(s, f.r);
  }
  function stopDoneSheet(s, r) {
    const collect = s.kind === "Collection from supplier", needPhoto = s.kind !== "Other";
    const sh = sheet("<h3>" + esc((collect ? "Collected from " : "Done at ") + (s.place || "the stop")) + "</h3>" +
      '<div class="ff"><div class="ff-l">' + (collect ? "Photo of the supplier's delivery note, and the load" : "Photos") + (needPhoto ? ' <span class="req-star">*</span>' : "") + '</div><div class="thumbs" id="spTh"></div><label class="btn"><input type="file" id="spPh" accept="image/*" capture="environment" multiple hidden>Take photo</label></div>' +
      '<div class="ff"><div class="ff-l">' + (collect ? "Collected from (name)" : "Handed to (name)") + '</div><input id="spBy" autocomplete="off"></div>' +
      '<div class="ff"><div class="ff-l">Note' + (collect ? " (anything short or not ready?)" : "") + '</div><textarea id="spNote" rows="2"></textarea></div>' +
      '<button class="btn primary block" data-ok>Send to the office</button><button class="btn block" data-x>Cancel</button>');
    const p = $("sheet"), photos = [];
    p.querySelector("#spPh").onchange = async (e) => { for (const f of e.target.files) { const bl = await shrinkImage(f, 1600, 0.72); photos.push(bl); const im = document.createElement("img"); im.src = URL.createObjectURL(bl); p.querySelector("#spTh").appendChild(im); } e.target.value = ""; };
    p.querySelector("[data-x]").onclick = () => sh.close();
    p.querySelector("[data-ok]").onclick = async (ev) => {
      const by = p.querySelector("#spBy").value.trim(), note = p.querySelector("#spNote").value.trim();
      if (needPhoto && !photos.length) { toast(collect ? "Photograph the supplier's delivery note" : "Take at least one photo"); return; }
      ev.target.disabled = true;
      const at = new Date().toISOString(), base = (s.returnTo || "_runs/" + r.date) + "/" + (s.fileKey || "RUN-" + s.id), meta = { kind: "run-stop", stopId: s.id, jobNumber: s.jobNumber || "" };
      for (let i = 0; i < photos.length; i++) await Data.queueUpload(base + " photo " + (i + 1) + ".jpg", photos[i], meta);
      await Data.queueUpload(base + " done.json", new Blob([JSON.stringify({ stopId: s.id, kind: s.kind, place: s.place, driver: (Data.profile || {}).name || r.driver, at, receivedBy: by, note, photos: photos.length }, null, 1)], { type: "application/json" }), meta);
      LS.set("runstop." + s.id, { doneAt: at, receivedBy: by, note, photos: photos.length });
      sh.close(); toast(navigator.onLine ? "Sent to the office" : "Saved: it sends when there's signal"); viewStop([s.id]);
    };
  }
  // for the home tile
  function tile() { const r = runOf(today()), sm = summary(r); return sm.stops ? sm.open + " of " + sm.stops + " stop" + (sm.stops > 1 ? "s" : "") + " to go" + (sm.first ? " · from " + sm.first : "") : "Nothing today"; }

  // Home to-dos: today's deliveries, and ones from before not yet signed for
  function todos() {
    if (!can("deliver") || can("deliver-all")) return [];
    const t = today(), open = mine().filter((d) => state(d).key !== "done");
    const out = [];
    const late = open.filter((d) => d.date && d.date < t);
    const todayOpen = runOf(t).filter((it) => !itemDone(it));
    if (todayOpen.length) out.push({ href: "#/run", title: todayOpen.length + " stop" + (todayOpen.length > 1 ? "s" : "") + " on today's run", sub: todayOpen.map((it) => (it.d ? it.d.to : it.st.place)).filter(Boolean).join(", ") });
    if (late.length) out.push({ href: "#/deliveries", title: late.length + " delivery note" + (late.length > 1 ? "s" : "") + " not signed for", sub: late.map((d) => d.noteNo).join(", "), alert: true });
    return out;
  }
  const library = () => ({ jobNumber: "Delivery note", folder: "_deliveries", files: mine().filter((d) => d.pdf).map((d) => ({ name: d.noteNo + ".pdf", path: d.pdf, issued: d.date || "" })) });
  const openCount = () => mine().filter((d) => state(d).key !== "done" && (!d.date || d.date <= today())).length;

  route("deliveries", () => viewList());
  route("run", (args) => viewRun(args));
  route("stop", (args) => viewStop(args));
  route("delivery", (args) => viewOne(args));
  IC.Deliveries = { todos, library, openCount, mine, tile };
})();
