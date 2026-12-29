/* Settings > Backups (V20.29). An administrator types their portal password again, chooses a password for the file,
   and the page collects the records (backup_begin, backup_chunk) and the uploaded files, locks them into one file
   (js/backup-file.js), opens that file again to compare it, and saves it. Nothing leaves the browser unlocked.
   Below it: the weekly reminder email (backup_schedule_get / _set). */
(function () {
  'use strict';
  var DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  function checker(cfg) { return window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'ah-backup' } }); }
  function mb(n) { return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(1) + ' MB'; }
  var pause = function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };

  // Collects, locks, re-opens and compares. c: the freshly signed-in client; say(text, share done).
  async function make(c, password, say) {
    var F = window.AHBackupFile, must = function (r) { if (r.error) throw r.error; return r.data; };
    async function patient(work) { for (var i = 0; ; i++) { try { return await work(); } catch (e) { if (i === 2) throw e; await pause(1000 * (i + 1)); } } }
    say('Preparing the records…', 0.02);
    var m = must(await c.rpc('backup_begin')), w = await F.writer(password), all = m.chunks.length + m.files.length, done = 0, missing = [], kept = 0;
    var step = function (t) { done++; say(t, 0.05 + 0.8 * done / all); };
    await w.add({ kind: 'start', made_at: m.made_at, by: m.by, version: m.version, sequences: m.sequences, chunks: m.chunks.map(function (x) { return { n: x.n, table: x.table, rows: x.rows }; }) });
    for (var i = 0; i < m.chunks.length; i++) {
      var x = m.chunks[i], bytes = await patient(async function () { var b = new TextEncoder().encode(must(await c.rpc('backup_chunk', { p_id: m.id, p_n: x.n }))); if (await F.sha(b) !== x.sha) throw new Error('Part of the records did not arrive correctly. Try again.'); return b; });
      await w.add({ kind: 'rows', n: x.n, table: x.table, rows: x.rows, sha: x.sha }, bytes); step('Saving the records…');
    }
    for (var at = 0; at < m.files.length; at += 4) {
      var group = m.files.slice(at, at + 4), got = await Promise.all(group.map(function (f) { return patient(async function () { return new Uint8Array(await must(await c.storage.from(f.bucket).download(f.name)).arrayBuffer()); }).catch(function () { return null; }); }));
      for (var j = 0; j < group.length; j++) {
        if (got[j]) { kept++; await w.add({ kind: 'file', bucket: group[j].bucket, name: group[j].name, type: group[j].type, sha: await F.sha(got[j]) }, got[j]); } else missing.push(group[j].bucket + '/' + group[j].name);
        step('Saving uploaded files: ' + Math.min(at + j + 1, m.files.length) + ' of ' + m.files.length + '…');
      }
    }
    if (m.files.length && !kept) throw new Error('The uploaded files could not be read. Check your internet connection and try again.');
    await w.add({ kind: 'end', rows: m.chunks.length, files: kept, missing: missing }, null, true);
    say('Checking the finished file…', 0.9); var blob = w.done(); await F.read(blob, password); say('Recording the backup…', 0.98);
    return { blob: blob, files: kept, missing: missing, made_at: m.made_at, record: function () { return c.rpc('backup_finish', { p_id: m.id, p_files: kept, p_bytes: blob.size }); } };
  }

  function give(blob, name) { var a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 60000); }

  function mount(root, o) {
    var esc = o.esc, sb = o.sb, busy = false, day = function (v) { return new Date(v).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); };
    var pass = function (id, label, auto, hint) { return '<label for="' + id + '">' + label + '</label>' + (hint ? '<p class="sub bk-hint" id="' + id + 'H">' + hint + '</p>' : '') + '<input class="in" id="' + id + '" type="password" autocomplete="' + auto + '"' + (hint ? ' aria-describedby="' + id + 'H"' : '') + '>'; };
    root.innerHTML = '<section class="panel md bk" aria-labelledby="bkT"><h3 id="bkT">Download a backup</h3><p class="sub">Save a complete copy of the Student Hub on this computer: every record and every uploaded file, in one locked file.</p><p class="bk-last" id="bkLast"></p>' +
      '<div class="row" id="bkStart"><button type="button" class="btn" id="bkOpen">Download backup</button><button type="button" class="btn g" id="bkTest">Check a backup file</button></div>' +
      '<form id="bkForm" hidden novalidate>' + pass('bkPw', 'Your portal password', 'current-password') + '<div id="bkCodeBox" hidden><label for="bkCode">Code from your authenticator app</label><input class="in" id="bkCode" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></div>' +
      pass('bkNew', 'Choose a password for the file', 'new-password', 'At least 12 characters. Use a different password from your portal password.') + pass('bkAgain', 'Type the file password again', 'new-password') +
      '<label class="bk-tick" for="bkSaved"><input type="checkbox" id="bkSaved"> <span>I have saved the file password somewhere safe. Without it, nobody can open this backup.</span></label>' +
      '<div class="row"><button class="btn" type="submit" id="bkGo">Make and download</button><button type="button" class="btn g" id="bkCancel">Cancel</button></div></form>' +
      '<form id="bkCheck" hidden novalidate><label for="bkFile">Backup file</label><input class="in" id="bkFile" type="file" accept=".ahbackup">' + pass('bkFilePw', 'File password', 'off') + '<div class="row"><button class="btn" type="submit" id="bkCheckGo">Check the file</button><button type="button" class="btn g" id="bkCheckCancel">Cancel</button></div></form>' +
      '<div id="bkWork" hidden><p id="bkSay" role="status"></p><progress id="bkBar" max="1" value="0" aria-label="Backup progress"></progress><p class="sub">Keep this page open.</p></div><p class="md-msg" id="bkMsg" role="alert"></p><div id="bkDone" role="status"></div></section>' +
      '<section class="panel md bk" aria-labelledby="bwT"><h3 id="bwT">Weekly backup reminder</h3><p class="sub">An email with a button that opens this page. The backup itself is never attached, and only an administrator can download it.</p><form id="bwForm" novalidate><p class="sub">Loading…</p></form><p class="md-msg" id="bwMsg" role="alert"></p></section>';
    var q = function (s) { return root.querySelector(s); }, msg = q('#bkMsg'), forms = [q('#bkForm'), q('#bkCheck')], pending = null;
    var bad = function (t, field) { msg.textContent = t; if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); } };
    function show(which) { forms.forEach(function (f) { f.hidden = f !== which; if (f !== which) f.reset(); }); q('#bkStart').hidden = !!which; q('#bkWork').hidden = true; msg.textContent = ''; if (which) { q('#bkDone').innerHTML = ''; which.querySelector('input').focus(); } }
    function drop() { if (pending) { try { pending.auth.signOut({ scope: 'local' }); } catch (_) { /* memory-only session */ } pending = null; } q('#bkCodeBox').hidden = true; }
    root.addEventListener('input', function (e) { e.target.removeAttribute('aria-invalid'); msg.textContent = ''; });
    q('#bkOpen').onclick = function () { show(forms[0]); }; q('#bkTest').onclick = function () { show(forms[1]); };
    q('#bkCancel').onclick = function () { drop(); show(null); q('#bkOpen').focus(); }; q('#bkCheckCancel').onclick = function () { show(null); q('#bkTest').focus(); };
    var leaving = function (e) { if (busy) { e.preventDefault(); e.returnValue = ''; } };

    forms[0].onsubmit = async function (e) {
      e.preventDefault(); if (busy) return; var pw = q('#bkPw'), n = q('#bkNew'), a = q('#bkAgain'), code = q('#bkCode'); msg.textContent = '';
      if (!pw.value) return bad('Enter your portal password.', pw);
      if (n.value.length < 12) return bad('The file password needs at least 12 characters.', n);
      if (n.value === pw.value) return bad('Use a different password for the file.', n);
      if (a.value !== n.value) return bad('The two file passwords are not the same.', a);
      if (!q('#bkSaved').checked) return bad('Save the file password first, then tick the box.', q('#bkSaved'));
      if (pending && !/^\d{6}$/.test(code.value.trim())) return bad('Enter the 6-digit code from your authenticator app.', code);
      busy = true; q('#bkGo').disabled = true; window.addEventListener('beforeunload', leaving);
      var working = function (t, share) { forms[0].hidden = true; q('#bkWork').hidden = false; q('#bkSay').textContent = t; q('#bkBar').value = share; }, stop = function (t, field) { forms[0].hidden = false; q('#bkWork').hidden = true; bad(t, field); };
      try {
        var c = pending || (o.client || checker)(o.config || {}), r;
        if (!pending) {
          r = await c.auth.signInWithPassword({ email: o.email, password: pw.value });
          if (r.error) return stop(/invalid|credentials/i.test(r.error.message) ? 'That portal password is not correct.' : 'Your password could not be checked. Check your internet connection and try again.', pw);
          pending = c;
        }
        r = await c.auth.mfa.listFactors(); if (r.error) return stop('Your sign-in could not be checked. Try again.');
        var factor = (r.data.totp || []).find(function (f) { return f.status === 'verified'; });
        if (factor) {
          if (q('#bkCodeBox').hidden) { q('#bkCodeBox').hidden = false; return stop('Two-factor sign-in is on for your account. Enter the code from your authenticator app.', code); }
          r = await c.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.value.trim() }); if (r.error) { code.value = ''; return stop('The code was not accepted. Check it and try again.', code); }
        }
        var b = await make(c, n.value, working), name = 'student-hub-backup-' + new Date(b.made_at).toLocaleDateString('en-CA') + '.ahbackup';
        give(b.blob, name); r = await b.record(); drop(); show(null);
        q('#bkDone').innerHTML = '<div class="md-ok bk-ok"><b>Backup downloaded and checked.</b><br>' + esc(name) + ' (' + mb(b.blob.size) + ', ' + b.files + ' uploaded file' + (b.files === 1 ? '' : 's') + '). Look for it in your Downloads folder, then copy it to a USB drive or a private cloud folder.' +
          (r.error ? '<br>The file is good, but the date could not be recorded here.' : '') + '</div>' + (b.missing.length ? '<div class="warnbox" role="alert"><b>' + b.missing.length + ' uploaded file' + (b.missing.length === 1 ? '' : 's') + ' could not be read</b> and ' + (b.missing.length === 1 ? 'is' : 'are') + ' not in the backup: ' + esc(b.missing.slice(0, 5).join(', ')) + (b.missing.length > 5 ? ' and more' : '') + '.</div>' : '') +
          '<button type="button" class="btn s g" id="bkSaveAgain">Save the file again</button>';
        q('#bkSaveAgain').onclick = function () { give(b.blob, name); }; load(); if (o.changed) o.changed();
      } catch (err) { drop(); stop(err && err.message && !/fetch|network/i.test(err.message) ? err.message : 'The backup could not be finished. Check your internet connection and try again.'); }
      finally { busy = false; q('#bkGo').disabled = false; window.removeEventListener('beforeunload', leaving); }
    };

    forms[1].onsubmit = async function (e) {
      e.preventDefault(); if (busy) return; var f = q('#bkFile'), pw = q('#bkFilePw'); msg.textContent = '';
      if (!f.files || !f.files[0]) return bad('Choose a backup file.', f); if (!pw.value) return bad('Enter the file password.', pw);
      busy = true; var b = q('#bkCheckGo'); b.disabled = true; b.textContent = 'Checking…';
      try {
        var r = await window.AHBackupFile.read(f.files[0], pw.value), many = {}; r.start.chunks.forEach(function (x) { many[x.table] = (many[x.table] || 0) + x.rows; }); show(null);
        q('#bkDone').innerHTML = '<div class="md-ok bk-ok"><b>This backup is complete and opens.</b><br>Made on ' + esc(day(r.start.made_at)) + ' by ' + esc(r.start.by || 'an administrator') + ': ' + (many['auth.users'] || 0) + ' accounts, ' + (many['public.applications'] || 0) + ' applications, ' + (many['public.payments'] || 0) + ' payments and ' + r.files + ' uploaded files' + (r.end.missing.length ? ' (' + r.end.missing.length + ' could not be read when it was made)' : '') + '.</div>';
      } catch (err) { bad(err.message || 'This file could not be checked.', pw); } finally { busy = false; b.disabled = false; b.textContent = 'Check the file'; }
    };

    // ---------- weekly reminder ----------
    var w = q('#bwForm'), wm = q('#bwMsg');
    function draw(x) {
      var last = x.last; q('#bkLast').innerHTML = (last ? 'Last downloaded: <b>' + esc(day(last.made_at)) + '</b>' + (last.by ? ' by ' + esc(last.by) : '') + ' (' + mb(last.bytes) + ').' : 'No backup has been downloaded yet.') + (x.due ? ' <span class="pill wait">Due this week</span>' : '');
      w.innerHTML = '<label class="bk-tick" for="bwOn"><input type="checkbox" id="bwOn"' + (x.enabled ? ' checked' : '') + '> <span>Send a reminder every week</span></label><label for="bwMail">Email addresses</label><p class="sub bk-hint" id="bwMailH">One on each line, up to 5.</p><textarea class="in" id="bwMail" rows="3" aria-describedby="bwMailH" autocomplete="off" spellcheck="false">' + esc((x.emails || []).join('\n')) + '</textarea>' +
        '<label for="bwDay">Day</label><select class="in" id="bwDay">' + DAYS.map(function (d, i) { return '<option value="' + (i + 1) + '"' + (x.weekday === i + 1 ? ' selected' : '') + '>' + d + ', 8 in the morning</option>'; }).join('') + '</select>' +
        ((x.not_admins || []).length ? '<p class="bk-note">Not an administrator, so the button will not let them download: ' + esc(x.not_admins.join(', ')) + '</p>' : '') +
        (x.enabled && !x.sender_works ? '<p class="bk-note">No email has been sent from this portal yet. Until email sending is set up, the reminder appears on your Home page.</p>' : '') + '<div class="row"><button class="btn" type="submit" id="bwSave">Save reminder</button></div>';
    }
    async function load() { var r = await sb.rpc('backup_schedule_get'); if (!root.isConnected) return; if (r.error) { w.innerHTML = '<div class="warnbox">' + esc(r.error.message) + '</div>'; return; } draw(r.data || {}); }
    w.onsubmit = async function (e) {
      e.preventDefault(); var b = q('#bwSave'); wm.textContent = ''; b.disabled = true;
      var r = await sb.rpc('backup_schedule_set', { p_enabled: q('#bwOn').checked, p_emails: q('#bwMail').value.split(/[\s,;]+/).filter(Boolean), p_weekday: Number(q('#bwDay').value), p_site: location.origin });
      b.disabled = false; if (r.error) { wm.textContent = r.error.message || 'The reminder could not be saved. Try again.'; return; } draw(r.data || {}); o.toast('Reminder saved.'); if (o.changed) o.changed();
    };
    w.oninput = function () { wm.textContent = ''; };
    load();
  }
  window.AHBackup = { mount: mount, make: make };
})();
