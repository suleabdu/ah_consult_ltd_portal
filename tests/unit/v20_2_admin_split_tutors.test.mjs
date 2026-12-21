// V20.2 admin dashboard split, fourth area: the Tutors (lecturers) page lives in js/admin/tutors.js.
// Checks it loads before the dashboard, the dashboard no longer carries its code, and the moved page
// still counts each tutor's work and sends the same changes (link/add, courses, plan, activate, delete).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html');
const dash = read('frontend/js/pages/admin-dashboard.js');
const src = read('frontend/js/admin/tutors.js');

assert.match(html, /<script src="\/js\/admin\/tutors\.js\?v=\d+"><\/script>(<script src="\/js\/admin\/[a-z-]+\.js\?v=\d+"><\/script>)*<script src="\/js\/pages\/admin-dashboard\.js\?v=[0-9.]+"><\/script>/, 'module loads before the dashboard');
for (const name of ['const lstats', 'data-la=', 'admin_add_lecturer', 'admin_delete_lecturer', "from('lecturer_courses')"]) assert.ok(!dash.includes(name), 'dashboard no longer contains ' + name);
assert.ok(!src.includes("from('lecturer_courses')"), 'tutor courses are saved only through admin_set_lecturer_courses');
assert.match(dash, /V\.lecturers=\(\)=>tutorsPage\?tutorsPage\.view\(\):/, 'dashboard renders the page through the module, with a fallback');
assert.match(dash, /if\(view==='lecturers'&&tutorsPage\)tutorsPage\.wire\(M\);/, 'dashboard wires the page through the module');
assert.ok(!/\$\(/.test(src), 'the page only looks inside its own area, not the whole document');

const J = v => JSON.parse(JSON.stringify(v));
const tick = () => new Promise(r => setTimeout(r, 0));
const submitted = a => ['submitted', 'paid'].includes(a.status);
const data = () => ({
  lects: [
    { id: 'l1', full_name: 'Tunde <i>Tutor</i>', email: 't@example.test', phone: '0800', is_active: true },
    { id: 'l2', full_name: 'Idle Tutor', email: 'i@example.test', is_active: false }
  ],
  lc: [{ lecturer_id: 'l1', course_code: 'CAD-B' }],
  courses: [{ code: 'CAD-B', name: 'AutoCAD', category: 'Beginner' }, { code: 'REV-B', name: 'Revit', category: 'Beginner' }],
  intakes: [{ id: 'i1', label: 'January 2027' }],
  apps: [
    { id: 'a1', status: 'paid', application_courses: [{ course_code: 'CAD-B' }] },
    { id: 'a2', status: 'paid', application_courses: [{ course_code: 'REV-B' }] },
    { id: 'a3', status: 'draft', application_courses: [{ course_code: 'CAD-B' }] }
  ],
  fb: [{ lecturer_id: 'l1', rating: 4, comment: 'Clear <b>teacher</b>', created_at: '2026-12-01T10:00:00Z' }, { lecturer_id: 'l1', rating: 5, comment: '', created_at: '2026-12-02T10:00:00Z' }],
  lectStats: [], lectures: [{ lecturer_id: 'l1' }, { lecturer_id: 'l1' }], assigns: [{ lecturer_id: 'l1' }],
  tutorAccounts: [{ id: 's-new', name: 'New Tutor', email: 'new@example.test', lecturer_id: null }, { id: 's-old', name: 'Linked', email: 'l@example.test', lecturer_id: 'l1' }]
});

function setup({ write = true, error = null } = {}) {
  const dom = new JSDOM('<!doctype html><body><main id="main"></main></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(src);
  const calls = [], toasts = [];
  let loads = 0, confirmAnswer = true;
  w.confirm = () => confirmAnswer;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const res = () => ({ error: error ? { message: error } : null });
  const sb = {
    rpc: async (fn, args) => { calls.push(['rpc', fn, args]); return res(); },
    from: table => ({
      insert: async rows => { calls.push(['insert', table, rows]); return res(); },
      delete: () => ({ eq: async (col, val) => { calls.push(['delete', table, col, val]); return res(); } })
    })
  };
  const modal = h => { const m = w.document.createElement('div'); m.className = 'mdl'; m.innerHTML = '<div class="mbox">' + h + '</div>'; w.document.body.appendChild(m); return m; };
  const page = w.AHAdminTutors.make({
    sb, D: data(), L: { lecturer: 'Tutor', lecturers: 'Tutors', courses: 'Courses' }, esc, submitted,
    tbl: (h, rows) => `<table><tbody>${rows.join('')}</tbody></table>`,
    trow: (h, cells) => `<tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`,
    toast: (m, e) => toasts.push([m, !!e]), modal, can: k => k === 'lect' && write,
    load: async () => { loads++; }, render: () => {}
  });
  const M = w.document.getElementById('main');
  M.innerHTML = page.view(); page.wire(M);
  return { w, M, calls, toasts, get loads() { return loads; }, setConfirm: v => { confirmAnswer = v; } };
}
const btn = (M, id, k) => M.querySelector(`[data-la="${k}"][data-id="${id}"]`);
const row = (M, id) => btn(M, id, 'view').closest('tr');
const cells = tr => [...tr.querySelectorAll('td')].map(td => td.textContent.trim());

{ // figures, escaping, buttons and the tutor picker
  const t = setup();
  assert.equal(t.M.querySelector('h1').textContent, 'Tutors');
  const c = cells(row(t.M, 'l1'));
  assert.match(c[0], /Tunde <i>Tutor<\/i>/); assert.ok(!row(t.M, 'l1').querySelector('i'), 'tutor names are escaped');
  assert.match(c[1], /AutoCAD \(Beginner\)/);
  assert.deepEqual(c.slice(2, 6), ['1', '2', '1', '4.5'], 'students (submitted or paid only), lectures, assignments, average rating');
  assert.match(cells(row(t.M, 'l2'))[0], /Inactive/); assert.match(cells(row(t.M, 'l2'))[1], /None assigned/);
  assert.equal(btn(t.M, 'l1', 'toggle').textContent, 'Deactivate'); assert.equal(btn(t.M, 'l2', 'toggle').textContent, 'Activate');
  assert.deepEqual([...t.M.querySelectorAll('#tutorList option')].map(o => o.value), ['New Tutor — new@example.test'], 'only tutor accounts not yet linked are offered');
}

{ // read-only: performance only
  const t = setup({ write: false });
  assert.ok(!t.M.querySelector('#addL'));
  assert.deepEqual([...t.M.querySelectorAll('[data-la]')].map(b => b.dataset.la), ['view', 'view']);
  assert.match(t.M.textContent, /Read-only view\./);
}

{ // add or link
  const t = setup();
  const $ = s => t.M.querySelector(s);
  $('#addL').click(); await tick();
  assert.deepEqual(t.toasts.at(-1), ['Select a registered tutor account or enter a new lecturer name.', true]); assert.equal(t.calls.length, 0);
  $('#tutorSearch').value = 'New Tutor — new@example.test'; $('#addL').click(); await tick();
  assert.deepEqual(J(t.calls.at(-1)), ['rpc', 'admin_add_lecturer', { p_staff: 's-new', p_name: '', p_email: '', p_phone: '' }]);
  assert.deepEqual(t.toasts.at(-1), ['Tutor account linked.', false]);
  $('#tutorSearch').value = ''; $('#ln').value = ' Ada Lecturer '; $('#le').value = 'ada@example.test'; $('#lp').value = '0801';
  $('#addL').click(); await tick();
  assert.deepEqual(J(t.calls.at(-1)), ['rpc', 'admin_add_lecturer', { p_staff: null, p_name: 'Ada Lecturer', p_email: 'ada@example.test', p_phone: '0801' }]);
  assert.deepEqual(t.toasts.at(-1), ['Lecturer added.', false]); assert.equal(t.loads, 2);
}

{ // activate, delete (with warning), assign courses
  const t = setup();
  btn(t.M, 'l2', 'toggle').click(); await tick();
  assert.deepEqual(J(t.calls.at(-1)), ['rpc', 'admin_set_lecturer_active', { p_id: 'l2', p_active: true }]);
  t.setConfirm(false); btn(t.M, 'l1', 'delete').click(); await tick();
  assert.equal(t.calls.length, 1, 'declining the warning deletes nothing');
  t.setConfirm(true); btn(t.M, 'l1', 'delete').click(); await tick();
  assert.deepEqual(J(t.calls.at(-1)), ['rpc', 'admin_delete_lecturer', { p_id: 'l1' }]);
  btn(t.M, 'l1', 'assign').click();
  const m = t.w.document.querySelector('.mdl');
  assert.ok(m.querySelector('input[value="CAD-B"]').checked && !m.querySelector('input[value="REV-B"]').checked, 'current courses ticked');
  m.querySelector('input[value="REV-B"]').checked = true;
  const before = t.calls.length;
  m.querySelector('#sv').click(); await tick();
  assert.deepEqual(J(t.calls.slice(before)), [['rpc', 'admin_set_lecturer_courses', { p_lecturer: 'l1', p_courses: ['CAD-B', 'REV-B'] }]], 'one database step, no separate delete and insert');
  assert.ok(!t.w.document.querySelector('.mdl'));
}

{ // a refused course save keeps the dialog open so nothing is lost
  const t = setup({ error: 'Unknown course: REV-B' });
  btn(t.M, 'l1', 'assign').click();
  const m = t.w.document.querySelector('.mdl');
  m.querySelector('#sv').click(); await tick();
  assert.deepEqual(t.toasts.at(-1), ['Unknown course: REV-B', true]);
  assert.ok(t.w.document.querySelector('.mdl') && !m.querySelector('#sv').disabled, 'dialog stays open and Save can be pressed again');
  assert.ok(!t.calls.some(c => c[0] === 'delete' || c[0] === 'insert'), 'no direct table writes');
  assert.equal(t.loads, 0);
}

{ // plan a lecture: needs a course, a title and a time
  const t = setup();
  btn(t.M, 'l2', 'plan').click(); await tick();
  assert.deepEqual(t.toasts.at(-1), ['Assign at least one course to this tutor first.', true]);
  btn(t.M, 'l1', 'plan').click();
  const m = t.w.document.querySelector('.mdl');
  assert.deepEqual([...m.querySelectorAll('#plc option')].map(o => o.value), ['CAD-B'], 'only the tutor\'s own courses');
  m.querySelector('#plsv').click(); await tick();
  assert.deepEqual(t.toasts.at(-1), ['Enter a lecture title.', true]);
  m.querySelector('#plt').value = 'Week 3: Layers'; m.querySelector('#plsv').click(); await tick();
  assert.deepEqual(t.toasts.at(-1), ['Choose the date and time.', true]); assert.equal(t.calls.length, 0);
  m.querySelector('#pld').value = '2027-01-20T10:00'; m.querySelector('#pli').value = 'i1'; m.querySelector('#plx').value = '  Bring laptops ';
  m.querySelector('#plsv').click(); await tick();
  assert.deepEqual(J(t.calls.at(-1)), ['insert', 'lectures', { lecturer_id: 'l1', course_code: 'CAD-B', intake_id: 'i1', title: 'Week 3: Layers', description: 'Bring laptops', held_at: new Date('2027-01-20T10:00').toISOString() }]);
  assert.deepEqual(t.toasts.at(-1), ['Lecture planned for Tunde <i>Tutor</i>.', false]);
}

{ // performance: comments shown as text
  const t = setup();
  btn(t.M, 'l1', 'view').click();
  const m = t.w.document.querySelector('.mdl');
  assert.match(m.textContent, /Clear <b>teacher<\/b>/); assert.ok(!m.querySelector('li b'), 'comments are escaped');
  assert.equal(m.querySelectorAll('.card b')[3].textContent, '4.5');
}

{ // a refused change shows the message and does not reload
  const t = setup({ error: 'permission denied' });
  btn(t.M, 'l1', 'toggle').click(); await tick();
  assert.deepEqual(t.toasts.at(-1), ['permission denied', true]); assert.equal(t.loads, 0);
}

console.log('PASS V20.2 admin split: Tutors module counts tutor work and sends the same tutor changes');
