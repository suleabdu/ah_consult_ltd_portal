/* Shared error messages for the application forms (V20.4): js/pages/apply.js and js/apply-window.js.
   - each message is linked to its field, so screen readers read them together;
   - a message appears when a changed field is left with a mistake, and goes away as soon as it is fixed;
   - Continue shows every message and moves to the first one on the page.
   AHFormErrors.bind({ root, errors, input, message })
     root     the element that holds the form          errors()     returns { key: 'message' } for the whole form
     input(k) the field for a key (may be missing)    message(k)   the element that shows the key's message */
(function () {
  "use strict";
  function bind(o) {
    var shown = {}, changed = {};
    function describe(field, id, on) {
      var ids = (field.getAttribute("aria-describedby") || "").split(/\s+/).filter(function (x) { return x && x !== id; });
      if (on) ids.push(id);
      if (ids.length) field.setAttribute("aria-describedby", ids.join(" ")); else field.removeAttribute("aria-describedby");
    }
    function set(key, text) {
      var box = o.message(key), field = o.input(key);
      if (box) box.textContent = text || "";
      if (field) {
        field.classList.toggle("bad", !!text);
        if (text) field.setAttribute("aria-invalid", "true"); else field.removeAttribute("aria-invalid");
        if (box && box.id) describe(field, box.id, !!text);
      }
      if (text) shown[key] = true; else delete shown[key];
    }
    function clear() { Object.keys(shown).forEach(function (k) { set(k, ""); }); }
    function show(errs) {
      clear(); Object.keys(errs).forEach(function (k) { set(k, errs[k]); });
      // The first message on the page, not the first one checked.
      var first = Object.keys(errs).map(function (k) { return { field: o.input(k), box: o.message(k) }; }).filter(function (x) { return x.field || x.box; })
        .sort(function (a, b) { return (a.field || a.box).compareDocumentPosition(b.field || b.box) & 4 ? -1 : 1; })[0];
      if (!first) return;
      if (first.field) first.field.focus({ preventScroll: true });
      var see = first.box || first.field; if (see.scrollIntoView) see.scrollIntoView({ block: "center" });
    }
    function keyOf(el, errs) { return Object.keys(errs).filter(function (k) { return o.input(k) === el; })[0]; }
    function recheck(e) {
      changed[e.target.id] = true;
      if (!Object.keys(shown).length) return;
      var errs = o.errors(); Object.keys(shown).forEach(function (k) { if (!errs[k]) set(k, ""); });
    }
    o.root.addEventListener("input", recheck);
    o.root.addEventListener("change", recheck);
    o.root.addEventListener("focusout", function (e) {
      if (!changed[e.target.id] || e.target.type === "file") return;
      var errs = o.errors(), k = keyOf(e.target, errs); if (k) set(k, errs[k]);
    });
    return { show: show, set: set, clear: clear, reset: function () { shown = {}; changed = {}; } };
  }
  window.AHFormErrors = { bind: bind };
})();
