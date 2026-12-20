/* js/pages/how-to-apply.js - the public How to apply page (V19.3).
   Content: public.public_pages (slug "how-to-apply"), edited by staff with course permission;
   js/how-to-apply-defaults.js fills anything not yet saved. Courses: published courses and the
   Full Package, each linking to its details and Apply now on the Student Hub. */
(function () {
  "use strict";
  var C = window.APPLY_CONFIG || {}, DEF = window.AHHowToApplyDefaults || {};
  var RANK = ["beginner", "intermediate", "advanced", "professional"];
  var rk = function (c) { var i = RANK.indexOf(String(c).toLowerCase()); return i < 0 ? 99 : i; };
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var naira = function (n) { return "₦" + Number(n || 0).toLocaleString("en-NG"); };
  var $ = function (s) { return document.querySelector(s); };
  function text(t) {
    var out = [], list = null;
    String(t || "").split(/\r?\n/).forEach(function (raw) {
      var line = raw.trim(), m = line.match(/^(?:[-•*]|\d+[.)])\s+(.*)$/);
      if (m) { if (!list) list = "<ul>"; list += "<li>" + esc(m[1]) + "</li>"; return; }
      if (list) { out.push(list + "</ul>"); list = null; }
      if (line) out.push("<p>" + esc(line) + "</p>");
    });
    if (list) out.push(list + "</ul>");
    return out.join("");
  }
  function rest(path) {
    if (!C.SUPABASE_URL || !C.SUPABASE_ANON_KEY) return Promise.reject(new Error("not configured"));
    return fetch(C.SUPABASE_URL + "/rest/v1/" + path, { headers: { apikey: C.SUPABASE_ANON_KEY }, cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  function drawContent(saved, updatedAt) {
    var c = {}; Object.keys(DEF).forEach(function (k) { c[k] = DEF[k]; });
    Object.keys(saved || {}).forEach(function (k) { var v = saved[k]; if (Array.isArray(v) ? v.length : v) c[k] = v; });
    $('[data-hta="title"]').textContent = c.title || "How to apply";
    $('[data-hta="intro"]').textContent = c.intro || "";
    $("#htaSteps").innerHTML = (c.steps || []).map(function (s, i) { return '<li><span class="hta-n" aria-hidden="true">' + (i + 1) + '</span><div><h3>' + esc(s.title) + "</h3>" + text(s.body) + "</div></li>"; }).join("");
    var info = [["requirements", "What you need"], ["payment", "Fees and payment"], ["progression", "Moving to the next level"], ["help", "Need help?"]];
    $("#htaInfo").innerHTML = info.filter(function (x) { return c[x[0]]; }).map(function (x) { return '<article class="hta-box"><h3>' + x[1] + "</h3>" + text(c[x[0]]) + "</article>"; }).join("");
    if (updatedAt) { var u = $("#htaUpdated"); u.textContent = "Guide last updated " + new Date(updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) + "."; u.hidden = false; }
  }
  function drawCourses(courses, pkgs) {
    var host = $("#htaCourses");
    if (!courses.length) { host.innerHTML = '<p class="hc-empty">No courses are open for applications yet. Please check back soon.</p>'; return; }
    var cats = []; courses.forEach(function (c) { if (cats.indexOf(c.category) < 0) cats.push(c.category); });
    cats.sort(function (a, b) { return rk(a) - rk(b); });
    var html = cats.map(function (cat) {
      var list = courses.filter(function (c) { return c.category === cat; }).sort(function (a, b) { return a.name.localeCompare(b.name); });
      return '<section class="hta-cat"><h3>' + esc(cat) + "<small>" + list.length + " course" + (list.length === 1 ? "" : "s") + '</small></h3><ul>' +
        list.map(function (c) { return '<li><a href="student-hub.html?course=' + encodeURIComponent(c.code) + '#register"><span>' + esc(c.name) + "</span><b>" + naira(c.fee_ngn) + "</b></a></li>"; }).join("") + "</ul></section>";
    }).join("");
    var p = pkgs[0];
    if (p) html += '<section class="hta-cat hta-pkg"><h3>Full Package<small>One course at every level</small></h3><ul><li><a href="student-hub.html?course=' + encodeURIComponent(p.code) + '#register"><span>' + esc(p.name) + "</span><b>" + naira(p.fee_ngn) + "</b></a></li></ul></section>";
    host.innerHTML = html;
  }
  drawContent(null, null);
  rest("public_pages?select=content,updated_at&slug=eq.how-to-apply").then(function (r) { if (r && r[0]) drawContent(r[0].content, r[0].updated_at); }).catch(function () { /* defaults stay */ });
  Promise.all([
    rest("courses?select=code,name,category,fee_ngn&is_active=eq.true&workflow_status=eq.published&order=name.asc"),
    rest("packages?select=code,name,fee_ngn&is_active=eq.true").catch(function () { return []; })
  ]).then(function (r) { drawCourses(r[0] || [], r[1] || []); })
    .catch(function () { $("#htaCourses").innerHTML = '<p class="hc-empty">The course list could not load. <a href="student-hub.html#register">Open the course catalogue</a>.</p>'; });
})();
