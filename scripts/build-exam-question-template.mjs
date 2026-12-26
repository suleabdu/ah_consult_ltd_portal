#!/usr/bin/env node
/**
 * Builds the bulk exam question templates that tutors download from the Exam
 * Portal question editor:
 *   frontend/templates/AHCT_Exam_Questions_Template.xlsx  (Questions + Instructions sheets)
 *   frontend/templates/AHCT_Exam_Questions_Template.csv
 * Usage: node scripts/build-exam-question-template.mjs
 * The column headings must stay in step with importQuestions() in frontend/js/exam-manager.js.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { strToU8, zipSync } from "fflate";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "frontend", "templates");
export const HEADERS = ["Question", "Type", "Options", "Correct", "Marks", "Required", "Topic", "Difficulty"];
const ROWS = [
  ["Which drawing shows a building's internal layout as seen from above?", "single", "Elevation|Floor plan|Section|Site plan", "2", "2", "yes", "Drawings", "easy"],
  ["Select all items of personal protective equipment required on an active construction site.", "multiple", "Safety helmet|Safety boots|Sandals|High-visibility vest", "1|2|4", "3", "yes", "Site safety", "medium"],
  ["Reinforced concrete combines concrete with steel bars to resist tension.", "true_false", "", "True", "1", "no", "Materials", "easy"],
  ["What does the abbreviation PPE stand for?", "short", "", "Personal Protective Equipment|Personal Protection Equipment", "2", "no", "Site safety", "easy"],
  ["Explain three factors you would consider when choosing a colour scheme for a small office interior.", "essay", "", "", "10", "yes", "Interiors", "hard"],
];
const INSTRUCTIONS = [
  ["AH Student Hub - bulk exam question template"],
  [""],
  ["How to use"],
  ["1. Fill in the Questions sheet: one question per row. Keep the heading row exactly as it is."],
  ["2. Delete the five example rows before importing (or keep and edit them)."],
  ["3. In the Exam Portal open the exam > Questions > Import from spreadsheet, choose this file, check the preview and press Import."],
  ["4. You can import .xlsx or .csv files. Up to 300 questions per file."],
  [""],
  ["Columns"],
  ["Question", "Required. The question text (up to 5,000 characters)."],
  ["Type", "Required. One of: single (one correct option), multiple (several correct options), true_false, short (short typed answer), essay (long answer, marked by hand)."],
  ["Options", "single and multiple only. 2 to 12 options separated by a vertical bar |, e.g. Elevation|Floor plan|Section. Leave empty for other types."],
  ["Correct", "single: the option number, e.g. 2. multiple: option numbers separated by |, e.g. 1|2|4. true_false: True or False. short: accepted answers separated by | (not case-sensitive); leave empty to mark by hand. essay: leave empty."],
  ["Marks", "Required. Marks for the question, e.g. 2 or 2.5."],
  ["Required", "Optional. yes = the candidate must answer this question before submitting; no or empty = optional."],
  ["Topic", "Optional. Any topic name, e.g. Site safety. Used by the question bank and random questions."],
  ["Difficulty", "Optional. easy, medium or hard."],
  [""],
  ["Marking"],
  ["single, multiple, true_false and short answers with accepted answers are marked automatically when the candidate submits."],
  ["Essays, and short answers without accepted answers, are marked by the tutor or coordinator in Submissions."],
];

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const col = (i) => String.fromCharCode(65 + i);
function sheet(rows, widths, headerStyle) {
  const cols = `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`;
  const data = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
    const ref = col(ci) + (ri + 1), style = ri === 0 && headerStyle ? ' s="1"' : ' s="2"';
    if (v !== "" && /^\d+(\.\d+)?$/.test(v) && ci === 4) return `<c r="${ref}"${style}><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  }).join("")}</row>`).join("");
  const freeze = headerStyle ? '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${freeze}${cols}<sheetData>${data}</sheetData></worksheet>`;
}
const files = {
  "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
  "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Questions" sheetId="1" r:id="rId1"/><sheet name="Instructions" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
  "xl/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEA580C"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs></styleSheet>`,
  "xl/worksheets/sheet1.xml": sheet([HEADERS, ...ROWS], [70, 14, 50, 34, 9, 10], true),
  "xl/worksheets/sheet2.xml": sheet(INSTRUCTIONS, [22, 120], false),
};
const zipped = zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, [strToU8(v), { mtime: new Date("2026-01-01T00:00:00Z") }]])), { level: 9 });
writeFileSync(join(OUT, "AHCT_Exam_Questions_Template.xlsx"), zipped);
const cell = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
writeFileSync(join(OUT, "AHCT_Exam_Questions_Template.csv"), "﻿" + [HEADERS, ...ROWS].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n");
console.log("Wrote exam question templates to frontend/templates/");
