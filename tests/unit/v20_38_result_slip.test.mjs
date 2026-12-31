// V20.38: the result slip follows the saved document design, and its table never splits a word.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(p, 'utf8'), w = new JSDOM('', { runScripts: 'outside-only', url: 'https://hub.example.test/' }).window;
for (const f of ['grading', 'exam-slip', 'full-result']) w.eval(read(`frontend/js/${f}.js`));
const S = w.AHExamSlip, look = (o) => { const d = w.document.createElement('div'); d.innerHTML = '<article class="ex-slip' + S.look(o) + '></article>'; return d.firstChild; };
const has = (o, c) => look(o).classList.contains(c);
assert.ok(has({}, 'design-ah_consult_diagonal') && has({}, 'accent-brand_orange') && has({}, 'has-watermark') && !has({}, 'is-centered'), 'the AH default');
assert.ok(has({ header_alignment: 'center' }, 'is-centered')); assert.ok(!has({ header_alignment: 'left' }, 'is-centered'));
assert.ok(!has({ stationery_style: 'native', show_watermark: true }, 'has-watermark'), 'Clean has no faint logo'); assert.ok(!has({ show_watermark: false }, 'has-watermark'));
{ const e = look({ stationery_style: '"><img src=x>', logo_url: 'https://x.test/a.png?t=1");color:red' }); assert.equal(e.querySelector('img'), null); assert.equal(e.tagName, 'ARTICLE'); assert.ok(!/color:red.*;.*:/.test(e.getAttribute('style') || '') || !e.style.color, 'a logo address stays an address'); }
for (const [size, want] of [[undefined, '7pt'], [6, '6pt'], [10, '10pt'], [99, '10pt'], ['x\"><b>', '7pt']]) assert.equal(look({ contact_size: size }).style.getPropertyValue('--ct'), want, 'contact details ' + size);
assert.match(look({ logo_url: 'data:image/png;base64,AAAA' }).getAttribute('style'), /data:image\/png;base64,AAAA/);
const slip = (id) => S.html({ title: 'T', result: {} }, { institution: id });
assert.match(slip({ header_alignment: 'center' }), /class="ex-slip [^"]*is-centered[^"]*"/); assert.match(slip({}), /class="slip-band"/);
const js = read('frontend/js/full-result.js'), css = read('frontend/css/exam-slip.css');
assert.doesNotMatch(js, /frs-how|worked out|data-l="Code"|<col/); assert.match(js, /S\/N/);
assert.ok(existsSync('frontend/css/slip-paper.css')); assert.match(S.PAPER, /^<link rel="stylesheet" href="\/css\/slip-paper\.css\?v=\d+">$/, 'a file, because the site refuses styles written in the page'); assert.match(read('frontend/css/slip-paper.css'), /@page\{size:A4;margin:0\}/);
assert.match(css, /\.frs-table tfoot\{display:table-row-group\}/, 'the total is printed once'); assert.doesNotMatch(css, /overflow-wrap:anywhere/);
{ const f = read('supabase/functions/student-document/index.ts'), b = read('supabase/functions/document-branding/index.ts'); assert.equal((f.match(/for\(const line of details\)cursor=drawGroup\(line,cursor,contactSize,/g) || []).length, 2, 'both letterheads use the size'); assert.match(b, /\[6,7,8,9,10\]\.includes\(raw\.contact_size\)/); }
{ // An average that falls between two grades is explained; any other needs no words. A course keeps the letters of its own rules.
  const bands = [['Distinction', 70], ['Credit', 60], ['Fail', 0]].map(([name, min]) => ({ name, min, pass: min > 0 })), c = { code: 'A', name: 'A', category: 'B', total: 65, grade: 'Credit', source: 'course', attendance: 30, ca: 20, exams: 15, limits: { attendance: 40, ca: 30, exams: 30 } };
  const page = (average, courses = [c]) => w.AHFullResult.html({ institution: {}, student: {}, courses, bands, average, grade: 'Credit', total: 1, reference: 'R' });
  assert.match(page(69.5), /takes the lower one/); for (const a of [69, 70, 65.5, 100, 12]) assert.doesNotMatch(page(a), /takes the lower one/, String(a));
  assert.match(page(65, [{ ...c, bands: bands.map((b) => ({ ...b, letter: b.name === 'Credit' ? 'B2' : 'X' })) }]), />B2<\/b>/); assert.match(page(65), />B<\/b>/);
}
{ // The PDFs use the same courses and the newest rules, as the database does.
  const f = read('supabase/functions/student-document/index.ts'); assert.match(f, /c\.course_code === r\.course_code && !c\.deferred/); assert.match(f, /grade:newestBands\(results\)/);
  assert.equal((read('frontend/js/pages/portal.js').match(/figures\(\)\.average/g) || []).length, 1, 'one source for the average, on Home only (V20.41)');
}
console.log('PASS V20.38 result slip');
