// V19.3 Phase 1e: clicks show saved data at once and refresh quietly in the background.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const xm = read('frontend/js/exam-manager.js'), adm = read('frontend/js/pages/admin-dashboard.js');
const al = read('frontend/js/activity-log.js'), tutor = read('frontend/js/pages/tutor.js'), hr = read('frontend/js/pages/hr-dashboard.js');

// Exam manager: memory copy per exam, one fetch in flight per exam, background warm-up.
for (const n of ['function getExam(', 'function warm(', 'function skeleton(', 'EXCACHE[id] = d', 'INFLIGHT[id] = p', '"pointerenter"', 'examData: EXCACHE']) assert.ok(xm.includes(n), 'exam manager: ' + n);
assert.doesNotMatch(xm, /Loading exam…/, 'no blank "Loading exam" screen');
assert.match(xm, /if \(due\) await close;/, 'an exam past its closing time is closed before it is shown');
// Admin: independent requests start together; figures pages reuse their last figures.
assert.match(adm, /const restP=Promise\.all\(/); assert.match(adm, /const adminP=isAdmin\?Promise\.all\(/);
assert.match(adm, /await idP;/); assert.match(adm, /await adminP;/); assert.match(adm, /await restP;/);
// V20.3.4 and V20.3.5: these pages moved to js/admin/ and keep the same quick-reload cache.
for (const [f, k] of [['health', 'health'], ['reports', 'intelligence'], ['sheet-sync', 'sync']]) assert.ok(read('frontend/js/admin/' + f + '.js').includes("ctx.swr('" + k + "'"), 'admin ' + f + ': swr'); assert.match(adm, /swr:\(\.\.\.a\)=>swr\(\.\.\.a\)/);
// Tutor and HR: no second wait after the main batch.
assert.match(tutor, /const xsP = sb\.rpc\('portal_exam_analytics'\)/); assert.match(hr, /const result=await delP;/);
assert.match(hr, /hrLast\.activity/);
assert.match(al, /var LAST = null;/);

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
// Behaviour: an exam seen before opens synchronously from memory, then refreshes.
{
  const dom = new JSDOM('<body><div id="r"></div></body>', { runScripts: 'outside-only', url: 'https://example.test/admin-dashboard.html' });
  const w = dom.window; w.scrollBy = () => {}; Object.defineProperty(w.document, 'hidden', { value: false });
  const E = [{ id: 'e1', title: 'AutoCAD Final', status: 'draft', duration_minutes: 60 }, { id: 'e2', title: 'Revit Test', status: 'draft', duration_minutes: 30 }];
  let reads = 0;
  const T = { portal_exams: E, portal_exam_questions: [], portal_exam_candidates: [], portal_exam_attempts: [], intakes: [] };
  const q = (t) => { const f = {}; let one = false; const o = {};
    ['select', 'order', 'limit', 'in', 'is'].forEach((k) => { o[k] = () => o; });
    o.eq = (k, v) => { f[k] = v; return o; }; o.single = () => { one = true; return o; };
    o.then = (res, rej) => { reads++; const d = (T[t] || []).filter((r) => Object.keys(f).every((k) => r[k] === f[k])); return new Promise((ok) => setTimeout(ok, 5)).then(() => ({ data: one ? d[0] : d, error: null })).then(res, rej); };
    return o; };
  w.sb = { from: q, rpc: async () => ({ data: null, error: null }) };
  w.eval(xm);
  w.eval('AHExamManager.mount({root:document.getElementById("r"),sb:sb,mode:"coordinator",isAdmin:true,userId:"u1",courses:[]})');
  await tick(100); await tick(1500);   // list, then background warm-up of both exams
  const root = w.document.getElementById('r');
  root.querySelector('[data-row-open="e2"]').click();
  assert.match(root.querySelector('.xm-bar-title h1').textContent, /Revit Test/, 'opens at once from memory');
  assert.equal(root.querySelector('.xm-skel'), null, 'no placeholder for an exam already fetched');
  const before = reads; await tick(100);
  assert.ok(reads > before, 'and is refreshed quietly');
}
// Behaviour: the activity log shows its last page at once on a later visit.
{
  const dom = new JSDOM('<body><div id="a"></div><div id="b"></div></body>', { runScripts: 'outside-only' });
  const w = dom.window; w.eval(al);
  let calls = 0;
  w.sb = { rpc: () => { calls++; return new Promise((ok) => setTimeout(() => ok({ data: { total: 1, rows: [{ id: 1, action: 'login', actor_name: 'Ada', created_at: '2026-12-14T10:00:00Z' }], actions: ['login'] }, error: null }), 10)); } };
  w.eval('AHActivityLog.mount(document.getElementById("a"), sb)'); await tick(60);
  w.eval('AHActivityLog.mount(document.getElementById("b"), sb)');
  const b = w.document.getElementById('b');
  assert.equal(b.querySelectorAll('.al-list li, .al-list .al-row').length > 0 || /Showing 1 of 1/.test(b.textContent), true, 'second visit shows rows at once');
  assert.doesNotMatch(b.querySelector('[role="status"]').textContent, /Loading/);
  await tick(60); assert.equal(calls, 2, 'and still checks for newer records');
}
console.log('v19.3 phase 1e background cache: all checks passed');
