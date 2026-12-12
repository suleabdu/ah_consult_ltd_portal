/* js/dashboard-loader.js  -  full-screen loading card for every page.
   data-kind="dashboard" (admin, tutor, student, HR): steps through sign-in, records and layout
   and is removed when the dashboard is drawn.
   data-kind="page" (every other page): removed as soon as the page is ready, which is when the
   HTML has loaded or, with data-ready="#selector", when that element shows real content (not a
   "Loading…" placeholder). A page never waits more than 10 seconds behind the card.
   The card is in each page's HTML so it shows at once; this script steps its message along.
     AHLoader.step(text)  show the current stage
     AHLoader.done()      fade the card out (the dashboard has been drawn)
     AHLoader.fail()      remove the card so an error message underneath can be read
   Safety nets: removed automatically when the page shell or an error gate appears, and after
   25 seconds it offers Reload instead of spinning for ever. */
// Tab loading card: when a dashboard tab is opened (side navigation, overview shortcuts, the
// exam manager's tabs) a small loading card covers the content area until the tab has drawn
// its content. It stays at least 300 ms so it never flickers, waits while the tab still shows
// a "Loading…" placeholder, and never stays more than 8 seconds. Background refreshes do not
// show it (only a click on a tab does).
(function () {
  "use strict";
  var TRIGGERS = "#nav [data-v], [data-go], .xm-tabs [role=tab], [data-ovx]";
  var card = null, timers = [], obs = null, started = 0;
  function host(btn) { return btn.closest(".xm-tabs") ? btn.closest("[data-xm-id]") || document.getElementById("main") : document.getElementById("main"); }
  function clear() { timers.forEach(clearTimeout); timers = []; if (obs) { obs.disconnect(); obs = null; } }
  function hide() {
    clear(); if (!card) return; var c = card; card = null;
    c.classList.add("is-leaving"); setTimeout(function () { if (c.parentNode) c.parentNode.removeChild(c); var h = document.querySelector(".ah-tab-host"); if (h && !h.querySelector(".ah-tabload")) h.classList.remove("ah-tab-host"); }, 200);
  }
  function busy(box) {
    var t = (box.innerText || "").slice(0, 4000);
    return /(^|\n)\s*(Loading|Checking|Fetching)[^\n]{0,40}(…|\.\.\.)\s*(\n|$)/i.test(t) || !!box.querySelector(".gate");
  }
  function show(btn) {
    var box = host(btn); if (!box || document.documentElement.classList.contains("ah-loading")) return;
    var label = (btn.getAttribute("aria-label") || btn.textContent || "").replace(/\(\d+\)|·.*$/g, "").replace(/\s+/g, " ").trim().slice(0, 40);
    hide(); started = Date.now();
    card = document.createElement("div"); card.className = "ah-tabload"; card.setAttribute("role", "status"); card.setAttribute("aria-live", "polite");
    card.innerHTML = '<div class="ah-tabload-card"><span class="ah-tabload-spin" aria-hidden="true"></span><span>Loading' + (label ? " " + label.replace(/[<>&"]/g, "") : "") + "…</span></div>";
    box.classList.add("ah-tab-host"); box.appendChild(card);
    var quiet = function () {
      clearTimeout(timers.q);
      timers.q = setTimeout(function () {
        if (!card) return;
        if (busy(box)) { if (!box.contains(card)) { box.classList.add("ah-tab-host"); box.appendChild(card); } return; }  // placeholder still showing: keep the card up
        var wait = Math.max(0, 300 - (Date.now() - started)); timers.push(setTimeout(hide, wait));
      }, 220);
      timers.push(timers.q);
    };
    if (window.MutationObserver) { obs = new MutationObserver(function (m) { if (m.every(function (x) { return x.target === card || card && card.contains(x.target); })) return; quiet(); }); obs.observe(box, { childList: true, subtree: true, characterData: true }); }
    quiet(); timers.push(setTimeout(hide, 8000));
  }
  document.addEventListener("click", function (e) {
    var btn = e.target.closest && e.target.closest(TRIGGERS); if (!btn || btn.disabled) return;
    if (btn.getAttribute("aria-selected") === "true" || btn.getAttribute("aria-current") === "page") return;
    // Let the page's own handler run first (it may refuse, e.g. no permission), then show.
    var errs = document.querySelectorAll(".toast.e").length;
    setTimeout(function () { if (document.querySelectorAll(".toast.e").length <= errs) show(btn); }, 0);
  }, true);
  window.AHTabLoader = { show: show, hide: hide };
})();

(function () {
  "use strict";
  var el = document.getElementById("ahLoader");
  if (!el) { window.AHLoader = { step: function () {}, done: function () {}, fail: function () {} }; return; }
  var text = el.querySelector("[data-loader-step]"), steps = el.querySelectorAll("[data-loader-stage]"), finished = false, stage = 0;
  var kind = el.getAttribute("data-kind") || "dashboard", ready = el.getAttribute("data-ready");
  var STAGES = kind === "page" ? ["Opening the page…", "Loading the content…", "Arranging the page…", "Almost ready…"]
    : ["Checking your sign-in…", "Loading your records…", "Arranging your dashboard items…", "Almost ready…"];
  document.documentElement.classList.add("ah-loading");
  function mark(i) { stage = Math.max(stage, i); steps.forEach(function (li, n) { li.classList.toggle("is-done", n < stage); li.classList.toggle("is-now", n === stage); }); }
  function step(t, i) { if (finished) return; if (typeof i === "number") mark(i); if (text) text.textContent = t || STAGES[stage] || ""; }
  function finish(fade) {
    if (finished) return; finished = true; clearTimeout(slow); clearTimeout(cap); clearInterval(drift); if (observer) observer.disconnect();
    document.documentElement.classList.remove("ah-loading");
    if (!fade) { el.remove(); return; }
    mark(steps.length); if (text) text.textContent = kind === "page" ? "Ready." : "Your dashboard is ready.";
    el.classList.add("is-leaving"); setTimeout(function () { el.remove(); }, kind === "page" ? 260 : 380);
  }
  // Move the message along gently while the page works, without ever claiming to be finished.
  var drift = setInterval(function () { if (stage < 2) step(STAGES[stage + 1], stage + 1); }, kind === "page" ? 700 : 1600);
  var cap = kind === "page" ? setTimeout(function () { finish(true); }, 10000) : null;
  var slow = setTimeout(function () {
    if (finished) return;
    var box = el.querySelector(".ah-loader-card");
    var p = document.createElement("p"); p.className = "ah-loader-slow";
    p.innerHTML = 'This is taking longer than usual. Check your connection, then <button type="button">Reload</button>';
    p.querySelector("button").onclick = function () { location.reload(); };
    box.appendChild(p);
  }, kind === "page" ? 8000 : 25000);
  // Dashboards drawn by portal-core replace #root; an error "gate" means stop and show it.
  var observer = null;
  function watch() {
    if (kind === "page") {
      var target = ready ? document.querySelector(ready) : null;
      var isReady = function () {
        if (!target) return true;
        var g = target.querySelector(".gate");
        return target.children.length > 0 && !(g && /^Loading/i.test(g.textContent.trim()));
      };
      var go = function () { if (!isReady()) return false; mark(2); (window.requestAnimationFrame || setTimeout)(function () { finish(true); }); return true; };
      if (go() || !target || !window.MutationObserver) return;
      observer = new MutationObserver(go);
      observer.observe(target, { childList: true, subtree: true, characterData: true });
      return;
    }
    var root = document.getElementById("root"); if (!root || !window.MutationObserver || finished) return;
    // The page script may already have drawn the dashboard or an error before this runs.
    var check = function () {
      if (root.querySelector(".shell main *")) finish(true);
      else { var g = root.querySelector(".gate"); if (g && !/^Loading/i.test(g.textContent.trim())) finish(false); }
    };
    check(); if (finished) return;
    observer = new MutationObserver(check);
    observer.observe(root, { childList: true, subtree: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", watch); else watch();
  window.addEventListener("pageshow", function (e) { if (e.persisted) finish(false); });
  window.AHLoader = { step: function (t) { step(t); }, stage: function (i, t) { step(t, i); }, done: function () { finish(true); }, fail: function () { finish(false); } };
  mark(0);
})();
