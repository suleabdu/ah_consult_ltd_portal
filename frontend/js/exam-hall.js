/* =============================================================================
   js/exam-hall.js  -  the "Exam hall" tab of an online exam (V20.17)

   For the person running the hall: the start code, who is present, and a live list
   of who is writing, offline or finished, with an alert when an exam is opened on a
   second computer. Everything goes through portal_exam_hall* (migration 106), which
   checks that this person manages the exam.
   ============================================================================= */
(function () {
  "use strict";
  var STATES = { waiting: ["Not started", "none"], writing: ["Writing", "ok"], offline: ["Offline", "bad"], finished: ["Finished", "info"], absent: ["Absent", "wait"] };
  // o: root, sb, toast, esc, exam, fmt
  function mount(o) {
    var root = o.root, esc = o.esc, sb = o.sb, D = null, filter = "", find = "", busy = false, timer = 0, bad = false, live = root.ownerDocument;
    var ago = function (t) { var s = Math.max(0, Math.round((Date.parse(D.server_now) - Date.parse(t)) / 1000)); return s < 60 ? "just now" : Math.round(s / 60) + " min ago"; };
    var left = function (r) { var s = Math.round((Date.parse(r.deadline_at) - Date.parse(D.server_now)) / 60000); return s > 0 ? s + " min left" : "time is up"; };
    var time = function (t) { return new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }); };
    var present = function (r) { return r.attendance === "present" || !!r.attempt; };
    var alerts = function (r) { return r.device_alert || r.state === "offline"; };
    var tests = { "": function () { return true; }, waiting: function (r) { return r.state === "waiting"; }, writing: function (r) { return r.state === "writing" || r.state === "offline"; }, finished: function (r) { return r.state === "finished"; }, alerts: alerts };
    async function load(quiet) {
      if (busy) return; busy = true;
      var r = await sb.rpc("portal_exam_hall", { p_exam: o.exam.id }); busy = false;
      if (!root.isConnected) return stop();
      if (r.error) { bad = true; if (!D) root.innerHTML = '<div class="notice e" role="alert">The exam hall could not be loaded. <button class="btn s" type="button" data-again>Try again</button></div>'; else status(); wire(); if (!quiet && D) o.toast("The list could not be refreshed.", 1); return; }
      bad = false; D = r.data; draw();
    }
    function status() { var s = root.querySelector("[data-hall-at]"); if (s) { s.textContent = bad ? "Connection lost. Showing the list from " + time(D.server_now) + "." : "Updated " + time(D.server_now) + ". Refreshes every 15 seconds."; s.classList.toggle("is-bad", bad); } }
    function row(r) {
      var st = STATES[r.state] || STATES.waiting, pr = present(r);
      return '<tr data-c="' + esc(r.id) + '"><td data-l="Candidate"><b>' + esc(r.name) + '</b><br><small class="nw">' + esc(r.ref) + '</small></td><td data-l="Attendance"><div class="xh-att">' +
        (r.attempt ? '<span class="pill ok">Present</span>' : '<button type="button" class="btn s' + (r.attendance === "present" ? "" : " g") + '" data-att="present" aria-pressed="' + (r.attendance === "present") + '">Present</button><button type="button" class="btn s' + (r.attendance === "absent" ? "" : " g") + '" data-att="absent" aria-pressed="' + (r.attendance === "absent") + '">Absent</button>') +
        '<input class="in" data-seat maxlength="20" aria-label="Seat for ' + esc(r.name) + '" placeholder="Seat" value="' + esc(r.seat || "") + '"' + (pr ? "" : " hidden") + '></div></td><td data-l="Exam"><span class="pill ' + st[1] + '">' + st[0] + "</span>" + (r.state === "writing" || r.state === "offline" ? "<br><small>" + left(r) + (r.state === "offline" ? " · last seen " + ago(r.last_seen_at) : "") + "</small>" : r.state === "finished" && r.submitted_at ? "<br><small>" + time(r.submitted_at) + (r.auto_submitted ? ", by the clock" : "") + "</small>" : "") + "</td>" +
        '<td data-l="Answered">' + (r.attempt ? r.answered + " of " + r.questions : "–") + '</td><td data-l="Alerts">' +
        (r.device_alert ? '<div class="xh-alert"><b>Opened on another computer</b> at ' + time(r.device_changed_at) + '.<button type="button" class="btn s g" data-device="' + esc(r.attempt) + '">I have checked</button></div>' : "") +
        (r.warnings ? '<span class="pill warn">' + r.warnings + " warning" + (r.warnings > 1 ? "s" : "") + "</span>" : r.device_alert ? "" : "–") + "</td></tr>";
    }
    function shown() { var q = find.toLowerCase(); return D.rows.filter(tests[filter] || tests[""]).filter(function (r) { return !q || (r.name + " " + r.ref + " " + (r.seat || "")).toLowerCase().indexOf(q) >= 0; }); }
    function draw() {
      // Someone typing a seat number or a name keeps the list still until they are done.
      var f = live.activeElement; if (D && f && root.contains(f) && f.matches("[data-seat]") && f.value !== f.defaultValue) return status();
      var keep = f && root.contains(f) ? (f.matches("[data-find]") ? "[data-find]" : f.dataset.f != null ? '[data-f="' + f.dataset.f + '"]' : "") : "";
      var R = D.rows, n = function (k) { return R.filter(tests[k]).length; }, here = R.filter(present).length, L = shown();
      var chip = function (k, l, c) { return '<button type="button" class="xm-seg' + (filter === k ? " is-on" : "") + (c || "") + '" data-f="' + k + '" aria-pressed="' + (filter === k) + '">' + l + " (" + n(k) + ")</button>"; };
      root.innerHTML = '<section class="panel xh-top"><div class="xh-code"><h3>Start code</h3>' + (D.code_required ? '<p class="xh-digits" aria-label="Start code ' + esc(D.code) + '">' + esc(D.code.slice(0, 3)) + " " + esc(D.code.slice(3)) + '</p><p class="sub">Read this out in the hall. Nobody can start without it.</p><div class="row"><button class="btn s g" type="button" data-new>New code</button><button class="btn s g" type="button" data-code="0">Turn off</button></div>' :
          '<p class="sub">Off. Turn it on so an exam can only be started by people in the hall. You read the code out when everyone is seated.</p><button class="btn s" type="button" data-code="1">Turn on the start code</button>') + "</div>" +
        '<div class="xh-in"><h3>Check-in</h3><label class="xm-check"><input type="checkbox" data-checkin' + (D.checkin_required ? " checked" : "") + '> Only candidates marked Present can start</label><p class="sub">Compare each person with their ID card before you mark them Present.</p></div></section>' +
        '<div class="xh-bar"><div class="xm-segs" role="group" aria-label="Show">' + chip("", "All") + chip("waiting", "Not started") + chip("writing", "Writing") + chip("finished", "Finished") + chip("alerts", "Alerts", n("alerts") ? " is-warn" : "") + '</div><label class="xm-search"><span class="sr-only">Find a candidate</span><input class="in" type="search" data-find placeholder="Find a name, ID or seat" value="' + esc(find) + '"></label></div>' +
        '<div class="row xh-acts"><span><b>' + here + " of " + R.length + '</b> present</span><button class="btn s g" type="button" data-print>Print attendance list</button><button class="btn s g" type="button" data-refresh>Refresh</button><small data-hall-at class="sub"></small></div>' +
        '<div class="tw"><table class="rt xh-list"><thead><tr><th>Candidate</th><th>Attendance</th><th>Exam</th><th>Answered</th><th>Alerts</th></tr></thead><tbody>' + (L.length ? L.map(row).join("") : '<tr><td colspan="5" class="xh-none">' + (R.length ? "No candidate matches." : "No candidates are registered for this exam.") + "</td></tr>") + "</tbody></table></div>";
      status(); wire();
      if (keep) { var el = root.querySelector(keep); if (el) { el.focus({ preventScroll: true }); if (el.type === "search") el.setSelectionRange(find.length, find.length); } }
    }
    async function run(fn, args, msg) {
      var r = await sb.rpc(fn, args); if (r.error) { o.toast(String(r.error.message || "That did not work. Please try again."), 1); return load(true); }
      if (msg) o.toast(msg); return load(true);
    }
    function set(code, checkin, fresh, msg) { return run("portal_exam_hall_set", { p_exam: o.exam.id, p_code_required: code, p_checkin_required: checkin, p_new_code: !!fresh }, msg); }
    function wire() {
      var on = function (s, fn) { root.querySelectorAll(s).forEach(function (b) { b.onclick = function () { fn(b); }; }); }, idOf = function (b) { return b.closest("[data-c]").dataset.c; };
      on("[data-again],[data-refresh]", function () { load(); });
      if (!D) return;
      on("[data-code]", function (b) { set(b.dataset.code === "1", D.checkin_required, false, b.dataset.code === "1" ? "The start code is on." : "The start code is off."); });
      on("[data-new]", function () { if (window.confirm("Make a new start code? The old one stops working. Candidates who have already started are not affected.")) set(true, D.checkin_required, true, "New start code."); });
      var ci = root.querySelector("[data-checkin]"); if (ci) ci.onchange = function () { set(D.code_required, ci.checked, false, ci.checked ? "Only candidates marked Present can start." : "Check-in is no longer needed to start."); };
      on("[data-f]", function (b) { filter = b.dataset.f; draw(); });
      var q = root.querySelector("[data-find]"); if (q) q.oninput = function () { find = q.value.trim(); clearTimeout(q.t); q.t = setTimeout(draw, 200); };
      on("[data-att]", function (b) { var r = D.rows.filter(function (x) { return x.id === idOf(b); })[0], v = r.attendance === b.dataset.att ? null : b.dataset.att; run("portal_exam_attend", { p_exam: o.exam.id, p_candidates: [r.id], p_status: v }); });
      root.querySelectorAll("[data-seat]").forEach(function (i) { i.onchange = function () { i.defaultValue = i.value; run("portal_exam_attend", { p_exam: o.exam.id, p_candidates: [idOf(i)], p_status: "present", p_seat: i.value || " " }); }; });
      on("[data-device]", function (b) { run("portal_exam_device_ok", { p_attempt: b.dataset.device }, "Marked as checked."); });
      on("[data-print]", print);
    }
    // A plain list on its own sheet, with room to sign.
    function print() {
      var old = live.querySelector(".xh-print"); if (old) old.remove();
      var p = live.createElement("section"); p.className = "xh-print";
      p.innerHTML = "<h1>Attendance list</h1><p><b>" + esc(o.exam.title) + "</b><br>" + esc(D.opens_at ? o.fmt(D.opens_at) : o.fmt(D.server_now)) + " · " + D.rows.filter(present).length + " of " + D.rows.length + " present</p><table><thead><tr><th>No.</th><th>Name</th><th>Student ID</th><th>Seat</th><th>Attendance</th><th>Signature</th></tr></thead><tbody>" +
        D.rows.map(function (r, i) { return "<tr><td>" + (i + 1) + "</td><td>" + esc(r.name) + "</td><td>" + esc(r.ref) + "</td><td>" + esc(r.seat || "") + "</td><td>" + (present(r) ? "Present" : r.attendance === "absent" ? "Absent" : "") + "</td><td></td></tr>"; }).join("") + "</tbody></table><p>Invigilator: ______________________________ &nbsp; Signature: ____________________</p>";
      live.body.appendChild(p); live.body.classList.add("xh-printing");
      var clean = function () { live.body.classList.remove("xh-printing"); p.remove(); window.removeEventListener("afterprint", clean); }; window.addEventListener("afterprint", clean); window.print();
    }
    function tick() { if (!root.isConnected) return stop(); if (!live.hidden) load(true); }
    function stop() { clearInterval(timer); }
    root.innerHTML = '<p class="sub" role="status">Opening the exam hall…</p>'; load(); timer = setInterval(tick, 15000);
    return { stop: stop, refresh: load };
  }
  window.AHExamHall = { mount: mount };
})();
