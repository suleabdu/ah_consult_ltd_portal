/* js/login-nav.js  -  the site menu built into sign-in screens.
   Sign-in screens do not show the separate header bar. This script reads the links from
   the shared site header (one source for every page, so the menu stays connected to the
   site), removes the header bar, and builds a compact menu inside each element marked
   data-ln (the sign-in card, the Exam Portal candidate panel). The menu opens in place
   and pushes the content down, so it never covers anything. Elements marked data-ln that
   appear later (the Exam Portal draws its screens in script) get the menu as they appear. */
(function () {
  "use strict";
  var links = null, home = null, seq = 0;
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function read() {
    var header = document.querySelector(".site-header"); if (!header) return false;
    var nav = header.querySelector("#siteMenu"), brand = header.querySelector(".brand");
    if (!nav) return false;
    links = [].map.call(nav.querySelectorAll("a[href]"), function (a) { return { href: a.getAttribute("href"), text: a.textContent.replace(/\s+/g, " ").trim(), primary: a.classList.contains("btn") }; });
    home = brand ? { href: brand.getAttribute("href") || "/", text: brand.getAttribute("aria-label") || "Home" } : null;
    header.parentNode.removeChild(header);
    document.documentElement.classList.add("ln-on");
    return true;
  }
  function mount(host) {
    if (!links || !host || host.getAttribute("data-ln-done") === "1") return;
    host.setAttribute("data-ln-done", "1");
    var id = "lnPanel" + (++seq), nav = document.createElement("div");
    nav.className = "ln"; nav.setAttribute("role", "navigation"); nav.setAttribute("aria-label", "Site menu");
    nav.innerHTML = '<div class="ln-row">' + (home ? '<a class="ln-home" href="' + esc(home.href) + '">' + esc(home.text.replace(/ home$/i, "")) + "</a>" : "<span></span>") +
      '<button type="button" class="ln-btn" aria-expanded="false" aria-controls="' + id + '"><span class="ln-ico" aria-hidden="true"></span><span class="ln-txt">Menu</span></button></div>' +
      '<div class="ln-panel" id="' + id + '" hidden><ul>' + links.map(function (l) { return '<li><a class="' + (l.primary ? "ln-primary" : "") + '" href="' + esc(l.href) + '">' + esc(l.text) + "</a></li>"; }).join("") + "</ul></div>";
    var btn = nav.querySelector(".ln-btn"), panel = nav.querySelector(".ln-panel");
    function set(open) { panel.hidden = !open; btn.setAttribute("aria-expanded", String(open)); nav.classList.toggle("is-open", open); btn.querySelector(".ln-txt").textContent = open ? "Close" : "Menu"; }
    btn.addEventListener("click", function () { set(panel.hidden); });
    nav.addEventListener("keydown", function (e) { if (e.key === "Escape" && !panel.hidden) { set(false); btn.focus(); } });
    host.insertBefore(nav, host.firstChild);
  }
  function scan(root) { [].forEach.call((root || document).querySelectorAll("[data-ln]"), mount); }
  function init() {
    if (!read()) return;
    scan(document);
    if (window.MutationObserver) new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) for (var j = 0; j < list[i].addedNodes.length; j++) {
        var n = list[i].addedNodes[j]; if (n.nodeType !== 1) continue;
        if (n.hasAttribute("data-ln")) mount(n); scan(n);
      }
    }).observe(document.body, { childList: true, subtree: true });
    window.AHLoginNav = { mount: mount };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
