import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const dom=new JSDOM('<!doctype html><main></main>',{runScripts:'outside-only',url:'https://example.test'}),w=dom.window;
w.eval(readFileSync('frontend/js/admin-integrations.js','utf8'));
const root=w.document.querySelector('main'),calls=[],notifications=[];
let ai={enabled:false,model:null},channels={email_enabled:true,whatsapp_api_enabled:false,whatsapp_manual_enabled:true,queue_counts:[{channel:'email',status:'queued',count:3},{channel:'<img>',status:'queued',count:12}],recent_failures:[{channel:'whatsapp',status:'failed',created_at:'2026-11-01T00:00:00Z'}]},failReload=false;
const sb={async rpc(name,args){calls.push([name,args]);
 if(name==='admin_get_recruitment_ai_settings')return {data:ai};
 if(name==='admin_set_recruitment_ai_settings'){ai={enabled:args.p_enabled,model:args.p_model};return {data:ai};}
 if(name==='admin_reset_recruitment_ai_settings'){ai={enabled:false,model:null};return {data:ai};}
 if(name==='communication_channel_settings')return failReload?{error:{message:'unavailable'}}:{data:channels};
 if(name==='communication_set_channels'){channels={...channels,email_enabled:args.p_email_enabled,whatsapp_api_enabled:args.p_whatsapp_api_enabled,whatsapp_manual_enabled:args.p_whatsapp_manual_enabled};return {data:null,error:null};}
 if(name==='communication_waiting')return {data:held};
 if(name==='communication_decide_held'){if(args.p_expected!==held.held)return {error:{message:'The list has changed.'}};held={total:0,held:0,groups:[]};return {data:2};}
 throw Error('Unexpected RPC '+name);
}};
let held={total:3,held:2,groups:[{subject:'Payment <b>verified</b>',held:true,n:2,oldest:'2026-10-26T10:00:00Z',newest:'2026-10-28T10:00:00Z'},{subject:'New today',held:false,n:1,oldest:'2026-12-27T10:00:00Z',newest:'2026-12-27T10:00:00Z'}]};
const flush=()=>new Promise(r=>setTimeout(r,0));
w.AHAdminIntegrations.mount({root,sb,toast:x=>notifications.push(x)});await flush();
assert.match(root.textContent,/expandable WhatsApp communications section in this workspace/);
assert.doesNotMatch(root.textContent,/separate WhatsApp communications area/);
assert.equal(root.querySelector('[data-channel="email"]').checked,true,'existing channel setting is loaded');
assert.equal(root.querySelector('[data-channel="whatsapp_api"]').checked,false);
assert.match(root.querySelector('[data-queue-status]').textContent,/Email · Queued: 3/);
assert.match(root.querySelector('[data-queue-status]').textContent,/WhatsApp API · Failed/);
assert.equal(root.querySelector('[data-queue-status] img'),null,'unrecognised backend data is not interpreted as markup');
root.querySelector('[data-ai-enabled]').checked=true;root.querySelector('[data-ai-model]').value='bad model';root.querySelector('[data-ai-save]').click();await flush();
assert.equal(calls.filter(x=>x[0]==='admin_set_recruitment_ai_settings').length,0,'invalid model cannot be saved');
root.querySelector('[data-ai-model]').value='approved-model';root.querySelector('[data-ai-save]').click();await flush();
const savedAi=calls.find(x=>x[0]==='admin_set_recruitment_ai_settings')[1];assert.equal(savedAi.p_enabled,true);assert.equal(savedAi.p_model,'approved-model');
assert.match(root.querySelector('[data-ai-status]').textContent,/readiness has not been verified/i);
w.confirm=()=>false;root.querySelector('[data-ai-reset]').click();await flush();assert.equal(calls.filter(x=>x[0]==='admin_reset_recruitment_ai_settings').length,0);
w.confirm=()=>true;root.querySelector('[data-ai-reset]').click();await flush();assert.equal(root.querySelector('[data-ai-enabled]').checked,false);assert.equal(root.querySelector('[data-ai-model]').value,'');
root.querySelector('[data-channel="email"]').checked=false;root.querySelector('[data-channel-save]').click();await flush();
assert.equal(calls.find(x=>x[0]==='communication_set_channels')[1].p_email_enabled,false);assert.match(root.querySelector('[data-channel-status]').textContent,/saved/i);
failReload=true;root.querySelector('[data-channel-save]').click();await flush();assert.equal(root.querySelector('[data-channel-fields]').disabled,true);assert.match(root.querySelector('[data-channel-status]').textContent,/saved.*could not be reloaded/i);
// V20.28: old emails wait for a decision.
const box=root.querySelector('[data-held]'),press=async a=>{root.querySelector('[data-held-do='+a+']').click();await flush();},decided=()=>calls.filter(x=>x[0]==='communication_decide_held');
assert.equal(box.hidden,false);assert.match(box.textContent,/Payment <b>verified<\/b>26 Oct 2026 to 28 Oct 20262/);assert.doesNotMatch(box.textContent,/New today/,'recent emails are not part of the decision');
await press('cancel');assert.match(root.querySelector('[data-held-err]').textContent,/reason/);root.querySelector('[data-held-why]').value='Out of date';w.confirm=()=>false;await press('cancel');assert.equal(decided().length,0,'nothing happens without a reason and a yes');
let asked='';w.confirm=q=>{asked=q;return true;};await press('cancel');await flush();assert.match(asked,/Cancel 2 emails\? They will never be sent/);assert.deepEqual({...decided()[0][1]},{p_action:'cancel',p_expected:2,p_reason:'Out of date'});assert.equal(box.hidden,true,'the panel goes away once decided');
assert.ok(notifications.length>=3);dom.window.close();

const offline=new JSDOM('<!doctype html><main></main>',{runScripts:'outside-only'}),ow=offline.window;
ow.eval(readFileSync('frontend/js/admin-integrations.js','utf8'));ow.AHAdminIntegrations.mount({root:ow.document.querySelector('main'),sb:{async rpc(){return {error:{message:'private error'}}}},toast(){}});await flush();
assert.equal(ow.document.querySelector('[data-channel-fields]').disabled,true,'unknown channel state cannot be overwritten');
assert.equal(ow.document.querySelector('[data-ai-fields]').disabled,true,'unknown AI state cannot be overwritten');
assert.doesNotMatch(ow.document.body.textContent,/private error/);offline.window.close();
console.log('PASS admin integration settings preserve server state, protect provider details and distinguish unverified delivery');
