# UI/UX assessment: navigation and ease of use (December 2026)

**Question:** Are the tabs, sections, sub-tabs and sub-sections arranged so that people with
little computer knowledge can use the app easily?

**Short answer:** Partly. Students, applicants and visitors have a simple, workable
experience. The staff dashboards, especially the admin dashboard, are complete but too
big, too technical and too deep for a novice. A trained staff member can find things;
a new staff member with little computer experience will get lost.

| Area | Who uses it | Ease of use today (out of 10) | Main issue |
| --- | --- | --- | --- |
| Public site and Student Hub | Visitors, applicants | 8 | Good. The smart header keeps the menu within reach. |
| Application portal (`apply.html`) | Applicants | 7.5 | Step-by-step form is clear; some words are formal. |
| Student portal | Students | 7.5 | Six clear sections. Exams and results are easy to find. |
| Exam Portal (candidate) | Candidates | 8 | One sign-in, one exam at a time, clear timer. |
| Tutor portal | Tutors | 6 | Two exam tools side by side ("Course exams (in portal)" and "Exam Portal (/exams)"). |
| HR dashboard | HR staff | 6.5 | Repeats admin areas under different names. |
| Admin dashboard | Admin, registrar, finance, academic, operations | 5 | 27 menu items, technical words, labels that change between menu and page, up to four levels deep. |

## What works well

- **Each person sees only what they may use.** Menus are built from role permissions, so a
  finance officer does not see website settings.
- **The admin menu is grouped.** It has eight groups (Admissions, Finance, Teaching & exams …)
  rather than one long list.
- **Students have a short, task-based menu:** My courses, Assignments, Exams, Results,
  Documents, Calendar.
- **Phones work.** Every page was checked at 375px, menus open in place, and the header
  returns on scroll up.
- **Plain status words** are used for applicants and students ("Under review",
  "Awaiting payment", "Admitted").

## What makes it hard for people with little computer knowledge

### 1. The admin menu is too large and mixes daily work with system tools
27 items in 8 groups. "Reports & governance" alone holds 8 items. Everyday work (Reports)
sits beside technical tools a novice should never need (Sheet sync, Release checks,
System health, Archives, Careers data deletion, Restricted deletion). A novice cannot tell
which items are safe or relevant.

### 2. Menu labels do not match the page they open (13 cases)
The user clicks one name and lands on a page with a different name, so they are not sure
they arrived in the right place.

| Menu says | Page heading says |
| --- | --- |
| Deferments | Deferment Requests |
| Reports & analytics | Institutional Intelligence |
| Release checks | Release Readiness |
| Audit trail | Audit Centre |
| Sheet sync | Google Sheets Reconciliation |
| Archives | Application archives |
| Restricted deletion | Data & Deletion |
| Homepage gallery | Gallery |
| Website settings | Website & Branding |
| Role permissions | Roles & Permissions |
| Payment methods | Payment Methods |
| Course enrolment | Course Enrolment |
| Course catalogue | Course catalogue & publishing |

### 3. Technical words
"Intakes", "Deferments", "Sheet sync", "Release checks", "Audit trail",
"Institutional Intelligence", "Course enrolment" and "Restricted deletion" are system or
administrative terms. Plain alternatives exist, for example "Start dates (intakes)",
"Deferral requests", "Google Sheet copy", "Activity log".

### 4. The same thing has several names
- Tutor / Lecturer: menu "Tutors & teaching", page "Lecturers", HR "Lecturers".
- Applicant / Student / Candidate are used for the same person at different stages
  without explanation.
- Two exam tools for tutors, which the December assessment already plans to merge.

### 5. Up to four levels deep, with no "you are here"
Example: *Teaching & exams → Exam Portal → All exams / Open and close → an exam →
Details / Questions / Candidates / Submissions.* No breadcrumb shows where the user is,
and the browser Back button does not step back through these levels.

### 6. No "what do I need to do today?" start page per role
Overview shows figures, recent activity and payments needing review, but not one task
list for each role. A novice is better served by a short list of their own tasks with
one button each: "5 applications to review", "3 payments to confirm", "12 scripts to mark".

### 7. Important settings hidden inside fold-away panels
Some pages (Communications & AI settings, Website settings) stack many collapsed
panels. People with little experience often do not open them.

### 8. Small text in staff tables
Many staff tables use 12-13px text and light-grey secondary text. This is hard to read
for older users and on low-quality screens.

### 9. Little built-in help
There is no short "what is this page for" line on every page, no help link, and no
glossary for words like intake or deferment.

## Recommended structure (admin dashboard)

Daily work first, system tools last and folded away; one name per thing; menu label =
page heading.

| Group | Items |
| --- | --- |
| **Home** | My tasks (to review, to confirm, to mark), key figures |
| **Admissions** | Applications · Register students · Start dates (intakes) · Deferral requests |
| **Students** | Student documents · Course enrolment |
| **Teaching** | Courses · Tutors · Exams · Academic calendar |
| **Finance** | Payments · Payment methods (admin) |
| **Website** | Website settings · Homepage gallery |
| **Reports** | Reports & analytics |
| **Settings** (admin; folded) | Users & accounts · Role permissions · Communications & AI · Document designer · Google Sheet copy · Activity log · System health · Release checks · Archives · Careers data deletion · Restricted deletion |

Supporting changes:

1. **Breadcrumbs** on every staff page ("Teaching › Exams › AutoCAD Final › Candidates"),
   and the browser Back button steps back through them.
2. **Menu search**: type "pay" to jump to Payments.
3. **One-line purpose** under every page heading, in plain words.
4. **Task-first Home** for each role (admin, registrar, finance, academic, tutor, HR).
5. **One exam tool for tutors**: the Exam Portal; old course exams become read-only history.
6. **Readable staff text**: 14px minimum body text, higher contrast for secondary text,
   44px touch targets.
7. **Consistent words**: "Tutor" everywhere; "Applicant → Student" explained once;
   "Candidate" only inside exams.

These are planned as **Phase 1** of the [production master plan](PRODUCTION_MASTER_PLAN.md).
