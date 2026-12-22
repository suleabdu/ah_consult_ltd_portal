// V20.3: the Student Portal menu lists areas (Home, Learning, Results, My account). An area with two or
// more pages opens a page of cards; applicants who are not admitted keep a short menu. The mode is opt-in
// (o.hubs), so the Tutor Portal and HR workspace keep their grouped menus until they move.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const core = readFileSync('frontend/js/portal-core.js', 'utf8');
const hub = readFileSync('frontend/js/hub-cards.js', 'utf8');
const portal = readFileSync('frontend/js/pages/portal.js', 'utf8');
const html = readFileSync('frontend/portal.html', 'utf8');

function boot(nav, opts = {}, hash = '') {
  const dom = new JSDOM('<!doctype html><div id="root"></div>', { runScripts: 'outside-only', url: 'https://portal.test/portal' + hash });
  const w = dom.window; w.scrollTo = () => {};
  w.eval(hub); w.eval(core);
  const seen = [];
  const ui = w.PC.shell({ cap: 'Student portal', who: 'Ada', footer: 'Student Portal', nav: () => nav, start: 'home', render: (id) => { seen.push(id); return '<h1>' + id + '</h1>'; }, wire: () => {}, signOut: () => {}, ...opts });
  return { w, ui, seen, nav: w.document.getElementById('nav'), main: w.document.getElementById('main') };
}
const admitted = [
  { label: '', items: [['home', 'Home', '']] },
  { key: 'learning', label: 'Learning', icon: 'book', intro: 'Your courses.', items: [['courses', 'My courses', ''], ['assignments', 'Assignments', '', 2], ['lectures', 'Lectures', '']] },
  { key: 'results', label: 'Results', icon: 'star', items: [['results', 'Results', ''], ['defer', 'Defer a course', '']] },
  { key: 'account', label: 'My account', icon: 'person', items: [['documents', 'Documents', ''], ['profile', 'Profile', '']] }
];
const applicant = [
  { label: '', items: [['home', 'Home', ''], ['apps', 'Applications', '']] },
  { key: 'account', label: 'My account', icon: 'person', items: [['documents', 'Documents', ''], ['profile', 'Profile', '']] }
];
const opts = { hubs: true, purpose: { courses: 'Everything you are enrolled in.' }, icons: { home: 'home', courses: 'book' }, badgeWords: { assignments: 'assignments to do' } };
const areas = (nav) => [...nav.querySelectorAll('[data-v]')].map((b) => [b.dataset.v, b.textContent.trim()]);

// Admitted student: four menu entries; areas with several pages open their card page.
let t = boot(admitted, opts);
assert.deepEqual(areas(t.nav), [['home', 'Home'], ['area-learning', 'Learning2'], ['area-results', 'Results'], ['area-account', 'My account']]);
assert.equal(t.nav.querySelector('[data-area="learning"] .b').getAttribute('aria-label'), '2 to do', 'the area shows work waiting');
t.ui.go('area-learning');
assert.equal(t.w.location.hash, '#area-learning', 'an area page has its own address');
assert.equal(t.main.querySelector('h1').textContent, 'Learning');
assert.deepEqual([...t.main.querySelectorAll('a.hub-card')].map((a) => a.getAttribute('href')), ['#courses', '#assignments', '#lectures'], 'one card per page, in menu order');
assert.equal(t.main.querySelector('.hub-card-text').textContent, 'Everything you are enrolled in.');
assert.equal(t.main.querySelector('.hub-badge').getAttribute('aria-label'), '2 assignments to do');
assert.ok(!t.seen.includes('area-learning'), 'area pages are drawn by the shell, not the page');
assert.equal(t.nav.querySelector('.act').dataset.area, 'learning');
assert.equal(t.nav.querySelector('.act').getAttribute('aria-current'), 'page');

// Clicking a card opens the page; the trail links back to the area.
t.main.querySelector('a.hub-card[href="#lectures"]').dispatchEvent(new t.w.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
assert.equal(t.w.location.hash, '#lectures');
assert.deepEqual([...t.main.querySelectorAll('.crumbs li')].map((li) => li.textContent), ['Home', 'Learning', 'Lectures']);
assert.equal(t.nav.querySelector('.act').getAttribute('aria-current'), 'true', 'the area stays highlighted on its pages');
t.main.querySelector('.crumbs a[data-crumb="area-learning"]').dispatchEvent(new t.w.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
assert.equal(t.w.location.hash, '#area-learning');

// A page whose name matches its area is not named twice in the trail.
t.ui.go('results');
assert.deepEqual([...t.main.querySelectorAll('.crumbs li')].map((li) => li.textContent), ['Home', 'Results']);

// Old addresses and area addresses open directly; unknown ones fall back to Home.
assert.equal(boot(admitted, opts, '#defer').main.querySelector('h1').textContent, 'defer');
assert.equal(boot(admitted, opts, '#area-account').main.querySelector('h1').textContent, 'My account');
assert.equal(boot(admitted, opts, '#area-nothing').main.querySelector('h1').textContent, 'home');

// Applicant (not admitted): Home, Applications and My account only; no Learning or Results.
t = boot(applicant, opts);
assert.deepEqual(areas(t.nav), [['home', 'Home'], ['apps', 'Applications'], ['area-account', 'My account']]);
assert.equal(boot(applicant, opts, '#area-learning').main.querySelector('h1').textContent, 'home', 'an applicant cannot open a Learning page');

// An area with one page links straight to it.
t = boot([{ label: '', items: [['home', 'Home', '']] }, { key: 'account', label: 'My account', items: [['profile', 'Profile', '']] }], opts);
assert.deepEqual(areas(t.nav), [['home', 'Home'], ['profile', 'My account']]);

// Without hubs the grouped menu is unchanged (Tutor Portal, HR workspace).
t = boot(admitted, {});
assert.equal(t.nav.querySelectorAll('.nav-group-toggle').length, 3);
assert.equal(t.nav.querySelectorAll('.nav-area').length, 0);

// The Student Portal turns it on, with the agreed four areas and a card text for every page.
assert.match(portal, /nav: NAV, hubs: true, purpose: PURPOSE, icons: ICONS/);
const labels = [...portal.match(/const NAV = \(\) => admitted\(\) \? \[([\s\S]*?)\] : \[/)[1].matchAll(/label: '([^']*)'/g)].map((m) => m[1]);
assert.deepEqual(labels, ['', 'Learning', 'Results', 'My account']);
const ids = [...portal.match(/const NAV = \(\) => admitted\(\) \? \[([\s\S]*?)\n \];/)[1].matchAll(/\['([a-z]+)', '/g)].map((m) => m[1]);
const purpose = portal.match(/const PURPOSE = \{([^}]*)\}/)[1];
for (const id of ids.filter((x) => x !== 'home')) assert.ok(new RegExp('\\b' + id + ':').test(purpose), id + ' has a card text');
assert.ok(html.indexOf('/js/hub-cards.js') > -1 && html.indexOf('/js/hub-cards.js') < html.indexOf('/js/portal-core.js'), 'cards load before the shell');
assert.match(html, /\/css\/hub-cards\.css\?v=\d+/);
// V20.3.2: the Tutor Portal uses the same mode: Home, Teaching, Account.
const tutor = readFileSync('frontend/js/pages/tutor.js', 'utf8'), tutorHtml = readFileSync('frontend/tutor.html', 'utf8');
assert.match(tutor, /nav: NAV, hubs: true, purpose: PURPOSE, icons: ICONS/);
const tnav = tutor.match(/const NAV = \(\) => \[([\s\S]*?)\n \];/)[1];
assert.deepEqual([...tnav.matchAll(/label: '([^']*)'/g)].map((m) => m[1]), ['', 'Teaching', 'Account']);
const tpurpose = tutor.match(/const PURPOSE = \{([^}]*)\}/)[1];
for (const id of [...tnav.matchAll(/\['([a-z]+)', '/g)].map((m) => m[1]).filter((x) => x !== 'dash')) assert.ok(new RegExp('\\b' + id + ':').test(tpurpose), 'tutor ' + id + ' has a card text');
assert.ok(tutorHtml.indexOf('/js/hub-cards.js') > -1 && tutorHtml.indexOf('/js/hub-cards.js') < tutorHtml.indexOf('/js/portal-core.js'));
console.log('PASS V20.3 Student and Tutor Portal areas and card pages');
