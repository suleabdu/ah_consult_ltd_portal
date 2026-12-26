/* =============================================================================
   js/full-result.js  -  the student's full result (V20.12).
   One printable statement with every course the student is enrolled on, online or on paper.
   The database (my_full_result) holds it back until attendance, CA and exams are entered and published for all
   of them. Until then it only says which parts are recorded, never a mark.
   AHFullResult.mount(host, sb)  shows the state on the Results page and opens the statement.
   Uses the print rules and letterhead designs of css/exam-slip.css.
   ============================================================================= */
(function () {
  "use strict";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var day = function (x) { return x ? new Date(x).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "—"; };
  var num = function (x) { return x == null ? "—" : String(Math.round(Number(x) * 100) / 100); };
  var MODE = { online: "Online exam", paper: "Paper exam", practical: "Practical exam" };
  var PILL = { Distinction: "ok", Credit: "info", Pass: "wait", Fail: "bad", Absent: "none" };

  // How each course mark was reached, in one line.
  function basis(c) {
    if (c.source === "course") {
      var p = [["Attendance", c.attendance], ["CA", c.ca], ["Exams", c.exams]].filter(function (x) { return x[1] != null; });
      if (c.objective != null || c.practical != null) p = [["CA", c.ca], ["Objective", c.objective], ["Practical", c.practical]].filter(function (x) { return x[1] != null; });
      return p.map(function (x) { return x[0] + " " + num(x[1]); }).join(" + ") || "Course assessment";
    }
    return (c.items || []).map(function (i) { return (MODE[i.mode] || "Exam") + ": " + (i.absent ? "absent" : num(i.score) + " / " + num(i.max)); }).join("; ");
  }
  function html(d) {
    var i = d.institution || {}, s = d.student || {};
    return '<article class="ex-slip frs design-' + esc(i.stationery_style || "ah_consult_diagonal") + " accent-" + esc(i.accent_color || "brand_orange") + (i.show_watermark === false ? "" : " has-watermark") + '" aria-label="Statement of results">' +
      '<header class="ex-slip-head">' + window.AHExamSlip.logo(i) +
      '<div>' + window.AHExamSlip.letterhead(i) + (i.organisation_tagline ? '<p class="ex-slip-tag">' + esc(i.organisation_tagline) + "</p>" : "") +
      '<p class="ex-slip-contact">' + esc([i.postal_address, i.phone, i.email, i.website].filter(function (v) { return v && String(v).trim(); }).join(" · ")) + "</p></div></header>" +
      '<h1 class="ex-slip-title">Student Result</h1>' +
      '<dl class="ex-slip-grid"><div><dt>Student</dt><dd>' + esc(s.name) + "</dd></div><div><dt>Student ID</dt><dd>" + esc(s.student_id || "—") + "</dd></div>" +
      "<div><dt>Intake</dt><dd>" + esc(s.intake || "—") + "</dd></div><div><dt>Result reference</dt><dd>" + esc(d.reference) + "</dd></div></dl>" +
      '<table class="ex-slip-table frs-table"><thead><tr><th scope="col">Course</th><th scope="col">How it was assessed</th><th scope="col">Mark (%)</th><th scope="col">Grade</th></tr></thead><tbody>' +
      (d.courses || []).map(function (c) {
        return '<tr><td data-l="Course"><b>' + esc(c.name) + "</b><small>" + esc([c.code, c.category].filter(Boolean).join(" · ")) + '</small></td><td data-l="Assessed">' + esc(basis(c)) + '</td><td data-l="Mark"><b>' + esc(c.absent ? "0" : num(c.total)) + '</b></td><td data-l="Grade"><b class="frs-g is-' + esc(String(c.grade).toLowerCase()) + '">' + esc(c.grade) + "</b></td></tr>";
      }).join("") + "</tbody></table>" +
      '<div class="ex-slip-summary"><div><span>Courses</span><b>' + esc(d.total) + "</b></div><div><span>Average</span><b>" + esc(num(d.average)) + '%</b></div><div><span>Overall grade</span><b class="frs-g is-' + esc(String(d.grade).toLowerCase()) + '">' + esc(d.grade) + "</b></div></div>" +
      '<p class="frs-key"><b>Grades:</b> Distinction 70 and above · Credit 60 to 69 · Pass 50 to 59 · Fail below 50. An absent candidate scores 0.</p>' +
      '<footer class="ex-slip-foot"><div><span>Published</span><b>' + esc(day(d.published_at)) + "</b></div><div><span>Printed</span><b>" + esc(day(new Date().toISOString())) + "</b></div><div><span>Status</span><b>All courses published</b></div>" +
      "<p>This is the student's own copy of their published results. The signed transcript and certificate are issued separately by the registrar. To confirm this result, contact the institution and quote the reference.</p></footer></article>";
  }
  function open(d) {
    var from = document.activeElement, host = document.createElement("div");
    host.className = "slip-host"; host.setAttribute("role", "dialog"); host.setAttribute("aria-modal", "true"); host.setAttribute("aria-label", "Your full result");
    host.innerHTML = '<div class="ex-slip-tools"><button class="btn g s" type="button" data-frs-close>← Back to results</button><button class="btn" type="button" data-slip-print>Print or save as PDF</button></div>' + html(d);
    document.body.appendChild(host); document.body.classList.add("slip-open");
    var close = function () { host.remove(); document.body.classList.remove("slip-open"); document.removeEventListener("keydown", key); if (from && from.focus) from.focus(); };
    var key = function (e) { if (e.key === "Escape") close(); };
    host.querySelector("[data-frs-close]").onclick = close;
    host.querySelector("[data-slip-print]").onclick = function () { window.print(); };
    document.addEventListener("keydown", key); host.querySelector("[data-frs-close]").focus();
  }
  // What is recorded so far for each course: ticks and waits, never a mark.
  function checklist(d) {
    return '<ul class="frs-list frs-check">' + (d.courses || []).map(function (c) {
      var p = c.progress || {}, parts = [["Attendance", p.attendance], ["CA", p.ca], ["Exam", p.exams]];
      return "<li><div><b>" + esc(c.name) + '</b><span class="frs-parts">' + parts.map(function (x) { return '<span class="' + (x[1] ? "is-in" : "is-wait") + '">' + x[0] + ": " + (x[1] ? "recorded" : "waiting") + "</span>"; }).join("") + "</span></div>" +
        '<span class="pill ' + (c.ready ? "ok" : "wait") + '">' + (c.ready ? "Published" : parts.every(function (x) { return x[1]; }) ? "Being checked" : "In progress") + "</span></li>";
    }).join("") + "</ul>";
  }
  function summary(d) {
    if (d.state === "ready") {
      return '<div class="frs-card is-ready"><div class="frs-top"><div><h3>Your full result is ready</h3><p class="sub">' + (d.total === 1 ? "Your course is published." : "All " + esc(d.total) + " of your courses are published.") + '</p></div><span class="pill ' + (PILL[d.grade] || "info") + '">' + esc(d.grade) + "</span></div>" +
        '<p class="frs-avg"><b>' + esc(num(d.average)) + "%</b> average</p>" +
        '<ul class="frs-list">' + d.courses.map(function (c) { return "<li><span>" + esc(c.name) + "</span><b>" + (c.absent ? "Absent" : esc(num(c.total)) + "%") + "</b></li>"; }).join("") + "</ul>" +
        '<button class="btn" type="button" data-frs-open>View and print full result</button></div>';
    }
    if (d.enrolled === false) return '<div class="frs-card is-held"><h3>Your full result is not ready yet</h3><p class="sub">Your exams are recorded. Your full result opens after you are admitted and enrolled on ' + (d.total === 1 ? "the course" : "the courses") + ", and your tutors complete your marks.</p></div>";
    return '<div class="frs-card is-held"><h3>Your full result is not ready yet</h3><p class="sub">It opens when attendance, CA and exams are complete and published for ' + (d.total === 1 ? "your course" : "all your courses") + ". <b>" + esc(d.published) + " of " + esc(d.total) + "</b> published so far.</p>" + checklist(d) + "</div>";
  }
  async function mount(host, sb) {
    if (!host || !sb) return;
    var r = await sb.rpc("my_full_result"), d = r.data;
    if (r.error) { host.innerHTML = '<div class="notice e">Your full result could not be loaded. Refresh the page to try again.</div>'; return; }
    if (!d || !d.state || d.state === "none") { host.innerHTML = ""; return; }
    if (d.institution) window.AHExamSlip.withLogo(sb, d.institution);
    host.innerHTML = summary(d);
    var b = host.querySelector("[data-frs-open]"); if (b) b.onclick = function () { open(d); };
  }
  window.AHFullResult = { mount: mount, html: html, summary: summary, checklist: checklist };
})();
