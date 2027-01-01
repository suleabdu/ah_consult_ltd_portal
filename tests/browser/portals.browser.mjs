#!/usr/bin/env node
/**
 * V20.2 real-browser checks of the signed-in portals (Student Portal, tutor portal and admin dashboard) on synthetic data.
 * Serves ./frontend itself and answers every Supabase request with invented records (tests/browser/portal-fixtures.mjs),
 * so no real project, account or record is touched. Each menu page is opened at phone, tablet and laptop widths in the
 * light and dark themes and checked for:
 *   - no sideways scrolling, a page heading, no script errors;
 *   - accessibility (axe-core, WCAG 2 A/AA): any "critical" or "serious" finding fails the run.
 * Screenshots go to tests/browser/out/portals/ (git-ignored) for a visual review.
 *
 * Setup: npm ci (installs playwright and @axe-core/playwright). Locally the run uses the installed Microsoft Edge or
 * Google Chrome; in CI run `npx playwright install --with-deps chromium` first.
 * Run:   npm run test:portals          Options: PORTALS=student,tutor,admin  VIEWS=results,xportal  WIDTHS=phone  THEMES=dark  SHOTS=0
 */
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { layoutProblems, faintText } from './layout-check.mjs';
import { darkCrawl, darkPieces } from './dark-crawl.mjs';
import { emailDesign, resetMailDesign, certs, resetCerts, staffDetailsRpc, users, studentRpc, branding, brandingReply, resetBranding, grading, resetGrading, tutorTables, tutorRpc, adminTables, adminRpc, hrTables, hrRpc, resetOperations, resetMoney, resetResults, lookAsOfficer, officerTables, resetMarks, resetHall, HELD_RESULT, PART_RESULT, resetPackage, bulkImport, added, v31, resetV31, fiveAssessments, emailSave, whatsapp, details, resetDetails } from './portal-fixtures.mjs';

import { FRONT } from './site.mjs';
const HERE = fileURLToPath(new URL('.', import.meta.url)), OUT = join(HERE, 'out', 'portals');
const MOCK = 'https://mock.supabase.co';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const list = (v, all) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : all);
const WIDTHS = { phone: { width: 375, height: 812, isMobile: true, hasTouch: true }, tablet: { width: 820, height: 1180, hasTouch: true }, laptop: { width: 1366, height: 800 } };
const want = { portals: list(process.env.PORTALS, ['student', 'tutor', 'admin', 'finance', 'officer', 'hr']), widths: list(process.env.WIDTHS, Object.keys(WIDTHS)), themes: list(process.env.THEMES, ['light', 'dark']), shots: process.env.SHOTS !== '0' };
if (want.shots) mkdirSync(OUT, { recursive: true });

// The live site's own content policy, so a page that breaks it fails here first. Only the test address is added.
const POLICY = JSON.parse(readFileSync(join(FRONT, 'vercel.json'), 'utf8')).headers[0].headers.find((h) => h.key === 'Content-Security-Policy').value.replaceAll('https://*.supabase.co', 'https://*.supabase.co ' + MOCK).replace('wss://*.supabase.co', 'wss://*.supabase.co ' + MOCK.replace('https', 'wss')).replace(/;\s*upgrade-insecure-requests/, '');
// ---- static server with clean addresses (/portal -> portal.html), like the live site ----
const server = createServer((req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/') path = '/index.html';
  let file = normalize(join(FRONT, path));
  if (!extname(file) && existsSync(file + '.html')) file += '.html';
  if (!file.startsWith(FRONT) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store', 'content-security-policy': POLICY }).end(readFileSync(file));
}).listen(0);
const base = `http://localhost:${server.address().port}`;

// ---- a signed-in session the Supabase client accepts without a network round trip ----
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function session(u) {
  const now = Math.floor(Date.now() / 1000), exp = now + 86400;
  const user = { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: new Date().toISOString(), app_metadata: { provider: 'email' }, user_metadata: { full_name: u.name }, factors: [], created_at: new Date().toISOString() };
  const token = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: u.id, role: 'authenticated', aud: 'authenticated', email: u.email, aal: 'aal1', amr: [{ method: 'password', timestamp: now }], session_id: 's1', exp, iat: now }) + '.sig';
  return { user, value: JSON.stringify({ access_token: token, token_type: 'bearer', expires_in: 86400, expires_at: exp, refresh_token: 'refresh', user }) };
}

// The same objects, not copies: a check changes an answer while the page is open.
for (const rpc of [adminRpc, hrRpc, tutorRpc]) Object.assign(rpc, staffDetailsRpc);
const PORTALS = {
  student: { path: '/portal', user: users.student, rpc: studentRpc, tables: { courses: studentRpc.portal_data.catalog, intakes: studentRpc.portal_data.open_intakes } },
  tutor: { path: '/tutor', user: users.tutor, rpc: tutorRpc, tables: tutorTables },
  admin: { path: '/admin-dashboard', user: users.admin, rpc: adminRpc, tables: adminTables },
  // The same dashboard signed in as finance staff: checks the cards follow the role.
  finance: { path: '/admin-dashboard', user: users.finance, rpc: adminRpc, tables: adminTables },
  officer: { path: '/admin-dashboard', user: users.officer, rpc: adminRpc, tables: officerTables },
  hr: { path: '/hr-dashboard', user: users.hr, rpc: hrRpc, tables: hrTables }
};
// V20.3: pages only an administrator may open; none may appear for finance staff.
const ADMIN_ONLY = ['team', 'perms', 'signatures', 'site', 'docTemplates', 'integrations', 'payset', 'recruitmentDeletion', 'records', 'danger'];

const pdfAsked = [], PNG = readFileSync(new URL('../../frontend/assets/brand/favicon-64.png', import.meta.url));
function mockSupabase(route, portal, s, seen) {
  const req = route.request(), url = new URL(req.url()), p = url.pathname, accept = req.headers()['accept'] || '';
  if (process.env.TRACE) console.log('    mock', req.method(), p + url.search, accept);
  const reply = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: body === undefined ? '' : JSON.stringify(body) });
  if (req.method() === 'OPTIONS') return reply(undefined, 204);
  if (p.startsWith('/auth/v1/user')) return reply(s.user);
  if (p.startsWith('/auth/v1/factors') || p.startsWith('/auth/v1/logout')) return reply({});
  if (p.startsWith('/auth/v1/token') && url.searchParams.get('grant_type') === 'password') { // the password check before a download
    return (req.postDataJSON() || {}).password === 'right-password' ? reply(JSON.parse(s.value)) : reply({ code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
  }
  if (p.startsWith('/auth/v1/')) return reply({});
  if (p.startsWith('/rest/v1/rpc/')) {
    const name = p.slice('/rest/v1/rpc/'.length); seen.add('rpc:' + name);
    const out = Object.prototype.hasOwnProperty.call(portal.rpc, name) ? (typeof portal.rpc[name] === 'function' ? portal.rpc[name](req.postDataJSON() || {}) : portal.rpc[name]) : null;
    return out && out.__error ? reply({ code: '22023', message: out.__error }, 400) : reply(out);
  }
  if (p.startsWith('/rest/v1/')) {
    const table = p.slice('/rest/v1/'.length); seen.add('table:' + table);
    // Apply simple PostgREST filters (col=eq.value, col=in.(a,b)) so lookups by id return the right row.
    let rows = portal.tables[table] || [];
    for (const [col, raw] of url.searchParams) {
      const m = /^(eq|in)\.(.*)$/.exec(raw); if (!m || ['select', 'order', 'limit', 'offset'].includes(col)) continue;
      const vals = m[1] === 'eq' ? [m[2]] : m[2].replace(/^\(|\)$/g, '').split(',').map((x) => x.replace(/^"|"$/g, ''));
      rows = rows.filter((r) => !(col in r) || vals.includes(String(r[col])));
    }
    if (req.method() !== 'GET') return reply(accept.includes('vnd.pgrst.object') ? { ...rows[0], ...req.postDataJSON() } : rows.slice(0, 1));
    if (accept.includes('vnd.pgrst.object')) return rows.length ? reply(rows[0]) : reply({ code: 'PGRST116', message: 'No rows' }, 406);
    return reply(rows);
  }
  if (p.startsWith('/storage/v1/')) return reply({ signedURL: '/storage/v1/object/sign/x', signedUrl: MOCK + '/storage/v1/object/sign/x' });
  if (p === '/functions/v1/admin-bulk-import') return reply(bulkImport(req.postDataJSON()));
  if (p === '/functions/v1/student-document') { pdfAsked.push(req.postDataJSON().document_id); return new Promise((r) => setTimeout(r, 700)).then(() => route.fulfill({ contentType: 'application/pdf', headers: { 'access-control-allow-origin': '*' }, body: '%PDF-1.4\n%%EOF' })); }
  if (p === '/functions/v1/document-branding') return url.searchParams.has('logo') ? route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG }) : reply(brandingReply(req.method(), req.headers()['content-type'] || '', req.postData()));
  if (p === '/functions/v1/admin-communications' && req.method() === 'POST') return reply(whatsapp(req.postDataJSON()));
  if (p === '/functions/v1/admin-settings' && req.postDataJSON()?.action === 'email_save') return reply(emailSave(req.postDataJSON()));
  if (p === '/functions/v1/admin-settings' && /^email_(preview|test)$/.test(req.postDataJSON()?.action)) return reply(emailDesign(req.postDataJSON()));
  if (p.startsWith('/functions/v1/')) return reply({ ok: true });
  if (p.startsWith('/realtime/')) return route.abort();
  return reply({});
}

const launch = async () => {
  if (process.env.CI) return chromium.launch();
  for (const channel of ['msedge', 'chrome']) { try { return await chromium.launch({ channel }); } catch { /* try the next installed browser */ } }
  return chromium.launch();
};
const browser = await launch();
let failures = 0, checks = 0;
const findings = new Map();
// On GitHub the reason also goes on the run's summary, where it can be read without opening the log.
const tell = (m) => { if (process.env.GITHUB_ACTIONS) console.log('::error::' + String(m).slice(0, 900).replace(/%/g, '%25').replace(/\r?\n/g, '%0A')); };
process.on('uncaughtException', (e) => { console.error(e); tell(e.stack || e); process.exit(1); });
const check = (name, ok, detail = '') => { checks++; if (!ok) { failures++; console.log(`  FAIL  ${name}${detail ? '  -> ' + detail : ''}`); tell(`${name}${detail ? ' -> ' + detail : ''}`); } };

// V20.5: a staff member adds, checks, saves, previews and publishes a question; every dialog is checked for accessibility.
async function questionEditor(page, label, portal) {
  const L = `${label} application questions`, text = () => page.innerText('#aqRoot'), bar = (n) => page.click(`[data-aq-bar=${n}]`), yes = (d) => d.accept();
  const scan = async (what, scope) => { await page.waitForTimeout(120); const bad = (await new AxeBuilder({ page }).include(scope).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations.filter((x) => /critical|serious/.test(x.impact)); check(`${L}: ${what} accessibility`, !bad.length, bad.map((x) => x.id + ' ' + x.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' ' + ((n.any[0] || {}).message || '')).join(' | ')).join('; ')); const side = await page.evaluate((s) => { const d = document.querySelector(s); return d.scrollWidth - d.clientWidth; }, scope); check(`${L}: ${what} fits the screen`, side <= 1, side + 'px'); if (want.shots) await page.screenshot({ path: join(OUT, `questions_${what.replace(/\W+/g, '_')}_${label.replace(/\W+/g, '_')}.png`) }); };
  page.on('dialog', yes); portal.rpc.reset(); await page.waitForSelector('.aqe-bar');
  let t = await text(); check(`${L}: lists protected and added questions`, /Family name/.test(t) && /standard wording: Surname/.test(t) && /How did you hear about us\?/.test(t) && /Hidden from applicants/.test(t) && !(await page.$('[data-aq-bar=publish]')), t.slice(0, 300));
  const small = await page.$$eval('#aqRoot .btn', (b) => b.filter((x) => x.offsetHeight < 44).map((x) => x.textContent)); check(`${L}: buttons are easy to tap`, !small.length, small.join());
  await page.click('[data-aq-add=contact]'); await page.click('.aqe-form .btn:not(.g)'); check(`${L}: an empty question is refused`, /Write the question/.test(await page.textContent('.aqe-err')));
  await page.fill('.aqe-form [name=label]', 'Your BVN'); await page.click('.aqe-form .btn:not(.g)'); check(`${L}: an unsafe question is refused`, /do not ask for/.test(await page.textContent('.aqe-err')));
  await page.fill('.aqe-form [name=label]', 'Which <b>software</b> do you use?'); await page.selectOption('.aqe-form [name=type]', 'many'); await page.fill('.aqe-form [name=options]', 'AutoCAD\nRevit\nRevit\n'); await page.check('.aqe-form [name=who][value=some]'); await page.check('.aqe-form [name=course]'); await scan('question dialog', '.mbox'); await page.click('.aqe-form .btn:not(.g)');
  t = await text(); check(`${L}: the new question is listed as not saved, as plain text`, /Which <b>software<\/b> do you use\?/.test(t) && /Choices: AutoCAD, Revit\b/.test(t) && /Only for/.test(t) && /Not saved/.test(t), t.slice(0, 900));
  await page.click('[data-aq-id=q_laptop] [data-aq-do=down]'); check(`${L}: moving a question keeps the place on the page`, (await page.$$eval('[data-aq-id]', (e) => e.map((x) => x.dataset.aqId).join())).startsWith('q_source,q_') && (await page.$$eval('[data-aq-id]', (e) => e.at(-1).dataset.aqId)) === 'q_laptop');
  await page.click('[data-aq-core=dob]'); await page.fill('.aqe-form [name=label]', 'Birthday'); await page.click('.aqe-form .btn:not(.g)'); check(`${L}: protected wording can be changed`, /standard wording: Date of birth/.test(await text()));
  await bar('save'); await page.waitForFunction(() => /Your draft is saved/.test(document.querySelector('.aqe-bar').innerText)); check(`${L}: the draft is saved, not published`, /Draft, not published/.test(await text()));
  await bar('preview'); await page.selectOption('#aqpC', { index: 1 }); t = await page.innerText('#aqpB'); check(`${L}: the preview shows the applicant's form`, /Family name/.test(t) && /Birthday/.test(t) && /How did you hear/.test(t) && !/laptop/.test(t), t.slice(0, 400)); const paper = await page.evaluate(() => getComputedStyle(document.querySelector('#aqpB input')).backgroundColor); check(`${L}: the preview keeps the applicant window's light fields`, paper === 'rgb(255, 255, 255)', paper); await scan('preview', '.mbox'); await page.keyboard.press('Escape'); check(`${L}: Escape closes it`, !(await page.$('.mdl')));
  await bar('publish'); await page.waitForFunction(() => /No unpublished changes/.test(document.querySelector('.aqe-bar').innerText)); t = await text(); check(`${L}: publishing makes it live and keeps the earlier version`, /Earlier versions \(1\)/.test(t) && !(await page.$('[data-aq-bar=publish]')), t.slice(0, 300));
  await page.click('[data-aq-id=q_source] [data-aq-do=hide]'); await bar('discard'); await page.waitForFunction(() => /No unpublished changes/.test((document.querySelector('.aqe-bar') || {}).innerText || '')); check(`${L}: discarding returns to the live version`, (await page.textContent('[data-aq-id=q_source] [data-aq-do=hide]')) === 'Hide');
  page.off('dialog', yes); portal.rpc.reset(); await page.waitForTimeout(3600);
}

const axeClean = async (page, scope, name) => { await page.waitForTimeout(120); const bad = (await new AxeBuilder({ page }).include(scope).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations.filter((x) => /critical|serious/.test(x.impact)); check(`${name}: accessible`, !bad.length, bad.map((x) => x.id + ' ' + x.nodes[0].target).join('; ')); };
const smallButtons = (page, scope) => page.$$eval(scope + ' .btn', (b) => b.filter((x) => x.offsetParent && x.offsetHeight < 44).map((x) => x.textContent).join());

// V20.6: alerts on System health.
async function systemAlerts(page, label) {
  const L = `${label} alerts`, text = () => page.innerText('#healthAlerts'); resetOperations(); await page.waitForSelector('#healthAlerts .al-item');
  let t = await text(); check(`${L}: urgent first, shown as plain text`, /Urgent[\s\S]*Payment received[\s\S]*Warning[\s\S]*<b>x<\/b>/.test(t) && /Recently fixed \(1\)/.test(t), t.slice(0, 400));
  check(`${L}: buttons are easy to tap`, !(await smallButtons(page, '#healthAlerts')));
  await axeClean(page, '#healthAlerts', L);
  await page.click('[data-al-seen=payment_not_applied]'); await page.waitForFunction(() => /is looking into it/.test(document.querySelector('#healthAlerts').innerText)); check(`${L}: an alert can be taken on once`, !(await page.$('[data-al-seen=payment_not_applied]')) && !!(await page.$('[data-al-seen=messages_waiting]')));
  await page.click('[data-al-go=payments]'); await page.waitForTimeout(300); check(`${L}: opens the page that fixes it`, (await page.evaluate(() => location.hash)) === '#payments'); await page.goBack(); await page.waitForTimeout(400); resetOperations(); await page.waitForTimeout(3600);
}

// V20.35: an intake with five assessments shows a place for each one, on a phone too.
async function fiveMarks(page, label, key) {
  const L = `${label} five assessments`, room = async (n, box = '#main') => { const bad = await page.evaluate(layoutProblems); check(`${L}: ${n} fits the screen`, !bad.length, bad.slice(0, 5).join(' | ')); await readable(page, box, `${L} ${n}`); await axeClean(page, box, `${L} ${n}`); if (want.shots) await page.screenshot({ path: join(OUT, `${L}_${n}.png`.replace(/ /g, '_')), fullPage: !box.startsWith('.') }); };
  fiveAssessments(true); await page.reload();
  if (key === 'admin') {
    await page.waitForFunction(() => /Take-home assignment/.test(document.querySelector('#crList')?.innerText || ''), null, { timeout: 15000 }).catch(() => {}); check(`${L}: the list has each mark`, /Take-home assignment/.test(await page.innerText('#crRoot')) && /Project/.test(await page.innerText('#crRoot'))); await room('list');
    await page.click('#crList [data-cr-marks]'); await page.waitForSelector('.mdl input'); check(`${L}: the marks window has five boxes`, (await page.$$('.mdl input[type=number], .mdl input[inputmode=numeric]')).length === 5, String((await page.$$('.mdl input')).length)); await room('window', '.mdl');
  } else if (key === 'tutor') {
    await page.waitForSelector('.sc'); check(`${L}: the marking row has five boxes, and waits for the project`, (await page.$$('main tr:has(.sc) .sc')).length === 5 && /Project/.test(await page.innerText('main'))); await page.fill('.sc[data-k=project]', '16'); check(`${L}: the total follows`, /77/.test(await page.innerText('main tr:has(.sc)')), await page.innerText('main tr:has(.sc)')); await room('marking');
  } else {
    await page.waitForSelector('[data-frs-open]'); await page.click('[data-frs-open]'); await page.waitForSelector('.slip-host'); const t = await page.innerText('.slip-host'); check(`${L}: the slip lists every assessment and the whole grade`, /assignment/i.test(t) && /project/i.test(t) && /Distinction/i.test(t) && !/Date published|Printed|Status/i.test(t), t.slice(0, 600)); await room('slip', '.slip-host');
    const cut = await page.$$eval('.ex-slip td, .ex-slip th', (c) => c.filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent)); check(`${L}: nothing on the slip is cut off`, !cut.length, cut.join()); await page.keyboard.press('Escape');
  }
  fiveAssessments(false); await page.reload(); await page.waitForTimeout(700);
}

// V20.40: everyone who sees student documents sees who has a certificate; only the coordinator approves and downloads.
async function certificates(page, label) {
  const L = `${label} certificates`, text = () => page.innerText('#certRegister'), me = adminTables.staff[0], was = me.role; resetCerts(); await page.reload(); await page.waitForSelector('#certRows tbody tr');
  check(`${L}: an administrator sees the list but cannot approve or download`, /Ready for approval/.test(await text()) && /needs published results for every course/.test(await text()) && !(await page.$('#certRows button')) && !(await page.$('#certRows b b')) && !(await page.$('#docApprovalType option[value=certificate]')), await text());
  try {
    me.role = 'academic'; await page.evaluate(() => { sessionStorage.clear(); }); await page.reload(); await page.waitForSelector('#certRows [data-cert-ok]', { timeout: 15000 }); const bad = await page.evaluate(layoutProblems); check(`${L}: the list fits the screen`, !bad.length, bad.slice(0, 5).join(' | ')); await readable(page, '#certRegister', L); await axeClean(page, '#certRegister', L); if (/phone/.test(label)) check(`${L}: buttons are easy to tap`, !(await smallButtons(page, '#certRegister')));
    if (want.shots) await page.screenshot({ path: join(OUT, `${L}.png`.replace(/ /g, '_')), fullPage: true });
    let asked = ''; page.once('dialog', (d) => { asked = d.message(); d.dismiss(); }); await page.click('[data-cert-ok=app1]'); await page.waitForTimeout(250); check(`${L}: asks first, and Cancel changes nothing`, /student can download it at once/.test(asked) && !certs.asked.length, asked);
    page.once('dialog', (d) => d.accept()); await page.click('[data-cert-ok=app1]'); await page.waitForFunction(() => document.querySelectorAll('#certRows [data-cert-get]').length === 2); check(`${L}: one certificate is approved`, JSON.stringify(certs.asked) === '[["app1"]]', JSON.stringify(certs.asked));
    pdfAsked.length = 0; const file = page.waitForEvent('download', { timeout: 8000 }).catch(() => null); await page.click('[data-cert-get$=ce03]'); const got = await file; check(`${L}: the coordinator downloads the file`, !!got && /certificate/.test(got.suggestedFilename()) && pdfAsked.join() === '00000000-0000-4000-8000-00000000ce03', JSON.stringify(pdfAsked));
  } finally { me.role = was; resetCerts(); pdfAsked.length = 0; await page.evaluate(() => { sessionStorage.clear(); }); await page.reload(); await page.waitForTimeout(700); }
}

// V20.6: record-keeping rules start off, show a count, and need a confirmation.
async function recordKeeping(page, label) {
  const L = `${label} record keeping`, card = '[data-rk=messages]', text = () => page.innerText(card); resetOperations(); await page.waitForSelector(card);
  check(`${L}: only the rule for people not admitted starts switched on`, (await page.$$eval('.rk .pill', (p) => p.map((x) => x.textContent).join())) === 'On,Off,Off,Off,Off' && /Keep for \(days\)/.test(await page.innerText('[data-rk=not_admitted]'))); check(`${L}: buttons are easy to tap`, !(await smallButtons(page, '#rkRoot'))); await axeClean(page, '#rkRoot', L);
  await page.fill(card + ' input', '24'); await page.click(card + ' [data-rk-count]'); await page.waitForFunction((c) => /0 records are older than 24 months/.test(document.querySelector(c).innerText), card); check(`${L}: counts before saving`, true);
  let asked = ''; page.once('dialog', (d) => { asked = d.message(); d.dismiss(); }); await page.fill(card + ' input', '12'); await page.click(card + ' [data-on]'); await page.waitForTimeout(300); check(`${L}: asks first, and Cancel changes nothing`, /340 records will be cleared tonight. This cannot be undone/.test(asked) && /Off/.test(await text()), asked);
  page.once('dialog', (d) => d.accept()); await page.click(card + ' [data-on]'); await page.waitForSelector(card + ' [data-rk-off]'); check(`${L}: can be switched on`, /On/.test(await text())); await page.click(card + ' [data-rk-off]'); await page.waitForFunction((c) => !document.querySelector(c + ' [data-rk-off]'), card); check(`${L}: and off again`, /Off/.test(await text()));
  resetOperations(); await page.waitForTimeout(3600);
}

// V20.26: an intake is edited, archived or (when nothing uses it) deleted; test money leaves the totals and can be cleared.
async function startDates(page, label) {
  const L = `${label} start dates`, room = async (n) => { const bad = await page.evaluate(layoutProblems); check(`${L}: ${n} has room`, !bad.length, bad.slice(0, 5).join(' | ')); }, sent = [], hear = (r) => { if (/rpc\/admin_\w+_intake$/.test(r.url())) sent.push([r.url().split('/').pop(), r.postDataJSON()]); };
  page.on('request', hear); await page.waitForSelector('[data-ia=delete]:not([hidden])', { state: 'attached' });
  check(`${L}: only an unused intake can be deleted`, (await page.$$eval('[data-ia=delete]:not([hidden])', (b) => b.map((x) => x.closest('[data-i]').dataset.i).join())) === 'i2');
  check(`${L}: archived ones wait under their own heading`, /^Archived \(1\)$/.test((await page.innerText('.in-old summary')).trim())); await page.click('.in-old summary'); await room('the archive'); check(`${L}: buttons are easy to tap`, !/phone/.test(label) || !(await smallButtons(page, '#main'))); await axeClean(page, '#main', L);
  await page.click('[data-i=i1] [data-ia=edit]'); await page.waitForSelector('#ieName'); await room('the edit window'); await axeClean(page, '.mdl', L + ' edit'); await readable(page, '.mdl', L + ' edit', 6);
  if (want.shots) await page.screenshot({ path: join(OUT, `${L}_edit.png`.replace(/ /g, '_')) });
  await page.fill('#ieName', 'January 2027 weekend'); await page.click('#ieGo'); await page.waitForSelector('#ieName', { state: 'detached' }); check(`${L}: the new name is sent`, sent.some(([n, b]) => n === 'admin_update_intake' && b.p_label === 'January 2027 weekend'));
  await page.waitForSelector('[data-ia=delete]:not([hidden])'); await page.click('[data-i=i2] [data-ia=delete]'); await page.waitForSelector('#idGo'); await room('the delete window'); await page.fill('#idWhy', 'Created by mistake'); await page.fill('#idName', 'May 2027'); await page.click('#idGo'); await page.waitForSelector('#idGo', { state: 'detached' });
  check(`${L}: deleting sends the typed name and the reason`, sent.some(([n, b]) => n === 'admin_delete_intake' && b.p_confirm === 'May 2027' && b.p_reason === 'Created by mistake')); page.off('request', hear); await page.waitForTimeout(3600);
}
async function testMoney(page, label) {
  const L = `${label} payments`, box = '#payAll', text = () => page.innerText(box), has = (t) => page.waitForFunction((x) => (document.querySelector('#payAll') || {}).innerText?.includes(x), t), room = async (n) => { const bad = await page.evaluate(layoutProblems); check(`${L}: ${n} has room`, !bad.length, bad.slice(0, 5).join(' | ')); };
  resetMoney(); await page.waitForSelector(box + ' .pr-sum'); check(`${L}: real, test and unconfirmed money are apart`, /220,000/.test(await text()) && /75,000/.test(await text()) && /120,000/.test(await text()));
  await room('the list'); check(`${L}: buttons are easy to tap`, !/phone/.test(label) || !(await smallButtons(page, box))); await axeClean(page, box, L);
  await page.click('[data-pr=pm1]'); check(`${L}: a real payment cannot be cleared`, (await page.isDisabled('[data-pr-do=clear]')) && !(await page.isDisabled('[data-pr-do=test]')));
  await page.click('[data-pr-do=test]'); await page.waitForSelector('#prWhy'); await room('the test window'); await axeClean(page, '.mdl', L + ' mark'); await readable(page, '.mdl', L + ' mark', 6); if (want.shots) await page.screenshot({ path: join(OUT, `${L}_mark.png`.replace(/ /g, '_')) });
  await page.click('#prGo'); check(`${L}: a reason is needed`, /reason of at least 5/.test(await page.innerText('.mdl .err'))); await page.fill('#prWhy', 'Trying the page'); await page.click('#prGo'); await page.waitForSelector('#prWhy', { state: 'detached' }); await has('Test (2)');
  check(`${L}: marked payments leave the real total`, /Real money\s+\S*\s*55,000/i.test(await text()), (await text()).slice(0, 90)); if (want.shots) await page.screenshot({ path: join(OUT, `${L}_marked.png`.replace(/ /g, '_')), fullPage: true });
  await page.click('[data-pr-show=test]'); await page.click('[data-pr-all]'); await page.click('[data-pr-do=clear]'); await page.waitForSelector('#prWord'); await room('the clear window'); await page.fill('#prWhy', 'Clearing our trial payments'); await page.click('#prGo'); check(`${L}: clearing needs the typed word`, /Type CLEAR/.test(await page.innerText('.mdl .err')));
  await page.fill('#prWord', 'clear'); await page.click('#prGo'); await page.waitForSelector('#prWord', { state: 'detached' }); await has('Test (0)'); check(`${L}: cleared payments are gone`, /Test payments\s+\S*\s*0\s/i.test(await text())); resetMoney(); await page.click('[data-pr-show=all]'); await page.waitForTimeout(3600);
}

// V20.8: download the template, upload it, check, save as draft, publish, reopen.
// V20.22: an administrator types marks and sets work; the coordinator or exam officer approves, sends back, publishes and reopens.
async function approval(page, L, text) {
  const has = (t) => page.waitForFunction((x) => document.querySelector('#crRoot').innerText.includes(x), t), again = () => page.evaluate(() => document.querySelector('#crCourse').dispatchEvent(new Event('change'))), shot = async (n) => { if (want.shots) await page.screenshot({ path: join(OUT, `${L}_${n}.png`.replace(/ /g, '_')) }); };
  check(`${L}: an administrator is not offered approving or publishing`, !(await page.$('#crApprove,#crPublish,[data-cr-ok],[data-cr-pub],[data-cr-back]')) && /Only the Academic Coordinator or an Exam Officer can approve and publish/.test(await page.innerText('#crActions')));
  await page.click('#crList tbody tr:has-text("Musa Ali") [data-cr-marks]'); await page.waitForSelector('[data-as="ca"]'); await page.waitForTimeout(250);
  const room = await page.evaluate(() => { const m = document.querySelector('.cr-box'); return m.scrollWidth <= m.clientWidth + 1; }); check(`${L}: the marks form fits and is easy to tap`, room && !(await smallButtons(page, '.cr-box'))); await axeClean(page, '.cr-box', L + ' marks'); await shot('marks');
  await page.fill('[data-as="ca"]', '31'); await page.click('#asSave'); check(`${L}: a mark over the limit is refused with a reason`, /CA must be a whole number from 0 to 30/.test(await page.innerText('.cr-box .cr-err')));
  await page.fill('[data-as="attendance"]', '33'); await page.fill('[data-as="ca"]', '25'); check(`${L}: the total follows the marks`, /Total 82 · Distinction/.test(await page.innerText('.as-total')), await page.innerText('.as-total')); await page.fill('#asNote', 'Script <b>checked</b>'); await page.click('#asSave'); await has('To approve (3)'); check(`${L}: typed marks and the note are saved as plain text`, /Script <b>checked<\/b>/.test(await text()));
  await page.click('#crList tbody tr:has-text("Student Ada") [data-cr-marks]'); await page.waitForSelector('.as-hint button'); await page.click('.as-hint button'); check(`${L}: the register percentage can be used as the Attendance mark`, (await page.inputValue('[data-as="attendance"]')) === '33', await page.inputValue('[data-as="attendance"]')); await page.click('#asNo');
  await page.click('[data-as-work]'); await page.waitForSelector('#awL option', { state: 'attached' }); await axeClean(page, '.cr-box', L + ' assignment'); await shot('assignment'); await page.click('#awSave'); check(`${L}: an assignment needs a title`, /title/.test(await page.innerText('.cr-box .cr-err')));
  await page.fill('#awT', 'Floor plan'); await page.fill('#awX', 'Draw a two-bedroom floor plan.'); const [sent] = await Promise.all([page.waitForRequest((r) => r.method() === 'POST' && /\/rest\/v1\/assignments/.test(r.url())), page.click('#awSave')]), work = [sent.postDataJSON()].flat()[0]; check(`${L}: an assignment is set for a tutor of the course`, work.title === 'Floor plan' && !!work.lecturer_id && !!work.course_code && work.submission_type === 'Online', JSON.stringify(work)); await page.waitForSelector('#awT', { state: 'detached' });
  lookAsOfficer(true); await again(); await page.waitForSelector('#crApprove'); check(`${L}: approval buttons have room`, !(await smallButtons(page, '#crRoot')) && !(await page.evaluate(layoutProblems)).length, (await page.evaluate(layoutProblems)).slice(0, 4).join(' | ')); await axeClean(page, '#main', L + ' approval'); await shot('approval');
  await page.click('[data-cr-back=res2]'); await page.click('#crDo'); check(`${L}: sending back needs a reason`, /at least 10/.test(await page.innerText('.mdl .cr-err'))); await axeClean(page, '.mbox', L + ' send back'); await page.fill('#crWhy', 'CA does not match the script'); await page.click('#crDo'); await has('Sent back (1)'); check(`${L}: a result sent back says what to correct`, /Correct this:\s*CA does not match the script/.test(await text()));
  let asked = ''; page.once('dialog', (d) => { asked = d.message(); d.dismiss(); }); await page.click('#crApprove'); await page.waitForTimeout(200); check(`${L}: approving asks first, and Cancel changes nothing`, /Approve 2 results\?/.test(asked) && /To approve \(2\)/.test(await text()), asked);
  page.once('dialog', (d) => d.accept()); await page.click('#crApprove'); await has('Approved (2)'); check(`${L}: approved results are not published yet`, /Published \(1\)/.test(await text()) && /Approved by Eno Officer/.test(await text()));
  page.once('dialog', (d) => { asked = d.message(); d.accept(); }); await page.click('#crPublish'); await has('Published (3)'); check(`${L}: publishing asks first`, /Publish 2 results\?/.test(asked) && /sees the marks at once/.test(asked), asked);
  await page.click('#crList tbody tr:has-text("Musa Ali") [data-cr-open]'); await page.fill('#crWhy', 'Marks were added up wrongly'); await page.click('#crDo'); await has('Published (2)'); check(`${L}: a reopened result needs approval again`, /To approve \(1\)/.test(await text())); lookAsOfficer(false);
}
async function courseResults(page, label) {
  const L = `${label} course results`, text = () => page.innerText('#crRoot'); resetResults(); lookAsOfficer(false); await page.evaluate(() => { const s = document.querySelector('#crCourse'); s.dispatchEvent(new Event('change')); }); await page.waitForSelector('#crList tbody tr'); await page.waitForTimeout(250);
  check(`${L}: shows who has marks, as plain text`, /All \(4\)[\s\S]*No marks \(1\)[\s\S]*Incomplete \(1\)[\s\S]*To approve \(1\)[\s\S]*Published \(1\)/.test(await text()) && /Eze <b>Ngozi<\/b>/.test(await text()) && /Exam Portal/.test(await text()) && /Needs Attendance, CA/.test(await text())); check(`${L}: buttons are easy to tap`, !(await smallButtons(page, '#main'))); check(`${L}: no label sits on its mark`, (await page.$$eval('#crList tbody td:nth-child(3)', (c) => c.every((x) => getComputedStyle(x, '::before').float === 'none')))); await axeClean(page, '#main', L);
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('#crTemplate')]), path = await file.path(), name = file.suggestedFilename();
  const rows = await page.evaluate(async (b) => (await window.readXlsxFile(new File([Uint8Array.from(b)], 't.xlsx'))).map((r) => r.join('|')), [...readFileSync(path)]);
  check(`${L}: the template lists only students who still need marks`, /^Results-.*\.xlsx$/.test(name) && rows.length === 4 && rows[0] === 'Student ID|Student Name|Course Code|Attendance (40)|CA (30)|Exams (30)' && /^AHS-2027-001\|Student Ada\|CAD-B/.test(rows[1]) && /30\|20\|20$/.test(rows[2]) && /\|\|\|24$/.test(rows[3]), JSON.stringify(rows));
  await page.setInputFiles('#crFile', { name: 'wrong.csv', mimeType: 'text/csv', buffer: Buffer.from('Name,Mark\nAda,5') }); await page.waitForSelector('.toast.e'); check(`${L}: another spreadsheet is refused with a reason`, /not the results template/.test(await page.innerText('.toast.e')));
  await page.setInputFiles('#crFile', { name: 'marks.csv', mimeType: 'text/csv', buffer: Buffer.from('Student ID,Student Name,Course Code,Attendance,CA,Exams\nAHS-2027-001,Ada,CAD-B,34.5,25,28\nAHS-2027-002,Ngozi,CAD-B,30,20,25\nAHS-2027-004,Musa Ali,CAD-B,33,,\nNOPE,X,CAD-B,1,1,1\nAHS-2027-009,Later,CAD-B,,,') });
  await page.waitForSelector('.cr-box'); let t = await page.innerText('.cr-box'); check(`${L}: every row is checked before saving`, /1 new[\s\S]*2 changed[\s\S]*1 to fix/.test(t) && /33 \+ - \+ 24 still needs CA/.test(t) && /1 row without marks/.test(t) && /was 30 \+ 20 \+ 20/.test(t) && /No student has this Student ID/.test(t) && /tidied on 1 row/.test(t) && /Attendance 34\.5 → 35/.test(t) && !(await page.evaluate(() => document.querySelector('.cr-box').scrollWidth > document.querySelector('.cr-box').clientWidth + 1)), t.slice(0, 500)); check(`${L}: preview buttons are easy to tap`, !(await smallButtons(page, '.cr-box'))); await axeClean(page, '.cr-box', L + ' preview');
  await page.click('#crClose');
  await page.setInputFiles('#crFile', { name: 'names.csv', mimeType: 'text/csv', buffer: Buffer.from('Student ID,Student Name,Course Code,Attendance,CA,Exams\nAHS-2027-001,Ada,CAD-B,35,25,28\nAHS-2027-002,Wrong X,CAD-B,30,20,25') }); await page.waitForSelector('.cr-box [data-cr-ok]');
  const say = () => page.innerText('#crSave'), before = await say(); await axeClean(page, '.cr-box', L + ' confirm'); if (want.shots) await page.screenshot({ path: join(OUT, L.replace(/\W+/g, '_') + '_confirm.png') }); await page.click('.cr-tick'); check(`${L}: a name that does not match is saved only after a tick`, /Save 1 result$/.test(before) && /Save 2 results$/.test(await say()) && /belongs to Eze/.test(await page.innerText('.cr-box')), before + ' / ' + (await say()));
  await page.click('#crSave'); await page.waitForFunction(() => /To approve \(2\)/.test(document.querySelector('#crRoot').innerText)); check(`${L}: good rows are saved and wait for approval`, /88/.test(await text())); await approval(page, L, text);
  resetResults(); await page.waitForTimeout(3600);
}

// V20.20: the administrator changes the score limits and grades in Settings.
async function gradingRules(page, label) {
  const L = `${label} grading rules`, li = (n, k) => `#grBands li:nth-child(${n}) [data-k=${k}]`; resetGrading(); await page.reload(); await page.waitForSelector('#grForm:not([hidden])');
  const max = (n) => `#grParts li:nth-child(${n}) [data-k=max]`; await page.fill(max(1), '20'); await page.click('#grSave'); check(`${L}: limits must add up to 100`, /add up to 80/.test(await page.innerText('#grErr')) && !grading.log.length); await page.click('#grMore'); await page.fill('#grParts li:nth-child(3) [data-k=label]', 'Project'); await page.fill(max(3), '20'); check(`${L}: an assessment can be added`, /Project 20 \+ Exams 30 = 100/.test(await page.innerText('#grKey')), await page.innerText('#grKey'));
  await page.click('#grAdd'); await page.fill(li(4, 'name'), 'Referred for another attempt'); await page.fill(li(4, 'min'), '40'); await page.uncheck(li(4, 'pass')); check(`${L}: shows how results will read`, /Pass 50 to 59 · Referred for another attempt 40 to 49 · Fail below 40/.test(await page.innerText('#grKey')), await page.innerText('#grKey'));
  await page.locator('#gradingPanel').scrollIntoViewIfNeeded(); await axeClean(page, '#gradingPanel', L); await readable(page, '#gradingPanel', L); { const bad = await page.evaluate(layoutProblems); check(`${L}: fits the screen`, !bad.length, bad.slice(0, 5).join(' | ')); } check(`${L}: buttons are easy to tap`, !(await smallButtons(page, '#gradingPanel')));
  if (want.shots) await page.locator('#gradingPanel').screenshot({ path: join(OUT, L.replace(/ /g, '_') + '.png') });
  let asked = ''; page.once('dialog', (d) => { asked = d.message(); d.accept(); }); await page.click('#grSave'); await page.waitForFunction(() => /Grading rules saved/.test(document.body.innerText)); check(`${L}: says what changes before saving`, /2 unpublished results already have marks/.test(asked) && /5 published results stay as published/.test(asked) && grading.log.join() === 'false,true', asked);
  resetGrading(); await page.waitForTimeout(3600);
}
// V20.34: one Documents page. Saving is one step, old and new documents follow, and deleting is one click with Undo.
async function documentsPage(page, label) {
  const L = `${label} documents page`, f = (n) => `#lhForm [name=${n}]`, said = () => page.innerText('#docSaid'), log = () => branding.log.splice(0).join(), word = () => page.$eval('#lhPreview .hub-word', (e) => e.innerHTML);
  const room = async (n) => { const bad = await page.evaluate(layoutProblems); check(`${L}: ${n} fits the screen`, !bad.length, bad.slice(0, 5).join(' | ')); const s = await smallButtons(page, '#docRoot'); check(`${L}: ${n} is easy to tap`, !s, s); await axeClean(page, '#main', `${L} ${n}`); await readable(page, '#main', `${L} ${n}`); if (want.shots) await page.screenshot({ path: join(OUT, `${L}_${n}.png`.replace(/ /g, '_')), fullPage: true }); };
  resetBranding(); await page.reload(); await page.waitForSelector('#lhForm:not([hidden])'); await room('design');
  check(`${L}: shows what is in use`, (await word()) === '<span>AH Student</span> <em>Hub</em>' && (await page.inputValue(f('phone2'))) === '+234 806 000 0000' && /Office 1/.test(await page.innerText('#lhPreview')) && (await page.$$('#ddCards [aria-checked=true]')).length === 1);
  { const name = '#pgForm [name=programme_name]', bars = () => page.$$eval('[data-programme]', (e) => e.map((x) => x.textContent)); check(`${L}: the programme name and the session now`, (await page.inputValue(name)) === 'AH CAD Training Programs' && /2026\/2027 Session/.test(await page.innerText('#pgSession')));
    await page.fill(name, 'A<'); await page.click('#pgForm button'); check(`${L}: a wrong programme name is not sent`, /3 to 60/.test(await page.innerText('#pgErr')) && !log());
    await page.fill(name, 'AH Design Training'); await page.click('#pgForm button'); await page.waitForFunction(() => /AH Design Training/.test(document.querySelector('#docSaid').innerText)); check(`${L}: the programme name is saved`, log() === 'programme AH Design Training' && (await bars()).every((x) => x === 'AH Design Training'));
    await page.click('#docSaid button'); await page.waitForFunction(() => /is back/.test(document.querySelector('#docSaid').innerText)); check(`${L}: Undo brings the programme name back`, log() === 'programme AH CAD Training Programs' && (await page.inputValue(name)) === 'AH CAD Training Programs'); }
  await page.fill(f('letterhead_name'), 'AH Student <i>Hub'); await page.fill(f('postal_address'), ''); check(`${L}: the preview follows, as plain text`, (await word()) === '<span>AH Student</span> <em>&lt;i&gt;Hub</em>', await word()); await page.click('#lhSave'); check(`${L}: an address is needed, and nothing is sent`, /Enter the address/.test(await page.innerText('#lhErr')) && !log());
  await page.setInputFiles('#lhLogo', { name: 'x.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a') }); check(`${L}: only PNG or JPEG logos`, /PNG or JPEG/.test(await page.innerText('#lhErr')));
  await page.fill(f('letterhead_name'), 'AH Student Hub'); await page.fill(f('postal_address'), '2 New Road, Bauchi'); await page.click('[data-design=modern_band]'); await page.click('[data-accent=emerald]'); await page.setInputFiles('#lhLogo', { name: 'l.png', mimeType: 'image/png', buffer: PNG }); await page.waitForFunction(() => /^blob:/.test(document.querySelector('#lhPreview img').src));
  check(`${L}: the preview takes the design, colour and logo before saving`, !!(await page.$('#lhPreview .dd-modern_band')) && !log());
  await page.click('#lhSave'); await page.waitForFunction(() => /Every document, old and new/.test(document.querySelector('#docSaid').innerText)); check(`${L}: one step saves it and puts it in use`, log() === 'save,logo' && (await page.inputValue(f('postal_address'))) === '2 New Road, Bauchi' && (await page.$$('#ddSaved li')).length === 3 && !(await page.$('#ddSaved b b')));
  await page.click('#docSaid button'); await page.waitForFunction(() => /in use again/.test(document.querySelector('#docSaid').innerText)); check(`${L}: Undo brings the design before it back`, log() === 'publish' && (await page.inputValue(f('postal_address'))) === 'Office 1, Sample Plaza, Bauchi');
  await page.click('[data-design=classic_frame]'); await page.click('[data-accent=navy]'); await page.click('#ddDefault'); check(`${L}: one button goes back to the AH default, before saving`, !!(await page.$('#lhPreview .dd-ah_consult_diagonal')) && (await page.getAttribute('[data-accent=brand_orange]', 'aria-checked')) === 'true' && (await page.inputValue(f('postal_address'))) === 'Office 1, Sample Plaza, Bauchi' && (await page.isDisabled('#ddDefault')) && !log()); await page.click('#lhUndo');
  { // V20.40: which contact details are shown, on which side, and the logo above the name when centred.
    const above = () => page.$eval('#lhPreview .dd-head', (h) => { const i = h.querySelector('img').getBoundingClientRect(), t = h.querySelector('.hub-word').getBoundingClientRect(), p = h.getBoundingClientRect(); return i.bottom <= t.top + 1 && Math.abs((i.left + i.right) / 2 - (p.left + p.right) / 2) < 3; });
    const head = () => page.innerText('#lhPreview .dd-head'); await page.check('[name=header_alignment][value=center]'); check(`${L}: a centred letterhead has the logo on top`, await above()); await page.uncheck('[name=show_phone]'); await page.selectOption(f('contact_align'), 'right'); await page.selectOption(f('contact_layout'), 'separate');
    check(`${L}: the contact details follow the choices at once`, !/0803|803 000/.test(await head()) && /office@example/.test(await head()) && (await page.$eval('#lhPreview .dd-ct', (e) => getComputedStyle(e).textAlign)) === 'right' && !log()); const bad = await page.evaluate(layoutProblems); check(`${L}: the choices fit the screen`, !bad.length, bad.slice(0, 4).join(' | ')); await readable(page, '#lhContacts', `${L} contact choices`);
    if (want.shots) await page.screenshot({ path: join(OUT, `${L}_contacts.png`.replace(/ /g, '_')), fullPage: true });
    await page.click('#lhSave'); await page.waitForFunction(() => /Every document, old and new/.test(document.querySelector('#docSaid').innerText)); check(`${L}: and are kept after saving`, log() === 'save' && !(await page.isChecked('[name=show_phone]')) && (await page.inputValue(f('contact_align'))) === 'right' && (await page.isChecked('[name=header_alignment][value=center]')));
    await page.click('#docSaid button'); await page.waitForFunction(() => /in use again/.test(document.querySelector('#docSaid').innerText)); check(`${L}: Undo shows everything again`, log() === 'publish' && (await page.isChecked('[name=show_phone]')) && (await page.isChecked('[name=header_alignment][value=left]'))); }
  { // V20.42: how large and how faint the logo behind the text is.
    const mark = () => page.$eval('#lhPreview .dd-wm', (e) => { const p = e.closest('.dd-page').getBoundingClientRect(); return [Math.round(e.getBoundingClientRect().width / p.width * 100), Number(getComputedStyle(e).opacity)]; }), slide = (n, v) => page.$eval(f(n), (e, x) => { e.value = x; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
    const was = await mark(); await slide('watermark_size', '80'); await slide('watermark_opacity', '12'); const now = await mark(); check(`${L}: the faint logo takes its size and strength at once`, was[1] === 0.05 && now[0] > was[0] * 2 && now[1] === 0.12 && /80%/.test(await page.innerText('#lhMark')) && !log(), `${was} ${now}`);
    const bad = await page.evaluate(layoutProblems); check(`${L}: the faint logo choices fit the screen`, !bad.length, bad.slice(0, 4).join(' | ')); await readable(page, '#lhMark', `${L} faint logo`); if (want.shots) await page.screenshot({ path: join(OUT, `${L}_watermark.png`.replace(/ /g, '_')), fullPage: true });
    await page.click('#lhSave'); await page.waitForFunction(() => /Every document, old and new/.test(document.querySelector('#docSaid').innerText)); check(`${L}: and they are kept after saving`, log() === 'save' && (await page.inputValue(f('watermark_size'))) === '80' && (await page.inputValue(f('watermark_opacity'))) === '12');
    await page.click('#ddDefault'); check(`${L}: the AH default has the standard faint logo`, (await page.inputValue(f('watermark_size'))) === '30' && (await page.inputValue(f('watermark_opacity'))) === '5'); await page.click('#lhUndo'); await page.selectOption(f('show_watermark'), 'false'); check(`${L}: without the faint logo there is nothing to size`, (await page.isDisabled(f('watermark_size'))) && !(await page.$('#lhPreview .dd-wm'))); await page.click('#lhUndo');
    await page.click('#ddSaved [data-use] >> nth=0'); await page.waitForFunction(() => /Every document now uses “/.test(document.querySelector('#docSaid').innerText)); log(); }
  { // V20.44: the logo as the watermark, or a picture of its own.
    const src = (q) => page.$eval('#lhPreview ' + q, (e) => e.getAttribute('src')), saved = () => page.waitForFunction(() => /Every document, old and new/.test(document.querySelector('#docSaid').innerText)), top = await src('.dd-head img');
    check(`${L}: the watermark is the logo to begin with`, (await page.isChecked('[name=watermark_from][value=logo]')) && !(await page.isVisible('#lhOwn')) && (await src('.dd-wm')) === top);
    await page.check('[name=watermark_from][value=own]'); await page.click('#lhSave'); check(`${L}: a watermark of its own needs a picture, and nothing is sent`, /Upload the watermark picture/.test(await page.innerText('#lhErr')) && !log());
    await page.setInputFiles('#lhMarkFile', { name: 'w.png', mimeType: 'image/png', buffer: PNG }); await page.waitForFunction(() => /^blob:/.test(document.querySelector('#lhPreview .dd-wm').src)); check(`${L}: the preview shows it, and the logo stays`, (await src('.dd-head img')) === top && !log());
    const bad = await page.evaluate(layoutProblems); check(`${L}: the watermark picture fits the screen`, !bad.length, bad.slice(0, 4).join(' | ')); await readable(page, '#lhMark', `${L} own watermark`); const s = await smallButtons(page, '#lhMark'); check(`${L}: the watermark choices are easy to tap`, !s, s); if (want.shots) await page.locator('#lhMark').screenshot({ path: join(OUT, `${L}_own_watermark.png`.replace(/ /g, '_')) });
    await page.click('#lhSave'); await saved(); check(`${L}: it is saved and kept`, log() === 'save,watermark' && (await page.isChecked('[name=watermark_from][value=own]')) && /Change the picture/.test(await page.innerText('#lhOwn')));
    await page.click('#docSaid button'); await page.waitForFunction(() => /in use again/.test(document.querySelector('#docSaid').innerText)); check(`${L}: Undo uses the logo again`, log() === 'publish' && (await page.isChecked('[name=watermark_from][value=logo]')) && (await src('.dd-wm')) === top); }
  { // V20.43: the company number in its own place, clear of the logo, the name and the corner marks.
    const spot = () => page.$eval('#lhPreview .dd-head', (h) => { const p = h.getBoundingClientRect(), t = document.createRange(); t.selectNodeContents(h.querySelector('.dd-reg strong')); const r = t.getBoundingClientRect(); return [(r.left - p.left) / p.width, (r.right - p.left) / p.width, r.bottom <= h.querySelector('img').getBoundingClientRect().top + 2]; });
    const at = {}; for (const x of ['top_left', 'top_center', 'top_right']) { await page.selectOption(f('registration_align'), x); at[x] = await spot(); }
    check(`${L}: the company number stands left, centre or right at the top`, at.top_left[0] < 0.03 && Math.abs(at.top_center[0] + at.top_center[1] - 1) < 0.05 && at.top_right[1] > 0.7 && Object.values(at).every((x) => x[2]) && !log(), JSON.stringify(at));
    await page.click('#lhSave'); await page.waitForFunction(() => /Every document, old and new/.test(document.querySelector('#docSaid').innerText)); check(`${L}: and stays there after one request to save`, log() === 'save' && (await page.inputValue(f('registration_align'))) === 'top_right'); if (want.shots) await page.screenshot({ path: join(OUT, `${L}_number.png`.replace(/ /g, '_')), fullPage: true });
    await page.click('#docSaid button'); await page.waitForFunction(() => /in use again/.test(document.querySelector('#docSaid').innerText)); check(`${L}: Undo puts it back under the name`, log() === 'publish' && (await page.inputValue(f('registration_align'))) === 'auto'); }
  { const size = () => page.$eval('#lhPreview .dd-ct', (e) => parseFloat(getComputedStyle(e).fontSize)), small = await size(); await page.selectOption(f('contact_size'), '10'); const big = await size(); check(`${L}: the size of the contact details is chosen and shown at once`, big > small * 1.3 && !log(), `${small} ${big}`); await page.click('#lhUndo'); }
  const n = (await page.$$('#ddSaved li')).length; await page.click('#ddSaved li:last-child [data-gone]'); await page.waitForFunction((x) => document.querySelectorAll('#ddSaved li').length === x - 1, n); check(`${L}: a design is deleted with one click`, log() === 'delete' && /Design deleted/.test(await said()));
  await room('after deleting'); await page.click('#docSaid button'); await page.waitForFunction((x) => document.querySelectorAll('#ddSaved li').length === x, n); check(`${L}: and put back with Undo`, log() === 'restore' && /is back/.test(await said()));
  await page.fill(f('email'), 'new@example.test'); page.once('dialog', (d) => d.dismiss()); await page.click('[data-doc-tab=admission_letter]'); check(`${L}: unsaved changes are not lost by accident`, (await page.inputValue(f('email'))) === 'new@example.test'); page.once('dialog', (d) => d.accept()); await page.click('[data-doc-tab=payment_receipt]'); await page.waitForSelector('#dwForm:not([hidden])'); check(`${L}: receipts can be made up by hand if one is stuck`, !!(await page.$('#dwQueue')));
  await page.click('[data-doc-tab=admission_letter]'); await page.waitForSelector('#dwForm:not([hidden])'); await room('wording'); check(`${L}: earlier wording is shown as plain text`, /Old words for \[Student name\] <i>/.test(await page.innerText('#dwOld')));
  await page.fill('#dwForm [name=body_text]', 'Dear '); await page.click('[data-mark=student_name]'); check(`${L}: a detail is added where the cursor is`, (await page.inputValue('#dwForm [name=body_text]')) === 'Dear {{student_name}}'); await page.click('#dwSample'); await page.waitForSelector('.mdl iframe'); await page.click('#dwClose');
  await page.click('#dwSave'); await page.waitForFunction(() => /Every admission letter, old and new/.test(document.querySelector('#docSaid').innerText)); check(`${L}: the wording is in use at once`, log() === 'words admission_letter'); await page.click('#dwOld [data-gone] >> nth=0'); await page.waitForFunction(() => /Earlier wording deleted/.test(document.querySelector('#docSaid').innerText)); await page.click('#docSaid button'); await page.waitForFunction(() => /is back/.test(document.querySelector('#docSaid').innerText)); check(`${L}: earlier wording is deleted and put back`, log() === 'words gone,words back');
  await page.focus('[data-doc-tab=admission_letter]'); await page.keyboard.press('End'); check(`${L}: the arrow keys move between documents`, (await page.getAttribute('[data-doc-tab=certificate]', 'aria-selected')) === 'true'); await signing(page, label, 'certificate');
  await page.evaluate(() => { location.hash = '#letterhead'; }); await page.waitForSelector('#lhForm'); check(`${L}: the old address opens the same page`, (await page.innerText('#main h1')) === 'Documents'); resetBranding(); await page.evaluate(() => history.replaceState({}, '', '#docTemplates')); await page.waitForTimeout(3600);
}
// V20.34: admitted people are under Students, the rest under Applicants, and archived records are a filter in both.
async function studentLists(page, label, v) {
  const L = `${label} ${v} list`, names = () => page.$$eval('#main tr.cl', (r) => r.map((x) => x.dataset.id));
  if (v === 'students') {
    await page.waitForFunction(() => /1 of 3 passed|Single courses/.test(document.querySelector('.sc-students').innerText) && /Owes/.test(document.querySelector('.sc-students').innerText)); const t = await page.innerText('.sc-students'); check(`${L}: shows the fee owed`, /Owes ₦100,000/.test(t), t.slice(0, 300)); check(`${L}: holds admitted people only`, (await names()).includes('app1') && !/Awaiting payment|Under review/.test(t));
    await page.click('tr.cl[data-id=app1]'); await page.waitForSelector('#openRecord'); check(`${L}: a student opens with their record one click away`, true); const bad = await page.evaluate(layoutProblems); check(`${L}: the window fits the screen`, !bad.length, bad.slice(0, 4).join(' | ')); await page.click('.mdl #cl');
  } else {
    check(`${L}: holds nobody who is admitted`, !(await names()).includes('app1') && !(await page.$('#fs option:text-is("Admitted")')));
    await page.waitForFunction(() => /deleted after 6 days/.test(document.querySelector('#clearNote').innerText)); const b = page.locator('[data-perm-del]').first(); check(`${L}: Delete stays in sight on a laptop`, !/laptop/.test(label) || (await page.$$eval('[data-perm-del]', (l) => l.every((x) => { const r = x.getBoundingClientRect(), t = x.closest('table').parentElement.getBoundingClientRect(); return r.right <= t.right + 1; })))); check(`${L}: says when a record goes, or why it stays`, !(await b.count()) || /Deleted in 4 days|says they paid/.test(await page.innerText('.sc-apps')) || /phone/.test(label));
    if (await b.isVisible().catch(() => false)) await b.click(); else { await page.click('tr.cl'); await page.click('.mdl #dx'); } await page.waitForSelector('#dgo'); check(`${L}: Delete needs one confirmation and no typing`, !(await page.$('#dc')) && (await page.isEnabled('#dgo')) && /cannot be undone/.test(await page.innerText('.mdl'))); { const bad = await page.evaluate(layoutProblems); check(`${L}: the delete window fits the screen`, !bad.length, bad.slice(0, 4).join(' | ')); } await axeClean(page, '.mdl', L + ' delete'); await page.click('#dno');
  }
  if (!(await page.isVisible('#fs'))) await page.click('#fToggle'); await page.selectOption('#fs', 'Archived'); await page.waitForTimeout(150); check(`${L}: archived records are a filter`, /Restore brings a record back/.test(await page.innerText('#main')) && !(await page.$('#runBulk'))); if (!(await page.isVisible('#fs'))) await page.click('#fToggle'); await page.selectOption('#fs', ''); await page.waitForTimeout(150); await page.click('#fToggle').catch(() => {});
}

// V20.9: repeated students are refused, and a possible duplicate needs its own tick.
// V20.27: add one student with the payment stated, and settle a fee that is owed.
// V20.30: Settings cards sit in full rows, everyday work first, and permanent deletion looks different.
async function settingsCards(page, label) {
  const L = `${label} settings`, g = await page.evaluate(() => [...document.querySelectorAll('#main .hub-grid')].map((u) => { const r = u.getBoundingClientRect(), rows = {}; [...u.children].forEach((c) => { const b = c.getBoundingClientRect(); (rows[Math.round(b.top)] = rows[Math.round(b.top)] || []).push(b); }); const last = Object.values(rows).at(-1); return { n: u.children.length, gap: Math.round(r.right - Math.max(...last.map((b) => b.right))) }; }));
  check(`${L}: five groups, and none leaves an empty place`, g.map((x) => x.n).join() === '3,2,2,4,3' && (/tablet/.test(label) || g.every((x) => x.gap <= 1)), JSON.stringify(g)); const d = await page.$$eval('.hub-card.is-danger', (e) => e.map((x) => x.innerText)); check(`${L}: permanent deletion stands apart`, d.length === 1 && /delet/i.test(d[0]), d.join());
  await axeClean(page, '#main', L); await readable(page, '#main', L, 6); if (want.shots) await page.screenshot({ path: join(OUT, `${L}.png`.replace(/ /g, '_')), fullPage: true });
}
// V20.31: the certificate, the two rules, and the signature window from the account menu.
async function signing(page, label, v) {
  const L = `${label} ${v}`, room = async (n, where) => { const bad = await page.evaluate(layoutProblems); check(`${L}: ${n} fits the screen`, !bad.length, bad.slice(0, 5).join(' | ')); { const s = await smallButtons(page, where); check(`${L}: ${n} is easy to tap`, !s, s); } await axeClean(page, where, `${L} ${n}`); await readable(page, where, `${L} ${n}`); if (want.shots) await page.screenshot({ path: join(OUT, `${L}_${n}.png`.replace(/ /g, '_')), fullPage: !/window/.test(n) }); };
  resetV31();
  if (v === 'certificate') {
    await page.waitForSelector('#certForm:not([hidden])'); await room('page', '#main');
    await page.fill('[name=heading]', ''); await page.click('#certSave'); check(`${L}: every line is needed`, /Heading/.test(await page.innerText('#certErr')) && !v31.log.length);
    await page.fill('[name=heading]', 'Certificate of Merit'); await page.check('[name=show_partner]'); await page.click('#certSave'); check(`${L}: a logo is needed to print one`, /Partner logo/.test(await page.innerText('#certErr')) && !v31.log.length); await page.uncheck('[name=show_partner]');
    await page.click('#certSave'); await page.waitForFunction(() => /Every certificate, old and new/.test(document.body.innerText)); check(`${L}: is saved`, JSON.stringify(v31.log) === '[["certificate","Certificate of Merit",true]]', JSON.stringify(v31.log)); return;
  }
  await page.waitForSelector('.sign-list'); await page.waitForSelector('[data-rule]'); await room('page', '#main'); check(`${L}: says who has not signed, as plain text`, /Cole <i>Coordinator/.test(await page.innerText('.sign-list')) && /Not added yet/.test(await page.innerText('.sign-list')));
  await page.click('[data-rule=calendar_required]'); await page.fill('#nt', 'short'); await page.click('#ok'); check(`${L}: turning a rule off needs a reason`, !v31.log.length); await page.click('[data-rule=calendar_required]'); await page.fill('#nt', 'Between two sessions'); await page.click('#ok'); await page.waitForFunction(() => /Off/.test(document.querySelector('#ruleList').innerText)); check(`${L}: a rule can be turned off`, v31.log[0]?.join() === 'rule,calendar_required,false,Between two sessions', JSON.stringify(v31.log));
  v31.log.length = 0; await page.waitForTimeout(3600); await page.click('.ta-btn'); await page.click('[data-my-signature]'); await page.waitForSelector('#sgPad'); await page.waitForTimeout(150); check(`${L}: the window shows the signature in use`, /Grace <b>Admin<\/b>, Administrator/.test(await page.innerText('.mdl')) && !!(await page.$('.sg-now img'))); await room('signature window', '.mdl');
  await page.click('#sgSave'); check(`${L}: an empty box is not saved`, /Draw your signature/.test(await page.innerText('#sgErr')) && !v31.log.length);
  const r = await page.locator('#sgPad').boundingBox(); await page.mouse.move(r.x + 40, r.y + 120); await page.mouse.down(); for (let i = 1; i < 24; i++) await page.mouse.move(r.x + 40 + i * 8, r.y + 90 + Math.sin(i) * 40); await page.mouse.up();
  await page.click('#sgSave'); await page.waitForFunction(() => !document.querySelector('#sgPad')); check(`${L}: a drawn signature is saved as a picture`, v31.log[0]?.join() === 'save,drawn,true', JSON.stringify(v31.log));
}
// V20.31: without a published calendar every staff page says so; a standard session fills the periods in one go.
async function calWindow(page, L) { const bad = await page.evaluate(layoutProblems); check(`${L}: has room`, !bad.length, bad.slice(0, 4).join(' | ')); await axeClean(page, '.mdl', L); await readable(page, '.mdl', L); if (want.shots) await page.screenshot({ path: join(OUT, `${L}.png`.replace(/ /g, '_')) }); }
async function calendarFirst(page, label) {
  const L = `${label} calendar`; resetV31(); v31.calendar = { required: true, calendar: null, periods: [] }; adminTables.academic_calendars = [{ id: 'cal1', session_label: '2027', title: 'Session 2027', starts_on: '2027-01-04', ends_on: '2027-07-02', status: 'draft', enforce: false }]; await page.reload(); await page.waitForSelector('[data-cal=open]'); await page.evaluate(() => { location.hash = 'overview'; }); await page.waitForSelector('.cal-missing');
  check(`${L}: says that work waits for a calendar`, /No academic calendar is published[\s\S]*until you publish one/.test(await page.innerText('.cal-missing'))); await axeClean(page, '.home-first', L); await page.click('[data-cal-open]'); await page.waitForSelector('[data-cal=open]'); await page.click('[data-cal=open]'); await page.waitForSelector('[data-p=std]');
  const bad = await page.evaluate(layoutProblems); check(`${L}: setting up fits the screen`, !bad.length, bad.slice(0, 4).join(' | ')); await axeClean(page, 'body', `${L} set up`); await readable(page, 'body', `${L} set up`); if (want.shots) await page.screenshot({ path: join(OUT, `${L}_setup.png`.replace(/ /g, '_')), fullPage: true });
  const sent = page.waitForRequest((r) => r.method() === 'POST' && /academic_calendar_periods/.test(r.url())); await page.click('[data-p=std]'); const rows = (await sent).postDataJSON(), start = (r) => Date.parse(r.starts_at), end = (r) => Date.parse(r.ends_at);
  check(`${L}: a standard session has every period, in order and inside the session`, rows.map((r) => r.kind).join() === 'admissions,registration,orientation,teaching,ca,exams,results' && rows.every((r) => start(r) < end(r) && start(r) >= new Date('2027-01-04T00:00:00') && end(r) <= new Date('2027-07-03T00:00:00')) && start(rows[5]) === end(rows[3]) && start(rows[6]) === end(rows[5]), JSON.stringify(rows).slice(0, 400));
  adminTables.academic_calendars[0].status = 'published'; v31.calendar = null; await page.reload(); await page.waitForSelector('#calConflicts li'); check(`${L}: dated work outside the calendar is listed, as plain text`, /1 item falls outside[\s\S]*Final <b>paper<\/b>/.test(await page.innerText('#calConflicts')));
  v31.log.length = 0; await page.click('[data-extend]'); await page.waitForFunction(() => /now runs from/.test(document.body.innerText)); check(`${L}: the period is extended from the list`, v31.log[0]?.join('|') === 'extend|exams,ca|i1', JSON.stringify(v31.log)); await page.waitForSelector('#calConflicts li');
  await page.click('[data-cal=open]'); await page.click('[data-p=editcal]'); await page.waitForSelector('.mdl [name=move]'); await calWindow(page, `${L} change dates`); await page.check('[name=move]'); await page.fill('[name=starts_on]', '2027-01-11'); await page.click('.mdl [type=submit]'); await page.waitForFunction(() => /1 period is outside the new dates/.test(document.body.innerText)); check(`${L}: dates are saved with the periods`, v31.log.at(-1)?.join('|') === 'calendar|cal1|true|', JSON.stringify(v31.log.at(-1)));
  await page.click('[data-cal=outside]'); await page.waitForSelector('#calWhy'); await calWindow(page, `${L} outside`); await page.click('[data-ask=reason]'); check(`${L}: a reason is needed`, /Say why/.test(await page.innerText('#calAskE'))); await page.fill('#calWhy', 'Late scripts'); await page.click('[data-ask=reason]'); await page.waitForFunction(() => !document.querySelector('#calWhy')); check(`${L}: and kept`, v31.log.at(-1)?.join('|') === 'outside|Late scripts|60');
  delete adminTables.academic_calendars; resetV31();
}
async function wrongMarks(page, L, open) {
  v31.log.length = 0; await page.click(open); await page.waitForSelector('#prWhat option:nth-child(2)', { state: 'attached' }); const t = await page.innerText('.mdl'); check(`${L}: the marks can be cleared or moved`, /Clear or move marks/.test(t) && /Revit Basics/.test(await page.textContent('#prWhat')), t.slice(0, 300));
  const bad = await page.evaluate(layoutProblems); check(`${L}: the window has room`, !bad.length, bad.slice(0, 4).join(' | ')); await axeClean(page, '.mdl', L); await readable(page, '.mdl', L); if (want.shots) await page.screenshot({ path: join(OUT, `${L}_clear.png`.replace(/ /g, '_')) });
  await page.click('#prGo'); check(`${L}: a reason is needed`, /reason/.test(await page.innerText('.mdl .cr-err')) && !v31.log.length); await page.selectOption('#prWhat', 'REV-B'); await page.fill('#prWhy', 'Entered on the wrong course'); check(`${L}: the button says what it does`, (await page.innerText('#prGo')) === 'Move marks'); await page.click('#prGo'); await page.waitForFunction(() => !document.querySelector('#prGo')); check(`${L}: moved with the reason`, v31.log[0]?.[0] === 'move' && v31.log[0][2] === 'REV-B' && /wrong course/.test(v31.log[0][3]), JSON.stringify(v31.log));
}
async function addStudent(page, label) {
  const L = `${label} add a student`, room = async (n) => { const bad = await page.evaluate(layoutProblems); check(`${L}: ${n} has room`, !bad.length, bad.slice(0, 5).join(' | ')); }, err = () => page.innerText('.st-err'); added.length = 0;
  check(`${L}: buttons are easy to tap`, !/phone/.test(label) || !(await smallButtons(page, '#main'))); await axeClean(page, '#main', L); await page.click('#stGo'); check(`${L}: a missing name is named`, /first name/.test(await err()));
  for (const [k, v] of Object.entries({ first_name: 'Musa', surname: 'Bello', email: 'musa@example.test', phone: '08011112222' })) await page.fill(`[name=${k}]`, v); await page.selectOption('[name=intake_id]', 'i1'); await page.check('[name=course] >> nth=0'); check(`${L}: the fee is worked out`, /[1-9]/.test(await page.innerText('#stTotal')));
  await page.check('[name=stPack][value=FULL]'); check(`${L}: the package has one list for each category, at the package fee`, (await page.$$('[name=pkgCourse]')).length === 2 && !(await page.isVisible('#stSolo')) && /100,000/.test(await page.innerText('#stTotal'))); await page.selectOption('[name=pkgCourse] >> nth=0', 'CAD-B'); await page.click('#stGo'); check(`${L}: every category is needed`, /Choose a Professional course/.test(await err()), await err());
  await page.selectOption('[name=pkgCourse] >> nth=1', 'RVT-P'); await page.click('#stExtra summary'); check(`${L}: a package course is not offered again as an extra`, !(await page.$('[name=extra][value=CAD-B]'))); await page.check('[name=extra][value=REV-B]'); check(`${L}: an extra course adds its own fee`, /1[1-9]\d,000/.test(await page.innerText('#stTotal')), await page.innerText('#stTotal'));
  await page.click('#stGo'); check(`${L}: payment must be chosen`, /Paid, Waived or Owes/.test(await err()) && !added.length); await page.check('[name=stPay][value=paid]'); await page.click('#stGo'); check(`${L}: Paid needs a reference`, /payment reference/.test(await err())); await page.fill('[name=reference]', 'FBN 7781'); await room('the form'); await readable(page, '#main', L, 6);
  await page.click('#stGo'); await page.waitForSelector('#stWarn:not([hidden])'); check(`${L}: a possible duplicate is shown before saving`, /Ngozi Eze/.test(await page.innerText('#stWarn')) && !added[0].confirmed); await room('the warning'); await axeClean(page, '#main', L + ' warning'); if (want.shots) await page.screenshot({ path: join(OUT, `${L}_warning.png`.replace(/ /g, '_')), fullPage: true });
  await page.click('#stGo'); check(`${L}: and must be ticked`, /Tick the box/.test(await err())); await page.check('[name=sure]'); await page.click('#stGo'); await page.waitForSelector('.st-done'); const s = added[1]; check(`${L}: everything is sent once confirmed`, added.length === 2 && !!s.confirmed && s.student.payment.state === 'paid' && s.student.admit === true && s.student.courses.length === 2 && s.student.package === 'FULL' && s.student.extra.join() === 'REV-B', JSON.stringify(s)); check(`${L}: the student ID is shown`, /AHS-2027-009/.test(await page.innerText('.st-done')));
  await room('the result'); await axeClean(page, '#main', L + ' done'); if (want.shots) await page.screenshot({ path: join(OUT, `${L}_done.png`.replace(/ /g, '_')) }); await page.click('#stMore'); await page.waitForSelector('#stForm'); await page.waitForTimeout(3600);
}
// V20.27: the student list leaves only through a recorded download.
async function studentList(page, label) {
  const L = `${label} student list`, err = () => page.innerText('.mdl .st-err'); check(`${L}: there is no unrecorded export`, !(await page.$('#csv'))); await page.click('#slOpen'); await page.waitForSelector('.sl-log li');
  check(`${L}: earlier downloads are named as plain text`, /Grace <b>Danladi<\/b>[\s\S]*1 registered student[\s\S]*Reason: Attendance sheet/.test(await page.innerText('#slLog'))); { const bad = await page.evaluate(layoutProblems); check(`${L}: the window has room`, !bad.length, bad.slice(0, 5).join(' | ')); }
  check(`${L}: buttons are easy to tap`, !/phone/.test(label) || !(await smallButtons(page, '.mdl'))); await axeClean(page, '.mdl', L); await readable(page, '.mdl', L, 6); await page.click('#slGo'); check(`${L}: a reason is needed`, /why you need/.test(await err()));
  if (want.shots) await page.screenshot({ path: join(OUT, `${L}.png`.replace(/ /g, '_')) }); await page.fill('#slWhy', 'Class list for January'); await page.check('#slContacts');
  const [sent, file] = await Promise.all([page.waitForRequest((r) => /admin_student_list/.test(r.url())), page.waitForEvent('download'), page.click('#slGo')]), b = sent.postDataJSON(), zip = readFileSync(await file.path(), 'latin1');
  check(`${L}: the choices and reason are sent`, b.p_scope === 'registered' && b.p_contacts === true && b.p_reason === 'Class list for January' && b.p_intake === null, JSON.stringify(b)); check(`${L}: an Excel file that says who took it`, /^Students-[\d-]+\.xlsx$/.test(file.suggestedFilename()) && /Downloaded by: Admin/.test(zip) && /Activity log record: 42/.test(zip) && /t="inlineStr" s="0"><is><t xml:space="preserve">=HYPERLINK/.test(zip) && !/<f>/.test(zip));
  await page.click('#slNo'); await page.waitForTimeout(3600);
}
// V20.28: old emails wait for an administrator.
async function heldEmails(page, label) {
  const L = `${label} old emails`; await page.waitForSelector('[data-held]:not([hidden]) li'); check(`${L}: subjects and numbers are shown as plain text`, /Payment <b>verified<\/b>/.test(await page.innerText('[data-held]')));
  check(`${L}: buttons are easy to tap`, !/phone/.test(label) || !(await smallButtons(page, '[data-held]'))); { const bad = await page.evaluate(layoutProblems); check(`${L}: the panel has room`, !bad.length, bad.slice(0, 5).join(' | ')); } await axeClean(page, '[data-held]', L); await readable(page, '[data-held]', L, 6);
  await page.click('[data-held-do=cancel]'); check(`${L}: a reason is needed`, /reason/.test(await page.innerText('[data-held-err]'))); if (want.shots) await page.screenshot({ path: join(OUT, `${L}.png`.replace(/ /g, '_')) });
  await page.fill('[data-held-why]', 'Out of date'); page.once('dialog', (d) => d.accept()); const [sent] = await Promise.all([page.waitForRequest((r) => /communication_decide_held/.test(r.url())), page.click('[data-held-do=cancel]')]), b = sent.postDataJSON(); check(`${L}: the decision is sent with its reason`, b.p_action === 'cancel' && b.p_expected === 3 && b.p_reason === 'Out of date'); await page.waitForTimeout(3600);
}
// V20.36: staff open the issued file itself; a sample is offered only for a type that was not issued.
async function staffDocuments(page, label, key) {
  const L = `${label} staff documents`; await page.click('[data-doc-student] >> nth=0'); await page.waitForSelector('.s360-doc'); const t = await page.innerText('.mdl');
  check(`${L}: names are plain text`, /Admission <b>letter<\/b>/.test(t)); check(`${L}: finance opens receipts only`, await page.$$eval('[data-issued]', (l) => l.length) === (key === 'admin' ? 2 : 1));
  const s = await page.$$eval('[data-doc]', (l) => l.map((b) => b.dataset.doc)); check(`${L}: samples only for what is not issued`, key === 'admin' ? s.length === 3 && !s.includes('admission_letter') && !s.includes('payment_receipt') : !s.length, s.join());
  { const bad = await page.evaluate(layoutProblems); check(`${L}: everything has room`, !bad.length, bad.slice(0, 5).join(' | ')); } await axeClean(page, '.mdl', L); if (want.shots) await page.screenshot({ path: join(OUT, `${L}.png`.replace(/ /g, '_')) });
  // A browser with a PDF viewer shows the file; one without (many phones, and the browser on GitHub) saves it instead.
  const shows = await page.evaluate(() => navigator.pdfViewerEnabled !== false), file = shows ? null : page.waitForEvent('download', { timeout: 15000 }).catch(() => null);
  const [asked] = await Promise.all([page.waitForRequest((r) => /student-document/.test(r.url()) && r.method() === 'POST', { timeout: 15000 }).catch(() => null), page.click('[data-issued] >> nth=0')]);
  check(`${L}: the document is asked for beside the database`, !asked || /forceFunctionRegion=/.test(asked.url()));
  if (shows) { await page.waitForSelector('.official-document-preview iframe'); check(`${L}: the issued document opens`, true); await page.click('[aria-label="Close PDF preview"]'); }
  else check(`${L}: the issued document is saved where it cannot be shown`, !!(await file));
  await page.click('.mdl #close');
}
// V20.47: an administrator connects WhatsApp, tests it, sends a template, and turns it off.
async function whatsappRoom(page, label) {
  const L = `${label} WhatsApp`, room = '#whatsappPanel', text = () => page.innerText(room), has = (re) => page.waitForFunction(([r, s]) => new RegExp(s).test(document.querySelector(r).innerText), [room, re]), sent = (a) => page.waitForRequest((r) => /admin-communications/.test(r.url()) && r.postDataJSON()?.action === a);
  const look = async (n) => { const bad = await page.evaluate(layoutProblems); check(`${L} ${n}: everything has room`, !bad.length, bad.slice(0, 5).join(' | ')); check(`${L} ${n}: buttons are easy to tap`, !/phone/.test(label) || !(await smallButtons(page, room))); await axeClean(page, room, `${L} ${n}`); await readable(page, room, `${L} ${n}`, 5); if (want.shots) await page.locator(room).screenshot({ path: join(OUT, `${L} ${n}.png`.replace(/ /g, '_')) }); };
  whatsapp({ action: 'start_again' }); await page.click('#whatsappSettings summary'); await has('Not connected'); check(`${L}: it says how to set it up`, (await page.locator(`${room} .es-help li`).count()) === 7 && /whatsapp-webhook/.test(await page.inputValue('[name=callback]'))); await look('connect');
  await page.fill(`${room} [name=phone_number_id]`, '123 456'); await page.fill(`${room} [name=business_account_id]`, '789012'); for (const k of ['access_token', 'app_secret', 'verify_token']) await page.fill(`${room} [name=${k}]`, 'only-for-this-test');
  const [saved] = await Promise.all([sent('save_provider'), page.click(`${room} [type=submit]`)]), b = saved.postDataJSON(); check(`${L}: the details go to the server`, b.phone_number_id === '123456' && b.secrets.access_token === 'only-for-this-test');
  await has('Messages are sent from AH <b>Consult</b>'); await page.waitForSelector(`${room} [data-wa-var]`); check(`${L}: no key is left on the page`, !(await page.content()).includes('only-for-this-test')); check(`${L}: only people who agreed are listed`, (await page.locator('[data-wa-to]').count()) === 3 && /1 person is not listed/.test(await text()) && !/Not Agreed/.test(await text())); check(`${L}: a template that is not approved cannot be chosen`, (await page.locator('[data-wa-template] option[disabled]').count()) === 1);
  await page.click('[data-wa=send]'); check(`${L}: an empty blank is not sent`, /Fill in every blank/.test(await text())); await page.fill('[data-wa-var="1"]', '{name}'); await page.fill('[data-wa-var="2"]', 'Monday'); check(`${L}: the message is shown as it will read`, /class starts on Monday/.test(await page.innerText('.wa-bubble')));
  await page.click('[data-wa=send]'); check(`${L}: someone must be chosen`, /Choose who gets the message/.test(await text())); await page.fill('[data-wa-phone]', '08031234567'); const [test] = await Promise.all([sent('send_test'), page.click('[data-wa=test]')]); check(`${L}: the test goes to the typed number`, test.postDataJSON().phone === '08031234567' && test.postDataJSON().values['2'] === 'Monday'); await has('WhatsApp accepted the test'); await page.waitForSelector(`${room} [data-wa-var]`);
  check(`${L}: what was typed is still there`, (await page.inputValue('[data-wa-var="2"]')) === 'Monday'); await look('send'); await page.check('[data-wa-all]'); page.once('dialog', (d) => d.accept()); const [go] = await Promise.all([sent('queue_campaign'), page.click('[data-wa=send]')]); check(`${L}: it goes to the people chosen`, go.postDataJSON().targets.length === 3 && go.postDataJSON().targets[2].kind === 'staff'); await has('Being sent');
  check(`${L}: a late reply is not offered`, (await page.locator('[data-wa=reply]').count()) === 1 && /More than 24 hours/.test(await text())); check(`${L}: a failure says why`, /Add a payment method/.test(await text())); await page.waitForSelector(`${room} [data-wa-var]`); page.once('dialog', (d) => d.accept()); await page.click('[data-wa=off]'); await has('nothing is being sent'); await page.click('[data-wa=edit]'); await page.waitForSelector(`${room} form`); await page.waitForTimeout(3600);
}
// V20.36: an administrator sets the mailbox, turns it on, and takes it away again.
async function emailSender(page, label) {
  const L = `${label} email sender`, room = '#emailSenderRoot', text = () => page.innerText(room), has = (re) => page.waitForFunction(([r, s]) => new RegExp(s).test(document.querySelector(r).innerText), [room, re]);
  const look = async (n) => { const bad = await page.evaluate(layoutProblems); check(`${L} ${n}: everything has room`, !bad.length, bad.slice(0, 5).join(' | ')); check(`${L} ${n}: buttons are easy to tap`, !/phone/.test(label) || !(await smallButtons(page, room))); await axeClean(page, room, `${L} ${n}`); await readable(page, room, `${L} ${n}`, 5); if (want.shots) await page.locator(room).screenshot({ path: join(OUT, `${L} ${n}.png`.replace(/ /g, '_')) }); };
  await page.waitForSelector(`${room} form`); check(`${L}: it says that nothing is sent yet`, /Not set up.*28 emails are waiting/.test(await text())); check(`${L}: a known platform needs no server name`, !(await page.isVisible('[name=host]')) && /API key/.test(await text())); await look('form');
  for (const k of await page.$$eval('[name=provider] option', (x) => x.map((o) => o.value))) { await page.selectOption('[name=provider]', k); const bad = await page.evaluate(layoutProblems); check(`${L} ${k}: it says how to set it up`, (await page.locator(`${room} .es-help li`).count()) > 1 && !bad.length, bad.slice(0, 3).join(' | ')); }
  await page.selectOption('[name=provider]', 'gmail'); check(`${L}: Google without app passwords is sent to another platform`, /does not offer app passwords.*choose another platform/.test(await text()) && !(await page.isVisible('[name=username]'))); await page.selectOption('[name=provider]', 'brevo');
  await page.click(`${room} [type=submit]`); check(`${L}: an address is needed`, /Enter the email address/.test(await text()));
  await page.fill('[name=from_email]', 'office@example.test'); await page.click(`${room} [type=submit]`); check(`${L}: Brevo asks for its API key, and no user name`, /Enter the API key/.test(await text()) && !(await page.isVisible('[name=username]')));
  await page.selectOption('[name=provider]', 'other'); check(`${L}: another platform asks for its server`, await page.isVisible('[name=host]') && await page.isVisible('[name=port]')); await look('other'); await page.click(`${room} [type=submit]`); check(`${L}: another platform needs a name`, /Type the name of the platform/.test(await text())); await page.fill('[name=platform]', 'My <i>Platform</i>'); await page.selectOption('[name=port]', '2525'); await page.fill('[name=host]', 'mail.example.test'); await page.fill('[name=from_email]', 'office@example.test'); await page.fill('[name=from_name]', 'Office <b>x</b>'); await page.fill('[name=secret]', 'only-for-this-test');
  const [saved] = await Promise.all([page.waitForRequest((r) => /admin-settings/.test(r.url())), page.click(`${room} [type=submit]`)]), b = saved.postDataJSON(); check(`${L}: the mailbox goes to the server`, b.action === 'email_save' && b.host === 'mail.example.test' && b.provider === 'smtp' && b.port === 2525 && b.platform === 'My <i>Platform</i>' && b.secret === 'only-for-this-test');
  await has('Turn on and cancel'); check(`${L}: a tested mailbox does not send what waits by itself`, /28 emails are already waiting/.test(await text()) && /The test email was sent to admin@example.test/.test(await text())); check(`${L}: the password is not on the page`, !(await page.content()).includes('only-for-this-test')); await look('off');
  page.once('dialog', (d) => d.accept()); const [go] = await Promise.all([page.waitForRequest((r) => /email_sender_start/.test(r.url())), page.click('[data-es=cancel]')]); check(`${L}: the choice and the number go with it`, go.postDataJSON().p_waiting === 'cancel' && go.postDataJSON().p_expected === 28);
  await has('Emails are sent from Office <b>x</b>.*through My <i>Platform</i>'); await look('on'); page.once('dialog', (d) => d.accept()); await page.click('[data-es=off]'); await has('no email is being sent'); page.once('dialog', (d) => d.accept()); await page.click('[data-es=forget]'); await has('Not set up'); await page.waitForTimeout(3600);
}
// V20.48: one design for every email, with the real preview and a test to any address.
async function emailDesignRoom(page, label) {
  const L = `${label} email design`, room = '#emailDesign', mail = () => page.$eval('.ed-mail', (e) => e.shadowRoot.textContent), shows = (re) => page.waitForFunction((s) => new RegExp(s).test(document.querySelector('.ed-mail')?.shadowRoot?.textContent || ''), re, { timeout: 15000 });
  const look = async (n) => { const bad = await page.evaluate(layoutProblems); check(`${L} ${n}: everything has room`, !bad.length, bad.slice(0, 5).join(' | ')); check(`${L} ${n}: buttons are easy to tap`, !/phone/.test(label) || !(await smallButtons(page, room))); await axeClean(page, room, `${L} ${n}`); await readable(page, room, `${L} ${n}`, 5);
    const wide = await page.$eval('.ed-mail', (e) => { const w = e.getBoundingClientRect().right; return [...e.shadowRoot.querySelectorAll('*')].filter((x) => x.getBoundingClientRect().right > w + 1).length; }); check(`${L} ${n}: the email fits its frame`, !wide); if (want.shots) await page.locator(room).screenshot({ path: join(OUT, `${L} ${n}.png`.replace(/ /g, '_')) }); };
  resetMailDesign(); await page.click(`${room} summary`); await shows('Hello Amina,'); check(`${L}: the letterhead's contacts stand at the foot`, /1 Sample Street, Bauchi.*office@example\.test/.test(await mail())); await look('default');
  await page.selectOption(`${room} [name=style]`, 'band'); await page.selectOption(`${room} [name=align]`, 'center'); await page.check(`${room} [name=color][value="#17212b"]`); await page.fill(`${room} [name=tagline]`, 'Learn <b>by doing</b>'); await page.fill(`${room} [name=greeting]`, 'Dear {name},'); await page.fill(`${room} [name=closing]`, 'Kind regards,\nThe office'); await page.uncheck(`${room} [name=show][value=phone]`);
  await shows('Learn <b>by doing</b>.*Dear Amina,.*Kind regards'); check(`${L}: a detail that is not ticked is left out`, await page.waitForFunction(() => !/\+234 800/.test(document.querySelector('.ed-mail').shadowRoot.textContent), null, { timeout: 10000 }).then(() => true, () => false)); await look('own');
  const [test] = await Promise.all([page.waitForRequest((r) => /admin-settings/.test(r.url()) && r.postDataJSON()?.action === 'email_test'), page.click('.ed-test button')]); check(`${L}: the test goes to the typed address with the design on the page`, test.postDataJSON().to === 'admin@example.test' && test.postDataJSON().design.style === 'band'); await page.waitForFunction(() => /test was sent to admin@example.test/.test(document.querySelector('#emailDesign').innerText));
  const [save] = await Promise.all([page.waitForRequest((r) => /email_design_save/.test(r.url())), page.click('.ed-form [type=submit]')]); check(`${L}: the design is saved`, save.postDataJSON().p_design.color === '#17212b' && save.postDataJSON().p_design.show.join() === 'address,email,website'); await page.waitForSelector('[data-ed=undo]'); await page.click('[data-ed=undo]'); await shows('Hello Amina,'); await page.waitForTimeout(3600);
}
const staffHome = { tutor: 'dash', admin: 'overview', registrar: 'overview', finance: 'overview', officer: 'overview', hr: 'home' };
// V20.40: every member of staff changes their own details from the account menu.
async function myDetails(page, label) {
  const L = `${label} my details`; await page.click('.ta-btn'); await page.click('[data-my-details]'); await page.waitForSelector('#md-phone');
  const bad = await page.evaluate(layoutProblems); check(`${L}: everything has room`, !bad.length, bad.slice(0, 5).join(' | ')); check(`${L}: buttons are easy to tap`, !/phone/.test(label) || !(await smallButtons(page, '.mdl'))); await axeClean(page, '.mdl', L); await readable(page, '.mdl', L, 5); if (want.shots) await page.screenshot({ path: join(OUT, `${L}.png`.replace(/ /g, '_')) });
  check(`${L}: the email and role are only shown`, /admin@example.test/.test(await page.innerText('.mdl')) && (await page.locator('.mdl input').count()) === 4);
  await page.click('.mdl [type=submit]'); check(`${L}: nothing is sent when nothing changed`, /Nothing has changed/.test(await page.innerText('.mdl .ih-err')));
  await page.fill('#md-phone', '12'); await page.click('.mdl [type=submit]'); check(`${L}: a wrong number is refused`, /valid phone number/.test(await page.innerText('.mdl .ih-err')));
  await page.fill('#md-phone', '0803 999 9999'); await page.fill('#md-full_name', 'Ngozi O\'Neil'); const [r] = await Promise.all([page.waitForRequest((x) => /my_staff_details_save/.test(x.url())), page.click('.mdl [type=submit]')]); check(`${L}: only what changed is sent`, JSON.stringify(r.postDataJSON()) === '{"p_details":{"full_name":"Ngozi O\'Neil","phone":"0803 999 9999"}}', r.postData());
  await page.waitForFunction(() => !document.querySelector('.mdl') && /Ngozi O'Neil/.test(document.querySelector('.ta-btn .ta-name').textContent)); check(`${L}: the new name shows at the top`, true); await page.waitForTimeout(3600);
}
// V20.29: the backup button and the weekly reminder. The download itself is proven in tests/stack/journey.mjs.
async function backup(page, label) {
  const L = `${label} backup`, room = '#backupRoot', shot = async (n) => { if (want.shots) await page.locator(room).screenshot({ path: join(OUT, `${L} ${n}.png`.replace(/ /g, '_')) }); }; await page.waitForSelector('#bwSave');
  const look = async (n) => { const bad = await page.evaluate(layoutProblems); check(`${L} ${n}: everything has room`, !bad.length, bad.slice(0, 5).join(' | ')); check(`${L} ${n}: buttons are easy to tap`, !/phone/.test(label) || !(await smallButtons(page, room))); await axeClean(page, room, `${L} ${n}`); await readable(page, room, `${L} ${n}`, 6); await shot(n); };
  check(`${L}: it says who is not an administrator and when the last one was made`, /Not an administrator.*academy-example/.test(await page.innerText(room)) && /Last downloaded:.*Grace Admin/.test(await page.innerText(room))); await look('closed');
  await page.click('#bkOpen'); await page.fill('#bkPw', 'portal-password'); await page.fill('#bkNew', 'short'); await page.click('#bkGo'); check(`${L}: a short file password is refused`, /at least 12/.test(await page.innerText('#bkMsg'))); await look('open'); await page.click('#bkCancel');
  await page.click('#bkTest'); await page.setInputFiles('#bkFile', { name: 'x.ahbackup', mimeType: 'application/octet-stream', buffer: Buffer.from('not a backup, only some text that is long enough') }); await page.fill('#bkFilePw', 'whatever'); await page.click('#bkCheckGo'); await page.waitForFunction(() => /not a Student Hub backup/.test(document.querySelector('#bkMsg').textContent)); await look('check'); await page.click('#bkCheckCancel');
  await page.fill('#bwMail', 'admin@example.test'); const [sent] = await Promise.all([page.waitForRequest((r) => /backup_schedule_set/.test(r.url())), page.click('#bwSave')]); check(`${L}: the reminder is saved`, sent.postDataJSON().p_emails.length === 1); await page.waitForTimeout(3600);
}
async function feesOwed(page, label) {
  const L = `${label} fees owed`; await page.waitForSelector('#feesOwed [data-owed=paid]'); const t = await page.innerText('#feesOwed'); check(`${L}: names and amounts are listed as plain text`, /Ada <b>Student<\/b>/.test(t) && /100,000/.test(t) && /Test payments are not counted/.test(t), t.slice(0, 200)); await axeClean(page, '#feesOwed', L);
  await page.click('[data-owed=waived]'); await page.waitForSelector('#seGo'); await page.click('#seGo'); check(`${L}: a waiver needs a reason`, /Say why/.test(await page.innerText('.mdl .st-err'))); { const bad = await page.evaluate(layoutProblems); check(`${L}: the window has room`, !bad.length, bad.slice(0, 5).join(' | ')); } await axeClean(page, '.mdl', L + ' window'); await readable(page, '.mdl', L, 6); if (want.shots) await page.screenshot({ path: join(OUT, `${L}.png`.replace(/ /g, '_')) });
  await page.fill('.mdl [name=reason]', 'Scholarship award'); const [sent] = await Promise.all([page.waitForRequest((r) => /admin_settle_fee/.test(r.url())), page.click('#seGo')]); check(`${L}: the waiver is sent with its reason`, sent.postDataJSON().p_payment.state === 'waived' && sent.postDataJSON().p_amount === 100000); await page.waitForSelector('#seGo', { state: 'detached' }); await page.waitForTimeout(3600);
}
async function registerMany(page, label) {
  const L = `${label} register many`, head = 'Source Reference,First Name,Surname,Email,Phone,Intake,Course Codes,Date of Birth,Gender,Registration Note\n', csv = (name) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(head + 'P-001,Ada,Bello,a@example.test,08011112222,January 2027,CAD-B,,,\n,,,,,,,,,\nP-002,Musa,Eze,m@example.test,08033334444,January 2027,CAD-B,,,\n') });
  await page.setInputFiles('#importFile', csv('repeat.csv')); await page.click('#importPreview'); await page.waitForSelector('#importReport .bi-list'); const t = await page.innerText('#importReport');
  check(`${L}: every copy of a repeated student is listed by name`, /2 rows to fix\. Nothing was imported/.test(t) && /Row 2 · Ada <b>Bello<\/b>/.test(t) && /Row 4 · Ada Bello/.test(t), t); await page.check('#importConfirm'); check(`${L}: and cannot be confirmed`, await page.isDisabled('#importCommit')); await axeClean(page, '#importReport', L);
  await page.setInputFiles('#importFile', csv('ok.csv')); await page.click('#importPreview'); await page.waitForSelector('[data-import-different]'); await page.check('#importConfirm'); const shut = await page.isDisabled('#importCommit');
  check(`${L}: rows are easy to tick and fit the screen`, (await page.$eval('.bi-tick', (e) => e.getBoundingClientRect().height)) >= 44 && !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1))); await axeClean(page, '#importReport', L + ' possible duplicate'); if (want.shots) await page.locator('#importReport').screenshot({ path: join(OUT, L.replace(/\W+/g, '_') + '.png') });
  { const c = await page.innerText('.bi-changes'); check(`${L}: every tidied value is shown, as plain text`, /4 values tidied in 2 rows/.test(c) && /Sept[\s\S]*January 2027/.test(c) && /<b>Ada[\s\S]*extra spaces removed/.test(c), c); await readable(page, '#importReport', L, 6); const bad = await page.evaluate(layoutProblems); check(`${L}: the report has room`, !bad.length, bad.slice(0, 5).join(' | ')); }
  await page.click('.bi-tick'); check(`${L}: a likely typing mistake must be ticked too`, await page.isDisabled('#importCommit')); await page.click('#importChecks .bi-tick'); check(`${L}: a possible duplicate must be ticked first`, shut && !(await page.isDisabled('#importCommit')));
  page.once('dialog', (d) => d.accept()); await page.click('#importCommit'); await page.waitForFunction(() => /2 created/.test(document.querySelector('#importReport')?.innerText || '') || !document.querySelector('[data-import-different]')); check(`${L}: then the students are created`, true); await page.waitForTimeout(3600);
}

// V20.6: a student downloads their own records after entering the password again.
// V20.41: one button opens the details in place, one Save, and no file or reason is asked for.
async function changeDetails(page, label) {
  const L = `${label} change details`, say = () => page.innerText('#pfForm .ih-err'), sent = () => details.log.filter((x) => x[0] === 'update').at(-1)?.[1]; resetDetails(); await page.waitForSelector('#pfOpen:not([disabled])');
  const look = async (n, room) => { const bad = await page.evaluate(layoutProblems); check(`${L} ${n}: everything has room`, !bad.length, bad.slice(0, 5).join(' | ')); check(`${L} ${n}: buttons are easy to tap`, !/phone/.test(label) || !(await smallButtons(page, room))); await axeClean(page, room, `${L} ${n}`); await readable(page, room, `${L} ${n}`, 4.5); if (want.shots) await page.screenshot({ path: join(OUT, `${L} ${n}.png`.replace(/ /g, '_')), fullPage: true }); };
  check(`${L}: the page shows the details, one Update button and one photo button, and no form`, !(await page.$('#main form:not(#mdForm)')) && (await page.$$('#pfOpen')).length === 1 && (await page.$$('#ppGo')).length === 1 && (await page.$$('#main input[type=file]')).length === 1 && /details are missing/.test(await page.innerText('#main')) && !/ID card|proof/i.test(await page.innerText('#main')));
  await page.click('#pfOpen'); await page.waitForSelector('#pfForm'); check(`${L}: missing details are marked and the first one is ready to fill`, (await page.$$('.pf-f.is-missing')).length === 6 && await page.$eval('#pf-dob', (e) => e === document.activeElement)); check(`${L}: the email is shown and cannot be typed over`, /ada\.student@example\.test/i.test(await page.innerText('#pfForm')) && !(await page.$('#pfForm [type=email]'))); await look('form', '#pfForm');
  await page.click('#pfForm [type=submit]'); check(`${L}: nothing is sent when nothing changed`, /Nothing has changed/.test(await say()) && !details.log.length);
  await page.fill('#pf-phone', '123'); await page.click('#pfForm [type=submit]'); check(`${L}: a wrong phone number is explained`, /valid Nigerian phone/.test(await say()) && await page.$eval('#pf-phone', (e) => e === document.activeElement));
  await page.fill('#pf-phone', '0803 111 2222'); await page.fill('#pf-dob', '2001-03-14'); await page.selectOption('#pf-gender', 'Female'); await page.click('#pfForm [type=submit]'); await page.waitForSelector('#pfOpen:not([disabled])'); check(`${L}: one Save sends only what was filled in`, JSON.stringify(sent().p_details) === '{"dob":"2001-03-14","gender":"Female","phone":"0803 111 2222"}', JSON.stringify(sent()));
  await page.click('#pfOpen'); await page.fill('#pf-surname', 'Garba'); await page.click('#pfForm [type=submit]'); await page.waitForSelector('#pfDrop'); check(`${L}: a new surname waits for the registrar`, JSON.stringify(sent().p_details) === '{"surname":"Garba"}' && /Waiting for the registrar[\s\S]*Garba/.test(await page.innerText('#pfNote'))); await look('waiting', '#pfNote');
  await page.click('#pfDrop'); await page.waitForFunction(() => /Not accepted/.test(document.querySelector('#pfNote')?.innerText || '')); check(`${L}: the last answer is shown as plain text`, /Send a <b>clearer<\/b> ID/.test(await page.innerText('#pfNote'))); resetDetails(); await page.evaluate(() => window.PCgo('profile')); await page.waitForSelector('#pfOpen:not([disabled])');
}
// V20.37: the office compares old and new, refuses with a reason, or approves and issues the documents again.
async function studentChanges(page, label, key) {
  const L = `${label} student changes`, room = '#pcRoot'; resetDetails(); await page.waitForSelector('[data-pc=pc1]'); const text = () => page.innerText(room);
  const look = async (n) => { const bad = await page.evaluate(layoutProblems); check(`${L} ${n}: everything has room`, !bad.length, bad.slice(0, 5).join(' | ')); check(`${L} ${n}: buttons are easy to tap`, !/phone/.test(label) || !(await smallButtons(page, room))); await axeClean(page, room, `${L} ${n}`); await readable(page, room, `${L} ${n}`, 4.5); if (want.shots) await page.locator(room).screenshot({ path: join(OUT, `${L} ${n}.png`.replace(/ /g, '_')) }); };
  check(`${L}: the open tab stands out`, await page.evaluate(() => { const c = (s) => getComputedStyle(document.querySelector(s)).backgroundColor; return c('.xm-seg[aria-pressed=true]') !== c('.xm-seg[aria-pressed=false]'); }));
  check(`${L}: typed text stays text`, /Student <i>x<\/i>/.test(await text()) && /<b>misspelt<\/b>/.test(await text()) && /15 March 2001/.test(await text())); check(`${L}: only an administrator has the switch`, !!(await page.$('[data-switch]')) === (key === 'admin'));
  await page.click('[data-pc=pc2] [data-no]'); await page.click('[data-pc=pc2] [data-no]'); check(`${L}: a refusal needs a reason`, /Tell the student why/.test(await page.innerText('[data-pc=pc2] .ih-err')) && !details.log.length); await look('waiting');
  await page.fill('[data-pc=pc2] textarea', 'The ID is not clear'); await page.click('[data-pc=pc2] [data-no]'); await page.waitForSelector('[data-pc=pc2]', { state: 'detached' }); check(`${L}: the reason goes with it`, details.log.at(-1)[1].p_approve === false && details.log.at(-1)[1].p_note === 'The ID is not clear');
  await page.waitForSelector('[data-pc=pc1] [data-again]'); await page.check('[data-pc=pc1] [data-again]'); await page.click('[data-pc=pc1] [data-yes]'); await page.waitForFunction(() => /Nothing is waiting/.test(document.querySelector('#pcRoot').innerText)); check(`${L}: approved, with new documents`, details.log.at(-1)[1].p_approve === true && details.log.at(-1)[1].p_reissue === true);
  await page.click('[data-tab=done]'); check(`${L}: answers are kept`, /Documents were issued again/.test(await text()) && /The ID is not clear/.test(await text())); await look('answered'); await page.click('[data-tab=saved]'); check(`${L}: changes students made themselves are listed`, /12 Sample Road/.test(await text()));
  if (key === 'admin') { await page.click('[data-switch]'); await page.waitForFunction(() => /cannot change their details now/.test(document.querySelector('#pcRoot').innerText)); await look('off'); } resetDetails(); await page.waitForTimeout(3300);
}
async function ownData(page, label) {
  const L = `${label} own data`; await page.click('#mdOpen'); await page.fill('#mdPw', 'wrong'); await page.click('#mdForm button'); await page.waitForFunction(() => /not correct/.test(document.querySelector('#mdMsg').textContent));
  const colour = await page.$eval('#mdMsg', (e) => getComputedStyle(e).color); check(`${L}: a wrong password is refused, in red`, /^rgb\((185, 28, 28|252, 165, 165)\)$/.test(colour), colour); check(`${L}: buttons are easy to tap`, !(await smallButtons(page, '#myData'))); await axeClean(page, '#myData', L);
  await page.fill('#mdPw', 'right-password'); const [file] = await Promise.all([page.waitForEvent('download'), page.click('#mdForm button')]); const html = readFileSync(await file.path(), 'utf8');
  check(`${L}: one readable file, with typed text kept harmless`, /^my-information-.*\.html$/.test(file.suggestedFilename()) && /Okoro/.test(html) && /Revit/.test(html) && !/<script/.test(html)); check(`${L}: the password is cleared and the data file is offered`, (await page.inputValue('#mdPw')) === '' && !!(await page.$('#mdJson')));
  check(`${L}: the portal stays signed in`, await page.evaluate(() => !!localStorage.getItem('sb-mock-auth-token') && !Object.keys(localStorage).some((k) => /ah-my-data/.test(k))));
}

const readable = async (page, scope, name, min = 6.5) => { const bad = await page.evaluate(faintText, { min, scope }); check(`${name}: every word is easy to read`, !bad.length, bad.slice(0, 8).join(' | ')); };

// V20.12: the slip and the full result are white paper with dark ink in both themes, on screen and in print.
// V20.14: marks show on Home only with the full result; before that there is a checklist and no mark.
async function studentHome(page, label) {
  const read = async () => (await page.innerText('#main')).replace(/\s+/g, ' '), full = studentRpc.my_full_result, courses = studentRpc.portal_data.applications[0].courses, marks = courses.map((c) => c.result), place = studentRpc.portal_data.performance, examsFull = studentRpc.my_exam_results, record = studentRpc.student_academic_record; let t = await read();
  check(`${label} home: course marks are listed once everything is published`, /Latest results/i.test(t) && /AutoCAD Essentials.*73/.test(t) && /Revit Basics.*67/.test(t) && !/33\.5/.test(t) && !/when attendance, CA/.test(t), t.slice(-700));
  check(`${label} home: the average is the one on the result slip`, /Average 70%/i.test(t) && /#2 of 18/i.test(t), t.slice(-900));
  check(`${label} home: the Results card says so`, /Results Full result ready/.test(t) && /2\/2/.test(t), t.slice(0, 600));
  studentRpc.my_full_result = HELD_RESULT; studentRpc.student_academic_record = { ...record, summary: { courses: 2, published: 0, graded: 0, average: null }, courses: record.courses.slice(0, 2).map((c) => ({ ...c, result: null })) }; courses.forEach((c) => { c.result = null; }); studentRpc.portal_data.performance = null; studentRpc.my_exam_results = { ...examsFull, sets: examsFull.sets.map((x) => ({ ...x, exams: x.exams.map(({ result, ...e }) => (result ? { ...e, state: 'marked' } : e)) })) };
  try {
    await page.reload(); await page.waitForSelector('.frs-check'); await page.waitForTimeout(400); t = await read();
    check(`${label} home: until then it shows what is recorded, without marks`, /Results 0 of 2 published/.test(t) && /Attendance: recorded CA: waiting Exam: recorded/.test(t) && !/\b73\b|\b67\b|Distinction/.test(t), t.slice(-700)); const bad = await page.evaluate(layoutProblems); check(`${label} home: the checklist has room`, !bad.length, bad.slice(0, 5).join(' | ')); await readable(page, '.frs-check', `${label} home checklist`); if (want.shots) await page.screenshot({ path: join(OUT, `home_held_${label.replace(/ /g, '_')}.png`), fullPage: true });
    await page.evaluate(() => window.PCgo('results')); await page.waitForSelector('.frs-card.is-held'); t = await read(); check(`${label} results: held with the same checklist and no marks`, /not ready yet/.test(t) && /Each course opens here as soon as/.test(t) && !(await page.$('[data-frs-open]')) && !/\b73\b|42|33\.5/.test(t) && /The mark opens when the result of this course is published/.test(t), t.slice(0, 500)); if (want.shots) await page.screenshot({ path: join(OUT, `results_held_${label.replace(/ /g, '_')}.png`), fullPage: true });
  } finally { pdfAsked.length = 0; studentRpc.my_full_result = full; studentRpc.student_academic_record = record; studentRpc.portal_data.performance = place; studentRpc.my_exam_results = examsFull; courses.forEach((c, i) => { c.result = marks[i]; }); }
  await page.reload(); await page.waitForFunction(() => typeof window.PCgo === 'function' && document.querySelector('#main h1')); await page.evaluate(() => window.PCgo('home')); await page.waitForTimeout(350);
}
// V20.33: a Full Package taken one level at a time: the slip opens after the first, and the next is added with the reference.
async function packageStudent(page, label) {
  const L = `${label} package`, app = studentRpc.portal_data.applications[0], full = studentRpc.my_full_result, shot = async (n) => { if (want.shots) await page.screenshot({ path: join(OUT, `package_${n}_${label.replace(/ /g, '_')}.png`), fullPage: true }); };
  const room = async (n) => { const bad = await page.evaluate(layoutProblems); check(`${L} ${n}: has room`, !bad.length, bad.slice(0, 5).join(' | ')); };
  resetPackage(); app.package_code = 'FULL'; studentRpc.my_full_result = PART_RESULT;
  try {
    await page.reload(); await page.waitForFunction(() => typeof window.PCgo === 'function' && document.querySelector('#main h1')); await page.evaluate(() => window.PCgo('courses')); await page.waitForSelector('.pk.is-mine'); let t = await page.innerText('.pk');
    check(`${L}: shows the progress, the reference and each level`, /1 of 3 passed/.test(t) && /PKG-7F3K-92QD/.test(t) && /Ready to add now/.test(t) && /Opens after Revit \(Intermediate\) is passed/.test(t) && (await page.$$('[data-pk-add]')).length === 1, t.slice(0, 500));
    await page.click('[data-pk-add]'); await page.fill('.pk-form [name=ref]', 'PKG-0000-0000'); await page.click('.pk-form button'); await page.waitForFunction(() => /not your package reference/.test(document.querySelector('.pk-form .cr-err').textContent)); await room('card'); await readable(page, '.pk', `${L} card`); await shot('card');
    check(`${L}: buttons are easy to press`, !(await smallButtons(page, '.pk')), String(await smallButtons(page, '.pk')));
    await page.fill('.pk-form [name=ref]', 'pkg 7f3k 92qd'); await page.click('.pk-form button'); await page.waitForFunction(() => !document.querySelector('[data-pk-add]') && /Taking now/i.test(document.querySelector('.pk')?.innerText || '')); check(`${L}: the right reference adds the next course`, true);
    await page.evaluate(() => window.PCgo('results')); await page.waitForSelector('.frs-card.is-ready'); t = await page.innerText('.frs-card'); check(`${L}: the result opens after one course and says what is left`, /1 of 3 courses of your Full Package completed/.test(t) && /What is left/.test(t) && /Opens after Revit \(Intermediate\)/.test(t), t.slice(0, 500)); await room('result'); await readable(page, '.frs-card', `${L} result`); await shot('result');
    await page.click('[data-frs-open]'); await page.waitForSelector('.slip-host'); t = await page.innerText('.slip-host'); check(`${L}: the slip carries the completed line`, /Full Package: 1 of 3 completed\. Still to complete: Revit \(Intermediate\), Revit \(Professional\)\./.test(t) && /1 of 3/.test(t), t.slice(0, 900)); await room('slip'); await shot('slip'); await page.keyboard.press('Escape');
  } finally { app.package_code = null; studentRpc.my_full_result = full; resetPackage(); }
  await page.reload(); await page.waitForFunction(() => typeof window.PCgo === 'function' && document.querySelector('#main h1')); await page.evaluate(() => window.PCgo('courses')); await page.waitForTimeout(2500); pdfAsked.length = 0;
}
// The same plan for staff, from the marks: which course is taken now, and which in a later intake.
async function packageStaff(page, label, open) {
  const L = `${label} package plan`, shot = async (n) => { if (want.shots) await page.screenshot({ path: join(OUT, `plan_${n}_${label.replace(/ /g, '_')}.png`) }); }; resetPackage();
  await page.click(open); await page.waitForSelector('.pk [data-pk]'); const bad = await page.evaluate(layoutProblems); check(`${L}: has room`, !bad.length, bad.slice(0, 5).join(' | ')); await readable(page, '.pk', L);
  const t = await page.innerText('.pk'); check(`${L}: shows every course of the package`, /1 of 3 passed/.test(t) && /Passed/i.test(t) && (await page.$$('[data-pk]')).length === 2, t.slice(0, 400));
  await page.selectOption('[data-pk="2"]', 'now'); await page.click('[data-pk-go]'); check(`${L}: skipping a level needs a reason`, /at least 5 characters/.test(await page.innerText('.pk .cr-err'))); await shot('reason'); await page.click('[data-pk-no]');
  await page.selectOption('[data-pk="1"]', 'i2'); await page.click('[data-pk-go]'); await page.waitForFunction(() => /For April 2027/.test(document.querySelector('.pk').innerText)); check(`${L}: a course is planned for a chosen intake`, true); check(`${L}: controls are easy to press`, !(await smallButtons(page, '.pk'))); await shot('saved'); resetPackage();
}
async function packageMarks(page, label) {
  const L = `${label} results`; await packageStaff(page, label, '[data-cr-pack]'); await page.click('[data-pk-close]'); await page.waitForTimeout(400);
  await page.click('[data-cr-state="later"]'); await page.waitForSelector('[data-cr-plan]'); const t = await page.innerText('#crList'), bad = await page.evaluate(layoutProblems); check(`${L}: courses taken later have their own list`, /After [^\n]* is passed/.test(t) && !bad.length, t.slice(120, 420) + bad.join(' | ')); await page.click('[data-cr-state=""]');
  await page.click('[data-cr-marks="0"]'); await page.click('.as-pack summary'); await page.waitForSelector('.as-pack .pk'); const tight = await page.evaluate(layoutProblems); check(`${L}: the marks window holds the package plan`, !tight.length, tight.join(' | '));
  if (want.shots) await page.screenshot({ path: join(OUT, `plan_marks_${label.replace(/ /g, '_')}.png`) }); await page.click('#asNo'); await page.waitForTimeout(300);
}
// Browsers differ in whether they can show a PDF (plain Chromium on GitHub cannot), so the test sets it and tries both.
async function studentDocuments(page, label) {
  await page.evaluate(() => { let can = true; Object.defineProperty(navigator, 'pdfViewerEnabled', { configurable: true, get: () => can }); window.pdfViewer = (v) => { can = v; }; });
  const named = await page.$$eval('.document-item b', (l) => l.map((x) => x.textContent)); check(`${label} documents: one of each, and the newest admission letter`, named.length === 2 && new Set(named).size === 2 && (await page.$$('[data-document-key="admission_update:ad0"]')).length > 0, named.join());
  await page.waitForTimeout(1800); const early = pdfAsked.splice(0).length; check(`${label} documents: both files are fetched before a tap`, early <= 2, String(early));
  const ms = await page.evaluate(async () => { const b = document.querySelector('[data-print-document]'), t = performance.now(); b.click(); while (!document.querySelector('.official-document-preview') && performance.now() - t < 3000) await new Promise((r) => setTimeout(r, 10)); return Math.round(performance.now() - t); });
  check(`${label} documents: Print opens at once, without asking the server again`, ms < 400 && !pdfAsked.length, ms + 'ms ' + pdfAsked.length); await page.keyboard.press('Escape');
  await page.evaluate(() => { document.querySelector('.official-document-preview')?.remove(); pdfViewer(false); }); const file = page.waitForEvent('download', { timeout: 5000 }).then((d) => d.suggestedFilename(), () => ''); await page.click('[data-print-document]'); const name = await file;
  check(`${label} documents: a phone that cannot show a PDF gets the file instead`, /\.pdf$/i.test(name) && !(await page.$('.official-document-preview')), name); await page.evaluate(() => pdfViewer(true));
}
// V20.15: every card and link on every Home opens the page it stands for. Any other page, a dead button or a script error fails.
const CAL_FOR = { student: /Lectures[\s\S]*Your exams[\s\S]*Results are released/, tutor: /Your lectures[\s\S]*Exams to supervise and mark[\s\S]*Marks are due/, admin: /Applications are open/, finance: /Application payments to verify/, officer: /Exams to run[\s\S]*Results to approve and publish/, hr: /Holiday/ };
const CAL_NOT = { student: /Applications|Admissions/, tutor: /Applications|Admissions/, admin: /^$/, finance: /exam|result|lecture/i, officer: /Applications|Lectures/, hr: /exam|result|lecture/i };
const HOME = { student: 'home', tutor: 'dash', admin: 'overview', finance: 'overview', officer: 'overview', hr: 'home' }, LINKS = '#main :is([data-go],[data-hr-go],[data-quick],[data-course-focus])';
async function homeCards(page, key, label, errors) {
  const home = HOME[key], back = async () => { await page.evaluate((h) => { if (window.PCgo) window.PCgo(h); else { location.hash = h; } }, home); await page.waitForFunction((h) => location.hash === '#' + h && document.querySelector('#main h1'), home); await page.waitForTimeout(120); };
  const land = () => page.evaluate(() => ({ hash: location.hash.slice(1), h1: document.querySelector('#main h1')?.textContent.trim() || '', on: [...document.querySelectorAll('#main .xm-seg.is-on')].map((e) => e.firstChild.textContent.trim()).join(), stats: !!document.querySelector('.xm-statsmore[open]'), selects: [...document.querySelectorAll('#main select')].map((e) => e.selectedOptions[0]?.textContent || '').join('|') }));
  await back(); await page.waitForTimeout(500);
  const plain = await page.$$eval('#main .cards > .card', (l) => l.filter((c) => !c.matches('button') && !c.querySelector('button')).map((c) => c.querySelector('small')?.textContent));
  if (!['finance', 'officer'].includes(key)) check(`${label} Home: every card opens something`, !plain.length, plain.join(', '));
  const n = await page.$$eval(LINKS, (l) => l.length), went = {}; check(`${label} Home: has cards to open`, n > (key === 'officer' ? 1 : 3), String(n));
  if (key === 'officer') check(`${label} Home: lists the results waiting for approval and publishing`, /2 results waiting for your approval[\s\S]*1 approved result to publish/.test(await page.innerText('main')) && !/Recorded payment value/.test(await page.innerText('main')));
  for (let i = 0; i < n; i++) {
    const b = (await page.$$(LINKS))[i]; if (!b) { check(`${label} Home: the cards stay in place`, false, `${i} of ${n}`); break; }
    const d = await b.evaluate((e) => ({ to: e.dataset.page || (e.dataset.courseFocus ? 'grades' : e.dataset.go || e.dataset.hrGo || e.dataset.quick), name: (e.querySelector('small') || e).textContent.trim().slice(0, 40), group: e.closest('.course-row')?.querySelector('.course-name').textContent || '', h: Math.round(e.getBoundingClientRect().height) }));
    const before = errors.length; await b.click(); await page.waitForTimeout(160);
    if (d.to === 'xportal' || d.to === 'examPortal') await page.waitForSelector('.xm-kpis,.xm-bar', { timeout: 4000 }).catch(() => {});
    const at = await land(); went[(d.group ? d.group + ' > ' : '') + d.name] ??= at;
    check(`${label} Home, ${d.group} ${d.name}: opens ${d.to}`, at.hash === d.to && errors.length === before, at.hash + ' ' + errors.slice(before).join(' | ')); await back();
  }
  const seen = (name, what, ok) => check(`${label} Home, ${name}: ${what}`, went[name] && ok(went[name]), JSON.stringify(went[name]));
  if (key === 'tutor') {
    seen('Revit Basics > Open course', 'shows the students of that course', (x) => x.h1.startsWith('Students') && /Revit Basics/.test(x.selects));
    await courseList(page, label, back);
    seen('Drafts', 'lists the drafts', (x) => x.on === 'Draft'); seen('To mark', 'lists exams with work to mark', (x) => x.on === 'To mark'); seen('Average score', 'opens the statistics', (x) => x.stats && x.on === 'All'); seen('Supervision flags', 'lists exams with warnings', (x) => x.on === 'With warnings'); seen('Active now', 'lists the open exams', (x) => x.on === 'Open now');
  }
  if (key === 'admin') { seen('Students', 'lists everyone admitted', (x) => /All students/.test(x.selects)); seen('Applicants', 'lists everyone not admitted yet', (x) => /All applicants/.test(x.selects)); seen('Awaiting marking', 'lists exams with work to mark', (x) => x.on === 'To mark'); }
  if (key === 'hr') { seen('To review', 'lists the new applications', (x) => x.on === 'New'); seen('Shortlisted', 'lists the shortlisted', (x) => x.on === 'Shortlisted'); seen('Open vacancies', 'lists the open vacancies', (x) => x.on === 'Open'); }
}
// V20.21: one row per course with a single button; the counts are on the page it opens, and each one leads to that course.
async function courseList(page, label, back) {
  const L = `${label} My courses`, rows = await page.$$eval('.course-row', (l) => l.map((r) => ({ name: r.querySelector('.course-name').textContent, todo: [...r.querySelectorAll('.pill')].map((p) => p.textContent).join('; '), buttons: r.querySelectorAll('button').length })));
  check(`${L}: one row and one button for each course, saying what is waiting`, rows.length > 1 && rows.every((r) => r.buttons === 1 && r.todo), JSON.stringify(rows));
  const heads = await page.$$eval('#myCourses .course-list', (l) => l.map((u) => [...u.querySelectorAll('.course-row')].map((r) => +/Up to date/.test(r.textContent)).join('')));
  check(`${L}: courses with work come first`, heads.every((h) => !/10/.test(h)), heads.join('|')); const pages = { assign: /Revit Basics/, lectures: /Revit Basics/, xportal: null };
  for (const [v, want_] of Object.entries(pages)) {
    await page.click('.course-row:has-text("Revit Basics") button'); await page.waitForSelector('.course-open'); if (v === 'assign') { const bad = await page.evaluate(layoutProblems); check(`${L}: the opened course has room`, !bad.length, bad.slice(0, 5).join(' | ')); await readable(page, '.course-open', `${L}, opened course`); if (want.shots) await page.screenshot({ path: join(OUT, `course_${label.replace(/ /g, '_')}.png`) }); }
    await page.click(`.course-open [data-page="${v}"]`); await page.waitForTimeout(250); const at = await page.evaluate(() => ({ hash: location.hash.slice(1), selects: [...document.querySelectorAll('#main select')].map((e) => e.selectedOptions[0]?.textContent || '').join('|') }));
    check(`${L}: the opened course leads to its ${v} page`, at.hash === v && (!want_ || want_.test(at.selects)), JSON.stringify(at)); await back();
  }
}
async function studentApps(page, label) {
  const rows = await page.$$eval('.intake-row', (e) => e.map((x) => x.innerText.replace(/\s+/g, ' ') + ' ' + (x.querySelector('a')?.getAttribute('href') || '')));
  check(`${label} applications: every open intake is listed and the other one can be applied for`, rows.length === 2 && /January 2027.*You are in this intake/.test(rows[0]) && /April 2027.*Apply \/apply\?new=1&intake=i2$/.test(rows[1]), rows.join(' | '));
  await page.click('[data-go-courses]'); await page.waitForSelector('#addCourse #addGo'); check(`${label} applications: Add another course opens the course choice`, /Lumion Animation/.test(await page.innerText('#addCourse')));
  { const was = studentRpc.student_course_addition_eligibility, opts = studentRpc.student_course_addition_options; studentRpc.student_course_addition_eligibility = { eligible: false, new_intake: 'April 2027', reason: 'The April 2027 intake has started, so courses are no longer added to your current one.' }; studentRpc.student_course_addition_options = [];
    await page.reload(); await page.waitForFunction(() => /April 2027 intake has started/.test(document.querySelector('#main')?.innerText || '')); check(`${label} courses: once a new intake is on, no course is added and the student is sent to apply`, !(await page.$('#addCourse'))); const bad2 = await page.evaluate(layoutProblems); check(`${label} courses: the new-intake note has room`, !bad2.length, bad2.slice(0, 4).join(' | ')); await readable(page, '#main', `${label} new-intake note`); if (want.shots) await page.screenshot({ path: join(OUT, `new_intake_${label.replace(/ /g, '_')}.png`) });
    await page.click('#main .notice [data-quick=apps]'); await page.waitForSelector('.intake-row'); check(`${label} applications: then no choice of another course is offered`, !/choose it, pay/.test(await page.innerText('#main'))); studentRpc.student_course_addition_eligibility = was; studentRpc.student_course_addition_options = opts; await page.evaluate(() => window.PCgo('courses')); await page.reload(); await page.waitForSelector('#addCourse #addGo'); }
  await page.click('[data-pay="ad1"]'); await page.waitForSelector('#paid'); const d = await page.innerText('.mdl'); check(`${label} applications: the payment window shows where to pay`, /Test Bank/.test(d) && /AH Test Ltd/.test(d) && /0123456789/.test(d) && /55,000/.test(d), d.slice(0, 400));
  const bad = await page.evaluate(layoutProblems); check(`${label} applications: the payment window has room`, !bad.length, bad.slice(0, 5).join(' | ')); await readable(page, '.mdl', `${label} payment window`); if (want.shots) await page.screenshot({ path: join(OUT, `pay_${label.replace(/ /g, '_')}.png`) });
  await page.click('.mdl #x'); await page.evaluate(() => window.PCgo('apps')); await page.waitForTimeout(300);
}
// V20.44: a course with a published result is completed, so it is named and cannot be ticked.
async function deferPage(page, label) {
  await page.waitForSelector('.dfr'); const t = await page.innerText('.dfr');
  check(`${label} defer: completed courses cannot be chosen`, /cannot be deferred: AutoCAD Essentials \(Beginner\), Revit Basics/.test(t) && /no ongoing course to defer/.test(t) && !(await page.$('.dfr :is(input,button)')), t);
}
async function fullResult(page, label) {
  { // V20.41: only the result and My exams; the averages, position and course record are on Home and in My courses.
    await page.waitForSelector('.frs-avg'); const t = (await page.innerText('#main')).replace(/\s+/g, ' '), all = [...t.matchAll(/average[^0-9]{0,12}(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)% average/gi)].map((m) => m[1] || m[2]);
    check(`${label} results: the average is shown once`, all.join() === '70', all.join(', ')); check(`${label} results: only the result and the exams are shown`, /My exams/.test(t) && !/courses graded|#2 of 18|Course record|Grading model/i.test(t), t.slice(-900));
  }
  const L = `${label} full result`; await page.waitForSelector('[data-frs-open]'); const t = await page.innerText('#main'); check(`${L}: is ready, with each course mark`, /Your full result is ready/.test(t) && /70%/.test(t) && /AutoCAD Essentials/.test(t) && /33\.5/.test(t), t.slice(0, 500));
  for (const [open, what, want_] of [['[data-frs-open]', 'statement', /AHR-2027-7F3A21/], ['[data-mxr-slip]', 'slip', /EXS-2027-0001/]]) {
    await page.click(open); await page.waitForSelector('.slip-host'); check(`${L} ${what}: shows the result as plain text`, want_.test(await page.innerText('.slip-host')) && !(await page.$('.ex-slip dd b')));
    { const w = await page.evaluate(() => { const h = document.querySelector('.ex-slip .hub-word'), c = (e) => getComputedStyle(e); return [h.innerText, c(h.querySelector('span')).color, c(h.querySelector('b')).color, Math.min(c(h.querySelector('span')).fontWeight, c(h.querySelector('b')).fontWeight) >= 700].join('|'); }); check(`${L} ${what}: the letterhead reads AH Student Hub in the bronze of the logo, bold`, /^AH STUDENT HUB\|rgb\(148, 95, 8\)\|rgb\(148, 95, 8\)\|true$/i.test(w) && !/AH Consult/.test(await page.innerText('.ex-slip')), w); }
    const bad = await page.evaluate(layoutProblems); check(`${L} ${what}: text has room`, !bad.length, bad.slice(0, 5).join(' | ')); await readable(page, '.slip-host', `${L} ${what} on screen`); if (want.shots) await page.screenshot({ path: join(OUT, `${L}_${what}.png`.replace(/ /g, '_')), fullPage: false });
    { const t = await page.$$eval('.ex-slip-titles > *', (e) => e.map((x) => x.textContent)); check(`${L} ${what}: the heading names the session and the programme`, t.length === 3 && t[1] === '2026/2027 Session' && t[2] === 'AH CAD Training Programs', t.join(' / ')); }
    await page.emulateMedia({ media: 'print' }); await page.waitForFunction(() => document.documentElement.dataset.ahTheme === 'light', null, { timeout: 5000 }).catch(() => {});
    if (what === 'statement') { const g = await page.evaluate(() => { const b = (q) => document.querySelector(q).getBoundingClientRect(), s = b('.ex-slip'), i = b('.frs-sign'), f = b('.frs-foot'), k = b('.frs-key'); return { off: Math.round((i.left + i.right) / 2 - (s.left + s.right) / 2), above: i.bottom <= f.top, below: i.top >= k.bottom, near: Math.round(f.top - i.bottom) }; }); check(`${L}: the signature stands in the middle, just above the closing line`, Math.abs(g.off) < 9 && g.above && g.below && g.near < 60, JSON.stringify(g)); }
    const p = await page.evaluate(() => ({ foot: !!document.querySelector('.ex-slip-foot').getClientRects().length, theme: document.documentElement.dataset.ahTheme, paper: getComputedStyle(document.querySelector('.ex-slip')).backgroundColor, rest: [...document.body.children].filter((e) => !e.matches('.slip-host') && e.getClientRects().length).length }));
    check(`${L} ${what}: prints alone on white, with its closing lines`, p.foot && p.theme === 'light' && p.paper === 'rgb(255, 255, 255)' && !p.rest, JSON.stringify(p)); await readable(page, '.ex-slip', `${L} ${what} in print`);
    { const s = await page.evaluate(() => { const slip = document.querySelector('.ex-slip'), band = slip.querySelector('.slip-band'), split = [...slip.querySelectorAll('thead th')].filter((h) => h.firstChild.nodeType === 3 && h.firstChild.length && (() => { const r = document.createRange(); r.selectNodeContents(h.firstChild); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > h.firstChild.data.trim().split(/\s+/).length; })()).map((h) => h.textContent); return { split, centred: slip.classList.contains('is-centered') && (() => { const i = slip.querySelector('.ex-slip-logo').getBoundingClientRect(), t = slip.querySelector('.hub-word').getBoundingClientRect(), p = slip.querySelector('.ex-slip-head').getBoundingClientRect(); return i.bottom <= t.top + 1 && Math.abs((i.left + i.right) / 2 - (p.left + p.right) / 2) < 3; })(), band: getComputedStyle(band).position, words: slip.innerText }; });
      check(`${L} ${what}: no heading is split, and the letterhead stands where it was saved`, !s.split.length && s.centred && s.band === 'fixed', JSON.stringify({ ...s, words: '' })); if (what === 'statement') check(`${L}: the slip has the code under the course and no working`, /CAD-B · Beginner/.test(s.words) && /Grades:/.test(s.words) && !/worked out/.test(s.words) && !(await page.$('.ex-slip td[data-l=Code]')), s.words.slice(0, 500));
      if (/laptop/.test(label)) { const sheets = ((await page.pdf({ preferCSSPageSize: true, printBackground: true })).toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length; check(`${L} ${what}: prints on one sheet`, sheets === 1, String(sheets)); } } if (want.shots) await page.screenshot({ path: join(OUT, `${L}_${what}_print.png`.replace(/ /g, '_')) });
    await page.emulateMedia({ media: null }); await page.waitForTimeout(80); await page.keyboard.press('Escape'); check(`${L} ${what}: closes with Escape and the theme returns`, !(await page.$('.slip-host')) && (await page.evaluate(() => document.documentElement.dataset.ahTheme)) === label.split(' ').at(-1));
  }
}

// V20.18: the question bank and random question sets.
async function questionBank(page, label) {
  const L = `${label} question bank`, wrote = [], onReq = (r) => { if (!['GET', 'OPTIONS'].includes(r.method()) && /rest\/v1\/portal_/.test(r.url())) wrote.push([r.method(), r.url().split('/v1/')[1], r.postDataJSON()]); }; page.on('request', onReq); page.setDefaultTimeout(8000);
  const room = async (what) => { const bad = await page.evaluate(layoutProblems); check(`${L}: ${what} fits the screen`, !bad.length, bad.slice(0, 5).join(' | ')); };
  await page.click('[data-row-open$=e4]'); await page.click('[data-tab=questions]'); await page.waitForSelector('.qd-line');
  await page.click('.xm-more > summary'); { const b = await page.locator('.xm-more-menu').boundingBox(); check(`${L}: the More menu opens inside the screen`, b.x >= 0 && b.x + b.width <= page.viewportSize().width, JSON.stringify(b)); } await page.click('.xm-more > summary');
  check(`${L}: says what each candidate gets`, /4 questions and 11 marks \(2 the same for everyone\)/.test(await page.innerText('.qd-sum')) && /From 3/.test(await page.innerText('.qd-fit')) && /11 marks for each candidate, from 5 questions/.test(await page.innerText('.xm-toolbar')), await page.innerText('.qd-sum'));
  await page.fill('.qd-line [data-r=count]', '4'); await page.press('.qd-line [data-r=count]', 'Tab'); check(`${L}: too few questions cannot be saved`, /Only 3 fit/.test(await page.innerText('.qd-fit')) && (await page.isDisabled('.qd [data-save]')));
  await page.fill('.qd-line [data-r=count]', '1'); await page.press('.qd-line [data-r=count]', 'Tab'); await page.click('.qd [data-more]'); await page.selectOption('[data-line="1"] [data-r=difficulty]', 'hard'); await axeClean(page, '.qd', L + ' random questions'); await readable(page, '.qd', L + ' random questions'); await room('random questions'); if (want.shots) await page.screenshot({ path: join(OUT, L.replace(/ /g, '_') + '_random.png'), fullPage: true });
  await page.click('.qd [data-save]'); await page.waitForTimeout(300); check(`${L}: the random set is saved`, JSON.stringify(wrote.at(-1)?.[2]) === '{"draw":[{"topic":"Walls","difficulty":null,"count":1},{"topic":null,"difficulty":"hard","count":1}]}', JSON.stringify(wrote.at(-1)));
  await page.click('[data-frombank]'); await page.waitForSelector('.qb-q'); check(`${L}: questions already in the exam cannot be added twice`, (await page.isDisabled('[data-b=b1] [data-pick]')) && /Explain <i>scale<\/i>/.test(await page.innerText('.qb-list')));
  await page.selectOption('.qb-bar [data-topic]', 'Walls'); check(`${L}: a topic narrows the list`, (await page.$$('.qb-q')).length === 2); await page.click('[data-allshown]'); await axeClean(page, '.qb-box', L); await readable(page, '.qb-box', L); await room('the list'); if (want.shots) await page.screenshot({ path: join(OUT, L.replace(/ /g, '_') + '.png') });
  await page.click('.qb-tools [data-add]'); await page.waitForSelector('.qb-box', { state: 'detached' }); const row = wrote.at(-1)?.[2]; check(`${L}: the chosen question is copied into the exam`, row?.length === 1 && row[0].bank_id === 'b7' && row[0].position === 6 && row[0].difficulty === 'hard', JSON.stringify(row));
  await page.waitForSelector('[data-tobank]'); await page.click('[data-tobank]'); await page.waitForTimeout(400); check(`${L}: an exam's questions go to the bank once each`, /portal_question_bank/.test(wrote.at(-1)?.[1]) && wrote.at(-1)[2].length === 5 && !('exam_id' in wrote.at(-1)[2][0]));
  if (await page.isVisible('[data-back]')) await page.click('[data-back]');
  if (await page.isVisible('[data-bank]')) { await page.click('[data-bank]'); await page.waitForSelector('.qb-q'); await page.click('[data-b=b7] [data-edit]'); await page.waitForSelector('.qb-q form'); check(`${L}: a bank question opens for editing`, (await page.inputValue('.qb-q form [name=topic]')) === 'Walls' && !(await page.$('.qb-q form [name=required]'))); await axeClean(page, '.qb-box', L + ' form'); await room('the form'); if (want.shots) await page.screenshot({ path: join(OUT, L.replace(/ /g, '_') + '_form.png') }); await page.click('.qb-q form [data-cancel]'); await page.keyboard.press('Escape'); check(`${L}: closes with Escape`, !(await page.$('.qb-box'))); }
  // V20.19: the question report, with invented answers from nine candidates.
  await page.evaluate(() => { const Q = ['Which line is a wall?', 'Which scale fits a site plan of a large estate with many blocks?'].map((prompt, i) => ({ id: 'q' + i, kind: 'single', prompt, options: ['1:100 for the first floor and every section', '1:500', '1:5'], correct: [i], marks: 2 }));
    AHExamReport.open({ questions: Q, kinds: { single: 'One answer' }, esc: (x) => String(x).replace(/</g, '&lt;'), csv() {}, attempts: Array.from({ length: 9 }, (_, i) => ({ status: 'graded', final_score: 9 - i, max_score: 10, answers: { q0: i < 6 ? 0 : 1, q1: 0 }, auto_scores: { q0: i < 6 ? 2 : 0, q1: 0 } })) }); });
  await page.waitForSelector('.qr-q'); check(`${L}: the report finds a wrong answer key`, /Check the answer key/.test(await page.innerText('.qr-q:nth-child(2)')) && /Good/.test(await page.innerText('.qr-q:nth-child(1)')));
  await axeClean(page, '.qb-box', L + ' report'); await readable(page, '.qb-box', L + ' report'); await room('the report'); if (want.shots) await page.screenshot({ path: join(OUT, L.replace(/ /g, '_') + '_report.png') }); await page.click('.qb-box [data-x]');
  page.off('request', onReq); page.setDefaultTimeout(30000);
}
// V20.17: the exam hall: start code, attendance with a seat, the second-computer alert and the printed list.
async function examHall(page, label) {
  const L = `${label} exam hall`, text = () => page.innerText('#examPortalRoot'); resetHall(); page.setDefaultTimeout(8000); if (await page.isVisible('[data-back]')) await page.click('[data-back]');
  await page.click('[data-row-open$=e3]'); await page.click('[data-tab=hall]'); await page.waitForSelector('.xh-list'); const row = (n) => `[data-c=h${n}]`;
  check(`${L}: shows who is writing, offline, waiting and finished`, /3 of 4 present/.test(await text()) && /Writing/.test(await page.innerText(row(1))) && /last seen 6 min ago/.test(await page.innerText(row(2))) && /Eze <b>Ngozi<\/b>/.test(await page.innerText(row(2))) && /Not started/.test(await page.innerText(row(3))) && /Finished/.test(await page.innerText(row(4))), (await text()).slice(0, 600));
  await page.click('[data-code="1"]'); await page.waitForSelector('.xh-digits'); check(`${L}: the start code is large and readable`, (await page.innerText('.xh-digits')) === '731 046');
  await page.click(row(3) + ' [data-att=present]'); await page.waitForSelector(row(3) + ' [data-att=present][aria-pressed=true]'); await page.fill(row(3) + ' [data-seat]', 'B12'); await page.press(row(3) + ' [data-seat]', 'Tab'); await page.waitForTimeout(250);
  check(`${L}: check-in keeps the seat`, /4 of 4 present/.test(await text()) && (await page.inputValue(row(3) + ' [data-seat]')) === 'B12');
  await axeClean(page, '#examPortalRoot', L); await readable(page, '#examPortalRoot', L); check(`${L}: buttons are easy to tap`, !/phone/.test(label) || !(await smallButtons(page, '#examPortalRoot'))); { const bad = await page.evaluate(layoutProblems); check(`${L}: fits the screen`, !bad.length, bad.slice(0, 5).join(' | ')); }
  if (want.shots) await page.screenshot({ path: join(OUT, L.replace(/ /g, '_') + '.png'), fullPage: true });
  await page.click('[data-device]'); await page.waitForSelector('[data-device]', { state: 'detached' }); await page.click('[data-f=writing]'); check(`${L}: the filter lists only those writing`, (await page.$$('.xh-list [data-c]')).length === 2); await page.click('[data-f=""]');
  await page.evaluate(() => { window.print = () => {}; }); await page.click('[data-print]'); await page.emulateMedia({ media: 'print' }); const p = await page.evaluate(() => ({ rows: document.querySelectorAll('.xh-print tbody tr').length, rest: [...document.body.children].filter((e) => !e.matches('.xh-print') && e.getClientRects().length).length, ink: getComputedStyle(document.querySelector('.xh-print td')).color }));
  check(`${L}: the attendance list prints alone in black`, p.rows === 4 && !p.rest && p.ink === 'rgb(0, 0, 0)', JSON.stringify(p)); await page.emulateMedia({ media: null }); await page.evaluate(() => window.dispatchEvent(new Event('afterprint'))); check(`${L}: and is put away after printing`, !(await page.$('.xh-print')));
  if (await page.isVisible('[data-back]')) await page.click('[data-back]'); resetHall(); page.setDefaultTimeout(30000);
}
// V20.12: marks for a paper exam: type, mark absent, upload a file, then publish with a warning about anyone left out.
async function paperMarks(page, label) {
  const L = `${label} paper marks`, main = () => page.innerText('#examPortalRoot'); resetMarks(); const talk = []; const onDialog = (d) => { talk.push(d.message()); d.accept(); }; page.on('dialog', onDialog);
  page.setDefaultTimeout(8000); await page.click('[data-row-open$=e2]'); await page.waitForSelector('[name=exam_mode]'); const shown = () => page.evaluate(() => ['paper_total', 'require_camera', 'retakes_allowed'].map((n) => +!!document.querySelector(`[name=${n}]`).getClientRects().length).join(''));
  const online = await shown(); await page.selectOption('[name=exam_mode]', 'practical'); check(`${L}: only the settings that apply are shown`, online === '011' && (await shown()) === '100', online + ' ' + (await shown())); await page.fill('[name=title]', 'New practical exam'); await page.click('[data-details] [type=submit]'); await page.waitForSelector('.toast.e'); check(`${L}: a paper or practical exam needs its total`, /total marks/.test(await page.innerText('.toast.e'))); await readable(page, '#examPortalRoot', L + ' settings');
  if (await page.isVisible('[data-back]')) await page.click('[data-back]'); await page.waitForSelector('[data-row-open$=e1]'); await page.click('[data-row-open$=e1]');
  await page.waitForSelector('[data-tab=submissions]'); await page.click('[data-tab=submissions]'); await page.waitForSelector('[data-paper]'); await page.click('[data-paper]'); await page.waitForSelector('.pm-box');
  check(`${L}: lists every candidate as plain text`, /Eze <b>Ngozi<\/b>/.test(await page.innerText('.pm-box')) && (await page.$$('[data-pm]')).length === 3); check(`${L}: buttons are easy to tap`, !(await smallButtons(page, '.pm-box'))); await axeClean(page, '.pm-box', L); await readable(page, '.pm-box', L); { const bad = await page.evaluate(layoutProblems); check(`${L}: fits the screen`, !bad.length, bad.slice(0, 5).join(' | ')); }
  if (want.shots) await page.screenshot({ path: join(OUT, L.replace(/ /g, '_') + '.png') });
  const [file] = await Promise.all([page.waitForEvent('download'), page.click('[data-pm-template]')]), rows = await page.evaluate(async (b) => (await window.readXlsxFile(new File([Uint8Array.from(b)], 't.xlsx'))).map((r) => r.join('|')), [...readFileSync(await file.path())]);
  check(`${L}: the template is filled in`, rows.length === 4 && rows[0] === 'Student ID|Student Name|Mark|Feedback' && /^AHS-2027-001\|Ada Student\|41/.test(rows[1]), JSON.stringify(rows));
  await page.setInputFiles('[data-pm-input]', { name: 'm.csv', mimeType: 'text/csv', buffer: Buffer.from('Student ID,Student Name,Mark,Feedback\nAHS-2027-001,Ada Student,45,\nAHS-2027-002,Wrong Name,30,\nNOPE,X,10,\nAHS-2027-003,Musa Ali,,') }); await page.waitForSelector('.cr-box [data-pm-ok]');
  const t = await page.innerText('.cr-box'), go = () => page.innerText('[data-pm-go]'), before = await go(); await axeClean(page, '.cr-box', L + ' check'); await readable(page, '.cr-box', L + ' check'); if (want.shots) await page.screenshot({ path: join(OUT, L.replace(/ /g, '_') + '_check.png') }); await page.click('.cr-box .cr-tick');
  check(`${L}: a file is checked first, and another name needs a tick`, /1 to fix/.test(t) && /was 41/.test(t) && /1 row without a mark/.test(t) && before === 'Save 1 mark' && (await go()) === 'Save 2 marks', before + ' ' + t.slice(0, 300)); await page.click('.cr-box [data-pm-x]');
  await page.fill('[data-pm]:nth-child(2) [data-pm-mark]', '99'); await page.click('[data-pm-save]'); await page.waitForSelector('.pm-box .cr-why:not([hidden])'); check(`${L}: a mark over the total is refused beside the name`, /0 to 60/.test(await page.innerText('.pm-box .cr-why:not([hidden])')));
  await page.fill('[data-pm]:nth-child(2) [data-pm-mark]', '37.5'); await page.click('[data-pm-save]'); await page.waitForSelector('.pm-box', { state: 'detached' }); await page.waitForFunction(() => /37\.5/.test(document.querySelector('#examPortalRoot').innerText)); talk.length = 0;
  await page.click('[data-publish="1"]'); await page.waitForTimeout(400); check(`${L}: finishing names anyone without a mark`, /1 candidate has no mark yet[\s\S]*Musa Ali/.test(talk[0] || ''), talk.join(' / ')); await page.waitForSelector('[data-publish="0"]'); await readable(page, '#examPortalRoot', L + ' submissions');
  await page.click('[data-publish="0"]'); await page.waitForSelector('[data-publish="1"]'); check(`${L}: marks and wording are shown`, /Paper exam/.test(await main())); page.off('dialog', onDialog); resetMarks(); page.setDefaultTimeout(30000); await page.waitForTimeout(3600);
}

for (const key of want.portals) {
  const portal = PORTALS[key], s = session(portal.user), seen = new Set();
  for (const theme of want.themes) for (const wname of want.widths) {
    const ctx = await browser.newContext({ viewport: { width: WIDTHS[wname].width, height: WIDTHS[wname].height }, isMobile: !!WIDTHS[wname].isMobile, hasTouch: !!WIDTHS[wname].hasTouch, reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: theme });
    await ctx.addInitScript(([k, v, t]) => { try { localStorage.setItem(k, v); localStorage.setItem('ahct_appearance', JSON.stringify({ v: { theme: t } })); } catch (_) { /* storage blocked */ } }, ['sb-mock-auth-token', s.value, theme]);
    await ctx.route('**/js/config.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: `window.APP_ENV='local';window.APPLY_CONFIG={SUPABASE_URL:'${MOCK}',SUPABASE_ANON_KEY:'anon-test-key',ENV:'local',LIVE_DATA:false};` }));
    await ctx.route(MOCK + '/**', (r) => mockSupabase(r, portal, s, seen));
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => (r.request().url().startsWith(MOCK) ? r.fallback() : r.abort()));
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|Connecting to 'https:\/\/fonts\.googleapis|net::ERR_FAILED|ERR_BLOCKED|WebSocket connection to 'wss:\/\/mock\.supabase\.co/.test(m.text())) errors.push(m.text()); });
    await page.goto(base + portal.path, { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelectorAll('[data-v]').length > 0, null, { timeout: 15000 }).catch(() => {});
    const label = `${key} ${wname} ${theme}`;
    if (!(await page.evaluate(() => document.querySelectorAll('[data-v]').length > 0))) { check(label + ': portal opens', false, (await page.evaluate(() => (document.querySelector('#gate:not([hidden])') || document.querySelector('#root') || document.body).innerText).catch(() => '')).slice(0, 200) + ' @' + page.url() + ' ' + errors.join('; ')); await ctx.close(); continue; }
    // Start from the menu; on the admin dashboard also follow every hub card (V20.3) to its page.
    const views = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-v]')].filter((b) => b.getAttribute('aria-disabled') !== 'true').map((b) => b.dataset.v))]);
    if (process.env.VIEWS) views.splice(0, views.length, ...list(process.env.VIEWS, [])); // only some pages, while working on them
    let tried = false;
    if (theme === 'dark') await darkPieces(page, label, check);
    // V20.36: CRAWL=1 opens every tab, list and window of a page and reads the colours of the words, nothing else.
    if (process.env.CRAWL) {
      const go = (id) => async () => { for (const x of [HOME[key] === id ? views.find((y) => y !== id) || 'none' : HOME[key], id]) { await page.evaluate((x) => { if (typeof window.PCgo === 'function') return window.PCgo(x); history.pushState({ v: x }, '', '#' + x); dispatchEvent(new PopStateEvent('popstate', { state: { v: x } })); }, x); await page.waitForTimeout(60); } await page.waitForTimeout(200); await page.waitForFunction(() => { const m = document.querySelector('#main,main,#root'); return m && !/Loading/.test(m.innerText) && m.querySelector('h1'); }, null, { timeout: 4000 }).catch(() => {}); await page.waitForTimeout(150); };
      for (const v of views) console.log(`  ${label} ${v}: ${await darkCrawl(page, { label, view: v, open: go(v), check, cap: Number(process.env.CAP) || 45, shot: want.shots && ((n) => page.screenshot({ path: join(OUT, 'dark_' + n.replace(/\W+/g, '_') + '.png') })) })} places read`);
      await ctx.close(); continue;
    }
    for (let vi = 0; vi < views.length; vi++) {
      const v = views[vi];
      errors.length = 0;
      // Portals use PCgo(); the admin dashboard follows the #page address (popstate).
      await page.evaluate((id) => { if (typeof window.PCgo === 'function') return window.PCgo(id); history.pushState({ v: id }, '', '#' + id); dispatchEvent(new PopStateEvent('popstate', { state: { v: id } })); }, v);
      await page.waitForTimeout(350);
      // Some pages (Exam Portal) draw their heading once their data arrives; on a busy computer that can take
      // longer than the pause above. A page that never shows a heading still fails the check below.
      await page.waitForFunction(() => [...document.querySelectorAll('#root h1, main h1, #main h1')].some((h) => h.getClientRects().length), null, { timeout: 5000 }).catch(() => {});
      const m = await page.evaluate(() => ({ overflow: document.documentElement.scrollWidth - window.innerWidth, h1: [...document.querySelectorAll('#root h1, main h1, #main h1')].filter((h) => h.getClientRects().length).length, theme: document.documentElement.getAttribute('data-ah-theme') }));
      check(`${label} ${v}: no sideways scrolling`, m.overflow <= 1, m.overflow + 'px');
      check(`${label} ${v}: has a page heading`, m.h1 >= 1);
      { const bad = await page.evaluate(layoutProblems); check(`${label} ${v}: text and buttons have room`, !bad.length, bad.slice(0, 6).join(' | ')); }
      { const f = await page.evaluate(() => { const n = document.querySelector('.dash-footer-links'); if (!n) return null; const c = getComputedStyle(n), box = c.backgroundColor !== 'rgba(0, 0, 0, 0)', r = [...n.querySelectorAll('a')].map((a) => a.getBoundingClientRect()); return { box, line: parseFloat(c.borderLeftWidth) + parseFloat(c.borderRightWidth), rows: new Set(r.map((x) => Math.round(x.top))).size, off: Math.abs((Math.min(...r.map((x) => x.left)) + Math.max(...r.map((x) => x.right))) / 2 - innerWidth / 2) }; }); if (f) check(`${label} ${v}: footer links sit on one row without a box${wname === 'phone' ? ', centred' : ''}`, !f.box && !f.line && f.rows === 1 && (wname !== 'phone' || f.off < 12), JSON.stringify(f)); }
      if (key === 'tutor' && v === 'dash') { const o = await page.evaluate(() => { const y = (t) => { const h = [...document.querySelectorAll('main h3')].find((x) => x.textContent === t); return h ? h.getBoundingClientRect().top : NaN; }; return [y('Needs attention'), y('Coming up'), document.querySelector('main .cards').getBoundingClientRect().top]; }); check(`${label}: attention and what is coming up come before the numbers`, o[0] < o[2] && o[1] < o[2], o.map(Math.round).join()); }
      if (key === 'hr' && v === 'home') { const t = await page.innerText('main'); check(`${label}: home lists what needs HR today`, /1 new application to review/.test(t) && /1 vacancy closes within 7 days: CAD Instructor/.test(t) && /1 open vacancy is not published yet: Site Architect/.test(t) && /past the closing date but still marked open: Office Assistant/.test(t) && /Safety refresher/.test(t) && !/Team lunch/.test(t), t.replace(/\s+/g, ' ').slice(0, 400)); await page.click('[data-hr-go="applications"]'); await page.waitForTimeout(250); check(`${label}: a to-do button opens its page`, /Job applications/.test(await page.innerText('main h1'))); await page.evaluate(() => window.PCgo && window.PCgo('home')); await page.waitForTimeout(250); }
      if (key === 'admin' && v === 'courses') { const o = await page.evaluate(() => ({ list: document.querySelector('.sc-courses').getBoundingClientRect().top, form: document.querySelector('#regCourse').getBoundingClientRect().top, open: document.querySelector('#regCourse').open, row: document.querySelector('.sc-courses tbody tr').offsetHeight })); check(`${label}: the course list comes before the closed registration form`, o.list < o.form && !o.open, JSON.stringify(o)); if (wname === 'phone') check(`${label}: a course card is short`, o.row < 190, o.row + 'px'); await page.click('#regOpen'); check(`${label}: Register new course opens the form`, await page.isVisible('#courseName')); }
      if (key === 'admin' && v === 'apps') { const phone = wname === 'phone', row = await page.evaluate(() => document.querySelector('.sc-apps tbody tr').offsetHeight); check(`${label}: filters wait behind a button on phones only`, (await page.isVisible('#fs')) !== phone && (await page.isVisible('#fToggle')) === phone); if (phone) { check(`${label}: a record card is short`, row < 130, row + 'px'); await page.click('#fToggle'); check(`${label}: the button shows the filters`, await page.isVisible('#fs')); check(`${label}: bulk actions wait for a tick`, !(await page.isVisible('#bulkAction'))); await page.click('.app-check'); check(`${label}: and appear after one`, await page.isVisible('#bulkAction')); await page.click('.app-check'); } }
      if (staffHome[key] === v) await myDetails(page, label);
      if (key === 'admin' && v === 'integrations') { await heldEmails(page, label); await emailSender(page, label); await emailDesignRoom(page, label); await whatsappRoom(page, label); }
      if (key === 'admin' && v === 'apps') await studentList(page, label);
      if (key === 'admin' && v === 'documents') await certificates(page, label);
      if (key === 'admin' && v === 'apps') { await page.evaluate(() => document.querySelector('#main tr.cl').click()); await page.waitForSelector('.mdl .kv'); const kv = await page.innerText('.mdl .kv'); check(`${label}: the record shows answers to added questions`, /How did you hear about us\?/i.test(kv) && /Facebook/.test(kv), kv.slice(0, 200)); await page.click('.mdl #cl'); }
      if (key === 'admin' && v === 'appQuestions') await questionEditor(page, label, portal);
      if (key === 'admin' && v === 'health') await systemAlerts(page, label);
      if (key === 'admin' && v === 'backups') await backup(page, label);
      if (key === 'admin' && v === 'area-settings') await settingsCards(page, label);
      if (key === 'admin' && v === 'records') await recordKeeping(page, label);
      if (key === 'admin' && v === 'intakes') await startDates(page, label);
      if (key === 'admin' && v === 'payments') { await feesOwed(page, label); await testMoney(page, label); }
      if (key === 'admin' && v === 'addStudent') await addStudent(page, label);
      if (key === 'student' && v === 'assignments') { const t = await page.innerText('main'); check(`${label} assignments: past due work is closed unless late work is allowed`, /Site survey[\s\S]*Past due[\s\S]*Ask your tutor if late work can be accepted/.test(t) && /Submitted late/.test(t) && !(await page.$('[data-open=as2]')) && !!(await page.$('[data-open=as3]')), t.slice(0, 300)); }
      if (key === 'admin' && v === 'results') { await packageMarks(page, label); await courseResults(page, label); resetResults(); await fiveMarks(page, label, key); await page.waitForTimeout(300); if (await page.$('[data-cr-fix]')) await wrongMarks(page, `${label} results`, '[data-cr-fix]'); else check(`${label} results: Clear or move is offered`, false); }
      if (key === 'officer' && v === 'results') { lookAsOfficer(true); await page.evaluate(() => document.querySelector('#crCourse').dispatchEvent(new Event('change'))); await page.waitForSelector('#crApprove'); check(`${label} results: approving is offered, teaching pages are not`, !(await page.$('.as-bar')) && !!(await page.$('[data-cr-back]'))); lookAsOfficer(false); }
      if (key === 'admin' && v === 'attendance') { await page.click('[data-reg]'); await page.waitForSelector('[data-save]'); const bad = await page.evaluate(layoutProblems); check(`${label} attendance: an administrator takes a register, and it has room`, /Ada Student/.test(await page.innerText('#attRoot')) && !bad.length, bad.slice(0, 4).join(' | ')); await page.click('[data-st] [data-v="late"]'); await page.click('[data-save]'); await page.waitForSelector('.toast'); check(`${label} attendance: the register is saved`, /Register saved for 1 student/.test(await page.innerText('.toast'))); await page.click('[data-back]'); }
      if (key === 'admin' && v === 'docTemplates') await documentsPage(page, label);
      if (key === 'admin' && (v === 'apps' || v === 'students')) await studentLists(page, label, v);
      if (key === 'admin' && v === 'calendar') await calendarFirst(page, label);
      if (key === 'admin' && v === 'signatures') await signing(page, label, v);
      if (key === 'tutor' && v === 'grades' && (await page.$('[data-fix]'))) await wrongMarks(page, `${label} grades`, '[data-fix]');
      if (key === 'tutor' && v === 'grades') await fiveMarks(page, label, key);
      if (key === 'student' && v === 'results') { await fiveMarks(page, label, key); pdfAsked.length = 0; }
      if (key === 'admin' && v === 'grading') await gradingRules(page, label);
      if (key === 'admin' && v === 'bulkImport') await registerMany(page, label);
      if (key === 'student' && v === 'profile') { await changeDetails(page, label); await ownData(page, label); }
      if (key !== 'student' && v === 'profileChanges') await studentChanges(page, label, key);
      if (key === 'student' && v === 'home') await studentHome(page, label);
      if (key === 'student' && v === 'documents') await studentDocuments(page, label);
      if ((key === 'admin' || key === 'finance') && v === 'documents') await staffDocuments(page, label, key);
      if (key === 'student' && v === 'apps') await studentApps(page, label);
      if (key === 'student' && v === 'tutors') { const t = await page.innerText('#main'); check(`${label} tutors: a tutor of two courses has one card, and a rating names the course`, (t.match(/Tunde Tutor/g) || []).length === 1 && (await page.$$('.item[data-t]')).length === 1 && (await page.$$('.item[data-t] select option')).length === 2 && /AutoCAD Essentials[\s\S]*Revit Basics/.test(t), t.slice(0, 500)); }
      if (key === 'student' && v === 'defer') await deferPage(page, label);
      if (key === 'student' && v === 'results') await fullResult(page, label);
      if (key === 'student' && v === 'courses') await packageStudent(page, label);
      if (key === 'tutor' && v === 'grades') { await packageStaff(page, label, '[data-pack]'); await page.click('[data-pk-close]'); await page.waitForTimeout(300); }
      if (key === 'tutor' && v === 'xportal') { await paperMarks(page, label); await examHall(page, label); await questionBank(page, label); }
      await readable(page, 'body', `${label} ${v}`, theme === 'dark' ? 7 : 6);
      if (v === HOME[key]) { const c = await page.evaluate(() => { const h = [...document.querySelectorAll('#main h3')].find((x) => x.textContent === 'Coming up'), b = h?.parentNode, k = document.querySelector('#main .cards'); return { t: b?.querySelector('.cal-notes')?.innerText || b?.innerText || '', first: !!b && (!k || b.getBoundingClientRect().top < k.getBoundingClientRect().top), strip: !!document.querySelector('.cal-bar') }; });
        check(`${label} ${v}: Coming up is first and shows only the dates of this role`, c.first && !c.strip && CAL_FOR[key].test(c.t) && !CAL_NOT[key].test(c.t), JSON.stringify(c)); }
      check(`${label} ${v}: no script errors`, errors.length === 0, errors.slice(0, 3).join('; '));
      if (wname === 'phone' || want.widths.length === 1) {
        check(`${label} ${v}: ${theme} theme applied`, m.theme === theme, String(m.theme));
        const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('[role=status][style*="position:fixed"]').analyze();
        for (const x of axe.violations.filter((x) => x.impact === 'critical' || x.impact === 'serious')) {
          const id = `${key} ${theme}: ${x.id}`, where = findings.get(id) || { help: x.help, views: new Set(), sample: (x.nodes[0]?.target?.join(' ') || '') + ' ' + (x.nodes[0]?.any?.[0]?.message || '') };
          where.views.add(v); findings.set(id, where);
          if (process.env.AXE_DETAIL) for (const n of x.nodes.slice(0, Number(process.env.AXE_DETAIL) > 1 ? 999 : 6)) console.log(`    ${x.id} [${v}] ${n.target.join(' ')} :: ${(n.any[0] || n.all[0] || n.none[0] || {}).message || ''}`.slice(0, 300));
        }
      }
      if (want.shots) { await page.evaluate(() => { document.activeElement?.blur?.(); scrollTo(0, 0); }); await page.waitForTimeout(150); }
      if (want.shots) await page.screenshot({ path: join(OUT, `${key}_${v}_${wname}_${theme}.png`), fullPage: wname === 'phone' });
      const hash = await page.evaluate(() => location.hash);
      check(`${label} ${v}: opens at its own address`, hash === '#' + v, hash);
      const cards = await page.evaluate(() => [...document.querySelectorAll('#main [data-hub-go]')].map((a) => [a.dataset.hubGo, a.querySelector('.hub-card-title').firstChild.textContent]));
      for (const c of [...cards.map((x) => x[0]), ...(await page.$$eval('nav.doc-tabs [data-crumb]', (l) => l.map((a) => a.dataset.crumb)))]) if (!views.includes(c)) views.push(c);
      if (cards.length && !tried && wname === want.widths[0]) { // a real click on a card, then the trail link back
        tried = true;
        await page.click(`#main [data-hub-go="${cards[0][0]}"]`); await page.waitForTimeout(300);
        const after = await page.evaluate(() => ({ hash: location.hash, h1: document.querySelector('#main h1')?.textContent.trim(), back: document.querySelector('#main .crumbs a[data-crumb^="area-"]')?.dataset.crumb }));
        check(`${label} ${v}: a card opens its page`, after.hash === '#' + cards[0][0] && after.h1 === cards[0][1], JSON.stringify(after));
        check(`${label} ${v}: the trail links back to the area`, after.back === v, String(after.back));
        if (after.back) { await page.click('#main .crumbs a[data-crumb^="area-"]'); await page.waitForTimeout(300); check(`${label}: the trail link returns to the area`, (await page.evaluate(() => location.hash)) === '#' + v); }
      }
    }
    if (key === 'admin' && wname === want.widths[0]) { // Find a page searches every page, not only the 7 areas
      if (wname !== 'laptop') await page.click('#burger', { timeout: 3000 }).catch(() => {});
      await page.fill('#navFind', 'gallery'); await page.waitForTimeout(150);
      const found = await page.evaluate(() => [...document.querySelectorAll('#navFindResults [data-find]')].map((b) => b.dataset.find));
      check(`${label}: Find a page lists a page inside an area`, found.includes('media'), found.join(','));
      await page.press('#navFind', 'Enter'); await page.waitForTimeout(300);
      check(`${label}: Enter opens the first match`, (await page.evaluate(() => location.hash)) === '#media');
      if (wname !== 'laptop') { check(`${label}: the menu closes after opening a page`, await page.evaluate(() => !document.getElementById('nav').classList.contains('open'))); await page.click('#burger', { timeout: 3000 }).catch(() => {}); }
      await page.fill('#navFind', 'zzzz'); await page.waitForTimeout(150);
      check(`${label}: Find a page says when nothing matches`, await page.evaluate(() => !document.getElementById('navFindNone').hidden));
    }
    if (theme === want.themes[0]) await homeCards(page, key, label, errors);
    const pages = views.filter((v) => !v.startsWith('area-'));
    if (key === 'admin') check(`${label}: every admin page is reachable from the menu and cards`, pages.length === 36, pages.length + ' pages');
    if (key === 'hr') check(`${label}: every HR page is reachable from the menu`, pages.length === 10, pages.length + " pages: " + pages.join());
    if (key === 'tutor') check(`${label}: every tutor page is reachable from the menu and cards`, pages.length === 11, pages.length + ' pages');
    if (key === 'student') check(`${label}: every student page is reachable from the menu and cards`, pages.length === 16, pages.length + ' pages');
    if (key === 'finance' || key === 'officer') check(`${label}: no administrator-only page is offered`, !pages.some((v) => ADMIN_ONLY.includes(v)), pages.filter((v) => ADMIN_ONLY.includes(v)).join(', '));
    console.log(`  ${label}: ${pages.length} pages and ${views.length - pages.length} hubs checked`);
    await ctx.close();
  }
}
// V20.23: speed limits. How many times a portal asks the server, and for how many files, from opening until it is quiet.
const QUIET = { student: [16, 14], tutor: [22, 20], admin: [36, 20], hr: [28, 16] };
if ((!process.env.VIEWS || process.env.VIEWS === 'speed') && process.env.JOINED !== '0') for (const key of want.portals.filter((k) => QUIET[k])) {
  const portal = PORTALS[key], s = session(portal.user), ctx = await browser.newContext({ viewport: WIDTHS.phone, serviceWorkers: 'block' }), api = [], own = []; let silent = 0;
  await ctx.addInitScript(([k, v]) => { try { localStorage.setItem(k, v); } catch (_) { /* storage blocked */ } }, ['sb-mock-auth-token', s.value]);
  await ctx.route('**/js/config.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: `window.APP_ENV='local';window.APPLY_CONFIG={SUPABASE_URL:'${MOCK}',SUPABASE_ANON_KEY:'anon-test-key',ENV:'local',LIVE_DATA:false};` }));
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => (r.request().url().startsWith(MOCK) ? (silent ? new Promise((done) => setTimeout(done, silent)) : Promise.resolve()).then(() => mockSupabase(r, portal, s, new Set())).catch(() => {}) : r.abort()));
  const page = await ctx.newPage(); page.on('request', (r) => { const u = r.url(); if (u.startsWith(MOCK) && r.method() !== 'OPTIONS') api.push(new URL(u).pathname.split('/').pop()); else if (u.startsWith(base) && /\.(js|css)/.test(u)) own.push(new URL(u).pathname); });
  await page.goto(base + portal.path); await page.waitForSelector('main h1'); const early = own.length; await page.waitForTimeout(6000);
  const twice = [...new Set(api.filter((x, i) => api.indexOf(x) !== i))]; console.log(`  ${key}: ${early} files to open, ${api.length} server requests until quiet; asked more than once: ${twice.join(', ') || 'none'}`);
  check(`${key}: opens with few files`, own.length <= QUIET[key][1] && !own.slice(0, early).some((u) => /exam-manager|read-excel/.test(u)), own.join(' ')); check(`${key}: asks the server only for what it needs`, api.length <= QUIET[key][0], `${api.length} requests: ${api.join(' ')}`);
  // V20.46: opened again in the same tab, the page shows while the server is still silent, and asks for each thing once.
  api.length = 0; silent = 5000; await page.reload({ waitUntil: 'commit' }); const shown = await page.waitForSelector('main h1', { timeout: 4500 }).then(() => true, () => false); await page.waitForTimeout(9000);
  check(`${key}: opens again from the saved copy`, shown && await page.isVisible('main h1')); check(`${key}: opening again asks for nothing twice`, api.length <= QUIET[key][0] + 2, `${api.length} requests: ${api.join(' ')}`); silent = 0;
  // A staff account closed meanwhile does not stay open on its saved copy.
  const row = key !== 'student' && (portal.tables.staff || []).find((x) => x.id === portal.user.id);
  if (row) { const was = row.status; row.status = 'suspended'; await page.reload({ waitUntil: 'commit' }); const out = await page.waitForFunction(() => /staff-login/.test(location.pathname) || /available to approved staff/.test(document.body?.innerText || ''), null, { timeout: 15000 }).then(() => true, () => false); row.status = was; check(`${key}: a closed account is sent out`, out, page.url()); }
  await ctx.close();
}
// V20.12: the first sign-in. The portal must open once and stay, or stop on the results page: never go back and forth.
if (want.portals.includes('student')) for (const [what, enter, end] of [['a new student', true, '/portal'], ['someone not admitted yet', false, '/apply']]) {
  const s = session(users.student), ctx = await browser.newContext({ viewport: WIDTHS.phone, serviceWorkers: 'block' }), seen = new Set(), visits = [], rpc = { ...studentRpc, student_portal_access: false, student_portal_enter: enter, my_full_result: HELD_RESULT };
  await ctx.addInitScript(([k, v]) => { try { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } } catch (_) { /* storage blocked */ } }, ['sb-mock-auth-token', s.value]);
  await ctx.route('**/js/config.js', (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: `window.APP_ENV='local';window.APPLY_CONFIG={SUPABASE_URL:'${MOCK}',SUPABASE_ANON_KEY:'anon-test-key',ENV:'local',LIVE_DATA:false};` }));
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => (r.request().url().startsWith(MOCK) ? mockSupabase(r, { rpc, tables: { courses: [], intakes: [] } }, s, seen) : r.abort()));
  const page = await ctx.newPage(); page.on('framenavigated', (f) => { if (f === page.mainFrame()) visits.push(new URL(f.url()).pathname); });
  await page.goto(base + '/portal#results'); await page.waitForTimeout(5000); const at = new URL(page.url()).pathname, loads = visits.length; await page.waitForTimeout(1500);
  check(`first sign-in, ${what}: settles on one page`, at === end && visits.length === loads && new Set(visits.filter((x, i) => x !== visits[i - 1])).size === visits.filter((x, i) => x !== visits[i - 1]).length, visits.join(' > '));
  check(`first sign-in, ${what}: the loading screen goes and the result state shows`, !(await page.$('.ah-loader')) && /not ready yet/.test(await page.innerText('body')), (await page.innerText("body")).slice(0, 200)); if (want.shots) await page.screenshot({ path: join(OUT, 'first_' + (enter ? 'student' : 'waiting') + '.png') }); await ctx.close();
}
for (const [id, f] of findings) check(`accessibility ${id}`, false, `${f.help} (${[...f.views].join(', ')}) e.g. ${f.sample}`);
await browser.close(); server.close();
console.log(failures ? `\n${failures} of ${checks} portal check(s) failed` : `\nAll ${checks} portal checks passed`);
process.exit(failures ? 1 : 0);
