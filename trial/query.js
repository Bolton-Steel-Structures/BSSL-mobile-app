/* iCONSTRUCTE Site: drawing queries (30 Nov 2026: "when the welders are looking at a fabrication drawing, a button
 * for query: we sometimes need additional dimensions or views adding. This process needs to be simplistic as we have
 * varying ability of staff. This applies to all processes for workshop and site").
 *
 * Three taps: Query (on any drawing) → what's needed (four big buttons) → Send. Circling the spot, a note (type or
 * the keyboard's microphone) and a photo are optional. The picture of what they were looking at goes with it.
 * Back to the office: "{job folder}/03 - Assembley Drawings/Queries/{key} marked.jpg", "{key} photo.jpg" (if taken),
 * then "{key} query.json" {key, jobNumber, drawing, reason, note, raisedBy, email, via, at}. iCONSTRUCTE raises a
 * "Drawing query" action for the drawing office (DrawingQueryPublish.cs); the note it's closed with is the answer,
 * which comes back in the manifest's "queries" and shows on the drawing and on the asker's home screen.
 */
(function () {
  "use strict";
  const { $, esc, Data, can, toast, LS, S, fmtDate } = IC;
  const FOLDER = "03 - Assembley Drawings/Queries";
  const REASONS = [
    ["Dimension missing", '<svg viewBox="0 0 24 24"><path d="M3 12h18M3 8v8M21 8v8M7 12l-2-2m2 2-2 2M17 12l2-2m-2 2 2 2"/></svg>'],
    ["Need another view", '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="8" height="8" rx="1"/><rect x="13" y="12" width="8" height="8" rx="1"/><path d="M11 8h5v4"/></svg>'],
    ["Doesn't fit / looks wrong", '<svg viewBox="0 0 24 24"><path d="M12 3 2 21h20L12 3zM12 10v5M12 18v.5"/></svg>'],
    ["Something else", '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14M12 17v.5"/></svg>']
  ];
  const me = () => Data.profile || {};
  const mineKey = (q) => (q.email || "").toLowerCase() === (me().email || "").toLowerCase();
  const sent = () => LS.get("dq.sent", []);
  const fromOffice = () => (S.manifest && S.manifest.queries) || [];
  // the office's list, plus anything this phone sent that the office hasn't listed yet
  function all() {
    const office = fromOffice(), keys = new Set(office.map((q) => q.key));
    return office.concat(sent().filter((q) => !keys.has(q.key)).map((q) => Object.assign({ status: "Sending" }, q)));
  }
  const onDrawing = (folder, name) => all().filter((q) => q.jobFolder === folder && q.drawing === name);
  const stateText = (q) => (q.status === "Answered" ? "Answered" : q.status === "Sending" ? (navigator.onLine === false ? "Sends when there's signal" : "Sent") : "With the office");

  // ---------------------------------------------------------------- the part of the drawing on screen, as a picture
  function snapshot(viewer) {
    const sc = viewer.querySelector("#vScroll"), box = sc.getBoundingClientRect();
    const k = Math.min(2, 1600 / box.width), out = document.createElement("canvas");
    out.width = Math.round(box.width * k); out.height = Math.round(box.height * k);
    const g = out.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, out.width, out.height);
    let L = 1e9, T = 1e9, R = 0, B = 0;
    viewer.querySelectorAll("#vPages canvas, #vPages img").forEach((el) => {
      const r = el.getBoundingClientRect(), sw = (el.width || el.naturalWidth) / r.width, sh = (el.height || el.naturalHeight) / r.height;
      const x0 = Math.max(r.left, box.left), y0 = Math.max(r.top, box.top), x1 = Math.min(r.right, box.right), y1 = Math.min(r.bottom, box.bottom);
      if (x1 <= x0 || y1 <= y0) return;
      try { g.drawImage(el, (x0 - r.left) * sw, (y0 - r.top) * sh, (x1 - x0) * sw, (y1 - y0) * sh, (x0 - box.left) * k, (y0 - box.top) * k, (x1 - x0) * k, (y1 - y0) * k); } catch (e) { /* not drawable */ }
      L = Math.min(L, (x0 - box.left) * k); T = Math.min(T, (y0 - box.top) * k); R = Math.max(R, (x1 - box.left) * k); B = Math.max(B, (y1 - box.top) * k);
    });
    if (R <= L || B <= T) return out;
    const crop = document.createElement("canvas"); crop.width = Math.round(R - L); crop.height = Math.round(B - T);
    crop.getContext("2d").drawImage(out, L, T, crop.width, crop.height, 0, 0, crop.width, crop.height);
    return crop;
  }

  // ---------------------------------------------------------------- raise one
  function start(ctx) {
    const snap = snapshot(ctx.viewer);
    const sh = IC.sheet('<h3>What do you need?</h3><p>' + esc(ctx.file.name) + '</p><div class="dq-reasons">' +
      REASONS.map((r, i) => '<button class="dq-reason" data-r="' + i + '">' + r[1] + "<b>" + esc(r[0]) + "</b></button>").join("") +
      '</div><button class="btn block" data-x>Cancel</button>');
    sh.q("[data-x]").onclick = () => sh.close();
    sh.el.querySelectorAll("[data-r]").forEach((b) => (b.onclick = () => { sh.close(); confirm(ctx, REASONS[+b.dataset.r][0], snap); }));
  }

  function confirm(ctx, reason, snap) {
    let spot = null, photo = null;
    const sh = IC.sheet('<h3>' + esc(reason) + '</h3><p>Tap the drawing to circle the spot. Then press Send.</p>' +
      '<div class="dq-pic"><canvas id="dqPic"></canvas></div>' +
      '<div class="row dq-extra"><button class="btn" id="dqNoteB">Add a note</button><label class="btn" id="dqPhB">Add a photo<input type="file" accept="image/*" capture="environment" id="dqPh" hidden></label></div>' +
      '<textarea class="input" id="dqNote" rows="3" placeholder="Type, or press the microphone on your keyboard and say it" hidden></textarea>' +
      '<button class="btn primary block dq-send" id="dqSend">Send to the office</button><button class="btn block" data-x>Cancel</button>');
    const c = sh.q("#dqPic"), g = c.getContext("2d");
    c.width = snap.width; c.height = snap.height;
    const draw = () => {
      g.drawImage(snap, 0, 0);
      if (spot) { const r = Math.max(28, c.width / 14); g.lineWidth = Math.max(5, c.width / 160); g.strokeStyle = "#E30613"; g.beginPath(); g.arc(spot.x, spot.y, r, 0, Math.PI * 2); g.stroke(); }
    };
    draw();
    c.onclick = (e) => { const r = c.getBoundingClientRect(); spot = { x: (e.clientX - r.left) * (c.width / r.width), y: (e.clientY - r.top) * (c.height / r.height) }; draw(); };
    sh.q("#dqNoteB").onclick = () => { const t = sh.q("#dqNote"); t.hidden = false; t.focus(); sh.q("#dqNoteB").hidden = true; };
    sh.q("#dqPh").onchange = async (e) => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      photo = IC.shrinkImage ? await IC.shrinkImage(f) : f; sh.q("#dqPhB").firstChild.textContent = "Photo added ✓";
    };
    sh.q("[data-x]").onclick = () => sh.close();
    sh.q("#dqSend").onclick = async () => {
      sh.q("#dqSend").disabled = true;
      await send(ctx, reason, (sh.q("#dqNote").value || "").trim(), c, photo);
      sh.close();
      toast(navigator.onLine === false ? "Saved. It sends when there's signal." : "Sent to the office. The answer will show on this drawing.");
      banner(ctx);
    };
  }

  const keyNow = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return "DQ-" + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds()) + "-" + Math.random().toString(36).slice(2, 6).toUpperCase(); };

  async function send(ctx, reason, note, canvas, photo) {
    const key = keyNow(), base = ctx.folder + "/" + FOLDER + "/" + key, at = new Date().toISOString();
    const via = !can("drawings") && can("workshop") ? "workshop" : "site";
    const q = { key, jobFolder: ctx.folder, jobNumber: ctx.job.jobNumber, drawing: ctx.file.name, reason, note, raisedBy: me().name || "", email: me().email || "", via, at, raisedAt: at };
    const jpg = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.85));
    await Data.queueUpload(base + " marked.jpg", jpg, { kind: "drawing-query", jobNumber: q.jobNumber });
    if (photo) await Data.queueUpload(base + " photo.jpg", photo, { kind: "drawing-query", jobNumber: q.jobNumber });
    await Data.queueUpload(base + " query.json", new Blob([JSON.stringify(q, null, 1)], { type: "application/json" }), { kind: "drawing-query", jobNumber: q.jobNumber });
    LS.set("dq.sent", sent().concat([q]).slice(-50));
  }

  // ---------------------------------------------------------------- on the drawing: the button, and queries already asked
  function banner(ctx) {
    let el = ctx.viewer.querySelector("#dqBanner");
    const list = onDrawing(ctx.folder, ctx.file.name);
    if (!list.length) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement("button"); el.id = "dqBanner"; el.className = "dq-banner"; ctx.viewer.querySelector("#vScroll").before(el); }
    const ans = list.filter((q) => q.status === "Answered").length, open = list.length - ans;
    el.innerHTML = "<b>" + list.length + " quer" + (list.length > 1 ? "ies" : "y") + " on this drawing</b> " + [open ? open + " with the office" : "", ans ? ans + " answered" : ""].filter(Boolean).join(", ") + " ›";
    el.onclick = () => showList(list);
  }

  function card(q) {
    return '<div class="card dq-card"><div class="dq-h"><b>' + esc(q.reason) + '</b><span class="pill ' + (q.status === "Answered" ? "ok" : "warn") + '">' + esc(stateText(q)) + "</span></div>" +
      '<div class="small">' + esc((q.raisedBy || "") + " · " + fmtDate(new Date(q.raisedAt || q.at)) + (ctxDrawing(q))) + "</div>" +
      (q.note ? "<p>" + esc(q.note) + "</p>" : "") +
      (q.status === "Answered" ? '<div class="dq-answer"><span class="small">Office' + (q.answeredBy ? " (" + esc(q.answeredBy) + ")" : "") + ":</span> " + esc(q.answer) + "</div>" : "") + "</div>";
  }
  const ctxDrawing = (q) => " · " + q.drawing;

  function showList(list) {
    list.filter((q) => q.status === "Answered" && mineKey(q)).forEach(seen);
    const sh = IC.sheet("<h3>Queries on this drawing</h3>" + list.map(card).join("") + '<button class="btn block" data-x>Close</button>');
    sh.q("[data-x]").onclick = () => sh.close();
  }

  function attach(ctx) {
    if (!ctx.folder || ctx.folder.charAt(0) === "_" || !(can("drawings") || can("workshop"))) return;
    const tools = ctx.viewer.querySelector(".vtools"), b = document.createElement("button");
    b.className = "btn dq-btn"; b.id = "dqBtn"; b.textContent = "Query";
    tools.prepend(b);
    b.onclick = () => start(ctx);
    banner(ctx);
  }

  // ---------------------------------------------------------------- answers to my queries
  const seenSet = () => new Set(LS.get("dq.seen", []));
  function seen(q) { const s = seenSet(); s.add(q.key); LS.set("dq.seen", Array.from(s).slice(-200)); }
  function todos() {
    const s = seenSet(), list = fromOffice().filter((q) => q.status === "Answered" && mineKey(q) && !s.has(q.key));
    return list.length ? [{ href: "#/queries", title: list.length === 1 ? "The office answered your drawing query" : "The office answered " + list.length + " of your drawing queries", sub: list.map((q) => q.drawing.replace(/\.pdf$/i, "")).join(", ") }] : [];
  }
  function viewMine() {
    IC.setBar("My drawing queries", "", true);
    const list = all().filter((q) => mineKey(q) || (q.status === "Sending")).sort((a, b) => String(b.raisedAt || b.at).localeCompare(String(a.raisedAt || a.at)));
    list.filter((q) => q.status === "Answered").forEach(seen);
    $("main").innerHTML = list.length ? list.map(card).join("") : '<div class="empty">No queries yet.<br><br>On any drawing, press <b>Query</b>.</div>';
  }

  IC.route("queries", viewMine);
  IC.Query = { attach, todos, all };
})();
