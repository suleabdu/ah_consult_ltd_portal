// V20.2 admin dashboard split, first area: the Payment methods page lives in js/admin/payment-methods.js.
// Checks the page is loaded before the dashboard, the dashboard no longer carries its code, and the
// moved page still renders, escapes provider text and sends the same admin-settings actions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html');
const dash = read('frontend/js/pages/admin-dashboard.js');
const src = read('frontend/js/admin/payment-methods.js');

assert.match(html, /<script src="\/js\/admin\/payment-methods\.js\?v=\d+"><\/script>(<script src="\/js\/admin\/[a-z-]+\.js\?v=\d+"><\/script>)*<script src="\/js\/pages\/admin-dashboard\.js\?v=[0-9.]+"><\/script>/, 'module loads before the dashboard');
for (const name of ['function provForm', 'function editProvider', 'const cfgSummary', 'const KINDS']) assert.ok(!dash.includes(name), 'dashboard no longer defines ' + name);
assert.match(dash, /V\.payset=\(\)=>payMethods\?payMethods\.view\(\):/, 'dashboard renders the page through the module, with a fallback');
assert.match(dash, /if\(view==='payset'&&payMethods\)payMethods\.wire\(M\);/, 'dashboard wires the page through the module');

function setup({ isAdmin = true, prov } = {}) {
  const dom = new JSDOM('<!doctype html><body><main id="main"></main></body>', { runScripts: 'outside-only' });
  const w = dom.window;
  w.eval(src);
  const calls = [], toasts = [];
  let loads = 0, renders = 0, confirmAnswer = true;
  w.confirm = () => confirmAnswer;
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const modal = h => { const m = w.document.createElement('div'); m.className = 'mdl'; m.innerHTML = '<div class="mbox">' + h + '</div>'; w.document.body.appendChild(m); return m; };
  const D = { errs: [], prov: prov || [
    { id: 'p1', kind: 'upperlink', label: 'Upperlink <b>test</b>', mode: 'test', enabled: true, is_default: true, config: { merchant_id: 'M1' }, secret_hints: { secret_key: '…ab12' } },
    { id: 'p2', kind: 'manual', label: 'Bank', mode: 'live', enabled: false, is_default: false, config: { bank_name: 'Example Bank' }, secret_hints: {} }] };
  const page = w.AHAdminPayments.make({
    D, isAdmin, esc, modal, fnUrl: n => 'https://x.test/functions/v1/' + n,
    toast: (m, e) => toasts.push([m, !!e]),
    api: async (fn, body) => { calls.push([fn, body]); return body.action === 'provider_test' ? { ok: true, message: 'Works <ok>' } : {}; },
    load: async () => { loads++; }, render: () => { renders++; }
  });
  const M = w.document.getElementById('main');
  M.innerHTML = page.view(); page.wire(M);
  return { w, M, D, page, calls, toasts, get loads() { return loads; }, get renders() { return renders; }, setConfirm: v => { confirmAnswer = v; } };
}
const J = v => JSON.parse(JSON.stringify(v));
const tick = () => new Promise(r => setTimeout(r, 0));
const card = (M, id) => M.querySelector(`[data-p="${id}"]`);

{ // render and escaping
  const t = setup();
  assert.equal(t.M.querySelector('h1').textContent, 'Payment methods');
  assert.ok(!t.M.querySelector('[data-p="p1"] b b'), 'provider label is escaped');
  assert.match(card(t.M, 'p1').textContent, /Upperlink <b>test<\/b>/);
  assert.match(card(t.M, 'p1').textContent, /ACTIVE/);
  assert.match(card(t.M, 'p2').textContent, /Disabled/);
  assert.match(t.M.textContent, /https:\/\/x\.test\/functions\/v1\/upperlink-webhook/);
  assert.ok(!card(t.M, 'p1').querySelector('[data-pa="default"]'), 'the active method cannot be activated or deleted again');
  assert.ok(card(t.M, 'p2').querySelector('[data-pa="del"]'));
}

{ // make active (live needs confirmation), toggle, delete, test
  const t = setup();
  t.setConfirm(false); card(t.M, 'p2').querySelector('[data-pa="default"]').click(); await tick();
  assert.equal(t.calls.length, 0, 'declining the live warning sends nothing');
  t.setConfirm(true); card(t.M, 'p2').querySelector('[data-pa="default"]').click(); await tick();
  assert.deepEqual(J(t.calls.at(-1)), ['admin-settings', { action: 'provider_default', id: 'p2' }]);
  card(t.M, 'p2').querySelector('[data-pa="toggle"]').click(); await tick();
  assert.deepEqual(J(t.calls.at(-1)), ['admin-settings', { action: 'provider_toggle', id: 'p2', enabled: true }]);
  card(t.M, 'p2').querySelector('[data-pa="del"]').click(); await tick();
  assert.deepEqual(J(t.calls.at(-1)), ['admin-settings', { action: 'provider_delete', id: 'p2' }]);
  assert.equal(t.loads, 3); assert.equal(t.renders, 3);
  card(t.M, 'p1').querySelector('[data-pa="test"]').click(); await tick();
  assert.deepEqual(J(t.calls.at(-1)), ['admin-settings', { action: 'provider_test', id: 'p1' }]);
  const m = t.w.document.querySelector('.mdl');
  assert.match(m.textContent, /Connection works/); assert.match(m.textContent, /Works <ok>/, 'provider answer is shown as text');
}

{ // add a method: the form follows the chosen type, secrets go separately, a name is required
  const t = setup();
  t.M.querySelector('#addP').click();
  const m = t.w.document.querySelector('.mdl');
  assert.ok(m.querySelector('#f_merchant_id'), 'Upperlink fields by default');
  const kind = m.querySelector('#p_kind'); kind.value = 'monnify'; kind.onchange({ target: kind });
  assert.ok(m.querySelector('#f_contract_code') && m.querySelector('#s_api_key'), 'Monnify fields after switching');
  assert.equal(m.querySelector('#s_api_key').type, 'password');
  m.querySelector('#p_save').click(); await tick();
  assert.equal(t.calls.length, 0); assert.deepEqual(t.toasts.at(-1), ['Give this method a name.', true]);
  m.querySelector('#p_label').value = 'Monnify (test)'; m.querySelector('#f_contract_code').value = ' C1 '; m.querySelector('#s_api_key').value = 'k';
  m.querySelector('#p_save').click(); await tick();
  const [fn, body] = t.calls.at(-1);
  assert.equal(fn, 'admin-settings'); assert.equal(body.action, 'provider_save'); assert.equal(body.kind, 'monnify'); assert.equal(body.mode, 'test');
  assert.equal(body.config.contract_code, 'C1'); assert.equal(body.secrets.api_key, 'k'); assert.ok(!('api_key' in body.config), 'secrets never go in config');
  assert.ok(!t.w.document.querySelector('.mdl'), 'dialog closes after saving');
}

{ // edit keeps the type fixed and shows saved key hints without the key
  const t = setup();
  card(t.M, 'p1').querySelector('[data-pa="edit"]').click();
  const m = t.w.document.querySelector('.mdl');
  assert.ok(m.querySelector('#p_kind').disabled);
  assert.match(m.querySelector('#s_secret_key').placeholder, /Saved …ab12\. Leave blank to keep it\./);
  assert.equal(m.querySelector('#f_merchant_id').value, 'M1');
}

{ // read-only roles: no buttons, nothing wired
  const t = setup({ isAdmin: false });
  assert.ok(!t.M.querySelector('#addP') && !t.M.querySelector('[data-pa]'));
  assert.match(t.M.textContent, /view-only access/);
}

console.log('PASS V20.2 admin split: Payment methods module renders, escapes and sends the same actions');
