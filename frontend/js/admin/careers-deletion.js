/* Admin dashboard: Careers data deletion requests (V20.2 split, twelfth area). An administrator approves or
   retries a permanent deletion after confirming (recruitment-delete function), or rejects it with a reason. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,isAdmin,esc,toast,askNote,fmtDate}=ctx;
  const view=()=>`<h1>Careers data deletion requests</h1><p class="sub">Only a super administrator can approve permanent deletion. Review each request carefully; approved deletion removes the application and its uploaded documents.</p><div id="recruitmentDeletionQueue" class="panel" aria-live="polite"><p class="sub">Loading requests…</p></div>`;
  function wire(M){
   if(!isAdmin)return;
   const box=M.querySelector('#recruitmentDeletionQueue');
   const draw=async()=>{box.innerHTML='<p class="sub">Loading requests…</p>';try{
    const result=await sb.from('recruitment_deletion_requests').select('id,application_id,application_ref,requested_by_name,reason,status,requested_at').in('status',['pending','approved']).order('requested_at',{ascending:true});if(result.error)throw result.error;
    const requests=result.data||[],ids=[...new Set(requests.map(r=>r.application_id).filter(Boolean))];
    let apps=[];if(ids.length){const r=await sb.from('recruitment_applications').select('id,full_name,vacancy_id').in('id',ids);if(r.error)throw r.error;apps=r.data||[];}
    const vacancyIds=[...new Set(apps.map(a=>a.vacancy_id).filter(Boolean))];let vacancies=[];if(vacancyIds.length){const r=await sb.from('recruitment_vacancies').select('id,title').in('id',vacancyIds);if(r.error)throw r.error;vacancies=r.data||[];}
    if(!box.isConnected)return;
    box.innerHTML=requests.map(r=>{const app=apps.find(a=>a.id===r.application_id),vacancy=vacancies.find(v=>v.id===app?.vacancy_id),pending=r.status==='pending';return `<div class="item"><b>${esc(app?.full_name||'Application unavailable')}</b> · ${esc(vacancy?.title||'Career application')}<p>Requested by ${esc(r.requested_by_name||'Staff')} · ${esc(fmtDate(r.requested_at))}</p><p><strong>Reason:</strong> ${esc(r.reason)}</p><p class="notice ${pending?'w':'i'}">${pending?'Awaiting super administrator decision.':'Approved; deletion or document cleanup needs to be retried.'}</p><div class="row"><button type="button" class="btn s r" data-confirm-recruitment-deletion="${esc(r.id)}">${pending?'Approve permanent deletion':'Retry permanent deletion'}</button>${pending?`<button type="button" class="btn s g" data-reject-recruitment-deletion="${esc(r.id)}">Reject request</button>`:''}</div></div>`}).join('')||'<p class="sub">No career application deletion requests are awaiting action.</p>';
    box.querySelectorAll('[data-confirm-recruitment-deletion]').forEach(b=>b.onclick=async()=>{if(!confirm('Permanently delete this career application and its uploaded documents? This cannot be undone.'))return;b.disabled=true;try{const result=await sb.functions.invoke('recruitment-delete',{body:{request_id:b.dataset.confirmRecruitmentDeletion}});if(result.error){let detail;try{detail=await result.error.context?.json()}catch(_){}throw new Error(detail?.error||'Deletion could not be confirmed. Check the request before retrying.')}if(result.data?.status!=='completed')throw new Error(result.data?.error||'Deletion has not completed. Check the request before retrying.');toast('Application and documents permanently deleted.')}catch(e){toast(e.message||'Deletion could not be confirmed.',1)}finally{await draw()}});
    box.querySelectorAll('[data-reject-recruitment-deletion]').forEach(b=>b.onclick=async()=>{const reason=await askNote('Reject deletion request','Explain why the application should be retained (10–500 characters).','Reject request');if(reason===null)return;if(reason.length<10||reason.length>500)return toast('Enter a reason between 10 and 500 characters.',1);b.disabled=true;try{const r=await sb.rpc('recruitment_reject_deletion',{p_request:b.dataset.rejectRecruitmentDeletion,p_reason:reason});if(r.error)throw r.error;toast('Request rejected; application retained.')}catch(e){toast(e.message||'Could not reject the request.',1)}finally{await draw()}});
   }catch(e){if(box.isConnected)box.innerHTML=`<div class="warnbox">${esc(e.message||'Requests could not be loaded. Please try again.')}</div>`;}};draw();
  }
  return{view,wire};
 }
 window.AHAdminCareersDeletion={make};
})();
