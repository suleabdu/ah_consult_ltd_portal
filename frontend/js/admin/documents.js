/* Admin dashboard: Student documents page. Moved out of pages/admin-dashboard.js in V20.2.6.
   The dashboard passes everything the page needs in ctx. Lists admitted students, opens the shared
   Student 360 panel, checks academic document eligibility (ahct_academic_document_eligibility) and
   records the academic officer / registrar issuance decision (ahct_review_document_issuance). The
   database enforces who may decide and that two different people must approve. Certificates are the coordinator's alone:
   approving one gives it to the student, and among staff only the coordinator can download it (V20.40). */
(function () {
 'use strict';
 function make(ctx){
 const {sb,C,D,me,esc,name,tbl,trow,toast,student360Detail,openStudent360}=ctx;
 const coordinator=me.role==='academic',date=x=>x?new Date(x).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'';
 function view(){const rows=D.apps.filter(a=>a.admission_decision==='approved'&&!a.admin_archived_at).slice(0,250);
   const H=['Student','Student ID','Programme / intake','Current admission','Documents'];
   return `<h1>Student documents</h1><p class="sub">Admitted students appear below automatically. Select a student to inspect issued documents and eligibility; use the search to find other applicants.</p>
   <div class="panel"><div class="tools"><input id="documentSearch" aria-label="Search student records" placeholder="Search by name, student ID or email" autocomplete="off"><button class="btn" id="documentFind">Find student</button></div>
   <p class="sub">${rows.length} admitted student(s) listed${D.apps.length>=1000?' (first 1000 applications fetched; refine the search for older records)':''}.</p>
   ${tbl(H,rows.map(a=>trow(H,[`<b>${esc(name(a))}</b><br><small>${esc(a.profiles?.email||'')}</small>`,esc(a.student_id||'Pending'),esc(a.intakes?.label||''),'<span class="pill ok">Admitted</span>',`<button type="button" class="btn s g" data-doc-student="${a.id}">Open documents</button>`])))}</div>
   <div class="panel" id="certRegister"><h3>Certificates</h3><p class="sub">${coordinator?'Approve a certificate and the student can download it at once from Documents. Among staff, only you can download the file.':'The Academic Coordinator approves certificates. The student can then download it; among staff, only the coordinator can.'}</p><div id="certRows"><p class="sub" role="status">Loading…</p></div></div>
   <div class="panel"><h3>Academic issuance authorization</h3><p class="sub">An academic officer reviews published results first. A different person, the registrar, must approve before a statement or transcript may be issued. Both signatures are printed on it. Administrators cannot approve academic awards by default.</p>
   <div class="grid"><label>Student / application<select id="docApprovalApplication" class="in"><option value="">Select student</option>${rows.map(a=>`<option value="${a.id}">${esc(name(a))} · ${esc(a.student_id||String(a.id).slice(0,8))}</option>`).join('')}</select></label><label>Document<select class="in" id="docApprovalType"><option value="result_statement">Statement of results (published results only)</option><option value="academic_transcript">Final academic transcript (all courses)</option></select></label></div>
   <label>Evidence and decision note<textarea id="docApprovalNote" class="in" maxlength="600" rows="2" placeholder="Record source records reviewed (minimum 10 characters)"></textarea></label>
   <div class="row"><button type="button" id="docCheckEligibility" class="btn g">Check eligibility</button><button type="button" id="docApproveIssuance" class="btn" ${['academic','registrar'].includes(me.role)?'':'disabled'}>${me.role==='academic'?'Record academic review':me.role==='registrar'?'Approve as registrar':'Requires academic / registrar account'}</button></div><p class="sub" id="docEligibilityFeedback" role="status"></p></div>
   <div class="panel"><h3>Official document safeguards</h3><p class="sub">Print or download only issued PDF copies. Academic records require authorization, a verified grade scope and student portal enrolment. Every generated official copy is archived with an integrity fingerprint.</p></div>`}
 // The certificates: who is ready, who has one, and who is still waiting for a course.
 async function certificates(box){
   const r=await sb.rpc('certificate_register');if(!box.isConnected)return;
   if(r.error){box.innerHTML=`<div class="warnbox">${esc(r.error.message)}</div>`;return}
   const all=r.data||[],ready=all.filter(x=>x.state==='ready'),H=['Student','Student ID','Intake','Certificate',...(coordinator?['Action']:[])];
   const state=x=>x.state==='approved'?`<span class="pill ok">Approved</span><br><small>${esc(date(x.approved_at))}${x.approved_by?' · '+esc(x.approved_by):''}</small>`:x.state==='ready'?'<span class="pill wait">Ready for approval</span>':`<span class="pill">Not yet</span><br><small>${esc(x.reason||'')}</small>`;
   const act=x=>x.state==='approved'?`<button type="button" class="btn s g" data-cert-get="${esc(x.document_id)}" aria-label="Download PDF: certificate of ${esc(x.name)}">Download PDF</button>`:x.state==='ready'?`<button type="button" class="btn s" data-cert-ok="${esc(x.application_id)}" aria-label="Approve the certificate of ${esc(x.name)}">Approve</button>`:'';
   box.innerHTML=all.length?`${coordinator&&ready.length>1?`<div class="row"><button type="button" class="btn" id="certAll">Approve all ${Math.min(50,ready.length)} that are ready</button></div>`:''}${tbl(H,all.map(x=>trow(H,[`<b>${esc(x.name)}</b>`,esc(x.student_id||'–'),esc(x.intake||''),state(x),...(coordinator?[act(x)]:[])])),'short-cards sc-certs')}`:'<p class="sub">No student has published results yet.</p>';
   const approve=async(b,ids,who)=>{if(!confirm(`Approve ${who}? It is signed in your name and the student can download it at once.`))return;b.disabled=true;
     const z=await sb.rpc('admin_issue_certificates',{p_applications:ids});if(z.error){b.disabled=false;return toast(z.error.message,1)}
     const n=(z.data?.issued||[]).length,no=z.data?.skipped||[];toast(n+' certificate'+(n===1?'':'s')+' approved.'+(no.length?' '+no.length+' not approved: '+no[0].reason:''),!n);await certificates(box)};
   box.querySelectorAll('[data-cert-ok]').forEach(b=>b.onclick=()=>approve(b,[b.dataset.certOk],'the certificate of '+all.find(x=>x.application_id===b.dataset.certOk).name));
   const every=box.querySelector('#certAll');if(every)every.onclick=()=>approve(every,ready.slice(0,50).map(x=>x.application_id),Math.min(50,ready.length)+' certificates');
   box.querySelectorAll('[data-cert-get]').forEach(b=>b.onclick=async()=>{try{await window.AHOfficialDocuments.action(sb,C,{id:b.dataset.certGet,document_key:'certificate',document_type:'certificate',metadata:{}},'download',b)}catch(e){toast(e.message||'The certificate could not be downloaded.',1)}});
 }
 function wire(M){
    certificates(M.querySelector('#certRows'));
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
