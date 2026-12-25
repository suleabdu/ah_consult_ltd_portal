// V20.13: results on Home, documents ready before the tap, applying for any open intake, adding a course.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/103_open_intakes_and_extra_courses.sql'), portal = read('frontend/js/pages/portal.js'), apply = read('frontend/js/pages/apply.js');

for (const f of ['student_course_addition_eligibility(uuid)', 'student_payment_account()']) { const n = f.replace(/[()]/g, '\\$&'); assert.match(sql, new RegExp('revoke all on function public\\.' + n + ' from public, anon;')); assert.match(sql, new RegExp('grant execute on function public\\.' + n + ' to authenticated')); }
assert.match(sql, /revoke all on function public\.course_addition_block\(uuid\) from public, anon, authenticated/);
assert.match(sql, /revoke all on function public\.ahct_next_intake_eligibility_for_user\(uuid,uuid\) from public, anon, authenticated/);
assert.doesNotMatch(sql.split('student_payment_account')[1], /secrets_enc|secret_hints/, 'only the bank details leave the payment settings');
assert.match(portal, /examScores/); assert.match(portal, /my_full_result/); assert.match(apply, /WANTINTAKE/);

// Documents: one request per document, however often it is asked for, and none when the phone saves data.
const asked = [], load = (nav) => { const c = { window: { navigator: nav }, console, fetch: async (u, o) => { asked.push(JSON.parse(o.body).document_id); return { ok: true, blob: async () => ({ type: 'application/pdf', size: 10 }) }; } }; vm.runInNewContext(read('frontend/js/official-documents.js'), c); return c.window.AHOfficialDocuments; };
const sb = { auth: { getSession: async () => ({ data: { session: { user: { id: 'u1' }, access_token: 't' } } }) } }, cfg = { SUPABASE_URL: 'https://x.test', SUPABASE_ANON_KEY: 'k' }, rec = (id, status = 'available') => ({ id, status, document_type: 'admission_letter', document_key: 'admission_letter', metadata: {} });
const docs = load({}); await docs.prepare(sb, cfg, [rec('d1'), rec('d2', 'pending'), rec('d3')]); await docs.prepare(sb, cfg, [rec('d1')]);
assert.deepEqual(asked.splice(0), ['d1', 'd3'], 'a letter without a stored PDF is fetched once and kept');
await load({ connection: { saveData: true } }).prepare(sb, cfg, [rec('d1')]); assert.equal(asked.length, 0);
console.log('V20.13 open intakes, results and documents: all checks passed');
