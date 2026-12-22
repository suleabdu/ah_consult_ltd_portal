/* Admin dashboard: Restricted deletion page (V20.2 split, fifteenth area). Finds non-admitted applications
   for permanent deletion (through the dashboard's shared, typed-confirmation dialog), runs the guarded
   housekeeping functions and shows the deletion log. The database refuses anything protected. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,D,esc,name,pill,tbl,trow,toast,delDialog}=ctx;
  let DQ='',timer=0; // the search text is kept while the dashboard is open
  const view=()=>{const q=DQ.toLowerCase(),res=D.apps.filter(a=>a.admission_decision!=='approved'&&!a.admin_archived_at).filter(a=>!q||(name(a)+' '+(a.student_id||'')+' '+(a.profiles?.email||'')+' '+a.pay_reference).toLowerCase().includes(q)).slice(0,15);
  const H=['Name','Reference / ID','Status','Action'],rows=res.map(a=>trow(H,[`<b>${esc(name(a))}</b><br><small>${esc(a.profiles?.email||'')}</small>`,`<span class="code">${esc(a.student_id||a.pay_reference)}</span>`,pill(a),`<button class="btn s r" data-del-app="${a.id}">Permanently delete&hellip;</button>`]));
  const log=D.audit.filter(x=>/deleted/.test(x.action)).slice(0,15).map(x=>`<li><b>${esc(x.actor_name||'')}</b> deleted ${x.action.includes('staff')?'staff member':'application'} <i>${esc(x.target||'')}</i><br><small>${esc(x.note||'')} &middot; ${new Date(x.created_at).toLocaleString()}</small></li>`).join('');
  return`<h1>Restricted deletion</h1><div class="dng"><h3>Restricted deletion</h3><ul><li>Deletion is available only when admission is not approved. Verified payments remain recorded in the finance ledger, and applications with issued institutional documents are protected.</li><li>Use <b>Reject</b> for applications or <b>Suspend</b> for staff where you need to preserve an auditable history. They hide the record without destroying it.</li><li>Every deletion needs a written reason and is saved in the audit log.</li><li>Every deletion runs in a transaction, retains payments, and is audited by the database.</li></ul></div>
  <div class="panel"><h3>Non-admitted applications — permanently delete</h3><div class="tools"><input id="dq" aria-label="Search non-admitted applications" placeholder="Search by name, email, Student ID or reference" value="${esc(DQ)}"></div>${tbl(H,rows)}</div>
  <div class="panel"><h3>Delete a team member</h3><p class="sub" style="margin:0">Use the <b>Delete</b> button on the Users &amp; accounts page.</p></div><div class="panel"><h3>Safe records housekeeping</h3><p class="sub">These controls do not erase payment evidence, issued documents, legal audit history or previously assigned student IDs. Recycling a paid student ID risks two people having the same official reference.</p><label>Written maintenance reason (at least 12 characters)<textarea id="maintenanceReason" rows="2" maxlength="500" placeholder="Why is this maintenance necessary?"></textarea></label><label>Unused intake for counter reset<select class="in" id="maintenanceIntake"><option value="">Select intake</option>${D.intakes.map(i=>`<option value="${i.id}">${esc(i.label)}</option>`).join('')}</select></label><div class="row"><button type="button" class="btn g" data-maint="state">Clear orphan application state history</button><button type="button" class="btn g" data-maint="erasure">Prune non-financial erasure register</button><button type="button" class="btn r" data-maint="counter">Reset unused intake counter</button></div><p class="sub" id="maintenanceResult" role="status">History related to verified payments and issued numbers is retained by design.</p></div>
  <div class="panel"><h3>Deletion log</h3><ul class="act">${log||'<li><small>Nothing has been deleted.</small></li>'}</ul></div>`};
  function wire(M){
   M.querySelectorAll('[data-maint]').forEach(b=>b.onclick=async()=>{
  const kind=b.dataset.maint,reason=M.querySelector('#maintenanceReason').value.trim(),intake=M.querySelector('#maintenanceIntake').value;
  if(reason.length<12)return toast('Maintenance reason must be at least 12 characters.',1);
  if(kind==='counter'&&!intake)return toast('Choose an unused intake.',1);
  if(!confirm('Run guarded maintenance? This will refuse to remove protected records. An audit entry will be created.'))return;
  b.disabled=true;try{const rpc=kind==='state'?'admin_clean_orphan_application_state':kind==='erasure'?'admin_prune_nonfinancial_erasure_register':'admin_reset_unused_intake_counter';
    const args=kind==='counter'?{p_intake:intake,p_reason:reason}:{p_reason:reason};const r=await sb.rpc(rpc,args);if(r.error)throw r.error;
    M.querySelector('#maintenanceResult').textContent=kind==='counter'?'Unused intake counter reset to zero. Historical IDs were preserved.':String(r.data)+' non-protected historical record(s) cleared. Financial and audit records preserved.';
    toast('Maintenance completed with safeguards.');
  }catch(err){M.querySelector('#maintenanceResult').textContent=err.message||'Maintenance refused';toast(err.message,1)}finally{b.disabled=false}
 });
   M.querySelector('#dq').oninput=e=>{DQ=e.target.value;clearTimeout(timer);timer=setTimeout(()=>{if(!M.querySelector('#dq'))return;ctx.render(true);const i=M.querySelector('#dq');i.focus();i.setSelectionRange(99,99)},200)};M.querySelectorAll('[data-del-app]').forEach(b=>b.onclick=()=>delDialog('application',b.dataset.delApp))
  }
  return{view,wire};
 }
 window.AHAdminDeletion={make};
})();
