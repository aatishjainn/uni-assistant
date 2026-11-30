// HOD Department Services
// Strict data isolation: EVERY function resolves the HOD's department first via hod_user_id = userId.
// A Computer Science HOD can NEVER see Management data, and the reverse.
// Analytics functions return AGGREGATES ONLY (counts, averages, rates) — never individual student records.

const db = require('../db');
const audit = require('../audit');
const config = require('../config');
const { DAY_NAMES, addDays, getCurrentWeekStart, SHORT_DAY_NAMES } = require('./time');

async function getHodDepartment(userId) {
  const { rows } = await db.query(
    'SELECT id, department_name, hod_user_id FROM departments WHERE hod_user_id = $1',
    [userId]
  );
  if (!rows[0]) {
    const err = new Error('You are not assigned as Head of Department for any department.');
    err.status = 403;
    throw err;
  }
  return rows[0];
}

async function getDepartmentOverview(userId) {
  const dept = await getHodDepartment(userId);
  const deptId = dept.id;

  const [facultyRes, studentsRes, coursesRes, subjectsRes, examsRes, pendingRes] = await Promise.all([
    db.query('SELECT count(*)::int AS count FROM faculty WHERE department_id = $1', [deptId]),
    db.query('SELECT count(*)::int AS count FROM students WHERE department_id = $1', [deptId]),
    db.query('SELECT count(*)::int AS count FROM courses WHERE department_id = $1', [deptId]),
    db.query(
      `SELECT count(DISTINCT sub.id)::int AS count
         FROM subjects sub
         JOIN courses c ON c.id = sub.course_id
        WHERE c.department_id = $1`,
      [deptId]
    ),
    db.query(
      `SELECT count(*)::int AS count
         FROM examinations e
         JOIN subjects sub ON sub.id = e.subject_id
         JOIN courses c ON c.id = sub.course_id
        WHERE c.department_id = $1 AND e.exam_date >= CURRENT_DATE`,
      [deptId]
    ),
    getDepartmentPendingActivities(userId),
  ]);

  return {
    department: {
      id: dept.id,
      name: dept.department_name,
    },
    counts: {
      faculty: facultyRes.rows[0]?.count || 0,
      students: studentsRes.rows[0]?.count || 0,
      courses: coursesRes.rows[0]?.count || 0,
      subjects: subjectsRes.rows[0]?.count || 0,
      upcoming_exams: examsRes.rows[0]?.count || 0,
      pending_activities: pendingRes?.total_pending_count || 0,
    },
  };
}

async function getDepartmentFaculty(userId) {
  const dept = await getHodDepartment(userId);
  const { rows } = await db.query(
    `SELECT f.id, f.employee_number, u.full_name, u.email, u.is_active,
            COUNT(t.id)::int AS weekly_classes,
            COALESCE(
              json_agg(
                json_build_object(
                  'subject_code', sub.subject_code,
                  'subject_name', sub.subject_name,
                  'course_name', c.course_name,
                  'semester', sub.semester,
                  'academic_year', fs.academic_year
                ) ORDER BY sub.subject_code
              ) FILTER (WHERE sub.id IS NOT NULL),
              '[]'
            ) AS subjects
       FROM faculty f
       JOIN users u ON u.id = f.user_id
       LEFT JOIN faculty_subjects fs ON fs.faculty_id = f.id
       LEFT JOIN subjects sub ON sub.id = fs.subject_id
       LEFT JOIN courses c ON c.id = sub.course_id
       LEFT JOIN timetables t ON t.faculty_id = f.id
      WHERE f.department_id = $1
      GROUP BY f.id, f.employee_number, u.full_name, u.email, u.is_active
      ORDER BY u.full_name`,
    [dept.id]
  );

  return {
    department: dept.department_name,
    faculty: rows,
  };
}

async function getDepartmentCourses(userId) {
  const dept = await getHodDepartment(userId);

  const coursesRes = await db.query(
    `SELECT c.id, c.course_name, c.duration_years,
            COUNT(DISTINCT s.id)::int AS student_count,
            COUNT(DISTINCT sub.id)::int AS subject_count
       FROM courses c
       LEFT JOIN students s ON s.course_id = c.id
       LEFT JOIN subjects sub ON sub.course_id = c.id
      WHERE c.department_id = $1
      GROUP BY c.id, c.course_name, c.duration_years
      ORDER BY c.course_name`,
    [dept.id]
  );

  const subjectsRes = await db.query(
    `SELECT sub.id, sub.subject_code, sub.subject_name, sub.semester,
            c.id AS course_id, c.course_name,
            u.full_name AS assigned_faculty,
            f.employee_number AS faculty_employee_number
       FROM subjects sub
       JOIN courses c ON c.id = sub.course_id
       LEFT JOIN faculty_subjects fs ON fs.subject_id = sub.id
       LEFT JOIN faculty f ON f.id = fs.faculty_id
       LEFT JOIN users u ON u.id = f.user_id
      WHERE c.department_id = $1
      ORDER BY c.course_name, sub.semester, sub.subject_code`,
    [dept.id]
  );

  return {
    department: dept.department_name,
    courses: coursesRes.rows,
    subjects: subjectsRes.rows,
  };
}

async function getDepartmentScheduleAndExams(userId) {
  const dept = await getHodDepartment(userId);

  const [timetableRes, examsRes] = await Promise.all([
    db.query(
      `SELECT t.id, t.day_of_week,
              to_char(t.start_time, 'HH24:MI') AS start_time,
              to_char(t.end_time, 'HH24:MI') AS end_time,
              sub.subject_code, sub.subject_name, c.course_name, sub.semester,
              u.full_name AS teacher_name,
              cr.room_number, cr.floor_number, b.building_name
         FROM timetables t
         JOIN subjects sub ON sub.id = t.subject_id
         JOIN courses c ON c.id = sub.course_id
         JOIN faculty f ON f.id = t.faculty_id
         JOIN users u ON u.id = f.user_id
         JOIN classrooms cr ON cr.id = t.classroom_id
         JOIN buildings b ON b.id = cr.building_id
        WHERE c.department_id = $1
        ORDER BY t.day_of_week, t.start_time`,
      [dept.id]
    ),
    db.query(
      `SELECT e.id, sub.subject_code, sub.subject_name, c.course_name, sub.semester, e.exam_type,
              COALESCE(e.exam_category, 'exam') AS exam_category,
              e.syllabus,
              to_char(e.syllabus_updated_at, 'YYYY-MM-DD HH24:MI') AS syllabus_updated_at,
              to_char(e.exam_date, 'YYYY-MM-DD') AS exam_date,
              to_char(e.start_time, 'HH24:MI') AS start_time,
              to_char(e.end_time, 'HH24:MI') AS end_time,
              cr.room_number, b.building_name,
              CASE
                WHEN e.classroom_id IS NULL
                 AND COALESCE(e.exam_category, 'exam') <> 'assignment'
                 AND LOWER(e.exam_type) NOT LIKE '%assignment%'
                THEN TRUE ELSE FALSE
              END AS missing_room,
              e.grading_faculty_id,
              gfu.full_name AS grading_faculty_name,
              gf.employee_number AS grading_faculty_employee_number,
              to_char(e.grading_assigned_at, 'YYYY-MM-DD') AS grading_assigned_at,
              (SELECT COUNT(*)::int FROM student_marks m WHERE m.examination_id = e.id) AS marks_entered,
              (SELECT COUNT(DISTINCT en.student_id)::int FROM student_enrollments en WHERE en.subject_id = sub.id) AS total_enrolled
         FROM examinations e
         JOIN subjects sub ON sub.id = e.subject_id
         JOIN courses c ON c.id = sub.course_id
         LEFT JOIN classrooms cr ON cr.id = e.classroom_id
         LEFT JOIN buildings b ON b.id = cr.building_id
         LEFT JOIN faculty gf ON gf.id = e.grading_faculty_id
         LEFT JOIN users gfu ON gfu.id = gf.user_id
        WHERE c.department_id = $1
        ORDER BY e.exam_date DESC, e.start_time`,
      [dept.id]
    ),
  ]);

  return {
    department: dept.department_name,
    timetable: timetableRes.rows,
    examinations: examsRes.rows,
  };
}

async function getDepartmentPendingActivities(userId) {
  const dept = await getHodDepartment(userId);

  // 1. Exams without assigned classrooms (assignments do not require rooms)
  const examsWithoutRoomsRes = await db.query(
    `SELECT e.id, sub.subject_code, sub.subject_name, c.course_name, e.exam_type,
            COALESCE(e.exam_category, 'exam') AS exam_category,
            to_char(e.exam_date, 'YYYY-MM-DD') AS exam_date,
            to_char(e.start_time, 'HH24:MI') AS start_time,
            to_char(e.end_time, 'HH24:MI') AS end_time
       FROM examinations e
       JOIN subjects sub ON sub.id = e.subject_id
       JOIN courses c ON c.id = sub.course_id
      WHERE c.department_id = $1
        AND e.classroom_id IS NULL
        AND COALESCE(e.exam_category, 'exam') <> 'assignment'
        AND LOWER(e.exam_type) NOT LIKE '%assignment%'
      ORDER BY e.exam_date ASC`,
    [dept.id]
  );

  // 2. Completed examinations missing marks entry
  const marksMissingRes = await db.query(
    `SELECT e.id, sub.id AS subject_id, sub.subject_code, sub.subject_name, c.course_name, sub.semester, e.exam_type,
            to_char(e.exam_date, 'YYYY-MM-DD') AS exam_date,
            to_char(e.start_time, 'HH24:MI') AS start_time,
            to_char(e.end_time, 'HH24:MI') AS end_time,
            cr.room_number, b.building_name,
            e.grading_faculty_id,
            gfu.full_name AS grading_faculty_name,
            gf.employee_number AS grading_faculty_employee_number,
            to_char(e.grading_assigned_at, 'YYYY-MM-DD') AS grading_assigned_at,
            (SELECT fs.faculty_id FROM faculty_subjects fs WHERE fs.subject_id = sub.id LIMIT 1) AS default_faculty_id,
            (SELECT COUNT(DISTINCT en.student_id)::int FROM student_enrollments en WHERE en.subject_id = sub.id) AS enrolled_students,
            (SELECT COUNT(*)::int FROM student_marks m WHERE m.examination_id = e.id) AS marks_entered
       FROM examinations e
       JOIN subjects sub ON sub.id = e.subject_id
       JOIN courses c ON c.id = sub.course_id
       LEFT JOIN classrooms cr ON cr.id = e.classroom_id
       LEFT JOIN buildings b ON b.id = cr.building_id
       LEFT JOIN faculty gf ON gf.id = e.grading_faculty_id
       LEFT JOIN users gfu ON gfu.id = gf.user_id
      WHERE c.department_id = $1
        AND e.exam_date <= CURRENT_DATE
        AND (SELECT COUNT(*)::int FROM student_marks m WHERE m.examination_id = e.id) <
            (SELECT COUNT(DISTINCT en.student_id)::int FROM student_enrollments en WHERE en.subject_id = sub.id)
      ORDER BY e.exam_date ASC`,
    [dept.id]
  );

  // 3. Subjects without assigned faculty
  const unassignedSubjectsRes = await db.query(
    `SELECT sub.id, sub.subject_code, sub.subject_name, c.course_name, sub.semester
       FROM subjects sub
       JOIN courses c ON c.id = sub.course_id
       LEFT JOIN faculty_subjects fs ON fs.subject_id = sub.id
      WHERE c.department_id = $1 AND fs.id IS NULL
      ORDER BY c.course_name, sub.semester, sub.subject_code`,
    [dept.id]
  );

  // 4. Classes missing weekly attendance for the current week
  const currentWeekStart = getCurrentWeekStart(config.tz);
  const currentWeekEnd = addDays(currentWeekStart, 6);
  const missingAttendanceRes = await db.query(
    `SELECT DISTINCT ON (sub.id)
            sub.id AS subject_id, sub.subject_code, sub.subject_name, c.course_name, sub.semester,
            f.id AS faculty_id, u.full_name AS faculty_name, f.employee_number AS faculty_employee_number,
            u.email AS faculty_email,
            (SELECT COUNT(DISTINCT en.student_id)::int FROM student_enrollments en WHERE en.subject_id = sub.id) AS enrolled_students,
            COALESCE(
              (SELECT array_agg(DISTINCT t.day_of_week ORDER BY t.day_of_week)
                 FROM timetables t
                WHERE t.subject_id = sub.id AND t.faculty_id = f.id),
              '{}'
            ) AS timetable_days,
            (
              EXISTS (
                SELECT 1 FROM faculty_notifications fn
                 WHERE fn.subject_id = sub.id
                   AND fn.faculty_id = f.id
                   AND fn.notification_type = 'attendance_reminder'
                   AND fn.week_start = $2::date
              )
              OR EXISTS (
                SELECT 1 FROM audit_logs al
                 WHERE al.action = 'hod_attendance_reminder'
                   AND al.entity_id = sub.id
                   AND al.details->>'week_start' = $2::text
              )
            ) AS reminded
       FROM subjects sub
       JOIN courses c ON c.id = sub.course_id
       JOIN faculty_subjects fs ON sub.id = fs.subject_id
       JOIN faculty f ON f.id = fs.faculty_id
       JOIN users u ON u.id = f.user_id
      WHERE c.department_id = $1
        AND u.is_active = TRUE
        AND EXISTS (SELECT 1 FROM student_enrollments en WHERE en.subject_id = sub.id)
        AND NOT EXISTS (
          SELECT 1 FROM weekly_attendance_submissions was
           WHERE was.subject_id = sub.id AND was.week_start = $2::date
        )
        AND NOT EXISTS (
          SELECT 1 FROM attendance a
           WHERE a.subject_id = sub.id AND a.class_date BETWEEN $2::date AND $3::date
        )
      ORDER BY sub.id, sub.subject_code`,
    [dept.id, currentWeekStart, currentWeekEnd]
  );

  const missingAttendance = (missingAttendanceRes.rows || []).map((r) => ({
    subject_id: r.subject_id,
    subject_code: r.subject_code,
    subject_name: r.subject_name,
    course_name: r.course_name,
    semester: r.semester,
    faculty_id: r.faculty_id,
    faculty_name: r.faculty_name,
    faculty_employee_number: r.faculty_employee_number,
    faculty_email: r.faculty_email,
    enrolled_students: r.enrolled_students,
    week_start: currentWeekStart,
    week_end: currentWeekEnd,
    scheduled_days: (r.timetable_days || []).map((d) => SHORT_DAY_NAMES[d]).filter(Boolean),
    reminded: Boolean(r.reminded),
  }));

  // 5. Subjects without weekly timetable slots
  const unscheduledSubjectsRes = await db.query(
    `SELECT DISTINCT ON (sub.id)
            sub.id, sub.subject_code, sub.subject_name, c.course_name, sub.semester,
            f.id AS faculty_id, u.full_name AS faculty_name, f.employee_number AS faculty_employee_number
       FROM subjects sub
       JOIN courses c ON c.id = sub.course_id
       LEFT JOIN faculty_subjects fs ON sub.id = fs.subject_id
       LEFT JOIN faculty f ON f.id = fs.faculty_id
       LEFT JOIN users u ON u.id = f.user_id
      WHERE c.department_id = $1
        AND NOT EXISTS (SELECT 1 FROM timetables t WHERE t.subject_id = sub.id)
      ORDER BY sub.id, sub.subject_code`,
    [dept.id]
  );

  const unscheduledSubjects = unscheduledSubjectsRes.rows || [];

  const total =
    (examsWithoutRoomsRes.rows?.length || 0) +
    (marksMissingRes.rows?.length || 0) +
    (unassignedSubjectsRes.rows?.length || 0) +
    missingAttendance.length +
    unscheduledSubjects.length;

  return {
    department: dept.department_name,
    total_pending_count: total,
    exams_without_rooms: examsWithoutRoomsRes.rows || [],
    marks_not_entered: marksMissingRes.rows || [],
    unassigned_subjects: unassignedSubjectsRes.rows || [],
    missing_attendance: missingAttendance,
    unscheduled_subjects: unscheduledSubjects,
  };
}

async function getDepartmentAnalytics(userId) {
  const dept = await getHodDepartment(userId);

  // AGGREGATES ONLY: never expose individual student grades or names.
  const [overallAttendance, subjectAttendance, examPerformance, facultyWorkload, studentDistribution] = await Promise.all([
    // Department overall attendance rate
    db.query(
      `SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE a.status = 'present') / NULLIF(COUNT(*), 0), 1) AS overall_attendance_pct,
              COUNT(*)::int AS total_attendance_records,
              COUNT(*) FILTER (WHERE a.status = 'present')::int AS present_records,
              COUNT(*) FILTER (WHERE a.status = 'absent')::int AS absent_records,
              COUNT(*) FILTER (WHERE a.status = 'leave')::int AS leave_records
         FROM attendance a
         JOIN subjects sub ON sub.id = a.subject_id
         JOIN courses c ON c.id = sub.course_id
        WHERE c.department_id = $1`,
      [dept.id]
    ),

    // Subject-wise aggregate attendance
    db.query(
      `SELECT sub.subject_code, sub.subject_name, c.course_name, sub.semester,
              COUNT(*)::int AS total_sessions,
              ROUND(100.0 * COUNT(*) FILTER (WHERE a.status = 'present') / NULLIF(COUNT(*), 0), 1) AS attendance_pct
         FROM attendance a
         JOIN subjects sub ON sub.id = a.subject_id
         JOIN courses c ON c.id = sub.course_id
        WHERE c.department_id = $1
        GROUP BY sub.id, sub.subject_code, sub.subject_name, c.course_name, sub.semester
        ORDER BY attendance_pct ASC`,
      [dept.id]
    ),

    // Exam performance summaries (aggregates only)
    db.query(
      `SELECT sub.subject_code, sub.subject_name, e.exam_type,
              to_char(e.exam_date, 'YYYY-MM-DD') AS exam_date,
              COUNT(m.id)::int AS students_graded,
              ROUND(AVG(m.marks_obtained), 1) AS average_marks,
              ROUND(MIN(m.marks_obtained), 1) AS lowest_marks,
              ROUND(MAX(m.marks_obtained), 1) AS highest_marks,
              ROUND(100.0 * COUNT(*) FILTER (WHERE m.marks_obtained >= 50.0) / NULLIF(COUNT(m.id), 0), 1) AS pass_percentage
         FROM examinations e
         JOIN subjects sub ON sub.id = e.subject_id
         JOIN courses c ON c.id = sub.course_id
         LEFT JOIN student_marks m ON m.examination_id = e.id
        WHERE c.department_id = $1 AND e.exam_date <= CURRENT_DATE
        GROUP BY e.id, sub.subject_code, sub.subject_name, e.exam_type, e.exam_date
        ORDER BY e.exam_date DESC`,
      [dept.id]
    ),

    // Faculty workload distribution
    db.query(
      `SELECT u.full_name, f.employee_number,
              COUNT(DISTINCT fs.subject_id)::int AS subjects_count,
              COUNT(t.id)::int AS weekly_classes
         FROM faculty f
         JOIN users u ON u.id = f.user_id
         LEFT JOIN faculty_subjects fs ON fs.faculty_id = f.id
         LEFT JOIN timetables t ON t.faculty_id = f.id
        WHERE f.department_id = $1
        GROUP BY f.id, u.full_name, f.employee_number
        ORDER BY weekly_classes DESC`,
      [dept.id]
    ),

    // Student counts by course and semester
    db.query(
      `SELECT c.course_name, s.semester, COUNT(s.id)::int AS student_count
         FROM students s
         JOIN courses c ON c.id = s.course_id
        WHERE c.department_id = $1
        GROUP BY c.course_name, s.semester
        ORDER BY c.course_name, s.semester`,
      [dept.id]
    ),
  ]);

  return {
    department: dept.department_name,
    overall_attendance: overallAttendance.rows[0],
    subject_attendance: subjectAttendance.rows,
    exam_performance: examPerformance.rows,
    faculty_workload: facultyWorkload.rows,
    student_distribution: studentDistribution.rows,
  };
}

async function getDepartmentNotices(userId) {
  const dept = await getHodDepartment(userId);
  const { rows } = await db.query(
    `SELECT n.id, n.title, n.content, n.category, n.is_published,
            to_char(n.published_at, 'YYYY-MM-DD') AS published_at,
            to_char(n.published_at, 'HH24:MI') AS published_time,
            n.department_id, d.department_name,
            u.full_name AS created_by_name
       FROM notices n
       JOIN departments d ON d.id = n.department_id
       LEFT JOIN users u ON u.id = n.created_by
      WHERE n.department_id = $1
      ORDER BY n.published_at DESC NULLS FIRST, n.title`,
    [dept.id]
  );
  return {
    department: dept.department_name,
    notices: rows,
  };
}

async function createDepartmentNotice(userId, { title, content, category, is_published = false }) {
  const dept = await getHodDepartment(userId);
  const { rows } = await db.query(
    `INSERT INTO notices (title, content, category, is_published, published_at, created_by, department_id)
     VALUES ($1, $2, $3, $4, CASE WHEN $4 THEN now() ELSE NULL END, $5, $6)
     RETURNING id, title, content, category, is_published, to_char(published_at, 'YYYY-MM-DD') AS published_at`,
    [title, content, category || null, is_published, userId, dept.id]
  );
  await audit(userId, 'hod_notice_create', 'notice', rows[0].id, {
    title,
    department: dept.department_name,
    is_published,
  });
  return rows[0];
}

async function updateDepartmentNotice(userId, noticeId, { is_published }) {
  const dept = await getHodDepartment(userId);
  const { rowCount } = await db.query(
    `UPDATE notices
        SET is_published = $2,
            published_at = CASE WHEN $2 THEN COALESCE(published_at, now()) ELSE published_at END
      WHERE id = $1 AND department_id = $3`,
    [noticeId, is_published, dept.id]
  );
  if (!rowCount) {
    const err = new Error('Notice not found or does not belong to your department.');
    err.status = 404;
    throw err;
  }
  await audit(userId, 'hod_notice_update', 'notice', noticeId, { is_published });
  return { ok: true };
}

async function getDepartmentReport(userId) {
  const [overview, faculty, courses, pending, analytics, notices] = await Promise.all([
    getDepartmentOverview(userId),
    getDepartmentFaculty(userId),
    getDepartmentCourses(userId),
    getDepartmentPendingActivities(userId),
    getDepartmentAnalytics(userId),
    getDepartmentNotices(userId),
  ]);

  return {
    generated_at: new Date().toISOString(),
    overview,
    faculty: faculty.faculty,
    courses: courses.courses,
    subjects: courses.subjects,
    pending,
    analytics,
    notices: notices.notices,
  };
}

function escapeCsvCell(cell) {
  if (cell === null || cell === undefined) return '';
  const str = String(cell);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function rowToCsv(row) {
  return row.map(escapeCsvCell).join(',');
}

async function generateDepartmentReportCsv(userId) {
  const report = await getDepartmentReport(userId);
  const deptName = report.overview.department.name;
  const counts = report.overview.counts;

  const lines = [
    rowToCsv(['DEPARTMENT EXECUTIVE REPORT', deptName]),
    rowToCsv(['Generated At', report.generated_at]),
    rowToCsv([]),
    rowToCsv(['--- DEPARTMENT SUMMARY ---']),
    rowToCsv(['Metric', 'Count']),
    rowToCsv(['Faculty Members', counts.faculty]),
    rowToCsv(['Enrolled Students', counts.students]),
    rowToCsv(['Courses Offered', counts.courses]),
    rowToCsv(['Curriculum Subjects', counts.subjects]),
    rowToCsv(['Upcoming Examinations', counts.upcoming_exams]),
    rowToCsv(['Pending Action Items', counts.pending_activities]),
    rowToCsv([]),
    rowToCsv(['--- FACULTY WORKLOAD ---']),
    rowToCsv(['Employee ID', 'Faculty Name', 'Email', 'Active', 'Assigned Subjects', 'Weekly Teaching Hours']),
    ...report.faculty.map((f) =>
      rowToCsv([
        f.employee_number,
        f.full_name,
        f.email,
        f.is_active ? 'Yes' : 'No',
        (f.subjects || []).map((s) => `${s.subject_code} (${s.subject_name})`).join('; '),
        f.weekly_classes,
      ])
    ),
    rowToCsv([]),
    rowToCsv(['--- COURSES OFFERED ---']),
    rowToCsv(['Course Name', 'Duration (Years)', 'Enrolled Students', 'Total Subjects']),
    ...report.courses.map((c) =>
      rowToCsv([c.course_name, c.duration_years, c.student_count, c.subject_count])
    ),
    rowToCsv([]),
    rowToCsv(['--- SUBJECT ATTENDANCE (AGGREGATE) ---']),
    rowToCsv(['Subject Code', 'Subject Name', 'Course', 'Semester', 'Total Sessions Held', 'Attendance %']),
    ...report.analytics.subject_attendance.map((sa) =>
      rowToCsv([
        sa.subject_code,
        sa.subject_name,
        sa.course_name,
        sa.semester,
        sa.total_sessions,
        `${sa.attendance_pct ?? 'N/A'}%`,
      ])
    ),
    rowToCsv([]),
    rowToCsv(['--- EXAMINATION RESULTS (AGGREGATE) ---']),
    rowToCsv(['Subject Code', 'Subject Name', 'Exam Type', 'Exam Date', 'Students Graded', 'Average Marks', 'Min Marks', 'Max Marks', 'Pass Rate %']),
    ...report.analytics.exam_performance.map((ep) =>
      rowToCsv([
        ep.subject_code,
        ep.subject_name,
        ep.exam_type,
        ep.exam_date,
        ep.students_graded,
        ep.average_marks,
        ep.lowest_marks,
        ep.highest_marks,
        `${ep.pass_percentage ?? 'N/A'}%`,
      ])
    ),
    rowToCsv([]),
    rowToCsv(['--- PENDING ACTIVITIES ---']),
    rowToCsv(['Category', 'Item Code / Type', 'Title / Description', 'Details']),
    ...report.pending.exams_without_rooms.map((e) =>
      rowToCsv(['Exams Without Room', e.subject_code, e.exam_type, `Date: ${e.exam_date} ${e.start_time}-${e.end_time}`])
    ),
    ...report.pending.marks_not_entered.map((m) =>
      rowToCsv(['Marks Not Entered', m.subject_code, m.exam_type, `Exam Date: ${m.exam_date}, Graded: ${m.marks_entered}/${m.enrolled_students}`])
    ),
    ...report.pending.unassigned_subjects.map((u) =>
      rowToCsv(['Unassigned Subject', u.subject_code, u.subject_name, `Course: ${u.course_name}, Sem: ${u.semester}`])
    ),
    ...(report.pending.missing_attendance || []).map((ma) =>
      rowToCsv([
        'Missing Weekly Attendance',
        ma.subject_code,
        ma.subject_name,
        `Faculty: ${ma.faculty_name}, Week: ${ma.week_start} to ${ma.week_end}`,
      ])
    ),
    ...(report.pending.unscheduled_subjects || []).map((us) =>
      rowToCsv([
        'No Timetable Slot',
        us.subject_code,
        us.subject_name,
        `Course: ${us.course_name}, Sem: ${us.semester}, Faculty: ${us.faculty_name || 'Unassigned'}`,
      ])
    ),
  ];

  return lines.join('\r\n');
}

async function getClassrooms() {
  const { rows } = await db.query(
    `SELECT c.id, c.room_number, c.floor_number, c.room_type, b.building_name
       FROM classrooms c
       JOIN buildings b ON b.id = c.building_id
      ORDER BY b.building_name, c.room_number`
  );
  return rows;
}

async function assignExamClassroom(userId, examId, classroomId) {
  const dept = await getHodDepartment(userId);

  // Check if exam belongs to a course in the HOD's department
  const check = await db.query(
    `SELECT e.id, e.exam_type, COALESCE(e.exam_category, 'exam') AS exam_category, s.subject_code, s.subject_name
       FROM examinations e
       JOIN subjects s ON s.id = e.subject_id
       JOIN courses c ON c.id = s.course_id
      WHERE e.id = $1 AND c.department_id = $2`,
    [examId, dept.id]
  );

  if (!check.rows[0]) {
    const err = new Error('Examination not found in your department');
    err.status = 404;
    throw err;
  }

  const isAssignment =
    check.rows[0].exam_category === 'assignment' || /\bassignment\b/i.test(check.rows[0].exam_type || '');
  if (isAssignment && classroomId) {
    const err = new Error('Assignments do not require a classroom assignment');
    err.status = 400;
    throw err;
  }

  // If classroomId is provided, verify it exists
  if (classroomId) {
    const roomCheck = await db.query('SELECT id FROM classrooms WHERE id = $1', [classroomId]);
    if (!roomCheck.rows[0]) {
      const err = new Error('Selected classroom does not exist');
      err.status = 400;
      throw err;
    }
  }

  const { rows } = await db.query(
    `UPDATE examinations
        SET classroom_id = $1
      WHERE id = $2
     RETURNING id, exam_type, exam_category, exam_date, start_time, end_time, classroom_id`,
    [classroomId || null, examId]
  );

  await audit(userId, 'hod_assign_exam_classroom', 'examination', examId, {
    classroom_id: classroomId,
    department_id: dept.id,
  });

  return rows[0];
}

async function scheduleExamination(userId, data) {
  const dept = await getHodDepartment(userId);

  // Validate subject belongs to this department
  const subjCheck = await db.query(
    `SELECT s.id, s.subject_code, s.subject_name
       FROM subjects s
       JOIN courses c ON c.id = s.course_id
      WHERE s.id = $1 AND c.department_id = $2`,
    [data.subject_id, dept.id]
  );

  if (!subjCheck.rows[0]) {
    const err = new Error('Subject not found in your department');
    err.status = 404;
    throw err;
  }

  const examCategory =
    data.exam_category === 'assignment' || /\bassignment\b/i.test(data.exam_type || '') ? 'assignment' : 'exam';
  const classroomId = examCategory === 'assignment' ? null : (data.classroom_id || null);
  const syllabusText = typeof data.syllabus === 'string' && data.syllabus.trim() ? data.syllabus.trim() : null;

  if (classroomId) {
    const roomCheck = await db.query('SELECT id FROM classrooms WHERE id = $1', [classroomId]);
    if (!roomCheck.rows[0]) {
      const err = new Error('Selected classroom does not exist');
      err.status = 400;
      throw err;
    }
  }

  const { rows } = await db.query(
    `INSERT INTO examinations (
       subject_id, exam_type, exam_category, exam_date, start_time, end_time, classroom_id,
       syllabus, syllabus_updated_at, syllabus_updated_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CASE WHEN $8::text IS NULL THEN NULL ELSE now() END, CASE WHEN $8::text IS NULL THEN NULL ELSE $9::uuid END)
     RETURNING id, subject_id, exam_type, exam_category, exam_date, start_time, end_time, classroom_id, syllabus`,
    [
      data.subject_id,
      data.exam_type,
      examCategory,
      data.exam_date,
      data.start_time,
      data.end_time,
      classroomId,
      syllabusText,
      userId,
    ]
  );

  await audit(userId, 'hod_schedule_examination', 'examination', rows[0].id, {
    subject_id: data.subject_id,
    exam_type: data.exam_type,
    exam_category: examCategory,
    department_id: dept.id,
  });

  return rows[0];
}

async function updateExamSyllabus(userId, examId, syllabus) {
  const dept = await getHodDepartment(userId);
  const check = await db.query(
    `SELECT e.id
       FROM examinations e
       JOIN subjects s ON s.id = e.subject_id
       JOIN courses c ON c.id = s.course_id
      WHERE e.id = $1 AND c.department_id = $2`,
    [examId, dept.id]
  );
  if (!check.rows[0]) {
    const err = new Error('Examination not found in your department');
    err.status = 404;
    throw err;
  }

  const clean = typeof syllabus === 'string' && syllabus.trim() ? syllabus.trim() : null;
  const { rows } = await db.query(
    `UPDATE examinations
        SET syllabus = $1,
            syllabus_updated_at = CASE WHEN $1::text IS NULL THEN NULL ELSE now() END,
            syllabus_updated_by = CASE WHEN $1::text IS NULL THEN NULL ELSE $2::uuid END
      WHERE id = $3
     RETURNING id, exam_type, exam_category, syllabus, to_char(syllabus_updated_at, 'YYYY-MM-DD HH24:MI') AS syllabus_updated_at`,
    [clean, userId, examId]
  );
  await audit(userId, 'hod_update_exam_syllabus', 'examination', examId, {
    has_syllabus: Boolean(clean),
    department_id: dept.id,
  });
  return rows[0];
}

async function assignExamGradingFaculty(userId, examId, facultyId) {
  const dept = await getHodDepartment(userId);

  const examCheck = await db.query(
    `SELECT e.id, e.exam_type, s.subject_code, s.subject_name
       FROM examinations e
       JOIN subjects s ON s.id = e.subject_id
       JOIN courses c ON c.id = s.course_id
      WHERE e.id = $1 AND c.department_id = $2`,
    [examId, dept.id]
  );

  if (!examCheck.rows[0]) {
    const err = new Error('Examination not found in your department');
    err.status = 404;
    throw err;
  }

  let facultyRow = null;
  if (facultyId) {
    const facCheck = await db.query(
      `SELECT f.id, u.full_name, f.employee_number
         FROM faculty f
         JOIN users u ON u.id = f.user_id
        WHERE f.id = $1 AND f.department_id = $2 AND u.is_active = TRUE`,
      [facultyId, dept.id]
    );
    if (!facCheck.rows[0]) {
      const err = new Error('Selected faculty member does not belong to your department or is inactive');
      err.status = 400;
      throw err;
    }
    facultyRow = facCheck.rows[0];
  }

  const { rows } = await db.query(
    `UPDATE examinations
        SET grading_faculty_id = $1::uuid,
            grading_assigned_at = CASE WHEN $1::uuid IS NULL THEN NULL ELSE now() END,
            grading_assigned_by = $2::uuid
      WHERE id = $3
     RETURNING id, exam_type, to_char(exam_date, 'YYYY-MM-DD') AS exam_date,
               grading_faculty_id, to_char(grading_assigned_at, 'YYYY-MM-DD') AS grading_assigned_at`,
    [facultyId || null, facultyId ? userId : null, examId]
  );

  await audit(userId, 'hod_assign_exam_grading', 'examination', examId, {
    faculty_id: facultyId || null,
    faculty_name: facultyRow?.full_name || null,
    department_id: dept.id,
  });

  return {
    ...rows[0],
    grading_faculty_name: facultyRow?.full_name || null,
    grading_faculty_employee_number: facultyRow?.employee_number || null,
  };
}

async function assignSubjectFaculty(userId, subjectId, facultyId, academicYear = '2026-27') {
  const dept = await getHodDepartment(userId);

  const subjCheck = await db.query(
    `SELECT s.id, s.subject_code, s.subject_name
       FROM subjects s
       JOIN courses c ON c.id = s.course_id
      WHERE s.id = $1 AND c.department_id = $2`,
    [subjectId, dept.id]
  );

  if (!subjCheck.rows[0]) {
    const err = new Error('Subject not found in your department');
    err.status = 404;
    throw err;
  }

  const facCheck = await db.query(
    `SELECT f.id, u.full_name, f.employee_number
       FROM faculty f
       JOIN users u ON u.id = f.user_id
      WHERE f.id = $1 AND f.department_id = $2 AND u.is_active = TRUE`,
    [facultyId, dept.id]
  );

  if (!facCheck.rows[0]) {
    const err = new Error('Selected faculty member does not belong to your department or is inactive');
    err.status = 400;
    throw err;
  }

  await db.query(
    `INSERT INTO faculty_subjects (faculty_id, subject_id, academic_year)
     VALUES ($1, $2, $3)
     ON CONFLICT (faculty_id, subject_id, academic_year) DO NOTHING`,
    [facultyId, subjectId, academicYear]
  );

  await audit(userId, 'hod_assign_subject_faculty', 'subject', subjectId, {
    faculty_id: facultyId,
    faculty_name: facCheck.rows[0].full_name,
    academic_year: academicYear,
    department_id: dept.id,
  });

  return {
    subject_id: subjectId,
    faculty_id: facultyId,
    faculty_name: facCheck.rows[0].full_name,
    academic_year: academicYear,
  };
}

async function sendAttendanceReminder(userId, subjectId, weekStart) {
  const dept = await getHodDepartment(userId);

  const { rows } = await db.query(
    `SELECT sub.id, sub.subject_code, sub.subject_name,
            f.id AS faculty_id, u.full_name AS faculty_name
       FROM subjects sub
       JOIN courses c ON c.id = sub.course_id
       JOIN faculty_subjects fs ON sub.id = fs.subject_id
       JOIN faculty f ON f.id = fs.faculty_id
       JOIN users u ON u.id = f.user_id
      WHERE sub.id = $1 AND c.department_id = $2
      LIMIT 1`,
    [subjectId, dept.id]
  );

  if (!rows[0]) {
    const err = new Error('Subject or assigned faculty not found in your department');
    err.status = 404;
    throw err;
  }

  const target = rows[0];
  const title = `Weekly Attendance Reminder: ${target.subject_code} (Week of ${weekStart})`;
  const message = `${target.faculty_name}, please download the blank weekly attendance CSV and upload the filled attendance (P for Present, A for Absent) for ${target.subject_code} - ${target.subject_name} for the week starting ${weekStart}.`;

  const notifRes = await db.query(
    `INSERT INTO faculty_notifications (
       faculty_id, department_id, subject_id, notification_type, title, message, week_start, created_by
     )
     VALUES ($1, $2, $3, 'attendance_reminder', $4, $5, $6::date, $7)
     RETURNING id`,
    [target.faculty_id, dept.id, subjectId, title, message, weekStart, userId]
  );

  await audit(userId, 'hod_attendance_reminder', 'subject', subjectId, {
    notification_id: notifRes.rows[0]?.id || null,
    subject_code: target.subject_code,
    faculty_id: target.faculty_id,
    faculty_name: target.faculty_name,
    week_start: weekStart,
    department_id: dept.id,
  });

  return {
    success: true,
    notification_id: notifRes.rows[0]?.id || null,
    subject_id: subjectId,
    subject_code: target.subject_code,
    faculty_name: target.faculty_name,
    week_start: weekStart,
  };
}

async function scheduleSubjectTimetableSlot(userId, subjectId, { faculty_id, classroom_id, day_of_week, start_time, end_time }) {
  const dept = await getHodDepartment(userId);

  const subjCheck = await db.query(
    `SELECT s.id, s.subject_code, s.subject_name, s.course_id, s.semester, c.course_name
       FROM subjects s
       JOIN courses c ON c.id = s.course_id
      WHERE s.id = $1 AND c.department_id = $2`,
    [subjectId, dept.id]
  );
  if (!subjCheck.rows[0]) {
    const err = new Error('Subject not found in your department');
    err.status = 404;
    throw err;
  }
  const subj = subjCheck.rows[0];

  const facCheck = await db.query(
    `SELECT f.id, u.full_name
       FROM faculty f
       JOIN users u ON u.id = f.user_id
      WHERE f.id = $1 AND f.department_id = $2 AND u.is_active = TRUE`,
    [faculty_id, dept.id]
  );
  if (!facCheck.rows[0]) {
    const err = new Error('Selected faculty member does not belong to your department or is inactive');
    err.status = 400;
    throw err;
  }

  const roomCheck = await db.query('SELECT id, room_number FROM classrooms WHERE id = $1', [classroom_id]);
  if (!roomCheck.rows[0]) {
    const err = new Error('Selected classroom does not exist');
    err.status = 400;
    throw err;
  }

  // Clash check: same room, same faculty, OR same student batch (course + semester) overlapping on day_of_week
  const clashRes = await db.query(
    `SELECT t.id, sub.subject_code, sub.course_id, sub.semester, c.course_name,
            t.classroom_id, t.faculty_id, cr.room_number, u.full_name AS teacher_name,
            to_char(t.start_time, 'HH24:MI') AS start_time, to_char(t.end_time, 'HH24:MI') AS end_time
       FROM timetables t
       JOIN subjects sub ON sub.id = t.subject_id
       JOIN courses c ON c.id = sub.course_id
       JOIN classrooms cr ON cr.id = t.classroom_id
       JOIN faculty f ON f.id = t.faculty_id
       JOIN users u ON u.id = f.user_id
      WHERE t.day_of_week = $1
        AND t.start_time < $3::time
        AND t.end_time > $2::time
        AND (
          t.classroom_id = $4
          OR t.faculty_id = $5
          OR (sub.course_id = $6 AND sub.semester = $7)
        )
      LIMIT 1`,
    [day_of_week, start_time, end_time, classroom_id, faculty_id, subj.course_id, subj.semester]
  );
  if (clashRes.rows[0]) {
    const cl = clashRes.rows[0];
    const reasons = [];
    if (cl.classroom_id === classroom_id) reasons.push(`Room conflict (${cl.room_number})`);
    if (cl.faculty_id === faculty_id) reasons.push(`Faculty conflict (${cl.teacher_name})`);
    if (cl.course_id === subj.course_id && cl.semester === subj.semester) {
      reasons.push(`Student batch conflict (${cl.course_name} Sem ${cl.semester})`);
    }
    const dayName = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][day_of_week] || `Day ${day_of_week}`;
    const err = new Error(
      `Class clash detected (${reasons.join(', ')}): conflicts with ${cl.subject_code} on ${dayName} ${cl.start_time}-${cl.end_time} in ${cl.room_number} (${cl.teacher_name}).`
    );
    err.status = 400;
    throw err;
  }

  const { rows } = await db.query(
    `INSERT INTO timetables (subject_id, faculty_id, classroom_id, day_of_week, start_time, end_time)
     VALUES ($1, $2, $3, $4, $5::time, $6::time)
     RETURNING id, subject_id, faculty_id, classroom_id, day_of_week,
               to_char(start_time, 'HH24:MI') AS start_time,
               to_char(end_time, 'HH24:MI') AS end_time`,
    [subjectId, faculty_id, classroom_id, day_of_week, start_time, end_time]
  );

  await audit(userId, 'hod_schedule_timetable_slot', 'timetable', rows[0].id, {
    subject_id: subjectId,
    subject_code: subjCheck.rows[0].subject_code,
    faculty_id,
    classroom_id,
    day_of_week,
    start_time,
    end_time,
    department_id: dept.id,
  });

  return {
    ...rows[0],
    subject_code: subjCheck.rows[0].subject_code,
    faculty_name: facCheck.rows[0].full_name,
    room_number: roomCheck.rows[0].room_number,
  };
}

function matchPersonRows(rows, rawQuery, idField, codeField) {
  const qLower = String(rawQuery || '').trim().toLowerCase();
  if (!qLower) return [];
  const uuidHit = rows.filter((r) => String(r[idField] || '').toLowerCase() === qLower);
  if (uuidHit.length) return uuidHit;

  const qTokens = qLower.match(/[a-z0-9]+/g) || [];
  const qTokenSet = new Set(qTokens);

  const codeHit = rows.filter((r) => {
    const code = String(r[codeField] || '').toLowerCase();
    return code && (qLower === code || qTokenSet.has(code));
  });
  if (codeHit.length) return codeHit;

  const fullHit = rows.filter((r) => qLower.includes(String(r.full_name || '').toLowerCase()));
  if (fullHit.length) return fullHit;

  return rows.filter((r) => {
    const parts = (String(r.full_name || '').toLowerCase().match(/[a-z]+/g) || []).filter((p) => p.length >= 3);
    return parts.some((part) => qTokenSet.has(part));
  });
}

async function getDepartmentStudents(userId, search = '') {
  const dept = await getHodDepartment(userId);
  const q = String(search || '').trim().toLowerCase();
  const params = [dept.id];
  let searchFilter = '';
  if (q) {
    params.push(`%${q}%`);
    searchFilter = ` AND (LOWER(u.full_name) LIKE $2 OR LOWER(s.student_number) LIKE $2 OR LOWER(u.email) LIKE $2 OR LOWER(c.course_name) LIKE $2)`;
  }

  const { rows } = await db.query(
    `SELECT s.id, s.student_number, u.full_name, u.email, u.is_active,
            c.course_name, s.semester,
            COALESCE(att.total_classes, 0)::int AS total_classes,
            COALESCE(att.present_classes, 0)::int AS present_classes,
            att.overall_attendance_pct,
            COALESCE(mk.exams_taken, 0)::int AS exams_taken,
            mk.avg_marks
       FROM students s
       JOIN users u ON u.id = s.user_id
       JOIN courses c ON c.id = s.course_id
       LEFT JOIN (
         SELECT a.student_id,
                COUNT(*)::int AS total_classes,
                COUNT(*) FILTER (WHERE a.status = 'present')::int AS present_classes,
                ROUND(100.0 * COUNT(*) FILTER (WHERE a.status = 'present') / NULLIF(COUNT(*), 0), 1)::float8 AS overall_attendance_pct
           FROM attendance a
           JOIN subjects sub ON sub.id = a.subject_id
           JOIN courses sc ON sc.id = sub.course_id
          WHERE sc.department_id = $1
          GROUP BY a.student_id
       ) att ON att.student_id = s.id
       LEFT JOIN (
         SELECT m.student_id,
                COUNT(*)::int AS exams_taken,
                ROUND(AVG(m.marks_obtained), 1)::float8 AS avg_marks
           FROM student_marks m
           JOIN examinations e ON e.id = m.examination_id
           JOIN subjects sub ON sub.id = e.subject_id
           JOIN courses sc ON sc.id = sub.course_id
          WHERE sc.department_id = $1
          GROUP BY m.student_id
       ) mk ON mk.student_id = s.id
      WHERE s.department_id = $1${searchFilter}
      ORDER BY c.course_name, s.semester, s.student_number`,
    params
  );

  return {
    department: dept.department_name,
    students: rows,
  };
}

async function getScopedStudentDetail(userId, studentRef) {
  const dept = await getHodDepartment(userId);
  const raw = String(studentRef || '').trim();
  if (!raw) {
    return { found: false, note: 'Please specify a student name or roll number.' };
  }

  const rosterRes = await db.query(
    `SELECT s.id, s.student_number, u.full_name, u.email, u.is_active,
            c.course_name, s.semester
       FROM students s
       JOIN users u ON u.id = s.user_id
       JOIN courses c ON c.id = s.course_id
      WHERE s.department_id = $1
      ORDER BY u.full_name`,
    [dept.id]
  );

  const matched = matchPersonRows(rosterRes.rows, raw, 'id', 'student_number');
  if (!matched.length) {
    return {
      found: false,
      note: `No student matching "${raw}" was found in the ${dept.department_name} department.`,
    };
  }
  if (matched.length > 1) {
    return {
      found: false,
      ambiguous: true,
      matching_students: matched.map((m) => ({
        student_number: m.student_number,
        full_name: m.full_name,
        course_name: m.course_name,
        semester: m.semester,
      })),
      note: 'Multiple students in your department matched that query. Please specify the full name or roll number.',
    };
  }

  const student = matched[0];
  const [attRes, marksRes] = await Promise.all([
    db.query(
      `SELECT sub.subject_code, sub.subject_name,
              COALESCE(STRING_AGG(DISTINCT fu.full_name, ', '), 'Unassigned') AS faculty_name,
              COUNT(a.id)::int AS total_classes,
              COUNT(a.id) FILTER (WHERE a.status = 'present')::int AS present,
              COUNT(a.id) FILTER (WHERE a.status = 'absent')::int AS absent,
              COUNT(a.id) FILTER (WHERE a.status = 'leave')::int AS leave,
              COALESCE(ROUND(100.0 * COUNT(a.id) FILTER (WHERE a.status = 'present') / NULLIF(COUNT(a.id), 0), 1), 0)::float8 AS percentage
         FROM student_enrollments en
         JOIN subjects sub ON sub.id = en.subject_id
         JOIN courses c ON c.id = sub.course_id
         LEFT JOIN faculty_subjects fs ON fs.subject_id = sub.id
         LEFT JOIN faculty f ON f.id = fs.faculty_id
         LEFT JOIN users fu ON fu.id = f.user_id
         LEFT JOIN attendance a ON a.student_id = en.student_id AND a.subject_id = sub.id
        WHERE en.student_id = $1 AND c.department_id = $2
        GROUP BY sub.id, sub.subject_code, sub.subject_name
        ORDER BY sub.subject_code`,
      [student.id, dept.id]
    ),
    db.query(
      `SELECT sub.subject_code, sub.subject_name, e.exam_type,
              to_char(e.exam_date, 'YYYY-MM-DD') AS exam_date,
              CASE WHEN m.marks_obtained IS NULL THEN NULL ELSE m.marks_obtained::float8 END AS marks_obtained
         FROM examinations e
         JOIN subjects sub ON sub.id = e.subject_id
         JOIN courses c ON c.id = sub.course_id
         JOIN student_enrollments en ON en.subject_id = sub.id AND en.student_id = $1
         LEFT JOIN student_marks m ON m.examination_id = e.id AND m.student_id = $1
        WHERE c.department_id = $2
        ORDER BY e.exam_date DESC, sub.subject_code`,
      [student.id, dept.id]
    ),
  ]);

  const totalPresent = attRes.rows.reduce((n, r) => n + r.present, 0);
  const totalClasses = attRes.rows.reduce((n, r) => n + r.total_classes, 0);

  return {
    found: true,
    department: dept.department_name,
    student,
    overall_attendance: {
      present: totalPresent,
      total: totalClasses,
      percentage: totalClasses > 0 ? Math.round((1000 * totalPresent) / totalClasses) / 10 : 0,
    },
    subject_attendance: attRes.rows,
    exam_marks: marksRes.rows,
  };
}

async function getScopedFacultyDetail(userId, teacherRef) {
  const dept = await getHodDepartment(userId);
  const raw = String(teacherRef || '').trim();
  if (!raw) {
    return { found: false, note: 'Please specify a faculty name or employee number.' };
  }

  const rosterRes = await db.query(
    `SELECT f.id, f.employee_number, u.full_name, u.email, u.is_active
       FROM faculty f
       JOIN users u ON u.id = f.user_id
      WHERE f.department_id = $1
      ORDER BY u.full_name`,
    [dept.id]
  );

  const matched = matchPersonRows(rosterRes.rows, raw, 'id', 'employee_number');
  if (!matched.length) {
    return {
      found: false,
      note: `No faculty member matching "${raw}" was found in the ${dept.department_name} department.`,
    };
  }
  if (matched.length > 1) {
    return {
      found: false,
      ambiguous: true,
      matching_faculty: matched.map((m) => ({
        employee_number: m.employee_number,
        full_name: m.full_name,
        email: m.email,
      })),
      note: 'Multiple faculty members in your department matched that query. Please specify the full name or employee number.',
    };
  }

  const fac = matched[0];
  const weekStart = getCurrentWeekStart(config.tz);
  const weekEnd = addDays(weekStart, 6);

  const [subjectsRes, timetableRes, gradingRes, attendanceSheetRes] = await Promise.all([
    db.query(
      `SELECT sub.subject_code, sub.subject_name, c.course_name, sub.semester, fs.academic_year,
              (SELECT COUNT(DISTINCT en.student_id)::int FROM student_enrollments en WHERE en.subject_id = sub.id) AS enrolled_students
         FROM faculty_subjects fs
         JOIN subjects sub ON sub.id = fs.subject_id
         JOIN courses c ON c.id = sub.course_id
        WHERE fs.faculty_id = $1 AND c.department_id = $2
        ORDER BY sub.subject_code`,
      [fac.id, dept.id]
    ),
    db.query(
      `SELECT t.day_of_week,
              to_char(t.start_time, 'HH24:MI') AS start_time,
              to_char(t.end_time, 'HH24:MI') AS end_time,
              sub.subject_code, sub.subject_name, c.course_name, sub.semester,
              cr.room_number, b.building_name
         FROM timetables t
         JOIN subjects sub ON sub.id = t.subject_id
         JOIN courses c ON c.id = sub.course_id
         JOIN classrooms cr ON cr.id = t.classroom_id
         JOIN buildings b ON b.id = cr.building_id
        WHERE t.faculty_id = $1 AND c.department_id = $2
        ORDER BY t.day_of_week, t.start_time`,
      [fac.id, dept.id]
    ),
    db.query(
      `SELECT e.id, sub.subject_code, sub.subject_name, e.exam_type,
              to_char(e.exam_date, 'YYYY-MM-DD') AS exam_date,
              (SELECT COUNT(DISTINCT en.student_id)::int FROM student_enrollments en WHERE en.subject_id = sub.id) AS enrolled_students,
              (SELECT COUNT(*)::int FROM student_marks m WHERE m.examination_id = e.id) AS marks_entered
         FROM examinations e
         JOIN subjects sub ON sub.id = e.subject_id
         JOIN courses c ON c.id = sub.course_id
        WHERE e.grading_faculty_id = $1 AND c.department_id = $2
        ORDER BY e.exam_date DESC, sub.subject_code`,
      [fac.id, dept.id]
    ),
    db.query(
      `SELECT sub.subject_code, sub.subject_name,
              to_char(was.submitted_at, 'YYYY-MM-DD HH24:MI') AS submitted_at,
              (SELECT COUNT(DISTINCT en.student_id)::int FROM student_enrollments en WHERE en.subject_id = sub.id) AS enrolled_students,
              (SELECT COUNT(*)::int FROM attendance a WHERE a.subject_id = sub.id AND a.class_date BETWEEN $3::date AND $4::date) AS records_in_week
         FROM faculty_subjects fs
         JOIN subjects sub ON sub.id = fs.subject_id
         JOIN courses c ON c.id = sub.course_id
         LEFT JOIN weekly_attendance_submissions was ON was.subject_id = sub.id AND was.week_start = $3::date
        WHERE fs.faculty_id = $1 AND c.department_id = $2
        ORDER BY sub.subject_code`,
      [fac.id, dept.id, weekStart, weekEnd]
    ),
  ]);

  return {
    found: true,
    department: dept.department_name,
    faculty: {
      ...fac,
      weekly_classes: timetableRes.rows.length,
    },
    assigned_subjects: subjectsRes.rows,
    timetable: timetableRes.rows.map((r) => ({ ...r, day_name: DAY_NAMES[r.day_of_week] })),
    grading_tasks: gradingRes.rows.map((g) => ({
      ...g,
      is_completed: g.enrolled_students > 0 && g.marks_entered >= g.enrolled_students,
    })),
    weekly_attendance_status: attendanceSheetRes.rows.map((s) => ({
      subject_code: s.subject_code,
      subject_name: s.subject_name,
      week_start: weekStart,
      is_submitted: Boolean(s.submitted_at) || (s.enrolled_students > 0 && s.records_in_week > 0),
      submitted_at: s.submitted_at || null,
    })),
  };
}

module.exports = {
  getHodDepartment,
  getDepartmentOverview,
  getDepartmentFaculty,
  getDepartmentCourses,
  getDepartmentScheduleAndExams,
  getDepartmentPendingActivities,
  getDepartmentAnalytics,
  getDepartmentNotices,
  createDepartmentNotice,
  updateDepartmentNotice,
  getDepartmentReport,
  generateDepartmentReportCsv,
  getClassrooms,
  assignExamClassroom,
  scheduleExamination,
  updateExamSyllabus,
  assignExamGradingFaculty,
  assignSubjectFaculty,
  sendAttendanceReminder,
  scheduleSubjectTimetableSlot,
  getDepartmentStudents,
  getScopedStudentDetail,
  getScopedFacultyDetail,
};
