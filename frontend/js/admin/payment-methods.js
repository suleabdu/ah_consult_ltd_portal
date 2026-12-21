/* Admin dashboard: Payment methods page (moved out of pages/admin-dashboard.js in V20.2).
   The dashboard passes everything the page needs in ctx; nothing here reads the dashboard's variables.
   Administrators add, edit, test, activate, enable/disable and delete payment providers through the
   admin-settings Edge Function; other roles with access see the page read-only. */
(function () {
 'use strict';
 const KINDS={manual:'Manual bank transfer',monnify:'Monnify',upperlink:'Upperlink'};
 function make(ctx){
 const {D,isAdmin,esc,fnUrl,modal,toast,api}=ctx,load=ctx.load,render=ctx.render;
 const cfgSummary=p=>{const c=p.config||{},h=p.secret_hints||{},row=(k,v)=>v?`<div><span>${k}</span><b>${esc(v)}</b></div>`:'';
  if(p.kind==='manual')return row('Bank',c.bank_name)+row('Account name',c.account_name)+row('Account number',c.account_number);
  if(p.kind==='monnify')return row('Contract code',c.contract_code)+row('API key',h.api_key)+row('Secret key',h.secret_key);
  return row('Merchant ID',c.merchant_id)+row('Initialise URL',c.init_url)+row('Verify URL',c.verify_url)+row('Authentication',c.auth_style||'bearer')+row('Secret key',h.secret_key)};
 function view(){const cards=D.prov.map(p=>`<div class="panel" data-p="${p.id}"><div class="row" style="margin:0;align-items:center"><b>${esc(p.label)}</b><span class="pill ${p.mode==='live'?'bad':'info'}">${p.mode.toUpperCase()}</span><span class="role">${esc(KINDS[p.kind])}</span>${p.is_default?'<span class="pill ok">ACTIVE</span>':''}${p.enabled?'':'<span class="pill none">Disabled</span>'}<span class="sp"></span>
  ${isAdmin?`<button class="btn s g" data-pa="test">Test</button><button class="btn s g" data-pa="edit">Edit</button>${p.is_default?'':`<button class="btn s" data-pa="default">Make active</button><button class="btn s g" data-pa="toggle">${p.enabled?'Disable':'Enable'}</button><button class="btn s r" data-pa="del">Delete</button>`}`:''}</div><div class="kv" style="margin-top:8px">${cfgSummary(p)}</div></div>`).join('');
  return`<h1>Payment methods</h1><p class="sub">Choose how applicants pay. <b>Exactly one method is active</b> for new applications. Keep a Test and a Live record for each provider and switch the active one when you go live.${isAdmin?'':' You have view-only access.'}</p>
  ${D.errs.some(e=>/payment methods/.test(e))?'<div class="warnbox">Payment methods could not be loaded. Run <code>010_settings.sql</code> in the Supabase SQL Editor.</div>':''}
  ${isAdmin?'<div class="row" style="margin:0 0 12px"><button class="btn" id="addP">Add payment method</button></div>':''}${cards||'<div class="panel"><p class="sub" style="margin:0">No payment method added yet. Until you add one, the old environment-variable setup is used.</p></div>'}
  <div class="panel"><h3>Webhook addresses (paste these into the provider's dashboard)</h3><div class="kv"><div><span>Monnify</span><b class="code">${fnUrl('payment-webhook')}</b></div><div><span>Upperlink</span><b class="code">${fnUrl('upperlink-webhook')}</b></div></div>
  <p class="sub" style="margin:8px 0 0">Secret keys are encrypted on the server, shown only as the last 4 characters, and can never be read back. To change a key, type the new one while editing.</p></div>`};
 function provForm(p){const k=p?.kind||'upperlink',c=p?.config||{},h=p?.secret_hints||{},i=(id,l,v,ph,t='text')=>`<label style="display:block;font-weight:700;font-size:12px;margin-top:10px">${l}</label><input class="in" id="f_${id}" type="${t}" value="${esc(v??'')}" placeholder="${esc(ph||'')}" autocomplete="off">`;
  const sec=(id,l)=>`<label style="display:block;font-weight:700;font-size:12px;margin-top:10px">${l} <small style="font-weight:400;color:var(--muted,#4b5563)">(write-only)</small></label><input class="in" id="s_${id}" type="password" autocomplete="new-password" placeholder="${h[id]?'Saved '+h[id]+'. Leave blank to keep it.':'Paste the key'}">`;
  const sel=(id,l,opts,v)=>`<label style="display:block;font-weight:700;font-size:12px;margin-top:10px">${l}</label><select class="in" id="f_${id}">${opts.map(o=>`<option ${o===v?'selected':''}>${o}</option>`).join('')}</select>`;
  return k==='manual'?i('bank_name','Bank name',c.bank_name)+i('account_name','Account name',c.account_name)+i('account_number','Account number',c.account_number)
  :k==='monnify'?i('contract_code','Contract code',c.contract_code)+i('base_url','API address (optional)',c.base_url,'Leave blank to use the standard test/live address')+sec('api_key','API key')+sec('secret_key','Secret key')
  :i('merchant_id','Merchant ID',c.merchant_id)+i('init_url','Initialise-payment URL',c.init_url,'https://... copy from the Upperlink documentation')+i('verify_url','Verify-payment URL',c.verify_url,'https://.../verify/{reference}')+sel('verify_method','Verify request method',['GET','POST'],c.verify_method||'GET')
   +sel('auth_style','How the secret key is sent',['bearer','x-api-key','basic','custom'],c.auth_style||'bearer')+i('auth_header','Header name (only for "custom")',c.auth_header,'e.g. X-Secret')+i('redirect_url','Return address after payment (optional)',c.redirect_url,'Blank = payment-success on this site')+sec('secret_key','Secret key')}
 function editProvider(p){const m=modal(`<h3>${p?'Edit':'Add'} payment method</h3>
  <div class="grid"><label style="font-weight:700;font-size:12px">Type<select class="in" id="p_kind" ${p?'disabled':''}>${Object.keys(KINDS).map(k=>`<option value="${k}" ${k===(p?.kind||'upperlink')?'selected':''}>${KINDS[k]}</option>`).join('')}</select></label>
  <label style="font-weight:700;font-size:12px">Mode<select class="in" id="p_mode"><option value="test" ${p?.mode!=='live'?'selected':''}>Test (no real money)</option><option value="live" ${p?.mode==='live'?'selected':''}>Live (real money)</option></select></label></div>
  <label style="display:block;font-weight:700;font-size:12px;margin-top:10px">Name shown to staff</label><input class="in" id="p_label" value="${esc(p?.label||'')}" placeholder="e.g. Upperlink (test)">
  <div id="p_fields">${provForm(p)}</div><label class="chk" style="display:flex;gap:8px;align-items:center;font-size:13px;margin-top:12px"><input type="checkbox" id="p_def" ${p?.is_default?'checked disabled':''}> Make this the active method for new applications</label>
  <div class="row"><button class="btn" id="p_save">Save</button><button class="btn g" id="p_no">Cancel</button></div>`);
  if(!p)m.querySelector('#p_kind').onchange=e=>{m.querySelector('#p_fields').innerHTML=provForm({kind:e.target.value})};
  m.querySelector('#p_no').onclick=()=>m.remove();
  m.querySelector('#p_save').onclick=async e=>{const b=e.target,kind=p?.kind||m.querySelector('#p_kind').value,config={},secrets={};m.querySelectorAll('[id^=f_]').forEach(x=>config[x.id.slice(2)]=x.value.trim());m.querySelectorAll('[id^=s_]').forEach(x=>secrets[x.id.slice(2)]=x.value.trim());
   if(!m.querySelector('#p_label').value.trim())return toast('Give this method a name.',1);if(m.querySelector('#p_mode').value==='live'&&!confirm('LIVE mode uses real money. Continue?'))return;b.disabled=true;b.textContent='Saving...';
   try{await api('admin-settings',{action:'provider_save',id:p?.id,kind,label:m.querySelector('#p_label').value.trim(),mode:m.querySelector('#p_mode').value,config,secrets,makeDefault:m.querySelector('#p_def').checked&&!m.querySelector('#p_def').disabled});m.remove();toast('Saved.');await load();render(true)}catch(err){b.disabled=false;b.textContent='Save';toast(err.message,1)}}}
 function wire(M){
  if(!isAdmin)return;const A=M.querySelector('#addP');if(A)A.onclick=()=>editProvider(null);
   M.querySelectorAll('[data-pa]').forEach(b=>b.onclick=async()=>{const id=b.closest('[data-p]').dataset.p,p=D.prov.find(x=>x.id===id),k=b.dataset.pa;
    try{if(k==='edit')return editProvider(p);
     if(k==='test'){b.disabled=true;b.textContent='Testing...';const r=await api('admin-settings',{action:'provider_test',id});b.disabled=false;b.textContent='Test';const m=modal(`<h3>${r.ok?'&#10003; Connection works':'&#10007; Connection problem'}</h3><p>${esc(r.message)}</p>${r.detail?`<p class="sub">What the provider answered:</p><pre class="code" style="white-space:pre-wrap;display:block;max-height:220px;overflow:auto">${esc(r.detail)}</pre>`:''}<div class="row"><button class="btn g" id="x">Close</button></div>`);m.querySelector('#x').onclick=()=>m.remove();return}
     if(k==='default'){if(p.mode==='live'&&!confirm('Make this LIVE method active? New applicants will pay real money.'))return;await api('admin-settings',{action:'provider_default',id})}
     if(k==='toggle')await api('admin-settings',{action:'provider_toggle',id,enabled:!p.enabled});
     if(k==='del'){if(!confirm('Delete this payment method?'))return;await api('admin-settings',{action:'provider_delete',id})}
     toast('Saved.');await load();render(true)}catch(err){b.disabled=false;toast(err.message,1)}})
 }
 return {view,wire,editProvider};
 }
 window.AHAdminPayments={KINDS,make};
})();
