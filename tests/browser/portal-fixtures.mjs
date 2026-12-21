// Synthetic records for tests/browser/portals.browser.mjs. Every name, email and number is invented.
const day = (d) => new Date(Date.now() - d * 864e5).toISOString();
const SID = '00000000-0000-4000-8000-0000000000a1', TID = '00000000-0000-4000-8000-0000000000b1', AID = '00000000-0000-4000-8000-0000000000c1', FID = '00000000-0000-4000-8000-0000000000c2';
const COURSES = [
  { code: 'CAD-B', name: 'AutoCAD Essentials', category: 'Beginner', fee_ngn: 75000, is_active: true, status: 'published' },
  { code: 'REV-B', name: 'Revit Basics', category: 'Beginner', fee_ngn: 90000, is_active: true, status: 'published' }
];
const INTAKES = [{ id: 'i1', label: 'January 2027', year: 2027, month: 1, is_active: true, opens_at: day(30), closes_at: day(-30) }];

export const users = {
  student: { id: SID, email: 'ada.student@example.test', name: 'Ada Student' },
  tutor: { id: TID, email: 'tunde.tutor@example.test', name: 'Tunde Tutor' },
  admin: { id: AID, email: 'grace.admin@example.test', name: 'Grace Admin' },
  finance: { id: FID, email: 'femi.finance@example.test', name: 'Femi Finance' }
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
    form_data: { surname: 'Student', firstName: 'Ada', phone: '08000000001', email: 'ada.student@example.test' }, application_courses: [{ course_code: 'CAD-B', fee_ngn: 75000 }] }],
  lecturers: tutorTables.lecturers, lecturer_courses: tutorTables.lecturer_courses, lectures: tutorTables.lectures,
  payment_providers: [
    { id: 'pp1', kind: 'upperlink', label: 'Upperlink (test)', mode: 'test', enabled: true, is_default: true, config: { merchant_id: 'TEST-123', init_url: 'https://pay.example.test/init', verify_url: 'https://pay.example.test/verify/{reference}' }, secret_hints: { secret_key: '…9f2a' }, updated_at: day(3) },
    { id: 'pp2', kind: 'manual', label: 'Bank transfer', mode: 'live', enabled: false, is_default: false, config: { bank_name: 'Example Bank', account_name: 'AH Consult Ltd', account_number: '0000000000' }, secret_hints: {}, updated_at: day(9) }],
  course_materials: [], site_settings: [], audit_log: [{ id: 1, actor_name: 'Grace Admin', action: 'staff_approved', target: TID, note: 'Tunde Tutor', created_at: day(1) }]
};
export const adminRpc = {
  attendance_report: tutorRpc.attendance_report,
  academic_calendar_published: studentRpc.academic_calendar_published,
  staff_two_factor_status: [{ staff_id: AID, full_name: 'Grace Admin', email: 'grace.admin@example.test', role: 'administrator', has_authenticator: true, authenticator_added: day(10) }]
};
