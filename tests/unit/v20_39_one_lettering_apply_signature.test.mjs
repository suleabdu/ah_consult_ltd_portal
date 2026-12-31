// V20.39: one typeface on every page, /apply opens the application window, contact lines and signatures on documents.
import assert from 'node:assert/strict'; import { readdirSync, readFileSync } from 'node:fs'; import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(p, 'utf8');
for (const f of readdirSync('frontend').filter((x) => x.endsWith('.html'))) assert.doesNotMatch(read('frontend/' + f), /fonts\.(googleapis|gstatic)\.com/, f + ' waits for no outside font');
const OK = /Arial|--ah-site-font|--font|--f-|--v18-font|--ph-|--xb-|--fs-|inherit|monospace|Crimson|Lexend|Atkinson|Font Awesome|var\(--(ah-ap|ap|rd)/i;
for (const f of readdirSync('frontend/css').filter((x) => x.endsWith('.css'))) for (const [, v] of read('frontend/css/' + f).matchAll(/font-family:\s*([^;}]+)/g)) assert.match(v, OK, `${f}: ${v}`);
assert.doesNotMatch(readdirSync('frontend/css').map((f) => read('frontend/css/' + f)).join(''), /Roboto|Open Sans|Montserrat/, 'no page names the old typefaces');

const entry = read('frontend/js/apply-entry.js');
function visit(url, token) {
  const w = new JSDOM('', { url: 'https://hub.test' + url }).window, store = w.localStorage; if (token) store.setItem('sb-abc-auth-token', token);
  let to = null; const loc = { search: w.location.search, hash: w.location.hash, replace: (x) => { to = x; } };
  new Function('window', 'location', 'localStorage', 'URLSearchParams', entry)(w, loc, store, w.URLSearchParams); return to;
}
assert.equal(visit('/apply'), '/student-hub?apply=1'); assert.equal(visit('/apply?course=AutoCAD&category=Beginner'), '/student-hub?course=AutoCAD&category=Beginner&apply=1');
assert.equal(visit('/apply?code=ACAD-B'), '/student-hub?course=ACAD-B&apply=1'); assert.equal(visit('/apply', '{"access_token":"x"}'), null, 'a signed-in person stays');
for (const u of ['/apply#signin', '/apply?next=results#signin', '/apply#status', '/apply?mode=in', '/apply?mode=up', '/apply#access_token=x&type=signup', '/apply#error=access_denied', '/apply?signed_out=1']) assert.equal(visit(u), null, u + ' stays on the page');
assert.match(read('frontend/apply.html'), /<head>[\s\S]*apply-entry\.js[\s\S]*<body/, 'it runs before the page is drawn');

const slip = read('frontend/js/exam-slip.js'); assert.match(slip, /\[\[inst\.postal_address\], \[inst\.phone, inst\.email, inst\.website\]\]/, 'phone and email start on their own line');
for (const f of ['exam-slip', 'full-result']) assert.doesNotMatch(read(`frontend/js/${f}.js`), /Headers and footers|ex-slip-tip/, 'no note about the print window'); assert.match(read('frontend/css/slip-paper.css'), /@page\{size:A4;margin:0\}/, 'the paper leaves no room for the browser\'s date or address');
const pdf = read('supabase/functions/student-document/index.ts'); assert.match(pdf, /drawGroup\(address[\s\S]{0,140}drawGroup\(contact/, 'and on the PDFs');
assert.match(pdf, /document_signatures/); assert.match(pdf, /signMark\(signRecord\)/, 'a signature added later makes a new copy');
for (const f of readdirSync('frontend/assets/brand').filter((x) => x.endsWith('.svg'))) assert.doesNotMatch(read('frontend/assets/brand/' + f), /145 145/, f + ' has no ring'); assert.doesNotMatch(read('supabase/functions/_shared/brand.ts'), /ringPoint/, 'nor do the PDFs');
console.log('PASS V20.39 lettering, apply and signatures');
