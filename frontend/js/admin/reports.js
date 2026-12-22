/* Admin dashboard: Reports & analytics page (V20.2 split, ninth area). Management figures, applications by
   status and course demand, with the last figures shown at once on a later visit. Opens Student 360. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,esc,toast}=ctx;
  const view=()=>`<h1>Reports &amp; analytics</h1><p class="sub">Management KPIs, admissions conversion, academic publication and operational health — refreshed from Supabase.</p><div id="aiKpi" class="cards"><div class="card"><small>Loading</small><b>…</b></div></div><div class="two"><div class="panel"><h3>Application status</h3><div id="aiStatus"><p class="sub">Loading analytics…</p></div></div><div class="panel"><h3>Course demand</h3><div id="aiCourses"><p class="sub">Loading analytics…</p></div></div></div><div class="panel"><h3>Student 360°</h3><p class="sub">Open a complete operational student profile without navigating through multiple modules.</p><button class="btn" id="open360">Open Student 360°</button></div>`;
  function wire(M){
   const k=M.querySelector('#aiKpi'),st=M.querySelector('#aiStatus'),co=M.querySelector('#aiCourses');
   ctx.swr('intelligence',()=>Promise.all([sb.rpc('management_analytics'),sb.rpc('management_analytics_breakdown')]),([a,b])=>{if(a.error)throw a.error;if(b.error)throw b.error;const x=a.data||{},z=b.data||{};k.innerHTML=[['Applications',x.applications_total],['Approved',x.approved],['Payment value','₦'+Number(x.payment_value_ngn||0).toLocaleString()],['Students',x.approved_students],['Published results',x.published_results],['Sheet pending',x.sheet_pending]].map(q=>`<div class="card"><small>${q[0]}</small><b>${esc(q[1]??'-')}</b></div>`).join('');const ss=z.by_status||[];st.innerHTML=ss.map(q=>`<div class="bar"><span>${esc(q.status)}</span><i><s style="width:${Math.min(100,(q.total/Math.max(1,x.applications_total))*100)}%"></s></i><b>${q.total}</b></div>`).join('')||'<p class="sub">No data yet.</p>';const cc=z.by_course||[];co.innerHTML=cc.slice(0,10).map(q=>`<div class="bar"><span>${esc(q.code)}</span><i><s style="width:${Math.min(100,(q.total/Math.max(1,cc[0]?.total||1))*100)}%"></s></i><b>${q.total}</b></div>`).join('')||'<p class="sub">No course data yet.</p>';},e=>toast(e.message||'Analytics failed',1));
   M.querySelector('#open360')?.addEventListener('click',()=>ctx.openStudent360(''));
  }
  return{view,wire};
 }
 window.AHAdminReports={make};
})();
