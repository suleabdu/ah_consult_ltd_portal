import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const source=readFileSync('frontend/js/pages/hr-dashboard.js','utf8');
async function run(writeAccess){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.org/hr-dashboard.html',runScripts:'outside-only'}),w=dom.window;
 const vacancy={id:'vacancy-1',title:'Architect'},application={id:'application-1',vacancy_id:'vacancy-1',full_name:'Amina Example',email:'amina@example.org',phone:'08012345678',submitted_at:'2026-01-01'};
 const requests=[],calls=[],messages=[],trackingCalls=[],aiCalls=[];
 const data={staff_roles:[{code:'hr',name:'HR',dashboard_modules:['recruitment'],is_system:true}],recruitment_vacancies:[vacancy],recruitment_questions:[],recruitment_applications:[application],recruitment_deletion_requests:requests,hr_activities:[]};
 const sb={auth:{mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal1',nextLevel:'aal1'}})}},
  from(table){const q={select(){return q},eq(){return q},in(){return q},order(){return Promise.resolve({data:data[table]||[],error:null})},maybeSingle(){return Promise.resolve({data:{role:'hr',status:'approved',full_name:'HR Person'}})},then(ok,fail){return Promise.resolve({data:data[table]||[],error:null}).then(ok,fail)}};return q;},
  async rpc(name,args){calls.push([name,args]);if(name==='can_read')return {data:args.m==='recruitment'};if(name==='can_write')return {data:args.m==='recruitment'&&writeAccess};if(name==='recruitment_request_deletion'){requests.push({id:'request-1',application_id:application.id,status:'pending',reason:args.p_reason});return {data:{id:'request-1'}}}return {data:false}}
 };
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 w.PC={esc,dt:x=>x,toast:x=>messages.push(x),modal(html){const node=w.document.createElement('div');node.innerHTML=html;w.document.body.appendChild(node);return node},async boot(){return {sb,user:{id:'staff-1'},signOut(){}}},shell(options){const target=w.document.createElement('main');w.document.getElementById('root').appendChild(target);const refresh=()=>{target.innerHTML=options.render('applications');options.wire('applications',target)};refresh();return {refresh}}};
 w.AHRecruitmentFeedbackTracking={mount(options){trackingCalls.push(options);options.root.textContent='Tracking ready'}};
 w.AHRecruitmentAIEvidence={open(options){aiCalls.push(options)}};
 w.eval(source);await new Promise(r=>setTimeout(r,30));
 assert.equal(w.document.querySelector('a[href="admin-dashboard.html"]'),null,'HR staff do not see the admin workspace link');
 w.document.querySelector('#openFeedbackTracking').click();assert.equal(trackingCalls.length,1,'feedback tracking opens from applications');
 assert.match(w.document.querySelector('[data-tracking-host]').textContent,/Tracking ready/);
 w.document.querySelector('[data-tracking-close]').click();
 const aiButton=w.document.querySelector('#openAiEvidence');assert.equal(!!aiButton,writeAccess,'AI review requires recruitment write access');
 if(aiButton){aiButton.click();assert.equal(aiCalls.length,1,'AI review opens from applications');}
 const button=w.document.querySelector('[data-request-application-deletion]');
 if(!writeAccess){assert.equal(button,null,'read-only staff cannot request deletion');dom.window.close();return}
 assert.ok(button);button.click();const dialog=w.document.querySelector('#recruitmentDeletionReason').closest('div');
 w.document.querySelector('#recruitmentDeletionSubmit').click();assert.match(w.document.querySelector('#recruitmentDeletionMessage').textContent,/10 and 500/);
 w.document.querySelector('#recruitmentDeletionReason').value='Applicant requested removal';w.document.querySelector('#recruitmentDeletionSubmit').click();await new Promise(r=>setTimeout(r,30));
 assert.deepEqual(calls.filter(x=>x[0]==='recruitment_request_deletion').map(x=>x[1].p_application),['application-1']);
 assert.match(w.document.querySelector('main').textContent,/awaiting super administrator review/i);
 assert.equal(w.document.querySelector('[data-request-application-deletion]'),null,'pending request cannot be duplicated');
 assert.ok(messages.some(x=>/sent for super administrator review/i.test(x)));assert.ok(!dialog.isConnected);
 dom.window.close();
}
await run(true);await run(false);
// Exercise the actual administrator queue page (js/admin/careers-deletion.js) against a controlled backend.
const adminSource=readFileSync('frontend/js/pages/admin-dashboard.js','utf8'),adminHtml=readFileSync('frontend/admin-dashboard.html','utf8');
assert.ok(adminSource.includes("if(view==='recruitmentDeletion'&&careersDeletionPage)careersDeletionPage.wire(M);"),'super administrator deletion queue is wired');
assert.ok(adminSource.includes('AHAdminCareersDeletion.make({sb,isAdmin,'),'the page receives the real administrator check');
assert.ok(!adminSource.includes('recruitment-delete')&&!adminSource.includes('recruitment_reject_deletion'),'dashboard no longer carries the page code');
assert.ok(adminHtml.includes('/js/admin/careers-deletion.js?v=')&&adminHtml.indexOf('/js/admin/careers-deletion.js')<adminHtml.indexOf('/js/pages/admin-dashboard.js'),'page file loads before the dashboard');
const adminDom=new JSDOM('<main></main>',{url:'https://example.org/admin-dashboard.html',runScripts:'outside-only'}),d=adminDom.window.document;
adminDom.window.eval(readFileSync('frontend/js/admin/careers-deletion.js','utf8'));
let allow=false;const adminCalls=[],notices=[];
const rows=[{id:'request-1',application_id:'application-1',requested_by_name:'HR',reason:'Duplicate application',status:'pending',requested_at:'2026-01-01'},{id:'request-2',application_id:'application-2',requested_by_name:'HR',reason:'Requested by applicant',status:'approved',requested_at:'2026-01-01'}];
const adminDb={from(table){const q={select(){return q},in(){return q},order(){return Promise.resolve({data:rows.filter(x=>['pending','approved'].includes(x.status)),error:null})},then(ok,fail){const value=table==='recruitment_applications'?[{id:'application-1',full_name:'Amina',vacancy_id:'vacancy-1'},{id:'application-2',full_name:'Bala',vacancy_id:'vacancy-1'}]:[{id:'vacancy-1',title:'Architect'}];return Promise.resolve({data:value,error:null}).then(ok,fail)}};return q},async rpc(name,args){adminCalls.push([name,args]);rows.find(x=>x.id===args.p_request).status='rejected';return {data:{}}},functions:{async invoke(name,args){adminCalls.push([name,args]);rows.find(x=>x.id===args.body.request_id).status='completed';return {data:{status:'completed'}}}}};
const adminEsc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
adminDom.window.confirm=()=>allow;
const openAdmin=(isAdmin,sb)=>{const page=adminDom.window.AHAdminCareersDeletion.make({isAdmin,sb,esc:adminEsc,fmtDate:x=>x,toast:x=>notices.push(x),askNote:async()=>'The record should be retained.'}),main=d.querySelector('main');main.innerHTML=page.view();page.wire(main)};
openAdmin(false,{from(){throw new Error('must not load')}});await new Promise(r=>setTimeout(r,10));
assert.equal(d.querySelectorAll('[data-confirm-recruitment-deletion]').length,0,'other staff load nothing and get no buttons');
openAdmin(true,adminDb);
await new Promise(r=>setTimeout(r,30));
assert.match(d.querySelector('main').textContent,/awaiting super administrator decision/i);
assert.match(d.querySelector('main').textContent,/cleanup needs to be retried/i);
d.querySelector('[data-confirm-recruitment-deletion="request-1"]').click();await new Promise(r=>setTimeout(r,10));assert.equal(adminCalls.length,0,'cancelled approval does not delete');
d.querySelector('[data-reject-recruitment-deletion="request-1"]').click();await new Promise(r=>setTimeout(r,30));assert.equal(adminCalls[0][0],'recruitment_reject_deletion');assert.equal(rows[0].status,'rejected');
allow=true;d.querySelector('[data-confirm-recruitment-deletion="request-2"]').click();await new Promise(r=>setTimeout(r,30));assert.equal(adminCalls[1][0],'recruitment-delete');assert.equal(rows[1].status,'completed');assert.match(d.querySelector('main').textContent,/No career application deletion requests/);
adminDom.window.close();
console.log('PASS HR deletion request requires a reason, keeps the application visible and respects write access');
console.log('PASS super administrator can reject or explicitly confirm a deletion retry');
