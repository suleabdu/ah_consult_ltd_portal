// Synthetic records for tests/browser/portals.browser.mjs. Every name, email and number is invented.
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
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
  hr: { id: HID, email: 'hana.hr@example.test', name: 'Hana People' },
  officer: { id: '00000000-0000-4000-8000-0000000000e0', email: 'eno.officer@example.test', name: 'Eno Officer' }
};

const application = {
  id: 'app1', student_id: 'AHS-2027-001', status: 'paid', admission_decision: 'approved', admission_note: null, admitted: true,
  intake_id: 'i1', intake_label: 'January 2027', intake_open: true, total_ngn: 165000, package_code: null, created_at: day(40),
  form_data: { surname: 'Student', firstName: 'Ada', phone: '08000000001', email: 'ada.student@example.test' },
  courses: [
    { code: 'CAD-B', name: 'AutoCAD Essentials', category: 'Beginner', fee: 75000, tutors: [{ id: 'l1', name: 'Tunde Tutor', email: 'tunde.tutor@example.test', phone: '08000000002' }], result: { attendance: 32, ca: 20, exams: 21, grading_model: 'attendance_ca_exams_40_30_30', total: 73, band: 'Distinction', published: true } },
    { code: 'REV-B', name: 'Revit Basics', category: 'Beginner', fee: 90000, tutors: [{ id: 'l1', name: 'Tunde Tutor', email: 'tunde.tutor@example.test', phone: '08000000002' }], result: { attendance: 27, ca: 20, exams: 20, grading_model: 'attendance_ca_exams_40_30_30', total: 67, band: 'Credit', published: true } }
  ]
};

// V20.14: one online and one paper exam that count towards two complete courses, and the full result made from those.
// A signature-sized picture, enough to test that it is shown.
const SIGN = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const INSTITUTION = { letterhead_name: 'AH Student Hub', organisation_name: 'AH Consult Ltd', programme_name: 'AH CAD Training Programs', registration_no: 'RC 0000000', organisation_tagline: 'A center for expert-driven solutions.', postal_address: '1 Sample Street', phone: '08000000000', email: 'office@example.test', website: 'example.test', header_alignment: 'center', stationery_style: 'ah_consult_diagonal', accent_color: 'brand_orange' };
const examResult = (score, max, extra) => ({ score, max_score: max, percent: Math.round(score / max * 100), pass_mark: max / 2, passed: score >= max / 2, slip_ref: 'EXS-2027-0001', marked_by: 'Tunde Tutor', published_at: day(1), feedback: 'Neat work. Check your line weights.', sections: [], ...extra });
const EXAM_RESULTS = { institution: INSTITUTION, sets: [{ name: 'Ada Student', candidate_ref: 'AHS-2027-001', exams: [
  { title: 'AutoCAD final', session: '2026/2027 Session', course_name: 'AutoCAD Essentials', state: 'published', submitted_at: day(6), exam_mode: 'online', result: examResult(42, 60, { sections: [{ kind: 'single', questions: 10, marks: 20, score: 16 }, { kind: 'essay', questions: 2, marks: 40, score: 26 }] }) },
  { title: 'Revit practical', course_name: 'Revit Basics', state: 'published', submitted_at: day(5), exam_mode: 'paper', result: examResult(33.5, 50) },
  { title: 'Drafting test', course_name: 'AutoCAD Essentials', state: 'being_marked', submitted_at: day(2), exam_mode: 'online' }] }] };
// V20.20: rules set by the administrator, with an older set that published results still use.
const STANDARD_RULES = { id: 1, attendance: 40, ca: 30, exams: 30, bands: [{ name: 'Distinction', min: 70, pass: true }, { name: 'Credit', min: 60, pass: true }, { name: 'Pass', min: 50, pass: true }, { name: 'Fail', min: 0, pass: false }] };
export const grading = { now: null, log: [] };
export const resetGrading = () => { grading.log.length = 0; grading.now = { ...STANDARD_RULES, older: {} }; }; resetGrading();
export const gradingRpc = { grading_rules: () => grading.now, grading_save: ({ p_rules, p_save }) => { grading.log.push(p_save); if (p_save) grading.now = { ...p_rules, id: 2, older: { 1: STANDARD_RULES } }; return { changed: true, limits_changed: true, drafts: 3, marks_converted: 2, published_kept: 5, saved: p_save, rules: grading.now }; } };
export const FULL_RESULT = { state: 'ready', session: '2026/2027 Session', total: 2, published: 2, average: 70, grade: 'Distinction', reference: 'AHR-2027-7F3A21', published_at: day(1), institution: INSTITUTION, student: { name: 'Ada <b>Student</b>', student_id: 'AHS-2027-001', intake: 'January 2027', gender: 'Female', dob: '2001-04-09' }, bands: [{ name: 'Distinction', min: 70, pass: true }, { name: 'Credit', min: 60, pass: true }, { name: 'Pass', min: 50, pass: true }, { name: 'Fail', min: 0, pass: false }], signatory: { name: 'Cole Coordinator', title: 'Academic Coordinator', image: SIGN, signed_at: day(2) }, courses: [
  { code: 'CAD-B', name: 'AutoCAD Essentials', category: 'Beginner', total: 73, grade: 'Distinction', source: 'course', attendance: 32, ca: 20, exams: 21, limits: { attendance: 40, ca: 30, exams: 30 }, ready: true },
  { code: 'REV-B', name: 'Revit Basics', category: 'Beginner', total: 67, grade: 'Credit', source: 'course', attendance: 27, ca: 20, exams: 20, limits: { attendance: 40, ca: 30, exams: 30 }, ready: true }] };
export const HELD_RESULT = { state: 'held', enrolled: true, total: 2, published: 0, courses: [{ code: 'CAD-B', name: 'AutoCAD Essentials', category: 'Beginner', when: 'now', ready: false, progress: { attendance: true, ca: true, exams: true, published: false } }, { code: 'REV-B', name: 'Revit Basics', category: 'Beginner', when: 'now', ready: false, progress: { attendance: true, ca: false, exams: true, published: false } }] };

// V20.33: a Full Package taken one level at a time. The first level is published, the second can be added, the third waits.
const PART = (c, w, waits) => ({ code: c, name: 'Revit', category: w, when: 'later', ready: false, waits_for: waits, progress: { attendance: false, ca: false, exams: false, published: false } });
export const PART_RESULT = { ...FULL_RESULT, complete: false, total: 3, published: 1, average: 73, package: 'Full Package', courses: [FULL_RESULT.courses[0]], left: [PART('RVT-I', 'Intermediate', null), PART('RVT-P', 'Professional', 'Revit (Intermediate)')] };
let plan; export const resetPackage = () => { plan = { application_id: 'app1', student_id: 'AHS-2027-001', package: 'Full Package', reference: 'PKG-7F3K-92QD', expires_at: day(-700), expired: false, months: 24, total: 3, passed: 1, steps: true, courses: [
  { code: 'RVT-B', name: 'Revit', category: 'Beginner', state: 'passed', marked: true, intake: 'January 2027' }, { code: 'RVT-I', name: 'Revit', category: 'Intermediate', state: 'ready', marked: false }, { code: 'RVT-P', name: 'Revit', category: 'Professional', state: 'locked', marked: false, waits_for: 'Revit (Intermediate)' }] }; }; resetPackage();
const planOf = (c) => plan.courses.find((x) => x.code === c), PK_INTAKES = [{ id: 'i1', label: 'January 2027', open: true }, { id: 'i2', label: 'April 2027', open: false }];
const packageRpc = { my_package: () => ({ ...plan, intakes: PK_INTAKES.slice(0, 1) }), package_plan: () => ({ ...plan, intakes: PK_INTAKES, can: { override: true, courses: plan.courses.map((c) => c.code) } }),
  package_add_course: (b) => { if (b.p_reference.replace(/[^A-Z0-9]/gi, '').toUpperCase() !== 'PKG7F3K92QD') return { __error: 'This is not your package reference. Copy it from your package card.' }; Object.assign(planOf(b.p_course), { state: 'now', intake: 'January 2027' }); return packageRpc.my_package(); },
  package_plan_set: (b) => { Object.assign(planOf(b.p_course), b.p_when === 'now' ? { state: 'now', intake: 'January 2027', waits_for: null } : { state: 'ready', intake_id: b.p_intake, intake: b.p_intake ? 'April 2027' : null }); return packageRpc.package_plan(); } };

// V20.37: a student's change of details, from asking to the decision.
const D37 = '2027-02-01T09:30:00Z', asked37 = { id: 'pc1', application_id: 'app1', kind: 'identity', status: 'pending', student_id: 'AHS-2027-001', name: 'Ada <b>Student</b>', changes: { surname: ['Studnet', 'Student <i>x</i>'], dob: ['2001-03-14', '2001-03-15'] }, reason: 'My surname was <b>misspelt</b>', proof: 'u/proof-1.pdf', photo: 'u/app1/change-1.jpg', has_photo: true, photo_now: 'u/app1/old.jpg', documents: 3, reissue: null, note: null, decided_by: null, decided_at: null, created_at: D37 };
export const details = { log: [] };
export const resetDetails = () => { details.log.length = 0; details.open = true; details.mine = []; details.items = [asked37, { ...asked37, id: 'pc2', name: 'Musa Bello', proof: null, photo: null, has_photo: false, documents: 1 },
  { ...asked37, id: 'pc3', status: 'rejected', proof: null, photo: null, photo_now: null, documents: null, note: 'The ID is not clear', decided_by: 'Registrar', decided_at: D37 }, { ...asked37, id: 'pc4', kind: 'contact', status: 'saved', changes: { phone: ['+2348030000001', '+2348030000002'], address: ['', '12 Sample Road'] }, reason: null, proof: null, photo: null, has_photo: false, documents: null }]; }; resetDetails();
export const detailsRpc = {
  my_profile_changes: () => ({ open: details.open, whatsapp: '+2348030000001', requests: details.mine }),
  student_save_contact: (b) => { details.log.push(['contact', b]); return b.p_details; },
  student_update_profile: (b) => { details.log.push(['update', b]); const names = ['firstName', 'otherNames', 'surname'], d = b.p_details || {}, wait = Object.keys(d).filter((k) => names.includes(k)); if (wait.length || b.p_photo) details.mine = [{ id: 'mine1', status: 'pending', changes: Object.fromEntries(wait.map((k) => [k, ['Before', d[k]]])), photo: !!b.p_photo, note: null, created_at: D37 }]; return { saved: Object.keys(d).filter((k) => !names.includes(k)), waiting: wait, photo: b.p_photo ? 'waiting' : null }; },
  student_ask_profile_change: (b) => { details.log.push(['ask', b]); details.mine = [{ id: 'mine1', status: 'pending', changes: Object.fromEntries(Object.entries(b.p_changes).map(([k, v]) => [k, ['Before', v]])), photo: !!b.p_photo, reason: b.p_reason, note: null, created_at: D37 }]; return 'mine1'; },
  student_withdraw_profile_change: () => { details.mine = [{ id: 'mine0', status: 'rejected', changes: { surname: ['Studnet', 'Student'] }, photo: false, reason: 'x', note: 'Send a <b>clearer</b> ID', created_at: D37, decided_at: D37 }]; return 'u/proof-1.pdf'; },
  profile_changes_waiting: () => details.items.filter((x) => x.status === 'pending').length,
  admin_profile_changes: () => ({ open: details.open, items: details.items }),
  admin_profile_changes_switch: (b) => { details.open = b.p_open; return b.p_open; },
  admin_decide_profile_change: (b) => { details.log.push(['decide', b]); details.items = details.items.map((x) => (x.id === b.p_id ? { ...x, status: b.p_approve ? 'approved' : 'rejected', note: b.p_note, reissue: b.p_reissue, proof: null, decided_by: 'Admin', decided_at: D37 } : x)); return { proof: 'u/proof-1.pdf', documents: 0 }; }
};
export const studentRpc = {
  ...detailsRpc,
  my_package: packageRpc.my_package, package_add_course: packageRpc.package_add_course,
  ...gradingRpc,
  student_portal_enter: true, student_password_is_id: true, my_full_result: FULL_RESULT,
  student_portal_access: true,
  portal_data: {
    profile: { full_name: 'Ada Student', phone: '08000000001', email: 'ada.student@example.test' },
    applications: [application], current_application: { id: 'app1' },
    performance: { application_id: 'app1', average: 70, rank: 2, graded: 2, class_size: 18 },
    assignments: [{ id: 'as1', title: 'Floor plan exercise', course_code: 'CAD-B', course_name: 'AutoCAD Essentials', description: 'Draw a two-bedroom plan.', due_at: day(-5), max_score: 20, closed: false, submission_mode: 'Online', question_set: [], submission: null },
      { id: 'as2', title: 'Site survey', course_code: 'CAD-B', course_name: 'AutoCAD Essentials', course_category: 'Beginner', due_at: day(2), closed: false, allow_late: false, question_set: [], submission: null },
      { id: 'as3', title: 'Roof detail', course_code: 'CAD-B', course_name: 'AutoCAD Essentials', course_category: 'Beginner', due_at: day(2), closed: false, allow_late: true, question_set: [], submission: { body: 'Attached', is_late: true, marks: null } }],
    lectures: [{ id: 'le1', title: 'Layers and blocks', description: 'Organising drawings.', held_at: day(2), course_code: 'CAD-B', course_name: 'AutoCAD Essentials', course_category: 'Beginner', material_path: null, tutor: 'Tunde Tutor' }],
    exams: [], catalog: COURSES, additions: [{ id: 'ad1', application_id: 'app1', course_code: 'SKT-B', course_name: 'SketchUp Basics', course_category: 'Beginner', fee_ngn: 55000, status: 'pending_payment', note: null, created_at: day(1) }], deferments: [], open_intakes: [{ id: 'i1', label: 'January 2027', closes_at: day(-30) }, { id: 'i2', label: 'April 2027', closes_at: day(-90) }]
  },
  student_academic_record: { student: { student_id: 'AHS-2027-001', intake: 'January 2027' }, summary: { courses: 2, published: 3, graded: 2, average: 70 }, courses: [...FULL_RESULT.courses, { code: 'LUM-B', name: 'Lumion Animation', category: 'Beginner', total: 20, grade: 'Fail', attendance: 10, ca: 5, exams: 5, deferred: true }].map((c) => ({ code: c.code, name: c.name, category: c.category, deferred: !!c.deferred, result: { published: true, grading_model: 'attendance_ca_exams_40_30_30', scheme_id: 1, attendance: c.attendance, ca: c.ca, exams: c.exams, total: c.total, band: c.grade } })) },
  portal_phase5_data: { documents: [
    { id: '00000000-0000-4000-8000-00000000d0c1', application_id: 'app1', title: 'Admission Letter', document_type: 'admission_letter', document_key: 'admission_letter', status: 'available', issued_at: day(30), metadata: {} },
    { id: '00000000-0000-4000-8000-00000000d0c3', application_id: 'app1', title: 'Updated Admission Letter', document_type: 'admission_letter', document_key: 'admission_update:ad0', status: 'available', issued_at: day(12), metadata: {} },
    { id: '00000000-0000-4000-8000-00000000d0c2', application_id: 'app1', title: 'Payment Receipt', document_type: 'payment_receipt', document_key: 'payment_receipt:p1', status: 'available', issued_at: day(31), metadata: { pdf_path: 'x/y.pdf', sha256: 'ab', payment_reference: 'AHC-1' } }], timeline: [{ at: day(40), title: 'Application submitted' }, { at: day(30), title: 'Admitted' }], notifications: [{ id: 'n1', title: 'Welcome to the Student Portal', body: 'Your courses are ready.', created_at: day(29), read_at: null }] },
  student_next_intake_eligibility: { eligible: false, reason: 'You are enrolled for the current intake.' },
  // An exam still being marked shows no score.
  student_portal_exams: [
    { exam_id: 'x1', title: 'Revit practical', course_code: 'REV-B', course_name: 'Revit Basics', status: 'closed', attempt_status: 'graded', results_published: true, score: 33.5, max_score: 50, passed: true, exam_mode: 'paper', candidate_ref: 'AHS-2027-001', attempts_used: 1, attempts_allowed: 1 },
    { exam_id: 'x2', title: 'AutoCAD final', course_code: 'CAD-B', course_name: 'AutoCAD Essentials', status: 'closed', attempt_status: 'graded', results_published: true, score: 42, max_score: 60, passed: true, exam_mode: 'online', candidate_ref: 'AHS-2027-001', attempts_used: 1, attempts_allowed: 1 },
    { exam_id: 'x3', title: 'Drafting test', course_code: 'CAD-B', course_name: 'AutoCAD Essentials', status: 'closed', attempt_status: 'submitted', results_published: false, score: null, max_score: null, passed: null, exam_mode: 'online', candidate_ref: 'AHS-2027-001', attempts_used: 1, attempts_allowed: 1 }],
  student_course_addition_options: [{ code: 'LUM-B', name: 'Lumion Animation', category: 'Beginner', fee: 60000 }], student_course_addition_eligibility: { eligible: true, reason: 'You can add another course to this programme.' },
  student_payment_account: { bank: 'Test Bank', account_name: 'AH Test Ltd', account_number: '0123456789' },
  published_student_results: [], my_exam_results: EXAM_RESULTS,
  academic_calendar_published: { required: true, calendar: { title: '2027 session', session_label: '2027', starts_on: day(30).slice(0, 10), ends_on: day(-120).slice(0, 10) }, periods: [{ id: 'p1', kind: 'teaching', title: 'Teaching', starts_at: day(30), ends_at: day(-60), is_public: true }, { id: 'p2', kind: 'exams', title: 'Final exams', starts_at: day(-61), ends_at: day(-75), is_public: true }, { id: 'p3', kind: 'results', title: 'Results', starts_at: day(-76), ends_at: day(-90), is_public: true }, { id: 'p4', kind: 'admissions', title: 'Admissions', starts_at: day(2), ends_at: day(-20), is_public: true }, { id: 'p5', kind: 'holiday', title: 'Public holiday', starts_at: day(-33), ends_at: day(-34), is_public: true }] },
  my_learning: {
    attendance: [{ course_code: 'CAD-B', course_name: 'AutoCAD Essentials', course_category: 'Beginner', lectures_held: 6, present: 4, late: 1, absent: 1, excused: 0, percent: 83, recent: [{ title: 'Layers and blocks', held_at: day(2), status: 'present' }, { title: 'Dimensions', held_at: day(6), status: 'absent' }] }],
    materials: [{ id: 'm1', course_code: 'CAD-B', course_name: 'AutoCAD Essentials', title: 'Week 1 slides', description: 'Interface and drawing tools', file_path: 'x/a.pdf', file_name: 'week1.pdf', file_size: 2400000, created_at: day(3), uploaded_by_name: 'Tunde Tutor' }]
  }
};

// V20.12: a paper exam with three candidates, one of them already marked.
const PAPER = { id: '00000000-0000-4000-8000-0000000000e1', title: 'AutoCAD paper exam', status: 'published', course_code: 'CAD-B', intake_id: 'i1', created_by: TID, created_by_name: 'Tunde Tutor', duration_minutes: 90, exam_mode: 'paper', paper_total: 60, pass_mark: 30, retakes_allowed: 0, retake_policy: 'highest', max_file_mb: 10, allowed_file_types: ['pdf'], opens_at: day(3), closes_at: null, results_published_at: null, created_at: day(9) };
const NEW_EXAM = { ...PAPER, id: '00000000-0000-4000-8000-0000000000e2', title: 'New practical exam', status: 'draft', exam_mode: 'online', paper_total: null, opens_at: null };
const cand = (n, name) => ({ id: '00000000-0000-4000-8000-0000000000f' + n, exam_id: PAPER.id, full_name: name, email: `c${n}@example.test`, candidate_ref: 'AHS-2027-00' + n, enrolment: 'enrolled', extra_attempts: 0 });
const BANK_EXAM = { ...NEW_EXAM, id: '00000000-0000-4000-8000-0000000000e4', title: 'Random set exam', draw: [{ topic: 'Walls', difficulty: null, count: 2 }] };
const question = (n, o) => ({ id: 'q' + n, kind: 'single', prompt: 'Question number ' + n + ' about a drawing', options: ['Plan', 'Section'], correct: [0], marks: 2, position: n, topic: null, difficulty: null, keep_order: false, image_path: null, ...o });
const EXAM_QUESTIONS = [1, 2, 3].map((n) => question(n, { exam_id: BANK_EXAM.id, topic: 'Walls', difficulty: 'easy' })).concat(question(4, { exam_id: BANK_EXAM.id, prompt: 'Everyone <b>answers</b> this' }), question(5, { exam_id: BANK_EXAM.id, topic: 'Doors and windows', difficulty: 'hard', marks: 5 }));
const BANK = [question(1, { id: 'b1', topic: 'Walls', difficulty: 'easy' }), question(7, { id: 'b7', topic: 'Walls', difficulty: 'hard', prompt: 'Which wall carries the load of the floor above it, when the drawing shows both walls with the same thickness and hatch?' }), question(8, { id: 'b8', kind: 'essay', options: [], correct: null, prompt: 'Explain <i>scale</i>', marks: 10 })];
const HALL_EXAM = { ...NEW_EXAM, id: '00000000-0000-4000-8000-0000000000e3', title: 'Hall exam', status: 'published', opens_at: null, closes_at: null };
let hallState; export const resetHall = () => { hallState = { code_required: false, code: null, checkin_required: false, att: {}, device: true }; }; resetHall();
const hall = () => { const at = (m) => new Date(Date.now() + m * 6e4).toISOString(), row = (n, name, o) => ({ id: 'h' + n, name, ref: 'AHS-2027-00' + n, email: 'c@example.test', attendance: hallState.att['h' + n]?.status || null, seat: hallState.att['h' + n]?.seat || null, attempt: null, state: hallState.att['h' + n]?.status === 'absent' ? 'absent' : 'waiting', warnings: null, ...o });
  const on = { attempt: 'x1', state: 'writing', started_at: at(-20), deadline_at: at(40), last_seen_at: at(0), answered: 12, questions: 30, warnings: 0 };
  return { server_now: at(0), status: 'published', opens_at: null, closes_at: null, ...hallState, rows: [row(1, 'Ada Student', on), row(2, 'Eze <b>Ngozi</b>', { ...on, attempt: 'x2', state: 'offline', last_seen_at: at(-6), warnings: 2, device_alert: hallState.device, device_changed_at: at(-8) }), row(3, 'Musa Ali'), row(4, 'Zainab Abubakar-Oluwaseun', { ...on, attempt: 'x4', state: 'finished', submitted_at: at(-2), answered: 30 })] }; };
const hallRpc = { portal_exam_hall: hall, portal_exam_hall_set: (b) => { hallState.code_required = b.p_code_required; hallState.checkin_required = b.p_checkin_required; if (b.p_new_code) hallState.code = '204518'; else if (b.p_code_required) hallState.code = hallState.code || '731046'; return {}; },
  portal_exam_attend: (b) => { for (const c of b.p_candidates) hallState.att[c] = b.p_status ? { status: b.p_status, seat: b.p_seat ?? hallState.att[c]?.seat } : undefined; return b.p_candidates.length; }, portal_exam_device_ok: () => { hallState.device = false; return null; } };
const CANDS = [cand(1, 'Ada Student'), cand(2, 'Eze <b>Ngozi</b>'), cand(3, 'Musa Ali')];
const attempt = (c, mark, absent) => ({ id: 'at' + c.candidate_ref, exam_id: PAPER.id, candidate_id: c.id, attempt_no: 1, status: 'graded', needs_marking: false, mode: 'paper', absent: !!absent, manual_total: absent ? null : mark, final_score: absent ? 0 : mark, max_score: 60, started_at: day(3), submitted_at: day(3), proctor_warnings: 0, proctor_events: [], manual_scores: {}, answers: {} });
const MARKS = [];
export const resetMarks = () => { MARKS.splice(0, MARKS.length, attempt(CANDS[0], 41)); }; resetMarks();
const offlineMarks = (b) => {
  const counts = { new: 0, change: 0, same: 0, error: 0 };
  const rows = b.p_rows.map((r) => {
    const c = CANDS.find((x) => x.id === r.candidate_id || x.candidate_ref === r.student_id), abs = r.absent === true || /^abs/i.test(r.mark || ''), mark = abs ? 0 : Number(r.mark), old = c && MARKS.find((x) => x.candidate_id === c.id), o = { row: r.row, student_id: r.student_id || c?.candidate_ref, name: c?.full_name };
    if (!c) { counts.error++; return { ...o, state: 'error', message: 'This student is not a candidate for this exam.' }; }
    if (!(mark >= 0 && mark <= 60)) { counts.error++; return { ...o, state: 'error', message: 'The mark must be a number from 0 to 60.' }; }
    const state = !old ? 'new' : old.final_score === mark && old.absent === abs ? 'same' : 'change', warning = r.name && !c.full_name.includes(r.name.split(' ')[0]) ? `The file says ${r.name}.` : undefined; counts[state]++;
    if (b.p_save && (!warning || r.confirmed)) { if (old) MARKS.splice(MARKS.indexOf(old), 1); MARKS.push(attempt(c, mark, abs)); }
    return { ...o, state, warning, mark, absent: abs, before: old && { mark: old.final_score, absent: old.absent } };
  });
  return { saved: !!b.p_save, total: 60, counts, rows };
};

// Exam figures for the Home cards, made from the two exams above: one drafted, one closed with work still to mark.
const examFigures = () => ({ exams: [PAPER, NEW_EXAM].map((e, i) => ({ ...e, course_name: 'AutoCAD Essentials', category: 'Beginner', mine: true, results_published: !!e.results_published_at,
  phase: e.status !== 'published' ? e.status : e.closes_at && Date.parse(e.closes_at) <= Date.now() ? 'closed' : e.opens_at && Date.parse(e.opens_at) > Date.now() ? 'scheduled' : 'active',
  candidates: i ? 0 : 3, enrolled_candidates: i ? 0 : 3, submitted: i ? 0 : 2, to_mark: i ? 0 : 1, marked: i ? 0 : 1, avg_pct: i ? null : 68, pass_den: i ? 0 : 1, passed: i ? 0 : 1, flagged: i ? 0 : 1, auto_submitted: 0 })) });
export const tutorTables = {
  portal_exams: [PAPER, NEW_EXAM, HALL_EXAM, BANK_EXAM], portal_exam_questions: EXAM_QUESTIONS, portal_question_bank: BANK, portal_exam_candidates: CANDS, portal_exam_attempts: MARKS,
  staff: [{ id: TID, full_name: 'Tunde Tutor', email: 'tunde.tutor@example.test', phone: '08000000002', role: 'tutor', status: 'approved' }],
  staff_roles: [{ code: 'tutor', duties: ['Teach your courses', 'Take attendance', 'Mark assessments'], dashboard_highlight: 'Your teaching this week' }],
  lecturers: [{ id: 'l1', full_name: 'Tunde Tutor', email: 'tunde.tutor@example.test', user_id: TID, is_active: true }],
  lecturer_courses: [{ lecturer_id: 'l1', course_code: 'CAD-B' }, { lecturer_id: 'l1', course_code: 'REV-B' }],
  courses: COURSES, intakes: INTAKES,
  lectures: [{ id: 'le1', lecturer_id: 'l1', course_code: 'CAD-B', intake_id: 'i1', title: 'Layers and blocks', description: 'Organising drawings.', held_at: day(2) }, { id: 'le2', lecturer_id: 'l1', course_code: 'CAD-B', intake_id: 'i1', title: 'Plotting', held_at: day(-5) }],
  assignments: [{ id: 'as1', lecturer_id: 'l1', course_code: 'REV-B', intake_id: 'i1', title: 'Wall schedule', submission_type: 'Online', due_at: day(-5), closed: false, questions: [] }], exams: [], course_materials: []
};

export const tutorRpc = {
  ...gradingRpc,
  portal_current_intake: 'i1', ...hallRpc, portal_exam_course_roster: [], portal_exam_offline_marks: offlineMarks,
  portal_exam_publish_results: (b) => { PAPER.results_published_at = b.p_publish ? new Date().toISOString() : null; return null; },
  tutor_roster: [{ application_id: 'app1', student_id: 'AHS-2027-001', name: 'Ada Student', email: 'ada.student@example.test', phone: '08000000001', intake_id: 'i1', intake_label: 'January 2027', course_code: 'CAD-B', course_name: 'AutoCAD Essentials', course_category: 'Beginner', package: true, result: { attendance: null, ca: null, exams: 24, exams_source: 'exam_portal', total: null, band: null, grading_model: 'attendance_ca_exams_40_30_30', published_at: null } }],
  tutor_feedback: [], portal_exam_analytics: examFigures, package_plan: packageRpc.package_plan, package_plan_set: packageRpc.package_plan_set,
  academic_calendar_published: studentRpc.academic_calendar_published,
  lecture_register: { lecture: { id: 'le1', title: 'Layers and blocks', held_at: day(2), course_name: 'AutoCAD Essentials', intake_label: 'January 2027', can_mark: true }, students: [{ application_id: 'app1', student_id: 'AHS-2027-001', name: 'Ada Student', status: 'present', note: null }] },
  attendance_report: { lectures: 6, students: [{ application_id: 'app1', student_id: 'AHS-2027-001', name: 'Ada Student', intake_label: 'January 2027', present: 4, late: 1, absent: 1, excused: 0, percent: 83 }] }
};

export const adminTables = {
  portal_exams: [PAPER, NEW_EXAM, HALL_EXAM, BANK_EXAM], portal_exam_questions: EXAM_QUESTIONS, portal_question_bank: BANK, portal_exam_candidates: CANDS, portal_exam_attempts: MARKS,
  staff: [{ id: AID, full_name: 'Grace Admin', email: 'grace.admin@example.test', role: 'administrator', status: 'approved', created_at: day(400) },
    { id: TID, full_name: 'Tunde Tutor', email: 'tunde.tutor@example.test', role: 'tutor', status: 'approved', created_at: day(200) },
    { id: FID, full_name: 'Femi Finance', email: 'femi.finance@example.test', role: 'finance', status: 'approved', created_at: day(100) }],
  packages: [{ code: 'FULL', name: 'Full Package', fee_ngn: 100000, max_courses: null, is_active: true }],
  courses: [...COURSES.map((c) => ({ ...c, workflow_status: 'published', in_full_package: true })),
    { code: 'RVT-P', name: 'Revit for BIM', category: 'Professional', fee_ngn: 60000, in_full_package: true, is_active: true, workflow_status: 'published' },
    { code: 'ARCD1', name: 'Architectural Design', category: 'Beginner', fee_ngn: 50000, workflow_status: 'draft', created_by: TID, package_requested: true },
    { code: 'BIM2', name: 'BIM Coordination', category: 'Intermediate', fee_ngn: 120000, workflow_status: 'approved', created_by: TID }],
  intakes: [...INTAKES,
    { id: 'i2', label: 'May 2027', year: 2027, month: 5, is_active: true, opens_at: day(-60), closes_at: day(-120) },
    { id: 'i0', label: 'September 2026', year: 2026, month: 9, is_active: false, opens_at: day(150), closes_at: day(90) },
    { id: 'iA', label: 'January 2026 weekend and evening classes', year: 2026, month: 1, is_active: false, archived_at: day(20), opens_at: day(400), closes_at: day(360) }],
  applications: [{ id: 'app1', user_id: '00000000-0000-4000-8000-0000000000a1', student_id: 'AHS-2027-001', status: 'paid', admission_decision: 'approved', intake_id: 'i1', total_ngn: 165000, created_at: day(40),
    form_data: { surname: 'Student', firstName: 'Ada', phone: '08000000001', email: 'ada.student@example.test' }, application_courses: [{ course_code: 'CAD-B', fee_ngn: 75000 }], extra_answers: [] },
    { id: 'app2', user_id: '00000000-0000-4000-8000-0000000000a2', student_id: null, status: 'submitted', admission_decision: 'pending', intake_id: 'i1', total_ngn: 75000, created_at: day(3), pay_reference: 'AHC-27-4190',
      form_data: { surname: 'Applicant', firstName: 'Musa', phone: '08000000002', email: 'musa.applicant@example.test' }, application_courses: [{ course_code: 'CAD-B', fee_ngn: 75000 }], extra_answers: [{ id: 'q_source', label: 'How did you hear about us?', type: 'one', value: 'Facebook' }] },
    { id: 'app3', user_id: '00000000-0000-4000-8000-0000000000a3', student_id: null, status: 'pending_payment', admission_decision: 'pending', admin_archived_at: day(4), intake_id: 'i1', total_ngn: 75000, created_at: day(30), pay_reference: 'AHC-27-4100', form_data: { surname: 'Archived', firstName: 'Zara', email: 'zara@example.test' }, application_courses: [{ course_code: 'CAD-B', fee_ngn: 75000 }], extra_answers: [] }],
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
// Recorded payments (V20.26): real money, a test payment, and an old one that was never confirmed.
const moneyRows = () => [
  { id: 'pm1', reference: 'MANUAL-AHC-27-4107', paid_ngn: 165000, paid_at: day(12), kind: 'real', source: 'admin_manual', test_note: null, application_id: 'app1', student_id: 'AHS-2027-001', course: '', payer: 'Ada Student' },
  { id: 'pm2', reference: 'GW-AHC-27-4135-UL-88120045517', paid_ngn: 75000, paid_at: day(15), kind: 'test', source: 'provider', test_note: 'Paid through a method in test mode', application_id: 'app1', student_id: 'AHS-2027-005', course: '', payer: 'Ngozi Eze' },
  { id: 'pm3', reference: 'ADD-0001', paid_ngn: 55000, paid_at: day(9), kind: 'real', source: 'admin_manual', test_note: null, application_id: 'app1', student_id: 'AHS-2027-001', course: 'SKT-B', payer: 'Ada Student' },
  { id: 'pm4', reference: 'MANUAL-AHC-26-1001', paid_ngn: 120000, paid_at: day(70), kind: 'unconfirmed', source: 'provider', test_note: null, application_id: null, student_id: null, course: '', payer: null }];
let MONEY = moneyRows();
export const resetMoney = () => { MONEY = moneyRows(); };
const kindSum = (k) => ({ count: MONEY.filter((p) => p.kind === k).length, ngn: MONEY.filter((p) => p.kind === k).reduce((s, p) => s + p.paid_ngn, 0) });
// V20.31: signatures, the two rules, the certificate, and putting wrong marks right.
export const v31 = { log: [], signed: true, rules: { signatures_required: true, calendar_required: true } };
export const resetV31 = () => { v31.log.length = 0; v31.calendar = null; v31.signed = true; v31.rules = { signatures_required: true, calendar_required: true }; };
const mySign = () => ({ required: v31.rules.signatures_required, name: 'Grace <b>Admin</b>', title: 'Administrator', signature: v31.signed ? { image: SIGN, method: 'drawn', created_at: day(3) } : null });
export const v31Rpc = {
  my_signature: mySign, my_signature_save: (b) => { v31.log.push(['save', b.p_method, /^data:image\/png;base64,/.test(b.p_image) && b.p_image.length > 200]); v31.signed = true; return mySign(); }, my_signature_remove: () => { v31.signed = false; return mySign(); },
  portal_rules_get: () => v31.rules, portal_rule_save: (b) => { v31.log.push(['rule', b.p_rule, b.p_on, b.p_reason]); v31.rules = { ...v31.rules, [b.p_rule]: b.p_on }; return v31.rules; },
  signature_register: [{ name: 'Cole <i>Coordinator</i>', role: 'Academic Coordinator', code: 'academic', signed: day(4) }, { name: 'Fola Finance', role: 'Finance Officer', code: 'finance', signed: null }],
  certificate_settings_get: { display_name: "AH Student's Hub.", heading: 'Certificate of Completion', intro: 'this is to certify that', body_text: '{{student_id}} has successfully completed the {{courses}} {{course_word}}.', signatory_title: 'Academy Coordinator', show_seal: true, show_partner: false, seal_image: SIGN, partner_image: null },
  certificate_settings_save: (b) => { v31.log.push(['certificate', b.p.heading, b.p.show_seal]); return b.p; },
  results_move_targets: [{ code: 'REV-B', name: 'Revit Basics', level: 'Beginner' }], results_clear: (b) => { v31.log.push(['clear', b.p_course, b.p_reason]); return true; }, results_move: (b) => { v31.log.push(['move', b.p_from, b.p_to, b.p_reason]); return true; },
  academic_calendar_conflicts: [{ kind: 'Exam', title: 'Final <b>paper</b>', course: 'CAD-B', at: day(-90), until: day(-91), intake: 'i1', kinds: ['exams', 'ca'] }],
  academic_calendar_extend: (b) => { v31.log.push(['extend', b.p_kinds.join(), b.p_intake]); return { title: 'Examinations', starts_at: day(-80), ends_at: day(-92) }; }, academic_calendar_override: (b) => { v31.log.push(['outside', b.p_reason, b.p_minutes]); return { until: day(-1) }; },
  academic_calendar_save: (b) => { v31.log.push(['calendar', b.p_id, b.p_data.move, b.p_data.intake_id]); return { id: b.p_id, outside: 1 }; }
};
Object.assign(tutorRpc, { results_move_targets: v31Rpc.results_move_targets, results_clear: v31Rpc.results_clear, results_move: v31Rpc.results_move });
// V20.40: a member of staff changes their own details.
const mineNow = { full_name: 'Grace <b>Admin</b>', email: 'admin@example.test', phone: '+2348031234567', whatsapp: null, address: null, role: 'Administrator', signed: true };
export const staffDetailsRpc = { my_staff_details: () => mineNow, my_staff_details_save: (b) => ({ ...mineNow, ...b.p_details }) };
// V20.48: the design of every email. The preview is drawn by the real server code.
const mailText = await import('data:text/javascript;base64,' + Buffer.from(transformSync(readFileSync(new URL('../../supabase/functions/_shared/mail-text.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'esm' }).code).toString('base64'));
const DESIGN = { style: 'plain', align: 'left', color: '#945f08', show_logo: true, logo_path: null, name: 'AH Student Hub', tagline: '', greeting: 'Hello {name},', closing: '', note: '', show: ['address', 'phone', 'email', 'website'] }, CONTACT = { address: '1 Sample Street, Bauchi', phone: '+234 800 000 0000', email: 'office@example.test', website: '' };
const mailDesign = { now: DESIGN, before: null }, designReply = () => ({ design: mailDesign.now, contact: CONTACT, undo: !!mailDesign.before, default: DESIGN, sender: true, me: 'admin@example.test' });
export const resetMailDesign = () => { mailDesign.now = DESIGN; mailDesign.before = null; };
export const emailDesign = (b) => { if (b.action === 'email_test') return { ok: true, tested_to: b.to }; const look = mailText.readLook('https://mock.example.test', { design: b.design, contact: CONTACT }); if (look.logo) look.logo = '/assets/brand/ah-logo.png'; const m = mailText.sampleLetter(b.sample, look, 'Amina'); return { subject: m.subject, html: m.html }; };
// V20.36: the email sender. Saving goes through the admin-settings function (emailSave).
const mail = { sender: null, waiting: 28 };
export const emailSave = (b) => { mail.sender = { provider: b.provider, platform: b.platform, port: b.port, host: b.host, username: b.username, from_email: b.from_email, from_name: b.from_name, secret_hint: '••••op', active: !!mail.sender?.active, tested_at: day(0), tested_to: 'admin@example.test', last_error: null }; return { ok: true, tested_to: 'admin@example.test' }; };
// V20.47: WhatsApp, through the admin-communications function.
const wa = { provider: { configured: false, enabled: false }, campaigns: [] };
const waPerson = (id, label, ok, kind = 'student') => ({ id, kind, label, reference: kind === 'staff' ? 'Staff' : 'AHS-2027-00' + id, whatsapp_available: ok, phone_hint: ok ? '+2348••••567' : 'Unavailable' });
export const whatsapp = (b) => {
  if (b.action === 'start_again') { wa.provider = { configured: false, enabled: false }; wa.campaigns = []; return; }
  if (b.action === 'save_provider') wa.provider = { configured: true, enabled: true, phone_number_id: b.phone_number_id, business_account_id: b.business_account_id, number_label: 'AH <b>Consult</b>, +234 803 000 0000', chatbot_enabled: b.chatbot_enabled, chatbot_handoff_text: b.chatbot_handoff_text, secret_hints: { access_token: '••••1234', app_secret: '••••1234', verify_token: '••••1234' } };
  if (b.action === 'stop_provider') wa.provider.enabled = false;
  if (b.action === 'send_test') return { ok: true, to: '+2348••••567' };
  if (b.action === 'templates') return { templates: [{ name: 'class_reminder', language: 'en', text: 'Hello {{1}}, your class starts on {{2}}.\nAH <b>Consult</b>', vars: ['1', '2'], named: false, ok: true, why: '' }, { name: 'new_offer', language: 'en_US', text: 'Offer', vars: [], ok: false, why: 'Meta has not approved it yet' }] };
  if (b.action === 'queue_campaign') { wa.campaigns.unshift({ id: 'c1', subject: b.subject, template_name: b.template_name, template_language: b.template_language, status: 'queued', recipient_count: b.targets.length, counts: { queued: b.targets.length }, created_at: day(0) }); return { queued: b.targets.length }; }
  return { provider: wa.provider, recipients: { students: [waPerson(1, 'Ada <b>Student</b>', true), waPerson(2, 'Musa Ibrahim', true), waPerson(3, 'Not Agreed', false)], staff: [waPerson(4, 'Grace Admin', true, 'staff')] }, handoffs: [{ id: 'h1', name: 'Ada <b>Student</b>', phone_hint: '+2348••••567', last_message: 'Can I <i>pay</i> in parts?', last_inbound_at: day(0), handoff_requested_at: day(0) }, { id: 'h2', name: 'WhatsApp contact', phone_hint: '+2348••••111', last_message: 'Hello', last_inbound_at: day(3), handoff_requested_at: day(3) }],
    campaigns: [...wa.campaigns, { id: 'c0', subject: 'January <b>welcome</b>', template_name: 'welcome', template_language: 'en', status: 'completed', recipient_count: 5, counts: { delivered: 2, read: 2, failed: 1 }, problem: 'Meta could not charge for the message. Add a payment method to the WhatsApp account in Meta.', created_at: day(2) }] };
};
export const adminRpc = {
  ...detailsRpc,
  email_design_get: () => designReply(),
  email_design_save: (b) => { mailDesign.before = mailDesign.now; mailDesign.now = b.p_design; return designReply(); },
  email_design_undo: () => { [mailDesign.now, mailDesign.before] = [mailDesign.before, mailDesign.now]; return designReply(); },
  email_sender_get: () => ({ sender: mail.sender, allowed: true, waiting: mail.waiting, last_sent: null }),
  email_sender_start: () => { const n = mail.waiting; mail.waiting = 0; mail.sender.active = true; return n; },
  email_sender_stop: (b) => { if (b.p_forget) { mail.sender = null; mail.waiting = 28; } else mail.sender.active = false; return null; },
  ...v31Rpc,
  fees_owed: [{ application_id: 'app1', student_id: 'AHS-2027-001', name: 'Ada <b>Student</b>', email: 'ada.student@example.test', intake: 'January 2027', courses: 'AutoCAD Essentials', due: 165000, paid: 65000, waived: 0, owed: 100000, has_test: true }],
  backup_schedule_get: { enabled: true, emails: ['admin@example.test', 'a.very.long.address.for.the.office@academy-example.test'], weekday: 1, due: true, sender_works: false, not_admins: ['a.very.long.address.for.the.office@academy-example.test'], last: { made_at: day(9), by: 'Grace Admin', files: 21, bytes: 28e6 } }, backup_schedule_set: { enabled: true, emails: ['admin@example.test'], weekday: 1, due: false, sender_works: true, not_admins: [], last: null },
  admin_student_360_detail: { application: { id: 'app1', name: 'Ada <b>Student</b>', student_id: 'AHS-2027-001', admission_decision: 'approved', status: 'submitted', intake: 'January 2027' }, courses: [], results: [], timeline: [],
    documents: [{ id: '00000000-0000-4000-8000-00000000d0c1', title: 'Admission <b>letter</b>', document_type: 'admission_letter', document_key: 'admission_letter', status: 'available', issued_at: day(5) }, { id: '00000000-0000-4000-8000-00000000d0c2', title: 'Payment receipt', document_type: 'payment_receipt', document_key: 'payment_receipt:00000000-0000-4000-8000-00000000d0c3', status: 'available', issued_at: day(4) }] },
  communication_waiting: { total: 3, held: 3, groups: [{ subject: 'Payment <b>verified</b>', held: true, n: 2, oldest: day(60), newest: day(50) }, { subject: 'Additional-course payment confirmed and activated', held: true, n: 1, oldest: day(20), newest: day(20) }] }, communication_decide_held: 3,
  student_list_downloads: [{ id: 41, actor_name: 'Grace <b>Danladi</b>', target: '1 registered student', note: 'Role: Registrar · Start date: January 2027 · Course: all · Email and phone: left out · Reason: Attendance sheet', created_at: day(-1) }],
  admin_student_list: (b) => ({ record: 42, at: day(0), by: 'Admin', reason: b.p_reason, intake: 'All', course: 'All', rows: [{ id: 'app1', student_id: 'AHS-2027-001', name: '=HYPERLINK("http://x")', gender: 'Female', intake: 'January 2027', courses: 'AutoCAD Essentials', started: day(-9), decided: day(-5), status: 'submitted', decision: 'approved', fee: 165000, owed: 100000, ...(b.p_contacts ? { email: 'ada@example.test', phone: '08030000000' } : {}) }] }),
  admin_add_course: (b) => (b.p_save ? { ok: true } : { fee: 55000, covered: false }), admin_settle_fee: null, admin_allow_photo: () => day(-14),
  admin_mark_payments_test: (b) => { MONEY.filter((p) => b.p_ids.includes(p.id)).forEach((p) => { p.kind = b.p_test ? 'test' : 'real'; p.test_note = b.p_test ? b.p_reason : null; }); return b.p_ids.length; },
  admin_clear_test_payments: (b) => { MONEY = MONEY.filter((p) => !b.p_ids.includes(p.id)); return b.p_ids.length; },
  admin_update_intake: (b) => ({ id: b.p_id }), admin_archive_intake: (b) => ({ id: b.p_id }), admin_delete_intake: () => null,
  payment_register: () => MONEY, payment_totals: () => ({ real: kindSum('real'), test: kindSum('test'), unconfirmed: kindSum('unconfirmed') }),
  admin_intake_use: () => [{ id: 'i1', used: { applications: 1, lectures: 3 } }, { id: 'i2', used: {} }, { id: 'i0', used: { applications: 4 } }, { id: 'iA', used: { applications: 9 } }],
  ...gradingRpc,
  ...appForm,
  portal_exam_analytics: examFigures, admin_action_center: { applications_review: 0, payments_review: 0, deferments_review: 1, students: 1 },
  attendance_report: tutorRpc.attendance_report,
  academic_calendar_published: () => v31.calendar || studentRpc.academic_calendar_published,
  staff_two_factor_status: [{ staff_id: AID, full_name: 'Grace Admin', email: 'grace.admin@example.test', role: 'administrator', has_authenticator: true, authenticator_added: day(10) }]
};

// V20.8: course results behave like the database (099), with fewer rules.
let courseMarks;
export const resetResults = () => { courseMarks = [['AHS-2027-001', 'Student Ada', 'CAD-B', null], ['AHS-2027-002', 'Eze <b>Ngozi</b>', 'CAD-B', [30, 20, 20]], ['AHS-2027-003', 'Bello Musa', 'CAD-B', [38, 28, 27], true], ['AHS-2027-004', 'Musa Ali', 'CAD-B', [null, null, 24]]].map(([student_id, name, course_code, m, pub], i) => ({ student_id, name, course_code, intake_label: 'January 2027', application_id: 'app' + (i + 1), result_id: m ? 'res' + (i + 1) : null, attendance: m && m[0], ca: m && m[1], exams: m && m[2], exams_source: m && m[0] == null ? 'exam_portal' : 'manual', grading_model: m && 'attendance_ca_exams_40_30_30', published_at: pub ? day(2) : null, approved_at: pub ? day(2) : null, approved_by_name: pub ? 'Eno Officer' : null, returned_at: null, staff_note: null })); };
// Who is looking (V20.22): only the coordinator or an exam officer approves and publishes.
let officer = false; export const lookAsOfficer = (on) => { officer = on; }; const mark = (id) => courseMarks.find((r) => r.result_id === id);
resetResults();
const band = (t) => (t >= 70 ? 'Distinction' : t >= 60 ? 'Credit' : t >= 50 ? 'Pass' : 'Fail'), sum = (r) => ([r.attendance, r.ca, r.exams].includes(null) ? null : r.attendance + r.ca + r.exams);
Object.assign(adminRpc, {
  package_plan: packageRpc.package_plan, package_plan_set: packageRpc.package_plan_set,
  results_overview: () => ({ can: { upload: true, publish: officer, reopen: true }, later: [{ application_id: 'app1', student_id: 'AHS-2027-001', name: 'Student Ada', course_code: 'RVT-P', planned: null, waits_for: 'CAD-B' }], rows: courseMarks.map((r, i) => ({ ...r, package: i === 0, total: r.result_id ? sum(r) : null, band: sum(r) == null ? null : band(sum(r)) })) }),
  results_import: (b) => { const counts = { new: 0, change: 0, same: 0, error: 0 }, rows = b.p_rows.map((x0) => { const tidied = [], x = { ...x0 }; for (const k of ['attendance', 'ca', 'exams']) if (/\.\d/.test(x[k])) { const v = String(Math.round(Number(x[k]))); tidied.push(`${k === 'ca' ? 'CA' : k[0].toUpperCase() + k.slice(1)} ${x[k]} → ${v}`); x[k] = v; } const r = courseMarks.find((k) => k.student_id === x.student_id && k.course_code === x.course_code), kept = [r?.attendance, r?.ca, r?.exams], m = [x.attendance, x.ca, x.exams].map((v, i) => (v === '' ? kept[i] ?? null : Number(v))); let state, message; if (!r) { state = 'error'; message = 'No student has this Student ID.'; } else if (m[0] > 40) { state = 'error'; message = 'Attendance must be a whole number from 0 to 40.'; } else state = !r.result_id ? 'new' : r.attendance === m[0] && r.ca === m[1] && r.exams === m[2] ? 'same' : 'change'; if (b.p_save && /X$/.test(x.name) && !x.confirmed) { state = 'error'; message = 'Not saved, because it was not confirmed.'; } counts[state]++; const before = r && r.result_id ? { attendance: r.attendance, ca: r.ca, exams: r.exams } : undefined; if (b.p_save && /new|change/.test(state)) Object.assign(r, { result_id: r.result_id || 'res-' + r.application_id, attendance: m[0], ca: m[1], exams: m[2], grading_model: 'attendance_ca_exams_40_30_30' }); return { tidied: tidied.length ? tidied : undefined, row: x.row, student_id: x.student_id, course_code: x.course_code, name: r && r.name, state, message, check: /X$/.test(x.name) && state !== 'error' ? 'The file says ' + x.name + ', but this Student ID belongs to ' + r.name + '.' : undefined, before, marks: state === 'error' ? undefined : m, missing: ['Attendance', 'CA', 'Exams'].filter((_, i) => m[i] == null).join(', ') || null, total: m.includes(null) ? null : m[0] + m[1] + m[2] }; }); return { saved: b.p_save, counts, rows }; },
  results_publish: (b) => { const l = courseMarks.filter((r) => b.p_results.includes(r.result_id) && !r.published_at && r.approved_at); l.forEach((r) => { r.published_at = day(0); }); return l.length; },
  results_approve: (b) => { const l = courseMarks.filter((r) => b.p_results.includes(r.result_id) && !r.approved_at && sum(r) != null); l.forEach((r) => { r.approved_at = day(0); r.approved_by_name = 'Eno Officer'; r.returned_at = null; }); return l.length; },
  results_send_back: (b) => { Object.assign(mark(b.p_result), { approved_at: null, returned_at: day(0), staff_note: b.p_reason }); return null; },
  results_waiting: { approve: 2, publish: 1 }, lecture_register: tutorRpc.lecture_register, save_lecture_attendance: 1,
  results_save: (b) => { const r = courseMarks.find((x) => x.application_id === b.p_application); Object.assign(r, { result_id: r.result_id || 'new1', attendance: b.p_attendance, ca: b.p_ca, exams: b.p_exams, staff_note: b.p_note, grading_model: 'attendance_ca_exams_40_30_30', approved_at: null, returned_at: null, exams_source: 'manual' }); return null; },
  reopen_result_for_correction: (b) => { Object.assign(mark(b.p_result), { published_at: null, approved_at: null }); return {}; }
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
const ruleStart = () => [['exam_devices', 12, 7], ['messages', 12, 340], ['notifications', 24, 0], ['not_admitted', 6, 1], ['whatsapp', 12, 0]].map(([key, months, would_remove]) => ({ key, months, would_remove, enabled: key === 'not_admitted', updated_at: '2026-12-23T08:00:00Z', updated_by_name: null, last_run: null, last_removed: 0 }));
let alertRows = alertStart(), ruleRows = ruleStart();
export const resetOperations = () => { alertRows = alertStart(); ruleRows = ruleStart(); };
Object.assign(adminRpc, {
  system_alerts_list: () => ({ last_scan: new Date().toISOString(), last_backup: { made_at: new Date().toISOString(), files: 17, bytes: 9e6, tested_at: new Date().toISOString() }, open: alertRows, resolved: [{ title: 'Payments are failing', first_seen: '2026-12-19T09:00:00Z', resolved_at: '2026-12-19T10:00:00Z' }] }),
  system_alert_seen: (b) => { const a = alertRows.find((x) => x.key === b.p_key); if (!a || a.seen_at) return false; a.seen_at = new Date().toISOString(); a.seen_name = 'Admin User'; return true; },
  retention_overview: () => ({ rules: ruleRows, photos_waiting: 0 }),
  applicants_clearing: { on: true, days: 6, files: 0, rows: { app2: { left: 4 }, app3: { kept: 'Says they paid' } } },
  retention_count: (b) => (b.p_months >= 24 ? 0 : (ruleRows.find((x) => x.key === b.p_key) || {}).would_remove || 0),
  retention_save: (b) => { Object.assign(ruleRows.find((x) => x.key === b.p_key), { months: b.p_months, enabled: b.p_enabled, updated_by_name: 'Admin User' }); return null; }
});
export const myData = { made_at: '2026-12-23T10:00:00Z', profile: { full_name: 'Ada <script>alert(1)</script>', email: 'ada@example.test' }, applications: [{ intake: 'January 2027', details: { surname: 'Okoro' }, courses: [{ course: 'Revit', fee_ngn: 1000 }] }], payments: [], results: [] };
studentRpc.my_data_export = () => myData;

// V20.9: "Register many students". Row 3 looks like someone already registered; a file called repeat.csv has the same person twice.
export const added = []; // V20.27: students added one at a time
export const bulkImport = (b) => b.action === 'add_student' ? (added.push(b), /^0801111/.test(b.student.phone) && !b.confirmed ? { status: 'review', warning: 'Same phone number as Ngozi Eze (AHS-2027-002).' } : { status: 'saved', application_id: 'app9', student_id: b.student.admit ? 'AHS-2027-009' : null, admitted: b.student.admit, total: 75000, new_account: true }) : b.action === 'preview' ? (b.fileName === 'repeat.csv' ? { ready: false, total: 2, valid: 0, errors: [{ row: 2, name: 'Ada <b>Bello</b>', reason: 'Same person as row 4 (Ada Bello). Same name and phone number.' }, { row: 4, name: 'Ada Bello', reason: 'Same person as row 2 (Ada Bello). Same name and phone number.' }] }
  : { ready: true, batchId: 'b1', total: 2, valid: 2, errors: [], warnings: [{ row: 3, name: 'Musa Eze', reason: 'Same phone number as Ngozi Eze (AHS-2027-002).' }], preview: b.rows.map((r, i) => ({ row: b.lines[i], source: r['Source Reference'], name: r['First Name'] + ' ' + r.Surname, courses: r['Course Codes'], intake: 'January 2027', package: i ? 'Full Package' : '', extra: i ? 'REV-B' : '', total: i ? 190000 : 75000 })),
    checks: [{ rows: [2], name: 'Ada <b>Bello</b>', reason: 'The email ends in gmial.com. Did they mean gmail.com?' }], changes: [{ row: 2, name: '<b>Ada</b> Bello', items: [{ field: 'First Name', from: ' <b>Ada ', to: '<b>Ada' }, { field: 'Intake', from: 'Sept', to: 'January 2027' }, { field: 'Phone', from: '+234 801 111 2222', to: '08011112222' }] }, { row: 3, name: 'Musa Eze', items: [{ field: 'Date of Birth', from: '21st September 2001', to: '21 September 2001' }] }] })
  : b.action === 'commit' ? (String(b.different) === '3' && String(b.checked) === '2' ? { status: 'completed', imported: 2, failed: 0, pending: 0, errors: [] } : { status: 'review', warnings: [{ row: 3, name: 'Musa Eze', reason: 'x' }] }) : { batches: [] };

// V20.14: the document letterhead behaves like the document-branding function: a copy is saved, then published.
let letterheads, wording; const WORDS = { body_text: 'Welcome {{student_name}}.', letterhead: '', signatory_name: 'Registrar', signatory_title: 'Registrar', footer_text: '' }; // V20.34: the wording of each document, with its earlier versions
export const branding = { log: [] }; let programmeName = 'AH CAD Training Programs';
export const resetBranding = () => { branding.log.length = 0; letterheads = [{ id: 'lh1', label: 'Official', status: 'published', is_default: true, revision: 3, letterhead_name: 'AH Student Hub', organisation_name: 'AH Consult Ltd', registration_no: 'RC 0000000', organisation_tagline: 'Training', postal_address: 'Office 1, Sample Plaza, Bauchi', phone: '+234 803 000 0000, +234 806 000 0000', email: 'office@example.test', website: '', header_alignment: 'left', stationery_style: 'ah_consult_diagonal', accent_color: 'brand_orange', show_watermark: true, has_logo: false }, { id: 'lh0', label: 'Design of <b>1 Nov</b>', status: 'published', is_default: false, revision: 2, letterhead_name: 'AH Student Hub', organisation_name: 'AH Consult Ltd', postal_address: 'Office 1', phone: '+234 803 000 0000', header_alignment: 'center', stationery_style: 'classic_frame', accent_color: 'navy', show_watermark: true, has_logo: false, updated_at: day(60) }]; wording = [{ version: 2, date: day(1), current: true, ...WORDS }, { version: 1, date: day(30), current: false, ...WORDS, body_text: 'Old words for {{student_name}} <i>' }]; };
resetBranding();
Object.assign(adminRpc, { admin_set_programme_name: (b) => { branding.log.push('programme ' + b.p_name); return (programmeName = b.p_name); }, document_design_settings: () => { const x = letterheads.find((l) => l.is_default); return { session: '2026/2027 Session', identity: { ...x, programme_name: programmeName, id: true, logo_path: x.has_logo ? 'logos/' + x.id + '.png' : null }, profiles: letterheads.filter((l) => !l.deleted_at) }; }, admin_read_document_template: () => ({ key: 'x', ...wording.find((w) => w.current) }), document_wording_versions: () => wording.filter((w) => !w.gone), document_wording_remove: (b) => { branding.log.push(b.p_undo ? 'words back' : 'words gone'); wording.find((w) => w.version === b.p_version).gone = !b.p_undo; return true; },
  admin_update_document_template: (b) => { branding.log.push('words ' + b.p_key); wording.forEach((w) => { w.current = false; }); wording.unshift({ ...WORDS, version: wording.length + 1, date: day(0), current: true, body_text: b.p_body }); return null; },
  admin_students_overview: [{ id: 'app1', owed: 100000, documents: 3, total: 3, done: 1, later: 1 }] });
export function brandingReply(method, type, body) {
  const live = () => letterheads.find((x) => x.is_default); if (method === 'GET') return { identity: { ...live(), id: true }, profiles: letterheads };
  const use = (x) => { live().is_default = false; x.is_default = true; };
  if (/multipart/.test(type)) { const mark = /name="kind"\s+watermark/.test(body); branding.log.push(mark ? 'watermark' : 'logo'); letterheads.at(-1)[mark ? 'watermark_path' : 'has_logo'] = mark ? 'watermarks/x.png' : true; if (/name="publish"/.test(body)) use(letterheads.at(-1)); return { ok: true }; }
  const b = JSON.parse(body); branding.log.push(b.action); const row = letterheads.find((x) => x.id === b.profile_id);
  if (b.action === 'save') { const { action, profile_id, publish, no_logo, no_watermark, ...data } = b; letterheads.push({ ...row, ...data, id: 'lh' + (letterheads.length + 1), is_default: false, status: 'draft', has_logo: row.has_logo && !no_logo, watermark_path: no_watermark ? null : row.watermark_path || null }); if (publish) use(letterheads.at(-1)); return { ok: true, profile_id: letterheads.at(-1).id }; }
  if (b.action === 'delete' || b.action === 'restore') { const gone = b.action === 'delete'; row.deleted_at = gone ? new Date().toISOString() : null; return { ok: true, switched: false }; } if (b.action === 'discard') { letterheads.splice(letterheads.indexOf(row), 1); return { ok: true }; }
  if (b.action === 'remove_logo') row.has_logo = false; if (b.action === 'publish') { live().is_default = false; row.is_default = true; } return { ok: true, profile_id: b.profile_id };
}
// V20.40: who is ready for a certificate. Approving one gives it to the student.
export const certs = { asked: [], rows: [] };
export const resetCerts = () => { certs.asked.length = 0; const row = (n, name, state, more) => ({ application_id: 'app' + n, name, student_id: 'AHS-2027-00' + n, intake: 'January 2027', state, reason: null, document_id: null, approved_at: null, approved_by: null, ...more });
  certs.rows = [row(1, 'Ada <b>Student</b>', 'ready'), row(2, 'Fatima Bello', 'ready'), row(3, 'Musa Eze', 'approved', { document_id: '00000000-0000-4000-8000-00000000ce03', approved_at: day(3), approved_by: 'Cole Coordinator' }), row(4, 'Rahila James', 'waiting', { reason: 'A certificate needs published results for every course the student is on' })]; };
resetCerts();
Object.assign(adminRpc, { certificate_register: () => certs.rows, admin_issue_certificates: (b) => { certs.asked.push(b.p_applications); certs.rows = certs.rows.map((x) => (b.p_applications.includes(x.application_id) ? { ...x, state: 'approved', document_id: '00000000-0000-4000-8000-00000000ce01', approved_at: day(0), approved_by: 'Grace Admin' } : x)); return { issued: b.p_applications, skipped: [] }; } });
// V20.22: the same dashboard signed in as an exam officer, with only what that role is given.
export const officerTables = { ...adminTables, staff: [...adminTables.staff, { ...users.officer, full_name: users.officer.name, role: 'exam_officer', status: 'approved', created_at: day(5) }], role_permissions: [['results', 'write'], ['courses', 'read'], ['intakes', 'read']].map(([module, level]) => ({ role: 'exam_officer', module, level })),
  staff_roles: [{ code: 'exam_officer', name: 'Exam Officer', description: 'Checks, approves and publishes course results.', duties: ['Check marks', 'Approve results', 'Publish results'], dashboard_modules: ['results', 'courses', 'intakes'], is_system: true }], role_dashboard_hidden_tabs: [] };

// V20.35: an intake with five assessments: the same people, marked under its own rules, on every screen that shows marks.
const FIVE = { ...STANDARD_RULES, id: 5, attendance: 10, ca: 20, exams: 40, parts: [{ key: 'attendance', label: 'Attendance', max: 10 }, { key: 'assignment', label: 'Take-home assignment', max: 10 }, { key: 'ca', label: 'CA', max: 20 }, { key: 'project', label: 'Project', max: 20 }, { key: 'exams', label: 'Exams', max: 40 }] };
const usual = { overview: adminRpc.results_overview, roster: tutorRpc.tutor_roster, full: studentRpc.my_full_result };
export function fiveAssessments(on) {
  resetGrading(); if (on) grading.now = { ...STANDARD_RULES, older: { 5: FIVE }, intakes: { i1: 5 }, scored: ['i1'] };
  const five = (r, i) => ({ ...r, rules: 5, scheme_id: r.attendance == null ? null : 5, attendance: r.attendance && 8, ca: r.ca && 15, exams: r.exams && 31, extra: r.attendance == null ? {} : { assignment: 7, project: i ? 16 : null } });
  adminRpc.results_overview = on ? () => { const o = usual.overview(); return { ...o, rows: o.rows.map(five) }; } : usual.overview;
  tutorRpc.tutor_roster = on ? usual.roster.map((r) => ({ ...r, rules: 5, result: { ...r.result, scheme_id: 5, attendance: 8, ca: 15, exams: 31, extra: { assignment: 7, project: null } } })) : usual.roster;
  studentRpc.my_full_result = on ? { ...usual.full, courses: usual.full.courses.map((c) => ({ ...c, parts: FIVE.parts, extra: { assignment: 7, project: 16 }, attendance: 8, ca: 15, exams: 31, total: 77, grade: 'Distinction' })) } : usual.full;
}
