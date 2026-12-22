// V20.2 admin dashboard split, areas 16 to 18: Role permissions, Website settings and Homepage gallery.
// The role editor and gallery are covered in depth by operations_permission_repair and admin-gallery; this checks
// loading order, the role list, every website save, the shared photo upload and storage clean-up after a delete.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
const html = read('frontend/admin-dashboard.html'), dash = read('frontend/js/pages/admin-dashboard.js');
const J = v => JSON.parse(JSON.stringify(v)), tick = (ms = 5) => new Promise(r => setTimeout(r, ms));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
for (const f of ['roles', 'site-assets', 'website', 'gallery']) { const at = html.indexOf(`<script src="/js/admin/${f}.js?v=`); assert.ok(at > -1 && at < html.indexOf('/js/pages/admin-dashboard.js'), f + ' loads before the dashboard'); }
for (const [id, page] of [['perms', 'rolesPage'], ['media', 'galleryPage'], ['site', 'websitePage']]) assert.ok(dash.includes(`V.${id}=()=>${page}?${page}.view():`), id + ' has a fallback');
for (const gone of ['admin_save_role_with_profile', 'admin_delete_role', 'gallery_items', 'saveBrand', 'createImageBitmap']) assert.ok(!dash.includes(gone), 'dashboard no longer contains ' + gone);
assert.match(dash, /if\(view==='site'&&\(isAdmin\|\|\(me\.role==='operations'&&lvl\('website_settings'\)==='write'\)\)\)websitePage/, 'website controls still need an administrator or an explicit Operations grant');
assert.match(dash, /if\(view==='media'&&can\('media'\)/, 'gallery controls still need the gallery permission');

function win(...files) { const w = new JSDOM('<!doctype html><main id="main"></main>', { runScripts: 'outside-only', url: 'https://portal.example/' }).window; files.forEach(f => w.eval(read(`frontend/js/admin/${f}.js`))); return w; }

// ---------- Role permissions: list, delete and administrator duties ----------
async function roles({ ok = true, error = null } = {}) {
  const w = win('roles'), M = w.document.getElementById('main'), log = { calls: [], toasts: [], loads: 0 }; w.confirm = () => ok;
  w.AHRoleDuties = { fields: () => '<i></i>', values: () => ({ duties: ['Lead'], highlight: 'H' }) };
  const D = { perms: [], roles: [{ code: 'administrator', name: 'Administrator' }, { code: 'hr', name: 'HR', is_system: true }, { code: 'help', name: 'Help <b>' }] };
  const page = w.AHAdminRoles.make({ D, esc, toast: (m, bad) => log.toasts.push([m, !!bad]), sb: { rpc: async (n, a) => { log.calls.push([n, J(a)]); return { error }; } },
    modal: h => { const m = w.document.createElement('div'); m.innerHTML = h; w.document.body.append(m); return m; }, load: async () => { log.loads++; }, render() {} });
  M.innerHTML = page.view(); page.wire(M); return { w, M, log };
}
let t = await roles();
assert.ok(t.M.innerHTML.includes('Help &lt;b&gt;')); assert.equal(t.M.querySelector('[data-edit-role="administrator"]'), null, 'the administrator role is protected');
assert.equal(t.M.querySelector('[data-delete-role="hr"]'), null, 'built-in roles cannot be deleted');
t.M.querySelector('[data-delete-role="help"]').click(); await tick(); assert.deepEqual(t.log.calls, [['admin_delete_role', { p_code: 'help' }]]); assert.equal(t.log.loads, 1);
t.M.querySelector('#editAdminProfile').click(); t.w.document.querySelector('#profileSave').click(); await tick(); assert.deepEqual(t.log.calls[1], ['admin_set_role_profile', { p_code: 'administrator', p_duties: ['Lead'], p_highlight: 'H' }]);
t = await roles({ ok: false }); t.M.querySelector('[data-delete-role="help"]').click(); await tick(); assert.deepEqual(t.log.calls, [], 'not confirmed, role kept');
t = await roles({ error: { message: 'Staff still use it' } }); t.M.querySelector('[data-delete-role="help"]').click(); await tick(); assert.deepEqual(t.log.toasts, [['Staff still use it', true]]); assert.equal(t.M.querySelector('[data-delete-role="help"]').disabled, false);

// ---------- Website settings ----------
function site({ error = null, ok = true } = {}) {
  const w = win('website'), M = w.document.getElementById('main'), log = { saved: [], removed: [], toasts: [], renders: 0, uploads: [], contacts: 0 }; w.confirm = () => ok;
  const D = { errs: [], site: { branding: { org: 'AH <b>', logo: 'https://x/l.png' }, images: { hero: 'https://x/h.jpg', auth: 'https://x/a.jpg' }, theme: { primary: '#112233' }, location: {} } };
  w.AHWebsiteContacts = { mount: () => { log.contacts++; } }; w.localStorage.setItem('ahct_site', 'old');
  const sb = { from: t => ({ upsert: async v => { assert.equal(t, 'site_settings'); log.saved.push(J(v)); return { error }; }, delete: () => ({ eq: async (c, v) => { log.removed.push([c, v]); return { error }; } }) }) };
  const page = w.AHAdminWebsite.make({ sb, D, me: { id: 'me' }, esc, toast: (m, bad) => log.toasts.push([m, !!bad]), uploadAsset: async (folder, f) => { log.uploads.push([folder, f.name]); return 'https://cdn/' + f.name; }, render: () => { log.renders++; } });
  M.innerHTML = page.view(); page.wire(M);
  return { w, D, log, q: s => M.querySelector(s), pick: async (s, name) => { const i = M.querySelector(s); Object.defineProperty(i, 'files', { value: [{ name }] }); await i.onchange(); } };
}
let s = site(); assert.equal(s.q('#b_org').value, 'AH <b>', 'saved text is escaped and restored'); assert.equal(s.log.contacts, 1);
s.q('#b_tag').value = ' Build '; s.q('#saveBrand').click(); await tick();
assert.deepEqual(s.log.saved, [{ key: 'branding', value: { org: 'AH <b>', logo: 'https://x/l.png', tagline: 'Build' }, updated_by: 'me' }], 'the logo is kept when names change'); assert.equal(s.w.localStorage.getItem('ahct_site'), null, 'the saved copy is refreshed');
s.q('#saveTheme').click(); await tick(); assert.deepEqual(s.log.saved[1].value, { primary: '#112233', primaryDark: '#8f3c14', dark: '#111827', fontHeading: 'Montserrat', fontBody: 'Roboto', baseSize: '14', headingScale: '1' });
s.q('#resetTheme').click(); await tick(); assert.deepEqual(s.log.removed, [['key', 'theme']]); assert.equal(s.D.site.theme, undefined);
s = site({ error: { message: 'Not allowed' } }); s.q('#resetTheme').click(); await tick();
assert.deepEqual(s.log.toasts, [['Not allowed', true]], 'a refused reset is not reported as saved'); assert.ok(s.D.site.theme);
s.q('[data-slotdel="hero"]').click(); await tick(); assert.deepEqual(s.log.toasts[1], ['Not allowed', true], 'a refused photo removal is reported'); assert.equal(s.q('[data-slotdel="hero"]').disabled, false); assert.ok(s.D.site.images.hero);
s = site(); s.q('[data-slotdel="hero"]').click(); await tick(); assert.deepEqual(s.log.saved[0].value, { auth: 'https://x/a.jpg' });
await s.pick('[data-slot="materials"]', 'm.png'); assert.deepEqual(s.log.uploads, [['images', 'm.png']]); assert.deepEqual(J(s.D.site.images), { auth: 'https://x/a.jpg', materials: 'https://cdn/m.png' });
await s.pick('[data-brand="favicon"]', 'f.ico'); assert.equal(s.D.site.branding.favicon, 'https://cdn/f.ico');
s = site(); s.q('#locPublish').click(); await tick(); assert.match(s.log.toasts[0][0], /required/); assert.deepEqual(s.log.saved, []);
for (const [k, v] of [['Address', '1 Road'], ['State', 'FCT'], ['City', 'Abuja'], ['Lat', '95'], ['Lon', '7']]) s.q('#loc' + k).value = v;
s.q('#locPublish').click(); await tick(); assert.match(s.log.toasts[1][0], /valid GPS/); s.q('#locLat').value = '9'; s.q('#locPublish').click(); await tick();
const { published_at, ...loc } = s.log.saved[0].value; assert.deepEqual(loc, { address: '1 Road', state: 'FCT', lga: '', city: 'Abuja', lat: 9, lon: 7 }); assert.ok(published_at);
s = site({ ok: false }); s.q('#locUnpublish').click(); await tick(); assert.deepEqual(s.log.saved, [], 'not confirmed, address kept');

// ---------- shared photo upload ----------
{ const w = win('site-assets'), put = []; let error = null;
  const { uploadAsset } = w.AHAdminAssets.make({ sb: { storage: { from: b => ({ upload: async (p, f, o) => { put.push([b, p, o.contentType]); return { error }; }, getPublicUrl: p => ({ data: { publicUrl: 'https://cdn/' + p } }) }) } } });
  const url = await uploadAsset('branding', { type: 'image/svg+xml', size: 10 }); assert.match(url, /^https:\/\/cdn\/branding\/\d+-\w+\.svg$/); assert.deepEqual([put[0][0], put[0][2]], ['site-assets', 'image/svg+xml']);
  await assert.rejects(uploadAsset('gallery', { type: 'image/svg+xml', size: 10 }), /JPEG, PNG or WebP/); await assert.rejects(uploadAsset('images', { type: 'image/gif', size: 9e6 }), /over 8 MB/);
  assert.equal(put.length, 1, 'refused files are never sent'); error = { message: 'Storage full' }; await assert.rejects(uploadAsset('images', { type: 'image/gif', size: 5 }), /Storage full/); }

// ---------- deleting a gallery photo also removes our own stored file, and only ours ----------
for (const [image, expected] of [['https://db.example/storage/v1/object/public/site-assets/gallery/p%201.jpg', [['gallery/p 1.jpg']]], ['https://other.example/storage/v1/object/public/site-assets/gallery/p.jpg', []]]) {
  const w = win('gallery'), M = w.document.getElementById('main'), removed = [], toasts = []; w.confirm = () => true;
  const rows = [{ id: 'g1', image_url: image, status: 'published', sort_order: 1, category: 'events', display_locations: ['homepage'] }];
  const q = r => { const o = { select: () => o, order: () => o, eq: () => o, then: f => Promise.resolve(r).then(f) }; return o; };
  const page = w.AHAdminGallery.make({ C: { SUPABASE_URL: 'https://db.example' }, esc, toast: (m, bad) => toasts.push([m, !!bad]), uploadAsset() {}, sb: { from: () => ({ select: () => q({ data: rows, error: null }), delete: () => q({ error: null }) }), storage: { from: () => ({ remove: async p => { removed.push(J(p)); return { error: null }; } }) } } });
  M.innerHTML = page.view(); await page.wire(M); M.querySelector('[data-act="del"]').click(); await tick(10);
  assert.deepEqual(removed, expected); assert.deepEqual(toasts, [['Photo removed.', false]]);
}
console.log('PASS V20.2 admin split: Role permissions, Website settings and Homepage gallery');
