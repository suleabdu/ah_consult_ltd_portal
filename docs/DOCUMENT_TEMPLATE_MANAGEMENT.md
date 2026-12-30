# Documents: design, letterhead and wording (V20.34)

Administrators work on one page: **Settings > Documents**.

| Tab | What it holds |
| --- | --- |
| Design & letterhead | The design, colour, name, slogan, address, telephone numbers and logo of every document. |
| Admission letter, Deferral letter, Payment receipt, Transcript, Result statement | The wording of that document, who signs it when no signature was saved, and the line at the foot. |
| Certificate | The words, seal and partner logo of the certificate. |

## Saving

**Save and use everywhere** is the only step. The change is in use at once on every document, old and new. **Undo** puts back what was in use before.

## What never changes

Names, courses, marks, amounts, dates, signatures and Document IDs stay as they were issued: they are written down with the document (`student_documents.metadata.facts`). The PDF first issued stays in the private archive with its SHA-256, and staff can request it. Copies in a later look are stored in `document_style_reprints`, one for each look. If the latest look cannot be drawn, the PDF first issued is given instead.

## Deleting

A saved design or an earlier wording is deleted with one click and can be put back with **Undo**; a deleted design is kept for 30 days. Deleting the design in use switches every document to the AH default design, with the same address and telephone numbers.

## Permissions

Only an administrator may change documents. The `document-branding` Edge Function and the database functions check this again.
