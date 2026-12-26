// V20.17: the exam hall screen keeps its list when the connection drops, and never loses a seat number being typed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
for (const p of ['admin-dashboard', 'tutor']) { const h = read(`frontend/${p}.html`); assert.ok(h.indexOf('/js/exam-hall.js') > 0 && h.indexOf('/js/exam-hall.js') < h.indexOf('/js/exam-manager.js'), p); }
// The browser's own number is stored only as a hash, and the code never goes back to the candidate.
const edge = read('supabase/functions/exam-portal/index.ts'); assert.match(edge, /device = [^\n]*await sha\("exam-device:" \+ body\.device\)/); assert.match(edge, /action === "login" \|\| action === "ready" \|\| action === "start"/, 'guessing a code is held back by the sign-in limits');

const dom = new JSDOM('<body><div id="r"></div></body>', { runScripts: 'outside-only', url: 'https://example.test/', pretendToBeVisual: true }), w = dom.window, d = w.document, root = d.getElementById('r');
const ticks = []; w.setInterval = (f) => ticks.push(f); w.clearInterval = () => ticks.pop(); w.confirm = () => true;
const now = new Date().toISOString(), rows = [{ id: 'c1', name: 'Ada', ref: 'A1', state: 'waiting', attendance: 'present', seat: '' }, { id: 'c2', name: 'Ben <i>', ref: 'A2', state: 'offline', attempt: 't2', last_seen_at: now, deadline_at: now, answered: 1, questions: 4 }];
let fail = false; const calls = [], said = [], sb = { rpc: async (n, a) => { calls.push([n, a]); return fail ? { error: { message: 'x' } } : { data: n === 'portal_exam_hall' ? { server_now: now, code_required: true, code: '012345', checkin_required: true, rows } : null }; } };
const wait = () => new Promise((r) => setTimeout(r, 10)); w.eval(read('frontend/js/exam-hall.js'));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), H = w.AHExamHall.mount({ root, sb, esc, toast: (m, e) => said.push([m, e]), exam: { id: 'e1', title: 'T' }, fmt: String }); await wait();
assert.equal(root.querySelector('.xh-digits').textContent, '012 345'); assert.equal(root.querySelector('i'), null); assert.match(root.querySelector('[data-c=c2]').textContent, /time is up/);
const seat = root.querySelector('[data-c=c1] [data-seat]'); seat.focus(); seat.value = 'B'; ticks[0](); await wait(); assert.ok(seat.isConnected && seat.value === 'B', 'a refresh does not take away a seat being typed');
seat.value = 'B1'; seat.dispatchEvent(new w.Event('change')); await wait(); assert.equal(calls.find((c) => c[0] === 'portal_exam_attend')[1].p_seat, 'B1');
fail = true; ticks[0](); await wait(); assert.equal(root.querySelectorAll('[data-c]').length, 2); assert.match(root.querySelector('[data-hall-at]').textContent, /Connection lost/); assert.equal(said.length, 0, 'the timer never nags');
fail = false; root.querySelector('[data-new]').click(); await wait(); assert.deepEqual({ ...calls.findLast((c) => c[0] === 'portal_exam_hall_set')[1] }, { p_exam: 'e1', p_code_required: true, p_checkin_required: true, p_new_code: true });
root.remove(); const n = calls.length; ticks[0](); await wait(); assert.equal(calls.length, n); assert.equal(ticks.length, 0, 'leaving the page stops the refresh');
w.close(); console.log('V20.17 exam hall tests: passed');
