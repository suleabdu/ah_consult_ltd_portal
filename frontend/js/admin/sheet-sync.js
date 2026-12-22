/* Admin dashboard: Google Sheet copy page (V20.2 split, tenth area). Shows the state of the read-only
   Google Sheets mirror and lets an administrator run, refresh or check it. No credentials are shown. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,isAdmin,esc,api,modal,toast,fmtDate}=ctx;
  const view=()=>`<h1>Google Sheet copy</h1><p class="sub">Supabase remains the source of truth. This screen monitors the mirror queue; it does not silently overwrite database data.</p><div id="syncKpi" class="cards"><div class="card"><small>Loading</small><b>…</b></div></div><div class="panel"><h3>Reconciliation</h3><p id="syncDetail" class="sub">Loading…</p><div class="row"><button class="btn" id="syncRetry">Process pending jobs</button><button class="btn g" id="syncResync">Queue a full mirror refresh</button><button class="btn g" id="syncDiagnose">Check connection</button></div></div>`;
  function wire(M){
   if(!isAdmin)return;
   const k=M.querySelector('#syncKpi'),d=M.querySelector('#syncDetail');
   M.querySelector('#syncDiagnose').onclick=async()=>{const b=M.querySelector('#syncDiagnose');b.disabled=true;try{const r=await api('admin-sync',{action:'diagnose'});const lines=(r.steps||[]).map(x=>(x.ok?'PASS: ':'FAIL: ')+x.step+(x.detail?' — '+x.detail:''));const m=modal('<h3>Google Sheets connection check</h3><p class="sub">Backend diagnosis (no credentials are displayed)</p><pre style="white-space:pre-wrap;word-break:break-word">'+esc(lines.join('\n')||'No diagnostic steps returned')+'</pre><button class="btn g" id="closeCheck">Close</button>');m.querySelector('#closeCheck').onclick=()=>m.remove()}catch(e){toast(e.message||'Worker check failed; review function logs.',1)}finally{b.disabled=false}};
   ctx.swr('sync',()=>sb.rpc('sheet_reconciliation'),r=>{if(r.error)throw r.error;const x=r.data||{};k.innerHTML=[['Database applications',x.database_applications],['Pending app jobs',x.queued_application_jobs],['Pending staff jobs',x.queued_staff_jobs],['Failed jobs',x.failed_jobs],['Completed jobs',x.completed_jobs]].map(q=>`<div class="card"><small>${q[0]}</small><b>${esc(q[1]??'-')}</b></div>`).join('');d.textContent='Last completed: '+(x.last_completed_at?fmtDate(x.last_completed_at):'Never')+' · Last error: '+(x.last_error_at?fmtDate(x.last_error_at):'None');},e=>d.textContent=e.message||'Unable to load reconciliation status.');
   M.querySelector('#syncRetry')?.addEventListener('click',async()=>{const b=M.querySelector('#syncRetry');b.disabled=true;try{const r=await api('admin-sync',{});toast(r.message||'Synchronization requested.');setTimeout(()=>{if(!d.isConnected)return;ctx.load().then(()=>{if(d.isConnected)ctx.render(true)}).catch(e=>toast(e.message,1))},3200)}catch(e){toast(e.message||'Unable to start the worker. See sync logs.',1)}finally{b.disabled=false}});
   M.querySelector('#syncResync')?.addEventListener('click',async()=>{if(!confirm('Queue all known staff and application records for a full mirror refresh?'))return;const r=await sb.rpc('admin_resync_sheet');if(r.error)return toast(r.error.message,1);toast(r.data+' records queued. Use Process pending jobs to run them.');ctx.render(true)});
  }
  return{view,wire};
 }
 window.AHAdminSync={make};
})();
