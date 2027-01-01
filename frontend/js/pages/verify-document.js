/* Verify a document: by the reference printed on it or in its QR code (?ref= or ?id=, verify_document_code, migration 116),
   or by comparing a PDF file with the archived copy (document-verify). */
const $=id=>document.getElementById(id);$('verify').onclick=async()=>{const file=$('pdfFile').files[0],id=$('documentId').value.trim();if(!file||!id)return $('status').textContent='Enter a Document ID and choose the PDF.';if(file.size>10*1024*1024)return $('status').textContent='File exceeds 10 MB.';$('status').textContent='Checking…';try{const bytes=await file.arrayBuffer(),hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');const cfg=window.APPLY_CONFIG||{},r=await fetch(cfg.SUPABASE_URL.replace(/\/$/,'')+'/functions/v1/document-verify',{method:'POST',headers:{'Content-Type':'application/json',apikey:cfg.SUPABASE_ANON_KEY},body:JSON.stringify({document_id:id,sha256:hash})}),data=await r.json();if(!r.ok)throw Error(data.error||'Verification unavailable');$('status').textContent=data.explanation;}catch(err){$('status').textContent=err.message||'Verification could not be completed';}};
(function () {
  'use strict';
  var form = $('codeForm'), found = $('found'), esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var day = function (x) { return new Date(x).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); };
  function card(d) {
    if (!d || !d.valid) return '<div class="vd-card is-no"><h2>This document could not be confirmed</h2><p>' + esc((d && d.reason) || 'No issued document has this reference. Check it letter by letter, or contact the academy.') + '</p></div>';
    var rows = [['Document', d.kind], ['Name', d.name], ['Student ID', d.student_id], ['Programme', d.programme], ['Session', d.session], ['Overall', d.overall ? d.overall + (d.average != null ? ', average ' + d.average + '%' : '') : ''], ['Issued', d.issued_at ? day(d.issued_at) : ''], ['Reference', d.reference]];
    return '<div class="vd-card is-yes"><h2>Genuine document</h2><p>Issued by ' + esc(d.institution || 'AH Student Hub') + '. Compare these details with the document in your hand.</p><dl>' + rows.filter(function (r) { return r[1]; }).map(function (r) { return '<div><dt>' + r[0] + '</dt><dd>' + esc(r[1]) + '</dd></div>'; }).join('') + '</dl>' +
      ((d.courses || []).length ? '<table><thead><tr><th scope="col">Course</th><th scope="col">Score</th><th scope="col">Grade</th></tr></thead><tbody>' + d.courses.map(function (c) { return '<tr><td>' + esc(c.course) + '</td><td>' + esc(c.score) + '</td><td>' + esc([c.grade, c.remark].filter(Boolean).join(' · ')) + '</td></tr>'; }).join('') + '</tbody></table>' : '') + '<small>First names are shortened to protect the student.</small></div>';
  }
  async function check(code) {
    var b = $('check'), cfg = window.APPLY_CONFIG || {}; b.disabled = true; found.innerHTML = '<p>Checking…</p>';
    try {
      var r = await fetch(cfg.SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/rpc/verify_document_code', { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: cfg.SUPABASE_ANON_KEY }, body: JSON.stringify({ p_code: code }) });
      if (!r.ok) throw new Error(); found.innerHTML = card(await r.json());
    } catch (e) { found.innerHTML = '<div class="vd-card"><h2>The check could not be done</h2><p>Check your connection and try again.</p></div>'; } finally { b.disabled = false; }
  }
  form.onsubmit = function (e) { e.preventDefault(); var c = $('documentId').value.trim(); if (c) check(c); else $('documentId').focus(); };
  var q = new URLSearchParams(location.search), given = (q.get('ref') || q.get('id') || '').trim().slice(0, 60);
  if (given) { $('documentId').value = given; check(given); }
})();
