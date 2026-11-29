(function () {
 'use strict';
 // Role descriptions are guidance, never an authorisation grant.
 function fields(role, esc) {
  role=role||{};
  return '<label class="f">Duties and responsibilities<textarea id="roleDuties" rows="7" maxlength="4000" placeholder="Describe the role’s responsibilities and working boundaries.">'+esc(role.duties||'')+'</textarea></label>'+
   '<label class="f">Dashboard highlight<textarea id="roleDashboardHighlight" rows="2" maxlength="200" placeholder="Summarise the role’s purpose in one clear sentence.">'+esc(role.dashboard_highlight||'')+'</textarea></label>'+
   '<p class="sub">These descriptions guide team members; actual access remains controlled by assigned permissions.</p>';
 }
 function values(root) {
  return {duties:root.querySelector('#roleDuties').value.trim(),highlight:root.querySelector('#roleDashboardHighlight').value.trim()};
 }
 function highlight(role, esc) {
  const text=role&&role.dashboard_highlight,duties=role&&role.duties;
  if(!text&&!duties)return '';
  return '<aside class="notice i role-duty-highlight" aria-label="Role guidance">'+(text?'<strong>Your role:</strong> '+esc(text):'')+(duties?'<details><summary>View duties and responsibilities</summary><p>'+esc(duties).replace(/\n/g,'<br>')+'</p></details>':'')+'</aside>';
 }
 window.AHRoleDuties={fields,values,highlight};
})();
