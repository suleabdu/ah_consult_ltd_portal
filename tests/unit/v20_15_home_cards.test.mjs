// V20.15: "Open course" works, and every figure on a Home page opens the page it was counted from.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const [tutor, admin, hr, student] = ['tutor', 'admin-dashboard', 'hr-dashboard', 'portal'].map((p) => read(`frontend/js/pages/${p}.js`));

// The fault: the shell object was called as a function, so the click only raised an error.
for (const [n, s] of Object.entries({ tutor, hr, student })) assert.ok(!/\bui\('/.test(s), n + ': the page shell is not a function; use PCgo(id) or ui.go(id)');
assert.match(tutor, /data-course-focus\]'\)\.forEach\(b => b\.onclick = \(\) => \{[^\n]*F\.c = b\.dataset\.courseFocus; F\.i = ''[^\n]*PCgo\(v\)/);

// Home cards are real buttons, and a page the person may not open leaves a plain card.
assert.match(tutor, /card = \(l, v, n, c, go, to\) => `<button type="button" class="card task-tile/);
assert.match(admin, /const homeCard=[^\n]*return mayOpen\(v\)\?`<button type="button" class="card task-tile[^\n]*:`<div class="card /);
assert.match(hr, /return canOpen\(to\)\?`<button type="button" class="card task-tile[^\n]*:`<div class="card /);
assert.equal((student.match(/class="card task-tile[^"]*" data-quick="results"/g) || []).length, 2);
const home = admin.slice(admin.indexOf(' V.overview='), admin.indexOf('/* ======== Applications (list'));
assert.ok(!/<div class="card[ "]/.test(home), 'no plain card is written into the admin Home by hand');

// The Exam Portal opens on what a card counted: the same phases as portal_exam_analytics, work to mark, or one course.
const dom = new JSDOM('<body><div id="r"></div></body>', { runScripts: 'outside-only', url: 'https://example.test/tutor' }), w = dom.window;
w.scrollBy = () => {}; w.requestAnimationFrame = (f) => f(); w.Element.prototype.scrollIntoView = function () { w.shownAt = this.className; };
const at = (h) => new Date(Date.now() + h * 36e5).toISOString(), exam = (id, status, course, opens, closes) => ({ id, title: id, status, course_code: course, opens_at: opens, closes_at: closes, duration_minutes: 60, created_by: 'u1' });
const E = [exam('draft1', 'draft', 'A1'), exam('open1', 'published', 'A1', at(-1), at(1)), exam('soon1', 'published', 'B1', at(5), at(9)), exam('past1', 'published', 'B1', at(-9), at(-5)), exam('shut1', 'closed', 'A1')];
const figures = E.map((e) => ({ id: e.id, candidates: 2, submitted: 1, to_mark: e.id === 'past1' ? 1 : 0, marked: e.id === 'shut1' ? 1 : 0, flagged: 0 }));
const query = (t) => { const o = {}; ['select', 'order', 'limit', 'in', 'is', 'eq', 'single'].forEach((k) => { o[k] = () => o; }); o.then = (f) => f({ data: t === 'portal_exams' ? E : [], error: null }); return o; };
const sb = { from: query, rpc: async (n) => ({ data: n === 'portal_exam_analytics' ? { exams: figures } : null, error: null }) };
w.eval(read('frontend/js/exam-manager.js'));
const who = { userId: 'u1', mode: 'tutor' }, root = w.document.getElementById('r');
const show = async (to) => { w.AHExamManager.aim(who, to); w.AHExamManager.mount({ ...who, root, sb, toast: () => {}, courses: [{ code: 'A1', name: 'Alpha', category: 'One' }, { code: 'B1', name: 'Beta', category: 'Two' }] }); await new Promise((r) => setTimeout(r, 30)); return [...root.querySelectorAll('[data-row-open]')].map((b) => b.dataset.rowOpen).join(); };
assert.equal(await show({}), 'draft1,open1,soon1,past1,shut1');
for (const [status, want] of [['draft', 'draft1'], ['active', 'open1'], ['scheduled', 'soon1'], ['closed', 'past1,shut1'], ['mark', 'past1'], ['finish', 'shut1']]) {
  assert.equal(await show({ status }), want, status);
  assert.equal(root.querySelector('.xm-seg.is-on').dataset.fstatus, status, 'the filter in use is visible: ' + status);
}
assert.equal(await show({ course: 'B1' }), 'soon1,past1'); assert.equal(await show({ cat: 'One' }), 'draft1,open1,shut1');
assert.equal(await show({ stats: true }), 'draft1,open1,soon1,past1,shut1'); assert.ok(root.querySelector('.xm-statsmore').open); assert.equal(w.shownAt, 'xm-statsmore');
assert.match(root.querySelector('[data-row-open="past1"]').textContent, /Closed/, 'an exam past its closing time does not read as open');
w.close();
console.log('V20.15 Home card tests: passed');
