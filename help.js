/* iCONSTRUCTE Site: quick tour and how-to guides (30 Nov 2026: "a little slideshow walkthrough: onboarding
 * complete, little details walkthrough, then kept in a help section as 'how to' guides").
 *
 * Each guide is a few slides: a picture of the real screen with the button to press ringed, a short title and one
 * plain sentence. Swipe or press Next. The first-time tour runs after the Welcome page; every guide stays under
 * Menu → How-to guides, showing only the ones for the person's role (same permissions as the screens).
 * Pictures are made from the public demo (fictional people) by tools/make_help_shots.py into help/*.jpg, so they
 * can be remade whenever a screen changes. "Simple for everyone" (Stage 5): no more than six slides a guide.
 */
(function () {
  "use strict";
  const { $, esc, can, LS, Data, setBar } = IC;

  // who: a permission (or a function), as in config.js roles. img: help/<img>.jpg
  const GUIDES = [
    { id: "tour", title: "Quick tour", sub: "Getting around the app", who: () => true, steps: [
      { img: "tour-home", title: "Your home screen", text: "Anything waiting for you is at the top. Tap it to deal with it." },
      { img: "tour-nav", title: "Moving around", text: "Use the buttons along the bottom to get to each part of the app." },
      { img: "tour-jobs", title: "Your jobs", text: "Open a job to see its drawings, RAMS and forms.", who: "drawings" },
      { img: "tour-workshop", title: "Your workshop jobs", text: "Open a job to see its drawings and mark your pieces.", who: (c) => c("workshop") && !c("drawings") },
      { img: "tour-cards", title: "Your cards", text: "Keep your CSCS and other tickets on your phone to show at the gate." },
      { img: "tour-help", title: "Help is always here", text: "Tap the person button at the top right, then How-to guides, whenever you need a reminder." }
    ] },
    { id: "card", title: "Add a card or ticket", sub: "CSCS, CPCS, IPAF and the rest", who: () => true, steps: [
      { img: "card-1", title: "Open My cards", text: "On your home screen, tap My cards." },
      { img: "card-2", title: "Add a card", text: "Tap Add a card." },
      { img: "card-3", title: "Take the photos", text: "Pick the card, photograph the front and back and add the expiry date. Then Save card." }
    ] },
    { id: "checkin", title: "Check in and out on site", sub: "Your hours, from your phone", who: "time", steps: [
      { img: "checkin-1", title: "Check in when you arrive", text: "On your home screen, pick the site and tap Check in. Say yes if your phone asks for your location." },
      { img: "checkin-2", title: "Check out when you leave", text: "Tap Check out at the end of the day. That's your hours done." }
    ] },
    { id: "drawing", title: "Look at a drawing", sub: "Open, zoom, ask a question", who: (c) => c("drawings") || c("workshop"), steps: [
      { img: "drawing-1", title: "Open the job", text: "Tap the job, then the drawing you need." },
      { img: "drawing-2", title: "Zoom in", text: "Pinch with two fingers, or use + and −." },
      { img: "drawing-3", title: "Something missing?", text: "Tap the orange Query button." },
      { img: "drawing-4", title: "Say what you need", text: "Pick one of the four buttons." },
      { img: "drawing-5", title: "Send it", text: "Tap the spot on the drawing if you like, then Send. The answer comes back to your phone." }
    ] },
    { id: "toolbox", title: "Sign a toolbox talk", sub: "Read it, then sign", who: "form:toolbox", steps: [
      { img: "toolbox-1", title: "Open Forms", text: "Tap Forms at the bottom, then Toolbox talk." },
      { img: "toolbox-2", title: "Pick the talk", text: "Find the talk you're giving and tap Deliver." },
      { img: "toolbox-3", title: "Everyone signs", text: "Add each person. They tick Understood and sign with a finger. Then Submit." }
    ] },
    { id: "holiday", title: "Book a holiday", sub: "Ask, and see when it's approved", who: "leave", steps: [
      { img: "holiday-1", title: "Open Holidays", text: "Tap Holidays at the bottom. You'll see how many days you have left." },
      { img: "holiday-2", title: "Ask for the days", text: "Tap Request holiday and pick the dates. You'll be told when it's approved." }
    ] },
    { id: "expense", title: "Claim an expense", sub: "Photo of the receipt, done", who: "expenses", steps: [
      { img: "expense-1", title: "Open Expenses", text: "Tap Expenses at the bottom, then New claim." },
      { img: "expense-2", title: "Photo and amount", text: "Say what it was for, photograph the receipt, add the total and tap Submit claim." }
    ] },
    { id: "fab", title: "Mark your pieces", sub: "Fabricated, welded, checked, loaded", who: "workshop", steps: [
      { img: "fab-1", title: "Open the job", text: "Tap Workshop, then the job you're working on." },
      { img: "fab-2", title: "Find the piece", text: "Type the mark in the search box, or scroll down the list." },
      { img: "fab-3", title: "Mark it", text: "Tap F when it's fabricated and W when it's welded. Someone else does C, the check." }
    ] },
    { id: "diary", title: "Confirm the site diary", sub: "Supervisors, end of the day", who: "diary", steps: [
      { img: "diary-1", title: "Open the job", text: "On the job, tap Site diary." },
      { img: "diary-2", title: "Check the day", text: "Who was on site, hours, plant and weather are filled in for you." },
      { img: "diary-3", title: "Add a note and confirm", text: "Add anything worth recording, then Confirm the day." }
    ] },
    { id: "run", title: "Today's deliveries", sub: "For our van drivers", who: "deliver", steps: [
      { img: "run-1", title: "Today's run", text: "On your home screen, tap your run to see the stops in order." },
      { img: "run-2", title: "Get it signed", text: "At each drop, open the delivery note, take photos and get it signed." }
    ] }
  ];

  const allowedGuide = (g) => (typeof g.who === "function" ? g.who(can) : can(g.who));
  const stepsFor = (g) => g.steps.filter((s) => !s.who || (typeof s.who === "function" ? s.who(can) : can(s.who)));
  const mine = () => GUIDES.filter((g) => allowedGuide(g) && stepsFor(g).length);

  // ---------------------------------------------------------------- the slideshow
  function play(id, onDone) {
    const g = GUIDES.find((x) => x.id === id); if (!g) return;
    const steps = stepsFor(g);
    let i = 0;
    const el = document.createElement("div");
    el.className = "hp-show"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", g.title);
    document.body.appendChild(el);
    const close = (finished) => { el.remove(); document.removeEventListener("keydown", key); if (onDone) onDone(finished); };
    const key = (e) => { if (e.key === "ArrowRight") go(1); else if (e.key === "ArrowLeft") go(-1); else if (e.key === "Escape") close(false); };
    document.addEventListener("keydown", key);
    function go(d) { const n = i + d; if (n < 0) return; if (n >= steps.length) { close(true); return; } i = n; draw(); }
    function draw() {
      const s = steps[i], last = i === steps.length - 1;
      el.innerHTML = '<div class="hp-top"><span>' + esc(g.title) + '</span><button class="hp-x" id="hpSkip">' + (last ? "Close" : "Skip") + "</button></div>" +
        '<div class="hp-pic"><img src="help/' + esc(s.img) + '.jpg" alt="" onerror="this.parentNode.classList.add(\'none\')"></div>' +
        '<div class="hp-text"><h3>' + esc(s.title) + "</h3><p>" + esc(s.text) + "</p></div>" +
        '<div class="hp-dots">' + steps.map((_, k) => '<i class="' + (k === i ? "on" : "") + '"></i>').join("") + "</div>" +
        '<div class="hp-btns">' + (i > 0 ? '<button class="btn" id="hpBack">Back</button>' : "<span></span>") + '<button class="btn primary" id="hpNext">' + (last ? "Done" : "Next") + "</button></div>";
      el.querySelector("#hpNext").onclick = () => go(1);
      if (i > 0) el.querySelector("#hpBack").onclick = () => go(-1);
      el.querySelector("#hpSkip").onclick = () => close(false);
    }
    // swipe left / right
    let x0 = null;
    el.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    el.addEventListener("touchend", (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 60) go(dx < 0 ? 1 : -1); });
    draw();
  }

  // ---------------------------------------------------------------- Menu → How-to guides
  function viewHelp() {
    setBar("How-to guides", "Short walk-throughs", true);
    const list = mine();
    $("main").innerHTML = list.map((g) => '<button class="tile-row hp-row" data-g="' + g.id + '"><span><b>' + esc(g.title) + '</b><span class="small">' + esc(g.sub) + " · " + stepsFor(g).length + " steps</span></span>›</button>").join("") +
      '<p class="small">Stuck on something else? Ask your supervisor or ring the office.</p>';
    document.querySelectorAll("[data-g]").forEach((b) => (b.onclick = () => play(b.dataset.g)));
  }

  // first sign-in: after the Welcome page, once per person per phone
  function tourOnce() {
    const k = "toured:" + ((Data.profile || {}).email || "");
    if (LS.get(k, false)) return;
    LS.set(k, true);
    play("tour");
  }

  IC.route("help", viewHelp);
  IC.Help = { play, tourOnce, guides: () => mine(), all: GUIDES };
})();
