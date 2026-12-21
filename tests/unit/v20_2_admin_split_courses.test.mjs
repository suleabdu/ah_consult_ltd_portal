// V20.2 admin dashboard split, second area: the Courses page (governed course catalogue) lives in
// js/admin/courses.js. Checks it loads before the dashboard, the dashboard no longer carries its code,
// and the moved page still shows the right buttons to the right people and sends the same database calls.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html');
const dash = read('frontend/js/pages/admin-dashboard.js');
const src = read('frontend/js/admin/courses.js');

assert.match(html, /<script src="\/js\/admin\/courses\.js\?v=\d+"><\/script>(<script src="\/js\/admin\/[a-z-]+\.js\?v=\d+"><\/script>)*<script src="\/js\/pages\/admin-dashboard\.js\?v=[0-9.]+"><\/script>/, 'module loads before the dashboard');
for (const name of ['function wireCourses', 'const CATEGORY_LEVELS', "sb.rpc('ahct_course_"]) assert.ok(!dash.includes(name), 'dashboard no longer contains ' + name);
assert.match(dash, /V\.courses=\(\)=>coursesPage\?coursesPage\.view\(\):/, 'dashboard renders the page through the module, with a fallback');
assert.match(dash, /if\(view==='courses'&&coursesPage\)coursesPage\.wire\(M\)/, 'dashboard wires the page through the module');

const ME = 'u-me', OTHER = 'u-other';
const COURSES = [
  { code: 'ARCD1', name: 'Architectural <i>Design</i>', category: 'Beginner', fee_ngn: 50000, workflow_status: 'draft', created_by: OTHER },
  { code: 'MINE1', name: 'My draft', category: 'Beginner', fee_ngn: 40000, workflow_status: 'draft', created_by: ME, package_requested: true },
  { code: 'APPR2', name: 'Approved course', category: 'Intermediate', fee_ngn: 60000, workflow_status: 'approved', created_by: OTHER },
  { code: 'PUBL3', name: 'Published course', category: 'Professional', fee_ngn: 90000, workflow_status: 'published', is_active: true, in_full_package: false, package_requested: true, created_by: OTHER }
];
const J = v => JSON.parse(JSON.stringify(v));
const tick = () => new Promise(r => setTimeout(r, 0));

function setup({ isAdmin = true, canCourse = true, rpcError = null } = {}) {
  const dom = new JSDOM('<!doctype html><body><main id="main"></main></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(src);
  const rpcs = [], toasts = [];
  let loads = 0, renders = 0, confirmAnswer = true, noteAnswer = 'Not ready for students yet';
  w.confirm = () => confirmAnswer;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const modal = h => { const m = w.document.createElement('div'); m.className = 'mdl'; m.innerHTML = '<div class="mbox">' + h + '</div>'; w.document.body.appendChild(m); return m; };
  const sb = {
    rpc: async (fn, args) => { rpcs.push([fn, args]); return rpcError ? { error: { message: rpcError } } : { data: fn === 'ahct_course_create' ? ['ACAD1'] : null }; },
    from: () => ({ select: () => Promise.resolve({ data: [] }) })
  };
  const page = w.AHAdminCourses.make({
    sb, D: { courses: COURSES.map(c => ({ ...c })) }, me: { id: ME }, isAdmin, esc,
    naira: n => '₦' + Number(n || 0).toLocaleString('en-NG'),
    tbl: (h, rows) => `<table><tbody>${rows.join('')}</tbody></table>`,
    trow: (h, cells) => `<tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`,
    toast: (m, e) => toasts.push([m, !!e]), modal,
    askNote: async () => noteAnswer,
    can: k => k === 'course' && canCourse,
    load: async () => { loads++; }, render: () => { renders++; }
  });
  const M = w.document.getElementById('main');
  M.innerHTML = page.view(); page.wire(M);
  return { w, M, rpcs, toasts, get loads() { return loads; }, get renders() { return renders; },
    setConfirm: v => { confirmAnswer = v; }, setNote: v => { noteAnswer = v; } };
}
const btn = (M, code, action) => M.querySelector(`[data-course-action="${action}"][data-code="${code}"]`);
const row = (M, code) => [...M.querySelectorAll('tr')].find(r => r.textContent.includes(code));

{ // who sees which button
  const t = setup();
  assert.equal(t.M.querySelector('h1').textContent, 'Courses');
  assert.ok(!row(t.M, 'ARCD1').querySelector('i'), 'course names are escaped');
  assert.ok(btn(t.M, 'ARCD1', 'approve') && btn(t.M, 'ARCD1', 'reject'), 'an administrator reviews someone else\'s draft');
  assert.ok(!btn(t.M, 'MINE1', 'approve'), 'nobody approves their own draft');
  assert.ok(btn(t.M, 'MINE1', 'edit') && !btn(t.M, 'ARCD1', 'edit'), 'only the author edits a draft');
  assert.ok(btn(t.M, 'APPR2', 'publish') && btn(t.M, 'PUBL3', 'retire'));
  const pkg = t.M.querySelector('[data-pkg="PUBL3"]');
  assert.ok(pkg && !pkg.disabled && !pkg.checked);
  assert.match(row(t.M, 'PUBL3').textContent, /Requested — awaiting admin confirmation/);
  assert.ok(t.M.querySelector('#courseCreate'), 'course officers see the new-course form');
}

{ // read-only: no form, no buttons, package switch locked
  const t = setup({ isAdmin: false, canCourse: false });
  assert.ok(!t.M.querySelector('#courseCreate') && !t.M.querySelector('[data-course-action]'));
  assert.ok(t.M.querySelector('[data-pkg="PUBL3"]').disabled);
}

{ // new course: code preview, checks, then ahct_course_create
  const t = setup();
  const name = t.M.querySelector('#courseName'), letters = t.M.querySelector('#courseLetters'), level = t.M.querySelector('#courseLevel'), all = t.M.querySelector('#courseAll');
  const fire = el => el.dispatchEvent(new t.w.Event('input'));
  letters.value = 'ac4d!x'; fire(letters);
  assert.equal(letters.value, 'ACDX', 'code letters are upper-cased, letters only, at most 4');
  assert.match(t.M.querySelector('#coursePreview').textContent, /Code preview: ACDX1$/);
  all.checked = true; fire(all);
  assert.match(t.M.querySelector('#coursePreview').textContent, /ACDX1 · ACDX2 · ACDX3/);
  assert.ok([...t.M.querySelectorAll('[data-fee-level]')].every(x => !x.hidden), 'all three fees shown');
  all.checked = false; level.value = 'Intermediate'; fire(level);
  assert.deepEqual([...t.M.querySelectorAll('[data-fee-level]')].filter(x => !x.hidden).map(x => x.dataset.feeLevel), ['Intermediate']);
  t.M.querySelector('#courseCreate').click(); await tick();
  assert.equal(t.rpcs.length, 0); assert.deepEqual(t.toasts.at(-1), ['Enter a course name and up to 4 letters.', true]);
  name.value = 'Architectural Design'; t.M.querySelector('#fee2').value = '-5';
  t.M.querySelector('#courseCreate').click(); await tick();
  assert.equal(t.rpcs.length, 0); assert.deepEqual(t.toasts.at(-1), ['Enter a valid positive fee for each selected category.', true]);
  t.M.querySelector('#fee2').value = '65000'; t.M.querySelector('#coursePackage').checked = true;
  t.M.querySelector('#courseCreate').click(); await tick();
  assert.deepEqual(J(t.rpcs.at(-1)), ['ahct_course_create', { p_name: 'Architectural Design', p_letters: 'ACDX', p_category: 'Intermediate', p_all_categories: false, p_fees: { Intermediate: '65000' }, p_full_package: true }]);
  assert.match(t.toasts.at(-1)[0], /^Draft saved: ACAD1\. An independent administrator must approve/);
  assert.equal(t.loads, 1); assert.equal(t.renders, 1);
}

{ // review, publish, retire, package
  const t = setup();
  t.setConfirm(false); btn(t.M, 'ARCD1', 'approve').click(); await tick();
  assert.equal(t.rpcs.length, 0, 'cancelling the question sends nothing');
  t.setConfirm(true); btn(t.M, 'ARCD1', 'approve').click(); await tick();
  assert.deepEqual(J(t.rpcs.at(-1)), ['ahct_course_review', { p_codes: ['ARCD1'], p_approve: true, p_note: null }]);
  btn(t.M, 'ARCD1', 'reject').click(); await tick();
  assert.deepEqual(J(t.rpcs.at(-1)), ['ahct_course_review', { p_codes: ['ARCD1'], p_approve: false, p_note: 'Not ready for students yet' }]);
  t.setNote(null); const before = t.rpcs.length; btn(t.M, 'ARCD1', 'reject').click(); await tick();
  assert.equal(t.rpcs.length, before, 'closing the reason box cancels the rejection');
  btn(t.M, 'APPR2', 'publish').click(); await tick();
  assert.deepEqual(J(t.rpcs.at(-1)), ['ahct_course_publish', { p_codes: ['APPR2'] }]);
  btn(t.M, 'PUBL3', 'retire').click(); await tick();
  assert.deepEqual(J(t.rpcs.at(-1)), ['ahct_course_retire', { p_code: 'PUBL3' }]);
  const pkg = t.M.querySelector('[data-pkg="PUBL3"]'); pkg.checked = true; pkg.onchange(); await tick();
  assert.deepEqual(J(t.rpcs.at(-1)), ['ahct_course_package', { p_code: 'PUBL3', p_include: true }]);
  assert.deepEqual(t.toasts.at(-1), ['Full Package eligibility updated.', false]);
}

{ // edit own draft
  const t = setup();
  btn(t.M, 'MINE1', 'edit').click();
  const m = t.w.document.querySelector('.mdl');
  assert.equal(m.querySelector('#cdName').value, 'My draft'); assert.ok(m.querySelector('#cdPackage').checked);
  m.querySelector('#cdFee').value = '0'; m.querySelector('#cdSave').click(); await tick();
  assert.equal(t.rpcs.length, 0); assert.deepEqual(t.toasts.at(-1), ['Enter a valid course name and fee.', true]);
  m.querySelector('#cdFee').value = '45000'; m.querySelector('#cdSave').click(); await tick();
  assert.deepEqual(J(t.rpcs.at(-1)), ['ahct_course_update_draft', { p_code: 'MINE1', p_name: 'My draft', p_fee: 45000, p_full_package: true }]);
  assert.ok(!t.w.document.querySelector('.mdl'), 'dialog closes after saving');
}

{ // a refused database call: message shown, switch put back, nothing reloaded
  const t = setup({ rpcError: 'permission denied' });
  const pkg = t.M.querySelector('[data-pkg="PUBL3"]'); pkg.checked = true; pkg.onchange(); await tick();
  assert.equal(pkg.checked, false); assert.deepEqual(t.toasts.at(-1), ['permission denied', true]); assert.equal(t.loads, 0);
}

console.log('PASS V20.2 admin split: Courses module shows the right buttons and sends the same course workflow calls');
