/* js/public-header.js  -  menu button for the shared public header (css/public-header.css).
   Opens and closes the menu on small screens, closes it on Escape, on a tap outside or after a
   link is chosen, and keeps aria-expanded accurate. */
(function () {
  "use strict";
  function init() {
    var btn = document.getElementById("menuBtn"), nav = document.getElementById("siteMenu");
    if (!btn || !nav) return;
    function set(open) { nav.classList.toggle("open", open); btn.setAttribute("aria-expanded", String(open)); btn.textContent = open ? "Close" : "Menu"; }
    btn.addEventListener("click", function () { set(!nav.classList.contains("open")); });
    nav.addEventListener("click", function (e) { if (e.target.closest && e.target.closest("a,button")) set(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && nav.classList.contains("open")) { set(false); btn.focus(); } });
    document.addEventListener("click", function (e) { if (nav.classList.contains("open") && !e.target.closest(".site-header")) set(false); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
