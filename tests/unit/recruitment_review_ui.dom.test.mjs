import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

async function run(writeAccess){
 const dom=new JSDOM('<div id="root"></div>',{url:'https://example.test/hr-dashboard.html',runScripts:'outside-only'}),w=dom.window;
 const app1={id:'a1',vacancy_id:'v1',full_name:'Applicant One',email:'one@example.test',phone:'08012345678'},app2={id:'a2',vacancy_id:'v1',full_name:'Applicant Two',email:'two@example.test',phone:'08012345679'};
 const data={staff_roles:[{code:'hr',name:'HR',dashboard_modules:['recruitment'],is_system:true}],recruitment_vacancies:[{id:'v1',title:'Architect'}],recruitment_questions:[],recruitment_applications:[app1,app2],recruitment_deletion_requests:[],hr_activities:[]},calls=[],messages=[];
 const sb={auth:{mfa:{getAuthenticatorAssuranceLevel:async()=>({data:{currentLevel:'aal1',nextLevel:'aal1'}})}},
  from(table){const q={select(){return q},eq(){return q},in(){return q},order(){return Promise.resolve({data:data[table]||[],error:null})},maybeSingle(){return Promise.resolve({data:{role:'hr',status:'approved',full_name:'HR'}})},then(ok,fail){return Promise.resolve({data:data[table]||[],error:null}).then(ok,fail)}};return q},
  async rpc(name,args){if(name==='can_read')return {data:args.m==='recruitment'};if(name==='can_write')return {data:args.m==='recruitment'&&writeAccess};if(name==='recruitment_review_applications'){calls.push(args);for(const item of data.recruitment_applications)if(args.p_ids.includes(item.id))item.review_status=args.p_decision==='shortlist'?'shortlisted':'rejected';return {data:{updated:args.p_ids.length}}}return {data:false}}};
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let confirmed=false;w.confirm=()=>confirmed;
 w.PC={esc,dt:x=>x,toast:x=>messages.push(x),modal(html){const node=w.document.createElement('div');node.innerHTML=html;w.document.body.appendChild(node);return node},async boot(){return {sb,user:{id:'staff'},signOut(){}}},shell(options){const main=w.document.createElement('main');w.document.getElementById('root').appendChild(main);const refresh=()=>{main.innerHTML=options.render('applications');options.wire('applications',main)};refresh();return {refresh}}};
 w.eval(readFileSync('frontend/js/pages/hr-dashboard.js','utf8'));await new Promise(resolve=>setTimeout(resolve,30));
 if(!writeAccess){assert.equal(w.document.querySelector('[data-review-one]'),null);dom.window.close();return;}
 const first=w.document.querySelector('[data-review-one="shortlist"]');first.click();await new Promise(resolve=>setTimeout(resolve,10));assert.equal(calls.length,0,'cancelling confirmation leaves applications unchanged');
 confirmed=true;first.click();await new Promise(resolve=>setTimeout(resolve,30));assert.equal(calls[0].p_decision,'shortlist');assert.equal(calls[0].p_ids[0],'a1');assert.match(w.document.querySelector('main').textContent,/Shortlisted for interview/);
 const all=w.document.getElementById('selectRecruitmentApplications');all.checked=true;all.dispatchEvent(new w.Event('change'));assert.match(w.document.getElementById('recruitmentSelectedCount').textContent,/2 selected/);
 w.document.querySelector('[data-review-bulk="reject"]').click();await new Promise(resolve=>setTimeout(resolve,30));assert.equal(calls[1].p_decision,'reject');assert.deepEqual([...calls[1].p_ids].sort(),['a1','a2']);assert.equal(w.document.querySelectorAll('.pill.bad').length,2);assert.ok(messages.some(x=>/Send feedback/.test(x)));
 dom.window.close();
}
await run(true);await run(false);
console.log('PASS single and bulk interview shortlisting, rejection, confirmation and permission-aware UI');
