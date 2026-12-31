// V20.44: the watermark is the logo, or a picture of its own, on the settings preview, on slips and on the PDFs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (f) => readFileSync(new URL('../../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const w = new JSDOM('<main></main>', { runScripts: 'outside-only' }).window; w.eval(read('frontend/js/document-designs.js')); w.eval(read('frontend/js/exam-slip.js'));
const S = w.AHExamSlip, base = { stationery_style: 'modern_band', logo_path: 'logos/a.png' }, asked = [];
const sb = (bad) => ({ storage: { from: () => ({ createSignedUrl: async (p) => { asked.push(p); if (p === bad) throw new Error('x'); return { data: { signedUrl: 'https://x.test/' + p } }; } }) } });
let i = await S.withLogo(sb(), { ...base, watermark_path: 'watermarks/w.png' }); assert.match(S.look(i), /--wm:url\(&quot;https:\/\/x\.test\/watermarks\/w\.png/); assert.match(S.logo(i), /logos\/a\.png/, 'the logo at the top stays');
i = await S.withLogo(sb(), { ...base }); assert.match(S.look(i), /--wm:url\(&quot;https:\/\/x\.test\/logos\/a\.png/, 'the logo, unless there is another picture');
i = await S.withLogo(sb('watermarks/w.png'), { ...base, watermark_path: 'watermarks/w.png' }); assert.match(S.look(i), /logos\/a\.png/, 'a picture that does not open leaves the logo');
i = await S.withLogo(sb(), { stationery_style: 'native', watermark_path: 'watermarks/w.png' }); assert.doesNotMatch(S.look(i), /--wm:/, 'Clean has none');
const f = Object.fromEntries(Object.entries({ accent_color: 'navy', header_alignment: 'left', show_watermark: 'true' }).map(([k, v]) => [k, { value: v }])), el = w.document.createElement('div'); el.innerHTML = w.AHDocumentDesigns.page('modern_band', f, 'blob:logo', false, 'blob:mark');
assert.deepEqual([...el.querySelectorAll('img')].map((x) => x.getAttribute('src')), ['blob:logo', 'blob:mark']);
const pdf = read('supabase/functions/student-document/index.ts'), save = read('supabase/functions/document-branding/index.ts');
assert.match(pdf, /const picture = ownMark \|\| logo/); assert.match(save, /form\.get\('kind'\)==='watermark'/); assert.match(save, /input\.no_watermark!==true/); assert.match(save, /live\?\.watermark_path!==path/, 'a picture still in use is never removed');
console.log('PASS own watermark picture');
