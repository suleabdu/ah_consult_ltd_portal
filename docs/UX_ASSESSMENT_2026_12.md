# UI/UX assessment: navigation and ease of use (December 2026)

> **Coverage note.** Part 1 below examined the staff dashboards in depth and rated the other
> areas briefly. [Part 2](#part-2-every-page-public-sign-in-and-portal) adds a page-by-page check of all 24 pages:
> the public site, sign-in pages, applicant flow, Exam Portal, student portal and utility pages.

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
| Student portal | Students | 6.5 | 15 menu items in four groups (corrected in Part 2; this row first said "six sections"). Eight menu names differ from their page headings. |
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

---

## Part 2: every page (public, sign-in and portal)

**Assessed:** 13 December 2026, after Phase 1 (commit `b9f7f48`).

**Method.** Every one of the 24 pages in `frontend/` was opened at 1280px (laptop) and 375px
(phone) and measured automatically for:
- text contrast;
- text size;
- tap-target size;
- form labels;
- image text;
- sideways scrolling;
- page structure.

Pages that need a signed-in account (student portal, tutor, HR, payment result) were
reviewed in the code, as the staff dashboards were in Part 1. The local copy has no
database connection, so live data, payments and email were not exercised.

### Overall result

| Check | Result |
| --- | --- |
| Sideways scrolling on phones | **None on any page.** |
| Images without a text description | **None.** |
| Form fields without a label | **None.** |
| Language set for screen readers | **All pages.** |
| Main buttons (orange with white text) | **Fail on most public pages:** contrast 3.6–3.7:1; the minimum is 4.5:1. |
| Very small text (under 13px) | **Common:** eyebrow labels 10–12px; sign-in form labels 12px. |
| Small tap targets (under 32px high) | Homepage "Explore services" links (18px); sign-in checkbox (13px); "Contact your admin" (14px). |
| Logo and browser-tab icon | Loaded from a personal Google Drive link; **failed to load** on several pages during the test. |

### Page-by-page

| Page | Who | Score /10 | What works | What to fix |
| --- | --- | --- | --- | --- |
| Homepage `index.html` | Visitors, clients | 8 | A clear choice between Professional services and Student Hub; strong headline; works well on phones. | Orange buttons 3.7:1. "Explore services →" links are 11px text with 18px-high tap areas. Six eyebrow labels at 10–12px. |
| Four service pages | Clients | 8 | A short, consistent layout: scope, process, enquiry. | Same orange-button contrast. Navigation labels are 21px high. Each page is thin (about 190 words): add one example project and a "what you receive" list per service. |
| Careers (`careers.html`, `recruitment.html`) | Job seekers | 7 | Clear purpose. | The header has its own menu (Home · Our services · Student Hub · Careers) instead of the corporate menu used elsewhere (About · Services · Projects · Student Hub · Careers · Contact). |
| Student Hub `student-hub.html` | Learners, applicants | 7.5 | A clear hero, two obvious actions, and a sign-in route for returning users. | One action has **five names**: Apply now, Start an application, Register for training, Apply for training, Admissions. Use one: **Apply for training**. Orange buttons 3.7:1. Long on phones (8,300px): add a "jump to" row (Courses · Fees · How to apply · Sign in). |
| Application `apply.html` | Applicants | 7 | Three numbered steps; progress shown; one sign-in for applicants and students. | The logo image has no default, so a **broken-image box** appears until site settings load. The logo links to the corporate homepage, not the Student Hub, so an applicant who taps it leaves the hub. The header has no Back or Help link. |
| Student sign-in `student-login.html` | Students | — | Sends students to the single sign-in on the application page. Good. | None. |
| Staff sign-in `staff-login.html` | Staff | 7 | A clear purpose; "Show password"; Forgot password. | Field labels 12px; "Remember my email" checkbox 13px; "Contact your admin" link 14px high. |
| Forgot password | Everyone | 7 | One field, one button. | "Send reset link" button 3.6:1 contrast with 12.5px text. The "Email address" label is 11.5px. "Back to sign in" is 14px high. |
| Staff invitation `staff-invite-accept.html` | New staff | 5 | Short and focused. | **The heading "Welcome to" is invisible:** near-black text on the dark panel (contrast 1.0:1); only "AH Consult." shows. This is the first screen a new staff member sees. |
| Staff registration `admin-register.html` | Invited staff | 6.5 | All fields labelled. | 16 small-text items (labels 12px); two 13px checkboxes; the "Sign in" link is 14px high. |
| Exam Portal `exams.html` | Candidates | 7.5 | One sign-in, an exam schedule, a clear timer and a result slip (Part 1). | The sign-in screen has no page heading (h1), so screen readers announce nothing. On phones the floating Appearance button covers the footer's "Contact" link. |
| Verify a document | Employers, schools | 8.5 | Clean, one task, passes every check. | Only the brand link (17px high). |
| Payment result `payment-success.html` | Applicants | 7 | It checks with the server before saying "paid" ("Checking your payment"). | The browser-tab title says "Payment Confirmed" before the check finishes; change it to "Payment status". |
| Privacy and terms | Everyone | 8 | Plain language, short sections. | The "Portal information" label is 3.3:1. |
| Not-found page `404.html` | Anyone with a wrong link | 5 | It never shows a dead end. | Any wrong address, including a mistyped **corporate** page, silently redirects to the **Student Hub** ("Opening AH Consult Student Hub…"). A client looking for services lands in the training site. Show a real "Page not found" with links to both sites. |
| Student portal `portal.html` | Students | 6.5 | Task-based groups, status badges in plain words ("Awaiting payment", "Admitted"), a to-do count on Assignments. | Detailed below. |
| Tutor, HR and admin dashboards | Staff | 7.5 / 7.5 / 8 | Improved in Phase 1. | See Part 1 and Phase 1 in the master plan. |

### Student portal in detail

The menu has 15 items for an enrolled student:
- **Overview:** Home.
- **Learning:** Courses, Assignments, Lectures, Exams, Tutors, Academic calendar.
- **Academic progress:** Academic Record, Results, Deferment.
- **Account & support:** Applications, My Activity, Documents, Notifications, Profile.

Students meet the same problems Part 1 found for staff:

1. **Eight menu names differ from the page heading.**

   | Menu name | Page heading |
   | --- | --- |
   | Courses | My Courses |
   | Lectures | Lectures & Materials |
   | Results | Results & Performance |
   | Tutors | My Tutors |
   | Deferment | Course Deferment |
   | Applications | My Applications |
   | Documents | My Documents |
   | Profile | My Profile |

2. **Overlapping items.** "Academic Record" and "Results" both show marks. Merge them into
   **Results** (with the transcript inside), or explain the difference in the purpose line.
3. **Vague or mismatched words.**
   - "My Activity" → **History**.
   - "Deferment" → **Defer my course** (staff see "Deferral requests").
   - "Overview" as a group name for one item → no group heading, as for tutors.
4. **Applications sits under "Account & support".** An enrolled student rarely needs it, so
   move it to the bottom. For an applicant who is not yet a student, it is the main page, so
   it should be first.
5. **Mixed capitals** ("Academic Record", "My Tutors" against "Academic calendar"). Use
   sentence case everywhere, as on the public site and the staff dashboards.
6. **No task list on Home.** Like the staff Home, it should start with **What to do next**:
   - assignments due;
   - an exam open now;
   - a fee to pay;
   - a document to upload.

### Recommendations (in order of value)

**A. Quick fixes (one sitting, low risk)**
1. Make the "Welcome to" heading on the staff invitation page white.
2. Darken the brand orange used for buttons with white text from `#ea580c` to `#c2410c`
   (5.2:1). This is the same orange family, slightly deeper, and fixes about 20 buttons at once.
3. Raise eyebrow labels and form labels to at least 13px; make checkboxes 20px and small
   links at least 44px tall on phones.
4. Ship the logo and tab icon with the site (`frontend/assets/`) instead of loading them
   from a Google Drive link. The Drive link failed during this test, and a Drive sharing
   change would remove the logo from every page. Use it as the default `src` on the
   application page so the broken-image box never appears.
5. Change the tab title on the payment page to "Payment status", and give the Exam Portal
   sign-in screen a page heading.

**B. Navigation consistency (public)**
1. Use one corporate menu on every corporate page, including careers.
2. Use one name for the apply action on the Student Hub: **Apply for training**.
3. On the application page, make the logo open the Student Hub and add **Help** and
   **Back to Student Hub** links.
4. Replace the redirecting 404 with a real **Page not found** page offering "AH Consult
   services" and "AH Student Hub".
5. On phones, add a "jump to" row near the top of the Student Hub.

**C. Student portal (as done for staff in Phase 1)**
1. Make menu names match page headings and use sentence case.
2. Merge or explain Academic Record and Results.
3. Use the plain words "History" and "Defer my course".
4. Start Home with **What to do next**.
5. Add the "you are here" trail and Back-button support through the shared portal shell
   (also benefits tutors and HR).

**D. Content (owner input needed)**
1. Add one real project and a "what you receive" list to each service page.
2. Add fees, duration and start dates to every course card, so applicants decide before
   they sign up.
3. Add real photos of training and projects in place of stock or placeholder images.

### Updated scores

| Area | Before Phase 1 | Now | After A–C |
| --- | --- | --- | --- |
| Public site | 8 | 8 | 9 |
| Student Hub and applying | 7.5 | 7.5 | 8.5 |
| Sign-in and invitation pages | (not scored) | 6.5 | 8.5 |
| Exam Portal (candidate) | 8 | 7.5 | 8.5 |
| Student portal | 7.5 → corrected 6.5 | 6.5 | 8.5 |
| Tutor portal | 6 | 7.5 | 8 |
| HR dashboard | 6.5 | 7.5 | 8 |
| Admin dashboard | 5 | 8 | 8.5 |

Items A to C are added to the [production master plan](PRODUCTION_MASTER_PLAN.md) as
**Phase 1b**. Item D needs content from the owner.

### Update: Phase 1b done (13 December 2026)

Items A to C above are implemented, and the requested review of the exam, student and
application portals found more to fix, now also done:

| Portal | Problem found | Change |
| --- | --- | --- |
| Student portal | "My Activity" in the menu had no page and failed to open. | New **History** page. |
| Student portal | Home showed the assignment count four times and results three times. | Each figure appears once. |
| Student portal | Academic Record and Results both showed marks. | One **Results** page. |
| Student portal → Exam Portal | Students retyped an email and candidate ID that the portal already showed. | **Start this exam** fills them in (this tab only, used once, expires after 10 minutes). |
| Application portal | The next step was below the full application summary. | Placed directly under the status. |
| Application portal | A second, unreachable "Defer a course" screen duplicated the Student Portal's. | Removed. |
| Application portal | "Decision recorded" here, "Not admitted" in the Student Portal. | "Not admitted" in both. |
| Application portal | The move to the Student Portal said "Permanent transition … cannot be reversed". | Calm, plain wording. |
| Exam Portal | Two help paragraphs said the same thing; there was no page heading. | One short paragraph; "Sign in to your exam" heading. |
| Student, tutor and HR portals | No "you are here" trail; Back left the portal. | Trail and Back-button support in the shared layout. |

Item D (content) still needs the owner.
