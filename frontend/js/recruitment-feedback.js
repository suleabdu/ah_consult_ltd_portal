(function () {
 'use strict';
 function open({application:a,sb,modal,escape:esc,toast}) {
  const subject='Update on your application',signature='Kind regards,\nHuman Resources\nAH Consult Ltd.';
  const m=modal(`<h3>Applicant feedback · ${esc(a.full_name)}</h3><p class="sub">Prepare a message for this applicant. Queued messages are sent by the configured communication service; provider acceptance is not proof of delivery.</p><form id="recruitmentFeedback"><label class="f">Channel<select name="channel"><option value="email">Email</option><option value="whatsapp_link">WhatsApp · open chat</option><option value="whatsapp">WhatsApp · queue API message</option></select></label><p class="notice i" data-channel-help></p><label class="f" data-whatsapp-recipient hidden>Applicant number<select name="whatsapp_number"><option value="">Loading saved number…</option></select></label><label class="f">Subject<input class="in" name="subject" maxlength="140" required value="${esc(subject)}"></label><div data-email-copies><label class="f">CC email addresses<input class="in" name="cc" placeholder="address@example.com; another@example.com"></label><label class="f">BCC email addresses<input class="in" name="bcc" placeholder="address@example.com"></label><p class="sub">Separate addresses with commas or semicolons. BCC recipients are not shown to other recipients.</p></div><label class="f">Message<textarea class="in" name="message" rows="8" maxlength="3500" required>Dear ${esc(a.full_name)},\n\n</textarea></label><label class="f">Signature<textarea class="in" name="signature" rows="4" maxlength="500">${esc(signature)}</textarea></label><p role="status" data-feedback-status></p><p data-chat-fallback hidden></p><div class="row"><button class="btn" type="submit">Queue feedback</button><button class="btn g" type="button" data-close>Close</button></div></form><section><h3>Recent feedback</h3><div data-feedback-history aria-live="polite">Loading history…</div></section>`);
  const f=m.querySelector('#recruitmentFeedback'),help=m.querySelector('[data-channel-help]'),copies=m.querySelector('[data-email-copies]'),status=m.querySelector('[data-feedback-status]'),history=m.querySelector('[data-feedback-history]'),button=f.querySelector('[type=submit]'),numberSection=m.querySelector('[data-whatsapp-recipient]'),numberSelect=f.elements.whatsapp_number,fallback=m.querySelector('[data-chat-fallback]');
  let feedbackId=crypto.randomUUID(),sent=false,numberRequest=0;
  const addresses=value=>String(value||'').split(/[,;\n]/).map(x=>x.trim()).filter(Boolean);
  async function savedNumber() {
   const r=await sb.rpc('recruitment_whatsapp_link_recipient',{p_application:a.id});
   if(r.error)throw r.error;
   const data=r.data||{};
   if(!/^[1-9]\d{7,14}$/.test(String(data.number||'')))throw Error('The saved applicant number is unavailable or invalid.');
   return data;
  }
  async function refreshChannel(){
   const channel=f.elements.channel.value,manual=channel==='whatsapp_link',whatsapp=channel==='whatsapp';
   copies.hidden=channel!=='email';numberSection.hidden=!manual;fallback.hidden=true;fallback.textContent='';
   button.textContent=manual?'Open WhatsApp':'Queue feedback';
   if(!manual){numberRequest++;if(!sent)button.disabled=false;help.textContent=whatsapp?(a.whatsapp_opt_in_at?'WhatsApp is available only if this number has sent a message within the last 24 hours.':'This applicant has not opted in to WhatsApp updates. Use email or review the manual chat option.'):'To: '+String(a.email||'Email unavailable');return;}
   const request=++numberRequest;numberSelect.innerHTML='<option value="">Loading saved number…</option>';button.disabled=true;help.textContent='Checking your access to the applicant’s saved number…';
   try {
    const data=await savedNumber();if(request!==numberRequest||!m.isConnected)return;
    const option=document.createElement('option');option.value=String(data.number);option.textContent='+'+data.number;numberSelect.replaceChildren(option);
    help.textContent='WhatsApp opens with your message ready for review. You must send it there.'+(data.opted_in?'':' WhatsApp opt-in is not recorded for this applicant.');
    if(!sent)button.disabled=false;
   } catch(error){if(request!==numberRequest||!m.isConnected)return;numberSelect.innerHTML='<option value="">No available number</option>';help.textContent=error.message||'The applicant number could not be loaded.';}
  }
  async function refreshHistory(){try{const r=await sb.rpc('recruitment_feedback_history',{p_application:a.id});if(r.error)throw r.error;if(!m.isConnected)return;const rows=Array.isArray(r.data)?r.data:[];history.innerHTML=rows.map(x=>`<p><strong>${esc(x.channel==='whatsapp'?'WhatsApp':'Email')}</strong> · ${esc(x.subject)} · ${esc(x.status==='sent'?'Accepted by provider':x.status)} · ${esc(new Date(x.created_at).toLocaleString())}</p>`).join('')||'<p class="sub">No feedback has been queued yet.</p>';}catch(_){if(m.isConnected)history.textContent='Feedback history is temporarily unavailable.';}}
  f.elements.channel.onchange=refreshChannel;refreshChannel();refreshHistory();m.querySelector('[data-close]').onclick=()=>{numberRequest++;m.remove();};
  f.onsubmit=async event=>{
   event.preventDefault();if(sent||!f.reportValidity())return;
   const channel=f.elements.channel.value,subject=f.elements.subject.value.trim(),message=f.elements.message.value.trim(),sign=f.elements.signature.value.trim(),cc=channel==='email'?addresses(f.elements.cc.value):[],bcc=channel==='email'?addresses(f.elements.bcc.value):[];
   if(channel==='whatsapp_link'){
    const selected=numberSelect.value,body=[subject,message,sign].filter(Boolean).join('\n\n');
    if(!/^[1-9]\d{7,14}$/.test(selected)){status.textContent='Select the saved applicant number.';return;}
    if(body.length>4096){status.textContent='The subject, message and signature must total no more than 4,096 characters.';return;}
    button.disabled=true;status.textContent='Preparing your WhatsApp chat…';fallback.hidden=true;fallback.textContent='';
    try {
     const data=await savedNumber();if(!m.isConnected)return;
     if(String(data.number)!==selected)throw Error('The saved number changed. Select the updated number before continuing.');
     const url='https://wa.me/'+selected+'?text='+encodeURIComponent(body),link=document.createElement('a');
     link.href=url;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Open WhatsApp';fallback.appendChild(link);fallback.hidden=false;
     link.click();status.textContent='WhatsApp chat prepared. Review and send the message in WhatsApp.';
    }catch(error){if(m.isConnected)status.textContent=error.message||'The WhatsApp chat could not be prepared.';}
    finally{if(m.isConnected)button.disabled=false;}
    return;
   }
   if(channel==='whatsapp'&&!a.whatsapp_opt_in_at){status.textContent='The applicant has not opted in to WhatsApp updates.';return;}
   if(!confirm('Queue this '+(channel==='email'?'email':'WhatsApp message')+' for the applicant?'))return;
   button.disabled=true;status.textContent='Queuing feedback…';
   try{const r=await sb.rpc('recruitment_queue_feedback',{p_application:a.id,p_channel:channel,p_subject:subject,p_message:message,p_signature:sign,p_cc:cc,p_bcc:bcc,p_feedback_id:feedbackId});if(r.error)throw r.error;sent=true;status.textContent='Feedback queued. Check the history for its provider status.';toast('Feedback queued.');await refreshHistory();}
   catch(error){status.textContent=error.message||'Feedback could not be queued. Please try again.';button.disabled=false;}
  };
 }
 window.AHRecruitmentFeedback={open};
})();
