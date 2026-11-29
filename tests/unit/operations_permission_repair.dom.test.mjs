import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const source=readFileSync('frontend/js/pages/admin-dashboard.js','utf8');
const start=source.indexOf(' function roleDialog(role){'),end=source.indexOf(' function editAdministratorProfile()',start);
assert.ok(start>=0&&end>start,'role editor can be exercised');
async function run({existing,repair=false,hide=false,moduleHidden=false,upgrade=false,expectConflict=true,roleCode='operations',module='website_settings',level='write',target='admin.site',hiddenTabs=['admin.site']}){
 const dom=new JSDOM('<!doctype html><body></body>',{url:'https://example.test',runScripts:'outside-only'}),w=dom.window;
 w.eval(readFileSync('frontend/js/role-permission-editor.js','utf8'));w.eval(readFileSync('frontend/js/role-duties.js','utf8'));
 const role={code:roleCode,name:roleCode,description:'',dashboard_modules:existing&&!moduleHidden?[module]:[]};
 const D={perms:[{role:roleCode,module,level:existing?level:'none'}]};
 let saved=null;
 const sb={from(table){return {select(){return this},eq(){return Promise.resolve({data:table==='role_dashboard_hidden_tabs'?hiddenTabs.map(tab=>({tab})):[],error:null})}}},async rpc(name,args){assert.equal(name,'admin_save_role_with_profile');saved=args;return {data:{},error:null}}};
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const modal=html=>{const m=w.document.createElement('div');m.innerHTML='<div class="mbox">'+html+'</div>';w.document.body.append(m);return m};
 const roleDialog=new Function('window','document','modal','esc','D','MODS','sb','toast','load','render',source.slice(start,end)+';return roleDialog;')(w,w.document,modal,esc,D,[[module,module,'Permission']],sb,()=>{},async()=>{},()=>{});
 roleDialog(role);await new Promise(resolve=>setTimeout(resolve,20));
 if(existing){if(expectConflict)assert.ok(w.document.querySelector(`[data-reveal-area="${module}"]`),'existing conflict has an explicit repair action');if(repair)w.document.querySelector(`[data-reveal-area="${module}"]`).click();if(upgrade){const field=w.document.querySelector(`[data-role-level="${module}"]`);field.value='write';field.dispatchEvent(new w.Event('change'));}}
 else {w.document.querySelector('[data-role-add]').click();w.document.querySelector(`[data-role-include="${module}"]`).click();if(level==='write'&&module!=='website_settings'){const field=w.document.querySelector(`[data-role-level="${module}"]`);field.value='write';field.dispatchEvent(new w.Event('change'));}}
 if(hide){const tab=w.document.querySelector(`[data-role-tab="${target}"]`);tab.checked=false;tab.dispatchEvent(new w.Event('change'));}
 w.document.querySelector('#roleSave').click();await new Promise(resolve=>setTimeout(resolve,20));
 assert.ok(saved);dom.window.close();return saved;
}
const unchanged=await run({existing:true});assert.ok(unchanged.p_hidden_tabs.includes('admin.site'),'an existing restriction remains until admin repairs it');
const repaired=await run({existing:true,repair:true});assert.ok(!repaired.p_hidden_tabs.includes('admin.site'));assert.ok(repaired.p_dashboard_modules.includes('website_settings'));
const repairedModule=await run({existing:true,repair:true,moduleHidden:true});assert.ok(repairedModule.p_dashboard_modules.includes('website_settings'));assert.ok(!repairedModule.p_hidden_tabs.includes('admin.site'));
const newlyGranted=await run({existing:false});assert.ok(!newlyGranted.p_hidden_tabs.includes('admin.site'),'a new grant reveals the previously hidden tab');
const deliberatelyHidden=await run({existing:false,hide:true});assert.ok(deliberatelyHidden.p_hidden_tabs.includes('admin.site'),'explicit tab restrictions remain in force');
const career=await run({existing:false,roleCode:'hr',module:'recruitment',hiddenTabs:['hr.vacancies','hr.applications','admin.team']});
assert.ok(!career.p_hidden_tabs.includes('hr.vacancies')&&!career.p_hidden_tabs.includes('hr.applications'),'new career permission exposes both HR career tabs');assert.ok(career.p_hidden_tabs.includes('admin.team'),'new career permission does not reveal unrelated protected tabs');
const finance=await run({existing:false,roleCode:'finance',module:'payments',hiddenTabs:['admin.payments','admin.enrolment','admin.payset']});
assert.ok(!finance.p_hidden_tabs.includes('admin.payments')&&!finance.p_hidden_tabs.includes('admin.enrolment'),'finance write grant reveals its eligible tabs');assert.ok(finance.p_hidden_tabs.includes('admin.payset'),'payment method settings remain protected');
const team=await run({existing:true,repair:true,roleCode:'hr',module:'governance_team',hiddenTabs:['hr.team','admin.team']});
assert.ok(!team.p_hidden_tabs.includes('hr.team'));assert.ok(team.p_hidden_tabs.includes('admin.team'),'team permission does not reveal super-administrator staff controls');
const gallery=await run({existing:true,upgrade:true,expectConflict:false,roleCode:'operations',module:'media',level:'read',hiddenTabs:['admin.media']});
assert.ok(!gallery.p_hidden_tabs.includes('admin.media'),'an upgrade reveals a newly eligible gallery tab');
console.log('PASS role grants and dashboard visibility can be reconciled without widening access or overriding an explicit restriction');
