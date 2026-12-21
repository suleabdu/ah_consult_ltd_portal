/* AH Consult – page and file cache (service worker), V19.3.
   Makes moving between pages instant on a second visit and on a slow connection:
   - pages, styles, scripts, images and fonts from this site are answered from the copy saved
     on this device straight away, and refreshed from the server in the background, so the
     next visit has the newest version ("stale while revalidate");
   - js/config.js (the deployment's settings) always comes from the server first;
   - nothing from Supabase or any other site is touched: records, sign-in, payments and
     documents always go to the server (and pass through js/offline-cache.js as before);
   - only plain GET requests with a successful answer are saved, and never an answer marked
     no-store; changing VERSION removes every older copy. */
"use strict";
var VERSION = "ah-pages-v13";
// The main public pages are saved when the worker is installed, so the first click is fast too.
var CORE = ["/", "/student-hub", "/how-to-apply", "/apply", "/exams", "/student-login", "/staff-login", "/careers",
  "/services/architecture", "/services/construction", "/services/interior-design", "/services/consultancy"];

self.addEventListener("install", function (event) {
  event.waitUntil(caches.open(VERSION).then(function (cache) {
    // One page that fails must not stop the others (or the worker) from installing.
    return Promise.all(CORE.map(function (url) {
      return fetch(url, { credentials: "same-origin" }).then(function (res) { if (saveable(res)) return cache.put(url, res); }).catch(function () {});
    }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (event) {
  event.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf("ah-pages-") === 0 && k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function saveable(res) {
  return res && res.ok && res.status === 200 && res.type === "basic" && !/no-store/i.test(res.headers.get("Cache-Control") || "");
}
// A page is saved under its clean address, without ".html", "?…" or "#…" (the page reads those
// itself): /staff-login.html, /staff-login and /staff-login?expired=1 share one copy, so a link
// written either way opens at once without waiting for the server's redirect.
function cleanPath(p) { p = p.replace(/\/index\.html$/, "/").replace(/\.html$/, ""); return p || "/"; }
function keyFor(req, url) { return req.mode === "navigate" ? url.origin + cleanPath(url.pathname) : req.url; }
// A page is fetched at its clean address; if that is not a plain answer (a local server
// without clean addresses, or a redirect), the address that was asked for is used instead.
function fetchFresh(req, url) {
  if (req.mode !== "navigate" || cleanPath(url.pathname) === url.pathname) return fetch(req);
  return fetch(url.origin + cleanPath(url.pathname) + url.search, { credentials: "same-origin" })
    .then(function (res) { return res.ok && !res.redirected ? res : fetch(req); }, function () { return fetch(req); });
}

self.addEventListener("fetch", function (event) {
  var req = event.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;            // Supabase, fonts, payments: untouched
  if (url.pathname === "/sw.js") return;
  if (req.headers.get("range")) return;                       // partial downloads: untouched
  // An old ".html" page address (bookmark, email, shared link) moves to its clean address, so the
  // address bar always shows /how-to-apply rather than /how-to-apply.html; the #part is kept by the browser.
  if (req.mode === "navigate" && /\.html$/.test(url.pathname)) {
    event.respondWith(Response.redirect(url.origin + cleanPath(url.pathname) + url.search, 301));
    return;
  }
  var key = keyFor(req, url);

  // Deployment settings: newest first, the saved copy only when the server cannot be reached.
  if (url.pathname === "/js/config.js") {
    event.respondWith(fetch(req).then(function (res) {
      if (saveable(res)) { var copy = res.clone(); caches.open(VERSION).then(function (c) { c.put(key, copy); }); }
      return res;
    }).catch(function () { return caches.match(key).then(function (hit) { return hit || Response.error(); }); }));
    return;
  }

  // Everything else from this site: the saved copy at once, refreshed in the background.
  event.respondWith(caches.open(VERSION).then(function (cache) {
    return cache.match(key).then(function (hit) {
      var fresh = fetchFresh(req, url).then(function (res) {
        if (saveable(res)) cache.put(key, res.clone());
        return res;
      });
      if (hit) {
        event.waitUntil(fresh.catch(function () {}));
        return hit;
      }
      return fresh;
    });
  }));
});
