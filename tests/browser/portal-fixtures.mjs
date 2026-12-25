// Synthetic records for tests/browser/portals.browser.mjs. Every name, email and number is invented.
const day = (d) => new Date(Date.now() - d * 864e5).toISOString();
const SID = '00000000-0000-4000-8000-0000000000a1', TID = '00000000-0000-4000-8000-0000000000b1', AID = '00000000-0000-4000-8000-0000000000c1', FID = '00000000-0000-4000-8000-0000000000c2', HID = '00000000-0000-4000-8000-0000000000d1';
const COURSES = [
  { code: 'CAD-B', name: 'AutoCAD Essentials', category: 'Beginner', fee_ngn: 75000, is_active: true, status: 'published' },
  { code: 'REV-B', name: 'Revit Basics', category: 'Beginner', fee_ngn: 90000, is_active: true, status: 'published' }
];
const INTAKES = [{ id: 'i1', label: 'January 2027', year: 2027, month: 1, is_active: true, opens_at: day(30), closes_at: day(-30) }];

export const users = {
  student: { id: SID, email: 'ada.student@example.test', name: 'Ada Student' },
  tutor: { id: TID, email: 'tunde.tutor@example.test', name: 'Tunde Tutor' },
  admin: { id: AID, email: 'grace.admin@example.test', name: 'Grace Admin' },
  finance: { id: FID, email: 'femi.finance@example.test', name: 'Femi Finance' },
  hr: { id: HID, email: 'hana.hr@example.test', name: 'Hana People' }
};

const application = {
  id: 'app1', student_id: 'AHS-2027-001', status: 'paid', admission_decision: 'approved', admission_note: null, admitted: true,
  intake_id: 'i1', intake_label: 'January 2027', intake_open: true, total_ngn: 165000, package_code: null, created_at: day(40),
  form_data: { surname: 'Student', firstName: 'Ada', phone: '08000000001', email: 'ada.student@example.test' },
  courses: [
    { code: 'CAD-B', name: 'AutoCAD Essentials', category: 'Beginner', fee: 75000, tutors: [{ id: 'l1', name: 'Tunde Tutor', email: 'tunde.tutor@example.test', phone: '08000000002' }], result: { ca: 25, exam_obj: 20, exam_prac: 28, total: 73, band: 'Distinction' } },
    { code: 'REV-B', name: 'Revit Basics', category: 'Beginner', fee: 90000, tutors: [], result: null }
  ]
};

export const studentRpc = {
  student_portal_access: true,
  portal_data: {
    profile: { full_name: 'Ada Student', phone: '08000000001', email: 'ada.student@example.test' },
    applications: [application], current_application: { id: 'app1' },
    performance: { application_id: 'app1', average: 73, rank: 2, graded: 1, class_size: 18 },
    assignments: [{ id: 'as1', title: 'Floor plan exercise', course_code: 'CAD-B', course_name: 'AutoCAD Essentials', description: 'Draw a two-bedroom plan.', due_at: day(-5), max_score: 20, closed: false, submission_mode: 'Online', question_set: [], submission: null }],
    lectures: [{ id: 'le1', title: 'Layers and blocks', description: 'Organising drawings.', held_at: day(2), course_code: 'CAD-B', course_name: 'AutoCAD Essentials', course_category: 'Beginner', material_path: null, tutor: 'Tunde Tutor' }],
    exams: [], catalog: COURSES, additions: [], deferments: [], open_intakes: INTAKES
  },
  student_academic_record: { courses: [] },
  portal_phase5_data: { documents: [], timeline: [{ at: day(40), title: 'Application submitted' }, { at: day(30), title: 'Admitted' }], notifications: [{ id: 'n1', title: 'Welcome to the Student Portal', body: 'Your courses are ready.', created_at: day(29), read_at: null }] },
  student_next_intake_eligibility: { eligible: false, reason: 'You are enrolled for the current intake.' },
  student_portal_exams: [],
  student_course_addition_options: [], student_course_addition_eligibility: { eligible: false, reason: 'Course additions are closed.' },
  published_student_results: [], my_exam_results: [],
  academic_calendar_published: { calendar: { title: '2027 session' }, periods: [{ id: 'p1', kind: 'teaching', title: 'Teaching', starts_on: day(30).slice(0, 10), ends_on: day(-60).slice(0, 10), audience: 'public' }] },
  my_learning: {
    attendance: [{ course_code: 'CAD-B', course_name: 'AutoCAD Essentials', course_category: 'Beginner', lectures_held: 6, present: 4, late: 1, absent: 1, excused: 0, percent: 83, recent: [{ title: 'Layers and blocks', held_at: day(2), status: 'present' }, { title: 'Dimensions', held_at: day(6), status: 'absent' }] }],
    materials: [{ id: 'm1', course_code: 'CAD-B', course_name: 'AutoCAD Essentials', title: 'Week 1 slides', description: 'Interface and drawing tools', file_path: 'x/a.pdf', file_name: 'week1.pdf', file_size: 2400000, created_at: day(3), uploaded_by_name: 'Tunde Tutor' }]
  }
};

export const tutorTables = {
  staff: [{ id: TID, full_name: 'Tunde Tutor', email: 'tunde.tutor@example.test', phone: '08000000002', role: 'tutor', status: 'approved' }],
  staff_roles: [{ code: 'tutor', duties: ['Teach your courses', 'Take attendance', 'Mark assessments'], dashboard_highlight: 'Your teaching this week' }],
  lecturers: [{ id: 'l1', full_name: 'Tunde Tutor', email: 'tunde.tutor@example.test', user_id: TID, is_active: true }],
  lecturer_courses: [{ lecturer_id: 'l1', course_code: 'CAD-B' }],
  courses: COURSES, intakes: INTAKES,
  lectures: [{ id: 'le1', lecturer_id: 'l1', course_code: 'CAD-B', intake_id: 'i1', title: 'Layers and blocks', description: 'Organising drawings.', held_at: day(2) }, { id: 'le2', lecturer_id: 'l1', course_code: 'CAD-B', intake_id: 'i1', title: 'Plotting', held_at: day(-5) }],
  assignments: [], exams: [], course_materials: []
};

export const tutorRpc = {
  tutor_roster: [{ application_id: 'app1', student_id: 'AHS-2027-001', name: 'Ada Student', email: 'ada.student@example.test', phone: '08000000001', intake_id: 'i1', intake_label: 'January 2027', course_code: 'CAD-B', course_name: 'AutoCAD Essentials', course_category: 'Beginner', result: null }],
  tutor_feedback: [], portal_exam_analytics: [],
  academic_calendar_published: studentRpc.academic_calendar_published,
  lecture_register: { lecture: { id: 'le1', title: 'Layers and blocks', held_at: day(2), course_name: 'AutoCAD Essentials', intake_label: 'January 2027', can_mark: true }, students: [{ application_id: 'app1', student_id: 'AHS-2027-001', name: 'Ada Student', status: 'present', note: null }] },
  attendance_report: { lectures: 6, students: [{ application_id: 'app1', student_id: 'AHS-2027-001', name: 'Ada Student', intake_label: 'January 2027', present: 4, late: 1, absent: 1, excused: 0, percent: 83 }] }
};

export const adminTables = {
  staff: [{ id: AID, full_name: 'Grace Admin', email: 'grace.admin@example.test', role: 'administrator', status: 'approved', created_at: day(400) },
    { id: TID, full_name: 'Tunde Tutor', email: 'tunde.tutor@example.test', role: 'tutor', status: 'approved', created_at: day(200) },
    { id: FID, full_name: 'Femi Finance', email: 'femi.finance@example.test', role: 'finance', status: 'approved', created_at: day(100) }],
  courses: [...COURSES,
    { code: 'ARCD1', name: 'Architectural Design', category: 'Beginner', fee_ngn: 50000, workflow_status: 'draft', created_by: TID, package_requested: true },
    { code: 'BIM2', name: 'BIM Coordination', category: 'Intermediate', fee_ngn: 120000, workflow_status: 'approved', created_by: TID }],
  intakes: [...INTAKES,
    { id: 'i2', label: 'May 2027', year: 2027, month: 5, is_active: true, opens_at: day(-60), closes_at: day(-120) },
    { id: 'i0', label: 'September 2026', year: 2026, month: 9, is_active: false, opens_at: day(150), closes_at: day(90) }],
  applications: [{ id: 'app1', user_id: '00000000-0000-4000-8000-0000000000a1', student_id: 'AHS-2027-001', status: 'paid', admission_decision: 'approved', intake_id: 'i1', total_ngn: 165000, created_at: day(40),
    form_data: { surname: 'Student', firstName: 'Ada', phone: '08000000001', email: 'ada.student@example.test' }, application_courses: [{ course_code: 'CAD-B', fee_ngn: 75000 }], extra_answers: [{ id: 'q_source', label: 'How did you hear about us?', type: 'one', value: 'Facebook' }] }],
  lecturers: tutorTables.lecturers, lecturer_courses: tutorTables.lecturer_courses, lectures: tutorTables.lectures,
  payment_providers: [
    { id: 'pp1', kind: 'upperlink', label: 'Upperlink (test)', mode: 'test', enabled: true, is_default: true, config: { merchant_id: 'TEST-123', init_url: 'https://pay.example.test/init', verify_url: 'https://pay.example.test/verify/{reference}' }, secret_hints: { secret_key: '…9f2a' }, updated_at: day(3) },
    { id: 'pp2', kind: 'manual', label: 'Bank transfer', mode: 'live', enabled: false, is_default: false, config: { bank_name: 'Example Bank', account_name: 'AH Consult Ltd', account_number: '0000000000' }, secret_hints: {}, updated_at: day(9) }],
  course_materials: [], site_settings: [], audit_log: [{ id: 1, actor_name: 'Grace Admin', action: 'staff_approved', target: TID, note: 'Tunde Tutor', created_at: day(1) }]
};
// Application questions (V20.5): one published version; saving, publishing and discarding behave like the database.
const published = () => ({ id: 1, status: 'published', updated_at: day(20), updated_by_name: 'Grace Admin', published_at: day(20), definition: { core: { surname: { label: 'Family name', help: 'As it is on your certificate' } }, questions: [
  { id: 'q_source', type: 'one', label: 'How did you hear about us?', help: '', options: ['Friend', 'Facebook'], step: 'about', required: true, on: true, categories: [], courses: [] },
  { id: 'q_laptop', type: 'yesno', label: 'Do you have a laptop?', help: '', options: [], step: 'contact', required: false, on: false, categories: ['Beginner'], courses: [] }] } });
let formVersions = [published()];
const appForm = {
  application_form_admin: () => ({ versions: formVersions }),
  application_form_save: (a) => { formVersions = formVersions.filter((v) => v.status !== 'draft'); if (a.p_publish) formVersions.forEach((v) => { v.status = 'superseded'; }); const v = { ...published(), id: formVersions.length + 1, status: a.p_publish ? 'published' : 'draft', updated_at: new Date().toISOString(), definition: a.p_definition }; formVersions.unshift(v); return v; },
  application_form_discard_draft: () => { formVersions = formVersions.filter((v) => v.status !== 'draft'); return true; },
  reset: () => { formVersions = [published()]; }
};
export const adminRpc = {
  ...appForm,
  attendance_report: tutorRpc.attendance_report,
  academic_calendar_published: studentRpc.academic_calendar_published,
  staff_two_factor_status: [{ staff_id: AID, full_name: 'Grace Admin', email: 'grace.admin@example.test', role: 'administrator', has_authenticator: true, authenticator_added: day(10) }]
};

// V20.8: course results behave like the database (099), with fewer rules.
let courseMarks;
export const resetResults = () => { courseMarks = [['AHS-2027-001', 'Student Ada', 'CAD-B', null], ['AHS-2027-002', 'Eze <b>Ngozi</b>', 'CAD-B', [30, 20, 20]], ['AHS-2027-003', 'Bello Musa', 'CAD-B', [38, 28, 27], true]].map(([student_id, name, course_code, m, pub], i) => ({ student_id, name, course_code, intake_label: 'January 2027', application_id: 'app' + (i + 1), result_id: m ? 'res' + (i + 1) : null, attendance: m && m[0], ca: m && m[1], exams: m && m[2], grading_model: m && 'attendance_ca_exams_40_30_30', published_at: pub ? day(2) : null })); };
resetResults();
const band = (t) => (t >= 70 ? 'Distinction' : t >= 60 ? 'Credit' : t >= 50 ? 'Pass' : 'Fail'), sum = (r) => r.attendance + r.ca + r.exams;
Object.assign(adminRpc, {
  results_overview: () => ({ can: { upload: true, publish: true, reopen: true }, rows: courseMarks.map((r) => ({ ...r, total: r.result_id ? sum(r) : null, band: r.result_id ? band(sum(r)) : null })) }),
  results_import: (b) => { const counts = { new: 0, change: 0, same: 0, error: 0 }, rows = b.p_rows.map((x) => { const r = courseMarks.find((k) => k.student_id === x.student_id && k.course_code === x.course_code), m = [x.attendance, x.ca, x.exams].map(Number); let state, message; if (!r) { state = 'error'; message = 'No student has this Student ID.'; } else if (m[0] > 40 || x.ca === '') { state = 'error'; message = 'CA is empty. Type 0 only if the mark really is zero.'; } else state = !r.result_id ? 'new' : r.attendance === m[0] && r.ca === m[1] && r.exams === m[2] ? 'same' : 'change'; if (b.p_save && /X$/.test(x.name) && !x.confirmed) { state = 'error'; message = 'Not saved, because it was not confirmed.'; } counts[state]++; const before = r && r.result_id ? { attendance: r.attendance, ca: r.ca, exams: r.exams } : undefined; if (b.p_save && /new|change/.test(state)) Object.assign(r, { result_id: r.result_id || 'res-' + r.application_id, attendance: m[0], ca: m[1], exams: m[2], grading_model: 'attendance_ca_exams_40_30_30' }); return { row: x.row, student_id: x.student_id, course_code: x.course_code, name: r && r.name, state, message, check: /X$/.test(x.name) && state !== 'error' ? 'The file says ' + x.name + ', but this Student ID belongs to ' + r.name + '.' : undefined, before, total: m[0] + m[1] + m[2] }; }); return { saved: b.p_save, counts, rows }; },
  results_publish: (b) => { const l = courseMarks.filter((r) => b.p_results.includes(r.result_id) && !r.published_at); l.forEach((r) => { r.published_at = day(0); }); return l.length; },
  reopen_result_for_correction: (b) => { courseMarks.find((r) => r.result_id === b.p_result).published_at = null; return {}; }
});

const HR_AREAS = ['recruitment', 'hr_activities', 'governance_team', 'governance_roles', 'governance_audit', 'governance_health', 'governance_user_invite'];
const person = (id, name, vacancy_id, review_status, d) => ({ id, vacancy_id, full_name: name, email: id + '@example.test', phone: '08000000009', submitted_at: day(d), review_status, answers: {} });
export const hrTables = {
  staff: [{ id: HID, full_name: 'Hana People', email: 'hana.hr@example.test', role: 'hr', status: 'approved' }, { id: TID, full_name: 'Tunde Tutor', email: 'tunde.tutor@example.test', role: 'tutor', status: 'approved' }],
  staff_roles: [{ code: 'hr', name: 'Human resources', description: 'Careers and team', duties: ['Publish vacancies', 'Review applicants'], dashboard_highlight: 'Your hiring this week', dashboard_modules: HR_AREAS, is_system: true }, { code: 'tutor', name: 'Tutor', description: '', dashboard_modules: [], is_system: true }],
  role_dashboard_hidden_tabs: [], role_permissions: HR_AREAS.map((module) => ({ role: 'hr', module, level: 'write' })),
  recruitment_vacancies: [
    { id: 'v1', title: 'CAD Instructor', department: 'Training', location: 'Bauchi', employment_type: 'Full time', status: 'open', opens_at: day(10), closes_at: day(-3), published_at: day(10), feature_recruitment: true, created_at: day(12) },
    { id: 'v2', title: 'Site Architect', department: 'Projects', location: 'Bauchi', employment_type: 'Contract', status: 'open', opens_at: day(2), closes_at: day(-30), published_at: null, created_at: day(3) },
    { id: 'v3', title: 'Office Assistant', department: 'Operations', location: 'Bauchi', employment_type: 'Full time', status: 'open', opens_at: day(60), closes_at: day(20), published_at: day(60), feature_recruitment: true, created_at: day(61) }],
  recruitment_questions: [], recruitment_applications: [person('r1', 'Bola Applicant', 'v1', 'pending', 1), person('r2', 'Chidi Applicant', 'v1', 'shortlisted', 2), person('r3', 'Dayo Applicant', 'v3', 'rejected', 30)],
  recruitment_deletion_requests: [{ id: 'd1', application_id: 'r3', status: 'pending', reason: 'Duplicate', requested_at: day(1) }],
  hr_activities: [{ id: 'h1', title: 'Safety refresher', description: 'Yearly course.', kind: 'refresher', starts_at: day(-4), created_at: day(5) }, { id: 'h2', title: 'Team lunch', description: 'Done.', kind: 'activity', starts_at: day(9), created_at: day(20) }]
};
export const hrRpc = { can_read: true, can_write: true, governance_can_assign_role: true, academic_calendar_published: studentRpc.academic_calendar_published, system_health_snapshot: { database: 'ok', communications_queued: 0, communications_failed: 0, documents_issued: 4 }, audit_center: [] };

// V20.6: alerts, record-keeping rules and the own-data download. Small stand-ins that remember changes until reset.
const alertStart = () => [
  { key: 'payment_not_applied', severity: 'urgent', title: 'Payment received but the application did not move on', detail: '1 application(s) have a recorded payment but still show as unpaid. Open Payments and verify them.', first_seen: '2026-12-22T09:00:00Z', seen_name: null, seen_at: null },
  { key: 'messages_waiting', severity: 'warning', title: 'Messages are not being sent <b>x</b>', detail: '42 message(s) have waited more than a day, the oldest since 26 Oct 2026.', first_seen: '2026-12-20T09:00:00Z', seen_name: null, seen_at: null }];
const ruleStart = () => [['exam_devices', 12, 7], ['messages', 12, 340], ['notifications', 24, 0], ['unpaid_applications', 12, 1], ['whatsapp', 12, 0]].map(([key, months, would_remove]) => ({ key, months, would_remove, enabled: false, updated_at: '2026-12-23T08:00:00Z', updated_by_name: null, last_run: null, last_removed: 0 }));
let alertRows = alertStart(), ruleRows = ruleStart();
export const resetOperations = () => { alertRows = alertStart(); ruleRows = ruleStart(); };
Object.assign(adminRpc, {
  system_alerts_list: () => ({ last_scan: new Date().toISOString(), last_backup: { made_at: new Date().toISOString(), files: 17, bytes: 9e6, tested_at: new Date().toISOString() }, open: alertRows, resolved: [{ title: 'Payments are failing', first_seen: '2026-12-19T09:00:00Z', resolved_at: '2026-12-19T10:00:00Z' }] }),
  system_alert_seen: (b) => { const a = alertRows.find((x) => x.key === b.p_key); if (!a || a.seen_at) return false; a.seen_at = new Date().toISOString(); a.seen_name = 'Admin User'; return true; },
  retention_overview: () => ({ rules: ruleRows, photos_waiting: 0 }),
  retention_count: (b) => (b.p_months >= 24 ? 0 : (ruleRows.find((x) => x.key === b.p_key) || {}).would_remove || 0),
  retention_save: (b) => { Object.assign(ruleRows.find((x) => x.key === b.p_key), { months: b.p_months, enabled: b.p_enabled, updated_by_name: 'Admin User' }); return null; }
});
export const myData = { made_at: '2026-12-23T10:00:00Z', profile: { full_name: 'Ada <script>alert(1)</script>', email: 'ada@example.test' }, applications: [{ intake: 'January 2027', details: { surname: 'Okoro' }, courses: [{ course: 'Revit', fee_ngn: 1000 }] }], payments: [], results: [] };
studentRpc.my_data_export = () => myData;

// V20.9: "Register many students". Row 3 looks like someone already registered; a file called repeat.csv has the same person twice.
export const bulkImport = (b) => b.action === 'preview' ? (b.fileName === 'repeat.csv' ? { ready: false, total: 2, valid: 0, errors: [{ row: 2, name: 'Ada <b>Bello</b>', reason: 'Same person as row 4 (Ada Bello). Same name and phone number.' }, { row: 4, name: 'Ada Bello', reason: 'Same person as row 2 (Ada Bello). Same name and phone number.' }] }
  : { ready: true, batchId: 'b1', total: 2, valid: 2, errors: [], warnings: [{ row: 3, name: 'Musa Eze', reason: 'Same phone number as Ngozi Eze (AHS-2027-002).' }], preview: b.rows.map((r, i) => ({ row: b.lines[i], source: r['Source Reference'], name: r['First Name'] + ' ' + r.Surname, courses: r['Course Codes'] })) })
  : b.action === 'commit' ? (String(b.different) === '3' ? { status: 'completed', imported: 2, failed: 0, pending: 0, errors: [] } : { status: 'review', warnings: [{ row: 3, name: 'Musa Eze', reason: 'x' }] }) : { batches: [] };
