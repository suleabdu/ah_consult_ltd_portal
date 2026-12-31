/* =============================================================================
   js/my-exam-results.js  -  a signed-in student's Exam Portal exams and results (V19.3).
   A mark and its slip open when the result of its course is published (V20.33); before that only the status shows.
   AHMyResults.mount(host, sb)  renders the list into host and wires the result slips
   (js/exam-slip.js, css/exam-slip.css).
   ============================================================================= */
(function () {
  "use strict";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var day = function (x) { return x ? new Date(x).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : ""; };
  var STATE = { not_started: ["none", "Not taken"], in_progress: ["wait", "In progress"], being_marked: ["wait", "Being marked"], marked: ["ok", "Marked"], published: ["ok", "Result ready"] };

  function card(x, si, ei) {
    var st = STATE[x.state] || ["none", x.state || ""], r = x.result;
    var body = r
      ? '<div class="mxr-score"><b>' + esc(r.score) + '<small> / ' + esc(r.max_score) + '</small></b>' +
        (r.percent != null ? '<span>' + esc(r.percent) + '%</span>' : '') +
        (x.absent ? '<span class="pill none">Absent</span>' : r.passed != null ? '<span class="pill ' + (r.passed ? 'ok' : 'bad') + '">' + (r.passed ? 'Pass' : 'Below pass mark') + '</span>' : '') + '</div>' +
        '<button class="btn s" type="button" data-mxr-slip="' + si + ':' + ei + '">View and print result slip</button>'
      : x.state === "being_marked" ? '<p class="sub">Submitted ' + esc(day(x.submitted_at)) + '. Your tutor is marking it.</p>'
      : x.state === "marked" ? '<p class="sub">' + (x.absent ? "You are recorded as absent from this exam." : "This exam is marked.") + ' The mark opens when the result of this course is published.</p>'
      : x.state === "in_progress" ? '<p class="sub">You started this exam. Continue it on the <a href="/exams">Exam Portal</a> before time runs out.</p>'
      : x.exam_mode && x.exam_mode !== "online" ? '<p class="sub">This is a ' + (x.exam_mode === "paper" ? "paper" : "practical") + ' exam. Your tutor marks it after you take it.</p>'
      : '<p class="sub">Not taken yet. Online exams are sat on the <a href="/exams">Exam Portal</a>.</p>';
    return '<article class="mxr-card"><div class="mxr-top"><div><h4>' + esc(x.title) + '</h4>' +
      (x.course_name || x.course_code ? '<p class="sub">' + esc(x.course_name || x.course_code) + '</p>' : '') +
      '</div><span class="pill ' + st[0] + '">' + esc(st[1]) + '</span></div>' + body + '</article>';
  }

  async function mount(host, sb) {
    if (!host || !sb) return;
    host.innerHTML = '<p class="sub mxr-loading">Loading your exam results…</p>';
    var r = await sb.rpc("my_exam_results");
    if (r.error) { host.innerHTML = '<div class="notice e">Your exam results could not be loaded. Refresh the page to try again.</div>'; return; }
    var data = r.data || {}, sets = data.sets || [], inst = data.institution || {};
    var all = []; sets.forEach(function (s) { (s.exams || []).forEach(function (x) { all.push(x); }); });
    if (!all.length) { host.innerHTML = '<p class="sub">You have no exams on the Exam Portal yet.</p>'; return; }
    if ((inst.logo_path || inst.watermark_path) && window.AHExamSlip) window.AHExamSlip.withLogo(sb, inst);
    var published = all.filter(function (x) { return x.result; }).length;
    host.innerHTML = '<p class="sub mxr-sum"><b>' + all.length + '</b> exam' + (all.length === 1 ? '' : 's') + (published ? ' · <b>' + published + '</b> with a result to view' : '') + '</p>' +
      '<div class="mxr-list">' + sets.map(function (s, si) { return (s.exams || []).map(function (x, ei) { return card(x, si, ei); }).join(""); }).join("") + '</div>';
    host.querySelectorAll("[data-mxr-slip]").forEach(function (b) {
      b.onclick = function () {
        var p = b.dataset.mxrSlip.split(":"), s = sets[Number(p[0])], x = s && s.exams[Number(p[1])];
        if (!x || !window.AHExamSlip) return;
        window.AHExamSlip.open(x, { name: s.name, candidate_ref: s.candidate_ref, institution: inst });
      };
    });
  }
  window.AHMyResults = { mount: mount };
})();
