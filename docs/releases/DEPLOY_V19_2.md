# Deploying V19.2

V19.2 adds course-based exam access for tutors, exam analytics, the academic calendar, a public exam schedule on `/exams`, clearer AI provider errors and simpler layouts. Read [V19.1](DEPLOY_V19_1.md) first if that release is not yet deployed.

## Database

Apply in order on staging, then production:

| Migration | What it does |
| --- | --- |
| `079_course_based_exam_access_analytics.sql` | Course tutors can read and manage exams for their courses (not delete); course roster and analytics functions; public exam schedule (`portal_exams.public_listing`); lecture planner stamp; administrators and academic coordinators can plan lectures. |
| `080_academic_calendar.sql` | Academic calendars and periods, publish function, published-calendar reader (public periods only for visitors), optional enforcement triggers on exams, lectures and intakes. |
| `081_exam_candidate_student_link.sql` | Candidates linked to student records by email and student ID (enrolment status, conflict checks), exams linked to an intake (required to publish), staff precheck and service-role student registration, analytics with enrolled/not-enrolled counts, `student_portal_exams()`. Existing candidates and exams are linked during the migration. |
| `082_exam_retakes_warnings_history.sql` | Retakes (after automatic or voided attempts, or an administrator override with a reason), retake mode, required questions, flag-or-submit warnings, essential-only warning counting (one per 10 s), integrity decisions with score adjustment, attempt history, time-up sweep scheduled every minute with `pg_cron` (`exam-auto-submit`). |

```bash
npx supabase db push --linked
```

Enforcement is off until a published calendar has **Enforce schedule** switched on. Existing published exams, lectures and intakes are not rechecked; only new or re-dated ones are.

## Edge Functions

```bash
npx supabase functions deploy ai-suggest --no-verify-jwt
npx supabase functions deploy exam-portal --no-verify-jwt
```

`exam-portal` gains the public `schedule` action (rate limited per address, no personal data) and the staff `add_candidates` action (signed-in staff only; creates student accounts without passwords or emails). `ai-suggest` gains provider error codes, one retry for rate limits and a super-administrator `test` action.

## After deploying

1. **AI Suggest:** Admin → Communications & AI → *Test connection*. If it reports no API credit, add billing or credit to the provider account (for OpenAI, at platform.openai.com → Billing). A ChatGPT Plus subscription does not include API credit.
2. **Academic calendar:** Admin → Teaching & exams → *Academic calendar* → *New calendar*, add periods, *Publish*. Check the strip on the admin, tutor, student and HR dashboards and the *Key dates* section on the Student Hub.
3. **Exams:** set an exam for a course as the administrator and confirm the course tutor sees it, with candidates, under Exam Portal. Confirm another tutor does not.
5. **Candidates and retakes:** add a candidate with an existing student's email and ID (shows *Enrolled student*), then a new email and ID (creates a *Registered student*). Set an exam to 1 retake and confirm a candidate whose time ran out can retake while the exam is open, but one who submitted themselves cannot; then, as an administrator, grant that candidate a retake with a reason.
6. **Bulk exam setup:** Exam Portal → *Bulk exam setup* → download the template, upload it unchanged and check the preview.
7. **Loading screen:** sign in to each dashboard and confirm the loading card gives way to the dashboard.
4. **/exams:** with no published exam, the sign-in screen should say no exam is open; publish one and refresh to see it listed.

## Rollback

Both migrations only add objects, policies and triggers. To stop enforcement immediately, archive the published calendar or switch off *Enforce schedule*. To withdraw course-tutor access, restore the `portal_exams_read`/`portal_exams_update` policies and `portal_exam_can_manage` from migration 075/077.
