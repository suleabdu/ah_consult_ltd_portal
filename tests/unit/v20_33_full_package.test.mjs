// V20.33: a result opens course by course, and a Full Package is taken one level at a time or all together.
import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';
const read = (f) => readFileSync(f, 'utf8'), wait = (n = 20) => new Promise((r) => setTimeout(r, n));
const page = (h) => new JSDOM('<body>' + h + '</body>', { runScripts: 'outside-only', url: 'https://hub.example.test/' }).window;
const c = (code, name, category, state, more) => ({ code, name, category, state, ...more });
const plan = () => ({ application_id: 'a1', package: 'Full Package', reference: 'PKG-7F3K-92QD', expires_at: '2028-11-29', months: 24, total: 3, passed: 1, steps: true, can: { override: false, courses: ['R2', 'R3'] }, intakes: [{ id: 'i1', label: 'January <b>2027</b>', open: true }], courses: [c('R1', 'Revit', 'Beginner', 'passed', { marked: true }), c('R2', 'Revit', 'Intermediate', 'ready'), c('R3', 'Revit', 'Professional', 'locked', { waits_for: 'Revit (Intermediate)' })] });

// The student: only the next level can be added, with the reference.
{ const w = page('<div id="p"></div>'), calls = []; w.eval(read('frontend/js/package-plan.js')); const host = w.document.querySelector('#p');
  await w.AHPackage.student(host, { application_id: 'a1', toast() {}, reload() {}, sb: { rpc: async (n, a) => { calls.push([n, a]); return { data: plan() }; } } }); await wait();
  assert.equal(host.querySelectorAll('[data-pk-add]').length, 1); assert.match(host.textContent, /1 of 3 passed/); assert.match(host.textContent, /Opens after Revit \(Intermediate\) is passed/); assert.equal(host.querySelector('b b'), null, 'names are shown as text');
  host.querySelector('[data-pk-add]').click(); host.querySelector('.pk-form [name=ref]').value = 'pkg-7f3k-92qd'; host.querySelector('.pk-form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })); await wait();
  const add = calls.find((x) => x[0] === 'package_add_course'); assert.ok(add, 'the course is added by the database, which checks the reference'); assert.equal(add[1].p_course, 'R2'); }

// Before applying, one line says how the chosen courses are taken.
{ const w = page(''); w.eval(read('frontend/js/package-plan.js')); const h = (l) => w.AHPackage.hint(l.map(([name, category], i) => ({ code: 'C' + i, name, category })));
  const steps = h([['Revit', 'Beginner'], ['Revit', 'Intermediate'], ['Revit', 'Professional']]), together = h([['AutoCAD', 'Beginner'], ['Revit', 'Intermediate'], ['Lumion', 'Professional']]);
  assert.ok(steps && together && steps !== together, 'same software and different software read differently'); }

// The slip opens after one course and says what is left; the numbers never count the courses not taken yet.
{ const w = page(''); for (const f of ['grading', 'exam-slip', 'full-result']) w.eval(read('frontend/js/' + f + '.js'));
  const one = { code: 'R1', name: 'Revit', category: 'Beginner', attendance: 36, ca: 25, exams: 27, total: 88, grade: 'Distinction', source: 'course', limits: { attendance: 40, ca: 30, exams: 30 } };
  const html = w.AHFullResult.html({ state: 'ready', complete: false, total: 3, published: 1, average: 88, grade: 'Distinction', package: 'Full Package', reference: 'X', institution: {}, student: { name: 'A' }, bands: [{ name: 'Pass', min: 50, pass: true }], signatory: {}, courses: [one], left: [{ name: 'Revit', category: 'Intermediate' }] });
  assert.match(html.replace(/<[^>]+>/g, ''), /Full Package: 1 of 3 completed\. Still to complete: Revit \(Intermediate\)\./); assert.doesNotMatch(html, /Date published|Printed|Status/i); }

// Nothing on the pages still says that a result waits for every course.
for (const f of ['pages/portal.js', 'pages/tutor.js', 'pages/exams.js', 'pages/apply.js', 'admin/results.js', 'results-sheet.js', 'exam-manager.js', 'exam-paper-marks.js', 'my-exam-results.js', 'full-result.js']) assert.doesNotMatch(read('frontend/js/' + f), /when all (their|your) courses are (published|complete)|once all your courses/i, f);
const sql = read('supabase/migrations/122_full_package_steps.sql'); assert.match(sql, /package_passes/); assert.match(sql, /package_add_course/);
const doc = read('supabase/functions/student-document/index.ts'); assert.match(doc, /key==='certificate'&&c\.taking==='later'/, 'a certificate waits for the whole package');
console.log('PASS v20.33: results course by course and the Full Package plan');
