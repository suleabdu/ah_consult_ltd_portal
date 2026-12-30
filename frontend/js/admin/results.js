/* Admin dashboard: Course results page (V20.8). Type marks for one student, or upload the ready-filled template and check
   every row before it is saved. The Academic Coordinator or an Exam Officer then approves and publishes (V20.22).
   Who may do what is enforced in the database (migrations 099 and 110). */
(function () {
  'use strict';
  var STATE = { none: ['none', 'No marks'], part: ['wait', 'Incomplete'], draft: ['wait', 'To approve'], back: ['bad', 'Sent back'], approved: ['info', 'Approved'], published: ['ok', 'Published'], review: ['bad', 'Needs checking'] };
  var OUTCOME = { check: ['wait', 'Confirm'], 'new': ['ok', 'New'], change: ['wait', 'Changed'], same: ['none', 'No change'], error: ['bad', 'Fix this'] };
  function make(ctx) {
    var G = window.AHGrading, sb = ctx.sb, D = ctx.D, esc = ctx.esc, toast = ctx.toast, F = { course: '', intake: '', state: '', q: '' };
    var plural = function (n, one) { return n.toLocaleString() + ' ' + one + (n === 1 ? '' : 's'); };
    var stateOf = function (r) { return !r.result_id ? 'none' : r.published_at ? 'published' : r.grading_model === 'needs_review' ? 'review' : missing(r) ? 'part' : r.approved_at ? 'approved' : r.returned_at ? 'back' : 'draft'; };
    var A = window.AHAdminAssessments ? window.AHAdminAssessments.make(ctx) : null;
    // Which marks are still needed. Only a result with all three can be published.
    var missing = function (r) { return r.grading_model !== 'attendance_ca_exams_40_30_30' ? '' : [['attendance', 'Attendance'], ['ca', 'CA'], ['exams', 'Exams']].filter(function (k) { return r[k[0]] == null; }).map(function (k) { return k[1]; }).join(', '); };
    var show = function (v) { return v == null ? '-' : v; };
    // A mark with its limit: "36 / 40", under the rules that result uses.
    var out = function (r, k) { return r[k] == null ? '-' : r.grading_model === 'attendance_ca_exams_40_30_30' ? '<span class="nw">' + r[k] + ' <small>/ ' + G.of(r.scheme_id)[k] + '</small></span>' : show(r[k]); };
    var courseName = function (code) { var c = (D.courses || []).find(function (k) { return k.code === code; }); return c ? c.name + (c.category ? ' (' + c.category + ')' : '') : code; };
    var pill = function (p) { return '<span class="pill ' + p[0] + '">' + p[1] + '</span>'; };
    var options = function (list, value, all) { return '<option value="">' + all + '</option>' + list.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (o[0] === value ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join(''); };
    function view() {
      return '<h1>Course results</h1><p class="sub">Enter marks for one student or upload the template. The Academic Coordinator or an Exam Officer approves and publishes them. Exam Portal marks fill the Exams column by themselves. A student sees each course as soon as it is published.</p>' +
        '<div class="panel cr-tools">' + (A ? A.bar() : '') + '<div class="cr-filters"><label>Course<select class="in" id="crCourse">' + options((D.courses || []).map(function (c) { return [c.code, courseName(c.code)]; }), F.course, 'All courses') + '</select></label>' +
        '<label>Start date (intake)<select class="in" id="crIntake">' + options((D.intakes || []).map(function (i) { return [i.id, i.label]; }), F.intake, 'All intakes') + '</select></label></div><div id="crActions"></div></div><div id="crRoot" aria-live="polite"><p class="sub">Loading…</p></div>';
    }
    function wire(M) {
      var root = M.querySelector('#crRoot'), acts = M.querySelector('#crActions'), data = { rows: [], can: {} }, call = 0;
      async function load() {
        var mine = ++call, r = (await Promise.all([sb.rpc('results_overview', { p_intake: F.intake || null, p_course: F.course || null }), G.load(sb)]))[0];
        if (mine !== call || !root.isConnected) return;
        if (r.error) { acts.innerHTML = ''; root.innerHTML = '<div class="warnbox">' + esc(r.error.message) + '</div>'; return; }
        data = r.data || data; draw();
      }
      function draw() {
        var can = data.can || {}, rows = data.rows || [], n = { none: 0, part: 0, draft: 0, back: 0, approved: 0, published: 0, review: 0 };
        rows.forEach(function (r) { n[stateOf(r)]++; });
        acts.innerHTML = can.upload ? '<div class="row"><button type="button" class="btn g" id="crTemplate"' + (rows.some(function (r) { return !r.published_at; }) ? '' : ' disabled') + '>Download template</button><button type="button" class="btn" id="crUpload">Upload results</button><input type="file" id="crFile" accept=".xlsx,.csv" hidden></div><p class="sub cr-help">The template already lists the students who still need marks. Attendance is out of ' + G.of().attendance + ', CA out of ' + G.of().ca + ' and Exams out of ' + G.of().exams + '. Leave a mark empty if you do not have it yet.</p>' : '<p class="sub cr-help">You can look at results. Entering marks is not part of your role.</p>';
        if (can.upload && !can.publish) acts.insertAdjacentHTML('beforeend', '<p class="sub cr-help">Only the Academic Coordinator or an Exam Officer can approve and publish results.</p>');
        if (acts.querySelector('.cr-help')) acts.insertAdjacentHTML('beforeend', '<p class="sub cr-help"><b>Grades:</b> ' + esc(G.key()) + '.' + (ctx.me && ctx.me.role === 'administrator' ? ' Change them in Settings, under Grading &amp; scores.' : '') + '</p>');
        root.innerHTML = !rows.length && !(data.later || []).length ? '<div class="notice i">No admitted students here yet. Choose another course or intake.</div>' :
          '<div class="cr-counts" role="group" aria-label="Filter by status">' + [['', 'All', rows.length], ['none', 'No marks', n.none]].concat(n.part ? [['part', 'Incomplete', n.part]] : [], [['draft', 'To approve', n.draft]], n.back ? [['back', 'Sent back', n.back]] : [], [['approved', 'Approved', n.approved], ['published', 'Published', n.published]]).concat(n.review ? [['review', 'Needs checking', n.review]] : [], (data.later || []).length ? [['later', 'Taken later', data.later.length]] : []).map(function (c) { return '<button type="button" class="btn s ' + (F.state === c[0] ? '' : 'g') + '" data-cr-state="' + c[0] + '" aria-pressed="' + (F.state === c[0]) + '">' + c[1] + ' (' + c[2] + ')</button>'; }).join('') + '</div>' +
          '<div class="row cr-bar"><input class="in" id="crFind" type="search" placeholder="Name or student ID" aria-label="Find a student" value="' + esc(F.q) + '">' + (can.publish && n.draft ? '<button type="button" class="btn' + (n.approved ? ' g' : '') + '" id="crApprove"></button>' : '') + (can.publish && n.approved ? '<button type="button" class="btn" id="crPublish"></button>' : '') + '</div><div id="crList"></div>';
        list();
        root.querySelectorAll('[data-cr-state]').forEach(function (b) { b.onclick = function () { F.state = b.dataset.crState; draw(); var x = root.querySelector('[data-cr-state="' + F.state + '"]'); if (x) x.focus(); }; });
        var find = root.querySelector('#crFind'); if (find) find.oninput = function () { F.q = find.value; list(); };
        var pub = root.querySelector('#crPublish'); if (pub) pub.onclick = function () { publish(shown().filter(function (r) { return stateOf(r) === 'approved'; }), pub); };
        var ok = root.querySelector('#crApprove'); if (ok) ok.onclick = function () { approve(shown().filter(function (r) { return stateOf(r) === 'draft'; }), ok); };
        var t = acts.querySelector('#crTemplate'); if (t) t.onclick = function () {
          var open = rows.filter(function (r) { return !r.published_at; });
          if (open.length > 1000) return toast('Choose a course or an intake first. One template holds up to 1,000 results.', 1);
          window.AHResultsSheet.download('Results-' + (F.course || 'all-courses') + '-' + new Date().toISOString().slice(0, 10) + '.xlsx', open.map(function (r) { return { student_id: r.student_id, name: r.name, course_code: r.course_code, attendance: r.grading_model === 'attendance_ca_exams_40_30_30' ? r.attendance : '', ca: r.grading_model === 'attendance_ca_exams_40_30_30' ? r.ca : '', exams: r.grading_model === 'attendance_ca_exams_40_30_30' ? r.exams : '' }; }));
          toast('Template downloaded with ' + plural(open.length, 'row') + '.');
        };
        var up = acts.querySelector('#crUpload'), file = acts.querySelector('#crFile'); if (up) { up.onclick = function () { file.click(); }; file.onchange = function () { var f = file.files[0]; file.value = ''; if (f) check(f, up); }; }
      }
      function shown() { var q = F.q.trim().toLowerCase(); return (data.rows || []).filter(function (r) { return (!F.state || stateOf(r) === F.state) && (!q || (r.name + ' ' + r.student_id).toLowerCase().indexOf(q) >= 0); }); }
      // Package courses kept for a later intake: not marked now, but easy to find and bring forward.
      function planned(box) {
        var q = F.q.trim().toLowerCase(), rows = (data.later || []).filter(function (r) { return !q || (r.name + ' ' + r.student_id).toLowerCase().indexOf(q) >= 0; }), td = function (l, v) { return '<td data-l="' + l + '">' + v + '</td>'; };
        box.innerHTML = '<p class="sub">These courses belong to a Full Package and are taken in a later intake. They are not in the marking list, the template or the averages.</p><div class="tw cr-later"><table class="rt"><thead><tr>' + ['Student', 'Course', 'When', 'Action'].map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' + (rows.map(function (r, i) {
          return '<tr>' + td('Student', '<span><b>' + esc(r.name) + '</b><br><small class="nw">' + esc(r.student_id) + '</small></span>') + td('Course', esc(courseName(r.course_code))) + td('When', esc(r.waits_for ? 'After ' + courseName(r.waits_for) + ' is passed' : r.planned || 'Next intake')) + td('Action', '<button type="button" class="btn s g" data-cr-plan="' + i + '" aria-label="Package plan of ' + esc(r.name) + '">Package plan</button>') + '</tr>';
        }).join('') || '<tr><td colspan="4">No student matches.</td></tr>') + '</tbody></table></div>';
        box.querySelectorAll('[data-cr-plan]').forEach(function (b) { b.onclick = function () { plan(rows[Number(b.dataset.crPlan)]); }; });
      }
      function plan(r) { window.AHLater('package').then(function () { window.AHPackage.open({ sb: sb, toast: toast, modal: ctx.modal, application_id: r.application_id, name: r.name, student_id: r.student_id, course: r.course_code, done: load }); }).catch(function () { toast('The package plan could not load. Check your connection and try again.', 1); }); }
      function list() {
        var box = root.querySelector('#crList'), rows = shown(), can = data.can || {}, max = 200, pub = root.querySelector('#crPublish'), ok = root.querySelector('#crApprove'), count = function (s) { return rows.filter(function (r) { return stateOf(r) === s; }).length; }, drafts = count('draft'), ready = count('approved');
        if (ok) { ok.textContent = drafts ? 'Approve ' + plural(drafts, 'result') : 'Nothing to approve here'; ok.disabled = !drafts; }
        if (pub) { pub.textContent = ready ? 'Publish ' + plural(ready, 'result') : 'Nothing to publish here'; pub.disabled = !ready; }
        if (F.state === 'later') return planned(box);
        var td = function (l, v) { return '<td data-l="' + l + '">' + v + '</td>'; };
        box.innerHTML = '<div class="tw"><table class="rt"><thead><tr>' + ['Student', 'Course', 'Attendance', 'CA', 'Exams', 'Total', 'Status', 'Action'].map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' + (rows.length ? rows.slice(0, max).map(function (r, i) {
          var s = stateOf(r), has = s !== 'none' && s !== 'review', open = s !== 'published' && !r.locked_at, b = function (k, id, cls, text, what) { return '<button type="button" class="btn s' + cls + '" data-cr-' + k + '="' + esc(id) + '" aria-label="' + text + ': ' + what + ' of ' + esc(r.name) + ' for ' + esc(r.course_code) + '">' + text + '</button>'; };
          var act = (can.publish && s === 'draft' ? b('ok', r.result_id, '', 'Approve', 'result') : '') + (can.publish && s === 'approved' ? b('pub', r.result_id, '', 'Publish', 'result') : '') + (can.upload && open ? b('marks', i, ' g', s === 'none' ? 'Enter marks' : 'Edit marks', 'marks') : '') + (can.upload && open && r.result_id ? b('fix', i, ' g', 'Clear or move', 'marks') : '') + (can.publish && (s === 'draft' || s === 'approved') ? b('back', r.result_id, ' g', 'Send back', 'result') : '') + (s === 'published' && can.reopen ? b('open', r.result_id, ' g', 'Reopen', 'result') : '');
          return '<tr>' + td('Student', '<span><b>' + esc(r.name) + '</b><br><small><span class="nw">' + esc(r.student_id) + '</span> · ' + esc(r.intake_label || '') + (r.package ? '<br><button type="button" class="card-link pk-link" data-cr-pack="' + i + '" aria-label="Full Package plan of ' + esc(r.name) + '">Full Package plan</button>' : '') + (s === 'part' ? '<br>Needs ' + esc(missing(r)) : '') + (r.approved_at && r.approved_by_name ? '<br>Approved by ' + esc(r.approved_by_name) : '') + '</small>' + (r.staff_note ? '<small class="cr-note' + (s === 'back' ? ' cr-why' : '') + '"><b>' + (s === 'back' ? 'Correct this:' : 'Note:') + '</b> ' + esc(r.staff_note) + '</small>' : '') + '</span>') + td('Course', esc(courseName(r.course_code))) + td('Attendance', has ? out(r, 'attendance') : '-') + td('CA', has ? out(r, 'ca') : '-') + td('Exams', has ? '<span>' + out(r, 'exams') + (r.exams != null && r.exams_source === 'exam_portal' ? '<br><small>Exam Portal</small>' : '') + '</span>' : '-') + td('Total', has && r.total != null ? '<span><b>' + r.total + '</b> ' + esc(r.band) + '</span>' : '-') + td('Status', pill(STATE[s])) + (act ? '<td><div class="cr-acts">' + act + '</div></td>' : '<td class="cr-none"></td>') + '</tr>';
        }).join('') : '<tr><td colspan="8">No student matches.</td></tr>') + '</tbody></table></div>' + (rows.length > max ? '<p class="sub">Showing the first ' + max + ' of ' + rows.length.toLocaleString() + '. Choose a course or search to see the others.</p>' : '');
        box.querySelectorAll('[data-cr-pub]').forEach(function (b) { b.onclick = function () { publish(rows.filter(function (r) { return r.result_id === b.dataset.crPub; }), b); }; });
        box.querySelectorAll('[data-cr-ok]').forEach(function (b) { b.onclick = function () { approve(rows.filter(function (r) { return r.result_id === b.dataset.crOk; }), b); }; });
        box.querySelectorAll('[data-cr-back]').forEach(function (b) { b.onclick = function () { sendBack(rows.find(function (r) { return r.result_id === b.dataset.crBack; })); }; });
        box.querySelectorAll('[data-cr-marks]').forEach(function (b) { b.onclick = function () { var r = rows[Number(b.dataset.crMarks)]; if (A) A.marks(r, courseName(r.course_code), load); }; });
        box.querySelectorAll('[data-cr-pack]').forEach(function (b) { b.onclick = function () { plan(rows[Number(b.dataset.crPack)]); }; });
        box.querySelectorAll('[data-cr-fix]').forEach(function (b) { b.onclick = function () { var r = rows[Number(b.dataset.crFix)]; window.AHResultsSheet.putRight({ sb: sb, esc: esc, toast: toast, modal: ctx.modal, done: load }, { application_id: r.application_id, course_code: r.course_code, name: r.name, course: courseName(r.course_code), attendance: r.attendance, ca: r.ca, exams: r.exams, exams_source: r.exams_source, approved: !!r.approved_at }); }; });
        box.querySelectorAll('[data-cr-open]').forEach(function (b) { b.onclick = function () { reopen(rows.find(function (r) { return r.result_id === b.dataset.crOpen; })); }; });
      }
      async function approve(rows, btn) {
        if (!rows.length || !confirm('Approve ' + plural(rows.length, 'result') + (rows.length === 1 ? ' for ' + rows[0].name : '') + '?\n\nYou confirm the marks are correct. Students do not see them until you publish. If a mark changes, it must be approved again.')) return;
        btn.disabled = true; var r = await sb.rpc('results_approve', { p_results: rows.map(function (x) { return x.result_id; }) });
        if (r.error) { btn.disabled = false; return toast(r.error.message, 1); }
        toast(plural(Number(r.data || 0), 'result') + ' approved. Publish when you are ready.'); if (F.state === 'draft') F.state = ''; load();
      }
      function sendBack(row) { ask(row, 'Send this result back?', 'The tutor sees your note beside the marks. It comes back for approval when a mark is corrected.', 'What needs correcting?', 'Send back', 'results_send_back', 'Sent back for correction.'); }
      async function publish(rows, btn) {
        if (!rows.length || !confirm('Publish ' + plural(rows.length, 'result') + (rows.length === 1 ? ' for ' + rows[0].name : '') + '?\n\nThe student is notified, and sees the marks at once. A published mark can only be changed after it is reopened.')) return;
        btn.disabled = true;
        var r = await sb.rpc('results_publish', { p_results: rows.map(function (x) { return x.result_id; }) });
        if (r.error) { btn.disabled = false; return toast(r.error.message, 1); }
        toast(plural(Number(r.data || 0), 'result') + ' published.'); load();
      }
      function reopen(row) { ask(row, 'Reopen this result?', 'The student stops seeing it, and any transcript or result statement made from it is withdrawn, until it is approved and published again.', 'Why does it need correcting?', 'Reopen', 'reopen_result_for_correction', 'Reopened. It needs approval again.'); }
      function ask(row, title, what, label, doIt, rpc, said) {
        var m = ctx.modal('<h3>' + title + '</h3><p class="sub">' + esc(row.name) + ' · ' + esc(courseName(row.course_code)) + '. ' + what + '</p><label for="crWhy">' + label + '</label><textarea class="in" id="crWhy" rows="3" maxlength="500"></textarea><p class="cr-err" role="alert"></p><div class="row"><button type="button" class="btn" id="crDo">' + doIt + '</button><button type="button" class="btn g" id="crNo">Cancel</button></div>');
        m.querySelector('#crNo').onclick = function () { m.remove(); }; m.querySelector('#crWhy').focus();
        m.querySelector('#crDo').onclick = async function (e) {
          var why = m.querySelector('#crWhy').value.trim(), err = m.querySelector('.cr-err'), b = e.currentTarget;
          if (why.length < 10) { err.textContent = 'Write at least 10 characters.'; return; }
          b.disabled = true; var r = await sb.rpc(rpc, { p_result: row.result_id, p_reason: why });
          if (r.error) { b.disabled = false; err.textContent = r.error.message; return; }
          m.remove(); toast(said); load();
        };
      }
      async function check(file, btn) {
        btn.disabled = true; btn.textContent = 'Checking…'; var got, r;
        try { got = await window.AHResultsSheet.read(file); r = await sb.rpc('results_import', { p_rows: got.rows, p_save: false }); if (r.error) throw r.error; } catch (e) { toast(e.message || 'This file could not be checked.', 1); return; } finally { btn.disabled = false; btn.textContent = 'Upload results'; }
        preview(file.name, got, r.data);
      }
      function preview(name, got, res) {
        var c = res.counts, good = c['new'] + c.change, doubt = res.rows.filter(function (x) { return x.check; }), tidy = res.rows.filter(function (x) { return x.tidied; }).length, stateOfRow = function (x) { return x.check ? 'check' : x.state; }, order = { error: 0, check: 1, change: 2, 'new': 3, same: 4 }, by = {}, marksOf = function (x, t) { return (x.marks || [t.attendance || null, t.ca || null, t.exams || null]).map(function (v) { return esc(show(v)); }).join(' + '); }; got.rows.forEach(function (x) { by[x.row] = x; });
        var rows = res.rows.slice().sort(function (a, b) { return order[stateOfRow(a)] - order[stateOfRow(b)] || a.row - b.row; });
        var m = ctx.modal('<h3>Check before saving</h3><p class="sub">' + esc(name) + '. Nothing is saved yet.</p><p class="cr-sum">' + [[c['new'], 'new', 'ok'], [c.change, 'changed', 'wait'], [c.same, 'with no change', 'none'], [doubt.length, 'to confirm', 'wait'], [c.error, 'to fix', 'bad']].filter(function (x) { return x[0]; }).map(function (x) { return '<span class="pill ' + x[2] + '">' + x[0] + ' ' + x[1] + '</span>'; }).join(' ') + '</p>' +
          (got.skipped ? '<p class="sub">' + plural(got.skipped, 'row') + ' without marks left out.</p>' : '') + (tidy ? '<p class="sub">Marks were tidied on ' + plural(tidy, 'row') + '. Each change is shown below.</p>' : '') + (c.error && good ? '<div class="warnbox">Rows to fix are not saved. Correct them in the file and upload it again; rows already saved stay the same.</div>' : '') +
          (doubt.length ? '<div class="warnbox"><b>Some marks may be for the wrong student.</b> Tick a row only after checking it. Rows you leave unticked are not saved.</div>' : '') +
          '<ul class="cr-rows" tabindex="0" aria-label="Rows in the file">' + rows.slice(0, Math.max(300, c.error + doubt.length)).map(function (x) { var t = by[x.row] || {}, o = x.before; return '<li><div><b>' + esc(x.name || x.student_id || 'Row ' + x.row) + '</b><small>Row ' + x.row + ' · ' + esc(x.student_id) + ' · ' + esc(x.course_code) + '</small>' + (x.message ? '<p class="cr-why">' + esc(x.message) + '</p>' : '<p>' + marksOf(x, t) + (x.missing ? ' <span class="cr-old">still needs ' + esc(x.missing) + '</span>' : ' = <b>' + x.total + '</b>') + (x.state === 'change' && o ? ' <span class="cr-old">was ' + show(o.attendance) + ' + ' + show(o.ca) + ' + ' + show(o.exams) + '</span>' : '') + '</p>') + (x.tidied ? '<p class="cr-tidy">Tidied: ' + x.tidied.map(esc).join('; ') + '</p>' : '') + (x.check ? '<p class="cr-why">' + esc(x.check) + '</p><label class="cr-tick"><input type="checkbox" data-cr-ok="' + x.row + '"> <span>I checked. These marks are for ' + esc(x.name) + '.</span></label>' : '') + '</div>' + pill(OUTCOME[stateOfRow(x)]) + '</li>'; }).join('') + '</ul>' + (rows.length > Math.max(300, c.error + doubt.length) ? '<p class="sub">Showing the first ' + Math.max(300, c.error + doubt.length) + ' of ' + rows.length + ' rows.</p>' : '') +
          '<div class="row">' + (good ? '<button type="button" class="btn" id="crSave">Save ' + plural(good, 'result') + '</button>' : '') + '<button type="button" class="btn g" id="crClose">' + (good ? 'Cancel' : 'Close') + '</button></div>');
        m.querySelector('.mbox').classList.add('cr-box'); m.querySelector('#crClose').onclick = function () { m.remove(); };
        var ticks = [].slice.call(m.querySelectorAll('[data-cr-ok]')), save = m.querySelector('#crSave');
        var label = function () { var n = good - ticks.filter(function (t) { return !t.checked; }).length; save.textContent = n ? 'Save ' + plural(n, 'result') : 'Nothing to save yet'; save.disabled = !n; };
        if (save) { ticks.forEach(function (t) { t.onchange = label; }); label(); }
        if (save) save.onclick = async function () {
          ticks.forEach(function (t) { by[t.dataset.crOk].confirmed = t.checked; t.disabled = true; });
          save.disabled = true; save.textContent = 'Saving…'; var r = await sb.rpc('results_import', { p_rows: got.rows, p_save: true });
          if (r.error) { ticks.forEach(function (t) { t.disabled = false; }); save.disabled = false; save.textContent = 'Try again'; return toast(r.error.message, 1); }
          m.remove(); var n = r.data.counts; toast(plural(n['new'] + n.change, 'result') + ' saved. They now wait for approval.' + (n.error ? ' ' + n.error + ' not saved.' : '')); F.state = ''; load();
        };
      }
      M.querySelector('#crCourse').onchange = function (e) { F.course = e.target.value; load(); };
      M.querySelector('#crIntake').onchange = function (e) { F.intake = e.target.value; load(); };
      if (A) A.wire(M, function () { return F.course; });
      load();
    }
    return { view: view, wire: wire };
  }
  window.AHAdminResults = { make: make };
})();
