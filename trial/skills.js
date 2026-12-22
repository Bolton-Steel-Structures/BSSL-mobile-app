/* iCONSTRUCTE Site: training and skills matrix ( 15 Dec 2026; roadmap G13, ISO 9001 7.2 competence).
 * One screen in Manager tools for the three records BSS keeps on paper and in Excel today:
 *  - Skills: the "Skills matrix - competence" sheet for each person (QF07.3 Fabrication, QP04/3 Site erection),
 *    20 skills graded 0 Untrained, 1 Under training (supervision required), 2 Trained (no supervision required),
 *    3 Highly trained (can train others), or N/A. Reviewed once a year by the manager or supervisor, who signs it off;
 *    every review is kept, so the history on the old sheets carries on. A review over 12 months old is flagged.
 *  - Training: the courses on QF07-4 Workshop Training Matrix (completed date; renewed after the course's number of
 *    years). Site tickets (QF07-5 Site Training matrix: CSCS, IPAF, PASMA …) are the competency cards each operative keeps
 *    in My cards, so they are not typed twice; the QF07-5 workbook can be imported into those cards.
 *  - Welders: the Workshop Welding Matrix (fillet, butt, site): a welder's qualification stays valid while their
 *    employer confirms every 6 months that they have welded in the range of the qualification
 *    (BS EN ISO 9606-1 clause 9.2). Each confirmation is recorded with who confirmed it.
 * The QF07-4 and QF07-5 workbooks can be imported (names matched to the team) and the whole matrix exported to Excel.
 * Personal data: only managers see it (the same rule as Manager tools); the API keeps each manager to their own team.
 */
(function () {
  "use strict";
  const { $, esc, fmtDate, isoDate, parseDate, Data, setBar, route, toast, sheet, can, LS, DEMO } = IC;

  // ---------------------------------------------------------------- the forms (from BSS's own sheets)
  const SECTIONS = {
    fab: { name: "Fabrication", form: "QF07.3", skills: ["Health & safety", "Working from drawings", "Measurement", "Handling materials & marking", "Gas cutting", "Plasma cutting",
      "Hand drill", "Drill line", "Small GEKA punch & crop", "GEKA punch & crop", "Welding", "Coded welding", "Grinding", "Fettling", "Painting", "Fork lift truck", "Loading",
      "Working on own", "Working with others", "ISO 9001 awareness"] },
    erect: { name: "Site erection", form: "QP04/3", skills: ["Drawing interpretation", "Measuring", "Drilling", "MMA welding (stick)", "Gas cutting", "Removal of old structure",
      "Assembling structures", "Erecting structures", "Touching up paintwork", "Snagging", "Brinksman", "Job cards", "Supervision of staff", "Decision making", "Cherry pickers",
      "Scissor lifts", "Scaffold tower use", "Driving", "Health & safety awareness", "ISO 9001 awareness"] }
  };
  const GRADES = [["0", "Untrained"], ["1", "Under training", "Supervision required"], ["2", "Trained", "No supervision required"], ["3", "Highly trained", "Can train others"]];
  const REVIEW_MONTHS = 12;
  // QF07-4 Workshop Training Matrix; years = "How many years until renewal" (0: no renewal)
  const COURSES = [["Pendant crane", 3], ["NVQ Level 3 fabricating steel", 0], ["RWC training", 0], ["Abrasive wheel", 3], ["Manual handling", 3], ["Fire marshal", 3],
    ["First aid", 3], ["Visual inspection", 0], ["Forklift", 3]];
  const WELD_SCOPES = ["Fillet welds", "Butt welds", "Site welding"];
  const CONFIRM_MONTHS = 6, SOON_DAYS = 30;

  const today = () => isoDate(new Date());
  const addMonths = (iso, m) => { const d = parseDate(iso); const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + m); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return isoDate(d); };
  const daysTo = (iso) => Math.round((parseDate(iso) - parseDate(today())) / 864e5);
  const short = (iso) => (iso ? parseDate(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "");
  // in date / due soon / overdue, for a due date
  const dueState = (due, soon) => { if (!due) return { cls: "", label: "No renewal" }; const n = daysTo(due);
    return n < 0 ? { cls: "declined", label: "Overdue since " + fmtDate(due), n } : n <= (soon || SOON_DAYS) ? { cls: "pending", label: "Due " + fmtDate(due), n } : { cls: "approved", label: "Due " + fmtDate(due), n }; };
  const sectionFor = (p) => (/workshop|fabricator|welder/i.test(p.role || "") && !/operative/i.test(p.role || "") ? "fab" : "erect");

  // ---------------------------------------------------------------- data
  async function load() {
    if (DEMO) await seedDemo();
    const team = (await Data.team()).slice().sort((a, b) => a.name.localeCompare(b.name));
    const emails = new Set(team.map((p) => p.email)), mine = (r) => emails.has(r.user);
    const [reviews, training, welds, cards] = await Promise.all(["skillreview", "training", "weldcont", "cards"].map((k) => Data.list(k, "team")));
    return { team, reviews: reviews.filter(mine).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
      training: training.filter((t) => mine(t) && t.status !== "removed"), welds: welds.filter((w) => mine(w) && w.status !== "removed"),
      cards: cards.filter((c) => mine(c) && IC.Cards.live(c)) };
  }
  const lastReview = (d, email, sec) => d.reviews.find((r) => r.user === email && (!sec || r.section === sec));
  const reviewState = (r) => (!r ? { cls: "declined", label: "Never reviewed" } : dueState(addMonths(r.date, REVIEW_MONTHS), 45));
  const trainDue = (t) => (t.renewYears ? addMonths(t.completed, 12 * t.renewYears) : "");
  const latestTraining = (d, email, course) => d.training.filter((t) => t.user === email && t.course === course).sort((a, b) => b.completed.localeCompare(a.completed))[0];
  const weldLast = (w) => (w.confirmations || []).map((c) => c.date).concat(w.start ? [w.start] : []).sort().pop() || "";
  const weldDue = (w) => (weldLast(w) ? addMonths(weldLast(w), CONFIRM_MONTHS) : "");

  // Counts for Manager tools: reviews overdue, training due or overdue, welder confirmations due
  async function summary() {
    const d = await load();
    const rev = d.team.filter((p) => { const r = lastReview(d, p.email); return !r || reviewState(r).cls !== "approved"; }).length;
    const tr = d.team.reduce((n, p) => n + COURSES.filter(([c]) => { const t = latestTraining(d, p.email, c); return t && trainDue(t) && daysTo(trainDue(t)) <= SOON_DAYS; }).length, 0);
    const wc = d.welds.filter((w) => !w.finished && dueState(weldDue(w)).cls !== "approved").length;
    return { rev, tr, wc, total: rev + tr + wc };
  }

  // ---------------------------------------------------------------- the matrix
  async function viewMatrix(tab) {
    tab = ["skills", "training", "welders"].includes(tab) ? tab : LS.get("skillsTab", "skills"); LS.set("skillsTab", tab);
    setBar("Training and skills matrix", "Your team · ISO 9001 7.2", true);
    const d = await load(), s = await summary();
    const tabs = '<div class="tabs" id="skTabs">' + [["skills", "Skills"], ["training", "Training"], ["welders", "Welders"]].map(([k, t]) => '<a href="#/skills/' + k + '"' + (k === tab ? ' class="on"' : "") + ">" + t + "</a>").join("") + "</div>";
    const stats = '<div class="stats"><div><b>' + s.rev + '</b><span>skills reviews due</span></div><div><b>' + s.tr + '</b><span>training renewals due</span></div><div><b>' + s.wc + "</b><span>welder 6-month checks due</span></div></div>";
    const tools = '<div class="row" style="flex-wrap:wrap;gap:8px;margin-top:12px"><button class="btn" id="skExport">Export to Excel</button><label class="btn" id="skImpL">Import QF07-4 / QF07-5 (.xlsx)<input type="file" id="skImport" accept=".xlsx" multiple hidden></label>' +
      '<a class="btn" href="#/manager/cards">Site tickets (cards)</a></div>';
    let body = "";
    if (!d.team.length) body = '<div class="empty small">No one in your team yet.</div>';
    else if (tab === "skills") body = skillsTable(d);
    else if (tab === "training") body = trainingTable(d);
    else body = weldersList(d);
    $("main").innerHTML = stats + tabs + body + tools;
    $("skExport").onclick = () => exportXlsx(d);
    $("skImport").onchange = (ev) => { const files = [...ev.target.files]; ev.target.value = ""; importFiles(files, d); };
    if (tab === "skills") {
      const sel = $("skSec"); if (sel) sel.onchange = () => { LS.set("skillsSec", sel.value); IC.refreshView(); };
    }
    if (tab === "training") document.querySelectorAll("[data-tr]").forEach((el) => (el.onclick = (ev) => { ev.preventDefault(); const [email, ci] = el.dataset.tr.split("|"); editTraining(d, email, COURSES[Number(ci)][0]); }));
    if (tab === "welders") {
      document.querySelectorAll("[data-wc]").forEach((el) => (el.onclick = () => confirmWelder(d, el.dataset.wc)));
      document.querySelectorAll("[data-wh]").forEach((el) => (el.onclick = () => welderHistory(d, el.dataset.wh)));
      $("wcAdd").onclick = () => addWelder(d);
    }
  }

  function skillsTable(d) {
    const sec = LS.get("skillsSec", "") || (d.team.filter((p) => sectionFor(p) === "fab").length > d.team.length / 2 ? "fab" : "erect"), S = SECTIONS[sec];
    const people = d.team.filter((p) => sectionFor(p) === sec || lastReview(d, p.email, sec));
    const others = d.team.filter((p) => !people.includes(p));
    const cell = (g) => (g == null || g === "" ? "<td></td>" : g === "na" ? '<td class="sk na">N/A</td>' : '<td class="sk g' + g + '">' + g + "</td>");
    return '<label class="fl">Section<select id="skSec">' + Object.entries(SECTIONS).map(([k, v]) => '<option value="' + k + '"' + (k === sec ? " selected" : "") + ">" + esc(v.name + " (" + v.form + ")") + "</option>").join("") + "</select></label>" +
      '<div class="legend sk-legend">' + GRADES.map(([g, t, n]) => '<span class="g' + g + '"><b>' + g + "</b> " + esc(t) + (n ? " (" + esc(n.toLowerCase()) + ")" : "") + "</span>").join("") + "</div>" +
      '<div class="scroll-x"><table class="tbl cards-m skm"><thead><tr><th>Name</th><th>Reviewed</th>' + S.skills.map((k, i) => '<th title="' + esc(k) + '"><span class="vh">' + (i + 1) + ". " + esc(k) + "</span></th>").join("") + "</tr></thead><tbody>" +
      people.map((p) => { const r = lastReview(d, p.email, sec), st = reviewState(r);
        return '<tr><td><a href="#/skills/review/' + encodeURIComponent(p.email) + "/" + sec + '">' + esc(p.name) + '</a></td><td class="cc ' + st.cls + '"><a href="#/skills/review/' + encodeURIComponent(p.email) + "/" + sec + '">' + (r ? esc(short(r.date)) + " " + esc(r.initials || "") : "Never") + "</a></td>" +
          S.skills.map((_, i) => cell(r ? r.grades[i] : null)).join("") + "</tr>"; }).join("") +
      "</tbody></table></div>" +
      '<p class="small">Tap a name to review their skills. Reviews are due every ' + REVIEW_MONTHS + " months; red is overdue or never reviewed.</p>" +
      (others.length ? '<div class="small">Also in your team: ' + others.map((p) => '<a href="#/skills/review/' + encodeURIComponent(p.email) + "/" + sec + '">' + esc(p.name) + "</a>").join(", ") + "</div>" : "");
  }

  function trainingTable(d) {
    const cell = (p, ci) => { const t = latestTraining(d, p.email, COURSES[ci][0]);
      if (!t) return '<td class="cc"><a href="#" data-tr="' + esc(p.email + "|" + ci) + '" aria-label="Add ' + esc(COURSES[ci][0]) + " for " + esc(p.name) + '">+</a></td>';
      if (t.na) return '<td class="cc"><a href="#" data-tr="' + esc(p.email + "|" + ci) + '">N/A</a></td>';
      const due = trainDue(t), st = due ? dueState(due) : { cls: "approved" };
      return '<td class="cc ' + st.cls + '"><a href="#" data-tr="' + esc(p.email + "|" + ci) + '">' + esc(short(t.completed)) + (due ? '<span class="small">→ ' + esc(short(due)) + "</span>" : "") + "</a></td>"; };
    return '<div class="legend"><span class="approved">In date</span><span class="pending">Renewal due within ' + SOON_DAYS + ' days</span><span class="declined">Overdue</span></div>' +
      '<div class="scroll-x"><table class="tbl cards-m trm"><thead><tr><th>Name</th>' + COURSES.map(([c, y]) => "<th>" + esc(c) + '<span class="small">' + (y ? "every " + y + " yrs" : "no renewal") + "</span></th>").join("") + "</tr></thead><tbody>" +
      d.team.map((p) => "<tr><td>" + esc(p.name) + "</td>" + COURSES.map((_, ci) => cell(p, ci)).join("") + "</tr>").join("") + "</tbody></table></div>" +
      '<p class="small">Each cell shows the date the course was completed and when it\'s due again. Tap a cell to record a course. Site tickets (CSCS, IPAF, PASMA, slinger / signaller …) are kept in <a href="#/manager/cards">competency cards</a>.</p>';
  }

  function weldersList(d) {
    const group = (scope) => { const list = d.welds.filter((w) => w.scope === scope).sort((a, b) => (a.finished ? 1 : 0) - (b.finished ? 1 : 0) || a.userName.localeCompare(b.userName));
      return '<div class="section-h">' + esc(scope) + " (" + list.filter((w) => !w.finished).length + ")</div>" + (list.length ? list.map((w) => {
        const due = weldDue(w), st = w.finished ? { cls: "", label: "Finished " + fmtDate(w.finished) } : dueState(due);
        return '<div class="req' + (w.finished ? " dim" : "") + '"><div><b>' + esc(w.userName) + '</b><div class="small">' + esc([w.start ? "Qualified " + fmtDate(w.start) : "", weldLast(w) && weldLast(w) !== w.start ? "last confirmed " + fmtDate(weldLast(w)) : "", w.process].filter(Boolean).join(" · ")) +
          '</div><button class="btn sm link" data-wh="' + esc(w.id) + '">History (' + (w.confirmations || []).length + ")</button></div>" +
          '<div class="req-r"><span class="pill ' + st.cls + '">' + esc(st.label) + "</span>" + (w.finished ? "" : '<button class="btn sm go" data-wc="' + esc(w.id) + '">Confirm 6 months</button>') + "</div></div>";
      }).join("") : '<div class="empty small">None.</div>'); };
    return '<p class="small">Every 6 months, confirm each welder has welded within the range of their qualification (BS EN ISO 9606-1, 9.2). Confirmations are due 6 months after the last one.</p>' +
      WELD_SCOPES.map(group).join("") + '<button class="btn block" id="wcAdd">Add a welder</button>';
  }

  // ---------------------------------------------------------------- skills review (one person, one section)
  async function viewReview(email, sec) {
    const d = await load(), p = d.team.find((x) => x.email === email);
    if (!p) { location.hash = "#/skills"; return; }
    sec = SECTIONS[sec] ? sec : sectionFor(p);
    const S = SECTIONS[sec], hist = d.reviews.filter((r) => r.user === email && r.section === sec), last = hist[0];
    setBar(p.name, S.name + " skills · " + S.form, true);
    const grades = last ? last.grades.slice() : S.skills.map(() => "");
    $("main").innerHTML = '<div class="card"><div class="kv"><div><span>Job title</span><b>' + esc(p.role || "") + "</b></div><div><span>Section</span><b>" + esc(S.name) + "</b></div><div><span>Last reviewed</span><b>" +
      (last ? esc(fmtDate(last.date) + " by " + last.reviewedBy) : "Never") + "</b></div></div></div>" +
      (sec === sectionFor(p) ? "" : '<div class="small">Reviewing against the ' + esc(S.name) + " sheet.</div>") +
      '<div class="small sk-key">' + GRADES.map(([g, t, n]) => "<b>" + g + "</b> " + esc(t) + (n ? " (" + esc(n.toLowerCase()) + ")" : "")).join(" · ") + "</div>" +
      '<form class="frm" id="skForm" novalidate>' + S.skills.map((k, i) => '<div class="sk-row"><span>' + (i + 1) + ". " + esc(k) + '</span><div class="seg" role="group" aria-label="' + esc(k) + '">' +
        ["0", "1", "2", "3", "na"].map((g) => '<button type="button" data-i="' + i + '" data-g="' + g + '"' + (String(grades[i]) === g ? ' class="on"' : "") + ">" + (g === "na" ? "N/A" : g) + "</button>").join("") + "</div></div>").join("") +
      '<div class="row"><label class="fl">Date reviewed<input type="date" id="skDate" value="' + today() + '" max="' + today() + '"></label><label class="fl">Reviewed by<input id="skBy" value="' + esc(Data.profile.name) + '" readonly></label></div>' +
      '<label class="fl">Notes (training planned, next steps)<textarea id="skNote" rows="2"></textarea></label><div class="err" id="skErr" hidden></div>' +
      '<button type="submit" class="btn primary block">Sign off review</button></form>' +
      '<div class="section-h">Earlier reviews (' + hist.length + ")</div>" + (hist.length ? '<div class="scroll-x"><table class="tbl cards-m skm"><thead><tr><th>Date</th><th>By</th>' + S.skills.map((_, i) => "<th>" + (i + 1) + "</th>").join("") + "</tr></thead><tbody>" +
        hist.map((r) => "<tr><td>" + esc(short(r.date)) + "</td><td>" + esc(r.initials || r.reviewedBy) + "</td>" + r.grades.map((g) => (g === "na" ? '<td class="sk na">N/A</td>' : g === "" || g == null ? "<td></td>" : '<td class="sk g' + g + '">' + g + "</td>")).join("") + "</tr>" + (r.note ? '<tr><td colspan="' + (S.skills.length + 2) + '" class="small">' + esc(r.note) + "</td></tr>" : "")).join("") + "</tbody></table></div>" : '<div class="empty small">None yet.</div>');
    document.querySelectorAll("#skForm .seg button").forEach((b) => (b.onclick = () => {
      const i = Number(b.dataset.i); grades[i] = b.dataset.g;
      b.parentElement.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b));
    }));
    $("skForm").onsubmit = async (ev) => {
      ev.preventDefault();
      const missing = grades.map((g, i) => (g === "" || g == null ? i + 1 : 0)).filter(Boolean);
      if (missing.length) { $("skErr").hidden = false; $("skErr").textContent = "Grade every skill (or N/A): " + missing.join(", "); return; }
      if (!$("skDate").value) { $("skErr").hidden = false; $("skErr").textContent = "Enter the date reviewed"; return; }
      await Data.save("skillreview", { user: p.email, userName: p.name, section: sec, form: S.form, skills: S.skills.slice(), grades: grades.slice(), date: $("skDate").value,
        reviewedBy: Data.profile.name, initials: Data.profile.name.split(/\s+/).map((x) => x[0]).join("").toUpperCase(), note: $("skNote").value.trim() });
      toast("Review signed off"); location.hash = "#/skills/skills";
    };
  }

  // ---------------------------------------------------------------- training: record a course
  function editTraining(d, email, course) {
    const p = d.team.find((x) => x.email === email), t = latestTraining(d, email, course), years = (COURSES.find((c) => c[0] === course) || [0, 0])[1];
    const hist = d.training.filter((x) => x.user === email && x.course === course).sort((a, b) => b.completed.localeCompare(a.completed));
    const sh = sheet("<h3>" + esc(course) + "</h3><div class=\"small\">" + esc(p.name) + "</div>" +
      (hist.length ? '<div class="kv">' + hist.map((x) => "<div><span>" + (x.na ? "Not needed" : "Completed " + esc(fmtDate(x.completed))) + "</span><b>" + esc(x.na ? "" : trainDue(x) ? "due " + fmtDate(trainDue(x)) : "no renewal") + "</b></div>").join("") + "</div>" : "") +
      '<div class="row"><label class="fl">Completed<input type="date" id="trDone" max="' + today() + '"></label><label class="fl">Renew every (years)<input type="number" id="trYrs" min="0" max="10" value="' + (t && t.renewYears != null ? t.renewYears : years) + '"></label></div>' +
      '<label class="fl">Provider / certificate no. (optional)<input id="trRef"></label><div class="err" id="trErr" hidden></div>' +
      '<button class="btn primary block" id="trSave">Save</button>' + (t && t.na ? "" : '<button class="btn block" id="trNa">Not needed for this person</button>') + '<button class="btn block" id="trX">Cancel</button>');
    sh.q("#trX").onclick = () => sh.close();
    if (sh.q("#trNa")) sh.q("#trNa").onclick = async () => { await Data.save("training", { user: p.email, userName: p.name, course, completed: "", na: true, renewYears: 0, recordedBy: Data.profile.name }); sh.close(); toast("Marked not needed"); IC.refreshView(); };
    sh.q("#trSave").onclick = async () => {
      const done = sh.q("#trDone").value; if (!done) { sh.q("#trErr").hidden = false; sh.q("#trErr").textContent = "Enter the date the course was completed"; return; }
      const ref = sh.q("#trRef").value.trim(), yrs = Math.max(0, Number(sh.q("#trYrs").value) || 0);
      await Data.save("training", { user: p.email, userName: p.name, course, completed: done, renewYears: yrs, ref, recordedBy: Data.profile.name });
      sh.close(); toast("Training recorded"); IC.refreshView();
    };
  }

  // ---------------------------------------------------------------- welders: 6-monthly confirmation
  async function confirmWelder(d, id) {
    const w = d.welds.find((x) => x.id === id); if (!w) return;
    const sh = sheet("<h3>Confirm " + esc(w.userName) + "</h3><p class=\"small\">" + esc(w.scope) + ": they have welded within the range of their qualification in the last 6 months.</p>" +
      '<label class="fl">Date<input type="date" id="wcDate" value="' + today() + '" max="' + today() + '"></label><label class="fl">Evidence (optional)<input id="wcEv" placeholder="e.g. job 2672/006, VT passed"></label>' +
      '<button class="btn primary block" id="wcGo">Confirm</button><button class="btn block" id="wcFin">They\'ve finished (left or no longer welding)</button><button class="btn block" id="wcX">Cancel</button>');
    sh.q("#wcX").onclick = () => sh.close();
    sh.q("#wcGo").onclick = async () => {
      const date = sh.q("#wcDate").value || today();
      w.confirmations = (w.confirmations || []).concat([{ date, by: Data.profile.name, evidence: sh.q("#wcEv").value.trim() }]);
      await Data.save("weldcont", w); sh.close(); toast("Confirmed until " + fmtDate(addMonths(date, CONFIRM_MONTHS))); IC.refreshView();
    };
    sh.q("#wcFin").onclick = async () => { w.finished = sh.q("#wcDate").value || today(); await Data.save("weldcont", w); sh.close(); toast("Marked finished"); IC.refreshView(); };
  }
  function welderHistory(d, id) {
    const w = d.welds.find((x) => x.id === id); if (!w) return;
    const sh = sheet("<h3>" + esc(w.userName) + "</h3><div class=\"small\">" + esc(w.scope) + "</div><div class=\"kv\">" + (w.start ? "<div><span>Qualified</span><b>" + esc(fmtDate(w.start)) + "</b></div>" : "") +
      (w.confirmations || []).slice().sort((a, b) => b.date.localeCompare(a.date)).map((c) => "<div><span>Confirmed " + esc(fmtDate(c.date)) + "</span><b>" + esc([c.by, c.evidence].filter(Boolean).join(" · ")) + "</b></div>").join("") + "</div>" +
      '<button class="btn block" id="whX">Close</button>');
    sh.q("#whX").onclick = () => sh.close();
  }
  function addWelder(d) {
    const sh = sheet('<h3>Add a welder</h3><label class="fl">Welder<select id="awP">' + d.team.map((p) => '<option value="' + esc(p.email) + '">' + esc(p.name) + "</option>").join("") + "</select></label>" +
      '<label class="fl">Matrix<select id="awS">' + WELD_SCOPES.map((s) => "<option>" + esc(s) + "</option>").join("") + "</select></label>" +
      '<label class="fl">Date qualified (test date)<input type="date" id="awD" max="' + today() + '"></label><label class="fl">Process / range (optional)<input id="awR" placeholder="e.g. 135 P FW FM1 S t10 PB ml"></label>' +
      '<div class="err" id="awErr" hidden></div><button class="btn primary block" id="awGo">Add</button><button class="btn block" id="awX">Cancel</button>');
    sh.q("#awX").onclick = () => sh.close();
    sh.q("#awGo").onclick = async () => {
      const p = d.team.find((x) => x.email === sh.q("#awP").value), scope = sh.q("#awS").value;
      if (!sh.q("#awD").value) { sh.q("#awErr").hidden = false; sh.q("#awErr").textContent = "Enter the date they qualified"; return; }
      if (d.welds.some((w) => w.user === p.email && w.scope === scope && !w.finished)) { sh.q("#awErr").hidden = false; sh.q("#awErr").textContent = p.name + " is already on the " + scope.toLowerCase() + " matrix"; return; }
      await Data.save("weldcont", { user: p.email, userName: p.name, scope, start: sh.q("#awD").value, process: sh.q("#awR").value.trim(), confirmations: [] });
      sh.close(); toast("Added"); IC.refreshView();
    };
  }

  // ---------------------------------------------------------------- Excel out: the same layout as the paper and Excel sheets
  function exportXlsx(d) {
    const sheets = Object.entries(SECTIONS).map(([k, S]) => ({ name: "Skills " + S.name, widths: [24, 12, 10].concat(S.skills.map(() => 6)),
      rows: [["Employee", "Reviewed", "By"].concat(S.skills.map((s, i) => i + 1 + ". " + s))].concat(d.team.map((p) => { const r = lastReview(d, p.email, k); return r ? [p.name, r.date, r.initials || r.reviewedBy].concat(r.grades.map((g) => (g === "na" ? "N/A" : Number(g)))) : null; }).filter(Boolean))
        .concat([[], ["0 = Untrained, 1 = Under training (supervision required), 2 = Trained (no supervision required), 3 = Highly trained (can train others)"]]) }));
    sheets.push({ name: "Workshop Training Matrix", widths: [24].concat(COURSES.flatMap(() => [12, 12])),
      rows: [["Employees"].concat(COURSES.flatMap(([c]) => [c + " completed", c + " renew by"]))].concat(d.team.map((p) => [p.name].concat(COURSES.flatMap(([c]) => { const t = latestTraining(d, p.email, c); return !t ? ["", ""] : t.na ? ["N/A", "N/A"] : [t.completed, trainDue(t) || "No renewal"]; }))))
        .concat([["How many years until renewal"].concat(COURSES.flatMap(([, y]) => ["", y || ""]))]) });
    const wr = [["Matrix", "Employee", "Qualified", "Confirmations (date, by)", "Last confirmed", "Next due", "Finished"]];
    WELD_SCOPES.forEach((s) => d.welds.filter((w) => w.scope === s).forEach((w) => wr.push([s, w.userName, w.start || "", (w.confirmations || []).map((c) => c.date + " " + c.by).join("; "), weldLast(w), w.finished ? "" : weldDue(w), w.finished || ""])));
    sheets.push({ name: "Welding Matrix", widths: [14, 24, 12, 60, 14, 12, 12], rows: wr });
    const types = [...new Set(d.cards.map(IC.Cards.name))].sort();
    sheets.push({ name: "Site tickets (cards)", widths: [24].concat(types.map(() => 14)), rows: [["Employee"].concat(types)].concat(d.team.map((p) => [p.name].concat(types.map((t) => { const c = d.cards.filter((x) => x.user === p.email && IC.Cards.name(x) === t).sort((a, b) => (b.expiry || "").localeCompare(a.expiry || ""))[0]; return c ? c.expiry || "Held" : ""; })))) });
    const a = document.createElement("a"); a.href = URL.createObjectURL(IC.Xlsx.build(sheets)); a.download = "Training and skills matrix " + today() + ".xlsx"; document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------------------------------------------------------------- Excel in: QF07-4 (welding + training) and QF07-5 (site tickets)
  const NICK = { andy: "andrew", ste: "steven", stephen: "steven", ben: "benjamin", chris: "christopher", dan: "daniel", danny: "daniel", dave: "david", mick: "michael", mike: "michael", tom: "thomas", rob: "robert", bob: "robert", matt: "matthew", sam: "samuel", jim: "james", tony: "anthony", ollie: "oliver", nathan: "nathan" };
  const normName = (n) => String(n || "").toLowerCase().replace(/[^a-z\s]/g, " ").split(/\s+/).filter(Boolean).map((w, i, a) => (i === 0 && a.length > 1 ? NICK[w] || w : w)).join(" ");
  // Excel dates arrive as serial numbers; the welding matrix also has text like "12-Aug-2025"
  const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  function xlDate(v) {
    if (typeof v === "number" && v > 20000 && v < 80000) { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 864e5); return d.getUTCFullYear() + "-" + IC.pad(d.getUTCMonth() + 1) + "-" + IC.pad(d.getUTCDate()); }
    const m = /^(\d{1,2})[-\/ ]([A-Za-z]{3})[A-Za-z]*[-\/ ](\d{4})$/.exec(String(v || "").trim()); if (m && MON[m[2].toLowerCase()] != null) return m[3] + "-" + IC.pad(MON[m[2].toLowerCase()] + 1) + "-" + IC.pad(Number(m[1]));
    const u = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(v || "").trim()); if (u) return u[3] + "-" + IC.pad(Number(u[2])) + "-" + IC.pad(Number(u[1]));
    return "";
  }
  const isNA = (v) => /^\s*n\/?a\s*$/i.test(String(v == null ? "" : v));
  // QF07-5 column headings to app card types
  function cardFor(h) {
    const t = String(h || "").trim().replace(/\s+/g, " "), l = t.toLowerCase();
    if (/^cscs/.test(l)) return { type: "CSCS" };
    if (/slinger/.test(l)) return { type: "Slinger / signaller" };
    if (/^pasma/.test(l)) return { type: "PASMA" };
    if (/^smsts/.test(l)) return { type: "SMSTS" };
    if (/^sssts/.test(l)) return { type: "SSSTS" };
    if (/asbestos/.test(l)) return { type: "Asbestos awareness" };
    if (/ipaf 3a/.test(l)) return { type: "IPAF", category: "3a+3b" };
    if (/mma welder/.test(l)) return { type: "Welder qualification (BS EN ISO 9606-1)", category: "111 MMA (site)" };
    const fix = { "crane superviser": "Crane supervisor", "apointed person lifting": "Appointed person (lifting)", "health & safety awarenss": "Health & safety awareness", "enviromental awareness": "Environmental awareness", "ipaf mcwp (mast climbing work platforms)": "IPAF MCWP" };
    return { type: "Other", otherType: fix[l] || t.charAt(0).toUpperCase() + t.slice(1) };
  }

  async function importFiles(files, d) {
    const byName = new Map(d.team.map((p) => [normName(p.name), p]));
    const find = (n) => byName.get(normName(n)) || d.team.find((p) => { const a = normName(p.name).split(" "), b = normName(n).split(" "); return a[a.length - 1] === b[b.length - 1] && a[0][0] === b[0][0]; });
    const plan = { training: [], welds: [], cards: [], unmatched: new Set(), read: [] };
    for (const f of files) {
      let sheets; try { sheets = await IC.Admin.readXlsx(f); } catch (e) { toast("Couldn't read " + f.name); continue; }
      for (const [sname, rows] of Object.entries(sheets)) {
        if (/welding matrix/i.test(sname)) {
          let scope = "Fillet welds"; plan.read.push(sname);
          for (const r of rows) {
            const a = String(r[0] || "").trim();
            if (/^fillet/i.test(a)) { scope = "Fillet welds"; continue; } if (/^butt/i.test(a)) { scope = "Butt welds"; continue; } if (/^site welding/i.test(a)) { scope = "Site welding"; continue; }
            if (!a || /^employees|matrix$/i.test(a)) continue;
            const p = find(a); if (!p) { plan.unmatched.add(a.trim()); continue; }
            const conf = []; for (let c = 2; c + 1 < r.length; c += 2) { if (r[c] === true) { const dt = xlDate(r[c + 1]); if (dt) conf.push(dt); } }
            plan.welds.push({ p, scope, start: xlDate(r[1]), confirmations: conf });
          }
        } else if (/training matrix/i.test(sname) && rows.some((r) => r.includes("Completed"))) {
          plan.read.push(sname);
          const hi = rows.findIndex((r) => r.some((v) => /^employees$/i.test(String(v || "").trim()))), head = rows[hi], nameCol = head.findIndex((v) => /^employees$/i.test(String(v || "").trim()));
          const yrsRow = rows.find((r) => r.some((v) => /years until renewal/i.test(String(v || ""))));
          const cols = []; head.forEach((h, c) => { if (c > nameCol && h) cols.push({ c, course: matchCourse(h), yrs: yrsRow ? Number(yrsRow[c + 1]) || Number(yrsRow[c]) || 0 : 0 }); });
          for (const r of rows.slice(hi + 2)) {
            const n = String(r[nameCol] || "").trim(); if (!n || /years until/i.test(n)) continue;
            const p = find(n); if (!p) { plan.unmatched.add(n); continue; }
            for (const col of cols) { const v = r[col.c], done = xlDate(v); const due = xlDate(r[col.c + 1]);
              if (done) plan.training.push({ p, course: col.course, completed: done, renewYears: due && due > done ? Math.round((parseDate(due) - parseDate(done)) / 3.156e10) : col.yrs });
              else if (isNA(v)) plan.training.push({ p, course: col.course, na: true }); }
          }
        } else if (rows.length && rows[0].some((v) => /cscs card number/i.test(String(v || "")))) {
          plan.read.push(sname);
          const head = rows[0];
          for (const r of rows.slice(1)) {
            const n = String(r[1] || "").trim(); if (!n || /date reviewed|office staff/i.test(n)) continue;
            const p = find(n); if (!p) { plan.unmatched.add(n); continue; }
            for (let c = 2; c < head.length; c++) { const ex = xlDate(r[c]); if (!ex) continue; const ct = cardFor(head[c]);
              plan.cards.push(Object.assign({ p, expiry: ex, number: ct.type === "CSCS" ? String(r[0] == null ? "" : r[0]).padStart(8, "0") : "" }, ct)); }
          }
        }
      }
    }
    // only what isn't on record already
    plan.training = plan.training.filter((t) => !d.training.some((x) => x.user === t.p.email && x.course === t.course && (t.na ? x.na : x.completed === t.completed)));
    plan.cards = plan.cards.filter((c) => !d.cards.some((x) => x.user === c.p.email && IC.Cards.name(x) === (c.type === "Other" ? c.otherType : c.type) && x.expiry === c.expiry));
    plan.welds = plan.welds.filter((w) => { const cur = d.welds.find((x) => x.user === w.p.email && x.scope === w.scope); return !cur || w.confirmations.some((dt) => !(cur.confirmations || []).some((c) => c.date === dt)); });
    const n = plan.training.length + plan.cards.length + plan.welds.length;
    if (!plan.read.length) { toast("No QF07-4 or QF07-5 sheets found in that file"); return; }
    const sh = sheet("<h3>Import " + n + " record" + (n === 1 ? "" : "s") + "?</h3><div class=\"kv\"><div><span>Sheets read</span><b>" + esc(plan.read.join(", ")) + "</b></div><div><span>Training courses</span><b>" + plan.training.length + "</b></div><div><span>Welders (6-month checks)</span><b>" + plan.welds.length +
      "</b></div><div><span>Site tickets (cards)</span><b>" + plan.cards.length + "</b></div></div>" +
      (plan.unmatched.size ? '<p class="small">Not in your team in the app, so left out (' + plan.unmatched.size + "): " + esc([...plan.unmatched].join(", ")) + ". Add them in App admin › People, then import again; nothing is doubled.</p>" : "") +
      (plan.cards.length ? '<p class="small">Imported tickets have no photo yet: each person adds the photos in My cards, and a manager ticks "seen the original".</p>' : "") +
      (n ? '<button class="btn primary block" id="imGo">Import</button>' : '<p class="small">Everything in the file is already on record.</p>') + '<button class="btn block" id="imX">' + (n ? "Cancel" : "Close") + "</button>");
    sh.q("#imX").onclick = () => sh.close();
    if (sh.q("#imGo")) sh.q("#imGo").onclick = async () => {
      sh.q("#imGo").disabled = true;
      for (const t of plan.training) await Data.save("training", { user: t.p.email, userName: t.p.name, course: t.course, completed: t.completed || "", na: !!t.na, renewYears: t.renewYears || 0, recordedBy: Data.profile.name, source: "QF07-4 import" });
      for (const w of plan.welds) { const cur = d.welds.find((x) => x.user === w.p.email && x.scope === w.scope);
        if (cur) { cur.confirmations = (cur.confirmations || []).concat(w.confirmations.filter((dt) => !(cur.confirmations || []).some((c) => c.date === dt)).map((dt) => ({ date: dt, by: "QF07-4 import" }))); await Data.save("weldcont", cur); }
        else await Data.save("weldcont", { user: w.p.email, userName: w.p.name, scope: w.scope, start: w.start, process: "", confirmations: w.confirmations.map((dt) => ({ date: dt, by: "QF07-4 import" })), source: "QF07-4 import" }); }
      for (const c of plan.cards) await Data.save("cards", { user: c.p.email, userName: c.p.name, type: c.type, otherType: c.otherType || "", category: c.category || "", number: c.number, expiry: c.expiry, photos: [], status: "current", source: "QF07-5 import" });
      sh.close(); toast("Imported " + n + " record" + (n === 1 ? "" : "s")); IC.refreshView();
    };
  }
  function matchCourse(h) {
    const l = String(h).toLowerCase();
    const hit = COURSES.find(([c]) => { const k = c.toLowerCase().split(" ")[0]; return l.includes(k) || (k === "nvq" && /nvq/.test(l)) || (c === "Manual handling" && /man[ua]+[le]+ handling/.test(l)) || (c === "Fire marshal" && /fire marsh/.test(l)); });
    return hit ? hit[0] : String(h).trim();
  }

  // ---------------------------------------------------------------- demo (fictional records for the sample team), added once
  let seeding = null;
  function seedDemo() { return (seeding = seeding || seedOnce()); }
  async function seedOnce() {
    if (LS.get("demoSeededSkills", 0) === 1) return;
    const team = await Data.team(); if (!team.length) return;
    const put = (kind, rec) => IC.Store.put({ key: kind + ":" + rec.id, kind, rec: Object.assign({ createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }, rec) }, "records");
    const ago = (m, dd) => { const x = new Date(); x.setMonth(x.getMonth() - m); x.setDate(x.getDate() - (dd || 0)); return isoDate(x); };
    const by = (p) => p && p.name;
    const g = (s) => s.split("").map((c) => (c === "n" ? "na" : c));
    for (const p of team) {
      const sec = sectionFor(p), id = (k) => "demo-" + k + "-" + p.email;
      // a fabricator graded like a real QF07.3 sheet (some 0s, under training on plasma / drill), a supervisor highly trained,
      // operatives mostly trained; one never reviewed, one overdue
      const grades = sec === "fab" ? (/supervisor/i.test(p.role) ? g("33333233233333323333") : g("22221212202122000021"))
        : /supervisor/i.test(p.role) ? g("33333333332233333323") : /welder/i.test(p.role) ? g("22232222221n00222n22") : g("22121222221n00222n21");
      if (p.name !== "Lee Hart") await put("skillreview", { id: id("rev"), user: p.email, userName: p.name, section: sec, form: SECTIONS[sec].form, skills: SECTIONS[sec].skills.slice(), grades,
        date: p.name === "Sam Khan" ? ago(14) : ago(3), reviewedBy: "Alex Morgan", initials: "LP", note: "" });
      if (sec === "fab") {
        await put("training", { id: id("tr1"), user: p.email, userName: p.name, course: "Pendant crane", completed: ago(35, 20), renewYears: 3, recordedBy: by(team[0]) });
        await put("training", { id: id("tr2"), user: p.email, userName: p.name, course: "Abrasive wheel", completed: ago(19), renewYears: 3, recordedBy: by(team[0]) });
        await put("training", { id: id("tr3"), user: p.email, userName: p.name, course: "Manual handling", completed: ago(15), renewYears: 3, recordedBy: by(team[0]) });
        await put("training", { id: id("tr4"), user: p.email, userName: p.name, course: "Forklift", completed: "", na: true, renewYears: 0, recordedBy: by(team[0]) });
        await put("weldcont", { id: id("wf"), user: p.email, userName: p.name, scope: "Fillet welds", start: ago(22), process: "135 P FW", confirmations: [{ date: ago(16), by: "Paul Shaw" }, { date: ago(10), by: "Paul Shaw" }, { date: ago(4), by: "Paul Shaw" }] });
        if (/fabricator/i.test(p.role)) await put("weldcont", { id: id("wb"), user: p.email, userName: p.name, scope: "Butt welds", start: ago(15), process: "135 P BW", confirmations: [{ date: ago(9), by: "Paul Shaw" }, { date: ago(6, 10), by: "Paul Shaw" }] });
      } else if (/welder/i.test(p.role)) await put("weldcont", { id: id("ws"), user: p.email, userName: p.name, scope: "Site welding", start: ago(21), process: "111 MMA", confirmations: [{ date: ago(15), by: "Alex Morgan" }, { date: ago(9), by: "Alex Morgan" }, { date: ago(3), by: "Alex Morgan" }] });
    }
    LS.set("demoSeededSkills", 1);
  }

  route("skills", async (args) => {
    if (!Data.profile || !Data.profile.isManager) { location.hash = "#/"; return; }
    if (args[0] === "review" && args[1]) return viewReview(decodeURIComponent(args[1]), args[2] || "");
    return viewMatrix(args[0] || "");
  });

  IC.Skills = { SECTIONS, COURSES, GRADES, summary, addMonths, xlDate, normName };
})();
