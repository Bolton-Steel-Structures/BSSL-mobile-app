/* iCONSTRUCTE Site: Manager tools ( 19/11/2026).
 * One place for a manager to look after their team: holiday requests, expense claims, competency cards and time keeping
 * (check in / out). Only shown to managers, and each manager only gets their own team's records: the Azure API decides
 * who is in the team (the Manager field on each employee in iCONSTRUCTE) and never sends anyone else's. Nothing here is
 * kept in the iCONSTRUCTE Access file; approved weeks go back to iCONSTRUCTE as job hours (Work Log).
 */
(function () {
  "use strict";
  const { $, esc, fmtDate, fmtDay, fmtTime, fmtHours, fmtMoney, fmtDistance, isoDate, parseDate, sameDay, Data, setBar, route, toast } = IC;

  const weekStart = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
  const initials = (n) => String(n || "?").split(/\s+/).map((x) => x[0]).join("").slice(0, 2).toUpperCase();
  // the Workshop Manager gets Manager tools for the workshop team: clocking, holidays, expenses, certificates,
  // equipment checks; no site check-in alert, site plant or site timesheets
  const wsMode = () => IC.roleOf(Data.profile).startsWith("Workshop");
  const awayText = (e) => (e.wrongSite && !(e.distanceM > IC.CFG.checkInRadiusM) ? "not the planned site (" + (e.plannedJob || "planner") + ")" : (e.site === "Workshop" ? "away from the workshop, " : "away from site, ") + fmtDistance(e.distanceM));
  const onLeave = (all, email, iso) => all.find((r) => r.user === email && r.status === "approved" && r.from <= iso && iso <= r.to);

  async function load() {
    const me = Data.profile.email;
    const team = (await Data.team()).filter((p) => p.email !== me);
    const emails = new Set(team.map((p) => p.email));
    const mineOrTeam = (r) => emails.has(r.user);
    const [time, leave, expenses, cards, weeks] = await Promise.all(["time", "leave", "expenses", "cards", "timesheets"].map((k) => Data.list(k, "team")));
    return { team, time: time.filter(mineOrTeam).sort((a, b) => a.at.localeCompare(b.at)), leave: leave.filter(mineOrTeam), expenses: expenses.filter(mineOrTeam),
      cards: cards.filter((c) => mineOrTeam(c) && IC.Cards.live(c)), weeks: weeks.filter(mineOrTeam) };
  }

  // Where each person is today: on site (since, where, flagged), checked out, on holiday, not checked in; plus missed check-outs.
  function today(d, p) {
    const mine = d.time.filter((e) => e.user === p.email), ps = IC.Time.pairs(mine);
    const todays = ps.filter((x) => x.in && sameDay(x.in.at, new Date()));
    const missed = ps.filter((x) => x.in && !x.out && !sameDay(x.in.at, new Date()));
    const open = todays.find((x) => !x.out), leave = onLeave(d.leave, p.email, isoDate(new Date()));
    let state, cls;
    if (open) { state = "On site · " + (open.in.site || open.in.jobNumber || "") + " since " + fmtTime(open.in.at); cls = "on"; }
    else if (todays.length) { state = "Checked out " + fmtTime(todays[todays.length - 1].out.at) + " · " + fmtHours(todays.reduce((t, x) => t + x.ms, 0)); cls = "done"; }
    else if (leave) { state = "On holiday" + (leave.to !== leave.from ? " until " + fmtDay(leave.to) : " today"); cls = "off"; }
    else if (planned(p.email).off) { state = "Off (on the planner)"; cls = "off"; }
    else { state = "Not checked in"; cls = "none"; }
    const flags = todays.flatMap((x) => [x.in, x.out]).filter((e) => e && e.flagged);
    return { state, cls, open, missed, flags, ms: todays.reduce((t, x) => t + x.ms, 0) };
  }

  // ---------------------------------------------------------------- 9am check-in and who's on site (20 Nov)
  // Site staff (operatives and supervisors) not checked in by 09:00 on a working day are flagged, unless on approved
  // holiday or on the planner's Off row (manifest allocations with off: true). Set the time with checkInBy in config.js.
  // Live: the Azure API runs the same check at 09:00 and sends it to the managers (push / email); here it shows when the
  // app is opened.
  const SITE_ROLE = /^(?!workshop).*(operative|supervisor)/i; // site staff only: workshop staff clock in at the workshop, not on the 9am site alert
  function checkInBy() {
    const t = String((window.SITE_CONFIG || {}).checkInBy || "09:00").split(":"), x = new Date();
    x.setHours(Number(t[0]) || 9, Number(t[1]) || 0, 0, 0);
    return x;
  }
  function planned(email) {
    const iso = isoDate(new Date()), e = String(email).toLowerCase();
    const al = ((IC.S.manifest && IC.S.manifest.allocations) || []).filter((a) => a.date === iso && String(a.email).toLowerCase() === e);
    return { off: al.some((a) => a.off), jobs: al.filter((a) => !a.off) };
  }
  function roll(d) {
    const now = new Date(), iso = isoDate(now), by = checkInBy(), working = IC.isWorkingDay(now);
    const rows = d.team.map((p) => ({ p, t: today(d, p), pl: planned(p.email), hol: onLeave(d.leave, p.email, iso), siteStaff: SITE_ROLE.test(p.role || "") }));
    const isOff = (r) => !!(r.hol || r.pl.off);
    return {
      by, late: now >= by, working, rows,
      onSite: rows.filter((r) => r.t.cls === "on"),
      out: rows.filter((r) => r.t.cls === "done"),
      off: rows.filter((r) => r.t.cls !== "on" && r.t.cls !== "done" && isOff(r)),
      missing: working ? rows.filter((r) => r.siteStaff && r.t.cls === "none" && !isOff(r)) : [],
      notIn: rows.filter((r) => !r.siteStaff && r.t.cls === "none" && !isOff(r))
    };
  }
  const plannedText = (r) => r.pl.jobs.length ? "Planned: " + r.pl.jobs.map((a) => a.jobNumber + (a.site ? " " + a.site : "")).join(", ") : "Not on today's plan";
  const hhmm = (d) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

  let liveTimer = null;
  window.addEventListener("hashchange", () => { if (liveTimer && location.hash !== "#/manager/live") { clearInterval(liveTimer); liveTimer = null; } });

  async function viewLive() {
    setBar("Who's on site", "Live · updates every minute", true);
    const draw = async () => {
      const d = await load(), r = roll(d);
      // group open check-ins by site
      const sites = {};
      r.onSite.forEach((x) => { const k = x.t.open.in.site || x.t.open.in.jobNumber || "Site not given"; (sites[k] = sites[k] || []).push(x); });
      const person = (x, sub, cls) => '<a class="tile-row mt-' + cls + '" href="#/manager/person/' + encodeURIComponent(x.p.email) + '/0"><span class="avatar">' + esc(initials(x.p.name)) + "</span><span><b>" + esc(x.p.name) + '</b><span class="small">' + sub + "</span>" +
        x.t.flags.map((e) => '<span class="flag">' + (e.type === "in" ? "In" : "Out") + ": " + esc(e.locationError || awayText(e)) + (e.reason ? " · " + esc(e.reason) : "") + "</span>").join("") + "</span>›</a>";
      const elsewhere = (x) => { const j = x.t.open.in.jobNumber; return x.pl.jobs.length && j && !x.pl.jobs.some((a) => a.jobNumber === j) ? '<span class="flag">Planned on ' + esc(x.pl.jobs.map((a) => a.jobNumber).join(", ")) + "</span>" : ""; };
      const missingHead = r.late ? "Not checked in by " + hhmm(r.by) : "Not in yet (due by " + hhmm(r.by) + ")";
      if (!$("liveBox")) return;
      $("liveBox").innerHTML =
        '<div class="stats"><div><b>' + r.onSite.length + '</b><span>on site</span></div><div' + (r.late && r.missing.length ? ' class="st-bad"' : "") + "><b>" + r.missing.length + "</b><span>" + (r.late ? "not in by " + hhmm(r.by) : "not in yet") + "</span></div><div><b>" + r.off.length + "</b><span>off today</span></div><div><b>" + r.out.length + "</b><span>checked out</span></div></div>" +
        (r.missing.length ? '<div class="section-h' + (r.late ? " sh-bad" : "") + '">' + esc(missingHead) + "</div>" + r.missing.map((x) => person(x, esc(plannedText(x)), r.late ? "late" : "none")).join("") : (r.working ? '<div class="card small ok-card">Everyone due on site has checked in' + (r.late ? "" : " so far") + ".</div>" : "")) +
        Object.keys(sites).sort().map((k) => '<div class="section-h">' + esc(k) + " · " + sites[k].length + "</div>" + sites[k].map((x) => person(x, "In at " + esc(fmtTime(x.t.open.in.at)) + (x.t.open.in.jobNumber ? " · " + esc(x.t.open.in.jobNumber) : "") + elsewhere(x), "on")).join("")).join("") +
        (r.out.length ? '<div class="section-h">Checked out</div>' + r.out.map((x) => person(x, esc(x.t.state), "done")).join("") : "") +
        (r.off.length ? '<div class="section-h">Off today</div>' + r.off.map((x) => person(x, x.hol ? "On holiday" + (x.hol.to !== x.hol.from ? " until " + esc(fmtDay(x.hol.to)) : "") : "Off (on the planner)", "off")).join("") : "") +
        (r.notIn.length ? '<div class="section-h">Office and others not checked in</div>' + r.notIn.map((x) => person(x, esc(plannedText(x)), "none")).join("") : "");
    };
    $("main").innerHTML = '<div id="liveBox"><div class="empty">Loading…</div></div><button class="btn block" id="liveRefresh" style="margin-top:8px">Refresh now</button>';
    $("liveRefresh").onclick = async () => { try { await IC.Data.flush(); await IC.Data.pull(); } catch (e) { /* offline: show what we have */ } draw(); };
    await draw();
    if (liveTimer) clearInterval(liveTimer);
    liveTimer = setInterval(() => { if (location.hash === "#/manager/live") draw(); }, 60000);
  }

  // ---------------------------------------------------------------- dashboard
  async function dashboard() {
    const ws = wsMode();
    setBar("Manager tools", ws ? "The workshop" : "Your team", false);
    const d = await load();
    const pendLeave = d.leave.filter((r) => r.status === "pending");
    const pendExp = d.expenses.filter((e) => e.status === "pending"), toPay = d.expenses.filter((e) => e.status === "approved");
    const cardsDue = d.cards.filter((c) => { const s = IC.Cards.state(c); return s.days != null && s.days <= IC.Cards.SOON_DAYS; }).sort((a, b) => a.expiry.localeCompare(b.expiry));
    const noCscs = ws ? [] : d.team.filter((p) => !d.cards.some((c) => c.user === p.email && (c.type === "CSCS" || c.type === "CPCS" || c.type === "NPORS")));
    const states = d.team.map((p) => Object.assign({ p }, today(d, p)));
    const onSite = states.filter((s) => s.cls === "on").length;
    const wk = weekStart(new Date()), lastWs = new Date(wk); lastWs.setDate(lastWs.getDate() - 7);
    const toApprove = d.team.filter((p) => d.time.some((e) => e.user === p.email && new Date(e.at) >= lastWs && new Date(e.at) < wk) && !d.weeks.some((w) => w.user === p.email && w.weekStart === isoDate(lastWs)));
    const offSoon = d.leave.filter((r) => r.status === "approved" && r.to >= isoDate(new Date()) && r.from <= isoDate(((x) => (x.setDate(x.getDate() + 13), x))(new Date()))).sort((a, b) => a.from.localeCompare(b.from));

    const weekFlags = d.time.filter((e) => e.flagged && new Date(e.at) >= wk && !sameDay(e.at, new Date())).sort((a, b) => b.at.localeCompare(a.at));
    const r9 = roll(d), eq = IC.can("workshop") ? await equipmentWeek() : {}, vc = ws ? null : await vehicleToday(d);
    const link = (href, icon, title, sub, n) => '<a class="tile-row" href="' + href + '"><span class="ti">' + icon + "</span><span><b>" + esc(title) + '</b><span class="small">' + esc(sub) + "</span></span>" + (n ? '<span class="pill pending">' + n + "</span>" : "") + "›</a>";
    $("main").innerHTML =
      '<div class="stats"><div><b>' + onSite + "/" + d.team.length + "</b><span>" + (ws ? "clocked in now" : "on site now") + "</span></div><div><b>" + pendLeave.length + "</b><span>holiday requests</span></div>" +
      "<div><b>" + pendExp.length + "</b><span>claims to approve</span></div><div><b>" + cardsDue.length + "</b><span>cards expiring / expired</span></div></div>" +
      (!ws && r9.late && r9.missing.length ? '<a class="todo alert-row" href="#/manager/live"><span class="ti">' + IC.ICON.clock + "</span><span><b>" + r9.missing.length + " not checked in by " + esc(hhmm(r9.by)) + '</b><span class="small">' + esc(r9.missing.map((x) => x.p.name).join(", ")) + "</span></span>›</a>" : "") +
      (vc && vc.defects.length ? '<a class="todo alert-row" href="#/manager/vehicles"><span class="ti">' + IC.ICON.check + "</span><span><b>" + vc.defects.length + " vehicle" + (vc.defects.length > 1 ? "s" : "") + ' with a defect today</b><span class="small">' + esc(vc.defects.map((c) => String(c.values.reg || "").toUpperCase() + (c.values.safe === "No" ? " (not safe to drive)" : "")).join(", ")) + "</span></span>›</a>" : "") +
      (vc && vc.missing.length && r9.late ? '<a class="todo alert-row" href="#/manager/vehicles"><span class="ti">' + IC.ICON.check + "</span><span><b>" + vc.missing.length + " vehicle check" + (vc.missing.length > 1 ? "s" : "") + ' not done today</b><span class="small">' + esc(vc.missing.map((p) => p.name).join(", ")) + "</span></span>›</a>" : "") +
      (ws ? link("#/manager/live", IC.ICON.clock, "Who's in (live)", r9.onSite.length + " clocked in" + (r9.off.length ? " · " + r9.off.length + " off" : "")) : link("#/manager/live", IC.ICON.clock, "Who's on site (live)", r9.onSite.length + " on site" + (r9.missing.length ? " · " + r9.missing.length + (r9.late ? " not in by " : " due by ") + hhmm(r9.by) : "") + (r9.off.length ? " · " + r9.off.length + " off" : ""), r9.late ? r9.missing.length : 0)) +
      '<div class="section-h">Waiting for you</div>' +
      link("#/leave/team", IC.ICON.leave, "Holiday requests", pendLeave.length ? pendLeave.map((r) => r.userName.split(" ")[0]).join(", ") : "None waiting · team calendar", pendLeave.length) +
      link("#/expenses/team", IC.ICON.money, "Expense claims", pendExp.length ? fmtMoney(pendExp.reduce((t, e) => t + e.amount, 0)) + " to approve" + (toPay.length ? " · " + fmtMoney(toPay.reduce((t, e) => t + e.amount, 0)) + " approved, to pay" : "") : (toPay.length ? fmtMoney(toPay.reduce((t, e) => t + e.amount, 0)) + " approved, to pay" : "None waiting"), pendExp.length) +
      link("#/hr", IC.ICON.hr, IC.can("hr-admin") ? "HR" : "Team HR", "Absence, documents, training, new starters") +
      ((ppeW) => link("#/manager/ppe", IC.ICON.ppe, "PPE requests", ppeW.length ? ppeW.map((f) => (f.userName || "").split(" ")[0]).join(", ") : "None waiting", ppeW.length))(await IC.Manager.ppePending()) +
      (ws ? link("#/hours-team", IC.ICON.clock, "Workshop hours", "Clocked and booked, payroll sheet") : link("#/manager/time/-1", IC.ICON.clock, "Timesheets", toApprove.length ? "Week of " + fmtDay(lastWs) + ", not submitted: " + toApprove.map((p) => p.name.split(" ")[0]).join(", ") : "Last week all submitted", toApprove.length)) +
      (IC.can("timesheets-all") ? link("#/manager/timesheets", IC.ICON.clock, "Timesheets for payroll", "Everyone's submitted weeks, PDFs and CSV") : "") +
      (ws ? "" : link("#/manager/plant", IC.ICON.check, "Plant checks", "Every machine on every job this week")) +
      (vc ? link("#/manager/vehicles", IC.ICON.check, "Vehicle checks", vc.today.length + " checked today" + (vc.missing.length ? " · " + vc.missing.length + " not done" : "") + (vc.defects.length ? " · " + vc.defects.length + " with a defect" : ""), vc.defects.length) : "") +
      (IC.can("workshop") ? link("#/manager/equipment", IC.ICON.check, "Workshop equipment checks", eq.defects ? eq.defects + " not safe or with a defect this week" : eq.missing ? eq.missing + " not checked today" : "Overhead cranes and forklifts this week", eq.defects) : "") +
      ((sk) => link("#/skills", IC.ICON.card, "Training and skills matrix", sk.total ? [sk.rev ? sk.rev + " skills review" + (sk.rev > 1 ? "s" : "") + " due" : "", sk.tr ? sk.tr + " training renewal" + (sk.tr > 1 ? "s" : "") : "", sk.wc ? sk.wc + " welder check" + (sk.wc > 1 ? "s" : "") + " due" : ""].filter(Boolean).join(" · ") : "Skills, training and welders all in date", sk.total))(await IC.Skills.summary()) +
      link("#/manager/cards", IC.ICON.card, ws ? "Weld certificates" : "Competency cards", cardsDue.length || noCscs.length ? [cardsDue.length ? cardsDue.length + " expiring or expired" : "", noCscs.length ? noCscs.length + " with no CSCS / CPCS on record" : ""].filter(Boolean).join(" · ") : "All in date", cardsDue.length + noCscs.length) +
      '<div class="section-h">Today</div>' + (states.length ? states.map((s) =>
        '<a class="tile-row mt-' + s.cls + '" href="#/manager/person/' + encodeURIComponent(s.p.email) + '/0"><span class="avatar">' + esc(initials(s.p.name)) + "</span><span><b>" + esc(s.p.name) + '</b><span class="small">' + esc(s.state) + "</span>" +
        s.flags.map((e) => '<span class="flag">' + (e.type === "in" ? "In" : "Out") + ": " + esc(e.locationError || awayText(e)) + (e.reason ? " · " + esc(e.reason) : "") + "</span>").join("") +
        s.missed.map((x) => '<span class="flag">No check-out on ' + esc(fmtDay(x.in.at)) + "</span>").join("") + "</span>›</a>").join("") : '<div class="empty small">No one in your team yet. Managers are set on each employee in iCONSTRUCTE.</div>') +
      // flagged clock-ins and clock-outs this week (away from site or the workshop, rough location), so none go unseen
      (weekFlags.length ? '<div class="section-h">Flagged this week (' + weekFlags.length + ")</div>" + weekFlags.map((e) => '<a class="tile-row" href="#/manager/person/' + encodeURIComponent(e.user) + '/0"><span><b>' + esc(e.userName || e.user) + '</b><span class="small">' + esc(fmtDay(e.at) + " " + fmtTime(e.at) + " · " + (e.type === "in" ? "In" : "Out")) + '</span><span class="flag">' + esc(e.locationError || awayText(e)) + (e.reason ? " · " + esc(e.reason) : "") + "</span></span>›</a>").join("") : "") +
      '<div class="section-h">Off in the next 2 weeks</div>' + (offSoon.length ? offSoon.map((r) => '<div class="req"><div><b>' + esc(r.userName) + '</b><div class="small">' + esc(fmtDay(r.from)) + (r.to !== r.from ? " – " + esc(fmtDay(r.to)) : "") + " · " + esc(r.type) + "</div></div></div>").join("") : '<div class="empty small">No one booked off.</div>') +
      (cardsDue.length ? '<div class="section-h">Cards expiring or expired</div>' + cardsDue.map((c) => IC.Cards.row(c, true)).join("") : "");
  }

  // ---------------------------------------------------------------- time keeping: team week, approve weeks
  async function viewTime(off) {
    const ws = weekStart(new Date()); ws.setDate(ws.getDate() + off * 7); const we = new Date(ws); we.setDate(we.getDate() + 7);
    setBar("Time keeping", "Week of " + fmtDay(ws), true);
    const d = await load(), days = [...Array(7).keys()].map((i) => { const x = new Date(ws); x.setDate(x.getDate() + i); return x; });
    const rows = d.team.map((p) => {
      const ps = IC.Time.pairs(d.time.filter((e) => e.user === p.email)).filter((x) => x.in && new Date(x.in.at) >= ws && new Date(x.in.at) < we);
      // paid time per day: clocked less the unpaid lunch (config breaks)
      const per = days.map((day) => IC.paidMs(ps.filter((x) => sameDay(x.in.at, day)).reduce((t, x) => t + x.ms, 0)));
      const flags = ps.flatMap((x) => [x.in, x.out]).filter((e) => e && e.flagged).length, missing = ps.filter((x) => !x.out && !sameDay(x.in.at, new Date())).length;
      // the person's submission first; a manager approval from before 23 Dec 2026 otherwise
      const done = d.weeks.find((w) => w.user === p.email && w.weekStart === isoDate(ws) && w.status === "submitted" && w.submittedAt) || d.weeks.find((w) => w.user === p.email && w.weekStart === isoDate(ws));
      return { p, ps, per, total: per.reduce((a, b) => a + b, 0), flags, missing, done };
    });
    const finished = we <= weekStart(new Date()) || off < 0;
    const h = (ms) => (ms ? (Math.round(ms / 360000) / 10).toFixed(1) : "");
    $("main").innerHTML = '<div class="row nav-week"><a class="btn" href="#/manager/time/' + (off - 1) + '">‹ Previous</a>' + (off < 0 ? '<a class="btn" href="#/manager/time/' + (off + 1) + '">Next ›</a>' : "") + "</div>" +
      '<div class="scroll-x"><table class="tbl hrs"><thead><tr><th>Name</th>' + days.map((x) => "<th>" + x.toLocaleDateString("en-GB", { weekday: "short" }) + "</th>").join("") + "<th>Total</th></tr></thead><tbody>" +
      rows.map((r) => "<tr><td><a href=\"#/manager/person/" + encodeURIComponent(r.p.email) + "/" + off + '">' + esc(r.p.name) + "</a></td>" + r.per.map((ms) => "<td>" + h(ms) + "</td>").join("") + "<td><b>" + h(r.total) + "</b></td></tr>").join("") +
      "</tbody></table></div>" +
      '<div class="section-h">' + (finished ? "Submitted to accounts" : "This week is still running") + "</div>" +
      rows.filter((r) => r.total || r.done).map((r) => '<div class="req"><div><b>' + esc(r.p.name) + '</b><div class="small">' + fmtHours(r.total) + (r.flags ? ' · <span class="flag">' + r.flags + " flagged</span>" : "") + (r.missing ? ' · <span class="flag">' + r.missing + " missing check-out</span>" : "") + "</div>" +
        (r.done ? '<div class="small">' + (r.done.status === "submitted" ? "Submitted by them " + esc(fmtDate(r.done.submittedAt)) + (r.done.version > 1 ? " (version " + r.done.version + ")" : "") + " · " + fmtHours(r.done.totalMs) + " paid" + (r.done.note ? " · Note: " + esc(r.done.note) : "") : "Approved by " + esc(r.done.decidedBy) + " · " + esc(fmtDate(r.done.decidedAt))) + "</div>" : "") + "</div>" +
        '<div class="req-r">' + (r.done ? '<span class="pill approved">' + (r.done.status === "submitted" ? "Submitted" : "Approved") + "</span>" : finished ? '<span class="pill pending">Not submitted</span>' : '<span class="pill">Open</span>') + "</div></div>").join("");
    // no Approve here since 23 Dec 2026 : each person completes and submits their own week from Timesheet, and it
    // goes straight to accounts. Weeks approved before then still show as Approved.
  }

  // One person: today, the week's check-ins, holidays, cards.
  async function viewPerson(email, off) {
    const d = await load(), p = d.team.find((x) => x.email === email); if (!p) { location.hash = "#/manager"; return; }
    const ws = weekStart(new Date()); ws.setDate(ws.getDate() + off * 7); const we = new Date(ws); we.setDate(we.getDate() + 7);
    setBar(p.name, p.role || "", true);
    const ps = IC.Time.pairs(d.time.filter((e) => e.user === email)).filter((x) => x.in && new Date(x.in.at) >= ws && new Date(x.in.at) < we);
    const cards = d.cards.filter((c) => c.user === email), leave = d.leave.filter((r) => r.user === email && (r.status === "approved" || r.status === "pending") && r.to >= isoDate(new Date()));
    $("main").innerHTML = '<div class="card">' + esc(today(d, p).state) + "</div>" +
      '<div class="row nav-week"><a class="btn" href="#/manager/person/' + encodeURIComponent(email) + "/" + (off - 1) + '">‹ Previous</a>' + (off < 0 ? '<a class="btn" href="#/manager/person/' + encodeURIComponent(email) + "/" + (off + 1) + '">Next ›</a>' : "") + "</div>" +
      '<div class="tot-line">Week of ' + esc(fmtDay(ws)) + " <b>" + fmtHours(ps.reduce((t, x) => t + x.ms, 0)) + "</b> clocked</div>" +
      (ps.length ? ps.map((x) => '<div class="ts-row"><div><b>' + esc(x.in.site || x.in.jobNumber || "") + "</b> <span class=\"small\">" + esc(x.in.jobNumber || "") + '</span><div class="small">' + esc(fmtDay(x.in.at)) + " " + fmtTime(x.in.at) + " – " + (x.out ? fmtTime(x.out.at) + (x.out.manual ? " (entered later)" : "") : sameDay(x.in.at, new Date()) ? "on site" : "no check-out") + "</div>" +
        [x.in, x.out].filter((e) => e && e.flagged).map((e) => '<div class="flag">' + (e.type === "in" ? "In" : "Out") + ": " + esc(e.locationError || awayText(e)) + (e.reason ? " · " + esc(e.reason) : "") + "</div>").join("") +
        "</div><span>" + fmtHours(x.ms) + "</span></div>").join("") : '<div class="empty small">No check-ins this week.</div>') +
      '<div class="section-h">Holidays booked</div>' + (leave.length ? leave.map((r) => '<div class="req"><div><b>' + esc(fmtDay(r.from)) + (r.to !== r.from ? " – " + esc(fmtDay(r.to)) : "") + '</b><div class="small">' + esc(r.type) + '</div></div><div class="req-r"><span class="pill ' + r.status + '">' + esc(r.status.charAt(0).toUpperCase() + r.status.slice(1)) + "</span></div></div>").join("") : '<div class="empty small">None booked.</div>') +
      '<div class="section-h">Cards</div>' + (cards.length ? cards.map((c) => IC.Cards.row(c)).join("") : '<div class="empty small">No cards on record. Ask them to add their CSCS card in the app (Home › My cards).</div>');
  }

  // ---------------------------------------------------------------- competency cards: who holds what
  async function viewCards() {
    setBar("Competency cards", "Your team", true);
    const d = await load(), name = IC.Cards.name;
    const types = ["CSCS"].concat([...new Set(d.cards.map(name))].filter((t) => t !== "CSCS").sort());
    const cell = (c) => { if (!c) return "<td></td>"; const s = IC.Cards.state(c);
      return '<td class="cc ' + s.cls + '"><a href="#/card/' + c.id + '">' + (c.expiry ? esc(parseDate(c.expiry).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "2-digit" })) : "✓") + (IC.Cards.checked(c) ? "" : "*") + "</a></td>"; };
    // Who holds… ( 4 Dec 2026: "who has IPAF on their training record?"): pick a card, see everyone holding it
    const pick = IC.LS.get("whoHolds", "IPAF"), all = [...new Set(IC.Cards.TYPES.filter((t) => t !== "Other").concat(types))];
    $("main").innerHTML = '<div class="card" id="whoHolds"><b>Who holds…</b><div class="row" style="gap:8px;margin-top:6px"><select id="whType" aria-label="Card">' +
      all.map((t) => "<option" + (t === pick ? " selected" : "") + ">" + esc(t) + "</option>").join("") + '</select><label class="small"><input type="checkbox" id="whOld"> include expired</label></div><div id="whList"></div></div>' +
      '<div class="legend"><span class="approved">In date</span><span class="pending">Expires within ' + IC.Cards.SOON_DAYS + ' days</span><span class="declined">Expired</span></div>' +
      '<div class="scroll-x"><table class="tbl cards-m"><thead><tr><th>Name</th>' + types.map((t) => "<th>" + esc(t) + "</th>").join("") + "</tr></thead><tbody>" +
      d.team.map((p) => { const mine = d.cards.filter((c) => c.user === p.email);
        return "<tr><td><a href=\"#/manager/person/" + encodeURIComponent(p.email) + '/0">' + esc(p.name) + "</a></td>" + types.map((t) => { const c = mine.filter((x) => name(x) === t).sort((a, b) => (b.expiry || "").localeCompare(a.expiry || ""))[0]; return t === "CSCS" && !c ? '<td class="cc declined">none</td>' : cell(c); }).join("") + "</tr>"; }).join("") +
      "</tbody></table></div>" +
      '<button class="btn block" id="csv">Export (CSV)</button>';
    const holders = () => {
      const t = $("whType").value, old = $("whOld").checked; IC.LS.set("whoHolds", t);
      const rows = d.team.map((p) => { const c = d.cards.filter((x) => x.user === p.email && name(x) === t).sort((a, b) => (b.expiry || "9999").localeCompare(a.expiry || "9999"))[0]; return c && { p, c, s: IC.Cards.state(c) }; })
        .filter((r) => r && (old || r.s.cls !== "declined")).sort((a, b) => a.p.name.localeCompare(b.p.name));
      $("whList").innerHTML = rows.length ? '<div class="small" style="margin:6px 0">' + rows.length + (rows.length === 1 ? " person holds " : " people hold ") + esc(t) + "</div>" +
        rows.map((r) => '<a class="tile-row" href="#/card/' + r.c.id + '"><span><b>' + esc(r.p.name) + '</b><span class="small">' + esc([r.c.category, r.c.number, r.s.label].filter(Boolean).join(" · ")) +
          '</span></span><span class="pill ' + r.s.cls + '">' + ({ approved: "In date", pending: "Expires soon", declined: "Expired" }[r.s.cls] || "Held") + "</span></a>").join("") : '<div class="small" style="margin-top:6px">Nobody in your team has ' + esc(t) + (old ? "" : " in date") + ".</div>";
    };
    $("whType").onchange = holders; $("whOld").onchange = holders; holders();
    $("csv").onclick = () => {
      const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
      const lines = [["Name", "Email", "Card", "Number", "Category", "Expiry", "Status", "Checked by"].map(q).join(",")].concat(
        d.cards.map((c) => [c.userName, c.user, name(c), c.number, c.category, c.expiry, IC.Cards.state(c).label, IC.Cards.checked(c) ? c.decidedBy : ""].map(q).join(",")));
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([lines.join("\r\n")], { type: "text/csv" })); a.download = "Competency cards " + isoDate(new Date()) + ".csv"; a.click();
    };
  }

  // ---------------------------------------------------------------- daily vehicle checks (22 Nov)
  // Regular drivers = anyone in the team with a vehicle check in the last 14 days. On a working day, a regular driver
  // who isn't off and has no check today is "not done"; any "No" answer or "not safe to drive" today is a defect.
  async function vehicleToday(d) {
    d = d || (await load());
    const now = new Date(), iso = isoDate(now), since = new Date(now); since.setDate(since.getDate() - 14);
    const team = new Set(d.team.map((p) => p.email));
    const checks = (await Data.list("forms", "team")).filter((c) => c.templateId === "vehicle" && c.status !== "draft" && c.values && team.has(c.user));
    const day = (c) => IC.plantCheckDay(c);
    const today = checks.filter((c) => sameDay(day(c), now));
    const bad = (c) => c.values.safe === "No" || (c.flags || []).length > 0;
    const drivers = [...new Set(checks.filter((c) => day(c) >= since).map((c) => c.user))];
    const missing = !IC.isWorkingDay(now) ? [] : drivers.filter((u) => !today.some((c) => c.user === u) && !onLeave(d.leave, u, iso) && !planned(u).off).map((u) => d.team.find((p) => p.email === u)).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name)); // alphabetical, the same every time
    return { today, defects: today.filter(bad), missing, checks, bad };
  }
  async function viewVehicles() {
    setBar("Vehicle checks", "This week", true);
    const v = await vehicleToday(), mon = weekStart(new Date()), days = Array.from({ length: 7 }, (_, i) => { const x = new Date(mon); x.setDate(x.getDate() + i); return x; });
    const regKey = (c) => String(c.values.reg || "").replace(/\s+/g, "").toUpperCase();
    const groups = {};
    v.checks.filter((c) => IC.plantCheckDay(c) >= mon).forEach((c) => { (groups[regKey(c)] = groups[regKey(c)] || []).push(c); });
    const rows = Object.keys(groups).sort().map((k) => {
      const list = groups[k], last = list.slice().sort((a, b) => (b.submittedAt || "").localeCompare(a.submittedAt || ""))[0];
      const st = (dd) => { const dc = list.filter((c) => sameDay(IC.plantCheckDay(c), dd)); return !dc.length ? "" : dc.some(v.bad) ? "bad" : "ok"; };
      return '<a class="tile-row" href="#/form/' + esc(last.id) + '"><span><b>' + esc(String(last.values.reg || k).toUpperCase()) + '</b><span class="small">' + esc((last.values.operator || last.userName || "") + (last.values.mileage ? " · " + last.values.mileage + " miles" : "")) + "</span>" +
        '<span class="small">' + days.map((dd) => '<span class="pd ' + st(dd) + '">' + dd.toLocaleDateString("en-GB", { weekday: "narrow" }) + "</span>").join("") + "</span>" +
        list.filter(v.bad).map((c) => '<span class="flag">' + esc(fmtDay(IC.plantCheckDay(c)) + ": " + (c.values.safe === "No" ? "not safe to drive · " : "") + (c.flags || []).filter((f) => !/^Safe to drive/.test(f.text)).map((f) => f.text).join("; ")) + "</span>").join("") + "</span>›</a>";
    });
    $("main").innerHTML = '<div class="stats"><div><b>' + v.today.length + '</b><span>checked today</span></div><div><b>' + v.missing.length + '</b><span>not done yet</span></div><div><b>' + v.defects.length + "</b><span>with a defect today</span></div></div>" +
      (v.missing.length ? '<div class="section-h">Not done today</div>' + v.missing.map((p) => '<a class="tile-row" href="#/manager/person/' + encodeURIComponent(p.email) + '/0"><span><b>' + esc(p.name) + '</b><span class="small">Drives a company vehicle; no check yet today</span></span>›</a>').join("") : "") +
      '<div class="section-h">Vehicles this week</div>' + (rows.length ? rows.join("") : '<div class="empty small">No vehicle checks this week.</div>');
  }

  // ---------------------------------------------------------------- workshop equipment checks
  // Every overhead crane and forklift checked this week, one row each (type + the number or bay typed on the check), a
  // dot per day (green fine, red a "No" or not safe, grey no check) and the defects listed underneath.
  async function equipmentWeek() {
    const mon = weekStart(new Date()), days = Array.from({ length: 7 }, (_, i) => { const x = new Date(mon); x.setDate(x.getDate() + i); return x; });
    const checks = (await Data.list("forms", "team")).filter((c) => c.templateId === "wscheck" && c.status !== "draft" && c.values && IC.plantCheckDay(c) >= mon);
    const key = (c) => (c.values.equipType || "") + "|" + String(c.values.equipRef || "").trim().toLowerCase();
    const groups = {};
    checks.forEach((c) => { (groups[key(c)] = groups[key(c)] || []).push(c); });
    const bad = (c) => c.values.safe === "No" || (c.flags || []).length > 0;
    const rows = Object.values(groups).map((list) => {
      const last = list.slice().sort((a, b) => (b.submittedAt || "").localeCompare(a.submittedAt || ""))[0];
      const dayState = (d) => { const dc = list.filter((c) => sameDay(IC.plantCheckDay(c), d)); return !dc.length ? "" : dc.some(bad) ? "bad" : "ok"; };
      return { label: last.values.equipType + (last.values.equipRef ? " · " + last.values.equipRef : ""), list, last, days: days.map(dayState), today: dayState(new Date()), defects: list.filter(bad) };
    }).sort((a, b) => a.label.localeCompare(b.label));
    return { days, rows, defects: rows.reduce((n, r) => n + r.defects.length, 0), missing: rows.filter((r) => !r.today).length };
  }
  async function viewEquipment() {
    setBar("Workshop equipment", "Checks this week", true);
    const w = await equipmentWeek();
    $("main").innerHTML = '<div class="stats"><div><b>' + w.rows.length + '</b><span>cranes and forklifts</span></div><div><b>' + w.missing + '</b><span>not checked today</span></div><div><b>' + w.defects + "</b><span>with a defect this week</span></div></div>" +
      (w.rows.length ? w.rows.map((r) => '<a class="tile-row" href="#/form/' + esc(r.last.id) + '"><span><b>' + esc(r.label) + '</b><span class="small">' +
        w.days.map((d, i) => '<span class="pd ' + r.days[i] + '">' + d.toLocaleDateString("en-GB", { weekday: "narrow" }) + "</span>").join("") + "</span>" +
        r.defects.map((c) => '<span class="flag">' + esc(fmtDay(IC.plantCheckDay(c)) + ": " + (c.values.safe === "No" ? "not safe to use · " : "") + (c.flags || []).filter((f) => !/^Safe to use/.test(f.text)).map((f) => f.text).join("; ")) + "</span>").join("") + "</span>" +
        (r.today === "bad" ? '<span class="pill declined">Defect</span>' : r.today === "ok" ? '<span class="pill ok">Checked</span>' : '<span class="pill">Not checked today</span>') + "›</a>").join("")
      : '<div class="empty small">No equipment checks recorded this week.</div>') +
      '<a class="btn primary block" href="#/form-new/wscheck">Record a check</a>';
  }

  // for Home's to-do list: who's late in (empty before the check-in time or on a non-working day)
  // ---------------------------------------------------------------- PPE requests (22 Nov)
  // Requests from the manager's team: waiting (submitted) first, then ordered and still to hand out. Mark one Ordered
  // (optional note, e.g. when it's due), Issued, or Declined with a reason the person sees.
  async function ppeAll() {
    const ts = await Data.teamSet(), me = (Data.profile || {}).email;
    return (await Data.list("forms", "team")).filter((f) => f.templateId === "ppe" && f.status !== "draft" && f.values && f.user !== me && ts.has(f.user))
      .sort((a, b) => (b.submittedAt || "").localeCompare(a.submittedAt || ""));
  }
  const ppeItems = (f) => (f.values.items || []).filter((r) => r.item).map((r) => (r.qty && Number(r.qty) > 1 ? r.qty + " × " : "") + r.item + (r.size ? " (" + r.size + ")" : "")).join(", ");
  async function viewPpe() {
    setBar("PPE requests", "Your team", true);
    const all = await ppeAll(), since = new Date(); since.setDate(since.getDate() - 30);
    const waiting = all.filter((f) => f.status === "submitted"), ordered = all.filter((f) => f.status === "ordered");
    const done = all.filter((f) => (f.status === "issued" || f.status === "declined") && new Date(f.decidedAt || 0) >= since);
    const row = (f, btns) => '<div class="req"><div><b>' + esc(f.userName || f.user) + '</b><div class="small">' + esc(fmtDay(f.submittedAt) + " · " + (f.values.reason || "")) + "</div>" +
      "<div>" + esc(ppeItems(f) || "No items listed") + "</div>" + (f.values.details ? '<div class="small">“' + esc(f.values.details) + "”</div>" : "") +
      (f.values.safeNow === "No" ? '<div class="flag">Says they haven\'t got what they need to work safely today</div>' : "") +
      (f.status !== "submitted" ? '<div class="small">' + esc(IC.ppeState(f)[0] + " by " + (f.decidedBy || "") + " · " + fmtDay(f.decidedAt)) + (f.decisionNote ? " · " + esc(f.decisionNote) : "") + "</div>" : "") +
      '<a class="link small" href="#/form/' + esc(f.id) + '">Open request</a></div><div class="req-r">' + btns + "</div></div>";
    $("main").innerHTML = '<div class="stats"><div><b>' + waiting.length + '</b><span>waiting</span></div><div><b>' + ordered.length + '</b><span>ordered, to hand out</span></div><div><b>' + done.length + "</b><span>dealt with (30 days)</span></div></div>" +
      '<div class="section-h">Waiting for you</div>' + (waiting.length ? waiting.map((f) => row(f, '<button class="btn sm go" data-st="issued" data-id="' + f.id + '">Issued</button><button class="btn sm" data-st="ordered" data-id="' + f.id + '">Ordered</button><button class="btn sm" data-st="declined" data-id="' + f.id + '">Decline</button>')).join("") : '<div class="empty small">Nothing waiting.</div>') +
      (ordered.length ? '<div class="section-h">Ordered, to hand out</div>' + ordered.map((f) => row(f, '<button class="btn sm go" data-st="issued" data-id="' + f.id + '">Issued</button>')).join("") : "") +
      (done.length ? '<div class="section-h">Dealt with in the last 30 days</div>' + done.map((f) => row(f, '<span class="pill ' + IC.ppeState(f)[1] + '">' + esc(IC.ppeState(f)[0]) + "</span>")).join("") : "");
    document.querySelectorAll("[data-st]").forEach((b) => (b.onclick = async () => {
      const st = b.dataset.st, id = b.dataset.id;
      if (st === "issued") { await Data.decide("forms", id, "issued"); toast("Marked as issued"); return IC.refreshView(); }
      const sh = IC.sheet(st === "declined" ? '<h3>Decline request</h3><label class="fl">Reason (shown to them)<textarea id="why" rows="2"></textarea></label><button class="btn primary block" id="go">Decline</button><button class="btn block" id="x">Cancel</button>'
        : '<h3>Mark as ordered</h3><label class="fl">Note for them (optional, e.g. when it\'s due)<textarea id="why" rows="2"></textarea></label><button class="btn primary block" id="go">Ordered</button><button class="btn block" id="x">Cancel</button>');
      $("x").onclick = sh.close;
      $("go").onclick = async () => { const why = $("why").value.trim(); if (st === "declined" && !why) { toast("Give a reason"); return; }
        await Data.decide("forms", id, st, why); sh.close(); toast(st === "declined" ? "Declined" : "Marked as ordered"); IC.refreshView(); };
    }));
  }

  IC.Manager = {
    async ppePending() { return (await ppeAll()).filter((f) => f.status === "submitted"); },
    async lateCheckIns() { const r = roll(await load()); const list = r.late ? r.missing : []; list.by = hhmm(r.by); return list; },
    // for Home's to-do list, beside the check-in alert: vehicles with a defect today, and (after the check-in time) checks not done
    async vehicleAlerts() { const d = await load(), r = roll(d), v = await vehicleToday(d); return { defects: v.defects, missing: r.late ? v.missing : [] }; }
  };

  // Plant checks across the jobs (20 Nov: managers oversee these and can complete them): every machine on hire to
  // a live job, this week's daily checks (green OK, red defect, grey none), today's state first. Tap a machine for its
  // weekly sheet, where a manager can also do the check.
  async function viewPlant() {
    IC.setBar("Plant checks", "This week", true);
    const mon = (() => { const x = new Date(); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; })();
    const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(mon); d.setDate(d.getDate() + i); return d; });
    const checks = (await Data.list("forms", "team")).filter((c) => c.templateId === "plant" && c.status !== "draft" && c.values);
    const jobs = IC.viewableJobs().filter((j) => (j.plant || []).length);
    let missingToday = 0, defects = 0;
    const rows = jobs.map((j) => '<div class="section-h">' + esc(j.jobNumber + " · " + (j.site || "")) + "</div>" + j.plant.map((p) => {
      const mine = checks.filter((c) => c.jobFolder === j.folder && c.values.plantKey === p.id);
      const dayState = (d) => { const dc = mine.filter((c) => IC.sameDay(IC.plantCheckDay(c), d)); return !dc.length ? "" : dc.some((c) => c.values.safe === "No" || (c.flags || []).length) ? "bad" : "ok"; };
      const today = dayState(new Date()); if (!today) missingToday++; if (today === "bad") defects++;
      return '<a class="tile-row" href="#/plant/' + encodeURIComponent(j.folder) + "/" + encodeURIComponent(p.id) + '"><span><b>' + esc(p.model || p.description || "Plant") + '</b><span class="small">' + esc([p.type, p.ref].filter(Boolean).join(" · ")) + '</span><span class="pdots">' +
        days.map((d) => '<span class="pd ' + dayState(d) + '">' + d.toLocaleDateString("en-GB", { weekday: "narrow" }) + "</span>").join("") + "</span></span>" +
        (today === "bad" ? '<span class="pill declined">Defect</span>' : today === "ok" ? '<span class="pill ok">Checked</span>' : '<span class="pill">Not checked today</span>') + "</a>";
    }).join("")).join("");
    $("main").innerHTML = '<div class="stats"><div><b>' + jobs.reduce((t, j) => t + j.plant.length, 0) + '</b><span>machines</span></div><div><b>' + missingToday + '</b><span>not checked today</span></div><div><b>' + defects + "</b><span>defects today</span></div></div>" +
      (rows || '<div class="empty small">No plant on hire to live jobs.</div>');
  }

  // ---------------------------------------------------------------- timesheets for payroll ( 23 Dec 2026)
  // Accounts and directors: every submitted week (Q07.2), a week at a time, newest submission first, with each PDF and
  // a CSV of the week (person, job, paid hours) for payroll. Only people with "timesheets-all" see this; the database
  // gives everyone else their own and their team's only.
  async function viewPayroll(off) {
    if (!IC.can("timesheets-all")) { location.hash = "#/manager"; return; }
    const ws = weekStart(new Date()); ws.setDate(ws.getDate() + off * 7); const we = new Date(ws); we.setDate(we.getDate() + 6);
    const wsIso = isoDate(ws), wEnd = new Date(ws); wEnd.setDate(wEnd.getDate() + 7);
    setBar("Timesheets for payroll", "Week of " + fmtDay(ws), true);
    const all = (await Data.list("timesheets", "team")).filter((t) => t.weekStart === wsIso && t.status === "submitted").sort((a, b) => (a.userName || "").localeCompare(b.userName || ""));
    // anyone with time this week who hasn't tapped Complete ( 23 Dec 2026): their clocked hours, "Not submitted" in
    // the notes, so the Monday-morning download has everyone. A check-in with no check-out counts nothing and is noted.
    const done = new Set(all.map((t) => t.user)), byUser = {};
    for (const e of await Data.list("time", "team")) if (e.user && !done.has(e.user)) (byUser[e.user] = byUser[e.user] || []).push(e);
    const notSub = Object.keys(byUser).map((email) => {
      const list = byUser[email].sort((a, b) => a.at.localeCompare(b.at)), ps = IC.Time.pairs(list).filter((x) => x.in && new Date(x.in.at) >= ws && new Date(x.in.at) < wEnd);
      if (!ps.length) return null;
      const missing = ps.filter((x) => !x.out).length, closed = ps.filter((x) => x.out), jobs = {};
      let clocked = 0, paid = 0;
      for (let i = 0; i < 7; i++) {
        const day = new Date(ws); day.setDate(day.getDate() + i);
        const dp = closed.filter((x) => sameDay(x.in.at, day)), ms = dp.reduce((t, x) => t + x.ms, 0), pm = IC.paidMs(ms);
        clocked += ms; paid += pm;
        dp.forEach((x) => { const k = x.in.jobNumber || ""; jobs[k] = jobs[k] || { jobNumber: k, site: x.in.site || "", ms: 0 }; jobs[k].ms += ms ? x.ms * pm / ms : 0; });
      }
      const name = (list.find((e) => e.userName) || {}).userName || email;
      return { user: email, userName: name, totalMs: paid, clockedMs: clocked, jobs: Object.values(jobs), missing,
        note: "Not submitted" + (missing ? "; " + missing + " check-in" + (missing > 1 ? "s" : "") + " with no check-out (not counted)" : "") };
    }).filter(Boolean).sort((a, b) => a.userName.localeCompare(b.userName));
    const total = all.concat(notSub).reduce((t, x) => t + (x.totalMs || 0), 0);
    $("main").innerHTML = '<div class="row nav-week"><a class="btn" href="#/manager/timesheets/' + (off - 1) + '">‹ Previous</a>' + (off < 0 ? '<a class="btn" href="#/manager/timesheets/' + (off + 1) + '">Next ›</a>' : "") + "</div>" +
      '<div class="tot-line">' + all.length + " submitted · " + notSub.length + " not submitted · <b>" + fmtHours(total) + "</b> paid</div>" +
      '<div class="small">' + esc(fmtDay(ws) + " to " + fmtDay(we)) + ". Each person submits their own week when it's finished. Anyone who hasn't is listed with their hours as clocked.</div>" +
      '<div class="section-h">Submitted</div>' +
      (all.length ? all.map((t) => '<div class="req"><div><b>' + esc(t.userName || t.user) + '</b><div class="small">' + fmtHours(t.totalMs) + " paid · " + fmtHours(t.clockedMs || t.totalMs) + " clocked · submitted " + esc(fmtDate(t.submittedAt) + " " + fmtTime(t.submittedAt)) + (t.version > 1 ? " · version " + t.version : "") + "</div>" +
          '<div class="small">' + esc((t.jobs || []).map((j) => (j.jobNumber || "No job") + " " + fmtHours(j.ms)).join(" · ")) + "</div>" + (t.note ? '<div class="small"><b>Note:</b> ' + esc(t.note) + "</div>" : "") + "</div>" +
          '<div class="req-r">' + (t.pdf ? '<button class="btn sm" data-pdf="' + esc(t.id) + '">PDF</button>' : "") + "</div></div>").join("")
        : '<div class="empty small">Nobody has submitted this week yet.</div>') +
      (notSub.length ? '<div class="section-h">Not submitted (hours as clocked)</div>' + notSub.map((t) => '<div class="req"><div><b>' + esc(t.userName) + '</b><div class="small">' + fmtHours(t.totalMs) + " paid · " + fmtHours(t.clockedMs) + " clocked</div>" +
          '<div class="small">' + esc(t.jobs.map((j) => (j.jobNumber || "No job") + " " + fmtHours(j.ms)).join(" · ")) + "</div>" + '<div class="small flag">' + esc(t.note) + "</div></div>" +
          '<div class="req-r"><span class="pill pending">Not submitted</span></div></div>').join("") : "") +
      (all.length || notSub.length ? '<button class="btn block" id="payCsv">Download the week as CSV</button>' : "");
    document.querySelectorAll("[data-pdf]").forEach((b) => (b.onclick = async () => {
      const t = all.find((x) => x.id === b.dataset.pdf), u = t && (await Data.blobUrl(t.pdf));
      if (u) window.open(u, "_blank"); else toast("Couldn't open the PDF: try again with signal");
    }));
    if ($("payCsv")) $("payCsv").onclick = () => {
      const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"', h = (ms) => (Math.round(ms / 36000) / 100).toFixed(2);
      const lines = [["Name", "Email", "Week starting", "Job", "Site", "Paid hours", "Week paid hours", "Week clocked hours", "Submitted", "Version", "Notes"].map(q).join(",")];
      all.concat(notSub).forEach((t) => (t.jobs && t.jobs.length ? t.jobs : [{ jobNumber: "", site: "", ms: t.totalMs }]).forEach((j) =>
        lines.push([t.userName, t.user, wsIso, j.jobNumber, j.site, h(j.ms), h(t.totalMs), h(t.clockedMs || t.totalMs), t.submittedAt || "", t.version || "", t.note || ""].map(q).join(","))));
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv" }));
      a.download = "Timesheets w-c " + wsIso + ".csv"; document.body.appendChild(a); a.click(); a.remove();
    };
  }

  route("manager", async (args) => {
    if (!Data.profile || !Data.profile.isManager) { location.hash = "#/"; return; }
    if (args[0] === "live") return viewLive();
    if (args[0] === "time") return viewTime(Number(args[1] || 0));
    if (args[0] === "timesheets") return viewPayroll(Number(args[1] || -1));
    if (args[0] === "cards") return viewCards();
    if (args[0] === "plant") return viewPlant();
    if (args[0] === "equipment") return viewEquipment();
    if (args[0] === "vehicles") return viewVehicles();
    if (args[0] === "ppe") return viewPpe();
    if (args[0] === "person" && args[1]) return viewPerson(decodeURIComponent(args[1]), Number(args[2] || 0));
    return dashboard();
  });
})();
