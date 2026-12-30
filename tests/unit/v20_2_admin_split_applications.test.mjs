// V20.2 admin dashboard split, area 22: Applications. Covers the list, filters, export, the details window with its
// payment and admission decisions, every bulk action, and that a registrar's real dashboard still opens on submitted forms.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html'), dash = read('frontend/js/pages/admin-dashboard.js'), src = read('frontend/js/admin/applications.js');
const J = v => JSON.parse(JSON.stringify(v)), wait = ms => new Promise(r => setTimeout(r, ms)), tick = async () => { for (let i = 0; i < 6; i++) await wait(1); };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const at = html.indexOf('<script src="/js/admin/applications.js?v='); assert.ok(at > -1 && at < html.indexOf('/js/pages/admin-dashboard.js'), 'loads before the dashboard');
assert.ok(dash.includes("V.apps=()=>applicationsPage?applicationsPage.view('apps'):"), 'has a fallback'); assert.ok(dash.includes("if((view==='apps'||view==='students')&&applicationsPage)applicationsPage.wire(M);"));
for (const gone of ['admin_set_admission', 'admin_archive_application', 'activate_students', 'applications.csv', 'runBulk']) assert.ok(!dash.includes(gone), 'dashboard no longer contains ' + gone);

const app = (id, o = {}) => ({ id, n: 'Name ' + id, status: 'submitted', admission_decision: 'pending', pay_reference: 'R-' + id, total_ngn: 100, created_at: '2026-01-01', intake_id: 'i1', application_courses: [{ course_code: 'C1' }], form_data: {}, ...o });
const LIST = () => [app('a1', { n: 'Ada <b>', profiles: { email: 'ada@x' } }), app('a2', { n: 'Bola', admission_decision: 'approved', student_id: 'S2', application_courses: [{ course_code: 'C2' }] }), app('a3', { n: 'Chi', status: 'pending_payment', payment_claimed_at: '2026-01-01', intake_id: 'i2' })];
function setup({ role = 'administrator', apps = LIST(), note = 'A good long reason', ok = true, prompt = null, refuse = {}, rpcData = null, view = 'apps', info = [], clear = null } = {}) {
  const w = new JSDOM('<!doctype html><main id="main"></main>', { runScripts: 'outside-only' }).window, M = w.document.getElementById('main'), isAdmin = role === 'administrator';
  const log = { records: [], calls: [], toasts: [], del: [], confirms: [], loads: 0, activated: 0, csv: '' };
  w.confirm = q => { log.confirms.push(q); return ok; }; w.prompt = () => prompt; w.Blob = class { constructor(p) { log.csv = p.join(''); } }; w.URL.createObjectURL = () => 'blob:x'; w.HTMLAnchorElement.prototype.click = () => {};
  w.eval(src); let page; const D = { apps, courses: [{ code: 'C1', name: 'CAD', category: 'Design' }, { code: 'C2', name: 'BIM', category: 'Design' }], intakes: [{ id: 'i1', label: 'Jan' }, { id: 'i2', label: 'May' }] };
  const send = async (n, a) => { if (n === 'admin_students_overview') return { error: null, data: info }; if (n === 'applicants_clearing') return { error: null, data: clear }; if (a.kind === 'files') { log.files = (log.files || 0) + 1; return { error: null }; } log.calls.push([n, J(a)]); const why = refuse[a.p_app || a.id || a.p_application] || refuse[n]; return { error: why ? { message: why } : null, data: rpcData }; };
  const draw = () => { M.innerHTML = page.view(view); page.wire(M); };
  const can = k => isAdmin || (role === 'registrar' && k === 'adm') || (role === 'finance' && k === 'pay');
  page = w.AHAdminApplications.make({ D, me: { role }, isAdmin, can, L: { people: 'Applications', person: 'Applicant', intakes: 'Start dates', intake: 'Start date', courses: 'Courses' }, ROLES: { viewer: 'Viewer' }, esc, name: a => a.n, naira: n => 'N' + n, day: x => x, pill: a => `<i>${a.id}</i>`,
    stat: a => ['x', a.admission_decision === 'approved' ? 'Admitted' : a.status === 'pending_payment' ? 'Verify payment' : 'Submitted'], live: () => D.apps.filter(a => !a.admin_archived_at), submitted: a => a.status === 'submitted',
    tbl: (h, r, c = '') => `<table class="${c}"><tbody>${r.join('')}</tbody></table>`, trow: (h, c, attr = '') => `<tr ${attr}>${c.map(x => `<td>${x}</td>`).join('')}</tr>`, toast: (m, bad) => log.toasts.push([m, !!bad]), askNote: async () => note,
    modal: h => { const m = w.document.createElement('div'); m.className = 'mdl'; m.innerHTML = h; w.document.body.append(m); return m; }, api: async (n, a) => { const r = await send(n, a); if (r.error) throw new Error(r.error.message); },
    record: id => log.records.push(id), sb: { from: () => ({ select: async () => ({ data: [{ application_id: 'z1', reason: 'Duplicate <i>' }] }) }), rpc: send, functions: { invoke: async (f, o) => { log.activated++; assert.deepEqual([f, J(o)], ['exam-portal', { body: { action: 'activate_students' } }]); } }, storage: { from: () => ({ createSignedUrl: async () => ({ data: null }) }) } },
    delDialog: (...a) => log.del.push(a), load: async () => { log.loads++; }, render: draw });
  draw();
  const q = s => M.querySelector(s), ids = () => [...M.querySelectorAll('tr.cl')].map(r => r.dataset.id), set = (s, v) => { q(s).value = v; q(s).onchange({ target: q(s) }); };
  return { w, M, D, page, draw, log, q, ids, set, box: () => w.document.querySelector('.mdl'), open: async id => { q(`tr[data-id="${id}"]`).click(); await tick(); }, tickBox: id => q(`[data-app-select="${id}"]`).click(), bulk: async action => { q('#bulkAction').value = action; q('#runBulk').click(); await tick(); } };
}

// ---------- list, filters, search, export ----------
let t = setup(); assert.deepEqual(t.ids(), ['a1', 'a3'], 'only people not admitted yet'); assert.ok(t.M.innerHTML.includes('Ada &lt;b&gt;'));
t.q('[data-perm-del="a1"]').click(); assert.deepEqual(t.log.del, [['application', 'a1']], 'deleting goes through the protected dialog'); assert.equal(t.box(), null, 'and does not also open the record');
t.set('#fi', 'i2'); assert.deepEqual(t.ids(), ['a3']); t.set('#fi', ''); t.set('#fc', 'C2'); assert.deepEqual(t.ids(), []); t.set('#fc', '');
t.q('#fq').value = 'ADA@'; t.q('#fq').oninput({ target: t.q('#fq') }); await wait(230); assert.deepEqual(t.ids(), ['a1']); assert.equal(t.w.document.activeElement.id, 'fq', 'typing can continue');
t.page.filterBy('Submitted'); assert.match(t.page.view('apps'), /<option selected>Submitted/);
t = setup({ role: 'viewer' }); assert.equal(t.q('[data-perm-del]'), null); assert.deepEqual([...t.q('#bulkAction').options].map(o => o.value), ['']);
assert.deepEqual([...setup({ role: 'registrar' }).q('#bulkAction').options].map(o => o.value), ['', 'approved', 'rejected'], 'a registrar cannot bulk delete'); assert.deepEqual([...setup({ role: 'registrar', view: 'students' }).q('#bulkAction').options].map(o => o.value), ['', 'letter', 'results', 'transcript', 'certificate']); assert.deepEqual([...setup({ view: 'students' }).q('#bulkAction').options].map(o => o.value), ['', 'letter'], 'students are never deleted from the list');
assert.equal(setup({ role: 'finance' }).q('#csv,#slOpen'), null, 'V20.27: the list leaves only through the recorded download');

// ---------- Students ----------
const STUDENTS = () => [...LIST(), app('b1', { n: 'Dan', admission_decision: 'approved', student_id: 'S9', package_code: 'FULL' })], INFO = [{ id: 'a2', owed: 0, documents: 3, total: 0, done: 0, later: 0 }, { id: 'b1', owed: 500, documents: 1, total: 3, done: 1, later: 1 }];
t = setup({ view: 'students', apps: STUDENTS(), info: INFO }); await tick(); assert.deepEqual(t.ids(), ['a2', 'b1'], 'admitted people only'); assert.match(t.q('tr[data-id="b1"]').textContent, /1 of 3 passed.*1 for a later intake.*Owes N500.*1 issued/); assert.match(t.q('tr[data-id="a2"]').textContent, /Single courses.*Settled.*3 issued/); assert.equal(t.q('[data-perm-del]'), null);
t.set('#fs', 'Fee owed'); assert.deepEqual(t.ids(), ['b1']); t.set('#fs', 'Package not finished'); assert.deepEqual(t.ids(), ['b1']); t.set('#fs', ''); t.q('[data-record="a2"]').click(); assert.deepEqual(t.log.records, ['a2']); assert.equal(t.box(), null, 'and does not also open the window');
t = setup({ view: 'students', apps: STUDENTS(), info: INFO.map(x => ({ ...x, owed: null })) }); await tick(); assert.doesNotMatch(t.M.textContent, /Owes|Settled/, 'a role that may not see payments sees no fee');

// ---------- archived records are a filter ----------
const OLD = () => [...LIST(), app('z1', { n: 'Old <b>', admin_archived_at: '2026-05-01' }), app('z2', { n: 'Past', admission_decision: 'approved', admin_archived_at: '2026-05-02' })];
t = setup({ apps: OLD() }); assert.deepEqual(t.ids(), ['a1', 'a3']); t.set('#fs', 'Archived'); await tick(); assert.deepEqual(t.ids(), ['z1']); assert.equal(t.q('[data-why="z1"]').textContent, 'Duplicate <i>'); assert.equal(t.q('#runBulk'), null, 'nothing is done in bulk to archived records');
t.q('[data-restore="z1"]').click(); await tick(); assert.deepEqual([t.log.calls, t.log.loads, t.box()], [[['admin_restore_application', { p_application: 'z1' }]], 1, null]);
t = setup({ apps: OLD(), view: 'students' }); t.set('#fs', 'Archived'); assert.deepEqual(t.ids(), ['z2']); assert.ok(![...setup({ apps: OLD(), role: 'registrar' }).q('#fs').options].some(o => o.value === 'Archived'), 'archived records are for administrators');
t = setup({ apps: OLD(), refuse: { z1: 'Denied' } }); t.set('#fs', 'Archived'); t.q('[data-restore]').click(); await tick(); assert.deepEqual(t.log.toasts, [['Denied', true]]); assert.equal(t.q('[data-restore]').disabled, false); assert.equal(t.log.loads, 0);

// ---------- details window ----------
const act = async (t, x, d, note = '') => { const m = t.box(); if (m.querySelector('#nt')) m.querySelector('#nt').value = note; m.querySelector(`[data-x="${x}"][data-d="${d}"]`).click(); await tick(); };
t = setup(); await t.open('a1'); assert.ok(t.box().innerHTML.includes('Ada &lt;b&gt;')); assert.equal(t.box().querySelector('[data-x="pay"]'), null);
await act(t, 'adm', 'approved'); assert.deepEqual(t.log.calls, [['admin_set_admission', { p_app: 'a1', p_decision: 'approved', p_note: null }]]); assert.deepEqual([t.log.activated, t.log.loads, t.box()], [1, 1, null]);
t = setup(); await t.open('a1'); await act(t, 'adm', 'rejected'); assert.deepEqual(t.log.calls, [], 'a rejection needs a note'); await act(t, 'adm', 'rejected', 'Incomplete'); assert.deepEqual(t.log.calls, [['admin_set_admission', { p_app: 'a1', p_decision: 'rejected', p_note: 'Incomplete' }]]); assert.equal(t.log.activated, 0);
t = setup({ role: 'finance' }); await t.open('a3'); assert.equal(t.box().querySelector('[data-x="adm"]'), null); await act(t, 'pay', 'approved'); assert.deepEqual(t.log.calls, [['admin_review_payment', { p_app: 'a3', p_decision: 'approved', p_note: null }]]); assert.equal(t.log.activated, 0);
t = setup({ refuse: { a1: 'Not allowed' } }); await t.open('a1'); await act(t, 'adm', 'approved'); assert.deepEqual(t.log.toasts, [['Not allowed', true]]); assert.ok(t.box(), 'the window stays open'); assert.equal(t.log.activated, 0);
t = setup({ role: 'viewer' }); await t.open('a1'); assert.equal(t.box().querySelector('[data-x],#archiveApp,#dx'), null); assert.match(t.box().textContent, /can view this record but not change it/);
t = setup({ view: 'students' }); await t.open('a2'); assert.ok(t.box().querySelector('#openRecord')); assert.equal(t.box().querySelector('#dx'), null, 'no delete for an admitted student'); t = setup({ prompt: 'no' }); await t.open('a1'); t.box().querySelector('#archiveApp').click(); await tick(); assert.deepEqual(t.log.calls, []);
t = setup({ prompt: ' Duplicate ' }); await t.open('a1'); t.box().querySelector('#archiveApp').click(); await tick(); assert.deepEqual(t.log.calls, [['admin_archive_application', { p_application: 'a1', p_reason: 'Duplicate' }]]); assert.match(t.log.toasts[0][0], /choose the filter Archived/);

// ---------- bulk actions ----------
t = setup(); assert.equal(t.q('#runBulk').disabled, true); t.tickBox('a1'); assert.equal(t.box(), null); assert.equal(t.q('#selectedCount').textContent, '1 selected'); await t.bulk(''); assert.deepEqual(t.log.confirms, []);
t = setup({ refuse: { a3: 'Form not submitted <i>' } }); t.tickBox('a1'); t.tickBox('a3'); await t.bulk('approved'); assert.deepEqual(t.log.calls.map(c => [c[0], c[1].p_app, c[1].p_decision]), [['admin_set_admission', 'a1', 'approved'], ['admin_set_admission', 'a3', 'approved']]);
assert.equal(t.log.activated, 1); assert.deepEqual(t.log.toasts, [['1 completed, 1 unsuccessful. Open details for reasons.', true]]); assert.ok(t.box().innerHTML.includes('R-a3: Form not submitted &lt;i&gt;')); assert.equal(t.q('#selectedCount').textContent, '0 selected');
assert.doesNotMatch(t.log.confirms[0], /not in the list/); t = setup({ ok: false }); t.tickBox('a1'); t.tickBox('a3'); t.set('#fi', 'i1'); await t.bulk('approved'); assert.match(t.log.confirms[0], /admit 2 application\(s\)\. 1 of them are not in the list you see now/); assert.deepEqual(t.log.calls, [], 'not confirmed, nothing sent');
t = setup({ note: null }); t.tickBox('a1'); await t.bulk('rejected'); assert.deepEqual([t.log.calls, t.log.toasts], [[], []], 'cancelled'); t = setup({ note: '' }); t.tickBox('a1'); await t.bulk('rejected'); assert.deepEqual(t.log.toasts, [['Please write a reason.', true]]);
t = setup({ ok: false }); t.tickBox('a1'); await t.bulk('delete'); assert.deepEqual(t.log.calls, [], 'Cancel deletes nothing'); assert.match(t.log.confirms[0], /permanently delete 1 application.*cannot be undone.*Payments stay/);
t = setup(); t.tickBox('a1'); await t.bulk('delete'); assert.deepEqual(t.log.calls, [['admin-delete', { kind: 'application', id: 'a1', confirm: 'R-a1', reason: 'Not admitted: deleted from the Applicants list' }]], 'one confirmation, no typing');
t = setup({ view: 'students' }); t.tickBox('a2'); await t.bulk('letter'); assert.deepEqual(t.log.calls, [['admin_ensure_admission_document', { p_application: 'a2' }]], 'letters only for admitted students');
t = setup({ role: 'registrar', view: 'students', apps: STUDENTS(), rpcData: { issued: ['a2'], skipped: [{ id: 'b1', reason: 'No results' }] } }); t.tickBox('a2'); t.tickBox('b1'); await t.bulk('results'); assert.deepEqual(t.log.calls, [['admin_issue_result_statements', { p_applications: ['a2', 'b1'] }]]); assert.match(t.log.toasts[0][0], /1 completed, 1 unsuccessful/);
t = setup({ apps: Array.from({ length: 26 }, (_, i) => app('n' + i)) }); t.q('#allApps').checked = true; t.q('#allApps').onchange({ target: t.q('#allApps') }); assert.equal(t.q('#selectedCount').textContent, '26 selected'); await t.bulk('approved'); assert.deepEqual(t.log.calls, []); assert.match(t.log.toasts[0][0], /no more than 25/);

// ---------- the real dashboard, opened by a registrar ----------
{ const w = new JSDOM(html, { url: 'https://portal.example/admin-dashboard', runScripts: 'outside-only' }).window; w.scrollTo = () => {}; w.APPLY_CONFIG = { SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'public' };
  const rows = { staff: [{ id: 'u', role: 'registrar', status: 'approved', full_name: 'Reg' }], staff_roles: [{ code: 'registrar', name: 'Registrar', is_system: true, dashboard_modules: ['applications'] }], applications: [app('r1', { form_data: { firstName: 'Sub', surname: 'Mitted' } }), app('r2', { form_data: { firstName: 'Ad', surname: 'Mitted' }, admission_decision: 'approved' })] };
  const sb = { auth: { getSession: async () => ({ data: { session: { access_token: 't', user: { id: 'u' } } } }), mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal1' } }) } }, rpc: async () => ({ data: [], error: null }), channel() { return { on() { return this; }, subscribe() { return this; } }; },
    from(table) { const f = [], o = { maybeSingle: async () => ({ data: (rows[table] || []).find(r => f.every(([k, v]) => r[k] === v)) || null, error: null }), then: (a, b) => Promise.resolve({ data: rows[table] || [], error: null }).then(a, b) }; for (const k of ['select', 'in', 'order', 'range', 'limit', 'neq', 'gte']) o[k] = () => o; o.eq = (k, v) => { f.push([k, v]); return o; }; return o; } };
  w.supabase = { createClient: () => sb }; for (const m of html.matchAll(/<script src="\/(js\/admin\/[a-z0-9-]+\.js)/g)) w.eval(read('frontend/' + m[1])); w.eval(dash);
  for (let i = 0; i < 400 && !w.document.querySelector('#fs'); i++) await wait(10);
  assert.equal(w.document.querySelector('#fs').value, 'Submitted', 'a registrar starts on the submitted forms'); assert.deepEqual([...w.document.querySelectorAll('tr.cl')].map(r => r.dataset.id), ['r1']); w.close(); }
console.log('PASS V20.2 admin split: Applications');
process.exit(0);
