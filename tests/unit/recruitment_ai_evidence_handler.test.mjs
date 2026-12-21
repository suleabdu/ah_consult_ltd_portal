import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transform} from 'esbuild';

const source=readFileSync('supabase/functions/recruitment-ai-evidence/index.ts','utf8');
const compiled=await transform(source,{loader:'ts',format:'esm',target:'es2022'});
const code=compiled.code.replace(/^import .*?;\s*/gm,'');
const appId='11111111-1111-4111-8111-111111111111',jobId='22222222-2222-4222-8222-222222222222';
const settings={RECRUITMENT_AI_REVIEW_ENABLED:'true',OPENAI_API_KEY:'test-key',RECRUITMENT_AI_MODEL:'configured-model',SUPABASE_URL:'https://project.example',SUPABASE_ANON_KEY:'public'};
let handler,allowed=true,authenticated=true,logged=true,downloaded=[],requests=[];
let runtime={data:{enabled:true,model:'configured-model'}};
let shared={data:null};
const db={rpc:async name=>name==='recruitment_ai_runtime_settings'?runtime:name==='ai_assist_runtime'?shared:{data:true}};
const sb={
 rpc:async name=>name==='can_write'||name==='action_allowed'?{data:allowed}:name==='recruitment_record_ai_evidence_request'?{error:logged?null:{message:'denied'}}:{error:{message:'unexpected'}},
 from:table=>({select:()=>({eq:()=>({maybeSingle:async()=>table==='recruitment_applications'?{data:{id:appId,vacancy_id:jobId,cv_path:'private/cv.pdf',answers:{q1:'Drafted plans'},question_snapshot:[{id:'q1',prompt:'Experience',kind:'text'}]}}:{data:{title:'Architect',description:'Design',responsibilities:'Draw plans',requirements:'CAD'}}})})}),
 storage:{from:()=>({download:async path=>{downloaded.push(path);return {data:new Blob(['%PDF-test'])}}})}
};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
const provider=async(url,options)=>{requests.push([url,JSON.parse(options.body)]);return new Response(JSON.stringify({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({evidence:[{requirement:'CAD',evidence:'Drafted plans',source:'application answer'}],questions:['Which CAD tools?'],limitations:['Verify the original']})}]}]}),{status:200})};
new Function('createClient','admin','json','safe','userFrom','Deno','fetch',code)(()=>sb,()=>db,json,fn=>fn,async()=>authenticated?{id:'staff'}:null,{env:{get:key=>settings[key]},serve:fn=>handler=fn},provider);
const request=(extra={})=>new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({application_id:appId,acknowledge_external_processing:true,...extra})});
let response=await handler(request());assert.equal(response.status,200);
const body=await response.json();assert.equal(body.cv_included,true);assert.equal(body.evidence.evidence[0].source,'application answer');
assert.deepEqual(downloaded,['private/cv.pdf']);assert.equal(requests.length,1);assert.equal(requests[0][0],'https://api.openai.com/v1/responses');
assert.equal(requests[0][1].store,false);assert.match(requests[0][1].instructions,/Do not score, rank/);
assert.equal(requests[0][1].input[0].content[1].filename,'CV.pdf');assert.doesNotMatch(JSON.stringify(requests[0][1]),/private\/cv\.pdf/);
response=await handler(request({acknowledge_external_processing:false}));assert.equal(response.status,400);assert.equal(requests.length,1);
allowed=false;response=await handler(request());assert.equal(response.status,403);assert.equal(requests.length,1);
allowed=true;logged=false;response=await handler(request());assert.equal(response.status,403);assert.equal(requests.length,1);
authenticated=false;response=await handler(request());assert.equal(response.status,401);
authenticated=true;logged=true;settings.RECRUITMENT_AI_REVIEW_ENABLED='false';response=await handler(request());assert.equal(response.status,503);
settings.RECRUITMENT_AI_REVIEW_ENABLED='true';
runtime={data:{enabled:false,model:'configured-model'}};response=await handler(request());assert.equal(response.status,503,'disabled settings block AI');
runtime={error:{message:'database unavailable'}};response=await handler(request());assert.equal(response.status,503,'settings errors fail closed');
runtime={data:{enabled:true,model:'unapproved-model'}};response=await handler(request());assert.equal(response.status,503,'unapproved models cannot reach the provider');
settings.RECRUITMENT_AI_ALLOWED_MODELS='allowed-model,another-model';runtime={data:{enabled:true,model:'allowed-model'}};response=await handler(request());assert.equal(response.status,200,'server allowlist permits a selected model');
assert.equal(requests.length,2);assert.equal(requests[1][1].model,'allowed-model');
// V20: one key and model from the shared AI settings; the old secrets are not needed.
for(const k of ['RECRUITMENT_AI_REVIEW_ENABLED','OPENAI_API_KEY','RECRUITMENT_AI_MODEL','RECRUITMENT_AI_ALLOWED_MODELS'])delete settings[k];
runtime={data:{enabled:true,model:null}};response=await handler(request());assert.equal(response.status,503,'no shared key and no secrets: off');
shared={data:{provider:'anthropic',model:'claude-haiku-5-5',api_key:'other'}};response=await handler(request());assert.equal(response.status,503,'the review only uses an OpenAI key');
shared={data:{provider:'openai',model:'gpt-shared',api_key:'shared-key'}};const before=requests.length;
response=await handler(request());assert.equal(response.status,200,'shared OpenAI settings are enough');assert.equal(requests[before][1].model,'gpt-shared');
runtime={data:{enabled:false,model:null}};response=await handler(request());assert.equal(response.status,503,'the HR switch still decides');
runtime={data:{enabled:true,model:'something-else'}};response=await handler(request());assert.equal(response.status,503,'a model outside the shared settings is refused');
runtime={data:{enabled:true,model:null}};settings.RECRUITMENT_AI_REVIEW_ENABLED='false';response=await handler(request());assert.equal(response.status,503,'emergency off switch');
console.log('PASS AI evidence requires permission and acknowledgement; only the authorised CV is sent and no decision is automated');
