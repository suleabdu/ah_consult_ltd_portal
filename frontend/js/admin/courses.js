/* Admin dashboard: Courses page, the governed course catalogue (migration 042).
   Moved out of pages/admin-dashboard.js in V20.2.2. The dashboard passes everything the page needs in ctx.
   Authorized officers save drafts (ahct_course_create / ahct_course_update_draft); an independent
   administrator approves or rejects (ahct_course_review), then publishes or retires; administrators
   confirm Full Package eligibility (ahct_course_package). The database enforces every rule. */
(function () {
 'use strict';
 function make(ctx){
 const {sb,D,me,isAdmin,esc,naira,tbl,trow,toast,modal,askNote,can}=ctx,load=ctx.load,render=ctx.render;
 const CATEGORY_LEVELS=[['Beginner','1'],['Intermediate','2'],['Professional','3']];
 function view(){
  const allowed=can('course');
  const rows=D.courses.slice().sort((a,b)=>String(a.name).localeCompare(String(b.name))||String(a.category).localeCompare(String(b.category))).map(c=>{
    const st=c.workflow_status|| (c.is_active?'published':'retired'),approved=st==='approved',draft=st==='draft',published=st==='published'&&c.is_active;
    return trow(['Code','Course','Level / fee','Status','Full Package','Actions'],[
      `<strong>${esc(c.code)}</strong>`,`<b>${esc(c.name)}</b>`,`<span>${esc(c.category)}</span><br><small>${naira(c.fee_ngn)}</small>`,
      `<span class="pill ${published?'ok':draft?'wait':approved?'info':'none'}">${esc(st)}</span>`,
      published?`<label class="chk" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-pkg="${esc(c.code)}" ${c.in_full_package?'checked':''} ${!isAdmin?'disabled':''}> Included</label>${c.package_requested&&!c.in_full_package?'<small>Requested — awaiting admin confirmation</small>':''}`:(c.package_requested?'Requested — admin must confirm after publishing':'Not requested'),
      `${allowed&&['draft','rejected'].includes(st)&&c.created_by===me.id?`<button class="btn s g" data-course-action="edit" data-code="${esc(c.code)}">Edit draft</button>`:''}${isAdmin?`${draft&&c.created_by!==me.id?`<button class="btn s" data-course-action="approve" data-code="${esc(c.code)}">Approve</button> <button class="btn s r" data-course-action="reject" data-code="${esc(c.code)}">Reject</button>`:''}${approved?`<button class="btn s" data-course-action="publish" data-code="${esc(c.code)}">Publish</button>`:''}${published?`<button class="btn s g" data-course-action="retire" data-code="${esc(c.code)}">Retire</button>`:''}`:''}`
    ]);
  });
  return `<h1>Courses</h1><p class="sub">Courses on record, their fees and status.</p>${allowed?'<button type="button" class="btn" id="regOpen">Register new course</button>':''}
    <div class="panel"><h3>Registered courses (${rows.length})</h3>${tbl(['Code','Course','Level / fee','Status','Full Package','Actions'],rows,'short-cards sc-courses')}</div>${allowed?`<details class="panel reg-course" id="regCourse"><summary>Register new course (draft)</summary><p class="sub">New codes have one to four letters followed by <b>1</b> Beginner, <b>2</b> Intermediate or <b>3</b> Professional (example: ACAD1, ACAD2, ACAD3). A separate administrator approves and publishes courses. Historic course codes remain unchanged.</p><div class="grid">
  <label>Course name<input id="courseName" class="in" maxlength="120" placeholder="e.g. Architectural Design"></label>
  <label>Code letters (max 4)<input id="courseLetters" class="in" maxlength="4" pattern="[A-Za-z]{1,4}" autocomplete="off" placeholder="e.g. ARCD"></label>
  <label>Category<select id="courseLevel" class="in">${CATEGORY_LEVELS.map(([c])=>`<option value="${c}">${c}</option>`).join('')}</select></label>
  <label class="chk" style="align-self:center"><input type="checkbox" id="courseAll"> Apply to all three categories</label></div>
  <div class="grid" id="courseFees">${CATEGORY_LEVELS.map(([c,n])=>`<label data-fee-level="${c}">${c} fee (NGN)<input class="in" type="number" id="fee${n}" min="1" max="99999999" step="1" placeholder="Enter fee"></label>`).join('')}</div>
  <label class="chk"><input type="checkbox" id="coursePackage"> Request Full Package inclusion (administrator must confirm separately after publication)</label>
  <p id="coursePreview" class="sub" role="status">Code preview: ACAD1</p>
  <button class="btn" id="courseCreate">Save course draft</button></details>`:''}${allowed?'<div id="courseDetailsHost"></div>':''}`;
 };
 function wire(M){
  const cdHost=M.querySelector('#courseDetailsHost');if(cdHost&&window.AHCourseEditor)sb.from('packages').select('*').then(r=>window.AHCourseEditor.mount(cdHost,{sb,toast,courses:D.courses,packages:r.data||[]}));
  const name=M.querySelector('#courseName'),letters=M.querySelector('#courseLetters'),level=M.querySelector('#courseLevel'),all=M.querySelector('#courseAll');
  if(name){
    M.querySelector('#regOpen').onclick=()=>{const box=M.querySelector('#regCourse');box.open=true;box.scrollIntoView({block:'start'});name.focus({preventScroll:true})};
    const preview=()=>{letters.value=letters.value.toUpperCase().replace(/[^A-Z]/g,'').slice(0,4);const val=letters.value||'XXXX';
      M.querySelector('#coursePreview').textContent='Code preview: '+(all.checked?CATEGORY_LEVELS.map(([c,n])=>val+n).join(' · '):val+CATEGORY_LEVELS.find(([c])=>c===level.value)[1]);
      M.querySelectorAll('[data-fee-level]').forEach(x=>x.hidden=!all.checked&&x.dataset.feeLevel!==level.value);
    };
    [letters,level,all].forEach(x=>x.addEventListener('input',preview));preview();
    M.querySelector('#courseCreate').onclick=async e=>{
      const fees={};CATEGORY_LEVELS.forEach(([c,n])=>{const input=M.querySelector('#fee'+n);if(all.checked||c===level.value)fees[c]=String(input.value).trim()});
      if(name.value.trim().length<3||name.value.trim().length>120||!/^[A-Z]{1,4}$/.test(letters.value))return toast('Enter a course name and up to 4 letters.',1);
      if(Object.values(fees).some(x=>!/^\d{1,8}$/.test(x)||+x<1))return toast('Enter a valid positive fee for each selected category.',1);
      e.target.disabled=true;
      const r=await sb.rpc('ahct_course_create',{p_name:name.value.trim(),p_letters:letters.value,p_category:level.value,p_all_categories:all.checked,p_fees:fees,p_full_package:M.querySelector('#coursePackage').checked});
      e.target.disabled=false;if(r.error)return toast(r.error.message,1);toast('Draft saved: '+(r.data||[]).join(', ')+'. An independent administrator must approve and publish it; package inclusion needs separate confirmation.');await load();render(true);
    };
  }
  M.querySelectorAll('[data-pkg]').forEach(x=>x.onchange=async()=>{
    const value=x.checked;x.disabled=true;const r=await sb.rpc('ahct_course_package',{p_code:x.dataset.pkg,p_include:value});
    if(r.error){x.checked=!value;toast(r.error.message,1)}else{toast('Full Package eligibility updated.');await load();render(true)}x.disabled=false;
  });
  M.querySelectorAll('[data-course-action]').forEach(b=>b.onclick=async()=>{
    const action=b.dataset.courseAction,code=b.dataset.code;
    if(action==='edit'){
      const item=D.courses.find(c=>c.code===code);if(!item)return;
      const m=modal(`<h3>Edit draft — ${esc(item.code)}</h3><p class="sub">The allocated code and category cannot change. Rejected courses return to Draft for a fresh independent review.</p><label>Course name<input id="cdName" class="in" value="${esc(item.name)}" maxlength="120"></label><label>Fee (NGN)<input id="cdFee" class="in" type="number" min="1" max="99999999" value="${Number(item.fee_ngn)||0}"></label><label><input type="checkbox" id="cdPackage" ${item.package_requested?'checked':''}> Request Full Package inclusion</label><div class="row"><button class="btn" id="cdSave">Save draft</button><button class="btn g" id="cdCancel">Cancel</button></div>`);
      m.querySelector('#cdCancel').onclick=()=>m.remove();
      m.querySelector('#cdSave').onclick=async e=>{
        const n=m.querySelector('#cdName').value.trim(),fee=Number(m.querySelector('#cdFee').value);
        if(n.length<3||n.length>120||!Number.isInteger(fee)||fee<1||fee>99999999)return toast('Enter a valid course name and fee.',1);
        e.target.disabled=true;const r=await sb.rpc('ahct_course_update_draft',{p_code:code,p_name:n,p_fee:fee,p_full_package:m.querySelector('#cdPackage').checked});
        if(r.error){e.target.disabled=false;return toast(r.error.message,1)}m.remove();toast('Draft updated for independent review.');await load();render(true);
      };return;
    }
    const question={approve:'Approve course '+code+'?',publish:'Publish '+code+' for new student applications?',retire:'Retire '+code+'? Existing student records remain unchanged.',reject:'Reject course '+code+'?'}[action];
    if(!confirm(question))return;
    let note=null;if(action==='reject'){note=await askNote('Reject '+code,'Give the officer an explanation (minimum 8 characters)','Reject course');if(note===null)return;}
    b.disabled=true;const r=action==='approve'||action==='reject'?await sb.rpc('ahct_course_review',{p_codes:[code],p_approve:action==='approve',p_note:note}):action==='publish'?await sb.rpc('ahct_course_publish',{p_codes:[code]}):await sb.rpc('ahct_course_retire',{p_code:code});
    b.disabled=false;if(r.error)return toast(r.error.message,1);toast('Course '+action+' successful.');await load();render(true);
  });
 }
 return {view,wire};
 }
 window.AHAdminCourses={make};
})();
