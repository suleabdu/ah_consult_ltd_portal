/* Admin dashboard: Application archives page (V20.2 split, eleventh area). Lists applications hidden from
   the active queue, newest first, and restores one through admin_restore_application. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,D,esc,name,day,tbl,trow,toast}=ctx;
  const view=()=>{const a=D.apps.filter(x=>x.admin_archived_at).sort((x,y)=>String(y.admin_archived_at).localeCompare(String(x.admin_archived_at)));const H=['Applicant','Reference','Date archived','Reason','Action'];return `<h1>Application archives</h1><p class="sub">Archived records are hidden from the active admissions queue, but payment, admissions, student and audit history remain intact. You can restore them at any time.</p><div class="panel">${tbl(H,a.map(x=>trow(H,[`<b>${esc(name(x))}</b>`,esc(x.student_id||x.pay_reference||String(x.id).slice(0,8)),day(x.admin_archived_at),`<span data-why="${esc(x.id)}">—</span>`,`<button type="button" class="btn s g" data-restore="${esc(x.id)}">Restore</button>`])))}</div>`};
  function wire(M){
   // The reasons are office notes, kept apart from the application so that students never receive them.
   Promise.resolve(sb.from('application_archive_notes').select('application_id,reason')).then(r=>(r.data||[]).forEach(n=>{const e=M.querySelector(`[data-why="${n.application_id}"]`);if(e&&n.reason)e.textContent=n.reason})).catch(()=>{});
   M.querySelectorAll('[data-restore]').forEach(b=>b.onclick=async()=>{if(!confirm('Restore this record to the active admissions queue?'))return;b.disabled=true;const r=await sb.rpc('admin_restore_application',{p_application:b.dataset.restore});if(r.error){b.disabled=false;return toast(r.error.message,1)}toast('Application restored.');await ctx.load();ctx.render()})
  }
  return{view,wire};
 }
 window.AHAdminArchives={make};
})();
