/* Admin dashboard: Role permissions page (V20.2 split, sixteenth area). Create and edit roles, choose the
   dashboard areas and tabs each role sees, delete unused custom roles and edit the administrator's duties.
   admin_save_role_with_profile and admin_delete_role enforce who may do this. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,D,esc,toast,modal}=ctx;
  const MODS=[['applications','Applicants & students','Applicants, admitted students, their requests and documents'],['payments','Payments','Payment review'],['intakes','Intakes','Intake management'],['courses','Courses','Course catalogue'],['results','Course results','Enter, upload and reopen marks. Only the Academic Coordinator and Exam Officer can approve and publish'],['media','Homepage gallery','Published media'],['website_settings','Website settings','Manage website appearance, contact information and images (Operations only)'],['lecturers','Lecturers','Teaching staff'],['recruitment','Careers','Vacancies and career applications'],['hr_activities','HR activities','Staff activities and learning'],['governance_team','Team & access','View or manage staff within delegated scope'],['governance_roles','Role management','View or manage custom roles within delegated scope'],['governance_user_invite','Invite users','Invite staff to permitted non-administrator roles'],['governance_audit','Audit centre','Read-only operational audit history'],['governance_health','System health','Read-only operational status']];
  const view=()=>`<h1>Role permissions</h1><p class="sub">Create roles, select their dashboard areas, and assign access. Sensitive operations may also require a designated institutional role.</p><div class="row"><button class="btn" id="roleCreate">Create role</button><button class="btn g" id="editAdminProfile">Edit administrator duties</button></div><div class="panel">${D.roles.filter(r=>r.code!=='administrator').map(r=>`<div class="item"><div class="hd"><div><b>${esc(r.name)}</b> <small>${esc(r.code)}</small><p>${esc(r.description||'No description provided.')}</p></div><div class="row"><button class="btn s g" data-edit-role="${esc(r.code)}">Edit</button>${r.is_system?'':`<button class="btn s r" data-delete-role="${esc(r.code)}">Delete</button>`}</div></div></div>`).join('')||'<p class="sub">Role catalogue unavailable. Apply migration 051.</p>'}</div><p class="sub">Administrator access is protected. Reassign staff before deleting a custom role.</p>`;
  function roleDialog(role){
   const r=role||{code:'',name:'',description:'',dashboard_modules:[]};
   const m=modal(`<h3>${role?'Edit role':'Create role'}</h3><label class="f">Role code<input class="in" id="roleCode" maxlength="40" value="${esc(r.code)}" ${role?'readonly':''} placeholder="e.g. training_support"></label><label class="f">Role name<input class="in" id="roleName" maxlength="80" value="${esc(r.name)}"></label><label class="f">Description<textarea id="roleDescription" maxlength="500">${esc(r.description||'')}</textarea></label>${window.AHRoleDuties.fields(r,esc)}<div id="rolePermissions"></div><div id="roleActionRestrictions"></div><div id="roleDashboardTabs"></div><div class="row"><button class="btn" id="roleSave">Save role</button><button class="btn g" id="roleClose">Cancel</button></div>`);
   m.querySelector('.mbox').style.maxWidth='900px';
   if(!window.AHRolePermissionEditor){m.querySelector('#rolePermissions').textContent='Permission editor is unavailable. Refresh and try again.';m.querySelector('#roleSave').disabled=true;m.querySelector('#roleClose').onclick=()=>m.remove();return;}
   const editor=window.AHRolePermissionEditor.mount(m.querySelector('#rolePermissions'),MODS.filter(([id])=>id!=='website_settings'||r.code==='operations'),D.perms,r);
   const actionRoot=m.querySelector('#roleActionRestrictions'),tabRoot=m.querySelector('#roleDashboardTabs'),saveButton=m.querySelector('#roleSave');let actions=null,tabs=null;
   saveButton.disabled=true;actionRoot.textContent='Loading task restrictions and dashboard tabs…';
   Promise.all([sb.from('role_action_restrictions').select('action').eq('role',r.code),sb.from('role_dashboard_hidden_tabs').select('tab').eq('role',r.code)]).then(([result,tabResult])=>{
    if(!m.isConnected)return;
    if(result.error||tabResult.error||!window.AHRolePermissionEditor.mountTabs){actionRoot.textContent='Task restrictions or dashboard tabs could not be loaded. Check the database setup and refresh before editing this role.';return;}
    actions=window.AHRolePermissionEditor.mountActions(actionRoot,(result.data||[]).map(row=>row.action));tabs=window.AHRolePermissionEditor.mountTabs(tabRoot,(tabResult.data||[]).map(row=>row.tab));
    const hiddenTabs=new Set(tabs.value());
    const conflicts=MODS.filter(([id])=>{
     const level=(D.perms.find(p=>p.role===r.code&&p.module===id)||{}).level||'none';
     const related=window.AHRolePermissionEditor.tabsForModule(id,level,r.code);
     return related.length&&((!window.AHRolePermissionEditor.seesAll(r)&&!(r.dashboard_modules||[]).includes(id))||related.some(tab=>hiddenTabs.has(tab)));
    });
    if(conflicts.length){
     const notice=document.createElement('div');notice.className='notice w';notice.innerHTML='<p>Some granted areas or their tabs are hidden from this role. Reveal an area only if you intend staff to see it, then save the role.</p><div data-visibility-conflicts></div>';tabRoot.prepend(notice);
     const list=notice.querySelector('[data-visibility-conflicts]');
     conflicts.forEach(([id,label])=>{const button=document.createElement('button');button.type='button';button.className='btn s g';button.textContent='Enable '+label+' on dashboard';button.dataset.revealArea=id;button.onclick=()=>{const level=(D.perms.find(p=>p.role===r.code&&p.module===id)||{}).level;editor.show(id);window.AHRolePermissionEditor.tabsForModule(id,level,r.code).forEach(tab=>tabs.reveal(tab));button.remove();if(!list.children.length)notice.remove();toast(label+' selected. Save the role to apply.');};list.append(button);});
    }
    saveButton.disabled=false;
   }).catch(()=>{if(m.isConnected)actionRoot.textContent='Task restrictions could not be loaded. Please refresh and try again.';});
   m.querySelector('#roleClose').onclick=()=>m.remove();
   m.querySelector('#roleSave').onclick=async e=>{
    const {permissions,modules,shown}=editor.value();if(modules.some(x=>permissions[x]==='none'))return toast('Give each visible dashboard area at least view access.',1);
    e.currentTarget.disabled=true;
    if(!actions||!tabs){e.currentTarget.disabled=false;return toast('Task restrictions or dashboard tabs are still loading.',1)}
    // Reveal newly eligible tabs for newly shown areas or upgraded access,
    // while respecting an explicit tab choice made in this editing session.
    shown.forEach(id=>{const previous=(D.perms.find(p=>p.role===r.code&&p.module===id)||{}).level||'none';const oldTabs=(window.AHRolePermissionEditor.seesAll(r)||(r.dashboard_modules||[]).includes(id))?window.AHRolePermissionEditor.tabsForModule(id,previous,r.code):[];window.AHRolePermissionEditor.tabsForModule(id,permissions[id],r.code).filter(tab=>!oldTabs.includes(tab)).forEach(tab=>tabs.revealIfUntouched(tab));});
    const profile=window.AHRoleDuties.values(m);const out=await sb.rpc('admin_save_role_with_profile',{p_code:m.querySelector('#roleCode').value.trim(),p_name:m.querySelector('#roleName').value.trim(),p_description:m.querySelector('#roleDescription').value.trim(),p_dashboard_modules:modules,p_permissions:permissions,p_denied_actions:actions.value(),p_hidden_tabs:tabs.value(),p_duties:profile.duties,p_highlight:profile.highlight});
    if(out.error){e.currentTarget.disabled=false;return toast(out.error.message,1)}
    m.remove();toast('Role saved.');await ctx.load();ctx.render(true);
   };
  }
  function editAdministratorProfile(){
   const role=D.roles.find(item=>item.code==='administrator');if(!role||!window.AHRoleDuties)return toast('Role guidance is temporarily unavailable.',1);
   const m=modal(`<h3>Administrator duties</h3><p class="sub">Edit role guidance without changing protected administrator access.</p>${window.AHRoleDuties.fields(role,esc)}<div class="row"><button class="btn" id="profileSave">Save duties</button><button class="btn g" id="profileClose">Cancel</button></div>`);
   m.querySelector('#profileClose').onclick=()=>m.remove();m.querySelector('#profileSave').onclick=async event=>{const button=event.currentTarget,profile=window.AHRoleDuties.values(m);button.disabled=true;const result=await sb.rpc('admin_set_role_profile',{p_code:'administrator',p_duties:profile.duties,p_highlight:profile.highlight});if(result.error){button.disabled=false;return toast(result.error.message,1)}m.remove();toast('Administrator duties saved.');await ctx.load();ctx.render(true)};
  }
  function wire(M){
   M.querySelector('#roleCreate')?.addEventListener('click',()=>roleDialog(null));M.querySelector('#editAdminProfile')?.addEventListener('click',()=>editAdministratorProfile());M.querySelectorAll('[data-edit-role]').forEach(b=>b.onclick=()=>roleDialog(D.roles.find(r=>r.code===b.dataset.editRole)));M.querySelectorAll('[data-delete-role]').forEach(b=>b.onclick=async()=>{if(!confirm('Delete this custom role? Staff must be reassigned first.'))return;b.disabled=true;const r=await sb.rpc('admin_delete_role',{p_code:b.dataset.deleteRole});if(r.error){b.disabled=false;return toast(r.error.message,1)}toast('Role deleted.');await ctx.load();ctx.render(true)});
  }
  return{view,wire};
 }
 window.AHAdminRoles={make};
})();
