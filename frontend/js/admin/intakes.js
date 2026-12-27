/* Admin dashboard: Start dates (intakes) page. Moved out of pages/admin-dashboard.js in V20.2.3.
   The dashboard passes everything the page needs in ctx. Staff with intake write access create an intake,
   edit its name and dates, close it now, reopen it, or archive it. An administrator may delete an intake
   that was never used. The database enforces every one of these rules (migration 111). */
(function () {
 'use strict';
 function make(ctx){
 const {sb,D,L,esc,day,live,intakeState,dateIso,toast,can,modal,isAdmin}=ctx,load=ctx.load,render=ctx.render;
 const word=()=>L.intake.toLowerCase(),all=()=>D.allIntakes||D.intakes;
 const count=id=>{const n=live().filter(a=>a.intake_id===id).length,w=L.people.toLowerCase();return n+' '+(n===1?w.replace(/s$/,''):w)};
 const nice=x=>x?new Date(x).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'Not set';
 let USED={}; // what each intake is used by, from the database: decides between Delete and Archive
 const btn=(k,text,i,cls='g')=>`<button type="button" class="btn s ${cls}" data-ia="${k}" aria-label="${text}: ${esc(i.label)}">${text}</button>`;
 const card=(i,w)=>{const s=i.archived_at?['none','Archived']:intakeState(i);return`<div class="panel in-card" data-i="${i.id}"><div class="in-head"><b>${esc(i.label)}</b><span class="pill ${s[0]}">${s[1]}</span><small>${count(i.id)}</small></div>
  <p class="in-dates"><span>Opens <b>${nice(i.opens_at)}</b></span><span>Closes <b>${nice(i.closes_at)}</b></span></p>
  ${w?`<div class="row">${i.archived_at?btn('restore','Restore',i):btn('edit','Edit',i,'')+(s[1]==='Closed'?btn('open','Reopen',i):btn('close','Close now',i))+btn('archive','Archive',i)}${isAdmin?`<button type="button" class="btn s r" data-ia="delete" aria-label="Delete: ${esc(i.label)}" hidden>Delete</button>`:''}</div>`:''}</div>`};
 function view(){const w=can('intake'),rows=all().filter(i=>!i.archived_at),old=all().filter(i=>i.archived_at);
  return`<h1>Start dates (intakes)</h1><p class="sub">A ${word()} accepts new applications only between its opening and closing dates.${w?' Archive one you no longer need: its records are kept.':' You have read-only access.'}</p>${w?`<div class="panel"><h3>Create ${word()}</h3><div class="grid"><label>Name<input class="in" id="nl" maxlength="80" placeholder="e.g. January 2027 Intake"></label><label>Opens<input class="in" type="date" id="no"></label><label>Closes<input class="in" type="date" id="nc"></label></div><div class="row"><button class="btn" id="addI">Create ${word()}</button></div></div>`:''}${rows.map(i=>card(i,w)).join('')||'<p class="sub">No intakes yet.</p>'}${old.length?`<details class="in-old"><summary>Archived (${old.length})</summary>${old.map(i=>card(i,w)).join('')}</details>`:''}`}
 const done=async t=>{toast(t);await load();render()};
 const call=async(name,args)=>{const r=await sb.rpc(name,args);if(r.error)throw r.error;return r.data};
 const fail=(m,b,t)=>{b.disabled=false;const e=m.querySelector('.in-err');e.textContent=t;e.hidden=false};
 function editor(i,reopen){
  const m=modal(`<h3>${reopen?'Reopen':'Edit'} ${esc(i.label)}</h3><div class="grid"><label>Name<input class="in" id="ieName" maxlength="80" value="${esc(i.label)}"></label><label>Opens<input class="in" type="date" id="ieOpen" value="${day(i.opens_at)}"></label><label>Closes<input class="in" type="date" id="ieClose" value="${reopen&&new Date(i.closes_at)<new Date()?'':day(i.closes_at)}"></label></div>
   <p class="sub">${reopen?'Choose a new closing date. Applications open again at once if the opening date has passed.':'Applications and student IDs already in this intake do not change.'}</p><p class="err in-err" role="alert" hidden></p><div class="row"><button type="button" class="btn" id="ieGo">${reopen?'Reopen':'Save changes'}</button><button type="button" class="btn g" id="ieNo">Cancel</button></div>`);
  const q=s=>m.querySelector(s),go=q('#ieGo');q('#ieNo').onclick=()=>m.remove();(reopen?q('#ieClose'):q('#ieName')).focus();
  go.onclick=async()=>{const l=q('#ieName').value.trim(),o=q('#ieOpen').value,c=q('#ieClose').value;go.disabled=true;
   if(!l||!o||!c)return fail(m,go,'Enter a name, opening date and closing date.');if(c<o)return fail(m,go,'The closing date must be after the opening date.');
   if(reopen&&new Date(dateIso(c,1))<new Date())return fail(m,go,'Choose a closing date in the future.');
   // Dates the person did not touch are sent back exactly as they were, so nothing shifts by a few hours.
   const opens=o===day(i.opens_at)?i.opens_at:dateIso(o),closes=c===day(i.closes_at)?i.closes_at:dateIso(c,1);
   try{await call('admin_update_intake',{p_id:i.id,p_label:l,p_opens:opens,p_closes:closes});
    if(reopen){const r=await sb.from('intakes').update({is_active:true}).eq('id',i.id);if(r.error)throw r.error}
    m.remove();await done(reopen?'Reopened.':'Saved.')}catch(e){fail(m,go,e.message||'Could not save. Please try again.')}};
 }
 function remover(i){
  const m=modal(`<h3>Delete ${esc(i.label)}?</h3><p>Nothing uses this intake, so it can be removed completely. <b>This cannot be undone.</b></p><label>Reason (saved in the activity log)<textarea class="in" id="idWhy" rows="2" maxlength="500" placeholder="e.g. Created by mistake"></textarea></label><label>To confirm, type <b>${esc(i.label)}</b><input class="in" id="idName" autocomplete="off" spellcheck="false"></label>
   <p class="err in-err" role="alert" hidden></p><div class="row"><button type="button" class="btn r" id="idGo">Delete intake</button><button type="button" class="btn g" id="idNo">Cancel</button></div>`);
  const q=s=>m.querySelector(s),go=q('#idGo');q('#idNo').onclick=()=>m.remove();q('#idWhy').focus();
  go.onclick=async()=>{go.disabled=true;try{await call('admin_delete_intake',{p_id:i.id,p_confirm:q('#idName').value,p_reason:q('#idWhy').value});m.remove();await done('Deleted.')}catch(e){fail(m,go,e.message||'Could not delete. Please try again.')}};
 }
 function wire(M){
  if(!can('intake'))return;
  const offer=()=>M.querySelectorAll('[data-ia="delete"]').forEach(b=>{const u=USED[b.closest('[data-i]').dataset.i];b.hidden=!u||Object.keys(u).length>0});
  if(isAdmin){offer();Promise.resolve(sb.rpc('admin_intake_use')).then(r=>{if(r.error||!Array.isArray(r.data))return;USED={};r.data.forEach(x=>{USED[x.id]=x.used});offer()}).catch(()=>{})}
  M.querySelector('#addI').onclick=async()=>{const l=M.querySelector('#nl').value.trim(),o=M.querySelector('#no').value,c=M.querySelector('#nc').value;if(!l||!o||!c)return toast('Enter a name, opening date and closing date.',1);if(c<o)return toast('The closing date must be after the opening date.',1);
    if(all().some(i=>i.label.trim().toLowerCase()===l.toLowerCase()))return toast('An intake with this name already exists.',1);
    const d=new Date(o),r=await sb.from('intakes').insert({label:l,year:d.getFullYear(),month:d.getMonth()+1,opens_at:dateIso(o),closes_at:dateIso(c,1),is_active:true});if(r.error)return toast(r.error.message,1);await done('Created.')};
  M.querySelectorAll('[data-ia]').forEach(b=>b.onclick=async()=>{const i=all().find(x=>x.id===b.closest('[data-i]').dataset.i),k=b.dataset.ia;if(!i)return;
    if(k==='edit'||k==='open')return editor(i,k==='open');if(k==='delete')return remover(i);
    if(k==='close'&&!confirm('Close this intake now? New applications will be blocked immediately.'))return;
    if(k==='archive'&&!confirm('Archive '+i.label+'? It closes and leaves the lists. Its applications, students and results stay, and you can restore it.'))return;
    b.disabled=true;try{
     if(k==='close'){const r=await sb.from('intakes').update({is_active:false,closes_at:new Date().toISOString()}).eq('id',i.id);if(r.error)throw r.error}else await call('admin_archive_intake',{p_id:i.id,p_archive:k==='archive'});
     await done(k==='close'?'Closed.':k==='archive'?'Archived.':'Restored. It stays closed until you reopen it.')}catch(e){b.disabled=false;toast(e.message||'Could not save. Please try again.',1)}});
 }
 return {view,wire};
 }
 window.AHAdminIntakes={make};
})();
