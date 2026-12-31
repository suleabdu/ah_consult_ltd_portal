// V20.2 admin dashboard split, fifth area: the Student documents page lives in js/admin/documents.js.
// Checks it loads before the dashboard, the dashboard no longer carries its code, and the moved page
// still lists admitted students, opens Student 360, and checks eligibility before recording a decision.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html');
const dash = read('frontend/js/pages/admin-dashboard.js');
const src = read('frontend/js/admin/documents.js');

assert.match(html, /<script src="\/js\/admin\/documents\.js\?v=\d+"><\/script>(<script src="\/js\/admin\/[a-z-]+\.js\?v=\d+"><\/script>)*<script src="\/js\/pages\/admin-dashboard\.js\?v=[0-9.]+"><\/script>/, 'module loads before the dashboard');
for (const name of ['docApprovalApplication', 'ahct_academic_document_eligibility', 'ahct_review_document_issuance', 'data-doc-student']) assert.ok(!dash.includes(name), 'dashboard no longer contains ' + name);
assert.match(dash, /V\.documents=\(\)=>documentsPage\?documentsPage\.view\(\):/, 'dashboard renders the page through the module, with a fallback');
assert.match(dash, /if\(view==='documents'&&documentsPage\)documentsPage\.wire\(M\);/, 'dashboard wires the page through the module');
assert.match(dash, /function student360Detail\(/, 'Student 360 stays shared in the dashboard');
assert.ok(!/\$\(/.test(src), 'the page only looks inside its own area, not the whole document');

const J = v => JSON.parse(JSON.stringify(v));
const tick = () => new Promise(r => setTimeout(r, 0));
const APPS = [
  { id: 'a1', admission_decision: 'approved', student_id: 'AHS-1', profiles: { full_name: 'Ada <b>Bold</b>', email: 'ada@example.test' }, intakes: { label: 'January 2027' } },
  { id: 'a2', admission_decision: 'approved', admin_archived_at: '2026-12-01', student_id: 'AHS-2', profiles: { full_name: 'Archived' } },
  { id: 'a3', admission_decision: 'pending', profiles: { full_name: 'Pending applicant' } }
];

function setup({ role = 'academic', eligibility = { eligible: true }, reviewError = null } = {}) {
  const dom = new JSDOM('<!doctype html><body><main id="main"></main></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(src);
  const rpcs = [], toasts = [], opened = [];
  let confirmAnswer = true;
  w.confirm = () => confirmAnswer;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sb = { rpc: async (fn, args) => {
    if (fn === 'certificate_register') return { data: [] }; // V20.40, checked in the browser
    rpcs.push([fn, args]);
    if (fn === 'ahct_academic_document_eligibility') return { data: eligibility };
    return reviewError ? { error: new Error(reviewError) } : { data: { stage: 'academic_reviewed' } };
  } };
  const page = w.AHAdminDocuments.make({
    sb, D: { apps: APPS }, me: { role }, esc, name: a => a.profiles?.full_name || 'Applicant',
    tbl: (h, rows) => `<table><tbody>${rows.join('')}</tbody></table>`,
    trow: (h, cells) => `<tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`,
    toast: (m, e) => toasts.push([m, !!e]),
    student360Detail: (id, q) => opened.push(['detail', id, q]), openStudent360: q => opened.push(['search', q])
  });
  const M = w.document.getElementById('main');
  M.innerHTML = page.view(); page.wire(M);
  return { w, M, rpcs, toasts, opened, setConfirm: v => { confirmAnswer = v; } };
}

{ // list: admitted and not archived only, escaped
  const t = setup();
  assert.equal(t.M.querySelector('h1').textContent, 'Student documents');
  assert.deepEqual([...t.M.querySelectorAll('[data-doc-student]')].map(b => b.dataset.docStudent), ['a1']);
  assert.match(t.M.textContent, /1 admitted student\(s\) listed/);
  assert.ok(!t.M.querySelector('td b b'), 'names are escaped'); assert.match(t.M.textContent, /Ada <b>Bold<\/b>/);
  assert.deepEqual([...t.M.querySelectorAll('#docApprovalApplication option')].map(o => o.value), ['', 'a1']);
}

{ // Student 360: open a student, search by button and by Enter
  const t = setup();
  t.M.querySelector('[data-doc-student="a1"]').click();
  t.M.querySelector('#documentSearch').value = '  AHS-9 ';
  t.M.querySelector('#documentFind').click();
  t.M.querySelector('#documentSearch').dispatchEvent(new t.w.KeyboardEvent('keydown', { key: 'Enter' }));
  assert.deepEqual(t.opened, [['detail', 'a1', null], ['search', 'AHS-9'], ['search', 'AHS-9']]);
}

{ // button label and lock by role
  const label = role => setup({ role }).M.querySelector('#docApproveIssuance');
  assert.equal(label('academic').textContent, 'Record academic review'); assert.ok(!label('academic').disabled);
  assert.equal(label('registrar').textContent, 'Approve as registrar'); assert.ok(!label('registrar').disabled);
  assert.equal(label('administrator').textContent, 'Requires academic / registrar account'); assert.ok(label('administrator').disabled, 'administrators cannot approve academic awards by default');
}

{ // eligibility check
  const t = setup({ eligibility: { eligible: false, reason: 'No published grades yet.' } });
  const fb = t.M.querySelector('#docEligibilityFeedback');
  t.M.querySelector('#docCheckEligibility').click(); await tick();
  assert.equal(fb.textContent, 'Select a student first.'); assert.equal(t.rpcs.length, 0);
  t.M.querySelector('#docApprovalApplication').value = 'a1'; t.M.querySelector('#docApprovalType').value = 'academic_transcript';
  t.M.querySelector('#docCheckEligibility').click(); await tick();
  assert.deepEqual(J(t.rpcs.at(-1)), ['ahct_academic_document_eligibility', { p_application: 'a1', p_key: 'academic_transcript' }]);
  assert.equal(fb.textContent, 'No published grades yet.');
  t.M.querySelector('#docApproveIssuance').click(); await tick();
  assert.ok(!t.rpcs.some(r => r[0] === 'ahct_review_document_issuance'), 'an ineligible record is never sent for approval');
  assert.deepEqual(t.toasts.at(-1), ['No published grades yet.', true]);
}

{ // recording a decision: evidence note, confirmation, then the review call
  const t = setup();
  const fb = t.M.querySelector('#docEligibilityFeedback'), b = t.M.querySelector('#docApproveIssuance');
  t.M.querySelector('#docApprovalApplication').value = 'a1';
  t.M.querySelector('#docApprovalNote').value = 'short';
  b.click(); await tick();
  assert.equal(fb.textContent, 'Enter at least 10 characters describing the evidence reviewed'); assert.ok(!b.disabled, 'button usable again');
  t.M.querySelector('#docApprovalNote').value = '  Checked the published results sheet. ';
  t.setConfirm(false); b.click(); await tick();
  assert.ok(!t.rpcs.some(r => r[0] === 'ahct_review_document_issuance'), 'declining the confirmation records nothing'); assert.ok(!b.disabled);
  t.setConfirm(true); b.click(); await tick();
  assert.deepEqual(J(t.rpcs.at(-1)), ['ahct_review_document_issuance', { p_application: 'a1', p_key: 'result_statement', p_note: 'Checked the published results sheet.' }]);
  assert.equal(fb.textContent, 'Recorded: academic_reviewed. A distinct registrar must complete approval before issuance.');
  assert.deepEqual(t.toasts.at(-1), ['Academic document decision recorded.', false]);
}

{ // a refused decision shows the reason
  const t = setup({ role: 'registrar', reviewError: 'The same person cannot review and approve.' });
  t.M.querySelector('#docApprovalApplication').value = 'a1';
  t.M.querySelector('#docApprovalNote').value = 'Checked the published results sheet.';
  t.M.querySelector('#docApproveIssuance').click(); await tick();
  assert.equal(t.M.querySelector('#docEligibilityFeedback').textContent, 'The same person cannot review and approve.');
  assert.deepEqual(t.toasts.at(-1), ['The same person cannot review and approve.', true]);
}

console.log('PASS V20.2 admin split: Student documents module lists students, opens Student 360 and guards issuance decisions');
