/* V20.37: a student changes contact details at once, and asks the office to correct the name, date of birth, gender or photo.
   Loaded when the Profile page opens. The database decides what may be saved (migration 128); files go to private storage. */
(function () {
  'use strict';
  var STATES = ['Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara'];
  var EDUCATION = ['Primary', 'Secondary', 'Bachelor Degree', 'Masters Degree', 'Ph.D Holder'], WORK = ['Civil Servant', 'Private Worker', 'Student'];
  var WORDS = { firstName: 'First name', otherNames: 'Other names', surname: 'Surname', dob: 'Date of birth', gender: 'Gender' };
  var STATE = { pending: ['wait', 'Waiting for the registrar'], approved: ['ok', 'Approved'], rejected: ['bad', 'Not accepted'], cancelled: ['none', 'Withdrawn'] };
  var MAX = 5 * 1024 * 1024;
  var day = function (x) { return x ? new Date(x).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };
  function shown(k, v) { return !v ? 'Empty' : k === 'dob' && /^\d{4}-\d\d-\d\d$/.test(v) ? new Date(v + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : v; }
  function lastBirthday() { var d = new Date(); return new Date(Date.UTC(d.getUTCFullYear() - 16, d.getUTCMonth(), d.getUTCDate())).toISOString().slice(0, 10); }

  // A photo of an ID card is made smaller first, so it uploads on a slow connection. A PDF is sent as it is.
  async function proofFile(f) {
    if (f.type === 'application/pdf') { if (f.size > MAX) throw new Error('That PDF is over 5 MB. Choose a smaller one.'); return { body: f, ext: 'pdf', type: f.type }; }
    if (!/^image\//.test(f.type)) throw new Error('Choose a photo or a PDF.');
    var url = URL.createObjectURL(f);
    try {
      var img = await new Promise(function (ok, no) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { no(new Error('That photo could not be read. Choose a JPEG, a PNG or a PDF.')); }; i.src = url; });
      var k = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      var b = await new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', 0.85); }); if (!b || b.size > MAX) throw new Error('That photo is too large. Choose a smaller one.');
      return { body: b, ext: 'jpg', type: 'image/jpeg' };
    } finally { URL.revokeObjectURL(url); }
  }

  async function mount(root, o) {
    if (!root) return; var esc = o.esc, f = o.app.form_data || {}, photo = null, proof = null, d;
    var r = await o.sb.rpc('my_profile_changes'); if (!root.isConnected) return;
    if (r.error || !r.data) { root.innerHTML = '<p class="notice i">Changing your details is not available right now. Refresh the page to try again.</p>'; return; }
    d = r.data; if (!d.open) { root.innerHTML = '<p class="notice i">To correct something here, please contact the training office.</p>'; return; }
    var pending = (d.requests || []).find(function (x) { return x.status === 'pending'; }), last = !pending && (d.requests || []).find(function (x) { return x.status !== 'cancelled'; });

    var field = function (id, label, control, hint) { return '<div class="pf-f"><label for="pf-' + id + '">' + label + '</label>' + control + (hint ? '<small id="pf-' + id + '-h">' + hint + '</small>' : '') + '</div>'; };
    var text = function (id, label, v, attrs, hint) { return field(id, label, '<input class="in" id="pf-' + id + '" name="' + id + '" value="' + esc(v || '') + '" ' + (attrs || '') + (hint ? ' aria-describedby="pf-' + id + '-h"' : '') + '>', hint); };
    var pick = function (id, label, list, v, none) { var all = v && list.indexOf(v) < 0 ? [v].concat(list) : list; return field(id, label, '<select class="in" id="pf-' + id + '" name="' + id + '">' + (none || !v ? '<option value="">' + (none || 'Choose') + '</option>' : '') + all.map(function (x) { return '<option' + (x === v ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>'); };
    var changes = function (x) { return '<ul class="pf-list">' + Object.keys(WORDS).filter(function (k) { return x.changes[k]; }).map(function (k) { return '<li><b>' + WORDS[k] + '</b> <span>' + esc(shown(k, x.changes[k][0])) + ' → ' + esc(shown(k, x.changes[k][1])) + '</span></li>'; }).join('') + (x.photo ? '<li><b>Passport photo</b> <span>A new photo</span></li>' : '') + '</ul>'; };
    var state = function (x) { return '<span class="pill ' + STATE[x.status][0] + '">' + STATE[x.status][1] + '</span>'; };

    root.innerHTML = '<section class="panel pf" aria-labelledby="pfA"><h3 id="pfA">Change your contact details</h3><p class="sub">These are saved straight away.</p><form id="pfContact" class="pf-form" novalidate>' +
      text('phone', 'Phone number', f.phone || o.phone, 'type="tel" inputmode="tel" autocomplete="tel" maxlength="20"') + text('whatsapp', 'WhatsApp number (optional)', d.whatsapp, 'type="tel" inputmode="tel" maxlength="20"') +
      text('address', 'Home address', f.address, 'autocomplete="street-address" maxlength="250"') + pick('state', 'State', STATES, f.state) + pick('education', 'Education', EDUCATION, f.education, 'Not given') + pick('occupation', 'Occupation', WORK, f.occupation, 'Not given') +
      '<p class="ih-err" role="alert" hidden></p><div class="row"><button class="btn" type="submit">Save</button></div></form></section>' +
      '<section class="panel pf" aria-labelledby="pfB"><h3 id="pfB">Correct your name, birth date, gender or photo</h3>' +
      (pending ? '<p>' + state(pending) + '</p><p class="sub">Sent on ' + day(pending.created_at) + '. You will be told in Notifications when it is answered.</p>' + changes(pending) + '<p class="ih-err" role="alert" hidden></p><div class="row"><button type="button" class="btn g" id="pfDrop">Withdraw this request</button></div>'
        : (last ? '<div class="pf-last">' + state(last) + ' <small>' + day(last.decided_at) + '</small>' + changes(last) + (last.note ? '<p><b>From the office:</b> ' + esc(last.note) + '</p>' : '') + '</div>' : '') +
        '<p class="sub">The registrar checks these first, because they are printed on your documents.</p><form id="pfAsk" class="pf-form" novalidate>' +
        text('firstName', 'First name', f.firstName, 'autocomplete="given-name" maxlength="80"') + text('surname', 'Surname', f.surname, 'autocomplete="family-name" maxlength="80"') + text('otherNames', 'Other names (optional)', f.otherNames, 'autocomplete="additional-name" maxlength="80"') +
        text('dob', 'Date of birth', f.dob, 'type="date" max="' + lastBirthday() + '"') + pick('gender', 'Gender', ['Male', 'Female'], f.gender) +
        '<div class="pf-f"><span class="pf-l" id="pfPicL">Passport photo (only if it should change)</span><div class="pf-file"><img id="pfPicNew" alt="The new photo you chose" hidden><button type="button" class="btn g" id="pfPic" aria-describedby="pfPicL">Choose a photo</button><input type="file" accept="image/jpeg,image/png" aria-label="New passport photo" hidden></div></div>' +
        '<div class="pf-f"><span class="pf-l" id="pfProofL">Proof: ID card or certificate</span><div class="pf-file"><button type="button" class="btn g" id="pfProof" aria-describedby="pfProofL pfProofH">Choose a file</button><input type="file" accept="image/jpeg,image/png,application/pdf" aria-label="Proof" hidden></div><small id="pfProofH">Not needed for a photo alone. It is deleted after the decision.</small></div>' +
        '<div class="pf-f pf-wide"><label for="pf-reason">Why should this change?</label><textarea class="in" id="pf-reason" name="reason" rows="3" maxlength="500"></textarea></div>' +
        '<p class="ih-err" role="alert" hidden></p><div class="row"><button class="btn" type="submit">Send to the registrar</button></div></form>') + '</section>' +
      '<section class="panel pf" aria-labelledby="pfC"><h3 id="pfC">Email</h3><p class="sub pf-mail">' + esc(o.user.email) + '. You sign in with this address, so only the training office can help you with it.</p></section>';

    var q = function (s) { return root.querySelector(s); };
    function say(box, t, at) { var e = box.querySelector('.ih-err'); e.textContent = t; e.hidden = !t; box.querySelectorAll('[aria-invalid]').forEach(function (x) { x.removeAttribute('aria-invalid'); }); if (at) { at.setAttribute('aria-invalid', 'true'); at.focus(); } }
    async function rpc(n, a) { var x = await o.sb.rpc(n, a); if (x.error) throw new Error(x.error.message); return x.data; }
    async function busy(box, b, word, work) { var was = b.textContent; b.disabled = true; b.textContent = word; say(box, ''); try { await work(); } catch (e) { say(box, e.message); b.disabled = false; b.textContent = was; } }
    var val = function (form, k) { return form.elements[k].value.trim().replace(/\s+/g, ' '); };

    var c = q('#pfContact'), start = {}; ['phone', 'whatsapp', 'address', 'state', 'education', 'occupation'].forEach(function (k) { start[k] = val(c, k); });
    c.onsubmit = function (e) {
      e.preventDefault(); var out = {}; Object.keys(start).forEach(function (k) { if (val(c, k) !== start[k]) out[k] = val(c, k); });
      if (!Object.keys(out).length) return say(c, 'Nothing has changed yet.');
      var number = /^(\+?234|0)[789][01]\d{8}$/, clean = function (v) { return v.replace(/[\s().-]/g, ''); };
      if ('phone' in out && !number.test(clean(out.phone))) return say(c, 'Enter a valid Nigerian phone number.', c.elements.phone);
      if (out.whatsapp && !number.test(clean(out.whatsapp))) return say(c, 'Enter a valid Nigerian WhatsApp number.', c.elements.whatsapp);
      if ('address' in out && out.address.length < 3) return say(c, 'Enter your home address.', c.elements.address);
      busy(c, c.querySelector('[type=submit]'), 'Saving…', async function () { await rpc('student_save_contact', { p_application: o.app.id, p_details: out }); o.toast('Your details are saved.'); await o.reload(); });
    };

    var drop = q('#pfDrop'); if (drop) drop.onclick = function () { var box = drop.closest('.pf'); busy(box, drop, 'Withdrawing…', async function () {
      var path = await rpc('student_withdraw_profile_change', { p_id: pending.id }); if (path) await o.sb.storage.from('profile-proofs').remove([path]).catch(function () {}); o.toast('Your request is withdrawn.'); await o.reload(); }); };

    var a = q('#pfAsk'); if (!a) return;
    function chooser(id, take) { var b = q(id), i = b.parentNode.querySelector('input'); b.onclick = function () { i.click(); }; i.onchange = async function () { var file = i.files[0]; if (!file) return; b.disabled = true; say(a, ''); try { await take(file, b); a.setAttribute('data-ah-edited', '1'); } catch (e) { say(a, e.message); } i.value = ''; b.disabled = false; }; }
    chooser('#pfPic', async function (file, b) { photo = await window.AHPassport.compress(file); var i = q('#pfPicNew'); if (i.src) URL.revokeObjectURL(i.src); i.src = URL.createObjectURL(photo); i.hidden = false; b.textContent = 'Choose another'; });
    chooser('#pfProof', async function (file, b) { proof = await proofFile(file); b.textContent = file.name.length > 28 ? file.name.slice(0, 25) + '…' : file.name; });
    a.onsubmit = function (e) {
      e.preventDefault(); var out = {}; Object.keys(WORDS).forEach(function (k) { if (val(a, k) !== (f[k] || '')) out[k] = val(a, k); }); var n = Object.keys(out).length, why = val(a, 'reason');
      if (!n && !photo) return say(a, 'Nothing has changed yet. Change a detail or choose a new photo.');
      if ('firstName' in out && out.firstName.length < 2) return say(a, 'Enter your first name.', a.elements.firstName);
      if ('surname' in out && out.surname.length < 2) return say(a, 'Enter your surname.', a.elements.surname);
      if ('dob' in out && (!out.dob || out.dob > lastBirthday())) return say(a, 'Enter a valid date of birth. Students must be at least 16 years old.', a.elements.dob);
      if ('gender' in out && !out.gender) return say(a, 'Select your gender.', a.elements.gender);
      if (n && !proof) return say(a, 'Add a proof, such as your ID card or a certificate.', q('#pfProof'));
      if (why.length < 10) return say(a, 'Tell us why, in a few words.', a.elements.reason);
      busy(a, a.querySelector('[type=submit]'), 'Sending…', async function () {
        var t = Date.now(), picPath = null, proofPath = null, up;
        if (proof && n) { proofPath = o.user.id + '/proof-' + t + '.' + proof.ext; up = await o.sb.storage.from('profile-proofs').upload(proofPath, proof.body, { upsert: false, contentType: proof.type }); if (up.error) throw new Error('The proof could not be sent. Please try again.'); }
        try {
          if (photo) { picPath = o.user.id + '/' + o.app.id + '/change-' + t + '.jpg'; up = await o.sb.storage.from('passports').upload(picPath, photo, { upsert: false, contentType: 'image/jpeg' }); if (up.error) throw new Error('The photo could not be sent. Please try again.'); }
          await rpc('student_ask_profile_change', { p_application: o.app.id, p_changes: out, p_reason: why, p_proof: proofPath, p_photo: picPath });
        } catch (x) { if (proofPath) await o.sb.storage.from('profile-proofs').remove([proofPath]).catch(function () {}); throw x; }
        o.toast('Sent. The registrar will check it.'); await o.reload();
      });
    };
  }
  window.AHProfileEdit = { mount: mount };
})();
