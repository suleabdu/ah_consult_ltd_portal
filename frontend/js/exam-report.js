/* =============================================================================
   js/exam-report.js  -  the question report of an exam (V20.19)

   Worked out in the browser from the submissions already on screen. One record per
   candidate (the attempt that counts); cancelled attempts, absences and exams written
   on paper are left out, because they have no answers to look at.
     right        average share of the marks earned on the question
     separation   how much better the strongest third did than the weakest third
   ============================================================================= */
(function () {
  "use strict";
  var MIN = 5; // fewer answers than this say nothing reliable about a question
  function analyse(questions, attempts) {
    var use = attempts.filter(function (a) { return a && a.status !== "in_progress" && !a.absent && (a.mode || "online") === "online" && a.integrity_decision !== "void"; });
    var ranked = use.slice().sort(function (a, b) { return share(b) - share(a); });
    function share(a) { return Number(a.max_score) > 0 ? Number(a.final_score || 0) / Number(a.max_score) : 0; }
    function given(a, q) { return !Array.isArray(a.question_order) || !a.question_order.length || a.question_order.indexOf(q.id) >= 0; }
    function got(a, q) { var m = a.manual_scores && a.manual_scores[q.id], v = m != null ? m : a.auto_scores && a.auto_scores[q.id]; return v == null ? null : Math.max(0, Number(v)) / Number(q.marks || 1); }
    function filled(v) { return v != null && v !== "" && !(Array.isArray(v) && !v.length) && !(typeof v === "string" && !v.trim()); }
    var mean = function (l) { return l.length ? l.reduce(function (n, x) { return n + x; }, 0) / l.length : null; };
    var rows = questions.map(function (q) {
      var who = ranked.filter(function (a) { return given(a, q); }), marked = who.filter(function (a) { return got(a, q) != null; }), third = Math.floor(marked.length / 3);
      var r = { q: q, given: who.length, answered: who.filter(function (a) { return filled((a.answers || {})[q.id]); }).length, right: mean(marked.map(function (a) { return got(a, q); })), gap: null, choices: null, flags: [] };
      if (marked.length >= 9) r.gap = mean(marked.slice(0, third).map(function (a) { return got(a, q); })) - mean(marked.slice(-third).map(function (a) { return got(a, q); }));
      if (q.kind === "single" || q.kind === "multiple" || q.kind === "true_false") r.choices = (q.options || []).map(function (o, i) { return { text: o, right: (q.correct || []).indexOf(i) >= 0, n: who.filter(function (a) { var v = (a.answers || {})[q.id]; return Array.isArray(v) ? v.indexOf(i) >= 0 : v === i; }).length }; });
      if (r.answered < MIN || r.right == null) { r.few = true; return r; }
      var top = r.choices && q.kind !== "multiple" ? r.choices.slice().sort(function (a, b) { return b.n - a.n; })[0] : null;
      if (top && !top.right && top.n > (r.choices.filter(function (c) { return c.right; })[0] || { n: 0 }).n && (r.gap == null || r.gap <= 0.1)) r.flags.push(["bad", "Check the answer key", "Most candidates chose “" + top.text + "”."]);
      else if (r.gap != null && r.gap < -0.05) r.flags.push(["bad", "Check the answer key", "Weaker candidates did better on it than stronger ones."]);
      else if (r.right < 0.2) r.flags.push(["warn", "Very hard", "Fewer than 1 in 5 of the marks were earned."]);
      else if (r.right > 0.95) r.flags.push(["none", "Very easy", "Almost everyone got it right."]);
      else if (r.gap != null && r.gap < 0.1) r.flags.push(["warn", "Does not separate", "Strong and weak candidates did about the same."]);
      if (r.answered < r.given * 0.7) r.flags.push(["warn", "Often left out", (r.given - r.answered) + " of " + r.given + " gave no answer."]);
      return r;
    });
    return { sat: use.length, average: mean(use.filter(function (a) { return !a.needs_marking; }).map(share)), rows: rows, check: rows.filter(function (r) { return r.flags.some(function (f) { return f[0] === "bad"; }); }).length };
  }
  var pc = function (v) { return v == null ? "–" : Math.round(v * 100) + "%"; }, pc1 = function (v) { return v == null ? "–" : Math.round(v * 1000) / 10 + "%"; };
  var gapWord = function (g) { return g == null ? "–" : g >= 0.3 ? "Good" : g >= 0.1 ? "Fair" : g >= -0.05 ? "Weak" : "Reversed"; };
  // o: exam, questions, attempts (the one that counts for each candidate), kinds, esc, csv(name, rows)
  function open(o) {
    var esc = o.esc, R = analyse(o.questions, o.attempts), back = document.activeElement, only = false, m = document.createElement("div"); m.className = "mdl";
    var key = function (e) { if (e.key === "Escape") close(); }, close = function () { document.removeEventListener("keydown", key); m.remove(); if (back && back.isConnected) back.focus(); };
    function row(r, i) {
      return '<li class="qr-q"><div class="qr-top"><b>Question ' + (i + 1) + "</b>" + r.flags.map(function (f) { return ' <span class="pill ' + f[0] + '">' + esc(f[1]) + "</span>"; }).join("") + (r.few ? ' <span class="pill none">Too few answers to judge</span>' : "") + "</div><p>" + esc(r.q.prompt) + '</p><dl class="qr-nums"><div><dt>Marks earned</dt><dd>' + pc(r.right) + "</dd></div><div><dt>Answered</dt><dd>" + r.answered + " of " + r.given + "</dd></div><div><dt>Separates strong from weak</dt><dd>" + gapWord(r.gap) + "</dd></div></dl>" +
        (r.choices && r.given ? '<ul class="qr-ch" aria-label="What candidates chose">' + r.choices.map(function (c) { var w = Math.round(c.n * 100 / r.given); return '<li class="' + (c.right ? "is-right" : "") + '"><span>' + esc(c.text) + (c.right ? " <b>(correct)</b>" : "") + "</span><span>" + c.n + " · " + w + '%</span><i style="--w:' + w + '%" aria-hidden="true"></i></li>'; }).join("") + "</ul>" : "") +
        r.flags.map(function (f) { return '<p class="sub">' + esc(f[2]) + "</p>"; }).join("") + "</li>";
    }
    function draw() {
      var L = R.rows.map(function (r, i) { return [r, i]; }).filter(function (x) { return !only || x[0].flags.length; });
      m.innerHTML = '<div class="mbox qb-box" role="dialog" aria-modal="true" aria-labelledby="qrT"><div class="qb-head"><h3 id="qrT" tabindex="-1">Question report</h3><button class="btn g s" type="button" data-x>Close</button></div>' +
        (R.sat ? '<div class="xm-kpis"><div class="xm-kpi"><b>' + R.sat + '</b><span>Candidates</span></div><div class="xm-kpi"><b>' + pc1(R.average) + '</b><span>Average of those who sat</span></div><div class="xm-kpi' + (R.check ? " warn" : "") + '"><b>' + R.check + '</b><span>Answer keys to check</span></div></div>' + (R.sat < 9 ? '<div class="notice i">With fewer than 9 candidates, treat these figures as a hint only.</div>' : "") +
          '<div class="row qb-tools"><label class="xm-check"><input type="checkbox" data-only' + (only ? " checked" : "") + '> Only questions to look at</label><button class="btn g s" type="button" data-csv>Download (CSV)</button></div>' + (L.length ? '<ol class="qr-list">' + L.map(function (x) { return row(x[0], x[1]); }).join("") + "</ol>" : '<div class="notice s">No question needs a second look.</div>') : '<div class="notice i">No one has submitted this exam online yet.</div>') + "</div>";
      m.querySelector("[data-x]").onclick = close; var c = m.querySelector("[data-only]"); if (c) c.onchange = function () { only = c.checked; draw(); m.querySelector("[data-only]").focus(); };
      var d = m.querySelector("[data-csv]"); if (d) d.onclick = function () { o.csv("question_report", [["No.", "Question", "Type", "Topic", "Difficulty", "Marks", "Given", "Answered", "Marks earned", "Separates", "Look at", "Choices"]].concat(R.rows.map(function (r, i) { return [i + 1, r.q.prompt, o.kinds[r.q.kind], r.q.topic || "", r.q.difficulty || "", r.q.marks, r.given, r.answered, pc(r.right), gapWord(r.gap), r.flags.map(function (f) { return f[1]; }).join("; "), (r.choices || []).map(function (c) { return c.text + ": " + c.n + (c.right ? " (correct)" : ""); }).join(" | ")]; }))); };
    }
    draw(); document.body.appendChild(m); document.addEventListener("keydown", key); m.querySelector("#qrT").focus();
  }
  window.AHExamReport = { analyse: analyse, open: open };
})();
