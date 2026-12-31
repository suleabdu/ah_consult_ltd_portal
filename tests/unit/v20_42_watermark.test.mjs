// V20.42: the size and faintness of the logo behind the text, on the settings preview, on slips and on the PDFs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const w = new JSDOM('<main></main>', { runScripts: 'outside-only' }).window; w.eval(read('frontend/js/document-designs.js')); w.eval(read('frontend/js/exam-slip.js'));
const slip = (x) => w.AHExamSlip.look({ stationery_style: 'modern_band', ...x });
const page = (x) => { const f = Object.fromEntries(Object.entries({ letterhead_name: 'AH Student Hub', stationery_style: 'modern_band', accent_color: 'navy', header_alignment: 'left', show_watermark: 'true', ...x }).map(([k, v]) => [k, { value: v }])), el = w.document.createElement('div'); el.innerHTML = w.AHDocumentDesigns.page('modern_band', f, '', false); return el.querySelector('.dd-wm'); };
assert.match(slip({}), /--wm-size:30%;--wm-ink:0\.05/, 'the standard look'); assert.match(slip({ watermark_size: 75, watermark_opacity: 12 }), /--wm-size:75%;--wm-ink:0\.12/);
assert.match(slip({ watermark_size: 900, watermark_opacity: '90"onload' }), /--wm-size:100%;--wm-ink:0\.05/, 'only numbers within the limits'); assert.doesNotMatch(slip({ show_watermark: false, watermark_size: 75 }), /--wm-size/);
assert.match(page({}).getAttribute('style'), /--wm-size:30%;--wm-ink:0\.05/); assert.match(page({ watermark_size: '75', watermark_opacity: '12' }).getAttribute('style'), /--wm-size:75%;--wm-ink:0\.12/); assert.equal(page({ show_watermark: 'false' }), null);
assert.match(read('frontend/css/exam-slip.css'), /width:var\(--wm-size,30%\);aspect-ratio:1/); assert.match(read('frontend/css/documents-page.css'), /opacity:var\(--wm-ink,\.05\)!important/);
const pdf = read('supabase/functions/student-document/index.ts'), save = read('supabase/functions/document-branding/index.ts');
assert.match(pdf, /identity\.watermark_size\) \|\| 30/); assert.match(pdf, /opacity: strength/); assert.match(pdf, /side \/ 2, side, strength\)/);
assert.match(save, /watermark_size<10\|\|raw\.watermark_size>100/); assert.match(save, /watermark_opacity<1\|\|raw\.watermark_opacity>25/);
console.log('PASS watermark size and faintness');
