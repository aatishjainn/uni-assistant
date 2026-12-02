// Every query here is filtered by the AUTHENTICATED user's id (from the verified token).
// There is deliberately no function that accepts "some other student's id".
const db = require('../db');

async function getAttendance(userId) {
  const { rows } = await db.query(
    `SELECT sub.subject_code, sub.subject_name,
            COUNT(*) FILTER (WHERE a.status = 'present')::int AS present,
            COUNT(*)::int AS total,
            ROUND(100.0 * COUNT(*) FILTER (WHERE a.status = 'present') / COUNT(*), 1) AS percentage
       FROM attendance a
       JOIN students s ON s.id = a.student_id
       JOIN subjects sub ON sub.id = a.subject_id
      WHERE s.user_id = $1
      GROUP BY sub.id ORDER BY sub.subject_code`, [userId]);
  const present = rows.reduce((n, r) => n + r.present, 0);
  const total = rows.reduce((n, r) => n + r.total, 0);
  return { overall_percentage: total ? Math.round((1000 * present) / total) / 10 : null, subjects: rows };
}

async function getStudentTimetable(userId) {
  const { rows } = await db.query(
    `SELECT t.day_of_week, t.start_time, t.end_time, sub.subject_name, u.full_name AS teacher,
            c.id AS classroom_id, c.room_number, c.floor_number, b.building_name
       FROM students s
       JOIN student_enrollments e ON e.student_id = s.id
       JOIN timetables t ON t.subject_id = e.subject_id
       JOIN subjects sub ON sub.id = t.subject_id
       JOIN faculty f ON f.id = t.faculty_id
       JOIN users u ON u.id = f.user_id
       JOIN classrooms c ON c.id = t.classroom_id
       JOIN buildings b ON b.id = c.building_id
      WHERE s.user_id = $1
      ORDER BY t.day_of_week, t.start_time`, [userId]);
  return rows;
}

async function getUpcomingExams(userId, fromDate) {
  const { rows } = await db.query(
    `SELECT sub.subject_code, sub.subject_name, e.exam_type,
            COALESCE(e.exam_category, 'exam') AS exam_category,
            to_char(e.exam_date,'YYYY-MM-DD') AS exam_date,
            to_char(e.start_time,'HH24:MI') AS start_time, to_char(e.end_time,'HH24:MI') AS end_time,
            c.room_number, b.building_name,
            e.syllabus,
            (e.syllabus IS NOT NULL AND btrim(e.syllabus) <> '') AS syllabus_set,
            COALESCE(
              (SELECT u.full_name
                 FROM faculty_subjects fs
                 JOIN faculty f ON f.id = fs.faculty_id
                 JOIN users u ON u.id = f.user_id
                WHERE fs.subject_id = sub.id
                ORDER BY fs.academic_year DESC
                LIMIT 1),
              gfu.full_name
            ) AS teacher_name
       FROM students s
       JOIN student_enrollments en ON en.student_id = s.id
       JOIN examinations e ON e.subject_id = en.subject_id
       JOIN subjects sub ON sub.id = e.subject_id
       LEFT JOIN classrooms c ON c.id = e.classroom_id
       LEFT JOIN buildings b ON b.id = c.building_id
       LEFT JOIN faculty gf ON gf.id = e.grading_faculty_id
       LEFT JOIN users gfu ON gfu.id = gf.user_id
      WHERE s.user_id = $1 AND e.exam_date >= $2::date
      ORDER BY e.exam_date, e.start_time LIMIT 15`, [userId, fromDate]);
  return rows;
}

const SYLLABUS_STOP = new Set([
  'what', 'is', 'are', 'the', 'a', 'an', 'for', 'of', 'in', 'on', 'my', 'me', 'our',
  'syllabus', 'exam', 'exams', 'examination', 'test', 'assignment', 'assignments',
  'subject', 'course', 'topics', 'portion', 'portions', 'tell', 'show', 'give', 'please', 'upcoming', 'next',
]);

async function getExamSyllabus(userId, subjectQuery = null, fromDate = null) {
  const { rows } = await db.query(
    `SELECT DISTINCT ON (sub.id, e.id)
            sub.id AS subject_id,
            sub.subject_code,
            sub.subject_name,
            e.id AS exam_id,
            e.exam_type,
            COALESCE(e.exam_category, 'exam') AS exam_category,
            to_char(e.exam_date, 'YYYY-MM-DD') AS exam_date,
            to_char(e.start_time, 'HH24:MI') AS start_time,
            to_char(e.end_time, 'HH24:MI') AS end_time,
            c.room_number,
            b.building_name,
            e.syllabus,
            COALESCE(
              (SELECT u.full_name
                 FROM faculty_subjects fs
                 JOIN faculty f ON f.id = fs.faculty_id
                 JOIN users u ON u.id = f.user_id
                WHERE fs.subject_id = sub.id
                ORDER BY fs.academic_year DESC
                LIMIT 1),
              gfu.full_name
            ) AS teacher_name
       FROM students s
       JOIN student_enrollments en ON en.student_id = s.id
       JOIN subjects sub ON sub.id = en.subject_id
       LEFT JOIN examinations e ON e.subject_id = sub.id
       LEFT JOIN classrooms c ON c.id = e.classroom_id
       LEFT JOIN buildings b ON b.id = c.building_id
       LEFT JOIN faculty gf ON gf.id = e.grading_faculty_id
       LEFT JOIN users gfu ON gfu.id = gf.user_id
      WHERE s.user_id = $1
      ORDER BY sub.id, e.id, e.exam_date ASC NULLS LAST`,
    [userId]
  );

  const tokens = String(subjectQuery || '')
    .toLowerCase()
    .match(/[a-z0-9]+/g)
    ?.filter((t) => !SYLLABUS_STOP.has(t)) || [];

  let matched = rows;
  if (tokens.length > 0) {
    const scored = rows
      .map((r) => {
        const hay = `${r.subject_code} ${r.subject_name} ${r.exam_type || ''}`.toLowerCase();
        const hayWords = hay.match(/[a-z0-9]+/g) || [];
        let hits = 0;
        for (const t of tokens) {
          if (hay.includes(t) || (t.length >= 3 && hayWords.some((w) => w.startsWith(t)))) hits++;
        }
        return { row: r, hits };
      })
      .filter((x) => x.hits > 0)
      .sort((a, b) => b.hits - a.hits);

    if (scored.length > 0) {
      const topHits = scored[0].hits;
      matched = scored.filter((x) => x.hits === topHits).map((x) => x.row);
    }
  }

  // Sort upcoming exams first, then scheduled/unscheduled
  const today = fromDate || '0000-00-00';
  matched.sort((a, b) => {
    const aUp = a.exam_date && a.exam_date >= today ? 0 : a.exam_date ? 1 : 2;
    const bUp = b.exam_date && b.exam_date >= today ? 0 : b.exam_date ? 1 : 2;
    if (aUp !== bUp) return aUp - bUp;
    return String(a.exam_date || '9999-99-99').localeCompare(String(b.exam_date || '9999-99-99')) || a.subject_code.localeCompare(b.subject_code);
  });

  const items = matched.map((r) => {
    const hasExam = Boolean(r.exam_id);
    const syllabusSet = Boolean(r.syllabus && String(r.syllabus).trim());
    const teacher = r.teacher_name || 'the teacher for this subject';
    return {
      subject_code: r.subject_code,
      subject_name: r.subject_name,
      teacher_name: r.teacher_name || null,
      exam_scheduled: hasExam,
      exam_type: r.exam_type || null,
      exam_category: r.exam_category || null,
      exam_date: r.exam_date || null,
      start_time: r.start_time || null,
      end_time: r.end_time || null,
      room_number: r.room_number || null,
      building_name: r.building_name || null,
      syllabus_set: syllabusSet,
      syllabus: syllabusSet ? r.syllabus.trim() : null,
      ...(syllabusSet
        ? {}
        : {
            note: hasExam
              ? `Syllabus has not been set by the teacher yet. Ask ${teacher} (${r.subject_name}).`
              : `No exam syllabus is set yet. Ask ${teacher} (${r.subject_name}).`,
          }),
    };
  });

  return {
    matched_subject_filter: tokens.length ? tokens.join(' ') : null,
    items,
  };
}

async function getMarks(userId) {
  const { rows } = await db.query(
    `SELECT sub.subject_name, e.exam_type, to_char(e.exam_date,'YYYY-MM-DD') AS exam_date, m.marks_obtained
       FROM student_marks m
       JOIN students s ON s.id = m.student_id
       JOIN examinations e ON e.id = m.examination_id
       JOIN subjects sub ON sub.id = e.subject_id
      WHERE s.user_id = $1
      ORDER BY e.exam_date, sub.subject_name`, [userId]);
  return rows;
}

async function getSemesterSubjects(userId) {
  const { rows } = await db.query(
    `SELECT c.course_name, s.semester, sub.subject_code, sub.subject_name
       FROM students s
       JOIN courses c ON c.id = s.course_id
       JOIN subjects sub ON sub.course_id = s.course_id AND sub.semester = s.semester
      WHERE s.user_id = $1
      ORDER BY sub.subject_code`, [userId]);
  return rows;
}

async function getFacultyTimetable(userId) {
  const { rows } = await db.query(
    `SELECT t.day_of_week, t.start_time, t.end_time, sub.subject_name,
            c.id AS classroom_id, c.room_number, c.floor_number, b.building_name
       FROM faculty f
       JOIN timetables t ON t.faculty_id = f.id
       JOIN subjects sub ON sub.id = t.subject_id
       JOIN classrooms c ON c.id = t.classroom_id
       JOIN buildings b ON b.id = c.building_id
      WHERE f.user_id = $1
      ORDER BY t.day_of_week, t.start_time`, [userId]);
  return rows;
}

async function getFacultySubjects(userId) {
  const { rows } = await db.query(
    `SELECT sub.subject_code, sub.subject_name, c.course_name, sub.semester, fs.academic_year
       FROM faculty f
       JOIN faculty_subjects fs ON fs.faculty_id = f.id
       JOIN subjects sub ON sub.id = fs.subject_id
       JOIN courses c ON c.id = sub.course_id
      WHERE f.user_id = $1
      ORDER BY sub.subject_code`, [userId]);
  return rows;
}

module.exports = { getAttendance, getStudentTimetable, getUpcomingExams, getExamSyllabus, getMarks, getSemesterSubjects,
  getFacultyTimetable, getFacultySubjects };

// ---------- public, approved university records ----------
async function getAdmissions() {
  const { rows } = await db.query(
    `SELECT c.course_name, d.department_name, c.duration_years, a.track_name, a.duration_format, a.eligibility,
            to_char(a.application_deadline, 'YYYY-MM-DD') AS application_deadline, a.fee_amount,
            a.installment_info, a.required_documents, a.application_url, a.contact_info,
            a.scholarship_info, a.included_features, a.payment_options
       FROM admissions a JOIN courses c ON c.id = a.course_id JOIN departments d ON d.id = c.department_id
      WHERE a.status = 'approved' ORDER BY a.fee_amount ASC NULLS LAST, c.course_name LIMIT 50`);
  return rows.map((r) => ({ ...r, program_name: r.track_name || r.course_name, currency: 'USD' }));
}

async function getDepartments() {
  const { rows } = await db.query(
    `SELECT d.department_name, u.full_name AS head_of_department,
            COALESCE(array_agg(c.course_name ORDER BY c.course_name) FILTER (WHERE c.id IS NOT NULL), '{}') AS courses
       FROM departments d LEFT JOIN users u ON u.id = d.hod_user_id LEFT JOIN courses c ON c.department_id = d.id
      GROUP BY d.id, u.full_name ORDER BY d.department_name`);
  return rows;
}

async function getNotices(departmentId = null) {
  const { rows } = await db.query(
    `SELECT title, content, category, to_char(published_at, 'YYYY-MM-DD') AS published
       FROM notices WHERE is_published AND ($1::uuid IS NULL OR department_id IS NULL OR department_id = $1)
      ORDER BY published_at DESC NULLS LAST LIMIT 10`, [departmentId]);
  return rows;
}

module.exports.getAdmissions = getAdmissions;
module.exports.getDepartments = getDepartments;
module.exports.getNotices = getNotices;
