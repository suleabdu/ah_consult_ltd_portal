/* =============================================================================
   js/pages/exams.js  -  AH Student Hub Exam Portal (/exams)

   Candidates sign in with the email address and ID their tutor registered (the
   ID is their password), see the exams they are registered for, and sit an
   exam against a timer. The server sets and enforces the deadline; this page
   shows the countdown, saves answers automatically, uploads the required
   document and submits automatically when time runs out.
   No score is shown here (V20.14): each exam shows its status, and "See my full result" signs in to the Student Portal with the same
   email and ID (V20.12), so nothing has to be typed again unless the student chose a password.
   All requests go to the exam-portal Edge Function.
   ============================================================================= */
(function () {
  "use strict";
  var C = window.APPLY_CONFIG, root = document.getElementById("exRoot"), who = document.getElementById("exWho") || document.createElement("span"), signOutBtn = document.getElementById("so") || document.createElement("button");
  var CREDS = "ahct_exam_creds", PAPER = "ahct_exam_paper";
  var proctor = null, supervised = null, creds = null, secret = "", list = null, paper = null, answers = {}, skew = 0, timer = null, saveTimer = null, dirty = false, saving = false, submitting = false, lastSaved = null, cbt = null;

  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var when = function (x) { return x ? new Date(x).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : ""; };
  var mins = function (m) { m = Number(m) || 0; var h = Math.floor(m / 60), r = m % 60; return (h ? h + " hr" + (h > 1 ? "s" : "") : "") + (h && r ? " " : "") + (r ? r + " min" : ""); };
  var marks = function (n) { n = Number(n) || 0; return (Math.round(n * 100) / 100) + " mark" + (n === 1 ? "" : "s"); };
  var now = function () { return Date.now() + skew; };

  // ---------------- signed-in layout ----------------
  // Every signed-in screen uses the same frame: a candidate panel on the left (one third) with
  // the candidate's details and the main actions (Log out, Submit, Start / Retake), and the work
  // area on the right (two thirds) for exams, questions or results. On phones the panel sits
  // above the work area; while an exam is running it stays pinned with the timer and Submit.
  function candidateHtml(name) {
    return '<div class="ex-cand"><span class="ex-cand-label">Candidate</span><b class="ex-cand-name">' + esc(name || "Candidate") + "</b>" +
      (creds ? '<span class="ex-cand-line">' + esc(creds.email) + '</span><span class="ex-cand-line">ID: <b>' + esc(creds.id) + "</b></span>" : "") + "</div>";
  }
  // Every screen (signed out and signed in) uses one frame, as in the agreed layout:
  //   left, top:     the candidate (signed in) or the sign-in form (signed out);
  //   left, below:   exam instructions, then the current and upcoming exams;
  //   right (large): the page title, then the exams, the questions or the results.
  // On phones the boxes stack in the order that suits each screen (see exams.css).
  function frame(view, profHtml, infoHtml, mainHtml) {
    var signed = view !== "login";
    document.body.classList.toggle("ex-signed", signed);
    return '<div class="ex-frame" data-view="' + view + '">' +
      '<aside class="ex-prof panel" aria-label="' + (signed ? "Candidate details" : "Sign in") + '"' + (view === "paper" ? "" : " data-ln") + ">" + profHtml +
      (signed ? '<button type="button" class="btn g ex-logout" data-logout>' + (paper && paper.practice ? "Leave practice" : "Log out") + "</button>" : "") + "</aside>" +
      '<section class="ex-work panel" aria-label="' + (view === "paper" ? "Exam questions" : view === "login" ? "About the Exam Portal" : view === "results" ? "Your results" : "Your exams") + '">' + mainHtml + "</section>" +
      '<aside class="ex-info panel" aria-label="Exam instructions and schedule">' + infoHtml + "</aside></div>";
  }
  var RULES = '<h2 class="ex-box-title">Exam instructions</h2><ul class="ex-rules">' +
    "<li>You can start an exam only between its opening and closing times.</li>" +
    "<li>Sit one exam at a time, in one browser tab.</li>" +
    "<li>The timer starts when you press <b>Start</b> and does not pause.</li>" +
    "<li>Answers save automatically. When time runs out, the exam is submitted for you.</li></ul>";
  // Current and upcoming exams for the signed-in candidate (left, below the instructions).
  function upcomingHtml(exams, skipId) {
    var cur = [], soon = [];
    (exams || []).forEach(function (x) { if (x.id === skipId) return; var k = stateOf(x)[0]; if (x.can_retake || k === "open" || k === "progress") cur.push(x); else if (k === "soon" || k === "paper") soon.push(x); });
    soon.sort(function (a, b) { return Date.parse(a.opens_at || 0) - Date.parse(b.opens_at || 0); });
    var li = function (x, isNow) { return "<li><b>" + esc(x.title) + "</b><small>" + (isNow ? (x.closes_at ? "Open until " + esc(when(x.closes_at)) : "Open now") : x.opens_at ? (offline(x) ? "On " : "Opens ") + esc(when(x.opens_at)) : offline(x) ? "Your tutor gives you the date" : "") + "</small></li>"; };
    return '<h3 class="ex-box-sub">Current exams</h3>' + (cur.length ? '<ul class="ex-sched">' + cur.map(function (x) { return li(x, true); }).join("") + "</ul>" : '<p class="sub">None open right now.</p>') +
      '<h3 class="ex-box-sub">Upcoming exams</h3>' + (soon.length ? '<ul class="ex-sched">' + soon.slice(0, 6).map(function (x) { return li(x, false); }).join("") + "</ul>" : '<p class="sub">None scheduled yet.</p>');
  }
  root.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-logout],[data-full-result],[data-practice]"); if (!b) return;
    if (b.hasAttribute("data-practice")) practice(); else if (b.hasAttribute("data-logout")) logout(); else fullResult(b);
  });
  // Opens the Student Portal results with the details already used here. The password just typed is only in this
  // page's memory (never stored), so after a refresh a student with a personal password is asked for it again.
  function library() {
    if (window.supabase && window.supabase.createClient) return Promise.resolve();
    return new Promise(function (ok, no) { var s = document.createElement("script"); s.src = "/vendor/supabase.min.js"; s.onload = ok; s.onerror = function () { s.remove(); no(new Error("The page could not be loaded. Check your connection and try again.")); }; document.head.appendChild(s); });
  }
  function fullResult(b) {
    if (!creds) return showLogin();
    var label = b.textContent; b.disabled = true; b.textContent = "Opening your result…";
    library().then(function () {
      var sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY), email = creds.email.trim().toLowerCase();
      return sb.auth.getSession().then(function (s) {
        var u = s.data && s.data.session && s.data.session.user;
        if (u && String(u.email || "").toLowerCase() === email) return {};
        var ids = [secret, list && list.candidate_ref, creds.id, creds.id.toUpperCase()].filter(function (v, i, a) { return v && a.indexOf(v) === i; });
        // Supabase answers "invalid credentials" for a wrong password; anything else (too many tries, no network) is shown as it is.
        var next = function (i) { return sb.auth.signInWithPassword({ email: email, password: ids[i] }).then(function (r) { return r.error && /invalid/i.test(r.error.message) && i + 1 < ids.length ? next(i + 1) : r; }); };
        return next(0);
      });
    }).then(function (r) {
      if (!r.error) { location.assign("/portal#results"); return; }
      if (!/invalid/i.test(r.error.message)) throw new Error(/rate|many/i.test(r.error.message) ? "Too many attempts. Wait a few minutes and try again." : "Your result could not be opened. Please try again.");
      try { localStorage.setItem("ahct_email", creds.email); sessionStorage.setItem("ahct_auth_flash", "Sign in with the password you chose for your Student Portal. Forgot it? Use the reset link below."); } catch (e) { /* private mode */ }
      location.assign("/apply?next=results#signin");
    }).catch(function (e) { b.disabled = false; b.textContent = label; toast(e.message || "Your result could not be opened. Please try again.", true); });
  }
  function logout() {
    if (paper && paper.practice) return leavePractice();
    if (paper && !confirm("You are in the middle of an exam. Your answers are saved, and you can sign in again to continue before time runs out. Log out?")) return;
    signOut();
  }
  // Sign-in loads the exam list and the status of each exam. The full result is in the Student Portal.
  // After signing in, every request carries the signed pass; the password itself is not kept.
  function me(o) { return Object.assign(o, creds.pass ? { pass: creds.pass } : { email: creds.email, id: secret || creds.id }); }
  function loadBoth() { return call(me({ action: "login" })).then(function (d) { if (creds && d.pass) { creds = { email: creds.email, id: d.candidate_ref || creds.id, pass: d.pass }; store(CREDS, creds); } return d; }); }
  // Why a registered student cannot start, in words addressed to them.
  function barred(x) { var w = { "not registered as a student": "you are not registered as a student", "not admitted yet": "you are not admitted yet", "student record is archived": "your student record is archived", "has deferred this course": "you have deferred this course", "takes this course in a later intake": "this course is planned for a later intake. Add it from My courses with your package reference", "not on this course": "you are not on this course" }; return "You cannot start this exam, because " + (w[x.not_eligible] || "your student record has changed") + ". Please contact the training office."; }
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
    if (paper && paper.practice) return Promise.resolve({ submitted_at: new Date(now()).toISOString() });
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
  function showLogin(message) {
    var typed = document.getElementById("exEmail"); typed = typed ? typed.value.trim() : "";
    stopTimers(); leaveScreen(); paper = null; who.textContent = ""; signOutBtn.hidden = true; document.body.classList.remove("ex-signed");
    // Details handed over from the Student Portal ("Start this exam"): used once, then deleted.
    var handoff = null;
    try { handoff = JSON.parse(sessionStorage.getItem("ahExamHandoff") || "null"); sessionStorage.removeItem("ahExamHandoff"); } catch (e) { handoff = null; }
    if (handoff && (!handoff.t || Date.now() - handoff.t > 600000)) handoff = null;
    var signIn = '<div class="ex-login-card"><h2 class="ex-login-title">Sign in to your exam</h2>' +
      '<p class="sub">Use the same <b>email address</b> and <b>password</b> as your Student Portal.</p>' +
      (handoff ? '<div class="notice i" role="status">Your details were filled in from your Student Portal. Type your password, then press <b>Continue</b>.</div>' : "") +
      (message ? '<div class="notice e" role="alert">' + esc(message) + "</div>" : "") +
      '<form id="exLogin" novalidate><label class="f" for="exEmail">Email address</label><input class="in" id="exEmail" type="email" autocomplete="email" inputmode="email" required maxlength="254" value="' + esc(typed || handoff && handoff.email || creds && creds.email || "") + '">' +
      '<label class="f" for="exId">Password</label><div class="ex-pass"><input class="in" id="exId" type="password" autocomplete="current-password" required maxlength="72" spellcheck="false" aria-describedby="exIdHint"><button type="button" class="btn g s" id="exShow" aria-pressed="false">Show</button></div><p class="ex-hint" id="exIdHint">This is your student ID, unless you chose your own password.</p>' +
      '<p class="ex-field-error" id="exErr" role="alert" hidden></p>' +
      '<button class="btn ex-wide" type="submit" id="exGo">Continue</button></form>' +
      '<div class="ex-try"><p class="sub">New to online exams? Try the screen first. Nothing is saved or marked.</p><button class="btn g ex-wide" type="button" data-practice>Try a practice exam</button></div></div>';
    var about = '<h1 class="ex-page-title">Exam Portal</h1><p class="ex-lead">Sit your registered exams, and open your full result when it is ready.</p>' +
      '<ol class="ex-steps"><li><b>Sign in</b><span>Use your email address and Student Portal password.</span></li>' +
      "<li><b>Start the open exam</b><span>Your exams are listed with their opening and closing times.</span></li>" +
      "<li><b>Answer and submit</b><span>Your answers save as you go. Press Submit when you finish.</span></li>" +
      "<li><b>See your result</b><span>One press opens your full result in your Student Portal, as soon as a course is complete.</span></li></ol>" +
      '<div class="ex-placeholder" aria-hidden="true">Your exam questions appear here after you sign in and start an exam.</div>' +
      '<p class="ex-help">Already a student? <a href="/portal#exams">Open Exams in your Student Portal</a> and press <b>Start this exam</b>: no need to sign in again.</p>';
    var sched = RULES + '<div id="exSchedule" class="ex-schedule" aria-live="polite" aria-labelledby="exSchedTitle">' + (schedData ? scheduleHtml(schedData) : '<h2 id="exSchedTitle" class="ex-box-title">Current and upcoming exams</h2><p class="sub">Checking which exams are open…</p>') + "</div>";
    root.innerHTML = frame("login", signIn, sched, about);
    // The schedule is cached and refreshes quietly in the background (only when it is more
    // than a minute old).
    if (!schedData || Date.now() - schedAt > 60000) loadSchedule(); else armSchedule();
    var form = document.getElementById("exLogin"), id = document.getElementById("exId");
    document.getElementById("exShow").onclick = function () { var on = id.type === "password"; id.type = on ? "text" : "password"; this.textContent = on ? "Hide" : "Show"; this.setAttribute("aria-pressed", String(on)); };
    form.onsubmit = function (e) {
      e.preventDefault();
      var email = document.getElementById("exEmail").value.trim(), ref = id.value;
      var err = document.getElementById("exErr"), bad = function (el, msg) { err.textContent = msg; err.hidden = false; el.setAttribute("aria-invalid", "true"); el.focus(); };
      document.getElementById("exEmail").removeAttribute("aria-invalid"); id.removeAttribute("aria-invalid"); err.hidden = true;
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) return bad(document.getElementById("exEmail"), "Enter a valid email address, for example name@example.com.");
      if (ref.trim().length < 2) return bad(id, "Enter your password. It is your student ID, unless you chose your own.");
      var btn = document.getElementById("exGo"), label = btn.textContent; btn.disabled = true; btn.textContent = "Signing in…";
      creds = { email: email, id: "" }; secret = ref; results = null;
      loadBoth().then(listOrStatus)
        .catch(function (e2) { creds = null; secret = ""; btn.disabled = false; btn.textContent = label; err.textContent = e2.message; err.hidden = false; });
    };
    // Focus without scrolling: on phones this would otherwise jump past the page header.
    (typed || creds && creds.email ? id : document.getElementById("exEmail")).focus({ preventScroll: true });
  }
  // Public schedule: what is open now and what is coming up, or a clear notice that no exam is
  // open (nothing published yet, or every closing time has passed). Refreshes every minute.
  var schedTimer = null, schedData = null, schedAt = 0, schedKey = "";
  function armSchedule() {
    clearTimeout(schedTimer);
    schedTimer = setTimeout(function () { if (document.getElementById("exSchedule")) { if (document.hidden) armSchedule(); else loadSchedule(); } }, 60000);
  }
  function loadSchedule() {
    clearTimeout(schedTimer);
    call({ action: "schedule" }).then(function (d) {
      if (d.server_now) skew = Date.parse(d.server_now) - Date.now();
      schedAt = Date.now();
      var key = JSON.stringify([d.open, d.upcoming, d.last_closed_at]);
      // Repaint only when something actually changed, so a background refresh is invisible.
      if (key !== schedKey || !document.querySelector("#exSchedule .ex-sched-state")) { schedKey = key; schedData = d; renderSchedule(d); }
      armSchedule();
    }).catch(function () {
      var box = document.getElementById("exSchedule");
      if (box && !schedData) { var sub = box.querySelector(".sub"); if (sub) sub.textContent = "The exam schedule could not be loaded. Registered candidates can still sign in."; }
      armSchedule();
    });
  }
  function scheduleHtml(d) {
    var open = d.open || [], soon = d.upcoming || [];
    var item = function (x, isOpen) {
      return '<li><b>' + esc(x.title) + "</b>" + (x.course ? '<span class="sub"> · ' + esc(x.course) + "</span>" : "") + "<br><small>" +
        (isOpen ? (x.closes_at ? "Open until " + esc(when(x.closes_at)) : "Open now") : "Opens " + esc(when(x.opens_at)) + (x.closes_at ? " · closes " + esc(when(x.closes_at)) : "")) +
        " · " + esc(mins(x.duration_minutes)) + "</small></li>";
    };
    return '<h2 id="exSchedTitle" class="ex-box-title">Current and upcoming exams</h2>' +
      (open.length ? '<p class="ex-sched-state is-open"><span aria-hidden="true">●</span> ' + open.length + " exam" + (open.length > 1 ? "s are" : " is") + " open now</p><ul class=\"ex-sched\">" + open.map(function (x) { return item(x, true); }).join("") + "</ul>" : "") +
      (soon.length ? '<h3 class="ex-box-sub">Coming up</h3><ul class="ex-sched">' + soon.map(function (x) { return item(x, false); }).join("") + "</ul>" : "") +
      (!open.length && !soon.length ? '<div class="ex-sched-none"><p class="ex-sched-state is-none">No exam is open at the moment.</p><p class="sub">' + (d.last_closed_at ? "The most recent exam closed on " + esc(when(d.last_closed_at)) + ". " : "") + "No exam is scheduled yet. Your tutor will give you the date, time and your sign-in details before the next exam. Check back here at the opening time.</p></div>" : "") +
      '<p class="ex-help">Only registered candidates can sit an exam. Times are shown in your device&rsquo;s time zone.</p>';
  }
  function renderSchedule(d) {
    var box = document.getElementById("exSchedule"); if (!box) return;
    box.innerHTML = scheduleHtml(d);
  }
  function signOut() { endSupervision(); store(CREDS, null); store(PAPER, null); creds = null; secret = ""; results = null; showLogin(); }
  signOutBtn.onclick = logout;

  // ---------------- exam list ----------------
  // Paper and practical exams are listed like the others, but are not started on this page.
  function offline(x) { return !!x.exam_mode && x.exam_mode !== "online"; }
  // A marked exam shows no score here: it counts towards the full result in the Student Portal.
  function markedHtml(x) {
    if (x.absent) return '<p class="ex-score"><b>Absent</b><span>You are recorded as absent from this exam. Contact your tutor if this is wrong.</span></p>';
    return '<p class="ex-score"><b>' + (x.full_result_ready ? "Result ready" : "Marked") + "</b><span>" + (x.full_result_ready ? "Your result is ready to view." : "Your result opens when attendance, CA and the exam of this course are complete.") + "</span></p>";
  }
  function stateOf(x) {
    var t = now(), opens = x.opens_at ? Date.parse(x.opens_at) : null, closes = x.closes_at ? Date.parse(x.closes_at) : null;
    if (x.attempt_status === "graded") return x.result_ready ? ["graded", x.absent ? "Absent" : x.full_result_ready ? "Result ready" : "Marked"] : ["submitted", "Being marked"];
    if (x.attempt_status === "submitted") return ["submitted", "Submitted"];
    if (x.attempt_status === "in_progress") return x.deadline_at && Date.parse(x.deadline_at) < t ? ["submitted", "Time ended"] : ["progress", "In progress"];
    if (x.status !== "published" || (closes && closes <= t)) return ["closed", "Closed"];
    if (x.not_eligible) return ["closed", "Not available to you"];
    if (offline(x)) return ["paper", x.exam_mode === "practical" ? "Practical exam" : "Paper exam"];
    if (opens && opens > t) return ["soon", "Opens " + when(x.opens_at)];
    return ["open", "Open now"];
  }
  // Attempts so far, which one counts, and how many remain (migration 082).
  function historyHtml(x) {
    var h = x.history || [], allowed = Number(x.attempts_allowed) || 1, used = Number(x.attempts_used) || h.length;
    return '<div class="ex-history"><b>Attempts: ' + used + " of " + allowed + " used</b>" + (used > 1 ? ' <span class="pill info">Retaken ' + (used - 1) + " time" + (used - 1 === 1 ? "" : "s") + "</span>" : "") + (allowed > 1 ? ' <span class="sub">(' + (x.retake_policy === "latest" ? "your latest attempt counts" : "your highest marked attempt counts") + "; a retake is offered only if an attempt was submitted automatically, and only while the exam is open)</span>" : "") +
      (h.length ? '<ol class="ex-attempts">' + h.map(function (a) {
        var s = a.status === "in_progress" ? "In progress" : a.status === "graded" ? "Marked" : "Submitted, being marked";
        return "<li><span>Attempt " + esc(a.attempt_no) + "</span><span>" + esc(a.submitted_at ? when(a.submitted_at) : when(a.started_at)) + "</span><span>" + esc(s) + (a.auto_submitted ? " · submitted automatically" : "") + "</span>" + (a.counts && h.length > 1 ? '<span class="ex-counts">Counts</span>' : "") + "</li>";
      }).join("") + "</ol>" : "") + "</div>";
  }
  function examCard(x, busy) {
    var st = stateOf(x), id = esc(x.id), hist = x.history || [], last = hist[hist.length - 1], other = busy && busy !== x.id;
    var lockBtn = '<button class="btn" type="button" disabled title="Submit the exam you are sitting first">Finish your current exam first</button>';
    var action = x.not_eligible ? "" : x.can_retake ? (other ? lockBtn : '<button class="btn" data-start="' + id + '">Retake exam (attempt ' + (Number(x.attempts_used) + 1) + " of " + esc(x.attempts_allowed) + ")</button>")
      : st[0] === "progress" ? '<button class="btn" data-start="' + id + '">Resume exam</button>'
      : st[0] === "open" ? (other ? lockBtn : '<button class="btn" data-start="' + id + '">Start exam</button>')
      : st[0] === "soon" ? '<button class="btn g" type="button" disabled>Opens ' + esc(when(x.opens_at)) + "</button>" : "";
    var retakeNote = x.not_eligible && x.status === "published" ? '<div class="notice w" role="note">' + esc(barred(x)) + "</div>" : x.can_retake ? '<div class="ex-retake-note" role="note"><b>Retake available.</b> ' + (last && last.auto_submitted ? "Your last attempt was submitted automatically" : "Your last attempt was voided") + ", so you may sit this exam again" + (x.closes_at ? " until <b>" + esc(when(x.closes_at)) + "</b>" : " while it is open") + ". " + (x.retake_policy === "latest" ? "Your latest attempt counts." : "Your highest marked attempt counts.") + "</div>" : "";
    var result = x.result_ready ? '<div class="ex-portal-note">' + markedHtml(x) + '<button class="btn s" type="button" data-full-result>See my full result</button></div>'
      : x.attempt_status && x.attempt_status !== "in_progress" ? '<p class="sub">Submitted ' + esc(when(x.submitted_at)) + ". Your tutor is marking it.</p>"
      : st[0] === "paper" ? '<p class="sub">This exam is ' + (x.exam_mode === "practical" ? "a practical" : "written on paper") + ". Your tutor tells you where to go.</p>" : "";
    var histHtml = hist.length > 1 || Number(x.retakes_allowed) > 0 ? historyHtml(x) : "";
    return '<article class="ex-card panel is-' + st[0] + '"><div class="ex-card-top"><div><h3>' + esc(x.title) + "</h3>" + (x.course_name || x.course_code ? '<p class="sub">' + esc(x.course_name || x.course_code) + "</p>" : "") + '</div><span class="ex-state is-' + st[0] + '">' + esc(x.can_retake && !x.not_eligible ? "Retake available" : st[1]) + "</span></div>" +
      '<dl class="ex-facts"><div><dt>Time allowed</dt><dd>' + esc(mins(x.duration_minutes)) + "</dd></div><div><dt>" + (Number(x.question_count) ? "Questions" : "Marks") + "</dt><dd>" + (Number(x.question_count) ? esc(x.question_count) + " · " : "") + esc(marks(x.total_marks)) + "</dd></div>" +
      (x.opens_at ? "<div><dt>Opens</dt><dd>" + esc(when(x.opens_at)) + "</dd></div>" : "") + (x.closes_at ? "<div><dt>Closes</dt><dd>" + esc(when(x.closes_at)) + "</dd></div>" : "") +
      (offline(x) ? "" : "<div><dt>Document upload</dt><dd>" + (x.document_required ? "Required (" + esc((x.allowed_file_types || []).join(", ").toUpperCase()) + ", up to " + esc(x.max_file_mb) + " MB)" : "Not required") + "</dd></div>") + "</dl>" +
      (x.requirements && (st[0] === "open" || st[0] === "soon" || st[0] === "paper" || x.can_retake) ? '<div class="ex-req"><b>Requirements</b><p>' + esc(x.requirements) + "</p></div>" : "") + retakeNote + result + histHtml + (action ? '<div class="ex-actions">' + action + "</div>" : "") + "</article>";
  }
  function showList(data, notice) {
    stopTimers(); leaveScreen(); paper = null; list = data; if (data.server_now) skew = Date.parse(data.server_now) - Date.now();
    who.textContent = data.name || ""; signOutBtn.hidden = false;
    var exams = data.exams || [], now_ = [], soon = [], done = [];
    exams.forEach(function (x) { var k = stateOf(x)[0]; (x.can_retake || k === "open" || k === "progress" ? now_ : k === "soon" || k === "paper" ? soon : done).push(x); });
    // One exam at a time: while one is running, the others cannot be started (migration 085).
    var running = exams.filter(function (x) { return stateOf(x)[0] === "progress"; })[0], busy = running ? running.id : null;
    // Many exams (a student may have dozens): each group is sorted, shows the first few cards and
    // a "Show more" button; a filter box appears once the list is long.
    var t = function (v, d) { var n = Date.parse(v || ""); return isNaN(n) ? d : n; };
    now_.sort(function (a, b) { return (stateOf(b)[0] === "progress") - (stateOf(a)[0] === "progress") || t(a.closes_at, 9e15) - t(b.closes_at, 9e15); });
    soon.sort(function (a, b) { return t(a.opens_at, 9e15) - t(b.opens_at, 9e15); });
    done.sort(function (a, b) { return t(b.submitted_at || b.closes_at, 0) - t(a.submitted_at || a.closes_at, 0); });
    var LIMIT = { "is-now": 50, "is-soon": 5, "is-done": 5 };
    var group = function (title, items, empty, cls) {
      var lim = LIMIT[cls] || 5, more = items.length - lim;
      return '<section class="ex-group ' + cls + '"><h2>' + title + ' <span class="ex-count">' + items.length + "</span></h2>" + (items.length ? '<div class="ex-list">' + items.map(function (x, k) { return examCard(x, busy).replace("<article ", "<article " + (k >= lim ? "hidden data-extra " : "") + 'data-find="' + esc(((x.title || "") + " " + (x.course_name || "")).toLowerCase()) + '" '); }).join("") + "</div>" +
        (more > 0 ? '<button class="btn g s ex-more" type="button" data-more>Show ' + more + " more</button>" : "") : '<p class="sub ex-empty">' + empty + "</p>") + "</section>";
    };
    var side = candidateHtml(data.name) +
      '<dl class="ex-side-sum"><div><dt>Available now</dt><dd>' + now_.length + "</dd></div><div><dt>Upcoming</dt><dd>" + soon.length + "</dd></div><div><dt>Completed</dt><dd>" + done.length + "</dd></div></dl>" +
      (running ? '<div class="ex-side-note"><b>Exam in progress:</b> ' + esc(running.title) + '. <button class="btn s" type="button" data-start="' + esc(running.id) + '">Resume</button></div>' : "") +
      '<div class="ex-side-actions"><button class="btn g s" id="exRefresh" type="button">Refresh</button><button class="btn g s" type="button" data-full-result>My full result</button>' + (running ? "" : '<button class="btn g s" type="button" data-practice>Practice exam</button>') + "</div>";
    var main = '<div class="ex-head"><h1 class="ex-page-title">My exams</h1><p class="sub">Welcome, ' + esc((data.name || "").split(" ")[0] || "candidate") + '. Start an exam while it is open. Press My full result to see your results.</p></div>' +
      (notice ? '<div class="notice s" role="status">' + esc(notice) + "</div>" : "") +
      (exams.length > 8 ? '<label class="ex-filter"><input class="in" type="search" id="exFilter" aria-label="Find an exam" placeholder="Find an exam by title or course" autocomplete="off"></label>' : "") +
      (exams.length ? group("Available now", now_, "No exam is open for you right now.", "is-now") + group("Upcoming", soon, "No upcoming exams.", "is-soon") + group("Completed and closed", done, "Nothing completed yet.", "is-done")
        : '<div class="notice i">You are not registered for any published exam yet. If you expected one, contact your tutor.</div>');
    root.innerHTML = frame("list", side, RULES + upcomingHtml(exams), main);
    document.getElementById("exRefresh").onclick = function () { refreshList(); };
    root.querySelectorAll("[data-more]").forEach(function (b) { b.onclick = function () { b.closest(".ex-group").querySelectorAll("[data-extra]").forEach(function (c) { c.hidden = false; }); b.remove(); }; });
    var fx = document.getElementById("exFilter");
    if (fx) fx.oninput = function () {
      var q = fx.value.trim().toLowerCase();
      root.querySelectorAll(".ex-group").forEach(function (g) {
        var shown = 0;
        g.querySelectorAll("article[data-find]").forEach(function (c) { var hit = !q || c.dataset.find.indexOf(q) >= 0; c.hidden = q ? !hit : c.hasAttribute("data-extra") && !!g.querySelector("[data-more]"); if (!c.hidden) shown++; });
        var m = g.querySelector("[data-more]"); if (m) m.hidden = !!q;
        g.hidden = !!q && !shown;
      });
    };
    root.querySelectorAll("[data-start]").forEach(function (b) { b.onclick = function () { confirmStart(exams.filter(function (x) { return x.id === b.dataset.start; })[0]); }; });
  }
  // After signing in to sit an exam: if nothing is left to sit (every registered exam is
  // already submitted or marked), go straight to the exam status and results view.
  function finished(x) { return !x.can_retake && (x.attempt_status === "submitted" || x.attempt_status === "graded" || (x.attempt_status === "in_progress" && x.deadline_at && Date.parse(x.deadline_at) < now())); }
  function listOrStatus(data) {
    var exams = data.exams || [], actionable = exams.filter(function (x) { var st = stateOf(x)[0]; return x.can_retake || st === "open" || st === "progress" || st === "soon" || st === "paper"; });
    var n = exams.filter(finished).length;
    showList(data, exams.length && !actionable.length && n ? "You have submitted " + (n === 1 ? "your exam" : "all " + n + " of your exams") + ", so there is nothing left to sit. Your exams are below." : null);
  }
  // Refreshing the exam list keeps the current list on screen and repaints only if something
  // changed (quiet = background refresh: no messages at all, even on errors).
  // "Back to my exams": show the list already loaded at once, then bring it up to date quietly.
  function backToList() { if (list) { listOrStatus(list); refreshList(true); } else refreshList(); }
  function refreshList(quiet) {
    quiet = quiet === true;
    if (!creds) return showLogin();
    var showing = !!root.querySelector('[data-view="list"]');
    if (!showing && quiet) return;
    if (!showing) root.innerHTML = '<div class="gate">Loading your exams…</div>';
    var before = results && window.AHRefresh ? window.AHRefresh.fingerprint(results.exams) : "";
    return loadBoth().then(function (d) {
      if (quiet && (paper || !root.querySelector('[data-view="list"]'))) return;
      var R = window.AHRefresh;
      if (showing && R && R.fingerprint(d.exams) === R.fingerprint(list && list.exams) && (!results || R.fingerprint(results.exams) === before)) { list = d; if (d.server_now) skew = Date.parse(d.server_now) - Date.now(); if (!quiet) toast("Your exams are up to date."); return; }
      if (showing && R) R.preserve(document.documentElement, function () { listOrStatus(d); }); else listOrStatus(d);
    }).catch(function (e) { if (!quiet) showLogin(e.message); });
  }
  if (window.AHRefresh) window.AHRefresh.watch({ name: "exam-list", every: 60000, root: root,
    active: function () { return !paper && !!root.querySelector('[data-view="list"]'); }, run: function () { return refreshList(true); } });
  // Before anything else: a short briefing in plain British English, then (for supervised
  // exams) the equipment check, then the exam. Resuming shows a shorter version.
  function confirmStart(x) {
    if (!x) return;
    var resuming = x.attempt_status === "in_progress", supervisedExam = x.proctoring_enabled && x.require_camera !== false && window.AHExamProctor;
    var retake = !resuming && Number(x.attempts_used) > 0, allowed = Number(x.attempts_allowed) || 1, attemptNo = resuming ? Number(x.attempt_no) || 1 : (Number(x.attempts_used) || 0) + 1;
    var li = function (t) { return "<li>" + t + "</li>"; }, rules = [];
    if (resuming) {
      rules.push(li("Your timer is <b>still running</b>. Your saved answers will be restored."));
    } else {
      rules.push(li("The timer starts when you press <b>Start</b> and <b>cannot be paused</b>."));
    }
    rules.push(li("Your answers <b>save automatically</b> as you work."));
    if (x.layout !== "all") rules.push(li("You see <b>one question at a time</b>. You can go back, and mark a question to review later."));
    if (Number(x.late_minutes)) rules.push(li("If your connection drops, <b>keep the page open</b>. Your answers are sent when it is back."));
    if (Number(x.wrong_mark)) rules.push(li("<b>A wrong choice loses marks:</b> " + ({ 0.25: "a quarter", 0.333: "a third", 0.5: "half", 1: "all" }[Number(x.wrong_mark)] || "part") + " of what the question is worth. If you are not sure, you can leave it empty; that loses nothing."));
    rules.push(li("When the time runs out, your exam is <b>submitted automatically</b>."));
    rules.push(li("Questions marked <b class=\"ex-req-mark\">Required *</b> must be answered before you can submit."));
    if (x.document_required) rules.push(li("<b>Upload your document</b> before you submit" + (x.document_instructions ? ": " + esc(x.document_instructions) : ".") + " Accepted: " + esc((x.allowed_file_types || []).join(", ").toUpperCase()) + "."));
    if (x.proctoring_enabled) rules.push(li("Your camera stays on for the whole exam. <b>Stay in view and on this page.</b>"));
    rules.push(li((allowed > 1 ? "A retake is offered only if this attempt is submitted automatically (for example, when time runs out). " : "You have <b>one attempt</b> at this exam. ") + "<b>If you submit it yourself, it is your final attempt.</b> Only an administrator can allow a retake after that."));
    rules.push(li("Do not open the exam in two tabs or keep refreshing the page."));
    var facts = '<dl class="ex-facts ex-brief-facts"><div><dt>Time allowed</dt><dd>' + esc(mins(x.duration_minutes)) + "</dd></div>" +
      (x.closes_at ? "<div><dt>Must finish by</dt><dd>" + esc(when(x.closes_at)) + "</dd></div>" : "") +
      "<div><dt>Questions</dt><dd>" + esc(x.question_count) + " · " + esc(marks(x.total_marks)) + "</dd></div>" +
      "<div><dt>Attempt</dt><dd>" + attemptNo + " of " + allowed + "</dd></div></dl>";
    var m = document.createElement("div"); m.className = "mdl ex-brief";
    m.innerHTML = '<div class="mbox ex-confirm" role="dialog" aria-modal="true" aria-labelledby="exBriefTitle"><p class="ex-brief-kicker">' + (resuming ? "Welcome back" : retake ? "Retake: please read first" : "Please read before you start") + '</p><h3 id="exBriefTitle">' + esc(x.title) + "</h3>" + facts +
      '<h4 class="ex-brief-h">How it works</h4><ul class="ex-rules">' + rules.join("") + "</ul>" + conduct(x) +
      (x.instructions ? '<div class="ex-req"><b>From your tutor</b><p>' + esc(x.instructions) + "</p></div>" : "") +
      (x.requirements ? '<div class="ex-req"><b>You will need</b><p>' + esc(x.requirements) + "</p></div>" : "") +
      (x.checkin_required && !x.checked_in && !resuming ? '<p class="notice i">The invigilator must check you in before you can start. Show your ID card.</p>' : "") +
      '<div class="ex-code"' + (x.code_required && !resuming ? "" : " hidden") + '><label class="f" for="exCode">Start code</label><input class="in" id="exCode" inputmode="numeric" autocomplete="off" maxlength="7" placeholder="6 digits"><p class="sub">The invigilator reads it out in the exam hall.</p></div><p class="ex-field-error" id="exCodeErr" role="alert" hidden></p>' +
      (resuming ? "" : '<label class="ex-check"><input type="checkbox" id="exAgree"> I have read and understood these instructions.</label>') +
      '<div class="row"><button class="btn" id="exBegin" type="button"' + (resuming ? "" : " disabled") + ">" + (resuming ? "Resume exam" : supervisedExam ? "Continue to equipment check" : "Start exam") + '</button><button class="btn g" id="exCancel" type="button">Cancel</button></div></div>';
    document.body.appendChild(m);
    var go = m.querySelector("#exBegin"), agree = m.querySelector("#exAgree"), close = function () { m.remove(); document.removeEventListener("keydown", esc_); };
    var esc_ = function (e) { if (e.key === "Escape" && !go.disabled) close(); };
    document.addEventListener("keydown", esc_);
    if (agree) agree.onchange = function () { go.disabled = !agree.checked; };
    m.querySelector("#exCancel").onclick = close;
    var code = m.querySelector("#exCode"), err = m.querySelector("#exCodeErr"), text = go.textContent;
    // The code and check-in are asked before anything else opens; a wrong code keeps this window open.
    var refuse = function (e) {
      if (!/^(CODE_REQUIRED|CODE_WRONG|CHECKIN_REQUIRED)$/.test(e.code || "")) return false;
      go.disabled = false; go.textContent = text; err.textContent = e.message; err.hidden = false;
      if (e.code !== "CHECKIN_REQUIRED") { m.querySelector(".ex-code").hidden = false; code.focus(); code.select(); } return true;
    };
    var begin = function () { return start(x.id, code.value); };
    go.onclick = function () {
      go.disabled = true; go.textContent = "Opening…"; err.hidden = true;
      if (supervisedExam) return (x.code_required || x.checkin_required ? call(me({ action: "ready", exam_id: x.id, code: code.value, device: device() })) : Promise.resolve())
        .then(function () { var c = code.value; close(); supervise(x, c); }, function (e) { if (!refuse(e)) { close(); toast(e.message, true); } });
      begin().then(close, function (e) { if (refuse(e)) return; close(); if (e.handled) return; toast(e.message, true); refreshList(); });
    };
    code.onkeydown = function (e) { if (e.key === "Enter" && !go.disabled) go.click(); };
    (agree || go).focus();
  }
  // What the exam allows and what it flags, in plain words for the briefing.
  function conduct(x) {
    var ok = ["Going back to any question and changing your answer before you submit.", "Leaving optional questions blank (required ones must be answered)."];
    if (x.document_required) ok.push("Uploading your document again: the new file replaces the old one.");
    if (!x.proctoring_enabled) {
      ok.push("This exam is not supervised by camera. Work honestly and on your own.");
      return '<div class="ex-conduct"><div class="ex-allow"><h4>Allowed</h4><ul>' + ok.map(function (t) { return "<li>" + t + "</li>"; }).join("") + "</ul></div></div>";
    }
    ok.push("Normal movement: shifting in your seat, stretching, or glancing away for a moment.", "Reading quietly to yourself and normal background noise.");
    var flag = ["Leaving this page or switching to another tab, window or app.", "Copying or pasting text.", "Leaving the camera view, for example standing up or walking away.",
      "Looking down or away from the screen for several seconds.", "Another person appearing on camera.", "Turning off or covering your camera."];
    var max = Number(x.max_warnings) || 0, submitMode = x.warning_action === "submit";
    var limit = max ? (submitMode ? "After <b>" + max + "</b> warning" + (max > 1 ? "s" : "") + ", your exam is <b>submitted automatically</b> and you cannot continue."
      : "Passing <b>" + max + "</b> warning" + (max > 1 ? "s" : "") + " marks your exam as flagged for review. You can still finish it.") : "";
    return '<div class="ex-conduct"><div class="ex-allow"><h4>Allowed</h4><ul>' + ok.map(function (t) { return "<li>" + t + "</li>"; }).join("") + "</ul></div>" +
      '<div class="ex-flag"><h4>Flagged as a warning</h4><ul>' + flag.map(function (t) { return "<li>" + t + "</li>"; }).join("") + "</ul>" +
      "<p>Each warning is shown on your screen and recorded with the time." + (limit ? " " + limit : "") + "</p>" +
      '<p class="ex-flag-marks"><b>Warnings can reduce your marks.</b> Your tutor reviews every flag and may clear it, give a formal warning, <b>deduct marks</b> or <b>cancel the attempt</b> (score of zero).</p></div></div>';
  }
  function supervise(x, code) {
    window.AHExamProctor.check(document.body, x).then(function (r) {
      supervised = r; root.innerHTML = '<div class="gate">Opening your exam…</div>';
      return start(x.id, code).then(function () { call({ action: "proctor", session: paper.session, kind: "device_check", detail: r.report }).catch(function () {}); });
    }).catch(function (e) { if (supervised && supervised.stream) supervised.stream.getTracks().forEach(function (t) { t.stop(); }); supervised = null; if (e && e.handled) return; if (e && e.message && e.message !== "cancelled") { toast(e.message, true); refreshList(); } });
  }

  // ---------------- sitting the exam ----------------
  // This browser's own number: continuing on the same computer needs no start code, and a second computer is noticed.
  function device() { try { var d = localStorage.getItem("ahct_exam_device"); if (!d) { d = eventId(); localStorage.setItem("ahct_exam_device", d); } return d; } catch (e) { return null; } }
  function start(examId, code) {
    return call(me({ action: "start", exam_id: examId, code: code, device: device() })).catch(function (e) {
      if (/already submitted/i.test(e.message || "")) { e.handled = true; loadBoth().then(function (d) { showList(d, "This exam has already been submitted. Its status is below."); }).catch(function (e2) { showLogin(e2.message); }); }
      throw e;
    }).then(function (p) {
      paper = p; skew = Date.parse(p.server_now) - Date.now();
      var item = ((list && list.exams) || []).filter(function (x) { return x.id === examId; })[0];
      if (item && paper.exam && !paper.exam.warning_action) paper.exam.warning_action = item.warning_action;
      if (p.attempt_no > 1 && !p.resumed) setTimeout(function () { toast("Retake started: attempt " + p.attempt_no + " of " + p.attempts_allowed + ". The timer has started."); }, 50);
      var backup = load(PAPER); answers = Object.assign({}, p.answers || {});
      if (backup && backup.attempt === p.attempt_id && backup.answers) { answers = Object.assign(answers, backup.answers); if (backup.state) paper.state = backup.state; }
      store(PAPER, { attempt: p.attempt_id, exam: examId, answers: answers, state: paper.state });
      renderPaper();
    });
  }
  function qHtml(q, i) {
    var a = answers[q.id], body;
    if (q.kind === "single" || q.kind === "true_false" || q.kind === "multiple") body = window.AHExamCbt.optionsHtml(q, i, a);
    else if (q.kind === "short") body = '<input class="in ex-answer" data-text="' + q.id + '" maxlength="2000" autocomplete="off" aria-labelledby="q' + i + '" value="' + esc(typeof a === "string" ? a : "") + '">';
    else body = '<textarea class="in ex-answer" data-text="' + q.id + '" rows="8" maxlength="30000" aria-labelledby="q' + i + '">' + esc(typeof a === "string" ? a : "") + "</textarea>";
    return '<section class="ex-q panel" id="qq' + i + '" data-qid="' + q.id + '"><div class="ex-q-head"><span class="ex-q-no">Question ' + (i + 1) + '</span><span class="ex-q-marks">' + esc(marks(q.marks)) + (q.required ? ' · <b class="ex-req-mark" title="Required">Required *</b>' : "") + '</span></div><p class="ex-q-text" id="q' + i + '">' + esc(q.prompt) + "</p>" + window.AHExamCbt.pictureHtml(q) + body + "</section>";
  }
  function answered(q) { var a = answers[q.id]; return a !== undefined && a !== null && !(typeof a === "string" && !a.trim()) && !(Array.isArray(a) && !a.length); }
  function renderPaper() {
    // A new sitting starts clean: without this, a second exam in the same tab was never saved or submitted.
    submitting = false; finalCheck = false; dirty = false; leaveScreen();
    document.body.classList.add("ex-sitting");
    var e = paper.exam, qs = paper.questions || [], single = e.layout !== "all";
    who.textContent = paper.candidate_name || who.textContent; signOutBtn.hidden = false;
    var nav = '<nav class="ex-nav" aria-label="Questions">' + qs.map(function (q, i) { return '<a href="#qq' + i + '" data-nav="' + q.id + '" aria-label="Question ' + (i + 1) + '">' + (i + 1) + "</a>"; }).join("") + "</nav>";
    var side = candidateHtml(paper.candidate_name || who.textContent);
    var info = (e.instructions ? '<h2 class="ex-box-title">Exam instructions</h2><p class="ex-instr">' + esc(e.instructions) + "</p>" : RULES) +
      '<h3 class="ex-box-sub">Questions</h3>' + nav + window.AHExamCbt.key + '<p class="sub ex-nav-help">Select a number to go to that question.</p>' +
      '<div class="ex-size" role="group" aria-label="Text size"><span>Text size</span><button type="button" class="btn g s" data-size="-1" aria-label="A− smaller text">A−</button><button type="button" class="btn g s" data-size="1" aria-label="A+ larger text">A+</button></div>' +
      (single ? '<p class="sub ex-keys">Keyboard: <kbd>N</kbd> next, <kbd>P</kbd> previous, <kbd>R</kbd> mark for review, <kbd>A</kbd> to <kbd>L</kbd> choose an option.</p>' : "") +
      (list && list.exams ? '<details class="ex-more-exams"><summary>Your other exams</summary>' + upcomingHtml(list.exams, e.id) + "</details>" : "");
    var bar = '<div class="ex-paper-bar" role="region" aria-label="Exam status"><div class="ex-paper-head"><span class="ex-cand-label">Exam</span><h1 class="ex-paper-title">' + esc(e.title) + '</h1><span id="exProgress" class="sub"></span></div>' +
      '<div class="ex-side-clock"><div class="ex-timer" id="exTimer" role="timer" aria-live="off" title="Time remaining">--:--</div><button class="btn" id="exSubmitTop" type="button">Submit exam</button></div>' +
      '<div class="ex-side-status"><span id="exSaved" class="ex-saved" aria-live="polite"></span><span class="ex-warnings" id="exWarn" hidden></span></div></div>';
    var sheet = bar + '<div class="ex-sheet">' +
      qs.map(qHtml).join("") +
      (e.document_required ? '<section class="ex-q panel ex-upload"><div class="ex-q-head"><span class="ex-q-no">Document upload (required)</span></div><p class="ex-q-text">' + esc(e.document_instructions || "Upload your document for this exam.") + '</p><p class="sub">Accepted: ' + esc((e.allowed_file_types || []).join(", ").toUpperCase()) + " · up to " + esc(e.max_file_mb) + ' MB. Uploading again replaces the earlier file.</p><input type="file" id="exFile" class="in" accept="' + esc((e.allowed_file_types || []).map(function (t) { return "." + t; }).join(",")) + '"><p id="exFileState" class="ex-file-state">' + (paper.document_name ? "Uploaded: <b>" + esc(paper.document_name) + "</b>" : "No document uploaded yet.") + "</p></section>" : "") +
      '<div class="ex-end"><button class="btn" id="exSubmit" type="button">Submit exam</button><p class="sub">You can change your answers until you submit or time runs out.</p></div></div>';
    root.innerHTML = frame("paper", side, info, sheet);
    cbt = window.AHExamCbt.mount({ root: root, questions: qs, layout: e.layout, state: paper.state, answered: answered, changed: function () { dirty = true; keepHere(); clearTimeout(onAnswer.t); onAnswer.t = setTimeout(save, 2500); },
      pictures: function () { return call({ action: "pictures", session: paper.session }).then(function (r) { return r.pictures; }); } });
    root.addEventListener("input", onAnswer); root.addEventListener("change", onAnswer);
    document.getElementById("exSubmit").onclick = confirmSubmit; document.getElementById("exSubmitTop").onclick = confirmSubmit;
    var file = document.getElementById("exFile"); if (file) file.onchange = onFile;
    progress(); tick(); startTimers();
    if (supervised && window.AHExamProctor && !proctor) proctor = window.AHExamProctor.watch({ stream: supervised.stream, baseline: supervised.baseline, onEvent: onProctor });
    setWarnings(paper.warnings || 0);
    window.scrollTo(0, 0);
    if (paper.resumed) toast("Welcome back. Your saved answers have been restored.");
    else if (paper.document_missing_before) { toast("Your earlier answers have been restored. Upload the required document, check your answers and submit."); var upl = root.querySelector(".ex-upload"); if (upl) { upl.classList.add("is-missing"); setTimeout(function () { if (cbt) cbt.goUpload(); }, 400); } }
    else if (paper.carried_over) toast("Retake started with your previous answers. You can change them before you submit.");
  }
  function startTimers() { timer = setInterval(tick, 1000); saveTimer = setInterval(function () { if (dirty) save(); else if (Date.now() - lastSync > 45000) save(true); }, 15000); }
  function setWarnings(n) {
    var el = document.getElementById("exWarn"), max = paper && paper.exam ? paper.exam.max_warnings : 0; if (!el || !paper || !paper.exam.proctoring_enabled) return;
    el.hidden = false; el.textContent = paper.exam.warning_action === "flag" ? "Warnings " + n + (n > max ? " · flagged" : "") : "Warnings " + n + "/" + max; el.className = "ex-warnings" + (n ? " is-on" : "");
  }
  function onProctor(kind) {
    if (!paper || submitting) return;
    var id = eventId(), send = function () { return call({ action: "proctor", session: paper.session, kind: kind, event_id: id }); };
    // One retry with the same id after a network failure; the server counts it once.
    send().catch(function (e) { if (e && e.status) throw e; return new Promise(function (ok) { setTimeout(ok, 1500); }).then(function () { if (!paper) throw e; return send(); }); }).then(function (r) {
      if (!paper) return;
      if (r.submitted) { submitting = true; stopTimers(); var d = r.result || {}; d.reason = "after " + r.warnings + " supervision warnings (last: " + String(r.label || "suspicious activity").toLowerCase() + ")"; done(d, true); return; }
      if (r.warning_action) paper.exam.warning_action = r.warning_action;
      if (r.counted === false) return; // noted on the log, not a warning
      setWarnings(r.warnings); if (window.AHExamProctor) window.AHExamProctor.warn(r);
    }).catch(function (e) { if (e.code === "SESSION_ENDED") finishLocally("Your exam has been submitted."); });
  }
  function onAnswer(ev) {
    var t = ev.target; if (!paper || !t) return;
    var sec = t.closest && t.closest(".ex-q.is-missing"); if (sec) sec.classList.remove("is-missing");
    if (t.name && t.name.indexOf("ans_") === 0) {
      var id = t.name.slice(4);
      if (t.type === "radio") answers[id] = Number(t.value);
      else answers[id] = [].slice.call(root.querySelectorAll('input[name="ans_' + id + '"]:checked')).map(function (x) { return Number(x.value); });
    } else if (t.dataset && t.dataset.text) answers[t.dataset.text] = t.value;
    else return;
    dirty = true; keepHere(); progress(); setSaved("Unsaved changes", "pending");
    clearTimeout(onAnswer.t); onAnswer.t = setTimeout(save, ev.type === "input" ? 2500 : 800);
  }
  // A copy on this page, so a refresh or a lost connection never loses an answer.
  function keepHere() { if (paper && !paper.practice) store(PAPER, { attempt: paper.attempt_id, exam: paper.exam.id, answers: answers, state: cbt ? cbt.state() : null }); }
  function progress() {
    var qs = paper.questions || [], n = qs.filter(answered).length, el = document.getElementById("exProgress");
    if (el) el.textContent = n + " of " + qs.length + " answered";
    if (cbt) cbt.refresh();
  }
  function setSaved(text, kind) { var s = document.getElementById("exSaved"); if (s) { s.textContent = text; s.className = "ex-saved is-" + (kind || "ok"); } }
  // save(true) also syncs when nothing changed: a quiet check that picks up a new finishing
  // time when an administrator extends the exam (no "Saving…" message for that check).
  var lastSync = Date.now();
  function save(force) {
    if (!paper || saving || submitting || (!dirty && !force)) return Promise.resolve();
    var quiet = !dirty; saving = true; dirty = false; if (!quiet) setSaved("Saving…", "pending");
    return call({ action: "save", session: paper.session, answers: answers, seq: nextSeq(), state: cbt ? cbt.state() : null }).then(function (r) {
      lastSync = Date.now();
      if (!quiet) { lastSaved = new Date(); setSaved("Saved " + lastSaved.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })); }
      if (r.server_now) skew = Date.parse(r.server_now) - Date.now();
      if (paper && r.deadline_at && Date.parse(r.deadline_at) > Date.parse(paper.deadline_at) + 1000) {
        paper.deadline_at = r.deadline_at;
        toast("Your time has been extended. You now have until " + new Date(Date.parse(r.deadline_at) - skew).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) + ".");
      }
    }).catch(function (e) {
      dirty = true;
      // Time ended while the connection was down: send what is on this page instead of dropping it.
      if (e.code === "TIME_UP" || (e.code === "SESSION_ENDED" && paper && Date.parse(paper.deadline_at) <= now())) { submit(true); return; }
      if (e.code === "SESSION_ENDED") { finishLocally("This exam is no longer open on this computer. It was submitted, or opened on another computer. If that was not you, tell the invigilator now."); return; }
      setSaved(navigator.onLine === false ? "No connection. Your answers are kept here and will be sent when it is back." : "Not saved yet. Trying again.", "bad");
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
  var finalCheck = false;
  function tick() {
    if (!paper) return;
    var left = Math.max(0, Math.floor((Date.parse(paper.deadline_at) - now()) / 1000)), el = document.getElementById("exTimer"); if (!el) return;
    var h = Math.floor(left / 3600), m = Math.floor(left % 3600 / 60), s = left % 60;
    el.textContent = (h ? h + ":" + String(m).padStart(2, "0") : String(m).padStart(2, "0")) + ":" + String(s).padStart(2, "0");
    el.classList.toggle("is-warn", left <= 300 && left > 60); el.classList.toggle("is-danger", left <= 60);
    if (left === 300) toast("5 minutes left.");
    if (left === 60) toast("1 minute left. Your answers will be submitted automatically.");
    // At zero, check once with the server first in case the time was extended.
    if (left <= 0 && !submitting && !finalCheck) {
      finalCheck = true;
      save(true).then(function () { finalCheck = false; if (paper && !submitting && Date.parse(paper.deadline_at) - now() <= 0) submit(true); });
    }
  }
  function confirmSubmit() {
    var qs = paper.questions || [], missing = qs.filter(function (q) { return !answered(q); }).length, needDoc = paper.exam.document_required && !paper.document_name;
    var needed = qs.map(function (q, i) { return { q: q, i: i }; }).filter(function (x) { return x.q.required && !answered(x.q); });
    if (needed.length) {
      toast("Answer every required question before you submit: question" + (needed.length > 1 ? "s " : " ") + needed.slice(0, 8).map(function (x) { return x.i + 1; }).join(", ") + (needed.length > 8 ? "…" : "") + ".", true);
      root.querySelectorAll(".ex-q.is-missing").forEach(function (el) { el.classList.remove("is-missing"); });
      needed.forEach(function (x) { var el = document.getElementById("qq" + x.i); if (el) el.classList.add("is-missing"); });
      cbt.go(needed[0].i); return;
    }
    if (needDoc) { toast("Upload the required document before you submit.", true); cbt.goUpload(); return; }
    var leftMins = paper.deadline_at ? Math.max(0, Math.floor((Date.parse(paper.deadline_at) - now()) / 60000)) : null;
    var m = document.createElement("div"); m.className = "mdl ex-brief ex-submit-warn";
    m.innerHTML = '<div class="mbox ex-confirm" role="alertdialog" aria-modal="true" aria-labelledby="exSubTitle" aria-describedby="exSubBody"><p class="ex-brief-kicker">Final check</p><h3 id="exSubTitle">Submit your exam now?</h3>' +
      '<div id="exSubBody"><div class="ex-flag ex-submit-box">' + (paper.practice ? "<p><b>This is only practice.</b> In a real exam you cannot change your answers after you submit.</p>" : "<p><b>Once you submit, you cannot change your answers or take this exam again.</b> Submitting it yourself is your final attempt. A retake can only be allowed by an administrator, and only for a good reason.</p>") + '</div>' +
      '<ul class="ex-rules">' + (missing ? '<li><b>' + missing + " question" + (missing > 1 ? "s are" : " is") + " unanswered.</b> Unanswered questions score no marks.</li>" : "<li>All questions are answered.</li>") +
      (cbt && cbt.counts().marked ? "<li>You marked <b>" + cbt.counts().marked + " question" + (cbt.counts().marked > 1 ? "s" : "") + " for review</b>.</li>" : "") +
      (paper.exam.document_required ? "<li>Document uploaded: <b>" + esc(paper.document_name || "") + "</b></li>" : "") +
      (leftMins !== null && leftMins > 0 ? "<li>You still have about <b>" + leftMins + " minute" + (leftMins === 1 ? "" : "s") + "</b> left to check your work.</li>" : "") + "</ul>" +
      '<label class="ex-check"><input type="checkbox" id="exSubAgree"> I understand that this is final and I want to submit my exam.</label></div>' +
      '<div class="row"><button class="btn g" id="exSubBack" type="button">Go back to my exam</button><button class="btn r" id="exSubGo" type="button" disabled>Submit my exam</button></div></div>';
    document.body.appendChild(m);
    var go = m.querySelector("#exSubGo"), agree = m.querySelector("#exSubAgree"), back = m.querySelector("#exSubBack");
    var close = function () { m.remove(); document.removeEventListener("keydown", onKey); };
    var onKey = function (e) { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    agree.onchange = function () { go.disabled = !agree.checked; };
    back.onclick = close;
    go.onclick = function () { close(); submit(false); };
    back.focus();
  }
  function submit(auto) {
    if (submitting || !paper) return; submitting = true; stopTimers();
    root.querySelectorAll("input,textarea,button").forEach(function (x) { x.disabled = true; });
    setSaved(auto ? "Time is up – submitting…" : "Submitting…", "pending");
    var tries = 0, body = { action: "submit", session: paper.session, answers: answers, auto: auto, seq: nextSeq() }, until = Date.parse(paper.deadline_at) + (Number(paper.exam.late_minutes) || 0) * 60000;
    (function attempt() {
      call(body).then(function (r) { done(r, auto); }).catch(function (e) {
        if (e.code === "DOCUMENT_REQUIRED" || e.code === "ANSWERS_REQUIRED") { carryOn(); toast(e.message, true); return; }
        if (e.code === "SESSION_ENDED") return finishLocally("Your exam has already been submitted.");
        tries++;
        // Time is up and the connection is down: keep trying for as long as late answers are accepted.
        if (auto && (tries < 4 || now() < until)) { if (tries > 1) waiting(); return setTimeout(attempt, Math.min(8000, 1500 * tries)); }
        if (!auto && tries < 4 && now() < Date.parse(paper.deadline_at)) return setTimeout(attempt, 1500 * tries);
        carryOn(); setSaved("Could not submit. Check your connection.", "bad");
        toast("We could not reach the server. Check your connection and press Submit again.", true);
      });
    })();
  }
  // Back to the paper after a submission that did not go through: everything works again and the clock still runs.
  function carryOn() {
    submitting = false; root.querySelectorAll("input,textarea,button").forEach(function (x) { x.disabled = false; });
    clearInterval(timer); clearInterval(saveTimer); if (Date.parse(paper.deadline_at) > now()) startTimers(); document.body.classList.add("ex-sitting"); if (cbt) cbt.go(cbt.here ? cbt.here() : 0);
  }
  function waiting() {
    if (root.querySelector(".ex-wait")) return;
    var n = document.createElement("div"); n.className = "notice w ex-wait"; n.setAttribute("role", "alert");
    n.innerHTML = "<b>Time is up, and your connection is down.</b> Your answers are safe on this page and are being sent. <b>Keep this page open</b> and check your connection.";
    var s = root.querySelector(".ex-sheet"); if (s) s.insertBefore(n, s.firstChild);
  }
  // The practice exam: the same screen with made-up questions. Nothing is sent or kept.
  function practice() {
    if (paper) return; clearTimeout(schedTimer);
    paper = window.AHExamCbt.sample(); skew = 0; answers = {}; renderPaper();
  }
  function leavePractice() { stopTimers(); leaveScreen(); paper = null; if (creds) backToList(); else showLogin(); }
  function practiceDone() {
    var n = window.AHExamCbt.practiceScore(paper, answers); stopTimers(); paper = null;
    root.innerHTML = '<section class="ex-done panel"><div class="ex-done-icon" aria-hidden="true">✓</div><h1>Practice finished</h1><p>You got <b>' + n.right + " of " + n.of + '</b> right. Written answers are marked by a tutor in a real exam.</p><p class="sub">Nothing from this practice was saved.</p>' +
      '<div class="row"><button class="btn" type="button" data-back>' + (creds ? "Back to my exams" : "Back to sign in") + '</button><button class="btn g" type="button" data-practice>Practise again</button></div></section>';
    root.querySelector("[data-back]").onclick = leavePractice;
  }
  function done(r, auto) {
    if (!paper) return; leaveScreen(); submitting = false;
    if (paper.practice) return practiceDone();
    var e = paper.exam; store(PAPER, null); paper = null; endSupervision(); var w = document.querySelector(".px-warn"); if (w) w.remove();
    root.innerHTML = '<section class="ex-done panel"><div class="ex-done-icon" aria-hidden="true">✓</div><h1>Exam submitted</h1><p><b>' + esc(e.title) + "</b> was submitted " + esc(when(r.submitted_at)) + (r.reason ? " automatically " + esc(r.reason) : auto || r.auto_submitted ? " automatically when time ran out" : "") + ".</p>" +
      (r.late_kept ? '<p class="notice i">Your connection dropped before the end, so your last answers arrived late. They were kept, and your tutor is told.</p>' : "") +
      '<p class="sub">Your mark goes into the result of this course, which opens in your Student Portal when it is complete. You do not need to do anything else.</p>' +
      '<div class="row"><button class="btn" id="exBack" type="button">Back to my exams</button><button class="btn g" id="exOut" type="button">Log out</button></div></section>';
    document.getElementById("exBack").onclick = backToList; document.getElementById("exOut").onclick = signOut;
  }
  function endSupervision() { if (proctor) proctor.stop(); proctor = null; if (supervised && supervised.stream) supervised.stream.getTracks().forEach(function (t) { t.stop(); }); supervised = null; }
  function finishLocally(message) { endSupervision(); stopTimers(); leaveScreen(); store(PAPER, null); paper = null; submitting = false; toast(message, true); refreshList(); }
  function leaveScreen() { if (cbt) cbt.stop(); cbt = null; }
  function stopTimers() { clearInterval(timer); clearInterval(saveTimer); timer = saveTimer = null; clearTimeout(onAnswer.t); document.body.classList.remove("ex-sitting"); }
  window.addEventListener("beforeunload", function (e) { if (paper && !paper.practice) { if (dirty) { try { navigator.sendBeacon && save(); } catch (_) { /* best effort */ } } e.preventDefault(); e.returnValue = ""; } });
  window.addEventListener("online", function () { if (paper && !submitting) save(true); });
  window.addEventListener("offline", function () { if (paper && !paper.practice) setSaved("No connection. Your answers are kept here and will be sent when it is back.", "bad"); });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden" && paper && dirty) save(); });

  var results = null;

  // ---------------- boot ----------------
  creds = load(CREDS);
  // "Start this exam" in the Student Portal: the student is already signed in there, so nothing is typed again.
  try { var fromPortal = JSON.parse(sessionStorage.getItem("ahExamHandoff") || "null"); if (fromPortal && fromPortal.pass && Date.now() - fromPortal.t < 600000) { sessionStorage.removeItem("ahExamHandoff"); if (!creds || creds.email !== fromPortal.email) store(PAPER, null); creds = { email: fromPortal.email, id: fromPortal.id, pass: fromPortal.pass }; store(CREDS, creds); } } catch (e) { /* private mode */ }
  var pending = load(PAPER);
  if (creds && pending && pending.exam) {
    root.innerHTML = '<div class="gate">Restoring your exam…</div>';
    loadBoth().then(function (data) {
      showList(data); var x = (data.exams || []).filter(function (e) { return e.id === pending.exam && e.attempt_status === "in_progress"; })[0];
      if (!x) { store(PAPER, null); return; }
      if (x.proctoring_enabled && x.require_camera !== false) { toast("Your exam is still running. Turn your camera back on to continue.", true); confirmStart(x); }
      else start(x.id).catch(function (e) { if (/^CODE/.test(e.code || "")) return confirmStart(x); store(PAPER, null); if (!e.handled) refreshList(); });
    }).catch(function (e) { showLogin(e.message); });
  }
  else if (creds) { root.innerHTML = '<div class="gate">Loading your exams…</div>'; loadBoth().then(function (d) { listOrStatus(d); }).catch(function (e) { showLogin(e.message); }); }
  else showLogin();
})();
