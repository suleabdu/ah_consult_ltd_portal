(function () {
 'use strict';

 // The containing dashboard must restrict this view to the super administrator.
 // Authorisation is also enforced by each server RPC.
 function mount({root,sb,toast}) {
  root.innerHTML='<div class="integration-settings">'+
   '<section class="panel" aria-labelledby="integrationHeldTitle" data-held hidden><h2 id="integrationHeldTitle">Old emails waiting for your decision</h2>'+
   '<p class="sub">These were written more than a week ago and never sent. They stay here until you cancel or send them. Cancelling does not change any application, payment or result.</p>'+
   '<ul class="ih-list" data-held-list></ul><label class="f" for="heldWhy">Reason</label><input class="in" id="heldWhy" data-held-why maxlength="300" placeholder="e.g. Out of date" autocomplete="off">'+
   '<p class="ih-err" role="alert" data-held-err hidden></p><div class="row"><button type="button" class="btn" data-held-do="cancel">Cancel these emails</button><button type="button" class="btn g" data-held-do="send">Send them anyway</button></div></section>'+
   '<section class="panel" aria-labelledby="integrationAiTitle"><h2 id="integrationAiTitle">AI-assisted Careers review</h2>'+
   '<p class="sub">AI organises application evidence for a person to review; it does not make hiring decisions. The reviewer must acknowledge external processing before each review.</p>'+
   '<p class="sub">The server must also have the AI environment switch, an API key and an approved model configured. Saving a model here does not verify provider availability. Keep credentials in server secrets.</p>'+
   '<div data-ai-status role="status" aria-live="polite">Loading AI settings…</div><fieldset data-ai-fields disabled><label class="f"><input type="checkbox" data-ai-enabled> Enable AI evidence review</label>'+
   '<label class="f">Server-approved model identifier<input class="in" data-ai-model maxlength="80" autocomplete="off" placeholder="Enter an approved model identifier"></label>'+
   '<div class="row"><button type="button" class="btn" data-ai-save>Save AI settings</button><button type="button" class="btn g" data-ai-reset>Disable and clear model</button></div></fieldset></section>'+
   '<section class="panel" aria-labelledby="integrationChannelsTitle"><h2 id="integrationChannelsTitle">Communication channels</h2>'+
   '<p class="sub">Choose which portal communication channels are available. Disabled queued jobs remain pending; messages already being processed may still be sent. Authentication emails and visitor-initiated links are managed separately.</p>'+
   '<div data-channel-status role="status" aria-live="polite">Loading communication settings…</div><fieldset data-channel-fields disabled>'+
   '<label class="f"><input type="checkbox" data-channel="email"> Email delivery</label>'+
   '<label class="f"><input type="checkbox" data-channel="whatsapp_api"> WhatsApp API delivery</label>'+
   '<label class="f"><input type="checkbox" data-channel="whatsapp_manual"> Manual WhatsApp links for Careers feedback</label>'+
   '<div class="row"><button type="button" class="btn" data-channel-save>Save channel settings</button></div></fieldset><button type="button" class="btn g" data-channel-refresh>Refresh settings and queue</button>'+
   '<p class="sub">Email delivery requires the server-side Resend credentials and a scheduled communication worker. Configure WhatsApp provider settings and templates in the expandable WhatsApp communications section in this workspace. A manual WhatsApp link cannot confirm that a message was sent or received.</p>'+
   '<div data-queue-status aria-live="polite"></div></section></div>';
  const aiStatus=root.querySelector('[data-ai-status]'),aiFields=root.querySelector('[data-ai-fields]'),aiEnabled=root.querySelector('[data-ai-enabled]'),aiModel=root.querySelector('[data-ai-model]');
  const channelStatus=root.querySelector('[data-channel-status]'),channelFields=root.querySelector('[data-channel-fields]'),channelRefresh=root.querySelector('[data-channel-refresh]'),queue=root.querySelector('[data-queue-status]');
  const channelInputs=Object.fromEntries(['email','whatsapp_api','whatsapp_manual'].map(key=>[key,root.querySelector('[data-channel="'+key+'"]')]));
  let aiLoaded=false,channelsLoaded=false;
  const validAi=data=>data&&typeof data.enabled==='boolean'&&(data.model===null||typeof data.model==='string');
  const validChannels=data=>data&&['email','whatsapp_api','whatsapp_manual'].every(key=>typeof data[key+'_enabled']==='boolean');
  function setAi(data){aiEnabled.checked=data.enabled;aiModel.value=data.model||'';aiLoaded=true;aiFields.disabled=false;aiStatus.textContent=data.enabled?'AI review is enabled in dashboard settings. Provider readiness has not been verified.':'AI review is disabled in dashboard settings.';}
  function setChannels(data){Object.entries(channelInputs).forEach(([key,input])=>{input.checked=data[key+'_enabled'];});channelsLoaded=true;channelFields.disabled=false;channelStatus.textContent='Communication channel settings loaded.';renderQueue(data);}
  function renderQueue(data){
   queue.replaceChildren();
   const counts=Array.isArray(data.queue_counts)?data.queue_counts:[],failures=Array.isArray(data.recent_failures)?data.recent_failures:[];
   const channels={email:'Email',whatsapp:'WhatsApp API',sms:'SMS'},statuses={queued:'Queued',processing:'Processing',failed:'Failed',delivery_failed:'Provider reported delivery failure',sent:'Accepted by provider',cancelled:'Cancelled'};
   const entries=counts.filter(row=>row&&channels[row.channel]&&statuses[row.status]&&Number.isInteger(Number(row.count))&&Number(row.count)>=0);
   if(!entries.length&&!failures.length)return;
   const title=document.createElement('h3');title.textContent='Communication queue';queue.append(title);
   if(entries.length){const list=document.createElement('ul');entries.forEach(row=>{const item=document.createElement('li');item.textContent=channels[row.channel]+' · '+statuses[row.status]+': '+Number(row.count);list.append(item);});queue.append(list);}
   if(failures.length){const heading=document.createElement('h4');heading.textContent='Recent unsuccessful jobs';queue.append(heading);const list=document.createElement('ul');failures.filter(row=>row&&typeof row==='object').slice(0,20).forEach(row=>{const item=document.createElement('li'),timestamp=row.last_attempt_at||row.created_at,date=timestamp?new Date(timestamp):null,when=!date||Number.isNaN(date.getTime())?'Time unavailable':date.toLocaleString();item.textContent=(channels[row.channel]||'Communication')+' · '+(statuses[row.status]||'Status unavailable')+' · '+when;list.append(item);});queue.append(list);}
   const note=document.createElement('p');note.className='sub';note.textContent='Provider acceptance does not establish email delivery. Review failures before considering another message.';queue.append(note);
  }
  async function loadAi(){try{const result=await sb.rpc('admin_get_recruitment_ai_settings');if(result.error||!validAi(result.data))throw Error();if(root.isConnected)setAi(result.data);}catch(_){if(root.isConnected)aiStatus.textContent='AI settings are unavailable. Please try again or contact a system administrator.';}}
  async function loadChannels(){channelsLoaded=false;channelFields.disabled=true;channelRefresh.disabled=true;channelStatus.textContent='Loading communication settings…';try{const result=await sb.rpc('communication_channel_settings');if(result.error||!validChannels(result.data))throw Error();if(root.isConnected)setChannels(result.data);}catch(_){if(root.isConnected)channelStatus.textContent='Communication settings are unavailable. Please try again or contact a system administrator.';}finally{if(root.isConnected)channelRefresh.disabled=false;}}
  channelRefresh.onclick=loadChannels;
  root.querySelector('[data-ai-save]').onclick=async()=>{
   if(!aiLoaded)return;const model=aiModel.value.trim(),enabled=aiEnabled.checked;
   if((enabled&&!model)||(model&&!/^[A-Za-z0-9._:-]{1,80}$/.test(model))){aiStatus.textContent='Enter a valid server-approved model identifier before enabling AI review.';return;}
   aiFields.disabled=true;aiStatus.textContent='Saving AI settings…';
   try{const result=await sb.rpc('admin_set_recruitment_ai_settings',{p_enabled:enabled,p_model:model||null});if(result.error||!validAi(result.data))throw Error();if(root.isConnected){setAi(result.data);toast('AI settings saved.');}}
   catch(_){if(root.isConnected){aiFields.disabled=false;aiStatus.textContent='AI settings could not be saved. Check the model identifier and try again.';}}
  };
  root.querySelector('[data-ai-reset]').onclick=async()=>{
   if(!aiLoaded||!window.confirm('Disable AI review and clear the saved model identifier?'))return;
   aiFields.disabled=true;aiStatus.textContent='Disabling AI review…';
   try{const result=await sb.rpc('admin_reset_recruitment_ai_settings');if(result.error||!validAi(result.data))throw Error();if(root.isConnected){setAi(result.data);toast('AI review disabled.');}}
   catch(_){if(root.isConnected){aiFields.disabled=false;aiStatus.textContent='AI settings could not be reset. Please try again.';}}
  };
  root.querySelector('[data-channel-save]').onclick=async()=>{
   if(!channelsLoaded)return;channelFields.disabled=true;channelRefresh.disabled=true;channelStatus.textContent='Saving channel settings…';
   let saved=false;
   try{const result=await sb.rpc('communication_set_channels',{p_email_enabled:channelInputs.email.checked,p_whatsapp_api_enabled:channelInputs.whatsapp_api.checked,p_whatsapp_manual_enabled:channelInputs.whatsapp_manual.checked});if(result.error)throw Error();saved=true;const refreshed=await sb.rpc('communication_channel_settings');if(refreshed.error||!validChannels(refreshed.data))throw Error();if(root.isConnected){setChannels(refreshed.data);channelStatus.textContent='Communication channel settings saved.';toast('Communication settings saved.');}}
   catch(_){if(root.isConnected){channelFields.disabled=saved;channelsLoaded=!saved;channelStatus.textContent=saved?'Settings were saved, but the current state could not be reloaded. Refresh before making another change.':'Communication settings could not be saved. Please try again.';}}finally{if(root.isConnected)channelRefresh.disabled=false;}
  };
  // V20.28: emails that waited more than a week are held (migration 113). Only subjects, numbers and dates are shown.
  const held=root.querySelector('[data-held]'),heldList=root.querySelector('[data-held-list]'),heldWhy=root.querySelector('[data-held-why]'),heldErr=root.querySelector('[data-held-err]'),heldButtons=[...root.querySelectorAll('[data-held-do]')];let heldCount=0;
  const dated=x=>new Date(x).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}),sayHeld=t=>{heldErr.textContent=t;heldErr.hidden=!t;};
  async function loadHeld(){
   try{const result=await sb.rpc('communication_waiting');if(result.error||!root.isConnected)return;const groups=(result.data?.groups||[]).filter(g=>g.held);heldCount=Number(result.data?.held)||0;held.hidden=!heldCount;heldList.replaceChildren();
    groups.forEach(g=>{const li=document.createElement('li'),name=document.createElement('span'),when=document.createElement('small'),n=document.createElement('b'),from=dated(g.oldest),to=dated(g.newest);name.textContent=g.subject;when.textContent=from===to?from:from+' to '+to;name.append(when);n.textContent=g.n;li.append(name,n);heldList.append(li);});
   }catch(_){/* the panel stays hidden; nothing is sent without a decision */}
  }
  heldButtons.forEach(button=>{button.onclick=async()=>{
   const send=button.dataset.heldDo==='send',why=heldWhy.value.trim(),many=heldCount+' email'+(heldCount===1?'':'s');if(why.length<5){sayHeld('Write a reason (at least 5 characters).');heldWhy.focus();return;}
   if(!window.confirm(send?'Send '+many+' written more than a week ago? People may receive old news.':'Cancel '+many+'? They will never be sent. This cannot be undone.'))return;
   sayHeld('');heldButtons.forEach(b=>{b.disabled=true;});
   try{const result=await sb.rpc('communication_decide_held',{p_action:send?'send':'cancel',p_expected:heldCount,p_reason:why});if(result.error)throw result.error;heldWhy.value='';toast(send?many+' will be sent when email delivery is working.':many+' cancelled.');loadChannels();}
   catch(e){sayHeld(e.message||'This could not be saved. Please try again.');}finally{heldButtons.forEach(b=>{b.disabled=false;});loadHeld();}
  };});
  loadAi();loadChannels();loadHeld();
 }
 window.AHAdminIntegrations={mount};
})();
