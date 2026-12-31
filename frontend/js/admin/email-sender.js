/* V20.36: the mailbox that sends the portal's emails (Settings, Communications & AI).
   The password goes to the admin-settings function, which tests and encrypts it. It is never shown again. */
(function () {
  'use strict';
  var KINDS = [['gmail', 'Gmail or Google Workspace'], ['smtp', 'Another mailbox'], ['resend', 'Resend']];
  var when = function (x) { return new Date(x).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
  var many = function (n) { return n + ' email' + (n === 1 ? '' : 's'); };

  function mount(o) {
    var root = o.root, esc = o.esc, d = null, editing = false, said = '';
    async function rpc(name, args) { var r = await o.sb.rpc(name, args); if (r.error) throw new Error(r.error.message); return r.data; }
    async function load() {
      try { d = await rpc('email_sender_get'); } catch (e) { if (root.isConnected) root.innerHTML = '<section class="panel"><h2>Email sender</h2><p class="ih-err" role="alert">' + esc(e.message) + '</p></section>'; return; }
      if (root.isConnected) draw();
    }
    async function act(work, note) {
      var all = [].slice.call(root.querySelectorAll('button')); all.forEach(function (b) { b.disabled = true; }); say('');
      try { await work(); if (note) o.toast(note); editing = false; await load(); if (o.done) o.done(); } catch (e) { say(e.message); all.forEach(function (b) { b.disabled = false; }); }
    }
    function say(t) { var e = root.querySelector('[data-es-err]'); if (e) { e.textContent = t; e.hidden = !t; } }

    function draw() {
      var s = d.sender, on = s && s.active && d.allowed, form = editing || !s, state;
      if (!s) state = '<p class="es-state is-off"><b>Not set up</b> No email is being sent' + (d.waiting ? '. ' + many(d.waiting) + (d.waiting === 1 ? ' is' : ' are') + ' waiting.' : '.') + '</p>';
      else if (s.last_error && s.active) state = '<p class="es-state is-bad"><b>Not working</b> ' + esc(s.last_error) + '</p>';
      else if (on) state = '<p class="es-state is-on"><b>On</b> Emails are sent from ' + esc(s.from_name) + ', ' + esc(s.from_email) + '</p>';
      else state = '<p class="es-state is-off"><b>Off</b> ' + esc(s.from_email) + ' is saved, but no email is being sent.</p>';
      root.innerHTML = '<section class="panel es" aria-labelledby="esTitle"><h2 id="esTitle">Email sender</h2><p class="sub">One mailbox sends every message to students and staff, including forgotten-password links and staff invitations.</p>' + state +
        (said ? '<p class="es-said" role="status">' + esc(said) + '</p>' : '') + (s && !form ? saved(s, on) : fields(s)) + '<p class="ih-err" role="alert" data-es-err hidden></p></section>';
      if (form) wireForm(s); else wireSaved(s);
    }
    function saved(s, on) {
      var line = '<p class="sub">Last test: ' + esc(when(s.tested_at)) + ', to ' + esc(s.tested_to) + '. ' + (d.last_sent ? 'Last email sent: ' + esc(when(d.last_sent)) + '.' : 'No email has been sent yet.') + (d.waiting && on ? ' ' + many(d.waiting) + ' waiting to go out.' : '') + '</p>';
      if (on) return line + '<div class="row"><button type="button" class="btn" data-es="test">Send me a test</button><button type="button" class="btn g" data-es="edit">Change</button><button type="button" class="btn g" data-es="off">Turn off</button></div>';
      return line + (d.waiting ? '<p><b>' + many(d.waiting) + (d.waiting === 1 ? ' is' : ' are') + ' already waiting.</b> Send or cancel ' + (d.waiting === 1 ? 'it' : 'them') + ' as you turn emails on.</p><div class="row"><button type="button" class="btn" data-es="send">Turn on and send</button><button type="button" class="btn g" data-es="cancel">Turn on and cancel</button>'
        : '<div class="row"><button type="button" class="btn" data-es="send">Turn on</button>') + '<button type="button" class="btn g" data-es="edit">Change</button><button type="button" class="btn r" data-es="forget">Remove</button></div>';
    }
    function fields(s) {
      s = s || { provider: 'gmail', from_name: 'AH Student Hub' };
      return '<form class="es-form" novalidate><label>Sent with<select class="in" name="provider">' + KINDS.map(function (k) { return '<option value="' + k[0] + '"' + (k[0] === s.provider ? ' selected' : '') + '>' + k[1] + '</option>'; }).join('') + '</select></label>' +
        '<label>Email address<input class="in" type="email" name="from_email" maxlength="254" autocomplete="off" value="' + esc(s.from_email || '') + '"><small>Messages come from this address.</small></label>' +
        '<label>Name people see<input class="in" name="from_name" maxlength="80" autocomplete="off" value="' + esc(s.from_name || '') + '"></label>' +
        '<label data-for="smtp">Mail server<input class="in" name="host" maxlength="253" autocomplete="off" placeholder="mail.example.com" value="' + esc(s.host || '') + '"><small>It must accept SSL on port 465.</small></label>' +
        '<label data-for="smtp">User name (optional)<input class="in" name="username" maxlength="254" autocomplete="off" value="' + esc(s.username || '') + '"><small>Leave empty if it is the email address.</small></label>' +
        '<label><span data-es-secret></span><input class="in" type="password" name="secret" maxlength="500" autocomplete="new-password"' + (s.secret_hint ? ' placeholder="Saved. Leave empty to keep it"' : '') + '></label>' +
        '<div class="es-help" data-for="gmail"><b>How to get an app password</b><ol><li>Turn on 2-Step Verification in that Google account.</li><li>Open <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">Google app passwords</a>, type AH Portal and press Create.</li><li>Copy the 16 letters here. The normal Gmail password does not work.</li></ol></div>' +
        '<div class="es-help" data-for="resend"><p>Resend needs a web domain that you own and have verified there.</p></div>' +
        '<div class="row"><button class="btn" type="submit">Test and save</button>' + (d.sender ? '<button type="button" class="btn g" data-es="back">Go back</button>' : '') + '</div><small>A test email is sent to your own address first. Nothing is saved if it fails.</small></form>';
    }
    function send(body) { return o.api('admin-settings', Object.assign({ action: 'email_save' }, body)); }
    function wireForm() {
      var f = root.querySelector('form'), b = f.querySelector('[type=submit]');
      function kind() { var k = f.elements.provider.value; f.querySelectorAll('[data-for]').forEach(function (e) { e.hidden = e.dataset.for !== k; }); f.querySelector('[data-es-secret]').textContent = k === 'gmail' ? 'App password' : k === 'resend' ? 'API key' : 'Password'; }
      f.elements.provider.onchange = kind; kind();
      var back = f.querySelector('[data-es=back]'); if (back) back.onclick = function () { editing = false; draw(); };
      f.onsubmit = function (e) {
        e.preventDefault(); var v = {}; ['provider', 'from_email', 'from_name', 'host', 'username', 'secret'].forEach(function (k) { v[k] = f.elements[k].value.trim(); });
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.from_email)) { say('Enter the email address that messages come from.'); f.elements.from_email.focus(); return; }
        b.textContent = 'Testing…';
        act(async function () {
          var r = await send(v); said = 'The test email was sent to ' + r.tested_to + '. Check that it arrived.';
          var now = await rpc('email_sender_get'); if (!now.sender.active && !now.waiting) await rpc('email_sender_start', { p_waiting: 'send', p_expected: 0 });
        }, 'Email sender saved.').then(function () { b.textContent = 'Test and save'; });
      };
    }
    function wireSaved(s) {
      var on = function (k, fn) { var b = root.querySelector('[data-es=' + k + ']'); if (b) b.onclick = fn; };
      on('edit', function () { editing = true; said = ''; draw(); });
      on('test', function () { act(async function () { var r = await send({ provider: s.provider, host: s.host, username: s.username, from_email: s.from_email, from_name: s.from_name }); said = 'The test email was sent to ' + r.tested_to + '. Check that it arrived.'; }); });
      on('send', function () { act(async function () { await rpc('email_sender_start', { p_waiting: 'send', p_expected: d.waiting }); said = d.waiting ? many(d.waiting) + ' will go out in the next few minutes.' : ''; }, 'Emails are on.'); });
      on('cancel', function () { if (window.confirm('Cancel ' + many(d.waiting) + '? They will never be sent.')) act(async function () { await rpc('email_sender_start', { p_waiting: 'cancel', p_expected: d.waiting }); said = ''; }, 'Emails are on.'); });
      on('off', function () { if (window.confirm('Turn emails off? New messages wait until you turn them on again, and forgotten-password links cannot be sent.')) act(async function () { await rpc('email_sender_stop', { p_forget: false }); said = ''; }, 'Emails are off.'); });
      on('forget', function () { if (window.confirm('Remove this mailbox and its saved password?')) act(async function () { await rpc('email_sender_stop', { p_forget: true }); said = ''; }, 'Email sender removed.'); });
    }
    root.innerHTML = '<section class="panel"><h2>Email sender</h2><p class="sub" role="status">Loading…</p></section>'; load(); if (o.done) o.done();
  }
  window.AHEmailSender = { mount: mount };
})();
