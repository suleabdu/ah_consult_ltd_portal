/* js/header-nav.js  -  the "smart" header on every page with a header bar.
   The header sits at the top of the page. Scrolling down to read, it slides away so it
   never covers what is being read; scrolling up even a little brings it straight back,
   so the menu is always one small scroll away and never a trip back to the top.
   It stays in view while one of its menus is open, while it has keyboard focus, and at
   the top of the page. Dashboards publish the visible bar height in --hf-top so the
   side menu and sticky panels sit just under it. */
(function () {
  "use strict";
  var SEL = ".site-header, header.top", lastY = window.scrollY || 0, STEP = 6;
  var root = document.documentElement;
  function bars() { return [].filter.call(document.querySelectorAll(SEL), function (h) { return h.offsetParent !== null || h.getClientRects().length; }); }
  function isOpen(h) {
    return !!(h.querySelector(".menu.open, .ta-panel:not([hidden]), #menu:not([hidden])") || h.contains(document.activeElement) && document.activeElement !== document.body);
  }
  function apply(h, hide) {
    h.classList.toggle("hf-hidden", hide);
    if (h.matches("header.top")) root.style.setProperty("--hf-top", (hide ? 0 : h.offsetHeight) + "px");
  }
  function update() {
    var y = Math.max(0, window.scrollY || 0), dy = y - lastY;
    bars().forEach(function (h) {
      h.classList.toggle("hf-raised", y > 2);
      var height = h.offsetHeight;
      if (y <= height || isOpen(h)) return apply(h, false);
      if (dy >= STEP) apply(h, true);           // reading on: get out of the way
      else if (dy <= -STEP) apply(h, false);    // heading back up: bring the menu back
    });
    if (Math.abs(dy) >= STEP) lastY = y;
  }
  // Browsers already deliver scroll events at most once per frame; updating directly keeps
  // the header in step even where animation frames are paused (background tabs).
  function onScroll() { update(); }
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll, { passive: true });
  document.addEventListener("focusin", function (e) { var h = e.target.closest && e.target.closest(SEL); if (h) apply(h, false); });
  document.addEventListener("click", function () { setTimeout(onScroll, 0); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", update); else update();
})();
