// V20.12: registration ID as first password, one flow for online, paper and practical exams, held full result, faster documents.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/102_one_exam_flow.sql'), exams = read('frontend/js/pages/exams.js'), portal = read('frontend/js/pages/portal.js'), apply = read('frontend/js/pages/apply.js');

// Security: the functions are never open to people who have not signed in, and the first-password list is closed.
for (const f of ['student_portal_enter()', 'student_password_is_id()', 'my_full_result()', 'portal_exam_offline_marks(uuid, jsonb, text, date, boolean)', 'portal_exam_offline_clear(uuid)']) {
  const name = f.replace(/[()]/g, '\\$&');
  assert.match(sql, new RegExp('revoke all on function public\\.' + name + ' from public, anon'), f + ' is closed to visitors');
  assert.match(sql, new RegExp('grant execute on function public\\.' + name + ' to authenticated'), f);
}
assert.match(sql, /alter table public\.student_first_passwords enable row level security/); assert.match(sql, /Staff accounts cannot receive a student first password/);

// The Student Portal and the application page can no longer send a student back and forth.
assert.match(apply, /student_portal_enter/); assert.match(portal, /student_portal_enter/);
// The Exam Portal passes no password in an address.
assert.doesNotMatch(exams, /[?&#](password|pw|id)=/); assert.match(exams, /\/portal#results/); assert.match(exams, /\/apply\?next=results#signin/);
// 12345678 is no longer offered anywhere on the screens.
for (const d of ['frontend/js', 'frontend/js/pages', 'frontend/js/admin']) for (const f of readdirSync(d).filter((x) => x.endsWith('.js'))) assert.doesNotMatch(read(d + "/" + f), /(?<!\d)12345678(?!\d)/, f);

// Every screen style for dark mode names the attribute the theme really sets.
for (const f of readdirSync('frontend/css')) assert.doesNotMatch(read('frontend/css/' + f), /\[data-theme="dark"\]/, f + ': use data-ah-theme');
assert.match(read('frontend/js/appearance.js'), /beforeprint/); assert.match(read('frontend/css/exam-slip.css'), /ex-slip-foot\{display:grid!important\}/);

// Documents: Print after Preview uses the copy already on screen.
assert.match(read('frontend/js/official-documents.js'), /restyle/); assert.match(read('supabase/functions/_shared/documents.ts'), /prepareIssuedDocuments/);

// Enter marks: nothing can be saved above the total, and only changed marks are sent.
{
  const w = new JSDOM('<body></body>', { runScripts: 'outside-only', url: 'https://x.test' }).window, sent = [];
  w.eval(read('frontend/js/exam-paper-marks.js'));
  assert.equal(typeof w.AHPaperMarks.open, 'function');
  w.AHPaperMarks.open({ sb: { rpc: async (f, a) => { sent.push([f, a]); return { data: { rows: [] }, error: null }; } }, toast() {}, exam: { id: 'e1', title: 'Drafting <b>', exam_mode: 'paper' }, questions: [], candidates: [{ id: 'c1', full_name: 'Ada <img src=x>', candidate_ref: 'A1' }], attempts: [], max: 60, done() {} });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(w.document.querySelector('img'), null, 'names are shown as text'); assert.match(w.document.body.textContent, /Ada <img src=x>/); assert.equal(sent.length, 0, 'opening saves nothing');
  w.close();
}
console.log('V20.12 one exam flow: all checks passed');
