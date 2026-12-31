/* My signature (V20.31). A member of staff draws or uploads one signature; approving something signs its document with it.
   AHSignature.start({ sb, modal, toast, esc, role }) adds the account-menu entry and the reminder on Home.
   AHSignature.open(message) shows the window. It also opens by itself when the database answers that a signature is missing. */
(function () {
  'use strict';
  var SIGNERS = ['administrator', 'academic', 'exam_officer', 'registrar', 'finance'], MISSING = 'Add your signature before you approve this', ctx = null, mine = null, showing = false;
  // An approval without a signature is refused by the database, whichever button was pressed. The answer opens this window.
  var send = window.fetch;
  window.fetch = async function () {
    var r = await send.apply(window, arguments);
    if (ctx && r.status >= 400 && r.status < 500 && !showing) r.clone().text().then(function (t) { if (t.indexOf(MISSING) >= 0) open(true); }).catch(function () { /* the page shows its own message */ });
    return r;
  };
  async function load() { var r = await ctx.sb.rpc('my_signature'); if (r.error) throw new Error(r.error.message); mine = r.data; return mine; }

  // The ink alone, on a clear background, cut to its edges: a photographed signature on white paper works too.
  function ink(source, w, h) {
    var c = document.createElement('canvas'); c.width = w; c.height = h; var g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(source, 0, 0, w, h);
    var p = g.getImageData(0, 0, w, h), d = p.data, light = [], i, x, y;
    for (i = 0; i < d.length; i += 4 * 37) if (d[i + 3] > 200) light.push(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11);
    light.sort(function (a, b) { return a - b; });
    var paper = light.length ? light[Math.floor(light.length * 0.7)] : 255, l = w, t = h, r = -1, b = -1;
    for (i = 0; i < d.length; i += 4) {
      var v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11, a = light.length > 0.5 * d.length / (4 * 37) ? Math.max(0, Math.min(1, (paper * 0.86 - v) / (paper * 0.34))) * d[i + 3] : d[i + 3];
      d[i] = 21; d[i + 1] = 31; d[i + 2] = 40; d[i + 3] = a;
      if (a > 60) { x = (i / 4) % w; y = Math.floor(i / 4 / w); if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; }
    }
    if (r - l < 12 || b - t < 4) return null;
    g.putImageData(p, 0, 0);
    var pad = 6, sw = r - l + 1 + pad * 2, sh = b - t + 1 + pad * 2, k = Math.min(1, 420 / sw, 150 / sh), o = document.createElement('canvas');
    for (;;) {
      o.width = Math.max(1, Math.round(sw * k)); o.height = Math.max(1, Math.round(sh * k));
      o.getContext('2d').drawImage(c, l - pad, t - pad, sw, sh, 0, 0, o.width, o.height);
      var url = o.toDataURL('image/png'); if (url.length <= 190000 || k < 0.1) return url; k *= 0.75;
    }
  }

  async function open(needed) {
    if (!ctx || showing) return; showing = true;
    var esc = ctx.esc, m = ctx.modal('<h3>My signature</h3>' + (needed ? '<p class="sg-need" role="status"><b>One step before you approve.</b> Add your signature here, then press approve again.</p>' : '') +
      '<p class="sub" id="sgWho">It is printed on the documents you approve. Only you can add or change it.</p><div id="sgNow"></div>' +
      '<div class="sg-tabs" role="group" aria-label="How to add it"><button type="button" class="btn s" data-sg="draw" aria-pressed="true">Draw</button><button type="button" class="btn s g" data-sg="upload" aria-pressed="false">Upload a picture</button></div>' +
      '<div id="sgDraw"><canvas id="sgPad" class="sg-pad" role="img" aria-label="Draw your signature here with a finger, pen or mouse"></canvas><div class="row"><button type="button" class="btn s g" id="sgWipe">Clear and start again</button><small>Sign with your finger, a pen or the mouse.</small></div></div>' +
      '<div id="sgUpload" hidden><label class="btn s g sg-file">Choose a picture<input type="file" id="sgFile" accept="image/png,image/jpeg"></label><small>Sign on plain white paper and take a clear photo. The paper is removed and only the ink is kept.</small><div class="sg-shot" id="sgShot"></div></div>' +
      '<p class="lh-err" id="sgErr" role="alert"></p><div class="row"><button type="button" class="btn" id="sgSave">Save my signature</button><button type="button" class="btn g" id="sgClose">Close</button><button type="button" class="btn g" id="sgRemove" hidden>Remove my signature</button></div>');
    var q = function (id) { return m.querySelector('#' + id); }, pad = q('sgPad'), g = pad.getContext('2d'), mode = 'draw', drawn = false, last = null, picture = '';
    new MutationObserver(function (_, o) { if (!m.isConnected) { showing = false; o.disconnect(); } }).observe(document.body, { childList: true });
    function size() { var k = Math.min(3, window.devicePixelRatio || 1), r = pad.getBoundingClientRect(); pad.width = Math.round(r.width * k); pad.height = Math.round(r.height * k); g.scale(k, k); g.lineWidth = 2.6; g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#151f28'; drawn = false; }
    function show() {
      var s = mine && mine.signature; if (mine) q('sgWho').textContent = 'It is printed above “' + mine.name + ', ' + mine.title + '” on the documents you approve' + (mine.lead ? ', and on admission and deferment letters approved by other staff' : '') + '. Documents already approved without a signature receive it when you save. Only you can add or change it.';
      q('sgNow').innerHTML = s ? '<div class="sg-now"><span>In use since ' + esc(new Date(s.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })) + '</span><img src="' + esc(s.image) + '" alt="Your signature"></div>' : '';
      q('sgRemove').hidden = !s; q('sgSave').textContent = s ? 'Replace my signature' : 'Save my signature';
    }
    var at = function (e) { var r = pad.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    pad.onpointerdown = function (e) { e.preventDefault(); pad.setPointerCapture(e.pointerId); last = at(e); g.beginPath(); g.arc(last[0], last[1], 1.2, 0, 7); g.fillStyle = '#151f28'; g.fill(); };
    pad.onpointermove = function (e) { if (!last) return; (e.getCoalescedEvents && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e]).forEach(function (x) { var p = at(x); g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(p[0], p[1]); g.stroke(); last = p; }); drawn = true; };
    pad.onpointerup = pad.onpointercancel = function () { last = null; };
    q('sgWipe').onclick = size; size();
    m.querySelectorAll('[data-sg]').forEach(function (b) { b.onclick = function () { mode = b.dataset.sg; m.querySelectorAll('[data-sg]').forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); x.classList.toggle('g', x !== b); }); q('sgDraw').hidden = mode !== 'draw'; q('sgUpload').hidden = mode !== 'upload'; q('sgErr').textContent = ''; }; });
    q('sgFile').onchange = async function (e) {
      var f = e.target.files[0]; e.target.value = ''; if (!f) return; q('sgErr').textContent = ''; picture = '';
      try {
        if (['image/png', 'image/jpeg'].indexOf(f.type) < 0 || f.size > 10485760) throw new Error('Choose a PNG or JPEG picture of up to 10 MB.');
        var b = await createImageBitmap(f).catch(function () { return null; }); if (!b) throw new Error('This picture could not be read. Choose another one.');
        var k = Math.min(1, 1400 / Math.max(b.width, b.height)); picture = ink(b, Math.round(b.width * k), Math.round(b.height * k));
        if (!picture) throw new Error('No signature was found in this picture. Use dark ink on plain white paper.');
        q('sgShot').innerHTML = '<img src="' + picture + '" alt="The signature found in your picture">';
      } catch (x) { q('sgShot').innerHTML = ''; q('sgErr').textContent = x.message; }
    };
    q('sgClose').onclick = function () { m.remove(); };
    q('sgSave').onclick = async function (e) {
      var b = e.currentTarget, image = mode === 'draw' ? drawn && ink(pad, pad.width, pad.height) : picture;
      if (!image) { q('sgErr').textContent = mode === 'draw' ? 'Draw your signature in the box first.' : 'Choose a picture of your signature first.'; return; }
      q('sgErr').textContent = ''; b.disabled = true;
      var r = await ctx.sb.rpc('my_signature_save', { p_image: image, p_method: mode === 'draw' ? 'drawn' : 'uploaded' });
      b.disabled = false; if (r.error) { q('sgErr').textContent = r.error.message; return; }
      mine = r.data; m.remove(); remind(); ctx.toast(needed ? 'Signature saved. Now press approve again.' : 'Signature saved.' + (r.data.added ? ' It was added to ' + r.data.added + ' approved record' + (r.data.added === 1 ? '' : 's') + ' that had none.' : '') + ' It is used on documents you approve from now on.');
    };
    q('sgRemove').onclick = async function () {
      if (!confirm('Remove your signature?\n\nDocuments you already signed keep it. You will need a new one before you can approve again.')) return;
      var r = await ctx.sb.rpc('my_signature_remove'); if (r.error) { q('sgErr').textContent = r.error.message; return; }
      mine = r.data; size(); show(); remind();
    };
    show(); if (!mine) load().then(function () { if (m.isConnected) show(); }).catch(function (x) { q('sgErr').textContent = x.message; });
  }

  // Home says it once, before an approval is refused.
  function remind() {
    var main = document.querySelector('main'), old = document.getElementById('sgRemind'), h = main && main.querySelector('h1');
    var want = mine && mine.required && !mine.signature && h && h.textContent.trim() === 'Home';
    if (!want) { if (old) old.remove(); return; }
    if (old) return;
    var d = document.createElement('div'); d.id = 'sgRemind'; d.className = 'warnbox sg-remind'; d.innerHTML = '<span><b>Add your signature.</b> It is needed before you can approve or issue documents.</span><button type="button" class="btn s">Add my signature</button>';
    d.querySelector('button').onclick = function () { open(false); }; h.insertAdjacentElement('afterend', d);
  }
  function entry() {
    var top = document.querySelector('header.top'); if (!top || top.querySelector('[data-my-signature]')) return;
    var so = top.querySelector('#so'); if (!so) return;
    var b = document.createElement('button'); b.type = 'button'; b.className = 'ah-ap-btn'; b.setAttribute('data-my-signature', ''); b.textContent = 'My signature'; b.onclick = function () { open(false); }; so.parentNode.insertBefore(b, so);
  }
  function start(o) {
    if (SIGNERS.indexOf(o.role) < 0) return;
    ctx = o; entry(); load().then(remind).catch(function () { /* the window tries again */ });
    var due = false; new MutationObserver(function () { if (due) return; due = true; requestAnimationFrame(function () { due = false; entry(); remind(); }); }).observe(document.body, { childList: true, subtree: true });
  }
  window.AHSignature = { start: start, open: open, ink: ink };
})();
