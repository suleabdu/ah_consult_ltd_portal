#!/usr/bin/env node
/**
 * Real-step tests (V20.7). Unlike tests/browser, nothing is pretended here: the pages talk to a real local Supabase
 * (database, sign-in, file storage and server functions) started on a throw-away GitHub machine, and every step is
 * checked in the database afterwards. One person's whole path is walked: apply and pay by transfer, finance approves,
 * admissions approves, Student Portal, own-data download, sit an exam, marking, attendance and CA, full result.
 *
 * Run (Docker, about 3 GB of free memory):  npx supabase@2.119.0 start  then  node tests/stack/journey.mjs
 * Refuses anything that is not a local Supabase.
 */
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { chromium } from 'playwright';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..'), FRONT = join(ROOT, 'frontend'), OUT = join(ROOT, 'tests', 'stack', 'out');
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(execFileSync('npx', ['--yes', 'supabase@2.119.0', 'status', '-o', 'env'], { cwd: ROOT, encoding: 'utf8', shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').map((l) => /^(\w+)="?(.*?)"?\r?$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
const API = env.API_URL, ANON = env.ANON_KEY, SERVICE = env.SERVICE_ROLE_KEY;
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(API || '')) { console.error('A local Supabase is needed (npx supabase start).'); process.exit(1); }

const db = createClient(API, SERVICE, { auth: { persistSession: false } }), password = randomBytes(12).toString('hex') + 'Aa1';
const must = (r, what) => { if (r.error) throw Error(what + ': ' + r.error.message); return r.data; };
let checks = 0, failures = 0;
const check = (name, ok, detail = '') => { checks++; console.log((ok ? '  ok    ' : '  FAIL  ') + name + (ok ? '' : '  -> ' + String(detail).slice(0, 400))); if (!ok) { failures++; if (process.env.CI) console.log('::error::' + name + ' -> ' + String(detail).replace(/\s+/g, ' ').slice(0, 600)); } };

// ---- the site, pointed at the local Supabase. The pages insist on a supabase.co address, so requests to this invented one are
// handed to the local system. ----
const SITE_API = 'https://practice.supabase.co';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const server = createServer((req, res) => {
  let path = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (path === '/') path = '/index.html';
  if (path === '/js/config.js') return res.writeHead(200, { 'content-type': 'text/javascript' }).end(`window.APP_ENV='local';window.APPLY_CONFIG={SUPABASE_URL:'${SITE_API}',SUPABASE_ANON_KEY:'${ANON}',ENV:'local',LIVE_DATA:false};`);
  let file = normalize(join(FRONT, path)); if (!extname(file) && existsSync(file + '.html')) file += '.html';
  if (!file.startsWith(FRONT) || !existsSync(file) || statSync(file).isDirectory()) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' }).end(readFileSync(file));
}).listen(0);
const base = `http://localhost:${server.address().port}`;

// ---- people and settings an academy already has ----
const people = {};
for (const [key, role, name] of [['finance', 'finance', 'Fola Finance'], ['admissions', 'administrator', 'Ade Admin'], ['officer', 'exam_officer', 'Eno Officer'], ['academic', 'academic', 'Cole Coordinator'], ['registrar', 'registrar', 'Rita Registrar'], ['other', null, 'Someone Else']]) {
  const email = key + '@example.test', u = must(await db.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: name } }), key).user;
  people[key] = { id: u.id, email, name };
  if (role) must(await db.from('staff').upsert({ id: u.id, full_name: name, email, role, status: 'approved' }), key + ' staff');
}
must(await db.from('courses').upsert({ code: 'REAL-1', name: 'Practice Drafting', category: 'Beginner', fee_ngn: 50000, is_active: true, workflow_status: 'published' }), 'course');
must(await db.from('intakes').update({ is_active: false }).neq('label', 'Practice intake'), 'old intakes');
const soon = new Date(Date.now() + 40 * 86400e3), at = (n) => new Date(Date.now() + n * 86400e3).toISOString();
// V20.32: planning is never stopped: an intake can be made before any calendar is published.
{ const row = { label: 'Too early', year: soon.getUTCFullYear(), month: 1, opens_at: at(-1), closes_at: at(30), is_active: true }, early = await db.from('intakes').insert(row).select('id').single(); check('0 an intake can be made before an academic calendar is published', !early.error && !!early.data?.id, JSON.stringify(early)); if (early.data) must(await db.from('intakes').delete().eq('id', early.data.id), 'removing the early intake'); }
{ const cal = must(await db.from('academic_calendars').insert({ session_label: 'Practice', title: 'Practice session', starts_on: at(-10).slice(0, 10), ends_on: at(60).slice(0, 10) }).select().single(), 'calendar'); // Every period runs at once here, because the whole session is walked in a few minutes.
  must(await db.from('academic_calendar_periods').insert(['admissions', 'teaching', 'ca', 'exams', 'results'].map((kind) => ({ calendar_id: cal.id, kind, title: kind, starts_at: at(-5), ends_at: at(50) }))), 'periods'); const c = createClient(API, ANON, { auth: { persistSession: false } }); must(await c.auth.signInWithPassword({ email: people.academic.email, password }), 'coordinator'); must(await c.rpc('academic_calendar_set_status', { p_id: cal.id, p_status: 'published' }), 'publishing the calendar'); }
must(await db.from('institution_document_identity').update({ postal_address: '1 Practice Street, Bauchi', phone: '+234 800 000 0001, +234 800 000 0002', updated_by: people.admissions.id }).eq('id', true), 'letterhead');
const intake = must(await db.from('intakes').insert({ label: 'Practice intake', year: soon.getUTCFullYear(), month: soon.getUTCMonth() + 1, opens_at: new Date(Date.now() - 86400e3).toISOString(), closes_at: new Date(Date.now() + 30 * 86400e3).toISOString(), is_active: true }).select().single(), 'intake');
must(await db.from('payment_providers').update({ is_default: false }).eq('is_default', true), 'old payment methods');
must(await db.from('payment_providers').insert({ kind: 'manual', label: 'Practice bank', mode: 'test', enabled: true, is_default: true, config: { bank_name: 'Practice Bank', account_name: 'Practice Academy', account_number: '0123456789' } }), 'payment method');

const browser = await chromium.launch(), errors = [];
async function open(name, viewport = { width: 1366, height: 800 }) {
  const ctx = await browser.newContext({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block', acceptDownloads: true }); ctx.setDefaultTimeout(20000);
  await ctx.route(SITE_API + '/**', async (route) => { try { await route.fulfill({ response: await route.fetch({ url: route.request().url().replace(SITE_API, API) }) }); } catch { await route.abort().catch(() => {}); } });
  const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(name + ': ' + e.message)); return { ctx, page };
}
const stop = async (page, what, e) => { await page.screenshot({ path: join(OUT, what.replace(/\W+/g, '_') + '.png'), fullPage: true }).catch(() => {}); check(what, false, `${e.message.split('\n')[0]} | ${page.url()} | ${(await page.evaluate(() => (document.querySelector('dialog[open],.mdl') || document.body).innerText).catch(() => '')).slice(0, 450)}`); };
const part = async (what, page, work) => { try { await work(); return true; } catch (e) { await stop(page, what, e); return false; } };
const signIn = async (page, who) => { await page.goto(base + '/staff-login'); await page.fill('#em', people[who].email); await page.fill('#pw', password); await page.click('#go'); await Promise.race([page.waitForURL(/admin-dashboard/), page.waitForSelector('#mfaSkip', { state: 'visible' }).then(() => page.click('#mfaSkip'))]); await page.waitForURL(/admin-dashboard/); await page.waitForSelector('[data-v]', { state: 'attached' }); };
const app = async () => must(await db.from('applications').select('*').eq('user_id', people.student.id).maybeSingle(), 'application');
// Any small ink-like picture will do for people who sign through the server; finance draws one in the page.
const ink = await (async () => { const pg = await (await browser.newContext()).newPage(), out = await pg.evaluate(() => { const c = document.createElement('canvas'); c.width = 300; c.height = 90; const g = c.getContext('2d'); g.lineWidth = 4; g.strokeStyle = '#151f28'; g.beginPath(); for (let i = 0; i < 280; i += 4) g.lineTo(10 + i, 45 + Math.sin(i / 14) * 30); g.stroke(); return c.toDataURL('image/png'); }); await pg.context().close(); return out; })();
const sign = async (client) => must(await client.rpc('my_signature_save', { p_image: ink, p_method: 'drawn' }), 'signature');
const as = async (who) => { const c = createClient(API, ANON, { auth: { persistSession: false } }); must(await c.auth.signInWithPassword({ email: people[who].email, password }), who + ' sign-in'); return c; };

async function journey() {
  // 1. A new person applies on a phone and says they have paid.
  const s = await open('applicant', { width: 375, height: 812 }), p = s.page, next = () => p.click('#awNext'); people.student = { email: 'ada@example.test' };
  if (!(await part('1 applying', p, async () => {
    await p.goto(base + '/student-hub'); await p.waitForFunction(() => window.AHApplyWindow); await p.evaluate(() => window.AHApplyWindow.open({ code: 'REAL-1' })); await p.waitForSelector('.aw-chosen'); await next();
    await p.fill('#aw_surname', 'Okoro'); await p.fill('#aw_firstName', 'Ada'); await p.fill('#aw_dobD', '5'); await p.selectOption('#aw_dobM', '5'); await p.fill('#aw_dobY', '2000'); await p.click('label:has(#aw_genderFemale)'); await next();
    await p.fill('#aw_phone', '08012345678'); await p.check('#aw_whatsappConsent'); await p.selectOption('#aw_state', 'Lagos'); await p.fill('#aw_address', '1 Practice Street'); await next();
    await p.setInputFiles('#aw_photo', join(FRONT, 'assets', 'brand', 'ah-logo.png')); await p.waitForFunction(() => /Ready/.test(document.querySelector('#awPhotoInfo').textContent)); await p.fill('#aw_email', people.student.email); await p.fill('#aw_pw', password); await next();
    await p.waitForSelector('#awPay'); await p.check('#aw_confirm'); await p.click('#awPay'); await p.waitForSelector('#awVerify');
    check('1 the applicant is shown the account and the right amount', /0123456789/.test(await p.innerText('dialog.aw')) && /50,000/.test(await p.innerText('dialog.aw')), await p.innerText('dialog.aw'));
    await p.click('#awVerify'); await p.waitForFunction(() => /accounts office has been notified/.test(document.querySelector('#awPayState').textContent));
  }))) return;
  people.student.id = must(await db.from('profiles').select('id').eq('email', people.student.email).single(), 'profile').id;
  let a = await app(); check('1 one application is saved, waiting for payment, at the price in the database', a && a.status === 'pending_payment' && a.total_ngn === 50000 && a.form_data.surname === 'Okoro' && !!a.payment_claimed_at && !a.student_id, JSON.stringify(a));
  check('1 the photo is really stored', !must(await db.storage.from('passports').download(a.passport_path), 'photo').error); check('1 nobody is admitted by paying a claim', a.admission_decision !== 'approved');

  // 2. What people must not be able to do, with real sign-ins.
  const mine = await as('student'), other = await as('other');
  check('2 an applicant cannot approve their own payment', !!(await mine.rpc('admin_review_payment', { p_app: a.id, p_decision: 'approved' })).error); check('2 or admit themselves', !!(await mine.rpc('admin_set_admission', { p_app: a.id, p_decision: 'approved' })).error);
  await mine.from('applications').update({ status: 'paid', total_ngn: 1 }).eq('id', a.id); a = await app(); check('2 or change the status or price', a.status === 'pending_payment' && a.total_ngn === 50000, JSON.stringify(a));
  check('2 another person cannot see the application or photo', (await other.from('applications').select('id')).data?.length === 0 && !!(await other.storage.from('passports').download(a.passport_path)).error);

  // 3. Finance approves the transfer.
  const f = await open('finance'); if (!(await part('3 finance approves the payment', f.page, async () => { await signIn(f.page, 'finance'); await f.page.goto(base + '/admin-dashboard#payments'); const approve = async () => { await f.page.click(`[data-pay=approved][data-id="${a.id}"]`); const ok = f.page.locator('.mdl #ok'); await Promise.race([ok.waitFor({ timeout: 4000 }).then(() => ok.click()).catch(() => {}), f.page.waitForTimeout(4500)]); };
    await approve(); await f.page.waitForSelector('#sgPad'); check('3 finance cannot approve before signing', !(await app()).paid_at); const b = await f.page.locator('#sgPad').boundingBox(); await f.page.mouse.move(b.x + 40, b.y + 90); await f.page.mouse.down(); for (let i = 1; i < 30; i++) await f.page.mouse.move(b.x + 40 + i * 7, b.y + 90 + Math.sin(i) * 45); await f.page.mouse.up(); await f.page.click('#sgSave'); await f.page.waitForSelector('#sgPad', { state: 'detached' }); await f.page.evaluate(() => document.querySelectorAll('.mdl').forEach((m) => m.remove())); await approve(); for (let i = 0; i < 20 && !(await app()).paid_at; i++) await f.page.waitForTimeout(500); }))) return;
  a = await app(); check('3 the payment is recorded once, in full', !!a.paid_at && must(await db.from('payments').select('*').eq('application_id', a.id), 'payments').filter((x) => x.paid_ngn === 50000).length === 1, JSON.stringify(a));
  const denied = await (await as('finance')).rpc('admin_set_admission', { p_app: a.id, p_decision: 'approved' }); check('3 finance cannot admit students', !!denied.error); await f.ctx.close();

  // 4. The applicant's application is submitted, and admissions approves it.
  if (!(await part('4 the application is submitted', p, async () => { await p.click('#awVerify'); await p.waitForSelector('.aw-done'); }))) return;
  a = await app(); check('4 it is submitted with a student ID', a.status !== 'paid' && !!a.student_id, JSON.stringify(a));
  check('3 the payment carries the signature of finance', must(await db.from('payments').select('approval_signature').eq('application_id', a.id), 'receipt').every((x) => !!x.approval_signature)); await sign(await as('admissions'));
  const d = await open('admissions'); if (!(await part('4 admissions approves', d.page, async () => { await signIn(d.page, 'admissions'); await d.page.goto(base + '/admin-dashboard#apps'); await d.page.locator(`[data-id="${a.id}"]`).first().click(); await d.page.waitForSelector('.mdl'); const go = d.page.locator('.mdl [data-x=adm][data-d=approved]'); if (await go.count()) await go.click(); for (let i = 0; i < 20 && (await app()).admission_decision !== 'approved'; i++) await d.page.waitForTimeout(500); }))) return;
  a = await app(); check('4 the student is admitted', a.admission_decision === 'approved', JSON.stringify(a));

  // 5. The student opens the Student Portal and downloads their own records.
  p.on('dialog', (x) => x.accept());
  if (!(await part('5 the Student Portal opens', p, async () => { await p.goto(base + '/apply?stay=1#status'); await p.waitForSelector('.status-overview'); await p.getByRole('button', { name: /student portal/i }).first().click(); await p.waitForURL(/\/portal/); await p.waitForSelector('[data-v]', { state: 'attached' }); }))) return;
  await part('5 own-data download', p, async () => {
    await p.goto(base + '/portal#profile'); await p.click('#mdOpen'); await p.fill('#mdPw', 'not-the-password'); await p.click('#mdForm button'); await p.waitForFunction(() => /not correct/.test(document.querySelector('#mdMsg').textContent));
    await p.fill('#mdPw', password); const [file] = await Promise.all([p.waitForEvent('download'), p.click('#mdForm button')]), html = readFileSync(await file.path(), 'utf8');
    check('5 the file holds the application, course and payment', /Okoro/.test(html) && /Practice Drafting/.test(html) && html.includes(a.pay_reference) && !/passport_path|raw_event/.test(html), html.slice(-600));
    check('5 the download is in the activity log', must(await db.from('audit_log').select('id').eq('action', 'my_data.downloaded'), 'log').length === 1);
  });

  // 6. An exam: made and published by staff, sat by the student, marked, and the result published.
  const staff = await as('admissions'), exam = must(await staff.from('portal_exams').insert({ title: 'Practice Safety Test', course_code: 'REAL-1', intake_id: intake.id, duration_minutes: 30, proctoring_enabled: false }).select().single(), 'exam');
  must(await staff.from('portal_exam_questions').insert([{ exam_id: exam.id, position: 1, kind: 'single', prompt: 'Which colour is a visitor helmet?', options: ['White', 'Black'], correct: [0], marks: 4 }, { exam_id: exam.id, position: 2, kind: 'essay', prompt: 'Describe a toolbox talk.', marks: 6 }]), 'questions');
  must(await staff.from('portal_exam_candidates').insert({ exam_id: exam.id, full_name: 'Ada Okoro', email: people.student.email, candidate_ref: a.student_id }), 'candidate'); must(await staff.rpc('portal_exam_set_status', { p_exam: exam.id, p_status: 'published' }), 'publish');
  const hall = must(await staff.rpc('portal_exam_hall_set', { p_exam: exam.id, p_code_required: true, p_checkin_required: false }), 'start code');
  const attempt = async () => must(await db.from('portal_exam_attempts').select('*').eq('exam_id', exam.id).maybeSingle(), 'attempt'), x = await open('candidate', { width: 375, height: 812 }), e = x.page;
  if (!(await part('6 sitting the exam', e, async () => {
    await e.goto(base + '/exams'); await e.fill('#exEmail', people.student.email); await e.fill('#exId', a.student_id); await e.click('#exGo'); await e.waitForFunction(() => /chose your own/.test(document.querySelector('#exErr').textContent)); check('6 the student ID does not open exams for someone with their own password', !(await e.$('.ex-card [data-start]')));
    await e.fill('#exId', password); await e.click('#exGo'); await e.click(`.ex-card [data-start="${exam.id}"]`); await e.check('#exAgree'); await e.fill('#exCode', '000'); await e.click('#exBegin'); await e.waitForSelector('#exCodeErr:not([hidden])'); check('6 a wrong start code does not start the exam', !(await db.from('portal_exam_attempts').select('id').eq('exam_id', exam.id)).data.length); await e.fill('#exCode', hall.code); await e.click('#exBegin'); await e.waitForSelector('.ex-step');
    await e.locator('.ex-opt', { hasText: 'White' }).click(); await e.click('[data-next]'); await e.fill('textarea.ex-answer', 'A short talk about safety.'); for (let i = 0; i < 50 && !JSON.stringify((await attempt()).answers).includes('short talk'); i++) await e.waitForTimeout(600);
    check('6 answers are saved while the exam is open', JSON.stringify((await attempt()).answers).includes('short talk')); check('6 the answers are not sent to the candidate', !/"correct"/.test(await e.content()));
    const live = must(await staff.rpc('portal_exam_hall', { p_exam: exam.id }), 'hall'); check('6 the hall shows the candidate writing', live.rows[0].state === 'writing' && live.rows[0].answered === 2, JSON.stringify(live.rows[0]));
    await e.click('#exSubmitTop'); await e.check('#exSubAgree'); await e.click('#exSubGo'); await e.waitForSelector('.ex-done');
  }))) return;
  let t = await attempt(); check('6 the exam is submitted and the choice question marked', t.status === 'submitted' && Number(t.auto_score) === 4 && t.needs_marking === true, JSON.stringify(t));
  const seen = async () => JSON.stringify((await mine.rpc('my_data_export')).data?.exams?.[0] || {}); check('6 the student cannot see the score yet', /"score":\s*null/.test(await seen()), await seen()); check('6 or mark their own exam', !!(await mine.rpc('portal_exam_grade', { p_attempt: t.id, p_scores: {}, p_feedback: '' })).error);
  const essay = must(await staff.from('portal_exam_questions').select('id').eq('exam_id', exam.id).eq('kind', 'essay').single(), 'essay'); must(await staff.rpc('portal_exam_grade', { p_attempt: t.id, p_scores: { [essay.id]: 5 }, p_feedback: 'Good.' }), 'marking'); must(await staff.rpc('portal_exam_publish_results', { p_exam: exam.id, p_publish: true }), 'results');
  t = await attempt(); check('6 the final mark is right', Number(t.final_score) === 9 && Number(t.max_score) === 10, JSON.stringify(t));
  // V20.14: marking the exam fills in the Exams mark by itself; the student sees nothing until attendance and CA are in and the course is published.
  const full = async () => must(await mine.rpc('my_full_result'), 'full result'), record = async () => must(await db.from('exam_results').select('id,attendance,ca,exams,exams_source,published_at').eq('course_code', 'REAL-1').maybeSingle(), 'course record');
  let r = await record(); check('6 the exam mark reached the course record', r && r.exams === 27 && r.attendance === null && r.ca === null && r.exams_source === 'exam_portal' && !r.published_at, JSON.stringify(r));
  let whole = await full(); check('6 the full result waits for attendance and CA', whole.state === 'held' && /"score":\s*null/.test(await seen()), JSON.stringify(whole)); check('6 an incomplete result cannot be published', !must(await staff.rpc('results_publish', { p_results: [r.id] }).then((z) => (z.error ? { data: 0 } : z)), 'early publish'));
  await part('6 the Exam Portal shows the exam as marked, without a score', e, async () => { await e.evaluate(() => sessionStorage.clear()); await e.goto(base + '/exams'); await e.fill('#exEmail', people.student.email); await e.fill('#exId', password); await e.click('#exGo'); await e.waitForSelector('.ex-score'); const s = await e.innerText('#exRoot'); check('6 no score on the Exam Portal', /Marked/.test(s) && !/9 \/ 10|90%/.test(s), s.slice(0, 400)); });
  const saved = must(await staff.rpc('results_import', { p_rows: [{ row: 2, student_id: a.student_id, name: 'Ada Okoro', course_code: 'REAL-1', attendance: '35', ca: '24', exams: '', confirmed: true }], p_save: true }), 'attendance and CA'); r = await record(); check('6 attendance and CA are added beside the exam mark', r.attendance === 35 && r.ca === 24 && r.exams === 27, JSON.stringify([saved, r]));
  const refused = await staff.rpc('results_publish', { p_results: [r.id] }); check('6 an administrator cannot publish a result', /Only the Academic Coordinator or an Exam Officer/.test(refused.error?.message || ''), JSON.stringify(refused.data)); const officer = await as('officer');
  check('6 a result must be approved first', must(await officer.rpc('results_publish', { p_results: [r.id] }), 'early publish by the officer') === 0); check('6 an unsigned officer cannot approve', /Add your signature/.test((await officer.rpc('results_approve', { p_results: [r.id] })).error?.message || '')); await sign(officer); must(await officer.rpc('results_approve', { p_results: [r.id] }), 'approving the course'); must(await officer.rpc('results_publish', { p_results: [r.id] }), 'publishing the course'); whole = await full(); check('6 the full result opens with the total', whole.state === 'ready' && whole.courses.length === 1 && Number(whole.courses[0].total) === 86, JSON.stringify(whole));
  await part('6 the student opens the full result', p, async () => { await p.goto(base + '/portal#results'); await p.reload(); await p.click('[data-frs-open]'); await p.waitForSelector('.ex-slip .hub-word'); const s = await p.innerText('.ex-slip'); check('6 it carries the letterhead, the reference and who signed', /^\s*AH Student Hub/i.test(s) && /Eno Officer/.test(s) && s.includes(whole.reference) && /86/.test(s) && /Practice Drafting/.test(s), s.slice(0, 300)); });

  // V20.31: anyone can check the printed reference; the coordinator approves the certificate, and the student downloads it as a real PDF.
  const anyone = createClient(API, ANON, { auth: { persistSession: false } }), verify = async (code) => must(await anyone.rpc('verify_document_code', { p_code: code }), 'check');
  let seenBy = await verify(whole.reference); check('6 the printed reference is confirmed to anyone, without private details', seenBy.valid === true && seenBy.courses.length === 1 && !JSON.stringify(seenBy).includes(people.student.email) && !JSON.stringify(seenBy).includes('2000-05-05'), JSON.stringify(seenBy)); check('6 an invented reference is not', (await verify('AHR-0000000000')).valid === false);
  await part('6 the QR code opens the check page', e, async () => { await e.goto(base + '/verify-document?ref=' + whole.reference); await e.waitForSelector('.vd-card.is-yes'); });
  const coordinator = await as('academic'), registrar = await as('registrar'), review = { p_application: a.id, p_key: 'certificate', p_note: 'All courses passed' }; await sign(coordinator); await sign(registrar);
  check('6 a registrar cannot approve a certificate', !!(await registrar.rpc('ahct_review_document_issuance', review)).error); const issued = must(await coordinator.rpc('admin_issue_certificates', { p_applications: [a.id] }), 'approving'); check('6 the certificate is issued', issued.issued.length === 1, JSON.stringify(issued));
  const cert = must(await mine.from('student_documents').select('id,title').eq('document_key', 'certificate').single(), 'certificate'); check('6 it is not confirmed before it is made', (await verify(cert.id)).valid === false);
  const pdf = async (id, name) => { const s = (await mine.auth.getSession()).data.session, z = await fetch(API + '/functions/v1/student-document', { method: 'POST', headers: { 'content-type': 'application/json', apikey: ANON, authorization: 'Bearer ' + s.access_token }, body: JSON.stringify({ document_id: id }) }), b = Buffer.from(await z.arrayBuffer()); writeFileSync(join(OUT, name + '.pdf'), b); return { ok: z.ok && b.subarray(0, 5).toString() === '%PDF-', size: b.length, text: z.ok ? '' : b.toString().slice(0, 300) }; };
  let made = await pdf(cert.id, 'certificate'); check('6 the student downloads the certificate', made.ok && made.size > 50000, JSON.stringify(made));
  { const open = async (who) => { const s = (await who.auth.getSession()).data.session; return (await fetch(API + '/functions/v1/student-document', { method: 'POST', headers: { 'content-type': 'application/json', apikey: ANON, authorization: 'Bearer ' + s.access_token }, body: JSON.stringify({ document_id: cert.id }) })).status; }; check('6 among staff only the coordinator downloads it', (await open(coordinator)) === 200 && (await open(staff)) === 403 && (await open(registrar)) === 404); }
  check('6 and it is confirmed', (await verify(cert.id)).valid === true);
  const letter = must(await mine.from('student_documents').select('id,document_key').like('document_key', 'admission_letter%').limit(1), 'letter')[0]; if (letter) { made = await pdf(letter.id, 'admission_letter'); check('6 the student downloads the admission letter', made.ok, JSON.stringify(made));
    // V20.34: a new address and new wording are used on the letter already issued, and the letter is still confirmed.
    const row = async () => must(await db.from('student_documents').select('issued_at,metadata').eq('id', letter.id).single(), 'letter row'), first = await row(); const { data: words } = await staff.rpc('admin_read_document_template', { p_key: 'admission_letter' });
    must(await staff.rpc('admin_update_document_template', { p_key: 'admission_letter', p_letterhead: words.letterhead || '', p_body: 'New wording for {{student_name}}.', p_signatory: words.signatory_name, p_title: words.signatory_title, p_footer: words.footer_text || '' }), 'new wording');
    made = await pdf(letter.id, 'admission_letter_new'); const later = await row(), copies = must(await db.from('document_style_reprints').select('look').eq('document_id', letter.id), 'copies'); check('6 a letter already issued opens in the new wording, and stays as issued', made.ok && copies.length === 1 && later.metadata.sha256 === first.metadata.sha256 && later.issued_at === first.issued_at && (await verify(letter.id)).valid === true, JSON.stringify({ made, copies })); }
  // Marks entered on the wrong course are cleared, and the published result is left alone.
  check('6 a published result cannot be cleared', !!(await staff.rpc('results_clear', { p_application: a.id, p_course: 'REAL-1', p_reason: 'Entered on the wrong course' })).error);

  // V20.27: the Student Portal hands over a signed pass; the student list leaves a record.
  const pass = (await mine.functions.invoke('exam-portal', { body: { action: 'pass' } })).data, visitor = createClient(API, ANON, { auth: { persistSession: false } }), login = (x) => visitor.functions.invoke('exam-portal', { body: { action: 'login', pass: x } });
  check('6 the Student Portal opens exams without typing a password', !!pass?.pass && (await login(pass.pass)).data?.exams?.length === 1, JSON.stringify(pass)); check('6 a changed pass is refused', !!pass?.pass && !!(await login(pass.pass.slice(0, -1) + (pass.pass.endsWith('0') ? '1' : '0'))).error);
  const ask = { p_scope: 'registered', p_intake: null, p_course: 'REAL-1', p_contacts: false, p_reason: 'Class list' }, list = must(await staff.rpc('admin_student_list', ask), 'student list'), entry = must(await db.from('audit_log').select('id,actor_name,target').eq('action', 'student_list_downloaded'), 'log');
  check('6 the student list is recorded with the name of whoever downloads it', list.rows.length === 1 && entry.length === 1 && entry[0].id === list.record && entry[0].actor_name === 'Ade Admin', JSON.stringify(entry)); check('6 finance and students cannot download it', !!(await (await as('finance')).rpc('admin_student_list', ask)).error && !!(await mine.rpc('admin_student_list', ask)).error);

  // 7. The system watches itself.
  const alerts = must(await staff.rpc('system_alerts_list'), 'alerts'); check('7 no server function crashed on the way', !alerts.open.some((z) => z.key === 'function_errors'), JSON.stringify(alerts.open)); const { data: crashes } = await db.from('function_errors').select('*'); check('7 no crash was recorded', !crashes || !crashes.length, JSON.stringify(crashes));

  // V20.30: the office registers a student from a spreadsheet, with the Full Package and an extra course; the values are untidy on purpose.
  const sold = must(await db.from('courses').select('code,category,fee_ngn,in_full_package').eq('is_active', true).eq('workflow_status', 'published').gt('fee_ngn', 0).order('code'), 'courses'), pack = must(await db.from('packages').select('code,name,fee_ngn').eq('is_active', true).limit(1), 'package')[0];
  const covered = [...new Map(sold.filter((c) => c.in_full_package).map((c) => [c.category, c.code])).values()], more = sold.find((c) => !covered.includes(c.code)), u = await open('upload');
  await part('7 the office uploads students', u.page, async () => {
    const g = u.page; await signIn(g, 'admissions'); await g.goto(base + '/admin-dashboard#bulkImport'); await g.waitForSelector('#importFile');
    const head = 'Source Reference,First Name,Surname,Email,Phone,Intake,Package,Course Codes,Extra Courses,Date of Birth,Gender,Registration Note', line = `paper-1,  Musa ,Bello,MUSA@example.test,+234 803 000 0001,practice intake,full package,"${covered.join(', ').toLowerCase()}",${more.code},21st September 2001,m,`;
    await g.setInputFiles('#importFile', { name: 'students.csv', mimeType: 'text/csv', buffer: Buffer.from(head + '\n' + line + '\n') }); await g.click('#importPreview'); await g.waitForSelector('.bi-changes,.bi-list'); const t = await g.innerText('#importReport'); check('7 the changes are shown before anything is created', /21 September 2001/.test(t) && /08030000001/.test(t) && must(await db.from('applications').select('id').eq('total_ngn', -1), 'none').length === 0 && !must(await db.from('profiles').select('id').eq('email', 'musa@example.test'), 'profile').length, t.slice(0, 380));
    await g.check('#importConfirm'); g.once('dialog', (d) => d.accept()); await g.click('#importCommit'); await g.waitForFunction(() => /Import completed|attention/.test(document.querySelector('#importReport').innerText), null, { timeout: 60000 }); check('7 the student is created', /1 created/.test(await g.innerText('#importReport')), await g.innerText('#importReport'));
  });
  const musa = must(await db.from('applications').select('*,application_courses(course_code,fee_ngn),profiles!applications_user_id_fkey(full_name,email)').eq('package_code', pack.code), 'uploaded student')[0];
  check('7 the record is clean, with the package and the extra fee', musa?.profiles.full_name === 'Musa Bello' && musa.form_data.dob === '2001-09-21' && musa.form_data.phone === '08030000001' && musa.intake_id === intake.id && musa.total_ngn === pack.fee_ngn + more.fee_ngn && musa.application_courses.length === covered.length + 1 && musa.application_courses.filter((c) => c.fee_ngn > 0).length === 1, JSON.stringify(musa));
  const first = createClient(API, ANON, { auth: { persistSession: false } }).auth.signInWithPassword({ email: 'musa@example.test', password: musa?.student_id || 'none' }); check('7 the student ID opens the account', !(await first).error, (await first).error?.message);
  // 8. V20.29: an administrator downloads a backup; the system is emptied; the backup brings everything back.
  const FILE_PASSWORD = 'practice file password';
  // The database of this very system, found by its own port: a computer can run more than one.
  const db_box = execFileSync('docker', ['ps', '--filter', 'publish=' + new URL(env.DB_URL).port, '--format', '{{.Names}}'], { encoding: 'utf8' }).trim(); if (!/^supabase_db_[\w.-]+$/.test(db_box)) throw Error('the practice database was not found: ' + db_box);
  const psql = (sql, user = 'postgres') => execFileSync('docker', ['exec', '-i', db_box, 'psql', '-U', user, '-d', 'postgres', '-qAtX', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8', maxBuffer: 64e6 }).trim();
  // Tables that change by themselves while this runs are left out of the comparison.
  const print = () => psql(`select format('select %L, count(*), md5(coalesce(string_agg(md5(t::text), %L order by md5(t::text)), %L)) from public.%I t', relname, '', '', relname) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname not in ('backup_runs','backup_exports','backup_chunks','backup_schedule','audit_log','system_monitor','system_alerts','function_errors','access_codes','communication_worker_key','rate_limits') order by relname \\gexec
select 'accounts', count(*), md5(string_agg(id || email || raw_user_meta_data::text || created_at, '' order by id)) from auth.users;`);
  const tool = (...a) => execFileSync('node', [join(ROOT, 'scripts', 'portal-backup.mjs'), ...a], { encoding: 'utf8', env: { ...process.env, AHC_BACKUP_PASSWORD: FILE_PASSWORD, SUPABASE_URL: API, SUPABASE_SERVICE_ROLE_KEY: SERVICE } }), file = join(OUT, 'practice.ahbackup'), folder = join(OUT, 'opened');
  if (psql("select count(*) from public.courses where code = 'REAL-1'") !== '1') throw Error('this is not the practice database');
  const v = await open('backup'), g = v.page, before = print();
  if (!(await part('8 the backup is downloaded', g, async () => {
    // As from the reminder email: signed out, so sign-in comes first and then the page the link named.
    await g.goto(base + '/admin-dashboard#backups'); await g.waitForURL(/staff-login/); await signIn(g, 'admissions'); await g.waitForSelector('#bkOpen'); check('8 the link in the email opens the page after signing in', g.url().endsWith('/admin-dashboard#backups'), g.url()); await g.click('#bkOpen'); await g.fill('#bkPw', password); await g.fill('#bkNew', FILE_PASSWORD); await g.fill('#bkAgain', FILE_PASSWORD); await g.check('#bkSaved');
    const [d] = await Promise.all([g.waitForEvent('download', { timeout: 60000 }), g.click('#bkGo')]); await d.saveAs(file); await g.waitForSelector('.bk-ok'); check('8 no uploaded file is missing', !(await g.$('#bkDone .warnbox')), await g.innerText('#bkDone'));
  }))) return;
  check('8 the download is in the activity log with a name', must(await db.from('audit_log').select('actor_name').eq('action', 'backup_downloaded'), 'log')[0]?.actor_name === 'Ade Admin'); check('8 nothing is left waiting on the server', psql('select count(*) from public.backup_chunks') === '0');
  check('8 a finance account cannot make a backup', /Only an administrator/.test((await (await as('finance')).rpc('backup_begin')).error?.message || '')); const older = await staff.rpc('backup_chunk', { p_id: '00000000-0000-0000-0000-000000000000', p_n: 1 }); check('8 or collect a part once it is finished', !!older.error);
  const files = JSON.parse(psql("select coalesce(json_agg(json_build_object('b', bucket_id, 'n', name)), '[]') from storage.objects")); check('8 there are uploaded files to bring back', files.length > 0); check('8 the file is complete', /^Complete\./.test(tool('check', file)), tool('check', file)); tool('open', file, folder);
  let refusal = ''; try { psql(readFileSync(join(folder, 'restore.sql'), 'utf8')); } catch (x) { refusal = String(x.stderr || x.message); } check('8 it refuses to go into a system that is in use', print() === before && !!refusal);
  psql('truncate auth.users cascade; truncate public.applications, public.courses, public.audit_log cascade;', 'supabase_admin'); for (const f of files) await db.storage.from(f.b).remove([f.n]); check('8 the system is empty', print() !== before && psql('select count(*) from auth.users') === '0' && psql('select count(*) from storage.objects') === '0');
  psql(readFileSync(join(folder, 'restore.sql'), 'utf8')); const after = print().split('\n'), was = before.split('\n'); check('8 every table is back exactly as it was', was.length > 80 && after.join() === was.join(), was.filter((x) => !after.includes(x)).join(' ; '));
  check('8 every uploaded file is back', tool('files', folder).startsWith(files.length + ' files') && psql('select count(*) from storage.objects') === String(files.length));
  must(await db.auth.admin.updateUserById(people.student.id, { password: password + 'x' }), 'new password'); const back = createClient(API, ANON, { auth: { persistSession: false } }); must(await back.auth.signInWithPassword({ email: people.student.email, password: password + 'x' }), 'sign-in after the restore');
  const again = must(await back.rpc('my_full_result'), 'result after the restore'); check('8 the student sees the same result with a new password', JSON.stringify(again) === JSON.stringify(whole) && again.state !== 'held', JSON.stringify([again, whole]).slice(0, 380));
}
try { await journey(); } catch (e) { check('the journey ran to the end', false, e.stack); }
check('no page had a script error', !errors.length, errors.join('; '));
await browser.close(); server.close();
console.log(failures ? `\n${failures} of ${checks} real-step checks FAILED` : `\nAll ${checks} real-step checks passed`);
if (process.env.CI && !failures) console.log(`::notice::All ${checks} real-step checks passed`);
process.exit(failures ? 1 : 0);
