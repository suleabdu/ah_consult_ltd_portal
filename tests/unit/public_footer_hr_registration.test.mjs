import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {transform} from 'esbuild';

// The public pages share the homepage footer and its destinations.
const page=name=>new JSDOM(readFileSync(`frontend/${name}.html`,'utf8')).window.document;
const canonical=page('index').querySelector('footer.site-footer').outerHTML;
for(const name of ['student-hub','recruitment','services-architecture','services-construction','services-interior','services-consultancy','privacy','terms','verify-document','exams']){
 const document=page(name);
 assert.equal(document.querySelectorAll('footer').length,1,`${name}: one footer`);
 // Student Hub pages carry the Student Hub logo; the rest of the footer is the same.
 assert.equal(document.querySelector('footer.site-footer').outerHTML.replace('/brand/hub-logo-full-light.svg?v=2" alt="AH Student Hub"','/brand/logo-full-light.svg?v=2" alt="AH Consult Ltd"'),canonical,`${name}: homepage footer`);
 for(const a of document.querySelectorAll('footer a[href]')){
  const href=a.getAttribute('href');if(href.startsWith('mailto:')||href.startsWith('https:'))continue;
  assert.doesNotThrow(()=>readFileSync(`frontend/${(href.split(/[?#]/)[0].replace(/^\//, '') || 'index')}.html`),`${name}: footer link ${href}`);
 }
}
for(const name of ['apply','staff-login','admin-register','forgot-password','staff-invite-accept','payment-success']){
 const document=page(name),footer=document.querySelector('footer.site-footer');
 assert.equal(document.querySelectorAll('footer').length,1,`${name}: one footer`);
 assert.equal(footer.querySelector('.foot-grid').outerHTML.replace('/brand/hub-logo-full-light.svg?v=2" alt="AH Student Hub"','/brand/logo-full-light.svg?v=2" alt="AH Consult Ltd"'),page('index').querySelector('.foot-grid').outerHTML,`${name}: homepage footer navigation`);
 assert.ok(document.querySelector('link[href^="/css/public-footer.css"]'),`${name}: responsive footer styles`);
}
// Signed-in dashboards use the compact one-line footer, not the homepage footer.
{const document=page('admin-dashboard');assert.equal(document.querySelectorAll('footer').length,1);
 assert.ok(document.querySelector('footer.site-footer.dash-footer'),'admin dashboard: compact footer');
 assert.equal(document.querySelector('footer .foot-grid'),null,'admin dashboard: no homepage footer grid');
 assert.match(document.querySelector('.portal-footer-note').textContent,/30 minutes/);}
assert.match(page('apply').querySelector('.portal-footer-note').textContent,/training office/);
assert.equal(page('apply').querySelector('#app footer'),null,'applicant footer is also visible on sign-in');
for(const name of ['portal','tutor','hr-dashboard']){
 const document=page(name);assert.equal(document.querySelector('link[href^="/css/public-footer.css"]'),null,`${name}: homepage footer styles not loaded`);
 assert.ok(document.querySelector('script[src^="/js/site-footer.js"]'));
}
const shellDom=new JSDOM('<div id="root"></div>',{url:'https://example.test/portal.html',runScripts:'outside-only'});
shellDom.window.eval(readFileSync('frontend/js/site-footer.js','utf8'));
shellDom.window.eval(readFileSync('frontend/js/portal-core.js','utf8'));
shellDom.window.PC.shell({start:'home',cap:'Student',who:'Example',footer:'Student portal <script>unsafe</script>',nav:()=>[['home','Overview','']],render:()=>'<h1>Overview</h1>',wire:()=>{},signOut:()=>{}});
const shellFooter=shellDom.window.document.querySelector('footer.site-footer');
assert.ok(shellFooter.classList.contains('dash-footer'),'shell footer is compact');
assert.equal(shellFooter.querySelector('.foot-grid'),null,'shell footer has no homepage grid');
assert.equal(shellFooter.querySelector('.portal-footer-note').textContent,'Student portal <script>unsafe</script>');
assert.equal(shellFooter.querySelector('script'),null,'footer notice is escaped');shellDom.window.close();
assert.ok([...page('admin-register').querySelectorAll('#po option')].some(o=>o.value==='Human Resources'));

// Execute the Edge handlers with mock DB/Auth services: HR codes remain scoped,
// self-registration stays pending, and a mismatched code is denied.
async function compile(path,names,values){
 const source=readFileSync(path,'utf8');
 const {code}=await transform(source,{loader:'ts',format:'esm',target:'es2022'});
 const js=code.replace(/^import .*?;\s*/gm,'');let handler;
 new Function(...names,'Deno',js)(...values,{serve:fn=>{handler=fn}});return handler;
}
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});
let allowed=true,created=0,staffRow=null,codeRow=null,actorRole='administrator';const calls=[];
const db={
 rpc:async(name,args)=>{calls.push([name,args]);return {data:allowed}},
 auth:{admin:{createUser:async()=>{created++;return {data:{user:{id:'new-user'}}}},deleteUser:async()=>({})}},
 from:table=>{
  if(table==='staff')return {insert:async row=>{staffRow=row;return {}},select:()=>({eq:()=>({maybeSingle:async()=>({data:{id:'admin',full_name:'Admin',role:actorRole,status:'approved'}})})})};
  if(table==='access_codes')return {select:()=>({eq:async()=>({count:1})}),insert:async row=>{codeRow=row;return {}}};
  if(table==='audit_log')return {insert:async()=>({})};
  throw Error('Unexpected table '+table);
 }
};
const reg=await compile('supabase/functions/admin-register/index.ts',
 ['admin','clientIp','json','safe','withinRateLimit','sha256Hex','normalizeNigerianWhatsApp'],
 [()=>db,()=> '127.0.0.1',json,fn=>fn,async()=>true,async()=> 'hash',()=>'+2348031234567']);
const request=()=>new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({fullName:'Example HR',email:'hr@example.org',phone:'08031234567',whatsappConsent:true,position:'Human Resources',password:'A password 123',inviteCode:'HR-CODE-123'})});
let response=await reg(request());assert.equal(response.status,200);assert.equal(staffRow.role,'hr');assert.equal(staffRow.status,'pending');assert.equal(calls[0][1].p_role,'hr');
allowed=false;response=await reg(request());assert.equal(response.status,403);assert.equal(created,1,'wrong role code cannot create an account');

const settings=await compile('supabase/functions/admin-settings/index.ts',
 ['admin','json','safe','userFrom','encryptText','sha256Hex','loadProvider','testProvider','sessionAal'],
 [()=>db,json,fn=>fn,async()=>({id:'admin'}),async()=>'',async()=> 'hash',async()=>null,async()=>({}),()=>'aal1']);
const codeRequest=()=>new Request('https://example.test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'code_create',label:'HR',allowedRoles:['hr'],custom:'HR-CODE-123'})});
response=await settings(codeRequest());assert.equal(response.status,200);assert.deepEqual(codeRow.allowed_roles,['hr']);
actorRole='hr';codeRow=null;response=await settings(codeRequest());assert.equal(response.status,403);assert.equal(codeRow,null,'HR cannot create access codes without administrator authority');
console.log('PASS shared public footers and approval-required HR self-registration');
