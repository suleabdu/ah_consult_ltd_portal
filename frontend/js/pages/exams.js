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
  var creds = null, list = null, paper = null, answers = {}, skew = 0, timer = null, saveTimer = null, dirty = false, saving = false, submitting = false, lastSaved = null;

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
  function call(body) {
    return fetch(FN, { method: "POST", headers: { apikey: C.SUPABASE_ANON_KEY, Authorization: "Bearer " + C.SUPABASE_ANON_KEY, "Content-Type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || "Something went wrong. Please try again."); e.code = j.code; e.status = r.status; throw e; } return j; }); });
  }
  function upload(file) {
    var fd = new FormData(); fd.append("session", paper.session); fd.append("file", file);
    return fetch(FN, { method: "POST", headers: { apikey: C.SUPABASE_ANON_KEY, Authorization: "Bearer " + C.SUPABASE_ANON_KEY }, body: fd })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || "Upload failed."); e.code = j.code; throw e; } return j; }); });
  }

  // ---------------- sign in ----------------
  function showLogin(message) {
    stopTimers(); paper = null; who.textContent = ""; signOutBtn.hidden = true;
    root.innerHTML = '<section class="ex-login"><div class="ex-login-card panel"><p class="ex-kicker">AH Student Hub</p><h1>Exam Portal</h1>' +
      '<p class="sub">Sign in with the <b>email address</b> and <b>ID</b> your tutor registered for you. Your ID is your password.</p>' +
      (message ? '<div class="notice e" role="alert">' + esc(message) + "</div>" : "") +
      '<form id="exLogin" novalidate><label class="f" for="exEmail">Email address</label><input class="in" id="exEmail" type="email" autocomplete="email" inputmode="email" required maxlength="254" value="' + esc(creds && creds.email || "") + '">' +
      '<label class="f" for="exId">Candidate ID (password)</label><div class="ex-pass"><input class="in" id="exId" type="password" autocomplete="current-password" required maxlength="64" spellcheck="false"><button type="button" class="btn g s" id="exShow" aria-pressed="false">Show</button></div>' +
      '<button class="btn ex-wide" type="submit" id="exGo">Sign in</button></form>' +
      '<p class="ex-help">Having trouble? Check the email and ID with your tutor. Use one browser tab only while you sit an exam.</p></div></section>';
    var form = document.getElementById("exLogin"), id = document.getElementById("exId");
    document.getElementById("exShow").onclick = function () { var on = id.type === "password"; id.type = on ? "text" : "password"; this.textContent = on ? "Hide" : "Show"; this.setAttribute("aria-pressed", String(on)); };
    form.onsubmit = function (e) {
      e.preventDefault();
      var email = document.getElementById("exEmail").value.trim(), ref = id.value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return toast("Enter a valid email address.", true);
      if (ref.length < 2) return toast("Enter your candidate ID.", true);
      var btn = document.getElementById("exGo"); btn.disabled = true; btn.textContent = "Signing in…";
      call({ action: "login", email: email, id: ref }).then(function (data) { creds = { email: email, id: ref }; store(CREDS, creds); showList(data); })
        .catch(function (err) { btn.disabled = false; btn.textContent = "Sign in"; toast(err.message, true); });
    };
    (creds && creds.email ? id : document.getElementById("exEmail")).focus();
  }
  function signOut() { store(CREDS, null); store(PAPER, null); creds = null; showLogin(); }
  signOutBtn.onclick = function () { if (paper && !confirm("You are in the middle of an exam. Your answers are saved, and you can sign in again to continue before time runs out. Sign out?")) return; signOut(); };

  // ---------------- exam list ----------------
  function stateOf(x) {
    var t = now(), opens = x.opens_at ? Date.parse(x.opens_at) : null, closes = x.closes_at ? Date.parse(x.closes_at) : null;
    if (x.attempt_status === "graded") return ["graded", "Marked"];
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
        var result = x.attempt_status === "graded" && x.graded_score != null ? '<p class="ex-result"><b>Result:</b> ' + esc(x.graded_score) + " / " + esc(x.total_marks) + "</p>" + (x.feedback ? '<p class="ex-feedback"><b>Feedback:</b> ' + esc(x.feedback) + "</p>" : "")
          : x.score != null ? '<p class="ex-result"><b>Score:</b> ' + esc(x.score) + " / " + esc(x.total_marks) + "</p>" : x.attempt_status ? '<p class="sub">Submitted ' + esc(when(x.submitted_at)) + ". Your tutor will release the result.</p>" : "";
        return '<article class="ex-card panel"><div class="ex-card-top"><div><h2>' + esc(x.title) + "</h2>" + (x.course_name || x.course_code ? '<p class="sub">' + esc(x.course_name || x.course_code) + "</p>" : "") + '</div><span class="ex-state is-' + st[0] + '">' + esc(st[1]) + "</span></div>" +
          '<dl class="ex-facts"><div><dt>Time allowed</dt><dd>' + esc(mins(x.duration_minutes)) + "</dd></div><div><dt>Questions</dt><dd>" + esc(x.question_count) + " · " + esc(marks(x.total_marks)) + "</dd></div>" +
          (x.opens_at ? "<div><dt>Opens</dt><dd>" + esc(when(x.opens_at)) + "</dd></div>" : "") + (x.closes_at ? "<div><dt>Closes</dt><dd>" + esc(when(x.closes_at)) + "</dd></div>" : "") +
          "<div><dt>Document upload</dt><dd>" + (x.document_required ? "Required (" + esc((x.allowed_file_types || []).join(", ").toUpperCase()) + ", up to " + esc(x.max_file_mb) + " MB)" : "Not required") + "</dd></div></dl>" +
          (x.requirements ? '<div class="ex-req"><b>Requirements</b><p>' + esc(x.requirements) + "</p></div>" : "") + result + (action ? '<div class="ex-actions">' + action + "</div>" : "") + "</article>";
      }).join("") + "</div>" : '<div class="notice i">You are not registered for any published exam yet. If you expected one, contact your tutor.</div>');
    document.getElementById("exRefresh").onclick = function () { refreshList(); };
    root.querySelectorAll("[data-start]").forEach(function (b) { b.onclick = function () { confirmStart(exams.filter(function (x) { return x.id === b.dataset.start; })[0]); }; });
  }
  function refreshList() {
    if (!creds) return showLogin();
    root.innerHTML = '<div class="gate">Loading your exams…</div>';
    call({ action: "login", email: creds.email, id: creds.id }).then(showList).catch(function (e) { showLogin(e.message); });
  }
  function confirmStart(x) {
    if (!x) return;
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
    go.onclick = function () { go.disabled = true; go.textContent = "Opening…"; start(x.id).then(function () { m.remove(); }, function (e) { m.remove(); toast(e.message, true); refreshList(); }); };
    (agree || go).focus();
  }

  // ---------------- sitting the exam ----------------
  function start(examId) {
    return call({ action: "start", email: creds.email, id: creds.id, exam_id: examId }).then(function (p) {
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
    var e = paper.exam, qs = paper.questions || [];
    who.textContent = paper.candidate_name || who.textContent; signOutBtn.hidden = false;
    root.innerHTML = '<div class="ex-bar" role="region" aria-label="Exam status"><div class="ex-bar-title"><b>' + esc(e.title) + '</b><span id="exProgress" class="sub"></span></div><span id="exSaved" class="ex-saved" aria-live="polite"></span><div class="ex-timer" id="exTimer" role="timer" aria-live="off" title="Time remaining">--:--</div><button class="btn" id="exSubmitTop" type="button">Submit</button></div>' +
      '<div class="ex-paper"><nav class="ex-nav" aria-label="Questions">' + qs.map(function (q, i) { return '<a href="#qq' + i + '" data-nav="' + q.id + '">' + (i + 1) + "</a>"; }).join("") + "</nav><div class=\"ex-sheet\">" +
      (e.instructions ? '<div class="ex-req panel"><b>Instructions</b><p>' + esc(e.instructions) + "</p></div>" : "") +
      qs.map(qHtml).join("") +
      (e.document_required ? '<section class="ex-q panel ex-upload"><div class="ex-q-head"><span class="ex-q-no">Document upload (required)</span></div><p class="ex-q-text">' + esc(e.document_instructions || "Upload your document for this exam.") + '</p><p class="sub">Accepted: ' + esc((e.allowed_file_types || []).join(", ").toUpperCase()) + " · up to " + esc(e.max_file_mb) + ' MB. Uploading again replaces the earlier file.</p><input type="file" id="exFile" class="in" accept="' + esc((e.allowed_file_types || []).map(function (t) { return "." + t; }).join(",")) + '"><p id="exFileState" class="ex-file-state">' + (paper.document_name ? "Uploaded: <b>" + esc(paper.document_name) + "</b>" : "No document uploaded yet.") + "</p></section>" : "") +
      '<div class="ex-end"><button class="btn" id="exSubmit" type="button">Submit exam</button><p class="sub">You can change your answers until you submit or time runs out.</p></div></div></div>';
    root.addEventListener("input", onAnswer); root.addEventListener("change", onAnswer);
    document.getElementById("exSubmit").onclick = confirmSubmit; document.getElementById("exSubmitTop").onclick = confirmSubmit;
    var file = document.getElementById("exFile"); if (file) file.onchange = onFile;
    progress(); tick(); timer = setInterval(tick, 1000); saveTimer = setInterval(function () { if (dirty) save(); }, 20000);
    window.scrollTo(0, 0);
    if (paper.resumed) toast("Welcome back. Your saved answers have been restored.");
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
    return call({ action: "save", session: paper.session, answers: answers }).then(function (r) {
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
    var e = paper.exam; store(PAPER, null); paper = null;
    root.innerHTML = '<section class="ex-done panel"><div class="ex-done-icon" aria-hidden="true">✓</div><h1>Exam submitted</h1><p><b>' + esc(e.title) + "</b> was submitted " + esc(when(r.submitted_at)) + (auto || r.auto_submitted ? " automatically when time ran out" : "") + ".</p>" +
      (r.score != null ? '<p class="ex-result">Score: <b>' + esc(r.score) + " / " + esc(r.max_score) + "</b></p>" : '<p class="sub">Your tutor will review your answers and release the result.</p>') +
      '<div class="row"><button class="btn" id="exBack" type="button">Back to my exams</button><button class="btn g" id="exOut" type="button">Sign out</button></div></section>';
    document.getElementById("exBack").onclick = refreshList; document.getElementById("exOut").onclick = signOut;
  }
  function finishLocally(message) { stopTimers(); store(PAPER, null); paper = null; submitting = false; toast(message, true); refreshList(); }
  function stopTimers() { clearInterval(timer); clearInterval(saveTimer); timer = saveTimer = null; }
  window.addEventListener("beforeunload", function (e) { if (paper && !submitting) { if (dirty) { try { navigator.sendBeacon && save(); } catch (_) { /* best effort */ } } e.preventDefault(); e.returnValue = ""; } });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden" && paper && dirty) save(); });

  // ---------------- boot ----------------
  creds = load(CREDS);
  var pending = load(PAPER);
  if (creds && pending && pending.exam) { root.innerHTML = '<div class="gate">Restoring your exam…</div>'; start(pending.exam).catch(function () { store(PAPER, null); refreshList(); }); }
  else if (creds) refreshList();
  else showLogin();
})();
