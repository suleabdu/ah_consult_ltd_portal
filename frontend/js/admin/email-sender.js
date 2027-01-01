/* V20.36, V20.40: the platform that sends the portal's emails (Settings, Communications & AI).
   The password goes to the admin-settings function, which tests and encrypts it. It is never shown again. */
(function () {
  'use strict';
  // Known platforms: the server is filled in. "user" is what to type as the user name (a value in "login" is always the same).
  var LIST = [
    { k: 'brevo', n: 'Brevo, with an API key', secret: 'API key', help: ['Create an account at <a href="https://www.brevo.com" target="_blank" rel="noopener noreferrer">brevo.com</a> and add your email address as a sender.', 'Open <b>SMTP &amp; API</b>, then <b>API keys</b>, and create a key. It starts with <b>xkeysib-</b>.', 'In Brevo, open <b>Settings</b>, <b>Security</b>, then <b>Authorized IPs</b>, and turn off the blocking of unknown addresses. The portal’s server does not have one fixed address.', 'Copy the whole key here. No user name is needed.'] },
    { k: 'brevosmtp', n: 'Brevo, with an SMTP key', host: 'smtp-relay.brevo.com', user: 'The Login on Brevo’s SMTP tab. Often it is not your own email.', secret: 'SMTP key', help: ['Create an account at <a href="https://www.brevo.com" target="_blank" rel="noopener noreferrer">brevo.com</a> and add your email address as a sender.', 'Open <b>SMTP &amp; API</b>, then <b>SMTP</b>, and create an SMTP key. It starts with <b>xsmtpsib-</b>.', 'In Brevo, open <b>Settings</b>, <b>Security</b>, then <b>Authorized IPs</b>, and turn off the blocking of unknown addresses. The portal’s server does not have one fixed address.', 'Copy the login and the key here.'] },
    { k: 'zohopro', n: 'Zoho Mail, paid with your own domain', host: 'smtppro.zoho.com', secret: 'Password', help: ['Use the full address and the password of the Zoho mailbox.', 'If that account has two-step sign-in, create an app password in Zoho and use it here.', 'Zoho shows your server in its mail settings. If it is another one, choose <b>Add another platform</b> and type it.'] },
    { k: 'zoho', n: 'Zoho Mail, free or personal', host: 'smtp.zoho.com', secret: 'Password', help: ['Use the address and password of the Zoho mailbox.', 'If that account has two-step sign-in, create an app password in Zoho and use it here.'] },
    { k: 'sendgrid', n: 'SendGrid', host: 'smtp.sendgrid.net', login: 'apikey', secret: 'API key', help: ['Verify your email address as a sender in SendGrid.', 'Create an API key that may send mail, and copy it here.'] },
    { k: 'mailgun', n: 'Mailgun', host: 'smtp.mailgun.org', user: 'The SMTP login of your domain in Mailgun.', secret: 'SMTP password', help: ['Mailgun needs a web domain that you own and have verified there.', 'Copy the SMTP login and password of that domain here.'] },
    { k: 'mailjet', n: 'Mailjet', host: 'in-v3.mailjet.com', user: 'Your Mailjet API key.', secret: 'Secret key', help: ['Add your email address as a sender in Mailjet.', 'Copy the API key and the secret key here.'] },
    { k: 'resend', n: 'Resend', secret: 'API key', help: ['Resend needs a web domain that you own and have verified there.', 'Create an API key and copy it here.'] },
    { k: 'gmail', n: 'Gmail or Google Workspace', secret: 'App password', help: ['Turn on 2-Step Verification in that Google account.', 'Open <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer">Google app passwords</a> and create one. The normal password does not work.', 'If Google does not offer app passwords for your account, as on many work accounts, choose another platform above.'] },
    { k: 'other', n: 'Add another platform', secret: 'Password or key', user: 'Leave empty if it is the email address.', help: ['Look for “SMTP” in the platform’s settings or help pages. It shows the server, the port, the user name and the password.', 'Ports 25 and 587 cannot be used here. If the platform offers no other port, it will not work.'] }
  ];
  var PORTS = [[465, '465 (SSL)'], [2465, '2465 (SSL)'], [2525, '2525 (TLS)'], [2587, '2587 (TLS)']];
  function which(s) { if (!s) return 'brevo'; if (s.provider !== 'smtp') return s.provider; var x = LIST.find(function (p) { return p.host && p.host === s.host && (s.port || 465) === 465; }); return x ? x.k : 'other'; }
  function title(s) { return s.platform || (LIST.find(function (p) { return p.k === which(s); }) || {}).n; }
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
      else if (on) state = '<p class="es-state is-on"><b>On</b> Emails are sent from ' + esc(s.from_name) + ', ' + esc(s.from_email) + (which(s) === 'other' && !s.platform ? '' : ', through ' + esc(title(s))) + '</p>';
      else state = '<p class="es-state is-off"><b>Off</b> ' + esc(s.from_email) + ' is saved, but no email is being sent.</p>';
      root.innerHTML = '<section class="panel es" aria-labelledby="esTitle"><h2 id="esTitle">Email sender</h2><p class="sub">One email platform sends every message to students and staff, including account confirmations, forgotten-password links and staff invitations.</p>' + state +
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
      var now = which(s); s = s || { from_name: 'AH Student Hub' };
      return '<form class="es-form" novalidate><label>Sent with<select class="in" name="provider">' + LIST.map(function (p) { return '<option value="' + p.k + '"' + (p.k === now ? ' selected' : '') + '>' + p.n + '</option>'; }).join('') + '</select></label>' +
        '<label data-for="other">Platform name<input class="in" name="platform" maxlength="60" autocomplete="off" placeholder="For example, SMTP2GO" value="' + esc(s.platform || '') + '"></label>' +
        '<label>Email address<input class="in" type="email" name="from_email" maxlength="254" autocomplete="off" value="' + esc(s.from_email || '') + '"><small>Messages come from this address.</small></label>' +
        '<label>Name people see<input class="in" name="from_name" maxlength="80" autocomplete="off" value="' + esc(s.from_name || '') + '"></label>' +
        '<label data-for="other">Mail server<input class="in" name="host" maxlength="253" autocomplete="off" placeholder="mail.example.com" value="' + esc(s.host || '') + '"></label>' +
        '<label data-for="other">Port<select class="in" name="port">' + PORTS.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === (s.port || 465) ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select></label>' +
        '<label data-es-user>User name<input class="in" name="username" maxlength="254" autocomplete="off" value="' + esc(s.username || '') + '"><small></small></label>' +
        '<label><span data-es-secret></span><input class="in" type="password" name="secret" maxlength="500" autocomplete="new-password"' + (s.secret_hint ? ' placeholder="Saved. Leave empty to keep it"' : '') + '></label>' +
        '<div class="es-help"><b>How to set it up</b><ol></ol></div>' +
        '<div class="row"><button class="btn" type="submit">Test and save</button>' + (d.sender ? '<button type="button" class="btn g" data-es="back">Go back</button>' : '') + '</div><small>A test email is sent to your own address first. Nothing is saved if it fails.</small></form>';
    }
    function send(body) { return o.api('admin-settings', Object.assign({ action: 'email_save' }, body)); }
    function wireForm() {
      var f = root.querySelector('form'), b = f.querySelector('[type=submit]');
      var one = function () { return LIST.find(function (p) { return p.k === f.elements.provider.value; }); };
      function kind() {
        var p = one(), u = f.querySelector('[data-es-user]'); f.querySelectorAll('[data-for]').forEach(function (e) { e.hidden = e.dataset.for !== p.k; }); u.hidden = !p.user; u.querySelector('small').textContent = p.user || '';
        f.querySelector('[data-es-secret]').textContent = p.secret; f.querySelector('.es-help ol').innerHTML = p.help.map(function (x) { return '<li>' + x + '</li>'; }).join('');
      }
      f.elements.provider.onchange = function () { f.elements.username.value = ''; f.elements.secret.value = ''; say(''); kind(); }; kind();
      var back = f.querySelector('[data-es=back]'); if (back) back.onclick = function () { editing = false; draw(); };
      f.onsubmit = function (e) {
        e.preventDefault(); var v = {}, p = one(); ['platform', 'from_email', 'from_name', 'host', 'port', 'username', 'secret'].forEach(function (k) { v[k] = f.elements[k].value.trim(); });
        v.port = Number(v.port); v.provider = /^(gmail|resend|brevo)$/.test(p.k) ? p.k : 'smtp'; if (p.host) { v.host = p.host; v.port = 465; v.platform = p.n; } if (!p.user) v.username = p.login || '';
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.from_email)) { say('Enter the email address that messages come from.'); f.elements.from_email.focus(); return; }
        if (p.k === 'other' && !v.platform) { say('Type the name of the platform.'); f.elements.platform.focus(); return; }
        if (p.k === 'other' && !v.host) { say('Type the mail server, for example mail.example.com.'); f.elements.host.focus(); return; }
        if (p.user && p.k !== 'other' && !v.username) { say('Enter the user name. ' + p.user); f.elements.username.focus(); return; }
        if (!v.secret && !(d.sender && d.sender.secret_hint && which(d.sender) === p.k)) { say('Enter the ' + p.secret.replace(/^[A-Z](?=[a-z])/, function (c) { return c.toLowerCase(); }) + '.'); f.elements.secret.focus(); return; }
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
      on('test', function () { act(async function () { var r = await send({ provider: s.provider, platform: s.platform, port: s.port, host: s.host, username: s.username, from_email: s.from_email, from_name: s.from_name }); said = 'The test email was sent to ' + r.tested_to + '. Check that it arrived.'; }); });
      on('send', function () { act(async function () { await rpc('email_sender_start', { p_waiting: 'send', p_expected: d.waiting }); said = d.waiting ? many(d.waiting) + ' will go out in the next few minutes.' : ''; }, 'Emails are on.'); });
      on('cancel', function () { if (window.confirm('Cancel ' + many(d.waiting) + '? They will never be sent.')) act(async function () { await rpc('email_sender_start', { p_waiting: 'cancel', p_expected: d.waiting }); said = ''; }, 'Emails are on.'); });
      on('off', function () { if (window.confirm('Turn emails off? New messages wait until you turn them on again, and forgotten-password links cannot be sent.')) act(async function () { await rpc('email_sender_stop', { p_forget: false }); said = ''; }, 'Emails are off.'); });
      on('forget', function () { if (window.confirm('Remove this email platform and its saved password?')) act(async function () { await rpc('email_sender_stop', { p_forget: true }); said = ''; }, 'Email sender removed.'); });
    }
    root.innerHTML = '<section class="panel"><h2>Email sender</h2><p class="sub" role="status">Loading…</p></section>'; load(); if (o.done) o.done();
  }
  window.AHEmailSender = { mount: mount };
})();
