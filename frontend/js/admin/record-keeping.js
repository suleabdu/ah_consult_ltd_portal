/* Admin dashboard: Record keeping page (V20.6). Each rule clears one kind of old record after a chosen number of
   months. Every rule starts switched off, and the page shows how many records a rule would clear before it is
   switched on. The work is done in the database (retention_run, every night); administrators only. */
(function () {
  'use strict';
  var RULES = {
    not_admitted: ['People not admitted', 'Unpaid, expired and rejected applications, with their answers and passport photo, after a number of days without activity. Anyone admitted, archived, waiting for a decision, or who paid or says they paid is always kept.'],
    messages: ['Sent messages', 'Copies of emails, texts and WhatsApp messages that were sent, failed or cancelled. Messages still waiting are kept.'],
    notifications: ['Read notifications', 'Notices that students have already opened in their portal.'],
    whatsapp: ['WhatsApp conversations', 'Messages in the WhatsApp inbox.'],
    exam_devices: ['Exam device details', 'The browser and network details saved with each exam. Answers, scores and exam warnings are kept.']
  }, ORDER = Object.keys(RULES);
  var UNIT = function (k) { return k === 'not_admitted' ? 'days' : 'months'; }, per = function (k, n) { return Number(n) + ' ' + (Number(n) === 1 ? UNIT(k).slice(0, -1) : UNIT(k)); };
  function make(ctx) {
    var sb = ctx.sb, esc = ctx.esc, day = function (v) { return v ? new Date(v).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };
    var records = function (n) { n = Number(n || 0); return n.toLocaleString() + (n === 1 ? ' record' : ' records'); };
    function view() {
      return '<h1>Record keeping</h1><p class="sub">Choose how long old records are kept. Each rule runs every night while it is on.</p>' +
        '<div class="warnbox">Cleared records cannot be brought back. Agree each period with whoever is responsible for privacy before you switch it on.</div><div id="rkRoot" aria-live="polite"><p class="sub">Loading…</p></div>' +
        '<div class="panel"><h3>Always kept</h3><p class="sub" style="margin:0">Admitted students, payments, results, issued documents and the activity log are never cleared by these rules.</p></div>';
    }
    function card(x) {
      var t = RULES[x.key];
      return '<form class="panel rk" data-rk="' + x.key + '"><div class="rk-top"><h3>' + t[0] + '</h3><span class="pill ' + (x.enabled ? 'ok">On' : 'none">Off') + '</span></div><p class="sub">' + t[1] + '</p>' +
        '<label for="rk_' + x.key + '">Keep for (' + UNIT(x.key) + ')</label><div class="rk-row"><input class="in" id="rk_' + x.key + '" type="number" inputmode="numeric" ' + (x.key === 'not_admitted' ? 'min="1" max="365"' : 'min="3" max="120"') + ' step="1" value="' + Number(x.months) + '" required><button type="button" class="btn g" data-rk-count>Count</button></div>' +
        '<p class="rk-count" role="status">' + records(x.would_remove) + (Number(x.would_remove) === 1 ? ' is' : ' are') + ' older than ' + per(x.key, x.months) + ' now.</p>' +
        '<div class="rk-row">' + (x.enabled ? '<button class="btn" type="submit" data-on="1">Save period</button><button type="button" class="btn g" data-rk-off>Switch off</button>' : '<button class="btn" type="submit" data-on="1">Switch on</button>') + '</div>' +
        (x.last_run ? '<small>Last ran ' + esc(day(x.last_run)) + ': ' + records(x.last_removed) + ' cleared.</small>' : '') + (x.updated_by_name ? '<small>Last changed by ' + esc(x.updated_by_name) + ', ' + esc(day(x.updated_at)) + '.</small>' : '') + '</form>';
    }
    function wire(M) {
      if (!ctx.isAdmin) return;
      var root = M.querySelector('#rkRoot');
      async function load() {
        var r = await sb.rpc('retention_overview');
        if (!root.isConnected) return;
        if (r.error) { root.innerHTML = '<div class="warnbox">' + esc(r.error.message) + '</div>'; return; }
        var list = (r.data.rules || []).filter(function (x) { return RULES[x.key]; }).sort(function (a, b) { return ORDER.indexOf(a.key) - ORDER.indexOf(b.key); }), photos = Number(r.data.photos_waiting || 0);
        root.innerHTML = (photos ? '<div class="panel"><b>' + photos + ' passport photo' + (photos === 1 ? '' : 's') + ' from cleared applications still to be removed.</b> <button type="button" class="btn s" id="rkFiles">Remove now</button></div>' : '') + '<div class="rk-grid">' + list.map(card).join('') + '</div>';
        root.querySelectorAll('form[data-rk]').forEach(bind);
        var f = root.querySelector('#rkFiles');
        if (f) f.onclick = async function () { f.disabled = true; try { var x = await ctx.api('admin-delete', { kind: 'files', reason: 'Record-keeping rule' }); ctx.toast(x.removed + ' photo(s) removed.'); } catch (e) { ctx.toast(e.message, 1); } load(); };
      }
      function bind(f) {
        var key = f.dataset.rk, inp = f.querySelector('input'), out = f.querySelector('.rk-count');
        async function count() {
          if (!inp.reportValidity()) return null;
          var r = await sb.rpc('retention_count', { p_key: key, p_months: Number(inp.value) });
          if (r.error) { ctx.toast(r.error.message, 1); return null; }
          out.textContent = records(r.data) + (Number(r.data) === 1 ? ' is' : ' are') + ' older than ' + per(key, inp.value) + ' now.'; return Number(r.data || 0);
        }
        async function save(on) {
          var r = await sb.rpc('retention_save', { p_key: key, p_months: Number(inp.value), p_enabled: on });
          if (r.error) return ctx.toast(r.error.message, 1);
          ctx.toast(on ? 'Saved. The rule runs every night.' : 'Switched off. Nothing more will be cleared.'); load();
        }
        f.querySelector('[data-rk-count]').onclick = count;
        f.onsubmit = async function (e) {
          e.preventDefault(); var n = await count(); if (n === null) return;
          if (confirm(RULES[key][0] + ': clear records older than ' + per(key, inp.value) + ' every night?\n\n' + records(n) + ' will be cleared tonight. This cannot be undone.')) save(true);
        };
        var off = f.querySelector('[data-rk-off]'); if (off) off.onclick = function () { inp.value = inp.defaultValue; save(false); };
      }
      load();
    }
    return { view: view, wire: wire };
  }
  window.AHAdminRecordKeeping = { make: make };
})();
