/* iCONSTRUCTE Site: site diary (30 Nov 2026: "a short diary of each day compiled from logged data and against
 * each task: who's on site, hours worked, plant on site, weather snapshot for AM & PM"). QFC05 Q05.7.
 * iCONSTRUCTE compiles each task's day (SiteDiary.cs) and sends the last 7 days in the manifest's "diaries"; the
 * supervisor adds a short note and confirms the day here. Back to the office: "{job folder}/11 - Instructions & DW
 * Sheets/{yyyy-mm-dd} site diary.json" {jobNumber, date, note, confirmedBy, at}; iCONSTRUCTE saves it and files the
 * diary PDF beside it. Weather: Met Office station observations (contains Met Office data).
 * Feature "diary" (Supervisor, Manager). The phone keeps its own copy of what was sent (LS "diary.<job>.<date>").
 */
(function () {
  "use strict";
  const { $, esc, Data, can, setBar, sheet, toast, fmtDay, isoDate, route, LS, S } = IC;
  const FOLDER = "11 - Instructions & DW Sheets";
  const all = () => (S.manifest && S.manifest.diaries) || [];
  const jobsSeen = () => new Set(IC.viewableJobs().map((j) => j.folder));
  const mine = () => all().filter((d) => jobsSeen().has(d.jobFolder));
  const key = (d) => "diary." + d.jobFolder + "." + d.date;
  const local = (d) => LS.get(key(d), null);
  const confirmed = (d) => !!(d.confirmedAt || (local(d) || {}).confirmedBy);

  function card(d) {
    const people = d.people || [], hrs = people.reduce((a, p) => a + (p.hours || 0), 0);
    return '<a class="tile-row" href="#/diary/' + encodeURIComponent(d.jobFolder) + "/" + d.date + '"><span><b>' + esc(fmtDay(IC.parseDate(d.date)) + " · " + d.jobNumber) + "</b>" +
      '<span class="small">' + esc([d.description, people.length ? people.length + " on site" : "", hrs ? hrs + " h" : "", (d.plant || []).length ? (d.plant || []).length + " plant" : ""].filter(Boolean).join(" · ")) + "</span></span>" +
      '<span class="pill ' + (confirmed(d) ? "ok" : "") + '">' + (confirmed(d) ? "Confirmed" : "To confirm") + "</span>›</a>";
  }

  function viewList(args) {
    const folder = args[0] ? decodeURIComponent(args[0]) : "";
    const list = mine().filter((d) => !folder || d.jobFolder === folder).sort((a, b) => b.date.localeCompare(a.date) || a.jobNumber.localeCompare(b.jobNumber));
    setBar("Site diary", folder ? (IC.jobByFolder(folder) || {}).jobNumber || folder : "Last 7 days", true);
    $("main").innerHTML = (list.length ? list.map(card).join("") : '<div class="empty">No diary days yet.<br><br>A day appears once the task is on the site labour planner or hours are booked to it.</div>') +
      '<p class="small">Compiled by iCONSTRUCTE from the planner, hours booked, plant on hire and deliveries. Weather: Met Office station observations (contains Met Office data).</p>';
  }

  function viewDay(args) {
    const folder = decodeURIComponent(args[0] || ""), date = args[1];
    const d = all().find((x) => x.jobFolder === folder && x.date === date);
    if (!d || !jobsSeen().has(folder)) { location.hash = "#/diary"; return; }
    const l = local(d) || {}, note = l.note != null ? l.note : d.note || "", isConf = confirmed(d);
    setBar(fmtDay(IC.parseDate(d.date)), d.jobNumber + (d.description ? " · " + d.description : ""), true);
    const sec = (h, body) => '<div class="section-h">' + h + "</div>" + body;
    const people = d.people || [], hrs = people.reduce((a, p) => a + (p.hours || 0), 0);
    $("main").innerHTML =
      sec("Weather", '<div class="card"><div class="dl-kv"><span>Morning</span><b>' + esc(d.am || "No reading") + '</b></div><div class="dl-kv"><span>Afternoon</span><b>' + esc(d.pm || "No reading") + "</b></div></div>") +
      sec("Who was on site", '<div class="card">' + (people.length ? people.map((p) => '<div class="dl-kv"><span>' + (p.planned ? "Planned" : "Booked") + "</span><b>" + esc(p.name) + (p.hours != null ? " · " + p.hours + " h" : "") + "</b></div>").join("") + (hrs ? '<div class="dl-kv"><span>Total</span><b>' + hrs + " h</b></div>" : "") : '<p class="small">Nobody planned or booked.</p>') + "</div>") +
      sec("Plant on site", '<div class="card">' + ((d.plant || []).length ? d.plant.map((p) => '<div class="dl-kv"><span>' + (p.hired ? "Hired" : "Owned") + "</span><b>" + esc(p.description + (p.number ? " (" + p.number + ")" : "") + (p.supplier ? " · " + p.supplier : "")) + "</b></div>").join("") : '<p class="small">No plant on hire.</p>') + "</div>") +
      ((d.deliveries || []).length ? sec("Our deliveries", '<div class="card">' + d.deliveries.map((x) => '<div class="dl-kv"><span>' + esc(x.noteNo) + "</span><b>" + esc(x.description + " (" + x.status + ")") + "</b></div>").join("") + "</div>") : "") +
      sec("Your note", '<textarea class="input" id="dyNote" rows="4" placeholder="Delays, instructions, visitors, anything else worth recording">' + esc(note) + "</textarea>") +
      (isConf ? '<p class="small">Confirmed' + (d.confirmedBy || l.confirmedBy ? " by " + esc(l.confirmedBy || d.confirmedBy) : "") + ". Changing the note sends it again.</p>" : "") +
      '<div class="dl-btns">' + (can("form:*") || can("diary") ? '<button class="btn primary block" id="dyConfirm">' + (isConf ? "Send the note again" : "Confirm the day") + "</button>" : "") + "</div>";
    const b = document.getElementById("dyConfirm");
    if (b) b.onclick = async () => {
      const n = $("dyNote").value.trim(), at = new Date().toISOString(), by = (Data.profile || {}).name || "";
      await Data.queueUpload(d.jobFolder + "/" + FOLDER + "/" + d.date + " site diary.json", new Blob([JSON.stringify({ jobNumber: d.jobNumber, date: d.date, note: n, confirmedBy: by, at }, null, 1)], { type: "application/json" }), { kind: "site-diary", jobNumber: d.jobNumber });
      LS.set(key(d), { note: n, confirmedBy: by, at });
      toast(navigator.onLine ? "Diary confirmed and sent" : "Saved: it sends when there's signal");
      viewDay(args);
    };
  }

  // supervisors: yesterday's and today's unconfirmed days on their jobs, from 15:00
  function todos() {
    if (!can("diary")) return [];
    const now = new Date(), t = isoDate(now), y = isoDate(new Date(now.getTime() - 864e5));
    const open = mine().filter((d) => !confirmed(d) && (d.date === y || (d.date === t && now.getHours() >= 15)));
    return open.length ? [{ href: open.length === 1 ? "#/diary/" + encodeURIComponent(open[0].jobFolder) + "/" + open[0].date : "#/diary", title: open.length + " site diar" + (open.length > 1 ? "ies" : "y") + " to confirm", sub: open.map((d) => d.jobNumber + " " + fmtDay(IC.parseDate(d.date))).join(", ") }] : [];
  }

  route("diary", (args) => (args.length >= 2 ? viewDay(args) : viewList(args)));
  IC.Diary = { todos, mine };
})();
