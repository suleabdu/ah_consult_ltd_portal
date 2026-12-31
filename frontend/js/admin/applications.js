/* Admin dashboard: Applicants and Students (V20.34; one page module since V20.2). Applicants are people not admitted yet; Students are
   everyone admitted, with their package progress, fees and documents (admin_students_overview). Archived records are a filter in both.
   admin_set_admission, admin_review_payment and admin-delete decide what is allowed; admitted students are protected. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,D,me,isAdmin,can,L,ROLES,esc,name,stat,pill,naira,day,live,submitted,tbl,trow,toast,modal,askNote,api,delDialog}=ctx;
  const blank=()=>({q:'',st:'',intake:'',course:'',open:false}),BOTH={apps:blank(),students:blank()},selectedApps=new Set();let mode='apps',F=BOTH.apps,timer=0,INFO=null; // search, filters and ticks are kept while the dashboard is open
  // After an admission approval: the new student ID becomes the first password of office-registered students, and their admission letter is prepared (migration 102).
  const activateStudents=()=>sb.functions.invoke('exam-portal',{body:{action:'activate_students'}}).catch(()=>null);
  const admitted=a=>a.admission_decision==='approved',archived=()=>isAdmin&&F.st==='Archived';
  // One list is never shown in the other: an applicant moves to Students the moment they are admitted.
  const turn=m=>{if(m!==mode){mode=m;selectedApps.clear()}F=BOTH[m]};
  const filtered=()=>(archived()?D.apps.filter(a=>a.admin_archived_at):mode==='apps'?D.apps.filter(a=>!a.admin_archived_at):live()).filter(a=>admitted(a)===(mode==='students')).filter(a=>{const q=F.q.toLowerCase(),hay=(name(a)+' '+(a.student_id||'')+' '+(a.profiles?.email||'')+' '+(a.profiles?.phone||'')+' '+a.pay_reference).toLowerCase();
   return(!q||hay.includes(q))&&(!F.st||archived()||(F.st==='To review'?toReview(a):F.st==='Package not finished'?a.package_code&&info(a).done<info(a).total:F.st==='Fee owed'?info(a).owed>0:stat(a)[1]===F.st))&&(!F.intake||a.intake_id===F.intake)&&(!F.course||a.application_courses.some(x=>x.course_code===F.course))});
  const toReview=a=>['paid','submitted','under_review'].includes(a.status)&&(a.admission_decision||'pending')==='pending'; // as admin_action_center counts them
  const STS={apps:['To review','Awaiting payment','Verify payment','Payment queried','Paid, form pending','Submitted','Under review','Not admitted','Expired'],students:['Package not finished','Fee owed']};
  // Not admitted records are deleted by themselves after some days without activity (applicants_clearing, migration 125).
  let CLEAR=null,swept=false;
  const clearing=a=>{const x=CLEAR?.rows?.[a.id];return!x?'':x.kept?(CLEAR.on&&!/Waiting|Archived/.test(x.kept)?'Kept: '+x.kept.toLowerCase():''):!CLEAR.on?'':x.left?`Deleted in ${x.left} day${x.left===1?'':'s'}`:'Deleted tonight'};
  const clearNote=()=>!CLEAR?'':`${CLEAR.on?`People who are not admitted are deleted after ${CLEAR.days} day${CLEAR.days===1?'':'s'} without activity. Anyone who paid, says they paid or is waiting for a decision is kept.`:'Not admitted records stay until you delete them.'} <button type="button" class="linkish" id="clearSet">Change this</button>`;
  const info=a=>INFO?.[a.id]||{};
  // Package progress, fee and documents arrive just after the list, and are kept for the next visit.
  const figures=async()=>{const r=await sb.rpc('admin_students_overview');if(!r.error){INFO=Object.fromEntries((r.data||[]).map(x=>[x.id,x]))}return !r.error};
  const progress=a=>{const x=info(a);return!a.package_code?'<small>Single courses</small>':x.total?`<span class="pill ${x.done===x.total?'ok':'info'}">${x.done} of ${x.total} passed</span>${x.later?`<br><small>${x.later} for a later intake</small>`:''}`:'<small>Full Package</small>'};
  const fee=a=>{const x=info(a);return x.owed==null?'<small>–</small>':x.owed>0?`<span class="pill bad">Owes ${naira(x.owed)}</span>`:'<span class="pill ok">Settled</span>'};
  const view=(m=mode)=>{turn(m);const st=mode==='students',ar=archived(),who=a=>`<input type="checkbox" class="app-check" data-app-select="${a.id}" aria-label="Select ${esc(name(a))}" ${selectedApps.has(a.id)?'checked':''}>`,person=a=>`<b>${esc(name(a))}</b><br><small>${esc(a.profiles?.email||'')}</small>${ar?`<small class="why" data-why="${a.id}"></small>`:''}`,chips=a=>`<span class="chips">${a.application_courses.map(x=>`<span>${esc(x.course_code)}</span>`).join('')}</span>`,
    back=a=>`<button type="button" class="btn s g" data-restore="${a.id}" aria-label="Restore ${esc(name(a))}">Restore</button>`;
   const H=st?['Select','Name','Student ID','Courses','Intake','Package','Fees',ar?'Actions':'Documents']:['Select','Name','Courses','Intake','Total','Status','Date',...(isAdmin?['Actions']:[])];
   const rows=filtered().map(a=>trow(H,st?[who(a),person(a),esc(a.student_id||'-'),chips(a),esc(a.intakes?.label||''),progress(a),fee(a),ar?back(a):`<button type="button" class="btn s g" data-record="${a.id}" aria-label="${info(a).documents==null?'Open':info(a).documents+' issued'}: documents and record of ${esc(name(a))}">${info(a).documents==null?'Open':info(a).documents+' issued'}</button>`]
    :[who(a),person(a),chips(a),esc(a.intakes?.label||''),naira(a.total_ngn),pill(a),day(a.created_at)+(isAdmin?`<small class="left" data-clear="${a.id}">${esc(clearing(a))}</small>`:''),...(isAdmin?[ar?back(a):`<button type="button" class="btn s r" data-perm-del="${a.id}" aria-label="Delete the application of ${esc(name(a))}">Delete</button>`]:[])],`class="cl" data-id="${a.id}"`));
   const on=[F.st,F.intake,F.course].filter(Boolean).length,add=ctx.mayOpen?.('addStudent')&&!st,list=ctx.studentList?.may;
   return`<h1>${st?'Admitted students':'Applicants'}</h1><p class="sub">${st?'Everyone admitted. Open a student to see their full record, add a course or change the photo.':'People who applied and are not admitted yet. Open one to check the form and decide.'}</p>${!st&&isAdmin?`<p class="sub" id="clearNote">${clearNote()}</p>`:''}${add||list?`<div class="row st-new">${add?'<button type="button" class="btn" id="addOne">+ Add a student</button>':''}${list?'<button type="button" class="btn g" id="slOpen">Download student list</button>':''}</div>`:''}<div class="tools"><input id="fq" aria-label="Search" placeholder="Search name, ID, email, phone or reference" value="${esc(F.q)}">
   <button type="button" class="btn g f-toggle" id="fToggle" aria-expanded="${F.open}" aria-controls="fBox">Filters${on?` (${on} on)`:''}</button><div class="f-box ${F.open?'open':''}" id="fBox"><select id="fs" aria-label="Filter by status"><option value="">${st?'All students':'All applicants'}</option>${[...STS[mode],...(isAdmin?['Archived']:[])].map(s=>`<option ${F.st===s?'selected':''}>${s}</option>`).join('')}</select><select id="fi" aria-label="Filter by intake"><option value="">All ${L.intakes.toLowerCase()}</option>${D.intakes.map(i=>`<option value="${i.id}" ${F.intake===i.id?'selected':''}>${esc(i.label)}</option>`).join('')}</select>
   <select id="fc" aria-label="Filter by course"><option value="">All ${L.courses.toLowerCase()}</option>${D.courses.map(c=>`<option value="${c.code}" ${F.course===c.code?'selected':''}>${esc(c.name)} (${esc(c.category)})</option>`).join('')}</select></div></div>
   ${ar?'<p class="sub">Archived records are out of the everyday lists. Payments, results and history stay with them, and Restore brings a record back.</p>':`<div class="panel bulk-panel ${selectedApps.size?'has-sel':''}" aria-label="Actions for the selected records"><div class="row" style="align-items:center;margin:0">
   <label><input type="checkbox" id="allApps" aria-label="Select all shown"> Select all shown</label><b id="selectedCount">${selectedApps.size} selected</b>
   <select class="sel bulk-do" id="bulkAction" aria-label="Action for the selected records"><option value="">Choose action…</option>${st?(can('adm')?'<option value="letter">Issue admission letters</option>':'')+(me.role==='registrar'?'<option value="results">Issue registrar-approved results</option><option value="transcript">Issue registrar-approved final transcripts</option>':'')+(me.role==='academic'?'<option value="certificate">Approve certificates</option>':''):(can('adm')?'<option value="approved">Admit</option><option value="rejected">Reject</option>':'')+(isAdmin?'<option value="delete">Delete</option>':'')}</select>
   <button type="button" class="btn bulk-do" id="runBulk" ${selectedApps.size?'':'disabled'}>Apply to selected</button></div>
   <p class="sub bulk-do" style="margin:8px 0 0">Up to 25 records at a time. The database checks each one again.</p></div>`}
   <p class="sub" id="cnt">${filtered().length} shown</p>${tbl(H,rows,'short-cards sc-apps'+(st?' sc-students':''))}`};
  // What the office can do for an existing student. The database checks each one again.
  const photoOpen=a=>a.photo_change_until&&new Date(a.photo_change_until)>new Date();
  const office=a=>{const add=a.admission_decision==='approved'&&!a.admin_archived_at&&['administrator','registrar','academic'].includes(me.role),pic=can('adm')&&submitted(a)&&a.passport_path;
   return add||pic||admitted(a)?`<div class="row">${admitted(a)?'<button type="button" class="btn s" id="openRecord">Full record and documents</button>':''}${add?'<button type="button" class="btn s g" id="addCourse">Add a course</button>':''}${a.package_code&&admitted(a)?'<button type="button" class="btn s g" id="openPlan">Full Package plan</button>':''}${pic?`<button type="button" class="btn s g" id="newPhoto">${photoOpen(a)?'Stop the photo change':'Allow a new photo'}</button>`:''}</div>${pic&&photoOpen(a)?`<p class="sub">The student can replace the photo until ${esc(new Date(a.photo_change_until).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}))}.</p>`:''}`:''};
  async function openApp(id){const a=D.apps.find(x=>x.id===id),f=a.form_data||{};let photo='';
   if(a.passport_path){const r=await sb.storage.from('passports').createSignedUrl(a.passport_path,600);if(r.data?.signedUrl)photo=`<img class="photo" src="${esc(r.data.signedUrl)}" alt="Passport">`}
   const nm=Object.fromEntries(D.courses.map(c=>[c.code,c.name+' ('+c.category+')'])),kv=(k,v)=>v?`<div><span>${k}</span><b>${esc(v)}</b></div>`:'';
   const pays=can('pay')&&a.status==='pending_payment'&&a.payment_claimed_at?`<div class="row"><button class="btn" data-x="pay" data-d="approved">Approve payment</button><button class="btn r" data-x="pay" data-d="query">Send payment query</button></div>`:'';
   const adm=can('adm')&&submitted(a)?`<div class="row"><button class="btn g" data-x="adm" data-d="under_review">Mark under review</button><button class="btn" data-x="adm" data-d="approved">Approve admission</button><button class="btn r" data-x="adm" data-d="rejected">Reject</button></div>`:'';
   const m=modal(`<div class="row" style="margin:0;align-items:center">${photo}<div><h3 style="margin:0">${esc(name(a))}</h3>${pill(a)} <small>${esc(a.student_id||'No Student ID yet')}</small></div><span class="sp"></span><button class="btn g s" id="cl">Close</button></div>
   <div class="kv" style="margin-top:12px">${kv('Email',a.profiles?.email)}${kv('Phone',f.phone||a.profiles?.phone)}${kv('Gender',f.gender)}${kv('Date of birth',f.dob)}${kv('State',f.state)}${kv('Address',f.address)}${kv('Education',f.education)}${kv('Occupation',f.occupation)}${kv('Skills',f.skills)}${kv('Laptop',f.laptop)}${kv('Laptop battery',f.battery)}${(a.extra_answers||[]).map(x=>kv(esc(x.label),answer(x))).join('')}
   ${kv(L.intake,a.intakes?.label)}${kv('Programme',a.package_code?'Full Package':'Per course')}${kv(L.courses,a.application_courses.map(x=>nm[x.course_code]||x.course_code).join(', '))}${kv('Total',naira(a.total_ngn))}${kv('Payment reference',a.pay_reference)}${kv('Payment note',a.payment_note)}${kv('Admission note',a.admission_note)}${kv('Started',new Date(a.created_at).toLocaleString())}${kv('Submitted',a.submitted_at&&new Date(a.submitted_at).toLocaleString())}</div>
   ${office(a)}${pays||adm?`<label style="display:block;margin-top:12px;font-weight:700;font-size:12px">Note to the ${L.person.toLowerCase()} (shown on their dashboard)</label><textarea id="nt" rows="3" placeholder="Optional for approvals. Required for rejections and queries."></textarea>`:''}${pays}${adm}
   ${!pays&&!adm&&!can('pay')&&!can('adm')?'<p class="sub" style="margin-top:12px">Your role (<b>'+esc(ROLES[me.role])+'</b>) can view this record but not change it.</p>':''}
   ${can('del')?`<div class="row" style="margin-top:18px;padding-top:12px;border-top:1px dashed #e5e7eb">${a.admin_archived_at?'<button class="btn s g" id="restoreApp">Restore from the archive</button>':'<button class="btn s g" id="archiveApp">Archive</button>'}${a.admission_decision!=='approved'?'<button class="btn s r" id="dx">Delete</button>':''}</div>`:''}`);
   if(m.querySelector('#openRecord'))m.querySelector('#openRecord').onclick=()=>{m.remove();ctx.record(id)};if(m.querySelector('#restoreApp'))m.querySelector('#restoreApp').onclick=e=>restore(id,e.target,()=>m.remove());
   if(m.querySelector('#openPlan'))m.querySelector('#openPlan').onclick=()=>window.AHLater('package').then(()=>{m.remove();window.AHPackage.open({sb,toast,modal,application_id:id,name:name(a),student_id:a.student_id})}).catch(e=>toast(e.message,1));
   if(m.querySelector('#addCourse'))m.querySelector('#addCourse').onclick=()=>{m.remove();ctx.addCourse(a)};
   if(m.querySelector('#newPhoto'))m.querySelector('#newPhoto').onclick=async e=>{const on=!photoOpen(a);e.target.disabled=true;const r=await sb.rpc('admin_allow_photo',{p_application:id,p_allow:on});if(r.error){e.target.disabled=false;return toast(r.error.message,1)}m.remove();toast(on?'The student can add a new photo in the next 14 days.':'The photo is fixed again.');await ctx.load();ctx.render()};
   m.querySelector('#cl').onclick=()=>m.remove();if(m.querySelector('#archiveApp'))m.querySelector('#archiveApp').onclick=async()=>{const why=prompt('Why is this record archived? (at least 5 characters) It leaves the everyday lists, but nothing is deleted.');if(why===null)return;if(why.trim().length<5)return toast('Enter a reason of at least 5 characters.',1);const b=m.querySelector('#archiveApp');b.disabled=true;const rr=await sb.rpc('admin_archive_application',{p_application:id,p_reason:why.trim()});if(rr.error){b.disabled=false;return toast(rr.error.message,1)}m.remove();toast('Record archived. To bring it back, choose the filter Archived.');await ctx.load();ctx.render()};if(m.querySelector('#dx'))m.querySelector('#dx').onclick=()=>{m.remove();delDialog('application',id)};
   m.querySelectorAll('[data-x]').forEach(b=>b.onclick=async()=>{const note=(m.querySelector('#nt')?.value||'').trim(),d=b.dataset.d;
    if((d==='rejected'||d==='query')&&!note)return toast('Please write a note explaining the decision.',1);b.disabled=true;
    const r=b.dataset.x==='pay'?await sb.rpc('admin_review_payment',{p_app:id,p_decision:d,p_note:note||null}):await sb.rpc('admin_set_admission',{p_app:id,p_decision:d,p_note:note||null});
    if(r.error){b.disabled=false;return toast(r.error.message,1)}if(b.dataset.x!=='pay'&&d==='approved')await activateStudents();toast('Saved.');m.remove();await ctx.load();ctx.render()})}
  async function restore(id,b,then){b.disabled=true;const r=await sb.rpc('admin_restore_application',{p_application:id});if(r.error){b.disabled=false;return toast(r.error.message,1)}then?.();toast('Record restored.');await ctx.load();ctx.render()}
  const answer=x=>window.AHQuestions?window.AHQuestions.text(x):[].concat(x.value).join(', ');
  async function runBulkApplications(M){
   const ids=[...selectedApps];if(!ids.length)return toast('Select at least one application.',1);
   if(ids.length>25)return toast('For safety, select no more than 25 applications per batch.',1);
   const action=M.querySelector('#bulkAction').value;if(!action)return toast('Choose an action.',1);
   const batch=ids.map(id=>D.apps.find(a=>a.id===id)).filter(Boolean);
   if(action==='delete'&&batch.some(a=>a.admission_decision==='approved'))return toast('Remove admitted students from selection. They are protected.',1);
   const verb={approved:'admit',rejected:'reject',letter:'generate admission document for',results:'issue published result statement for',transcript:'issue published transcript for',certificate:'approve and give the certificate to',delete:'permanently delete'}[action],claimed=action==='delete'?batch.filter(a=>a.payment_claimed_at||a.paid_at).length:0;
   const shown=new Set(filtered().map(a=>a.id)),hidden=batch.filter(a=>!shown.has(a.id)).length;
   if(!confirm(`You are about to ${verb} ${batch.length} application(s). ${hidden?hidden+' of them are not in the list you see now, because of the search or filters. ':''}${action==='delete'?(claimed?claimed+' of them paid or say they paid. ':'')+'Their answers and photos are removed and this cannot be undone. Payments stay in the finance records.':'Confirm your selection.'}`))return;
   let note=null;
   if(action==='rejected'){
    note=await askNote('Reason for '+verb,'Give a reason to record in the audit history','Continue');
    if(note===null)return;
    if(!note)return toast('Please write a reason.',1);
   }
   const button=M.querySelector('#runBulk');button.disabled=true;button.textContent='Processing…';let ok=0;const failures=[];
   if(action==='transcript'||action==='results'||action==='certificate'){
    const rr=await sb.rpc(action==='results'?'admin_issue_result_statements':action==='certificate'?'admin_issue_certificates':'admin_issue_academic_records',{p_applications:ids});
    if(rr.error)failures.push(rr.error.message);else{ok=(rr.data?.issued||[]).length;(rr.data?.skipped||[]).forEach(x=>failures.push(String(x.id).slice(0,8)+': '+x.reason))}
   }else for(const a of batch){try{
     if(action==='delete')await api('admin-delete',{kind:'application',id:a.id,confirm:a.student_id||a.pay_reference||String(a.id).slice(0,8).toUpperCase(),reason:'Not admitted: deleted from the Applicants list'});
     else if(action==='letter'){
       if(a.admission_decision!=='approved')throw new Error('Admission must be approved first');
       const rr=await sb.rpc('admin_ensure_admission_document',{p_application:a.id});if(rr.error)throw rr.error;
     }else{const rr=await sb.rpc('admin_set_admission',{p_app:a.id,p_decision:action,p_note:note||null});if(rr.error)throw rr.error;}
     ok++;
    }catch(err){failures.push((a.student_id||a.pay_reference||String(a.id).slice(0,8))+': '+(err.message||'Failed'))}
   }
   if(ok&&['approved','letter'].includes(action))await activateStudents(); // also prepares the admission letters' PDFs
   if(ok)selectedApps.clear();await ctx.load();ctx.render(true);
   toast(ok+' completed, '+failures.length+' unsuccessful'+(failures.length?'. Open details for reasons.':''),!!failures.length);
   if(failures.length){const m=modal('<h3>Batch action report</h3><p>'+ok+' succeeded; '+failures.length+' failed.</p><ul class="act">'+failures.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul><button class="btn g" id="closeReport">Close</button>');m.querySelector('#closeReport').onclick=()=>m.remove();}
  }
  function wire(M){
    if(mode==='students'){const had=JSON.stringify(INFO);figures().then(ok=>{if(ok&&JSON.stringify(INFO)!==had&&M.querySelector('.sc-students')&&!document.querySelector('.mdl')&&document.activeElement?.id!=='fq')ctx.render(true)}).catch(()=>{})}
    if(mode==='apps'&&isAdmin)Promise.resolve(sb.rpc('applicants_clearing')).then(r=>{if(r.error||!r.data)return;CLEAR=r.data;
     M.querySelectorAll('[data-clear]').forEach(e=>e.textContent=clearing({id:e.dataset.clear}));const n=M.querySelector('#clearNote');if(n){n.innerHTML=clearNote();n.querySelector('#clearSet').onclick=()=>ctx.go('records')}
     // Photos of deleted records leave the file store as soon as an administrator opens this list.
     if(CLEAR.files&&!swept){swept=true;Promise.resolve(api('admin-delete',{kind:'files',reason:'Not admitted records'})).catch(()=>{})}}).catch(()=>{});
    // The reasons are office notes, kept apart from the application so that students never receive them.
    if(archived())Promise.resolve(sb.from('application_archive_notes').select('application_id,reason')).then(r=>(r.data||[]).forEach(n=>{const e=M.querySelector(`[data-why="${n.application_id}"]`);if(e&&n.reason)e.textContent=n.reason})).catch(()=>{});
    M.querySelectorAll('[data-restore]').forEach(b=>b.onclick=e=>{e.stopPropagation();restore(b.dataset.restore,b)});M.querySelectorAll('[data-record]').forEach(b=>b.onclick=e=>{e.stopPropagation();ctx.record(b.dataset.record)});
    if(M.querySelector('#addOne'))M.querySelector('#addOne').onclick=()=>ctx.go('addStudent');
    M.querySelector('#fToggle').onclick=e=>{F.open=!F.open;M.querySelector('#fBox').classList.toggle('open',F.open);e.currentTarget.setAttribute('aria-expanded',F.open)};
    M.querySelectorAll('tr.cl').forEach(r=>r.onclick=()=>openApp(r.dataset.id));
    M.querySelectorAll('[data-app-select]').forEach(c=>c.addEventListener('click',e=>{e.stopPropagation();c.checked?selectedApps.add(c.dataset.appSelect):selectedApps.delete(c.dataset.appSelect);if(!M.querySelector('#runBulk'))return;M.querySelector('#selectedCount').textContent=selectedApps.size+' selected';M.querySelector('#runBulk').disabled=!selectedApps.size;M.querySelector('.bulk-panel').classList.toggle('has-sel',!!selectedApps.size)}));if(M.querySelector('#allApps')){M.querySelector('#allApps').onchange=e=>{filtered().forEach(a=>e.target.checked?selectedApps.add(a.id):selectedApps.delete(a.id));M.querySelectorAll('[data-app-select]').forEach(c=>c.checked=selectedApps.has(c.dataset.appSelect));M.querySelector('#selectedCount').textContent=selectedApps.size+' selected';M.querySelector('#runBulk').disabled=!selectedApps.size;M.querySelector('.bulk-panel').classList.toggle('has-sel',!!selectedApps.size)};M.querySelector('#runBulk').onclick=()=>runBulkApplications(M);}M.querySelectorAll('[data-perm-del]').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();delDialog('application',b.dataset.permDel)}));M.querySelector('#fq').oninput=e=>{F.q=e.target.value;clearTimeout(timer);timer=setTimeout(()=>{if(!M.querySelector('#fq'))return;ctx.render(true);const i=M.querySelector('#fq');i.focus();i.setSelectionRange(99,99)},200)};
     M.querySelector('#fs').onchange=e=>{F.st=e.target.value;ctx.render()};M.querySelector('#fi').onchange=e=>{F.intake=e.target.value;ctx.render()};M.querySelector('#fc').onchange=e=>{F.course=e.target.value;ctx.render()};M.querySelector('#slOpen')?.addEventListener('click',()=>ctx.studentList.open({intake:F.intake,course:F.course}))
  }
  const filterBy=(status,course='',m='apps')=>{Object.assign(BOTH[m],blank(),{st:status,course,open:!!(status||course)})}; // from a Home card, or a registrar's start page
 return{view,wire,filterBy,find:(q,m='apps')=>{BOTH[m].q=q}};
 }
 window.AHAdminApplications={make};
})();
