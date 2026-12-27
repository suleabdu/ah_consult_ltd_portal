// V20.2 admin dashboard split, third area: the Start dates (intakes) page lives in js/admin/intakes.js.
// Checks it loads before the dashboard, the dashboard no longer carries its code, and the moved page
// still shows each intake's state, checks dates and writes the same changes to the intakes table.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html');
const dash = read('frontend/js/pages/admin-dashboard.js');
const src = read('frontend/js/admin/intakes.js');

assert.match(html, /<script src="\/js\/admin\/intakes\.js\?v=\d+"><\/script>(<script src="\/js\/admin\/[a-z-]+\.js\?v=\d+"><\/script>)*<script src="\/js\/pages\/admin-dashboard\.js\?v=[0-9.]+"><\/script>/, 'module loads before the dashboard');
for (const name of ["data-ia=", "Close this intake now?", "sb.from('intakes').insert", "sb.from('intakes').update"]) assert.ok(!dash.includes(name), 'dashboard no longer contains ' + name);
assert.match(dash, /V\.intakes=\(\)=>intakesPage\?intakesPage\.view\(\):/, 'dashboard renders the page through the module, with a fallback');
assert.match(dash, /if\(view==='intakes'&&intakesPage\)intakesPage\.wire\(M\);/, 'dashboard wires the page through the module');
assert.ok(!/\$\(/.test(src), 'the page only looks inside its own area, not the whole document');

const DAY = 864e5, iso = ms => new Date(ms).toISOString();
const now = Date.now();
const INTAKES = [
  { id: 'open1', label: 'January <b>2027</b>', is_active: true, opens_at: iso(now - 10 * DAY), closes_at: iso(now + 20 * DAY) },
  { id: 'soon1', label: 'May 2027', is_active: true, opens_at: iso(now + 30 * DAY), closes_at: iso(now + 60 * DAY) },
  { id: 'shut1', label: 'September 2026', is_active: false, opens_at: iso(now - 90 * DAY), closes_at: iso(now - 30 * DAY) }
];
const J = v => JSON.parse(JSON.stringify(v));
const tick = () => new Promise(r => setTimeout(r, 0));
const intakeState = i => { const n = Date.now(); if (!i.is_active || (i.closes_at && n > +new Date(i.closes_at))) return ['bad', 'Closed']; if (i.opens_at && n < +new Date(i.opens_at)) return ['wait', 'Scheduled']; return ['ok', 'Open']; };
const dateIso = (d, end) => d ? new Date(d + (end ? 'T23:59:59' : 'T00:00:00')).toISOString() : null;
const day = x => x ? new Date(x).toLocaleDateString('en-CA') : '';

function setup({ write = true, dbError = null, isAdmin = true, use = [], intakes = INTAKES } = {}) {
  const dom = new JSDOM('<!doctype html><body><main id="main"></main></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(src);
  const writes = [], toasts = [], calls = [];
  let loads = 0, confirmAnswer = true;
  w.confirm = () => confirmAnswer;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const modal = h => { const m = w.document.createElement('div'); m.className = 'mdl'; m.innerHTML = h; w.document.body.append(m); return m; };
  const sb = { rpc: async (name, args) => { if (name === 'admin_intake_use') return { data: use }; calls.push([name, J(args)]); return { error: dbError ? { message: dbError } : null }; }, from: table => ({
    insert: async row => { writes.push(['insert', table, row]); return { error: dbError ? { message: dbError } : null }; },
    update: patch => ({ eq: async (col, val) => { writes.push(['update', table, patch, col, val]); return { error: dbError ? { message: dbError } : null }; } })
  }) };
  const page = w.AHAdminIntakes.make({
    sb, D: { intakes: intakes.filter(i => !i.archived_at), allIntakes: intakes.map(i => ({ ...i })) }, L: { intake: 'Start date', people: 'Applications' }, esc, day,
    live: () => [{ intake_id: 'open1' }, { intake_id: 'open1' }, { intake_id: 'soon1' }], intakeState, dateIso,
    toast: (m, e) => toasts.push([m, !!e]), can: k => k === 'intake' && write, modal, isAdmin,
    load: async () => { loads++; }, render: () => {}
  });
  const M = w.document.getElementById('main');
  M.innerHTML = page.view(); page.wire(M);
  return { w, M, writes, toasts, calls, q: x => w.document.querySelector(x), get loads() { return loads; }, setConfirm: v => { confirmAnswer = v; } };
}
const box = (M, id) => M.querySelector(`[data-i="${id}"]`);

{ // states, counts, escaping, the right close/reopen button
  const t = setup();
  assert.equal(t.M.querySelector('h1').textContent, 'Start dates (intakes)');
  assert.ok(!box(t.M, 'open1').querySelector('b b'), 'intake names are escaped');
  assert.match(box(t.M, 'open1').textContent, /January <b>2027<\/b>/);
  assert.match(box(t.M, 'open1').textContent, /Open/); assert.match(box(t.M, 'open1').textContent, /2 applications/);
  assert.match(box(t.M, 'soon1').textContent, /Scheduled/);
  assert.match(box(t.M, 'soon1').textContent, /1 application(?!s)/, 'one application, not "1 applications"');
  assert.match(box(t.M, 'shut1').textContent, /0 applications/);
  assert.match(box(t.M, 'shut1').textContent, /Closed/);
  assert.ok(box(t.M, 'open1').querySelector('[data-ia="close"]') && !box(t.M, 'open1').querySelector('[data-ia="open"]'));
  assert.ok(box(t.M, 'shut1').querySelector('[data-ia="open"]') && !box(t.M, 'shut1').querySelector('[data-ia="close"]'));
}

{ // read-only: no buttons, no form, nothing wired
  const t = setup({ write: false });
  assert.ok(!t.M.querySelector('#addI') && !t.M.querySelector('[data-ia]'));
  assert.match(t.M.textContent, /read-only access/);
}

{ // create: required fields, date order, then insert
  const t = setup();
  const $ = s => t.M.querySelector(s);
  $('#addI').click(); await tick();
  assert.deepEqual(t.toasts.at(-1), ['Enter a name, opening date and closing date.', true]);
  $('#nl').value = '  March 2027 Intake '; $('#no').value = '2027-03-01'; $('#nc').value = '2027-02-01';
  $('#addI').click(); await tick();
  assert.deepEqual(t.toasts.at(-1), ['The closing date must be after the opening date.', true]);
  assert.equal(t.writes.length, 0);
  $('#nc').value = '2027-03-31'; $('#addI').click(); await tick();
  assert.deepEqual(J(t.writes.at(-1)), ['insert', 'intakes', { label: 'March 2027 Intake', year: 2027, month: 3, opens_at: dateIso('2027-03-01'), closes_at: dateIso('2027-03-31', 1), is_active: true }]);
  assert.deepEqual(t.toasts.at(-1), ['Created.', false]); assert.equal(t.loads, 1);
}

const clickIn = async (t, id, k) => { box(t.M, id).querySelector(`[data-ia="${k}"]`).click(); await tick(); await tick(); };
{ // edit name and dates in one window: an untouched date is sent back exactly as it was
  const t = setup();
  await clickIn(t, 'open1', 'edit');
  assert.equal(t.q('#ieName').value, 'January <b>2027</b>'); assert.ok(!t.q('.mdl h3 b'), 'the name is escaped in the window');
  t.q('#ieName').value = ' January 2027 weekend '; t.q('#ieClose').value = '2020-01-01'; t.q('#ieGo').click(); await tick();
  assert.match(t.q('.in-err').textContent, /closing date must be after/); assert.equal(t.calls.length, 0);
  t.q('#ieClose').value = '2031-02-05'; t.q('#ieGo').click(); await tick(); await tick();
  assert.deepEqual(t.calls, [['admin_update_intake', { p_id: 'open1', p_label: 'January 2027 weekend', p_opens: INTAKES[0].opens_at, p_closes: dateIso('2031-02-05', 1) }]]);
  assert.equal(t.q('.mdl'), null); assert.equal(t.writes.length, 0); assert.equal(t.loads, 1);
}
{ // close now asks first; reopening needs a closing date in the future
  const t = setup();
  t.setConfirm(false); await clickIn(t, 'open1', 'close'); assert.equal(t.writes.length, 0, 'declining the warning keeps the intake open');
  t.setConfirm(true); await clickIn(t, 'open1', 'close');
  const [, , patch, , id] = t.writes.at(-1);
  assert.equal(id, 'open1'); assert.equal(patch.is_active, false); assert.ok(Math.abs(new Date(patch.closes_at) - Date.now()) < 60000, 'closes now');
  await clickIn(t, 'shut1', 'open'); assert.equal(t.q('#ieClose').value, '', 'a past closing date is not offered again');
  t.q('#ieClose').value = day(now - DAY); t.q('#ieGo').click(); await tick(); assert.match(t.q('.in-err').textContent, /in the future/); assert.equal(t.calls.length, 0);
  const future = day(now + 40 * DAY); t.q('#ieClose').value = future; t.q('#ieGo').click(); await tick(); await tick();
  assert.equal(t.calls[0][1].p_closes, dateIso(future, 1)); assert.deepEqual(J(t.writes.at(-1)), ['update', 'intakes', { is_active: true }, 'id', 'shut1']);
}
{ // archive asks first, archived ones wait apart and can be restored
  const old = { id: 'old1', label: 'March 2025', is_active: false, archived_at: iso(now - DAY), opens_at: iso(now - 900 * DAY), closes_at: iso(now - 800 * DAY) }, t = setup({ intakes: [...INTAKES, old] });
  assert.ok(t.M.querySelector('.in-old [data-i="old1"]') && !t.M.querySelector('.in-old [data-i="open1"]')); assert.equal(t.M.querySelector('.in-old summary').textContent, 'Archived (1)');
  assert.ok(!box(t.M, 'old1').querySelector('[data-ia="edit"],[data-ia="open"]'), 'an archived intake is restored first');
  t.setConfirm(false); await clickIn(t, 'shut1', 'archive'); assert.equal(t.calls.length, 0);
  t.setConfirm(true); await clickIn(t, 'shut1', 'archive'); await clickIn(t, 'old1', 'restore');
  assert.deepEqual(t.calls, [['admin_archive_intake', { p_id: 'shut1', p_archive: true }], ['admin_archive_intake', { p_id: 'old1', p_archive: false }]]);
}
{ // delete: administrators only, and only what the database reports as unused
  const use = [{ id: 'open1', used: { applications: 2 } }, { id: 'soon1', used: {} }], t = setup({ use }); await tick();
  assert.deepEqual([...t.M.querySelectorAll('[data-ia="delete"]:not([hidden])')].map(b => b.closest('[data-i]').dataset.i), ['soon1'], 'used or unknown intakes are not offered');
  await clickIn(t, 'soon1', 'delete'); t.q('#idWhy').value = 'Created by mistake'; t.q('#idName').value = 'May 2027'; t.q('#idGo').click(); await tick(); await tick();
  assert.deepEqual(t.calls, [['admin_delete_intake', { p_id: 'soon1', p_confirm: 'May 2027', p_reason: 'Created by mistake' }]]);
  assert.equal(setup({ use, isAdmin: false }).M.querySelector('[data-ia="delete"]'), null, 'other roles never see Delete');
}
{ // a refused change shows the message in the window, keeps it open and does not reload
  const t = setup({ dbError: 'Another intake already has this name' });
  await clickIn(t, 'open1', 'edit'); t.q('#ieGo').click(); await tick(); await tick();
  assert.equal(t.q('.in-err').textContent, 'Another intake already has this name'); assert.equal(t.q('#ieGo').disabled, false); assert.equal(t.loads, 0);
}

console.log('PASS V20.2 admin split: Start dates module shows intake states and writes the same intake changes');
