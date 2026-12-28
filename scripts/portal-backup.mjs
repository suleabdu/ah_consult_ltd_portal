#!/usr/bin/env node
/**
 * Opens a backup downloaded from System health (V20.29) and prepares it for a new, empty system.
 *
 *   node scripts/portal-backup.mjs check <file.ahbackup>                 is it complete, and what does it hold?
 *   node scripts/portal-backup.mjs open  <file.ahbackup> <new folder>    writes restore.sql, files/ and files.json
 *   node scripts/portal-backup.mjs files <folder>                        uploads files/ (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY of the NEW project)
 *
 * restore.sql is for a new project where every migration has been applied and nobody has signed up. It refuses to run
 * anywhere else. The steps are in docs/RUNBOOK.md. The file password is asked for, never shown (or AHC_BACKUP_PASSWORD).
 * Not in a backup: passwords (people use "Forgot password"), keys of outside services, and staff sign-up codes.
 */
import { closeSync, existsSync, mkdirSync, openAsBlob, openSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';
import '../frontend/js/backup-file.js';

const tag = '$ahb$', quote = (s) => { if (s.includes(tag)) throw Error('unexpected text in the backup'); return tag + s + tag; };
const TOP = `-- Made by scripts/portal-backup.mjs. Holds personal data: delete it when the restore is finished.
\\set ON_ERROR_STOP on
begin;
do $$ begin
  if exists (select 1 from auth.users) or exists (select 1 from public.applications) then raise exception 'This system already has accounts or applications. Restore only into a new, empty project.'; end if;
end $$;
set local session_replication_role = replica; -- rows go in exactly as they were; nothing is sent or recalculated
do $$ begin execute (select 'truncate ' || string_agg(format('public.%I', relname), ', ') || ' cascade' from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'); end $$;
create function pg_temp.put(t text, d text) returns void language plpgsql as $f$
declare rows jsonb := ('[' || replace(d, E'\\n', ',') || ']')::jsonb; cols text; extra text;
begin
  select string_agg(k, ', ') into extra from jsonb_object_keys(rows->0) k where not exists (select 1 from pg_attribute where attrelid = t::regclass and attname = k and attnum > 0 and not attisdropped);
  if extra is not null then raise exception '% has no column %. Apply every migration first.', t, extra; end if;
  select string_agg(quote_ident(attname), ', ' order by attnum) into cols from pg_attribute where attrelid = t::regclass and attnum > 0 and not attisdropped and attgenerated = '' and rows->0 ? attname;
  execute format('insert into %s(%s) overriding system value select %s from jsonb_populate_recordset(null::%s, $1)', t, cols, cols, t) using rows;
end $f$;
`;
const BOTTOM = `-- Supabase sign-in expects these to be empty text, not missing.
do $$ declare c text; begin for c in select attname from pg_attribute where attrelid = 'auth.users'::regclass and attname in ('confirmation_token','recovery_token','email_change_token_new','email_change','email_change_token_current','phone_change','phone_change_token','reauthentication_token') and not attisdropped loop
  execute format('update auth.users set %1$I = '''' where %1$I is null', c); end loop; end $$;
commit;
`;

async function password() {
  if (process.env.AHC_BACKUP_PASSWORD) return process.env.AHC_BACKUP_PASSWORD;
  if (!process.stdin.isTTY) throw Error('run this in a terminal, or set AHC_BACKUP_PASSWORD');
  process.stdout.write('File password (not shown): '); process.stdin.setRawMode(true); process.stdin.setEncoding('utf8');
  return new Promise((ok, no) => { let s = ''; process.stdin.on('data', (d) => { for (const ch of d) { if (ch === '\r' || ch === '\n') { process.stdin.setRawMode(false); process.stdin.pause(); process.stdout.write('\n'); return ok(s); } if (ch === '\u0003') return no(Error('stopped')); s = ch === '\u0008' || ch === '\u007f' ? s.slice(0, -1) : s + ch; } }); });
}
const describe = (r) => { const n = {}; for (const c of r.start.chunks) n[c.table] = (n[c.table] || 0) + c.rows; return `Made ${r.start.made_at} by ${r.start.by}, database version ${r.start.version || '-'}: ${Object.keys(n).length} tables with rows, ${n['auth.users'] || 0} accounts, ${n['public.applications'] || 0} applications, ${n['public.payments'] || 0} payments, ${r.files} uploaded files${r.end.missing.length ? `, ${r.end.missing.length} could not be read when it was made` : ''}.`; };

async function open(file, folder) {
  mkdirSync(join(folder, 'files'), { recursive: true, mode: 0o700 }); const sql = openSync(join(folder, 'restore.sql'), 'w', 0o600), list = [], text = new TextDecoder(); let start;
  try {
    writeSync(sql, TOP);
    const r = await globalThis.AHBackupFile.read(await openAsBlob(file), await password(), (h, body) => {
      if (h.kind === 'start') start = h;
      if (h.kind === 'rows') { if (!/^(public|auth)\.[a-z0-9_]+$/.test(h.table)) throw Error('unexpected table name'); writeSync(sql, `select pg_temp.put('${h.table}', ${quote(text.decode(body))});\n`); }
      // Files are numbered, so a name can never lead outside the folder.
      if (h.kind === 'file') { const as = String(list.length + 1).padStart(6, '0'); writeFileSync(join(folder, 'files', as), body, { mode: 0o600 }); list.push({ as, bucket: h.bucket, name: h.name, type: h.type }); }
    });
    for (const [s, v] of Object.entries(start.sequences)) { if (!/^\w+$/.test(s) || !/^\d+$/.test(String(v))) throw Error('unexpected counter'); writeSync(sql, `select setval('public.${s}', ${v});\n`); }
    writeSync(sql, BOTTOM); writeFileSync(join(folder, 'files.json'), JSON.stringify(list, null, 1), { mode: 0o600 }); return r;
  } finally { closeSync(sql); }
}
async function upload(folder) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY; if (!url || !key) throw Error('set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY of the new project first');
  const list = JSON.parse(readFileSync(join(folder, 'files.json'), 'utf8')); let n = 0;
  for (const f of list) {
    const r = await fetch(`${url}/storage/v1/object/${encodeURIComponent(f.bucket)}/${f.name.split('/').map(encodeURIComponent).join('/')}`, { method: 'POST', headers: { authorization: `Bearer ${key}`, apikey: key, 'x-upsert': 'true', 'content-type': f.type || 'application/octet-stream' }, body: readFileSync(join(folder, 'files', f.as)) });
    if (!r.ok) throw Error(`${f.bucket}/${f.name}: ${(await r.text()).slice(0, 200)}`); n++;
  }
  return n;
}

const [, , what, a, b] = process.argv;
try {
  if (what === 'check' && a) console.log('Complete. ' + describe(await globalThis.AHBackupFile.read(await openAsBlob(resolve(a)), await password())));
  else if (what === 'open' && a && b) { if (existsSync(b)) throw Error('choose a new folder'); console.log(describe(await open(resolve(a), resolve(b))) + `\nOpened in ${resolve(b)}. It holds personal data: delete the folder when you have finished.`); }
  else if (what === 'files' && a) console.log(`${await upload(resolve(a))} files uploaded.`);
  else throw Error('use: check <file> | open <file> <new folder> | files <folder>');
} catch (e) { console.error('FAILED  ' + e.message); process.exit(1); }
