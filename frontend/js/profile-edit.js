/* V20.41: one form for a student's details. The Profile page has one "Update profile details" button; it opens the details in
   place, with anything missing marked, and one Save. The database decides what is saved at once and what the registrar checks
   first (student_update_profile, migration 135). The photo has its own single button on the page (js/pages/portal.js). */
(function () {
  'use strict';
  var STATES = ['Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara'];
  var EDUCATION = ['Primary', 'Secondary', 'Bachelor Degree', 'Masters Degree', 'Ph.D Holder'], WORK = ['Civil Servant', 'Private Worker', 'Student'];
  var WORDS = { firstName: 'First name', otherNames: 'Other names', surname: 'Surname', dob: 'Date of birth', gender: 'Gender' };
  var STATE = { pending: ['wait', 'Waiting for the registrar'], approved: ['ok', 'Approved'], rejected: ['bad', 'Not accepted'], cancelled: ['none', 'Withdrawn'] };
  var day = function (x) { return x ? new Date(x).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };
  function shown(k, v) { return !v ? 'Empty' : k === 'dob' && /^\d{4}-\d\d-\d\d$/.test(v) ? new Date(v + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : v; }
  function lastBirthday() { var d = new Date(); return new Date(Date.UTC(d.getUTCFullYear() - 16, d.getUTCMonth(), d.getUTCDate())).toISOString().slice(0, 10); }

  // o.view: the details on the page; o.button: "Update profile details"; o.note: where a waiting change is shown.
  async function mount(o) {
    var esc = o.esc, view = o.view, f = o.app.form_data || {}, r = await o.sb.rpc('my_profile_changes'), d = r.data; if (!view.isConnected) return;
    var tell = function (t) { o.button.hidden = true; o.note.innerHTML = '<p class="notice i">' + t + '</p>'; };
    if (r.error || !d) return tell('Changing your details is not available right now. Refresh the page to try again.');
    if (!d.open) return tell('To correct something here, please contact the training office.');
    var pending = (d.requests || []).find(function (x) { return x.status === 'pending'; }), last = !pending && (d.requests || []).find(function (x) { return x.status !== 'cancelled'; });
    var changes = function (x) { return '<ul class="pf-list">' + Object.keys(WORDS).filter(function (k) { return x.changes[k]; }).map(function (k) { return '<li><b>' + WORDS[k] + '</b> <span>' + esc(shown(k, x.changes[k][0])) + ' → ' + esc(shown(k, x.changes[k][1])) + '</span></li>'; }).join('') + (x.photo ? '<li><b>Passport photo</b> <span>A new photo</span></li>' : '') + '</ul>'; };
    var note = pending || (last && last.status === 'rejected' ? last : null), rpc = async function (n, a) { var x = await o.sb.rpc(n, a); if (x.error) throw new Error(x.error.message); return x.data; };
    if (note) o.note.innerHTML = '<div class="pf-last"><span class="pill ' + STATE[note.status][0] + '">' + STATE[note.status][1] + '</span> <small>' + day(note.decided_at || note.created_at) + '</small>' + changes(note) + (note.note ? '<p><b>From the office:</b> ' + esc(note.note) + '</p>' : '') +
      (pending ? '<p class="sub">You will be told in Notifications when it is answered.</p><p class="ih-err" role="alert" hidden></p><button type="button" class="btn s g" id="pfDrop">Withdraw this change</button>' : '') + '</div>';
    var drop = o.note.querySelector('#pfDrop'); if (drop) drop.onclick = async function () {
      drop.disabled = true; try { var path = await rpc('student_withdraw_profile_change', { p_id: pending.id }); if (path) await o.sb.storage.from('profile-proofs').remove([path]).catch(function () {}); o.toast('Your change is withdrawn.'); await o.reload(); }
      catch (e) { var x = o.note.querySelector('.ih-err'); x.textContent = e.message; x.hidden = false; drop.disabled = false; } };
    o.button.disabled = false; o.button.onclick = function () { form(o, f, d, pending, rpc); };
  }

  function form(o, f, d, pending, rpc) {
    var esc = o.esc, view = o.view, was = view.innerHTML, wait = pending ? pending.changes : {};
    var field = function (id, label, v, control, hint) { var h = wait[id] ? 'Waiting for the registrar.' : !v && hint !== '' ? 'Missing. Please fill this in.' : hint || '';
      return '<div class="pf-f' + (!v && !wait[id] && hint !== '' ? ' is-missing' : '') + '"><label for="pf-' + id + '">' + label + '</label>' + control(' id="pf-' + id + '" name="' + id + '"' + (h ? ' aria-describedby="pf-' + id + '-h"' : '') + (wait[id] ? ' disabled' : '')) + (h ? '<small id="pf-' + id + '-h">' + h + '</small>' : '') + '</div>'; };
    var text = function (id, label, v, attrs, hint) { v = wait[id] ? wait[id][1] : v; return field(id, label, v, function (a) { return '<input class="in"' + a + ' value="' + esc(v || '') + '" ' + (attrs || '') + '>'; }, hint); };
    var pick = function (id, label, list, v) { v = wait[id] ? wait[id][1] : v; var all = v && list.indexOf(v) < 0 ? [v].concat(list) : list; return field(id, label, v, function (a) { return '<select class="in"' + a + '>' + (v ? '' : '<option value="">Choose</option>') + all.map(function (x) { return '<option' + (x === v ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>'; }); };
    view.innerHTML = '<form id="pfForm" class="pf pf-form" novalidate aria-label="Update profile details">' +
      text('firstName', 'First name', f.firstName, 'autocomplete="given-name" maxlength="80"') + text('surname', 'Surname', f.surname, 'autocomplete="family-name" maxlength="80"') + text('otherNames', 'Other names (optional)', f.otherNames, 'autocomplete="additional-name" maxlength="80"', '') +
      text('dob', 'Date of birth', f.dob, 'type="date" max="' + lastBirthday() + '"') + pick('gender', 'Gender', ['Male', 'Female'], f.gender) +
      text('phone', 'Phone number', f.phone || o.phone, 'type="tel" inputmode="tel" autocomplete="tel" maxlength="20"') + text('whatsapp', 'WhatsApp number (optional)', d.whatsapp, 'type="tel" inputmode="tel" maxlength="20"', '') +
      text('address', 'Home address', f.address, 'autocomplete="street-address" maxlength="250"') + pick('state', 'State', STATES, f.state) + pick('education', 'Education', EDUCATION, f.education) + pick('occupation', 'Occupation', WORK, f.occupation) +
      '<p class="sub pf-wide">Your name, birth date and gender are printed on your documents, so the registrar checks a change to them first. Everything else is saved at once. You sign in with <b class="pf-mail">' + esc(o.user.email) + '</b>; only the training office can change it.</p>' +
      '<p class="ih-err" role="alert" hidden></p><div class="row"><button class="btn" type="submit">Save</button><button class="btn g" type="button" id="pfClose">Cancel</button></div></form>';
    o.button.hidden = true;
    var c = view.querySelector('form'), start = {}, val = function (k) { return c.elements[k].value.trim().replace(/\s+/g, ' '); };
    var close = function () { view.innerHTML = was; o.button.hidden = false; o.button.focus(); };
    [].forEach.call(c.elements, function (e) { if (e.name) start[e.name] = val(e.name); });
    c.querySelector('#pfClose').onclick = close; (c.querySelector('.is-missing .in') || c.querySelector('.in:not([disabled])')).focus();
    function say(t, k) { var e = c.querySelector('.ih-err'); e.textContent = t; e.hidden = !t; c.querySelectorAll('[aria-invalid]').forEach(function (x) { x.removeAttribute('aria-invalid'); }); if (k) { c.elements[k].setAttribute('aria-invalid', 'true'); c.elements[k].focus(); } }
    c.onsubmit = async function (e) {
      e.preventDefault(); var out = {}; Object.keys(start).forEach(function (k) { if (val(k) !== start[k]) out[k] = val(k); });
      if (!Object.keys(out).length) return say('Nothing has changed yet.');
      var number = /^(\+?234|0)[789][01]\d{8}$/, clean = function (v) { return v.replace(/[\s().-]/g, ''); };
      if ('firstName' in out && out.firstName.length < 2) return say('Enter your first name.', 'firstName');
      if ('surname' in out && out.surname.length < 2) return say('Enter your surname.', 'surname');
      if ('dob' in out && (!out.dob || out.dob > lastBirthday())) return say('Enter a valid date of birth. Students must be at least 16 years old.', 'dob');
      if ('phone' in out && !number.test(clean(out.phone))) return say('Enter a valid Nigerian phone number.', 'phone');
      if (out.whatsapp && !number.test(clean(out.whatsapp))) return say('Enter a valid Nigerian WhatsApp number.', 'whatsapp');
      if ('address' in out && out.address.length < 3) return say('Enter your home address.', 'address');
      var b = c.querySelector('[type=submit]'); b.disabled = true; b.textContent = 'Saving…'; say('');
      try { var r = await rpc('student_update_profile', { p_application: o.app.id, p_details: out }), n = (r.waiting || []).length;
        o.toast(!n ? 'Your details are saved.' : (r.saved || []).length ? 'Saved. The registrar will check the change to your ' + words(r.waiting) + '.' : 'Sent. The registrar will check the change to your ' + words(r.waiting) + '.'); await o.reload(); }
      catch (x) { say(x.message); b.disabled = false; b.textContent = 'Save'; }
    };
  }
  function words(l) { return l.map(function (k) { return (WORDS[k] || k).toLowerCase(); }).join(', ').replace(/, ([^,]*)$/, ' and $1'); }
  window.AHProfileEdit = { mount: mount };
})();
