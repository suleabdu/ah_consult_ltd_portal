#!/usr/bin/env node
/**
 * Builds the bulk exam setup workbook that staff download from the Exam Portal
 * ("Bulk exam setup"):
 *   frontend/templates/AHCT_Bulk_Exam_Setup_Template.xlsx
 *     Exams · Questions · Candidates · Instructions
 * Usage: node scripts/build-bulk-exam-template.mjs
 * The headings must stay in step with frontend/js/exam-bulk.js (EXAM_COLS, QUESTION_COLS,
 * CANDIDATE_COLS). Rows are linked by the Exam Key column.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "frontend", "templates");
export const EXAM_COLS = ["Exam Key", "Title", "Course Code", "Intake", "Duration (minutes)", "Opens", "Closes", "Pass Mark", "Retakes", "Result Counts", "Retake Mode", "All Questions Required", "Supervision", "Camera", "Warning Limit", "When Limit Passed", "Show On Public Schedule", "Instructions", "Requirements"];
export const QUESTION_COLS = ["Exam Key", "Question", "Type", "Options", "Correct", "Marks", "Required"];
export const CANDIDATE_COLS = ["Exam Key", "Full Name", "Email", "Student ID"];

const EXAMS = [
  ["CAD-FINAL", "AutoCAD Final Assessment", "CAD101", "", "60", "2027-01-15 09:00", "2027-01-15 17:00", "50", "1", "highest", "continue", "no", "yes", "yes", "2", "flag", "yes", "Answer all questions. Save your drawing as PDF.", "Laptop with AutoCAD installed; working camera."],
  ["REV-QUIZ", "Revit Basics Quiz", "REV101", "", "30", "", "", "", "0", "highest", "fresh", "yes", "no", "no", "", "", "no", "", ""],
];
const QUESTIONS = [
  ["CAD-FINAL", "Which drawing shows a building's internal layout as seen from above?", "single", "Elevation|Floor plan|Section|Site plan", "2", "2", "yes"],
  ["CAD-FINAL", "Select all items of personal protective equipment required on site.", "multiple", "Safety helmet|Safety boots|Sandals|High-visibility vest", "1|2|4", "3", "yes"],
  ["CAD-FINAL", "Explain how layers help you organise a drawing.", "essay", "", "", "10", "no"],
  ["REV-QUIZ", "A Revit family can contain parameters.", "true_false", "", "True", "1", ""],
  ["REV-QUIZ", "What does BIM stand for?", "short", "", "Building Information Modelling|Building Information Modeling", "2", ""],
];
const CANDIDATES = [
  ["CAD-FINAL", "Ada Obi", "ada.obi@example.com", "AHCT2611001"],
  ["CAD-FINAL", "Musa Bello", "musa.bello@example.com", "AHCT2611002"],
  ["REV-QUIZ", "Ada Obi", "ada.obi@example.com", "AHCT2611001"],
];
const INSTRUCTIONS = [
  ["AH Student Hub - bulk exam setup template"],
  [""],
  ["How to use"],
  ["1. Exams sheet: one exam per row. Give each exam a short Exam Key (e.g. CAD-FINAL); the other sheets use it to link rows to the exam."],
  ["2. Questions sheet: one question per row, with the Exam Key of its exam."],
  ["3. Candidates sheet: one candidate per row, with the Exam Key. Use the student's email and student ID."],
  ["4. Delete or replace the example rows. Keep every heading row exactly as it is."],
  ["5. In the Exam Portal choose Bulk exam setup > Upload filled template. A preview checks every row; nothing is saved until you confirm."],
  ["6. Exams are created as drafts. Tick 'Publish complete exams' in the preview to publish the ones that pass every check."],
  ["Limits: 50 exams, 300 questions per exam and 500 candidates per exam in one file. Use the .xlsx file (all three sheets are needed)."],
  [""],
  ["Exams sheet"],
  ["Exam Key", "Required. Unique short code, letters, numbers and - or _ (up to 40 characters)."],
  ["Title", "Required. 3 to 200 characters."],
  ["Course Code", "Recommended. A course code from the course list, e.g. CAD101. Needed to create new student records for candidates."],
  ["Intake", "Optional. The intake name exactly as shown in the portal. Empty = the current intake."],
  ["Duration (minutes)", "Required. 1 to 600."],
  ["Opens / Closes", "Optional. Date and time as YYYY-MM-DD HH:MM (24-hour), e.g. 2027-01-15 09:00. Closes must be after Opens. Retakes can only be started inside these times."],
  ["Pass Mark", "Optional. Marks needed to pass, e.g. 50."],
  ["Retakes", "Optional. 0 to 5 extra attempts after the first (default 0)."],
  ["Result Counts", "Optional. highest (highest marked attempt, default) or latest."],
  ["Retake Mode", "Optional. fresh (a retake starts with empty answers, default) or continue (a retake keeps the previous answers and document). A retake after a missing required document always keeps the answers."],
  ["All Questions Required", "Optional. yes = every question must be answered before submitting; no (default) = only questions marked Required."],
  ["Supervision / Camera", "Optional. yes or no (default yes). Camera needs Supervision."],
  ["Warning Limit", "Optional. 0 to 5 supervision warnings (default 2)."],
  ["When Limit Passed", "Optional. flag (count warnings and flag the attempt; the exam continues; default) or submit (submit automatically)."],
  ["Show On Public Schedule", "Optional. yes or no (default yes): title, course and times appear at /exams."],
  ["Instructions / Requirements", "Optional. Shown to candidates before and during the exam."],
  [""],
  ["Questions sheet"],
  ["Type", "single, multiple, true_false, short or essay."],
  ["Options", "single and multiple only: 2 to 12 options separated by |."],
  ["Correct", "single: option number. multiple: numbers separated by |. true_false: True or False. short: accepted answers separated by | (empty = marked by hand). essay: empty."],
  ["Marks", "Required. Above 0, e.g. 2 or 2.5."],
  ["Required", "Optional. yes = the candidate must answer it before submitting; no or empty = optional."],
  [""],
  ["Candidates sheet"],
  ["Email + Student ID", "Both are checked against student records. Existing students are linked. If neither exists, a student record is created with that ID in the exam's intake and course (admission and payment stay pending). An ID that belongs to another email is refused."],
];

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const col = (i) => (i >= 26 ? String.fromCharCode(64 + Math.floor(i / 26)) : "") + String.fromCharCode(65 + (i % 26));
function sheet(rows, widths, headerStyle) {
  const cols = `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`;
  const data = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
    const ref = col(ci) + (ri + 1), style = ri === 0 && headerStyle ? ' s="1"' : ' s="2"';
    return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  }).join("")}</row>`).join("");
  const freeze = headerStyle ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${freeze}${cols}<sheetData>${data}</sheetData></worksheet>`;
}
const SHEETS = [
  ["Exams", sheet([EXAM_COLS, ...EXAMS], [14, 34, 13, 18, 12, 18, 18, 10, 9, 13, 13, 12, 12, 9, 13, 17, 14, 44, 44], true)],
  ["Questions", sheet([QUESTION_COLS, ...QUESTIONS], [14, 70, 12, 50, 34, 9, 10], true)],
  ["Candidates", sheet([CANDIDATE_COLS, ...CANDIDATES], [14, 30, 34, 18], true)],
  ["Instructions", sheet(INSTRUCTIONS, [26, 130], false)],
];
const NS = "http://schemas.openxmlformats.org";
const files = {
  "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${SHEETS.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
  "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets>${SHEETS.map(([n], i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${NS}/package/2006/relationships">${SHEETS.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${SHEETS.length + 1}" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  "xl/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${NS}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE67E22"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs></styleSheet>`,
};
SHEETS.forEach(([, xml], i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = xml; });
const zipped = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, [strToU8(v), { mtime: new Date("2026-01-01T00:00:00Z") }]])), { level: 9 });
writeFileSync(join(OUT, "AHCT_Bulk_Exam_Setup_Template.xlsx"), zipped);
console.log("Wrote frontend/templates/AHCT_Bulk_Exam_Setup_Template.xlsx");
