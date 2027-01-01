/* V20.47: WhatsApp (Settings, Communications & AI): connect it, send approved templates, answer people, see what was sent.
   Keys go to the admin-communications function, which checks them with Meta and encrypts them. They are never shown again. */
(function () {
  'use strict';
  var when = function (x) { return new Date(x).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
  var people = function (n) { return n + (n === 1 ? ' person' : ' people'); };
  var STATE = { preparing: 'Being prepared', queued: 'Being sent', completed: 'Sent', failed: 'Not sent', cancelled: 'Cancelled' };
  var link = function (u, t) { return '<a href="' + u + '" target="_blank" rel="noopener noreferrer">' + t + '</a>'; };
  var HELP = ['Open ' + link('https://developers.facebook.com/apps', 'Meta for Developers') + ', create a <b>Business</b> app and add <b>WhatsApp</b> to it.',
    'Under <b>WhatsApp</b>, then <b>API Setup</b>, add your business phone number. Copy the <b>Phone number ID</b> and the <b>WhatsApp Business Account ID</b>.',
    'In ' + link('https://business.facebook.com/settings/system-users', 'System users') + ', create a system user, give it the app and the WhatsApp account, and generate a token that never expires. It needs <b>whatsapp_business_messaging</b> and <b>whatsapp_business_management</b>. The token on the API Setup page stops working after a day.',
    'Under <b>App settings</b>, then <b>Basic</b>, copy the <b>App secret</b>.',
    'Choose a verify token: any words of your own. Press <b>Check and save</b>.',
    'Back in Meta, under <b>WhatsApp</b>, then <b>Configuration</b>, paste the address below as the <b>Callback URL</b> with the same verify token, and turn on <b>messages</b>. Replies and delivery reports come in this way.',
    'In ' + link('https://business.facebook.com/wa/manage/message-templates/', 'WhatsApp Manager') + ', create message templates and wait until Meta approves them. Add a payment method there too.'];

  function mount(o) {
    var root = o.root, esc = o.esc, d = null, list = null, editing = false, said = '', typed = {}, chosen = '', picked = {};
    var $ = function (q) { return root.querySelector(q); }, $$ = function (q) { return [].slice.call(root.querySelectorAll(q)); };
    var api = function (action, body) { return o.api('admin-communications', Object.assign({ action: action }, body)); };
    var key = function (t) { return t.name + '|' + t.language; }, now = function () { return (list || []).find(function (t) { return t.ok && key(t) === chosen; }); };
    async function load() {
      try { d = await api('overview'); } catch (e) { if (root.isConnected) root.innerHTML = '<p class="ih-err" role="alert">' + esc(e.message) + '</p><button type="button" class="btn g" data-wa="again">Try again</button>'; if ($('[data-wa=again]')) $('[data-wa=again]').onclick = load; return; }
      if (!root.isConnected) return; draw(); if (on()) readTemplates();
    }
    var on = function () { return d.provider.enabled; }, agreed = function () { return d.recipients.students.concat(d.recipients.staff).filter(function (r) { return r.whatsapp_available; }); };
    function say(where, t) { var e = $('[data-wa-err=' + where + ']'); if (e) { e.textContent = t; e.hidden = !t; } }
    async function act(where, work, note) {
      var all = $$('button'); all.forEach(function (b) { b.disabled = true; }); say(where, '');
      try { await work(); if (note) o.toast(note); await load(); return true; } catch (e) { say(where, e.message); return false; } finally { all.forEach(function (b) { b.disabled = false; }); }
    }
    function err(k) { return '<p class="ih-err" role="alert" data-wa-err="' + k + '" hidden></p>'; }

    function draw() {
      var p = d.provider, form = editing || !p.configured;
      root.innerHTML = '<div class="es wa">' + (!p.configured ? '<p class="es-state is-off"><b>Not connected</b> No WhatsApp message can be sent or received.</p>'
        : p.enabled ? '<p class="es-state is-on"><b>On</b> Messages are sent from ' + esc(p.number_label || 'your WhatsApp number') + '</p>' : '<p class="es-state is-off"><b>Off</b> The connection is saved, but nothing is being sent.</p>') +
        (said ? '<p class="es-said" role="status">' + esc(said) + '</p>' : '') + (form ? connect(p) : '<div class="row"><button type="button" class="btn' + (p.enabled ? ' g' : '') + '" data-wa="edit">' + (p.enabled ? 'Change the connection' : 'Turn on') + '</button>' + (p.enabled ? '<button type="button" class="btn g" data-wa="off">Turn off</button>' : '') + '</div>' + err('top')) +
        (p.enabled && !form ? send() + replies() : '') + sent() + '</div>';
      wire();
    }
    function connect(p) {
      var h = p.secret_hints || {}, secret = function (k, label, note) { return '<label>' + label + '<input class="in" type="password" name="' + k + '" maxlength="2000" autocomplete="new-password"' + (h[k] ? ' placeholder="Saved. Leave empty to keep it"' : '') + '>' + (note ? '<small>' + note + '</small>' : '') + '</label>'; };
      return '<form class="es-form" data-wa-form novalidate><div class="es-help"><b>How to set it up</b><ol>' + HELP.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ol></div>' +
        '<label>Phone number ID<input class="in" name="phone_number_id" inputmode="numeric" maxlength="40" autocomplete="off" value="' + esc(p.phone_number_id || '') + '"><small>A long number from Meta, not the phone number.</small></label>' +
        '<label>WhatsApp Business Account ID<input class="in" name="business_account_id" inputmode="numeric" maxlength="40" autocomplete="off" value="' + esc(p.business_account_id || '') + '"></label>' +
        secret('access_token', 'Access token') + secret('app_secret', 'App secret') + secret('verify_token', 'Verify token', 'Type the same words in Meta.') +
        '<label>Callback URL for Meta<input class="in" name="callback" readonly value="' + esc(o.hook) + '"><button type="button" class="btn g" data-wa="copy">Copy the address</button></label>' +
        '<label class="wa-wide wa-tick"><input type="checkbox" name="bot"' + (p.chatbot_enabled !== false ? ' checked' : '') + '> Answer simple questions automatically (courses, applications, payments)</label>' +
        '<label class="wa-wide">Reply when someone asks for a person<textarea class="in" name="handoff" rows="2" maxlength="500">' + esc(p.chatbot_handoff_text || 'Thank you. A member of the AH Consult team will respond during office hours.') + '</textarea></label>' +
        '<div class="row"><button class="btn" type="submit">Check and save</button>' + (p.configured ? '<button type="button" class="btn g" data-wa="back">Go back</button>' : '') + '</div><small>The details are checked with Meta first. Nothing is saved if a check fails.</small></form>' + err('form');
    }
    function send() {
      var yes = agreed(), no = d.recipients.students.length + d.recipients.staff.length - yes.length;
      return '<section aria-labelledby="waSendTitle"><h3 id="waSendTitle">Send a message</h3><p class="sub">WhatsApp only lets a business write first with a template that Meta has approved. Only people who agreed to WhatsApp messages are listed.</p><div class="es-form">' +
        '<label class="wa-wide">Template<select class="in" data-wa-template disabled><option>Loading your templates…</option></select></label><div class="wa-wide" data-wa-blanks></div>' +
        '<fieldset class="wa-wide wa-people"><legend>Send to</legend>' + (yes.length ? '<label class="wa-tick"><input type="checkbox" data-wa-all> Everyone listed (' + yes.length + ')</label><div class="wa-list">' + yes.map(function (r) { return '<label class="wa-tick"><input type="checkbox" data-wa-to="' + esc(r.kind + ':' + r.id) + '"' + (picked[r.kind + ':' + r.id] ? ' checked' : '') + '><span>' + esc(r.label) + '<small>' + esc([r.reference, r.phone_hint].filter(Boolean).join(', ')) + '</small></span></label>'; }).join('') + '</div>' : '<p class="sub">Nobody has agreed to WhatsApp messages yet.</p>') +
        (no ? '<p class="sub">' + people(no) + (no === 1 ? ' is' : ' are') + ' not listed, because they did not agree or have no WhatsApp number. Students agree on the application form.</p>' : '') + '</fieldset>' +
        '<label>Name for your own records<input class="in" data-wa-subject maxlength="140" autocomplete="off" placeholder="For example, January welcome" value="' + esc(typed.subject || '') + '"></label><label>Your WhatsApp number, for a test<input class="in" type="tel" data-wa-phone maxlength="20" autocomplete="off" placeholder="08012345678" value="' + esc(typed.phone || '') + '"></label>' +
        '<div class="row"><button type="button" class="btn" data-wa="send">Send</button><button type="button" class="btn g" data-wa="test">Send me a test</button></div></div>' + err('send') + '</section>';
    }
    function blanks() {
      var t = now(), box = $('[data-wa-blanks]'); if (!box) return;
      if (!t) { box.innerHTML = ''; return; }
      box.innerHTML = '<div class="wa-bubble" aria-label="The message" aria-live="polite"></div>' + (t.vars.length ? '<div class="es-form">' + t.vars.map(function (v) { return '<label>Blank ' + esc(v.replace(/_/g, ' ')) + '<input class="in" data-wa-var="' + esc(v) + '" maxlength="600" autocomplete="off" value="' + esc(typed[chosen + v] || '') + '"></label>'; }).join('') + '<small>Type {name} where each person’s first name should stand.</small></div>' : '');
      var show = function () { $('.wa-bubble').textContent = t.text.replace(/\{\{\s*(\w+)\s*\}\}/g, function (m, v) { return typed[chosen + v] || m; }); };
      $$('[data-wa-var]').forEach(function (i) { i.oninput = function () { typed[chosen + i.dataset.waVar] = i.value; show(); }; }); show();
    }
    async function readTemplates() {
      var s = $('[data-wa-template]'); if (!s) return;
      try { list = (await api('templates')).templates; } catch (e) { list = null; s = $('[data-wa-template]'); if (s) s.innerHTML = '<option>Your templates could not be read</option>'; say('send', e.message); return; }
      s = $('[data-wa-template]'); if (!s) return; var good = list.filter(function (t) { return t.ok; }); if (!now()) chosen = good.length ? key(good[0]) : '';
      s.innerHTML = list.length ? list.map(function (t) { return '<option value="' + esc(key(t)) + '"' + (t.ok ? '' : ' disabled') + (key(t) === chosen ? ' selected' : '') + '>' + esc(t.name.replace(/_/g, ' ') + ' (' + t.language + ')' + (t.ok ? '' : ': ' + t.why)) + '</option>'; }).join('') : '<option>No templates yet. Create one in WhatsApp Manager.</option>';
      s.disabled = !good.length; s.onchange = function () { chosen = s.value; blanks(); }; blanks();
    }
    function values() { var t = now(), v = {}; if (!t) throw new Error('Choose an approved template first.'); t.vars.forEach(function (k) { v[k] = (typed[chosen + k] || '').trim(); if (!v[k]) throw new Error('Fill in every blank of the template.'); }); return { template_name: t.name, template_language: t.language, values: v }; }
    function replies() {
      return '<section aria-labelledby="waReplyTitle"><h3 id="waReplyTitle">People waiting for an answer</h3>' + (d.handoffs.length ? d.handoffs.map(function (h) {
        var open = Date.now() - new Date(h.last_inbound_at).getTime() < 864e5;
        return '<div class="item" data-wa-h="' + esc(h.id) + '"><b>' + esc(h.name) + ', ' + esc(h.phone_hint) + '</b><p>' + esc(h.last_message || 'A message without text') + '</p><p class="sub">' + esc(when(h.handoff_requested_at || h.last_inbound_at)) + '</p>' +
          (open ? '<label>Your answer<textarea class="in" rows="2" maxlength="1000"></textarea></label>' : '<p class="sub">More than 24 hours have passed, so WhatsApp only allows a template now.</p>') + '<div class="row">' + (open ? '<button type="button" class="btn" data-wa="reply">Send the answer</button>' : '') + '<button type="button" class="btn g" data-wa="close">Mark as done</button></div></div>'; }).join('') + err('reply') : '<p class="sub">Nobody is waiting. People who ask for a person on WhatsApp appear here.</p>') + '</section>';
    }
    function sent() {
      if (!d.campaigns.length) return '';
      return '<section aria-labelledby="waSentTitle"><h3 id="waSentTitle">Sent messages</h3>' + d.campaigns.map(function (c) {
        var n = c.counts || {}, got = (n.accepted || 0) + (n.delivered || 0) + (n.read || 0), bits = [people(c.recipient_count)]; if (got) bits.push(got + ' accepted by WhatsApp'); if ((n.delivered || 0) + (n.read || 0)) bits.push(((n.delivered || 0) + (n.read || 0)) + ' delivered'); if (n.read) bits.push(n.read + ' read'); if (n.failed) bits.push(n.failed + ' failed');
        return '<div class="item"><b>' + esc(c.subject || c.template_name.replace(/_/g, ' ')) + '</b><p>' + esc((STATE[c.status] || c.status) + ', ' + when(c.created_at)) + '</p><p class="sub">' + esc(bits.join(', ')) + '</p>' + (c.problem ? '<p class="wa-why">' + esc(c.problem) + '</p>' : '') + (c.status === 'queued' || c.status === 'preparing' ? '<button type="button" class="btn g" data-wa-cancel="' + esc(c.id) + '">Cancel what is not sent yet</button>' : '') + '</div>'; }).join('') + err('sent') + '</section>';
    }
    function wire() {
      var click = function (k, fn) { $$('[data-wa=' + k + ']').forEach(function (b) { b.onclick = function () { fn(b); }; }); };
      click('edit', function () { editing = true; said = ''; draw(); }); click('back', function () { editing = false; draw(); if (on()) readTemplates(); });
      click('copy', function () { var i = $('[name=callback]'); i.select(); (navigator.clipboard ? navigator.clipboard.writeText(i.value) : Promise.reject()).then(function () { o.toast('Address copied.'); }, function () { o.toast('Press Ctrl and C to copy it.'); }); });
      click('off', function () { if (window.confirm('Turn WhatsApp off? Messages that are still waiting are cancelled, and people who write get no answer.')) act('top', async function () { await api('stop_provider'); said = ''; }, 'WhatsApp is off.'); });
      var f = $('[data-wa-form]');
      if (f) f.onsubmit = async function (e) {
        e.preventDefault(); var v = function (k) { return f.elements[k].value.trim(); }, b = f.querySelector('[type=submit]'); b.textContent = 'Checking…';
        var ok = await act('form', async function () { await api('save_provider', { phone_number_id: v('phone_number_id').replace(/\s/g, ''), business_account_id: v('business_account_id').replace(/\s/g, ''), chatbot_enabled: f.elements.bot.checked, chatbot_handoff_text: v('handoff'), secrets: { access_token: v('access_token'), app_secret: v('app_secret'), verify_token: v('verify_token') } }); editing = false; said = 'Meta accepted the details. Now paste the callback address and the verify token in Meta, then send yourself a test.'; }, 'WhatsApp is connected.');
        if (!ok) b.textContent = 'Check and save';
      };
      $$('[data-wa-to]').forEach(function (c) { c.onchange = function () { picked[c.dataset.waTo] = c.checked; var all = $('[data-wa-all]'); all.checked = $$('[data-wa-to]').every(function (x) { return x.checked; }); }; });
      if ($('[data-wa-all]')) $('[data-wa-all]').onchange = function (e) { $$('[data-wa-to]').forEach(function (x) { x.checked = e.target.checked; picked[x.dataset.waTo] = x.checked; }); };
      if ($('[data-wa-subject]')) $('[data-wa-subject]').oninput = function (e) { typed.subject = e.target.value; }; if ($('[data-wa-phone]')) $('[data-wa-phone]').oninput = function (e) { typed.phone = e.target.value; };
      click('test', function () { var v; try { v = values(); if (!(typed.phone || '').trim()) throw new Error('Enter your WhatsApp number for the test.'); } catch (e) { return say('send', e.message); } act('send', async function () { var r = await api('send_test', Object.assign({ phone: typed.phone.trim() }, v)); said = 'WhatsApp accepted the test to ' + r.to + '. Check that it arrived.'; }); });
      click('send', function () {
        var v, to = $$('[data-wa-to]').filter(function (x) { return x.checked; }).map(function (x) { var i = x.dataset.waTo.indexOf(':'); return { kind: x.dataset.waTo.slice(0, i), id: x.dataset.waTo.slice(i + 1) }; });
        try { v = values(); if (!to.length) throw new Error('Choose who gets the message.'); } catch (e) { return say('send', e.message); }
        if (window.confirm('Send this WhatsApp message to ' + people(to.length) + '? Meta may charge for each one.')) act('send', async function () { var r = await api('queue_campaign', Object.assign({ subject: (typed.subject || '').trim(), targets: to }, v)); picked = {}; typed.subject = ''; said = 'The message to ' + people(r.queued) + ' goes out within a minute or two.'; });
      });
      click('reply', function (b) { var h = b.closest('[data-wa-h]'), t = h.querySelector('textarea').value.trim(); if (t.length < 2) return say('reply', 'Write your answer first.'); act('reply', async function () { await api('send_handoff_reply', { conversation_id: h.dataset.waH, message: t }); }, 'The answer goes out within a minute or two.'); });
      click('close', function (b) { act('reply', function () { return api('close_handoff', { conversation_id: b.closest('[data-wa-h]').dataset.waH }); }, 'Marked as done.'); });
      $$('[data-wa-cancel]').forEach(function (b) { b.onclick = function () { if (window.confirm('Cancel the messages that are not sent yet?')) act('sent', function () { return api('cancel_campaign', { campaign_id: b.dataset.waCancel }); }, 'Cancelled.'); }; });
    }
    root.innerHTML = '<p class="sub" role="status">Loading…</p>'; load();
  }
  window.AHWhatsApp = { mount: mount };
})();
