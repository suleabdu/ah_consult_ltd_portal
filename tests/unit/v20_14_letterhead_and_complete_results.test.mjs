// V20.14: The Student Hub letterhead comes from the settings (its page: v20_34_documents_and_students), and results only when attendance, CA and exams are published.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/104_complete_results_and_exam_marks.sql'), exam = read('supabase/functions/exam-portal/index.ts'), exams = read('frontend/js/pages/exams.js'), letter = read('supabase/functions/student-document/index.ts');

// Helpers of the database are not callable from the browser.
for (const f of ['application_results_ready', 'portal_exam_result_open', 'course_exam_mark']) assert.match(sql, new RegExp('revoke all on function public\\.' + f + '\\([^)]*\\) from public, anon, authenticated'), f);
assert.match(sql, /exam_results_published_complete_check/, 'an incomplete result cannot be published');
assert.match(exam, /withoutScores/); assert.doesNotMatch(exams, /graded_score|graded_max|score_percent/, 'the Exam Portal page never shows a score');
assert.doesNotMatch(letter, /drawText\("AH Consult/, 'the letterhead name comes from the settings');

// The checklist shown while a result is held says what is recorded, and never a mark.
const f = new JSDOM('', { runScripts: 'outside-only' }).window; f.eval(read('frontend/js/exam-slip.js')); f.eval(read('frontend/js/full-result.js'));
const held = f.AHFullResult.checklist({ courses: [{ code: 'A', name: 'Auto <b>CAD</b>', ready: false, progress: { attendance: true, ca: false, exams: true, published: false }, exams: 27 }] });
assert.match(held, /Attendance: recorded/); assert.match(held, /CA: waiting/); assert.match(held, /Exam: recorded/); assert.match(held, /&lt;b&gt;/); assert.doesNotMatch(held, /27/);
console.log('V20.14 letterhead and complete results: all checks passed');
