// V20.32: several calendars at once, extending or going on with a reason, and result slips without dates or status.
import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';
const read = (f) => readFileSync(f, 'utf8'), wait = (n = 20) => new Promise((r) => setTimeout(r, n));
const page = (h) => new JSDOM('<body>' + h + '</body>', { runScripts: 'outside-only', url: 'https://hub.example.test/' }).window;
const day = (n) => new Date(Date.now() + n * 864e5).toISOString();
const cal = (label, kind, a, b) => ({ calendar: { title: label, session_label: label, starts_on: day(a), ends_on: day(b), intake: label }, periods: [{ kind, title: kind + ' <i>x</i>', starts_at: day(a), ends_at: day(b) }] });
const two = { required: true, ...cal('September', 'results', -5, 5), calendars: [cal('September', 'results', -5, 5), cal('January', 'teaching', -2, 50)] };
{ const w = page('<div id="a"></div>'); w.eval(read('frontend/js/academic-calendar.js')); w.AHCalendar.notice({ sb: { rpc: async () => ({ data: two }) }, role: 'tutor', into: w.document.querySelector('#a') }); await wait();
  const t = w.document.querySelector('.cal-notes').textContent; assert.match(t, /September[\s\S]*January|January[\s\S]*September/, 'the notice names both intakes'); assert.equal(w.document.querySelectorAll('.cal-note').length, 2); assert.equal(w.document.querySelector('.cal-notes i'), null);
  const v = page(w.AHCalendar.timelines(two, 'tutor')); assert.equal(v.document.querySelectorAll('details.cal-more').length, 1, 'the second calendar is folded'); }

// The database refuses with the hint "calendar"; an administrator is asked once and the same request goes again.
{ const run = async (role, press, refusal = 'calendar') => {
    const w = page(''), calls = []; let open = false;
    const body = JSON.stringify({ code: 'P0001', hint: refusal, message: 'no', details: JSON.stringify({ kinds: ['results'], period: 'results', what: 'publishing <b>results</b>', from: day(0), to: null, intake: 'i1' }) });
    const res = (status, text) => ({ status, ok: status < 400, url: 'https://x.test/rest/v1/rpc/results_publish', clone() { return this; }, json: async () => JSON.parse(text) });
    w.fetch = async (u, o) => { calls.push(o && o.body); return open ? res(200, '1') : res(400, body); };
    w.eval(read('frontend/js/academic-calendar.js'));
    const rpc = []; w.AHCalendar.guard({ role, toast: () => {}, sb: { rpc: async (n, a) => { rpc.push([n, a]); open = true; return { data: { title: 'Results', starts_at: day(-1), ends_at: day(7) } }; } } });
    const both = Promise.all([w.fetch('https://x.test/rest/v1/rpc/results_publish', { method: 'POST', body: 'one' }), w.fetch('https://x.test/rest/v1/rpc/results_publish', { method: 'POST', body: 'two' })]); await wait();
    const m = w.document.querySelector('.mdl'), many = w.document.querySelectorAll('.mdl').length; if (m) { assert.equal(m.querySelector('p b'), null, 'text stays text'); press(m); }
    const r = await both; return { r: r.map((x) => x.status), calls, rpc, many }; };
  let x = await run('academic', (m) => m.querySelector('[data-ask=extend]').click()); assert.deepEqual(x.r, [200, 200]); assert.equal(x.many, 1, 'asked once for both'); assert.deepEqual(x.calls, ['one', 'two', 'one', 'two']); assert.equal(x.rpc[0][0], 'academic_calendar_extend'); assert.equal(x.rpc[0][1].p_intake, 'i1');
  x = await run('administrator', (m) => { m.querySelector('[data-ask=reason]').click(); assert.match(m.querySelector('#calAskE').textContent, /Say why/); m.querySelector('#calWhy').value = 'Late script'; m.querySelector('[data-ask=reason]').click(); }); assert.deepEqual(x.r, [200, 200]); assert.equal(JSON.stringify(x.rpc), JSON.stringify([['academic_calendar_override', { p_reason: 'Late script', p_minutes: 15 }]]));
  x = await run('administrator', (m) => m.querySelector('[data-ask=no]').click()); assert.deepEqual(x.r, [400, 400]); assert.equal(x.calls.length, 2);
  x = await run('exam_officer', () => assert.fail('only an administrator or coordinator is asked')); assert.deepEqual(x.r, [400, 400]);
  x = await run('administrator', () => assert.fail('other errors are left alone'), 'x'); assert.deepEqual(x.r, [400, 400]); }

// No result slip shows when it was published or printed, a status, or a signing date.
{ const w = page(''); for (const f of ['grading', 'exam-slip', 'full-result']) w.eval(read(`frontend/js/${f}.js`));
  const full = w.AHFullResult.html({ state: 'ready', reference: 'AHR-1', total: 1, average: 88, grade: 'Distinction', published_at: '2026-12-28', bands: [{ name: 'Distinction', min: 70, pass: true }, { name: 'Fail', min: 0, pass: false }], student: { name: 'A' }, institution: {}, signatory: { name: 'Cole', title: 'Academic Coordinator', signed_at: '2026-12-27' }, courses: [{ name: 'Revit', code: 'R', attendance: 36, ca: 25, exams: 27, total: 88, grade: 'Distinction' }] });
  const one = w.AHExamSlip.html({ title: 'CAD', submitted_at: '2026-12-20', result: { slip_ref: 'S1', score: 5, max_score: 10, published_at: '2026-12-28' } }, { name: 'A', institution: {} });
  for (const h of [full, one]) assert.doesNotMatch(h, /Published|Printed|Status|Signed|2[78] Dec/, 'no date or status'); assert.match(full, />Distinction<\/td>/); assert.match(full, /Cole/);
  const pdf = read('supabase/functions/student-document/index.ts'); assert.doesNotMatch(pdf, /(COMPLETE|PARTIAL) PUBLISHED RESULTS/); assert.match(pdf, /key !== "result_statement"\) d\.write\(`Date:/); }
console.log('PASS calendars for each intake, going on outside them, and slips without dates');
