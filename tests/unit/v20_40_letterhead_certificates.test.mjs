// V20.40: the letterhead choices on the settings preview and on slips, and who may open a certificate.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const dom = new JSDOM('<main></main>', { runScripts: 'outside-only' }), w = dom.window; w.eval(read('frontend/js/document-designs.js')); w.eval(read('frontend/js/exam-slip.js'));
const base = { letterhead_name: 'AH Student Hub', registration_no: 'RC 1', organisation_tagline: 'Slogan', postal_address: '1 Road', phone: '0801', email: 'a@b.test', website: 'https://site.test/', header_alignment: 'left', stationery_style: 'native', accent_color: 'navy', show_watermark: true, contact_size: 7 };
const show = (more) => { const x = { ...base, ...more }, f = Object.fromEntries(Object.entries(x).map(([k, v]) => [k, { value: v }])), el = w.document.createElement('div'); el.innerHTML = w.AHDocumentDesigns.page(x.stationery_style, f, '', false); const slip = w.document.createElement('div'); slip.innerHTML = '<div class="x' + w.AHExamSlip.look(x) + '>' + w.AHExamSlip.head(x) + '</div>';
  return { page: el.querySelector('.dd-page'), head: el.querySelector('.dd-head').textContent, ct: [...el.querySelectorAll('.dd-ct')].map((e) => e.textContent), slip: slip.querySelector('.x'), sct: (slip.querySelector('.ex-slip-contact')?.innerHTML || '').split('<br>') }; };
let s = show({}); assert.deepEqual(s.ct, ['1 Road', '0801 · a@b.test · site.test']); assert.deepEqual(s.sct, s.ct, 'the slip says what the preview shows'); assert.doesNotMatch(s.page.className, /ct-/);
s = show({ contact_layout: 'separate', contact_align: 'right', contact_hidden: ['phone', 'registration_no'] }); assert.deepEqual(s.ct, ['1 Road', 'a@b.test', 'site.test']); assert.deepEqual(s.sct, s.ct); assert.ok(s.page.classList.contains('ct-right') && s.slip.classList.contains('ct-right')); assert.doesNotMatch(s.head + s.slip.textContent, /RC 1|0801/);
s = show({ contact_align: 'right' }); assert.match(s.head, /Slogan\s*RC 1/, 'on another side the company number goes with the contact details'); assert.match(s.slip.textContent, /Slogan\s*RC 1/); s = show({ header_alignment: 'center', contact_align: 'center' }); assert.match(s.head, /RC 1\s*Slogan/); assert.ok(s.slip.classList.contains('is-centered'));
s = show({ contact_hidden: ['registration_no', 'organisation_tagline', 'postal_address', 'phone', 'email', 'website'] }); assert.equal(s.ct.length, 0); assert.equal(s.slip.querySelector('.ex-slip-contact'), null, 'nothing is left empty');
assert.match(read('frontend/css/exam-slip.css'), /\.is-centered \.ex-slip-head\{flex-direction:column/, 'a centred slip has its logo on top');
const doc = read('supabase/functions/student-document/index.ts'); assert.match(doc, /isCertificate&&staffAccess\?\.role!=='academic'/); assert.match(doc, /realPreview&&String\(body\?\.document_key/, 'no preview of a real certificate'); assert.match(doc, /certificate_downloaded_by_coordinator/);
const lists = read('frontend/js/admin/applications.js'); assert.match(lists, /me\.role==='academic'\?'<option value="certificate">Approve certificates/); assert.match(lists, /certificate:'approve and give the certificate to'/);
console.log('PASS letterhead choices and certificates');
