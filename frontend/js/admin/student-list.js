/* Admin dashboard (V20.27): download the student list as an Excel file.
   admin_student_list returns the list and writes the activity log entry in the same step, so no download goes unrecorded.
   Administrators, registrars and academic coordinators only; the database checks the role again. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,D,me,esc,stat,toast,modal}=ctx,may=['administrator','registrar','academic'].includes(me.role);
  const when=x=>new Date(x).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}),date=x=>x?new Date(x).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}):'';
  const answer=x=>window.AHQuestions?window.AHQuestions.text(x):[].concat(x.value).join(', ');
  // The sheet, and a second sheet that says who took it, when and why.
  function sheet(r,o){
   const all=o.scope==='all',cols=[['Student ID',x=>x.student_id],['Name',x=>x.name],['Gender',x=>x.gender],...(o.contacts?[['Email',x=>x.email],['Phone',x=>x.phone]]:[]),['Start date',x=>x.intake],['Courses',x=>x.courses]];
   if(all)cols.push(['Status',x=>{const a=D.apps.find(y=>y.id===x.id);return a?stat(a)[1]:x.status}],['Started',x=>date(x.started)]);else cols.push(['Admitted',x=>date(x.decided)]);
   if(r.rows.some(x=>'owed'in x))cols.push(['Fee (₦)',x=>x.fee],['Still owed (₦)',x=>x.owed]);
   if(all){['occupation','education','laptop','battery','skills'].forEach(k=>cols.push([k[0].toUpperCase()+k.slice(1),x=>x.form?.[k]]));
    const extra=new Map();r.rows.forEach(x=>(x.answers||[]).forEach(q=>{if(!extra.has(q.id))extra.set(q.id,q.label)}));extra.forEach((label,id)=>cols.push([label,x=>{const q=(x.answers||[]).find(y=>y.id===id);return q?answer(q):''}]))}
   return{heads:cols.map(c=>c[0]),rows:r.rows.map(x=>cols.map(c=>c[1](x)??'')),about:[all?'Applications':'Registered students','',`Downloaded by: ${r.by}`,`Date: ${when(r.at)}`,`Reason: ${r.reason}`,`Start date: ${r.intake}`,`Course: ${r.course}`,`Records: ${r.rows.length}`,`Activity log record: ${r.record}`,'','This file holds personal details. Share it only with people who need it, and delete it when you have finished.']};
  }
  async function recent(box){const r=await sb.rpc('student_list_downloads',{p_limit:10});if(!box.isConnected)return;const l=r.data||[];
   box.innerHTML=r.error?'<p class="sub">This list could not be loaded.</p>':l.length?`<ul class="sl-log">${l.map(x=>`<li><b>${esc(x.actor_name||'Staff')}</b> <span>${esc(when(x.created_at))}</span><p>${esc(x.target)}</p><small>${esc(x.note)}</small></li>`).join('')}</ul>`:'<p class="sub">Nobody has downloaded the list yet.</p>'}
  function open(pre={}){
   const opt=(v,t,on)=>`<option value="${esc(v)}" ${on?'selected':''}>${esc(t)}</option>`;
   const m=modal(`<h3>Download student list</h3><p class="sub">Your name, the time, your choices and your reason are kept in the activity log.</p>
    <div class="st-grid"><label class="st-f">List<select class="in" id="slScope">${opt('registered','Registered students')}${opt('all','All applications')}</select></label>
    <label class="st-f">Start date<select class="in" id="slIntake">${opt('','All')}${D.intakes.map(i=>opt(i.id,i.label,i.id===pre.intake)).join('')}</select></label>
    <label class="st-f">Course<select class="in" id="slCourse">${opt('','All')}${D.courses.map(c=>opt(c.code,c.name+' ('+c.category+')',c.code===pre.course)).join('')}</select></label>
    <label class="st-f">Reason<input class="in" id="slWhy" maxlength="300" placeholder="e.g. Class list for January"></label></div>
    <label class="st-admit"><input type="checkbox" id="slContacts"> <span><b>Include email and phone</b><small>Tick only if you need to contact the students.</small></span></label>
    <p class="st-err" role="alert" tabindex="-1" hidden></p><div class="row"><button type="button" class="btn" id="slGo">Download Excel file</button><button type="button" class="btn g" id="slNo">Close</button></div>
    <h4 class="sl-h">Recent downloads</h4><div id="slLog" aria-live="polite"><p class="sub">Loading…</p></div>`);
   m.classList.add('st-mdl');const q=s=>m.querySelector(s),go=q('#slGo'),err=q('.st-err'),say=t=>{err.textContent=t;err.hidden=!t};q('#slNo').onclick=()=>m.remove();recent(q('#slLog'));
   go.onclick=async()=>{const o={scope:q('#slScope').value,contacts:q('#slContacts').checked},why=q('#slWhy').value.trim();if(why.length<5){say('Say why you need the list (at least 5 characters).');q('#slWhy').focus();return}
    say('');go.disabled=true;go.textContent='Preparing…';
    try{const r=await sb.rpc('admin_student_list',{p_scope:o.scope,p_intake:q('#slIntake').value||null,p_course:q('#slCourse').value||null,p_contacts:o.contacts,p_reason:why});if(r.error)throw r.error;
     const s=sheet(r.data,o);window.AHResultsSheet.table((o.scope==='all'?'Applications-':'Students-')+new Date().toISOString().slice(0,10)+'.xlsx',s);toast(`${r.data.rows.length} record${r.data.rows.length===1?'':'s'} downloaded. This is in the activity log.`);recent(q('#slLog'));
    }catch(e){say(e.message||'The list could not be downloaded. Please try again.')}finally{go.disabled=false;go.textContent='Download Excel file'}};
  }
  return{may,open,sheet};
 }
 window.AHAdminStudentList={make};
})();
