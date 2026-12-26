# Production master plan

**Assessed:** 13 December 2026, source V19.2 (commit `1b6430a`). **Updated:** after Phase 1.
**Later work (V20.0 to V20.22, December 2026):** request references, failure alerts, the outside watch, live backups with a tested
restore, own-data download, the privacy notice update and the illustrated manual are done. Their "To do" lines below are kept as
the original plan; current state and owner actions are in [the V20 plan](UPGRADE_PLAN_V20.md).

**Overall progress to production launch: about 61%** (57% at assessment; 59% once the
full-site check added Phase 1b; 61% after Phase 1b).

The product itself is largely built (about 95% of features). What remains is mostly what
turns a working system into a trusted production service: usability for novice staff,
security hardening, testing, a real staging rehearsal, operations, policy and launch.

The work is split into phases. Each phase is implemented when the owner says
**"continue"**. Percentages are updated in this file at the end of every phase.

## How the percentage is calculated

Each phase has a weight (its share of the total effort to launch) and a completion
estimate based on what exists in the repository and the live Supabase project. The
overall figure is the weighted sum. Items marked **owner** need decisions, accounts or
access that code cannot provide; they still count towards the phase.

| # | Phase | Weight | Done | Contributes |
| --- | --- | --- | --- | --- |
| 0 | Product features (build) | 30% | 95% | 28.5 |
| 1 | Usability and navigation | 10% | 95% | 9.5 |
| 2 | Security hardening | 15% | 65% | 9.8 |
| 3 | Code health and maintainability | 8% | 30% | 2.4 |
| 4 | Automated testing and quality gates | 10% | 40% | 4.0 |
| 5 | Staging rehearsal and integrations | 10% | 25% | 2.5 |
| 6 | Operations, monitoring and recovery | 7% | 35% | 2.5 |
| 7 | Privacy, policy and compliance | 5% | 30% | 1.5 |
| 8 | Launch, training and handover | 5% | 10% | 0.5 |
| | **Total** | **100%** | | **≈ 61%** |

## Phase 0: Product features (95%, done)

Built and deployed:
- Corporate website, Student Hub, careers, verify-a-document page.
- Applications with payment, admissions, admission letters, student IDs, deferrals.
- Internal registration by staff, with approval issuing the ID and the first password.
- Student portal: courses, assignments, exams, results, documents, calendar.
- Tutor portal: students and grades, lectures, assignments, exams, feedback.
- Exam Portal: question bank, candidates, timed sittings, automatic submission and
  closing, open and close control, marking, document preview, retakes, analytics.
- Admin: payments, intakes, courses, tutors, documents and designer, website settings,
  communications and AI settings, reports, audit trail, system health, archives,
  role permissions, Google Sheet read-only copy.
- HR dashboard and careers recruitment.
- 26 Edge Functions and 88 database migrations, applied to the live project.

Remaining (5%): retire the old in-portal course exams in favour of the Exam Portal
(keep history read-only); move `recruitment-ai-evidence` onto the shared AI settings key.

## Phase 1: Usability and navigation (95%, done)

Based on the [UI/UX assessment](UX_ASSESSMENT_2026_12.md).

Done: role-based menus, grouped admin menu, one header design, smart header, mobile
layouts checked at 375px, document preview.

Delivered in Phase 1:
1. Admin menu rearranged: daily work first; 11 system tools in a folded **Settings** group.
   Areas previously hidden from website editors are back in the main menu.
2. Menu labels match page headings; technical words replaced (Start dates, Deferral
   requests, Tutors, Google Sheet copy, Activity log …), also in HR and role permissions.
3. "You are here" trail on admin pages; Back and Forward buttons work; page addresses.
4. **Find a page** in the admin menu.
5. A plain-language purpose line under each admin page heading.
6. **Your tasks today** at the top of Home, with clickable figures.
7. One exam tool for tutors (**Exams**); old course exams kept as history.
8. Readable text and 4.5:1 contrast in light and dark modes (dark mode was broken).
9. One word per thing: Tutor; Home; Job applications in HR.

### Phase 1b: public pages, sign-in pages and student portal (done)

Found by the full-site check in [UX assessment Part 2](UX_ASSESSMENT_2026_12.md#part-2-every-page-public-sign-in-and-portal).

1. **Quick fixes**
   - Make the staff invitation heading visible (currently invisible).
   - Darken the button orange to pass 4.5:1 contrast.
   - Raise small labels to at least 13px and enlarge tap targets.
   - Ship the logo and tab icon with the site instead of using a Google Drive link.
   - Payment page title; a heading on the Exam Portal sign-in screen.
2. **Public navigation**
   - One corporate menu, including on careers.
   - One name for "Apply for training".
   - Application page: logo opens the Student Hub; add Help and Back links.
   - A real "Page not found" page.
   - On phones, a "jump to" row on the Student Hub.
3. **Student portal**
   - Menu names match headings; sentence case.
   - Merge or explain Academic Record and Results.
   - Plain words: "History", "Defer my course".
   - **What to do next** on Home.
   - "You are here" trail in the shared portal shell (also for tutors and HR).
Delivered: all of items 1 to 3, plus two bugs found on the way (the student History page
was missing; the staff invitation heading was invisible), an exam hand-off from the
Student Portal (no retyping of the candidate ID), and the next step placed directly under
the application status.

4. **Owner content** (still open)
   - A real project per service page.
   - Fees, duration and start dates on course cards.
   - Real photos.

Still open, carried into later phases:
- The trail inside the Exam Portal's own screens (exam → Candidates) and in the
  tutor, student and HR portals, which use the shared portal shell.
- Short role guides with screenshots (Phase 8).
- Usability check with two or three real staff members on staging (Phase 5).

## Phase 2: Security hardening (65%)

Done: row-level security on every table, with a CI check; no service keys in the browser;
self-hosted scripts and a strict script policy; webhook signature checks; rate limits;
safe error references; staff two-factor sign-in available on the sign-in screen.

To do:
1. **Owner:** revoke the Google service-account key exposed in the V18.6 archive and rotate
   the other credentials listed in `SECURITY.md`.
2. Set the `ALLOWED_ORIGINS` secret to the production and staging domains (verify; the
   current value could not be read from this account).
3. Enforce two-factor sign-in for staff on the server (AAL2 for privileged actions);
   today staff can skip it.
4. Move the recruitment AI key onto the shared, Vault-backed AI settings.
5. Remove `'unsafe-inline'` from the style policy once visual baselines exist.
6. Upgrade `supabase-js` (2.118 → 2.120) and `read-excel-file` (5 → 9) with re-tests.

## Phase 3: Code health and maintainability (30%)

To do:
1. Split `admin-dashboard.js` (about 190 KB) into modules, one area at a time.
2. Merge the leftover `*-inline-N.css` files into their page stylesheets.
3. Keep brand colours and spacing only in `ah-design-system.css`.
4. Archive old release notes; remove legacy redirects after six months of logs.

## Phase 4: Automated testing and quality gates (40%)

Done: 59 unit test files, 27 SQL test suites (226 checks pass), security-posture SQL,
static checks, Deno checks, 41 validation checks, one browser smoke test.

To do:
1. Playwright journeys on a synthetic local Supabase: apply and pay, approve, student
   sign-in, tutor marking, exam sitting, document verification.
2. Visual baselines at three screen widths (phone, tablet, laptop).
3. Accessibility checks (axe) and Lighthouse performance budgets in CI.

## Phase 5: Staging rehearsal and integrations (25%)

To do:
1. **Owner:** a separate staging Supabase project and Vercel preview with synthetic data.
2. Run the V19.0, V19.1 and V19.2 deployment checklists end to end on staging.
3. Verify the payment provider in its sandbox (Upperlink response fields, webhooks,
   refunds and reconciliation).
4. **Owner:** verified SMTP sender and email confirmation on the hosted project.
5. WhatsApp and email communications tested with real templates.

## Phase 6: Operations, monitoring and recovery (35%)

Done: runbook, incident response guide, system health page, audit trail, outbox workers,
capacity review.

To do:
1. Request IDs carried through logs; alerts for failed payments, failed workers and
   function errors.
2. A tested backup and restore drill (point-in-time recovery), with the time it took.
3. Uptime checks for the public site, Exam Portal and payment webhook.

## Phase 7: Privacy, policy and compliance (30%)

To do (mostly **owner** decisions, implemented in code afterwards):
1. Written records retention schedule (applications, exam submissions, careers data).
2. Self-service data export for students and applicants, with identity checks.
3. Approve an AI provider under data-processing terms before switching AI features on.
4. Update the privacy policy for exam recordings, submissions and retention.

## Phase 8: Launch, training and handover (10%)

To do:
1. Production domain, DNS and email records checked; production configuration generated.
2. Short role guides (admin, registrar, finance, tutor, student) with screenshots.
3. Staff training session and a two-week support period after launch.
4. Go-live checklist and sign-off.

## Order of work

Next: **Phase 2, security hardening.**


Phase 1 → Phase 2 → Phase 4 → Phase 3 → Phase 5 → Phase 6 → Phase 7 → Phase 8.
Usability comes first at the owner's request. Security follows because it carries the
highest risk, and tests before refactoring so the refactor is protected.
