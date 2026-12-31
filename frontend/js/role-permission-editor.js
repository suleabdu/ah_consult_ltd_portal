(function () {
 'use strict';
 // The catalogue contains only permission modules enforced by the backend.
 const GROUPS=[
  ['Students & finance',['applications','payments','intakes']],
  ['Academic delivery',['courses','lecturers','results']],
  ['Website & branding',['website_settings','media']],
  ['Careers & people',['recruitment','hr_activities']],
  ['Governance & system',['governance_team','governance_roles','governance_user_invite','governance_audit','governance_health']]
 ];
 const GOVERNANCE_TABS=[
  ['Reports & analytics','Availability depends on the role and dashboard settings.'],
  ['Payment methods','Super administrator only.'],
  ['Staff & access','Super administrator only in the Admin dashboard; Team & access controls delegated HR workspace access.'],
  ['Role permissions','Super administrator only in the Admin dashboard; Role management controls delegated HR workspace access.'],
  ['Website settings','The super administrator may grant editing to the Operations role.'],['Audit trail','Delegable through Audit centre.'],
  ['System health','Delegable through System health.'],['Release checks','Super administrator or academic role.'],
  ['Archives','Super administrator only.'],['Career application deletion requests','Super administrator only.'],
  ['Restricted deletion','Super administrator only.']
 ];
 // Only actions enforced by the database and server are listed here. These
 // controls deny actions; they never grant access beyond a module permission.
 const ACTIONS=[
  ['Careers · vacancies',[
   ['recruitment.vacancy.create','Create vacancies'],['recruitment.vacancy.edit','Edit vacancies'],['recruitment.vacancy.delete','Delete vacancies'],['recruitment.vacancy.publish','Publish vacancies']]],
  ['Careers · questions and applications',[
   ['recruitment.question.create','Create questions'],['recruitment.question.edit','Edit questions'],['recruitment.question.delete','Delete questions'],['recruitment.question.copy','Copy questions'],['recruitment.application.shortlist','Shortlist applicants for interview'],['recruitment.application.reject','Reject applicants'],['recruitment.application.request_deletion','Request application deletion']]],
  ['Careers · applicant feedback',[
   ['recruitment.feedback.email','Send applicant email feedback'],['recruitment.feedback.whatsapp','Send applicant WhatsApp feedback']]],
  ['Careers · AI evidence',[
   ['recruitment.ai_review','Request AI-assisted evidence summaries']]],
  ['People & development',[
   ['hr.activity.create','Create activities and courses'],['hr.activity.edit','Edit activities and courses'],['hr.activity.delete','Delete activities and courses'],['hr.activity.email_team','Email the team']]],
  ['Governance · team',[
   ['governance.team.approve','Approve staff'],['governance.team.reject','Reject staff'],['governance.team.suspend','Suspend staff'],['governance.team.restore_pending','Return staff to pending'],['governance.team.assign_role','Assign staff roles']]],
  ['Governance · roles',[
   ['governance.role.create','Create custom roles'],['governance.role.edit','Edit custom roles'],['governance.role.delete','Delete custom roles']]],
  ['Students',[['applications.profile_changes','Approve changes to a student’s name, birth date, gender and photo']]],
  ['Course results',[
   ['results.upload','Enter and upload marks'],['results.publish','Approve and publish results (Academic Coordinator and Exam Officer only)'],['results.reopen','Reopen published results for correction']]]
 ];
 // These control dashboard navigation only. They do not grant data or task access.
 const TABS=[
  ['Admin · students & finance', [['admin.apps','Applicants and admitted students'],['admin.addStudent','Add one student'],['admin.bulkImport','Register many students'],['admin.payments','Payments'],['admin.enrolment','Extra course requests'],['admin.deferments','Deferral requests'],['admin.profileChanges','Changes to student details'],['admin.intakes','Start dates (intakes)'],['admin.appQuestions','Application questions']]],
  ['Admin · academic delivery', [['admin.courses','Courses'],['admin.lecturers','Tutors'],['admin.results','Course results']]],
  ['Admin · documents & engagement', [['admin.documents','Student documents'],['admin.docTemplates','Documents (design and wording)'],['admin.media','Homepage gallery'],['admin.whatsapp','WhatsApp communications']]],
  ['Admin · governance & system', [['admin.intelligence','Reports & analytics'],['admin.payset','Payment methods'],['admin.team','Users & accounts'],['admin.perms','Role permissions'],['admin.site','Website settings'],['admin.audit','Activity log'],['admin.health','System health'],['admin.release','Release checks'],['admin.recruitmentDeletion','Career application deletion requests'],['admin.records','Record keeping'],['admin.danger','Restricted deletion']]],
  ['HR · careers', [['hr.vacancies','Vacancies'],['hr.applications','Applications']]],
  ['HR · people & development', [['hr.activities','Activities & refresher courses'],['hr.email','Email the team']]],
  ['HR · governance & system', [['hr.team','Team access'],['hr.roles','Roles & permissions'],['hr.invite','Invite staff'],['hr.audit','Activity log'],['hr.health','System health']]]
 ];
 // Only map tabs whose current navigation policy can expose them. This list
 // controls presentation and never adds a module or bypasses server checks.
 function tabsForModule(module,level,role){
  if(level!=='read'&&level!=='write')return [];
  const write=level==='write',adminWorkspace=role!=='tutor';
  const mapping={
   applications:[...(adminWorkspace?['admin.apps','admin.documents','admin.deferments',...(write?['admin.profileChanges']:[])]:[]),...(role==='registrar'&&write?['admin.addStudent','admin.bulkImport','admin.appQuestions']:[])],
   payments:adminWorkspace?['admin.payments',...((write||role==='registrar'||role==='academic')?['admin.enrolment']:[])]:[],
   intakes:adminWorkspace?['admin.intakes']:[],courses:adminWorkspace?['admin.courses']:[],lecturers:adminWorkspace?['admin.lecturers']:[],results:adminWorkspace?['admin.results']:[],
   media:adminWorkspace&&write?['admin.media']:[],website_settings:role==='operations'&&write?['admin.site']:[],
   recruitment:['hr.vacancies','hr.applications'],hr_activities:['hr.activities',...(write?['hr.email']:[])],
   governance_team:['hr.team'],governance_roles:['hr.roles'],governance_user_invite:role==='hr'&&write?['hr.invite']:[],
   governance_audit:[...(adminWorkspace?['admin.audit']:[]),'hr.audit'],governance_health:[...(adminWorkspace?['admin.health']:[]),'hr.health']
  };
  return mapping[module]||[];
 }
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 // A built-in role with no saved choice sees every area it has access to. Show that as ticked, and keep it that way on
 // save, so adding one area never hides the others. (The HR workspace always needs an explicit choice.)
 const seesAll=role=>!!role.is_system&&role.code!=='hr'&&!(role.dashboard_modules||[]).length;
 function mount(root,modules,permissionRows,role){
  const open=seesAll(role);
  const byId=new Map(modules.map(module=>[module[0],module]));
  const state=Object.fromEntries(modules.map(([id])=>[id,{level:(permissionRows.find(p=>p.role===role.code&&p.module===id)||{}).level||'none',shown:(role.dashboard_modules||[]).includes(id)}]));
  if(open)Object.values(state).forEach(entry=>{entry.shown=entry.level!=='none';});
  const levels=id=>id==='governance_audit'||id==='governance_health'?['none','read']:id==='governance_user_invite'||id==='website_settings'?['none','write']:['none','read','write'];
  const levelLabel=(id,level)=>level==='none'?'No access':level==='read'?'View only':id==='governance_user_invite'?'Allow invitations':'View and edit';
  root.innerHTML='<div class="role-permission-editor"><p class="sub">Manage supported permission areas below. Some sensitive tasks remain restricted to designated roles; access to an area does not override those checks.</p><div class="tw role-permission-table-wrap"><table class="rt role-permission-table"><thead><tr><th scope="col">Permission area</th><th scope="col">Access</th><th scope="col">Dashboard</th><th scope="col">Action</th></tr></thead><tbody data-role-rows></tbody></table></div><p class="sub" data-role-empty hidden>No permissions selected. Use Add permission to choose an area.</p><button type="button" class="btn g" data-role-add aria-expanded="false">Add permission</button><div class="role-permission-browser" data-role-browser hidden><p class="sub">Expand a group and add a supported permission area.</p><div data-role-groups></div></div></div>';
  const rows=root.querySelector('[data-role-rows]'),empty=root.querySelector('[data-role-empty]'),browser=root.querySelector('[data-role-browser]'),add=root.querySelector('[data-role-add]'),groups=root.querySelector('[data-role-groups]');
  groups.innerHTML=GROUPS.map(([label,ids],index)=>`<details><summary>${esc(label)}</summary><div class="role-group-controls"><label><input type="checkbox" data-role-group="${index}"> Select all permission areas</label><button type="button" class="btn s g" data-role-group-clear="${index}">Deselect all</button></div><p class="sub">New areas are added with view access where available. Staff invitations and Website Settings grant their respective actions when selected; existing access levels stay unchanged.</p><div class="role-permission-options">${ids.filter(id=>byId.has(id)).map(id=>{const item=byId.get(id);return `<div class="role-permission-option"><div><strong>${esc(item[1])}</strong><small>${esc(item[2])}</small></div><button type="button" class="btn s g" data-role-include="${esc(id)}">Add</button></div>`}).join('')}</div>${label==='Governance & system'?`<div class="role-governance-explanation"><p class="sub">Admin dashboard tabs and their current access rules are listed below. Dashboard tab visibility is configured separately and cannot override protected server access.</p><ul>${GOVERNANCE_TABS.map(([name,rule])=>`<li><strong>${esc(name)}:</strong> ${esc(rule)}</li>`).join('')}</ul></div>`:''}</details>`).join('');
  function updateAddButtons(){groups.querySelectorAll('[data-role-include]').forEach(button=>{const entry=state[button.dataset.roleInclude],active=entry.level!=='none'||entry.shown;button.disabled=active;button.textContent=active?'Added':'Add';});groups.querySelectorAll('[data-role-group]').forEach(input=>{const ids=GROUPS[Number(input.dataset.roleGroup)][1].filter(id=>byId.has(id)),count=ids.filter(id=>state[id].level!=='none'||state[id].shown).length;input.checked=ids.length>0&&count===ids.length;input.indeterminate=count>0&&count<ids.length;});}
  function renderRows(){
   const selected=modules.filter(([id])=>state[id].level!=='none'||state[id].shown);
   rows.innerHTML=selected.map(([id,label,description])=>{const entry=state[id];return `<tr><td><strong>${esc(label)}</strong><small>${esc(description)}</small></td><td><label class="role-sr-only" for="role-perm-${esc(id)}">Access for ${esc(label)}</label><select id="role-perm-${esc(id)}" class="sel" data-role-level="${esc(id)}">${levels(id).map(level=>`<option value="${level}" ${entry.level===level?'selected':''}>${esc(levelLabel(id,level))}</option>`).join('')}</select></td><td><label class="role-permission-toggle"><input type="checkbox" data-role-visible="${esc(id)}" ${entry.shown?'checked':''} ${entry.level==='none'?'disabled':''}> Show</label></td><td><button type="button" class="btn s g" data-role-remove="${esc(id)}" aria-label="Remove ${esc(label)} permission">Remove</button></td></tr>`;}).join('');
   empty.hidden=selected.length>0;
   rows.querySelectorAll('[data-role-level]').forEach(select=>select.onchange=()=>{const entry=state[select.dataset.roleLevel];const was=entry.level;entry.level=select.value;if(open&&was==='none'&&entry.level!=='none')entry.shown=true;const checkbox=rows.querySelector(`[data-role-visible="${select.dataset.roleLevel}"]`);if(entry.level==='none'){entry.shown=false;checkbox.checked=false;}checkbox.disabled=entry.level==='none';updateAddButtons();});
   rows.querySelectorAll('[data-role-visible]').forEach(checkbox=>checkbox.onchange=()=>{state[checkbox.dataset.roleVisible].shown=checkbox.checked;});
   rows.querySelectorAll('[data-role-remove]').forEach(button=>button.onclick=()=>{state[button.dataset.roleRemove]={level:'none',shown:false};renderRows();updateAddButtons();});
  }
  add.onclick=()=>{browser.hidden=!browser.hidden;add.setAttribute('aria-expanded',String(!browser.hidden));};
  groups.querySelectorAll('[data-role-include]').forEach(button=>button.onclick=()=>{const id=button.dataset.roleInclude;state[id]={level:id==='governance_user_invite'||id==='website_settings'?'write':'read',shown:true};renderRows();updateAddButtons();});
  function setGroup(index,enabled){GROUPS[index][1].filter(id=>byId.has(id)).forEach(id=>{if(!enabled)state[id]={level:'none',shown:false};else if(state[id].level==='none')state[id]={level:id==='governance_user_invite'||id==='website_settings'?'write':'read',shown:true};});renderRows();updateAddButtons();}
  groups.querySelectorAll('[data-role-group]').forEach(input=>input.onchange=()=>setGroup(Number(input.dataset.roleGroup),input.checked));
  groups.querySelectorAll('[data-role-group-clear]').forEach(button=>button.onclick=()=>setGroup(Number(button.dataset.roleGroupClear),false));
  renderRows();updateAddButtons();
  return {
   value:()=>{const shown=modules.filter(([id])=>state[id].shown).map(([id])=>id),all=modules.every(([id])=>state[id].level==='none'||state[id].shown);return {permissions:Object.fromEntries(modules.map(([id])=>[id,state[id].level])),modules:open&&all?[]:shown,shown};},
   show:id=>{if(state[id]&&state[id].level!=='none'){state[id].shown=true;renderRows();updateAddButtons();}}
  };
 }
 function mountActions(root,deniedActions){
  const denied=new Set(Array.isArray(deniedActions)?deniedActions:[]);
  root.innerHTML=`<section class="role-action-settings"><h4>Specific task restrictions</h4><p class="sub">Uncheck a task to deny it for this role. A checked task is available only when its permission area and the server's role rules also allow it. Other tasks continue to follow their existing permission-area rules.</p>${ACTIONS.map(([group,actions],index)=>`<details><summary>${esc(group)}</summary><div class="role-group-controls"><label><input type="checkbox" data-action-group="${index}"> Select all tasks</label><button type="button" class="btn s g" data-action-clear="${index}">Deselect all</button></div><div class="role-action-list" data-action-list="${index}">${actions.map(([id,label])=>`<label><input type="checkbox" data-role-action="${esc(id)}" ${denied.has(id)?'':'checked'}> ${esc(label)}</label>`).join('')}</div></details>`).join('')}</section>`;
  root.querySelectorAll('[data-action-group]').forEach(group=>{const list=root.querySelector(`[data-action-list="${group.dataset.actionGroup}"]`),items=[...list.querySelectorAll('[data-role-action]')];const sync=()=>{const count=items.filter(x=>x.checked).length;group.checked=count===items.length;group.indeterminate=count>0&&count<items.length;};group.onchange=()=>{items.forEach(x=>{x.checked=group.checked});sync()};items.forEach(x=>x.addEventListener('change',sync));root.querySelector(`[data-action-clear="${group.dataset.actionGroup}"]`).onclick=()=>{items.forEach(x=>{x.checked=false});sync()};sync();});
  return {value:()=>[...root.querySelectorAll('[data-role-action]')].filter(input=>!input.checked).map(input=>input.dataset.roleAction)};
 }
 function mountTabs(root,hiddenTabs){
  const hidden=new Set(Array.isArray(hiddenTabs)?hiddenTabs:[]);
  // Preserve an administrator's explicit choice made in this editing session.
  const touched=new Set();
  root.innerHTML=`<section class="role-action-settings"><h4>Dashboard tab visibility</h4><p class="sub">Choose which tabs appear as available within each group. This changes navigation only; access still requires the applicable permission area and server-side task rules. Unchecked tabs remain visible as locked where their group is available. Some Admin tabs remain protected to super administrators or designated roles.</p>${TABS.map(([group,tabs],index)=>`<details><summary>${esc(group)}</summary><div class="role-group-controls"><label><input type="checkbox" data-tab-group="${index}"> Select all tabs</label><button type="button" class="btn s g" data-tab-clear="${index}">Deselect all</button></div><div class="role-action-list" data-tab-list="${index}">${tabs.map(([id,label])=>`<label><input type="checkbox" data-role-tab="${esc(id)}" ${hidden.has(id)?'':'checked'}> ${esc(label)}</label>`).join('')}</div></details>`).join('')}</section>`;
  function syncGroup(input){const list=input.closest('[data-tab-list]'),group=root.querySelector(`[data-tab-group="${list.dataset.tabList}"]`),items=[...list.querySelectorAll('[data-role-tab]')],count=items.filter(x=>x.checked).length;group.checked=count===items.length;group.indeterminate=count>0&&count<items.length;}
  root.querySelectorAll('[data-tab-group]').forEach(group=>{const list=root.querySelector(`[data-tab-list="${group.dataset.tabGroup}"]`),items=[...list.querySelectorAll('[data-role-tab]')];group.onchange=()=>{items.forEach(x=>{x.checked=group.checked;touched.add(x.dataset.roleTab)});if(items.length)syncGroup(items[0])};items.forEach(x=>x.addEventListener('change',()=>{touched.add(x.dataset.roleTab);syncGroup(x)}));root.querySelector(`[data-tab-clear="${group.dataset.tabGroup}"]`).onclick=()=>{items.forEach(x=>{x.checked=false;touched.add(x.dataset.roleTab)});if(items.length)syncGroup(items[0])};if(items.length)syncGroup(items[0]);});
  return {
   value:()=>[...root.querySelectorAll('[data-role-tab]')].filter(input=>!input.checked).map(input=>input.dataset.roleTab),
   revealIfUntouched:id=>{const input=[...root.querySelectorAll('[data-role-tab]')].find(item=>item.dataset.roleTab===id);if(input&&!touched.has(id)){input.checked=true;syncGroup(input);}},
   reveal:id=>{const input=[...root.querySelectorAll('[data-role-tab]')].find(item=>item.dataset.roleTab===id);if(input){input.checked=true;touched.add(id);syncGroup(input);}}
  };
 }
 window.AHRolePermissionEditor={seesAll,mount,mountActions,mountTabs,tabsForModule};
})();
