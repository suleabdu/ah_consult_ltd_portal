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
