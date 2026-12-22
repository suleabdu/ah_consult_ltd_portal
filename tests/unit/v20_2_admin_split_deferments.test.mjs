// V20.2 admin dashboard split, sixth area: the Deferral requests page lives in js/admin/deferments.js.
// Checks it loads before the dashboard, the dashboard no longer carries its code, and the moved page
// still lists requests safely, offers decisions only to staff who may decide, and saves them through
// admin_review_deferment (a rejection needs a note).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html');
const dash = read('frontend/js/pages/admin-dashboard.js');
const src = read('frontend/js/admin/deferments.js');

assert.match(html, /<script src="\/js\/admin\/deferments\.js\?v=\d+"><\/script>(<script src="\/js\/admin\/[a-z-]+\.js\?v=\d+"><\/script>)*<script src="\/js\/pages\/admin-dashboard\.js\?v=[0-9.]+"><\/script>/, 'module loads before the dashboard');
for (const name of ['data-def=', "admin_review_deferment", 'Reject deferment']) assert.ok(!dash.includes(name), 'dashboard no longer contains ' + name);
assert.match(dash, /V\.deferments=\(\)=>defermentsPage\?defermentsPage\.view\(\):/, 'dashboard renders the page through the module, with a fallback');
assert.match(dash, /if\(view==='deferments'&&defermentsPage\)defermentsPage\.wire\(M\);/);
assert.ok(!/\$\(/.test(src), 'the page only looks inside its own area');

const ROWS = [
  { id: 'd1', status: 'pending', reason: 'Travel <b>abroad</b>', course_codes: ['CAD-B', 'REV-B'], applications: { student_id: 'AHS-1', form_data: { firstName: 'Ada', surname: 'Obi' } }, intakes: { label: 'January 2027' } },
  { id: 'd2', status: 'approved', reason: 'Illness', admin_note: 'Approved by office', course_codes: ['CAD-B'], applications: { student_id: 'AHS-2', profiles: { full_name: 'Bola Ade' } }, intakes: { label: 'May 2027' } },
  { id: 'd3', status: 'cancelled', reason: 'Changed mind', course_codes: [], applications: null, intakes: null }
];
const J = v => JSON.parse(JSON.stringify(v));
const tick = () => new Promise(r => setTimeout(r, 0));

function setup({ decide = true, rows = ROWS, error = null, note = 'Course full' } = {}) {
  const dom = new JSDOM('<!doctype html><body><main id="main"></main></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(src);
  const calls = [], toasts = [], asked = [];
  let loads = 0, renders = 0;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sb = { rpc: async (name, args) => { calls.push([name, J(args)]); return { error }; } };
  const page = w.AHAdminDeferments.make({ sb, D: { deferments: rows }, esc, can: k => k === 'adm' && decide, askNote: async (...a) => { asked.push(a); return note; }, toast: (m, bad) => toasts.push([m, !!bad]), load: async () => { loads++; }, render: () => { renders++; } });
  const M = w.document.getElementById('main');
  M.innerHTML = page.view(); page.wire(M);
  return { M, calls, toasts, asked, counts: () => ({ loads, renders }) };
}

// List: names from the form or profile, escaped text, state pills, office notes.
let t = setup();
const items = [...t.M.querySelectorAll('.item')];
assert.equal(items.length, 3);
assert.equal(items[0].querySelector('b').textContent, 'Ada Obi');
assert.equal(items[1].querySelector('b').textContent, 'Bola Ade');
assert.equal(items[2].querySelector('b').textContent, '-');
assert.ok(items[0].innerHTML.includes('Travel &lt;b&gt;abroad&lt;/b&gt;'), 'reason is escaped');
assert.ok(items[0].textContent.includes('CAD-B, REV-B'));
assert.deepEqual(items.map(i => i.querySelector('.pill').className), ['pill wait', 'pill ok', 'pill none']);
assert.ok(items[1].textContent.includes('Office note: Approved by office'));
assert.equal(t.M.querySelectorAll('[data-def]').length, 2, 'only the pending request has decision buttons');

// Approve: saved through the database function, then reloaded.
t.M.querySelector('[data-def="approved"]').click(); await tick(); await tick();
assert.deepEqual(t.calls, [['admin_review_deferment', { p_id: 'd1', p_decision: 'approved', p_note: null }]]);
assert.deepEqual(t.toasts, [['Deferment approved.', false]]);
assert.deepEqual(t.counts(), { loads: 1, renders: 1 });

// Reject needs a note; cancelling the note changes nothing.
t = setup({ note: null });
t.M.querySelector('[data-def="rejected"]').click(); await tick(); await tick();
assert.equal(t.asked.length, 1); assert.deepEqual(t.calls, [], 'no note, no change');
t = setup();
t.M.querySelector('[data-def="rejected"]').click(); await tick(); await tick();
assert.deepEqual(t.calls, [['admin_review_deferment', { p_id: 'd1', p_decision: 'rejected', p_note: 'Course full' }]]);
assert.deepEqual(t.toasts, [['Deferment rejected.', false]]);

// Buttons are locked while saving; an error is shown and the buttons come back.
t = setup({ error: { message: 'Permission denied' } });
const btn = t.M.querySelector('[data-def="approved"]');
btn.click();
assert.ok([...t.M.querySelectorAll('[data-def]')].every(b => b.disabled), 'no second click while saving');
await tick(); await tick();
assert.deepEqual(t.toasts, [['Permission denied', true]]);
assert.ok([...t.M.querySelectorAll('[data-def]')].every(b => !b.disabled));
assert.deepEqual(t.counts(), { loads: 0, renders: 0 });

// Staff who may not decide see the list without buttons; an empty list says so.
assert.equal(setup({ decide: false }).M.querySelectorAll('[data-def]').length, 0);
assert.equal(setup({ rows: [] }).M.querySelector('.notice').textContent, 'No deferment requests.');
console.log('PASS V20.2 admin split: Deferral requests page in its own file');
