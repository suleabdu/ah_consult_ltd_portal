/* Admin dashboard: Activity log page (V20.2 split, thirteenth area). The list itself is the shared
   js/activity-log.js, also used by the HR workspace; this page only decides who may load it. */
(function(){
 'use strict';
 function make(ctx){
  const {sb,canSee}=ctx;
  const view=()=>`<h1>Activity log</h1><div id="auditBox" class="panel al-panel"><p class="sub">Loading activity…</p></div>`;
  function wire(M){
   const box=M.querySelector('#auditBox');
   if(!canSee()){box.innerHTML='<p class="sub">Your role cannot open the activity log.</p>';return}
   if(!window.AHActivityLog){box.innerHTML='<div class="warnbox">The activity log did not load. Refresh the page to try again.</div>';return}
   window.AHActivityLog.mount(box,sb);
  }
  return{view,wire};
 }
 window.AHAdminActivity={make};
})();
