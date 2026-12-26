// V20.2 admin dashboard split, area 19: Document designer. The wording tabs, drafts and revisions are covered by
// document-designer-tabs; this checks loading order, the two steps, saved styles, logos, preview and receipts.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html'), dash = read('frontend/js/pages/admin-dashboard.js'), src = read('frontend/js/admin/document-designer.js');
const J = v => JSON.parse(JSON.stringify(v)), wait = ms => new Promise(r => setTimeout(r, ms));
// Waits until the page has no request left running, however busy the computer is, instead of for a fixed time.
let running = 0; const during = async work => { running++; try { return await work(); } finally { running--; } };
const tick = async () => { for (let quiet = 0; quiet < 3;) { await wait(1); quiet = running ? 0 : quiet + 1; } };
const at = html.indexOf('<script src="/js/admin/document-designer.js?v='); assert.ok(at > -1 && at < html.indexOf('/js/pages/admin-dashboard.js'), 'loads before the dashboard');
assert.ok(dash.includes('V.docTemplates=()=>designerPage?designerPage.view():'), 'has a fallback');
assert.ok(dash.includes("if(view==='docTemplates'&&isAdmin&&designerPage)designerPage.wire(M);"), 'controls are for administrators only');
assert.match(dash, /\['docTemplates','[^']+',\(\)=>isAdmin\]/, 'the page is for administrators only');
for (const gone of ['document-branding', 'admin_publish_document_template_draft', 'nativeIdentityPanel', 'DOC_TEMPLATE_TYPES']) assert.ok(!dash.includes(gone), 'dashboard no longer contains ' + gone);

const base = { organisation_name: 'AH', stationery_style: 'classic_frame', accent_color: 'navy', show_watermark: false, revision: 3 };
const styles = () => [{ ...base, id: 'd', label: 'Official <b>', is_default: true, status: 'published', has_logo: true }, { ...base, id: 'x', label: 'Draft X', status: 'draft', has_logo: true }, { ...base, id: 'y', label: 'Draft Y', status: 'draft' }];
async function setup({ ok = true, session = { access_token: 'tok' }, fail = {}, logoWait = {}, settingsWait = 0 } = {}) {
  const w = new JSDOM('<!doctype html><main id="main"></main>', { runScripts: 'outside-only', url: 'https://portal.example/' }).window, M = w.document.getElementById('main');
  const log = { fetch: [], toasts: [], modals: [], refresh: 0, api: [], errors: [] }, profiles = styles(); w.confirm = () => ok;
  w.AHDocumentDesigns = { mount() {}, refresh() { log.refresh++; } }; let n = 0; w.URL.createObjectURL = b => 'blob:' + (b.tag || 'file') + '-' + (++n); w.URL.revokeObjectURL = () => {};
  w.fetch = (url, o) => during(async () => {
    const body = typeof o.body === 'string' ? JSON.parse(o.body) : o.body; log.fetch.push([o.method, url, o.headers.Authorization, body]);
    const id = new URL(url).searchParams.get('profile_id'); if (id) await wait(logoWait[id] || 0); else if (url.endsWith('settings=1')) await wait(settingsWait);
    const why = fail[body?.action || (body?.preview && 'preview')]; if (why) return { ok: false, status: 400, json: async () => ({ error: why }) };
    return { ok: true, json: async () => (url.endsWith('settings=1') ? { profiles } : { profile_id: 'x' }), blob: async () => ({ tag: id || 'pdf' }) };
  });
  const sb = { auth: { getSession: async () => ({ data: { session } }) }, rpc: async name => ({ data: name === 'admin_read_document_draft' ? { published_version: 2, body_text: 'Dear student' } : [] }) };
  w.eval(src);
  const page = w.AHAdminDesigner.make({ sb, C: { SUPABASE_ANON_KEY: 'anon' }, esc: s => String(s ?? '').replace(/</g, '&lt;'), toast: (m, bad) => log.toasts.push([m, !!bad]), askNote: async () => null, fnUrl: f => 'https://fn.example/' + f,
    modal: h => { const m = w.document.createElement('div'); m.innerHTML = '<div class="mbox">' + h + '</div>'; log.modals.push(m); return m; }, api: async (f, a) => { log.api.push([f, J(a)]); return { issued: 2, failed: 1 }; } });
  const draw = () => { M.innerHTML = page.view(); page.wire(M); }; draw(); if (!settingsWait) await tick();
  return { w, M, log, draw, q: s => M.querySelector(s), posts: () => log.fetch.filter(f => f[0] === 'POST').map(f => f[3]), click: async s => { M.querySelector(s).click(); await tick(); }, pick: v => { const p = M.querySelector('#nativeProfilePicker'); p.value = v; p.onchange(); } };
}

// Two steps, and the open step is remembered when the page is drawn again.
let t = await setup(); assert.equal(t.q('[data-dd-panel="words"]').hidden, true);
t.q('[data-dd-step="words"]').click(); assert.equal(t.q('[data-dd-panel="look"]').hidden, true); t.draw(); assert.equal(t.q('[data-dd-panel="words"]').hidden, false); assert.equal(t.q('[data-dd-step="words"]').getAttribute('aria-pressed'), 'true');

// The published style opens first and cannot be deleted, re-published or given a new logo directly.
t = await setup(); assert.equal(t.q('#nativeProfilePicker').value, 'd'); assert.ok(t.q('#nativeProfilePicker').innerHTML.includes('Official &lt;b'), 'style names are escaped');
assert.equal(t.q('#nativeStationery').value, 'classic_frame'); assert.equal(t.q('#nativeWatermark').value, 'false'); assert.match(t.q('#nativeIdentityRevision').textContent, /DEFAULT \/ PUBLISHED · Revision 3/);
for (const id of ['deleteNativeIdentity', 'publishNativeIdentity', 'uploadNativeLogo']) assert.equal(t.q('#' + id).disabled, true, id);
assert.ok(t.log.fetch.every(f => f[2] === 'Bearer tok'), 'every request carries the signed-in administrator');

// Save, publish and delete act on the chosen style, and only after confirmation.
t.pick('x'); await tick(); t.q('#nativePhone').value = ' 080 '; await t.click('#saveNativeIdentity');
let sent = t.posts()[0]; assert.deepEqual([sent.action, sent.profile_id, sent.phone, sent.show_watermark, sent.label], ['save', 'x', '080', false, 'Draft X']);
await t.click('#publishNativeIdentity'); await t.click('#deleteNativeIdentity'); assert.deepEqual(t.posts().slice(1), [{ action: 'publish', profile_id: 'x' }, { action: 'delete', profile_id: 'x' }]);
t = await setup({ ok: false }); t.pick('x'); await tick(); for (const id of ['publishNativeIdentity', 'deleteNativeIdentity', 'removeNativeLogo']) await t.click('#' + id); assert.deepEqual(t.posts(), [], 'not confirmed, nothing sent');
t = await setup({ fail: { save: 'Name is required' } }); t.pick('x'); await tick(); await t.click('#saveNativeIdentity'); assert.deepEqual(t.log.toasts, [['Name is required', true]]); assert.equal(t.q('#saveNativeIdentity').disabled, false);

// Logo checks happen before anything is sent.
const file = (type, size) => Object.defineProperty(t.q('#nativeLogoUpload'), 'files', { configurable: true, value: [Object.defineProperty(new t.w.File(['x'], 'l', { type }), 'size', { value: size })] });
t = await setup(); t.pick('x'); await tick(); await t.click('#uploadNativeLogo'); file('image/gif', 5); await t.click('#uploadNativeLogo'); file('image/png', 2e6); await t.click('#uploadNativeLogo'); assert.deepEqual(t.posts(), []); assert.equal(t.log.toasts.length, 3);
file('image/png', 500); await t.click('#uploadNativeLogo'); assert.equal(t.posts()[0].get('profile_id'), 'x'); assert.match(t.log.toasts[3][0], /Draft logo saved/);

// A slow logo from the previous style never appears under the next one.
t = await setup({ logoWait: { x: 60 } }); t.pick('x'); while (!t.log.fetch.some(f => f[1].includes('profile_id=x'))) await wait(1); t.pick('y'); await tick();
assert.equal(t.q('#nativeLogoPreview img'), null); assert.match(t.q('#nativeLogoPreview').textContent, /Student Hub symbol/);
t.pick('d'); await tick(); assert.match(t.q('#nativeLogoPreview img').src, /^blob:d-/);

// Leaving the page while styles load is quiet; a signed-out session is explained.
const seen = []; const onReject = e => seen.push(e.message); process.on('unhandledRejection', onReject);
t = await setup({ settingsWait: 30 }); t.M.innerHTML = ''; await tick(); assert.deepEqual(seen, []); assert.deepEqual(t.log.toasts, []); process.off('unhandledRejection', onReject);
t = await setup({ session: null }); assert.match(t.q('#nativeIdentityFeedback').textContent, /session has expired/); assert.deepEqual(t.log.fetch, []);

// Preview uses the unsaved wording and issues nothing; the receipt queue reports its result.
t = await setup(); t.q('#docBody').value = 'Unsaved words'; await t.click('#previewDocTemplate'); sent = t.posts()[0];
assert.deepEqual([sent.preview, sent.document_key, sent.template.body_text], [true, 'admission_letter', 'Unsaved words']); assert.match(t.log.modals[0].querySelector('iframe').src, /^blob:pdf-/); assert.match(t.log.modals[0].textContent, /Not issued/);
t = await setup({ fail: { preview: 'Bad field' } }); await t.click('#previewDocTemplate'); assert.deepEqual(t.log.toasts, [['Bad field', true]]); assert.equal(t.log.modals.length, 0);
await t.click('#retryOfficialReceipts'); assert.deepEqual(t.log.api, [['document-issue', { limit: 20 }]]); assert.match(t.q('#receiptWorkerFeedback').textContent, /Archived 2 official receipt\(s\); 1 pending/);
console.log('PASS V20.2 admin split: Document designer');
