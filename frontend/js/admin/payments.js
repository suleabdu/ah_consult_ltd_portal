/* Admin dashboard: Payments page (V20.2 split, twentieth area). Approve or query claimed bank payments, and
   preview, download, print or reissue official receipts. admin_review_payment decides who may approve and
   records the payment; a reissue needs a written reason and never changes the archived PDF. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,C,D,me,isAdmin,can,verify,esc,name,pill,naira,tbl,trow,toast,askNote,api}=ctx;
  const seesReceipts=()=>isAdmin||me.role==='finance'; // the same rule as admin_verified_receipt_register
  const view=()=>{const H=['Name','Reference','Amount','Claimed','Action'];const q=verify().map(a=>trow(H,[`<b>${esc(name(a))}</b><br><small>${esc(a.profiles?.phone||'')}</small>`,esc(a.pay_reference),naira(a.total_ngn),new Date(a.payment_claimed_at).toLocaleString(),can('pay')?`<button class="btn s" data-pay="approved" data-id="${a.id}">Approve</button> <button class="btn s r" data-pay="query" data-id="${a.id}">Query</button>`:'<small>Finance review required</small>']));
   const H2=['Name','Reference','Amount','Confirmed','Status'];const ok=D.apps.filter(a=>a.paid_at).slice(0,25).map(a=>trow(H2,[esc(name(a)),esc(a.pay_reference),naira(a.total_ngn),new Date(a.paid_at).toLocaleString(),pill(a)]));
   const qd=D.apps.filter(a=>a.status==='pending_payment'&&a.payment_review==='rejected').map(a=>trow(['Name','Reference','Amount','Your query'],[esc(name(a)),esc(a.pay_reference),naira(a.total_ngn),esc(a.payment_note||'')]));
   return`<h1>Payments</h1><p class="sub">Approve a payment once you have seen it in the bank, or send the applicant a query. They are notified on their dashboard.</p><h3>Waiting for verification (${q.length})</h3>${tbl(H,q)}<h3 style="margin-top:20px">Queried (${qd.length})</h3>${tbl(['Name','Reference','Amount','Your query'],qd)}<h3 style="margin-top:20px">Recently confirmed</h3>${tbl(H2,ok)}${seesReceipts()?`<section class="panel"><h3>Official payment receipts</h3><p class="sub">Verified transactions are listed below, including archived PDF status. Preview, download or print the archived original. Reissue logs a certified-copy request and never changes the original PDF.</p><div class="row"><button type="button" class="btn g" id="refreshAdminReceipts">Refresh receipts</button></div><div id="adminReceiptRegister" role="region" aria-live="polite">Loading verified receipt register…</div></section>`:''}`};
  function wire(M){
    const root=M.querySelector('#adminReceiptRegister');
    const drawReceipts=async()=>{
      if(!root)return;root.textContent='Loading verified receipt records…';
      const r=await sb.rpc('admin_verified_receipt_register',{p_limit:150});
      if(r.error){root.textContent='Receipt register unavailable: '+r.error.message;return;}
      root.replaceChildren();const rows=r.data||[];
      if(!rows.length){root.textContent='No verified receipt records found. Verify payments or process the pending receipt queue.';return;}
      for(const doc of rows){
        const line=document.createElement('div');line.className='item';line.style.margin='8px 0';
        const title=document.createElement('strong');title.textContent=(doc.applicant||'Applicant')+' · '+(doc.student_id||'Application '+String(doc.application_id||'').slice(0,8));
        const details=document.createElement('p');details.className='sub';details.textContent=(doc.payment_reference||'No reference')+' · '+naira(doc.amount_ngn||0)+' · '+(doc.archived?'Archived PDF':'Verified · preparing PDF');
        const buttons=document.createElement('div');buttons.className='row';
        const record={id:doc.id,document_type:'payment_receipt',document_key:doc.document_key,status:doc.status};
        for(const mode of ['preview','download','print']){
          const b=document.createElement('button');b.type='button';b.className='btn s g';b.textContent=mode==='preview'?'Preview':mode==='print'?'Print':'Download';
          b.onclick=async()=>{try{await window.AHOfficialDocuments.action(sb,C,record,mode,b);await drawReceipts();}catch(err){toast(err.message||'Could not retrieve receipt.',1)}};
          buttons.append(b);
        }
        const reissue=document.createElement('button');reissue.type='button';reissue.className='btn s';reissue.textContent='Reissue certified copy';
        reissue.onclick=async()=>{const reason=await askNote('Reissue payment receipt','Provide a reason for releasing another copy of the original PDF','Reissue');if(reason===null)return;if(reason.length<8)return toast('Use at least 8 characters for the audit reason.',1);reissue.disabled=true;
          try{if(!doc.archived)await api('document-issue',{document_id:doc.id});
            const rr=await sb.rpc('admin_record_receipt_redelivery',{p_document:doc.id,p_reason:reason});if(rr.error)throw rr.error;
            toast('Certified-copy reissue recorded. Downloading the same archived receipt.');await window.AHOfficialDocuments.action(sb,C,record,'download',reissue);await drawReceipts();
          }catch(err){toast(err.message||'Reissue failed',1)}finally{reissue.disabled=false}};
        buttons.append(reissue);line.append(title,details,buttons);root.append(line);
      }
    };
    M.querySelector('#refreshAdminReceipts')?.addEventListener('click',drawReceipts);if(root)drawReceipts();
    M.querySelectorAll('[data-pay]').forEach(b=>b.onclick=async e=>{e.stopPropagation();const id=b.dataset.id,d=b.dataset.pay;let note=null;if(d==='query'){note=await askNote('Send a payment query','Explain what the applicant should check or fix (amount, reference, proof of payment...)','Send query');if(note===null)return;if(!note)return toast('Please write a message.',1)}
     b.disabled=true;const r=await sb.rpc('admin_review_payment',{p_app:id,p_decision:d,p_note:note});if(r.error){b.disabled=false;return toast(r.error.message,1)}toast(d==='approved'?'Payment approved. Their form is now open.':'Query sent.');await ctx.load();ctx.render()});
  }
  return{view,wire};
 }
 window.AHAdminPaymentReview={make};
})();
