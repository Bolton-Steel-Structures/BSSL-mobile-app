/* iCONSTRUCTE Site: home screen, jobs and drawings, navigation and start-up.
 * Drawings: reads site-manifest.json and the issued files from the "Site Drawings" SharePoint library (filled by
 * iCONSTRUCTE's Site Issue button). Shows only live jobs where the operative is on the site team. Offline copies are
 * kept on the phone and deleted automatically when a file is superseded or withdrawn.
 */
(function () {
  "use strict";
  const { CFG, DEMO, LS, SAMPLES, can, roleOf, $, esc, fmtDate, fmtDay, Store, Src, Data, S, myJobs, myWeek, jobByFolder, status, setBar, sheet, toast } = IC;
  const fileKey = (f) => f.path + "|" + f.issued;
  const D = { viewed: LS.get("viewed", {}), offlineJobs: LS.get("offlineJobs", []), saved: new Set(), loading: false };

  const ICON = {
    hr: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 16.5c.8-1.8 2-2.5 3.5-2.5s2.7.7 3.5 2.5"/><path d="M14 10h4M14 13h3"/></svg>',
    ppe: '<svg viewBox="0 0 24 24"><path d="M3 18h18"/><path d="M5 18v-2a7 7 0 0 1 14 0v2"/><path d="M10 9V6h4v3"/></svg>',
    file: '<svg viewBox="0 0 24 24"><path d="M6 2h8l5 5v15H6z"/><path d="M14 2v5h5M9 13h7M9 17h7"/></svg>',
    hs: '<svg viewBox="0 0 24 24"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5z"/><path d="m9 12 2 2 4-4"/></svg>',
    check: '<svg viewBox="0 0 24 24"><rect x="4" y="3" width="16" height="18" rx="2"/><path d="m8 12 3 3 5-6"/></svg>',
    home: '<svg viewBox="0 0 24 24"><path d="M3 11 12 3l9 8M5 9.5V21h5v-6h4v6h5V9.5"/></svg>',
    jobs: '<svg viewBox="0 0 24 24"><path d="M3 7h18v13H3z"/><path d="M8 7V4h8v3M3 12h18"/></svg>',
    forms: '<svg viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 3v3h6V3M8.5 11h7M8.5 15h7"/></svg>',
    leave: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="m9 15 2 2 4-4"/></svg>',
    money: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9v.01M18 15v.01"/></svg>',
    clock: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    card: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.6-1.5 1.7-2.2 3-2.2s2.4.7 3 2.2M14 10h4M14 13h3"/></svg>',
    crane: '<svg viewBox="0 0 24 24"><path d="M6 21h6M9 21V3L3 9h18M9 3l10 6M17 9v4a2 2 0 1 1-2 2"/></svg>',
    team: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3 20c.8-3.4 3.2-5.2 6-5.2s5.2 1.8 6 5.2"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.6c2.4.2 4.2 1.8 5 5"/></svg>'
  };
  IC.ICON = ICON;
  // crane symbol for a job on a day: a pill on job cards, a symbol beside the job in My week and This week
  const today = () => IC.isoDate(new Date());
  const cranePill = (j, iso) => (IC.cranesOn(j, iso || today()).length ? '<span class="pill crane">' + ICON.crane + "Crane on site</span>" : "");
  const craneMark = (j, iso) => (IC.cranesOn(j, iso).length ? ' <span class="crane-ic" title="Crane on site">' + ICON.crane + "</span>" : "");
  IC.craneMark = craneMark;

  // ---------------------------------------------------------------- drawings data
  const isNew = (f) => (Date.now() - new Date(f.issued).getTime()) < CFG.newDays * 864e5 && D.viewed[f.path] !== f.issued;

  async function refresh() {
    if (D.loading || !S.user) return;
    D.loading = true; $("btnRefresh").classList.add("spin");
    try {
      const m = await Src.manifest();
      S.manifest = m; LS.set("manifest", m); LS.set("fetchedAt", new Date().toISOString());
      await syncOffline();
      status(null);
    } catch (e) {
      console.warn(e);
      const at = LS.get("fetchedAt", null);
      status(navigator.onLine === false || !e.status
        ? "No signal. Showing drawings as last checked" + (at ? " on " + fmtDate(at) + " " + new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "") + ". Forms and check-ins are kept on the phone and sent when you have signal."
        : "Couldn't check for updates (" + (e.status || "error") + "). Showing the last copy.");
    } finally {
      await Data.pull(); await Data.flush();
      D.loading = false; $("btnRefresh").classList.remove("spin");
      // only redraw list screens, never a form someone is filling in
      if (["", "jobs", "job"].includes(location.hash.replace(/^#\/?/, "").split("/")[0])) route();
    }
  }

  async function syncOffline() {
    const jobs = IC.viewableJobs(), wanted = new Map();
    jobs.forEach((j) => (j.files || []).forEach((f) => wanted.set(fileKey(f), { f, j })));
    for (const k of await Store.keys()) if (!wanted.has(k)) await Store.del(k);
    D.offlineJobs = D.offlineJobs.filter((folder) => jobs.some((j) => j.folder === folder)); LS.set("offlineJobs", D.offlineJobs);
    const have = new Set(await Store.keys());
    for (const [k, v] of wanted) {
      if (!D.offlineJobs.includes(v.j.folder)) continue;
      // : a saved copy whose size doesn't match the issued file is replaced, never shown
      if (have.has(k) && v.f.size) { const cur = await Store.get(k); if (cur && cur.blob && cur.blob.size !== v.f.size) { await Store.del(k); have.delete(k); } }
      if (!have.has(k)) {
        try {
          const blob = await Src.blob(v.f.path);
          if (v.f.size && blob.size !== v.f.size) throw new Error("incomplete download (" + blob.size + " of " + v.f.size + " bytes)");
          await Store.put({ key: k, path: v.f.path, issued: v.f.issued, blob, savedAt: Date.now() });
        } catch (e) { console.warn("offline save failed", v.f.path, e); }
      }
    }
    D.saved = new Set(await Store.keys());
  }

  // ---------------------------------------------------------------- home
  async function viewHome() {
    const p = Data.profile || {}, h = new Date().getHours();
    if (!roleOf(p)) {
      setBar("iCONSTRUCTE Site", "", false);
      $("main").innerHTML = '<div class="empty"><b>Your role isn\u2019t set up in the app yet</b><br>Your account says \u201c' + esc(p.role || "no role") + '\u201d. Ask the office to set your role, then sign in again.</div>';
      return;
    }
    // Home (23 Nov): everyone has the app now, so one Home for all: a shared top (greeting and today, Needs you,
    // notices, Me) and a role-specific "My work" below. Directors switch Site | Workshop inside My work.
    setBar("Bolton Steel Structures", "", false);
    if (IC.HR && !LS.get("welcomed:" + p.email, false) && !can("screens")) { location.replace("#/welcome"); return; }
    const first = String(p.name || S.user.name).split(" ")[0];
    const phone = IC.onPhone();
    // Home never repeats the menu ( 15 Dec 2026: too many tiles): a screen already on the bottom bar (or, on a computer,
    // the side bar) gets no tile, so Home is left with the things that aren't one tap away already
    const shownInNav = navShown(), inNav = (href) => shownInNav.includes(href.replace(/^#\//, ""));
    const tile = (f, href, icon, title, sub) => (can(f) && IC.phoneOk(f) && !inNav(href) ? '<a class="tile" href="' + href + '">' + icon + "<b>" + title + "</b><span>" + sub + "</span></a>" : "");
    const hrc = await IC.HR.homeCounts(); // documents to sign; new starters ready (HR admins)
    // my latest PPE request, for the tile (22 Nov)
    const vehDone = (await Data.list("forms")).some((f) => f.templateId === "vehicle" && f.status !== "draft" && f.user === p.email && f.values && IC.sameDay(IC.plantCheckDay(f), new Date()));
    const anyForm = IC.Forms.templates.some((t) => t.id !== "rams" && !t.retired && !t.internal && can("form:" + t.id) && IC.phoneOk("form:" + t.id));
    const both = can("workshop") && can("drawings"), side = both ? LS.get("homeSide", "site") : "site";
    const wsStaff = can("workshop") && !can("drawings"), siteStaff = can("drawings");
    const wire = () => document.querySelectorAll("[data-side]").forEach((b) => (b.onclick = () => { LS.set("homeSide", b.dataset.side); viewHome(); }));

    // today, in one line
    const todayIso = IC.isoDate(new Date());
    const onLeave = can("leave") && (await Data.list("leave")).find((r) => r.status === "approved" && r.from <= todayIso && (r.to || r.from) >= todayIso);
    const alloc = siteStaff && can("time") ? myWeek().find((a) => a.date === todayIso) : null;
    const allocJob = alloc && !alloc.off ? jobByFolder(alloc.folder) : null;
    const todayLine = onLeave ? "On holiday today. Enjoy it."
      : !IC.isWorkingDay(new Date()) ? (IC.isBankHoliday(todayIso) ? "Bank holiday." : "Weekend.")
      : alloc ? (alloc.off ? "Off today on the planner." : "Today: " + (alloc.jobNumber || "") + (alloc.site ? " · " + alloc.site : "") + (allocJob && allocJob.startTime ? " · start " + allocJob.startTime : ""))
      : wsStaff ? (can("ws-hours") ? "In the workshop today." : "Workshop") : siteStaff ? (can("time") ? "Not on the planner today." : "") : can("deliver") ? "On the van." : "In the office today.";
    const leaveLeft = can("leave") ? (await IC.Leave.summary()).left : null;

    const hello = '<div class="hello"><div class="hello-h">' + (h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening") + ", " + esc(first) + '</div><div class="hello-d">' + esc(new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })) + "</div>" +
      (todayLine ? '<div class="hello-t">' + esc(todayLine) + "</div>" : "") + (can("time") && !onLeave ? '<div id="timeCard"></div>' : "") + "</div>";

    // My hub ( 15 Dec 2026): hours, holidays, expenses, HR documents, cards and PPE behind one tile, so Home stays short
    const hubBits = [hrc.sign ? hrc.sign + " to sign" : "", leaveLeft != null ? leaveLeft + " day" + (leaveLeft === 1 ? "" : "s") + " holiday left" : ""].filter(Boolean);
    const me = '<div class="section-h">Me</div><div class="tiles">' +
      (inNav("#/me") ? "" : '<a class="tile" href="#/me">' + ICON.hr + "<b>My hub</b><span>" + esc(hubBits.length ? hubBits.join(" · ") : "Hours, holidays, expenses, HR") + "</span></a>") +
      (can("manager") ? "" : tile("form:vehicle", "#/form-new/vehicle", '<img class="tile-photo" src="icons/bss-van-thumb.jpg" alt="">', "Vehicle check", vehDone ? "Done today" : "Before driving")) +
      // phones have no My work section, so POWRA (Safety) sits with the rest ( 9 Dec)
      (phone && can("form:powra") && !inNav("#/forms") ? '<a class="tile" href="#/forms">' + ICON.hs + "<b>Safety</b><span>POWRA</span></a>" : "") + "</div>";

    // My work: by role
    const dOpen = IC.Deliveries.openCount();
    const mgmt = tile("manager", "#/manager", ICON.team, "Manager tools", "Approvals, team, who's on site") +
      // the driver's day (25 Nov): today's drops in order, load, route in Maps
      (can("deliver") || can("deliver-all") ? '<a class="tile" href="#/run">' + ICON.jobs + "<b>Today's run</b><span>" + esc(IC.Deliveries.tile()) + "</span></a>" : "") +
      (can("deliver-all") ? '<a class="tile" href="#/deliveries">' + ICON.forms + "<b>Deliveries</b><span>" + (dOpen ? dOpen + " to deliver" : "Our van, every driver") + "</span></a>" : "") +
      (IC.computer() ? tile("hr-admin", "#/hr", ICON.hr, "HR", hrc.ready ? hrc.ready + " new starter" + (hrc.ready > 1 ? "s" : "") + " ready" : "People, documents, starters") : "") +
      (IC.computer() ? tile("app-admin", "#/admin", ICON.check, "App admin", "Roles, people, permissions") : ""); // computer screens only (23 Nov)
    const siteWork = tile("drawings", "#/jobs", ICON.jobs, can("all-jobs") ? "Projects" : "Drawings", can("all-jobs") ? "Live projects and packages" : "My jobs") +
      (anyForm && !inNav("#/forms") ? '<a class="tile" href="#/forms">'  + ICON.hs + "<b>" + (can("form:powra") || can("form:toolbox") ? "Safety" : can("form:wscheck") ? "Checks" : "NCR") + "</b><span>" + (!can("form:powra") && !can("form:toolbox") ? (can("form:wscheck") ? "Crane and forklift checks, NCR" : "Report a non-conformance") : can("form:toolbox") ? (can("rams") ? "RAMS, toolbox talks, checks" : "Toolbox talks, checks") : "POWRA, near miss, report a problem") + "</span></a>" : "") +
      tile("qa", "#/qa", ICON.check, "QA", "Quality records by job") +
      tile("week", "#/week", ICON.jobs, "This week", can("team-week") ? "Me and the team" : can("crew") ? "My sites and who's with me" : "Where I'm working");
    const eqHub = can("equip-review") || can("equip-check"), checksHref = eqHub ? "#/equip" : IC.Wire.canView() ? "#/wire" : can("form:wscheck") ? "#/form-new/wscheck" : "";
    const checksTile = checksHref && !phone ? '<a class="tile" href="' + checksHref + '">' + ICON.check + "<b>Checks and equipment</b><span>" + (eqHub ? "Crane, forklift, inspections" + (IC.Wire.canView() ? ", wire" : "") : IC.Wire.canView() ? "Welding wire" : "Overhead crane, forklift") + "</span></a>" : "";
    const wsWork = tile("workshop", "#/workshop", ICON.jobs, "Workshop", "Fabrication status by job") +
      tile("ws-hours-team", "#/hours-team", ICON.clock, "Workshop hours", "Team hours, payroll sheet") +
      tile("board", "#/board", ICON.team, "Wall board", "Open on a TV screen") +
      // one tile for the whole checks area ( 15 Dec 2026): pre-use checks, inspections and certificates, welding wire, welding sets
      checksTile +
      (wsStaff ? tile("cards", "#/cards", ICON.card, "Weld certificates", "Qualifications, WPS") : "") +
      (wsStaff && anyForm && !inNav("#/forms") ? '<a class="tile" href="#/forms">' + ICON.hs + "<b>NCR</b><span>Report a non-conformance</span></a>" : "");
    const area = both ? "" : siteStaff ? "Site" : wsStaff ? "Workshop" : can("deliver") && !can("manager") ? "Deliveries" : "Office";
    const workTiles = both ? (side === "workshop" ? mgmt + wsWork : mgmt + siteWork) : siteStaff ? mgmt + siteWork : wsStaff ? mgmt + wsWork : mgmt;
    const work = phone ? '<div class="small muted phone-note">Everything else is on the tablet.</div>' : ((workTiles || both ? '<div class="section-h">My work' + (area ? ": " + area.toLowerCase() : "") + "</div>" : "") +
      (both ? '<div class="seg home-side"><button type="button" data-side="site" class="' + (side === "site" ? "on" : "") + '">Site</button><button type="button" data-side="workshop" class="' + (side === "workshop" ? "on" : "") + '">Workshop</button></div>' : "") +
      (workTiles ? '<div class="tiles">' + workTiles + "</div>" : "") + '<div id="myweek"></div>' + '<div id="wsdash"></div>');

    $("main").innerHTML = '<div class="home-grid"><div class="home-a">' + hello + '<div id="todo"></div>' + '<div id="notices"></div></div><div class="home-b">' + me + work + "</div></div>";
    if ($("timeCard")) IC.Time.card($("timeCard"));
    IC.Notices.homeHtml().then((x) => { if ($("notices")) { $("notices").innerHTML = x; IC.Notices.markSeen(); } });
    if (both && side === "workshop" && $("wsdash")) $("wsdash").innerHTML = await IC.Workshop.dashboardHtml();
    // My week: where the labour planner has me for the next 7 days
    const in6 = new Date(); in6.setDate(in6.getDate() + 6); const week = can("time") ? myWeek().filter((a) => a.date <= IC.isoDate(in6)) : [];
    if (week.length && $("myweek") && side === "site") {
      $("myweek").innerHTML = '<div class="section-h">My week <a href="#/week" style="float:right;font-weight:600">Details ›</a></div>' + week.map((a) => {
        const d = IC.parseDate(a.date), isToday = a.date === IC.isoDate(new Date()), job = jobByFolder(a.folder);
        if (a.off) return '<div class="todo info"><span class="ti">' + ICON.leave + "</span><span><b>" + (isToday ? "Today" : esc(fmtDay(d))) + ': Off</b><span class="small">On the planner as off</span></span></div>';
        return '<a class="todo' + (isToday ? "" : " info") + '"' + (job ? ' href="#/job/' + encodeURIComponent(a.folder) + '"' : "") + '><span class="ti">' + ICON.jobs + "</span><span><b>" + (isToday ? "Today" : esc(fmtDay(d))) + ": " + esc(a.jobNumber + (a.site ? " · " + a.site : "")) + craneMark(job, a.date) + '</b><span class="small">' + (a.start ? "Start " + esc(a.start) : "Start time TBC") + (a.workingAway ? " · working away" : "") + (a.description ? " · " + esc(a.description) : "") + "</span></span>" + (job ? "›" : "") + "</a>";
      }).join("");
    }
    // things to do
    const todo = [];
    // HR (23 Nov): documents to read and sign; new starters ready to set up (HR admins)
    if (hrc.sign) todo.push('<a class="todo" href="#/hr/me"><span class="ti">' + ICON.hr + "</span><span><b>" + hrc.sign + " document" + (hrc.sign > 1 ? "s" : "") + ' to read and sign</b><span class="small">My HR</span></span>›</a>');
    if (hrc.ready) todo.push('<a class="todo" href="#/hr/people/starting"><span class="ti">' + ICON.hr + "</span><span><b>" + hrc.ready + " new starter" + (hrc.ready > 1 ? "s" : "") + ' ready to set up</b><span class="small">Onboarding form done; set up their app account</span></span>›</a>');
    // RAMS to sign: only for the site you're on today (20 Nov: people can be reallocated before later days), i.e.
    // today's planner allocation and the job you're checked in at
    const todaySites = await sitesToday();
    // RAMS, POWRA and crane plan rows are gathered by job: one row for a job with several things to do ( 15 Dec 2026)
    const byJob = new Map();
    const jobTodo = (j, html) => { if (!byJob.has(j.jobNumber)) byJob.set(j.jobNumber, []); byJob.get(j.jobNumber).push(html); };
    for (const j of can("rams") ? myJobs().filter((x) => todaySites.has(x.folder)) : []) {
      const r = await IC.Forms.ramsStatus(j);
      for (const d of r.unsigned || []) jobTodo(j, '<a class="todo" href="#/form-new/rams/' + encodeURIComponent(j.folder) + "/" + encodeURIComponent(d.file.path) + '"><span class="ti safety">' + ICON.hs + "</span><span><b>Sign the " + esc(d.kind) + " for " + esc(j.jobNumber) + '</b><span class="small">' + esc(d.file.name) + "</span></span>›</a>");
    }
    // POWRA every day (20 Nov): supervisors carry one out each working day on the site they're on; the to-do stays
    // until they've submitted one for that job today
    if (roleOf(Data.profile) === "Supervisor" && can("form:powra")) {
      const mineToday = (await Data.list("forms")).filter((f) => f.templateId === "powra" && f.status !== "draft" && IC.sameDay(f.submittedAt || f.updatedAt, new Date()));
      for (const j of myJobs().filter((x) => todaySites.has(x.folder) && !mineToday.some((f) => f.jobFolder === x.folder)))
        jobTodo(j, '<a class="todo" href="#/form-new/powra/' + encodeURIComponent(j.folder) + '"><span class="ti safety">' + ICON.hs + "</span><span><b>Today's POWRA for " + esc(j.jobNumber) + '</b><span class="small">' + esc(j.site || "") + " · before work starts</span></span>›</a>");
    }
    // RAMS / crane plan registers on today's sites with people still to sign (supervisors)
    if (roleOf(Data.profile) === "Supervisor") for (const j of myJobs().filter((x) => todaySites.has(x.folder))) {
      for (const x of (j.files || []).filter((f) => f.category === "H&S")) {
        const left = await IC.Forms.ramsStillToSign(j, x, await IC.Forms.ramsRegister(j, x));
        if (left.length) jobTodo(j, '<a class="todo" href="#/register/' + encodeURIComponent(j.folder) + "/" + encodeURIComponent(x.path) + '"><span class="ti safety">' + ICON.hs + "</span><span><b>" + left.length + " still to sign the " + esc(IC.Forms.docKind(x)) + " for " + esc(j.jobNumber) + '</b><span class="small">' + esc(left.map((p) => p.name).join(", ")) + "</span></span>›</a>");
      }
    }
    for (const [job, rows] of byJob) {
      if (rows.length === 1) { todo.push(rows[0]); continue; }
      const names = rows.map((r) => ((r.match(/<b>(.*?)<\/b>/) || [])[1] || "").replace(/ for [^<]*$/, "").replace(/<[^>]*>/g, ""));
      todo.push('<details class="todo-group"><summary class="todo"><span class="ti safety">' + ICON.hs + "</span><span><b>" + esc(job) + ": " + rows.length + ' things to do</b><span class="small">' + esc(names.join(" · ")) + "</span></span>›</summary>" + rows.join("") + "</details>");
    }
    // workshop loads that are checked and loaded (managers): dispatch them on Goods Out once collected
    // welding set Monday check, calibration, sets outside the WPS, equipment checks due / unsafe (24 Nov)
    // deliveries on our van to sign for (drivers, 25 Nov)
    for (const t of IC.Query.todos()) todo.push('<a class="todo" href="' + t.href + '"><span class="ti">' + ICON.file + "</span><span><b>" + esc(t.title) + '</b><span class="small">' + esc(t.sub) + "</span></span>›</a>");
    for (const t of IC.Diary.todos()) todo.push('<a class="todo" href="' + t.href + '"><span class="ti">' + ICON.forms + "</span><span><b>" + esc(t.title) + '</b><span class="small">' + esc(t.sub) + "</span></span>›</a>");
    for (const t of IC.Deliveries.todos()) todo.push('<a class="todo' + (t.alert ? " alert-row" : "") + '" href="' + t.href + '"><span class="ti">' + ICON.jobs + "</span><span><b>" + esc(t.title) + '</b><span class="small">' + esc(t.sub) + "</span></span>›</a>");
    // checks: anything unsafe or overdue (red) on its own row; the routine ones as one row to the Checks and equipment
    // area ( 15 Dec 2026: Home too cluttered)
    const checks = (await IC.Welding.todos()).concat(IC.Wire ? await IC.Wire.todos() : [], IC.Inspect ? await IC.Inspect.todos() : []);
    const routine = checks.filter((t) => !t.alert);
    const rolled = routine.length > 1 && (can("equip-review") || can("equip-check")) ? [{ href: "#/equip", title: routine.length + " checks to do", sub: routine.map((t) => t.title).join(" · ") }] : routine;
    for (const t of checks.filter((t) => t.alert).concat(rolled)) todo.push('<a class="todo' + (t.alert ? " alert-row" : "") + '" href="' + t.href + '"><span class="ti safety">' + ICON.check + "</span><span><b>" + esc(t.title) + '</b><span class="small">' + esc(t.sub) + "</span></span>›</a>");
    if (can("fab-ready")) for (const w of await IC.Workshop.readyTodos())
      todo.push('<a class="todo" href="#/workshop/' + encodeURIComponent(w.wno) + '"><span class="ti">' + ICON.check + "</span><span><b>" + esc(w.wno) + ' is ready for dispatch</b><span class="small">' + esc([w.site, w.phase].filter(Boolean).join(" · ")) + " · checked and loaded</span></span>›</a>");
    wire();
    const drafts = (await Data.list("forms")).filter((f) => f.status === "draft").length;
    // daily vehicle check (22 Nov): anyone who has driven a company vehicle in the last 2 weeks is reminded on working days
    if (can("form:vehicle") && !can("manager") && !vehDone && IC.isWorkingDay(new Date())) {
      const since = new Date(); since.setDate(since.getDate() - 14);
      const driver = (await Data.list("forms")).some((f) => f.templateId === "vehicle" && f.status !== "draft" && f.user === p.email && f.values && IC.plantCheckDay(f) >= since);
      if (driver) todo.push('<a class="todo" href="#/form-new/vehicle"><span class="ti safety">' + ICON.check + '</span><span><b>Vehicle check not done today</b><span class="small">Walk-round check before driving</span></span>›</a>');
    }
    if (drafts) todo.push('<a class="todo" href="#/forms"><span class="ti">' + ICON.forms + "</span><span><b>" + drafts + " form" + (drafts > 1 ? "s" : "") + ' not finished</b><span class="small">Saved as drafts</span></span>›</a>');
    const myDue = !can("cards") ? [] : (await Data.list("cards")).filter((c) => IC.Cards.live(c) && (IC.Cards.state(c).days ?? 999) <= IC.Cards.SOON_DAYS)
      .sort((a, b) => (IC.Cards.state(a).days ?? 999) - (IC.Cards.state(b).days ?? 999)); // the most out of date first, so the line under says the worst (27 Nov)
    if (myDue.length) todo.push('<a class="todo" href="#/cards"><span class="ti">' + ICON.card + "</span><span><b>" + esc(myDue.map(IC.Cards.name).join(", ")) + (myDue.length > 1 ? " cards" : " card") + (myDue.some((c) => IC.Cards.state(c).days < 0) ? " out of date" : " expiring") + '</b><span class="small">' + esc(IC.Cards.state(myDue[0]).label) + "</span></span>›</a>");
    if (p.isManager) {
      const l = await IC.Leave.pendingForManager(), e = await IC.Expenses.pendingForManager();
      if (l) todo.push('<a class="todo" href="#/leave/team"><span class="ti">' + ICON.leave + "</span><span><b>" + l + " holiday request" + (l > 1 ? "s" : "") + ' to review</b><span class="small">Team calendar</span></span>›</a>');
      const late = await IC.Manager.lateCheckIns();
      if (!IC.roleOf(p).startsWith("Workshop")) {
        const va = await IC.Manager.vehicleAlerts();
        if (va.defects.length) todo.push('<a class="todo alert-row" href="#/manager/vehicles"><span class="ti">' + ICON.check + "</span><span><b>" + va.defects.length + " vehicle" + (va.defects.length > 1 ? "s" : "") + ' with a defect today</b><span class="small">' + esc(va.defects.map((c) => String(c.values.reg || "").toUpperCase()).join(", ")) + "</span></span>›</a>");
        if (va.missing.length) todo.push('<a class="todo alert-row" href="#/manager/vehicles"><span class="ti">' + ICON.check + "</span><span><b>" + va.missing.length + " vehicle check" + (va.missing.length > 1 ? "s" : "") + ' not done today</b><span class="small">' + esc(va.missing.map((x) => x.name).join(", ")) + "</span></span>›</a>");
      }
      if (late.length) todo.push('<a class="todo alert-row" href="#/manager/live"><span class="ti">' + ICON.clock + "</span><span><b>" + late.length + " not checked in by " + esc(late.by) + '</b><span class="small">' + esc(late.map((x) => x.p.name).join(", ")) + "</span></span>›</a>");
      const ppe = await IC.Manager.ppePending();
      if (ppe.length) todo.push('<a class="todo" href="#/manager/ppe"><span class="ti safety">' + ICON.ppe + "</span><span><b>" + ppe.length + " PPE request" + (ppe.length > 1 ? "s" : "") + ' to review</b><span class="small">' + esc(ppe.map((f) => (f.userName || "").split(" ")[0]).join(", ")) + "</span></span>›</a>");
      if (e) todo.push('<a class="todo" href="#/expenses/team"><span class="ti">' + ICON.money + "</span><span><b>" + e + " expense claim" + (e > 1 ? "s" : "") + ' to approve</b></span>›</a>');
    }
    if (phone) for (let i = todo.length - 1; i >= 0; i--) {
      const m = todo[i].match(/href="#\/([^"]*)"/), parts = m ? m[1].split("/") : null;
      if (parts && !permitted(parts[0], parts.slice(1))) todo.splice(i, 1);
    }
    if (Data.pending) todo.push('<div class="todo info"><span class="ti">' + ICON.clock + "</span><span><b>" + Data.pending + ' item(s) waiting to send</b><span class="small">They\'ll go when you have signal</span></span></div>');
    if ($("todo")) $("todo").innerHTML = '<div class="section-h">Needs you</div>' + (todo.length ? todo.join("") : '<div class="todo info all-clear"><span class="ti">' + ICON.check + '</span><span><b>Nothing needs you right now</b><span class="small">Anything waiting on you shows here</span></span></div>');
  }

  // ---------------------------------------------------------------- jobs and drawings
  // Managers (feature all-jobs; 20 Nov): every live project, grouped by project number (the part before "/"),
  // "My projects" (where they're the job card's PM) first; tap a project for its packages of work.
  const projectOf = (j) => String(j.jobNumber || "").split("/")[0].trim();
  function viewProjects(args) {
    const all = IC.viewableJobs(), me = new Set((S.user && S.user.emails) || []);
    if (!S.manifest) { $("main").innerHTML = '<div class="empty">Loading…</div>'; return; }
    const groups = new Map();
    all.forEach((j) => { const k = projectOf(j); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(j); });
    const mineOnly = (args[0] || "") !== "all";
    let keys = [...groups.keys()].sort();
    const isMine = (k) => groups.get(k).some((j) => me.has(String(j.pm || "").toLowerCase()));
    const myCount = keys.filter(isMine).length;
    if (mineOnly) keys = keys.filter(isMine);
    setBar("Projects", (mineOnly ? myCount + " of mine" : groups.size + " live"), false);
    $("main").innerHTML = '<div class="tabs"><a' + (mineOnly ? ' class="on"' : "") + ' href="#/jobs">My projects</a><a' + (mineOnly ? "" : ' class="on"') + ' href="#/jobs/all">All live</a></div>' +
      (keys.length ? keys.map((k) => {
        const js = groups.get(k).sort((a, b) => String(a.jobNumber).localeCompare(String(b.jobNumber))), f = js[0];
        const dn = js.reduce((t, j) => t + (j.files || []).filter((x) => x.category !== "H&S").length, 0), n = js.reduce((t, j) => t + (j.files || []).filter(isNew).length, 0);
        return '<button class="card" data-project="' + esc(k) + '"><div class="card-top"><span class="job-no">' + esc(k) + "</span></div>" +
          '<div class="job-site">' + esc(f.site || f.customer || "") + "</div>" +
          '<div class="job-meta">' + esc(f.customer || "") + "</div>" +
          '<div class="pills"><span class="pill">' + js.length + (js.length === 1 ? " package" : " packages") + '</span><span class="pill">' + dn + (dn === 1 ? " drawing" : " drawings") + "</span>" + (n ? '<span class="pill new">' + n + " new</span>" : "") + "</div></button>";
      }).join("") : '<div class="empty small">' + (mineOnly ? 'No live projects with you as project manager. <a href="#/jobs/all">See all live projects</a>.' : "No live projects.") + "</div>");
    document.querySelectorAll("[data-project]").forEach((b) => (b.onclick = () => (location.hash = "#/project/" + encodeURIComponent(b.dataset.project))));
  }

  function viewProject(args) {
    const k = decodeURIComponent(args[0] || ""), js = IC.viewableJobs().filter((j) => projectOf(j) === k).sort((a, b) => String(a.jobNumber).localeCompare(String(b.jobNumber)));
    if (!js.length) { location.hash = "#/jobs"; return; }
    setBar("Project " + k, js[0].site || js[0].customer || "", true);
    $("main").innerHTML = '<div class="section-h">Packages of work (' + js.length + ")</div>" + js.map(jobCard).join("");
    document.querySelectorAll("[data-job]").forEach((b) => (b.onclick = () => (location.hash = "#/job/" + encodeURIComponent(b.dataset.job))));
  }

  function jobCard(j) {
    const files = j.files || [], n = files.filter(isNew).length, off = D.offlineJobs.includes(j.folder);
    const dn = files.filter((f) => f.category !== "H&S").length;
    return '<button class="card" data-job="' + esc(j.folder) + '"><div class="card-top"><span class="job-no">' + esc(j.jobNumber) + "</span></div>" +
      '<div class="job-site">' + esc(j.description || j.site || j.customer || "") + "</div>" +
      '<div class="job-meta">' + esc([j.site, j.customer].filter(Boolean).join(" · ")) + "</div>" +
      '<div class="pills"><span class="pill">' + dn + (dn === 1 ? " drawing" : " drawings") + "</span>" +
      (files.some((f) => f.category === "H&S") ? '<span class="pill">RAMS / H&amp;S</span>' : "") +
      (n ? '<span class="pill new">' + n + " new</span>" : "") + (off ? '<span class="pill ok">Saved offline</span>' : "") + cranePill(j) + "</div></button>";
  }

  // Which of my jobs to show (20 Nov): operatives the job they're on today; supervisors their current and recent
  // jobs (this week on the planner, or checked in at in the last 14 days)
  async function sitesToday() {
    const today = IC.isoDate(new Date()), set = new Set(myWeek().filter((a) => a.date === today && !a.off && a.folder).map((a) => a.folder));
    try { const ps = IC.Time.pairs(await IC.Time.entries()), open = ps.find((p) => p.in && !p.out && IC.sameDay(p.in.at, new Date())); if (open && open.in.jobFolder) set.add(open.in.jobFolder); } catch (e) { /* no time records */ }
    return set;
  }
  async function sitesRecent() {
    const set = await sitesToday(), mine = new Set(S.user.emails), from = new Date(); from.setDate(from.getDate() - 14);
    ((S.manifest && S.manifest.allocations) || []).forEach((a) => { if (mine.has(String(a.email).toLowerCase()) && !a.off && a.folder) set.add(a.folder); });
    try { (await IC.Time.entries()).forEach((e) => { if (e.jobFolder && new Date(e.at) >= from) set.add(e.jobFolder); }); } catch (e) { /* no time records */ }
    return set;
  }

  async function viewJobs(args) {
    if (can("all-jobs")) return viewProjects(args || []);
    const supervisor = can("crew");
    setBar(supervisor ? "My jobs" : "Today's job", S.user ? S.user.name : "", false);
    if (!S.manifest) { $("main").innerHTML = '<div class="empty">Loading…</div>'; return; }
    const keep = supervisor ? await sitesRecent() : await sitesToday();
    const jobs = myJobs().filter((j) => keep.has(j.folder)).sort((a, b) => String(a.jobNumber).localeCompare(String(b.jobNumber)));
    if (!jobs.length) {
      $("main").innerHTML = '<div class="empty"><h2>' + (supervisor ? "No current jobs" : "No job today") + "</h2></div>";
      return;
    }
    if (false) {
      $("main").innerHTML = '<div class="empty"><h2>No jobs yet</h2><p>You are not on the site team for any live job. Ask the office to add you to the job in iCONSTRUCTE (Job card &gt; Site Issue &gt; Site Team).</p></div>';
      return;
    }
    $("main").innerHTML = jobs.map((j) => {
      const files = j.files || [], n = files.filter(isNew).length, off = D.offlineJobs.includes(j.folder);
      const dn = files.filter((f) => f.category !== "H&S").length;
      return '<button class="card" data-job="' + esc(j.folder) + '"><div class="card-top"><span class="job-no">' + esc(j.jobNumber) + "</span></div>" +
        '<div class="job-site">' + esc(j.site || j.customer || "") + "</div>" +
        '<div class="job-meta">' + esc([j.customer, j.description].filter(Boolean).join(" · ")) + "</div>" +
        '<div class="pills"><span class="pill">' + dn + (dn === 1 ? " drawing" : " drawings") + "</span>" +
        (files.some((f) => f.category === "H&S") ? '<span class="pill">RAMS / H&amp;S</span>' : "") +
        (n ? '<span class="pill new">' + n + " new</span>" : "") + (off ? '<span class="pill ok">Saved offline</span>' : "") + cranePill(j) + "</div></button>";
    }).join("");
    document.querySelectorAll("[data-job]").forEach((b) => (b.onclick = () => (location.hash = "#/job/" + encodeURIComponent(b.dataset.job))));
  }

  function fileRow(f) {
    const saved = D.saved.has(fileKey(f));
    return '<button class="file" data-path="' + esc(f.path) + '"><span class="file-ic">' + (f.category === "H&S" ? ICON.hs : ICON.file) + "</span>" +
      '<span class="file-body"><span class="file-name">' + esc(f.name) + '</span><div class="file-meta">Issued ' + esc(fmtDate(f.issued)) + "</div></span>" +
      '<span class="file-flags">' + (isNew(f) ? '<span class="pill new">New</span>' : "") + (saved ? '<span class="pill ok">Offline</span>' : "") + "</span></button>";
  }

  // Job page (20 Nov): the job's details, then a tile for each kind of site document; each opens its own page.
  async function viewJob(folder, section) {
    const j = jobByFolder(folder);
    if (!j) { location.hash = "#/jobs"; return; }
    const files = (j.files || []).slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const dr = files.filter((f) => f.category !== "H&S"), hs = files.filter((f) => f.category === "H&S");
    const off = D.offlineJobs.includes(j.folder), rams = await IC.Forms.ramsStatus(j);
    const f = encodeURIComponent(j.folder);
    const bindFiles = () => document.querySelectorAll("[data-path]").forEach((b) => (b.onclick = () => (location.hash = "#/view/" + f + "/" + encodeURIComponent(b.dataset.path))));
    if (section === "drawings") {
      setBar("Drawings", j.jobNumber, true);
      $("main").innerHTML = dr.length ? dr.map(fileRow).join("") : '<div class="empty">No drawings issued yet.</div>';
      return bindFiles();
    }
    if (section === "rams") {
      setBar("RAMS & crane plan", j.jobNumber, true);
      // each document signed for on its own (RAMS, crane plan)
      $("main").innerHTML = hs.length ? rams.docs.map((d) => fileRow(d.file) + (can("rams") ? (d.signed ? '<div class="signed">✓ You signed the ' + esc(d.kind) + " on " + esc(fmtDate(d.signed.submittedAt)) + "</div>" : '<a class="btn go block" href="#/form-new/rams/' + f + "/" + encodeURIComponent(d.file.path) + '">Read &amp; sign the ' + esc(d.kind) + "</a>") : "") +
        (can("qa") ? '<a class="tile-row" href="#/register/' + f + "/" + encodeURIComponent(d.file.path) + '"><span><b>Briefing register</b><span class="small">Who has signed this issue · brief the gang</span></span>›</a>' : "") +
        // addenda raised on site (24 Nov): everyone on the job sees them; supervisors and managers add them
        (d.addenda || []).map((a, i) => '<a class="tile-row" href="#/form/' + esc(a.id) + '"><span><b>' + esc(IC.Forms.addLine(a, i)) + '</b><span class="small">' + esc((a.values.by || a.userName || "") + " · " + fmtDate(a.submittedAt) + " · " + (a.values.attendees || []).length + " briefed") + "</span></span>›</a>").join("") +
        (d.kind !== "crane plan" && IC.Forms.docKind(d.file) === "RAMS" && can("form:ramsadd") ? '<a class="btn block" href="#/form-new/ramsadd/' + f + "/" + encodeURIComponent(d.file.path) + '">Add an addendum (minor change)</a>' : "")).join("") : '<div class="empty">No RAMS issued yet.</div>';
      return bindFiles();
    }
    if (section === "model") {
      setBar("3D model", j.jobNumber, true);
      $("main").innerHTML = (j.models || []).map((mo, i) => '<a class="tile-row" href="#/model/' + f + "/" + i + '"><span class="ti">' + ICON.jobs + '</span><span><b>' + esc(mo.name.replace(/\.ifc$/i, "")) + '</b><span class="small">' + (mo.issued ? "Issued " + esc(fmtDate(mo.issued)) : "") + "</span></span>›</a>").join("");
      return;
    }
    if (section === "forms") {
      setBar("Forms", j.jobNumber, true);
      $("main").innerHTML = [["toolbox", "Toolbox talk", "#/toolbox/"], ["powra", "Point of work risk assessment", "#/form-new/powra/"], ["daywork", "Day work sheet", "#/form-new/daywork/"], ["nearmiss", "Near miss / hazard", "#/form-new/nearmiss/"], ["ncr", "Report a problem (NCR)", "#/form-new/ncr/"]]
        .filter(([id]) => can("form:" + id) && !(can("qa") && IC.Forms.QA_FORMS.includes(id))).map(([id, t, h]) => '<a class="tile-row" href="' + h + f + '"><span class="ti safety">' + ICON.hs + "</span><span><b>" + esc(t) + "</b></span>›</a>").join("");
      return;
    }
    setBar(j.jobNumber, j.site || j.customer, true);
    // site location from the job card: its Google Maps link (and the position, when the link contains one)
    const safeLink = j.mapLink && /^https?:\/\//i.test(j.mapLink) ? j.mapLink : "";
    const dirUrl = j.lat != null ? "https://www.google.com/maps/dir/?api=1&destination=" + j.lat + "," + j.lng : safeLink;
    const loc = dirUrl ? '<div class="loc-row"><span>📍 ' + esc(j.site || "Site") + '</span><a class="btn sm" href="' + esc(dirUrl) + '" target="_blank" rel="noopener">Directions</a></div>' : "";
    const nNew = dr.filter(isNew).length;
    const t = (show, href, icon, title, sub, badge) => (show ? '<a class="tile" href="' + href + '">' + icon + "<b>" + title + "</b><span>" + sub + "</span>" + (badge ? '<em class="tile-badge">' + badge + "</em>" : "") + "</a>" : "");
    const models = j.models || [];
    const craneDays = [0, 1, 2, 3, 4, 5, 6].map((n) => { const d = new Date(); d.setDate(d.getDate() + n); return IC.isoDate(d); }).filter((iso) => IC.cranesOn(j, iso).length);
    const crane = craneDays.length ? '<div class="card crane-card"><span class="crane-ic">' + ICON.crane + "</span><span><b>" + (craneDays[0] === today() ? "Crane on site today" : "Crane on site " + esc(fmtDay(IC.parseDate(craneDays[0])))) + "</b>" +
      '<span class="small">' + esc(IC.cranesOn(j, craneDays[0]).map((c) => [c.description, c.supplier].filter(Boolean).join(", ")).join("; ")) + (craneDays.length > 1 ? " · also " + craneDays.slice(1).map((x) => fmtDay(IC.parseDate(x))).join(", ") : "") + "</span></span></div>" : "";
    $("main").innerHTML = loc + crane +
      '<div class="row"><button class="btn ' + (off ? "" : "primary") + '" id="btnOffline">' + (off ? "Saved offline ✓" : "Save for offline") + "</button></div>" +
      '<div class="tiles">' +
      t(true, "#/job/" + f + "/drawings", ICON.file, "Drawings", dr.length + (dr.length === 1 ? " drawing" : " drawings"), nNew ? nNew + " new" : "") +
      t(models.length && can("model"), models.length === 1 ? "#/model/" + f + "/0" : "#/job/" + f + "/model", ICON.jobs, "3D model", can("erect") ? "View and mark erected" : "View the model") +
      t(hs.length || can("rams"), "#/job/" + f + "/rams", ICON.hs, "RAMS", hs.length ? (can("rams") ? (rams.signed ? "Signed" : rams.unsigned.length + " to sign") : hs.length + " document" + (hs.length > 1 ? "s" : "")) : "None issued", can("rams") && rams.needed && !rams.signed ? "Sign" : "") +
      t(can("form:plant") && (j.plant || []).length, "#/plant/" + f, ICON.check, "Plant checks", (j.plant || []).length + " machine" + ((j.plant || []).length === 1 ? "" : "s")) +
      t(can("qa"), "#/qa/" + f, ICON.check, "QA", "Handover, audit, snags") +
      t(can("diary"), "#/diary/" + encodeURIComponent(f), ICON.forms, "Site diary", (() => { const n = IC.Diary.mine().filter((d) => d.jobFolder === f).length; return n ? n + " day" + (n > 1 ? "s" : "") + " this week" : "Who, hours, plant, weather"; })()) +
      t(true, "#/job/" + f + "/forms", ICON.forms, "Forms", "Toolbox, POWRA, day work") +
      "</div>";
    $("btnOffline").onclick = () => toggleOffline(j);
  }

  async function toggleOffline(j) {
    if (D.offlineJobs.includes(j.folder)) {
      D.offlineJobs = D.offlineJobs.filter((x) => x !== j.folder); LS.set("offlineJobs", D.offlineJobs);
      for (const f of j.files || []) await Store.del(fileKey(f));
      D.saved = new Set(await Store.keys()); route(); return;
    }
    const files = j.files || [];
    const sh = sheet("<h3>Saving " + esc(j.jobNumber) + " for offline</h3><p>Downloading " + files.length + ' file(s). Keep the app open.</p><div class="progress"><div id="prog"></div></div><div class="small" id="progTxt"></div>');
    let done = 0, failed = 0;
    for (const f of files) {
      if (!D.saved.has(fileKey(f))) { try { await Store.put({ key: fileKey(f), path: f.path, issued: f.issued, blob: await Src.blob(f.path), savedAt: Date.now() }); } catch (e) { failed++; } }
      done++; $("prog").style.width = Math.round((100 * done) / files.length) + "%"; $("progTxt").textContent = done + " of " + files.length;
    }
    D.offlineJobs.push(j.folder); LS.set("offlineJobs", D.offlineJobs);
    D.saved = new Set(await Store.keys()); sh.close();
    if (failed) status(failed + " file(s) could not be saved. Try again with a better signal.");
    route();
  }

  // ---------------------------------------------------------------- viewer
  let viewerState = null;
  // the office's toolbox talks (manifest toolboxTalks) open in the same viewer as drawings
  const talkLibrary = () => ({ jobNumber: "Toolbox talk", folder: "_toolbox", files: ((S.manifest && S.manifest.toolboxTalks) || []).map((t) => ({ name: t.title, path: t.path, issued: t.issued })) });
  async function viewFile(folder, path) {
    // "…?page=N": one sheet of a combined PDF (an assembly in a multi-assembly drawing), with "Whole file" to see the rest
    let only = 0; const pm = /\?page=(\d+)$/.exec(path); if (pm) { only = Number(pm[1]); path = path.slice(0, pm.index); }
    const wk = !can("drawings") && can("workshop") ? IC.Workshop.linkedJob(folder) : null; // workshop staff: drawings of a linked job only
    const j = folder === "_toolbox" ? talkLibrary() : folder === "_deliveries" ? IC.Deliveries.library() : wk || jobByFolder(folder), f = j && (j.files || []).find((x) => x.path === path && (!wk || x.category === "Drawing"));
    if (!f) { location.hash = folder === "_deliveries" ? "#/deliveries" : wk || !can("drawings") ? "#/workshop" : j ? "#/job/" + encodeURIComponent(folder) : "#/jobs"; return; }
    $("main").innerHTML = "";
    const v = document.createElement("div"); v.className = "viewer";
    v.innerHTML = '<header class="bar"><button class="icon-btn" id="vBack" aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15.5 4.5 8 12l7.5 7.5"/></svg></button>' +
      '<div class="bar-title"><div class="bar-main">' + esc(f.name) + '</div><div class="bar-sub">' + esc(j.jobNumber + " · issued " + fmtDate(f.issued)) + "</div></div></header>" +
      '<div class="vbanner" id="vBanner" hidden></div><div class="vscroll" id="vScroll"><div class="vpages" id="vPages"><div class="vmsg">Opening…</div></div></div>' +
      '<div class="vtools"><button class="btn" id="zOut" aria-label="Zoom out">−</button><button class="btn" id="zFit">Fit</button><button class="btn" id="zIn" aria-label="Zoom in">+</button></div>';
    document.body.appendChild(v);
    v.querySelector("#vBack").onclick = () => (history.length > 1 ? history.back() : (location.hash = "#/job/" + encodeURIComponent(folder)));
    viewerState = { el: v, zoom: 1, pdf: null, img: null, only };
    const rec = await Store.get(fileKey(f)); let blob = rec && rec.blob; const fromOffline = !!blob;
    if (!blob) {
      try { blob = await Src.blob(f.path); } catch (e) {
        v.querySelector("#vPages").innerHTML = '<div class="vmsg">This drawing isn\'t saved on this device and there\'s no signal.<br><br>Use “Save for offline” on the job while you have signal.</div>'; return;
      }
    }
    if (fromOffline && navigator.onLine === false) { const b = v.querySelector("#vBanner"); b.hidden = false; b.textContent = "Offline copy, issued " + fmtDate(f.issued) + ". Check for updates when you have signal."; }
    D.viewed[f.path] = f.issued; LS.set("viewed", D.viewed);
    const isPdf = /\.pdf$/i.test(f.name) || blob.type === "application/pdf", isImg = /\.(png|jpe?g|gif|webp)$/i.test(f.name);
    const pages = v.querySelector("#vPages");
    if (isPdf) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
      try { viewerState.pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise; }
      catch (e) { pages.innerHTML = '<div class="vmsg">This PDF could not be opened.</div>'; return; }
      if (only > viewerState.pdf.numPages) viewerState.only = 0;
      if (viewerState.only) {
        const b = v.querySelector("#vBanner"); if (b.hidden) b.textContent = ""; b.hidden = false; b.classList.add("vsheet");
        b.innerHTML = (b.textContent ? esc(b.textContent) + "<br>" : "") + "Sheet " + only + " of " + viewerState.pdf.numPages + ' <button class="btn sm" id="vAll">Whole file</button>';
        b.querySelector("#vAll").onclick = () => { viewerState.only = 0; b.hidden = true; renderPdf(); };
      }
      await renderPdf();
    } else if (isImg) {
      const img = new Image(); img.src = URL.createObjectURL(blob); viewerState.img = img; pages.innerHTML = ""; pages.appendChild(img); sizeImg();
    } else {
      pages.innerHTML = '<div class="vmsg">' + esc(f.name) + ' can\'t be shown in the app.<br><br><a class="btn primary" id="dl" download="' + esc(f.name) + '">Download</a></div>';
      pages.querySelector("#dl").href = URL.createObjectURL(blob);
    }
    const setZoom = (z) => { viewerState.zoom = Math.min(8, Math.max(0.5, z)); viewerState.pdf ? renderPdf() : sizeImg(); };
    v.querySelector("#zIn").onclick = () => setZoom(viewerState.zoom * 1.5);
    v.querySelector("#zOut").onclick = () => setZoom(viewerState.zoom / 1.5);
    v.querySelector("#zFit").onclick = () => setZoom(1);
    pinch(v.querySelector("#vScroll"), pages, (scale) => setZoom(viewerState.zoom * scale));
    if (IC.Query) IC.Query.attach({ viewer: v, folder, job: j, file: f });
  }
  function sizeImg() { const s = viewerState; if (!s.img) return; const w = s.el.querySelector("#vScroll").clientWidth - 24; s.img.style.width = Math.round(w * s.zoom) + "px"; }
  let renderToken = 0;
  async function renderPdf() {
    const s = viewerState, my = ++renderToken, scroll = s.el.querySelector("#vScroll"), pages = s.el.querySelector("#vPages");
    const avail = scroll.clientWidth - 24, dpr = Math.min(window.devicePixelRatio || 1, 2);
    pages.style.transform = ""; pages.innerHTML = "";
    for (let n = s.only || 1; n <= (s.only || s.pdf.numPages); n++) {
      if (my !== renderToken) return;
      const page = await s.pdf.getPage(n), base = page.getViewport({ scale: 1 });
      const cssScale = (avail / base.width) * s.zoom; let px = cssScale * dpr;
      const maxPx = 16e6; // stay under mobile canvas limits on large A0/A1 sheets
      if (base.width * base.height * px * px > maxPx) px = Math.sqrt(maxPx / (base.width * base.height));
      const vp = page.getViewport({ scale: px }), c = document.createElement("canvas");
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      c.style.width = Math.floor(base.width * cssScale) + "px"; c.style.height = Math.floor(base.height * cssScale) + "px";
      pages.appendChild(c);
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    }
  }
  function pinch(scroller, target, done) {
    let d0 = 0, scale = 1;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    scroller.addEventListener("touchstart", (e) => { if (e.touches.length === 2) { d0 = dist(e.touches); scale = 1; } }, { passive: true });
    scroller.addEventListener("touchmove", (e) => { if (e.touches.length === 2 && d0) { e.preventDefault(); scale = dist(e.touches) / d0; target.style.transform = "scale(" + scale + ")"; } }, { passive: false });
    scroller.addEventListener("touchend", (e) => { if (d0 && e.touches.length < 2) { d0 = 0; target.style.transform = ""; if (Math.abs(scale - 1) > 0.05) done(scale); } });
  }
  function closeViewer() { const v = document.querySelector(".viewer"); if (v) v.remove(); viewerState = null; renderToken++; }

  // ---------------------------------------------------------------- sign-in, account, navigation
  function viewSignIn() {
    setBar("iCONSTRUCTE Site", "", false); $("nav").hidden = true;
    $("main").innerHTML = '<div class="signin"><span class="logo-wrap"><img class="logo bss" src="icons/bss-logo.jpg" alt="Bolton Steel Structures Ltd"></span><div class="company">BOLTON STEEL STRUCTURES</div>' +
      (DEMO ? '<p class="small">Demo: choose a sample login. Sample data only, nothing leaves this phone.</p>' +
        SAMPLES.map((u) => '<button class="btn block sample-login" data-sample="' + u.id + '"><b>' + esc(u.name) + '</b><span class="small">' + esc(u.role) + "</span></button>").join("")
        : IC.SB ? '<p class="small">Supabase trial: sign in with the email and password you were given.</p>' +
          '<label>Email<input id="sbEmail" type="email" autocomplete="username" inputmode="email"></label>' +
          '<label>Password<input id="sbPassword" type="password" autocomplete="current-password"></label>' +
          '<p class="small" id="sbMsg" role="alert"></p><button class="btn primary block" id="btnSbSignIn">Sign in</button>' +
          '<button class="btn block" id="btnSbForgot">Forgot password</button>'
        : '<button class="btn primary block" id="btnSignIn">Sign in</button>') + "</div>";
    if ($("btnSignIn")) $("btnSignIn").onclick = () => Src.signIn();
    // Supabase trial (22 Dec 2026): email and password; a reset link comes by email and opens the app to set a new one
    if ($("btnSbSignIn")) {
      const msg = (t) => { $("sbMsg").textContent = t; };
      const go = async () => {
        msg("");
        if (!navigator.onLine) { msg("No signal: sign-in needs a connection the first time."); return; }
        $("btnSbSignIn").disabled = true;
        try { await IC.Supa.signIn($("sbEmail").value, $("sbPassword").value); }
        catch (e) { msg(/invalid/i.test(e.message) ? "Email or password not recognised." : e.message); $("btnSbSignIn").disabled = false; }
      };
      $("btnSbSignIn").onclick = go;
      $("sbPassword").onkeydown = (e) => { if (e.key === "Enter") go(); };
      $("btnSbForgot").onclick = async () => {
        const email = $("sbEmail").value.trim();
        if (!email) { msg("Type your email above first."); return; }
        try { await IC.Supa.resetPassword(email); msg("If that email has a login, a reset link is on its way."); }
        catch (e) { msg(e.message); }
      };
    }
    document.querySelectorAll("[data-sample]").forEach((b) => (b.onclick = () => Src.signIn(b.dataset.sample)));
  }

  // Supabase trial: opened from an invite or password-reset email, the person sets their password before going on
  function setPasswordSheet() {
    const sh = sheet('<h3>Set your password</h3><p class="small">At least 8 characters. You\'ll use it with your email to sign in.</p>' +
      '<label>New password<input id="sbNew" type="password" autocomplete="new-password"></label>' +
      '<label>Again<input id="sbNew2" type="password" autocomplete="new-password"></label>' +
      '<p class="small" id="sbNewMsg" role="alert"></p><button class="btn primary block" id="btnSbSet">Save password</button>');
    $("btnSbSet").onclick = async () => {
      const a = $("sbNew").value, b = $("sbNew2").value, msg = (t) => { $("sbNewMsg").textContent = t; };
      if (a.length < 8) { msg("Use at least 8 characters."); return; }
      if (a !== b) { msg("The two don't match."); return; }
      try { await IC.Supa.setPassword(a); toast("Password saved"); if (sh && sh.close) sh.close(); else document.querySelector(".sheet") && document.querySelector(".sheet").remove(); }
      catch (e) { msg(e.message); }
    };
  }

  function accountSheet() {
    const p = Data.profile || {};
    const sh = sheet("<h3>" + esc(p.name || S.user.name) + "</h3><p>" + esc(S.user.emails[0]) + " · " + esc(roleOf(p) || "No role set up in the app") + "</p>" +

      (IC.onPhone() ? '<p class="small">On this phone: the simple app. Everything else is on a tablet or computer.</p>' : "") +
      (p.isManager && !IC.onPhone() ? '<a class="btn block" href="#/manager" id="sMgrTools">Manager tools</a>' : "") +
      '<a class="btn primary block" href="#/help" id="sHelp">How-to guides</a>' + '<a class="btn block" href="#/welcome" id="sWelcome">Welcome page</a>' + (IC.Notices.canPost() && !IC.onPhone() ? '<a class="btn block" href="#/notices/new" id="sNotice">Post a notice</a>' : "") +
      '<button class="btn block" id="sCheck">Check for updates</button>' + (DEMO ? '<button class="btn block" id="sReset">Demo: reset sample data</button>' : "") +
      '<button class="btn block" id="sOut">' + (DEMO ? "Switch sample login" : "Sign out") + "</button>" + '<button class="btn block" id="sClose">Close</button>');
    $("sCheck").onclick = () => { sh.close(); refresh(); };
    $("sClose").onclick = sh.close;
    if ($("sMgrTools")) $("sMgrTools").onclick = () => sh.close();
    ["sHelp", "sWelcome", "sNotice"].forEach((id) => { if ($(id)) $(id).onclick = () => sh.close(); });
    if ($("sReset")) $("sReset").onclick = async () => { LS.set("demoSeeded", 0); await Data.loadProfile(S.user); sh.close(); toast("Sample data reset"); route(); };
    $("sOut").onclick = async () => {
      if (Data.pending && !(await IC.ask(Data.pending + " item(s) haven't been sent yet and will be lost. Sign out anyway?", "Sign out"))) return;
      for (const k of await Store.keys()) await Store.del(k);
      await Data.clearAll(); LS.set("offlineJobs", []); LS.set("user", null); LS.set("profile", null); Src.signOut();
    };
  }

  // Bottom bar on phones; on a computer screen (1024 px and wider) it becomes a side bar, with extra desktop-only entries
  // (the 6th item, true) for the screens office staff use most (23 Nov: open it as a proper website).
  // The menu ( 15 Dec 2026): holidays, expenses, timesheet, My HR and cards live in My hub only, so they are not on the menu as well
  const NAV = [["", "Home", ICON.home, ["", "manager", "skills", "notices", "welcome", "help"], ""],
    ["me", "My hub", ICON.hr, ["me", "time", "leave", "leave-new", "expenses", "expense", "expense-new", "expense-mileage", "hr", "cards", "card", "card-new"], ""], ["notices", "Notices", ICON.forms, [], "", true],
    ["workshop", "Workshop", ICON.jobs, ["workshop"], "workshop-nav"], ["jobs", "Jobs", ICON.jobs, ["jobs", "job", "view", "project"], "drawings"], ["qa", "QA", ICON.check, ["qa", "snag"], "qa"], ["forms", "Forms", ICON.forms, ["forms", "form", "form-new"], "forms"],
    ["manager", "Manager tools", ICON.team, [], "manager", true], ["hr", "HR", ICON.team, [], "hr-team", "computer"], ["admin", "App admin", ICON.check, [], "app-admin", "computer"]];
  const anyForm = () => IC.Forms.templates.some((t) => t.id !== "rams" && !t.retired && !t.internal && can("form:" + t.id) && IC.phoneOk("form:" + t.id));
  const PHONE_NAV = ["", "me", "forms"]; // Home, My hub, Forms (POWRA, PPE)
  const allowed = (f) => !f || (f === "forms" ? anyForm() : f === "workshop-nav" ? can("workshop") && !can("drawings") : f === "hr-team" ? can("hr-admin") || can("manager") : can(f));
  // My hub: everything about me in one place ( 15 Dec 2026: timekeeping, holidays and expenses into the HR tile)
  async function viewMyHub() {
    setBar("My hub", "Hours, holidays, expenses, HR", true);
    const ws = can("workshop") && !can("drawings"), phone = IC.onPhone();
    const hrc = await IC.HR.homeCounts();
    const leaveLeft = can("leave") ? (await IC.Leave.summary()).left : null;
    const myPpe = can("form:ppe") ? (await Data.list("forms")).filter((f) => f.templateId === "ppe" && f.status !== "draft" && f.user === Data.profile.email).sort((a, b) => (b.submittedAt || "").localeCompare(a.submittedAt || ""))[0] : null;
    const ppeSub = !myPpe ? "New or replacement" : myPpe.status === "submitted" ? "Waiting for a manager" : IC.ppeState(myPpe)[0] + " · " + IC.fmtDay(myPpe.decidedAt || myPpe.submittedAt);
    const t = (f, href, icon, title, sub) => (can(f) && IC.phoneOk(f) ? '<a class="tile" href="' + href + '">' + icon + "<b>" + title + "</b><span>" + esc(sub) + "</span></a>" : "");
    $("main").innerHTML = '<div class="tiles">' +
      (ws && !phone ? t("ws-hours", "#/hours", ICON.clock, "My hours", "Book hours to jobs") : t("time", "#/time", ICON.clock, "Timesheet", "Hours this week")) +
      t("leave", "#/leave", ICON.leave, "Holidays", leaveLeft != null ? leaveLeft + " day" + (leaveLeft === 1 ? "" : "s") + " left" : "Request and calendar") +
      t("expenses", "#/expenses", ICON.money, "Expenses", "Claims and receipts") +
      t("hr", "#/hr/me", ICON.hr, "My HR", hrc.sign ? hrc.sign + " document" + (hrc.sign > 1 ? "s" : "") + " to sign" : "Details and documents") +
      // workshop staff: weld certificates sit in the workshop section of Home instead ( 15 Dec 2026)
      (ws ? "" : t("cards", "#/cards", ICON.card, "My cards", "CSCS, IPAF, PASMA …")) +
      t("form:ppe", "#/form-new/ppe", ICON.ppe, "Request PPE", ppeSub) + "</div>";
  }
  IC.route("me", viewMyHub);

  // the menu entries this screen shows (bottom bar; side bar on a computer, with its desktop-only entries)
  function navShown() {
    return NAV.filter((n) => allowed(n[4]) && (!IC.onPhone() || PHONE_NAV.includes(n[0])) && (!n[5] || (n[5] === "computer" ? IC.computer() : IC.wide()))).map((n) => n[0]);
  }
  function drawNav(name) {
    $("nav").hidden = false;
    // desktop-only entries light up by the longest matching address (#/hr/me is My HR, #/hr/... is HR); then Home is not lit
    const hash = location.hash.replace(/^#\/?/, ""), list = NAV.filter((n) => allowed(n[4]) && (!IC.onPhone() || PHONE_NAV.includes(n[0])) && (!n[5] || (n[5] === "computer" ? IC.computer() : IC.wide())));
    const mine = /^hr\/(me|doc|details)/.test(hash); // my own HR pages belong to My hub, not the HR team screen
    const desk = list.filter((n) => n[5] && !(mine && n[0] === "hr") && (hash === n[0] || hash.startsWith(n[0] + "/"))).sort((a, b) => b[0].length - a[0].length)[0];
    $("nav").innerHTML = '<div class="nav-brand desk-only"><img src="icons/bss-logo.jpg" alt="Bolton Steel Structures Ltd"></div>' +
      list.map(([h, t, ic, names, , d]) => '<a href="#/' + h + '" class="' + [d ? "desk-only" : "", (d ? desk && desk[0] === h : !desk && names.includes(name)) ? "on" : ""].filter(Boolean).join(" ") + '">' + ic + "<span>" + t + "</span></a>").join("");
  }
  // Which permission each screen needs (config.js roles). A screen the role doesn't have goes back to Home.
  function permitted(name, args) {
    if (!roleOf(Data.profile)) return name === ""; // no role set up: nothing but the message on Home
    // the Screens login only ever shows the wall board (21 Nov)
    // ... and, from the board, a job's progress and its drawings, read only (24 Nov)
    if (can("screens")) return name === "board" || name === "" || (name === "workshop" && !!args[0]) || name === "view";
    if (IC.onPhone() && !onPhoneScreen(name, args)) return false;
    if (name === "board") return can("board");
    if (name === "workshop") return can("workshop");
    if (name === "hours") return can("ws-hours") || can("ws-hours-team");
    if (name === "hours-team") return can("ws-hours-team");
    if (name === "weld") return can("weld") || can("weld-admin");
    if (name === "weld-cert") return can("weld") || can("weld-admin");
    if (name === "weld-check") return can("weld") || can("weld-admin");
    if (name === "equip") return can("equip-review") || can("equip-check");
    if (name === "wire") return IC.Wire.canView();
    if (name === "inspect") return can("equip-review") || can("equip-check");
    if (name === "ws-perf") return can("ws-performance");
    if (name === "diary") return can("diary");
    if (name === "queries") return can("drawings") || can("workshop");
    if (name === "help") return true;
    if (name === "deliveries" || name === "delivery" || name === "run" || name === "stop") return can("deliver") || can("deliver-all");
    if (name === "view") return can("drawings") || can("workshop") || ((can("deliver") || can("deliver-all")) && args[0] === "_deliveries");
    if (["jobs", "job", "project"].includes(name)) return can("drawings");
    if (["qa", "snag", "register"].includes(name)) return can("qa");
    if (name === "forms") return anyForm();
    if (name === "form-new") return args[0] === "rams" ? can("rams") : can("form:" + args[0]) && (args[0] !== "wscheck" || can("workshop") || can("equip-check"));
    if (name === "toolbox") return can("form:toolbox");
    if (name === "plant") return can("form:plant");
    if (["leave", "leave-new"].includes(name)) return can("leave");
    if (["expenses", "expense", "expense-new", "expense-mileage"].includes(name)) return can("expenses");
    if (name === "time") return can("time");
    if (["cards", "card-new"].includes(name)) return can("cards");
    if (name === "manager" || name === "skills") return can("manager");
    if (name === "hr") return can("hr");
    if (name === "admin") return can("app-admin");
    if (name === "week") return can("week");
    if (name === "model") return can("model");
    return true;
  }

  // The screens a phone opens ( 9 Dec); the role must still allow each one (permitted, below).
  function onPhoneScreen(name, args) {
    const a = args[0] || "";
    if (["", "me", "help", "welcome", "time", "leave-new", "expense", "expense-new", "expense-mileage", "cards", "card", "card-new", "forms", "form"].includes(name)) return true;
    if (name === "notices") return a !== "new";
    if (name === "leave" || name === "expenses") return a !== "team";
    if (name === "hr") return ["me", "doc", "details"].includes(a);
    if (name === "form-new") return ["rams", "powra", "ppe"].includes(a);
    return false;
  }

  function route() {
    closeViewer(); window.scrollTo(0, 0); $("main").scrollTop = 0; // the page itself never scrolls: only main does (see app.css, app shell)
    const parts = location.hash.replace(/^#\/?/, "").split("/"), name = parts[0] || "", args = parts.slice(1);
    // new-starter onboarding link: works without signing in (HR, 23 Nov)
    if (name === "join") { $("sheet").hidden = true; IC.HR.join(args).catch((e) => { console.error(e); $("main").innerHTML = '<div class="empty">Something went wrong: ' + esc(e.message) + "</div>"; }); return; }
    if (!S.user) { viewSignIn(); return; }
    drawNav(name);
    $("sheet").hidden = true;
    if (!permitted(name, args)) {
      const tablet = IC.onPhone() && !onPhoneScreen(name, args);
      toast(tablet ? "That's on the tablet, not the phone" : "That isn't part of your role in the app"); location.hash = "#/"; return;
    }
    if (name === "" && can("screens")) location.replace("#/board");
    else if (name === "") viewHome();
    else if (name === "jobs") viewJobs(args).catch((e) => console.error(e));
    else if (name === "project" && args[0]) viewProject(args);
    else if (name === "job" && args[0]) viewJob(decodeURIComponent(args[0]), args[1] || "");
    else if (name === "view" && args[0]) viewFile(decodeURIComponent(args[0]), decodeURIComponent(args.slice(1).join("/")));
    else if (IC.routes[name]) Promise.resolve(IC.routes[name](args)).catch((e) => { console.error(e); $("main").innerHTML = '<div class="empty">Something went wrong: ' + esc(e.message) + "</div>"; });
    else location.hash = "#/";
  }
  IC.refreshView = route;

  async function start() {
    // back to the screen before, or Home when the app was opened on this screen (a link, a refresh)
    let moves = 0;
    window.addEventListener("hashchange", () => { moves++; });
    $("btnBack").onclick = () => (moves > 0 ? history.back() : (location.hash = "#/"));
    $("btnRefresh").onclick = () => refresh();
    $("btnMenu").onclick = accountSheet;
    window.addEventListener("hashchange", route);
    window.addEventListener("online", () => refresh());
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refresh(); });
    if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
    try { D.saved = new Set(await Store.keys()); } catch (e) { /* storage blocked */ }
    IC.loadBankHolidays();

    let signedIn = false, initFailed = false;
    try { signedIn = await Src.init(); } catch (e) { console.warn(e); initFailed = true; }
    if (!signedIn && !initFailed) { S.user = null; LS.set("user", null); route(); return; }
    if (initFailed && S.user) status("Working offline. Sign-in will be checked when you have signal.");
    if (signedIn) { try { S.user = await Src.user(); LS.set("user", S.user); } catch (e) { console.warn(e); } }
    if (!S.user) { route(); return; }
    $("btnRefresh").hidden = false; $("btnMenu").hidden = false;
    await Data.loadProfile(S.user);
    if (IC.SB && IC.Supa.needsPassword) setPasswordSheet();
    if (!S.manifest) { try { S.manifest = await Src.manifest(); LS.set("manifest", S.manifest); } catch (e) { /* offline */ } }
    route();
    refresh();
  }

  start();
})();
