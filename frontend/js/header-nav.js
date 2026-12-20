/* js/header-nav.js  -  the "smart" header on every page with a header bar.
   The header sits at the top of the page. Scrolling down to read, it slides away so it
   never covers what is being read; scrolling up even a little brings it straight back,
   so the menu is always one small scroll away and never a trip back to the top.
   It stays in view while one of its menus is open, while it has keyboard focus, and at
   the top of the page. Dashboards publish the visible bar height in --hf-top so the
   side menu and sticky panels sit just under it. */
(function () {
  "use strict";
  var SEL = ".site-header, header.top", lastY = Math.max(0, window.scrollY || 0);
  var root = document.documentElement;
  function bars() { return [].filter.call(document.querySelectorAll(SEL), function (h) { return h.offsetParent !== null || h.getClientRects().length; }); }
  function isOpen(h) {
    return !!(h.querySelector(".menu.open, .ta-panel:not([hidden]), #menu:not([hidden])") || h.contains(document.activeElement) && document.activeElement !== document.body);
  }
  function apply(h, hide) {
    h.classList.toggle("hf-hidden", hide);
    if (h.matches("header.top")) root.style.setProperty("--hf-top", (hide ? 0 : h.offsetHeight) + "px");
  }
  // Phones scroll with momentum and bounce at both ends of the page, which used to cross a
  // 6-pixel limit again and again and made the header flicker in and out. Now the header only
  // moves after a deliberate scroll: 56px down to hide it, 28px up to bring it back, and the
  // bounce past the top or bottom of the page is ignored.
  var HIDE = 56, SHOW = 28, run = 0, hidden = false;
  function update() {
    var max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    var raw = window.scrollY || 0, y = Math.min(max, Math.max(0, raw)), dy = y - lastY;
    lastY = y;
    if (raw < 0 || raw > max + 1) return;            // overscroll bounce: leave the header as it is
    if (dy && (dy > 0) !== (run > 0)) run = 0;        // direction changed: start counting again
    run += dy;
    bars().forEach(function (h) {
      h.classList.toggle("hf-raised", y > 2);
      var height = h.offsetHeight;
      if (y <= height || isOpen(h)) { hidden = false; return apply(h, false); }
      if (!hidden && run >= HIDE) { hidden = true; apply(h, true); }          // reading on: get out of the way
      else if (hidden && run <= -SHOW) { hidden = false; apply(h, false); }   // heading back up: bring the menu back
    });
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
