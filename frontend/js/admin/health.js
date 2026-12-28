/* Admin dashboard: System health page. Alerts first (problems the database found by itself, checked every
   five minutes by system_alert_scan), then the live counts from system_health_snapshot. No provider
   credentials, message text or names are ever shown. */
(function () {
  'use strict';
  var KPIS = [['Database', 'database'], ['Applications', 'applications'], ['Notifications 24h', 'notifications_24h'], ['Communications queued', 'communications_queued'], ['Communications failed', 'communications_failed'], ['Documents issued (30d)', 'documents_issued'], ['Audit events 24h', 'audit_24h']];
  // Where each alert is put right.
  var OPEN = { payment_not_applied: 'payments', payments_failing: 'payset', payment_claims_waiting: 'payments', messages_waiting: 'integrations', messages_failed: 'integrations', documents_failed: 'documents', no_open_intake: 'intakes' };
  function make(ctx) {
    var sb = ctx.sb, esc = ctx.esc, when = function (v) { return v ? new Date(v).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-'; };
    function view() {
      return '<h1>System health</h1><p class="sub">Problems the system has found, and live counts from the database.</p>' +
        '<section class="panel" id="healthAlerts" aria-live="polite" aria-labelledby="healthAlertsT"><h3 id="healthAlertsT">Needs attention</h3><p class="sub">Checking…</p></section>' +
        '<div id="healthKpi" class="cards" aria-live="polite"><div class="card"><small>Loading</small><b>…</b></div></div>' +
        (ctx.isAdmin ? '<div id="healthBackupRoot"></div>' : '') + '<div class="panel"><h3>What this means</h3><p class="sub" style="margin:0">The system checks itself every five minutes for stuck payments, failing jobs, server errors, messages that are not sent, a closed application form and missing backups. An alert disappears by itself when the problem is gone. The website is also checked from outside every half hour; if it does not open, GitHub emails the project owner.</p></div>';
    }
    function alerts(x) {
      var open = x.open || [], late = !x.last_scan || Date.now() - new Date(x.last_scan) > 20 * 60000, pages = ctx.pages ? ctx.pages() : [];
      var saved = x.last_backup;
      return '<h3 id="healthAlertsT">Needs attention' + (open.length ? ' (' + open.length + ')' : '') + '</h3>' +
        (late ? '<div class="warnbox" role="alert">The automatic checks have stopped running, so this list may be out of date. Last check: ' + esc(when(x.last_scan)) + '.</div>' : '') +
        (open.length ? '<ul class="al-list">' + open.map(function (a) {
          return '<li class="al-item ' + (a.severity === 'urgent' ? 'urgent' : '') + '"><div class="al-text"><span class="pill ' + (a.severity === 'urgent' ? 'bad">Urgent' : 'wait">Warning') + '</span> <b>' + esc(a.title) + '</b><p>' + esc(a.detail) + '</p><small>Since ' + esc(when(a.first_seen)) + (a.seen_at ? ' · ' + esc(a.seen_name || 'Staff') + ' is looking into it' : '') + '</small></div><div class="al-acts">' +
            (OPEN[a.key] && pages.indexOf(OPEN[a.key]) >= 0 ? '<button type="button" class="btn s" data-al-go="' + OPEN[a.key] + '">Open the page</button>' : '') +
            (ctx.isAdmin && !a.seen_at ? '<button type="button" class="btn s g" data-al-seen="' + esc(a.key) + '">I am looking into it</button>' : '') + '</div></li>';
        }).join('') + '</ul>' : late ? '' : '<p class="al-ok">Everything checked is working.</p>') +
        '<p class="sub">Last checked: ' + esc(when(x.last_scan)) + '</p>' +
        (saved ? '<p class="sub" id="healthBackup">Last database backup: <b>' + esc(when(saved.made_at)) + '</b>, with ' + esc(saved.files) + ' uploaded file' + (saved.files === 1 ? '' : 's') + (saved.tested_at ? '. Restoring was last tested ' + esc(when(saved.tested_at)) : '') + '.</p>' : '') +
        ((x.resolved || []).length ? '<details><summary>Recently fixed (' + x.resolved.length + ')</summary><ul class="act">' + x.resolved.map(function (a) { return '<li>' + esc(a.title) + ' <small>' + esc(when(a.first_seen)) + ' to ' + esc(when(a.resolved_at)) + '</small></li>'; }).join('') + '</ul></details>' : '');
    }
    function wire(M) {
      if (!ctx.canSee()) return;
      var k = M.querySelector('#healthKpi'), box = M.querySelector('#healthAlerts');
      function draw(r) {
        if (r.error) throw r.error;
        box.innerHTML = alerts(r.data || {});
        box.querySelectorAll('[data-al-go]').forEach(function (b) { b.onclick = function () { ctx.go(b.dataset.alGo); }; });
        box.querySelectorAll('[data-al-seen]').forEach(function (b) {
          b.onclick = async function () {
            b.disabled = true; var x = await sb.rpc('system_alert_seen', { p_key: b.dataset.alSeen });
            if (x.error) { b.disabled = false; return ctx.toast(x.error.message, 1); }
            ctx.toast('Marked. The outside email reminder for this alert has stopped.'); load();
          };
        });
      }
      function load() { ctx.swr('alerts', function () { return sb.rpc('system_alerts_list'); }, draw, function (e) { box.innerHTML = '<h3 id="healthAlertsT">Needs attention</h3><div class="warnbox">' + esc((e && e.message) || 'Alerts could not be loaded.') + '</div>'; }); }
      load();
      // V20.29: the backup button and the weekly reminder; their scripts arrive with this page.
      var room = M.querySelector('#healthBackupRoot');
      if (room && window.AHLater) window.AHLater('backup').then(function () { if (room.isConnected) window.AHBackup.mount(room, { sb: sb, esc: esc, toast: ctx.toast, config: ctx.config, email: ctx.email, changed: function () { load(); if (ctx.changed) ctx.changed(); } }); })
        .catch(function () { room.innerHTML = '<div class="warnbox">The backup section could not load. Refresh the page.</div>'; });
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
