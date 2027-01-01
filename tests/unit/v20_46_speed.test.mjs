// V20.46: a dashboard opened before in the same tab shows its saved copy first and asks the server once, not twice.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { combine } from '../../scripts/combine-pages.mjs';
const DIR = fileURLToPath(new URL('../../frontend', import.meta.url)), read = (p) => readFileSync(`${DIR}/${p}`, 'utf8');
const wait = (n = 15) => new Promise((r) => setTimeout(r, n));
function tab(store = {}) {
  const w = new JSDOM('<body></body>', { runScripts: 'outside-only', url: 'https://example.test/' }).window, asked = []; let n = 0;
  Object.assign(w, { Response, Headers }); Object.entries(store).forEach(([k, v]) => w.sessionStorage.setItem(k, v));
  w.fetch = async (u, o = {}) => { asked.push((o.method || 'GET') + ' ' + u.split('/v1/')[1]); await wait(5); return new Response(JSON.stringify(w.answer ?? ++n), { status: w.status || 200 }); };
  w.eval(read('js/offline-cache.js')); return { w, asked, get: async (p = 'intakes?select=*') => (await w.fetch('https://x.supabase.co/rest/v1/' + p)).json(), put: () => w.fetch('https://x.supabase.co/rest/v1/intakes?id=eq.1', { method: 'PATCH', body: '{}' }) };
}
const keep = (w) => Object.fromEntries(Object.keys(w.sessionStorage).map((k) => [k, w.sessionStorage.getItem(k)]));
{
  const a = tab(); a.w.answer = 'old'; a.w.AHOfflineCache.prefer(true); assert.equal(await a.get(), 'old'); await wait(); assert.equal(a.w.AHOfflineCache.prefer(false), false, 'a first visit uses no saved copy');
  // The same tab, opened again: the saved copy first, then the real answer, asked for only once.
  const b = tab(keep(a.w)); b.w.answer = 'new'; b.w.AHOfflineCache.prefer(true); assert.equal(await b.get(), 'old'); assert.equal(b.w.AHOfflineCache.prefer(false), true);
  let seen; await b.w.AHOfflineCache.renew(async () => { seen = await b.get(); }); assert.equal(seen, 'new'); assert.equal(b.asked.length, 1, 'nothing is asked twice');
  b.w.answer = 'newer'; assert.equal(await b.get(), 'newer', 'afterwards every read goes to the server');
  // A change ends the use of earlier copies: in the same page, and when the page is opened again.
  const c = tab(keep(b.w)); c.w.answer = 'x1'; c.w.AHOfflineCache.prefer(true); await c.get(); c.w.AHOfflineCache.prefer(false); await c.put(); c.w.answer = 'x2';
  await c.w.AHOfflineCache.renew(async () => { seen = await c.get(); }); assert.equal(seen, 'x2', 'a change made meanwhile: the server is asked again');
  const d0 = tab(keep(b.w)); await wait(3); await d0.put(); const d = tab(keep(d0.w)); d.w.answer = 'after'; d.w.AHOfflineCache.prefer(true); assert.equal(await d.get(), 'after', 'a copy from before a change is not shown');
  // An answer that failed is asked for again instead of repeating the old copy.
  const e = tab(keep(b.w)); e.w.status = 500; e.w.AHOfflineCache.prefer(true); await e.get(); e.w.AHOfflineCache.prefer(false); e.w.status = 200; e.w.answer = 'ok'; await e.w.AHOfflineCache.renew(async () => { seen = await e.get(); }); assert.equal(seen, 'ok');
}
// Every portal checks the account with the server after showing a saved copy.
assert.match(read('js/portal-core.js'), /from\("staff"\)\.select\("status,role"\)/); assert.match(read('js/pages/admin-dashboard.js'), /if\(usedSaved\)[\s\S]{0,600}select\('status,role'\)[\s\S]{0,220}location\.reload/);
for (const p of ['tutor', 'hr-dashboard']) assert.match(read(`js/pages/${p}.js`), /PC\.savedFirst\?\.done\(/, p);
// The slow password comparison never holds up the first screen.
assert.doesNotMatch(/await Promise\.all\(\[[\s\S]*?\]\)/.exec(read('js/pages/portal.js'))[0], /student_password_is_id/);
// Public pages do not download the database library to show photographs.
assert.doesNotMatch(read('js/home.js') + read('student-hub.html'), /supabase\.min\.js|\.channel\(/); assert.match(read('js/apply-window.js'), /await needLibrary\(\)/);
// Published addresses follow the contents, the settings file is never kept, and only such addresses are kept for a year.
{
  const { html } = combine(DIR), v = JSON.parse(read('vercel.json'));
  for (const [name, t] of html) for (const [, u, mark] of t.matchAll(/(?:src|href)="(\/(?:js|css|assets)\/[^"?#]+)(?:\?v=([^"]*))?"/g)) assert.equal(mark, u === '/js/config.js' ? undefined : createHash('sha256').update(readFileSync(DIR + u)).digest('hex').slice(0, 10), `${name}: ${u}`);
  assert.equal(html.size, 25); assert.match(html.get('apply.html'), /<link rel="ah-next" href="\/bundle\/portal-/);
  const rule = v.headers.find((h) => h.source === '/(js|css|assets)/(.*)'); assert.deepEqual(rule.has, [{ type: 'query', key: 'v', value: '[0-9a-f]{10}' }]); assert.match(rule.headers[0].value, /immutable/);
  const settled = new Function('url', /function settled\(url\) \{(.*)\}/.exec(read('sw.js'))[1]), at = (u) => settled(new URL(u, 'https://x.test'));
  assert.ok(at('/js/a.js?v=0123456789') && at('/bundle/a.js?v=1') && at('/vendor/a.js')); assert.ok(!at('/js/a.js?v=20.45') && !at('/js/config.js') && !at('/portal'));
}
console.log('V20.46 speed tests: passed');
