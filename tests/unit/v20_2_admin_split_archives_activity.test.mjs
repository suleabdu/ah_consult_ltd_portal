// V20.2 admin dashboard split, areas 11 and 13: Application archives and Activity log live in js/admin/.
// (Careers data deletion requests, area 12, is covered by recruitment_deletion_ui.dom.test.mjs.)
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html'), dash = read('frontend/js/pages/admin-dashboard.js');
const J = v => JSON.parse(JSON.stringify(v)), tick = () => new Promise(r => setTimeout(r, 5));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
for (const [file, id, page] of [['archives', 'archives', 'archivesPage'], ['activity', 'audit', 'activityPage']]) {
  const at = html.indexOf(`<script src="/js/admin/${file}.js?v=`);
  assert.ok(at > -1 && at < html.indexOf('/js/pages/admin-dashboard.js'), file + ' loads before the dashboard');
  assert.ok(dash.includes(`V.${id}=()=>${page}?${page}.view():`), file + ' has a fallback');
  assert.ok(dash.includes(`if(view==='${id}'&&${page})${page}.wire(M);`));
}
for (const g of ['data-restore', 'admin_restore_application', 'auditBox']) assert.ok(!dash.includes(g), 'dashboard no longer contains ' + g);
assert.match(dash, /AHAdminActivity\.make\(\{sb,canSee:\(\)=>lvl\('governance_audit'\)!=='none'\}\)/, 'same permission as before');

function win(file) { const w = new JSDOM('<!doctype html><main id="main"></main>', { runScripts: 'outside-only' }).window; w.eval(read(`frontend/js/admin/${file}.js`)); return [w, w.document.getElementById('main')]; }

function archives({ ok = true, error = null } = {}) {
  const [w, M] = win('archives'), log = { calls: [], toasts: [], loads: 0, renders: 0 };
  w.confirm = () => ok;
  const page = w.AHAdminArchives.make({ esc, name: a => a.n, day: x => 'day ' + x, toast: (m, bad) => log.toasts.push([m, !!bad]),
    tbl: (h, rows) => `<table><tbody>${rows.join('')}</tbody></table>`, trow: (h, cells) => `<tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`,
    sb: { from: () => ({ select: async () => ({ data: [{ application_id: 'new', reason: 'Duplicate <i>' }] }) }), rpc: async (n, a) => { log.calls.push([n, J(a)]); return { error }; } }, load: async () => { log.loads++; }, render: () => { log.renders++; },
    D: { apps: [{ id: 'active', n: 'Active' }, { id: 'old', n: 'Old', admin_archived_at: '2026-01-01', student_id: 'S1' }, { id: 'new', n: 'New <b>', admin_archived_at: '2026-05-01' }] } });
  M.innerHTML = page.view(); page.wire(M);
  return { M, log };
}
let t = archives(); await tick(); // the reason comes from a list only staff can read (V20.27)
assert.deepEqual([...t.M.querySelectorAll('[data-restore]')].map(b => b.dataset.restore), ['new', 'old'], 'archived records only, newest first');
assert.ok(t.M.innerHTML.includes('New &lt;b&gt;') && t.M.textContent.includes('Duplicate <i>'));
t.M.querySelector('[data-restore="old"]').click(); await tick();
assert.deepEqual(t.log, { calls: [['admin_restore_application', { p_application: 'old' }]], toasts: [['Application restored.', false]], loads: 1, renders: 1 });
t = archives({ ok: false }); t.M.querySelector('[data-restore]').click(); await tick(); assert.deepEqual(t.log.calls, [], 'not confirmed, nothing restored');
t = archives({ error: { message: 'Denied' } }); t.M.querySelector('[data-restore]').click(); await tick();
assert.deepEqual(t.log.toasts, [['Denied', true]]); assert.equal(t.M.querySelector('[data-restore]').disabled, false); assert.equal(t.log.loads, 0);

function activity(see, loaded = true) {
  const [w, M] = win('activity'), mounts = [], sb = {};
  if (loaded) w.AHActivityLog = { mount: (box, db) => mounts.push([box.id, db === sb]) };
  const page = w.AHAdminActivity.make({ sb, canSee: () => see }); M.innerHTML = page.view(); page.wire(M);
  return { M, mounts };
}
assert.deepEqual(activity(true).mounts, [['auditBox', true]]);
t = activity(false); assert.deepEqual(t.mounts, []); assert.match(t.M.textContent, /role cannot open/);
assert.match(activity(true, false).M.querySelector('.warnbox').textContent, /did not load/);
console.log('PASS V20.2 admin split: Application archives and Activity log');
