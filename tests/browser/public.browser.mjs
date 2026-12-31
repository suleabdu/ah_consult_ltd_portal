#!/usr/bin/env node
/**
 * V20.4.3 real-browser checks of every public page on invented data: nothing is wider than the screen, nothing jumps
 * while loading, text is readable, buttons and headers match, the course guide loads and the payment page shows each result.
 * Every Supabase request is answered here; no real project, account or payment is touched.
 * Run: npm run test:public     Options: WIDTHS=phone  PAGES=/exams,/careers  SHOTS=1 (pictures go to tests/browser/out/public/)
 */
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { layoutProblems, faintText } from './layout-check.mjs';
import { darkRead, darkPieces } from './dark-crawl.mjs';

import { FRONT } from './site.mjs';
const HERE = fileURLToPath(new URL('.', import.meta.url)), OUT = join(HERE, 'out', 'public'), MOCK = 'https://mock.supabase.co';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const WIDTHS = { small: { width: 320, height: 640 }, phone: { width: 375, height: 812 }, tablet: { width: 820, height: 1180 }, laptop: { width: 1366, height: 800 } };
const PAGES = ['/', '/services-architecture', '/services-construction', '/services-interior', '/services-consultancy', '/student-hub', '/how-to-apply', '/exams', '/careers', '/verify-document', '/staff-login', '/admin-register', '/forgot-password', '/apply', '/privacy', '/terms', '/payment-success', '/404'];
const list = (v, all) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : all), widths = list(process.env.WIDTHS, Object.keys(WIDTHS)), pages = list(process.env.PAGES, PAGES), shots = process.env.SHOTS === '1';
if (shots) mkdirSync(OUT, { recursive: true });
const server = createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname); let file = normalize(join(FRONT, p === '/' ? 'index.html' : p)); if (!extname(file)) file += '.html';
  if (!file.startsWith(FRONT) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  // Pictures arrive a little late, as they do on a real connection, so a page that jumps when they land is caught.
  setTimeout(() => res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(readFileSync(file)), /\.(png|jpg|webp)$/.test(file) ? 250 : 0);
}).listen(0);
const base = `http://localhost:${server.address().port}`;

let browser; const channels = process.env.CI ? [undefined] : ['msedge', 'chrome', undefined];
for (const channel of channels) { try { browser = await chromium.launch(channel ? { channel } : {}); break; } catch (e) { if (channel === undefined) throw e; } }
let checks = 0, failures = 0; const check = (name, ok, detail = '') => { checks++; if (!ok) { failures++; console.log(`  FAIL  ${name}${detail ? '  -> ' + detail : ''}`); } };
const now = Math.floor(Date.now() / 1000), b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), iso = new Date().toISOString();
const user = { id: '00000000-0000-4000-8000-0000000000b1', aud: 'authenticated', role: 'authenticated', email: 'applicant@example.test', user_metadata: { full_name: 'Ada Applicant' }, app_metadata: {}, factors: [], created_at: iso };
const session = JSON.stringify({ access_token: b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: user.id, role: 'authenticated', aud: 'authenticated', exp: now + 86400, iat: now, session_id: 's' }) + '.sig', token_type: 'bearer', expires_in: 86400, expires_at: now + 86400, refresh_token: 'r', user });
const ROWS = {
  courses: ['Beginner', 'Intermediate', 'Professional'].flatMap((c) => ['AutoCAD', 'Revit'].map((n, i) => ({ code: c[0] + i, name: n, category: c, fee_ngn: 50000, is_active: true, workflow_status: 'published' }))),
  packages: [{ code: 'FULL', name: 'Full Package', fee_ngn: 165000, is_active: true }], intakes: [{ id: 'i1', label: 'January 2027 intake', is_active: true }],
  public_pages: [{ content: { title: 'How to apply', steps: Array.from({ length: 7 }, (_, i) => ({ title: i ? 'Step ' + (i + 1) : 'Saved step from staff', body: 'Text saved in the admin dashboard. It is about as long as the real guide text, so the page keeps the same shape.' })) }, updated_at: iso }],
  payments: [{ reference: 'AHC-TEST-1', paid_at: iso, paid_ngn: 50000 }], application_courses: [{ course_code: 'B0', fee_ngn: 50000 }], profiles: [{ full_name: 'Ada Applicant' }]
};
async function open(wname, { signedIn = false, app = null, theme = 'light' } = {}) {
  const ctx = await browser.newContext({ viewport: WIDTHS[wname], isMobile: WIDTHS[wname].width < 700, hasTouch: wname !== 'laptop', reducedMotion: 'reduce', serviceWorkers: 'block', colorScheme: theme });
  await ctx.addInitScript(([s, t]) => {
    try { if (s) localStorage.setItem('sb-mock-auth-token', s); localStorage.setItem('ahct_appearance', JSON.stringify({ v: { theme: t } })); } catch { /* storage blocked */ }
    window.__shift = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) window.__shift.push([e.value, (e.sources || []).map((x) => x.node?.id || x.node?.className || x.node?.nodeName).join('+')]); })).observe({ type: 'layout-shift', buffered: true });
  }, [signedIn ? session : null, theme]);
  await ctx.route(/^https?:\/\/(?!localhost)/, (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, name = p.split('/').pop(); if (!req.url().startsWith(MOCK) || p.startsWith('/realtime/')) return route.abort();
    const reply = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(body) });
    if (req.method() === 'OPTIONS') return reply({}); if (p.startsWith('/auth/v1/user')) return reply(user); if (p.startsWith('/rest/v1/rpc/')) return reply(null);
    if (p.startsWith('/rest/v1/')) { const rows = name === 'applications' ? (app ? [app] : []) : ROWS[name] || []; return (req.headers().accept || '').includes('pgrst.object') ? (rows[0] ? reply(rows[0]) : reply({ code: 'PGRST116', message: 'No rows' }, 406)) : reply(rows); }
    return reply({});
  });
  await ctx.route('**/js/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: `window.APP_ENV='local';window.APPLY_CONFIG={SUPABASE_URL:'${MOCK}',SUPABASE_ANON_KEY:'anon-test-key',ENV:'local',LIVE_DATA:false};` }));
  const page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message)); return { ctx, page, errors };
}
async function look(page, errors, label, wname, shot) {
  const m = await page.evaluate((w) => ({ wide: document.documentElement.scrollWidth - w, screen: innerWidth - w, shift: window.__shift.reduce((a, x) => a + x[0], 0), why: window.__shift.filter((x) => x[0] > 0.01).map((x) => x[1]).join(' | ') }), WIDTHS[wname].width);
  check(`${label}: fits the screen`, m.wide <= 1 && m.screen <= 1, JSON.stringify(m)); check(`${label}: does not jump while loading`, m.shift < 0.1, m.shift.toFixed(3) + ' ' + m.why); check(`${label}: no script errors`, !errors.length, errors.join('; ').slice(0, 250));
  { const bad = await page.evaluate(layoutProblems); check(`${label}: text and buttons have room`, !bad.length, bad.slice(0, 6).join(' | ')); }
  if (wname === 'phone' || wname === 'laptop') { const bad = (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()).violations.filter((x) => /critical|serious/.test(x.impact)); check(`${label}: accessibility`, !bad.length, bad.map((x) => x.id + ': ' + x.nodes.slice(0, 4).map((n) => n.target.join(' ') + ' ' + (n.any[0]?.message || '').slice(0, 110)).join(' | ')).join('; ')); }
  if (shots) await page.screenshot({ path: join(OUT, `${shot}_${wname}.png`), fullPage: true });
}
async function publicPage(p, wname) {
  const { ctx, page, errors } = await open(wname), label = `${wname} ${p}`; await page.goto(base + p, { waitUntil: 'load' }); await page.waitForTimeout(1100);
  await look(page, errors, label, wname, p.slice(1) || 'home');
  // One orange, one button shape and one header everywhere.
  const d = await page.evaluate(() => {
    const seen = (e) => e.getClientRects().length > 0, css = (e) => getComputedStyle(e);
    const main = [...document.querySelectorAll('.btn-primary,.cta,.ex-main .btn:not(.g):not(.ex-eye),.side button:not(.lnk):not(.eye),#reqView button.btn,.site-header .btn')].filter((e) => seen(e) && e.offsetHeight > 30 && !e.closest('.ln') && !e.closest('.pw'));
    const h = document.querySelector('header.site-header');
    return { odd: main.filter((e) => css(e).backgroundColor !== 'rgb(148, 95, 8)' || css(e).color !== 'rgb(255, 255, 255)' || css(e).borderRadius !== '10px' || css(e).textTransform !== 'none').map((e) => [e.textContent.trim().slice(0, 25), css(e).backgroundColor, css(e).borderRadius, css(e).textTransform].join(' ')),
      header: h && { links: [...h.querySelectorAll('.links a')].map((a) => a.textContent.trim()).join(), buttons: [...h.querySelectorAll('.btn')].filter(seen).length, wraps: innerWidth > 1180 && h.offsetHeight > 90 } };
  });
  check(`${label}: main buttons share one colour and shape`, !d.odd.length, d.odd.slice(0, 4).join(' | '));
  if (d.header) { const company = /^\/($|services-|careers|privacy|terms)/.test(p); check(`${label}: the standard header menu`, d.header.links === (company ? 'About,Services,Projects,Student Hub,Careers,Contact' : 'AH Consult,Courses,How to apply,Gallery,Exam Portal,Verify a document,Contact'), d.header.links); check(`${label}: one header button at most, on one row`, d.header.buttons <= 1 && !d.header.wraps, JSON.stringify(d.header)); }
  if (p === '/student-hub') {
    const lv = () => page.evaluate(() => [...document.querySelectorAll('.hc-group')].map((g) => g.open)); check(`${label}: courses are listed once, first level open`, (await lv()).join() === 'true,false,false,false' && !(await page.$('#programs-list')), (await lv()).join());
    const head = page.locator('.hc-group > summary').nth(2); await head.scrollIntoViewIfNeeded(); await page.waitForTimeout(150); const y = (await head.boundingBox()).y; await head.click(); await page.waitForTimeout(200); const y2 = (await head.boundingBox()).y;
    check(`${label}: opening a level closes the others and stays in place`, (await lv()).join() === 'false,false,true,false' && Math.abs(y2 - y) < 40, (await lv()).join() + ` moved ${Math.round(y2 - y)}px`);
    await page.fill('#hcFind', 'revit'); check(`${label}: search opens every level with a match`, (await page.locator('.hc-course:visible').count()) === 3); await page.fill('#hcFind', ''); check(`${label}: clearing the search returns to one level`, (await lv()).filter(Boolean).length === 1);
    if (wname === 'laptop') { const n = await page.evaluate(() => document.documentElement.scrollHeight / innerHeight); check(`${label}: the page stays short`, n < 8, n.toFixed(1) + ' screens'); }
  }
  if (p === '/') { const h = await page.evaluate(() => ({ main: [...document.querySelectorAll('.corporate-hero .btn-primary')].map((b) => b.textContent.trim()).join(), lists: document.querySelectorAll('.corp-services,.pr-facts,.journey-choice').length })); check(`${label}: one main button, services shown once`, h.main === 'Start an enquiry' && h.lists === 1, JSON.stringify(h)); }
  if (p === '/how-to-apply') { const t = await page.innerText('main'); check(`${label}: the course list loads`, /AutoCAD/.test(t) && /Full Package/.test(t) && !/could not load/.test(t)); check(`${label}: the guide saved by staff is shown`, /Saved step from staff/.test(t)); }
  if (p === '/student-hub' && WIDTHS[wname].width < 700) { await page.locator('.hub-jump a').last().scrollIntoViewIfNeeded(); const b = await page.locator('.hub-jump a').last().boundingBox(); check(`${label}: the last shortcut can be reached`, b.x >= 0 && b.x + b.width <= WIDTHS[wname].width + 1, JSON.stringify(b)); }
  const ap = await page.evaluate(() => [...document.querySelectorAll('[data-ah-appearance]')].filter((e) => e.getClientRects().length).map((e) => getComputedStyle(e).position)); check(`${label}: the appearance button never floats over text`, !ap.includes('fixed') && ap.length <= 1, ap.join());
  if (p === '/exams') { check(`${label}: the appearance button is beside the menu`, !!(await page.$('.ln-row [data-ah-appearance]'))); await page.click('.ln-row [data-ah-appearance]'); check(`${label}: and opens the settings`, await page.isVisible('.ah-ap-backdrop')); }
  await ctx.close();
}
async function signIn(wname) {
  const { ctx, page, errors } = await open(wname), label = `${wname} returning student`; await page.goto(base + '/apply#signin'); await page.waitForSelector('#go'); await page.waitForTimeout(900);
  const t = await page.innerText('#auth'); check(`${label}: is welcomed back, not asked to start`, /Welcome back to your Student Hub/i.test(t) && !/next chapter/i.test(t)); check(`${label}: the tab says sign in`, (await page.title()) === 'Student sign in | AH Student Hub', await page.title());
  await look(page, errors, label, wname, 'signin'); await page.click('[data-apply-now]'); await page.waitForSelector('dialog.aw[open]', { timeout: 15000 }); check(`${label}: Apply now opens the application window`, new URL(page.url()).pathname === '/student-hub' && !(await page.$('[data-m="up"]'))); await ctx.close();
}
async function payment(wname) {
  const APP = (status) => ({ id: 'a1a1a1a1', user_id: user.id, status, pay_reference: 'AHC-TEST-1', created_at: iso });
  for (const [what, o, want] of [['signed out', {}, 'Please sign in'], ['not paid', { signedIn: true, app: APP('draft') }, 'No confirmed payment yet'], ['paid', { signedIn: true, app: APP('submitted') }, 'Application submitted successfully']]) {
    const { ctx, page, errors } = await open(wname, o), label = `${wname} payment ${what}`; await page.goto(base + '/payment-success'); await page.waitForFunction((t) => document.querySelector('#m h1').textContent === t, want, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500);
    check(`${label}: shows the right result`, (await page.textContent('#m h1')) === want, await page.textContent('#m h1')); const m = await page.evaluate(() => ({ card: document.querySelector('#m').offsetWidth, button: document.querySelector('#m .btns a').offsetHeight, old: /CAD Training Programs/i.test(document.body.innerText) }));
    check(`${label}: a tidy card with a proper button`, m.card <= 560 && m.button >= 44 && !m.old, JSON.stringify(m)); await look(page, errors, label, wname, 'payment_' + what.replace(' ', '_')); await ctx.close();
  }
}
const jobs = widths.flatMap((w) => [...pages.map((p) => [`${w} ${p}`, () => publicPage(p, w)]), ...(pages.includes('/payment-success') ? [[`${w} payment`, () => payment(w)]] : []), ...(pages.includes('/apply') ? [[`${w} sign in`, () => signIn(w)]] : [])]);
// Sharing tags: apps such as WhatsApp need a complete address and a real, reasonably small picture.
function sharing() {
  for (const f of ['index', 'student-hub', 'how-to-apply', 'apply', 'careers', 'recruitment', 'services-architecture', 'services-construction', 'services-interior', 'services-consultancy', 'privacy', 'terms', 'verify-document']) {
    const html = readFileSync(join(FRONT, f + '.html'), 'utf8'), tag = (n) => [...html.matchAll(new RegExp(`<meta (?:property|name)="${n}" content="([^"]+)"`, 'g'))].map((m) => m[1]);
    const img = tag('og:image'), file = join(FRONT, new URL(img[0] || 'x:/none').pathname), pic = existsSync(file) ? readFileSync(file) : null;
    check(`sharing ${f}: one complete set of tags`, ['og:title', 'og:description', 'og:url', 'og:image', 'og:image:alt', 'twitter:card'].every((n) => tag(n).length === 1) && /^https:/.test(img[0]) && /^https:/.test(tag('og:url')[0]) && tag('twitter:card')[0] === 'summary_large_image');
    // JPEG size is held in the start-of-frame marker.
    let size = ''; if (pic) for (let i = 2; i < pic.length;) { if (pic[i + 1] >= 0xc0 && pic[i + 1] <= 0xc2) { size = pic.readUInt16BE(i + 7) + 'x' + pic.readUInt16BE(i + 5); break; } i += 2 + pic.readUInt16BE(i + 2); }
    check(`sharing ${f}: the picture is 1200x630 and under 300 KB`, size === '1200x630' && pic.length < 300 * 1024, `${size} ${pic?.length}`);
  }
}
// Photo areas: a drawing while nothing is published, the photograph once it is.
async function photoAreas(wname, published) {
  const label = `${wname} photo areas ${published ? 'with' : 'without'} photographs`, photo = '/assets/brand/hero-default.jpg', { ctx, page, errors } = await open(wname);
  if (published) await ctx.route(/\/rest\/v1\/(site_settings|gallery_items)/, (r) => r.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(/site_settings/.test(r.request().url()) ? [{ key: 'images', value: { svc_interior: photo } }] : [{ id: 'g1', image_url: photo, caption: 'Finished house', alt_text: 'A finished house' }]) }));
  await page.goto(base + '/services-interior', { waitUntil: 'load' }); await page.waitForTimeout(900);
  const s = await page.evaluate(() => { const e = document.querySelector('.service-art'), i = e.querySelector('img'), b = e.getBoundingClientRect(), q = i?.getBoundingClientRect(); return { drawing: /art-interior/.test(getComputedStyle(e).backgroundImage), ratio: b.width / b.height, covers: q ? Math.abs(q.width - b.width) < 2 && Math.abs(q.height - b.height) < 2 : null, tag: e.querySelector('.service-art-tag').getClientRects().length > 0 }; });
  check(`${label}: service page`, s.drawing && s.ratio > 1.2 && s.ratio < 1.6 && (published ? s.covers === true && s.tag : s.covers === null && !s.tag), JSON.stringify(s));
  await page.goto(base + '/', { waitUntil: 'load' }); await page.waitForTimeout(900);
  const h = await page.evaluate(() => ({ photos: document.querySelectorAll('#project-highlights .project-photo img').length, panel: document.querySelectorAll('#project-highlights .project-soon').length, ask: document.querySelector('.project-soon a')?.getAttribute('href'), intro: !document.querySelector('#project-intro').hidden, wide: document.documentElement.scrollWidth - innerWidth }));
  check(`${label}: homepage`, h.wide <= 1 && (published ? h.photos === 1 && !h.panel && h.intro : !h.photos && h.panel === 1 && h.ask === '#consult' && !h.intro), JSON.stringify(h));
  check(`${label}: no script errors`, !errors.length, errors.join('; ')); await ctx.close();
}
// The Exam page has a theme button, so it must also be readable in the dark theme.
// V20.14: signed in to the Exam Portal. No score shows, even if one were sent, and the full result opens with the same details.
async function examScores(wname, theme) {
  const label = `${wname} exam scores ${theme}`, { ctx, page, errors } = await open(wname, { theme }), tried = [], cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, day = (d) => new Date(Date.now() - d * 864e5).toISOString();
  const exam = (id, title, x) => ({ id, title, course_name: 'AutoCAD Essentials', status: 'published', duration_minutes: 60, question_count: 10, total_marks: 60, opens_at: day(9), closes_at: day(4), attempts_allowed: 1, attempts_used: 0, history: [], ...x });
  const LIST = { name: 'Ada <b>Student</b>', candidate_ref: 'AHS-2027-001', pass: 'test-pass', server_now: iso, exams: [exam('e1', 'AutoCAD final', { attempt_status: 'graded', result_ready: true, graded_score: 42, graded_max: 60, graded_passed: true, submitted_at: day(6), exam_mode: 'online' }), exam('e2', 'Drafting on paper', { attempt_status: 'graded', result_ready: true, absent: true, graded_score: 0, graded_max: 60, question_count: 0, exam_mode: 'paper', submitted_at: day(5) }),
    exam('e3', 'Model making', { exam_mode: 'practical', question_count: 0, closes_at: null }), exam('e5', 'Detailing', { attempt_status: 'in_progress', attempts_used: 1, attempt_no: 1, deadline_at: day(-1), closes_at: null, document_required: true, allowed_file_types: ['pdf'], max_file_mb: 10 }), exam('e4', 'Sketching', { attempt_status: 'submitted', submitted_at: day(1), score: 99 })] };
  await ctx.route(MOCK + '/functions/v1/exam-portal', (r) => r.fulfill({ contentType: 'application/json', headers: cors, body: r.request().method() === 'OPTIONS' ? '' : JSON.stringify((r.request().postDataJSON() || {}).action === 'login' ? LIST : (r.request().postDataJSON() || {}).action === 'start' ? PAPER : { open: [], upcoming: [] }) }));
  const PAPER = { attempt_id: 'a1', session: 's', server_now: iso, deadline_at: day(-1), resumed: true, attempt_no: 1, attempts_allowed: 1, answers: { q1: 1 }, exam: { id: 'e5', title: 'Detailing', duration_minutes: 60, instructions: 'Answer every question.', requirements: 'A ruler', document_required: true, document_instructions: 'Upload your drawing.', allowed_file_types: ['pdf'], max_file_mb: 10 }, questions: [{ id: 'q1', kind: 'single', prompt: 'Which command draws a line?', options: ['ARC', 'LINE'], marks: 2, required: true }, { id: 'q2', kind: 'multiple', prompt: 'Which are layers?', options: ['Walls', 'Doors'], marks: 2 }, { id: 'q3', kind: 'short', prompt: 'Name a view.', options: [], marks: 1 }, { id: 'q4', kind: 'essay', prompt: 'Explain scale.', options: [], marks: 5 }] };
  await ctx.route(MOCK + '/auth/v1/token**', (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ headers: cors, body: '' }); const pw = r.request().postDataJSON().password; tried.push(pw); return tried.personal ? r.fulfill({ status: 400, contentType: 'application/json', headers: cors, body: '{"code":400,"error_code":"invalid_credentials","msg":"Invalid login credentials"}' }) : r.fulfill({ contentType: 'application/json', headers: cors, body: session }); });
  await ctx.route('**/portal', (r) => r.fulfill({ contentType: 'text/html', body: '<h1>Portal</h1>' }));
  await page.goto(base + '/exams', { waitUntil: 'load' }); await page.fill('#exEmail', 'applicant@example.test'); await page.fill('#exId', 'ahs-2027-001'); await page.click('#exGo'); await page.waitForSelector('.ex-score');
  await page.waitForFunction(() => /Marked/.test(document.querySelector('#exRoot').innerText)).catch(() => {}); const t = await page.innerText('#exRoot'); check(`${label}: shows what is marked and the absence, never a score`, /Marked/.test(t) && /Your result opens when/.test(t) && /recorded as absent/.test(t) && !/42|70%|\b99\b/.test(t) && (await page.$$('.ex-card [data-full-result]')).length === 2, t.slice(0, 500)); check(`${label}: a practical exam explains itself and has no Start button`, /This exam is a practical/.test(t) && !(await page.$('[data-start=e3]')));
  await look(page, errors, label, wname, 'exam_scores_' + theme); { const bad = await (theme === 'dark' ? darkRead(page, { min: 7 }) : page.evaluate(faintText, { min: 4.5 })); check(`${label}: every word is easy to read`, !bad.length, bad.slice(0, 40).join(' | ')); }
  await page.click('.ex-card [data-start=e5]'); await page.click('#exBegin'); await page.waitForSelector('.ex-q'); await page.waitForTimeout(300); { const bad = await (theme === 'dark' ? darkRead(page, { min: 7 }) : page.evaluate(faintText, { min: 4.5 })); check(`${label}: every word of the exam paper is easy to read`, !bad.length, bad.slice(0, 40).join(' | ')); } if (shots) await page.screenshot({ path: join(OUT, `exam_paper_${theme}_${wname}.png`) });
  page.on('dialog', (d) => d.accept()); await page.evaluate(() => sessionStorage.removeItem('ahct_exam_paper')); await page.reload(); await page.waitForSelector('.ex-score');
  if (theme === 'dark') { tried.personal = true; await page.click('.ex-card [data-full-result]'); await page.waitForURL(/\/apply\?next=results/); check(`${label}: a personal password is asked for, with the email filled in`, tried.length >= 1, tried.join()); await page.waitForSelector('#go'); check(`${label}: and says why`, /password you chose/.test(await page.innerText('#auth')) && (await page.inputValue('#authForm input[type=email]')) === 'applicant@example.test', (await page.innerText('#auth')).slice(0, 300)); }
  else { await page.click('.ex-card [data-full-result]'); await page.waitForURL(/\/portal#results/); check(`${label}: the full result opens without signing in again`, tried.join() === 'AHS-2027-001', tried.join()); }
  await ctx.close();
}
// Sits a whole exam: one question at a time, mixed options, a picture, marked for review, the check page, a dropped connection, and a second exam in the same tab.
async function sitExam(wname, theme) {
  let steps = 0;
  const label = `${wname} sit an exam ${theme}`, { ctx, page, errors } = await open(wname, { theme }), sent = [], cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }; const state = {}; let down = false, end = 3600e3;
  const at = (ms) => new Date(Date.now() + ms).toISOString(), png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const exam = (id) => ({ id, title: 'Drawing ' + id, status: 'published', duration_minutes: 60, question_count: 5, total_marks: 9, attempts_allowed: 1, attempts_used: 0, history: [], layout: 'single', late_minutes: 10, code_required: id === 'two' });
  const paper = (id) => ({ attempt_id: 'at-' + id, session: 'x', server_now: at(0), deadline_at: at(end), attempt_no: 1, attempts_allowed: 1, answers: {}, state: {}, exam: { ...exam(id), instructions: 'Answer every question.' }, questions: [
    { id: 'q1', kind: 'single', prompt: 'Which room is largest?', options: ['Kitchen', 'Lounge', 'Store'], option_order: [2, 0, 1], marks: 2, required: true, image_url: png, image_alt: 'A floor plan' }, { id: 'q2', kind: 'multiple', prompt: 'Which are layers?', options: ['Walls', 'Doors', 'A very long option that has to wrap on a phone because it says much more than the others do'], marks: 2 },
    { id: 'q3', kind: 'true_false', prompt: 'A section is a cut.', options: ['True', 'False'], marks: 1 }, { id: 'q4', kind: 'short', prompt: 'Name a view.', options: [], marks: 1 }, { id: 'q5', kind: 'essay', prompt: 'Explain scale.', options: [], marks: 3 }] });
  await ctx.route(MOCK + '/functions/v1/exam-portal', (r) => {
    if (r.request().method() === 'OPTIONS') return r.fulfill({ headers: cors, body: '' }); const b = r.request().postDataJSON() || {}; if (down) return r.abort(); sent.push(b); if (b.action === 'start') state[b.exam_id] = 'in_progress'; if (b.action === 'submit') state[sent.filter((x) => x.action === 'start').pop().exam_id] = 'submitted';
    if (b.action === 'start' && b.exam_id === 'two' && b.code !== '123 456') { delete state.two; return r.fulfill({ status: 409, contentType: 'application/json', headers: cors, body: JSON.stringify({ error: 'That start code is not right. Check it with the invigilator and try again.', code: 'CODE_WRONG' }) }); }
    r.fulfill({ contentType: 'application/json', headers: cors, body: JSON.stringify(b.action === 'login' ? { name: 'Ada Student', candidate_ref: 'A1', pass: 'test-pass', server_now: at(0), exams: ['one', 'two'].map((id) => ({ ...exam(id), ...(state[id] ? { attempt_status: state[id], attempts_used: 1, submitted_at: at(0), deadline_at: at(end) } : {}) })) } : b.action === 'start' ? paper(b.exam_id) : b.action === 'save' ? { server_now: at(0), deadline_at: at(end) } : b.action === 'submit' ? { submitted_at: at(0), auto_submitted: b.auto, late_kept: b.auto } : { open: [], upcoming: [] }) });
  });
  const here = () => page.innerText('.ex-q:not([hidden]) .ex-q-no'), next = () => page.click('[data-next]');
  await page.goto(base + '/exams', { waitUntil: 'load' });
  // Practice first: nothing is sent.
  await page.click('[data-practice]'); await page.waitForSelector('.ex-step'); await page.locator('.ex-q:not([hidden]) .ex-opt').nth(1).click(); await next(); await next();
  check(`${label}: the practice picture shows`, await page.evaluate(() => document.querySelector('.ex-q:not([hidden]) .ex-pic img')?.naturalWidth > 0));
  await next(); await next(); await next(); await page.click('#exSubmit'); await page.waitForTimeout(200); check(`${label}: practice asks for the required answer only when it is missing`, !!(await page.$('#exSubAgree'))); await page.check('#exSubAgree'); await page.click('#exSubGo'); await page.waitForSelector('.ex-done');
  check(`${label}: practice ends with a score and sends nothing`, /1 of 4/.test(await page.innerText('.ex-done')) && !sent.some((b) => /start|save|submit/.test(b.action))); await page.click('[data-back]');
  await page.fill('#exEmail', 'a@example.test'); await page.fill('#exId', 'A1'); await page.click('#exGo'); await page.click('.ex-card [data-start=one]'); await page.check('#exAgree'); await page.click('#exBegin'); await page.waitForSelector('.ex-step');
  check(`${label}: one question is on screen`, (await page.locator('.ex-q:visible').count()) === 1 && /Question 1/i.test(await here()));
  check(`${label}: options follow the candidate's own order`, (await page.locator('.ex-q:not([hidden]) .ex-opt span').allInnerTexts()).join() === 'Store,Kitchen,Lounge');
  await look(page, errors, label, wname, 'exam_sit_' + theme); { const bad = await (theme === 'dark' ? darkRead(page, { min: 7 }) : page.evaluate(faintText, { min: 4.5 })); check(`${label}: every word is easy to read`, !bad.length, bad.slice(0, 40).join(' | ')); }
  await page.click('.ex-pic-open'); check(`${label}: the picture opens larger`, await page.isVisible('.ex-zoom img')); await page.keyboard.press('Escape'); check(`${label}: and closes`, !(await page.$('.ex-zoom')));
  await page.keyboard.press('b'); check(`${label}: the B key chooses the second option shown`, (await page.locator('.ex-q:not([hidden]) input:checked').getAttribute('value')) === '0'); await page.keyboard.press('r'); await page.keyboard.press('n');
  check(`${label}: N goes to the next question`, /Question 2/i.test(await here())); await page.keyboard.press('n'); await page.keyboard.press('n'); await page.fill('.ex-q:not([hidden]) .ex-answer', 'plan'); await page.locator('.ex-q:not([hidden]) .ex-answer').press('n');
  check(`${label}: letters typed in an answer stay in the answer`, /Question 4/i.test(await here()) && (await page.inputValue('.ex-q:not([hidden]) .ex-answer')) === 'plann');
  await next(); await next(); const sum = (await page.innerText('.ex-check-page')).replace(/\s+/g, ' '); check(`${label}: the check page counts the answers`, /Answered 2 Not answered 3 Marked for review 1/i.test(sum), sum);
  if (theme === 'dark') { const faint = await darkRead(page, { min: 6.5 }); check(`${label}: words are easy to read at step ${++steps}`, !faint.length, faint.slice(0, 12).join(' | ')); } { const bad = await page.evaluate(layoutProblems); check(`${label}: the check page has room`, !bad.length, bad.slice(0, 6).join(' | ')); } if (shots) await page.screenshot({ path: join(OUT, `exam_check_${theme}_${wname}.png`), fullPage: true });
  await page.waitForTimeout(3000); const last = sent.filter((b) => b.action === 'save').pop(); check(`${label}: answers and marks for review are saved`, last?.answers.q1 === 0 && last.state.review.join() === 'q1' && last.state.seen.length === 5, JSON.stringify(last));
  await page.click('[data-goto="1"]'); check(`${label}: a question opens from the check page`, /Question 2/i.test(await here()));
  page.on('dialog', (d) => d.accept()); await page.reload(); await page.waitForSelector('.ex-step');
  check(`${label}: a refresh keeps the answers and the place`, /Question 2/i.test(await here()) && (await page.locator('.ex-nav .is-done').count()) === 2 && (await page.locator('.ex-nav .is-marked').count()) === 1);
  await page.click('#exSubmitTop'); await page.check('#exSubAgree'); await page.click('#exSubGo'); await page.waitForSelector('.ex-done'); end = 4000; await page.click('#exBack');
  // The second exam in the same tab: the connection drops, time runs out, then it comes back.
  await page.click('.ex-card [data-start=two]'); await page.check('#exAgree'); await page.fill('#exCode', '999999'); await page.click('#exBegin'); await page.waitForSelector('#exCodeErr:not([hidden])');
  check(`${label}: a wrong start code keeps the window open and says why`, /not right/.test(await page.innerText('#exCodeErr')) && (await page.isEnabled('#exBegin'))); if (theme === 'dark') { const faint = await darkRead(page, { min: 6.5 }); check(`${label}: words are easy to read at step ${++steps}`, !faint.length, faint.slice(0, 12).join(' | ')); } { const bad = await page.evaluate(layoutProblems); check(`${label}: the start window has room`, !bad.length, bad.slice(0, 6).join(' | ')); } if (shots) await page.screenshot({ path: join(OUT, `exam_code_${theme}_${wname}.png`) });
  await page.fill('#exCode', '123 456'); await page.click('#exBegin'); await page.waitForSelector('.ex-step'); down = true; await page.locator('.ex-q:not([hidden]) .ex-opt').first().click();
  await page.waitForSelector('.ex-wait', { timeout: 15000 }); check(`${label}: when time ends without a connection, it says the answers are safe and stays open`, /Keep this page open/.test(await page.innerText('.ex-wait')) && (await page.locator('.ex-q:not([hidden]) input').first().isDisabled()));
  down = false; await page.waitForSelector('.ex-done', { timeout: 15000 }); const s2 = sent.filter((b) => b.action === 'submit').pop(); check(`${label}: and the last answers are sent when it is back`, s2.auto === true && s2.answers.q1 === 2 && s2.seq > 0 && /arrived late/.test(await page.innerText('.ex-done')), JSON.stringify(s2));
  check(`${label}: no script errors while sitting`, !errors.length, errors.join(' | ')); await ctx.close();
}
async function darkExams(wname) { const { ctx, page, errors } = await open(wname, { theme: 'dark' }); await page.goto(base + '/exams', { waitUntil: 'load' }); await page.waitForTimeout(1100); check(`${wname} /exams dark: the dark theme is on`, (await page.evaluate(() => document.documentElement.dataset.ahTheme)) === 'dark'); await look(page, errors, `${wname} /exams dark`, wname, 'exams_dark'); await darkPieces(page, `${wname} /exams dark`, check); { const bad = await darkRead(page, { min: 7 }); check(`${wname} /exams dark: every word is easy to read`, !bad.length, bad.slice(0, 40).join(' | ')); } await ctx.close(); }
if (pages.includes('/exams')) for (const w of widths) jobs.push([`${w} exams dark`, () => darkExams(w)], [`${w} exam scores`, () => examScores(w, 'light')], [`${w} exam scores dark`, () => examScores(w, 'dark')], ...([[`${w} sit an exam`, () => sitExam(w, 'light')], [`${w} sit an exam dark`, () => sitExam(w, 'dark')]]));
if (pages.includes('/')) { sharing(); for (const w of widths) for (const on of [false, true]) jobs.push([`${w} photo areas`, () => photoAreas(w, on)]); }
await Promise.all(Array.from({ length: Number(process.env.JOBS) || 4 }, async () => { while (jobs.length) { const [name, run] = jobs.shift(); await run().catch((e) => check(`${name}: can be checked`, false, e.message.split('\n')[0])); } }));
await browser.close(); server.close();
console.log(failures ? `\n${failures} of ${checks} public page check(s) failed` : `\nAll ${checks} public page checks passed`); process.exit(failures ? 1 : 0);
