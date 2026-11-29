import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';
const source=readFileSync('supabase/functions/communication-worker/index.ts','utf8');
const code=(await transform(source,{loader:'ts',format:'esm'})).code.replace(/^import .*?;\s*/gm,'');
const state={allowed:false,error:false,release:[],fetches:0},job={id:17,channel:'email',recipient:'candidate@example.test',subject:'Update',message:'Hello',metadata:{}};
const db={rpc:async(name,args)=>{
 if(name==='claim_communication_jobs')return {data:[job],error:null};
 if(name==='communication_channel_allowed')return {data:state.allowed,error:state.error?new Error('unavailable'):null};
 if(name==='communication_release_paused_job'){state.release.push(args);return {data:null,error:null};}
 if(name==='complete_communication_job')return {data:{},error:null};
 throw new Error('Unexpected RPC '+name);
}};
let handler;const env={SUPABASE_SERVICE_ROLE_KEY:'service',RESEND_API_KEY:'dummy',RESEND_FROM_EMAIL:'hr@example.test'};
const Deno={env:{get:key=>env[key]},serve:fn=>{handler=fn}};
const fakeFetch=async()=>{state.fetches++;return {ok:true,json:async()=>({id:'provider-id'})}};
new Function('admin','json','decryptText','metaRecipient','normalizeTemplateLanguage','normalizeTemplateName','normalizeWhatsAppE164','Deno','fetch',code)(()=>db,(data,status)=>({data,status}),async()=>'',()=>{},()=>{},()=>{},()=>{},Deno,fakeFetch);
const run=()=>handler(new Request('https://example.test',{method:'POST',headers:{authorization:'Bearer service'}}));
let result=await run();assert.equal(state.fetches,0,'disabled channel never reaches a provider');assert.equal(state.release.length,1);assert.equal(result.data.sent,0);assert.equal(state.release[0].p_id,17);
state.error=true;state.allowed=true;result=await run();assert.equal(state.fetches,0,'unavailable controls fail closed');assert.equal(state.release.length,2);
state.error=false;result=await run();assert.equal(state.fetches,1,'enabled channel can send through the existing provider');assert.equal(result.data.sent,1);
console.log('PASS communication worker rechecks switches and safely holds paused jobs');
