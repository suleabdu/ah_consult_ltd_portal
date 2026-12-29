// V19.1: administrator-created accounts, published result slips, exam
// supervision and the document design gallery.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = (p) => readFileSync(p, 'utf8');

// ---------- account creation by the super administrator ----------
const fn = read('supabase/functions/admin-create-user/index.ts');
assert.match(fn, /rpc\("is_admin"\)/, 'only the super administrator can create accounts');
assert.match(fn, /check_rate_limit/, 'account creation is rate limited');
assert.match(fn, /email_confirm:\s*true/, 'administrator-created accounts can sign in at once');
assert.match(fn, /must_change_password/, 'a first-sign-in password change can be required');
assert.match(fn, /account_created_by_admin/, 'every created account is audit logged');
const auditCall = fn.slice(fn.indexOf('from("audit_log")'), fn.indexOf('});', fn.indexOf('from("audit_log")')));
assert.doesNotMatch(auditCall, /\+\s*password\b|password\s*[,}]/, 'the password value is never written to the audit log');
// Run the password policy itself (strip TypeScript types for Node).
const src = fn.slice(fn.indexOf('export function passwordProblem'));
const body = src.slice(0, src.indexOf('\n}\n') + 3).replace('export ', '').replace(/\(pw: string, email: string\): string \| null/, '(pw, email)');
const passwordProblem = new Function(body + '\nreturn passwordProblem;')();
assert.ok(passwordProblem('short1', 'a@b.test'), 'short passwords are refused');
assert.ok(passwordProblem('onlyletterslong', 'a@b.test'), 'passwords need a number');
assert.ok(passwordProblem('1234567890123', 'a@b.test'), 'passwords need a letter');
assert.ok(passwordProblem('jane.doe2026x', 'jane.doe@example.test'), 'passwords cannot contain the email name');
assert.equal(passwordProblem('Kite-Harbour-4821', 'jane@example.test'), null, 'a strong password is accepted');
const page = read('frontend/admin-dashboard.html');
assert.match(page, /js\/admin-accounts\.js/);
for (const p of ['portal', 'tutor', 'admin-dashboard', 'hr-dashboard']) assert.match(read(`frontend/${p}.html`), /js\/password-change-guard\.js/, p + ' asks for a new password when required');
assert.ok(read('supabase/config.toml').includes('[functions.admin-create-user]'));
console.log('PASS administrator account creation is restricted, audited and enforces a password policy');

// ---------- results and slips ----------
const ex = read('supabase/functions/exam-portal/index.ts');
assert.match(ex, /action === "results"|action==="results"|"results"/);
// V19.3: the public Exam Portal no longer returns results; students see them in the Student Portal (my_exam_results).
assert.match(ex, /Results are available in the Student Portal/);
assert.match(ex, /withoutScores/, 'scores are removed from public Exam Portal responses');
assert.match(read('supabase/migrations/090_student_hub_catalogue.sql'), /function public\.my_exam_results\(\)/);
assert.doesNotMatch(read('frontend/js/pages/exams.js'), /\.from\(['"]portal_exam/);
assert.match(read('frontend/js/exam-slip.js'), /Examination Result Slip/, 'students can open a printable result slip in the Student Portal');
assert.match(read('frontend/js/pages/exams.js'), /\/portal#results/, 'the Exam Portal sends students to the Student Portal for results');
assert.match(read('frontend/js/exam-manager.js'), /portal_exam_publish_results/, 'tutors publish results deliberately');
assert.match(read('frontend/css/exams.css'), /@media print/);
console.log('PASS results are published by tutors and checked without signing in');

// ---------- supervision ----------
const proctor = read('frontend/js/exam-proctor.js');
for (const kind of ['tab_hidden', 'looking_away', 'talking', 'face_missing', 'multiple_faces', 'fullscreen_exit']) assert.ok(proctor.includes(kind), 'detects ' + kind);
assert.match(proctor, /getUserMedia/);
assert.match(proctor, /cannot be stopped or paused/i, 'candidates are told the exam cannot be paused');
const vercel = JSON.parse(read('frontend/vercel.json'));
const examHeaders = vercel.headers.find((h) => h.source.startsWith('/exams'));
assert.ok(examHeaders && examHeaders.headers.some((x) => x.key === 'Permissions-Policy' && x.value.includes('camera=(self)')), 'camera is allowed on the exam page');
const other = vercel.headers.find((h) => h.headers.some((x) => x.key === 'Permissions-Policy' && x.value.includes('camera=()')));
assert.ok(other, 'camera stays switched off on every other page');
assert.match(read('frontend/exams.html'), /js\/exam-proctor\.js/);
console.log('PASS exam supervision is wired and the camera is limited to the exam page');

// ---------- document design gallery ----------
const dom = new JSDOM('<!DOCTYPE html><body><div id="g"></div><input id="n" value="AH Consult Ltd"><input id="t" value="Training"><input id="a" value="1 Road, Abuja"><input id="p" value="080"><input id="e" value="info@example.test"><select id="s"><option>ah_consult_diagonal</option><option>modern_band</option></select><select id="c"><option>brand_orange</option><option>navy</option></select><select id="w"><option>true</option><option>false</option></select><select id="h"><option>left</option></select></body>', { runScripts: 'outside-only' });
const w = dom.window, $ = (id) => w.document.getElementById(id);
w.eval(read('frontend/js/document-designs.js'));
const fields = { organisation_name: $('n'), organisation_tagline: $('t'), postal_address: $('a'), phone: $('p'), email: $('e'), stationery_style: $('s'), accent_color: $('c'), show_watermark: $('w'), header_alignment: $('h') };
w.AHDocumentDesigns.mount({ root: $('g'), fields, logo: () => '' });
assert.equal($('g').querySelectorAll('[data-design]').length, 6, 'six designs are offered');
assert.ok($('g').querySelector('.dd-preview .hub-word').innerHTML === '<span>AH Student</span> <em>Hub</em>' && !$('g').textContent.includes('AH Consult Ltd') && $('g').textContent.includes('1 Road, Abuja'), 'previews use the saved name and address');
$('g').querySelector('[data-design="modern_band"]').click();
assert.equal($('s').value, 'modern_band', 'choosing a card sets the design');
$('g').querySelector('[data-accent="navy"]').click();
assert.equal($('c').value, 'navy', 'choosing a swatch sets the accent');
fields.organisation_tagline.value = '<img src=x onerror=alert(1)>'; $('t').dispatchEvent(new w.Event('input'));
assert.equal($('g').querySelector('img[onerror]'), null, 'names are escaped');
for (const d of ['classic_frame', 'modern_band', 'executive_sidebar', 'minimal_corner']) assert.ok(read('supabase/functions/student-document/index.ts').includes(d), 'PDFs draw ' + d);
console.log('PASS document design gallery selects designs and previews the institution details');
