# Deploying V19.2

V19.2 adds course-based exam access for tutors, exam analytics, the academic calendar, a public exam schedule on `/exams`, clearer AI provider errors and simpler layouts. Read [V19.1](DEPLOY_V19_1.md) first if that release is not yet deployed.

## Database

Apply in order on staging, then production:

| Migration | What it does |
| --- | --- |
| `079_course_based_exam_access_analytics.sql` | Course tutors can read and manage exams for their courses (not delete); course roster and analytics functions; public exam schedule (`portal_exams.public_listing`); lecture planner stamp; administrators and academic coordinators can plan lectures. |
| `080_academic_calendar.sql` | Academic calendars and periods, publish function, published-calendar reader (public periods only for visitors), optional enforcement triggers on exams, lectures and intakes. |

```bash
npx supabase db push --linked
```

Enforcement is off until a published calendar has **Enforce schedule** switched on. Existing published exams, lectures and intakes are not rechecked; only new or re-dated ones are.

## Edge Functions

```bash
npx supabase functions deploy ai-suggest --no-verify-jwt
npx supabase functions deploy exam-portal --no-verify-jwt
```

`exam-portal` gains the public `schedule` action (rate limited per address, no personal data). `ai-suggest` gains provider error codes, one retry for rate limits and a super-administrator `test` action.

## After deploying

1. **AI Suggest:** Admin → Communications & AI → *Test connection*. If it reports no API credit, add billing or credit to the provider account (for OpenAI, at platform.openai.com → Billing). A ChatGPT Plus subscription does not include API credit.
2. **Academic calendar:** Admin → Teaching & exams → *Academic calendar* → *New calendar*, add periods, *Publish*. Check the strip on the admin, tutor, student and HR dashboards and the *Key dates* section on the Student Hub.
3. **Exams:** set an exam for a course as the administrator and confirm the course tutor sees it, with candidates, under Exam Portal. Confirm another tutor does not.
4. **/exams:** with no published exam, the sign-in screen should say no exam is open; publish one and refresh to see it listed.

## Rollback

Both migrations only add objects, policies and triggers. To stop enforcement immediately, archive the published calendar or switch off *Enforce schedule*. To withdraw course-tutor access, restore the `portal_exams_read`/`portal_exams_update` policies and `portal_exam_can_manage` from migration 075/077.
