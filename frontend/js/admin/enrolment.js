/* Admin dashboard: Course enrolment page (V20.2 split, twenty-first area). Extra courses added by admitted
   students. Two separate steps by design: Finance confirms the payment, then an administrator, registrar or
   academic officer activates the course. The database functions enforce both steps. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,D,me,isAdmin,can,esc,naira,tbl,trow,toast,askNote}=ctx;
  const additionPerson=x=>x.applications?.profiles?.full_name||x.applications?.form_data?.firstName||'Student';
  const additionIdentifier=x=>x.applications?.student_id||x.applications?.pay_reference||'';
  const additionRow=(H,x,status,action)=>trow(H,[`<b>${esc(additionPerson(x))}</b><br><small>${esc(additionIdentifier(x))}</small>`,esc(x.courses?.name||x.course_code)+(x.repeat?'<br><small>Repeat of a course not passed</small>':''),naira(x.fee_ngn),`<span class="pill ${status[0]}">${status[1]}</span>`,action]);
  const view=()=>{
   const H=['Student','Course','Fee','Status','Action'];
   const claimed=D.adds.filter(x=>x.status==='payment_claimed').map(x=>additionRow(H,x,['wait','Payment claimed'],can('pay')?`<button class="btn s" data-add-fin="confirmed" data-id="${x.id}">Confirm payment</button> <button class="btn s g" data-add-fin="query" data-id="${x.id}">Query</button> <button class="btn s r" data-add-fin="rejected" data-id="${x.id}">Decline</button>`:'<small>Finance review required</small>'));
   const academic=isAdmin||['registrar','academic'].includes(me.role);
   const awaiting=D.adds.filter(x=>x.status==='approval_pending').map(x=>additionRow(H,x,['wait','Academic approval'],academic?`<button class="btn s" data-add-approval="approved" data-id="${x.id}">Activate course</button> <button class="btn s r" data-add-approval="rejected" data-id="${x.id}">Decline</button>`:'<small>Academic authorisation required</small>'));
   const waiting=D.adds.filter(x=>x.status==='pending_payment').map(x=>additionRow(H,x,['none','Awaiting student payment'],'<small>No action yet</small>'));
   return`<h1>Course enrolment</h1><p class="sub">Finance confirms payment first. A separate authorised academic or registrar review then activates the course, updates the admission record and preserves the receipt trail.</p><h3>Finance review (${claimed.length})</h3>${tbl(H,claimed)}<h3 style="margin-top:20px">Academic approval (${awaiting.length})</h3>${tbl(H,awaiting)}<h3 style="margin-top:20px">Awaiting payment (${waiting.length})</h3>${tbl(H,waiting)}`};
  function wire(M){
    M.querySelectorAll('[data-add-fin]').forEach(b=>b.onclick=async()=>{const d=b.dataset.addFin;let note=null;
     if(d!=='confirmed'){note=await askNote(d==='query'?'Send a payment query':'Decline this payment claim',d==='query'?'Explain what the student should check or fix.':'Give the reason for declining this payment claim.','Continue');if(note===null)return;if(!note)return toast('Please write a message.',1)}
     b.disabled=true;const r=await sb.rpc('admin_confirm_addition_payment',{p_id:b.dataset.id,p_decision:d,p_note:note});if(r.error){b.disabled=false;return toast(r.error.message,1)}toast(d==='confirmed'?'Payment confirmed and sent for academic approval.':d==='query'?'Payment query sent.':'Payment claim declined.');await ctx.load();ctx.render(true)});
    M.querySelectorAll('[data-add-approval]').forEach(b=>b.onclick=async()=>{const d=b.dataset.addApproval;let note=null;
     if(d==='rejected'){note=await askNote('Decline course activation','Give the academic or registrar reason for declining this course.','Decline course');if(note===null)return;if(!note)return toast('Please write the reason.',1)}
     b.disabled=true;const r=await sb.rpc('admin_review_addition',{p_id:b.dataset.id,p_decision:d,p_note:note});if(r.error){b.disabled=false;return toast(r.error.message,1)}toast(d==='approved'?'Course activated. The revised admission record is now available to the student.':'Course activation declined.');await ctx.load();ctx.render(true)});
  }
  return{view,wire};
 }
 window.AHAdminEnrolment={make};
})();
