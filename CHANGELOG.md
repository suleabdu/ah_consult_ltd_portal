## V20.48 — One design for every email (1 January 2027)

- **Settings › Communications & AI settings › Email design and test** sets how every email of the portal looks: notices, results, account confirmations, forgotten-password links and staff invitations. The administrator chooses the header, position, colour and logo (the AH logo or an uploaded picture), the name and slogan, the greeting, the closing words, a note at the foot, and which contact details of the letterhead are shown.
- **The preview is made by the code that builds the real emails**, for three kinds of email, and changes as you type. Undo brings the last design back; the AH default is one click away.
- **A test goes to any address you type**, with the design on the page, before or after it is saved.
- Emails greet people by first name. An email that already begins with a greeting, or ends with its own closing, does not get a second one. If the design cannot be read, the email goes out in the plain design.
- **Applying:** if the notice "I have paid" cannot be sent, the page says so and asks to try again. Before, it still thanked the applicant.
- Database: migration 144. Edge Functions: `admin-settings`, `communication-worker`, `auth-email`. Page cache `ah-pages-v82`.

## V20.47 — A result names its session and training programme (1 January 2027)

- **The heading of a result has three lines:** Student Result, the session ("2026/2027 Session") and the training programme ("AH CAD Training Programs"). The same two lines stand on the exam result slip, the Statement of Results and the Academic Transcript, and in the public check of a result.
- **The session comes from the academic calendar:** the calendar made for the student's intake, otherwise the general calendar that covers its month. A draft calendar is not used. Without a calendar it is the academic year that starts in September. Courses of two sessions on one result name both.
- **The signature stands in the middle at the foot of the page, just above the closing line**, on the result page and on the PDF of the statement and transcript. Copies already issued are drawn again the next time they are opened; the PDF first issued is kept for the records.
- **Settings › Documents › Training programme** changes the name, with Undo. It shows on the Student Hub, in the top bar and Home of the student, tutor and staff dashboards, on the Results page and on every result.
- The record of scheduled background jobs is kept for 30 days and cleared every night.
- **Email sender: Brevo works with an API key**, which needs no user name. The SMTP key stays as a second choice. Zoho with your own domain has its own entry. When a platform refuses the test, the page says what to put right on that platform and shows its answer.
- **Every email of the portal goes through the email sender:** forgotten passwords, staff invitations, notices and, new, a confirmation to everyone who opens an account. Forgotten passwords and invitations use it once the Send Email hook is on (see the runbook).
- **WhatsApp messages were rebuilt** (Settings › Communications & AI settings). The details are checked with Meta before they are saved. Approved templates are listed and read from Meta, their blanks are filled in on the page ({name} becomes the first name), and a test goes to your own number. Messages go out within a minute or two, whether or not email is set up; until now they waited for an email. A failure shows its reason.
- Database: migrations 142 and 143. Edge Functions: `student-document`, `admin-settings`, `admin-communications`, `communication-worker`, `whatsapp-webhook`, `auth-email`, `staff-invite`. Page cache `ah-pages-v80`.

## V20.46 — A faster portal (1 January 2027)

- **Opening a dashboard again in the same tab is 25% to 45% quicker** (a mid-range phone on a slow connection: student 1.5 s to 1.1 s, tutor 1.9 s to 1.1 s, administrator 2.4 s to 1.3 s, HR 2.0 s to 1.2 s). The last figures show at once and the new ones replace them quietly. Each figure is asked for once: the student portal sends 16 requests where it sent 24. A figure from before your own last change is never shown, and the account is checked with the server every time.
- **The database stays fast as students are added.** Access rules are worked out once for a question instead of once for every row: a list of 3,000 applications took 644 ms and now takes 1.3 ms on a test computer. Who may see what is unchanged. Eleven lookups that grow with every student have an index.
- **Less to download.** The portal pages are 5% to 12% smaller. The Student Hub opens without the database library (230 KB), which now comes with the first application somebody opens; its photographs look for new pictures every 5 minutes, or when the visitor comes back. A file that has not changed is kept for a year and not asked for again; a changed one has a new address and arrives at once.
- While a student fills in the sign-in form, the Student Portal is already being fetched.
- Many changes to applications at once refresh the admin dashboard once. The five-minute health check reads only recent scheduled runs.
- Database: migration 141. Page cache `ah-pages-v79`.

## V20.45 — A corrected staff name shows on every document they signed (1 January 2027)

- **When a coordinator, or anyone who signs, corrects their name in My details, every document they signed follows:** admission and deferral letters, result slips and statements, transcripts, certificates and receipts, old and new. Until now only later documents did (V20.40). A document already downloaded is drawn again at the next download.
- The signature picture, the position and the approval dates stay as approved. The PDF first issued is kept unchanged for the records, and the activity log shows the old and the new name.
- Someone who takes over from a colleague needs their own account; the My details window says so.
- Database: migration 140. Edge Function: `student-document`. Page cache `ah-pages-v77`.

## V20.44 — A watermark picture of its own, and only ongoing courses are deferred (1 January 2027)

- **Settings › Documents › Watermark behind the text** has a choice: **Use the logo**, as before, or **Use another picture**, uploaded as PNG or JPEG. The logo at the top of the page stays as it is. Size and faintness apply to either.
- It is used on every document and result slip, old and new. The certificate keeps its own design, without a watermark. **Undo** brings the last design back with its picture.
- **Only an ongoing course can be deferred.** A course with a published result is completed: the student page lists it as such, and neither a request nor an approval goes through for it. A course being repeated counts as ongoing until its new result is published.
- Database: migrations 138 and 139. Edge Functions: `document-branding`, `student-document`. Page cache `ah-pages-v76`.

## V20.43 — The company number in its own place, and a faster Documents page (31 December 2026)

- **Settings › Documents: the company number has its own position.** Under the name as before, or at the top left, top centre or top right of the page. The other contact details keep their own alignment. The preview, every document and every result slip follow it, clear of the corner marks of each design.
- **The design page opens much faster.** It is read straight from the database, together with the page itself, and does not wait for the logo. On a later visit it is complete at once. Saving is one request (two with a new logo) where it was three or four.
- Database: migration 137. Edge Functions: `document-branding`, `student-document`. Page cache `ah-pages-v75`.

## V20.42 — Watermark size and faintness (31 December 2026)

- **Settings › Documents: the faint logo behind the text has a size and a faintness.** The size is a percentage of the page width (10% to 100%); how faint it is goes from 1% to 25%. The preview follows at once, and one save uses them on every document and result slip.
- The standard is 30% wide at 5%, and **Use the AH default** goes back to it. A certificate has its own design and no faint logo.
- The rows of details on letters and receipts are see-through, so a large logo shows evenly behind them.
- Database: migration 136. Edge Functions: `document-branding`, `student-document`. Page cache `ah-pages-v74`.

## V20.41 — One profile form, tidier student pages and calendar dates that concern you (31 December 2026)

- **One form for a student's details.** Profile has one button, **Update profile details**. It opens the details in place, marks what is missing, and one **Save** keeps them. No ID card, certificate or reason is asked for.
- Contact details and anything that was empty are saved at once. A change to a name, birth date or gender already on record is printed on documents, so the registrar checks it first; a second change joins the one that waits. The registrar can approve it without a proof.
- **One button for the passport photo.** A first photo is saved at once. A new photo in place of one on record waits for the registrar.
- **Documents shows one of each.** After a course is added, the updated admission letter takes the place of the earlier one. Each payment keeps its own receipt.
- **Extra courses only during the current intake.** When a later intake starts, a student applies for it instead; My courses, Home and Applications say so. Courses already paid for in a Full Package, repeats, requests in progress and additions made by staff are not affected.
- **My tutors has one card for each tutor**, listing the courses they teach the student. A rating names the course.
- **Results shows only the result and My exams.** The average and class position are on Home, and the mark of each course is in My courses.
- **Calendar dates moved into the Coming up card**, first on every Home, and the strip above the pages is gone. Each role sees only what concerns it: a student sees lectures, exams and when results are released; a tutor sees when marks are due; Finance sees payment periods; HR sees holidays and events.
- The warning that no calendar is published is in the same card, for the staff whose work waits for it.
- In the dark theme, the note in an exam that an answer was saved is easier to read.
- Database: migration 135. Page cache `ah-pages-v73`.

## V20.40 — Any email platform, staff details, letterhead choices and certificates (31 December 2026)

- **Settings › Email sender lists more platforms**: Brevo, Zoho Mail, SendGrid, Mailgun, Mailjet, Resend, and Gmail or Google Workspace. Each shows its own steps and asks only for what it needs.
- **Add another platform** takes any other service: its name, mail server, port, user name and password or key. Ports 465, 2465, 2525 and 2587 can be used, always encrypted. A test email must go out before anything is saved.
- The steps for Google say what to do when it does not offer app passwords for an account.
- **My details**: every staff role, tutors included, can change their own name, phone, WhatsApp number and address from the menu at their name. The sign-in email and the role are shown but cannot be changed there.
- A new name goes on the documents signed from then on; earlier documents keep the name they were signed with. Students see a tutor's new name beside the course. Each change is in the activity log.
- **A centred letterhead has the logo on top** on result and exam slips too, on screen and in print.
- **Settings › Documents › How the contact details appear**: tick which of the company number, slogan, address, telephone, email and website are shown; put them on the left, in the centre or on the right; and keep them together or give each its own line. The preview changes at once, and one save uses it on every document and slip, old and new.
- **The Academic Coordinator approves certificates.** One approval signs the certificate and gives it to the student, who is told and can download it from Documents. Every course must be passed and published first.
- Among staff, only the coordinator can download a certificate. Administrators can still see a sample. Each approval and each download by the coordinator is in the activity log.
- **Student documents › Certificates** lists who is ready, who has one, and what the others are waiting for. If a published mark changes, the certificate waits for a new approval.
- Statements and transcripts keep their two steps: the coordinator, then the registrar.
- Database: migrations 133 and 134. Edge Functions: admin-settings, communication-worker, auth-email, student-document, document-branding. Page cache `ah-pages-v72`.

## V20.39 — The coordinator's signature on every document, and one way to apply (31 December 2026)

- **The coordinator's signature reaches every document that needs it.** When the coordinator saves a signature, approved records that had none receive it at once: result slips, statements, transcripts, certificates, admission letters and deferment letters. The student sees it the next time the document is opened.
- Admission and deferment letters approved by another member of staff carry the coordinator's signature too. A document that already has a signature keeps it, the first issued PDF is never changed, and each addition is in the activity log.
- **/apply opens the application window.** The account is made inside the window. Signing in stays on its own page, with an Apply now link in place of Create account. A course link opens the window with that course chosen.
- An expired email link now says so on the sign-in page.
- **One lettering everywhere**: the website, the Student Hub, sign-in pages and all dashboards use the typeface and title style of the application and profile pages. Pages no longer wait for fonts from Google.
- The note about the browser's headers and footers is gone from the result and exam slips: the paper leaves no room for them.
- **The logo is the letter alone.** The ring around it is gone on every page, document, result slip, certificate, browser icon and shared picture. Issued documents are redrawn when next opened.
- Settings > Website > Fonts starts from Arial. Another font can still be chosen there.
- Database: migration 132. Edge Function: student-document. Page cache `ah-pages-v71`.

## V20.38 — A clearer result slip, one rule for averages and simpler document design (31 December 2026)

- **New result slip layout**: headings and course codes are never split, the code stands under the course name, and the total is printed once. Six courses fit on one A4 page.
- The design reaches the edges of the paper, and the signature and code stand at the foot of the page. On a phone each course is one compact card.
- The line "How the score is worked out" is removed. The grade key stays.
- **Result slips follow the saved letterhead position**, centre or left, like the other documents. The Clean design has no faint logo on slips either.
- **Settings > Documents > Use the AH default** goes back to the original look in one step. Deleting the design in use keeps the letterhead position.
- **Smaller contact details on every document**, and a new choice in Settings > Documents: **Size of the contact details**, from very small to very large. Telephone numbers and email now start on their own line under the address on result and exam slips too.
- **One rule for every average**: the published results of the courses a student is taking, added up and divided by their number, to one decimal place. Home, Results, the result slip, the PDF statement, the certificate and the public check use the same courses. A postponed course, or one kept for a later intake, counts when it is taken.
- **The class position** is among the students of the intake whose results are all published, and says so. The Results page shows the average, the courses graded and the position once.
- A course marked under earlier grading rules keeps its own grade letter on the slip, as on the PDF and the public check.
- **Daily backup**: on a slow internet line the copy gets more time, and its short database login is renewed before it runs out.
- Database: migrations 129 to 131. Edge Functions: student-document, document-branding. Page cache `ah-pages-v70`.

## V20.37 — Students keep their own details up to date (31 December 2026)

- **My account > Profile**: a student changes the phone number, WhatsApp number, home address, state, education and occupation. These are saved at once, and every change is recorded.
- **A new name, birth date, gender or passport photo is checked by the registrar first.** The student gives a reason and a proof, can withdraw the request, and reads the answer on the same page and in Notifications. The email address stays locked, because it is used to sign in.
- **Students > Requests > Details**: the registrar or an administrator compares old and new side by side, opens the proof, then approves, or refuses with a reason. Documents keep the old details unless **Issue the documents again** is ticked.
- An administrator can let another role decide in Settings > Role permissions, or switch the feature off.
- Proofs are kept in private storage and deleted after the decision. A student's own information download lists the changes.
- The Results page no longer shows the "How you are graded" box. The grades are explained on the result slip.
- Database: migration 128. Edge Functions: student-document, admin-delete. Page cache `ah-pages-v69`.

## V20.36 — Email sender, faster documents and clearer dark mode (31 December 2026)

- **Settings > Communications & AI settings > Email sender**: an administrator chooses Gmail, another mailbox or Resend, and enters the address, the name people see and the password. A test email goes to the administrator first; nothing is saved if it fails.
- The password is stored encrypted, is never shown again and is left out of downloaded backups.
- **Emails go out every minute** while the sender is on. When it is turned on, the administrator decides whether emails already waiting are sent or cancelled.
- If the mailbox refuses the portal, emails are kept, tried again after 15 minutes, and administrators see a warning.
- Forgotten-password and staff invitation emails can use the same sender (see the runbook).
- The server settings RESEND_API_KEY and RESEND_FROM_EMAIL are no longer used.
- **Student documents open faster.** The document service runs next to the database, and the student record opens the issued file itself. A preview is offered only for a type that has not been issued.
- **The company registration (RC) number has its own line** on result slips and documents, under the name and above the slogan. It has its own box in Settings > Documents.
- **Clearer Students menu for every role**: the pages are grouped as Applying, Admitted and Setting up applications, and the list of people with a place is called Admitted students. A menu with a single page carries the name of that page.
- **Dark mode**: warnings, supervision notes, flagged candidates, earlier attempts, upload problems and the application preview are easy to read. Words in the chosen accent colour use a lighter tint, and white words on green and teal buttons are clearer. A new check opens every tab, list and window in dark mode.
- Database: migrations 126 and 127. Edge Functions: communication-worker, admin-settings, auth-email, student-document, document-branding. Page cache `ah-pages-v68`.

## V20.35 — Choose the assessments, and clear people who were not admitted (30 December 2026)

- **Settings > Grading & scores**: an administrator can add, rename and delete assessments, for example Assignment or Project, up to six worth 100 together. The Exams assessment always stays, because Exam Portal marks go there.
- **For every intake or for one.** An intake can have its own assessments. They can be added or deleted until the first mark is entered in that intake; names and limits can still change.
- Marking, the results template and upload, Course results, the student's results, the result slip and the printed statement all follow the assessments of the intake. Published results keep the ones they were marked with.
- **People not admitted** can be deleted with one confirmation, one or several at a time, also after they were given student access. Payments and the activity log stay.
- **Automatic deletion** after 6 days without activity. The Applicants page shows the days left. Anyone who paid, says they paid, has a fee waiver, is archived or is waiting for a decision is always kept. The number of days can be changed, or the rule switched off, in Settings > Record keeping. It replaces the older rule for unpaid applications.
- Database: migrations 124 and 125. Edge Functions: student-document, admin-delete. Page cache `ah-pages-v67`.

## V20.34 — One Documents page and one Students area (30 December 2026)

- **Settings > Documents** holds the design, letterhead, logo, the wording of each document and the certificate. One button, Save and use everywhere, puts a change in use at once.
- **Old and new documents look the same.** Every document opens in the latest design and wording. Names, marks, amounts, dates, signatures and Document IDs stay as issued. The PDF first issued is kept in the private archive, and older printed copies are still confirmed by the check page.
- **Deleting is one click, with Undo.** The design in use can be deleted too: documents then use the AH default design with the same address and telephone numbers.
- **One Students area** replaces Admissions and Students. Applicants are people not admitted yet; Students are everyone admitted, with package progress, fees and documents. Adding students, and requests, are one card each. Archived records are a filter in both lists.
- Old page addresses and the permissions of each role keep working.
- Database: migration 123. Edge Functions: student-document, document-branding. Page cache `ah-pages-v66`.

## V20.33 — Results course by course, and the Full Package plan (30 December 2026)

- **A result opens course by course.** As soon as a course has its attendance, CA and exam published, the student sees it and can print the slip. The slip and the Results page say how many courses are completed and what is left.
- **A Full Package is planned by itself.** Levels of the same software are taken one at a time, lowest first, over up to three intakes. Different software is taken together in one intake. The application window and Add a student say which it will be.
- **Package plan while marking.** Tutors, the coordinator and administrators open the plan from the marks and set a course to now, the next intake or a chosen intake. A course kept for later leaves the marking list, the template, uploads and averages; Course results lists it under Taken later.
- **The next level needs no new payment.** When a level is passed and published, the student adds the next one from My courses with their package reference. A level not passed can be repeated at its own fee. A coordinator or administrator can let a student go on with a reason, which is kept in the activity log.
- **How long a package stays valid** is set in Settings (24 months at first).
- **Certificates** wait for every course of the package. A result statement holds the courses published so far.
- Database: migration 122. Edge Functions: student-document. Page cache `ah-pages-v65`.

## V20.32 — A calendar for each intake, and clearer result slips (30 December 2026)

- **The academic calendar is private.** It no longer appears on the Student Hub or the Exam Portal sign-in page. Students see the calendar of their own intake; tutors, the coordinator, exam officers, registrars and administrators see every published one.
- **A calendar for each intake.** Several can be published together. A new intake starts a draft calendar with its admissions period by itself.
- **Planning is never blocked.** Intakes, calendars and periods can be created and changed at any time. A calendar stretches to fit its periods, and periods can move together with a new start date.
- **Extend or go on.** When work falls outside a period, an administrator or the coordinator can extend the period or go on with a reason, which is kept in the activity log. Tutors and exam officers get a clear message. One switch in Settings turns the rule on or off.
- **Result slips** no longer show a published date, a printed date, a signing date or a status. The columns always fit, so "Distinction" is never cut off on a tablet or on paper.
- Database: migration 121. Edge Functions: student-document. Page cache `ah-pages-v64`.

## V20.31 — New brand, signed documents, certificates, and a calendar that runs the academy (29 December 2026)

- **Brand.** Bronze, navy and charcoal from the brand guide, the new logo and the slogan "A center for expert-driven solutions." on every page and document. The Student Hub is named AH Student Hub.
- **Result slip.** Name, student ID, gender, date of birth and passport photograph; one table with a column for each mark and its limit; the total and how it is worked out; the coordinator's signature and a QR code.
- **Certificate of completion** in the new design. It is issued after every course is passed and published, the coordinator reviews it and the registrar approves it. Its wording, seal and partner logo are in Settings.
- **Signatures.** Staff draw or upload their own signature. Approving an admission, a result, a deferral, a certificate or a manual payment places it on the document. Online payments give an automatic receipt.
- **The academic calendar decides** when intakes open, lectures and assignments are set, exams run, marks are entered and results are published. A standard session can be filled in with one click, and dated work that does not fit is listed. Settings has a switch for this rule and for signatures.
- **Clear or move marks.** Marks entered on the wrong course can be cleared, or moved to the right course of the same student, with a reason. The old marks stay in the activity log.
- **QR check.** Verify document opens from the QR code and shows what was issued; a reference can also be typed.
- **Up to three telephone numbers** on the letterhead. Each grade has its own letter.
- Document IDs are printed in full in the footer of PDFs. Calendar notes and table headings are readable in the dark theme.
- **Website settings.** Visitors who are not signed in see the saved website settings again, such as the office location. Each payment has its own receipt on every installation.
- Database: migrations 116 to 120. Edge Functions: see the release commit. Page cache `ah-pages-v63`.

## V20.30 — Cleaner student records, Full Package everywhere, clearer Settings (28 December 2026)

- **Uploaded and typed details are tidied first.** Dates such as 21st September 2001 (day first), phone numbers, emails, extra spaces and start dates such as "Sept 2026" are stored one way. Every change in a spreadsheet is listed before anything is created. A start date that could mean two intakes is never guessed.
- **Things to check.** A likely typing mistake (gmial.com), an unusual phone number or date of birth, and a closed intake must be ticked before students are created. The confirmation is in the activity log.
- **Full Package in all three ways of registering:** the online application, Add a student and Register many students. One rule in the database decides which courses a package covers and what it costs.
- **Extra courses with the package**, each at its own fee, from the start.
- **New spreadsheet template** with Package and Extra Courses columns. Older copies still work.
- A student the office registered finds the chosen courses already filled in when continuing online.
- Creating students from a confirmed spreadsheet works again.
- **Settings:** the cards are in five groups that fill their rows. Grading & scores, Document letterhead and Backups have cards of their own, and permanent deletion comes last and looks different.
- Database: migration 115. Edge Functions: admin-bulk-import and create-application. Page cache `ah-pages-v62`.

## V20.29 — Download a backup from the portal; weekly reminder (28 December 2026)

- **Download backup** in Settings › System health, for administrators. They type their portal password again (and their authenticator code if they use one) and choose a password for the file. The page collects every record and uploaded file, locks them in one file (AES-256), opens that file again to check it, and saves it. Each download is in the activity log.
- **Check a backup file** shows whether an older file still opens and what it holds.
- **Weekly reminder** by email to up to five addresses, on a chosen day at 8 in the morning. It carries a link, never the backup. Until email sending is set up, the reminder is a task on the administrator's Home page.
- **Restore tool** `scripts/portal-backup.mjs`. The real-steps test now makes a backup, empties the system, restores it and compares every table and file.
- Not in the file: passwords (people choose a new one after a restore), keys of outside services and staff sign-up codes. The daily backup on the owner's computer continues.
- After signing in, a link to an admin page opens that page.
- Database: migration 114. Edge Function: communication-worker.

## V20.28 — Old emails wait for a decision; backups try again (27 December 2026)

- **Emails older than a week are held.** Switching on an email sender can no longer send months-old notices. Settings › Communications & AI lists them by subject, number and date; an administrator cancels or sends them, with a reason, and the decision is in the activity log. Recent emails, retries and WhatsApp messages are not affected.
- **Daily backup starts again by itself** with a new login, after 5 and then 10 minutes, when the live project refuses the connection.
- Test tools: `cross-spawn` updated (security advisory; it is not part of the website).
- Launch plan reviewed, manual and page cache (`ah-pages-v60`) updated.
- Database: migration 113. No Edge Function changed.

## V20.27 — Add one student or course, results that clean themselves, only real students in exams (27 December 2026)

- **Add a student** (Admissions). One window for the details, start date and courses, with the fee worked out. Payment must be stated: Paid with a reference, Waived with a reason, or Owes. A likely duplicate is shown before anything is saved. Administrators and registrars can admit straight away, which issues the student ID.
- **Add a course** on an admitted student's record, with the same payment question.
- **Fees owed** (Finance). Admitted students whose fee is not settled are listed; staff record a payment or waive what is left. A payment reference can be used once. Nobody is locked out.
- **Uploaded results are tidied.** Spaces, `17.0`, `17/30` and halves (`17.5` to 18) are fixed, and `Absent`, `-` and `N/A` mean no mark. Every change is shown before saving. Words, negative marks, marks over the maximum and dates are refused; good rows can be saved while the others wait. Exam mark files are tidied too and keep decimals.
- **Exam candidates are admitted students of the course.** Anyone else is refused with the reason and a shortcut to put it right. Publishing, opening, signing in and starting are checked each time; an exam already in progress is not interrupted.
- **Exam sign-in uses the Student Portal password**, which is the student ID until the student changes it. From the Student Portal, **Start this exam** needs no second sign-in. The browser keeps a signed pass for 12 hours, never the password.
- **Assignments:** work after the due date is accepted only when the tutor allows late work, and is marked Late. A file that was sent is not replaced; a new one is added.
- **Passport photos** are fixed once the form is submitted. Staff can allow a new one for 14 days.
- **Download the student list** (Applications). Administrators, registrars and academic coordinators choose registered students or all applications, a start date and a course, and give a reason. The Excel file and its activity log entry (name, role, time, number of students, choices, reason) are made in one step, and the entry cannot be edited or deleted. Email and phone are included only when ticked. Recent downloads are shown in the same window. This replaces the earlier **Export CSV**, which left no record.
- Internal office notes and website settings are readable only by the staff who need them.
- Manual, page cache (`ah-pages-v59`) and checks updated.
- Database: migration 112. Edge Functions changed: `exam-portal`, `admin-bulk-import`.

## V20.26 — Edit, archive and delete start dates; test payments no longer count as money (27 December 2026)

- **Start dates (intakes).** Edit the name and dates in one window; student IDs already issued do not change. **Archive** takes a used intake out of every list and the application form, keeps its records, and can be undone. **Delete** is for administrators only, and only for an intake that nothing uses, with a reason and the typed name. The database enforces all of this; direct deletes are closed.
- **Test payments.** Finance › Payments lists every recorded payment as Real, Test or Not confirmed. An administrator or finance staff can mark payments as test, or real again, with a reason. Payments through a method in test mode are marked by the system.
- **One correct total.** Home and Reports count only confirmed, real payments, from the same database function; Home used to add up application fees.
- **Receipts of test payments** are stamped "TEST - NOT A PAYMENT" as they are opened or downloaded, and the public verifier says they are not proof of payment. The archived PDF is unchanged.
- **Clear test payments** (administrators): only payments already marked as test, with a reason and the typed word CLEAR. Real payments cannot be cleared.
- Every step is in the activity log. Manual, page cache (`ah-pages-v58`) and checks updated.
- Database: migration 111. Edge Functions changed: `student-document`, `document-verify`, `admin-delete`, `admin-bulk-import`.

## V20.25 — The illustrated manual matches today's portal (27 December 2026)

- **User manual refreshed** (`docs/manual/AH_Consult_User_Manual.pdf`, A4, 78 pages, every role). New guides: practice exam, checking answers, question bank, different questions for each candidate, exam hall, question report, approving and publishing results, Exam Officer, adding marks and assessments, grades and score limits. Every screen was taken again from the current portal with invented records.
- **Marks and student IDs stay on one line** in Course results and the Exam hall; a mark such as "26 / 30" no longer breaks over three lines (`.nw` in `staff-ui.css`).
- Page cache refreshed (`sw.js` version `ah-pages-v57`).
- No database change.

## V20.24 — Portals wait less; the launch plan is up to date (27 December 2026)

- **Fewer waits in a row.** A portal's questions that do not need an earlier answer now go out together with the approval check. Waits one after another: HR 5 to 2, Tutor 5 to 3, Admin 3 to 2; the Student Portal already had one. Two-factor sign-in is still settled first where a member of staff uses it, nothing is shown until the approval check passes, and the database still decides what each person may read.
- **Unit tests run three at a time** (`scripts/test-unit.mjs`) and always include every file in `tests/unit`.
- Page cache refreshed (`sw.js` version `ah-pages-v56`).
- **Launch plan reviewed** (`docs/PRODUCTION_MASTER_PLAN.md`): current progress and a short list of what is left, with who does each item.
- No database change.

## V20.23 — Portals open faster (27 December 2026)

- **Fewer downloads.** When the site is published, each portal page's own styles and scripts are joined into a few files (`scripts/combine-pages.mjs`, run by Vercel through `frontend/vercel.json`). The Admin dashboard needs 9 files to open instead of more than 80. The source files stay separate.
- **Exam tools and the Excel reader load only when needed** (`frontend/js/later.js`). The dashboards no longer fetch the full details of six exams that nobody has opened; the exam list is still prepared in the background, except on a slow or data-saving connection.
- **An update downloads only what changed.** The page cache keeps files whose address did not change, removes older versions of the ones that did, and no longer refreshes joined files (`sw.js` version `ah-pages-v55`).
- **Speed limits on GitHub.** Tests fail if a portal page needs too many files, kilobytes or server requests before it opens. The browser tests now open the joined site, as visitors get it, and check an update of the saved copy.
- No database change.

## V20.22 — Results approved and published by the coordinator or exam officer; administrators add assessments (26 December 2026)

- **Results are approved, then published, by the Academic Coordinator or an Exam Officer only.** A new built-in role, Exam Officer, checks results, approves them, sends them back with a reason, publishes and reopens them. Administrators still enter, upload and reopen marks but cannot approve or publish. The database refuses anything else (migration 110).
- If a mark changes after approval, or a published result is reopened, the approval is withdrawn and it must be approved again. Results already published stay published.
- A result sent back shows the reason to the tutor and to staff. Students never see staff notes.
- **Administrators can add assessments from Course results:** type Attendance, CA and Exams for one student with a note for staff, use the attendance percentage from the registers, take a register, add course notes, create an exam and set an assignment for a course's tutor.
- The Home page lists results waiting for approval and approved results to publish, for those who may do it.
- Page cache refreshed (`sw.js` version `ah-pages-v54`).

## V20.21 — One tidy "My courses" list on the Tutor Home (26 December 2026)

- The repeated course cards are replaced by one compact list, grouped by category and placed near the top of Home: one row for each course with its students, what is waiting for the tutor, and one **Open course** button. Courses with work come first; the others read "Up to date".
- What is waiting: submissions to grade, scripts to mark, exams to finish and students with marks missing. Publishing results is not listed, because the academic office does that.
- An opened course shows its Assignments, Lectures and Exams with their counts, each leading to that course. The separate "Courses" card is removed, as the list already shows it.
- No database change. Page cache refreshed (`sw.js` version `ah-pages-v53`).

## V20.20 — Grading and score limits set by the administrator (26 December 2026)

- **Website settings › Grading and score limits** (administrators only). Set how many marks Attendance, CA and Exams carry (they must add up to 100), and the grades: name, starting mark and whether it is a pass, from 2 to 10 grades.
- The rules are used everywhere: tutors' marking, result uploads and templates, Exam Portal marks, the student's results and printed result, transcripts and result statements.
- **Published results never change.** Each result keeps the rules it was published under. Before saving, the page says how many unpublished results already have marks; these are changed in proportion to the new limits, and Exam Portal marks are worked out again from the exam.
- Templates now carry the limits in their headings, so one downloaded before a change is refused instead of being read wrongly. A marking page left open during a change asks to be refreshed.
- Every change is recorded in the activity log. Database migration 109; Edge Function `student-document`. Page cache refreshed (`sw.js` version `ah-pages-v52`).

## V20.19 — CBT stage 4: question report, marks for wrong choices, exam-day rehearsal (26 December 2026)

- **Question report** (Exam › Submissions › Question report). For each question: how much of the marks candidates earned, what they chose, and whether strong candidates did better than weak ones. It points out questions whose answer key may be wrong, and can be downloaded as CSV.
- **Marks for a wrong choice** (Exam › Details). Off unless you turn it on: take off a quarter, a third, half or all of a question's marks. An unanswered question loses nothing and no exam goes below 0. Candidates are told before they start, and the rule is locked once someone has started.
- **Exam-day rehearsal**: `tests/load/exam-rehearsal.sh` lets hundreds of invented candidates start, save and submit together on a throw-away database, never the live one.
- Database migration 108. Page cache refreshed (`sw.js` version `ah-pages-v51`).

## V20.18 — CBT stage 3: question bank and random questions (26 December 2026)

- **Question bank** for each course, with topic, difficulty (easy, medium, hard) and pictures. Open it from Exam Portal › Question bank to find, add, import, edit or delete questions. Course tutors see their own courses; coordinators and administrators see all.
- **Save to question bank** copies an exam's questions into the bank; the same question is kept once. **Add from question bank** copies chosen questions into an exam. An exam keeps its own copy, so changing the bank never changes an exam.
- **Random questions** (Exam › Questions). For example "draw 10 easy questions on Walls and 5 hard ones". Each candidate gets a different set with the same number of questions and the same marks. An exam cannot be published when there are too few questions or the marks in a line differ. The set is locked once candidates start; a refresh keeps the same questions.
- Marks, totals, required answers and results count only the questions a candidate was given.
- The question template has two new optional columns, Topic and Difficulty.
- Database migration 107. Page cache refreshed (`sw.js` version `ah-pages-v50`).

## V20.17 — CBT stage 2: the exam hall (26 December 2026)

- **Exam hall tab** on every published online exam, for the tutor of the course, coordinators and administrators. It lists who has not started, is writing, is offline or has finished, with answers so far, time left and warnings, and refreshes every 15 seconds.
- **Start code** (off until you turn it on). A six-digit code the invigilator reads out; nobody can start without it. A new code can be made at any time. Refreshing on the same computer does not ask again.
- **Attendance** with a seat number, a printed list with room to sign, and an option that only candidates marked Present can start. Attendance here does not change marks.
- **Second computer alert.** If an exam is opened on another computer, the first one stops, the hall list shows an alert, and the invigilator confirms it was checked.
- Changes in the hall are written to the audit log.
- Database migration 106. Edge Function `exam-portal` updated. Page cache refreshed (`sw.js` version `ah-pages-v49`).

## V20.16 — CBT stage 1: the exam screen (26 December 2026)

- **One question at a time**, with Previous, Next and Mark for review, a question map with a colour key, a "Check your answers" page before submitting, keyboard keys (N, P, R and the option letters) and a text size control. Staff can still choose "All questions on one page" for an exam.
- **Answer options in a different order for each candidate** (new exams; existing exams keep their setting). Options such as "All of the above" stay in place, and staff can fix the order of any question. Marking is unchanged.
- **Pictures in questions** (PNG, JPG or WebP, up to 3 MB) with a description, shown to candidates, in Questions and when marking. Pictures are private.
- **Practice exam** on the Exam Portal: the same screen with five made-up questions. Nothing is saved.
- **Safer finish.** If the connection drops, the page keeps the answers, locks when time ends and sends them when the connection is back. Answers that arrive within 10 minutes of the end (0 to 60, set per exam) are kept, and the marker sees which ones arrived late and what was saved before.
- **Fixed:** after submitting one exam, a second exam started in the same tab was not saved or submitted by the page.
- Database migration 105. Edge Function `exam-portal` updated. Page cache refreshed (`sw.js` version `ah-pages-v48`).

## V20.15 — Every Home card opens its page (26 December 2026)

- **"Open course" works** (Tutor › Home › My courses by category). The button raised a hidden error since the first release. It now opens Students & Grades for that course, and each course card also links to its assignments, lectures and exams.
- **Every figure on Home opens the page it was counted from**, already filtered, in the tutor, administrator, finance, HR and student dashboards. For example "To mark" lists only the exams with work to mark, and "Admission approved" lists only admitted students. The status and course bars on the administrator Home open too. A page a person has no permission for stays a plain card.
- **Exam Portal filters** are now Draft, Open now, Scheduled, Closed and To mark, with Marking to finish and With warnings when there are any. An exam past its closing time reads "Closed", not "Published".
- **New filters:** by course on the tutor's Lectures and Assignments pages, by state on HR's Vacancies and Job applications, and "To review" and "Payment confirmed" on Applications.
- No database or Edge Function change. Page cache refreshed (`sw.js` version `ah-pages-v47`).

## V20.14 — Student Hub letterhead and complete results (26 December 2026)

- **Student Hub letterhead.** Admission letters, receipts, certificates, transcripts, exam slips and the full result carry "Student Hub" ("Student" bold charcoal, "Hub" bold orange) with the A symbol, instead of AH Consult Ltd. Receipts name AH Consult Ltd once, in the text, as the company that received the money. PDFs stored with the old letterhead are printed again the next time they are opened; the earlier files stay archived.
- **Settings › Website settings › Document letterhead** (administrators): change the name, line under it, address, telephone, email, website and logo with a live preview and one save button. The change is saved as a new style and published only when it is complete. Documents already issued do not change.
- **Results open only when complete.** A student sees marks when attendance, CA and exams are entered and published for every course they are enrolled in. Until then Home and Results list what is recorded and what is waiting, without marks. The same rule covers exam slips, the data download, transcripts and notifications.
- **The Exam Portal shows no scores.** It says "Marked" or "Result ready"; "See my full result" works as before.
- **Exam marks are filled in automatically.** When marking of an exam is finished, the student's Exams mark (out of 30) appears in the course record. With several exams in a course it is their average. A mark typed by staff is never overwritten. Attendance and CA can be saved one at a time; an incomplete result cannot be published.
- "Publish results" in the Exam Portal is now "Finish marking". On phones, labels in Course results no longer sit on the marks and every column of the exam slip fits.
- Database migration 104. Edge Functions `student-document`, `document-branding`, `document-verify` and `exam-portal` updated. Page cache refreshed (`sw.js` version `ah-pages-v46`).

## V20.13 — Results on Home, instant documents, open intakes for current students (25 December 2026)

- **Home shows published exams.** Latest results, the Results card, the progress bar and My courses counted only course records (attendance, CA and exams), so a published exam showed as "0 published". They now count both. A course with a course record is not listed twice.
- **Documents open at once.** Letters approved before V20.12 had no stored PDF and were built on the first tap. The portal and the application page now prepare and fetch them as soon as they are listed; "Issue admission letters" prepares them too. A document is requested once per visit, the browser asks permission once instead of before every request, and nothing is fetched early when the phone saves data. Phones that cannot show a PDF inside a page get the file.
- **Apply for any open intake.** A current student can apply while their programme runs. Only one application at a time can be unfinished. The Applications page lists every open intake with its closing date. "Start a new application" used to show the old application; it now opens a new form with that intake chosen.
- **Add another course while the programme runs**, not only while the intake still takes applications: until the programme length after applications close. The payment window shows the office's bank details from Payment Methods; before, students registered by the office were told to ask Finance. Finance confirmation and academic approval are unchanged.
- The Home shortcut cards no longer sit on a square block, and the payment window has softer lines in the dark theme.
- Database migration 103. Edge Functions `student-document`, `create-application`, `exam-portal`, `verify-payment`, `payment-webhook` and `document-issue` updated. Page cache refreshed (`sw.js` version `ah-pages-v45`).

## V20.12 — One exam flow, results straight after sign-in, faster pages (25 December 2026)

- **First sign-in:** a new student no longer moves back and forth between two pages. An admitted student goes straight into the Student Portal.
- **Registration ID is the first password.** Students registered by the office sign in with their email and their registration (student) ID. Nobody is made to change it; it can be changed in the Student Portal, which suggests doing so and asks for a personal password before a copy of all records can be downloaded. Accounts still on 12345678 are moved to the ID, or locked until an ID is issued. Bulk import gives the ID at once and offers a sign-in list to download.
- **Online, paper and practical exams are one flow.** "How it is taken" is a setting of the exam. For paper and practical exams the tutor presses **Enter marks**: type them, or upload the exam's own template with the same duplicate and name checks as the other uploads. A student can be marked absent, which counts as 0. Publishing names anyone who still has no mark.
- **Scores on the Exam Portal:** each score shows as soon as that exam is published. **See my full result** opens the Student Portal with the details already typed. Students who chose their own password type it once.
- **Full result:** one result slip for every course the student is enrolled on, even if it is only one. It is held back until every course is marked and published, and says which courses are still waiting.
- **Loading screens:** dashboards show the outline of the page at once. Other pages show a thin line at the top and are never covered.
- **Documents:** official PDFs are prepared when they are issued, Print uses the copy already open, and large logos are made smaller when they are uploaded. Documents already issued do not change.
- **Easier to read:** faint grey text was darkened (light theme, print and new PDFs) or lightened (dark theme) in every portal, the Exam Portal, the application pages and the result slip. Pages always print dark on white. Switched-off buttons can be read. The page tests now check this on every screen.
- Database migration 102. Edge Functions `exam-portal`, `admin-bulk-import`, `student-document`, `verify-payment` and `payment-webhook` updated. Page cache refreshed (`sw.js` version `ah-pages-v44`).

## V20.11 — Live backups and an up-to-date privacy notice (24 December 2026)

- **Backups of the live system:** `scripts/live-backup.mjs` copies the whole database and every uploaded file to the owner's computer as one encrypted file, checks it, and can prove that it restores. `scripts/schedule-backup.ps1` runs it every day. It gives up on a stalled connection and tries again.
- **System health** shows the last backup and when restoring was last tested. No backup for 3 days is a warning; 7 days is urgent and GitHub emails the owner.
- **Privacy notice:** now explains online exams and camera supervision (nothing is recorded or sent), downloading your own records, and backups. It said that downloads were not available. It remains a draft for legal review.
- Runbook, upgrade plan and version notes brought up to date.
- Database migration 101. Page cache refreshed (`sw.js` version `ah-pages-v42`).

## V20.10 — Layout review of every page (24 December 2026)

- **Tables on phones:** each record is now a card with the label on the left and its text beside it. Before, names, notes and buttons shared one row as narrow columns, down to a few letters per line, and some buttons were cut off. Fixed in every portal.
- Tables that had to be dragged sideways on phones now become cards too: calendars and their periods, role permissions, the Register many students preview, applicant feedback and the tutor's exam list.
- **Laptops:** admin pages now use the full width (a limit meant for the application form held them at 1,020px); the last button on Applications is no longer cut off; dates and Student IDs stay on one line.
- **Windows:** the HR activity and vacancy forms have full-size boxes, the Student 360° list fits, and messages appear above an open window instead of over its buttons.
- **Small phones (320px):** the Student Hub banner on the homepage shows all its words and its button, and table labels no longer break mid-word.
- **Dark theme:** the Exam page heading and the "No exam is open" notice can be read.
- "Defer a course" has one tick box per line; a course fee stays inside its sentence; status labels and menu headings are at least 11px; the calendar strip on phones shows only what is running now.
- **New automatic test** (`tests/browser/layout-check.mjs`): every push checks every page for squeezed or broken text, cut-off buttons, sideways tables and very small text.
- Page cache refreshed (`sw.js` version `ah-pages-v41`). No database change.

## V20.9 — Duplicate checks in both bulk uploads (24 December 2026)

- **Register many students:** the same person is now found even with a different email or a phone number typed another way. Same email, or same name with the same phone number or date of birth: refused, naming the student already registered. Only the name or only the phone number matches: an officer must tick "Different person" for that row.
- The check runs again at the moment of saving, so someone who registered after the preview is not created twice. Confirmations go to the activity log.
- Uploading a corrected file now replaces your own unconfirmed preview (before, every row was refused as "already staged"). Row numbers match the spreadsheet, and problems show the student's name.
- **Course results:** when a student and course appear twice, every copy is refused (before, the first was saved). A name that does not match the Student ID, or two students with the same name on one course, must be confirmed first. The tutor import has the repeat and name checks too.
- Database migration 100. Edge Function `admin-bulk-import` updated.

## V20.8 — Course results: upload, publish and share the work (24 December 2026)

- **New page, Teaching → Course results**, for administrators and the academic coordinator. Download a template that already lists the students who need marks, fill it in, upload it, check every row, save as draft.
- **Publishing course marks now has a button.** Before this, marks entered by tutors could not reach students' results, transcripts or statements. A published mark can be reopened with a reason.
- **Permission to pass on:** "Course results" is a new area in Role permissions (no access, view only, view and edit). Uploading, publishing and reopening can each be switched off for a role. The registrar starts with view only.
- **Safer uploads:** an empty mark is never read as zero, repeated rows and unknown students are reported, and a published mark is never overwritten. Every saved mark is in the activity log.
- Tutors can download the same template on Students & Grades.
- **Fixed:** giving a built-in role (Finance, Registrar, Academic, Viewer) one more area in Role permissions no longer hides its other pages.
- Database migration 099. Page cache refreshed (`sw.js` version `ah-pages-v39`). User manual updated.

## User manual (23 December 2026)

- **New illustrated manual** (`docs/manual/AH_Consult_User_Manual.pdf`): 69 A4 pages in 11 parts, for applicants, students, exam candidates, tutors and every staff role. Real screens of V20.7 on invented records, with numbered buttons that match the steps.
- `scripts/manual/` takes the pictures and builds the PDF again after a change. No page of the site changed.

## V20.7 — Real-step tests, stricter page policy (23 December 2026)

- **Fixed:** "Try again" on the Student and Tutor Portal error screens now works, and pressing Enter in the Activity log search no longer reloads the page. The live site was blocking both.
- **Real-step tests:** every push starts a complete practice system on a GitHub machine and walks one person from application to published exam result: apply, pay by transfer, finance approves, admissions approves, Student Portal, own-data download, exam, marking, result. It also checks what an applicant, another person and finance must not be able to do.
- **Stricter page policy:** the site refuses inline style blocks as well as inline scripts. The portal tests now run under the live site's own policy.
- **Picture comparison:** every push reports which portal pages look different from the last version. It only reports.
- Tools updated: supabase-js 2.121.0, fflate 0.8.4, eslint, globals and jsdom. `read-excel-file` stays at 5.8.5: version 9 returns data differently and 5.8.5 has no known vulnerability.
- Page cache refreshed (`sw.js` version `ah-pages-v38`).

## V20.6 — Alerts, own-data download, record keeping; Google Sheet copy removed (23 December 2026)

- **Google Sheet copy removed entirely:** the page, two server functions, the database queue and triggers, the scripts and the set-up steps (migration 095). CSV downloads stay. The spreadsheet itself is not touched.
- **Failure alerts** (migration 096): the system checks itself every five minutes for stuck payments, failing payments or jobs, server errors, messages that are not sent and a closed application form. Alerts are on System health, and on Home for administrators. They close by themselves.
- **Outside watch:** GitHub opens the live site every half hour and emails the owner if it does not open or an urgent alert is waiting.
- **Download my information** (migration 097) in the Student Portal profile and on the application page. Asks for the password again; gives one readable file, and a data file. Each download is in the activity log.
- **Record keeping** (migration 098), Settings, administrators only: how long unpaid applications, sent messages, read notices, WhatsApp messages and exam device details are kept. Every rule starts **switched off** and shows how many records it would clear first.
- **Backup practice:** every push backs up a practice database, restores it and compares the two.
- "Application questions" and "Record keeping" can be hidden per role in Role permissions.
- Page cache refreshed (`sw.js` version `ah-pages-v37`).

## V20.5 — Application question editor (23 December 2026)

- **New page, Admissions → Application questions**, for administrators and registrars. Reword the standard questions, or add your own: short or long answer, choose one, choose several, Yes or No, number, date.
- Each added question can be required or optional, asked at any step, moved, hidden, and asked of everyone or only of people who choose certain courses.
- **Draft, preview, publish.** Applicants see nothing until Publish. Earlier versions are kept and can be used again. Two people cannot overwrite each other's draft. Every change is in the activity log.
- **Protected:** the standard questions can be reworded but not removed. Questions about passwords, bank details or identity numbers are refused by the page and by the database. A reminder appears above five added questions; the limit is 20.
- Added questions appear in the Student Hub window and on the full application page, are checked again by the database, and are shown on the applicant's final check.
- **Answers** are stored with the wording that was asked, so later changes never alter an earlier application. They appear in the applicant's record and as extra columns in the CSV export.
- Database migration 094 (`application_form_versions`, `applications.extra_answers`). Page cache refreshed (`sw.js` version `ah-pages-v36`).

## V20.4.6 — New application window design (23 December 2026)

- **Laptops:** a dark side panel shows the five steps, the chosen course and the total. **Phones and tablets:** one line ("Step 2 of 5 · Next: Contact") with a progress bar, and the course and total above the buttons.
- **Course:** a small drawing for each course, and long names such as "Lumion/Animation" break at the slash; someone coming from a course card sees that course with "Choose a different course". The Full Package no longer chooses courses for the applicant.
- **Date of birth** is day, month name and year; **gender** is two large buttons.
- **Photo:** face outline, what to do and avoid, and "Take a photo" on phones.
- **Payment:** three numbered steps, and Copy buttons for the amount, account number and reference.
- **Finish:** a success page with the student ID and what happens next; it stays open until the applicant moves on.
- The same questions and answers are saved as before. Page cache refreshed (`sw.js` version `ah-pages-v35`).

## V20.4.5 — Apply now, sharing pictures and photo areas (23 December 2026)

- **Apply now** (menu on every Student Hub page, first screen, "How it works" and How to apply) opens the application window at `/student-hub#apply`. The applicant chooses a category or the Full Package, then a course, and continues. Applying from a course in the list still opens with that course chosen.
- **Sharing on WhatsApp, Facebook, LinkedIn and X:** the homepage, Student Hub, four service pages, careers and application pages now have a large preview picture, title and description. Addresses are complete, which these apps need. `node scripts/make-share-images.mjs` redraws the pictures.
- **Service pages:** a line drawing of each service replaces the empty dark box. A photograph published in Website settings covers it.
- **Homepage "Our work":** one designed panel with a link to the enquiry form replaces the bare "will appear here" note until project photographs are published.
- **Tests:** browser checks cover the sharing tags, the picture files and the photo areas, with and without photographs.
- Page cache refreshed (`sw.js` version `ah-pages-v33`).

## V20.4.4 — Order and direction (22 December 2026)

- **Student Hub** lists each course once. The first level is open and opening another closes it, so the page is much shorter. Search still opens every level with a match.
- **Homepage** shows the services once, with one main button, "Start an enquiry".
- **Tutor home** starts with "Needs attention" and "Upcoming lectures"; the figures follow.
- **Admin on phones:** application filters sit behind one button, bulk actions appear once a record is ticked, and application and course records are short cards. The course list comes before the registration form, which opens from a button.
- **HR home** lists what needs doing today, open vacancies, the latest applicants and coming activities.
- **Portal footer in the dark theme on wide screens:** the links no longer sit on a white box (introduced in V20.4.3).
- **Tests:** browser checks cover all of this, and now open the HR workspace in light and dark at three widths.
- Page cache refreshed (`sw.js` version `ah-pages-v32`).

## V20.4.3 — One consistent design (22 December 2026)

- **One orange, one button shape** on every page (`css/brand.css`): the same tone with white text, rounded corners and sentence case. A brand colour saved under Website & Branding, or a personal accent colour, still replaces it.
- **Two header menus only:** one for AH Consult pages (button "Start an enquiry") and one for Student Hub pages (Student login, Staff login, "Apply for training"). Careers no longer shows two similar buttons.
- **Portal footer on phones** is centred on one row; the stray line is gone.
- **Calendar strip** stays hidden when nothing is running or coming up.
- **Returning students** get their own sign-in welcome and tab title on `/apply#signin`.
- **Tests:** browser checks now cover button colour and shape, header menus, the sign-in page, the portal footer and the calendar strip.
- Page cache refreshed (`sw.js` version `ah-pages-v31`).

## V20.4.2 — Public page fixes (22 December 2026)

- **Student Hub on phones:** the "Jump to" row scrolls inside itself again, so the page fits the screen and every shortcut can be reached.
- **How to apply:** the course list and the guide text saved by staff load again (the page started before its settings file).
- **No more jumping while loading** on Exam Portal, Apply, Careers, How to apply and the payment page.
- **Exam Portal:** the appearance button sits beside the Menu button and no longer covers text.
- **Payment page redesigned:** one tidy card, normal-size buttons, clearer dates; the old "CAD Training Programs" banner is gone. Payment rules are unchanged.
- **Readable small text** on dark bands and the password reset page.
- **Tests:** `npm run test:public` opens every public page at four widths. GitHub runs it on every push.
- Page cache refreshed (`sw.js` version `ah-pages-v30`).

## V20.4.1 — Application forms, stage 2: short steps (22 December 2026)

- Both application forms use the same five steps: Course, About you, Contact, Photo (and account for new applicants), Check and pay. No step asks for more than six answers.
- Each step checks only its own answers. Everything typed, chosen or uploaded stays in place when moving back and forward, and `/apply` reopens at the step the applicant left.
- The final check has Edit links that open the right step and come straight back.
- "Confirm password" is removed; one password with a Show button remains.
- The information collected, the age and phone rules, required consent, saved data and payment are unchanged.
- Browser checks now walk every step of both forms, including payment, bank transfer notice and submission in the window.
- Page cache refreshed (`sw.js` version `ah-pages-v29`).

## V20.4.0 — Application forms, stage 1 (22 December 2026)

- **Dark theme on the application page fixed.** Titles, labels, steps, review, payment, status, receipts and profile are readable again.
- **Phones:** the account menu stays folded behind a Menu button, so the form comes first. Each step opens at the top of the page.
- **Clearer messages in both forms** (`frontend/js/form-errors.js`): a message appears when a changed field is left with a mistake, goes away once fixed, and is linked to its field for screen readers. Continue moves to the first message on the page. A missing date of birth no longer shows the age rule.
- **Apply now window:** choosing another course keeps the password, the details and the place on the page. The password is never stored on the device.
- **The WhatsApp consent tick is remembered** when an applicant leaves before finishing the step.
- **Tests:** `tests/unit/form_errors.test.mjs`, and `npm run test:forms`, which completes both forms in a real browser on phone, tablet and laptop, light and dark, with accessibility checks. GitHub runs it on every push.
- **Page cache refreshed** (`sw.js` version `ah-pages-v28`). The information collected, the validation rules and the payment steps are unchanged.

## V20.3.13 — Safer exam results export (22 December 2026)

- **Security: the exam results CSV has the same protection as the applications export.** A candidate name, email, ID or feedback that a spreadsheet would run as a formula is exported as plain text. Scores and ordinary text are unchanged.
- **Tests:** `tests/unit/csv_export_safety.test.mjs` runs the exam export with hostile text, and fails if a new CSV export is added without protection.
- **Page cache refreshed** (`exam-manager.js?v=14`, `sw.js` version `ah-pages-v27`).

## V20.3.12 — Admin dashboard split: Applications (22 December 2026)

- **Applications moved to its own file,** `frontend/js/admin/applications.js`: the list, details window, bulk actions and export. It is the twenty-second area and the last large page taken out of `admin-dashboard.js`.
  - Safeguards are unchanged: admitted students cannot be deleted, a rejection needs a note, bulk actions stop at 25 records, and bulk deletion needs a written reason and the typed confirmation.
- **Security: safer CSV export.** Answers typed by applicants that a spreadsheet would run as a formula (for example, starting with `=`) are now exported as plain text. Phone numbers are unchanged.
- **Safer bulk actions:** if some ticked applications are hidden by the search or filters, the confirmation now says how many.
- **Fixed:** a bulk rejection without a reason showed a message about deletion, and the archive message pointed to a menu that no longer exists.
- **Tests:** `tests/unit/v20_2_admin_split_applications.test.mjs` covers every decision and bulk action, and opens the full dashboard as a registrar.
- **Page cache refreshed** (`sw.js` version `ah-pages-v26`).

## V20.3.11 — Admin dashboard split: Payments, Course enrolment (22 December 2026)

- **Two pages moved to their own files:** `frontend/js/admin/payments.js` (payment approval, queries and official receipts) and `enrolment.js` (extra courses). They are the twentieth and twenty-first areas taken out of `admin-dashboard.js`.
  - Money rules are unchanged: the database decides who may approve, Finance confirms an extra-course payment before an academic officer, registrar or administrator activates the course, and a receipt reissue needs a written reason.
- **Clearer for view-only staff:** staff who can view but not change payments (such as the registrar) no longer see Approve and Query buttons, or a receipts panel, that the database always refused. They see "Finance review required".
- **Fixed:** leaving the reason blank when querying or declining an extra course did nothing. The page now asks for the reason.
- **Tests:** `tests/unit/v20_2_admin_split_payment_review.test.mjs` covers each decision, role, refusal, cancelled reason and receipt reissue.
- **Page cache refreshed** (`sw.js` version `ah-pages-v25`).

## V20.3.10 — GitHub action updates can pass (22 December 2026)

- **Updates to GitHub's own actions failed for the same reason** as the package updates: they change `.github/workflows/ci.yml`, which was on the release checksum list. It is no longer listed.
- **Actions updated** to `checkout@v7`, `setup-node@v7` and `gitleaks-action@v3`. Future action updates arrive as one grouped pull request a month.
- **Steadier test:** the Document designer test waits for its requests to finish instead of a fixed time, so a busy computer cannot make it fail.

## V20.3.9 — GitHub checks repaired; Document designer in its own file (22 December 2026)

- **GitHub failure emails: causes fixed.**
  - Automatic dependency updates could never pass, because the release checksum list included `package.json` and `package-lock.json`, which every update changes. npm verifies packages through the lock file, so the two files are no longer listed.
  - Dependabot now sends one grouped update a month. Major versions and packages compiled into `frontend/vendor` are upgraded by hand; security updates are still raised.
  - The 20 December failures came from a migration that used a column missing from the test database (fixed in V20.1). `npm run test:sql` now runs GitHub's database checks locally in Docker, so this is found before pushing.
- **Fixed: the undefined-name check was checking nothing.** Since script addresses began with `/js/`, it found 0 pages and still passed. It now reads all 25 pages with scripts, and fails if it cannot find them.
- **Fourteen database test files were never run by GitHub.** They cover recruitment, roles, website access, communication channels and document identities. All pass and are now part of the suite.
- **GitHub actions updated** to `checkout@v5` and `setup-node@v5`, ahead of the Node.js 20 shutdown.
- **Document designer moved** to `frontend/js/admin/document-designer.js`, the nineteenth area taken out of `admin-dashboard.js`. It is still for administrators only.
  - **Fixed:** switching saved styles quickly could show the previous style's logo, and leaving the page while styles were loading caused a hidden error.
- **Tests:** `v20_2_admin_split_designer` and `ci_checks_really_run` are new; four older designer tests now read or run the real page file.
- **Page cache refreshed** (`sw.js` version `ah-pages-v24`).

## V20.3.8 — Admin dashboard split: Role permissions, Website settings, Homepage gallery (22 December 2026)

- **Three pages moved to their own files:** `frontend/js/admin/roles.js`, `website.js` and `gallery.js`, the sixteenth to eighteenth areas taken out of `admin-dashboard.js`. The photo upload that Website settings and the gallery share is in `site-assets.js`.
  - Permissions are unchanged: website controls still need an administrator or an explicit Operations grant, and the gallery still needs the gallery permission.
- **Fixed: "Reset to defaults" could say "Saved" when it was refused.** Resetting colours and fonts now shows the server's error and keeps the current settings.
- **Fixed:** if removing a page photo in Website settings fails, the reason is now shown.
- **Tests:** `tests/unit/v20_2_admin_split_roles_website.test.mjs` is new. The role editor, gallery and Operations dashboard tests now run the real page files instead of code cut out of the dashboard.
- **Page cache refreshed** (`sw.js` version `ah-pages-v23`).

## V20.3.7 — Admin dashboard split: Users & accounts, Restricted deletion (22 December 2026)

- **Two pages moved to their own files:** `frontend/js/admin/users.js` (staff approval, roles, suspension, access codes, Sheet sync and the optional two-factor panel) and `restricted-deletion.js`. They are the fourteenth and fifteenth areas taken out of `admin-dashboard.js`.
  - Safeguards are unchanged: both pages are for administrators only, you cannot change or delete your own account, and every deletion goes through the same dialog (typed confirmation and a written reason).
- **Fixed: a refused role change stayed on screen.** If the server refuses a new role, the list now goes back to the person's real role instead of showing the one that was not saved.
- **Fixed:** a search still pending on Restricted deletion no longer redraws the page after you leave it, the search box has a label for screen readers, and the page now points to "Users & accounts" by its current name.
- **Tests:** `tests/unit/v20_2_admin_split_users_deletion.test.mjs` covers staff decisions, access codes, sync errors, who can be deleted, search and guarded maintenance.
- **Browser checks steadier:** they now wait up to 5 seconds for a page heading, because the Exam Portal draws its heading after its data arrives and a busy computer could miss it.
- **Page cache refreshed** (`sw.js` version `ah-pages-v22`).

## V20.3.6 — Admin dashboard split: Activity log, Careers data deletion requests, Application archives (22 December 2026)

- **Three pages moved to their own files:** `frontend/js/admin/activity.js`, `careers-deletion.js` and `archives.js`, the eleventh to thirteenth areas taken out of `admin-dashboard.js`. They work the same, for the same roles, and show "This page did not load. Refresh the page to try again." if a file is missing.
  - Permanent deletion still needs an administrator, a confirmation, and the `recruitment-delete` function; nothing about who may delete has changed.
  - Activity log now explains itself if a role may not open it or its list file did not load, instead of staying on "Loading activity…".
- **Tests:** new `tests/unit/v20_2_admin_split_archives_activity.test.mjs`; `recruitment_deletion_ui.dom.test.mjs` now runs the real page file and also checks that other staff load nothing.
- **Page cache refreshed** (`sw.js` version `ah-pages-v21`).

## V20.3.5 — Admin dashboard split: Release checks, Reports & analytics, Google Sheet copy (22 December 2026)

- **Three pages moved to their own files:** `frontend/js/admin/release-checks.js`, `reports.js` and `sheet-sync.js`, the eighth to tenth areas taken out of `admin-dashboard.js`. They work the same, for the same roles, and show "This page did not load. Refresh the page to try again." if a file is missing.
  - A figure the server does not return now shows a dash instead of "undefined" on Reports & analytics and Google Sheet copy.
  - After "Process pending jobs", the delayed refresh is skipped if you have already left the Google Sheet copy page, so it cannot redraw another page while you are using it.
- **Tests:** `tests/unit/v20_2_admin_split_reports_system.test.mjs` covers the figures, roles, errors, confirmations and the delayed refresh.
- **Page cache refreshed** (`sw.js` version `ah-pages-v20`).

## V20.3.4 — Admin dashboard split: System health (22 December 2026)

- **System health page moved to its own file** (`frontend/js/admin/health.js`), the seventh area taken out of `admin-dashboard.js`. It works the same: the counts come from `system_health_snapshot`, only for staff whose role may see system health, using the dashboard's quick-reload cache.
  - A count the server does not return now shows a dash instead of the word "undefined". Values are escaped.
  - The heading now matches the menu ("System health").
- **Tests:** `tests/unit/v20_2_admin_split_health.test.mjs` checks the nine counts, a zero, a missing count, escaping, an error, and that nothing loads for staff who may not see it.
- **Page cache refreshed** (`sw.js` version `ah-pages-v19`).

## V20.3.3 — Admin dashboard split: Deferral requests (22 December 2026)

- **Deferral requests page moved to its own file** (`frontend/js/admin/deferments.js`), the sixth area taken out of `admin-dashboard.js`. It works the same: requests are listed with the student, intake, courses, reason and any office note; staff who may decide admissions approve or reject (a rejection needs a note) through `admin_review_deferment`.
  - The Approve and Reject buttons are now locked while a decision is saved, so a double click cannot send it twice. They come back if saving fails.
  - The dashboard shows "This page did not load. Refresh the page to try again." if the file is missing.
- **Tests:** `tests/unit/v20_2_admin_split_deferments.test.mjs` checks the list (names, escaping, states, notes), who sees the buttons, approving, rejecting with and without a note, the save lock and errors.
- **Page cache refreshed** (`sw.js` version `ah-pages-v18`).

## V20.3.2 — Tutor Portal: 3 areas with card pages (22 December 2026)

- **Shorter Tutor Portal menu.** Tutors see 3 entries instead of 11: Home, Teaching and Account. Feedback moved from its own Engagement group into Account.
  - Teaching and Account each open a page of cards, one per page, with an icon and a one-line description.
  - The Assignments card and the Teaching entry show how many submissions are waiting to be marked.
- **Nothing lost:** every page keeps its address (`/tutor#grades`, `#xportal`, …), and the page trail links back to the area. It uses the same shared card mode as the Student Portal.
- **Tests:** the browser run confirms all 11 tutor pages are reachable through the cards, and that every page opens at its own address in all portals. `v20_3_portal_hubs.test.mjs` checks the tutor areas and card texts.
- **Page cache refreshed** (`sw.js` version `ah-pages-v17`).

## V20.3.1 — Student Portal: 4 areas with card pages (22 December 2026)

- **Shorter Student Portal menu.** Admitted students see 4 entries instead of 16: Home, Learning, Results (the former Progress group) and My account.
  - Learning, Results and My account each open a page of cards, one per page. Each card shows an icon, the page name and a one-line description.
  - The Assignments card and the Learning entry show how many assignments are still to do.
- **Applicants who are not admitted yet** keep their short menu: Home, Applications and My account.
- **Nothing lost:**
  - Every page keeps its own address (`#courses`, `#defer`, …), and each area page has one too (`#area-learning`).
  - The page trail links back to the area (Home › Learning › Lectures).
  - A page named like its area is not repeated (Home › Results).
- **Shared shell:** the card mode lives in `portal-core.js` as an opt-in setting, so the Tutor Portal can switch with a small change. The Tutor Portal and HR workspace menus are unchanged for now.
- **Fixed: a large empty gap above short pages** in the Student and Tutor portals on wide screens. A shared style centred the page area vertically inside the portal layout; there it now centres only horizontally (`components.css`, `.v18 .shell>main`). Sign-in and other pages are unchanged.
- **Tests:**
  - New `tests/unit/v20_3_portal_hubs.test.mjs` runs the real shell for an admitted student, an applicant, a one-page area and the unchanged grouped menu.
  - The browser run confirms all 16 student pages are reachable through the cards (2,032 checks, all passing).
- **Page cache refreshed** (`sw.js` version `ah-pages-v16`).

## V20.3 — Admin dashboard: 7 areas with card hubs (22 December 2026)

- **Shorter admin sidebar.** The menu now lists 7 areas instead of about 29 pages: Home, Admissions, Students, Teaching, Finance, Reports and Settings. The Website group moved into Settings, and Application archives moved to Students.
- **Hub pages.** An area with two or more pages for the signed-in person opens a page of cards, one per page. Each card shows an icon, the page name, its one-line purpose and a count when work is waiting (payments, forms, deferral requests, extra courses, staff approvals). The sidebar area shows the total. Settings cards are grouped under People & access, Website, Documents & messages, and System & data.
  - If a role can see only one page in an area, the area link opens that page directly.
  - Cards are real links to each page's own address (`#apps`, `#payset`, …), so existing bookmarks and deep links still work, and Ctrl-click opens a new tab.
  - The page trail links back to the area hub (Home › Teaching › Tutors).
  - "Find a page" still searches every page by name or purpose and lists the matches under the box; Enter opens the first match.
  - Roles and permissions are unchanged: cards follow the same rules as the old menu.
  - Cards are one column on phones and two or three on wider screens. They support the keyboard, the dark theme and reduced motion.
- **Shared component** `frontend/js/hub-cards.js` and `frontend/css/hub-cards.css`, to be reused for the Student and Tutor portals.
- **Tests:**
  - New `tests/unit/v20_3_hub_cards.test.mjs`.
  - The portal browser run now also follows every hub card, clicks a card and the trail link back, checks Find a page, and signs in as finance staff to confirm no administrator-only page is offered.
  - It confirms all 29 admin pages are reachable (1,846 checks, all passing).
- **Page cache refreshed** (`sw.js` version `ah-pages-v15`).

## V20.2.6 — Admin dashboard split: Student documents (21 December 2026)

- **Student documents page moved to its own file** (`frontend/js/admin/documents.js`), the fifth area taken out of `admin-dashboard.js` (now about 955 lines). It works the same: admitted students are listed with a link to their documents in Student 360, the search opens Student 360, and academic officers and registrars check eligibility and record issuance decisions (an ineligible record, a missing evidence note or a declined confirmation records nothing). Administrators still cannot approve academic awards by default. The shared Student 360 panel stays in the dashboard; the page now only looks inside its own area of the screen.
  - The dashboard shows "This page did not load. Refresh the page to try again." if the file is missing.
- **Tests:** `tests/unit/v20_2_admin_split_documents.test.mjs` checks the student list (admitted, not archived, escaped), opening Student 360, the decision button by role, the eligibility check, the evidence-note and confirmation guards, the recorded decision and a refused decision. The shared test helper `tests/unit/source.mjs` now includes the page files a page loads from `frontend/js/admin/`, so older checks follow code that has moved there.
- **Page cache refreshed** (`sw.js` version `ah-pages-v14`).

## V20.2.5 — Tutor courses saved in one step (21 December 2026)

- **Fixed: saving a tutor's courses could leave them with none.** Admin dashboard → Tutors → Assign courses used to remove all of a tutor's courses and then add the ticked ones back as two separate requests. If the second request failed or the connection dropped, the tutor kept no courses, and a failed removal went unnoticed.
  - New database function `admin_set_lecturer_courses` (migration 093) saves the whole set in one step: either everything is saved or nothing changes. It removes only unticked courses, adds new ones, ignores duplicates and blanks, and refuses unknown courses or tutors.
  - Same permission as before (write access to Tutors: administrators and academic staff by default). Every change is written to the activity log with the tutor's name and the courses; saving an unchanged set is not logged.
  - If a save is refused, the dialog stays open with the ticks kept so it can be corrected and saved again.
- **Tests:** `tests/sql/v20_2_lecturer_courses_regression.sql` (18 checks: replacing the set, refused saves leave courses in place, viewer and tutor refused, audit entries, grants) runs in the SQL suite; the Tutors unit test now checks that courses are saved in one call and never by direct table writes.
- **Page cache refreshed** (`sw.js` version `ah-pages-v13`).

## V20.2.4 — Admin dashboard split: Tutors (21 December 2026)

- **Tutors page moved to its own file** (`frontend/js/admin/tutors.js`), the fourth area taken out of `admin-dashboard.js` (now about 980 lines). It works the same: staff with lecturer access link a registered tutor account or add a new tutor, assign courses, plan a lecture, activate or deactivate (with access blocked when inactive) and delete (with a warning); everyone with access sees each tutor's students, lectures, assignments, rating and comments. The page now only looks inside its own area of the screen.
  - The dashboard shows "This page did not load. Refresh the page to try again." if the file is missing.
  - The "Search registered tutor" box now has the same style as the other fields and a label for screen readers, and course tags whose names wrap onto several lines keep their text clear of the edge (softer corners; dark-theme border).
- **Tests:** `tests/unit/v20_2_admin_split_tutors.test.mjs` checks the figures per tutor, escaping of names and comments, read-only access, linking versus adding, course assignment, lecture planning checks, activate, delete and a refused change.
- **Page cache refreshed** (`sw.js` version `ah-pages-v12`); `admin-dashboard.css` and `appearance.css` load at `?v=20.2.4`.

## V20.2.3 — Admin dashboard split: Start dates (21 December 2026)

- **Start dates (intakes) page moved to its own file** (`frontend/js/admin/intakes.js`), the third area taken out of `admin-dashboard.js` (now just under 1,000 lines). It works the same: staff with intake access create a start date, change its dates, close it now (with a warning) or reopen it once the closing date is in the future; read-only staff see the dates locked. The page now only looks inside its own area of the screen.
  - Shows "1 application" instead of "1 applications".
  - The dashboard shows "This page did not load. Refresh the page to try again." if the file is missing.
- **Tests:** `tests/unit/v20_2_admin_split_intakes.test.mjs` checks Open, Scheduled and Closed states, counts, escaping, read-only access, the create checks (required fields, closing after opening), saving dates, close and reopen, and a refused change. The portal browser checks now include a scheduled and a closed start date.
- **Page cache refreshed** (`sw.js` version `ah-pages-v11`).

## V20.2.2 — Admin dashboard split: Courses (21 December 2026)

- **Courses page moved to its own file** (`frontend/js/admin/courses.js`), the second area taken out of `admin-dashboard.js` (now about 1,000 lines, down from 1,100). The governed course catalogue works the same: officers save drafts with the code preview and fee checks, only the author edits a draft, an independent administrator approves or rejects (with a reason), publishes and retires, and administrators confirm Full Package eligibility. The database still enforces every rule.
  - The dashboard shows "This page did not load. Refresh the page to try again." if the file is missing.
  - Fixed a capital letter in the page introduction ("New codes have one to four letters…").
- **Tests:** `tests/unit/v20_2_admin_split_courses.test.mjs` checks who sees which button, escaping of course names, the code preview, form checks, each database call (create, edit draft, review, reject with reason, publish, retire, Full Package) and a refused call. `v18_7_3_governed_course_workflow` now reads the dashboard and the Courses file together. The portal browser checks now include a draft and an approved course.
- **Page cache refreshed** (`sw.js` version `ah-pages-v10`).

## V20.2.1 — Admin dashboard split begins: Payment methods (21 December 2026)

- **Payment methods page moved to its own file** (`frontend/js/admin/payment-methods.js`), the first step in splitting the 1,100-line `admin-dashboard.js` into smaller files that are easier to change safely. The page looks and works the same: add, edit, test, make active (with the live-money warning), enable/disable and delete still go through the `admin-settings` function, and other roles still see it read-only.
  - The dashboard passes the page only what it needs, and shows "This page did not load. Refresh the page to try again." if the file is missing.
  - The "(write-only)" note next to secret key fields is now darker for readability.
- **Tests:** `tests/unit/v20_2_admin_split_payments.test.mjs` checks rendering, escaping of provider text, each button's server action, secrets kept out of saved settings, and view-only access. The portal browser checks now include two sample payment methods.
- **Page cache refreshed** (`sw.js` version `ah-pages-v9`).

## V20.2 — Portal checks on every page, accessibility and dark-theme fixes (21 December 2026)

- **Every portal page checked automatically.** `npm run test:portals` opens all pages of the Student Portal (16), Tutor Portal (11) and Admin dashboard (29) with synthetic data, at phone, tablet and laptop widths, in light and dark themes (1,120 checks). A page fails on sideways scrolling, a script error, a missing page heading, a theme that did not apply, or a serious or critical accessibility finding (axe, WCAG 2 A and AA). The check also runs in CI (`portals-browser` job).
- **Accessibility fixes found by the checks:**
  - Form fields without a visible label now have one for screen readers (tutor score, lecture, assessment and filter fields; admin filters; student deferral form).
  - The account button reads its name and "account menu" instead of only "account menu"; on phones the name stays available to screen readers.
  - Scrollable detail boxes in the Student Portal can be reached with the keyboard.
  - Low-contrast grey text was darkened (footers, "none" badges, "No image" placeholders, the website settings index).
- **Dark theme fixes:** muted text, card numbers, exam tabs, step markers, calendar labels, document designer cards, integration guide code, image thumbnails, the website settings index, retention hints and activity log details now have readable contrast. The theme preview button picks a text colour that stays readable on the chosen colour.
- **Document designer:** small text inside the design thumbnails and live preview now shrinks with the page instead of overflowing it.
- **HR evidence review uses the shared AI settings.** When Admin dashboard → AI assistant has an OpenAI key and model, the recruitment AI evidence review uses them; the server secret remains the fallback.
- **Browser library updated:** `supabase-js` 2.118.0 → 2.120.1.
- **Page cache refreshed** (`sw.js` version `ah-pages-v8`) and changed styles and scripts load at `?v=20.2`.

## V20.1 — Attendance register and course materials library (21 December 2026)

- **Attendance register (migration 092).** Tutors open **Attendance → Take a register** for any lecture that has taken place and mark each admitted student Present, Late, Absent or Excused, with an optional note (for example the reason for an absence).
  - One tap per student, "Mark everyone not yet marked as present", and a save bar that stays in view on phones; only changed marks are sent.
  - Registers open on the lecture date, list only students admitted to that course and intake, and every save is written to the activity log.
  - Attendance % = (present + late) ÷ marked lectures that were not excused.
- **Students see their attendance** on a new **Attendance** page in the Student Portal: percentage per course, counts, and their recent lectures with each mark.
- **Course summary and export.** Tutors (Attendance → Course summary) and staff (Admin dashboard → Teaching → **Attendance**: administrators, academic, registrar, operations and viewer roles) see each student's percentage for a course and intake, with students below 75% counted, and can export it to Excel (CSV, with formula-like cells made safe).
- **Course materials library.** Tutors publish notes, slides and files (up to 10 MB: PDF, Word, PowerPoint, Excel, images, CAD, ZIP) for a course, for all intakes or one intake, on a new **Course materials** page; administrators and academic staff can do the same for any course from the Admin dashboard.
  - Students admitted to the course open them from **Course materials** in the Student Portal, grouped by course, through links that last 10 minutes.
  - Files stay in the existing private `materials` bucket. The existing file-access check now also covers the library, so students of other courses or intakes, applicants and other tutors cannot open them.
  - The publisher (or administrators and academic staff) can remove a material; the file is removed too.
- **Page cache refreshed** (`sw.js` version `ah-pages-v7`) so returning users get the new menus on their first visit.
- **Student Portal menu:** "Lectures and materials" is now **Lectures**, next to the new **Course materials** and **Attendance** pages.
- **Dark theme and phones:** all new screens were checked at 375px and at laptop width in light and dark themes, with no sideways scrolling.
- **Tests:** `tests/sql/v20_1_attendance_materials_regression.sql` (38 checks: who can open and mark registers, future lectures, enrolment, intakes, file access, reports and grants) and `tests/unit/v20_1_attendance_materials.test.mjs`. The SQL test database stand-in now has `auth.users.last_sign_in_at` and `auth.mfa_factors`, and the reviewed public `public_pages` table (How to apply) is on the security-posture allow-list, so the full SQL suite runs again.

## V20.0 — Allowed website for server functions, staff two-factor overview, next-upgrades plan (20 December 2026)

- **Upgrade plan.** [`docs/UPGRADE_PLAN_V20.md`](docs/UPGRADE_PLAN_V20.md) sets out the next big upgrades after a full review: V20.0 security, V20.1 attendance register and course materials, V20.2 end-to-end tests and dashboard split, V20.3 failure alerts and uptime checks, V20.4 self-service data export, plus the owner actions code cannot do.
- **Allowed website for the server functions.** The `ALLOWED_ORIGINS` secret is set to `https://ahconsultportal.vercel.app`, so browsers on other websites cannot call the Edge Functions (localhost stays allowed for local testing).
- **Two-factor sign-in for staff stays optional** (owner decision). Staff are offered an authenticator app at sign-in and can skip it, as before.
  - New panel in Admin dashboard → Users & accounts: which staff have set up an authenticator, and since when (migration 091, `staff_two_factor_status()`, administrators only).
  - **Reset** removes a staff member's lost authenticator so they can set up a new one (admin-settings `mfa_reset`). Administrators only, from a session that passed their own authenticator code, never for themselves; recorded in the audit log.

## V19.4 — Calmer, clearer public pages: no flicker, redesigned Student Hub, compact footers (20 December 2026)

- **Flicker removed from the public pages.** Three causes were found on the live Student Hub:
  - the full-screen "Loading…" card appeared after 0.45 seconds on slower phones and then faded out, so the page flashed on every visit. Public reading pages (home, Student Hub, How to apply, services, careers, recruitment, privacy, terms, 404) now open straight away; sign-in pages and dashboards keep the card;
  - the header slid away or back after only 6 pixels of scrolling, so finger movement and the bounce at either end of a page made it flicker. It now moves only after a deliberate scroll (56px down to hide, 28px up to show) and ignores the bounce;
  - the gallery blurred and dimmed seven photographs with filters and animated them every few seconds, which phones repaint on every frame. It now moves with size and transparency only.
- **Student Hub redesigned (`student-hub.html`, `css/student-hub.css`).** A clear order: welcome with three key facts, "What would you like to do?" (apply, student login, how to apply), courses at a glance, the full course catalogue, how it works in four steps, key dates, gallery, about and contact. On a phone the page is about a fifth shorter (9,141 instead of 11,687 pixels with the live courses), the jump row is one scrolling line without duplicates, and buttons are full width.
- **Compact footer on every public page.** On phones the links sit in three short columns under the logo, about 440 pixels tall instead of more than a full screen (1,057 pixels). The link groups were tidied: AH Consult (About, Services, Projects, Careers), Student Hub (Courses, How to apply, Student login, Exam Portal) and Support (Contact, Verify a document, Privacy, Terms). Website contact details appear as their own row.
- **Clean page addresses everywhere.** Every link and script now uses addresses without ".html" from the site root (for example `/how-to-apply`, `/apply#signin`, `/` for the home page), and styles, scripts and images load from `/css/…`, `/js/…` and `/assets/…`. This fixes the unstyled `/services/architecture` pages, whose relative file paths pointed to `/services/css/…`. The page cache (`sw.js`, `ah-pages-v6`) sends old `.html` bookmarks to the clean address, so the address bar never shows ".html". The local preview server (`scripts/local_server.py`) now serves every page at its clean address and redirects `.html` addresses like Vercel does.
- **"Already applied? Sign in" on the How to apply page goes straight to student sign-in** (`/apply#signin`) instead of the Student Hub's sign-in section.
- **Dark theme fixes for signed-in pages (`css/appearance.css`, v2).** Exam result cards in the Student Portal and the result-slip toolbar buttons now follow the dark theme; the printable slip itself stays paper-white. The course details editor, course steps and first sign-in password dialog were checked in dark mode at phone width.
- **Home and services pages redesigned to match the Student Hub.**
  - Home (`index.html`): welcome with the four services at a glance, the service cards, how we work in three steps, about, projects, AH Student Hub and contact. Service cards are rounded and, on phones, show the number beside the title.
  - Services pages (architecture, construction, interior design, consultancy): welcome with the enquiry button, what is included as cards, how to begin in three numbered steps, links to the other three services, and a closing call to action. The menu now marks Services as the current section and includes Careers, as on the home page.
- **Medium type across public pages (`css/public-refresh.css`).** 16px body text, headings of about 30px on phones and up to 48px on computers, and shorter section spacing on phones.

## V19.3 — Student Hub course catalogue, one-window application, How to apply page and results in the Student Portal (20 December 2026)

- **Published courses show again on the Student Hub (`#training`).** Visitors who are not signed in were refused with "permission denied for function can_read", because the course read rule called a staff-only check. Migration 090 splits it: anyone may read published, active courses; staff still read every course through their permissions.
- **Staff login only in the header.** The staff card was removed from the Student Hub page; "Student login" and "Staff login" stay in the header.
- **Grouped course catalogue (`#register`).** Courses are grouped as Beginner, Intermediate, Professional and Full Package; every group is open on the first visit and on reload, with a search box and Open all / Close all. Each course opens to show Apply now, Check payment status and its full details (overview, duration, learner expectations, requirements, how to apply, step-by-step guide, teaching and learning modes, curriculum, assignments, exam requirements, fees, progression to the next level, certificate) and the course document to download. `student-hub.html?course=CODE#register` opens one course directly.
- **Apply in one window, without going to a separate account page.** Apply now opens a window with the course and category filled in, every applicant field, the passport photo and a password to set. Next creates the account and saves the application, then shows a summary with Make payment, which opens the current payment gateway or the bank-transfer details. Verify payment checks the payment and opens the application profile (`apply.html`), which continues from the same point.
- **Every passport photo is reduced to 10 KB or less (`js/passport-photo.js`)** on the device before it is saved, keeping the largest clear size: the photo is turned upright, scaled down in steps with high-quality smoothing, lightly sharpened, and the best size and quality are found by search. A typical phone photo is ready in about a tenth of a second. Used by the Apply window and the application page.
- **Staff update course details by uploading a document.** Administrators and staff with course rights choose a course in Courses, upload a Word (.docx), text or Markdown document whose headings fill the sections automatically (a PDF is attached for download), check the text and publish, optionally to every level of the course. Saves are recorded in the audit log.
- **New How to apply page (`how-to-apply.html`)** with the steps, requirements, payment and progression, and links to every course and category. Staff edit its text from the same Courses tab; course lists always come from the published courses.
- **Exam results only in the Student Portal.** The public Exam Portal no longer shows scores, results or slips: it sends students to sign in to the Student Portal (`portal.html#results`), or to their application profile if they are not yet admitted, where they see their results and print the slip. The server also removes scores from Exam Portal answers.
- **Temporary first password 12345678 for students registered by the office.** Students added through bulk import, the Exam Portal or internal registration sign in with their email and 12345678 and must choose a new password at once; a welcome panel then takes them to their results or dashboard. Applied only to accounts that have never signed in, never to staff, and to existing such accounts by migration 090. Bulk import no longer sends invitation emails.
- **Cloudflare Pages headers (`frontend/_headers`)** now carry the same security headers as `vercel.json` (Content Security Policy, HSTS, frame and referrer rules), so the live host is protected the same way.
- Tests: new `tests/unit/v19_3_student_hub_catalogue.test.mjs`; the passport, Student Hub, Exam Portal and bulk-import tests were updated to the new behaviour.

## V19.2 — Course-based exams, academic calendar, exam schedule and simpler layouts (12 December 2026)

- **Phase 1f: every page opens from the device's saved copy and refreshes in the background.**
  - **Page and file cache (`frontend/sw.js`, live site only):** pages, styles, scripts, images and fonts of this site open at once from the copy saved on the device and are refreshed quietly, so the next visit has the newest version. In testing, a page seen before opened in about 0.01 seconds, with every file from the saved copy. The main public pages are saved when the cache starts, so the first click is fast too. Supabase (records, sign-in, payments, documents) and other sites are never cached; `js/config.js` always comes from the server first; answers marked no-store are never saved.
  - **Links are fetched ahead:** a page starts loading the moment a pointer or finger reaches its link (at most 12 per page; never on a slow or data-saving connection, never downloads or sign-out).
  - **No loading card on fast pages:** the full-screen loading card appears only if a page takes longer than about half a second (dashboards: a quarter of a second), so a page from the saved copy never flashes it.
  - **Exam Portal tab ready before the first click:** the admin dashboard and tutor portal quietly load the exam list and the first exams once they are drawn, so `admin-dashboard#examPortal` and the exams in it open at once.
  - Communications settings, Gallery, Receipts and Deletion requests still read fresh on each visit, so staff never act on an out-of-date copy.

- **Phase 1e: pages open at once and refresh quietly in the background.**
  - **Exam Portal (admin and tutor):** opening an exam no longer blanks the page with "Loading exam…". Exams in the list are fetched quietly in the background (and the moment a pointer or finger reaches one), so they open instantly; an exam seen before opens from memory and updates quietly. Opening an exam not yet fetched shows its title and tabs at once. The requests for one exam now run together instead of one after another. Exam data stays in memory only, never in browser storage.
  - **Faster after every action:** the admin dashboard's data load started six groups of requests one after another; independent requests now start together. The tutor and HR dashboards' loads also lose their second wait.
  - **System health, Intelligence, Sync and the Activity log (admin and HR):** a later visit shows the last figures at once and updates them quietly, instead of "Loading…" every time. HR Home's recent activity does the same.
  - Menu clicks in every dashboard and portal already switch pages from data in memory; nothing reloads the whole page.

- **Phase 1d: Exam Portal in the admin and tutor dashboards redesigned.**
  - **You stay where you are:** the open exam, its tab and the list filters are remembered. Publishing, closing, adding candidates, marking, a background refresh, the dashboard redrawing the page or reloading the tab no longer send you back to the start of the Exam Portal.
  - **Exam list:** one line per exam (title, course, times, status, "to mark", candidates), with one search box, status buttons (All, Draft, Published, Closed) and course filters. Four small figures replace the nine large cards; the detailed statistics and results by course are folded under **Statistics**.
  - **Exam screen:** a compact header (title, status, main actions, and a **More** menu for the rarer ones). The **Details, Questions, Candidates and Submissions** tabs stay pinned at the top while you scroll, with counts and "to mark" on the tabs. On wide screens the exam list stays on the left, so another exam is one click away.
  - **Candidates:** the candidate list comes first, with a search box; the add form is folded under **Add candidates** (open when there are none). **Submissions:** small figures instead of large cards. The Details tab's administrator help is folded.
  - **Phones:** the tabs are a 2 × 2 block, all buttons are at least 44px tall, and nothing scrolls sideways at 375px.

- **Phase 1c: phone-first pass, new Exam Portal layout, quiet connection notice, activity log in Reports.**
  - **Exam Portal layout:** on a computer, the candidate (or the sign-in form) is top left; exam instructions and the current and upcoming exams are below it; the page title and the exams, questions or results fill a large box on the right. While sitting an exam, the title, timer and Submit stay pinned at the top of the questions. Phones get one column in the order that suits each screen: sign-in first; when signed in, the exams first.
  - **Connection notice fixed:** "The connection is slow" appeared about once a minute even when everything worked: a 6-second timer was never cancelled after the real answer arrived. The notice now appears only when saved information is really shown, after 10 seconds without an answer.
  - **Validation rules:** phone numbers typed with spaces, dashes, brackets or as 234… are accepted and stored in one clean form. Signing in on the application page no longer applies the 8-character new-password rule, which could lock out older accounts. Exam Portal sign-in errors appear next to the form.
  - **Activity log:** moved to **Reports** in the admin and HR dashboards. It shows the 10 most recent actions, with "Show 10 more", a type filter, From and To dates and a search box. Home shows the latest actions as cards. New read-only database function `audit_search` (migration 089).
  - **Phone first:** every dashboard button and field is at least 44px tall on phones; footer and sign-in links are easier to tap; small labels are larger; the Student Hub "Jump to" row no longer runs off the screen; a trail that only says "Home" is hidden.

- **Phase 1b: public pages, application, student and exam portals made simpler.**
  - **Bugs fixed:** the student menu's "My Activity" had no page and failed to open; it is now **History**. The staff invitation heading was invisible (dark text on a dark panel).
  - **Logo and tab icon** ship with the site (`frontend/assets/brand/`) instead of a personal Google Drive link, which failed during testing. The application page no longer shows a broken-image box.
  - **Readable buttons:** white text on a deeper orange (5:1 contrast; was 3.6–3.7:1). Brand colours chosen in Website settings are deepened automatically when needed. Small sign-in labels, checkboxes and links are larger.
  - **Application portal:** the next step now sits directly under the application status; an unused second "Defer a course" screen is removed; "Not admitted" replaces "Decision recorded"; calm wording when opening the Student Portal; the logo opens the Student Hub; Back and Help links added.
  - **Student portal:**
    - menu names match page headings (My courses, Lectures and materials, My tutors, Defer a course, History) in sentence case;
    - Academic Record merged into **Results**;
    - Home no longer repeats the same figures;
    - **Start this exam** opens the Exam Portal with the student's details filled in (this browser tab only, used once).
  - **Student, tutor and HR portals:** a "you are here" trail; the Back button moves between pages; a page that fails shows a clear message instead of nothing.
  - **Exam Portal:** "Sign in to your exam" heading; shorter help; the floating Appearance button no longer covers footer links on phones.
  - **Public site:**
    - careers uses the same menu as the rest of the services site;
    - one name for applying, "Apply for training", in place of five different labels;
    - a real "Page not found" page offering both sites;
    - a "Jump to" row at the top of the Student Hub on phones;
    - the payment page's browser tab says "Payment status".

- **Phase 1: staff dashboards arranged for people with little computer experience.**
  - The admin menu puts daily work first (Home, Admissions, Students, Teaching, Finance, Website, Reports). The 11 system tools sit together under **Settings**, folded until opened.
  - Every area now appears in the main menu. Reports, Student documents and nine other areas were previously hidden from website editors' menus and reachable only through Website settings.
  - Plain words, and the menu label always matches the page heading: Start dates (intakes), Deferral requests, Register many students, Tutors, Google Sheet copy, Activity log, Application archives.
  - A "you are here" trail on every admin page; the browser Back and Forward buttons move between pages; a page address such as `#payments` opens that page (only if the role may see it).
  - **Find a page**: type in the menu to filter it; Enter opens the first match.
  - A one-line plain-language purpose under each page heading.
  - Home starts with **Your tasks today**, including deferral requests, and its figures open the matching page.
  - Tutors have one exam tool, **Exams**. The old course exams are kept as **Earlier exams (history)** for viewing and marking only.
  - HR: **Job applications** and **Activity log**; Home replaces Dashboard in the tutor and HR menus.
  - Readable text: 15px body text, 44px menu rows, and every heading, menu item and description passes 4.5:1 contrast in light and dark modes. Dark mode previously showed near-black headings and menu items on a dark background.

- **Exams follow courses (migration 079).** An exam the super administrator or Academic Coordinator sets for a course now appears in the Exam Portal of every tutor assigned to that course, with its candidates, submissions, marking and results. Course tutors can edit, mark and publish those exams but cannot delete them; tutors on other courses do not see them. *Add enrolled students* lists the course's approved, non-deferred students. The administrator can plan lectures for a tutor (*Lecturers → Plan lecture*), and the tutor sees who planned each one.
- **Permissions map.** Super administrator and Academic Coordinator: every exam, roster, lecture and calendar. Course tutor: exams, candidates, attempts and results for their courses, plus exams they created; their own lectures. Other staff: no exam access. Candidates: their own papers and published results only, through the Exam Portal.
- **Exam analytics.** Admin overview, the Exam Portal and the tutor dashboard show total, active, scheduled, draft and closed exams, candidates linked, submission rate, scripts to mark, average score, pass rate, published results and supervision flags, with filters by category and course, a by-course table and a list of active and scheduled exams. Counts come from one database function (`portal_exam_analytics`), so large exams are no longer cut off at 1,000 rows.
- **Academic calendar (migration 080).** The super administrator or an Academic Coordinator drafts a calendar of admissions, registration, orientation, teaching, continuous assessment, exam, results, break and holiday periods, then publishes it; one calendar is live at a time. Every dashboard and the Student Hub show the current period, the next one, session progress and what the period requires of the signed-in role. With *Enforce schedule* on, exams can only be published inside exam or CA periods, lectures only inside teaching periods, and intake application windows only inside admissions periods.
- **Exam Portal page.** `/exams` uses the Student Hub header, footer, typography and buttons. The sign-in screen shows a public schedule of open and upcoming exams, or a clear notice when no exam is open or scheduled. Tutors can hide an exam from the schedule. A candidate whose exams are all submitted is taken straight to *Exam status & results*.
- **AI Suggest diagnosis.** The provider's error code is now read, so "no API credit" (OpenAI `insufficient_quota`; a ChatGPT subscription does not include API credit) is reported separately from rate limits, a refused key, an unknown model or an overloaded service. Genuine rate limits are retried once. *Test connection* in Communications & AI settings checks the saved key and model.
- **Gallery.** New photos were saved with no pages ticked, so a published photo appeared nowhere until each one was edited. Uploads now go to the pages chosen in the upload area (Student Hub and homepage by default), with a category and drag-and-drop. The gallery screen shows how many photos are live on each page, flags live photos that are on no page with a one-click fix, and lays photos out as a grid with secondary options folded away. The corporate homepage shows the first three live photos in order.
- **Tests.** The homepage gallery test waited 30 ms, before the carousel's animation frame placed the cards; it now waits for that frame.
- **Layout.** Dashboards use a one-line footer instead of the full homepage footer; public pages are unchanged. Sign-in, password reset, registration, invitation, payment, document verification and legal pages share the site header. Document Designer is split into two steps (*Look & branding*, *Wording & signatories*), with maintenance tools under *Advanced*. The student home opens with *What to do next* and shortcut tiles.
- **Exam candidates are students (migration 081).** Candidates are matched to Student Hub records by email *and* student ID. Each candidate shows as *Enrolled student* (admitted on the exam's course), *Registered student* (record created, admission pending), *Student, other course*, *Applicant, not admitted* or *Not a registered student*, and links update when admission or enrolment changes. A student ID registered to another email, or an admitted student's email with a different ID, is refused. When neither exists, adding the candidate creates the student: a Student Hub account (no password and no email sent; the student uses *Forgot password*) and a student record with that ID in the exam's intake and course. Admission and payment stay pending, and admission letters are issued only when admissions approves. Admin overview, Exam Portal and tutor dashboard count enrolled and not-enrolled candidates; students see their Exam Portal exams, attempts and published results on their portal.
- **Exams belong to an intake.** Each exam has an intake (the current intake by default; required before publishing). Candidates, new student records, rosters and analytics follow the intake.
- **Retakes (migration 082).** Each exam allows 0 to 5 retakes, with the highest marked or latest attempt counting. A retake is offered only when the previous attempt was submitted automatically (time ran out or supervision) or voided in a marking decision. If a candidate submits the exam themselves, only an administrator can grant a retake (for example, after a submission made by mistake), and must record a reason; the reason is shown to staff and audited. Tutors cannot override this. Retakes start only between the opening and closing times. A retake starts afresh or continues from the previous answers. After a missing required document it always keeps the answers and asks for the upload. Every attempt is kept, and candidates, students and staff see the attempt history.
- **Time limits and required answers.** A database sweep every minute submits attempts whose time has run out, even if the candidate closed the page. Questions can be required one by one, or the whole exam can require every answer. Candidates cannot submit with a required answer missing; automatic submissions still go through.
- **Calmer supervision.** Only essential incidents are warnings: leaving or switching the exam tab, leaving the camera view (standing up or walking away), looking down or away for several seconds, another person in view, camera off, and copy or paste. Talking, background noise, leaving full screen and small movements are no longer warnings. A 20-second settling period applies at the start, and at most one warning is counted in any 10 seconds; switching tabs used to count twice. Staff choose whether passing the warning limit *flags* the attempt (new default; the exam continues) or submits it.
- **Marking review.** The marking panel previews submitted PDFs, images and text files in the page and downloads any file. It summarises counted warnings by type with a full timed history, and records a decision: clear the flags, formal warning, deduct marks or void the attempt (optionally allowing a retake). The decision is audited and the score updates.
- **Bulk exam setup.** *Bulk exam setup* in the Exam Portal offers a template workbook (Exams, Questions and Candidates sheets linked by an Exam Key, with instructions). After upload, every row is checked and previewed before anything is saved. Exams are created as drafts with their questions and candidates (candidates are matched to student records as above), and complete exams can be published straight away.
- **Before and after the exam.** Starting an exam opens a short briefing in plain British English before anything else (and before the camera check for supervised exams): time allowed, deadline, questions, attempt number, how saving, time-up and required questions work, the document to upload, a list of what is **allowed** and what is **flagged as a warning**, the warning limit, and that warnings can lead to a formal warning, deducted marks or a cancelled attempt. The candidate must confirm they have read it. Pressing *Submit* opens a final check explaining that submitting is final and cannot be retaken without an administrator, with unanswered questions, document and time left; the candidate must tick to confirm.
- **Loading screen on every page.** Every page opens on the same loading card: public pages, sign-in pages and the Exam Portal clear it as soon as the page is ready (never more than 10 seconds). Dashboards step through sign-in, records and layout as before. Errors are never hidden behind it.
- **Quiet background refresh.** Dashboards (admin, tutor, student and HR), the Exam Portal manager and the candidate exam list keep themselves up to date in the background. Nothing says *Loading* or *Refreshing*. A view is repainted only when its data changed, never while someone is typing, has unsaved edits, has text selected or has a dialog open, and the scroll position and open sections are kept. Refreshing pauses while the tab is hidden and catches up when the person returns. On `/exams`, switching between *Sit an exam* and *Check results* shows the schedule at once from memory and keeps the typed email; the schedule refreshes quietly once a minute. Going back to the exam list or changing tabs inside an exam no longer blanks the screen.
- **Published exams are administrator-only (migration 084).** Tutors and coordinators set up an exam (details, questions, candidates) while it is a draft. Once it is published or closed, they no longer see the Details and Candidates tabs. Questions become read only, and a notice asks them to contact an administrator to correct anything. Only an administrator can then change its settings, questions, candidates or status, or delete it, and the database enforces this. Everyone who manages the exam can still mark submissions and publish results. Granting a retake (including voiding with a retake) on a published exam is administrator-only. The publish confirmation warns tutors before they publish.
- **Header is always within reach (smart header, every page).** Headers slide out of the way while reading down the page and come straight back on any scroll up, so the menu, search and account are never a scroll back to the top away (`js/header-nav.js`). They stay visible at the top of the page, while one of their menus is open and while they have keyboard focus; the dashboard side menu sits just under the bar; in-page links leave room for the header; reduced-motion settings turn the slide off.
- **One professional header design on every page.** Public pages: logo left, readable sentence-case links, one primary action right; below 1180px a **Menu** button (icon and label) opens a classic list with clear rows inside the header. Sign-in screens use the same list. Dashboards (admin, tutor, student, HR): a slim brand bar with the search and one account button (initials, name and role); **Public site**, **Appearance** and **Sign out** move into the account menu, which opens inside the bar. On phones the search gets its own full-width row. No header or menu covers page content.
- **Headers no longer cover page content (all public and private pages).** One shared stylesheet, `css/header-flow.css`, loaded last on every page, keeps every header in the page flow: it scrolls away with the page instead of staying pinned over content. Every menu opens in place and pushes the content down, following the sign-in screen menu design: the public site header shows the logo and a **Menu** button at every width; the dashboards' side menu (admin, tutor, student, HR, applications) opens under the top bar on phones instead of sliding over the page; and the applicant account menu opens as a row under the bar. Careers now uses the same header as the rest of the public site.
- **Submitted documents open in a preview first.** Clicking a document name in Submissions or in the marking view opens a preview window (PDF, images and text) with **Download**, **Print** and **Close** (Escape also closes). Files that browsers cannot show (for example .dwg, .docx) explain that and offer Download. Previously the name did nothing, because the browser blocked the pop-up, and only a small arrow downloaded the file.
- **Find anyone, register students internally (migration 087).** The Candidates tab searches every Student Hub record (students, applicants, internal registrations and people who only sat an exam, across all exams) with filter buttons: All, Registered students, On this course, Applicants, Not registered, Already on this exam. People who are not registered have a **Register student** button: choose a category, then courses, then the intake. The registration goes to Applications marked *Internally registered* for a coordinator, registrar or administrator. On approval the student ID is issued, the admission letter becomes available, the ID becomes the Exam Portal sign-in on every exam the person is on, and (for accounts that have never signed in) the first Student Portal password, which must be changed at first sign-in. Tutors and other roles see the student through the existing rule (admission approved).
- **Sign-in screens: menu built into the card.** The staff sign-in, staff registration, password reset, invitation and Exam Portal screens no longer show a separate header bar (its layout clashed with the sign-in layout). A Menu button inside the sign-in card opens the same site links in place, without covering anything; the links are read from the shared header, so every page stays connected.
- **Open and close exams (migration 088).** A new *Open and close* tab in the exam manager lists exams as Open now, Scheduled, Draft and Closed. Opening publishes the exam and keeps it open for all its candidates until its closing time; when that passes, the exam closes by itself (a job every minute). Administrators can change times, reopen, or close early with a reason (attempts still running are then submitted automatically). Each candidate's time is the exam's time allowed from Start, never past the closing time; the exam screen counts down and submits automatically.
- **Removing a candidate removes them completely (migration 086).** Removal now goes through `portal_exam_remove_candidate`: the candidate, every attempt (answers, marks, warnings, retake history) and their uploaded files are deleted, sign-in to that exam stops at once, and a student record created only for that exam (unpaid, no admission decision, not used elsewhere) is removed with its reserved ID. Before publishing, whoever manages the exam can remove a candidate who has not started; after publishing, or once the candidate has started, only an administrator can, with a reason, and never while the candidate is sitting. The audit entry records the removal without the candidate's name or email.
- **Add candidates from registered students or past candidates.** The Candidates tab has a search box (name, email or student ID) that searches on the server, shows at most 20 matches, puts students on the exam's course first, leaves out people already on the exam, and adds a match with one click.
- **Many exams per student.** The exam board sorts each group (open soonest-closing first, upcoming by opening time, completed newest first), shows five upcoming and five completed exams with a *Show more* button, and adds a filter box once a student has more than eight exams.
- **Exam Portal redesign.** One sign-in screen (*Enter your details*) replaces *Sit an exam* / *Check results*: signing in loads the candidate's exams and results together. Signed-in screens use a candidate panel on the left (one third: name, email, ID, counts, Refresh, Results and slips, and a clear **Log out**) and the work area on the right (two thirds). Exams are grouped into *Available now*, *Upcoming* and *Completed and closed*; an automatically submitted exam shows a clear **Retake exam** button with an explanation. While sitting, the panel holds the timer, **Submit exam**, saving status, warnings, the question list and Log out, and stays pinned at the top on phones. The header is simple: brand and a Menu button at every width.
- **Own exams only, one at a time (migration 085).** Sign-in, results and starting an exam all match both the email and the ID, so credentials never show or open another candidate's exams (now covered by tests). Students see all their exams but can only start one between its opening and closing times, and a second exam cannot start while another is running.
- **CI workflow fixed.** GitHub rejected `.github/workflows/ci.yml` as invalid YAML (a `${{ github.ref }}` expression inside an inline `{ }` mapping on line 6), so no CI job ran and every push to `main` sent a *Run failed* email. The header is now in block style, and `tests/unit/ci_workflow_syntax.test.mjs` stops this pattern from returning. With jobs running again, the hidden failures were fixed too: the release checksum manifest is now line-ending neutral (Windows and Linux checkouts give the same hashes) and ignores the local `.claude/` folder; the shell scripts are executable in git; `supabase/functions/deno.json` makes Deno use its own package cache; and type errors in `recruitment-apply` and `student-document` were corrected (types only, no behaviour change).
- **Fast, offline-safe dashboard tabs.** The tab loading card is removed; tabs switch straight away. Dashboards (admin, tutor, student, HR) keep a copy of what they have read in this browser tab (`js/offline-cache.js`, per signed-in user, cleared on sign-out and when the tab closes). If the connection is lost or stalls (6 seconds), tabs open from that copy. A small notice appears at the bottom right once per connection problem (not on every tab switch), closes itself after 5 seconds and has a close button; changes are never answered from the copy and need a connection. The Exam Portal, Calendar, Audit trail and System health tabs reopen instantly with their last result and refresh quietly.
- **One submission record per candidate.** Retakes no longer appear as separate submissions. Each candidate has one record showing the attempt that counts for the result (highest marked or latest, per the exam's setting), a clear *Retaken N times* label and the full attempt history (date, how it was submitted, score, marking, warnings, document) inside the record. Every attempt's answers stay saved for marking and integrity review. The results CSV has one row per candidate, with retake count, counted attempt and history. Candidates see the same *Retaken N times* label in the Exam Portal.
- **Sign-in details with exam times.** *Copy sign-in details for all* now includes the exam's start time, finish (closing) time and time allowed, with each candidate's line showing their start and finish times.
- **Administrator exam controls (migration 083).** In the admin Exam Portal, clicking an exam opens its settings and details. An *Administrator controls* panel and an *Extend time* button let administrators move the closing time, add minutes for candidates sitting the exam (everyone, or one candidate from Submissions), or lengthen the time allowed for those who have not started, even after candidates have begun. A reason is required and audited. Candidates' timers pick up the extension within a minute, and a candidate's page checks with the server before submitting at zero. In Submissions, administrators see *Enable retake* next to *Mark* (after a self-submission it asks for the reason).
- **Dashboard loading screen.** Admin, tutor, student and HR dashboards open on a loading card that says the dashboard is loading and arranging its items, ticks through sign-in, records and layout, and gives way as soon as the dashboard is drawn. Errors are never hidden behind it, and a *Reload* option appears if loading takes unusually long.

## V19.1 — Accounts, published result slips, exam supervision and document designs (11 December 2026)

- **Accounts created by the super administrator.** Users & accounts → *Create account* makes a staff account (any role, approved at once) or a Student Hub account with a password the administrator sets, generates or copies. The administrator can require a new password at first sign-in. Self-registration is unchanged. Each account created is audit logged; passwords are never logged (`admin-create-user` function).
- **Results published by tutors.** Marked results stay hidden until a tutor or the Academic Coordinator presses *Publish results*. Candidates open `/exams`, choose *Check results*, and enter their email and ID to see the exam status and open a printable result slip, without signing in. The slip uses the logo, name, address, contact details, design and accent set in Document Designer (migration 077).
- **Exam supervision.** Before a supervised exam, candidates allow the camera and microphone and run a camera, microphone, background-noise and speaker check, then accept the rules: the exam cannot be stopped or paused. During the exam the portal warns on tab switching, leaving full screen, looking away, another face, no face, talking and noise. After the set number of warnings (default 2) the next incident submits the exam automatically. Tutors see the warning count, reason and event log when marking. The camera and microphone are allowed only on the exam page.
- **Document designs.** Document Designer offers six designs (AH Consult diagonal, Classic frame, Modern band, Executive sidebar, Minimal corner, Clean), six accent colours and an optional watermark, with a live preview that uses the saved logo, name and address. The published design is used on every issued PDF and on exam result slips.
- **Interface.** A shared refinement layer for every signed-in portal: clearer type scale, cards, tables, buttons and focus states; stacked tables, bottom-sheet dialogs and a closable menu backdrop on phones; dark-mode support.
- **AI setup guide.** Communications & AI settings now opens with a step-by-step guide to creating a provider key, choosing a model, setting limits, testing, and fixing common errors.
- **Concurrency and idempotency (migration 078).** Exam autosaves carry a sequence number, so a late or retried older save never overwrites newer answers. Supervision events carry an id, so a retried request never counts a warning twice or submits an exam early. Requests time out after 20 seconds and supervision events retry once. Exam sign-in allows up to 1,500 attempts per IP every 15 minutes (configurable with `EXAM_LOGIN_IP_LIMIT`), so exam centres on one network are not locked out; the per-email limit still stops ID guessing. Rate-limit clean-up no longer blocks requests, and update-heavy tables use fillfactor for HOT updates. Added `tests/load/exam-5000-concurrency.js` (staging only) and `docs/PERFORMANCE_AND_CONCURRENCY.md`.
- **Assessment follow-up.** Admin navigation is regrouped into Admissions, Finance, Teaching & exams, Documents & communication, Website, Users & access and Reports & governance, with clearer names. The leftover `*-inline-N.css` files are consolidated into one stylesheet per page. AI Suggest is no longer loaded on content-only pages. Recruitment AI can use the OpenAI key saved in Integrations, so there is one key to manage. Older V18.6/V18.7 release notes moved to `docs/archive/releases/`.

## V19.0 — Appearance, AI Suggest and Exam Portal (11 December 2026)

- Added Appearance settings on every profile: light, dark or system theme; text size; high contrast; reduced motion; compact layout; accent colour; and a more readable font. Choices are saved to the account (migration 073) and applied before the page draws.
- Added an AI **Suggest** button beside content fields and drop-downs across the site, with Undo and a "Fill empty" option. It never appears on personal, contact, identity, financial, score, search or exam-answer fields. The super admin configures the provider (OpenAI, Anthropic, Gemini or an OpenAI-compatible service), the model, the key (kept in Supabase Vault), limits and guidance in Admin → Integrations (migration 074, `ai-suggest` function).
- Added the Exam Portal at `/exams`:
  - Tutors create exams with instructions, requirements, time allowed, opening and closing times, marks, document-upload rules and shuffling.
  - Tutors bulk-import questions from a downloadable Excel or CSV template, with a row-by-row preview.
  - Tutors register candidates by name, email and ID (individually, by pasting a list, or from their enrolled students), then publish.
  - Candidates sign in with their email address and ID, sit a timed paper with autosave and resume, upload a document, and are submitted automatically when time runs out.
  - Tutors and the Academic Coordinator mark submissions, open uploads, and download results (migration 075, `exam-portal` function).
- Tightened the database security posture (migration 076) and added `npm run checksums` and `npm run build:templates`.

## V18.9 — Governed enrolment, native stationery and WhatsApp operations (1 November 2026)

- Grouped Student, Tutor and Admin portal navigation around related responsibilities, with keyboard-reachable collapsible headings, dropdown chevrons, active-section visibility and responsive layouts.
- Added a server-governed additional-course workflow: student selection, payment claim, Finance verification, independent Academic/Registrar approval, receipt evidence, total reconciliation and versioned revised admission letter.
- Added an authenticated additional-course eligibility check so the Courses screen reflects the current intake directly from the database rather than an obsolete portal payload field.
- Prevented a new-intake application until the active programme has reached its duration, all results are reviewed/published and a statement has been issued; students who are still active are guided to the additional-course route.
- Added AH Consult diagonal vector stationery, a subdued watermark and controlled contact footer for future official PDF documents; historic issued documents remain immutable.
- Added consent-backed WhatsApp contact capture, encrypted Meta Cloud API settings, masked opt-in campaigns, signed inbound webhook processing, 24-hour chatbot guidance, opt-out handling and human handoff queues.
- Locked delivery to the Meta WhatsApp Cloud API through migration 049; the previous generic outbound webhook route is not available.
- Added release guidance and source-level regression checks. Staging, provider, accessibility and operational-owner approval remain required before production use.

## V18.8.1 — Corporate website and AH Student Hub separation (31 October 2026)

- Created a focused AH Consult corporate homepage and dedicated AH Student Hub public homepage. Corporate home immediately presents **Professional Services** versus **AH Student Hub** as two distinct visitor journeys.
- Removed all direct application, student-login and staff-login links from the corporate homepage and four service pages; Student Hub now provides prominent New Applicant, Student Login and Staff Login pathways.
- Added focused Architecture, Construction, Interior Design and Business Consultancy service pages; preserved the professional enquiry form on the corporate page.
- Moved the governed published-course list, learning impact data, admissions information and the coverflow gallery to Student Hub. Corporate project highlights use only published project photographs.
- Kept existing application, document, finance and staff roles/routes intact; no database migration is needed. Backward-compatible redirects route earlier homepage training anchors to Student Hub.
- Retained 1240 px centered content, responsive mobile navigation and admin-managed course/media publication. New division-navigation regression checks.
- Staging verification is still required for real data, cross-device browser behavior and access control.

## V18.7.4 — Center-stage published photo gallery

- Replaced the homepage mosaic with an accessible five-position, coverflow-style gallery (center sharp, two soft previews on each side at desktop sizes).
- Retained admin-managed published images, category filtering, featured-first ordering, lazy image loading, live refresh and the original fullscreen viewer.
- Added previous/next, play/pause, swipe, keyboard navigation, reduced-motion support and responsive layout.
- No database changes or new CDN dependency. Production files: `frontend/index.html`, `frontend/css/home.css`, `frontend/js/home.js`.

## V18.7.3 — Governed course catalogue and centered homepage (2026-10-31)

- Authorized course drafts, independent review, publishing, and code suffixes (e.g. ACAD1/ACAD2/ACAD3).
- Explicit administrator-approved Full Package eligibility per published course; preservation of historical course codes.
- Delegated gallery permissions using the existing image manager.
- 1240px centered responsive homepage content, with full-bleed section backgrounds.
- See [the V18.7.3 deployment guide](docs/archive/releases/DEPLOY_V18_7_3.md) for instructions, safeguards and testing limitations.

## V18.7.1 — Institutional identities, login/CORS repair, versioned style copies

- Fixed the admin identity Save action dropping its session and API-key headers, causing 401 and browser CORS errors.
- Made `document-branding` gateway JWT handling explicit while retaining in-function administrator authentication and role checks.
- Added saved native branding profiles, draft editing, atomic Publish/Set Default, delete non-default, and remove published logo.
- Added separately SHA-256 verified updated-style reprints for eligible issued PDFs; immutable archived originals remain untouched.
- Added deploy instructions and regression coverage for authenticated JSON/multipart requests, role restrictions, revision publication and safe historic document access.

## V18.7.0 — native institutional PDF rendering and governed academic issuance (29 October 2026)

- Eliminated full-page letterhead uploads and image-backed PDF rendering for new documents; retained historical archives, deprecated migration records and private legacy files.
- Added administrator-managed institution identity and optional private compact logo, with left/center native A4 mastheads.
- Preserved six template tabs, controlled draft/publish history, signatory name/title, date, centered title, justified text, document footer and SHA-256 private PDF archive.
- Added two-person academic review/registrar approval for statements and final transcripts, full enrolled-course publication requirement for final transcripts, and automatic approval invalidation when grades/enrolments change.
- Certificate issuance stays blocked pending a formally approved completion and award policy.
- Added native-layout and issuance-policy regression coverage, migration 040 and a deployment runbook. Source-only release; requires staging integration and security testing.

## V18.6.6 — A4 letterhead clearance and date positioning (28 October 2026)

- Reserve 59.6 mm at the top of every A4 official document for full-page institutional letterhead artwork; a slightly conservative adaptation of one fifth of A4 height (297/5 = 59.4 mm).
- Right-align the issue date on the first printable line **above** the centered title, with a 12 pt glyph-ascent buffer below the protected header on all six document types; suppress visible Subject lines as in V18.6.5.
- Preserve the configured 3 mm bottom-edge clearance and right-aligned website/document-ID footer; reserve additional vertical room inside that region for readable footer content.
- Use more compact, legible payment-row spacing when receipts contain numerous verified provider details. The shared academic table styles remain unchanged; oversized receipt content is safely rejected rather than clipped.
- Add migration 039, update server-side defaults and validation and Document Designer settings, plus offline tests for long transcripts, manual receipts and provider receipts.
- Only preview and future newly issued documents use the updated layout; previously issued PDF bytes remain archived unchanged.

## V18.6.5 — Subject removal and 30 mm letterhead clearance (28 October 2026)

- Migration 038 increased top clearance to 30 mm and preserved bottom margin; removed redundant Subject labels and Subject PDF metadata.

## 18.6.4 — Document printing and applicant receipt presentation (28 October 2026)

- Remove the applicant-facing detailed **Official payment receipts** section. The payment overview and verified summary stay; one **Print Receipt** button handles manual and provider-confirmed payments.
- Retain finance-approved payment provenance and provider transaction references in the PDF, not in the removed receipt list.
- Remove visible document subjects across all six document types. Headings remain centered; paragraphs stay justified.
- Add compact A4 letterhead controls: 10 mm top clearance, 3 mm lower-edge clearance, with admin-adjustable larger safe areas. Migration 037 updates only original 85/20 defaults; custom margins are preserved.
- Put institutional footer text, website, document name and ID in a dedicated right-aligned region; reject oversized receipt templates instead of splitting a financial receipt over multiple pages.
- Improve printing latency with a user-scoped bounded in-memory cache, pointer/focus warming, no needless list reload, and an archive-only PDF retrieval fast path.
- Reduce application payment polling: Realtime-first, fallback 30–120 seconds with jitter and hidden-tab suppression.
- Add compact print regression checks and a staging-only, low-rate k6 starter test.
- Previous PDF archives remain unchanged; production-scale capacity has **not** been demonstrated.

# Changelog

## 18.7.5 — Manual application spreadsheet import and homepage content hierarchy
- Authorized registrar/admin bulk upload with strict template, preview, duplicate checks, quota, audit, invitations and recoverable staging.
- Atomic per-row draft registration and server-locked approved course prices; no automatic payments, admission or student IDs.
- Earlier About and dual institutional introductions, corrected architectural description, central training registration and a non-selectable contact placeholder. Gallery animation and governed courses retained.


## V18.6.3 — Consolidated letterhead and verified payment receipts (2026-10-28)

- Full source distribution of V18.6.1 and V18.6.2 plus every later document and payment patch.
- Uniform official document renderer: centered heading/subject, justified long-form body, no document ID in main content, right-aligned document name/ID/website in footer across pages.
- Admission letter ID overlap fixed; certificate respects the same safe-area margins and preserves the institution's letterhead.
- Removed Preview PDF and Download PDF actions for academic documents on the applicant Application Status page; receipt actions remain on Payment Receipts.
- Manual staff-approved payments now write verified, audited ledger evidence and issue AHCT manual receipts; existing qualifying approvals can be repaired through migration 036.
- Provider-verified payments retain provider references and available verified transaction evidence for AHCT receipts (not third-party issued receipt PDFs).
- Added a dedicated receipt provenance regression to `npm run test:unit`; migration 036 is additive and must run after 035.

## V18.6.2 — Administrator document designer tabs (28 October 2026)
- Six separate accessible document-type tabs, each preserving its draft/published history and unsaved-change prompts.
- Administrator-only database RPCs to delete unpublished drafts and logically retire superseded versions; live versions and archived PDFs protected; change history audited.
- PDF issuance now refuses missing/inactive published templates instead of silently using fallback wording.
- Added management and staging-deployment guide and dedicated regression tests. Existing migrations 001–034 preserved.

- Separate archived receipt for each verified provider payment; pending receipt issuance queue and admin retry.
- One canonical PDF renderer for official files and watermarked admin previews.
- Draft/publish workflow and template content version snapshots, configurable A4 letterhead safe areas and immutable receipt checks.
- Integrated applicant/student document access, legacy HTML redirects and removed duplicated unused assets.
- Additive migration 033 and new current release/testing guide. Not live-deployed or externally certified.

## 18.6.1 — Source security and CSP refactor (2026-10-28)

- Removed a credential-bearing example and Supabase local artifacts from the source distribution; existing exposed credentials still require revocation.
- Extracted embedded JS and styles, introduced page assets and strict script CSP, and corrected the current homepage entry links and metadata.
- Added UUID schema validation, structured error correlation, case-study documentation, ADRs, secret-scanning CI and a pre-commit hook.
- Kept all previously applied SQL migrations and core payment/RLS contracts unchanged. Follow [the V18.6.1 release guide](docs/archive/releases/RELEASE_V18_6_1.md) for unverified gates.

## V18.5 — Institutional Document Integrity Source Patch (2026-10-28)


## 2.1.0 - Homepage redesign, gallery manager, application-flow fixes

### Fixed (blocked applicants)
- **`compress is not defined` on passport upload.** `apply.html` called `compress()` in two places but it was never defined (also in the original archive), so step 2 could never save. Added a robust implementation: JPEG/PNG only, auto-rotates, flattens transparency, and reduces the photo below the storage bucket's 100 KB limit, with clear error messages.
- **Payment could never start:** the payment step called an undefined `uid()` (idempotency key). Defined.
- **Deferment screen** (`apply.html`) used undefined `D` and `toast`; **portal deferment request** sent an undefined `p_reason`. Fixed.
- **Tutor bulk results upload** referenced the removed SheetJS library after the 2.0.0 change. Now uses the shared reader (.xlsx or .csv).
- **Course links did nothing:** the homepage linked to `apply.html?course=...&category=...` but the form ignored the parameters. The wizard now pre-selects the course.
- New **undefined-name lint** (`npm run lint:pages`, run in CI) so this class of bug cannot ship again; the old syntax-only gate could not see it.

### Homepage
- Rebuilt as a minimalist architectural design (charcoal, white, light grey, one orange accent) preserving all copy, contacts, links, the map and the eight services. No framework; Tailwind build removed.
- **Removed the public "examination record" block** that listed individual student names and marks.
- New **Learning Impact** section fed by `public_impact_stats()` (aggregates only, with documented counting rules; unreliable figures are omitted).
- New **gallery** with categories, featured layout, accessible full-size viewer, lazy loading, polling plus Realtime updates and graceful failure states.
- Admin Dashboard **gallery manager**: upload, caption, categorise, reorder, publish, unpublish, archive, feature, delete; audited.
- Migration `025_public_homepage.sql`: `gallery_items` (published-only public read), audit and publish triggers, one-time move of the existing photographs, `public_impact_stats()`.
- Removed (design decision): the dark-mode toggle, back-to-top button and the decorative architect quotes shown in the old gallery overlay. The "100% Secure" badge now reads "Secure".

### Quality
- The security-posture check now reports **all** findings in one message with the exact function signature and next steps, and `tests/sql/inspect_public_functions.sql` shows what any flagged public function exposes. (A pre-existing `public_homepage_metrics` function in a live database triggered this.)
- 118 frontend unit/DOM checks, 28 new SQL tests, a repeatable real-browser test at three screen sizes, and homepage privacy rules in the release gate.

## 2.0.0 - Phase 16: audit, hardening and consolidation

### Security
- **Removed the `sheet-review` function.** The sheet could approve payments and activate staff through a shared header secret. The sheet is now read-only (`sheets/Code.gs` v3).
- Payment status parsing: "unpaid", "incomplete" and "unsuccessful" were treated as paid; the amount could be missing or ₦1 short. Fixed with whole-word matching and a strict amount check.
- Constant-time webhook signature comparison; 256 KB webhook body cap; throttled Upperlink callback.
- SSRF guard for admin-configured provider URLs; payment return URLs restricted to allowed origins.
- Rate limiting for staff-code guessing (migration 024).
- No internal error text in responses; CORS no longer defaults to `*` (set `ALLOWED_ORIGINS`).
- `anon` privileges revoked everywhere except the four public catalogue tables.
- Browser security headers moved into `vercel.json`; vendored `supabase-js` and Tailwind; SheetJS 0.18.5 (known CVEs) replaced.
- Edge Functions pin `supabase-js` to 2.45.4 instead of an unpinned CDN import.

### Fixes
- `sheet-sync`: the error handler referenced an out-of-scope variable and crashed on batch failures; jobs were never marked failed.
- `deploy-functions` and `check-setup` skipped `communication-worker` and `document-render`; `check-setup` only verified migrations up to 013.
- Course selection is replaced atomically (`replace_application_courses`) instead of delete-then-insert.
- Tutor question import: `.xlsx` and `.csv` only (`.xls` dropped with SheetJS).

### Repository
- Removed the legacy Flask backend, duplicate root `js/` and `css/`, the Apps Script copies, 14 phase documents, old validators and committed caches. 231 files became about 100.
- Added `scripts/validate.py`, `scripts/test-sql.sh`, SQL posture and behaviour tests, Deno unit tests and GitHub Actions CI.

### Upgrade notes (existing deployments)
1. Apply migration `024_security_hardening.sql`.
2. Set `ALLOWED_ORIGINS` to your Vercel domain, then redeploy all functions.
3. Run `supabase functions delete sheet-review` and remove the `SHEET_WEBHOOK_SECRET` secret.
4. In the Google Sheet script run `ahctRetireLegacyReview()`, then `ahctProtectMirror()`, then `ahctDiagnose()`; share the sheet as Viewer only.
5. The pages `reset-password`, `setup-password` and `staff-login-legacy` no longer exist; password reset is `forgot-password`.

## 1.x - Phases 1-15
Delivered the application flow, payments, roles, academic engine, lifecycle tools and automation. History is in git.

## V18.6 — Applicant age, receipts, stationery library and guarded maintenance
- Added minimum-16-year-old checks at UI, function and SQL layers (migration 034).
- Added dedicated receipt tab, verification, PDF preview/download/print and on-demand verified receipt record recovery.
- Finance administrator receipt register, privileged PDF retrieval and audited certified-copy reissue.
- New letterhead revision library with active-default selection and non-destructive archival.
- Fixed PDF preview Close button contrast; configured local no-confirmation signup and documented hosted setting.
- Added guarded administration cleanup / unused intake reset without recycling historic student identifiers.
