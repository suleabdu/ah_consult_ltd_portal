/* Admin dashboard: Applications page (V20.2 split, twenty-second area). Search and filter, the details window
   with its payment and admission decisions, bulk actions on up to 25 records, archive and CSV export.
   admin_set_admission, admin_review_payment and admin-delete decide what is allowed; admitted students are protected. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,D,me,isAdmin,can,L,ROLES,esc,name,stat,pill,naira,day,live,submitted,tbl,trow,toast,modal,askNote,api,delDialog}=ctx;
  const F={q:'',st:'',intake:'',course:'',open:false},selectedApps=new Set();let timer=0; // search, filters and ticks are kept while the dashboard is open
  // After an admission approval: the new student ID becomes the first password of office-registered students, and their admission letter is prepared (migration 102).
  const activateStudents=()=>sb.functions.invoke('exam-portal',{body:{action:'activate_students'}}).catch(()=>null);
  const filtered=()=>live().filter(a=>{const q=F.q.toLowerCase(),hay=(name(a)+' '+(a.student_id||'')+' '+(a.profiles?.email||'')+' '+(a.profiles?.phone||'')+' '+a.pay_reference).toLowerCase();
   return(!q||hay.includes(q))&&(!F.st||(F.st==='To review'?toReview(a):F.st==='Payment confirmed'?a.status!=='pending_payment':F.st==='Admitted'?a.admission_decision==='approved':stat(a)[1]===F.st))&&(!F.intake||a.intake_id===F.intake)&&(!F.course||a.application_courses.some(x=>x.course_code===F.course))});
  const toReview=a=>['paid','submitted','under_review'].includes(a.status)&&(a.admission_decision||'pending')==='pending'; // as admin_action_center counts them
  const STS=['To review','Payment confirmed','Awaiting payment','Verify payment','Payment queried','Paid, form pending','Submitted','Under review','Admitted','Not admitted'];
  const view=()=>{const H=['Select','Name','Student ID','Courses','Intake','Total','Status','Date',...(isAdmin?['Actions']:[])];const rows=filtered().map(a=>trow(H,[`<input type="checkbox" class="app-check" data-app-select="${a.id}" aria-label="Select ${esc(name(a))}" ${selectedApps.has(a.id)?'checked':''}>`,`<b>${esc(name(a))}</b><br><small>${esc(a.profiles?.email||'')}</small>`,esc(a.student_id||'-'),`<span class="chips">${a.application_courses.map(x=>`<span>${esc(x.course_code)}</span>`).join('')}</span>`,esc(a.intakes?.label||''),naira(a.total_ngn),pill(a),day(a.created_at),...(isAdmin?[(a.admission_decision!=='approved' ?`<button type="button" class="btn s r" data-perm-del="${a.id}" aria-label="Permanently delete non-admitted application for ${esc(name(a))}">Delete…</button>`:`<span class="retention-hint">Protected</span>` )]:[])],`class="cl" data-id="${a.id}"`));
   return`<h1>${L.people}</h1><p class="sub">Search, filter and open any ${L.person.toLowerCase()} to review.</p>${ctx.mayOpen?.('addStudent')||ctx.studentList?.may?`<div class="row st-new">${ctx.mayOpen?.('addStudent')?'<button type="button" class="btn" id="addOne">+ Add a student</button>':''}${ctx.studentList?.may?'<button type="button" class="btn g" id="slOpen">Download student list</button>':''}</div>`:''}<div class="tools"><input id="fq" placeholder="Search name, ID, email, phone or reference" value="${esc(F.q)}">
   <button type="button" class="btn g f-toggle" id="fToggle" aria-expanded="${F.open}" aria-controls="fBox">Filters${[F.st,F.intake,F.course].filter(Boolean).length?` (${[F.st,F.intake,F.course].filter(Boolean).length} on)`:''}</button><div class="f-box ${F.open?'open':''}" id="fBox"><select id="fs" aria-label="Filter by status"><option value="">All statuses</option>${STS.map(s=>`<option ${F.st===s?'selected':''}>${s}</option>`).join('')}</select><select id="fi" aria-label="Filter by start date"><option value="">All ${L.intakes.toLowerCase()}</option>${D.intakes.map(i=>`<option value="${i.id}" ${F.intake===i.id?'selected':''}>${esc(i.label)}</option>`).join('')}</select>
   <select id="fc" aria-label="Filter by course"><option value="">All ${L.courses.toLowerCase()}</option>${D.courses.map(c=>`<option value="${c.code}" ${F.course===c.code?'selected':''}>${esc(c.name)} (${esc(c.category)})</option>`).join('')}</select></div></div>
   <div class="panel bulk-panel ${selectedApps.size?'has-sel':''}" aria-label="Bulk application actions"><div class="row" style="align-items:center;margin:0">
   <label><input type="checkbox" id="allApps" aria-label="Select all visible applications"> Select all visible</label><b id="selectedCount">${selectedApps.size} selected</b>
   <select class="sel bulk-do" id="bulkAction" aria-label="Bulk action"><option value="">Choose action…</option>${can('adm')?'<option value="approved">Admit</option><option value="rejected">Reject</option><option value="letter">Issue admission letters</option>':''}${me.role==='registrar'?'<option value="results">Issue registrar-approved results</option><option value="transcript">Issue registrar-approved final transcripts</option><option value="certificate">Issue registrar-approved certificates</option>':''}${isAdmin?'<option value="delete">Permanently delete non-admitted</option>':''}</select>
   <button type="button" class="btn bulk-do" id="runBulk" ${selectedApps.size?'':'disabled'}>Apply to selected</button></div>
   <p class="sub bulk-do" style="margin:8px 0 0">Up to 25 records per action. Admission and grades are checked by the database. Deletions keep financial transactions and are blocked for admitted/issued records.</p></div>
   <p class="sub" id="cnt">${filtered().length} shown</p>${tbl(H,rows,'short-cards sc-apps')}`};
  // What the office can do for an existing student. The database checks each one again.
  const photoOpen=a=>a.photo_change_until&&new Date(a.photo_change_until)>new Date();
  const office=a=>{const add=a.admission_decision==='approved'&&!a.admin_archived_at&&['administrator','registrar','academic'].includes(me.role),pic=can('adm')&&submitted(a)&&a.passport_path;
   return add||pic?`<div class="row">${add?'<button type="button" class="btn s" id="addCourse">Add a course</button>':''}${pic?`<button type="button" class="btn s g" id="newPhoto">${photoOpen(a)?'Stop the photo change':'Allow a new photo'}</button>`:''}</div>${pic&&photoOpen(a)?`<p class="sub">The student can replace the photo until ${esc(new Date(a.photo_change_until).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}))}.</p>`:''}`:''};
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
   ${can('del')?`<div class="row" style="margin-top:18px;padding-top:12px;border-top:1px dashed #e5e7eb"><button class="btn s g" id="archiveApp">Archive from active queue</button>${a.admission_decision!=='approved'?'<button class="btn s r" id="dx">Permanently delete&hellip;</button>':''}</div>`:''}`);
   if(m.querySelector('#addCourse'))m.querySelector('#addCourse').onclick=()=>{m.remove();ctx.addCourse(a)};
   if(m.querySelector('#newPhoto'))m.querySelector('#newPhoto').onclick=async e=>{const on=!photoOpen(a);e.target.disabled=true;const r=await sb.rpc('admin_allow_photo',{p_application:id,p_allow:on});if(r.error){e.target.disabled=false;return toast(r.error.message,1)}m.remove();toast(on?'The student can add a new photo in the next 14 days.':'The photo is fixed again.');await ctx.load();ctx.render()};
   m.querySelector('#cl').onclick=()=>m.remove();if(m.querySelector('#archiveApp'))m.querySelector('#archiveApp').onclick=async()=>{const why=prompt('Archive reason (at least 5 characters). The application will disappear from the active queue, but records will be preserved.');if(why===null)return;if(why.trim().length<5)return toast('Enter a reason of at least 5 characters.',1);const b=m.querySelector('#archiveApp');b.disabled=true;const rr=await sb.rpc('admin_archive_application',{p_application:id,p_reason:why.trim()});if(rr.error){b.disabled=false;return toast(rr.error.message,1)}m.remove();toast('Application archived. You can restore it under Students → Application archives.');await ctx.load();ctx.render()};if(m.querySelector('#dx'))m.querySelector('#dx').onclick=()=>{m.remove();delDialog('application',id)};
   m.querySelectorAll('[data-x]').forEach(b=>b.onclick=async()=>{const note=(m.querySelector('#nt')?.value||'').trim(),d=b.dataset.d;
    if((d==='rejected'||d==='query')&&!note)return toast('Please write a note explaining the decision.',1);b.disabled=true;
    const r=b.dataset.x==='pay'?await sb.rpc('admin_review_payment',{p_app:id,p_decision:d,p_note:note||null}):await sb.rpc('admin_set_admission',{p_app:id,p_decision:d,p_note:note||null});
    if(r.error){b.disabled=false;return toast(r.error.message,1)}if(b.dataset.x!=='pay'&&d==='approved')await activateStudents();toast('Saved.');m.remove();await ctx.load();ctx.render()})}
  const answer=x=>window.AHQuestions?window.AHQuestions.text(x):[].concat(x.value).join(', ');
  async function runBulkApplications(M){
   const ids=[...selectedApps];if(!ids.length)return toast('Select at least one application.',1);
   if(ids.length>25)return toast('For safety, select no more than 25 applications per batch.',1);
   const action=M.querySelector('#bulkAction').value;if(!action)return toast('Choose an action.',1);
   const batch=ids.map(id=>D.apps.find(a=>a.id===id)).filter(Boolean);
   if(action==='delete'&&batch.some(a=>a.admission_decision==='approved'))return toast('Remove admitted students from selection. They are protected.',1);
   const verb={approved:'admit',rejected:'reject',letter:'generate admission document for',results:'issue published result statement for',transcript:'issue published transcript for',delete:'permanently delete'}[action];
   const shown=new Set(filtered().map(a=>a.id)),hidden=batch.filter(a=>!shown.has(a.id)).length;
   if(!confirm(`You are about to ${verb} ${batch.length} application(s). ${hidden?hidden+' of them are not in the list you see now, because of the search or filters. ':''}Confirm your selection.`))return;
   let note=null;
   if(action==='rejected'||action==='delete'){
    note=await askNote('Reason for '+verb,'Give a reason to record in the audit history','Continue');
    if(note===null)return;
    if(!note)return toast('Please write a reason.',1);
    if(action==='delete'&&note.length<10)return toast('A written reason of at least 10 characters is required for deletion.',1);
   }
   if(action==='delete'&&prompt('To confirm irreversible bulk deletion, type DELETE '+batch.length) !== 'DELETE '+batch.length)return toast('Confirmation cancelled.',1);
   const button=M.querySelector('#runBulk');button.disabled=true;button.textContent='Processing…';let ok=0;const failures=[];
   if(action==='transcript'||action==='results'||action==='certificate'){
    const rr=await sb.rpc(action==='results'?'admin_issue_result_statements':action==='certificate'?'admin_issue_certificates':'admin_issue_academic_records',{p_applications:ids});
    if(rr.error)failures.push(rr.error.message);else{ok=(rr.data?.issued||[]).length;(rr.data?.skipped||[]).forEach(x=>failures.push(String(x.id).slice(0,8)+': '+x.reason))}
   }else for(const a of batch){try{
     if(action==='delete')await api('admin-delete',{kind:'application',id:a.id,confirm:a.student_id||a.pay_reference||String(a.id).slice(0,8).toUpperCase(),reason:note});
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
    if(M.querySelector('#addOne'))M.querySelector('#addOne').onclick=()=>ctx.go('addStudent');
    M.querySelector('#fToggle').onclick=e=>{F.open=!F.open;M.querySelector('#fBox').classList.toggle('open',F.open);e.currentTarget.setAttribute('aria-expanded',F.open)};
    M.querySelectorAll('tr.cl').forEach(r=>r.onclick=()=>openApp(r.dataset.id));
    M.querySelectorAll('[data-app-select]').forEach(c=>c.addEventListener('click',e=>{e.stopPropagation();c.checked?selectedApps.add(c.dataset.appSelect):selectedApps.delete(c.dataset.appSelect);M.querySelector('#selectedCount').textContent=selectedApps.size+' selected';M.querySelector('#runBulk').disabled=!selectedApps.size;M.querySelector('.bulk-panel').classList.toggle('has-sel',!!selectedApps.size)}));M.querySelector('#allApps').onchange=e=>{filtered().forEach(a=>e.target.checked?selectedApps.add(a.id):selectedApps.delete(a.id));M.querySelectorAll('[data-app-select]').forEach(c=>c.checked=selectedApps.has(c.dataset.appSelect));M.querySelector('#selectedCount').textContent=selectedApps.size+' selected';M.querySelector('#runBulk').disabled=!selectedApps.size;M.querySelector('.bulk-panel').classList.toggle('has-sel',!!selectedApps.size)};M.querySelector('#runBulk').onclick=()=>runBulkApplications(M);M.querySelectorAll('[data-perm-del]').forEach(b=>b.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();delDialog('application',b.dataset.permDel)}));M.querySelector('#fq').oninput=e=>{F.q=e.target.value;clearTimeout(timer);timer=setTimeout(()=>{if(!M.querySelector('#fq'))return;ctx.render(true);const i=M.querySelector('#fq');i.focus();i.setSelectionRange(99,99)},200)};
     M.querySelector('#fs').onchange=e=>{F.st=e.target.value;ctx.render()};M.querySelector('#fi').onchange=e=>{F.intake=e.target.value;ctx.render()};M.querySelector('#fc').onchange=e=>{F.course=e.target.value;ctx.render()};M.querySelector('#slOpen')?.addEventListener('click',()=>ctx.studentList.open({intake:F.intake,course:F.course}))
  }
  const filterBy=(status,course='')=>{Object.assign(F,{q:'',st:status,intake:'',course});F.open=!!(status||course)}; // from a Home card, or a registrar's start page
  return{view,wire,filterBy,find:q=>{F.q=q}};
 }
 window.AHAdminApplications={make};
})();
