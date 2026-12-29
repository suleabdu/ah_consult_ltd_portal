/* Admin dashboard: Settings > Grading and score limits (V20.20). The administrator sets how many marks
   Attendance, CA and Exams carry, and the grades. The database checks the rules, says what they would change, and keeps
   published results on the rules they were published under (grading_save, migration 109). */
(function () {
  'use strict';
  var PARTS = [['attendance', 'Attendance'], ['ca', 'CA'], ['exams', 'Exams']];
  function view() {
    return '<div class="panel gr" id="gradingPanel"><h3>Grading and score limits</h3><p class="sub">Used everywhere marks appear: tutors’ marking, result uploads and templates, Exam Portal marks, students’ results, transcripts and result statements.</p>' +
      '<p class="sub" id="grState" role="status">Loading the grading rules…</p><form id="grForm" novalidate hidden><fieldset><legend>Score limits</legend><div class="gr-parts">' +
      PARTS.map(function (p) { return '<label>' + p[1] + '<input class="in" type="number" inputmode="numeric" min="1" max="98" step="1" name="' + p[0] + '" aria-describedby="grSum"></label>'; }).join('') + '</div><p id="grSum" class="gr-sum" role="status"></p></fieldset>' +
      '<fieldset><legend>Grades</legend><p class="sub">Highest first. Each grade starts at its mark and ends just below the grade above it.</p><ol class="gr-list" id="grBands"></ol><button type="button" class="btn s g" id="grAdd">Add a grade</button></fieldset>' +
      '<div class="gr-key"><b>Shown on results as</b><p id="grKey"></p></div><p class="lh-err" id="grErr" role="alert"></p><div class="row"><button class="btn" type="submit" id="grSave">Save grading rules</button><button class="btn g" type="button" id="grUndo">Undo changes</button><button class="btn g" type="button" id="grStd">Use the standard rules</button></div>' +
      '<small>Published results keep the limits and grades they were published with.</small></form></div>';
  }
  function mount(o) {
    var panel = o.root.querySelector('#gradingPanel'), G = window.AHGrading; if (!panel || !G) return;
    var esc = o.esc, sb = o.sb, form = panel.querySelector('#grForm'), list = panel.querySelector('#grBands'), err = panel.querySelector('#grErr'), save = panel.querySelector('#grSave'), bands = [], n = function (v) { return /^\d{1,3}$/.test(String(v).trim()) ? Number(v) : NaN; };
    function read() { list.querySelectorAll('li').forEach(function (li, i) { bands[i] = { name: li.querySelector('[data-k=name]').value.replace(/\s+/g, ' ').trim(), min: n(li.querySelector('[data-k=min]').value), pass: li.querySelector('[data-k=pass]').checked }; var l = li.querySelector('[data-k=letter]').value.trim().toUpperCase(); if (l) bands[i].letter = l; }); return Object.assign({ bands: bands }, PARTS.reduce(function (a, p) { a[p[0]] = n(form.elements[p[0]].value); return a; }, {})); }
    // The first thing that is wrong, in the same words as the database.
    function problem(r) {
      var sum = r.attendance + r.ca + r.exams, i, b;
      if (PARTS.some(function (p) { return !(r[p[0]] >= 1); })) return 'Attendance, CA and Exams each need a limit of at least 1.';
      if (sum !== 100) return 'The three limits must add up to 100. They add up to ' + sum + '.';
      for (i = 0; i < r.bands.length; i++) {
        b = r.bands[i];
        if (!b.name) return 'Grade ' + (i + 1) + ' needs a name.';
        if (r.bands.slice(0, i).some(function (x) { return x.name.toLowerCase() === b.name.toLowerCase(); })) return 'The grade “' + b.name + '” is there twice.';
        if (!(b.min >= 0 && b.min <= 100)) return '“' + b.name + '” needs a whole number from 0 to 100.';
        if (i && b.min >= r.bands[i - 1].min) return '“' + b.name + '” must start lower than the grade above it.';
        if (i && b.pass && !r.bands[i - 1].pass) return '“' + b.name + '” cannot be a pass when a higher grade is not.';
      }
      return r.bands[r.bands.length - 1].min !== 0 ? 'The lowest grade must start at 0.' : !r.bands[0].pass ? 'At least the highest grade must be a pass.' : '';
    }
    function show() {
      var r = read(), sum = r.attendance + r.ca + r.exams, s = panel.querySelector('#grSum'), p = problem(r); s.textContent = 'Total: ' + (isNaN(sum) ? '–' : sum) + ' of 100'; s.classList.toggle('is-bad', sum !== 100);
      panel.querySelector('#grKey').textContent = p ? 'Shown when the rules are complete.' : G.key(r.bands) + '.'; if (!p) err.textContent = ''; return p;
    }
    function rows() {
      list.innerHTML = bands.map(function (b, i) { var last = i === bands.length - 1, t = esc(b.name || 'grade ' + (i + 1)); return '<li><label>Grade<input class="in" data-k="name" maxlength="30" value="' + esc(b.name) + '"></label><label>Letter<input class="in" data-k="letter" maxlength="3" value="' + esc(b.letter || '') + '" placeholder="' + esc(b.name ? G.letter(b.name, bands) : '') + '" aria-label="Letter for ' + t + '"></label><label>From<input class="in" data-k="min" type="number" inputmode="numeric" min="0" max="100" step="1" value="' + (isNaN(b.min) ? '' : b.min) + '"' + (last ? ' readonly title="The lowest grade starts at 0"' : '') + '></label><label class="gr-pass"><input type="checkbox" data-k="pass"' + (b.pass ? ' checked' : '') + '> Pass</label><button type="button" class="btn s g" data-del="' + i + '" aria-label="Remove ' + t + '"' + (last || bands.length <= 2 ? ' disabled' : '') + '>Remove</button></li>'; }).join('');
      list.querySelectorAll('[data-del]').forEach(function (x) { x.onclick = function () { read(); bands.splice(Number(x.dataset.del), 1); rows(); panel.querySelector('#grAdd').focus(); }; });
      panel.querySelector('#grAdd').disabled = bands.length >= 10; show();
    }
    function fill(r) { bands = r.bands.map(function (b) { return Object.assign({}, b); }); PARTS.forEach(function (p) { form.elements[p[0]].value = r[p[0]]; }); err.textContent = ''; rows(); }
    form.oninput = show;
    panel.querySelector('#grAdd').onclick = function () { read(); var at = bands.length - 1, above = bands[at - 1]; bands.splice(at, 0, { name: '', min: NaN, pass: !!(above && above.pass) }); rows(); list.querySelectorAll('[data-k=name]')[at].focus(); };
    panel.querySelector('#grUndo').onclick = function () { fill(G.of()); }; panel.querySelector('#grStd').onclick = function () { fill(G.STANDARD); };
    form.onsubmit = async function (e) {
      e.preventDefault(); var bad = show(), r = read(), label = save.textContent; err.textContent = bad; if (bad) return;
      save.disabled = true; save.textContent = 'Checking…';
      try {
        var c = await sb.rpc('grading_save', { p_rules: r, p_save: false }); if (c.error) throw c.error; c = c.data;
        if (!c.changed) { o.toast('Nothing has changed.'); return; }
        var many = function (k, one) { return k + ' ' + one + (k === 1 ? '' : 's'); };
        if (!window.confirm('Use these grading rules from now on?\n\n' + G.limits(r) + '\n' + G.key(r.bands) + '\n\n' + (c.marks_converted ? '• ' + many(c.marks_converted, 'unpublished result') + ' already ' + (c.marks_converted === 1 ? 'has' : 'have') + ' marks. They are changed in proportion to the new limits.\n' : c.drafts ? '• ' + many(c.drafts, 'unpublished result') + ' will use the new grades.\n' : '') + '• ' + many(c.published_kept, 'published result') + (c.published_kept === 1 ? ' stays' : ' stay') + ' as published.\n• Templates downloaded earlier must be downloaded again.')) return;
        var s = await sb.rpc('grading_save', { p_rules: r, p_save: true }); if (s.error) throw s.error;
        fill(G.use(s.data.rules)); o.toast('Grading rules saved. They apply from now on.');
      } catch (x) { err.textContent = x.message || 'The rules could not be saved. Try again.'; } finally { save.disabled = false; save.textContent = label; }
    };
    sb.rpc('grading_rules').then(function (r) { if (!panel.isConnected) return; var st = panel.querySelector('#grState'); if (r.error) { st.textContent = r.error.message; return; } st.hidden = true; form.hidden = false; fill(G.use(r.data)); });
  }
  window.AHAdminGrading = { view: view, mount: mount };
})();
