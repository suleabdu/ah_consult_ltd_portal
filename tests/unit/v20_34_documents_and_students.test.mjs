// V20.34: one Documents page (a save is used everywhere at once, a delete can be undone), and one Students area.
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n'), wait = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const html = read('frontend/admin-dashboard.html'), dash = read('frontend/js/pages/admin-dashboard.js'), pdf = read('supabase/functions/student-document/index.ts'), brand = read('supabase/functions/document-branding/index.ts');

for (const gone of ['letterhead', 'document-designer', 'archives']) { assert.ok(!existsSync(`frontend/js/admin/${gone}.js`), gone); assert.ok(!html.includes(`admin/${gone}.js`), gone); }
assert.equal((html.match(/type="text\/x-later" data-later="documents"/g) || []).length, 2, 'the page is fetched only when it is opened');
for (const a of ['delete', 'restore', 'discard', 'publish']) assert.ok(brand.includes(`action==='${a}'`), a);
assert.ok(pdf.indexOf('doc.metadata.sha256!==actual') > 0 && /body\?\.original===true/.test(pdf), 'the PDF first issued is kept, and staff may ask for it');
assert.match(dash, /letterhead:\(\)=>\{docTab='design';return'docTemplates'\}/); assert.match(dash, /certificate:\(\)=>\{docTab='certificate';return'docTemplates'\}/); assert.match(dash, /'area-admissions':\(\)=>'area-students'/, 'old addresses still open');

const profile = { id: 'lh1', label: 'Official <b>', is_default: true, letterhead_name: 'Student Hub', organisation_name: 'AH Consult Ltd', organisation_tagline: 'Training', postal_address: '1 Road', phone: '+234 803 000 0000, +234 806 000 0000', email: 'a@example.test', website: '', header_alignment: 'left', stationery_style: 'classic_frame', accent_color: 'navy', show_watermark: true, has_logo: true, updated_at: '2026-12-01T00:00:00Z' };
async function open({ fail = '', signedIn = true, switched = false, tab = '' } = {}) {
  const w = new JSDOM('<main id="root"></main>', { runScripts: 'outside-only', url: 'https://hub.example.test/' }).window, log = [], rpcs = []; let yes = true, asked = 0;
  w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {}; w.confirm = () => { asked++; return yes; };
  w.fetch = async (u, o = {}) => {
    assert.equal(o.headers.Authorization, 'Bearer t'); assert.ok(o.method, 'the page is read from the database, not through the function (V20.43)');
    const b = typeof o.body === 'string' ? JSON.parse(o.body) : { action: o.body.get('kind'), profile_id: o.body.get('profile_id'), publish: o.body.get('publish') }; log.push(b);
    return b.action === fail ? { ok: false, json: async () => ({ error: 'Not possible now.' }) } : { ok: true, json: async () => ({ ok: true, profile_id: 'new1', switched }), blob: async () => ({}) };
  };
  const words = { body_text: 'Dear {{student_name}}', letterhead: 'L', signatory_name: 'R', signatory_title: 'Registrar', footer_text: '' };
  const sb = { auth: { getSession: async () => ({ data: { session: signedIn ? { access_token: 't' } : null } }) }, storage: { from: () => ({ createSignedUrl: async (p) => ({ data: { signedUrl: 'https://x.test/' + p } }) }) }, rpc: async (n, a) => { rpcs.push([n, a]); if (n === 'document_design_settings') return signedIn ? { error: null, data: { identity: { ...profile, logo_path: 'logos/a.png' }, profiles: [profile, { ...profile, id: 'lh0', label: 'Older', is_default: false }] } } : { error: { message: 'Please sign in again.' } }; return { error: null, data: n === 'admin_read_document_template' ? words : n === 'document_wording_versions' ? [{ version: 2, current: true, ...words }, { version: 1, current: false, date: '2026-11-01T00:00:00Z', ...words, body_text: 'Old <i>' }] : true }; } };
  w.eval(read('frontend/js/document-designs.js')); w.eval(read('frontend/js/admin/documents-page.js'));
  const root = w.document.querySelector('#root'), esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  w.AHAdminDocumentsPage.mount({ root, open: tab, esc, C: { SUPABASE_ANON_KEY: 'k' }, fnUrl: (n) => 'https://x.test/' + n, toast() {}, modal() {}, askNote() {}, api: async () => ({}), sb }); await wait();
  const q = (s) => root.querySelector(s);
  return { w, q, log, rpcs, root, asked: () => asked, say: (v) => { yes = v; }, click: async (s) => { q(s).click(); await wait(); }, said: () => q('#docSaid').textContent, set: (n, v) => { const e = q('[name=' + n + ']'); e.value = v; e.dispatchEvent(new w.Event('input', { bubbles: true })); }, save: async (f = '#lhForm') => { q(f).dispatchEvent(new w.Event('submit', { cancelable: true })); await wait(); } };
}
const acts = (t) => t.log.splice(0).map((x) => x.action + ':' + x.profile_id);

// ---- design and letterhead ----
let t = await open(); assert.equal(t.q('#lhPreview .hub-word').innerHTML, '<span>Student</span> <em>Hub</em>'); assert.ok(t.q('#lhPreview .dd-classic_frame'), 'opens on the design in use'); assert.equal(t.root.querySelectorAll('#ddSaved li').length, 2); assert.equal(t.q('#lhPreview .dd-head img').getAttribute('src'), 'https://x.test/logos/a.png', 'the saved logo'); assert.equal(t.q('#ddSaved b b'), null, 'names stay text');
t.set('letterhead_name', 'My <img src=x> Hub'); assert.equal(t.q('#lhPreview img[src=x]'), null, 'typed text stays text');
for (const [field, value, message] of [['letterhead_name', 'H', /letterhead name/], ['postal_address', ' ', /address/], ['phone2', 'call me', /telephone number/], ['website', 'http://x.test', /https/]]) { const old = t.q('[name=' + field + ']').value; t.set(field, value); await t.save(); assert.match(t.q('#lhErr').textContent, message); t.set(field, old); }
assert.equal(t.log.length, 0);
t.set('letterhead_name', 'Student  Hub '); t.set('postal_address', '2 New Road'); t.q('[data-design=modern_band]').click(); t.q('#lhNoLogo').click(); await t.save();
assert.deepEqual([t.log[0].letterhead_name, t.log[0].postal_address, t.log[0].phone, t.log[0].stationery_style, t.log[0].organisation_name], ['Student Hub', '2 New Road', '+234 803 000 0000, +234 806 000 0000', 'modern_band', 'AH Consult Ltd']);
assert.deepEqual([t.log[0].publish, t.log[0].no_logo], [true, true]); assert.deepEqual(acts(t), ['save:lh1'], 'one request'); assert.equal(t.asked(), 0, 'one step, no question'); assert.match(t.said(), /Every document, old and new/);
await t.click('#docSaid button'); assert.deepEqual(acts(t), ['publish:lh1'], 'Undo uses the design before it');
await t.click('[data-gone="1"]'); assert.deepEqual(acts(t), ['delete:lh0']); assert.equal(t.asked(), 0); await t.click('#docSaid button'); assert.deepEqual(acts(t), ['restore:lh0']);
t = await open({ switched: true }); await t.click('[data-gone="0"]'); assert.deepEqual(acts(t), ['delete:lh1'], 'the design in use can be deleted too'); assert.match(t.said(), /AH default design, with your address/);
const pick = async (x) => { Object.defineProperty(x.q('#lhLogo'), 'files', { value: [new x.w.File(['x'.repeat(200)], 'a.png', { type: 'image/png' })] }); Object.defineProperty(x.q('#lhLogo'), 'value', { value: '', writable: true }); x.q('#lhLogo').dispatchEvent(new x.w.Event('change')); await wait(); };
t = await open(); await pick(t); await t.save(); assert.equal(t.log[0].publish, false, 'with a new picture it is used only when the picture is there'); assert.deepEqual(acts(t), ['save:lh1', 'logo:new1']);
// V20.44: a watermark picture of its own goes up beside the logo, and only the last request puts the design in use.
t = await open(); const own = async (x) => { x.q('[name=watermark_from][value=own]').checked = true; x.q('#lhForm').dispatchEvent(new x.w.Event('input')); const f = x.q('#lhMarkFile'); Object.defineProperty(f, 'files', { value: [new x.w.File(['x'.repeat(200)], 'w.png', { type: 'image/png' })] }); Object.defineProperty(f, 'value', { value: '', writable: true }); f.dispatchEvent(new x.w.Event('change')); await wait(); };
await own(t); assert.equal(t.q('#lhPreview .dd-wm').getAttribute('src'), 'blob:x'); assert.equal(t.q('#lhPreview .dd-head img').getAttribute('src'), 'https://x.test/logos/a.png'); await pick(t); await t.save(); assert.deepEqual(t.log.map((x) => x.publish), [false, null, 'true']); assert.equal(t.log[0].no_watermark, false); assert.deepEqual(acts(t), ['save:lh1', 'logo:new1', 'watermark:new1']);
t = await open(); await t.save(); assert.equal(t.log[0].no_watermark, true, 'the logo is the watermark unless another picture is chosen'); acts(t);
t = await open({ fail: 'logo' }); await pick(t); await t.save(); assert.deepEqual(acts(t), ['save:lh1', 'logo:new1', 'discard:new1'], 'a copy that could not be used is removed'); assert.match(t.q('#lhErr').textContent, /Not possible now/); assert.equal(t.q('#lhSave').disabled, false);
t = await open(); assert.equal(t.q('#ddDefault').disabled, false); await t.click('#ddDefault'); assert.ok(t.q('#lhPreview .dd-ah_consult_diagonal')); assert.equal(t.log.length, 0, 'nothing is saved until Save'); assert.equal(t.q('#ddDefault').disabled, true); await t.save();
assert.deepEqual([t.log[0].stationery_style, t.log[0].accent_color, t.log[0].show_watermark, t.log[0].header_alignment, t.log[0].postal_address], ['ah_consult_diagonal', 'brand_orange', true, 'left', '1 Road'], 'the AH default keeps the address and the letterhead position'); assert.deepEqual(acts(t), ['save:lh1']);
t = await open(); assert.equal(t.q('[name=contact_size]').value, '7', 'small is the standard'); t.set('contact_size', '9'); assert.match(t.q('#lhPreview .dd-page').getAttribute('style'), /--ct:9/, 'the preview follows'); await t.save(); assert.equal(t.log[0].contact_size, 9);
t = await open({ signedIn: false }); assert.match(t.q('#lhState').textContent, /sign in again/); assert.equal(t.q('#lhForm').hidden, true);

// ---- wording ----
t = await open({ tab: 'admission_letter' }); assert.equal(t.q('[data-doc-tab=admission_letter]').getAttribute('aria-selected'), 'true'); assert.equal(t.q('#dwOld i'), null, 'earlier wording stays text'); t.rpcs.length = 0;
t.set('body_text', 'Hello'); t.say(false); await t.click('[data-doc-tab=certificate]'); assert.equal(t.q('[name=body_text]').value, 'Hello', 'unsaved words are kept'); assert.equal(t.asked(), 1);
await t.save('#dwForm'); assert.deepEqual([t.rpcs[0][0], t.rpcs[0][1].p_key, t.rpcs[0][1].p_body, t.rpcs[0][1].p_letterhead], ['admin_update_document_template', 'admission_letter', 'Hello', 'L']); assert.match(t.said(), /Every admission letter, old and new/);
t.rpcs.length = 0; await t.click('#docSaid button'); assert.equal(t.rpcs[0][1].p_body, 'Dear {{student_name}}', 'Undo brings the words back');
t.rpcs.length = 0; await t.click('#dwOld [data-gone]'); await t.click('#docSaid button'); assert.deepEqual(t.rpcs.filter((x) => x[0] === 'document_wording_remove').map((x) => [x[1].p_version, !!x[1].p_undo]), [[1, false], [1, true]]);
// ---- a new installation runs every migration in one session, so a temporary helper has one shape ----
const shapes = {}; for (const f of readdirSync('supabase/migrations')) for (const m of readFileSync('supabase/migrations/' + f, 'utf8').matchAll(/function (pg_temp\.\w+)\(([^)]*)\)/g)) if (/ (text|int|uuid|jsonb)\b/.test(m[2])) (shapes[m[1]] ||= new Set()).add(m[2].replace(/ default [^,]+/g, ''));
for (const [name, all] of Object.entries(shapes)) assert.equal(all.size, 1, name + ' is made with different arguments: ' + [...all].join(' | '));
console.log('PASS V20.34 documents page and Students area');
process.exit(0);
