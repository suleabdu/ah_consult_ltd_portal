// V20.47: the heading of a result (session and programme), the signature above the closing line, and the programme name on the pages.
import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const w = new JSDOM('<body><i data-programme>Before</i></body>', { runScripts: 'outside-only', url: 'https://hub.example.test/' }).window;
w.APPLY_CONFIG = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'k' }; w.fetch = () => new Promise(() => {});
w.localStorage.setItem('ahct_site', JSON.stringify({ t: Date.now(), v: { branding: { programme: 'AH <b>Design</b>' } } }));
for (const f of ['grading', 'exam-slip', 'full-result', 'theme']) w.eval(read(`frontend/js/${f}.js`));
await new Promise((ok) => setTimeout(ok, 30));
assert.equal(w.document.querySelector('[data-programme]').textContent, 'AH <b>Design</b>', 'the saved name is painted as plain text');
assert.match(w.AHProgramme(), /&lt;b&gt;Design/); w.SITE = {}; assert.match(w.AHProgramme(), />AH CAD Training Programs</, 'a standard name while nothing is saved');
const base = { state: 'ready', session: '2026/2027 Session', reference: 'AHR-1', total: 1, published: 1, average: 88, grade: 'Distinction', bands: [{ name: 'Distinction', min: 70, pass: true }, { name: 'Fail', min: 0, pass: false }], institution: { programme_name: 'AH CAD Training Programs' }, student: { name: 'A' }, signatory: { name: 'Cole <i>C', title: 'Academic Coordinator', image: '' }, courses: [{ name: 'AutoCAD', code: 'C1', ready: true, source: 'course', attendance: 36, ca: 25, exams: 27, total: 88, grade: 'Distinction' }] };
const page = (d) => { const e = w.document.createElement('div'); e.innerHTML = w.AHFullResult.html(d); return e; };
const e = page(base); assert.deepEqual([...e.querySelector('.ex-slip-titles').children].map((x) => x.textContent), ['Student Result', '2026/2027 Session', 'AH CAD Training Programs']);
const kids = [...e.querySelector('.ex-slip').children].map((x) => x.className); assert.equal(kids.indexOf('frs-end'), kids.length - 2, 'the signature stands between the grades and the closing line'); assert.ok(!e.querySelector('footer .frs-sign') && e.querySelector('.frs-end [data-frs-qr]')); assert.equal(e.querySelector('.frs-sign b').textContent, 'Cole <i>C');
assert.equal(page({ ...base, session: undefined, institution: {} }).querySelector('.ex-slip-titles').children.length, 1, 'an answer kept from an earlier version has the heading alone');
assert.match(w.AHFullResult.summary(base), /2026\/2027 Session · AH CAD Training Programs/);
const doc = read('supabase/functions/student-document/index.ts'); assert.match(doc, /\.\.\.names,\.\.\.session\]\.join/, 'a corrected session gives a new copy'); assert.match(doc, /nameMark\(signedBy\),\.\.\.await sessionMark\(\)\]\.join/); assert.match(read('frontend/student-hub.html'), /data-programme/);
assert.match(read('supabase/migrations/142_programme_and_session.sql'), /interval '30 days'/);
console.log('PASS v20.47 programme and session');
