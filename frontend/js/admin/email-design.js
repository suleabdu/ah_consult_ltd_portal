/* V20.48: one design for every email of the portal (Settings, Communications & AI).
   The preview is made by the same server code that builds the real emails, so it is what people receive. */
(function () {
  'use strict';
  var COLORS = [['#945f08', 'Brown'], ['#17212b', 'Navy'], ['#166534', 'Green'], ['#1d4ed8', 'Blue'], ['#7f1d1d', 'Burgundy']];
  var SAMPLES = [['result', 'A notice: result published'], ['password', 'Forgotten password'], ['account', 'A new account']];
  var DETAILS = [['address', 'Address'], ['phone', 'Telephone'], ['email', 'Email'], ['website', 'Website']];
  var TEXTS = ['name', 'tagline', 'greeting', 'closing', 'note'];

  function mount(o) {
    var root = o.root, esc = o.esc, d = null, logo = null, turn = 0, timer, said = '';
    async function rpc(name, args) { var r = await o.sb.rpc(name, args); if (r.error) throw new Error(r.error.message); return r.data; }
    var q = function (s) { return root.querySelector(s); };
    function say(t) { var e = q('[data-ed-err]'); e.textContent = t; e.hidden = !t; }
    function opts(name, now, list) { return '<select class="in" name="' + name + '">' + list.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === now ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select>'; }
    function text(k, label, max, help, big) { return '<label>' + label + (big ? '<textarea class="in" name="' + k + '" rows="3" maxlength="' + max + '"></textarea>' : '<input class="in" name="' + k + '" maxlength="' + max + '" autocomplete="off">') + (help ? '<small>' + help + '</small>' : '') + '</label>'; }
    function tick(name, value, label, more) { return '<label class="ed-tick"><input type="checkbox" name="' + name + '"' + (value ? ' value="' + value + '"' : '') + (more || '') + '> <span>' + label + '</span></label>'; }

    function draw() {
      var own = !COLORS.some(function (c) { return c[0] === d.design.color; });
      root.innerHTML = '<p class="sub">Every email uses this design: notices, results, account confirmations, forgotten-password links and staff invitations.</p>' + (said ? '<p class="es-said" role="status">' + esc(said) + '</p>' : '') +
        '<div class="ed"><form class="ed-form" novalidate>' +
        '<label>Header' + opts('style', d.design.style, [['plain', 'White, with a coloured line'], ['band', 'Filled with the colour']]) + '</label>' +
        '<label>Position' + opts('align', d.design.align, [['left', 'On the left'], ['center', 'In the centre']]) + '</label>' +
        '<fieldset class="ed-wide"><legend>Colour</legend><div class="ed-colors">' + COLORS.map(function (c) { return '<label class="ed-color"><input type="radio" name="color" value="' + c[0] + '"' + (c[0] === d.design.color ? ' checked' : '') + '><i style="background:' + c[0] + '"></i>' + c[1] + '</label>'; }).join('') +
        '<label class="ed-color"><input type="radio" name="color" value="own"' + (own ? ' checked' : '') + '><input type="color" name="own" aria-label="Your own colour" value="' + esc(own ? d.design.color : '#945f08') + '">Your own</label></div></fieldset>' +
        '<fieldset class="ed-wide"><legend>Logo</legend>' + tick('show_logo', '', 'Show the logo') + '<div class="row" data-ed-logo><button type="button" class="btn g" data-ed="pick">Upload a logo</button><button type="button" class="btn g" data-ed="ah">Use the AH logo</button></div><input type="file" accept="image/png,image/jpeg,image/webp" hidden data-ed-file aria-label="Logo file"><small>PNG, JPEG or WebP. A wide logo looks best.</small></fieldset>' +
        text('name', 'Name under the logo', 60) + text('tagline', 'Slogan', 100, 'Leave empty to hide it.') +
        text('greeting', 'Greeting', 80, '{name} becomes the person’s first name.') + text('closing', 'Closing words', 300, 'For example, Kind regards, and the name of your office.', true) +
        '<div class="ed-wide">' + text('note', 'Note at the foot', 300, 'For example, when your office is open.', true) + '</div>' +
        '<fieldset class="ed-wide"><legend>Contact details at the foot</legend><div class="ed-ticks">' + DETAILS.map(function (x) { var v = d.contact[x[0]]; return tick('show', x[0], x[1] + (v ? '' : ' <small>(not filled in)</small>')); }).join('') + '</div><small>They come from Settings › Documents.</small></fieldset>' +
        '<div class="row ed-wide"><button type="submit" class="btn">Save design</button>' + (d.undo ? '<button type="button" class="btn g" data-ed="undo">Undo</button>' : '') + '<button type="button" class="btn g" data-ed="default">Use the AH default</button></div></form>' +
        '<div class="ed-side"><label>Show as' + opts('sample', 'result', SAMPLES) + '</label><p class="ed-subject"></p><div class="ed-mail" role="group" aria-label="Preview of the email"></div><p class="sub" role="status" data-ed-state>Loading the preview…</p>' +
        '<form class="ed-test" novalidate><label>Send a test to<input class="in" type="email" name="to" maxlength="254" autocomplete="off" value="' + esc(d.me || '') + '"></label><button type="submit" class="btn"' + (d.sender ? '' : ' disabled') + '>Send test email</button><small>' + (d.sender ? 'It is sent with the design you see here, saved or not.' : 'Set up the email sender above first.') + '</small></form></div></div><p class="ih-err" role="alert" data-ed-err hidden></p>';
      fill(d.design); wire(); preview();
    }
    var form = function () { return q('.ed-form'); };
    function fill(x) {
      var f = form(); logo = x.logo_path || null; f.elements.style.value = x.style; f.elements.align.value = x.align; f.elements.show_logo.checked = x.show_logo !== false; TEXTS.forEach(function (k) { f.elements[k].value = x[k] || ''; });
      var known = COLORS.some(function (c) { return c[0] === x.color; }); f.querySelectorAll('[name=color]').forEach(function (r) { r.checked = r.value === (known ? x.color : 'own'); }); if (!known) f.elements.own.value = x.color;
      f.querySelectorAll('[name=show]').forEach(function (c) { c.checked = (x.show || []).indexOf(c.value) > -1; }); parts();
    }
    function read() {
      var f = form(), c = (f.querySelector('[name=color]:checked') || {}).value, x = { style: f.elements.style.value, align: f.elements.align.value, color: c === 'own' ? f.elements.own.value.toLowerCase() : c, show_logo: f.elements.show_logo.checked, logo_path: logo, show: [].filter.call(f.querySelectorAll('[name=show]'), function (b) { return b.checked; }).map(function (b) { return b.value; }) };
      TEXTS.forEach(function (k) { x[k] = f.elements[k].value.trim(); }); return x;
    }
    function parts() { q('[data-ed-logo]').hidden = !form().elements.show_logo.checked; q('[data-ed=ah]').hidden = !logo; }
    async function preview() {
      var mine = ++turn, state = q('[data-ed-state]');
      try {
        var r = await o.api('admin-settings', { action: 'email_preview', sample: q('[name=sample]').value, design: read() }); if (mine !== turn || !root.isConnected) return;
        var box = q('.ed-mail'), at = box.shadowRoot || box.attachShadow({ mode: 'open' }); at.innerHTML = r.html;
        at.querySelectorAll('a').forEach(function (a) { a.removeAttribute('href'); });
        q('.ed-subject').innerHTML = '<b>Subject:</b> ' + esc(r.subject); state.textContent = ''; state.hidden = true;
      } catch (e) { if (mine === turn && root.isConnected) { state.hidden = false; state.textContent = 'The preview could not be shown. ' + e.message; } }
    }
    function later() { clearTimeout(timer); timer = setTimeout(preview, 350); }
    async function busy(b, words, work) { var was = b.textContent; b.disabled = true; b.textContent = words; say(''); try { await work(); } catch (e) { if (root.isConnected) say(e.message); } if (b.isConnected) { b.disabled = false; b.textContent = was; } }
    async function upload(file) {
      if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Choose a PNG, JPEG or WebP picture.'); if (file.size > 8 * 1024 * 1024) throw new Error('That picture is over 8 MB. Choose a smaller one.');
      var bmp; try { bmp = await createImageBitmap(file); } catch (e) { throw new Error('That picture could not be opened. Choose another one.'); }
      var k = Math.min(1, 660 / bmp.width, 300 / bmp.height), c = document.createElement('canvas'), jpg = file.type === 'image/jpeg'; c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k)); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      var blob = await new Promise(function (ok) { c.toBlob(ok, jpg ? 'image/jpeg' : 'image/png', .9); }), path = 'email/' + crypto.randomUUID() + (jpg ? '.jpg' : '.png'), r = await o.sb.storage.from('site-assets').upload(path, blob, { contentType: blob.type });
      if (r.error) throw new Error('The logo could not be uploaded. Try again.'); logo = path; parts(); preview();
    }
    function wire() {
      var f = form(), file = q('[data-ed-file]'), on = function (k, fn) { var b = q('[data-ed=' + k + ']'); if (b) b.onclick = function () { fn(b); }; };
      f.oninput = function (e) { if (e.target === file) return; if (e.target.name === 'own') f.querySelector('[name=color][value=own]').checked = true; parts(); later(); };
      q('[name=sample]').onchange = preview; on('pick', function () { file.click(); }); on('ah', function () { logo = null; parts(); preview(); });
      file.onchange = function () { var x = file.files[0]; file.value = ''; if (x) busy(q('[data-ed=pick]'), 'Uploading…', function () { return upload(x); }); };
      on('default', function () { fill(d.default); preview(); o.toast('The AH default is shown. Save it to use it.'); });
      on('undo', function (b) { busy(b, 'Undoing…', async function () { d = await rpc('email_design_undo'); said = 'The earlier design is back.'; draw(); }); });
      f.onsubmit = function (e) { e.preventDefault(); busy(f.querySelector('[type=submit]'), 'Saving…', async function () { d = await rpc('email_design_save', { p_design: read() }); said = 'Saved. Every email now uses this design.'; draw(); o.toast('Email design saved.'); }); };
      var t = q('.ed-test'); t.onsubmit = function (e) {
        e.preventDefault(); var to = t.elements.to.value.trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) { say('Enter the email address for the test.'); t.elements.to.focus(); return; }
        busy(t.querySelector('button'), 'Sending…', async function () { var r = await o.api('admin-settings', { action: 'email_test', to: to, sample: q('[name=sample]').value, design: read() }), s = q('[data-ed-state]'); s.hidden = false; s.textContent = 'The test was sent to ' + r.tested_to + '. Look in the spam folder too.'; o.toast('Test email sent.'); });
      };
    }
    root.innerHTML = '<p class="sub" role="status">Loading…</p>';
    return rpc('email_design_get').then(function (x) { d = x; if (root.isConnected) draw(); });
  }
  window.AHEmailDesign = { mount: mount };
})();
