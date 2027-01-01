/* V20.40: every member of staff changes their own name, phone, WhatsApp number and address (account menu, My details).
   Loaded when the window opens. The database decides what may be saved (migration 133). */
(function () {
  'use strict';
  function open(o) {
    var esc = o.esc, m = o.modal('<h3 id="mdT">My details</h3><div id="mdBody"><p class="sub" role="status">Loading…</p></div>'), box = m.querySelector('.mbox'), body = m.querySelector('#mdBody');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'mdT');
    var from = document.querySelector('.ta-btn'), shut = function () { m.remove(); if (from) from.focus(); };
    m.addEventListener('keydown', function (e) { if (e.key === 'Escape') shut(); });
    async function rpc(n, a) { var r = await o.sb.rpc(n, a); if (r.error) throw new Error(r.error.message); return r.data; }
    var row = function (id, label, v, attrs, hint) { return '<div class="pf-f' + (id === 'address' ? ' pf-wide' : '') + '"><label for="md-' + id + '">' + label + '</label><input class="in" id="md-' + id + '" name="' + id + '" value="' + esc(v || '') + '" ' + attrs + (hint ? ' aria-describedby="md-' + id + '-h"' : '') + '>' + (hint ? '<small id="md-' + id + '-h">' + hint + '</small>' : '') + '</div>'; };
    rpc('my_staff_details').then(function (d) {
      if (!m.isConnected) return;
      body.innerHTML = '<form class="pf pf-form" novalidate>' + row('full_name', 'Full name', d.full_name, 'autocomplete="name" maxlength="120"', d.signed ? 'This name is printed on every document you have signed, old and new. If you are taking over from someone else, ask the administrator for your own account.' : '') +
        row('phone', 'Phone number', d.phone, 'type="tel" inputmode="tel" autocomplete="tel" maxlength="24"') + row('whatsapp', 'WhatsApp number (optional)', d.whatsapp, 'type="tel" inputmode="tel" maxlength="24"') +
        row('address', 'Address (optional)', d.address, 'autocomplete="street-address" maxlength="250"') +
        '<p class="sub pf-wide pf-mail"><b>Email:</b> ' + esc(d.email) + '. You sign in with this address, so it cannot be changed here.<br><b>Role:</b> ' + esc(d.role) + '. Only an administrator can change it.</p>' +
        '<p class="ih-err" role="alert" hidden></p><div class="row"><button class="btn" type="submit">Save</button><button class="btn g" type="button" data-md-close>Close</button></div></form>';
      var f = body.querySelector('form'), err = f.querySelector('.ih-err'), b = f.querySelector('[type=submit]'), KEYS = ['full_name', 'phone', 'whatsapp', 'address'], was = {};
      var val = function (k) { return f.elements[k].value.trim().replace(/\s+/g, ' '); };
      function say(t, k) { err.textContent = t; err.hidden = !t; KEYS.forEach(function (x) { f.elements[x].removeAttribute('aria-invalid'); }); if (k) { f.elements[k].setAttribute('aria-invalid', 'true'); f.elements[k].focus(); } }
      KEYS.forEach(function (k) { was[k] = val(k); }); f.querySelector('[data-md-close]').onclick = shut; f.elements.full_name.focus();
      f.onsubmit = async function (e) {
        e.preventDefault(); var out = {}; KEYS.forEach(function (k) { if (val(k) !== was[k]) out[k] = val(k); });
        var number = function (v) { v = v.replace(/[\s().-]/g, ''); return /^(\+?234|0)[789][01]\d{8}$/.test(v) || /^\+(?!234)[1-9]\d{7,14}$/.test(v); };
        if (!Object.keys(out).length) return say('Nothing has changed yet.');
        if ('full_name' in out && (out.full_name.length < 3 || /[<>0-9@{}\\/|"]/.test(out.full_name))) return say('Enter your full name in letters.', 'full_name');
        if ('phone' in out && !number(out.phone)) return say('Enter a valid phone number. Start with + for a number outside Nigeria.', 'phone');
        if (out.whatsapp && !number(out.whatsapp)) return say('Enter a valid WhatsApp number. Start with + for a number outside Nigeria.', 'whatsapp');
        b.disabled = true; b.textContent = 'Saving…'; say('');
        try {
          var n = await rpc('my_staff_details_save', { p_details: out }), me = document.querySelector('header.top .me');
          if (me && me.firstChild) me.firstChild.nodeValue = n.full_name + (me.children.length ? ' ' : '');
          if (o.saved) o.saved(n); shut(); o.toast('Your details are saved.');
        } catch (x) { say(x.message); b.disabled = false; b.textContent = 'Save'; }
      };
    }).catch(function (x) { if (m.isConnected) { body.innerHTML = '<p class="ih-err" role="alert">' + esc(x.message) + '</p><div class="row"><button class="btn g" type="button">Close</button></div>'; body.querySelector('button').onclick = shut; } });
  }
  window.AHMyDetails = { open: open };
})();
