# Performance, concurrency and idempotency

Target: **5,000 people using the portal at the same time**. The busiest realistic case is a large exam sitting: every candidate autosaves every few seconds and sends occasional supervision events.

## How the design carries the load

| Layer | What handles concurrency |
| --- | --- |
| Static pages, CSS and JS | Served by Vercel's CDN. Versioned assets (`?v=`) are cached for a year (`immutable`), so repeat visits download almost nothing. |
| Edge Functions | Stateless Deno isolates that Supabase scales horizontally. They never hold sessions in memory. |
| Database access | Edge Functions go through PostgREST, which pools connections, so 5,000 users do not need 5,000 database connections. |
| Exam hot paths | One row lock per attempt (`select … for update` on the attempt's own row), so candidates never wait for each other. Look-ups use the unique `session_hash` and `(email, lower(candidate_ref))` indexes. |
| Update-heavy tables | `portal_exam_attempts` (fillfactor 80) and `rate_limits` (fillfactor 70) leave room on each page so autosaves and limit counters are HOT updates with no index rewrites (migration 078). |
| Rate limits | One upsert per check. Clean-up runs in batches of 500 with `skip locked`, so it never blocks a request (migration 078). |

## Idempotency: retries never double-count

| Operation | Guarantee |
| --- | --- |
| Exam autosave | Each save carries an increasing sequence number. A late or repeated older save is acknowledged but never overwrites newer answers. |
| Supervision events | Each event carries an id. A retried request with the same id is counted once, so a network retry can never add a warning or submit an exam early. |
| Exam submit | Submitting twice is harmless: the second call sees the attempt is already submitted, and the page shows the submitted state. |
| Exam start | One attempt per candidate (unique constraint). Signing in again resumes the same attempt and ends the old session. |
| Applications and payments | `create-application` takes an idempotency key (body or `Idempotency-Key` header); a repeat returns the same application and payment attempt instead of creating another. Payment status is verified server-side by the provider callback and verify functions. |
| Account creation | The email address is unique in Supabase Auth; a repeated request returns "already exists" (409) and creates nothing. |

## Limits that matter at 5,000 users

- **Shared networks.** Exam centres and schools put many candidates behind one public IP address. The Exam Portal allows 1,500 sign-ins per IP every 15 minutes (`EXAM_LOGIN_IP_LIMIT` can change this). The per-email limit of 20 per 15 minutes is what stops ID guessing.
- **Supabase plan and compute size.** 5,000 active candidates autosaving every 10–20 seconds is roughly 250–500 requests per second at peak. Use at least a **Small** compute add-on, ideally **Medium**, for large sittings, and confirm the plan's Edge Function invocation quota. Check *Reports → Database* during a rehearsal.
- **Exam uploads.** Uploads go to Supabase Storage (up to 25 MB each). Stagger upload-heavy exams, or set a smaller limit in the exam, if thousands of candidates will upload at the same moment.

## Proving it before a real sitting

The repository can show the design is sound. Only a rehearsal on staging can show your hosting plan carries 5,000 users.

1. Create a staging Supabase project and Vercel preview with synthetic data, and get written approval from both providers for a load test.
2. Follow `tests/load/exam-5000-concurrency.js`. Run it with `PEAK=1000` first, then `PEAK=5000`.
3. Pass criteria are built into the script:
   - fewer than 1% failed saves;
   - autosave p95 under 800 ms and sign-in p95 under 1.5 s;
   - no warning ever counted twice.
4. Also run `tests/load/staging-read-only.js` for the public pages.
5. Record the results and the compute size used in your release evidence.

## How the portals open quickly (V20.23)

- `scripts/combine-pages.mjs` joins the styles and scripts of each portal page when Vercel publishes `frontend/`. The order never changes, `js/config.js` stays on its own, and the original files stay available. If the step fails, Vercel keeps the site that is already live.
- To see the joined site on a computer: `node scripts/combine-pages.mjs frontend dist`, then serve `dist`.
- A script written as `<script type="text/x-later" data-later="name" src="…">` loads only after `AHLater("name")`.
- Limits are in `tests/unit/v20_23_speed.test.mjs` (files and kilobytes) and `tests/browser/portals.browser.mjs` (server requests). Raise one only on purpose.
- Browser tests open the joined site; `JOINED=0` opens the source files.

## What keeps the portals quick (V20.46)

- **Saved copies first.** `AHOfflineCache.prefer(true)` before a dashboard's first questions, `prefer(false)` once it is drawn, then `renew(load)`: it waits for the real answers already on their way and runs the load with exactly those. A read-only function belongs in `READS` in `js/offline-cache.js`; any other request counts as a change and ends the use of earlier copies.
- **Access rules.** In a policy write `(select auth.uid())`, `(select can_read('x'))`, `(select is_admin())`. Without the `select` the function runs once for every row. `tests/sql/v20_46_speed_regression.sql` fails when one is missed.
- **File addresses.** When the site is published, every style, script and picture in a page gets `?v=` and a fingerprint of its contents. Only those addresses are kept for a year (`vercel.json`, `sw.js`). `js/config.js` never is.
- **The password comparison** (`student_password_is_id`) is slow on purpose: ask it once, and never make the first screen wait for it.
