// V20.22: who approves and publishes results is decided in the database and explained the same way on every page.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/110_result_approval_and_admin_assessments.sql'), res = read('frontend/js/admin/results.js'), add = read('frontend/js/admin/assessments.js'), dash = read('frontend/js/pages/admin-dashboard.js'), tutor = read('frontend/js/pages/tutor.js'), html = read('frontend/admin-dashboard.html');
assert.match(sql, /p_action <> 'publish' or public\.has_role\('academic', 'exam_officer'\)/);
for (const f of ['results_approve(uuid[])', 'results_send_back(uuid, text)', 'results_waiting()', 'results_save(uuid, text, int, int, int, text, int)']) for (const l of ['revoke all on function', 'grant execute on function']) assert.ok(sql.split('\n').some((x) => x.startsWith(l) && x.includes('public.' + f)), f + ' is closed to visitors and open to signed-in staff');
assert.match(sql, /r\.approved_at is null then raise exception/); assert.match(sql, /approved_at is not null and grading_model/);
// The page offers approving and publishing only when the database says so.
for (const m of res.match(/[^;\n]*'(?:Approve|Publish|Send back)', 'result'\)/g)) assert.match(m, /can\.publish/);
assert.ok(html.indexOf('/js/admin/assessments.js') > 0 && html.indexOf('/js/admin/assessments.js') < html.indexOf('/js/admin/results.js'));
assert.match(dash, /exam_officer:'Exam Officer'/); assert.match(dash, /isAdmin\|\|me\.role==='academic'\?'tutorAttendance':'report'/);
// Text typed by staff is always escaped.
assert.match(res, /esc\(r\.staff_note\)/); assert.match(tutor, /esc\(x\.staff_note\|\|''\)/); assert.match(add, /esc\(row\.staff_note \|\| ''\)/);
assert.match(tutor, /\[o\.back, 'result', 'sent back'\]/);
console.log('V20.22 result approval tests: passed');
