# Production master plan

**Assessed:** 13 December 2026, source V19.2 (commit `1b6430a`). **Reviewed again:** 27 December 2026, source V20.28.

**Overall progress to production launch: about 82%** (61% on 13 December). The figure is an estimate, worked out below.

The building work is nearly finished. Most of what remains needs the owner: accounts, decisions, content and one rehearsal
with real staff. The "To do" lists further down are the original plan; the table here is the current state.

## What is left before launch

**Must be done first**

| # | Item | Who | State on 27 December 2026 |
| --- | --- | --- | --- |
| 1 | A real payment method | Owner | The only method switched on is "Manual Bank Test", in test mode. Set the real bank account, or the payment provider, in Payment Methods |
| 2 | Finish the owner steps in `SECURITY.md` | Owner | See that file |
| 3 | A verified email sender (SMTP) | Owner | Not set up. Emails older than a week are now held (V20.28): cancel or send them in Settings › Communications & AI, then set up the sender |
| 4 | Keep the backup recovery key in a password manager and a copy of a backup away from this computer | Owner | See the runbook |
| 5 | Legal approval of the privacy notice, and the record-keeping periods | Owner | Rules are built and switched off until the periods are approved |
| 6 | Correct office address, project photos, course fees and dates | Owner | 10 gallery photos and 1 open intake are live; the rest is waiting |

**Then**

| # | Item | Who |
| --- | --- | --- |
| 7 | A practice copy of the system (second Supabase project) with invented records | Owner approves, then code |
| 8 | A rehearsal by two or three staff: apply, pay, admit, teach, examine, approve and publish a result | Owner and staff |
| 9 | Card payments tested in the provider's sandbox | Owner gives the details, then code |
| 10 | Staff training with the illustrated manual (refreshed for V20.29, `docs/manual/`) | Owner |
| 11 | Give someone the Exam Officer role, or keep approval with the Academic Coordinator | Owner |

**Optional, no effect on launch:** upgrade the Excel reader (`read-excel-file` 5 to 9; looked at on 27 December and postponed: version 9 had ten fix releases that month, and version 5 has no known faults), keep brand colours in one stylesheet,
remove `'unsafe-inline'` from the style policy, remove old web address redirects after six months.
Staff two-factor sign-in stays optional by the owner's decision, so item 3 of Phase 2 will not be done.

## How the percentage is calculated

Each phase has a weight (its share of the total effort to launch) and a completion
estimate based on what exists in the repository and the live Supabase project. The
overall figure is the weighted sum. Items marked **owner** need decisions, accounts or
access that code cannot provide; they still count towards the phase.

| # | Phase | Weight | Done | Contributes |
| --- | --- | --- | --- | --- |
| 0 | Product features (build) | 30% | 98% | 29.4 |
| 1 | Usability and navigation | 10% | 98% | 9.8 |
| 2 | Security hardening | 15% | 85% | 12.8 |
| 3 | Code health and maintainability | 8% | 70% | 5.6 |
| 4 | Automated testing and quality gates | 10% | 95% | 9.5 |
| 5 | Staging rehearsal and integrations | 10% | 35% | 3.5 |
| 6 | Operations, monitoring and recovery | 7% | 90% | 6.3 |
| 7 | Privacy, policy and compliance | 5% | 70% | 3.5 |
| 8 | Launch, training and handover | 5% | 40% | 2.0 |
| | **Total** | **100%** | | **≈ 82%** |

## Phase 0: Product features (95% on 13 December, done)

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

## Phase 1: Usability and navigation (95% on 13 December, done)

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

## Phase 2: Security hardening (65% on 13 December)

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

## Phase 3: Code health and maintainability (30% on 13 December)

To do:
1. Split `admin-dashboard.js` (about 190 KB) into modules, one area at a time.
2. Merge the leftover `*-inline-N.css` files into their page stylesheets.
3. Keep brand colours and spacing only in `ah-design-system.css`.
4. Archive old release notes; remove legacy redirects after six months of logs.

## Phase 4: Automated testing and quality gates (40% on 13 December)

Done: 59 unit test files, 27 SQL test suites (226 checks pass), security-posture SQL,
static checks, Deno checks, 41 validation checks, one browser smoke test.

To do:
1. Playwright journeys on a synthetic local Supabase: apply and pay, approve, student
   sign-in, tutor marking, exam sitting, document verification.
2. Visual baselines at three screen widths (phone, tablet, laptop).
3. Accessibility checks (axe) and Lighthouse performance budgets in CI.

## Phase 5: Staging rehearsal and integrations (25% on 13 December)

To do:
1. **Owner:** a separate staging Supabase project and Vercel preview with synthetic data.
2. Run the V19.0, V19.1 and V19.2 deployment checklists end to end on staging.
3. Verify the payment provider in its sandbox (Upperlink response fields, webhooks,
   refunds and reconciliation).
4. **Owner:** verified SMTP sender and email confirmation on the hosted project.
5. WhatsApp and email communications tested with real templates.

## Phase 6: Operations, monitoring and recovery (35% on 13 December)

Done: runbook, incident response guide, system health page, audit trail, outbox workers,
capacity review.

To do:
1. Request IDs carried through logs; alerts for failed payments, failed workers and
   function errors.
2. A tested backup and restore drill (point-in-time recovery), with the time it took.
3. Uptime checks for the public site, Exam Portal and payment webhook.

## Phase 7: Privacy, policy and compliance (30% on 13 December)

To do (mostly **owner** decisions, implemented in code afterwards):
1. Written records retention schedule (applications, exam submissions, careers data).
2. Self-service data export for students and applicants, with identity checks.
3. Approve an AI provider under data-processing terms before switching AI features on.
4. Update the privacy policy for exam recordings, submissions and retention.

## Phase 8: Launch, training and handover (10% on 13 December)

To do:
1. Production domain, DNS and email records checked; production configuration generated.
2. Short role guides (admin, registrar, finance, tutor, student) with screenshots.
3. Staff training session and a two-week support period after launch.
4. Go-live checklist and sign-off.

## Order of work

Next: items 1 to 6 of "What is left before launch".

Original order: Phase 1 → Phase 2 → Phase 4 → Phase 3 → Phase 5 → Phase 6 → Phase 7 → Phase 8.
Usability comes first at the owner's request. Security follows because it carries the
highest risk, and tests before refactoring so the refactor is protected.
