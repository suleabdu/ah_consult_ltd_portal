# V19.1 deployment guide: accounts, result slips, exam supervision and document designs

This release builds on V19.0. Stage it with synthetic data before production.

## What changes

| Area | Change |
| --- | --- |
| Database | Migrations `077_exam_results_proctoring_document_designs` and `078_concurrency_idempotency` (details below). |
| Edge Functions | New `admin-create-user` (`verify_jwt = false`; checks the caller is the super administrator, validates input and rate-limits itself). Updated `exam-portal` (`results` and `proctor` actions), `document-branding` and `student-document` (new designs, accent, watermark) and `recruitment-ai-evidence` (can use the Integrations OpenAI key). |
| Frontend | `admin-accounts.js`, `password-change-guard.js`, `exam-proctor.js`, `document-designs.js`, `portal-ui.js` and `portal-ui.css`. The `*-inline-N.css` files are replaced by `admin-dashboard.css`, `apply-base.css`, `apply.css`, `payment-success.css` and `verify-document.css`. |
| Headers | `vercel.json` allows the camera and microphone only on `/exams`; every other page keeps them switched off. |
| Docs | V18.6 and V18.7 release notes moved to `docs/archive/releases/`. |

Migration 077:

- Adds supervision settings to exams (`proctoring_enabled`, `require_camera`, `max_warnings`) and supervision records to attempts (`proctor_warnings`, `proctor_events`, `device_check`, `auto_submit_reason`). Supervision settings lock once a candidate has started.
- Adds deliberate result publishing (`portal_exam_publish_results`, audit logged). Marked scores and feedback stay hidden from candidates until published, and cannot be published by a direct table update.
- Adds `portal_exam_results` and `portal_exam_proctor` (service role only, called by `exam-portal`). More than `max_warnings` incidents submit the attempt automatically, with the reason recorded.
- Allows the document designs `classic_frame`, `modern_band`, `executive_sidebar` and `minimal_corner`, plus `accent_color` and `show_watermark`, on document identity profiles; `ahct_publish_document_identity` copies them.

Migration 078 makes exam autosave ordered (sequence numbers) and supervision events idempotent (event ids), adds non-blocking rate-limit clean-up, and sets fillfactor on update-heavy tables. See [Performance and concurrency](../PERFORMANCE_AND_CONCURRENCY.md) for the 5,000-user plan and the staging load test.

## Deploy

```bash
supabase link --project-ref <project-ref>
supabase db push                       # applies 077 and 078
./scripts/deploy-functions.sh          # includes admin-create-user
npm run configure:frontend && vercel deploy --prod
```

No new secrets are needed. Optional: if `OPENAI_API_KEY` is not set for Edge Functions, recruitment AI uses the OpenAI key saved in **Admin → Integrations → AI Suggest** (the provider must be OpenAI). `RECRUITMENT_AI_REVIEW_ENABLED` and `RECRUITMENT_AI_MODEL` still switch that feature on.

## After deploying

1. **Create an account.** As the super administrator, open **Users & accounts → Create account**. Create a tutor with a generated password and "change at first sign-in" ticked. Sign in as that tutor in a private window and confirm the portal asks for a new password first. Repeat for a student account. Confirm a non-administrator cannot see the panel, and that the function returns 403 for them.
2. **Supervision.** As a tutor, create an exam with supervision on and two warnings allowed, add yourself as a candidate and publish. On a laptop and a phone, open `/exams`, sign in, allow the camera and microphone, complete the device checks and accept the rules. Switch tab once (warning 1), look away (warning 2), then switch tab again and confirm the exam submits automatically with the reason shown. Confirm the camera prompt never appears on any other page.
3. **Results.** As the tutor, open Submissions, mark the attempt and confirm the candidate's *Check results* still shows "being marked". Press **Publish results**. On `/exams → Check results`, enter the email and ID, open the result slip and print it. Confirm the slip shows the published logo, address, design and accent, and no answers.
4. **Document designs.** In **Document Designer**, choose each design and accent and check the live preview, save, then **Publish / Set default**. Issue a test admission letter and a receipt and confirm the PDF uses the new design. Documents issued before the change are not altered.
5. **Responsive check.** Open the Student Portal, Tutor Portal, Admin Dashboard, HR Dashboard and `/exams` at 360 px, 768 px and desktop widths. Tables stack into labelled rows, dialogs open as bottom sheets, and the menu closes on a tap outside or Escape.

## Rollback

The frontend can be redeployed from the previous commit. Migration 077 only adds columns, functions and widened checks; leaving it in place is safe with the V19.0 frontend, which ignores the new fields. If a supervised exam must be relaxed, set `proctoring_enabled = false` before candidates start.
