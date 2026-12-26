// V19.3 Phase 1d: Exam Portal manager (admin and tutor dashboards) redesigned phone first.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const xm = read('frontend/js/exam-manager.js');
const css = read('frontend/css/staff-ui.css');

// One line per exam, a single search bar and status buttons; statistics folded away.
for (const needle of ['function examLine(', 'class="xm-list"', 'data-fq', 'data-fstatus', 'xm-statsmore', 'class="xm-kpis"']) assert.ok(xm.includes(needle), 'list: ' + needle);
// The exam screen: list beside it on wide screens, compact header, sticky tabs.
for (const needle of ['data-xmside', 'function drawSide()', 'xm-bar', 'xm-tabs-exam', 'xm-more', 'function showTabTop()']) assert.ok(xm.includes(needle), 'exam: ' + needle);
// Candidates first, the add form folded; submissions as compact figures.
assert.match(xm, /data-candq/); assert.match(xm, /data-addpanel/);
assert.ok(xm.indexOf("data-candtable") > -1 && xm.indexOf("var addHtml") < xm.indexOf("data-candtable"));
// Where the person is survives redraws and reloads.
assert.match(xm, /var PLACE_KEY = "ahXmPlace:" \+ memoKey/);
assert.match(xm, /function remember\(\)/);
assert.match(xm, /if \(place\.exam\) open\(place\.exam, place\.tab \|\| "details"\)/);
assert.match(xm, /async function ensureIntakes\(\)/, 'intakes load when an exam opens directly');
// Styles: phone first, tabs pinned under the header, list beside the exam from 1100px.
assert.match(css, /\.xm-tabs\.xm-tabs-exam\{position:sticky;top:var\(--hf-top,0px\)/);
assert.match(css, /@media \(min-width:1100px\)\{\s*\.xm-split\{display:grid/);
for (const f of ['admin-dashboard.html', 'tutor.html']) {
  const h = read('frontend/' + f);
  assert.match(h, /exam-manager\.js\?v=(1[1-9]|[2-9]\d)/, f + ' loads the new manager');
  assert.match(h, /staff-ui\.css\?v=(19\.[5-9]|2[0-9]\.[0-9]+)/, f + ' loads the new styles');
}

// Behaviour: the list renders, filters by status, opens an exam and remembers it.
{
  const dom = new JSDOM('<body><div id="r"></div></body>', { runScripts: 'outside-only', url: 'https://example.test/admin-dashboard.html' });
  const w = dom.window; w.scrollBy = () => {};
  const E = [{ id: 'e1', title: 'AutoCAD Final', course_code: 'ARC101', status: 'published', duration_minutes: 60, created_by: 'u1' },
             { id: 'e2', title: 'Revit Test', course_code: 'ARC201', status: 'draft', duration_minutes: 30, created_by: 'u1' }];
  const T = { portal_exams: E, portal_exam_questions: [], portal_exam_candidates: [], portal_exam_attempts: [], intakes: [] };
  const q = (t) => { const f = {}; let one = false; const o = {};
    ['select', 'order', 'limit', 'in', 'is'].forEach((k) => { o[k] = () => o; });
    o.eq = (k, v) => { f[k] = v; return o; }; o.single = () => { one = true; return o; };
    o.then = (res, rej) => { const d = (T[t] || []).filter((r) => Object.keys(f).every((k) => r[k] === f[k])); return Promise.resolve({ data: one ? d[0] : d, error: null }).then(res, rej); };
    return o; };
  w.sb = { from: q, rpc: async () => ({ data: null, error: null }) };
  w.eval(xm);
  w.eval('AHExamManager.mount({root:document.getElementById("r"),sb:sb,mode:"coordinator",isAdmin:true,userId:"u1",courses:[{code:"ARC101",name:"AutoCAD"},{code:"ARC201",name:"Revit"}]})');
  const tick = () => new Promise((r) => setTimeout(r, 30));
  await tick(); await tick();
  const root = w.document.getElementById('r');
  assert.equal(root.querySelectorAll('.xm-list li').length, 2, 'one line per exam');
  root.querySelector('[data-fstatus="draft"]').click();
  assert.equal(root.querySelectorAll('.xm-list li').length, 1, 'status filter');
  root.querySelector('[data-row-open="e2"]').click();
  await tick(); await tick();
  assert.match(root.querySelector('.xm-bar-title h1').textContent, /Revit Test/);
  assert.equal(root.querySelectorAll('.xm-tabs-exam [role="tab"]').length, 4);
  root.querySelector('[data-tab="candidates"]').click();
  const saved = JSON.parse(w.sessionStorage.getItem('ahXmPlace:u1|coordinator|1'));
  assert.equal(saved.exam, 'e2'); assert.equal(saved.tab, 'candidates');
  // A fresh mount (the dashboard redrawing the page) returns to the same exam and tab.
  root.innerHTML = '';
  w.eval('AHExamManager.mount({root:document.getElementById("r"),sb:sb,mode:"coordinator",isAdmin:true,userId:"u1",courses:[]})');
  await tick(); await tick();
  assert.match(root.querySelector('.xm-bar-title h1').textContent, /Revit Test/, 'returns to the same exam');
  assert.equal(root.querySelector('[data-tab][aria-selected="true"]').dataset.tab, 'candidates', 'and the same tab');
}
console.log('v19.3 phase 1d exam manager layout: all checks passed');
