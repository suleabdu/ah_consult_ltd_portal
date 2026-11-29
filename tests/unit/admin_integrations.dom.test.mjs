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
 throw Error('Unexpected RPC '+name);
}};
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
assert.ok(notifications.length>=3);dom.window.close();

const offline=new JSDOM('<!doctype html><main></main>',{runScripts:'outside-only'}),ow=offline.window;
ow.eval(readFileSync('frontend/js/admin-integrations.js','utf8'));ow.AHAdminIntegrations.mount({root:ow.document.querySelector('main'),sb:{async rpc(){return {error:{message:'private error'}}}},toast(){}});await flush();
assert.equal(ow.document.querySelector('[data-channel-fields]').disabled,true,'unknown channel state cannot be overwritten');
assert.equal(ow.document.querySelector('[data-ai-fields]').disabled,true,'unknown AI state cannot be overwritten');
assert.doesNotMatch(ow.document.body.textContent,/private error/);offline.window.close();
console.log('PASS admin integration settings preserve server state, protect provider details and distinguish unverified delivery');
