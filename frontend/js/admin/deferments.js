/* Admin dashboard: Deferral requests page (V20.2 split, sixth area). Lists students' requests to move
   courses to a later start date. Staff who may decide admissions approve or reject (a rejection needs a
   note); the decision is made by the admin_review_deferment database function. */
(function () {
  'use strict';
  function make(ctx) {
    var sb = ctx.sb, D = ctx.D, esc = ctx.esc, can = ctx.can, askNote = ctx.askNote, toast = ctx.toast;
    var PILL = { approved: 'ok', rejected: 'bad', cancelled: 'none' };
    function person(d) {
      var f = d.applications && d.applications.form_data;
      if (f && f.firstName) return (f.firstName + ' ' + (f.surname || '')).trim();
      return (d.applications && d.applications.profiles && d.applications.profiles.full_name) || '-';
    }
    function view() {
      var rows = D.deferments || [];
      return '<h1>Deferral requests</h1><p class="sub">Review student requests. Approving a request marks the selected courses as deferred; rejecting requires an explanation.</p>' +
        (rows.length ? rows.map(function (d) {
          return '<div class="item"><div class="hd"><div><b>' + esc(person(d)) + '</b><p>' + esc((d.applications && d.applications.student_id) || '') + ' · ' + esc((d.intakes && d.intakes.label) || '') + '</p><p>' + esc((d.course_codes || []).join(', ')) + '</p></div>' +
            '<span class="pill ' + (PILL[d.status] || 'wait') + '">' + esc(d.status) + '</span></div>' +
            '<p><b>Reason:</b> ' + esc(d.reason) + '</p>' + (d.admin_note ? '<p><b>Office note:</b> ' + esc(d.admin_note) + '</p>' : '') +
            (d.status === 'pending' && can('adm') ? '<div class="row"><button type="button" class="btn s" data-def="approved" data-id="' + esc(d.id) + '">Approve</button><button type="button" class="btn s r" data-def="rejected" data-id="' + esc(d.id) + '">Reject</button></div>' : '') + '</div>';
        }).join('') : '<div class="notice i">No deferment requests.</div>');
    }
    function wire(M) {
      M.querySelectorAll('[data-def]').forEach(function (b) {
        b.onclick = async function () {
          var note = null;
          if (b.dataset.def === 'rejected') { note = await askNote('Reject deferment', 'Explain why this deferment cannot be approved.', 'Reject'); if (!note) return; }
          var row = b.closest('.row'), buttons = row ? row.querySelectorAll('button') : [b];
          buttons.forEach(function (x) { x.disabled = true; });  // no second click while the decision is saved
          var r = await sb.rpc('admin_review_deferment', { p_id: b.dataset.id, p_decision: b.dataset.def, p_note: note });
          if (r.error) { buttons.forEach(function (x) { x.disabled = false; }); return toast(r.error.message, 1); }
          toast(b.dataset.def === 'approved' ? 'Deferment approved.' : 'Deferment rejected.');
          await ctx.load(); ctx.render(true);
        };
      });
    }
    return { view: view, wire: wire };
  }
  window.AHAdminDeferments = { make: make };
})();
