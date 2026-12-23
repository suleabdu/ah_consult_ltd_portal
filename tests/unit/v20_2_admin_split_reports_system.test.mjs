// V20.2 admin dashboard split, areas 8 and 9: Release checks and Reports & analytics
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
  ['reports', 'intelligence', 'reportsPage', ['management_analytics', 'aiCourses']]]) {
  const at = html.indexOf(`<script src="/js/admin/${file}.js?v=`);
  assert.ok(at > -1 && at < html.indexOf('/js/pages/admin-dashboard.js'), file + ' loads before the dashboard');
  for (const g of gone) assert.ok(!dash.includes(g), 'dashboard no longer contains ' + g);
  assert.ok(dash.includes(`V.${id}=()=>${page}?${page}.view():`), file + ' has a fallback');
  assert.ok(dash.includes(`if(view==='${id}'&&${page})${page}.wire(M);`));
  assert.ok(!/(?<![\w$])\$\(/.test(read(`frontend/js/admin/${file}.js`)), file + ' only looks inside its own area');
}
assert.match(dash, /AHAdminRelease\.make\(\{sb,esc,canSee:\(\)=>isAdmin\|\|me\.role==='academic'\}\)/, 'same roles as before');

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
assert.deepEqual(fig, ['4', '0', '₦165,000', '-', '-']);
assert.equal(t.q('#aiStatus s').getAttribute('style'), 'width:50%');
assert.equal(t.q('#aiCourses .bar span').textContent, 'CAD-B');
t.q('#open360').click(); assert.deepEqual(t.log.opened, ['']);
t = setup('reports', 'AHAdminReports', { rpc: { management_analytics: { error: { message: 'Denied' } } } }); await settle();
assert.deepEqual(t.log.toasts, [['Denied', true]]);

// V20.6: the Google Sheet copy is gone from the dashboard and the database.
assert.doesNotMatch(dash + html, /sheet-sync|admin-sync|Google Sheet/);
assert.match(read('supabase/migrations/095_remove_google_sheet_copy.sql'), /drop trigger if exists app_to_sheet[\s\S]*drop table if exists public\.sheet_outbox/, 'triggers go before the queue');
console.log('PASS V20.2 admin split: Release checks and Reports & analytics');
