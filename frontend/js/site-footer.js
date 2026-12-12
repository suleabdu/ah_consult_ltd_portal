(function () {
 'use strict';
 // Compact footer for the signed-in dashboards (Student Portal, Tutor Portal, HR workspace).
 // One slim line: copyright, the portal's notice, and the essential links. Public pages keep
 // the full homepage footer in their own markup; this file is only loaded by dashboards.
 function escapeText(value){return String(value||'').replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
 function html(notice){
  return '<footer class="site-footer dash-footer" role="contentinfo"><div class="dash-footer-in">'+
   '<span class="dash-footer-copy">&copy; <span id="yr">'+new Date().getFullYear()+'</span> <span data-org>AH Consult Ltd</span></span>'+
   (notice?'<p class="portal-footer-note">'+escapeText(notice)+'</p>':'')+
   '<nav class="dash-footer-links" aria-label="Footer"><a href="privacy.html">Privacy</a><a href="terms.html">Terms</a><a href="index.html#consult">Help &amp; contact</a></nav>'+
  '</div></footer>';
 }
 window.AHPortalFooter={html:html};
})();
