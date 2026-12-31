#!/usr/bin/env node
/**
 * Daily backup of the LIVE database and its uploaded files to this computer (V20.11).
 *
 *   node scripts/live-backup.mjs              make a backup (add --test to also prove that it restores)
 *   node scripts/live-backup.mjs test         restore the newest backup into a throwaway local database and compare it
 *   node scripts/live-backup.mjs unlock <file.ahcb> <new folder>    open a backup (database.dump, roles.json, files/)
 *
 * It only reads from the live project; the one thing it writes there is a line saying that a backup was made, so that
 * System health can warn when backups stop. Backups hold personal data: each is one encrypted file (AES-256-GCM) in
 * "AH Consult Backups" in the user's own folder, never inside this project. The key is kept apart from them, in
 * .ah-consult-backup\recovery-key.txt; without it no backup can be opened. Passwords are never printed.
 * Kept: the last 14 backups, and the first one of each month for a year. Needs PostgreSQL's own tools (version 17 or
 * later), the Supabase CLI and the project token in .env.supabase.local.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { appendFileSync, closeSync, createReadStream, createWriteStream, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIR = process.env.AHC_BACKUP_DIR || join(homedir(), 'AH Consult Backups');
const KEYFILE = process.env.AHC_BACKUP_KEY || join(homedir(), '.ah-consult-backup', 'recovery-key.txt');
const WIN = process.platform === 'win32', MAGIC = Buffer.from('AHCB1'), NAME = /^ah-consult-(\d{4}-\d{2})-\d{2}_\d{4}\.ahcb$/;
const DAILY = 14, MONTHLY = 12, MINUTE = 60000;
// Tables Supabase creates and fills by itself; the project's own role may not read them.
const SKIP = ['storage.migrations', 'storage.buckets_vectors', 'storage.vector_indexes', 'auth.schema_migrations'];
const say = (t) => { console.log(t); try { appendFileSync(join(DIR, 'backup-log.txt'), `${new Date().toISOString()}  ${t}\n`); } catch { /* the folder does not exist yet */ } };

function tool(name) {
  if (!WIN) return name;
  const base = 'C:/Program Files/PostgreSQL';
  for (const v of existsSync(base) ? readdirSync(base).sort((a, b) => Number(b) - Number(a)) : []) { const f = `${base}/${v}/bin/${name}.exe`; if (Number(v) >= 17 && existsSync(f)) return f; }
  throw Error('PostgreSQL tools (version 17 or later) were not found on this computer');
}
function run(cmd, args, options = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, windowsHide: true, timeout: 5 * MINUTE, killSignal: 'SIGKILL', ...options });
  if (r.error) throw Error(`${cmd.split(/[\\/]/).pop()}: ${r.error.code === 'ETIMEDOUT' ? 'no answer in time' : r.error.message}`);
  if (r.status !== 0) throw Error(`${cmd.split(/[\\/]/).pop()} failed: ${String(r.stderr || r.stdout).trim().split('\n').slice(-4).join(' | ').slice(0, 600)}`);
  return r.stdout;
}
/** A new database login can take some seconds to be accepted, and the internet connection can stall in the middle of a copy: give up on it after a while and start that step again. */
function again(name, work, tries = 5) { for (let i = 1; ; i++) { try { return work(); } catch (e) { if (i === tries) throw e; console.log(`${name}: ${e.message}. Trying again (${i + 1} of ${tries}).`); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, i * 5000); } } }
const clean = (secret, e) => Error(secret ? String(e.message).split(secret).join('***') : e.message);

/* ---------- the live project ---------- */
function token() {
  if (process.env.SUPABASE_ACCESS_TOKEN) return process.env.SUPABASE_ACCESS_TOKEN;
  const m = /^SUPABASE_ACCESS_TOKEN=(.+)$/m.exec(readFileSync(join(ROOT, '.env.supabase.local'), 'utf8')); if (!m) throw Error('SUPABASE_ACCESS_TOKEN is missing from .env.supabase.local');
  return m[1].trim().replace(/^["']|["']$/g, '');
}
// The command is one fixed text; values are only ever file names made by this script.
const supabase = (line, options = {}) => run(`supabase ${line}`, [], { shell: true, cwd: ROOT, env: { ...process.env, SUPABASE_ACCESS_TOKEN: token() }, ...options });
/** A short-lived login made by the Supabase CLI, the same one its own "db dump" uses. */
function login() {
  const out = supabase('db dump --linked --dry-run'), one = (k) => { const m = new RegExp(`^export ${k}=["']?(.*?)["']?$`, 'm').exec(out); if (!m) throw Error(`the Supabase CLI did not give ${k}`); return m[1]; };
  return { PGHOST: one('PGHOST'), PGPORT: one('PGPORT'), PGUSER: one('PGUSER'), PGPASSWORD: one('PGPASSWORD'), PGDATABASE: one('PGDATABASE'), PGSSLMODE: 'require', PGCONNECT_TIMEOUT: '30' };
}

/* ---------- encryption ---------- */
function key(create) {
  if (!existsSync(KEYFILE)) {
    if (!create) throw Error('the recovery key was not found: ' + KEYFILE);
    if (existsSync(DIR) && readdirSync(DIR).some((f) => NAME.test(f))) throw Error('there are backups but no recovery key; put the key back in ' + KEYFILE + ' before making new ones');
    mkdirSync(join(KEYFILE, '..'), { recursive: true });
    writeFileSync(KEYFILE, `AH Consult backup recovery key\r\nKeep a copy in your password manager. Without it, no backup can be opened.\r\n\r\n${randomBytes(32).toString('hex')}\r\n`, { flag: 'wx', mode: 0o600 });
    if (WIN) run('icacls', [KEYFILE, '/inheritance:r', '/grant:r', `${process.env.USERDOMAIN}\\${process.env.USERNAME}:F`]);
  }
  const m = /^[0-9a-f]{64}$/m.exec(readFileSync(KEYFILE, 'utf8').replace(/\r/g, '')); if (!m) throw Error('the recovery key file is damaged'); return Buffer.from(m[0], 'hex');
}
async function lock(from, to) {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key(true), iv), out = createWriteStream(to, { mode: 0o600 });
  out.write(Buffer.concat([MAGIC, iv])); await pipeline(createReadStream(from), c, out, { end: false }); await new Promise((ok, bad) => out.end(c.getAuthTag(), (e) => e ? bad(e) : ok()));
}
async function unlock(from, to) {
  const size = statSync(from).size, head = Buffer.alloc(17), tag = Buffer.alloc(16), fd = openSync(from, 'r');
  readSync(fd, head, 0, 17, 0); readSync(fd, tag, 0, 16, size - 16); closeSync(fd); if (!head.subarray(0, 5).equals(MAGIC)) throw Error('this is not a backup file');
  const d = createDecipheriv('aes-256-gcm', key(false), head.subarray(5)); d.setAuthTag(tag);
  try { await pipeline(createReadStream(from, { start: 17, end: size - 17 }), d, createWriteStream(to, { mode: 0o600 })); } catch { rmSync(to, { force: true }); throw Error('the backup is damaged, or this is not its recovery key'); }
}
const TAR = WIN ? 'C:/Windows/System32/tar.exe' : 'tar';
async function open(file, folder) { mkdirSync(folder, { recursive: true }); const tar = join(folder, 'all.tar'); try { await unlock(file, tar); run(TAR, ['-xf', 'all.tar'], { cwd: folder }); } finally { rmSync(tar, { force: true }); } }
const count = (d) => existsSync(d) ? readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? count(join(d, e.name)) : 1), 0) : 0;
const newest = () => readdirSync(DIR).filter((f) => NAME.test(f)).sort().pop();

/* ---------- make ---------- */
async function backup() {
  mkdirSync(DIR, { recursive: true, mode: 0o700 }); key(true);
  const work = join(DIR, '.working'); rmSync(work, { recursive: true, force: true }); mkdirSync(join(work, 'files'), { recursive: true });
  let secret = '';
  try {
    const env = { ...process.env }; let signed = 0;
    // The login lasts five minutes. It is renewed only when nearly over: one renewed at once is often refused.
    const sign = () => { if (Date.now() - signed < 4 * MINUTE) return; Object.assign(env, again('Signing in', login)); secret = env.PGPASSWORD; signed = Date.now(); }; sign();
    const ask = (sql) => JSON.parse(again('Asking the database', () => { sign(); return run(tool('psql'), ['-XqAt', '-v', 'ON_ERROR_STOP=1', '-c', 'set role postgres', '-c', sql], { env, timeout: MINUTE }); }).trim().split('\n').pop() || 'null');
    const skip = SKIP.map((t) => `'${t}'`).join(','), names = ask(`select json_agg(n.nspname||'.'||c.relname order by 1) from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='r' and n.nspname in ('public','auth','storage','supabase_migrations') and n.nspname||'.'||c.relname not in (${skip})`);
    const buckets = ask("select coalesce(json_agg(json_build_object('id',b.id,'files',(select count(*) from storage.objects o where o.bucket_id=b.id)) order by b.id),'[]') from storage.buckets b");
    writeFileSync(join(work, 'roles.json'), JSON.stringify(ask("select json_agg(rolname order by rolname) from pg_roles where rolname !~ '^pg_'")));
    // On a slow line the copy takes several minutes.
    again('Copying the database', () => { sign(); return run(tool('pg_dump'), ['-Fc', '--role', 'postgres', '-n', 'public', '-n', 'auth', '-n', 'storage', '-n', 'supabase_migrations', ...SKIP.flatMap((t) => ['-T', t]), '-f', join(work, 'database.dump')], { env, timeout: 12 * MINUTE }); }, 3);
    // A copy that stalled leaves its session open on the live database; close it.
    try { ask(`select json_agg(pg_terminate_backend(pid)) from pg_stat_activity where usename='${env.PGUSER.split('.')[0].replace(/\W/g, '')}' and pid<>pg_backend_pid() and state='idle in transaction' and state_change<now()-interval '3 minutes'`); } catch { /* the database ends it by itself later */ }
    // Everything the dump should hold must be listed in it with its rows.
    const list = run(tool('pg_restore'), ['--list', join(work, 'database.dump')]), held = new Set([...list.matchAll(/ TABLE DATA (\S+) (\S+) /g)].map((m) => m[1] + '.' + m[2])), missing = names.filter((t) => !held.has(t));
    if (missing.length || names.length < 60) throw Error('the copy is incomplete: ' + (missing.slice(0, 5).join(', ') || names.length + ' tables'));
    let files = 0;
    for (const b of buckets) {
      if (!/^[a-z0-9-]+$/.test(b.id)) throw Error('unexpected storage area name'); if (!b.files) continue;
      files += again('Copying files', () => {
        rmSync(join(work, 'files', b.id), { recursive: true, force: true }); // The CLI takes "C:" for a web address, so it is given a path relative to the working folder.
        supabase(`--workdir "${ROOT}" --experimental storage cp -r --linked -j 4 "ss:///${b.id}" files`, { cwd: work });
        const got = count(join(work, 'files', b.id)); if (got < b.files) throw Error(`only ${got} of ${b.files} files were copied from ${b.id}`); return got;
      });
    }
    const at = new Date(), two = (n) => String(n).padStart(2, '0'), name = `ah-consult-${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}_${two(at.getHours())}${two(at.getMinutes())}.ahcb`;
    writeFileSync(join(work, 'about.json'), JSON.stringify({ made_at: at.toISOString(), tables: names.length, files }));
    run(TAR, ['-cf', 'all.tar', 'database.dump', 'roles.json', 'about.json', 'files'], { cwd: work });
    await lock(join(work, 'all.tar'), join(work, name)); await unlock(join(work, name), join(work, 'check.tar'));
    if (!readFileSync(join(work, 'all.tar')).equals(readFileSync(join(work, 'check.tar')))) throw Error('the encrypted copy does not open to the same contents');
    renameSync(join(work, name), join(DIR, name));
    const size = statSync(join(DIR, name)).size; say(`OK      ${name}: ${names.length} tables, ${files} uploaded files, ${(size / 1048576).toFixed(1)} MB`);
    let tested = false; if (process.argv.includes('--test') || at.getDay() === 0) tested = await proof(name);
    tidy();
    // Reported through Supabase's own interface: a second database login right after the first is often refused.
    try {
      writeFileSync(join(work, 'report.sql'), `select public.backup_recorded(${names.length}, ${files}, ${size}, ${tested})`);
      again('Telling System health', () => supabase(`--workdir "${ROOT}" db query --linked -f "${join(work, 'report.sql')}" -o json`, { timeout: MINUTE }));
    } catch (e) { say('NOTE    the backup is safe, but System health could not be told: ' + e.message); }
  } catch (e) { throw clean(secret, e); } finally { rmSync(work, { recursive: true, force: true }); }
}
function tidy() {
  const all = readdirSync(DIR).filter((f) => NAME.test(f)).sort(), keep = new Set(all.slice(-DAILY)), months = new Map();
  for (const f of all) { const m = NAME.exec(f)[1]; if (!months.has(m)) months.set(m, f); } [...months.values()].slice(-MONTHLY).forEach((f) => keep.add(f));
  for (const f of all) if (!keep.has(f)) { rmSync(join(DIR, f)); say('REMOVED ' + f + ' (older than the backups that are kept)'); }
}

/* ---------- prove: restore into a throwaway database on this computer ---------- */
const freePort = () => new Promise((ok) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
async function proof(name) {
  const box = join(tmpdir(), 'ahc-restore-' + randomBytes(4).toString('hex')), data = join(box, 'db'); let started = false; const begin = Date.now();
  try {
    await open(join(DIR, name), join(box, 'copy')); const pass = randomBytes(18).toString('hex'), port = await freePort(); writeFileSync(join(box, 'pw'), pass, { mode: 0o600 });
    run(tool('initdb'), ['-D', data, '-U', 'postgres', '-A', 'scram-sha-256', '--pwfile', join(box, 'pw'), '-E', 'UTF8', '--locale', 'C', '-N']);
    // Started without waiting on its output: the server keeps those handles open.
    spawn(tool('pg_ctl'), ['-D', data, '-l', join(box, 'log'), '-o', `-p ${port} -c listen_addresses=127.0.0.1 -c fsync=off`, 'start'], { stdio: 'ignore', windowsHide: true }).unref(); started = true;
    const env = { ...process.env, PGHOST: '127.0.0.1', PGPORT: String(port), PGUSER: 'postgres', PGPASSWORD: pass, PGDATABASE: 'postgres', PGSSLMODE: 'disable' };
    const sql = (q) => run(tool('psql'), ['-XqAt', '-v', 'ON_ERROR_STOP=1', '-c', q], { env }).trim();
    for (let i = 0; ; i++) { try { sql('select 1'); break; } catch (e) { if (i > 40) throw e; await new Promise((r) => setTimeout(r, 500)); } }
    const roles = JSON.parse(readFileSync(join(box, 'copy', 'roles.json'), 'utf8')).filter((r) => r !== 'postgres');
    sql(roles.map((r) => `create role "${r.replace(/"/g, '""')}"`).join(';') + ';create schema extensions;create extension pgcrypto schema extensions;create extension "uuid-ossp" schema extensions;drop schema public');
    run(tool('pg_restore'), ['--exit-on-error', '-d', 'postgres', join(box, 'copy', 'database.dump')], { env });
    const about = JSON.parse(readFileSync(join(box, 'copy', 'about.json'), 'utf8'));
    const got = JSON.parse(sql("select json_build_object('tables',(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where c.relkind='r' and n.nspname in ('public','auth','storage','supabase_migrations')),'accounts',(select count(*) from auth.users),'applications',(select count(*) from public.applications),'courses',(select count(*) from public.courses),'rules',(select count(*) from pg_policies where schemaname='public'),'functions',(select count(*) from pg_proc where pronamespace='public'::regnamespace),'files',(select count(*) from storage.objects))"));
    if (got.tables !== about.tables || !got.accounts || !got.courses || got.rules < 50 || got.functions < 100 || got.files > count(join(box, 'copy', 'files'))) throw Error('the restored copy is incomplete: ' + JSON.stringify(got));
    say(`TESTED  ${name} was restored in ${Math.round((Date.now() - begin) / 1000)} s: ${got.tables} tables, ${got.accounts} accounts, ${got.applications} applications, ${got.courses} courses, ${got.functions} functions, ${got.rules} access rules, ${got.files} files`); return true;
  } finally {
    if (started) spawnSync(tool('pg_ctl'), ['-D', data, '-m', 'immediate', '-w', 'stop'], { windowsHide: true, stdio: 'ignore' });
    rmSync(box, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
  }
}

/** Sign-in to the live project is sometimes refused for minutes at a time. The whole backup then starts again with a new login: after 5 minutes, and once more after 10. The Windows task stops at one hour, so no new start is made after 35 minutes. */
async function steady(waits = (process.env.AHC_BACKUP_WAITS || '5,10').split(',').map(Number)) {
  const begin = Date.now();
  for (let i = 0; ; i++) {
    try { return await backup(); } catch (e) {
      if (i >= waits.length || Date.now() - begin + waits[i] * MINUTE > 35 * MINUTE) throw e;
      say(`RETRY   ${e.message.slice(0, 200)} - starting again in ${waits[i]} minutes`); await new Promise((ok) => setTimeout(ok, waits[i] * MINUTE));
    }
  }
}

const [, , what, a, b] = process.argv;
try {
  if (what === 'unlock') { if (!a || !b || existsSync(b)) throw Error('use: unlock <backup file> <a new folder>'); await open(resolve(a), resolve(b)); console.log('Opened in ' + resolve(b) + '. It holds personal data: delete the folder when you have finished.'); }
  else if (what === 'test') { const n = existsSync(DIR) && newest(); if (!n) throw Error('there is no backup to test yet'); await proof(n); }
  else if (!what || what === '--test') await steady();
  else throw Error('unknown command: ' + what);
} catch (e) { say('FAILED  ' + e.message); process.exit(1); }
