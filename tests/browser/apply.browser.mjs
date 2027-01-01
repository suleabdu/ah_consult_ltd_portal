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
import { darkRead } from './dark-crawl.mjs';

import { FRONT } from './site.mjs';
const HERE = fileURLToPath(new URL('.', import.meta.url)), OUT = join(HERE, 'out', 'forms'), MOCK = 'https://mock.supabase.co';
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
const courses = ['Beginner', 'Intermediate', 'Advanced'].flatMap((c) => ['AutoCAD', 'Revit', 'SketchUp'].map((n, i) => ({ code: c[0] + i, name: c === 'Advanced' && i === 2 ? 'Lumion/Animation' : n, category: c, fee_ngn: 50000 + i * 5000, in_full_package: true, is_active: true, workflow_status: 'published' })));
const FORM = { surname: 'Applicant', firstName: 'Ada', phone: '+2348012345678', whatsapp_consent: true, dob: '2000-05-05', gender: 'Female', state: 'Lagos', address: '1 Test Street' };
const APP = (o) => ({ id: 'a1', user_id: user.id, intake_id: 'i1', form_data: FORM, passport_path: user.id + '/a1/passport.jpg', total_ngn: 50000, pay_reference: 'AHC-TEST-1', pay_bank: 'Test Bank', pay_account: '0000000000', created_at: iso, ...o });

let browser; const channels = process.env.CI ? [undefined] : ['msedge', 'chrome', undefined];
for (const channel of channels) { try { browser = await chromium.launch(channel ? { channel } : {}); break; } catch (e) { if (channel === undefined) throw e; } }
let checks = 0, failures = 0; const check = (name, ok, detail = '') => { checks++; if (!ok) { failures++; console.log(`  FAIL  ${name}${detail ? '  -> ' + detail : ''}`); } };

async function open(theme, wname, { signedIn = true, app = null, questions = null, office = null } = {}) {
  const ctx = await browser.newContext({ viewport: WIDTHS[wname], isMobile: wname === 'phone', hasTouch: wname !== 'laptop', reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: theme }), state = { app, calls: [] };
  await ctx.addInitScript(([s, t]) => { try { if (s) localStorage.setItem('sb-mock-auth-token', s); localStorage.setItem('ahct_appearance', JSON.stringify({ v: { theme: t } })); } catch { /* storage blocked */ } }, [signedIn ? session : null, theme]);
  await ctx.route(/^https?:\/\/(?!localhost)/, async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, name = p.split('/').pop(); if (!req.url().startsWith(MOCK) || p.startsWith('/realtime/')) return route.abort();
    const reply = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return reply({});
    if (p.startsWith('/auth/v1/signup')) { state.calls.push(['signup', req.postDataJSON()]); return reply(JSON.parse(session)); }
    if (p.startsWith('/auth/v1/user')) return reply(user);
    if (p.startsWith('/rest/v1/rpc/')) {
      const a = req.postDataJSON() || {}; state.calls.push([name, a]);
      if (name === 'start_application') { state.app = APP({ status: 'draft', form_data: {}, passport_path: null }); return reply(state.app); }
      if (name === 'save_application_form') { const { whatsappConsent, ...f } = a.p_form; state.app = { ...state.app, form_data: { ...f, whatsapp_consent: whatsappConsent === true || f.whatsapp_consent === true }, passport_path: a.p_passport }; return reply(state.app); }
      if (name === 'application_form_get') return reply(questions);
      if (name === 'save_application_answers') { state.app = { ...state.app, extra_answers: questions.questions.filter((q) => q.id in a.p_answers).map((q) => ({ id: q.id, label: q.label, type: q.type, value: a.p_answers[q.id] })) }; return reply(state.app.extra_answers); }
      if (name === 'submit_application') { state.app = { ...state.app, status: 'submitted', student_id: 'AHS-9' }; return reply(state.app); }
      return reply(null);
    }
    if (p === '/functions/v1/create-application') { state.calls.push([name, req.postDataJSON()]); state.app = { ...state.app, ...APP({ status: 'pending_payment', form_data: state.app.form_data }) }; return reply({ application: state.app }); }
    if (p.startsWith('/rest/v1/')) {
      const rows = { intakes: [{ id: 'i1', label: 'January 2027 intake', is_active: true }], courses, packages: [{ code: 'FULL', name: 'Full Package', fee_ngn: 165000, is_active: true }], applications: state.app ? [state.app] : [], application_courses: office || [{ course_code: 'B0', fee_ngn: 50000 }], profiles: [{ id: user.id, full_name: 'Ada Applicant', phone: '08012345678', email: user.email }] }[name] || [];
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
    if (theme === 'dark') { const bad = await darkRead(page, { min: 7, scope: scope || 'body' }); check(`${label} ${what}: every word is easy to read`, !bad.length, bad.slice(0, 8).join(' | ')); }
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
  // V20.39: /apply opens the application window; the account is made inside it.
  const opened = async (path) => { await page.goto(base + path); await page.waitForSelector('dialog.aw[open] .aw-course', { timeout: 15000 }); return page.evaluate(() => ({ at: location.pathname + location.hash, text: document.querySelector('dialog.aw').innerText, chosen: (document.querySelector('.aw-chosen') || {}).innerText || '', form: !!document.querySelector('#authForm') })); };
  let w = await opened('/apply'); check(`${label}: apply opens the application window, not Create account`, w.at === '/student-hub' && !w.form && /Choose your course/i.test(w.text) && !/create account/i.test(w.text) && /Already applied\? Sign in/i.test(w.text), JSON.stringify(w).slice(0, 400)); await look('apply opens the window', 'dialog.aw');
  w = await opened('/apply?course=AutoCAD&category=Beginner'); check(`${label}: a course link opens it with that course`, /AutoCAD/.test(w.chosen), JSON.stringify(w).slice(0, 400));
  await page.click('.aw-signin a'); await page.waitForSelector('#go'); check(`${label}: its sign-in link opens the sign-in page`, /\/apply#signin$/.test(page.url()) && /Welcome back/.test(await page.innerText('#authForm')), page.url());
  await page.click('[data-apply-now]'); await page.waitForSelector('dialog.aw[open] .aw-course'); check(`${label}: Apply now on the sign-in page opens the window`, new URL(page.url()).pathname === '/student-hub');
  await page.goto(base + '/apply#error=access_denied&error_code=otp_expired&error_description=x'); await page.waitForSelector('#go'); check(`${label}: an expired email link says so, on the sign-in form`, /expired or was already used/.test(await page.innerText('#msgA')) && /#signin$/.test(page.url()), page.url());
  await page.goto(base + '/apply?mode=up'); await page.waitForSelector('#go'); await look('create account');
  await page.click('#go'); check(`${label} create account: messages shown`, (await messages(page, '#authForm .err')).length >= 4); await look('create account messages'); await page.click('[data-m="in"]'); await look('sign in'); await ctx.close();

  ({ ctx, page, state, label, look } = await open(theme, wname));
  await page.goto(base + '/apply'); await page.waitForSelector('#intake'); await look('step 1');
  if (wname === 'phone') { // the account menu is folded away until it is asked for
    const box = () => page.evaluate(() => ({ shown: document.querySelector('#side').getClientRects().length > 0, open: document.querySelector('#burger').getAttribute('aria-expanded'), form: document.querySelector('.application-flow').getBoundingClientRect().top }));
    let b = await box(); check(`${label}: the menu starts folded and the form comes first`, !b.shown && b.open === 'false' && b.form < 160, JSON.stringify(b));
    await page.click('#burger'); b = await box(); check(`${label}: Menu opens the account menu`, b.shown && b.open === 'true'); await look('menu open'); await page.click('#burger'); check(`${label}: Menu closes it again`, !(await box()).shown);
  }
  const next = () => page.click('#toReview'), step = () => page.evaluate(() => ({ title: document.querySelector('#content h1').textContent, n: document.querySelector('[aria-current="step"] .progress-number').textContent, top: scrollY, fields: [...document.querySelectorAll('.field-grid :is(input,select,textarea)')].filter((e) => e.getClientRects().length).length }));
  const at = async (what, title, n) => { const s = await step(); check(`${label} ${what}: is step ${n}, "${title}", and opens at the top`, s.title === title && s.n === String(n) && s.top === 0 && s.fields <= 6, JSON.stringify(s)); };
  await page.click('[data-programme-choice="Beginner"]'); await page.click('.course-option'); await look('step 1 chosen'); await page.click('#toDetails'); await page.waitForSelector('#surname');
  // Step 2: about you
  await at('about you', 'About you', 2); await look('step 2'); await next();
  let m = await messages(page, '#content .err'); check(`${label} step 2: only this step's missing answers have messages`, m.length === 2 && m[0] === 'Enter your date of birth.', m.join(' | '));
  const f = await page.evaluate(() => { const e = document.activeElement, r = document.querySelector('#e_dob').getBoundingClientRect(); return { id: e.id, bad: e.getAttribute('aria-invalid'), by: e.getAttribute('aria-describedby'), seen: r.top > 60 && r.bottom < innerHeight }; });
  check(`${label} step 2: moves to the first message and links it to its field`, f.id === 'dob' && f.bad === 'true' && f.by === 'e_dob' && f.seen, JSON.stringify(f)); await look('step 2 messages');
  await page.fill('#dob', '2020-01-01'); await page.click('#surname'); check(`${label} step 2: explains the age rule`, /at least 16/.test(await page.textContent('#e_dob')));
  await page.fill('#dob', '2000-05-05'); await page.selectOption('#gender', 'Female'); m = await messages(page, '#content .err'); check(`${label} step 2: messages go away once fixed`, !m.length, m.join(' | ')); await next();
  // Step 3: contact
  await at('contact', 'Contact details', 3); await next(); m = await messages(page, '#content .err'); check(`${label} step 3: only this step's missing answers have messages`, m.length === 3, m.join(' | ')); await look('step 3 messages');
  await page.fill('#phone', '0801'); await page.click('#address'); check(`${label} step 3: a mistake shows when the field is left`, /valid Nigerian/.test(await page.textContent('#e_phone'))); await page.fill('#phone', '08012345678'); check(`${label} step 3: and goes away when corrected`, !(await page.textContent('#e_phone')));
  await page.check('#whatsappConsent'); await page.selectOption('#state', 'Lagos'); await page.fill('#address', '1 Test Street');
  await page.reload(); await page.waitForSelector('#surname', { state: 'attached', timeout: 4000 }).catch(async () => { await page.click('#continueApplication'); await page.waitForSelector('#surname', { state: 'attached' }); });
  const kept = await page.evaluate(() => ({ title: document.querySelector('#content h1').textContent, tick: document.querySelector('#whatsappConsent').checked, dob: document.querySelector('#dob').value, address: document.querySelector('#address').value }));
  check(`${label}: coming back continues at the same step with every answer`, kept.title === 'Contact details' && kept.tick && kept.dob === '2000-05-05' && kept.address === '1 Test Street', JSON.stringify(kept));
  await page.click('#backProgramme'); await at('Back', 'About you', 2); await page.focus('#surname'); await page.keyboard.press('Enter'); await at('the Enter key', 'Contact details', 3); await next();
  // Step 4: photo
  await at('photo', 'Your photo', 4); await look('step 4'); await next(); check(`${label} step 4: a missing photo is pointed out`, (await page.evaluate(() => document.activeElement.id)) === 'pp');
  await page.setInputFiles('#pp', PHOTO); await page.waitForFunction(() => /Ready|saved/.test(document.querySelector('#pv').textContent)); check(`${label} step 4: the photo message goes away`, !(await page.textContent('#e_passport'))); await next(); await page.waitForSelector('#paySubmit');
  // Step 5: check and pay, with an edit that comes straight back
  await at('check and pay', 'Check and pay', 5); await look('step 5'); await page.click('#editContact'); const e = await page.evaluate(() => [document.querySelector('#content h1').textContent, document.querySelector('#toReview').textContent.trim(), document.querySelector('#backProgramme').getClientRects().length].join('|'));
  check(`${label} edit: opens the right step`, /^Contact details\|Save and review/.test(e) && e.endsWith('|0'), e); await page.fill('#address', '2 New Street'); await next(); await page.waitForSelector('#paySubmit'); check(`${label} edit: returns to the check with the new answer`, /2 New Street/.test(await page.textContent('.review-stage')));
  await page.click('#editProgramme'); await page.waitForSelector('#toDetails'); await page.locator('.course-option').nth(1).click(); await page.click('#toDetails'); await page.waitForSelector('#paySubmit'); check(`${label} edit: a changed course returns to the check`, /2$/.test((await page.textContent('.review-programme')).trim()));
  await page.check('#confirmDetails'); await look('step 5 confirmed'); await page.click('#paySubmit'); await page.waitForSelector('.payment-wait'); check(`${label} payment: opens at the top`, (await page.evaluate(() => scrollY)) === 0); await look('payment');
  const saved = state.calls.filter((c) => c[0] === 'save_application_form').pop()[1].p_form; check(`${label}: the same details are sent as before`, saved.surname === 'Applicant' && saved.firstName === 'Ada' && saved.dob === '2000-05-05' && saved.gender === 'Female' && saved.state === 'Lagos' && saved.address === '2 New Street' && /8012345678$/.test(saved.phone) && (saved.whatsappConsent === true || saved.whatsapp_consent === true), JSON.stringify(saved));
  await ctx.close();

  for (const [what, o] of [['status submitted', { status: 'submitted' }], ['status rejected', { status: 'submitted', admission_decision: 'rejected', admission_note: 'Please correct your name.' }], ['status admitted', { status: 'submitted', admission_decision: 'approved', student_id: 'AHS-1', documentation_status: 'pending' }]]) {
    ({ ctx, page, look } = await open(theme, wname, { app: APP(o) })); await page.goto(base + '/apply?stay=1'); await page.waitForSelector('.status-overview'); await look(what);
    if (o.admission_decision === 'rejected') { await page.click('#correctRejected'); await page.waitForSelector('#correctionForm'); await look('corrections'); }
    if (what === 'status submitted') for (const [n, open] of [['receipts', () => page.evaluate(() => document.querySelector('#nvReceipts').click())], ['exam results', () => page.evaluate(() => document.querySelector('#nvResults').click())], ['profile', async () => { await page.click('#gear'); await look('settings menu'); await page.click('[data-a="profile"]'); }]]) { await open(); await page.waitForTimeout(400); await look(n); }
    await ctx.close();
  }
}

async function applyWindow(theme, wname) {
  const { ctx, page, state, label, look } = await open(theme, wname, { signedIn: false }), W = 'dialog.aw';
  await page.goto(base + '/student-hub'); await page.waitForFunction(() => window.AHApplyWindow); await page.evaluate(() => window.AHApplyWindow.open({ code: 'B0' })); await page.waitForSelector('.aw-chosen');
  const next = () => page.click('#awNext'), step = () => page.evaluate(() => { const b = document.querySelector('#awBody'), f = document.querySelector('#awFoot'); return { title: document.querySelector('#awTitle').textContent, on: [...document.querySelectorAll('#awSteps li')].findIndex((l) => l.hasAttribute('aria-current')) + 1, top: b.scrollTop, questions: [...b.querySelectorAll('.aw-field')].filter((e) => e.getClientRects().length).length, screens: +(b.scrollHeight / b.clientHeight).toFixed(2), foot: f.offsetHeight }; });
  const at = async (title, n) => { const s = await step(); check(`${label} window: step ${n} is "${title}", short, and opens at the top`, s.title === title && s.on === n && s.top === 0 && s.questions <= 6 && (n === 5 || s.screens < 1.6), JSON.stringify(s)); await look('window step ' + n, W); };
  const first = () => page.evaluate(() => [document.activeElement.id, document.activeElement.getAttribute('aria-invalid'), document.activeElement.getAttribute('aria-describedby')].join()), msgs = () => messages(page, '.aw-err');
  await at('Choose your course', 1);
  const ring = await page.evaluate(() => { const c = getComputedStyle(document.querySelector('#awTitle')); return c.outlineStyle + ' ' + c.boxShadow; }); check(`${label} window: the heading has no focus ring`, ring === 'none none', ring);
  // The course from the card is shown, can be changed, and stays in view with its fee: beside the form on a laptop, above the buttons elsewhere.
  const wide = wname === 'laptop', view = () => page.evaluate(() => { const on = (q) => { const e = document.querySelector(q); return e && e.getClientRects().length ? e.textContent : ''; }; return { side: on('.aw-side'), sum: on('#awSideSum'), mini: on('#awMini'), line: on('#awProgressText') }; });
  let v = await view(); check(`${label} window: the course and its fee stay in view`, /AutoCAD/.test(wide ? v.sum : v.mini) && /50,000/.test(wide ? v.sum : v.mini) && !!v.side === wide && !!v.mini !== wide, JSON.stringify(v));
  check(`${label} window: the step is named`, wide ? !v.line && /Course/.test(v.side) : v.line === 'Step 1 of 5 · Next: About you', JSON.stringify(v));
  await page.click('#aw_change'); await page.waitForSelector('[name=aw_pickcat]'); await look('window change course', W); await page.click('label:has(#aw_pickcourse1)'); v = await view(); check(`${label} window: choosing a different course updates the fee`, /Revit/.test(wide ? v.sum : v.mini) && /55,000/.test(wide ? v.sum : v.mini), JSON.stringify(v));
  await next(); await at('About you', 2); await next(); let m = await msgs(); check(`${label} window: only this step's missing answers have messages`, m.length === 4 && (await first()) === 'aw_surname,true,awe_surname', m.join(' | ') + ' ' + (await first())); await look('window messages', W);
  await page.fill('#aw_surname', 'Applicant'); check(`${label} window: a message goes away once fixed`, !(await page.textContent('#awe_surname'))); await page.fill('#aw_dobD', '31'); await page.selectOption('#aw_dobM', '2'); await page.fill('#aw_dobY', '2000'); await next(); check(`${label} window: a date that does not exist is refused`, /valid date/.test(await page.textContent('#awe_dob'))); await page.fill('#aw_firstName', 'Ada'); for (const [q, v] of [['D', '5'], ['Y', '2000']]) await page.fill('#aw_dob' + q, v); await page.selectOption('#aw_dobM', '5'); await page.click('label:has(#aw_genderFemale)'); await next();
  await at('Contact details', 3); await next(); m = await msgs(); check(`${label} window: step 3 asks for its four answers`, m.length === 4, m.join(' | ')); await page.fill('#aw_phone', '08012345678'); await page.check('#aw_whatsappConsent'); await page.selectOption('#aw_state', 'Lagos'); await page.fill('#aw_address', '1 Test Street'); await next();
  await at('Photo and account', 4); const boxes = await page.evaluate(() => ['#aw_email', '#aw_pw'].map((q) => Math.round(document.querySelector(q).getBoundingClientRect().height))); check(`${label} window: the email and password boxes are the same height`, Math.abs(boxes[0] - boxes[1]) <= 2, boxes.join()); await next(); m = await msgs(); check(`${label} window: step 4 asks for the photo, email and one password`, m.length === 3 && !(await page.$('#aw_pw2')), m.join(' | '));
  await page.setInputFiles('#aw_photo', PHOTO); await page.waitForFunction(() => /Ready/.test(document.querySelector('#awPhotoInfo').textContent)); await page.fill('#aw_email', user.email); await page.fill('#aw_pw', 'abcd12345');
  // Back to the course and forward again: nothing is lost.
  for (let i = 0; i < 3; i++) await page.click('#awFoot .aw-btn.g'); await page.click('label:has(#aw_pickcat0)'); await page.click('label:has(#aw_pickcourse0)'); for (let i = 0; i < 3; i++) await next();
  const kept = await page.evaluate(() => [document.querySelector('#aw_pw').value, document.querySelector('#aw_surname').value, document.querySelector('#awPhotoBox img') ? 'photo' : ''].join()); check(`${label} window: going back keeps the password, photo and details`, kept === 'abcd12345,Applicant,photo', kept);
  check(`${label} window: the password is never stored on the device`, !(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).includes('abcd12345'));
  await next(); await page.waitForSelector('#awPay'); await at('Check and pay', 5); check(`${label} window: payment waits for the confirmation`, await page.isDisabled('#awPay'));
  const up = state.calls.find((c) => c[0] === 'signup')[1]; check(`${label} window: one account is created with the typed details`, state.calls.filter((c) => c[0] === 'signup').length === 1 && up.email === user.email && up.password === 'abcd12345' && up.data.full_name === 'Ada Applicant', JSON.stringify(up));
  await page.click('[data-aw-edit="3"]'); check(`${label} window: Edit opens the right step`, (await step()).title === 'Contact details' && (await page.textContent('#awFoot')).trim() === 'Save and review →'); await page.fill('#aw_address', '2 New Street'); await next(); await page.waitForSelector('#awPay'); check(`${label} window: and returns to the check with the new answer`, /2 New Street/.test(await page.textContent('#awBody')) && !!(await page.$('#awBody img')));
  const saved = state.calls.filter((c) => c[0] === 'save_application_form').pop()[1]; check(`${label} window: the same details are sent as before`, saved.p_form.surname === 'Applicant' && saved.p_form.dob === '2000-05-05' && saved.p_form.whatsappConsent === true && saved.p_form.address === '2 New Street' && saved.p_passport === user.id + '/a1/passport.jpg', JSON.stringify(saved));
  await page.check('#aw_confirm'); await page.click('#awPay'); await page.waitForSelector('#awVerify'); await look('window payment', W); const cps = await page.$$eval('[data-aw-copy]', (e) => e.map((x) => x.dataset.awCopy).join()); check(`${label} window: the amount, account and reference can each be copied`, cps === '50000,0000000000,AHC-TEST-1', cps);
  await page.route('**/rpc/claim_payment', (r) => r.fulfill({ status: 500, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"message":"down"}' }), { times: 1 }); await page.click('#awVerify'); await page.waitForFunction(() => document.querySelector('#awPayState').textContent); const sad = await page.textContent('#awPayState'); check(`${label} window: a notice that was not sent is never called sent`, /could not send your payment notice/.test(sad) && !/notified/.test(sad), sad);
  await page.click('#awVerify'); await page.waitForFunction(() => /accounts office has been notified/.test(document.querySelector('#awPayState').textContent)); check(`${label} window: a transfer is reported to the accounts office`, state.calls.some((c) => c[0] === 'claim_payment'));
  state.app = { ...state.app, status: 'paid' }; await page.click('#awVerify'); await page.waitForSelector('.aw-done'); check(`${label} window: a verified payment submits the application`, state.calls.some((c) => c[0] === 'submit_application')); await look('window finished', W);
  const end = await page.textContent('.aw-done'); await page.waitForTimeout(2200); check(`${label} window: the finish shows the student ID and next steps, and waits`, /AHS-9/.test(end) && /What happens next/.test(end) && !!(await page.$('.aw-done')), end); await page.click('#awFoot .aw-btn'); await page.waitForURL(/\/apply/); await ctx.close();

  // Someone who already applied and then selects another course sees their own application, not the new course.
  const o = await open(theme, wname, { app: APP({ status: 'pending_payment', total_ngn: 50000 }) }); await o.page.goto(base + '/student-hub'); await o.page.waitForFunction(() => window.AHApplyWindow); await o.page.evaluate(() => window.AHApplyWindow.open({ code: 'I1' })); await o.page.waitForSelector('.aw-status'); await o.look('window existing', W);
  await o.page.click('#awFoot .aw-btn:not(.g)'); await o.page.waitForSelector('#awVerify'); check(`${label} window: an earlier application never shows the newly selected course`, !/Revit|55,000/.test(await o.page.textContent('dialog.aw'))); await o.ctx.close();

  // Signed in with a saved draft: no account fields, and the saved photo is shown on the check.
  const b = await open(theme, wname, { app: APP({ status: 'draft' }) }); await b.page.goto(base + '/student-hub'); await b.page.waitForFunction(() => window.AHApplyWindow); await b.page.evaluate(() => window.AHApplyWindow.open({ code: 'B0' })); await b.page.waitForSelector('.aw-chosen');
  for (let i = 0; i < 3; i++) await b.page.click('#awNext'); check(`${label} window signed in: no email or password is asked for`, !(await b.page.$('#aw_pw,#aw_email')) && (await b.page.textContent('#awTitle')) === 'Your photo'); await b.page.click('#awNext'); await b.page.waitForSelector('#awPay'); check(`${label} window signed in: the saved photo is shown`, !!(await b.page.$('#awBody img'))); await b.look('window signed in', W); await b.ctx.close();
}

// "Apply now" away from a course card: the window opens with nothing chosen and asks for a category, then a course.
async function applyNow(theme, wname) {
  const { ctx, page, state, label, look } = await open(theme, wname, { signedIn: false }), W = 'dialog.aw', L = `${label} Apply now`, next = () => page.click('#awNext'), title = () => page.textContent('#awTitle');
  const msgs = () => messages(page, '.aw-err'), picks = (n) => page.evaluate((q) => [...document.querySelectorAll(`[name=${q}]`)].map((r) => r.closest('label').innerText.replace(/\s+/g, ' ').trim() + (r.checked ? '*' : '')), n);
  // From another page: the header button leads to the Student Hub and the window opens by itself.
  await page.goto(base + '/how-to-apply'); const href = await page.evaluate(() => [...document.querySelectorAll('header .btn')].map((a) => a.textContent.trim() + ' ' + a.getAttribute('href'))); check(`${L}: the menu button on other pages leads to it`, href.length > 0 && href.every((x) => x === 'Apply now /student-hub#apply'), href.join());
  await page.goto(base + '/student-hub#apply'); await page.waitForSelector('[name=aw_pickcat]'); const cats = await picks('aw_pickcat');
  check(`${L}: opens on the category choice with nothing chosen`, (await title()) === 'Choose your course' && cats.length === 4 && /^Beginner 3 courses/.test(cats[0]) && /Package/.test(cats[3]) && !cats.join().includes('*') && !(await page.$('[name=aw_pickcourse]')), cats.join(' | '));
  await look('choose category', W); await next(); let m = await msgs(); check(`${L}: a category is asked for`, m.length === 1 && /category/i.test(m[0]) && (await title()) === 'Choose your course', m.join()); await look('category message', W);
  await page.click('label:has(#aw_pickcat1)'); const list = await picks('aw_pickcourse'); m = await msgs(); check(`${L}: that category's courses and fees appear, none chosen`, list.length === 3 && list.every((x) => /₦/.test(x)) && !list.join().includes('*') && !m.length, list.join(' | ') + m.join());
  await next(); m = await msgs(); check(`${L}: a course is asked for`, m.length === 1 && /course/i.test(m[0]), m.join());
  await page.click('label:has(#aw_pickcourse1)'); m = await msgs(); const box = await page.evaluate(() => { const b = document.querySelector('#awBody'); return { side: b.scrollWidth - b.clientWidth, small: [...document.querySelectorAll('.aw-opt')].filter((x) => x.getClientRects().length && x.offsetHeight < 44).length }; }); check(`${L}: the chosen course is shown as chosen`, (await picks('aw_pickcourse'))[1].endsWith('*') && (await page.$$('.aw-opt.on')).length === 2); check(`${L}: choosing a course clears the message and fits the screen`, !m.length && box.side <= 0 && !box.small, m.join() + JSON.stringify(box)); await look('choose course', W);
  await next(); check(`${L}: Continue goes to the details`, (await title()) === 'About you'); await page.click('#awFoot .aw-btn.g'); check(`${L}: Back keeps the choice`, (await picks('aw_pickcat'))[1].endsWith('*') && (await picks('aw_pickcourse'))[1].endsWith('*'));
  await page.focus('#aw_pickcat1'); await page.keyboard.press('ArrowUp'); check(`${L}: arrow keys change the category and clear the course`, (await picks('aw_pickcat'))[0].endsWith('*') && !(await picks('aw_pickcourse')).join().includes('*') && (await page.evaluate(() => document.activeElement.id)) === 'aw_pickcat0');
  await page.click('label:has(#aw_pickcat2)'); const lines = await page.evaluate(() => [...document.querySelector('label:has(#aw_pickcourse1) b').childNodes].filter((n) => n.nodeType === 3).map((n) => { const r = document.createRange(); r.selectNodeContents(n); return n.textContent + ' ' + new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; }).join()); check(`${L}: a long course name breaks at the slash, not inside a word`, lines === 'Lumion/ 1,Animation 1', lines);
  await page.click('label:has(#aw_pickcatP)'); await next(); m = await msgs(); check(`${L}: the Full Package asks for one course in each category`, m.length === 3, m.join(' | ')); await look('choose package', W);
  for (const s of await page.$$('[data-aw-pkgcat]')) await s.selectOption({ index: 1 }); await next(); check(`${L}: the Full Package continues once all are chosen`, (await title()) === 'About you', (await msgs()).join());
  // V20.30: extra courses on top of the package, at their own fee.
  await page.click('#awFoot .aw-btn.g'); await page.click('.aw-extra summary'); const more = await page.$$eval('[name=aw_extra]', (e) => e.map((x) => x.value)); check(`${L}: package courses are not offered again as extras`, more.length === 6 && !more.includes('B0'), more.join()); await page.click('label:has([name=aw_extra][value=I2])'); check(`${L}: the extra course is added to the fee`, /225,000/.test(await page.textContent(W)) && /1 extra/.test(await page.textContent(W)), (await page.textContent(W)).slice(-300)); await look('choose package and extra', W);
  await page.locator('[data-aw-pkgcat]').nth(1).selectOption('I2'); check(`${L}: choosing it for the package takes it out of the extras`, !(await page.$('[name=aw_extra][value=I2]')) && /165,000/.test(await page.textContent(W)));
  await page.click('.aw-x'); check(`${L}: closing leaves a clean address`, !(await page.evaluate(() => location.hash)) && !(await page.$('dialog.aw[open]')));
  const link = await page.evaluate(() => { const a = document.querySelector('.sh-hero a[href="#apply"]'); a.click(); return a.textContent.trim(); }); await page.waitForSelector('dialog.aw[open] [name=aw_pickcat]'); check(`${L}: the first screen button opens it again, empty`, link === 'Apply now' && !(await picks('aw_pickcat')).join().includes('*'));
  // All the way to the check: the course chosen here is the one that is applied for.
  await page.click('label:has(#aw_pickcat1)'); await page.click('label:has(#aw_pickcourse1)'); await next(); await page.fill('#aw_surname', 'Applicant'); await page.fill('#aw_firstName', 'Ada'); for (const [q, v] of [['D', '5'], ['Y', '2000']]) await page.fill('#aw_dob' + q, v); await page.selectOption('#aw_dobM', '5'); await page.click('label:has(#aw_genderFemale)'); await next();
  await page.fill('#aw_phone', '08012345678'); await page.check('#aw_whatsappConsent'); await page.selectOption('#aw_state', 'Lagos'); await page.fill('#aw_address', '1 Test Street'); await next();
  const sent = () => state.calls.filter((c) => /signup|application/.test(c[0]) && c[0] !== 'application_form_get'); check(`${L}: nothing is sent before the last step`, !sent().length, JSON.stringify(sent()));
  await page.setInputFiles('#aw_photo', PHOTO); await page.waitForSelector('#awPhotoBox img'); await page.fill('#aw_email', user.email); await page.fill('#aw_pw', 'abcd12345'); await next(); await page.waitForSelector('#awPay');
  const sum = await page.textContent('#awBody'); check(`${L}: the check shows the chosen course and fee`, /Revit/.test(sum) && /Intermediate/.test(sum) && /55,000/.test(sum), sum.slice(0, 200));
  await page.check('#aw_confirm'); await page.click('#awPay'); await page.waitForSelector('#awVerify'); const made = JSON.stringify(state.calls.filter((c) => /application/.test(c[0]))); check(`${L}: the application is made for that course only`, made.includes('"I1"') && !/"[ABI][02]"|"[AB]1"/.test(made), made.slice(0, 400)); await ctx.close();
}

// V20.30: a student the office registered with a package finds the same courses, and both forms send the extra course.
async function officeStudent(theme, wname) {
  const L = `${wname} ${theme} office student`, office = [{ course_code: 'B0', fee_ngn: 0 }, { course_code: 'I1', fee_ngn: 0 }, { course_code: 'A2', fee_ngn: 0 }, { course_code: 'B1', fee_ngn: 55000 }], draft = () => APP({ status: 'draft', package_code: 'FULL' });
  const sent = (st) => { const b = st.calls.filter((c) => c[0] === 'create-application').pop()?.[1] || {}; return [(b.courseCodes || []).slice().sort().join(), (b.extraCodes || []).join(), b.packageCode].join('|'); }, right = 'A2,B0,I1|B1|FULL';
  const w = await open(theme, wname, { app: draft(), office }); await w.page.goto(base + '/student-hub#apply'); await w.page.waitForSelector('[data-aw-pkgcat]'); check(`${L} window: the office's choice is filled in`, (await w.page.$$eval('[data-aw-pkgcat]', (e) => e.map((x) => x.value).sort().join())) === 'A2,B0,I1' && await w.page.isChecked('[name=aw_extra][value=B1]'));
  for (let i = 0; i < 4; i++) await w.page.click('#awNext'); await w.page.waitForSelector('#awPay'); const t = await w.page.innerText('#awBody'); check(`${L} window: the check shows what is included and the extra fee`, (t.match(/Included/g) || []).length === 3 && /55,000/.test(t) && /220,000/.test(t), t.slice(0, 500)); await w.look('office student check', 'dialog.aw'); await w.page.check('#aw_confirm'); await w.page.click('#awPay'); await w.page.waitForSelector('#awVerify'); check(`${L} window: package and extra are sent`, sent(w.state) === right, sent(w.state)); await w.ctx.close();
  const p = await open(theme, wname, { app: draft(), office }); await p.page.goto(base + '/apply'); await p.page.waitForSelector('#continueApplication,#intake'); if (await p.page.$('#continueApplication')) await p.page.click('#continueApplication'); await p.page.waitForSelector('#intake,#surname,#paySubmit'); if (!(await p.page.$('#intake'))) { while (!(await p.page.$('#editProgramme')) && !(await p.page.$('#intake'))) await p.page.click('#toReview'); await p.page.click('#editProgramme').catch(() => {}); await p.page.waitForSelector('#intake'); }
  await p.page.waitForSelector('#extraPicker details'); const on = await p.page.$$eval('.course-option input:checked', (e) => e.map((x) => x.value).sort().join()); check(`${L} page: the office's choice is filled in`, on === 'A2,B0,B1,I1', on); await p.look('office student courses'); await p.page.click('#toDetails'); for (let i = 0; i < 4 && !(await p.page.$('#paySubmit')); i++) { await p.page.click('#toReview').catch(() => {}); await p.page.waitForTimeout(300); }
  const r = await p.page.innerText('.review-stage'); check(`${L} page: the check shows what is included and the extra fee`, (r.match(/Included/g) || []).length === 3 && /55,000/.test(r) && /220,000/.test(r), r.slice(0, 600)); await p.page.check('#confirmDetails'); await p.page.click('#paySubmit'); await p.page.waitForSelector('.payment-wait'); check(`${L} page: package and extra are sent`, sent(p.state) === right, sent(p.state)); await p.ctx.close();
}

// V20.5: wording changed by staff and questions they added, in both forms.
const QUESTIONS = { version: 7, core: { surname: { label: 'Family name', help: 'As it is on your certificate' }, photo: { label: 'Your passport photo', help: '' } }, questions: [
  { id: 'q_source', type: 'one', label: 'How did you hear about us?', help: '', options: ['Friend', 'Facebook', 'Radio <b>'], step: 'about', required: true, on: true, categories: [], courses: [] },
  { id: 'q_laptop', type: 'yesno', label: 'Do you have a laptop?', help: 'Revit needs one', options: [], step: 'contact', required: true, on: true, categories: [], courses: ['B1', 'I1'] },
  { id: 'q_years1', type: 'number', label: 'Years of experience', help: '', options: [], step: 'contact', required: false, on: true, categories: [], courses: [] },
  { id: 'q_tools1', type: 'many', label: 'Tools you have used', help: '', options: ['Pen', 'Mouse', 'Tablet'], step: 'photo', required: false, on: true, categories: ['Intermediate'], courses: [] },
  { id: 'q_aims01', type: 'long', label: 'What do you want to achieve?', help: '', options: [], step: 'photo', required: true, on: true, categories: [], courses: [] }] };
async function extraQuestions(theme, wname) {
  const L = `${wname} ${theme} added questions`, fill = async (page, pre, ids) => { for (const [id, v] of Object.entries(ids)) await page.fill('#' + pre + id, v); }, msgs = (page, sel) => page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.getClientRects().length && e.textContent).map((e) => e.textContent), sel);
  // The window
  let { ctx, page, state, look } = await open(theme, wname, { signedIn: false, questions: QUESTIONS }); const W = 'dialog.aw', next = () => page.click('#awNext');
  await page.goto(base + '/student-hub'); await page.waitForFunction(() => window.AHApplyWindow); await page.evaluate(() => window.AHApplyWindow.open({ code: 'B0' })); await page.waitForSelector('.aw-chosen'); await next();
  check(`${L} window: new wording and help are shown`, /^Family name/.test(await page.textContent('label[for=aw_surname]')) && /certificate/.test(await page.textContent('#aqh_surname')) && (await page.$$('[data-extra="2"] .aq-opt')).length === 3 && !(await page.$('.aq-opt b')));
  await fill(page, 'aw_', { surname: 'Applicant', firstName: 'Ada', dobD: '5', dobY: '2000' }); await page.selectOption('#aw_dobM', '5'); await page.click('label:has(#aw_genderFemale)'); await look('added questions window', W); await next();
  let m = await msgs(page, '.aw-err'); check(`${L} window: a required one is asked for here`, m.join() === 'Choose an answer.' && (await page.evaluate(() => document.activeElement.id)) === 'aw_q_source', m.join()); await look('added questions message', W);
  await page.click('label:has(#aw_q_source_1)'); check(`${L} window: the message goes once answered`, !(await msgs(page, '.aw-err')).length); await next();
  check(`${L} window: a question for another course is not asked`, !(await page.$('#aw_q_laptop')) && !!(await page.$('#aw_q_years1')));
  await fill(page, 'aw_', { phone: '08012345678', address: '1 Test Street', q_years1: 'two' }); await page.check('#aw_whatsappConsent'); await page.selectOption('#aw_state', 'Lagos'); await next(); m = await msgs(page, '.aw-err'); check(`${L} window: a number is checked`, /Enter a number/.test(m.join()), m.join()); await page.fill('#aw_q_years1', '2');
  // Change the course: its own question appears, and the earlier answers stay.
  await page.click('#awFoot .aw-btn.g'); await page.click('#awFoot .aw-btn.g'); await page.click('#aw_change'); await page.click('label:has(#aw_pickcat1)'); await page.click('label:has(#aw_pickcourse1)'); await next(); check(`${L} window: answers stay after changing the course`, await page.isChecked('#aw_q_source_1')); await next();
  check(`${L} window: the new course brings its question`, !!(await page.$('#aw_q_laptop')) && (await page.inputValue('#aw_q_years1')) === '2'); await look('added questions contact', W); await next(); m = await msgs(page, '.aw-err'); check(`${L} window: and it must be answered`, m.join() === 'Choose an answer.', m.join()); await page.click('label:has(#aw_q_laptop_0)'); await next();
  await page.click('label:has(#aw_q_tools1_0)'); await page.click('label:has(#aw_q_tools1_2)'); await page.fill('#aw_q_aims01', 'Learn BIM'); await page.setInputFiles('#aw_photo', PHOTO); await page.waitForSelector('#awPhotoBox img'); await fill(page, 'aw_', { email: user.email, pw: 'abcd12345' }); await look('added questions photo', W); await next(); await page.waitForSelector('#awPay');
  const sent = state.calls.filter((c) => c[0] === 'save_application_answers').pop()[1]; check(`${L} window: the answers are sent with the version shown`, sent.p_version === 7 && sent.p_courses.join() === 'I1' && JSON.stringify(sent.p_answers) === JSON.stringify({ q_source: 'Facebook', q_laptop: 'Yes', q_years1: '2', q_tools1: ['Pen', 'Tablet'], q_aims01: 'Learn BIM' }), JSON.stringify(sent));
  const sum = await page.innerText('#awBody'); check(`${L} window: the check shows every answer`, /Facebook/.test(sum) && /Pen, Tablet/.test(sum) && /Learn BIM/.test(sum), sum.slice(0, 600)); await look('added questions check', W); await ctx.close();

  // The full page
  ({ ctx, page, state, look } = await open(theme, wname, { questions: QUESTIONS })); const go = () => page.click('#toReview');
  await page.goto(base + '/apply'); await page.waitForSelector('#intake'); await page.click('[data-programme-choice="Beginner"]'); await page.click('.course-option'); await page.click('#toDetails'); await page.waitForSelector('#surname');
  await page.fill('#dob', '2000-05-05'); await page.selectOption('#gender', 'Female'); await go(); m = await msgs(page, '#content .err'); check(`${L} page: new wording, and a required one is asked for`, /^Family name/.test(await page.textContent('label[for=surname]')) && m.join() === 'Choose an answer.', m.join()); { const red = await page.evaluate(() => getComputedStyle(document.querySelector('#e_q_source')).color.match(/\d+/g).map(Number)); check(`${L} page: the message is red`, red[0] > red[1] + 50, red.join()); } await look('added questions page');
  await page.click('label:has(#q_source_0)'); await page.reload(); await page.waitForSelector('#surname', { state: 'attached', timeout: 4000 }).catch(async () => { await page.click('#continueApplication'); await page.waitForSelector('#surname', { state: 'attached' }); }); check(`${L} page: answers are kept after a reload`, await page.isChecked('#q_source_0')); await go();
  await fill(page, '', { phone: '08012345678', address: '1 Test Street' }); await page.check('#whatsappConsent'); await page.selectOption('#state', 'Lagos'); check(`${L} page: a question for another course is not asked`, !(await page.$('#q_laptop'))); await go();
  await page.setInputFiles('#pp', PHOTO); await page.waitForFunction(() => /Ready|saved/.test(document.querySelector('#pv').textContent)); await page.fill('#q_aims01', 'Design homes'); await look('added questions page photo'); await go(); await page.waitForSelector('#paySubmit');
  check(`${L} page: the check shows the answers`, /Friend/.test(await page.textContent('.review-stage')) && /Design homes/.test(await page.textContent('.review-stage'))); await look('added questions page check');
  await page.click('#editProgramme'); await page.waitForSelector('#toDetails'); await page.locator('.course-option').nth(1).click(); await page.click('#toDetails'); await page.waitForSelector('#q_laptop'); check(`${L} page: a newly chosen course's question is asked before the check`, (await page.textContent('#content h1')) === 'Contact details' && (await msgs(page, '#content .err')).join() === 'Choose an answer.');
  await page.click('label:has(#q_laptop_1)'); await go(); await page.waitForSelector('#paySubmit'); await page.check('#confirmDetails'); await page.click('#paySubmit'); await page.waitForSelector('.payment-wait'); const last = state.calls.filter((c) => c[0] === 'save_application_answers').pop()[1]; check(`${L} page: the final answers are sent before payment`, last.p_courses.length === 2 && last.p_answers.q_laptop === 'No' && last.p_answers.q_aims01 === 'Design homes' && last.p_answers.q_source === 'Friend', JSON.stringify(last)); await ctx.close();
}

// V20.13: a current student applies for another intake: a new form opens, not the application they were admitted with.
async function nextIntake(theme, wname) {
  const old = APP({ id: 'a0', intake_id: 'i0', status: 'approved', admission_decision: 'approved', student_id: 'AHS-1' }), { ctx, page, state, label, look } = await open(theme, wname, { app: old }), L = `${label} next intake`;
  await page.goto(base + '/apply?new=1&intake=i1'); await page.waitForSelector('#intake'); check(`${L}: the new form opens with that intake chosen`, (await page.inputValue('#intake')) === 'i1'); check(`${L}: the Student Portal button stays`, await page.locator('#nvPortal').evaluate((b) => !b.hidden)); await look('next intake');
  await page.click('[data-programme-choice="Beginner"]'); await page.click('.course-option'); await page.click('#toDetails'); await page.waitForSelector('#surname'); const c = state.calls.filter((x) => x[0] === 'start_application');
  check(`${L}: a separate application is started for it`, c.length === 1 && c[0][1].p_intake === 'i1', JSON.stringify(c)); await ctx.close();
}

// The parts do not depend on each other, so a few run side by side (each in its own private browser window).
const jobs = widths.flatMap((w) => themes.flatMap((t) => [['full page', applyPage, t, w], ['window', applyWindow, t, w], ['apply now', applyNow, t, w], ['added questions', extraQuestions, t, w], ['office student', officeStudent, t, w], ['next intake', nextIntake, t, w]])).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
const worker = async () => { for (let j; (j = jobs.shift());) { const [name, run, theme, wname] = j; await run(theme, wname).then(() => console.log(`  ${wname} ${theme}: ${name} checked`), (e) => check(`${wname} ${theme}: ${name} can be completed`, false, String(e.message).slice(0, 400))); } };
await Promise.all(Array.from({ length: Number(process.env.JOBS) || 4 }, worker));
await browser.close(); server.close();
console.log(failures ? `\n${failures} of ${checks} form check(s) failed` : `\nAll ${checks} form checks passed`);
process.exit(failures ? 1 : 0);
