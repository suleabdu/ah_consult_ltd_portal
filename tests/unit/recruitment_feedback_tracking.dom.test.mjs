import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<!doctype html><main></main>',{url:'https://example.test/hr-dashboard.html',runScripts:'outside-only'});
const w=dom.window,calls=[];
const rows=[
 {event_id:'q1',channel:'email',full_name:'<img src=x>',vacancy_title:'Architect',subject:'Interview',tracking_status:'accepted',created_at:'2026-01-01T00:00:00Z',sent_at:'2026-01-01T00:01:00Z'},
 {event_id:'q2',channel:'whatsapp',full_name:'B',vacancy_title:'Architect',tracking_status:'delivered',created_at:'2026-01-01T00:00:00Z',delivered_at:'2026-01-01T00:02:00Z'},
 {event_id:'q3',channel:'email',full_name:'C',vacancy_title:'Architect',tracking_status:'retrying',created_at:'2026-01-01T00:00:00Z',issue:'The messaging provider may need configuration.'},
 {event_id:'m1',channel:'whatsapp_manual',full_name:'D',vacancy_title:'Architect',tracking_status:'manual_unknown',created_at:'2026-01-01T00:00:00Z'}
];
const sb={rpc:async(name,args)=>{calls.push([name,args]);return {data:rows}}};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
w.eval(readFileSync('frontend/js/recruitment-feedback-tracking.js','utf8'));
w.AHRecruitmentFeedbackTracking.mount({root:w.document.querySelector('main'),sb,escape:esc});
await new Promise(resolve=>setTimeout(resolve,20));
assert.equal(calls[0][0],'recruitment_feedback_tracking');
assert.match(w.document.body.textContent,/Accepted by provider/);
assert.match(w.document.body.textContent,/Delivered by WhatsApp/);
assert.match(w.document.body.textContent,/Retry scheduled/);
assert.match(w.document.body.textContent,/Sending and delivery cannot be verified/);
assert.equal(w.document.querySelector('tbody img'),null,'applicant data must not become HTML');
const filter=w.document.querySelector('[data-tracking-filter]');filter.value='email';filter.dispatchEvent(new w.Event('change'));
assert.equal(w.document.querySelectorAll('tbody tr').length,2);
assert.doesNotMatch(w.document.querySelector('tbody').textContent,/Manual WhatsApp/);
w.document.querySelector('[data-tracking-refresh]').click();await new Promise(resolve=>setTimeout(resolve,10));assert.equal(calls.length,2);
dom.window.close();
console.log('PASS applicant feedback tracking and privacy-safe statuses');
