/* The editable application questions (V20.5), shared by the Student Hub window (js/apply-window.js), the full
   application page (js/pages/apply.js) and the staff editor's preview (js/admin/application-questions.js).
   Published by staff with application_form_save; read here with application_form_get.
     load(sb)                    the live questions; if they cannot be read, the form keeps its standard wording
     word(key, standard)         the label for a protected question          help(key)   its help text, or nothing
     ask(step, courses)          the added questions for a step and the chosen courses
     html(list, values, o)       their fields; o = { prefix, err, field, wide, errClass }
     read(root, list, o, kept)   their answers; an answer whose field is not on the page keeps its earlier value
     errors(list, values)        { id: message }
     save(sb, app, courses, values)   checks and stores the answers on the application */
(function () {
  "use strict";
  var EMPTY = { version: null, core: {}, questions: [] }, live = EMPTY;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var blank = function (v) { return Array.isArray(v) ? !v.length : v == null || String(v).trim() === ""; };

  function use(def) { live = def && def.questions ? { version: def.version || null, core: def.core || {}, questions: def.questions } : EMPTY; return live; }
  async function load(sb) {
    try { var r = await sb.rpc("application_form_get"); use(r.error ? null : r.data); } catch (_) { use(null); }
    return live;
  }
  function word(key, standard) { var c = live.core[key]; return esc(c && c.label ? c.label : standard); }
  function help(key, cls) { var c = live.core[key]; return c && c.help ? '<p class="' + (cls || "aq-help") + '" id="aqh_' + key + '">' + esc(c.help) + "</p>" : ""; }
  // courses: [{ code, category }]
  function asked(q, courses) {
    var cats = q.categories || [], codes = q.courses || [];
    if (q.on === false) return false;
    return !(cats.length + codes.length) || courses.some(function (c) { return cats.indexOf(c.category) >= 0 || codes.indexOf(c.code) >= 0; });
  }
  function ask(step, courses) { return live.questions.filter(function (q) { return (!step || q.step === step) && asked(q, courses || []); }); }

  function html(list, values, o) {
    values = values || {};
    return list.map(function (q) {
      var id = o.prefix + q.id, v = values[q.id], req = q.required ? ' <span class="req required-mark">*</span>' : " <small>(optional)</small>", hint = q.help ? '<p class="aq-help" id="' + id + '_h">' + esc(q.help) + "</p>" : "";
      var by = q.help ? ' aria-describedby="' + id + '_h"' : "", wide = q.type === "long" || q.type === "one" || q.type === "many", err = '<p class="' + o.errClass + '" id="' + o.err + q.id + '"></p>', open = '<div class="' + o.field + (wide ? " " + o.wide : "") + ' aq-field">';
      if (q.type === "one" || q.type === "many" || q.type === "yesno") {
        var many = q.type === "many", opts = q.type === "yesno" ? ["Yes", "No"] : q.options || [];
        return open + '<p class="aq-label" id="' + id + '_t">' + esc(q.label) + req + "</p>" + hint + '<div class="aq-opts' + (q.type === "yesno" ? " two" : "") + '" id="' + id + '" role="' + (many ? "group" : "radiogroup") + '" tabindex="-1" aria-labelledby="' + id + '_t"' + by + ">" +
          opts.map(function (t, i) { var on = many ? Array.isArray(v) && v.indexOf(t) >= 0 : v === t; return '<label class="aq-opt"><input type="' + (many ? "checkbox" : "radio") + '" name="' + id + '" id="' + id + "_" + i + '" value="' + esc(t) + '"' + (on ? " checked" : "") + "><span>" + esc(t) + "</span></label>"; }).join("") + "</div>" + err + "</div>";
      }
      var val = esc(blank(v) ? "" : v), control = q.type === "long" ? '<textarea id="' + id + '" rows="3" maxlength="2000"' + by + ">" + val + "</textarea>"
        : '<input id="' + id + '" type="' + (q.type === "date" ? "date" : "text") + '"' + (q.type === "number" ? ' inputmode="decimal" maxlength="17"' : q.type === "short" ? ' maxlength="200"' : "") + ' autocomplete="off" value="' + val + '"' + by + ">";
      return open + '<label for="' + id + '">' + esc(q.label) + req + "</label>" + hint + control + err + "</div>";
    }).join("");
  }
  function read(root, list, o, kept) {
    var out = Object.assign({}, kept);
    list.forEach(function (q) {
      var el = root && root.querySelector("#" + o.prefix + q.id); if (!el) return;
      if (q.type === "one" || q.type === "yesno") { var r = el.querySelector("input:checked"); out[q.id] = r ? r.value : ""; }
      else if (q.type === "many") out[q.id] = Array.prototype.map.call(el.querySelectorAll("input:checked"), function (x) { return x.value; });
      else out[q.id] = String(el.value || "").trim();
    });
    return out;
  }
  function errors(list, values) {
    var e = {};
    list.forEach(function (q) {
      var v = values[q.id];
      if (blank(v)) { if (q.required) e[q.id] = q.type === "one" || q.type === "yesno" ? "Choose an answer." : q.type === "many" ? "Choose at least one answer." : q.type === "date" ? "Choose a date." : "Please answer this question."; return; }
      if (q.type === "number" && !/^-?\d{1,12}(\.\d{1,4})?$/.test(v)) e[q.id] = "Enter a number, for example 3.";
      if ((q.type === "one" && (q.options || []).indexOf(v) < 0) || (q.type === "many" && !v.some(function (x) { return (q.options || []).indexOf(x) >= 0; }) && q.required)) e[q.id] = "Choose an answer.";
    });
    return e;
  }
  // Saved answers, [{ id, label, type, value }], as { id: value } for the form.
  function values(saved) { var out = {}; (Array.isArray(saved) ? saved : []).forEach(function (a) { if (a && a.id) out[a.id] = a.value; }); return out; }
  function text(a) {
    var v = a && a.value; if (Array.isArray(v)) return v.join(", ");
    var m = a && a.type === "date" && /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
    return m ? Number(m[3]) + " " + ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][m[2] - 1] + " " + m[1] : String(v == null ? "" : v);
  }
  async function save(sb, app, courses, vals) {
    if (!live.version || (!live.questions.length && !(app.extra_answers || []).length)) return app.extra_answers || [];
    var send = {}; ask("", courses).forEach(function (q) { if (!blank(vals[q.id])) send[q.id] = vals[q.id]; });
    var r = await sb.rpc("save_application_answers", { p_app: app.id, p_version: live.version, p_courses: courses.map(function (c) { return c.code; }), p_answers: send });
    if (r.error) throw new Error(r.error.message);
    return r.data || [];
  }
  window.AHQuestions = { load: load, use: use, word: word, help: help, ask: ask, html: html, read: read, errors: errors, values: values, text: text, save: save };
})();
