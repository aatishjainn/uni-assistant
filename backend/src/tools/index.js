// The "tools" the chatbot may use. Each tool:
//  - lists the roles allowed to use it (checked by the backend, never by the AI)
//  - personal tools only read data belonging to the signed-in user (ctx.user.id comes from the verified token)
//  - public tools return approved, university-wide records anyone may ask about
const db = require('../db');
const records = require('../services/records');
const faculty = require('../services/faculty');
const hod = require('../services/hod');
const { DAY_NAMES } = require('../services/time');
const campus = require('../services/campus');

const hm = (t) => String(t).slice(0, 5);
const slot = (r) => ({
  day: DAY_NAMES[r.day_of_week], start: hm(r.start_time), end: hm(r.end_time), subject: r.subject_name,
  ...(r.teacher ? { teacher: r.teacher } : {}),
  room: r.room_number, floor: r.floor_number, building: r.building_name,
});

function pickDay(rows, day, now) {
  if (!day || day === 'week') return { label: 'full week', rows };
  let dow;
  if (day === 'today') dow = now.dow;
  else if (day === 'tomorrow') dow = (now.dow % 7) + 1;
  else dow = DAY_NAMES.map((d) => d.toLowerCase()).indexOf(day);
  if (dow < 1) return { label: 'full week', rows };
  return { label: DAY_NAMES[dow], rows: rows.filter((r) => r.day_of_week === dow) };
}

const ALL_ROLES = ['student', 'teacher', 'hod', 'admin', 'applicant', 'visitor'];
const knownPlaces = (graph, role) => campus.searchPlaces(graph, '', { role, limit: 30 }).map((m) => `${m.place.name} (${m.place.building}, ${m.place.floor_label})`);

const registry = {
  // ---------------- personal records (own data only) ----------------
  student_attendance: {
    kind: 'personal', personal: true, roles: ['student'],
    description: "The signed-in student's own attendance percentage, overall or per subject.",
    run: async ({ user }) => records.getAttendance(user.id),
  },
  student_timetable: {
    kind: 'personal', personal: true, roles: ['student'],
    description: "The signed-in student's own class timetable (today, tomorrow, a weekday or the whole week).",
    run: async ({ user, now }, { day }) => {
      const { label, rows } = pickDay(await records.getStudentTimetable(user.id), day, now);
      return { requested: label, today_is: DAY_NAMES[now.dow], classes: rows.map(slot) };
    },
  },
  student_next_class: {
    kind: 'personal', personal: true, roles: ['student'],
    description: "The signed-in student's next class and where that classroom is (room, floor, building).",
    run: async ({ user, now }) => {
      const rows = await records.getStudentTimetable(user.id);
      const upcoming = rows.find((r) => r.day_of_week > now.dow || (r.day_of_week === now.dow && hm(r.start_time) > now.time));
      const next = upcoming || rows[0] || null;   // wrap to next week's first class
      const place = next ? await campus.nodeForClassroom(next.classroom_id) : null;
      return { now: `${DAY_NAMES[now.dow]} ${now.time}`, next_class: next ? slot(next) : null,
        ...(place ? { _ui: { map: { to: place.id } } } : {}) };
    },
  },
  student_next_exam: {
    kind: 'personal', personal: true, roles: ['student'],
    description: "The signed-in student's upcoming examinations and assignments (dates, times, rooms, teacher, and syllabus if set).",
    run: async ({ user, now }) => ({ today: now.date, upcoming_exams: await records.getUpcomingExams(user.id, now.date) }),
  },
  student_exam_syllabus: {
    kind: 'personal', personal: true, roles: ['student'],
    description: "Get the syllabus for a SPECIFIC scheduled exam, test, or assignment of the signed-in student (ONLY use when the user mentions an exam, test, unit test, mid-sem, end-sem, internal, or assignment—NOT for the overall course/subject syllabus, which is in search_documents). If the teacher has not set that exam's syllabus yet, returns the teacher's name so you can tell the student to ask that teacher.",
    run: async ({ user, now }, { subject, message }) =>
      records.getExamSyllabus(user.id, subject || message || null, now.date),
  },
  student_marks: {
    kind: 'personal', personal: true, roles: ['student'],
    description: "The signed-in student's own exam marks and results.",
    run: async ({ user }) => ({ results: await records.getMarks(user.id) }),
  },
  student_subjects: {
    kind: 'personal', personal: true, roles: ['student'],
    description: "Subjects included in the signed-in student's current semester.",
    run: async ({ user }) => {
      const rows = await records.getSemesterSubjects(user.id);
      return { course: rows[0]?.course_name || null, semester: rows[0]?.semester || null, subjects: rows.map((r) => ({ code: r.subject_code, name: r.subject_name })) };
    },
  },
  teacher_timetable: {
    kind: 'personal', personal: true, roles: ['teacher'],
    description: "The signed-in teacher's own teaching timetable and classrooms.",
    run: async ({ user, now }, { day }) => {
      const { label, rows } = pickDay(await records.getFacultyTimetable(user.id), day, now);
      return { requested: label, today_is: DAY_NAMES[now.dow], classes: rows.map(slot) };
    },
  },
  teacher_subjects: {
    kind: 'personal', personal: true, roles: ['teacher'],
    description: 'Subjects assigned to the signed-in teacher.',
    run: async ({ user }) => ({ subjects: await records.getFacultySubjects(user.id) }),
  },
  teacher_next_class: {
    kind: 'personal', personal: true, roles: ['teacher'],
    description: "The signed-in teacher's next class/lecture and where that classroom is (room, floor, building).",
    run: async ({ user, now }) => {
      const rows = await records.getFacultyTimetable(user.id);
      const upcoming = rows.find((r) => r.day_of_week > now.dow || (r.day_of_week === now.dow && hm(r.start_time) > now.time));
      const next = upcoming || rows[0] || null;
      const place = next && next.classroom_id ? await campus.nodeForClassroom(next.classroom_id) : null;
      return { now: `${DAY_NAMES[now.dow]} ${now.time}`, next_class: next ? slot(next) : null,
        ...(place ? { _ui: { map: { to: place.id } } } : {}) };
    },
  },
  teacher_grading_tasks: {
    kind: 'personal', personal: true, roles: ['teacher'],
    description: "Assigned exam grading tasks and marks-entry progress only for the signed-in teacher (does not include weekly attendance).",
    run: async ({ user }) => {
      const res = await faculty.getGradingTasks(user.id);
      return { pending_count: res.pending_count, exams: res.exams };
    },
  },
  teacher_weekly_attendance: {
    kind: 'personal', personal: true, roles: ['teacher'],
    description: "Current week attendance sheet submission status (submitted vs. missing subjects) for the signed-in teacher.",
    run: async ({ user }) => {
      const res = await faculty.getAttendanceSheets(user.id);
      return { week_start: res.week_start, missing_count: res.missing_count, sheets: res.sheets };
    },
  },
  teacher_pending_tasks: {
    kind: 'personal', personal: true, roles: ['teacher'],
    description: "All pending tasks for the signed-in teacher: BOTH pending exam grading tasks (marks not entered) AND missing weekly attendance sheets for the current week. Use for general questions like 'what tasks do I have' or 'what do I need to do'.",
    run: async ({ user }) => {
      const [grading, attendance] = await Promise.all([
        faculty.getGradingTasks(user.id),
        faculty.getAttendanceSheets(user.id),
      ]);
      const pendingExams = grading.exams
        .filter((e) => !e.is_completed)
        .map((e) => ({
          task_type: 'exam_grading',
          subject_code: e.subject_code,
          subject_name: e.subject_name,
          course_name: e.course_name,
          semester: e.semester,
          exam_type: e.exam_type,
          exam_date: e.exam_date,
          start_time: e.start_time,
          end_time: e.end_time,
          room_number: e.room_number,
          marks_entered: e.marks_entered,
          enrolled_students: e.enrolled_students,
        }));
      const missingAttendance = attendance.sheets
        .filter((s) => !s.is_submitted)
        .map((s) => ({
          task_type: 'weekly_attendance',
          subject_code: s.subject_code,
          subject_name: s.subject_name,
          course_name: s.course_name,
          semester: s.semester,
          week_start: attendance.week_start,
          week_end: attendance.week_end,
          enrolled_students: s.enrolled_students,
          status: 'Missing weekly attendance CSV',
        }));
      return {
        total_pending_tasks: pendingExams.length + missingAttendance.length,
        pending_grading_count: pendingExams.length,
        pending_grading_exams: pendingExams,
        missing_weekly_attendance_count: missingAttendance.length,
        week_start: attendance.week_start,
        missing_weekly_attendance_subjects: missingAttendance,
      };
    },
  },
  teacher_student_record: {
    kind: 'teacher_student_records', personal: true, allowsStudentLookup: true, roles: ['teacher'],
    description: "Look up a specific student's attendance percentage and exam marks (by full name or roll number), strictly scoped to subjects taught or exams graded by the signed-in teacher.",
    run: async ({ user }, { student, subject_code, message }) =>
      faculty.getScopedStudentRecord(user.id, student || message, subject_code || null),
  },
  applicant_application_status: {
    kind: 'personal', personal: true, roles: ['applicant'],
    description: "The signed-in applicant's own submitted admission applications, review status (pending, under review, approved, rejected), and admin remarks.",
    run: async ({ user }) => {
      const { rows } = await db.query(
        `SELECT app.application_number, c.course_name, d.department_name,
                app.status, app.admin_remarks,
                to_char(app.created_at, 'YYYY-MM-DD') AS submitted_on,
                to_char(app.reviewed_at, 'YYYY-MM-DD') AS reviewed_on
           FROM admission_applications app
           JOIN courses c ON c.id = app.course_id
           JOIN departments d ON d.id = c.department_id
          WHERE app.applicant_user_id = $1
          ORDER BY app.created_at DESC`,
        [user.id]
      );
      return { applications: rows };
    },
  },

  // ---------------- HOD department tools (head of department role only) ----------------
  hod_department_overview: {
    kind: 'department_records', personal: true, roles: ['hod'],
    description: "Overview of the signed-in HOD's own department: faculty count, student count, courses count, subjects count, upcoming exams, and total pending activities count.",
    run: async ({ user }) => hod.getDepartmentOverview(user.id),
  },
  hod_faculty_and_subjects: {
    kind: 'department_records', personal: true, roles: ['hod'],
    description: "Faculty members in the signed-in HOD's department, their employee numbers, workload, and assigned subjects.",
    run: async ({ user }) => hod.getDepartmentFaculty(user.id),
  },
  hod_courses_offered: {
    kind: 'department_records', personal: true, roles: ['hod'],
    description: "Courses and curriculum subjects offered by the signed-in HOD's department, including student enrollment numbers and assigned teachers.",
    run: async ({ user }) => hod.getDepartmentCourses(user.id),
  },
  hod_schedule_and_exams: {
    kind: 'department_records', personal: true, roles: ['hod'],
    description: "Weekly timetable schedule and examination dates/classrooms for courses and subjects in the signed-in HOD's department.",
    run: async ({ user }) => hod.getDepartmentScheduleAndExams(user.id),
  },
  hod_pending_activities: {
    kind: 'department_records', personal: true, roles: ['hod'],
    description: "Pending tasks in the signed-in HOD's department: examinations without assigned classrooms, completed exams missing marks entry, unassigned subjects, subjects without weekly timetable slots, and subjects missing this week's attendance sheet.",
    run: async ({ user }) => hod.getDepartmentPendingActivities(user.id),
  },
  hod_department_analytics: {
    kind: 'department_records', personal: true, roles: ['hod'],
    description: "Department-level aggregate analytics only: overall attendance %, subject attendance %, exam pass rates and grade distributions, and faculty teaching hours.",
    run: async ({ user }) => hod.getDepartmentAnalytics(user.id),
  },
  hod_department_notices: {
    kind: 'department_records', personal: true, roles: ['hod'],
    description: "Internal department notices and announcements published for the signed-in HOD's department.",
    run: async ({ user }) => hod.getDepartmentNotices(user.id),
  },
  hod_student_record: {
    kind: 'department_people', personal: true, allowsDepartmentPeopleLookup: true, roles: ['hod'],
    description: "Look up a specific student in the signed-in HOD's department (by full name or roll number): overall and subject-wise attendance plus exam marks.",
    run: async ({ user }, { student, message }) => hod.getScopedStudentDetail(user.id, student || message),
  },
  hod_faculty_detail: {
    kind: 'department_people', personal: true, allowsDepartmentPeopleLookup: true, roles: ['hod'],
    description: "Look up a specific faculty member/teacher in the signed-in HOD's department (by full name or employee number): assigned subjects, weekly teaching timetable, grading tasks, and weekly attendance sheet status.",
    run: async ({ user }, { teacher, message }) => hod.getScopedFacultyDetail(user.id, teacher || message),
  },

  // ---------------- public university records (approved data; every role) ----------------
  admission_info: {
    kind: 'public_records', personal: false, roles: ALL_ROLES,
    description: "Official admission records and the admission process of THIS university: how to get admission or apply (including online), courses open for admission, eligibility, admission fee, last date/deadline, required documents, scholarships, admission office contact.",
    run: async ({ now }) => ({ today: now.date, admissions: await records.getAdmissions() }),
  },
  department_info: {
    kind: 'public_records', personal: false, roles: ALL_ROLES,
    description: 'Departments, who the Head of Department (HOD) is, and which courses each department offers.',
    run: async () => ({ departments: await records.getDepartments() }),
  },
  university_notices: {
    kind: 'public_records', personal: false, roles: ALL_ROLES,
    description: 'Latest published university notices and announcements.',
    run: async ({ now }) => ({ today: now.date, notices: await records.getNotices() }),
  },
  campus_location: {
    kind: 'public_records', personal: false, roles: ALL_ROLES,
    description: 'Where a room, lab, classroom, office, hall, library or other campus facility is (building and floor) and how to reach it from the main gate. Use for "where is ...".',
    run: async ({ user }, { place, message }) => {
      const graph = await campus.loadGraph();
      const hit = campus.resolvePlace(graph, place || message, user.role);
      if (!hit) return { found: false, searched_for: place || null, known_places: knownPlaces(graph, user.role) };
      const gate = campus.gateNode(graph);
      const r = gate && gate.id !== hit.best.id ? await campus.route(gate.id, hit.best.id, { role: user.role }) : null;
      const describePlace = (p) => ({ name: p.name, type: p.type, building: p.building, floor: p.floor_label });
      return {
        found: true, ambiguous: hit.ambiguous, best_match: describePlace(hit.best),
        other_possible_matches: hit.alternatives.map(describePlace),
        route_from_main_gate: r && !r.error ? { distance_m: r.distance_m, minutes: r.minutes, steps: r.steps.map((s) => s.text) } : null,
        note: 'A visual route and floor plan are available on the Campus map.',
        _ui: { map: { to: hit.best.id } },
      };
    },
  },
  campus_route: {
    kind: 'public_records', personal: false, roles: ALL_ROLES,
    description: 'Walking directions between two places on campus ("how do I get from the library to Room 201", "directions to the examination department"), including step-free routes.',
    run: async ({ user }, params) => {
      const { place, from_place, message } = params;
      const graph = await campus.loadGraph();
      const to = campus.resolvePlace(graph, place || message, user.role);
      if (!to) return { found: false, missing: 'destination', searched_for: place || null, known_places: knownPlaces(graph, user.role) };
      let from, assumedStart = false;
      if (from_place) {
        const f = campus.resolvePlace(graph, from_place, user.role);
        if (!f) return { found: false, missing: 'starting point', searched_for: from_place, known_places: knownPlaces(graph, user.role) };
        from = f.best;
      } else {
        const gate = campus.gateNode(graph);
        if (!gate) return { found: false, reason: 'No starting point is available' };
        from = campus.publicNode(gate);
        assumedStart = true;
      }
      const accessible = params.step_free === true || /wheelchair|step[- ]free|accessible|elevator|lift only|without stairs/i.test(message || '');
      const r = await campus.route(from.id, to.best.id, { role: user.role, accessible });
      if (r.error) return { found: false, reason: r.error === 'no_route' ? 'No walkable route is stored for these two places' : 'Place not found' };
      const brief = (p) => ({ name: p.name, building: p.building, floor: p.floor_label });
      return {
        found: true, start: brief(from), destination: brief(to.best), assumed_start_is_main_gate: assumedStart, step_free_route: accessible,
        ambiguous_destination: to.ambiguous, other_possible_destinations: to.alternatives.map(brief),
        distance_m: r.distance_m, minutes: r.minutes, steps: r.steps.map((s) => s.text),
        _ui: { map: { from: from.id, to: to.best.id, accessible } },
      };
    },
  },
};

// Intents that are not database tools
const META = {
  general_education: "General education or study question that needs no university records (concepts, MCQs, project ideas, explanations). NOT for questions about this university's own admissions, fees, rooms, rules or schedules.",
  university_info: 'Questions answered from approved university documents: overall course/subject syllabus, examination procedures, hostel, library, transport, placements, policies, grievances, certificates, events, academic calendar. (For a specific scheduled exam, test, or assignment syllabus, use student_exam_syllabus.)',
  agent_task: "A request that needs several pieces of information or steps combined: a comparison, a plan, or an analysis across the user's records and university information (for example 'what is my attendance and where is my next class', 'which subjects am I at risk in and when are those exams', 'plan my day').",
  unclear: 'The message is unclear, off-topic or does not match any other intent.',
};

const catalog = () => [
  ...Object.entries(registry).map(([name, t]) => ({ name, description: t.description })),
  ...Object.entries(META).map(([name, description]) => ({ name, description })),
];

module.exports = { registry, META, catalog };
