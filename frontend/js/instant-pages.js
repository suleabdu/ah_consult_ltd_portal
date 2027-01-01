/* AH Consult – instant page changes (V19.3).
   1. Registers the page and file cache (/sw.js), so pages and files already seen open from
      this device at once and are refreshed quietly in the background.
   2. Fetches a page of this site the moment a pointer or finger reaches its link, so it is
      ready before the click lands. Only plain same-site links are fetched, at most 12 per
      page, never on a slow or data-saving connection, and never sign-out or download links.
   Nothing here reads or stores anyone's records: those always come from the server. */
(function () {
  "use strict";
  if (window.AHInstant) return;
  // On the live site only. On a developer's own computer saved copies would hide code changes,
  // so there it is removed (add ?sw=1 to the address to try it locally).
  var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname), tryLocal = /[?&]sw=1\b/.test(location.search);
  if ("serviceWorker" in navigator) {
    if (location.protocol === "https:" && !local || tryLocal) {
      var reg = function () { navigator.serviceWorker.register("/sw.js").catch(function () {}); };
      if (document.readyState === "complete") reg(); else addEventListener("load", reg);
    } else if (local) {
      navigator.serviceWorker.getRegistrations().then(function (rs) { rs.forEach(function (r) { r.unregister(); }); }).catch(function () {});
    }
  }

  var conn = navigator.connection || {}, done = {}, count = 0;
  function frugal() { return conn.saveData || /(^|-)2g$/.test(conn.effectiveType || "") || navigator.onLine === false; }
  function target(a) {
    if (!a || !a.href || a.hasAttribute("download") || a.target === "_blank" || a.closest("[data-no-prefetch]")) return null;
    var u; try { u = new URL(a.href, location.href); } catch (e) { return null; }
    if (u.origin !== location.origin || !/^https?:$/.test(u.protocol)) return null;
    if (u.pathname === location.pathname) return null;                 // same page (#section links)
    if (/\.(pdf|xlsx?|csv|docx?|zip|dwg|png|jpe?g)$/i.test(u.pathname)) return null;
    if (/logout|sign-?out/i.test(u.pathname + u.search)) return null;
    return u.origin + u.pathname;
  }
  function warm(e) {
    var url = target(e.target && e.target.closest && e.target.closest("a[href]"));
    if (!url || done[url] || count >= 12 || frugal()) return;
    done[url] = 1; count++;
    // Through the cache worker when it is running; otherwise the browser keeps it as a prefetch.
    if (navigator.serviceWorker && navigator.serviceWorker.controller) {
      fetch(url, { credentials: "same-origin", priority: "low" }).catch(function () {});
    } else {
      var l = document.createElement("link"); l.rel = "prefetch"; l.href = url; document.head.appendChild(l);
    }
  }
  document.addEventListener("pointerover", warm, { passive: true });
  document.addEventListener("touchstart", warm, { passive: true });
  document.addEventListener("focusin", warm);
  // The page after signing in is known (scripts/combine-pages.mjs lists its files): they come quietly while the form is filled in.
  if (/^#(signin|results)$/.test(location.hash) && !frugal()) addEventListener("load", function () {
    [].forEach.call(document.querySelectorAll('link[rel="ah-next"]'), function (l) { l.rel = "prefetch"; });
  });
  window.AHInstant = { warm: function (url) { warm({ target: { closest: function () { var a = document.createElement("a"); a.href = url; return a; } } }); } };
})();
