/* =============================================================================
   js/exam-manager.js  -  Exam Portal management for staff.

   Mounted by the Tutor Portal (tutor.js, "Exam Portal") and by the Admin
   Dashboard for Academic Coordinators and administrators (admin-dashboard.js,
   "Exam Portal"). Tutors manage the exams they created; coordinators and
   administrators see and mark every exam. Row level security and the
   portal_exam_* database functions (migration 075) enforce the same rules.

   AHExamManager.mount({ root, sb, toast, esc, mode: 'tutor'|'coordinator',
                         courses: [{code,name}], roster: [{name,email,student_id,course_code}] })
   ============================================================================= */
(function () {
  "use strict";
  var KINDS = { single: "Multiple choice (one answer)", multiple: "Multiple choice (several answers)", true_false: "True / False", short: "Short answer", essay: "Essay / long answer" };
  var FILE_TYPES = ["pdf", "docx", "doc", "xlsx", "pptx", "jpg", "png", "zip", "dwg", "txt"];
  var STATUS = { draft: ["Draft", "none"], published: ["Published", "ok"], closed: ["Closed", "wait"], active: ["Open now", "ok"], scheduled: ["Scheduled", "info"] };
  // The list filters: where an exam is in its life, then the ones that need something from staff.
  var FILTERS = ["draft", "active", "scheduled", "closed", "mark", "finish", "flagged"];

  // Turns spreadsheet rows into question rows, with a plain-language problem for each invalid row.
  // Columns match frontend/templates/AHCT_Exam_Questions_Template.xlsx (scripts/build-exam-question-template.mjs).
  function checkRows(rows) {
    var pick = function (r, names) { for (var i = 0; i < names.length; i++) { var v = r[names[i]]; if (v !== undefined && String(v).trim() !== "") return String(v).trim(); } return ""; };
    var ALIASES = { truefalse: "true_false", true_or_false: "true_false", tf: "true_false", mcq: "single", choice: "single", one: "single", multi: "multiple", checkbox: "multiple", long: "essay", long_answer: "essay", text: "short", short_answer: "short" };
    return rows.slice(0, 300).map(function (r, n) {
      var prompt = pick(r, ["question", "prompt", "question text"]), kind = pick(r, ["type", "kind", "question type"]).toLowerCase().replace(/[\s/-]+/g, "_") || "single";
      var marks = Number(pick(r, ["marks", "mark", "score"]) || 1), corr = pick(r, ["correct", "correct answer", "answer", "answers"]);
      kind = ALIASES[kind] || kind;
      var choice = kind === "single" || kind === "multiple" || kind === "true_false";
      var options = kind === "true_false" ? ["True", "False"] : pick(r, ["options", "choices"]).split("|").map(function (x) { return x.trim(); }).filter(Boolean), correct = null, problem = "";
      if (!prompt) problem = "Question is empty.";
      else if (prompt.length > 5000) problem = "Question is longer than 5,000 characters.";
      else if (!KINDS[kind]) problem = "Type must be single, multiple, true_false, short or essay.";
      else if (!(marks > 0) || marks > 1000) problem = "Marks must be a number above 0.";
      else if (choice) {
        var picks = corr.split(/[|,;]+/).map(function (x) { return x.trim(); }).filter(Boolean).map(function (c) { var k = Number(c); if (Number.isInteger(k)) return k - 1; return options.map(function (o) { return o.toLowerCase(); }).indexOf(c.toLowerCase()); });
        if (options.length < 2) problem = "Add at least two options separated by |.";
        else if (options.length > 12) problem = "Use no more than 12 options.";
        else if (options.some(function (o) { return o.length > 500; })) problem = "Each option must be 500 characters or fewer.";
        else if (!picks.length) problem = "Correct answer is missing.";
        else if (picks.some(function (k) { return k < 0 || k >= options.length; })) problem = "Correct answer must be an option number from 1 to " + options.length + (kind === "true_false" ? " (or True / False)" : "") + ".";
        else if (kind !== "multiple" && picks.length > 1) problem = "This type has only one correct answer.";
        else correct = picks.filter(function (v, i, a) { return a.indexOf(v) === i; });
      } else if (kind === "short") correct = corr ? corr.split("|").map(function (x) { return x.trim(); }).filter(Boolean) : null;
      var topic = pick(r, ["topic", "subject"]).replace(/\s+/g, " "), level = pick(r, ["difficulty", "level"]).toLowerCase();
      if (!problem && topic.length > 80) problem = "Topic must be 80 characters or fewer.";
      if (!problem && level && ["easy", "medium", "hard"].indexOf(level) < 0) problem = "Difficulty must be easy, medium or hard.";
      var req = pick(r, ["required", "mandatory"]).toLowerCase();
      if (!problem && req && ["yes", "y", "true", "1", "no", "n", "false", "0"].indexOf(req) < 0) problem = "Required must be yes or no.";
      return { line: n + 2, problem: problem, row: { kind: kind, prompt: prompt, options: choice ? options : [], correct: correct, marks: marks, topic: topic || null, difficulty: level || null, required: ["yes", "y", "true", "1"].indexOf(req) >= 0 } };
    });
  }
  // Last exam list per signed-in person and role, so reopening the Exam Portal tab shows it at
  // once and refreshes quietly (no "Loading exams…" on every tab switch).
  var MEMO = {};
  function mount(o) {
    var root = o.root, mountId = String(Date.now()) + Math.random(), sb = o.sb, toast = o.toast || function (m) { window.alert(m); }, mode = o.mode || "tutor";
    var esc = o.esc || function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
    var courses = o.courses || [], roster = o.roster || [], isAdmin = !!o.isAdmin;
    var screen = "", listShown = false; root.setAttribute("data-xm-id", mountId);
    var fp = function (v) { return window.AHRefresh ? window.AHRefresh.fingerprint(v) : String(Math.random()); };
    var keep = function (fn) { return window.AHRefresh ? window.AHRefresh.preserve(root, fn) : fn(); };
    // Quiet background refresh of the list, candidates and submissions while they are open.
    if (window.AHRefresh) {
      var watcher = window.AHRefresh.watch({ name: "exam-portal", every: 45000, minGap: 15000, root: root,
        active: function () { if (!root.isConnected || root.getAttribute("data-xm-id") !== mountId) { watcher.stop(); return false; } return true; },
        run: function () {
          if (screen === "list") return loadList(true);
          if (screen === "exam" && current && (tab === "candidates" || tab === "submissions") && !root.querySelector("[data-markform]")) return open(current.id, tab, true);
        } });
    }
    // Retake controls for one candidate. Attempts submitted automatically or voided can be
    // retaken; a candidate who submitted themselves needs an administrator, with a reason.
    var retakeCell = function (c, a, used, allow) {
      if (!a || (a.mode && a.mode !== "online") || a.status === "in_progress") return "";
      var overridden = c.retake_override_at && new Date(c.retake_override_at) >= new Date(a.submitted_at || a.started_at);
      var selfSub = !(a.auto_submitted || a.integrity_decision === "void") && !overridden, h = "";
      if (c.retake_override_reason) h += '<small class="sub xm-override">Retake granted by ' + esc(c.retake_override_by_name || "an administrator") + ": " + esc(c.retake_override_reason) + "</small>";
      if (selfSub) {
        h += isAdmin ? '<button class="btn g s" type="button" data-override="' + c.id + '" data-extra="' + (Number(c.extra_attempts || 0) + 1) + '">Grant retake (admin)</button>'
          : '<small class="sub" title="Only an administrator can grant a retake after the candidate submitted">Submitted by the candidate: only an administrator can grant a retake</small>';
      } else if (used >= allow) {
        h += '<button class="btn g s" type="button" data-retake="' + c.id + '" data-extra="' + (Number(c.extra_attempts || 0) + 1) + '">' + (current.document_required && !a.document_path ? "Allow a retake to upload the document" : "Allow a retake") + "</button>";
      }
      return h;
    };
    var intakes = (MEMO[(o.userId || "") + "|" + (o.mode || "tutor") + "|" + (o.isAdmin ? 1 : 0)] || {}).intakes || [], curIntake = (MEMO[(o.userId || "") + "|" + (o.mode || "tutor") + "|" + (o.isAdmin ? 1 : 0)] || {}).curIntake || null;
    var iname = function (id) { var i = intakes.find(function (x) { return x.id === id; }); return i ? i.label : ""; };
    var memoKey = (o.userId || "") + "|" + (o.mode || "tutor") + "|" + (o.isAdmin ? 1 : 0), memo = MEMO[memoKey] || {};
    var exams = memo.exams || [], counts = memo.counts || {}, stats = memo.stats || null, filt = { course: "", cat: "" }, current = null, tab = "details", Q = [], CAND = [], ATT = [], CROSTER = null;
    var userId = o.userId || null, bg = !!o.background;
    var EXCACHE = memo.examData || {}, INFLIGHT = {};
    var portalUrl = location.origin + "/exams";
    // Where the person is (exam, tab, list filters) survives the dashboard redrawing the page,
    // a background refresh and a reload of this tab, so an action never sends them back to the
    // start of the Exam Portal.
    var PLACE_KEY = "ahXmPlace:" + memoKey;
    var place = memo.place || (function () { try { return JSON.parse(sessionStorage.getItem(PLACE_KEY) || "null") || {}; } catch (e) { return {}; } })();
    filt.q = ""; filt.status = ""; if (place.filt) { filt.course = place.filt.course || ""; filt.cat = place.filt.cat || ""; filt.q = place.filt.q || ""; filt.status = FILTERS.indexOf(place.filt.status) > -1 ? place.filt.status : ""; }
    function remember() {
      if (bg) return;   // the background copy never changes where the person is
      place = { exam: screen === "exam" && current ? current.id : null, tab: tab, view: screen === "control" ? "control" : "list", filt: filt, stats: !!(place && place.stats), addOpen: !!(place && place.addOpen) };
      MEMO[memoKey] = Object.assign(MEMO[memoKey] || {}, { place: place, examData: EXCACHE });
      try { sessionStorage.setItem(PLACE_KEY, JSON.stringify(place)); } catch (e) {}
    }

    var fmt = function (x) { return x ? new Date(x).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : ""; };
    var local = function (x) { if (!x) return ""; var d = new Date(x); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
    var iso = function (v) { return v ? new Date(v).toISOString() : null; };
    var num = function (n) { return Math.round((Number(n) || 0) * 100) / 100; };
    var pill = function (s) { var x = STATUS[s] || [s, "none"]; return '<span class="pill ' + x[1] + '">' + esc(x[0]) + "</span>"; };
    var cname = function (code) { var c = courses.filter(function (x) { return x.code === code; })[0]; return c ? c.name : code || ""; };
    var fail = function (r, fallback) { if (r && r.error) { toast((r.error.message || fallback || "That did not work.").replace(/^.*?:\s*(?=[A-Z])/, ""), 1); return true; } return false; };

    // ---------------- list ----------------
    // quiet = background refresh: keep what is on screen and repaint only if the data changed.
    async function loadList(quiet) {
      if (quiet !== true) {
        // Coming back to the list shows the last list at once, then refreshes it quietly.
        if (exams.length || listShown) { screen = "list"; renderList(); return loadList(true); }
        root.innerHTML = '<p class="sub">Loading exams…</p>';
      }
      var beforeList = fp([exams, stats]);
      var r = await sb.from("portal_exams").select("*").order("created_at", { ascending: false });
      if (r.error && (quiet === true || exams.length)) return;  // keep what is on screen; the next refresh tries again
      if (r.error && (navigator.onLine === false || /fetch|network/i.test(r.error.message || ""))) { root.innerHTML = '<div class="notice w">You are offline and the exams have not been opened in this tab yet. They will appear when the connection returns.</div>'; return; }
      if (r.error) { root.innerHTML = '<div class="notice e">The Exam Portal is not available yet. Apply database migration 075 and refresh. (' + esc(r.error.message) + ")</div>"; return; }
      exams = r.data || []; counts = {}; stats = null; listShown = true;
      await ensureIntakes();
      // Totals come from the database (portal_exam_analytics, migration 079), so they stay
      // correct however many candidates there are; only exams this person may see are counted.
      var a = await sb.rpc("portal_exam_analytics");
      if (!a.error && a.data && a.data.exams) {
        stats = a.data.exams;
        stats.forEach(function (x) { counts[x.id] = { cand: x.candidates, started: x.started, sub: x.submitted, mark: x.to_mark, x: x }; });
      }
      MEMO[memoKey] = { exams: exams, counts: counts, stats: stats, intakes: intakes, curIntake: curIntake, place: place, examData: EXCACHE };
      if (screen === "exam") drawSide();
      if (quiet === true) { if (screen !== "list" || fp([exams, stats]) === beforeList) return; return keep(renderList); }
      renderList();
    }
    function pct(v) { return v == null ? "–" : num(v) + "%"; }
    function catOf(code) { var c = courses.filter(function (x) { return x.code === code; })[0]; return c && c.category ? c.category : ""; }
    // Whether a candidate is an enrolled student (matched by email to their Student Hub account).
    function enrolBadge(c) {
      var e = c.enrolment || "external";
      if (e === "enrolled") return '<span class="pill ok" title="Admitted and enrolled on this course">Enrolled student' + (c.student_id ? " · " + esc(c.student_id) : "") + "</span>";
      if (e === "other_course") return '<span class="pill wait" title="Admitted student, but not enrolled on this exam\'s course">Student, other course' + (c.student_id ? " · " + esc(c.student_id) : "") + "</span>";
      if (e === "applicant") return '<span class="pill info" title="Has a Student Hub account or application that is not admitted yet">Applicant, not admitted</span>';
      return '<span class="pill none" title="No Student Hub account uses this email">Not a registered student</span>';
    }
    function summarise(list) {
      var t = { exams: list.length, draft: 0, published: 0, closed: 0, cand: 0, sub: 0, mark: 0, marked: 0, pub: 0, flagged: 0, auto: 0, passed: 0, passDen: 0, wsum: 0, wn: 0 };
      list.forEach(function (e) {
        var k = (counts[e.id] && counts[e.id].x) || {};
        t[e.status] = (t[e.status] || 0) + 1; t.cand += k.candidates || 0; t.enr = (t.enr || 0) + (k.enrolled_candidates || 0); t.ext = (t.ext || 0) + (k.not_enrolled_candidates || 0) + (k.other_course_candidates || 0); t.sub += k.submitted || 0; t.mark += k.to_mark || 0; t.marked += k.marked || 0;
        t.flagged += k.flagged || 0; t.auto += k.auto_submitted || 0; t.retakes = (t.retakes || 0) + (k.retakes || 0); t.timeup = (t.timeup || 0) + (k.time_up || 0); t.passed += k.passed || 0; t.passDen += k.pass_den || 0;
        if (e.results_published_at) t.pub++;
        if (k.avg_pct != null && k.marked) { t.wsum += Number(k.avg_pct) * k.marked; t.wn += k.marked; }
      });
      t.avg = t.wn ? t.wsum / t.wn : null; t.passRate = t.passDen ? t.passed * 100 / t.passDen : null; t.subRate = t.cand ? t.sub * 100 / t.cand : null;
      return t;
    }
    function card(label, value, note, cls) { return '<div class="card' + (cls ? " " + cls : "") + '"><small>' + esc(label) + "</small><b>" + value + "</b>" + (note ? '<span class="xm-note">' + note + "</span>" : "") + "</div>"; }
    // Two views: all exams, and "Open and close" (migration 088).
    function viewTabs(on) {
      return '<div class="xm-tabs" role="tablist" aria-label="Exam views">' + [["list", "All exams"], ["control", "Open and close"]].map(function (t) {
        return '<button type="button" role="tab" class="xm-tab' + (t[0] === on ? " is-on" : "") + '" aria-selected="' + (t[0] === on) + '" data-xmview="' + t[0] + '">' + t[1] + "</button>"; }).join("") + "</div>";
    }
    function bindViewTabs() {
      root.querySelectorAll("[data-xmview]").forEach(function (b) { b.onclick = function () { if (b.dataset.xmview === "control") renderControl(); else renderList(); }; });
    }
    var ctlTimer = 0;
    function localInput(d) { var x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); }
    function until(ms) { var m = Math.round(ms / 60000); if (m < 60) return m + " min"; var h = Math.floor(m / 60); if (h < 48) return h + " h " + (m % 60) + " min"; return Math.round(h / 24) + " days"; }
    async function renderControl(quiet) {
      screen = "control"; current = null; pending = null; clearTimeout(ctlTimer); remember();
      if (!quiet) { root.innerHTML = '<div class="xm-head"><div><h1>Exam Portal</h1><p class="sub">Open exams for candidates and close them. An open exam stays open until its closing time, then closes by itself.</p></div></div>' + viewTabs("control") + '<p class="sub" data-ctl>Loading exams…</p>'; bindViewTabs(); }
      var r = await sb.rpc("portal_exam_control_list");
      if (screen !== "control" || !root.isConnected) return;
      var host = root.querySelector("[data-ctl]"); if (!host) return;
      if (r.error) { host.outerHTML = '<div class="notice e" data-ctl>' + esc(r.error.message) + "</div>"; return; }
      var d = r.data || {}, admin = !!d.is_admin, now = Date.parse(d.server_now) || Date.now(), list = d.exams || [];
      var G = { open: ["Open now", "ok", "Candidates can start these exams now."], scheduled: ["Scheduled", "info", "Published, opening at the time shown."], draft: ["Draft", "none", "Not yet open to candidates."], closed: ["Closed", "wait", "The closing time has passed or the exam was closed."] };
      var row = function (e) {
        var acts = [], o = e.opens_at ? Date.parse(e.opens_at) : null, c = e.closes_at ? Date.parse(e.closes_at) : null;
        if (e.state === "draft") acts.push('<button class="btn s" type="button" data-ctl-open="' + e.id + '"' + (e.questions && e.candidates ? "" : ' disabled title="Add questions and candidates first"') + ">Open exam</button>");
        else if (admin && e.state === "closed") acts.push('<button class="btn g s" type="button" data-ctl-open="' + e.id + '">Reopen</button>');
        else if (admin) { acts.push('<button class="btn g s" type="button" data-ctl-open="' + e.id + '">' + (e.state === "scheduled" ? "Open now or change times" : "Change closing time") + "</button>"); acts.push('<button class="btn r s" type="button" data-ctl-close="' + e.id + '">Close now</button>'); }
        else if (e.state !== "closed") acts.push('<small class="sub">Only an administrator can change an open exam.</small>');
        var when = e.state === "open" ? (c ? "Closes in " + until(c - now) + " (" + esc(fmt(e.closes_at)) + ")" : "No closing time") :
          e.state === "scheduled" ? "Opens in " + until(o - now) + " (" + esc(fmt(e.opens_at)) + ")" + (c ? "<br>Closes " + esc(fmt(e.closes_at)) : "") :
          e.state === "closed" ? (c ? "Closed " + esc(fmt(e.closes_at)) : "Closed") : (e.opens_at || e.closes_at ? "Planned: " + (e.opens_at ? esc(fmt(e.opens_at)) : "on opening") + " to " + (e.closes_at ? esc(fmt(e.closes_at)) : "?") : "No times set");
        return '<tr><td data-l="Exam"><b>' + esc(e.title) + "</b>" + (e.course_name || e.course_code ? "<br><small>" + esc(e.course_name || e.course_code) + "</small>" : "") + "</td>" +
          '<td data-l="Window"><small>' + when + "</small></td>" +
          '<td data-l="Time allowed">' + esc(e.duration_minutes) + " min</td>" +
          '<td data-l="Candidates">' + e.candidates + (e.sitting ? '<br><small><span class="pill info">' + e.sitting + " sitting now</span></small>" : "") + (e.submitted ? "<br><small>" + e.submitted + " submitted</small>" : "") + "</td>" +
          '<td data-l="Actions"><div class="row xm-ctl-act">' + acts.join("") + "</div></td></tr>";
      };
      var html = ["open", "scheduled", "draft", "closed"].map(function (k) {
        var items = list.filter(function (e) { return e.state === k; }); if (!items.length) return "";
        return '<section class="xm-ctl-group"><h3><span class="pill ' + G[k][1] + '">' + G[k][0] + "</span> " + items.length + ' <small class="sub">' + G[k][2] + "</small></h3>" +
          '<div class="tw"><table class="rt"><thead><tr><th>Exam</th><th>Window</th><th>Time allowed</th><th>Candidates</th><th></th></tr></thead><tbody>' + items.map(row).join("") + "</tbody></table></div></section>";
      }).join("");
      host.outerHTML = '<div data-ctl><div class="notice i">Each candidate gets the exam\'s <b>time allowed</b> from the moment they press Start, never past the closing time. Their exam screen counts down and submits automatically when the time runs out; the server enforces the same limit.</div>' +
        (html || '<div class="notice i">No exams yet.</div>') + "</div>";
      root.querySelectorAll("[data-ctl-open]").forEach(function (b) { b.onclick = function () { openDialog(list.filter(function (e) { return e.id === b.dataset.ctlOpen; })[0], now); }; });
      root.querySelectorAll("[data-ctl-close]").forEach(function (b) { b.onclick = async function () {
        var e = list.filter(function (x) { return x.id === b.dataset.ctlClose; })[0];
        var reason = window.prompt("Close \"" + e.title + "\" now? Candidates can no longer start it" + (e.sitting ? ", and the " + e.sitting + " candidate" + (e.sitting > 1 ? "s" : "") + " sitting it now will be submitted automatically" : "") + ".\n\nReason (required):", "");
        if (reason === null) return; if (reason.trim().length < 5) return toast("Give a reason of at least 5 characters.", 1);
        b.disabled = true; var rr = await sb.rpc("portal_exam_close_now", { p_exam: e.id, p_reason: reason });
        if (fail(rr)) { b.disabled = false; return; }
        toast("Exam closed" + (rr.data && rr.data.attempts_ended ? "; " + rr.data.attempts_ended + " attempt" + (rr.data.attempts_ended > 1 ? "s" : "") + " submitted automatically." : ".")); renderControl(true);
      }; });
      // Keep the countdowns and states current while this view is open.
      ctlTimer = setTimeout(function () { if (screen === "control" && root.isConnected) renderControl(true); }, 60000);
    }
    function openDialog(e, now) {
      var c = e.closes_at && Date.parse(e.closes_at) > now ? Date.parse(e.closes_at) : now + Math.max(2 * 3600000, (Number(e.duration_minutes) + 30) * 60000);
      var future = e.opens_at && Date.parse(e.opens_at) > now;
      var m = document.createElement("div"); m.className = "mdl";
      m.innerHTML = '<form class="mbox" role="dialog" aria-modal="true" aria-labelledby="xmOpenTitle" novalidate><h3 id="xmOpenTitle">' + (e.state === "closed" ? "Reopen" : "Open") + " " + esc(e.title) + "</h3>" +
        '<p class="sub">Once open, the exam stays open for all its candidates until the closing time, then closes by itself. Time allowed: <b>' + esc(e.duration_minutes) + " minutes</b> per candidate.</p>" +
        '<fieldset class="xm-step"><legend>Opens</legend><label class="xm-check"><input type="radio" name="when" value="now"' + (future ? "" : " checked") + "> Now</label>" +
        '<label class="xm-check"><input type="radio" name="when" value="at"' + (future ? " checked" : "") + '> At <input class="in" type="datetime-local" name="opens" value="' + localInput(future ? Date.parse(e.opens_at) : now + 3600000) + '"></label></fieldset>' +
        '<label class="f">Closes<input class="in" type="datetime-local" name="closes" required value="' + localInput(c) + '"></label>' +
        '<p class="acc-err" role="alert" hidden></p><div class="row"><button class="btn" type="submit">' + (e.state === "draft" ? "Publish and open" : "Save") + '</button><button class="btn g" type="button" data-x>Cancel</button></div></form>';
      document.body.appendChild(m);
      var f = m.querySelector("form"), err = m.querySelector(".acc-err");
      m.querySelector("[data-x]").onclick = function () { m.remove(); };
      f.onsubmit = async function (ev) {
        ev.preventDefault(); err.hidden = true;
        var at = f.elements.when.value === "at", opens = at ? new Date(f.elements.opens.value) : null, closes = new Date(f.elements.closes.value);
        if (isNaN(closes)) { err.textContent = "Choose when the exam closes."; err.hidden = false; return; }
        if (at && isNaN(opens)) { err.textContent = "Choose when the exam opens."; err.hidden = false; return; }
        var btn = f.querySelector('[type="submit"]'); btn.disabled = true;
        var r = await sb.rpc("portal_exam_open", { p_exam: e.id, p_closes: closes.toISOString(), p_opens: opens ? opens.toISOString() : null });
        if (r.error) { btn.disabled = false; err.textContent = r.error.message.replace(/^.*?:\s*(?=[A-Z])/, ""); err.hidden = false; return; }
        m.remove(); toast(at ? "Exam scheduled." : "Exam is open until " + fmt(closes.toISOString()) + "."); renderControl(true);
      };
    }
    // One line per exam: title, course and times on the left; status, marking and candidates on
    // the right. The whole line opens the exam.
    function examLine(e, active) {
      var k = counts[e.id] || { cand: 0, sub: 0, mark: 0 }, who = e.created_by === userId ? "You" : e.created_by_name || "";
      var when = e.opens_at || e.closes_at ? (e.opens_at ? "Opens " + fmt(e.opens_at) : "Opens when published") + (e.closes_at ? " · closes " + fmt(e.closes_at) : "") : "No times set";
      var find = ((e.title || "") + " " + cname(e.course_code) + " " + (e.course_code || "")).toLowerCase();
      return '<li data-find="' + esc(find) + '"><button type="button" class="xm-item' + (active ? " is-on" : "") + '" data-row-open="' + e.id + '"' + (active ? ' aria-current="true"' : "") + ">" +
        '<span class="xm-item-main"><b>' + esc(e.title) + "</b><small>" + (e.course_code ? esc(cname(e.course_code)) + " · " : "") + esc(when) + (who && (mode === "coordinator" || e.created_by !== userId) ? " · set by " + esc(who) : "") + "</small></span>" +
        '<span class="xm-item-side">' + pill(phaseOf(e)) + (k.mark ? '<span class="pill wait">' + k.mark + " to mark</span>" : "") + (e.results_published_at ? '<span class="pill ok">Marking finished</span>' : "") +
        '<small>' + k.cand + " candidate" + (k.cand === 1 ? "" : "s") + (k.sub ? " · " + k.sub + " submitted" : "") + "</small></span></button></li>";
    }
    // Draft, open now, scheduled or closed: the same rule as portal_exam_analytics, so the figures on Home and this list agree.
    function phaseOf(e) {
      if (e.status !== "published") return e.status;
      var now = Date.now(); if (e.closes_at && Date.parse(e.closes_at) <= now) return "closed";
      return e.opens_at && Date.parse(e.opens_at) > now ? "scheduled" : "active";
    }
    function hasStatus(e, s) {
      var x = (counts[e.id] && counts[e.id].x) || {};
      return !s || (s === "mark" ? x.to_mark > 0 : s === "finish" ? x.marked > 0 && !e.results_published_at : s === "flagged" ? x.flagged > 0 : phaseOf(e) === s);
    }
    function matches(e) {
      return (!filt.course || e.course_code === filt.course) && (!filt.cat || catOf(e.course_code) === filt.cat) && hasStatus(e, filt.status) &&
        (!filt.q || ((e.title || "") + " " + cname(e.course_code) + " " + (e.course_code || "")).toLowerCase().indexOf(filt.q.toLowerCase()) >= 0);
    }
    // Search typed into a list filters the lines already on screen, so the cursor stays put.
    function bindSearch(input, list, countEl) {
      if (!input) return;
      input.oninput = function () {
        filt.q = input.value.trim(); remember();
        var q = filt.q.toLowerCase(), n = 0;
        list.querySelectorAll("li[data-find]").forEach(function (li) { var hit = !q || li.dataset.find.indexOf(q) >= 0; li.hidden = !hit; if (hit) n++; });
        if (countEl) countEl.textContent = n ? "" : "No exams match your search.";
      };
    }
    function renderList() {
      clearTimeout(ctlTimer);
      var focusStats = place.focus === "stats"; // asked for from a Home card, once
      screen = "list"; pending = null;
      current = null; remember();
      var codes = {}, cats = {};
      exams.forEach(function (e) { if (e.course_code) { codes[e.course_code] = 1; var c = catOf(e.course_code); if (c) cats[c] = 1; } });
      var byFilters = exams.filter(function (e) { return (!filt.course || e.course_code === filt.course) && (!filt.cat || catOf(e.course_code) === filt.cat); });
      var shown = byFilters.filter(function (e) { return hasStatus(e, filt.status); });
      var many = function (s) { return byFilters.filter(function (e) { return hasStatus(e, s); }).length; };
      var t = summarise(byFilters);
      var opt = function (v, label, sel) { return '<option value="' + esc(v) + '"' + (v === sel ? " selected" : "") + ">" + esc(label) + "</option>"; };
      var statusBtn = function (v, label, n) { return '<button type="button" class="xm-seg' + (filt.status === v ? " is-on" : "") + '" aria-pressed="' + (filt.status === v) + '" data-fstatus="' + v + '">' + label + ' <span class="xm-n">' + n + "</span></button>"; };
      var toolbar = exams.length ? '<div class="xm-findbar" role="search" aria-label="Find an exam">' +
        '<label class="xm-search"><span class="sr-only">Search exams</span><input class="in" type="search" data-fq placeholder="Search by exam title or course" autocomplete="off" value="' + esc(filt.q) + '"></label>' +
        '<div class="xm-segs" role="group" aria-label="Status">' + statusBtn("", "All", byFilters.length) + [["draft", "Draft"], ["active", "Open now"], ["scheduled", "Scheduled"], ["closed", "Closed"], ["mark", "To mark"], ["finish", "Marking to finish"], ["flagged", "With warnings"]].map(function (s, i) {
          var n = many(s[0]); return i < 5 || n || filt.status === s[0] ? statusBtn(s[0], s[1], n) : ""; }).join("") + "</div>" +
        ((Object.keys(cats).length > 1 || Object.keys(codes).length > 1) ? '<div class="xm-selects">' + (Object.keys(cats).length > 1 ? '<label class="f"><span class="sr-only">Category</span><select class="in" data-fcat>' + opt("", "All categories", filt.cat) + Object.keys(cats).sort().map(function (c) { return opt(c, c, filt.cat); }).join("") + "</select></label>" : "") +
          '<label class="f"><span class="sr-only">Course</span><select class="in" data-fcourse>' + opt("", "All courses", filt.course) + Object.keys(codes).sort().map(function (c) { return opt(c, cname(c), filt.course); }).join("") + "</select></label></div>" : "") + "</div>" : "";
      // Detailed figures stay available, folded away so the exams come first.
      var byCourse = {};
      byFilters.forEach(function (e) { var k = e.course_code || ""; (byCourse[k] = byCourse[k] || []).push(e); });
      var courseRows = Object.keys(byCourse).sort().map(function (k) {
        var s2 = summarise(byCourse[k]);
        return '<tr><td data-l="Course"><b>' + esc(k ? cname(k) : "No course") + "</b>" + (catOf(k) ? "<br><small>" + esc(catOf(k)) + "</small>" : "") + '</td><td data-l="Exams">' + s2.exams + '</td><td data-l="Candidates">' + s2.cand + '</td><td data-l="Submitted">' + s2.sub + '</td><td data-l="To mark">' + (s2.mark ? '<span class="pill wait">' + s2.mark + "</span>" : "0") + '</td><td data-l="Average">' + pct(s2.avg) + '</td><td data-l="Pass rate">' + pct(s2.passRate) + "</td></tr>";
      }).join("");
      var statsMore = exams.length ? '<details class="xm-statsmore"' + (place.stats ? " open" : "") + '><summary>Statistics' + (Object.keys(byCourse).length > 1 ? " and results by course" : "") + "</summary>" +
        '<section class="xm-analytics" aria-label="Exam analytics"><div class="cards">' +
          card("Candidates linked", t.cand, (t.enr || 0) + " enrolled students · " + (t.ext || 0) + " not enrolled on the course" + (t.subRate == null ? "" : " · " + pct(t.subRate) + " submitted")) +
          card("Submissions", t.sub, t.marked + " marked") +
          card("Average score", pct(t.avg), t.wn ? "across " + t.wn + " marked script" + (t.wn > 1 ? "s" : "") : "No marked scripts yet") +
          card("Pass rate", pct(t.passRate), t.passDen ? t.passed + " of " + t.passDen + " passed" : "Set a pass mark to track") +
          card("Marking finished", t.pub, "of " + t.exams + " exam" + (t.exams === 1 ? "" : "s")) +
          card("Supervision flags", t.flagged, t.auto ? t.auto + " submitted automatically" + (t.timeup ? " (" + t.timeup + " when time ran out)" : "") : "No automatic submissions", t.flagged ? "warn" : "") +
          card("Retakes", t.retakes || 0, (t.retakes ? "attempts after the first" : "No retakes taken yet")) +
        "</div>" + (stats ? "" : '<p class="sub">Detailed analytics appear after database migration 079 is applied.</p>') +
        (courseRows && Object.keys(byCourse).length > 1 ? '<div class="tw"><table class="rt"><thead><tr><th>Course</th><th>Exams</th><th>Candidates</th><th>Submitted</th><th>To mark</th><th>Average</th><th>Pass rate</th></tr></thead><tbody>' + courseRows + "</tbody></table></div>" : "") + "</section></details>" : "";
      var chip = function (label, n, cls, title) { return '<div class="xm-kpi' + (cls ? " " + cls : "") + '"' + (title ? ' title="' + esc(title) + '"' : "") + "><b>" + n + "</b><span>" + esc(label) + "</span></div>"; };
      root.innerHTML = '<div class="xm-head xm-head-list"><div><h1>Exam Portal</h1><p class="sub">' + (mode === "coordinator" ? "Every exam, for every course and tutor." : "Exams for your courses, including those set for you.") +
        ' Candidates sit exams at <a href="' + esc(portalUrl) + '" target="_blank" rel="noopener">' + esc(portalUrl.replace(/^https?:\/\//, "")) + "</a>.</p></div>" +
        '<div class="row xm-head-actions">' + (mode === "tutor" || o.canCreate ? '<button class="btn" type="button" data-new>New exam</button><button class="btn g" type="button" data-bulk-setup>Bulk exam setup</button><button class="btn g" type="button" data-bank>Question bank</button>' : "") + '<button class="btn g" type="button" data-copy-link>Copy portal link</button></div></div>' +
        viewTabs("list") +
        (exams.length ? '<div class="xm-kpis" aria-label="Summary">' + chip("Exams", t.exams) + chip("To mark", t.mark, t.mark ? "warn" : "", t.mark ? "Submissions waiting to be marked" : "All caught up") + chip("Candidates", t.cand) + chip("Submitted", t.sub) + "</div>" : "") +
        toolbar +
        (shown.length ? '<ul class="xm-list" data-xmlist>' + shown.map(function (e) { return examLine(e, false); }).join("") + '</ul><p class="sub xm-nomatch" data-nomatch></p>'
          : '<div class="notice i">' + (exams.length ? "No exams match these filters." : mode === "coordinator" ? "No exam has been created yet. Press <b>New exam</b> to set one for a course." : "No exams for your courses yet. Press <b>New exam</b>, or ask the Academic Coordinator to set one for your course.") + "</div>") +
        statsMore;
      root.querySelector("[data-copy-link]").onclick = function () { copy(portalUrl, "Exam Portal link copied."); };
      bindViewTabs();
      var bk = root.querySelector("[data-bank]"); if (bk) bk.onclick = function () { bankOpen({}); };
      var nb = root.querySelector("[data-new]"); if (nb) nb.onclick = newExam;
      var bs = root.querySelector("[data-bulk-setup]"); if (bs) bs.onclick = function () {
        if (!window.AHExamBulk) return toast("Bulk exam setup did not load. Refresh the page.", 1);
        window.AHExamBulk.open({ sb: sb, toast: toast, esc: esc, courses: courses, intakes: intakes.filter(function (i) { return !i.archived_at; }), curIntake: curIntake, readRows: readSheet, onDone: loadList });
      };
      var fc = root.querySelector("[data-fcourse]"), fk = root.querySelector("[data-fcat]"), sm = root.querySelector(".xm-statsmore");
      if (fc) fc.onchange = function () { filt.course = fc.value; renderList(); };
      if (fk) fk.onchange = function () { filt.cat = fk.value; filt.course = ""; renderList(); };
      if (sm) sm.ontoggle = function () { place.stats = sm.open; remember(); };
      root.querySelectorAll("[data-fstatus]").forEach(function (b) { b.onclick = function () { filt.status = b.dataset.fstatus; renderList(); }; });
      var list = root.querySelector("[data-xmlist]"), q = root.querySelector("[data-fq]");
      if (list) { bindSearch(q, list, root.querySelector("[data-nomatch]")); if (filt.q && q) q.oninput(); }
      wireLines(root);
      // Asked for from Home: bring the statistics, or the chosen filter, into view once.
      if (focusStats) { if (sm) requestAnimationFrame(function () { sm.scrollIntoView({ block: "start" }); sm.querySelector("summary").focus({ preventScroll: true }); }); }
      else if (filt.status) { var on = root.querySelector(".xm-seg.is-on"); if (on && on.parentNode.scrollWidth > on.parentNode.clientWidth) on.parentNode.scrollLeft = on.offsetLeft - on.parentNode.offsetLeft - 12; }
      warm(shown.map(function (e) { return e.id; }));
    }
    // Administrators always land on Details (settings, time and retakes); others go to marking first.
    function openExam(id) { open(id, isAdmin ? "details" : counts[id] && counts[id].mark ? "submissions" : "details"); }
    function wireLines(scope) {
      scope.querySelectorAll("[data-row-open]").forEach(function (b) {
        b.onclick = function () { openExam(b.dataset.rowOpen); };
        // Start fetching the moment a pointer or finger reaches the exam, before the click lands.
        var early = function () { if (!EXCACHE[b.dataset.rowOpen]) getExam(b.dataset.rowOpen); };
        b.addEventListener("pointerenter", early, { once: true }); b.addEventListener("touchstart", early, { once: true, passive: true }); b.addEventListener("focus", early, { once: true });
      });
    }
    // On wide screens the exam list stays beside the open exam, so switching exams is one click.
    function drawSide() {
      var box = root.querySelector("[data-xmside]"); if (!box || !current) return;
      var list = exams.filter(matches);
      if (!list.some(function (e) { return e.id === current.id; })) list = [current].concat(list);
      box.innerHTML = '<label class="xm-search"><span class="sr-only">Search exams</span><input class="in" type="search" data-sq placeholder="Find an exam" autocomplete="off" value="' + esc(filt.q) + '"></label>' +
        '<ul class="xm-list xm-list-side">' + list.map(function (e) { return examLine(e, e.id === current.id); }).join("") + "</ul>";
      var ul = box.querySelector("ul"); bindSearch(box.querySelector("[data-sq]"), ul, null); wireLines(box);
    }
    // Text for "Copy sign-in details for all": the exam, when it starts and finishes, how long
    // each candidate has, then one line per candidate with their sign-in details and times.
    function signInText() {
      var e = current, opens = e.opens_at ? fmt(e.opens_at) : (e.status === "draft" ? "As soon as the exam is published" : "Open now"),
        closes = e.closes_at ? fmt(e.closes_at) : "No closing time set", mins = String(e.duration_minutes) + " minutes";
      return "Exam: " + e.title + (e.course_code ? " (" + cname(e.course_code) + ")" : "") +
        "\nStarts: " + opens + "\nFinishes (closing time): " + closes + "\nTime allowed once started: " + mins +
        "\nStart any time between the start and finish times. Once you start, you have " + mins + " and your answers are submitted automatically when the time runs out." +
        "\nExam Portal: " + portalUrl + "\n\n" +
        CAND.map(function (c) { return c.full_name + " · email: " + c.email + " · password: " + c.candidate_ref + " (or the one they chose) · starts: " + (e.opens_at ? fmt(e.opens_at) : "when published") + " · finishes: " + (e.closes_at ? fmt(e.closes_at) : "no closing time") + " · " + mins; }).join("\n");
    }
    function copy(text, msg) { if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast(msg); }, function () { window.prompt("Copy this:", text); }); else window.prompt("Copy this:", text); }
    async function newExam() {
      var r = await sb.from("portal_exams").insert({ title: "Untitled exam", duration_minutes: 60, course_code: courses.length === 1 ? courses[0].code : null, intake_id: curIntake || null }).select().single();
      if (fail(r, "Could not create the exam.")) return;
      exams.unshift(r.data); open(r.data.id, "details");
    }

    // Intakes for the exam form. The current intake is the default for new exams (migration 081).
    async function ensureIntakes() {
      if (intakes.length) return;
      var ir = await sb.from("intakes").select("id,label,year,month,is_active,archived_at").order("year", { ascending: false }).order("month", { ascending: false });
      intakes = ir.error ? [] : (ir.data || []);
      var ci = await sb.rpc("portal_current_intake"); curIntake = ci.error ? (intakes[0] && intakes[0].id) || null : ci.data;
    }
    // ---------------- one exam ----------------
    // Each exam's data is kept in memory (never in browser storage: it holds candidates' details).
    // An exam seen before opens at once from that copy and is refreshed quietly; exams in the
    // list are fetched in the background, so most exams open instantly the first time too.
    function getExam(id, courseCode) {
      if (INFLIGHT[id]) return INFLIGHT[id];
      var row = exams.filter(function (x) { return x.id === id; })[0] || (EXCACHE[id] && EXCACHE[id].current) || {};
      // An exam past its closing time is closed first (and candidates still sitting it submitted),
      // so what is shown is already the closed exam. Otherwise closing runs alongside the reads.
      var due = row.status === "published" && row.closes_at && Date.parse(row.closes_at) <= Date.now();
      var code = courseCode || row.course_code || "";
      var p = (async function () {
        var close = sb.rpc("portal_exam_close_expired", { p_exam: id });
        if (due) await close;
        var res = await Promise.all([
          sb.from("portal_exams").select("*").eq("id", id).single(),
          sb.from("portal_exam_questions").select("*").eq("exam_id", id).order("position").order("created_at"),
          sb.from("portal_exam_candidates").select("*").eq("exam_id", id).order("full_name"),
          sb.from("portal_exam_attempts").select("*").eq("exam_id", id),
          code ? sb.rpc("portal_exam_course_roster", { p_course: code }) : Promise.resolve({ data: null }),
          ensureIntakes(), close
        ]);
        if (res.slice(0, 4).some(function (x) { return x.error; }) || !res[0].data) return null;
        var d = { current: res[0].data, Q: res[1].data || [], CAND: res[2].data || [], ATT: res[3].data || [], CROSTER: null, at: Date.now() };
        // Students enrolled on the exam's course (approved, not deferred), for one-click registration.
        var rr = res[4];
        if (d.current.course_code && d.current.course_code !== code) rr = await sb.rpc("portal_exam_course_roster", { p_course: d.current.course_code });
        if (d.current.course_code && rr && !rr.error && Array.isArray(rr.data)) d.CROSTER = rr.data;
        EXCACHE[id] = d;
        return d;
      })();
      INFLIGHT[id] = p;
      p.then(function () { delete INFLIGHT[id]; }, function () { delete INFLIGHT[id]; });
      return p;
    }
    // Quietly fetch exams that are likely to be opened next (shown in the list, not yet in memory).
    var warmTimer = 0;
    function warm(ids) {
      clearTimeout(warmTimer);
      var todo = ids.filter(function (id) { return !EXCACHE[id] && !INFLIGHT[id]; }).slice(0, window.AHLater && !window.AHLater.spare() ? 0 : 3);
      (function next() {
        if (!todo.length || document.hidden || navigator.onLine === false) return;
        warmTimer = setTimeout(function () { getExam(todo.shift()).then(next, next); }, 400);
      })();
    }
    function useExam(d) { current = d.current; Q = d.Q; CAND = d.CAND; ATT = d.ATT; CROSTER = d.CROSTER; }
    // While an exam not yet in memory loads, its frame (title and tabs) appears at once.
    function skeleton(id) {
      var row = exams.filter(function (x) { return x.id === id; })[0] || {};
      root.innerHTML = '<div class="xm-split"><aside class="xm-side" aria-label="All exams" data-xmside></aside><div class="xm-main" aria-busy="true">' +
        '<div class="xm-bar"><button class="btn g s xm-back" type="button" data-back>← All exams</button><div class="xm-bar-title"><h1>' + esc(row.title || "Opening exam") + "</h1>" + (row.status ? pill(row.status) : "") + "</div>" +
        '<p class="sub xm-bar-meta">' + (row.course_code ? esc(cname(row.course_code)) : "&nbsp;") + "</p></div>" +
        '<div class="xm-tabs xm-tabs-exam" role="tablist" aria-label="Exam sections">' + ["Details", "Questions", "Candidates", "Submissions"].map(function (t) { return '<button type="button" role="tab" disabled aria-selected="false">' + t + "</button>"; }).join("") + "</div>" +
        '<div class="xm-skel" role="status"><span class="sr-only">Opening the exam…</span><i></i><i></i><i></i></div></div></div>';
      root.querySelector("[data-back]").onclick = loadList;
      var saved = current; current = row.id ? row : { id: id }; screen = "opening"; drawSide(); current = saved;
    }
    var pending = null;
    async function open(id, which, quiet) {
      var same = current && current.id === id && screen === "exam";
      tab = which || tab || "details";
      var cached = EXCACHE[id], shown = same;
      if (!same && !quiet) {
        pending = id;
        if (cached) { useExam(cached); renderExam(); shown = true; }
        else skeleton(id);
      }
      var beforeExam = shown ? fp([current, Q, CAND, ATT, CROSTER]) : "";
      // After an action on this exam, always read it again; otherwise reuse a fetch in progress.
      if (same && !quiet) delete INFLIGHT[id];
      var d = await getExam(id);
      if (!quiet) { if (pending !== id && !same) return; pending = null; }
      if (!d) {
        if (quiet || shown) return;
        toast("Could not load the exam.", 1); return loadList();
      }
      if (screen !== "exam" && screen !== "opening") return;
      if (screen === "exam" && current && current.id !== id) return;
      if (shown && fp([d.current, d.Q, d.CAND, d.ATT, d.CROSTER]) === beforeExam) return;
      // Someone working on the open exam (typing, a dialog) keeps what they see; the next quiet
      // refresh shows the new data once they are done.
      if (shown && !same && window.AHRefresh && !window.AHRefresh.idle(root)) return;
      if (shown && quiet && window.AHRefresh && !window.AHRefresh.idle(root)) return;
      useExam(d);
      if (shown) return keep(renderExam);
      renderExam();
    }
    function locked() { return ATT.length > 0 || adminOnly(); }
    // Once an exam is published (or closed) only an administrator can change it (migration 084).
    // Tutors and coordinators keep Questions (read only) and Submissions, and are asked to
    // contact an administrator for any correction.
    function adminOnly() { return !isAdmin && current && current.status !== "draft"; }
    // The questions decide the total; a paper or practical exam without questions uses the total set under Details.
    function totalMarks() { return num(current.draw && Q.length ? window.AHExamBank.plan(current.draw, Q).marks : Q.length || !current.paper_total ? Q.reduce(function (n, q) { return n + Number(q.marks || 0); }, 0) : current.paper_total); }
    var MODES = { online: "Online", paper: "On paper", practical: "Practical" };
    function offline() { return !!current && !!current.exam_mode && current.exam_mode !== "online"; }
    function paperMarks(focus) { window.AHPaperMarks.open({ sb: sb, toast: toast, exam: current, questions: current.draw ? [] : Q, candidates: CAND, attempts: ATT, max: Number(totalMarks()), focus: focus, done: function () { open(current.id, "submissions"); } }); }
    function renderExam() {
      screen = "exam"; remember(); if (hallNow) { hallNow.stop(); hallNow = null; }
      var e = current, toMark = ATT.filter(function (a) { return a.status === "submitted" || (a.status !== "in_progress" && a.needs_marking); }).length;
      var tabs = [["details", "Details"], ["questions", "Questions (" + Q.length + ")"], ["candidates", "Candidates (" + CAND.length + ")"], ["submissions", "Submissions (" + ATT.filter(function (a) { return a.status !== "in_progress"; }).length + ")" + (toMark ? " · " + toMark + " to mark" : "")]];
      if (e.status === "published" && !offline() && window.AHExamHall) tabs.push(["hall", "Exam hall"]); else if (tab === "hall") tab = "submissions";
      if (adminOnly()) { tabs = tabs.filter(function (t) { return t[0] !== "details" && t[0] !== "candidates"; }); if (tab === "details" || tab === "candidates") tab = "submissions"; }
      var more = [];
      if (e.status === "published") more.push('<button class="btn g" type="button" data-copy-link>Copy portal link</button>');
      if (e.status !== "draft" && !ATT.length && !adminOnly()) more.push('<button class="btn g" type="button" data-status="draft">Back to draft</button>');
      if (!ATT.length && !adminOnly() && (mode === "coordinator" || e.created_by === userId)) more.push('<button class="btn r" type="button" data-delete>Delete exam</button>');
      var toMarkN = toMark, notice = adminOnly() ? '<div class="notice i xm-adminonly" role="note"><b>This exam is ' + (e.status === "closed" ? "closed" : "published") + ".</b> Only an administrator can now change its details, questions, candidates or status. If anything needs correcting, contact an administrator. You can still mark submissions and finish marking.</div>" :
        locked() ? '<div class="notice w">Candidates have started this exam, so questions and the time allowed are locked. You can still update instructions and the closing time, add candidates and mark submissions.' + (isAdmin ? " As an administrator you can also use <b>Extend time</b>." : "") + "</div>" :
        e.status === "published" && offline() ? '<div class="notice s">Published. This exam is taken ' + (e.exam_mode === "paper" ? "on paper" : "as a practical") + '. When it is over, open <b>Submissions</b> and press <b>Enter marks</b>.</div>' :
        e.status === "published" ? '<div class="notice s">Published. Candidates sit it at <b>' + esc(portalUrl.replace(/^https?:\/\//, "")) + "</b> with their email address and ID" + (e.opens_at ? " from " + esc(fmt(e.opens_at)) : "") + (e.closes_at ? " until " + esc(fmt(e.closes_at)) : "") + ".</div>" : "";
      root.innerHTML = '<div class="xm-split"><aside class="xm-side" aria-label="All exams" data-xmside></aside><div class="xm-main">' +
        '<div class="xm-bar"><button class="btn g s xm-back" type="button" data-back>← All exams</button>' +
        '<div class="xm-bar-title"><h1>' + esc(e.title) + "</h1>" + pill(e.status) + "</div>" +
        '<p class="sub xm-bar-meta">' + (e.course_code ? esc(cname(e.course_code)) + " · " : "") + (e.intake_id ? esc(iname(e.intake_id)) + " intake · " : '<b class="xm-warn">No intake chosen</b> · ') + (offline() ? "<b>" + MODES[e.exam_mode] + "</b> · " : "") + esc(e.duration_minutes) + " min · " + Q.length + " questions · " + totalMarks() + " marks" + (e.created_by_name ? " · set by " + (e.created_by === userId ? "you" : esc(e.created_by_name)) : "") + "</p>" +
        '<div class="row xm-bar-actions">' + (e.status === "draft" ? '<button class="btn" type="button" data-status="published">Publish exam</button>' : "") +
        (e.status === "published" && !adminOnly() ? '<button class="btn g" type="button" data-status="closed">Close exam</button>' : "") +
        (e.status === "closed" && !adminOnly() ? '<button class="btn g" type="button" data-status="published">Reopen</button>' : "") +
        (isAdmin && e.status !== "draft" ? '<button class="btn g" type="button" data-extend>Extend time</button>' : "") +
        (more.length ? '<details class="xm-more"><summary class="btn g">More</summary><div class="xm-more-menu">' + more.join("") + "</div></details>" : "") + "</div></div>" +
        '<div class="xm-tabs xm-tabs-exam" role="tablist" aria-label="Exam sections">' + tabs.map(function (t) { var n = /\((\d+)\)/.exec(t[1]); return '<button type="button" role="tab" aria-selected="' + (t[0] === tab) + '" data-tab="' + t[0] + '">' + esc(t[1].replace(/ \(\d+\).*/, "")) + (n ? ' <span class="xm-n">' + n[1] + "</span>" : "") + (t[0] === "submissions" && toMarkN ? ' <span class="xm-n warn" title="To mark">' + toMarkN + " to mark</span>" : "") + "</button>"; }).join("") + "</div>" +
        notice + '<div class="xm-body" role="tabpanel"></div></div></div>';
      drawSide();
      root.querySelector("[data-back]").onclick = loadList;
      root.querySelectorAll("[data-tab]").forEach(function (b) { b.onclick = function () { tab = b.dataset.tab; renderExam(); showTabTop(); }; });
      // Keep the chosen tab in view in the tab strip.
      var tb = root.querySelector(".xm-tabs-exam"), on = tb && tb.querySelector('[aria-selected="true"]');
      if (on && tb.scrollWidth > tb.clientWidth) tb.scrollLeft = on.offsetLeft - 12;
      root.querySelectorAll("[data-status]").forEach(function (b) { b.onclick = function () { setStatus(b.dataset.status); }; });
      var cl = root.querySelector("[data-copy-link]"); if (cl) cl.onclick = function () { copy(portalUrl, "Exam Portal link copied."); };
      var del = root.querySelector("[data-delete]"); if (del) del.onclick = removeExam;
      var ext = root.querySelector("[data-extend]"); if (ext) ext.onclick = function () { extendDialog(null, null); };
      var body = root.querySelector(".xm-body");
      ({ details: details, questions: questions, candidates: candidates, submissions: submissions, hall: hall })[tab](body);
    }
    // After switching tabs further down the page, start the new tab just under the (sticky) tabs.
    function showTabTop() {
      var bd = root.querySelector(".xm-body"), tb = root.querySelector(".xm-tabs-exam"); if (!bd || !tb) return;
      var gap = tb.getBoundingClientRect().bottom + 8;
      if (bd.getBoundingClientRect().top < gap) window.scrollBy(0, bd.getBoundingClientRect().top - gap);
    }
    async function setStatus(s) {
      var msg = { published: offline() ? "Publish this exam? Candidates see it in their exam list, and you can enter marks after they take it." + (isAdmin ? "" : "\n\nAfter publishing, only an administrator can change its details, questions or candidates.") : "Publish this exam? Registered candidates will be able to sit it" + (current.opens_at ? " from " + fmt(current.opens_at) : " immediately") + "." + (isAdmin ? "" : "\n\nAfter publishing, only an administrator can change its details, questions or candidates. Check everything first."), closed: "Close this exam? Candidates who have not started will no longer be able to sit it.", draft: "Return this exam to draft? It will be hidden from candidates." }[s];
      if (!window.confirm(msg)) return;
      var r = await sb.rpc("portal_exam_set_status", { p_exam: current.id, p_status: s });
      if (fail(r)) return; toast(s === "published" ? "Exam published." : s === "closed" ? "Exam closed." : "Exam returned to draft."); open(current.id, tab);
    }
    async function removeExam() {
      if (!window.confirm("Delete “" + current.title + "” with its questions and candidates? This cannot be undone.")) return;
      var r = await sb.from("portal_exams").delete().eq("id", current.id); if (fail(r)) return; toast("Exam deleted."); var gone = current.id; delete EXCACHE[gone]; exams = exams.filter(function (x) { return x.id !== gone; }); loadList();
    }

    // ---------------- exam hall (js/exam-hall.js) ----------------
    var hallNow = null;
    function hall(body) { if (hallNow) hallNow.stop(); hallNow = window.AHExamHall.mount({ root: body, sb: sb, toast: toast, esc: esc, exam: current, fmt: fmt }); }
    // ---------------- details ----------------
    function details(body) {
      var e = current, types = e.allowed_file_types || [];
      var courseOpts = '<option value="">Not linked to a course</option>' + courses.map(function (c) { return '<option value="' + esc(c.code) + '"' + (c.code === e.course_code ? " selected" : "") + ">" + esc(c.name) + " (" + esc(c.code) + ")</option>"; }).join("");
      var sitting = ATT.filter(function (a) { return a.status === "in_progress"; }).length, selfDone = ATT.filter(function (a) { return a.status !== "in_progress" && !a.auto_submitted && a.integrity_decision !== "void"; }).length;
      var adminBar = isAdmin ? '<section class="panel xm-adminbar" aria-label="Administrator controls"><div><h3>Administrator controls</h3><p class="sub">' +
        (e.closes_at ? "Closes " + esc(fmt(e.closes_at)) : "No closing time") + " · " + esc(e.duration_minutes) + " minutes allowed · " + sitting + " sitting now · retakes allowed: " + esc(e.retakes_allowed || 0) +
        '</p><details class="xm-adminhelp"><summary>How to change times and retakes</summary><p class="sub">Update any setting below and press Save. Use <b>Extend time</b> to move the closing time, add minutes for candidates sitting now, or lengthen the time allowed after candidates have started. Retakes for individual candidates are under <b>Submissions</b> → <b>Enable retake</b>' + (selfDone ? " (candidates who submitted themselves need a recorded reason)" : "") + '.</p></details></div>' +
        '<div class="row"><button class="btn g" type="button" data-extend-admin>Extend time</button><button class="btn g" type="button" data-goto-subs>Submissions and retakes</button></div></section>' : "";
      body.innerHTML = adminBar + '<form class="panel xm-form" data-details novalidate><div class="xm-grid">' +
        '<label class="f xm-wide">Exam title<input class="in" name="title" required maxlength="200" value="' + esc(e.title) + '"></label>' +
        '<label class="f">Course<select class="in" name="course_code">' + courseOpts + "</select></label>" +
        '<label class="f">Intake<select class="in" name="intake_id" required><option value="">Choose the intake</option>' + intakes.filter(function (i) { return !i.archived_at || i.id === e.intake_id; }).map(function (i) { return '<option value="' + esc(i.id) + '"' + (i.id === (e.intake_id || "") ? " selected" : "") + ">" + esc(i.label) + (i.id === curIntake ? " (current)" : "") + "</option>"; }).join("") + '</select><small class="sub">Candidates and results are linked to this intake.</small></label>' +
        '<label class="f">How it is taken<select class="in" name="exam_mode"' + (locked() ? " disabled" : "") + ">" + [["online", "Online, on the Exam Portal"], ["paper", "On paper"], ["practical", "Practical"]].map(function (x) { return '<option value="' + x[0] + '"' + ((e.exam_mode || "online") === x[0] ? " selected" : "") + ">" + x[1] + "</option>"; }).join("") + '</select><small class="sub">Marking and results are the same for all three.</small></label>' +
        '<label class="f" data-offline>Total marks<input class="in" name="paper_total" type="number" min="1" max="1000" step="0.5" value="' + esc(e.paper_total == null ? "" : e.paper_total) + '"' + (locked() ? " disabled" : "") + '><small class="sub">' + (Q.length ? "Your questions add up to " + totalMarks() + ", and that total is used." : "Needed when you do not add the questions here.") + "</small></label>" +
        '<label class="f">Time allowed (minutes)<input class="in" name="duration_minutes" type="number" min="1" max="600" required value="' + esc(e.duration_minutes) + '"' + (locked() ? " disabled" : "") + "></label>" +
        '<label class="f">Opens (optional)<input class="in" name="opens_at" type="datetime-local" value="' + esc(local(e.opens_at)) + '"></label>' +
        '<label class="f">Closes (optional)<input class="in" name="closes_at" type="datetime-local" value="' + esc(local(e.closes_at)) + '"></label>' +
        '<label class="f xm-wide">Instructions shown before and during the exam<textarea class="in" name="instructions" rows="4" maxlength="8000" placeholder="e.g. Answer all questions. Show your working for calculations.">' + esc(e.instructions || "") + "</textarea></label>" +
        '<label class="f xm-wide">Requirements (what candidates need before they start)<textarea class="in" name="requirements" rows="3" maxlength="4000" placeholder="e.g. Calculator, scale ruler, a scanned copy of your site sketch.">' + esc(e.requirements || "") + "</textarea></label>" +
        '<fieldset class="xm-wide xm-box" data-online><legend>Document upload</legend><label class="xm-check"><input type="checkbox" name="document_required"' + (e.document_required ? " checked" : "") + "> Candidates must upload a document before submitting</label>" +
        '<label class="f">What to upload<input class="in" name="document_instructions" maxlength="2000" value="' + esc(e.document_instructions || "") + '" placeholder="e.g. Upload your floor plan drawing as a PDF."></label>' +
        '<div class="f">Accepted file types<div class="xm-types">' + FILE_TYPES.map(function (t) { return '<label class="xm-check"><input type="checkbox" name="ft" value="' + t + '"' + (types.indexOf(t) >= 0 ? " checked" : "") + "> " + t.toUpperCase() + "</label>"; }).join("") + "</div></div>" +
        '<label class="f">Largest file (MB)<input class="in" name="max_file_mb" type="number" min="1" max="25" value="' + esc(e.max_file_mb) + '"></label></fieldset>' +
        '<fieldset class="xm-wide xm-box"><legend>Options</legend><label class="xm-check" data-online><input type="checkbox" name="shuffle_questions"' + (e.shuffle_questions ? " checked" : "") + (locked() ? " disabled" : "") + "> Show questions in a different order for each candidate</label>" +
        '<label class="xm-check" data-online><input type="checkbox" name="shuffle_options"' + (e.shuffle_options ? " checked" : "") + (locked() ? " disabled" : "") + "> Show answer options in a different order for each candidate (options such as “All of the above” stay where they are)</label>" +
        '<label class="f" data-online>Exam screen<select class="in" name="layout"><option value="single"' + (e.layout !== "all" ? " selected" : "") + '>One question at a time, with Previous, Next and Mark for review</option><option value="all"' + (e.layout === "all" ? " selected" : "") + ">All questions on one page</option></select></label>" +
        '<label class="f" data-online>If a connection drops at the end, accept answers for<select class="in" name="late_minutes">' + [0, 5, 10, 15, 30, 60].map(function (n) { return '<option value="' + n + '"' + (Number(e.late_minutes == null ? 10 : e.late_minutes) === n ? " selected" : "") + ">" + (n ? n + " minutes after time" : "Never: only what was saved in time") + "</option>"; }).join("") + '</select><small class="sub">The page locks when time runs out. Answers that arrive late are marked so you can see them.</small></label>' +
        '<label class="f" data-online>Marks for a wrong choice<select class="in" name="wrong_mark"' + (locked() ? " disabled" : "") + ">" + [[0, "Nothing is taken off"], [0.25, "Take off a quarter of the question's marks"], [0.333, "Take off a third of the question's marks"], [0.5, "Take off half of the question's marks"], [1, "Take off the question's full marks"]].map(function (n) { return '<option value="' + n[0] + '"' + (Number(e.wrong_mark || 0) === n[0] ? " selected" : "") + ">" + n[1] + "</option>"; }).join("") + '</select><small class="sub">For multiple choice and true or false. An unanswered question loses nothing, the exam never goes below 0, and candidates are told before they start.</small></label>' +
        '<label class="f">Pass mark (optional, out of ' + totalMarks() + ')<input class="in" name="pass_mark" type="number" min="0" step="0.5" value="' + esc(e.pass_mark == null ? "" : e.pass_mark) + '"></label></fieldset>' +
        '<label class="xm-check xm-wide"><input type="checkbox" name="public_listing"' + (e.public_listing !== false ? " checked" : "") + '> Show this exam on the public schedule at /exams (title, course and times only; no names or questions)</label>' +
        '<fieldset class="xm-wide xm-box" data-online><legend>Supervision (proctoring)</legend><label class="xm-check"><input type="checkbox" name="proctoring_enabled"' + (e.proctoring_enabled !== false ? " checked" : "") + (locked() ? " disabled" : "") + "> Supervise this exam: warn candidates who switch tabs, leave full screen, look away, talk or leave the camera view</label>" +
        '<label class="xm-check"><input type="checkbox" name="require_camera"' + (e.require_camera !== false ? " checked" : "") + (locked() ? " disabled" : "") + "> Require camera and microphone, with an equipment check (camera, microphone, background noise, sound) before the exam starts</label>" +
        '<label class="f">Warning limit<select class="in" name="max_warnings"' + (locked() ? " disabled" : "") + ">" + [0, 1, 2, 3, 4, 5].map(function (n) { return '<option value="' + n + '"' + (Number(e.max_warnings == null ? 2 : e.max_warnings) === n ? " selected" : "") + ">" + (n ? n + " warning" + (n > 1 ? "s" : "") : "No warnings: act on the first incident") + "</option>"; }).join("") + "</select></label>" +
        '<label class="f">When the limit is passed<select class="in" name="warning_action"><option value="flag"' + (e.warning_action !== "submit" ? " selected" : "") + '>Keep counting and flag the attempt (the exam continues)</option><option value="submit"' + (e.warning_action === "submit" ? " selected" : "") + ">Submit the exam automatically</option></select></label>" +
        '<p class="sub">Nothing is recorded or uploaded. Each warning is logged with its time so you can review it when marking. Flagged attempts are highlighted in Submissions.</p></fieldset>' +
        '<fieldset class="xm-wide xm-box" data-online><legend>Attempts and retakes</legend><div class="xm-grid">' +
        '<label class="f">Retakes allowed<select class="in" name="retakes_allowed">' + [0, 1, 2, 3, 4, 5].map(function (n) { return '<option value="' + n + '"' + (Number(e.retakes_allowed || 0) === n ? " selected" : "") + ">" + (n ? n + " retake" + (n > 1 ? "s" : "") + " (" + (n + 1) + " attempts in total)" : "No retakes (one attempt)") + "</option>"; }).join("") + "</select></label>" +
        '<label class="f">A retake starts with<select class="in" name="retake_mode"><option value="fresh"' + (e.retake_mode !== "continue" ? " selected" : "") + '>Empty answers (start afresh)</option><option value="continue"' + (e.retake_mode === "continue" ? " selected" : "") + ">The previous attempt's answers and document</option></select></label>" +
        '<label class="f">Result that counts<select class="in" name="retake_policy"><option value="highest"' + (e.retake_policy !== "latest" ? " selected" : "") + '>Highest marked attempt</option><option value="latest"' + (e.retake_policy === "latest" ? " selected" : "") + ">Latest attempt</option></select></label></div>" +
        '<p class="sub">Retakes are available when an attempt was submitted automatically (time ran out or supervision) or voided in a marking decision. If a candidate submits the exam themselves, only an administrator can grant a retake, with a recorded reason. Retakes can only be started between the opening and closing times. To reopen an exam, set a later closing time and publish it again; you can also allow one candidate an extra attempt from the Candidates tab. Every attempt submits automatically when its time runs out, even if the candidate closes the page. If an attempt was submitted without the required document, the retake always keeps the earlier answers so the candidate only needs to upload the document.</p></fieldset>' +
        '<label class="xm-check xm-wide" data-online><input type="checkbox" name="all_required"' + (e.all_required ? " checked" : "") + '> Every question must be answered before the candidate can submit (otherwise only questions marked <b>Required</b>). Automatic submissions still go through.</label>' +
        '</div><div class="row"><button class="btn" type="submit">Save details</button></div></form>';
      // Settings that only matter online are hidden for paper and practical exams, and the other way round.
      var ms = body.querySelector('[name="exam_mode"]'), modeSync = function () { var on = ms.value === "online"; body.querySelectorAll("[data-online]").forEach(function (x) { x.hidden = !on; }); body.querySelectorAll("[data-offline]").forEach(function (x) { x.hidden = on; }); };
      ms.onchange = modeSync; modeSync();
      var xa = body.querySelector("[data-extend-admin]"); if (xa) xa.onclick = function () { extendDialog(null, null); };
      var gs = body.querySelector("[data-goto-subs]"); if (gs) gs.onclick = function () { tab = "submissions"; renderExam(); };
      body.querySelector("[data-details]").onsubmit = async function (ev) {
        ev.preventDefault(); var f = ev.target, g = function (n) { return f.elements[n]; };
        var title = g("title").value.trim(); if (title.length < 3) return toast("Enter an exam title of at least 3 characters.", 1);
        var opens = iso(g("opens_at").value), closes = iso(g("closes_at").value);
        if (opens && closes && Date.parse(closes) <= Date.parse(opens)) return toast("The closing time must be after the opening time.", 1);
        var ft = [].slice.call(f.querySelectorAll('input[name="ft"]:checked')).map(function (x) { return x.value; });
        if (g("document_required").checked && !ft.length) return toast("Choose at least one accepted file type.", 1);
        if (!g("intake_id").value) return toast("Choose the intake this exam belongs to.", 1);
        var patch = { title: title, course_code: g("course_code").value || null, intake_id: g("intake_id").value, opens_at: opens, closes_at: closes, instructions: g("instructions").value.trim() || null, requirements: g("requirements").value.trim() || null,
          document_required: g("document_required").checked, document_instructions: g("document_instructions").value.trim() || null, allowed_file_types: ft.length ? ft : ["pdf"],
          max_file_mb: Math.min(25, Math.max(1, Number(g("max_file_mb").value) || 10)), show_score_on_submit: false, pass_mark: g("pass_mark").value === "" ? null : Number(g("pass_mark").value) };
        if (g("public_listing")) patch.public_listing = g("public_listing").checked;
        patch.retakes_allowed = Number(g("retakes_allowed").value) || 0; patch.retake_policy = g("retake_policy").value; patch.warning_action = g("warning_action").value; patch.retake_mode = g("retake_mode").value; patch.all_required = g("all_required").checked; patch.layout = g("layout").value; patch.late_minutes = Number(g("late_minutes").value);
        var asked = g("exam_mode").value, totalNow = Number(g("paper_total").value);
        if (!locked() && asked !== "online" && !Q.length && !(totalNow >= 1 && totalNow <= 1000)) return toast("Enter the total marks for this exam.", 1);
        if (asked !== "online") { patch.document_required = false; if (!locked()) patch.draw = null; }
        if (!locked() && asked === "online" && Number(g("wrong_mark").value) && patch.all_required) return toast("Candidates must be able to leave a question empty when wrong answers lose marks. Untick “every question is required”, or take nothing off.", 1);
        if (!locked()) { patch.exam_mode = asked; patch.wrong_mark = asked === "online" ? Number(g("wrong_mark").value) : 0; patch.paper_total = asked !== "online" && totalNow ? totalNow : null; patch.duration_minutes = Math.min(600, Math.max(1, Number(g("duration_minutes").value) || 60)); patch.shuffle_questions = g("shuffle_questions").checked; patch.shuffle_options = g("shuffle_options").checked;
          patch.proctoring_enabled = g("proctoring_enabled").checked; patch.require_camera = g("require_camera").checked; patch.max_warnings = Number(g("max_warnings").value); }
        var r = await sb.from("portal_exams").update(patch).eq("id", current.id).select().single(); if (fail(r)) return;
        current = r.data; toast("Exam details saved."); renderExam();
      };
    }

    // ---------------- questions ----------------
    // Pictures are private. They are drawn empty and filled with short-lived links once the page is on screen.
    var PICS = "exam-question-images", PICURL = {};
    function picHtml(q) { return q.image_path ? '<figure class="xm-pic"><img data-pic="' + esc(q.image_path) + '" alt="' + esc(q.image_alt || "") + '"' + (PICURL[q.image_path] ? ' src="' + esc(PICURL[q.image_path]) + '"' : "") + "></figure>" : ""; }
    async function loadPics(box) {
      var els = [].slice.call(box.querySelectorAll("[data-pic]")), need = els.map(function (x) { return x.dataset.pic; }).filter(function (p, i, a) { return !PICURL[p] && a.indexOf(p) === i; });
      if (need.length) { var r = await sb.storage.from(PICS).createSignedUrls(need, 3600); (r.data || []).forEach(function (x) { if (x.signedUrl) { PICURL[x.path] = x.signedUrl; setTimeout(function () { delete PICURL[x.path]; }, 3000000); } }); }
      els.forEach(function (x) { if (PICURL[x.dataset.pic]) x.src = PICURL[x.dataset.pic]; else x.closest("figure").textContent = "The picture could not be loaded."; });
    }
    function qForm(q, bank, topics) {
      q = q || { kind: "single", prompt: "", options: [], correct: null, marks: 1 };
      var opts = (q.options || []).join("\n"), corr = q.kind === "short" ? (q.correct || []).join("\n") : (q.correct || []).map(function (i) { return i + 1; }).join(", ");
      return '<form class="panel xm-qform" data-qform="' + (q.id || "") + '"><div class="xm-grid">' +
        '<label class="f">Question type<select class="in" name="kind">' + Object.keys(KINDS).map(function (k) { return '<option value="' + k + '"' + (k === q.kind ? " selected" : "") + ">" + KINDS[k] + "</option>"; }).join("") + "</select></label>" +
        '<label class="f">Marks<input class="in" name="marks" type="number" min="0.5" max="1000" step="0.5" value="' + esc(q.marks) + '"></label>' +
        '<label class="f">Topic (optional)<input class="in" name="topic" maxlength="80" list="xmTopics" autocomplete="off" value="' + esc(q.topic || "") + '" placeholder="e.g. Walls and doors"></label><datalist id="xmTopics">' + (topics || Q.map(function (x) { return x.topic; }).filter(function (t, i, a) { return t && a.indexOf(t) === i; })).map(function (t) { return '<option value="' + esc(t) + '"></option>'; }).join("") + "</datalist>" +
        '<label class="f">Difficulty (optional)<select class="in" name="difficulty">' + [["", "Not set"], ["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]].map(function (d) { return '<option value="' + d[0] + '"' + (d[0] === (q.difficulty || "") ? " selected" : "") + ">" + d[1] + "</option>"; }).join("") + "</select></label>" +
        (bank ? "" : '<label class="xm-check"><input type="checkbox" name="required"' + (q.required ? " checked" : "") + (current.all_required ? " checked disabled" : "") + "> Required: the candidate must answer this question before submitting" + (current.all_required ? " (every question is required for this exam)" : "") + "</label>") +
        '<label class="f xm-wide">Question<textarea class="in" name="prompt" rows="3" maxlength="5000" required>' + esc(q.prompt) + "</textarea></label>" +
        '<label class="f xm-wide" data-show="choice">Options (one per line)<textarea class="in" name="options" rows="4" placeholder="Option A&#10;Option B&#10;Option C">' + esc(opts) + "</textarea></label>" +
        '<label class="f xm-wide" data-show="correct">Correct option number(s)<input class="in" name="correct" placeholder="e.g. 2 (or 1, 3 for several answers)" value="' + esc(q.kind === "short" ? "" : corr) + '"></label>' +
        '<label class="f xm-wide" data-show="short">Accepted answers (one per line, optional; leave empty to mark by hand)<textarea class="in" name="accepted" rows="2">' + esc(q.kind === "short" ? corr : "") + "</textarea></label>" +
        '<p class="sub xm-wide" data-show="essay">Essay answers are marked by the tutor or coordinator in Submissions.</p>' +
        '<label class="xm-check xm-wide" data-show="order"><input type="checkbox" name="keep_order"' + (q.keep_order ? " checked" : "") + "> Always keep the options in this order</label>" +
        '<fieldset class="xm-wide xm-box xm-picbox"><legend>Picture (optional)</legend>' + (q.image_path ? '<div data-picnow>' + picHtml(q) + '<button class="btn g s" type="button" data-picoff>Remove picture</button></div>' : "") +
        '<label class="f">' + (q.image_path ? "Replace with another picture" : "Choose a picture") + '<input class="in" type="file" name="image" accept="image/png,image/jpeg,image/webp"><small class="sub">PNG, JPG or WebP, up to 3 MB. Candidates can make it larger.</small></label>' +
        '<label class="f">Describe the picture<input class="in" name="image_alt" maxlength="300" value="' + esc(q.image_alt || "") + '" placeholder="e.g. Ground floor plan with two bedrooms"><small class="sub">Read aloud to candidates who cannot see it. Do not give away the answer.</small></label></fieldset>' +
        '</div><div class="row"><button class="btn s" type="submit">' + (q.id ? "Save question" : "Add question") + '</button><button class="btn g s" type="button" data-cancel>Cancel</button></div></form>';
    }
    // bank: { course, list } when the question belongs to the question bank instead of this exam.
    function wireQForm(form, done, bank) {
      var kind = form.elements.kind;
      var sync = function () { var k = kind.value; form.querySelectorAll("[data-show]").forEach(function (el) { var s = el.dataset.show; el.hidden = !((s === "choice" && (k === "single" || k === "multiple")) || (s === "correct" && k !== "short" && k !== "essay") || (s === "short" && k === "short") || (s === "essay" && k === "essay") || (s === "order" && (k === "single" || k === "multiple"))); }); var c = form.elements.correct; if (c) c.placeholder = k === "true_false" ? "1 for True, 2 for False" : k === "multiple" ? "e.g. 1, 3" : "e.g. 2"; };
      kind.onchange = sync; sync();
      form.querySelector("[data-cancel]").onclick = function () { done(false); };
      var off = form.querySelector("[data-picoff]"), dropPic = false; if (off) off.onclick = function () { dropPic = true; form.querySelector("[data-picnow]").remove(); };
      loadPics(form);
      form.onsubmit = async function (ev) {
        ev.preventDefault();
        var k = kind.value, prompt = form.elements.prompt.value.trim(), marks = Number(form.elements.marks.value);
        if (!prompt) return toast("Enter the question.", 1);
        if (!(marks > 0)) return toast("Enter the marks for this question.", 1);
        var options = k === "true_false" ? ["True", "False"] : (k === "single" || k === "multiple") ? form.elements.options.value.split(/\n/).map(function (s) { return s.trim(); }).filter(Boolean) : [];
        if ((k === "single" || k === "multiple") && options.length < 2) return toast("Add at least two options, one per line.", 1);
        var correct = null;
        if (k === "single" || k === "multiple" || k === "true_false") {
          var nums = form.elements.correct.value.split(/[\s,;]+/).filter(Boolean).map(Number);
          if (!nums.length || nums.some(function (n) { return !Number.isInteger(n) || n < 1 || n > options.length; })) return toast("Enter the correct option number" + (k === "multiple" ? "s" : "") + " between 1 and " + options.length + ".", 1);
          if (k !== "multiple" && nums.length > 1) return toast("This question type has one correct answer.", 1);
          correct = nums.map(function (n) { return n - 1; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
        } else if (k === "short") {
          var acc = form.elements.accepted.value.split(/\n/).map(function (s) { return s.trim(); }).filter(Boolean); correct = acc.length ? acc : null;
        }
        var row = { kind: k, prompt: prompt, options: options, correct: correct, marks: marks, required: !!(form.elements.required && form.elements.required.checked && !form.elements.required.disabled) }, id = form.dataset.qform, r;
        row.keep_order = form.elements.keep_order.checked; row.image_alt = form.elements.image_alt.value.trim() || null; row.topic = form.elements.topic.value.trim().replace(/\s+/g, " ") || null; row.difficulty = form.elements.difficulty.value || null; if (bank) delete row.required;
        var pic = form.elements.image.files[0], was = ((bank ? bank.list : Q).filter(function (q) { return q.id === id; })[0] || {}).image_path || null, now_ = dropPic ? null : was;
        if (pic) {
          var ext = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" }[pic.type];
          if (!ext) return toast("Choose a PNG, JPG or WebP picture.", 1); if (pic.size > 3145728) return toast("The picture must be smaller than 3 MB.", 1);
          now_ = (bank ? "bank/" + bank.course : current.id) + "/" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + "." + ext;
          var up = await sb.storage.from(PICS).upload(now_, pic, { contentType: pic.type }); if (fail(up, "The picture could not be uploaded.")) return;
        }
        if (now_ && !row.image_alt) return toast("Describe the picture in a few words.", 1);
        row.image_path = now_; if (!now_) row.image_alt = null;
        if (bank) r = id ? await sb.from("portal_question_bank").update(row).eq("id", id) : await sb.from("portal_question_bank").insert(Object.assign({ course_code: bank.course }, row));
        else if (id) r = await sb.from("portal_exam_questions").update(row).eq("id", id);
        else { row.exam_id = current.id; row.position = Q.length ? Math.max.apply(null, Q.map(function (q) { return q.position || 0; })) + 1 : 1; r = await sb.from("portal_exam_questions").insert(row); }
        if (bank && r.error && r.error.code === "23505") return toast("This question is already in the bank for this course.", 1);
        if (fail(r)) return; if (was && was !== now_) sb.storage.from(PICS).remove([was]).catch(function () { /* an unused picture is harmless */ });
        toast(id ? "Question saved." : "Question added."); done(true);
      };
    }
    function questions(body) {
      var lock = locked();
      body.innerHTML = '<div class="row xm-toolbar">' + (lock ? "" : '<button class="btn" type="button" data-addq>Add question</button><button class="btn g" type="button" data-frombank>Add from question bank</button><button class="btn g" type="button" data-importq>Import from spreadsheet</button><input type="file" data-qfile accept=".csv,.xlsx" hidden>') +
        '<span class="sub">Total: <b>' + totalMarks() + " marks</b> " + (current.draw ? "for each candidate, from " : "across ") + Q.length + " question" + (Q.length === 1 ? "" : "s") + ".</span>" + (Q.length ? '<button class="btn g s" type="button" data-tobank>Save to question bank</button>' : "") + "</div>" + '<div data-draw></div>' +
        (lock ? "" : '<details class="panel xm-template"><summary><b>Bulk upload questions</b> · download the template</summary><p class="sub">Fill in one question per row, then use <b>Import from spreadsheet</b>. You will see a preview that checks every row before anything is saved.</p><div class="row"><a class="btn g s" href="templates/AHCT_Exam_Questions_Template.xlsx" download>Download Excel template (.xlsx)</a><a class="btn g s" href="templates/AHCT_Exam_Questions_Template.csv" download>Download CSV template</a></div><table class="xm-cols"><tbody><tr><th>Question</th><td>The question text.</td></tr><tr><th>Type</th><td><code>single</code>, <code>multiple</code>, <code>true_false</code>, <code>short</code> or <code>essay</code>.</td></tr><tr><th>Options</th><td>For single and multiple: 2–12 options separated by <code>|</code>, e.g. <code>Elevation|Floor plan|Section</code>.</td></tr><tr><th>Correct</th><td>single: option number (<code>2</code>) · multiple: <code>1|3</code> · true_false: <code>True</code> or <code>False</code> · short: accepted answers separated by <code>|</code> (leave empty to mark by hand) · essay: leave empty.</td></tr><tr><th>Marks</th><td>Marks for the question, e.g. <code>2</code> or <code>2.5</code>.</td></tr><tr><th>Topic, Difficulty</th><td>Optional. Any topic name, and <code>easy</code>, <code>medium</code> or <code>hard</code>. Used by the question bank and random questions.</td></tr></tbody></table></details>') +
        '<div data-qnew></div><div class="xm-qlist">' + (Q.length ? Q.map(function (q, i) {
          var ans = q.kind === "short" ? (q.correct ? "Accepts: " + q.correct.join(" / ") : "Marked by hand") : q.kind === "essay" ? "Marked by hand" : (q.correct || []).map(function (c) { return (c + 1) + ". " + (q.options[c] || ""); }).join(" · ");
          return '<article class="item xm-q" data-q="' + q.id + '"><div class="hd"><div><small class="pill info">' + esc(KINDS[q.kind]) + '</small> <small class="pill none">' + num(q.marks) + ' marks</small>' + (q.required || current.all_required ? ' <small class="pill warn">Required</small>' : ' <small class="pill none">Optional</small>') + (q.topic ? ' <small class="pill none">' + esc(q.topic) + "</small>" : "") + (q.difficulty ? ' <small class="pill none">' + window.AHExamBank.levels[q.difficulty] + "</small>" : "") + '<p class="xm-qtext"><b>' + (i + 1) + ".</b> " + esc(q.prompt) + "</p>" + picHtml(q) +
            (q.options && q.options.length && q.kind !== "true_false" ? '<ol class="xm-opts">' + q.options.map(function (op, k) { return "<li" + ((q.correct || []).indexOf(k) >= 0 ? ' class="is-right"' : "") + ">" + esc(op) + "</li>"; }).join("") + "</ol>" : "") +
            '<p class="sub">Answer: ' + esc(ans) + "</p></div>" + (lock ? "" : '<div class="row"><button class="btn g s" type="button" data-editq>Edit</button><button class="btn g s" type="button" data-up' + (i ? "" : " disabled") + ' aria-label="Move up">↑</button><button class="btn g s" type="button" data-down' + (i < Q.length - 1 ? "" : " disabled") + ' aria-label="Move down">↓</button><button class="btn r s" type="button" data-delq>Delete</button></div>') + "</div></article>";
        }).join("") : '<div class="notice i">No questions yet. Add questions one by one or import a spreadsheet.</div>') + "</div>";
      loadPics(body);
      if (Q.length && window.AHExamBank) window.AHExamBank.draw({ box: body.querySelector("[data-draw]"), exam: current, questions: Q, sb: sb, toast: toast, esc: esc, lock: lock, done: function (row) { current = row; renderExam(); } });
      var tb = body.querySelector("[data-tobank]"); if (tb) tb.onclick = async function () { tb.disabled = true; await window.AHExamBank.save({ sb: sb, toast: toast, exam: current, questions: Q }); tb.disabled = false; };
      if (lock) return;
      body.querySelector("[data-frombank]").onclick = function () { bankOpen({ exam: current, questions: Q, done: function () { open(current.id, "questions"); } }); };
      var holder = body.querySelector("[data-qnew]"), reload = function (changed) { if (changed) open(current.id, "questions"); else holder.innerHTML = ""; };
      body.querySelector("[data-addq]").onclick = function () { holder.innerHTML = qForm(); wireQForm(holder.querySelector("form"), reload); holder.querySelector("textarea").focus(); };
      var file = body.querySelector("[data-qfile]"); body.querySelector("[data-importq]").onclick = function () { file.click(); }; file.onchange = function () { if (file.files[0]) importQuestions(file.files[0]); };
      body.querySelectorAll("[data-q]").forEach(function (card) {
        var q = Q.filter(function (x) { return x.id === card.dataset.q; })[0];
        card.querySelector("[data-editq]").onclick = function () { card.innerHTML = qForm(q); wireQForm(card.querySelector("form"), function (changed) { if (changed) open(current.id, "questions"); else renderExam(); }); };
        card.querySelector("[data-delq]").onclick = async function () { if (!window.confirm("Delete this question?")) return; var r = await sb.from("portal_exam_questions").delete().eq("id", q.id); if (fail(r)) return; if (q.image_path) sb.storage.from(PICS).remove([q.image_path]).catch(function () { /* an unused picture is harmless */ }); open(current.id, "questions"); };
        card.querySelector("[data-up]").onclick = function () { move(q, -1); }; card.querySelector("[data-down]").onclick = function () { move(q, 1); };
      });
    }
    async function move(q, dir) {
      var i = Q.indexOf(q), j = i + dir; if (j < 0 || j >= Q.length) return;
      var order = Q.slice(); order[i] = Q[j]; order[j] = q;
      var rs = await Promise.all(order.map(function (x, k) { return sb.from("portal_exam_questions").update({ position: k + 1 }).eq("id", x.id); }));
      if (!rs.some(function (r) { return fail(r); })) open(current.id, "questions");
    }
    function parseCsv(t) { var rows = [], row = [], f = "", q = false; for (var i = 0; i < t.length; i++) { var c = t[i]; if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; } else if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; } else f += c; } if (f !== "" || row.length) { row.push(f); rows.push(row); } return rows.filter(function (r) { return r.some(function (x) { return String(x).trim(); }); }); }
    async function readSheet(file, sheet) { return window.readXlsxFile ? window.readXlsxFile(file, { sheet: sheet }) : null; }
    async function readRows(file) {
      var grid = /\.csv$/i.test(file.name) ? parseCsv(await file.text()) : window.readXlsxFile ? await window.readXlsxFile(file) : null;
      if (!grid) throw new Error("Excel files cannot be read on this page. Save the sheet as CSV and import that.");
      var keys = (grid[0] || []).map(function (h) { return String(h == null ? "" : h).trim().toLowerCase(); });
      return grid.slice(1).map(function (a) { var r = {}; keys.forEach(function (k, i) { r[k] = a[i] == null ? "" : String(a[i]).trim(); }); return r; });
    }
    // Register a person as a student from the exam manager: category, then courses, then intake.
    // The application goes to Applicants for admission review; approval issues the student ID,
    // the admission letter and the sign-in for the Exam Portal and the Student Portal (migration 087).
    // Staff who may add students directly (admin dashboard) go to that page instead, with the details filled in (V20.27).
    var REGOPT = null, regLabel = o.addStudent ? "Add student" : "Register student";
    async function registerStudent(p) {
      if (o.addStudent) { var w = String(p.name || "").trim().split(/\s+/); return o.addStudent({ first: w.length > 1 ? w.slice(0, -1).join(" ") : w[0], last: w.length > 1 ? w[w.length - 1] : "", email: p.email || "", course: current.course_code || "" }); }
      if (!REGOPT) { var o2 = await sb.rpc("internal_registration_options"); if (fail(o2)) return; REGOPT = o2.data || { courses: [], intakes: [] }; }
      var cats = []; REGOPT.courses.forEach(function (c) { if (cats.indexOf(c.category) < 0) cats.push(c.category); });
      var examCourse = REGOPT.courses.filter(function (c) { return c.code === current.course_code; })[0], cat = examCourse ? examCourse.category : cats[0] || "";
      var m = document.createElement("div"); m.className = "mdl";
      m.innerHTML = '<form class="mbox xm-reg" role="dialog" aria-modal="true" aria-labelledby="xmRegTitle" novalidate><h3 id="xmRegTitle">Register student</h3>' +
        '<p class="sub">The registration goes to <b>Applicants</b> for a coordinator, registrar or administrator to approve. On approval the student receives their student ID and admission letter; the ID is then their password for both the Exam Portal and the Student Portal.</p>' +
        '<ol class="xm-steps"><li><b>1</b> Category</li><li><b>2</b> Courses</li><li><b>3</b> Intake and details</li></ol>' +
        '<fieldset class="xm-step"><legend>1. Category</legend><div class="xm-chips" data-cats>' + cats.map(function (c) { return '<button type="button" class="xm-chip' + (c === cat ? " is-on" : "") + '" data-cat="' + esc(c) + '" aria-pressed="' + (c === cat) + '">' + esc(c) + "</button>"; }).join("") + "</div></fieldset>" +
        '<fieldset class="xm-step"><legend>2. Courses</legend><div class="xm-reg-courses" data-courses></div></fieldset>' +
        '<fieldset class="xm-step"><legend>3. Intake and details</legend><div class="xm-grid"><label class="f">Intake<select class="in" name="intake" required>' +
          REGOPT.intakes.map(function (i) { return '<option value="' + esc(i.id) + '"' + (i.id === current.intake_id ? " selected" : "") + ">" + esc(i.label) + "</option>"; }).join("") + "</select></label>" +
          '<label class="f">Full name<input class="in" name="name" maxlength="160" required value="' + esc(p.name || "") + '"></label>' +
          '<label class="f">Email address<input class="in" name="email" type="email" maxlength="254" required value="' + esc(p.email || "") + '"></label>' +
          '<label class="f">Phone (optional)<input class="in" name="phone" type="tel" maxlength="30"></label></div></fieldset>' +
        '<p class="acc-err" role="alert" hidden></p><div class="row"><button class="btn" type="submit">Register and send for approval</button><button class="btn g" type="button" data-x>Cancel</button></div></form>';
      document.body.appendChild(m);
      var f = m.querySelector("form"), err = m.querySelector(".acc-err");
      var drawCourses = function () {
        var list = REGOPT.courses.filter(function (c) { return c.category === cat; });
        m.querySelector("[data-courses]").innerHTML = list.length ? list.map(function (c) {
          return '<label class="xm-check"><input type="checkbox" name="course" value="' + esc(c.code) + '"' + (c.code === current.course_code ? " checked" : "") + "> " + esc(c.name) + (c.fee_ngn ? ' <small class="sub">₦' + Number(c.fee_ngn).toLocaleString() + "</small>" : "") + "</label>";
        }).join("") : '<p class="sub">No active courses in this category.</p>';
      };
      drawCourses();
      m.querySelectorAll("[data-cat]").forEach(function (b) { b.onclick = function () { cat = b.dataset.cat; m.querySelectorAll("[data-cat]").forEach(function (x) { x.classList.toggle("is-on", x === b); x.setAttribute("aria-pressed", x === b ? "true" : "false"); }); drawCourses(); }; });
      m.querySelector("[data-x]").onclick = function () { m.remove(); };
      f.onsubmit = async function (ev) {
        ev.preventDefault(); err.hidden = true;
        var courses = [].slice.call(f.querySelectorAll('[name="course"]:checked')).map(function (x) { return x.value; });
        var say = function (t) { err.textContent = t; err.hidden = false; };
        if (!courses.length) return say("Choose at least one course.");
        if (f.elements.name.value.trim().length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(f.elements.email.value.trim())) return say("Enter the full name and a valid email address.");
        if (!f.elements.intake.value) return say("Choose the intake.");
        var btn = f.querySelector('[type="submit"]'); btn.disabled = true; btn.textContent = "Registering…";
        var r = await sb.functions.invoke("exam-portal", { body: { action: "register_student", exam_id: current.id, name: f.elements.name.value, email: f.elements.email.value, phone: f.elements.phone.value, category: cat, courses: courses, intake_id: f.elements.intake.value } });
        var msg = r.error ? ((r.data && r.data.error) || (r.error.context && await r.error.context.json().then(function (j) { return j.error; }).catch(function () { return ""; })) || r.error.message) : "";
        if (msg) { btn.disabled = false; btn.textContent = "Register and send for approval"; return say(msg); }
        m.remove(); toast("Registered. The application is now under Applicants. When admission is approved, the student signs in with their email address and their new student ID as the password.");
        open(current.id, "candidates");
      };
    }
    function bankOpen(x) { window.AHExamBank.open(Object.assign({ sb: sb, toast: toast, esc: esc, kinds: KINDS, courses: courses, picHtml: picHtml, loadPics: loadPics, qForm: qForm, wireQForm: wireQForm, importQuestions: importQuestions }, x)); }
    async function importQuestions(file, bank) {
      var rows; try { rows = await readRows(file); } catch (e) { return toast(e.message || "Could not read that file.", 1); }
      if (!rows.length) return toast("The file has no question rows under the heading row.", 1);
      var checked = checkRows(rows), good = checked.filter(function (c) { return !c.problem; }), bad = checked.filter(function (c) { return c.problem; });
      var m = document.createElement("div"); m.className = "mdl";
      m.innerHTML = '<div class="mbox xm-preview" role="dialog" aria-modal="true" aria-labelledby="xmPrevTitle"><h3 id="xmPrevTitle">Check the questions before importing</h3>' +
        '<p class="sub">' + esc(file.name) + " · " + checked.length + " row" + (checked.length === 1 ? "" : "s") + (rows.length > 300 ? " (only the first 300 are read)" : "") + ". <b>" + good.length + "</b> ready, <b>" + bad.length + "</b> with problems" + (good.length ? " · " + num(good.reduce(function (n, c) { return n + c.row.marks; }, 0)) + " marks" : "") + ".</p>" +
        (bad.length ? '<div class="notice w">Rows with problems are skipped. Fix them in the spreadsheet and import it again if you need them.</div>' : "") +
        '<div class="tw xm-preview-table"><table class="rt"><thead><tr><th>Row</th><th>Question</th><th>Type</th><th>Answer</th><th>Marks</th><th>Check</th></tr></thead><tbody>' + checked.map(function (c) {
          var r = c.row, ans = r.kind === "essay" ? "Marked by hand" : r.kind === "short" ? (r.correct ? r.correct.join(" / ") : "Marked by hand") : (r.correct || []).map(function (k) { return r.options[k]; }).join(" · ");
          return '<tr class="' + (c.problem ? "xm-bad" : "") + '"><td data-l="Row">' + c.line + '</td><td data-l="Question">' + esc(r.prompt.slice(0, 160)) + (r.options.length && r.kind !== "true_false" ? "<br><small>" + esc(r.options.join(" | ").slice(0, 160)) + "</small>" : "") +
            '</td><td data-l="Type">' + esc(KINDS[r.kind] || r.kind) + '</td><td data-l="Answer">' + esc(c.problem ? "" : ans) + '</td><td data-l="Marks">' + esc(num(r.marks)) + '</td><td data-l="Check">' + (c.problem ? '<span class="pill bad">' + esc(c.problem) + "</span>" : '<span class="pill ok">Ready</span>') + "</td></tr>";
        }).join("") + '</tbody></table></div><div class="row"><button class="btn" type="button" data-go' + (good.length ? "" : " disabled") + ">Import " + good.length + " question" + (good.length === 1 ? "" : "s") + '</button><button class="btn g" type="button" data-cancel>Cancel</button></div></div>';
      document.body.appendChild(m);
      m.querySelector("[data-cancel]").onclick = function () { m.remove(); };
      var go = m.querySelector("[data-go]");
      go.onclick = async function () {
        go.disabled = true; go.textContent = "Importing…";
        if (bank) {
          var b = await sb.from("portal_question_bank").upsert(good.map(function (c) { var x = Object.assign({ course_code: bank.course }, c.row); delete x.required; return x; }).filter(function (x, i, a) { return a.findIndex(function (y) { return y.kind === x.kind && y.prompt.toLowerCase() === x.prompt.toLowerCase() && y.options.join("|") === x.options.join("|"); }) === i; }), { onConflict: "course_code,fingerprint", ignoreDuplicates: true }).select("id");
          m.remove(); if (fail(b)) return; var k = (b.data || []).length; toast(k + " question" + (k === 1 ? "" : "s") + " added to the bank" + (good.length > k ? "; " + (good.length - k) + " already there" : "") + "."); return bank.done();
        }
        var startPos = Q.length ? Math.max.apply(null, Q.map(function (q) { return q.position || 0; })) : 0;
        var r = await sb.from("portal_exam_questions").insert(good.map(function (c, i) { return Object.assign({ exam_id: current.id, position: startPos + i + 1 }, c.row); }));
        m.remove(); if (fail(r)) return;
        toast(good.length + " question" + (good.length > 1 ? "s" : "") + " imported" + (bad.length ? "; " + bad.length + " row" + (bad.length > 1 ? "s" : "") + " skipped" : "") + "."); open(current.id, "questions");
      };
      (good.length ? go : m.querySelector("[data-cancel]")).focus();
    }

    // ---------------- candidates ----------------
    function candidates(body) {
      // Latest (or live) attempt per candidate, and how many attempts each has used (migration 082).
      var started = {}, tries = {}; ATT.forEach(function (a) { tries[a.candidate_id] = (tries[a.candidate_id] || 0) + 1; var p = started[a.candidate_id];
        if (!p || a.status === "in_progress" || (p.status !== "in_progress" && (a.attempt_no || 1) > (p.attempt_no || 1))) started[a.candidate_id] = a; });
      var allowedFor = function (c) { return 1 + Number(current.retakes_allowed || 0) + Number(c.extra_attempts || 0); };
      var rosterFor = (CROSTER || roster).filter(function (r) { return r.email && (!current.course_code || r.course_code === current.course_code) && (!current.intake_id || !r.intake_label || r.intake_label === iname(current.intake_id)) && !CAND.some(function (x) { return x.email === String(r.email).toLowerCase(); }); });
      var addHtml = '<details class="panel xm-addpanel" data-addpanel' + (!CAND.length || place.addOpen ? " open" : "") + '><summary><span class="btn">Add candidates</span><span class="sub">Find students, enter one candidate, or add many at once</span></summary><p class="sub">Only <b>admitted students' + (current.course_code ? ' on ' + esc(cname(current.course_code)) : '') + '</b> can be added. They sign in with their Student Portal email and password, which is the student ID until they change it.</p>' +
        '<div class="xm-find"><label class="f">Find a person in Student Hub records<input class="in" type="search" data-find maxlength="80" autocomplete="off" placeholder="Name, email or student ID (searches every exam, application and student)"></label>' +
        '<div class="xm-chips" role="group" aria-label="Filter people">' + [["all", "All"], ["students", "Registered students"], ["on_course", "On this course"], ["applicants", "Applicants"], ["not_registered", "Not registered"], ["on_exam", "Already on this exam"]].map(function (f, k) {
          return '<button type="button" class="xm-chip' + (k ? "" : " is-on") + '" data-filter="' + f[0] + '" aria-pressed="' + (k ? "false" : "true") + '">' + f[1] + ' <span data-fcount="' + f[0] + '"></span></button>'; }).join("") + "</div>" +
        '<div class="xm-find-list" data-findlist aria-live="polite"></div></div>' +
        '<p class="sub xm-or">Or enter the student\'s details:</p>' + '<form class="xm-grid xm-cand" data-cand novalidate><label class="f">Full name<input class="in" name="name" maxlength="160" autocomplete="off" required></label><label class="f">Email address<input class="in" name="email" type="email" maxlength="254" autocomplete="off" required></label><label class="f">Student ID<input class="in" name="ref" maxlength="64" autocomplete="off" required></label><div class="f"><span>&nbsp;</span><button class="btn" type="submit">Add</button></div></form>' +
        '<details class="xm-bulk"><summary>Add many at once</summary><p class="sub">Paste one candidate per line as <b>Name, Email, ID</b> (or copy three columns from a spreadsheet).</p><textarea class="in" rows="5" data-bulk placeholder="Ada Obi, ada@example.com, AHS-001"></textarea><div class="row"><button class="btn g" type="button" data-bulkgo>Add candidates</button>' +
        (rosterFor.length ? '<button class="btn g" type="button" data-roster>Add ' + rosterFor.length + " enrolled student" + (rosterFor.length > 1 ? "s" : "") + (current.course_code ? " on " + esc(cname(current.course_code)) : "") + "</button>" : "") + "</div></details></details>";
      body.innerHTML = (CAND.length ? '<div class="row xm-toolbar xm-candbar"><b>' + CAND.length + ' candidate' + (CAND.length === 1 ? "" : "s") + '</b><label class="xm-search"><span class="sr-only">Search candidates</span><input class="in" type="search" data-candq placeholder="Search name, email or ID" autocomplete="off"></label><button class="btn g s" type="button" data-copyall>Copy sign-in details for all</button></div>' + addHtml + '<div class="tw"><table class="rt" data-candtable><thead><tr><th>Name</th><th>Email</th><th>ID</th><th>Student record</th><th>Status</th><th></th></tr></thead><tbody>' + CAND.map(function (c) {
          var a = started[c.id], used = tries[c.id] || 0, allow = allowedFor(c), st = !a ? '<span class="pill none">Not started</span>' : a.status === "in_progress" ? '<span class="pill info">Sitting now</span>' : a.absent ? '<span class="pill none">Absent</span>' : a.status === "graded" ? '<span class="pill ok">Marked</span>' : '<span class="pill wait">Submitted</span>';
          return '<tr data-find="' + esc(((c.full_name || "") + " " + c.email + " " + c.candidate_ref).toLowerCase()) + '"><td data-l="Name">' + esc(c.full_name) + '</td><td data-l="Email">' + esc(c.email) + '</td><td data-l="ID"><code>' + esc(c.candidate_ref) + '</code></td><td data-l="Student record">' + enrolBadge(c) + '</td><td data-l="Status">' + st + (used ? '<br><small class="sub">Attempt ' + used + " of " + allow + "</small>" : "") + "</td><td>" + (a && a.status !== "in_progress" && current.document_required && !a.document_path ? '<span class="pill bad">Document missing</span> ' : "") + retakeCell(c, a, used, allow) + ((c.enrolment || "external") === "external" ? '<button class="btn s" type="button" data-regc="' + c.id + '">' + regLabel + '</button> ' : "") + ((!a && current.status === "draft") || (o.isAdmin && !(a && a.status === "in_progress")) ? '<button class="btn r s" type="button" data-rmc="' + c.id + '" data-rmc-started="' + (a ? 1 : 0) + '">Remove</button>' : "") + "</td></tr>";
        }).join("") + "</tbody></table></div>" : '<div class="notice i">No candidates yet. The exam can be published once at least one candidate is registered.</div>' + addHtml);
      // A shortcut to put the record right, for staff who may do it.
      var fixBtn = function (why, email, name) {
        if (why === "not_student" || why === "not registered as a student") return '<button class="btn s" type="button" data-fix="student" data-fix-email="' + esc(email) + '" data-fix-name="' + esc(name || "") + '">' + regLabel + "</button>";
        return (why === "not_on_course" || why === "not on this course") && o.addCourse ? '<button class="btn s" type="button" data-fix="course" data-fix-email="' + esc(email) + '">Add course</button>' : "";
      };
      var wireFix = function (box) { box.querySelectorAll("[data-fix]").forEach(function (b) { b.onclick = function () { if (b.dataset.fix === "student") registerStudent({ name: b.dataset.fixName, email: b.dataset.fixEmail }); else o.addCourse(b.dataset.fixEmail); }; }); };
      var add = async function (list) {
        var rows = [], bad = 0, seen = {};
        list.forEach(function (c) {
          var email = String(c.email || "").trim().toLowerCase(), name = String(c.name || "").trim(), ref = String(c.ref || "").trim();
          if (name.length < 2 || !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email) || ref.length < 2 || seen[email] || CAND.some(function (x) { return x.email === email; })) { bad++; return; }
          seen[email] = 1; rows.push({ exam_id: current.id, full_name: name, email: email, candidate_ref: ref });
        });
        if (!rows.length) return toast("No new candidates to add. Check the details" + (bad ? "; duplicates and incomplete rows were skipped" : "") + ".", 1);
        // Each candidate is checked on email AND student ID, and must be an admitted student of the course (migration 112).
        toast("Checking " + rows.length + " candidate" + (rows.length > 1 ? "s" : "") + " against student records…");
        var out = [];
        for (var i = 0; i < rows.length; i += 50) {
          var r = await sb.functions.invoke("exam-portal", { body: { action: "add_candidates", exam_id: current.id, candidates: rows.slice(i, i + 50).map(function (x) { return { name: x.full_name, email: x.email, ref: x.candidate_ref }; }) } });
          if (r.error || !r.data || !Array.isArray(r.data.results)) {
            var msg = (r.data && r.data.error) || "";
            if (!msg && r.error && r.error.context && r.error.context.json) { try { msg = (await r.error.context.json()).error; } catch (_) {} }
            return toast(msg || "Candidates could not be added. Please try again.", 1);
          }
          out = out.concat(r.data.results);
        }
        var ok = out.filter(function (x) { return x.ok; }), no = out.filter(function (x) { return !x.ok; });
        var enrolled = ok.filter(function (x) { return x.enrolment === "enrolled"; }).length;
        toast(ok.length + " added (" + enrolled + " enrolled student" + (enrolled === 1 ? "" : "s") + ")" + (no.length ? "; " + no.length + " not added" : "") + (bad ? "; " + bad + " skipped" : "") + ".", no.length ? 1 : 0);
        await open(current.id, "candidates");
        if (no.length) {
          var host = root.querySelector("[data-cand]"); if (host) host.closest(".panel").insertAdjacentHTML("beforeend", '<div class="notice e xm-addfail"><b>Not added:</b><ul>' + no.map(function (x) { return "<li>" + esc(x.name || x.email) + " (" + esc(x.email) + "): " + esc(x.error) + " " + fixBtn(x.problem, x.email, x.name) + "</li>"; }).join("") + "</ul></div>"), wireFix(root);
        }
      };
      var ap = body.querySelector("[data-addpanel]"); if (ap) ap.ontoggle = function () { place.addOpen = ap.open; remember(); };
      var cq = body.querySelector("[data-candq]"); if (cq) cq.oninput = function () { var q = cq.value.trim().toLowerCase(); body.querySelectorAll("[data-candtable] tbody tr[data-find]").forEach(function (tr) { tr.hidden = !!q && tr.dataset.find.indexOf(q) < 0; }); };
      body.querySelector("[data-cand]").onsubmit = function (ev) { ev.preventDefault(); var f = ev.target; add([{ name: f.elements.name.value, email: f.elements.email.value, ref: f.elements.ref.value }]); };
      body.querySelector("[data-bulkgo]").onclick = function () {
        add(body.querySelector("[data-bulk]").value.split(/\n/).map(function (l) { var p = l.split(/\t|,|;/).map(function (s) { return s.trim(); }); if (p.length < 3) return {}; var e = p.findIndex(function (x) { return x.indexOf("@") > 0; }); if (e < 0) return {}; var rest = p.filter(function (_, i) { return i !== e; }); return { name: rest[0], email: p[e], ref: rest[1] }; }));
      };
      // Search every Student Hub record on the server (all exams, applications and students).
      // Filter buttons narrow the list at once; the search box narrows it further.
      var fi = body.querySelector("[data-find]"), fl = body.querySelector("[data-findlist]"), ft = 0, fseq = 0, ffilter = "all";
      var KIND = { student: ["ok", "Registered student"], pending_registration: ["info", "Registered, awaiting admission approval"], applicant: ["wait", "Applicant, not admitted"], not_registered: ["none", "Not registered"] };
      var runFind = async function () {
        var my = ++fseq, q = fi.value.trim();
        if (ffilter === "all" && q.length < 2) { fl.innerHTML = '<p class="sub">Type at least 2 characters, or choose a filter.</p>'; body.querySelectorAll("[data-fcount]").forEach(function (x) { x.textContent = ""; }); return; }
        fl.innerHTML = '<p class="sub">Searching…</p>';
        var r = await sb.rpc("portal_exam_candidate_search", { p_exam: current.id, p_query: q, p_filter: ffilter, p_limit: 30 });
        if (my !== fseq) return;
        if (r.error) { fl.innerHTML = '<p class="sub">' + esc(r.error.message) + "</p>"; return; }
        var d = r.data || {}, hits = d.rows || [], counts = d.counts || {};
        body.querySelectorAll("[data-fcount]").forEach(function (x) { var n = counts[x.dataset.fcount]; x.textContent = n == null ? "" : "(" + n + ")"; });
        fl.innerHTML = hits.length ? '<ul class="xm-find-ul">' + hits.map(function (h, k) {
          var kd = KIND[h.kind] || KIND.not_registered, act;
          if (h.on_exam) act = '<span class="pill ok">On this exam</span>';
          else if (h.kind === "pending_registration") act = '<span class="sub">Waiting for approval</span>';
          else if (h.kind === "not_registered") act = '<button class="btn s" type="button" data-register="' + k + '">' + regLabel + "</button>";
          else if (h.problem) act = '<span class="sub">Cannot be added: ' + esc(h.problem) + "</span> " + fixBtn(h.problem, h.email, h.name);
          else act = h.ref ? '<button class="btn g s" type="button" data-pick="' + k + '">Add</button>' : "";
          return '<li><div class="xm-find-who"><b>' + esc(h.name || h.email) + "</b><small>" + esc(h.email) + (h.ref ? " · <code>" + esc(h.ref) + "</code>" : "") + "</small><small>" +
            '<span class="pill ' + kd[0] + '">' + kd[1] + "</span>" + (h.on_course ? ' <span class="pill ok">On this course</span>' : "") + (h.detail ? " " + esc(h.detail) : "") +
            '</small></div><div class="xm-find-act">' + act + "</div></li>";
        }).join("") + "</ul>" + (d.total > hits.length ? '<p class="sub">Showing ' + hits.length + " of " + d.total + ". Type more to narrow the list.</p>" : "")
          : '<p class="sub">Nobody matches.' + (q ? ' <button class="btn s" type="button" data-register-new>Register "' + esc(q) + '" as a new student</button>' : "") + "</p>";
        wireFix(fl); fl.querySelectorAll("[data-pick]").forEach(function (pb) { pb.onclick = function () { var h = hits[Number(pb.dataset.pick)]; pb.disabled = true; add([{ name: h.name, email: h.email, ref: h.ref }]); }; });
        fl.querySelectorAll("[data-register]").forEach(function (pb) { pb.onclick = function () { var h = hits[Number(pb.dataset.register)]; registerStudent({ name: h.name, email: h.email }); }; });
        var rn = fl.querySelector("[data-register-new]"); if (rn) rn.onclick = function () { registerStudent(/@/.test(q) ? { email: q } : { name: q }); };
      };
      if (fi) {
        fi.oninput = function () { clearTimeout(ft); ft = setTimeout(runFind, 250); };
        body.querySelectorAll("[data-filter]").forEach(function (b) { b.onclick = function () {
          ffilter = b.dataset.filter;
          body.querySelectorAll("[data-filter]").forEach(function (x) { x.classList.toggle("is-on", x === b); x.setAttribute("aria-pressed", x === b ? "true" : "false"); });
          runFind();
        }; });
      }
      body.querySelectorAll("[data-regc]").forEach(function (b) { b.onclick = function () { var c = CAND.filter(function (x) { return x.id === b.dataset.regc; })[0]; if (c) registerStudent({ name: c.full_name, email: c.email }); }; });
      var rb = body.querySelector("[data-roster]"); if (rb) rb.onclick = function () { add(rosterFor.map(function (r) { return { name: r.name, email: r.email, ref: r.student_id || "" }; })); };
      // Sign-in details for every candidate, with the exam's start and finish times.
      var ca = body.querySelector("[data-copyall]"); if (ca) ca.onclick = function () { copy(signInText(), "Sign-in details for " + CAND.length + " candidate" + (CAND.length === 1 ? "" : "s") + " copied, with the exam start and finish times."); };
      body.querySelectorAll("[data-retake]").forEach(function (b) { b.onclick = async function () {
        if (Number(b.dataset.extra) > 5) return toast("A candidate can have at most 5 extra attempts.", 1);
        if (!window.confirm("Allow this candidate one more attempt? They can start it while the exam is open.")) return;
        var r = await sb.rpc("portal_exam_grant_retake", { p_candidate: b.dataset.retake, p_extra: Number(b.dataset.extra) }); if (fail(r)) return;
        toast("Retake allowed (" + r.data.attempts_used + " of " + r.data.attempts_allowed + " attempts used)." + (r.data.window_open ? "" : " The exam is not open: set a later closing time and publish it so the retake can start.")); open(current.id, "candidates"); }; });
      body.querySelectorAll("[data-override]").forEach(function (b) { b.onclick = async function () {
        if (Number(b.dataset.extra) > 5) return toast("A candidate can have at most 5 extra attempts.", 1);
        var why = window.prompt("This candidate submitted the exam themselves. Granting a retake is an administrator decision and is recorded.\n\nGive the reason (for example: submitted by mistake, confirmed with the student):", "");
        if (why === null) return; if (why.trim().length < 5) return toast("Give a short reason (at least 5 characters).", 1);
        var r = await sb.rpc("portal_exam_grant_retake", { p_candidate: b.dataset.override, p_extra: Number(b.dataset.extra), p_reason: why.trim() }); if (fail(r)) return;
        toast("Retake granted and recorded (" + r.data.attempts_used + " of " + r.data.attempts_allowed + " attempts used)." + (r.data.window_open ? "" : " The exam is not open: set a later closing time and publish it so the retake can start.")); open(current.id, "candidates"); }; });
      body.querySelectorAll("[data-rmc]").forEach(function (b) { b.onclick = async function () {
        var started = b.dataset.rmcStarted === "1", reason = null;
        if (started) {
          reason = window.prompt("This candidate has sat the exam. Removing them deletes their attempts, answers, marks and uploaded files for this exam, and they can no longer sign in to it. This cannot be undone.\n\nReason for removing (required):", "");
          if (reason === null) return;
          if (reason.trim().length < 5) { toast("Give a reason of at least 5 characters.", 1); return; }
        } else if (!window.confirm("Remove this candidate from the exam? They will no longer be able to sign in to it.")) return;
        b.disabled = true;
        var r = await sb.rpc("portal_exam_remove_candidate", { p_candidate: b.dataset.rmc, p_reason: reason });
        if (fail(r)) { b.disabled = false; return; }
        var docs = (r.data && r.data.documents) || [];
        if (docs.length) { var sr = await sb.storage.from("exam-submissions").remove(docs); if (sr.error) toast("Candidate removed. Their uploaded files could not all be deleted: " + sr.error.message, 1); }
        toast("Candidate removed" + (r.data && r.data.attempts_removed ? " with " + r.data.attempts_removed + " attempt" + (r.data.attempts_removed > 1 ? "s" : "") : "") + (r.data && r.data.student_record_removed ? ". The student record created only for this exam was removed too." : "."));
        open(current.id, "candidates");
      }; });
    }

    // ---------------- administrator controls (retakes and time) ----------------
    // Enable a retake from Submissions. After an automatic or voided attempt this is a normal
    // retake; after the candidate submitted themselves it is an administrator override and the
    // reason is recorded (portal_exam_grant_retake, migration 082).
    async function adminRetake(c, self) {
      if (!c) return;
      var extra = Number(c.extra_attempts || 0) + 1;
      if (extra > 5) return toast("A candidate can have at most 5 extra attempts.", 1);
      var why = null;
      if (self) {
        why = window.prompt(c.full_name + " submitted this exam themselves. Enabling a retake is an administrator decision and is recorded.\n\nGive the reason (for example: submitted by mistake, confirmed with the student):", "");
        if (why === null) return; if (why.trim().length < 5) return toast("Give a short reason (at least 5 characters).", 1);
      } else if (!window.confirm("Enable a retake for " + c.full_name + "? They can start it while the exam is open.")) return;
      var r = await sb.rpc("portal_exam_grant_retake", { p_candidate: c.id, p_extra: extra, p_reason: why ? why.trim() : null }); if (fail(r)) return;
      var d = r.data || {};
      toast("Retake enabled for " + c.full_name + (d.attempts_allowed ? " (" + d.attempts_used + " of " + d.attempts_allowed + " attempts used)" : "") + "." + (d.window_open === false ? " The exam is not open: extend the closing time so the retake can start." : ""));
      open(current.id, tab);
    }
    // Extend time (administrators): move the closing time, add minutes for candidates sitting
    // now (everyone, or one candidate), or lengthen the time allowed for those who have not
    // started. Calls portal_exam_extend_time (migration 083), which records the reason.
    function extendDialog(c, attempt) {
      var live = ATT.filter(function (a) { return a.status === "in_progress" && Date.parse(a.deadline_at) > Date.now() - 30000; });
      var m = document.createElement("div"); m.className = "mdl";
      m.innerHTML = '<div class="mbox xm-extend" role="dialog" aria-modal="true" aria-labelledby="xmExtTitle"><h3 id="xmExtTitle">Extend time' + (c ? " for " + esc(c.full_name) : "") + '</h3><p class="sub">' + esc(current.title) + (c ? "" : " · " + live.length + " candidate" + (live.length === 1 ? "" : "s") + " sitting now") + "</p>" +
        '<form data-extend novalidate>' +
        (attempt ? '<p>Finishing time now: <b>' + esc(fmt(attempt.deadline_at)) + "</b></p>" :
          '<label class="f">New closing time<input class="in" type="datetime-local" name="closes_at" value="' + esc(local(current.closes_at)) + '"><small class="sub">' + (current.closes_at ? "Currently " + esc(fmt(current.closes_at)) + "." : "No closing time is set.") + " Leave unchanged to keep it.</small></label>" +
          '<label class="f">Time allowed for candidates who have not started (minutes)<input class="in" type="number" name="duration" min="' + esc(current.duration_minutes) + '" max="600" value="' + esc(current.duration_minutes) + '"><small class="sub">Currently ' + esc(current.duration_minutes) + " minutes. It can only go up.</small></label>") +
        '<label class="f">Extra minutes for ' + (attempt ? "this candidate" : "everyone sitting now") + '<input class="in" type="number" name="extra" min="0" max="240" value="' + (attempt ? "10" : "0") + '"' + (!attempt && !live.length ? " disabled" : "") + '><small class="sub">' + (!attempt && !live.length ? "No one is sitting this exam now." : "Their timer updates within a minute.") + "</small></label>" +
        '<label class="f">Reason (recorded)<textarea class="in" name="reason" rows="2" maxlength="500" required placeholder="e.g. Power cut in the exam hall from 10:05 to 10:20."></textarea></label>' +
        '<div class="row"><button class="btn" type="submit">Extend time</button><button class="btn g" type="button" data-x>Cancel</button></div></form></div>';
      document.body.appendChild(m);
      var f = m.querySelector("[data-extend]"), close = function () { m.remove(); };
      m.querySelector("[data-x]").onclick = close; m.addEventListener("click", function (e) { if (e.target === m) close(); });
      f.onsubmit = async function (e) {
        e.preventDefault();
        var v = function (n) { var el = f.elements[n]; return el && !el.disabled ? el.value.trim() : ""; };
        var closes = v("closes_at"), dur = Number(v("duration") || current.duration_minutes), extra = Number(v("extra") || 0), reason = v("reason");
        var closesIso = closes ? new Date(closes).toISOString() : null;
        if (closesIso && current.closes_at && Math.abs(Date.parse(closesIso) - Date.parse(current.closes_at)) < 60000) closesIso = null;
        if (!closesIso && !(extra > 0) && !(dur > Number(current.duration_minutes))) return toast("Choose a later closing time, extra minutes or a longer time allowed.", 1);
        if (reason.length < 5) return toast("Give the reason for the extension.", 1);
        var btn = f.querySelector("[type=submit]"); btn.disabled = true;
        var r = await sb.rpc("portal_exam_extend_time", { p_exam: current.id, p_closes_at: closesIso, p_extra_minutes: extra > 0 ? extra : 0, p_attempt: attempt ? attempt.id : null, p_new_duration: dur > Number(current.duration_minutes) ? dur : null, p_reason: reason });
        btn.disabled = false; if (fail(r)) return;
        var d = r.data || {};
        close(); toast("Time extended." + (d.extended_attempts ? " " + d.extended_attempts + " candidate" + (d.extended_attempts === 1 ? "'s" : "s'") + " finishing time moved." : ""));
        open(current.id, tab);
      };
      (f.elements.closes_at || f.elements.extra).focus();
    }

    // ---------------- submissions & marking ----------------
    // One submission record per candidate. Retakes do not create separate submissions: the
    // record shows the attempt that counts for the result (exam setting: highest marked or
    // latest), says clearly how many times the exam was retaken, and keeps every earlier
    // attempt inside the record as its history (answers, document, score and supervision
    // evidence are kept per attempt so marking and integrity decisions stay traceable).
    function countedAttempt(list) {
      var fin = list.filter(function (a) { return a.status !== "in_progress"; });
      if (!fin.length) return null;
      if (current.retake_policy !== "latest") {
        var marked = fin.filter(function (a) { return a.status === "graded" && !a.needs_marking; });
        if (marked.length) return marked.slice().sort(function (a, b) { return Number(b.final_score || 0) - Number(a.final_score || 0) || (b.attempt_no || 1) - (a.attempt_no || 1); })[0];
      }
      return fin.slice().sort(function (a, b) { return (b.attempt_no || 1) - (a.attempt_no || 1); })[0];
    }
    function records() {
      var by = {};
      ATT.forEach(function (a) { (by[a.candidate_id] = by[a.candidate_id] || []).push(a); });
      return Object.keys(by).map(function (cid) {
        var list = by[cid].slice().sort(function (a, b) { return (a.attempt_no || 1) - (b.attempt_no || 1); });
        var live = list.filter(function (a) { return a.status === "in_progress"; })[0] || null, counted = countedAttempt(list);
        return { cid: cid, list: list, live: live, counted: counted, shown: counted || live, latest: list[list.length - 1], retakes: list.length - 1,
          toMark: list.filter(function (a) { return a.status === "submitted" || (a.status !== "in_progress" && a.needs_marking); }).length };
      }).sort(function (x, y) { return String((y.latest.submitted_at || y.latest.started_at)).localeCompare(String(x.latest.submitted_at || x.latest.started_at)); });
    }
    function howSubmitted(a) {
      if (a.absent) return '<span class="pill none">Absent</span>';
      if (a.mode && a.mode !== "online") return '<span class="pill info">' + (a.mode === "paper" ? "Paper exam" : "Practical exam") + "</span>";
      if (a.status === "in_progress") return '<span class="pill info">Sitting · until ' + esc(fmt(a.deadline_at)) + "</span>";
      return a.auto_submit_reason && !/time ran out/i.test(a.auto_submit_reason) ? '<span class="pill bad">Auto-submitted: supervision</span>' : a.auto_submitted ? '<span class="pill none">Time ran out</span>' : '<span class="pill none">Submitted by the candidate</span>';
    }
    function markState(a) { return a.status === "in_progress" ? "" : a.status === "graded" && !a.needs_marking ? '<span class="pill ok">Marked</span>' : '<span class="pill wait">To mark</span>'; }
    var GOES = "Each mark goes into the Exams part of Course results by itself " + (window.AHGrading && window.AHGrading.inUse().some(function (g) { return g.exams !== window.AHGrading.of().exams; }) ? "" : "(out of " + (window.AHGrading ? window.AHGrading.of().exams : 30) + ")") + ". Students see it when that course result is published.";
    function submissions(body) {
      var byId = {}; CAND.forEach(function (c) { byId[c.id] = c; });
      var R = records(), maxW = Number(current.max_warnings == null ? 2 : current.max_warnings);
      var done = ATT.filter(function (a) { return a.status !== "in_progress"; }), live = ATT.filter(function (a) { return a.status === "in_progress"; });
      var withResult = R.filter(function (r) { return r.counted; });
      var markedRecs = withResult.filter(function (r) { return r.counted.status === "graded" && !r.counted.needs_marking; });
      var marked = done.filter(function (a) { return a.status === "graded" && !a.needs_marking; });
      var avg = markedRecs.length ? num(markedRecs.reduce(function (n, r) { return n + Number(r.counted.final_score || 0); }, 0) / markedRecs.length) : "-";
      var retaken = R.filter(function (r) { return r.retakes > 0; }), totalRetakes = R.reduce(function (n, r) { return n + r.retakes; }, 0);
      var policy = current.retake_policy === "latest" ? "latest attempt" : "highest marked attempt";
      var toMarkAll = R.reduce(function (n, r) { return n + r.toMark; }, 0);
      body.innerHTML = '<div class="xm-kpis" aria-label="Submission figures"><div class="xm-kpi" title="One record per candidate"><b>' + withResult.length + " / " + CAND.length + "</b><span>Submitted</span></div>" +
        '<div class="xm-kpi' + (toMarkAll ? " warn" : "") + '"><b>' + toMarkAll + '</b><span>To mark</span></div><div class="xm-kpi"><b>' + live.length + '</b><span>Sitting now</span></div>' +
        '<div class="xm-kpi" title="Average of marked results"><b>' + avg + (markedRecs.length ? "/" + totalMarks() : "") + '</b><span>Average</span></div>' +
        '<div class="xm-kpi" title="' + esc(totalRetakes ? totalRetakes + " retake" + (totalRetakes === 1 ? "" : "s") + " in total · result uses the " + policy : "No retakes") + '"><b>' + retaken.length + "</b><span>Retaken</span></div></div>" +
        '<div class="panel xm-publish"><div><h3>Marks and results</h3><p class="sub">' + (current.results_published_at ? '<span class="pill ok">Marking finished ' + esc(fmt(current.results_published_at)) + "</span> Candidates see this exam as Marked, without a score. " + GOES : "Press Finish marking when every submission is marked. Candidates then see this exam as Marked, without a score. " + GOES) + "</p></div>" +
        (current.results_published_at ? '<button class="btn g" type="button" data-publish="0">Reopen marking</button>' : '<button class="btn" type="button" data-publish="1"' + (marked.length ? "" : " disabled title=\"Mark at least one submission first\"") + ">Finish marking</button>") + "</div>" +
        '<div class="row xm-toolbar"><button class="btn g s" type="button" data-refresh>Refresh</button>' + (current.status !== "draft" && CAND.length && window.AHPaperMarks ? '<button class="btn' + (offline() ? "" : " g") + ' s" type="button" data-paper>Enter marks</button>' : "") + (done.length ? '<button class="btn g s" type="button" data-csv>Download results (CSV)</button>' : "") + (Q.length && window.AHExamReport && done.some(function (a) { return (a.mode || "online") === "online"; }) ? '<button class="btn g s" type="button" data-report>Question report</button>' : "") + "</div>" +
        (R.length ? '<div class="tw"><table class="rt xm-subs"><thead><tr><th>Candidate</th><th>Submitted</th><th>Document</th><th>Score</th><th>Status</th><th></th></tr></thead><tbody>' +
          R.map(function (r) {
            var c = byId[r.cid] || {}, a = r.shown, flagged = r.list.some(function (x) { return x.proctor_warnings > maxW; });
            var pass = current.pass_mark != null && r.counted && r.counted.status === "graded" && !r.counted.needs_marking ? (Number(r.counted.final_score) >= Number(current.pass_mark) ? ' <span class="pill ok">Pass</span>' : ' <span class="pill bad">Below pass mark</span>') : "";
            var retakeTag = r.retakes ? '<span class="pill info xm-retaken">Retaken ' + r.retakes + " time" + (r.retakes === 1 ? "" : "s") + "</span>" + (r.counted ? '<br><small class="sub">Result: attempt ' + (r.counted.attempt_no || 1) + " of " + r.list.length + " (" + policy + ")</small>" : "") : "";
            var status = (r.live ? '<span class="pill info">' + (r.retakes ? "Sitting retake (attempt " + (r.live.attempt_no || 1) + ")" : "Sitting") + " · until " + esc(fmt(r.live.deadline_at)) + "</span>" + (r.counted ? "<br>" : "") : "") + (r.counted ? markState(r.counted) : "") + (r.toMark && r.counted && !(r.counted.status === "submitted" || r.counted.needs_marking) ? '<br><small class="pill wait">' + r.toMark + " earlier attempt" + (r.toMark === 1 ? "" : "s") + " to mark</small>" : "");
            var history = r.list.length > 1 ? '<tr class="xm-hist-row"><td colspan="6"><details class="xm-history"><summary>Attempt history · ' + r.list.length + " attempts</summary><ol>" + r.list.map(function (x) {
              return '<li class="' + (x === r.counted ? "is-counted" : "") + '"><b>Attempt ' + (x.attempt_no || 1) + "</b>" + (x === r.counted ? ' <span class="pill ok">Counts</span>' : "") + " · " + (x.submitted_at ? esc(fmt(x.submitted_at)) : "started " + esc(fmt(x.started_at))) + " · " + howSubmitted(x) +
                (x.status === "in_progress" ? "" : " · <b>" + num(x.final_score) + "</b> / " + num(x.max_score) + " " + markState(x)) + (x.integrity_decision && DECISIONS[x.integrity_decision] ? ' <span class="pill ' + DECISIONS[x.integrity_decision][1] + '">' + DECISIONS[x.integrity_decision][0] + "</span>" : "") +
                (x.proctor_warnings ? ' <span class="pill ' + (x.proctor_warnings > maxW ? "bad" : "wait") + '">' + x.proctor_warnings + " warning" + (x.proctor_warnings > 1 ? "s" : "") + "</span>" : "") +
                (x.document_path ? ' <button class="xm-doclink" type="button" data-doc="' + esc(x.document_path) + '" data-name="' + esc(x.document_name || "") + '" data-size="' + esc(x.document_size || "") + '" title="Preview">' + esc((x.document_name || "Document").slice(0, 24)) + "</button>" : "") +
                (x.status === "in_progress" ? "" : ' <button class="btn g s" type="button" data-mark="' + x.id + '">' + (x.status === "graded" && !x.needs_marking ? "View" : "Mark") + "</button>") + "</li>";
            }).join("") + "</ol></details></td></tr>" : "";
            return '<tr class="xm-rec' + (flagged ? " xm-flagged" : "") + (r.list.length > 1 ? " has-history" : "") + '"><td data-l="Candidate"><b>' + esc(c.full_name || "") + "</b> " + retakeTag + (flagged ? ' <span class="pill bad">Flagged</span>' : "") + "<br><small>" + esc(c.email || "") + " · " + esc(c.candidate_ref || "") + "</small></td>" +
              '<td data-l="Submitted">' + (a && a.submitted_at ? esc(fmt(a.submitted_at)) + "<br>" + howSubmitted(a) : "-") + (a && a.proctor_warnings ? '<br><small class="pill wait">' + a.proctor_warnings + " warning" + (a.proctor_warnings > 1 ? "s" : "") + "</small>" : "") + "</td>" +
              '<td data-l="Document">' + (a && a.document_path ? '<button class="xm-doclink" type="button" data-doc="' + esc(a.document_path) + '" data-name="' + esc(a.document_name || "") + '" data-size="' + esc(a.document_size || "") + '" title="Preview ' + esc(a.document_name || "document") + '"><span aria-hidden="true">📄</span> ' + esc((a.document_name || "Document").slice(0, 28)) + "</button>" : current.document_required && r.counted ? '<span class="pill bad">Missing</span>' : "-") + "</td>" +
              '<td data-l="Score">' + (r.counted ? "<b>" + num(r.counted.final_score) + "</b> / " + num(r.counted.max_score) + (r.counted.integrity_decision && DECISIONS[r.counted.integrity_decision] ? '<br><span class="pill ' + DECISIONS[r.counted.integrity_decision][1] + '">' + DECISIONS[r.counted.integrity_decision][0] + "</span>" : "") + (r.counted.needs_marking ? "<br><small>Automatic part only</small>" : "") + pass : "-") + "</td>" +
              '<td data-l="Status">' + status + "</td>" +
              '<td class="xm-actions">' + (r.live && isAdmin ? '<button class="btn g s" type="button" data-extend-one="' + r.live.id + '">Extend time</button>' : "") +
              (r.counted ? '<button class="btn s" type="button" data-mark="' + r.counted.id + '">' + (r.counted.status === "graded" && !r.counted.needs_marking ? "View / edit" : "Mark") + "</button>" : "") +
              (isAdmin && !r.live && r.counted && (r.counted.mode || "online") === "online" ? '<button class="btn g s" type="button" data-admin-retake="' + r.cid + '" data-self="' + (r.latest.auto_submitted || r.latest.integrity_decision === "void" ? "0" : "1") + '">Enable retake</button>' : "") + "</td></tr>" + history;
          }).join("") + "</tbody></table></div>" : '<div class="notice i">' + (offline() ? "No marks yet. Press <b>Enter marks</b> after the exam to type or upload them." : "No one has started this exam yet. If some candidates write it on paper, press <b>Enter marks</b>.") + "</div>") + '<div data-marker></div>';
      // Keep each cell's content together on phones (cells are laid out label | value there).
      body.querySelectorAll(".xm-subs td[data-l]").forEach(function (td) { td.innerHTML = '<div class="xm-cell">' + td.innerHTML + "</div>"; });
      body.querySelector("[data-refresh]").onclick = function () { open(current.id, "submissions"); };
      var pm = body.querySelector("[data-paper]"); if (pm) pm.onclick = function () { paperMarks(); };
      var pub = body.querySelector("[data-publish]"); if (pub) pub.onclick = async function () {
        var on = pub.dataset.publish === "1", waiting = withResult.length - markedRecs.length;
        // Anyone without a mark keeps their course result on hold, so they are named first.
        var missing = on ? CAND.filter(function (c) { return !R.some(function (x) { return x.cid === c.id && x.counted; }); }) : [];
        var names = missing.slice(0, 8).map(function (c) { return "• " + c.full_name; }).join("\n") + (missing.length > 8 ? "\n• and " + (missing.length - 8) + " more" : "");
        if (missing.length && !window.confirm(missing.length + " candidate" + (missing.length === 1 ? " has" : "s have") + " no mark yet:\n\n" + names + "\n\nTheir course results stay on hold. If someone did not take the exam, mark them Absent under Enter marks.\n\nFinish anyway?")) return;
        if (!window.confirm(on ? "Finish marking “" + current.title + "”? Candidates will see this exam as Marked. Their marks show when the result of this course is published." + (waiting ? " " + waiting + " submission" + (waiting > 1 ? "s are" : " is") + " still being marked; those show as Marked once you mark them." : "") : "Reopen marking? Candidates will see “Being marked” until you finish again. Marks already in Course results stay there.")) return;
        var r = await sb.rpc("portal_exam_publish_results", { p_exam: current.id, p_publish: on }); if (fail(r)) return;
        toast(on ? "Marking finished." : "Marking reopened."); open(current.id, "submissions");
      };
      var rep = body.querySelector("[data-report]"); if (rep) rep.onclick = function () { window.AHExamReport.open({ questions: Q, attempts: withResult.map(function (r) { return r.counted; }), kinds: KINDS, esc: esc, csv: saveCsv }); };
      var csv = body.querySelector("[data-csv]"); if (csv) csv.onclick = function () { downloadCsv(R, byId); };
      body.querySelectorAll("[data-doc]").forEach(function (b) { b.onclick = function () { openDoc(b.dataset.doc, b.dataset.name, Number(b.dataset.size) || 0); }; });
      body.querySelectorAll("[data-docdl]").forEach(function (b) { b.onclick = async function () { var url = await signed(b.dataset.docdl, b.dataset.name); if (url) { var l = document.createElement("a"); l.href = url; l.rel = "noopener"; document.body.appendChild(l); l.click(); l.remove(); } }; });
      body.querySelectorAll("[data-admin-retake]").forEach(function (b) { b.onclick = function () { adminRetake(byId[b.dataset.adminRetake], b.dataset.self === "1"); }; });
      body.querySelectorAll("[data-extend-one]").forEach(function (b) { b.onclick = function () { var a = ATT.filter(function (x) { return x.id === b.dataset.extendOne; })[0]; extendDialog(a ? byId[a.candidate_id] : null, a); }; });
      body.querySelectorAll("[data-mark]").forEach(function (b) { b.onclick = function () { var a = ATT.filter(function (x) { return x.id === b.dataset.mark; })[0]; if (a.mode && a.mode !== "online") return paperMarks(a.candidate_id); marker(body.querySelector("[data-marker]"), a, byId); }; });
    }
    // Submitted documents open in a preview window first; the marker then chooses Download,
    // Print or Close. The file is shown from a local copy (blob:), so the page's security
    // policy never has to allow framing the storage server.
    var DOC_TYPES = { pdf: "application/pdf", txt: "text/plain", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" };
    async function openDoc(path, name, size) {
      name = name || String(path).split("/").pop().replace(/^\d+-/, "") || "Document";
      var ext = ((String(name).match(/\.([a-z0-9]+)$/i) || String(path).match(/\.([a-z0-9]+)$/i) || [])[1] || "").toLowerCase();
      var canShow = !!DOC_TYPES[ext], kb = size ? Math.round(size / 1024) : 0, blobUrl = "";
      var m = document.createElement("div"); m.className = "mdl xm-docmodal";
      m.innerHTML = '<div class="mbox" role="dialog" aria-modal="true" aria-labelledby="xmDocTitle"><div class="xm-doc-top"><div><h3 id="xmDocTitle">' + esc(name) + '</h3><p class="sub">Submitted document' + (ext ? " · ." + esc(ext) : "") + (kb ? " · " + (kb > 1024 ? (kb / 1024).toFixed(1) + " MB" : kb + " KB") : "") + "</p></div>" +
        '<div class="row xm-doc-acts"><button class="btn s" type="button" data-dl>Download</button><button class="btn g s" type="button" data-print' + (canShow ? "" : " disabled") + '>Print</button><button class="btn g s" type="button" data-close>Close</button></div></div>' +
        '<div class="xm-doc-body" data-body><p class="sub">Loading preview…</p></div></div>';
      document.body.appendChild(m);
      var body = m.querySelector("[data-body]"), closeBtn = m.querySelector("[data-close]");
      var close = function () { if (blobUrl) URL.revokeObjectURL(blobUrl); document.removeEventListener("keydown", onKey); m.remove(); };
      var onKey = function (e) { if (e.key === "Escape") close(); };
      document.addEventListener("keydown", onKey);
      closeBtn.onclick = close; m.addEventListener("click", function (e) { if (e.target === m) close(); });
      closeBtn.focus();
      m.querySelector("[data-dl]").onclick = async function () { var url = await signed(path, name); if (url) { var l = document.createElement("a"); l.href = url; l.rel = "noopener"; document.body.appendChild(l); l.click(); l.remove(); } };
      m.querySelector("[data-print]").onclick = function () {
        var f = body.querySelector("iframe");
        try { f.contentWindow.focus(); f.contentWindow.print(); } catch (_) { toast("Printing is not available for this file here. Download it and print from your computer.", 1); }
      };
      if (!canShow) {
        body.innerHTML = '<div class="notice i">A preview is not available for .' + esc(ext || "?") + " files in the browser. Use <b>Download</b> and open it in the right program (for example AutoCAD for .dwg, Word for .docx).</div>";
        return;
      }
      var url = await signed(path); if (!url) { body.innerHTML = '<div class="notice e">The document could not be opened. Try again, or use Download.</div>'; return; }
      try {
        var res = await fetch(url); if (!res.ok) throw new Error();
        blobUrl = URL.createObjectURL(new Blob([await res.blob()], { type: DOC_TYPES[ext] }));
      } catch (_) { body.innerHTML = '<div class="notice e">The preview could not be loaded. Use Download instead.</div>'; return; }
      if (!m.isConnected) { URL.revokeObjectURL(blobUrl); return; }
      // Images also go in a frame, so Print prints just the document.
      body.innerHTML = '<iframe title="Preview of ' + esc(name) + '" src="' + esc(blobUrl) + '"></iframe>';
    }
    function answerText(q, a) {
      if (a === undefined || a === null || (typeof a === "string" && !a.trim())) return '<em class="sub">No answer</em>';
      if (q.kind === "single" || q.kind === "true_false") return esc(q.options[a] || "");
      if (q.kind === "multiple") return (Array.isArray(a) ? a : []).map(function (i) { return esc(q.options[i] || ""); }).join("<br>") || '<em class="sub">No answer</em>';
      return '<div class="xm-answer">' + esc(a).replace(/\n/g, "<br>") + "</div>";
    }
    // Supervision review for markers: counted warnings, by type, full timeline and a decision (migration 082).
    var DECISIONS = { cleared: ["Flags cleared", "ok"], warning: ["Formal warning", "wait"], penalty: ["Marks deducted", "bad"], void: ["Attempt voided", "bad"] };
    function clock(ms) { var m = Math.max(0, Math.round(ms / 1000)), h = Math.floor(m / 3600); m -= h * 3600; return (h ? h + ":" : "") + String(Math.floor(m / 60)).padStart(h ? 2 : 1, "0") + ":" + String(m % 60).padStart(2, "0"); }
    function integrityHtml(a) {
      if (current.proctoring_enabled === false && !(a.proctor_events || []).length) return "";
      var ev = a.proctor_events || [], counted = ev.filter(function (x) { return x.counted !== false; }), types = {}, limit = Number(current.max_warnings == null ? 2 : current.max_warnings);
      counted.forEach(function (x) { var k = x.label || x.kind; types[k] = (types[k] || 0) + 1; });
      var flagged = a.proctor_warnings > limit, d = DECISIONS[a.integrity_decision];
      return '<section class="panel xm-integrity' + (flagged && !d ? " is-flagged" : "") + '"><div class="xm-head"><div><h4>Supervision review</h4><p class="sub">' +
        (a.proctor_warnings ? "<b>" + a.proctor_warnings + " warning" + (a.proctor_warnings > 1 ? "s" : "") + "</b> counted (limit " + limit + ")" + (flagged ? ' · <span class="pill bad">Flagged</span>' : "") : "No warnings counted") +
        (ev.length > counted.length ? " · " + (ev.length - counted.length) + " minor event" + (ev.length - counted.length > 1 ? "s" : "") + " noted, not counted" : "") +
        (a.device_check ? " · equipment check passed" : "") + "</p></div>" + (d ? '<span class="pill ' + d[1] + '">' + d[0] + "</span>" : "") + "</div>" +
        (Object.keys(types).length ? '<div class="xm-flagtypes">' + Object.keys(types).map(function (k) { return '<span class="pill warn">' + esc(k) + " × " + types[k] + "</span>"; }).join("") + "</div>" : "") +
        (ev.length ? '<details' + (flagged ? " open" : "") + '><summary>Flag history (' + ev.length + ")</summary><ol class=\"xm-events\">" + ev.map(function (x) {
          return '<li class="' + (x.counted === false ? "is-noted" : "") + '"><time title="' + esc(new Date(x.at).toLocaleString("en-GB")) + '">' + esc(new Date(x.at).toLocaleTimeString("en-GB")) + "</time><span>+" + clock(Date.parse(x.at) - Date.parse(a.started_at)) + " into the exam</span><span>" + esc(x.label || x.kind) + "</span><span>" + (x.counted === false ? "Not counted" : "Warning " + esc(x.warning)) + "</span></li>";
        }).join("") + "</ol></details>" : "") +
        (a.integrity_decision ? '<p class="sub">Decision by ' + esc(a.integrity_by_name || "staff") + " on " + esc(fmt(a.integrity_at)) + (a.integrity_penalty ? " · " + num(a.integrity_penalty) + " marks deducted" : "") + (a.integrity_note ? ": " + esc(a.integrity_note) : "") + "</p>" : "") +
        (a.status !== "in_progress" && (a.proctor_warnings || a.integrity_decision) ? '<div class="xm-decide" data-decide><div class="xm-grid"><label class="f">Marking decision<select class="in" name="decision"><option value="">No decision yet</option>' +
          [["cleared", "Clear the flags (no action)"], ["warning", "Formal warning, marks unchanged"], ["penalty", "Deduct marks"], ["void", "Void the attempt (score 0)"]].map(function (o) { return '<option value="' + o[0] + '"' + (a.integrity_decision === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select></label>" +
          '<label class="f" data-pen' + (a.integrity_decision === "penalty" ? "" : " hidden") + '>Marks to deduct<input class="in" type="number" name="penalty" min="0.5" step="0.5" max="' + esc(a.max_score || 0) + '" value="' + esc(a.integrity_penalty || "") + '"></label>' +
          '<label class="f xm-wide">Note (required for a warning, deduction or void)<textarea class="in" name="note" rows="2" maxlength="2000">' + esc(a.integrity_note || "") + "</textarea></label>" +
          (isAdmin || current.status === "draft" ? '<label class="xm-check xm-wide" data-rt' + (a.integrity_decision === "void" ? "" : " hidden") + '><input type="checkbox" name="retake"> Allow the candidate a retake (while the exam is open)</label>' : '<p class="sub xm-wide" data-rt' + (a.integrity_decision === "void" ? "" : " hidden") + '>To allow a retake after voiding, contact an administrator.</p>') + '</div>' +
          '<div class="row"><button class="btn g" type="button" data-savedecision>Save decision</button></div></div>' : "") + "</section>";
    }
    // Answers that arrived after time because the connection dropped (migration 105): which ones, and what they were before.
    function lateMap(a) { var l = a.late_sync, m = {}; if (l) Q.forEach(function (q) { var x = (l.before || {})[q.id], y = (a.answers || {})[q.id]; if (JSON.stringify(x) !== JSON.stringify(y)) m[q.id] = true; }); return m; }
    function lateHtml(a) {
      var l = a.late_sync; if (!l) return "";
      var m = lateMap(a), rows = Q.filter(function (q) { return m[q.id]; }), s = Number(l.seconds) || 0;
      return '<section class="notice w xm-late"><b>' + l.changed + " answer" + (l.changed === 1 ? "" : "s") + " arrived " + (s < 90 ? s + " seconds" : Math.round(s / 60) + " minutes") + ' after time.</b> The connection dropped, and the exam page sent them when it came back. They are included in the marks. If you do not accept one, enter your own mark for it.<details><summary>What was saved before time ran out</summary>' +
        rows.map(function (q) { return "<p><b>" + esc(q.prompt.slice(0, 120)) + "</b></p>" + answerText(q, (l.before || {})[q.id]); }).join("") + "</details></section>";
    }
    function docHtml(a) {
      if (!a.document_path) return current.document_required ? '<div class="notice w">No document was uploaded.</div>' : "";
      var ext = (String(a.document_name || a.document_path).match(/\.([a-z0-9]+)$/i) || [])[1] || "", kb = a.document_size ? Math.round(a.document_size / 1024) : 0;
      return '<section class="panel xm-doc"><div class="xm-head"><div><h4>Submitted document</h4><p class="sub"><button class="xm-doclink" type="button" data-docview="' + esc(a.document_path) + '" data-name="' + esc(a.document_name || "") + '" data-size="' + esc(a.document_size || "") + '">' + esc(a.document_name || "Document") + "</button>" + (kb ? " · " + (kb > 1024 ? (kb / 1024).toFixed(1) + " MB" : kb + " KB") : "") + "</p></div>" +
        '<div class="row"><button class="btn g s" type="button" data-docview="' + esc(a.document_path) + '" data-name="' + esc(a.document_name || "") + '" data-size="' + esc(a.document_size || "") + '">Preview</button><button class="btn g s" type="button" data-docdl="' + esc(a.document_path) + '" data-name="' + esc(a.document_name || "document") + '">Download</button></div></div></section>';
    }
    async function signed(path, name) {
      var r = await sb.storage.from("exam-submissions").createSignedUrl(path, 600, name ? { download: name } : undefined);
      if (r.error || !r.data) { toast("Could not open the document.", 1); return null; } return r.data.signedUrl;
    }
    function wireReview(root, a) {
      root.querySelectorAll("[data-docview]").forEach(function (b) { b.onclick = function () { openDoc(b.dataset.docview, b.dataset.name, Number(b.dataset.size) || 0); }; });
      root.querySelectorAll("[data-docdl]").forEach(function (b) { b.onclick = async function () { var url = await signed(b.dataset.docdl, b.dataset.name); if (url) { var l = document.createElement("a"); l.href = url; l.rel = "noopener"; document.body.appendChild(l); l.click(); l.remove(); } }; });
      var d = root.querySelector("[data-decide]"); if (!d) return;
      var sel = d.querySelector('[name="decision"]'), sync = function () { d.querySelector("[data-pen]").hidden = sel.value !== "penalty"; d.querySelector("[data-rt]").hidden = sel.value !== "void"; };
      sel.onchange = sync;
      d.querySelector("[data-savedecision]").onclick = async function () {
        if (sel.value === "void" && !window.confirm("Void this attempt? Its score becomes 0.")) return;
        var r = await sb.rpc("portal_exam_integrity_decision", { p_attempt: a.id, p_decision: sel.value || null, p_penalty: sel.value === "penalty" ? Number(d.querySelector('[name="penalty"]').value) : null, p_note: d.querySelector('[name="note"]').value, p_allow_retake: !!(d.querySelector('[name="retake"]') || {}).checked });
        if (fail(r)) return; toast("Decision saved. The score has been updated."); open(current.id, "submissions");
      };
    }
    function marker(holder, a, byId) {
      var c = byId[a.candidate_id] || {}, order = Array.isArray(a.question_order) && a.question_order.length ? a.question_order : Q.map(function (q) { return q.id; });
      var qs = order.map(function (id) { return Q.filter(function (q) { return q.id === id; })[0]; }).filter(Boolean);
      var late = lateMap(a);
      holder.innerHTML = '<form class="panel xm-marker" data-markform><div class="xm-head"><div><h3>Marking: ' + esc(c.full_name || "") + '</h3><p class="sub">' + esc(c.email || "") + " · ID " + esc(c.candidate_ref || "") + " · submitted " + esc(fmt(a.submitted_at)) + (a.auto_submit_reason ? " (" + esc(a.auto_submit_reason) + ")" : a.auto_submitted ? " (time ran out)" : "") + '</p></div><button class="btn g s" type="button" data-closemark>Close</button></div>' +
        lateHtml(a) + integrityHtml(a) + docHtml(a) +
        qs.map(function (q, i) {
          var auto = a.auto_scores ? a.auto_scores[q.id] : undefined, manual = a.manual_scores ? a.manual_scores[q.id] : undefined, key = q.kind === "short" ? (q.correct ? q.correct.join(" / ") : "") : q.kind === "essay" ? "" : (q.correct || []).map(function (k) { return q.options[k]; }).join(" · ");
          return '<section class="item xm-mq"><p class="xm-qtext"><b>' + (i + 1) + ".</b> " + esc(q.prompt) + ' <small class="pill none">' + num(q.marks) + " marks</small>" + (late[q.id] ? ' <small class="pill warn">Arrived late</small>' : "") + "</p>" + picHtml(q) + "<div class=\"xm-mgrid\"><div><small>Candidate's answer</small>" + answerText(q, a.answers ? a.answers[q.id] : undefined) + "</div>" +
            (key ? "<div><small>Expected</small>" + esc(key) + "</div>" : "") + '<div><small>Mark' + (auto !== undefined ? " (automatic: " + num(auto) + ")" : " (needs marking)") + '</small><input class="in" type="number" min="0" max="' + esc(q.marks) + '" step="0.5" data-score="' + q.id + '" value="' + esc(manual !== undefined ? manual : "") + '" placeholder="' + esc(auto !== undefined ? num(auto) : "Enter mark") + '"></div></div></section>';
        }).join("") +
        '<label class="f">Feedback for the candidate (optional)<textarea class="in" rows="3" maxlength="5000" data-feedback>' + esc(a.feedback || "") + '</textarea></label><p class="sub">Leave a mark empty to keep the automatic mark. Marks you enter override it.</p><div class="row"><button class="btn" type="submit">Save marks</button><span class="sub" data-total></span></div></form>';
      var form = holder.querySelector("form"), total = form.querySelector("[data-total]");
      var calc = function () { var t = 0, missing = 0; qs.forEach(function (q) { var v = form.querySelector('[data-score="' + q.id + '"]').value, auto = a.auto_scores ? a.auto_scores[q.id] : undefined; if (v !== "") t += Number(v); else if (auto !== undefined) t += Number(auto); else missing++; }); t = Math.max(0, t); total.textContent = "Total: " + num(t) + " / " + totalMarks() + (missing ? " · " + missing + " still to mark" : ""); };
      form.addEventListener("input", calc); calc();
      form.querySelector("[data-closemark]").onclick = function () { holder.innerHTML = ""; };
      wireReview(form, a); loadPics(form);
      form.onsubmit = async function (ev) {
        ev.preventDefault(); var scores = {}, bad = false;
        qs.forEach(function (q) { var v = form.querySelector('[data-score="' + q.id + '"]').value; if (v === "") return; var n = Number(v); if (!(n >= 0 && n <= Number(q.marks))) bad = true; scores[q.id] = n; });
        if (bad) return toast("Each mark must be between 0 and the marks for that question.", 1);
        var r = await sb.rpc("portal_exam_grade", { p_attempt: a.id, p_scores: scores, p_feedback: form.querySelector("[data-feedback]").value });
        if (fail(r)) return; toast("Marks saved."); open(current.id, "submissions");
      };
      holder.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    // CSV: one row per candidate (the same submission record as on screen), with the number of
    // retakes, the attempt that counts and a short history of every attempt.
    // Text a spreadsheet would run as a formula is exported as plain text; numbers and phone numbers stay as they are.
    function csvCell(v) { v = String(v == null ? "" : v); if (/^[=+\-@\t\r]/.test(v) && !/^[+-]?[\d\s().-]+$/.test(v)) v = "'" + v; return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
    function saveCsv(name, rows) {
      var blob = new Blob(["\uFEFF" + rows.map(function (r) { return r.map(csvCell).join(","); }).join("\r\n")], { type: "text/csv;charset=utf-8" }), url = URL.createObjectURL(blob), link = document.createElement("a");
      link.href = url; link.download = current.title.replace(/[^\w-]+/g, "_").slice(0, 60) + "_" + name + ".csv"; document.body.appendChild(link); link.click(); link.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }
    function downloadCsv(R, byId) {
      var how = function (a) { return a.absent ? "absent" : a.mode && a.mode !== "online" ? a.mode + " exam" : a.status === "in_progress" ? "sitting" : a.auto_submit_reason && !/time ran out/i.test(a.auto_submit_reason) ? "auto-submitted (supervision)" : a.auto_submitted ? "time ran out" : "submitted by candidate"; };
      saveCsv("results", [["Name", "Email", "ID", "Attempts", "Retaken (times)", "Counted attempt", "Submitted", "How submitted", "Score", "Out of", "Status", "Feedback", "Attempt history"]].concat(R.filter(function (r) { return r.counted; }).map(function (r) {
        var c = byId[r.cid] || {}, a = r.counted;
        return [c.full_name, c.email, c.candidate_ref, r.list.length, r.retakes, a.attempt_no || 1, a.submitted_at ? new Date(a.submitted_at).toISOString() : "", how(a), num(a.final_score), num(a.max_score),
          a.status === "graded" && !a.needs_marking ? "Marked" : "To mark", a.feedback || "",
          r.list.map(function (x) { return "Attempt " + (x.attempt_no || 1) + ": " + (x.status === "in_progress" ? "sitting" : num(x.final_score) + "/" + num(x.max_score) + ", " + how(x)) + (x === a ? " (counts)" : ""); }).join("; ")];
      })));
    }

    if (bg) loadList(true);
    else if (place.exam) open(place.exam, place.tab || "details").then(function () { if (screen === "exam" && !listShown) loadList(true); });
    else if (place.view === "control") renderControl();
    else loadList();
    return { reload: loadList, open: open };
  }
  // Loads the exam list (not the exams themselves) into memory without showing anything, so opening
  // the Exam Portal tab later is instant. Same options as mount (root is not needed).
  function prefetch(o) {
    var key = (o.userId || "") + "|" + (o.mode || "tutor") + "|" + (o.isAdmin ? 1 : 0);
    if (MEMO[key] && MEMO[key].exams) return;
    try { mount(Object.assign({}, o, { root: document.createElement("div"), background: true, toast: function () {} })); } catch (e) {}
  }
  // Called just before a dashboard opens the Exam Portal, so a card lands on what it counted:
  // { status, course, cat } filters the list, { stats: true } opens the statistics, { exam: id } opens that exam.
  function aim(o, to) {
    var key = (o.userId || "") + "|" + (o.mode || "tutor") + "|" + (o.isAdmin ? 1 : 0); to = to || {};
    var p = { exam: to.exam || null, tab: "details", view: "list", filt: { course: to.course || "", cat: to.cat || "", q: "", status: to.status || "" }, stats: !!to.stats };
    if (to.stats) p.focus = "stats";
    MEMO[key] = Object.assign(MEMO[key] || {}, { place: p });
    try { sessionStorage.setItem("ahXmPlace:" + key, JSON.stringify(p)); } catch (e) {}
  }
  window.AHExamManager = { mount: mount, aim: aim, prefetch: prefetch, checkQuestionRows: checkRows, KINDS: KINDS };
})();
