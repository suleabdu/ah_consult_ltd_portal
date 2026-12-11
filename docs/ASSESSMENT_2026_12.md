# End-to-end assessment: December 2026

This is a review of the whole repository (frontend, Supabase database and Edge Functions, tests, scripts and documentation), carried out while V19.0 was being implemented. Each item is graded by impact and lists a change that keeps the current behaviour working. Items marked **Done in V19.0** are already fixed in this release.

## 1. Fix or update now (security and correctness)

| # | Finding | Recommendation |
| --- | --- | --- |
| 1 | `student_id_reservations` had row-level security switched off, and anonymous callers could run several SECURITY DEFINER trigger functions directly. | **Done in V19.0** (migration 076). Keep `tests/sql/security_posture.sql` in CI so this cannot come back. |
| 2 | `recruitment_submit_application(uuid,jsonb)` was executable by `anon`, even though guest applications go through the Edge Function. | **Done in V19.0**: the grant is now for signed-in users only. |
| 3 | The release checksum check failed on any machine that had run the Supabase CLI, because it hashed the git-ignored `supabase/.temp`, and there was no tool to regenerate the manifest. | **Done in V19.0**: the validator lists files with `git ls-files`, and `npm run checksums` regenerates the manifest. |
| 4 | Edge Functions accept any origin unless `ALLOWED_ORIGINS` is set. | Set the `ALLOWED_ORIGINS` secret on the project to the production and staging domains. |
| 5 | `recruitment-ai-evidence` reads its own `OPENAI_API_KEY` environment variable, separate from the new AI settings. | Move it onto the Vault-backed AI settings (`ai_assist_runtime`). One key and one switch, managed by the super admin, with usage visible in one place. |
| 6 | `CLAUDE.md` and README described "nineteen functions and fifty migrations" (actually 25 and 76). | **Done in V19.0**. |

## 2. Change or move (maintainability)

| # | Finding | Recommendation |
| --- | --- | --- |
| 7 | `frontend/js/pages/admin-dashboard.js` is about 190 KB, with very long single-line views. It is hard to review, and every change touches one file. | Split it by module, following the pattern `exam-manager.js`, `role-duties.js` and `ai-assistant-settings.js` already use (`mount({root, sb, toast})`). Move one view at a time, starting with Integrations, Finance and Courses. |
| 8 | There are eight `*-inline-N.css` files (five for `apply.html`) left over from moving inline styles out of the pages. | Merge them into `apply.css` and the page stylesheets. Each page's look stays the same, with fewer requests. |
| 9 | Brand colours and spacing are declared in `portal.css`, `admin-dashboard-inline-1.css` and `ah-design-system.css`. | Keep the variables only in `ah-design-system.css` and let the other files use them. This also simplifies dark mode, which `appearance.css` now has to override in three places. |
| 10 | There are two exam systems: the original in-portal course exams (`exams` table) and the new Exam Portal (`portal_exam_*`). | Keep both for now; they are labelled "Course exams (in portal)" and "Exam Portal (/exams)" in the Tutor Portal. Once tutors have moved over, make the Exam Portal the single exam tool and archive the old `exams` view. Do not drop the old table; it holds historic results. |
| 11 | Every page loads `ai-suggest.js` (about 14 KB). | This is acceptable; it makes no network request until a field is used. Optionally, drop it from purely marketing pages (`services-*`, `privacy`, `terms`, `404`), which have no forms. |

## 3. Upgrade

| Package | Current | Latest | Note |
| --- | --- | --- | --- |
| `@supabase/supabase-js` (and `vendor/supabase.min.js`) | 2.118 | 2.120 | Minor release; safe. Re-vendor the browser build with the vendored-asset check. |
| `eslint` | 10.14 | 10.17 | Minor release; safe. |
| `jsdom` (tests only) | 25 | 31 | Major release; run the unit tests after upgrading. |
| `read-excel-file` (and its vendored copy) | 5.8 | 9.x | Major release with API changes; upgrade together with the vendored browser build and retest the bulk importers. |
| `fflate` | 0.7.5 | 0.8.4 | Used for the generated templates; safe. |

## 4. Delete or archive (no functional effect)

- `supabase/.temp/` is local CLI state that must never ship. It is git-ignored and now excluded from the manifest. Remove it from any distributed archive.
- Old release notes (`RELEASE_V18_6_*`, `DEPLOY_V18_7_*`) can move to `docs/archive/releases/`, keeping the index in `docs/releases/README.md`.
- Legacy redirects in `vercel.json` for the pre-V18.8 homepage anchors can be removed after about six months of production traffic, once logs show they are unused.
- Remove the throwaway SQL test container (`ahct-sqltest`) after use. It is local only and holds only synthetic data.

## 5. Owner actions that code cannot do

- Run the staging checklist in `docs/releases/DEPLOY_V19_0.md`, and do an accessibility pass on the dark theme and the Exam Portal.
- Choose and approve an AI provider under the organisation's data-processing terms before enabling AI Suggest. Keep **Allow signed-out visitors** off unless the public application form needs it.
- Decide how long exam submissions (in the `exam-submissions` bucket) are kept, and add it to the privacy policy.
