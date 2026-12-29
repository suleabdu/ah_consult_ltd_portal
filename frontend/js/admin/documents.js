/* Admin dashboard: Student documents page. Moved out of pages/admin-dashboard.js in V20.2.6.
   The dashboard passes everything the page needs in ctx. Lists admitted students, opens the shared
   Student 360 panel, checks academic document eligibility (ahct_academic_document_eligibility) and
   records the academic officer / registrar issuance decision (ahct_review_document_issuance). The
   database enforces who may decide and that two different people must approve. */
(function () {
 'use strict';
 function make(ctx){
 const {sb,D,me,esc,name,tbl,trow,toast,student360Detail,openStudent360}=ctx;
 function view(){const rows=D.apps.filter(a=>a.admission_decision==='approved'&&!a.admin_archived_at).slice(0,250);
   const H=['Student','Student ID','Programme / intake','Current admission','Documents'];
   return `<h1>Student documents</h1><p class="sub">Admitted students appear below automatically. Select a student to inspect issued documents and eligibility; use the search to find other applicants.</p>
   <div class="panel"><div class="tools"><input id="documentSearch" aria-label="Search student records" placeholder="Search by name, student ID or email" autocomplete="off"><button class="btn" id="documentFind">Find student</button></div>
   <p class="sub">${rows.length} admitted student(s) listed${D.apps.length>=1000?' (first 1000 applications fetched; refine the search for older records)':''}.</p>
   ${tbl(H,rows.map(a=>trow(H,[`<b>${esc(name(a))}</b><br><small>${esc(a.profiles?.email||'')}</small>`,esc(a.student_id||'Pending'),esc(a.intakes?.label||''),'<span class="pill ok">Admitted</span>',`<button type="button" class="btn s g" data-doc-student="${a.id}">Open documents</button>`])))}</div>
   <div class="panel"><h3>Academic issuance authorization</h3><p class="sub">An academic officer reviews published results first. A different person, the registrar, must approve before a statement, transcript or certificate may be issued. Both signatures are printed on it; a certificate carries the coordinator’s. Administrators cannot approve academic awards by default.</p>
   <div class="grid"><label>Student / application<select id="docApprovalApplication" class="in"><option value="">Select student</option>${rows.map(a=>`<option value="${a.id}">${esc(name(a))} · ${esc(a.student_id||String(a.id).slice(0,8))}</option>`).join('')}</select></label><label>Document<select class="in" id="docApprovalType"><option value="result_statement">Statement of results (published results only)</option><option value="academic_transcript">Final academic transcript (all courses)</option><option value="certificate">Certificate of completion (every course passed)</option></select></label></div>
   <label>Evidence and decision note<textarea id="docApprovalNote" class="in" maxlength="600" rows="2" placeholder="Record source records reviewed (minimum 10 characters)"></textarea></label>
   <div class="row"><button type="button" id="docCheckEligibility" class="btn g">Check eligibility</button><button type="button" id="docApproveIssuance" class="btn" ${['academic','registrar'].includes(me.role)?'':'disabled'}>${me.role==='academic'?'Record academic review':me.role==='registrar'?'Approve as registrar':'Requires academic / registrar account'}</button></div><p class="sub" id="docEligibilityFeedback" role="status"></p></div>
   <div class="panel"><h3>Official document safeguards</h3><p class="sub">Print or download only issued PDF copies. Academic records require authorization, a verified grade scope and student portal enrolment. Every generated official copy is archived with an integrity fingerprint.</p></div>`}
 function wire(M){
    const a=M.querySelector('#docApprovalApplication'),k=M.querySelector('#docApprovalType'),note=M.querySelector('#docApprovalNote'),feedback=M.querySelector('#docEligibilityFeedback');
    const getEligibility=async()=>{
      if(!a.value)throw Error('Select a student first.');
      const res=await sb.rpc('ahct_academic_document_eligibility',{p_application:a.value,p_key:k.value});
      if(res.error)throw res.error;const v=res.data||{};
      feedback.textContent=v.eligible?'Eligible based on published grades. Academic review and independent registrar approval are still required.':(v.reason||'Not eligible');
      return v;
    };
    M.querySelector('#docCheckEligibility').onclick=async()=>{try{await getEligibility()}catch(err){feedback.textContent=err.message||'Eligibility check unavailable'}};
    M.querySelector('#docApproveIssuance').onclick=async(e)=>{const b=e.currentTarget;b.disabled=true;try{
       const eligibility=await getEligibility();if(!eligibility.eligible)throw Error(eligibility.reason||'Record is not eligible');
       if(note.value.trim().length<10)throw Error('Enter at least 10 characters describing the evidence reviewed');
       if(!confirm('Record your official academic/registrar decision in the audit trail?'))return;
       const rr=await sb.rpc('ahct_review_document_issuance',{p_application:a.value,p_key:k.value,p_note:note.value.trim()});
       if(rr.error)throw rr.error;feedback.textContent='Recorded: '+(rr.data?.stage||'review')+'. A distinct registrar must complete approval before issuance.';toast('Academic document decision recorded.');
     }catch(err){feedback.textContent=err.message||'Document authorization failed';toast(feedback.textContent,1)}finally{b.disabled=false}};
    M.querySelectorAll('[data-doc-student]').forEach(b=>b.onclick=()=>student360Detail(b.dataset.docStudent,null));const go=()=>openStudent360(M.querySelector('#documentSearch')?.value.trim()||'');M.querySelector('#documentFind')?.addEventListener('click',go);M.querySelector('#documentSearch')?.addEventListener('keydown',e=>{if(e.key==='Enter')go()})
 }
 return {view,wire};
 }
 window.AHAdminDocuments={make};
})();
