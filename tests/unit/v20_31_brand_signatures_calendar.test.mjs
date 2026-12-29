import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8'), wait = (n = 20) => new Promise((r) => setTimeout(r, n));
const page = (html = '<main id="m"></main>', url = 'https://hub.example.test/') => new JSDOM(html, { runScripts: 'outside-only', url }).window;

// Grades carry a letter: the one that was set, or A, B, C… in order.
{ const w = page(); w.eval(read('frontend/js/grading.js')); const b = [{ name: 'Distinction', min: 70, pass: true }, { name: 'Credit', min: 60, pass: true }, { name: 'Fail', min: 0, pass: false }];
  assert.equal(w.AHGrading.letter('Distinction', b), 'A'); assert.equal(w.AHGrading.letter('Credit', b), 'B'); assert.equal(w.AHGrading.letter('Credit', [{ ...b[0] }, { ...b[1], letter: 'B+' }, b[2]]), 'B+'); }

// Clear or move marks: a reason is needed, and the right call is made.
{ const w = page(), calls = [], said = []; let done = 0; w.eval(read('frontend/js/grading.js')); w.eval(read('frontend/js/results-sheet.js'));
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`), modal = (h) => { const d = w.document.createElement('div'); d.className = 'mdl'; d.innerHTML = '<div class="mbox">' + h + '</div>'; w.document.body.appendChild(d); return d; };
  const sb = { rpc: async (n, a) => { calls.push([n, a]); return { data: n === 'results_move_targets' ? [{ code: 'REV-B', name: 'Revit <i>', level: 'Beginner' }] : true }; } }, q = (s) => w.document.querySelector(s);
  const go = async () => { w.AHResultsSheet.putRight({ sb, esc, toast: (t) => said.push(t), modal, done: () => done++ }, { application_id: 'a1', course_code: 'CAD-B', name: 'Eze <b>', course: 'AutoCAD', attendance: 30, ca: 20, exams: 25 }); await wait(); };
  await go(); assert.equal(q('.mdl i'), null, 'names stay text'); q('#prGo').click(); await wait(); assert.ok(!calls.some((c) => c[0] !== 'results_move_targets'), 'no reason, nothing sent');
  q('#prWhy').value = 'Wrong course'; q('#prGo').click(); await wait(); assert.deepEqual([calls.at(-1)[0], calls.at(-1)[1].p_course, calls.at(-1)[1].p_reason], ['results_clear', 'CAD-B', 'Wrong course']); assert.equal(done, 1);
  await go(); q('#prWhat').value = 'REV-B'; q('#prWhat').dispatchEvent(new w.Event('change')); q('#prWhy').value = 'Wrong course'; q('#prGo').click(); await wait(); assert.deepEqual([calls.at(-1)[0], calls.at(-1)[1].p_from, calls.at(-1)[1].p_to], ['results_move', 'CAD-B', 'REV-B']); }

// Without a published calendar staff are told; students and visitors are not.
{ const show = async (role, data) => { const w = page('<div id="a"></div>'); w.eval(read('frontend/js/academic-calendar.js')); w.AHCalendar.banner({ sb: { rpc: async () => ({ data }) }, role, into: w.document.querySelector('#a'), href: '#calendar' }); await wait(); const b = w.document.querySelector('.cal-bar'); return b && !b.hidden ? b.textContent : ''; }, none = { required: true, calendar: null, periods: [] };
  assert.match(await show('academic', none), /until you publish one/); assert.match(await show('tutor', none), /until the Academic Coordinator publishes one/); assert.equal(await show('student', none), ''); assert.equal(await show('public', none), ''); assert.equal(await show('tutor', { ...none, required: false }), ''); }

// The QR code opens Verify document, which checks at once and shows details as text.
{ const html = read('frontend/verify-document.html'), js = read('frontend/js/pages/verify-document.js'), run = async (q, reply, ok = true) => { const w = page(html.replace(/<script[\s\S]*?<\/script>/g, ''), 'https://hub.example.test/verify-document' + q), sent = []; w.APPLY_CONFIG = { SUPABASE_URL: 'https://x.test/', SUPABASE_ANON_KEY: 'k' }; w.fetch = async (u, o) => { sent.push([u, JSON.parse(o.body).p_code]); return { ok, json: async () => reply }; }; w.eval(js); await wait(); return { sent, found: w.document.querySelector('#found') }; };
  let r = await run('?ref=AHR-1', { valid: true, kind: 'Student result', name: 'A. <b>x</b>', courses: [{ course: 'Revit', score: 70, grade: 'A' }] }); assert.deepEqual(r.sent, [['https://x.test/rest/v1/rpc/verify_document_code', 'AHR-1']]); assert.match(r.found.textContent, /Genuine document/); assert.equal(r.found.querySelector('b'), null);
  r = await run('?id=zz', { valid: false, reason: 'Withdrawn.' }); assert.match(r.found.textContent, /could not be confirmed[\s\S]*Withdrawn/); r = await run('', {}); assert.equal(r.sent.length, 0); r = await run('?ref=q', {}, false); assert.match(r.found.textContent, /could not be done/); }

// The logo is readable on the dark top bar, and the staff signature is private to its owner.
for (const f of ['frontend/admin-dashboard.html', 'frontend/js/portal-core.js', 'frontend/apply.html']) assert.doesNotMatch(read(f), /class="top"[^\n]*brand\/mark\.svg/, f + ' uses the light logo on its dark bar');
for (const f of ['mark.svg', 'mark-light.svg', 'logo.svg', 'hub-logo.svg']) assert.ok(existsSync(new URL('../../frontend/assets/brand/' + f, import.meta.url)), f);
assert.match(read('supabase/migrations/116_brand_signatures_certificate.sql'), /alter table public\.staff_signatures enable row level security/);
assert.match(read('frontend/js/pages/admin-dashboard.js'), /AHSignature\?\.start\(/);
// Whole fonts, and no large PNG: the Supabase runtime cannot shrink fonts (Math.LN2 reads 0 there) and stops a slow function.
for (const f of ['brand', 'certificate']) assert.doesNotMatch(read(`supabase/functions/_shared/${f}.ts`), /subset: true/, f);
assert.doesNotMatch(read('supabase/functions/_shared/certificate-assets.ts'), /"iVBOR/);
console.log('PASS brand, signatures, certificate, calendar notice and marks correction');
