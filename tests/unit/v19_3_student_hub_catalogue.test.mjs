// V19.3 (migration 090): Student Hub course catalogue, one-window application, How to apply page,
// staff-edited course details, results only in the Student Portal, and temporary first passwords.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8').replace(/\r\n/g, '\n'); // same result on Windows and on GitHub

const sql = read('supabase/migrations/090_student_hub_catalogue.sql');
// 1. Published courses are readable by visitors without the staff-only can_read() check.
assert.match(sql, /drop policy if exists read_courses on public\.courses/i);
assert.match(sql, /create policy read_courses_public on public\.courses for select to anon, authenticated\s+using \(workflow_status = 'published' and is_active\)/i);
assert.match(sql, /create policy read_courses_staff on public\.courses for select to authenticated\s+using \(public\.can_read\('courses'\)\)/i);
// 5. and 6. Course details and the How to apply page are edited only by authorised staff, with an audit trail.
for (const fn of ['course_details_save', 'package_details_save', 'public_page_save']) {
  assert.match(sql, new RegExp('function public\\.' + fn + '\\('), fn + ' exists');
}
assert.match(sql, /public\.is_admin\(\) or public\.can_write\('courses'\)/);
assert.ok((sql.match(/insert into public\.audit_log/g) || []).length >= 3, 'every save is audited');
assert.match(sql, /p_slug is distinct from 'how-to-apply'/);
// 7. Temporary password: only for students who have never signed in, never for staff.
assert.match(sql, /function public\.student_set_temporary_password\(p_user uuid\)/);
assert.match(sql, /last_sign_in_at is null/);
assert.match(sql, /grant execute on function public\.student_set_temporary_password\(uuid\) to service_role/);
assert.doesNotMatch(sql, /grant execute on function public\.student_set_temporary_password\(uuid\) to (anon|authenticated)/);
assert.match(sql, /function public\.my_exam_results\(\)/);
console.log('PASS migration 090: public course reads, audited staff editing, temporary passwords, results for the signed-in student');

// 2. and 3. Student Hub: staff login only in the header; grouped catalogue opened by default.
const hub = read('frontend/student-hub.html');
const staffLinks = hub.split('href="/staff-login"').length - 1;
assert.equal(staffLinks, 1, 'one Staff login link');
assert.ok(hub.indexOf('href="/staff-login"') < hub.indexOf('</header>'), 'the Staff login link is in the header');
assert.match(hub, /id="hubCatalogue"/);
assert.match(hub, /js\/hub-catalogue\.js/);
assert.match(hub, /js\/apply-window\.js/);
assert.match(hub, /js\/passport-photo\.js/);
const cat = read('frontend/js/hub-catalogue.js');
assert.match(cat, /Full Package/);
assert.match(cat, /\(gi \? "" : " open"\)/, 'the first level is open on every visit'); assert.match(cat, /function openOnly/, 'one level is open at a time');
assert.match(cat, /Check payment status/);
assert.match(cat, /AHApplyWindow\.open/);
console.log('PASS Student Hub: staff login in the header only, grouped catalogue, Apply window');

// 4. Apply window: details with password, summary, payment, verify, then the application profile.
const win = read('frontend/js/apply-window.js');
for (const s of ['signUp', 'start_application', 'save_application_form', 'create-application', 'verify-payment', 'claim_payment', 'submit_application']) {
  assert.ok(win.includes(s), 'Apply window uses ' + s);
}
assert.match(win, /AHPassport\.compress/);
assert.match(win, /"\/apply/);
console.log('PASS Apply window follows details → summary → payment → verify → application profile');

// 6. How to apply page is public, linked and cached.
const hta = read('frontend/how-to-apply.html');
assert.match(hta, /js\/pages\/how-to-apply\.js/);
assert.doesNotMatch(hta, /<script>(?!<\/script>)/, 'no inline scripts (CSP)');
assert.match(read('frontend/sw.js'), /"\/how-to-apply"/);
assert.match(read('frontend/vercel.json'), /"\/how-to-apply"/);
assert.match(read('frontend/js/course-details-editor.js'), /public_page_save/);
assert.match(read('frontend/admin-dashboard.html'), /js\/course-details-editor\.js/);
console.log('PASS How to apply page and the staff editors');

// Cloudflare Pages headers mirror the security headers in vercel.json.
const headers = read('frontend/_headers');
const vercel = JSON.parse(read('frontend/vercel.json'));
for (const h of vercel.headers[0].headers) assert.ok(headers.includes(h.key + ': ' + h.value), '_headers carries ' + h.key);
assert.match(headers, /\/sw\.js\n  Cache-Control: no-cache\n  Service-Worker-Allowed: \//);
console.log('PASS Cloudflare Pages _headers mirror the security headers');
// V20.4.5: every "Apply now" button opens the application window, where the category and course are chosen.
for (const f of ['student-hub', 'how-to-apply', 'exams', 'verify-document', 'staff-login', 'forgot-password', 'admin-register', 'payment-success', 'staff-invite-accept']) {
  const btns = [...read(`frontend/${f}.html`).matchAll(/<a class="btn btn-primary[^"]*" href="([^"]+)">Apply now<\/a>/g)].map((m) => m[1]);
  assert.ok(btns.length >= 2 && btns.every((h) => h === (f === 'student-hub' ? '#apply' : '/student-hub#apply')), f + ': Apply now opens the application window');
}
