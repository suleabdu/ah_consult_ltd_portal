/* Admin dashboard: Settings > Documents (V20.34). One page for every document: the design and letterhead, the wording of
   each document, and the certificate. "Save and use everywhere" is the only step: every document, old and new, then opens
   in the new design and wording. What a document says (names, marks, amounts, dates, signatures, Document ID) stays as issued.
   Deleting is one click with Undo. The document-branding Edge Function and the database accept an administrator only. */
(function () {
  'use strict';
  var KINDS = [['design', 'Design & letterhead'], ['admission_letter', 'Admission letter'], ['deferment_letter', 'Deferral letter'], ['payment_receipt', 'Payment receipt'], ['academic_transcript', 'Transcript'], ['result_statement', 'Result statement'], ['certificate', 'Certificate']];
  var FIELDS = [['letterhead_name', 'Letterhead name', 40, 'Printed in capitals, in the lettering of the logo.'], ['registration_no', 'Company number (optional)', 60, 'For example RC 1234567. Choose its place below.'], ['organisation_tagline', 'Slogan', 150, 'Printed on its own line.'], ['postal_address', 'Address', 300, ''], ['phone', 'Telephone numbers', 80, 'Up to three. All of them are printed on every document.'], ['email', 'Email', 150, ''], ['website', 'Website (optional)', 250, 'Starts with https://']];
  var LOOK = ['stationery_style', 'accent_color', 'header_alignment', 'show_watermark', 'watermark_size', 'watermark_opacity', 'contact_size', 'registration_align', 'contact_align', 'contact_layout', 'contact_hidden'];
  var SHOWN = [['registration_no', 'Company number'], ['organisation_tagline', 'Slogan'], ['postal_address', 'Address'], ['phone', 'Telephone numbers'], ['email', 'Email'], ['website', 'Website']];
  var SIDES = [['auto', 'Same as the logo and name'], ['left', 'Left'], ['center', 'Centre'], ['right', 'Right']], ROWS = [['together', 'Address on one line, the rest on the next'], ['separate', 'Each on its own line']];
  var PLACES = [['auto', 'Under the name'], ['top_left', 'Top left of the page'], ['top_center', 'Top centre of the page'], ['top_right', 'Top right of the page']];
  var SIZES = [[6, 'Very small'], [7, 'Small (standard)'], [8, 'Medium'], [9, 'Large'], [10, 'Very large']];
  // Two numbers and a spare one, saved together as "+234 …, +234 …".
  var PHONES = ['phone1', 'phone2', 'phone3'];
  var MARKS = [['student_name', 'Student name'], ['student_id', 'Student ID'], ['intake', 'Intake'], ['programme', 'Courses'], ['payment_reference', 'Payment reference'], ['payment_amount', 'Amount paid'], ['issue_date', 'Issue date'], ['document_reference', 'Document reference']];
  var WORDS = ['body_text', 'signatory_name', 'signatory_title', 'footer_text'], KEEPS = 'Names, marks, amounts, dates, signatures and Document IDs always stay as they were issued.';
  // A logo prints at about 3 cm, so 640 pixels is plenty. A smaller file makes every PDF quicker to prepare.
  async function compactLogo(file, side) {
    side = side || 640; if (file.size <= 131072) return file;
    var picture = await createImageBitmap(file).catch(function () { return null; }); if (!picture) throw new Error('This picture could not be read. Choose a PNG or JPEG logo.');
    var scale = Math.min(1, side / Math.max(picture.width, picture.height)); if (scale === 1 && file.size <= 262144) return file;
    var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(picture.width * scale)); c.height = Math.max(1, Math.round(picture.height * scale));
    var g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(picture, 0, 0, c.width, c.height);
    var small = await new Promise(function (done) { c.toBlob(done, file.type, 0.92); }); if (!small) throw new Error('This picture could not be resized. Choose another logo.');
    return small.size < file.size ? new File([small], file.name, { type: file.type }) : file;
  }
  function phones() { return PHONES.map(function (n, i) { return '<input class="in" type="tel" autocomplete="off" name="' + n + '" maxlength="24" aria-label="Telephone number ' + (i + 1) + '" placeholder="' + ['First number', 'Second number', 'Third number (optional)'][i] + '">'; }).join(''); }
  var opts = function (list) { return list.map(function (x) { return '<option value="' + x[0] + '">' + x[1] + '</option>'; }).join(''); };
  var when = function (d) { return d ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; };
  // The last answer and the address of the logo are kept while the dashboard is open, so the page is complete at once on a later visit.
  var kept = null, signed = {}, BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  var tab = 'design'; // the open tab is kept while the dashboard is open

  function mount(o) {
    var root = o.root, sb = o.sb, C = o.C, esc = o.esc, D = window.AHDocumentDesigns, dirty = false, turn = 0; if (o.open) tab = o.open;
    root.innerHTML = '<div class="doc-tabs" role="tablist" aria-label="Documents">' + KINDS.map(function (k) { return '<button type="button" role="tab" id="dt-' + k[0] + '" data-doc-tab="' + k[0] + '" aria-controls="docRoom">' + esc(k[1]) + '</button>'; }).join('') + '</div><div class="doc-said" id="docSaid" role="status" aria-live="polite"></div><div id="docRoom" role="tabpanel" tabindex="-1"></div>';
    var room = root.querySelector('#docRoom'), said = root.querySelector('#docSaid'), tabs = [].slice.call(root.querySelectorAll('[data-doc-tab]'));
    // The last step stays on the page with its Undo, so nothing needs a second question.
    function tell(text, undo) {
      said.innerHTML = text ? '<span>' + esc(text) + '</span>' + (undo ? '<button type="button" class="btn s g">Undo</button>' : '') : '';
      if (undo) said.querySelector('button').onclick = async function (e) { e.currentTarget.disabled = true; try { await undo(); } catch (x) { tell(x.message); } };
    }
    async function call(url, options) {
      var s = await sb.auth.getSession(), session = s.data && s.data.session; if (!session) throw new Error('Please sign in again.');
      var r; try { r = await fetch(url, Object.assign({}, options, { headers: Object.assign({ apikey: C.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + session.access_token }, options && options.headers) })); } catch (e) { throw new Error('The server could not be reached. Check your connection and try again.'); }
      if (!r.ok) { var x = await r.json().catch(function () { return {}; }); throw new Error(x.error || 'This could not be saved. Try again.'); }
      return r;
    }
    var post = function (url, body) { return call(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); };
    async function rpc(name, args) { var r = await sb.rpc(name, args); if (r.error) throw new Error(r.error.message); return r.data; }
    async function busy(b, text, work, fail) { var label = b.textContent; b.disabled = true; if (text) b.textContent = text; try { await work(); } catch (x) { fail(x.message); } finally { b.disabled = false; b.textContent = label; } }
    function show(k, ask) {
      if (ask && dirty && !confirm('Leave without saving your changes?')) return false;
      tab = k; dirty = false; tell(''); var mine = ++turn, on = function () { return mine === turn && room.isConnected; };
      tabs.forEach(function (b) { var x = b.dataset.docTab === k; b.setAttribute('aria-selected', String(x)); b.tabIndex = x ? 0 : -1; if (x && b.parentElement.scrollWidth > b.parentElement.clientWidth) b.parentElement.scrollLeft += b.getBoundingClientRect().left - b.parentElement.getBoundingClientRect().left - 40; });
      room.setAttribute('aria-labelledby', 'dt-' + k); room.innerHTML = '<div class="panel"><p class="sub">Loading…</p></div>';
      if (k === 'design') design(on);
      else if (k === 'certificate') window.AHLater('certificate').then(function () { if (on()) window.AHAdminCertificate.mount({ root: room, sb: sb, C: C, esc: esc, toast: o.toast, modal: o.modal, askNote: o.askNote, fnUrl: o.fnUrl }); }).catch(function () { if (on()) room.innerHTML = '<div class="warnbox">The certificate settings could not load. Check your connection and refresh the page.</div>'; });
      else words(k, on);
      return true;
    }
    tabs.forEach(function (b, i) {
      b.onclick = function () { if (b.dataset.docTab !== tab) show(b.dataset.docTab, true); };
      b.onkeydown = function (e) { var n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key]; if (n == null) return; e.preventDefault(); var to = tabs[(n + tabs.length) % tabs.length]; if (show(to.dataset.docTab, true)) to.focus(); };
    });

    /* ---- design & letterhead ---- */
    function design(on) {
      var url = o.fnUrl('document-branding'), live, all = [], logoUrl = '', file = null, noLogo = false, picked = '', markUrl = '', markFile = null, markPicked = '', look = {};
      var act = async function (action, extra) { return (await post(url, Object.assign({ action: action }, extra))).json(); }, drop = function (u) { if (u) URL.revokeObjectURL(u); };
      room.innerHTML = '<div class="panel" id="programmePanel" hidden><h3>Training programme</h3><form id="pgForm" class="cert-form" novalidate><label>Programme name<input class="in" name="programme_name" maxlength="60" autocomplete="off"><small>Printed under the heading of every result, result slip, statement and transcript, and shown on the Student Hub and the dashboards.</small></label><p class="sub" id="pgSession"></p><p class="lh-err" id="pgErr" role="alert"></p><div class="row"><button class="btn" type="submit">Save programme name</button></div></form></div><div class="panel" id="letterheadPanel"><p class="sub" id="lhState" role="status">Loading the design…</p><form id="lhForm" class="lh-form" novalidate hidden><div class="lh-fields">' +
        '<div><b class="dd-label" id="ddT">Design</b><div class="dd-gallery" role="radiogroup" aria-labelledby="ddT" id="ddCards"></div></div><div><b class="dd-label" id="ddC">Colour</b><div class="dd-swatches" role="radiogroup" aria-labelledby="ddC" id="ddInks"></div><div class="row"><button type="button" class="btn s g" id="ddDefault">Use the AH default</button></div><small>AH Consult diagonal, brand gold, the AH logo and its faint copy. Your letterhead position, and how the contact details appear stay.</small></div>' +
        FIELDS.map(function (f) { var many = f[0] === 'phone'; return (many ? '<fieldset class="lh-phones"><legend>' + esc(f[1]) + '</legend>' : '<label>' + esc(f[1])) + (many ? phones() : f[0] === 'postal_address' ? '<textarea class="in" rows="2" maxlength="300" name="postal_address"></textarea>' : '<input class="in" name="' + f[0] + '" maxlength="' + f[2] + '"' + (f[0] === 'email' ? ' type="email"' : f[0] === 'website' ? ' type="url"' : '') + '>') + (f[3] ? '<small>' + esc(f[3]) + '</small>' : '') + (many ? '</fieldset>' : '</label>'); }).join('') +
        '<fieldset class="lh-show" id="lhContacts"><legend>How the contact details appear</legend><b class="dd-label">Letterhead position</b><div class="row lh-place" role="radiogroup" aria-label="Letterhead position">' + [['left', 'Logo on the left'], ['center', 'Logo on top, centred']].map(function (p) { return '<label><input type="radio" name="header_alignment" value="' + p[0] + '"> ' + p[1] + '</label>'; }).join('') + '</div>' +
        '<b class="dd-label">Show these details</b><div class="lh-ticks">' + SHOWN.map(function (x) { return '<label><input type="checkbox" name="show_' + x[0] + '"> ' + x[1] + '</label>'; }).join('') + '</div>' +
        '<label>Company number position<select class="in" name="registration_align">' + opts(PLACES) + '</select></label><div class="doc-two"><label>Alignment<select class="in" name="contact_align">' + opts(SIDES) + '</select><small>The address, telephone, email and website, and the company number when it is under the name.</small></label><label>Arrangement<select class="in" name="contact_layout">' + opts(ROWS) + '</select></label></div></fieldset>' +
        '<label>Size of the contact details<select class="in" name="contact_size">' + SIZES.map(function (s) { return '<option value="' + s[0] + '">' + s[1] + '</option>'; }).join('') + '</select><small>The address, telephone numbers, email and website on every document and result slip.</small></label>' +
        '<fieldset class="lh-show" id="lhMark"><legend>Watermark behind the text</legend><label>On documents<select class="in" name="show_watermark"><option value="true">Show it</option><option value="false">Leave it out</option></select></label>' +
        '<div class="row lh-place" role="radiogroup" aria-label="Picture to use">' + [['logo', 'Use the logo'], ['own', 'Use another picture']].map(function (p) { return '<label><input type="radio" name="watermark_from" value="' + p[0] + '"> ' + p[1] + '</label>'; }).join('') + '</div>' +
        '<div class="lh-logo" id="lhOwn" hidden><div class="row"><label class="btn s g"><span id="lhOwnText">Upload a picture</span><input type="file" id="lhMarkFile" accept="image/png,image/jpeg" class="lh-file"></label></div><small>PNG or JPEG. A PNG without a background looks best. The logo at the top of the page stays.</small></div>' +
        [['watermark_size', 'Size', 10, 100, 5, 'Its width, as a part of the page width. Standard: 30%.'], ['watermark_opacity', 'How faint (lower is fainter)', 1, 25, 1, 'Standard: 5%. Above 12% it can make the text harder to read.']].map(function (r) { return '<label class="lh-range"><span>' + r[1] + '</span><input type="range" name="' + r[0] + '" min="' + r[2] + '" max="' + r[3] + '" step="' + r[4] + '" aria-describedby="lhr-' + r[0] + '"><output id="lho-' + r[0] + '"></output><small id="lhr-' + r[0] + '">' + r[5] + '</small></label>'; }).join('') + '</fieldset>' +
        '<div class="lh-logo"><b>Logo</b><small>PNG or JPEG. Without a picture here, documents carry the AH logo.</small><div class="row"><label class="btn s g">Choose a logo<input type="file" id="lhLogo" accept="image/png,image/jpeg" class="lh-file"></label><button type="button" class="btn s g" id="lhNoLogo">Use the AH logo</button></div></div>' +
        '<details class="doc-more"><summary>More options</summary><label>Registered company name <small>For your records. It is not printed in the letterhead.</small><input class="in" name="organisation_name" maxlength="130"></label></details>' +
        '<p class="lh-err" id="lhErr" role="alert"></p><div class="row"><button class="btn" type="submit" id="lhSave">Save and use everywhere</button><button class="btn g" type="button" id="lhUndo">Undo changes</button></div><small>Used at once on every document, old and new. ' + KEEPS + '</small></div>' +
        '<div class="lh-preview"><b>Preview</b><div id="lhPreview" aria-live="off"></div></div></form></div><div class="panel" id="ddSaved" hidden></div>';
      var form = room.querySelector('#lhForm'), state = room.querySelector('#lhState'), err = room.querySelector('#lhErr'), save = room.querySelector('#lhSave'), saved = room.querySelector('#ddSaved');
      var val = function (k) { return k === 'phone' ? PHONES.map(val).filter(Boolean).join(', ') : form.elements[k].value.replace(/\s+/g, ' ').trim(); };
      function draw() {
        look.header_alignment = form.elements.header_alignment.value; look.show_watermark = form.elements.show_watermark.value; look.contact_size = form.elements.contact_size.value;
        var off = look.show_watermark === 'false' || look.stationery_style === 'native';
        ['watermark_size', 'watermark_opacity'].forEach(function (k) { var x = form.elements[k]; look[k] = x.value; x.disabled = off; x.setAttribute('aria-valuetext', x.value + '%'); room.querySelector('#lho-' + k).textContent = x.value + '%'; });
        look.registration_align = form.elements.registration_align.value; look.contact_align = form.elements.contact_align.value; look.contact_layout = form.elements.contact_layout.value; look.contact_hidden = SHOWN.map(function (x) { return x[0]; }).filter(function (k) { return !form.elements['show_' + k].checked; });
        var f = {}, logo = noLogo ? '' : picked || logoUrl, own = form.elements.watermark_from.value === 'own', mark = own ? markPicked || markUrl : '';
        form.elements.watermark_from.forEach(function (x) { x.disabled = off; }); room.querySelector('#lhOwn').hidden = !own || off; room.querySelector('#lhOwnText').textContent = mark ? 'Change the picture' : 'Upload a picture'; LOOK.forEach(function (k) { f[k] = { value: look[k] }; }); FIELDS.forEach(function (x) { f[x[0]] = { value: val(x[0]) }; });
        room.querySelector('#ddDefault').disabled = look.stationery_style === 'ah_consult_diagonal' && look.accent_color === 'brand_orange' && look.show_watermark !== 'false' && look.watermark_size === '30' && look.watermark_opacity === '5' && !own && !logo;
        room.querySelector('#lhPreview').innerHTML = D.page(look.stationery_style, f, logo, false, own ? mark || BLANK : ''); room.querySelector('#lhNoLogo').disabled = !logo;
        var cards = room.querySelector('#ddCards'), inks = room.querySelector('#ddInks'), had = document.activeElement && document.activeElement.dataset || {};
        cards.innerHTML = D.designs.map(function (d) { var x = d[0] === look.stationery_style; return '<button type="button" role="radio" aria-checked="' + x + '" class="dd-card" data-design="' + d[0] + '">' + D.page(d[0], f, logo, true, own ? mark || BLANK : '') + '<span><b>' + esc(d[1]) + '</b><small>' + esc(d[2]) + '</small></span></button>'; }).join('');
        inks.innerHTML = Object.keys(D.accents).map(function (k) { return '<button type="button" role="radio" aria-checked="' + (k === look.accent_color) + '" aria-label="' + esc(D.accents[k][1]) + '" title="' + esc(D.accents[k][1]) + '" data-accent="' + k + '" style="background:' + D.accents[k][0] + '"></button>'; }).join('');
        cards.querySelectorAll('button').forEach(function (b) { b.onclick = function () { look.stationery_style = b.dataset.design; dirty = true; draw(); }; if (had.design === b.dataset.design) b.focus({ preventScroll: true }); });
        inks.querySelectorAll('button').forEach(function (b) { b.onclick = function () { look.accent_color = b.dataset.accent; dirty = true; draw(); }; if (had.accent === b.dataset.accent) b.focus({ preventScroll: true }); });
      }
      function fill() {
        FIELDS.forEach(function (x) { if (x[0] === 'phone') { var p = String(live.phone || '').split(/\s*[,;|\/]\s*/).filter(Boolean); PHONES.forEach(function (n, i) { form.elements[n].value = p[i] || ''; }); } else form.elements[x[0]].value = live[x[0]] || ''; });
        look = { stationery_style: live.stationery_style || 'ah_consult_diagonal', accent_color: live.accent_color || 'brand_orange' }; form.elements.header_alignment.value = live.header_alignment === 'center' ? 'center' : 'left'; form.elements.show_watermark.value = String(live.show_watermark !== false); form.elements.contact_size.value = String(live.contact_size || 7); form.elements.watermark_size.value = String(live.watermark_size || 30); form.elements.watermark_opacity.value = String(live.watermark_opacity || 5);
        form.elements.registration_align.value = live.registration_align || 'auto'; form.elements.contact_align.value = live.contact_align || 'auto'; form.elements.contact_layout.value = live.contact_layout || 'together'; SHOWN.forEach(function (x) { form.elements['show_' + x[0]].checked = (live.contact_hidden || []).indexOf(x[0]) < 0; }); form.elements.organisation_name.value = live.organisation_name || '';
        form.elements.watermark_from.value = live.watermark_path ? 'own' : 'logo'; file = null; noLogo = false; drop(picked); picked = ''; markFile = null; drop(markPicked); markPicked = ''; err.textContent = ''; dirty = false; draw();
      }
      function list() {
        var named = function (k) { return (D.designs.filter(function (d) { return d[0] === k; })[0] || [0, 'Design'])[1]; };
        saved.hidden = !all.length; saved.innerHTML = '<h3>Saved designs</h3><p class="sub">Every save is kept here. Use an earlier one again, or delete it. A deleted design can be put back for 30 days.</p><ul class="doc-list">' + all.slice(0, 12).map(function (p, i) {
          return '<li><span class="doc-ink" style="background:' + (D.accents[p.accent_color] || D.accents.brand_orange)[0] + '" aria-hidden="true"></span><span class="doc-what"><b>' + esc(p.label) + '</b><small>' + esc(named(p.stationery_style)) + ' · ' + esc(when(p.updated_at)) + '</small></span>' + (p.is_default ? '<span class="pill ok">In use</span>' : '<button type="button" class="btn s g" data-use="' + i + '" aria-label="Use again: ' + esc(p.label) + '">Use again</button>') + '<button type="button" class="btn s r" data-gone="' + i + '" aria-label="Delete: ' + esc(p.label) + '">Delete</button></li>';
        }).join('') + '</ul>';
        saved.querySelectorAll('[data-use]').forEach(function (b) { b.onclick = function () { var p = all[b.dataset.use], before = all.filter(function (x) { return x.is_default; })[0]; busy(b, '', async function () { await act('publish', { profile_id: p.id }); await load(); tell('Every document now uses “' + p.label + '”.', before && back(before.id)); }, tell); }; });
        saved.querySelectorAll('[data-gone]').forEach(function (b) { b.onclick = function () { var p = all[b.dataset.gone]; busy(b, '', async function () {
          var r = await act('delete', { profile_id: p.id }); await load();
          tell(r.switched ? 'Design deleted. Documents now use the AH default design, with your address and telephone numbers.' : 'Design deleted.', async function () { await act('restore', { profile_id: p.id }); await load(); tell('The design is back.'); });
        }, tell); }; });
      }
      var back = function (id) { return async function () { await act('publish', { profile_id: id }); await load(); tell('The design before this one is in use again.'); }; };
      // The page does not wait for the picture: its place is empty until it arrives.
      function pictureOf(kind, put) {
        var path = live[kind], had = path && signed[path]; put(!path ? '' : had && had.until > Date.now() ? had.url : BLANK); if (!path || had && had.until > Date.now()) return;
        var use = function (link) { if (link) signed[path] = { url: link, until: Date.now() + 36e6 }; if (on() && live[kind] === path) { put(link || ''); draw(); } };
        sb.storage.from('institution-document-logos').createSignedUrl(path, 43200).then(function (r) { use(r.data && r.data.signedUrl); }, function () { use(''); });
      }
      function paint(x) {
        all = x.profiles || []; var base = all.filter(function (p) { return p.is_default; })[0]; live = Object.assign({}, x.identity, { profile_id: base ? base.id : null });
        pictureOf('logo_path', function (u) { logoUrl = u; }); pictureOf('watermark_path', function (u) { markUrl = u; }); form.hidden = false; state.hidden = true; fill(); list(); programme(x);
      }
      var pg = room.querySelector('#pgForm'), pgErr = room.querySelector('#pgErr');
      function programme(x) {
        pg.elements.programme_name.value = x.identity && x.identity.programme_name || 'AH CAD Training Programs'; room.querySelector('#programmePanel').hidden = false;
        room.querySelector('#pgSession').innerHTML = x.session ? 'Session now: <b>' + esc(x.session) + '</b>. It comes from the published academic calendar, and each result carries the session of its own intake.' : '';
      }
      // The new name shows at once on this screen; other visitors get it within about a minute.
      async function rename(name) {
        name = await rpc('admin_set_programme_name', { p_name: name }); try { localStorage.removeItem('ahct_site'); } catch (e) { /* storage blocked */ }
        window.SITE = window.SITE || {}; (window.SITE.branding = window.SITE.branding || {}).programme = name; document.querySelectorAll('[data-programme]').forEach(function (e) { e.textContent = name; });
        if (kept && kept.identity) kept.identity.programme_name = name; pg.elements.programme_name.value = name;
      }
      pg.onsubmit = function (e) {
        e.preventDefault(); pgErr.textContent = ''; var name = pg.elements.programme_name.value.replace(/\s+/g, ' ').trim(), before = live.programme_name || kept && kept.identity && kept.identity.programme_name;
        if (name.length < 3 || /[<>]/.test(name)) { pgErr.textContent = 'Enter a programme name of 3 to 60 characters.'; pg.elements.programme_name.focus(); return; }
        busy(pg.querySelector('button'), 'Saving…', async function () { await rename(name); live.programme_name = name; tell('Saved. Results, old and new, and the dashboards now say “' + name + '”.', before && before !== name && async function () { await rename(before); live.programme_name = before; tell('The earlier programme name is back.'); }); }, function (m) { pgErr.textContent = m; });
      };
      // Read straight from the database, which answers an administrator only.
      async function load(first) {
        try {
          if (first && kept) paint(kept);
          var ahead = first && o.ahead; o.ahead = null; var r = ahead && await ahead, x = r && !r.error ? r.data : await rpc('document_design_settings'); if (!on()) return;
          var same = first && kept && (dirty || JSON.stringify(kept) === JSON.stringify(x)); if (!same || !dirty) kept = x; if (!same) paint(x);
        } catch (e) { if (on() && !(first && live)) { state.hidden = false; state.textContent = e.message; } }
      }
      form.oninput = function (e) { if (e.target.type !== 'file') { dirty = true; draw(); } };
      // A watermark may fill the page, so it keeps more pixels than the logo; a heavy picture is made smaller again.
      async function choose(e, sides) {
        var f = e.target.files[0], small; e.target.value = ''; if (!f) return null; err.textContent = '';
        if (['image/png', 'image/jpeg'].indexOf(f.type) < 0 || f.size > 10485760) { err.textContent = 'Choose a PNG or JPEG picture of up to 10 MB.'; return null; }
        try { for (var i = 0; i < sides.length; i++) { small = await compactLogo(f, sides[i]); if (small.size <= 1048576) return small; } err.textContent = 'This picture is too large. Choose a simpler one.'; } catch (x) { err.textContent = x.message; }
        return null;
      }
      room.querySelector('#lhLogo').onchange = async function (e) { var f = await choose(e, [640]); if (!f) return; file = f; noLogo = false; dirty = true; drop(picked); picked = URL.createObjectURL(file); draw(); };
      room.querySelector('#lhMarkFile').onchange = async function (e) { var f = await choose(e, [1100, 640, 400]); if (!f) return; markFile = f; dirty = true; drop(markPicked); markPicked = URL.createObjectURL(markFile); draw(); };
      room.querySelector('#ddDefault').onclick = function () { look.stationery_style = 'ah_consult_diagonal'; look.accent_color = 'brand_orange'; form.elements.show_watermark.value = 'true'; form.elements.watermark_size.value = '30'; form.elements.watermark_opacity.value = '5'; form.elements.watermark_from.value = 'logo'; file = null; drop(picked); picked = ''; noLogo = dirty = true; draw(); save.focus(); };
      room.querySelector('#lhNoLogo').onclick = function () { file = null; drop(picked); picked = ''; noLogo = dirty = true; draw(); }; room.querySelector('#lhUndo').onclick = fill;
      form.onsubmit = function (e) {
        e.preventDefault(); err.textContent = '';
        var badPhone = PHONES.filter(function (n) { return val(n) && !/^\+?[0-9 ()-]{7,24}$/.test(val(n)); })[0];
        var bad = val('letterhead_name').length < 2 ? ['letterhead_name', 'Enter the letterhead name.'] : !val('postal_address') ? ['postal_address', 'Enter the address.'] : !val('phone') && !val('email') ? ['phone1', 'Enter a telephone number or an email.'] : badPhone ? [badPhone, 'Check this telephone number. Use digits, spaces and + only.'] : !form.elements.email.checkValidity() ? ['email', 'Check the email address.'] : val('website') && !/^https:\/\/[^\s]+$/.test(val('website')) ? ['website', 'The website must start with https://'] : val('organisation_name').length < 3 ? ['organisation_name', 'Enter the registered company name.'] : null;
        if (!bad && look.show_watermark !== 'false' && look.stationery_style !== 'native' && form.elements.watermark_from.value === 'own' && !markFile && !live.watermark_path) { err.textContent = 'Upload the watermark picture, or choose “Use the logo”.'; room.querySelector('#lhMarkFile').focus(); return; }
        if (bad) { err.textContent = bad[1]; var at = form.elements[bad[0]], more = at.closest('details'); if (more) more.open = true; at.focus(); return; }
        var own = form.elements.watermark_from.value === 'own', sends = [['logo', file], ['watermark', own && markFile]].filter(function (x) { return x[1]; });
        var draft = null, before = live.profile_id;
        busy(save, 'Saving…', async function () {
          var data = { label: 'Design of ' + when(new Date()), organisation_name: val('organisation_name'), header_alignment: look.header_alignment, stationery_style: look.stationery_style, accent_color: look.accent_color, show_watermark: look.show_watermark !== 'false', watermark_size: Number(look.watermark_size), watermark_opacity: Number(look.watermark_opacity), contact_size: Number(look.contact_size), registration_align: look.registration_align, contact_align: look.contact_align, contact_layout: look.contact_layout, contact_hidden: look.contact_hidden };
          FIELDS.forEach(function (x) { data[x[0]] = val(x[0]); });
          // The design in use never changes in place: a copy is saved, completed with its pictures, and only then used. Without a new picture that is one request.
          try {
            draft = (await act('save', Object.assign(data, before ? { profile_id: before } : {}, { publish: !sends.length, no_logo: noLogo, no_watermark: !own }))).profile_id;
            for (var i = 0; i < sends.length; i++) { var form2 = new FormData(); form2.append('profile_id', draft); form2.append('kind', sends[i][0]); if (i === sends.length - 1) form2.append('publish', 'true'); form2.append('logo', sends[i][1]); await call(url, { method: 'POST', body: form2 }); }
            draft = null;
          } catch (x) { if (draft) act('discard', { profile_id: draft }).catch(function () { /* it stays in Saved designs, not in use */ }); throw x; }
          await load(); tell('Saved. Every document, old and new, now uses this design.', before && back(before));
        }, function (m) { err.textContent = m; });
      };
      load(true);
    }

    /* ---- the wording of one document ---- */
    function words(key, on) {
      var name = KINDS.filter(function (k) { return k[0] === key; })[0][1], live;
      room.innerHTML = '<div class="panel"><h3>' + esc(name) + '</h3><p class="sub" id="dwState" role="status">Loading the wording…</p><form id="dwForm" class="cert-form" novalidate hidden><label>Wording<textarea class="in" name="body_text" rows="8" maxlength="6000"></textarea></label><div class="row cert-marks" role="group" aria-label="Add a detail that is filled in for each student">' + MARKS.map(function (m) { return '<button type="button" class="btn s g" data-mark="' + m[0] + '">+ ' + m[1] + '</button>'; }).join('') + '</div>' +
        '<div class="doc-two"><label>Signed by<input class="in" name="signatory_name" maxlength="150"><small>Printed when no signature was saved with the approval.</small></label><label>Position<input class="in" name="signatory_title" maxlength="150"></label></div><label>Line at the foot of the page<textarea class="in" name="footer_text" rows="2" maxlength="500"></textarea></label>' +
        '<p class="lh-err" id="dwErr" role="alert"></p><div class="row"><button class="btn" type="submit" id="dwSave">Save and use everywhere</button><button class="btn g" type="button" id="dwSample">See a sample</button><button class="btn g" type="button" id="dwUndo">Undo changes</button></div><small>Used at once on every ' + esc(name.toLowerCase()) + ', old and new. ' + KEEPS + '</small></form></div><div class="panel" id="dwOld" hidden></div>' +
        (key === 'payment_receipt' ? '<div class="panel"><h3>Receipts waiting to be made</h3><p class="sub">Receipts are made by themselves. Use this only if one is still “Preparing” after some minutes.</p><div class="row"><button type="button" class="btn g" id="dwQueue">Make waiting receipts now</button><span class="sub" id="dwQueued" role="status"></span></div></div>' : '');
      var form = room.querySelector('#dwForm'), err = room.querySelector('#dwErr'), old = room.querySelector('#dwOld'), read = function () { return WORDS.reduce(function (d, k) { d[k] = form.elements[k].value.trim(); return d; }, {}); };
      function fill() { WORDS.forEach(function (k) { form.elements[k].value = live[k] || ''; }); err.textContent = ''; dirty = false; }
      var put = function (d) { return rpc('admin_update_document_template', { p_key: key, p_letterhead: live.letterhead || '', p_body: d.body_text, p_signatory: d.signatory_name, p_title: d.signatory_title, p_footer: d.footer_text }); };
      async function use(d, said_) { var before = live; await put(d); await load(); tell(said_, async function () { await put(before); await load(); tell('The wording before this one is in use again.'); }); }
      async function load() {
        try {
          var got = await Promise.all([rpc('admin_read_document_template', { p_key: key }), rpc('document_wording_versions', { p_key: key })]); if (!on()) return;
          live = got[0]; room.querySelector('#dwState').hidden = true; form.hidden = false; fill(); var past = (got[1] || []).filter(function (v) { return !v.current; });
          old.hidden = !past.length; old.innerHTML = '<h3>Earlier wording</h3><ul class="doc-list">' + past.map(function (v, i) { return '<li><span class="doc-what"><b>' + esc(when(v.date)) + '</b><small>' + esc(String(v.body_text).replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, function (m, k) { var f = MARKS.filter(function (x) { return x[0] === k.toLowerCase(); })[0]; return f ? '[' + f[1] + ']' : m; }).slice(0, 140) || 'Standard wording') + '</small></span><button type="button" class="btn s g" data-use="' + i + '" aria-label="Use again: wording of ' + esc(when(v.date)) + '">Use again</button><button type="button" class="btn s r" data-gone="' + i + '" aria-label="Delete: wording of ' + esc(when(v.date)) + '">Delete</button></li>'; }).join('') + '</ul>';
          old.querySelectorAll('[data-use]').forEach(function (b) { b.onclick = function () { busy(b, '', function () { return use(past[b.dataset.use], 'The earlier wording is in use on every document of this kind.'); }, tell); }; });
          old.querySelectorAll('[data-gone]').forEach(function (b) { b.onclick = function () { var v = past[b.dataset.gone].version; busy(b, '', async function () { await rpc('document_wording_remove', { p_key: key, p_version: v }); await load(); tell('Earlier wording deleted.', async function () { await rpc('document_wording_remove', { p_key: key, p_version: v, p_undo: true }); await load(); tell('The earlier wording is back.'); }); }, tell); }; });
        } catch (e) { if (on()) { var s = room.querySelector('#dwState'); s.hidden = false; s.textContent = e.message; } }
      }
      form.oninput = function () { dirty = true; };
      form.querySelectorAll('[data-mark]').forEach(function (b) { b.onclick = function () { var t = form.elements.body_text; t.setRangeText('{{' + b.dataset.mark + '}}', t.selectionStart, t.selectionEnd, 'end'); dirty = true; t.focus(); }; });
      room.querySelector('#dwUndo').onclick = fill;
      form.onsubmit = function (e) { e.preventDefault(); err.textContent = ''; busy(room.querySelector('#dwSave'), 'Saving…', function () { return use(read(), 'Saved. Every ' + name.toLowerCase() + ', old and new, now has this wording.'); }, function (m) { err.textContent = m; }); };
      room.querySelector('#dwSample').onclick = function (e) {
        err.textContent = ''; busy(e.currentTarget, 'Preparing…', async function () {
          var link = URL.createObjectURL(await (await post(o.fnUrl('student-document'), { preview: true, document_key: key, template: read() })).blob());
          var m = o.modal('<h3>Sample: ' + esc(name) + '</h3><p class="sub">Not a real document. It has the wording on this page, saved or not, in the design in use.</p><iframe title="Sample document" class="cert-frame"></iframe><div class="row"><a class="btn g" target="_blank" rel="noopener" id="dwOpen">Open in a new tab</a><button type="button" class="btn g" id="dwClose">Close</button></div>');
          m.querySelector('iframe').src = link; m.querySelector('#dwOpen').href = link; m.querySelector('#dwClose').onclick = function () { m.remove(); setTimeout(function () { URL.revokeObjectURL(link); }, 1000); };
        }, function (x) { err.textContent = x; });
      };
      var queue = room.querySelector('#dwQueue'); if (queue) queue.onclick = function () { var at = room.querySelector('#dwQueued'); busy(queue, 'Working…', async function () { var r = await o.api('document-issue', { limit: 20 }); at.textContent = (r.issued || 0) + ' made' + (r.failed ? ', ' + r.failed + ' could not be made. Check the letterhead and System health.' : '.'); }, function (m) { at.textContent = m; }); };
      load();
    }
    show(tab);
  }
  window.AHAdminDocumentsPage = { mount: mount, compactLogo: compactLogo };
})();
