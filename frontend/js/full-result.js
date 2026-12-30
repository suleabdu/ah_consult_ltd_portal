/* =============================================================================
   js/full-result.js  -  the student's full result (V20.12).
   One printable statement with every course the student is enrolled on, online or on paper.
   A course is on it as soon as its attendance, CA and exams are published (V20.33, my_full_result). The courses that
   are left are listed with what is recorded so far, never a mark.
   AHFullResult.mount(host, sb)  shows the state on the Results page and opens the statement.
   Uses the print rules and letterhead designs of css/exam-slip.css.
   ============================================================================= */
(function () {
  "use strict";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var day = function (x) { return x ? new Date(x).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "—"; };
  var num = function (x) { return x == null ? "—" : String(Math.round(Number(x) * 100) / 100); };
  var MODE = { online: "Online exam", paper: "Paper exam", practical: "Practical exam" };
  var tone = function (d, name) { return window.AHGrading.tone(name, d.bands); };

  var PARTS = [["attendance", "Attendance"], ["ca", "Test"], ["exams", "Exam"]];
  var birth = function (x) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(x || ""); return m ? m[3] + "/" + m[2] + "/" + m[1] : x || "—"; };
  // The score of one part. An exam taken only on the Exam Portal has no attendance or test.
  function part(c, k) {
    if (c.source === "course") return c[k];
    if (k !== "exams") return null;
    return c.absent ? 0 : c.total;
  }
  // "Attendance /10" in the heading when every course has the same limit; otherwise the limit stands beside each score.
  function shared(d, k) {
    var all = (d.courses || []).map(function (c) { return c.limits ? c.limits[k] : null; });
    return all.length && all[0] != null && all.every(function (x) { return x === all[0]; }) ? all[0] : null;
  }
  function html(d) {
    var i = d.institution || {}, s = d.student || {}, sign = d.signatory, G = window.AHGrading, list = d.courses || [], S = window.AHExamSlip;
    var sum = list.reduce(function (n, c) { return n + (c.absent ? 0 : Number(c.total) || 0); }, 0), limit = PARTS.map(function (p) { return shared(d, p[0]); });
    var field = function (l, v) { return "<div><dt>" + l + "</dt><dd>" + esc(v || "—") + "</dd></div>"; };
    return '<article class="ex-slip frs design-' + esc(i.stationery_style || "ah_consult_diagonal") + " accent-" + esc(i.accent_color || "brand_orange") + (i.show_watermark === false ? "" : " has-watermark") + '" aria-label="Statement of results">' + S.head(i) +
      '<h1 class="ex-slip-title">Student Result</h1>' +
      '<div class="frs-who"><dl class="ex-slip-grid">' + field("Name", s.name) + field("Student ID", s.student_id) + field("Gender", s.gender) + field("Date of birth", birth(s.dob)) + field("Intake", s.intake) + field("Result reference", d.reference) + "</dl>" +
      '<div class="frs-photo" data-frs-photo>' + (s.photo_url ? '<img src="' + esc(s.photo_url) + '" alt="Passport photograph of ' + esc(s.name) + '">' : "<span>Passport photograph</span>") + "</div></div>" +
      '<table class="ex-slip-table frs-table"><colgroup>' + ['sn', 'course', 'code', 'part', 'part', 'part', 'score', 'grade', 'remark'].map(function (k) { return '<col class="c-' + k + '">'; }).join('') + '</colgroup><thead><tr><th scope="col">SN</th><th scope="col">Course</th><th scope="col">Code</th>' + PARTS.map(function (p, n) { return '<th scope="col">' + p[1] + (limit[n] != null ? " <small>/" + esc(limit[n]) + "</small>" : "") + "</th>"; }).join("") + '<th scope="col">Score <small>/100</small></th><th scope="col">Grade</th><th scope="col">Remarks</th></tr></thead><tbody>' +
      list.map(function (c, n) {
        return '<tr><td data-l="SN">' + (n + 1) + '</td><td data-l="Course"><b>' + esc(c.name) + "</b>" + (c.category ? "<small>" + esc(c.category) + "</small>" : "") + '</td><td data-l="Code">' + esc(c.code) + "</td>" +
          PARTS.map(function (p, x) { var v = part(c, p[0]); return '<td data-l="' + p[1] + (limit[x] != null ? " /" + esc(limit[x]) : "") + '">' + esc(num(v)) + (v != null && limit[x] == null && c.limits && c.limits[p[0]] != null ? "<small>/" + esc(c.limits[p[0]]) + "</small>" : "") + "</td>"; }).join("") +
          '<td data-l="Score"><b>' + esc(c.absent ? "0" : num(c.total)) + '</b></td><td data-l="Grade"><b class="frs-g is-' + tone(d, c.grade) + '">' + esc(G.letter(c.grade, d.bands) || "—") + '</b></td><td data-l="Remarks">' + esc(c.grade) + "</td></tr>";
      }).join("") + '</tbody><tfoot><tr><th colspan="6" scope="row">Total score</th><td data-l="Total score"><b>' + esc(num(sum)) + '</b></td><td colspan="2"></td></tr></tfoot></table>' +
      '<p class="frs-how"><b>How the score is worked out:</b> Attendance + Test + Exam = Score out of 100. Average = total score ' + esc(num(sum)) + " ÷ " + esc(list.length) + (list.length === 1 ? " course" : " courses") + " = " + esc(num(d.average)) + "%.</p>" +
      '<div class="ex-slip-summary"><div><span>' + (d.complete === false ? "Completed" : "Courses") + "</span><b>" + (d.complete === false ? esc(list.length) + " of " + esc(d.total) : esc(list.length)) + "</b></div><div><span>Average</span><b>" + esc(num(d.average)) + '%</b></div><div><span>Overall grade</span><b class="frs-g is-' + tone(d, d.grade) + '">' + esc(G.letter(d.grade, d.bands)) + " · " + esc(d.grade) + "</b></div></div>" +
      (d.complete === false ? '<p class="frs-left"><b>' + esc(d.package || "Courses") + ": " + esc(d.published) + " of " + esc(d.total) + " completed.</b> Still to complete: " + esc((d.left || []).map(function (c) { return c.name + (c.category ? " (" + c.category + ")" : ""); }).join(", ")) + ".</p>" : "") +
      '<p class="frs-key"><b>Grades:</b> ' + esc((d.bands || []).map(function (b, n, all) { return G.letter(b.name, all) + " " + b.name + " " + b.min + "–" + (n ? all[n - 1].min - 1 : 100); }).join(" · ")) + ".</p>" +
      '<footer class="ex-slip-foot frs-foot"><div class="frs-sign">' + (sign && sign.image ? '<img src="' + esc(sign.image) + '" alt="Signature of ' + esc(sign.name) + '">' : "") + "<b>" + esc(sign ? sign.name : "") + "</b><span>" + esc(sign ? sign.title : "Academic Coordinator") + "</span>" + "</div>" +
      '<div class="frs-qr"><div data-frs-qr></div><span>Scan to check this result</span></div>' +
      "<p>This is the student's own copy. Anyone can confirm it by scanning the code, or at " + esc(location.host) + "/verify-document with the result reference.</p></footer></article>";
  }
  function open(d) {
    var from = document.activeElement, host = document.createElement("div");
    host.className = "slip-host"; host.setAttribute("role", "dialog"); host.setAttribute("aria-modal", "true"); host.setAttribute("aria-label", "Your full result");
    host.innerHTML = '<div class="ex-slip-tools"><button class="btn g s" type="button" data-frs-close>← Back to results</button><button class="btn" type="button" data-slip-print>Print or save as PDF</button><p class="ex-slip-tip">If your browser adds its own date or web address, untick <b>Headers and footers</b> in the print window.</p></div>' + html(d);
    document.body.appendChild(host); document.body.classList.add("slip-open");
    window.AHExamSlip.qr(host.querySelector("[data-frs-qr]"), location.origin + "/verify-document?ref=" + encodeURIComponent(d.reference));
    var close = function () { host.remove(); document.body.classList.remove("slip-open"); document.removeEventListener("keydown", key); if (from && from.focus) from.focus(); };
    var key = function (e) { if (e.key === "Escape") close(); };
    host.querySelector("[data-frs-close]").onclick = close;
    host.querySelector("[data-slip-print]").onclick = function () { window.print(); };
    document.addEventListener("keydown", key); host.querySelector("[data-frs-close]").focus();
  }
  // What is recorded so far for each course that is left: ticks and waits, never a mark.
  function checklist(d) {
    return '<ul class="frs-list frs-check">' + (d.left || d.courses || []).filter(function (c) { return !c.ready; }).map(function (c) {
      var p = c.progress || {}, parts = [["Attendance", p.attendance], ["CA", p.ca], ["Exam", p.exams]], later = c.when === "later";
      return "<li><div><b>" + esc(c.name) + (c.category ? " (" + esc(c.category) + ")" : "") + "</b>" + (later ? '<span class="frs-parts">' + (c.waits_for ? "Opens after " + esc(c.waits_for) + " is passed" : c.intake ? "Planned for " + esc(c.intake) : "Ready to add from My courses, with your package reference") + "</span>" :
        '<span class="frs-parts">' + parts.map(function (x) { return '<span class="' + (x[1] ? "is-in" : "is-wait") + '">' + x[0] + ": " + (x[1] ? "recorded" : "waiting") + "</span>"; }).join("") + "</span>") + "</div>" +
        '<span class="pill ' + (later ? "none" : "wait") + '">' + (later ? "Later" : parts.every(function (x) { return x[1]; }) ? "Being checked" : "In progress") + "</span></li>";
    }).join("") + "</ul>";
  }
  function summary(d) {
    if (d.state === "ready") {
      var part = d.complete === false;
      return '<div class="frs-card is-ready"><div class="frs-top"><div><h3>' + (part ? "Your result is ready" : "Your full result is ready") + '</h3><p class="sub">' + (part ? "<b>" + esc(d.published) + " of " + esc(d.total) + "</b> " + (d.package ? "courses of your " + esc(d.package) : "courses") + " completed." : d.total === 1 ? "Your course is published." : "All " + esc(d.total) + " of your courses are published.") + '</p></div><span class="pill ' + tone(d, d.grade) + '">' + esc(d.grade) + "</span></div>" +
        '<p class="frs-avg"><b>' + esc(num(d.average)) + "%</b> average" + (part ? " so far" : "") + "</p>" +
        '<ul class="frs-list">' + d.courses.map(function (c) { return "<li><span>" + esc(c.name) + (c.category ? " (" + esc(c.category) + ")" : "") + "</span><b>" + (c.absent ? "Absent" : esc(num(c.total)) + "%") + "</b></li>"; }).join("") + "</ul>" +
        '<button class="btn" type="button" data-frs-open>View and print ' + (part ? "result" : "full result") + "</button>" +
        (part ? '<h4 class="frs-rest">What is left</h4>' + checklist(d) : "") + "</div>";
    }
    if (d.enrolled === false) return '<div class="frs-card is-held"><h3>Your result is not ready yet</h3><p class="sub">Your exams are recorded. Your result opens after you are admitted and enrolled on ' + (d.total === 1 ? "the course" : "the courses") + ", and your tutors complete your marks.</p></div>";
    return '<div class="frs-card is-held"><h3>Your result is not ready yet</h3><p class="sub">Each course opens here as soon as its attendance, CA and exam are complete and published.</p>' + checklist(d) + "</div>";
  }
  async function mount(host, sb) {
    if (!host || !sb) return;
    var r = await sb.rpc("my_full_result"), d = r.data;
    if (r.error) { host.innerHTML = '<div class="notice e">Your full result could not be loaded. Refresh the page to try again.</div>'; return; }
    if (!d || !d.state || d.state === "none") { host.innerHTML = ""; return; }
    if (d.institution) window.AHExamSlip.withLogo(sb, d.institution);
    // The passport photograph is private: only its owner gets a short-lived link to it.
    if (d.state === "ready" && d.student && d.student.passport_path) sb.storage.from("passports").createSignedUrl(d.student.passport_path, 3600).then(function (p) { if (p.data && p.data.signedUrl) d.student.photo_url = p.data.signedUrl; }).catch(function () {});
    host.innerHTML = summary(d);
    var b = host.querySelector("[data-frs-open]"); if (b) b.onclick = function () { open(d); };
  }
  window.AHFullResult = { mount: mount, html: html, summary: summary, checklist: checklist };
})();
