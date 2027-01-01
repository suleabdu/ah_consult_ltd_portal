/* =============================================================================
   js/exam-slip.js  -  printable Exam Portal result slips, shown only inside the
   signed-in Student Portal and application profile (V19.3).
   AHExamSlip.open(exam, set)  - exam: one entry of my_exam_results().sets[i].exams,
                                 set: { name, candidate_ref, institution }.
   ============================================================================= */
(function () {
  "use strict";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var when = function (x) { return x ? new Date(x).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : ""; };
  var KIND = { single: "Multiple choice", multiple: "Multiple answer", true_false: "True / False", short: "Short answer", essay: "Essay" };
  // The letterhead name, in the lettering of the logo.
  function letterhead(inst) {
    var w = (String(inst && inst.letterhead_name || "").trim() || "AH Student Hub").split(/\s+/), last = w.pop();
    return '<h2 class="hub-word">' + (w.length ? "<span>" + esc(w.join(" ")) + "</span> " : "") + "<b>" + esc(last) + "</b></h2>";
  }
  // The logo an administrator published, or nothing: the slip then shows the Student Hub symbol.
  // The same for a watermark picture of its own; without one the logo is used.
  async function withLogo(sb, inst) {
    await Promise.all([["logo_path", "logo_url"], ["watermark_path", "watermark_url"]].map(async function (k) {
      if (inst && inst[k[0]] && !inst[k[1]]) try { var r = await sb.storage.from("institution-document-logos").createSignedUrl(inst[k[0]], 43200); if (r.data && r.data.signedUrl) inst[k[1]] = r.data.signedUrl; } catch (e) { /* the symbol is used */ }
    }));
    return inst;
  }
  function logo(inst) { return inst.logo_url ? '<img src="' + esc(inst.logo_url) + '" alt="" class="ex-slip-logo">' : '<img src="/assets/brand/mark.svg?v=2" alt="" width="62" height="62" class="ex-slip-logo">'; }
  // The look saved in Settings > Documents: design, colour, letterhead position and faint logo. "Clean" never has the faint logo, as on the PDFs.
  function look(inst) {
    var design = inst.stationery_style || "ah_consult_diagonal", mark = inst.show_watermark !== false && design !== "native";
    return " design-" + esc(design) + " accent-" + esc(inst.accent_color || "brand_orange") + (inst.header_alignment === "center" ? " is-centered" : "") + (/^(left|center|right)$/.test(inst.contact_align) ? " ct-" + inst.contact_align : "") + (mark ? " has-watermark" : "") + '" style="--ct:' + Math.min(10, Math.max(6, Number(inst.contact_size) || 7)) + "pt" +
      (mark ? ";--wm-size:" + Math.min(100, Math.max(10, Number(inst.watermark_size) || 30)) + "%;--wm-ink:" + Math.min(25, Math.max(1, Number(inst.watermark_opacity) || 5)) / 100 : "") + (mark && (inst.watermark_url || inst.logo_url) ? ';--wm:url(&quot;' + esc(String(inst.watermark_url || inst.logo_url).replace(/["()\\\s]/g, "")) + '&quot;)' : "") + '"';
  }
  // The top of every slip and result: logo, name, company number, slogan, address, every phone number and email.
  // As chosen in Settings > Documents.
  function head(inst) {
    var off = inst.contact_hidden || [], v = function (k) { return off.indexOf(k) < 0 ? String(inst[k] || "").trim() : ""; };
    var reach = [v("phone"), v("email"), v("website").replace(/^https?:\/\//i, "").replace(/\/$/, "")].filter(Boolean);
    var lines = [v("postal_address")].concat(inst.contact_layout === "separate" ? reach : [reach.join(" · ")]).filter(Boolean);
    var side = inst.contact_align, apart = /^(left|center|right)$/.test(side) && side !== (inst.header_alignment === "center" ? "center" : "left");
    var place = v("registration_no") && /^top_(left|center|right)$/.exec(inst.registration_align || ""), number = v("registration_no") ? '<p class="ex-slip-reg' + (place ? " is-top is-" + place[1] : "") + '">' + esc(v("registration_no")) + "</p>" : "", reg = place ? "" : number, tag = v("organisation_tagline") ? '<p class="ex-slip-tag">' + esc(v("organisation_tagline")) + "</p>" : "";
    return '<i class="slip-band" aria-hidden="true"></i><header class="ex-slip-head' + (place ? ' has-top">' + number : '">') + logo(inst) + "<div>" + letterhead(inst) + (apart ? tag + reg : reg + tag) +
      (lines.length ? '<p class="ex-slip-contact">' + lines.map(esc).join("<br>") + "</p>" : "") + "</div></header>";
  }
  // The name of the document, its session (from the academic calendar) and the training programme (Settings > Documents).
  function title(name, session, inst) {
    var under = [session, inst && inst.programme_name].filter(Boolean);
    return '<div class="ex-slip-titles"><h1 class="ex-slip-title">' + esc(name) + "</h1>" + under.map(function (x, n) { return '<p class="' + (n === under.length - 1 && inst && inst.programme_name ? "ex-slip-programme" : "ex-slip-session") + '">' + esc(x) + "</p>"; }).join("") + "</div>";
  }
  // A code that opens the public check of this document. The small library is fetched the first time a code is needed.
  var asked = null;
  function qrLibrary() {
    if (window.qrcode) return Promise.resolve();
    asked = asked || new Promise(function (ok, no) { var s = document.createElement("script"); s.src = "/vendor/qrcode.min.js"; s.onload = ok; s.onerror = function () { asked = null; no(new Error("QR code unavailable")); }; document.head.appendChild(s); });
    return asked;
  }
  async function qr(host, text) {
    if (!host) return;
    try {
      await qrLibrary(); var c = window.qrcode(0, "M"); c.addData(text); c.make();
      var n = c.getModuleCount(), d = ""; for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (c.isDark(y, x)) { var w = 1; while (x + w < n && c.isDark(y, x + w)) w++; d += "M" + (x + 2) + " " + (y + 2) + "h" + w + "v1h-" + w + "z"; x += w; }
      host.innerHTML = '<svg viewBox="0 0 ' + (n + 4) + " " + (n + 4) + '" role="img" aria-label="QR code to check this document" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h' + (n + 4) + "v" + (n + 4) + 'H0z"/><path fill="#151f28" d="' + d + '"/></svg>';
    } catch (e) { host.textContent = ""; }
  }
  function html(x, data) {
    var r = x.result || {}, inst = data.institution || {};
    return '<article class="ex-slip' + look(inst) + ' aria-label="Result slip">' +
      head(inst) +
      title("Examination Result Slip", x.session, inst) +
      '<dl class="ex-slip-grid"><div><dt>Name</dt><dd>' + esc(data.name) + "</dd></div><div><dt>Candidate ID</dt><dd>" + esc(data.candidate_ref) + "</dd></div>" +
      "<div><dt>Examination</dt><dd>" + esc(x.title) + "</dd></div><div><dt>Course</dt><dd>" + esc(x.course_name || x.course_code || "—") + "</dd></div>" +
      "<div><dt>Date sat</dt><dd>" + esc(when(x.submitted_at)) + "</dd></div><div><dt>Slip reference</dt><dd>" + esc(r.slip_ref) + "</dd></div></dl>" +
      (x.absent ? '<p class="ex-slip-feedback">The candidate was absent from this examination.</p>' : "") +
      '<table class="ex-slip-table"><thead><tr><th>Section</th><th>Questions</th><th>Marks available</th><th>Marks scored</th></tr></thead><tbody>' +
      // A paper or practical exam marked with one total has no sections.
      (!(r.sections || []).length ? "<tr><td>" + (x.exam_mode === "practical" ? "Practical exam" : x.exam_mode === "paper" ? "Paper exam" : "Examination") + "</td><td>—</td><td>" + esc(r.max_score) + "</td><td>" + esc(r.score) + "</td></tr>" : "") +
      (r.sections || []).map(function (s) { return "<tr><td>" + esc(KIND[s.kind] || s.kind) + "</td><td>" + esc(s.questions) + "</td><td>" + esc(s.marks) + "</td><td>" + esc(Math.round(Number(s.score) * 100) / 100) + "</td></tr>"; }).join("") +
      '</tbody><tfoot><tr><th colspan="2">Total</th><th>' + esc(r.max_score) + "</th><th>" + esc(r.score) + "</th></tr></tfoot></table>" +
      '<div class="ex-slip-summary"><div><span>Percentage</span><b>' + esc(r.percent != null ? r.percent + "%" : "—") + "</b></div>" + (r.pass_mark != null ? "<div><span>Pass mark</span><b>" + esc(r.pass_mark) + "</b></div><div><span>Outcome</span><b class=\"" + (r.passed ? "is-pass" : "is-fail") + "\">" + (r.passed ? "PASS" : "BELOW PASS MARK") + "</b></div>" : "") + "</div>" +
      (r.feedback ? '<div class="ex-slip-feedback"><b>Examiner\'s comments</b><p>' + esc(r.feedback) + "</p></div>" : "") +
      '<footer class="ex-slip-foot"><div><span>Marked by</span><b>' + esc(r.marked_by || "Examiner") + '</b></div><p>This result slip was produced by ' + esc(inst.letterhead_name || "AH Student Hub") + '. Check its authenticity with the institution using the slip reference.</p></footer></article>';
  }
  // While a slip is open the paper has no margin of its own, so the design reaches the corners of the page.
  var PAPER = '<link rel="stylesheet" href="/css/slip-paper.css?v=1">';
  function open(x, data) {
    var host = document.createElement("div"); host.className = "slip-host"; host.setAttribute("role", "dialog"); host.setAttribute("aria-modal", "true"); host.setAttribute("aria-label", "Result slip");
    host.innerHTML = '<div class="ex-slip-tools"><button class="btn g s" type="button" data-slip-close>← Back to results</button><button class="btn" type="button" data-slip-print>Print or save as PDF</button></div>' + html(x, data) + PAPER;
    document.body.appendChild(host); document.body.classList.add("slip-open");
    var close = function () { host.remove(); document.body.classList.remove("slip-open"); document.removeEventListener("keydown", key); };
    var key = function (e) { if (e.key === "Escape") close(); };
    host.querySelector("[data-slip-close]").onclick = close;
    host.querySelector("[data-slip-print]").onclick = function () { window.print(); };
    document.addEventListener("keydown", key); host.scrollTop = 0; host.querySelector("[data-slip-close]").focus();
  }
  window.AHExamSlip = { title: title, look: look, PAPER: PAPER, html: html, open: open, head: head, qr: qr, letterhead: letterhead, logo: logo, withLogo: withLogo };
})();
