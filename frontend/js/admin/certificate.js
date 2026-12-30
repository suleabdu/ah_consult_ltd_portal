/* Admin dashboard: the Certificate tab of Settings > Documents, and Settings > Signatures & rules (V20.31).
   The certificate keeps its approved design; the administrator changes its words, the seal and the partner logo.
   The database checks everything again (certificate_settings_save, portal_rule_save, migration 116). */
(function () {
  'use strict';
  var TEXT = [['display_name', 'Name under the logo', 40], ['heading', 'Heading', 60], ['intro', 'Line above the student’s name', 80], ['body_text', 'Main wording', 400], ['signatory_title', 'Title under the coordinator’s name', 60]];
  var MARKS = [['student_id', 'Student ID'], ['student_name', 'Name'], ['courses', 'Courses'], ['course_word', 'course / courses'], ['intake', 'Intake'], ['issue_date', 'Date']];
  var PICTURES = [['seal', 'Seal', 'Print a seal only with the written permission of the office it belongs to.'], ['partner', 'Partner logo', 'Print a partner’s logo only if your agreement with them allows it on certificates.']];
  function view() {
    return '<div class="panel" id="certPanel"><p class="sub" id="certState" role="status">Loading the certificate…</p><form id="certForm" class="cert-form" novalidate hidden>' +
      TEXT.map(function (f) { return '<label>' + f[1] + (f[0] === 'body_text' ? '<textarea class="in" rows="4" name="body_text" maxlength="400"></textarea>' : '<input class="in" name="' + f[0] + '" maxlength="' + f[2] + '">') + '</label>' + (f[0] === 'body_text' ? '<div class="row cert-marks" role="group" aria-label="Add a detail that is filled in for each student">' + MARKS.map(function (x) { return '<button type="button" class="btn s g" data-mark="' + x[0] + '">+ ' + x[1] + '</button>'; }).join('') + '</div>' : ''); }).join('') +
      '<div class="cert-pics">' + PICTURES.map(function (p) { return '<fieldset data-pic="' + p[0] + '"><legend>' + p[1] + '</legend><label class="cert-on"><input type="checkbox" name="show_' + p[0] + '"> Print it</label><div class="cert-shot"></div><div class="row"><label class="btn s g sg-file">Choose a picture<input type="file" accept="image/png,image/jpeg"></label><button type="button" class="btn s g" data-drop>Remove</button></div><small>' + p[2] + '</small></fieldset>'; }).join('') + '</div>' +
      '<p class="lh-err" id="certErr" role="alert"></p><div class="row"><button class="btn" type="submit" id="certSave">Save and use everywhere</button><button class="btn g" type="button" id="certSample">See a sample</button><button class="btn g" type="button" id="certUndo">Undo changes</button></div>' +
      '<small>The student’s name, grade, coordinator’s signature and QR code are added by the portal. A certificate is issued only after every course is passed and published, the coordinator reviews it and the registrar approves it. Certificates already issued take the new wording and pictures too; the name, grade, date, signature and Document ID stay as issued.</small></form></div>';
  }
  // A picture of any size becomes a small PNG with its clear background kept: about 300 x 300, sharp in print and quick to put on a PDF.
  async function png(file) {
    if (['image/png', 'image/jpeg'].indexOf(file.type) < 0 || file.size > 10485760) throw new Error('Choose a PNG or JPEG picture of up to 10 MB.');
    var b = await createImageBitmap(file).catch(function () { return null; }); if (!b) throw new Error('This picture could not be read. Choose another one.');
    for (var k = Math.min(1, Math.sqrt(90000 / (b.width * b.height))); k > 0.03; k *= 0.8) {
      var c = document.createElement('canvas'); c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k)); var g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(b, 0, 0, c.width, c.height);
      var u = c.toDataURL('image/png'); if (u.length <= 690000) return u;
    }
    throw new Error('This picture is too large. Choose a smaller one.');
  }
  function mount(o) {
    o.root.innerHTML = view(); var panel = o.root.querySelector('#certPanel'), sb = o.sb, live = null, pics = {}; if (!panel) return;
    var form = panel.querySelector('#certForm'), err = panel.querySelector('#certErr'), state = panel.querySelector('#certState');
    function shots() { PICTURES.forEach(function (p) { var box = form.querySelector('[data-pic="' + p[0] + '"]'), u = pics[p[0] + '_image']; box.querySelector('.cert-shot').innerHTML = u ? '<img src="' + o.esc(u) + '" alt="' + p[1] + '">' : '<span>No picture yet</span>'; box.querySelector('[data-drop]').disabled = !u; }); }
    function fill() { TEXT.forEach(function (f) { form.elements[f[0]].value = live[f[0]] || ''; }); PICTURES.forEach(function (p) { form.elements['show_' + p[0]].checked = !!live['show_' + p[0]]; pics[p[0] + '_image'] = live[p[0] + '_image'] || null; }); err.textContent = ''; shots(); }
    function read() { var d = {}; TEXT.forEach(function (f) { d[f[0]] = form.elements[f[0]].value.replace(/\s+/g, ' ').trim(); }); PICTURES.forEach(function (p) { d['show_' + p[0]] = form.elements['show_' + p[0]].checked; d[p[0] + '_image'] = pics[p[0] + '_image']; }); return d; }
    (async function () { var r = await sb.rpc('certificate_settings_get'); if (!panel.isConnected) return; if (r.error) { state.textContent = r.error.message; return; } live = r.data; state.hidden = true; form.hidden = false; fill(); })();
    form.querySelectorAll('[data-mark]').forEach(function (b) { b.onclick = function () { var t = form.elements.body_text, s = t.selectionStart, v = '{{' + b.dataset.mark + '}}'; t.setRangeText(v, s, t.selectionEnd, 'end'); t.focus(); }; });
    PICTURES.forEach(function (p) {
      var box = form.querySelector('[data-pic="' + p[0] + '"]');
      box.querySelector('input[type=file]').onchange = async function (e) { var f = e.target.files[0]; e.target.value = ''; if (!f) return; err.textContent = ''; try { pics[p[0] + '_image'] = await png(f); form.elements['show_' + p[0]].checked = true; shots(); } catch (x) { err.textContent = x.message; } };
      box.querySelector('[data-drop]').onclick = function () { pics[p[0] + '_image'] = null; form.elements['show_' + p[0]].checked = false; shots(); };
    });
    panel.querySelector('#certUndo').onclick = fill;
    panel.querySelector('#certSample').onclick = async function (e) {
      var b = e.currentTarget; b.disabled = true; err.textContent = '';
      try {
        var s = (await sb.auth.getSession()).data.session; if (!s) throw new Error('Please sign in again.');
        var r = await fetch(o.fnUrl('student-document'), { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: o.C.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + s.access_token }, body: JSON.stringify({ preview: true, document_key: 'certificate', certificate: read() }) });
        if (!r.ok) { var x = await r.json().catch(function () { return {}; }); throw new Error(x.error || 'The sample could not be made. Try again.'); }
        var url = URL.createObjectURL(await r.blob()), m = o.modal('<h3>Sample certificate</h3><p class="sub">Not a real certificate. It uses the words and pictures on this page, saved or not.</p><iframe title="Sample certificate" class="cert-frame"></iframe><div class="row"><a class="btn g" target="_blank" rel="noopener" id="certOpen">Open in a new tab</a><button type="button" class="btn g" id="certClose">Close</button></div>');
        m.querySelector('iframe').src = url; m.querySelector('#certOpen').href = url; m.querySelector('#certClose').onclick = function () { m.remove(); setTimeout(function () { URL.revokeObjectURL(url); }, 1000); };
      } catch (x) { err.textContent = x.message; } finally { b.disabled = false; }
    };
    form.onsubmit = async function (e) {
      e.preventDefault(); err.textContent = ''; var d = read(), gap = TEXT.filter(function (f) { return d[f[0]].length < 2; })[0], none = PICTURES.filter(function (p) { return d['show_' + p[0]] && !d[p[0] + '_image']; })[0];
      if (gap) { err.textContent = 'Fill in “' + gap[1] + '”.'; form.elements[gap[0]].focus(); return; }
      if (none) { err.textContent = 'Choose a picture for “' + none[1] + '”, or untick “Print it”.'; return; }
      var b = panel.querySelector('#certSave'); b.disabled = true; var r = await sb.rpc('certificate_settings_save', { p: d }); b.disabled = false;
      if (r.error) { err.textContent = r.error.message; return; }
      live = r.data; fill(); o.toast('Saved. Every certificate, old and new, now uses it.');
    };
  }

  /* ---- Signatures & rules ---- */
  var RULES = [['signatures_required', 'A signature is needed to approve', 'Approving an admission, a result, a deferral, a certificate or a manual payment is refused until the person approving has added a signature.'],
    ['calendar_required', 'The academic calendar controls academic work', 'Classes, assignments, exams, marking and publishing results wait for the matching period of the calendar of their intake. You and the coordinator can extend a period, or go on with a reason. New intakes are never stopped.']];
  function rulesView() {
    return '<div class="panel" id="rulePanel"><h3>Rules</h3><div id="ruleList" aria-live="polite">Loading…</div></div><div class="panel"><h3>Who has added a signature</h3><p class="sub">Each person adds their own signature from the account menu, under My signature. For their protection it is never shown here, and nobody can add it for them.</p><div id="signList" aria-live="polite">Loading…</div></div>';
  }
  function rulesMount(o) {
    o.root.innerHTML = rulesView(); var box = o.root.querySelector('#ruleList'), list = o.root.querySelector('#signList'), esc = o.esc, sb = o.sb; if (!box) return;
    function draw(r) {
      box.innerHTML = RULES.map(function (x) { return '<div class="rule-row"><div><b>' + x[1] + '</b><p class="sub">' + x[2] + '</p></div><div class="rule-act"><span class="pill ' + (r[x[0]] ? 'ok' : 'bad') + '">' + (r[x[0]] ? 'On' : 'Off') + '</span><button type="button" class="btn s ' + (r[x[0]] ? 'g' : '') + '" data-rule="' + x[0] + '" data-on="' + !r[x[0]] + '" aria-label="' + (r[x[0]] ? 'Turn off' : 'Turn on') + ': ' + x[1] + '">' + (r[x[0]] ? 'Turn off' : 'Turn on') + '</button></div></div>'; }).join('');
      box.insertAdjacentHTML('beforeend', '<div class="rule-row"><div><b>How long a Full Package stays valid</b><p class="sub">A student can add the next course of the package with their package reference, without paying again, for this long after admission.</p></div><div class="rule-act"><label class="sr-only" for="pkMonths">Months</label><input class="in" id="pkMonths" type="number" inputmode="numeric" min="3" max="60" step="1" value="' + (r.package_months || 24) + '"><span>months</span><button type="button" class="btn s g" id="pkMonthsSave">Save</button></div></div>');
      var pm = box.querySelector('#pkMonths'); box.querySelector('#pkMonthsSave').onclick = async function (e) {
        var n = Number(pm.value), b = e.currentTarget; if (!(n >= 3 && n <= 60 && n === Math.round(n))) { pm.focus(); return o.toast('Choose from 3 to 60 months.', 1); }
        b.disabled = true; var x = await sb.rpc('package_months_save', { p_months: n }); b.disabled = false; if (x.error) return o.toast(x.error.message, 1);
        r.package_months = n; o.toast('A Full Package is now valid for ' + n + ' months.');
      };
      box.querySelectorAll('[data-rule]').forEach(function (b) {
        b.onclick = async function () {
          var on = b.dataset.on === 'true', why = '';
          if (!on) { why = await o.askNote('Turn this rule off?', 'Say why, in at least 10 characters. It is kept in the activity log.', 'Turn off'); if (why === null) return; if (why.length < 10) return o.toast('Write a reason of at least 10 characters.', 1); }
          b.disabled = true; var x = await sb.rpc('portal_rule_save', { p_rule: b.dataset.rule, p_on: on, p_reason: why || null }); if (x.error) { b.disabled = false; return o.toast(x.error.message, 1); }
          draw(x.data); o.toast(on ? 'The rule is on.' : 'The rule is off.');
        };
      });
    }
    sb.rpc('portal_rules_get').then(function (r) { if (r.error) box.textContent = r.error.message; else draw(r.data); });
    sb.rpc('signature_register').then(function (r) {
      if (r.error) { list.textContent = r.error.message; return; }
      list.innerHTML = '<ul class="sign-list">' + (r.data || []).map(function (x) { return '<li><span><b>' + esc(x.name || 'No name yet') + '</b><small>' + esc(x.role) + '</small></span><span class="pill ' + (x.signed ? 'ok' : 'wait') + '">' + (x.signed ? 'Added ' + esc(new Date(x.signed).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })) : 'Not added yet') + '</span></li>'; }).join('') + '</ul>';
    });
  }
  window.AHAdminCertificate = { mount: mount, rulesMount: rulesMount };
})();
