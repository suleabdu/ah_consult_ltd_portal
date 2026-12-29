// V19.2: AI provider error diagnosis, the academic calendar module, the /exams public page
// (schedule, status switch, shared header/footer) and the compact dashboard footer.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {transform} from 'esbuild';

// ---------- AI Suggest: "out of credit" is no longer confused with "busy" ----------
const ts=readFileSync('supabase/functions/_shared/ai_suggest.ts','utf8');
const {code}=await transform(ts,{loader:'ts',format:'esm',target:'es2022'});
const mod=await import('data:text/javascript;base64,'+Buffer.from(code.replace(/^import .*?;\s*/gm,'')).toString('base64'));
assert.equal(mod.providerErrorCode({error:{code:'insufficient_quota',message:'You exceeded your current quota'}}),'insufficient_quota');
assert.equal(mod.providerErrorCode({error:{type:'invalid_request_error',message:'Your credit balance is too low'}}),'insufficient_quota');
assert.equal(mod.retryableProviderError(429,'insufficient_quota'),false,'no retry when credit is exhausted');
assert.equal(mod.retryableProviderError(429,'rate_limit_exceeded'),true,'rate limits are retried');
assert.match(mod.providerErrorMessage(429,'insufficient_quota'),/no API credit/i);
assert.match(mod.providerErrorMessage(429,'insufficient_quota'),/ChatGPT subscription/i);
assert.match(mod.providerErrorMessage(401),/key/i);
assert.match(mod.providerErrorMessage(404),/model/i);
assert.doesNotMatch(mod.providerErrorMessage(429,'rate_limit_exceeded'),/credit/i);

// ---------- academic calendar module ----------
const cal=readFileSync('frontend/js/academic-calendar.js','utf8');
const dom=new JSDOM('<div id="b"></div><div id="v"></div>',{runScripts:'outside-only',url:'https://example.test/'});
dom.window.eval(cal);
const AH=dom.window.AHCalendar;assert.ok(AH&&AH.banner&&AH.view&&AH.timeline);
const now=Date.parse('2026-12-12T10:00:00Z'),iso=d=>new Date(now+d*864e5).toISOString();
const data={server_now:iso(0),calendar:{title:'Calendar <b>x</b>',session_label:'2026/27',starts_on:'2026-09-01',ends_on:'2027-07-31',enforce:true},
 periods:[{kind:'teaching',title:'First semester',starts_at:iso(-20),ends_at:iso(10)},{kind:'exams',title:'Semester exams',starts_at:iso(11),ends_at:iso(20)},{kind:'results',title:'Old results',starts_at:iso(-60),ends_at:iso(-40)}]};
const w=AH.where(data);
assert.deepEqual(w.current.map(p=>p.title),['First semester']);assert.equal(w.next[0].title,'Semester exams');
assert.ok(w.progress>0&&w.progress<100);
const html=AH.timeline(data,'tutor');
assert.match(html,/Deliver planned lectures/,'tutor duty shown for the current period');
assert.doesNotMatch(html,/<b>x<\/b>/,'titles are escaped');
assert.match(AH.timeline({periods:[]},'student'),/No academic calendar/);
assert.match(cal,/academic_calendar_published/);dom.window.close();
for(const page of ['admin-dashboard','tutor','portal'])
 assert.match(readFileSync(`frontend/${page}.html`,'utf8'),/js\/academic-calendar\.js/,`${page}: calendar module loaded`);
for(const page of ['index','student-hub','exams','how-to-apply','apply','hr-dashboard'])
 assert.doesNotMatch(readFileSync(`frontend/${page}.html`,'utf8'),/academic-calendar|data-ah-calendar/,`${page}: no academic calendar`);
assert.match(readFileSync('frontend/js/portal-core.js','utf8'),/AHCalendar\.banner/,'shell dashboards show the calendar strip');

// ---------- /exams: schedule, status switch, shared header ----------
const exHtml=readFileSync('frontend/exams.html','utf8'),exJs=readFileSync('frontend/js/pages/exams.js','utf8');
const exDoc=new JSDOM(exHtml).window.document;
assert.ok(exDoc.querySelector('header.site-header #siteMenu'),'exams uses the public site header');
assert.ok(exDoc.querySelector('#exWho')&&exDoc.querySelector('#so'),'candidate name and sign-out stay in the header');
assert.ok(exDoc.querySelector('link[href^="/css/public-header.css"]'));
assert.match(exJs,/action: "schedule"/);assert.match(exJs,/No exam is open at the moment/);
assert.match(exJs,/function listOrStatus/);assert.match(exJs,/already submitted/i);
assert.match(readFileSync('supabase/functions/exam-portal/index.ts','utf8'),/action === "schedule"/);

// ---------- standalone pages share the site header ----------
for(const page of ['staff-login','forgot-password','admin-register','staff-invite-accept','payment-success','verify-document','privacy','terms']){
 const d=new JSDOM(readFileSync(`frontend/${page}.html`,'utf8')).window.document;
 assert.equal(d.querySelectorAll('header.site-header').length,1,`${page}: one site header`);
 assert.ok(d.querySelector('script[src^="/js/public-header.js"]'),`${page}: menu script`);
}
console.log('PASS V19.2 AI diagnosis, academic calendar, exam schedule and shared headers');
