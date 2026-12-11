# V19.0 deployment guide: Appearance, AI Suggest and Exam Portal

This release adds three features to the AH Student Hub:

- **Appearance settings** on every profile.
- An **AI Suggest** button for content fields, configured by the super admin.
- A tutor-managed **Exam Portal** at `/exams`.

It also tightens the database security posture. Stage it with synthetic data before production.

## What changes

| Area | Change |
| --- | --- |
| Database | Migrations `073` to `076` (details below). |
| Edge Functions | `ai-suggest` and `exam-portal` (both `verify_jwt = false`; each checks the caller, validates input and rate-limits itself). |
| Frontend | `appearance.js/css` and `ai-suggest.js` are loaded on every page. Adds `exams.html` and `exams.css`, plus `exam-manager.js` in the Tutor Portal and Admin Dashboard. Adds `ai-assistant-settings.js` to Admin → Integrations. Adds the `/exams` rewrite. |
| Templates | `templates/AHCT_Exam_Questions_Template.xlsx` and `.csv` (regenerate with `npm run build:templates`). |
| Tooling | `npm run checksums` regenerates `docs/evidence/FILE_SHA256SUMS.txt`. The validator now lists release files with git, so ignored local state such as `supabase/.temp` is excluded. |

The migrations:

- `073_user_appearance_preferences`: per-user appearance preferences.
- `074_ai_field_suggestions`: AI settings, with the provider key stored in Supabase Vault.
- `075_exam_portal`: exams, questions, candidates, attempts and the private `exam-submissions` bucket.
- `076_security_posture_cleanup`: switches row-level security on for `student_id_reservations`, stops anonymous callers from running trigger functions, and limits guest-application RPC grants to signed-in users.

## Deploy

```bash
supabase link --project-ref <project-ref>
supabase db push                       # applies 073-076
./scripts/deploy-functions.sh          # includes ai-suggest and exam-portal
npm run configure:frontend && vercel deploy --prod
```

No new Edge Function secrets are needed. The AI provider key is entered in **Admin → Integrations → AI Suggest**, saved in Supabase Vault, and never sent to the browser.

## After deploying

1. **Appearance.** Sign in as a student, a tutor and an admin. Open **Appearance** in the header, switch to Dark and Large text, sign out and back in on another browser, and confirm the choice follows the account.
2. **AI Suggest.**
   - As the super admin, open Integrations → AI Suggest. Choose a provider and model, paste a key, enable it and save.
   - Focus a course description field, press **✦ Suggest**, then **Undo**.
   - Confirm that no Suggest button appears on password, name, email, phone, ID, payment, score, search or exam-answer fields.
3. **Exam Portal.**
   - As a tutor, open Exam Portal (/exams) and create an exam.
   - Download the question template, fill in a few rows, import them and check the preview.
   - Add two candidates with name, email and ID. Set the time and the document rule, then publish.
4. **Sitting an exam.**
   - In a private window, open `/exams` and sign in with a candidate's email and ID.
   - Start the exam, answer some questions, reload the page (the attempt resumes and the timer continues), upload a document and submit.
   - Let the second candidate's timer run out to confirm the exam is submitted automatically.
5. **Marking.** As the tutor, and then as the Academic Coordinator (Admin → Academic delivery → Exam Portal), mark the essay, open the uploaded document and download the results CSV. Confirm that a second tutor cannot see the first tutor's exam.

## Rollback

The frontend can be rolled back independently, and the new tables are additive. To withdraw the features without dropping data:

- Disable AI Suggest in settings.
- Set published exams to Closed.
- Remove `ai-suggest.js` and `appearance.js` from the pages.

Migration `076` only tightens permissions. Do not revert it.
