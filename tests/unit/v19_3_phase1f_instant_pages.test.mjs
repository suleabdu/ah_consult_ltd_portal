// V19.3 Phase 1f: pages open from the device's saved copy and refresh in the background.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const sw = read('frontend/sw.js'), ip = read('frontend/js/instant-pages.js');

// The cache worker: same-site GET only, settings from the server first, old copies removed.
assert.match(sw, /if \(req\.method !== "GET"\) return;/);
assert.match(sw, /if \(url\.origin !== self\.location\.origin\) return;/, 'Supabase and other sites are never cached');
assert.match(sw, /url\.pathname === "\/js\/config\.js"/, 'deployment settings come from the server first');
assert.match(sw, /no-store/); assert.match(sw, /res\.type === "basic"/);
assert.match(sw, /k\.indexOf\("ah-pages-"\) === 0 && k !== VERSION/);
assert.doesNotMatch(sw, /supabase\.co/);
// Registration on the live site only; hover prefetch with limits.
assert.match(ip, /location\.protocol === "https:" && !local/);
assert.match(ip, /r\.unregister\(\)/, 'removed on a developer computer');
assert.match(ip, /count >= 12/); assert.match(ip, /saveData/); assert.match(ip, /logout\|sign-\?out/);
// Every page loads it; the worker is never cached by the server.
for (const f of readdirSync(new URL('../../frontend/', import.meta.url)).filter((x) => x.endsWith('.html'))) {
  assert.match(read('frontend/' + f), /js\/instant-pages\.js\?v=\d+/, f + ' loads instant-pages.js');
}
const vercel = JSON.parse(read('frontend/vercel.json'));
const swh = vercel.headers.find((h) => h.source === '/sw.js');
assert.ok(swh && swh.headers.some((h) => h.key === 'Cache-Control' && h.value === 'no-cache'));
// The loading card shows only when a page is slow.
assert.match(read('frontend/css/dashboard-loader.css'), /\.ah-loader\{animation:ah-loader-show 0s linear \.45s both\}/);

// The Exam Portal is prepared in the background: the tab then opens with its list at once.
{
  const xm = read('frontend/js/exam-manager.js');
  assert.match(read('frontend/js/pages/admin-dashboard.js'), /window\.AHExamManager\.prefetch\(/);
  assert.match(read('frontend/js/pages/tutor.js'), /window\.AHExamManager\.prefetch\(/);
  const dom = new JSDOM('<body><div id="r"></div></body>', { runScripts: 'outside-only', url: 'https://example.test/admin-dashboard.html' });
  const w = dom.window; w.scrollBy = () => {};
  const T = { portal_exams: [{ id: 'e1', title: 'AutoCAD Final', status: 'draft', duration_minutes: 60 }], intakes: [] };
  const q = (t) => { const o = {}; ['select', 'order', 'limit', 'eq', 'in', 'is', 'single'].forEach((k) => { o[k] = () => o; });
    o.then = (res, rej) => Promise.resolve({ data: T[t] || [], error: null }).then(res, rej); return o; };
  w.sb = { from: q, rpc: async () => ({ data: null, error: null }) };
  w.eval(xm);
  w.eval('AHExamManager.prefetch({sb:sb,mode:"coordinator",isAdmin:true,userId:"u1",courses:[]})');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(w.sessionStorage.getItem('ahXmPlace:u1|coordinator|1'), null, 'the background copy does not change where the person is');
  w.eval('AHExamManager.mount({root:document.getElementById("r"),sb:sb,mode:"coordinator",isAdmin:true,userId:"u1",courses:[]})');
  const root = w.document.getElementById('r');
  assert.equal(root.querySelectorAll('.xm-list li').length, 1, 'the list is drawn at once from the prepared copy');
  assert.doesNotMatch(root.textContent, /Loading exams/);
}
console.log('v19.3 phase 1f instant pages: all checks passed');
