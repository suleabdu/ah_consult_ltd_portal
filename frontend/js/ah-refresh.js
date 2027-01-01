/* AH Consult – quiet background refresh (V19.2).
   Keeps open pages up to date without loading messages, flicker or lost work:
   - runs only while the tab is visible, on a timer, when the tab comes back into view and
     when the connection returns;
   - waits while the person is busy: typing in a field, a dialog is open, text is selected,
     or a form on the page has unsaved edits;
   - repaints only when the data really changed, and keeps the scroll position, open
     <details> sections and scrolled tables;
   - never shows errors: a failed background refresh simply tries again later.

   AHRefresh.watch({ name, run, every, minGap, root })   -> { stop, now }
     run(): async; return false when nothing changed (optional).
   AHRefresh.idle(root)          -> whether it is a good moment to repaint root
   AHRefresh.preserve(root, fn)  -> run fn (which repaints root) keeping scroll and open sections
   AHRefresh.fingerprint(value)  -> a cheap string to compare data before and after
*/
(function () {
  "use strict";
  if (window.AHRefresh) return;
  var FIELDS = "input,textarea,select,[contenteditable=''],[contenteditable='true']";

  // A field the person has typed in or changed is marked, so a repaint never discards it.
  document.addEventListener("input", mark, true);
  document.addEventListener("change", mark, true);
  function mark(e) {
    var t = e.target;
    if (!t || !t.matches || !t.matches(FIELDS) || t.hasAttribute("data-refresh-ignore")) return;
    if (t.type === "search" || t.closest("[data-refresh-ignore]")) return;
    t.setAttribute("data-ah-edited", "");
  }

  function modalOpen() {
    return !!document.querySelector(".mdl, dialog[open], .xb-modal, [aria-modal='true']:not([hidden])");
  }
  function idle(root) {
    if (document.hidden) return false;
    if (modalOpen()) return false;
    var a = document.activeElement;
    if (a && a !== document.body && a.matches && a.matches(FIELDS)) return false;
    var sel = window.getSelection && window.getSelection();
    if (sel && String(sel).trim()) return false;
    var scope = root || document;
    if (scope.querySelector && scope.querySelector("[data-ah-edited]")) return false;
    return true;
  }

  function preserve(root, fn) {
    if (!root) return fn();
    var y = window.scrollY, rootTop = root.scrollTop;
    var open = [].map.call(root.querySelectorAll("details"), function (d) { return d.open; });
    var tables = [].map.call(root.querySelectorAll(".tw"), function (t) { return [t.scrollLeft, t.scrollTop]; });
    var out = fn();
    var restore = function () {
      var d = root.querySelectorAll("details");
      if (d.length === open.length) [].forEach.call(d, function (x, i) { x.open = open[i]; });
      var t = root.querySelectorAll(".tw");
      if (t.length === tables.length) [].forEach.call(t, function (x, i) { x.scrollLeft = tables[i][0]; x.scrollTop = tables[i][1]; });
      root.scrollTop = rootTop;
      window.scrollTo(window.scrollX, y);
    };
    if (out && typeof out.then === "function") return out.then(function (v) { restore(); return v; });
    restore(); return out;
  }

  function fingerprint(v) {
    try { return JSON.stringify(v); } catch (_) { return String(Math.random()); }
  }

  var watchers = [];
  function watch(o) {
    var every = o.every || 60000, minGap = o.minGap || 20000, last = Date.now(), running = false, timer = null, stopped = false, retry = null;
    var w = {
      stop: function () { stopped = true; clearTimeout(timer); clearTimeout(retry); watchers = watchers.filter(function (x) { return x !== w; }); },
      now: function () { return attempt(true); }
    };
    function schedule() { clearTimeout(timer); if (!stopped) timer = setTimeout(function () { attempt(false); }, every); }
    function attempt(force) {
      if (stopped || running) return;
      if (o.active && !o.active()) return schedule();
      if (document.hidden) return schedule();
      var root = typeof o.root === "function" ? o.root() : o.root;
      if (!idle(root)) {
        // Busy: look again shortly rather than waiting a whole interval.
        clearTimeout(retry); retry = setTimeout(function () { attempt(force); }, 5000); return;
      }
      running = true;
      return Promise.resolve().then(o.run).catch(function (e) { if (window.console) console.debug("[refresh] " + (o.name || "") + ":", e && e.message || e); })
        .then(function () { running = false; last = Date.now(); schedule(); });
    }
    w.wake = function () { if (Date.now() - last > minGap) attempt(false); };
    watchers.push(w); schedule();
    return w;
  }
  function wakeAll() { watchers.slice().forEach(function (w) { w.wake(); }); }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) wakeAll(); });
  window.addEventListener("online", wakeAll);
  window.addEventListener("focus", wakeAll);

  window.AHRefresh = { watch: watch, idle: idle, preserve: preserve, fingerprint: fingerprint };
})();
