// V20.23: speed limits. Each portal page may ask for only so many files and so many kilobytes before it can open.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { combine, PAGES } from '../../scripts/combine-pages.mjs';
const DIR = fileURLToPath(new URL('../../frontend', import.meta.url)), read = (p) => readFileSync(join(DIR, p.split('?')[0]), 'utf8').replace(/^\uFEFF/, ''), { files, html } = combine(DIR);
// [files, compressed KB] before the page can open. Raise a limit only on purpose: a slow phone needs about 1 second for every 200 KB.
const LIMITS = { portal: [8, 200], tutor: [10, 190], 'admin-dashboard': [10, 310], 'hr-dashboard': [8, 185], exams: [7, 115], apply: [8, 185], 'staff-login': [8, 125], 'student-login': [8, 50] };
const body = (u) => files.get(u.split('?')[0]) ?? read(u), over = [];
for (const p of PAGES) {
  const src = read(p + '.html'), out = html.get(p + '.html'), at = (t, later) => [...t.matchAll(/<script([^>]*)src="(\/[^"]+)"|<link rel="stylesheet" href="(\/[^"]+)"/g)].filter((m) => /data-later/.test(m[1] || '') === later).map((m) => m[2] || m[3]);
  const now = at(out, false), kb = Math.round(now.reduce((n, u) => n + gzipSync(body(u)).length, 0) / 1024); console.log(`  ${p}: ${now.length} files, ${kb} KB`);
  if (now.length > LIMITS[p][0] || kb > LIMITS[p][1]) over.push(`${p} needs ${now.length} files and ${kb} KB; the limit is ${LIMITS[p].join(' files and ')} KB`);
  // Nothing is lost and nothing changes place.
  const names = (list) => list.flatMap((u) => { const t = files.get(u.split('?')[0]); return t && u.includes('.js') ? [...t.matchAll(/^\/\* (\/(?:js|vendor)\/[\w./-]+\.js) \*\/$/gm)].map((m) => m[1]) : [u.split('?')[0]]; }).filter((u) => u.endsWith('.js'));
  for (const later of [false, true]) assert.deepEqual(names(at(out, later)), at(src, later).map((u) => u.split('?')[0]).filter((u) => u.endsWith('.js')), p + ' keeps its scripts in order');
  const css = at(out, false).filter((u) => u.includes('.css')); assert.equal(css.length, 1); let from = 0;
  for (const u of at(src, false).filter((x) => x.includes('.css'))) { const piece = read(u).trim().slice(-60).replace(/\.\.\//g, '/'), i = body(css[0]).indexOf(piece, from); assert.ok(i >= 0, `${p}: ${u} is in the joined styles, in order`); from = i; }
  assert.doesNotMatch(body(css[0]), /url\(['"]?\.\.?\//); assert.match(out, /src="\/js\/config\.js"/);
}
assert.deepEqual(over, [], over.join('\n'));
// Vercel runs the step; developers cannot overwrite the source by accident; the joined files are never committed.
const v = JSON.parse(read('vercel.json')); assert.match(v.buildCommand, /combine-pages\.mjs \./); assert.equal(v.outputDirectory, '.'); assert.match(readFileSync(join(DIR, '..', '.gitignore'), 'utf8'), /^frontend\/bundle\/$/m);
// Exam tools and the Excel reader wait until they are asked for, load once and in order, and try again after a failure.
{
  const dom = new JSDOM('<head></head><body><script type="text/x-later" data-later="exams" src="/a.js"></script><script type="text/x-later" data-later="exams" src="/b.js"></script><script type="text/x-later" data-later="excel" data-parts="/x1.js /x2.js" src="/bundle/x.js"></script>', { runScripts: 'outside-only', url: 'https://example.test/' }), w = dom.window; w.eval(read('js/later.js'));
  const added = () => [...w.document.head.querySelectorAll('script')], tick = () => new Promise((r) => setTimeout(r)), fire = (s, t) => s.dispatchEvent(new w.Event(t)); assert.equal(added().length, 0);
  const one = w.AHLater('exams'); assert.equal(w.AHLater('exams'), one); assert.deepEqual(added().map((s) => s.getAttribute('src')), ['/a.js', '/b.js']); assert.ok(added().every((s) => !s.async)); added().forEach((s) => fire(s, 'load')); await one;
  const row = w.readXlsxFile('file', { sheet: 2 }); fire(added()[2], 'error'); await tick(); assert.equal(added()[2].getAttribute('src'), '/x1.js', 'the original files are used when the joined one is missing'); fire(added()[2], 'load'); await tick(); w.readXlsxFile = (...a) => a; fire(added()[3], 'load'); assert.deepEqual([...(await row)][0], 'file');
}
for (const p of ['admin-dashboard', 'tutor']) assert.doesNotMatch(read(p + '.html'), /<script src="\/(js\/exam-(hall|bank|report|manager|paper-marks|bulk)|vendor\/read-excel)/, p);
console.log('V20.23 speed tests: passed');
