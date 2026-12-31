# Runbook

## Before every release
```
python3 scripts/validate.py                                   # static gate (secrets, links, headers, JS syntax)
npm run audit:production                                      # high/critical production dependency gate
cd supabase/functions && deno test --no-check _shared/        # payment parsing and guard unit tests
for d in */; do deno check ${d}index.ts; done                 # type-check (skip _shared)
DATABASE_URL=postgres:///hub_test ./scripts/test-sql.sh       # wipes a LOCAL scratch database, applies every numbered migration, runs all SQL tests
npm ci && npm run check                                        # release gate + undefined-name lint + all frontend unit/DOM tests
node tests/browser/homepage.browser.mjs                        # optional: real Chromium at 3 screen sizes (see docs/HOMEPAGE.md)
```
`test-sql.sh` refuses hosted Supabase URLs. On a plain Postgres install, run `tests/sql/ci_extension_stubs.sh` once first (stubs for pg_cron and pg_net). CI does all of this on every push.

## Deploying
1. Merge to `main` (CI green). Vercel deploys the frontend automatically.
2. New migrations: `supabase db push` after reviewing the SQL. **Never edit an applied migration;** add a new numbered file.
3. Functions: `./scripts/deploy-functions.sh`.

## Real-step tests and picture comparison (V20.7)
- `tests/stack/journey.mjs` needs a local Supabase (`npx supabase@2.119.0 start`, about 3 GB of free memory) and refuses any other address. CI runs it on every push (job "Real steps").
- The CI job "Which portal pages look different" keeps before-and-after pictures for 14 days: open the run on GitHub and download **changed-pictures**. A difference is often intended, so it never fails the run.

## Rebuilding vendored assets
`npm ci && npm run build` regenerates `frontend/vendor/*`. CI fails if the committed files differ from a clean build.

## Incident quick reference
| Symptom | First checks |
|---|---|
| Student paid but still "pending" | Admin Dashboard > Payments > Verify; provider dashboard; function logs for `payment-webhook` / `upperlink-webhook`. |
| Browser CORS errors | `ALLOWED_ORIGINS` includes the exact Vercel origin (scheme + host, no trailing slash). |
| Staff locked out of registering | Rate limit: 10 attempts per IP per hour. Clear with `delete from rate_limits where key like 'adminreg:%'` (service role). |
| "Urgent system alert" on Home, or an email that "Watch the live site" failed | Admin Dashboard > Settings > System health. Each alert says what is wrong and opens the page that fixes it. For a site that does not open: Vercel status, then Supabase status. |
| "Emails are not going out" | Settings > Communications & AI settings > Email sender shows the reason. With Gmail, a changed Google password cancels app passwords: make a new one, then press Change and Test and save. Emails are kept meanwhile and tried again every 15 minutes. |
| Forgotten-password emails do not arrive | The email sender must be On. In Supabase, Authentication > Hooks > Send Email must point to `https://<project>.supabase.co/functions/v1/auth-email`, and its secret must equal the function secret `AUTH_EMAIL_HOOK_SECRET`. Set the secret first, then turn the hook on. Authentication > URL Configuration must hold the live address as Site URL and `https://<site>/**` under Redirect URLs. |
| Suspected key leak | Rotate per SECURITY.md, redeploy functions, review `audit_log`. |

## Failure alerts and the outside watch (V20.6)
- `system_alert_scan()` runs every 5 minutes (pg_cron job `system-alert-scan`) and keeps one open alert per problem: payments not applied, failing payments, unchecked payment claims, server errors, messages not sent, failed documents, failing scheduled jobs, no open intake. Alerts close by themselves.
- `.github/workflows/watch.yml` opens the live site every half hour. A failed run makes GitHub email the owner: at most every 6 hours for the site and every 24 hours for an urgent alert nobody has marked "I am looking into it". GitHub switches scheduled workflows off after 60 days without activity in the repository; switch it on again under Actions.
- Server functions report crashes through `log_function_error` (function name and error type only; kept 30 days).

## Record-keeping rules (V20.6)
Admin Dashboard > Settings > Record keeping. All rules start switched off. `retention_run()` runs nightly at 01:20 UTC (job `retention-run`) for rules that are on. Photos of cleared applications wait in `file_cleanup_queue` until an administrator presses "Remove now" on that page.

## Backup and restore
- **Practice:** `scripts/backup-drill.sh` backs up a scratch database of invented records, restores it and compares every table, function, access rule, trigger and constraint. CI runs it on every push. It shows that this database can be restored; it does not back up the live project.
- **Live backups (V20.11):** the owner's computer makes one every day at 13:00, or as soon as it is next on. Each is a single encrypted file in `AH Consult Backups` in the owner's Windows user folder, holding the whole database (sign-in accounts included) and every uploaded file. The last 14 are kept, plus the first of each month for a year. `backup-log.txt` in that folder records each run. Supabase's own daily backups need a paid plan.
- **If one fails (V20.28):** it starts again by itself with a new login after 5 minutes, and once more after 10 (`RETRY` in `backup-log.txt`). `FAILED` means that all three were refused.
- **Make one now:** `node scripts/live-backup.mjs`. Add `--test` to also restore it into a throwaway local database and compare; this also happens by itself every Sunday. `node scripts/live-backup.mjs test` tests the newest one.
- **Schedule:** `powershell -ExecutionPolicy Bypass -File scripts\schedule-backup.ps1` turns it on (`-At 18:00` for another time, `-Off` to stop).
- **Recovery key:** `.ah-consult-backup\recovery-key.txt` in the Windows user folder. Without it no backup can be opened, so a copy must be kept in a password manager. Never put it in this repository or beside a copied backup.
- **Warning:** Admin Dashboard > Settings > System health shows the last backup and warns after 3 days without one. After 7 days the alert is urgent and GitHub emails the owner.
- **Download from the portal (V20.29):** Admin Dashboard > Settings > **Backups** > **Download backup**. One `.ahbackup` file, locked with a password the administrator chooses. It holds every row of the database, the sign-in accounts without their passwords, and every uploaded file. Not contained: passwords, keys of outside services (payment, WhatsApp, AI) and staff sign-up codes. With the weekly reminder on, System health warns after 8 days without a backup and calls it urgent after 14.
- **Restore a downloaded backup into a new Supabase project:** apply every migration and sign nobody up. Then `node scripts/portal-backup.mjs open <file.ahbackup> <new folder>`, run `psql "<new project address>" -f <folder>/restore.sql` (it refuses a project that is in use), set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` of the new project and run `node scripts/portal-backup.mjs files <folder>`. Enter the provider keys again in the Admin Dashboard, ask everyone to use "Forgot password", and delete the folder. CI rehearses this on every push.
- **A second place:** one computer is one point of failure. Copy the newest `.ahcb` file to a USB drive or cloud folder now and then; it is encrypted.
- **Restore into a new Supabase project:** apply every migration, then `node scripts/live-backup.mjs unlock <file.ahcb> <new folder>`. Load the rows with `pg_restore --data-only --disable-triggers -n auth -n public -n storage -d <new project address> database.dump` after emptying the rows the migrations added, upload `files/` with `supabase storage cp -r`, then delete the opened folder. Not contained: server function secrets, provider keys held in Vault and scheduled jobs (the migrations create those again). Practise on a separate project first; restoring onto a new Supabase project has not been rehearsed yet, only onto a local database.

## Migration history note
Migrations 021 and 022 contain consolidated repair logic for earlier drift. Always start new environments from 001 and apply all files in order; do not replay individual old migrations on an existing database.

## Local frontend testing

The checked-in `frontend/js/config.js` is inert and does not point at a live project. For an interactive local preview, generate a temporary configuration from a separate staging project:

```powershell
$env:AHCT_STAGING_URL = 'https://YOUR_STAGING_PROJECT.supabase.co'
$env:AHCT_STAGING_ANON_KEY = 'YOUR_STAGING_ANON_KEY'
npm run configure:frontend
```

Do not commit the generated file. Restore the inert configuration before making a review commit, and never use production records in local or browser tests.

## Checks before pushing, and package updates

- Run `npm run check` before every push. After changing a migration or a file in `tests/sql/`, also run `npm run test:sql` (needs Docker, about one minute). It runs the same database checks as GitHub in a throw-away container and touches no Supabase project.
- If a migration uses a Supabase table or column that is missing from `tests/sql/supabase_stub.sql`, add it there in the same commit.
- Dependabot opens one grouped pull request a month for small tool updates, and separate ones for security fixes. It leaves major versions, and the packages compiled into `frontend/vendor` (`@supabase/supabase-js`, `read-excel-file`, `fflate`, `esbuild`), to be upgraded by hand: install the new version, run `npm run build`, test, and commit `frontend/vendor` with the package files.
