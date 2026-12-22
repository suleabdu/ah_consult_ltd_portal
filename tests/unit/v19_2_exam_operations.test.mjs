// V19.2 addendum: dashboard loading card, candidates linked to students (email + ID),
// exam intakes, retakes, calmer supervision, marking review and bulk exam setup.
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const read = (p) => readFileSync(p, 'utf8');

// ---------- dashboard loading card ----------
for (const page of ['admin-dashboard', 'tutor', 'portal', 'hr-dashboard']) {
  const html = read(`frontend/${page}.html`);
  assert.match(html, /<body[^>]*><div id="ahLoader" class="ah-loader" role="status"/, `${page}: loader is the first thing in the body`);
  assert.match(html, /Arranging your dashboard items/, `${page}: loader explains what is happening`);
  assert.match(html, /css\/dashboard-loader\.css\?v=\d/, `${page}: loader styles`);
  assert.ok(html.indexOf('js/dashboard-loader.js') < html.indexOf('</body>'), `${page}: loader script`);
}
const loader = read('frontend/js/dashboard-loader.js');
{
  const dom = new JSDOM('<html><body><div id="ahLoader"><div class="ah-loader-card"><p data-loader-step></p><ol><li data-loader-stage></li><li data-loader-stage></li><li data-loader-stage></li></ol></div></div><div id="root"><div class="gate">Loading your portal…</div></div></body></html>', {runScripts: 'outside-only', url: 'https://example.test/tutor.html'});
  dom.window.eval(loader);
  const L = dom.window.AHLoader;
  assert.ok(dom.window.document.documentElement.classList.contains('ah-loading'), 'page scrolling is locked while loading');
  L.stage(2, 'Arranging your dashboard items…');
  assert.equal(dom.window.document.querySelector('[data-loader-step]').textContent, 'Arranging your dashboard items…');
  assert.equal(dom.window.document.querySelectorAll('.is-done').length, 2, 'earlier stages are ticked');
  // A dashboard drawn into #root removes the card by itself.
  dom.window.document.getElementById('root').innerHTML = '<div class="shell"><main><h1>Dashboard</h1></main></div>';
  await new Promise((r) => setTimeout(r, 900));
  assert.equal(dom.window.document.getElementById('ahLoader'), null, 'loader leaves once the dashboard is drawn');
  assert.ok(!dom.window.document.documentElement.classList.contains('ah-loading'));
}
{
  const dom = new JSDOM('<html><body><div id="ahLoader"><div class="ah-loader-card"><p data-loader-step></p></div></div><div id="root"><div class="gate">Setup problem: js/config.js did not load.</div></div></body></html>', {runScripts: 'outside-only', url: 'https://example.test/portal.html'});
  dom.window.eval(loader);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(dom.window.document.getElementById('ahLoader'), null, 'an error already on screen is never hidden by the loader');
}
assert.match(read('frontend/js/portal-core.js'), /AHLoader\.stage\(2/);
assert.match(read('frontend/js/pages/admin-dashboard.js'), /render\(\);window\.AHLoader\?\.done\(\)/);
assert.match(read('frontend/js/pages/admin-dashboard.js'), /const gate=t=>\{if\(window\.AHLoader\)window\.AHLoader\.fail\(\)/);

// ---------- migrations 081 and 082 ----------
const m81 = read('supabase/migrations/081_exam_candidate_student_link.sql');
const m82 = read('supabase/migrations/082_exam_retakes_warnings_history.sql');
assert.match(m81, /enrolment in \('enrolled','registered','other_course','applicant','external'\)/);
assert.match(m81, /is registered to a different email address/);
assert.match(m81, /Choose the intake this exam belongs to before publishing it/);
assert.match(m81, /grant execute on function public\.portal_exam_register_student\(uuid, uuid, uuid, text, text, text\) to service_role;/);
assert.doesNotMatch(m81, /'approved'.*student_id', v_ref/, 'exam registration never admits a student');
assert.match(m82, /retakes_allowed integer not null default 0 check \(retakes_allowed between 0 and 5\)/);
assert.match(m82, /cron\.schedule\('exam-auto-submit', '\* \* \* \* \*'/);
assert.match(m82, /quiet constant text\[\] := array\['talking','noise','fullscreen_exit'\]/);
assert.match(m82, /interval '10 seconds'/);
assert.match(m82, /integrity_decision in \('cleared','warning','penalty','void'\)/);
assert.match(m82, /function public\.portal_exam_retake_eligible/, 'retakes follow only automatic or voided attempts');
assert.match(m82, /Only an administrator can grant a retake in this case/);
assert.match(m82, /retake_override_reason/);
assert.match(m82, /all_required boolean not null default false/);
assert.match(m82, /retake_mode text not null default 'fresh'/);
assert.match(m82, /raise exception 'ANSWERS_REQUIRED %'/);
assert.match(m82, /missing_doc := e\.document_required and prev\.document_path is null/);

// ---------- staff function: add candidates via email + student ID ----------
const fn = read('supabase/functions/exam-portal/index.ts');
assert.match(fn, /action === "add_candidates"/);
assert.match(fn, /created_from: "exam_portal", must_change_password: true/, 'created students must change their first password');
assert.match(fn, /student_set_temporary_password/, 'created students get the temporary first password 12345678');
{
  // V19.3 (migration 090): every office-created student account gets the same temporary first
  // password, 12345678, set only through student_set_temporary_password (never in the function
  // itself) and replaced by the student at first sign-in (must_change_password).
  assert.equal((fn.match(/[{,] password:/g) || []).length, 0, 'no password is written by the function itself');
  assert.equal((fn.match(/student_set_temporary_password/g) || []).length, 3, 'exam candidates, internal registration and activation use the temporary password');
  assert.match(read('supabase/migrations/090_student_hub_catalogue.sql'), /crypt\('12345678'/);
}
assert.match(fn, /portal_exam_candidate_precheck/);

// ---------- exam manager: intake, retakes, warning mode, review ----------
const xm = read('frontend/js/exam-manager.js');
for (const needle of ['name="all_required"', 'name="retake_mode"', 'name="required"', 'Grant retake (admin)', 'only an administrator can grant a retake', 'name="intake_id"', 'name="retakes_allowed"', 'name="retake_policy"', 'name="warning_action"', 'data-retake=', 'portal_exam_grant_retake', 'portal_exam_integrity_decision', 'data-docview', 'data-docdl', 'Flag history', 'add_candidates', 'data-bulk-setup']) {
  assert.ok(xm.includes(needle), `exam manager has ${needle}`);
}
assert.match(xm, /URL\.createObjectURL/, 'documents are previewed from a local copy');

// ---------- candidate page and proctoring ----------
const ex = read('frontend/js/pages/exams.js');
assert.match(ex, /Retake exam \(attempt/);
assert.match(ex, /function historyHtml/);
assert.match(ex, /e\.code === "ANSWERS_REQUIRED"/);
assert.match(ex, /paper\.document_missing_before/);
assert.match(ex, /Please read before you start/, 'a briefing is shown before anything else');
assert.match(ex, /If you submit it yourself, it is your final attempt/);
assert.match(ex, /Continue to equipment check/, 'supervised exams brief first, then check equipment');
assert.match(ex, /Flagged as a warning/); assert.match(ex, /Warnings can reduce your marks/); assert.match(ex, /<h4>Allowed<\/h4>/);
assert.match(ex, /Submitting it yourself is your final attempt/, 'a clear warning before a candidate submits');
assert.doesNotMatch(ex, /if \(!confirm\(\(missing/);
assert.ok(ex.indexOf('function supervise(x)') > ex.indexOf('function confirmStart(x)'));
assert.match(ex, /r\.counted === false\) return/);
const px = read('frontend/js/exam-proctor.js');
assert.doesNotMatch(px, /report\("talking"\)|report\("noise"\)|report\("fullscreen_exit"\)/, 'noise, talking and full screen are not warnings');
assert.match(px, /report\("looking_down"\)/);
assert.match(px, /t - started < 20000/, 'a settling period before camera checks');

// ---------- bulk exam setup ----------
assert.ok(existsSync('frontend/templates/AHCT_Bulk_Exam_Setup_Template.xlsx'));
{
  const dom = new JSDOM('<body></body>', {runScripts: 'outside-only', url: 'https://example.test/tutor.html'});
  dom.window.eval(xm);
  dom.window.eval(read('frontend/js/exam-bulk.js'));
  const B = dom.window.AHExamBulk;
  const rows = (grid) => B._rowsFrom(grid);
  const sheets = {
    exams: rows([['Exam Key', 'Title', 'Course Code', 'Intake', 'Duration (minutes)', 'Opens', 'Closes', 'Retakes', 'When Limit Passed'],
      ['CAD-1', 'AutoCAD Final', 'CAD101', '', '60', '2099-01-15 09:00', '2099-01-15 17:00', '1', 'flag'],
      ['BAD', 'No', 'XXX', 'Nowhere', '0', 'soon', '', '9', 'explode'],
      ['CAD-1', 'Duplicate key', '', '', '30', '', '', '', '']]),
    questions: rows([['Exam Key', 'Question', 'Type', 'Options', 'Correct', 'Marks'],
      ['CAD-1', 'Pick B', 'single', 'A|B', '2', '2'], ['CAD-1', 'Broken', 'single', 'A', '', '1'], ['MISSING', 'Lost', 'essay', '', '', '5']]),
    candidates: rows([['Exam Key', 'Full Name', 'Email', 'Student ID'],
      ['CAD-1', 'Ada Obi', 'ADA@example.com', 'AHS-1'], ['CAD-1', 'Ada Again', 'ada@example.com', 'AHS-2'], ['CAD-1', 'x', 'bad', '']]),
  };
  const res = B._check({courses: [{code: 'CAD101', name: 'AutoCAD'}], intakes: [{id: 'i1', label: 'Jan 2099'}], curIntake: 'i1'}, sheets);
  const [good, bad, dup] = res.plan;
  assert.equal(good.ok, true, JSON.stringify(good.problems));
  assert.equal(good.row.intake_id, 'i1', 'empty intake = current intake');
  assert.equal(good.row.retakes_allowed, 1);
  assert.equal(good.row.warning_action, 'flag');
  assert.equal(good.questions.length, 1); assert.equal(good.qProblems.length, 1);
  assert.equal(good.candidates.length, 1, 'duplicate and incomplete candidates are skipped');
  assert.equal(good.candidates[0].email, 'ada@example.com');
  assert.equal(good.complete, false, 'skipped rows keep the exam as a draft');
  assert.equal(bad.ok, false);
  for (const re of [/Title/, /Course code XXX/, /Intake/, /Duration/, /Opens/, /Retakes/, /When Limit Passed/]) assert.ok(bad.problems.some((p) => re.test(p)), `bad exam reports ${re}`);
  assert.ok(dup.problems.some((p) => /used twice/.test(p)));
  assert.equal(res.orphans.length, 1, 'rows for an unknown exam key are reported');
  const d = B._when('2099-01-15 09:30');
  assert.equal(d.getHours(), 9); assert.equal(d.getMinutes(), 30);
  assert.equal(B._when('31/12/2099 23:00').getMonth(), 11);
  assert.equal(B._when('not a date'), undefined);
}
console.log('v19.2 exam operations: all checks passed');

// ---- background refresh, loader on every page, admin time and retake controls ----
{
  const fsm = await import('node:fs');
  const read = f => fsm.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
  const refresh = read('frontend/js/ah-refresh.js');
  for (const needle of ['document.hidden', 'data-ah-edited', 'function preserve', 'visibilitychange', 'fingerprint']) assert.ok(refresh.includes(needle), 'ah-refresh: ' + needle);
  const core = read('frontend/js/portal-core.js');
  assert.match(core, /function autoRefresh\(o\)/); assert.match(core, /quiet: quiet/);
  for (const [f, name] of [['frontend/js/pages/tutor.js', "'tutor'"], ['frontend/js/pages/portal.js', "'student'"], ['frontend/js/pages/hr-dashboard.js', "'hr'"]]) assert.ok(read(f).includes('PC.autoRefresh') && read(f).includes(name), f + ' refreshes quietly');
  const admin = read('frontend/js/pages/admin-dashboard.js');
  assert.match(admin, /AHRefresh\.watch\(\{name:'admin'/); assert.match(admin, /isAdmin:me\.role==='administrator'/);
  const exams = read('frontend/js/pages/exams.js');
  assert.match(exams, /schedData \? scheduleHtml\(schedData\)/, 'the schedule is shown from cache when switching tabs');
  assert.match(exams, /Your time has been extended/);
  assert.doesNotMatch(exams, /<p class="sub">Checking which exams are open…<\/p><\/aside><\/section>';\n    loadSchedule\(\);/);
  const xm = read('frontend/js/exam-manager.js');
  for (const needle of ['data-admin-retake', 'Enable retake', 'portal_exam_extend_time', 'Administrator controls', 'data-row-open', 'isAdmin ? "details"']) assert.ok(xm.includes(needle), 'exam manager: ' + needle);
  const m83 = read('supabase/migrations/083_exam_admin_time_extension.sql');
  assert.match(m83, /Only an administrator can extend exam time/); assert.match(m83, /portal_exam_time_extended/);
  const pages = fsm.readdirSync(new URL('../../frontend/', import.meta.url)).filter(f => f.endsWith('.html'));
  // V19.4: public reading pages open straight away. Their full-screen loading card appeared after
  // 0.45 s on slower phones and then faded out, which made the page flash on every visit.
  const reading = new Set(['index.html', 'student-hub.html', 'how-to-apply.html', 'services-architecture.html', 'services-construction.html', 'services-consultancy.html', 'services-interior.html', 'careers.html', 'recruitment.html', 'privacy.html', 'terms.html', '404.html']);
  for (const f of pages) {
    const h = read('frontend/' + f);
    if (reading.has(f)) { assert.ok(!h.includes('id="ahLoader"'), f + ' opens without the loading screen'); continue; }
    assert.ok(h.includes('id="ahLoader"') && h.includes('dashboard-loader.js?v=4') && /dashboard-loader\.css\?v=([5-9]|\d{2,})\b/.test(h), f + ' has the loading screen');
  }
  assert.match(read('frontend/exams.html'), /data-kind="page" data-ready="#exRoot"/);
  for (const f of ['admin-dashboard.html', 'tutor.html', 'portal.html', 'hr-dashboard.html', 'exams.html']) assert.ok(read('frontend/' + f).includes('js/ah-refresh.js'), f + ' loads ah-refresh.js');
  console.log('v19.2 refresh, loader and admin controls: all checks passed');
}

// ---- published exams are administrator-only; sign-in details include exam times ----
{
  const fsm = await import('node:fs');
  const read = f => fsm.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
  const m84 = read('supabase/migrations/084_published_exams_admin_only.sql');
  assert.match(m84, /Only an administrator can change its settings now/);
  assert.match(m84, /create trigger portal_exam_candidates_published/); assert.match(m84, /create trigger portal_exam_questions_published/);
  assert.match(m84, /create trigger portal_exams_published_delete/);
  const xm = read('frontend/js/exam-manager.js');
  assert.match(xm, /function adminOnly\(\) \{ return !isAdmin && current && current.status !== "draft"; \}/);
  assert.match(xm, /t\[0\] !== "details" && t\[0\] !== "candidates"/, 'tutors lose Details and Candidates after publishing');
  assert.match(xm, /contact an administrator/);
  assert.match(xm, /function signInText\(\)/); assert.match(xm, /"\\nStarts: "/); assert.match(xm, /Finishes \(closing time\)/);
  console.log('v19.2 published-exam lock and sign-in times: all checks passed');
}

// ---- one submission record per candidate; retakes stated and kept as history ----
{
  const fsm = await import('node:fs');
  const xm = fsm.readFileSync(new URL('../../frontend/js/exam-manager.js', import.meta.url), 'utf8');
  assert.match(xm, /function records\(\)/); assert.match(xm, /function countedAttempt\(list\)/);
  assert.match(xm, /Retaken ' \+ r\.retakes \+ " time"/, 'the record states how many times it was retaken');
  assert.match(xm, /Attempt history · /); assert.match(xm, /"Retaken \(times\)", "Counted attempt"/, 'CSV is one row per candidate');
  const ex = fsm.readFileSync(new URL('../../frontend/js/pages/exams.js', import.meta.url), 'utf8');
  assert.match(ex, /Retaken ' \+ \(used - 1\)/);
  console.log('v19.2 single submission record with retakes: all checks passed');
}

// ---- fast, offline-safe dashboard tabs (no tab loading card) ----
{
  const fsm = await import('node:fs');
  const read = f => fsm.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
  assert.ok(!/AHTabLoader|ah-tabload/.test(read('frontend/js/dashboard-loader.js') + read('frontend/css/dashboard-loader.css')), 'the tab loading card is removed');
  const oc = read('frontend/js/offline-cache.js');
  assert.match(oc, /if \(method === "GET"\)/); assert.match(oc, /READS\.indexOf\(m\[1\]\) >= 0/, 'only reads and read-only functions use the saved copy');
  assert.ok(!/portal_exam_grade|tutor_save_result|admin_set_/.test(oc.split('var PREFIX')[0]), 'no write function is treated as a read');
  assert.match(oc, /auth\\\/v1\\\/logout/, 'cleared on sign-out'); assert.match(oc, /sessionStorage/);
  for (const f of ['admin-dashboard.html', 'tutor.html', 'portal.html', 'hr-dashboard.html']) {
    const h = read('frontend/' + f); assert.ok(h.indexOf('js/offline-cache.js') > h.indexOf('vendor/supabase.min.js') && h.indexOf('js/offline-cache.js') < h.indexOf('js/config.js'), f + ' loads offline-cache.js before the client');
  }
  assert.match(read('frontend/js/exam-manager.js'), /var MEMO = \{\}/);
  assert.match(oc, /NOTICE_MS = 5000/, 'the notice closes itself after 5 seconds'); assert.match(oc, /ah-offline-close/, 'the notice can be closed');
  assert.match(oc, /if \(episode \|\| notice/, 'shown once per connection problem, not on every tab switch');
  assert.match(read('frontend/css/dashboard-loader.css'), /\.ah-offline-note\{position:fixed;right:16px;bottom:16px/, 'bottom right');
  console.log('v19.2 offline-safe dashboard tabs: all checks passed');
}

// ---- exam portal: one sign-in, 1/3 candidate panel + 2/3 work area, own exams, one at a time ----
{
  const fsm = await import('node:fs');
  const read = f => fsm.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
  const ex = read('frontend/js/pages/exams.js'), css = read('frontend/css/exams.css');
  assert.ok(!/data-mode=/.test(ex), 'no separate "Sit an exam" / "Check results" tabs');
  assert.match(ex, /Sign in to your exam/); assert.match(ex, /function loadBoth\(\)/, 'sign-in loads exams and results together');
  assert.match(ex, /function frame\(view, profHtml, infoHtml, mainHtml\)/); assert.match(ex, /data-logout>Log out<\/button>/);
  assert.match(ex, /group\("Available now"/); assert.match(ex, /group\("Upcoming"/); assert.match(ex, /Finish your current exam first/);
  assert.match(ex, /Retake available\./);
  assert.match(css, /\.ex-frame\{display:grid;grid-template-columns:minmax\(260px,320px\) minmax\(0,1fr\);grid-template-areas:"prof work" "info work"/, 'candidate and instructions on the left, large work box on the right');
  assert.match(css, /body\.ex-page \.site-header \.menu-btn\{display:inline-flex/, 'simple header with a Menu button');
  const m85 = read('supabase/migrations/085_exam_one_at_a_time.sql');
  assert.match(m85, /EXAM_ANOTHER_IN_PROGRESS/); assert.match(read('supabase/functions/exam-portal/index.ts'), /EXAM_ANOTHER_IN_PROGRESS/);
  console.log('v19.2 exam portal layout, single sign-in and one exam at a time: all checks passed');
}

// ---- complete candidate removal, add from registered students, many exams per student (086) ----
{
  const fsm = await import('node:fs');
  const read = f => fsm.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
  const m = read('supabase/migrations/086_exam_candidate_remove_and_search.sql'), mgr = read('frontend/js/exam-manager.js'), ex = read('frontend/js/pages/exams.js');
  assert.match(m, /function public\.portal_exam_remove_candidate\(p_candidate uuid, p_reason text default null\)/);
  assert.match(m, /Only an administrator can remove the candidate/); assert.match(m, /sitting the exam right now/);
  assert.match(m, /'documents', docs/, 'returns uploaded files so they are deleted too');
    assert.ok(!/from\("portal_exam_candidates"\)\.delete\(\)/.test(mgr), 'removal goes through the governed function');
  assert.match(mgr, /sb\.rpc\("portal_exam_remove_candidate"/); assert.match(mgr, /storage\.from\("exam-submissions"\)\.remove\(docs\)/);
  assert.match(mgr, /sb\.rpc\("portal_exam_candidate_search"/); assert.match(mgr, /Find a person in Student Hub records/);
  assert.match(ex, /data-more>Show ' \+ more \+ " more/); assert.match(ex, /id="exFilter"/);
  console.log('v19.2 candidate removal, candidate search and many-exam board: all checks passed');
}

// ---- internal registration, search across records, sign-in menus, open and close (087, 088) ----
{
  const fsm = await import('node:fs');
  const read = f => fsm.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
  const m87 = read('supabase/migrations/087_internal_student_registration.sql'), m88 = read('supabase/migrations/088_exam_open_close_control.sql');
  const mgr = read('frontend/js/exam-manager.js'), fn = read('supabase/functions/exam-portal/index.ts'), adm = read('frontend/js/pages/admin-dashboard.js');
  assert.match(m87, /portal_exam_candidate_search\(p_exam uuid, p_query text default '', p_filter text default 'all', p_limit integer default 30\)/);
  assert.match(m87, /'not_registered'/); assert.match(m87, /new\.student_id := public\.next_student_id\(new\.intake_id\)/, 'approval issues the student ID');
  assert.match(m87, /'admission_letter'/); assert.match(m87, /ahct\.portal_exam_relink/);
  assert.match(fn, /action === "register_student"/); assert.match(fn, /action === "activate_students"/); assert.match(fn, /must_change_password: true/);
  assert.match(fn, /last_sign_in_at/, 'never overwrites a password the person already uses');
  assert.match(mgr, /data-filter="' \+ f\[0\]/); assert.match(mgr, /Register student/); assert.match(mgr, /"register_student"/);
  assert.match(adm, /Internally registered/); assert.match(read('frontend/js/admin/applications.js'), /activate_students/);
  // the candidate panel keeps its manual form (regression: a missing "+" once dropped it)
  assert.match(mgr, /data-findlist aria-live="polite"><\/div><\/div>' \+\n/);
  const ln = read('frontend/js/login-nav.js');
  assert.match(ln, /removeChild\(header\)/); assert.match(ln, /setAttribute\("role", "navigation"\)/);
  for (const page of ['staff-login', 'admin-register', 'forgot-password', 'staff-invite-accept', 'exams']) {
    const h = read('frontend/' + page + '.html');
    assert.match(h, /js\/login-nav\.js\?v=1/, page + ' loads the built-in menu'); assert.match(h, /css\/login-nav\.css\?v=\d+/);
  }
  assert.match(m88, /cron\.schedule\('exam-auto-close'/); assert.match(m88, /function public\.portal_exam_open\(p_exam uuid, p_closes timestamptz/);
  assert.match(m88, /Only an administrator can close an exam before its closing time/);
  assert.match(mgr, /"Open and close"/); assert.match(mgr, /sb\.rpc\("portal_exam_control_list"\)/);
  console.log('v19.2 internal registration, sign-in menus and open/close control: all checks passed');
}

// ---- submitted documents: preview first, then Download, Print or Close ----
{
  const fsm = await import('node:fs');
  const mgr = fsm.readFileSync(new URL('../../frontend/js/exam-manager.js', import.meta.url), 'utf8');
  assert.match(mgr, /async function openDoc\(path, name, size\)/);
  assert.match(mgr, /data-dl>Download<\/button>/); assert.match(mgr, /data-print[^>]*>Print<\/button>/); assert.match(mgr, /data-close>Close<\/button>/);
  assert.doesNotMatch(mgr, /window\.open\(r\.data\.signedUrl/, 'no pop-up after an await (browsers block it)');
  assert.doesNotMatch(mgr, /aria-label="Download">↓/, 'no tiny download arrow');
  assert.match(mgr, /URL\.revokeObjectURL\(blobUrl\)/, 'the local copy is released on close');
  console.log('v19.2 document preview: all checks passed');
}

// ---- headers never cover page content; menus open in place on every page ----
{
  const fsh = await import('node:fs');
  const dir = new URL('../../frontend/', import.meta.url);
  const css = fsh.readFileSync(new URL('css/header-flow.css', dir), 'utf8');
  assert.match(css, /\.site-header\{position:sticky!important;top:0!important/);
  assert.match(css, /html body header\.top\{position:sticky!important;top:0!important/);
  assert.match(css, /\.site-header \.menu\{display:none!important;position:static!important/);
  assert.match(css, /html \.shell>nav#nav,html \.shell>nav\{position:static!important/);
  for (const f of fsh.readdirSync(dir).filter((n) => n.endsWith('.html'))) {
    const html = fsh.readFileSync(new URL(f, dir), 'utf8');
    if (!html.includes('</head>')) continue;
    const sheets = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g)].map((m) => m[1]);
    assert.match(sheets.at(-1) || '', /^\/?css\/header-flow\.css/, f + ' loads header-flow.css last');
  }
  const careers = fsh.readFileSync(new URL('careers.html', dir), 'utf8');
  assert.match(careers, /id="menuBtn"/); assert.doesNotMatch(careers, /career-nav/);
  console.log('v19.2 header flow: all checks passed');
}

// ---- one professional header system: public list menu, dashboard account menu ----
{
  const fsx = await import('node:fs');
  const dir = new URL('../../frontend/', import.meta.url);
  const css = fsx.readFileSync(new URL('css/header-flow.css', dir), 'utf8');
  const ta = fsx.readFileSync(new URL('js/top-account.js', dir), 'utf8');
  assert.match(css, /text-transform:none!important/, 'public links are sentence case');
  assert.match(css, /\.site-header \.menu-btn::before/, 'the Menu button has an icon and a label');
  assert.match(css, /html body header\.top\{[^}]*height:auto!important/, 'the dashboard bar grows to hold its menu');
  assert.match(css, /\.ta-panel\{order:99;flex:0 0 100%/, 'the account menu opens inside the bar');
  assert.match(ta, /items\.appendChild\(so\)/, 'Sign out is moved, not copied, so its handler keeps working');
  assert.doesNotMatch(ta, /cloneNode/);
  for (const f of ['admin-dashboard.html', 'tutor.html', 'portal.html', 'hr-dashboard.html'])
    assert.match(fsx.readFileSync(new URL(f, dir), 'utf8'), /js\/top-account\.js/, f + ' loads the account menu');
  console.log('v19.2 header system: all checks passed');
}

// ---- smart header: slides away while reading down, back on any scroll up ----
{
  const fsn = await import('node:fs');
  const dir = new URL('../../frontend/', import.meta.url);
  const js = fsn.readFileSync(new URL('js/header-nav.js', dir), 'utf8');
  const css = fsn.readFileSync(new URL('css/header-flow.css', dir), 'utf8');
  // V19.4: the header moves only after a deliberate scroll (56px down hides it, 28px up shows it)
  // and ignores the bounce past either end of the page, so it no longer flickers on phones.
  assert.match(js, /var HIDE = 56, SHOW = 28/);
  assert.match(js, /if \(!hidden && run >= HIDE\) \{ hidden = true; apply\(h, true\); \}/);
  assert.match(js, /else if \(hidden && run <= -SHOW\) \{ hidden = false; apply\(h, false\); \}/);
  assert.match(js, /if \(raw < 0 \|\| raw > max \+ 1\) return;/, 'overscroll bounce is ignored');
  assert.match(js, /isOpen\(h\)\) \{ hidden = false; return apply\(h, false\); \}/, 'never hides while a menu is open');
  assert.match(js, /addEventListener\("focusin"/, 'keyboard focus brings it back');
  assert.match(css, /\.hf-hidden[^{]*\{transform:translateY\(-100%\)\}/);
  assert.match(css, /top:var\(--hf-top,0px\)!important/, 'the dashboard side menu sits under the bar');
  assert.match(css, /html body\{overflow-x:clip\}/, 'sticky is not broken by overflow-x:hidden');
  for (const f of fsn.readdirSync(dir).filter((n) => n.endsWith('.html')))
    assert.match(fsn.readFileSync(new URL(f, dir), 'utf8'), /js\/header-nav\.js/, f + ' loads the smart header');
  console.log('v19.2 smart header: all checks passed');
}

