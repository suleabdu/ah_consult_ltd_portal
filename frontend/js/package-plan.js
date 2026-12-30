/* The Full Package plan (V20.33).
   Levels of one course (Revit Beginner, Intermediate, Professional) are taken one per intake; different courses are
   taken together. The database works the plan out and checks every change (migration 122).
   AHPackage.staff(host, o)    the plan beside the marks: Taking now, Next intake or a chosen intake for each course
   AHPackage.open(o)           the same plan in its own window
   AHPackage.student(host, o)  the student's card: progress, package reference, and adding the next course */
(function () {
  'use strict';
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var day = function (x) { return new Date(x).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); };
  var full = function (c) { return c.name + (c.category ? ' (' + c.category + ')' : ''); };
  // [colour, short label, what it means]
  function state(c, mine) {
    return {
      passed: ['ok', 'Passed', c.intake ? 'Taken in ' + c.intake : ''],
      failed: ['bad', 'Not passed', c.repeating ? 'A repeat is waiting for payment or approval' : mine ? 'You can take this course again. You pay the fee of this course only.' : 'The student can repeat it by paying the fee of this course'],
      now: ['info', 'Taking now', c.intake || ''],
      ready: ['wait', c.intake ? 'Planned' : 'Next', c.intake ? 'For ' + c.intake : mine ? 'Ready to add when an intake is open' : 'For the next intake'],
      locked: ['none', 'Later', 'Opens after ' + (c.waits_for || 'the level before it') + ' is passed'],
      deferred: ['wait', 'Deferred', 'Postponed at the student\'s request']
    }[c.state] || ['none', '', ''];
  }
  function head(d) {
    var pct = d.total ? Math.round(d.passed * 100 / d.total) : 0;
    return '<div class="pk-head"><b>' + esc(d.package) + '</b><span>' + d.passed + ' of ' + d.total + ' passed</span></div><div class="pk-bar" role="img" aria-label="' + d.passed + ' of ' + d.total + ' courses passed"><i style="width:' + pct + '%"></i></div>';
  }
  var how = function (d) { return d.steps ? 'Levels of the same course are taken one at a time, lowest first. A level opens when the one before it is passed.' : 'These are different courses, so they are all taken in one intake.'; };

  /* ---- Staff ---- */
  function staff(host, o) {
    if (!host) return Promise.resolve();
    host.innerHTML = '<p class="sub">Loading the package…</p>';
    return o.sb.rpc('package_plan', { p_application: o.application_id }).then(function (r) {
      if (!host.isConnected) return;
      if (r.error || !r.data) { host.innerHTML = r.error ? '<div class="notice e">' + esc(r.error.message) + '</div>' : ''; return; }
      draw(r.data);
    });
    function draw(d) {
      var can = d.can || {}, may = function (c) { return (can.courses || []).indexOf(c.code) >= 0 && c.state !== 'passed' && c.state !== 'failed'; };
      host.innerHTML = '<section class="pk" aria-label="Package plan">' + head(d) + '<p class="sub">' + how(d) + ' A course set for later leaves the marking list, the uploads and the averages.</p><ul class="pk-list">' + d.courses.map(function (c, i) {
        var s = state(c), later = c.state === 'ready' || c.state === 'locked', at = later ? c.intake_id || 'next' : c.state === 'deferred' ? '' : 'now', known = (d.intakes || []).some(function (x) { return x.id === c.intake_id; });
        return '<li' + (c.code === o.course ? ' class="is-on"' : '') + '><div><b>' + esc(full(c)) + '</b><small>' + esc(s[2]) + '</small></div>' + (may(c) ?
          '<label class="pk-when"><span class="sr-only">When ' + esc(full(c)) + ' is taken</span><select class="in" data-pk="' + i + '">' + (at ? '' : '<option value="" selected>Deferred</option>') + '<option value="now"' + (at === 'now' ? ' selected' : '') + '>Taking now</option><option value="next"' + (at === 'next' ? ' selected' : '') + '>Next intake</option>' +
          (later && c.intake_id && !known ? '<option value="' + esc(c.intake_id) + '" selected>' + esc(c.intake) + '</option>' : '') + (d.intakes || []).map(function (x) { return '<option value="' + esc(x.id) + '"' + (at === x.id ? ' selected' : '') + '>In ' + esc(x.label) + '</option>'; }).join('') + '</select></label>' : '<span class="pill ' + s[0] + '">' + esc(s[1]) + '</span>') + '<div class="pk-ask" data-pk-ask="' + i + '" hidden></div></li>';
      }).join('') + '</ul><p class="cr-err" role="alert"></p></section>';
      var err = host.querySelector('.cr-err');
      host.querySelectorAll('[data-pk]').forEach(function (sel) {
        var c = d.courses[Number(sel.dataset.pk)], ask = host.querySelector('[data-pk-ask="' + sel.dataset.pk + '"]'), was = sel.value;
        sel.onchange = function () {
          var v = sel.value, why = v === 'now' && c.waits_for; err.textContent = ''; ask.hidden = v === was || !v; ask.innerHTML = '';
          if (ask.hidden) return;
          if (why && !can.override) { ask.innerHTML = '<p class="sub">' + esc(c.waits_for) + ' must be passed first. The Academic Coordinator can allow an exception.</p><button type="button" class="btn s g" data-pk-no>Keep as it was</button>'; }
          else ask.innerHTML = '<p class="sub">' + (why ? esc(c.waits_for) + ' is not passed yet. Say why this student may go on.' : v === 'now' ? 'The course joins the marking list, and the student sees it under My courses.' : c.marked ? 'This course already has marks. Clear or move them first.' : 'The course leaves the marking list until it is taken.') + '</p>' + (why ? '<label class="sr-only" for="pkWhy' + sel.dataset.pk + '">Reason</label><input class="in" id="pkWhy' + sel.dataset.pk + '" maxlength="300" placeholder="For example: passed our entry test">' : '') + '<div class="row"><button type="button" class="btn s" data-pk-go>Save plan</button><button type="button" class="btn s g" data-pk-no>Cancel</button></div>';
          ask.querySelector('[data-pk-no]').onclick = function () { sel.value = was; ask.hidden = true; sel.focus(); };
          var go = ask.querySelector('[data-pk-go]'); if (!go) return;
          go.onclick = async function () {
            var box = ask.querySelector('input'), note = box ? box.value.trim() : null;
            if (box && note.length < 5) { err.textContent = 'Write a short reason, at least 5 characters.'; box.focus(); return; }
            err.textContent = ''; go.disabled = true; var pick = v !== 'now' && v !== 'next';
            var r = await o.sb.rpc('package_plan_set', { p_application: o.application_id, p_course: c.code, p_when: pick ? 'intake' : v, p_intake: pick ? v : null, p_reason: note });
            if (r.error) { go.disabled = false; err.textContent = r.error.message; return; }
            o.toast('Plan saved for ' + full(c) + '.'); draw(r.data); if (o.changed) o.changed(c.code, v);
          };
        };
      });
    }
  }
  function open(o) {
    var moved = false, m = o.modal('<h3>Package plan</h3><p class="sub">' + esc(o.name) + (o.student_id ? ' · ' + esc(o.student_id) : '') + '</p><div data-pk-host></div><div class="row"><button type="button" class="btn g" data-pk-close>Close</button></div>');
    var box = m.querySelector('.mbox'); if (box) box.classList.add('cr-box');
    m.querySelector('[data-pk-close]').onclick = function () { m.remove(); if (moved && o.done) o.done(); };
    staff(m.querySelector('[data-pk-host]'), Object.assign({}, o, { changed: function () { moved = true; } }));
    return m;
  }

  /* ---- Student ---- */
  function student(host, o) {
    if (!host) return Promise.resolve();
    return o.sb.rpc('my_package', { p_application: o.application_id || null }).then(function (r) {
      if (!host.isConnected) return;
      if (r.error) { host.innerHTML = '<div class="notice e">Your package could not be loaded. Refresh the page to try again.</div>'; return; }
      host.innerHTML = ''; if (r.data && r.data.total) draw(r.data);
    });
    function draw(d) {
      var open = d.intakes || [], left = d.courses.filter(function (c) { return c.state === 'ready' || c.state === 'locked'; }).length;
      host.innerHTML = '<section class="panel pk is-mine" aria-label="Your package">' + head(d) + '<p class="sub">' + how(d) + '</p>' +
        (d.reference && left ? '<div class="pk-ref"><div><small>Your package reference</small><b>' + esc(d.reference) + '</b><small>' + (d.expired ? 'Expired on ' + day(d.expires_at) + '. Please contact the Academic Office.' : 'Use it to add your next course without paying again. Valid until ' + day(d.expires_at) + '.') + '</small></div><button type="button" class="btn s g" data-pk-copy>Copy</button></div>' : '') +
        '<ol class="pk-list">' + d.courses.map(function (c, i) {
          var s = state(c, true), act = c.state === 'ready' && !d.expired && open.length ? '<button type="button" class="btn s" data-pk-add="' + i + '">Add this course</button>' : c.state === 'failed' && !c.repeating ? '<button type="button" class="btn s g" data-pk-again="' + i + '">Repeat this course</button>' : '';
          return '<li><div><b>' + esc(full(c)) + '</b><small>' + esc(c.state === 'ready' && open.length ? 'Ready to add now. There is nothing to pay.' : s[2]) + '</small></div><span class="pill ' + s[0] + '">' + esc(s[1]) + '</span>' + (act ? '<div class="pk-act">' + act + '</div>' : '') + '<div class="pk-ask" data-pk-ask="' + i + '" hidden></div></li>';
        }).join('') + '</ol></section>';
      var copy = host.querySelector('[data-pk-copy]');
      if (copy) copy.onclick = function () { navigator.clipboard.writeText(d.reference).then(function () { copy.textContent = 'Copied'; o.toast('Reference copied.'); }).catch(function () { o.toast('Select the reference and copy it.', 1); }); };
      host.querySelectorAll('[data-pk-add]').forEach(function (b) {
        b.onclick = function () {
          var i = b.dataset.pkAdd, c = d.courses[i], ask = host.querySelector('[data-pk-ask="' + i + '"]');
          if (!ask.hidden) { ask.hidden = true; b.textContent = 'Add this course'; return; } b.textContent = 'Cancel';
          ask.hidden = false;
          ask.innerHTML = '<form class="pk-form" novalidate><label>Package reference<input class="in" name="ref" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="PKG-XXXX-XXXX" maxlength="20"></label><label>Intake<select class="in" name="intake">' + open.map(function (x) { return '<option value="' + esc(x.id) + '"' + (x.id === c.intake_id ? ' selected' : '') + '>' + esc(x.label) + '</option>'; }).join('') + '</select></label><p class="cr-err" role="alert"></p><button class="btn s">Add ' + esc(full(c)) + '</button></form>';
          var f = ask.querySelector('form'), err = ask.querySelector('.cr-err'); f.elements.ref.focus();
          f.onsubmit = async function (e) {
            e.preventDefault(); var go = f.querySelector('button');
            if (!f.elements.ref.value.trim()) { err.textContent = 'Enter your package reference. It is shown at the top of this card.'; f.elements.ref.focus(); return; }
            err.textContent = ''; go.disabled = true;
            var r = await o.sb.rpc('package_add_course', { p_application: d.application_id, p_course: c.code, p_reference: f.elements.ref.value, p_intake: f.elements.intake.value });
            if (r.error) { go.disabled = false; err.textContent = r.error.message; f.elements.ref.focus(); return; }
            o.toast(full(c) + ' added. There is nothing to pay.'); if (o.reload) o.reload(); else draw(r.data);
          };
        };
      });
      host.querySelectorAll('[data-pk-again]').forEach(function (b) { b.onclick = function () { if (o.repeat) o.repeat(d.courses[b.dataset.pkAgain], b); }; });
    }
  }

  /* ---- While choosing: how the chosen package courses will be taken ---- */
  function hint(list) {
    var key = function (c) { return String(c.name || '').toLowerCase().replace(/\b(beginners?|basics?|foundation|intermediate|professional|advanced|expert|level [0-9])\b/g, '').replace(/[^a-z0-9]+/g, ''); }, n = {};
    list.forEach(function (c) { n[key(c)] = (n[key(c)] || 0) + 1; });
    var most = Math.max.apply(null, [0].concat(Object.keys(n).map(function (k) { return n[k]; })));
    return list.length < 2 ? '' : most < 2 ? 'Different courses: all are taken in this intake.' : (Object.keys(n).length > 1 ? 'The levels of the same course are' : 'One course at rising levels:') + ' taken one level per intake, over ' + most + ' intakes.' + (Object.keys(n).length > 1 ? ' The other course starts in this intake.' : '') + ' You pay once.';
  }
  window.AHPackage = { staff: staff, open: open, student: student, hint: hint };
})();
