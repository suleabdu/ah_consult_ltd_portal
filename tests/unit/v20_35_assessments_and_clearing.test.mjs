// V20.35: assessments chosen by the administrator reach every screen, and people not admitted are easy to delete.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import readXlsxFile from 'read-excel-file/node';
import { JSDOM } from 'jsdom';
const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8'), wait = (n = 5) => new Promise((r) => setTimeout(r, n)), plain = (v) => JSON.parse(JSON.stringify(v));
const w = new JSDOM('<main></main>', { runScripts: 'outside-only', url: 'https://example.test/' }).window, d = w.document; Object.assign(w, { TextEncoder, Uint8Array, Blob });
for (const f of ['grading', 'results-sheet', 'admin/grading']) w.eval(read(`frontend/js/${f}.js`));
const G = w.AHGrading, S = w.AHResultsSheet, usual = { ...plain(G.STANDARD), id: 1 };
const five = { ...usual, id: 5, attendance: 10, ca: 20, exams: 40, parts: [{ key: 'attendance', label: 'Attendance', max: 10 }, { key: 'assignment', label: 'Assignment', max: 10 }, { key: 'ca', label: 'CA', max: 20 }, { key: 'project', label: 'Project', max: 20 }, { key: 'exams', label: 'Exams', max: 40 }] };
const rules = () => ({ ...usual, older: { 5: five }, intakes: { i5: 5 }, scored: ['i1'] }); G.use(rules());

// One place says which rules a mark belongs to.
assert.equal(G.intake('i5').id, 5); assert.equal(G.intake('other').id, 1); assert.equal(G.row(null, 5).id, 5, 'no marks yet: the rules of the intake'); assert.equal(G.row({ grading_model: 'attendance_ca_exams_40_30_30', scheme_id: 1 }, 5).id, 1, 'marked: the rules it was marked under');
assert.equal(G.list(five), 'Attendance 10, Assignment 10, CA 20, Project 20 and Exams 40'); assert.equal(G.limits(), 'Attendance 40 + CA 30 + Exams 30 = 100'); assert.equal(G.mark({ ca: 3, extra: { project: 0 } }, 'project'), 0);
assert.deepEqual(plain(G.args(five, (k) => k.length)), { p_attendance: 10, p_ca: 2, p_exams: 5, p_extra: { assignment: 10, project: 7 } });

// Templates: a column for every assessment, read back under the same rules.
const grid = await readXlsxFile(Buffer.from(await S.build([{ student_id: '1', name: 'Ada', course_code: 'A', attendance: 9, ca: null, exams: null, extra: { project: 15 } }], null, five).arrayBuffer()));
assert.deepEqual(grid, [['Student ID', 'Student Name', 'Course Code', 'Attendance (10)', 'Assignment (10)', 'CA (20)', 'Project (20)', 'Exams (40)'], ['1', 'Ada', 'A', 9, null, null, 15, null]]);
const file = (t) => ({ name: 'a.csv', size: t.length, text: async () => t }), H = 'Student ID,Student Name,Course Code,';
const got = plain(await S.read(file(H + 'Attendance (10),Assignment (10),CA (20),Project (20),Exams (40)\n1,Ada,A,9,N/A,,15,\n2,Ben,A,,-,,,'))); assert.equal(got.skipped, 1); assert.deepEqual(got.rows, [{ row: 2, student_id: '1', name: 'Ada', course_code: 'A', attendance: '9', extra: { assignment: 'N/A', project: '15' }, ca: '', exams: '', rules: 5 }]);
assert.equal((await S.read(file(H + 'Attendance (40),CA (30),Exams (30)\n1,Ada,A,30,,'))).rows[0].rules, 1, 'the standard template still works');
await assert.rejects(S.read(file(H + 'Attendance (10),CA (20),Exams (40)\n1,Ada,A,9,1,1')), /Download the template again|Missing heading/);
assert.equal(S.template([{ rules: 5 }, { rules: 5 }]).rules.id, 5); assert.match(S.template([{ rules: 5 }, { rules: 1 }]).error, /Choose one intake first/);

// Settings: add, rename and remove; an intake with marks keeps its list; the standard set can always change.
const main = d.querySelector('main'), calls = [], sb = { from: () => { const q = { select: () => q, order: () => q, then: (f) => f({ data: [{ id: 'i1', label: 'January' }, { id: 'i5', label: 'May <b>' }, { id: 'i6', label: 'June' }] }) }; return q; }, rpc: async (n, a) => { if (n === 'grading_rules') return { data: rules() }; calls.push(plain(a)); return { data: a.p_save ? { saved: true, rules: rules(), intakes_kept: [] } : { changed: true, assessments_changed: true, marks_converted: 0, drafts: 0, published_kept: 0, intakes_kept: [] } }; } };
w.confirm = () => true; main.innerHTML = w.AHAdminGrading.view(); w.AHAdminGrading.mount({ root: main, sb, esc: (s) => String(s ?? '').replace(/</g, '&lt;').replace(/"/g, '&quot;'), toast: () => {} }); await wait();
const $ = (s) => d.querySelector(s), li = (n, k) => d.querySelectorAll('#grParts li')[n].querySelector(`[data-k=${k}]`), type = (e, v) => { e.value = v; e.dispatchEvent(new w.Event('input', { bubbles: true })); }, choose = async (v) => { $('#grFor').value = v; $('#grFor').dispatchEvent(new w.Event('change', { bubbles: true })); await wait(); }, save = async () => { $('#grForm').dispatchEvent(new w.Event('submit', { cancelable: true })); await wait(); };
assert.equal($('#grFor').querySelector('b'), null); assert.equal(d.querySelectorAll('#grParts li').length, 3); assert.equal(d.querySelectorAll('[data-part]').length, 2, 'the exam mark always has a place');
$('#grMore').click(); assert.equal(d.querySelectorAll('#grParts li').length, 4); const at = [...d.querySelectorAll('#grParts li')].findIndex((x) => !x.querySelector('[data-k=label]').value); type(li(at, 'label'), 'Project'); type(li(at, 'max'), '10'); await save(); assert.match($('#grErr').textContent, /add up to 110/); assert.equal(calls.length, 0);
type(li(0, 'max'), '30'); await save(); assert.deepEqual(calls.map((c) => [c.p_save, c.p_intake ?? null]), [[false, null], [true, null]]); assert.deepEqual(calls[1].p_rules.parts.map((p) => [p.label, p.max]).sort(), [['Attendance', 30], ['CA', 30], ['Exams', 30], ['Project', 10]]);
await choose('i1'); assert.ok([...d.querySelectorAll('[data-part]')].every((b) => b.disabled) && ($('#grMore').disabled || $('#grMore').hidden), 'marks are in: nothing is added or removed'); assert.match($('#grLock').textContent, /mark/i);
await choose('i5'); assert.equal(d.querySelectorAll('#grParts li').length, 5); assert.ok(![...d.querySelectorAll('[data-part]')].some((b) => b.disabled)); d.querySelector('[data-part="1"]').click(); type(li(0, 'max'), '20'); calls.length = 0; await save(); assert.equal(calls[1].p_intake, 'i5'); assert.deepEqual(calls[1].p_rules.parts.map((p) => p.key), ['attendance', 'ca', 'project', 'exams'], 'known marks keep their key');

// Deleting: no typing, the reason is optional, and the person sees what stays.
const dash = read('frontend/js/pages/admin-dashboard.js'), src = dash.slice(dash.indexOf(' function delDialog('), dash.indexOf(' const dateIso=')), sent = [], rec = { id: 'abcdef12-0000', pay_reference: 'P-1', admission_decision: 'rejected', payment_claimed_at: 'x' };
const dialog = (D) => { let box; new Function('D', 'name', 'esc', 'modal', 'api', 'toast', 'load', 'render', 'document', `${src}; return delDialog`)(D, (a) => a.n || 'Ada', (s) => String(s), (h) => { box = d.createElement('div'); box.innerHTML = h; d.body.append(box); return box; }, async (...a) => sent.push(plain(a)), () => {}, async () => {}, () => {}, d)(D.apps.length ? 'application' : 'staff', D.apps.length ? rec.id : 's1'); return box; };
let box = dialog({ apps: [rec], staff: [] }); assert.equal(box.querySelector('#dc'), null); assert.match(box.textContent, /cannot be undone[\s\S]*says? they paid[\s\S]*Payments and the activity log are kept/); assert.equal(box.querySelector('#dgo').disabled, false); assert.equal(box.querySelector('#dx').checked, false); box.querySelector('#dgo').click(); await wait();
assert.equal(sent[0][1].confirm, 'P-1'); assert.ok(sent[0][1].reason.length >= 10, 'the server wants at least 10 characters');
box = dialog({ apps: [{ ...rec, admission_decision: 'approved' }], staff: [] }); assert.equal(box.querySelector('#dgo').disabled, true, 'admitted students are protected');
box = dialog({ apps: [], staff: [{ id: 's1', full_name: 'Sam', email: 's@x' }] }); assert.ok(box.querySelector('#dc') && box.querySelector('#dgo').disabled, 'a staff account still needs its email typed');

// Record keeping counts this one rule in days.
w.eval(read('frontend/js/admin/record-keeping.js')); const rows = [{ key: 'not_admitted', months: 6, enabled: true, would_remove: 1 }, { key: 'messages', months: 3, enabled: false, would_remove: 0 }], rk = w.AHAdminRecordKeeping.make({ sb: { rpc: async () => ({ data: { rules: rows, photos_waiting: 0 } }) }, esc: String, toast: () => {}, isAdmin: true });
main.innerHTML = rk.view(); rk.wire(main); await wait(); assert.match($('[data-rk=not_admitted]').textContent, /Keep for \(days\)[\s\S]*1 record is older than 6 days now/); assert.equal($('#rk_not_admitted').max, '365'); assert.match($('[data-rk=messages]').textContent, /months/); assert.equal($('#rk_messages').min, '3');
w.close(); console.log('V20.35 assessments and clearing tests: passed');
