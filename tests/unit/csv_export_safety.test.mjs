// CSV exports hold text typed by applicants and candidates. Text starting with = + - or @ would run as a formula
// when staff open the file in a spreadsheet, so every export must turn it into plain text.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../../frontend/js/', import.meta.url), read = f => readFileSync(new URL(f, root), 'utf8').replace(/\r\n/g, '\n');
const src = read('exam-manager.js'), a = src.indexOf('    function csvCell(v) {'), b = src.indexOf('\n    }\n', src.indexOf('    function downloadCsv(R, byId) {')) + 7;
assert.ok(a > 0 && b > a, 'exam results export found');
function run(candidate, attempt = {}) {
  let text = '', file = ''; const link = { click() { file = link.download; }, remove() {} };
  const document = { createElement: () => link, body: { appendChild() {} } }, URL = { createObjectURL: () => 'blob:x', revokeObjectURL() {} };
  const at = { attempt_no: 1, status: 'graded', final_score: -2, max_score: 10, ...attempt };
  new Function('document', 'URL', 'Blob', 'current', 'num', 'setTimeout', src.slice(a, b) + ';return downloadCsv;')(document, URL, class { constructor(p) { text = p.join(''); } }, { title: 'CAD exam 1' }, v => v, () => {})([{ cid: 'c', counted: at, list: [at], retakes: 0 }, { cid: 'none' }], { c: candidate });
  return { lines: text.replace('\ufeff', '').split('\r\n'), file };
}
let r = run({ full_name: '=HYPERLINK("http://x","Open")', email: '@SUM(1)', candidate_ref: '+cmd|x' }, { feedback: '-1+A1' });
assert.ok(r.lines[1].startsWith(`"'=HYPERLINK(""http://x"",""Open"")",'@SUM(1),'+cmd|x,`), 'formulas become plain text'); assert.ok(r.lines[1].includes(`,'-1+A1,`)); assert.equal(r.file, 'CAD_exam_1_results.csv');
r = run({ full_name: 'Ada Bello', email: 'ada@example.com', candidate_ref: '+234 803 000' }, { feedback: 'Good, clear work' });
assert.ok(r.lines[1].startsWith('Ada Bello,ada@example.com,+234 803 000,1,0,1,'), 'ordinary text and phone numbers are unchanged'); assert.ok(r.lines[1].includes(',-2,10,Marked,"Good, clear work",'), 'scores stay numbers'); assert.equal(r.lines.length, 2, 'candidates without a counted attempt are left out');
r = run({ full_name: '\t=1+1', email: 'x\r=2+2' }); assert.ok(r.lines[1].startsWith(`'\t=1+1,"x\r=2+2",`), 'hidden leading characters and line breaks are handled');

// Any script that makes a CSV must carry the protection.
const files = ['', 'pages/', 'admin/'].flatMap(d => readdirSync(new URL(d || './', root)).filter(f => f.endsWith('.js')).map(f => d + f)), exporting = files.filter(f => read(f).includes('text/csv'));
assert.ok(exporting.length >= 3); for (const f of exporting) assert.match(read(f), /\/\^\[=\+\\-@/, f + ' protects its CSV export');
console.log('PASS CSV exports never run typed text as formulas');
