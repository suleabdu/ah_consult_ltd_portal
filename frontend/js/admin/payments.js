/* Admin dashboard: Payments page (V20.2 split, twentieth area). Approve or query claimed bank payments, list every
   recorded payment, mark test money so that it leaves the totals (V20.26), clear test payments, and
   preview, download, print or reissue official receipts. admin_review_payment decides who may approve and
   records the payment; a reissue needs a written reason and never changes the archived PDF. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,C,D,me,isAdmin,can,verify,esc,name,pill,naira,tbl,trow,toast,askNote,modal,api}=ctx;
  const KIND={real:['ok','Real'],test:['wait','Test'],unconfirmed:['none','Not confirmed']};
  const mayMark=()=>(isAdmin||me.role==='finance')&&can('pay');
  let OWED=null;let show='all',query='',page=1,picked=new Set(),LIST=null; // kept while the dashboard is open
  const seesReceipts=()=>isAdmin||me.role==='finance'; // the same rule as admin_verified_receipt_register
  const view=()=>{const H=['Name','Reference','Amount','Claimed','Action'];const q=verify().map(a=>trow(H,[`<b>${esc(name(a))}</b><br><small>${esc(a.profiles?.phone||'')}</small>${a.pay_mode==='test'?'<br><span class="pill wait">Test method</span>':''}`,esc(a.pay_reference),naira(a.total_ngn),new Date(a.payment_claimed_at).toLocaleString(),can('pay')?`<button class="btn s" data-pay="approved" data-id="${a.id}">Approve</button> <button class="btn s r" data-pay="query" data-id="${a.id}">Query</button>`:'<small>Finance review required</small>']));
   const qd=D.apps.filter(a=>a.status==='pending_payment'&&a.payment_review==='rejected').map(a=>trow(['Name','Reference','Amount','Your query'],[esc(name(a)),esc(a.pay_reference),naira(a.total_ngn),esc(a.payment_note||'')]));
   return`<h1>Payments</h1><p class="sub">Approve a payment once you have seen it in the bank, or send the applicant a query. They are notified on their dashboard.</p><h3>Waiting for verification (${q.length})</h3>${tbl(H,q)}<h3 style="margin-top:20px">Queried (${qd.length})</h3>${tbl(['Name','Reference','Amount','Your query'],qd)}<section class="panel" id="feesOwed" aria-live="polite" aria-label="Fees owed"><h3>Fees owed</h3><p class="sub">Loading fees…</p></section><section class="panel" aria-labelledby="payAllT"><h3 id="payAllT">All recorded payments</h3><p class="sub">Only real payments count in Home and Reports.${mayMark()?' Choose payments below to mark them as test or real.':''}</p><div id="payAll" aria-live="polite"><p class="sub">Loading payments…</p></div></section>${seesReceipts()?`<section class="panel"><h3>Official payment receipts</h3><p class="sub">Verified transactions are listed below, including archived PDF status. Preview, download or print the archived original. Reissue logs a certified-copy request and never changes the original PDF.</p><div class="row"><button type="button" class="btn g" id="refreshAdminReceipts">Refresh receipts</button></div><div id="adminReceiptRegister" role="region" aria-live="polite">Loading verified receipt register…</div></section>`:''}`};
  const day=x=>x?new Date(x).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'-';
  function payments(box){
   if(!box)return;
   const load=async()=>{const r=await sb.rpc('payment_register',{p_limit:1000});if(!box.isConnected)return;
    if(r.error){box.innerHTML='<p class="sub">Payments could not be loaded. '+esc(r.error.message)+'</p><button type="button" class="btn s g" data-pr-again>Try again</button>';box.querySelector('[data-pr-again]').onclick=load;return}
    LIST=Array.isArray(r.data)?r.data:[];picked=new Set([...picked].filter(id=>LIST.some(p=>p.id===id)));draw()};
   const chosen=()=>LIST.filter(p=>picked.has(p.id));
   function draw(focus){
    const sum=k=>LIST.filter(p=>p.kind===k).reduce((s,p)=>s+(p.paid_ngn||0),0),n=k=>LIST.filter(p=>k==='all'||p.kind===k).length,mark=mayMark();
    const rows=LIST.filter(p=>(show==='all'||p.kind===show)&&(!query||((p.payer||'')+' '+(p.reference||'')+' '+(p.student_id||'')).toLowerCase().includes(query.toLowerCase()))),part=rows.slice(0,page*25);
    const sel=chosen(),test=sel.filter(p=>p.kind==='test').length,H=[...(mark?['Choose']:[]),'Paid by','Reference','Amount','Date','Counted as'];
    box.innerHTML=`<div class="cards pr-sum">${Object.entries(KIND).map(([k,v])=>`<div class="card"><small>${k==='real'?'Real money':k==='test'?'Test payments':'Not confirmed'}</small><b>${naira(sum(k))}</b><span class="xm-note">${n(k)} payment${n(k)===1?'':'s'}</span></div>`).join('')}</div>
     <div class="xm-segs" role="group" aria-label="Show">${[['all','All'],['real','Real'],['test','Test'],['unconfirmed','Not confirmed']].map(([k,t])=>`<button type="button" class="xm-seg${show===k?' is-on':''}" data-pr-show="${k}" aria-pressed="${show===k}">${t} (${n(k)})</button>`).join('')}</div>
     <div class="tools"><input id="prFind" type="search" aria-label="Find a payment" placeholder="Name, reference or student ID" value="${esc(query)}"></div>
     ${mark?`<div class="row pr-bar"><label class="chk"><input type="checkbox" data-pr-all ${part.length&&part.every(p=>picked.has(p.id))?'checked':''} ${part.length?'':'disabled'}> Choose all shown</label><b>${sel.length} chosen</b><button type="button" class="btn s" data-pr-do="test" ${sel.length-test?'':'disabled'}>Mark as test</button><button type="button" class="btn s g" data-pr-do="real" ${test?'':'disabled'}>Mark as real</button>${isAdmin?`<button type="button" class="btn s r" data-pr-do="clear" ${sel.length&&test===sel.length?'':'disabled'}>Clear test payments</button>`:''}</div>`:''}
     ${tbl(H,part.map(p=>trow(H,[...(mark?[`<input type="checkbox" data-pr="${p.id}" aria-label="Choose ${esc(p.payer||p.reference)}, ${naira(p.paid_ngn)}" ${picked.has(p.id)?'checked':''}>`]:[]),`<b>${esc(p.payer||'Name not kept')}</b>${p.student_id?`<br><small class="nw">${esc(p.student_id)}</small>`:''}${p.application_id?'':'<br><small>Application deleted</small>'}`,`${esc(p.reference||'-')}${p.course?`<br><small>Extra course ${esc(p.course)}</small>`:''}`,`<span class="nw">${naira(p.paid_ngn)}</span>`,`<span class="nw">${day(p.paid_at)}</span>`,`<span><span class="pill ${(KIND[p.kind]||KIND.unconfirmed)[0]}">${(KIND[p.kind]||KIND.unconfirmed)[1]}</span>${p.test_note?`<br><small>${esc(p.test_note)}</small>`:''}</span>`])),'pr-tbl')}
     ${rows.length>part.length?`<div class="row"><button type="button" class="btn g" data-pr-more>Show 25 more</button><small>${part.length} of ${rows.length}</small></div>`:''}`;
    box.querySelectorAll('[data-pr-show]').forEach(b=>b.onclick=()=>{show=b.dataset.prShow;page=1;draw(`[data-pr-show="${show}"]`)});
    const f=box.querySelector('#prFind');f.oninput=()=>{query=f.value;page=1;draw('#prFind')};
    box.querySelectorAll('[data-pr]').forEach(c=>c.onchange=()=>{c.checked?picked.add(c.dataset.pr):picked.delete(c.dataset.pr);draw(`[data-pr="${c.dataset.pr}"]`)});
    const a=box.querySelector('[data-pr-all]');if(a)a.onchange=()=>{part.forEach(p=>a.checked?picked.add(p.id):picked.delete(p.id));draw('[data-pr-all]')};
    const more=box.querySelector('[data-pr-more]');if(more)more.onclick=()=>{page++;draw()};
    box.querySelectorAll('[data-pr-do]').forEach(b=>b.onclick=()=>act(b.dataset.prDo));
    if(focus){const e=box.querySelector(focus);if(e){e.focus();if(e.id==='prFind')e.setSelectionRange(query.length,query.length)}}
   }
   function act(k){
    const list=chosen().filter(p=>k==='test'?p.kind!=='test':p.kind==='test'),n=list.length,total=naira(list.reduce((s,p)=>s+(p.paid_ngn||0),0)),clear=k==='clear',what=n+' payment'+(n===1?'':'s')+' ('+total+')';if(!n)return;
    const m=modal(`<h3>${clear?'Clear '+what+'?':'Mark '+what+' as '+k}</h3><p>${clear?'The test payments and their receipts are removed. <b>This cannot be undone.</b> The applications stay, and the activity log keeps the reference, the amount and your reason.':k==='test'?(n===1?'It leaves every total, and its receipt is':'They leave every total, and their receipts are')+' stamped "TEST - NOT A PAYMENT". You can change this back.':'Confirmed payments count as money received again, and the test stamp is removed.'}</p>
     <label>Reason (saved in the activity log)<textarea class="in" id="prWhy" rows="2" maxlength="300" placeholder="${clear?'e.g. Clearing our own trial payments before launch':k==='test'?'e.g. We were trying the payment page':'e.g. Marked by mistake'}"></textarea></label>${clear?'<label>To confirm, type <b>CLEAR</b><input class="in" id="prWord" autocomplete="off" spellcheck="false"></label>':''}
     <p class="err" role="alert" hidden></p><div class="row"><button type="button" class="btn ${clear?'r':''}" id="prGo">${clear?'Clear test payments':'Mark as '+k}</button><button type="button" class="btn g" id="prNo">Cancel</button></div>`);
    const q=s=>m.querySelector(s),go=q('#prGo'),err=t=>{go.disabled=false;q('.err').textContent=t;q('.err').hidden=false};q('#prNo').onclick=()=>m.remove();q('#prWhy').focus();
    go.onclick=async()=>{const why=q('#prWhy').value.trim(),ids=list.map(p=>p.id);if(why.length<(clear?10:5))return err('Write a reason of at least '+(clear?10:5)+' characters.');if(clear&&q('#prWord').value.trim().toUpperCase()!=='CLEAR')return err('Type CLEAR to confirm.');go.disabled=true;
     const r=await sb.rpc(clear?'admin_clear_test_payments':'admin_mark_payments_test',clear?{p_ids:ids,p_confirm:'CLEAR',p_reason:why}:{p_ids:ids,p_test:k==='test',p_reason:why});if(r.error)return err(r.error.message);
     // The stored receipt files follow the records; if that fails they stay queued and are removed the next time.
     if(clear)await Promise.resolve(api('admin-delete',{kind:'files',reason:'Test payments cleared'})).catch(()=>{});
     window.AHOfficialDocuments?.forget?.();picked.clear();m.remove();toast(clear?'Test payments cleared.':'Marked as '+k+'.');await ctx.load();ctx.render()};
   }
   if(LIST)draw();load();
  }
  // Admitted students whose fee is not settled. "Owes" never locks anyone out: it is a list for Finance.
  function owed(box){
   if(!box)return;
   const draw=()=>{const H=['Student','Courses','Fee','Settled','Still owed',...(can('pay')?['Action']:[])],n=OWED.length;
    box.innerHTML=`<h3>Fees owed${n?` (${n})`:''}</h3>${n?`<p class="sub">${naira(OWED.reduce((s,x)=>s+x.owed,0))} from admitted students whose fee is not fully paid or waived.${can('pay')?'':' Finance records payments.'}</p>${tbl(H,OWED.map((x,i)=>trow(H,[`<b>${esc(x.name)}</b><br><small class="nw">${esc(x.student_id||x.email||'')}</small>`,esc(x.courses||'-'),`<span class="nw">${naira(x.due)}</span>`,`<span><span class="nw">${naira(x.paid)}</span>${x.waived?`<br><small>${naira(x.waived)} waived</small>`:''}${x.has_test?'<br><small>Test payments are not counted</small>':''}</span>`,`<b class="nw">${naira(x.owed)}</b>`,...(can('pay')?[`<button type="button" class="btn s" data-owed="paid" data-i="${i}" aria-label="Record payment from ${esc(x.name)}">Record payment</button> <button type="button" class="btn s g" data-owed="waived" data-i="${i}" aria-label="Waive the fee of ${esc(x.name)}">Waive</button>`]:[])])))}`:'<p class="sub">Every admitted student has paid, or has had the fee waived.</p>'}`;
    box.querySelectorAll('[data-owed]').forEach(b=>b.onclick=()=>ctx.settle?.(OWED[+b.dataset.i],b.dataset.owed))};
   if(OWED)draw();
   Promise.resolve(sb.rpc('fees_owed')).then(r=>{if(!box.isConnected)return;if(r.error){box.innerHTML='<h3>Fees owed</h3><p class="sub">This list could not be loaded. '+esc(r.error.message)+'</p>';return}OWED=Array.isArray(r.data)?r.data:[];draw()}).catch(()=>{});
  }
  function wire(M){
    owed(M.querySelector('#feesOwed'));payments(M.querySelector('#payAll'));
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
     b.disabled=true;const r=await sb.rpc('admin_review_payment',{p_app:id,p_decision:d,p_note:note});if(r.error){b.disabled=false;return toast(r.error.message,1)}toast(d==='approved'?'Payment approved. Their form is now open.'+(D.apps.find(a=>a.id===id)?.pay_mode==='test'?' Recorded as a test payment.':''):'Query sent.');await ctx.load();ctx.render()});
  }
  return{view,wire};
 }
 window.AHAdminPaymentReview={make};
})();
