/* js/academic-calendar.js  -  the published academic calendar, shared by every dashboard and the
   public Student Hub.
     AHCalendar.banner({ sb, role, before | into, href })  slim "where we are now" strip
     AHCalendar.view({ root, sb, toast, role, canEdit })    full calendar; editor when canEdit
   Data: rpc academic_calendar_published() (public periods for visitors, all periods for staff);
   drafts and edits use the academic_calendars / academic_calendar_periods tables (RLS:
   administrator and academic write). */
(function () {
  "use strict";
  var KINDS = {
    orientation: ["Orientation", "#0e7490"], admissions: ["Admissions", "#7c3aed"], registration: ["Registration", "#2563eb"],
    teaching: ["Teaching", "#15803d"], ca: ["Continuous assessment", "#b45309"], exams: ["Examinations", "#945f08"],
    results: ["Results", "#be185d"], "break": ["Break", "#64748b"], holiday: ["Holiday", "#64748b"], event: ["Event", "#475569"]
  };
  // What each period asks of each role. "staff" is the fallback for other staff roles.
  var DUTY = {
    admissions: { administrator: "Admissions are open: keep intakes, fees and the website current.", registrar: "Process new applications and admission decisions promptly.", finance: "Verify application and tuition payments.", academic: "Confirm course capacity and tutors for the incoming intake.", tutor: "Admissions are open; prepare course materials for the next intake.", student: "Admissions are open for new courses.", "public": "Admissions are open. Apply before the closing date." },
    registration: { administrator: "Registration is open: confirm enrolments and intakes.", registrar: "Complete student registration and course enrolment.", finance: "Clear outstanding tuition before registration closes.", academic: "Approve course enrolments and tutor allocation.", tutor: "Check your class lists as students register.", student: "Complete your registration and course enrolment.", "public": "Registration is in progress for admitted students." },
    orientation: { tutor: "Welcome new students and share the course outline.", student: "Attend orientation and collect your course outline.", "public": "Orientation is in progress for new students.", staff: "Orientation is in progress for new students." },
    teaching: { administrator: "Teaching is in progress: monitor lectures and attendance.", academic: "Monitor lecture delivery and tutor schedules.", tutor: "Deliver planned lectures, post materials and set assignments.", registrar: "Keep student records and deferments current.", student: "Attend lectures and submit assignments on time.", "public": "Teaching is in progress." },
    ca: { administrator: "Continuous assessment is running.", academic: "Check that CA tests are set and marked on time.", tutor: "Set, supervise and mark continuous assessment.", student: "Continuous assessment is running. Check the Exam Portal.", "public": "Continuous assessment is in progress." },
    exams: { administrator: "Examinations are in progress: watch supervision flags and marking.", academic: "Coordinate exam timetables, supervision and marking.", tutor: "Supervise your exams and mark scripts promptly.", registrar: "Confirm candidate lists and handle exam queries.", student: "Examinations are in progress. Sign in at the Exam Portal at your exam time.", "public": "Examinations are in progress. Candidates sign in at the Exam Portal." },
    results: { administrator: "Results period: review and approve publication.", academic: "Moderate and approve results for publication.", tutor: "Finish marking and publish results.", registrar: "Prepare result slips and transcripts.", student: "Results are being published. Check your results.", "public": "Results are being published." },
    "break": { staff: "Break: no lectures or exams are scheduled.", student: "Break: no lectures or exams are scheduled.", "public": "The Hub is on a scheduled break." },
    holiday: { staff: "Public holiday: no lectures or exams are scheduled.", student: "Public holiday: no lectures or exams are scheduled.", "public": "Public holiday." },
    event: { staff: "A scheduled event is taking place.", student: "A scheduled event is taking place.", "public": "A scheduled event is taking place." }
  };
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function day(x) { return x ? new Date(x).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : ""; }
  function short(x) { return x ? new Date(x).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ""; }
  function kindLabel(k) { return (KINDS[k] || [k])[0]; }
  function duty(kind, role) { var d = DUTY[kind] || {}; return d[role] || (role === "student" || role === "public" ? d["public"] : d.staff) || d["public"] || ""; }
  function daysLeft(t, now) { var d = Math.ceil((Date.parse(t) - now) / 86400000); return d <= 0 ? "ends today" : d === 1 ? "1 day left" : d + " days left"; }

  function load(sb) {
    if (sb && sb.rpc) return sb.rpc("academic_calendar_published").then(function (r) { if (r.error) throw r.error; return r.data || {}; });
    var C = window.APPLY_CONFIG || {};
    if (!C.SUPABASE_URL || !C.SUPABASE_ANON_KEY) return Promise.reject(new Error("not configured"));
    return fetch(C.SUPABASE_URL + "/rest/v1/rpc/academic_calendar_published", { method: "POST", headers: { apikey: C.SUPABASE_ANON_KEY, Authorization: "Bearer " + C.SUPABASE_ANON_KEY, "content-type": "application/json" }, body: "{}" })
      .then(function (r) { if (!r.ok) throw new Error("calendar " + r.status); return r.json(); });
  }
  function where(data) {
    var now = data.server_now ? Date.parse(data.server_now) : Date.now(), ps = data.periods || [];
    var cur = ps.filter(function (p) { return Date.parse(p.starts_at) <= now && Date.parse(p.ends_at) > now; });
    var next = ps.filter(function (p) { return Date.parse(p.starts_at) > now; }).slice(0, 3);
    var c = data.calendar, prog = null;
    if (c) { var a = Date.parse(c.starts_on), b = Date.parse(c.ends_on) + 86400000; prog = Math.max(0, Math.min(100, Math.round((now - a) * 100 / (b - a)))); }
    return { now: now, current: cur, next: next, progress: prog };
  }

  // ---------------- banner ----------------
  function banner(o) {
    o = o || {};
    var el = document.createElement("section"); el.className = "cal-bar"; el.setAttribute("aria-label", "Academic calendar"); el.hidden = true;
    if (o.into) o.into.appendChild(el); else if (o.before && o.before.parentNode) o.before.parentNode.insertBefore(el, o.before); else return null;
    load(o.sb).then(function (d) {
      // Academic work waits for a calendar (portal_rules.calendar_required): staff are told on every page until one is published.
      if (!d.calendar && d.required && ["public", "student"].indexOf(o.role || "public") < 0) {
        var may = ["administrator", "academic"].indexOf(o.role) >= 0;
        el.hidden = false; el.classList.add("is-missing");
        el.innerHTML = '<div class="cal-bar-in"><span><b>No academic calendar is published.</b> New intakes, lectures, assignments, exams, marking and results are closed until ' + (may ? "you publish one." : "the Academic Coordinator publishes one.") + "</span>" + (o.href ? '<a class="cal-bar-link" href="' + esc(o.href) + '" data-cal-open>' + (may ? "Set up the calendar" : "See the calendar") + "</a>" : "") + "</div>";
        var go = el.querySelector("[data-cal-open]"); if (go && o.onOpen) go.onclick = function (e) { e.preventDefault(); o.onOpen(); };
        return;
      }
      if (!d.calendar) { if (o.showEmpty) { el.hidden = false; el.innerHTML = '<div class="cal-bar-in"><span class="cal-bar-session">Academic calendar</span><span class="cal-bar-now">No academic calendar has been published yet.</span></div>'; } return; }
      var w = where(d), role = o.role || "public", c = d.calendar;
      if (!w.current.length && !w.next.length) return; // nothing running or coming up: no empty strip (the full calendar stays in the menu)
      var now = w.current.length ? w.current.map(function (p) {
        return '<span class="cal-chip" style="--k:' + (KINDS[p.kind] || [0, "#475569"])[1] + '"><b>' + esc(kindLabel(p.kind)) + "</b> " + esc(p.title) + " · until " + esc(short(p.ends_at)) + " (" + esc(daysLeft(p.ends_at, w.now)) + ")</span>";
      }).join("") : "";
      var next = w.next[0] ? '<span class="cal-bar-next">Next: <b>' + esc(kindLabel(w.next[0].kind)) + "</b> " + esc(w.next[0].title) + " from " + esc(short(w.next[0].starts_at)) + "</span>" : "";
      var req = w.current.map(function (p) { return duty(p.kind, role); }).filter(Boolean).filter(function (x, i, a) { return a.indexOf(x) === i; });
      el.innerHTML = '<div class="cal-bar-in"><span class="cal-bar-session" title="' + esc(c.title) + '">' + esc(c.session_label) + (w.progress != null ? ' <span class="cal-prog" role="img" aria-label="' + w.progress + '% of the session complete"><i style="width:' + w.progress + '%"></i></span>' : "") + "</span>" +
        (now ? '<span class="cal-bar-now">' + now + "</span>" : "") + next +
        (req.length ? '<span class="cal-bar-req"><b>For you:</b> ' + esc(req.join(" ")) + "</span>" : "") +
        (o.href ? '<a class="cal-bar-link" href="' + esc(o.href) + '"' + (o.onOpen ? ' data-cal-open' : "") + ">Full calendar</a>" : "") + "</div>";
      if (o.onOpen) { var a = el.querySelector("[data-cal-open]"); if (a) a.onclick = function (e) { e.preventDefault(); o.onOpen(); }; }
      el.hidden = false;
    }).catch(function () { el.remove(); });
    return el;
  }

  // ---------------- full view ----------------
  function timeline(d, role) {
    var w = where(d), ps = d.periods || [], c = d.calendar;
    if (!c) return '<div class="notice i">No academic calendar has been published yet.</div>';
    var byMonth = {};
    ps.forEach(function (p) { var k = new Date(p.starts_at).toLocaleDateString("en-GB", { month: "long", year: "numeric" }); (byMonth[k] = byMonth[k] || []).push(p); });
    return '<div class="cal-head"><div><h3>' + esc(c.title) + '</h3><p class="sub">Session ' + esc(c.session_label) + " · " + esc(day(c.starts_on)) + " to " + esc(day(c.ends_on)) + (c.enforce ? ' · <span class="pill ok">Schedule enforced</span>' : "") + "</p></div>" +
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

  // Last calendar drawn, per role, so reopening the Calendar tab shows it at once and refreshes
  // quietly (also when the connection has dropped).
  var LAST = {};
  function view(o) {
    var root = o.root, sb = o.sb, toast = o.toast || function (m) { alert(m); }, role = o.role || "staff";
    var cals = [], periods = [], sel = null, intakes = [];
    var lastKey = role + "|" + (o.canEdit ? 1 : 0);
    function refresh() {
      var shown = !o.canEdit && LAST[lastKey];
      if (shown) root.innerHTML = LAST[lastKey]; else if (!root.querySelector(".cal-panel")) root.innerHTML = '<p class="sub">Loading the academic calendar…</p>';
      var tasks = [load(sb)];
      if (o.canEdit) tasks.push(sb.from("academic_calendars").select("*").order("starts_on", { ascending: false }), sb.from("intakes").select("id,label,archived_at").order("year", { ascending: false }).limit(60));
      Promise.all(tasks).then(function (r) {
        var pub = r[0];
        if (o.canEdit) { cals = (r[1].data || []); intakes = (r[2] && r[2].data) || []; }
        var html = '<div class="panel cal-panel">' + timeline(pub, role) + "</div>" + (o.canEdit ? editor() : "");
        if (!o.canEdit) { LAST[lastKey] = html; if (shown === html) return; }
        root.innerHTML = html;
        if (o.canEdit) { wire(); conflicts(); }
      }).catch(function (e) { if (shown) return; root.innerHTML = '<div class="notice e">The academic calendar could not be loaded: ' + esc(e.message || e) + "</div>"; });
    }
    function editor() {
      return '<div class="panel"><div class="cal-ed-head"><h3>Manage calendars</h3><button class="btn s" type="button" data-cal="new">New calendar</button></div>' +
        '<p class="sub">Draft a calendar, add its periods, then publish it. Publishing replaces the current calendar on every dashboard and the Student Hub.</p>' + rules() +
        (cals.length ? '<div class="tw"><table class="rt"><thead><tr><th>Session</th><th>Title</th><th>Dates</th><th>Status</th><th>Always enforced</th><th></th></tr></thead><tbody>' + cals.map(function (c) {
          return "<tr><td><b>" + esc(c.session_label) + "</b></td><td>" + esc(c.title) + "</td><td>" + esc(day(c.starts_on)) + " – " + esc(day(c.ends_on)) + '</td><td><span class="pill ' + (c.status === "published" ? "ok" : c.status === "draft" ? "info" : "") + '">' + esc(c.status) + "</span></td><td>" + (c.enforce ? "Yes" : "No") +
            '</td><td class="row"><button class="btn s g" data-cal="open" data-id="' + esc(c.id) + '">Periods</button>' + (c.status !== "published" ? '<button class="btn s" data-cal="publish" data-id="' + esc(c.id) + '">Publish</button>' : '<button class="btn s g" data-cal="archive" data-id="' + esc(c.id) + '">Archive</button>') + "</td></tr>";
        }).join("") + "</tbody></table></div>" : '<div class="notice i">No calendars yet. Create the first one.</div>') + '<div id="calPeriods"></div><div id="calConflicts" aria-live="polite"></div></div>';
    }
    function rules() {
      return '<details class="cal-rules"' + (cals.some(function (c) { return c.status === "published"; }) ? "" : " open") + '><summary>What each period opens</summary><ul>' + [["Admissions", "new intakes and their application dates"], ["Orientation and Teaching", "lectures; assignments are due inside Teaching or Continuous assessment"], ["Continuous assessment", "tests on the Exam Portal, lectures and assignments"], ["Examinations", "exams on the Exam Portal, and approving results"], ["Teaching to Results", "entering marks"], ["Results", "approving and publishing results"]].map(function (x) { return "<li><b>" + x[0] + ":</b> " + x[1] + ".</li>"; }).join("") + "</ul></details>";
    }
    // Dated work that falls outside the published periods: it is refused on the day unless the calendar or the date changes.
    function conflicts() {
      var box = root.querySelector("#calConflicts"); if (!box || !cals.some(function (c) { return c.status === "published"; })) return;
      sb.rpc("academic_calendar_conflicts").then(function (r) {
        if (r.error || !box.isConnected || !(r.data || []).length) return;
        box.innerHTML = '<div class="warnbox"><b>' + r.data.length + (r.data.length === 1 ? " item does" : " items do") + ' not fit the published calendar.</b> Change its date, or add a period that covers it.<ul class="cal-out">' + r.data.map(function (x) { return "<li><b>" + esc(x.kind) + ":</b> " + esc(x.title) + (x.course ? " (" + esc(x.course) + ")" : "") + " · " + esc(day(x.at)) + (x.until ? " to " + esc(day(x.until)) : "") + "</li>"; }).join("") + "</ul></div>";
      });
    }
    // A whole session at once: the usual order of periods spread over the calendar's dates, to be adjusted afterwards.
    var STANDARD = [["admissions", "Admissions", 0, 0.24], ["registration", "Registration", 0.18, 0.26], ["orientation", "Orientation", 0.24, 0.28], ["teaching", "Teaching", 0.28, 0.78], ["ca", "Tests (continuous assessment)", 0.5, 0.6], ["exams", "Examinations", 0.78, 0.88], ["results", "Marking and results", 0.88, 1]];
    function standard(c) {
      var a = new Date(c.starts_on + "T00:00:00"), days = Math.round((new Date(c.ends_on + "T00:00:00") - a) / 86400000) + 1, at = function (n) { var d = new Date(a); d.setDate(d.getDate() + n); return d; };
      return STANDARD.map(function (s) { var from = Math.min(days - 1, Math.round(s[2] * days)), to = Math.max(from + 1, Math.round(s[3] * days)); return { calendar_id: c.id, kind: s[0], title: s[1], starts_at: at(from).toISOString(), ends_at: at(to).toISOString(), is_public: true }; });
    }
    function wire() {
      root.querySelectorAll("[data-cal]").forEach(function (b) {
        b.onclick = function () {
          var id = b.dataset.id, act = b.dataset.cal;
          if (act === "new") return calForm(null);
          if (act === "open") return openPeriods(id);
          if (act === "publish" && !confirm("Publish this calendar? It replaces the current calendar on every dashboard and the Student Hub.")) return;
          if (act === "archive" && !confirm("Archive the published calendar? Dashboards will show no calendar until another is published.")) return;
          sb.rpc("academic_calendar_set_status", { p_id: id, p_status: act === "publish" ? "published" : "archived" }).then(function (r) { if (r.error) return toast(r.error.message, 1); toast(act === "publish" ? "Calendar published." : "Calendar archived."); refresh(); });
        };
      });
    }
    function calForm(c) {
      var m = document.createElement("div"); m.className = "mdl";
      m.innerHTML = '<form class="mbox" role="dialog" aria-modal="true"><h3>' + (c ? "Edit calendar" : "New academic calendar") + '</h3>' +
        '<label class="f">Session<input class="in" name="session_label" required maxlength="40" placeholder="2026/2027" value="' + esc(c ? c.session_label : "") + '"></label>' +
        '<label class="f">Title<input class="in" name="title" required maxlength="160" placeholder="Academic calendar 2026/2027" value="' + esc(c ? c.title : "") + '"></label>' +
        '<div class="row"><label class="f">Starts<input class="in" type="date" name="starts_on" required value="' + esc(c ? c.starts_on : "") + '"></label><label class="f">Ends<input class="in" type="date" name="ends_on" required value="' + esc(c ? c.ends_on : "") + '"></label></div>' +
        '<label class="xm-check"><input type="checkbox" name="enforce"' + (c && c.enforce ? " checked" : "") + '> Always enforce this calendar, even if the calendar rule is turned off in Settings</label>' +
        '<label class="f">Notes<textarea class="in" name="notes" maxlength="4000" rows="3">' + esc(c ? c.notes || "" : "") + '</textarea></label>' +
        '<div class="row"><button class="btn" type="submit">Save</button><button class="btn g" type="button" data-x>Cancel</button></div></form>';
      document.body.appendChild(m);
      m.querySelector("[data-x]").onclick = function () { m.remove(); };
      m.querySelector("form").onsubmit = function (e) {
        e.preventDefault(); var f = e.target, row = { session_label: f.session_label.value.trim(), title: f.title.value.trim(), starts_on: f.starts_on.value, ends_on: f.ends_on.value, enforce: f.enforce.checked, notes: f.notes.value.trim() || null };
        if (row.ends_on <= row.starts_on) return toast("The end date must be after the start date.", 1);
        (c ? sb.from("academic_calendars").update(row).eq("id", c.id) : sb.from("academic_calendars").insert(row)).then(function (r) { if (r.error) return toast(r.error.message, 1); m.remove(); toast(c ? "Calendar saved." : "Calendar saved. Now add its periods."); refresh(); });
      };
    }
    function openPeriods(id) {
      sel = cals.filter(function (c) { return c.id === id; })[0]; var box = root.querySelector("#calPeriods");
      box.innerHTML = '<p class="sub">Loading periods…</p>';
      sb.from("academic_calendar_periods").select("*").eq("calendar_id", id).order("starts_at").then(function (r) {
        if (r.error) { box.innerHTML = '<div class="notice e">' + esc(r.error.message) + "</div>"; return; }
        periods = r.data || [];
        box.innerHTML = '<div class="cal-ed-head"><h3>' + esc(sel.session_label) + " · periods</h3><div class=\"row\"><button class=\"btn s g\" type=\"button\" data-p=\"editcal\">Edit calendar</button><button class=\"btn s\" type=\"button\" data-p=\"add\">Add period</button></div></div>" +
          (periods.length ? '<div class="tw"><table class="rt"><thead><tr><th>Type</th><th>Title</th><th>Starts</th><th>Ends</th><th>Visible to</th><th></th></tr></thead><tbody>' + periods.map(function (p) {
            return '<tr><td><span class="cal-kind" style="--k:' + (KINDS[p.kind] || [0, "#475569"])[1] + '">' + esc(kindLabel(p.kind)) + "</span></td><td>" + esc(p.title) + "</td><td>" + esc(day(p.starts_at)) + "</td><td>" + esc(day(p.ends_at)) + "</td><td>" + (p.is_public ? "Everyone" : "Staff only") +
              '</td><td class="row"><button class="btn s g" data-p="edit" data-id="' + esc(p.id) + '">Edit</button><button class="btn s g" data-p="del" data-id="' + esc(p.id) + '">Remove</button></td></tr>';
          }).join("") + "</tbody></table></div>" : '<div class="notice i"><b>No periods yet.</b> Fill in a standard session and adjust the dates, or add the periods one by one.<div class="row"><button class="btn s" type="button" data-p="std">Fill in a standard session</button></div></div>');
        box.querySelectorAll("[data-p]").forEach(function (b) {
          b.onclick = function () {
            var p = periods.filter(function (x) { return x.id === b.dataset.id; })[0];
            if (b.dataset.p === "editcal") return calForm(sel);
            if (b.dataset.p === "std") { b.disabled = true; return sb.from("academic_calendar_periods").insert(standard(sel)).then(function (r) { if (r.error) { b.disabled = false; return toast(r.error.message, 1); } toast("Seven periods added. Check each date, then publish the calendar."); openPeriods(id); }); }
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
        '<label class="xm-check"><input type="checkbox" name="is_public"' + (!p || p.is_public ? " checked" : "") + "> Show on the public Student Hub and the student portal</label>" +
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
    function refreshTimeline() { load(sb).then(function (d) { var pnl = root.querySelector(".cal-panel"); if (pnl) pnl.innerHTML = timeline(d, role); }); }
    refresh();
  }
  window.AHCalendar = { load: load, banner: banner, view: view, timeline: timeline, where: where, kinds: KINDS };
  // Public pages: <div data-ah-calendar-bar data-role="public" data-href="..."></div> mounts the strip.
  function auto() { document.querySelectorAll("[data-ah-calendar-bar]").forEach(function (box) { if (box.dataset.mounted) return; box.dataset.mounted = "1"; banner({ into: box, role: box.dataset.role || "public", href: box.dataset.href || "" }); });
    document.querySelectorAll("[data-ah-calendar-view]").forEach(function (box) {
      if (box.dataset.mounted) return; box.dataset.mounted = "1";
      var host = box.closest("[data-ah-calendar-section]") || box;
      load(null).then(function (d) { if (!d.calendar) { host.hidden = true; return; } box.innerHTML = timeline(d, "public"); host.hidden = false; }).catch(function () { host.hidden = true; });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", auto); else auto();
})();
