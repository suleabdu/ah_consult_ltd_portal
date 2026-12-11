/* =============================================================================
   js/portal-ui.js  -  small layout helpers shared by every signed-in portal.
   - Mobile menu: adds a backdrop, closes after a choice, on Escape or a tap
     outside, and keeps aria-expanded on the ☰ button accurate.
   - Tables: gives each cell a data-l label from its column heading (used by
     the stacked mobile layout in portal-ui.css) and wraps wide tables so they
     scroll inside the page instead of stretching it.
   Purely presentational; it never changes data or navigation targets.
   ============================================================================= */
(function () {
  "use strict";
  var mq = window.matchMedia ? window.matchMedia("(max-width:900px)") : { matches: false };
  var scrim = null;
  function navEl() { return document.getElementById("nav") || document.querySelector(".shell > nav"); }
  function burger() { return document.getElementById("burger"); }
  function sync() {
    var nav = navEl(), b = burger(); if (!nav) return;
    var open = mq.matches && nav.classList.contains("open");
    if (b) { b.setAttribute("aria-expanded", String(open)); b.setAttribute("aria-controls", nav.id || ""); }
    if (!scrim) { scrim = document.createElement("div"); scrim.className = "ui-scrim"; scrim.setAttribute("aria-hidden", "true"); scrim.onclick = close; document.body.appendChild(scrim); }
    scrim.classList.toggle("is-on", open);
  }
  function close() { var nav = navEl(); if (nav && nav.classList.contains("open")) { nav.classList.remove("open"); sync(); var b = burger(); if (b) b.focus(); } }
  function label(root) {
    (root || document).querySelectorAll("table.rt").forEach(function (t) {
      if (!t.parentElement.classList.contains("tw") && !t.closest(".tw")) { var w = document.createElement("div"); w.className = "tw"; t.parentNode.insertBefore(w, t); w.appendChild(t); }
      var heads = [].map.call(t.querySelectorAll("thead th"), function (th) { return th.textContent.trim(); });
      if (!heads.length) return;
      t.querySelectorAll("tbody tr").forEach(function (tr) { [].forEach.call(tr.children, function (td, i) { if (!td.hasAttribute("data-l") && heads[i]) td.setAttribute("data-l", heads[i]); }); });
    });
  }
  document.addEventListener("click", function (e) {
    var nav = navEl(); if (!nav) return;
    if (e.target.closest && e.target.closest("#burger")) { setTimeout(sync, 0); return; }
    if (mq.matches && nav.classList.contains("open") && e.target.closest && e.target.closest("nav button:not(.nav-group-toggle)")) setTimeout(close, 60);
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); });
  if (mq.addEventListener) mq.addEventListener("change", sync);
  var pending = false;
  var mo = window.MutationObserver ? new MutationObserver(function () { if (pending) return; pending = true; requestAnimationFrame(function () { pending = false; label(); sync(); }); }) : null;
  function start() { label(); sync(); if (mo) mo.observe(document.body, { childList: true, subtree: true }); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.AHPortalUI = { relabel: label, closeMenu: close };
})();
