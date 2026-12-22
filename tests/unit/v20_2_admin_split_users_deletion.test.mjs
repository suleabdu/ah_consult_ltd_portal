// V20.2 admin dashboard split, areas 14 and 15: Users & accounts and Restricted deletion live in js/admin/.
// Checks both load before the dashboard, their code has left it, and that approving, changing, suspending
// and deleting staff, access codes, guarded maintenance and the protected delete dialog still work.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html'), dash = read('frontend/js/pages/admin-dashboard.js');
const J = v => JSON.parse(JSON.stringify(v)), tick = (ms = 5) => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
for (const [file, id, page, gone] of [['users', 'team', 'usersPage', ['admin_set_staff', 'data-del-staff', 'code_create', 'twoFactorRoot']], ['restricted-deletion', 'danger', 'deletionPage', ['maintenanceReason', 'admin_reset_unused_intake_counter', 'data-del-app']]]) {
  const at = html.indexOf(`<script src="/js/admin/${file}.js?v=`);
  assert.ok(at > -1 && at < html.indexOf('/js/pages/admin-dashboard.js'), file + ' loads before the dashboard');
  assert.ok(dash.includes(`V.${id}=()=>${page}?${page}.view():`), file + ' has a fallback');
  assert.ok(dash.includes(`if(view==='${id}'&&${page})${page}.wire(M);`));
  for (const g of gone) assert.ok(!dash.includes(g), 'dashboard no longer contains ' + g);
}
assert.match(dash, /function delDialog\(kind,id\)/, 'the typed-confirmation delete dialog stays shared');
assert.match(dash, /\['team','[^']+',\(\)=>isAdmin\]/, 'Users & accounts is still for administrators only');
assert.match(dash, /\['danger','[^']+',\(\)=>isAdmin\]/, 'Restricted deletion is still for administrators only');

function setup(file, global, D, { error = null, ok = true, apiError = null } = {}) {
  const w = new JSDOM('<!doctype html><main id="main"></main>', { runScripts: 'outside-only' }).window, M = w.document.getElementById('main');
  w.eval(read(`frontend/js/admin/${file}.js`)); w.confirm = () => ok;
  const log = { calls: [], toasts: [], del: [], loads: 0, renders: 0, modals: [], accounts: 0, twoFactor: 0, timers: [] };
  w.AHAdminAccounts = { mount: () => { log.accounts++; } }; w.AHStaffTwoFactor = { mount: () => { log.twoFactor++; } };
  const ROLES = { administrator: 'Administrator', tutor: 'Tutor' };
  let page; const draw = () => { M.innerHTML = page.view(); page.wire(M); };
  page = w[global].make({ D, me: { id: 'me', role: 'administrator' }, isAdmin: true, ROLES, ROLE_INFO: {}, esc, day: x => 'day ' + x, name: a => a.n, pill: a => `<i>${a.id}</i>`,
    roleOpts: sel => ['administrator', 'tutor'].map(r => `<option value="${r}" ${r === sel ? 'selected' : ''}>${r}</option>`).join(''),
    tbl: (h, rows) => `<table><tbody>${rows.join('')}</tbody></table>`, trow: (h, c) => `<tr>${c.map(x => `<td>${x}</td>`).join('')}</tr>`,
    toast: (m, bad) => log.toasts.push([m, !!bad]), modal: h => { const m = w.document.createElement('div'); m.innerHTML = h; w.document.body.append(m); log.modals.push(m); return m; },
    sb: { rpc: async (n, a) => { log.calls.push([n, J(a ?? null)]); return { error, data: 3 }; } }, api: async (n, a) => { log.calls.push([n, J(a)]); if (apiError) throw new Error(apiError); return { code: 'NEW<1>' }; },
    delDialog: (...a) => log.del.push(a), load: async () => { log.loads++; }, render: () => { log.renders++; draw(); } });
  draw();
  return { w, M, log, q: s => M.querySelector(s) };
}

// ---------- Users & accounts ----------
const staff = () => ({ staff: [{ id: 'me', full_name: 'Grace', email: 'g@x', role: 'administrator', status: 'approved' }, { id: 'p1', full_name: 'Pen <b>', email: 'p@x', role: 'tutor', status: 'pending' }, { id: 's1', full_name: 'Sam', email: 's@x', role: 'tutor', status: 'approved' }, { id: 's2', full_name: 'Sue', email: 'u@x', role: 'tutor', status: 'suspended' }],
  roles: [{ code: 'tutor', name: 'Tutor' }], sync: null, codes: [{ id: 'c1', label: 'Oct', uses: 1, max_uses: 1, active: true }, { id: 'c2', label: 'Nov', uses: 0, active: true }] });
const users = o => setup('users', 'AHAdminUsers', staff(), o);
let t = users();
assert.ok(t.M.innerHTML.includes('Pen &lt;b&gt;'), 'names are escaped');
assert.deepEqual([t.log.accounts, t.log.twoFactor], [1, 1], 'account creation and optional two-factor sign-in are mounted');
assert.equal(t.q('[data-role="me"]'), null, 'you cannot change your own role'); assert.equal(t.q('[data-del-staff="me"]'), null, 'or delete yourself');
assert.ok(t.M.textContent.includes('Used up'));
t.q('[data-r]').value = 'administrator'; t.q('[data-st="approved"]').click(); await tick();
assert.deepEqual(t.log.calls, [['admin_set_staff', { p_id: 'p1', p_status: 'approved', p_role: 'administrator' }]]); assert.deepEqual([t.log.loads, t.log.renders], [1, 1]);
t = users(); t.q('[data-st="rejected"]').click(); t.q('[data-st2="suspended"]').click(); await tick();
assert.deepEqual(t.log.calls, [['admin_set_staff', { p_id: 'p1', p_status: 'rejected', p_role: 'tutor' }], ['admin_set_staff', { p_id: 's1', p_status: 'suspended', p_role: null }]]);
t = users(); t.q('[data-role="s2"]').value = 'administrator'; t.q('[data-role="s2"]').onchange(); await tick();
assert.deepEqual(t.log.calls, [['admin_set_staff', { p_id: 's2', p_status: 'suspended', p_role: 'administrator' }]], 'a role change keeps the status');
t = users({ error: { message: 'Not allowed' } }); let sel = t.q('[data-role="s1"]'); sel.value = 'administrator'; sel.onchange(); await tick();
assert.deepEqual(t.log.toasts, [['Not allowed', true]]); assert.equal(sel.value, 'tutor', 'a refused role change is not left showing'); assert.equal(t.log.loads, 0);
t = users(); t.q('[data-del-staff="s1"]').click(); assert.deepEqual(t.log.del, [['staff', 's1']], 'deleting goes through the protected dialog'); assert.deepEqual(t.log.calls, []);
t.q('[data-ac="toggle"][data-id="c2"]').click(); await tick(); assert.deepEqual(t.log.calls.at(-1), ['admin-settings', { action: 'code_toggle', id: 'c2', active: false }]);
t.q('[data-ac="del"][data-id="c1"]').click(); await tick(); assert.deepEqual(t.log.calls.at(-1), ['admin-settings', { action: 'code_delete', id: 'c1' }]);
t = users({ ok: false }); t.q('[data-ac="del"]').click(); await tick(); assert.deepEqual(t.log.calls, [], 'not confirmed, code kept');
t.q('#newCode').click(); let m = t.log.modals[0]; m.querySelector('#c_l').value = ' Dec '; m.querySelector('input[value="tutor"]').checked = true; m.querySelector('#c_go').click(); await tick();
assert.deepEqual(t.log.calls, [['admin-settings', { action: 'code_create', label: 'Dec', allowedRoles: ['tutor'], maxUses: '', expiresDays: '', custom: '' }]]);
assert.equal(t.log.modals[1].querySelector('.code').textContent, 'NEW<1>', 'the new code is shown once');
t = users({ apiError: 'Offline' }); t.q('[data-sync="all"]').click(); await tick();
assert.deepEqual(t.log.calls.map(c => c[0]), ['admin_resync_sheet', 'admin-sync']); assert.deepEqual(t.log.toasts.at(-1), ['Offline', true]); assert.equal(t.q('[data-sync="all"]').disabled, false);

// ---------- Restricted deletion ----------
const recs = () => ({ apps: [{ id: 'a1', n: 'Ada', pay_reference: 'P1' }, { id: 'a2', n: 'Bola', pay_reference: 'P2', admission_decision: 'approved' }, { id: 'a3', n: 'Chi', pay_reference: 'P3', admin_archived_at: 'x' }, { id: 'a4', n: 'Dan', pay_reference: 'P4', profiles: { email: 'dan@x' } }],
  intakes: [{ id: 'i1', label: 'Jan' }], audit: [{ action: 'staff_deleted', actor_name: 'Grace', target: 'Old <i>', created_at: '2026-01-01' }, { action: 'login', actor_name: 'No' }] });
const del = o => setup('restricted-deletion', 'AHAdminDeletion', recs(), o), ids = t => [...t.M.querySelectorAll('[data-del-app]')].map(b => b.dataset.delApp);
t = del();
assert.deepEqual(ids(t), ['a1', 'a4'], 'admitted students and archived records are never offered');
assert.ok(t.M.innerHTML.includes('Old &lt;i&gt;')); assert.ok(!t.M.textContent.includes('No deleted'));
t.q('[data-del-app="a1"]').click(); assert.deepEqual(t.log.del, [['application', 'a1']], 'deleting goes through the protected dialog');
t.q('#dq').value = 'dan@x'; t.q('#dq').oninput({ target: t.q('#dq') }); await tick(260);
assert.deepEqual(ids(t), ['a4']); assert.equal(t.q('#dq').value, 'dan@x'); assert.equal(t.w.document.activeElement.id, 'dq', 'typing can continue');
t.q('#dq').oninput({ target: { value: 'ada' } }); t.M.innerHTML = ''; const drawn = t.log.renders; await tick(260); assert.equal(t.log.renders, drawn, 'leaving the page cancels a pending search');
const maint = (t, kind, why, intake = '') => { t.q('#maintenanceReason').value = why; t.q('#maintenanceIntake').value = intake; t.q(`[data-maint="${kind}"]`).click(); return tick(); };
t = del(); await maint(t, 'state', 'too short'); await maint(t, 'counter', 'a proper long reason'); assert.deepEqual(t.log.calls, [], 'needs a reason, and an intake for the counter'); assert.equal(t.log.toasts.length, 2);
await maint(t, 'state', 'a proper long reason'); await maint(t, 'erasure', 'a proper long reason'); await maint(t, 'counter', 'a proper long reason', 'i1');
assert.deepEqual(t.log.calls, [['admin_clean_orphan_application_state', { p_reason: 'a proper long reason' }], ['admin_prune_nonfinancial_erasure_register', { p_reason: 'a proper long reason' }], ['admin_reset_unused_intake_counter', { p_intake: 'i1', p_reason: 'a proper long reason' }]]);
t = del({ ok: false }); await maint(t, 'state', 'a proper long reason'); assert.deepEqual(t.log.calls, [], 'not confirmed, nothing runs');
t = del({ error: { message: 'Protected records' } }); await maint(t, 'state', 'a proper long reason'); assert.equal(t.q('#maintenanceResult').textContent, 'Protected records'); assert.equal(t.q('[data-maint="state"]').disabled, false);
console.log('PASS V20.2 admin split: Users & accounts and Restricted deletion');
