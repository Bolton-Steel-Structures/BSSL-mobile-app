/* iCONSTRUCTE Site: any completed form as a PDF, to email or share from the phone (20 Nov: completed forms
 * emailed from the app to a client or manager). The phone's own share sheet is used (Outlook, Gmail, WhatsApp …),
 * so it goes from the person's own email; where a phone can't share files, the PDF downloads and an email opens.
 */
(function () {
  "use strict";
  const { fmtDate, fmtDay, fmtTime, Data, S } = IC;

  function blobToImg(blob, maxSide) {
    return new Promise((res) => {
      const url = URL.createObjectURL(blob), img = new Image();
      img.onload = () => {
        const k = Math.min(1, maxSide / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url); res({ data: c.toDataURL("image/jpeg", 0.72), w: c.width, h: c.height });
      };
      img.onerror = () => { URL.revokeObjectURL(url); res(null); };
      img.src = url;
    });
  }
  async function imageFor(id, maxSide) {
    const b = await IC.Store.get(id, "blobs");
    return b ? blobToImg(b.blob, maxSide) : null;
  }
  async function logo() {
    try { const r = await fetch("icons/bss-logo.jpg"); if (r.ok) return await blobToImg(await r.blob(), 700); } catch (e) { /* none */ }
    return null;
  }

  // Toolbox talk (23 Nov; Rev A talks 25 Nov 2026): printed in the layout of the talk's "Attendance and sign-off"
  // sheet in the BSS Toolbox Talk Handbook Rev A: talk ref and rev, date, job, site / client, delivered by and signature,
  // the three check questions asked, points covered, the attendance table (no., name, company, trade / role, signature,
  // understood) and questions raised / actions / absentees. Photos follow.
  async function register(rec) {
    const v = rec.values || {}, talk = v.talk || {}, { jsPDF } = window.jspdf, doc = new jsPDF({ unit: "mm", format: "a4" });
    const M = 15, R = 195, W = R - M, BOTTOM = 277;
    const job = IC.jobByFolder(rec.jobFolder) || {}, co = (IC.S.manifest && IC.S.manifest.company) || {};
    const brief = v.date ? IC.parseDate(v.date) : new Date(rec.submittedAt || rec.updatedAt);
    const refRev = talk.ref ? talk.ref + (talk.rev ? " · Rev " + talk.rev : "") : "Client / job-specific briefing";
    const t = (str, x, y, size, style, opts) => { doc.setFont("helvetica", style || "normal"); doc.setFontSize(size); doc.setTextColor(33, 33, 33); doc.text(Array.isArray(str) ? str : String(str == null ? "" : str), x, y, opts || {}); };
    const footer = () => {
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(110, 110, 110);
      doc.text([co.name || "Bolton Steel Structures Ltd"].concat(co.lines || []).join(" · "), 105, 287, { align: "center" });
      doc.text(refRev + " · completed in the iCONSTRUCTE Site app", 105, 291, { align: "center" });
    };
    const header = async () => {
      const lg = await logo();
      if (lg) { const h = 13, w = Math.min(60, (lg.w / lg.h) * h); doc.addImage(lg.data, "JPEG", M, 12, w, h); }
      t("TOOLBOX TALK", R, 17, 11, "bold", { align: "right" }); t(refRev, R, 22, 9, "normal", { align: "right" });
    };
    await header();
    let y = 36;
    t("ATTENDANCE AND SIGN-OFF", M, y, 9, "bold"); y += 7;
    const tl = doc.splitTextToSize(talk.title || "", W); doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.text(tl, M, y); y += tl.length * 6.5 + 2;
    // the details grid
    const cell = (label, value, x, w, h) => { doc.setDrawColor(150); doc.setLineWidth(0.2); doc.rect(x, y, w, h); t(label, x + 2, y + 4.2, 7.5, "bold"); const l = doc.splitTextToSize(String(value || ""), w - 4); t(l, x + 2, y + 9, 9.5); };
    const half = W / 2;
    cell("Talk ref", refRev, M, half, 13); cell("Date", fmtDate(brief), M + half, half, 13); y += 13;
    cell("Job no.", rec.jobNumber || "", M, half, 13); cell("Site / client", [job.site, job.customer].filter(Boolean).join(" · "), M + half, half, 13); y += 13;
    cell("Delivered by", (v.by || rec.userName || "") + (v.mins ? "   (" + v.mins + " min)" : ""), M, half, 16); cell("Signature", "", M + half, half, 16);
    const bs = v.bySig ? await imageFor(v.bySig, 500) : null;
    if (bs) { const h = 10, w = Math.min(half - 30, (bs.w / bs.h) * h); doc.addImage(bs.data, "JPEG", M + half + 22, y + 4, w, h); }
    y += 20;
    t("Ask the team (check understanding): the three questions on the talk's sign-off sheet asked and understood: " + (v.asked ? "Yes" : "Not confirmed"), M, y, 8.5, "bold"); y += 6;
    // points covered
    const pl = doc.splitTextToSize(v.points || "", W - 4), ph = Math.max(16, pl.length * 4.2 + 9);
    doc.rect(M, y, W, ph); t("Points covered for this site or job", M + 2, y + 4.5, 7.5, "bold"); t(pl, M + 2, y + 9.5, 9); y += ph + 4;
    doc.setFont("helvetica", "italic"); doc.setFontSize(8.5);
    const dec = doc.splitTextToSize("By signing below I confirm that I attended this talk, I understood it, I had the chance to ask questions, and I will work to it. If anything on site changes or does not match what was briefed, I will stop and tell my supervisor.", W);
    t(dec, M, y, 8.5, "italic"); y += dec.length * 3.8 + 3;
    // attendance
    const cols = [[M, 9, "No."], [M + 9, 45, "Name (print)"], [M + 54, 30, "Company"], [M + 84, 30, "Trade / role"], [M + 114, 44, "Signature"], [M + 158, 22, "Understood"]];
    const rowH = 10, people = v.attendees || [];
    const headRow = () => { doc.setFillColor(235, 235, 235); doc.rect(M, y, W, 7, "F"); cols.forEach(([x, w, h]) => { doc.rect(x, y, w, 7); t(h, x + 1.5, y + 4.8, 7.5, "bold"); }); y += 7; };
    headRow();
    const rows = Math.max(people.length, 6);
    for (let i = 0; i < rows; i++) {
      if (y + rowH > BOTTOM - 30) { footer(); doc.addPage(); await header(); y = 32; headRow(); }
      const p = people[i]; cols.forEach(([x, w]) => doc.rect(x, y, w, rowH));
      t(String(i + 1), cols[0][0] + 2, y + 6.5, 9);
      if (p) {
        t(doc.splitTextToSize(p.name || "", cols[1][1] - 3)[0], cols[1][0] + 1.5, y + 6.5, 9);
        t(doc.splitTextToSize(p.company || "", cols[2][1] - 3)[0], cols[2][0] + 1.5, y + 6.5, 9);
        t(doc.splitTextToSize(p.occupation || "", cols[3][1] - 3)[0], cols[3][0] + 1.5, y + 6.5, 9);
        const im = p.sig ? await imageFor(p.sig, 400) : null;
        if (im) { const h = rowH - 2, w = Math.min(cols[4][1] - 3, (im.w / im.h) * h); doc.addImage(im.data, "JPEG", cols[4][0] + 1.5, y + 1, w, h); }
        t(p.understood === false ? "No" : "Yes", cols[5][0] + 7, y + 6.5, 9, "bold");
      }
      y += rowH;
    }
    // questions, actions, absentees
    const ql = doc.splitTextToSize(v.comments || "", W - 4), qh = Math.max(18, ql.length * 4.2 + 9);
    if (y + 4 + qh > BOTTOM) { footer(); doc.addPage(); await header(); y = 32; }
    y += 4; doc.rect(M, y, W, qh); t("Questions raised, actions and anyone absent who still needs the talk", M + 2, y + 4.5, 7.5, "bold"); t(ql, M + 2, y + 9.5, 9);
    footer();
    if ((v.photos || []).length) {
      doc.addPage(); await header(); y = 34; t("Photos", M, y, 11, "bold"); y += 6; let x = M;
      for (const id of v.photos.slice(0, 12)) { const im = await imageFor(id, 700); if (!im) continue; const w = 54, h = Math.min(40, (im.h / im.w) * w); if (x + w > R) { x = M; y += 44; } doc.addImage(im.data, "JPEG", x, y, w, h); x += w + 4; }
      footer();
    }
    return doc.output("blob");
  }

  async function build(rec) {
    if (rec.templateId === "toolbox") return register(rec);
    const t = IC.Forms.tpl(rec.templateId) || { title: rec.templateTitle || "Form", fields: [] }, v = rec.values || {};
    const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: "mm", format: "a4" });
    const M = 15, R = 195, BOTTOM = 280;
    let y = M;
    const need = (h) => { if (y + h > BOTTOM) { doc.addPage(); y = M; } };
    const text = (s, x, size, style, colour) => { doc.setFont("helvetica", style || "normal"); doc.setFontSize(size || 10); doc.setTextColor(...(colour || [33, 33, 33])); doc.text(String(s), x, y); };
    const para = (s, x, w, size, style, colour) => { doc.setFont("helvetica", style || "normal"); doc.setFontSize(size || 9.5); doc.setTextColor(...(colour || [33, 33, 33])); const l = doc.splitTextToSize(String(s || ""), w); need(l.length * 4.4 + 1); doc.text(l, x, y); y += l.length * 4.4; };

    // a row of photos (up to 8), 42 mm wide, wrapping onto new lines and pages
    const photoRow = async (ids) => {
      let x = M; need(36);
      for (const id of (ids || []).slice(0, 8)) { const im = await imageFor(id, 700); if (!im) continue; const w = 42, h = Math.min(32, (im.h / im.w) * w); if (x + w > R) { x = M; y += 35; need(36); } doc.addImage(im.data, "JPEG", x, y, w, h); x += w + 3; }
      y += 35;
    };

    const lg = await logo();
    if (lg) { const h = 14, w = (lg.w / lg.h) * h; doc.addImage(lg.data, "JPEG", M, y, w, h); }
    y += 6; doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.setTextColor(33, 33, 33); doc.text(rec.templateTitle || t.title, R, y, { align: "right" });
    y += 6; doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(97, 97, 97); doc.text(t.ref || "", R, y, { align: "right" });
    y += 10;
    const job = IC.jobByFolder(rec.jobFolder) || {};
    const head = [["Job", (rec.jobNumber || "") + (job.site || rec.site ? " · " + (job.site || rec.site) : "")], ["Client", job.customer || ""], ["Completed by", rec.userName || ""], ["Date", fmtDay(rec.submittedAt || rec.updatedAt) + " " + fmtTime(rec.submittedAt || rec.updatedAt)]];
    head.filter((h) => h[1]).forEach(([k, val]) => { text(k, M, 9, "bold", [97, 97, 97]); doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(33, 33, 33); doc.text(String(val), M + 32, y); y += 5; });
    y += 3; doc.setDrawColor(220, 220, 220); doc.line(M, y, R, y); y += 7;

    for (const f of t.fields) {
      const val = v[f.id];
      if (!f.id || f.type === "hidden" || val == null || val === "" || (Array.isArray(val) && !val.length)) continue;
      need(12); text(f.label || (f.type === "docs" ? "Document signed for" : ""), M, 9, "bold", [97, 97, 97]); y += 5;
      if (f.type === "docs") {
        const d = (v.docs || [])[0];
        para(d ? d.name : String(val).split("/").pop(), M, 180, 10, "bold");
        if (d) para("Issue dated " + fmtDate(d.issued) + (d.issuedBy ? ", issued by " + d.issuedBy : ""), M, 180, 9.5);
        y += 4; continue;
      }
      if (f.type === "checklist") {
        const acts = v[f.id + "Actions"] || {};
        for (const [k, a] of Object.entries(val)) {
          const l = doc.splitTextToSize(k, 150); need(l.length * 4.4 + 2);
          doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(33, 33, 33); doc.text(l, M, y);
          doc.setFont("helvetica", "bold"); doc.setTextColor(...(a === f.badAnswer ? [197, 15, 31] : [16, 124, 16])); doc.text(a || "", R, y, { align: "right" });
          y += l.length * 4.4;
          if (acts[k]) { y += 0.5; para("Action: " + acts[k], M + 4, 170, 9, "italic", [197, 15, 31]); }
          y += 1.5;
        }
      } else if (f.type === "inspect") {
        for (const it0 of f.items) {
          const it = typeof it0 === "string" ? it0 : it0.t, r = val[it] || {};
          const extra = r.x && typeof it0 !== "string" && it0.x ? it0.x.label + ": " + r.x : "";
          const l = doc.splitTextToSize(it, 150); need(l.length * 4.4 + 2);
          doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(33, 33, 33); doc.text(l, M, y);
          doc.setFont("helvetica", "bold"); doc.setTextColor(...(r.a === "N" ? [197, 15, 31] : [16, 124, 16])); doc.text(r.a || "", R, y, { align: "right" });
          y += l.length * 4.4;
          if (extra) para(extra, M + 4, 170, 9, "normal", [97, 97, 97]);
          if (r.c) para((r.a === "N" ? "Snag / action: " : "") + r.c, M + 4, 170, 9, "italic", r.a === "N" ? [197, 15, 31] : [97, 97, 97]);
          if (r.p && r.p.length) { y += 1; await photoRow(r.p); }
          y += 1.5;
        }
      } else if (f.type === "yesno") {
        para(val, M, 180, 10, "bold", val === f.badAnswer ? [197, 15, 31] : [33, 33, 33]);
        if (v[f.id + "Action"]) para("Action: " + v[f.id + "Action"], M + 4, 170, 9, "italic", [197, 15, 31]);
      } else if (f.type === "people") {
        for (const p of val) {
          need(20); text(p.name, M, 10); const im = p.sig ? await imageFor(p.sig, 400) : null;
          if (im) doc.addImage(im.data, "JPEG", M + 70, y - 5, 40, (im.h / im.w) * 40);
          y += 16;
        }
      } else if (f.type === "signature") {
        const im = await imageFor(val, 500); need(26);
        if (im) { doc.addImage(im.data, "JPEG", M, y - 2, 60, Math.min(24, (im.h / im.w) * 60)); y += 24; } else { para("Signed", M, 180); }
      } else if (f.type === "photos") {
        await photoRow(val);
      } else if (f.type === "rows") {
        val.forEach((r, i) => para((i + 1) + ". " + f.columns.map((c) => (r[c.id] ? c.label + ": " + r[c.id] : "")).filter(Boolean).join(" · "), M, 180));
      } else if (f.type === "date") para(IC.fmtDay(IC.parseDate(val)), M, 180, 10);
      else if (f.type === "talk") para(val.title, M, 180, 10);
      else if (f.type === "confirm") para(val ? "Confirmed: " + f.text : "Not confirmed", M, 180);
      else if (f.type === "tolerance") val.forEach((r) => para((r.loc || "") + " " + r.check + ": " + r.dev + " mm (permitted " + r.permitted + ")", M, 180, 9.5, "normal", r.ok === false ? [197, 15, 31] : [33, 33, 33]));
      else para(typeof val === "object" ? JSON.stringify(val) : val, M, 180);
      y += 4;
    }
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(140, 140, 140); doc.text(t.title + " · " + (rec.jobNumber || ""), M, 290); doc.text("Page " + i + " of " + n, R, 290, { align: "right" }); }
    return doc.output("blob");
  }

  const fileName = (rec) => {
    const t = IC.Forms.tpl(rec.templateId) || { title: "Form" }, d = new Date(rec.submittedAt || rec.updatedAt);
    return (t.title.replace(/[\\/:*?"<>|]+/g, "") + " " + (rec.jobNumber || "").replace("/", "-") + " " + d.getFullYear() + "-" + IC.pad(d.getMonth() + 1) + "-" + IC.pad(d.getDate())).trim() + ".pdf";
  };

  async function share(rec) {
    const blob = await build(rec), name = fileName(rec), t = IC.Forms.tpl(rec.templateId) || { title: "Form" };
    const subject = t.title + (rec.jobNumber ? " · " + rec.jobNumber : ""), body = subject + ", completed " + fmtDate(rec.submittedAt || rec.updatedAt) + " by " + (rec.userName || "") + ".";
    const file = new File([blob], name, { type: "application/pdf" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: subject, text: body }); return; } catch (e) { if (e && e.name === "AbortError") return; }
    }
    // no file sharing on this device: save the PDF, then open an email to attach it to
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => (location.href = "mailto:?subject=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body + "\n\nPDF attached: " + name)), 600);
  }

  IC.FormPdf = { build, share, fileName };
})();
