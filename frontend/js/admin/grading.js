/* Admin dashboard: Settings > Grading and assessments (V20.20, V20.35). The administrator chooses the assessments (up to
   six, worth 100 together) and the grades: the standard ones, or those of a single intake. The database checks the rules,
   says what they would change, keeps published results on their own rules, and refuses to add or remove an assessment once
   an intake has marks (grading_save, migration 124). */
(function () {
  'use strict';
  function view() {
    return '<div class="panel gr" id="gradingPanel"><h3>Grading and assessments</h3><p class="sub">Used everywhere marks appear: tutors’ marking, result uploads and templates, Exam Portal marks, students’ results, transcripts and result statements.</p>' +
      '<p class="sub" id="grState" role="status">Loading the grading rules…</p><form id="grForm" novalidate hidden><div class="gr-for"><label for="grFor">Set the rules for</label><select class="in" id="grFor"></select><p class="sub" id="grNow"></p></div>' +
      '<fieldset><legend>Assessments</legend><p class="sub" id="grLock"></p><ol class="gr-list gr-parts" id="grParts"></ol><p id="grSum" class="gr-sum" role="status"></p><button type="button" class="btn s g" id="grMore">Add an assessment</button></fieldset>' +
      '<fieldset><legend>Grades</legend><p class="sub">Highest first. Each grade starts at its mark and ends just below the grade above it.</p><ol class="gr-list" id="grBands"></ol><button type="button" class="btn s g" id="grAdd">Add a grade</button></fieldset>' +
      '<div class="gr-key"><b>Shown on results as</b><p id="grKey"></p></div><p class="lh-err" id="grErr" role="alert"></p><div class="row"><button class="btn" type="submit" id="grSave">Save grading rules</button><button class="btn g" type="button" id="grUndo">Undo changes</button><button class="btn g" type="button" id="grStd">Use 40, 30 and 30</button></div>' +
      '<small>Published results keep the limits and grades they were published with.</small></form></div>';
  }
  function mount(o) {
    var panel = o.root.querySelector('#gradingPanel'), G = window.AHGrading; if (!panel || !G) return;
    var esc = o.esc, sb = o.sb, q = function (id) { return panel.querySelector('#' + id); }, form = q('grForm'), list = q('grBands'), box = q('grParts'), err = q('grErr'), save = q('grSave'), pick = q('grFor'), bands = [], parts = [], intakes = [], n = function (v) { return /^\d{1,3}$/.test(String(v).trim()) ? Number(v) : NaN; };
    var tidy = function (v) { return v.replace(/\s+/g, ' ').trim(); }, now = function () { return pick.value ? G.intake(pick.value) : G.of(); }, scored = function () { return G.of().scored || []; };
    // Assessments are fixed once an intake has marks. The standard set can always change: those intakes keep theirs.
    var locked = function () { return !!pick.value && scored().indexOf(pick.value) >= 0; };
    function read() {
      box.querySelectorAll('li').forEach(function (li, i) { parts[i] = Object.assign({}, parts[i], { label: tidy(li.querySelector('[data-k=label]').value), max: n(li.querySelector('[data-k=max]').value) }); });
      list.querySelectorAll('li').forEach(function (li, i) { bands[i] = { name: tidy(li.querySelector('[data-k=name]').value), min: n(li.querySelector('[data-k=min]').value), pass: li.querySelector('[data-k=pass]').checked }; var l = li.querySelector('[data-k=letter]').value.trim().toUpperCase(); if (l) bands[i].letter = l; });
      return { parts: parts.slice(), bands: bands.slice() };
    }
    var total = function (r) { return r.parts.reduce(function (t, p) { return t + p.max; }, 0); };
    // The first thing that is wrong, in the same words as the database.
    function problem(r) {
      var sum = total(r), i, b;
      for (i = 0; i < r.parts.length; i++) {
        b = r.parts[i];
        if (!b.label) return 'Assessment ' + (i + 1) + ' needs a name.';
        if (r.parts.slice(0, i).some(function (x) { return x.label.toLowerCase() === b.label.toLowerCase(); })) return 'The assessment “' + b.label + '” is there twice.';
        if (!(b.max >= 1)) return b.label + ' needs a limit of at least 1.';
      }
      if (sum !== 100) return 'The limits must add up to 100. They add up to ' + sum + '.';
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
      var r = read(), sum = total(r), s = q('grSum'), p = problem(r); s.textContent = 'Total: ' + (isNaN(sum) ? '–' : sum) + ' of 100'; s.classList.toggle('is-bad', sum !== 100);
      q('grKey').textContent = p ? 'Shown when the rules are complete.' : G.limits(r) + '. ' + G.key(r.bands) + '.'; if (!p) err.textContent = ''; return p;
    }
    function drawParts() {
      var shut = locked();
      box.innerHTML = parts.map(function (p, i) {
        var t = esc(p.label || 'assessment ' + (i + 1)), exam = p.key === 'exams';
        return '<li><label>Assessment<input class="in" data-k="label" maxlength="24" value="' + esc(p.label) + '"></label><label>Out of<input class="in" data-k="max" type="number" inputmode="numeric" min="1" max="100" step="1" value="' + (isNaN(p.max) ? '' : p.max) + '" aria-label="' + t + ' out of" aria-describedby="grSum"></label>' +
          (exam ? '<small class="gr-stay">Exam Portal marks go here</small>' : '<button type="button" class="btn s g" data-part="' + i + '" aria-label="Remove ' + t + '"' + (shut ? ' disabled' : '') + '>Remove</button>') + '</li>';
      }).join('');
      box.querySelectorAll('[data-part]').forEach(function (x) { x.onclick = function () { read(); parts.splice(Number(x.dataset.part), 1); drawParts(); show(); q('grMore').focus(); }; });
      q('grMore').disabled = shut || parts.length >= 6; q('grMore').hidden = shut;
      q('grLock').textContent = shut ? 'Marks are already entered in this intake, so assessments cannot be added or removed. You can still rename them and change the limits.' : 'Up to six, for example Attendance, Assignment, CA, Project and Exams. Together they are worth 100.' + (pick.value ? ' They lock when the first mark is entered in this intake.' : ' Intakes that already have marks keep the assessments they started with.');
    }
    function rows() {
      list.innerHTML = bands.map(function (b, i) { var last = i === bands.length - 1, t = esc(b.name || 'grade ' + (i + 1)); return '<li><label>Grade<input class="in" data-k="name" maxlength="30" value="' + esc(b.name) + '"></label><label>Letter<input class="in" data-k="letter" maxlength="3" value="' + esc(b.letter || '') + '" placeholder="' + esc(b.name ? G.letter(b.name, bands) : '') + '" aria-label="Letter for ' + t + '"></label><label>From<input class="in" data-k="min" type="number" inputmode="numeric" min="0" max="100" step="1" value="' + (isNaN(b.min) ? '' : b.min) + '"' + (last ? ' readonly title="The lowest grade starts at 0"' : '') + '></label><label class="gr-pass"><input type="checkbox" data-k="pass"' + (b.pass ? ' checked' : '') + '> Pass</label><button type="button" class="btn s g" data-del="' + i + '" aria-label="Remove ' + t + '"' + (last || bands.length <= 2 ? ' disabled' : '') + '>Remove</button></li>'; }).join('');
      list.querySelectorAll('[data-del]').forEach(function (x) { x.onclick = function () { read(); bands.splice(Number(x.dataset.del), 1); rows(); q('grAdd').focus(); }; });
      q('grAdd').disabled = bands.length >= 10; show();
    }
    function fill(r) { box.innerHTML = list.innerHTML = ''; bands = r.bands.map(function (b) { return Object.assign({}, b); }); parts = G.parts(r).map(function (p) { return Object.assign({}, p); }); err.textContent = ''; drawParts(); rows(); }
    function choose() {
      var own = pick.value && (G.of().intakes || {})[pick.value] != null, others = intakes.filter(function (i) { return (G.of().intakes || {})[i.id] == null; }).map(function (i) { return i.label; });
      q('grNow').textContent = pick.value ? (own ? 'This intake has its own rules.' : 'This intake uses the standard rules now. Saving here gives it its own.') : 'Used by every new intake' + (others.length ? ', and by ' + others.slice(0, 4).join(', ') + (others.length > 4 ? ' and ' + (others.length - 4) + ' more' : '') : '') + '.';
      fill(now());
    }
    form.oninput = function (e) { if (e.target !== pick) show(); };
    var was = '', same = function () { var r = read(), c = now(); return JSON.stringify([r.parts.map(function (p) { return [p.key, p.label, p.max]; }), r.bands]) === JSON.stringify([G.parts(c).map(function (p) { return [p.key, p.label, p.max]; }), c.bands.map(function (b) { var x = { name: b.name, min: b.min, pass: b.pass }; if (b.letter) x.letter = b.letter; return x; })]); };
    pick.onchange = function () { var next = pick.value; pick.value = was; if (!same() && !window.confirm('Leave without saving these rules?')) return; pick.value = was = next; choose(); };
    q('grMore').onclick = function () { read(); var at = parts.map(function (p) { return p.key; }).indexOf('exams'); if (at < 0) at = parts.length; parts.splice(at, 0, { label: '', max: NaN }); drawParts(); show(); box.querySelectorAll('[data-k=label]')[at].focus(); };
    q('grAdd').onclick = function () { read(); var at = bands.length - 1, above = bands[at - 1]; bands.splice(at, 0, { name: '', min: NaN, pass: !!(above && above.pass) }); rows(); list.querySelectorAll('[data-k=name]')[at].focus(); };
    q('grUndo').onclick = function () { fill(now()); }; q('grStd').onclick = function () { if (locked() && G.parts(now()).map(function (p) { return p.key; }).sort().join() !== 'attendance,ca,exams') { err.textContent = 'Marks are already entered in this intake, so its assessments stay.'; return; } fill(G.STANDARD); };
    form.onsubmit = async function (e) {
      e.preventDefault(); var bad = show(), r = read(), label = save.textContent; err.textContent = bad; if (bad) return;
      var place = pick.value || null, ask = function (go) { return sb.rpc('grading_save', { p_rules: r, p_save: go, p_intake: place }); };
      save.disabled = true; save.textContent = 'Checking…';
      try {
        var c = await ask(false); if (c.error) throw c.error; c = c.data;
        if (!c.changed) { o.toast('Nothing has changed.'); return; }
        var many = function (k, one) { return k + ' ' + one + (k === 1 ? '' : 's'); };
        if (!window.confirm((place ? 'Use these grading rules in ' + pick.selectedOptions[0].textContent + '?' : 'Use these grading rules from now on?') + '\n\n' + G.limits(r) + '\n' + G.key(r.bands) + '\n\n' + (c.marks_converted ? '• ' + many(c.marks_converted, 'unpublished result') + ' already ' + (c.marks_converted === 1 ? 'has' : 'have') + ' marks. They are changed in proportion to the new limits.\n' : c.drafts ? '• ' + many(c.drafts, 'unpublished result') + ' will use the new rules.\n' : '') + (c.intakes_kept ? '• These intakes already have marks and keep their assessments: ' + c.intakes_kept + '.\n' : '') + '• ' + many(c.published_kept, 'published result') + (c.published_kept === 1 ? ' stays' : ' stay') + ' as published.\n• Templates downloaded earlier must be downloaded again.')) return;
        var s = await ask(true); if (s.error) throw s.error;
        G.use(s.data.rules); choose(); o.toast('Grading rules saved. They apply from now on.');
      } catch (x) { err.textContent = x.message || 'The rules could not be saved. Try again.'; } finally { save.disabled = false; save.textContent = label; }
    };
    Promise.all([sb.rpc('grading_rules'), sb.from('intakes').select('id,label,archived_at').order('opens_at', { ascending: false })]).then(function (a) {
      if (!panel.isConnected) return; var r = a[0], st = q('grState'); if (r.error) { st.textContent = r.error.message; return; }
      G.use(r.data); intakes = ((a[1] || {}).data || []).filter(function (i) { return !i.archived_at; });
      pick.innerHTML = '<option value="">All new intakes (standard)</option>' + intakes.map(function (i) { return '<option value="' + esc(i.id) + '">' + esc(i.label) + '</option>'; }).join('');
      st.hidden = true; form.hidden = false; choose();
    });
  }
  window.AHAdminGrading = { view: view, mount: mount };
})();
