/* Admin dashboard: adding assessments (V20.22). Used by the Course results page.
   bar()        buttons to add a register, course notes, an exam or an assignment, for those who may
   marks(row)   every mark of one student, with a note for staff (results_save, migration 110)
   assignment() an assignment for a course, set for one of its tutors, who then marks it */
(function () {
  'use strict';
  function make(ctx) {
    var G = window.AHGrading, sb = ctx.sb, D = ctx.D, esc = ctx.esc, toast = ctx.toast, STD = 'attendance_ca_exams_40_30_30';
    var staff = function () { return ['administrator', 'academic'].indexOf((ctx.me || {}).role) >= 0; };
    var tutorsOf = function (code) { var ids = (D.lc || []).filter(function (x) { return x.course_code === code; }).map(function (x) { return x.lecturer_id; }); return (D.lects || []).filter(function (l) { return l.is_active && ids.indexOf(l.id) >= 0; }); };
    function bar() {
      var go = [['attendance', 'Take a register'], ['materials', 'Add course notes'], ['examPortal', 'Create an exam']].filter(function (x) { return staff() && ctx.mayOpen(x[0]); });
      if (!go.length) return '';
      return '<div class="as-bar" role="group" aria-label="Add an assessment"><b>Add</b>' + go.map(function (x) { return '<button type="button" class="btn s g" data-as-go="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '<button type="button" class="btn s g" data-as-work>Set an assignment</button></div>';
    }
    function wire(M, course) {
      M.querySelectorAll('[data-as-go]').forEach(function (b) { b.onclick = function () { ctx.open(b.dataset.asGo); }; });
      var w = M.querySelector('[data-as-work]'); if (w) w.onclick = function () { assignment(course()); };
    }
    async function marks(row, courseName, done) {
      var std = row.grading_model === STD, g = G.row(row, row.rules), keys = G.parts(g), exam = keys.filter(function (k) { return k.key === 'exams'; })[0].label;
      var m = ctx.modal('<h3>Marks for ' + esc(row.name) + '</h3><p class="sub">' + esc(row.student_id) + ' · ' + esc(courseName) + '. Leave a mark empty until you have it.' + (row.approved_at ? ' <b>Changing a mark withdraws the approval.</b>' : '') + '</p><div class="as-marks">' +
        keys.map(function (k) { var v = std && G.mark(row, k.key) != null ? G.mark(row, k.key) : ''; return '<label>' + esc(k.label) + ' <small>out of ' + k.max + '</small><input class="in" type="number" inputmode="numeric" min="0" max="' + k.max + '" step="1" data-as="' + esc(k.key) + '" value="' + v + '"></label>'; }).join('') + '</div><p class="as-total" role="status"></p><div data-as-hint></div>' + (row.package ? '<details class="as-pack"><summary>Full Package: which courses are taken now or later</summary><div data-as-pack></div></details>' : '') +
        (std && row.exams != null && row.exams_source === 'exam_portal' ? '<p class="sub">The ' + esc(exam) + ' mark came from the Exam Portal.</p>' : '') +
        '<label for="asNote">Note for staff (optional)</label><textarea class="in" id="asNote" rows="2" maxlength="500" placeholder="For example: CA script re-marked">' + esc(row.staff_note || '') + '</textarea><p class="sub">Students never see this note.</p><p class="cr-err" role="alert"></p><div class="row"><button type="button" class="btn" id="asSave">Save marks</button>' + (row.result_id ? '<button type="button" class="btn g" id="asFix">Clear or move marks</button>' : '') + '<button type="button" class="btn g" id="asNo">Cancel</button></div>');
      m.querySelector('.mbox').classList.add('cr-box');
      var at = function (k) { return m.querySelector('[data-as="' + k + '"]'); }, err = m.querySelector('.cr-err');
      function total() { var v = keys.map(function (k) { return at(k.key).value.trim(); }), t = v.reduce(function (n, x) { return n + Number(x || 0); }, 0), full = v.every(function (x) { return x !== ''; }); m.querySelector('.as-total').innerHTML = full ? 'Total <b>' + t + '</b> · ' + esc(G.band(t, g) || '') : 'The total shows when every mark is in.'; }
      keys.forEach(function (k) { at(k.key).oninput = total; }); total(); at(keys[0].key).focus();
      var pack = m.querySelector('.as-pack'), moved = false;
      if (pack) pack.ontoggle = function () {
        if (!pack.open || pack.dataset.on) return; pack.dataset.on = 1; var room = pack.querySelector('[data-as-pack]');
        window.AHLater('package').then(function () { window.AHPackage.staff(room, { sb: sb, toast: toast, application_id: row.application_id, course: row.course_code, changed: function (code, when) { moved = true; if (code === row.course_code && when !== 'now') { m.remove(); done(); } } }); }).catch(function () { room.innerHTML = '<div class="notice e">The package plan could not load. Close this and try again.</div>'; delete pack.dataset.on; });
      };
      m.querySelector('#asNo').onclick = function () { m.remove(); if (moved) done(); };
      if (m.querySelector('#asFix')) m.querySelector('#asFix').onclick = function () { m.remove(); window.AHResultsSheet.putRight({ sb: sb, esc: esc, toast: toast, modal: ctx.modal, done: done }, { application_id: row.application_id, course_code: row.course_code, name: row.name, course: courseName, attendance: row.attendance, ca: row.ca, exams: row.exams, extra: row.extra, rules: g.id, exams_source: row.exams_source, approved: !!row.approved_at }); };
      m.querySelector('#asSave').onclick = async function (e) {
        var b = e.currentTarget, bad = keys.find(function (k) { var i = at(k.key), v = i.value.trim(); return i.validity.badInput || (v !== '' && !(/^\d+$/.test(v) && Number(v) <= k.max)); }), val = function (k) { var v = at(k).value.trim(); return v === '' ? null : Number(v); };
        if (bad) { err.textContent = bad.label + ' must be a whole number from 0 to ' + bad.max + '.'; at(bad.key).focus(); return; }
        if (keys.every(function (k) { return val(k.key) == null; })) { err.textContent = 'Enter at least one mark.'; return; }
        err.textContent = ''; b.disabled = true;
        var r = await sb.rpc('results_save', Object.assign({ p_application: row.application_id, p_course: row.course_code, p_note: m.querySelector('#asNote').value.trim() || null, p_rules: g.id == null ? null : g.id }, G.args(g, val)));
        if (r.error) { b.disabled = false; err.textContent = r.error.message; return; }
        m.remove(); toast('Marks saved for ' + row.name + '.'); done();
      };
      // The register's percentage, turned into this course's Attendance limit. Only offered; nobody's mark is filled in unasked.
      var reg = keys.filter(function (k) { return k.key === 'attendance'; })[0]; if (!staff() || !reg) return;
      var rep = await sb.rpc('attendance_report', { p_course: row.course_code, p_intake: null }), s = !rep.error && ((rep.data || {}).students || []).find(function (x) { return x.application_id === row.application_id; });
      if (!m.isConnected || !s || s.percent == null) return;
      var fit = Math.round(Number(s.percent) * reg.max / 100), hint = m.querySelector('[data-as-hint]');
      hint.innerHTML = '<p class="as-hint">The registers show ' + Number(s.percent) + '% attendance. <button type="button" class="btn s g">Use ' + fit + ' of ' + reg.max + '</button></p>';
      hint.querySelector('button').onclick = function () { at('attendance').value = fit; total(); };
    }
    function assignment(course) {
      var list = (D.courses || []).filter(function (c) { return tutorsOf(c.code).length; });
      if (!list.length) return toast('Assign a tutor to a course first, under Teaching, Tutors.', 1);
      var opt = function (v, t, on) { return '<option value="' + esc(v) + '"' + (on ? ' selected' : '') + '>' + esc(t) + '</option>'; };
      var m = ctx.modal('<h3>Set an assignment</h3><p class="sub">Students of the course see it in their portal. The tutor you choose marks it.</p><div class="cr-filters"><label>Course<select class="in" id="awC">' + list.map(function (c) { return opt(c.code, c.name + (c.category ? ' (' + c.category + ')' : ''), c.code === course); }).join('') + '</select></label><label>Tutor<select class="in" id="awL"></select></label>' +
        '<label>Start date (intake)<select class="in" id="awI">' + opt('', 'All intakes') + (D.intakes || []).map(function (i) { return opt(i.id, i.label); }).join('') + '</select></label><label>Due date and time<input class="in" type="datetime-local" id="awD"></label></div>' +
        '<label for="awT">Title</label><input class="in" id="awT" maxlength="160"><label for="awX">Instructions</label><textarea class="in" id="awX" rows="5" maxlength="6000"></textarea>' +
        '<div class="cr-filters"><label>How students answer<select class="in" id="awS">' + opt('Online', 'Online, in the portal') + opt('Paper', 'On paper') + '</select></label><label class="cr-tick"><input type="checkbox" id="awF"> <span>A file must be attached</span></label><label class="cr-tick"><input type="checkbox" id="awLate"> <span>Accept late work (it is marked Late)</span></label></div><p class="cr-err" role="alert"></p><div class="row"><button type="button" class="btn" id="awSave">Set assignment</button><button type="button" class="btn g" id="awNo">Cancel</button></div>');
      m.querySelector('.mbox').classList.add('cr-box');
      var q = function (id) { return m.querySelector('#' + id); }, tutors = function () { q('awL').innerHTML = tutorsOf(q('awC').value).map(function (l) { return opt(l.id, l.full_name); }).join(''); };
      tutors(); q('awC').onchange = tutors; q('awNo').onclick = function () { m.remove(); };
      q('awS').onchange = function () { q('awF').disabled = q('awS').value === 'Paper'; if (q('awF').disabled) q('awF').checked = false; };
      q('awSave').onclick = async function (e) {
        var b = e.currentTarget, t = q('awT').value.trim(), x = q('awX').value.trim(), due = q('awD').value, err = m.querySelector('.cr-err');
        if (t.length < 3) { err.textContent = 'Give the assignment a title.'; q('awT').focus(); return; }
        if (!x) { err.textContent = 'Say what students should do.'; q('awX').focus(); return; }
        if (due && new Date(due) <= new Date()) { err.textContent = 'The due date is in the past.'; q('awD').focus(); return; }
        err.textContent = ''; b.disabled = true;
        var r = await sb.from('assignments').insert({ lecturer_id: q('awL').value, course_code: q('awC').value, intake_id: q('awI').value || null, title: t, description: x, due_at: due ? new Date(due).toISOString() : null, submission_type: q('awS').value, file_required: q('awF').checked, allow_late: q('awLate').checked });
        if (r.error) { b.disabled = false; err.textContent = r.error.message; return; }
        m.remove(); toast('Assignment set. The tutor and students can see it now.');
      };
    }
    return { bar: bar, wire: wire, marks: marks };
  }
  window.AHAdminAssessments = { make: make };
})();
