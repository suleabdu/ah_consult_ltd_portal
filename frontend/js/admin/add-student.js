/* Admin dashboard (V20.27): add one student with their courses, add a course to an admitted student, and settle a fee.
   All three ask the same payment question: Paid (with a reference), Waived (with a reason) or Owes.
   admin-bulk-import (add_student), admin_add_course and admin_settle_fee check everything again and decide. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,D,esc,naira,toast,modal,can}=ctx;
  const PAY={paid:['Paid','The money is in the bank or receipt book'],waived:['Waived','The fee, or what is left of it, is cancelled'],owes:['Owes','Finance follows it up. The student is not locked out']};
  /* ---- the payment question ---- */
  const payHtml=(kinds,o={})=>{const mine=can('pay');return`<fieldset class="st-pay"><legend>${o.legend||'Payment'}</legend><div class="st-opts">${kinds.map(k=>{const off=k!=='owes'&&!mine;return`<label class="st-opt${off?' is-off':''}"><input type="radio" name="stPay" value="${k}" ${off?'disabled':''} ${o.pick===k?'checked':''}><span><b>${PAY[k][0]}</b><small>${off?'Only Finance records this':PAY[k][1]}</small></span></label>`}).join('')}</div>
   <label class="st-f" data-for="paid" hidden>Payment reference<input class="in" name="reference" maxlength="64" autocomplete="off" spellcheck="false" placeholder="From the bank alert or receipt"></label>
   <label class="st-f" data-for="waived" hidden>Reason for the waiver<input class="in" name="reason" maxlength="500" placeholder="e.g. Scholarship"></label></fieldset>`};
  const payWire=root=>{const show=()=>{const k=root.querySelector('[name=stPay]:checked')?.value;root.querySelectorAll('[data-for]').forEach(x=>{x.hidden=x.dataset.for!==k})};root.querySelectorAll('[name=stPay]').forEach(r=>r.onchange=()=>{show();root.querySelector('[data-for]:not([hidden]) input')?.focus()});show()};
  const payRead=root=>({state:root.querySelector('[name=stPay]:checked')?.value||'',reference:root.querySelector('[name=reference]').value.trim(),reason:root.querySelector('[name=reason]').value.trim()});
  const payBad=p=>!p.state?'Choose Paid, Waived or Owes.':p.state==='paid'&&p.reference.replace(/\s/g,'').length<3?'Enter the payment reference.':p.state==='waived'&&p.reason.length<5?'Say why the fee is waived (at least 5 characters).':'';
  const say=(root,t,focus)=>{const e=root.querySelector('.st-err');e.textContent=t||'';e.hidden=!t;if(t)(focus&&root.querySelector(focus)||e).focus?.()};
  const courses=()=>D.courses.filter(c=>c.is_active&&c.workflow_status==='published').sort((a,b)=>String(a.category).localeCompare(b.category)||a.name.localeCompare(b.name));
  const byGroup=(list,row)=>{const g={};list.forEach(c=>(g[c.category||'Other']=g[c.category||'Other']||[]).push(c));return Object.entries(g).map(([k,l])=>row(k,l)).join('')};

  /* ---- Add a student ---- */
  let done=null; // the student just added, shown until another is started
  const field=(label,name,o='')=>`<label class="st-f">${label}<input class="in" name="${name}" ${o}></label>`;
  function view(){
   if(done)return`<h1>Add a student</h1><section class="panel st-done" role="status"><h3>${esc(done.name)} has been added</h3>${done.student_id?`<p>Student ID</p><p class="st-id">${esc(done.student_id)}</p><p class="sub">${done.new_account?`They sign in to the Student Portal with <b>${esc(done.email)}</b> and this ID as the first password. They can change it later.`:'They keep the password they already had. If they never signed in, it is this ID.'} The admission letter is being prepared.</p>`:'<p class="sub">The application is waiting for an admission decision under Applications. The student ID is issued when it is approved.</p>'}<div class="row"><button type="button" class="btn" id="stMore">Add another student</button><button type="button" class="btn g" id="stOpen">Open the record</button></div></section>`;
   const p=window.AHAddStudentPrefill||{},open=D.intakes.filter(i=>!i.archived_at),now=Date.now(),cur=open.filter(i=>i.is_active&&new Date(i.opens_at)<=now&&new Date(i.closes_at)>=now),list=courses();
   return`<h1>Add a student</h1><p class="sub">For one person who applied in the office. To add many at once, use <b>Register many students</b>.</p>
   ${!open.length||!list.length?`<div class="warnbox">${!open.length?'Add a start date first.':'Publish a course first.'}</div>`:`<form class="panel st-form" id="stForm" novalidate>
    <fieldset><legend>Student</legend><div class="st-grid">${field('First name','first_name',`maxlength="90" required value="${esc(p.first||'')}"`)}${field('Surname','surname',`maxlength="90" required value="${esc(p.last||'')}"`)}${field('Email','email',`type="email" inputmode="email" maxlength="254" required value="${esc(p.email||'')}"`)}${field('Phone','phone','type="tel" inputmode="tel" maxlength="25" required')}
     ${field('Date of birth <small>optional</small>','dob','type="date"')}<label class="st-f">Gender <small>optional</small><select class="in" name="gender"><option value="">Not given</option><option>Male</option><option>Female</option><option>Other</option><option>Prefer not to say</option></select></label></div></fieldset>
    <fieldset><legend>Start date and courses</legend><label class="st-f st-half">Start date<select class="in" name="intake_id"><option value="">Choose…</option>${open.map(i=>`<option value="${i.id}" ${cur.length===1&&cur[0].id===i.id?'selected':''}>${esc(i.label)}${cur.includes(i)?'':' (closed to online applications)'}</option>`).join('')}</select></label>
     <div class="st-opts" id="stKind" role="radiogroup" aria-label="How the courses are charged" hidden></div><div id="stPack" hidden></div>
     <div class="st-courses" id="stSolo" role="group" aria-label="Courses">${byGroup(list,(k,l)=>`<div><b class="st-cat">${esc(k)}</b>${l.map(c=>`<label class="st-c"><input type="checkbox" name="course" value="${esc(c.code)}" ${p.course===c.code?'checked':''}><span>${esc(c.name)}</span><small class="nw">${naira(c.fee_ngn)}</small></label>`).join('')}</div>`)}</div>
     <p class="st-total" aria-live="polite">Total fee <b id="stTotal">${naira(0)}</b></p></fieldset>
    ${payHtml(['paid','waived','owes'])}
    <label class="st-admit"><input type="checkbox" name="admit" checked><span><b>Admit now</b><small>Issues the student ID and admission letter. Untick to decide later under Applications.</small></span></label>
    <div class="st-warn" id="stWarn" hidden><p></p><label><input type="checkbox" name="sure"> <span>I have checked. Add this student.</span></label></div>
    <p class="st-err" role="alert" tabindex="-1" hidden></p><div class="row"><button type="submit" class="btn" id="stGo">Add student</button></div></form>`}`;
  }
  function wire(M){
   if(done){M.querySelector('#stMore').onclick=()=>{done=null;ctx.render()};M.querySelector('#stOpen').onclick=()=>{const q=done.email;done=null;ctx.open(q)};return}
   const f=M.querySelector('#stForm');if(!f)return;window.AHAddStudentPrefill=null;payWire(f);
   // With a package: one course from every category it covers (or as many as its limit allows), and any extra courses at their own fee.
   const fee=c=>Number(D.courses.find(x=>x.code===c)?.fee_ngn||0),pack=()=>packs.find(p=>p.code===f.querySelector('[name=stPack]:checked')?.value)||null,inPack=()=>[...f.querySelectorAll('[name=pkgCourse]')].map(x=>x.value).filter(Boolean),extra=()=>[...f.querySelectorAll('[name=extra]:checked')].map(x=>x.value);
   const chosen=()=>pack()?inPack():[...f.querySelectorAll('[name=course]:checked')].map(c=>c.value);
   const go=f.querySelector('#stGo'),box=f.querySelector('#stWarn'),total=()=>{const p=pack(),sum=l=>l.reduce((s,c)=>s+fee(c),0);f.querySelector('#stTotal').textContent=naira(p?Number(p.fee_ngn||0)+sum(extra()):sum(chosen()))};
   const covers=()=>{const g={};courses().filter(c=>c.in_full_package).forEach(c=>(g[c.category||'Other']=g[c.category||'Other']||[]).push(c));return g},need=p=>{const n=Object.keys(covers()).length,most=Number(p.max_courses||0);return most?Math.min(most,n):n};
   const drawExtra=()=>{const slot=f.querySelector('#stExtra');if(!slot)return;const had=extra(),open=slot.querySelector('details')?.open||had.length,taken=inPack();
    slot.innerHTML=`<details ${open?'open':''}><summary>Add extra courses (optional)</summary><p class="sub">Each one is added at its own fee.</p><div class="st-courses" role="group" aria-label="Extra courses">${byGroup(courses().filter(c=>!taken.includes(c.code)),(k,l)=>`<div><b class="st-cat">${esc(k)}</b>${l.map(c=>`<label class="st-c"><input type="checkbox" name="extra" value="${esc(c.code)}" ${had.includes(c.code)?'checked':''}><span>${esc(c.name)}</span><small class="nw">${naira(c.fee_ngn)}</small></label>`).join('')}</div>`)}</div></details>`;
    slot.querySelectorAll('[name=extra]').forEach(x=>x.onchange=total)};
   const drawPack=()=>{const p=pack(),at=f.querySelector('#stPack');at.hidden=!p;f.querySelector('#stSolo').hidden=!!p;
    if(p&&!at.childElementCount){at.innerHTML=`<p class="sub">${need(p)<Object.keys(covers()).length?`Choose ${need(p)} courses, each from a different category.`:'Choose one course from each category.'}</p><div class="st-grid">${Object.entries(covers()).map(([k,l])=>`<label class="st-f">${esc(k)}<select class="in" name="pkgCourse" data-cat="${esc(k)}"><option value="">Choose…</option>${l.map(c=>`<option value="${esc(c.code)}">${esc(c.name)}</option>`).join('')}</select></label>`).join('')}</div><p class="sub" id="stHow" role="status"></p><div id="stExtra"></div>`;
     at.querySelectorAll('[name=pkgCourse]').forEach(x=>x.onchange=()=>{drawExtra();total();const at=f.querySelector('#stHow');window.AHLater('package').then(()=>{at.textContent=window.AHPackage.hint(inPack().map(c=>D.courses.find(x=>x.code===c)).filter(Boolean))}).catch(()=>{})});drawExtra()}total()};
   let packs=[];sb.from('packages').select('code,name,fee_ngn,max_courses').eq('is_active',true).then(r=>{packs=Object.keys(covers()).length?(r.data||[]).slice(0,3):[];const at=f.querySelector('#stKind');if(!packs.length||!at.isConnected)return;
    at.innerHTML=[['','Separate courses','Each course at its own fee'],...packs.map(p=>[p.code,p.name,naira(p.fee_ngn)+(need(p)===Object.keys(covers()).length?' for one course from each category':` for ${need(p)} courses`)])].map(([v,t,s],i)=>`<label class="st-opt"><input type="radio" name="stPack" value="${esc(v)}" ${i?'':'checked'}><span><b>${esc(t)}</b><small>${esc(s)}</small></span></label>`).join('');
    at.hidden=false;at.querySelectorAll('input').forEach(x=>x.onchange=()=>{f.querySelector('#stPack').textContent='';drawPack()})});
   let warned='';total();f.querySelectorAll('[name=course]').forEach(c=>c.onchange=total);
   // A changed name, email or phone needs a fresh duplicate check.
   ['first_name','surname','email','phone','dob'].forEach(n=>f.elements[n].addEventListener('input',()=>{warned='';box.hidden=true;f.elements.sure.checked=false}));
   f.onsubmit=async e=>{e.preventDefault();const v=n=>f.elements[n].value.trim(),picked=chosen(),payment=payRead(f);
    for(const [n,ok,t] of [['first_name',v('first_name'),'Enter the first name.'],['surname',v('surname'),'Enter the surname.'],['email',/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v('email').replace(/\s/g,'')),'Enter a valid email address.'],['phone',/^[+0-9() .-]{7,25}$/.test(v('phone')),'Enter a valid phone number.'],['intake_id',v('intake_id'),'Choose a start date.']])if(!ok)return say(f,t,`[name=${n}]`);
    if(pack()&&picked.length!==need(pack()))return say(f,picked.length>need(pack())?`This package covers ${need(pack())} courses. Clear one, or make it an extra course.`:need(pack())<Object.keys(covers()).length?`Choose ${need(pack())} courses for the package.`:`Choose a ${f.querySelector('[name=pkgCourse] option[value=""]:checked')?.closest('select').dataset.cat} course.`,`[name=pkgCourse]${picked.length<need(pack())?':has(option[value=""]:checked)':''}`);
    if(!picked.length)return say(f,'Choose at least one course.','[name=course]');const bad=payBad(payment);if(bad)return say(f,bad,payment.state?'[data-for]:not([hidden]) input':'[name=stPay]:not(:disabled)');
    if(warned&&!f.elements.sure.checked)return say(f,'Tick the box to confirm this is right, or change the details.','[name=sure]');
    say(f,'');go.disabled=true;go.textContent='Checking…';
    try{const r=await ctx.api('admin-bulk-import',{action:'add_student',confirmed:warned,student:{first_name:v('first_name'),surname:v('surname'),email:v('email'),phone:v('phone'),dob:v('dob'),gender:v('gender'),intake_id:v('intake_id'),courses:picked,package:pack()?.code||'',extra:pack()?extra():[],payment,admit:f.elements.admit.checked}});
     if(r.status==='review'){warned=r.warning;box.querySelector('p').textContent=r.warning;f.elements.sure.checked=false;box.hidden=false;f.elements.sure.focus();return}
     done={...r,name:v('first_name')+' '+v('surname'),email:v('email').toLowerCase()};toast('Student added.');await ctx.load();ctx.render();
    }catch(x){say(f,x.message||'Could not save. Please try again.')}finally{go.disabled=false;go.textContent='Add student'}};
  }

  /* ---- Add a course to an admitted student ---- */
  function addCourse(a){
   const has=new Set((a.application_courses||[]).map(x=>x.course_code)),list=courses().filter(c=>!has.has(c.code));if(!list.length)return toast('This student is already on every published course.',1);
   const m=modal(`<h3>Add a course for ${esc(ctx.name(a))}</h3><p class="sub">Now on: ${esc([...has].map(c=>D.courses.find(x=>x.code===c)?.name||c).join(', ')||'no course')}.</p><label class="st-f">Course<select class="in" id="acCourse"><option value="">Choose…</option>${byGroup(list,(k,l)=>`<optgroup label="${esc(k)}">${l.map(c=>`<option value="${esc(c.code)}">${esc(c.name)}</option>`).join('')}</optgroup>`)}</select></label>
    <p class="st-total" id="acFee" aria-live="polite" hidden></p><div id="acPay" hidden>${payHtml(['paid','waived','owes'])}</div><p class="st-err" role="alert" tabindex="-1" hidden></p><div class="row"><button type="button" class="btn" id="acGo" disabled>Add course</button><button type="button" class="btn g" id="acNo">Cancel</button></div>`);
   m.classList.add('st-mdl');const q=s=>m.querySelector(s),sel=q('#acCourse'),go=q('#acGo');let fee=null;payWire(m);q('#acNo').onclick=()=>m.remove();sel.focus();
   sel.onchange=async()=>{const c=sel.value;fee=null;go.disabled=true;say(m,'');q('#acFee').hidden=q('#acPay').hidden=true;if(!c)return;
    const r=await sb.rpc('admin_add_course',{p_application:a.id,p_course:c,p_payment:null,p_save:false});if(sel.value!==c||!m.isConnected)return;if(r.error)return say(m,r.error.message);
    fee=r.data.fee;q('#acFee').innerHTML=r.data.covered?'Covered by the full package. <b>No fee</b>':fee?'Course fee <b>'+naira(fee)+'</b>':'<b>No fee</b>';q('#acFee').hidden=false;q('#acPay').hidden=!fee;go.disabled=false};
   go.onclick=async()=>{const p=fee?payRead(m):null,bad=p&&payBad(p);if(bad)return say(m,bad);go.disabled=true;const r=await sb.rpc('admin_add_course',{p_application:a.id,p_course:sel.value,p_payment:p,p_save:true});if(r.error){go.disabled=false;return say(m,r.error.message)}
    m.remove();toast('Course added. The student has been told, and a revised admission letter is being prepared.');sb.functions.invoke('exam-portal',{body:{action:'activate_students'}}).catch(()=>null);await ctx.load();ctx.render()};
  }

  /* ---- Record or waive a fee that is owed ---- */
  function settle(x,kind){
   const m=modal(`<h3>${kind==='paid'?'Record a payment from':'Waive the fee of'} ${esc(x.name)}</h3><p class="sub">${naira(x.owed)} is still owed${x.courses?' for '+esc(x.courses):''}.</p><label class="st-f">Amount (₦)<input class="in" id="stAmt" inputmode="numeric" value="${x.owed}"></label>${payHtml(['paid','waived'],{pick:kind,legend:'How is it settled?'})}
    <p class="st-err" role="alert" tabindex="-1" hidden></p><div class="row"><button type="button" class="btn" id="seGo">Save</button><button type="button" class="btn g" id="seNo">Cancel</button></div>`);
   m.classList.add('st-mdl');const q=s=>m.querySelector(s),go=q('#seGo');payWire(m);q('#seNo').onclick=()=>m.remove();m.querySelector('[data-for]:not([hidden]) input').focus();
   go.onclick=async()=>{const amount=Number(q('#stAmt').value.replace(/[,\s₦]/g,'')),p=payRead(m);if(!Number.isInteger(amount)||amount<1||amount>x.owed)return say(m,'Enter an amount from 1 to '+Number(x.owed).toLocaleString()+'.','#stAmt');const bad=payBad(p);if(bad)return say(m,bad,'[data-for]:not([hidden]) input');
    go.disabled=true;const r=await sb.rpc('admin_settle_fee',{p_application:x.application_id,p_amount:amount,p_payment:p});if(r.error){go.disabled=false;return say(m,r.error.message)}m.remove();toast(p.state==='paid'?'Payment recorded. The receipt is being prepared.':'Fee waived.');await ctx.load();ctx.render()};
  }
  return{view,wire,addCourse,settle};
 }
 window.AHAdminAddStudent={make};
})();
