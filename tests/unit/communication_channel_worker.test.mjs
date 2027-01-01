import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';
const source=readFileSync('supabase/functions/communication-worker/index.ts','utf8');
const code=(await transform(source,{loader:'ts',format:'esm'})).code.replace(/^import .*?;\s*/gm,'');
const mailText=await import('data:text/javascript;base64,'+Buffer.from((await transform(readFileSync('supabase/functions/_shared/mail-text.ts','utf8'),{loader:'ts',format:'esm'})).code).toString('base64'));
const state={allowed:false,error:false,release:[],fetches:0,closed:0,fail:null,key:false,results:[]},job={id:17,channel:'email',recipient:'candidate@example.test',subject:'Update',message:'Hello',metadata:{}};
const db={rpc:async(name,args)=>{
 if(name==='claim_communication_jobs')return {data:[job],error:null};
 if(name==='communication_channel_allowed')return {data:state.allowed,error:state.error?new Error('unavailable'):null};
 if(name==='communication_release_paused_job'){state.release.push(args);return {data:null,error:null};}
 if(name==='complete_communication_job')return {data:{},error:null};
 if(name==='communication_worker_allowed')return {data:state.key&&args.p_token==='k',error:null};
 if(name==='email_sender_result'){state.results.push(args.p_error);return {data:null,error:null};}
 if(name==='fail_communication_job'){state.failed=args;return {data:null,error:null};}
 throw new Error('Unexpected RPC '+name);
}};
let handler;const env={SUPABASE_SERVICE_ROLE_KEY:'service'};
const Deno={env:{get:key=>env[key]},serve:fn=>{handler=fn}};
const loadSender=async()=>({}),openMailer=async()=>({send:async()=>{state.fetches++;if(state.fail)throw state.fail;return 'provider-id';},close(){state.closed++;}});
new Function('admin','json','decryptText','metaRecipient','normalizeTemplateLanguage','normalizeTemplateName','normalizeWhatsAppE164','Deno','loadSender','openMailer','isEmail','letter','mailProblem','loadLook','firstName',code)(()=>db,(data,status)=>({data,status}),async()=>'',()=>{},()=>{},()=>{},()=>{},Deno,loadSender,openMailer,mailText.isEmail,mailText.letter,mailText.mailProblem,async()=>mailText.PLAIN_LOOK,mailText.firstName);
const run=(headers={authorization:'Bearer service'})=>handler(new Request('https://example.test',{method:'POST',headers}));
let result=await run();assert.equal(state.fetches,0,'disabled channel never reaches a provider');assert.equal(state.release.length,1);assert.equal(result.data.sent,0);assert.equal(state.release[0].p_id,17);
state.error=true;state.allowed=true;result=await run();assert.equal(state.fetches,0,'unavailable controls fail closed');assert.equal(state.release.length,2);
state.error=false;result=await run();assert.equal(state.fetches,1,'enabled channel can send through the existing provider');assert.equal(result.data.sent,1);
assert.equal(state.closed,1,'the mailbox connection is closed');
// V20.36: the database's own key, and a mailbox that refuses.
assert.equal((await run({'x-worker-key':'k'})).status,401,'an unknown key is refused');state.key=true;assert.equal((await run({'x-worker-key':'k'})).data.sent,1,'the database key wakes the worker');assert.equal((await run({'x-worker-key':'x'})).status,401);
state.fetches=0;state.release=[];state.results=[];state.fail=Object.assign(new Error('535'),{code:'EAUTH',responseCode:535});const more={...job,id:18};db.rpc=(old=>async(n,a)=>n==='claim_communication_jobs'?{data:[job,more],error:null}:old(n,a))(db.rpc);
result=await run();assert.equal(state.fetches,1,'after a refused sign-in no other email is tried');assert.equal(state.release.length,2,'both emails are kept');assert.equal(result.data.held,2);assert.equal(result.data.failed,0);assert.match(state.results[0],/refused the sign-in/);
state.fail=Object.assign(new Error('550'),{code:'EENVELOPE',responseCode:550});result=await run();assert.equal(result.data.failed,2,'one bad address does not stop the others');assert.match(state.failed.p_error,/refused this email \(550\)/);
console.log('PASS communication worker rechecks switches and safely holds paused jobs');
