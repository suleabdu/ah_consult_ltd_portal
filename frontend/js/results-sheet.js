/* V20.8: the results spreadsheet, shared by the Course results page and the tutor's Students & Grades page.
 *   AHResultsSheet.download(fileName, rows, null, rules)  - a ready-filled .xlsx template, one row per student and course
 *   AHResultsSheet.template(items) - the rules shared by the chosen results, or a sentence saying why one template cannot hold them
 *   AHResultsSheet.read(file)                - Promise of { rows: [{ row, student_id, name, course_code, attendance, ca, exams, extra, rules }], skipped, rules }
 *   AHResultsSheet.sameName(a, b)            - whether two spellings can be the same person (order and middle names do not matter)
 *   AHResultsSheet.downloadExam(fileName, rows, top) / readExam(file) - the same for one paper or practical exam: { row, student_id, name, mark, feedback }
 * Marks stay as typed text here; the database tidies and checks them (mark_tidy, migration 112). Rows with no marks at all are left out. */
(function () {
  'use strict';
  var HEAD = ['Student ID', 'Student Name', 'Course Code'], CORE = { attendance: 40, ca: 30, exams: 30 }, MAX_BYTES = 5 * 1024 * 1024, MAX_ROWS = 1000;
  var limits = function () { return window.AHGrading ? window.AHGrading.of() : CORE; };
  var partsOf = function (g) { return window.AHGrading ? window.AHGrading.parts(g || undefined) : [{ key: 'attendance', label: 'Attendance', max: 40 }, { key: 'ca', label: 'CA', max: 30 }, { key: 'exams', label: 'Exams', max: 30 }]; };
  var markOf = function (r, k) { return CORE[k] ? r[k] : (r.extra || {})[k]; };
  // The limits are part of the headings, so a template made under older rules is recognised when it comes back.
  var heads = function (g) { return HEAD.concat(partsOf(g).map(function (p) { return p.label + ' (' + p.max + ')'; })); };
  var flat = function (v) { return String(v == null ? '' : v).trim().toLowerCase().replace(/\s+/g, ' '); };
  // Which rules a file was made under: the standard ones or those of an intake. Each needs all of its headings with the same limits.
  function made(row) {
    var cells = (row || []).map(function (v) { var m = /^(.*?) ?\((\d+)\)$/.exec(flat(v)); return m ? { label: m[1], max: Number(m[2]) } : { label: flat(v), max: null }; }), use = window.AHGrading ? window.AHGrading.inUse() : [null];
    var usual = { attendance: 40, ca: 30, exams: 30, exam: 30 }, known = {}; use.forEach(function (g) { partsOf(g).forEach(function (p) { known[flat(p.label)] = 1; }); });
    var marks = cells.filter(function (c) { return c.max != null || known[c.label] || usual[c.label]; }).map(function (c) { return { label: c.label === 'exam' && !known.exam ? 'exams' : c.label, max: c.max == null ? usual[c.label] : c.max }; });
    return { marks: marks, rules: use.filter(function (g) { var ps = partsOf(g); return ps.length === marks.length && ps.every(function (p) { return marks.some(function (m) { return m.label === flat(p.label) && m.max === p.max; }); }); })[0] };
  }
  function checkLimits(row) {
    var m = made(row); if (m.rules !== undefined) return m.rules;
    throw new Error('This template was made before the score limits changed. They are now ' + (window.AHGrading ? window.AHGrading.list() : 'Attendance 40, CA 30 and Exams 30') + '. Download the template again and enter the marks there.');
  }
  var HELP = function (g) { var G = window.AHGrading; return ['How to use this template', '', '1. Open the Results sheet. Each row is one student on one course.', '2. Type the marks: ' + partsOf(g).map(function (p) { return p.label + ' 0 to ' + p.max; }).join(', ') + '. Halves are rounded up to a whole number, and the check shows every change before you save.',
    '3. Do not change the headings, Student ID, Student Name or Course Code, and keep one row for each student and course.', '4. Type 0 only when the mark really is zero. Leave a mark empty if you do not have it yet: an empty cell never removes a saved mark.', '5. Save the file as .xlsx or .csv, then choose Upload results and check the preview.',
    '', 'The total and grade are worked out by the system: ' + (G ? G.key(g && g.bands) : '') + '.', 'Marks from the Exam Portal fill the ' + partsOf(g).filter(function (p) { return p.key === 'exams'; })[0].label + ' column by themselves once an exam is marked.', 'Uploaded marks are drafts. A result can be published when all its marks are in. Students see each course as soon as it is published.']; };
  var NS = 'http://schemas.openxmlformats.org/', XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  // Control characters are not allowed in a spreadsheet file.
  function x(v) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function text(ref, v, s) { return '<c r="' + ref + '" t="inlineStr" s="' + s + '"><is><t xml:space="preserve">' + x(v) + '</t></is></c>'; }
  // One paper or practical exam: a mark (or the word Absent) for each candidate.
  var EXAM_HEAD = ['Student ID', 'Student Name', 'Mark', 'Feedback'];
  function examParts(rows, top) {
    var last = Math.max(rows.length + 1, 2), p = parts([]), help = ['How to use this template', '', '1. Open the Results sheet. Each row is one candidate for this exam.', '2. Type the mark, from 0 to ' + top + '. Type Absent for a student who did not take the exam.', '3. Do not change the headings, Student ID or Student Name, and keep one row for each student.',
      '4. Type 0 only when the mark really is zero. Leave the mark empty to skip a student for now.', '5. Feedback is optional. The student sees it with the result.', '6. Save the file as .xlsx or .csv, then choose Upload marks and check the preview.', '', 'Each mark goes into the Exams part (out of ' + limits().exams + ') of the course result. Students see it when the course result is published.'];
    var body = rows.map(function (r, i) { var n = i + 2, m = String(r.mark == null ? '' : r.mark); return '<row r="' + n + '">' + text('A' + n, r.student_id, 0) + text('B' + n, r.name, 0) + (m === '' ? '<c r="C' + n + '" s="2"/>' : isNaN(m) ? text('C' + n, m, 2) : '<c r="C' + n + '" s="2"><v>' + Number(m) + '</v></c>') + text('D' + n, r.feedback, 0) + '</row>'; }).join('');
    p['xl/worksheets/sheet1.xml'] = XML + '<worksheet xmlns="' + NS + 'spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="20" customWidth="1"/><col min="2" max="2" width="32" customWidth="1"/><col min="3" max="3" width="14" customWidth="1"/><col min="4" max="4" width="50" customWidth="1"/></cols><sheetData><row r="1">' + EXAM_HEAD.map(function (h, i) { return text('ABCD'[i] + '1', h, 1); }).join('') + '</row>' + body +
      '</sheetData><dataValidations count="1"><dataValidation type="custom" allowBlank="1" showErrorMessage="1" errorTitle="Check this mark" error="Type a number from 0 to ' + top + ', or Absent." sqref="C2:C' + last + '"><formula1>OR(LOWER(C2)=&quot;absent&quot;,AND(ISNUMBER(C2),C2&gt;=0,C2&lt;=' + Number(top) + '))</formula1></dataValidation></dataValidations></worksheet>';
    p['xl/worksheets/sheet2.xml'] = XML + '<worksheet xmlns="' + NS + 'spreadsheetml/2006/main"><cols><col min="1" max="1" width="120" customWidth="1"/></cols><sheetData>' + help.map(function (h, i) { return '<row r="' + (i + 1) + '">' + text('A' + (i + 1), h, 0) + '</row>'; }).join('') + '</sheetData></worksheet>';
    return p;
  }
  function parts(rows, g) {
    var ps = partsOf(g), last = Math.max(rows.length + 1, 2), rule = function (col, top) { return '<dataValidation type="whole" allowBlank="1" showErrorMessage="1" errorTitle="Check this mark" error="Type a whole number from 0 to ' + top + '." sqref="' + col + '2:' + col + last + '"><formula1>0</formula1><formula2>' + top + '</formula2></dataValidation>'; };
    // A reopened result may have a mark above today's limit; it is checked against its own limits when it is uploaded.
    var top = function (k) { return rows.reduce(function (m, r) { return Math.max(m, Number(markOf(r, k.key)) || 0); }, k.max); };
    var body = rows.map(function (r, i) {
      var n = i + 2, mark = function (col, v) { return v == null || v === '' ? '<c r="' + col + n + '" s="2"/>' : '<c r="' + col + n + '" s="2"><v>' + Number(v) + '</v></c>'; };
      return '<row r="' + n + '">' + text('A' + n, r.student_id, 0) + text('B' + n, r.name, 0) + text('C' + n, r.course_code, 0) + ps.map(function (p, i) { return mark(col(3 + i), markOf(r, p.key)); }).join('') + '</row>';
    }).join('');
    var type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.', rel = NS + 'officeDocument/2006/relationships';
    return {
      '[Content_Types].xml': XML + '<Types xmlns="' + NS + 'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="' + type + 'sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="' + type + 'worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="' + type + 'worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="' + type + 'styles+xml"/></Types>',
      '_rels/.rels': XML + '<Relationships xmlns="' + NS + 'package/2006/relationships"><Relationship Id="rId1" Type="' + rel + '/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      'xl/workbook.xml': XML + '<workbook xmlns="' + NS + 'spreadsheetml/2006/main" xmlns:r="' + rel + '"><sheets><sheet name="Results" sheetId="1" r:id="rId1"/><sheet name="Instructions" sheetId="2" r:id="rId2"/></sheets></workbook>',
      'xl/_rels/workbook.xml.rels': XML + '<Relationships xmlns="' + NS + 'package/2006/relationships"><Relationship Id="rId1" Type="' + rel + '/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="' + rel + '/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="' + rel + '/styles" Target="styles.xml"/></Relationships>',
      'xl/styles.xml': XML + '<styleSheet xmlns="' + NS + 'spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFAE4C1D"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF7ED"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf fillId="3" applyFill="1"/></cellXfs></styleSheet>',
      'xl/worksheets/sheet1.xml': XML + '<worksheet xmlns="' + NS + 'spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="20" customWidth="1"/><col min="2" max="2" width="32" customWidth="1"/><col min="3" max="' + (3 + ps.length) + '" width="16" customWidth="1"/></cols><sheetData><row r="1">' + heads(g).map(function (h, i) { return text(col(i) + '1', h, 1); }).join('') + '</row>' + body + '</sheetData><dataValidations count="' + ps.length + '">' + ps.map(function (p, i) { return rule(col(3 + i), top(p)); }).join('') + '</dataValidations></worksheet>',
      'xl/worksheets/sheet2.xml': XML + '<worksheet xmlns="' + NS + 'spreadsheetml/2006/main"><cols><col min="1" max="1" width="120" customWidth="1"/></cols><sheetData>' + HELP(g).map(function (h, i) { return '<row r="' + (i + 1) + '">' + text('A' + (i + 1), h, 0) + '</row>'; }).join('') + '</sheetData></worksheet>'
    };
  }
  // Any list (V20.27): one sheet with headings, and a second sheet that says where it came from.
  function col(i) { return (i > 25 ? String.fromCharCode(64 + Math.floor(i / 26)) : '') + String.fromCharCode(65 + i % 26); }
  function tableParts(t) {
    var p = parts([]), row = function (cells, n, s) { return '<row r="' + n + '">' + cells.map(function (v, i) { return typeof v === 'number' ? '<c r="' + col(i) + n + '" s="' + s + '"><v>' + v + '</v></c>' : text(col(i) + n, v, s); }).join('') + '</row>'; };
    var wide = t.heads.map(function (h, i) { return Math.min(48, Math.max(12, h.length + 2, t.rows.reduce(function (m, r) { return Math.max(m, String(r[i]).length + 2); }, 0))); });
    p['xl/workbook.xml'] = p['xl/workbook.xml'].replace('name="Results"', 'name="Students"').replace('name="Instructions"', 'name="About this file"');
    p['xl/worksheets/sheet1.xml'] = XML + '<worksheet xmlns="' + NS + 'spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' + wide.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols><sheetData>' + row(t.heads, 1, 1) + t.rows.map(function (r, i) { return row(r, i + 2, 0); }).join('') + '</sheetData></worksheet>';
    p['xl/worksheets/sheet2.xml'] = XML + '<worksheet xmlns="' + NS + 'spreadsheetml/2006/main"><cols><col min="1" max="1" width="110" customWidth="1"/></cols><sheetData>' + t.about.map(function (h, i) { return row([h], i + 1, 0); }).join('') + '</sheetData></worksheet>';
    return p;
  }
  // A plain, uncompressed zip: all an .xlsx needs.
  var TABLE = null;
  function crc(b) {
    if (!TABLE) { TABLE = []; for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; TABLE[n] = c >>> 0; } }
    var r = 0xffffffff; for (var i = 0; i < b.length; i++) r = TABLE[(r ^ b[i]) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0;
  }
  function zip(files) {
    var enc = new TextEncoder(), out = [], dir = [], at = 0, dirSize = 0, le = function (n, size) { var a = []; for (var i = 0; i < size; i++) a.push((n >>> (8 * i)) & 255); return a; };
    Object.keys(files).forEach(function (name) {
      var nm = enc.encode(name), data = enc.encode(files[name]), common = [].concat(le(20, 2), le(0x0800, 2), le(0, 2), le(0, 2), le(0x21, 2), le(crc(data), 4), le(data.length, 4), le(data.length, 4), le(nm.length, 2), le(0, 2));
      out.push(new Uint8Array([80, 75, 3, 4].concat(common)), nm, data);
      dir.push(new Uint8Array([80, 75, 1, 2].concat(le(20, 2), common, le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(at, 4))), nm);
      at += 30 + nm.length + data.length; dirSize += 46 + nm.length;
    });
    var count = Object.keys(files).length;
    return out.concat(dir, [new Uint8Array([80, 75, 5, 6, 0, 0, 0, 0].concat(le(count, 2), le(count, 2), le(dirSize, 4), le(at, 4), le(0, 2)))]);
  }
  function build(rows, top, g) { return new Blob(zip(rows.heads ? tableParts(rows) : top == null ? parts(rows, g) : examParts(rows, top)), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }); }
  // One template has one set of assessments, so results of intakes with different ones need a file each.
  function template(items) {
    var G = window.AHGrading, all = {}; items.forEach(function (x) { all[x.rules == null ? '' : x.rules] = 1; }); var ids = Object.keys(all);
    var shapes = ids.map(function (id) { return JSON.stringify(G.parts(G.of(id === '' ? null : Number(id))).map(function (p) { return [flat(p.label), p.max]; })); });
    if (shapes.some(function (s) { return s !== shapes[0]; })) return { error: 'These students are in intakes with different assessments. Choose one intake first, then download its template.' };
    return { rules: G.of(ids[0] === '' ? null : Number(ids[0])) };
  }
  function download(name, rows, top, g) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(build(rows, top, g)); a.download = name.replace(/[^\w.-]+/g, '-'); document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function csv(t) {
    var rows = [[]], cell = '', q = false, first = t.replace(/^\ufeff/, ''), line = first.split(/\r?\n/, 1)[0], sep = line.indexOf(',') < 0 && line.indexOf(';') >= 0 ? ';' : ',';
    for (var i = 0; i < first.length; i++) {
      var c = first[i];
      if (q) { if (c === '"' && first[i + 1] === '"') { cell += c; i++; } else if (c === '"') q = false; else cell += c; }
      else if (c === '"') q = true; else if (c === sep) { rows[rows.length - 1].push(cell); cell = ''; }
      else if (c === '\n') { rows[rows.length - 1].push(cell); cell = ''; rows.push([]); } else if (c !== '\r') cell += c;
    }
    rows[rows.length - 1].push(cell); return rows;
  }
  // A spreadsheet turns some typing (10/5) into a date; it is passed on as a date so the check can say so.
  function cellText(c) { return c == null ? '' : c instanceof Date ? (isNaN(c) ? '' : c.toISOString().slice(0, 10)) : String(c).trim(); }
  // A dash or N/A in place of a mark means there is none.
  function noMark(v) { return /^[\s\u00a0\u200b\ufeff]*(-+|\u2013|\u2014|n\/a|na)?[\s\u00a0\u200b\ufeff]*$/i.test(v); }
  async function readExam(file) {
    var g = await grid(file), key = function (v) { return String(v == null ? '' : v).toLowerCase().replace(/[^a-z]/g, ''); }, at = -1, cols = {};
    for (var i = 0; i < Math.min(g.length, 10) && at < 0; i++) if ((g[i] || []).map(key).indexOf('studentid') >= 0) at = i;
    if (at >= 0) (g[at] || []).forEach(function (h, n) { var k = { studentid: 'student_id', studentname: 'name', name: 'name', mark: 'mark', marks: 'mark', score: 'mark', feedback: 'feedback' }[key(h)]; if (k && cols[k] === undefined) cols[k] = n; });
    if (cols.student_id === undefined || cols.mark === undefined) throw new Error('This is not the marks template. It needs the headings Student ID and Mark.');
    var rows = [], skipped = 0;
    g.slice(at + 1).forEach(function (line, n) {
      var v = function (k) { return cellText(cols[k] === undefined ? '' : line[cols[k]]); }, r = { row: at + n + 2, student_id: v('student_id'), name: v('name'), mark: v('mark'), feedback: v('feedback') };
      if (noMark(r.mark)) { if (r.student_id) skipped++; return; }
      rows.push(r);
    });
    if (!rows.length) throw new Error('No marks were found in this file. Fill in the Mark column first.');
    if (rows.length > MAX_ROWS) throw new Error('Upload up to 1,000 marks at a time. This file has ' + rows.length.toLocaleString() + '.');
    return { rows: rows, skipped: skipped };
  }
  async function grid(file) {
    if (!/\.(xlsx|csv)$/i.test(file.name)) throw new Error('Choose the template saved as .xlsx or .csv.');
    if (file.size > MAX_BYTES) throw new Error('This file is too large. Use the template.');
    try { return /\.csv$/i.test(file.name) ? csv(await file.text()) : await window.readXlsxFile(file); } catch (e) { throw new Error('This file could not be read. Save it again as .xlsx and try once more.'); }
  }
  async function read(file) {
    if (!/\.(xlsx|csv)$/i.test(file.name)) throw new Error('Choose the results template saved as .xlsx or .csv.');
    if (file.size > MAX_BYTES) throw new Error('This file is too large. Use the results template.');
    var grid;
    try { grid = /\.csv$/i.test(file.name) ? csv(await file.text()) : await window.readXlsxFile(file); } catch (e) { throw new Error('This file could not be read. Save it again as .xlsx and try once more.'); }
    var key = function (v) { return String(v == null ? '' : v).toLowerCase().replace(/[^a-z]/g, ''); }, at = -1, cols = {};
    for (var i = 0; i < Math.min(grid.length, 10) && at < 0; i++) if ((grid[i] || []).map(key).indexOf('studentid') >= 0) at = i;
    if (at >= 0) (grid[at] || []).forEach(function (h, n) { var k = { studentid: 'student_id', studentname: 'name', name: 'name', coursecode: 'course_code' }[key(h)]; if (k && cols[k] === undefined) cols[k] = n; });
    var missing = [['student_id', 'Student ID'], ['course_code', 'Course Code']].filter(function (c) { return cols[c[0]] === undefined; }).map(function (c) { return c[1]; }), found = made(grid[at]);
    // A file with only some of the headings of today's rules is missing one; otherwise it belongs to other rules.
    if (!found.rules) partsOf().forEach(function (p) { if (!found.marks.some(function (m) { return m.label === flat(p.label); })) missing.push(p.label); });
    if (missing.length && (missing.length === 1 || !found.marks.length || cols.student_id === undefined || cols.course_code === undefined)) throw new Error('This is not the results template. Missing heading: ' + missing.join(', ') + '.');
    var rules = checkLimits(grid[at]), ps = partsOf(rules);
    (grid[at] || []).forEach(function (h, n) { var l = flat(h).replace(/ ?\(\d+\)$/, ''); ps.forEach(function (p) { if ((l === flat(p.label) || (l === 'exam' && p.key === 'exams')) && cols['=' + p.key] === undefined) cols['=' + p.key] = n; }); });
    var rows = [], skipped = 0;
    grid.slice(at + 1).forEach(function (g, n) {
      var v = function (k) { return cellText(g[cols[k]]); }, r = { row: at + n + 2, student_id: v('student_id'), name: cols.name === undefined ? '' : v('name'), course_code: v('course_code') }, blank = true;
      ps.forEach(function (p) { var m = v('=' + p.key); if (!noMark(m)) blank = false; if (CORE[p.key]) r[p.key] = m; else (r.extra = r.extra || {})[p.key] = m; });
      if (rules && rules.id != null) r.rules = rules.id;
      if (blank) { if (r.student_id || r.course_code) skipped++; return; }
      rows.push(r);
    });
    if (!rows.length) throw new Error('No marks were found in this file. Fill in at least one mark first.');
    if (rows.length > MAX_ROWS) throw new Error('Upload up to 1,000 results at a time. This file has ' + rows.length.toLocaleString() + '.');
    return { rows: rows, skipped: skipped, rules: rules };
  }
  function sameName(a, b) {
    var words = function (t) { return String(t || '').toLowerCase().replace(/['’`.]/g, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean); }, x = words(a), y = words(b), inside = function (p, q) { return p.every(function (w) { return q.indexOf(w) >= 0; }); };
    return !x.length || !y.length || inside(x, y) || inside(y, x);
  }
  // Marks entered by mistake: clear them, or move them to the right course of the same student (results_clear and results_move, migration 118).
  // o: { sb, esc, toast, modal, done }; r: { application_id, course_code, name, course, attendance, ca, exams, extra, rules, exams_source, approved }.
  async function putRight(o, r) {
    var esc = o.esc, now = partsOf(window.AHGrading && window.AHGrading.of(r.rules)).map(function (p) { return [esc(p.label), markOf(r, p.key)]; }).map(function (x) { return x[0] + ' <b>' + (x[1] == null ? '-' : x[1]) + '</b>'; }).join(' · ');
    var m = o.modal('<h3>Clear or move marks</h3><p class="sub"><b>' + esc(r.name) + '</b> · ' + esc(r.course) + '<br>' + now + '</p><label for="prWhat">What should happen to these marks?</label><select class="in" id="prWhat"><option value="">Clear them: go back to no marks</option></select><p class="sub" id="prHelp" role="status"></p>' +
      '<label for="prWhy">Reason</label><input class="in" id="prWhy" maxlength="250" placeholder="For example: entered on the wrong course"><p class="cr-err" role="alert"></p><div class="row"><button type="button" class="btn r" id="prGo">Clear marks</button><button type="button" class="btn g" id="prNo">Cancel</button></div>');
    var q = function (id) { return m.querySelector('#' + id); }, err = m.querySelector('.cr-err'), portal = r.exams != null && r.exams_source === 'exam_portal';
    function say() {
      var to = q('prWhat'), move = !!to.value; q('prGo').textContent = move ? 'Move marks' : 'Clear marks'; q('prGo').classList.toggle('r', !move);
      q('prHelp').textContent = (move ? 'The marks leave this course and are saved under ' + to.selectedOptions[0].textContent.replace(/^Move them to /, '') + '.' : 'Every box becomes empty. You can enter marks again at any time.') + (portal ? ' The exam mark came from the Exam Portal, so it stays with this course.' : '') + (r.approved ? ' The approval is withdrawn.' : '') + ' The old marks stay in the activity log.';
    }
    say(); q('prWhat').onchange = say; q('prNo').onclick = function () { m.remove(); }; q('prWhat').focus();
    q('prGo').onclick = async function (e) {
      var b = e.currentTarget, why = q('prWhy').value.trim(), to = q('prWhat').value;
      if (why.length < 5) { err.textContent = 'Write a short reason, at least 5 characters.'; q('prWhy').focus(); return; }
      err.textContent = ''; b.disabled = true;
      var x = to ? await o.sb.rpc('results_move', { p_application: r.application_id, p_from: r.course_code, p_to: to, p_reason: why }) : await o.sb.rpc('results_clear', { p_application: r.application_id, p_course: r.course_code, p_reason: why });
      if (x.error) { b.disabled = false; err.textContent = x.error.message; return; }
      m.remove(); o.toast(to ? 'Marks moved to ' + to + '.' : 'Marks cleared for ' + r.name + '.'); o.done();
    };
    var t = await o.sb.rpc('results_move_targets', { p_application: r.application_id, p_course: r.course_code });
    if (m.isConnected && !t.error) (t.data || []).forEach(function (c) { q('prWhat').add(new Option('Move them to ' + c.name + (c.level ? ' (' + c.level + ')' : '') + ', ' + c.code, c.code)); });
  }
  window.AHResultsSheet = { template: template, download: download, table: download, build: build, read: read, checkLimits: checkLimits, sameName: sameName, putRight: putRight, downloadExam: download, readExam: readExam };
})();
