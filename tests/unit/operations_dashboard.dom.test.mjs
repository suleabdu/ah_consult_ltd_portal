import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const html=readFileSync('frontend/admin-dashboard.html','utf8');
const source=readFileSync('frontend/js/pages/admin-dashboard.js','utf8');
async function dashboard({hidden=[],level='write'}={}){
 const dom=new JSDOM(html,{url:'https://portal.example/admin-dashboard.html',runScripts:'outside-only'}),w=dom.window;
 w.scrollTo=()=>{};w.APPLY_CONFIG={SUPABASE_URL:'https://example.supabase.co',SUPABASE_ANON_KEY:'public'};
 const rows={staff:[{id:'operations-user',role:'operations',status:'approved',full_name:'Operations User'}],role_permissions:[{role:'operations',module:'website_settings',level}],staff_roles:[{code:'operations',name:'Operations',is_system:true,dashboard_modules:['website_settings']}],role_dashboard_hidden_tabs:hidden.map(tab=>({tab})),site_settings:[]};
 const sb={auth:{async getSession(){return {data:{session:{access_token:'test',user:{id:'operations-user'}}}}},mfa:{async getAuthenticatorAssuranceLevel(){return {data:{currentLevel:'aal1',nextLevel:'aal1'}}}}},
  from(table){let filters=[];const q={select(){return q},eq(k,v){filters.push([k,v]);return q},in(){return q},order(){return q},range(){return q},limit(){return q},maybeSingle(){return Promise.resolve({data:(rows[table]||[]).find(row=>filters.every(([k,v])=>row[k]===v))||null,error:null})},then(resolve,reject){return Promise.resolve({data:rows[table]||[],error:null}).then(resolve,reject)}};return q},
  async rpc(){return {data:[],error:null}},channel(){return {on(){return this},subscribe(){return this}}}};
 w.supabase={createClient(){return sb}};
 w.eval(readFileSync('frontend/js/website-settings-scroll.js','utf8'));
 for(const file of ['site-assets','website','gallery','roles'])w.eval(readFileSync(`frontend/js/admin/${file}.js`,'utf8'));
 w.eval(source);await new Promise(resolve=>setTimeout(resolve,100));
 return dom;
}
const dom=await dashboard();
assert.equal(dom.window.document.getElementById('app').hidden,false,'approved operations user reaches dashboard');
assert.match(dom.window.document.getElementById('main').textContent,/Website settings/,'dashboard opens the assigned workspace rather than staying blank');
assert.ok(dom.window.document.querySelector('.website-settings-index'),'the assigned workspace includes the section navigator');
assert.ok(dom.window.document.querySelector('#contactsManager'),'section navigation preserves the contacts editor host');
assert.ok(dom.window.document.querySelector('[data-v="site"]:not([aria-disabled="true"])'),'granted website settings are reachable');
dom.window.document.querySelector('[data-v="site"]').click();
assert.match(dom.window.document.getElementById('main').textContent,/Website settings/,'website settings opens for Operations');
dom.window.close();
for(const scenario of [{hidden:['admin.site']},{level:'none'}]){
 const limited=await dashboard(scenario),button=limited.window.document.querySelector('[data-v="site"]');
 assert.ok(!button||button.getAttribute('aria-disabled')==='true','hidden or revoked website access never opens');
 assert.doesNotMatch(limited.window.document.getElementById('main').textContent,/Website settings/,'hidden or revoked access does not land on website settings');
 if(scenario.hidden)assert.match(limited.window.document.getElementById('main').textContent,/dashboard visibility/i,'a granted but hidden workspace explains how to resolve the conflict');
 limited.window.close();
}
console.log('PASS Operations dashboard loads the explicitly assigned Website Settings workspace');
