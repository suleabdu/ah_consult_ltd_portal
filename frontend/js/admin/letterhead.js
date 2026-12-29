/* Admin dashboard: Settings > Document letterhead (V20.14). The name, logo and address at the top of every
   student document, with a live preview and one save button. It saves a style, adds the logo and publishes it through the
   document-branding Edge Function, which accepts an administrator only. Designs and wording stay in Document designer. */
(function () {
  'use strict';
  var FIELDS = [['letterhead_name', 'Letterhead name', 40, 'Printed in capitals, in the lettering of the logo.'], ['organisation_tagline', 'Slogan under the name', 150, ''], ['postal_address', 'Address', 300, ''], ['phone', 'Telephone numbers', 80, 'Up to three. All of them are printed on every document.'], ['email', 'Email', 150, ''], ['website', 'Website (optional)', 250, 'Starts with https://']];
  // Two numbers and a spare one, saved together as "+234 …, +234 …".
  var PHONES = ['phone1', 'phone2', 'phone3'];
  function phones() { return PHONES.map(function (n, i) { return '<input class="in" type="tel" autocomplete="off" name="' + n + '" maxlength="24" aria-label="Telephone number ' + (i + 1) + '" placeholder="' + (i ? (i === 1 ? 'Second number' : 'Third number (optional)') : 'First number') + '">'; }).join(''); }
  function view(esc) {
    return '<div class="panel" id="letterheadPanel"><h3>Document letterhead</h3><p class="sub">The name, logo and address at the top of every student document: admission letters, receipts, exam slips, results and transcripts.</p>' +
      '<p class="sub" id="lhState" role="status">Loading the letterhead…</p><form id="lhForm" class="lh-form" novalidate hidden><div class="lh-fields">' +
      FIELDS.map(function (f) { var many = f[0] === 'phone'; return (many ? '<fieldset class="lh-phones"><legend>' + esc(f[1]) + '</legend>' : '<label>' + esc(f[1])) + (f[0] === 'phone' ? phones() : f[0] === 'postal_address' ? '<textarea class="in" rows="2" maxlength="300" name="postal_address"></textarea>' : '<input class="in" name="' + f[0] + '" maxlength="' + f[2] + '"' + (f[0] === 'email' ? ' type="email"' : f[0] === 'website' ? ' type="url"' : '') + '>') + (f[3] ? '<small>' + esc(f[3]) + '</small>' : '') + (many ? '</fieldset>' : '</label>'); }).join('') +
      '<div class="lh-logo"><b>Logo</b><small>PNG or JPEG. Without a picture here, documents carry the AH logo.</small><div class="row"><label class="btn s g">Choose a logo<input type="file" id="lhLogo" accept="image/png,image/jpeg" class="lh-file"></label><button type="button" class="btn s g" id="lhNoLogo">Use the AH logo</button></div></div>' +
      '<p class="lh-err" id="lhErr" role="alert"></p><div class="row"><button class="btn" type="submit" id="lhSave">Save and use on documents</button><button class="btn g" type="button" id="lhUndo">Undo changes</button></div><small>Documents already issued keep the letterhead they were issued with.</small></div>' +
      '<div class="lh-preview"><b>Preview</b><div id="lhPreview" aria-live="off"></div></div></form></div>';
  }
  function mount(o) {
    var panel = o.root.querySelector('#letterheadPanel'); if (!panel) return;
    var sb = o.sb, C = o.C, url = o.fnUrl('document-branding'), form = panel.querySelector('#lhForm'), state = panel.querySelector('#lhState'), err = panel.querySelector('#lhErr'), save = panel.querySelector('#lhSave'), live = null, logoUrl = '', file = null, noLogo = false, picked = '';
    async function call(path, options) {
      var s = await sb.auth.getSession(), session = s.data && s.data.session; if (!session) throw new Error('Please sign in again.');
      var r; try { r = await fetch(url + path, Object.assign({}, options, { headers: Object.assign({ apikey: C.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + session.access_token }, options && options.headers) })); } catch (e) { throw new Error('The letterhead could not be reached. Check your connection and try again.'); }
      if (!r.ok) { var x = await r.json().catch(function () { return {}; }); throw new Error(x.error || 'The letterhead could not be saved. Try again.'); }
      return r;
    }
    var act = async function (action, extra) { return (await call('', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ action: action }, extra)) })).json(); };
    var val = function (k) { return k === 'phone' ? PHONES.map(val).filter(Boolean).join(', ') : form.elements[k].value.replace(/\s+/g, ' ').trim(); };
    var drop = function (u) { if (u) URL.revokeObjectURL(u); };
    function draw() {
      var f = {}; ['stationery_style', 'accent_color', 'header_alignment'].forEach(function (k) { f[k] = { value: live[k] }; }); f.show_watermark = { value: String(live.show_watermark !== false) };
      FIELDS.forEach(function (x) { f[x[0]] = { value: val(x[0]) }; });
      panel.querySelector('#lhPreview').innerHTML = window.AHDocumentDesigns.page(live.stationery_style, f, noLogo ? '' : picked || logoUrl, false);
      panel.querySelector('#lhNoLogo').disabled = noLogo || !(picked || logoUrl);
    }
    function fill() { FIELDS.forEach(function (x) { if (x[0] === 'phone') { var p = String(live.phone || '').split(/\s*[,;|\/]\s*/).filter(Boolean); PHONES.forEach(function (n, i) { form.elements[n].value = p[i] || ''; }); } else form.elements[x[0]].value = live[x[0]] || ''; }); file = null; noLogo = false; drop(picked); picked = ''; err.textContent = ''; draw(); }
    async function load() {
      try {
        var x = await (await call('?settings=1')).json(), base = (x.profiles || []).find(function (p) { return p.is_default; });
        live = Object.assign({}, x.identity, { profile_id: base ? base.id : null, label: base ? base.label : 'AH Student Hub letterhead' });
        drop(logoUrl); logoUrl = '';
        if (live.has_logo) try { logoUrl = URL.createObjectURL(await (await call('?logo=1')).blob()); } catch (e) { /* the preview shows the symbol */ }
        if (!panel.isConnected) return drop(logoUrl);
        form.hidden = false; state.textContent = ''; state.hidden = true; fill();
      } catch (e) { if (panel.isConnected) { state.hidden = false; state.textContent = e.message; } }
    }
    form.oninput = function (e) { if (e.target.id !== 'lhLogo') draw(); };
    panel.querySelector('#lhLogo').onchange = async function (e) {
      var f = e.target.files[0]; e.target.value = ''; if (!f) return; err.textContent = '';
      if (['image/png', 'image/jpeg'].indexOf(f.type) < 0 || f.size > 10485760) { err.textContent = 'Choose a PNG or JPEG picture of up to 10 MB.'; return; }
      try { file = await window.AHAdminDesigner.compactLogo(f); } catch (x) { file = null; err.textContent = x.message; return; }
      noLogo = false; drop(picked); picked = URL.createObjectURL(file); draw();
    };
    panel.querySelector('#lhNoLogo').onclick = function () { file = null; drop(picked); picked = ''; noLogo = true; draw(); };
    panel.querySelector('#lhUndo').onclick = fill;
    form.onsubmit = async function (e) {
      e.preventDefault(); err.textContent = '';
      var badPhone = PHONES.filter(function (n) { return val(n) && !/^\+?[0-9 ()-]{7,24}$/.test(val(n)); })[0];
      var bad = val('letterhead_name').length < 2 ? ['letterhead_name', 'Enter the letterhead name.'] : !val('postal_address') ? ['postal_address', 'Enter the address.'] : !val('phone') && !val('email') ? ['phone1', 'Enter a telephone number or an email.'] : badPhone ? [badPhone, 'Check this telephone number. Use digits, spaces and + only.'] : !form.elements.email.checkValidity() ? ['email', 'Check the email address.'] : val('website') && !/^https:\/\/[^\s]+$/.test(val('website')) ? ['website', 'The website must start with https://'] : null;
      if (bad) { err.textContent = bad[1]; form.elements[bad[0]].focus(); return; }
      if (!confirm('Use this letterhead on all new student documents?\n\nDocuments already issued stay as they are.')) return;
      var label = save.textContent, draft = null; save.disabled = true; save.textContent = 'Saving…';
      try {
        var data = { label: 'Letterhead ' + new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }), organisation_name: live.organisation_name, header_alignment: live.header_alignment, stationery_style: live.stationery_style, accent_color: live.accent_color, show_watermark: live.show_watermark !== false };
        FIELDS.forEach(function (x) { data[x[0]] = val(x[0]); });
        // The style in use never changes in place: a copy is saved, completed with its logo, and only then published.
        draft = (await act('save', Object.assign(data, live.profile_id ? { profile_id: live.profile_id } : {}))).profile_id;
        if (file) { var form2 = new FormData(); form2.append('profile_id', draft); form2.append('logo', file); await call('', { method: 'POST', body: form2 }); }
        else if (noLogo && live.has_logo) await act('remove_logo', { profile_id: draft });
        await act('publish', { profile_id: draft }); draft = null;
        o.toast('Letterhead saved. New documents use it from now on.'); await load();
      } catch (x) {
        if (draft) act('delete', { profile_id: draft }).catch(function () { /* an unused draft stays in Document designer */ });
        err.textContent = x.message;
      } finally { save.disabled = false; save.textContent = label; }
    };
    load();
  }
  window.AHAdminLetterhead = { view: view, mount: mount };
})();
