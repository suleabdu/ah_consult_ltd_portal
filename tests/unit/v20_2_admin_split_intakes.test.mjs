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

function setup({ write = true, dbError = null } = {}) {
  const dom = new JSDOM('<!doctype html><body><main id="main"></main></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(src);
  const writes = [], toasts = [];
  let loads = 0, confirmAnswer = true;
  w.confirm = () => confirmAnswer;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const sb = { from: table => ({
    insert: async row => { writes.push(['insert', table, row]); return { error: dbError ? { message: dbError } : null }; },
    update: patch => ({ eq: async (col, val) => { writes.push(['update', table, patch, col, val]); return { error: dbError ? { message: dbError } : null }; } })
  }) };
  const page = w.AHAdminIntakes.make({
    sb, D: { intakes: INTAKES.map(i => ({ ...i })) }, L: { intake: 'Start date', people: 'Applications' }, esc, day,
    live: () => [{ intake_id: 'open1' }, { intake_id: 'open1' }, { intake_id: 'soon1' }], intakeState, dateIso,
    toast: (m, e) => toasts.push([m, !!e]), can: k => k === 'intake' && write,
    load: async () => { loads++; }, render: () => {}
  });
  const M = w.document.getElementById('main');
  M.innerHTML = page.view(); page.wire(M);
  return { w, M, writes, toasts, get loads() { return loads; }, setConfirm: v => { confirmAnswer = v; } };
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
  assert.equal(box(t.M, 'open1').querySelector('[data-f="o"]').value, day(INTAKES[0].opens_at));
}

{ // read-only: dates locked, no buttons, no form, nothing wired
  const t = setup({ write: false });
  assert.ok(!t.M.querySelector('#addI') && !t.M.querySelector('[data-ia]'));
  assert.ok([...t.M.querySelectorAll('[data-f]')].every(x => x.disabled));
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

{ // save dates, close now (with confirmation), reopen (needs a future closing date)
  const t = setup();
  const o = box(t.M, 'open1').querySelector('[data-f="o"]'), c = box(t.M, 'open1').querySelector('[data-f="c"]');
  o.value = '2027-01-05'; c.value = '2027-02-05';
  box(t.M, 'open1').querySelector('[data-ia="save"]').click(); await tick();
  assert.deepEqual(J(t.writes.at(-1)), ['update', 'intakes', { opens_at: dateIso('2027-01-05'), closes_at: dateIso('2027-02-05', 1) }, 'id', 'open1']);
  t.setConfirm(false); box(t.M, 'open1').querySelector('[data-ia="close"]').click(); await tick();
  assert.equal(t.writes.length, 1, 'declining the warning keeps the intake open');
  t.setConfirm(true); box(t.M, 'open1').querySelector('[data-ia="close"]').click(); await tick();
  const [, , patch, , id] = t.writes.at(-1);
  assert.equal(id, 'open1'); assert.equal(patch.is_active, false); assert.ok(Math.abs(new Date(patch.closes_at) - Date.now()) < 60000, 'closes now');
  box(t.M, 'shut1').querySelector('[data-ia="open"]').click(); await tick();
  assert.deepEqual(t.toasts.at(-1), ['Set a closing date in the future first, then reopen.', true]);
  assert.equal(t.writes.length, 2, 'a past closing date cannot be reopened');
  const future = new Date(now + 40 * DAY).toLocaleDateString('en-CA');
  box(t.M, 'shut1').querySelector('[data-f="c"]').value = future;
  box(t.M, 'shut1').querySelector('[data-ia="open"]').click(); await tick();
  assert.deepEqual(J(t.writes.at(-1)), ['update', 'intakes', { is_active: true, closes_at: dateIso(future, 1), opens_at: dateIso(day(INTAKES[2].opens_at)) }, 'id', 'shut1']);
}

{ // a refused write shows the message and does not reload
  const t = setup({ dbError: 'permission denied for table intakes' });
  box(t.M, 'open1').querySelector('[data-ia="save"]').click(); await tick();
  assert.deepEqual(t.toasts.at(-1), ['permission denied for table intakes', true]); assert.equal(t.loads, 0);
}

console.log('PASS V20.2 admin split: Start dates module shows intake states and writes the same intake changes');
