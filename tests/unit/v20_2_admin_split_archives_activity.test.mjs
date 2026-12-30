// V20.2 admin dashboard split, area 13: the Activity log lives in js/admin/. (Archived records are a filter of Applicants and Students since V20.34.)
// (Careers data deletion requests, area 12, is covered by recruitment_deletion_ui.dom.test.mjs.)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html'), dash = read('frontend/js/pages/admin-dashboard.js');
const J = v => JSON.parse(JSON.stringify(v)), tick = () => new Promise(r => setTimeout(r, 5));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
for (const [file, id, page] of [['activity', 'audit', 'activityPage']]) {
  const at = html.indexOf(`<script src="/js/admin/${file}.js?v=`);
  assert.ok(at > -1 && at < html.indexOf('/js/pages/admin-dashboard.js'), file + ' loads before the dashboard');
  assert.ok(dash.includes(`V.${id}=()=>${page}?${page}.view():`), file + ' has a fallback');
  assert.ok(dash.includes(`if(view==='${id}'&&${page})${page}.wire(M);`));
}
for (const g of ['admin_restore_application', 'auditBox']) assert.ok(!dash.includes(g), 'dashboard no longer contains ' + g);
assert.match(dash, /AHAdminActivity\.make\(\{sb,canSee:\(\)=>lvl\('governance_audit'\)!=='none'\}\)/, 'same permission as before');

function win(file) { const w = new JSDOM('<!doctype html><main id="main"></main>', { runScripts: 'outside-only' }).window; w.eval(read(`frontend/js/admin/${file}.js`)); return [w, w.document.getElementById('main')]; }

function activity(see, loaded = true) {
  const [w, M] = win('activity'), mounts = [], sb = {};
  if (loaded) w.AHActivityLog = { mount: (box, db) => mounts.push([box.id, db === sb]) };
  const page = w.AHAdminActivity.make({ sb, canSee: () => see }); M.innerHTML = page.view(); page.wire(M);
  return { M, mounts };
}
assert.deepEqual(activity(true).mounts, [['auditBox', true]]);
let t = activity(false); assert.deepEqual(t.mounts, []); assert.match(t.M.textContent, /role cannot open/);
assert.match(activity(true, false).M.querySelector('.warnbox').textContent, /did not load/);
console.log('PASS V20.2 admin split: Activity log');
