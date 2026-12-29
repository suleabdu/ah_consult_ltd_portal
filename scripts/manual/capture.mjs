// Takes every picture in content.mjs and records where each numbered button is. Usage: node capture.mjs <folder> [part,part]
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { launch, open, go, stop, base } from './harness.mjs';
import { parts } from './content.mjs';
const OUT = process.argv[2], only = (process.argv[3] || '').split(',').filter(Boolean); mkdirSync(OUT, { recursive: true });
const jobs = []; for (const p of parts) p.guides.forEach((g, i) => { if (g.shot) jobs.push({ key: `${p.id}-${i}`, t: g.t, ...g.shot }); (g.phones || []).forEach((x, k) => jobs.push({ key: `${p.id}-${i}-p${k}`, t: g.t, ...x, phone: true, clip: 'page' })); });
for (let i = jobs.length - 1; i >= 0; i--) if (only.length && !only.some((o) => jobs[i].key === o || jobs[i].key.replace(/-.*/, '') === o)) jobs.splice(i, 1);
const file = `${OUT}/marks.json`, marks = existsSync(file) ? JSON.parse(readFileSync(file)) : {}, bad = [];
const groups = {}; jobs.forEach((j) => { (groups[`${j.r}|${j.phone ? 'p' : ''}|${j.w || ''}`] ||= []).push(j); });
const b = await launch(), queue = Object.values(groups).sort((x, y) => y.length - x.length);
async function shoot(page, j) {
  const vh = j.phone ? 780 : j.vh || (j.clip === 'page' ? 1000 : /mbox|dialog/.test(j.clip || '') ? 960 : 2600), w = j.phone ? 390 : j.w || (j.clip === 'page' ? 1180 : 1120); await page.setViewportSize({ width: w, height: vh });
  if (j.v) { if (page.dirty) { await page.reload({ waitUntil: 'load' }); await page.waitForFunction(() => document.querySelectorAll('[data-v]').length > 0); await page.waitForTimeout(500); } await go(page, j.v); } else { await page.goto(base + j.u, { waitUntil: 'load' }); await page.waitForTimeout(900); }
  page.dirty = !!j.do; page.setDefaultTimeout(25000); if (j.do) { await j.do(page); await page.waitForTimeout(500); }
  await page.evaluate(() => { document.activeElement && document.activeElement.blur && document.activeElement.blur(); const walk = document.createTreeWalker(document.body, 4); while (walk.nextNode()) if (/localhost:\d+/.test(walk.currentNode.data)) walk.currentNode.data = walk.currentNode.data.replace(/localhost:\d+/g, 'ahconsultportal.vercel.app'); else if (/12345678/.test(walk.currentNode.data)) walk.currentNode.data = walk.currentNode.data.replace(/12345678/g, '(given by the office)'); document.querySelectorAll('#calBar,.cal-bar,[data-cal-bar]').forEach((e) => e.remove()); });
  // The picture runs from the page title (or just above the first numbered button) to just below the last one.
  const find = async (sel) => { const all = page.locator(sel); for (let k = 0, t = await all.count(); k < t; k++) { const q = all.nth(k); if (await q.isVisible()) { const r = await q.boundingBox(); if (r && r.width > 2) return r; } } return null; };
  await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(100);
  const named = ['main', 'page', undefined].includes(j.clip); let c;
  if (j.clip === 'around') { // just the area that holds the numbered buttons
    const at = (await Promise.all(Object.values(j.m).map(find))).filter(Boolean), g = j.pad ?? 48, x0 = Math.min(...at.map((r) => r.x)) - g, x1 = Math.max(...at.map((r) => r.x + r.width)) + g, y0 = Math.min(...at.map((r) => r.y)) - (j.up ?? 90), y1 = Math.max(...at.map((r) => r.y + r.height)) + 36, need = Math.max(0, (j.min || 560) - (x1 - x0)) / 2;
    const x = Math.max(0, x0 - need), y = Math.max(0, y0); c = { x, y, width: Math.min(w, x1 + need) - x, height: Math.min(vh, y1) - y };
  } else
  if (named) {
    const main = j.clip === 'page' ? { x: 0, y: 0, width: w, height: vh, foot: vh } : await page.evaluate(() => { const m = document.querySelector('#main') || document.querySelector('main'), r = m.getBoundingClientRect(); return { x: r.x, y: Math.max(r.y, 0), width: r.width, foot: Math.max(...[...m.children].filter((e) => e.getClientRects().length && getComputedStyle(e).position !== 'fixed').map((e) => e.getBoundingClientRect().bottom)) }; });
    const at = (await Promise.all(Object.values(j.m || {}).map(find))).filter(Boolean), low = at.length ? Math.max(...at.map((r) => r.y + Math.min(r.height, 150))) + 60 : 0, top = at.length ? Math.min(...at.map((r) => r.y)) : main.y;
    let y = main.y, end = Math.max(low, main.y + (j.h || 420)); if (j.clip !== 'page' && low - main.y > 780) { y = Math.max(main.y, top - 100); end = Math.max(low, y + 300); }
    end = Math.min(end, main.foot + 14, vh); c = { x: main.x, y, width: Math.min(main.width, w - main.x), height: end - y };
  } else {
    let el = page.locator(j.clip).first(); if (j.sect) el = page.locator('section').filter({ has: el }).last(); await el.scrollIntoViewIfNeeded(); if (!/mbox|dialog/.test(j.clip)) { await el.evaluate((e) => scrollBy(0, e.getBoundingClientRect().y - 90)); await page.waitForTimeout(150); }
    const r = await el.boundingBox(); const g = /mbox|dialog|aw-main/.test(j.clip) ? 0 : 34; c = { x: Math.max(0, r.x - g), y: Math.max(0, r.y - g), width: Math.min(r.width + 2 * g, w), height: Math.min(r.height + 2 * g, vh - Math.max(0, r.y - g), j.h || 2000) };
  }
  const pos = {};
  for (const [n, sel] of Object.entries(j.m || {})) {
    const r = await find(sel);
    if (!r) { bad.push(`${j.key} "${j.t}": step ${n} (${sel}) is not on the screen`); continue; }
    if (r.y + Math.min(r.height, 24) > c.y + c.height || r.y < c.y - 4 || r.x < c.x - 4 || r.x > c.x + c.width) { bad.push(`${j.key} "${j.t}": step ${n} (${sel}) is outside the picture (y ${Math.round(r.y)}, picture ${Math.round(c.y)}-${Math.round(c.y + c.height)})`); continue; }
    const x = Math.max(r.x, c.x), y = Math.max(r.y, c.y), x2 = Math.min(r.x + r.width, c.x + c.width), y2 = Math.min(r.y + r.height, c.y + c.height);
    pos[n] = [(x - c.x) / c.width, (y - c.y) / c.height, (x2 - x) / c.width, (y2 - y) / c.height].map((v) => +(v * 100).toFixed(2));
  }
  await page.screenshot({ path: `${OUT}/${j.key}.jpg`, type: 'jpeg', quality: 84, clip: c }); marks[j.key] = { w: Math.round(c.width), h: Math.round(c.height), pos };
  if (page.problems.length) { bad.push(`${j.key}: script error ${page.problems.join('; ')}`); page.problems.length = 0; }
}
const lane = async () => { for (let g; (g = queue.shift());) { const { ctx, page } = await open(b, g[0].r, { width: g[0].phone ? 390 : 1180, height: 860, scale: 1.75 }); for (const j of g) { try { if (j.r === null || j.r === 'applicant') { const f = await open(b, j.r, { scale: 1.75, width: 1180, height: 860 }); try { await shoot(f.page, j); } finally { await f.ctx.close(); } } else await shoot(page, j); } catch (e) { page.dirty = true; bad.push(`${j.key} "${j.t}": ${e.message.split('\n').slice(0, 3).join(' ').slice(0, 220)}`); } } await ctx.close(); } };
const t0 = Date.now(); await Promise.all(process.env.LANES === '1' ? [lane()] : [lane(), lane()]); await b.close(); stop(); writeFileSync(file, JSON.stringify(marks));
console.log(`${jobs.length} pictures in ${Math.round((Date.now() - t0) / 1000)} s; ${bad.length} to fix`); bad.forEach((x) => console.log('  ' + x)); process.exit(bad.length ? 1 : 0);
