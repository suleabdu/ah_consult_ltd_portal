// V20.43: the company number in its own place, on the settings preview, on slips and on the PDFs; and one request to save.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const w = new JSDOM('<main></main>', { runScripts: 'outside-only' }).window; w.eval(read('frontend/js/document-designs.js')); w.eval(read('frontend/js/exam-slip.js'));
const make = (html) => { const e = w.document.createElement('div'); e.innerHTML = html; return e; };
const show = (more) => { const x = { letterhead_name: 'AH Student Hub', registration_no: 'RC 1', organisation_tagline: 'Slogan', postal_address: '1 Road', phone: '0801', header_alignment: 'left', stationery_style: 'native', accent_color: 'navy', show_watermark: true, ...more };
  return [make(w.AHDocumentDesigns.page('native', Object.fromEntries(Object.entries(x).map(([k, v]) => [k, { value: v }])), '', false)).querySelector('.dd-head'), make(w.AHExamSlip.head(x)).querySelector('.ex-slip-head')]; };
const reg = (h) => [...h.querySelectorAll('.dd-reg,.ex-slip-reg')];
for (const place of ['left', 'center', 'right']) for (const h of show({ registration_align: 'top_' + place, contact_align: 'right' })) { assert.equal(reg(h).length, 1, 'printed once'); assert.equal(h.firstElementChild, reg(h)[0], 'above the logo and name'); assert.ok(reg(h)[0].classList.contains('is-' + place) && h.classList.contains('has-top')); }
for (const x of [{}, { registration_align: 'auto' }, { registration_align: 'top_right"><i>' }]) for (const h of show(x)) { assert.equal(reg(h).length, 1); assert.ok(!h.classList.contains('has-top') && !h.querySelector('.is-top'), 'under the name, as before'); }
for (const h of show({ registration_align: 'top_right', contact_hidden: ['registration_no'] })) { assert.equal(reg(h).length, 0); assert.ok(!h.classList.contains('has-top'), 'no empty line'); }
const pdf = read('supabase/functions/student-document/index.ts'), save = read('supabase/functions/document-branding/index.ts');
assert.match(pdf, /registration = place \? '' : companyNumber/); assert.match(save, /'top_left','top_center','top_right'/); assert.match(save, /input\.publish===true/); assert.match(save, /form\.get\('publish'\)==='true'/);
console.log('PASS company number position');
