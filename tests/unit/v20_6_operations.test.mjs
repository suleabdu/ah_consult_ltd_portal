// V20.6: failure reporting, the own-data file, record keeping and the outside watch.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

// The Google Sheet copy is gone.
for (const p of ['sheets', 'supabase/functions/sheet-sync', 'supabase/functions/admin-sync', 'supabase/functions/_shared/sync.ts', 'frontend/js/admin/sheet-sync.js']) assert.ok(!existsSync(p), p + ' is removed');
for (const p of ['supabase/config.toml', 'scripts/deploy-functions.sh', 'scripts/deploy-functions.ps1', 'supabase/secrets.example.env']) assert.doesNotMatch(read(p), /sheet-sync|admin-sync|SHEET_ID/, p);

// Crashes are reported with the function name and error type, never the message.
const lib = read('supabase/functions/_shared/lib.ts');
assert.match(lib, /reportFailure\([^;]*ref, e instanceof Error \? e\.name : "UnknownError"\)/);
assert.doesNotMatch(lib, /reportFailure\([^;]*e\.message/);
for (const f of ['payment-webhook', 'upperlink-webhook']) assert.match(read(`supabase/functions/${f}/index.ts`), /reportFailure\("/, f);

// Only photos no application uses are removed, storage first and the queue after.
const del = read('supabase/functions/admin-delete/index.ts'), files = del.slice(del.indexOf('x.bucket === "passports"'), del.indexOf('if (kind === "application") {'));
assert.ok(files.indexOf('.in("passport_path"') < files.indexOf('.remove(') && files.indexOf('.remove(') < files.indexOf('.delete()'), 'check, remove, then clear the queue');
assert.ok(del.indexOf('kind === "files"') > del.indexOf('administrator'), 'administrators only');

// Own data: a separate, unsaved sign-in; the downloaded page cannot run anything.
const src = read('frontend/js/my-data.js'), w = new JSDOM('<main></main>', { runScripts: 'outside-only' }).window; w.eval(src);
assert.match(src, /persistSession: false, autoRefreshToken: false/);
const html = w.AHMyData.page({ made_at: '2026-12-23T10:00:00Z', profile: { full_name: '<img src=x onerror=alert(1)>', phone: null }, applications: [{ total_ngn: 5000, photo_on_file: true, courses: [] }], payments: [] });
assert.doesNotMatch(html, /<img|<script/); assert.match(html, /Total \(₦\)/); assert.match(html, /Photo on file<\/th><td>Yes/); assert.match(html, /<h2>Payments<\/h2><p>Nothing recorded/);
for (const p of ['portal', 'apply']) { const t = read(`frontend/${p}.html`); assert.ok(t.indexOf('/js/my-data.js') > 0 && t.indexOf('/js/my-data.js') < t.indexOf(`/js/pages/${p}.js`), p + ' loads it first'); }

// Every rule starts off, and the database is the one that deletes.
const sql = read('supabase/migrations/098_record_keeping.sql');
assert.match(sql, /enabled boolean not null default false/); assert.doesNotMatch(sql, /insert into public\.retention_rules\([^)]*enabled/);
assert.match(read('frontend/js/pages/admin-dashboard.js'), /\['records','Record keeping',\(\)=>isAdmin\]/);

// The outside watch holds no key and does not send mail every half hour.
const watch = read('scripts/watch-site.mjs');
assert.doesNotMatch(watch, /eyJ|sb_(secret|publishable)_/); assert.match(watch, /status=failure/);
for (const m of watch.matchAll(/\['(\/[a-z-]*)', \//g)) assert.ok(existsSync(m[1] === '/' ? 'frontend/index.html' : `frontend${m[1]}.html`), m[1] + ' is a real page');
console.log('PASS V20.6 alerts, own data, record keeping and the outside watch');
