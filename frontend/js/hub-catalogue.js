/* =============================================================================
   js/hub-catalogue.js  -  the Student Hub admissions catalogue (#register), V19.3.
   Published courses grouped by category (Beginner, Intermediate, Professional, then the
   Full Package). The first level is open; opening another closes it, so the page stays short. Each course
   opens to show Apply now, Check payment status and the full course details that staff
   publish from their dashboards (overview, expectations, how to apply, teaching and
   learning modes, curriculum, assignments, exam requirements, fees and progression).
   Apply now opens js/apply-window.js.
   ============================================================================= */
(function () {
  "use strict";
  var host = document.getElementById("hubCatalogue");
  var C = window.APPLY_CONFIG || {};
  var RANK = ["beginner", "intermediate", "advanced", "professional"];
  var rk = function (c) { var i = RANK.indexOf(String(c).toLowerCase()); return i < 0 ? 99 : i; };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var naira = function (n) { return "₦" + Number(n || 0).toLocaleString("en-NG"); };
  var norm = function (s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, ""); };
  var SECTIONS = [
    ["overview", "About this course"], ["duration", "Duration and schedule"], ["expectations", "What learners can expect"],
    ["requirements", "Who should apply and what you need"], ["teaching_mode", "Teaching mode"], ["learning_mode", "Learning modes"],
    ["curriculum", "Curriculum"], ["assignments", "Assignments and projects"], ["exam_requirements", "Exams and requirements to pass"],
    ["certificate", "Certificate"]
  ];
  var DEFAULT_STEPS = [
    "Choose your course and category below, then select Apply now.",
    "Fill in your details, upload a clear passport photograph and create your password.",
    "Check the summary, then select Make payment to pay online or by bank transfer.",
    "Select Verify payment. Once your payment is verified, your application is submitted and your application profile opens.",
    "Follow your admission decision, receipts and letters in your application profile; once admitted, your Student Portal opens."
  ];
  var D = { courses: [], pkgs: [], page: null };

  // Plain text (as typed by staff) to safe HTML: paragraphs, and lists for lines that start with -, •, * or 1.
  function text(t) {
    var out = [], list = null, ordered = false;
    String(t || "").split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim(), m = line.match(/^(?:[-•*]|(\d+)[.)])\s+(.*)$/);
      if (m) { var ol = !!m[1]; if (!list || ordered !== ol) { if (list) out.push(list + (ordered ? "</ol>" : "</ul>")); list = ol ? "<ol>" : "<ul>"; ordered = ol; } list += "<li>" + esc(m[2]) + "</li>"; return; }
      if (list) { out.push(list + (ordered ? "</ol>" : "</ul>")); list = null; }
      if (line) out.push("<p>" + esc(line) + "</p>");
    });
    if (list) out.push(list + (ordered ? "</ol>" : "</ul>"));
    return out.join("");
  }
  function docUrl(path) { return path && C.SUPABASE_URL ? C.SUPABASE_URL + "/storage/v1/object/public/course-documents/" + path.split("/").map(encodeURIComponent).join("/") : ""; }

  function progression(c) {
    var same = D.courses.filter(function (x) { return norm(x.name) === norm(c.name); }).sort(function (a, b) { return rk(a.category) - rk(b.category); });
    var i = same.indexOf(c), next = same[i + 1], prev = same[i - 1];
    var parts = [];
    if (prev) parts.push("This level builds on <b>" + esc(prev.name) + " · " + esc(prev.category) + "</b>.");
    if (next) parts.push("When you complete this level, receive your published results and your statement, you can apply for <b>" + esc(next.name) + " · " + esc(next.category) + "</b> (" + naira(next.fee_ngn) + ") in a following intake.");
    else if (same.length > 1) parts.push("This is the highest level offered for " + esc(c.name) + ".");
    return parts.join(" ");
  }
  function detailsHtml(c, isPkg) {
    var d = c.details || {}, html = "";
    SECTIONS.forEach(function (s) { if (d[s[0]]) html += '<section class="hc-sec"><h4>' + s[1] + "</h4>" + text(d[s[0]]) + "</section>"; });
    var fees = '<p><b>' + naira(c.fee_ngn) + "</b> " + (isPkg ? "for the Full Package" : "for this course") + ". The amount is confirmed in your summary before you pay.</p>" + (d.fees ? text(d.fees) : "");
    html += '<section class="hc-sec"><h4>Fees</h4>' + fees + "</section>";
    html += '<section class="hc-sec"><h4>How to apply</h4>' + (d.how_to_apply ? text(d.how_to_apply) : "") + (d.steps ? text(d.steps) : "<ol>" + DEFAULT_STEPS.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ol>") + "</section>";
    var prog = isPkg ? "" : progression(c);
    if (prog || d.progression) html += '<section class="hc-sec"><h4>Moving to the next level</h4>' + (prog ? "<p>" + prog + "</p>" : "") + (d.progression ? text(d.progression) : "") + "</section>";
    if (c.details_document_path) html += '<p class="hc-doc"><a href="' + esc(docUrl(c.details_document_path)) + '" target="_blank" rel="noopener" download>Download the course document' + (c.details_document_name ? " (" + esc(c.details_document_name) + ")" : "") + "</a></p>";
    if (!Object.keys(d).length) html = '<p class="hc-soon">Full course details will be published here soon. For questions, contact the admissions office on WhatsApp.</p>' + html;
    if (c.details_updated_at) html += '<p class="hc-upd">Last updated ' + esc(new Date(c.details_updated_at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })) + "</p>";
    return html;
  }
  function actions(code, isPkg) {
    return '<div class="hc-actions"><button type="button" class="btn btn-primary" data-hc-apply="' + esc(code) + '"' + (isPkg ? ' data-hc-pkg="1"' : "") + ">Apply now</button>" +
      '<button type="button" class="btn" data-hc-status>Check payment status</button></div>';
  }
  function courseItem(c) {
    var d = c.details || {}, sub = [d.duration, d.learning_mode && d.learning_mode.split(/\r?\n/)[0]].filter(Boolean).map(function (x) { return String(x).replace(/^[-•*]\s*/, ""); }).join(" · ");
    return '<details class="hc-course" id="course-' + esc(c.code) + '" data-name="' + esc(norm(c.name + c.category + c.code)) + '"><summary><span class="hc-name"><b>' + esc(c.name) + "</b>" + (sub ? "<small>" + esc(sub.slice(0, 90)) + "</small>" : "") + '</span><span class="hc-fee">' + naira(c.fee_ngn) + '</span><span class="hc-chev" aria-hidden="true"></span></summary>' +
      '<div class="hc-body">' + actions(c.code) + detailsHtml(c) + actions(c.code) + "</div></details>";
  }
  function render() {
    var cats = []; D.courses.forEach(function (c) { if (cats.indexOf(c.category) < 0) cats.push(c.category); });
    cats.sort(function (a, b) { return rk(a) - rk(b) || a.localeCompare(b); });
    var groups = cats.map(function (cat, gi) {
      var list = D.courses.filter(function (c) { return c.category === cat; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
      var fees = list.map(function (c) { return Number(c.fee_ngn || 0); }), lo = Math.min.apply(null, fees), hi = Math.max.apply(null, fees);
      return '<details class="hc-group"' + (gi ? "" : " open") + ' data-group="' + esc(cat) + '"><summary><span><b>' + esc(cat) + "</b><small>" + list.length + " course" + (list.length === 1 ? "" : "s") + " · " + (lo === hi ? naira(lo) : naira(lo) + " – " + naira(hi)) + '</small></span><span class="hc-chev" aria-hidden="true"></span></summary><div class="hc-list">' + list.map(courseItem).join("") + "</div></details>";
    });
    var p = D.pkgs[0];
    if (p) {
      var inc = D.courses.filter(function (c) { return c.in_full_package; }), byCat = {};
      inc.forEach(function (c) { (byCat[c.category] = byCat[c.category] || []).push(c.name); });
      var incHtml = Object.keys(byCat).sort(function (a, b) { return rk(a) - rk(b); }).map(function (cat) { return "<li><b>" + esc(cat) + ":</b> choose one of " + byCat[cat].map(esc).join(", ") + "</li>"; }).join("");
      groups.push('<details class="hc-group hc-pkg" data-group="Full Package"><summary><span><b>Full Package</b><small>One course in every category · ' + naira(p.fee_ngn) + '</small></span><span class="hc-chev" aria-hidden="true"></span></summary><div class="hc-list">' +
        '<details class="hc-course" id="course-' + esc(p.code) + '" data-name="' + esc(norm("fullpackage" + p.name)) + '"><summary><span class="hc-name"><b>' + esc(p.name) + '</b><small>Best value: Beginner to Professional in one plan</small></span><span class="hc-fee">' + naira(p.fee_ngn) + '</span><span class="hc-chev" aria-hidden="true"></span></summary>' +
        '<div class="hc-body">' + actions(p.code, true) + (incHtml ? '<section class="hc-sec"><h4>What is included</h4><ul>' + incHtml + "</ul></section>" : "") + detailsHtml(p, true) + actions(p.code, true) + "</div></details></div></details>");
    }
    host.innerHTML = '<div class="hc-tools"><label class="hc-find"><span class="sr-only">Find a course</span><input type="search" id="hcFind" placeholder="Find a course, e.g. AutoCAD" autocomplete="off"></label></div>' +
      '<p class="hc-empty" id="hcNone" hidden>No course matches your search.</p>' + groups.join("") +
      '<p class="hc-foot">Not sure where to start? Read the <a href="/how-to-apply">step-by-step guide on how to apply</a>.</p>';
    wire();
    deepLink();
  }
  // One level at a time. Closing a level above the one selected would move the page, so the selected heading is kept in place.
  function openOnly(group, head) {
    var top = head && head.getBoundingClientRect().top;
    host.querySelectorAll("details.hc-group[open]").forEach(function (d) { if (d !== group) d.open = false; });
    if (head) { var moved = head.getBoundingClientRect().top - top; if (moved) window.scrollBy({ top: moved, behavior: "instant" }); }
  }
  function wire() {
    host.addEventListener("click", function (e) {
      var a = e.target.closest("[data-hc-apply]"), st = e.target.closest("[data-hc-status]"), head = e.target.closest(".hc-group > summary");
      if (a) { e.preventDefault(); openWindow({ code: a.dataset.hcApply, mode: a.dataset.hcPkg ? "package" : "course" }); }
      if (st) { e.preventDefault(); openWindow({ mode: "status" }); }
      if (head && !head.parentNode.open) openOnly(head.parentNode, head);
    });
    var find = host.querySelector("#hcFind");
    find.addEventListener("input", function () {
      var q = norm(find.value), any = false;
      host.querySelectorAll(".hc-group").forEach(function (g) {
        var hits = 0; g.querySelectorAll(".hc-course").forEach(function (c) { var ok = !q || c.dataset.name.indexOf(q) >= 0; c.hidden = !ok; if (ok) hits++; });
        g.hidden = !hits; if (q && hits) g.open = true; if (hits) any = true;
      });
      if (!q) openOnly(host.querySelector(".hc-group")), host.querySelector(".hc-group").open = true;
      host.querySelector("#hcNone").hidden = any;
    });
  }
  function openWindow(opts) {
    if (window.AHApplyWindow) window.AHApplyWindow.open(opts);
    else location.href = "/apply?mode=up";
  }
  // Every "Apply now" button points to #apply: the application opens and asks for the category and course.
  function fromHash() {
    var q = new URLSearchParams(location.search), want = q.get("course");
    if (location.hash !== "#apply" && !q.has("apply")) return;
    history.replaceState(null, "", location.pathname + (q.has("apply") ? "" : location.search));   // so closing and refreshing does not open it again
    openWindow({ mode: want ? "course" : "choose", code: want || "", category: q.get("category") || "", intake: q.get("intake") || "" });
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest('a[href="#apply"]');
    if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey) { e.preventDefault(); openWindow({ mode: "choose" }); }
  });
  window.addEventListener("hashchange", fromHash);
  if (document.readyState === "complete") fromHash(); else window.addEventListener("load", fromHash);
  // student-hub.html?course=CODE#register opens that course.
  function deepLink() {
    var q = new URLSearchParams(location.search), code = q.get("course");
    if (!code) return;
    var el = document.getElementById("course-" + code) || Array.prototype.filter.call(host.querySelectorAll(".hc-course"), function (d) { return d.dataset.name.indexOf(norm(code)) === 0; })[0];
    if (el) { var g = el.closest(".hc-group"); openOnly(g); g.open = true; el.open = true; el.scrollIntoView({ block: "start" }); }
  }
  function rest(path) {
    return fetch(C.SUPABASE_URL + "/rest/v1/" + path, { headers: { apikey: C.SUPABASE_ANON_KEY }, cache: "no-cache" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  function load() {
    if (!host) return;
    if (!C.SUPABASE_URL || !C.SUPABASE_ANON_KEY) { host.innerHTML = '<p class="hc-empty">The course catalogue is not available right now. Please contact the admissions office.</p>'; return; }
    Promise.all([
      rest("courses?select=code,name,category,fee_ngn,in_full_package,details,details_document_path,details_document_name,details_updated_at&is_active=eq.true&workflow_status=eq.published&order=name.asc"),
      rest("packages?select=code,name,fee_ngn,max_courses,details,details_document_path,details_document_name,details_updated_at&is_active=eq.true").catch(function () { return []; })
    ]).then(function (r) {
      D.courses = r[0] || []; D.pkgs = r[1] || [];
      if (!D.courses.length) { host.innerHTML = '<p class="hc-empty">No courses are open for applications yet. Please check back soon or contact the admissions office.</p>'; return; }
      render();
    }).catch(function () {
      host.innerHTML = '<div class="hc-empty">The course catalogue could not load. <button type="button" class="btn" id="hcRetry">Try again</button></div>';
      host.querySelector("#hcRetry").onclick = function () { host.innerHTML = '<p class="hc-empty">Loading courses…</p>'; load(); };
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", load); else load();
})();
