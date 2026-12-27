// V20.2 admin dashboard split, areas 20 and 21: Payments and Course enrolment (extra courses).
// Money decisions: who sees which button, what is sent to the database, that a refusal or a cancelled reason
// changes nothing, that Finance and academic approval stay two separate steps, and receipt reissue.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html'), dash = read('frontend/js/pages/admin-dashboard.js');
const J = v => JSON.parse(JSON.stringify(v)), tick = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setTimeout(r, 1)); };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
for (const [file, id, page] of [['payments', 'payments', 'paymentsPage'], ['enrolment', 'enrolment', 'enrolmentPage']]) {
  const at = html.indexOf(`<script src="/js/admin/${file}.js?v=`); assert.ok(at > -1 && at < html.indexOf('/js/pages/admin-dashboard.js'), file + ' loads before the dashboard');
  assert.ok(dash.includes(`V.${id}=()=>${page}?${page}.view():`), file + ' has a fallback'); assert.ok(dash.includes(`if(view==='${id}'&&${page})${page}.wire(M);`));
}
for (const gone of ['data-pay=', 'data-add-fin', 'admin_review_addition', 'admin_confirm_addition_payment', 'admin_record_receipt_redelivery']) assert.ok(!dash.includes(gone), 'dashboard no longer contains ' + gone);

function setup(file, global, D, { role = 'administrator', error = null, note = null, receipts = [], issueError = null, money = [] } = {}) {
  const w = new JSDOM('<!doctype html><main id="main"></main>', { runScripts: 'outside-only' }).window, M = w.document.getElementById('main');
  const log = { calls: [], toasts: [], asked: [], loads: 0, docs: [] };
  w.eval(read(`frontend/js/admin/${file}.js`)); w.AHOfficialDocuments = { forget: () => { log.forgot = true; }, action: async (sb, C, rec, mode) => { log.docs.push([rec.id, mode]); } };
  const isAdmin = role === 'administrator';
  const modal = h => { const m = w.document.createElement('div'); m.className = 'mdl'; m.innerHTML = h; w.document.body.append(m); return m; };
  const page = w[global].make({ modal, D, C: {}, me: { role }, isAdmin, can: k => k === 'pay' && (isAdmin || role === 'finance'), esc, naira: n => 'N' + n, name: a => a.n, pill: a => `<i>${a.id}</i>`,
    verify: () => D.apps.filter(a => a.payment_review === 'pending'), tbl: (h, r) => `<table><tbody>${r.join('')}</tbody></table>`, trow: (h, c) => `<tr>${c.map(x => `<td>${x}</td>`).join('')}</tr>`,
    toast: (m, bad) => log.toasts.push([m, !!bad]), askNote: async title => { log.asked.push(title); return note; }, api: async (f, a) => { log.calls.push([f, J(a)]); if (issueError) throw new Error(issueError); return {}; },
    sb: { rpc: async (n, a) => { if (n === 'admin_verified_receipt_register') { log.register = (log.register || 0) + 1; return { data: receipts }; } if (n === 'payment_register') return { data: money }; log.calls.push([n, J(a)]); return { error }; } }, load: async () => { log.loads++; }, render() {} });
  M.innerHTML = page.view(); page.wire(M);
  return { M, log, w: s => w.document.querySelector(s), q: s => M.querySelector(s), click: async s => { M.querySelector(s).click(); await tick(); } };
}

// ---------- Payments ----------
const apps = () => ({ apps: [{ id: 'a1', n: 'Ada <b>', status: 'pending_payment', payment_review: 'pending', pay_reference: 'R1', total_ngn: 5000, payment_claimed_at: '2026-01-01' }, { id: 'a2', n: 'Bola', status: 'pending_payment', payment_review: 'rejected', payment_note: 'Wrong <amount>', pay_reference: 'R2' }, { id: 'a3', n: 'Chi', status: 'submitted', paid_at: '2026-01-02', pay_reference: 'R3', total_ngn: 7000 }] });
const pay = o => setup('payments', 'AHAdminPaymentReview', apps(), o);
let t = pay(); await tick();
assert.ok(t.M.innerHTML.includes('Ada &lt;b&gt;') && t.M.innerHTML.includes('Wrong &lt;amount&gt;'), 'names and notes are escaped');
assert.deepEqual([...t.M.querySelectorAll('[data-pay]')].map(b => b.dataset.id), ['a1', 'a1'], 'only payments waiting for verification can be decided');
await t.click('[data-pay="approved"]'); assert.deepEqual(t.log.calls, [['admin_review_payment', { p_app: 'a1', p_decision: 'approved', p_note: null }]]); assert.equal(t.log.loads, 1);
t = pay({ note: 'Send proof' }); await t.click('[data-pay="query"]'); assert.deepEqual(t.log.calls, [['admin_review_payment', { p_app: 'a1', p_decision: 'query', p_note: 'Send proof' }]]);
t = pay({ note: null }); await t.click('[data-pay="query"]'); assert.deepEqual([t.log.calls, t.log.toasts], [[], []], 'cancelled, nothing sent');
t = pay({ note: '' }); await t.click('[data-pay="query"]'); assert.deepEqual(t.log.calls, []); assert.deepEqual(t.log.toasts, [['Please write a message.', true]]);
t = pay({ error: { message: 'A verified transaction already exists' } }); await t.click('[data-pay="approved"]'); assert.deepEqual(t.log.toasts, [['A verified transaction already exists', true]]); assert.equal(t.log.loads, 0); assert.equal(t.q('[data-pay="approved"]').disabled, false);
t = pay({ role: 'registrar' }); await tick(); assert.equal(t.q('[data-pay]'), null, 'view-only staff get no decision buttons'); assert.match(t.M.textContent, /Finance review required/); assert.equal(t.q('#adminReceiptRegister'), null); assert.equal(t.log.register, undefined, 'and the receipt register is not requested');
t = pay({ role: 'finance' }); await tick(); assert.ok(t.q('[data-pay="approved"]')); assert.match(t.q('#adminReceiptRegister').textContent, /No verified receipt records/);

// Receipts: open the archived original; reissue needs a reason and archives first when needed.
const receipts = [{ id: 'd1', applicant: '<img>', student_id: 'S1', amount_ngn: 5000, archived: true }, { id: 'd2', applicant: 'Dan', application_id: '12345678-x', archived: false }];
const button = (t, row, label) => [...t.q('#adminReceiptRegister').children[row].querySelectorAll('button')].find(b => b.textContent === label);
t = pay({ receipts, note: 'Lost the first copy' }); await tick(); assert.equal(t.q('#adminReceiptRegister img'), null, 'names are shown as text'); assert.match(t.q('#adminReceiptRegister').textContent, /Verified · preparing PDF/);
button(t, 0, 'Preview').click(); await tick(); assert.deepEqual(t.log.docs, [['d1', 'preview']]);
button(t, 0, 'Reissue certified copy').click(); await tick(); assert.deepEqual(t.log.calls, [['admin_record_receipt_redelivery', { p_document: 'd1', p_reason: 'Lost the first copy' }]]); assert.deepEqual(t.log.docs[1], ['d1', 'download']);
button(t, 1, 'Reissue certified copy').click(); await tick(); assert.deepEqual(t.log.calls.slice(1).map(c => c[0]), ['document-issue', 'admin_record_receipt_redelivery'], 'the PDF is archived before a copy is recorded');
t = pay({ receipts, note: 'short' }); await tick(); button(t, 0, 'Reissue certified copy').click(); await tick(); assert.deepEqual([t.log.calls, t.log.docs], [[], []]); assert.match(t.log.toasts[0][0], /at least 8 characters/);
t = pay({ receipts, note: 'Lost the first copy', issueError: 'Offline' }); await tick(); button(t, 1, 'Reissue certified copy').click(); await tick(); assert.deepEqual(t.log.calls.map(c => c[0]), ['document-issue'], 'no copy is recorded if archiving fails'); assert.deepEqual(t.log.toasts, [['Offline', true]]);

// Recorded payments (V20.26): real, test and unconfirmed money are apart; marking and clearing need a reason.
const money = [{ id: 'p1', reference: 'R1', paid_ngn: 5000, kind: 'real', payer: '<img>', application_id: 'a1' }, { id: 'p2', reference: 'R2', paid_ngn: 700, kind: 'test', test_note: 'Trial <b>', payer: 'Dan', application_id: 'a2' }, { id: 'p3', reference: 'R3', paid_ngn: 90, kind: 'unconfirmed' }];
t = pay({ money }); await tick(); assert.equal(t.q('#payAll img'), null, 'names are shown as text'); assert.match(t.q('.pr-sum').textContent, /Real moneyN50001 paymentTest paymentsN7001 paymentNot confirmedN901 payment/);
const act = k => t.q(`[data-pr-do="${k}"]`), pick = async id => { t.q(`[data-pr="${id}"]`).click(); await tick(); };
assert.ok(act('test').disabled && act('real').disabled && act('clear').disabled, 'nothing to do before payments are chosen');
await pick('p2'); assert.ok(act('test').disabled && !act('real').disabled && !act('clear').disabled); await pick('p1'); assert.ok(act('clear').disabled, 'a real payment is never cleared');
act('test').click(); t.w('#prWhy').value = 'no'; t.w('#prGo').click(); await tick(); assert.match(t.w('.mdl .err').textContent, /at least 5/); assert.deepEqual(t.log.calls, []);
t.w('#prWhy').value = 'Our own trial'; t.w('#prGo').click(); await tick(); assert.deepEqual(t.log.calls, [['admin_mark_payments_test', { p_ids: ['p1'], p_test: true, p_reason: 'Our own trial' }]], 'only payments that change are sent'); assert.ok(t.log.forgot, 'stored receipt copies are dropped'); assert.equal(t.log.loads, 1);
t = pay({ money }); await tick(); await pick('p2'); act('clear').click(); t.w('#prWhy').value = 'Clearing trial payments'; t.w('#prGo').click(); await tick(); assert.match(t.w('.mdl .err').textContent, /Type CLEAR/); assert.deepEqual(t.log.calls, []);
t.w('#prWord').value = 'clear'; t.w('#prGo').click(); await tick(); assert.deepEqual(t.log.calls, [['admin_clear_test_payments', { p_ids: ['p2'], p_confirm: 'CLEAR', p_reason: 'Clearing trial payments' }], ['admin-delete', { kind: 'files', reason: 'Test payments cleared' }]]);
t = pay({ money, error: { message: 'Not allowed' } }); await tick(); await pick('p1'); act('test').click(); t.w('#prWhy').value = 'Our own trial'; t.w('#prGo').click(); await tick(); assert.equal(t.w('.mdl .err').textContent, 'Not allowed'); assert.equal(t.log.loads, 0);
t = pay({ money, role: 'finance' }); await tick(); assert.ok(act('test') && !act('clear'), 'finance marks but does not clear'); t = pay({ money, role: 'registrar' }); await tick(); assert.ok(t.q('#payAll table') && !t.q('[data-pr]') && !act('test'), 'other roles only read');

// ---------- Course enrolment ----------
const adds = () => ({ adds: [{ id: 'x1', status: 'payment_claimed', course_code: 'C1', fee_ngn: 100, applications: { profiles: { full_name: 'Ada <b>' }, student_id: 'S1' } }, { id: 'x2', status: 'approval_pending', course_code: 'C2', fee_ngn: 200 }, { id: 'x3', status: 'pending_payment', course_code: 'C3', fee_ngn: 300 }] });
const enr = o => setup('enrolment', 'AHAdminEnrolment', adds(), o), has = t => [!!t.q('[data-add-fin]'), !!t.q('[data-add-approval]')];
assert.deepEqual(has(enr()), [true, true]); assert.deepEqual(has(enr({ role: 'finance' })), [true, false], 'Finance confirms the payment but cannot activate the course');
for (const role of ['registrar', 'academic']) assert.deepEqual(has(enr({ role })), [false, true], role + ' activates the course but cannot confirm the payment');
t = enr(); assert.ok(t.M.innerHTML.includes('Ada &lt;b&gt;')); assert.equal(t.q('[data-id="x3"]'), null, 'nothing to decide before the student pays');
await t.click('[data-add-fin="confirmed"]'); await t.click('[data-add-approval="approved"]');
assert.deepEqual(t.log.calls, [['admin_confirm_addition_payment', { p_id: 'x1', p_decision: 'confirmed', p_note: null }], ['admin_review_addition', { p_id: 'x2', p_decision: 'approved', p_note: null }]]); assert.equal(t.log.loads, 2);
for (const [sel, id, d, fn] of [['[data-add-fin="query"]', 'x1', 'query', 'admin_confirm_addition_payment'], ['[data-add-fin="rejected"]', 'x1', 'rejected', 'admin_confirm_addition_payment'], ['[data-add-approval="rejected"]', 'x2', 'rejected', 'admin_review_addition']]) {
  t = enr({ note: 'Because' }); await t.click(sel); assert.deepEqual(t.log.calls, [[fn, { p_id: id, p_decision: d, p_note: 'Because' }]]);
  t = enr({ note: null }); await t.click(sel); assert.deepEqual([t.log.calls, t.log.toasts], [[], []], 'cancelled');
  t = enr({ note: '' }); await t.click(sel); assert.deepEqual(t.log.calls, []); assert.equal(t.log.toasts.length, 1, 'a missing reason is explained');
}
t = enr({ error: { message: 'Conflicting payment evidence' } }); await t.click('[data-add-fin="confirmed"]'); assert.deepEqual(t.log.toasts, [['Conflicting payment evidence', true]]); assert.equal(t.log.loads, 0); assert.equal(t.q('[data-add-fin="confirmed"]').disabled, false);
console.log('PASS V20.2 admin split: Payments and Course enrolment');
