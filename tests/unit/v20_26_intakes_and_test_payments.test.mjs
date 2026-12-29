// V20.26: archived intakes leave every choice, Home uses the one correct total, and test receipts are stamped.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const dash = read('frontend/js/pages/admin-dashboard.js');
assert.match(dash, /intakes:i\.filter\(x=>!x\.archived_at\),allIntakes:i/, 'admin choices leave archived intakes out, Start dates still has them');
assert.match(dash, /D\.payTotals\.real\.ngn/); assert.ok(!/homeCard\('payments'[^\n]*total_ngn/.test(dash), 'Home no longer adds up application fees');
for (const f of ['pages/tutor', 'exam-manager', 'academic-calendar', 'attendance-materials']) assert.match(read(`frontend/js/${f}.js`), /!\s?i\.archived_at/, f + ' leaves archived intakes out of its choices');
assert.match(read('supabase/functions/admin-bulk-import/index.ts'), /from\('intakes'\)\.select\('id,label,[a-z_,]+'\)\.is\('archived_at', null\)/);

const pdf = read('supabase/functions/student-document/index.ts');
assert.match(pdf, /return receipt\.test \? await stampTest\(response\) : response/, 'the stamp is added to what is handed over, not to the archive');
assert.match(pdf, /key === "payment_receipt" && !preview && doc\.metadata\?\.payment_id/); assert.match(pdf, /if \(moneyError\) return json/, 'an unchecked receipt is not handed over');
assert.ok(pdf.indexOf('receipt.test = money') < pdf.indexOf('Previously issued bytes are the legal record'), 'checked before any archived copy is returned');

const verify = read('supabase/functions/document-verify/index.ts');
assert.ok(verify.indexOf('pay?.is_test') < verify.indexOf('return json({authentic,'), 'a test receipt is never confirmed as proof'); assert.match(verify, /authentic:false,explanation:'This receipt belongs to a test payment/);

const del = read('supabase/functions/admin-delete/index.ts');
assert.ok(del.includes('const gone = paths.filter((p: string) => !keep.has(p));'), 'a PDF that a document still uses is kept'); const step = ['const keep = new Set', 'from("issued-documents").remove', '.delete().in("id", pdfs'].map(x => del.indexOf(x)); assert.ok(step[0] > 0 && step[0] < step[1] && step[1] < step[2], 'check, remove, then clear the queue');

const sql = read('supabase/migrations/111_intake_and_test_payment_tools.sql');
for (const f of ['admin_update_intake', 'admin_archive_intake', 'admin_delete_intake', 'admin_mark_payments_test', 'admin_clear_test_payments', 'payment_totals', 'payment_register']) assert.ok(sql.includes('function public.' + f + '('), f);
console.log('PASS V20.26 archived intakes, one total and stamped test receipts');
