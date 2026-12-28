// V20.29: the locked backup file, the backup page and the restore tool, together.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import '../../frontend/js/backup-file.js';

const F = globalThis.AHBackupFile, PW = 'correct horse battery', text = new TextEncoder(), box = mkdtempSync(join(tmpdir(), 'ahb-'));
const rejects = (p, re, why) => assert.rejects(p, (e) => { assert.match(e.message, re, why); return true; });
try {
  // ---------- the page, with an invented system behind it ----------
  const users = ['{"id": "00000000-0000-0000-0000-000000000001", "email": "ada@example.test"}'].join('\n'), notes = '{"id": 1, "note": "O\'Brien said \\"yes\\"\\nand $1 ₦ left"}\n{"id": 2, "note": null}';
  const chunks = [{ n: 1, table: 'auth.users', rows: 1, sha: await F.sha(text.encode(users)) }, { n: 2, table: 'public.applications', rows: 2, sha: await F.sha(text.encode(notes)) }], parts = { 1: users, 2: notes };
  const files = [{ bucket: 'passports', name: 'a/../b photo.jpg', size: 5, type: 'image/jpeg' }, { bucket: 'materials', name: 'gone.pdf', size: 5, type: 'application/pdf' }];
  const dom = new JSDOM('<!doctype html><main></main>', { runScripts: 'outside-only', url: 'https://site.test/' }), w = dom.window, root = w.document.querySelector('main'), calls = [], toasts = [];
  w.AHBackupFile = F; w.TextEncoder = TextEncoder; w.URL.createObjectURL = (b) => { saved = b; return 'blob:x'; }; w.URL.revokeObjectURL = () => {}; w.HTMLAnchorElement.prototype.click = function () { name = this.download; }; w.setTimeout = (f, ms) => setTimeout(f, Math.min(ms, 1));
  w.eval(readFileSync('frontend/js/admin/backup.js', 'utf8'));
  let saved = null, name = '', factors = [], schedule = { enabled: false, emails: [], weekday: 1, due: false, sender_works: false, not_admins: [], last: null }, spoil = false, flaky = 0;
  const client = { auth: { signInWithPassword: async ({ password }) => (password === 'portal-password' ? { data: {} } : { error: { message: 'Invalid login credentials' } }), signOut: async () => {}, mfa: { listFactors: async () => ({ data: { totp: factors } }), challengeAndVerify: async ({ code }) => (code === '123456' ? { data: {} } : { error: { message: 'bad' } }) } },
    rpc: async (fn, a) => { calls.push([fn, a]); if (fn === 'backup_begin') return { data: { id: 'run', made_at: '2026-12-28T10:00:00Z', by: 'Ade <b>Admin</b>', version: '114', sequences: { audit_log_id_seq: 42 }, chunks, files } }; if (fn === 'backup_chunk') { if (flaky-- > 0) return { error: { message: 'busy' } }; return { data: spoil ? 'changed' : parts[a.p_n] }; } return { data: null }; },
    storage: { from: (b) => ({ download: async (n) => (n === 'gone.pdf' ? { error: { message: 'not found' } } : { data: new Blob([b + '!']) }) }) } };
  const sb = { rpc: async (fn, a) => { calls.push([fn, a]); if (fn === 'backup_schedule_set') { if (!a.p_emails.length) return { error: { message: 'Add at least one email address.' } }; schedule = { ...schedule, enabled: a.p_enabled, emails: a.p_emails, weekday: a.p_weekday, not_admins: ['x@y.test'], due: true }; } return { data: schedule }; } };
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), q = (s) => root.querySelector(s), until = async (f, what) => { for (let i = 0; i < 1500; i++) { if (f()) return; await new Promise((r) => setTimeout(r, 10)); } throw Error('waited for ' + what + ': ' + root.textContent); };
  w.AHBackup.mount(root, { sb, esc, toast: (t) => toasts.push(t), config: {}, email: 'admin@example.test', client: () => client, changed: () => toasts.push('changed') });
  await until(() => q('#bwSave'), 'the reminder'); assert.match(q('#bkLast').textContent, /No backup has been downloaded yet/);
  const submit = async (id) => { q(id).dispatchEvent(new w.Event('submit', { cancelable: true, bubbles: true })); await new Promise((r) => setTimeout(r, 5)); }, fill = (o) => Object.entries(o).forEach(([k, v]) => { q(k).value = v; }), says = (re) => assert.match(q('#bkMsg').textContent, re);
  q('#bkOpen').click(); await submit('#bkForm'); says(/Enter your portal password/); fill({ '#bkPw': 'wrong-password', '#bkNew': 'short' }); await submit('#bkForm'); says(/at least 12/);
  fill({ '#bkNew': 'wrong-password' }); await submit('#bkForm'); says(/different password/); fill({ '#bkNew': PW, '#bkAgain': PW + 'x' }); await submit('#bkForm'); says(/not the same/); fill({ '#bkAgain': PW }); await submit('#bkForm'); says(/tick the box/);
  q('#bkSaved').checked = true; await submit('#bkForm'); await until(() => /not correct/.test(q('#bkMsg').textContent), 'a wrong password'); assert.ok(!calls.some((c) => c[0] === 'backup_begin'), 'nothing is collected before the password is right'); assert.equal(q('#bkForm').hidden, false);
  factors = [{ id: 'f', status: 'verified' }]; fill({ '#bkPw': 'portal-password' }); await submit('#bkForm'); await until(() => !q('#bkCodeBox').hidden, 'the code box'); fill({ '#bkCode': '000000' }); await submit('#bkForm'); await until(() => /not accepted/.test(q('#bkMsg').textContent), 'a wrong code'); assert.ok(!calls.some((c) => c[0] === 'backup_begin'));
  spoil = true; fill({ '#bkCode': '123456' }); await submit('#bkForm'); await until(() => /did not arrive correctly/.test(q('#bkMsg').textContent), 'changed records are noticed'); assert.equal(saved, null, 'no file is given');
  spoil = false; factors = []; flaky = 2; fill({ '#bkPw': 'portal-password' }); await submit('#bkForm'); await until(() => /downloaded and checked/.test(q('#bkDone').textContent), 'the backup');
  assert.equal(name, 'student-hub-backup-2026-12-28.ahbackup'); assert.match(q('#bkDone').textContent, /1 uploaded file could not be read.*materials\/gone\.pdf/); assert.equal(q('#bkPw').value + q('#bkNew').value, '', 'passwords are cleared');
  const finish = calls.find((c) => c[0] === 'backup_finish')[1]; assert.equal(finish.p_files, 1); assert.equal(finish.p_bytes, saved.size);
  const raw = Buffer.from(await saved.arrayBuffer()); assert.ok(!raw.includes('ada@example.test') && !raw.includes('passports'), 'nothing in the file is readable');

  // ---------- the file ----------
  const good = await F.read(saved, PW); assert.deepEqual([good.parts, good.files, good.end.missing], [2, 1, ['materials/gone.pdf']]);
  const changed = (f) => { const b = Buffer.from(raw); return new Blob([f(b) || b]); };
  await Promise.all([rejects(F.read(saved, PW + '.'), /password does not open/), rejects(F.read(changed((b) => { b[b.length - 5] ^= 1; }), PW), /damaged/), rejects(F.read(changed((b) => { b[60] ^= 1; }), PW), /password does not open/), rejects(F.read(changed((b) => b.subarray(0, b.length - 1)), PW), /incomplete/), rejects(F.read(new Blob(['PK\u0003\u0004 not a backup at all, just some other file']), PW), /not a Student Hub backup/)]);
  // The last part cut off cleanly: the part before it is not marked as the end.
  let at = 40; const ends = []; while (at < raw.length) { at += 4 + raw.readUInt32BE(at); ends.push(at); } await rejects(F.read(new Blob([raw.subarray(0, ends.at(-2))]), PW), /damaged or incomplete/, 'a cut file is noticed');

  // ---------- checking a file on the page, and the reminder ----------
  q('#bkTest').click(); Object.defineProperty(q('#bkFile'), 'files', { value: [saved], configurable: true }); fill({ '#bkFilePw': 'nope' }); await submit('#bkCheck'); await until(() => /does not open/.test(q('#bkMsg').textContent), 'wrong file password');
  fill({ '#bkFilePw': PW }); await submit('#bkCheck'); await until(() => /complete and opens/.test(q('#bkDone').textContent), 'the check'); assert.match(q('#bkDone').textContent, /28 December 2026 by Ade <b>Admin<\/b>: 1 accounts, 2 applications/);
  q('#bwOn').checked = true; await submit('#bwForm'); assert.match(q('#bwMsg').textContent, /at least one email/); q('#bwMail').value = 'a@b.test\n x@y.test, '; q('#bwDay').value = '5'; await submit('#bwForm');
  assert.deepEqual(JSON.parse(JSON.stringify(calls.at(-1)[1])), { p_enabled: true, p_emails: ['a@b.test', 'x@y.test'], p_weekday: 5, p_site: 'https://site.test' }); assert.match(root.textContent, /Not an administrator.*x@y\.test/); assert.match(root.textContent, /reminder appears on your Home page/); assert.match(q('#bkLast').textContent, /Due this week/);

  // ---------- the restore tool ----------
  const file = join(box, 'a.ahbackup'), out = join(box, 'open'); writeFileSync(file, raw); const env = { ...process.env, AHC_BACKUP_PASSWORD: PW };
  assert.match(execFileSync('node', ['scripts/portal-backup.mjs', 'check', file], { env, encoding: 'utf8' }), /Complete\..*1 accounts, 2 applications.*1 uploaded files, 1 could not be read/);
  execFileSync('node', ['scripts/portal-backup.mjs', 'open', file, out], { env }); const sql = readFileSync(join(out, 'restore.sql'), 'utf8');
  assert.ok(sql.includes(notes) && sql.includes("setval('public.audit_log_id_seq', 42)") && /Restore only into a new, empty project/.test(sql)); assert.ok(sql.trim().endsWith('commit;'));
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'files.json'), 'utf8')), [{ as: '000001', bucket: 'passports', name: 'a/../b photo.jpg', type: 'image/jpeg' }], 'names never become paths'); assert.equal(readFileSync(join(out, 'files', '000001'), 'utf8'), 'passports!');
  assert.equal(spawnSync('node', ['scripts/portal-backup.mjs', 'check', file], { env: { ...env, AHC_BACKUP_PASSWORD: 'x' } }).status, 1); assert.equal(spawnSync('node', ['scripts/portal-backup.mjs', 'open', file, out], { env }).status, 1, 'an existing folder is left alone');
  dom.window.close();
} finally { rmSync(box, { recursive: true, force: true }); }
console.log('PASS backup download: password rules, retries, damage is noticed, missing files are named, the restore tool opens it');
