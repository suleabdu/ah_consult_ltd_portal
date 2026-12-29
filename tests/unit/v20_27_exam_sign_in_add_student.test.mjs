// V20.27: exam sign-in with the Student Portal password and a signed pass, only admitted students as candidates, and adding one student; run for real against stand-ins.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { timingSafeEqual as same } from 'node:crypto';
import { transformSync } from 'esbuild';
import { JSDOM } from 'jsdom';
import * as tidy from '../../supabase/functions/_shared/tidy.ts';
const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const load = (file, given) => { let handler; const js = transformSync(read(file), { loader: 'ts' }).code.replace(/^import .*$/gm, ''); given.Deno = { env: { get: () => 'test-key' }, serve: (h) => { handler = h; } }; given.json = (b, status = 200) => ({ status, body: JSON.parse(JSON.stringify(b)) }); given.safe = (f) => f; new Function(...Object.keys(given), js)(...Object.values(given)); return handler; };

// ---- exam-portal ----
{
  let me = null, calls = [], refuse = false; const reg = [{ email: 'ada@example.test', candidate_ref: 'S1' }];
  const chain = (data) => { const q = { select: () => q, insert: () => q, eq: () => q, in: () => q, order: () => q, limit: () => q, maybeSingle: async () => ({ data, error: null }), single: async () => ({ data: { id: 'c', enrolment: 'enrolled', student_id: 'S1' }, error: null }) }; return q; };
  const rpc = async (f, a) => { calls.push([f, a]);
    if (f === 'portal_exam_credential') return { data: a.p_secret === 'My  own pass ' ? { ref: 'S1' } : a.p_secret === 'S1' ? { needs: 'password' } : null, error: null };
    if (f === 'portal_exam_candidate_exams') return { data: { name: 'Ada', candidate_ref: a.p_ref, exams: [{ id: 'x' }] }, error: null };
    if (f === 'portal_exam_candidate_precheck') return { data: refuse ? { action: 'refuse', problem: 'not_on_course', message: 'Ada is not on this course.' } : { action: 'link' }, error: null };
    return { data: true, error: null }; };
  const handler = load('supabase/functions/exam-portal/index.ts', { admin: () => ({ rpc, from: () => chain(reg.find((r) => r.email === me?.email) || null) }), clientIp: () => '1', timingSafeEqual: (a, b) => a.length === b.length && same(Buffer.from(a), Buffer.from(b)), userClient: () => ({ rpc, from: () => chain(null) }), userFrom: async () => me });
  const send = (b) => handler(new Request('https://x.test/', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }));
  let r = await send({ action: 'login', email: 'Ada@example.test', id: 'S1' }); assert.equal(r.status, 401); assert.match(r.body.error, /chose your own Student Portal password/);
  r = await send({ action: 'login', email: 'ada@example.test', id: 'wrong' }); assert.equal(r.status, 401); assert.ok(!r.body.pass);
  r = await send({ action: 'login', email: 'ada@example.test', id: 'My  own pass ' }); assert.equal(r.status, 200, 'the password is used exactly as typed: ' + JSON.stringify(r.body)); assert.ok(!JSON.stringify(r.body).includes('own pass'));
  const pass = r.body.pass; calls = []; r = await send({ action: 'login', pass }); assert.equal(r.status, 200); assert.ok(!calls.some((c) => c[0] === 'portal_exam_credential' || /exam-login:email/.test(c[1].p_key)), 'a pass needs no password and is not counted as a try'); assert.equal(calls.find((c) => c[0] === 'portal_exam_candidate_exams')[1].p_ref, 'S1');
  for (const bad of [pass.slice(0, -1) + (pass.endsWith('0') ? '1' : '0'), 'A' + pass, 'x.y']) { r = await send({ action: 'login', pass: bad, email: 'ada@example.test', id: 'My  own pass ' }); assert.equal(r.status, 401, 'a changed pass is refused'); assert.equal(r.body.code, 'SIGN_IN_AGAIN'); }
  const real = Date.now; Date.now = () => real() + 13 * 3600e3; r = await send({ action: 'login', pass }); Date.now = real; assert.equal(r.body.code, 'SIGN_IN_AGAIN', 'a pass runs out');
  assert.equal((await send({ action: 'pass' })).status, 401); me = { id: 'u1', email: 'ada@example.test' }; r = await send({ action: 'pass' }); assert.equal(r.body.ref, 'S1'); assert.equal((await send({ action: 'login', pass: r.body.pass })).status, 200, 'the portal hands over a working pass');
  me = { id: 'u2', email: 'other@example.test' }; assert.equal((await send({ action: 'pass' })).status, 404);
  const add = { action: 'add_candidates', exam_id: '00000000-0000-4000-8000-000000000001', candidates: [{ name: 'Ada Bello', email: 'ada@example.test', ref: 'S1' }] };
  assert.equal((await send(add)).body.results[0].ok, true); refuse = true; const no = (await send(add)).body.results[0]; assert.deepEqual([no.ok, no.problem, no.error], [false, 'not_on_course', 'Ada is not on this course.']);
}

// ---- admin-bulk-import: add_student ----
{
  let known = null, apps = [], hit = [], saveErr = null; const log = [];
  const from = (t) => { const q = { select: () => q, eq: () => q, ilike: () => q, not: () => q, limit: async () => ({ data: apps, error: null }), maybeSingle: async () => ({ data: t === 'profiles' ? known : log.includes('staffcheck') && t === 'staff' && known ? null : t === 'staff' && !known ? { role: 'registrar', status: 'approved' } : t === 'staff' ? { role: 'registrar', status: 'approved' } : null, error: null }) }; return q; };
  const users = { createUser: async (u) => { log.push(['create', u.email]); return { data: { user: { id: 'new' } }, error: null }; }, deleteUser: async (id) => { log.push(['delete', id]); return {}; }, updateUserById: async (id, x) => { log.push(['password', id, x.password]); return { error: null }; }, getUserById: async () => ({ data: { user: {} } }) };
  const db = { from, auth: { admin: users }, rpc: async (f, a) => { log.push([f, a]); return f === 'price_courses' ? { data: a.p_courses.includes('NOPE') ? { ok: false, reason: 'NOPE is not open.' } : { ok: true, total: 100, lines: [] }, error: null } : f === 'bulk_registration_matches' ? { data: hit, error: null } : f === 'office_add_student' ? (saveErr ? { data: null, error: { message: saveErr } } : { data: { application_id: 'a1', student_id: 'S9', admitted: true, total: 100 }, error: null }) : { data: true, error: null }; } };
  const handler = load('supabase/functions/admin-bulk-import/index.ts', { admin: () => db, userFrom: async () => ({ id: 'me' }), prepareIssuedDocuments: async () => null, ...tidy });
  const student = { first_name: 'Musa', surname: 'Bello', email: 'Musa@example.test', phone: '08011112222', intake_id: '00000000-0000-4000-8000-000000000001', courses: ['CAD-B'], payment: { state: 'owes' }, admit: true };
  const send = (s, more = {}) => handler({ method: 'POST', json: async () => ({ action: 'add_student', student: { ...student, ...s }, ...more }) });
  for (const [bad, say] of [[{ email: 'x' }, /email/], [{ courses: [] }, /course/], [{ payment: {} }, /Paid, Waived or Owes/], [{ phone: 'abc' }, /phone/], [{ courses: ['NOPE'] }, /not open/], [{ dob: '31/02/2001' }, /not a real date/]]) assert.match((await send(bad)).body.error, say);
  assert.ok(!log.some((x) => x[0] === 'create'), 'nothing is created from wrong details');
  hit = [{ kind: 'confirm', reason: 'Same phone as Ngozi.' }]; let r = (await send({})).body; assert.deepEqual(r, { status: 'review', warning: 'Same phone as Ngozi.' }); assert.ok(!log.some((x) => x[0] === 'create'));
  r = (await send({}, { confirmed: 'Same phone as Ngozi.' })).body; assert.equal(r.status, 'saved'); assert.equal(r.student_id, 'S9'); assert.ok(log.some((x) => x[0] === 'create' && x[1] === 'musa@example.test'));
  hit = []; r = (await send({ email: ' Musa@gmial.com ', phone: '+234 801 111 2222', dob: '21st September 2001', package: 'FULL', extra: ['X-1'] })).body; assert.equal(r.status, 'review'); assert.match(r.warning, /Did they mean gmail\.com\?/);
  log.length = 0; r = (await send({ email: ' Musa@gmial.com ', phone: '+234 801 111 2222', dob: '21st September 2001', package: 'FULL', extra: ['X-1'] }, { confirmed: r.warning })).body; const kept = log.find((x) => x[0] === 'office_add_student')[1].p_data; assert.deepEqual([kept.phone, kept.dob, kept.package, kept.extra], ['08011112222', '2001-09-21', 'FULL', ['X-1']], 'stored clean, with the package and the extra course');
  hit = [{ kind: 'block', reason: 'Same person as Ada.' }]; assert.equal((await send({}, { confirmed: 'Same person as Ada.' })).status, 409, 'a certain duplicate cannot be confirmed away');
  hit = []; saveErr = 'ERROR: This payment reference has already been used.'; r = await send({}); assert.match(r.body.error, /^This payment reference/); assert.deepEqual(log.at(-1), ['delete', 'new'], 'a new account is removed again when saving fails');
}

// ---- the exam sign-in page keeps the pass, never the password ----
{
  const go = async (setup, reply) => { const w = new JSDOM(read('frontend/exams.html').replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'outside-only', url: 'https://example.test/exams', pretendToBeVisual: true }).window, sent = []; w.APPLY_CONFIG = { SUPABASE_URL: 'https://mock', SUPABASE_ANON_KEY: 'k' };
    w.fetch = async (u, o) => { const b = JSON.parse(o.body); sent.push(b); const x = reply(b); return { ok: !x.error, status: x.error ? 401 : 200, json: async () => x, text: async () => JSON.stringify(x) }; }; setup(w); w.eval(read('frontend/js/pages/exams.js')); await new Promise((r) => setTimeout(r, 60)); return { w, d: w.document, sent }; };
  const exams = [{ id: 'one', title: 'Drawing', status: 'published', attempt_status: null, not_eligible: 'not on this course', duration_minutes: 30 }], ok = (b) => (b.action === 'login' ? { name: 'Ada', candidate_ref: 'S1', pass: 'PASS', server_now: new Date().toISOString(), exams } : { error: 'x' });
  let p = await go(() => {}, ok); assert.match(p.d.body.textContent, /unless you chose your own password/); p.d.querySelector('#exEmail').value = 'ada@example.test'; p.d.querySelector('#exId').value = 'my secret '; p.d.querySelector('#exGo').click(); await new Promise((r) => setTimeout(r, 60));
  const mine = p.sent.filter((b) => b.action === 'login'); assert.equal(mine[0].id, 'my secret '); assert.ok(!JSON.stringify({ ...p.w.sessionStorage, ...p.w.localStorage }).includes('my secret')); assert.match(JSON.stringify({ ...p.w.sessionStorage }), /PASS/);
  assert.match(p.d.body.textContent, /you are not on this course/); assert.equal(p.d.querySelector('[data-start]'), null, 'an exam the student may not sit has no start button'); p.w.close();
  p = await go((w) => w.sessionStorage.setItem('ahExamHandoff', JSON.stringify({ email: 'ada@example.test', id: 'S1', pass: 'PASS', t: Date.now() })), ok); assert.ok(!p.d.querySelector('#exId'), 'coming from the Student Portal nothing is typed'); assert.equal(p.sent.find((b) => b.action === 'login').pass, 'PASS'); assert.equal(p.w.sessionStorage.getItem('ahExamHandoff'), null); p.w.close();
  p = await go((w) => w.sessionStorage.setItem('ahExamHandoff', JSON.stringify({ email: 'ada@example.test', id: 'S1', pass: 'OLD', t: Date.now() })), () => ({ error: 'Please sign in again.', code: 'SIGN_IN_AGAIN' })); assert.ok(p.d.querySelector('#exId')); assert.match(p.d.body.textContent, /Please sign in again/); p.w.close();
}
// ---- the student list: three roles, one recorded way out, and a real spreadsheet ----
{
  const w = new JSDOM('<main></main>', { runScripts: 'outside-only' }).window; w.eval(read('frontend/js/admin/student-list.js')); w.eval(read('frontend/js/results-sheet.js'));
  const make = (role) => w.AHAdminStudentList.make({ D: { apps: [{ id: 'a' }], intakes: [], courses: [] }, me: { role }, esc: (x) => x, stat: () => ['x', 'Submitted'] });
  for (const [role, may] of Object.entries({ administrator: true, registrar: true, academic: true, finance: false, viewer: false, hr: false })) assert.equal(make(role).may, may, role);
  const got = { by: 'Grace', at: '2026-12-27T10:00:00Z', reason: 'Class list', intake: 'All', course: 'All', record: 7, rows: [{ id: 'a', student_id: 'S1', name: '=1+1', fee: 100, owed: 40, answers: [{ id: 'q', label: 'Laptop?', value: 'Yes' }] }] };
  const s = make('registrar').sheet(got, { scope: 'registered', contacts: false }); assert.ok(!s.heads.includes('Email') && !s.heads.includes('Phone') && s.heads.includes('Still owed (₦)')); assert.ok(s.about.includes('Downloaded by: Grace') && s.about.includes('Activity log record: 7'));
  const all = make('registrar').sheet(got, { scope: 'all', contacts: true }); assert.ok(all.heads.includes('Email') && all.heads.includes('Laptop?') && all.rows[0].includes('Yes')); assert.equal(all.heads.length, all.rows[0].length);
  const apps = read('frontend/js/admin/applications.js'); assert.ok(!/text\/csv|createObjectURL/.test(apps), 'the page cannot make the list by itself');
}
console.log('PASS V20.27: exam sign-in, candidates and adding a student');
