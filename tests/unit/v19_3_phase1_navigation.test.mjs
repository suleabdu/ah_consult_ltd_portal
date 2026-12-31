// Phase 1 (usability and navigation): the staff dashboards are arranged for people with
// little computer experience. Daily work first, system tools folded under Settings, one
// name per page, a "you are here" trail, Back button support, a page finder, a purpose
// line on every page, a task-first Home and one exam tool for tutors.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const admin = readFileSync('frontend/js/pages/admin-dashboard.js', 'utf8');
const tutor = readFileSync('frontend/js/pages/tutor.js', 'utf8');
const hr = readFileSync('frontend/js/pages/hr-dashboard.js', 'utf8');
const perms = readFileSync('frontend/js/role-permission-editor.js', 'utf8');
const css = readFileSync('frontend/css/staff-ui.css', 'utf8');

// Menu order: daily work first; system tools together in Settings. V20.34: 6 areas, each opening a hub of cards.
const groups = admin.match(/const NAV_GROUPS=\[([\s\S]*?)\n \];/)[1];
const labels = [...groups.matchAll(/label:'([^']+)'/g)].map((m) => m[1]);
assert.deepEqual(labels, ['Home', 'Students', 'Teaching', 'Finance', 'Reports', 'Settings']);
assert.match(groups, /key:'settings',label:'Settings',ids:\['team','perms','signatures','grading','docTemplates','integrations','site','media','health','backups','release','records','recruitmentDeletion','danger'\]/);
assert.match(groups, /key:'students',label:'Students',ids:\['apps','addStudent','bulkImport','students','enrolment','deferments','profileChanges','documents','intakes','appQuestions'\]/);
assert.match(groups, /key:'reports',label:'Reports',ids:\['intelligence','audit'\]/, 'activity log lives in Reports');
// Students and Settings cards are grouped under headings, and every page of the area has exactly one card (V20.36: Students too).
for (const area of ['students', 'settings']) {
  const part = groups.slice(groups.indexOf(`key:'${area}'`)), ids = part.match(/ids:\[([^\]]*)\]/)[1].split(',').map((s) => s.replace(/'/g, ''));
  const sectionIds = [...part.match(/sections:\[([\s\S]*?)\]\]\}/)[1].matchAll(/\['[^']+',\[([^\]]*)\]?/g)].flatMap((m) => m[1].split(',').map((s) => s.replace(/'/g, '')));
  assert.deepEqual([...sectionIds].sort(), [...ids].sort(), `each ${area} page appears under exactly one heading`);
}
assert.match(admin, /const hubAreas=\(\)=>NAV_GROUPS\.filter\(g=>g\.key!=='overview'&&cardPages\(g\)\.length>1\)/, 'an area opens a hub only when it holds two or more pages for this person');
assert.match(admin, /target=g\.key==='overview'\?'overview':cards\.length===1\?cards\[0\]:areaId\(g\.key\)/, 'an area with one page links straight to it');
assert.doesNotMatch(admin, /hasWebsiteWorkspace&&siteSectionIds\.includes\(x\[0\]\)/, 'areas are no longer hidden from the menu for website editors');

// Every NAV2 page sits in exactly one group.
const nav2 = [...admin.match(/const NAV2=\[([\s\S]*?)\]\];/)[1].matchAll(/\['([a-zA-Z]+)','[^']*',\(\)=>/g)].map((m) => m[1]);
const grouped = [...groups.matchAll(/ids:\[([^\]]*)\]/g)].flatMap((m) => m[1].split(',').map((s) => s.replace(/'/g, '')));
for (const id of nav2) assert.equal(grouped.filter((g) => g === id).length, 1, id + ' is in exactly one menu group');

// Plain words; menu label and page heading agree.
for (const [id, label] of [['overview', 'Home'], ['bulkImport', 'Register many students'], ['intakes', 'Start dates (intakes)'], ['courses', 'Courses'], ['lecturers', 'Tutors'], ['deferments', 'Deferral requests'], ['audit', 'Activity log'], ['apps', 'Applicants'], ['students', 'Admitted students'], ['docTemplates', 'Documents']])
  assert.ok(admin.includes(`['${id}','${label}'`), id + ' is labelled "' + label + '"');
for (const old of ['Institutional Intelligence', 'Release Readiness', 'Audit Centre', 'Deferment Requests', 'Google Sheets Reconciliation', 'Website &amp; Branding', 'Data &amp; Deletion', 'Roles &amp; Permissions'])
  assert.ok(!admin.includes('<h1>' + old + '</h1>'), 'old heading "' + old + '" is gone');
assert.match(admin, /if\(h1&&!h1\.children\.length&&label&&h1\.textContent\.trim\(\)!==label\)h1\.textContent=label/, 'any remaining heading follows the menu label');
assert.match(admin, /lecturer:'Tutor',lecturers:'Tutors'/, 'one word for tutors');

// You are here, Back button, page finder, purpose line.
assert.match(admin, /<nav class="crumbs" aria-label="You are here">/);
assert.match(admin, /history\.pushState\(\{v\},'','#'\+v\)/);
assert.match(admin, /window\.addEventListener\('popstate'/);
assert.match(admin, /view=h&&isView\(h\)\?h:landing\(\)/, 'a #page address opens that page (or area) only if the role may see it');
assert.match(admin, /const isView=v=>navf\(\)\.some\(n=>n\[0\]===v\)\|\|hubAreas\(\)\.some\(g=>areaId\(g\.key\)===v\)/);
assert.match(admin, /id="navFind" type="search"/);
assert.match(admin, /No page matches\. Try another word\./);
const purposes = admin.match(/const PURPOSE=\{([^}]*)\}/)[1];
for (const id of nav2.filter((x) => x !== 'calendar')) assert.ok(purposes.includes(id + ':'), id + ' has a purpose line');

// Task-first Home.
assert.match(admin, /<h2 id="tasksTitle">Your tasks today<\/h2>/);
assert.match(admin, /deferral request'\+\(n6>1\?'s':''\)\+' to review/);
assert.match(admin, /class="card task-tile \$\{o\.cls/);

// One exam tool for tutors; earlier exams kept as history.
assert.match(tutor, /\['xportal', 'Exams', ''\]/);
assert.match(tutor, /\['exams', 'Earlier exams \(history\)', ''\]/);
assert.doesNotMatch(tutor, /Course exams \(in portal\)|Exam Portal \(\/exams\)/);
assert.match(tutor, /<div class="panel" hidden><h3>New exam<\/h3>/, 'new exams are no longer created in the old tool');

// HR and the permissions editor use the same words.
assert.match(hr, /item\('applications','Job applications',canRecruit\)/);
assert.match(hr, /item\('audit','Activity log',canAudit\)/);
assert.match(perms, /\['admin\.lecturers','Tutors'\]/);
assert.match(perms, /\['admin\.intakes','Start dates \(intakes\)'\]/);

// Readable in both themes.
assert.match(css, /html\[data-ah-theme="dark"\] body #main :is\(h1,h2,h3,h4\)\{color:#f5f5f4!important\}/);
assert.match(css, /#nav button,nav#nav button\{font-size:14\.5px;min-height:44px\}/);
for (const f of ['admin-dashboard', 'tutor', 'portal', 'hr-dashboard'])
  assert.match(readFileSync(`frontend/${f}.html`, 'utf8'), /css\/staff-ui\.css/, f + ' loads the staff ease-of-use styles');

console.log('PASS v19.3 phase 1 navigation and ease of use');
