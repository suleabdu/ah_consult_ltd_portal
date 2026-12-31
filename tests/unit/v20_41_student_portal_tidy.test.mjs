// V20.41: calendar dates for each role on Home, and one form for a student's details.
import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';
const read = (f) => readFileSync(f, 'utf8'), wait = (n = 20) => new Promise((r) => setTimeout(r, n));
const page = (h) => new JSDOM('<body>' + h + '</body>', { runScripts: 'outside-only', url: 'https://hub.example.test/' }).window;
const day = (n) => new Date(Date.now() + n * 864e5).toISOString(), p = (kind, title, a, b) => ({ kind, title, starts_at: day(a), ends_at: day(b) });
const data = { required: true, calendar: { title: 'S', session_label: 'S', starts_on: day(-30), ends_on: day(90) }, periods: [p('admissions', 'Admissions', -3, 9), p('teaching', 'First <b>term</b>', -10, 5), p('exams', 'Examinations', 6, 12), p('results', 'Results', 13, 20), p('holiday', 'New Year', 30, 31)] };
const told = async (role, d = data, more = {}) => { const w = page('<div id="a"></div>'); w.eval(read('frontend/js/academic-calendar.js')); w.AHCalendar.notice({ sb: { rpc: async () => ({ data: d }) }, role, into: w.document.querySelector('#a'), ...more }); await wait(); return w.document.querySelector('#a'); };

{ const st = await told('student'), t = st.textContent; assert.match(t, /Lectures[\s\S]*Your exams[\s\S]*Results are released[\s\S]*Holiday/); assert.doesNotMatch(t, /Admissions|Applications/, 'a student is not told about admissions'); assert.equal(st.querySelector('b b'), null, 'titles stay text'); assert.equal(st.querySelectorAll('.is-now').length, 1);
  const fin = (await told('finance')).textContent; assert.match(fin, /Application payments to verify/); assert.doesNotMatch(fin, /exams|Lectures|Results/i, 'finance sees only payments');
  assert.match((await told('tutor')).textContent, /Exams to supervise and mark[\s\S]*Marks are due/); assert.match((await told('hr')).textContent, /^HolidayNew Year/);
  assert.match((await told('academic')).textContent, /Results to approve and publish/); assert.equal((await told('unknown')).textContent, ''); assert.match((await told('unknown', data, { empty: 'No calendar date concerns you right now.' })).textContent, /No calendar date/);
  const none = { required: true, calendar: null, periods: [] }; assert.equal((await told('finance', none)).textContent, '', 'only the staff it stops are warned'); }
// No strip above the pages any more, on any dashboard.
for (const f of ['portal-core', 'academic-calendar', 'pages/admin-dashboard', 'pages/portal', 'pages/tutor', 'pages/hr-dashboard']) assert.doesNotMatch(read(`frontend/js/${f}.js`), /cal-bar|AHCalendar\.banner/, f);
for (const f of ['admin-dashboard', 'portal', 'tutor', 'hr-dashboard']) { assert.match(read(`frontend/js/pages/${f}.js`), /<h3>Coming up<\/h3><div data-cal-note>/, f); assert.match(read(`frontend/${f}.html`), /js\/academic-calendar\.js/, f); }

// One button opens the details in place; only what changed is sent; no file and no reason is asked for.
{ const run = async (reply = {}, app = {}) => {
    const w = page('<div id="n"></div><div id="v"><p id="was">x</p></div><button id="b" disabled></button>'), calls = [], said = []; w.eval(read('frontend/js/profile-edit.js')); const q = (s) => w.document.querySelector(s);
    await w.AHProfileEdit.mount({ view: q('#v'), note: q('#n'), button: q('#b'), esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`), toast: (t) => said.push(t), reload: async () => {}, user: { id: 'u', email: 'a@b.test' }, phone: '08031112222', app: { id: 'a1', form_data: { firstName: 'Ada', surname: 'Eze <i>', ...app } },
      sb: { rpc: async (n, a) => { calls.push([n, a]); return { data: n === 'my_profile_changes' ? { open: true, whatsapp: '', requests: [], ...reply } : { saved: ['dob'], waiting: a.p_details?.surname ? ['surname'] : [] } }; } } }); return { q, w, calls, said }; };
  const { q, w, calls, said } = await run(); assert.ok(q('#was') && !q('form'), 'closed until the button is pressed'); q('#b').click(); assert.ok(q('#pfForm') && !q('#was') && q('#b').hidden);
  assert.equal(q('input[type=file]'), null); assert.doesNotMatch(q('#v').textContent, /ID card|certificate|proof/i); assert.equal(q('#pfForm i'), null, 'values stay text');
  assert.deepEqual([...w.document.querySelectorAll('.is-missing .in')].map((e) => e.name), ['dob', 'gender', 'address', 'state', 'education', 'occupation'], 'only what is missing is marked'); assert.equal(w.document.activeElement.name, 'dob');
  const send = async () => { q('#pfForm').dispatchEvent(new w.Event('submit', { cancelable: true })); await wait(); }; await send(); assert.match(q('.ih-err').textContent, /Nothing has changed/); assert.equal(calls.length, 1);
  q('#pf-dob').value = '2020-01-01'; await send(); assert.match(q('.ih-err').textContent, /at least 16/); q('#pf-dob').value = '2001-03-14'; q('#pf-surname').value = 'Obi'; await send(); assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1))), ['student_update_profile', { p_application: 'a1', p_details: { surname: 'Obi', dob: '2001-03-14' } }]); assert.match(said.at(-1), /Saved\. The registrar will check the change to your surname/);
  q('#pfClose').click(); assert.ok(q('#was') && !q('#b').hidden, 'Cancel puts the details back');
  const x = await run({ requests: [{ id: 'r', status: 'pending', changes: { surname: ['Eze', 'Obi'] }, created_at: day(0) }] }); assert.match(x.q('#n').textContent, /Waiting for the registrar[\s\S]*Obi/); x.q('#b').click(); assert.ok(x.q('#pf-surname').disabled && x.q('#pf-surname').value === 'Obi');
  const shut = await run({ open: false }); assert.ok(shut.q('#b').hidden); assert.match(shut.q('#n').textContent, /contact the training office/); }
console.log('v20.41 student portal: PASS');
