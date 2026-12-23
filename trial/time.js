/* iCONSTRUCTE Site: check in / check out with location (time keeping).
 * Location is read once at check-in and once at check-out, never in between.
 * If the phone is further than CFG.checkInRadiusM from the site, the check-in is still allowed but flagged, with a reason.
 */
(function () {
  "use strict";
  const { CFG, can, $, esc, fmtTime, fmtDay, fmtHours, fmtDistance, isoDate, Data, myJobs, jobByFolder, jobOptions, locate, distanceM, sheet, toast, setBar, LS, route } = IC;

  async function entries() { return (await Data.list("time")).sort((a, b) => a.at.localeCompare(b.at)); }

  // Pair check-ins with the following check-out.
  function pairs(list) {
    const out = []; let open = null;
    for (const e of list) {
      if (e.type === "in") { if (open) out.push({ in: open, out: null }); open = e; }
      else if (e.type === "out") { out.push({ in: open, out: e }); open = null; }
    }
    if (open) out.push({ in: open, out: null });
    return out.map((p) => Object.assign(p, { ms: p.in && p.out ? new Date(p.out.at) - new Date(p.in.at) : p.in && !p.out && IC.sameDay(p.in.at, new Date()) ? Date.now() - new Date(p.in.at) : 0 }));
  }
  const openShift = (list) => { const last = list[list.length - 1]; return last && last.type === "in" ? last : null; };

  function weekStart(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); const wd = (x.getDay() + 6) % 7; x.setDate(x.getDate() - wd); return x; }

  // ---------------------------------------------------------------- home card
  async function card(el) {
    const list = await entries(), open = openShift(list), ps = pairs(list);
    const today = ps.filter((p) => p.in && IC.sameDay(p.in.at, new Date())).reduce((t, p) => t + p.ms, 0);
    const ws = weekStart(new Date()), week = ps.filter((p) => p.in && new Date(p.in.at) >= ws).reduce((t, p) => t + p.ms, 0);
    const wk = atWorkshop(), jobs = wk ? [] : myJobs();
    let html = '<div class="tc">';
    if (open && !IC.sameDay(open.at, new Date())) {
      html += '<div class="tc-forgot"><b>You didn\'t ' + (wk ? "clock" : "check") + ' out</b> from ' + esc(open.site || open.jobNumber || "site") + " on " + esc(fmtDay(open.at)) + ".<br>What time did you leave?" +
        '<div class="row"><input type="time" id="tcLeft" value="16:00"><button class="btn primary" id="tcFix">Save</button></div></div>';
    } else if (open) {
      html += '<div class="tc-state on"><span class="dot"></span>' + (wk ? "Clocked in" : "On site") + ' · <b>' + esc(open.site || open.jobNumber) + "</b></div>" +
        '<div class="tc-big">' + fmtHours(Date.now() - new Date(open.at)) + '</div><div class="small">' + (wk ? "Clocked" : "Checked") + ' in at ' + fmtTime(open.at) + (open.flagged ? ' · <span class="flag">' + (open.wrongSite ? "not the planned site" : "away from site") + "</span>" : "") + "</div>" +
        '<button class="btn danger block" id="tcOut">' + (wk ? "Clock out" : "Check out") + "</button>";
    } else {
      const last = LS.get("lastJob", jobs[0] && jobs[0].folder);
      html += '<div class="tc-state"><span class="dot"></span>' + (wk ? "Not clocked in" : "Not checked in") + "</div>" +
        (jobs.length ? '<label class="fl">Site<select id="tcJob">' + jobOptions(last, true) + "</select></label>" : "") +
        '<button class="btn go block" id="tcIn">' + (wk ? "Clock in" : "Check in") + "</button>";
    }
    html += '<div class="tc-tot"><div><span>Today</span><b>' + fmtHours(today) + '</b></div><div><span>This week</span><b>' + fmtHours(week) + '</b></div><a href="' + (can("ws-hours") && !IC.onPhone() ? "#/hours" : "#/time") + '" class="link">' + (can("ws-hours") && !IC.onPhone() ? "Book hours ›" : "Timesheet ›") + '</a></div></div>';
    el.innerHTML = html;
    if ($("tcIn")) $("tcIn").onclick = () => check("in", $("tcJob") ? $("tcJob").value : "");
    if ($("tcOut")) $("tcOut").onclick = () => check("out", open.jobFolder, open);
    if ($("tcFix")) $("tcFix").onclick = async () => {
      const [h, m] = $("tcLeft").value.split(":").map(Number); const at = new Date(open.at); at.setHours(h, m, 0, 0);
      if (at <= new Date(open.at)) { toast("That's before you checked in."); return; }
      await Data.save("time", { type: "out", at: at.toISOString(), jobFolder: open.jobFolder, jobNumber: open.jobNumber, site: open.site, manual: true, reason: "Forgot to check out; time entered next day" });
      toast("Saved"); card(el);
    };
  }

  // Workshop staff clock in and out at the workshop: no site to pick and no location taken (21 Nov)
  const atWorkshop = () => can("workshop") && !can("drawings");
  async function check(type, folder, open) {
    if (atWorkshop()) {
      // at the premises only (config workshopLocation): in is refused away from the workshop or with location off;
      // out is allowed but flagged with a reason. Only the distance is kept, never the position.
      const w = CFG.workshopLocation || {}, rec = { type, at: new Date().toISOString(), jobFolder: "", jobNumber: "", site: "Workshop", flagged: false, locationChecked: false };
      const done = async () => { const r = await Data.save("time", rec); toast((type === "in" ? "Clocked in " : "Clocked out ") + fmtTime(r.at)); IC.refreshView(); };
      if (w.lat == null || w.lng == null) return done();
      const sh = sheet("<h3>" + (type === "in" ? "Clocking in" : "Clocking out") + '</h3><p>Checking you are at the workshop…</p><div class="progress"><div class="indet"></div></div>');
      const pos = await locate(), dist = pos.error ? null : distanceM(pos, w), ok = dist != null && dist <= (w.radiusM || 500) + Math.min(pos.accuracy || 0, 100);
      rec.locationChecked = true; rec.distanceM = dist == null ? null : Math.round(dist); rec.locationError = pos.error || "";
      if (ok) { sh.close(); return done(); }
      const why = pos.error || "You are " + fmtDistance(dist) + " from the workshop.";
      // : inside the shed the phone may only manage a rough fix. If it can't place you to within the radius, clocking
      // in is allowed but flagged, with a reason. A good fix away from the workshop, or location turned off, is still refused.
      const rough = !pos.error && (pos.accuracy || 0) > (w.radiusM || 500);
      if (type === "in" && rough) {
        sh.el.querySelector(".sheet-panel").innerHTML = "<h3>Couldn\u2019t confirm you are at the workshop</h3><p>Your phone can only place you to within " + fmtDistance(pos.accuracy) + '. You can clock in, but it will be flagged to the workshop manager.</p><label class="fl">Reason<textarea id="wsWhy" rows="2" placeholder="e.g. no signal in bay 2"></textarea></label><button class="btn primary block" id="wsGo">Clock in</button><button class="btn block" id="wsNo">Cancel</button>';
        sh.q("#wsNo").onclick = () => sh.close();
        sh.q("#wsGo").onclick = async () => { const t = sh.q("#wsWhy").value.trim(); if (!t) { toast("Give a reason"); return; } rec.flagged = true; rec.reason = t; rec.accuracyM = Math.round(pos.accuracy); sh.close(); await done(); };
        return;
      }
      if (type === "in") {
        sh.el.querySelector(".sheet-panel").innerHTML = "<h3>Can't clock in here</h3><p>" + esc(why) + " You can only clock in at the workshop. If you are there, check location is on for this app and try again, or see your supervisor.</p><button class=\"btn block\" id=\"wsNo\">Close</button>";
        sh.q("#wsNo").onclick = () => sh.close(); return;
      }
      sh.el.querySelector(".sheet-panel").innerHTML = "<h3>Clocking out away from the workshop</h3><p>" + esc(why) + ' You can still clock out, but it will be flagged to the workshop manager.</p><label class="fl">Reason<textarea id="wsWhy" rows="2" placeholder="e.g. forgot to clock out when I left"></textarea></label><button class="btn primary block" id="wsGo">Clock out</button><button class="btn block" id="wsNo">Cancel</button>';
      sh.q("#wsNo").onclick = () => sh.close();
      sh.q("#wsGo").onclick = async () => { const t = sh.q("#wsWhy").value.trim(); if (!t) { toast("Give a reason"); return; } rec.flagged = true; rec.reason = t; sh.close(); await done(); };
      return;
    }
    const j = folder ? jobByFolder(folder) : null;
    if (type === "in") LS.set("lastJob", folder);
    const sh = sheet("<h3>" + (type === "in" ? "Checking in" : "Checking out") + '</h3><p>Getting your location…</p><div class="progress"><div class="indet"></div></div>');
    const pos = await locate();
    const target = j && j.lat != null ? { lat: j.lat, lng: j.lng } : null;
    const dist = !pos.error && target ? distanceM(pos, target) : null;
    const far = dist != null && dist > Math.max(CFG.checkInRadiusM, (pos.accuracy || 0));
    // checking in somewhere other than where the labour planner has you today is flagged too ( 15 Dec 2026)
    const today = isoDate(new Date()), planned = type === "in" && folder && can("time") ? IC.myWeek().filter((a) => a.date === today && !a.off) : [];
    const wrongSite = planned.length > 0 && !planned.some((a) => a.folder === folder);
    const rec = { type, at: new Date().toISOString(), jobFolder: folder || "", jobNumber: j ? j.jobNumber : "", site: j ? (j.site || j.customer) : "Yard / no job",
      lat: pos.lat, lng: pos.lng, accuracy: pos.accuracy, distanceM: dist == null ? null : Math.round(dist), flagged: !!(pos.error || far || wrongSite), locationError: pos.error || "" };
    if (wrongSite) { rec.wrongSite = true; rec.plannedJob = planned[0].jobNumber || ""; }
    const finish = async (reason) => {
      if (reason) rec.reason = reason;
      await Data.save("time", rec); sh.close();
      toast((type === "in" ? "Checked in " : "Checked out ") + fmtTime(rec.at)); IC.refreshView();
    };
    if (!rec.flagged) { await finish(); return; }
    sh.el.querySelector(".sheet-panel").innerHTML = "<h3>" + (pos.error ? "No location" : far ? "You're " + fmtDistance(dist) + " from site" : "Not the site you're planned on today") + "</h3>" +
      "<p>" + esc(pos.error || (far ? (j.site || j.jobNumber) + " is " + fmtDistance(dist) + " away. " : "The planner has you at " + (planned[0].jobNumber || "another job") + (planned[0].site ? " (" + planned[0].site + ")" : "") + ", not " + (j.jobNumber || "this job") + ". ")) + " You can still " + (type === "in" ? "check in" : "check out") + ", but the office will see it flagged.</p>" +
      '<label class="fl">Reason<textarea id="whyFar" rows="2" placeholder="e.g. collecting materials, parked at compound"></textarea></label>' +
      '<button class="btn primary block" id="farOk">' + (type === "in" ? "Check in anyway" : "Check out anyway") + '</button><button class="btn block" id="farNo">Cancel</button>';
    $("farOk").onclick = () => { const why = $("whyFar").value.trim(); if (!why) { $("whyFar").focus(); toast("Add a short reason"); return; } finish(why); };
    $("farNo").onclick = sh.close;
  }

  // ---------------------------------------------------------------- timesheet
  route("time", async (args) => {
    const off = Number(args[0] || 0);
    const ws = weekStart(new Date()); ws.setDate(ws.getDate() + off * 7); const we = new Date(ws); we.setDate(we.getDate() + 7);
    setBar("Timesheet", "Week of " + fmtDay(ws), true);
    const ps = pairs(await entries()).filter((p) => p.in && new Date(p.in.at) >= ws && new Date(p.in.at) < we);
    const days = []; for (let i = 0; i < 7; i++) { const d = new Date(ws); d.setDate(d.getDate() + i); days.push(d); }
    const dayMs = (d) => ps.filter((p) => IC.sameDay(p.in.at, d)).reduce((t, p) => t + p.ms, 0);
    const total = ps.reduce((t, p) => t + p.ms, 0), paid = days.reduce((t, d) => t + IC.paidMs(dayMs(d)), 0);
    $("main").innerHTML = '<div class="row nav-week"><a class="btn" href="#/time/' + (off - 1) + '">‹ Previous</a>' + (off < 0 ? '<a class="btn" href="#/time/' + (off + 1) + '">Next ›</a>' : "") + "</div>" +
      '<div class="tot-line">Clocked <b>' + fmtHours(total) + "</b> · paid <b>" + fmtHours(paid) + '</b></div><div class="small">Paid = clocked less the 30-minute unpaid lunch on a day over 6 hours. The morning brew is paid.</div>' +
      days.map((d) => {
        const dp = ps.filter((p) => IC.sameDay(p.in.at, d));
        if (!dp.length) return d.getDay() === 0 || d.getDay() === 6 ? "" : '<div class="ts-day empty-day"><div class="ts-d">' + fmtDay(d) + '</div><div class="small">' + (IC.isBankHoliday(d) ? "Bank holiday" : "No time recorded") + "</div></div>";
        const dm = dp.reduce((t, p) => t + p.ms, 0);
        return '<div class="ts-day"><div class="ts-d">' + fmtDay(d) + "<b>" + fmtHours(dm) + (IC.paidMs(dm) !== dm ? " · paid " + fmtHours(IC.paidMs(dm)) : "") + "</b></div>" +
          dp.map((p) => '<div class="ts-row"><div><b>' + esc(p.in.site || p.in.jobNumber) + "</b>" + (p.in.jobNumber ? ' <span class="small">' + esc(p.in.jobNumber) + "</span>" : "") +
            '<div class="small">' + fmtTime(p.in.at) + " – " + (p.out ? fmtTime(p.out.at) + (p.out.manual ? " (entered later)" : "") : "still on site") + "</div>" +
            [p.in, p.out].filter((e) => e && e.flagged).map((e) => '<div class="flag">' + (e.type === "in" ? "In" : "Out") + ": " + esc(e.locationError || (e.wrongSite && !(e.distanceM > CFG.checkInRadiusM) ? "not the planned site (" + (e.plannedJob || "planner") + ")" : "away from site, " + fmtDistance(e.distanceM))) + (e.reason ? " · " + esc(e.reason) : "") + "</div>").join("") +
            "</div><span>" + fmtHours(p.ms) + "</span></div>").join("") + "</div>";
      }).join("") + await submitBlock(ws, ps, days, paid);
    wireSubmit(ws, ps, days);
  });

  // ---------------------------------------------------------------- complete the week ( 23 Dec 2026)
  // Each person submits their own week when it's finished: weekends are sometimes worked, so the week closes when the
  // person says so, not on a fixed day. The button is always on the Timesheet page and asks "Are you sure you want to
  // submit?". A submitted week goes straight to accounts (no manager approval) as a record and a PDF, which only the
  // person, their line manager, Accounts and directors can open. Time changed after a submission is shown, and the
  // week can be submitted again: the newer one replaces it and the earlier PDFs stay listed on the record.
  // Outcome references (register, 23 Dec): Q07.2 the submitted timesheet, Q07.1 the check-ins it is made from.
  const tsId = (email, wsIso) => ("ts-" + email + "-" + wsIso).toLowerCase().replace(/[^a-z0-9-]/g, "-");
  // the person's own submission for a week; a week a manager approved before submitting existed (status "approved",
  // no submittedAt) is not a submission: it's shown as approved and can still be submitted, as version 1 (found by the
  // deep test, 23 Dec 2026: such weeks showed "Submitted" with no date and saved the first submission as version 2)
  async function mySheet(wsIso) {
    const me = Data.profile && Data.profile.email;
    return (await Data.list("timesheets")).find((t) => t.user === me && t.weekStart === wsIso && t.status === "submitted" && t.submittedAt) || null;
  }
  async function oldApproval(wsIso) {
    const me = Data.profile && Data.profile.email;
    return (await Data.list("timesheets")).find((t) => t.user === me && t.weekStart === wsIso && t.status === "approved") || null;
  }
  // the week's numbers, as the PDF and accounts see them: each day's check-ins, and the paid time shared over the jobs
  // (the unpaid lunch comes off a day's jobs in proportion, as the manager's week view always did)
  function summary(ps, days) {
    const jobs = {}, dayRows = days.map((d) => {
      const dp = ps.filter((p) => IC.sameDay(p.in.at, d)), ms = dp.reduce((t, p) => t + p.ms, 0), paidMs = IC.paidMs(ms);
      dp.forEach((p) => { const k = p.in.jobFolder || ""; jobs[k] = jobs[k] || { jobFolder: k, jobNumber: p.in.jobNumber || "", site: p.in.site || "", ms: 0 }; jobs[k].ms += ms ? p.ms * paidMs / ms : 0; });
      return { date: isoDate(d), ms, paidMs, rows: dp.map((p) => ({ jobNumber: p.in.jobNumber || "", site: p.in.site || "", in: p.in.at, out: p.out ? p.out.at : "", ms: p.ms, enteredLater: !!(p.out && p.out.manual), flagged: !!((p.in && p.in.flagged) || (p.out && p.out.flagged)) })) };
    });
    const clockedMs = dayRows.reduce((t, r) => t + r.ms, 0), paidMs = dayRows.reduce((t, r) => t + r.paidMs, 0);
    return { days: dayRows, jobs: Object.values(jobs).map((j) => Object.assign(j, { ms: Math.round(j.ms) })), clockedMs, paidMs };
  }
  async function sheetPdf(rec) {
    const { jsPDF } = window.jspdf, doc = new jsPDF({ unit: "mm", format: "a4" }), M = 15, R = 195;
    const co = (IC.S.manifest && IC.S.manifest.company) || {};
    let y = 18;
    doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.text("Timesheet", M, y);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.text(co.name || "Bolton Steel Structures", R, y, { align: "right" });
    y += 8; doc.setFontSize(10);
    const we = new Date(rec.weekStart + "T12:00:00"); we.setDate(we.getDate() + 6);
    [["Name", rec.userName || rec.user], ["Week", fmtDay(new Date(rec.weekStart + "T12:00:00")) + " to " + fmtDay(we)], ["Submitted", IC.fmtDate(rec.submittedAt) + " " + fmtTime(rec.submittedAt) + (rec.version > 1 ? " (version " + rec.version + ")" : "")], ["Reference", "Q07.2"]]
      .forEach(([k, v]) => { doc.setFont("helvetica", "bold"); doc.text(k, M, y); doc.setFont("helvetica", "normal"); doc.text(String(v), M + 28, y); y += 5.5; });
    y += 3; doc.setDrawColor(180); doc.line(M, y, R, y); y += 6;
    const h = (ms) => (Math.round(ms / 360000) / 10).toFixed(1);
    doc.setFont("helvetica", "bold"); doc.setFontSize(9);
    [["Day", M], ["Job", M + 34], ["Site", M + 58], ["In", M + 118], ["Out", M + 134], ["Hours", R]].forEach(([t, x]) => doc.text(t, x, y, x === R ? { align: "right" } : undefined));
    y += 2; doc.line(M, y, R, y); y += 5; doc.setFont("helvetica", "normal");
    for (const d of rec.days) {
      if (!d.rows.length) continue;
      if (y > 260) { doc.addPage(); y = 20; }
      d.rows.forEach((r, i) => {
        doc.text(i ? "" : fmtDay(new Date(d.date + "T12:00:00")), M, y); doc.text(r.jobNumber || "", M + 34, y);
        doc.text(doc.splitTextToSize(r.site || "", 58)[0] || "", M + 58, y); doc.text(fmtTime(r.in), M + 118, y);
        doc.text(r.out ? fmtTime(r.out) + (r.enteredLater ? "*" : "") : "", M + 134, y); doc.text(h(r.ms), R, y, { align: "right" }); y += 5;
      });
      doc.setTextColor(110); doc.text("Day " + h(d.ms) + " clocked, " + h(d.paidMs) + " paid", R, y, { align: "right" }); doc.setTextColor(0); y += 6;
    }
    y += 2; doc.line(M, y, R, y); y += 6; doc.setFont("helvetica", "bold"); doc.setFontSize(10);
    doc.text("Clocked " + h(rec.clockedMs) + " h", M, y); doc.text("Paid " + h(rec.totalMs) + " h", R, y, { align: "right" }); y += 8;
    doc.setFontSize(9); doc.text("Paid hours by job", M, y); y += 5; doc.setFont("helvetica", "normal");
    rec.jobs.forEach((j) => { doc.text((j.jobNumber || "No job") + (j.site ? "  " + j.site : ""), M, y); doc.text(h(j.ms), R, y, { align: "right" }); y += 5; });
    if (rec.note) {
      y += 4; doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.text("Notes", M, y); y += 5; doc.setFont("helvetica", "normal");
      const nl = doc.splitTextToSize(rec.note, R - M); doc.text(nl, M, y); y += nl.length * 4.5;
    }
    y += 4; doc.setFontSize(8); doc.setTextColor(110);
    doc.text(doc.splitTextToSize("Paid = clocked less the 30-minute unpaid lunch on a day over 6 hours. * = check-out entered later. Submitted from the iCONSTRUCTE Site app by " + (rec.userName || rec.user) + ", who confirmed the hours are correct.", R - M), M, y);
    return doc.output("blob");
  }
  async function submitBlock(ws, ps, days, paid) {
    const sub = await mySheet(isoDate(ws)), appr = sub ? null : await oldApproval(isoDate(ws)), now = new Date();
    const missing = ps.find((p) => !p.out && !IC.sameDay(p.in.at, now)), onNow = ps.find((p) => !p.out && IC.sameDay(p.in.at, now));
    const changed = sub ? ps.filter((p) => [p.in, p.out].some((e) => e && (e.updatedAt || e.at) > sub.submittedAt)).length : 0;
    const why = !ps.length ? "No time recorded this week." : missing ? "Add the missing check-out on " + fmtDay(new Date(missing.in.at)) + " first." : onNow ? "Check out first: you're still checked in." : "";
    return '<div class="section-h">Submit to accounts</div>' +
      (sub ? '<div class="card"><b>Submitted ' + esc(IC.fmtDate(sub.submittedAt)) + " " + fmtTime(sub.submittedAt) + "</b> · " + fmtHours(sub.totalMs) + " paid" + (sub.version > 1 ? " · version " + sub.version : "") + (sub.note ? '<div class="small">Note: ' + esc(sub.note) + "</div>" : "") +
          (changed ? '<div class="flag">Your time has changed since you submitted. Submit again so accounts have the right hours.</div>' : "") + "</div>"
        : (appr ? '<div class="card">Approved by ' + esc(appr.decidedBy || "your manager") + (appr.decidedAt ? " " + esc(IC.fmtDate(appr.decidedAt)) : "") + ", before timesheets were submitted from the app. Submit it if accounts still need it.</div>" : "") +
          '<div class="small">When your week is finished, check the hours above and submit them. They go straight to accounts.</div>') +
      '<button class="btn ' + (sub && !changed ? "" : "go ") + 'block" id="tsGo"' + (why ? " disabled" : "") + ">" + (sub ? "Submit again" : "Complete and submit") + " · " + fmtHours(paid) + " paid</button>" +
      (why ? '<div class="small">' + esc(why) + "</div>" : "") +
      (sub && sub.pdf ? '<button class="btn block" id="tsPdf">Open the submitted timesheet (PDF)</button>' : "");
  }
  function wireSubmit(ws, ps, days) {
    const go = $("tsGo"), pdfBtn = $("tsPdf");
    if (pdfBtn) pdfBtn.onclick = async () => { const s = await mySheet(isoDate(ws)), u = s && (await Data.blobUrl(s.pdf)); if (u) window.open(u, "_blank"); else toast("The PDF isn't on this phone yet: try again with signal"); };
    if (!go) return;
    // the question with an optional note for accounts ( 23 Dec 2026), filled with the last note on a resubmission
    const confirm = (prevNote) => new Promise((res) => {
      const sh = sheet('<h3>Are you sure you want to submit?</h3><label class="fl">Notes for accounts (optional)<textarea id="tsNote" rows="3" maxlength="500" placeholder="e.g. Saturday was a call-out, 2 hours travel not included"></textarea></label>' +
        '<button class="btn primary block" id="tsYes">Submit</button><button class="btn block" id="tsNo">Cancel</button>', () => res(null));
      $("tsNote").value = prevNote || "";
      $("tsYes").onclick = () => { const n = $("tsNote").value.trim().slice(0, 500); sh.el.hidden = true; sh.el.innerHTML = ""; res({ note: n }); };
      $("tsNo").onclick = () => sh.close();
    });
    go.onclick = async () => {
      const wsIso0 = isoDate(ws), before = await mySheet(wsIso0), ans = await confirm(before && before.note);
      if (!ans) return;
      go.disabled = true;
      try {
        const wsIso = wsIso0, prev = await mySheet(wsIso), sm = summary(ps, days), at = new Date().toISOString();
        const rec = Object.assign({}, prev || {}, { id: tsId(Data.profile.email, wsIso), weekStart: wsIso, days: sm.days, jobs: sm.jobs, clockedMs: sm.clockedMs, totalMs: sm.paidMs,
          status: "submitted", submittedAt: at, version: prev ? (prev.version || 1) + 1 : 1, ref: "Q07.2", note: ans.note,
          history: prev ? (prev.history || []).concat([{ version: prev.version || 1, submittedAt: prev.submittedAt, totalMs: prev.totalMs, pdf: prev.pdf, note: prev.note || "" }]) : [] });
        rec.userName = Data.profile.name; rec.user = Data.profile.email;
        const name = "Timesheet " + (rec.userName || "").trim() + " w-c " + wsIso + (rec.version > 1 ? " v" + rec.version : "") + ".pdf";
        rec.pdf = await Data.putBlob(await sheetPdf(rec), { name });
        await Data.save("timesheets", rec);
        toast("Submitted to accounts"); IC.refreshView();
      } catch (e) { console.warn("timesheet", e); toast("Couldn't submit: " + (e.message || e)); go.disabled = false; }
    };
  }

  IC.Time = { card, entries, pairs };
})();
