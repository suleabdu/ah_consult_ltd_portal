(function () {
 'use strict';
 const labels={queued:'Queued',retrying:'Retry scheduled',processing:'Processing',accepted:'Accepted by provider',delivered:'Delivered by WhatsApp',read:'Read on WhatsApp',provider_failed:'Provider delivery failed',failed:'Failed',cancelled:'Cancelled',manual_unknown:'Manual WhatsApp option accessed',unknown:'Status unavailable'};
 function mount({root,sb,escape:esc}) {
  root.innerHTML='<section data-tracking><h1>Applicant feedback tracking</h1><p class="sub">Review recent applicant emails and WhatsApp updates. Email provider acceptance is not confirmation of delivery. A manual WhatsApp link cannot report whether a message was sent or received.</p><div class="panel"><div class="row"><label>Show <select class="sel" data-tracking-filter><option value="all">All channels</option><option value="email">Email</option><option value="whatsapp">WhatsApp API</option><option value="whatsapp_manual">Manual WhatsApp</option></select></label><button type="button" class="btn g" data-tracking-refresh>Refresh</button></div><p class="sub">The most recent 250 events are shown. Failed attempts may be retried automatically by the configured worker; contact an administrator before sending a duplicate.</p><div data-tracking-results aria-live="polite"><p>Loading feedback status…</p></div></div></section>';
  const host=root.querySelector('[data-tracking]'),results=host.querySelector('[data-tracking-results]'),filter=host.querySelector('[data-tracking-filter]'),button=host.querySelector('[data-tracking-refresh]');
  let rows=[],timer=null,request=0;
  const fmt=value=>{if(!value)return '—';const date=new Date(value);return Number.isNaN(date.getTime())?'—':date.toLocaleString();};
  function draw(){
   const visible=rows.filter(row=>filter.value==='all'||row.channel===filter.value);
   if(!visible.length){results.innerHTML='<p class="sub">No feedback events match this view.</p>';return;}
   results.innerHTML='<div class="tw"><table class="rt"><thead><tr><th>Applicant &amp; position</th><th>Channel &amp; subject</th><th>Status</th><th>Latest information</th></tr></thead><tbody>'+visible.map(row=>{
    const status=labels[row.tracking_status]||labels.unknown,channel=row.channel==='email'?'Email':row.channel==='whatsapp_manual'?'Manual WhatsApp':'WhatsApp API';
    let info='Queued: '+fmt(row.created_at);
    if(row.tracking_status==='manual_unknown')info='Option accessed: '+fmt(row.created_at)+'. Sending and delivery cannot be verified.';
    else if(row.tracking_status==='processing')info='Last attempt: '+fmt(row.last_attempt_at)+'. Confirmation is pending; contact an administrator if this does not update.';
    else if(row.delivered_at&&['delivered','read'].includes(row.tracking_status))info='Provider update: '+fmt(row.delivered_at);
    else if(row.sent_at)info='Provider accepted: '+fmt(row.sent_at)+(row.channel==='email'?'. Delivery has not been confirmed.':'');
    else if(row.tracking_status==='retrying'&&row.next_attempt_at)info='Next attempt: '+fmt(row.next_attempt_at);
    if(row.issue)info+=' '+row.issue;
    return '<tr><td><strong>'+esc(row.full_name||'Applicant')+'</strong><br><small>'+esc(row.vacancy_title||'Position')+'</small></td><td>'+esc(channel)+(row.subject?'<br><small>'+esc(row.subject)+'</small>':'')+'</td><td>'+esc(status)+'</td><td>'+esc(info)+'</td></tr>';
   }).join('')+'</tbody></table></div>';
  }
  async function refresh(){
   const current=++request;button.disabled=true;
   try {const response=await sb.rpc('recruitment_feedback_tracking',{p_application:null,p_limit:250});if(response.error)throw response.error;if(current!==request||!host.isConnected)return;rows=Array.isArray(response.data)?response.data:[];draw();}
   catch(_){if(current===request&&host.isConnected)results.innerHTML='<p class="notice w">Feedback status is temporarily unavailable. Please try again or contact an administrator.</p>';}
   finally{if(current===request&&host.isConnected)button.disabled=false;}
  }
  filter.onchange=draw;button.onclick=refresh;refresh();
  timer=setInterval(()=>{if(!host.isConnected){clearInterval(timer);return;}if(!document.hidden)refresh();},30000);
 }
 window.AHRecruitmentFeedbackTracking={mount};
})();
