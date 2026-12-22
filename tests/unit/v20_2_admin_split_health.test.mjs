// V20.2 admin dashboard split, seventh area: the System health page lives in js/admin/health.js.
// Checks it loads before the dashboard, the dashboard no longer carries its code, and the moved page
// still loads the counts through system_health_snapshot only for staff allowed to see them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html');
const dash = read('frontend/js/pages/admin-dashboard.js');
const src = read('frontend/js/admin/health.js');

assert.match(html, /<script src="\/js\/admin\/health\.js\?v=\d+"><\/script>(<script src="\/js\/admin\/[a-z-]+\.js\?v=\d+"><\/script>)*<script src="\/js\/pages\/admin-dashboard\.js\?v=[0-9.]+"><\/script>/, 'module loads before the dashboard');
for (const name of ['system_health_snapshot', 'healthKpi', 'Communications failed']) assert.ok(!dash.includes(name), 'dashboard no longer contains ' + name);
assert.match(dash, /V\.health=\(\)=>healthPage\?healthPage\.view\(\):/);
assert.match(dash, /if\(view==='health'&&healthPage\)healthPage\.wire\(M\);/);
assert.match(dash, /canSee:\(\)=>lvl\('governance_health'\)!=='none'/, 'same permission as before');
assert.ok(!/\$\(/.test(src), 'the page only looks inside its own area');

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function setup({ see = true, result }) {
  const dom = new JSDOM('<!doctype html><main id="main"></main>', { runScripts: 'outside-only' });
  const w = dom.window; w.eval(src);
  const calls = [];
  const sb = { rpc: name => { calls.push(name); return result; } };
  // swr: run the fetch, then draw (or fail when draw throws), like the dashboard's cache helper.
  const swr = (key, fetch, draw, fail) => { calls.push('swr:' + key); try { draw(fetch()); } catch (e) { fail(e); } };
  const page = w.AHAdminHealth.make({ sb, esc, swr, canSee: () => see });
  const M = w.document.getElementById('main'); M.innerHTML = page.view(); page.wire(M);
  return { M, calls };
}

let t = setup({ result: { data: { database: 'ok', applications: 12, communications_failed: 0, sheet_failed: '<b>2</b>' } } });
assert.deepEqual(t.calls, ['swr:health', 'system_health_snapshot']);
const cards = [...t.M.querySelectorAll('#healthKpi .card')].map(c => [c.querySelector('small').textContent, c.querySelector('b').textContent]);
assert.equal(cards.length, 9);
assert.deepEqual(cards[0], ['Database', 'ok']);
assert.deepEqual(cards[4], ['Communications failed', '0'], 'zero is shown as 0');
assert.deepEqual(cards[2], ['Notifications 24h', '-'], 'a missing count shows a dash, not "undefined"');
assert.equal(t.M.querySelector('#healthKpi .card:nth-child(7) b').innerHTML, '&lt;b&gt;2&lt;/b&gt;', 'values are escaped');

t = setup({ result: { error: { message: 'Permission denied' } } });
assert.equal(t.M.querySelector('.warnbox').textContent, 'Permission denied');

t = setup({ see: false, result: { data: {} } });
assert.deepEqual(t.calls, [], 'nothing is loaded for staff who may not see it');
assert.equal(t.M.querySelector('h1').textContent, 'System health');
console.log('PASS V20.2 admin split: System health page in its own file');
