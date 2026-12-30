import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const source=readFileSync('frontend/js/pages/admin-dashboard.js','utf8');
const match=source.match(/const navf=([^\n]+);\r?\n/);
assert.ok(match,'administrator navigation policy exists');
const NAV2=[['overview','Overview',()=>true],['apps','Applications',()=>true],['documents','Documents',()=>true]];
const D={roles:[{code:'hr',is_system:false,dashboard_modules:['applications']}],hiddenTabs:['admin.documents'],tabSettingsReady:true};
const build=new Function('D','me','isAdmin','NAV2','moduleForNav','return '+match[1]);
const visible=build(D,{role:'hr'},false,NAV2,{apps:'applications',documents:'applications'});
assert.deepEqual(visible().map(row=>row[0]),['overview','apps']);
D.tabSettingsReady=false;
assert.deepEqual(visible().map(row=>row[0]),['overview'],'navigation fails closed if saved tab settings cannot load');
assert.deepEqual(build(D,{role:'administrator'},true,NAV2,{apps:'applications',documents:'applications'})().map(row=>row[0]),['overview','apps','documents'],'super administrator retains protected access');
// V20.30: there is no second list of links inside Website settings; the Settings cards show only what the role may open.
assert.doesNotMatch(source,/siteSections|data-site-view/);
assert.match(source,/\['grading','Grading & scores',\(\)=>isAdmin\],\['signatures','Signatures & rules',\(\)=>isAdmin\],\['backups','Backups',\(\)=>isAdmin\]/,'grading, signatures and backups are for administrators only');
assert.match(source,/\['docTemplates','Documents',\(\)=>isAdmin\]/,'documents are for administrators only');
for(const v of ['grading','docTemplates','backups'])assert.match(source,new RegExp("view==='"+v+"'&&isAdmin"),v+' starts only for an administrator');
assert.match(source,/me\.role==='operations'&&lvl\('website_settings'\)==='write'/,'website editing requires the operations role and an explicit grant');
assert.match(source,/id="whatsappSettings"[\s\S]*id="whatsappPanel"/,'WhatsApp provider management is inside the integrations workspace');
assert.match(source,/if\(section\.open&&!whatsappLoaded\)/,'WhatsApp provider settings load only when opened');
assert.deepEqual(build({...D,tabSettingsReady:true,hiddenTabs:['admin.apps']},{role:'hr'},false,[...NAV2,['students','Students',()=>true]],{apps:'applications',students:'applications',documents:'applications'})().map(row=>row[0]),['overview','documents'],'hiding Applicants hides Students with it');
console.log('PASS role-specific administrator tabs and fail-closed navigation');
