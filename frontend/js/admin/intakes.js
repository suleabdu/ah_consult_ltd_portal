/* Admin dashboard: Start dates (intakes) page. Moved out of pages/admin-dashboard.js in V20.2.3.
   The dashboard passes everything the page needs in ctx. Staff with intake write access create an
   intake, change its opening and closing dates, close it now or reopen it; row-level security on the
   intakes table enforces the same permission. */
(function () {
 'use strict';
 function make(ctx){
 const {sb,D,L,esc,day,live,intakeState,dateIso,toast,can}=ctx,load=ctx.load,render=ctx.render;
 const count=id=>{const n=live().filter(a=>a.intake_id===id).length,word=L.people.toLowerCase();return n+' '+(n===1?word.replace(/s$/,''):word)};
 function view(){const w=can('intake'),rows=D.intakes.map(i=>{const s=intakeState(i);return`<div class="panel" data-i="${i.id}"><div class="row" style="margin:0;align-items:center"><b>${esc(i.label)}</b><span class="pill ${s[0]}">${s[1]}</span><span class="sp"></span><small>${count(i.id)}</small></div>
  <div class="grid" style="margin-top:10px"><label>Opens<input class="in" type="date" data-f="o" value="${day(i.opens_at)}" ${w?'':'disabled'}></label><label>Closes<input class="in" type="date" data-f="c" value="${day(i.closes_at)}" ${w?'':'disabled'}></label></div>
  ${w?`<div class="row"><button class="btn s" data-ia="save">Save dates</button>${s[1]==='Closed'?'<button class="btn s g" data-ia="open">Reopen</button>':'<button class="btn s r" data-ia="close">Close now</button>'}</div>`:''}</div>`}).join('');
  return`<h1>Start dates (intakes)</h1><p class="sub">A ${L.intake.toLowerCase()} accepts new applications only between its opening and closing dates.${w?'':' You have read-only access.'}</p>${w?`<div class="panel"><h3>Create ${L.intake.toLowerCase()}</h3><div class="grid"><input class="in" id="nl" placeholder="e.g. January 2027 Intake"><label>Opens<input class="in" type="date" id="no"></label><label>Closes<input class="in" type="date" id="nc"></label></div><div class="row"><button class="btn" id="addI">Create ${L.intake.toLowerCase()}</button></div></div>`:''}${rows||'<p class="sub">No intakes yet.</p>'}`}
 function wire(M){
  if(!can('intake'))return;M.querySelector('#addI').onclick=async()=>{const l=M.querySelector('#nl').value.trim(),o=M.querySelector('#no').value,c=M.querySelector('#nc').value;if(!l||!o||!c)return toast('Enter a name, opening date and closing date.',1);if(c<o)return toast('The closing date must be after the opening date.',1);
    const d=new Date(o),r=await sb.from('intakes').insert({label:l,year:d.getFullYear(),month:d.getMonth()+1,opens_at:dateIso(o),closes_at:dateIso(c,1),is_active:true});if(r.error)return toast(r.error.message,1);toast('Created.');await load();render()};
   M.querySelectorAll('[data-ia]').forEach(b=>b.onclick=async()=>{const box=b.closest('[data-i]'),id=box.dataset.i,o=box.querySelector('[data-f=o]').value,c=box.querySelector('[data-f=c]').value,k=b.dataset.ia;let patch;
    if(k==='close'){if(!confirm('Close this intake now? New applications will be blocked immediately.'))return;patch={is_active:false,closes_at:new Date().toISOString()}}
    else if(k==='open'){if(!c||new Date(dateIso(c,1))<new Date())return toast('Set a closing date in the future first, then reopen.',1);patch={is_active:true,closes_at:dateIso(c,1),opens_at:dateIso(o)}}
    else patch={opens_at:dateIso(o),closes_at:dateIso(c,1)};const r=await sb.from('intakes').update(patch).eq('id',id);if(r.error)return toast(r.error.message,1);toast('Saved.');await load();render()})
 }
 return {view,wire};
 }
 window.AHAdminIntakes={make};
})();
