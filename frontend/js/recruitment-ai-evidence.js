(function(){
 'use strict';
 function open({applications,vacancies,sb,modal,escape:esc,toast}){
  const items=Array.isArray(applications)?applications:[],jobs=Array.isArray(vacancies)?vacancies:[];
  const m=modal(`<h3>AI-assisted application evidence</h3><p class="sub">Organise evidence from the applications currently loaded in this dashboard against the position requirements. A person must check the original documents and make every interview or hiring decision.</p><label class="f">Position<select class="in" data-ai-vacancy><option value="">Select a position</option>${jobs.map(v=>`<option value="${esc(v.id)}">${esc(v.title)}</option>`).join('')}</select></label><label class="f">Start with application number<input class="in" type="number" min="1" value="1" data-ai-offset></label><p class="sub">The limit is 60 requests per user per hour. Use this number to continue later; applications follow the current list order.</p><p class="notice w">When you run this review, the position details, application answers and CV for each applicant will be sent to the configured external AI provider, OpenAI. A CV may contain names, photographs or other personal information. Passport photos and other attachments are not sent. AI output can be incomplete, biased or inaccurate.</p><label class="f"><input type="checkbox" data-ai-ack> I am authorised to use the external provider for these applications and will verify all evidence myself.</label><div class="row"><button type="button" class="btn" data-ai-start>Review applications</button><button type="button" class="btn g" data-ai-close>Close</button></div><p role="status" data-ai-status></p><div data-ai-results></div>`);
  const selection=m.querySelector('[data-ai-vacancy]'),offset=m.querySelector('[data-ai-offset]'),ack=m.querySelector('[data-ai-ack]'),start=m.querySelector('[data-ai-start]'),status=m.querySelector('[data-ai-status]'),results=m.querySelector('[data-ai-results]');
  let active=true,running=false;
  m.querySelector('[data-ai-close]').onclick=()=>{active=false;m.remove();};
  m.addEventListener('click',event=>{if(event.target===m)active=false;});
  function text(tag,parent,value){const el=document.createElement(tag);el.textContent=String(value||'');parent.appendChild(el);return el;}
  start.onclick=async()=>{
   if(running)return;if(!selection.value)return toast('Select a position.',1);if(!ack.checked)return toast('Acknowledge the external processing notice before continuing.',1);
   const all=items.filter(a=>a.vacancy_id===selection.value),first=Number(offset.value);
   if(!all.length)return toast('No applications are available for this position.',1);
   if(!Number.isInteger(first)||first<1||first>all.length)return toast('Enter a valid application number to start from.',1);
   const selected=all.slice(first-1);
   if(!confirm('Send the position details, application answers and CVs for '+selected.length+' applicant(s) to the configured AI provider for human-reviewed evidence summaries?'))return;
   running=true;start.disabled=true;selection.disabled=true;offset.disabled=true;ack.disabled=true;results.textContent='';let complete=0,succeeded=0,failed=0,halt='';
   for(const application of selected){
    if(!active||!m.isConnected)break;
    status.textContent='Reviewing '+(complete+1)+' of '+selected.length+'…';
    const panel=document.createElement('section');panel.className='item';text('h4',panel,application.full_name||'Applicant');text('p',panel,'Preparing evidence…');results.appendChild(panel);
    try{
     const response=await sb.functions.invoke('recruitment-ai-evidence',{body:{application_id:application.id,acknowledge_external_processing:true}});
     if(!active||!m.isConnected)break;
     if(response.error){let detail;try{detail=await response.error.context?.json()}catch(_){}if([429,503].includes(response.error.context?.status))halt=response.error.context.status===429?'Review limit reached.':'The review service is unavailable.';throw Error(detail?.error||'The evidence summary is unavailable.');}
     const out=response.data;if(!out?.evidence||!Array.isArray(out.evidence.evidence))throw Error('The evidence summary is unavailable.');
     panel.textContent='';text('h4',panel,application.full_name||'Applicant');text('p',panel,out.cv_included?'CV included; verify it against the original.':'No CV was available for this review.');
     for(const item of out.evidence.evidence){const block=document.createElement('div');block.className='notice i';text('strong',block,item.requirement);text('p',block,item.evidence);text('small',block,'Source: '+item.source);panel.appendChild(block);}
     if(out.evidence.questions?.length){text('h5',panel,'Questions for a human reviewer');const ul=document.createElement('ul');out.evidence.questions.forEach(q=>text('li',ul,q));panel.appendChild(ul);}
     if(out.evidence.limitations?.length){text('h5',panel,'Limitations');const ul=document.createElement('ul');out.evidence.limitations.forEach(q=>text('li',ul,q));panel.appendChild(ul);}
     text('p',panel,out.notice);succeeded++;
    }catch(error){if(!active||!m.isConnected)break;panel.lastElementChild.textContent=error.message||'The evidence summary is unavailable.';failed++;}
    complete++;if(halt)break;
   }
   if(active&&m.isConnected){if(halt)offset.value=String(first+complete-1);status.textContent='Finished '+complete+' of '+selected.length+' loaded applications; '+succeeded+' generated, '+failed+' unavailable.'+(halt?' '+halt+' Continue from application '+offset.value+' later.':'')+' Verify all evidence before making decisions.';start.disabled=false;selection.disabled=false;offset.disabled=false;ack.disabled=false;running=false;}
  };
 }
 window.AHRecruitmentAIEvidence={open};
})();
