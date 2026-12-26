// V20.18: the question bank and random question sets: the screen counts exactly as the database does (107).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
for (const p of ['admin-dashboard', 'tutor']) { const h = read(`frontend/${p}.html`); assert.ok(h.indexOf('/js/exam-bank.js') > 0 && h.indexOf('/js/exam-bank.js') < h.indexOf('/js/exam-manager.js'), p); }
const dom = new JSDOM('<body><button id="from">x</button></body>', { runScripts: 'outside-only', url: 'https://example.test/' }), w = dom.window, d = w.document; w.eval(read('frontend/js/exam-bank.js'));
const B = w.AHExamBank, q = (n, topic, difficulty, marks = 2, o = {}) => ({ id: 'q' + n, kind: 'single', prompt: 'Q' + n, options: ['a', 'b'], correct: [0], marks, topic, difficulty, position: n, ...o });
const Q = [q(1), q(2, 'Walls', 'easy'), q(3, 'walls ', 'easy'), q(4, 'Walls', 'hard', 5), q(5, 'Doors', 'hard', 5)], plan = (r) => { const p = B.plan(r, Q); return [p.count, p.marks, p.all, p.problem]; };
assert.deepEqual(plan([{ topic: 'WALLS', difficulty: 'easy', count: 1 }, { topic: null, difficulty: 'hard', count: 1 }]), [3, 9, 1, '']);
assert.match(plan([{ topic: 'Walls', count: 1 }])[3], /Line 1: every question must carry the same marks/);
assert.match(plan([{ difficulty: 'easy', count: 9 }])[3], /only 2 fit/); assert.match(plan([{ topic: 'Walls', difficulty: 'easy', count: 1 }, { topic: 'Walls', difficulty: 'easy', count: 1 }])[3], /Line 2: only 0 fit/, 'a question belongs to the first line it fits');

// Saving to and adding from the bank copies pictures, and tidies up when something fails.
const log = []; let fail = '', bank = [], made = [];
const from = (t) => { const o = {}; let op = 'select', v; ['select', 'eq', 'order', 'limit', 'single'].forEach((k) => { o[k] = () => o; }); ['insert', 'update', 'upsert', 'delete'].forEach((k) => { o[k] = (x) => { op = k; v = x; return o; }; });
  o.then = (f) => { if (op !== 'select') log.push([op, t, v]); f(fail === op ? { error: { message: 'no' } } : { data: op === 'upsert' ? made : t === 'portal_question_bank' ? bank : [] }); }; return o; };
const sb = { from, storage: { from: () => ({ copy: async (a, b) => { log.push(['copy', a, b]); return fail === 'copy' ? { error: new Error('x') } : {}; }, remove: async (p) => { log.push(['remove', p[0]]); return {}; } }) } };
const said = [], toast = (m, e) => said.push([m, e ? 1 : 0]), pic = q(6, 'Walls', null, 2, { image_path: 'e1/p.png', image_alt: 'plan' }), exam = { id: 'e1', course_code: 'C1' };
await B.save({ sb, toast, exam: { id: 'e1' }, questions: [pic] }); assert.match(said.pop()[0], /Choose the course/);
made = [{ id: 'b6', kind: 'single', prompt: 'Q6', options: ['a', 'b'] }]; await B.save({ sb, toast, exam, questions: [pic, { ...pic, id: 'twin' }, q(1)] });
const up = log.find((l) => l[0] === 'upsert')[2]; assert.equal(up.length, 2); assert.ok(up.every((r) => r.course_code === 'C1' && !('image_path' in r) && !('id' in r)));
assert.match(log.find((l) => l[0] === 'copy')[2], /^bank\/C1\/.+\.png$/); assert.match(said.pop()[0], /1 question saved to the question bank\. 2 were already there/);
bank = [{ ...pic, id: 'b6', prompt: 'New <i>one</i>', image_path: 'bank/C1/z.png' }, { ...q(1), id: 'b1' }]; let done = 0; const wait = () => new Promise((r) => setTimeout(r, 5));
const openIt = async () => { log.length = 0; d.getElementById('from').focus(); B.open({ sb, toast, esc: (s) => String(s ?? '').replace(/</g, '&lt;'), kinds: { single: 'One' }, courses: [], exam, questions: [q(1)], done: () => done++ }); await wait(); };
await openIt(); assert.ok(d.querySelector('[data-b=b1] [data-pick]').disabled); assert.equal(d.querySelector('.qb-list i'), null);
fail = 'insert'; d.querySelector('[data-b=b6] [data-pick]').click(); d.querySelector('[data-add]').click(); await wait(); assert.equal(log.at(-1)[0], 'remove', 'the copied picture is removed when the question cannot be added'); assert.equal(done, 0); assert.ok(d.querySelector('.qb-box'));
fail = ''; d.querySelector('[data-add]').click(); await wait(); const row = log.find((l) => l[0] === 'insert' && !fail && l[2][0].image_path)[2][0]; assert.deepEqual([row.exam_id, row.bank_id, row.position, row.image_alt], ['e1', 'b6', 2, 'plan']); assert.match(row.image_path, /^e1\//); assert.equal(done, 1); assert.equal(d.activeElement.id, 'from');
w.close(); console.log('V20.18 question bank tests: passed');
