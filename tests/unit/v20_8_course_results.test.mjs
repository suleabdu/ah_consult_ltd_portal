// V20.8: the results template, reading a filled-in file, and who can be given access.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import readXlsxFile from 'read-excel-file/node';
import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

const w = new JSDOM('<main></main>', { runScripts: 'outside-only' }).window; Object.assign(w, { TextEncoder, Uint8Array, Blob });
w.eval(read('frontend/js/results-sheet.js')); const S = w.AHResultsSheet;
const blob = S.build([{ student_id: '0012', name: 'O\'Neil & <Ada>\u0001', course_code: 'CAD-B', attendance: 0, ca: null, exams: '' }, { student_id: '=1+1', name: 'Bello', course_code: 'X', attendance: 40, ca: 30, exams: 30 }]);
const bytes = Buffer.from(await blob.arrayBuffer()), grid = await readXlsxFile(bytes), files = unzipSync(new Uint8Array(bytes));
assert.deepEqual(grid[0], ['Student ID', 'Student Name', 'Course Code', 'Attendance (40)', 'CA (30)', 'Exams (30)']);
assert.deepEqual(grid[1], ['0012', 'O\'Neil & <Ada>', 'CAD-B', 0, null, null], 'IDs stay text, a real zero stays zero and an empty mark stays empty');
assert.deepEqual(grid[2], ['=1+1', 'Bello', 'X', 40, 30, 30], 'nothing typed by a person becomes a formula');
assert.doesNotMatch(strFromU8(files['xl/worksheets/sheet1.xml']), /<f>/); assert.match(strFromU8(files['xl/worksheets/sheet1.xml']), /sqref="D2:D3"><formula1>0<\/formula1><formula2>40</);

const file = (name, text) => ({ name, size: text.length, text: async () => text }), H = 'Student ID,Student Name,Course Code,Attendance,CA,Exams\r\n', plain = (v) => JSON.parse(JSON.stringify(v));
assert.deepEqual(plain(await S.read(file('a.csv', '\ufeff' + H + '001,"Bello, Ada",CAD-B,35,0,28\r\n002,Eze,CAD-B,,,\r\n003,Ali,CAD-B,30,,20\r\n\r\n'))), { skipped: 1, rules: null, rows: [{ row: 2, student_id: '001', name: 'Bello, Ada', course_code: 'CAD-B', attendance: '35', ca: '0', exams: '28' }, { row: 4, student_id: '003', name: 'Ali', course_code: 'CAD-B', attendance: '30', ca: '', exams: '20' }] }, 'a part-filled row is kept so the database can report it');
assert.equal((await S.read(file('a.csv', 'Student ID;Course Code;Attendance;CA;Exams\n1;A;1;2;3'))).rows[0].exams, '3', 'spreadsheets that save with semicolons');
for (const [n, t, m] of [['a.pdf', 'x', /\.xlsx or \.csv/], ['a.csv', 'Name,Mark\nAda,5', /not the results template/], ['a.csv', H + '1,A,B,,,', /No marks were found/], ['a.csv', H + '1,A,B,1,1,1\n'.repeat(1001), /1,000 results/]]) await assert.rejects(S.read(file(n, t)), (e) => m.test(e.message), n);
await assert.rejects(S.read({ name: 'a.xlsx', size: 6e6 }), (e) => /too large/.test(e.message));

// Access: one permission area with three switches, the same list everywhere it is needed.
const sql = read('supabase/migrations/099_course_results_workspace.sql'), ed = read('frontend/js/role-permission-editor.js'), dash = read('frontend/js/pages/admin-dashboard.js');
for (const a of ['results.upload', 'results.publish', 'results.reopen']) assert.ok(sql.includes(`''${a}''`) && ed.includes(`'${a}'`), a);
assert.match(dash, /\['results','Course results',\(\)=>lvl\('results'\)!=='none'\]/); assert.match(dash, /moduleForNav=\{results:'results'/);
for (const p of ['frontend/js/admin/roles.js', 'frontend/js/pages/hr-dashboard.js']) assert.match(read(p), /\['results','Course results'/, p + ' keeps the permission when a role is saved');
const e = new JSDOM('', { runScripts: 'outside-only' }).window; e.eval(ed);
assert.deepEqual([...e.AHRolePermissionEditor.tabsForModule('results', 'read', 'finance')], ['admin.results']); assert.equal(e.AHRolePermissionEditor.tabsForModule('results', 'write', 'tutor').length, 0);
// Giving a built-in role one more area keeps all its other pages.
const area = [['payments', 'Payments', ''], ['results', 'Course results', '']], box = e.document.createElement('div'), fin = { code: 'finance', is_system: true, dashboard_modules: [] };
let m = e.AHRolePermissionEditor.mount(box, area, [{ role: 'finance', module: 'payments', level: 'write' }], fin);
assert.deepEqual(plain(m.value()), { permissions: { payments: 'write', results: 'none' }, modules: [], shown: ['payments'] }); box.querySelector('[data-role-include=results]').click();
assert.deepEqual(plain(m.value()), { permissions: { payments: 'write', results: 'read' }, modules: [], shown: ['payments', 'results'] }, 'an empty list means "everything it has access to"');
const tick = box.querySelector('[data-role-visible=payments]'); tick.checked = false; tick.onchange(); assert.deepEqual(plain(m.value().modules), ['results'], 'hiding one on purpose still works');
m = e.AHRolePermissionEditor.mount(box, area, [{ role: 'clerk', module: 'payments', level: 'read' }], { code: 'clerk', is_system: false, dashboard_modules: [] }); assert.deepEqual(plain(m.value().shown), [], 'a custom role shows only what was chosen');
for (const [p, first, then] of [['admin-dashboard', '/js/results-sheet.js', '/js/admin/results.js'], ['tutor', '/js/results-sheet.js', '/js/pages/tutor.js']]) { const t = read(`frontend/${p}.html`); assert.ok(t.indexOf(first) > 0 && t.indexOf(first) < t.indexOf(then), p); }
console.log('PASS course results: template, reading files and permissions');
