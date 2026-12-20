/* =============================================================================
   js/course-details-editor.js  -  staff editors for the Student Hub (V19.3).
   1. Course details: choose a course (or the Full Package), upload a course details document
      (.docx, .txt or .md fill the sections automatically by their headings; a PDF is attached
      as a download), check or edit each section, and publish. Saved with course_details_save /
      package_details_save (administrators and staff with Courses write permission).
   2. How to apply page: edit the public guide (public_page_save).
   AHCourseEditor.mount(host, { sb, toast, courses, packages })
   ============================================================================= */
(function () {
  "use strict";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var SECTIONS = [
    ["overview", "About this course", /^(about|overview|introduction|course overview|description|summary)/],
    ["duration", "Duration and schedule", /^(duration|schedule|timetable|course length|length)/],
    ["expectations", "What learners can expect", /^(what (learners|students|you) (can|will) (expect|learn)|learner expectations|expectations|learning outcomes|outcomes|objectives)/],
    ["requirements", "Who should apply / what you need", /^(requirements|entry requirements|who should apply|prerequisites|what you need)/],
    ["teaching_mode", "Teaching mode", /^(teaching mode|teaching method|delivery|mode of teaching|how (it is|we) teach)/],
    ["learning_mode", "Learning modes", /^(learning mode|learning modes|mode of learning|study mode|learning options)/],
    ["curriculum", "Curriculum (one topic per line)", /^(curriculum|syllabus|course content|modules|topics|course outline)/],
    ["assignments", "Assignments and projects", /^(assignments?|projects?|coursework|practicals?)/],
    ["exam_requirements", "Exams and requirements to pass", /^(exams?|examination|exam requirements|assessment|grading|requirements to pass)/],
    ["fees", "Fee notes", /^(fees?|cost|payment|tuition)/],
    ["how_to_apply", "How to apply (course-specific notes)", /^(how to apply|application|admission)/],
    ["steps", "Step-by-step guide (one step per line)", /^(step[- ]by[- ]step|steps|guide)/],
    ["progression", "Moving to the next level", /^(progression|promotion|next level|moving (on|to the next))/],
    ["certificate", "Certificate", /^(certificate|certification|award)/]
  ];

  // ---------- reading documents ----------
  async function unzipEntry(buf, wanted) {
    var v = new DataView(buf), u8 = new Uint8Array(buf), eocd = -1;
    for (var i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) { if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error("That file is not a valid Word document.");
    var n = v.getUint16(eocd + 10, true), p = v.getUint32(eocd + 16, true);
    for (var k = 0; k < n; k++) {
      var method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
      var name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
      if (name === wanted) {
        var start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true), data = u8.subarray(start, start + csize);
        if (method === 0) return new TextDecoder().decode(data);
        if (method !== 8 || !window.DecompressionStream) throw new Error("This browser cannot read Word documents. Paste the text instead, or use Chrome, Edge or Safari.");
        var stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        return await new Response(stream).text();
      }
      p += 46 + nlen + xlen + clen;
    }
    throw new Error("That Word document has no readable text.");
  }
  async function docxLines(file) {
    var xml = await unzipEntry(await file.arrayBuffer(), "word/document.xml");
    var doc = new DOMParser().parseFromString(xml, "application/xml"), W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    var out = [];
    Array.prototype.forEach.call(doc.getElementsByTagNameNS(W, "p"), function (p) {
      var style = p.getElementsByTagNameNS(W, "pStyle")[0], st = style ? style.getAttributeNS(W, "val") || style.getAttribute("w:val") || "" : "";
      var list = p.getElementsByTagNameNS(W, "numPr").length > 0;
      var t = Array.prototype.map.call(p.getElementsByTagNameNS(W, "t"), function (x) { return x.textContent; }).join("").trim();
      if (!t) return;
      out.push({ text: t, heading: /heading|title/i.test(st), list: list });
    });
    return out;
  }
  function plainLines(txt) {
    return String(txt).split(/\r?\n/).map(function (l) {
      var h = l.match(/^#{1,4}\s+(.*)$/);
      return h ? { text: h[1].trim(), heading: true } : { text: l.trim(), heading: false };
    }).filter(function (x) { return x.text; });
  }
  function sectionFor(text) {
    var t = String(text).toLowerCase().replace(/[:.\-–—]+$/, "").trim();
    for (var i = 0; i < SECTIONS.length; i++) if (SECTIONS[i][2].test(t)) return SECTIONS[i][0];
    return null;
  }
  // Split lines into sections by recognised headings (Word headings, Markdown headings or short "Heading:" lines).
  function toSections(lines) {
    var out = {}, cur = "overview", seen = false;
    lines.forEach(function (l) {
      var short = l.text.length <= 60 && !/[.!?]$/.test(l.text), key = (l.heading || short) ? sectionFor(l.text) : null;
      var inline = !key && l.text.match(/^([A-Za-z][A-Za-z \/-]{2,40}):\s+(.+)$/);
      if (inline && sectionFor(inline[1])) { var k2 = sectionFor(inline[1]); out[k2] = (out[k2] ? out[k2] + "\n" : "") + inline[2]; seen = true; return; }
      if (key) { cur = key; seen = true; return; }
      out[cur] = (out[cur] ? out[cur] + "\n" : "") + (l.list && !/^[-•*]/.test(l.text) ? "- " : "") + l.text;
    });
    return { sections: out, recognised: seen };
  }

  // ---------- UI ----------
  function mount(host, o) {
    if (!host || !o || !o.sb) return;
    var sb = o.sb, toast = o.toast || function (m) { alert(m); }, courses = (o.courses || []).slice(), pkgs = o.packages || [];
    courses.sort(function (a, b) { return String(a.name).localeCompare(b.name) || String(a.category).localeCompare(b.category); });
    host.innerHTML = '<div class="panel cde"><h3>Course details on the Student Hub</h3>' +
      '<p class="sub">Choose a course, upload its course details document or type the details, then publish. Applicants read these details before they apply. Word (.docx), text (.txt) and Markdown (.md) documents fill the sections automatically from headings such as <i>Overview</i>, <i>Curriculum</i>, <i>Assignments</i> or <i>Exams</i>; a PDF is attached as a download.</p>' +
      '<div class="grid"><label>Course<select class="in" id="cdeCourse"><option value="">Choose a course…</option>' +
      courses.map(function (c) { return '<option value="c:' + esc(c.code) + '">' + esc(c.name) + " · " + esc(c.category) + " (" + esc(c.code) + ")" + (c.workflow_status && c.workflow_status !== "published" ? " — " + esc(c.workflow_status) : "") + "</option>"; }).join("") +
      pkgs.map(function (p) { return '<option value="p:' + esc(p.code) + '">' + esc(p.name) + " (Full Package)</option>"; }).join("") + "</select></label>" +
      '<label>Course details document<input class="in" type="file" id="cdeFile" accept=".docx,.txt,.md,.pdf,application/pdf,text/plain,text/markdown,application/vnd.openxmlformats-officedocument.wordprocessingml.document" disabled></label></div>' +
      '<p class="sub" id="cdeState" role="status"></p><div id="cdeForm"></div></div>' +
      '<div class="panel cde" id="htaEditor"><h3>How to apply page</h3><p class="sub">The public guide at <a href="how-to-apply.html" target="_blank" rel="noopener">How to apply</a>. It always lists every published course and category automatically.</p><div id="htaForm"><p class="sub">Loading…</p></div></div>';
    var sel = host.querySelector("#cdeCourse"), file = host.querySelector("#cdeFile"), state = host.querySelector("#cdeState"), form = host.querySelector("#cdeForm");
    var current = null, pendingDoc = null;
    function item() { var v = sel.value; if (!v) return null; var code = v.slice(2); return v[0] === "p" ? { pkg: true, row: pkgs.filter(function (p) { return p.code === code; })[0] } : { pkg: false, row: courses.filter(function (c) { return c.code === code; })[0] }; }
    function draw(details) {
      var it = current, d = details || {}, same = it.pkg ? [] : courses.filter(function (c) { return c.name === it.row.name && c.code !== it.row.code; });
      form.innerHTML = '<div class="cde-grid">' + SECTIONS.map(function (s) {
        return '<label class="cde-f">' + esc(s[1]) + '<textarea class="in" rows="' + (/curriculum|steps|expectations|overview/.test(s[0]) ? 5 : 3) + '" data-cde="' + s[0] + '" maxlength="6000">' + esc(d[s[0]] || "") + "</textarea></label>";
      }).join("") + "</div>" +
        '<p class="sub">Write one point per line; lines starting with "-" show as a list. The fee itself and the step-by-step application guide are shown automatically if you leave them blank.</p>' +
        (it.row.details_document_path ? '<label class="chk"><input type="checkbox" id="cdeKeep" checked> Keep the current document: ' + esc(it.row.details_document_name || "Course document") + "</label>" : "") +
        (same.length ? '<label class="chk"><input type="checkbox" id="cdeAll"> Also use these details for the other levels of ' + esc(it.row.name) + " (" + same.map(function (c) { return esc(c.category); }).join(", ") + ")</label>" : "") +
        '<div class="row"><button class="btn" type="button" id="cdeSave">Publish course details</button><a class="btn g" href="student-hub.html?course=' + encodeURIComponent(it.row.code) + '#register" target="_blank" rel="noopener">Preview on Student Hub</a></div>';
      form.querySelector("#cdeSave").onclick = save;
    }
    sel.onchange = function () {
      pendingDoc = null; file.value = ""; current = item(); file.disabled = !current; state.textContent = "";
      if (!current || !current.row) { form.innerHTML = ""; return; }
      draw(current.row.details);
      if (current.row.details_updated_at) state.textContent = "Last updated " + new Date(current.row.details_updated_at).toLocaleString("en-GB") + (current.row.details_updated_by ? " by " + current.row.details_updated_by : "") + ".";
    };
    file.onchange = async function () {
      var f = file.files && file.files[0]; if (!f || !current) return;
      if (f.size > 10 * 1024 * 1024) { file.value = ""; return toast("Choose a document under 10 MB.", 1); }
      var ext = (f.name.split(".").pop() || "").toLowerCase();
      pendingDoc = f;
      if (ext === "pdf") { state.textContent = "PDF attached: applicants can download it. Type or paste the sections below so they also show on the page."; return; }
      try {
        state.textContent = "Reading the document…";
        var lines = ext === "docx" ? await docxLines(f) : plainLines(await f.text());
        var r = toSections(lines), count = Object.keys(r.sections).length;
        var merged = {}; form.querySelectorAll("[data-cde]").forEach(function (t) { merged[t.dataset.cde] = t.value; });
        Object.keys(r.sections).forEach(function (k) { merged[k] = r.sections[k].slice(0, 6000); });
        draw(merged);
        state.textContent = r.recognised ? count + " section" + (count === 1 ? "" : "s") + " filled from " + f.name + ". Check them, then select Publish course details." : "No section headings were recognised, so the text was placed under About this course. Move parts into the right sections, then publish.";
      } catch (e) { pendingDoc = null; file.value = ""; state.textContent = ""; toast(e.message || "That document could not be read.", 1); }
    };
    async function save(e) {
      var b = e.currentTarget, d = {};
      form.querySelectorAll("[data-cde]").forEach(function (t) { if (t.value.trim()) d[t.dataset.cde] = t.value.trim(); });
      b.disabled = true; b.textContent = "Publishing…";
      try {
        var path = null, name = null;
        if (pendingDoc) {
          var ext = (pendingDoc.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "");
          path = "course-docs/" + current.row.code.replace(/[^A-Za-z0-9_-]/g, "") + "/" + Date.now() + "." + ext;
          var type = { pdf: "application/pdf", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", txt: "text/plain", md: "text/markdown" }[ext] || pendingDoc.type;
          var up = await sb.storage.from("course-documents").upload(path, pendingDoc, { contentType: type, upsert: false });
          if (up.error) throw new Error("The document could not be uploaded: " + up.error.message);
          name = pendingDoc.name.slice(0, 160);
        }
        var keepBox = form.querySelector("#cdeKeep"), keep = keepBox ? keepBox.checked : true, all = form.querySelector("#cdeAll");
        var r;
        if (current.pkg) r = await sb.rpc("package_details_save", { p_code: current.row.code, p_details: d, p_document_path: path, p_document_name: name, p_keep_document: keep });
        else {
          var codes = [current.row.code];
          if (all && all.checked) courses.forEach(function (c) { if (c.name === current.row.name && codes.indexOf(c.code) < 0) codes.push(c.code); });
          r = await sb.rpc("course_details_save", { p_codes: codes, p_details: d, p_document_path: path, p_document_name: name, p_keep_document: keep });
          if (!r.error) courses.forEach(function (c) { if (codes.indexOf(c.code) >= 0) { c.details = d; if (path) { c.details_document_path = path; c.details_document_name = name; } else if (!keep) c.details_document_path = null; c.details_updated_at = new Date().toISOString(); } });
        }
        if (r.error) throw new Error(r.error.message);
        if (current.pkg) { current.row.details = d; current.row.details_updated_at = new Date().toISOString(); }
        pendingDoc = null; file.value = "";
        toast("Course details published on the Student Hub.");
        state.textContent = "Published " + new Date().toLocaleString("en-GB") + ".";
      } catch (err) { toast(err.message || "Could not save the course details.", 1); }
      b.disabled = false; b.textContent = "Publish course details";
    }
    mountHowTo(host.querySelector("#htaForm"), sb, toast);
  }

  async function mountHowTo(box, sb, toast) {
    var DEF = window.AHHowToApplyDefaults || { steps: [] };
    var r = await sb.from("public_pages").select("content,updated_at,updated_by").eq("slug", "how-to-apply").maybeSingle();
    var c = Object.assign({}, DEF, (r.data && r.data.content) || {});
    if (!Array.isArray(c.steps) || !c.steps.length) c.steps = DEF.steps || [];
    var steps = c.steps.map(function (s) { return { title: s.title, body: s.body }; });
    function stepHtml(s, i) {
      return '<div class="cde-step" data-i="' + i + '"><b>Step ' + (i + 1) + '</b><input class="in" data-st="title" maxlength="120" value="' + esc(s.title) + '" placeholder="Step title"><textarea class="in" rows="2" data-st="body" maxlength="2000" placeholder="What the applicant does">' + esc(s.body) + '</textarea><div class="row"><button class="btn s g" type="button" data-mv="-1"' + (i ? "" : " disabled") + '>Move up</button><button class="btn s g" type="button" data-mv="1"' + (i < steps.length - 1 ? "" : " disabled") + '>Move down</button><button class="btn s r" type="button" data-del>Remove</button></div></div>';
    }
    function read() { box.querySelectorAll(".cde-step").forEach(function (el, i) { steps[i] = { title: el.querySelector('[data-st="title"]').value, body: el.querySelector('[data-st="body"]').value }; }); }
    function draw() {
      box.innerHTML = '<label class="cde-f">Page title<input class="in" id="htaT" maxlength="120" value="' + esc(c.title) + '"></label>' +
        '<label class="cde-f">Introduction<textarea class="in" id="htaI" rows="3" maxlength="2000">' + esc(c.intro) + "</textarea></label>" +
        '<h4>Steps</h4><div class="cde-steps">' + steps.map(stepHtml).join("") + '</div><button class="btn s g" type="button" id="htaAdd"' + (steps.length >= 15 ? " disabled" : "") + ">Add a step</button>" +
        '<div class="cde-grid">' + [["requirements", "What you need"], ["payment", "Fees and payment"], ["progression", "Moving to the next level"], ["help", "Need help?"]].map(function (x) { return '<label class="cde-f">' + x[1] + '<textarea class="in" rows="3" data-hta="' + x[0] + '" maxlength="4000">' + esc(c[x[0]] || "") + "</textarea></label>"; }).join("") + "</div>" +
        '<div class="row"><button class="btn" type="button" id="htaSave">Publish How to apply page</button><button class="btn g" type="button" id="htaReset">Restore default wording</button></div>' +
        (r.data && r.data.updated_at ? '<p class="sub">Last published ' + esc(new Date(r.data.updated_at).toLocaleString("en-GB")) + (r.data.updated_by ? " by " + esc(r.data.updated_by) : "") + ".</p>" : '<p class="sub">Showing the default wording. Publish to save your own.</p>');
      box.querySelectorAll(".cde-step").forEach(function (el) {
        var i = Number(el.dataset.i);
        el.querySelectorAll("[data-mv]").forEach(function (b) { b.onclick = function () { read(); var j = i + Number(b.dataset.mv), t = steps[i]; steps[i] = steps[j]; steps[j] = t; keep(); draw(); }; });
        el.querySelector("[data-del]").onclick = function () { read(); steps.splice(i, 1); keep(); draw(); };
      });
      box.querySelector("#htaAdd").onclick = function () { read(); steps.push({ title: "", body: "" }); keep(); draw(); };
      box.querySelector("#htaReset").onclick = function () { c = Object.assign({}, DEF); steps = (DEF.steps || []).map(function (s) { return { title: s.title, body: s.body }; }); draw(); toast("Default wording restored. Publish to make it live."); };
      box.querySelector("#htaSave").onclick = async function (e) {
        var b = e.currentTarget; read(); keep();
        var content = { title: c.title, intro: c.intro, steps: steps.filter(function (s) { return s.title.trim(); }), requirements: c.requirements, payment: c.payment, progression: c.progression, help: c.help };
        if (!content.steps.length) return toast("Add at least one step.", 1);
        b.disabled = true; b.textContent = "Publishing…";
        var s = await sb.rpc("public_page_save", { p_slug: "how-to-apply", p_content: content });
        b.disabled = false; b.textContent = "Publish How to apply page";
        if (s.error) return toast(s.error.message, 1);
        toast("How to apply page published.");
      };
    }
    function keep() { var t = box.querySelector("#htaT"); if (!t) return; c.title = t.value; c.intro = box.querySelector("#htaI").value; box.querySelectorAll("[data-hta]").forEach(function (x) { c[x.dataset.hta] = x.value; }); }
    draw();
  }
  window.AHCourseEditor = { mount: mount, toSections: toSections, plainLines: plainLines };
})();
