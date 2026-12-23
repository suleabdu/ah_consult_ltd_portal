// Phase 1c: Exam Portal layout, quiet connection notice, fair validation rules,
// activity log in Reports and phone-first tap sizes.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (f) => readFileSync(f, 'utf8');

// Exam Portal: left = candidate / sign-in, then instructions with current and upcoming exams;
// right = page title and the exams, questions or results. Phones stack per screen.
const ex = read('frontend/js/pages/exams.js'), xcss = read('frontend/css/exams.css');
assert.match(ex, /'<aside class="ex-prof panel"/); assert.match(ex, /'<section class="ex-work panel"/); assert.match(ex, /'<aside class="ex-info panel"/);
for (const v of ['login', 'list', 'paper', 'results']) assert.match(ex, new RegExp('frame\\("' + v + '"'), v + ' screen uses the layout');
assert.match(ex, /function upcomingHtml\(exams, skipId\)/); assert.match(ex, /<h2 class="ex-box-title">Exam instructions<\/h2>/);
assert.match(ex, /class="ex-paper-bar"/, 'title, timer and Submit stay at the top of the questions');
assert.match(ex, /focus\(\{ preventScroll: true \}\)/);
assert.match(ex, /id="exErr" role="alert"/, 'sign-in errors appear next to the form');
assert.match(xcss, /\.ex-frame\[data-view="login"\]\{grid-template-areas:"prof" "info" "work"\}/);
assert.match(xcss, /\.ex-paper-bar\{position:sticky;top:0/);

// The slow-connection notice appears only when a saved copy is really shown.
const oc = read('frontend/js/offline-cache.js');
assert.match(oc, /STALL_MS = 10000/); assert.match(oc, /clearTimeout\(timer\); if \(!done\)/);
assert.doesNotMatch(oc, /Promise\.race\(\[guarded/);
for (const f of ['admin-dashboard', 'hr-dashboard', 'portal', 'tutor']) assert.match(read('frontend/' + f + '.html'), /offline-cache\.js\?v=3/);

// Validation: phone numbers typed with spaces, dashes, brackets or 234 are accepted and cleaned;
// signing in never applies the new-password length rule.
const apply = read('frontend/js/pages/apply.js'), reg = read('frontend/js/pages/admin-register.js');
const ngSrc = /const ngPhone=s=>\{[^\n]+\};/.exec(apply)[0];
const ngPhone = new Function(ngSrc + ' return ngPhone;')();
const ok = (v) => /^(\+234|0)[789][01]\d{8}$/.test(ngPhone(v));
for (const v of ['0803 123 4567', '0803-123-4567', '(0803) 1234567', '2348031234567', '+234 803 123 4567']) assert.ok(ok(v), v);
for (const v of ['0803123456', '12345', '0603 123 4567']) assert.ok(!ok(v), v);
assert.match(apply, /if\(up&&\(\$\('#pw'\)\.value\|\|''\)\.length<8\)/); assert.match(apply, /if\(!up&&!\(\$\('#pw'\)\.value\|\|''\)\)er\.pw='Enter your password\.'/);
assert.match(reg, /\$\('#ph'\)\.value=ngPhone\(\$\('#ph'\)\.value\)/);

// Activity log: in Reports, 10 most recent, filters and search; Home shows cards.
const al = read('frontend/js/activity-log.js'), admin = read('frontend/js/pages/admin-dashboard.js'), hr = read('frontend/js/pages/hr-dashboard.js');
assert.match(al, /var PAGE = 10;/); assert.match(al, /sb\.rpc\("audit_search"/); assert.match(al, /Show 10 more/);
for (const k of ['type="search"', '<span>Type</span>', '<span>From</span>', '<span>To</span>']) assert.ok(al.includes(k), k);
assert.match(admin, /\{key:'reports',label:'Reports',ids:\['intelligence','audit'\]\}/);
assert.doesNotMatch(admin, /'sync','audit','health'/);
assert.match(admin, /window\.AHActivityLog\.cards\(D\.audit,6\)/);
assert.match(hr, /\{label:'Reports',items:\[item\('audit','Activity log',canAudit\)\]\}/);
assert.match(hr, /id="hrHomeActivity"/);
for (const f of ['admin-dashboard', 'hr-dashboard']) assert.match(read('frontend/' + f + '.html'), /js\/activity-log\.js\?v=(19\.[4-9]|2\d\.)/);
const m89 = read('supabase/migrations/089_audit_log_search.sql');
assert.match(m89, /create or replace function public\.audit_search/); assert.match(m89, /least\(coalesce\(p_limit, 10\), 100\)/);
assert.match(m89, /if not public\.is_admin\(\) and not public\.can_read\('governance_audit'\)/);
assert.match(m89, /revoke all on function public\.audit_search[^;]+from public, anon;/);

// Phone first: dashboards' buttons and fields are at least 44px tall; footer links tappable.
assert.match(read('frontend/css/staff-ui.css'), /#main \.btn,#main \.btn\.s,main \.btn,main button[^{]+\{min-height:44px\}/);
assert.match(read('frontend/css/site-typography.css'), /\.site-footer \.foot-grid li a\{display:inline-flex;align-items:center;min-height:44px\}/);
assert.match(read('frontend/css/home.css'), /\.hub-jump\{display:flex;flex-wrap:wrap;/);
console.log('PASS v19.3 phase 1c exam layout, notices, validation, activity log, phone-first');
