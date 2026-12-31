/* V20.37: Students, Requests, Details. The registrar compares a student's old and new details, opens the proof and decides.
   admin_decide_profile_change (migration 128) checks the permission, changes the record and tells the student. */
(function () {
  'use strict';
  var WORDS = { firstName: 'First name', otherNames: 'Other names', surname: 'Surname', dob: 'Date of birth', gender: 'Gender', phone: 'Phone', whatsapp: 'WhatsApp', address: 'Home address', state: 'State', education: 'Education', occupation: 'Occupation' };
  var TABS = [['pending', 'Waiting'], ['done', 'Answered'], ['saved', 'Changed by students']];
  var when = function (x) { return x ? new Date(x).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; };
  function shown(k, v) { return !v ? 'Empty' : k === 'dob' && /^\d{4}-\d\d-\d\d$/.test(v) ? new Date(v + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : v; }

  function mount(o) {
    var root = o.root, esc = o.esc, sb = o.sb, d = null, tab = 'pending';
    async function rpc(n, a) { var r = await sb.rpc(n, a); if (r.error) throw new Error(r.error.message); return r.data; }
    async function load() {
      try { d = await rpc('admin_profile_changes'); } catch (e) { if (root.isConnected) root.innerHTML = '<div class="warnbox" role="alert">' + esc(e.message) + '</div>'; return; }
      if (root.isConnected) { o.count(of('pending').length); draw(); }
    }
    function of(t) { return (d.items || []).filter(function (x) { return t === 'done' ? x.status === 'approved' || x.status === 'rejected' : x.status === t; }); }
    function row(k, was, now) { return '<div class="pc-ch"><b>' + WORDS[k] + '</b><span class="pc-old"><small>' + 'Before' + '</small>' + esc(shown(k, was)) + '</span><span><small>New</small>' + esc(shown(k, now)) + '</span></div>'; }
    function rows(x) { return Object.keys(WORDS).filter(function (k) { return x.changes[k]; }).map(function (k) { return row(k, x.changes[k][0], x.changes[k][1]); }).join(''); }
    function card(x) {
      var wait = x.status === 'pending', id = esc(x.id), head = '<div class="hd"><div><b>' + esc(x.name) + '</b><p>' + esc(x.student_id || '') + ' · ' + esc(when(x.created_at)) + '</p></div>' + (wait ? '<span class="pill wait">Waiting</span>' : x.status === 'approved' ? '<span class="pill ok">Approved</span>' : x.status === 'rejected' ? '<span class="pill bad">Refused</span>' : '') + '</div>';
      var n = x.documents || 0, pics = !x.has_photo ? '' : !wait ? '<div class="pc-ch"><b>Passport photo</b><span>A new photo</span></div>' : '<div class="pc-ch"><b>Passport photo</b><span class="pc-old"><small>Before</small>' + (x.photo_now ? '<img data-pic="' + esc(x.photo_now) + '" alt="Photo on file">' : 'None') + '</span><span><small>New</small><img data-pic="' + esc(x.photo) + '" alt="New photo"></span></div>';
      return '<article class="item pc" data-pc="' + id + '">' + head + (x.reason ? '<p><b>Reason:</b> ' + esc(x.reason) + '</p>' : '') + rows(x) + pics +
        (wait ? (x.proof ? '<p><button type="button" class="btn s g" data-proof="' + esc(x.proof) + '">Open the proof</button></p>' : '') +
          (n ? '<label class="pc-again"><input type="checkbox" data-again><span>Issue ' + (n === 1 ? 'the document' : 'the ' + n + ' documents') + ' again with the new details<small>' + (n === 1 ? 'It keeps' : 'They keep') + ' the old details unless you tick this.</small></span></label>' : '') +
          '<div class="pc-no" hidden><label for="pcn-' + id + '">Why is it refused? The student sees this.</label><textarea class="in" id="pcn-' + id + '" rows="2" maxlength="500"></textarea></div><p class="ih-err" role="alert" hidden></p>' +
          '<div class="row"><button type="button" class="btn" data-yes>Approve</button><button type="button" class="btn r" data-no>Refuse</button></div>'
          : (x.note ? '<p><b>Note:</b> ' + esc(x.note) + '</p>' : '') + (x.decided_at ? '<p class="sub">' + esc(x.decided_by || 'Staff') + ', ' + esc(when(x.decided_at)) + (x.reissue ? '. Documents were issued again.' : '') + '</p>' : '')) + '</article>';
    }
    function draw() {
      var list = of(tab), none = { pending: 'Nothing is waiting.', done: 'No request has been answered yet.', saved: 'No student has changed their contact details yet.' }[tab];
      root.innerHTML = '<div class="pc-top"><div class="xm-segs" role="group" aria-label="Show">' + TABS.map(function (t) { var n = of(t[0]).length; return '<button type="button" class="xm-seg' + (t[0] === tab ? ' is-on' : '') + '" aria-pressed="' + (t[0] === tab) + '" data-tab="' + t[0] + '">' + t[1] + (t[0] === 'pending' && n ? ' (' + n + ')' : '') + '</button>'; }).join('') + '</div></div>' +
        (d.open ? '' : '<div class="warnbox">Students cannot change their details now. An administrator switched this off.</div>') + (list.length ? list.map(card).join('') : '<div class="notice i">' + none + '</div>') +
        (o.isAdmin ? '<section class="panel pc-switch"><div><b>Students can change their details</b><p class="sub">' + (d.open ? 'On' : 'Off') + '. To let another role decide, open Settings › Role permissions.</p></div><button type="button" class="btn g" data-switch>' + (d.open ? 'Turn off' : 'Turn on') + '</button></section>' : '');
      wire();
    }
    function say(box, t) { var e = box.querySelector('.ih-err'); e.textContent = t; e.hidden = !t; }
    function wire() {
      root.querySelectorAll('[data-tab]').forEach(function (b) { b.onclick = function () { tab = b.dataset.tab; draw(); var x = root.querySelector('[data-tab="' + tab + '"]'); if (x) x.focus(); }; });
      root.querySelectorAll('[data-pic]').forEach(function (i) { sb.storage.from('passports').createSignedUrl(i.dataset.pic, 600).then(function (r) { if (r.data && r.data.signedUrl) i.src = r.data.signedUrl; }); });
      root.querySelectorAll('[data-proof]').forEach(function (b) { b.onclick = async function () {
        var w = window.open('', '_blank'); if (w) w.opener = null; var r = await sb.storage.from('profile-proofs').createSignedUrl(b.dataset.proof, 300);
        if (r.error || !r.data || !r.data.signedUrl) { if (w) w.close(); return o.toast('The proof could not be opened.', 1); } if (w) w.location.replace(r.data.signedUrl); else location.assign(r.data.signedUrl); }; });
      var sw = root.querySelector('[data-switch]'); if (sw) sw.onclick = async function () { sw.disabled = true; try { await rpc('admin_profile_changes_switch', { p_open: !d.open }); o.toast(d.open ? 'Students can no longer change their details.' : 'Students can change their details.'); await load(); } catch (e) { sw.disabled = false; o.toast(e.message, 1); } };
      root.querySelectorAll('[data-pc]').forEach(function (box) {
        var yes = box.querySelector('[data-yes]'), no = box.querySelector('[data-no]'), area = box.querySelector('.pc-no'); if (!yes) return;
        async function decide(ok) {
          var note = area.hidden ? null : box.querySelector('textarea').value.trim(), again = box.querySelector('[data-again]');
          yes.disabled = no.disabled = true; say(box, '');
          try {
            var r = await rpc('admin_decide_profile_change', { p_id: box.dataset.pc, p_approve: ok, p_note: ok ? null : note, p_reissue: !!(ok && again && again.checked) });
            if (r && r.proof) await sb.storage.from('profile-proofs').remove([r.proof]).catch(function () {}); // not kept once it has been used
            o.toast(ok ? 'Approved. The student has been told.' : 'Refused. The student has been told.'); await o.changed();
          } catch (e) { say(box, e.message); yes.disabled = no.disabled = false; }
        }
        yes.onclick = function () { decide(true); };
        no.onclick = function () { if (area.hidden) { area.hidden = false; no.textContent = 'Refuse and tell the student'; area.querySelector('textarea').focus(); return; } if (area.querySelector('textarea').value.trim().length < 5) { say(box, 'Tell the student why, in a few words.'); area.querySelector('textarea').focus(); return; } decide(false); };
      });
    }
    root.innerHTML = '<p class="sub">Loading…</p>'; return load();
  }
  window.AHAdminProfileChanges = { mount: mount };
})();
