// V20.23: an update downloads only what changed. Installs the real cache worker, publishes a "new version" and counts downloads.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import { FRONT } from './site.mjs';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
let asked = [], failed = 0; const check = (n, ok, d = '') => { console.log((ok ? '  ok    ' : '  FAIL  ') + n + (ok ? '' : ' -> ' + d)); if (!ok) failed++; };
const server = createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname; let f = normalize(join(FRONT, p === '/' ? 'index.html' : p)); if (!extname(f) && existsSync(f + '.html')) f += '.html';
  asked.push(req.url); if (!f.startsWith(FRONT) || !existsSync(f) || statSync(f).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream', 'cache-control': 'no-cache' }).end(readFileSync(f));
}).listen(0);
const base = `http://localhost:${server.address().port}`, launch = async () => { if (!process.env.CI) for (const channel of ['msedge', 'chrome']) { try { return await chromium.launch({ channel }); } catch { /* next */ } } return chromium.launch(); };
const browser = await launch(), ctx = await browser.newContext();
// On a developer's computer the page removes the worker; here the test keeps it.
await ctx.addInitScript(() => { ServiceWorkerRegistration.prototype.unregister = async () => false; });
const page = await ctx.newPage(), css = /\/bundle\/staff-login-1\.css\?v=\w+/, saved = () => page.evaluate(async () => { const o = {}; for (const k of await caches.keys()) o[k] = (await (await caches.open(k)).keys()).map((r) => r.url.replace(location.origin, '')); return o; });
await page.goto(base + '/staff-login'); await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; });
await page.waitForFunction(() => navigator.serviceWorker.controller); await page.reload(); await page.waitForTimeout(1200);
const [v1] = Object.keys(await saved()), first = (await saved())[v1]; check('the page and its joined files are saved', first.includes('/staff-login') && first.some((u) => css.test(u)), first.join(' '));
asked = []; await page.reload(); await page.waitForTimeout(1000); check('a second visit does not download the joined files again', !asked.some((u) => u.startsWith('/bundle/')), asked.join(' ')); check('the settings still come from the server first', asked.includes('/js/config.js'));
// A new version: one joined file changes, the worker's version changes.
const old = first.find((u) => /staff-login-3\.js/.test(u)), html = join(FRONT, 'staff-login.html'), sw = join(FRONT, 'sw.js');
writeFileSync(html, readFileSync(html, 'utf8').replace(old.split('=')[1], 'newnewnew1')); writeFileSync(sw, readFileSync(sw, 'utf8').replace(/ah-pages-v\d+/, 'ah-pages-v999'));
await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); }); for (let i = 0; i < 150 && Object.keys(await saved()).join() !== 'ah-pages-v999'; i++) await page.waitForTimeout(100);   // both caches exist until the change-over is finished
check('the older cache is removed', Object.keys(await saved()).join() === 'ah-pages-v999');
asked = []; await page.goto(base + '/staff-login'); await page.waitForTimeout(1200); const files = asked.filter((u) => u.startsWith('/bundle/'));
check('after an update only the changed file is downloaded', files.length === 1 && files[0].endsWith('newnewnew1'), files.join(' ')); check('the new page is shown at once', (await page.content()).includes('newnewnew1'));
const now = (await saved())['ah-pages-v999']; check('the older copy of a changed file is removed', now.some((u) => u.endsWith('newnewnew1')) && !now.includes(old), now.filter((u) => /staff-login-3/.test(u)).join(' '));
await browser.close(); server.close(); console.log(failed ? `${failed} page cache check(s) failed` : 'All page cache checks passed'); process.exit(failed ? 1 : 0);
