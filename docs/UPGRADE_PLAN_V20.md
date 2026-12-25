# Next big upgrades: V20 plan (December 2026)

This plan follows a full review of the repository, the live site
(https://ahconsultportal.vercel.app), the [production master plan](PRODUCTION_MASTER_PLAN.md)
(about 61% ready for launch), the [December assessment](ASSESSMENT_2026_12.md) and the
[UX assessment](UX_ASSESSMENT_2026_12.md).

## Where the system stands

| Area | State |
| --- | --- |
| Public site and Student Hub | Redesigned (V19.4); clean addresses; phone-first; fast page cache. |
| Admissions, payments, results, documents, Exam Portal | Built and in use (Phase 0, 95%). |
| Usability | Phase 1 and 1b done (95%). |
| Security | 65%. Row-level security everywhere, strict script policy, webhook checks, rate limits. Staff two-factor sign-in is offered and optional (owner decision). Allowed website for server functions set to `https://ahconsultportal.vercel.app` (V20.0). |
| Learning delivery | Courses, lectures, assignments, exams and results exist. There is **no attendance register** and **no course materials library**: tutors cannot record who attended, and students cannot download notes or slides from their portal. |
| Code health | `admin-dashboard.js` is about 210 KB in one file. |
| Testing | 88 unit test files, SQL suites, browser checks of every page, real-step journeys and a picture comparison (V20.7). |
| Operations | Failure alerts, outside watch every half hour, backup practice on every push (V20.6). |

## The upgrades, in order

### V20.0 Security (done)
1. `ALLOWED_ORIGINS` set to the live site.
2. Two-factor sign-in for staff **stays optional** (owner decision, 20 December 2026). A panel shows
   administrators which staff have set up an authenticator app.
3. An administrator can reset a lost authenticator for a staff member (recorded in the audit log).
4. Done in V20.2: the HR evidence review uses the shared AI key and model; the browser `supabase-js` is
   upgraded to 2.120.1.

### V20.1 Learning: attendance register and course materials (done)
Built as described below, with an Excused mark as well (not counted against the student). Migration 092;
screens in `frontend/js/attendance-materials.js`. Still an owner decision: whether attendance should count
towards exam eligibility.

1. **Attendance:** tutors open a lecture and tick present, late or absent for each student;
   students see their attendance percentage per course; admins see a course report and can
   export it. Attendance can be required for exam eligibility later (owner decision).
2. **Course materials:** tutors upload notes, slides and files per course and level; only
   students admitted to that course can download them, from a new **Materials** page in the
   Student Portal.

### V20.2 Quality: tests that protect the next changes (done, V20.7)
Done: `npm run test:portals` opens every page of the Student Portal, Tutor Portal and Admin dashboard
on synthetic data at phone, tablet and laptop widths in light and dark themes, and fails on sideways
scrolling, script errors, a missing page heading or a serious axe accessibility finding (1,120 checks,
also run in CI). V20.7 added journeys that save data on a practice system started
for each push (apply and pay by transfer, approve, portal, exam, marking, result) and a picture comparison. Card payments
still need the provider's sandbox details.

1. Playwright journeys on synthetic data: apply and pay, approve, student sign-in, tutor
   marking and attendance, exam sitting, document verification.
2. Visual baselines at phone, tablet and laptop widths, in light and dark themes; axe
   accessibility checks in CI.
3. Split `admin-dashboard.js` into modules, one area at a time, under those tests.
   Started (V20.2.1): the Payment methods page moved to `frontend/js/admin/payment-methods.js`;
   V20.2.2 moved Courses to `frontend/js/admin/courses.js`; V20.2.3 moved Start dates to
   `frontend/js/admin/intakes.js`; V20.2.4 moved Tutors to `frontend/js/admin/tutors.js`; V20.2.6 moved
   Student documents to `frontend/js/admin/documents.js` (the dashboard is now about 955 lines). Pages whose code existing
   tests cut out of the dashboard source (Role permissions, Document designer, Website settings with the
   gallery) need those tests reworked first.
   Pattern for the next areas: one file per page under `frontend/js/admin/`, loaded before the
   dashboard; `make(ctx)` receives only what the page needs (data, role, toast, dialog, server call,
   reload and redraw) and returns `view()` and `wire(root)`; the dashboard keeps a fallback message
   if the file fails to load. Each move gets a unit test for its buttons and runs under
   `npm run test:portals`.

### V20.3 Operations: know when something fails (done, V20.6)
Alerts are on System health and Home; GitHub emails the owner when the site is down or an urgent alert waits. Alerts by the
system's own email need an email sender. The live project has daily encrypted backups since V20.11 (see the runbook).

1. Alerts to the super admin (email or WhatsApp) for failed payments, stuck outbox workers
   and repeated function errors.
2. Uptime checks for the public site, Exam Portal and payment webhook.
3. A recorded backup-and-restore drill.

### V20.4 Privacy: self-service records (done, V20.6)
The record-keeping rules are built and switched off until the owner approves the periods.

1. Students and applicants download a copy of their own data after re-entering their password.
2. Retention rules applied automatically once the owner approves the schedule.

## Owner actions (code cannot do these)
- Done in V20.11: daily encrypted backups on the owner's computer (see the runbook). Keep the recovery key in a password manager and copy a backup to a second place now and then.
- Choose how long old records are kept (Settings > Record keeping).
- Payment provider sandbox details; a verified email sender (SMTP).
- Approve an AI provider before AI Suggest is switched on.
- Real project photos, a "what you receive" list per service, and fees, duration and start
  dates for every course.
- Revoke and rotate the credentials listed in `SECURITY.md`.

## V20.3 — Card-based navigation (in progress)

Each sidebar entry becomes an area that opens a hub of cards (one level only), using `js/hub-cards.js`.

1. Admin dashboard: done in V20.3 (29 entries reduced to 7 areas).
2. Student Portal: done in V20.3.1 (16 entries reduced to 4: Home, Learning, Results, My account; applicants keep Home, Applications, My account). Card mode is the opt-in `hubs` setting of `PC.shell` in `portal-core.js`.
3. Tutor Portal: done in V20.3.2 (11 entries reduced to 3: Home, Teaching, Account).

The HR workspace keeps its grouped menu (it is short). The admin dashboard split resumed afterwards: Deferral requests (V20.3.3) System health (V20.3.4), then Release checks, Reports & analytics and Google Sheet copy (V20.3.5), then Activity log, Careers data deletion requests and Application archives (V20.3.6), Users & accounts and Restricted deletion (V20.3.7), Role permissions, Website settings and Homepage gallery (V20.3.8), Document designer (V20.3.9), Payments and Course enrolment (V20.3.11), then Applications (V20.3.12) moved. All the large pages are now out of the dashboard file. Photo upload is shared through `js/admin/site-assets.js`. The typed-confirmation delete dialog (`delDialog`) stays in the dashboard because Applications also uses it.

The admin dashboard split resumes afterwards. Simplifying forms is a separate later pass.

**Application forms (V20.4, approved 22 December 2026).** Stage 1 fixes the faults in both forms (`/apply` and the Student Hub "Apply now" window). Stage 2 gives both the same short steps: course, about you, contact, photo and account, check and pay. The information collected, the age and phone rules, consent and payment do not change. **Both stages done** (V20.4.0 and V20.4.1).
