/* =============================================================================
   js/exam-bulk.js  -  Bulk exam setup for the Exam Portal (tutor and admin).

   Staff download templates/AHCT_Bulk_Exam_Setup_Template.xlsx (built by
   scripts/build-bulk-exam-template.mjs), fill the Exams, Questions and Candidates
   sheets (linked by Exam Key) and upload it. Every row is checked in the browser and
   shown in a preview; nothing is saved until staff confirm. Exams are created as
   drafts with their questions; candidates go through the exam-portal function
   (add_candidates), which checks email + student ID against student records and
   creates missing students (migration 081). Optionally, exams that pass every check
   are published (portal_exam_set_status validates them again on the server).

   AHExamBulk.open({ sb, toast, esc, courses, intakes, curIntake, readRows, onDone })
   ============================================================================= */
(function () {
  "use strict";
  var TEMPLATE = "templates/AHCT_Bulk_Exam_Setup_Template.xlsx";
  var LIMITS = { exams: 50, questions: 300, candidates: 500 };
  var EMAIL = /^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$/;

  function rowsFrom(grid) {
    if (!grid || !grid.length) return [];
    var keys = grid[0].map(function (h) { return String(h == null ? "" : h).trim().toLowerCase(); });
    return grid.slice(1).map(function (a, n) {
      var r = { _line: n + 2 };
      keys.forEach(function (k, i) { var v = a[i]; r[k] = v instanceof Date ? v : v == null ? "" : String(v).trim(); });
      return r;
    }).filter(function (r) { return Object.keys(r).some(function (k) { return k !== "_line" && r[k] !== ""; }); });
  }
  function yes(v, dflt) { var s = String(v == null ? "" : v).trim().toLowerCase(); if (!s) return dflt; return ["yes", "y", "true", "1"].indexOf(s) >= 0 ? true : ["no", "n", "false", "0"].indexOf(s) >= 0 ? false : null; }
  // "2027-01-15 09:00", "2027-01-15", "15/01/2027 09:00" or a spreadsheet date cell. Local time.
  function when(v) {
    if (v instanceof Date) return isNaN(v) ? undefined : new Date(v.getTime() + v.getTimezoneOffset() * 60000);
    var s = String(v || "").trim(); if (!s) return null;
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/) || null, d;
    if (m) d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
    else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/))) d = new Date(+m[3], +m[2] - 1, +m[1], +(m[4] || 0), +(m[5] || 0));
    return d && !isNaN(d) ? d : undefined;
  }

  function check(o, sheets) {
    var codes = {}; (o.courses || []).forEach(function (c) { codes[String(c.code).toLowerCase()] = c; });
    var intakeBy = {}; (o.intakes || []).forEach(function (i) { intakeBy[String(i.label).toLowerCase()] = i; });
    var plan = [], byKey = {}, orphans = [];
    sheets.exams.slice(0, LIMITS.exams + 1).forEach(function (r) {
      var key = String(r["exam key"] || "").trim(), p = [];
      var x = { key: key, line: r._line, problems: p, questions: [], qProblems: [], candidates: [], cProblems: [] };
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(key)) p.push("Exam Key is missing or uses characters other than letters, numbers, - and _.");
      else if (byKey[key.toLowerCase()]) p.push("Exam Key " + key + " is used twice.");
      var title = String(r.title || "").replace(/\s+/g, " ").trim();
      if (title.length < 3 || title.length > 200) p.push("Title must be 3 to 200 characters.");
      var code = String(r["course code"] || "").trim(), course = code ? codes[code.toLowerCase()] : null;
      if (code && !course) p.push("Course code " + code + " is not one of your courses.");
      var il = String(r.intake || "").trim(), intake = il ? intakeBy[il.toLowerCase()] : null;
      if (il && !intake) p.push("Intake \"" + il + "\" was not found.");
      var intakeId = intake ? intake.id : o.curIntake;
      if (!intakeId) p.push("No intake: add one in Intakes first or name it in the Intake column.");
      var dur = Number(r["duration (minutes)"]);
      if (!Number.isInteger(dur) || dur < 1 || dur > 600) p.push("Duration must be a whole number of minutes from 1 to 600.");
      var opens = when(r.opens), closes = when(r.closes);
      if (opens === undefined) p.push("Opens is not a valid date and time (use YYYY-MM-DD HH:MM).");
      if (closes === undefined) p.push("Closes is not a valid date and time (use YYYY-MM-DD HH:MM).");
      if (opens && closes && closes <= opens) p.push("Closes must be after Opens.");
      if (closes && closes <= new Date()) p.push("Closes is in the past.");
      var pass = String(r["pass mark"] || "").trim(), passMark = pass === "" ? null : Number(pass);
      if (passMark !== null && !(passMark >= 0)) p.push("Pass Mark must be a number.");
      var rt = String(r.retakes || "").trim(), retakes = rt === "" ? 0 : Number(rt);
      if (!Number.isInteger(retakes) || retakes < 0 || retakes > 5) p.push("Retakes must be 0 to 5.");
      var policy = String(r["result counts"] || "highest").trim().toLowerCase() || "highest";
      if (["highest", "latest"].indexOf(policy) < 0) p.push("Result Counts must be highest or latest.");
      var sup = yes(r.supervision, true), cam = yes(r.camera, true), pub = yes(r["show on public schedule"], true);
      if (sup === null || cam === null || pub === null) p.push("Supervision, Camera and Show On Public Schedule must be yes or no.");
      var wl = String(r["warning limit"] || "").trim(), warnLimit = wl === "" ? 2 : Number(wl);
      if (!Number.isInteger(warnLimit) || warnLimit < 0 || warnLimit > 5) p.push("Warning Limit must be 0 to 5.");
      var allReq = yes(r["all questions required"], false), rmode = String(r["retake mode"] || "fresh").trim().toLowerCase() || "fresh";
      if (allReq === null) p.push("All Questions Required must be yes or no.");
      if (["fresh", "continue"].indexOf(rmode) < 0) p.push("Retake Mode must be fresh or continue.");
      var act = String(r["when limit passed"] || "flag").trim().toLowerCase() || "flag";
      if (["flag", "submit"].indexOf(act) < 0) p.push("When Limit Passed must be flag or submit.");
      x.row = { title: title, course_code: course ? course.code : null, intake_id: intakeId, duration_minutes: dur, opens_at: opens ? opens.toISOString() : null, closes_at: closes ? closes.toISOString() : null,
        pass_mark: passMark, retakes_allowed: retakes, retake_policy: policy, proctoring_enabled: !!sup, require_camera: !!sup && !!cam, max_warnings: warnLimit, warning_action: act,
        public_listing: pub !== false, all_required: !!allReq, retake_mode: rmode, instructions: String(r.instructions || "").trim() || null, requirements: String(r.requirements || "").trim() || null };
      x.courseName = course ? course.name : ""; x.intakeName = intake ? intake.label : ((o.intakes || []).filter(function (i) { return i.id === o.curIntake; })[0] || {}).label || "";
      if (key && !byKey[key.toLowerCase()]) byKey[key.toLowerCase()] = x;
      plan.push(x);
    });
    if (sheets.exams.length > LIMITS.exams) plan.push({ key: "", line: 0, problems: ["Only " + LIMITS.exams + " exams can be set up from one file."], questions: [], qProblems: [], candidates: [], cProblems: [], row: {} });
    var qGroups = {};
    sheets.questions.forEach(function (r) { var k = String(r["exam key"] || "").trim().toLowerCase(); if (!byKey[k]) return orphans.push("Questions row " + r._line + ": Exam Key \"" + (r["exam key"] || "") + "\" is not on the Exams sheet."); (qGroups[k] = qGroups[k] || []).push(r); });
    Object.keys(qGroups).forEach(function (k) {
      var x = byKey[k], rows = qGroups[k];
      if (rows.length > LIMITS.questions) x.problems.push("More than " + LIMITS.questions + " questions.");
      window.AHExamManager.checkQuestionRows(rows).forEach(function (c, i) { var line = rows[i]._line; if (c.problem) x.qProblems.push("Questions row " + line + ": " + c.problem); else x.questions.push(c.row); });
    });
    sheets.candidates.forEach(function (r) {
      var k = String(r["exam key"] || "").trim().toLowerCase(), x = byKey[k];
      if (!x) return orphans.push("Candidates row " + r._line + ": Exam Key \"" + (r["exam key"] || "") + "\" is not on the Exams sheet.");
      var name = String(r["full name"] || "").replace(/\s+/g, " ").trim(), email = String(r.email || "").trim().toLowerCase(), ref = String(r["student id"] || "").trim();
      if (name.length < 2 || !EMAIL.test(email) || ref.length < 2) return x.cProblems.push("Candidates row " + r._line + ": enter a full name, a valid email and the student ID.");
      if (x.candidates.some(function (c) { return c.email === email; })) return x.cProblems.push("Candidates row " + r._line + ": " + email + " is listed twice for this exam.");
      if (x.candidates.length >= LIMITS.candidates) return x.cProblems.push("Candidates row " + r._line + ": more than " + LIMITS.candidates + " candidates.");
      x.candidates.push({ name: name, email: email, ref: ref });
    });
    plan.forEach(function (x) {
      x.ok = !x.problems.length;
      x.complete = x.ok && x.questions.length > 0 && x.candidates.length > 0 && !x.qProblems.length && !x.cProblems.length;
    });
    return { plan: plan, orphans: orphans };
  }

  function open(o) {
    var esc = o.esc, toast = o.toast, m = document.createElement("div");
    m.className = "mdl xb-modal";
    m.innerHTML = '<div class="mbox xb-box" role="dialog" aria-modal="true" aria-labelledby="xbTitle"><div class="xb-head"><h3 id="xbTitle">Bulk exam setup</h3><button class="btn g s" type="button" data-close aria-label="Close">Close</button></div><div data-body></div></div>';
    document.body.appendChild(m);
    var body = m.querySelector("[data-body]"), close = function () { m.remove(); document.removeEventListener("keydown", onKey); };
    var onKey = function (e) { if (e.key === "Escape" && !m.dataset.busy) close(); };
    document.addEventListener("keydown", onKey);
    m.querySelector("[data-close]").onclick = function () { if (!m.dataset.busy) close(); };
    function start() {
      body.innerHTML = '<ol class="xb-steps"><li><b>Download the template.</b> It has three sheets: <b>Exams</b>, <b>Questions</b> and <b>Candidates</b>, linked by an <b>Exam Key</b>, plus instructions.</li>' +
        "<li><b>Fill it in.</b> One exam, question or candidate per row. Use each candidate's email and student ID.</li>" +
        "<li><b>Upload it.</b> Every row is checked and shown to you before anything is saved. Exams are created as drafts.</li></ol>" +
        '<div class="row"><a class="btn g" href="' + TEMPLATE + '" download>Download template (.xlsx)</a><button class="btn" type="button" data-pick>Upload filled template</button><input type="file" accept=".xlsx" data-file hidden></div>';
      var f = body.querySelector("[data-file]"); body.querySelector("[data-pick]").onclick = function () { f.click(); };
      f.onchange = function () { if (f.files[0]) read(f.files[0]); };
    }
    async function read(file) {
      if (!/\.xlsx$/i.test(file.name)) return toast("Upload the .xlsx template (it needs all three sheets).", 1);
      if (file.size > 5 * 1024 * 1024) return toast("The file is larger than 5 MB.", 1);
      body.innerHTML = '<p class="sub">Reading and checking the file…</p>';
      try {
        var get = async function (name) { try { return rowsFrom(await o.readRows(file, name)); } catch (e) { if (/sheet/i.test(e.message || "") && name !== "Exams") return []; throw e; } };
        var sheets = { exams: await get("Exams"), questions: await get("Questions"), candidates: await get("Candidates") };
        if (!sheets.exams.length) throw new Error("The Exams sheet has no exam rows under the heading row.");
        preview(check(o, sheets));
      } catch (e) { toast((e && e.message) || "Could not read that file. Use the template.", 1); start(); }
    }
    function preview(res) {
      var ok = res.plan.filter(function (x) { return x.ok; }), complete = ok.filter(function (x) { return x.complete; });
      var list = function (a) { return a.length ? '<ul class="xb-probs">' + a.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>" : ""; };
      body.innerHTML = '<div class="cards"><div class="card o"><small>Exams ready</small><b>' + ok.length + " / " + res.plan.length + '</b></div><div class="card"><small>Questions</small><b>' + ok.reduce(function (n, x) { return n + x.questions.length; }, 0) + '</b></div><div class="card"><small>Candidates</small><b>' + ok.reduce(function (n, x) { return n + x.candidates.length; }, 0) + '</b></div><div class="card' + (complete.length ? " good" : "") + '"><small>Complete (can publish)</small><b>' + complete.length + "</b></div></div>" +
        '<div class="tw"><table class="rt"><thead><tr><th>Exam</th><th>Course · intake</th><th>Time</th><th>Questions</th><th>Candidates</th><th>Check</th></tr></thead><tbody>' + res.plan.map(function (x) {
          var r = x.row || {};
          return "<tr" + (x.ok ? "" : ' class="xm-flagged"') + '><td data-l="Exam"><b>' + esc(r.title || "(no title)") + "</b><br><small><code>" + esc(x.key) + "</code> · row " + esc(x.line) + '</small></td><td data-l="Course · intake">' + esc(x.courseName || "No course") + "<br><small>" + esc(x.intakeName || "") + '</small></td><td data-l="Time">' + esc(r.duration_minutes || "–") + " min" + (r.opens_at ? "<br><small>" + esc(new Date(r.opens_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })) + "</small>" : "") + "</td>" +
            '<td data-l="Questions">' + x.questions.length + (x.qProblems.length ? ' <span class="pill bad">' + x.qProblems.length + " skipped</span>" : "") + '</td><td data-l="Candidates">' + x.candidates.length + (x.cProblems.length ? ' <span class="pill bad">' + x.cProblems.length + " skipped</span>" : "") + "</td>" +
            '<td data-l="Check">' + (!x.ok ? '<span class="pill bad">Will not be created</span>' : x.complete ? '<span class="pill ok">Ready</span>' : '<span class="pill warn">Draft (incomplete)</span>') + "</td></tr>" +
            (x.problems.length || x.qProblems.length || x.cProblems.length ? '<tr class="xb-detail"><td colspan="6">' + list(x.problems.concat(x.qProblems, x.cProblems)) + "</td></tr>" : "");
        }).join("") + "</tbody></table></div>" +
        (res.orphans.length ? '<div class="notice w"><b>Rows not linked to an exam:</b>' + list(res.orphans) + "</div>" : "") +
        '<label class="xm-check"><input type="checkbox" data-publish' + (complete.length ? "" : " disabled") + "> Publish complete exams straight away (each is checked again before publishing). Others stay as drafts.</label>" +
        '<div class="row"><button class="btn" type="button" data-go' + (ok.length ? "" : " disabled") + ">Create " + ok.length + " exam" + (ok.length === 1 ? "" : "s") + '</button><button class="btn g" type="button" data-back>Choose another file</button></div>';
      body.querySelector("[data-back]").onclick = start;
      body.querySelector("[data-go]").onclick = function () { create(ok, body.querySelector("[data-publish]").checked); };
    }
    async function create(list, publish) {
      m.dataset.busy = "1"; var report = [];
      for (var i = 0; i < list.length; i++) {
        var x = list[i], out = { title: x.row.title, notes: [] };
        body.innerHTML = '<div class="xb-progress" role="status"><div class="ah-spinner" aria-hidden="true"></div><p>Setting up exam ' + (i + 1) + " of " + list.length + ": <b>" + esc(x.row.title) + "</b>…</p></div>";
        var e = await o.sb.from("portal_exams").insert(x.row).select().single();
        if (e.error) { out.error = e.error.message; report.push(out); continue; }
        var id = e.data.id;
        if (x.questions.length) {
          var q = await o.sb.from("portal_exam_questions").insert(x.questions.map(function (r, n) { return Object.assign({ exam_id: id, position: n + 1 }, r); }));
          out.questions = q.error ? 0 : x.questions.length; if (q.error) out.notes.push("Questions were not saved: " + q.error.message);
        } else out.questions = 0;
        out.added = 0; out.created = 0;
        for (var c = 0; c < x.candidates.length; c += 50) {
          var r = await o.sb.functions.invoke("exam-portal", { body: { action: "add_candidates", exam_id: id, candidates: x.candidates.slice(c, c + 50) } });
          var rs = r.data && Array.isArray(r.data.results) ? r.data.results : null;
          if (!rs) { out.notes.push("Candidates " + (c + 1) + "-" + Math.min(c + 50, x.candidates.length) + " could not be added. Add them from the exam's Candidates tab."); continue; }
          rs.forEach(function (y) { if (y.ok) { out.added++; if (y.created_student) out.created++; } else out.notes.push(y.email + ": " + y.error); });
        }
        out.status = "Draft";
        if (publish && x.complete && out.questions && out.added) {
          var p = await o.sb.rpc("portal_exam_set_status", { p_exam: id, p_status: "published" });
          if (p.error) out.notes.push("Left as a draft: " + p.error.message); else out.status = "Published";
        }
        report.push(out);
      }
      delete m.dataset.busy;
      var made = report.filter(function (x) { return !x.error; }).length;
      body.innerHTML = '<div class="notice ' + (made === list.length ? "s" : "w") + '">' + made + " of " + list.length + " exams set up. Open each exam to review it" + (publish ? "" : " and publish it when ready") + ".</div>" +
        '<div class="tw"><table class="rt"><thead><tr><th>Exam</th><th>Status</th><th>Questions</th><th>Candidates</th><th>Notes</th></tr></thead><tbody>' + report.map(function (x) {
          return '<tr><td data-l="Exam"><b>' + esc(x.title) + '</b></td><td data-l="Status">' + (x.error ? '<span class="pill bad">Not created</span>' : '<span class="pill ' + (x.status === "Published" ? "ok" : "none") + '">' + x.status + "</span>") + '</td><td data-l="Questions">' + (x.error ? "–" : x.questions) + '</td><td data-l="Candidates">' + (x.error ? "–" : x.added + (x.created ? " (" + x.created + " new student record" + (x.created > 1 ? "s" : "") + ")" : "")) + '</td><td data-l="Notes">' + (x.error ? esc(x.error) : x.notes.length ? '<ul class="xb-probs">' + x.notes.map(function (t) { return "<li>" + esc(t) + "</li>"; }).join("") + "</ul>" : "–") + "</td></tr>";
        }).join("") + '</tbody></table></div><div class="row"><button class="btn" type="button" data-done>Done</button></div>';
      body.querySelector("[data-done]").onclick = function () { close(); if (o.onDone) o.onDone(); };
      if (o.onDone) o.onDone();
    }
    start();
  }
  window.AHExamBulk = { open: open, _check: check, _rowsFrom: rowsFrom, _when: when };
})();
