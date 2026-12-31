/* js/academic-calendar.js  -  the published academic calendars, for signed-in students and the staff who work by them.
   The public website never shows them.
     AHCalendar.notice({ sb, role, into, onOpen })          the dates that concern this role, inside the Coming up card on Home
     AHCalendar.view({ root, sb, toast, role, canEdit })    full calendar; editor when canEdit
     AHCalendar.guard({ sb, role, toast })                  offers to extend a period, or go on with a reason,
                                                            when the calendar stops an administrator or coordinator
   Data: rpc academic_calendar_published(): staff get every published calendar, students the one of their intake.
   Drafts and edits use the academic_calendars / academic_calendar_periods tables (RLS: administrator and academic write). */
(function () {
  "use strict";
  var KINDS = {
    orientation: ["Orientation", "#0e7490"], admissions: ["Admissions", "#7c3aed"], registration: ["Registration", "#2563eb"],
    teaching: ["Teaching", "#15803d"], ca: ["Continuous assessment", "#b45309"], exams: ["Examinations", "#945f08"],
    results: ["Results", "#be185d"], "break": ["Break", "#475569"], holiday: ["Holiday", "#475569"], event: ["Event", "#475569"]
  };
  // What each period asks of each role. "staff" is the fallback for other staff roles.
  var DUTY = {
    admissions: { administrator: "Admissions are open: keep intakes, fees and the website current.", registrar: "Process new applications and admission decisions promptly.", finance: "Verify application and tuition payments.", academic: "Confirm course capacity and tutors for the incoming intake.", tutor: "Admissions are open; prepare course materials for the next intake.", student: "Admissions are open for new courses." },
    registration: { administrator: "Registration is open: confirm enrolments and intakes.", registrar: "Complete student registration and course enrolment.", finance: "Clear outstanding tuition before registration closes.", academic: "Approve course enrolments and tutor allocation.", tutor: "Check your class lists as students register.", student: "Complete your registration and course enrolment." },
    orientation: { tutor: "Welcome new students and share the course outline.", student: "Attend orientation and collect your course outline.", staff: "Orientation is in progress for new students." },
    teaching: { administrator: "Teaching is in progress: monitor lectures and attendance.", academic: "Monitor lecture delivery and tutor schedules.", tutor: "Deliver planned lectures, post materials and set assignments.", registrar: "Keep student records and deferments current.", student: "Attend lectures and submit assignments on time." },
    ca: { administrator: "Continuous assessment is running.", academic: "Check that CA tests are set and marked on time.", tutor: "Set, supervise and mark continuous assessment.", student: "Continuous assessment is running. Check the Exam Portal." },
    exams: { administrator: "Examinations are in progress: watch supervision flags and marking.", academic: "Coordinate exam timetables, supervision and marking.", tutor: "Supervise your exams and mark scripts promptly.", registrar: "Confirm candidate lists and handle exam queries.", student: "Examinations are in progress. Sign in at the Exam Portal at your exam time." },
    results: { administrator: "Results period: review and approve publication.", academic: "Moderate and approve results for publication.", tutor: "Finish marking and publish results.", registrar: "Prepare result slips and transcripts.", student: "Results are being published. Check your results." },
    "break": { staff: "Break: no lectures or exams are scheduled.", student: "Break: no lectures or exams are scheduled." },
    holiday: { staff: "Public holiday: no lectures or exams are scheduled.", student: "Public holiday: no lectures or exams are scheduled." },
    event: { staff: "A scheduled event is taking place.", student: "A scheduled event is taking place." }
  };
  // The dates each role is told about on Home, and what they mean for that person. A kind that is not listed is not shown (V20.41).
  var YOURS = {
    student: { registration: "Course registration", orientation: "Orientation", teaching: "Lectures", ca: "Continuous assessment", exams: "Your exams", results: "Results are released", "break": "Break: no classes", holiday: "Holiday: no classes", event: "" },
    tutor: { orientation: "Orientation of new students", teaching: "Your lectures and assignments", ca: "Tests to set and mark", exams: "Exams to supervise and mark", results: "Marks are due", "break": "Break: no classes", holiday: "Holiday: no classes", event: "" },
    academic: { registration: "Enrolments to approve", teaching: "Lectures to follow up", ca: "Tests to check", exams: "Exams to coordinate", results: "Results to approve and publish", "break": "Break: no classes" },
    exam_officer: { ca: "Tests to set up", exams: "Exams to run", results: "Results to approve and publish" },
    registrar: { admissions: "Applications to process", registration: "Students to register", orientation: "New students arrive", exams: "Candidate lists to confirm", results: "Result slips and transcripts" },
    administrator: { admissions: "Applications are open", registration: "Student registration", teaching: "Teaching period", exams: "Examinations", results: "Results are released", "break": "Break: no classes" },
    finance: { admissions: "Application payments to verify", registration: "Tuition payments to clear" },
    operations: { admissions: "Applications are open", orientation: "Orientation", event: "", holiday: "Holiday" },
    hr: { holiday: "Holiday", "break": "Break: no classes", event: "" },
    viewer: { teaching: "Teaching period", exams: "Examinations", results: "Results are released", event: "", holiday: "Holiday" }
  };
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function day(x) { return x ? new Date(x).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : ""; }
  function short(x) { return x ? new Date(x).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ""; }
  function kindLabel(k) { return (KINDS[k] || [k])[0]; }
  function duty(kind, role) { var d = DUTY[kind] || {}; return d[role] || d.staff || ""; }
  function daysLeft(t, now) { var d = Math.ceil((Date.parse(t) - now) / 86400000); return d <= 0 ? "ends today" : d === 1 ? "1 day left" : d + " days left"; }

  function load(sb) {
    if (!sb || !sb.rpc) return Promise.reject(new Error("Sign in to see the calendar."));
    return sb.rpc("academic_calendar_published").then(function (r) { if (r.error) throw r.error; return r.data || {}; });
  }
  // Every published calendar for this person, the running one first.
  function all(d) { return d.calendars && d.calendars.length ? d.calendars : d.calendar ? [{ calendar: d.calendar, periods: d.periods || [] }] : []; }
  function where(data) {
    var now = data.server_now ? Date.parse(data.server_now) : Date.now(), ps = data.periods || [];
    var cur = ps.filter(function (p) { return Date.parse(p.starts_at) <= now && Date.parse(p.ends_at) > now; });
    var next = ps.filter(function (p) { return Date.parse(p.starts_at) > now; }).slice(0, 3);
    var c = data.calendar, prog = null;
    if (c) { var a = Date.parse(c.starts_on), b = Date.parse(c.ends_on) + 86400000; prog = Math.max(0, Math.min(100, Math.round((now - a) * 100 / (b - a)))); }
    return { now: now, current: cur, next: next, progress: prog };
  }

  // ---------------- the notice on Home ----------------
  // At most four dates: what is running now first, then what comes next. Kept for five minutes, so a repaint does not flicker.
  var KEPT = {};
  function news(d, role) {
    var mine = YOURS[role] || {}, many = all(d), ps = [];
    many.forEach(function (x) { (x.periods || []).forEach(function (p) { if (p.kind in mine) ps.push(Object.assign({}, p, { of: many.length > 1 ? x.calendar.session_label : "" })); }); });
    ps.sort(function (a, b) { return Date.parse(a.starts_at) - Date.parse(b.starts_at); });
    var w = where({ server_now: d.server_now, periods: ps }), line = function (p, now) {
      var head = mine[p.kind] || p.title, more = [mine[p.kind] && p.title !== kindLabel(p.kind) && p.title !== head ? p.title : "", p.of, now ? duty(p.kind, role) : ""].filter(Boolean).join(" · ");
      return '<li class="cal-note' + (now ? " is-now" : "") + '" style="--k:' + (KINDS[p.kind] || [0, "#475569"])[1] + '"><div><b>' + esc(head) + "</b>" + (more ? "<small>" + esc(more) + "</small>" : "") + '</div><span class="cal-when">' + (now ? "Until " + esc(short(p.ends_at)) + "<small>" + esc(daysLeft(p.ends_at, w.now)) + "</small>" : "From " + esc(short(p.starts_at)) + "<small>to " + esc(short(p.ends_at)) + "</small>") + "</span></li>"; };
    return w.current.slice(0, 3).map(function (p) { return line(p, true); }).concat(w.next.map(function (p) { return line(p, false); })).slice(0, 4);
  }
  function notice(o) {
    var box = o.into, role = o.role || "staff"; if (!box) return;
    var draw = function (d) {
      if (!box.isConnected) return;
      // Academic work waits for a calendar (portal_rules.calendar_required): the staff it stops are told here until one is published.
      if (!d.calendar && d.required && ["administrator", "academic", "registrar", "exam_officer", "tutor"].indexOf(role) >= 0) {
        var may = role === "administrator" || role === "academic";
        box.innerHTML = '<div class="notice e cal-missing"><b>No academic calendar is published.</b> Lectures, assignments, exams, marking and results wait until ' + (may ? "you publish one." : "the Academic Coordinator publishes one.") + (o.onOpen ? '<div class="row"><button type="button" class="btn s" data-cal-open>' + (may ? "Set up the calendar" : "See the calendar") + "</button></div>" : "") + "</div>";
        var go = box.querySelector("[data-cal-open]"); if (go) go.onclick = o.onOpen;
        return;
      }
      var l = news(d, role); box.innerHTML = l.length ? '<ul class="cal-notes" aria-label="Calendar dates for you">' + l.join("") + "</ul>" : o.empty ? '<p class="sub">' + esc(o.empty) + "</p>" : "";
    };
    var had = KEPT[role]; if (had) draw(had.d); if (had && Date.now() - had.t < 300000) return;
    load(o.sb).then(function (d) { KEPT[role] = { t: Date.now(), d: d }; draw(d); }).catch(function () { if (!had && box.isConnected && o.empty) box.innerHTML = '<p class="sub">The calendar could not be loaded.</p>'; });
  }

  // ---------------- full view ----------------
  function timeline(d, role) {
    var w = where(d), ps = d.periods || [], c = d.calendar;
    if (!c) return '<div class="notice i">No academic calendar has been published yet.</div>';
    var byMonth = {};
    ps.forEach(function (p) { var k = new Date(p.starts_at).toLocaleDateString("en-GB", { month: "long", year: "numeric" }); (byMonth[k] = byMonth[k] || []).push(p); });
    return '<div class="cal-head"><div><h3>' + esc(c.title) + '</h3><p class="sub">Session ' + esc(c.session_label) + " · " + esc(day(c.starts_on)) + " to " + esc(day(c.ends_on)) + (c.intake && c.intake !== c.session_label ? " · " + esc(c.intake) : "") + "</p></div>" +
      (w.progress != null ? '<div class="cal-progress"><span>' + w.progress + '% of the session complete</span><span class="cal-prog big"><i style="width:' + w.progress + '%"></i></span></div>' : "") + "</div>" +
      Object.keys(byMonth).map(function (m) {
        return '<h4 class="t-cat">' + esc(m) + '</h4><ul class="cal-list">' + byMonth[m].map(function (p) {
          var s = Date.parse(p.starts_at), e = Date.parse(p.ends_at), state = s <= w.now && e > w.now ? "now" : e <= w.now ? "past" : "next";
          return '<li class="cal-item is-' + state + '" style="--k:' + (KINDS[p.kind] || [0, "#475569"])[1] + '"><span class="cal-kind">' + esc(kindLabel(p.kind)) + "</span><div><b>" + esc(p.title) + "</b>" +
            (state === "now" ? ' <span class="pill ok">Now</span>' : "") + "<br><small>" + esc(day(p.starts_at)) + " → " + esc(day(p.ends_at)) + (p.intake ? " · " + esc(p.intake) : "") + "</small>" +
            (state === "now" && duty(p.kind, role) ? '<p class="cal-duty">' + esc(duty(p.kind, role)) + "</p>" : "") + (p.notes ? '<p class="sub">' + esc(p.notes) + "</p>" : "") + "</div></li>";
        }).join("") + "</ul>";
      }).join("");
  }

  // The running calendar in full; the others folded below it.
  function timelines(d, role) {
    var many = all(d); if (many.length < 2) return timeline(d, role);
    return timeline(Object.assign({ server_now: d.server_now }, many[0]), role) + many.slice(1).map(function (x) {
      return '<details class="cal-more"><summary>' + esc(x.calendar.session_label) + " · " + esc(day(x.calendar.starts_on)) + " to " + esc(day(x.calendar.ends_on)) + "</summary>" + timeline(Object.assign({ server_now: d.server_now }, x), role) + "</details>";
    }).join("");
  }

  // Last calendar drawn, per role, so reopening the Calendar tab shows it at once and refreshes
  // quietly (also when the connection has dropped).
  var LAST = {};
  function view(o) {
    var root = o.root, sb = o.sb, toast = o.toast || function (m) { alert(m); }, role = o.role || "staff";
    var cals = [], periods = [], sel = null, intakes = [];
    var lastKey = role + "|" + (o.canEdit ? 1 : 0);
    function refresh(open) {
      var shown = !o.canEdit && LAST[lastKey];
      if (shown) root.innerHTML = LAST[lastKey]; else if (!root.querySelector(".cal-panel")) root.innerHTML = '<p class="sub">Loading the academic calendar…</p>';
      var tasks = [load(sb)];
      if (o.canEdit) tasks.push(sb.from("academic_calendars").select("*").order("starts_on", { ascending: false }), sb.from("intakes").select("id,label,archived_at").order("year", { ascending: false }).limit(60));
      Promise.all(tasks).then(function (r) {
        var pub = r[0]; KEPT[role] = { t: Date.now(), d: pub };
        if (o.canEdit) { cals = (r[1].data || []); intakes = (r[2] && r[2].data) || []; }
        var html = '<div class="panel cal-panel">' + timelines(pub, role) + "</div>" + (o.canEdit ? editor() : "");
        if (!o.canEdit) { LAST[lastKey] = html; if (shown === html) return; }
        root.innerHTML = html;
        if (o.canEdit) { wire(); conflicts(); if (open && cals.some(function (c) { return c.id === open; })) openPeriods(open); }
      }).catch(function (e) { if (shown) return; root.innerHTML = '<div class="notice e">The academic calendar could not be loaded: ' + esc(e.message || e) + "</div>"; });
    }
    function editor() {
      return '<div class="panel"><div class="cal-ed-head"><h3>Manage calendars</h3><button class="btn s" type="button" data-cal="new">New calendar</button></div>' +
        '<p class="sub">Each intake can have its own calendar, and several can be published together. A new intake starts a draft calendar here by itself. You can change dates at any time.</p>' + rules() +
        (cals.length ? '<div class="tw"><table class="rt"><thead><tr><th>Session</th><th>For</th><th>Dates</th><th>Status</th><th></th></tr></thead><tbody>' + cals.map(function (c) {
          return "<tr><td><b>" + esc(c.session_label) + "</b><br><small>" + esc(c.title) + "</small></td><td>" + esc(intakeName(c.intake_id)) + "</td><td>" + esc(day(c.starts_on)) + " – " + esc(day(c.ends_on)) + '</td><td><span class="pill ' + (c.status === "published" ? "ok" : c.status === "draft" ? "info" : "") + '">' + esc(c.status) + "</span></td>" +
            '<td class="row"><button class="btn s g" data-cal="open" data-id="' + esc(c.id) + '">Dates and periods</button>' + (c.status !== "published" ? '<button class="btn s" data-cal="publish" data-id="' + esc(c.id) + '">Publish</button><button class="btn s r" data-cal="delete" data-id="' + esc(c.id) + '" aria-label="Delete ' + esc(c.session_label) + '">Delete</button>' : '<button class="btn s g" data-cal="archive" data-id="' + esc(c.id) + '">Archive</button>') + "</td></tr>";
        }).join("") + "</tbody></table></div>" : '<div class="notice i">No calendars yet. Create the first one.</div>') + '<div id="calPeriods"></div><div id="calConflicts" aria-live="polite"></div>' +
        '<div class="cal-out-row"><span class="sub">Need to do something outside the calendar, such as a late upload?</span><button class="btn s g" type="button" data-cal="outside">Work outside the calendar</button></div></div>';
    }
    function intakeName(id) { var i = id && intakes.filter(function (x) { return x.id === id; })[0]; return !id ? "Every intake" : i ? i.label : "An archived intake"; }
    function rules() {
      return '<details class="cal-rules"' + (cals.some(function (c) { return c.status === "published"; }) ? "" : " open") + '><summary>What each period opens</summary><ul>' + [["Orientation and Teaching", "lectures; assignments are due inside Teaching or Continuous assessment"], ["Continuous assessment", "tests on the Exam Portal, lectures and assignments"], ["Examinations", "exams on the Exam Portal, and approving results"], ["Teaching to Results", "entering marks"], ["Results", "approving and publishing results"], ["Outside these periods", "tutors and exam officers are stopped; you can extend the period, or go on with a reason"]].map(function (x) { return "<li><b>" + x[0] + ":</b> " + x[1] + ".</li>"; }).join("") + "</ul></details>";
    }
    // Dated work that falls outside the published periods: it is refused on the day unless the calendar or the date changes.
    function conflicts() {
      var box = root.querySelector("#calConflicts"); if (!box || !cals.some(function (c) { return c.status === "published"; })) return;
      sb.rpc("academic_calendar_conflicts").then(function (r) {
        if (r.error || !box.isConnected || !(r.data || []).length) return;
        box.innerHTML = '<div class="warnbox"><b>' + r.data.length + (r.data.length === 1 ? " item falls" : " items fall") + ' outside the calendar.</b> Extend the period, or change the date of the item.<ul class="cal-out">' + r.data.map(function (x, n) { return "<li><span><b>" + esc(x.kind) + ":</b> " + esc(x.title) + (x.course ? " (" + esc(x.course) + ")" : "") + " · " + esc(day(x.at)) + (x.until ? " to " + esc(day(x.until)) : "") + '</span><button class="btn s g" type="button" data-extend="' + n + '" aria-label="Extend the period for ' + esc(x.title) + '">Extend the period</button></li>'; }).join("") + "</ul></div>";
        box.querySelectorAll("[data-extend]").forEach(function (b) { b.onclick = function () { var x = r.data[Number(b.dataset.extend)]; b.disabled = true; extend(sb, { kinds: x.kinds, from: x.at, to: x.until, intake: x.intake }).then(function (t) { toast(t); box.innerHTML = ""; refresh(); }, function (e) { b.disabled = false; toast(e.message, 1); }); }; });
      });
    }
    // A whole session at once: the usual order of periods spread over the calendar's dates, to be adjusted afterwards.
    var STANDARD = [["admissions", "Admissions", 0, 0.24], ["registration", "Registration", 0.18, 0.26], ["orientation", "Orientation", 0.24, 0.28], ["teaching", "Teaching", 0.28, 0.78], ["ca", "Tests (continuous assessment)", 0.5, 0.6], ["exams", "Examinations", 0.78, 0.88], ["results", "Marking and results", 0.88, 1]];
    function standard(c) {
      var a = new Date(c.starts_on + "T00:00:00"), days = Math.round((new Date(c.ends_on + "T00:00:00") - a) / 86400000) + 1, at = function (n) { var d = new Date(a); d.setDate(d.getDate() + n); return d; };
      return STANDARD.filter(function (s) { return !periods.some(function (p) { return p.kind === s[0]; }); }).map(function (s) { var from = Math.min(days - 1, Math.round(s[2] * days)), to = Math.max(from + 1, Math.round(s[3] * days)); return { calendar_id: c.id, kind: s[0], title: s[1], starts_at: at(from).toISOString(), ends_at: at(to).toISOString(), is_public: true }; });
    }
    function wire() {
      root.querySelectorAll("[data-cal]").forEach(function (b) {
        b.onclick = function () {
          var id = b.dataset.id, act = b.dataset.cal;
          if (act === "new") return calForm(null);
          if (act === "open") return openPeriods(id);
          if (act === "outside") return outside({ sb: sb, toast: toast }, null);
          var c = cals.filter(function (x) { return x.id === id; })[0];
          if (act === "delete") { if (!confirm('Delete the calendar "' + c.session_label + '" and its periods? This cannot be undone.')) return; return sb.from("academic_calendars").delete().eq("id", id).then(function (r) { if (r.error) return toast(r.error.message, 1); toast("Calendar deleted."); refresh(); }); }
          var twin = c.intake_id && cals.filter(function (x) { return x.id !== id && x.status === "published" && x.intake_id === c.intake_id; })[0];
          if (act === "publish" && !confirm(twin ? "Publish this calendar? It replaces the published calendar of the same intake. Other calendars stay." : "Publish this calendar? Its students, tutors and staff see it at once. Other published calendars stay.")) return;
          if (act === "archive" && !confirm("Archive this calendar? Its students and staff no longer see it.")) return;
          sb.rpc("academic_calendar_set_status", { p_id: id, p_status: act === "publish" ? "published" : "archived" }).then(function (r) { if (r.error) return toast(r.error.message, 1); toast(act === "publish" ? "Calendar published." : "Calendar archived."); refresh(); });
        };
      });
    }
    function calForm(c) {
      var m = document.createElement("div"); m.className = "mdl";
      m.innerHTML = '<form class="mbox" role="dialog" aria-modal="true"><h3>' + (c ? "Edit calendar" : "New academic calendar") + '</h3>' +
        '<label class="f">Session<input class="in" name="session_label" required maxlength="40" placeholder="2026/2027" value="' + esc(c ? c.session_label : "") + '"></label>' +
        '<label class="f">Title<input class="in" name="title" required maxlength="160" placeholder="Academic calendar 2026/2027" value="' + esc(c ? c.title : "") + '"></label>' +
        '<label class="f">For<select class="in" name="intake_id"><option value="">Every intake</option>' + intakes.filter(function (i) { return !i.archived_at || (c && c.intake_id === i.id); }).map(function (i) { return '<option value="' + esc(i.id) + '"' + (c && c.intake_id === i.id ? " selected" : "") + ">" + esc(i.label) + "</option>"; }).join("") + "</select></label>" +
        '<div class="row"><label class="f">Starts<input class="in" type="date" name="starts_on" required value="' + esc(c ? c.starts_on : "") + '"></label><label class="f">Ends<input class="in" type="date" name="ends_on" required value="' + esc(c ? c.ends_on : "") + '"></label></div>' +
        (c ? '<label class="xm-check"><input type="checkbox" name="move"> If the start date changes, move every period by the same number of days</label>' : "") +
        '<label class="f">Notes<textarea class="in" name="notes" maxlength="4000" rows="3">' + esc(c ? c.notes || "" : "") + '</textarea></label>' +
        '<div class="row"><button class="btn" type="submit">Save</button><button class="btn g" type="button" data-x>Cancel</button></div></form>';
      document.body.appendChild(m);
      m.querySelector("[data-x]").onclick = function () { m.remove(); };
      m.querySelector("form").onsubmit = function (e) {
        e.preventDefault(); var f = e.target, row = { session_label: f.session_label.value.trim(), title: f.title.value.trim(), starts_on: f.starts_on.value, ends_on: f.ends_on.value, intake_id: f.intake_id.value || null, move: !!(f.move && f.move.checked), notes: f.notes.value.trim() || null };
        if (row.ends_on <= row.starts_on) return toast("The end date must be after the start date.", 1);
        sb.rpc("academic_calendar_save", { p_id: c ? c.id : null, p_data: row }).then(function (r) { if (r.error) return toast(r.error.message, 1); m.remove(); var n = r.data && r.data.outside; toast(n ? "Calendar saved. " + n + (n === 1 ? " period is" : " periods are") + " outside the new dates: check " + (n === 1 ? "it." : "them.") : c ? "Calendar saved." : "Calendar saved. Now add its periods."); refresh(r.data && r.data.id); });
      };
    }
    function openPeriods(id) {
      sel = cals.filter(function (c) { return c.id === id; })[0]; var box = root.querySelector("#calPeriods");
      box.innerHTML = '<p class="sub">Loading periods…</p>';
      sb.from("academic_calendar_periods").select("*").eq("calendar_id", id).order("starts_at").then(function (r) {
        if (r.error) { box.innerHTML = '<div class="notice e">' + esc(r.error.message) + "</div>"; return; }
        periods = r.data || [];
        box.innerHTML = '<div class="cal-ed-head"><h3>' + esc(sel.session_label) + " · periods</h3><div class=\"row\"><button class=\"btn s g\" type=\"button\" data-p=\"editcal\">Change dates</button><button class=\"btn s\" type=\"button\" data-p=\"add\">Add period</button></div></div>" +
          (periods.length ? '<div class="tw"><table class="rt"><thead><tr><th>Type</th><th>Title</th><th>Starts</th><th>Ends</th><th>Visible to</th><th></th></tr></thead><tbody>' + periods.map(function (p) {
            return '<tr><td><span class="cal-kind" style="--k:' + (KINDS[p.kind] || [0, "#475569"])[1] + '">' + esc(kindLabel(p.kind)) + "</span></td><td>" + esc(p.title) + "</td><td>" + esc(day(p.starts_at)) + "</td><td>" + esc(day(p.ends_at)) + "</td><td>" + (p.is_public ? "Students and staff" : "Staff only") +
              '</td><td class="row"><button class="btn s g" data-p="edit" data-id="' + esc(p.id) + '">Edit</button><button class="btn s g" data-p="del" data-id="' + esc(p.id) + '">Remove</button></td></tr>';
          }).join("") + "</tbody></table></div>" + (periods.some(function (p) { return p.kind === "teaching"; }) ? "" : '<div class="notice i">Teaching, tests, exams and results are not set yet.<div class="row"><button class="btn s" type="button" data-p="std">Fill in the other periods</button></div></div>') : '<div class="notice i"><b>No periods yet.</b> Fill in a standard session and adjust the dates, or add the periods one by one.<div class="row"><button class="btn s" type="button" data-p="std">Fill in a standard session</button></div></div>');
        box.querySelectorAll("[data-p]").forEach(function (b) {
          b.onclick = function () {
            var p = periods.filter(function (x) { return x.id === b.dataset.id; })[0];
            if (b.dataset.p === "editcal") return calForm(sel);
            if (b.dataset.p === "std") { b.disabled = true; return sb.from("academic_calendar_periods").insert(standard(sel)).then(function (r) { if (r.error) { b.disabled = false; return toast(r.error.message, 1); } toast("Periods added. Check each date, then publish the calendar."); openPeriods(id); }); }
            if (b.dataset.p === "add") return periodForm(null);
            if (b.dataset.p === "edit") return periodForm(p);
            if (b.dataset.p === "del" && confirm("Remove the period \"" + p.title + "\"?")) sb.from("academic_calendar_periods").delete().eq("id", p.id).then(function (r) { if (r.error) return toast(r.error.message, 1); toast("Period removed."); openPeriods(id); });
          };
        });
        box.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
    }
    function local(x) { if (!x) return ""; var d = new Date(x); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); }
    function periodForm(p) {
      var m = document.createElement("div"); m.className = "mdl";
      m.innerHTML = '<form class="mbox" role="dialog" aria-modal="true"><h3>' + (p ? "Edit period" : "Add period") + '</h3>' +
        '<label class="f">Type<select class="in" name="kind">' + Object.keys(KINDS).map(function (k) { return '<option value="' + k + '"' + (p && p.kind === k ? " selected" : "") + ">" + esc(KINDS[k][0]) + "</option>"; }).join("") + "</select></label>" +
        '<label class="f">Title<input class="in" name="title" required maxlength="160" placeholder="First semester teaching" value="' + esc(p ? p.title : "") + '"></label>' +
        '<div class="row"><label class="f">Starts<input class="in" type="datetime-local" name="starts_at" required value="' + esc(p ? local(p.starts_at) : "") + '"></label><label class="f">Ends<input class="in" type="datetime-local" name="ends_at" required value="' + esc(p ? local(p.ends_at) : "") + '"></label></div>' +
        '<label class="f">Intake (optional)<select class="in" name="intake_id"><option value="">All intakes</option>' + intakes.filter(function (i) { return !i.archived_at || (p && p.intake_id === i.id); }).map(function (i) { return '<option value="' + esc(i.id) + '"' + (p && p.intake_id === i.id ? " selected" : "") + ">" + esc(i.label) + "</option>"; }).join("") + "</select></label>" +
        '<label class="xm-check"><input type="checkbox" name="is_public"' + (!p || p.is_public ? " checked" : "") + "> Show to students</label>" +
        '<label class="f">Notes<textarea class="in" name="notes" maxlength="2000" rows="2">' + esc(p ? p.notes || "" : "") + '</textarea></label>' +
        '<div class="row"><button class="btn" type="submit">Save</button><button class="btn g" type="button" data-x>Cancel</button></div></form>';
      document.body.appendChild(m);
      m.querySelector("[data-x]").onclick = function () { m.remove(); };
      m.querySelector("form").onsubmit = function (e) {
        e.preventDefault(); var f = e.target;
        var row = { calendar_id: sel.id, kind: f.kind.value, title: f.title.value.trim(), starts_at: new Date(f.starts_at.value).toISOString(), ends_at: new Date(f.ends_at.value).toISOString(), intake_id: f.intake_id.value || null, is_public: f.is_public.checked, notes: f.notes.value.trim() || null };
        if (Date.parse(row.ends_at) <= Date.parse(row.starts_at)) return toast("The end must be after the start.", 1);
        (p ? sb.from("academic_calendar_periods").update(row).eq("id", p.id) : sb.from("academic_calendar_periods").insert(row)).then(function (r) { if (r.error) return toast(r.error.message, 1); m.remove(); toast("Period saved."); openPeriods(sel.id); if (sel.status === "published") refreshTimeline(); });
      };
    }
    function refreshTimeline() { load(sb).then(function (d) { var pnl = root.querySelector(".cal-panel"); if (pnl) pnl.innerHTML = timelines(d, role); }); }
    refresh();
  }
  // ---------------- extending, or going on with a reason ----------------
  function extend(sb, d) {
    return sb.rpc("academic_calendar_extend", { p_kinds: d.kinds, p_from: d.from, p_to: d.to || null, p_intake: d.intake || null }).then(function (r) {
      if (r.error) throw r.error; return r.data.title + " now runs from " + short(r.data.starts_at) + " to " + short(Date.parse(r.data.ends_at) - 1000) + "."; });
  }
  // Resolves true when the work may go on: the period was extended, or a reason was given. d: what was refused, or nothing.
  function outside(o, d) {
    return new Promise(function (done) {
      var m = document.createElement("div"), from = document.activeElement; m.className = "mdl";
      m.innerHTML = '<div class="mbox cal-ask" role="dialog" aria-modal="true" aria-labelledby="calAskT"><h3 id="calAskT">' + (d ? "Outside the academic calendar" : "Work outside the calendar") + "</h3>" +
        (d ? "<p>" + (d.none ? "No academic calendar is published yet" : "The calendar has no " + esc(d.period) + " period on " + esc(day(d.from)) + (d.to ? " to " + esc(day(d.to)) : "")) + ", so " + esc(d.what) + " is waiting for you.</p>" + (d.none ? "" : '<button class="btn" type="button" data-ask="extend">Extend the period and go on</button><p class="sub">The nearest matching period is stretched for everyone.</p>') + "<h4>" + (d.none ? "Go on without a calendar" : "Or go on just this once") + "</h4>" : "<p>For the next hour the calendar will not stop you. Tutors and other staff still follow it.</p>") +
        '<label class="f">Reason (kept in the activity log)<input class="in" id="calWhy" maxlength="300" placeholder="e.g. Late script handed in with permission"></label><p class="err" role="alert" id="calAskE" hidden></p>' +
        '<div class="row"><button class="btn' + (d && !d.none ? " g" : "") + '" type="button" data-ask="reason">' + (d ? "Go on with this reason" : "Start") + '</button><button class="btn g" type="button" data-ask="no">Cancel</button></div></div>';
      document.body.appendChild(m);
      var end = function (ok) { document.removeEventListener("keydown", key, true); m.remove(); if (from && from.focus) from.focus(); done(ok); }, key = function (e) { if (e.key === "Escape") { e.stopPropagation(); end(false); } };
      var say = function (b, t) { b.disabled = false; var e = m.querySelector("#calAskE"); e.textContent = t; e.hidden = false; };
      document.addEventListener("keydown", key, true);
      m.querySelectorAll("[data-ask]").forEach(function (b) {
        b.onclick = function () {
          if (b.dataset.ask === "no") return end(false);
          b.disabled = true;
          if (b.dataset.ask === "extend") return extend(o.sb, d).then(function (t) { o.toast(t); end(true); }, function (e) { say(b, e.message); });
          var why = m.querySelector("#calWhy").value.trim(); if (why.length < 5) { say(b, "Say why in a few words."); return m.querySelector("#calWhy").focus(); }
          o.sb.rpc("academic_calendar_override", { p_reason: why, p_minutes: d ? 15 : 60 }).then(function (r) { if (r.error) return say(b, r.error.message); o.toast(d ? "Going on. The reason is in the activity log." : "You can work outside the calendar for the next hour."); end(true); });
        };
      });
      (m.querySelector("[data-ask=extend]") || m.querySelector("#calWhy")).focus();
    });
  }
  // The database refuses with the hint "calendar". An administrator or coordinator is asked once, then the same request is sent again.
  var watch = null, asking = null, send = window.fetch;
  if (send) window.fetch = function (input, init) {
    var again = watch && input && typeof input === "object" && input.clone ? input.clone() : input;
    return send.call(window, input, init).then(function (r) {
      if (!watch || r.status !== 400 || !/\/rest\/v1\//.test(r.url || String(input && input.url || input))) return r;
      return r.clone().json().then(function (e) {
        var d; if (!e || e.hint !== "calendar") return r; try { d = JSON.parse(e.details); } catch (x) { return r; }
        asking = asking || outside(watch, d).then(function (ok) { asking = null; return ok; });
        return asking.then(function (ok) { return ok ? send.call(window, again, init) : r; });
      }, function () { return r; });
    });
  };
  function guard(o) { watch = ["administrator", "academic"].indexOf(o.role) >= 0 ? { sb: o.sb, toast: o.toast } : null; }
  window.AHCalendar = { load: load, notice: notice, view: view, timeline: timeline, timelines: timelines, where: where, guard: guard, kinds: KINDS };
})();
