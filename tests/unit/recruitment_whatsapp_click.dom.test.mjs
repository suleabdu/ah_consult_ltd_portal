import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

async function setup(){
 const dom=new JSDOM('<body></body>',{url:'https://example.test',runScripts:'outside-only'}),w=dom.window,opened=[];
 const state={allowed:true,number:'2348031234567',calls:[]};
 w.HTMLAnchorElement.prototype.click=function(){opened.push({href:this.href,target:this.target,rel:this.rel});};
 const sb={rpc:async(name,args)=>{state.calls.push({name,args});if(name==='recruitment_feedback_history')return {data:[]};if(name==='recruitment_whatsapp_link_recipient')return state.allowed?{data:{number:state.number,opted_in:false}}:{error:{message:'You do not have permission to prepare WhatsApp feedback'}};throw Error('Unexpected RPC: '+name)}};
 const modal=html=>{const m=w.document.createElement('div');m.innerHTML=html;w.document.body.appendChild(m);return m};
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 w.eval(readFileSync('frontend/js/recruitment-feedback.js','utf8'));
 w.AHRecruitmentFeedback.open({application:{id:'app-1',full_name:'Amina',email:'amina@example.org'},sb,modal,escape:esc,toast:()=>{}});
 const form=w.document.querySelector('#recruitmentFeedback');form.elements.subject.value='Interview update';form.elements.message.value='Hello & welcome!';form.elements.signature.value='HR team';
 form.elements.channel.value='whatsapp_link';form.elements.channel.dispatchEvent(new w.Event('change'));await new Promise(r=>setTimeout(r,10));
 return {dom,w,form,state,opened};
}
let x=await setup();
assert.equal(x.form.elements.whatsapp_number.value,'2348031234567');
assert.match(x.w.document.querySelector('[data-channel-help]').textContent,/opt-in is not recorded/i);
x.form.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,10));
assert.equal(x.opened.length,1);const url=new URL(x.opened[0].href);
assert.equal(url.origin,'https://wa.me');assert.equal(url.pathname,'/2348031234567');
assert.equal(url.searchParams.get('text'),'Interview update\n\nHello & welcome!\n\nHR team');
assert.equal(x.opened[0].target,'_blank');assert.match(x.opened[0].rel,/noopener/);
assert.match(x.w.document.querySelector('[data-feedback-status]').textContent,/review and send/i);
assert.equal(x.state.calls.filter(c=>c.name==='recruitment_whatsapp_link_recipient').length,2,'authorization is checked again before opening');
assert.equal(x.state.calls.some(c=>c.name==='recruitment_queue_feedback'),false,'manual chat does not queue a message');
x.dom.window.close();
x=await setup();x.state.allowed=false;
x.form.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,10));
assert.equal(x.opened.length,0);assert.match(x.w.document.querySelector('[data-feedback-status]').textContent,/permission/i);
x.dom.window.close();
x=await setup();x.state.number='1234567890/evil';
x.form.dispatchEvent(new x.w.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,10));
assert.equal(x.opened.length,0,'untrusted phone data cannot alter the wa.me URL');
x.dom.window.close();
console.log('PASS authorized applicant WhatsApp link preparation and manual sending');
