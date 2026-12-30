/* =============================================================================
   js/exam-paper-marks.js  -  marks for candidates who did not sit an exam online (V20.12).
   Paper and practical exams are marked here and count towards the course result like online ones.
   AHPaperMarks.open({ sb, toast, exam, questions, candidates, attempts, max, focus, done })
     Type marks (one total, or a mark for each question), tick Absent, or upload the template.
   The database (portal_exam_offline_marks) checks every row: the same rules for typing and uploading.
   Uses css/course-results.css for the check-before-saving list and css/exam-paper-marks.css.
   ============================================================================= */
(function () {
  "use strict";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var num = function (n) { return String(Math.round(Number(n || 0) * 100) / 100); };
  var plural = function (n, w) { return n + " " + w + (n === 1 ? "" : "s"); };
  var STATE = { "new": ["ok", "New"], change: ["wait", "Changed"], same: ["none", "No change"], error: ["bad", "To fix"], check: ["wait", "Confirm"] };
  var shown = function (r) { return r.absent ? "Absent" : num(r.mark); };

  function dialog(html, label, cls) {
    var from = document.activeElement, m = document.createElement("div"); m.className = "mdl";
    m.innerHTML = '<div class="mbox ' + cls + '" role="dialog" aria-modal="true" aria-label="' + esc(label) + '">' + html + "</div>";
    document.body.appendChild(m);
    var key = function (e) { if (e.key === "Escape" && m === document.body.querySelector(".mdl:last-of-type")) m.tryClose(); };
    m.shut = function () { document.removeEventListener("keydown", key); m.remove(); if (from && from.isConnected && from.focus) from.focus(); };
    m.tryClose = m.shut; document.addEventListener("keydown", key);
    return m;
  }

  function open(o) {
    var sb = o.sb, toast = o.toast, exam = o.exam, max = Number(o.max), Q = o.questions || [], last = {};
    (o.attempts || []).forEach(function (a) { var p = last[a.candidate_id]; if (!p || (a.attempt_no || 1) > (p.attempt_no || 1)) last[a.candidate_id] = a; });
    if (!(max > 0)) return toast("Set the total marks under Details first.", 1);
    var online = (o.candidates || []).filter(function (c) { return last[c.id] && (last[c.id].mode || "online") === "online"; });
    var list = (o.candidates || []).filter(function (c) { return online.indexOf(c) < 0; }).sort(function (a, b) { return String(a.full_name).localeCompare(String(b.full_name)); });
    if (!list.length) return toast(online.length ? "Every candidate took this exam online. Mark their submissions instead." : "Add the candidates first.", 1);
    var kind = exam.exam_mode === "practical" ? "practical" : "paper", ref = function (c) { return esc(c.candidate_ref || ""); };

    var m = dialog('<h3>Enter marks</h3><p class="sub">' + esc(exam.title) + " · out of " + num(max) + ". Marks go into Course results; students see them when the course result is published.</p>" +
      '<div class="pm-top"><label class="f">Taken as<select class="in" data-pm-mode><option value="paper"' + (kind === "paper" ? " selected" : "") + '>Paper exam</option><option value="practical"' + (kind === "practical" ? " selected" : "") + ">Practical exam</option></select></label>" +
      '<label class="f">Date taken (optional)<input class="in" type="date" data-pm-date max="' + new Date().toISOString().slice(0, 10) + '"></label></div>' +
      '<div class="row pm-file"><button class="btn g" type="button" data-pm-template>Download template</button><button class="btn g" type="button" data-pm-upload>Upload marks</button><input type="file" accept=".xlsx,.csv" hidden data-pm-input aria-label="Marks file"></div>' +
      (list.length > 8 ? '<label class="f">Find a candidate<input class="in" type="search" data-pm-find placeholder="Name or student ID" autocomplete="off"></label>' : "") +
      '<ul class="pm-list" aria-label="Candidates">' + list.map(function (c) {
        var a = last[c.id], per = a && !a.absent && a.manual_total == null && a.manual_scores && Object.keys(a.manual_scores).length;
        return '<li data-pm="' + esc(c.id) + '" data-find="' + esc((c.full_name + " " + (c.candidate_ref || "")).toLowerCase()) + '"><div class="pm-who"><b>' + esc(c.full_name) + "</b><small>" + ref(c) + (a ? " · saved: " + (a.absent ? "Absent" : num(a.final_score)) : "") + "</small></div>" +
          '<label class="pm-mark"><span class="sr-only">Mark for ' + esc(c.full_name) + '</span><input class="in" inputmode="decimal" maxlength="7" data-pm-mark placeholder="0–' + num(max) + '" value="' + (a && !a.absent ? num(a.manual_total != null ? a.manual_total : a.final_score) : "") + '"' + (a && a.absent || per ? " disabled" : "") + "></label>" +
          '<label class="pm-abs"><input type="checkbox" data-pm-abs' + (a && a.absent ? " checked" : "") + "> <span>Absent</span></label>" +
          (Q.length || a ? '<div class="pm-more">' + (Q.length ? '<button class="btn g s" type="button" data-pm-byq aria-expanded="' + !!per + '">Mark each question</button>' : "") + (a ? '<button class="btn g s" type="button" data-pm-clear="' + esc(a.id) + '">Remove mark</button>' : "") + "</div>" : "") +
          (Q.length ? '<div class="pm-qs" data-pm-qs' + (per ? "" : " hidden") + ">" + Q.map(function (q, i) { return '<label title="' + esc(q.prompt) + '"><span>Q' + (i + 1) + " / " + num(q.marks) + '</span><input class="in" inputmode="decimal" maxlength="6" data-pm-q="' + esc(q.id) + '" value="' + (per && a.manual_scores[q.id] != null ? num(a.manual_scores[q.id]) : "") + '"></label>'; }).join("") + "</div>" : "") +
          '<p class="cr-why" role="alert" hidden></p></li>';
      }).join("") + "</ul>" + (online.length ? '<p class="sub">' + plural(online.length, "candidate") + " took this exam online and " + (online.length === 1 ? "is" : "are") + " marked under Submissions.</p>" : "") +
      '<div class="row pm-foot"><button class="btn" type="button" data-pm-save disabled>Nothing to save yet</button><button class="btn g" type="button" data-pm-close>Close</button></div>', "Enter marks", "pm-box");

    var $ = function (s) { return m.querySelector(s); }, rows = [].slice.call(m.querySelectorAll("[data-pm]")), save = $("[data-pm-save]"), changed = false;
    // What is on screen for one candidate, as the database expects it; null when left empty.
    var value = function (li) {
      if (li.querySelector("[data-pm-abs]").checked) return { absent: true };
      var qs = li.querySelector("[data-pm-qs]");
      if (qs && !qs.hidden) { var s = {}, any = false; qs.querySelectorAll("[data-pm-q]").forEach(function (i) { var v = i.value.trim(); if (v) any = true; s[i.dataset.pmQ] = v; }); return any ? { scores: s } : null; }
      var v = li.querySelector("[data-pm-mark]").value.trim(); return v ? { mark: v } : null;
    };
    rows.forEach(function (li) { li.was = JSON.stringify(value(li)); });
    var mode0 = $("[data-pm-mode]").value;
    var edited = function () { var all = ($("[data-pm-mode]").value !== mode0 && rows.some(function (li) { return last[li.dataset.pm]; })) || !!$("[data-pm-date]").value; return rows.filter(function (li) { var v = value(li); return v && (JSON.stringify(v) !== li.was || (all && last[li.dataset.pm])); }); };
    var label = function () { var n = edited().length; save.disabled = !n; save.textContent = n ? "Save " + plural(n, "mark") : "Nothing to save yet"; };
    var sync = function (li) {
      var abs = li.querySelector("[data-pm-abs]").checked, box = li.querySelector("[data-pm-mark]"), qs = li.querySelector("[data-pm-qs]"), per = qs && !qs.hidden;
      if (abs) box.value = "";
      else if (per) { var t = 0, any = false; qs.querySelectorAll("[data-pm-q]").forEach(function (i) { if (i.value.trim()) { any = true; t += Number(i.value) || 0; } }); box.value = any ? num(t) : ""; }
      box.disabled = abs || per; if (qs) qs.querySelectorAll("input").forEach(function (i) { i.disabled = abs; });
      li.querySelector(".cr-why").hidden = true; label();
    };
    rows.forEach(function (li) {
      li.addEventListener("input", function () { sync(li); });
      var by = li.querySelector("[data-pm-byq]"), cl = li.querySelector("[data-pm-clear]");
      if (by) by.onclick = function () { var qs = li.querySelector("[data-pm-qs]"); qs.hidden = !qs.hidden; by.setAttribute("aria-expanded", String(!qs.hidden)); by.textContent = qs.hidden ? "Mark each question" : "Use one total"; if (qs.hidden) qs.querySelectorAll("input").forEach(function (i) { i.value = ""; }); sync(li); if (!qs.hidden) qs.querySelector("input").focus(); };
      if (cl) cl.onclick = async function () {
        if (!window.confirm("Remove this saved mark? The student goes back to not marked.")) return;
        cl.disabled = true; var r = await sb.rpc("portal_exam_offline_clear", { p_attempt: cl.dataset.pmClear });
        if (r.error) { cl.disabled = false; return toast(r.error.message, 1); }
        m.shut(); toast("Mark removed."); o.done();
      };
    });
    $("[data-pm-mode]").onchange = $("[data-pm-date]").onchange = label;
    var find = $("[data-pm-find]"); if (find) find.oninput = function () { var q = find.value.trim().toLowerCase(); rows.forEach(function (li) { li.hidden = !!q && li.dataset.find.indexOf(q) < 0; }); };
    var args = function (data, saveIt) { return { p_exam: exam.id, p_rows: data, p_mode: $("[data-pm-mode]").value, p_sat_on: $("[data-pm-date]").value || null, p_save: saveIt }; };
    m.tryClose = function () { if (edited().length && !window.confirm("Close without saving the marks you typed?")) return; m.shut(); if (changed) o.done(); };
    $("[data-pm-close]").onclick = m.tryClose;
    save.onclick = async function () {
      var todo = edited(); if (!todo.length) return;
      save.disabled = true; save.textContent = "Saving…";
      var r = await sb.rpc("portal_exam_offline_marks", args(todo.map(function (li, i) { return Object.assign({ row: i + 1, candidate_id: li.dataset.pm }, value(li)); }), true));
      if (r.error) { label(); return toast(r.error.message, 1); }
      var bad = 0; (r.data.rows || []).forEach(function (x) {
        var li = todo[x.row - 1]; if (!li) return;
        if (x.state === "error") { bad++; var p = li.querySelector(".cr-why"); p.textContent = x.message; p.hidden = false; } else { changed = true; li.was = JSON.stringify(value(li)); }
      });
      if (!bad) { m.shut(); toast(plural(todo.length, "mark") + " saved."); return o.done(); }
      label(); toast((todo.length - bad) + " saved, " + bad + " to fix.", 1);
      var first = m.querySelector(".cr-why:not([hidden])"); if (first) first.closest("li").scrollIntoView({ block: "center" });
    };

    // ---- spreadsheet: template out, checked list in ----
    $("[data-pm-template]").onclick = function () {
      window.AHResultsSheet.downloadExam("Marks-" + exam.title.slice(0, 50) + ".xlsx", list.map(function (c) { var a = last[c.id]; return { student_id: c.candidate_ref, name: c.full_name, mark: a ? (a.absent ? "Absent" : num(a.final_score)) : "", feedback: a && a.feedback || "" }; }), max);
    };
    var input = $("[data-pm-input]"), up = $("[data-pm-upload]"); up.onclick = function () { input.value = ""; input.click(); };
    input.onchange = async function () {
      var file = input.files[0], got, r; if (!file) return;
      if (edited().length && !window.confirm("The marks you typed are not saved. Continue with the file instead?")) return;
      up.disabled = true; up.textContent = "Checking…";
      try { got = await window.AHResultsSheet.readExam(file); r = await sb.rpc("portal_exam_offline_marks", args(got.rows, false)); if (r.error) throw r.error; }
      catch (e) { return toast(e.message || "This file could not be checked.", 1); } finally { up.disabled = false; up.textContent = "Upload marks"; }
      preview(file.name, got, r.data);
    };
    function preview(name, got, res) {
      var c = res.counts, good = c["new"] + c.change, by = {}; got.rows.forEach(function (x) { by[x.row] = x; });
      var need = function (x) { return x.warning && (x.state === "new" || x.state === "change"); }, st = function (x) { return need(x) ? "check" : x.state; }, order = { error: 0, check: 1, change: 2, "new": 3, same: 4 };
      var all = res.rows.slice().sort(function (a, b) { return order[st(a)] - order[st(b)] || a.row - b.row; }), doubt = all.filter(need), tidy = all.filter(function (x) { return x.tidied; }).length;
      var p = dialog('<h3>Check before saving</h3><p class="sub">' + esc(name) + ". Nothing is saved yet.</p><p class=\"cr-sum\">" + [[c["new"], "new", "ok"], [c.change, "changed", "wait"], [c.same, "with no change", "none"], [doubt.length, "to confirm", "wait"], [c.error, "to fix", "bad"]].filter(function (x) { return x[0]; }).map(function (x) { return '<span class="pill ' + x[2] + '">' + x[0] + " " + x[1] + "</span>"; }).join(" ") + "</p>" +
        (got.skipped ? '<p class="sub">' + plural(got.skipped, "row") + " without a mark left out.</p>" : "") + (tidy ? '<p class="sub">Marks were tidied on ' + plural(tidy, "row") + ". Each change is shown below.</p>" : "") + (c.error && good ? '<div class="warnbox">Rows to fix are not saved. Correct them in the file and upload it again.</div>' : "") +
        (doubt.length ? '<div class="warnbox"><b>Some marks may be for the wrong student.</b> Tick a row only after checking it. Rows you leave unticked are not saved.</div>' : "") +
        '<ul class="cr-rows" tabindex="0" aria-label="Rows in the file">' + all.map(function (x) {
          return "<li><div><b>" + esc(x.name || x.student_id || "Row " + x.row) + "</b><small>Row " + esc(x.row) + " · " + esc(x.student_id || "") + "</small>" +
            (x.message ? '<p class="cr-why">' + esc(x.message) + "</p>" : "<p><b>" + shown(x) + "</b>" + (x.absent ? "" : " / " + num(res.total)) + (x.state === "change" && x.before ? ' <span class="cr-old">was ' + shown(x.before) + "</span>" : "") + "</p>") +
            (x.tidied ? '<p class="cr-tidy">Tidied: ' + esc(x.tidied) + "</p>" : "") +
            (need(x) ? '<p class="cr-why">' + esc(x.warning) + '</p><label class="cr-tick"><input type="checkbox" data-pm-ok="' + esc(x.row) + '"> <span>I checked. This mark is for ' + esc(x.name) + ".</span></label>" : "") + '</div><span class="pill ' + STATE[st(x)][0] + '">' + STATE[st(x)][1] + "</span></li>";
        }).join("") + '</ul><div class="row">' + (good ? '<button class="btn" type="button" data-pm-go></button>' : "") + '<button class="btn g" type="button" data-pm-x>' + (good ? "Cancel" : "Close") + "</button></div>", "Check before saving", "cr-box");
      var ticks = [].slice.call(p.querySelectorAll("[data-pm-ok]")), go = p.querySelector("[data-pm-go]");
      p.querySelector("[data-pm-x]").onclick = p.shut;
      if (!go) return p.querySelector("[data-pm-x]").focus();
      var count = function () { var n = good - ticks.filter(function (t) { return !t.checked; }).length; go.disabled = !n; go.textContent = n ? "Save " + plural(n, "mark") : "Nothing to save yet"; };
      ticks.forEach(function (t) { t.onchange = count; }); count(); go.focus();
      go.onclick = async function () {
        ticks.forEach(function (t) { by[t.dataset.pmOk].confirmed = t.checked; t.disabled = true; }); go.disabled = true; go.textContent = "Saving…";
        var r = await sb.rpc("portal_exam_offline_marks", args(got.rows, true));
        if (r.error) { ticks.forEach(function (t) { t.disabled = false; }); go.disabled = false; go.textContent = "Try again"; return toast(r.error.message, 1); }
        var n = r.data.counts; p.shut(); m.shut(); toast(plural(n["new"] + n.change, "mark") + " saved." + (n.error ? " " + n.error + " not saved." : "") ); o.done();
      };
    }
    var f = o.focus && m.querySelector('[data-pm="' + o.focus + '"]'), box = (f || rows[0]).querySelector("[data-pm-mark]"); if (f) f.scrollIntoView({ block: "center" });
    if (!box.disabled) box.focus(); else $("[data-pm-close]").focus();
  }
  window.AHPaperMarks = { open: open };
})();
