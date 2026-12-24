// V20.1: attendance register and course materials library (migration 092, js/attendance-materials.js).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(p, 'utf8');
const tick = () => new Promise((r) => setTimeout(r, 30));

// ---------- database ----------
const sql = read('supabase/migrations/092_attendance_and_course_materials.sql');
for (const fn of ['can_teach_course(text)', 'lecture_register(uuid)', 'save_lecture_attendance(uuid, jsonb)', 'attendance_report(text, uuid)', 'add_course_material(text, uuid, text, text, text, text, integer, text)', 'remove_course_material(uuid)', 'my_learning()']) {
  assert.ok(sql.includes('revoke all on function public.' + fn + ' from public, anon;'), 'visitors cannot call ' + fn);
  assert.ok(sql.includes('grant execute on function public.' + fn + ' to authenticated;'), 'signed-in users can call ' + fn);
}
assert.match(sql, /revoke all on function public\.lecture_student_ids\(uuid\) from public, anon, authenticated;/, 'student list helper is internal');
assert.match(sql, /revoke all on public\.lecture_attendance from anon, authenticated;\ngrant select on public\.lecture_attendance to authenticated;/, 'attendance rows are written only through the functions');
assert.match(sql, /revoke all on public\.course_materials from anon, authenticated;\ngrant select on public\.course_materials to authenticated;/, 'materials rows are written only through the functions');
assert.match(sql, /status in \('present', 'late', 'absent', 'excused'\)/);
assert.match(sql, /lt\.held_at::date > current_date[\s\S]*on or after the lecture date/, 'future lectures cannot be marked');
assert.match(sql, /app not in \(select public\.lecture_student_ids\(p_lecture\)\)/, 'only enrolled students can be marked');
assert.match(sql, /split_part\(coalesce\(p_file_path, ''\), '\/', 1\) <> auth\.uid\(\)::text/, 'materials must come from the uploader\'s own folder');
assert.match(sql, /m\.intake_id is null or m\.intake_id=ap\.intake_id/, 'file access follows the intake');
assert.match(sql, /bucket_id = 'materials' and \(storage\.foldername\(name\)\)\[1\] = auth\.uid\(\)::text/, 'files are deleted only from your own folder');
assert.doesNotMatch(sql, /insert into storage\.buckets/, 'no new bucket: the existing private materials bucket is reused');
assert.match(read('scripts/test-sql.sh'), /v20_1_attendance_materials_regression\.sql/, 'SQL regression runs in CI');

// ---------- pages load the module and show the menu items ----------
for (const page of ['tutor', 'portal', 'admin-dashboard']) {
  assert.match(read('frontend/' + page + '.html'), /<script src="\/js\/attendance-materials\.js\?v=\d+"><\/script>(<script src="\/js\/(admin\/)?[a-z-]+\.js\?v=\d+"><\/script>)*<script src="\/js\/pages\/[a-z-]+\.js\?v=[0-9.]+"><\/script>/, page + ' loads the module before its page script');
}
const tutor = read('frontend/js/pages/tutor.js');
assert.match(tutor, /\['attendance', 'Attendance', ''\], \['materials', 'Course materials', ''\]/);
assert.match(tutor, /AHLearning\.tutorAttendance\(/);
assert.match(tutor, /AHLearning\.tutorMaterials\(/);
const portal = read('frontend/js/pages/portal.js');
assert.match(portal, /\['materials', 'Course materials', ''\], \['attendance', 'Attendance', ''\]/);
assert.match(portal, /AHLearning\.studentAttendance\(/);
assert.match(portal, /AHLearning\.studentMaterials\(/);
const admin = read('frontend/js/pages/admin-dashboard.js');
assert.match(admin, /\['attendance','Attendance',\(\)=>isAdmin\|\|\['academic','registrar','operations','viewer'\]\.includes\(me\.role\)\]/);
assert.match(admin, /\['materials','Course materials',\(\)=>isAdmin\|\|me\.role==='academic'\]/);
assert.match(admin, /ids:\['courses','lecturers','attendance','materials','examPortal','results','calendar'\]/);
assert.match(read('frontend/css/appearance.css'), /html\[data-ah-app\]\[data-ah-theme="dark"\] \.alm-card/, 'dark theme covers the new cards');

// ---------- the module in a browser-like page ----------
const mod = read('frontend/js/attendance-materials.js');
assert.doesNotMatch(mod, /\son[a-z]+=["']/i, 'no inline handlers (CSP)');
const page = () => {
  const w = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', { runScripts: 'outside-only', url: 'https://example.test/' }).window;
  w.eval(mod); w.confirm = () => true; return w;
};
const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();

// Tutor: only lectures that have happened get a register; saving sends only changed marks.
{
  const w = page(), root = w.document.getElementById('root'), calls = [], toasts = [];
  const sb = { rpc: async (n, a) => { calls.push([n, a]); if (n === 'lecture_register') return { data: { lecture: { id: 'l1', title: 'Layers', held_at: ago(1), course_name: 'AutoCAD' }, students: [
    { application_id: 'a1', student_id: 'AHS-1', name: 'Ada <b>', status: 'present' }, { application_id: 'a2', student_id: 'AHS-2', name: 'Bola', status: null }] } };
    if (n === 'save_lecture_attendance') return { data: a.p_marks.length }; return { data: null }; } };
  w.AHLearning.tutorAttendance({ root, sb, toast: (m, e) => toasts.push([m, !!e]), courses: [{ code: 'CAD', name: 'AutoCAD' }], intakes: [],
    lectures: [{ id: 'l1', title: 'Layers', course_code: 'CAD', held_at: ago(1) }, { id: 'l9', title: 'Next week', course_code: 'CAD', held_at: ago(-7) }] });
  const regs = root.querySelectorAll('[data-reg]');
  assert.equal(regs.length, 1, 'future lectures have no register yet');
  regs[0].click(); await tick();
  assert.ok(root.innerHTML.includes('Ada &lt;b&gt;'), 'names are escaped');
  assert.match(root.querySelector('[data-count]').textContent, /1 of 2 marked/);
  root.querySelector('[data-save]').click(); await tick();
  assert.deepEqual(toasts.at(-1), ['Nothing has changed.', false]);
  root.querySelector('[data-all]').click();
  assert.equal(root.querySelector('[data-st="a2"] [data-v="present"]').getAttribute('aria-pressed'), 'true');
  root.querySelector('[data-st="a1"] [data-v="absent"]').click();
  assert.equal(root.querySelector('[data-st="a1"] [data-note]').hidden, false, 'a note box appears for an absence');
  root.querySelector('[data-st="a1"] [data-note]').value = 'Sick'; root.querySelector('[data-st="a1"] [data-note]').dispatchEvent(new w.Event('input'));
  root.querySelector('[data-save]').click(); await tick();
  const save = calls.find((c) => c[0] === 'save_lecture_attendance');
  assert.equal(save[1].p_lecture, 'l1');
  assert.equal(JSON.stringify(save[1].p_marks.sort((x, y) => x.application_id.localeCompare(y.application_id))), JSON.stringify([{ application_id: 'a1', status: 'absent', note: 'Sick' }, { application_id: 'a2', status: 'present', note: '' }]));
  assert.match(toasts.at(-1)[0], /Register saved for 2 students/);
}

// Staff report and spreadsheet-safe export.
{
  const w = page(), root = w.document.getElementById('root');
  const sb = { rpc: async (n, a) => ({ data: { lectures: 4, students: [{ student_id: 'AHS-1', name: '=HYPERLINK("x")', intake_label: 'Jan', present: 3, late: 0, absent: 1, excused: 0, percent: 75 }, { student_id: 'AHS-2', name: 'Bo', intake_label: 'Jan', present: 1, late: 0, absent: 3, excused: 0, percent: 25 }] } }) };
  w.HTMLAnchorElement.prototype.click = () => {};
  w.AHLearning.report({ root, sb, toast: () => {}, courses: [{ code: 'CAD', name: 'AutoCAD' }], intakes: [] }); await tick();
  assert.match(root.textContent, /2 students · 4 lectures held · average 50% · 1 below 75%/);
  let text = ''; w.Blob = class { constructor(parts) { text = parts.join(''); } }; w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {};
  root.querySelector('[data-r-export]').click();
  assert.match(text, /"Student ID","Name","Intake","Present","Late","Absent","Excused","Attendance %"/);
  assert.match(text, /"'=HYPERLINK\(""x""\)"/, 'formula-like cells are neutralised in the export');
}

// Student: attendance per course and materials grouped by course, opened with a short signed link.
{
  const w = page(), root = w.document.getElementById('root'), opened = [];
  w.open = (u) => opened.push(u);
  const sb = { rpc: async () => ({ data: { attendance: [{ course_code: 'CAD', course_name: 'AutoCAD', lectures_held: 3, present: 2, late: 0, absent: 1, excused: 0, percent: 67, recent: [{ title: 'Intro', held_at: ago(2), status: 'absent' }] }],
    materials: [{ id: 'm1', course_code: 'CAD', course_name: 'AutoCAD', title: 'Slides', file_path: 'u/a.pdf', file_name: 'a.pdf', file_size: 2048, created_at: ago(1) }] } }),
    storage: { from: (b) => ({ createSignedUrl: async (p, s, o) => ({ data: { signedUrl: 'https://files.test/' + b + '/' + p + '?e=' + s + '&d=' + (o && o.download) } }) }) } };
  await w.AHLearning.studentAttendance({ root, sb, fresh: true });
  assert.match(root.textContent, /67%/);
  assert.match(root.textContent, /Present 2 · Late 0 · Absent 1 · Excused 0/);
  assert.equal(root.querySelector('.alm-chip').textContent, 'Absent');
  await w.AHLearning.studentMaterials({ root, sb });
  assert.match(root.textContent, /AutoCAD \(1\)/);
  root.querySelector('[data-s-open]').click(); await tick();
  assert.equal(opened[0], 'https://files.test/materials/u/a.pdf?e=600&d=a.pdf');
}

// Tutor materials: wrong file types and big files are refused before upload.
{
  const w = page(), root = w.document.getElementById('root'), toasts = [], uploads = [];
  const sb = { from: () => ({ select() { return this; }, in() { return this; }, order: async () => ({ data: [] }) }), rpc: async () => ({ data: null }),
    storage: { from: () => ({ upload: async (p) => { uploads.push(p); return {}; } }) } };
  w.AHLearning.tutorMaterials({ root, sb, toast: (m, e) => toasts.push([m, !!e]), userId: 'u1', courses: [{ code: 'CAD', name: 'AutoCAD' }], intakes: [] }); await tick();
  assert.match(root.textContent, /No materials published yet/);
  root.querySelector('[data-m-title]').value = 'Week 1';
  const file = (name, size) => Object.defineProperty(new w.File(['x'], name), 'size', { value: size });
  const setFile = (f) => Object.defineProperty(root.querySelector('[data-m-file]'), 'files', { value: [f], configurable: true });
  setFile(file('virus.exe', 10)); root.querySelector('[data-m-add]').click(); await tick();
  assert.match(toasts.at(-1)[0], /file type is not accepted/);
  setFile(file('big.pdf', 11 * 1024 * 1024)); root.querySelector('[data-m-add]').click(); await tick();
  assert.match(toasts.at(-1)[0], /over 10 MB/);
  assert.equal(uploads.length, 0);
}
console.log('PASS V20.1 attendance register, staff report and export, and course materials library');
