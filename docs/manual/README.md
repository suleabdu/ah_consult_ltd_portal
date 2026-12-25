# User manual

[AH_Consult_User_Manual.pdf](AH_Consult_User_Manual.pdf) shows applicants, students, exam candidates, tutors and every staff role how to use the portal, step by step. It is A4 and describes V20.11.

Every person, number and payment in the pictures is invented. The pictures are taken from the real pages running on made-up records (`scripts/manual/records.mjs`), never from the live system.

## Make it again after a change

Needs Microsoft Edge and an internet connection (for the Open Sans font).

1. Change the steps in `scripts/manual/content.mjs` if a page works differently.
2. Take the pictures: `node scripts/manual/capture.mjs <empty folder>`. It lists any button it could not find.
3. Build the PDF: `node scripts/manual/build.mjs <same folder> docs/manual/AH_Consult_User_Manual.pdf`. It says if a page is too full.
4. Run `npm run checksums`.
