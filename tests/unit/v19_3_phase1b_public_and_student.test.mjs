// Phase 1b: public pages, sign-in pages, the application portal, the student portal and the
// Exam Portal made simpler, more readable and free of repetition.
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';

const read = (f) => readFileSync(f, 'utf8');
const pages = readdirSync('frontend').filter((f) => f.endsWith('.html'));

// Brand images ship with the site; no page depends on a personal Google Drive link.
for (const f of ['ah-logo.png', 'favicon-64.png', 'apple-touch-icon.png', 'hero-default.jpg'])
  assert.ok(existsSync('frontend/assets/brand/' + f), f + ' is self-hosted');
for (const f of pages) assert.doesNotMatch(read('frontend/' + f), /1Qp_nbC6oekgdzjJqGBHwHw125t1ABYUf|1j4e1Rx5igtD7_4GTuVhz7WlQ3lCyrF68/, f + ' uses the local logo');
assert.match(read('frontend/apply.html'), /<img class="lg" src="\/assets\/brand\/[a-z-]+\.svg(\?v=\d+)?"/, 'no broken-image box on the application page');

// Readable buttons and headings.
assert.match(read('frontend/css/home.css'), /\.public-v18 \.btn-primary,\.public-v18 \.hiring-notice-link\{background:var\(--btn-bg,#945f08\);border-color:var\(--btn-bg,#945f08\);color:#fff\}/);
assert.match(read('frontend/css/components.css'), /\.v18 main \.hero h1,\.v18 \.hero h1\{color:#fff!important\}/, 'staff invitation heading visible');
assert.match(read('frontend/js/theme.js'), /function readableOnWhite\(hex\)/, 'admin-chosen brand colours stay readable');
assert.match(read('frontend/css/site-typography.css'), /body\.ahds \.side input\[type=checkbox\]\{width:20px;height:20px/);

// Public navigation.
assert.equal(read('frontend/careers.html'), read('frontend/recruitment.html'));
assert.match(read('frontend/careers.html'), /<a href="\/#about">About<\/a><a href="\/#services">Services<\/a><a href="\/#projects">Projects<\/a>/, 'careers uses the corporate menu');
const hub = read('frontend/student-hub.html');
// V19.3: each course in the admissions catalogue has its own "Apply now" button (requested); other wordings stay retired.
assert.doesNotMatch(hub, />(Start an application|Register for training)</, 'one name for applying');
assert.match(hub, /<nav class="hub-jump" aria-label="Jump to a section">/);
const nf = read('frontend/404.html');
assert.match(nf, /<h1 id="nfTitle">Page not found<\/h1>/);
assert.match(nf, /href="\/"><b>AH Consult services<\/b>/);
assert.match(nf, /href="\/student-hub"><b>AH Student Hub<\/b>/);
assert.match(read('frontend/payment-success.html'), /<title>Payment status \| AH Student Hub<\/title>/);

// Application portal: no unused second deferral screen; next step right under the status.
const apply = read('frontend/js/pages/apply.js'), applyHtml = read('frontend/apply.html');
assert.doesNotMatch(apply, /defermentView/);
assert.match(apply, /return 'Not admitted'/, 'same status words as the Student Portal');
assert.match(apply, /<p>\$\{esc\(b\[2\]\)\}<\/p><\/div><\/section>\$\{a\?nextAction:''\}/);
assert.match(apply, /student_portal_enter/, 'V20.12: an admitted student goes straight in');
assert.match(applyHtml, /<a class="hbrand" href="\/student-hub"/);
assert.match(applyHtml, /Need help\? Contact us/);

// Student portal: names match headings, one Results page, a working History page.
const portal = read('frontend/js/pages/portal.js');
assert.match(portal, /\['courses', 'My courses', ''\]/); assert.match(portal, /<h1>My courses<\/h1>/);
assert.match(portal, /\['lectures', 'Lectures', ''\], \['materials', 'Course materials', ''\]/); assert.match(portal, /<h1>Lectures<\/h1>/); // V20.1: course materials have their own page
assert.match(portal, /\['tutors', 'My tutors', ''\]/); assert.match(portal, /<h1>My tutors<\/h1>/);
assert.match(portal, /\['defer','Defer a course',''\]/); assert.match(portal, /<h1>Defer a course<\/h1>/);
assert.match(portal, /\['timeline','History',''\]/); assert.match(portal, /V\.timeline = \(\) =>/, 'History has a page');
assert.doesNotMatch(portal, /\['academic', 'Academic Record'/, 'Academic Record merged into Results');
assert.match(portal, /<h1>Results<\/h1>[\s\S]*id="myFullResult"[\s\S]*id="myExamResults"/); assert.doesNotMatch(portal, /academicRecordHtml/, 'V20.41: Results shows only the result and the exams');
assert.doesNotMatch(portal, /<small>Assignments to do<\/small>|st-more/, 'Home no longer repeats figures');
assert.match(portal, /data-px-start=/); assert.match(portal, /sessionStorage\.setItem\('ahExamHandoff'/);

// Shared portal shell: trail, Back button, safe page rendering.
const core = read('frontend/js/portal-core.js');
assert.match(core, /class="crumbs" role="navigation" aria-label="You are here"><ol>/);
assert.match(core, /history\.pushState\(\{ pc: cur \}, "", "#" \+ cur\)/);
assert.match(core, /window\.addEventListener\("popstate"/);
assert.match(core, /This page could not open/);

// Exam Portal: a real heading, details handed over once, then deleted.
const exams = read('frontend/js/pages/exams.js');
assert.match(exams, /<h2 class="ex-login-title">Sign in to your exam<\/h2>/); assert.match(exams, /<h1 class="ex-page-title">Exam Portal<\/h1>/);
assert.match(exams, /sessionStorage\.removeItem\("ahExamHandoff"\)/);
assert.match(exams, /Date\.now\(\) - handoff\.t > 600000/, 'hand-off expires after 10 minutes');

console.log('PASS v19.3 phase 1b public pages, application, student and exam portals');
