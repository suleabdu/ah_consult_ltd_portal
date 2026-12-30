// V20.20: score limits and grades set by the administrator: one shared file, the settings form, templates and the result page.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
for (const [p, after] of [['portal', 'portal-core'], ['tutor', 'portal-core'], ['apply', 'full-result'], ['admin-dashboard', 'results-sheet']]) { const h = read(`frontend/${p}.html`); assert.ok(h.indexOf('/js/grading.js') > 0 && h.indexOf('/js/grading.js') < h.indexOf(`/js/${after}.js`), p); }
// No screen keeps its own copy of the limits or grades.
for (const f of ['portal-core', 'full-result', 'pages/tutor', 'pages/portal', 'admin/results']) assert.ok(!/Distinction|0–40|out of 40/.test(read(`frontend/js/${f}.js`)), f);
const dom = new JSDOM('<body><main></main></body>', { runScripts: 'outside-only', url: 'https://example.test/' }), w = dom.window, d = w.document, G = (w.eval(read('frontend/js/grading.js')), w.AHGrading);
assert.equal(G.key(), 'Distinction 70 and above · Credit 60 to 69 · Pass 50 to 59 · Fail below 50'); assert.deepEqual(['Distinction', 'Credit', 'Pass', 'Fail', 'Absent', 'Other'].map((n) => G.tone(n)), ['ok', 'info', 'wait', 'bad', 'none', 'info']);
assert.deepEqual([100, 70, 69, 50, 49, 0].map((n) => G.band(n)), ['Distinction', 'Distinction', 'Credit', 'Pass', 'Fail', 'Fail']);
const mine = { id: 2, attendance: 20, ca: 30, exams: 50, bands: [{ name: 'A', min: 80, pass: true }, { name: 'B', min: 79, pass: true }, { name: 'F', min: 0, pass: false }], older: { 1: { ...G.STANDARD, id: 1 } } };
await G.load({ rpc: async () => ({ error: { message: 'offline' } }) }); assert.equal(G.of().attendance, 40, 'a failed read keeps the known rules');
await G.load({ rpc: async () => ({ data: mine }) }); assert.equal(G.of().exams, 50); assert.equal(G.of(1).attendance, 40, 'an older result keeps its own limits'); assert.equal(G.key(), 'A 80 and above · B 79 · F below 79'); assert.equal(G.tone('Credit'), 'info');

// Templates carry the limits; one made under older rules is refused.
w.eval(read('frontend/js/results-sheet.js')); const T = w.AHResultsSheet;
T.checkLimits(['Student ID', 'Attendance (20)', 'CA (30)', 'Exams (50)']);
assert.throws(() => T.checkLimits(['Student ID', 'Attendance (40)', 'CA (30)', 'Exams (30)']), /before the (score limits|assessments) changed.*Attendance 20, CA 30 and Exams 50|Attendance 20, CA 30 and Exams 50/); assert.throws(() => T.checkLimits(['Attendance', 'CA', 'Exams']), /Download the template again/);

// The settings form: checks first, asks once, then saves.
w.eval(read('frontend/js/admin/grading.js')); const main = d.querySelector('main'), calls = [], said = [], asked = []; let answer = true; w.confirm = (m) => { asked.push(m); return answer; };
const sb = { from: () => ({ select: () => ({ order: async () => ({ data: [] }), then: (f) => f({ data: [] }) }) }), rpc: async (n, a) => { calls.push([n, a && a.p_save, a && JSON.parse(JSON.stringify(a.p_rules))]); return n === 'grading_rules' ? { data: mine } : a.p_save ? { data: { saved: true, rules: { ...mine, id: 3, attendance: 30, exams: 40 } } } : { data: { changed: true, marks_converted: 1, drafts: 4, published_kept: 2 } }; } }, wait = () => new Promise((r) => setTimeout(r, 5));
main.innerHTML = w.AHAdminGrading.view(); w.AHAdminGrading.mount({ root: main, sb, esc: (s) => String(s ?? '').replace(/</g, '&lt;').replace(/"/g, '&quot;'), toast: (m) => said.push(m) }); await wait();
const f = d.getElementById('grForm'), set = (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); }, submit = async () => { f.dispatchEvent(new w.Event('submit', { cancelable: true })); await wait(); }, err = () => d.getElementById('grErr').textContent, part = (i, k = 'max') => d.querySelectorAll('#grParts li')[i].querySelector(`[data-k=${k}]`);
assert.equal(f.hidden, false); set(part(0), '30'); assert.match(d.getElementById('grSum').textContent, /110 of 100/); await submit(); assert.match(err(), /add up to 110/); assert.equal(calls.length, 1, 'nothing is sent while the rules are wrong');
set(part(2), '40'); d.getElementById('grAdd').click(); await submit(); assert.match(err(), /Grade 3 needs a name/); let li = d.querySelectorAll('#grBands li')[2]; assert.equal(li.querySelector('[data-k=pass]').checked, true); set(li.querySelector('[data-k=name]'), 'b'); set(li.querySelector('[data-k=min]'), '50'); await submit(); assert.match(err(), /there twice/);
set(li.querySelector('[data-k=name]'), 'C <i>'); assert.match(d.getElementById('grKey').textContent, /C <i> 50 to 78/); assert.equal(d.querySelector('#grKey i'), null); answer = false; await submit(); assert.equal(calls.filter((c) => c[1]).length, 0, 'Cancel saves nothing'); assert.match(asked[0], /1 unpublished result already has marks[\s\S]*2 published results stay as published/);
answer = true; await submit(); const sent = calls.at(-1); assert.deepEqual([sent[1], sent[2].parts[0].max, sent[2].bands.length, sent[2].bands[2].min], [true, 30, 4, 50]); assert.equal(G.of().id, 3); assert.match(said.at(-1), /saved/);
d.getElementById('grStd').click(); assert.equal(part(0).value, '40'); d.getElementById('grUndo').click(); assert.equal(part(0).value, '30');
w.close(); console.log('V20.20 grading rules tests: passed');
