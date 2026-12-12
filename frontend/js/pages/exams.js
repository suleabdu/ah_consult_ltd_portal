/* =============================================================================
   js/pages/exams.js  -  AH Student Hub Exam Portal (/exams)

   Candidates sign in with the email address and ID their tutor registered (the
   ID is their password), see the exams they are registered for, and sit an
   exam against a timer. The server sets and enforces the deadline; this page
   shows the countdown, saves answers automatically, uploads the required
   document and submits automatically when time runs out.
   All requests go to the exam-portal Edge Function.
   ============================================================================= */
(function () {
  "use strict";
  var C = window.APPLY_CONFIG, root = document.getElementById("exRoot"), who = document.getElementById("exWho"), signOutBtn = document.getElementById("so");
  var CREDS = "ahct_exam_creds", PAPER = "ahct_exam_paper";
  var proctor = null, supervised = null, creds = null, list = null, paper = null, answers = {}, skew = 0, timer = null, saveTimer = null, dirty = false, saving = false, submitting = false, lastSaved = null;

  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var when = function (x) { return x ? new Date(x).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : ""; };
  var mins = function (m) { m = Number(m) || 0; var h = Math.floor(m / 60), r = m % 60; return (h ? h + " hr" + (h > 1 ? "s" : "") : "") + (h && r ? " " : "") + (r ? r + " min" : ""); };
  var marks = function (n) { n = Number(n) || 0; return (Math.round(n * 100) / 100) + " mark" + (n === 1 ? "" : "s"); };
  var now = function () { return Date.now() + skew; };
  function store(k, v) { try { if (v == null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  function load(k) { try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function toast(m, bad) { var t = document.createElement("div"); t.className = "toast" + (bad ? " e" : ""); t.setAttribute("role", bad ? "alert" : "status"); t.textContent = m; document.body.appendChild(t); setTimeout(function () { t.remove(); }, bad ? 7000 : 3500); }

  if (!C || !C.SUPABASE_URL || !C.SUPABASE_ANON_KEY) { root.innerHTML = '<div class="gate">The exam portal is not configured yet. Please contact AH Student Hub.</div>'; return; }
  var FN = C.SUPABASE_URL + "/functions/v1/exam-portal";
  // Every request has a time limit so a stalled connection never blocks autosave.
  // Saves carry an increasing sequence number and supervision events an id, so the
  // server ignores late or repeated copies (migration 078).
  var saveSeq = 0;
  function nextSeq() { saveSeq = Math.max(Date.now(), saveSeq + 1); return saveSeq; }
  function eventId() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 12); }
  function call(body) {
    var ctl = window.AbortController ? new AbortController() : null, t = ctl ? setTimeout(function () { ctl.abort(); }, 20000) : 0;
    return fetch(FN, { method: "POST", signal: ctl ? ctl.signal : undefined, headers: { apikey: C.SUPABASE_ANON_KEY, Authorization: "Bearer " + C.SUPABASE_ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .finally(function () { clearTimeout(t); })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || "Something went wrong. Please try again."); e.code = j.code; e.status = r.status; throw e; } return j; }); });
  }
  function upload(file) {
    var fd = new FormData(); fd.append("session", paper.session); fd.append("file", file);
    return fetch(FN, { method: "POST", headers: { apikey: C.SUPABASE_ANON_KEY, Authorization: "Bearer " + C.SUPABASE_ANON_KEY }, body: fd })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || "Upload failed."); e.code = j.code; throw e; } return j; }); });
  }

  // ---------------- sign in ----------------
  function showLogin(message, mode) {
    stopTimers(); paper = null; who.textContent = ""; signOutBtn.hidden = true;
    root.innerHTML = '<section class="ex-login"><div class="ex-login-card panel"><h2 class="ex-login-title">' + (mode === "results" ? "Check your results" : "Sign in to your exam") + '</h2>' +
      '<div class="ex-tabs" role="tablist"><button type="button" role="tab" aria-selected="' + (mode !== "results") + '" data-mode="sit">Sit an exam</button><button type="button" role="tab" aria-selected="' + (mode === "results") + '" data-mode="results">Check results</button></div>' +
      '<p class="sub">' + (mode === "results" ? "Enter the <b>email address</b> and <b>ID</b> you used for the exam to see its status and print your result slip. No account is needed." : "Sign in with the <b>email address</b> and <b>ID</b> your tutor registered for you. Your ID is your password.") + '</p>' +
      (message ? '<div class="notice e" role="alert">' + esc(message) + "</div>" : "") +
      '<form id="exLogin" novalidate><label class="f" for="exEmail">Email address</label><input class="in" id="exEmail" type="email" autocomplete="email" inputmode="email" required maxlength="254" value="' + esc(creds && creds.email || "") + '">' +
      '<label class="f" for="exId">Candidate ID (password)</label><div class="ex-pass"><input class="in" id="exId" type="password" autocomplete="current-password" required maxlength="64" spellcheck="false"><button type="button" class="btn g s" id="exShow" aria-pressed="false">Show</button></div>' +
      '<button class="btn ex-wide" type="submit" id="exGo">' + (mode === "results" ? "Check results" : "Sign in") + '</button></form>' +
      '<p class="ex-help">Having trouble? Check the email and ID with your tutor. Use one browser tab only while you sit an exam.</p></div>' +
      '<aside class="ex-schedule panel" id="exSchedule" aria-live="polite" aria-labelledby="exSchedTitle"><h2 id="exSchedTitle">Exam schedule</h2><p class="sub">Checking which exams are open…</p></aside></section>';
    loadSchedule();
    var form = document.getElementById("exLogin"), id = document.getElementById("exId");
    root.querySelectorAll("[data-mode]").forEach(function (b) { b.onclick = function () { showLogin(null, b.dataset.mode); }; });
    document.getElementById("exShow").onclick = function () { var on = id.type === "password"; id.type = on ? "text" : "password"; this.textContent = on ? "Hide" : "Show"; this.setAttribute("aria-pressed", String(on)); };
    form.onsubmit = function (e) {
      e.preventDefault();
      var email = document.getElementById("exEmail").value.trim(), ref = id.value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return toast("Enter a valid email address.", true);
      if (ref.length < 2) return toast("Enter your candidate ID.", true);
      var btn = document.getElementById("exGo"), label = btn.textContent; btn.disabled = true; btn.textContent = mode === "results" ? "Checking…" : "Signing in…";
      call({ action: mode === "results" ? "results" : "login", email: email, id: ref }).then(function (data) { creds = { email: email, id: ref }; store(CREDS, creds); if (mode === "results") showResults(data); else listOrStatus(data); })
        .catch(function (err) { btn.disabled = false; btn.textContent = label; toast(err.message, true); });
    };
    (creds && creds.email ? id : document.getElementById("exEmail")).focus();
  }
  // Public schedule: what is open now and what is coming up, or a clear notice that no exam is
  // open (nothing published yet, or every closing time has passed). Refreshes every minute.
  var schedTimer = null;
  function loadSchedule() {
    clearTimeout(schedTimer);
    call({ action: "schedule" }).then(renderSchedule).catch(function () {
      var box = document.getElementById("exSchedule"); if (box) box.querySelector(".sub").textContent = "The exam schedule could not be loaded. Registered candidates can still sign in.";
    });
  }
  function renderSchedule(d) {
    var box = document.getElementById("exSchedule"); if (!box) return;
    if (d.server_now) skew = Date.parse(d.server_now) - Date.now();
    var open = d.open || [], soon = d.upcoming || [];
    var item = function (x, isOpen) {
      return '<li><b>' + esc(x.title) + "</b>" + (x.course ? '<span class="sub"> · ' + esc(x.course) + "</span>" : "") + "<br><small>" +
        (isOpen ? (x.closes_at ? "Open until " + esc(when(x.closes_at)) : "Open now") : "Opens " + esc(when(x.opens_at)) + (x.closes_at ? " · closes " + esc(when(x.closes_at)) : "")) +
        " · " + esc(mins(x.duration_minutes)) + "</small></li>";
    };
    box.innerHTML = '<h2 id="exSchedTitle">Exam schedule</h2>' +
      (open.length ? '<p class="ex-sched-state is-open"><span aria-hidden="true">●</span> ' + open.length + " exam" + (open.length > 1 ? "s are" : " is") + " open now</p><ul class=\"ex-sched\">" + open.map(function (x) { return item(x, true); }).join("") + "</ul>" : "") +
      (soon.length ? '<h3>Coming up</h3><ul class="ex-sched">' + soon.map(function (x) { return item(x, false); }).join("") + "</ul>" : "") +
      (!open.length && !soon.length ? '<div class="ex-sched-none"><p class="ex-sched-state is-none">No exam is open at the moment.</p><p class="sub">' + (d.last_closed_at ? "The most recent exam closed on " + esc(when(d.last_closed_at)) + ". " : "") + "No exam is scheduled yet. Your tutor will give you the date, time and your sign-in details before the next exam. Check back here at the opening time.</p></div>" : "") +
      '<p class="ex-help">Only registered candidates can sit an exam. Times are shown in your device&rsquo;s time zone.</p>';
    schedTimer = setTimeout(function () { if (document.getElementById("exSchedule")) loadSchedule(); }, 60000);
  }
  function signOut() { store(CREDS, null); store(PAPER, null); creds = null; showLogin(); }
  signOutBtn.onclick = function () { if (paper && !confirm("You are in the middle of an exam. Your answers are saved, and you can sign in again to continue before time runs out. Sign out?")) return; signOut(); };

  // ---------------- exam list ----------------
  function stateOf(x) {
    var t = now(), opens = x.opens_at ? Date.parse(x.opens_at) : null, closes = x.closes_at ? Date.parse(x.closes_at) : null;
    if (x.attempt_status === "graded") return x.result_ready ? ["graded", "Result published"] : ["submitted", "Being marked"];
    if (x.attempt_status === "submitted") return ["submitted", "Submitted"];
    if (x.attempt_status === "in_progress") return x.deadline_at && Date.parse(x.deadline_at) < t ? ["submitted", "Time ended"] : ["progress", "In progress"];
    if (x.status !== "published" || (closes && closes <= t)) return ["closed", "Closed"];
    if (opens && opens > t) return ["soon", "Opens " + when(x.opens_at)];
    return ["open", "Open now"];
  }
  function showList(data) {
    stopTimers(); paper = null; list = data; if (data.server_now) skew = Date.parse(data.server_now) - Date.now();
    who.textContent = data.name || ""; signOutBtn.hidden = false;
    var exams = data.exams || [];
    root.innerHTML = '<div class="ex-head"><div><h1>Welcome, ' + esc((data.name || "").split(" ")[0] || "candidate") + '</h1><p class="sub">These are the exams you are registered for. Read the requirements before you start: the timer begins as soon as you press Start.</p></div><button class="btn g s" id="exRefresh" type="button">Refresh</button></div>' +
      (exams.length ? '<div class="ex-list">' + exams.map(function (x) {
        var st = stateOf(x), action = st[0] === "open" ? '<button class="btn" data-start="' + esc(x.id) + '">Start exam</button>' : st[0] === "progress" ? '<button class="btn" data-start="' + esc(x.id) + '">Resume exam</button>' : "";
        var result = x.result_ready ? '<p class="ex-result"><b>Result:</b> ' + esc(x.graded_score) + " / " + esc(x.total_marks) + '</p><button class="btn g s" type="button" data-results>View and print result slip</button>'
          : x.score != null ? '<p class="ex-result"><b>Score:</b> ' + esc(x.score) + " / " + esc(x.total_marks) + "</p>" : x.attempt_status && x.attempt_status !== "in_progress" ? '<p class="sub">Submitted ' + esc(when(x.submitted_at)) + '. Your result will appear here once your tutor publishes it.</p><button class="btn g s" type="button" data-results>View exam status</button>' : "";
        return '<article class="ex-card panel"><div class="ex-card-top"><div><h2>' + esc(x.title) + "</h2>" + (x.course_name || x.course_code ? '<p class="sub">' + esc(x.course_name || x.course_code) + "</p>" : "") + '</div><span class="ex-state is-' + st[0] + '">' + esc(st[1]) + "</span></div>" +
          '<dl class="ex-facts"><div><dt>Time allowed</dt><dd>' + esc(mins(x.duration_minutes)) + "</dd></div><div><dt>Questions</dt><dd>" + esc(x.question_count) + " · " + esc(marks(x.total_marks)) + "</dd></div>" +
          (x.opens_at ? "<div><dt>Opens</dt><dd>" + esc(when(x.opens_at)) + "</dd></div>" : "") + (x.closes_at ? "<div><dt>Closes</dt><dd>" + esc(when(x.closes_at)) + "</dd></div>" : "") +
          "<div><dt>Document upload</dt><dd>" + (x.document_required ? "Required (" + esc((x.allowed_file_types || []).join(", ").toUpperCase()) + ", up to " + esc(x.max_file_mb) + " MB)" : "Not required") + "</dd></div></dl>" +
          (x.requirements ? '<div class="ex-req"><b>Requirements</b><p>' + esc(x.requirements) + "</p></div>" : "") + result + (action ? '<div class="ex-actions">' + action + "</div>" : "") + "</article>";
      }).join("") + "</div>" : '<div class="notice i">You are not registered for any published exam yet. If you expected one, contact your tutor.</div>');
    document.getElementById("exRefresh").onclick = function () { refreshList(); };
    root.querySelectorAll("[data-results]").forEach(function (b) { b.onclick = loadResults; });
    root.querySelectorAll("[data-start]").forEach(function (b) { b.onclick = function () { confirmStart(exams.filter(function (x) { return x.id === b.dataset.start; })[0]); }; });
  }
  // After signing in to sit an exam: if nothing is left to sit (every registered exam is
  // already submitted or marked), go straight to the exam status and results view.
  function finished(x) { return x.attempt_status === "submitted" || x.attempt_status === "graded" || (x.attempt_status === "in_progress" && x.deadline_at && Date.parse(x.deadline_at) < now()); }
  function listOrStatus(data) {
    var exams = data.exams || [], actionable = exams.filter(function (x) { var st = stateOf(x)[0]; return st === "open" || st === "progress" || st === "soon"; });
    if (exams.length && !actionable.length && exams.some(finished)) {
      root.innerHTML = '<div class="gate">You have already submitted your exam. Opening your exam status…</div>';
      call({ action: "results", email: creds.email, id: creds.id }).then(function (r) {
        var n = exams.filter(finished).length;
        showResults(r, "You have already submitted " + (n === 1 ? "your exam" : "all " + n + " of your exams") + ", so there is nothing left to sit. Here is your exam status. Results appear once your tutor publishes them.");
      }).catch(function () { showList(data); });
      return;
    }
    showList(data);
  }
  function refreshList() {
    if (!creds) return showLogin();
    root.innerHTML = '<div class="gate">Loading your exams…</div>';
    call({ action: "login", email: creds.email, id: creds.id }).then(showList).catch(function (e) { showLogin(e.message); });
  }
  function confirmStart(x) {
    if (!x) return;
    if (x.proctoring_enabled && x.require_camera !== false && window.AHExamProctor) {
      window.AHExamProctor.check(document.body, x).then(function (r) {
        supervised = r; root.innerHTML = '<div class="gate">Opening your exam…</div>';
        return start(x.id).then(function () { call({ action: "proctor", session: paper.session, kind: "device_check", detail: r.report }).catch(function () {}); });
      }).catch(function (e) { if (supervised && supervised.stream) supervised.stream.getTracks().forEach(function (t) { t.stop(); }); supervised = null; if (e && e.handled) return; if (e && e.message && e.message !== "cancelled") { toast(e.message, true); refreshList(); } });
      return;
    }
    var resuming = x.attempt_status === "in_progress";
    var m = document.createElement("div"); m.className = "mdl";
    m.innerHTML = '<div class="mbox ex-confirm" role="dialog" aria-modal="true" aria-labelledby="exConfirmTitle"><h3 id="exConfirmTitle">' + (resuming ? "Resume " : "Start ") + esc(x.title) + "?</h3>" +
      (resuming ? '<p>Your timer is already running. You will return to your saved answers.</p>' : "<p>You will have <b>" + esc(mins(x.duration_minutes)) + "</b>" + (x.closes_at ? ", and the exam must be submitted before <b>" + esc(when(x.closes_at)) + "</b>" : "") + ". The timer starts when you press Start and does not pause.</p>") +
      (x.instructions ? '<div class="ex-req"><b>Instructions</b><p>' + esc(x.instructions) + "</p></div>" : "") +
      (x.requirements ? '<div class="ex-req"><b>Requirements</b><p>' + esc(x.requirements) + "</p></div>" : "") +
      (x.document_required ? '<div class="notice w">You must upload a document before submitting' + (x.document_instructions ? ": " + esc(x.document_instructions) : ".") + "</div>" : "") +
      '<ul class="ex-rules"><li>Answers save automatically every few seconds.</li><li>When time runs out your answers are submitted automatically.</li><li>Do not refresh repeatedly or open the exam in two tabs.</li></ul>' +
      (resuming ? "" : '<label class="ex-check"><input type="checkbox" id="exAgree"> I have read the instructions and requirements and I am ready to start.</label>') +
      '<div class="row"><button class="btn" id="exBegin" type="button"' + (resuming ? "" : " disabled") + ">" + (resuming ? "Resume" : "Start now") + '</button><button class="btn g" id="exCancel" type="button">Cancel</button></div></div>';
    document.body.appendChild(m);
    var go = m.querySelector("#exBegin"), agree = m.querySelector("#exAgree");
    if (agree) agree.onchange = function () { go.disabled = !agree.checked; };
    m.querySelector("#exCancel").onclick = function () { m.remove(); };
    go.onclick = function () { go.disabled = true; go.textContent = "Opening…"; start(x.id).then(function () { m.remove(); }, function (e) { m.remove(); if (e.handled) return; toast(e.message, true); refreshList(); }); };
    (agree || go).focus();
  }

  // ---------------- sitting the exam ----------------
  function start(examId) {
    return call({ action: "start", email: creds.email, id: creds.id, exam_id: examId }).catch(function (e) {
      if (/already submitted/i.test(e.message || "")) { loadResults("This exam has already been submitted. Here is its status."); e.handled = true; }
      throw e;
    }).then(function (p) {
      paper = p; skew = Date.parse(p.server_now) - Date.now();
      var backup = load(PAPER); answers = Object.assign({}, p.answers || {});
      if (backup && backup.attempt === p.attempt_id && backup.answers) answers = Object.assign(answers, backup.answers);
      store(PAPER, { attempt: p.attempt_id, exam: examId, answers: answers });
      renderPaper();
    });
  }
  function qHtml(q, i) {
    var a = answers[q.id], body;
    if (q.kind === "single" || q.kind === "true_false") body = '<div class="ex-opts" role="radiogroup" aria-labelledby="q' + i + '">' + q.options.map(function (o, k) { return '<label class="ex-opt"><input type="radio" name="ans_' + q.id + '" value="' + k + '"' + (a === k ? " checked" : "") + "><span>" + esc(o) + "</span></label>"; }).join("") + "</div>";
    else if (q.kind === "multiple") body = '<p class="sub ex-hint">Select all that apply.</p><div class="ex-opts">' + q.options.map(function (o, k) { return '<label class="ex-opt"><input type="checkbox" name="ans_' + q.id + '" value="' + k + '"' + (Array.isArray(a) && a.indexOf(k) >= 0 ? " checked" : "") + "><span>" + esc(o) + "</span></label>"; }).join("") + "</div>";
    else if (q.kind === "short") body = '<input class="in ex-answer" data-text="' + q.id + '" maxlength="2000" autocomplete="off" aria-labelledby="q' + i + '" value="' + esc(typeof a === "string" ? a : "") + '">';
    else body = '<textarea class="in ex-answer" data-text="' + q.id + '" rows="8" maxlength="30000" aria-labelledby="q' + i + '">' + esc(typeof a === "string" ? a : "") + "</textarea>";
    return '<section class="ex-q panel" id="qq' + i + '" data-qid="' + q.id + '"><div class="ex-q-head"><span class="ex-q-no">Question ' + (i + 1) + '</span><span class="ex-q-marks">' + esc(marks(q.marks)) + '</span></div><p class="ex-q-text" id="q' + i + '">' + esc(q.prompt) + "</p>" + body + "</section>";
  }
  function answered(q) { var a = answers[q.id]; return a !== undefined && a !== null && !(typeof a === "string" && !a.trim()) && !(Array.isArray(a) && !a.length); }
  function renderPaper() {
    document.body.classList.add("ex-sitting");
    var e = paper.exam, qs = paper.questions || [];
    who.textContent = paper.candidate_name || who.textContent; signOutBtn.hidden = false;
    root.innerHTML = '<div class="ex-bar" role="region" aria-label="Exam status"><div class="ex-bar-title"><b>' + esc(e.title) + '</b><span id="exProgress" class="sub"></span></div><span id="exSaved" class="ex-saved" aria-live="polite"></span><span class="ex-warnings" id="exWarn" hidden></span><div class="ex-timer" id="exTimer" role="timer" aria-live="off" title="Time remaining">--:--</div><button class="btn" id="exSubmitTop" type="button">Submit</button></div>' +
      '<div class="ex-paper"><nav class="ex-nav" aria-label="Questions">' + qs.map(function (q, i) { return '<a href="#qq' + i + '" data-nav="' + q.id + '">' + (i + 1) + "</a>"; }).join("") + "</nav><div class=\"ex-sheet\">" +
      (e.instructions ? '<div class="ex-req panel"><b>Instructions</b><p>' + esc(e.instructions) + "</p></div>" : "") +
      qs.map(qHtml).join("") +
      (e.document_required ? '<section class="ex-q panel ex-upload"><div class="ex-q-head"><span class="ex-q-no">Document upload (required)</span></div><p class="ex-q-text">' + esc(e.document_instructions || "Upload your document for this exam.") + '</p><p class="sub">Accepted: ' + esc((e.allowed_file_types || []).join(", ").toUpperCase()) + " · up to " + esc(e.max_file_mb) + ' MB. Uploading again replaces the earlier file.</p><input type="file" id="exFile" class="in" accept="' + esc((e.allowed_file_types || []).map(function (t) { return "." + t; }).join(",")) + '"><p id="exFileState" class="ex-file-state">' + (paper.document_name ? "Uploaded: <b>" + esc(paper.document_name) + "</b>" : "No document uploaded yet.") + "</p></section>" : "") +
      '<div class="ex-end"><button class="btn" id="exSubmit" type="button">Submit exam</button><p class="sub">You can change your answers until you submit or time runs out.</p></div></div></div>';
    root.addEventListener("input", onAnswer); root.addEventListener("change", onAnswer);
    document.getElementById("exSubmit").onclick = confirmSubmit; document.getElementById("exSubmitTop").onclick = confirmSubmit;
    var file = document.getElementById("exFile"); if (file) file.onchange = onFile;
    progress(); tick(); timer = setInterval(tick, 1000); saveTimer = setInterval(function () { if (dirty) save(); }, 20000);
    if (supervised && window.AHExamProctor && !proctor) proctor = window.AHExamProctor.watch({ stream: supervised.stream, baseline: supervised.baseline, onEvent: onProctor });
    setWarnings(paper.warnings || 0);
    window.scrollTo(0, 0);
    if (paper.resumed) toast("Welcome back. Your saved answers have been restored.");
  }
  function setWarnings(n) {
    var el = document.getElementById("exWarn"), max = paper && paper.exam ? paper.exam.max_warnings : 0; if (!el || !paper || !paper.exam.proctoring_enabled) return;
    el.hidden = false; el.textContent = "Warnings " + n + "/" + max; el.className = "ex-warnings" + (n ? " is-on" : "");
  }
  function onProctor(kind) {
    if (!paper || submitting) return;
    var id = eventId(), send = function () { return call({ action: "proctor", session: paper.session, kind: kind, event_id: id }); };
    // One retry with the same id after a network failure; the server counts it once.
    send().catch(function (e) { if (e && e.status) throw e; return new Promise(function (ok) { setTimeout(ok, 1500); }).then(function () { if (!paper) throw e; return send(); }); }).then(function (r) {
      if (!paper) return;
      if (r.submitted) { submitting = true; stopTimers(); var d = r.result || {}; d.reason = "after " + r.warnings + " supervision warnings (last: " + String(r.label || "suspicious activity").toLowerCase() + ")"; done(d, true); return; }
      setWarnings(r.warnings); if (window.AHExamProctor) window.AHExamProctor.warn(r);
    }).catch(function (e) { if (e.code === "SESSION_ENDED") finishLocally("Your exam has been submitted."); });
  }
  function onAnswer(ev) {
    var t = ev.target; if (!paper || !t) return;
    if (t.name && t.name.indexOf("ans_") === 0) {
      var id = t.name.slice(4);
      if (t.type === "radio") answers[id] = Number(t.value);
      else answers[id] = [].slice.call(root.querySelectorAll('input[name="ans_' + id + '"]:checked')).map(function (x) { return Number(x.value); });
    } else if (t.dataset && t.dataset.text) answers[t.dataset.text] = t.value;
    else return;
    dirty = true; store(PAPER, { attempt: paper.attempt_id, exam: paper.exam.id, answers: answers }); progress(); setSaved("Unsaved changes", "pending");
    clearTimeout(onAnswer.t); onAnswer.t = setTimeout(save, ev.type === "input" ? 2500 : 800);
  }
  function progress() {
    var qs = paper.questions || [], n = qs.filter(answered).length, el = document.getElementById("exProgress");
    if (el) el.textContent = n + " of " + qs.length + " answered";
    qs.forEach(function (q) { var a = root.querySelector('[data-nav="' + q.id + '"]'); if (a) a.classList.toggle("is-done", answered(q)); });
  }
  function setSaved(text, kind) { var s = document.getElementById("exSaved"); if (s) { s.textContent = text; s.className = "ex-saved is-" + (kind || "ok"); } }
  function save() {
    if (!paper || saving || submitting || !dirty) return Promise.resolve();
    saving = true; dirty = false; setSaved("Saving…", "pending");
    return call({ action: "save", session: paper.session, answers: answers, seq: nextSeq() }).then(function (r) {
      lastSaved = new Date(); setSaved("Saved " + lastSaved.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));
      if (r.server_now) skew = Date.parse(r.server_now) - Date.now();
    }).catch(function (e) {
      dirty = true;
      if (e.code === "TIME_UP" || e.code === "SESSION_ENDED") { finishLocally(e.message); return; }
      setSaved("Not saved – retrying", "bad");
    }).then(function () { saving = false; });
  }
  function onFile(ev) {
    var f = ev.target.files && ev.target.files[0], state = document.getElementById("exFileState"); if (!f) return;
    if (f.size > paper.exam.max_file_mb * 1024 * 1024) { ev.target.value = ""; return toast("That file is larger than " + paper.exam.max_file_mb + " MB.", true); }
    state.textContent = "Uploading " + f.name + "…"; ev.target.disabled = true;
    upload(f).then(function (r) { paper.document_name = r.document_name; state.innerHTML = "Uploaded: <b>" + esc(r.document_name) + "</b>"; toast("Document uploaded."); })
      .catch(function (e) { state.textContent = paper.document_name ? "Uploaded: " + paper.document_name : "No document uploaded yet."; toast(e.message, true); if (e.code === "TIME_UP" || e.code === "SESSION_ENDED") finishLocally(e.message); })
      .then(function () { ev.target.disabled = false; ev.target.value = ""; });
  }
  function tick() {
    if (!paper) return;
    var left = Math.max(0, Math.floor((Date.parse(paper.deadline_at) - now()) / 1000)), el = document.getElementById("exTimer"); if (!el) return;
    var h = Math.floor(left / 3600), m = Math.floor(left % 3600 / 60), s = left % 60;
    el.textContent = (h ? h + ":" + String(m).padStart(2, "0") : String(m).padStart(2, "0")) + ":" + String(s).padStart(2, "0");
    el.classList.toggle("is-warn", left <= 300 && left > 60); el.classList.toggle("is-danger", left <= 60);
    if (left === 300) toast("5 minutes left.");
    if (left === 60) toast("1 minute left. Your answers will be submitted automatically.");
    if (left <= 0 && !submitting) submit(true);
  }
  function confirmSubmit() {
    var qs = paper.questions || [], missing = qs.filter(function (q) { return !answered(q); }).length, needDoc = paper.exam.document_required && !paper.document_name;
    if (needDoc) { toast("Upload the required document before you submit.", true); var up = root.querySelector(".ex-upload"); if (up) up.scrollIntoView({ behavior: "smooth" }); return; }
    if (!confirm((missing ? missing + " question" + (missing > 1 ? "s are" : " is") + " unanswered. " : "All questions are answered. ") + "Submit your exam now? You cannot change your answers after submitting.")) return;
    submit(false);
  }
  function submit(auto) {
    if (submitting || !paper) return; submitting = true; stopTimers();
    root.querySelectorAll("input,textarea,button").forEach(function (x) { x.disabled = true; });
    setSaved(auto ? "Time is up – submitting…" : "Submitting…", "pending");
    var tries = 0;
    (function attempt() {
      call({ action: "submit", session: paper.session, answers: answers, auto: auto }).then(function (r) { done(r, auto); }).catch(function (e) {
        if (e.code === "DOCUMENT_REQUIRED") { submitting = false; root.querySelectorAll("input,textarea,button").forEach(function (x) { x.disabled = false; }); timer = setInterval(tick, 1000); toast(e.message, true); return; }
        if (e.code === "SESSION_ENDED") return finishLocally("Your exam has already been submitted.");
        if (++tries < 4) return setTimeout(attempt, 1500 * tries);
        submitting = false; setSaved("Could not submit – check your connection", "bad");
        root.querySelectorAll("#exSubmit,#exSubmitTop").forEach(function (x) { x.disabled = false; });
        toast("We could not reach the server. Check your connection and press Submit again.", true);
      });
    })();
  }
  function done(r, auto) {
    var e = paper.exam; store(PAPER, null); paper = null; endSupervision(); var w = document.querySelector(".px-warn"); if (w) w.remove();
    root.innerHTML = '<section class="ex-done panel"><div class="ex-done-icon" aria-hidden="true">✓</div><h1>Exam submitted</h1><p><b>' + esc(e.title) + "</b> was submitted " + esc(when(r.submitted_at)) + (r.reason ? " automatically " + esc(r.reason) : auto || r.auto_submitted ? " automatically when time ran out" : "") + ".</p>" +
      (r.score != null ? '<p class="ex-result">Score: <b>' + esc(r.score) + " / " + esc(r.max_score) + "</b></p>" : '<p class="sub">Your tutor will review your answers and publish the result. Check it any time under <b>Check results</b> with your email and ID.</p>') +
      '<div class="row"><button class="btn" id="exBack" type="button">Back to my exams</button><button class="btn g" id="exOut" type="button">Sign out</button></div></section>';
    document.getElementById("exBack").onclick = refreshList; document.getElementById("exOut").onclick = signOut;
  }
  function endSupervision() { if (proctor) proctor.stop(); proctor = null; if (supervised && supervised.stream) supervised.stream.getTracks().forEach(function (t) { t.stop(); }); supervised = null; }
  function finishLocally(message) { endSupervision(); stopTimers(); store(PAPER, null); paper = null; submitting = false; toast(message, true); refreshList(); }
  function stopTimers() { clearInterval(timer); clearInterval(saveTimer); timer = saveTimer = null; document.body.classList.remove("ex-sitting"); }
  window.addEventListener("beforeunload", function (e) { if (paper && !submitting) { if (dirty) { try { navigator.sendBeacon && save(); } catch (_) { /* best effort */ } } e.preventDefault(); e.returnValue = ""; } });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden" && paper && dirty) save(); });

  // ---------------- results and result slip ----------------
  function loadResults(notice) {
    if (!creds) return showLogin(null, "results");
    root.innerHTML = '<div class="gate">Loading your results…</div>';
    call({ action: "results", email: creds.email, id: creds.id }).then(function (r) { showResults(r, typeof notice === "string" ? notice : null); }).catch(function (e) { showLogin(e.message, "results"); });
  }
  var STATE = { not_started: ["closed", "Not taken"], in_progress: ["progress", "In progress"], being_marked: ["submitted", "Being marked"], published: ["graded", "Result published"] };
  function showResults(data, notice) {
    stopTimers(); paper = null; who.textContent = data.name || ""; signOutBtn.hidden = false; results = data;
    var exams = data.exams || [];
    root.innerHTML = '<div class="ex-head"><div><h1>Exam status &amp; results</h1><p class="sub">The status of every exam you are registered for. Results appear once your tutor has marked and published them. Select a published result to view and print your result slip.</p></div><div class="row"><button class="btn g s" type="button" id="exToList">My exams</button><button class="btn g s" type="button" id="exReload">Refresh</button></div></div>' +
      (notice ? '<div class="notice s" role="status">' + esc(notice) + "</div>" : "") +
      (exams.length ? '<div class="ex-list">' + exams.map(function (x, i) {
        var st = STATE[x.state] || ["closed", x.state], r = x.result;
        return '<article class="ex-card panel"><div class="ex-card-top"><div><h2>' + esc(x.title) + "</h2>" + (x.course_name || x.course_code ? '<p class="sub">' + esc(x.course_name || x.course_code) + "</p>" : "") + '</div><span class="ex-state is-' + st[0] + '">' + esc(st[1]) + "</span></div>" +
          (r ? '<dl class="ex-facts"><div><dt>Score</dt><dd>' + esc(r.score) + " / " + esc(r.max_score) + "</dd></div><div><dt>Percentage</dt><dd>" + esc(r.percent != null ? r.percent + "%" : "—") + "</dd></div>" + (r.passed != null ? "<div><dt>Outcome</dt><dd>" + (r.passed ? "Pass" : "Below pass mark") + "</dd></div>" : "") + "<div><dt>Published</dt><dd>" + esc(when(r.published_at)) + '</dd></div></dl><div class="ex-actions"><button class="btn" type="button" data-slip="' + i + '">View and print result slip</button></div>'
            : x.state === "being_marked" ? '<p class="sub">Submitted ' + esc(when(x.submitted_at)) + ". Your answers are being marked. Check again later.</p>" : x.state === "in_progress" ? '<p class="sub">You have started this exam. Sign in under <b>Sit an exam</b> to continue before time runs out.</p>' : '<p class="sub">You have not taken this exam.</p>') + "</article>";
      }).join("") + "</div>" : '<div class="notice i">No exam records were found for these details.</div>');
    document.getElementById("exToList").onclick = refreshList; document.getElementById("exReload").onclick = loadResults;
    root.querySelectorAll("[data-slip]").forEach(function (b) { b.onclick = function () { showSlip(exams[Number(b.dataset.slip)], data); }; });
  }
  var KIND = { single: "Multiple choice", multiple: "Multiple answer", true_false: "True / False", short: "Short answer", essay: "Essay" };
  function showSlip(x, data) {
    var r = x.result, inst = data.institution || {}, design = inst.stationery_style || "ah_consult_diagonal";
    root.innerHTML = '<div class="ex-slip-tools"><button class="btn g s" type="button" id="exSlipBack">← Back to results</button><button class="btn" type="button" id="exPrint">Print or save as PDF</button></div>' +
      '<article class="ex-slip design-' + esc(design) + " accent-" + esc(inst.accent_color || "brand_orange") + (inst.show_watermark === false ? "" : " has-watermark") + '" aria-label="Result slip">' +
      '<header class="ex-slip-head">' + (inst.logo_url ? '<img src="' + esc(inst.logo_url) + '" alt="" class="ex-slip-logo">' : '<span class="ex-slip-mark" aria-hidden="true">AH</span>') +
      '<div><h2>' + esc(inst.organisation_name || "AH Consult Ltd") + "</h2>" + (inst.organisation_tagline ? '<p class="ex-slip-tag">' + esc(inst.organisation_tagline) + "</p>" : "") +
      '<p class="ex-slip-contact">' + esc([inst.postal_address, inst.phone, inst.email, inst.website].filter(function (v) { return v && String(v).trim(); }).join(" · ")) + "</p></div></header>" +
      '<h1 class="ex-slip-title">Examination Result Slip</h1>' +
      '<dl class="ex-slip-grid"><div><dt>Candidate</dt><dd>' + esc(data.name) + "</dd></div><div><dt>Candidate ID</dt><dd>" + esc(data.candidate_ref) + "</dd></div>" +
      "<div><dt>Examination</dt><dd>" + esc(x.title) + "</dd></div><div><dt>Course</dt><dd>" + esc(x.course_name || x.course_code || "—") + "</dd></div>" +
      "<div><dt>Date sat</dt><dd>" + esc(when(x.submitted_at)) + "</dd></div><div><dt>Slip reference</dt><dd>" + esc(r.slip_ref) + "</dd></div></dl>" +
      '<table class="ex-slip-table"><thead><tr><th>Section</th><th>Questions</th><th>Marks available</th><th>Marks scored</th></tr></thead><tbody>' +
      (r.sections || []).map(function (s) { return "<tr><td>" + esc(KIND[s.kind] || s.kind) + "</td><td>" + esc(s.questions) + "</td><td>" + esc(s.marks) + "</td><td>" + esc(Math.round(Number(s.score) * 100) / 100) + "</td></tr>"; }).join("") +
      '</tbody><tfoot><tr><th colspan="2">Total</th><th>' + esc(r.max_score) + "</th><th>" + esc(r.score) + "</th></tr></tfoot></table>" +
      '<div class="ex-slip-summary"><div><span>Percentage</span><b>' + esc(r.percent != null ? r.percent + "%" : "—") + "</b></div>" + (r.pass_mark != null ? "<div><span>Pass mark</span><b>" + esc(r.pass_mark) + "</b></div><div><span>Outcome</span><b class=\"" + (r.passed ? "is-pass" : "is-fail") + "\">" + (r.passed ? "PASS" : "BELOW PASS MARK") + "</b></div>" : "") + "</div>" +
      (r.feedback ? '<div class="ex-slip-feedback"><b>Examiner\'s comments</b><p>' + esc(r.feedback) + "</p></div>" : "") +
      '<footer class="ex-slip-foot"><div><span>Marked by</span><b>' + esc(r.marked_by || "Examiner") + "</b></div><div><span>Published</span><b>" + esc(when(r.published_at)) + "</b></div><div><span>Printed</span><b>" + esc(when(new Date().toISOString())) + '</b></div><p>This result slip was produced by the AH Student Hub Exam Portal. Check its authenticity with the institution using the slip reference.</p></footer></article>';
    document.getElementById("exSlipBack").onclick = function () { showResults(data); };
    document.getElementById("exPrint").onclick = function () { window.print(); };
    window.scrollTo(0, 0);
  }
  var results = null;

  // ---------------- boot ----------------
  creds = load(CREDS);
  var pending = load(PAPER);
  if (creds && pending && pending.exam) {
    root.innerHTML = '<div class="gate">Restoring your exam…</div>';
    call({ action: "login", email: creds.email, id: creds.id }).then(function (data) {
      showList(data); var x = (data.exams || []).filter(function (e) { return e.id === pending.exam && e.attempt_status === "in_progress"; })[0];
      if (!x) { store(PAPER, null); return; }
      if (x.proctoring_enabled && x.require_camera !== false) { toast("Your exam is still running. Turn your camera back on to continue.", true); confirmStart(x); }
      else start(x.id).catch(function (e) { store(PAPER, null); if (!e.handled) refreshList(); });
    }).catch(function (e) { showLogin(e.message); });
  }
  else if (creds) { root.innerHTML = '<div class="gate">Loading your exams…</div>'; call({ action: "login", email: creds.email, id: creds.id }).then(listOrStatus).catch(function (e) { showLogin(e.message); }); }
  else showLogin();
})();
