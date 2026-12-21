// V20.3: the admin sidebar lists 7 areas; an area holding two or more pages opens a hub page of
// cards (js/hub-cards.js), one per page. Cards are real links to each page's own #address.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const hubSrc = readFileSync('frontend/js/hub-cards.js', 'utf8');
const admin = readFileSync('frontend/js/pages/admin-dashboard.js', 'utf8');
const html = readFileSync('frontend/admin-dashboard.html', 'utf8');
const css = readFileSync('frontend/css/hub-cards.css', 'utf8');

const dom = new JSDOM('<!doctype html><main id="m"></main>', { runScripts: 'outside-only' });
const w = dom.window;
w.eval(hubSrc);
const out = w.AHHub.html({ title: 'Settings <b>', intro: 'Tools', sections: [
  { heading: 'People & access', cards: [{ id: 'team', title: 'Users & accounts', text: 'Staff "accounts"', icon: 'users', badge: 2, badgeLabel: '2 staff waiting' }] },
  { heading: 'Empty', cards: [] },
  { cards: [{ id: 'danger', title: 'Danger zone', icon: 'no-such-icon' }] }] });
const m = w.document.getElementById('m'); m.innerHTML = out;

assert.equal(m.querySelector('h1').textContent, 'Settings <b>', 'titles are escaped');
assert.equal(m.querySelectorAll('.hub-section').length, 2, 'empty sections are left out');
assert.equal(m.querySelector('.hub-heading').textContent, 'People & access');
const links = [...m.querySelectorAll('a.hub-card')];
assert.deepEqual(links.map((a) => a.getAttribute('href')), ['#team', '#danger'], 'each card links to the page address');
assert.equal(m.querySelector('.hub-card-text').textContent, 'Staff "accounts"');
assert.equal(m.querySelector('.hub-badge').getAttribute('aria-label'), '2 staff waiting');
assert.equal(m.querySelectorAll('svg[aria-hidden="true"]').length, 2, 'icons are decorative, unknown names fall back');
assert.equal(m.querySelector('.hub-card-go').getAttribute('aria-hidden'), 'true');

const went = [];
w.AHHub.wire(m, (id) => went.push(id));
const click = (el, opts = {}) => { const e = new w.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...opts }); el.dispatchEvent(e); return e.defaultPrevented; };
assert.equal(click(links[0]), true); assert.deepEqual(went, ['team'], 'a plain click opens the page in place');
assert.equal(click(links[1], { ctrlKey: true }), false); assert.deepEqual(went, ['team'], 'Ctrl-click opens normally (new tab)');

// The dashboard loads the component, uses it, and keeps every page reachable.
assert.match(html, /<script src="\/js\/hub-cards\.js\?v=\d+"><\/script>/);
assert.match(html, /<link rel="stylesheet" href="\/css\/hub-cards\.css\?v=\d+">/);
assert.ok(html.indexOf('/js/hub-cards.js') < html.indexOf('/js/pages/admin-dashboard.js'), 'component loads before the dashboard');
assert.match(admin, /NAV_GROUPS\.forEach\(g=>\{if\(g\.key!=='overview'\)V\[areaId\(g\.key\)\]=\(\)=>hubView\(g\)\}\)/, 'each area has a hub page');
assert.match(admin, /window\.AHHub\.wire\(\$\('#main'\),go\)/);
assert.match(admin, /data-crumb="'\+areaId\(g\.key\)\+'"/, 'the trail links back to the area hub');
assert.match(admin, /const hits=navf\(\)\.filter\(/, 'Find a page still searches every page this person may open');
assert.match(admin, /if\(!isView\(b\.dataset\.v\)\)return toast\(/);

// Phones get one column; dark theme has its own colours; motion can be reduced.
assert.match(css, /grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,260px\),1fr\)\)/);
assert.match(css, /html\[data-ah-app\]\[data-ah-theme="dark"\] :is\(#main,main\) a\.hub-card\{/);
assert.match(css, /prefers-reduced-motion/);
console.log('PASS V20.3 area hubs and cards on the admin dashboard');
