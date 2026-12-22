#!/usr/bin/env node
/**
 * V20.4 real-browser checks of the two student application forms on invented data: the full page (/apply) and the
 * "Apply now" window on the Student Hub. No real project, account or payment is touched: every Supabase request is
 * answered here. Phone, tablet and laptop widths, light and dark themes, with accessibility checks (axe-core, WCAG 2 A/AA).
 * Run: npm run test:forms     Options: WIDTHS=phone  THEMES=dark  SHOTS=1 (pictures go to tests/browser/out/forms/)
 */
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';

const HERE = fileURLToPath(new URL('.', import.meta.url)), FRONT = join(HERE, '..', '..', 'frontend'), OUT = join(HERE, 'out', 'forms'), MOCK = 'https://mock.supabase.co';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const WIDTHS = { phone: { width: 375, height: 812 }, tablet: { width: 820, height: 1180 }, laptop: { width: 1366, height: 800 } };
const list = (v, all) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : all), widths = list(process.env.WIDTHS, Object.keys(WIDTHS)), themes = list(process.env.THEMES, ['light', 'dark']), shots = process.env.SHOTS === '1';
if (shots) mkdirSync(OUT, { recursive: true });
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname); let file = normalize(join(FRONT, p === '/' ? 'index.html' : p)); if (!extname(file)) file += '.html';
  if (!file.startsWith(FRONT) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(readFileSync(file));
}).listen(0);
const base = `http://localhost:${server.address().port}`, PHOTO = join(FRONT, 'assets', 'brand', 'ah-logo.png');

const now = Math.floor(Date.now() / 1000), b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), iso = new Date().toISOString();
const user = { id: '00000000-0000-4000-8000-0000000000b1', aud: 'authenticated', role: 'authenticated', email: 'applicant@example.test', user_metadata: { full_name: 'Ada Applicant', phone: '08012345678' }, app_metadata: { provider: 'email' }, factors: [], created_at: iso };
const session = JSON.stringify({ access_token: b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: user.id, role: 'authenticated', aud: 'authenticated', email: user.email, exp: now + 86400, iat: now, session_id: 's' }) + '.sig', token_type: 'bearer', expires_in: 86400, expires_at: now + 86400, refresh_token: 'r', user });
const courses = ['Beginner', 'Intermediate', 'Advanced'].flatMap((c) => ['AutoCAD', 'Revit', 'SketchUp'].map((n, i) => ({ code: c[0] + i, name: n, category: c, fee_ngn: 50000 + i * 5000, in_full_package: true, is_active: true, workflow_status: 'published' })));
const FORM = { surname: 'Applicant', firstName: 'Ada', phone: '+2348012345678', whatsapp_consent: true, dob: '2000-05-05', gender: 'Female', state: 'Lagos', address: '1 Test Street' };
const APP = (o) => ({ id: 'a1', user_id: user.id, intake_id: 'i1', form_data: FORM, passport_path: user.id + '/a1/passport.jpg', total_ngn: 50000, pay_reference: 'AHC-TEST-1', pay_bank: 'Test Bank', pay_account: '0000000000', created_at: iso, ...o });

let browser; const channels = process.env.CI ? [undefined] : ['msedge', 'chrome', undefined];
for (const channel of channels) { try { browser = await chromium.launch(channel ? { channel } : {}); break; } catch (e) { if (channel === undefined) throw e; } }
let checks = 0, failures = 0; const check = (name, ok, detail = '') => { checks++; if (!ok) { failures++; console.log(`  FAIL  ${name}${detail ? '  -> ' + detail : ''}`); } };

async function open(theme, wname, { signedIn = true, app = null } = {}) {
  const ctx = await browser.newContext({ viewport: WIDTHS[wname], isMobile: wname === 'phone', hasTouch: wname !== 'laptop', reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: theme }), state = { app, calls: [] };
  await ctx.addInitScript(([s, t]) => { try { if (s) localStorage.setItem('sb-mock-auth-token', s); localStorage.setItem('ahct_appearance', JSON.stringify({ v: { theme: t } })); } catch { /* storage blocked */ } }, [signedIn ? session : null, theme]);
  await ctx.route(/^https?:\/\/(?!localhost)/, async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, name = p.split('/').pop(); if (!req.url().startsWith(MOCK) || p.startsWith('/realtime/')) return route.abort();
    const reply = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return reply({});
    if (p.startsWith('/auth/v1/user')) return reply(user);
    if (p.startsWith('/rest/v1/rpc/')) {
      const a = req.postDataJSON() || {}; state.calls.push([name, a]);
      if (name === 'start_application') { state.app = APP({ status: 'draft', form_data: {}, passport_path: null }); return reply(state.app); }
      if (name === 'save_application_form') { const { whatsappConsent, ...f } = a.p_form; state.app = { ...state.app, form_data: { ...f, whatsapp_consent: whatsappConsent === true || f.whatsapp_consent === true }, passport_path: a.p_passport }; return reply(state.app); }
      return reply(null);
    }
    if (p === '/functions/v1/create-application') { state.app = { ...state.app, ...APP({ status: 'pending_payment', form_data: state.app.form_data }) }; return reply({ application: state.app }); }
    if (p.startsWith('/rest/v1/')) {
      const rows = { intakes: [{ id: 'i1', label: 'January 2027 intake', is_active: true }], courses, packages: [{ code: 'FULL', name: 'Full Package', fee_ngn: 165000, is_active: true }], applications: state.app ? [state.app] : [], application_courses: [{ course_code: 'B0', fee_ngn: 50000 }], profiles: [{ id: user.id, full_name: 'Ada Applicant', phone: '08012345678', email: user.email }] }[name] || [];
      return (req.headers().accept || '').includes('pgrst.object') ? (rows[0] ? reply(rows[0]) : reply({ code: 'PGRST116', message: 'No rows' }, 406)) : reply(rows);
    }
    return p.startsWith('/storage/v1/object/sign') ? reply({ signedURL: '/object/x.png' }) : p.startsWith('/storage/') && req.method() === 'GET' ? route.fulfill({ contentType: 'image/png', body: readFileSync(PHOTO) }) : reply({});
  });
  await ctx.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.APP_ENV='local';window.APPLY_CONFIG={SUPABASE_URL:'${MOCK}',SUPABASE_ANON_KEY:'anon-test-key',ENV:'local',LIVE_DATA:false};` }));
  const page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|WebSocket/.test(m.text())) errors.push(m.text()); });
  const label = `${wname} ${theme}`;
  const look = async (what, scope) => { // every screen: no sideways scrolling, script errors or accessibility findings
    await page.waitForTimeout(250);
    const over = await page.evaluate((s) => { const d = s && document.querySelector(s); return Math.max(document.documentElement.scrollWidth - innerWidth, d ? d.scrollWidth - d.clientWidth : 0); }, scope);
    check(`${label} ${what}: no sideways scrolling`, over <= 1, over + 'px'); check(`${label} ${what}: no script errors`, !errors.length, errors.splice(0).join('; ').slice(0, 300));
    if (wname !== 'tablet') {
      let axe = new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']); if (scope) axe = axe.include(scope);
      const bad = (await axe.analyze()).violations.filter((x) => /critical|serious/.test(x.impact));
      check(`${label} ${what}: accessibility`, !bad.length, bad.map((x) => `${x.id}: ${x.nodes.slice(0, 5).map((n) => n.target.join(' ') + ' ' + ((n.any[0] || {}).message || '').replace(/.*contrast of ([\d.]+).*foreground color: (#\w+), background color: (#\w+).*/s, '$1 $2 on $3')).join(' | ')}`).join('; '));
    }
    if (shots) await page.screenshot({ path: join(OUT, `${what.replace(/\W+/g, '_')}_${wname}_${theme}.png`), fullPage: !scope });
  };
  return { ctx, page, state, label, look };
}
const messages = (page, sel) => page.$$eval(sel, (e) => e.map((x) => x.textContent).filter(Boolean));

async function applyPage(theme, wname) {
  let { ctx, page, state, label, look } = await open(theme, wname, { signedIn: false });
  await page.goto(base + '/apply'); await page.waitForSelector('#go'); await look('create account');
  await page.click('#go'); check(`${label} create account: messages shown`, (await messages(page, '#authForm .err')).length >= 4); await look('create account messages'); await page.click('[data-m="in"]'); await look('sign in'); await ctx.close();

  ({ ctx, page, state, label, look } = await open(theme, wname));
  await page.goto(base + '/apply'); await page.waitForSelector('#intake'); await look('step 1');
  if (wname === 'phone') { // the account menu is folded away until it is asked for
    const box = () => page.evaluate(() => ({ shown: document.querySelector('#side').getClientRects().length > 0, open: document.querySelector('#burger').getAttribute('aria-expanded'), form: document.querySelector('.application-flow').getBoundingClientRect().top }));
    let b = await box(); check(`${label}: the menu starts folded and the form comes first`, !b.shown && b.open === 'false' && b.form < 160, JSON.stringify(b));
    await page.click('#burger'); b = await box(); check(`${label}: Menu opens the account menu`, b.shown && b.open === 'true'); await look('menu open'); await page.click('#burger'); check(`${label}: Menu closes it again`, !(await box()).shown);
  }
  await page.click('[data-programme-choice="Beginner"]'); await page.click('.course-option'); await look('step 1 chosen'); await page.click('#toDetails'); await page.waitForSelector('#surname');
  check(`${label} step 2: opens at the top`, (await page.evaluate(() => scrollY)) === 0); await look('step 2');
  await page.click('#toReview'); let m = await messages(page, '#content .err');
  check(`${label} step 2: every missing answer has a message`, m.length === 6 && m[0] === 'Enter your date of birth.', m.join(' | '));
  const f = await page.evaluate(() => { const e = document.activeElement, r = document.querySelector('#e_dob').getBoundingClientRect(); return { id: e.id, bad: e.getAttribute('aria-invalid'), by: e.getAttribute('aria-describedby'), seen: r.top > 120 && r.bottom < innerHeight }; });
  check(`${label} step 2: moves to the first message and links it to its field`, f.id === 'dob' && f.bad === 'true' && f.by === 'e_dob' && f.seen, JSON.stringify(f)); await look('step 2 messages');
  await page.fill('#dob', '2020-01-01'); check(`${label} step 2: explains the age rule`, /at least 16/.test((await page.click('#address'), await page.textContent('#e_dob'))));
  await page.fill('#dob', '2000-05-05'); await page.selectOption('#gender', 'Female'); await page.selectOption('#state', 'Lagos'); await page.fill('#address', '1 Test Street'); await page.check('#whatsappConsent');
  m = await messages(page, '#content .err'); check(`${label} step 2: messages go away once fixed`, m.length === 1 && /passport/.test(m[0]), m.join(' | '));
  await page.reload(); await page.waitForSelector('#surname').catch(async () => { await page.click('#continueApplication'); await page.waitForSelector('#surname'); }); check(`${label} step 2: the WhatsApp tick is remembered`, await page.isChecked('#whatsappConsent'));
  await page.fill('#phone', '0801'); await page.click('#address'); check(`${label} step 2: a mistake shows when the field is left`, /valid Nigerian/.test(await page.textContent('#e_phone'))); await page.fill('#phone', '08012345678'); check(`${label} step 2: and goes away when corrected`, !(await page.textContent('#e_phone')));
  await page.click('#toReview'); check(`${label} step 2: a missing photo is pointed out`, (await page.evaluate(() => document.activeElement.id)) === 'pp');
  await page.setInputFiles('#pp', PHOTO); await page.waitForFunction(() => /Ready|saved/.test(document.querySelector('#pv').textContent)); check(`${label} step 2: the photo message goes away`, !(await page.textContent('#e_passport')));
  await page.click('#toReview'); await page.waitForSelector('#paySubmit'); check(`${label} step 3: opens at the top`, (await page.evaluate(() => scrollY)) === 0); await look('step 3');
  await page.check('#confirmDetails'); await look('step 3 confirmed'); await page.click('#paySubmit'); await page.waitForSelector('.payment-wait'); check(`${label} payment: opens at the top`, (await page.evaluate(() => scrollY)) === 0); await look('payment');
  const saved = state.calls.filter((c) => c[0] === 'save_application_form').pop()[1].p_form; check(`${label}: the same details are sent as before`, saved.dob === '2000-05-05' && saved.gender === 'Female' && saved.state === 'Lagos' && /8012345678$/.test(saved.phone) && (saved.whatsappConsent === true || saved.whatsapp_consent === true), JSON.stringify(saved));
  await ctx.close();

  for (const [what, o] of [['status submitted', { status: 'submitted' }], ['status rejected', { status: 'submitted', admission_decision: 'rejected', admission_note: 'Please correct your name.' }], ['status admitted', { status: 'submitted', admission_decision: 'approved', student_id: 'AHS-1', documentation_status: 'pending' }]]) {
    ({ ctx, page, look } = await open(theme, wname, { app: APP(o) })); await page.goto(base + '/apply?stay=1'); await page.waitForSelector('.status-overview'); await look(what);
    if (o.admission_decision === 'rejected') { await page.click('#correctRejected'); await page.waitForSelector('#correctionForm'); await look('corrections'); }
    if (what === 'status submitted') for (const [n, open] of [['receipts', () => page.evaluate(() => document.querySelector('#nvReceipts').click())], ['exam results', () => page.evaluate(() => document.querySelector('#nvResults').click())], ['profile', async () => { await page.click('#gear'); await look('settings menu'); await page.click('[data-a="profile"]'); }]]) { await open(); await page.waitForTimeout(400); await look(n); }
    await ctx.close();
  }
}

async function applyWindow(theme, wname) {
  const { ctx, page, label, look } = await open(theme, wname, { signedIn: false });
  await page.goto(base + '/student-hub'); await page.waitForFunction(() => window.AHApplyWindow); await page.evaluate(() => window.AHApplyWindow.open({ code: 'B0' })); await page.waitForSelector('#aw_surname'); await look('window', 'dialog.aw');
  await page.click('#awNext'); const m = await messages(page, '.aw-err'); check(`${label} window: every missing answer has a message`, m.length === 11, m.join(' | '));
  check(`${label} window: moves to the first message and links it`, (await page.evaluate(() => [document.activeElement.id, document.activeElement.getAttribute('aria-invalid'), document.activeElement.getAttribute('aria-describedby')].join())) === 'aw_surname,true,awe_surname'); await look('window messages', 'dialog.aw');
  await page.fill('#aw_surname', 'Applicant'); check(`${label} window: a message goes away once fixed`, !(await page.textContent('#awe_surname')));
  await page.fill('#aw_pw', 'abcd12345'); const top = await page.evaluate(() => { const b = document.querySelector('#awBody'); b.scrollTop = 120; return b.scrollTop; });
  for (const [sel, want] of [['#aw_course', 'Revit'], ['#aw_cat', 'Advanced']]) {
    await page.selectOption(sel, sel === '#aw_cat' ? 'Advanced' : 'B1');
    const s = await page.evaluate(() => ({ pw: document.querySelector('#aw_pw').value, name: document.querySelector('#aw_surname').value, top: document.querySelector('#awBody').scrollTop, prog: document.querySelector('.aw-prog').textContent }));
    check(`${label} window: changing ${sel} keeps the password, the details and the place`, s.pw === 'abcd12345' && s.name === 'Applicant' && Math.abs(s.top - top) < 60 && s.prog.includes(want), JSON.stringify(s));
  }
  check(`${label} window: the password is never stored on the device`, !(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).includes('abcd12345')); await ctx.close();
}

// The parts do not depend on each other, so a few run side by side (each in its own private browser window).
const jobs = widths.flatMap((w) => themes.flatMap((t) => [['full page', applyPage, t, w], ['window', applyWindow, t, w]])).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
const worker = async () => { for (let j; (j = jobs.shift());) { const [name, run, theme, wname] = j; await run(theme, wname).then(() => console.log(`  ${wname} ${theme}: ${name} checked`), (e) => check(`${wname} ${theme}: ${name} can be completed`, false, String(e.message).slice(0, 400))); } };
await Promise.all(Array.from({ length: Number(process.env.JOBS) || 4 }, worker));
await browser.close(); server.close();
console.log(failures ? `\n${failures} of ${checks} form check(s) failed` : `\nAll ${checks} form checks passed`);
process.exit(failures ? 1 : 0);
