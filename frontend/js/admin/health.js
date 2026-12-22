/* Admin dashboard: System health page (V20.2 split, seventh area). Shows the live counts from the
   system_health_snapshot database function: database, notifications, outbound messages, Google Sheet
   mirror, documents and the activity log. No provider credentials are ever shown. */
(function () {
  'use strict';
  var KPIS = [['Database', 'database'], ['Applications', 'applications'], ['Notifications 24h', 'notifications_24h'], ['Communications queued', 'communications_queued'], ['Communications failed', 'communications_failed'], ['Sheet pending', 'sheet_pending'], ['Sheet failed', 'sheet_failed'], ['Documents issued (30d)', 'documents_issued'], ['Audit events 24h', 'audit_24h']];
  function make(ctx) {
    var sb = ctx.sb, esc = ctx.esc;
    function view() {
      return '<h1>System health</h1><p class="sub">Operational heartbeat for the database, notification pipeline, outbound communications, documents, audit trail and Google Sheets mirror.</p>' +
        '<div id="healthKpi" class="cards" aria-live="polite"><div class="card"><small>Loading</small><b>…</b></div></div>' +
        '<div class="panel"><h3>What this means</h3><p class="sub" style="margin:0">Green/zero queues indicate a healthy operating state. Failed communication or Sheet jobs should be investigated before manual reconciliation. Provider credentials are never displayed here.</p></div>';
    }
    function wire(M) {
      if (!ctx.canSee()) return;
      var k = M.querySelector('#healthKpi');
      ctx.swr('health', function () { return sb.rpc('system_health_snapshot'); }, function (r) {
        if (r.error) throw r.error;
        var x = r.data || {};
        k.innerHTML = KPIS.map(function (q) { var v = x[q[1]]; return '<div class="card"><small>' + q[0] + '</small><b>' + esc(v == null ? '-' : v) + '</b></div>'; }).join('');
      }, function (e) { k.innerHTML = '<div class="warnbox">' + esc((e && e.message) || 'Unable to load system health.') + '</div>'; });
    }
    return { view: view, wire: wire };
  }
  window.AHAdminHealth = { make: make };
})();
