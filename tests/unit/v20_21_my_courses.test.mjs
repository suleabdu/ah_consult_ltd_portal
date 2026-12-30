// V20.21: the Tutor Home lists each course once, says only what waits for the tutor, and puts courses with work first.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../frontend/js/pages/tutor.js', import.meta.url), 'utf8');
const part = src.slice(src.indexOf(' const courseInfo ='), src.indexOf(' const V = {};'));
const win = {}; new Function('window', readFileSync(new URL('../../frontend/js/grading.js', import.meta.url), 'utf8'))(win); const G = win.AHGrading;
const build = (F, over = {}) => {
  const d = { taught: ['A1', 'B1', 'C1'], courses: [{ code: 'A1', name: 'Alpha', category: 'One' }, { code: 'B1', name: '<Beta>', category: 'Two' }, { code: 'C1', name: 'Cedar', category: 'Two' }],
    roster: [{ course_code: 'A1', result: { attendance: 0, ca: 20, exams: 20, published_at: null } }, { course_code: 'B1', result: null }, { course_code: 'B1', result: { attendance: 30, ca: null, exams: 1 } }, { course_code: 'C1', result: { ca: null, published_at: '2026-01-01' } }],
    assigns: [{ id: 1, course_code: 'B1' }, { id: 2, course_code: 'C1' }], subs: { 1: [{ graded_at: null }, { graded_at: 'x' }], 2: [{ graded_at: 'x' }] }, lectures: [{ course_code: 'B1' }],
    xstats: [{ course_code: 'B1', to_mark: 2, marked: 1, results_published: false }, { course_code: 'C1', to_mark: 0, marked: 3, results_published: true }], ...over };
  const esc = (s) => String(s).replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return new Function('F', 'esc', 'G', ...Object.keys(d), part + '; return { courseInfo, courseList, courseTabs };')(F, esc, G, ...Object.values(d));
};
const t = build({ c: 'B1' });
assert.deepEqual(t.courseInfo('B1').waiting, ['1 submission to grade', '2 scripts to mark', '1 exam to finish', '2 students with marks missing']);
assert.deepEqual(t.courseInfo('A1').waiting, [], 'a mark of 0 is a mark, and publishing is not the tutor’s task');
assert.deepEqual(t.courseInfo('C1').waiting, [], 'a published result is not waiting');
const html = t.courseList();
assert.ok(html.indexOf('>Two<') < html.indexOf('>One<') && html.indexOf('&lt;Beta&gt;') < html.indexOf('Cedar'), 'work comes first');
assert.equal((html.match(/<button/g) || []).length, 3, 'one button for each course'); assert.equal((html.match(/Up to date/g) || []).length, 2); assert.ok(!html.includes('<Beta>'));
const open = t.courseTabs(); for (const x of ['Assignments (1, 1 to grade)', 'Lectures (1)', 'Exams (1, 2 to mark)']) assert.ok(open.includes(x), x);
assert.equal(build({ c: '' }).courseTabs(), ''); assert.match(build({ c: '' }, { taught: [] }).courseList(), /No courses yet/);
assert.ok(!/card\('Courses'/.test(src), 'the list replaces the Courses card');
console.log('V20.21 My courses tests: passed');
