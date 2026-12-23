/* Admin dashboard: Application questions page (V20.5, migration 094).
   Administrators and registrars reword the protected questions, add their own, keep a draft and publish it.
   The database makes the same permission and content checks. Applicants see only the published version, and each
   application keeps the wording it was asked. The dashboard passes everything the page needs in ctx. */
(function () {
 'use strict';
 const STEPS=[['about','About you'],['contact','Contact details'],['photo','Photo and account']];
 const CORE={about:[['surname','Surname'],['firstName','First name'],['otherNames','Other names'],['dob','Date of birth'],['gender','Gender']],contact:[['phone','WhatsApp number'],['state','State of residence'],['address','Home address']],photo:[['photo','Passport photograph'],['email','Email address']]};
 const TYPES=[['short','Short answer'],['long','Long answer'],['one','Choose one'],['many','Choose several'],['yesno','Yes or No'],['number','Number'],['date','Date']];
 const typeName=t=>(TYPES.find(x=>x[0]===t)||['',''])[1],copy=x=>JSON.parse(JSON.stringify(x)),blank=()=>({core:{},questions:[]});
 const COMFORT=5,MAX=20;
 function make(ctx){
 const {sb,D,esc,toast,modal}=ctx;
 let S=null,M=null;   // S: versions, def (being edited), seen (when the draft was last saved), dirty
 const when=d=>d?new Date(d).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'';
 const live=()=>S.versions.find(v=>v.status==='published'),draft=()=>S.versions.find(v=>v.status==='draft');
 function take(versions){const d=versions.find(v=>v.status==='draft'),p=versions.find(v=>v.status==='published');S={versions,def:copy((d||p||{definition:blank()}).definition),seen:d?d.updated_at:null,dirty:false};S.def.core=S.def.core||{};S.def.questions=S.def.questions||[]}
 const view=()=>'<h1>Application questions</h1><p class="sub">What applicants are asked when they apply. Changes stay private until you publish them.</p><div id="aqRoot"><p class="sub" role="status">Loading the questions…</p></div>';
 async function wire(main){M=main;if(S&&S.dirty)return draw();const r=await sb.rpc('application_form_admin'),box=root();if(!box)return;
  if(r.error){box.innerHTML='<div class="warnbox" role="alert">The questions could not be loaded: '+esc(r.error.message)+'</div><div class="row"><button type="button" class="btn g" id="aqAgain">Try again</button></div>';box.querySelector('#aqAgain').onclick=()=>wire(M);return}
  take((r.data||{}).versions||[]);draw()}
 const root=()=>M&&M.isConnected?M.querySelector('#aqRoot'):null;
 const who=q=>{const n=code=>{const c=D.courses.find(x=>x.code===code);return c?c.name+' ('+c.category+')':code},all=[...(q.categories||[]).map(c=>'all '+c+' courses'),...(q.courses||[]).map(n)];return all.length?'Only for '+all.join(', '):'Asked of everyone'};
 const mine=step=>S.def.questions.filter(q=>q.step===step);
 function coreRow(k,name){const c=S.def.core[k]||{};return `<li class="aqe-item"><div class="aqe-text"><b>${esc(c.label||name)}</b><small>Always asked${c.label&&c.label!==name?' · standard wording: '+esc(name):''}${c.help?'<br>'+esc(c.help):''}</small></div><div class="aqe-acts"><button type="button" class="btn s g" data-aq-core="${k}" aria-label="Edit wording: ${esc(name)}">Edit wording</button></div></li>`}
 function row(q,i,n){const l=esc(q.label);return `<li class="aqe-item${q.on===false?' off':''}" data-aq-id="${esc(q.id)}"><div class="aqe-text"><b>${l}</b><small>${typeName(q.type)} · ${q.required?'Must be answered':'Optional'} · ${esc(who(q))}${q.options&&q.options.length?'<br>Choices: '+esc(q.options.join(', ')):''}</small>${q.on===false?'<span class="pill none">Hidden from applicants</span>':'<span class="pill info">Added question</span>'}</div><div class="aqe-acts">
  <button type="button" class="btn s g" data-aq-do="up" aria-label="Move up: ${l}" ${i?'':'disabled'}>↑</button><button type="button" class="btn s g" data-aq-do="down" aria-label="Move down: ${l}" ${i<n-1?'':'disabled'}>↓</button><button type="button" class="btn s g" data-aq-do="edit" aria-label="Edit: ${l}">Edit</button><button type="button" class="btn s g" data-aq-do="hide" aria-label="${q.on===false?'Show':'Hide'}: ${l}">${q.on===false?'Show':'Hide'}</button><button type="button" class="btn s r" data-aq-do="remove" aria-label="Remove: ${l}">Remove</button></div></li>`}
 function draw(focus){const box=root();if(!box)return;const p=live(),d=draft(),on=S.def.questions.filter(q=>q.on!==false).length;
  const state=S.dirty?'<span class="pill wait">Not saved</span>':d?'<span class="pill wait">Draft, not published</span>':p?'<span class="pill ok">Live</span>':'<span class="pill none">Standard questions</span>';
  const said=(p?`Applicants see the version published ${esc(when(p.published_at))} by ${esc(p.updated_by_name||'Staff')}.`:'Applicants see the standard questions. Nothing has been published here yet.')+(d&&!S.dirty?` A draft was saved ${esc(when(d.updated_at))} by ${esc(d.updated_by_name||'Staff')}.`:'');
  const old=S.versions.filter(v=>v.status==='superseded');
  box.innerHTML=`<div class="panel aqe-state">${state}<p>${said}</p></div>
  ${on>COMFORT?`<div class="warnbox" role="status">You have ${on} added questions. Long forms lose applicants, so ${COMFORT} or fewer is best. Ask only what you need before admission.</div>`:''}
  ${STEPS.map(([k,name],i)=>{const list=mine(k);return `<section class="panel" aria-labelledby="aqh-${k}"><h2 class="aqe-h" id="aqh-${k}">Step ${i+2}. ${name}</h2><ul class="aqe-list">${CORE[k].map(c=>coreRow(...c)).join('')}${list.map((q,n)=>row(q,n,list.length)).join('')}</ul><div class="row"><button type="button" class="btn g" data-aq-add="${k}" aria-label="+ Add a question to ${name}">+ Add a question</button></div></section>`}).join('')}
  <p class="sub">Course choice, WhatsApp permission and password are also part of the form. They cannot be edited because admission, messages and sign-in depend on them.</p>
  ${old.length?`<details class="panel"><summary>Earlier versions (${old.length})</summary><ul class="aqe-list">${old.map(v=>`<li class="aqe-item"><div class="aqe-text"><b>Published ${esc(when(v.published_at))}</b><small>By ${esc(v.updated_by_name||'Staff')} · ${(v.definition.questions||[]).length} added question(s)</small></div><div class="aqe-acts"><button type="button" class="btn s g" data-aq-old="${v.id}">Use this version again</button></div></li>`).join('')}</ul></details>`:''}
  <div class="aqe-bar"><p role="status">${S.dirty?'You have changes that are not saved.':d?'Your draft is saved.':'No unpublished changes.'}</p><button type="button" class="btn g" data-aq-bar="preview">Preview</button>${S.dirty||d?`<button type="button" class="btn g" data-aq-bar="discard">Discard changes</button><button type="button" class="btn g" data-aq-bar="save" ${S.dirty?'':'disabled'}>Save draft</button><button type="button" class="btn" data-aq-bar="publish">Publish</button>`:''}</div>`;
  box.querySelectorAll('[data-aq-core]').forEach(b=>b.onclick=()=>editCore(b.dataset.aqCore));
  box.querySelectorAll('[data-aq-add]').forEach(b=>b.onclick=()=>{if(S.def.questions.length>=MAX)return toast('Keep to '+MAX+' questions or fewer. Remove one first.',1);editQuestion(null,b.dataset.aqAdd)});
  box.querySelectorAll('[data-aq-do]').forEach(b=>b.onclick=()=>act(b.closest('[data-aq-id]').dataset.aqId,b.dataset.aqDo));
  box.querySelectorAll('[data-aq-old]').forEach(b=>b.onclick=()=>{const v=S.versions.find(x=>String(x.id)===b.dataset.aqOld);if((S.dirty||draft())&&!confirm('Replace your unpublished changes with this earlier version?'))return;S.def=copy(v.definition);changed('[data-aq-bar=publish]');toast('Earlier version opened. Check it, then publish.')});
  const bar={preview,discard,save:()=>save(false),publish:()=>{if(confirm('Publish these questions? New applicants will see them straight away. Applications already started keep the questions they were asked.'))save(true)}};
  box.querySelectorAll('[data-aq-bar]').forEach(b=>b.onclick=()=>bar[b.dataset.aqBar]());
  if(focus){const f=box.querySelector(focus);if(f&&!f.disabled)f.focus()}}
 const changed=focus=>{S.dirty=true;draw(focus)};
 function act(id,what){const Q=S.def.questions,i=Q.findIndex(q=>q.id===id),q=Q[i],at=`[data-aq-id="${id}"] [data-aq-do=${what}]`;if(!q)return;
  if(what==='edit')return editQuestion(q);
  if(what==='hide'){q.on=q.on===false;return changed(at)}
  if(what==='remove'){if(!confirm('Remove “'+q.label+'”? Answers already given are kept on their applications.'))return;Q.splice(i,1);return changed(`[data-aq-add="${q.step}"]`)}
  const same=mine(q.step),n=same.indexOf(q),other=same[n+(what==='up'?-1:1)];if(!other)return;const j=Q.indexOf(other);Q[i]=other;Q[j]=q;changed(at)}
 // A dialog with its own message line; ok() returns an error message, or nothing when the change was taken.
 function dialog(title,inner,ok,button){const back=document.activeElement,m=modal(`<h3 style="margin:0" id="aqdT">${title}</h3><form class="aqe-form" novalidate>${inner}<p class="aqe-err" role="alert"></p><div class="row" style="margin:0"><button class="btn">${button}</button><button type="button" class="btn g" data-x>Cancel</button></div></form>`),box=m.firstElementChild,f=m.querySelector('form');
  box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-labelledby','aqdT');
  const shut=()=>{m.remove();if(back&&back.isConnected)back.focus()};m.querySelector('[data-x]').onclick=shut;m.addEventListener('keydown',e=>{if(e.key==='Escape')shut()});
  f.oninput=()=>{f.querySelector('.aqe-err').textContent=''};f.onsubmit=e=>{e.preventDefault();const bad=ok(f);if(bad)f.querySelector('.aqe-err').textContent=bad;else m.remove()};const first=f.querySelector('.in');if(first)first.focus();return f}
 function editCore(k){const name=Object.values(CORE).flat().find(x=>x[0]===k)[1],c=S.def.core[k]||{};
  dialog('Edit wording: '+esc(name),`<label>Question wording<input class="in" name="label" maxlength="80" value="${esc(c.label||'')}" placeholder="${esc(name)}"></label><label>Help text (optional)<textarea class="in" name="help" rows="2" maxlength="240">${esc(c.help||'')}</textarea></label><p class="sub" style="margin:0">Leave the wording empty to use “${esc(name)}”. This question is always asked, so keep its meaning the same.</p>`,
   f=>{const label=f.label.value.trim(),help=f.help.value.trim();if(label||help)S.def.core[k]={label,help};else delete S.def.core[k];changed(`[data-aq-core="${k}"]`)},'Keep wording')}
 const newId=()=>'q_'+Array.from(crypto.getRandomValues(new Uint8Array(8)),b=>(b%36).toString(36)).join('');
 function editQuestion(q,step){const v=q||{type:'short',label:'',help:'',options:[],step,required:false,categories:[],courses:[]},cats=[...new Set(D.courses.map(c=>c.category))].sort(),some=v.categories.length+v.courses.length>0;
  const f=dialog(q?'Edit question':'Add a question',`<label>Question<input class="in" name="label" maxlength="160" value="${esc(v.label)}" placeholder="e.g. How did you hear about us?"></label>
   <label>Type of answer<select class="in" name="type">${TYPES.map(([k,t])=>`<option value="${k}" ${v.type===k?'selected':''}>${t}</option>`).join('')}</select></label>
   <label data-opts>Choices, one on each line<textarea class="in" name="options" rows="4">${esc((v.options||[]).join('\n'))}</textarea></label>
   <label>Help text (optional)<input class="in" name="help" maxlength="240" value="${esc(v.help||'')}"></label>
   <label>Where it is asked<select class="in" name="step">${STEPS.map(([k,t])=>`<option value="${k}" ${v.step===k?'selected':''}>${t}</option>`).join('')}</select></label>
   <label class="aqe-tick"><input type="checkbox" name="required" ${v.required?'checked':''}> Applicants must answer this</label>
   <fieldset><legend>Who is asked</legend><label class="aqe-tick"><input type="radio" name="who" value="all" ${some?'':'checked'}> Everyone</label><label class="aqe-tick"><input type="radio" name="who" value="some" ${some?'checked':''}> Only people who choose certain courses</label>
   <div class="aqe-who" tabindex="0" role="group" aria-label="Courses">${cats.map(c=>`<label class="aqe-tick"><input type="checkbox" name="cat" value="${esc(c)}" ${v.categories.includes(c)?'checked':''}> <b>All ${esc(c)} courses</b></label>${D.courses.filter(x=>x.category===c).map(x=>`<label class="aqe-tick aqe-sub"><input type="checkbox" name="course" data-cat="${esc(c)}" value="${esc(x.code)}" ${v.courses.includes(x.code)?'checked':''}> ${esc(x.name)}</label>`).join('')}`).join('')}</div></fieldset>`,
   f=>{const type=f.type.value,options=type==='one'||type==='many'?[...new Set(f.options.value.split('\n').map(x=>x.trim().slice(0,80)).filter(Boolean))]:[],label=f.label.value.trim(),some=f.who.value==='some',ticked=n=>some?[...f.querySelectorAll(`[name=${n}]:checked`)]:[];
    if(!label)return 'Write the question first.';
    if(/\b(password|passcode|pin|cvv|otp|bvn|nin|card number|account number|passport number)\b/i.test(label))return 'For applicants’ safety, do not ask for passwords, bank details or identity numbers.';
    if((type==='one'||type==='many')&&(options.length<2||options.length>20))return 'Write between 2 and 20 choices, one on each line.';
    const categories=ticked('cat').map(x=>x.value),courses=ticked('course').filter(x=>!categories.includes(x.dataset.cat)).map(x=>x.value);
    if(some&&!categories.length&&!courses.length)return 'Tick at least one course, or choose Everyone.';
    const next={...v,id:q?q.id:newId(),type,label,help:f.help.value.trim(),options,step:f.step.value,required:f.required.checked,on:v.on!==false,categories,courses};
    if(q)S.def.questions[S.def.questions.indexOf(q)]=next;else S.def.questions.push(next);changed(`[data-aq-id="${next.id}"] [data-aq-do=edit]`)},q?'Keep changes':'Add question');
  const sync=()=>{f.querySelector('[data-opts]').hidden=!['one','many'].includes(f.type.value);f.querySelector('.aqe-who').hidden=f.who.value!=='some'};f.addEventListener('change',sync);sync()}
 async function save(publish){const box=root(),btns=box?[...box.querySelectorAll('.aqe-bar .btn')]:[];btns.forEach(b=>b.disabled=true);
  const r=await sb.rpc('application_form_save',{p_definition:S.def,p_seen:S.seen,p_publish:publish});
  if(r.error){draw();return toast(r.error.message,1)}
  const now=await sb.rpc('application_form_admin');if(now.error)S={...S,dirty:false};else take((now.data||{}).versions||[]);
  toast(publish?'Published. New applicants now see these questions.':'Draft saved. Applicants do not see it yet.');draw('[data-aq-bar=preview]')}
 async function discard(){if(!confirm('Discard all changes that are not published?'))return;if(draft()){const r=await sb.rpc('application_form_discard_draft');if(r.error)return toast(r.error.message,1)}S=null;toast('Changes discarded.');await wire(M)}
 // The same fields applicants get, drawn by js/application-questions.js.
 function preview(){const Q=window.AHQuestions;if(!Q)return toast('The preview did not load. Refresh the page.',1);const back=document.activeElement;
  const m=modal(`<div class="row" style="margin:0;align-items:center"><h3 style="margin:0" id="aqpT">Preview</h3><span class="sp"></span><button type="button" class="btn g s" data-x>Close</button></div><label class="aqe-form" style="display:block"><b>Show the form for</b><select class="in" id="aqpC"><option value="">Someone who has not chosen a course</option>${D.courses.map(c=>`<option value="${esc(c.code)}">${esc(c.name)} (${esc(c.category)})</option>`).join('')}</select></label><div class="aqe-prev" id="aqpB"></div>`),box=m.firstElementChild;
  box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.setAttribute('aria-labelledby','aqpT');
  const o={prefix:'pv_',err:'pve_',field:'aqp',wide:'',errClass:'aqe-err'},paint=()=>{const c=D.courses.find(x=>x.code===m.querySelector('#aqpC').value);Q.use({version:1,core:S.def.core,questions:S.def.questions});
   m.querySelector('#aqpB').innerHTML=STEPS.map(([k,t],i)=>`<h4>Step ${i+2}. ${t}</h4>${CORE[k].map(([id,name])=>`<div class="aq-field"><label for="pvc_${id}">${Q.word(id,name)}${id==='otherNames'?' <small>(optional)</small>':' <span class="req">*</span>'}</label>${Q.help(id)}<input id="pvc_${id}" readonly value="" placeholder="${id==='photo'?'Photo upload':id==='gender'?'Female or Male':id==='dob'?'Day, month and year':''}"></div>`).join('')}${Q.html(Q.ask(k,c?[c]:[]),{},o)}`).join('')};
  m.querySelector('#aqpC').onchange=paint;paint();const shut=()=>{m.remove();if(back&&back.isConnected)back.focus()};m.querySelector('[data-x]').onclick=shut;m.addEventListener('keydown',e=>{if(e.key==='Escape')shut()});m.querySelector('#aqpC').focus()}
 return {view,wire};
 }
 window.AHAdminQuestions={make};
})();
