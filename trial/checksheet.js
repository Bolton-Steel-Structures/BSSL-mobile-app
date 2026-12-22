/* iCONSTRUCTE Site: the fabrication check sheet ( 15 Dec 2026).
 * When every piece of a workshop job is fabricated, welded, checked and loaded, the sheet is made as a PDF: for each line
 * of the QA list, who fabricated, welded, checked and loaded it and when, with the welding wire batch on the welded marks.
 * It is sent to the job's "09 - QA" folder (iCONSTRUCTE files it with the other QA records, and it goes into the job's O&M
 * file) and can be pulled up again from the workshop job screen. The sheet is always made from the marks, so what is opened
 * is what was ticked.
 */
(function () {
  "use strict";
  const { esc, Data, fmtDate, toast } = IC;
  const STAGES = [["fabricated", "Fabricated"], ["welded", "Welded"], ["checked", "Checked"], ["loaded", "Loaded"]];
  const short = (d) => { const x = new Date(d); return isNaN(x) ? "" : String(x.getDate()).padStart(2, "0") + "/" + String(x.getMonth() + 1).padStart(2, "0") + "/" + String(x.getFullYear()).slice(2); };
  const fileDate = (d) => new Date(d).toISOString().slice(0, 10);

  // what one stage of one line says: "Alan S, Sam P · 12/12/26" (or "3 of 5" when not all are done)
  function stageText(P, s) {
    const recs = P.filter((x) => x.by[s]).map((x) => x.by[s]);
    if (!recs.length) return { text: "", done: 0 };
    const names = [...new Set(recs.map((r) => r.userName || r.user || ""))].filter(Boolean).map((n) => { const w = n.split(/\s+/); return w[0] + (w[1] ? " " + w[w.length - 1][0] : ""); });
    const dates = recs.map((r) => r.createdAt).sort(), a = short(dates[0]), b = short(dates[dates.length - 1]);
    return { text: names.join(", ") + " · " + (a === b ? a : a + "–" + b) + (recs.length < P.length ? " (" + recs.length + " of " + P.length + ")" : ""), done: recs.length, batches: [...new Set(recs.map((r) => r.wireBatch).filter(Boolean))] };
  }

  async function build(j) {
    const { jsPDF } = window.jspdf, W = IC.Workshop;
    const log = (await Data.list("fab", "team")).filter((r) => r.wno === j.wno);
    const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
    const PW = 297, M = 10, cols = [["Mark", 24], ["Section", 38], ["Length", 16], ["Qty", 10], ["Fabricated", 48], ["Welded", 62], ["Checked", 46], ["Loaded", 43]];
    const p = W.progress(j, W.tally(j, log));
    let y = 0, page = 0;
    const head = () => {
      page++; doc.setFont("helvetica", "bold"); doc.setFontSize(14); doc.setTextColor(0);
      doc.text("Bolton Steel Structures Ltd", M, 14); doc.setFontSize(11); doc.text("Fabrication check sheet", PW - M, 14, { align: "right" });
      doc.setFont("helvetica", "normal"); doc.setFontSize(9);
      doc.text([j.wno, j.bssJob ? "BSS job " + j.bssJob : "", j.client, j.site, j.phase].filter(Boolean).join("  ·  "), M, 20);
      doc.text([j.fabIssue, j.exc, j.list ? "List: " + j.list : ""].filter(Boolean).join("  ·  "), M, 25);
      y = 31; doc.setFont("helvetica", "bold"); doc.setFontSize(8); doc.setFillColor(235); doc.rect(M, y - 4, PW - 2 * M, 6, "F");
      let x = M; cols.forEach(([t, w]) => { doc.text(t, x + 1, y); x += w; }); y += 4; doc.setFont("helvetica", "normal");
    };
    head();
    for (const l of j.lines) {
      const P = W.pieceStates(l, log), st = STAGES.map(([s]) => stageText(P, s));
      const cells = [l.mark, l.section || "", l.length != null ? String(l.length) : "", String(l.qty),
        st[0].text, st[1].text + (st[1].batches && st[1].batches.length ? " · wire " + st[1].batches.join(", ") : ""), st[2].text, st[3].text];
      const lines = cells.map((t, i) => doc.splitTextToSize(String(t), cols[i][1] - 2));
      const h = Math.max(...lines.map((a) => a.length)) * 3.6 + 2;
      if (y + h > 195) { doc.addPage(); head(); }
      let x = M; doc.setFontSize(8);
      lines.forEach((a, i) => { doc.text(a, x + 1, y + 2); x += cols[i][1]; });
      y += h; doc.setDrawColor(210); doc.line(M, y - 1, PW - M, y - 1);
    }
    if (y + 22 > 195) { doc.addPage(); head(); }
    y += 6; doc.setFont("helvetica", "bold"); doc.setFontSize(9);
    doc.text(p.ready ? "All " + p.pcs + " pieces fabricated, welded, checked and loaded." : "Not complete: " + p.pcs + " pieces on the list.", M, y);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8);
    doc.text("Made in iCONSTRUCTE Site from the marks ticked on the workshop tablets, " + fmtDate(new Date().toISOString()) + ". Checked is always ticked by someone other than the welder.", M, y + 5);
    const n = doc.getNumberOfPages(); for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(7); doc.text("Page " + i + " of " + n, PW - M, 205, { align: "right" }); }
    return doc.output("blob");
  }

  const nameOf = (j, at) => "Fabrication check sheet " + j.wno + " - " + fileDate(at || new Date()) + ".pdf";

  // make it and send it to the job's QA folder (once, when the job becomes ready)
  async function file(j) {
    if (!j.bssFolder) return null;
    const blob = await build(j), name = nameOf(j), path = j.bssFolder + "/09 - QA/" + name;
    const uploadId = await Data.queueUpload(path, blob, { kind: "fab-check-sheet", jobNumber: j.bssJob || "", wno: j.wno });
    await Data.save("fabsheet", { wno: j.wno, name, path, uploadId });
    return { name, path };
  }

  async function open(j) {
    const blob = await build(j), a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = nameOf(j); a.target = "_blank"; document.body.appendChild(a); a.click(); a.remove();
  }

  IC.CheckSheet = { build, file, open, async filed(j) { return (await Data.list("fabsheet", "team")).filter((x) => x.wno === j.wno).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))[0] || null; } };
})();
