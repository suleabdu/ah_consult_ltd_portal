// V20.19: the question report (right / separates / choices / answer key to check) and marks taken off for a wrong choice.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
for (const p of ['admin-dashboard', 'tutor']) { const h = read(`frontend/${p}.html`); assert.ok(h.indexOf('/js/exam-report.js') > 0 && h.indexOf('/js/exam-report.js') < h.indexOf('/js/exam-manager.js'), p); }
const dom = new JSDOM('<body><button id="from">x</button></body>', { runScripts: 'outside-only', url: 'https://example.test/' }), w = dom.window, d = w.document; w.eval(read('frontend/js/exam-report.js'));
const q = (id, correct, o = {}) => ({ id, kind: 'single', prompt: 'Is <b>' + id + '</b>?', options: ['a', 'b', 'c'], correct: [correct], marks: 2, ...o });
const Q = [q('good', 0), q('wrongkey', 2), q('easy', 1), q('drawn', 0), q('essay', null, { kind: 'essay', options: [], correct: null, marks: 10 })];
// Nine candidates, strongest first. "wrongkey" is answered 0 by nearly everyone though the key says 2; "drawn" went to four of them.
const A = Array.from({ length: 9 }, (_, i) => { const good = i < 5 ? 0 : 1, wk = i === 8 ? 2 : 0, order = ['good', 'wrongkey', 'easy', 'essay'].concat(i < 4 ? ['drawn'] : []); return { status: 'graded', final_score: 90 - i * 10, max_score: 100, question_order: order, answers: { good, wrongkey: wk, easy: 1, ...(i < 4 ? { drawn: 0 } : {}), essay: i ? 'text' : ' ' }, auto_scores: { good: good === 0 ? 2 : -0.5, wrongkey: wk === 2 ? 2 : 0, easy: 2, ...(i < 4 ? { drawn: 2 } : {}) }, manual_scores: { essay: 5 } }; });
const skip = [{ ...A[0], status: 'in_progress' }, { ...A[0], absent: true }, { ...A[0], mode: 'paper' }, { ...A[0], integrity_decision: 'void' }];
const R = w.AHExamReport.analyse(Q, A.concat(skip)), row = (id) => R.rows.find((r) => r.q.id === id), near = (a, b) => assert.ok(Math.abs(a - b) < 0.001, `${a} is not ${b}`);
assert.equal(R.sat, 9, 'unfinished, absent, paper and cancelled attempts are left out'); near(R.average, 0.5); assert.equal(R.check, 1);
near(row('good').right, 5 / 9); near(row('good').gap, 1); assert.deepEqual([...row('good').choices.map((c) => c.n)], [5, 4, 0]); assert.equal(row('good').flags.length, 0, 'marks taken off never make a question look worse than wrong');
assert.equal(row('wrongkey').flags[0][1], 'Check the answer key'); assert.match(row('wrongkey').flags[0][2], /chose “a”/); assert.equal(row('easy').flags[0][1], 'Very easy');
assert.equal(row('drawn').given, 4, 'a random question counts only the candidates who got it'); assert.ok(row('drawn').few); assert.equal(row('essay').answered, 8, 'a blank essay is no answer'); near(row('essay').right, 0.5);
assert.equal(w.AHExamReport.analyse(Q, []).average, null);

let sheet; d.getElementById('from').focus();
w.AHExamReport.open({ questions: Q, attempts: A, kinds: { single: 'One answer', essay: 'Essay' }, esc: (s) => String(s ?? '').replace(/</g, '&lt;'), csv: (n, rows) => { sheet = rows; } });
assert.equal(d.querySelectorAll('.qr-q').length, 5); assert.equal(d.querySelector('.qr-list b b'), null, 'question text is never run as HTML'); assert.equal(d.activeElement.id, 'qrT');
d.querySelector('[data-only]').click(); assert.equal(d.querySelectorAll('.qr-q').length, 3); d.querySelector('[data-csv]').click(); assert.equal(sheet.length, 6); assert.match(sheet[2][10], /Check the answer key/);
d.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' })); assert.equal(d.querySelector('.mdl'), null); assert.equal(d.activeElement.id, 'from');

const sql = read('supabase/migrations/108_wrong_answer_marks.sql').match(/wrong_mark in \(([^)]+)\)/)[1].split(',').map(Number), form = read('frontend/js/exam-manager.js').match(/name=\\?"wrong_mark[\s\S]{0,700}/)[0], page = read('frontend/js/pages/exams.js').match(/Number\(x\.wrong_mark\)\)[\s\S]{0,300}/)[0];
for (const n of sql) { assert.ok(form.includes('[' + n + ', "'), 'the form offers ' + n); if (n) assert.ok(page.includes(n + ': "'), 'candidates are told about ' + n); }
w.close(); console.log('V20.19 question report tests: passed');
