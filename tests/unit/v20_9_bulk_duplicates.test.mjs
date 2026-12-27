// V20.9: the server side of "Register many students", run for real against a small stand-in database.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import { JSDOM } from 'jsdom';
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const ME = 'me', T = { staff: [{ id: ME, role: 'registrar', status: 'approved' }], intakes: [{ id: 'i1', label: 'January 2027' }], courses: [{ code: 'CAD-B', workflow_status: 'published', is_active: true }], manual_import_batches: [], manual_import_rows: [], manual_registration_sources: [], audit_log: [], applications: [] };
let matches = () => [], accounts = [], n = 0;
function from(name) {
  const tests = []; let op = 'select', payload, single = false, order;
  const run = () => {
    if (op === 'insert') { const rows = [].concat(payload).map((x) => ({ id: '00000000-0000-4000-8000-' + String(++n).padStart(12, '0'), status: 'validated', created_at: new Date().toISOString(), ...x })); T[name].push(...rows); return { data: single ? rows[0] : rows, error: null }; }
    let rows = T[name].filter((r) => tests.every((t) => t(r)));
    if (op === 'update') rows.forEach((r) => Object.assign(r, payload)); if (op === 'delete') T[name] = T[name].filter((r) => !rows.includes(r));
    if (order) rows = [...rows].sort((a, b) => a[order] - b[order]);
    rows = rows.map((r) => ({ ...r, ...(name === 'manual_import_rows' ? { manual_import_batches: T.manual_import_batches.find((b) => b.id === r.batch_id) } : {}) }));
    return { data: single ? rows[0] || null : rows, error: null };
  };
  const q = { select: () => q, insert: (x) => { op = 'insert'; payload = x; return q; }, update: (x) => { op = 'update'; payload = x; return q; }, delete: () => { op = 'delete'; return q; }, eq: (k, v) => { tests.push((r) => r[k] === v); return q; }, is: (k, v) => { tests.push((r) => (r[k] ?? null) === v); return q; }, in: (k, v) => { tests.push((r) => v.includes(r[k])); return q; },
    not: () => q, gte: () => q, lt: () => q, limit: () => q, order: (k) => { order = k; return q; }, single: () => { single = true; return q; }, maybeSingle: () => { single = true; return q; }, then: (a, b) => Promise.resolve(run()).then(a, b) };
  return q;
}
const db = { from, auth: { admin: { createUser: async ({ email }) => { accounts.push(email); return { data: { user: { id: 'u-' + email } }, error: null }; } } },
  rpc: async (f, a) => { if (f === 'bulk_registration_matches') return { data: matches(a), error: null }; if (f === 'ahct_import_application_row') Object.assign(T.manual_import_rows.find((r) => r.batch_id === a.p_batch && r.row_number === a.p_row), { status: 'imported' }); return { data: null, error: null }; } };
let handler; const js = transformSync(read('supabase/functions/admin-bulk-import/index.ts'), { loader: 'ts' }).code.replace(/^import .*$/gm, '');
new Function('Deno', 'admin', 'json', 'safe', 'userFrom', js)({ serve: (h) => { handler = h; } }, () => db, (b, status = 200) => ({ status, body: JSON.parse(JSON.stringify(b)) }), (f) => f, async () => ({ id: ME }));
const send = (b) => handler({ method: 'POST', json: async () => b }), H = ['Source Reference', 'First Name', 'Surname', 'Email', 'Phone', 'Intake', 'Course Codes', 'Date of Birth', 'Gender', 'Registration Note'];
const row = (i, more = {}) => ({ 'Source Reference': 'PAPER-' + i, 'First Name': 'Name' + i, Surname: 'Test', Email: `s${i}@example.test`, Phone: '0801234500' + i, Intake: 'January 2027', 'Course Codes': 'CAD-B', 'Date of Birth': '', Gender: '', 'Registration Note': '', ...more });
const preview = (rows, more = {}) => send({ action: 'preview', fileName: 'a.csv', columns: H, rows, ...more });

matches = (a) => { assert.equal(a.p_batch, null); return [{ row: 2, kind: 'block', reason: 'Same person as row 5.' }, { row: 5, kind: 'block', reason: 'Same person as row 2.' }]; };
let r = (await preview([row(1), row(2)], { lines: [2, 5] })).body;
assert.equal(r.ready, false); assert.equal(r.valid, 0); assert.deepEqual(r.errors.map((e) => [e.row, e.name]), [[2, 'Name1 Test'], [5, 'Name2 Test']], 'both copies are named, with the row numbers of the spreadsheet'); assert.equal(T.manual_import_batches.length, 0, 'nothing is staged');

matches = () => [{ row: 3, kind: 'confirm', reason: 'Same phone number as Ada.' }];
r = (await preview([row(1), row(2)])).body; assert.equal(r.ready, true); assert.deepEqual(r.warnings, [{ row: 3, name: 'Name2 Test', reason: 'Same phone number as Ada.' }]);
const again = (await preview([row(1), row(2)])).body; assert.equal(again.batchId, r.batchId, 'the same file twice is one upload'); assert.equal(again.ready, true); assert.equal(again.warnings.length, 1, 'and still shows its warnings');
const fixed = (await preview([row(1), row(2, { 'First Name': 'Corrected' })])).body; assert.equal(fixed.ready, true, 'a corrected file replaces my own unconfirmed one'); assert.deepEqual(T.manual_import_batches.map((b) => b.id), [fixed.batchId]);

r = (await send({ action: 'commit', batchId: fixed.batchId, confirm: true })).body; assert.equal(r.status, 'review', 'a possible duplicate cannot be skipped'); assert.equal(r.warnings[0].row, 3); assert.equal(accounts.length, 0);
matches = (a) => { assert.equal(a.p_batch, fixed.batchId); return [{ row: 2, kind: 'block', reason: 'Already registered: Name1 Test.' }, { row: 3, kind: 'confirm', reason: 'Same phone number as Ada.' }]; };
r = (await send({ action: 'commit', batchId: fixed.batchId, confirm: true, different: [3] })).body;
assert.deepEqual([r.imported, r.failed, r.status], [1, 1, 'partial'], 'someone who registered since the preview is not created twice'); assert.deepEqual(accounts, ['s2@example.test']); assert.match(r.errors[0].reason, /^Not created\. Already registered/);
assert.equal(T.audit_log.length, 1); assert.match(T.audit_log[0].note, /row 3 Corrected Test: Same phone number as Ada/);
matches = () => []; r = (await send({ action: 'commit', batchId: fixed.batchId, confirm: true })).body; assert.equal(r.status, 'completed'); assert.equal(T.audit_log.length, 1);
r = (await preview([row(1), row(2, { 'First Name': 'Corrected' })])).body; assert.equal(r.ready, false); assert.match(r.errors[0].reason, /already imported on \d{4}-\d\d-\d\d/);
T.staff[0].role = 'academic'; assert.equal((await preview([row(9)])).status, 403);

// Names in a results file.
const w = new JSDOM('', { runScripts: 'outside-only' }).window; w.eval(read('frontend/js/results-sheet.js')); const same = w.AHResultsSheet.sameName;
for (const [a, b, ok] of [['Bello Ada', 'ada BELLO', true], ["O'Neil Ada Grace", 'ONeil Ada', true], ['', 'Ada', true], ['Ada Bello', 'Musa Bello', false], ['Zoë Ali', 'Zoë Ali', true]]) assert.equal(same(a, b), ok, a + ' / ' + b);
console.log('PASS bulk upload duplicates: preview, confirmation and the check at saving');
