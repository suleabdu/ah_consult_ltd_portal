// V20.2 admin dashboard split, areas 8 to 10: Release checks, Reports & analytics and Google Sheet copy
// live in js/admin/. Checks they load before the dashboard, the dashboard no longer carries their code,
// and each page still loads the same figures, for the same roles, and handles errors.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html'), dash = read('frontend/js/pages/admin-dashboard.js');
const J = v => JSON.parse(JSON.stringify(v));
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setTimeout(r, 0)); };
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

for (const [file, id, page, gone] of [
  ['release-checks', 'release', 'releasePage', ['release_readiness_snapshot', 'system_audit_snapshot', 'admin_legacy_result_archive']],
  ['reports', 'intelligence', 'reportsPage', ['management_analytics', 'aiCourses']],
  ['sheet-sync', 'sync', 'syncPage', ['sheet_reconciliation', 'syncResync', 'syncKpi']]]) {
  const at = html.indexOf(`<script src="/js/admin/${file}.js?v=`);
  assert.ok(at > -1 && at < html.indexOf('/js/pages/admin-dashboard.js'), file + ' loads before the dashboard');
  for (const g of gone) assert.ok(!dash.includes(g), 'dashboard no longer contains ' + g);
  assert.ok(dash.includes(`V.${id}=()=>${page}?${page}.view():`), file + ' has a fallback');
  assert.ok(dash.includes(`if(view==='${id}'&&${page})${page}.wire(M);`));
  assert.ok(!/(?<![\w$])\$\(/.test(read(`frontend/js/admin/${file}.js`)), file + ' only looks inside its own area');
}
assert.match(dash, /AHAdminRelease\.make\(\{sb,esc,canSee:\(\)=>isAdmin\|\|me\.role==='academic'\}\)/, 'same roles as before');
assert.match(dash, /AHAdminSync\.make\(\{sb,isAdmin,/);

function setup(file, global, { rpc = {}, ...extra } = {}) {
  const w = new JSDOM('<!doctype html><main id="main"></main>', { runScripts: 'outside-only' }).window;
  w.eval(read(`frontend/js/admin/${file}.js`));
  const log = { calls: [], toasts: [], loads: 0, renders: 0, opened: [], timers: [], modals: [] };
  w.setTimeout = (fn, ms) => { log.timers.push([fn, ms]); return 1; };
  w.confirm = () => extra.confirm !== false;
  const sb = { rpc: async (name, args) => { log.calls.push(args ? [name, J(args)] : [name]); return rpc[name] || { data: null }; } };
  const swr = (key, fetch, draw, fail) => { log.calls.push(['swr:' + key]); Promise.resolve().then(fetch).then(draw).catch(fail); };
  const page = w[global].make({ sb, esc, swr, toast: (m, bad) => log.toasts.push([m, !!bad]), load: async () => { log.loads++; }, render: () => { log.renders++; },
    fmtDate: x => 'at ' + x, openStudent360: q => log.opened.push(q), modal: h => { const m = w.document.createElement('div'); m.innerHTML = h; log.modals.push(m); return m; }, ...extra });
  const M = w.document.getElementById('main'); M.innerHTML = page.view(); page.wire(M);
  return { M, log, q: s => M.querySelector(s) };
}

// Release checks: runs on opening, joins both snapshots; a warning in either sets the overall status.
const relRpc = { release_readiness_snapshot: { data: { overall_status: 'ready', checks: [{ status: 'pass', label: 'RLS <on>' }], metrics: { queue: 0 } } },
  system_audit_snapshot: { data: { overall_status: 'warning', checks: [{ status: 'warning', label: 'Audit', detail: 'Look' }] } },
  admin_legacy_result_archive: { data: [{ student_name: 'Ada <i>', course_code: 'CAD-B', archived_at: '2026-01-01' }] } };
let t = setup('release-checks', 'AHAdminRelease', { canSee: () => true, rpc: relRpc }); await settle();
assert.deepEqual(t.log.calls, [['release_readiness_snapshot'], ['system_audit_snapshot']]);
assert.equal(t.q('#releaseSummary .pill').textContent, 'WARNING');
assert.equal(t.M.querySelectorAll('#releaseChecks .pill').length, 2);
assert.ok(t.q('#releaseChecks').innerHTML.includes('RLS &lt;on&gt;'));
assert.ok(t.q('#releaseSummary').textContent.includes('operations queue0'));
assert.equal(t.q('#runReleaseChecks').disabled, false);
t.q('#loadLegacyArchive').click(); await settle();
assert.deepEqual(t.log.calls.at(-1), ['admin_legacy_result_archive', { p_limit: 200 }]);
assert.equal(t.q('#legacyArchivePanel').hidden, false);
assert.ok(t.q('#legacyArchiveRows').innerHTML.includes('Ada &lt;i&gt;'));
t = setup('release-checks', 'AHAdminRelease', { canSee: () => true, rpc: { ...relRpc, system_audit_snapshot: { error: { message: 'No access' } } } }); await settle();
assert.equal(t.q('#releaseChecks .warnbox').textContent, 'No access');
assert.ok(t.q('#releaseSummary').textContent.includes('Unavailable'));
t = setup('release-checks', 'AHAdminRelease', { canSee: () => false, rpc: relRpc }); await settle();
assert.deepEqual(t.log.calls, [], 'other roles run nothing');

// Reports & analytics: figures, bars, a missing figure as a dash, Student 360.
t = setup('reports', 'AHAdminReports', { rpc: { management_analytics: { data: { applications_total: 4, approved: 0, payment_value_ngn: 165000 } }, management_analytics_breakdown: { data: { by_status: [{ status: 'paid', total: 2 }], by_course: [{ code: 'CAD-B', total: 3 }] } } } }); await settle();
const fig = [...t.M.querySelectorAll('#aiKpi .card b')].map(b => b.textContent);
assert.deepEqual(fig, ['4', '0', '₦165,000', '-', '-', '-']);
assert.equal(t.q('#aiStatus s').getAttribute('style'), 'width:50%');
assert.equal(t.q('#aiCourses .bar span').textContent, 'CAD-B');
t.q('#open360').click(); assert.deepEqual(t.log.opened, ['']);
t = setup('reports', 'AHAdminReports', { rpc: { management_analytics: { error: { message: 'Denied' } } } }); await settle();
assert.deepEqual(t.log.toasts, [['Denied', true]]);

// Google Sheet copy: counts, run, full refresh after confirming, connection check.
const apis = [], api = async (n, b) => { apis.push([n, J(b)]); return b.action ? { steps: [{ ok: false, step: 'Login', detail: '<x>' }] } : { message: 'Started' }; };
const syncOpts = { isAdmin: true, api, rpc: { sheet_reconciliation: { data: { database_applications: 7, failed_jobs: 0, last_completed_at: 'T1' } }, admin_resync_sheet: { data: 9 } } };
t = setup('sheet-sync', 'AHAdminSync', syncOpts); await settle();
assert.deepEqual([...t.M.querySelectorAll('#syncKpi b')].map(b => b.textContent), ['7', '-', '-', '0', '-']);
assert.equal(t.q('#syncDetail').textContent, 'Last completed: at T1 · Last error: None');
t.q('#syncRetry').click(); await settle();
assert.deepEqual(apis.at(-1), ['admin-sync', {}]); assert.deepEqual(t.log.toasts, [['Started', false]]);
assert.equal(t.log.timers.at(-1)[1], 3200);
t.log.timers.at(-1)[0](); await settle(); assert.deepEqual([t.log.loads, t.log.renders], [1, 1], 'figures reload after the worker has had time');
t.q('#syncDiagnose').click(); await settle();
assert.deepEqual(apis.at(-1), ['admin-sync', { action: 'diagnose' }]);
assert.ok(t.log.modals[0].innerHTML.includes('FAIL: Login — &lt;x&gt;'));
t.q('#syncResync').click(); await settle();
assert.deepEqual(t.log.calls.at(-1), ['admin_resync_sheet']); assert.ok(t.log.toasts.at(-1)[0].startsWith('9 records queued'));
t.M.innerHTML = ''; t.log.timers.at(-1)[0](); await settle(); assert.equal(t.log.loads, 1, 'leaving the page cancels the delayed refresh');
t = setup('sheet-sync', 'AHAdminSync', { ...syncOpts, confirm: false }); await settle();
const n = t.log.calls.length; t.q('#syncResync').click(); await settle(); assert.equal(t.log.calls.length, n, 'not confirmed, nothing queued');
t = setup('sheet-sync', 'AHAdminSync', { ...syncOpts, isAdmin: false }); await settle();
assert.deepEqual(t.log.calls, [], 'nothing loads for non-administrators');
console.log('PASS V20.2 admin split: Release checks, Reports & analytics and Google Sheet copy');
