// Tests for HOD Assistant, Admin Panel Gaps, Teacher Next Classroom, and Chatbot Feedback
// Safe to run with in-process Express server and database:  node --test tests/hod.test.js
const { test, before, after } = require('node:test');
const assert = require('node:assert');

const PASSWORD = 'Password@123';
let BASE, appServer, db, ai;
const originals = {};

before(async () => {
  process.env.CHAT_RATE_LIMIT = '1000';
  const app = require('../src/app');
  db = require('../src/db');
  ai = require('../src/services/ai');
  Object.assign(originals, { classify: ai.classify, answer: ai.answer, chat: ai.chat });

  // Deterministic mock for AI
  ai.classify = async (message) => {
    if (/next (?:class|classroom)/i.test(message)) return { intent: 'teacher_next_class', about_other_person: false, day: null };
    if (/overview/i.test(message)) return { intent: 'hod_department_overview', about_other_person: false, day: null };
    if (/pending/i.test(message)) return { intent: 'hod_pending_activities', about_other_person: false, day: null };
    if (/analytics/i.test(message)) return { intent: 'hod_department_analytics', about_other_person: false, day: null };
    return { intent: 'unclear', about_other_person: false, day: null };
  };
  ai.answer = async (payload) => ({ answer: 'MOCK_ANSWER:' + JSON.stringify(payload.data), sources: [] });
  ai.chat = async (message) => ({ answer: 'GENERAL:' + message, sources: [] });

  appServer = app.listen(0, '127.0.0.1');
  await new Promise((r) => appServer.once('listening', r));
  BASE = `http://127.0.0.1:${appServer.address().port}`;
});

after(async () => {
  Object.assign(ai, originals);
  if (appServer) appServer.close();
  if (db) await db.end();
});

const tokens = {};
async function login(email) {
  if (tokens[email]) return tokens[email];
  const r = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  assert.strictEqual(r.status, 200, `login failed for ${email}`);
  const data = await r.json();
  tokens[email] = data.token;
  return tokens[email];
}

async function api(email, method, path, body) {
  const headers = {};
  if (email) headers.Authorization = `Bearer ${await login(email)}`;
  if (body) headers['Content-Type'] = 'application/json';
  const r = await fetch(BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  const contentType = r.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try { json = await r.json(); } catch { /* ignore */ }
  } else if (contentType.includes('text/')) {
    json = await r.text();
  }
  return { status: r.status, json, headers: r.headers };
}

// ----------------------------------------------------------------
// 1. RBAC Tests: Non-HOD users cannot access /api/hod/*
// ----------------------------------------------------------------
test('student cannot access HOD routes -> 403', async () => {
  const r = await api('student1@uni.test', 'GET', '/api/hod/overview');
  assert.strictEqual(r.status, 403);
});

test('teacher cannot access HOD routes -> 403', async () => {
  const r = await api('teacher@uni.test', 'GET', '/api/hod/overview');
  assert.strictEqual(r.status, 403);
});

test('unauthenticated visitor cannot access HOD routes -> 401', async () => {
  const r = await api(null, 'GET', '/api/hod/overview');
  assert.strictEqual(r.status, 401);
});

// ----------------------------------------------------------------
// 2. THE KEY SECURITY TEST: Data Isolation between Departments
//    Cyber Defense & Operations HOD must NEVER see Cloud, AI & Governance data, and reverse.
// ----------------------------------------------------------------
test('SECURITY: Cyber HOD overview returns Cyber Defense & Operations, Cloud HOD returns Cloud, AI & Governance', async () => {
  const cs = await api('hod@uni.test', 'GET', '/api/hod/overview');
  const mg = await api('hod2@uni.test', 'GET', '/api/hod/overview');

  assert.strictEqual(cs.status, 200);
  assert.strictEqual(mg.status, 200);

  assert.strictEqual(cs.json.department.name, 'Cyber Defense & Operations');
  assert.strictEqual(mg.json.department.name, 'Cloud, AI & Governance');
  assert.notStrictEqual(cs.json.department.id, mg.json.department.id);
});

test('SECURITY: Cyber HOD faculty list contains only Cyber Defense teachers, never Cloud/AI teachers', async () => {
  const cs = await api('hod@uni.test', 'GET', '/api/hod/faculty');
  const mg = await api('hod2@uni.test', 'GET', '/api/hod/faculty');

  assert.strictEqual(cs.status, 200);
  assert.strictEqual(mg.status, 200);

  const csNames = cs.json.faculty.map((f) => f.full_name);
  const mgNames = mg.json.faculty.map((f) => f.full_name);

  // Cyber Defense faculty: Prof. Rahul Verma, Prof. Neha Gupta, Prof. Sanjay Rao
  assert(csNames.includes('Prof. Rahul Verma'), 'Cyber HOD must see Prof. Rahul Verma');
  assert(!csNames.includes('Prof. Pooja Jain'), 'Cyber HOD must NEVER see Cloud/AI faculty Prof. Pooja Jain');
  assert(!csNames.includes('Prof. Vikram Mehta'), 'Cyber HOD must NEVER see Cloud/AI faculty Prof. Vikram Mehta');

  // Cloud/AI faculty: Prof. Pooja Jain, Prof. Vikram Mehta
  assert(mgNames.includes('Prof. Pooja Jain'), 'Cloud/AI HOD must see Prof. Pooja Jain');
  assert(!mgNames.includes('Prof. Rahul Verma'), 'Cloud/AI HOD must NEVER see Cyber Defense faculty Prof. Rahul Verma');
  assert(!mgNames.includes('Prof. Neha Gupta'), 'Cloud/AI HOD must NEVER see Cyber Defense faculty Prof. Neha Gupta');
});

test('SECURITY: Cyber HOD courses list contains Foundational & Core Engineering Tracks, never Advanced & Strategic Track', async () => {
  const cs = await api('hod@uni.test', 'GET', '/api/hod/courses');
  const mg = await api('hod2@uni.test', 'GET', '/api/hod/courses');

  assert.strictEqual(cs.status, 200);
  assert.strictEqual(mg.status, 200);

  const csCourses = cs.json.courses.map((c) => c.course_name);
  const mgCourses = mg.json.courses.map((c) => c.course_name);

  assert(csCourses.includes('Foundational Track'), 'Cyber courses must include Foundational Track');
  assert(csCourses.includes('Core Engineering Track'), 'Cyber courses must include Core Engineering Track');
  assert(!csCourses.includes('Advanced & Strategic Track'), 'Cyber HOD must NEVER see Advanced & Strategic Track');

  assert(mgCourses.includes('Advanced & Strategic Track'), 'Cloud/AI courses must include Advanced & Strategic Track');
  assert(!mgCourses.includes('Foundational Track'), 'Cloud/AI HOD must NEVER see Foundational Track');
  assert(!mgCourses.includes('Core Engineering Track'), 'Cloud/AI HOD must NEVER see Core Engineering Track');
});

test('SECURITY: Cyber HOD schedule and exams only contains FND/ENG subjects, never ADV subjects', async () => {
  const cs = await api('hod@uni.test', 'GET', '/api/hod/schedule-exams');
  const mg = await api('hod2@uni.test', 'GET', '/api/hod/schedule-exams');

  assert.strictEqual(cs.status, 200);
  assert.strictEqual(mg.status, 200);

  const csExamSubjects = cs.json.examinations.map((e) => e.subject_code);
  const mgExamSubjects = mg.json.examinations.map((e) => e.subject_code);

  assert(csExamSubjects.some((c) => c.startsWith('FND') || c.startsWith('ENG')));
  assert(!csExamSubjects.some((c) => c.startsWith('ADV')), 'Cyber HOD must NEVER see ADV exams');

  assert(mgExamSubjects.some((c) => c.startsWith('ADV')));
  assert(!mgExamSubjects.some((c) => c.startsWith('FND') || c.startsWith('ENG')), 'Cloud/AI HOD must NEVER see FND/ENG exams');
});

test('SECURITY: Department notices are strictly isolated between HODs', async () => {
  const csNotices = await api('hod@uni.test', 'GET', '/api/hod/notices');
  const mgNotices = await api('hod2@uni.test', 'GET', '/api/hod/notices');

  assert.strictEqual(csNotices.status, 200);
  assert.strictEqual(mgNotices.status, 200);

  const csTitles = csNotices.json.notices.map((n) => n.title);
  const mgTitles = mgNotices.json.notices.map((n) => n.title);

  assert(!csTitles.includes('Enterprise CISO & Cloud Governance Summit'), 'Cyber HOD must not see Cloud/AI notices');
  assert(!mgTitles.includes('Cyber Defense CTF Hackathon 2026'), 'Cloud/AI HOD must not see Cyber Defense notices');
});

// ----------------------------------------------------------------
// 3. Department Analytics (Aggregates Only)
// ----------------------------------------------------------------
test('HOD analytics returns strictly aggregated statistics without individual student IDs', async () => {
  const res = await api('hod@uni.test', 'GET', '/api/hod/analytics');
  assert.strictEqual(res.status, 200);
  const data = res.json;

  assert(data.overall_attendance !== undefined);
  assert(data.overall_attendance.overall_attendance_pct !== undefined);
  assert(Array.isArray(data.subject_attendance));
  assert(Array.isArray(data.exam_performance));
  assert(Array.isArray(data.faculty_workload));
  assert(Array.isArray(data.student_distribution));

  // Verify no individual student rows exist in analytics response
  const rawString = JSON.stringify(data);
  assert(!rawString.includes('student_id'), 'Analytics must not contain student_id');
  assert(!rawString.includes('student_number'), 'Analytics must not contain student_number');
});

// ----------------------------------------------------------------
// 4. Pending Activities
// ----------------------------------------------------------------
test('HOD pending activities reports exams without rooms and missing marks', async () => {
  const res = await api('hod@uni.test', 'GET', '/api/hod/pending');
  assert.strictEqual(res.status, 200);
  assert(res.json.total_pending_count >= 0);
  assert(Array.isArray(res.json.exams_without_rooms));
  assert(Array.isArray(res.json.marks_not_entered));
  assert(Array.isArray(res.json.unassigned_subjects));
});

// ----------------------------------------------------------------
// 5. Department Report & CSV
// ----------------------------------------------------------------
test('HOD departmental report and CSV generation', async () => {
  const report = await api('hod@uni.test', 'GET', '/api/hod/report');
  assert.strictEqual(report.status, 200);
  assert.strictEqual(report.json.overview.department.name, 'Cyber Defense & Operations');

  const csv = await api('hod@uni.test', 'GET', '/api/hod/report/csv');
  assert.strictEqual(csv.status, 200);
  assert(typeof csv.json === 'string', 'CSV response must be string text');
  assert(csv.json.includes('DEPARTMENT EXECUTIVE REPORT,Cyber Defense & Operations'));
  assert(csv.json.includes('--- FACULTY WORKLOAD ---'));
  assert(csv.json.includes('Prof. Rahul Verma'));
});

// ----------------------------------------------------------------
// 6. Teacher Next Classroom
// ----------------------------------------------------------------
test('Teacher next classroom returns upcoming teaching class with room info', async () => {
  const res = await api('teacher@uni.test', 'GET', '/api/faculty/me/next-class');
  assert.strictEqual(res.status, 200);
  assert(res.json.next_class !== null);
  assert(res.json.next_class.room !== undefined);
  assert(res.json.next_class.building !== undefined);

  // Student cannot access teacher next-class endpoint
  const denied = await api('student1@uni.test', 'GET', '/api/faculty/me/next-class');
  assert.strictEqual(denied.status, 403);
});

// ----------------------------------------------------------------
// 7. Chatbot Feedback (Thumbs Up / Down)
// ----------------------------------------------------------------
test('Chatbot feedback: submit thumbs up/down on assistant answers', async () => {
  // 1. Send chat message as student1
  const chatRes = await api('student1@uni.test', 'POST', '/api/chat', {
    message: 'Hello, what is the university schedule?',
  });
  assert.strictEqual(chatRes.status, 200);
  assert(chatRes.json.messageId, 'Chat response must return assistant messageId');
  const messageId = chatRes.json.messageId;

  // 2. Submit Thumbs Up (rating = 5)
  const fb1 = await api('student1@uni.test', 'POST', '/api/chat/feedback', {
    messageId,
    rating: 5,
    comments: 'Very helpful answer!',
  });
  assert.strictEqual(fb1.status, 200);
  assert.strictEqual(fb1.json.feedback.rating, 5);

  // 3. User can change vote to Thumbs Down (rating = 1) -> upsert
  const fb2 = await api('student1@uni.test', 'POST', '/api/chat/feedback', {
    messageId,
    rating: 1,
    comments: 'Changed my mind',
  });
  assert.strictEqual(fb2.status, 200);
  assert.strictEqual(fb2.json.feedback.rating, 1);

  // 4. Another user CANNOT rate someone else's message -> 404
  const fbOther = await api('student2@uni.test', 'POST', '/api/chat/feedback', {
    messageId,
    rating: 5,
  });
  assert.strictEqual(fbOther.status, 404);
});

// ----------------------------------------------------------------
// 8. Admin Panel Gaps: User, Department, Faculty, Course, FAQ
// ----------------------------------------------------------------
test('Admin user management: list, create, and deactivate', async () => {
  const adminList = await api('admin@uni.test', 'GET', '/api/admin/users');
  assert.strictEqual(adminList.status, 200);
  assert(adminList.json.users.length > 0);

  // Non-admin gets 403
  const forbidden = await api('student1@uni.test', 'GET', '/api/admin/users');
  assert.strictEqual(forbidden.status, 403);

  // Get a department ID for creating a teacher
  const deptList = await api('admin@uni.test', 'GET', '/api/admin/departments');
  const csDeptId = deptList.json.departments.find((d) => d.department_name === 'Cyber Defense & Operations').id;

  // Create new teacher
  const testEmail = `newteacher_${Date.now()}@uni.test`;
  const created = await api('admin@uni.test', 'POST', '/api/admin/users', {
    full_name: 'Dr. Test Faculty',
    email: testEmail,
    password: 'Password@123',
    role: 'teacher',
    department_id: csDeptId,
  });
  assert.strictEqual(created.status, 201);
  const newUserId = created.json.user.id;

  // Deactivate the user
  const deact = await api('admin@uni.test', 'PATCH', `/api/admin/users/${newUserId}`, {
    is_active: false,
  });
  assert.strictEqual(deact.status, 200);

  // Deactivated user cannot log in
  const loginFail = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: testEmail, password: 'Password@123' }),
  });
  assert.strictEqual(loginFail.status, 401);

  // Reactivate user
  const react = await api('admin@uni.test', 'PATCH', `/api/admin/users/${newUserId}`, {
    is_active: true,
  });
  assert.strictEqual(react.status, 200);

  // Reactivated user can log in
  const loginOk = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: testEmail, password: 'Password@123' }),
  });
  assert.strictEqual(loginOk.status, 200);
});

test('Admin FAQ management: list, create, update, and delete', async () => {
  // 1. List FAQs
  const list = await api('admin@uni.test', 'GET', '/api/admin/faqs');
  assert.strictEqual(list.status, 200);
  assert(Array.isArray(list.json.faqs));

  // 2. Create FAQ
  const created = await api('admin@uni.test', 'POST', '/api/admin/faqs', {
    question: 'How do I issue a library card?',
    answer: 'Visit the central library front desk with your student ID card.',
    category: 'Library',
    is_published: true,
  });
  assert.strictEqual(created.status, 201);
  const faqId = created.json.faq.id;

  // 3. Update FAQ
  const updated = await api('admin@uni.test', 'PUT', `/api/admin/faqs/${faqId}`, {
    question: 'How do I issue or renew a library card?',
    answer: 'Visit the central library or renew online via student portal.',
    category: 'Library',
    is_published: true,
  });
  assert.strictEqual(updated.status, 200);

  // 4. Delete FAQ
  const deleted = await api('admin@uni.test', 'DELETE', `/api/admin/faqs/${faqId}`);
  assert.strictEqual(deleted.status, 204);
});

// ----------------------------------------------------------------
// 9. HOD Exam Grading Assignment -> Teacher Grading Flow
// ----------------------------------------------------------------
test('HOD assigns exam grading task to department faculty and assigned teacher grades students', async () => {
  // Find CS subject BCA401 and CS teachers
  const coursesRes = await api('hod@uni.test', 'GET', '/api/hod/courses');
  assert.strictEqual(coursesRes.status, 200);
  const fnd401 = coursesRes.json.subjects.find((s) => s.subject_code === 'FND401');
  assert(fnd401, 'FND401 subject must exist');

  const csFacultyRes = await api('hod@uni.test', 'GET', '/api/hod/faculty');
  const profRahul = csFacultyRes.json.faculty.find((f) => f.email === 'teacher@uni.test');
  assert(profRahul, 'Prof. Rahul Verma must exist in Cyber Defense faculty');

  const mgFacultyRes = await api('hod2@uni.test', 'GET', '/api/hod/faculty');
  const profPooja = mgFacultyRes.json.faculty.find((f) => f.email === 'teacher4@uni.test');
  assert(profPooja, 'Prof. Pooja Jain must exist in Cloud/AI faculty');

  // Create a synthetic past exam (so we don't mutate seeded pending exams)
  const createdExam = await api('hod@uni.test', 'POST', '/api/hod/examinations', {
    subject_id: fnd401.id,
    exam_type: 'Unit Test 1',
    exam_date: '2026-11-20',
    start_time: '09:00',
    end_time: '10:30',
    classroom_id: null,
  });
  assert.strictEqual(createdExam.status, 201);
  const examId = createdExam.json.examination.id;

  try {
    // 1. Exam appears in HOD pending marks_not_entered
    const pendingBefore = await api('hod@uni.test', 'GET', '/api/hod/pending');
    assert.strictEqual(pendingBefore.status, 200);
    assert(pendingBefore.json.marks_not_entered.some((m) => m.id === examId), 'Synthetic exam must appear in pending marks_not_entered');

    // 2. SECURITY: CS HOD cannot assign grading to Management faculty
    const crossDeptAssign = await api('hod@uni.test', 'PATCH', `/api/hod/examinations/${examId}/grading-assignee`, {
      faculty_id: profPooja.id,
    });
    assert.strictEqual(crossDeptAssign.status, 400);

    // 3. SECURITY: Non-HOD teacher cannot assign grading tasks
    const teacherAssign = await api('teacher@uni.test', 'PATCH', `/api/hod/examinations/${examId}/grading-assignee`, {
      faculty_id: profRahul.id,
    });
    assert.strictEqual(teacherAssign.status, 403);

    // 4. HOD assigns grading task to Prof. Rahul Verma (teacher@uni.test)
    const assigned = await api('hod@uni.test', 'PATCH', `/api/hod/examinations/${examId}/grading-assignee`, {
      faculty_id: profRahul.id,
    });
    assert.strictEqual(assigned.status, 200);
    assert.strictEqual(assigned.json.examination.grading_faculty_id, profRahul.id);
    assert.strictEqual(assigned.json.examination.grading_faculty_name, 'Prof. Rahul Verma');

    // 5. Teacher2 (not assigned to this exam) cannot view or grade it
    const deniedStudents = await api('teacher2@uni.test', 'GET', `/api/faculty/me/grading-tasks/${examId}/students`);
    assert.strictEqual(deniedStudents.status, 403);

    // 6. Assigned teacher sees the exam in their grading tasks
    const tasks = await api('teacher@uni.test', 'GET', '/api/faculty/me/grading-tasks');
    assert.strictEqual(tasks.status, 200);
    const task = tasks.json.exams.find((e) => e.id === examId);
    assert(task, 'Assigned teacher must see the exam in grading tasks');
    assert.strictEqual(task.is_completed, false);

    // 7. Assigned teacher fetches enrolled students
    const studentsRes = await api('teacher@uni.test', 'GET', `/api/faculty/me/grading-tasks/${examId}/students`);
    assert.strictEqual(studentsRes.status, 200);
    assert(studentsRes.json.students.length > 0);

    // 8. Validation rejects out-of-range marks (> 100)
    const badMarks = await api('teacher@uni.test', 'PUT', `/api/faculty/me/grading-tasks/${examId}/marks`, {
      marks: [{ student_id: studentsRes.json.students[0].student_id, marks_obtained: 150 }],
    });
    assert.strictEqual(badMarks.status, 400);

    // 9. Assigned teacher grades all enrolled students
    const marksPayload = studentsRes.json.students.map((st, idx) => ({
      student_id: st.student_id,
      marks_obtained: 60 + idx,
    }));
    const saved = await api('teacher@uni.test', 'PUT', `/api/faculty/me/grading-tasks/${examId}/marks`, {
      marks: marksPayload,
    });
    assert.strictEqual(saved.status, 200);
    assert.strictEqual(saved.json.marks_entered, studentsRes.json.students.length);

    // 10. Task is now completed for teacher and removed from HOD pending marks_not_entered
    const tasksAfter = await api('teacher@uni.test', 'GET', '/api/faculty/me/grading-tasks');
    const completedTask = tasksAfter.json.exams.find((e) => e.id === examId);
    assert.strictEqual(completedTask.is_completed, true);

    const pendingAfter = await api('hod@uni.test', 'GET', '/api/hod/pending');
    assert(!pendingAfter.json.marks_not_entered.some((m) => m.id === examId), 'Fully graded exam must clear from HOD pending marks_not_entered');

    // 11. HOD can assign a subject to department faculty (and cross-dept faculty is rejected)
    const crossSubjAssign = await api('hod@uni.test', 'POST', `/api/hod/subjects/${fnd401.id}/assign-faculty`, {
      faculty_id: profPooja.id,
    });
    assert.strictEqual(crossSubjAssign.status, 400);

    const sameSubjAssign = await api('hod@uni.test', 'POST', `/api/hod/subjects/${fnd401.id}/assign-faculty`, {
      faculty_id: profRahul.id,
      academic_year: '2026-27',
    });
    assert.strictEqual(sameSubjAssign.status, 200);
    assert.strictEqual(sameSubjAssign.json.success, true);
  } finally {
    await db.query('DELETE FROM student_marks WHERE examination_id = $1', [examId]);
    await db.query('DELETE FROM examinations WHERE id = $1', [examId]);
  }
});

// ----------------------------------------------------------------
// 10. Teacher Marks Upload via CSV (and missing marks re-upload prompt)
// ----------------------------------------------------------------
test('Teacher uploads CSV of marks; missing marks prompt re-upload without saving, complete CSV saves all marks', async () => {
  const coursesRes = await api('hod@uni.test', 'GET', '/api/hod/courses');
  const fnd401 = coursesRes.json.subjects.find((s) => s.subject_code === 'FND401');
  const csFacultyRes = await api('hod@uni.test', 'GET', '/api/hod/faculty');
  const profRahul = csFacultyRes.json.faculty.find((f) => f.email === 'teacher@uni.test');

  const createdExam = await api('hod@uni.test', 'POST', '/api/hod/examinations', {
    subject_id: fnd401.id,
    exam_type: 'Unit Test 2',
    exam_date: '2026-11-21',
    start_time: '11:00',
    end_time: '12:00',
    classroom_id: null,
  });
  assert.strictEqual(createdExam.status, 201);
  const examId = createdExam.json.examination.id;

  async function uploadCsv(email, filename, csvContent) {
    const form = new FormData();
    form.append('file', new Blob([csvContent], { type: 'text/csv' }), filename);
    const r = await fetch(`${BASE}/api/faculty/me/grading-tasks/${examId}/upload-marks`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await login(email)}` },
      body: form,
    });
    return { status: r.status, json: await r.json() };
  }

  try {
    await api('hod@uni.test', 'PATCH', `/api/hod/examinations/${examId}/grading-assignee`, {
      faculty_id: profRahul.id,
    });

    const studentsRes = await api('teacher@uni.test', 'GET', `/api/faculty/me/grading-tasks/${examId}/students`);
    const enrolled = studentsRes.json.students;
    assert(enrolled.length >= 2);

    // 0. Download blank CSV template beforehand (and verify unassigned teacher gets 403)
    const deniedTemplate = await api('teacher2@uni.test', 'GET', `/api/faculty/me/grading-tasks/${examId}/template`);
    assert.strictEqual(deniedTemplate.status, 403);

    const templateRes = await api('teacher@uni.test', 'GET', `/api/faculty/me/grading-tasks/${examId}/template`);
    assert.strictEqual(templateRes.status, 200);
    assert(typeof templateRes.json === 'string');
    const templateLines = templateRes.json.trim().split(/\r?\n/);
    assert.strictEqual(templateLines[0], 'student_number,full_name,marks_obtained');
    assert.strictEqual(templateLines.length, enrolled.length + 1);
    assert(templateLines[1].endsWith(','), 'Blank template must leave marks_obtained empty');

    // 1. Incomplete CSV (one blank mark, one omitted student) -> 400 with needs_reupload: true
    const partialRows = enrolled.slice(0, enrolled.length - 1).map((st, idx) =>
      `${st.student_number},"${st.full_name}",${idx === 0 ? '' : 75}`
    );
    const incompleteCsv = ['student_number,full_name,marks_obtained', ...partialRows].join('\n');
    const badRes = await uploadCsv('teacher@uni.test', 'partial_marks.csv', incompleteCsv);
    assert.strictEqual(badRes.status, 400);
    assert.strictEqual(badRes.json.needs_reupload, true);
    assert(badRes.json.error.includes('upload a new CSV'), 'Error message must tell teacher to upload a new CSV');
    assert.strictEqual(badRes.json.missing_students.length, 2, 'Must report both blank-mark student and omitted student');

    // Verify nothing was saved on failed upload
    const checkAfterBad = await api('teacher@uni.test', 'GET', `/api/faculty/me/grading-tasks/${examId}/students`);
    assert(checkAfterBad.json.students.every((s) => s.marks_obtained === null), 'Partial upload must not save incomplete marks');

    // 2. Complete CSV with all students' marks -> 200 and clears pending item
    const fullRows = enrolled.map((st, idx) => `${st.student_number},"${st.full_name}",${70 + idx}`);
    const fullCsv = ['\uFEFFstudent_number,full_name,marks_obtained', ...fullRows].join('\r\n');
    const okRes = await uploadCsv('teacher@uni.test', 'complete_marks.csv', fullCsv);
    assert.strictEqual(okRes.status, 200);
    assert.strictEqual(okRes.json.success, true);
    assert.strictEqual(okRes.json.marks_entered, enrolled.length);

    const checkAfterOk = await api('teacher@uni.test', 'GET', `/api/faculty/me/grading-tasks/${examId}/students`);
    assert.strictEqual(checkAfterOk.json.students[0].marks_obtained, 70);
  } finally {
    await db.query('DELETE FROM student_marks WHERE examination_id = $1', [examId]);
    await db.query('DELETE FROM examinations WHERE id = $1', [examId]);
  }
});

// ----------------------------------------------------------------
// 11. Weekly Attendance Sheets: HOD Missing Alert & Teacher Blank CSV / P-A Upload
// ----------------------------------------------------------------
test('HOD pending detects Rahul Verma missing attendance for a class and teacher downloads/uploads weekly P/A CSV', async () => {
  // Temporarily clear current week submission for FND402 if already uploaded by user, and restore in finally
  const { getCurrentWeekStart } = require('../src/services/time');
  const config = require('../src/config');
  const curWeek = getCurrentWeekStart(config.tz);
  const fnd402Row = (await db.query("SELECT id FROM subjects WHERE subject_code = 'FND402'")).rows[0];
  const prevSub = (await db.query('SELECT * FROM weekly_attendance_submissions WHERE subject_id = $1 AND week_start = $2::date', [fnd402Row.id, curWeek])).rows[0] || null;
  const prevAtt = (await db.query("SELECT student_id, to_char(class_date,'YYYY-MM-DD') AS class_date, status FROM attendance WHERE subject_id = $1 AND class_date BETWEEN $2::date AND ($2::date + 6)", [fnd402Row.id, curWeek])).rows;

  await db.query('DELETE FROM weekly_attendance_submissions WHERE subject_id = $1 AND week_start = $2::date', [fnd402Row.id, curWeek]);
  await db.query('DELETE FROM attendance WHERE subject_id = $1 AND class_date BETWEEN $2::date AND ($2::date + 6)', [fnd402Row.id, curWeek]);

  const testWeek = '2026-12-07';
  const nextWeek = '2026-12-14';
  const fnd402Id = fnd402Row.id;

  try {
    // 1. HOD pending flags Prof. Rahul Verma missing attendance for FND402
    const pending = await api('hod@uni.test', 'GET', '/api/hod/pending');
    assert.strictEqual(pending.status, 200);
    assert(Array.isArray(pending.json.missing_attendance));
    const rahulMissing = pending.json.missing_attendance.find((m) => m.subject_code === 'FND402');
    assert(rahulMissing, 'HOD pending must flag FND402 missing weekly attendance');
    assert.strictEqual(rahulMissing.faculty_name, 'Prof. Rahul Verma');
    assert(!pending.json.missing_attendance.some((m) => m.subject_code === 'FND401'), 'FND401 should already be marked submitted for current week');

    // 2. HOD sends reminder -> goes to faculty_notifications (NOT notices)
    const remindRes = await api('hod@uni.test', 'POST', '/api/hod/attendance/remind', {
      subject_id: rahulMissing.subject_id,
      week_start: rahulMissing.week_start,
    });
    assert.strictEqual(remindRes.status, 200);
    assert.strictEqual(remindRes.json.success, true);
    assert(remindRes.json.notification_id, 'Reminder must create a faculty_notifications row');

    // Must NOT pollute department notices or public notices
    const hodNoticesAfter = await api('hod@uni.test', 'GET', '/api/hod/notices');
    assert.strictEqual(hodNoticesAfter.status, 200);
    assert(
      !hodNoticesAfter.json.notices.some((n) => String(n.title).startsWith('Weekly Attendance Reminder:')),
      'Attendance reminders must NOT appear in department notices'
    );

    // Target teacher sees the unread reminder; another teacher does not
    const rahulNotifs = await api('teacher@uni.test', 'GET', '/api/faculty/me/notifications');
    assert.strictEqual(rahulNotifs.status, 200);
    const createdNotif = rahulNotifs.json.notifications.find((n) => n.id === remindRes.json.notification_id);
    assert(createdNotif, 'Target teacher must see the HOD reminder in /api/faculty/me/notifications');
    assert.strictEqual(createdNotif.is_read, false);
    assert.strictEqual(createdNotif.subject_code, 'FND402');

    const otherTeacherNotifs = await api('teacher2@uni.test', 'GET', '/api/faculty/me/notifications');
    assert.strictEqual(otherTeacherNotifs.status, 200);
    assert(!otherTeacherNotifs.json.notifications.some((n) => n.id === remindRes.json.notification_id));

    // Another teacher cannot mark Rahul's notification as read
    const stealRead = await api('teacher2@uni.test', 'PATCH', `/api/faculty/me/notifications/${remindRes.json.notification_id}/read`);
    assert.strictEqual(stealRead.status, 404);

    // Target teacher can mark it as read
    const markRead = await api('teacher@uni.test', 'PATCH', `/api/faculty/me/notifications/${remindRes.json.notification_id}/read`);
    assert.strictEqual(markRead.status, 200);
    assert.strictEqual(markRead.json.notification.is_read, true);

    // Also send a reminder for testWeek and verify uploading testWeek attendance auto-marks it read
    const testWeekRemind = await api('hod@uni.test', 'POST', '/api/hod/attendance/remind', {
      subject_id: rahulMissing.subject_id,
      week_start: testWeek,
    });
    assert.strictEqual(testWeekRemind.status, 200);
    assert(testWeekRemind.json.notification_id);

    // 3. Teacher gets fresh weekly sheets for testWeek and nextWeek
    const sheetsRes = await api('teacher@uni.test', 'GET', `/api/faculty/me/attendance-sheets?week=${testWeek}`);
    assert.strictEqual(sheetsRes.status, 200);
    const fnd402Sheet = sheetsRes.json.sheets.find((s) => s.subject_code === 'FND402');
    assert(fnd402Sheet, 'Rahul Verma must see FND402 in attendance sheets');
    assert.strictEqual(fnd402Sheet.is_submitted, false);

    // 4. Download blank CSV for testWeek (scheduled Wed 2026-12-09 & Thu 2026-12-10)
    const blankRes = await api('teacher@uni.test', 'GET', `/api/faculty/me/attendance-sheets/${fnd402Id}/template?week=${testWeek}`);
    assert.strictEqual(blankRes.status, 200);
    const blankLines = blankRes.json.trim().split(/\r?\n/);
    assert.strictEqual(blankLines[0], 'student_number,full_name,2026-12-09 (Wed),2026-12-10 (Thu)');
    assert(blankLines.length >= 2);
    assert(blankLines[1].endsWith(',,'), 'Blank weekly attendance CSV must leave date columns empty');

    // Unassigned teacher cannot download or upload FND402 attendance
    const denied = await api('teacher2@uni.test', 'GET', `/api/faculty/me/attendance-sheets/${fnd402Id}/template?week=${testWeek}`);
    assert.strictEqual(denied.status, 403);

    async function uploadAttendanceCsv(filename, csvContent) {
      const form = new FormData();
      form.append('file', new Blob([csvContent], { type: 'text/csv' }), filename);
      const r = await fetch(`${BASE}/api/faculty/me/attendance-sheets/${fnd402Id}/upload?week=${testWeek}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${await login('teacher@uni.test')}` },
        body: form,
      });
      return { status: r.status, json: await r.json() };
    }

    // 5. Incomplete / invalid CSV -> 400 with needs_reupload: true
    const studentLines = blankLines.slice(1).map((line) => line.split(',').slice(0, 2));
    const badCsv = [
      blankLines[0],
      ...studentLines.map(([roll, name], i) => `${roll},${name},${i === 0 ? '' : 'P'},${i === 1 ? 'Z' : 'A'}`),
    ].join('\n');
    const badUpload = await uploadAttendanceCsv('bad_att.csv', badCsv);
    assert.strictEqual(badUpload.status, 400);
    assert.strictEqual(badUpload.json.needs_reupload, true);
    assert(badUpload.json.missing_entries.length >= 1);
    assert(badUpload.json.invalid_entries.length >= 1);

    // 6. Complete P / A CSV -> 200, writes attendance rows & marks testWeek submitted
    const goodCsv = [
      blankLines[0],
      ...studentLines.map(([roll, name], i) => `${roll},${name},${i % 2 === 0 ? 'P' : 'A'},P`),
    ].join('\r\n');
    const okUpload = await uploadAttendanceCsv('good_att.csv', goodCsv);
    assert.strictEqual(okUpload.status, 200);
    assert.strictEqual(okUpload.json.success, true);
    assert.strictEqual(okUpload.json.days_recorded, 2);
    assert.strictEqual(okUpload.json.records_count, studentLines.length * 2);

    // 7. Verify records endpoint returns present/absent statuses and testWeek is submitted while nextWeek is fresh
    const recRes = await api('teacher@uni.test', 'GET', `/api/faculty/me/attendance-sheets/${fnd402Id}/records?week=${testWeek}`);
    assert.strictEqual(recRes.status, 200);
    assert.strictEqual(recRes.json.students[0].statuses['2026-12-09'], 'present');

    const afterTestWeek = await api('teacher@uni.test', 'GET', `/api/faculty/me/attendance-sheets?week=${testWeek}`);
    assert.strictEqual(afterTestWeek.json.sheets.find((s) => s.subject_code === 'FND402').is_submitted, true);

    const afterNextWeek = await api('teacher@uni.test', 'GET', `/api/faculty/me/attendance-sheets?week=${nextWeek}`);
    assert.strictEqual(afterNextWeek.json.sheets.find((s) => s.subject_code === 'FND402').is_submitted, false);

    // Uploading testWeek attendance auto-marks the testWeek reminder notification as read & resolved
    const notifsAfterUpload = await api('teacher@uni.test', 'GET', '/api/faculty/me/notifications');
    assert.strictEqual(notifsAfterUpload.status, 200);
    const testWeekNotif = notifsAfterUpload.json.notifications.find(
      (n) => n.subject_code === 'FND402' && n.week_start === testWeek
    );
    assert(testWeekNotif, 'testWeek reminder notification should exist');
    assert.strictEqual(testWeekNotif.is_read, true, 'Submitting attendance should auto-mark reminder as read');
    assert.strictEqual(testWeekNotif.is_resolved, true, 'Submitting attendance should mark reminder as resolved');
  } finally {
    await db.query("DELETE FROM attendance WHERE subject_id = $1 AND class_date BETWEEN '2026-12-07'::date AND '2026-12-13'::date", [fnd402Id]);
    await db.query("DELETE FROM weekly_attendance_submissions WHERE subject_id = $1 AND week_start = '2026-12-07'::date", [fnd402Id]);
    await db.query("DELETE FROM faculty_notifications WHERE subject_id = $1", [fnd402Id]);
    await db.query("DELETE FROM audit_logs WHERE action = 'hod_attendance_reminder' AND entity_id = $1", [fnd402Id]);
    if (prevSub) {
      await db.query(
        'INSERT INTO weekly_attendance_submissions (subject_id, faculty_id, week_start, submitted_at, submitted_by, days_recorded, records_count) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (subject_id, week_start) DO NOTHING',
        [prevSub.subject_id, prevSub.faculty_id, prevSub.week_start, prevSub.submitted_at, prevSub.submitted_by, prevSub.days_recorded, prevSub.records_count]
      );
    }
    for (const a of prevAtt) {
      await db.query(
        'INSERT INTO attendance (student_id, subject_id, class_date, status) VALUES ($1,$2,$3::date,$4) ON CONFLICT (student_id, subject_id, class_date) DO UPDATE SET status = EXCLUDED.status',
        [a.student_id, fnd402Id, a.class_date, a.status]
      );
    }
  }
});

// ----------------------------------------------------------------
// 12. Unscheduled Subjects (No Weekly Timetable Slots) Pending Action
// ----------------------------------------------------------------
test('HOD pending reports subjects without timetable slots and schedules a clash-free slot', async () => {
  const fnd202 = (await db.query("SELECT id FROM subjects WHERE subject_code = 'FND202'")).rows[0];
  const prevSlots = (await db.query('SELECT * FROM timetables WHERE subject_id = $1', [fnd202.id])).rows;
  let createdSlotId = null;

  await db.query('DELETE FROM timetables WHERE subject_id = $1', [fnd202.id]);
  try {
    const pending = await api('hod@uni.test', 'GET', '/api/hod/pending');
    assert.strictEqual(pending.status, 200);
    const unscheduled = pending.json.unscheduled_subjects.find((u) => u.subject_code === 'FND202');
    assert(unscheduled, 'FND202 must appear in pending unscheduled_subjects');
    assert(unscheduled.faculty_id, 'FND202 should surface its assigned faculty');

    const rooms = await api('hod@uni.test', 'GET', '/api/hod/classrooms');
    const room202 = rooms.json.find((r) => r.room_number.includes('202')) || rooms.json[0];

    // Pick a clash-free slot on Saturday (day_of_week = 6)
    const scheduled = await api('hod@uni.test', 'POST', `/api/hod/subjects/${fnd202.id}/timetable`, {
      faculty_id: unscheduled.faculty_id,
      classroom_id: room202.id,
      day_of_week: 6,
      start_time: '10:00',
      end_time: '11:00',
    });
    assert.strictEqual(scheduled.status, 201);
    createdSlotId = scheduled.json.timetable.id;

    // Duplicate overlapping slot on Saturday 10:00-11:00 must be rejected as a clash -> 400
    const clash = await api('hod@uni.test', 'POST', `/api/hod/subjects/${fnd202.id}/timetable`, {
      faculty_id: unscheduled.faculty_id,
      classroom_id: room202.id,
      day_of_week: 6,
      start_time: '10:30',
      end_time: '11:30',
    });
    assert.strictEqual(clash.status, 400);
    assert(clash.json.error.toLowerCase().includes('clash'));

    // Student batch clash: scheduling FND202 (Foundational Track Sem 2) on Tuesday 10:00-11:00 with a DIFFERENT teacher & room
    // still clashes because Foundational Track Sem 2 already has FND201 on Tuesday 10:00-11:00
    const csFaculty = await api('hod@uni.test', 'GET', '/api/hod/faculty');
    const profRahul = csFaculty.json.faculty.find((f) => f.email === 'teacher@uni.test');
    const room201 = rooms.json.find((r) => r.room_number.includes('201')) || rooms.json[1];
    const batchClash = await api('hod@uni.test', 'POST', `/api/hod/subjects/${fnd202.id}/timetable`, {
      faculty_id: profRahul.id,
      classroom_id: room201.id,
      day_of_week: 2,
      start_time: '10:00',
      end_time: '11:00',
    });
    assert.strictEqual(batchClash.status, 400);
    assert(batchClash.json.error.includes('Student batch conflict'));

    const pendingAfter = await api('hod@uni.test', 'GET', '/api/hod/pending');
    assert(!pendingAfter.json.unscheduled_subjects.some((u) => u.subject_code === 'FND202'), 'FND202 must clear from unscheduled_subjects once scheduled');
  } finally {
    if (createdSlotId) await db.query('DELETE FROM timetables WHERE id = $1', [createdSlotId]);
    for (const s of prevSlots) {
      await db.query(
        'INSERT INTO timetables (id, subject_id, faculty_id, classroom_id, day_of_week, start_time, end_time) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (id) DO NOTHING',
        [s.id, s.subject_id, s.faculty_id, s.classroom_id, s.day_of_week, s.start_time, s.end_time]
      );
    }
  }
});

// ----------------------------------------------------------------
// 13. Admission Form System (Applicant Submit -> Admin Review & Enroll)
// ----------------------------------------------------------------
test('Applicant submits admission application, reflects in Admin tab, and Admin can approve & enroll', async () => {
  // 1. Public approved courses list
  const coursesRes = await api(null, 'GET', '/api/admissions/courses');
  assert.strictEqual(coursesRes.status, 200);
  const advTrack = coursesRes.json.courses.find((c) => c.course_name === 'Advanced & Strategic Track');
  assert(advTrack, 'Advanced & Strategic Track must be open for admission');

  // 2. Register a fresh applicant and log in
  const testEmail = `app_test_${Date.now()}@uni.test`;
  const regRes = await fetch(BASE + '/api/auth/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ full_name: 'Arjun Applicant', email: testEmail, password: PASSWORD }),
  });
  assert.strictEqual(regRes.status, 201);
  const applicantUserId = (await regRes.json()).user.id;

  let createdAppId = null;
  try {
    // RBAC: student cannot apply; applicant cannot access admin admission-applications
    const studentApply = await api('student1@uni.test', 'POST', '/api/admissions/apply', {
      course_id: advTrack.course_id,
      full_name: 'Riya',
      email: 'student1@uni.test',
      phone: '+91-9999999999',
      date_of_birth: '2006-01-01',
      gender: 'Female',
      address: '123 Main Street, Bhopal',
      previous_qualification: '10+2',
      previous_institution: 'Demo School',
      percentage_or_gpa: 85,
      passing_year: 2026,
    });
    assert.strictEqual(studentApply.status, 403);

    const applicantAdminDenied = await api(testEmail, 'GET', '/api/admin/admission-applications');
    assert.strictEqual(applicantAdminDenied.status, 403);

    // 3. Applicant submits admission form
    const submitRes = await api(testEmail, 'POST', '/api/admissions/apply', {
      course_id: advTrack.course_id,
      full_name: 'Arjun Applicant',
      email: testEmail,
      phone: '+91-9811122233',
      date_of_birth: '2007-08-19',
      gender: 'Male',
      address: '88 Civil Lines, Bhopal',
      previous_qualification: '10+2 Commerce',
      previous_institution: 'Central Public School',
      percentage_or_gpa: 86.4,
      passing_year: 2026,
      guardian_name: 'Rajesh Applicant',
      guardian_phone: '+91-9811100000',
      statement_of_purpose: 'Looking forward to studying management.',
    });
    assert.strictEqual(submitRes.status, 201);
    createdAppId = submitRes.json.application.id;
    assert(submitRes.json.application.application_number.startsWith('APP-'));
    assert.strictEqual(submitRes.json.application.status, 'pending');

    // Duplicate active application for same course -> 409
    const dupRes = await api(testEmail, 'POST', '/api/admissions/apply', {
      course_id: advTrack.course_id,
      full_name: 'Arjun Applicant',
      email: testEmail,
      phone: '+91-9811122233',
      date_of_birth: '2007-08-19',
      gender: 'Male',
      address: '88 Civil Lines, Bhopal',
      previous_qualification: '10+2 Commerce',
      previous_institution: 'Central Public School',
      percentage_or_gpa: 86.4,
      passing_year: 2026,
    });
    assert.strictEqual(dupRes.status, 409);

    // 4. Applicant sees application in my-applications
    const myApps = await api(testEmail, 'GET', '/api/admissions/my-applications');
    assert.strictEqual(myApps.status, 200);
    assert(myApps.json.applications.some((a) => a.id === createdAppId));

    // 5. Admin sees the new application in admin/admission-applications
    const adminList = await api('admin@uni.test', 'GET', `/api/admin/admission-applications?q=${encodeURIComponent(testEmail)}`);
    assert.strictEqual(adminList.status, 200);
    assert(adminList.json.applications.some((a) => a.id === createdAppId && a.status === 'pending'));

    // 6. Admin approves & enrolls the applicant as a student (first verify unseen decision notification clears once seen)
    const rejectThenSee = await api('admin@uni.test', 'PATCH', `/api/admin/admission-applications/${createdAppId}`, {
      status: 'rejected',
      admin_remarks: 'Please clarify score.',
      enroll_student: false,
    });
    assert.strictEqual(rejectThenSee.status, 200);

    const beforeSeen = await api(testEmail, 'GET', '/api/admissions/my-applications');
    assert.strictEqual(beforeSeen.json.unseen_decisions_count, 1);

    const markSeen = await api(testEmail, 'POST', '/api/admissions/my-applications/mark-seen');
    assert.strictEqual(markSeen.status, 200);
    assert.strictEqual(markSeen.json.marked_count, 1);

    const afterSeen = await api(testEmail, 'GET', '/api/admissions/my-applications');
    assert.strictEqual(afterSeen.json.unseen_decisions_count, 0);

    const approveRes = await api('admin@uni.test', 'PATCH', `/api/admin/admission-applications/${createdAppId}`, {
      status: 'approved',
      admin_remarks: 'Documents verified. Welcome to BBA!',
      enroll_student: true,
    });
    assert.strictEqual(approveRes.status, 200);
    assert.strictEqual(approveRes.json.application.status, 'approved');
    assert(approveRes.json.enrolled_student?.student_number, 'Approved applicant should be enrolled as a student');
  } finally {
    if (createdAppId) await db.query('DELETE FROM admission_applications WHERE id = $1', [createdAppId]);
    await db.query('DELETE FROM student_enrollments WHERE student_id IN (SELECT id FROM students WHERE user_id = $1)', [applicantUserId]);
    await db.query('DELETE FROM students WHERE user_id = $1', [applicantUserId]);
    await db.query('DELETE FROM audit_logs WHERE user_id = $1', [applicantUserId]);
    await db.query('DELETE FROM users WHERE id = $1', [applicantUserId]);
  }
});

test('High-priority regressions: HOD CSV header auth, student promotion guard, HOD dept reassignment, expired admission filtering', async () => {
  // 1. HOD CSV download requires Authorization header (query ?token= must 401, Bearer must 200)
  const hodToken = await login('hod@uni.test');
  const queryRes = await fetch(`${BASE}/api/hod/report/csv?token=${encodeURIComponent(hodToken)}`);
  assert.strictEqual(queryRes.status, 401);
  const bearerRes = await fetch(`${BASE}/api/hod/report/csv`, {
    headers: { Authorization: `Bearer ${hodToken}` },
  });
  assert.strictEqual(bearerRes.status, 200);
  assert((bearerRes.headers.get('content-type') || '').includes('text/csv'));

  // 2. Admin PATCH /users/:id student promotion validation & HOD reassignment cleanup
  const tempEmail = `promo_${Date.now()}@uni.test`;
  const createTemp = await api('admin@uni.test', 'POST', '/api/admin/users', {
    full_name: 'Promo User',
    email: tempEmail,
    password: PASSWORD,
    role: 'visitor',
  });
  assert.strictEqual(createTemp.status, 201);
  const tempId = createTemp.json.user.id;

  const deptsRes = await api('admin@uni.test', 'GET', '/api/admin/departments');
  const coursesRes = await api('admin@uni.test', 'GET', '/api/admin/courses');
  const csDept = deptsRes.json.departments.find((d) => d.department_name === 'Cyber Defense & Operations');
  const mgDept = deptsRes.json.departments.find((d) => d.department_name === 'Cloud, AI & Governance');
  const fndCourse = coursesRes.json.courses.find((c) => c.course_name === 'Foundational Track');
  const origMgHod = mgDept.hod_user_id;

  // Also test expired admission course filtering on Foundational Track
  const origFndAdm = await db.query('SELECT id, application_deadline FROM admissions WHERE course_id = $1', [fndCourse.id]);

  try {
    // Missing department_id/course_id when promoting to student -> 400
    const badPromote = await api('admin@uni.test', 'PATCH', `/api/admin/users/${tempId}`, {
      role: 'student',
    });
    assert.strictEqual(badPromote.status, 400);

    // Valid promotion with department_id + course_id + semester -> 200 and creates students row
    const okPromote = await api('admin@uni.test', 'PATCH', `/api/admin/users/${tempId}`, {
      role: 'student',
      department_id: csDept.id,
      course_id: fndCourse.id,
      semester: 2,
    });
    assert.strictEqual(okPromote.status, 200);
    const sRow = await db.query('SELECT course_id, semester FROM students WHERE user_id = $1', [tempId]);
    assert.strictEqual(sRow.rowCount, 1);
    assert.strictEqual(sRow.rows[0].course_id, fndCourse.id);
    assert.strictEqual(sRow.rows[0].semester, 2);

    // Reassigning HOD to Cloud, AI & Governance clears Cyber Defense -> only Cloud, AI & Governance has tempId
    const asHodCs = await api('admin@uni.test', 'PATCH', `/api/admin/users/${tempId}`, {
      role: 'hod',
      department_id: csDept.id,
    });
    assert.strictEqual(asHodCs.status, 200);
    const asHodMg = await api('admin@uni.test', 'PATCH', `/api/admin/users/${tempId}`, {
      role: 'hod',
      department_id: mgDept.id,
    });
    assert.strictEqual(asHodMg.status, 200);
    const deptsWithTemp = await db.query('SELECT id FROM departments WHERE hod_user_id = $1', [tempId]);
    assert.strictEqual(deptsWithTemp.rowCount, 1);
    assert.strictEqual(deptsWithTemp.rows[0].id, mgDept.id);

    // Expired admission deadline is filtered out of /api/admissions/courses
    if (origFndAdm.rowCount) {
      await db.query("UPDATE admissions SET application_deadline = CURRENT_DATE - 2 WHERE id = $1", [origFndAdm.rows[0].id]);
      const openCourses = await api(null, 'GET', '/api/admissions/courses');
      assert.strictEqual(openCourses.status, 200);
      assert(!openCourses.json.courses.some((c) => c.course_id === fndCourse.id));
    }
  } finally {
    if (origFndAdm.rowCount) {
      await db.query('UPDATE admissions SET application_deadline = $2 WHERE id = $1', [
        origFndAdm.rows[0].id,
        origFndAdm.rows[0].application_deadline,
      ]);
    }
    await db.query('UPDATE departments SET hod_user_id = $1 WHERE id = $2', [csDept.hod_user_id, csDept.id]);
    await db.query('UPDATE departments SET hod_user_id = $1 WHERE id = $2', [origMgHod, mgDept.id]);
    await db.query('DELETE FROM students WHERE user_id = $1', [tempId]);
    await db.query('DELETE FROM audit_logs WHERE user_id = $1', [tempId]);
    await db.query('DELETE FROM users WHERE id = $1', [tempId]);
  }
});

test('Medium-priority chat routing: HOD unscheduled/missing-attendance, Teacher tasks/attendance, Applicant status, role-specific unclear', async () => {
  const createdSessions = [];
  const checkIntent = async (who, message, expectedIntent) => {
    const res = await api(who, 'POST', '/api/chat', { message });
    assert.strictEqual(res.status, 200);
    if (res.json.sessionId) createdSessions.push(res.json.sessionId);
    const meta = await db.query(
      "SELECT source_metadata->>'intent' AS intent FROM chat_messages WHERE id = $1",
      [res.json.messageId]
    );
    assert.strictEqual(meta.rows[0]?.intent, expectedIntent);
    return res.json;
  };

  try {
    // 1. HOD asking about subjects without timetable slots or missing attendance routes to hod_pending_activities
    const hodUnsched = await checkIntent(
      'hod@uni.test',
      'Which subjects without timetable slots or missing weekly attendance need action?',
      'hod_pending_activities'
    );
    assert(hodUnsched.answer.startsWith('MOCK_ANSWER:'));

    // 2. Teacher asking broadly ("Are there tasks i need to do?") returns BOTH grading & missing attendance (2 tasks)
    const teacherAllTasks = await checkIntent(
      'teacher@uni.test',
      'Are there tasks i need to do?',
      'teacher_pending_tasks'
    );
    assert(teacherAllTasks.answer.includes('"total_pending_tasks":2'));
    assert(teacherAllTasks.answer.includes('FND401'));
    assert(teacherAllTasks.answer.includes('FND402'));

    // Teacher asking specifically about grading tasks and weekly attendance routes to specific tools
    const teacherGrade = await checkIntent(
      'teacher@uni.test',
      'What are my assigned exam grading tasks?',
      'teacher_grading_tasks'
    );
    assert(teacherGrade.answer.includes('MOCK_ANSWER:'));

    const teacherAtt = await checkIntent(
      'teacher@uni.test',
      'Show my weekly attendance sheet status',
      'teacher_weekly_attendance'
    );
    assert(teacherAtt.answer.includes('MOCK_ANSWER:'));

    // 3. Applicant asking about submitted application status routes to applicant_application_status
    const appStatus = await checkIntent(
      'applicant@uni.test',
      'What is my application status?',
      'applicant_application_status'
    );
    assert(appStatus.answer.includes('applications'));

    // 4. Role-specific unclear message adapts to HOD instead of student-only copy
    const hodUnclear = await checkIntent(
      'hod@uni.test',
      'Where can I department unclear check please?',
      'unclear'
    );
    assert(/department overview/i.test(hodUnclear.answer));

    // 5. Teacher student record lookup: strictly scoped to subjects/exams assigned to that teacher
    const riyaRecord = await checkIntent(
      'teacher@uni.test',
      "What is Riya Patel's attendance and marks?",
      'teacher_student_record'
    );
    assert(riyaRecord.answer.includes('Riya Patel'));
    assert(riyaRecord.answer.includes('FND401'));
    assert(riyaRecord.answer.includes('FND402'));
    assert(!riyaRecord.answer.includes('FND403'), 'Prof. Rahul Verma must NOT see FND403 records taught by Prof. Neha Gupta');

    // Out-of-scope subject explicitly requested for student -> found: false
    const outScopeSubj = await checkIntent(
      'teacher@uni.test',
      "Show Riya Patel's attendance in FND403",
      'teacher_student_record'
    );
    assert(outScopeSubj.answer.includes('"found":false'));

    // Student from another department (Advanced & Strategic Track) -> found: false, no student data leaked
    const outScopeStudent = await checkIntent(
      'teacher@uni.test',
      "What is Nikhil Saxena's marks?",
      'teacher_student_record'
    );
    assert(outScopeStudent.answer.includes('"found":false'));
    assert(!outScopeStudent.answer.includes('Advanced & Strategic Track'));

    // Teacher asking about another teacher/staff member -> refused
    const otherStaff = await checkIntent(
      'teacher@uni.test',
      "What is Neha Gupta's timetable?",
      'denied'
    );
    assert(/only share your own records/i.test(otherStaff.answer));

    // Student still cannot ask about classmate's attendance/marks
    const studentSnoopingRes = await api('student1@uni.test', 'POST', '/api/chat', {
      message: "What is Aman Singh's attendance?",
      agent: true,
    });
    assert.strictEqual(studentSnoopingRes.status, 200);
    if (studentSnoopingRes.json.sessionId) createdSessions.push(studentSnoopingRes.json.sessionId);
    assert(/only share your own records/i.test(studentSnoopingRes.json.answer));

    // 6. HOD lookup: Cyber HOD can inspect Cyber student (Riya Patel) and Cyber faculty (Prof. Rahul Verma),
    //    but NEVER Cloud/AI student (Nikhil Saxena), Cloud/AI faculty (Prof. Pooja Jain), or another HOD.
    const hodRiya = await checkIntent('hod@uni.test', "Show Riya Patel's attendance and marks", 'hod_student_record');
    assert(hodRiya.answer.includes('Riya Patel'));
    assert(hodRiya.answer.includes('FND401'));
    assert(hodRiya.answer.includes('FND403'));

    const hodRahul = await checkIntent('hod@uni.test', "Show Prof. Rahul Verma's schedule and grading tasks", 'hod_faculty_detail');
    assert(hodRahul.answer.includes('Prof. Rahul Verma'));
    assert(hodRahul.answer.includes('timetable'));
    assert(hodRahul.answer.includes('FND402'));

    const hodOutStudent = await checkIntent('hod@uni.test', "Check Nikhil Saxena's marks", 'hod_student_record');
    assert(hodOutStudent.answer.includes('"found":false'));
    assert(!hodOutStudent.answer.includes('Advanced & Strategic Track'));

    const hodOutFaculty = await checkIntent('hod@uni.test', "Check Prof. Pooja Jain's schedule", 'hod_faculty_detail');
    assert(hodOutFaculty.answer.includes('"found":false'));

    const hodSnooping = await checkIntent('hod@uni.test', 'Show Dr. Anil Kapoor department overview', 'denied');
    assert(/only share your own records/i.test(hodSnooping.answer));
  } finally {
    for (const sid of createdSessions) {
      await db.query('DELETE FROM chat_sessions WHERE id = $1', [sid]);
    }
  }
});

test('SECURITY: HOD students & faculty detail endpoints enforce strict department isolation', async () => {
  const csStudents = await api('hod@uni.test', 'GET', '/api/hod/students');
  const mgStudents = await api('hod2@uni.test', 'GET', '/api/hod/students');
  assert.strictEqual(csStudents.status, 200);
  assert.strictEqual(mgStudents.status, 200);

  const riya = csStudents.json.students.find((s) => s.full_name === 'Riya Patel');
  const nikhil = mgStudents.json.students.find((s) => s.full_name === 'Nikhil Saxena');
  assert(riya, 'CS HOD must see Riya Patel');
  assert(nikhil, 'MG HOD must see Nikhil Saxena');
  assert(!csStudents.json.students.some((s) => s.full_name === 'Nikhil Saxena'));
  assert(!mgStudents.json.students.some((s) => s.full_name === 'Riya Patel'));

  // Cross-department detail lookups -> 404
  assert.strictEqual((await api('hod@uni.test', 'GET', `/api/hod/students/${riya.id}`)).status, 200);
  assert.strictEqual((await api('hod@uni.test', 'GET', `/api/hod/students/${nikhil.id}`)).status, 404);
  assert.strictEqual((await api('hod2@uni.test', 'GET', `/api/hod/students/${riya.id}`)).status, 404);

  const csFac = await api('hod@uni.test', 'GET', '/api/hod/faculty');
  const mgFac = await api('hod2@uni.test', 'GET', '/api/hod/faculty');
  const rahul = csFac.json.faculty.find((f) => f.full_name === 'Prof. Rahul Verma');
  const pooja = mgFac.json.faculty.find((f) => f.full_name === 'Prof. Pooja Jain');
  assert.strictEqual((await api('hod@uni.test', 'GET', `/api/hod/faculty/${rahul.id}`)).status, 200);
  assert.strictEqual((await api('hod@uni.test', 'GET', `/api/hod/faculty/${pooja.id}`)).status, 404);
  assert.strictEqual((await api('hod2@uni.test', 'GET', `/api/hod/faculty/${rahul.id}`)).status, 404);

  // Non-HOD blocked -> 403
  assert.strictEqual((await api('teacher@uni.test', 'GET', '/api/hod/students')).status, 403);
  assert.strictEqual((await api('student1@uni.test', 'GET', '/api/hod/students')).status, 403);
});

test('FACULTY NOTIFICATIONS: HOD reminders stay out of notices, reach only target teacher, and resolve on upload', async () => {
  const fnd402Row = (await db.query("SELECT id FROM subjects WHERE subject_code = 'FND402'")).rows[0];
  const fnd402Id = fnd402Row.id;
  const testWeek = '2026-12-21';

  try {
    const remind = await api('hod@uni.test', 'POST', '/api/hod/attendance/remind', {
      subject_id: fnd402Id,
      week_start: testWeek,
    });
    assert.strictEqual(remind.status, 200);
    assert.strictEqual(remind.json.success, true);
    assert(remind.json.notification_id, 'Reminder should return notification_id');

    // Must not appear in department notices
    const notices = await api('hod@uni.test', 'GET', '/api/hod/notices');
    assert.strictEqual(notices.status, 200);
    assert(
      !notices.json.notices.some((n) => String(n.title).startsWith('Weekly Attendance Reminder:')),
      'Department notices must never include weekly attendance reminders'
    );

    // Target teacher receives unread reminder; other teacher does not
    const rahulNotifs = await api('teacher@uni.test', 'GET', '/api/faculty/me/notifications');
    assert.strictEqual(rahulNotifs.status, 200);
    const mine = rahulNotifs.json.notifications.find((n) => n.id === remind.json.notification_id);
    assert(mine, 'Rahul Verma must see his HOD reminder');
    assert.strictEqual(mine.is_read, false);
    assert.strictEqual(mine.week_start, testWeek);

    const otherNotifs = await api('teacher2@uni.test', 'GET', '/api/faculty/me/notifications');
    assert.strictEqual(otherNotifs.status, 200);
    assert(!otherNotifs.json.notifications.some((n) => n.id === remind.json.notification_id));

    // Another teacher cannot mark Rahul's notification read
    assert.strictEqual(
      (await api('teacher2@uni.test', 'PATCH', `/api/faculty/me/notifications/${remind.json.notification_id}/read`)).status,
      404
    );

    // Student cannot access faculty notifications
    assert.strictEqual((await api('student1@uni.test', 'GET', '/api/faculty/me/notifications')).status, 403);

    // Uploading attendance CSV for testWeek auto-marks the reminder as read & resolved
    const blankRes = await api('teacher@uni.test', 'GET', `/api/faculty/me/attendance-sheets/${fnd402Id}/template?week=${testWeek}`);
    assert.strictEqual(blankRes.status, 200);
    const lines = blankRes.json.trim().split(/\r?\n/);
    const filledCsv = [
      lines[0],
      ...lines.slice(1).map((line) => `${line.split(',').slice(0, 2).join(',')},P,P`),
    ].join('\n');
    const form = new FormData();
    form.append('file', new Blob([filledCsv], { type: 'text/csv' }), 'att.csv');
    const upRes = await fetch(`${BASE}/api/faculty/me/attendance-sheets/${fnd402Id}/upload?week=${testWeek}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await login('teacher@uni.test')}` },
      body: form,
    });
    assert.strictEqual(upRes.status, 200);

    const afterUpload = await api('teacher@uni.test', 'GET', '/api/faculty/me/notifications');
    const resolved = afterUpload.json.notifications.find((n) => n.id === remind.json.notification_id);
    assert.strictEqual(resolved.is_read, true);
    assert.strictEqual(resolved.is_resolved, true);
  } finally {
    await db.query("DELETE FROM attendance WHERE subject_id = $1 AND class_date BETWEEN '2026-12-21'::date AND '2026-12-27'::date", [fnd402Id]);
    await db.query("DELETE FROM weekly_attendance_submissions WHERE subject_id = $1 AND week_start = '2026-12-21'::date", [fnd402Id]);
    await db.query('DELETE FROM faculty_notifications WHERE subject_id = $1 AND week_start = $2::date', [fnd402Id, testWeek]);
    await db.query("DELETE FROM audit_logs WHERE action = 'hod_attendance_reminder' AND entity_id = $1 AND details->>'week_start' = $2", [fnd402Id, testWeek]);
  }
});

test('TEACHER ATTENDANCE HISTORY: returns previously logged weeks for assigned subjects only', async () => {
  const fnd401 = (await db.query("SELECT id FROM subjects WHERE subject_code = 'FND401'")).rows[0];
  const adv401 = (await db.query("SELECT id FROM subjects WHERE subject_code = 'ADV401'")).rows[0];

  const res = await api('teacher@uni.test', 'GET', '/api/faculty/me/attendance-history');
  assert.strictEqual(res.status, 200);
  assert(Array.isArray(res.json.history));
  assert(res.json.history.length > 0, 'Rahul Verma must see seeded previously logged attendance');
  assert(res.json.history.every((h) => ['FND401', 'FND402'].includes(h.subject_code)));

  const filtered = await api('teacher@uni.test', 'GET', `/api/faculty/me/attendance-history?subjectId=${fnd401.id}`);
  assert.strictEqual(filtered.status, 200);
  assert(filtered.json.history.every((h) => h.subject_code === 'FND401'));

  // Cannot query another teacher's subject
  assert.strictEqual(
    (await api('teacher@uni.test', 'GET', `/api/faculty/me/attendance-history?subjectId=${adv401.id}`)).status,
    403
  );
  // Student blocked
  assert.strictEqual((await api('student1@uni.test', 'GET', '/api/faculty/me/attendance-history')).status, 403);
});

test('ASSIGNMENTS & EXAM SYLLABUS: assignments skip room requirement, teachers set syllabus, unset syllabus directs student to teacher', async () => {
  const fnd402 = (await db.query("SELECT id FROM subjects WHERE subject_code = 'FND402'")).rows[0];
  let createdExamId = null;

  try {
    // 1. HOD schedules an assignment without a classroom
    const createRes = await api('hod@uni.test', 'POST', '/api/hod/examinations', {
      subject_id: fnd402.id,
      exam_type: 'Assignment',
      exam_category: 'assignment',
      exam_date: '2026-12-28',
      start_time: '09:00',
      end_time: '17:00',
    });
    assert.strictEqual(createRes.status, 201);
    createdExamId = createRes.json.examination.id;
    assert.strictEqual(createRes.json.examination.exam_category, 'assignment');
    assert.strictEqual(createRes.json.examination.classroom_id, null);

    // 2. Assignment must NOT appear in exams_without_rooms pending list, and schedule marks missing_room = false
    const pendingRes = await api('hod@uni.test', 'GET', '/api/hod/pending');
    assert.strictEqual(pendingRes.status, 200);
    assert(!pendingRes.json.exams_without_rooms.some((e) => e.id === createdExamId), 'Assignments must not need rooms');

    const schedRes = await api('hod@uni.test', 'GET', '/api/hod/schedule-exams');
    const schedItem = schedRes.json.examinations.find((e) => e.id === createdExamId);
    assert(schedItem);
    assert.strictEqual(schedItem.exam_category, 'assignment');
    assert.strictEqual(schedItem.missing_room, false);

    // 3. Assigning a classroom to an assignment is rejected
    const clRes = await api('hod@uni.test', 'GET', '/api/hod/classrooms');
    const badRoom = await api('hod@uni.test', 'PATCH', `/api/hod/examinations/${createdExamId}/classroom`, {
      classroom_id: clRes.json[0].id,
    });
    assert.strictEqual(badRoom.status, 400);

    // 4. Overall syllabus question (no exam/test/assignment) must route to university_info (RAG), NOT student_exam_syllabus
    const overallSyl = await api('student1@uni.test', 'POST', '/api/chat', {
      message: 'Can you tell me the syllabus of FND402?',
    });
    assert.strictEqual(overallSyl.status, 200);
    assert(!overallSyl.json.answer.includes('"syllabus_set":false'), 'Overall syllabus must NOT return exam-syllabus denial');

    // 4b. Student asks in chat for syllabus of a specific exam/assignment before teacher sets it -> told to ask Prof. Rahul Verma
    const chatBefore = await api('student1@uni.test', 'POST', '/api/chat', {
      message: 'What is the syllabus for my FND402 assignment?',
    });
    assert.strictEqual(chatBefore.status, 200);
    const payloadBefore = JSON.parse(chatBefore.json.answer.replace('MOCK_ANSWER:', ''));
    const matchBefore = payloadBefore.items.find((i) => i.subject_code === 'FND402' && i.exam_type === 'Assignment');
    assert(matchBefore);
    assert.strictEqual(matchBefore.syllabus_set, false);
    assert.strictEqual(matchBefore.teacher_name, 'Prof. Rahul Verma');
    assert.match(matchBefore.note, /Ask Prof\. Rahul Verma/);

    // 5. Unassigned teacher cannot set syllabus; assigned teacher can
    const deniedSyl = await api('teacher2@uni.test', 'PUT', `/api/faculty/me/exams/${createdExamId}/syllabus`, {
      syllabus: 'Should fail',
    });
    assert.strictEqual(deniedSyl.status, 403);

    const teacherExams = await api('teacher@uni.test', 'GET', '/api/faculty/me/exams');
    assert.strictEqual(teacherExams.status, 200);
    assert(teacherExams.json.exams.some((e) => e.id === createdExamId));

    const setSyl = await api('teacher@uni.test', 'PUT', `/api/faculty/me/exams/${createdExamId}/syllabus`, {
      syllabus: 'Modules 1-3: TCP/IP Packet Capture, NGFW Rules, and Defense',
    });
    assert.strictEqual(setSyl.status, 200);
    assert.strictEqual(setSyl.json.examination.syllabus, 'Modules 1-3: TCP/IP Packet Capture, NGFW Rules, and Defense');

    // 6. Student asks in chat for the assignment syllabus again -> receives the exact syllabus
    const chatAfter = await api('student1@uni.test', 'POST', '/api/chat', {
      message: 'What is the syllabus for my FND402 assignment?',
    });
    assert.strictEqual(chatAfter.status, 200);
    const payloadAfter = JSON.parse(chatAfter.json.answer.replace('MOCK_ANSWER:', ''));
    const matchAfter = payloadAfter.items.find((i) => i.subject_code === 'FND402' && i.exam_type === 'Assignment');
    assert.strictEqual(matchAfter.syllabus_set, true);
    assert.strictEqual(matchAfter.syllabus, 'Modules 1-3: TCP/IP Packet Capture, NGFW Rules, and Defense');
  } finally {
    if (createdExamId) {
      await db.query('DELETE FROM examinations WHERE id = $1', [createdExamId]);
    }
  }
});
