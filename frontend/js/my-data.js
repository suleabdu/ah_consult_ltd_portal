/* "Your information": a student or applicant downloads a copy of their own records (V20.6). Shared by the Student
   Portal profile and the application page profile. The password is checked again on a separate, unsaved sign-in; the
   database (my_data_export) refuses the request without a password entry from the last ten minutes. */
(function () {
  'use strict';
  var esc = function (v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var NAMES = { profile: 'Your account', message_choices: 'How we may contact you', applications: 'Applications', payments: 'Payments', added_courses: 'Added courses', profile_changes: 'Changes to your details', deferral_requests: 'Deferral requests', attendance: 'Attendance', assignments: 'Assignments', results: 'Results', exams: 'Exams', documents: 'Documents issued to you', messages: 'Messages from us', feedback_given: 'Feedback you gave', job_applications: 'Job applications' };
  var label = function (k) { var t = String(k).replace(/_ngn$/, ' (₦)').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase(); };
  function value(v) {
    if (v === true) return 'Yes'; if (v === false) return 'No'; if (v == null || v === '') return '-';
    if (Array.isArray(v)) return v.length ? (typeof v[0] === 'object' ? v.map(table).join('') : esc(v.join(', '))) : 'None';
    if (typeof v === 'object') return table(v);
    if (/^\d{4}-\d\d-\d\dT/.test(v)) return esc(new Date(v).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }));
    return esc(v).replace(/\n/g, '<br>');
  }
  function table(o) { return '<table>' + Object.keys(o).map(function (k) { return '<tr><th scope="row">' + esc(label(k)) + '</th><td>' + value(o[k]) + '</td></tr>'; }).join('') + '</table>'; }
  // One page that opens in any browser and prints cleanly.
  function page(d) {
    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>My information - Student Hub</title><style>body{font:16px/1.55 system-ui,Arial,sans-serif;max-width:900px;margin:0 auto;padding:24px 16px;color:#151f28}.hub-word{font-size:26px;font-weight:700;margin:0 0 10px;padding-bottom:8px;border-bottom:3px solid #945f08;color:#23252b}.hub-word b{color:#a76e0c}h1{margin:0 0 4px}h2{margin:32px 0 8px;border-bottom:3px solid #945f08;padding-bottom:4px}table{border-collapse:collapse;width:100%;margin:0 0 14px}th,td{border:1px solid #d9d9d6;padding:7px 10px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{width:34%;background:#f6f5f2;font-weight:600}td table{margin:4px 0}@media print{h2{break-after:avoid}tr{break-inside:avoid}}</style></head><body><p class="hub-word"><span>Student</span> <b>Hub</b></p><h1>My information</h1><p>Made on ' + value(d.made_at) + '. Keep this file private.</p>' +
      Object.keys(NAMES).map(function (k) { var v = d[k]; return '<h2>' + NAMES[k] + '</h2>' + (v == null || (Array.isArray(v) && !v.length) ? '<p>Nothing recorded.</p>' : value(v)); }).join('') + '</body></html>';
  }
  function give(text, type, name) {
    var a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: type }));
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 30000);
  }
  // A second client with its own memory-only session, so the page's own sign-in is never touched.
  function checker(cfg) { return window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'ah-my-data' } }); }
  function mount(root, o) {
    if (!root) return;
    root.innerHTML = '<section class="panel md" aria-labelledby="mdT"><h3 id="mdT">Your information</h3><p class="sub">Download a copy of everything we hold about you: your details, applications, payments, attendance, results and messages.</p><button type="button" class="btn g" id="mdOpen">Download my information</button>' +
      '<form id="mdForm" hidden><label for="mdPw">Enter your password to continue</label><div class="md-row"><input class="in" id="mdPw" type="password" autocomplete="current-password" required aria-describedby="mdMsg"><button class="btn" type="submit">Download</button></div><p class="md-msg" id="mdMsg" role="alert"></p></form><div id="mdDone" role="status"></div></section>';
    var q = function (s) { return root.querySelector(s); }, f = q('#mdForm'), pw = q('#mdPw'), msg = q('#mdMsg');
    q('#mdOpen').onclick = function () { f.hidden = false; q('#mdOpen').hidden = true; pw.focus(); };
    pw.oninput = function () { msg.textContent = ''; pw.removeAttribute('aria-invalid'); };
    f.onsubmit = async function (e) {
      e.preventDefault(); var b = f.querySelector('button'), bad = function (t) { msg.textContent = t; pw.setAttribute('aria-invalid', 'true'); pw.focus(); };
      if (!pw.value) return bad('Enter your password.');
      b.disabled = true; b.textContent = 'Preparing…'; msg.textContent = '';
      var c = (o.client || checker)(o.config || {});
      try {
        var s = await c.auth.signInWithPassword({ email: o.email, password: pw.value });
        if (s.error) return bad(/invalid|credentials/i.test(s.error.message) ? 'That password is not correct.' : 'Your password could not be checked. Check your internet connection and try again.');
        var r = await c.rpc('my_data_export');
        if (r.error) return bad(r.error.message || 'Your information could not be prepared. Try again.');
        var name = 'my-information-' + new Date().toISOString().slice(0, 10);
        give(page(r.data), 'text/html;charset=utf-8', name + '.html');
        f.hidden = true; q('#mdDone').innerHTML = '<p class="md-ok"><b>Your file is downloaded.</b> Open it in any browser to read or print it. Keep it private.</p><button type="button" class="btn s g" id="mdJson">Also download as a data file (JSON)</button>';
        q('#mdJson').onclick = function () { give(JSON.stringify(r.data, null, 2), 'application/json', name + '.json'); };
      } catch (_) { bad('Your information could not be prepared. Check your internet connection and try again.'); }
      finally { pw.value = ''; b.disabled = false; b.textContent = 'Download'; try { c.auth.signOut({ scope: 'local' }); } catch (_) { /* memory-only session */ } }
    };
  }
  window.AHMyData = { mount: mount, page: page };
})();
